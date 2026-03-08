# Robot Control with Game Controller

Control bimanual robots using a gaming controller.

![alt text](./docs/img/bimanual.png)

MuJoCo-based robot control demos for Franka Panda and UR10e robots using game controllers, with both Python viewer entrypoints and a browser-based web interface.

## What Is In This Repo

- Python MuJoCo simulations for:
  - Franka single-arm
  - Franka bimanual
  - UR10e + Robotiq 2F-85 single-arm
  - UR10e + Robotiq 2F-85 bimanual
- A shared Jacobian damped least-squares IK solver in `controller/`
- A Vite + `mujoco-js` web app in `web/`
- MuJoCo models in `models/`

## Requirements

Python:

- Python 3.10+ recommended
- MuJoCo-compatible graphics environment
- A connected gamepad for the Python viewer flows

Install Python dependencies:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Web:

- Node.js 18+ recommended

Install web dependencies:

```bash
cd web
npm install
```

## Running The Python Sims

From the repo root:

```bash
python sim1_single_arm.py
python sim2_bimanual.py
python sim1_single_arm_ur.py
python sim2_bimanual_ur.py
```

These launch MuJoCo's interactive viewer and expect a gamepad.

## Running The Web App

From `web/`:

```bash
npm run dev
```

Then open the local Vite URL in your browser.

Supported web modes:

- Default: `/?robot=franka&sim=1`
- Franka bimanual: `/?robot=franka&sim=2`
- UR10e single-arm: `/?robot=ur10e&sim=1`
- UR10e bimanual: `/?robot=ur10e&sim=2`

The web UI includes:

- robot selection between Franka and UR10e
- single-arm and bimanual mode selection
- reset-to-home
- controller remapping
- runtime speed control

## Controls

Single-arm:

- Left stick: translate X/Y
- D-pad up/down: translate Z
- Right stick: roll/pitch
- A / B: yaw plus/minus
- LB / RB: gripper toggle

Bimanual:

- Left arm uses left stick + D-pad, with LT for rotation mode
- Right arm uses right stick + Y/A, with RT for rotation mode
- LB / RB toggle left/right grippers

The web app also supports keyboard input alongside gamepad input.

## Tests

The repo includes viewer and solver checks in `tests/`, for example:

```bash
python tests/test_ik_solver.py
python tests/test_single_arm_viewer.py
python tests/test_bimanual_viewer.py
```

For the web app:

```bash
cd web
npm run build
```
