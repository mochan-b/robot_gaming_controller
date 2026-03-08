"""
Single-arm UR10e + Robotiq 2F-85 simulation with gamepad control.

Control mapping:
  Left stick X/Y    → EE translate X/Y
  D-pad up/down     → EE translate Z
  Right stick X/Y   → EE roll/pitch
  A held            → EE yaw +
  B held            → EE yaw −
  LB or RB          → toggle gripper

Run with:
    python sim1_single_arm_ur.py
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
    / "models" / "universal_robots_ur10e" / "scene_with_gripper.xml"
)

JOINT_NAMES  = [
    "shoulder_pan_joint", "shoulder_lift_joint", "elbow_joint",
    "wrist_1_joint", "wrist_2_joint", "wrist_3_joint",
]
CTRL_INDICES = list(range(6))   # actuators 0–5 = arm joints
GRIPPER_IDX    = 6              # Robotiq fingers_actuator
GRIPPER_OPEN   = 0              # 0 = fully open
GRIPPER_CLOSED = 255            # 255 = fully closed

IK_SITE = "gripper_pinch"

TRANSLATE_SPEED = 0.3   # m/s
ROTATE_SPEED    = 1.2   # rad/s
YAW_RATE        = 1.2   # rad/s


def set_gripper(data: mujoco.MjData, open_: bool) -> None:
    data.ctrl[GRIPPER_IDX] = GRIPPER_OPEN if open_ else GRIPPER_CLOSED


def read_velocity(gs: GamepadState) -> np.ndarray:
    lx, ly = gs.left_stick()   # +x right, +y forward
    rx, ry = gs.right_stick()  # +x right, +y up
    _, dz  = gs.dpad()         # +y = up on dpad

    v_ee = np.zeros(6)
    v_ee[0] = lx * TRANSLATE_SPEED   # X
    v_ee[1] = ly * TRANSLATE_SPEED   # Y
    v_ee[2] = dz * TRANSLATE_SPEED   # Z (always world up)
    v_ee[3] = -ry * ROTATE_SPEED     # roll
    v_ee[4] = rx * ROTATE_SPEED      # pitch
    if gs.button_held("a"):
        v_ee[5] += YAW_RATE
    if gs.button_held("b"):
        v_ee[5] -= YAW_RATE
    return v_ee


def main() -> None:
    print(f"Loading: {MODEL}")
    model = mujoco.MjModel.from_xml_path(str(MODEL))
    data  = mujoco.MjData(model)
    mujoco.mj_resetDataKeyframe(model, data, 0)
    mujoco.mj_forward(model, data)

    solver = IKSolver(model, data, IK_SITE, JOINT_NAMES, CTRL_INDICES)
    dt = model.opt.timestep

    try:
        gs = GamepadState(joystick_id=0)
    except RuntimeError as e:
        print(f"[ERROR] {e}")
        return

    print("\nGamepad ready. Launching viewer — close window to quit.\n")
    print("  Left stick    → translate X/Y")
    print("  D-pad up/down → translate Z")
    print("  Right stick   → roll/pitch")
    print("  A / B held    → yaw +/−")
    print("  LB or RB      → toggle gripper")

    with mujoco.viewer.launch_passive(model, data) as viewer:
        while viewer.is_running():
            gs.update()

            v_ee = read_velocity(gs)
            solver.step(v_ee, dt)
            set_gripper(data, gs.left_gripper_open)

            mujoco.mj_step(model, data)
            viewer.sync()

    os._exit(0)


if __name__ == "__main__":
    main()
