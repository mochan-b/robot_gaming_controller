/**
 * Loads a MuJoCo XML model (plus all referenced mesh/include files) into the
 * mujoco-js virtual filesystem, then creates MjModel + MjData objects.
 *
 * Usage:
 *   import loadMujoco from 'mujoco-js';
 *   import { loadMujocoModel } from './mujoco_loader.js';
 *
 *   const mujoco = await loadMujoco();
 *   const { model, data, meshUrls } = await loadMujocoModel(mujoco, '/models/.../scene.xml');
 */

import loadMujoco from 'mujoco-js';

const VFS_DIR = '/working';

/** Initialise the mujoco-js WASM module (call once at app startup). */
export async function initMujoco() {
  const mujoco = await loadMujoco();
  // Mount an in-memory filesystem at /working
  mujoco.FS.mkdir(VFS_DIR);
  mujoco.FS.mount(mujoco.MEMFS, { root: '.' }, VFS_DIR);
  return mujoco;
}

/**
 * Load a MuJoCo scene from a web URL.
 *
 * @param {object} mujoco    - loaded mujoco-js module (from initMujoco())
 * @param {string} xmlUrl    - URL of the root scene XML (e.g. '/models/franka_emika_panda/scene.xml')
 * @returns {{ model, data, meshUrls: Map<string,string> }}
 *   model    - MjModel instance
 *   data     - MjData instance (reset to keyframe 0 if present)
 *   meshUrls - Map from mesh name to web URL (for Three.js STL loading)
 */
export async function loadMujocoModel(mujoco, xmlUrl) {
  const meshUrls = new Map();
  const loaded   = new Set();

  await _loadXmlFile(mujoco, xmlUrl, VFS_DIR, loaded, meshUrls);

  const xmlFilename = xmlUrl.split('/').pop();
  const model = mujoco.MjModel.loadFromXML(`${VFS_DIR}/${xmlFilename}`);
  const data  = new mujoco.MjData(model);

  // Reset to home keyframe if one is defined
  if (model.nkey > 0) {
    mujoco.mj_resetDataKeyframe(model, data, 0);
  }
  mujoco.mj_forward(model, data);

  return { model, data, meshUrls };
}

// ── internal ──────────────────────────────────────────────────────────────────

async function _loadXmlFile(mujoco, url, vfsDir, loaded, meshUrls) {
  if (loaded.has(url)) return;
  loaded.add(url);

  const baseDir  = url.substring(0, url.lastIndexOf('/') + 1);
  const filename = url.split('/').pop();

  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch ${url}: HTTP ${resp.status}`);
  const text = await resp.text();

  const parser = new DOMParser();
  const doc    = parser.parseFromString(text, 'text/xml');

  // Normalise meshdir: replace absolute paths with 'assets'
  const compiler     = doc.querySelector('compiler');
  const rawMeshdir   = compiler?.getAttribute('meshdir') ?? 'assets';
  const isAbsolute   = rawMeshdir.startsWith('/');
  const localMeshdir = isAbsolute ? 'assets' : rawMeshdir;

  let vfsText = text;
  if (isAbsolute) {
    vfsText = vfsText.replace(/meshdir="[^"]*"/, `meshdir="${localMeshdir}"`);
  }
  // Patch attributes unsupported by the mujoco-js WASM build (pre-2.3.3)
  vfsText = vfsText
    .replace(/\bautolimits="[^"]*"/g, '')
    .replace(/\bintegrator="implicitfast"/g, 'integrator="implicit"');

  mujoco.FS.writeFile(`${vfsDir}/${filename}`, vfsText);

  // Create mesh subdirectory in VFS
  try { mujoco.FS.mkdir(`${vfsDir}/${localMeshdir}`); } catch (_) {}

  // Base URL for mesh fetches
  const meshBaseUrl = isAbsolute
    ? baseDir + 'assets/'
    : baseDir + rawMeshdir.replace(/\/$/, '') + '/';

  // Fetch and write all mesh files
  const meshEls = [...doc.querySelectorAll('asset > mesh')];
  await Promise.all(meshEls.map(async el => {
    const file     = el.getAttribute('file') ?? '';
    // MuJoCo derives mesh name from file stem when no name attribute is given
    const name     = el.getAttribute('name') ?? file.replace(/\.[^.]+$/, '');
    const fetchUrl = meshBaseUrl + file;

    if (!meshUrls.has(name)) meshUrls.set(name, fetchUrl);

    try {
      const buf = await fetch(fetchUrl).then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      });
      mujoco.FS.writeFile(`${vfsDir}/${localMeshdir}/${file}`, new Uint8Array(buf));
    } catch (e) {
      console.warn(`Mesh '${name}' (${fetchUrl}): ${e.message}`);
    }
  }));

  // Recursively load included XML files
  const includes = [...doc.querySelectorAll('include')];
  await Promise.all(includes.map(async inc => {
    const href = inc.getAttribute('file') ?? inc.getAttribute('href');
    if (href) await _loadXmlFile(mujoco, baseDir + href, vfsDir, loaded, meshUrls);
  }));
}
