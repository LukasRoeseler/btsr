"""Circuit Zolder (Belgien) aus OpenStreetMap -> img/strecken/zolder.json (v1.8.45).

Daten: (c) OpenStreetMap contributors, ODbL (https://www.openstreetmap.org/copyright). Abfrage ueber die Overpass-API:
  [out:json][timeout:60];(way["highway"="raceway"](50.975,5.235,51.005,5.280););out geom;
Aufruf: python -I zolder_build_json.py <overpass.json> <ausgabe.json>   (Massstab 1 m = 1.845 Einheiten wie Hockenheim)
Schritte: die 22 Rennstrecken-Wege (highway=raceway, ohne Pitlane, Safety Car Lane und den kurzen Verbinder) an den
Endpunkten zur geschlossenen Schleife verketten, auf 1 m abtasten, mit Gauss glaetten (die OSM-Knoten sind grob),
Umlaufsinn im Uhrzeigersinn (am Bildschirm, y nach unten), auf Einheiten skalieren, auf 2,857 Einheiten Punktabstand
abtasten. Start/Ziel und Boxengasse (rechts der Fahrtrichtung, ca. 12 m neben der Mittellinie) aus der OSM-Pitlane."""
import json, math, sys
import numpy as np
from scipy import ndimage as ndi

SRC, OUT = sys.argv[1], sys.argv[2]
SC = 1.845            # Einheiten je Meter (wie Hockenheim)
HALB_M = 6.0          # halbe Fahrbahnbreite in m (Zolder ca. 12 m; OSM kennt keine Breite)
LAT0, LON0 = 50.9895, 5.2570
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
S_START = 3900.0      # Start/Ziel: Schaetzung auf der Boxengeraden (Meter ab "Eerste linkse", T1)
S_PIT0, S_PIT1 = 3740.0, 3895.0   # Boxenbucht (Meter), parallel zur OSM-Pitlane
BUCHT_M = 9.25        # Tiefe der Bucht jenseits der halben Bahn

d = json.load(open(SRC, encoding='utf-8'))
xy = lambda g: [((p['lon'] - LON0) * KX, -(p['lat'] - LAT0) * KY) for p in g]
ways = {e['id']: e for e in d['elements'] if e.get('tags', {}).get('highway') == 'raceway'}
for k in (179267542, 444633117, 288284741): ways.pop(k)      # Pitlane, Safety Car Lane, Verbinder
key = lambda p: (p['lat'], p['lon'])
starts = {key(w['geometry'][0]): w for w in ways.values()}
cur = ways[399996027]; chain = [cur]
while True:
    nxt = starts.get(key(cur['geometry'][-1]))
    if nxt is None or nxt is chain[0]: break
    chain.append(nxt); cur = nxt
assert len(chain) == len(ways), (len(chain), len(ways))
P = []
for w in chain:
    pts = xy(w['geometry']); P += pts if not P else pts[1:]
P = np.array(P)
if np.hypot(*(P[-1] - P[0])) < 0.5: P = P[:-1]
def resamp(P, step):
    Q = np.vstack([P, P[:1]]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q, axis=0).T))]
    n = int(round(s[-1] / step)); u = np.linspace(0, s[-1], n, endpoint=False)
    return np.c_[np.interp(u, s, Q[:, 0]), np.interp(u, s, Q[:, 1])], s[-1]
P1, L0 = resamp(P, 1.0)
P1 = np.c_[ndi.gaussian_filter1d(P1[:, 0], 6.0, mode='wrap'), ndi.gaussian_filter1d(P1[:, 1], 6.0, mode='wrap')]
A = 0.5 * np.sum(P1[:, 0] * np.roll(P1[:, 1], -1) - np.roll(P1[:, 0], -1) * P1[:, 1])
if A < 0: P1 = P1[::-1].copy(); print('Richtung umgekehrt')
n0 = len(P1)
Ls = np.sum(np.hypot(*np.diff(np.vstack([P1, P1[:1]]), axis=0).T))
print('OSM-Laenge %.0f m, geglaettet %.0f m (echt ca. 4011 m), Punkte %d' % (L0, Ls, n0))
# s je Meter gilt hier als Index (Abtastung 1 m, Laenge geglaettet ~ gleich); Start-Index wie S_START
f = n0 / Ls
START = int(round(S_START * f)) % n0
P1 = np.roll(P1, -START, axis=0)
pit0 = int(round(((S_PIT0 - S_START) * f) % n0)); pit1 = int(round(((S_PIT1 - S_START) * f) % n0))
Q = P1 * SC
Q = np.vstack([Q, Q[:1]]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q, axis=0).T))]
L = s[-1]; STEP = 2.857
N = int(round(L / STEP)); u = np.linspace(0, L, N, endpoint=False)
E = np.c_[np.interp(u, s, Q[:, 0]), np.interp(u, s, Q[:, 1])]
E -= (E.max(0) + E.min(0)) / 2
ip0 = int(round(pit0 * N / n0)); ip1 = min(N - 2, int(round(pit1 * N / n0)))
tiles = []; tile_of = np.zeros(N, int); i = 0
while i < N:
    if i == ip0:
        tiles.append('PIT'); tile_of[ip0:] = len(tiles) - 1; break
    jj = min(i + 14, ip0)
    tiles.append('START' if i == 0 else 'STRAIGHT'); tile_of[i:jj] = len(tiles) - 1; i = jj
def sm(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
tief = BUCHT_M * SC
bp = np.zeros(N)
for k in range(ip0, min(ip1 + 1, N)):
    uu = (k - ip0) / max(1, ip1 - ip0)
    bp[k] = tief * (sm(uu / 0.15) if uu < 0.15 else sm((1 - uu) / 0.15) if uu > 0.85 else 1)
out = {'name': 'Circuit Zolder', 'quelle': 'OpenStreetMap contributors, ODbL: Mittellinie aus den highway=raceway-Wegen, 1 m = %.3f Einheiten' % SC,
       'breiteMm': round(2 * HALB_M * SC * 10.76, 1), 'halb': round(HALB_M * SC, 3), 'kacheln': tiles,
       'pts': [[round(float(x), 2), round(float(y), 2), int(t)] for (x, y), t in zip(E, tile_of)],
       'boxBucht': round(float(tief), 2), 'boxSeite': -1, 'buchtPkt': [round(float(b), 2) for b in bp]}
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
print('N', N, 'Laenge Einheiten %.0f' % L, 'Kacheln', len(tiles), 'PIT Punkte', ip0, ip1, 'halb', out['halb'], 'bbox', (E.max(0) - E.min(0)).round(0))
