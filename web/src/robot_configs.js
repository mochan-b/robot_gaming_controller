const FRANKA_SINGLE = {
  description: 'Franka Single Arm',
  modelUrl: './models/franka_emika_panda/scene.xml',
  arm: {
    ikSite: 'ee_site',
    jointNames: ['joint1', 'joint2', 'joint3', 'joint4', 'joint5', 'joint6', 'joint7'],
    ctrlIndices: [0, 1, 2, 3, 4, 5, 6],
  },
  gripper: {
    index: 7,
    open: 255,
    closed: 0,
  },
};

const FRANKA_BIMANUAL = {
  description: 'Franka Bimanual',
  modelUrl: './models/franka_emika_panda/scene_bimanual.xml',
  leftArm: {
    ikSite: 'left_ee_site',
    jointNames: [
      'left_joint1', 'left_joint2', 'left_joint3', 'left_joint4',
      'left_joint5', 'left_joint6', 'left_joint7',
    ],
    ctrlIndices: [0, 1, 2, 3, 4, 5, 6],
  },
  rightArm: {
    ikSite: 'right_ee_site',
    jointNames: [
      'right_joint1', 'right_joint2', 'right_joint3', 'right_joint4',
      'right_joint5', 'right_joint6', 'right_joint7',
    ],
    ctrlIndices: [8, 9, 10, 11, 12, 13, 14],
  },
  leftGripper: {
    index: 7,
    open: 255,
    closed: 0,
  },
  rightGripper: {
    index: 15,
    open: 255,
    closed: 0,
  },
};

const UR10E_SINGLE = {
  description: 'UR10e Single Arm',
  modelUrl: './models/universal_robots_ur10e/scene_with_gripper.xml',
  arm: {
    ikSite: 'gripper_pinch',
    jointNames: [
      'shoulder_pan_joint',
      'shoulder_lift_joint',
      'elbow_joint',
      'wrist_1_joint',
      'wrist_2_joint',
      'wrist_3_joint',
    ],
    ctrlIndices: [0, 1, 2, 3, 4, 5],
  },
  gripper: {
    index: 6,
    open: 0,
    closed: 255,
  },
};

const UR10E_BIMANUAL = {
  description: 'UR10e Bimanual',
  modelUrl: './models/universal_robots_ur10e/scene_bimanual.xml',
  leftArm: {
    ikSite: 'left_gripper_pinch',
    jointNames: [
      'left_shoulder_pan_joint',
      'left_shoulder_lift_joint',
      'left_elbow_joint',
      'left_wrist_1_joint',
      'left_wrist_2_joint',
      'left_wrist_3_joint',
    ],
    ctrlIndices: [0, 1, 2, 3, 4, 5],
  },
  rightArm: {
    ikSite: 'right_gripper_pinch',
    jointNames: [
      'right_shoulder_pan_joint',
      'right_shoulder_lift_joint',
      'right_elbow_joint',
      'right_wrist_1_joint',
      'right_wrist_2_joint',
      'right_wrist_3_joint',
    ],
    ctrlIndices: [7, 8, 9, 10, 11, 12],
  },
  leftGripper: {
    index: 6,
    open: 0,
    closed: 255,
  },
  rightGripper: {
    index: 13,
    open: 0,
    closed: 255,
  },
};

export const DEFAULT_ROBOT_ID = 'franka';
export const DEFAULT_SIM_ID = 1;

export const ROBOT_CONFIGS = {
  franka: {
    label: 'Franka',
    sims: {
      1: FRANKA_SINGLE,
      2: FRANKA_BIMANUAL,
    },
  },
  ur10e: {
    label: 'UR10e',
    sims: {
      1: UR10E_SINGLE,
      2: UR10E_BIMANUAL,
    },
  },
};

export function normalizeRobotId(robotId) {
  return ROBOT_CONFIGS[robotId] ? robotId : DEFAULT_ROBOT_ID;
}

export function normalizeSimId(simId) {
  return simId === 2 ? 2 : DEFAULT_SIM_ID;
}

export function getRobotConfig(robotId) {
  return ROBOT_CONFIGS[normalizeRobotId(robotId)];
}

export function getSimConfig(robotId, simId) {
  const normalizedRobotId = normalizeRobotId(robotId);
  const normalizedSimId = normalizeSimId(simId);
  return ROBOT_CONFIGS[normalizedRobotId].sims[normalizedSimId];
}

export function buildSimUrl(robotId, simId, pathname = window.location.pathname) {
  const params = new URLSearchParams();
  params.set('robot', normalizeRobotId(robotId));
  params.set('sim', String(normalizeSimId(simId)));
  return `${pathname}?${params.toString()}`;
}
