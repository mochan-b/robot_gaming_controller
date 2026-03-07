"""
Test the IKSolver with the single-arm Franka scene.

Runs without a viewer — just checks that commanding EE velocities
produces sensible joint-target changes.

Run with:
    python tests/test_ik_solver.py
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import numpy as np
import mujoco
from controller.ik_solver import IKSolver

MODEL = (
    pathlib.Path(__file__).resolve().parent.parent
    / "models" / "franka_emika_panda" / "scene.xml"
)

JOINT_NAMES = ["joint1", "joint2", "joint3", "joint4", "joint5", "joint6", "joint7"]
CTRL_INDICES = list(range(7))
DT = 0.002  # seconds


def make_solver():
    model = mujoco.MjModel.from_xml_path(str(MODEL))
    data  = mujoco.MjData(model)
    mujoco.mj_resetDataKeyframe(model, data, 0)
    mujoco.mj_forward(model, data)
    solver = IKSolver(model, data, "ee_site", JOINT_NAMES, CTRL_INDICES)
    return model, data, solver


def test_construction():
    """Solver constructs without error and finds the site."""
    model, data, solver = make_solver()
    assert solver._site_id >= 0, "ee_site not found"
    assert len(solver._dof_indices) == 7
    assert len(solver._ctrl_indices) == 7
    print("  PASS: construction")


def test_zero_velocity_does_nothing():
    """Zero v_ee → ctrl unchanged."""
    model, data, solver = make_solver()
    ctrl_before = data.ctrl[:7].copy()
    solver.step(np.zeros(6), DT)
    assert np.allclose(data.ctrl[:7], ctrl_before), "ctrl changed on zero velocity"
    print("  PASS: zero velocity → no change")


def test_translation_moves_ctrl():
    """Non-zero translation velocity → at least one ctrl changes."""
    model, data, solver = make_solver()
    ctrl_before = data.ctrl[:7].copy()
    v_ee = np.array([0.5, 0.0, 0.0, 0.0, 0.0, 0.0])  # move in +X
    solver.step(v_ee, DT)
    delta = data.ctrl[:7] - ctrl_before
    assert np.any(np.abs(delta) > 1e-10), "ctrl did not change for non-zero v_ee"
    print(f"  PASS: +X velocity → ctrl delta = {np.round(delta, 6)}")


def test_ctrl_stays_within_limits():
    """After many large-velocity steps ctrl must remain within actuator limits."""
    model, data, solver = make_solver()
    v_ee = np.array([2.0, 2.0, 2.0, 1.0, 1.0, 1.0])  # large velocity
    for _ in range(500):
        solver.step(v_ee, DT)
    lo = solver._ctrl_lo
    hi = solver._ctrl_hi
    ctrl = data.ctrl[CTRL_INDICES]
    assert np.all(ctrl >= lo - 1e-9), f"ctrl below lower limit: {ctrl} < {lo}"
    assert np.all(ctrl <= hi + 1e-9), f"ctrl above upper limit: {ctrl} > {hi}"
    print(f"  PASS: ctrl within limits after 500 large steps")
    print(f"         ctrl = {np.round(ctrl, 4)}")


def test_reversal():
    """Opposite velocities should move ctrl in opposite directions from the same start."""
    model, data, solver = make_solver()
    ctrl_start = data.ctrl[:7].copy()

    solver.step(np.array([1.0, 0.0, 0.0, 0.0, 0.0, 0.0]), DT)
    ctrl_pos = data.ctrl[:7].copy()

    # Reset
    data.ctrl[:7] = ctrl_start
    solver.step(np.array([-1.0, 0.0, 0.0, 0.0, 0.0, 0.0]), DT)
    ctrl_neg = data.ctrl[:7].copy()

    delta_pos = ctrl_pos - ctrl_start
    delta_neg = ctrl_neg - ctrl_start
    # The dominant joint deltas should have opposite signs
    dominant = np.argmax(np.abs(delta_pos))
    assert np.sign(delta_pos[dominant]) != np.sign(delta_neg[dominant]), \
        "Opposite velocities did not produce opposite ctrl changes"
    print(f"  PASS: reversal — dominant joint {dominant}: "
          f"+X→{delta_pos[dominant]:+.6f}  -X→{delta_neg[dominant]:+.6f}")


if __name__ == "__main__":
    print(f"Loading: {MODEL}\n")
    tests = [
        test_construction,
        test_zero_velocity_does_nothing,
        test_translation_moves_ctrl,
        test_ctrl_stays_within_limits,
        test_reversal,
    ]
    passed = 0
    for t in tests:
        try:
            t()
            passed += 1
        except AssertionError as e:
            print(f"  FAIL: {e}")
        except Exception as e:
            print(f"  ERROR: {e}")
    print(f"\n{passed}/{len(tests)} tests passed.")
