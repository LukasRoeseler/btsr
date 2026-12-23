#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AAA / Film-Reference Blender 5.3 rebuild (v3) of the Lola T70 MkIII GT Coupe (Sunoco #6)
for OmegaSim (img/autos/lolat70/), matching the Sbarro Lola T70 STL silhouette proportions
(4.28 m x 1.94 m x 1.05 m, 2.46 m wheelbase).

v3 improvements:
  - Continuous lofted flying-buttress fins seamlessly flowing from roof into rear haunches (zero pipe caps)
  - A-pillars flush inside roof header + thin dark rubber window-seal trim
  - Un-mirrored 1024x512 side livery (top half = left flank, bottom half = right flank) with upright #6 & unclipped SUNOCO/LOLA T70
  - Smooth carved nose headlamp troughs with slope-tilted chrome parabolic reflectors & flush clear Perspex covers
  - Refined hood #6 roundel position & closed lower rocker wedge behind front wheel arch
  - Axially flattened cast golden-bronze magnesium Halibrand 5-spoke centers with machined silver outer barrel lip

Usage:
  blender.exe --background --python tools/blender_lolat70.py -- --proof-dir <scratch_dir>
"""
import argparse
import json
import math
import os
import sys
import tempfile

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
if os.path.join(HERE, "blender") not in sys.path:
    sys.path.insert(0, os.path.join(HERE, "blender"))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import cycles_utils
import vorschau_bilder

OUT_DIR = os.path.join(REPO, "img", "autos", "lolat70")
MAX_VERTS_PER_PART = 60000

CAR_LEN = 4.28
Z_FRONT_AXLE = 1.23
Z_REAR_AXLE = -1.23
FRONT_X = 0.76
FRONT_D = 0.61
FRONT_R = FRONT_D * 0.5
FRONT_W = 0.27
REAR_X = 0.77
REAR_D = 0.65
REAR_R = REAR_D * 0.5
REAR_W = 0.35
BODEN = 0.04


def to_bl(p):
    return Vector((-float(p[0]), float(p[2]), float(p[1])))


def _load_font(size):
    for fp in (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\seguisb.ttf", r"C:\Windows\Fonts\impact.ttf"):
        if os.path.isfile(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _fbm(h, w, freqs=(4, 12, 32), seed=7):
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp, tot = 0.5, 0.0
    yy = np.arange(h, dtype=np.float32)
    xx = np.arange(w, dtype=np.float32)
    for f in freqs:
        g = rng.random((f, f), dtype=np.float32)
        fy, fx = yy * (f / h), xx * (f / w)
        yi, xi = np.floor(fy).astype(np.int32), np.floor(fx).astype(np.int32)
        ty, tx = fy - yi, fx - xi
        sy, sx = ty * ty * (3.0 - 2.0 * ty), tx * tx * (3.0 - 2.0 * tx)
        y0, y1 = yi % f, (yi + 1) % f
        x0, x1 = xi % f, (xi + 1) % f
        a = g[np.ix_(y0, x0)] + (g[np.ix_(y0, x1)] - g[np.ix_(y0, x0)]) * sx[None, :]
        b = g[np.ix_(y1, x0)] + (g[np.ix_(y1, x1)] - g[np.ix_(y1, x0)]) * sx[None, :]
        acc += (a + (b - a) * sy[:, None]) * amp
        tot += amp
        amp *= 0.5
    return acc / max(tot, 1e-6)


# ---------------- Procedural PBR Textures ----------------

def _draw_side_flank(half_img, nose_left=True):
    """Draw 1024x256 exact 4:1 aspect flank (1:1 square physical pixels on 4.28m x 1.07m!)."""
    SW, SH = half_img.size
    sdr = ImageDraw.Draw(half_img)
    # Yellow lower sill racing band + red pin + matte dark rocker (y=0..1.07m -> py=256..0)
    sdr.rectangle([0, 196, SW, 214], fill=(246, 198, 26))
    sdr.rectangle([0, 192, SW, 196], fill=(218, 34, 34))
    sdr.rectangle([0, 214, SW, SH], fill=(18, 22, 30))

    # Map app z -> px on flank (nose_left=True means z=+2.14 is at px=0, z=-2.14 at px=1024)
    def zx(z):
        t = (2.14 - z) / 4.28 if nose_left else (z + 2.14) / 4.28
        return int(round(t * SW))

    # Door panel seam lines (clear of wheel arches: front arch ends at z=+0.87, rear begins at z=-0.85)
    x_fseam = zx(0.76)
    x_rseam = zx(-0.68)
    sdr.line([(x_fseam, 46), (x_fseam, 192)], fill=(8, 22, 56), width=3)
    sdr.line([(x_rseam, 46), (x_rseam, 192)], fill=(8, 22, 56), width=3)

    # Side NACA intake duct recess just ahead of rear arch (z ~ -0.78)
    nx0, nx1 = sorted((zx(-0.69), zx(-0.85)))
    sdr.rectangle([nx0, 126, nx1, 168], fill=(10, 14, 22))
    for gy in range(131, 166, 7):
        sdr.line([(nx0 + 2, gy), (nx1 - 2, gy)], fill=(64, 72, 90), width=2)

    # Neutral racing livery: clean flanks with no brand names, logos or numbers.


def generate_textures(tex_dir):
    files, tmp_pngs = {}, {}

    # 1. Top body livery (1024x1024; planar UV u = x/2.05+0.5, v = (z+2.18)/4.36)
    W = 1024
    n = _fbm(W, W, (6, 18, 48), seed=70)
    base = np.zeros((W, W, 3), dtype=np.float32)
    base[..., 0] = 14 + 10 * n
    base[..., 1] = 44 + 16 * n
    base[..., 2] = 108 + 26 * n
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")
    dr = ImageDraw.Draw(img)
    cx = W // 2
    dr.rectangle([cx - 102, 0, cx + 102, W], fill=(244, 242, 234))
    dr.rectangle([cx - 72, 0, cx + 72, W], fill=(16, 48, 114))
    dr.rectangle([cx - 46, 0, cx + 46, W], fill=(246, 244, 236))
    dr.rectangle([cx - 114, 0, cx - 102, W], fill=(218, 34, 34))
    dr.rectangle([cx + 102, 0, cx + 114, W], fill=(218, 34, 34))
    # Sunoco yellow leading-edge nose band (front +z -> v near 1 -> small py)
    dr.rectangle([0, 0, W, 62], fill=(246, 198, 26))
    dr.rectangle([0, 62, W, 72], fill=(218, 34, 34))
    # Panel seams & hood vents
    seam = (7, 20, 52)
    dr.line([(cx - 320, 72), (cx - 320, 390)], fill=seam, width=3)
    dr.line([(cx + 320, 72), (cx + 320, 390)], fill=seam, width=3)
    dr.line([(90, 390), (W - 90, 390)], fill=seam, width=4)
    dr.line([(90, 650), (W - 90, 650)], fill=seam, width=4)
    for lx in (cx - 255, cx + 175):
        for ly in range(158, 224, 14):
            dr.rectangle([lx, ly, lx + 82, ly + 7], fill=(9, 15, 28))
    for lx in (110, W - 210):
        for ly in range(740, 845, 16):
            dr.rectangle([lx, ly, lx + 100, ly + 7], fill=(9, 15, 28))
    # Clean neutral geometric racing stripes (no brand names, logos or numbers)
    cycles_utils.save_webp(img, os.path.join(OUT_DIR, "lolat70_body.webp"), quality=88, max_size=1024)
    files["body"] = "lolat70_body.webp"

    # 2. Dual-flank 1024x512 side livery:
    #    TOP half (py=0..255, Blender v=0.5..1.0): LEFT flank (+x, nose at left)
    #    BOT half (py=256..511, Blender v=0.0..0.5): RIGHT flank (-x, nose at right)
    s_full = Image.new("RGB", (1024, 512), (15, 48, 114))
    left_im = Image.new("RGB", (1024, 256), (15, 48, 114))
    _draw_side_flank(left_im, nose_left=True)
    right_im = Image.new("RGB", (1024, 256), (15, 48, 114))
    _draw_side_flank(right_im, nose_left=False)
    s_full.paste(left_im, (0, 0))
    s_full.paste(right_im, (0, 256))
    cycles_utils.save_webp(s_full, os.path.join(OUT_DIR, "lolat70_side.webp"), quality=90, max_size=1024)
    files["side"] = "lolat70_side.webp"

    # 3. Details atlas (4x4, 1024x1024)
    A = 1024; T = A // 4
    at = Image.new("RGB", (A, A), (38, 40, 44))
    ad = ImageDraw.Draw(at)
    def tb(ix, iy): return (ix * T, iy * T, (ix + 1) * T, (iy + 1) * T)
    an = _fbm(T, T, (4, 16, 64), seed=11)
    alu = np.clip(192 + 28 * an, 0, 255).astype(np.uint8)
    at.paste(Image.fromarray(np.stack([alu, alu, np.clip(alu + 5, 0, 255)], -1)), (0, 0))       # (0,0) brushed alu
    ad.rectangle(tb(1, 0), fill=(228, 232, 238))                                               # (1,0) chrome
    ad.rectangle([T + 20, 0, T + 92, T], fill=(248, 250, 255))
    ad.rectangle([T + 148, 0, T + 214, T], fill=(176, 184, 196))
    mag = np.clip(62 + 24 * _fbm(T, T, (16, 48), seed=23), 0, 255).astype(np.uint8)
    at.paste(Image.fromarray(np.stack([mag, mag, np.clip(mag - 6, 0, 255)], -1)), (2 * T, 0))  # (2,0) cast engine
    ad.rectangle(tb(3, 0), fill=(10, 12, 16))                                                  # (3,0) wire mesh grille
    for gy in range(0, T, 14):
        for gx in range(0, T, 16):
            off = 8 if (gy // 14) % 2 else 0
            ad.ellipse([3 * T + gx + off, gy, 3 * T + gx + off + 9, gy + 9], outline=(82, 90, 102), width=2)
    lr = np.clip(22 + 12 * _fbm(T, T, (24, 64), seed=31), 0, 255).astype(np.uint8)
    at.paste(Image.fromarray(np.stack([lr, lr, np.clip(lr + 2, 0, 255)], -1)), (0, T))         # (0,1) dark cockpit/wells/trim
    cx_t, cy_t = T + T // 2, T + T // 2
    ad.rectangle(tb(1, 1), fill=(158, 166, 176))                                               # (1,1) headlamp parabolic reflector
    for r_ in range(118, 8, -10):
        c_ = int(192 + (118 - r_) * 0.52)
        ad.ellipse([cx_t - r_, cy_t - r_, cx_t + r_, cy_t + r_], fill=(min(255, c_), min(255, c_), min(255, c_ + 6)))
    ad.ellipse([cx_t - 34, cy_t - 34, cx_t + 34, cy_t + 34], fill=(255, 248, 224))
    ad.rectangle(tb(2, 1), fill=(138, 12, 16))                                                 # (2,1) taillight red lens
    cx_r, cy_r = 2 * T + T // 2, T + T // 2
    for r_ in range(112, 10, -12):
        ad.ellipse([cx_r - r_, cy_r - r_, cx_r + r_, cy_r + r_], outline=(238, 36, 30), width=4)
    ad.ellipse([cx_r - 40, cy_r - 40, cx_r + 40, cy_r + 40], fill=(255, 68, 42))
    ad.rectangle(tb(3, 1), fill=(215, 118, 12))                                                # (3,1) amber turn lens
    ad.ellipse([3 * T + 50, T + 50, 4 * T - 50, 2 * T - 50], fill=(252, 178, 38), outline=(145, 74, 8), width=6)
    ex = np.zeros((T, T, 3), dtype=np.float32); tr = np.linspace(0, 1, T)[:, None]
    ex[..., 0] = 182 + 24 * an + 18 * tr; ex[..., 1] = 172 + 20 * an - 12 * tr; ex[..., 2] = 160 + 18 * an - 26 * tr
    at.paste(Image.fromarray(np.clip(ex, 0, 255).astype(np.uint8)), (0, 2 * T))                # (0,2) heat-tinted exhaust
    ad.rectangle(tb(1, 2), fill=(204, 168, 72))                                                # (1,2) brass velocity bellmouth
    ad.rectangle(tb(2, 2), fill=(166, 26, 24))                                                 # (2,2) red wrinkle valve cover
    for rx in range(2 * T + 20, 3 * T - 20, 26):
        ad.rectangle([rx, 2 * T + 18, rx + 7, 3 * T - 18], fill=(226, 228, 232))
    ad.rectangle(tb(3, 2), fill=(18, 20, 24))                                                  # (3,2) dash gauges
    for gx, gr in ((3 * T + 64, 38), (3 * T + 132, 48), (3 * T + 202, 34)):
        ad.ellipse([gx - gr, 2 * T + 128 - gr, gx + gr, 2 * T + 128 + gr], fill=(10, 10, 12), outline=(196, 200, 208), width=4)
        ad.line([(gx, 2 * T + 128), (gx + gr * 0.55, 2 * T + 128 - gr * 0.45)], fill=(235, 58, 36), width=3)
    ad.rectangle(tb(0, 3), fill=(15, 48, 114))                                                 # (0,3) navy body trim
    ad.rectangle(tb(1, 3), fill=(108, 112, 118))                                               # (1,3) brake iron rotor
    cx_b, cy_b = T + T // 2, 3 * T + T // 2
    for r_ in (98, 86, 74, 62):
        ad.ellipse([cx_b - r_, cy_b - r_, cx_b + r_, cy_b + r_], outline=(146, 150, 156), width=3)
    ad.rectangle(tb(2, 3), fill=(26, 28, 34))                                                  # (2,3) dark anodized rear fascia
    ad.rectangle(tb(3, 3), fill=(18, 20, 24))                                                  # (3,3) matte black diffuser
    cycles_utils.save_webp(at, os.path.join(OUT_DIR, "lolat70_details.webp"), quality=88, max_size=1024)
    files["details"] = "lolat70_details.webp"

    # 4. Wheel texture: clean matte-black racing tire + machined lip + golden-bronze magnesium Halibrand center
    wh = Image.new("RGB", (1024, 1024), (24, 25, 28))
    wd = ImageDraw.Draw(wh)
    rn = _fbm(1024, 512, (8, 32, 64), seed=55)
    tr = np.clip(26 + 14 * rn, 0, 255).astype(np.uint8)
    wh.paste(Image.fromarray(np.stack([tr, tr, np.clip(tr + 2, 0, 255)], -1)), (0, 0))
    for gx in (132, 198, 266, 332):
        wd.rectangle([gx, 0, gx + 14, 1024], fill=(11, 12, 14))
    # Clean unmarked tire sidewalls (no brand lettering)
    cx_w, cy_w = 768, 512
    wd.rectangle([512, 0, 1024, 1024], fill=(144, 122, 82))
    wd.ellipse([cx_w - 250, cy_w - 250, cx_w + 250, cy_w + 250], fill=(224, 228, 234))
    wd.ellipse([cx_w - 216, cy_w - 216, cx_w + 216, cy_w + 216], fill=(166, 142, 92))
    wd.ellipse([cx_w - 196, cy_w - 196, cx_w + 196, cy_w + 196], fill=(128, 108, 70))
    wd.ellipse([cx_w - 64, cy_w - 64, cx_w + 64, cy_w + 64], fill=(232, 236, 240))
    cycles_utils.save_webp(wh, os.path.join(OUT_DIR, "lolat70_wheel.webp"), quality=90, max_size=1024)
    files["wheel"] = "lolat70_wheel.webp"

    # 5. Clear smoked Perspex glass (RGBA)
    gl = Image.new("RGBA", (256, 256), (175, 206, 228, 78))
    ImageDraw.Draw(gl).rectangle([0, 0, 255, 255], outline=(24, 30, 42, 165), width=8)
    cycles_utils.save_webp(gl, os.path.join(OUT_DIR, "lolat70_glass.webp"), quality=86, alpha=True, max_size=256)
    files["glass"] = "lolat70_glass.webp"

    for k, fn in files.items():
        tp = os.path.join(tex_dir, f"{k}.png")
        Image.open(os.path.join(OUT_DIR, fn)).save(tp)
        tmp_pngs[k] = tp
    return files, tmp_pngs


def make_mat(name, png_path, rough=0.18, metal=0.18, coat=0.92, is_glass=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree; bsdf = nt.nodes.get("Principled BSDF")
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = bpy.data.images.load(png_path, check_existing=True)
    nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough; bsdf.inputs["Metallic"].default_value = metal
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if is_glass:
        bsdf.inputs["Alpha"].default_value = 0.24; bsdf.inputs["Roughness"].default_value = 0.03
        if "Transmission Weight" in bsdf.inputs:
            bsdf.inputs["Transmission Weight"].default_value = 0.60
    return mat


def tile_uv(ix, iy, u, v):
    return ((ix + 0.03 + 0.94 * u) * 0.25, 1.0 - (iy + 0.03 + 0.94 * v) * 0.25)


# ---------------- BMesh Helpers ----------------

def _add_loft(bm, uv_layer, rings, uv_fn, cap_start=True, cap_end=True, smooth=True, close_ring=True):
    b_rings = [[bm.verts.new(to_bl(p)) for p in r] for r in rings]
    nr, ns = len(b_rings), len(b_rings[0])
    for ir in range(nr - 1):
        lim = ns if close_ring else ns - 1
        for j in range(lim):
            jn = (j + 1) % ns
            f = bm.faces.new((b_rings[ir][j], b_rings[ir][jn], b_rings[ir + 1][jn], b_rings[ir + 1][j]))
            f.smooth = smooth
            for lp, (ii, jj) in zip(f.loops, ((ir, j), (ir, jn), (ir + 1, jn), (ir + 1, j))):
                lp[uv_layer].uv = uv_fn(ii, jj, nr, ns)
    if cap_start and close_ring and ns >= 3:
        vc = bm.verts.new(sum((v.co for v in b_rings[0]), Vector()) / ns)
        for j in range(ns):
            jn = (j + 1) % ns
            f = bm.faces.new((vc, b_rings[0][jn], b_rings[0][j])); f.smooth = smooth
            for lp in f.loops: lp[uv_layer].uv = uv_fn(0, j, nr, ns)
    if cap_end and close_ring and ns >= 3:
        vc = bm.verts.new(sum((v.co for v in b_rings[-1]), Vector()) / ns)
        for j in range(ns):
            jn = (j + 1) % ns
            f = bm.faces.new((vc, b_rings[-1][j], b_rings[-1][jn])); f.smooth = smooth
            for lp in f.loops: lp[uv_layer].uv = uv_fn(nr - 1, j, nr, ns)


def _add_tube(bm, uv_layer, pts, radii, n_seg=24, uv_fn=None, cap_start=True, cap_end=True):
    if isinstance(radii, (int, float)): radii = [float(radii)] * len(pts)
    uv_fn = uv_fn or (lambda ir, j, nr, ns: tile_uv(0, 0, j / ns, ir / max(1, nr - 1)))
    rings = []
    for i, p in enumerate(pts):
        p = np.asarray(p, dtype=np.float64)
        t = (np.asarray(pts[1]) - p) if i == 0 else ((p - np.asarray(pts[-2])) if i == len(pts) - 1 else (np.asarray(pts[i + 1]) - np.asarray(pts[i - 1])))
        t /= max(1e-8, np.linalg.norm(t))
        ref = np.array([0.0, 1.0, 0.0]) if abs(t[1]) < 0.85 else np.array([1.0, 0.0, 0.0])
        u = np.cross(t, ref); u /= max(1e-8, np.linalg.norm(u)); v = np.cross(t, u)
        r = radii[i]
        rings.append([tuple(p + (u * math.cos(2 * math.pi * k / n_seg) + v * math.sin(2 * math.pi * k / n_seg)) * r) for k in range(n_seg)])
    _add_loft(bm, uv_layer, rings, uv_fn, cap_start=cap_start, cap_end=cap_end, smooth=True)


def _add_box(bm, uv_layer, center, size, uv_tile=(0, 0)):
    cx, cy, cz = center; hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    corners = [
        (cx - hx, cy - hy, cz - hz), (cx + hx, cy - hy, cz - hz), (cx + hx, cy + hy, cz - hz), (cx - hx, cy + hy, cz - hz),
        (cx - hx, cy - hy, cz + hz), (cx + hx, cy - hy, cz + hz), (cx + hx, cy + hy, cz + hz), (cx - hx, cy + hy, cz + hz),
    ]
    vs = [bm.verts.new(to_bl(p)) for p in corners]
    uvs = [tile_uv(uv_tile[0], uv_tile[1], u, v) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))]
    for idxs in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)):
        f = bm.faces.new([vs[i] for i in idxs]); f.smooth = False
        for lp, uvc in zip(f.loops, uvs): lp[uv_layer].uv = uvc


def _finish_obj(bm, name, mat, role, grp="auto", tex_fn="", extra=None, smooth=True, sharp_deg=54):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    obj = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    if sharp_deg is not None and sharp_deg < 179:
        mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT"); mod.split_angle = math.radians(sharp_deg)
    obj["os_name"] = name; obj["os_rolle"] = role; obj["os_gruppe"] = grp; obj["os_tex"] = tex_fn; obj["os_extra"] = json.dumps(extra or {})
    return obj


# ---------------- Lola T70 MkIII Silhouette Curves ----------------

def _interp(pts, z):
    if z <= pts[0][0]: return pts[0][1]
    if z >= pts[-1][0]: return pts[-1][1]
    for i in range(len(pts) - 1):
        z0, y0 = pts[i]; z1, y1 = pts[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / max(1e-6, z1 - z0)
            s = t * t * (3.0 - 2.0 * t)
            return y0 + (y1 - y0) * s
    return pts[-1][1]


CURVE_HALF_W = [
    (-2.14, 0.80), (-2.04, 0.90), (-1.86, 0.93), (-1.56, 0.95),
    (-1.23, 0.96), (-0.88, 0.94), (-0.58, 0.89), (-0.25, 0.89),
    (0.20, 0.90),  (0.65, 0.90),  (0.95, 0.92),  (1.23, 0.93),
    (1.52, 0.90),  (1.78, 0.84),  (1.98, 0.77),  (2.14, 0.65),
]
CURVE_CENTER_DECK = [
    (-2.14, 0.76), (-1.92, 0.75), (-1.58, 0.76), (-1.20, 0.74),
    (-0.78, 0.74), (-0.42, 0.70), (0.0, 0.66),   (0.45, 0.68),
    (0.76, 0.68),  (1.18, 0.60),  (1.52, 0.52),  (1.82, 0.42),
    (2.04, 0.34),  (2.14, 0.27),
]
CURVE_FENDER_H = [
    (-2.14, 0.78), (-1.92, 0.82), (-1.58, 0.88), (-1.23, 0.90),
    (-0.88, 0.83), (-0.58, 0.71), (-0.22, 0.68), (0.28, 0.68),
    (0.68, 0.71),  (0.96, 0.77),  (1.23, 0.80),  (1.52, 0.72),
    (1.80, 0.56),  (2.02, 0.39),  (2.14, 0.28),
]
CURVE_ROOF_H = [
    (-0.56, 0.90), (-0.30, 1.01), (0.04, 1.05), (0.34, 0.99), (0.62, 0.73),
]
CURVE_SILL_Y = [
    (-2.14, 0.25), (-1.86, 0.18), (-1.58, 0.12), (-0.82, 0.115),
    (0.80, 0.115), (1.58, 0.12),  (1.90, 0.15),  (2.14, 0.17),
]


def _arch_cut(z, axle_z, arch_r, base_y):
    dz = abs(z - axle_z)
    if dz < arch_r:
        h = math.sqrt(max(0.0, arch_r * arch_r - dz * dz))
        return max(base_y, (0.305 if axle_z > 0 else 0.325) + h * 0.99)
    return base_y


def _lower_body_ring(z, n_half=32):
    hw = _interp(CURVE_HALF_W, z)
    yc = _interp(CURVE_CENTER_DECK, z)
    yf = _interp(CURVE_FENDER_H, z)
    ys_base = _interp(CURVE_SILL_Y, z)
    ys_f = _arch_cut(z, Z_FRONT_AXLE, FRONT_R + 0.048, ys_base)
    ys_r = _arch_cut(z, Z_REAR_AXLE, REAR_R + 0.052, ys_base)
    y_edge = max(ys_f, ys_r)
    is_arch = (y_edge > ys_base + 0.02)
    f_flare = 0.045 * max(0.0, 1.0 - abs(z - Z_FRONT_AXLE) / 0.52) ** 1.5
    r_flare = 0.058 * max(0.0, 1.0 - abs(z - Z_REAR_AXLE) / 0.60) ** 1.5
    hw_eff = hw + f_flare + r_flare

    in_cockpit = (-0.54 < z < 0.56)
    in_engine = (-1.64 < z < -0.68)

    pts = []
    for i in range(n_half + 1):
        u = 1.0 - 2.0 * i / n_half
        ax = abs(u)
        x = u * hw_eff
        if in_cockpit and ax < 0.62:
            t_in = max(0.0, min(1.0, (0.62 - ax) / 0.14))
            y = yf * (1.0 - t_in) + 0.28 * t_in
        elif in_engine and ax < 0.42:
            t_in = max(0.0, min(1.0, (0.42 - ax) / 0.10))
            y = yc * (1.0 - t_in) + 0.46 * t_in
        else:
            f_bump = math.sin(min(1.0, max(0.0, (ax - 0.28) / 0.58)) * math.pi)
            if z > 0.72:
                y = yc + (yf - yc) * (f_bump ** 1.15)
            elif z < -0.72:
                butt = math.exp(-(((ax - 0.72) / 0.24) ** 2))
                y = yc + (yf - yc) * (0.98 * butt)
            else:
                y = yc * (1.0 - ax * ax) + yf * (ax * ax)
            if ax > 0.88:
                t_o = (ax - 0.88) / 0.12
                y -= (0.09 if z > 1.5 else 0.13) * t_o * t_o
            # Smooth recessed nose headlamp trough (0.47 < |x| < 0.73, 1.70 < z < 2.04)
            if 1.66 < z < 2.06 and 0.46 < abs(x) < 0.75:
                tz = math.sin(math.pi * (z - 1.66) / 0.40) ** 0.8
                tx = math.sin(math.pi * (abs(x) - 0.46) / 0.29) ** 0.8
                y -= 0.068 * tz * tx
        pts.append((x, max(y, y_edge + 0.025) if ax > 0.75 else y, z))

    pts.append((-hw_eff * 1.005, 0.54 * pts[-1][1] + 0.46 * y_edge, z))
    pts.append((-hw_eff * 0.96, y_edge, z))
    # Keep inner rocker tucked neatly so zero wedge gap shows behind the front wheel arch
    inner_x = 0.54 if is_arch else hw_eff * 0.90
    pts.append((-inner_x, ys_base, z))
    pts.append((inner_x, ys_base, z))
    pts.append((hw_eff * 0.96, y_edge, z))
    pts.append((hw_eff * 1.005, 0.54 * pts[0][1] + 0.46 * y_edge, z))
    return pts


def build_lolat70(mats, tex_files):
    objs = []
    zs = sorted(set(
        list(np.linspace(-2.14, 2.14, 65)) +
        [-1.58, -1.48, -1.38, -1.23, -1.08, -0.98, -0.88, -0.54, 0.56,
         0.88, 0.98, 1.08, 1.23, 1.38, 1.48, 1.58, 1.72, 1.80, 1.88, 1.96, 2.02]
    ))
    n_half = 32
    rings = [_lower_body_ring(z, n_half=n_half) for z in zs]

    def top_uv(x, z):
        return (float(np.clip(x / 2.05 + 0.5, 0.01, 0.99)), float(np.clip((z + 2.18) / 4.36, 0.01, 0.99)))

    def side_uv(z, y, is_left):
        # Left flank (+x): top half (v in 0.51..0.99), u=(2.14-z)/4.28 (nose on left)
        # Right flank (-x): bot half (v in 0.01..0.49), u=(z+2.14)/4.28 (nose on right)
        if is_left:
            u = float(np.clip((2.14 - z) / 4.28, 0.005, 0.995))
            v = float(np.clip(0.5 + 0.5 * (y / 1.07), 0.505, 0.995))
        else:
            u = float(np.clip((z + 2.14) / 4.28, 0.005, 0.995))
            v = float(np.clip(0.5 * (y / 1.07), 0.005, 0.495))
        return (u, v)

    bm_top = bmesh.new(); uv_top = bm_top.loops.layers.uv.new("UVMap")
    bm_side = bmesh.new(); uv_side = bm_side.loops.layers.uv.new("UVMap")
    nr, ns = len(rings), len(rings[0])
    vt = [[bm_top.verts.new(to_bl(p)) for p in r] for r in rings]
    vs = [[bm_side.verts.new(to_bl(p)) for p in r] for r in rings]
    side_js = {n_half, n_half + 1, ns - 2, ns - 1}
    for ir in range(nr - 1):
        for j in range(ns):
            jn = (j + 1) % ns
            p0, p1, p2, p3 = rings[ir][j], rings[ir][jn], rings[ir + 1][jn], rings[ir + 1][j]
            x_avg = 0.25 * (p0[0] + p1[0] + p2[0] + p3[0])
            if j in side_js and -1.85 < 0.5 * (p0[2] + p2[2]) < 1.85:
                is_left = x_avg >= 0.0
                f = bm_side.faces.new((vs[ir][j], vs[ir][jn], vs[ir + 1][jn], vs[ir + 1][j])); f.smooth = True
                for lp, p in zip(f.loops, (p0, p1, p2, p3)): lp[uv_side].uv = side_uv(p[2], p[1], is_left)
            else:
                f = bm_top.faces.new((vt[ir][j], vt[ir][jn], vt[ir + 1][jn], vt[ir + 1][j])); f.smooth = True
                for lp, p in zip(f.loops, (p0, p1, p2, p3)): lp[uv_top].uv = top_uv(p[0], p[2])

    c_nose = tuple(np.mean(rings[-1], axis=0))
    vc_n = bm_top.verts.new(to_bl(c_nose))
    for j in range(ns):
        jn = (j + 1) % ns
        f = bm_top.faces.new((vc_n, vt[-1][j], vt[-1][jn])); f.smooth = True
        for lp in f.loops: lp[uv_top].uv = top_uv(c_nose[0], c_nose[2])

    # Integrated sculpted rear ducktail / Gurney spoiler lip
    sp_xs = np.linspace(-0.90, 0.90, 28)
    sp_rings = [[(x, 0.77 - 0.03 * (x / 0.90) ** 2, -1.96), (x, 0.855 - 0.03 * (x / 0.90) ** 2, -2.14), (x, 0.815 - 0.03 * (x / 0.90) ** 2, -2.165), (x, 0.74 - 0.03 * (x / 0.90) ** 2, -2.06)] for x in sp_xs]
    _add_loft(bm_top, uv_top, sp_rings, lambda ir, j, nr_, ns_: top_uv(sp_xs[ir], -2.10), cap_start=True, cap_end=True)

    # Smooth sculpted ROOF CAP seamlessly curving into rear header
    roof_zs = [-0.46, -0.26, -0.02, 0.18, 0.34]
    rf_rings = [[(u * 0.44, _interp(CURVE_ROOF_H, rz) - 0.042 * (u * u), rz) for u in np.linspace(1, -1, 14)] for rz in roof_zs]
    _add_loft(bm_top, uv_top, [[p for p in r] + [(p[0], p[1] - 0.032, p[2]) for p in reversed(r)] for r in rf_rings], lambda ir, j, nr_, ns_: top_uv(0.0, roof_zs[ir]), cap_start=True, cap_end=True)

    for sx in (1.0, -1.0):
        # Flush A-pillar terminating cleanly inside the roof header (y=0.955, z=0.33 -> zero protrusion above roof!)
        _add_tube(bm_top, uv_top, [(sx * 0.56, 0.68, 0.66), (sx * 0.50, 0.84, 0.49), (sx * 0.425, 0.95, 0.33)], [0.026, 0.023, 0.021], 12, lambda ir, j, nr_, ns_: top_uv(sx * 0.46, 0.48))

        # Continuous lofted sheet-metal FLYING BUTTRESS fin flowing seamlessly from roof rear down into rear haunch!
        b_zs = [-0.36, -0.56, -0.82, -1.10, -1.38, -1.62]
        b_rings = []
        for bz in b_zs:
            t = (-0.36 - bz) / 1.26  # 0 at roof .. 1 merged into rear haunch
            x_in = sx * (0.37 + 0.05 * t)
            x_out = sx * (0.44 + 0.24 * (t ** 0.9))
            y_top = 0.96 - 0.20 * (t ** 1.15)
            y_bot = 0.72 - 0.04 * t
            if sx > 0:
                b_rings.append([(x_in, y_bot, bz), (x_out, y_bot, bz), (x_out - sx * 0.03 * (1 - t), y_top, bz), (x_in, y_top, bz)])
            else:
                b_rings.append([(x_out, y_bot, bz), (x_in, y_bot, bz), (x_in, y_top, bz), (x_out - sx * 0.03 * (1 - t), y_top, bz)])
        _add_loft(bm_top, uv_top, b_rings, lambda ir, j, nr_, ns_: top_uv(sx * 0.48, b_zs[ir]), cap_start=True, cap_end=True)

        # Smooth sculpted fender arch lip moldings (32-seg arcs)
        for az, ar, fx in ((Z_FRONT_AXLE, FRONT_R + 0.048, 0.92), (Z_REAR_AXLE, REAR_R + 0.052, 0.97)):
            ya = FRONT_R if az > 0 else REAR_R
            arch_pts = [(sx * fx, ya + math.sin(math.pi * k / 28) * ar, az + math.cos(math.pi * k / 28) * ar) for k in range(29)]
            _add_tube(bm_top, uv_top, arch_pts, 0.025, 10, lambda ir, j, nr_, ns_: top_uv(sx * fx, az))

    for bm in (bm_top, bm_side):
        unused = [v for v in bm.verts if len(v.link_faces) == 0]
        if unused: bmesh.ops.delete(bm, geom=unused, context="VERTS")
    objs.append(_finish_obj(bm_top, "Karosserie", mats["body"], "karosserie", tex_fn=tex_files["body"], sharp_deg=54))
    objs.append(_finish_obj(bm_side, "Seiten_Livery", mats["side"], "karosserie", tex_fn=tex_files["side"], sharp_deg=54))

    # 2. Mechanical, Interior, Rubber Window Trim, Kamm-tail, Flush Headlamps & V8 Details
    bm_det = bmesh.new(); uv_det = bm_det.loops.layers.uv.new("UVMap")

    # Rubber window-seal trim around windshield perimeter & side glass frames
    ws_bot = [(u * 0.56, 0.695 - 0.09 * u * u, 0.68 - 0.14 * u * u) for u in np.linspace(1.0, -1.0, 12)]
    ws_top = [(u * 0.43, 0.96 - 0.04 * u * u, 0.34 - 0.03 * u * u) for u in np.linspace(1.0, -1.0, 10)]
    _add_tube(bm_det, uv_det, ws_bot, 0.012, 8, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))
    _add_tube(bm_det, uv_det, ws_top, 0.012, 8, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))
    for sx in (1.0, -1.0):
        _add_tube(bm_det, uv_det, [(sx * 0.555, 0.685, -0.34), (sx * 0.555, 0.685, 0.45)], 0.012, 8, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))
        _add_tube(bm_det, uv_det, [(sx * 0.43, 0.96, -0.34), (sx * 0.43, 0.96, 0.32)], 0.012, 8, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))

    # Dark anodized Kamm-tail rear bulkhead + wire-mesh engine grille + diffuser strakes
    _add_box(bm_det, uv_det, (0.0, 0.50, -2.11), (1.68, 0.52, 0.08), uv_tile=(2, 3))
    _add_box(bm_det, uv_det, (0.0, 0.52, -2.155), (0.86, 0.24, 0.03), uv_tile=(3, 0))
    _add_box(bm_det, uv_det, (0.0, 0.21, -2.07), (1.36, 0.04, 0.22), uv_tile=(3, 3))
    for sx_d in (-0.48, -0.16, 0.16, 0.48):
        _add_box(bm_det, uv_det, (sx_d, 0.26, -2.10), (0.028, 0.14, 0.20), uv_tile=(3, 3))

    # Front nose radiator mouth recess + splitter lip + honeycomb mesh
    _add_box(bm_det, uv_det, (0.0, 0.20, 2.09), (0.88, 0.13, 0.08), uv_tile=(3, 0))
    _add_box(bm_det, uv_det, (0.0, 0.135, 2.135), (1.20, 0.030, 0.14), uv_tile=(3, 3))

    # Recessed dark inner wheel well liners + subtle filler plate behind front wheel well rocker
    for sx in (1.0, -1.0):
        for az, ar, aw in ((Z_FRONT_AXLE, FRONT_R + 0.044, FRONT_W + 0.14), (Z_REAR_AXLE, REAR_R + 0.048, REAR_W + 0.16)):
            ya = FRONT_R if az > 0 else REAR_R
            wx = sx * (0.76 - aw * 0.56)
            ro = [(sx * (0.76 + aw * 0.36), ya + math.sin(math.pi * k / 28) * ar, az + math.cos(math.pi * k / 28) * ar) for k in range(29)]
            ri = [(wx, ya + math.sin(math.pi * k / 28) * ar, az + math.cos(math.pi * k / 28) * ar) for k in range(29)]
            _add_loft(bm_det, uv_det, [ro, ri], lambda ir, j, nr_, ns_: tile_uv(0, 1, j / ns_, ir), cap_start=False, cap_end=False, close_ring=False)
            cb = bm_det.verts.new(to_bl((wx, ya, az)))
            rb = [bm_det.verts.new(to_bl(p)) for p in ri]
            for k in range(len(rb) - 1):
                f = bm_det.faces.new((cb, rb[k], rb[k + 1]) if sx > 0 else (cb, rb[k + 1], rb[k]))
                f.smooth = False
                for lp in f.loops: lp[uv_det].uv = tile_uv(0, 1, 0.5, 0.5)
        # Close tiny dark rocker vertical cap right behind front wheel opening
        _add_box(bm_det, uv_det, (sx * 0.72, 0.24, 0.85), (0.34, 0.24, 0.05), uv_tile=(0, 1))

    # Static brake iron rotors & tucked red calipers inside arches
    for sx in (1.0, -1.0):
        for az, wr, wx in ((Z_FRONT_AXLE, FRONT_R, FRONT_X), (Z_REAR_AXLE, REAR_R, REAR_X)):
            dx = sx * (wx - 0.095)
            _add_tube(bm_det, uv_det, [(dx - sx * 0.02, wr, az), (dx + sx * 0.02, wr, az)], wr * 0.50, 24, lambda ir, j, nr_, ns_: tile_uv(1, 3, j / ns_, 0.5))
            _add_box(bm_det, uv_det, (dx + sx * 0.01, wr + 0.02, az - wr * 0.36), (0.06, 0.11, 0.09), uv_tile=(2, 2))

    # Slope-aligned recessed nose headlamp bowls seated inside carved fender troughs (ZERO poking rims!)
    for sx in (1.0, -1.0):
        _add_tube(bm_det, uv_det, [(sx * 0.605, 0.44, 1.70), (sx * 0.605, 0.39, 1.81)], [0.072, 0.066], 24, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))
        _add_tube(bm_det, uv_det, [(sx * 0.605, 0.435, 1.72), (sx * 0.605, 0.398, 1.805)], [0.058, 0.054], 24, lambda ir, j, nr_, ns_: tile_uv(1, 1, 0.5 + 0.4 * math.cos(2 * math.pi * j / ns_), 0.5 + 0.4 * math.sin(2 * math.pi * j / ns_)))
        # Lower amber turn/fog lamp
        _add_tube(bm_det, uv_det, [(sx * 0.56, 0.245, 2.04), (sx * 0.56, 0.245, 2.11)], 0.040, 20, lambda ir, j, nr_, ns_: tile_uv(3, 1, 0.5, 0.5))

    # Twin chrome-bezel round red/amber rear taillight pods recessed into dark Kamm-tail
    for sx in (1.0, -1.0):
        for off, ty_tile in ((0.64, (2, 1)), (0.47, (3, 1))):
            _add_tube(bm_det, uv_det, [(sx * off, 0.55, -2.11), (sx * off, 0.55, -2.175)], 0.068, 24, lambda ir, j, nr_, ns_: tile_uv(1, 0, j / ns_, ir))
            _add_tube(bm_det, uv_det, [(sx * off, 0.55, -2.13), (sx * off, 0.55, -2.182)], 0.056, 24, lambda ir, j, nr_, ns_, tt=ty_tile: tile_uv(tt[0], tt[1], 0.5, 0.5))

    # Exposed Chevy 5.0L V8 inside recessed open rear engine bay
    _add_box(bm_det, uv_det, (0.0, 0.44, -1.16), (0.74, 0.16, 0.88), uv_tile=(2, 0))
    for sx in (1.0, -1.0):
        _add_box(bm_det, uv_det, (sx * 0.22, 0.57, -1.18), (0.14, 0.12, 0.62), uv_tile=(2, 2))
        for ic in range(4):
            cz_s = -1.40 + ic * 0.145
            _add_tube(bm_det, uv_det, [(sx * 0.10, 0.59, cz_s), (sx * 0.13, 0.77, cz_s)], [0.025, 0.042], 16, lambda ir, j, nr_, ns_: tile_uv(0 if ir == 0 else 1, 2 if ir == 1 else 0, j / ns_, ir))
    for sx in (1.0, -1.0):
        _add_tube(bm_det, uv_det, [(sx * 0.19, 0.34, -1.62), (sx * 0.23, 0.36, -1.94), (sx * 0.26, 0.39, -2.23)], [0.042, 0.058, 0.078], 24, lambda ir, j, nr_, ns_: tile_uv(0, 2, j / ns_, ir / max(1, nr_ - 1)), cap_end=False)
        _add_tube(bm_det, uv_det, [(sx * 0.255, 0.385, -2.17), (sx * 0.26, 0.388, -2.18)], 0.062, 20, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))

    # Monza aluminum fuel caps, bullet mirrors & wiper
    for sx in (1.0, -1.0):
        _add_tube(bm_det, uv_det, [(sx * 0.74, 0.71, 0.88), (sx * 0.74, 0.745, 0.88)], 0.042, 20, lambda ir, j, nr_, ns_: tile_uv(1, 0, j / ns_, ir))
        _add_tube(bm_det, uv_det, [(sx * 0.78, 0.65, 0.50), (sx * 0.89, 0.73, 0.47)], [0.015, 0.012], 12, lambda ir, j, nr_, ns_: tile_uv(1, 0, 0.5, 0.5))
        _add_tube(bm_det, uv_det, [(sx * 0.90, 0.73, 0.56), (sx * 0.90, 0.73, 0.49), (sx * 0.90, 0.73, 0.40)], [0.014, 0.046, 0.042], 20, lambda ir, j, nr_, ns_: tile_uv(0, 3, j / ns_, ir))
    _add_tube(bm_det, uv_det, [(0.0, 0.71, 0.66), (0.26, 0.88, 0.34)], 0.010, 8, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5))

    # Cockpit interior visible clearly through hollow glass greenhouse
    _add_box(bm_det, uv_det, (0.0, 0.28, -0.02), (1.12, 0.10, 1.08), uv_tile=(0, 1))
    _add_box(bm_det, uv_det, (0.0, 0.62, 0.38), (1.06, 0.16, 0.22), uv_tile=(0, 1))
    _add_box(bm_det, uv_det, (-0.26, 0.65, 0.26), (0.36, 0.13, 0.04), uv_tile=(3, 2))
    for sx in (1.0, -1.0):
        _add_box(bm_det, uv_det, (sx * 0.26, 0.44, -0.32), (0.38, 0.40, 0.10), uv_tile=(0, 1))
        _add_box(bm_det, uv_det, (sx * 0.26, 0.34, -0.08), (0.36, 0.10, 0.40), uv_tile=(0, 1))
    _add_tube(bm_det, uv_det, [(-0.44, 0.36, -0.44), (-0.38, 0.86, -0.40), (0.0, 0.94, -0.38), (0.38, 0.86, -0.40), (0.44, 0.36, -0.44)], 0.024, 16, lambda ir, j, nr_, ns_: tile_uv(0, 0, j / ns_, ir))
    sw_c = (-0.26, 0.63, 0.16)
    _add_tube(bm_det, uv_det, [(-0.26, 0.61, 0.32), sw_c], 0.018, 12, lambda ir, j, nr_, ns_: tile_uv(0, 0, 0.5, 0.5))
    _add_tube(bm_det, uv_det, [(sw_c[0] + 0.14 * math.cos(2 * math.pi * k / 24), sw_c[1] + 0.14 * math.sin(2 * math.pi * k / 24), sw_c[2]) for k in range(25)], 0.015, 10, lambda ir, j, nr_, ns_: tile_uv(0, 1, 0.5, 0.5), cap_start=False, cap_end=False)

    objs.append(_finish_obj(bm_det, "Details_Technik", mats["details"], "anbau", tex_fn=tex_files["details"], sharp_deg=44))

    # 3. Transparent Smoked Perspex Windshield, Side Windows, Flush Headlamp Covers & Rear Engine Cover
    bm_gl = bmesh.new(); uv_gl = bm_gl.loops.layers.uv.new("UVMap")
    ws_rows = []
    for t in np.linspace(0.0, 1.0, 6):
        gz = 0.68 - 0.34 * t
        gy_c = 0.695 + 0.27 * (t ** 0.85)
        hw_w = 0.56 - 0.13 * t
        ws_rows.append([(u * hw_w, gy_c - 0.08 * u * u, gz - 0.14 * (u * u)) for u in np.linspace(1.0, -1.0, 16)])
    _add_loft(bm_gl, uv_gl, ws_rows, lambda ir, j, nr_, ns_: (j / max(1, ns_ - 1), ir / max(1, nr_ - 1)), cap_start=False, cap_end=False, close_ring=False)
    for sx in (1.0, -1.0):
        sd_rows = [
            [(sx * 0.555, 0.685, -0.34), (sx * 0.555, 0.685, 0.44)],
            [(sx * 0.43, 0.96, -0.34), (sx * 0.43, 0.95, 0.32)],
        ]
        _add_loft(bm_gl, uv_gl, sd_rows, lambda ir, j, nr_, ns_: (j, ir), cap_start=False, cap_end=False, close_ring=False)
        # Flush curved clear headlamp fairing covers sitting right over the carved nose troughs!
        cov = []
        for zz in (1.66, 1.76, 1.86, 1.95):
            yh = _interp(CURVE_FENDER_H, zz) - 0.032
            cov.append([(sx * 0.49, yh - 0.012, zz), (sx * 0.605, yh + 0.008, zz), (sx * 0.71, yh - 0.012, zz)])
        _add_loft(bm_gl, uv_gl, cov, lambda ir, j, nr_, ns_: (j * 0.5, ir / 3.0), cap_start=False, cap_end=False, close_ring=False)
    rw = [[(-0.34, 0.76, -1.58), (0.0, 0.80, -1.58), (0.34, 0.76, -1.58)], [(-0.36, 0.88, -0.78), (0.0, 0.92, -0.78), (0.36, 0.88, -0.78)]]
    _add_loft(bm_gl, uv_gl, rw, lambda ir, j, nr_, ns_: (j * 0.5, ir), cap_start=False, cap_end=False, close_ring=False)
    objs.append(_finish_obj(bm_gl, "Verglasung", mats["glass"], "glas", tex_fn=tex_files["glass"], sharp_deg=55))

    # 4. 32-Seg Dunlop Racing Tires & Cast Flattened-Spoke Halibrand Magnesium Deep-Dish Alloys!
    for wname, achse, ctr, diam, wid, export_rad in (
        ("Rad_VL", "vorn", (FRONT_X, FRONT_R, Z_FRONT_AXLE), FRONT_D, FRONT_W, True),
        ("Rad_VR", "vorn", (-FRONT_X, FRONT_R, Z_FRONT_AXLE), FRONT_D, FRONT_W, False),
        ("Rad_HL", "hinten", (REAR_X, REAR_R, Z_REAR_AXLE), REAR_D, REAR_W, True),
        ("Rad_HR", "hinten", (-REAR_X, REAR_R, Z_REAR_AXLE), REAR_D, REAR_W, False),
    ):
        cx, cy, cz = ctr; rad = diam * 0.5; n_seg = 32; sx_out = 1.0 if cx > 0 else -1.0
        bm_w = bmesh.new(); uv_w = bm_w.loops.layers.uv.new("UVMap")
        prof = [(-wid * 0.46, rad * 0.58), (-wid * 0.50, rad * 0.74), (-wid * 0.47, rad * 0.91), (-wid * 0.36, rad * 0.99), (0.0, rad * 1.00), (wid * 0.36, rad * 0.99), (wid * 0.47, rad * 0.91), (wid * 0.50, rad * 0.74), (wid * 0.46, rad * 0.58)]
        vs = [[bm_w.verts.new(to_bl((cx + px, cy + pr * math.cos(2 * math.pi * k / n_seg), cz + pr * math.sin(2 * math.pi * k / n_seg)))) for (px, pr) in prof] for k in range(n_seg)]
        np_ = len(prof)
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            for j in range(np_ - 1):
                f = bm_w.faces.new((vs[k][j], vs[kn][j], vs[kn][j + 1], vs[k][j + 1])); f.smooth = True
                for lp, uvc in zip(f.loops, ((0.46 * j / (np_ - 1), 1 - k / n_seg), (0.46 * j / (np_ - 1), 1 - (k + 1) / n_seg), (0.46 * (j + 1) / (np_ - 1), 1 - (k + 1) / n_seg), (0.46 * (j + 1) / (np_ - 1), 1 - k / n_seg))):
                    lp[uv_w].uv = uvc
        # Machined deep-dish outer barrel lip
        rim_r = rad * 0.60; dish_x = cx + sx_out * wid * 0.14; lip_x = cx + sx_out * wid * 0.44
        b_prof = [(cx - sx_out * wid * 0.36, rim_r * 0.88), (dish_x, rim_r * 0.90), (lip_x, rim_r * 1.01), (lip_x + sx_out * 0.014, rim_r * 0.95)]
        b_rings = [[(px, cy + pr * math.cos(2 * math.pi * k / n_seg), cz + pr * math.sin(2 * math.pi * k / n_seg)) for (px, pr) in b_prof] for k in range(n_seg)]
        _add_loft(bm_w, uv_w, b_rings, lambda ir, j, nr_, ns_: (0.75 + 0.23 * math.cos(2 * math.pi * ir / n_seg), 0.50 + 0.23 * math.sin(2 * math.pi * ir / n_seg)), cap_start=False, cap_end=False, close_ring=False)

        # Central cast magnesium dish disc (flattened profile)
        _add_tube(bm_w, uv_w, [(dish_x - sx_out * 0.03, cy, cz), (dish_x + sx_out * 0.045, cy, cz)], rim_r * 0.36, 24, lambda ir, j, nr_, ns_: (0.75 + 0.12 * math.cos(2 * math.pi * j / ns_), 0.50 + 0.12 * math.sin(2 * math.pi * j / ns_)))
        # 5 axially-flattened cast Halibrand spokes (broad tangential width, slim axial thickness!)
        for sp in range(5):
            ang = 2.0 * math.pi * sp / 5.0
            ca, sa = math.cos(ang), math.sin(ang)
            ta, tb = -sa, ca  # tangential direction
            def spoke_ring(rf, wt, xa, xb):
                return [
                    (xa, cy + ca * rf - ta * wt, cz + sa * rf - tb * wt),
                    (xa, cy + ca * rf + ta * wt, cz + sa * rf + tb * wt),
                    (xb, cy + ca * rf + ta * wt * 0.85, cz + sa * rf + tb * wt * 0.85),
                    (xb, cy + ca * rf - ta * wt * 0.85, cz + sa * rf - tb * wt * 0.85),
                ]
            sr = [
                spoke_ring(rim_r * 0.24, rim_r * 0.17, dish_x - sx_out * 0.015, dish_x + sx_out * 0.048),
                spoke_ring(rim_r * 0.56, rim_r * 0.21, dish_x - sx_out * 0.018, dish_x + sx_out * 0.040),
                spoke_ring(rim_r * 0.90, rim_r * 0.27, dish_x - sx_out * 0.025, dish_x + sx_out * 0.026),
            ]
            _add_loft(bm_w, uv_w, sr, lambda ir, j, nr_, ns_: (0.75 + 0.12, 0.50), cap_start=True, cap_end=True)

        # Chrome 3-ear center knock-off spinner
        sp_x = dish_x + sx_out * 0.072
        _add_tube(bm_w, uv_w, [(dish_x + sx_out * 0.04, cy, cz), (sp_x + sx_out * 0.028, cy, cz)], [rim_r * 0.145, rim_r * 0.082], 16, lambda ir, j, nr_, ns_: (0.75, 0.50))
        for ear in range(3):
            ea = 2.0 * math.pi * ear / 3.0 + 0.3
            _add_tube(bm_w, uv_w, [(sp_x, cy, cz), (sp_x + sx_out * 0.012, cy + math.cos(ea) * rim_r * 0.25, cz + math.sin(ea) * rim_r * 0.25)], [rim_r * 0.046, rim_r * 0.026], 8, lambda ir, j, nr_, ns_: (0.75, 0.50))
        extra = {"achse": achse, "unit_ctr": list(ctr), "unit_diam": diam, "unit_wid": wid} if export_rad else {"skip_export": True}
        objs.append(_finish_obj(bm_w, wname, mats["wheel"], "rad", grp="rad" if export_rad else "skip", tex_fn=tex_files["wheel"], extra=extra, sharp_deg=44))
    return objs


def export_omegasim(objs):
    os.makedirs(OUT_DIR, exist_ok=True)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    ecken_all, idx_all, teile = [], [], []
    e0 = i0 = 0
    for obj in objs:
        extra = json.loads(obj.get("os_extra", "{}"))
        if extra.get("skip_export"): continue
        is_rad = obj.get("os_gruppe") == "rad"
        uc, ud, uw = extra.get("unit_ctr"), extra.get("unit_diam"), extra.get("unit_wid")
        oe = obj.evaluated_get(depsgraph); me = oe.to_mesh(); me.calc_loop_triangles()
        uv_layer = me.uv_layers.active.data if me.uv_layers.active else None
        vert_map, verts, tris = {}, [], []
        for tri in me.loop_triangles:
            fi = []
            for li in tri.loops:
                lp = me.loops[li]; v = me.vertices[lp.vertex_index]
                cn = lp.normal if hasattr(lp, "normal") else v.normal
                ax, ay, az = -v.co.x, v.co.z, v.co.y
                nx, ny, nz = -cn.x, cn.z, cn.y
                if is_rad:
                    ax, ay, az = (ax - uc[0]) / uw, (ay - uc[1]) / ud, (az - uc[2]) / ud
                    nl = math.sqrt(nx * nx * uw * uw + ny * ny * ud * ud + nz * nz * ud * ud) + 1e-9
                    nx, ny, nz = nx * uw / nl, ny * ud / nl, nz * ud / nl
                u, vv = (uv_layer[li].uv[0], 1.0 - uv_layer[li].uv[1]) if uv_layer else (0.5, 0.5)
                key = (lp.vertex_index, int(round(nx * 500)), int(round(ny * 500)), int(round(nz * 500)), int(round(u * 2000)), int(round(vv * 2000)))
                vi = vert_map.get(key)
                if vi is None:
                    vi = len(verts); vert_map[key] = vi; verts.append((ax, ay, az, nx, ny, nz, u, vv))
                fi.append(vi)
            if fi[0] != fi[1] and fi[1] != fi[2] and fi[0] != fi[2]: tris.extend(fi)
        oe.to_mesh_clear()
        E = np.asarray(verts, dtype="<f4"); I = np.asarray(tris, dtype="<u2")
        if len(E) > MAX_VERTS_PER_PART: raise RuntimeError(f"Part {obj.name} > uint16 limit: {len(E)}")
        ecken_all.append(E); idx_all.append(I)
        t = {"name": obj.get("os_name", obj.name), "rolle": obj.get("os_rolle", "karosserie"), "gruppe": obj.get("os_gruppe", "auto"), "tex": obj.get("os_tex", ""), "ecke0": int(e0), "ecken": int(len(E)), "index0": int(i0), "indizes": int(len(I))}
        if "achse" in extra: t["achse"] = extra["achse"]
        teile.append(t); e0 += len(E); i0 += len(I)

    E_tot = np.concatenate(ecken_all, axis=0); I_tot = np.concatenate(idx_all, axis=0)
    for bin_name in ("auto.bin", "auto_perf.bin"):
        with open(os.path.join(OUT_DIR, bin_name), "wb") as f:
            f.write(E_tot.tobytes()); f.write(I_tot.tobytes())
    meta = {
        "name": "Lola T70 MkIII GT (Sunoco #6)",
        "kennung": "lolat70",
        "quelle": "Eigenbau in Blender 5.3 (tools/blender_lolat70.py) nach Sbarro-Lola-T70-STL-Proportionen",
        "lizenz": "AGPL-3.0 (eigenes OmegaSim-Modell, siehe LIZENZ.txt)",
        "koordinaten": "m; +x links, +y oben, +z vorn",
        "ecken": int(len(E_tot)), "indizes": int(len(I_tot)), "indexAb": int(E_tot.nbytes), "schritt": 32,
        "schatten": "shadow.png",
        "lichter": {
            "front": [[0.605, 0.36, 1.90, 0.12], [-0.605, 0.36, 1.90, 0.12]],
            "rueck": [[0.64, 0.55, -2.18, 0.10], [-0.64, 0.55, -2.18, 0.10]],
            "brems": [[0.64, 0.55, -2.18, 0.13], [-0.64, 0.55, -2.18, 0.13]],
        },
        "haube": {"vor": 0.72, "hoch": 0.90},
        "physik": {
            "masse": 880.0, "schwerpunktHoehe": 0.25, "radstand": round(Z_FRONT_AXLE - Z_REAR_AXLE, 4),
            "a": 1.32, "b": 1.14, "vorderachse": Z_FRONT_AXLE, "hinterachse": Z_REAR_AXLE,
            "laenge": CAR_LEN, "breite": 1.94, "hoehe": 1.05,
            "massenVerteilung": 0.68, "lenkGrad": 40.0, "bremsVorn": 0.56,
            "cx": 0.43, "stirnflaeche": 1.48, "auftriebVorn": 0.22, "auftriebHinten": 0.34,
            "fluegelVorn": 0.12, "fluegelHinten": 0.24, "leerlauf": 1500.0, "begrenzer": 7200.0,
            "reifen": {
                "vorn": {"radius": round(FRONT_R, 4), "breite": FRONT_W, "spur": FRONT_X * 2.0, "bodenfreiheit": BODEN, "mu": 1.24},
                "hinten": {"radius": round(REAR_R, 4), "breite": REAR_W, "spur": REAR_X * 2.0, "bodenfreiheit": BODEN, "mu": 1.24},
            },
        },
        "teile": teile,
        "steckbrief": {
            "charakter": {
                "de": "Legendäres Langstrecken-Coupé der späten 60er mit ultraniedriger Keilform, Halibrand-Felgen und brüllendem V8-Mittelmotor.",
                "en": "Iconic late-1960s endurance coupe with an ultra-low wedge body, Halibrand alloys and a roaring mid-mounted V8.",
                "es": "Icónico coupé de resistencia de finales de los 60 con carrocería ultrabaja, llantas Halibrand y un rugiente V8 central.",
            },
            "motor": {
                "de": "5,0 l V8 Sauger (ca. 450 PS)",
                "en": "5.0 L V8 NA (~450 hp)",
                "es": "5,0 L V8 atmosférico (~450 CV)",
            },
        },
    }
    for jn in ("auto.json", "auto_perf.json"):
        with open(os.path.join(OUT_DIR, jn), "w", encoding="utf-8", newline="\n") as f:
            json.dump(meta, f, ensure_ascii=False, indent=1)
    im = Image.new("RGBA", (256, 512), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle([26, 20, 230, 492], radius=56, fill=(0, 0, 0, 210))
    im.filter(ImageFilter.GaussianBlur(18)).save(os.path.join(OUT_DIR, "shadow.png"))
    with open(os.path.join(OUT_DIR, "LIZENZ.txt"), "w", encoding="utf-8", newline="\n") as f:
        f.write("Lola T70 MkIII GT (Sunoco #6, lolat70)\nEigenbau fuer OmegaSim in Blender 5.3 (tools/blender_lolat70.py) nach Sbarro-Lola-T70-STL-Proportionen.\nLizenz: AGPL-3.0 (wie OmegaSim).\n")
    print(f"LOLA T70 v3 EXPORT: {len(E_tot)} verts, {len(I_tot)//3} tris, {len(teile)} parts")


def _look_at(cam, tgt):
    cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()


def render_studio(proof_path):
    scene = bpy.context.scene
    dev = cycles_utils.setup_cycles(scene, samples=48, use_denoise=True, prefer_gpu=True)
    scene.view_settings.view_transform = "AgX"
    try: scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception: pass
    scene.view_settings.exposure = -0.15
    world = bpy.data.worlds.new("LolaWorld"); scene.world = world; world.use_nodes = True
    nt = world.node_tree; nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground"); tc = nt.nodes.new("ShaderNodeTexCoord"); sp = nt.nodes.new("ShaderNodeSeparateXYZ"); rm = nt.nodes.new("ShaderNodeValToRGB")
    rm.color_ramp.elements[0].position = 0.0; rm.color_ramp.elements[0].color = (0.14, 0.16, 0.21, 1.0)
    rm.color_ramp.elements[1].position = 0.55; rm.color_ramp.elements[1].color = (0.78, 0.81, 0.86, 1.0)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(tc.outputs["Generated"], sp.inputs["Vector"]); nt.links.new(sp.outputs["Z"], rm.inputs["Fac"])
    nt.links.new(rm.outputs["Color"], bg.inputs["Color"]); bg.inputs["Strength"].default_value = 1.2; nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    for name, loc, tgt, en, sz, col in (
        ("Key", (-4.8, 4.6, 3.6), (0.0, 0.0, 0.45), 950, 3.8, (1.0, 0.96, 0.90)),
        ("Fill", (5.5, 2.0, 2.4), (0.0, 0.0, 0.45), 420, 4.5, (0.80, 0.88, 1.0)),
        ("Rim", (2.4, -5.2, 3.2), (0.0, 0.0, 0.50), 680, 4.2, (0.94, 0.98, 1.0)),
    ):
        ld = bpy.data.lights.new(name, type="AREA"); ld.energy, ld.size, ld.color = en, sz, col
        lo = bpy.data.objects.new(name, ld); scene.collection.objects.link(lo); lo.location = loc; _look_at(lo, tgt)

    bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0)); floor = bpy.context.active_object
    fm = bpy.data.materials.new("LolaFloor"); fm.use_nodes = True
    fb = fm.node_tree.nodes.get("Principled BSDF"); fb.inputs["Base Color"].default_value = (0.24, 0.26, 0.30, 1.0); fb.inputs["Roughness"].default_value = 0.48
    floor.data.materials.append(fm)

    cd = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    def shoot(path, loc, tgt, lens, w, h, transp=False):
        cd.lens = lens; cam.location = loc; _look_at(cam, tgt)
        scene.render.resolution_x, scene.render.resolution_y = w, h; scene.render.film_transparent = transp
        scene.render.image_settings.file_format = "PNG"; scene.render.filepath = path
        bpy.ops.render.render(write_still=True)

    floor.hide_render = True
    ptmp = os.path.join(tempfile.gettempdir(), "lola_prev.png")
    shoot(ptmp, (-5.3, 4.3, 1.45), (0.0, 0.0, 0.42), 48.0, 640, 360, transp=True)
    rgba = Image.open(ptmp).convert("RGBA")
    sh = Image.new("RGBA", rgba.size, (0, 0, 0, 0))
    ys, xs = np.nonzero(np.asarray(rgba.getchannel("A"), dtype=np.float32) > 25)
    if len(xs):
        m = Image.new("L", rgba.size, 0)
        ImageDraw.Draw(m).ellipse([int(xs.min()) + 20, int(ys.max()) - 24, int(xs.max()) - 20, int(ys.max()) + 4], fill=125)
        sh.putalpha(m.filter(ImageFilter.GaussianBlur(10)))
    sh.alpha_composite(rgba)
    vorschau_bilder.auf_hintergrund(sh).save(os.path.join(OUT_DIR, "vorschau.webp"), "WEBP", quality=88, method=6)
    try: os.remove(ptmp)
    except OSError: pass

    if proof_path:
        floor.hide_render = False
        tiles = [
            ((-4.8, 4.0, 1.30), (0.0, 0.0, 0.42), 46.0),
            ((-6.0, 0.0, 0.72), (0.0, 0.0, 0.46), 52.0),
            ((4.4, -4.0, 1.35), (0.0, -0.25, 0.46), 46.0),
            ((-2.40, 2.30, 0.68), (-0.50, 1.25, 0.36), 50.0),
        ]
        imgs = []
        for idx, (cl, ct, ln) in enumerate(tiles):
            tp = os.path.join(tempfile.gettempdir(), f"lola_tile_{idx}.png")
            shoot(tp, cl, ct, ln, 640, 360, transp=False)
            imgs.append(Image.open(tp).convert("RGB"))
            try: os.remove(tp)
            except OSError: pass
        sheet = Image.new("RGB", (1280, 720), (18, 20, 24))
        sheet.paste(imgs[0], (0, 0)); sheet.paste(imgs[1], (640, 0))
        sheet.paste(imgs[2], (0, 360)); sheet.paste(imgs[3], (640, 360))
        os.makedirs(os.path.dirname(os.path.abspath(proof_path)), exist_ok=True)
        sheet.save(proof_path)
    print(f"Lola T70 v3 studio renders done on {dev}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(); ap.add_argument("--proof-dir", default=""); args = ap.parse_args(argv)
    os.makedirs(OUT_DIR, exist_ok=True)
    cycles_utils.clear_scene()
    with tempfile.TemporaryDirectory() as tex_dir:
        tex_files, tmp_pngs = generate_textures(tex_dir)
        mats = {
            "body": make_mat("Lola_Body", tmp_pngs["body"], rough=0.16, metal=0.20, coat=0.95),
            "side": make_mat("Lola_Side", tmp_pngs["side"], rough=0.16, metal=0.20, coat=0.95),
            "details": make_mat("Lola_Details", tmp_pngs["details"], rough=0.28, metal=0.65, coat=0.18),
            "wheel": make_mat("Lola_Wheel", tmp_pngs["wheel"], rough=0.38, metal=0.50, coat=0.15),
            "glass": make_mat("Lola_Glass", tmp_pngs["glass"], is_glass=True),
        }
        objs = build_lolat70(mats, tex_files)
        export_omegasim(objs)
        render_studio(os.path.join(args.proof_dir, "auto_lolat70_proof.png") if args.proof_dir else "")


if __name__ == "__main__":
    main()
