#!/usr/bin/env python3
"""
Generate UR10e scene XML files:
  - models/universal_robots_ur10e/scene_with_gripper.xml   (single arm + Robotiq)
  - models/universal_robots_ur10e/scene_bimanual.xml       (two arms + grippers)

Usage:
    python tools/generate_ur10e_scenes.py
"""
import math
import pathlib
import mujoco

ROOT = pathlib.Path(__file__).resolve().parent.parent
UR10E_DIR   = ROOT / "models" / "universal_robots_ur10e"
ROBOTIQ_DIR = ROOT / "models" / "robotiq_2f85"


def _build_combined_arm(prefix: str = "") -> mujoco.MjSpec:
    """Load UR10e + Robotiq and return a combined MjSpec."""
    ur10e   = mujoco.MjSpec.from_file(str(UR10E_DIR / "ur10e.xml"))
    robotiq = mujoco.MjSpec.from_file(str(ROBOTIQ_DIR / "2f85.xml"))
    ur10e.attach(robotiq, site="attachment_site", prefix=f"{prefix}gripper_")
    return ur10e


def _add_scene_elements(spec: mujoco.MjSpec) -> None:
    """Add ground plane, lighting, and visual settings to a spec."""
    spec.visual.headlight.diffuse  = [0.6, 0.6, 0.6]
    spec.visual.headlight.ambient  = [0.3, 0.3, 0.3]
    spec.visual.headlight.specular = [0.0, 0.0, 0.0]
    spec.visual.rgba.haze          = [0.15, 0.25, 0.35, 1.0]
    spec.visual.global_.azimuth    = 120.0
    spec.visual.global_.elevation  = -20.0

    spec.stat.center = [0.4, 0.0, 0.4]
    spec.stat.extent = 1.0

    # Ground texture
    tex_sky = spec.add_texture()
    tex_sky.name    = "skybox"
    tex_sky.type    = mujoco.mjtTexture.mjTEXTURE_SKYBOX
    tex_sky.builtin = mujoco.mjtBuiltin.mjBUILTIN_GRADIENT
    tex_sky.rgb1    = [0.3, 0.5, 0.7]
    tex_sky.rgb2    = [0.0, 0.0, 0.0]
    tex_sky.width   = 512
    tex_sky.height  = 3072

    tex_ground = spec.add_texture()
    tex_ground.name    = "groundplane"
    tex_ground.type    = mujoco.mjtTexture.mjTEXTURE_2D
    tex_ground.builtin = mujoco.mjtBuiltin.mjBUILTIN_CHECKER
    tex_ground.mark    = mujoco.mjtMark.mjMARK_EDGE
    tex_ground.rgb1    = [0.2, 0.3, 0.4]
    tex_ground.rgb2    = [0.1, 0.2, 0.3]
    tex_ground.markrgb = [0.8, 0.8, 0.8]
    tex_ground.width   = 300
    tex_ground.height  = 300

    mat = spec.add_material()
    mat.name        = "groundplane"
    # NOTE: MjSpec serializer drops the texture reference; patched in _fix_groundplane_texture()
    mat.texuniform  = True
    mat.texrepeat   = [5.0, 5.0]
    mat.reflectance = 0.2

    wb = spec.worldbody
    light = wb.add_light()
    light.pos  = [0.0, 0.0, 1.5]
    light.dir  = [0.0, 0.0, -1.0]
    light.type = mujoco.mjtLightType.mjLIGHT_DIRECTIONAL

    floor = wb.add_geom()
    floor.name     = "floor"
    floor.size     = [0.0, 0.0, 0.05]
    floor.type     = mujoco.mjtGeom.mjGEOM_PLANE
    floor.material = "groundplane"


def _fix_groundplane_texture(path: pathlib.Path) -> None:
    """Patch the serialized XML to add texture='groundplane' to the groundplane material.

    MjSpec.to_file() drops the texture reference from the material element; this
    corrects it so the floor checker pattern is actually visible at runtime.
    """
    text = path.read_text()
    text = text.replace(
        '<material name="groundplane" texuniform="true"',
        '<material name="groundplane" texture="groundplane" texuniform="true"',
    )
    path.write_text(text)


def generate_single_arm(output_path: pathlib.Path) -> None:
    """Generate scene_with_gripper.xml for a single UR10e + Robotiq arm."""
    spec = _build_combined_arm()
    _add_scene_elements(spec)

    # Verify it compiles
    model = spec.compile()
    nu = model.nu
    ns = model.nsite
    print(f"  Single-arm: nu={nu}, nsite={ns}")

    spec.to_file(str(output_path))
    _fix_groundplane_texture(output_path)
    print(f"Written: {output_path}")


def _fix_bimanual_keyframe(path: pathlib.Path) -> None:
    """Replace the per-arm keyframes with a single combined 'home' keyframe."""
    arm_home  = "-1.5708 -1.5708 1.5708 -1.5708 -1.5708 0"
    grip_qpos = " 0 0 0 0 0 0 0 0"   # 8 passive gripper joints
    grip_ctrl = " 0"                  # 1 gripper actuator
    qpos = f"{arm_home}{grip_qpos} {arm_home}{grip_qpos}"
    ctrl = f"{arm_home}{grip_ctrl} {arm_home}{grip_ctrl}"
    home_key = f'    <key name="home" qpos="{qpos}" ctrl="{ctrl}"/>'

    text = path.read_text()
    # Replace the entire <keyframe>...</keyframe> block
    import re
    text = re.sub(
        r"<keyframe>.*?</keyframe>",
        f"<keyframe>\n{home_key}\n  </keyframe>",
        text,
        flags=re.DOTALL,
    )
    path.write_text(text)


def generate_bimanual(output_path: pathlib.Path) -> None:
    """Generate scene_bimanual.xml with two UR10e + Robotiq arms side by side."""
    # Build parent scene spec
    scene = mujoco.MjSpec()
    scene.modelname = "ur10e_bimanual"

    # Compiler settings - meshdir points to ur10e assets (gripper STLs copied there)
    scene.compiler.meshdir = str(UR10E_DIR / "assets")
    scene.option.integrator = mujoco.mjtIntegrator.mjINT_IMPLICITFAST

    _add_scene_elements(scene)
    scene.stat.center = [0.0, 0.0, 0.4]
    scene.stat.extent = 1.5

    # Load combined arm spec (UR10e + Robotiq)
    left_spec  = _build_combined_arm()
    right_spec = _build_combined_arm()

    # UR10e naturally extends toward +Y at home pose, so:
    #   Left arm  at Y=-0.7: no rotation     → faces +Y (toward right arm)
    #   Right arm at Y=+0.7: 180° around Z   → faces -Y (toward left arm)
    # 180° Z quaternion: w=cos(90°)=0, z=sin(90°)=1  → (0, 0, 0, 1)

    # Attach left arm to scene worldbody
    left_frame = scene.worldbody.add_frame()
    left_frame.pos  = [0.0, -0.74, 0.0]
    left_frame.quat = [1.0, 0.0, 0.0, 0.0]        # no rotation
    scene.attach(left_spec,  frame=left_frame, prefix="left_")

    # Attach right arm to scene worldbody
    right_frame = scene.worldbody.add_frame()
    right_frame.pos  = [0.0,  0.74, 0.0]
    right_frame.quat = [0.0, 0.0, 0.0, 1.0]       # 180° around Z
    scene.attach(right_spec, frame=right_frame, prefix="right_")

    model = scene.compile()
    print(f"  Bimanual: nu={model.nu}, nsite={model.nsite}, nq={model.nq}")
    for i in range(model.nu):
        aname = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_ACTUATOR, i)
        print(f"    actuator[{i}]: {aname}")

    scene.to_file(str(output_path))
    _fix_groundplane_texture(output_path)
    _fix_bimanual_keyframe(output_path)
    print(f"Written: {output_path}")


if __name__ == "__main__":
    single_out  = UR10E_DIR / "scene_with_gripper.xml"
    bimanual_out = UR10E_DIR / "scene_bimanual.xml"

    print("Generating single-arm scene...")
    generate_single_arm(single_out)

    print("\nGenerating bimanual scene...")
    generate_bimanual(bimanual_out)

    print("\nVerifying single-arm loads...")
    m = mujoco.MjModel.from_xml_path(str(single_out))
    print(f"  OK: nu={m.nu}, nsite={m.nsite}")

    print("\nVerifying bimanual loads...")
    m = mujoco.MjModel.from_xml_path(str(bimanual_out))
    print(f"  OK: nu={m.nu}, nsite={m.nsite}")

    print("\nDone.")
