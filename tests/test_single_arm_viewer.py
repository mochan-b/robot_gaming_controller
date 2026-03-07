"""
Test step 1 — single Franka arm viewer.

Launches the MuJoCo interactive viewer with the single-arm scene at the
home keyframe. No controller required.

Run with:
    python tests/test_single_arm_viewer.py
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import mujoco
import mujoco.viewer

MODEL = (
    pathlib.Path(__file__).resolve().parent.parent
    / "models" / "franka_emika_panda" / "scene.xml"
)


def main():
    print(f"Loading: {MODEL}")
    model = mujoco.MjModel.from_xml_path(str(MODEL))
    data  = mujoco.MjData(model)
    mujoco.mj_resetDataKeyframe(model, data, 0)  # "home" pose
    mujoco.mj_forward(model, data)

    print(f"  Joints:    {model.njnt}")
    print(f"  Actuators: {model.nu}")
    print(f"  ee_site:   id={mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, 'ee_site')}")
    print("Launching viewer — close window or press Escape to quit.")

    mujoco.viewer.launch(model, data)


if __name__ == "__main__":
    main()
