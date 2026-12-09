# Quick look check: base.blend + look -> a few EEVEE previews.
#   Blender -b blender/scenes/base.blend --python blender/scripts/preview_look.py -- dark|light [cycles]
import bpy, sys, os, time
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pm_common as C, look as L
argv = sys.argv[sys.argv.index("--") + 1:]
name = argv[0]
engine = argv[1] if len(argv) > 1 else "eevee"
scene = bpy.context.scene
L.apply(scene, name)
def cam(nm, loc, target, lens=50):
    cd = bpy.data.cameras.new(nm); cd.lens = lens; cd.sensor_width = 36
    ob = bpy.data.objects.new(nm, cd); scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob
views = {
    "hero": cam("hero", (0.85, 1.75, 0.62), (-0.27, 0, -0.02), 50),
    "back": cam("back", (-1.5, -1.5, 0.7), (-0.27, 0, -0.02), 50),
    "head": cam("head", (0.16, 0.22, 0.12), (0.0, 0, 0.01), 60),
    "top": cam("top", (-0.3, 0.3, 1.6), (-0.3, 0, 0), 35),
}
hide = {"inside": ["Cover"], "headx": ["Cover", "Phantom"]}
views["inside"] = cam("inside", (-0.05, 0.95, 0.45), (-0.45, 0, -0.03), 50)
views["headx"] = cam("headx", (0.17, 0.2, 0.13), (-0.01, 0, 0.0), 70)
L.setup_render(scene, engine, 16 if engine == "eevee" else 48, (1280, 720))
for k, c in views.items():
    scene.camera = c
    for col in bpy.data.collections:
        if col.name in C.MODULE_ORDER:
            for o in col.objects:
                o.hide_render = col.name in hide.get(k, [])
    scene.render.filepath = os.path.join(C.OUT, "lookdev", "%s_%s_%s.png" % (name, k, engine))
    t = time.time(); bpy.ops.render.render(write_still=True)
    print("VIEW", k, "%.1fs" % (time.time() - t), flush=True)
