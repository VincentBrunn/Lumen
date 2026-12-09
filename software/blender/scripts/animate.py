# Builds blender/scenes/film.blend: base.blend + look + every 3D shot of the film.
#   Blender -b blender/scenes/base.blend --python blender/scripts/animate.py -- [dark|light] [out.blend]
# Shot timing is data (SHOTS). Change a length and re-run; nothing else needs editing.
# Also writes blender/data/shots.json (frame ranges, cameras, labels with per-frame anchors).
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pm_common as C, look as L

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
LOOK = argv[0] if argv else "dark"
OUT_BLEND = argv[1] if len(argv) > 1 else (C.FILM_BLEND if LOOK == "dark" else C.FILM_BLEND.replace("film.blend", "film_%s.blend" % LOOK))
FPS = 24

# ----------------------------------------------------------------------------- shots (data)
SHOTS = [  # 3D shots, in order: (id, seconds)
    ("s1", 6.0),    # cold open: macro on the dome tip
    ("s2", 10.0),   # hero reveal
    ("s3", 14.0),   # exploded view
    ("s4", 25.0),   # build, module by module
    ("s5", 8.0),    # whole, then the pipe opens
    ("s6", 22.0),   # in operation: the map paints on the wall
]
POST_SHOTS = [("s7", 10.0), ("s8", 6.0), ("s9", 6.0)]  # app footage, claim, end card (assembled in post)

scene = bpy.context.scene
look = L.apply(scene, LOOK)
scene.render.fps = FPS
START = {}
f = 1
for sid, secs in SHOTS:
    n = int(round(secs * FPS))
    START[sid] = (f, f + n - 1)
    f += n
LAST = f - 1
PLATE_FRAME = LAST + 1          # empty studio plate for the type-only shots
scene.frame_start, scene.frame_end = 1, PLATE_FRAME


def F(sid, t):
    """Shot-relative seconds -> absolute frame."""
    return START[sid][0] + int(round(t * FPS))


prefs = bpy.context.preferences.edit


def interp(kind):
    prefs.keyframe_new_interpolation_type = kind
    prefs.keyframe_new_handle_type = "AUTO_CLAMPED"


interp("BEZIER")


def key(ob, path, frame, value):
    setattr(ob, path, value)
    ob.keyframe_insert(path, frame=frame)


def vis(ob, frame, shown):
    ob.hide_render = not shown
    ob.hide_viewport = not shown
    ob.keyframe_insert("hide_render", frame=frame)
    ob.keyframe_insert("hide_viewport", frame=frame)


# ----------------------------------------------------------------------------- object lookup
objs = [o for o in bpy.data.objects if o.type == "MESH" and "pm_module" in o]
by_comp = {}
for o in objs:
    if "pm_component" in o:
        by_comp.setdefault(int(o["pm_component"]), []).append(o)
fast_of = {}
for o in objs:
    if o.get("pm_fastener"):
        fast_of.setdefault(o["pm_host"], []).append(o)


def group(*items):
    """Component indices or object names -> objects, each followed by its fasteners."""
    out = []
    for it in items:
        cands = by_comp.get(it, []) if isinstance(it, int) else [bpy.data.objects[it]] if it in bpy.data.objects else []
        if isinstance(it, int) and it == 39:
            cands = []  # the two M8 sets are addressed by name
        for o in cands:
            out.append(o)
            out.extend(fast_of.get(o.name, []))
    return out


RIG_adv = bpy.data.objects["RIG_adv"]
RIG_rot = bpy.data.objects["RIG_rot"]
RIG_press = bpy.data.objects["RIG_press"]
RIG_p15 = bpy.data.objects["RIG_pinion15"]
RIG_p20 = bpy.data.objects["RIG_pinion20"]
RIG_coupler = bpy.data.objects["RIG_coupler"]
M8_YOKE, M8_MOUTH = "M8 axle hardware yoke", "M8 axle hardware mouth"
COVER_NAMES = ["Cover rear", "Cover front frame", "Cover side", "Cover top", "Cover acrylic window", "Cover hardware"]

# Build beats: what arrives when, and from where (offset in m, Blender axes: X shaft, Y toward the acrylic side, Z up)
UP = (0, 0, 0.30)
BEATS = [
    dict(id="base", t=0.2, items=[43, 44, 45, 46], frm=(0, 0, 0.25), stagger=0.18),
    dict(id="advance", t=2.7, items=[27, 28, 29, 34, 33, 30, 31, 32, 36, 35, 14, 15], frm=UP, stagger=0.11),
    dict(id="rotate", t=7.7, items=[8, 9, M8_YOKE, 10, 12, 13, 11, 40, 16, 17, M8_MOUTH], frm=UP, stagger=0.12),
    dict(id="shaft", t=12.6, items=[0, 2], frm=(0.55, 0, 0), stagger=0.0, dur=1.3),
    dict(id="head_back", t=13.5, items=[3], frm=(0, -0.14, 0), stagger=0.0),
    dict(id="press", t=13.9, items=[6, 5, 4], frm=(0, 0.14, 0), stagger=0.22),
    dict(id="sense", t=16.7, items=[1, 7, 37], frm=(0, 0.14, 0), stagger=0.3),
    dict(id="head_front", t=18.3, items=[42], frm=(0, 0.16, 0), stagger=0.0),
    dict(id="saddles", t=19.5, items=[20, 21], frm=(0, 0, 0.22), stagger=0.12, dur=0.7),
    dict(id="phantom", t=19.9, items=[19, 22, 23, 24, 25, 26, 18], frm=(0.42, 0, 0), stagger=0.0, dur=1.2),
    dict(id="electronics", t=21.5, items=[47, 50, 48, 49, 51], frm=UP, stagger=0.12),
    dict(id="cover", t=23.2, items=COVER_NAMES, frm=(0, 0, 0.42), stagger=0.0, dur=1.3),
]
# Exploded view: module -> offset, in the order they leave
EXPLODE = [
    ("Cover", COVER_NAMES, (0, 0, 0.80), "Cover"),
    ("Electronics", [47, 50, 48, 49, 51, 37], (0, 0, 0.52), "Electronics"),
    ("Probe", [0, 2, 3, 42, 6, 5, 4, 1, 7], (0, 0, 0.36), "Probe"),
    ("Rotation", [8, 9, M8_YOKE, 10, 12, 13, 11, 40], (0, 0, 0.21), "Rotate"),
    ("Advance", [27, 28, 29, 34, 33, 30, 31, 32, 36, 35, 14, 15], (0, 0, 0.09), "Advance"),
    ("Phantom", [19, 22, 23, 24, 25, 26, 18, 20, 21, 16, 17, M8_MOUTH], (0.30, 0, 0), "Phantom"),
    ("Base", [43, 44, 45, 46], (0, 0, 0), "Base"),
]

all_parts = group(*[i for b in BEATS for i in b["items"]])
missing = [o.name for o in objs if o not in all_parts]
if missing:
    print("NOT IN ANY BEAT (stay visible, never animated):", missing)

# ----------------------------------------------------------------------------- cutaway pipe + liner
PH = bpy.data.collections["Phantom"]


def arc_solid(name, r_in, r_out, x0, x1, th_a, th_b, matkey, segs=48):
    """Annular sector prism. theta in degrees from Fusion +Y toward +Z; Blender point = (x, -r sin, r cos)."""
    verts, faces, smooth = [], [], []
    n = segs + 1
    for k in range(n):
        th = math.radians(th_a + (th_b - th_a) * k / segs)
        s, c = math.sin(th), math.cos(th)
        for (r, x) in ((r_in, x0), (r_in, x1), (r_out, x1), (r_out, x0)):
            verts.append((x * C.MM, -r * s * C.MM, r * c * C.MM))
    for k in range(segs):
        a, b = k * 4, (k + 1) * 4
        for j in range(4):
            j2 = (j + 1) % 4
            faces.append((a + j, a + j2, b + j2, b + j))
            smooth.append(j in (0, 2))  # inner and outer walls smooth, end rings flat
    faces.append((0, 3, 2, 1)); smooth.append(False)
    e = segs * 4
    faces.append((e, e + 1, e + 2, e + 3)); smooth.append(False)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", smooth)
    me.update()
    try:
        me.set_sharp_from_angle(angle=math.radians(40))
    except Exception as ex:
        print("set_sharp_from_angle:", ex)
    me.materials.append(bpy.data.materials[matkey])
    ob = bpy.data.objects.new(name, me)
    PH.objects.link(ob)
    return ob


CUT_KEEP = (150.0, 340.0)        # wall kept; pockets 190..300 and the demo sector 210..300 are inside it
EPS = 0.15
cut_parts, doors = [], []
for (nm, r_in, r_out, x0, x1, mk) in (("Pipe", 51.13, C.PIPE_OUT_R_MM, -100, 200, "pvc"), ("Liner", C.WALL_R_MM, 51.1, -90, 190, "foam")):
    cut_parts.append(arc_solid("Cut %s keep" % nm, r_in, r_out, x0, x1, CUT_KEEP[0], CUT_KEEP[1], mk, 64))
    dA = arc_solid("Cut %s door A" % nm, r_in + EPS, r_out - EPS, x0 + EPS, x1 - EPS, 340.0, 425.0, mk, 32)
    dB = arc_solid("Cut %s door B" % nm, r_in + EPS, r_out - EPS, x0 + EPS, x1 - EPS, 65.0, 150.0, mk, 32)
    doors += [(dA, -87.0), (dB, 87.0)]
    cut_parts += [dA, dB]
bpy.data.objects["Cover acrylic window"].visible_shadow = False   # a transparent sheet casts dithered (speckled) shadows in EEVEE
cad_pipe = by_comp[18][0]
cad_liner = by_comp[19][0]

# ----------------------------------------------------------------------------- scan map on the wall
scan = json.load(open(os.path.join(C.DATA, "scan_demo.json")))
lut = scan["colormaps"][look["cmap"]]
FX = bpy.data.collections.new("Map")
scene.collection.children.link(FX)


def wall_patch(name, x, th, dx, dth, r, color, strength):
    segs = max(2, int(round(dth / 2.5)))
    verts, faces = [], []
    for k in range(segs + 1):
        a = math.radians(th - dth / 2 + dth * k / segs)
        for xx in (x - dx / 2, x + dx / 2):
            verts.append((xx * C.MM, -r * math.sin(a) * C.MM, r * math.cos(a) * C.MM))
    for k in range(segs):
        faces.append((k * 2, k * 2 + 1, k * 2 + 3, k * 2 + 2))
    cen = Vector((x * C.MM, -r * math.sin(math.radians(th)) * C.MM, r * math.cos(math.radians(th)) * C.MM))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(Vector(v) - cen) for v in verts], [], faces)
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.update()
    mname = "cell_%s_%02d" % ("".join(ch for ch in color if ch.isalnum()), int(strength * 10))
    mat = bpy.data.materials.get(mname)
    if not mat:
        c = L.srgb(color)
        mat = L.emission_material(mname, c, strength, pure=LOOK != "dark")
        mat.use_backface_culling = False
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.location = cen
    ob.visible_shadow = False
    FX.objects.link(ob)
    return ob


GAP = 0.90
cells = []
for p in scan["presses"]:
    col = lut[int(round(p["t"] * 255))]
    r = C.WALL_R_MM - (0.25 if p["pass"] == "coarse" else 0.55)
    ob = wall_patch("cell %03d" % p["id"], p["x"], p["theta"], p["dx"] * GAP, p["dth"] * GAP, r, col, 1.6 if LOOK == "dark" else 1.0)
    cells.append(ob)


def outline(name, x0, x1, th0, th1, dashed):
    """Finding outline on the wall: solid = stiffer than normal, dashed = softer than normal."""
    r, w = C.WALL_R_MM - 0.9, 0.7
    parts = []
    ink = {"dark": "#EEF0FA", "paper": "#1D1A17"}.get(LOOK, "#14172B")

    def strip(xa, xb, ta, tb):
        parts.append(wall_patch(name, (xa + xb) / 2, (ta + tb) / 2, abs(xb - xa), abs(tb - ta), r, ink, 2.4 if LOOK == "dark" else 1.0))

    wth = math.degrees(w / C.WALL_R_MM)
    nx = max(1, int(round((x1 - x0) / 3.2))) if dashed else 1
    nt = max(1, int(round(math.radians(th1 - th0) * C.WALL_R_MM / 3.2))) if dashed else 1
    for k in range(nx):
        xa = x0 + (x1 - x0) * k / nx
        xb = xa + (x1 - x0) / nx * (0.6 if dashed else 1.0)
        strip(xa, xb, th0 - wth / 2, th0 + wth / 2)
        strip(xa, xb, th1 - wth / 2, th1 + wth / 2)
    for k in range(nt):
        ta = th0 + (th1 - th0) * k / nt
        tb = ta + (th1 - th0) / nt * (0.6 if dashed else 1.0)
        strip(x0 - w / 2, x0 + w / 2, ta, tb)
        strip(x1 - w / 2, x1 + w / 2, ta, tb)
    return parts


find_parts, find_anchor = [], {}
for cls in ("stiffer", "softer"):
    ps = [p for p in scan["presses"] if p["pass"] == "fine" and p["cls"] == cls]
    if not ps:
        continue
    x0 = min(p["x"] for p in ps) - 2.5 - 1.2; x1 = max(p["x"] for p in ps) + 2.5 + 1.2
    t0 = min(p["theta"] for p in ps) - 2.5 - 1.8; t1 = max(p["theta"] for p in ps) + 2.5 + 1.8
    find_parts += outline("finding " + cls, x0, x1, t0, t1, cls == "softer")
    a = math.radians((t0 + t1) / 2)
    rr = C.WALL_R_MM - 1
    find_anchor[cls] = ((x0 + x1) / 2 * C.MM, -rr * math.sin(a) * C.MM, rr * math.cos(a) * C.MM)

# ----------------------------------------------------------------------------- cameras
CAMS = bpy.data.collections.new("Cameras")
scene.collection.children.link(CAMS)


def camera(name, lens=50):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.sensor_width = 36
    cd.clip_start, cd.clip_end = 0.01, 60
    ob = bpy.data.objects.new(name, cd)
    tgt = bpy.data.objects.new(name + " target", None)
    CAMS.objects.link(ob); CAMS.objects.link(tgt)
    con = ob.constraints.new("TRACK_TO")
    con.target = tgt; con.track_axis = "TRACK_NEGATIVE_Z"; con.up_axis = "UP_Y"
    return ob, tgt


def cam_keys(cam, tgt, sid, keys):
    """keys: [(t, cam xyz, target xyz[, lens])]"""
    for k in keys:
        fr = F(sid, k[0])
        key(cam, "location", fr, k[1])
        key(tgt, "location", fr, k[2])
        if len(k) > 3:
            key(cam.data, "lens", fr, k[3])


CEN = (-0.27, 0.0, -0.02)


def orbit(az_deg, radius, height, c=CEN):
    a = math.radians(az_deg)
    return (c[0] + radius * math.cos(a), c[1] + radius * math.sin(a), height)


cams = {}
# s1: macro on the dome tip (head exposed, shallow depth of field)
cams["s1"] = camera("Cam s1", 90)
# the target rides the dome apex (head turned -22..-14 degrees, rack 1..9 mm out), so focus stays on the tip
cam_keys(*cams["s1"], "s1", [(0, (0.085, 0.160, 0.086), (0.0, 0.0112, 0.0278)), (1.0, (0.079, 0.161, 0.084), (0.0, 0.0112, 0.0278)),
                             (5.2, (0.055, 0.170, 0.079), (0.0, 0.0125, 0.0352)), (6, (0.050, 0.172, 0.078), (0.0, 0.0092, 0.0369))])
d = cams["s1"][0].data.dof
d.use_dof = True; d.focus_object = cams["s1"][1]; d.aperture_fstop = 4.0
# s2: hero orbit, about 35 degrees
cams["s2"] = camera("Cam s2", 50)
cam_keys(*cams["s2"], "s2", [(0, orbit(40, 1.90, 0.66), CEN), (10, orbit(76, 1.68, 0.52), CEN)])
# s3: exploded, wide and almost still
cams["s3"] = camera("Cam s3", 50)
cam_keys(*cams["s3"], "s3", [(0, (0.62, 2.25, 0.62), (-0.27, 0, 0.0)), (1.0, (0.62, 2.25, 0.62), (-0.27, 0, 0.0)),
                             (4.6, (0.70, 2.78, 0.74), (-0.15, 0, 0.37)), (14, (0.64, 2.62, 0.72), (-0.15, 0, 0.37))])
# s4: build; the camera settles on each module as it lands
cams["s4"] = camera("Cam s4", 50)
cam_keys(*cams["s4"], "s4", [
    (0.0, (0.35, 2.35, 0.95), (-0.26, 0, -0.08)), (2.3, (0.30, 2.20, 0.90), (-0.26, 0, -0.08)),
    (3.6, (-0.12, 1.02, 0.42), (-0.42, 0, -0.085)), (7.3, (-0.16, 0.96, 0.40), (-0.42, 0, -0.085)),
    (8.7, (-0.20, 0.70, 0.30), (-0.465, 0, 0.0)), (12.3, (-0.23, 0.66, 0.29), (-0.465, 0, 0.0)),
    (13.6, (0.21, 0.40, 0.17), (-0.01, 0, 0.0)), (16.4, (0.19, 0.38, 0.16), (-0.01, 0, 0.0)),
    (17.2, (0.13, 0.27, 0.11), (-0.025, 0, 0.0)), (19.2, (0.12, 0.26, 0.105), (-0.025, 0, 0.0)),
    (20.4, (0.55, 1.05, 0.36), (0.02, 0, -0.03)), (21.4, (0.52, 1.05, 0.36), (0.0, 0, -0.03)),
    (22.6, (-0.45, 1.05, 0.50), (-0.58, 0, -0.07)), (23.2, (-0.42, 1.08, 0.50), (-0.56, 0, -0.07)),
    (24.4, (0.70, 1.95, 0.66), CEN), (25.0, (0.72, 1.98, 0.66), CEN),
])
# s5: whole, from the phantom end on the far side; then the pipe opens
cams["s5"] = camera("Cam s5", 50)
cam_keys(*cams["s5"], "s5", [(0, (0.98, 1.20, 0.56), (-0.12, 0, -0.02)), (3.6, (1.22, -0.22, 0.47), (0.0, 0, -0.01)),
                             (8, (0.42, -0.62, 0.40), (0.055, 0.015, -0.005))])
# s6: looking into the opened pipe at the scanned wall
cams["s6"] = camera("Cam s6", 50)
cam_keys(*cams["s6"], "s6", [(0, (0.42, -0.62, 0.40), (0.055, 0.015, -0.005)), (2.0, (0.30, -0.40, 0.29), (0.055, 0.018, -0.006)),
                             (15.5, (0.25, -0.33, 0.27), (0.055, 0.02, -0.008)), (19.0, (0.20, -0.235, 0.215), (0.057, 0.03, -0.012)),
                             (22, (0.192, -0.225, 0.208), (0.057, 0.03, -0.012))])
# stills
cams["still_macro"] = camera("Cam still macro", 85)
cam_keys(*cams["still_macro"], "s4", [(0, (0.115, 0.215, 0.095), (0.0, 0.0, 0.004))])
d = cams["still_macro"][0].data.dof
d.use_dof = True; d.focus_object = cams["still_macro"][1]; d.aperture_fstop = 5.6
cams["still_map"] = camera("Cam still map", 60)
cam_keys(*cams["still_map"], "s6", [(0, (0.205, -0.25, 0.225), (0.057, 0.03, -0.012))])
cams["plate"] = camera("Cam plate", 50)
cam_keys(*cams["plate"], "s2", [(0, orbit(58, 1.8, 0.6), CEN)])

for sid, _ in SHOTS:
    m = scene.timeline_markers.new(sid, frame=START[sid][0])
    m.camera = cams[sid][0]
m = scene.timeline_markers.new("plate", frame=PLATE_FRAME)
m.camera = cams["plate"][0]
scene.camera = cams["s1"][0]

# ----------------------------------------------------------------------------- lights per shot
lights = {n: bpy.data.objects[n] for n in ("Key", "Top", "RimL", "RimR", "Fill")}
base_energy = {n: o.data.energy for n, o in lights.items()}
s1rim = L.area(scene, "S1 rim", (-0.3, -0.26, 0.22), (0.0, 0.0, 0.03), 0.04, 0.0, (0.95, 0.97, 1.0), 0.6)
s2sweep = L.area(scene, "S2 sweep", (0.5, 0.75, 0.65), (0.5, 0.1, 0.0), 0.12, 0.0, (1, 1, 1), 1.4)
s6key = L.area(scene, "S6 key", (0.10, -0.55, 0.60), (0.055, 0.02, 0.0), 0.9, 0.0, (1.0, 0.98, 0.96), 0.6)
world_bg = [n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND"]
env_strength = world_bg[0].inputs[1]
cam_bg = world_bg[1].inputs[0]


_last = {}


def step_key(owner, path, frame, value, tag):
    """Stepped change: hold the previous value up to frame-1, then switch."""
    if tag in _last and frame > 1:
        setattr(owner, path, _last[tag])
        owner.keyframe_insert(path, frame=frame - 1)
    setattr(owner, path, value)
    owner.keyframe_insert(path, frame=frame)
    _last[tag] = value


def light_state(frame, scale, s1=0.0, s2=0.0, s6=0.0, world=None):
    for n, o in lights.items():
        step_key(o.data, "energy", frame, base_energy[n] * scale, n)
    for o, v in ((s1rim, s1), (s6key, s6)):
        step_key(o.data, "energy", frame, v, o.name)
    step_key(env_strength, "default_value", frame, look["world"] if world is None else world, "world")


light_state(START["s1"][0], 0.045, s1=2.8, world=0.004)
light_state(START["s2"][0], 1.0)
FX = look.get("fx", 1.0)   # close-up helper lights are scaled down on a light ground
light_state(START["s5"][0], 1.0, s6=3.0 * FX)
light_state(START["s6"][0], 0.8 if LOOK == "dark" else 1.0, s6=9.0 * FX)
light_state(PLATE_FRAME, 1.0)
# s1: black backdrop behind the macro (the camera-ray colour of the world is the look's ground)
step_key(cam_bg, "default_value", START["s1"][0], (0.0, 0.0, 0.0, 1.0), "cam_bg")
step_key(cam_bg, "default_value", START["s2"][0], tuple(L.srgb(look["bg"])), "cam_bg")
sweep_em = [n for n in bpy.data.materials["sweep"].node_tree.nodes if n.type == "EMISSION"]
if sweep_em:   # a self-lit paper ground has to go dark for the cold open
    step_key(sweep_em[0].inputs["Color"], "default_value", START["s1"][0], (0.0, 0.0, 0.0, 1.0), "sweep_em")
    step_key(sweep_em[0].inputs["Color"], "default_value", START["s2"][0], tuple(L.srgb(look["bg"])), "sweep_em")
# s1: the rim strip slides across behind the tip
key(s1rim, "location", F("s1", 0.0), (-0.34, -0.20, 0.10))
key(s1rim, "location", F("s1", 6.0), (0.15, -0.25, 0.24))
# s2: a strip light travels along the acrylic for a moving highlight
key(s2sweep.data, "energy", F("s2", 0) - 1, 0.0)
key(s2sweep.data, "energy", F("s2", 0), 38.0 * FX * (1.0 if LOOK == "dark" else 0.5))
key(s2sweep, "location", F("s2", 0.5), (0.35, 0.80, 0.55))
key(s2sweep, "location", F("s2", 9.5), (-1.15, 0.80, 0.55))
key(s2sweep.data, "energy", START["s2"][1], 38.0 * FX * (1.0 if LOOK == "dark" else 0.5))
key(s2sweep.data, "energy", START["s2"][1] + 1, 0.0)

# ----------------------------------------------------------------------------- visibility and offsets
ZERO = (0.0, 0.0, 0.0)
f1, f2, f3, f4, f5, f6 = (START[s][0] for s in ("s1", "s2", "s3", "s4", "s5", "s6"))

# s1: only the probe head, opened on the camera side
S1_SHOW = group(0, 2, 3, 6, 5, 4, 1, 7)
for o in objs:
    vis(o, f1, o in S1_SHOW)
    vis(o, f2, True)
for o in cut_parts:
    vis(o, f1, False)

# s3: exploded view
t_cover, t_mods, dur = 1.0, 2.2, 1.1
anchors3 = {}
for i, (mod, items, off, label) in enumerate(EXPLODE):
    members = group(*items)
    ta = t_cover if mod == "Cover" else t_mods + 0.15 * (i - 1)
    d_ = 1.4 if mod == "Cover" else dur
    for o in members:
        key(o, "delta_location", F("s3", ta), ZERO)
        key(o, "delta_location", F("s3", ta + d_), off)
        key(o, "delta_location", START["s3"][1], off)
    interp("CONSTANT")
    for o in members:
        key(o, "delta_location", f4, ZERO)
    interp("BEZIER")
    # label anchor: centre of the module's main bodies, in the exploded pose
    pts = []
    for o in members:
        if o.get("pm_fastener") or "Cables" in o.name:
            continue
        pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    anchors3[label] = tuple((mn + mx) / 2 + Vector(off))

# s4: build. Everything starts hidden and arrives beat by beat.
for o in all_parts:
    vis(o, f4, False)
for b in BEATS:
    d_ = b.get("dur", 0.9)
    k = 0
    for it in b["items"]:
        members = group(it)
        ta = b["t"] + k * b["stagger"]
        k += 1
        for o in members:
            vis(o, F("s4", ta), True)
            interp("CONSTANT")
            key(o, "delta_location", F("s4", ta) - 1, b["frm"])
            interp("BEZIER")
            key(o, "delta_location", F("s4", ta), b["frm"])
            key(o, "delta_location", F("s4", ta + d_), ZERO)

# s5: everything on; the pipe opens at t = 4.6 .. 6.4 s
for o in all_parts:
    vis(o, f5, True)
t_open = 4.6
for o in (cad_pipe, cad_liner):
    vis(o, F("s5", t_open), False)
for o in cut_parts:
    vis(o, F("s5", t_open), True)
for (door, ang) in doors:
    key(door, "rotation_euler", F("s5", t_open), (0, 0, 0))
    key(door, "rotation_euler", F("s5", t_open + 1.8), (math.radians(ang), 0, 0))

# ----------------------------------------------------------------------------- rig poses
HOVER = C.WALL_R_MM - C.TIP_R_MM - 1.5    # rack extension (mm) that leaves the dome 1.5 mm off the wall


def rig_pose(frame, adv_mm=None, th_deg=None, press_mm=None):
    if adv_mm is not None:
        key(RIG_adv, "location", frame, (adv_mm * C.MM, 0, 0))
        key(RIG_coupler, "rotation_euler", frame, (2 * math.pi * adv_mm / C.T8_LEAD_MM, 0, 0))
    if th_deg is not None:
        key(RIG_rot, "rotation_euler", frame, (math.radians(th_deg), 0, 0))
        key(RIG_p20, "rotation_euler", frame, (-4 * math.radians(th_deg), 0, 0))
    if press_mm is not None:
        key(RIG_press, "location", frame, (0, 0, press_mm * C.MM))
        key(RIG_p15, "rotation_euler", frame, (-press_mm / C.PINION15_R_MM, 0, 0))


# s1: the dome rises out of the head, slowly; the head is turned a little toward the lens
rig_pose(f1, 0, -22, 1.0)
rig_pose(F("s1", 1.0), None, None, 1.0)
rig_pose(F("s1", 5.2), None, None, 9.0)
rig_pose(START["s1"][1], 0, -14, 9.0)
interp("CONSTANT")
rig_pose(f2, 0, 0, 0)
interp("BEZIER")
rig_pose(f6, 0, 0, 0)

# s6: the scan. Press list -> film time (first presses slow, then time-lapse, rows get a short return move)
presses = scan["presses"]
t = 1.9
times = []
prev = None
for i, p in enumerate(presses):
    if prev is not None:
        new_row = p["x"] != prev["x"]
        new_pass = p["pass"] != prev["pass"]
        if i < 4:
            t += 0.7
        elif new_pass:
            t += 2.5          # the probe backs out between passes so the coarse map can be seen
        elif p["pass"] == "coarse":
            t += 0.24 if new_row else 0.07
        else:
            t += 0.18 if new_row else 0.07
    times.append(t)
    prev = p
T_SCAN_END = times[-1]
print("s6 scan: first press %.2fs, coarse ends %.2fs, last press %.2fs" % (times[0], times[48], T_SCAN_END))
interp("BEZIER")
rig_pose(F("s6", 1.5), presses[0]["x"], presses[0]["theta"], HOVER)
interp("LINEAR")
for i, p in enumerate(presses):
    fr = F("s6", times[i])
    gap_next = (times[i + 1] - times[i]) if i + 1 < len(presses) else 0.6
    gap_prev = (times[i] - times[i - 1]) if i > 0 else 0.6
    depth = C.WALL_R_MM - C.TIP_R_MM + min(p["maxDepth"], 4.0)
    slow = gap_prev >= 0.5
    if i > 0 and p["pass"] != presses[i - 1]["pass"]:
        q = presses[i - 1]
        rig_pose(F("s6", times[i - 1] + 0.3), q["x"], q["theta"], HOVER)
        rig_pose(F("s6", times[i - 1] + 1.0), 0, q["theta"], 0)
        rig_pose(F("s6", times[i] - 0.95), 0, q["theta"], 0)
    if slow:
        rig_pose(fr - 5, p["x"], p["theta"], HOVER)
        rig_pose(fr, p["x"], p["theta"], depth)
        rig_pose(fr + 4, p["x"], p["theta"], HOVER)
    else:
        rig_pose(fr, p["x"], p["theta"], C.WALL_R_MM - C.TIP_R_MM + 1.2)
        if gap_next > 0.2:
            rig_pose(fr + 2, p["x"], p["theta"], HOVER)
    # the cell pops in as the press lands
    c = cells[i]
    interp("CONSTANT")
    key(c, "scale", f1, (0, 0, 0))
    interp("BEZIER")
    key(c, "scale", fr, (0, 0, 0))
    key(c, "scale", fr + 3, (1, 1, 1))
    interp("LINEAR")
interp("BEZIER")
fe = F("s6", T_SCAN_END + 0.4)
rig_pose(fe, presses[-1]["x"], presses[-1]["theta"], HOVER)
rig_pose(F("s6", T_SCAN_END + 1.0), presses[-1]["x"], presses[-1]["theta"], 0)
rig_pose(F("s6", T_SCAN_END + 2.4), 0, 180, 0)
T_FIND = T_SCAN_END + 1.2
for o in find_parts:
    interp("CONSTANT")
    key(o, "scale", f1, (0, 0, 0))
    interp("BEZIER")
    key(o, "scale", F("s6", T_FIND), (0, 0, 0))
    key(o, "scale", F("s6", T_FIND) + 6, (1, 1, 1))

# s6: the head's shell fades away, so the rack, pinion and dome can be seen working and the wall behind them stays in view
shell_bodies = by_comp[3] + by_comp[42]
shell_mat = bpy.data.materials["print_white"].copy()
shell_mat.name = "fx_head_shell"
for o in shell_bodies:
    for i_, m_ in enumerate(o.data.materials):
        if m_ and m_.name == "print_white":
            o.data.materials[i_] = shell_mat
shell_alpha = [n for n in shell_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"][0].inputs["Alpha"]
for fr, v in ((1, 1.0), (F("s6", 0.5), 1.0), (F("s6", 1.5), 0.0)):
    shell_alpha.default_value = v
    shell_alpha.keyframe_insert("default_value", frame=fr)
for o in group(3, 42):
    vis(o, F("s6", 1.0) if o.get("pm_fastener") else F("s6", 1.5) + 1, False)

# plate frame: empty studio
for o in cells + find_parts:
    vis(o, f1, True)
for o in all_parts + cut_parts + cells + find_parts:
    vis(o, PLATE_FRAME, False)

# ----------------------------------------------------------------------------- labels (drawn in post)
labels = []
i = 0
for (mod, items, off, label) in EXPLODE:
    labels.append(dict(id="s3_" + label, shot="s3", kind="callout", text=label, world=anchors3[label],
                       t_in=5.0 + 0.12 * i, t_out=13.2))
    i += 1
CAPTIONS = [
    ("s4", 3.4, 7.2, "Advance.", "150 mm on a lead screw."),
    ("s4", 8.5, 12.2, "Rotate.", "360° through a 4:1 gear."),
    ("s4", 13.8, 16.5, "Press.", "4 mm or 4 N, whichever comes first."),
    ("s4", 17.0, 19.3, "Sense.", "Force and depth, 80 times a second."),
]
for (sid, a, b, head, body) in CAPTIONS:
    labels.append(dict(id="%s_%s" % (sid, head.strip(".").lower()), shot=sid, kind="caption", head=head, text=body, t_in=a, t_out=b))
n_coarse = sum(1 for p in presses if p["pass"] == "coarse")
labels.append(dict(id="s6_coarse", shot="s6", kind="caption", head="Coarse pass.", text="A quick look at the whole wall.", t_in=1.2, t_out=times[n_coarse - 1] + 1.9))
labels.append(dict(id="s6_fine", shot="s6", kind="caption", head="Fine pass.", text="Only where the wall stands out.", t_in=times[n_coarse] - 0.5, t_out=T_SCAN_END + 0.9))
labels.append(dict(id="s6_counter", shot="s6", kind="counter", times=[round(x, 3) for x in times], total=len(presses), t_in=1.2, t_out=22.0))
labels.append(dict(id="s6_stiffer", shot="s6", kind="callout", glyph="+", text="Stiffer than normal", world=find_anchor.get("stiffer"), t_in=T_FIND + 0.3, t_out=22.0))
labels.append(dict(id="s6_softer", shot="s6", kind="callout", glyph="−", text="Softer than normal", world=find_anchor.get("softer"), t_in=T_FIND + 0.5, t_out=22.0))

bpy.context.view_layer.update()
for lab in labels:
    if lab.get("world") is None:
        continue
    sid = lab["shot"]
    cam = cams[sid][0]
    fa, fb = F(sid, lab["t_in"]), min(F(sid, lab["t_out"]) + 14, START[sid][1])
    xy = []
    for fr in range(fa, fb + 1):
        scene.frame_set(fr)
        v = world_to_camera_view(scene, cam, Vector(lab["world"]))
        xy.append([round(v.x, 5), round(1 - v.y, 5)])
    lab["frame0"] = fa
    lab["xy"] = xy
scene.frame_set(1)

shots = dict(
    fps=FPS, look=LOOK,
    shots=[dict(id=s, start=START[s][0], end=START[s][1], seconds=secs, camera=cams[s][0].name) for s, secs in SHOTS],
    post=[dict(id=s, seconds=secs) for s, secs in POST_SHOTS],
    plate_frame=PLATE_FRAME,
    stills=dict(
        hero=dict(frame=F("s2", 6.0), camera=cams["s2"][0].name),
        exploded=dict(frame=F("s3", 9.0), camera=cams["s3"][0].name),
        macro=dict(frame=F("s4", 17.9), camera=cams["still_macro"][0].name),
        map=dict(frame=F("s6", 21.5), camera=cams["still_map"][0].name),
    ),
    labels=labels,
    scan=dict(presses=len(presses), coarse=n_coarse, fine=len(presses) - n_coarse, t_scan_end=round(T_SCAN_END, 2)),
)
suffix = "" if LOOK == "dark" else "_" + LOOK
json.dump(shots, open(os.path.join(C.DATA, "shots%s.json" % suffix), "w"), indent=1)
scene["pm_shots"] = json.dumps({s["id"]: [s["start"], s["end"], s["camera"]] for s in shots["shots"]})
L.setup_render(scene, "eevee", 24, (1920, 1080))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND, compress=True)
print("SAVED", OUT_BLEND, "frames 1..%d, plate %d" % (LAST, PLATE_FRAME))
