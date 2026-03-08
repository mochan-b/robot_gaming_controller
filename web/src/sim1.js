/**
 * Single-arm Franka simulation — browser port of sim1_single_arm.py.
 *
 * Control mapping (mirrors Python version):
 *   Left stick X/Y    → EE translate X/Y
 *   D-pad up/down     → EE translate Z
 *   Right stick X/Y   → EE roll/pitch
 *   A held            → EE yaw +
 *   B held            → EE yaw −
 *   LB / RB           → toggle gripper
 */

import { IKSolver } from './ik_solver.js';

const MODEL_URL = '/models/franka_emika_panda/scene.xml';

const JOINT_NAMES  = ['joint1','joint2','joint3','joint4','joint5','joint6','joint7'];
const CTRL_INDICES = [0, 1, 2, 3, 4, 5, 6];
const GRIPPER_IDX  = 7;
const GRIPPER_OPEN   = 255;
const GRIPPER_CLOSED = 0;

const TRANSLATE_SPEED = 0.3;
const ROTATE_SPEED    = 1.2;
const YAW_RATE        = 1.2;
const DT              = 0.002;

export class Sim1 {
  constructor() {
    this.modelUrl = MODEL_URL;
    this.model    = null;
    this.data     = null;
    this.meshUrls = null;
    this._mujoco  = null;
    this._solver  = null;
  }

  get description() { return 'Single Arm'; }

  /**
   * @param {object}   mujoco           - mujoco-js module (from initMujoco())
   * @param {Function} loadMujocoModel  - from mujoco_loader.js
   * @returns {object} { model, data, meshUrls }
   */
  async load(mujoco, loadMujocoModel) {
    this._mujoco = mujoco;
    const result = await loadMujocoModel(mujoco, MODEL_URL);
    this.model    = result.model;
    this.data     = result.data;
    this.meshUrls = result.meshUrls;

    this._solver = new IKSolver(
      mujoco, this.model, this.data,
      'ee_site', JOINT_NAMES, CTRL_INDICES,
    );

    return result;
  }

  update(gs) {
    if (!this._loggedPos) {
      console.log("sim1 first frame geom_xpos:", Array.from(this.data.geom_xpos).slice(0, 15));
      this._loggedPos = true;
    }
    const vEe = this._readVelocity(gs);
    this._solver.step(this.data, vEe, DT);
    this.data.ctrl[GRIPPER_IDX] = gs.leftGripperOpen ? GRIPPER_OPEN : GRIPPER_CLOSED;
    this._mujoco.mj_step(this.model, this.data);
  }

  _readVelocity(gs) {
    const [lx, ly] = gs.leftStick();
    const [rx, ry] = gs.rightStick();
    const [, dz]   = gs.dpad();
    return [
      lx  * TRANSLATE_SPEED,
      ly  * TRANSLATE_SPEED,
      dz  * TRANSLATE_SPEED,
      -ry * ROTATE_SPEED,
      rx  * ROTATE_SPEED,
      (gs.buttonHeld('a') ? YAW_RATE : 0) + (gs.buttonHeld('b') ? -YAW_RATE : 0),
    ];
  }
}
