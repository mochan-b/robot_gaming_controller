#!/usr/bin/env python3
"""
Generate scene_bimanual.xml by duplicating the Franka Panda model
with left_ / right_ prefixes and placing the arms side by side.

Usage:
    python tools/generate_bimanual_xml.py
"""
import xml.etree.ElementTree as ET
import copy
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "models" / "franka_emika_panda"

# XML element attribute fields that hold "name" values (to be prefixed)
NAME_ATTRS = {"name"}

# XML element attribute fields that reference named elements (to be prefixed)
# Maps tag -> set of ref attrs
REF_ATTRS = {
    "joint":    {"joint"},           # inside <fixed> tendon
    "general":  {"joint", "tendon"},
    "motor":    {"joint", "tendon"},
    "position": {"joint"},
    "velocity": {"joint"},
    "exclude":  {"body1", "body2"},
    # equality children
    "joint_eq": {"joint1", "joint2"},  # <joint> inside <equality>
    "connect":  {"body1", "body2"},
    "weld":     {"body1", "body2"},
}

# Tags whose "name" should NOT be prefixed (shared assets between both arms)
SKIP_PREFIXING_TAGS = {"mesh", "material", "texture"}


def prefix_element(elem: ET.Element, prefix: str, inside_tendon: bool = False,
                   inside_equality: bool = False) -> None:
    """
    Recursively add a prefix to all names and references in the element tree,
    except shared asset names (mesh, material, texture).
    """
    tag = elem.tag

    # --- Prefix the element's own name ---
    if "name" in elem.attrib and tag not in SKIP_PREFIXING_TAGS:
        elem.attrib["name"] = prefix + elem.attrib["name"]

    # --- Prefix references to other named elements ---

    # <joint joint="..."> inside <tendon><fixed>
    if inside_tendon and tag == "joint" and "joint" in elem.attrib:
        elem.attrib["joint"] = prefix + elem.attrib["joint"]

    # <joint joint1="..." joint2="..."> inside <equality>
    if inside_equality and tag == "joint":
        for ref in ("joint1", "joint2"):
            if ref in elem.attrib:
                elem.attrib[ref] = prefix + elem.attrib[ref]

    # Actuator-like elements: reference joint= or tendon=
    if tag in ("general", "motor", "position", "velocity"):
        for ref in ("joint", "tendon"):
            if ref in elem.attrib:
                elem.attrib[ref] = prefix + elem.attrib[ref]

    # Contact exclusions
    if tag == "exclude":
        for ref in ("body1", "body2"):
            if ref in elem.attrib:
                elem.attrib[ref] = prefix + elem.attrib[ref]

    # Equality joints / welds / connects
    if tag in ("connect", "weld"):
        for ref in ("body1", "body2"):
            if ref in elem.attrib:
                elem.attrib[ref] = prefix + elem.attrib[ref]

    # Recurse
    for child in elem:
        prefix_element(
            child, prefix,
            inside_tendon=(inside_tendon or tag == "fixed"),
            inside_equality=(inside_equality or tag == "equality"),
        )


def make_arm(panda_root: ET.Element, prefix: str, base_pos: str,
             base_quat: str | None = None) -> dict:
    """
    Extract the key sub-sections from panda.xml and return a dict of
    prefixed copies:
      worldbody_body  – the root <body> of the arm (link0)
      tendon          – the <tendon> section
      actuator        – the <actuator> section
      equality        – the <equality> section
      contact         – the <contact> section
    """
    # ---- worldbody body (link0) ----
    worldbody = panda_root.find("worldbody")
    link0 = copy.deepcopy(worldbody.find("body[@name='link0']"))
    link0.set("pos", base_pos)  # place arm at desired position
    if base_quat is not None:
        link0.set("quat", base_quat)
    prefix_element(link0, prefix)

    # ---- tendon ----
    tendon_src = panda_root.find("tendon")
    tendon = copy.deepcopy(tendon_src) if tendon_src is not None else None
    if tendon is not None:
        prefix_element(tendon, prefix)

    # ---- actuator ----
    actuator_src = panda_root.find("actuator")
    actuator = copy.deepcopy(actuator_src) if actuator_src is not None else None
    if actuator is not None:
        prefix_element(actuator, prefix)

    # ---- equality ----
    equality_src = panda_root.find("equality")
    equality = copy.deepcopy(equality_src) if equality_src is not None else None
    if equality is not None:
        prefix_element(equality, prefix)

    # ---- contact ----
    contact_src = panda_root.find("contact")
    contact = copy.deepcopy(contact_src) if contact_src is not None else None
    if contact is not None:
        prefix_element(contact, prefix)

    return dict(
        body=link0,
        tendon=tendon,
        actuator=actuator,
        equality=equality,
        contact=contact,
    )


def merge_children(parent: ET.Element, new_section: ET.Element | None) -> None:
    if new_section is None:
        return
    for child in new_section:
        parent.append(child)


def generate(output_path: Path) -> None:
    panda_xml_path = MODEL_DIR / "panda.xml"
    ET.register_namespace("", "")
    tree = ET.parse(panda_xml_path)
    root = tree.getroot()  # <mujoco model="panda">

    # Rotate bases so arms face each other along the Y axis:
    #   left  at Y=-0.5, rotated +90° around Z  → faces +Y (toward right arm)
    #   right at Y=+0.5, rotated -90° around Z  → faces -Y (toward left arm)
    left  = make_arm(root, "left_",  "0 -0.7 0", base_quat="0.7071 0 0  0.7071")
    right = make_arm(root, "right_", "0  0.7 0", base_quat="0.7071 0 0 -0.7071")

    # --- Build combined scene ---
    scene = ET.Element("mujoco")
    scene.set("model", "panda bimanual")

    # compiler (same meshdir, reuse assets from same directory)
    compiler = ET.SubElement(scene, "compiler")
    compiler.set("angle", "radian")
    compiler.set("meshdir", str(MODEL_DIR / "assets"))
    compiler.set("autolimits", "true")

    # option
    option = ET.SubElement(scene, "option")
    option.set("integrator", "implicitfast")

    # visual / statistics
    stat = ET.SubElement(scene, "statistic")
    stat.set("center", "0 0 0.4")
    stat.set("extent", "1.5")

    visual = ET.SubElement(scene, "visual")
    headlight = ET.SubElement(visual, "headlight")
    headlight.set("diffuse", "0.6 0.6 0.6")
    headlight.set("ambient", "0.3 0.3 0.3")
    headlight.set("specular", "0 0 0")
    rgba = ET.SubElement(visual, "rgba")
    rgba.set("haze", "0.15 0.25 0.35 1")
    glob = ET.SubElement(visual, "global")
    glob.set("azimuth", "120")
    glob.set("elevation", "-20")

    # Copy asset section verbatim (shared meshes/materials)
    asset_src = root.find("asset")
    if asset_src is not None:
        asset = copy.deepcopy(asset_src)
        # Add ground texture/material
        ET.SubElement(asset, "texture").update if False else None
        tex = ET.SubElement(asset, "texture")
        tex.set("type", "skybox")
        tex.set("builtin", "gradient")
        tex.set("rgb1", "0.3 0.5 0.7")
        tex.set("rgb2", "0 0 0")
        tex.set("width", "512")
        tex.set("height", "3072")
        tex2 = ET.SubElement(asset, "texture")
        tex2.set("type", "2d")
        tex2.set("name", "groundplane")
        tex2.set("builtin", "checker")
        tex2.set("mark", "edge")
        tex2.set("rgb1", "0.2 0.3 0.4")
        tex2.set("rgb2", "0.1 0.2 0.3")
        tex2.set("markrgb", "0.8 0.8 0.8")
        tex2.set("width", "300")
        tex2.set("height", "300")
        mat = ET.SubElement(asset, "material")
        mat.set("name", "groundplane")
        mat.set("texture", "groundplane")
        mat.set("texuniform", "true")
        mat.set("texrepeat", "5 5")
        mat.set("reflectance", "0.2")
        scene.append(asset)

    # Copy default section verbatim
    default_src = root.find("default")
    if default_src is not None:
        scene.append(copy.deepcopy(default_src))

    # worldbody: floor + light + both arms
    worldbody = ET.SubElement(scene, "worldbody")
    light = ET.SubElement(worldbody, "light")
    light.set("pos", "0 0 1.5")
    light.set("dir", "0 0 -1")
    light.set("directional", "true")
    floor = ET.SubElement(worldbody, "geom")
    floor.set("name", "floor")
    floor.set("size", "0 0 0.05")
    floor.set("type", "plane")
    floor.set("material", "groundplane")
    worldbody.append(left["body"])
    worldbody.append(right["body"])

    # tendon
    tendon = ET.SubElement(scene, "tendon")
    if left["tendon"] is not None:
        for child in left["tendon"]:
            tendon.append(child)
    if right["tendon"] is not None:
        for child in right["tendon"]:
            tendon.append(child)

    # equality
    equality = ET.SubElement(scene, "equality")
    if left["equality"] is not None:
        for child in left["equality"]:
            equality.append(child)
    if right["equality"] is not None:
        for child in right["equality"]:
            equality.append(child)

    # actuator
    actuator = ET.SubElement(scene, "actuator")
    if left["actuator"] is not None:
        for child in left["actuator"]:
            actuator.append(child)
    if right["actuator"] is not None:
        for child in right["actuator"]:
            actuator.append(child)

    # contact
    contact = ET.SubElement(scene, "contact")
    if left["contact"] is not None:
        for child in left["contact"]:
            contact.append(child)
    if right["contact"] is not None:
        for child in right["contact"]:
            contact.append(child)

    # keyframe: home pose for both arms
    keyframe = ET.SubElement(scene, "keyframe")
    key = ET.SubElement(keyframe, "key")
    key.set("name", "home")
    home_qpos = "0 0 0 -1.57079 0 1.57079 -0.7853 0.04 0.04"
    key.set("qpos", f"{home_qpos} {home_qpos}")
    home_ctrl = "0 0 0 -1.57079 0 1.57079 -0.7853 255"
    key.set("ctrl", f"{home_ctrl} {home_ctrl}")

    # Write
    ET.indent(scene, space="  ")
    tree_out = ET.ElementTree(scene)
    tree_out.write(output_path, encoding="unicode", xml_declaration=False)
    print(f"Written: {output_path}")


if __name__ == "__main__":
    output = MODEL_DIR / "scene_bimanual.xml"
    generate(output)
