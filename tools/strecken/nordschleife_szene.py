"""Szenerie der Nuerburgring Nordschleife aus OpenStreetMap (v1.8.270) -> img/strecken/nordschleife/szene.{json,bin} + palette.png
Daten: (c) OpenStreetMap contributors, ODbL (https://www.openstreetmap.org/copyright). Keine Markennamen oder Logos.
Enthaelt:
  - Alle echten OSM-Gebaeude bis 120 m neben der 20,7 km langen Nordschleife (T13, Breidscheid/Adenau,
    Bruennchen, Doettinger Hoehe usw.), sauber auf Gelaendehoehe mit tiefem Hangfundament,
  - Start-/Ziel-Lichtbruecke (Gantry) an T13 mit 5 Startampel-Gehaeusen (6,5 m Durchfahrtshoehe),
  - Markante Fussgaenger- und Streckenbruecken ueber die Nordschleife (Antoniusbuche / Doettinger Hoehe,
    Hohenrain, Breidscheid, Quiddelbacher Hoehe — 6,8 m Durchfahrtshoehe, neutrale Rennfarben ohne Sponsoren),
  - Streckenposten-Haeuser (Marshal Posts) an den legendaeren Abschnitten der Gruenen Hoelle."""
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from zolder_osm_lib import lade, projektion
from echt_lib import gel_aus_strecke, gel_wert

NJ, OSM, ZIEL = sys.argv[1:4]
SC = 1.845
LAT0, LON0 = 50.3550, 6.9650
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110574

nj = json.load(open(NJ, encoding='utf-8'))
VERS = nj['versatz']
proj = projektion(KX, KY, LAT0, LON0, SC, VERS)
GEL = gel_aus_strecke(NJ) if nj.get('gelaende') else None


def boden(P, feld='g'):
    P = np.asarray(P, float).reshape(-1, 2)
    return gel_wert(GEL, P[:, 0], P[:, 1], feld) if GEL is not None else np.zeros(len(P))


elems = lade(OSM)
T = np.array([p[:2] for p in nj['pts']], float)
TZ = np.array([p[3] if len(p) > 3 else 0.0 for p in nj['pts']], float)
halb = nj['halb']
bucht = np.array(nj.get('buchtPkt') or [0] * len(T), float)
tg = np.roll(T, -1, axis=0) - np.roll(T, 1, axis=0)
tg /= np.linalg.norm(tg, axis=1)[:, None] + 1e-12
nr = np.c_[-tg[:, 1], tg[:, 0]]   # +1 = rechts der Fahrtrichtung
kdT = cKDTree(T)

os.makedirs(ZIEL, exist_ok=True)

# 16-Farben-Palette (128 x 8 px) — Eifel-Architektur + neutrale Motorsport-Bruecken ohne Sponsoren
PAL = [
    (0.86, 0.85, 0.81),   # 0 WAND: heller Putz / Eifel-Fassade
    (0.58, 0.34, 0.26),   # 1 ZIEGEL: Klinker / Fachwerk-Sockel
    (0.54, 0.56, 0.58),   # 2 BETON: Sichtbeton / Pfeiler
    (0.24, 0.26, 0.29),   # 3 DACH: dunkles Flachdach / Schiefer
    (0.54, 0.22, 0.17),   # 4 DACHROT: Ziegeldach
    (0.78, 0.14, 0.13),   # 5 ROT: Nordschleife-Rennrot (Bruecken / Posten, ohne Logo)
    (0.75, 0.77, 0.80),   # 6 STAHL_HELL: verzinkter Stahl / Gantry
    (0.18, 0.20, 0.23),   # 7 STAHL_DUNKEL: Boxentore / Schatten
    (0.34, 0.48, 0.63),   # 8 GLAS: Architekturglas / Rennleitung
    (0.93, 0.93, 0.91),   # 9 WEISS: Betonpfeiler / Zierband
    (0.16, 0.36, 0.62),   # 10 BLAU: Bruecken-Akzent (neutral)
    (0.32, 0.35, 0.38),   # 11 SCHIEFER: Eifel-Schieferdach / Wand
    (0.76, 0.72, 0.65),   # 12 SAND: Sandstein / Nebenbau
    (0.40, 0.31, 0.23),   # 13 HOLZ: Eifel-Holzverkleidung
    (0.88, 0.72, 0.18),   # 14 GELB: Streckenposten-Akzent
    (0.28, 0.30, 0.32),   # 15 GRAU_DUNKEL: Stahltraeger
]
(WAND, ZIEGEL, BETON, DACH, DACHROT, ROT, STAHL_HELL, STAHL_DUNKEL,
 GLAS, WEISS, BLAU, SCHIEFER, SAND, HOLZ, GELB, GRAU_DUNKEL) = range(16)
ZELLEN = 16

im = Image.new('RGB', (8 * ZELLEN, 8))
for i, c in enumerate(PAL):
    im.paste(tuple(int(v * 255) for v in c), (8 * i, 0, 8 * i + 8, 8))
im.save(os.path.join(ZIEL, 'palette.png'), optimize=True)


def uv(c):
    return ((c + 0.5) / ZELLEN, 0.5)


class Teil:
    def __init__(self):
        self.e = []
        self.i = []

    def flaeche(self, pts, nrm, farbe):
        base = len(self.e)
        u, v = uv(farbe)
        for p in pts:
            self.e.append((p[0] / 100.0, p[1] / 100.0, p[2] / 100.0, nrm[0], nrm[1], nrm[2], u, v))
        return base

    def dreieck(self, a, b, c, farbe):
        n = np.cross(np.subtract(b, a), np.subtract(c, a))
        l = np.linalg.norm(n)
        n = n / l if l > 1e-9 else np.array([0.0, 1.0, 0.0])
        k = self.flaeche([a, b, c], n, farbe)
        self.i += [k, k + 1, k + 2]

    def viereck(self, a, b, c, d, nrm, farbe):
        k = self.flaeche([a, b, c, d], nrm, farbe)
        self.i += [k, k + 1, k + 2, k, k + 2, k + 3]

    def box(self, cx, cz, hx, hz, y0, y1, ux, uz, wand, dach, boden_f=None):
        vx, vz = -uz, ux
        corners = [
            (cx - ux * hx - vx * hz, cz - uz * hx - vz * hz),
            (cx + ux * hx - vx * hz, cz + uz * hx - vz * hz),
            (cx + ux * hx + vx * hz, cz + uz * hx + vz * hz),
            (cx - ux * hx + vx * hz, cz - uz * hx + vz * hz),
        ]
        nrms = [(-vx, 0.0, -vz), (ux, 0.0, uz), (vx, 0.0, vz), (-ux, 0.0, -uz)]
        for k in range(4):
            a = corners[k]
            b = corners[(k + 1) % 4]
            self.viereck((a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1]), nrms[k], wand)
        self.viereck((corners[0][0], y1, corners[0][1]), (corners[1][0], y1, corners[1][1]),
                     (corners[2][0], y1, corners[2][1]), (corners[3][0], y1, corners[3][1]), (0.0, 1.0, 0.0), dach)
        if boden_f is not None:
            self.viereck((corners[0][0], y0, corners[0][1]), (corners[3][0], y0, corners[3][1]),
                         (corners[2][0], y0, corners[2][1]), (corners[1][0], y0, corners[1][1]), (0.0, -1.0, 0.0), boden_f)


def ohren(P):
    nP = len(P)
    idx = list(range(nP))
    if 0.5 * np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1]) < 0:
        idx.reverse()
    tri = []
    schutz = 0
    kr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3 and schutz < 6 * nP:
        schutz += 1
        gef = False
        m = len(idx)
        Q = P[idx]
        for k in range(m):
            a, b, c = Q[k - 1], Q[k], Q[(k + 1) % m]
            if kr(a, b, c) <= 1e-9:
                continue
            R_ = np.delete(Q, [(k - 1) % m, k, (k + 1) % m], axis=0)
            if len(R_):
                d1 = (b[0] - a[0]) * (R_[:, 1] - a[1]) - (b[1] - a[1]) * (R_[:, 0] - a[0])
                d2 = (c[0] - b[0]) * (R_[:, 1] - b[1]) - (c[1] - b[1]) * (R_[:, 0] - b[0])
                d3 = (a[0] - c[0]) * (R_[:, 1] - c[1]) - (a[1] - c[1]) * (R_[:, 0] - c[0])
                if np.any((d1 >= 0) & (d2 >= 0) & (d3 >= 0)):
                    continue
            tri.append((idx[k - 1], idx[k], idx[(k + 1) % m]))
            idx.pop(k)
            gef = True
            break
        if not gef:
            break
    if len(idx) == 3:
        tri.append(tuple(idx))
    return tri


def poly_vereinfachen(P, tol):
    if len(P) <= 4:
        return P
    out = [P[0]]
    for p in P[1:]:
        if np.hypot(*(p - out[-1])) >= tol:
            out.append(p)
    if len(out) > 3 and np.hypot(*(out[-1] - out[0])) < tol:
        out.pop()
    return np.array(out, float)


def quader_poly(T_, ring, y0, y1, wand, dach, mit_dach=True):
    n = len(ring)
    if n < 3:
        return
    # Sicherstellen CCW (positive Flaeche am Bildschirm y nach unten -> Aussennormale zeigt nach aussen)
    area = 0.5 * np.sum(ring[:, 0] * np.roll(ring[:, 1], -1) - np.roll(ring[:, 0], -1) * ring[:, 1])
    if area < 0:
        ring = ring[::-1]
    for i in range(n):
        a = ring[i]
        b = ring[(i + 1) % n]
        dx, dz = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dz)
        if l < 1e-4:
            continue
        nx, nz = dz / l, -dx / l
        T_.viereck((a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1]), (nx, 0.0, nz), wand)
    if mit_dach:
        for (i0, i1, i2) in ohren(ring):
            T_.dreieck((ring[i0, 0], y1, ring[i0, 1]), (ring[i2, 0], y1, ring[i2, 1]), (ring[i1, 0], y1, ring[i1, 1]), dach)


teile = {'q': Teil(), 'p': Teil()}

# ---- 1. Echte OSM-Gebaeude bis 120 m neben der Nordschleife ----
bld, verw = 0, 0
for e in elems:
    if e['type'] != 'way' or 'building' not in e.get('tags', {}):
        continue
    g = e.get('geometry')
    if not g or len(g) < 4:
        continue
    P = proj(g)
    if np.hypot(*(P[0] - P[-1])) > 2.0 * SC:
        continue
    ring = poly_vereinfachen(P[:-1], 0.8 * SC)
    if len(ring) < 3 or len(ring) > 32:
        verw += 1
        continue
    dmin, imin = kdT.query(ring)
    # Sicherheitsabstand zur Fahrbahn (inkl. Boxenbucht an T13)
    req = halb + bucht[imin] + 3.2 * SC
    if np.any(dmin < req):
        verw += 1
        continue
    if dmin.min() > 115.0 * SC:
        continue
    t = e.get('tags', {})
    btype = t.get('building', 'yes')
    h_m = 6.2
    if 'height' in t:
        try:
            h_m = max(3.0, min(24.0, float(str(t['height']).split()[0].replace('m', ''))))
        except Exception:
            pass
    elif 'building:levels' in t:
        try:
            h_m = max(3.5, min(20.0, float(t['building:levels']) * 3.4 + 1.5))
        except Exception:
            pass
    elif btype == 'grandstand':
        h_m = 10.5
    elif btype in ('garage', 'garages', 'shed', 'hut', 'roof'):
        h_m = 4.2
    elif btype in ('industrial', 'warehouse', 'commercial', 'hotel'):
        h_m = 9.0

    ys = boden(ring, 'g')
    y_min = float(ys.min())
    y_max = float(ys.max())
    fund = 3.5 * SC
    y_top = y_max + h_m * SC

    # Eifel-typische Farben je Gebaeudetyp
    if btype == 'grandstand':
        w_col, d_col = BETON, DACH
    elif btype in ('house', 'residential', 'detached', 'farm'):
        w_col, d_col = (WAND if (e['id'] % 3) else SAND), (SCHIEFER if (e['id'] % 2) else DACHROT)
    elif btype in ('industrial', 'warehouse', 'commercial'):
        w_col, d_col = BETON, DACH
    elif btype in ('hut', 'shed'):
        w_col, d_col = HOLZ, SCHIEFER
    else:
        w_col, d_col = (WAND if (e['id'] % 2) else BETON), (DACH if (e['id'] % 2) else SCHIEFER)

    for st in ('q', 'p'):
        if st == 'p' and dmin.min() > 75.0 * SC:
            continue
        T_ = teile[st]
        if btype == 'grandstand' and st == 'q':
            y_mid = y_max + h_m * 0.42 * SC
            quader_poly(T_, ring, y_min - fund, y_mid, BETON, DACH, mit_dach=False)
            quader_poly(T_, ring, y_mid, y_top, GLAS, DACH, mit_dach=True)
        else:
            quader_poly(T_, ring, y_min - fund, y_top, w_col, d_col, mit_dach=True)
    bld += 1

print('Gebaeude', bld, 'verworfen', verw)

# ---- 2. Hilfsfunktion fuer Streckenbruecken & Gantries (null Marken/Logos) ----
nT = len(T)
seg_m = float(np.hypot(*np.diff(np.vstack([T, T[:1]]), axis=0).T).mean()) / SC


def bruecke_setzen(idx_p, breite_m, hoehe_m, deck_h_m, farbe_wand, farbe_akzent=None, mit_ampel=False):
    ig = int(idx_p) % nT
    gux, guz = float(nr[ig, 0]), float(nr[ig, 1])   # rechts
    gtx, gtz = float(tg[ig, 0]), float(tg[ig, 1])   # vorwaerts
    gcx, gcz = float(T[ig, 0]), float(T[ig, 1])
    y_track = float(TZ[ig])
    y_clear = y_track + hoehe_m * SC
    # Rechts ggf. plus Boxenbucht (boxSeite = -1 = rechts)
    lat_r = halb + float(bucht[ig]) + 5.2 * SC
    lat_l = halb + 5.2 * SC
    cx_mid = gcx + gux * ((lat_r - lat_l) * 0.5)
    cz_mid = gcz + guz * ((lat_r - lat_l) * 0.5)
    g_half = (lat_r + lat_l) * 0.5
    hz = (breite_m * 0.5) * SC
    dh = deck_h_m * SC

    for st in ('q', 'p'):
        T_ = teile[st]
        # Haupttraeger ueber der Bahn
        T_.box(cx_mid, cz_mid, g_half + 0.8 * SC, hz, y_clear, y_clear + dh, gux, guz, farbe_wand, DACH, STAHL_DUNKEL)
        if farbe_akzent is not None:
            T_.box(cx_mid, cz_mid, g_half + 0.85 * SC, hz + 0.08 * SC, y_clear + dh * 0.72, y_clear + dh * 0.96, gux, guz, farbe_akzent, farbe_akzent)
        # Zwei schlanke Stahlpfeiler mit tiefem Fundament
        for lat_p in (lat_r, -lat_l):
            px = gcx + gux * lat_p
            pz = gcz + guz * lat_p
            yp = float(boden([[px, pz]])[0])
            T_.box(px, pz, 0.55 * SC, max(0.55 * SC, hz * 0.75), yp - 3.5 * SC, y_clear + dh + 0.15 * SC, gux, guz, GRAU_DUNKEL, DACH)
        if mit_ampel:
            for k_amp in range(-2, 3):
                ax = gcx + gux * (k_amp * 1.8 * SC) - gtx * (hz + 0.45 * SC)
                az = gcz + guz * (k_amp * 1.8 * SC) - gtz * (hz + 0.45 * SC)
                T_.box(ax, az, 0.38 * SC, 0.22 * SC, y_clear - 0.75 * SC, y_clear + 0.35 * SC, gux, guz, STAHL_DUNKEL, STAHL_DUNKEL)


# Start-/Ziel-Lichtbruecke an T13 (+8 m hinter Start/Ziel)
bruecke_setzen(int(round(8.0 / seg_m)), breite_m=1.9, hoehe_m=6.5, deck_h_m=1.6, farbe_wand=STAHL_HELL, farbe_akzent=ROT, mit_ampel=True)

# Markante Nordschleife-Bruecken an den echten OSM-Koordinaten (keine Sponsorennamen)
bruecken_ziele = [
    (50.3469, 6.9683, 3.4, 6.9, 2.6, ROT, WEISS),         # Antoniusbuche / Doettinger Hoehe Bruecke
    (50.3401, 6.9557, 2.8, 6.8, 2.2, WEISS, ROT),         # Tiergarten / Hohenrain Uebergang
    (50.3769, 6.9499, 3.2, 7.0, 2.4, BETON, BLAU),        # Breidscheid Bruecke
    (50.3435, 6.9286, 2.8, 6.8, 2.1, STAHL_HELL, WEISS),  # Quiddelbacher Hoehe Uebergang
    (50.3525, 6.9828, 3.2, 6.9, 2.3, BLAU, WEISS),        # Galgenkopf / Doettinger Hoehe Anfang
]
for (blat, blon, bw, bh, bdh, col1, col2) in bruecken_ziele:
    bp = proj([{'lat': blat, 'lon': blon}])[0]
    bd, bi = kdT.query(bp)
    if bd < 60.0 * SC:
        bruecke_setzen(bi, breite_m=bw, hoehe_m=bh, deck_h_m=bdh, farbe_wand=col1, farbe_akzent=col2)

# ---- 3. Kompakte Streckenposten (Marshal Posts) entlang der 20,7 km ----
n_posten = 28
for kp in range(n_posten):
    ip = int((kp + 0.5) * nT / n_posten) % nT
    sg = 1 if (kp % 2 == 0) else -1
    if sg > 0 and bucht[ip] > 1.0:
        sg = -1
    lat = (halb + (bucht[ip] if sg > 0 else 0.0) + 11.5 * SC) * sg
    px = float(T[ip, 0] + nr[ip, 0] * lat)
    pz = float(T[ip, 1] + nr[ip, 1] * lat)
    # Nicht direkt auf der Bahn an engen Schleifen
    if kdT.query([px, pz])[0] < halb + 7.0 * SC:
        continue
    yp = float(boden([[px, pz]])[0])
    ux, uz = float(tg[ip, 0]), float(tg[ip, 1])
    for st in ('q', 'p'):
        if st == 'p' and (kp % 2 == 1):
            continue
        T_ = teile[st]
        T_.box(px, pz, 1.8 * SC, 1.4 * SC, yp - 1.5 * SC, yp + 2.8 * SC, ux, uz, WEISS, ROT)
        T_.box(px, pz, 1.65 * SC, 1.45 * SC, yp + 1.4 * SC, yp + 2.4 * SC, ux, uz, GLAS, DACH)

# ---- Schreiben ----
ecken, idx, meta = [], [], []
for st in ('q', 'p'):
    T_ = teile[st]
    E = np.array(T_.e, dtype='<f4')
    I = np.array(T_.i, dtype=np.int64)
    start = 0
    while start < len(I):
        ende = start
        lo = I[start]
        while ende < len(I) and I[ende] - lo < 60000:
            ende += 3
        sub = I[start:ende] - lo
        e0 = len(ecken) // 8
        mx = int(sub.max()) + 1
        ecken.extend(E[lo:lo + mx].reshape(-1).tolist())
        i0 = len(idx)
        idx.extend(sub.tolist())
        meta.append({'name': 'palette', 'variante': 0, 'tex': 0, 'ecke0': e0, 'ecken': mx, 'index0': i0, 'indizes': len(sub), 'stufe': st})
        start = ende

open(os.path.join(ZIEL, 'szene.bin'), 'wb').write(np.array(ecken, dtype='<f4').tobytes() + np.array(idx, dtype='<u2').tobytes())
tri = {st: len(teile[st].i) // 3 for st in ('q', 'p')}
m = {
    'v': 2,
    'titel': 'Nürburgring Nordschleife Szenerie',
    'texturen': [{'datei': 'palette.png', 'wdh': False}],
    'varianten': 1,
    'teile': meta,
    'ecken': len(ecken) // 8,
    'indizes': len(idx),
    'groesse': {'breite': 1, 'tiefe': 1, 'hoehe': 1},
    'quelle': 'https://www.openstreetmap.org/copyright',
    'autor': 'OpenStreetMap contributors',
    'lizenz': 'ODbL',
    'dreiecke': tri,
}
json.dump(m, open(os.path.join(ZIEL, 'szene.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('Dreiecke', tri, 'Teile', len(meta), 'bin KB', (len(ecken) * 4 + len(idx) * 2) // 1024)
