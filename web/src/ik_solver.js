/**
 * Jacobian Damped Least-Squares IK solver — JS port of controller/ik_solver.py.
 *
 * Uses the analytical Jacobian from mujoco.mj_jacSite(), matching the Python implementation.
 *
 * Usage:
 *   const solver = new IKSolver(mujoco, model, data, 'ee_site', jointNames, ctrlIndices);
 *   solver.step(mujoco, [dx, dy, dz, droll, dpitch, dyaw], dt);
 */

const LAMBDA = 0.01;   // DLS damping factor

export class IKSolver {
  /**
   * @param {object}   mujoco      - mujoco-js module
   * @param {object}   model       - MjModel
   * @param {object}   data        - MjData  (passed here only to cache limits; step() takes data too)
   * @param {string}   eeSiteName  - end-effector site name
   * @param {string[]} jointNames  - ordered arm joint names
   * @param {number[]} ctrlIndices - indices into data.ctrl for each arm joint
   */
  constructor(mujoco, model, data, eeSiteName, jointNames, ctrlIndices) {
    this._mujoco = mujoco;
    this._model  = model;
    this._nv     = model.nv;
    this._n      = ctrlIndices.length;

    // Resolve site ID
    this._siteId = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE.value, eeSiteName);
    if (this._siteId < 0) throw new Error(`IKSolver: site '${eeSiteName}' not found`);

    // Resolve DOF addresses for each joint
    this._dofIndices = jointNames.map(name => {
      const jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT.value, name);
      if (jid < 0) throw new Error(`IKSolver: joint '${name}' not found`);
      return model.jnt_dofadr[jid];
    });

    this._ctrlIndices = ctrlIndices;

    // Cache control limits (actuator_ctrlrange: [nu x 2])
    this._ctrlLo = ctrlIndices.map(i => model.actuator_ctrlrange[i * 2]);
    this._ctrlHi = ctrlIndices.map(i => model.actuator_ctrlrange[i * 2 + 1]);

    // Pre-allocate Jacobian work arrays using MuJoCo WASM buffers
    this._jacpBuf = new mujoco.DoubleBuffer(3 * this._nv);
    this._jacrBuf = new mujoco.DoubleBuffer(3 * this._nv);
    this._jacp = this._jacpBuf.GetView();
    this._jacr = this._jacrBuf.GetView();
  }

  /**
   * Integrate one IK step into data.ctrl.
   * @param {object}   data - MjData (current simulation data)
   * @param {number[]} vEe  - desired EE velocity [dx, dy, dz, droll, dpitch, dyaw]
   * @param {number}   dt   - timestep in seconds
   */
  step(data, vEe, dt) {
    const mj = this._mujoco;
    const n  = this._n;
    const nv = this._nv;

    // Analytical Jacobian from MuJoCo (jacp: 3×nv linear, jacr: 3×nv angular, row-major)
    mj.mj_jacSite(this._model, data, this._jacpBuf, this._jacrBuf, this._siteId);

    // Refresh views in case WASM heap resized
    const jacp = this._jacpBuf.GetView();
    const jacr = this._jacrBuf.GetView();

    // Slice to arm DOF columns → (6 × n) Jacobian, row-major
    const J = new Float64Array(6 * n);
    for (let i = 0; i < n; i++) {
      const di = this._dofIndices[i];
      for (let row = 0; row < 3; row++) {
        J[row       * n + i] = jacp[row * nv + di];   // linear rows 0-2
        J[(row + 3) * n + i] = jacr[row * nv + di];   // angular rows 3-5
      }
    }

    const dq   = _dlsSolve(J, vEe, n);
    const ctrl = data.ctrl;

    for (let i = 0; i < n; i++) {
      const ci  = this._ctrlIndices[i];
      ctrl[ci]  = Math.min(this._ctrlHi[i], Math.max(this._ctrlLo[i], ctrl[ci] + dq[i] * dt));
    }
  }
}

// ── math ─────────────────────────────────────────────────────────────────────

/**
 * DLS solve: dq = J^T (J J^T + λ²I)^{-1} v
 * J: Float64Array (6×n, row-major),  v: length-6 array  → dq: Float64Array (n,)
 */
function _dlsSolve(J, v, n) {
  // A = J J^T + λ²I  (6×6)
  const A = new Float64Array(36);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      let s = i === j ? LAMBDA * LAMBDA : 0;
      for (let k = 0; k < n; k++) s += J[i * n + k] * J[j * n + k];
      A[i * 6 + j] = s;
    }
  }

  const x  = _solve6x6(A, v);
  const dq = new Float64Array(n);
  for (let k = 0; k < n; k++)
    for (let i = 0; i < 6; i++)
      dq[k] += J[i * n + k] * x[i];
  return dq;
}

/** Gaussian elimination with partial pivoting for 6×6 system Ax = b. */
function _solve6x6(A, b) {
  const N = 6;
  const aug = Array.from({ length: N }, (_, i) => {
    const row = Array.from(A.slice(i * N, (i + 1) * N));
    row.push(b[i]);
    return row;
  });

  for (let col = 0; col < N; col++) {
    let maxRow = col;
    for (let row = col + 1; row < N; row++)
      if (Math.abs(aug[row][col]) > Math.abs(aug[maxRow][col])) maxRow = row;
    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    const piv = aug[col][col];
    if (Math.abs(piv) < 1e-14) continue;
    for (let row = col + 1; row < N; row++) {
      const f = aug[row][col] / piv;
      for (let j = col; j <= N; j++) aug[row][j] -= f * aug[col][j];
    }
  }

  const x = new Float64Array(N);
  for (let i = N - 1; i >= 0; i--) {
    x[i] = aug[i][N];
    for (let j = i + 1; j < N; j++) x[i] -= aug[i][j] * x[j];
    x[i] /= aug[i][i];
  }
  return x;
}
