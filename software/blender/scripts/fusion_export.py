# Fusion 360 API script (run through the Fusion MCP connector, readOnly=true).
# Exports every visible top-level occurrence of the ACTIVE design as raw triangle
# meshes in world coordinates, one .bin per occurrence, plus components.json.
# It never edits, saves or closes the document: it only reads B-rep bodies and
# asks the mesh calculator for display triangles.
#
# Resumable: each call works for ~BUDGET_S seconds, then stops; call it again
# until it prints DONE. Progress lives in <OUT>/progress.json.
#
# .bin layout per body (offsets in components.json), little-endian:
#   float32 coords[3*nv] (cm), float32 normals[3*nv], int32 indices[3*nt]
import adsk.core, adsk.fusion, json, os, time, re
from array import array

OUT = os.path.join(os.path.expanduser("~"), "lumen-fusion-export")  # where the mesh export is written
EXPECT = "V2 cover (V1 rev H + cover)"
BUDGET_S = 40
SURF_TOL_CM = 0.003      # 0.03 mm chord error
NORMAL_DEV = 0.16        # rad, ~9 deg: smooth gears and dome


def slug(s):
    return re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_")[:60]


def colour_of(appearance):
    if not appearance:
        return None
    props = appearance.appearanceProperties
    for i in range(props.count):
        p = props.item(i)
        cp = adsk.core.ColorProperty.cast(p)
        if cp and cp.value:
            c = cp.value
            return {"prop": p.name, "rgba": [c.red, c.green, c.blue, c.opacity]}
    return None


def bodies_of(occ, out):
    for j in range(occ.bRepBodies.count):
        out.append((occ, occ.bRepBodies.item(j)))
    for k in range(occ.childOccurrences.count):
        bodies_of(occ.childOccurrences.item(k), out)


def run(_context: str):
    t0 = time.time()
    app = adsk.core.Application.get()
    doc = app.activeDocument
    if EXPECT not in doc.name:
        raise RuntimeError("Active document is not the hero design: " + doc.name)
    design = adsk.fusion.Design.cast(app.activeProduct)
    root = design.rootComponent
    os.makedirs(OUT, exist_ok=True)
    prog_path = os.path.join(OUT, "progress.json")
    prog = {"next": 0, "components": []}
    if os.path.exists(prog_path):
        with open(prog_path) as f:
            prog = json.load(f)
    n = root.occurrences.count
    i = prog["next"]
    while i < n and time.time() - t0 < BUDGET_S:
        occ = root.occurrences.item(i)
        entry = {
            "index": i,
            "name": occ.name,
            "component": occ.component.name,
            "visible": bool(occ.isVisible),
            "file": "%02d_%s.bin" % (i, slug(occ.component.name)),
            "transform": list(occ.transform2.asArray()),
            "bodies": [],
        }
        bb = occ.boundingBox
        entry["bbox_cm"] = [bb.minPoint.asArray(), bb.maxPoint.asArray()]
        pairs = []
        bodies_of(occ, pairs)
        tris = 0
        with open(os.path.join(OUT, entry["file"]), "wb") as f:
            for (o, b) in pairs:
                calc = b.meshManager.createMeshCalculator()
                calc.surfaceTolerance = SURF_TOL_CM
                calc.maxNormalDeviation = NORMAL_DEV
                mesh = calc.calculate()
                co = array("f", mesh.nodeCoordinatesAsFloat)
                no = array("f", mesh.normalVectorsAsFloat)
                ix = array("i", mesh.nodeIndices)
                off = f.tell()
                co.tofile(f); no.tofile(f); ix.tofile(f)
                bbb = b.boundingBox
                ap = b.appearance
                entry["bodies"].append({
                    "name": b.name,
                    "occurrence": o.name,
                    "visible": bool(b.isVisible),
                    "appearance": ap.name if ap else None,
                    "colour": colour_of(ap),
                    "material": b.material.name if b.material else None,
                    "offset": off,
                    "nv": len(co) // 3,
                    "nt": len(ix) // 3,
                    "bbox_cm": [bbb.minPoint.asArray(), bbb.maxPoint.asArray()],
                    "volume_cm3": b.volume,
                })
                tris += len(ix) // 3
        entry["triangles"] = tris
        prog["components"].append(entry)
        i += 1
        prog["next"] = i
        with open(prog_path, "w") as f:
            json.dump(prog, f)
        print("%d %s bodies=%d tris=%d t=%.1fs" % (entry["index"], entry["name"], len(pairs), tris, time.time() - t0))
    if i >= n:
        manifest = {
            "document": doc.name,
            "exported": time.strftime("%Y-%m-%d %H:%M:%S"),
            "units": "cm (Fusion internal); multiply by 10 for mm",
            "axes": "Fusion world: X along the shaft/pipe axis, Y up, Z lateral",
            "surfaceTolerance_cm": SURF_TOL_CM,
            "maxNormalDeviation_rad": NORMAL_DEV,
            "components": prog["components"],
        }
        with open(os.path.join(OUT, "components.json"), "w") as f:
            json.dump(manifest, f, indent=1)
        print("DONE %d components, %d triangles" % (n, sum(c["triangles"] for c in prog["components"])))
    else:
        print("MORE next=%d of %d" % (i, n))
