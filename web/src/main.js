/**
 * Browser simulation entry point.
 *
 * URL params:
 *   ?sim=1  (default) → single arm
 *   ?sim=2            → bimanual
 */

import { GamepadState }                              from './gamepad.js';
import { initMujoco, loadMujocoModel }               from './mujoco_loader.js';
import { setupRenderer, buildBodyGroups, updateBodyGroups } from './renderer.js';
import { Sim1 } from './sim1.js';
import { Sim2 } from './sim2.js';

const canvas   = document.getElementById('canvas');
const statusEl = document.getElementById('status');
const gpEl     = document.getElementById('gp-status');

const setStatus   = msg => { if (statusEl) statusEl.textContent = msg; };
const setGpStatus = msg => { if (gpEl)     gpEl.textContent = msg; };

window.addEventListener('gamepadconnected',    e => setGpStatus(`Gamepad: ${e.gamepad.id}`));
window.addEventListener('gamepaddisconnected', () => setGpStatus('Gamepad: not connected'));

async function main() {
  const simId = new URLSearchParams(location.search).get('sim') === '2' ? 2 : 1;

  document.getElementById(`btn-sim${simId}`)?.classList.add('active');
  document.getElementById(`controls-sim${simId}`)?.classList.add('visible');

  const three = setupRenderer(canvas, simId);

  // ── MuJoCo WASM ────────────────────────────────────────────────────────────
  setStatus('Loading MuJoCo WebAssembly...');
  let mujoco;
  try {
    mujoco = await initMujoco();
  } catch (e) {
    setStatus(`Error loading MuJoCo: ${e.message}`);
    console.error(e);
    return;
  }

  // ── Simulation ──────────────────────────────────────────────────────────────
  const sim = simId === 2 ? new Sim2() : new Sim1();
  setStatus(`Loading ${sim.description} model...`);

  let result;
  try {
    result = await sim.load(mujoco, loadMujocoModel);
  } catch (e) {
    setStatus(`Error loading model: ${e.message}`);
    console.error(e);
    return;
  }

  // ── Three.js scene ──────────────────────────────────────────────────────────
  setStatus('Building 3D scene...');
  let bodyGroups = [];
  try {
    bodyGroups = await buildBodyGroups(
      three, mujoco, result.model, result.data, result.meshUrls,
    );
  } catch (e) {
    console.warn('Scene build error (continuing without meshes):', e);
  }

  // ── Gamepad ─────────────────────────────────────────────────────────────────
  const gamepad = new GamepadState();
  setGpStatus('Gamepad: not connected — press any button to activate');
  setStatus('Ready — connect a gamepad and press a button to start.');

  // ── Render loop ─────────────────────────────────────────────────────────────
  function loop() {
    requestAnimationFrame(loop);

    gamepad.update();

    sim.update(gamepad);
    updateBodyGroups(bodyGroups, sim.data);

    three.controls.update();
    three.renderer.render(three.scene, three.camera);
  }

  loop();
}

main().catch(e => {
  console.error(e);
  setStatus(`Fatal: ${e.message}`);
});
