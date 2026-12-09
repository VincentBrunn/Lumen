# Look development: materials, studio sweep, lights, world and render settings.
# Re-runnable; used as a module by animate.py (look.apply(scene, "dark" | "light")).
import bpy, os, sys, math, glob
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pm_common as C


def srgb(hexstr, a=1.0):
    if hexstr.startswith("rgb"):
        c = [float(v) / 255 for v in hexstr[hexstr.index("(") + 1:hexstr.index(")")].split(",")[:3]]
    else:
        h = hexstr.lstrip("#")
        c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [(v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return (lin[0], lin[1], lin[2], a)


LOOKS = {
    "dark": dict(bg="#0E1020", sweep="#10132a", world=0.10, key=95, rim=110, fill=8, top=26, cmap="berlin", foam="#2a2d38", exposure=0.0),
    "light": dict(bg="#E9ECF4", sweep="#E3E6EE", world=0.30, key=80, rim=45, fill=22, top=30, cmap="vik", foam="#3a3d47", exposure=0.0),
    # The deck's "Lumen" theme: warm paper ground, ink structure, terracotta accent, teal second accent.
    "paper": dict(bg="#F3EEE7", sweep="#F3EEE7", sweep_fade=(1.1, 2.0), sweep_shade=(0.22, 0.72, 0.55), world=0.20, key=37, rim=16, fill=6.5, top=13, fx=0.3, cmap="vik", foam="#CFC6BA", exposure=0.0,
                  view="Standard", warm=True,
                  mats={"print_white": "#F1EDE6", "print_cover": "#EFEBE4", "print_graphite": "#2A2622", "print_accent": "#B5582F",
                        "fastener": "#2A2622", "nema": "#1D1A17", "black_plastic": "#1D1A17", "white_plastic": "#E3DCD2", "servo": "#35524F",
                        "pcb": "#4F7C78", "pcb_black": "#1D1A17", "pcb_red": "#9C4A27", "perfboard": "#C9BEB0", "resistor": "#C9BEB0",
                        "terminal": "#4F7C78", "pvc": "#F4F0EA", "pvc_shaft": "#F4F0EA", "incl_hard": "#B5582F", "incl_soft": "#F3EEE7",
                        "incl_foam": "#B9AE9F"},
                  wires=["#5F574F", "#B5582F", "#4F7C78", "#C9BEB0", "#9C4A27", "#8A8076", "#DDD4C8", "#35524F"]),
}
_wire_slot = {}

# key -> (base hex, metallic, roughness, extras)
MATS = {
    "print_white": ("#dcdad4", 0.0, 0.52, {"bevel": 0.0004}),
    "print_cover": ("#d6d5d1", 0.0, 0.58, {"bevel": 0.0004}),
    "print_graphite": ("#2b2d34", 0.0, 0.46, {"bevel": 0.0004}),
    "print_accent": ("#3A43B0", 0.0, 0.38, {"bevel": 0.0003}),
    "steel_brushed": ("#b9bcc2", 1.0, 0.30, {"aniso": 0.7}),
    "steel": ("#a9acb3", 1.0, 0.28, {}),
    "steel_bright": ("#d2d4d8", 1.0, 0.16, {}),
    "zinc": ("#a7a9ad", 1.0, 0.38, {}),
    "brass": ("#c9983f", 1.0, 0.26, {}),
    "gold": ("#d4ad52", 1.0, 0.30, {}),
    "alu": ("#c9cbcf", 1.0, 0.34, {}),
    "alu_cast": ("#b4b6ba", 1.0, 0.52, {}),
    "fastener": ("#26272b", 1.0, 0.40, {}),
    "nema": ("#141518", 0.85, 0.42, {}),
    "black_plastic": ("#17181b", 0.0, 0.45, {}),
    "white_plastic": ("#d9d5c8", 0.0, 0.42, {}),
    "servo": ("#16233f", 0.0, 0.30, {}),
    "pcb": ("#0f4a2c", 0.0, 0.34, {"coat": 0.4, "noise": True}),
    "pcb_black": ("#15161a", 0.0, 0.36, {"coat": 0.4, "noise": True}),
    "pcb_red": ("#7c1f1c", 0.0, 0.36, {"coat": 0.3}),
    "perfboard": ("#a8834a", 0.0, 0.62, {"noise": True}),
    "resistor": ("#b9a47c", 0.0, 0.5, {}),
    "terminal": ("#2f7a52", 0.0, 0.42, {}),
    "pvc": ("#e6e5e0", 0.0, 0.36, {}),
    "pvc_shaft": ("#e6e5e0", 0.0, 0.33, {}),
    "foam": ("#2a2d38", 0.0, 0.92, {}),
    "incl_hard": ("#d7772a", 0.0, 0.4, {}),
    "incl_soft": ("#ecebe6", 0.0, 1.0, {"sheen": 0.5}),
    "incl_foam": ("#454956", 0.0, 0.95, {}),
}


def set_input(bsdf, names, value):
    for n in names if isinstance(names, (list, tuple)) else [names]:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return True
    return False


def principled(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    return nt, b, out


def make_material(key, look):
    mat = bpy.data.materials.get(key) or bpy.data.materials.new(key)
    nt, b, out = principled(mat)
    if key.startswith("wire_"):
        h = "#" + key[5:]
        if look.get("wires"):   # the CAD's rainbow wire colours are mapped onto the look's palette
            h = look["wires"][_wire_slot.setdefault(key, len(_wire_slot)) % len(look["wires"])]
        set_input(b, "Base Color", srgb(h)); set_input(b, "Roughness", 0.5)
        return mat
    if key == "acrylic":
        # Cycles: real glass. EEVEE: clean alpha-blended sheet with a Fresnel sheen (no dither noise).
        out.target = "CYCLES"
        set_input(b, "Base Color", (1, 1, 1, 1))
        set_input(b, "Roughness", 0.02)
        set_input(b, "IOR", 1.49)
        set_input(b, ["Transmission Weight", "Transmission"], 1.0)
        out2 = nt.nodes.new("ShaderNodeOutputMaterial"); out2.target = "EEVEE"
        tr = nt.nodes.new("ShaderNodeBsdfTransparent"); tr.inputs[0].default_value = (0.97, 0.98, 1.0, 1)
        gl = nt.nodes.new("ShaderNodeBsdfGlossy"); gl.inputs["Roughness"].default_value = 0.04
        fr = nt.nodes.new("ShaderNodeFresnel"); fr.inputs["IOR"].default_value = 1.49
        mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = 0.03; mr.inputs["To Max"].default_value = 0.85
        mix = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(fr.outputs[0], mr.inputs[0]); nt.links.new(mr.outputs[0], mix.inputs[0])
        nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(gl.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out2.inputs[0])
        for attr, val in (("surface_render_method", "BLENDED"), ("use_transparency_overlap", False), ("use_backface_culling", True)):
            try:
                setattr(mat, attr, val)
            except Exception as e:
                print("acrylic setting skipped:", attr, e)
        return mat
    base, metal, rough, ex = MATS[key]
    base = look.get("mats", {}).get(key, base)
    if key == "foam":
        base = look["foam"]
    set_input(b, "Base Color", srgb(base))
    set_input(b, "Metallic", metal)
    set_input(b, "Roughness", rough)
    if ex.get("coat"):
        set_input(b, ["Coat Weight", "Clearcoat"], ex["coat"])
        set_input(b, ["Coat Roughness", "Clearcoat Roughness"], 0.15)
    if ex.get("sheen"):
        set_input(b, ["Sheen Weight", "Sheen"], ex["sheen"])
    if ex.get("aniso"):
        set_input(b, ["Anisotropic"], ex["aniso"])
    if ex.get("bevel"):
        bev = nt.nodes.new("ShaderNodeBevel")
        bev.samples = 4
        bev.inputs["Radius"].default_value = ex["bevel"]
        nt.links.new(bev.outputs[0], b.inputs["Normal"])
    if ex.get("noise"):
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = 400
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = max(0.05, rough - 0.12)
        mr.inputs["To Max"].default_value = min(1.0, rough + 0.12)
        nt.links.new(n.outputs[0], mr.inputs[0])
        nt.links.new(mr.outputs[0], b.inputs["Roughness"])
    return mat


def emission_material(name, color, strength=1.0, alpha=1.0, pure=False):
    """pure=True: emission only (black, non-specular base), so the colour on screen is the colour given, whatever the light."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt, b, out = principled(mat)
    set_input(b, "Base Color", (0, 0, 0, 1) if pure else (color[0], color[1], color[2], 1))
    set_input(b, "Roughness", 1.0 if pure else 0.6)
    if pure:
        set_input(b, ["Specular IOR Level", "Specular"], 0.0)
    set_input(b, ["Emission Color", "Emission"], (color[0], color[1], color[2], 1))
    set_input(b, "Emission Strength", strength)
    return mat


def build_sweep(scene, look):
    name = "Sweep"
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old)
    z0 = -0.1302
    # symmetric cyclorama: curved walls behind (-Y) and in front (+Y), so either camera side works
    R = 1.6
    prof = [(13.6, 12.0)]
    for i in range(24, 0, -1):
        a = (math.pi / 2) * i / 24
        prof.append((12.0 + R * math.sin(a), z0 + R * (1 - math.cos(a))))
    prof += [(12.0, z0), (-12.0, z0)]
    for i in range(1, 25):
        a = (math.pi / 2) * i / 24
        prof.append((-12.0 - R * math.sin(a), z0 + R * (1 - math.cos(a))))
    prof.append((-13.6, 12.0))
    verts, faces = [], []
    for (y, z) in prof:
        verts.append((-16.0, y, z)); verts.append((16.0, y, z))
    for i in range(len(prof) - 1):
        a = i * 2
        faces.append((a, a + 1, a + 3, a + 2))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.update()
    ob = bpy.data.objects.new(name, me)
    col = bpy.data.collections.get("Studio") or bpy.data.collections.new("Studio")
    if col.name not in scene.collection.children:
        scene.collection.children.link(col)
    col.objects.link(ob)
    mat = bpy.data.materials.get("sweep") or bpy.data.materials.new("sweep")
    nt, b, out = principled(mat)
    set_input(b, "Base Color", srgb(look["sweep"]))
    set_input(b, "Roughness", 0.75)
    set_input(b, ["Specular IOR Level", "Specular"], 0.25)
    if look.get("sweep_fade"):
        # A light ground that is flat paper everywhere, with real shadows. The lit floor is read back as a value
        # (Shader to RGB, EEVEE only): full light maps to the exact background colour, shadow to a darker paper.
        # Beyond the fade radius it is plain paper, so there is no pool of light and no horizon.
        r0, r1 = look["sweep_fade"]
        v_shadow, v_lit, floor_min = look["sweep_shade"]
        dif = nt.nodes.new("ShaderNodeBsdfDiffuse"); dif.inputs["Color"].default_value = (1, 1, 1, 1)
        s2r = nt.nodes.new("ShaderNodeShaderToRGB")
        bw = nt.nodes.new("ShaderNodeRGBToBW")
        shade = nt.nodes.new("ShaderNodeMapRange"); shade.interpolation_type = "SMOOTHSTEP"
        shade.inputs["From Min"].default_value = v_shadow; shade.inputs["From Max"].default_value = v_lit
        shade.inputs["To Min"].default_value = floor_min; shade.inputs["To Max"].default_value = 1.0
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        dist = nt.nodes.new("ShaderNodeVectorMath"); dist.operation = "DISTANCE"
        dist.inputs[1].default_value = (-0.15, 0.0, z0)
        fade = nt.nodes.new("ShaderNodeMapRange"); fade.interpolation_type = "SMOOTHSTEP"
        fade.inputs["From Min"].default_value = r0; fade.inputs["From Max"].default_value = r1
        fade.inputs["To Min"].default_value = 0.0; fade.inputs["To Max"].default_value = 1.0
        mx = nt.nodes.new("ShaderNodeMath"); mx.operation = "MAXIMUM"
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = srgb(look["bg"])
        nt.links.new(dif.outputs[0], s2r.inputs[0]); nt.links.new(s2r.outputs[0], bw.inputs[0]); nt.links.new(bw.outputs[0], shade.inputs[0])
        nt.links.new(geo.outputs["Position"], dist.inputs[0]); nt.links.new(dist.outputs["Value"], fade.inputs[0])
        nt.links.new(shade.outputs[0], mx.inputs[0]); nt.links.new(fade.outputs[0], mx.inputs[1])
        nt.links.new(mx.outputs[0], em.inputs["Strength"])
        nt.links.new(em.outputs[0], out.inputs[0])
        mat["pm_s2r"] = True
    me.materials.append(mat)
    return ob


def area(scene, name, loc, target, size, power, color=(1, 1, 1), size_y=None):
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old)
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE" if size_y else "SQUARE"
    ld.size = size
    if size_y:
        ld.size_y = size_y
    ld.energy = power
    ld.color = color
    ld.use_shadow = name in ("Key", "Top", "S6 key")
    if ld.use_shadow:   # jittered soft shadows converge with samples; the default filter leaves fixed speckle in penumbrae
        try:
            ld.use_shadow_jitter = True
            ld.shadow_jitter_overblur = 10
        except Exception as e:
            print("shadow jitter:", e)
    if name in ("Key", "Top"):
        ld.spread = math.radians(160)
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.data.collections["Studio"].objects.link(ob)
    return ob


def build_lights(scene, look):
    c = (-0.26, 0.0, 0.0)
    cool, fillc = ((1.0, 0.97, 0.93), (1.0, 0.97, 0.94)) if look.get("warm") else ((0.92, 0.95, 1.0), (0.95, 0.96, 1.0))
    area(scene, "Key", (-0.1, 1.7, 2.0), c, 2.6, look["key"], (1.0, 0.98, 0.95), 1.6)
    area(scene, "Top", (-0.26, -0.1, 2.2), c, 3.0, look["top"], fillc if look.get("warm") else (0.95, 0.97, 1.0), 1.2)
    area(scene, "RimL", (1.5, -1.3, 0.9), (-0.1, 0, 0.0), 0.5, look["rim"], cool, 2.2)
    area(scene, "RimR", (-1.9, -1.3, 0.9), (-0.4, 0, 0.0), 0.5, look["rim"], cool, 2.2)
    area(scene, "Fill", (0.9, 2.2, 0.35), c, 2.0, look["fill"], fillc, 1.0)


def build_world(scene, look):
    w = bpy.data.worlds.get("Studio") or bpy.data.worlds.new("Studio")
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg_env = nt.nodes.new("ShaderNodeBackground")
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    mix = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    hdr = glob.glob(os.path.join(bpy.utils.resource_path("LOCAL"), "datafiles", "studiolights", "world", "studio.exr"))
    if hdr:
        env.image = bpy.data.images.load(hdr[0], check_existing=True)
        nt.links.new(env.outputs[0], bg_env.inputs[0])
    else:
        print("WARNING: bundled studio.exr not found; flat world")
    bg_env.inputs[1].default_value = look["world"]
    bg_cam.inputs[0].default_value = srgb(look["bg"])
    bg_cam.inputs[1].default_value = 1.0
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(bg_env.outputs[0], mix.inputs[1])
    nt.links.new(bg_cam.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])


def eevee_id():
    ids = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    return "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in ids else "BLENDER_EEVEE"


def setup_render(scene, engine="eevee", samples=None, res=(1920, 1080)):
    r = scene.render
    r.resolution_x, r.resolution_y = res
    r.resolution_percentage = 100
    r.fps = 24
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.compression = 15
    r.use_overwrite = False
    r.use_placeholder = True
    vs = scene.view_settings
    view = LOOKS.get(scene.get("pm_look", "dark"), {}).get("view")
    try:
        if view:   # product-neutral tone mapping keeps the palette's colours true on a light ground
            vs.view_transform = view
            vs.look = "None"
        else:
            vs.view_transform = "AgX"
            vs.look = "AgX - Medium High Contrast"
    except Exception as e:
        print("view transform:", e)
    if engine == "cycles":
        r.engine = "CYCLES"
        cy = scene.cycles
        cy.samples = samples or 128
        cy.use_denoising = True
        cy.use_adaptive_sampling = True
        cy.adaptive_threshold = 0.02
        cy.max_bounces = 8
        cy.transmission_bounces = 8
        cy.glossy_bounces = 4
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "METAL"
            prefs.get_devices()
            for d in prefs.devices:
                d.use = True
            cy.device = "GPU"
        except Exception as e:
            print("cycles GPU setup:", e)
    else:
        r.engine = eevee_id()
        ee = scene.eevee
        for attr, val in (("taa_render_samples", samples or 32), ("use_raytracing", True), ("use_shadows", True),
                          ("ray_tracing_method", "SCREEN"), ("shadow_ray_count", 1), ("shadow_step_count", 6),
                          ("use_volumetric_shadows", False), ("fast_gi_method", "GLOBAL_ILLUMINATION")):
            try:
                setattr(ee, attr, val)
            except Exception as e:
                print("eevee setting skipped:", attr, e)
        try:
            ee.ray_tracing_options.resolution_scale = "2"
            ee.ray_tracing_options.use_denoise = True
        except Exception as e:
            print("eevee rt options:", e)


def apply(scene, look_name):
    look = LOOKS[look_name]
    scene["pm_look"] = look_name
    keys = set()
    for me in bpy.data.meshes:
        for m in me.materials:
            if m:
                keys.add(m.name)
    for k in sorted(keys):
        if k in MATS or k.startswith("wire_") or k == "acrylic":
            make_material(k, look)
        elif k not in ("sweep",) and not k.startswith(("cell_", "fx_")):
            print("no shader rule for material key:", k)
    build_sweep(scene, look)
    build_lights(scene, look)
    build_world(scene, look)
    scene.view_settings.exposure = look["exposure"]
    return look
