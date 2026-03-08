/**
 * Browser simulation entry point.
 *
 * URL params:
 *   ?robot=franka|ur10e
 *   ?sim=1|2
 */

import { GamepadState }                              from './gamepad.js';
import { KeyboardState }                             from './keyboard.js';
import { GamepadMappingTool }                        from './mapping_tool.js';
import { initMujoco, loadMujocoModel }               from './mujoco_loader.js';
import { setupRenderer, buildBodyGroups, updateBodyGroups } from './renderer.js';
import { buildSimUrl, getRobotConfig, getSimConfig, normalizeRobotId, normalizeSimId } from './robot_configs.js';
import { Sim1 } from './sim1.js';
import { Sim2 } from './sim2.js';

const canvas   = document.getElementById('canvas');
const statusEl = document.getElementById('status');
const gpEl     = document.getElementById('gp-status');
const resetBtn = document.getElementById('btn-reset');
const speedSliderEl = document.getElementById('speed-slider');
const speedValueEl  = document.getElementById('speed-value');

const setStatus   = msg => { if (statusEl) statusEl.textContent = msg; };
const setGpStatus = msg => { if (gpEl)     gpEl.textContent = msg; };
const formatSpeed = value => `${value.toFixed(2)}x`;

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

class SpeedState {
  constructor(inputEl, valueEl, defaultValue = 1) {
    this._inputEl = inputEl;
    this._valueEl = valueEl;
    this._value = defaultValue;

    if (this._inputEl) {
      this._inputEl.value = defaultValue.toFixed(2);
      this._inputEl.addEventListener('input', () => {
        this.set(Number(this._inputEl.value));
      });
    }

    this._render();
  }

  get multiplier() {
    return this._value;
  }

  set(value) {
    this._value = Number.isFinite(value) ? value : 1;
    this._render();
  }

  _render() {
    if (this._inputEl) this._inputEl.value = this._value.toFixed(2);
    if (this._valueEl) this._valueEl.textContent = formatSpeed(this._value);
  }
}

window.addEventListener('gamepadconnected',    e => setGpStatus(`Gamepad: ${e.gamepad.id}`));
window.addEventListener('gamepaddisconnected', () => setGpStatus('Gamepad: not connected'));

function readSelection() {
  const params = new URLSearchParams(location.search);
  const robotId = normalizeRobotId(params.get('robot'));
  const simId = normalizeSimId(Number(params.get('sim')));
  return { robotId, simId };
}

function applySelectionUi({ robotId, simId }) {
  for (const id of [1, 2]) {
    document.getElementById(`btn-sim${id}`)?.classList.toggle('active', id === simId);
    document.getElementById(`controls-sim${id}`)?.classList.toggle('visible', id === simId);
  }

  for (const [id, buttonRobotId] of [['btn-robot-franka', 'franka'], ['btn-robot-ur10e', 'ur10e']]) {
    const isActive = buttonRobotId === robotId;
    document.getElementById(id)?.classList.toggle('active', isActive);
  }
}

function wireSelectionButtons({ robotId, simId }) {
  for (const id of [1, 2]) {
    document.getElementById(`btn-sim${id}`)?.addEventListener('click', () => {
      location.assign(buildSimUrl(robotId, id));
    });
  }

  for (const [buttonId, nextRobotId] of [['btn-robot-franka', 'franka'], ['btn-robot-ur10e', 'ur10e']]) {
    document.getElementById(buttonId)?.addEventListener('click', () => {
      location.assign(buildSimUrl(nextRobotId, simId));
    });
  }
}

async function main() {
  const { robotId, simId } = readSelection();
  const robot = getRobotConfig(robotId);
  const simConfig = getSimConfig(robotId, simId);
  const speed = new SpeedState(speedSliderEl, speedValueEl);

  applySelectionUi({ robotId, simId });
  wireSelectionButtons({ robotId, simId });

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
  const sim = simId === 2 ? new Sim2(simConfig, speed) : new Sim1(simConfig, speed);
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
  setStatus(`Ready — ${robot.label} ${simId === 2 ? 'bimanual' : 'single-arm'} controls active.`);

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
