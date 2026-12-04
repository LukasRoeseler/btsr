  // ==================================================================================================
  // ULTRA-MATERIAL (v1.7.116, WIP) - Oberflaechen, Zimmerlicht und Abnutzung wie auf einem Foto
  // ==================================================================================================
  // BESTELLT (04.12.2026): "Implement ranks 1-5" der Vorschlagsliste fuer fotorealistische Ultra-Grafik:
  //   1. Licht ueber Weiss (60l-foto.js: Halbfloat-Puffer, Lichthof, Spitzlichter; hier: der Anteil ueber Weiss, ueberK).
  //   2. Das Zimmer in den Spiegelungen: Bahn und Boden lesen die Umgebungskarte (Waende, Fenster, Decke) kastenkorrigiert
  //      (box-projected: der Strahl trifft die Zimmerwand, dann erst die Karte), so liegt das Fensterbild an der richtigen
  //      Stelle im Laminat. Die Fenster sind in der Karte die hellsten blaeulichen Flaechen und werden dort heller gerechnet.
  //   3. Fenster als grosse, weiche Lichtquellen: die Autos bekommen Licht von jedem Fenster (Flaeche, Abstand, Winkel).
  //   4. Abnutzung: Staubkoerner und Fusseln, matte und glaenzende Flecken, auf der Rasenmatte Knickfalten.
  //   5. Normalen- und Rauheitskarten fuer Bahn, Randstein und Boden (aus der Textur abgeleitet: Fugen, Maserung, feines
  //      Korn wie bei gespritztem Kunststoff); Glanz und Spiegelung folgen ihnen.
  // Nur Ultra (Quality-Programm mit ULTRA-Teil, beim Bau der Fahrt entschieden); faellt die Bildraten-Wache auf Stufe 1,
  // schalten die Uniforms das alles ab. Kompiliert der Ultra-Teil nicht, laeuft das Quality-Programm wie bisher.

  // Materialien je Flaeche: Relief (Staerke der Normalen aus der Helligkeit), Rauheit (Grund, Anteil aus dem Glanzkanal),
  // feines Korn der Normalen, Abnutzung.
  const VF_MATERIAL = {
    bahn: { relief: 0.15, rau0: 0.22, rauVar: 0.5, korn: 0.0, abnutz: 1.0 },
    rand: { relief: 0.5, rau0: 0.30, rauVar: 0.4, korn: 0.0, abnutz: 0.6 },
    boden: { relief: 1.6, rau0: 0.28, rauVar: 0.55, korn: 0.02, abnutz: 0.9 },
    rasen: { relief: 1.0, rau0: 0.85, rauVar: 0.1, korn: 0.0, abnutz: 0.35 },
  };
  // Helligkeit der Fenster in der Umgebungskarte und als Licht (mal Himmelsfarbe).
  const VF_FENSTER_LICHT = 1.4, VF_FENSTER_SPIEGEL = 3.0;

  // Normalen (RGB) und Rauheit (A) aus einer RGBA-Textur {w, h, d}: Sobel auf der Helligkeit, Rauheit aus dem Glanzkanal.
  function vfNormalKarteDaten(t, M) {
    // Grosse Texturen auf halber Kantenlaenge (2x2 gemittelt): ein Viertel der Rechenzeit, Relief bleibt gleich stark.
    const st = t.w * t.h > 1 << 20 ? 2 : 1, w = Math.max(1, t.w / st | 0), h = Math.max(1, t.h / st | 0), n = w * h, tw = t.w, td = t.d;
    const L = new Float32Array(n), A = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let l = 0, a = 0;
      for (let yy = 0; yy < st; yy++) for (let xx = 0; xx < st; xx++) { const j = ((y * st + yy) * tw + x * st + xx) * 4; l += td[j] * 0.299 + td[j + 1] * 0.587 + td[j + 2] * 0.114; a += td[j + 3]; }
      L[y * w + x] = l / (255 * st * st); A[y * w + x] = a / (st * st);
    }
    const relief = M.relief / st;
    // Erst glaetten (3er-Kasten waagerecht und senkrecht): das Pixelrauschen der Textur ist kein Relief, es liess den Glanz glitzern.
    const Z = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; Z[i] = (L[i - (x > 0 ? 1 : 0)] + L[i] + L[i + (x < w - 1 ? 1 : 0)]) / 3; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; L[i] = (Z[i - (y > 0 ? w : 0)] + Z[i] + Z[i + (y < h - 1 ? w : 0)]) / 3; }
    const o = new Uint8Array(n * 4);
    let s = 0x2f6b1;
    const zuf = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff - 0.5; };
    const k8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let y = 0; y < h; y++) {
      const ym = (y > 0 ? y - 1 : y) * w, y0 = y * w, yp = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : x, xp = x < w - 1 ? x + 1 : x;
        const gx = (L[ym + xp] + 2 * L[y0 + xp] + L[yp + xp]) - (L[ym + xm] + 2 * L[y0 + xm] + L[yp + xm]);
        const gy = (L[yp + xm] + 2 * L[yp + x] + L[yp + xp]) - (L[ym + xm] + 2 * L[ym + x] + L[ym + xp]);
        const nx = -gx * relief + zuf() * M.korn, ny = -gy * relief + zuf() * M.korn;
        const k = 1 / Math.sqrt(nx * nx + ny * ny + 1), q = (y0 + x) * 4;
        o[q] = k8(nx * k * 0.5 + 0.5); o[q + 1] = k8(ny * k * 0.5 + 0.5); o[q + 2] = k8(k * 0.5 + 0.5);
        o[q + 3] = k8(M.rau0 + M.rauVar * (1 - A[y0 + x] / 255) + zuf() * 0.06);
      }
    }
    return { w, h, d: o };
  }
  // Die drei Karten einer Fahrt (gleiche Wiederholung und Filterung wie die Farbtexturen).
  function vfUltraNormalKarten(gl, art, TB) {
    const t0 = performance.now(), K = {};
    try {
      K.bahn = vfTexturHoch(gl, vfNormalKarteDaten(vfBahnTexturDaten(), VF_MATERIAL.bahn), false, 8, true);
      K.rand = vfTexturHoch(gl, vfNormalKarteDaten(vfRandTexturDaten(), VF_MATERIAL.rand), true, 8, true);
      K.boden = vfTexturHoch(gl, vfNormalKarteDaten(TB, art.art === 'rasen' ? VF_MATERIAL.rasen : VF_MATERIAL.boden), false, 8, true);
    } catch (e) { log('Virtuell: Normalenkarten: ' + e.message, 'warn'); return null; }
    log('Virtuell: Normalenkarten (' + Math.round(performance.now() - t0) + ' ms).', 'info');
    return K;
  }
  // Zimmer als Kasten (Spiegelungen) und die Fenster als Lichtflaechen (Mitte, halbe Breite waagerecht, Normale nach innen).
  function vfUltraRaum(pts, art) {
    const K = vfRaumKasten(pts, art), cm = K.cm;
    const R = { min: [K.x0, -1, K.z0], max: [K.x1, K.H, K.z1], m: new Float32Array(24), t: new Float32Array(24), n: new Float32Array(24), anz: 0, hh: 0, falten: 0 };
    if (!K.zimmer) { R.min = [K.x0 - 3000, -1, K.z0 - 3000]; R.max = [K.x1 + 3000, 3000, K.z1 + 3000]; }   // Leitplanken: weit offen
    if (K.fenster) {
      const F = VF_FENSTER;
      R.hh = (F.oben - F.unten) / 2 * cm;
      for (const [p0, p1, nn] of K.seiten) {
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz);
        if (!(len > 0)) continue;
        for (const tt of VF_FENSTER_T) {
          if (R.anz >= 8) break;
          const i = R.anz * 3, m = len * tt, hb = (F.b / 2 - F.rahmen) * cm;
          R.m[i] = p0[0] + dx / len * m + nn[0] * 0.9; R.m[i + 1] = (F.unten + F.oben) / 2 * cm; R.m[i + 2] = p0[1] + dz / len * m + nn[1] * 0.9;
          R.t[i] = dx / len * hb; R.t[i + 2] = dz / len * hb;
          R.n[i] = nn[0]; R.n[i + 2] = nn[1];
          R.anz++;
        }
      }
    }
    if (art.flock) R.falten = 60 * cm;   // Rasenmatte: Knickfalten alle 60 cm (gerollt geliefert)
    return R;
  }
  // Fensterlicht: Himmelsfarbe linear, nachts dunkel.
  function vfFensterFarbe() {
    const z = vfTz(), h = z.horizont, k = VF_FENSTER_LICHT;
    return [Math.pow(h[0], 2.2) * k, Math.pow(h[1], 2.2) * k, Math.pow(h[2], 2.2) * k];
  }
  // Licht ueber Weiss nur in den Halbfloat-Fotopuffer (8-Bit-Ziele schneiden es ohnehin ab; Spiegelkarte, Rueckspiegel).
  function vfUeberK() { return VF.zielFb && !VF.umwPass && VF.foto && VF.foto.hdr && vfUltraAn() ? 1 : 0; }

  // GLSL: Fenster in der Umgebungskarte erkennen (hell, blaeulich; Waende und Decke sind warm) und heller rechnen.
  const VF_UMW_FENSTER_GLSL = 'vec3 umwLin(vec3 e){ float fe = smoothstep(0.86, 0.97, e.b) * smoothstep(0.02, 0.12, e.b - e.r);'
    + ' return pow(e, vec3(2.2)) * (1.0 + ' + VF_FENSTER_SPIEGEL.toFixed(1) + ' * fe); }';
  function vfUltraFlaecheUniforms() {
    return 'uniform sampler2D nmTx; uniform float nmAn; uniform samplerCube umwU; uniform float umwUAn; uniform HP vec3 boxMin; uniform HP vec3 boxMax;'
      + 'uniform HP vec3 umwOrt; uniform float ueberK; uniform float abnutz; uniform HP float falten;' + VF_UMW_FENSTER_GLSL;
  }
  // Licht der Flaeche (Ultra), ersetzt Grundlicht, Glanz und Relief des Quality-Programms. Davor: t (Textur), glanz;
  // danach wie bisher Lichtbild, Wolken, Naesse, Tonemapping, Schatten.
  function vfUltraFlaecheGlsl(glanzFarbe) {
    const NL = String.fromCharCode(10);
    return ' vec3 V = normalize(vv); HP vec3 P = vec3(vwp.x, 0.0, vwp.y); vec3 n = vec3(0.0, 1.0, 0.0);'
      + ' float rau = 0.45; float gl2 = glanz * t.a; float stb = 0.0;'
      // Ableitungen ausserhalb jeder Verzweigung (in ungleichmaessigen Zweigen undefiniert).
      + ' HP vec3 d1 = dFdx(P); HP vec3 d2 = dFdy(P); HP vec2 u1 = dFdx(vuv); HP vec2 u2 = dFdy(vuv);'
      + ' HP float pxw = max(abs(d1.x) + abs(d2.x), abs(d1.z) + abs(d2.z));'
      // Normalenkarte im Kotangentenraum aus den Ableitungen (keine Tangenten in den Puffern noetig).
      + NL + '#ifdef GL_FRAGMENT_PRECISION_HIGH' + NL
      + ' if (nmAn > 0.5 && vuv.y > -0.5) { vec4 nm = texture2D(nmTx, vuv); rau = nm.a;'
      + '  HP vec3 q2 = cross(d2, n); HP vec3 q1 = cross(n, d1); HP vec3 T = q2 * u1.x + q1 * u2.x; HP vec3 B = q2 * u1.y + q1 * u2.y;'
      + '  HP float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-30)); vec3 m = nm.xyz * 2.0 - 1.0;'
      + '  n = normalize(vec3(T * im) * m.x + vec3(B * im) * m.y + n * m.z);'
      // Toksvig: gemittelte (kurze) Normalen der fernen Mipstufen = rauere Flaeche, sonst glitzert der Glanz.
      + '  rau = clamp(rau + (1.0 - length(m)) * 4.0, 0.0, 1.0); }'
      + NL + '#endif' + NL
      // Abnutzung: matte/glaenzende Flecken, Staubkoerner (7 mm-Raster) und Fusseln (3,6 cm-Raster), je Zelle ein Korn.
      + ' if (abnutz > 0.0) { float fl = rausch(vwp * 0.045) * 0.65 + rausch(vwp * 0.16) * 0.35;'
      + '  rau = clamp(rau + (fl - 0.45) * 0.55 * abnutz, 0.02, 1.0); gl2 *= 1.0 - 0.4 * abnutz * smoothstep(0.5, 0.85, fl);'
      + '  for (int k = 0; k < 2; k++) { float sk = k == 0 ? 1.5 : 0.28; float pr = (k == 0 ? 0.03 : 0.02) * abnutz * (0.5 + fl);'
      + '   HP vec2 g = vwp * sk + float(k) * 31.7; HP vec2 gi = floor(g); vec2 gf = fract(g);'
      + '   float hz = h21(gi); vec2 mp = vec2(h21(gi + 17.3), h21(gi + 41.9)) * 0.7 + 0.15; float rr = (0.05 + 0.12 * h21(gi + 5.1)) * (k == 0 ? 1.0 : 0.55);'
      + '   float aa = pxw * sk; float sp = (1.0 - smoothstep(rr - aa, rr + aa, length(gf - mp))) * step(1.0 - pr, hz) * (1.0 - smoothstep(rr * 0.6, rr * 2.0, aa));'
      + '   stb = max(stb, sp * (k == 0 ? 0.55 : 0.45)); } }'
      // Rasenmatte: Knickfalten quer zur Rollrichtung (schmaler Grat, eine Seite heller, die andere dunkler).
      + ' if (falten > 0.0) { HP float fz = vwp.y / falten; float ph = fract(fz + rausch(vec2(vwp.x * 0.004, floor(fz) * 3.1)) * 0.3) - 0.5;'
      + '  float rd = exp(-ph * ph * 160.0); n = normalize(n + vec3(0.0, 0.0, -sign(ph) * rd * 0.35)); }'
      // Glanz nach Pixelgroesse breiter (Spiegel-Kantenglaettung): ein Pixel deckt in der Ferne viele Millimeter ab.
      + ' rau = clamp(sqrt(rau * rau + min(pxw, 2.0) * 0.35), 0.0, 1.0);'
      + ' vec3 L = vec3(0.35088, 0.90226, 0.25063); float nl = max(dot(n, L), 0.0);'
      + ' vec3 c = pow(t.rgb, vec3(2.2)) * vc * (vec3(0.32, 0.32, 0.34) + 0.85 * nl);'
      + ' float fr = 1.0 - max(dot(n, V), 0.0); float e3 = fr * fr * fr;'
      // Sonnenglanz: enger und heller auf glatten Stellen (ueber Weiss), breiter auf rauen.
      + ' vec3 hs = normalize(L + V); float nh = max(dot(n, hs), 0.0); float ex = mix(260.0, 30.0, rau);'
      + ' c += vec3(1.0, 0.97, 0.92) * pow(nh, ex) * gl2 * 3.0 * (ex / 90.0);'
      + ' c += vec3(1.0, 0.98, 0.95) * pow(nh, 16.0) * gl2 * 0.3;'
      // Zimmer in der Spiegelung (kastenkorrigiert), unscharf nach Rauheit.
      + ' vec3 env = ' + glanzFarbe + ';'
      // Fuer die Spiegelung nur ein Teil der Feinnormalen: die scharfen Fensterkanten der Karte rauschten sonst Pixel fuer Pixel.
      + ' if (umwUAn > 0.5) { vec3 R = reflect(-V, normalize(mix(vec3(0.0, 1.0, 0.0), n, 0.25))); R.y = max(R.y, 0.02); R += vec3(1e-4, 0.0, 1e-4);'
      + '  HP vec3 tA = (boxMax - P) / R; HP vec3 tB = (boxMin - P) / R; HP vec3 tm = max(tA, tB); HP float tt = min(min(tm.x, tm.y), tm.z);'
      + '  HP vec3 D = P + R * tt - umwOrt; env = umwLin(textureCube(umwU, vec3(D), 1.6 + rau * 4.0).rgb); }'
      + ' c += env * gl2 * (e3 * (1.0 - 0.5 * rau) * 0.6 + 0.01);'   // satiniert, nicht nass
      + ' c = mix(c, vec3(0.36, 0.34, 0.31) * (0.32 + 0.85 * nl), stb * 0.8);';
  }
  // Ende des Flaechenprogramms: Tonemapping wie bisher, dazu der Anteil ueber Weiss (nur im Halbfloat-Puffer).
  const VF_ULTRA_FLAECHE_TON = ' vec3 cl = max(c, vec3(0.0)) * belichtung; c = (foto(pow(filmic(cl), vec3(1.0/2.2))) + max(cl - vec3(2.0), vec3(0.0)) * ueberK) * sonne;';

  // Je Bild (vfFlaechenMalen, Quality-Programm mit Ultra-Teil): Umgebungskarte (Einheit 5), Zimmerkasten, Falten.
  function vfUltraFlaecheSetzen(gl, F, u) {
    const an = vfUltraAn(), R = F.raum, U = VF.umw;
    const umw = an && R && U && U.fertig && !VF.umwPass && !U.ultraKaputt ? U.tex : null;
    gl.uniform1f(u.umwUAn, umw ? 1 : 0);
    gl.uniform1i(u.umwU, 5); gl.uniform1i(u.nmTx, 4);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, umw);
    gl.activeTexture(gl.TEXTURE0);
    if (R) {
      gl.uniform3f(u.boxMin, R.min[0], R.min[1], R.min[2]); gl.uniform3f(u.boxMax, R.max[0], R.max[1], R.max[2]);
      const o = (U && U.ort) || [VF.x, 2.2, VF.y];
      gl.uniform3f(u.umwOrt, o[0], o[1], o[2]);
      gl.uniform1f(u.falten, an ? R.falten : 0);
    } else gl.uniform1f(u.falten, 0);
    gl.uniform1f(u.ueberK, vfUeberK());
  }
  // Je Flaeche: Normalenkarte (Einheit 4) und Abnutzung.
  function vfUltraFlaecheTeil(gl, F, u, nm, ab) {
    const an = vfUltraAn() && !!nm;
    gl.uniform1f(u.nmAn, an ? 1 : 0);
    gl.uniform1f(u.abnutz, vfUltraAn() ? ab : 0);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, an ? nm : null);
    gl.activeTexture(gl.TEXTURE0);
  }

  // ---- Autos (Quality-Autoprogramm mit Ultra-Teil) ----
  function vfUltraAutoUniforms() {
    return 'uniform HP vec3 fzM[8]; uniform vec3 fzT[8]; uniform vec3 fzN[8]; uniform HP float fzHH; uniform float fzAnz; uniform vec3 fzFarbe;'
      + 'uniform float ueberK; uniform float umwSchaerfe; varying HP vec3 vwq;' + VF_UMW_FENSTER_GLSL;
  }
  // Weiches Licht der Fenster: Flaeche mal Kosinus an beiden Enden durch (Abstand^2 + Flaeche), je Fenster.
  const VF_ULTRA_AUTO_FENSTER = ' vec3 fzL = vec3(0.0);'
    + ' for (int i = 0; i < 8; i++) { if (float(i) >= fzAnz) break;'
    + '  HP vec3 Lc = fzM[i] - vwq; HP float d2 = dot(Lc, Lc); vec3 Ld = vec3(Lc * inversesqrt(d2));'
    + '  HP float A = 4.0 * length(fzT[i]) * fzHH; HP float ff = A * max(dot(fzN[i], -Ld), 0.0) * max(dot(N, Ld), 0.0) / (d2 + A);'
    + '  fzL += fzFarbe * float(ff); }';
  function vfUltraAutoSetzen(gl, u) {
    const R = VF.flaeche && VF.flaeche.raum, an = vfUltraAn() && R;
    gl.uniform1f(u.fzAnz, an ? R.anz : 0);
    if (an && R.anz) {
      gl.uniform3fv(u.fzM, R.m); gl.uniform3fv(u.fzT, R.t); gl.uniform3fv(u.fzN, R.n); gl.uniform1f(u.fzHH, R.hh);
      const f = vfFensterFarbe(); gl.uniform3f(u.fzFarbe, f[0], f[1], f[2]);
    }
    gl.uniform1f(u.ueberK, vfUeberK());
    gl.uniform1f(u.umwSchaerfe, an ? 0.6 : 1.5);
  }
