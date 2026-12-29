  // =========================================================================
  // FOTOREALISTISCHE 3D-SCHEIBENREGENTROPFEN (v2.1.29)
  // =========================================================================
  // BESTELLT:
  //   - Fotorealistische Regentropfen EXAKT auf dem echten 3D-Cockpit-Glas (nie vor Lenkrad/Armaturenbrett!)
  //   - Automatische 3D-Windschutzscheiben-Vermessung je Fahrzeug fuer exakte Tropfen-Projektion & G-Kraft-/Wind-Fluss
  //   - Animierte 3D-Scheibenwischer vorerst wieder ausgebaut (Originalmodelle bleiben unveraendert, kein Doppelwischer).

  const VF_WISCHER_ST = {
    autoId: '',
    profil: null,
    aktiv: false,
    phase: 0,
    winkel: 0,
    prevWinkel: 0,
    dir: 1,
    omega: 0,
    flutter: 0,
    bladeFlex: 0,
    bladeFlexVel: 0,
    pauseT: 0,
    t: 0,
    prevLenk: 0,
    umkehrKlick: 0,
    cv: null, ctx: null,
    ton: null,
    mesh: null,
    lastAt: 0,
  };

  function vfWischerProfil() { return null; }
  function vfWischerSchritt() { VF_WISCHER_ST.aktiv = false; return VF_WISCHER_ST; }
  function vfWischerTonStop() {}
  function vfWischerOverlayAus() {
    if (VF_WISCHER_ST.cv && VF_WISCHER_ST.cv.parentNode) VF_WISCHER_ST.cv.parentNode.removeChild(VF_WISCHER_ST.cv);
    VF_WISCHER_ST.cv = null; VF_WISCHER_ST.ctx = null;
  }
  function vfWischerCockpitMalen() {
    if (VF_WISCHER_ST.cv) vfWischerOverlayAus();
  }
  function vfWischer3dMalen() {}
  function vfWischerUniform() { return [0, 1, 0, 0]; }

  // ---- Automatische 3D-Windschutzscheiben-Vermessung je Modell beim Laden (in vfGlasTeileAufbereiten) ----
  // Misst aus den echten lokalen 3D-Glasdreiecken (t._glasArt === 0) die exakte Windschutzscheiben-Neigung & -Ebene,
  // damit Regentropfen & G-Kraft-/Wind-Ablaufspuren exakt entlang der Scheibe laufen (nie vor Lenkrad/Armaturenbrett!).
  function vfWischerScheibeMessen(ecken, indizes, glasTeile, meta) {
    if (!ecken || !indizes || !glasTeile || !glasTeile.length || !meta) return null;
    if (meta.motorrad || meta.flugzeug || meta.helikopter) return null;
    let yCarMax = -Infinity;
    for (let i = 1; i < ecken.length; i += 8) if (ecken[i] > yCarMax) yCarMax = ecken[i];
    if (!isFinite(yCarMax) || yCarMax < 0.45) return null;

    const pts = [];
    const midPts = [];
    for (let ti = 0; ti < glasTeile.length; ti++) {
      const t = glasTeile[ti];
      if (t._glasArt !== 0 || !t.indizes) continue;
      const e0 = t.ecke0 || 0, i0 = t.index0 || 0, ni = t.indizes;
      for (let k = 0; k + 2 < ni; k += 3) {
        const va = (e0 + indizes[i0 + k]) * 8;
        const vb = (e0 + indizes[i0 + k + 1]) * 8;
        const vc = (e0 + indizes[i0 + k + 2]) * 8;
        if (va + 2 >= ecken.length || vb + 2 >= ecken.length || vc + 2 >= ecken.length) continue;
        const ax = ecken[va], ay = ecken[va + 1], az = ecken[va + 2];
        const bx = ecken[vb], by = ecken[vb + 1], bz = ecken[vb + 2];
        const cx = ecken[vc], cy = ecken[vc + 1], cz = ecken[vc + 2];
        const xm = (ax + bx + cx) / 3, ym = (ay + by + cy) / 3, zm = (az + bz + cz) / 3;
        if (zm <= -0.15 || ym < yCarMax * 0.34) continue;
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-6) continue;
        nx /= nl; ny /= nl; nz /= nl;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        if (Math.abs(nx) > 0.52 || ny < 0.16 || nz < 0.16) continue;
        pts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        if (Math.abs(xm) < 0.42) midPts.push([ym, zm]);
      }
    }
    if (pts.length < 18) return null;
    const src = midPts.length >= 6 ? midPts : [];
    if (!src.length) {
      for (let i = 0; i < pts.length; i += 3) src.push([pts[i + 1], pts[i + 2]]);
    }
    src.sort((a, b) => a[0] - b[0]);
    const n = src.length;
    const iLo = Math.floor(n * 0.04), iHi = Math.min(n - 1, Math.floor(n * 0.96));
    const yBot = src[iLo][0], yTop = src[iHi][0];
    let zBotS = 0, zBotN = 0, zTopS = 0, zTopN = 0;
    const ySpan = Math.max(0.05, yTop - yBot);
    for (let i = 0; i < n; i++) {
      if (src[i][0] <= yBot + ySpan * 0.14) { zBotS += src[i][1]; zBotN++; }
      if (src[i][0] >= yTop - ySpan * 0.14) { zTopS += src[i][1]; zTopN++; }
    }
    const zBot = zBotN ? zBotS / zBotN : src[iLo][1];
    const zTop = zTopN ? zTopS / zTopN : src[iHi][1];
    const dy = yTop - yBot, dz = zBot - zTop;
    if (dy < 0.16 || dz < 0.10) return null;

    let xAbsMax = 0, zEdgeS = 0, zEdgeN = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const ax = Math.abs(pts[i]), ay = pts[i + 1], az = pts[i + 2];
      if (ax > xAbsMax && ax < 1.05) xAbsMax = ax;
      if (ay <= yBot + ySpan * 0.22 && ax > 0.35) { zEdgeS += az; zEdgeN++; }
    }
    const halfW = Math.max(0.42, Math.min(0.88, xAbsMax > 0.3 ? xAbsMax : 0.62));
    const zEdge = zEdgeN ? zEdgeS / zEdgeN : zBot;
    const curve = Math.max(0.0, Math.min(0.28, (zBot - zEdge) / Math.max(0.16, halfW * halfW * 0.65)));
    const spanH = Math.hypot(dy, dz);
    const rake = Math.atan2(dz, dy);

    const geo = {
      yBot, zBot, yTop, zTop,
      rake: Math.max(0.48, Math.min(1.28, rake)),
      spanH: Math.max(0.36, Math.min(1.22, spanH)),
      halfW,
      curve,
      valid: true,
    };
    meta._wsGeo = geo;
    return geo;
  }

  function vfWischerGeoFuer(M) {
    const mg = M && M.meta && M.meta._wsGeo;
    const d = (M && M.d) || { laenge: 4.4, breite: 1.85, hoehe: 1.28 };
    const hb = M && M.meta && M.meta.haube;
    if (mg && mg.valid) return mg;
    return {
      yBot: Math.min((d.hoehe || 1.25) * 0.64, (hb && hb.hoch) ? (hb.hoch - 0.06) : ((d.hoehe || 1.25) * 0.60)),
      zBot: (hb && hb.vor) ? (hb.vor * 0.72) : ((d.laenge || 4.4) * 0.18),
      rake: 0.96,
      spanH: Math.min(0.90, Math.max(0.56, (d.hoehe || 1.25) * 0.54)),
      halfW: Math.min(0.76, Math.max(0.50, (d.breite || 1.85) * 0.35)),
      curve: 0.09,
      valid: false,
    };
  }

  function vfWischerShaderDaten(M) {
    const G = vfWischerGeoFuer(M || VF.modell);
    return {
      w: [0, 1, 0, 0],
      g1: [G.yBot, G.zBot, G.rake, G.spanH],
      g2: [G.halfW, -1.0, 1.0, G.curve],
    };
  }

  // ---- Fotorealistischer 3D-Scheiben-Regentropfen-GLSL-Baustein (Ultra, Quality & Performance) ----
  // 100 % auf dem echten 3D-Glasmesh (hinter Lenkrad, A-Saeulen, Armaturenbrett & Dachhimmel!),
  // reagiert physisch auf G-Kraefte, Fahrtwind & Seitenwind, klare Durchsicht auch ohne Wischer!
  function vfRegenGlasGlsl(voll) {
    return ''
      + 'vec2 rH2(vec2 p){ vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(q) * 43758.5453); }'
      + 'vec4 wischMaske(vec3 lp, vec3 ln, vec4 uW, vec4 g1, vec4 g2, float nass){ return vec4(1.0, 0.0, 0.0, 0.0); }'
      // Einzelne organische, fotorealistische Wassertropfen-Schicht mit fwidth()-Anti-Aliasing, Tropfen-Birnenform & Halbkugel-Linse!
      + 'vec4 tropfenSchicht(vec2 uv, float scale, float dens, float t, float seed){'
      + ' vec2 g = uv * scale + seed, id = floor(g), f = fract(g) - 0.5;'
      + ' vec2 rn = rH2(id + seed * 3.1); float rn3 = fract(rn.x * 31.7 + rn.y * 17.3);'
      + ' float on = step(1.0 - clamp(dens, 0.0, 0.90), rn3);'
      + ' if (on < 0.5) return vec4(0.0);'
      + ' vec2 c = (rn - 0.5) * 0.64;'
      + ' float szR = fract(rn.y * 19.1 + rn.x * 7.3);'
      + ' float rad = (0.10 + 0.18 * szR * szR) * (0.78 + 0.30 * dens);'
      + ' vec2 d = f - c;'
      + ' d.y *= (d.y > 0.0 ? 0.86 : 1.08);'
      + ' float ang = atan(d.y, d.x);'
      + ' float wob = 1.0 + 0.11 * sin(ang * 2.0 + rn.x * 6.28) + 0.06 * cos(ang * 3.0 - rn.y * 6.28);'
      + ' float rr = length(d) / max(0.02, rad * wob);'
      + ' float aa = max(0.08, fwidth(rr) * 1.15);'
      + ' float m = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.45, rr);'
      + ' float rim = smoothstep(0.68, 0.92, rr) * (1.0 - smoothstep(0.95, 1.05 + aa, rr));'
      + ' float dome = sqrt(max(0.0, 1.0 - min(1.0, rr * rr)));'
      + ' vec2 dn = (d / max(0.02, rad)) * (m * (0.44 + 0.56 * dome));'
      + ' return vec4(dn, m, rim); }'
      // Fotorealistische feine 3-Skalen-Regentropfen (kristallklare 1.0-4.2 mm Perlen + G-Kraft-/Wind-Laeufer, perfekte Streckensicht!)
      + 'vec4 regenGlasOptik(vec3 lp, vec3 ln, float t, vec2 rOff, vec2 rVel, float wWet, float bow, float arcRim, float nass, vec4 g1){'
      + ' vec3 nl = normalize(ln); bool seite = abs(nl.x) > 0.60;'
      + ' float cr = cos(g1.z), sr = sin(g1.z);'
      + ' vec2 uv = seite ? vec2(lp.z, lp.y) : vec2(-lp.x, (lp.y - g1.x) * cr - (lp.z - g1.y) * sr);'
      + ' vec2 vPlane = seite ? vec2(rVel.y, -0.28) : vec2(-rVel.x, -rVel.y);'
      + ' vec2 oPlane = seite ? vec2(rOff.y, -t * 0.24) : vec2(-rOff.x, -rOff.y);'
      + ' float spd = length(vPlane); vec2 dir = spd > 0.08 ? (vPlane / spd) : vec2(0.0, -1.0), perp = vec2(-dir.y, dir.x);'
      + ' float effWet = clamp(wWet * nass, 0.0, 1.0);'
      + ' if (effWet < 0.03) return vec4(0.0);'
      // Frontscheibe etwas luftiger (klare Sicht bei 260 km/h ohne Wischer), Seitenscheiben dichter benetzt
      + ' float frontD = seite ? 1.05 : 0.72;'
      // Schicht 1: Feinste 1.0-1.8 mm Mikro-Perlen
      + ' vec4 s1 = tropfenSchicht(uv - oPlane * 0.012, 255.0, effWet * 0.62 * frontD, t, 1.7);'
      + (voll ? ' vec4 s1b = tropfenSchicht(uv * mat2(0.85, -0.52, 0.52, 0.85) - oPlane * 0.007, 365.0, effWet * 0.52 * frontD, t, 5.3);' : ' vec4 s1b = vec4(0.0);')
      // Schicht 2: Kristallklare 2.2-4.2 mm Tropfenperlen
      + ' vec4 s2 = tropfenSchicht(uv - oPlane * 0.042, 132.0, effWet * 0.48 * frontD, t, 11.4);'
      + (voll ? ' vec4 s2b = tropfenSchicht(uv * mat2(0.92, 0.39, -0.39, 0.92) - oPlane * 0.028, 86.0, effWet * 0.26 * frontD, t, 23.1);' : ' vec4 s2b = vec4(0.0);')
      // Schicht 3: Lebendige G-Kraft-/Wind-Tropfen & feine Ablauf-Spuren
      + ' vec2 fp = vec2(dot(uv, perp), dot(uv, dir) - dot(oPlane, dir));'
      + ' float stretch = mix(46.0, 20.0, clamp(spd * 0.22, 0.0, 1.0));'
      + ' vec2 g3 = vec2(fp.x * 88.0, fp.y * stretch);'
      + ' float crR = fract(sin(floor(g3.x) * 91.7) * 43758.5453); g3.y += crR * 13.7;'
      + ' vec2 id3 = floor(g3), f3 = fract(g3) - 0.5;'
      + ' float wig = sin(fp.y * 56.0 + crR * 6.283) * (0.10 / (1.0 + spd * 0.22));'
      + ' float on3 = step(1.0 - clamp(effWet * 0.42 * frontD, 0.0, 0.58), rH2(id3).x);'
      + ' vec2 dh = vec2((f3.x - wig) * 1.70, (f3.y - 0.24) * 2.55);'
      + ' float r3 = length(dh); float m3 = smoothstep(0.32, 0.13, r3) * on3;'
      + ' float tr3 = smoothstep(0.040, 0.0, abs(f3.x - wig)) * smoothstep(0.22, -0.05, f3.y) * smoothstep(-0.46, 0.14, f3.y) * smoothstep(0.25, 2.5, spd) * 0.50 * on3;'
      + ' vec2 n3 = (perp * dh.x + dir * dh.y) * (m3 * 2.0);'
      + ' vec2 dn = s1.xy * 0.55 + s1b.xy * 0.40 + s2.xy * 1.15 + s2b.xy * 1.35 + n3;'
      + ' float mask = clamp(s1.z * 0.44 + s1b.z * 0.30 + s2.z * 0.85 + s2b.z * 0.94 + m3 + tr3 * 0.58, 0.0, 1.0);'
      + ' float rim = clamp(s1.w * 0.54 + s1b.w * 0.38 + s2.w * 0.94 + s2b.w * 1.0 + m3 * 0.54, 0.0, 1.0);'
      + ' return vec4(dn, mask, rim); }';
  }
