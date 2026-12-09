# Builds blender/scenes/base.blend from the Fusion export (geometry + rig only).
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/scripts/build_scene.py
# One collection per module, one object per CAD component (bodies joined, one material
# slot per material key), fasteners joined to the component they sit on, and a small
# kinematic rig: RIG_adv (advance, X) > RIG_rot (shaft rotation about X) > RIG_press (rack).
import bpy, bmesh, json, os, sys, time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pm_common as C

t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0

manifest = json.load(open(os.path.join(C.EXPORT, "components.json")))
comps = {c["index"]: c for c in manifest["components"]}
log = {"skipped": [], "hidden_bodies": [], "fasteners": {}, "objects": []}


def read_body(path_cache, comp, body):
    data = path_cache.setdefault(comp["file"], np.memmap(os.path.join(C.EXPORT, comp["file"]), dtype=np.uint8, mode="r"))
    nv, nt, off = body["nv"], body["nt"], body["offset"]
    co = np.frombuffer(data, dtype="<f4", count=nv * 3, offset=off).reshape(-1, 3)
    no = np.frombuffer(data, dtype="<f4", count=nv * 3, offset=off + nv * 12).reshape(-1, 3)
    ix = np.frombuffer(data, dtype="<i4", count=nt * 3, offset=off + nv * 24).reshape(-1, 3)
    # Fusion (x, y, z) cm -> Blender (x, -z, y) m
    cob = np.empty_like(co)
    cob[:, 0] = co[:, 0]; cob[:, 1] = -co[:, 2]; cob[:, 2] = co[:, 1]
    nob = np.empty_like(no)
    nob[:, 0] = no[:, 0]; nob[:, 1] = -no[:, 2]; nob[:, 2] = no[:, 1]
    return cob * C.CM, nob, ix


def make_mesh(name, parts):
    """parts: list of (co, no, ix, matkey). Returns a mesh with custom normals and material slots."""
    keys = []
    for p in parts:
        if p[3] not in keys:
            keys.append(p[3])
    co = np.concatenate([p[0] for p in parts]).astype(np.float32)
    no = np.concatenate([p[1] for p in parts]).astype(np.float32)
    offs = np.cumsum([0] + [len(p[0]) for p in parts])
    ix = np.concatenate([p[2] + offs[i] for i, p in enumerate(parts)]).astype(np.int32)
    mat = np.concatenate([np.full(len(p[2]), keys.index(p[3]), dtype=np.int32) for p in parts])
    me = bpy.data.meshes.new(name)
    nt = len(ix)
    me.vertices.add(len(co))
    me.loops.add(nt * 3)
    me.polygons.add(nt)
    me.vertices.foreach_set("co", co.ravel())
    me.loops.foreach_set("vertex_index", ix.ravel())
    me.polygons.foreach_set("loop_start", np.arange(0, nt * 3, 3, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(nt, 3, dtype=np.int32))
    me.polygons.foreach_set("material_index", mat)
    me.polygons.foreach_set("use_smooth", np.ones(nt, dtype=bool))
    me.update(calc_edges=True)
    me.validate(clean_customdata=False)
    if len(me.vertices) == len(no):
        n = no / np.maximum(np.linalg.norm(no, axis=1, keepdims=True), 1e-9)
        me.normals_split_custom_set_from_vertices(n.tolist())
    for k in keys:
        m = bpy.data.materials.get(k) or bpy.data.materials.new(k)
        me.materials.append(m)
    return me


def decimate_part(co, no, ix, target_tris):
    """Weld + collapse-decimate a dense swept wire. Returns (co, no, ix) with smooth normals."""
    me = bpy.data.meshes.new("tmp")
    nt = len(ix)
    me.vertices.add(len(co)); me.loops.add(nt * 3); me.polygons.add(nt)
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.loops.foreach_set("vertex_index", ix.astype(np.int32).ravel())
    me.polygons.foreach_set("loop_start", np.arange(0, nt * 3, 3, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(nt, 3, dtype=np.int32))
    me.update(calc_edges=True)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-6)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("tmp", me)
    scene.collection.objects.link(ob)
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = min(1.0, target_tris / max(1, len(me.polygons)))
    mod.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    m2 = bpy.data.meshes.new_from_object(ev)
    m2.calc_loop_triangles()
    nv = len(m2.vertices)
    co2 = np.empty(nv * 3, dtype=np.float32); m2.vertices.foreach_get("co", co2)
    no2 = np.empty(nv * 3, dtype=np.float32); m2.vertices.foreach_get("normal", no2)
    tri = np.empty(len(m2.loop_triangles) * 3, dtype=np.int32); m2.loop_triangles.foreach_get("vertices", tri)
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); bpy.data.meshes.remove(m2)
    return co2.reshape(-1, 3), no2.reshape(-1, 3), tri.reshape(-1, 3)


# ---------- collections and rig ----------
cols = {}
for m in C.MODULE_ORDER:
    col = bpy.data.collections.new(m)
    scene.collection.children.link(col)
    cols[m] = col
rig_col = bpy.data.collections.new("Rig")
scene.collection.children.link(rig_col)


def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.02
    e.location = loc
    rig_col.objects.link(e)
    if parent:
        e.parent = parent
    return e


RIG_adv = empty("RIG_adv")
RIG_rot = empty("RIG_rot", parent=RIG_adv)
RIG_press = empty("RIG_press", parent=RIG_rot)
RIG_pinion15 = empty("RIG_pinion15", C.f2b(C.PINION15_AXIS), RIG_rot)
RIG_pinion20 = empty("RIG_pinion20", C.f2b(C.PINION20_AXIS), RIG_adv)
RIG_coupler = empty("RIG_coupler", C.f2b(C.COUPLER_AXIS))
rigs = {"adv": RIG_adv, "rot": RIG_rot, "static": None}
special = {C.RACK: RIG_press, C.PINION15: RIG_pinion15, C.PINION20: RIG_pinion20, C.COUPLER: RIG_coupler}


def parent_keep(ob, parent):
    if parent is None:
        return
    ob.parent = parent
    ob.matrix_parent_inverse = parent.matrix_world.inverted()


bpy.context.view_layer.update()
cache = {}
samples = {}   # object name -> sampled world points (for fastener assignment)
obj_info = {}  # object name -> (module, rig parent)

# ---------- components ----------
for idx, comp in comps.items():
    if idx in C.SKIP_COMPONENTS:
        log["skipped"].append({"component": comp["name"], "why": C.SKIP_COMPONENTS[idx]})
        continue
    if idx in C.FASTENER_COMPONENTS:
        continue
    groups = {}  # object name -> parts
    for body in comp["bodies"]:
        if C.hide_body(idx, body["name"], body["visible"]):
            log["hidden_bodies"].append(comp["name"] + " / " + body["name"])
            continue
        co, no, ix = read_body(cache, comp, body)
        rgba = (body.get("colour") or {}).get("rgba")
        key = C.material_key(idx, body["occurrence"] if idx == C.COVER else comp["name"], body["name"], body["appearance"], rgba)
        name = C.short_name(comp["name"])
        module = C.module_of(idx)
        parent = special.get(idx, rigs[C.rig_of(idx)])
        if idx == C.CABLES and body["nt"] > 4000:
            target = int(np.clip(body["nt"] * 0.03, 3000, 14000))
            co, no, ix = decimate_part(co, no, ix, target)
        if idx == 39:  # M8 axle hardware: yoke set rides the carriage, mouth set is static
            if np.asarray(body["bbox_cm"])[:, 0].mean() * 10 > -200:
                name, module, parent = "M8 axle hardware mouth", "Phantom", None
            else:
                name = "M8 axle hardware yoke"
        if idx == C.COVER:
            b = body["name"].lower()
            if "acrylic window" in b:
                name = "Cover acrylic window"
            elif body["occurrence"].lower().startswith("v2 cover hardware"):
                name = "Cover hardware"
            elif "top" in b:
                name = "Cover top"
            elif "side" in b:
                name = "Cover side"
            elif "rear panel" in b:
                name = "Cover rear"
            else:
                name = "Cover front frame"
        groups.setdefault(name, {"parts": [], "module": module, "parent": parent})["parts"].append((co, no, ix, key))
    for name, g in groups.items():
        me = make_mesh(name, g["parts"])
        ob = bpy.data.objects.new(name, me)
        cols[g["module"]].objects.link(ob)
        ob["pm_module"] = g["module"]
        ob["pm_component"] = idx
        parent_keep(ob, g["parent"])
        allco = np.concatenate([p[0] for p in g["parts"]])
        samples[name] = allco[:: max(1, len(allco) // 6000)]
        obj_info[name] = (g["module"], g["parent"])
        log["objects"].append({"name": name, "module": g["module"], "tris": int(sum(len(p[2]) for p in g["parts"]))})
    print("built %-40s %.1fs" % (comp["name"][:40], time.time() - t0), flush=True)

# ---------- fasteners: each joins the component it is nearest to ----------
names = [n for n in samples if not n.startswith("Cover") and n != "Cables rev F (W1-W12, swept, real diameter)"]
fast = {}
for idx in C.FASTENER_COMPONENTS:
    comp = comps[idx]
    for body in comp["bodies"]:
        if C.hide_body(idx, body["name"], body["visible"]):
            continue
        co, no, ix = read_body(cache, comp, body)
        pts = co[:: max(1, len(co) // 60)]
        best, bestd = None, 1e9
        for n in names:
            s = samples[n]
            d = np.min(np.linalg.norm(s[None, :, :] - pts[:, None, :], axis=2))
            if d < bestd - 1e-5:
                best, bestd = n, d
        key = C.material_key(idx, comp["name"], body["name"], body["appearance"], None)
        fast.setdefault(best, []).append((co, no, ix, key))
        log["fasteners"].setdefault(best, []).append(body["name"])
for host, parts in fast.items():
    module, parent = obj_info[host]
    name = "Fasteners · " + host
    ob = bpy.data.objects.new(name, make_mesh(name, parts))
    cols[module].objects.link(ob)
    ob["pm_module"] = module
    ob["pm_fastener"] = True
    ob["pm_host"] = host
    parent_keep(ob, parent)
    log["objects"].append({"name": name, "module": module, "tris": int(sum(len(p[2]) for p in parts))})

total = sum(o["tris"] for o in log["objects"])
log["total_tris"] = total
os.makedirs(C.SCENES, exist_ok=True)
os.makedirs(C.OUT, exist_ok=True)
json.dump(log, open(os.path.join(C.OUT, "build_log.json"), "w"), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=C.BASE_BLEND, compress=True)
print("SAVED %s objects=%d tris=%d in %.1fs" % (C.BASE_BLEND, len(log["objects"]), total, time.time() - t0))
