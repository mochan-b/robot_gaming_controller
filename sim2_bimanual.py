"""
Bimanual Franka simulation with gamepad control.

Left arm control:
  LT not held → Left stick X/Y = translate X/Y,  D-pad up/down = translate Z
  LT held     → Left stick X/Y = roll/pitch,      D-pad up/down = yaw
  LB          → toggle left gripper

Right arm control:
  RT not held → Right stick X/Y = translate X/Y,  Y/A buttons = translate Z +/−
  RT held     → Right stick X/Y = roll/pitch,      Y/A buttons = yaw +/−
  RB          → toggle right gripper


Run with:
    python sim2_bimanual.py
"""

import os
import pathlib

import numpy as np
import mujoco
import mujoco.viewer
import pygame

from controller.gamepad import GamepadState
from controller.ik_solver import IKSolver

MODEL = (
    pathlib.Path(__file__).resolve().parent
    / "models" / "franka_emika_panda" / "scene_bimanual.xml"
)

LEFT_JOINT_NAMES  = [f"left_joint{i}"  for i in range(1, 8)]
RIGHT_JOINT_NAMES = [f"right_joint{i}" for i in range(1, 8)]

LEFT_CTRL_INDICES  = list(range(0, 7))   # left arm joints
LEFT_GRIPPER_IDX   = 7
RIGHT_CTRL_INDICES = list(range(8, 15))  # right arm joints
RIGHT_GRIPPER_IDX  = 15

GRIPPER_OPEN   = 255
GRIPPER_CLOSED = 0

TRANSLATE_SPEED = 0.3   # m/s
ROTATE_SPEED    = 1.2   # rad/s


def set_gripper(data: mujoco.MjData, idx: int, open_: bool) -> None:
    data.ctrl[idx] = GRIPPER_OPEN if open_ else GRIPPER_CLOSED


def read_left_velocity(gs: GamepadState) -> np.ndarray:
    lx, ly = gs.left_stick()
    _, dz  = gs.dpad()
    v = np.zeros(6)
    if gs.trigger_held("left"):
        v[3] = -lx * ROTATE_SPEED
        v[4] = -ly * ROTATE_SPEED
        v[5] = dz * ROTATE_SPEED
    else:
        v[0] = -ly * TRANSLATE_SPEED
        v[1] = lx * TRANSLATE_SPEED
        v[2] = dz * TRANSLATE_SPEED
    return v


def read_right_velocity(gs: GamepadState) -> np.ndarray:
    rx, ry = gs.right_stick()
    z_pos = 1.0 if gs.button_held("y") else 0.0
    z_neg = 1.0 if gs.button_held("a") else 0.0
    dz = z_pos - z_neg
    v = np.zeros(6)
    if gs.trigger_held("right"):
        v[3] = -rx * ROTATE_SPEED
        v[4] = -ry * ROTATE_SPEED
        v[5] = dz * ROTATE_SPEED
    else:
        v[0] = -ry * TRANSLATE_SPEED
        v[1] = rx * TRANSLATE_SPEED
        v[2] = dz * TRANSLATE_SPEED
    return v


def main() -> None:
    print(f"Loading: {MODEL}")
    model = mujoco.MjModel.from_xml_path(str(MODEL))
    data  = mujoco.MjData(model)
    mujoco.mj_resetDataKeyframe(model, data, 0)
    mujoco.mj_forward(model, data)

    left_solver  = IKSolver(model, data, "left_ee_site",  LEFT_JOINT_NAMES,  LEFT_CTRL_INDICES)
    right_solver = IKSolver(model, data, "right_ee_site", RIGHT_JOINT_NAMES, RIGHT_CTRL_INDICES)
    dt = model.opt.timestep

    try:
        gs = GamepadState(joystick_id=0)
    except RuntimeError as e:
        print(f"[ERROR] {e}")
        return

    print("\nGamepad ready. Launching viewer — close window to quit.\n")
    print("  LEFT ARM  (left stick + D-pad):  LT = rotation mode,  LB = gripper")
    print("  RIGHT ARM (right stick + Y/A):   RT = rotation mode,  RB = gripper")
  
    with mujoco.viewer.launch_passive(model, data) as viewer:
        while viewer.is_running():
            gs.update()

            left_v  = read_left_velocity(gs)
            right_v = read_right_velocity(gs)

            left_solver.step(left_v, dt)
            right_solver.step(right_v, dt)

            set_gripper(data, LEFT_GRIPPER_IDX,  gs.left_gripper_open)
            set_gripper(data, RIGHT_GRIPPER_IDX, gs.right_gripper_open)

            mujoco.mj_step(model, data)
            viewer.sync()

    os._exit(0)


if __name__ == "__main__":
    main()
