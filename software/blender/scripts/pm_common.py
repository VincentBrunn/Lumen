# Shared paths, module tables and naming rules for the launch-film scripts.
# Imported by build_scene.py, look.py and animate.py (all run inside Blender).
import os, re, math

HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER_DIR = os.path.dirname(HERE)
REPO = os.path.dirname(BLENDER_DIR)
EXPORT = os.path.join(os.path.dirname(REPO), "assembly", "export-2026-11-23")
SCENES = os.path.join(BLENDER_DIR, "scenes")
OUT = os.path.join(BLENDER_DIR, "out")
DATA = os.path.join(BLENDER_DIR, "data")
FONTS = os.path.join(OUT, "fonts", "mona-sans")
FILM_BLEND = os.path.join(SCENES, "film.blend")
BASE_BLEND = os.path.join(SCENES, "base.blend")

CM = 0.01  # Fusion internal cm -> Blender m
MM = 0.001


def f2b(p):
    """Fusion world point in mm (X shaft axis, Y up, Z lateral) -> Blender m (Z up)."""
    return (p[0] * MM, -p[2] * MM, p[1] * MM)


# ---- modules (build order) by top-level component index in components.json ----
MODULE_ORDER = ["Base", "Advance", "Rotation", "Probe", "Phantom", "Electronics", "Cover"]
MODULES = {
    "Base": [43, 44, 45, 46],
    "Advance": [27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 14, 15],
    "Rotation": [8, 9, 39, 10, 11, 13, 12, 40],
    "Probe": [0, 3, 2, 42, 6, 5, 4, 7, 1],
    "Phantom": [18, 19, 22, 23, 24, 25, 26, 20, 21, 16, 17],
    "Electronics": [47, 48, 50, 49, 37, 51],
    "Cover": [54],
}
SKIP_COMPONENTS = {38: "Cables (est.): duplicates Cables rev F"}
FASTENER_COMPONENTS = [41, 52, 53]
CABLES = 51
COVER = 54
PIPE = 18

# ---- kinematic rigs ----
# adv: rides the advance carriage (translates along X). rot: turns with the shaft (child of adv).
RIG_ADV = [28, 29, 31, 8, 9, 39, 13, 11, 40, 49, 37]
RIG_ROT = [0, 10, 12, 2, 3, 42, 6, 7, 1, 5, 4]
# Own motion on top of the rig (Fusion mm, axis along X through this point):
PINION15_AXIS = (1.25, 11.05, -11.25)   # servo pinion, 15T m1 -> pitch radius 7.5 mm
PINION20_AXIS = (-492.5, 25.0, 43.3)    # motor pinion, 20T m1; ring gear 80T -> 4:1
COUPLER_AXIS = (-537.5, -86.0, 0.0)     # lead-screw coupler; T8 lead taken as 8 mm/turn
RACK = 4
PINION15 = 5
PINION20 = 11
COUPLER = 32
PINION15_R_MM = 7.5
T8_LEAD_MM = 8.0
WALL_R_MM = 38.45        # bore radius (ui/core geometry.ts)
TIP_R_MM = 29.0          # dome apex radius in the CAD pose
LINER_OUT_R_MM = 51.1
PIPE_OUT_R_MM = 57.15


def module_of(index):
    for m, idx in MODULES.items():
        if index in idx:
            return m
    return None


def rig_of(index):
    if index in RIG_ROT:
        return "rot"
    if index in RIG_ADV:
        return "adv"
    return "static"


def short_name(component_name):
    n = re.sub(r":\d+$", "", component_name)
    n = re.sub(r"\s*\((ref|print)[^)]*\)", "", n)
    return n.strip()


# ---- material keys (shaders are defined per look in look.py) ----
PRINT_WHITE = {43, 44, 45, 46, 3, 42, 2, 54}
PRINT_ACCENT = {4, 5, 11}
METAL = {
    27: "steel_brushed", 28: "steel", 30: "steel_bright", 31: "brass", 32: "alu",
    33: "alu_cast", 9: "steel", 17: "steel", 39: "zinc", 1: "alu",
}


def material_key(index, comp_name, body_name, appearance, rgba):
    b = body_name.lower()
    c = comp_name.lower()
    if index == CABLES:
        r, g, bl = (rgba or [60, 60, 60, 255])[:3]
        return "wire_%02x%02x%02x" % (r, g, bl)
    if index in FASTENER_COMPONENTS or "cover hardware" in c or b.startswith("v2: m3"):
        if "insert" in b or (appearance or "").startswith("Brass"):
            return "brass"
        if "magnet" in b:
            return "steel_bright"
        if b.startswith("v2:"):
            return "zinc"      # cover screws: light, so they don't read as black speckle on the cover
        return "fastener"
    if index == COVER:
        return "acrylic" if "acrylic" in b else "print_cover"
    if index == 18:
        return "pvc"
    if index == 0:
        return "pvc_shaft"
    if index == 19:
        return "foam"
    if index in (22, 25):
        return "incl_hard"
    if index == 23:
        return "incl_soft"
    if index in (24, 26):
        return "incl_foam"
    if index in (13, 35):
        return "black_plastic" if "plug" in b else "nema"
    if index == 6:
        return "servo"
    if index in (7, 37):
        return "pcb"
    if index == 15:
        return "steel" if "lever" in b else "black_plastic"
    if index == 40:
        return "pcb" if "module" in b else ("gold" if "pins" in b else "black_plastic")
    if index == 1 and "potting" in b:
        return "white_plastic"
    if index in (47, 49):
        if "perfboard" in b:
            return "perfboard"
        if "heatsink" in b or "a4988" in b and "module" in b:
            return "pcb_red"
        if "buck pcb" in b:
            return "pcb"
        if "100uf" in b or "470uf" in b or "1n5819" in b:
            return "black_plastic"
        if b.startswith("r") and "upright" in b:
            return "resistor"
        if "terminal" in b:
            return "terminal"
        if "xh-4" in b:
            return "white_plastic"
        if "legs" in b or "male header" in b:
            return "gold"
        return "black_plastic"
    if index == 48:
        return "pcb_black" if "devkit" in b else "black_plastic"
    if index == 50:
        return "pcb"
    if index in METAL:
        return METAL[index]
    if index in PRINT_ACCENT:
        return "print_accent"
    if index in PRINT_WHITE:
        return "print_white"
    return "print_graphite"


def hide_body(index, body_name, visible):
    b = body_name.lower()
    if "keep-out" in b:
        return True
    if index in (COVER, PIPE):
        return False       # hidden in CAD only to show the insides; the film needs them
    return not visible
