"""
Visual IK test — single Franka arm.

Steps through all 6 EE degrees of freedom one at a time:
  +X, -X, +Y, -Y, +Z, -Z, +Roll, -Roll, +Pitch, -Pitch, +Yaw, -Yaw

Each movement runs for 1 second, then returns to home for 1 second.
The robot starts at the keyframe home pose (not straight up).

Run with:
    python tests/test_ik_visual.py
"""

import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import numpy as np
import mujoco
import mujoco.viewer
from controller.ik_solver import IKSolver

MODEL = (
    pathlib.Path(__file__).resolve().parent.parent
    / "models" / "franka_emika_panda" / "scene.xml"
)

JOINT_NAMES  = ["joint1", "joint2", "joint3", "joint4", "joint5", "joint6", "joint7"]
CTRL_INDICES = list(range(7))

TRANSLATE_SPEED = 0.15   # m/s
ROTATE_SPEED    = 0.6    # rad/s
MOVE_SECS       = 1.0    # seconds per direction
HOME_SECS       = 1.0    # seconds to settle back at home

MOVEMENTS = [
    ("+X  translation", np.array([TRANSLATE_SPEED, 0, 0, 0, 0, 0])),
    ("-X  translation", np.array([-TRANSLATE_SPEED, 0, 0, 0, 0, 0])),
    ("+Y  translation", np.array([0, TRANSLATE_SPEED, 0, 0, 0, 0])),
    ("-Y  translation", np.array([0, -TRANSLATE_SPEED, 0, 0, 0, 0])),
    ("+Z  translation", np.array([0, 0, TRANSLATE_SPEED, 0, 0, 0])),
    ("-Z  translation", np.array([0, 0, -TRANSLATE_SPEED, 0, 0, 0])),
    ("+Roll  rotation", np.array([0, 0, 0, ROTATE_SPEED, 0, 0])),
    ("-Roll  rotation", np.array([0, 0, 0, -ROTATE_SPEED, 0, 0])),
    ("+Pitch rotation", np.array([0, 0, 0, 0, ROTATE_SPEED, 0])),
    ("-Pitch rotation", np.array([0, 0, 0, 0, -ROTATE_SPEED, 0])),
    ("+Yaw   rotation", np.array([0, 0, 0, 0, 0, ROTATE_SPEED])),
    ("-Yaw   rotation", np.array([0, 0, 0, 0, 0, -ROTATE_SPEED])),
]


def interpolate_to_home(model, data, home_ctrl, steps, viewer):
    """Smoothly interpolate ctrl from current position back to home over `steps` steps."""
    start_ctrl = data.ctrl[CTRL_INDICES].copy()
    for i in range(steps):
        if not viewer.is_running():
            return
        t = (i + 1) / steps  # 0→1
        data.ctrl[CTRL_INDICES] = (1 - t) * start_ctrl + t * home_ctrl
        mujoco.mj_step(model, data)
        viewer.sync()


def main():
    print(f"Loading: {MODEL}")
    model = mujoco.MjModel.from_xml_path(str(MODEL))
    data  = mujoco.MjData(model)

    # Start at the keyframe home pose
    mujoco.mj_resetDataKeyframe(model, data, 0)
    mujoco.mj_forward(model, data)

    home_ctrl = data.ctrl[CTRL_INDICES].copy()
    print(f"Home ctrl: {np.round(home_ctrl, 4)}")

    solver = IKSolver(model, data, "ee_site", JOINT_NAMES, CTRL_INDICES)

    dt      = model.opt.timestep
    move_steps = int(MOVE_SECS / dt)
    home_steps = int(HOME_SECS / dt)

    print("\nStarting visual test — close the viewer window to quit.")
    print("Movements: +/-X, +/-Y, +/-Z translation, then +/-Roll/Pitch/Yaw rotation\n")

    with mujoco.viewer.launch_passive(model, data) as viewer:
        # Let the robot settle at home before the first move
        for _ in range(home_steps):
            if not viewer.is_running():
                return
            mujoco.mj_step(model, data)
            viewer.sync()

        for label, v_ee in MOVEMENTS:
            if not viewer.is_running():
                break

            print(f"  {label}")

            # --- Move phase ---
            for _ in range(move_steps):
                if not viewer.is_running():
                    return
                solver.step(v_ee, dt)
                mujoco.mj_step(model, data)
                viewer.sync()

            if not viewer.is_running():
                break

            # --- Return to home phase (smooth interpolation) ---
            interpolate_to_home(model, data, home_ctrl, home_steps, viewer)

        print("\nAll movements done. Close the viewer window to exit.")
        while viewer.is_running():
            mujoco.mj_step(model, data)
            viewer.sync()

        os._exit(0)


if __name__ == "__main__":
    main()
