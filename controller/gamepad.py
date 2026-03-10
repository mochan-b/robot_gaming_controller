"""
Gamepad abstraction using per-controller axis/button mappings.

Mappings are loaded from configs/controller_mappings.json by matching the
controller's reported name. Falls back to "default" if no entry is found.

Normalised outputs (after mapping + deadzone):
  left_stick()   → (x, y)  x: left=-1/right=+1,  y: back=-1/forward=+1
  right_stick()  → (x, y)  same convention
  dpad()         → (x, y)  int  x: left=-1/right=+1,  y: down=-1/up=+1
  trigger_held() → bool    True when trigger is pressed past TRIGGER_THRESHOLD
  get_axis()     → float   raw axis by mapping key, deadzone applied
"""

import json
import pathlib
import pygame

DEADZONE          = 0.10
TRIGGER_THRESHOLD = 0.25   # fraction of full trigger travel to count as "held"

_MAPPINGS_PATH = (
    pathlib.Path(__file__).resolve().parent.parent / "configs" / "controller_mappings.json"
)


def _load_mappings() -> dict:
    with open(_MAPPINGS_PATH) as f:
        data = json.load(f)
    # Strip comment keys
    return {k: v for k, v in data.items() if not k.startswith("_")}


def _find_mapping(name: str, mappings: dict) -> dict:
    """Return the mapping for `name`, falling back to partial word match then default."""
    if name in mappings:
        return mappings[name]
    # Try case-insensitive word-level overlap: significant words shared between key and name
    import re
    name_words = set(re.findall(r"[a-z0-9]+", name.lower()))
    STOPWORDS  = {"the", "for", "rev", "pad", "con", "usb", "hid", "and", "controller", "wireless", "gamepad", "joystick"}
    for key, mapping in mappings.items():
        if key == "default":
            continue
        key_words = set(re.findall(r"[a-z0-9]+", key.lower())) - STOPWORDS
        shared    = name_words & key_words
        # Require at least 2 significant shared words, or 1 word ≥ 4 chars
        if len(shared) >= 2 or any(len(w) >= 4 for w in shared):
            print(f"[gamepad] No exact mapping for '{name}', using '{key}'")
            return mapping
    print(
        f"[gamepad] WARNING: No mapping found for '{name}'. "
        f"Using default. Add an entry to configs/controller_mappings.json if axes are wrong."
    )
    return mappings["default"]


def _apply_deadzone(value: float) -> float:
    if abs(value) < DEADZONE:
        return 0.0
    sign = 1.0 if value > 0 else -1.0
    return sign * (abs(value) - DEADZONE) / (1.0 - DEADZONE)


class GamepadState:
    """
    Wraps a pygame Joystick with controller-specific axis/button mapping.

    Usage:
        gs = GamepadState(joystick_id=0)
        while running:
            gs.update()          # call once per frame
            lx, ly = gs.left_stick()
            ...
    """

    def __init__(self, joystick_id: int = 0):
        if not pygame.get_init():
            pygame.init()
        pygame.joystick.init()

        count = pygame.joystick.get_count()
        if count == 0:
            raise RuntimeError("No gamepad detected. Connect a controller and try again.")
        if joystick_id >= count:
            raise RuntimeError(
                f"Joystick id {joystick_id} not found (only {count} connected)."
            )

        self._joy = pygame.joystick.Joystick(joystick_id)
        self._joy.init()
        self.name = self._joy.get_name()
        print(f"[gamepad] Connected: {self.name}")

        mappings = _load_mappings()
        self._m = _find_mapping(self.name, mappings)
        print(f"[gamepad] Mapping:   {self._get_mapping_name(mappings)}")

        self._prev_buttons: dict[int, bool] = {}
        self._curr_buttons: dict[int, bool] = {}

        self.left_gripper_open  = True
        self.right_gripper_open = True

    def _get_mapping_name(self, mappings: dict) -> str:
        for k, v in mappings.items():
            if v is self._m:
                return k
        return "default"

    # ------------------------------------------------------------------
    # Update — call once per simulation step
    # ------------------------------------------------------------------

    def update(self) -> None:
        """Process events and refresh button state. Call once per frame."""
        pygame.event.pump()
        self._prev_buttons = dict(self._curr_buttons)
        n = self._joy.get_numbuttons()
        self._curr_buttons = {i: bool(self._joy.get_button(i)) for i in range(n)}

        if self.button_pressed("lb"):
            self.left_gripper_open = not self.left_gripper_open
        if self.button_pressed("rb"):
            self.right_gripper_open = not self.right_gripper_open

    # ------------------------------------------------------------------
    # Sticks
    # ------------------------------------------------------------------

    def _axis(self, key: str) -> float:
        """Read a mapped axis with deadzone applied."""
        idx = self._m[key]
        return _apply_deadzone(self._joy.get_axis(idx))

    def left_stick(self) -> tuple[float, float]:
        """(x, y): +x = right, +y = forward (left-stick-up)."""
        return self._axis("axis_left_x"), -self._axis("axis_left_y")

    def right_stick(self) -> tuple[float, float]:
        """(x, y): +x = right, +y = up (right-stick-up)."""
        return self._axis("axis_right_x"), -self._axis("axis_right_y")

    # ------------------------------------------------------------------
    # D-pad
    # ------------------------------------------------------------------

    def dpad(self) -> tuple[int, int]:
        """
        D-pad as (x, y) integers.
        x ∈ {-1, 0, +1}: -1 = left,  +1 = right
        y ∈ {-1, 0, +1}: -1 = down,  +1 = up
        """
        dtype = self._m.get("dpad_type", "hat")

        if dtype == "hat":
            if self._joy.get_numhats() == 0:
                return (0, 0)
            x, y = self._joy.get_hat(self._m.get("hat_index", 0))
            return (x, y)  # pygame hat already uses +y=up convention

        if dtype == "axis":
            raw_x = self._joy.get_axis(self._m["dpad_axis_x"])
            raw_y = self._joy.get_axis(self._m["dpad_axis_y"])
            dx = 0 if abs(raw_x) < 0.5 else (1 if raw_x > 0 else -1)
            dy = 0 if abs(raw_y) < 0.5 else (1 if raw_y > 0 else -1)
            if self._m.get("dpad_y_invert", False):
                dy = -dy
            return (dx, dy)

        if dtype == "buttons":
            x, y = 0, 0
            if self.button_held_idx(self._m["btn_dpad_right"]): x = +1
            if self.button_held_idx(self._m["btn_dpad_left"]):  x = -1
            if self.button_held_idx(self._m["btn_dpad_up"]):    y = +1
            if self.button_held_idx(self._m["btn_dpad_down"]):  y = -1
            return (x, y)

        return (0, 0)

    # ------------------------------------------------------------------
    # Triggers
    # ------------------------------------------------------------------

    def trigger_value(self, side: str) -> float:
        """Trigger position in [0.0, 1.0]. 0 = released, 1 = fully pressed."""
        key = "axis_lt" if side == "left" else "axis_rt"
        raw = self._joy.get_axis(self._m[key])
        lo, hi = self._m.get("trigger_range", [-1, 1])
        return (raw - lo) / (hi - lo)

    def trigger_held(self, side: str) -> bool:
        """True if the trigger is pressed past TRIGGER_THRESHOLD."""
        return self.trigger_value(side) > TRIGGER_THRESHOLD

    # ------------------------------------------------------------------
    # Buttons (by logical name: "a","b","x","y","lb","rb")
    # ------------------------------------------------------------------

    def _btn_idx(self, name: str) -> int:
        return self._m[f"btn_{name}"]

    def button_held(self, name: str) -> bool:
        """True while the named button is held. name: 'a','b','x','y','lb','rb'."""
        return self._curr_buttons.get(self._btn_idx(name), False)

    def button_pressed(self, name: str) -> bool:
        """True only on the frame the named button transitions released → held."""
        idx = self._btn_idx(name)
        return (
            self._curr_buttons.get(idx, False)
            and not self._prev_buttons.get(idx, False)
        )

    def button_held_idx(self, idx: int) -> bool:
        """Held check by raw button index (used internally for dpad buttons)."""
        return self._curr_buttons.get(idx, False)

    # ------------------------------------------------------------------
    # Diagnostics
    # ------------------------------------------------------------------

    def raw_axes(self) -> list[float]:
        return [self._joy.get_axis(i) for i in range(self._joy.get_numaxes())]

    def raw_buttons(self) -> list[bool]:
        return [bool(self._joy.get_button(i)) for i in range(self._joy.get_numbuttons())]

    def raw_hats(self) -> list[tuple[int, int]]:
        return [self._joy.get_hat(i) for i in range(self._joy.get_numhats())]
