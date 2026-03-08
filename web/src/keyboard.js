/**
 * Keyboard input adapter with the same surface API as GamepadState.
 *
 * Single-arm:
 *   W / A / S / D
 *
 * Bimanual:
 *   Left arm  (leftStick):  W / A / S / D
 *   Right arm (rightStick): Arrow keys
 */

const TRACKED_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

function axis(pressed, posCode, negCode) {
  return (pressed.has(posCode) ? 1 : 0) - (pressed.has(negCode) ? 1 : 0);
}

export class KeyboardState {
  constructor(simId) {
    this.simId = simId;
    this.leftGripperOpen = true;
    this.rightGripperOpen = true;
    this._pressed = new Set();

    this._onKeyDown = e => {
      if (!TRACKED_KEYS.has(e.code)) return;
      this._pressed.add(e.code);
      e.preventDefault();
    };
    this._onKeyUp = e => {
      if (!TRACKED_KEYS.has(e.code)) return;
      this._pressed.delete(e.code);
      e.preventDefault();
    };
    this._onBlur = () => this._pressed.clear();

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp, { passive: false });
    window.addEventListener('blur', this._onBlur);
  }

  update() {}

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this._pressed.clear();
  }

  leftStick() {
    if (this.simId === 2) {
      return [
        axis(this._pressed, 'KeyD', 'KeyA'),
        axis(this._pressed, 'KeyW', 'KeyS'),
      ];
    }

    return [
      axis(this._pressed, 'KeyD', 'KeyA'),
      axis(this._pressed, 'KeyW', 'KeyS'),
    ];
  }

  rightStick() {
    if (this.simId !== 2) return [0, 0];
    return [
      axis(this._pressed, 'ArrowRight', 'ArrowLeft'),
      axis(this._pressed, 'ArrowUp', 'ArrowDown'),
    ];
  }

  dpad() { return [0, 0]; }
  triggerHeld() { return false; }
  buttonHeld() { return false; }
}
