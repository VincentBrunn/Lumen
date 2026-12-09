# Generic renderer for film.blend.
#   Blender -b blender/scenes/film.blend --python blender/scripts/render.py -- \
#       --engine eevee|cycles --frames 1-144 | 10,50,90 --res 1920x1080 --samples 32 \
#       --out blender/out/frames/s1/ [--camera CamName] [--step 1] [--look-check]
# Frames that already exist are skipped (overwrite off), so a crashed run resumes.
import bpy, sys, os, time, argparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look as L

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--engine", default="eevee")
ap.add_argument("--frames", required=True)
ap.add_argument("--res", default="1920x1080")
ap.add_argument("--samples", type=int, default=None)
ap.add_argument("--out", required=True)
ap.add_argument("--camera", default=None)
ap.add_argument("--step", type=int, default=1)
ap.add_argument("--overwrite", action="store_true")
ap.add_argument("--rt", type=int, default=1, help="EEVEE ray tracing on/off")
ap.add_argument("--device", default="gpu", help="Cycles device: gpu or cpu")
ap.add_argument("--py", default=None, help="Python statement run before rendering (experiments)")
a = ap.parse_args(argv)

scene = bpy.context.scene
w, h = [int(v) for v in a.res.split("x")]
L.setup_render(scene, a.engine, a.samples, (w, h))
if a.engine != "cycles":
    try:
        scene.eevee.use_raytracing = bool(a.rt)
    except Exception as e:
        print(e)
if a.engine == "cycles" and a.device == "cpu":
    scene.cycles.device = "CPU"
if a.py:
    exec(a.py)
if "-" in a.frames:
    f0, f1 = [int(v) for v in a.frames.split("-")]
    frames = list(range(f0, f1 + 1, a.step))
else:
    frames = [int(v) for v in a.frames.split(",")]
os.makedirs(a.out if a.out.endswith("/") else os.path.dirname(a.out), exist_ok=True)
t_all = time.time()
done = 0
for f in frames:
    path = "%s%04d.png" % (a.out, f)
    if os.path.exists(path) and not a.overwrite and os.path.getsize(path) > 0:
        continue
    open(path, "ab").close()  # placeholder
    scene.frame_set(f)
    if a.camera:
        scene.camera = bpy.data.objects[a.camera]
    else:
        for m in sorted(scene.timeline_markers, key=lambda m: m.frame):
            if m.frame <= f and m.camera:
                scene.camera = m.camera
    scene.render.filepath = path
    t = time.time()
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as e:
        if os.path.exists(path) and os.path.getsize(path) == 0:
            os.remove(path)
        raise
    done += 1
    print("FRAME %d %.2fs (%s %dx%d)" % (f, time.time() - t, a.engine, w, h), flush=True)
print("RENDERED %d frames in %.1fs" % (done, time.time() - t_all), flush=True)
