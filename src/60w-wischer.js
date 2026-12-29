  // =========================================================================
  // FOTOREALISTISCHE 3D-SCHEIBENREGENTROPFEN & ORIGINAL-WISCHER-KINEMATIK (v2.1.33)
  // =========================================================================
  // BESTELLT:
  //   - Fotorealistische Regentropfen EXAKT auf dem echten 3D-Cockpit-Glas (nie vor Lenkrad/Armaturenbrett!)
  //   - Automatische 3D-Windschutzscheiben-Vermessung je Fahrzeug fuer exakte Tropfen-Projektion & G-Kraft-/Wind-Fluss
  //   - Animierte ORIGINAL-Scheibenwischer-Teile (keine Prozedural-Platzhalter!) ueber 3-DOF-Scheibenkruemmungs-Kinematik
  //     (Prototyp zuerst am Boxer 992 GT3 R: EXT_Mechanics_1 Arm + EXT_Mechanics_0 Blatt, freigegeben vor Ausrollung).

  const VF_WISCHER_ST = {
    autoId: '',
    profil: null,
    aktiv: false,
    wischAktiv: 0,       // 0..1 weiches Ein-/Ausblenden der Wischmaske
    phase: 0,            // 0..2*PI Zyklus (0 = Mitte/Park -> links -> rechts -> Mitte)
    winkel: 0,           // aktueller Schwenkwinkel phi in Radiant (inkl. Aero-Flattern & G-Flex)
    basisWinkel: 0,      // reiner Kurbelwinkel ohne Flattern
    prevWinkel: 0,
    dir: -1,             // -1 nach links (Fahrer, +x), +1 nach rechts (Beifahrer, -x)
    omega: 0,            // rad/s
    flutter: 0,          // rad (Fahrtwind-Flattern bei hohem Tempo)
    aeroLift: 0,         // rad (minimale aerodynamische Blatt-Entlastung > 160 km/h)
    bladeFlex: 0,        // rad (G-Kraft-/Lenk-Traegheitsauslenkung)
    bladeFlexVel: 0,
    lipFlip: 0,          // rad (Gummilippen-Umkehrkippung +/-4.5 deg)
    pauseT: 0,
    t: 0,
    prevLenk: 0,
    umkehrKlick: 0,
    // Aktuelle 3D-Ergebnisse in Auto-Lokalkoordinaten (null wenn geparkt / nicht vorhanden)
    matArm: null,
    matBlatt: null,
    angBlade: 0,         // exakter Polarwinkel der echten Gummilippe im Scheiben-UV
    angMin: -0.82,
    angMax: 0.82,
    rMin: 0.25,
    rMax: 0.87,
    puvY: -0.25,
    // Test-/Verifikations-Hook (normalerweise null): erzwingt exakten Winkel phi (Grad) + Richtung
    testPhiDeg: null,
    testDir: null,
    cv: null, ctx: null,
    ton: null,
    lastAt: 0,
  };

  // ---- 3D-Vektor- & Rotations-Helfer fuer die 3-DOF-Wischerkinematik (alloc-arm, exakt) ----
  function vwSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vwAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vwDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vwCross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function vwNorm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  // 3x3 Rodrigues-Rotation (zeilenweise [r00,r01,r02, r10,r11,r12, r20,r21,r22])
  function vwRodrigues(ax, ang) {
    const u = vwNorm(ax), x = u[0], y = u[1], z = u[2];
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [
      t * x * x + c,     t * x * y - s * z, t * x * z + s * y,
      t * x * y + s * z, t * y * y + c,     t * y * z - s * x,
      t * x * z - s * y, t * y * z + s * x, t * z * z + c,
    ];
  }
  function vwMul3(A, B) {
    return [
      A[0] * B[0] + A[1] * B[3] + A[2] * B[6], A[0] * B[1] + A[1] * B[4] + A[2] * B[7], A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
      A[3] * B[0] + A[4] * B[3] + A[5] * B[6], A[3] * B[1] + A[4] * B[4] + A[5] * B[7], A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
      A[6] * B[0] + A[7] * B[3] + A[8] * B[6], A[6] * B[1] + A[7] * B[4] + A[8] * B[7], A[6] * B[2] + A[7] * B[5] + A[8] * B[8],
    ];
  }
  function vwMul3V(R, v) {
    return [
      R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
      R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
      R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
    ];
  }
  // OpenGL spaltenweise 4x4-Matrix fuer p' = dest + R * (p - src)
  function vwRigidMat4(R, src, dest) {
    const rs = vwMul3V(R, src);
    const tx = dest[0] - rs[0], ty = dest[1] - rs[1], tz = dest[2] - rs[2];
    return [
      R[0], R[3], R[6], 0,
      R[1], R[4], R[7], 0,
      R[2], R[5], R[8], 0,
      tx,   ty,   tz,   1,
    ];
  }

  // Exakte gekruemmte Scheibenflaeche y(x, z) & Normale n(x, z) aus meta.wischer.glasY
  function vwGlasY(w, px, pz) {
    const c = w.glasY, d = pz - (w.glasZ0 || 0.62), x2 = px * px;
    return c[0] + c[1] * d + c[2] * d * d + c[3] * x2 + (c[4] || 0) * x2 * d + (c[5] || 0) * x2 * x2;
  }
  function vwGlasNorm(w, px, pz) {
    const c = w.glasY, d = pz - (w.glasZ0 || 0.62), x2 = px * px;
    const dydx = 2 * c[3] * px + 2 * (c[4] || 0) * px * d + 4 * (c[5] || 0) * x2 * px;
    const dydz = c[1] + 2 * c[2] * d + (c[4] || 0) * x2;
    return vwNorm([-dydx, 1, -dydz]);
  }
  function vwGlasGap(w, pt) {
    const gy = vwGlasY(w, pt[0], pt[2]);
    const n = vwGlasNorm(w, pt[0], pt[2]);
    return (pt[1] - gy) * n[1];
  }

  // Einmalige Vorbereitung der Ruhelage & Scheiben-UV-Referenz fuer ein Modell mit meta.wischer
  function vfWischerProfil(M) {
    const mod = M || (typeof VF !== 'undefined' && VF && VF.modell);
    const meta = mod && mod.meta;
    const w = meta && meta.wischer;
    if (!w || !Array.isArray(w.pivot) || !Array.isArray(w.gelenk) || !Array.isArray(w.glasY)) return null;
    if (w._cache) return w._cache;

    const P = w.pivot, J0 = w.gelenk, Bbot0 = w.unten, Boben0 = w.oben;
    const sAx = vwNorm(w.achse || vwGlasNorm(w, 0, w.glasZ0 || 0.62));
    const armV = vwSub(J0, P);
    const proj = vwDot(armV, sAx);
    const u0 = vwNorm([armV[0] - proj * sAx[0], armV[1] - proj * sAx[1], armV[2] - proj * sAx[2]]);
    const r0 = vwNorm(vwCross(u0, sAx));

    const bu0 = vwNorm(vwSub(Boben0, Bbot0));
    const gnJ0 = vwGlasNorm(w, J0[0], J0[2]);
    const br0 = vwNorm(vwCross(bu0, gnJ0));
    const bn0 = vwNorm(vwCross(br0, bu0));
    // B0^T (zeilenweise: [br0; bu0; bn0])
    const B0T = [
      br0[0], br0[1], br0[2],
      bu0[0], bu0[1], bu0[2],
      bn0[0], bn0[1], bn0[2],
    ];
    const sBot = vwDot(vwSub(Bbot0, J0), bu0);
    const sTop = vwDot(vwSub(Boben0, J0), bu0);
    const lips = Array.isArray(w.lippen) && w.lippen.length ? w.lippen : [Bbot0, J0, Boben0];
    let restMinGap = Infinity;
    for (let i = 0; i < lips.length; i++) {
      const g = vwGlasGap(w, lips[i]);
      if (g < restMinGap) restMinGap = g;
    }
    const deg = Array.isArray(w.winkel) ? w.winkel : [-49, 45];
    const phiMin = deg[0] * Math.PI / 180;
    const phiMax = deg[1] * Math.PI / 180;
    const park = (w.park || 0) * Math.PI / 180;

    const cache = {
      w, P, J0, Bbot0, Boben0, sAx, r0, bu0, B0T, sBot, sTop, lips,
      restMinGap: Math.max(0.0005, restMinGap),
      phiMin, phiMax, park,
      uvInit: false,
      puvY: -0.25, rMin: 0.25, rMax: 0.87, angMin: phiMin, angMax: phiMax,
    };
    w._cache = cache;
    return cache;
  }

  // Loest exakt die 3-DOF-Gelenkkinematik fuer Schwenkwinkel phi (rad), Aero-Lift & Lippen-Kippung:
  //   1. Schwenk um Windlauf-Welle sAx um phi
  //   2. Analytische Arm-Federgelenk-Neigung theta (Newton-Iteration auf 0,1 mm), sodass Gummilippe
  //      exakt buendig auf der 16-cm-gewoelbten Scheibe gleitet (kein Durchstechen, kein Abheben)
  //   3. Blatt-Gelenk R_blade am Arm-Endpunkt J(phi, theta): folgt lokal Scheibentangente + Scheibennormale
  function vfWischerKinematikLoessen(C, phi, aeroLift, lipFlip) {
    const w = C.w, P = C.P, J0 = C.J0, dJP = vwSub(J0, P);
    const Rsw = vwRodrigues(C.sAx, phi);
    const hAx = vwMul3V(Rsw, C.r0);

    // Ziel-Spalt: bei phi=0 exakt Ruhelage (0 Sprung!), im Schwenk sauber +1.4 mm ueber Glas + ggf. winziger Aero-Lift
    const phiFrac = Math.min(1, Math.abs(phi) / 0.22);
    const targetGap = C.restMinGap * (1 - phiFrac) + 0.0014 * phiFrac;

    let theta = 0;
    let Rarm = Rsw, J = vwAdd(P, vwMul3V(Rarm, dJP)), Rblade = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let it = 0; it < 5; it++) {
      Rarm = vwMul3(vwRodrigues(hAx, theta), Rsw);
      J = vwAdd(P, vwMul3V(Rarm, dJP));
      const nJ = vwGlasNorm(w, J[0], J[2]);
      const uInit = vwMul3V(Rarm, C.bu0);
      const udn = vwDot(uInit, nJ);
      const uTan = vwNorm([uInit[0] - udn * nJ[0], uInit[1] - udn * nJ[1], uInit[2] - udn * nJ[2]]);
      const pb = [J[0] + C.sBot * uTan[0], J[1] + C.sBot * uTan[1], J[2] + C.sBot * uTan[2]];
      const pt = [J[0] + C.sTop * uTan[0], J[1] + C.sTop * uTan[1], J[2] + C.sTop * uTan[2]];
      const pbg = [pb[0], vwGlasY(w, pb[0], pb[2]), pb[2]];
      const ptg = [pt[0], vwGlasY(w, pt[0], pt[2]), pt[2]];
      const uNew = vwNorm(vwSub(ptg, pbg));
      const rNew = vwNorm(vwCross(uNew, nJ));
      const nNew = vwNorm(vwCross(rNew, uNew));
      // B1 (Spalten: rNew, uNew, nNew) * B0T
      const B1 = [
        rNew[0], uNew[0], nNew[0],
        rNew[1], uNew[1], nNew[1],
        rNew[2], uNew[2], nNew[2],
      ];
      Rblade = vwMul3(B1, C.B0T);
      let minG = Infinity;
      for (let i = 0; i < C.lips.length; i++) {
        const lp = vwAdd(J, vwMul3V(Rblade, vwSub(C.lips[i], J0)));
        const g = vwGlasGap(w, lp);
        if (g < minG) minG = g;
      }
      const err = minG - targetGap;
      if (Math.abs(err) < 0.00015) break;
      const dJ = vwCross(hAx, vwSub(J, P));
      const dGap = vwDot(dJ, nJ);
      if (Math.abs(dGap) < 1e-5) break;
      theta -= err / dGap;
    }

    // Minimaler Fahrtwind-Auftrieb bei > 160 km/h (hebt Arm/Blatt um max 0.25 deg)
    if (aeroLift) {
      Rarm = vwMul3(vwRodrigues(hAx, theta + aeroLift), Rsw);
      J = vwAdd(P, vwMul3V(Rarm, dJP));
    }
    // Gummilippen-Umkehrkippung (+/-4.5 deg um die Blatt-Laengsachse uNew)
    let RbladeEff = Rblade;
    if (lipFlip) {
      const uAxis = vwMul3V(Rblade, C.bu0);
      RbladeEff = vwMul3(vwRodrigues(uAxis, lipFlip), Rblade);
    }

    const bBot = vwAdd(J, vwMul3V(RbladeEff, vwSub(C.Bbot0, J0)));
    const bTop = vwAdd(J, vwMul3V(RbladeEff, vwSub(C.Boben0, J0)));
    return {
      matArm: vwRigidMat4(Rarm, P, P),
      matBlatt: vwRigidMat4(RbladeEff, J0, J),
      bBot,
      bTop,
      J,
      theta,
    };
  }

  // Exakte Projektion eines 3D-Punktes in das Scheiben-UV-Koordinatensystem des Regen-Shaders
  function vwPunktZuScheibenUv(pt, G) {
    const cr = Math.cos(G.rake), sr = Math.sin(G.rake);
    return [-pt[0], (pt[1] - G.yBot) * cr - (pt[2] - G.zBot) * sr];
  }

  function vwUvBoundsSichern(C, G) {
    if (C.uvInit && C._uvYBot === G.yBot && C._uvRake === G.rake) return;
    C._uvYBot = G.yBot; C._uvRake = G.rake;
    const puv = vwPunktZuScheibenUv(C.P, G);
    C.puvY = puv[1];
    // Berechne exakte Polarwinkel & Radien an beiden Endanschlaegen (phiMin, phiMax)
    const kMin = vfWischerKinematikLoessen(C, C.phiMin, 0, 0);
    const kMax = vfWischerKinematikLoessen(C, C.phiMax, 0, 0);
    const kMid = vfWischerKinematikLoessen(C, 0, 0, 0);
    const rel = (pt) => { const u = vwPunktZuScheibenUv(pt, G); return [u[0], u[1] - C.puvY]; };
    const rMinB = rel(kMid.bBot), rMaxT = rel(kMid.bTop);
    const rLTop = rel(kMin.bTop), rRTop = rel(kMax.bTop);
    const rLMid = rel(kMin.J), rRMid = rel(kMax.J);
    C.rMin = Math.max(0.12, Math.hypot(rMinB[0], rMinB[1]) - 0.015);
    C.rMax = Math.hypot(rMaxT[0], rMaxT[1]) + 0.012;
    C.angMin = Math.atan2(rLTop[0] * 0.65 + rLMid[0] * 0.35, rLTop[1] * 0.65 + rLMid[1] * 0.35);
    C.angMax = Math.atan2(rRTop[0] * 0.65 + rRMid[0] * 0.35, rRTop[1] * 0.65 + rRMid[1] * 0.35);
    C.uvInit = true;
  }

  // ---- Realistischer Nass-Wischer- & Servomotor-Klang (sanft, Tablet-/iOS-sicher) ----
  function vfWischerTonStop() {
    const T = VF_WISCHER_ST.ton;
    if (!T) return;
    try {
      const c = T.ctx, now = c ? c.currentTime : 0;
      if (T.swGain && c) { T.swGain.gain.cancelScheduledValues(now); T.swGain.gain.setTargetAtTime(0, now, 0.04); }
      if (T.moGain && c) { T.moGain.gain.cancelScheduledValues(now); T.moGain.gain.setTargetAtTime(0, now, 0.04); }
    } catch (e) {}
  }

  function vfWischerTonInit() {
    if (typeof audioCtx === 'undefined' || !audioCtx || audioCtx.state !== 'running') return null;
    const prev = VF_WISCHER_ST.ton;
    if (prev && prev.ctx === audioCtx) return prev;
    try {
      const c = audioCtx;
      // 2 s weisses Rauschen als Schleife fuer das feuchte Gummi-auf-Glas-Gleiten
      const len = Math.floor(c.sampleRate * 2);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const r = Math.random() * 2 - 1;
        lp = lp * 0.72 + r * 0.28;
        d[i] = lp * 1.4;
      }
      const noise = c.createBufferSource();
      noise.buffer = buf; noise.loop = true;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 1.6;
      const swGain = c.createGain(); swGain.gain.value = 0;

      // Sanfter GT3-Wischermotor-Servoton (gedaempftes Dreieck + Tiefpass)
      const osc = c.createOscillator();
      osc.type = 'triangle'; osc.frequency.value = 155;
      const moLp = c.createBiquadFilter();
      moLp.type = 'lowpass'; moLp.frequency.value = 340;
      const moGain = c.createGain(); moGain.gain.value = 0;

      const pan = c.createStereoPanner ? c.createStereoPanner() : null;
      const out = (typeof masterGain !== 'undefined' && masterGain) ? masterGain : c.destination;
      noise.connect(bp); bp.connect(swGain);
      osc.connect(moLp); moLp.connect(moGain);
      if (pan) {
        swGain.connect(pan); moGain.connect(pan); pan.connect(out);
      } else {
        swGain.connect(out); moGain.connect(out);
      }
      noise.start(); osc.start();
      const T = { ctx: c, noise, bp, swGain, osc, moLp, moGain, pan, lastClick: 0 };
      VF_WISCHER_ST.ton = T;
      return T;
    } catch (e) {
      return null;
    }
  }

  function vfWischerKlick(T, vol, nass, panVal) {
    if (!T || !T.ctx || vol < 0.004) return;
    const now = T.ctx.currentTime;
    if (now - T.lastClick < 0.22) return;
    T.lastClick = now;
    try {
      const c = T.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      // Etwas dumpfer bei viel Wasser, minimal knackiger bei halbtrockener Scheibe
      const f0 = 115 - 28 * nass;
      o.frequency.setValueAtTime(f0, now);
      o.frequency.exponentialRampToValueAtTime(48, now + 0.048);
      const amp = vol * (0.048 + 0.036 * (1 - nass));
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      o.connect(g);
      if (T.pan) g.connect(T.pan); else g.connect((typeof masterGain !== 'undefined' && masterGain) ? masterGain : c.destination);
      o.start(now); o.stop(now + 0.06);
    } catch (e) {}
  }

  function vfWischerTonSchritt(st, nass, klick) {
    if (typeof soundEnabled === 'undefined' || !soundEnabled || (typeof rennPauseAktiv === 'function' && rennPauseAktiv()) || document.hidden) {
      vfWischerTonStop(); return;
    }
    if (!st.aktiv || nass < 0.025) { vfWischerTonStop(); return; }
    const T = vfWischerTonInit();
    if (!T) return;
    const kam = (typeof vfKameraId === 'function') ? vfKameraId() : 'verfolger';
    const kamF = kam === 'cockpit' ? 1.0 : kam === 'haube' ? 0.52 : 0.18;
    const rVol = (typeof rainVolume === 'number' ? rainVolume : 0.25) / 0.25;
    const vol = Math.min(1.4, Math.max(0, rVol)) * kamF;
    const spd = Math.min(1.3, Math.abs(st.omega) / 3.4);
    const now = T.ctx.currentTime;
    const panVal = Math.max(-0.42, Math.min(0.42, -Math.sin(st.winkel) * 0.42));
    try {
      if (T.pan) T.pan.pan.setTargetAtTime(panVal, now, 0.04);
      // Gummi-Wischgeraeusch: weicher & rauschender bei Starkregen, fein bei Niesel
      const swAmp = vol * (0.018 + 0.030 * (1 - 0.35 * nass)) * Math.pow(spd, 1.15);
      T.bp.frequency.setTargetAtTime(340 + 420 * spd + 140 * (1 - nass), now, 0.05);
      T.bp.Q.setTargetAtTime(1.35 + 0.85 * (1 - nass), now, 0.08);
      T.swGain.gain.setTargetAtTime(swAmp, now, 0.035);
      // GT3-Servomotor-Summen (im Cockpit dezent hoerbar, aussen fast unhoerbar)
      const moAmp = vol * (kam === 'cockpit' ? 0.016 : 0.004) * Math.min(1, spd * 1.25);
      T.osc.frequency.setTargetAtTime(138 + 52 * spd, now, 0.04);
      T.moGain.gain.setTargetAtTime(moAmp, now, 0.035);
      if (klick) vfWischerKlick(T, vol, nass, panVal);
    } catch (e) {}
  }

  // ---- Haupt-Takt je Frame (aufgerufen aus 60d-virtuell.js) ----
  function vfWischerSchritt(dtRoh) {
    const st = VF_WISCHER_ST;
    const mod = (typeof VF !== 'undefined' && VF) ? VF.modell : null;
    const C = vfWischerProfil(mod);
    if (!C || !mod || (VF && (VF.laedt || VF.flieger || VF.heliModell))) {
      st.aktiv = false; st.wischAktiv = 0; st.matArm = null; st.matBlatt = null;
      vfWischerTonStop();
      return st;
    }
    const id = (mod.meta && (mod.meta.kennung || mod.meta.name)) || '';
    if (st.autoId !== id) {
      st.autoId = id; st.profil = C; st.phase = 0; st.winkel = C.park; st.basisWinkel = C.park;
      st.prevWinkel = C.park; st.dir = -1; st.omega = 0; st.flutter = 0; st.aeroLift = 0;
      st.bladeFlex = 0; st.bladeFlexVel = 0; st.lipFlip = 0; st.pauseT = 0; st.wischAktiv = 0;
    }
    const dt = Math.min(0.05, Math.max(0.001, dtRoh || 0.016));
    const pausiert = typeof rennPauseAktiv === 'function' && rennPauseAktiv();
    if (!pausiert) st.t += dt;

    const G = vfWischerGeoFuer(mod);
    vwUvBoundsSichern(C, G);

    const nass = (typeof vfRegenRoh === 'function') ? vfRegenRoh() : 0;
    const schnee = (typeof vfSchneeAktiv === 'function') && vfSchneeAktiv();
    const effNass = schnee ? nass * 0.45 : nass;

    // Deterministischer Test-/Screenshot-Override fuer exakte Winkelpruefung
    if (st.testPhiDeg !== null && isFinite(st.testPhiDeg)) {
      const phiT = st.testPhiDeg * Math.PI / 180;
      st.aktiv = true;
      st.wischAktiv = 1;
      st.basisWinkel = phiT;
      st.winkel = phiT;
      st.dir = (st.testDir === 1 || st.testDir === -1) ? st.testDir : (phiT < 0 ? 1 : -1);
      st.omega = st.dir * 2.4;
      st.lipFlip = st.dir * 0.07;
      const kin = vfWischerKinematikLoessen(C, phiT, 0, st.lipFlip);
      st.matArm = kin.matArm;
      st.matBlatt = kin.matBlatt;
      const uMid = vwPunktZuScheibenUv(kin.J, G);
      const uTop = vwPunktZuScheibenUv(kin.bTop, G);
      st.angBlade = Math.atan2(uTop[0] * 0.65 + uMid[0] * 0.35, (uTop[1] - C.puvY) * 0.65 + (uMid[1] - C.puvY) * 0.35);
      st.angMin = C.angMin; st.angMax = C.angMax; st.rMin = C.rMin; st.rMax = C.rMax; st.puvY = C.puvY;
      return st;
    }

    const sollWischen = effNass >= 0.035;
    const halbSpan = 0.5 * (C.phiMax - C.phiMin);
    const mitte = 0.5 * (C.phiMax + C.phiMin);
    let klick = false;

    if (!pausiert) {
      if (sollWischen) {
        st.aktiv = true;
        st.wischAktiv = Math.min(1, st.wischAktiv + dt * 2.6);
        if (st.pauseT > 0) {
          st.pauseT = Math.max(0, st.pauseT - dt);
          st.omega = 0;
        } else {
          // Realistische GT3-Wischfrequenz: 0.65 Hz (Niesel) .. 1.05 Hz (Mittel) .. 1.44 Hz (Starkregen)
          const hz = 0.62 + 0.82 * Math.pow(Math.min(1, effNass), 0.78);
          const prevPh = st.phase;
          st.phase = (st.phase + dt * hz * Math.PI * 2) % (Math.PI * 2);
          // Natuerliche kurze Intervall-Pause in Parkposition nur bei sehr leichtem Niesel (< 0.16)
          if (effNass < 0.16 && prevPh > Math.PI * 1.5 && st.phase < Math.PI * 0.5) {
            st.phase = 0;
            st.pauseT = 1.4 * (1 - effNass / 0.16);
          }
          // Kurbel-Schwingen-Verlauf: startet bei phase=0 genau auf park (0 deg), sanftes Abbremsen an den A-Saeulen!
          // sin(phase): 0 -> -1 (Fahrer, phiMin) -> 0 -> +1 (Beifahrer, phiMax) -> 0
          const s = -Math.sin(st.phase);
          // Etwas verrundeter Umkehrpunkt wie echter Kurbelantrieb
          const sKurbel = s * (1.0 + 0.055 * (1 - s * s));
          st.basisWinkel = mitte + halbSpan * Math.max(-1, Math.min(1, sKurbel));
        }
      } else if (st.aktiv) {
        // Regen vorbei: sauber in die authentische GT3-Mittel-Parkposition (0 deg) zurueckfahren!
        const diff = C.park - st.basisWinkel;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.4);
        st.basisWinkel += step;
        st.wischAktiv = Math.max(0, st.wischAktiv - dt * 1.4);
        if (Math.abs(C.park - st.basisWinkel) < 0.004) {
          st.basisWinkel = C.park;
          st.winkel = C.park;
          st.prevWinkel = C.park;
          st.phase = 0;
          st.aktiv = false;
          st.omega = 0;
          st.flutter = 0;
          st.aeroLift = 0;
          st.bladeFlex = 0;
          st.bladeFlexVel = 0;
          st.lipFlip = 0;
          st.matArm = null;
          st.matBlatt = null;
          vfWischerTonStop();
          return st;
        }
      } else {
        st.wischAktiv = Math.max(0, st.wischAktiv - dt * 1.8);
        st.matArm = null; st.matBlatt = null;
        vfWischerTonStop();
        return st;
      }

      // Geschwindigkeit, Lenk-Ruck & Querbeschleunigung fuer GT3-Fahrtwind-Flattern & Cockpit-Lenkreaktion
      const pst = (typeof physEngine !== 'undefined' && physEngine && physEngine.state) ? physEngine.state : null;
      const kmh = Math.max(0, (pst && pst.speedKmh) || 0);
      const vNorm = Math.max(0, Math.min(1.35, (kmh - 95) / 175));
      const v2 = vNorm * vNorm;
      const lenk = (typeof VF !== 'undefined' && VF && isFinite(VF.lenkWinkel)) ? VF.lenkWinkel : 0;
      const lenkVel = Math.max(-6, Math.min(6, (lenk - st.prevLenk) / dt));
      st.prevLenk = lenk;
      const latG = Math.max(-3.2, Math.min(3.2, (pst && isFinite(pst.latG) ? pst.latG : (lenk * Math.min(1, kmh / 95) * 1.6))));

      // Aero-Flattern (v^2): im hohen Geschwindigkeitsbereich (va > 150 km/h) spuerbares, authentisches GT3-Wischer-Zittern
      const centerWind = 0.45 + 0.55 * Math.cos(st.basisWinkel * 1.4);
      const buffet = (Math.sin(st.t * 73.0) * 0.52 + Math.sin(st.t * 119.0 + 1.4) * 0.30 + Math.cos(st.t * 41.0 + 0.6) * 0.18);
      const flZ = v2 * centerWind * buffet * 0.022; // ca. +/-0.6..0.9 deg bei 265 km/h
      st.flutter += (flZ - st.flutter) * Math.min(1, dt * 34);
      st.aeroLift = v2 * centerWind * (0.0026 + 0.0018 * Math.abs(buffet)); // max ~+0.30 deg

      // Gedaempftes Feder-Masse-System fuer Lenk- & Querkraft-Auslenkung des langen GT3-Monowischers
      const kraft = (-latG * 0.0115 - lenkVel * 0.0042) * (0.45 + 0.55 * Math.min(1, kmh / 80));
      const acc = (kraft - st.bladeFlex) * 145 - st.bladeFlexVel * 13.5;
      st.bladeFlexVel += acc * dt;
      st.bladeFlex = Math.max(-0.028, Math.min(0.028, st.bladeFlex + st.bladeFlexVel * dt));

      const neuWinkel = Math.max(C.phiMin - 0.012, Math.min(C.phiMax + 0.012, st.basisWinkel + st.flutter + st.bladeFlex));
      const neuOmega = (neuWinkel - st.prevWinkel) / dt;
      const prevDir = st.dir;
      if (Math.abs(neuOmega) > 0.18) {
        st.dir = neuOmega > 0 ? 1 : -1;
        if (st.dir !== prevDir && Math.abs(st.basisWinkel - mitte) > halbSpan * 0.65) klick = true;
      }
      st.omega = st.omega * 0.55 + neuOmega * 0.45;
      st.prevWinkel = neuWinkel;
      st.winkel = neuWinkel;

      // Gummilippen-Umkehrkippung (+/-4.5 deg sanft beim Richtungswechsel)
      const zielFlip = Math.tanh(st.omega * 1.6) * 0.078;
      st.lipFlip += (zielFlip - st.lipFlip) * Math.min(1, dt * 22);
    }

    // Exakte 3-DOF-Matrizen & Scheiben-UV-Wischkante berechnen
    const kin = vfWischerKinematikLoessen(C, st.winkel, st.aeroLift, st.lipFlip);
    st.matArm = kin.matArm;
    st.matBlatt = kin.matBlatt;
    const uMid = vwPunktZuScheibenUv(kin.J, G);
    const uTop = vwPunktZuScheibenUv(kin.bTop, G);
    st.angBlade = Math.atan2(uTop[0] * 0.65 + uMid[0] * 0.35, (uTop[1] - C.puvY) * 0.65 + (uMid[1] - C.puvY) * 0.35);
    st.angMin = C.angMin; st.angMax = C.angMax; st.rMin = C.rMin; st.rMax = C.rMax; st.puvY = C.puvY;

    vfWischerTonSchritt(st, effNass, klick);
    return st;
  }

  // Liefert die fertigen Weltmatrizen { arm, blatt } fuer vfModellMalen & vfModellSchatten (null wenn inaktiv/anderes Auto)
  function vfWischerMatrizen(M, aufbau, vrCockpit) {
    const st = VF_WISCHER_ST;
    if (!M || !M.meta || !M.meta.wischer || !st.matArm || !st.matBlatt) return null;
    if (typeof VF !== 'undefined' && VF && M !== VF.modell) return null;
    if (!st.aktiv && st.testPhiDeg === null) return null;
    // Im Cockpit wird EXT_Windows um 1.022 um (0, 0.58, -0.08) nach aussen skaliert -> Wischer exakt mitfuehren,
    // damit kein Z-Schnitt durch das Wischerblatt entsteht und der Wischer sauber AUSSEN auf dem Glas laeuft!
    const basis = vrCockpit
      ? vfKette(aufbau, vfT(0, 0.58, -0.08), vfS(1.022, 1.022, 1.022), vfT(0, -0.58, 0.08))
      : aufbau;
    return {
      arm: vfMal(basis, st.matArm),
      blatt: vfMal(basis, st.matBlatt),
    };
  }

  function vfWischerOverlayAus() {
    if (VF_WISCHER_ST.cv && VF_WISCHER_ST.cv.parentNode) VF_WISCHER_ST.cv.parentNode.removeChild(VF_WISCHER_ST.cv);
    VF_WISCHER_ST.cv = null; VF_WISCHER_ST.ctx = null;
  }
  function vfWischerCockpitMalen() {
    if (VF_WISCHER_ST.cv) vfWischerOverlayAus();
  }
  function vfWischer3dMalen() {}
  function vfWischerUniform() {
    const st = VF_WISCHER_ST;
    return st.wischAktiv > 0.01 ? [st.angBlade, st.dir, st.angMin, st.angMax] : [0, 1, 0, 0];
  }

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
    const mod = M || (typeof VF !== 'undefined' && VF && VF.modell);
    const G = vfWischerGeoFuer(mod);
    const st = VF_WISCHER_ST;
    const hatW = !!(mod && mod.meta && mod.meta.wischer && st.wischAktiv > 0.01 && (typeof VF === 'undefined' || !VF || mod === VF.modell));
    if (!hatW) {
      return {
        w: [0, 1, 0, 0],
        g1: [G.yBot, G.zBot, G.rake, G.spanH],
        g2: [0, 0.25, 0.87, 0],
      };
    }
    return {
      w: [st.angBlade, st.dir, st.angMin, st.angMax],
      g1: [G.yBot, G.zBot, G.rake, G.spanH],
      g2: [st.puvY, st.rMin, st.rMax, st.wischAktiv],
    };
  }

  // ---- Fotorealistischer 3D-Scheiben-Regentropfen-GLSL-Baustein (Ultra, Quality & Performance) ----
  // 100 % auf dem echten 3D-Glasmesh (hinter Lenkrad, A-Saeulen, Armaturenbrett & Dachhimmel!),
  // reagiert physisch auf G-Kraefte, Fahrtwind & Seitenwind, und loescht Tropfen millimetergenau hinter
  // der echten Gummilippe des animierten 3D-Wischers (C0-stetig ueber beide Umkehrpunkte!).
  function vfRegenGlasGlsl(voll) {
    return ''
      + 'vec2 rH2(vec2 p){ vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(q) * 43758.5453); }'
      + 'vec4 wischMaske(vec3 lp, vec3 ln, vec4 uW, vec4 g1, vec4 g2, float nass){'
      + ' float act = g2.w; if (act < 0.01) return vec4(1.0, 0.0, 0.0, 0.0);'
      + ' vec3 nl = normalize(ln);'
      + ' if (abs(nl.x) > 0.58 || lp.z < 0.14 || nl.y < 0.15) return vec4(1.0, 0.0, 0.0, 0.0);'
      + ' float cr = cos(g1.z), sr = sin(g1.z);'
      + ' vec2 rel = vec2(-lp.x, (lp.y - g1.x) * cr - (lp.z - g1.y) * sr - g2.x);'
      + ' float r = length(rel);'
      + ' float ang = atan(rel.x, max(0.02, rel.y));'
      + ' float aMin = uW.z, aMax = uW.w, span = max(0.2, aMax - aMin);'
      + ' float inR = smoothstep(g2.y - 0.022, g2.y + 0.018, r) * (1.0 - smoothstep(g2.z - 0.016, g2.z + 0.022, r));'
      + ' float inA = smoothstep(aMin - 0.035, aMin + 0.025, ang) * (1.0 - smoothstep(aMax - 0.025, aMax + 0.035, ang));'
      + ' float inSec = inR * inA;'
      // Feiner Wasserwulst am oberen Wischbogen-Rand & an den A-Saeulen-Umkehrkanten
      + ' float rimR = exp(-pow((r - g2.z) / 0.018, 2.0)) * inA;'
      + ' float rimA = (exp(-pow((ang - aMin) / 0.028, 2.0)) + exp(-pow((ang - aMax) / 0.028, 2.0))) * inR;'
      + ' float arcRim = clamp((rimR + rimA * 0.72) * act * nass, 0.0, 1.0);'
      + ' if (inSec < 0.005) return vec4(1.0, 0.0, arcRim, 0.0);'
      // C0-stetiges Tropfen-Alter [0..2] hinter der echten Gummilippe (null Flackern an den Umkehrpunkten!)
      + ' float p = clamp((ang - aMin) / span, 0.0, 1.0);'
      + ' float b = clamp((uW.x - aMin) / span, 0.0, 1.0);'
      + ' float dir = uW.y;'
      + ' float age = dir > 0.0 ? (p <= b ? (b - p) : (p + b)) : (p >= b ? (p - b) : ((1.0 - p) + (1.0 - b)));'
      // Scharfe, glasklare Wischkante exakt an der fuehrenden Gummilippe (ahead > 0.014 = knapp VOR dem Blatt; 0 Tropfen AUF dem Blatt!)
      + ' float ahead = (p - b) * dir;'
      + ' float edge = smoothstep(0.008, 0.022, ahead);'
      + ' float regrow = mix(0.0, 0.22 + 0.68 * nass, smoothstep(0.24, 1.85, age));'
      + ' float bladeClean = 1.0 - smoothstep(-0.020, -0.008, ahead) * (1.0 - smoothstep(0.008, 0.020, ahead));'
      + ' float sweptWet = mix(regrow, max(regrow, 0.34 + 0.62 * nass), edge * smoothstep(0.14, 0.55, age)) * bladeClean;'
      // Bugwelle / geschobener Wasserstreifen strikt VOR der fuehrenden Gummilippe (nie ueber das schwarze Blatt!)
      + ' float bow = smoothstep(0.056, 0.024, ahead) * smoothstep(0.012, 0.022, ahead) * inSec * act * clamp(nass * 1.35, 0.0, 1.0);'
      + ' float wWet = mix(1.0, sweptWet, inSec * act);'
      + ' return vec4(wWet, bow, arcRim, 0.0); }'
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
      + ' float effWet = clamp(wWet * nass + bow * 0.42 + arcRim * 0.32, 0.0, 1.0);'
      + ' if (effWet < 0.025) return vec4(0.0);'
      // Frontscheibe etwas luftiger (klare Sicht bei 260 km/h), Seitenscheiben dichter benetzt
      + ' float frontD = seite ? 1.05 : 0.78;'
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
      // Feiner Bugwellen- & Wischrand-Glanz entlang der bewegten Lippe
      + ' float bowBead = (bow * 0.48 + arcRim * 0.28) * (0.55 + 0.45 * sin(uv.y * 95.0 + uv.x * 60.0));'
      + ' vec2 dn = s1.xy * 0.55 + s1b.xy * 0.40 + s2.xy * 1.15 + s2b.xy * 1.35 + n3 + vec2(bow * 0.55, arcRim * 0.35);'
      + ' float mask = clamp(s1.z * 0.44 + s1b.z * 0.30 + s2.z * 0.85 + s2b.z * 0.94 + m3 + tr3 * 0.58 + bowBead, 0.0, 1.0);'
      + ' float rim = clamp(s1.w * 0.54 + s1b.w * 0.38 + s2.w * 0.94 + s2b.w * 1.0 + m3 * 0.54 + bowBead * 0.85, 0.0, 1.0);'
      + ' return vec4(dn, mask, rim); }';
  }
