"""
Visual gamepad tester — run with:
    python tests/test_gamepad_gui.py

Two panels:
  LEFT  — Interpreted view: sticks, triggers, d-pad, buttons using the active mapping.
  RIGHT — Raw diagnostics: every axis and button by index so you can spot wrong mappings.

Press Tab to toggle between panels. Press Escape or close window to quit.
"""

import sys
import pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import pygame
from controller.gamepad import GamepadState

# ---------------------------------------------------------------------------
# Colour palette
# ---------------------------------------------------------------------------
BG       = (28,  28,  34)
PANEL    = (45,  45,  54)
OUTLINE  = (100, 100, 115)
WHITE    = (235, 235, 240)
GREY     = (110, 110, 125)
ACTIVE   = (80,  200, 120)
INACTIVE = (55,  55,   66)
RED      = (220,  80,  80)
YELLOW   = (220, 180,  50)
BLUE     = (80,  140, 220)
PURPLE   = (160, 100, 220)

BTN_COLOURS = {
    "a":  ACTIVE,
    "b":  RED,
    "x":  BLUE,
    "y":  YELLOW,
    "lb": PURPLE,
    "rb": PURPLE,
}

W, H = 1000, 620


# ---------------------------------------------------------------------------
# Generic drawing helpers
# ---------------------------------------------------------------------------

def txt(surf, text, pos, font, colour=WHITE, center=False):
    img = font.render(text, True, colour)
    r   = img.get_rect()
    if center:
        r.center = pos
    else:
        r.topleft = pos
    surf.blit(img, r)


def draw_stick(surf, cx, cy, radius, sx, sy, label, font):
    pygame.draw.circle(surf, PANEL,   (cx, cy), radius)
    pygame.draw.circle(surf, OUTLINE, (cx, cy), radius, 2)
    pygame.draw.line(surf, GREY, (cx - radius, cy), (cx + radius, cy), 1)
    pygame.draw.line(surf, GREY, (cx, cy - radius), (cx, cy + radius), 1)
    dot_r = 10
    dx = int(cx + sx * (radius - dot_r))
    dy = int(cy - sy * (radius - dot_r))
    pygame.draw.circle(surf, ACTIVE, (dx, dy), dot_r)
    pygame.draw.circle(surf, WHITE,  (dx, dy), dot_r, 2)
    txt(surf, label,                 (cx, cy + radius + 16), font, GREY,  center=True)
    txt(surf, f"({sx:+.2f}, {sy:+.2f})", (cx, cy + radius + 32), font, WHITE, center=True)


def draw_trigger_bar(surf, x, y, w, h, value, label, font):
    """value in [0, 1]."""
    pygame.draw.rect(surf, PANEL,   (x, y, w, h), border_radius=6)
    pygame.draw.rect(surf, OUTLINE, (x, y, w, h), 2, border_radius=6)
    fh = int(h * max(0.0, min(1.0, value)))
    if fh:
        pygame.draw.rect(surf, ACTIVE, (x, y + h - fh, w, fh), border_radius=6)
    txt(surf, label,       (x + w // 2, y - 20), font, GREY,  center=True)
    txt(surf, f"{value:.2f}", (x + w // 2, y + h + 4), font, WHITE, center=True)


def draw_dpad(surf, cx, cy, cell, dx, dy, font):
    arrows = [
        ( 0, +1, "▲", (cx,      cy - cell)),
        ( 0, -1, "▼", (cx,      cy + cell)),
        (-1,  0, "◀", (cx - cell, cy)),
        (+1,  0, "▶", (cx + cell, cy)),
    ]
    for adx, ady, sym, (ax, ay) in arrows:
        active = (adx == dx and ady == dy)
        col = ACTIVE if active else INACTIVE
        r = (ax - cell // 2, ay - cell // 2, cell, cell)
        pygame.draw.rect(surf, col,     r, border_radius=4)
        pygame.draw.rect(surf, OUTLINE, r, 2, border_radius=4)
        txt(surf, sym, (ax, ay), font, WHITE, center=True)
    txt(surf, "D-pad", (cx, cy + cell + 16), font, GREY, center=True)
    dx2, dy2 = dx, dy
    txt(surf, f"({dx2:+d}, {dy2:+d})", (cx, cy + cell + 32), font, WHITE, center=True)


def draw_face_button(surf, cx, cy, radius, name, held, font):
    col = BTN_COLOURS.get(name, ACTIVE) if held else INACTIVE
    pygame.draw.circle(surf, col,    (cx, cy), radius)
    pygame.draw.circle(surf, OUTLINE,(cx, cy), radius, 2)
    txt(surf, name.upper(), (cx, cy), font, WHITE, center=True)


def draw_bumper(surf, x, y, w, h, name, held, font):
    col = BTN_COLOURS.get(name, ACTIVE) if held else INACTIVE
    pygame.draw.rect(surf, col,     (x, y, w, h), border_radius=8)
    pygame.draw.rect(surf, OUTLINE, (x, y, w, h), 2, border_radius=8)
    txt(surf, name.upper(), (x + w // 2, y + h // 2), font, WHITE, center=True)


def draw_gripper(surf, cx, cy, open_state, label, font):
    col  = ACTIVE if open_state else RED
    text = "OPEN" if open_state else "CLOSED"
    pygame.draw.circle(surf, PANEL, (cx, cy), 40)
    pygame.draw.circle(surf, col,   (cx, cy), 40, 4)
    txt(surf, text,  (cx, cy - 10), font, col,  center=True)
    txt(surf, label, (cx, cy + 10), font, GREY, center=True)


# ---------------------------------------------------------------------------
# Diagnostics panel helpers
# ---------------------------------------------------------------------------

def draw_axis_bar(surf, x, y, w, h, value, index, font):
    """Horizontal bar for a raw axis value in [-1, 1]."""
    pygame.draw.rect(surf, PANEL,   (x, y, w, h), border_radius=3)
    pygame.draw.rect(surf, OUTLINE, (x, y, w, h), 1, border_radius=3)
    mid = x + w // 2
    pygame.draw.line(surf, GREY, (mid, y), (mid, y + h), 1)
    fill = int((value + 1.0) / 2.0 * w)
    col  = ACTIVE if abs(value) > 0.1 else GREY
    if value >= 0:
        pygame.draw.rect(surf, col, (mid, y + 2, fill - w // 2, h - 4), border_radius=2)
    else:
        left = mid - (w // 2 - fill)
        pygame.draw.rect(surf, col, (left, y + 2, w // 2 - fill, h - 4), border_radius=2)
    txt(surf, f"Axis {index:2d}", (x - 52, y + h // 2), font, GREY, center=True)
    txt(surf, f"{value:+.3f}",    (x + w + 8, y + h // 2), font, WHITE, center=True)


def draw_raw_button(surf, x, y, size, index, held, font):
    col = ACTIVE if held else INACTIVE
    pygame.draw.rect(surf, col,     (x, y, size, size), border_radius=4)
    pygame.draw.rect(surf, OUTLINE, (x, y, size, size), 1, border_radius=4)
    txt(surf, str(index), (x + size // 2, y + size // 2), font, WHITE, center=True)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    pygame.init()
    screen = pygame.display.set_mode((W, H))
    pygame.display.set_caption("Gamepad Tester")
    clock = pygame.time.Clock()

    font_sm  = pygame.font.SysFont("monospace", 12)
    font_med = pygame.font.SysFont("monospace", 14, bold=True)
    font_lg  = pygame.font.SysFont("monospace", 17, bold=True)

    try:
        gs = GamepadState(0)
    except RuntimeError as e:
        print(f"ERROR: {e}")
        sys.exit(1)

    show_diagnostics = False

    while True:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                pygame.quit(); sys.exit()
            if event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    pygame.quit(); sys.exit()
                if event.key == pygame.K_TAB:
                    show_diagnostics = not show_diagnostics

        gs.update()

        lx, ly  = gs.left_stick()
        rx, ry  = gs.right_stick()
        dx, dy  = gs.dpad()
        lt_val  = gs.trigger_value("left")
        rt_val  = gs.trigger_value("right")

        screen.fill(BG)

        # Header
        tab_hint = "[Tab] Raw diagnostics" if not show_diagnostics else "[Tab] Interpreted view"
        txt(screen, f"{gs.name}   —   {tab_hint}   |   [Esc] Quit",
            (W // 2, 16), font_sm, GREY, center=True)
        txt(screen, f"Mapping: {gs._get_mapping_name(_load_mappings_cached())}",
            (W // 2, 32), font_sm, GREY, center=True)

        if not show_diagnostics:
            # ============================================================
            # INTERPRETED VIEW
            # ============================================================

            # LB bumper
            draw_bumper(screen, 50, 55, 110, 30, "lb", gs.button_held("lb"), font_med)
            # LT bar
            draw_trigger_bar(screen, 200, 55, 34, 90, lt_val, "LT", font_sm)
            # Left stick
            draw_stick(screen, 155, 240, 75, lx, ly, "Left Stick", font_sm)
            # D-pad
            draw_dpad(screen, 155, 420, 36, dx, dy, font_sm)

            # RB bumper
            draw_bumper(screen, W - 160, 55, 110, 30, "rb", gs.button_held("rb"), font_med)
            # RT bar
            draw_trigger_bar(screen, W - 234, 55, 34, 90, rt_val, "RT", font_sm)
            # Right stick
            draw_stick(screen, W - 155, 240, 75, rx, ry, "Right Stick", font_sm)
            # Face buttons (Y top, X left, B right, A bottom)
            bx, by, gap, br = W - 155, 420, 50, 20
            draw_face_button(screen, bx,       by - gap, br, "y", gs.button_held("y"), font_med)
            draw_face_button(screen, bx - gap, by,       br, "x", gs.button_held("x"), font_med)
            draw_face_button(screen, bx + gap, by,       br, "b", gs.button_held("b"), font_med)
            draw_face_button(screen, bx,       by + gap, br, "a", gs.button_held("a"), font_med)

            # Gripper status (centre)
            draw_gripper(screen, W // 2 - 80, 410, gs.left_gripper_open,  "L Grip", font_sm)
            draw_gripper(screen, W // 2 + 80, 410, gs.right_gripper_open, "R Grip", font_sm)

            # Mapping legend
            legend = [
                "Sim 1 (single arm):",
                "  Left stick X/Y → EE X/Y       D-pad up/down → EE Z",
                "  Right stick X/Y → Roll/Pitch   A=Yaw+  B=Yaw-",
                "  LB or RB → toggle gripper",
                "Sim 2 (bimanual):",
                "  Left stick → left arm X/Y    D-pad → left Z (or Yaw if LT held)",
                "  Right stick → right arm X/Y  Y/A → right Z (or Yaw if RT held)",
                "  LT / RT held → switch arm to rotation mode",
                "  LB → left gripper   RB → right gripper",
            ]
            for i, line in enumerate(legend):
                txt(screen, line, (W // 2, 470 + i * 16), font_sm, GREY, center=True)

        else:
            # ============================================================
            # RAW DIAGNOSTICS VIEW
            # ============================================================
            raw_axes    = gs.raw_axes()
            raw_buttons = gs.raw_buttons()
            raw_hats    = gs.raw_hats()

            txt(screen, "RAW AXES", (60, 55), font_lg, YELLOW)
            bar_w = 260
            for i, val in enumerate(raw_axes):
                ax_y = 80 + i * 28
                if ax_y > H - 40:
                    break
                draw_axis_bar(screen, 80, ax_y, bar_w, 18, val, i, font_sm)

            txt(screen, "RAW BUTTONS", (440, 55), font_lg, YELLOW)
            cols, size, pad = 8, 38, 6
            for i, held in enumerate(raw_buttons):
                col_i = i % cols
                row_i = i // cols
                bx2 = 440 + col_i * (size + pad)
                by2 = 80  + row_i * (size + pad)
                draw_raw_button(screen, bx2, by2, size, i, held, font_sm)

            txt(screen, "HATS (D-pad)", (440, 260), font_lg, YELLOW)
            for i, (hx, hy) in enumerate(raw_hats):
                txt(screen, f"Hat {i}: ({hx:+d}, {hy:+d})", (440, 290 + i * 22), font_sm, WHITE)

            # Show which axes the current mapping uses
            m = gs._m
            txt(screen, "ACTIVE MAPPING", (440, 360), font_lg, YELLOW)
            mapping_lines = [
                f"Left X   → axis {m['axis_left_x']}   ({raw_axes[m['axis_left_x']]:+.3f})" if m['axis_left_x'] < len(raw_axes) else "Left X  → [?]",
                f"Left Y   → axis {m['axis_left_y']}   ({raw_axes[m['axis_left_y']]:+.3f})" if m['axis_left_y'] < len(raw_axes) else "Left Y  → [?]",
                f"Right X  → axis {m['axis_right_x']}   ({raw_axes[m['axis_right_x']]:+.3f})" if m['axis_right_x'] < len(raw_axes) else "Right X → [?]",
                f"Right Y  → axis {m['axis_right_y']}   ({raw_axes[m['axis_right_y']]:+.3f})" if m['axis_right_y'] < len(raw_axes) else "Right Y → [?]",
                f"LT       → axis {m['axis_lt']}   ({raw_axes[m['axis_lt']]:+.3f})" if m['axis_lt'] < len(raw_axes) else "LT      → [?]",
                f"RT       → axis {m['axis_rt']}   ({raw_axes[m['axis_rt']]:+.3f})" if m['axis_rt'] < len(raw_axes) else "RT      → [?]",
                f"D-pad    → {m.get('dpad_type','hat')}",
                f"A/B/X/Y  → btn {m['btn_a']}/{m['btn_b']}/{m['btn_x']}/{m['btn_y']}",
                f"LB/RB    → btn {m['btn_lb']}/{m['btn_rb']}",
            ]
            for i, line in enumerate(mapping_lines):
                txt(screen, line, (440, 388 + i * 20), font_sm, WHITE)

        pygame.display.flip()
        clock.tick(60)


# Cache mappings to avoid re-reading JSON every frame
_mappings_cache = None
def _load_mappings_cached():
    global _mappings_cache
    if _mappings_cache is None:
        import json, pathlib
        path = pathlib.Path(__file__).resolve().parent.parent / "configs" / "controller_mappings.json"
        with open(path) as f:
            data = json.load(f)
        _mappings_cache = {k: v for k, v in data.items() if not k.startswith("_")}
    return _mappings_cache


if __name__ == "__main__":
    main()
