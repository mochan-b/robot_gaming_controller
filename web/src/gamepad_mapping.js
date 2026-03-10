const STORAGE_PREFIX = 'robot-controller-web.mapping';

export const DEFAULT_GAMEPAD_MAPPING = Object.freeze({
  axis_left_x:  0,
  axis_left_y:  1,
  axis_right_x: 3,
  axis_right_y: 4,
  btn_a: 0,
  btn_b: 1,
  btn_x: 2,
  btn_y: 3,
  btn_lb: 4,
  btn_rb: 5,
  btn_lt: 6,
  btn_rt: 7,
  axis_lt: 2,
  axis_rt: 5,
  trigger_range: [-1, 1],
  dpad_type:    'axis',
  dpad_axis_x:  6,
  dpad_axis_y:  7,
  btn_dpad_up: 12,
  btn_dpad_down: 13,
  btn_dpad_left: 14,
  btn_dpad_right: 15,
});

export const REBINDABLE_CONTROLS = [
  { key: 'btn_a',          label: 'A / right-arm Z-' },
  { key: 'btn_b',          label: 'B / single yaw-' },
  { key: 'btn_y',          label: 'Y / right-arm Z+' },
  { key: 'btn_lb',         label: 'LB / left gripper' },
  { key: 'btn_rb',         label: 'RB / right gripper' },
  { key: 'btn_lt',         label: 'LT / left rotate mode' },
  { key: 'btn_rt',         label: 'RT / right rotate mode' },
  { key: 'btn_dpad_up',    label: 'D-pad up' },
  { key: 'btn_dpad_down',  label: 'D-pad down' },
  { key: 'btn_dpad_left',  label: 'D-pad left' },
  { key: 'btn_dpad_right', label: 'D-pad right' },
];

export function cloneDefaultGamepadMapping() {
  return { ...DEFAULT_GAMEPAD_MAPPING };
}

export function normalizeGamepadMapping(mapping) {
  const normalized = cloneDefaultGamepadMapping();

  if (!mapping || typeof mapping !== 'object') return normalized;

  for (const [key, fallback] of Object.entries(DEFAULT_GAMEPAD_MAPPING)) {
    const value = mapping[key];
    if (key === 'dpad_type') {
      normalized[key] = (value === 'axis' || value === 'buttons') ? value : fallback;
    } else if (key === 'trigger_range') {
      normalized[key] = (Array.isArray(value) && value.length === 2) ? value : fallback;
    } else {
      normalized[key] = Number.isInteger(value) && value >= 0 ? value : fallback;
    }
  }

  return normalized;
}

export function loadMappingForGamepad(gamepadId) {
  if (!gamepadId) return cloneDefaultGamepadMapping();

  try {
    const raw = window.localStorage.getItem(_storageKey(gamepadId));
    if (!raw) return cloneDefaultGamepadMapping();
    return normalizeGamepadMapping(JSON.parse(raw));
  } catch (_) {
    return cloneDefaultGamepadMapping();
  }
}

export function saveMappingForGamepad(gamepadId, mapping) {
  if (!gamepadId) return;

  const normalized = normalizeGamepadMapping(mapping);
  try {
    window.localStorage.setItem(_storageKey(gamepadId), JSON.stringify(normalized));
  } catch (_) {}
}

export function resetMappingForGamepad(gamepadId) {
  if (!gamepadId) return;
  try {
    window.localStorage.removeItem(_storageKey(gamepadId));
  } catch (_) {}
}

function _storageKey(gamepadId) {
  return `${STORAGE_PREFIX}:${gamepadId}`;
}
