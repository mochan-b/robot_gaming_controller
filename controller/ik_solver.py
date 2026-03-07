"""
Jacobian Damped Least Squares IK solver for MuJoCo position-controlled robots.

Usage:
    solver = IKSolver(model, data, "ee_site", ["joint1", ..., "joint7"], list(range(7)))
    # each sim step:
    solver.step(v_ee, dt)   # v_ee = [dx, dy, dz, droll, dpitch, dyaw]
"""

import numpy as np
import mujoco

LAMBDA = 0.01  # DLS damping factor


class IKSolver:
    """
    Damped-least-squares Jacobian IK for a single arm.

    Computes joint velocity from desired end-effector velocity and integrates
    it into the position-controller targets (data.ctrl).

    Args:
        model:        MjModel
        data:         MjData
        ee_site_name: name of the end-effector site (e.g. "ee_site")
        joint_names:  ordered list of arm joint names (e.g. ["joint1", ..., "joint7"])
        ctrl_indices: indices into data.ctrl for each arm joint (same order as joint_names)
    """

    def __init__(
        self,
        model: mujoco.MjModel,
        data: mujoco.MjData,
        ee_site_name: str,
        joint_names: list[str],
        ctrl_indices: list[int],
    ):
        self._model = model
        self._data = data

        self._site_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, ee_site_name)
        if self._site_id < 0:
            raise ValueError(f"Site '{ee_site_name}' not found in model.")

        # DOF address for each arm joint — used to slice columns from the Jacobian
        self._dof_indices = []
        for name in joint_names:
            jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, name)
            if jid < 0:
                raise ValueError(f"Joint '{name}' not found in model.")
            self._dof_indices.append(int(model.jnt_dofadr[jid]))

        self._ctrl_indices = list(ctrl_indices)

        # Cache control limits for clamping after integration
        self._ctrl_lo = model.actuator_ctrlrange[self._ctrl_indices, 0].copy()
        self._ctrl_hi = model.actuator_ctrlrange[self._ctrl_indices, 1].copy()

        self._nv = model.nv
        self._n  = len(self._dof_indices)

    def step(self, v_ee: np.ndarray, dt: float) -> None:
        """
        Integrate one IK step.

        Args:
            v_ee: desired EE velocity [dx, dy, dz, droll, dpitch, dyaw] (m/s, rad/s)
            dt:   timestep in seconds
        """
        # Full Jacobian from MuJoCo (analytically computed for current qpos)
        jacp = np.zeros((3, self._nv))
        jacr = np.zeros((3, self._nv))
        mujoco.mj_jacSite(self._model, self._data, jacp, jacr, self._site_id)

        # Slice to arm joints only → (6, n)
        J = np.vstack([jacp, jacr])[:, self._dof_indices]

        # Damped Least Squares: dq = J^T (J J^T + λ²I)^{-1} v_ee
        A  = J @ J.T + (LAMBDA ** 2) * np.eye(6)   # (6, 6)
        dq = J.T @ np.linalg.solve(A, v_ee)        # (n,)

        # Integrate into position-controller targets
        self._data.ctrl[self._ctrl_indices] += dq * dt

        # Clamp to actuator control ranges
        # (fancy list indexing returns a copy, so assign back explicitly)
        self._data.ctrl[self._ctrl_indices] = np.clip(
            self._data.ctrl[self._ctrl_indices],
            self._ctrl_lo,
            self._ctrl_hi,
        )
