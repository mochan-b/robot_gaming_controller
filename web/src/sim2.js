/**
 * Bimanual Franka simulation — browser port of sim2_bimanual.py.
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

const MODEL_URL = '/models/franka_emika_panda/scene_bimanual.xml';

const LEFT_JOINT_NAMES  = ['left_joint1','left_joint2','left_joint3','left_joint4',
                            'left_joint5','left_joint6','left_joint7'];
const RIGHT_JOINT_NAMES = ['right_joint1','right_joint2','right_joint3','right_joint4',
                            'right_joint5','right_joint6','right_joint7'];

const LEFT_CTRL_INDICES  = [0, 1, 2, 3, 4, 5, 6];
const LEFT_GRIPPER_IDX   = 7;
const RIGHT_CTRL_INDICES = [8, 9, 10, 11, 12, 13, 14];
const RIGHT_GRIPPER_IDX  = 15;
const GRIPPER_OPEN   = 255;
const GRIPPER_CLOSED = 0;

const TRANSLATE_SPEED = 0.3;
const ROTATE_SPEED    = 1.2;
const DT              = 0.002;

export class Sim2 {
  constructor() {
    this.modelUrl     = MODEL_URL;
    this.model        = null;
    this.data         = null;
    this.meshUrls     = null;
    this._mujoco      = null;
    this._leftSolver  = null;
    this._rightSolver = null;
  }

  get description() { return 'Bimanual'; }

  async load(mujoco, loadMujocoModel) {
    this._mujoco = mujoco;
    const result = await loadMujocoModel(mujoco, MODEL_URL);
    this.model    = result.model;
    this.data     = result.data;
    this.meshUrls = result.meshUrls;

    this._leftSolver = new IKSolver(
      mujoco, this.model, this.data,
      'left_ee_site', LEFT_JOINT_NAMES, LEFT_CTRL_INDICES,
    );
    this._rightSolver = new IKSolver(
      mujoco, this.model, this.data,
      'right_ee_site', RIGHT_JOINT_NAMES, RIGHT_CTRL_INDICES,
    );

    return result;
  }

  update(gs) {
    this._leftSolver.step(this.data,  this._readLeftVelocity(gs),  DT);
    this._rightSolver.step(this.data, this._readRightVelocity(gs), DT);
    this.data.ctrl[LEFT_GRIPPER_IDX]  = gs.leftGripperOpen  ? GRIPPER_OPEN : GRIPPER_CLOSED;
    this.data.ctrl[RIGHT_GRIPPER_IDX] = gs.rightGripperOpen ? GRIPPER_OPEN : GRIPPER_CLOSED;
    this._mujoco.mj_step(this.model, this.data);
  }

  _readLeftVelocity(gs) {
    const [lx, ly] = gs.leftStick();
    const [, dz]   = gs.dpad();
    if (gs.triggerHeld('left'))
      return [0, 0, 0, -lx * ROTATE_SPEED, -ly * ROTATE_SPEED, dz * ROTATE_SPEED];
    return [-ly * TRANSLATE_SPEED, lx * TRANSLATE_SPEED, dz * TRANSLATE_SPEED, 0, 0, 0];
  }

  _readRightVelocity(gs) {
    const [rx, ry] = gs.rightStick();
    const dz = (gs.buttonHeld('y') ? 1 : 0) - (gs.buttonHeld('a') ? 1 : 0);
    if (gs.triggerHeld('right'))
      return [0, 0, 0, -rx * ROTATE_SPEED, -ry * ROTATE_SPEED, dz * ROTATE_SPEED];
    return [-ry * TRANSLATE_SPEED, rx * TRANSLATE_SPEED, dz * TRANSLATE_SPEED, 0, 0, 0];
  }
}
