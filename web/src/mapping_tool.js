import {
  REBINDABLE_CONTROLS,
  cloneDefaultGamepadMapping,
} from './gamepad_mapping.js';

export class GamepadMappingTool {
  constructor({ gamepad, setStatus }) {
    this._gamepad = gamepad;
    this._setStatus = setStatus;

    this._button = document.getElementById('btn-map');
    this._panel = document.getElementById('mapping-panel');
    this._controllerEl = document.getElementById('mapping-controller');
    this._messageEl = document.getElementById('mapping-message');
    this._rowsEl = document.getElementById('mapping-rows');
    this._saveBtn = document.getElementById('btn-map-save');
    this._resetBtn = document.getElementById('btn-map-reset');
    this._closeBtn = document.getElementById('btn-map-close');

    this._open = false;
    this._dirty = false;
    this._capturingKey = null;
    this._capturePrev = [];
    this._boundControllerId = null;
    this._draftMapping = cloneDefaultGamepadMapping();

    this._button?.addEventListener('click', () => this.toggle());
    this._saveBtn?.addEventListener('click', () => this.save());
    this._resetBtn?.addEventListener('click', () => this.reset());
    this._closeBtn?.addEventListener('click', () => this.close());
    this._rowsEl?.addEventListener('click', e => this._handleRowClick(e));

    this._render();
  }

  get isCapturing() {
    return !!this._capturingKey;
  }

  update() {
    const controllerId = this._gamepad.controllerId;
    if (controllerId !== this._boundControllerId) {
      this._boundControllerId = controllerId;
      this._capturingKey = null;
      this._reloadDraft();

      if (controllerId) {
        this._setMessage(`Loaded mapping for ${controllerId}.`);
      } else {
        this._setMessage('Connect a controller to edit its mapping.');
      }
      this._render();
    }

    if (!this._capturingKey) return;
    this._pollCapture();
  }

  toggle() {
    if (this._open) {
      this.close();
      return;
    }

    this._open = true;
    this._reloadDraft();
    this._setMessage(
      this._gamepad.connected
        ? 'Click Capture, then press a physical button.'
        : 'Connect a controller to edit its mapping.',
    );
    this._render();
  }

  close() {
    this._capturingKey = null;
    this._gamepad.setCaptureMode(false);
    this._open = false;
    this._render();
  }

  save() {
    if (!this._gamepad.connected || !this._gamepad.controllerId) {
      this._setMessage('Connect a controller before saving.');
      this._render();
      return;
    }

    this._gamepad.saveMapping(this._draftMapping);
    this._dirty = false;
    this._reloadDraft();
    this._setMessage(`Saved mapping for ${this._gamepad.controllerId}.`);
    this._setStatus('Controller mapping saved.');
    this._render();
  }

  reset() {
    if (!this._gamepad.connected || !this._gamepad.controllerId) {
      this._setMessage('Connect a controller before resetting.');
      this._render();
      return;
    }

    this._capturingKey = null;
    this._gamepad.setCaptureMode(false);
    this._draftMapping = this._gamepad.resetMapping();
    this._dirty = false;
    this._setMessage(`Restored default mapping for ${this._gamepad.controllerId}.`);
    this._setStatus('Controller mapping reset to defaults.');
    this._render();
  }

  _reloadDraft() {
    this._draftMapping = this._gamepad.mapping;
    this._dirty = false;
  }

  _handleRowClick(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const captureButton = target.closest('[data-map-capture]');
    if (!(captureButton instanceof HTMLElement)) return;

    const key = captureButton.dataset.mapCapture;
    if (!key) return;

    if (!this._gamepad.connected) {
      this._setMessage('Connect a controller before capturing.');
      this._render();
      return;
    }

    this._capturingKey = key;
    this._capturePrev = this._gamepad.buttonSnapshot();
    this._gamepad.setCaptureMode(true);
    this._setMessage(`Listening for ${_labelFor(key)}...`);
    this._render();
  }

  _pollCapture() {
    if (!this._gamepad.connected) {
      this._capturingKey = null;
      this._gamepad.setCaptureMode(false);
      this._setMessage('Controller disconnected during capture.');
      this._render();
      return;
    }

    const current = this._gamepad.buttonSnapshot();
    let capturedIndex = -1;

    for (let i = 0; i < current.length; i++) {
      if (current[i] && !this._capturePrev[i]) {
        capturedIndex = i;
        break;
      }
    }

    this._capturePrev = current;
    if (capturedIndex < 0) return;

    const key = this._capturingKey;
    this._capturingKey = null;
    this._gamepad.setCaptureMode(false);

    this._draftMapping[key] = capturedIndex;
    this._dirty = true;
    this._setMessage(`${_labelFor(key)} mapped to button ${capturedIndex}. Save to apply.`);
    this._render();
  }

  _setMessage(message) {
    if (this._messageEl) this._messageEl.textContent = message;
  }

  _render() {
    if (this._button) this._button.classList.toggle('active', this._open);
    if (this._panel) this._panel.classList.toggle('visible', this._open);

    if (this._controllerEl) {
      this._controllerEl.textContent = this._gamepad.controllerId ?? 'No controller connected';
    }

    if (this._rowsEl) {
      this._rowsEl.innerHTML = REBINDABLE_CONTROLS.map(control => {
        const isCapturing = this._capturingKey === control.key;
        const value = this._draftMapping[control.key];
        return `
          <div class="mapping-row">
            <span class="mapping-name">${control.label}</span>
            <span class="mapping-value">btn ${value}</span>
            <button
              class="sim-btn mapping-capture${isCapturing ? ' active' : ''}"
              data-map-capture="${control.key}"
              ${!this._gamepad.connected ? 'disabled' : ''}
            >
              ${isCapturing ? 'Listening...' : 'Capture'}
            </button>
          </div>
        `;
      }).join('');
    }

    const canPersist = this._gamepad.connected && !!this._gamepad.controllerId;
    if (this._saveBtn) this._saveBtn.disabled = !canPersist || !this._dirty || this.isCapturing;
    if (this._resetBtn) this._resetBtn.disabled = !canPersist || this.isCapturing;
  }
}

function _labelFor(key) {
  return REBINDABLE_CONTROLS.find(control => control.key === key)?.label ?? key;
}
