/**
 * Web Gamepad API abstraction mirroring controller/gamepad.py.
 *
 * Uses the W3C Standard Gamepad layout (Chrome/Firefox on Xbox/generic controllers):
 *   Axes:    0=leftX, 1=leftY(-=up), 2=rightX, 3=rightY(-=up)
 *   Buttons: 0=A, 1=B, 2=X, 3=Y, 4=LB, 5=RB, 6=LT(value 0-1), 7=RT(value 0-1)
 *            12=DPad-Up, 13=DPad-Down, 14=DPad-Left, 15=DPad-Right
 *
 * Output convention matches Python gamepad.py:
 *   leftStick()  → (x, y): +x=right, +y=forward (stick up)
 *   rightStick() → (x, y): +x=right, +y=up (stick up)
 *   dpad()       → (dx, dy): +dy=up, -dy=down
 */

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
    this._gp     = null;
    this._prevLB = false;
    this._prevRB = false;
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
    if (!this._gp) return;

    const lbNow = this._btn(4);
    const rbNow = this._btn(5);

    if (lbNow && !this._prevLB) this.leftGripperOpen  = !this.leftGripperOpen;
    if (rbNow && !this._prevRB) this.rightGripperOpen = !this.rightGripperOpen;

    this._prevLB = lbNow;
    this._prevRB = rbNow;
  }

  get connected() { return !!this._gp; }

  _axis(i) {
    if (!this._gp || i >= this._gp.axes.length) return 0;
    return applyDeadzone(this._gp.axes[i]);
  }

  _btn(i) {
    if (!this._gp || i >= this._gp.buttons.length) return false;
    return this._gp.buttons[i].pressed;
  }

  _btnVal(i) {
    if (!this._gp || i >= this._gp.buttons.length) return 0;
    return this._gp.buttons[i].value;
  }

  /** (x, y): +x=right, +y=forward. Web API Y is inverted (-1=up), so we negate. */
  leftStick()  { return [this._axis(0), -this._axis(1)]; }

  /** (x, y): +x=right, +y=up. Web API Y is inverted (-1=up), so we negate. */
  rightStick() { return [this._axis(2), -this._axis(3)]; }

  /** (dx, dy): +dy=up, -dy=down, +dx=right, -dx=left. */
  dpad() {
    const up    = this._btn(12) ? 1 : 0;
    const down  = this._btn(13) ? 1 : 0;
    const left  = this._btn(14) ? 1 : 0;
    const right = this._btn(15) ? 1 : 0;
    return [right - left, up - down];
  }

  /**
   * True when trigger is pressed past threshold.
   * Standard gamepad exposes LT as buttons[6].value, RT as buttons[7].value (0–1).
   */
  triggerHeld(side) {
    const idx = side === 'left' ? 6 : 7;
    return this._btnVal(idx) > TRIGGER_THRESHOLD;
  }

  /** True while named button is held. name: 'a','b','x','y','lb','rb' */
  buttonHeld(name) {
    const map = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5 };
    return this._btn(map[name] ?? -1);
  }
}
