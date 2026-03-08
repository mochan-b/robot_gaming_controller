/**
 * Web Gamepad API abstraction mirroring controller/gamepad.py.
 *
 * Output convention matches Python gamepad.py:
 *   leftStick()  → (x, y): +x=right, +y=forward (stick up)
 *   rightStick() → (x, y): +x=right, +y=up (stick up)
 *   dpad()       → (dx, dy): +dy=up, -dy=down
 */

import {
  cloneDefaultGamepadMapping,
  loadMappingForGamepad,
  normalizeGamepadMapping,
  resetMappingForGamepad,
  saveMappingForGamepad,
} from './gamepad_mapping.js';

const DEADZONE = 0.10;
const TRIGGER_THRESHOLD = 0.25;

function applyDeadzone(v) {
  if (Math.abs(v) < DEADZONE) return 0;
  return Math.sign(v) * (Math.abs(v) - DEADZONE) / (1 - DEADZONE);
}

export class GamepadState {
  constructor() {
    this.leftGripperOpen  = true;
    this.rightGripperOpen = true;
    this._gp          = null;
    this._controllerId = null;
    this._mapping     = cloneDefaultGamepadMapping();
    this._prevLB      = false;
    this._prevRB      = false;
    this._captureMode = false;
  }

  /** Call once per animation frame. Reads the current gamepad state and handles gripper toggles. */
  update() {
    // navigator.getGamepads() returns a snapshot; find first connected pad
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    this._gp = null;
    for (const gp of gps) {
      if (gp && gp.connected) {
        this._gp = gp;
        break;
      }
    }
    if (!this._gp) {
      this._controllerId = null;
      this._prevLB = false;
      this._prevRB = false;
      return;
    }

    if (this._gp.id !== this._controllerId) {
      this._controllerId = this._gp.id;
      this._mapping = loadMappingForGamepad(this._controllerId);
      this._syncToggleState();
    }

    const lbNow = this._btnByKey('btn_lb');
    const rbNow = this._btnByKey('btn_rb');

    if (!this._captureMode) {
      if (lbNow && !this._prevLB) this.leftGripperOpen  = !this.leftGripperOpen;
      if (rbNow && !this._prevRB) this.rightGripperOpen = !this.rightGripperOpen;
    }

    this._prevLB = lbNow;
    this._prevRB = rbNow;
  }

  get connected() { return !!this._gp; }
  get controllerId() { return this._controllerId; }
  get mapping() { return normalizeGamepadMapping(this._mapping); }
  get captureMode() { return this._captureMode; }

  _axis(i) {
    if (!this._gp || i >= this._gp.axes.length) return 0;
    return applyDeadzone(this._gp.axes[i]);
  }

  _btn(i) {
    if (!this._gp || !Number.isInteger(i) || i >= this._gp.buttons.length) return false;
    return this._gp.buttons[i].pressed;
  }

  _btnVal(i) {
    if (!this._gp || !Number.isInteger(i) || i >= this._gp.buttons.length) return 0;
    return this._gp.buttons[i].value;
  }

  _btnByKey(key) {
    return this._btn(this._mapping[key]);
  }

  _btnValByKey(key) {
    return this._btnVal(this._mapping[key]);
  }

  _syncToggleState() {
    this._prevLB = this._btnByKey('btn_lb');
    this._prevRB = this._btnByKey('btn_rb');
  }

  /** (x, y): +x=right, +y=forward. Web API Y is inverted (-1=up), so we negate. */
  leftStick()  { return [this._axis(0), -this._axis(1)]; }

  /** (x, y): +x=right, +y=up. Web API Y is inverted (-1=up), so we negate. */
  rightStick() { return [this._axis(2), -this._axis(3)]; }

  /** (dx, dy): +dy=up, -dy=down, +dx=right, -dx=left. */
  dpad() {
    const up    = this._btnByKey('btn_dpad_up') ? 1 : 0;
    const down  = this._btnByKey('btn_dpad_down') ? 1 : 0;
    const left  = this._btnByKey('btn_dpad_left') ? 1 : 0;
    const right = this._btnByKey('btn_dpad_right') ? 1 : 0;
    return [right - left, up - down];
  }

  /**
   * True when trigger is pressed past threshold.
   * Standard gamepad exposes LT/RT as button values in the range [0, 1].
   */
  triggerHeld(side) {
    const key = side === 'left' ? 'btn_lt' : 'btn_rt';
    return this._btnValByKey(key) > TRIGGER_THRESHOLD;
  }

  /** True while named button is held. name: 'a','b','x','y','lb','rb' */
  buttonHeld(name) {
    return this._btnByKey(`btn_${name}`);
  }

  setCaptureMode(active) {
    this._captureMode = !!active;
    this._syncToggleState();
  }

  buttonSnapshot() {
    if (!this._gp) return [];
    return this._gp.buttons.map(btn => btn.pressed || btn.value > TRIGGER_THRESHOLD);
  }

  setMapping(mapping) {
    this._mapping = normalizeGamepadMapping(mapping);
    this._syncToggleState();
  }

  saveMapping(mapping) {
    if (!this._controllerId) return false;
    const normalized = normalizeGamepadMapping(mapping);
    saveMappingForGamepad(this._controllerId, normalized);
    this.setMapping(normalized);
    return true;
  }

  resetMapping() {
    if (!this._controllerId) {
      this.setMapping(cloneDefaultGamepadMapping());
      return this.mapping;
    }

    resetMappingForGamepad(this._controllerId);
    this.setMapping(cloneDefaultGamepadMapping());
    return this.mapping;
  }
}
