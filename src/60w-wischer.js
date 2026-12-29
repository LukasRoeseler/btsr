  // =========================================================================
  // ULTRAREALISTISCHE SCHEIBENWISCHER, WIND-FLATTERN, TROPFEN-WISCHEN & TON (v2.1.24)
  // =========================================================================
  // BESTELLT: "Baue fuer Regen bei allen Autos ultrarealistische Scheibenwischer und dazu
  // passende Sounds ein. Bei hohen Geschwindigkeiten sollten sie vom Wind wackeln (va bei GT3
  // Autos und in der Cockpitansicht aufs Lenken reagieren), sie sollten die virtuellen
  // Regentropfen akkurat wegschieben."
  //
  // Architektur:
  //   1. Pro Fahrzeug passendes Wischer-Layout (vfWischerProfil):
  //      - GT3 / GTE / DTM / LMH / Prototypen: zentraler Renn-Monowischer (stehend/leicht angewinkelt,
  //        markantes Aero-Flattern bei > 90 km/h & seitliches Flexen durch Lenk-G-Kraefte!).
  //      - Strassenwagen / MPV (FMC B-Max) / Supercars / Rallye / Klassiker: synchronisierte Doppelwischer
  //        (bzw. gegenlaeufige Schmetterlingswischer beim B-Max!).
  //      - Offene Formelwagen (F1), Motorraeder, Flugzeuge & Helis: automatisch deaktiviert.
  //   2. Physikalischer Wischerzustand (vfWischerSchritt):
  //      - Automatische Regen-Aktivierung (Intervall bei Niesel, mittel bei Regen, schnell bei Starkregen)
  //      - Mehrstimmiges aerodynamisches Wind-Flattern (Vortex-Shedding ~11 Hz + ~23 Hz proportional v^2)
  //      - Elastische Traegheits-Auslenkung auf Lenkeinschlag & Querbeschleunigung im Cockpit!
  //   3. Exaktes Wegschieben virtueller Regentropfen:
  //      - 340+ physikalische Cockpit-Frontscheibentropfen (G-Kraefte + Fahrtwind + Seitenwind + Schlieren)
  //      - Jeder Tropfen im ueberstrichenen Bogen [prevWinkel..winkel] wird physisch an der Gummilippe
  //        mitgeschoben (Bugwelle/Wasserfilm am Blatt) und dahinter kristallklar weggewischt!
  //      - Zusaetzlich Shader-Uniform uWischer fuer die 3D-Scheibe in 60s-ultra-auto.js!
  //   4. 3D-Aussenwischer in WebGL (sichtbar auf allen geschlossenen Autos von aussen) +
  //      prozeduraler WebAudio-Wischerton (DC-Servomotor + Gummilippen-Wischen + Trocken-Rubbeln + Umkehr-Klack).

  const VF_WISCHER_OHNE = /^(formel26|ferrarisf26|spider|hubschrauber|rcheli_|rcdrohne|rcflug|cb400_)/;
  const VF_WISCHER_MONO = /^(p992gt3r|mustanggt3|audirs5|mc12gt1|bmwm4gt3|ferrari296gt3|corvettec6r|corvettec7|ferrari499p|amggt3evo|corvettec8r|vantagegte|audir8lms|huracangt3|porsche917k|ferrari412p|ferrari512bb|lolat70|capri_gr5|v5r|fmcgt4|boxer96|carson96|archerr9|vortexgt|kongei|amggt|gt3)$/;
  const VF_WISCHER_OPPOSED = /^(fmc_bmax)$/;

  function vfWischerProfil(autoId) {
    const id = autoId || (typeof vfAutoWahl === 'function' ? vfAutoWahl() : '');
    if (!id || VF_WISCHER_OHNE.test(id) || (typeof vfIstMotorrad === 'function' && vfIstMotorrad(id))
      || (typeof vfIstLuftId === 'function' && vfIstLuftId(id))) {
      return null;
    }
    if (VF_WISCHER_MONO.test(id)) {
      // GT3 / GTE / Prototyp: Einzel-Zentral-Monowischer auf der Windschutzscheiben-Unterkante (cowl y=0.58)
      return {
        typ: 'mono',
        gt3: true,
        parkWinkel: 0.24,      // ~14 Grad rechts von senkrecht (echter GT3-Look!)
        minWinkel: -1.12,      // ~-64 Grad links
        maxWinkel: 1.12,       // ~+64 Grad rechts
        pivots: [{ x: 0.50, y: 0.575, rMin: 0.04, rMax: 0.455, seite: 0 }],
        flutterMul: 1.45,
        gFlexMul: 1.40,
        motorLaut: 1.15,
      };
    }
    if (VF_WISCHER_OPPOSED.test(id)) {
      // 2013 FMC B-Max: gegenlaeufige Schmetterlings-Frontscheibenwischer sauber innerhalb der A-Saeulen ueber dem Armaturenbrett!
      return {
        typ: 'opposed',
        gt3: false,
        parkWinkel: 0.08,
        minWinkel: 0.08,
        maxWinkel: 1.20,
        pivots: [
          { x: 0.30, y: 0.560, rMin: 0.03, rMax: 0.36, seite: -1 },
          { x: 0.70, y: 0.560, rMin: 0.03, rMax: 0.36, seite:  1 },
        ],
        flutterMul: 0.65,
        gFlexMul: 0.72,
        motorLaut: 0.78,
      };
    }
    // Standard Strassenwagen / Rallye / Klassiker: synchronisierte Doppelwischer auf der Scheiben-Unterkante
    return {
      typ: 'dual',
      gt3: false,
      parkWinkel: 1.24,        // unten rechts geparkt
      minWinkel: -0.92,
      maxWinkel: 1.24,
      pivots: [
        { x: 0.30, y: 0.580, rMin: 0.04, rMax: 0.43, seite: 0 },
        { x: 0.64, y: 0.580, rMin: 0.04, rMax: 0.42, seite: 0 },
      ],
      flutterMul: 0.82,
      gFlexMul: 0.85,
      motorLaut: 0.88,
    };
  }

  const VF_WISCHER_ST = {
    autoId: '',
    profil: null,
    aktiv: false,
    phase: 0,                  // 0..2*PI (0..PI Hinlauf, PI..2*PI Ruecklauf)
    winkel: 0.24,
    prevWinkel: 0.24,
    omega: 0,                  // rad/s Winkelgeschwindigkeit
    flutter: 0,                // rad hochfrequentes Wind-Flattern
    bladeFlex: 0,              // rad seitliches Flexen durch Lenk-G & Fahrtwind
    bladeFlexVel: 0,
    pauseT: 0,                 // Intervall-Pause bei leichtem Nieselregen
    t: 0,
    prevLenk: 0,
    umkehrKlick: 0,            // 0..1 Impuls an den Wendepunkten
    tropfen: null,             // Cockpit-Regentropfen-Pool (340 Tropfen)
    cv: null, ctx: null,
    ton: null,
    mesh: null,                // WebGL-3D-Wischermesh fuer Aussenansichten
    lastAt: 0,
  };

  function vfWischerTropfenInit() {
    const N = 340, arr = new Array(N);
    for (let i = 0; i < N; i++) {
      arr[i] = {
        x: 0.08 + Math.random() * 0.84,
        y: 0.08 + Math.random() * 0.50,
        r: 1.1 + Math.random() * 2.8,
        vx: 0, vy: 0,
        leben: Math.random(),
        schliere: 0,
        wischAlter: 1.0,       // 0 = frisch weggewischt, waechst langsam im Regen
        amBlatt: 0,            // >0 wenn gerade von Gummilippe geschoben
      };
    }
    return arr;
  }

  // ---- Physikalischer Schritt fuer Wischerbewegung, Wind-Flattern & Lenk-G-Reaktion ----
  function vfWischerSchritt(dtIn) {
    const jetzt = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, dtIn !== undefined ? dtIn : (VF_WISCHER_ST.lastAt ? (jetzt - VF_WISCHER_ST.lastAt) * 0.001 : 0.016)));
    VF_WISCHER_ST.lastAt = jetzt;
    VF_WISCHER_ST.t += dt;

    const id = typeof vfAutoWahl === 'function' ? vfAutoWahl() : '';
    if (id !== VF_WISCHER_ST.autoId) {
      VF_WISCHER_ST.autoId = id;
      VF_WISCHER_ST.profil = vfWischerProfil(id);
      if (VF_WISCHER_ST.profil) {
        VF_WISCHER_ST.winkel = VF_WISCHER_ST.profil.parkWinkel;
        VF_WISCHER_ST.prevWinkel = VF_WISCHER_ST.profil.parkWinkel;
      }
      VF_WISCHER_ST.phase = 0;
      VF_WISCHER_ST.pauseT = 0;
      VF_WISCHER_ST.bladeFlex = 0;
      VF_WISCHER_ST.bladeFlexVel = 0;
    }
    const P = VF_WISCHER_ST.profil;
    if (!P) {
      VF_WISCHER_ST.aktiv = false;
      vfWischerTonStop();
      return VF_WISCHER_ST;
    }

    const regen = (typeof vfRegenStaerke === 'function' ? vfRegenStaerke() : 0);
    const schnee = (typeof vfSchneeAktiv === 'function' && vfSchneeAktiv());
    const nass = schnee ? regen * 0.55 : regen;
    const st = (typeof physEngine !== 'undefined' && physEngine && physEngine.state) ? physEngine.state : null;
    const sc = (typeof REAL_SCALE === 'number' && REAL_SCALE > 0) ? REAL_SCALE : 1;
    const vMs = Math.max(0, Math.min(100, VF.dp ? Math.abs(VF.dp.vx || 0) : (st ? Math.abs(st.speedKmh || 0) * sc / 3.6 : 0)));
    const kmh = vMs * 3.6;
    const gLat = Math.max(-3.0, Math.min(3.0, (typeof VF.ay === 'number' && Math.abs(VF.ay) > 1e-4) ? (VF.ay / 9.81) : ((st && st.gLat) || 0) * 1.5));
    const gLong = Math.max(-2.8, Math.min(2.0, (typeof VF.ax === 'number' && Math.abs(VF.ax) > 1e-4) ? (VF.ax / 9.81) : ((st && st.gLong) || 0) * 1.4));
    const lenkNow = (typeof VF !== 'undefined' && typeof VF.lenkWinkel === 'number') ? VF.lenkWinkel : 0;
    const lenkRate = Math.max(-4.5, Math.min(4.5, (lenkNow - VF_WISCHER_ST.prevLenk) / dt));
    VF_WISCHER_ST.prevLenk = lenkNow;

    // 1. Hochgeschwindigkeits-Wind-Flattern (Vortex-Shedding proportional v^2 ab ~75 km/h; besonders markant bei GT3!)
    const aeroNorm = Math.max(0, (kmh - 70) / 190);
    const aeroSq = Math.min(2.2, aeroNorm * aeroNorm);
    const t = VF_WISCHER_ST.t;
    const boe = 0.65 + 0.35 * Math.sin(t * 2.7) * Math.cos(t * 4.3);
    const flutterRoh = (Math.sin(t * 71.0) * 0.58 + Math.sin(t * 143.0 + 1.1) * 0.32 + Math.sin(t * 29.0 + 2.4) * 0.25) * aeroSq * boe;
    VF_WISCHER_ST.flutter = flutterRoh * 0.026 * P.flutterMul;

    // 2. Lenk- & Quer-G-Reaktion des Wischerarms (Feder-Daempfer-System im Cockpit spuerbar!)
    const gZiel = (gLat * 0.024 + lenkRate * 0.016) * P.gFlexMul * (0.45 + 0.65 * Math.min(1.4, aeroNorm + 0.35));
    const fAcc = 140 * (gZiel - VF_WISCHER_ST.bladeFlex) - 16 * VF_WISCHER_ST.bladeFlexVel;
    VF_WISCHER_ST.bladeFlexVel += fAcc * dt;
    VF_WISCHER_ST.bladeFlex = Math.max(-0.085, Math.min(0.085, VF_WISCHER_ST.bladeFlex + VF_WISCHER_ST.bladeFlexVel * dt));

    // 3. Wisch-Zyklus (Intervall / Normal / Schnell je nach Regenstaerke, sauberes Parken im Trockenen)
    VF_WISCHER_ST.prevWinkel = VF_WISCHER_ST.winkel;
    VF_WISCHER_ST.umkehrKlick = 0;
    const sollLaufen = nass >= 0.035;
    if (sollLaufen) {
      VF_WISCHER_ST.aktiv = true;
      if (VF_WISCHER_ST.pauseT > 0) {
        VF_WISCHER_ST.pauseT = Math.max(0, VF_WISCHER_ST.pauseT - dt);
        VF_WISCHER_ST.omega = 0;
      } else {
        // Wischfrequenz: 0.62 Hz bei leichtem Regen -> 1.48 Hz bei Wolkenbruch!
        const freqHz = 0.62 + 0.86 * Math.min(1, nass * 1.15);
        const altPhase = VF_WISCHER_ST.phase;
        VF_WISCHER_ST.phase += freqHz * Math.PI * 2 * dt;
        // Wendepunkt-Erkennung fuer realistisches Umkehr-Klack-Geraeusch
        if (altPhase < Math.PI && VF_WISCHER_ST.phase >= Math.PI) VF_WISCHER_ST.umkehrKlick = 1.0;
        if (VF_WISCHER_ST.phase >= Math.PI * 2) {
          VF_WISCHER_ST.phase -= Math.PI * 2;
          VF_WISCHER_ST.umkehrKlick = 1.0;
          // Intervallpause nur bei leichtem Nieselregen (< 0.28)
          if (nass < 0.28) VF_WISCHER_ST.pauseT = (0.28 - nass) * 6.5;
        }
        // Weiche sinusfoermige Kurbelkinematik (realistischer E-Motor-Kurbeltrieb!)
        const s01 = 0.5 - 0.5 * Math.cos(VF_WISCHER_ST.phase);
        const wSpan = P.maxWinkel - P.minWinkel;
        let wBasis;
        if (P.typ === 'mono') {
          // Zentraler GT3-Wischer fegt ueber die volle Scheibe von -66 bis +66 Grad
          wBasis = P.minWinkel + wSpan * s01;
        } else if (P.typ === 'opposed') {
          wBasis = P.minWinkel + wSpan * s01;
        } else {
          // Doppelwischer von rechts geparkt (maxWinkel) nach links (minWinkel) und zurueck
          wBasis = P.maxWinkel - wSpan * s01;
        }
        VF_WISCHER_ST.winkel = wBasis;
        VF_WISCHER_ST.omega = (VF_WISCHER_ST.winkel - VF_WISCHER_ST.prevWinkel) / dt;
      }
    } else if (VF_WISCHER_ST.aktiv) {
      // Sauber in Parkposition zurueckfahren!
      const diff = P.parkWinkel - VF_WISCHER_ST.winkel;
      const schritt = 2.6 * dt;
      if (Math.abs(diff) <= schritt) {
        VF_WISCHER_ST.winkel = P.parkWinkel;
        VF_WISCHER_ST.aktiv = false;
        VF_WISCHER_ST.omega = 0;
        VF_WISCHER_ST.phase = 0;
      } else {
        VF_WISCHER_ST.winkel += Math.sign(diff) * schritt;
        VF_WISCHER_ST.omega = Math.sign(diff) * 2.6;
      }
    } else {
      VF_WISCHER_ST.winkel = P.parkWinkel;
      VF_WISCHER_ST.omega = 0;
    }

    // 4. Cockpit-Regentropfen integrieren & durch Wischerblatt akkurat wegschieben!
    const inCockpit = (typeof vfKameraId === 'function' && vfKameraId() === 'cockpit');
    if (nass >= 0.02 || VF_WISCHER_ST.aktiv) {
      if (!VF_WISCHER_ST.tropfen) VF_WISCHER_ST.tropfen = vfWischerTropfenInit();
      const tr = VF_WISCHER_ST.tropfen;
      const wnd = typeof vfUmgebungsWind === 'function' ? vfUmgebungsWind(t) : [2.5, 1.5];
      const hr = (VF.h || 0) * Math.PI / 180;
      const seitenWind = (-wnd[0] * Math.cos(hr) - wnd[1] * Math.sin(hr)) * 0.015;
      // Fahrtwind schiebt Tropfen die geneigte Scheibe HOCH (-y auf Canvas!), Schwerkraft nach UNTEN (+y),
      // Quer-G (Rechtskurve gLat > 0) drueckt Tropfen nach LINKS (-x auf Canvas)!
      const luftHoch = Math.min(1.65, (kmh * kmh) / 14500);
      const axForce = -gLat * 0.42 + seitenWind;
      const ayForce = 0.16 - luftHoch * 0.95 + Math.max(0, -gLong) * 0.32;

      const wAlt = VF_WISCHER_ST.prevWinkel + VF_WISCHER_ST.bladeFlex;
      const wNeu = VF_WISCHER_ST.winkel + VF_WISCHER_ST.bladeFlex + VF_WISCHER_ST.flutter;
      const bewegt = Math.abs(wNeu - wAlt) > 0.0025;
      const wMin = Math.min(wAlt, wNeu) - 0.035, wMax = Math.max(wAlt, wNeu) + 0.035;
      const dirSign = wNeu >= wAlt ? 1 : -1;

      for (let i = 0; i < tr.length; i++) {
        const d = tr[i];
        // Neubildung von Tropfen innerhalb der Windschutzscheibe proportional zur Regenstaerke
        if (d.wischAlter < 0.05) {
          if (Math.random() < nass * dt * 1.45) {
            d.x = 0.08 + Math.random() * 0.84; d.y = 0.08 + Math.random() * 0.50;
            d.r = 1.1 + Math.random() * 2.8;
            d.vx = 0; d.vy = 0; d.schliere = 0; d.wischAlter = 1.0; d.amBlatt = 0;
          }
          continue;
        }
        // Kraefte auf den Tropfen (groessere Tropfen loesen sich frueher durch geringere Haftung!)
        const haft = 0.14 / Math.max(0.8, d.r * 0.55);
        const fMag = Math.hypot(axForce, ayForce);
        if (fMag > haft) {
          const skala = (fMag - haft) / fMag * (0.24 + 0.14 * d.r);
          d.vx += (axForce * skala - d.vx) * Math.min(1, dt * 6.0);
          d.vy += (ayForce * skala - d.vy) * Math.min(1, dt * 6.0);
        } else {
          d.vx *= Math.exp(-dt * 8); d.vy *= Math.exp(-dt * 8);
        }
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.schliere = Math.min(20, Math.hypot(d.vx, d.vy) * 26);
        if (d.x < 0.04 || d.x > 0.96 || d.y < 0.05 || d.y > 0.60) {
          d.x = 0.08 + Math.random() * 0.84; d.y = 0.08 + Math.random() * 0.50; d.vx = 0; d.vy = 0; d.amBlatt = 0;
          d.wischAlter = nass > 0.02 ? 1.0 : 0.0;
          continue;
        }
        // Akkurate Geometrie-Kollision mit jedem Wischerblatt: Tropfen im ueberstrichenen Bogen
        // werden physisch entlang der Gummilippe weggeschoben und dahinter komplett geloescht!
        if (bewegt) {
          for (let pi = 0; pi < P.pivots.length; pi++) {
            const pv = P.pivots[pi];
            // Seiten-Korrektur fuer gegenlaeufige Schmetterlingswischer (B-Max)
            let pMin = wMin, pMax = wMax, pNeu = wNeu, pDir = dirSign;
            if (P.typ === 'opposed') {
              const a0 = pv.seite < 0 ? (1.35 - wAlt) : (-1.35 + wAlt);
              const a1 = pv.seite < 0 ? (1.35 - wNeu) : (-1.35 + wNeu);
              pMin = Math.min(a0, a1) - 0.035; pMax = Math.max(a0, a1) + 0.035;
              pNeu = a1; pDir = a1 >= a0 ? 1 : -1;
            }
            // Winkel theta relativ zur Senkrechten (0 = gerade hoch, + = rechts, - = links)
            const dx = (d.x - pv.x) * 1.45;   // Seitenverhaeltnis-kompensiert
            const dy = (pv.y - d.y);
            const r = Math.hypot(dx, dy);
            if (r >= pv.rMin && r <= pv.rMax && dy > -0.05) {
              const th = Math.atan2(dx, Math.max(0.01, dy));
              if (th >= pMin && th <= pMax) {
                // 30 % der Tropfen sammeln sich kurz als wandernde Bugwelle direkt vor der Gummilippe,
                // 70 % werden sofort restlos weggewischt!
                if (Math.random() < 0.28 && d.amBlatt < 3) {
                  const thNeu = pNeu + pDir * 0.028;
                  d.x = pv.x + (Math.sin(thNeu) * r) / 1.45;
                  d.y = pv.y - Math.cos(thNeu) * r;
                  d.r = Math.min(5.8, d.r + 0.55);
                  d.amBlatt++;
                  d.schliere = 0;
                } else {
                  d.wischAlter = 0.0;
                  d.amBlatt = 0;
                }
                break;
              }
            }
          }
        }
      }
    }

    // 5. Realistischer WebAudio-Wischerton (Motor + Gummi-Wischen + Trocken-Rubbeln + Umkehr-Klack + Wind-Surren)
    vfWischerTonSchritt(P, nass, kmh, inCockpit);
    return VF_WISCHER_ST;
  }

  // ---- Prozeduraler WebAudio-Wischerton (100 % sicher auf Desktop & Tablet!) ----
  function vfWischerTonStop() {
    const T = VF_WISCHER_ST.ton;
    if (!T) return;
    try {
      const now = T.ctx.currentTime;
      T.swishG.gain.setTargetAtTime(0, now, 0.04);
      T.motorG.gain.setTargetAtTime(0, now, 0.04);
      T.flutG.gain.setTargetAtTime(0, now, 0.04);
    } catch (e) { /* egal */ }
  }

  function vfWischerTonInit() {
    if (typeof audioCtx === 'undefined' || !audioCtx || audioCtx.state !== 'running') return null;
    if (VF_WISCHER_ST.ton && VF_WISCHER_ST.ton.ctx === audioCtx) return VF_WISCHER_ST.ton;
    const c = audioCtx;
    // 1 s Rauschpuffer fuer Gummilippen-Wischen & Wind-Flattern
    const len = Math.floor(c.sampleRate * 1.0);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.950 * b2 + w * 0.048;
      ch[i] = (b0 + b1 + b2 + w * 0.22) * 0.55;
    }
    const noiseSrc = c.createBufferSource();
    noiseSrc.buffer = buf; noiseSrc.loop = true;
    const swishF = c.createBiquadFilter();
    swishF.type = 'bandpass'; swishF.frequency.value = 1150; swishF.Q.value = 1.6;
    const swishG = c.createGain(); swishG.gain.value = 0;
    noiseSrc.connect(swishF); swishF.connect(swishG); swishG.connect(c.destination);
    noiseSrc.start();

    // DC-Wischermotor-Surren (weiche Dreieckwelle + Tiefpass)
    const motorOsc = c.createOscillator();
    motorOsc.type = 'triangle'; motorOsc.frequency.value = 165;
    const motorF = c.createBiquadFilter();
    motorF.type = 'lowpass'; motorF.frequency.value = 420;
    const motorG = c.createGain(); motorG.gain.value = 0;
    motorOsc.connect(motorF); motorF.connect(motorG); motorG.connect(c.destination);
    motorOsc.start();

    // Hochgeschwindigkeits-Wind-Flattern am GT3-Wischerblatt
    const flutSrc = c.createBufferSource();
    flutSrc.buffer = buf; flutSrc.loop = true;
    const flutF = c.createBiquadFilter();
    flutF.type = 'bandpass'; flutF.frequency.value = 340; flutF.Q.value = 3.2;
    const flutG = c.createGain(); flutG.gain.value = 0;
    flutSrc.connect(flutF); flutF.connect(flutG); flutG.connect(c.destination);
    flutSrc.start();

    return (VF_WISCHER_ST.ton = { ctx: c, swishF, swishG, motorOsc, motorG, flutF, flutG });
  }

  function vfWischerTonKlick(c, vol) {
    try {
      const now = c.currentTime;
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.045);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.055);
      osc.connect(g); g.connect(c.destination);
      osc.start(now); osc.stop(now + 0.06);
    } catch (e) { /* egal */ }
  }

  function vfWischerTonSchritt(P, nass, kmh, inCockpit) {
    if (typeof soundEnabled === 'undefined' || !soundEnabled || !VF.aktiv || VF.pausiert) {
      vfWischerTonStop(); return;
    }
    const volMaster = (typeof soundVolume === 'number' ? soundVolume : 0.7) * (inCockpit ? 1.0 : 0.28);
    const omegaAbs = Math.abs(VF_WISCHER_ST.omega || 0);
    const flutAmp = Math.abs(VF_WISCHER_ST.flutter || 0);
    if (omegaAbs < 0.05 && flutAmp < 0.006 && VF_WISCHER_ST.umkehrKlick <= 0) {
      vfWischerTonStop(); return;
    }
    const T = vfWischerTonInit();
    if (!T) return;
    const now = T.ctx.currentTime;
    const vNorm = Math.min(1.0, omegaAbs / 4.2);
    // Bei halbtrockener Scheibe (< 0.20) hoeheres, kernigeres Gummi-Wischen; bei Starkregen seidiges Wasser-Wischen!
    const trockenF = Math.max(0, 1 - nass / 0.22);
    const swishFreq = 820 + vNorm * 1180 + trockenF * 780;
    const swishQ = 1.4 + trockenF * 3.8;
    const swishVol = vNorm * (0.045 + trockenF * 0.032) * volMaster;
    T.swishF.frequency.setTargetAtTime(swishFreq, now, 0.025);
    T.swishF.Q.setTargetAtTime(swishQ, now, 0.03);
    T.swishG.gain.setTargetAtTime(swishVol, now, 0.025);

    // Elektrischer Wischermotor-Servoton (bei GT3 etwas mechanischer hoerbar!)
    const motorVol = vNorm * 0.024 * P.motorLaut * volMaster;
    T.motorOsc.frequency.setTargetAtTime(142 + vNorm * 58 + (P.gt3 ? 28 : 0), now, 0.03);
    T.motorG.gain.setTargetAtTime(motorVol, now, 0.03);

    // Wind-Flattern-Surren ab ~150 km/h im Cockpit
    const flutVol = inCockpit && kmh > 135 ? Math.min(0.032, flutAmp * 1.15) * volMaster : 0;
    T.flutF.frequency.setTargetAtTime(260 + Math.min(340, kmh * 1.1), now, 0.04);
    T.flutG.gain.setTargetAtTime(flutVol, now, 0.04);

    // Mechanisches Umkehr-Klack + Gummilippen-Umklappen an den Wendepunkten
    if (VF_WISCHER_ST.umkehrKlick > 0.5 && volMaster > 0.05) {
      vfWischerTonKlick(T.ctx, 0.048 * P.motorLaut * volMaster);
    }
  }

  // ---- Cockpit-Overlay: Physikalische Regentropfen + Ultrarealistische 3D-schattierte Scheibenwischer ----
  function vfWischerCanvasHolen() {
    if (!VF.cv || !VF.cv.parentNode) return null;
    if (VF_WISCHER_ST.cv && VF_WISCHER_ST.cv.parentNode === VF.cv.parentNode) return VF_WISCHER_ST.cv;
    const cv = document.createElement('canvas');
    cv.id = 'vf-wischer-cv';
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    VF.cv.parentNode.insertBefore(cv, VF.cv.nextSibling);
    VF_WISCHER_ST.cv = cv;
    VF_WISCHER_ST.ctx = cv.getContext('2d');
    return cv;
  }

  function vfWischerOverlayAus() {
    if (VF_WISCHER_ST.cv) {
      const ctx = VF_WISCHER_ST.ctx;
      if (ctx) ctx.clearRect(0, 0, VF_WISCHER_ST.cv.width, VF_WISCHER_ST.cv.height);
      VF_WISCHER_ST.cv.style.display = 'none';
    }
  }

  function vfWischerCockpitMalen() {
    const P = VF_WISCHER_ST.profil;
    const inCockpit = (typeof vfKameraId === 'function' && vfKameraId() === 'cockpit') && !VF.vr && !VF.ar && !VF.p2;
    const regen = (typeof vfRegenStaerke === 'function' ? vfRegenStaerke() : 0);
    // Im Cockpit anzeigen bei Regen ODER bei GT3-Monowischer (steht sichtbar in der Mitte und flattert im Wind!)
    const zeigen = !!(P && inCockpit && (regen >= 0.02 || VF_WISCHER_ST.aktiv || P.gt3));
    if (!zeigen) { vfWischerOverlayAus(); return; }
    const cv = vfWischerCanvasHolen();
    if (!cv || !VF_WISCHER_ST.ctx) return;
    cv.style.display = 'block';
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(VF.cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(VF.cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = VF_WISCHER_ST.ctx;
    g.clearRect(0, 0, W, H);

    // Exakter Trapez-Zuschnitt auf die Windschutzscheibe (nie ueber Dachhimmel, A-Saeulen, Armaturenbrett oder Lenkrad!)
    g.save();
    g.beginPath();
    if (P.typ === 'opposed') {
      g.moveTo(W * 0.28, H * 0.13);
      g.lineTo(W * 0.72, H * 0.13);
      g.lineTo(W * 0.84, H * 0.565);
      g.lineTo(W * 0.24, H * 0.565);
    } else {
      g.moveTo(W * 0.17, H * 0.095);
      g.lineTo(W * 0.83, H * 0.095);
      g.lineTo(W * 0.91, H * 0.580);
      g.lineTo(W * 0.09, H * 0.580);
    }
    g.closePath();
    g.clip();

    // 1. Physikalische Cockpit-Frontscheibentropfen (lichtbrechende glasklare Tropfen + feine Schlieren + Bugwelle am Blatt!)
    const tr = VF_WISCHER_ST.tropfen;
    if (tr && (regen >= 0.02 || VF_WISCHER_ST.aktiv)) {
      const visOp = Math.min(1, Math.max(regen * 1.25, VF_WISCHER_ST.aktiv ? 0.45 : 0));
      for (let i = 0; i < tr.length; i++) {
        const d = tr[i];
        if (d.wischAlter < 0.05) continue;
        const px = d.x * W, py = d.y * H, rr = d.r * dpr;
        // Feine Ablauf-Schliere hinter bewegten Tropfen
        if (d.schliere > 2.0) {
          const sp = Math.hypot(d.vx, d.vy) || 1;
          const tx = px - (d.vx / sp) * d.schliere * dpr;
          const ty = py - (d.vy / sp) * d.schliere * dpr;
          g.strokeStyle = 'rgba(215, 232, 248, ' + (0.14 * visOp).toFixed(3) + ')';
          g.lineWidth = Math.max(0.8, rr * 0.42);
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(px, py); g.stroke();
        }
        // Glasklarer Wassertropfen: dezenter Meniskus-Schattenrand + transparenter Koerper + winziger Himmels-Reflex
        g.fillStyle = 'rgba(15, 24, 34, ' + (0.20 * visOp).toFixed(3) + ')';
        g.beginPath(); g.arc(px + rr * 0.14, py + rr * 0.24, rr * 1.02, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(215, 234, 250, ' + (0.22 * visOp).toFixed(3) + ')';
        g.beginPath(); g.arc(px, py, rr, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255, 255, 255, ' + (0.58 * visOp).toFixed(3) + ')';
        g.beginPath(); g.arc(px - rr * 0.28, py - rr * 0.30, Math.max(0.6, rr * 0.26), 0, Math.PI * 2); g.fill();
      }
    }

    // 2. Ultrarealistische mehrteilige Scheibenwischer-Arme & Aero-Wischerblaetter (mit Wind-Flattern & G-Flex!)
    const wBasis = VF_WISCHER_ST.winkel + VF_WISCHER_ST.bladeFlex + VF_WISCHER_ST.flutter;
    const tipVib = VF_WISCHER_ST.flutter * 2.15 + VF_WISCHER_ST.bladeFlex * 0.65;
    for (let pi = 0; pi < P.pivots.length; pi++) {
      const pv = P.pivots[pi];
      let ang = wBasis;
      if (P.typ === 'opposed') {
        ang = pv.seite < 0 ? (1.35 - wBasis) : (-1.35 + wBasis);
      }
      const px0 = pv.x * W, py0 = pv.y * H;
      const armLen = H * (pv.rMin + (pv.rMax - pv.rMin) * 0.42);
      const bMin = H * pv.rMin, bMax = H * pv.rMax;
      const sa = Math.sin(ang), ca = Math.cos(ang);
      const saTip = Math.sin(ang + tipVib * 0.38), caTip = Math.cos(ang + tipVib * 0.38);

      // Basis-Wischerarm (metallisch-matt-schwarzes Profil mit leichtem Glanz)
      const ax1 = px0 + sa * armLen * 0.85, ay1 = py0 - ca * armLen * 0.85;
      const ax2 = px0 + sa * (bMin + bMax) * 0.5, ay2 = py0 - ca * (bMin + bMax) * 0.5;
      g.save();
      g.lineCap = 'round';
      // Weicher Schatten auf der Scheibe
      g.strokeStyle = 'rgba(0, 0, 0, 0.32)';
      g.lineWidth = (P.gt3 ? 8.2 : 6.4) * dpr;
      g.beginPath(); g.moveTo(px0 + 2.5 * dpr, py0 + 2.5 * dpr); g.lineTo(ax1 + 2.5 * dpr, ay1 + 2.5 * dpr); g.lineTo(ax2 + 2.5 * dpr, ay2 + 2.5 * dpr); g.stroke();
      // Haupt-Metallarm
      g.strokeStyle = '#181b20';
      g.lineWidth = (P.gt3 ? 6.6 : 5.2) * dpr;
      g.beginPath(); g.moveTo(px0, py0); g.lineTo(ax1, ay1); g.lineTo(ax2, ay2); g.stroke();
      // Metallische Glanzkante am Wischerarm
      g.strokeStyle = 'rgba(185, 198, 215, 0.36)';
      g.lineWidth = 1.4 * dpr;
      g.beginPath(); g.moveTo(px0 - ca * 1.4 * dpr, py0 - sa * 1.4 * dpr); g.lineTo(ax2 - ca * 1.4 * dpr, ay2 - sa * 1.4 * dpr); g.stroke();

      // Federstahl-Aero-Wischerblatt + Gummilippe (biegt & flattert an der Spitze leicht im Fahrtwind!)
      const bx0 = px0 + sa * bMin, by0 = py0 - ca * bMin;
      const bxMid = px0 + sa * (bMin + bMax) * 0.52, byMid = py0 - ca * (bMin + bMax) * 0.52;
      const bx1 = px0 + saTip * bMax, by1 = py0 - caTip * bMax;

      // Gelenk-Kralle in der Blattmitte (GT3 Pantograph-Kopf)
      g.fillStyle = '#252a32';
      g.beginPath(); g.arc(bxMid, byMid, (P.gt3 ? 5.6 : 4.2) * dpr, 0, Math.PI * 2); g.fill();
      // Gummilippe (schmal, leicht gebogen durch Wind-Flattern!)
      g.strokeStyle = '#0d0f12';
      g.lineWidth = (P.gt3 ? 4.8 : 3.8) * dpr;
      g.beginPath(); g.moveTo(bx0, by0); g.quadraticCurveTo(bxMid, byMid, bx1, by1); g.stroke();
      // Feiner nasser Glanzstreifen auf der Gummilippe
      if (regen >= 0.02) {
        g.strokeStyle = 'rgba(205, 226, 248, 0.48)';
        g.lineWidth = 1.2 * dpr;
        g.beginPath(); g.moveTo(bx0 + ca * 1.8 * dpr, by0 + sa * 1.8 * dpr); g.quadraticCurveTo(bxMid + ca * 1.8 * dpr, byMid + sa * 1.8 * dpr, bx1 + ca * 1.8 * dpr, by1 + sa * 1.8 * dpr); g.stroke();
      }
      g.restore();
    }
    g.restore();
  }

  // ---- 3D-Aussen-Scheibenwischer in WebGL (sichtbar in Verfolger-/Seiten-/Haubenkamera!) ----
  function vfWischer3dPuffer(gl) {
    if (VF_WISCHER_ST.mesh && VF_WISCHER_ST.mesh.gl === gl) return VF_WISCHER_ST.mesh;
    if (typeof vfGl2VaoEnde === 'function') vfGl2VaoEnde(gl);
    // Einfaches 3D-Wischer-Stab- & Aero-Blatt-Mesh entlang +Y (Laenge 0..1 m, Breite 0.024 m, Tiefe 0.018 m)
    const v = [], idx = [];
    const box = (x0, y0, z0, x1, y1, z1) => {
      const b = v.length / 8;
      const add = (x, y, z, nx, ny, nz) => v.push(x, y, z, nx, ny, nz, 0.5, 0.5);
      // 6 Seiten eines duennen Quaders
      add(x0, y0, z1, 0, 0, 1); add(x1, y0, z1, 0, 0, 1); add(x1, y1, z1, 0, 0, 1); add(x0, y1, z1, 0, 0, 1);
      add(x1, y0, z0, 0, 0, -1); add(x0, y0, z0, 0, 0, -1); add(x0, y1, z0, 0, 0, -1); add(x1, y1, z0, 0, 0, -1);
      add(x0, y0, z0, -1, 0, 0); add(x0, y0, z1, -1, 0, 0); add(x0, y1, z1, -1, 0, 0); add(x0, y1, z0, -1, 0, 0);
      add(x1, y0, z1, 1, 0, 0); add(x1, y0, z0, 1, 0, 0); add(x1, y1, z0, 1, 0, 0); add(x1, y1, z1, 1, 0, 0);
      for (let s = 0; s < 4; s++) { const o = b + s * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    };
    box(-0.008, 0.0, -0.005, 0.008, 0.58, 0.008);    // Wischerarm
    box(-0.012, 0.16, -0.009, 0.012, 0.96, 0.005);   // Aero-Wischerblatt + Gummilippe
    const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([22, 24, 28, 255]));
    return (VF_WISCHER_ST.mesh = { gl, vbo, ibo, n: idx.length, tex });
  }

  function vfWischer3dMalen(gl, T, M, aufbau, setze, resetCache) {
    const P = VF_WISCHER_ST.profil;
    if (!P || !M || M !== VF.modell || !M.d) return;
    const regen = (typeof vfRegenStaerke === 'function' ? vfRegenStaerke() : 0);
    if (regen < 0.02 && !VF_WISCHER_ST.aktiv && !P.gt3) return;
    if (typeof vfKameraId === 'function' && vfKameraId() === 'cockpit') return;   // Cockpit nutzt eigenes HD-Overlay
    const mesh = vfWischer3dPuffer(gl);
    if (!mesh) return;
    const d = M.d, hb = M.meta && M.meta.haube;
    // Windschutzscheiben-Fuss grob aus Haube/Dachhoehe ableiten (funktioniert fuer alle geschlossenen Autos!)
    const zBase = (hb && hb.vor) ? (hb.vor * 0.72) : (d.laenge * 0.18);
    const yBase = (hb && hb.hoch) ? (hb.hoch - 0.05) : ((d.hoehe || 1.25) * 0.64);
    const rake = P.gt3 ? 1.02 : 0.92;   // Scheibenneigung (~53..58 Grad)
    const len = Math.min(0.68, Math.max(0.42, (d.hoehe || 1.25) * 0.40));
    const wNow = VF_WISCHER_ST.winkel + VF_WISCHER_ST.bladeFlex + VF_WISCHER_ST.flutter;

    if (typeof vfGl2VaoEnde === 'function') vfGl2VaoEnde(gl);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.vertexAttribPointer(T.ap, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(T.an, 3, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(T.auv, 2, gl.FLOAT, false, 32, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.bindTexture(gl.TEXTURE_2D, mesh.tex);

    for (let pi = 0; pi < P.pivots.length; pi++) {
      const pv = P.pivots[pi];
      const px = (0.5 - pv.x) * (d.breite || 1.8) * 0.65;
      let ang = wNow;
      if (P.typ === 'opposed') ang = pv.seite < 0 ? (1.35 - wNow) : (-1.35 + wNow);
      const wM = vfKette(
        aufbau,
        vfT(px, yBase, zBase),
        vfRx(-rake),          // legt Wischer flach auf die geneigte Frontscheibe!
        vfRz(ang),            // schwenkt ueber die Scheibe (inkl. Wind-Flattern!)
        vfS(1, len, 1)
      );
      setze(wM, [1, 1, 1], 0, 1, 0, 1, 0.14, 0, 0);
      gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_SHORT, 0);
    }
    if (resetCache) resetCache();
  }

  // Liefert Shader-Uniforms fuer die 3D-Scheiben-Regentropfen in 60s-ultra-auto.js: [winkel, altWinkel, aktiv, typ]
  function vfWischerUniform() {
    const P = VF_WISCHER_ST.profil;
    if (!P || !VF_WISCHER_ST.aktiv) return [0, 0, 0, 0];
    return [
      VF_WISCHER_ST.winkel + VF_WISCHER_ST.bladeFlex + VF_WISCHER_ST.flutter,
      VF_WISCHER_ST.prevWinkel + VF_WISCHER_ST.bladeFlex,
      1.0,
      P.typ === 'mono' ? 1.0 : 2.0,
    ];
  }
