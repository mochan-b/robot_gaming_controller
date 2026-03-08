/**
 * Bimanual simulation.
 *
 * Left arm:
 *   LT not held → Left stick X/Y = translate X/Y,  D-pad up/down = translate Z
 *   LT held     → Left stick X/Y = roll/pitch,      D-pad up/down = yaw
 *   LB          → toggle left gripper
 *
 * Right arm:
 *   RT not held → Right stick X/Y = translate X/Y,  Y/A buttons = translate Z +/−
 *   RT held     → Right stick X/Y = roll/pitch,      Y/A buttons = yaw +/−
 *   RB          → toggle right gripper
 */

import { IKSolver } from './ik_solver.js';

const TRANSLATE_SPEED = 0.3;
const ROTATE_SPEED    = 1.2;
const DT              = 0.002;

export class Sim2 {
  constructor(config, speed) {
    this.config       = config;
    this.speed        = speed;
    this.modelUrl     = config.modelUrl;
    this.model        = null;
    this.data         = null;
    this.meshUrls     = null;
    this._mujoco      = null;
    this._leftSolver  = null;
    this._rightSolver = null;
  }

  get description() { return this.config.description; }

  async load(mujoco, loadMujocoModel) {
    this._mujoco = mujoco;
    const result = await loadMujocoModel(mujoco, this.modelUrl);
    this.model    = result.model;
    this.data     = result.data;
    this.meshUrls = result.meshUrls;

    this._leftSolver = new IKSolver(
      mujoco, this.model, this.data,
      this.config.leftArm.ikSite,
      this.config.leftArm.jointNames,
      this.config.leftArm.ctrlIndices,
    );
    this._rightSolver = new IKSolver(
      mujoco, this.model, this.data,
      this.config.rightArm.ikSite,
      this.config.rightArm.jointNames,
      this.config.rightArm.ctrlIndices,
    );

    return result;
  }

  update(gs) {
    this._leftSolver.step(this.data,  this._readLeftVelocity(gs),  DT);
    this._rightSolver.step(this.data, this._readRightVelocity(gs), DT);
    this.data.ctrl[this.config.leftGripper.index] = gs.leftGripperOpen
      ? this.config.leftGripper.open
      : this.config.leftGripper.closed;
    this.data.ctrl[this.config.rightGripper.index] = gs.rightGripperOpen
      ? this.config.rightGripper.open
      : this.config.rightGripper.closed;
    this._mujoco.mj_step(this.model, this.data);
  }

  _readLeftVelocity(gs) {
    const [lx, ly] = gs.leftStick();
    const [, dz]   = gs.dpad();
    const speedScale = this.speed?.multiplier ?? 1;
    if (gs.triggerHeld('left'))
      return [0, 0, 0, -lx * ROTATE_SPEED * speedScale, -ly * ROTATE_SPEED * speedScale, dz * ROTATE_SPEED * speedScale];
    return [-ly * TRANSLATE_SPEED * speedScale, lx * TRANSLATE_SPEED * speedScale, dz * TRANSLATE_SPEED * speedScale, 0, 0, 0];
  }

  _readRightVelocity(gs) {
    const [rx, ry] = gs.rightStick();
    const dz = (gs.buttonHeld('y') ? 1 : 0) - (gs.buttonHeld('a') ? 1 : 0);
    const speedScale = this.speed?.multiplier ?? 1;
    if (gs.triggerHeld('right'))
      return [0, 0, 0, -rx * ROTATE_SPEED * speedScale, -ry * ROTATE_SPEED * speedScale, dz * ROTATE_SPEED * speedScale];
    return [-ry * TRANSLATE_SPEED * speedScale, rx * TRANSLATE_SPEED * speedScale, dz * TRANSLATE_SPEED * speedScale, 0, 0, 0];
  }
}
