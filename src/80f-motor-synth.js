  // =========================================================================
  // DER MOTORKLANG, LIVE GERECHNET (v2.0.9)
  // =========================================================================
  // BESTELLT (22.12.2026): "Danach die Motortöne verbessern."
  //
  // Bisher spielte jeder Motor vier bis sieben Schleifen von zwei Sekunden, per Abspielrate verstimmt und
  // uebereinandergeblendet. Gemessen: die gerechneten Schleifen hatten ueber 2,5 kHz praktisch nichts (-80 dB), die
  // Wiederholung war hoerbar, Teillast war eine Mischung zweier fremder Klaenge, und zwischen den Motoren lagen bis zu
  // 25 dB Lautstaerke. Jetzt entsteht der Klang waehrend der Fahrt, ohne Tondatei:
  //
  //   1. motorSynthKern      laeuft im AudioWorklet (Tonfaden). Jeder Zylinder stoesst zu seinem Zuendwinkel Gas aus;
  //                          Staerke, Schaerfe und Zeitpunkt schwanken von Zuendung zu Zuendung. Dazu Stroemungsrauschen,
  //                          das im Takt der Stoesse atmet, Ansaugen und Ventiltrieb. Zwei Ausgaenge = zwei Auspuffbaenke.
  //   2. motorSynthAntwort   rechnet einmal je Motor die Antwort von Kruemmer, Endrohr, Karosserie und Mikrofon als
  //                          Faltungskern; die Faltung macht der Browser (ConvolverNode).
  //   3. MOTOR_SYNTH         die Motoren als kleine Parametersaetze (Zuendfolge, Drehzahlband, Klangfarbe).
  //
  // Weil Drehzahl und Last direkt in die Zuendungen gehen, gehoeren Schalten (echte Zuendunterbrechung mit Knall),
  // Zwischengas, Begrenzer, Schubblubbern und unrunder Leerlauf zum selben Motor, statt daruebergelegt zu werden.
  //
  // Geeicht ist das an Messwerten (Pegel je Terz, Anteil Ton zu Rauschen, Zeitstruktur), nicht an uebernommenen Aufnahmen.
  // Die alten Schleifen bleiben: als Rueckfall ohne AudioWorklet, fuer die Motorwerkstatt und per Schalter in den Optionen.

  // ---- 1. DER KERN ---------------------------------------------------------------------------------------------
  // In sich geschlossen: der Text dieser Funktion geht in den AudioWorklet, deshalb darf sie nichts von aussen benutzen.
  function motorSynthKern(srAus) {
    const RASTER = 16, TEIL = Math.max(1, Math.round(srAus / 24000)), sr = srAus / TEIL;   // halbe Rate, linear aufgefuellt
    const GN = 4096, GW = 256, AW = 230, MAX = 96, KM = 12;
    // Die Tabellen gelten fuer alle Stimmen und entstehen einmal.
    const T = motorSynthKern.tafeln || (motorSynthKern.tafeln = (() => {
      const tab = () => new Float32Array(GN + 2), t = { G0: tab(), G1: tab(), FL: tab(), AN: tab() }, h = GW / GN;
      // Massenstrom am Auslass: Vorauslass (steil), danach schiebt der Kolben aus. Abgestrahlt wird die Ableitung.
      const strom = (u, a, n) => (u <= 0 ? 0 : Math.pow(u / a, n) * Math.exp(n * (1 - u / a))) + (u > 0 && u < 235 ? 0.22 * Math.pow(Math.sin(Math.PI * u / 235), 2) : 0);
      const rand = (u) => (u > GW - 40 ? 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (u - GW + 40) / 40)) : 1);
      const stoss = (Z, a, n) => { let q = 0; for (let i = 0; i <= GN + 1; i++) { const u = i * h; Z[i] = (strom(u + h, a, n) - strom(u - h, a, n)) / (2 * h) * rand(u); q += Z[i] * Z[i] * h; } q = 1 / Math.sqrt(q); for (let i = 0; i <= GN + 1; i++) Z[i] *= q; };
      stoss(t.G0, 18, 1.5); stoss(t.G1, 34, 2.4);   // scharf (Vollgas) und weich (Teillast)
      for (let i = 0; i <= GN + 1; i++) { t.FL[i] = strom(i * h, 24, 1.6) * rand(i * h); const u = i / GN; t.AN[i] = u < 1 ? Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u) : 0; }
      return t;
    })()), G0 = T.G0, G1 = T.G1, FL = T.FL, AN = T.AN;
    let s = 22222;
    const zu = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }, nor = () => (zu() + zu() + zu() + zu() - 2) * 1.73;
    const K = { P: null, rpm: 1000, rpmZ: 1000, last: 0, lastZ: 0, tc: 0, knallLaut: 1, zuendungen: 0, aussetzer: 0, knaller: 0 };
    // Die laufenden Stoesse als Felder statt Objekte: im Tonfaden darf kein Muell anfallen.
    const eP = new Float64Array(MAX), eA = new Float32Array(MAX), eR = new Float32Array(MAX), eH = new Float32Array(MAX), eB = new Uint8Array(MAX);
    const kA = new Float32Array(KM), kN = new Float64Array(KM), kV = new Float32Array(KM), kT = new Float32Array(KM), kC = new Float32Array(KM), kS = new Float32Array(KM), kWc = new Float32Array(KM), kWs = new Float32Array(KM), kR = new Float32Array(KM), kB = new Uint8Array(KM);
    const feld = () => new Float32Array(RASTER), V0 = feld(), V1 = feld(), E0 = feld(), E1 = feld(), Q = feld(), O0 = feld(), O1 = feld();
    let nE = 0, nK = 0, Z = [], phi = 0, zeit = 0, r1 = 1000, nA = 0, nB = 0, hA = 0, hB = 0, pA = 0, y1 = 0, y2 = 0, tick = 0, dr = 0, dl = 0, tA = 0, tB = 0;
    let schnitt = 0, danach = 0, danachK = 0, gasN = 0, gasL = 0, frisch = 0, warLast = 0, bT = 0, bAus = false, bD = 0, begr = false, pos = RASTER * TEIL, v0 = 0, v1 = 0;
    K.setze = (P) => { K.P = P; Z = P.zyl.map((z) => ({ w: z[0] / 720, b: z[1], g: z[2], d: z[3], h: z[4], naechst: Math.floor(phi) + z[0] / 720 + 1 })); nE = nK = 0; };
    K.samen = (x) => { s = x | 1; };
    K.start = (rpm, last) => { K.rpm = r1 = K.rpmZ = rpm; K.last = K.lastZ = last; };
    // Ein Knall im Auspuff: kurzer Druckstoss, tiefer Nachschwinger des Endrohrs, abklingendes Rauschen. st = 1 ist kraeftig.
    const knall = (st, b, nach) => {
      if (!(st > 0) || !(K.knallLaut > 0)) return;
      K.knaller++;
      const k = nK < KM ? nK++ : 0, w = 6.2832 * K.P.rohr2 * (0.8 + 0.5 * zu()) / sr, d = Math.exp(-1 / (sr * 0.022));
      kA[k] = st * K.knallLaut; kN[k] = zeit + (nach || 0); kV[k] = (50 + 45 * zu()) * 1000 / GW * GN; kT[k] = Math.exp(-1 / (sr * (0.004 + 0.009 * zu())));
      kC[k] = 1; kS[k] = 0; kWc[k] = Math.cos(w) * d; kWs[k] = Math.sin(w) * d; kR[k] = 1; kB[k] = b;
    };
    // Ereignisse vom Fahrzustand: { schnitt: ms, knall } Zuendunterbrechung beim Hochschalten, { gas: ms, last } Zwischengas,
    // { begr } Begrenzer, { tc: 0..1 } Traktionskontrolle, { knall, nach: ms } einzelner Knaller, { knallLaut } Regler.
    K.ereignis = (e) => {
      if (e.schnitt > 0) { schnitt = e.schnitt / 1000; danach = 5; danachK = e.knall || 0; }
      if (e.gas > 0) { gasN = e.gas / 1000; gasL = e.last === undefined ? 0.75 : e.last; }
      if (e.knall > 0 && !(e.schnitt > 0)) knall(e.knall, zu() < 0.5 ? 0 : 1, (e.nach || 0) / 1000);
      if (e.begr !== undefined) { if (!!e.begr !== begr) { bT = 0; bAus = false; } begr = !!e.begr; }
      if (e.tc !== undefined) K.tc = e.tc;
      if (e.knallLaut !== undefined) K.knallLaut = e.knallLaut;
    };
    const block = () => {
      const P = K.P, dt = RASTER / sr, zieh = (x, ziel, tau) => x + (ziel - x) * (1 - Math.exp(-dt / tau));
      const imSchnitt = schnitt > 0, tr = imSchnitt ? 0.022 : 0.008;
      r1 = zieh(r1, K.rpmZ, tr); K.rpm = zieh(K.rpm, r1, tr);
      K.last = zieh(K.last, gasN > 0 ? Math.max(gasL, K.lastZ) : K.lastZ, 0.016); gasN -= dt; schnitt -= dt;
      // u0: 0 = Leerlauf (der Motor zuendet sanft), 1 = Schub (Gas weg bei Drehzahl); die Formel 1 dreht schon im Leerlauf 4200
      const von = P.min * 1.35, x = Math.max(0.02, K.rpm / P.max), l = K.last, leer = (1 - l) * (1 - l), u0 = Math.max(0, Math.min(1, (K.rpm - von) / Math.max(P.max * 0.42 - von, 0.2 * (P.max - P.min)))), schub = u0 * u0 * (3 - 2 * u0);
      if (l > 0.45) warLast = 1; else if (warLast && l < 0.14 && !imSchnitt) { warLast = 0; frisch = schub; }
      frisch *= Math.exp(-dt / 0.9); if (l > 0.3) frisch = 0;
      // Begrenzer: echte Aussetzer im Wechsel, rund 20 je Sekunde, die Drehzahl faellt dabei kurz ab
      if (begr) { bT -= dt; if (bT <= 0) { bAus = !bAus; bT = bAus ? 0.021 + 0.006 * zu() : 0.024 + 0.010 * zu(); if (!bAus) { danach = 2; danachK = P.knall * 0.5 * zu(); } } }
      const zuendAus = imSchnitt || (begr && bAus); bD = zieh(bD, begr && bAus ? -0.03 : 0, 0.016);
      // Leben: Drehzahl und Pegel schwanken langsam (Zufall um 3 Hz), im Leerlauf mehr
      const kd = 1 - Math.exp(-6.28 * 3 * dt), ts = Math.sqrt(2 / kd); dr += ((zu() - 0.5) * ts - dr) * kd; dl += ((zu() - 0.5) * ts - dl) * kd;
      const f0 = K.rpm / 120 * (1 + bD + dr * P.wandern * (1 + 5 * (1 - schub))), dphi = f0 / sr, ende = phi + dphi * RASTER;
      for (let c = 0; c < Z.length; c++) {
        const z = Z[c];
        while (z.naechst <= ende) {
          let a = P.lee * schub + P.leerlauf * (1 - schub), hs = P.hell * (0.3 + 0.7 * l) + z.h, r = 1; a += (1 - a) * Math.pow(l, 0.8);
          if (zuendAus || (K.tc > 0.1 && zu() < K.tc * 0.5)) { a = 0.09; hs = 0; r = 0.3; K.aussetzer++; } else {
            K.zuendungen++;
            // Nach einer Unterbrechung zuendet das liegengebliebene Gemisch: die ersten Stoesse sind haerter, mit Knall.
            if (danach > 0) { danach--; a *= 1.35; hs += 0.35; if (danachK > 0 && zu() < 0.75) { knall(danachK * (0.6 + 0.6 * zu()), z.b, zu() * 0.004); danachK *= 0.45; } }
            // Schub: das Gemisch zuendet verspaetet und unregelmaessig im Auspuff - Blubbern, ab und zu ein Knaller.
            if (l < 0.14 && schub > 0.1) { const p = P.blubb * schub * (0.22 + 0.78 * frisch); if (zu() < p) { const q = zu(); a += (0.18 + 0.75 * q * q) * P.blubb; hs += 0.4; } if (zu() < p * 0.16 * P.knall) knall(P.knall * (0.25 + 0.9 * zu() * zu()) * (0.5 + 0.5 * frisch), z.b, 0); }
          }
          if (nE < MAX) { eP[nE] = z.naechst + z.d * f0 + P.zitter * (1 + 1.5 * (1 - l)) / 720 * nor(); eA[nE] = z.g * a * Math.max(0.05, 1 + (P.streu + P.streuLeer * leer) * nor()); eR[nE] = r * Math.max(0, 1 + 0.35 * nor()); eH[nE] = Math.min(1, Math.max(0, hs)); eB[nE] = z.b; nE++; }
          z.naechst = Math.floor(z.naechst - z.w + 1.5) + z.w;
          if (P.mech) tick = Math.max(tick, P.mech * (0.5 + zu()));
        }
      }
      V0.fill(0); V1.fill(0); E0.fill(0); E1.fill(0); Q.fill(0);
      const S = GN / GW * 720, mitAn = P.ansaug > 0 && l > 0.02, aus = mitAn ? (215 + AW) / 720 : GW / 720, da = dphi * 720 / AW * GN, dq = dphi * S;
      for (let k = 0; k < nE; k++) {
        const u = phi - eP[k];
        if (u >= aus) { nE--; eP[k] = eP[nE]; eA[k] = eA[nE]; eR[k] = eR[nE]; eH[k] = eH[nE]; eB[k] = eB[nE]; k--; continue; }
        const a = eA[k], hh = eH[k], g = a * eR[k], V = eB[k] ? V1 : V0, E = eB[k] ? E1 : E0; let q = u * S;
        if (q < GN) for (let i = 0; i < RASTER; i++, q += dq) { if (q < 0) continue; if (q >= GN) break; const j = q | 0, t = q - j, b = G1[j] + (G1[j + 1] - G1[j]) * t; V[i] += (b + (G0[j] + (G0[j + 1] - G0[j]) * t - b) * hh) * a; E[i] += FL[j] * g; }
        if (mitAn) { let w = (u * 720 - 215) / AW * GN; if (w + da * RASTER > 0) for (let i = 0; i < RASTER; i++, w += da) if (w >= 0 && w < GN) Q[i] += AN[w | 0] * a; }
      }
      // Stroemungsrauschen (Tief- und Hochpass erster Ordnung, vom Gasstrom moduliert), Ansaugschwinger, Ventiltrieb
      const w2 = 6.2832 / sr, fc = P.rauHz * (0.45 + 0.55 * Math.min(1.1, x)) * (0.55 + 0.45 * l), kn = 1 - Math.exp(-w2 * fc), kh = 1 - Math.exp(-w2 * P.rauTief), kp = 1 - Math.exp(-w2 * 3800), kt = Math.exp(-1 / (sr * 0.0005));
      const pg = 1 + dl * P.wogen, am = Math.pow(x, P.wuchs) * pg, ra = P.rau * Math.pow(x, P.rauWuchs) * (0.22 + 0.78 * l) * pg, rg = P.rauGrund;
      const aw = w2 * P.ansHz, ar = Math.exp(-aw / (2 * P.ansQ)), a1 = 2 * ar * Math.cos(aw), a2 = -ar * ar, ag = (1 - ar) * 2 * Math.sin(aw) * 0.13 * P.ansaug * Math.pow(l, 1.3) * am;
      for (let i = 0; i < RASTER; i++) {
        const w0 = zu() * 2 - 1, wb = zu() * 2 - 1;
        nA += (w0 - nA) * kn; nB += (wb - nB) * kn; hA += (nA - hA) * kh; hB += (nB - hB) * kh; tick *= kt; const mA = tick * (w0 - tA) * 0.5, mB = tick * (wb - tB) * 0.5; tA = w0; tB = wb;
        let y = 0; if (mitAn) { y = a1 * y1 + a2 * y2 + ag * Q[i]; y2 = y1; y1 = y; }
        O0[i] = V0[i] * am + (E0[i] + rg) * ra * (nA - hA) + y + mA; O1[i] = V1[i] * am + (E1[i] + rg) * ra * (nB - hB) + y + mB;
        if (nK) {
          pA += (w0 - pA) * kp;
          for (let k = 0; k < nK; k++) {
            const t = zeit + i / sr - kN[k]; if (t < 0) continue;
            const q = t * kV[k], w = kA[k] * ((q < GN ? G0[q | 0] * 1.5 : 0) + 0.16 * kS[k] + 0.55 * pA * Math.min(1, t / 0.0006) * kR[k]), c = kC[k];
            kC[k] = c * kWc[k] - kS[k] * kWs[k]; kS[k] = c * kWs[k] + kS[k] * kWc[k]; kR[k] *= kT[k]; if (kB[k]) O1[i] += w; else O0[i] += w;
          }
        }
      }
      if (!mitAn) y1 = y2 = 0;
      phi = ende; zeit += dt;
      for (let k = 0; k < nK; k++) if (zeit - kN[k] > 0.16) { nK--; for (const F of [kA, kN, kV, kT, kC, kS, kWc, kWs, kR, kB]) F[k] = F[nK]; k--; }
      if (phi > 4096) { phi -= 4096; for (const z of Z) z.naechst -= 4096; for (let k = 0; k < nE; k++) eP[k] -= 4096; }
    };
    K.fuellen = (L, R, n) => {
      for (let i = 0; i < n; i++) {
        if (pos >= RASTER * TEIL) { block(); pos = 0; }
        const j = (pos / TEIL) | 0, t = (pos - j * TEIL + 1) / TEIL, a = O0[j], b = O1[j];
        L[i] = v0 + (a - v0) * t; R[i] = v1 + (b - v1) * t; if (t === 1) { v0 = a; v1 = b; } pos++;
      }
    };
    return K;
  }

  // ---- 2. DIE ANTWORT VON AUSPUFF UND KAROSSERIE ------------------------------------------------------------------
  // Auch diese beiden Funktionen sind in sich geschlossen: sie laufen in einem Web Worker, damit die Fahrt nicht ruckelt.
  function motorSynthFFT(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let l = 2; l <= n; l <<= 1) {
      const w = (inv ? 2 : -2) * Math.PI / l, h = l >> 1;
      for (let k = 0; k < h; k++) { const c = Math.cos(w * k), d = Math.sin(w * k); for (let i = k; i < n; i += l) { const a = re[i + h] * c - im[i + h] * d, b = re[i + h] * d + im[i + h] * c; re[i + h] = re[i] - a; im[i + h] = im[i] - b; re[i] += a; im[i] += b; } }
    }
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  // Gibt { ir: [A->L, A->R, B->L, B->R], pegel } zurueck. `Kern` und `FFT` kommen als Parameter, weil im Worker nichts sonst da ist.
  function motorSynthAntwort(P, sr, Kern, FFT) {
    const N = sr > 60000 ? 32768 : 16384, H = N >> 1, M = Math.round(sr * P.irS); let s = (P.samen || 4711) | 1;
    const zu = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }, nor = () => zu() + zu() + zu() + zu() - 2;
    const k48 = 48000 / sr, lp = (a) => 1 - Math.pow(1 - a, k48);
    // Rohr: Rueckkopplung mit Laufzeit; die zurueckgeworfene Welle ist dunkler als die durchgelassene.
    const rohr = (x, hz, g, a) => { const D = sr / hz, j = Math.floor(D), t = D - j, y = new Float64Array(x.length); let z = 0; for (let i = 0; i < x.length; i++) { const p = i - j >= 0 ? y[i - j] : 0, q = i - j - 1 >= 0 ? y[i - j - 1] : 0; z += (p + (q - p) * t - z) * a; y[i] = x[i] + g * z; } return y; };
    // Je Bank ein Mittenweg und ein Seitenweg: links = Mitte + Seite, rechts = Mitte - Seite. Die Monosumme (Handylautsprecher)
    // ist damit genau der Mittenweg, ohne Kammfilter durch Laufzeiten zwischen den Ohren.
    const wege = [];
    for (let bank = 0; bank < 2; bank++) for (let seite = 0; seite < 2; seite++) {
      const x = new Float64Array(N), t0 = 0.0004 + bank * P.bankMs / 1000, leg = (t, g) => { const i = t * sr, j = Math.floor(i), f = i - j; if (j + 1 < N) { x[j] += g * (1 - f); x[j + 1] += g * f; } };
      if (!seite) leg(t0, 1);
      for (let k = 0; k < (seite ? 9 : P.spiegel); k++) leg(t0 + (seite ? 0.0002 : 0.0009) + 0.011 * Math.pow(zu(), 1.3), (zu() < 0.5 ? -1 : 1) * (seite ? 0.5 * P.breite : P.spiegelG) * Math.exp(-k * 0.16) * (0.5 + 0.5 * zu()));
      const y = rohr(rohr(x, P.rohr1 * (1 + 0.03 * bank) * 2, -P.rohr1G, lp(0.09)), P.rohr2 * (1 - 0.04 * bank), P.rohr2G, lp(0.06));
      // Diffuser Nachhall von Karosserie und Umgebung: Rauschen, Hoehen klingen schneller ab
      let l = 0; for (let i = Math.round(t0 * sr); i < M; i++) { const t = i / sr, r = nor(); l += (r - l) * (0.12 + 0.88 * Math.exp(-t / 0.02)); y[i] += l * P.hall * (seite ? 1.6 : 1) * Math.exp(-6.9 * t / P.hallS) * Math.min(1, t / 0.0015); }
      for (let i = M - 600; i < N; i++) y[i] *= i < M ? 0.5 + 0.5 * Math.cos(Math.PI * (i - M + 600) / 600) : 0;
      wege.push(y);
    }
    // Klangkurve: die auf Terzbreite geglaettete Antwort durch die Zielkurve ersetzen, minimalphasig (Cepstrum)
    const p = new Float64Array(H + 1), kum = new Float64Array(H + 2);
    const spek = wege.map((y, w) => { const re = Float64Array.from(y), im = new Float64Array(N); FFT(re, im); if (!(w & 1)) for (let k = 0; k <= H; k++) p[k] += (re[k] * re[k] + im[k] * im[k]) / 2; return [re, im]; });
    for (let k = 0; k <= H; k++) kum[k + 1] = kum[k] + p[k];
    const Q = P.kurve, ziel = (f) => { if (f <= Q[0][0]) return Q[0][1] + 24 * Math.log2(Math.max(f, 5) / Q[0][0]); for (let i = 1; i < Q.length; i++) if (f <= Q[i][0]) { const t = Math.log(f / Q[i - 1][0]) / Math.log(Q[i][0] / Q[i - 1][0]); return Q[i - 1][1] + (Q[i][1] - Q[i - 1][1]) * (0.5 - 0.5 * Math.cos(Math.PI * t)); } const e = Q[Q.length - 1]; return e[1] - 18 * Math.log2(f / e[0]); };
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k <= H; k++) { const a = Math.max(0, Math.floor(k * 0.86)), b = Math.min(H, Math.max(a + 2, Math.ceil(k * 1.16))), v = (ziel(Math.max(1, k * sr / N)) - 10 * Math.log10((kum[b + 1] - kum[a]) / (b - a + 1) + 1e-9)) * Math.LN10 / 20; re[k] = v; if (k && k < H) re[N - k] = v; }
    FFT(re, im, true); for (let i = 1; i < H; i++) { re[i] *= 2; re[N - i] = 0; } im.fill(0); FFT(re, im);
    for (let k = 0; k < N; k++) { const g = Math.exp(re[k]), w = im[k]; re[k] = g * Math.cos(w); im[k] = g * Math.sin(w); }
    const h = spek.map(([a, b]) => { const x = new Float64Array(N), y = new Float64Array(N); for (let k = 0; k < N; k++) { x[k] = a[k] * re[k] - b[k] * im[k]; y[k] = a[k] * im[k] + b[k] * re[k]; } FFT(x, y, true); const r = new Float32Array(M); for (let i = 0; i < M; i++) r[i] = x[i] * (i > M - 400 ? 0.5 + 0.5 * Math.cos(Math.PI * (i - M + 400) / 400) : 1); return r; });
    // Pegel: 0,3 s Vollgas bei 80 % der Drehzahl rechnen und A-bewertet messen - so klingen alle Motoren gleich laut. Der
    // unbewertete Pegel ist gedeckelt (voll): ein tiefer Vierzylinder wuerde sonst nur noch den Lautsprecher bewegen.
    const K = Kern(sr), L = new Float32Array(N), R = new Float32Array(N), leer = new Float32Array(2048); K.samen(977); K.setze(P); K.start(P.min + 0.8 * (P.max - P.min), 1); K.fuellen(leer, leer, 2048); K.fuellen(L, R, N);
    const sp = (x) => { const a = new Float64Array(N), b = new Float64Array(N); for (let i = 0; i < x.length; i++) a[i] = x[i]; FFT(a, b); return [a, b]; }, fenster = (x) => x.map((v, i) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)));
    const A = sp(fenster(L)), B = sp(fenster(R)), hA = sp(h[0]), hB = sp(h[2]); let e = 0, v = 0;
    for (let k = 1; k < H; k++) { const f2 = Math.pow(k * sr / N, 2), a = 148693636 * f2 * f2 / ((f2 + 424.36) * Math.sqrt((f2 + 11599.29) * (f2 + 544496.41)) * (f2 + 148693636)) * 1.2589; const x = A[0][k] * hA[0][k] - A[1][k] * hA[1][k] + B[0][k] * hB[0][k] - B[1][k] * hB[1][k], y = A[0][k] * hA[1][k] + A[1][k] * hA[0][k] + B[0][k] * hB[1][k] + B[1][k] * hB[0][k]; e += (x * x + y * y) * a * a; v += x * x + y * y; }
    const dB = (q) => 10 * Math.log10(q * 2 / (N * N) / 0.375 + 1e-20), pegel = dB(e), g = Math.pow(10, Math.min(P.laut - pegel, P.voll - dB(v)) / 20), misch = (m, q, v) => m.map((a, i) => (a + v * q[i]) * g);
    return { ir: [misch(h[0], h[1], 1), misch(h[0], h[1], -1), misch(h[2], h[3], -1), misch(h[2], h[3], 1)], pegel };
  }

  // ---- 3. DIE MOTOREN ----------------------------------------------------------------------------------------------
  // Je Motor: Zuendfolge als Folge der Auspuffbaenke (A/B, gleichmaessig ueber 720 Grad), Leerlauf, Begrenzer, Lader,
  // Knallfreude (wie bisher in loops.json) und die Abweichungen vom Grundsatz. Die Zuendfolgen stammen aus
  // tools/engine_synth.py; die Klangfarben sind gewaehlt, nicht gemessen:
  //   hell  Schaerfe der Gasstoesse     rau/rauHz  Stroemungsrauschen     bauch  Hz der tiefen Betonung     hoch  dB in den Hoehen
  //   b2    Anteil der zweiten Bank (kleiner = rauer und tiefer)          gst    Ungleichheit der Zylinder  sl     unrunder Leerlauf
  //   ans   Ansauggeraeusch             me         Ventiltrieb            r1/r2  Resonanz Kruemmer/Endrohr in Hz
  const MOTOR_SYNTH_GRUND = { lee: 0.38, leerlauf: 0.8, streu: 0.12, streuLeer: 0.22, zitter: 0.8, hell: 0.5, wuchs: 0.5, rau: 0.4, rauWuchs: 0.8, rauGrund: 0.25, rauHz: 2000, rauTief: 350,
    wandern: 0.0015, wogen: 0.05, ansaug: 0, ansHz: 240, ansQ: 2.5, mech: 0, blubb: 0.5, knall: 0.6, irS: 0.16, spiegel: 4, spiegelG: 0.18, breite: 0.5, rohr1: 170, rohr1G: 0.35, rohr2: 140, rohr2G: 0.35,
    hall: 0.012, hallS: 0.08, bankMs: 0.6, laut: -15, voll: -9, samen: 4711 };
  const MOTOR_SYNTH_KURVE = [[45, -10], [80, 2], [125, 6], [200, 5], [260, 2], [330, -4], [500, -9], [800, -10], [1500, -11], [3000, -16], [5000, -20], [8000, -25], [12000, -33]];
  const MOTOR_SYNTH = (() => {
    const X1 = 'ABABBABA', X2 = 'ABAABABB', X3 = 'ABBABAAB', FP = 'ABABABAB', V6 = 'ABABAB', V10 = 'ABABABABAB', V12 = 'ABABABABABAB', R4 = 'ABBA', B4 = 'AABB';
    return {
      // GT3 und GT-Rennmotoren
      p992gt3r: [V6, 1200, 8800, 0, 0.55, { hell: 0.8, rau: 0.42, rauHz: 2300, bauch: 165, hoch: 1, b2: 0.7, gst: 0.10, ans: 0.5, ansHz: 300, r1: 244, r2: 165 }],
      m4gt3: [V6, 1300, 7200, 1, 0.61, { hell: 0.45, rau: 0.46, bauch: 142, hoch: -1, b2: 0.72, gst: 0.13, r1: 213, r2: 120 }],
      mustang: [X1, 1200, 7000, 0, 0.57, { bauch: 122, b2: 0.8, gst: 0.13, r1: 141, r2: 118 }],
      mustang2v: [X1, 1200, 8340, 0, 0.55, { hell: 0.58, rau: 0.42, bauch: 126, hoch: 0.5, b2: 0.72, gst: 0.14, r1: 150, r2: 130 }],
      c6r: [X1, 1100, 7200, 0, 0.57, { hell: 0.55, rau: 0.38, bauch: 116, b2: 0.85, gst: 0.12, r1: 156, r2: 112 }],
      c5r: [X1, 1050, 6800, 0, 0.59, { hell: 0.5, rau: 0.42, bauch: 110, hoch: -1, b2: 0.78, gst: 0.14, r1: 167, r2: 104 }],
      z06gt3r: [FP, 1300, 8600, 0, 0.67, { hell: 0.8, rau: 0.35, bauch: 160, hoch: 1, b2: 0.62, gst: 0.09, r1: 250, r2: 165 }],
      amggt3: [X2, 1200, 7700, 0, 0.6, { hell: 0.5, rau: 0.38, bauch: 118, b2: 0.75, gst: 0.13, r1: 172, r2: 122 }],
      amg_gt3: [X2, 1200, 7600, 0, 0.55, { hell: 0.52, bauch: 122, b2: 0.7, gst: 0.14, r1: 172, r2: 128 }],
      amg_gt3_dunkel: [X2, 1200, 7600, 0, 0.75, { hell: 0.35, rau: 0.34, bauch: 106, hoch: -4, b2: 0.65, gst: 0.15, r1: 160, r2: 100 }],
      f296gt3: [V6, 1400, 8000, 1, 0.63, { hell: 0.65, rau: 0.42, bauch: 172, b2: 0.6, gst: 0.09, r1: 278, r2: 170 }],
      huracan: [V10, 1400, 8700, 0, 0.59, { hell: 0.9, rau: 0.26, bauch: 185, hoch: 1, b2: 0.6, gst: 0.09, ans: 0.4, ansHz: 320, r1: 260, r2: 180 }],
      huracan_gt3_evo: [V10, 1400, 8600, 0, 0.45, { hell: 0.9, rau: 0.28, bauch: 178, hoch: 1, b2: 0.55, gst: 0.11, r1: 250, r2: 172 }],
      vantagegt3: [X2, 1200, 7200, 0, 0.65, { hell: 0.4, rau: 0.5, bauch: 120, hoch: -2, b2: 0.75, gst: 0.12, r1: 192, r2: 112 }],
      f1_2026: [V6, 4200, 12500, 1, 0.37, { hell: 0.55, rau: 0.48, rauHz: 2800, bauch: 200, hoch: -1, b2: 0.58, gst: 0.08, r1: 294, r2: 190 }],
      rs5dtm: [R4, 1600, 9500, 1, 0.75, { hell: 0.6, rau: 0.5, rauHz: 2300, bauch: 152, b2: 0.8, gst: 0.12, r1: 300, r2: 150 }],
      impalanascar: [X2, 1000, 9800, 0, 0.63, { hell: 0.75, rau: 0.5, rauHz: 2300, bauch: 130, hoch: 1.5, b2: 0.88, gst: 0.15, streu: 0.15, r1: 167, r2: 150 }],
      // Historische Rennwagen
      gt40: [X2, 900, 6500, 0, 0.54, { hell: 0.6, rau: 0.45, bauch: 124, b2: 0.85, gst: 0.16, sl: 0.3, ans: 0.4, ansHz: 260, me: 0.04, r1: 147, r2: 135 }],
      lolat70: [X3, 1000, 7000, 0, 0.59, { hell: 0.65, rau: 0.45, bauch: 130, hoch: 1, b2: 0.85, gst: 0.15, sl: 0.3, ans: 0.4, ansHz: 270, me: 0.04, r1: 192, r2: 145 }],
      f330p4: [V12, 1400, 8200, 0, 0.6, { hell: 0.85, rau: 0.34, bauch: 188, hoch: 1, b2: 0.65, gst: 0.11, ans: 0.5, ansHz: 330, me: 0.03, r1: 250, r2: 185 }],
      mc12: [V12, 1300, 7800, 0, 0.56, { hell: 0.75, rau: 0.32, bauch: 174, b2: 0.6, gst: 0.10, r1: 227, r2: 168 }],
      listerstorm: [V12, 1100, 8000, 0, 0.6, { hell: 0.65, rau: 0.4, bauch: 150, b2: 0.65, gst: 0.12, r1: 227, r2: 140 }],
      p935k4: [V6, 1200, 8500, 1, 0.51, { hell: 0.45, rau: 0.55, bauch: 140, hoch: -2, b2: 0.75, gst: 0.13, r1: 300, r2: 125 }],
      capri_zakspeed: [R4, 1800, 9500, 1, 0.48, { hell: 0.6, rau: 0.5, bauch: 146, b2: 0.84, gst: 0.13, r1: 300, r2: 145 }],
      // Strassenwagen
      countach: [V12, 900, 7500, 0, 0.54, { hell: 0.7, rau: 0.36, bauch: 164, hoch: -1, b2: 0.6, gst: 0.12, ans: 0.55, ansHz: 300, me: 0.03, r1: 192, r2: 150 }],
      demon: [X3, 750, 6500, 0, 0.48, { hell: 0.45, bauch: 96, hoch: -2, b2: 0.85, gst: 0.15, sl: 0.3, r1: 131, r2: 88 }],
      mustang68: [X2, 700, 6000, 0, 0.47, { hell: 0.4, rau: 0.36, bauch: 100, hoch: -3, b2: 0.85, gst: 0.17, sl: 0.34, me: 0.03, r1: 128, r2: 92 }],
      blazer90: [X3, 650, 5000, 0, 0.39, { hell: 0.3, rau: 0.3, bauch: 95, hoch: -6, b2: 0.85, gst: 0.12, sl: 0.26, me: 0.03, r1: 125, r2: 80 }],
      fordtudor37: [X1, 550, 3800, 0, 0.3, { hell: 0.2, rau: 0.28, bauch: 90, hoch: -7, b2: 0.9, gst: 0.18, sl: 0.34, me: 0.06, r1: 119, r2: 78 }],
      impreza99: [B4, 850, 7500, 1, 0.63, { hell: 0.4, rau: 0.42, bauch: 114, hoch: -2, b2: 0.8, gst: 0.12, bankMs: 2.4, r1: 294, r2: 95 }],
      kaefer1300: [R4, 850, 4200, 0, 0.25, { hell: 0.4, rau: 0.3, bauch: 130, hoch: -4, b2: 0.9, gst: 0.16, sl: 0.32, me: 0.12, r1: 192, r2: 130 }],
      fusca1500: [R4, 850, 7500, 0, 0.12, { hell: 0.48, rau: 0.34, bauch: 130, hoch: -3, b2: 0.88, gst: 0.15, sl: 0.3, me: 0.09, r1: 200, r2: 135 }],
      boxster986: [V6, 850, 6900, 0, 0.34, { hell: 0.45, rau: 0.3, bauch: 150, hoch: -3, b2: 0.76, gst: 0.09, r1: 227, r2: 115 }],
      // Die Autos aus Speed Dreams (nur die Namen; auch ihr Klang ist gerechnet)
      sd_v8gt: [FP, 1300, 9000, 0, 0.45, { hell: 0.85, rau: 0.4, bauch: 168, hoch: 1.5, b2: 0.66, gst: 0.10, r1: 260, r2: 170 }],
      sd_v10: [V10, 1200, 8500, 0, 0.35, { hell: 0.8, rau: 0.28, bauch: 170, b2: 0.6, gst: 0.10, r1: 240, r2: 160 }],
      sd_v8muscle: [X3, 1100, 7500, 0, 0.7, { hell: 0.6, rau: 0.42, bauch: 120, hoch: 0.5, b2: 0.82, gst: 0.14, r1: 160, r2: 125 }],
      sd_v8alt: [X2, 800, 6500, 0, 0.6, { hell: 0.55, rau: 0.42, bauch: 115, hoch: -1, b2: 0.84, gst: 0.16, sl: 0.32, me: 0.03, r1: 147, r2: 115 }],
      sd_v12: [V12, 1000, 8000, 0, 0.35, { hell: 0.75, rau: 0.3, bauch: 170, b2: 0.6, gst: 0.09, r1: 220, r2: 160 }],
      sd_v12weich: [V12, 900, 8400, 0, 0.25, { hell: 0.5, rau: 0.26, bauch: 158, hoch: -3, b2: 0.64, gst: 0.08, r1: 210, r2: 140 }],
      sd_toro: [V12, 1100, 8000, 0, 0.4, { hell: 0.75, rau: 0.34, bauch: 160, b2: 0.58, gst: 0.11, r1: 215, r2: 150 }],
      sd_v5r: [X1, 1000, 6750, 0, 0.5, { hell: 0.55, rau: 0.4, bauch: 113, b2: 0.8, gst: 0.14, r1: 156, r2: 108 }],
      sd_lynx: [V6, 1000, 7200, 0, 0.4, { hell: 0.45, rau: 0.48, bauch: 135, hoch: -2, b2: 0.6, gst: 0.12, r1: 230, r2: 118 }],
      sd_fmc: [X2, 900, 7000, 0, 0.45, { hell: 0.58, rau: 0.45, bauch: 122, b2: 0.85, gst: 0.16, sl: 0.3, ans: 0.35, ansHz: 255, me: 0.04, r1: 150, r2: 130 }],
      sd_boxer: [V6, 1000, 8500, 0, 0.4, { hell: 0.65, rau: 0.38, bauch: 154, b2: 0.7, gst: 0.11, ans: 0.4, ansHz: 290, r1: 235, r2: 150 }],
      sd_boxer_dunkel: [V6, 1000, 8500, 0, 0.4, { hell: 0.48, rau: 0.34, bauch: 134, hoch: -3, b2: 0.64, gst: 0.12, r1: 220, r2: 118 }],
      sd_carson: [V6, 900, 8500, 0, 0.4, { hell: 0.72, rau: 0.45, bauch: 150, hoch: 1, b2: 0.62, gst: 0.13, ans: 0.4, ansHz: 300, r1: 240, r2: 158 }],
      sd_cavallo: [FP, 900, 8500, 0, 0.45, { hell: 0.85, rau: 0.3, bauch: 172, hoch: 1, b2: 0.6, gst: 0.09, r1: 265, r2: 172 }],
      sd_nsx: [V6, 900, 8500, 0, 0.35, { hell: 0.7, rau: 0.3, bauch: 164, b2: 0.6, gst: 0.09, ans: 0.5, ansHz: 310, r1: 245, r2: 150 }],
      sd_spirit: [V6, 900, 8500, 0, 0.35, { hell: 0.6, rau: 0.34, bauch: 150, hoch: -1, b2: 0.66, gst: 0.11, r1: 230, r2: 138 }],
      sd_archer: [V12, 900, 9000, 0, 0.35, { hell: 0.75, rau: 0.36, bauch: 150, b2: 0.55, gst: 0.11, r1: 225, r2: 145 }],
      sd_vortex: [V6, 900, 7000, 0, 0.4, { hell: 0.5, rau: 0.32, bauch: 140, hoch: -2, b2: 0.8, gst: 0.12, r1: 215, r2: 120 }],
      sd_kongei: [X1, 900, 7300, 0, 0.5, { hell: 0.52, rau: 0.42, bauch: 118, hoch: -1, b2: 0.8, gst: 0.13, r1: 165, r2: 112 }],
      // Rallye: jedes Auto mit seinem eigenen Motor statt des Capri-Vierzylinders (nur live gerechnet, keine Schleifen). Leerlauf
      // und Drehzahlende wie in der Fahrphysik (60d4-rallye.js), die Anzeige zeigt damit genau deren Drehzahl.
      ral_yaris: [R4, 1750, 8500, 1, 0.85, { hell: 0.65, rau: 0.52, rauHz: 2400, bauch: 148, hoch: 0.5, b2: 0.82, gst: 0.11, r1: 300, r2: 150 }],       // 1,6 l Turbo mit Umluft-Knallen
      ral_s1: ['AABAB', 1600, 8200, 1, 0.8, { hell: 0.6, rau: 0.5, rauHz: 2300, bauch: 126, b2: 0.78, gst: 0.16, r1: 230, r2: 126 }],                  // 2,1 l Reihen-5 Turbo
      ral_s4: [R4, 1600, 8500, 1, 0.8, { hell: 0.62, rau: 0.56, rauHz: 2500, bauch: 138, hoch: 1, b2: 0.8, gst: 0.13, r1: 270, r2: 140 }],             // 1,8 l, Kompressor und Turbo
      ral_rs200: [R4, 1600, 8400, 1, 0.75, { hell: 0.58, rau: 0.5, bauch: 142, b2: 0.83, gst: 0.12, r1: 285, r2: 146 }],
      ral_205: [R4, 1600, 8300, 1, 0.8, { hell: 0.6, rau: 0.52, rauHz: 2200, bauch: 146, hoch: 0.5, b2: 0.78, gst: 0.13, r1: 295, r2: 152 }],
      ral_delta: [R4, 1450, 7600, 1, 0.7, { hell: 0.5, rau: 0.48, bauch: 128, hoch: -1, b2: 0.82, gst: 0.12, r1: 260, r2: 130 }],
      ral_impreza: [B4, 1450, 7800, 1, 0.7, { hell: 0.45, rau: 0.44, bauch: 114, hoch: -1, b2: 0.78, gst: 0.14, bankMs: 2.6, r1: 240, r2: 98 }],       // Boxer-4 mit ungleich langen Kruemmern
      ral_evo6: [R4, 1450, 7800, 1, 0.85, { hell: 0.56, rau: 0.52, bauch: 126, b2: 0.84, gst: 0.11, r1: 265, r2: 128 }],
      ral_celica: [R4, 1450, 7600, 1, 0.65, { hell: 0.5, rau: 0.46, bauch: 132, hoch: -1, b2: 0.83, gst: 0.11, r1: 255, r2: 134 }],
      ral_cosworth: [R4, 1450, 7700, 1, 0.7, { hell: 0.54, rau: 0.52, bauch: 122, b2: 0.85, gst: 0.14, r1: 248, r2: 124 }],
      ral_wrc: [R4, 1450, 7600, 1, 0.75, { hell: 0.58, rau: 0.5, bauch: 136, b2: 0.82, gst: 0.11, r1: 270, r2: 138 }],
      ral_stratos: [V6, 1300, 8200, 0, 0.5, { hell: 0.72, rau: 0.36, bauch: 158, hoch: 0.5, b2: 0.66, gst: 0.12, sl: 0.3, ans: 0.5, ansHz: 300, me: 0.04, r1: 230, r2: 155 }],   // 2,4 l V6
      ral_bda: [R4, 1300, 8400, 0, 0.5, { hell: 0.78, rau: 0.44, rauHz: 2300, bauch: 152, hoch: 1, b2: 0.88, gst: 0.13, sl: 0.32, ans: 0.4, ansHz: 330, me: 0.05, r1: 210, r2: 150 }],   // 2,0 l Sauger, offene Vergaser
      ral_131: [R4, 1300, 8000, 0, 0.5, { hell: 0.66, rau: 0.42, bauch: 140, b2: 0.86, gst: 0.14, sl: 0.32, ans: 0.34, ansHz: 300, me: 0.05, r1: 200, r2: 140 }],
      ral_e30: [R4, 1300, 8600, 0, 0.5, { hell: 0.8, rau: 0.4, bauch: 156, hoch: 1, b2: 0.84, gst: 0.10, sl: 0.26, ans: 0.4, ansHz: 350, me: 0.03, r1: 225, r2: 156 }],
      ral_911: [V6, 1300, 8000, 0, 0.55, { hell: 0.6, rau: 0.42, bauch: 142, b2: 0.74, gst: 0.13, sl: 0.3, ans: 0.5, ansHz: 270, me: 0.07, r1: 205, r2: 138 }],        // luftgekuehlter Boxer-6
      ral_r5: [R4, 1300, 7800, 1, 0.7, { hell: 0.55, rau: 0.5, bauch: 150, b2: 0.8, gst: 0.14, me: 0.03, r1: 280, r2: 155 }],
      ral_alpine: [R4, 1300, 7800, 0, 0.4, { hell: 0.62, rau: 0.38, bauch: 146, b2: 0.88, gst: 0.15, sl: 0.34, ans: 0.34, ansHz: 310, me: 0.06, r1: 205, r2: 146 }],
      ral_fulvia: ['ABAB', 1300, 8000, 0, 0.4, { hell: 0.6, rau: 0.36, bauch: 136, b2: 0.72, gst: 0.16, sl: 0.34, ans: 0.3, ansHz: 290, me: 0.06, r1: 215, r2: 138 }],  // enger V4
      ral_mini: [R4, 1300, 7800, 0, 0.45, { hell: 0.55, rau: 0.36, bauch: 154, hoch: -1, b2: 0.8, gst: 0.2, sl: 0.36, ans: 0.26, ansHz: 280, me: 0.1, r1: 190, r2: 152 }],
    };
  })();
  // Virtuelle Autos, deren eigener Motor nur live gerechnet da ist oder dort naeher am Vorbild liegt als die Ersatzschleife aus
  // VF_MOTOR_FEST (60d-virtuell.js) und VF_RALLYE_MOTOR (60d4-rallye.js). Mit den alten Schleifen gelten weiter jene.
  const MOTOR_SYNTH_AUTO = { mustanggt3: 'mustang2v', mc12gt1: 'mc12', lynx220: 'sd_lynx', fmccentre04: 'ral_wrc', saxxon: 'ral_wrc',
    rally_yaris: 'ral_yaris', rally_quattro: 'ral_s1', rally_s4: 'ral_s4', rally_rs200: 'ral_rs200', rally_205t16: 'ral_205', rally_delta: 'ral_delta', rally_impreza: 'ral_impreza',
    rally_evo6: 'ral_evo6', rally_celica: 'ral_celica', rally_cosworth: 'ral_cosworth', rally_stratos: 'ral_stratos', rally_escort1800: 'ral_bda', rally_fiat131: 'ral_131',
    rally_e30: 'ral_e30', rally_porsche911: 'ral_911', rally_r5turbo: 'ral_r5', rally_alpine: 'ral_alpine', rally_fulvia: 'ral_fulvia', rally_mini: 'ral_mini' };
  // Der vollstaendige Parametersatz eines Motors (gemerkt), oder null, wenn es keinen gibt (Motorwerkstatt).
  const motorSynthSaetze = Object.create(null);
  function motorSynthSatz(modell) {
    if (motorSynthSaetze[modell]) return motorSynthSaetze[modell];
    const m = Object.prototype.hasOwnProperty.call(MOTOR_SYNTH, modell) ? MOTOR_SYNTH[modell] : null;
    if (!m) return null;
    const [folge, min, max, turbo, knallfreude, w] = m, n = folge.length;
    // Der Zylindercharakter: fest je Motor, gleichmaessig verteilt statt gewuerfelt (sonst haette mancher Motor zufaellig
    // einen fast toten Zylinder). Aus dem Namen gezogen, damit derselbe Motor immer gleich klingt.
    let s = 7; for (let i = 0; i < modell.length; i++) s = (Math.imul(s, 31) + modell.charCodeAt(i)) | 0; s |= 1;
    const zu = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    for (let i = 0; i < 8; i++) zu();
    const reihe = () => { const a = Array.from({ length: n }, (_, i) => (i + 0.5) / n * 2 - 1); for (let i = n - 1; i > 0; i--) { const j = Math.floor(zu() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const g = reihe(), d = reihe(), h = reihe(), gst = w.gst || 0.13;
    const P = Object.assign({}, MOTOR_SYNTH_GRUND, { name: modell, min, max, turbo: !!turbo, blubb: Math.min(0.9, knallfreude * 0.9), knall: knallfreude * 1.1, samen: s,
      leerlauf: Math.min(0.9, 0.9 * Math.sqrt(1000 / min)) });   // ein Rennmotor steht mit hoher Drehzahl, zuendet dabei aber sanft
    for (const [von, nach] of [['hell', 'hell'], ['rau', 'rau'], ['rauHz', 'rauHz'], ['streu', 'streu'], ['sl', 'streuLeer'], ['ans', 'ansaug'], ['ansHz', 'ansHz'], ['me', 'mech'], ['r1', 'rohr1'], ['r2', 'rohr2'], ['bankMs', 'bankMs']]) if (w[von] !== undefined) P[nach] = w[von];
    P.zyl = Array.from(folge, (b, i) => [i * 720 / n, b === 'B' ? 1 : 0, (b === 'B' ? w.b2 || 0.8 : 1) * (1 + gst * 1.6 * g[i]), (d[i] + 1) / 2 * 0.0009, 0.32 * h[i]]);
    // Die tiefe Betonung wandert mit dem Auspuff (bauch), die Hoehen kippen ueber 600 Hz (hoch, voll ab 3 kHz).
    const q = (w.bauch || 140) / 150, hoch = w.hoch || 0;
    P.kurve = MOTOR_SYNTH_KURVE.map(([f, v]) => [f < 400 ? f * q : f, v + (f >= 600 ? hoch * Math.min(1, Math.log2(f / 600) / Math.log2(5)) : 0)]);
    return (motorSynthSaetze[modell] = P);
  }
