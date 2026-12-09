#!/usr/bin/env python3
# Edit, titles and delivery. System Python 3 + Pillow + ffmpeg (not Blender).
#   python3 blender/scripts/assemble.py film     --name Lumen [--src final|animatic] [--res 1920x1080] [--out path.mp4] [--prores]
#   python3 blender/scripts/assemble.py endcards            # one clip per candidate name
#   python3 blender/scripts/assemble.py variants --names Lumen,Digit,Pegasus
# Frames come from blender/out/frames/NNNN.png (final). Any frame that is missing falls back to
# the animatic frame (blender/out/animatic, every 2nd frame) upscaled, so a film can be cut at any time.
# Titles are drawn here with Mona Sans (SIL OFL); label anchors come from blender/data/shots.json.
import argparse, json, math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
BL = os.path.dirname(HERE)
OUT = os.path.join(BL, "out")
DATA = os.path.join(BL, "data")
FONTS = os.path.join(OUT, "fonts", "mona-sans")
FFMPEG = "/opt/homebrew/bin/ffmpeg"
FPS = 24
XF = 12  # cross-dissolve frames (0.5 s)
CLAIM = "About 3\u00d7 fewer presses."
CLAIM_SMALL = "Adaptive vs full raster, simulated phantom."

NAMES = ["Lumen", "Digit", "Pegasus", "PROB’d", "Palpa", "Tactis", "Sonde", "Contour"]
# Looks. "paper" follows the deck's Lumen theme (warm paper, ink, terracotta, teal; logo at both ends);
# "dark" is the first cut (app dark theme). Pick with --look; frames, shots file, app footage and music follow.
LOOK = sys.argv[sys.argv.index("--look") + 1] if "--look" in sys.argv else "paper"
THEMES = {
    "dark": dict(ink=(238, 240, 250), strong=(255, 255, 255), muted=(205, 210, 238), ground=(14, 16, 32), line=(58, 64, 112),
                 head=(255, 255, 255), on_dark=(238, 240, 250), dot=(255, 255, 255), card=(20, 23, 43, 232), grid=(38, 43, 74),
                 cmap="berlin", shadow=170, chip=(205, None), scrim=205, logo=False, frames="frames", shots="shots.json",
                 app="live", music="inspiration.mp3", order=["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"], dissolve={"s2", "s9"}),
    "paper": dict(ink=(29, 26, 23), strong=(29, 26, 23), muted=(95, 87, 79), ground=(243, 238, 231), line=(221, 212, 200),
                  head=(156, 74, 39), on_dark=(243, 238, 231), dot=(181, 88, 47), card=(243, 238, 231, 246), grid=(227, 220, 210),
                  cmap="vik", shadow=60, chip=(240, (201, 190, 176)), scrim=225, logo=True, frames="frames_paper", shots="shots_paper.json",
                  app="live_light", music="candidates/emotional_blockbuster_2.mp3",
                  order=["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"], dissolve={"s1", "s2", "s9"}),
}
T = THEMES[LOOK]
INK, STRONG, MUTED, GROUND, LINE = T["ink"], T["strong"], T["muted"], T["ground"], T["line"]
LOGO = os.path.join(BL, "assets", "lumen_logo.png")
DARK = (29, 26, 23)   # the deck's ink, used as the ground of the opening
# The deck's font is Instrument Sans. If its static TTFs are in blender/out/fonts/instrument-sans/ they are used for
# the paper look; otherwise Mona Sans (already here) stands in.
INSTRUMENT = os.path.join(OUT, "fonts", "instrument-sans")
FONTMAP = {"MonaSans-Light": "InstrumentSans-Regular", "MonaSans-Regular": "InstrumentSans-Regular", "MonaSans-SemiBold": "InstrumentSans-SemiBold",
           "MonaSansDisplay-SemiBold": "InstrumentSans-SemiBold"} if (LOOK == "paper" and os.path.exists(os.path.join(INSTRUMENT, "InstrumentSans-Regular.ttf"))) else {}

shots = json.load(open(os.path.join(DATA, T["shots"])))
scan = json.load(open(os.path.join(DATA, "scan_demo.json")))
SH = {s["id"]: s for s in shots["shots"]}
LABELS = shots["labels"]
SUMMARY = scan["summary"]


def slug(name):
    return "".join(ch for ch in name if ch.isalnum())


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def fade(t, t_in, t_out, d_in=0.45, d_out=0.4):
    """Opacity of an element shown from t_in to t_out (seconds)."""
    return ease((t - t_in) / d_in) * (1 - ease((t - (t_out - d_out)) / d_out))


class Film:
    def __init__(self, res, src, name):
        self.W, self.H = res
        self.S = self.W / 1920.0
        self.src = src
        self.name = name
        self.fallback = {}
        self._fonts = {}
        self._sprites = {}
        self._plate = None
        self._app = {}
        self._hud_bg = None

    # ---------------------------------------------------------------- helpers
    def px(self, v):
        return int(round(v * self.S))

    def font(self, weight, size):
        k = (weight, size)
        if k not in self._fonts:
            f = FONTMAP.get(weight)
            path = os.path.join(INSTRUMENT, "%s.ttf" % f) if f else os.path.join(FONTS, "%s.ttf" % weight)
            self._fonts[k] = ImageFont.truetype(path, max(6, self.px(size)))
        return self._fonts[k]

    def text_sprite(self, runs, tracking=0.0):
        """runs: [(text, weight, size, rgb)] on one baseline -> RGBA sprite (cached)."""
        k = (tuple(runs), tracking)
        if k in self._sprites:
            return self._sprites[k]
        fonts = [self.font(w, s) for (_, w, s, _) in runs]
        asc = max(f.getmetrics()[0] for f in fonts)
        desc = max(f.getmetrics()[1] for f in fonts)
        widths = []
        for (t, _, s, _), f in zip(runs, fonts):
            widths.append(f.getlength(t) + tracking * self.px(s) * max(0, len(t) - 1))
        pad = self.px(8)
        im = Image.new("RGBA", (int(sum(widths)) + pad * 2, asc + desc + pad * 2), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        x = pad
        for (t, _, s, col), f, w in zip(runs, fonts, widths):
            if tracking:
                for ch in t:
                    d.text((x, pad + asc), ch, font=f, fill=col + (255,), anchor="ls")
                    x += f.getlength(ch) + tracking * self.px(s)
                x -= tracking * self.px(s)
            else:
                d.text((x, pad + asc), t, font=f, fill=col + (255,), anchor="ls")
                x += w
        self._sprites[k] = (im, pad, asc)
        return self._sprites[k]

    def put(self, base, sprite, x, y, alpha=1.0):
        if alpha <= 0.003:
            return
        if alpha < 0.997:
            sprite = sprite.copy()
            sprite.putalpha(sprite.getchannel("A").point(lambda v: int(v * alpha)))
        x, y = int(round(x)), int(round(y))
        # clip to the frame
        l, t = max(0, -x), max(0, -y)
        r, b = min(sprite.width, base.width - x), min(sprite.height, base.height - y)
        if r <= l or b <= t:
            return
        if (l, t, r, b) != (0, 0, sprite.width, sprite.height):
            sprite = sprite.crop((l, t, r, b))
        base.alpha_composite(sprite, (x + l, y + t))

    def text(self, base, runs, x, y, alpha=1.0, align="l", tracking=0.0):
        """Draw runs with the baseline at y; x is the left, centre or right edge (1920-space coordinates)."""
        im, pad, asc = self.text_sprite(runs, tracking)
        w = im.width - 2 * pad
        X = self.px(x) - pad - (w / 2 if align == "c" else w if align == "r" else 0)
        self.put(base, im, X, self.px(y) - pad - asc, alpha)
        return w / self.S

    def line(self, base, p0, p1, color, width=2.0, alpha=1.0):
        """Anti-aliased line (drawn 3x and reduced). Points in output pixels."""
        if alpha <= 0.003:
            return
        k = 3
        m = int(width * 2 + 4)
        x0, y0 = min(p0[0], p1[0]) - m, min(p0[1], p1[1]) - m
        w, h = int(abs(p1[0] - p0[0]) + 2 * m), int(abs(p1[1] - p0[1]) + 2 * m)
        im = Image.new("RGBA", (w * k, h * k), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.line([((p0[0] - x0) * k, (p0[1] - y0) * k), ((p1[0] - x0) * k, (p1[1] - y0) * k)], fill=color + (255,), width=max(1, int(width * self.S * k)))
        self.put(base, im.resize((w, h), Image.LANCZOS), x0, y0, alpha)

    def dot(self, base, p, r, color, alpha=1.0, ring=None):
        k = 3
        R = int(r * self.S) + 3
        im = Image.new("RGBA", (2 * R * k, 2 * R * k), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        rr = r * self.S * k
        c = R * k
        d.ellipse([c - rr, c - rr, c + rr, c + rr], fill=color + (255,), outline=(ring + (255,)) if ring else None, width=int(1.5 * k * self.S) if ring else 0)
        self.put(base, im.resize((2 * R, 2 * R), Image.LANCZOS), p[0] - R, p[1] - R, alpha)

    def scrim(self, base, alpha, height=300):
        """Soft ground-coloured gradient at the bottom, under captions (the app's scrim)."""
        if alpha <= 0.003:
            return
        k = ("scrim", height)
        if k not in self._sprites:
            h = self.px(height)
            g = Image.linear_gradient("L").resize((self.W, h))
            g = g.point(lambda v: int(T["scrim"] * (v / 255.0) ** 1.4))
            im = Image.new("RGBA", (self.W, h), GROUND + (0,))
            im.putalpha(g)
            self._sprites[k] = im
        im = self._sprites[k]
        self.put(base, im, 0, self.H - im.height, alpha)

    # ---------------------------------------------------------------- sources
    def render_frame(self, absf):
        p = os.path.join(OUT, T["frames"], "%04d.png" % absf)
        if self.src == "final" and os.path.exists(p) and os.path.getsize(p) > 0:
            try:
                im = Image.open(p).convert("RGBA")
                return im if im.size == (self.W, self.H) else im.resize((self.W, self.H), Image.LANCZOS)
            except Exception:
                pass
        if self.src == "final":   # a neighbouring final frame beats an upscaled animatic frame
            for cand in (absf - 1, absf + 1):
                q = os.path.join(OUT, T["frames"], "%04d.png" % cand)
                same_shot = any(s["start"] <= absf <= s["end"] and s["start"] <= cand <= s["end"] for s in shots["shots"])
                if same_shot and os.path.exists(q) and os.path.getsize(q) > 0:
                    self.fallback[absf] = cand
                    im = Image.open(q).convert("RGBA")
                    return im if im.size == (self.W, self.H) else im.resize((self.W, self.H), Image.LANCZOS)
        for cand in (absf, absf - 1, absf + 1, absf - 2) if LOOK == "dark" else ():
            q = os.path.join(OUT, "animatic", "%04d.png" % cand)
            if os.path.exists(q) and os.path.getsize(q) > 0:
                if self.src == "final":
                    self.fallback[absf] = cand
                im = Image.open(q).convert("RGBA")
                return im if im.size == (self.W, self.H) else im.resize((self.W, self.H), Image.LANCZOS)
        raise FileNotFoundError("no frame for %d" % absf)

    def plate(self, zoom=1.0):
        if LOOK == "paper":   # the deck's ground is flat paper; no rendered plate needed
            return Image.new("RGBA", (self.W, self.H), GROUND + (255,))
        if self._plate is None:
            self._plate = self.render_frame(shots["plate_frame"]).convert("RGB")
        if zoom <= 1.0005:
            return self._plate.convert("RGBA")
        w, h = self.W / zoom, self.H / zoom
        box = ((self.W - w) / 2, (self.H - h) / 2, (self.W + w) / 2, (self.H + h) / 2)
        return self._plate.resize((self.W, self.H), Image.BICUBIC, box=box).convert("RGBA")

    def app_frame(self, i):
        d = os.path.join(OUT, "app", "frames_" + T["app"])
        p = os.path.join(d, "%04d.png" % (i + 1))
        if not os.path.exists(p):
            p = os.path.join(d, "%04d.png" % max(1, min(i + 1, len(os.listdir(d)))))
        return Image.open(p).convert("RGB")

    def logo(self, base, cx, cy, height, alpha=1.0, light=False, align="c"):
        """The deck's logo, height in 1920-space px, centred (or left-aligned) at cx, cy. light=True: ink parts in paper, for dark grounds."""
        k = ("logo", height, light)
        if k not in self._sprites:
            im = Image.open(LOGO).convert("RGBA")
            im = im.crop(im.getbbox())
            if light:
                px = im.load()
                for yy in range(im.height):
                    for xx in range(im.width):
                        r, g, b, al = px[xx, yy]
                        if al and r < 110 and g < 110 and b < 110:
                            px[xx, yy] = THEMES["paper"]["ground"] + (al,)
            h = self.px(height)
            self._sprites[k] = im.resize((max(1, int(im.width * h / im.height)), h), Image.LANCZOS)
        im = self._sprites[k]
        x = self.px(cx) - (im.width / 2 if align == "c" else 0)
        self.put(base, im, x, self.px(cy) - im.height / 2, alpha)

    # ---------------------------------------------------------------- shots
    def caption(self, base, head, body, a, y=962):
        self.scrim(base, a)
        rise = (1 - a) * 10
        self.text(base, [(head + " ", "MonaSans-SemiBold", 52, T["head"]), (body, "MonaSans-Light", 52, INK)], 120, y + rise, a)

    def callout(self, base, anchor, label, a, side, col_x, y=None, glyph=None):
        ax, ay = anchor[0] * self.W, anchor[1] * self.H
        ly = ay if y is None else y * self.S
        runs = [(label, "MonaSans-Regular", 40, STRONG)]
        if glyph:
            runs = [(glyph + "  ", "MonaSans-SemiBold", 40, STRONG)] + runs
        im, pad, asc = self.text_sprite(tuple(runs))
        w = im.width - 2 * pad
        lx = col_x * self.S
        tx = lx if side == "r" else lx - w
        end = (lx - self.px(18), ly) if side == "r" else (lx + self.px(18), ly)
        self.line(base, (ax, ay), end, MUTED, 1.6, a * 0.75)
        self.dot(base, (ax, ay), 5, T["dot"], a)
        # ground-coloured chip behind the text, so labels hold their contrast over lit parts
        k = ("chip", w, im.height)
        if k not in self._sprites:
            px_, py_ = self.px(16), self.px(4)
            chip = Image.new("RGBA", ((w + 2 * px_) * 2, (im.height - 2 * pad + 2 * py_) * 2), (0, 0, 0, 0))
            ImageDraw.Draw(chip).rounded_rectangle([0, 0, chip.width - 1, chip.height - 1], radius=self.px(12) * 2, fill=GROUND + (T["chip"][0],),
                                                   outline=(T["chip"][1] + (255,)) if T["chip"][1] else None, width=max(2, self.px(1.5) * 2))
            self._sprites[k] = (chip.resize((chip.width // 2, chip.height // 2), Image.LANCZOS), px_, py_)
        chip, px_, py_ = self._sprites[k]
        self.put(base, chip, tx - px_, ly - asc * 0.68 - py_, a)
        self.put(base, im, tx - pad, ly - pad - asc * 0.68, a)

    def s0(self, t, i):
        """Opening: the logo on the deck's ink, before the cold open."""
        base = Image.new("RGBA", (self.W, self.H), DARK + (255,))
        self.logo(base, 960, 540, 150, fade(t, 0.25, 9, 0.7), light=True)
        return base

    def s1(self, base, t, i):
        a = fade(t, 2.6, 6.4, 0.9, 0.5)
        self.text(base, [("What if a robot could feel?", "MonaSans-Light", 62, T["on_dark"])], 960, 930, a, "c")

    def s2(self, base, t, i):
        a = fade(t, 5.6, 9.7, 0.7, 0.5)
        if T["logo"]:
            self.logo(base, 120, 912, 78, a, align="l")
            self.text(base, [("An endoluminal palpation mapper", "MonaSans-Regular", 36, MUTED)], 122, 1004, a)
            return
        self.scrim(base, a * 0.8)
        self.text(base, [(self.name, "MonaSansDisplay-SemiBold", 96, STRONG)], 118, 952, a, "l", -0.02)
        self.text(base, [("Palpation mapper", "MonaSans-Light", 40, MUTED)], 124, 1010, a)

    def s3(self, base, t, i):
        labs = [l for l in LABELS if l["shot"] == "s3"]
        f0 = SH["s3"]["start"] + i
        items = []
        for l in labs:
            k = min(max(0, f0 - l["frame0"]), len(l["xy"]) - 1)
            items.append((l, l["xy"][k]))
        right = sorted([it for it in items if it[1][0] >= 0.36], key=lambda it: it[1][1])
        left = sorted([it for it in items if it[1][0] < 0.36], key=lambda it: it[1][1])
        ys, prev = {}, -1e9
        for l, xy in right:
            y = max(xy[1] * 1080, prev + 74)
            ys[l["id"]] = y
            prev = y
        for l, xy in left:
            ys[l["id"]] = xy[1] * 1080 - 70
        for l, xy in items:
            a = fade(t, l["t_in"], l["t_out"])
            if l in [x[0] for x in right]:
                self.callout(base, xy, l["text"], a, "r", 1575, ys[l["id"]])
            else:
                self.callout(base, xy, l["text"], a, "l", 330, ys[l["id"]])

    def s4(self, base, t, i):
        for l in LABELS:
            if l["shot"] == "s4" and l["kind"] == "caption":
                self.caption(base, l["head"], l["text"], fade(t, l["t_in"], l["t_out"]))

    def s5(self, base, t, i):
        a = fade(t, 4.4, 8.2, 0.5, 0.4)
        self.caption(base, "Look inside.", "A foam-lined tube with hidden inclusions.", a)

    def hud(self, base, t, a):
        """Unrolled map (x across, theta up) painting in step with the 3D wall. Same colours and glyphs as the app."""
        if a <= 0.003:
            return
        S = self.S
        pw, ph = self.px(580), self.px(470)
        x0, y0 = self.W - pw - self.px(64), self.px(64)
        if self._hud_bg is None:
            bg = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
            d = ImageDraw.Draw(bg)
            d.rounded_rectangle([0, 0, pw - 1, ph - 1], radius=self.px(18), fill=T["card"], outline=LINE + (255,), width=max(1, self.px(1.5)))
            self._hud_bg = bg
        panel = self._hud_bg.copy()
        d = ImageDraw.Draw(panel)
        reg = scan["region"]
        gx0, gy0, gw, gh = self.px(30), self.px(112), pw - self.px(60), self.px(270)
        cx, cth = reg["x1"] - reg["x0"] + 10, reg["th1"] - reg["th0"] + 15

        def rect(p, inset=0.6):
            ax = gx0 + (p["x"] - p["dx"] / 2 - (reg["x0"] - 5)) / cx * gw
            bx = gx0 + (p["x"] + p["dx"] / 2 - (reg["x0"] - 5)) / cx * gw
            ay = gy0 + gh - (p["theta"] + p["dth"] / 2 - (reg["th0"] - 7.5)) / cth * gh
            by = gy0 + gh - (p["theta"] - p["dth"] / 2 - (reg["th0"] - 7.5)) / cth * gh
            return [ax + inset, ay + inset, bx - inset, by - inset]

        d.rectangle([gx0, gy0, gx0 + gw, gy0 + gh], fill=T["grid"] + (255,))
        times = self._times
        n = sum(1 for tt in times if tt <= t)
        lut = scan["colormaps"][T["cmap"]]
        for p in scan["presses"][:n]:
            c = lut[int(round(p["t"] * 255))]
            rgb = tuple(int(float(v)) for v in c[c.index("(") + 1:c.index(")")].split(",")[:3])
            r = rect(p)
            d.rectangle(r, fill=rgb + (255,))
            if p["cls"] != "normal" and p["pass"] == "fine":
                mx, my, g = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2, max(2, self.px(5.5))
                lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
                ink = (0, 0, 0, 255) if lum > 110 else (255, 255, 255, 255)
                d.line([mx - g, my, mx + g, my], fill=ink, width=max(1, self.px(1.6)))
                if p["cls"] == "stiffer":
                    d.line([mx, my - g, mx, my + g], fill=ink, width=max(1, self.px(1.6)))
        base_a = a
        self.put(base, panel, x0, y0, base_a)
        self.text(base, [("%d" % n, "MonaSansDisplay-SemiBold", 54, STRONG), (" / %d presses" % len(times), "MonaSans-Light", 32, MUTED)], (x0 + gx0) / S, (y0 / S) + 78, a)
        self.text(base, [("← softer", "MonaSans-Regular", 25, MUTED)], (x0 + gx0) / S, y0 / S + 440, a)
        self.text(base, [("stiffer →", "MonaSans-Regular", 25, MUTED)], (x0 + gx0 + gw) / S, y0 / S + 440, a, "r")
        self.text(base, [("normal", "MonaSans-Regular", 25, MUTED)], (x0 + gx0 + gw / 2) / S, y0 / S + 440, a, "c")
        # legend bar
        k = ("legend", gw)
        if k not in self._sprites:
            bar = Image.new("RGBA", (gw, self.px(8)))
            bd = ImageDraw.Draw(bar)
            for xx in range(gw):
                c = lut[int(xx / max(1, gw - 1) * 255)]
                rgb = tuple(int(float(v)) for v in c[c.index("(") + 1:c.index(")")].split(",")[:3])
                bd.line([xx, 0, xx, bar.height], fill=rgb + (255,))
            self._sprites[k] = bar
        self.put(base, self._sprites[k], x0 + gx0, y0 + self.px(398), a)

    def s6(self, base, t, i):
        self._times = [l for l in LABELS if l["id"] == "s6_counter"][0]["times"]
        # the inset leaves when the 3D map is clear of the probe and the finding labels come in
        self.hud(base, t, fade(t, 1.0, shots["scan"]["t_scan_end"] + 1.7, 0.6, 0.5))
        f0 = SH["s6"]["start"] + i
        for l in LABELS:
            if l["shot"] != "s6":
                continue
            a = fade(t, l["t_in"], l["t_out"])
            if l["kind"] == "caption":
                self.caption(base, l["head"], l["text"], a)
            elif l["kind"] == "callout" and l.get("xy"):
                k = min(max(0, f0 - l["frame0"]), len(l["xy"]) - 1)
                xy = l["xy"][k]
                up = l["id"].endswith("stiffer")
                self.callout(base, xy, l["text"], fade(t, l["t_in"], 22.6), "r", xy[0] * 1920 + 150, xy[1] * 1080 + (-150 if up else 150), l.get("glyph"))
        tf = shots["scan"]["t_scan_end"] + 1.6
        self.caption(base, "Two suspected inclusions.", "Found in %d presses." % len(self._times), fade(t, tf, 22.6))

    def s7(self, t, i):
        base = self.plate(1.0 + 0.02 * t / 10)
        sc = 0.80 + 0.02 * ease(t / 10)
        w, h = int(self.W * sc) // 2 * 2, int(self.H * sc) // 2 * 2
        app = self.app_frame(i).resize((w, h), Image.LANCZOS)
        k = ("mask", w, h)
        if k not in self._sprites:
            m = Image.new("L", (w * 2, h * 2), 0)
            ImageDraw.Draw(m).rounded_rectangle([0, 0, w * 2 - 1, h * 2 - 1], radius=self.px(26) * 2, fill=255)
            self._sprites[k] = m.resize((w, h), Image.LANCZOS)
            sh = Image.new("RGBA", (w + self.px(240), h + self.px(240)), (0, 0, 0, 0))
            ImageDraw.Draw(sh).rounded_rectangle([self.px(120), self.px(140), self.px(120) + w, self.px(140) + h], radius=self.px(26), fill=DARK + (T["shadow"],))
            self._sprites[("shadow", w, h)] = sh.filter(ImageFilter.GaussianBlur(self.px(38)))
        x, y = (self.W - w) // 2, (self.H - h) // 2 - self.px(34)
        self.put(base, self._sprites[("shadow", w, h)], x - self.px(120), y - self.px(120))
        rgba = app.convert("RGBA")
        rgba.putalpha(self._sprites[k])
        self.put(base, rgba, x, y)
        ImageDraw.Draw(base).rounded_rectangle([x, y, x + w - 1, y + h - 1], radius=self.px(26), outline=LINE + (255,), width=max(1, self.px(1.5)))
        a = fade(t, 0.6, 10.4, 0.6, 0.4)
        self.text(base, [("The app plans the scan ", "MonaSans-SemiBold", 40, STRONG), ("and draws the map as it goes.", "MonaSans-Light", 40, INK)], 960, 1036, a, "c")
        return base

    def s8(self, t, i):
        base = self.plate(1.0 + 0.03 * t / 6)
        # Copy from the plan. The simulated whole-tube run behind it: adaptive 572 vs raster 2,232 presses (3.9x)
        # on seed 571, 3.3-3.9x across runs (docs/decisions.md), so "about 3x" is the conservative reading.
        a1, a2, a3 = fade(t, 0.3, 6.6, 0.6), fade(t, 1.1, 6.6, 0.6), fade(t, 2.0, 6.6, 0.6)
        self.text(base, [("Same findings.", "MonaSansDisplay-SemiBold", 118, STRONG)], 960, 470 + (1 - a1) * 14, a1, "c", -0.02)
        self.text(base, [(CLAIM, "MonaSansDisplay-SemiBold", 118, STRONG)], 960, 612 + (1 - a2) * 14, a2, "c", -0.02)
        self.text(base, [(CLAIM_SMALL, "MonaSans-Light", 36, MUTED)], 960, 730, a3, "c")
        return base

    def s9(self, t, i):
        base = self.plate(1.03 + 0.02 * t / 6)
        a1, a2 = fade(t, 0.5, 9, 0.9), fade(t, 1.5, 9, 0.8)
        if T["logo"]:
            self.logo(base, 960, 470 + (1 - a1) * 12, 170, a1)
            self.text(base, [("An endoluminal palpation mapper", "MonaSans-Regular", 44, MUTED)], 960, 640, a2, "c")
        else:
            self.text(base, [(self.name, "MonaSansDisplay-SemiBold", 190, STRONG)], 960, 540 + (1 - a1) * 12, a1, "c", -0.025)
            self.text(base, [("Palpation mapper", "MonaSans-Light", 46, INK)], 960, 628, a2, "c", 0.01)
        self.text(base, [("ME 571 Medical Robotics, Boston University, 2026", "MonaSans-Regular", 30, MUTED)], 960, 936, a2, "c")
        self.text(base, [("Student prototype, not a medical device.", "MonaSans-SemiBold", 32, INK)], 960, 988, a2, "c")
        return base

    def shot_frame(self, sid, i):
        t = i / FPS
        if sid in SH:
            base = self.render_frame(SH[sid]["start"] + i)
            getattr(self, sid)(base, t, i)
            return base
        return getattr(self, sid)(t, i)


LENGTHS = {s["id"]: s["end"] - s["start"] + 1 for s in shots["shots"]}
LENGTHS.update({p["id"]: int(round(p["seconds"] * FPS)) for p in shots["post"]})
LENGTHS["s0"] = int(round(2.6 * FPS))
ORDER = T["order"]
DISSOLVE_INTO = T["dissolve"]


def timeline(segment=None):
    """Yields (list of (shot, local frame, weight)) per output frame. Dissolves overlap the two shots."""
    seq = segment or ORDER
    out = []
    for n, sid in enumerate(seq):
        L = LENGTHS[sid]
        start = 0
        if sid in DISSOLVE_INTO and n > 0:
            prev = seq[n - 1]
            Lp = LENGTHS[prev]
            for j in range(XF):
                w = ease((j + 1) / (XF + 1))
                out[-XF + j] = [(prev, Lp - XF + j, 1 - w), (sid, j, w)]
            start = XF
        for i in range(start, L):
            out.append([(sid, i, 1.0)])
    return out


def encode(film, frames, path, codec="prores", audio=None, fade_black=(0, 0)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (film.W, film.H), "-r", str(FPS), "-i", "-"]
    if audio:
        cmd += ["-i", audio]
    if codec == "prores":
        cmd += ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-vendor", "apl0"]
    else:
        cmd += ["-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    if audio:
        cmd += ["-c:a", "aac", "-b:a", "256k", "-shortest"]
    cmd += [path]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n = len(frames)
    for k, parts in enumerate(frames):
        im = None
        for (sid, i, w) in parts:
            fr = film.shot_frame(sid, i).convert("RGB")
            im = fr if im is None else Image.blend(im, fr, w)
        fi, fo = fade_black
        if fi and k < fi:
            im = Image.blend(Image.new("RGB", im.size, (0, 0, 0)), im, ease((k + 1) / fi))
        if fo and k >= n - fo:
            im = Image.blend(Image.new("RGB", im.size, (0, 0, 0)), im, ease((n - k) / fo))
        p.stdin.write(im.tobytes())
        if k % 240 == 0:
            print("  %s %d/%d" % (os.path.basename(path), k, n), flush=True)
    p.stdin.close()
    if p.wait() != 0:
        raise RuntimeError("ffmpeg failed for " + path)


def ensure_app_frames():
    d = os.path.join(OUT, "app", "frames_" + T["app"])
    need = LENGTHS["s7"]
    if os.path.isdir(d) and len(os.listdir(d)) >= need:
        return
    os.makedirs(d, exist_ok=True)
    meta = json.load(open(os.path.join(OUT, "app", T["app"] + ".json")))
    ss = meta["trimStart_s"] + 3.0
    # 20 s of the recording played at 2x, so the coarse -> refining hand-over sits mid-shot
    subprocess.check_call([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", "%.2f" % ss, "-t", "20.5", "-i", os.path.join(OUT, "app", T["app"] + ".webm"),
                           "-vf", "setpts=0.5*PTS,fps=%d" % FPS, "-frames:v", str(need), os.path.join(d, "%04d.png")])


def music(seconds, path, track=None, start=0.0):
    src = os.path.join(OUT, "audio", "src", track or T["music"])
    if not os.path.exists(src):
        return None
    af = "atrim=%.3f:%.3f,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=2.0,afade=t=out:st=%.3f:d=4.5,loudnorm=I=-16:TP=-1.5:LRA=11" % (start, start + seconds, seconds - 4.5)
    subprocess.check_call([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-af", af, "-ar", "48000", "-c:a", "pcm_s16le", path])
    return path


def concat(parts, audio, out_mp4, out_mov=None):
    lst = out_mp4 + ".txt"
    with open(lst, "w") as fh:
        for p in parts:
            fh.write("file '%s'\n" % p.replace("'", "'\\''"))
    a = ["-i", audio] if audio else []
    amap = ["-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "256k", "-shortest"] if audio else []
    subprocess.check_call([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst] + a +
                          ["-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart"] + amap + [out_mp4])
    if out_mov:
        amap2 = ["-map", "0:v", "-map", "1:a", "-c:a", "pcm_s16le", "-shortest"] if audio else []
        subprocess.check_call([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst] + a + ["-c:v", "copy"] + amap2 + [out_mov])
    os.remove(lst)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["film", "endcards", "variants"])
    ap.add_argument("--name", default="Lumen")
    ap.add_argument("--names", default="Lumen,Digit,Pegasus")
    ap.add_argument("--src", default="final")
    ap.add_argument("--res", default="1920x1080")
    ap.add_argument("--out", default=None)
    ap.add_argument("--prores", action="store_true")
    ap.add_argument("--look", default=LOOK, help="paper (deck theme, default) or dark (first cut)")
    ap.add_argument("--music", default=None, help="track under blender/out/audio/src/ (default: the look's track)")
    ap.add_argument("--music-start", type=float, default=0.0)
    ap.add_argument("--audio-only", action="store_true", help="re-use the cut video in --out and only swap the music")
    a = ap.parse_args()
    res = tuple(int(v) for v in a.res.split("x"))
    tmp = os.path.join(OUT, "tmp_%s_%s_%d" % (LOOK, a.src, res[1]))
    os.makedirs(tmp, exist_ok=True)
    ensure_app_frames()

    def seg(name, ids, tag, fade_black=(0, 0)):
        path = os.path.join(tmp, "%s_%s.mov" % (tag, slug(name) if name else "all"))
        film = Film(res, a.src, name or "")
        encode(film, timeline(ids), path, "prores", fade_black=fade_black)
        return path, film

    if a.cmd in ("film", "variants"):
        names = [a.name] if a.cmd == "film" else a.names.split(",")
        mid = os.path.join(tmp, "B_all.mov")
        report = {}
        if not (a.cmd == "variants" and os.path.exists(mid)):
            mid, f = seg(None, ["s3", "s4", "s5", "s6", "s7"], "B")
            report.update(f.fallback)
        total = sum(LENGTHS[s] for s in ORDER) - len([s for s in ORDER[1:] if s in DISSOLVE_INTO]) * XF
        aud = music(total / FPS, os.path.join(tmp, "music.wav"), a.music, a.music_start)
        for nm in names:
            nm = nm.replace("'", "’")
            A, fa = seg(nm, [x for x in ORDER if x in ("s0", "s1", "s2")], "A", fade_black=(10, 0))
            Cc, fc = seg(nm, ["s8", "s9"], "C", fade_black=(0, 18))
            report.update(fa.fallback)
            if a.cmd == "film":
                out = a.out or os.path.join(OUT, "film_1080p.mp4" if a.src == "final" else "animatic.mp4")
                mov = os.path.join(OUT, "film_1080p_prores.mov") if (a.prores and a.src == "final") else None
            else:
                out = os.path.join(OUT, "variants", "film_%s_1080p.mp4" % slug(nm))
                mov = None
            os.makedirs(os.path.dirname(out), exist_ok=True)
            concat([A, mid, Cc], aud, out, mov)
            print("WROTE", out, "(%d frames, %.1f s)" % (total, total / FPS))
        by_shot = {}
        for absf in report:
            for s in shots["shots"]:
                if s["start"] <= absf <= s["end"]:
                    by_shot[s["id"]] = by_shot.get(s["id"], 0) + 1
        json.dump({"fallback_frames_by_shot": by_shot, "total_fallback": len(report)}, open(os.path.join(OUT, "assemble_%s.json" % a.src), "w"), indent=1)
        print("fallback (animatic) frames by shot:", by_shot or "none")
    else:
        for nm in NAMES:
            film = Film(res, a.src, nm)
            L2 = LENGTHS["s2"]
            frames = [[("s2", i, 1.0)] for i in range(L2 - int(5.2 * FPS), L2)] + [[("s9", i, 1.0)] for i in range(LENGTHS["s9"])]
            out = os.path.join(OUT, "endcards", "%s.mp4" % slug(nm))
            encode(film, frames, out, "h264", fade_black=(8, 14))
            still = film.shot_frame("s9", int(4.5 * FPS)).convert("RGB")
            still.save(os.path.join(OUT, "endcards", "%s.png" % slug(nm)))
            print("WROTE", out)


if __name__ == "__main__":
    main()
