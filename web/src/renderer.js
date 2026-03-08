/**
 * Three.js renderer for MuJoCo simulations.
 *
 * Uses data.geom_xpos and data.geom_xmat (MuJoCo world-space transforms per geom)
 * to avoid any body→geom local-offset composition.
 *
 * Coordinate conversion  MuJoCo (Z-up) → Three.js (Y-up):
 *   position:   (x, y, z)_mj → (x, z, -y)_three
 *   rotation:   R_three = M · R_mj · M⁻¹
 *     where M = Rx(-90°), M⁻¹ = Rx(+90°)
 *
 *   Given geom_xmat row-major m[0..8]:
 *     Three.js matrix columns (geom axes in Three.js world):
 *       col_X = M · R_mj[:,0] = (m0,  m6, -m3)
 *       col_Y = M · R_mj[:,2] = (m2,  m8, -m5)   ← note: M⁻¹·êY = êZ
 *       col_Z = M · (-R_mj[:,1]) = (-m1, -m7, m4) ← M⁻¹·êZ = -êY
 */

import * as THREE from 'three';
import { STLLoader }     from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader }     from 'three/examples/jsm/loaders/OBJLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const VISUAL_GROUP = 2;
const _meshQuat = new THREE.Quaternion();

// Reusable objects for updateGeomGroups (avoids per-frame allocation)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();

/** Set up Three.js renderer, scene, camera, lighting and floor. */
export function setupRenderer(canvas, simId) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  _resize(renderer, canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1e2d3d);

  scene.add(new THREE.AmbientLight(0xffffff, 0.4));

  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);

  const fillLight = new THREE.DirectionalLight(0x8090b0, 0.3);
  fillLight.position.set(-2, 1, -2);
  scene.add(fillLight);

  // Floor at y=0 (Three.js) = z=0 (MuJoCo)
  const floorGeo = new THREE.PlaneGeometry(6, 6);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, new THREE.MeshLambertMaterial({ color: 0x283850 }));
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  const dist = simId === 2 ? 2.8 : 2.0;
  const target = new THREE.Vector3(0, 0.5, 0);
  const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / canvas.clientHeight, 0.01, 50);
  const offset = new THREE.Vector3(0, 0, dist);
  if (simId === 2) {
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  }
  camera.position.copy(target).add(offset);
  camera.lookAt(target);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.update();

  window.addEventListener('resize', () => {
    _resize(renderer, canvas);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  });

  return { renderer, scene, camera, controls };
}

/**
 * Load visual geom meshes; return an array of {group, gi} for updateGeomGroups.
 * Each group is added directly to the scene and positioned in world space.
 *
 * @param {object} three    - { scene, ... } from setupRenderer
 * @param {object} mujoco   - mujoco-js module
 * @param {object} model    - MjModel
 * @param {object} data     - MjData (for initial transform update)
 * @param {Map}    meshUrls - meshName → fetch URL (from mujoco_loader)
 * @returns {{ group: THREE.Group, gi: number }[]}
 */
export async function buildBodyGroups(three, mujoco, model, data, meshUrls) {
  const mjtObj     = mujoco.mjtObj;
  const ngeom      = model.ngeom;
  const stlLoader  = new STLLoader();
  const objLoader  = new OBJLoader();

  const loadMesh = url => url.toLowerCase().endsWith('.obj')
    ? new Promise((res, rej) => objLoader.load(url, res, undefined, rej))
    : new Promise((res, rej) => stlLoader.load(url, res, undefined, rej));

  const geomGroups = [];  // [{group, gi}]
  const tasks = [];

  for (let gi = 0; gi < ngeom; gi++) {
    if ((model.geom_group?.[gi] ?? -1) !== VISUAL_GROUP) continue;

    const meshId = model.geom_dataid?.[gi] ?? -1;
    if (meshId < 0) continue;

    const meshName = mujoco.mj_id2name(model, mjtObj.mjOBJ_MESH.value, meshId);
    const url      = meshUrls.get(meshName);
    if (!url) continue;

    const matId = model.geom_matid?.[gi] ?? -1;
    const rgba = _resolveGeomRgba(model, gi, matId);

    const mat = new THREE.MeshPhongMaterial({
      color:       new THREE.Color(rgba[0], rgba[1], rgba[2]),
      opacity:     rgba[3],
      transparent: rgba[3] < 1.0,
      specular:    new THREE.Color(0.2, 0.2, 0.2),
      shininess:   30,
    });

    const group = new THREE.Group();
    three.scene.add(group);
    const entry = { group, gi };
    geomGroups.push(entry);

    const mPos = meshId >= 0 ? [
      model.mesh_pos[meshId * 3],
      model.mesh_pos[meshId * 3 + 1],
      model.mesh_pos[meshId * 3 + 2]
    ] : [0, 0, 0];
    const mScale = meshId >= 0 && model.mesh_scale ? [
      model.mesh_scale[meshId * 3],
      model.mesh_scale[meshId * 3 + 1],
      model.mesh_scale[meshId * 3 + 2]
    ] : [1, 1, 1];
    const mQuat = meshId >= 0 ? [
      model.mesh_quat[meshId * 4],
      model.mesh_quat[meshId * 4 + 1],
      model.mesh_quat[meshId * 4 + 2],
      model.mesh_quat[meshId * 4 + 3]
    ] : [1, 0, 0, 0];

    tasks.push(
      loadMesh(url)
        .then(result => {
          if (result.isBufferGeometry) {
            _applyMeshLocalFrame(result, mScale, mPos, mQuat);
            const mesh = new THREE.Mesh(result, mat);
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          } else {
            result.traverse(child => {
              if (child.isMesh) {
                _applyMeshLocalFrame(child.geometry, mScale, mPos, mQuat);
                child.material = mat;
                child.castShadow = child.receiveShadow = true;
              }
            });
            group.add(result);
          }
        })
        .catch(e => console.warn(`Mesh '${meshName}': ${e.message}`)),
    );
  }

  await Promise.all(tasks);
  updateBodyGroups(geomGroups, data);
  return geomGroups;
}

/**
 * Update each geom group's world transform from data.geom_xpos / data.geom_xmat.
 * Call once per animation frame.
 *
 * @param {{ group: THREE.Group, gi: number }[]} geomGroups
 * @param {object} data - MjData
 */
export function updateBodyGroups(geomGroups, data) {
  const xpos = data.geom_xpos;
  const xmat = data.geom_xmat;

  for (const { group, gi } of geomGroups) {
    const p = gi * 3;
    const r = gi * 9;

    // Position: MuJoCo (x,y,z) → Three.js (x, z, -y)
    group.position.set(xpos[p], xpos[p + 2], -xpos[p + 1]);

    const m0=xmat[r],   m1=xmat[r+1], m2=xmat[r+2],
          m3=xmat[r+3], m4=xmat[r+4], m5=xmat[r+5],
          m6=xmat[r+6], m7=xmat[r+7], m8=xmat[r+8];

    // THREE.Matrix4.set() is row-major
    _mat4.set(
       m0,  m2, -m1, 0,
       m6,  m8, -m7, 0,
      -m3, -m5,  m4, 0,
        0,   0,   0, 1,
    );
    _quat.setFromRotationMatrix(_mat4);
    group.quaternion.copy(_quat);
  }
}

function _resolveGeomRgba(model, gi, matId) {
  if (matId >= 0 && model.mat_rgba) {
    return [
      model.mat_rgba[matId * 4],
      model.mat_rgba[matId * 4 + 1],
      model.mat_rgba[matId * 4 + 2],
      model.mat_rgba[matId * 4 + 3],
    ];
  }

  if (model.geom_rgba) {
    return [
      model.geom_rgba[gi * 4],
      model.geom_rgba[gi * 4 + 1],
      model.geom_rgba[gi * 4 + 2],
      model.geom_rgba[gi * 4 + 3],
    ];
  }

  return [0.7, 0.7, 0.7, 1.0];
}

function _applyMeshLocalFrame(geometry, meshScale, meshPos, meshQuatWxyz) {
  // Raw mesh assets are stored in a per-mesh local frame; convert them into
  // MuJoCo's mesh frame expected by geom_xpos/geom_xmat.
  geometry.scale(meshScale[0], meshScale[1], meshScale[2]);
  geometry.translate(-meshPos[0], -meshPos[1], -meshPos[2]);

  _meshQuat.set(
    meshQuatWxyz[1],
    meshQuatWxyz[2],
    meshQuatWxyz[3],
    meshQuatWxyz[0],
  ).invert();
  geometry.applyQuaternion(_meshQuat);

  // MuJoCo Z-up -> Three.js Y-up for local mesh coordinates.
  geometry.rotateX(-Math.PI / 2);
}

function _resize(renderer, canvas) {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
}
