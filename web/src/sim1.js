/**
 * Single-arm simulation.
 *
 * Control mapping (mirrors the Python version):
 *   Left stick X/Y    → EE translate X/Y
 *   D-pad up/down     → EE translate Z
 *   Right stick X/Y   → EE roll/pitch
 *   A held            → EE yaw +
 *   B held            → EE yaw −
 *   LB / RB           → toggle gripper
 */

import { IKSolver } from './ik_solver.js';

const TRANSLATE_SPEED = 0.3;
const ROTATE_SPEED    = 1.2;
const YAW_RATE        = 1.2;
const DT              = 0.002;

export class Sim1 {
  constructor(config, speed) {
    this.config   = config;
    this.speed    = speed;
    this.modelUrl = config.modelUrl;
    this.model    = null;
    this.data     = null;
    this.meshUrls = null;
    this._mujoco  = null;
    this._solver  = null;
  }

  get description() { return this.config.description; }

  /**
   * @param {object}   mujoco           - mujoco-js module (from initMujoco())
   * @param {Function} loadMujocoModel  - from mujoco_loader.js
   * @returns {object} { model, data, meshUrls }
   */
  async load(mujoco, loadMujocoModel) {
    this._mujoco = mujoco;
    const result = await loadMujocoModel(mujoco, this.modelUrl);
    this.model    = result.model;
    this.data     = result.data;
    this.meshUrls = result.meshUrls;

    this._solver = new IKSolver(
      mujoco, this.model, this.data,
      this.config.arm.ikSite,
      this.config.arm.jointNames,
      this.config.arm.ctrlIndices,
    );

    return result;
  }

  update(gs) {
    const vEe = this._readVelocity(gs);
    this._solver.step(this.data, vEe, DT);
    this.data.ctrl[this.config.gripper.index] = gs.leftGripperOpen
      ? this.config.gripper.open
      : this.config.gripper.closed;
    this._mujoco.mj_step(this.model, this.data);
  }

  _readVelocity(gs) {
    const [lx, ly] = gs.leftStick();
    const [rx, ry] = gs.rightStick();
    const [, dz]   = gs.dpad();
    const speedScale = this.speed?.multiplier ?? 1;
    return [
      lx  * TRANSLATE_SPEED * speedScale,
      ly  * TRANSLATE_SPEED * speedScale,
      dz  * TRANSLATE_SPEED * speedScale,
      -ry * ROTATE_SPEED * speedScale,
      rx  * ROTATE_SPEED * speedScale,
      ((gs.buttonHeld('a') ? YAW_RATE : 0) + (gs.buttonHeld('b') ? -YAW_RATE : 0)) * speedScale,
    ];
  }
}
