/**
 * Browser simulation entry point.
 *
 * URL params:
 *   ?sim=1  (default) → single arm
 *   ?sim=2            → bimanual
 */

import { GamepadState }                              from './gamepad.js';
import { KeyboardState }                             from './keyboard.js';
import { GamepadMappingTool }                        from './mapping_tool.js';
import { initMujoco, loadMujocoModel }               from './mujoco_loader.js';
import { setupRenderer, buildBodyGroups, updateBodyGroups } from './renderer.js';
import { Sim1 } from './sim1.js';
import { Sim2 } from './sim2.js';

const canvas   = document.getElementById('canvas');
const statusEl = document.getElementById('status');
const gpEl     = document.getElementById('gp-status');
const resetBtn = document.getElementById('btn-reset');

const setStatus   = msg => { if (statusEl) statusEl.textContent = msg; };
const setGpStatus = msg => { if (gpEl)     gpEl.textContent = msg; };

const clampUnit = v => Math.max(-1, Math.min(1, v));
const addVec2 = (a, b) => [
  clampUnit((a?.[0] ?? 0) + (b?.[0] ?? 0)),
  clampUnit((a?.[1] ?? 0) + (b?.[1] ?? 0)),
];

class CombinedInputState {
  constructor(gamepad, keyboard) {
    this._gamepad = gamepad;
    this._keyboard = keyboard;
  }

  get leftGripperOpen()  { return this._gamepad.leftGripperOpen; }
  get rightGripperOpen() { return this._gamepad.rightGripperOpen; }

  leftStick()  { return addVec2(this._gamepad.leftStick(),  this._keyboard.leftStick()); }
  rightStick() { return addVec2(this._gamepad.rightStick(), this._keyboard.rightStick()); }
  dpad()       { return addVec2(this._gamepad.dpad(),       this._keyboard.dpad()); }

  triggerHeld(side) {
    return this._gamepad.triggerHeld(side) || this._keyboard.triggerHeld(side);
  }

  buttonHeld(name) {
    return this._gamepad.buttonHeld(name) || this._keyboard.buttonHeld(name);
  }
}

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
  const keyboard = new KeyboardState(simId);
  const input    = new CombinedInputState(gamepad, keyboard);
  const mappingTool = new GamepadMappingTool({ gamepad, setStatus });
  window.addEventListener('beforeunload', () => keyboard.dispose(), { once: true });

  resetBtn?.addEventListener('click', () => {
    if (!sim.model || !sim.data || sim.model.nkey < 1) {
      setStatus('No home keyframe available for this model.');
      return;
    }

    mujoco.mj_resetDataKeyframe(sim.model, sim.data, 0);
    mujoco.mj_forward(sim.model, sim.data);

    // Keep controller state aligned with the home keyframe gripper-open pose.
    gamepad.leftGripperOpen = true;
    gamepad.rightGripperOpen = true;

    updateBodyGroups(bodyGroups, sim.data);
    setStatus('Reset to home.');
  });

  setGpStatus('Gamepad: not connected — press any button to activate');
  setStatus('Ready — use gamepad or keyboard controls.');

  // ── Render loop ─────────────────────────────────────────────────────────────
  function loop() {
    requestAnimationFrame(loop);

    gamepad.update();
    keyboard.update();
    mappingTool.update();

    if (!mappingTool.isCapturing) {
      sim.update(input);
    }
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
