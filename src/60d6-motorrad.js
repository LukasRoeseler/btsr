  // =========================================================================
  // RENNMOTORRAD-PHYSIK, GEGENLENKEN & ARTIKULIERTER 3D-FAHRER (v2.1.24)
  // =========================================================================
  // Wiederverwendbare Architektur fuer alle Renn- & Sportmotorraeder (Ride-5-/MotoGP-Niveau).
  // Erstes Modell: 1984 Murasama CB400 (cb400_84, 395 cm3 R2 360 Grad, 43 PS, 6-Gang, 175 kg).
  // Jedes weitere Motorrad braucht nur einen Eintrag in VF_MOTO_DATEN + auto.json "motorrad": true.

  const VF_MOTO_DATEN = {
    cb400_84: {
      name: 'Murasama CB400 (1984)',
      m: 250.5,             // kg fahrfertig (175,5 kg Motorrad + 75 kg Fahrer)
      radstand: 1.390,      // m
      cgH: 0.56,            // m Schwerpunktshoehe
      cgVorn: 0.49,         // Anteil Vorderachse
      rV: 0.320, rH: 0.312, // Reifenradien vorn (19") / hinten (18")
      rakeDeg: 26.0,        // Lenkkopfwinkel in Grad
      kW: 33.5,             // ~45 PS (leicht sportlich abgestimmte 1984er CB400N)
      leerlauf: 1200,
      begrenzer: 11000,
      gaenge: [58, 92, 122, 148, 170, 188],
      sUp: 0.085, sDown: 0.105,
      cwA: 0.44,            // aufrecht; bei Aero-Tuck -22 % Luftwiderstand
      tuckBonus: 0.22,
      maxLeanDeg: 50.0,     // maximale Schraeglage auf klassischem 80er-Sportreifen
      muV: 1.34, muH: 1.38, // Reibwert trocken (Reifen + Sturzschub)
      bremsG: 1.28,         // maximale Verzoegerung aufrecht (Doppelscheibe vorn + Trommel hinten)
      bremsV: 0.78,
      hatAbs: false, hatTc: false,   // 1984 rein mechanisch (mit fein dosierbarer Pedalkurve)
      rollRateMax: 2.85,    // rad/s maximale Umlegegeschwindigkeit (Wechselkurven!)
      gyroFaktor: 0.0115,   // geschwindigkeitsabhaengige Kreiselstabilitaet
      wheelieSchwelle: 0.85,// ab welcher Laengs-G das Vorderrad abhebt (CB400 sanft, Superbikes stark)
      stoppieSchwelle: 1.05,
      forkTravel: 0.115,    // m Gabel-Einfederweg beim Anbremsen
      riderHangMax: 0.145,  // m seitlicher Hueft-Versatz beim Hanging-Off
      kneeOutMaxDeg: 38.0,  // Grad max. Knie-Abspreizung fuer Knee-Down
      tuckStartKmh: 72,
      tuckFullKmh: 165,
    },
  };

  function vfIstMotorrad(id) {
    const a = id || (typeof vfAutoWahl === 'function' ? vfAutoWahl() : '');
    return !!(a && Object.prototype.hasOwnProperty.call(VF_MOTO_DATEN, a));
  }

  function vfMotoSpec(id) {
    const a = id || (typeof vfAutoWahl === 'function' ? vfAutoWahl() : '');
    return VF_MOTO_DATEN[a] || VF_MOTO_DATEN.cb400_84;
  }

  // Motor-Drehmomentkurve hochdrehender 4-Takt-Motorradmotor (kraftvolle Mitte + Drehfreude bis 11.000/min)
  function vfMotoMoment(rpmFrac) {
    const u = Math.max(0, Math.min(1.08, rpmFrac));
    const k = [0.44, 0.56, 0.70, 0.83, 0.93, 0.99, 1.00, 0.97, 0.88, 0.72];
    const x = u * (k.length - 1), i = Math.min(k.length - 2, Math.floor(x)), f = x - i;
    return k[i] + (k[i + 1] - k[i]) * f;
  }

  function vfMotoNeu(id) {
    const P = vfMotoSpec(id);
    return {
      id: id || 'cb400_84',
      P,
      vx: 0,                // m/s Vorwaertstempo (echte Skala)
      vy: 0,                // m/s Querschlupf (Powerslide am Kurvenausgang)
      yawRate: 0,           // rad/s Gierrate
      lean: 0,              // rad Schraeglage (+ = Rechtskurve, - = Linkskurve)
      leanRate: 0,          // rad/s Rollgeschwindigkeit
      steerHead: 0,         // rad realer Lenkkopfwinkel (zeigt echtes Gegenlenken!)
      forkDive: 0,          // m Einfederung Telegabel vorn (0..forkTravel)
      rearSquat: 0,         // m Einfederung Schwinge hinten
      wheelie: 0,           // rad Vorderrad-Wheelie (+) / Stoppie (-)
      wheelieRate: 0,
      rearSlip: 0,          // Hinterrad-Schlupf (0..1)
      frontSlip: 0,
      tuck: 0,              // 0 = aufrecht, 1 = voller Aero-Tuck hinter Tank/Cockpit
      hangOff: 0,           // -1..+1 weicher Fahrer-Koerperverlagerungs-Anteil (+ = rechts)
      kneeL: 0, kneeR: 0,   // 0..1 Knie-Abspreizung links / rechts (Knee-Down!)
      wheelRotF: 0, wheelRotR: 0,
      gang: 1,
      schaltT: 0,
      rpm: P.leerlauf,
      rpmFrac: 0,
      ax: 0, ay: 0,
      gasAlt: 0, bremseAlt: 0,
      scrape: 0,            // 0..1 Fussrasten-/Knieschleifer-Kontakt bei Max-Schraeglage
    };
  }

  // Haupt-Teilschritt (500 Hz) fuer Rennmotorraeder: Gegenlenken, Sturzschub, Trail-Braking-Aufstellmoment,
  // Wheelie/Stoppie, Gabeltauchen, kombinierter Reibkreis & kontrollierbarer Powerslide.
  function vfMotoTeil(sdt, st, steerRoh) {
    const id = typeof vfAutoWahl === 'function' ? vfAutoWahl() : 'cb400_84';
    if (!VF.moto || VF.moto.id !== id) VF.moto = vfMotoNeu(id);
    const M = VF.moto, P = M.P;
    const g = 9.81;

    // 1. Eingaben lesen (Gas, Bremse, Lenkung, Griff / Regen / Abseits)
    const gasIn = Math.max(0, Math.min(1, st && typeof st.throttle === 'number' ? st.throttle : (typeof throttleVal === 'number' ? throttleVal : 0)));
    const brIn = Math.max(0, Math.min(1, st && typeof st.brake === 'number' ? st.brake : (typeof brakeVal === 'number' ? brakeVal : 0)));
    const rueck = !!(st && st.driveMode === 'reverse');

    // Sanftes Rueckwaerts-Rangieren mit den Fuessen (max. 7 km/h)
    if (rueck && M.vx <= 0.4) {
      const vBack = -gasIn * 1.9;
      M.vx += (vBack - M.vx) * Math.min(1, sdt * 6);
      M.lean += (0 - M.lean) * Math.min(1, sdt * 8);
      M.leanRate = 0; M.wheelie = 0; M.forkDive = 0; M.hangOff *= Math.exp(-sdt * 6);
      M.steerHead += (steerRoh * 0.42 - M.steerHead) * Math.min(1, sdt * 10);
      M.yawRate = (M.vx / P.radstand) * Math.tan(M.steerHead) * 0.7;
      VF.h += M.yawRate * sdt * 180 / Math.PI;
      const rH = VF.h * Math.PI / 180;
      const vE = (M.vx * 3.6 / (typeof REAL_SCALE === 'number' ? REAL_SCALE : 1)) / 3.6 * 100 * TRACK_UNITS_PER_CM;
      VF.x += Math.sin(rH) * vE * sdt; VF.y -= Math.cos(rH) * vE * sdt;
      M.wheelRotF = (M.wheelRotF + M.vx * sdt / P.rV) % (Math.PI * 2);
      M.wheelRotR = (M.wheelRotR + M.vx * sdt / P.rH) % (Math.PI * 2);
      vfMotoSyncApp(M, st, 0, brIn);
      return;
    }

    // Oberflaechengriff (Asphalt / Regen / Kies / Rasen / Kerb)
    const regen = typeof vfRegenStaerke === 'function' ? vfRegenStaerke() : 0;
    let muBoden = (physEngine && physEngine.config && physEngine.config.gripScale) || 1.0;
    if (VF.abseits && typeof vfAbseitsGriff === 'function') muBoden *= Math.max(0.46, vfAbseitsGriff());
    if (VF.frei && VF.frei.raster && typeof vfSandGriff === 'function') muBoden *= vfSandGriff(VF.x, VF.y);
    if (regen > 0.02) muBoden *= (1 - 0.24 * regen);   // Naesse reduziert max. Schraeglage spuerbar!
    if (VF.echtKerbTiefe > 0) muBoden *= (1 - 0.06 * VF.echtKerbTiefe);
    const muEff = Math.max(0.42, muBoden);

    // 2. Lenk- & Schraeglagen-Dynamik (Ride-5-/MotoGP-Gefuehl: direkt, natuerlich, mit Gegenlenk-Impuls!)
    const v = Math.max(0, M.vx);
    const kmhEcht = v * 3.6;
    const maxLeanRad = (P.maxLeanDeg * Math.PI / 180) * Math.min(1.0, Math.sqrt(muEff * 1.04));
    // Bei Schrittgeschwindigkeit (< 18 km/h) geringere Schraeglage + klassisches Lenken; darueber volle Renn-Schraeglage!
    const speedBlend = Math.max(0, Math.min(1, (kmhEcht - 6) / 28));
    // Lenkeingang (+ = rechts -> positive Schraeglage +lean!)
    const steerCmd = Math.max(-1, Math.min(1, steerRoh));
    // Trail-Braking-Aufstellmoment: hartes Bremsen in Schraeglage richtet das Motorrad sanft auf (wie in echt!)
    const standUp = -Math.sign(M.lean) * Math.min(1, Math.abs(M.lean) / 0.65) * brIn * 0.22 * speedBlend;
    const leanZiel = steerCmd * maxLeanRad * speedBlend + standUp * 0.45;

    // Geschwindigkeitsabhaengige Kreiseltraegheit: bei 60 km/h blitzschnell umlegbar, bei 180 km/h satt & stabil!
    const gyro = 1 + v * P.gyroFaktor;
    const omegaN = (6.6 / Math.sqrt(gyro));         // Eigenfrequenz Rollachse
    const zeta = 0.84;                               // knackig gedaempft ohne Gummiband-Nachschwingen
    const leanErr = leanZiel - M.lean;
    let leanAcc = omegaN * omegaN * leanErr - 2 * zeta * omegaN * M.leanRate;
    // Sanfter Gegen-Impuls am Limit
    M.leanRate += leanAcc * sdt;
    const maxRate = P.rollRateMax / Math.sqrt(0.55 + v * 0.015);
    if (M.leanRate > maxRate) M.leanRate = maxRate;
    else if (M.leanRate < -maxRate) M.leanRate = -maxRate;
    M.lean += M.leanRate * sdt;
    if (Math.abs(M.lean) > maxLeanRad * 1.04) {
      M.lean = Math.sign(M.lean) * maxLeanRad * 1.04;
      M.leanRate *= 0.2;
    }
    M.scrape = Math.max(0, Math.min(1, (Math.abs(M.lean) - maxLeanRad * 0.88) / Math.max(0.05, maxLeanRad * 0.14)));

    // Echter Lenkkopfwinkel: beim schnellen Einlenken kurzer GEGENLENK-Ausschlag (-leanRate), im stationaeren
    // Bogen leichter Nachlauf-Einlenkwinkel; bei Langsamfahrt klassisches Lenken!
    const lowSpeedSteer = steerCmd * 0.46 * (1 - speedBlend);
    const counterSteer = (-M.leanRate * 0.085 + M.lean * 0.065 - (M.vy / Math.max(4, v)) * 0.45) * speedBlend;
    const targetHead = Math.max(-0.52, Math.min(0.52, lowSpeedSteer + counterSteer));
    M.steerHead += (targetHead - M.steerHead) * Math.min(1, sdt * 24);

    // 3. Getriebe (6-Gang sequentiell) & Motorleistung + Aero-Tuck
    const tuckZiel = Math.max(0, Math.min(1, (kmhEcht - P.tuckStartKmh) / Math.max(10, P.tuckFullKmh - P.tuckStartKmh)))
      * Math.max(0.25, 1 - brIn * 0.95);   // beim harten Bremsen richtet sich der Fahrer als Luftbremse auf!
    M.tuck += (tuckZiel - M.tuck) * Math.min(1, sdt * 4.5);

    if (M.schaltT > 0) M.schaltT = Math.max(0, M.schaltT - sdt);
    const gMaxV = (P.gaenge[M.gang - 1] || 180) / 3.6;
    const radRpm = P.leerlauf + (P.begrenzer - P.leerlauf) * Math.max(0, v / Math.max(5, gMaxV));
    // Auto-Schaltung im Motorrad-Modus (oder manuell falls Spieler schaltet)
    const manuell = typeof gearMode !== 'undefined' && gearMode === 'manual';
    if (!manuell && M.schaltT <= 0) {
      if (M.gang < P.gaenge.length && radRpm > P.begrenzer * 0.94 && gasIn > 0.25) {
        M.gang++; M.schaltT = P.sUp;
      } else if (M.gang > 1) {
        const gUntenV = P.gaenge[M.gang - 2] / 3.6;
        const rpmUnten = P.leerlauf + (P.begrenzer - P.leerlauf) * (v / Math.max(5, gUntenV));
        if (rpmUnten < P.begrenzer * (brIn > 0.2 ? 0.80 : 0.66)) {
          M.gang--; M.schaltT = P.sDown;
        }
      }
    }
    const gNowV = (P.gaenge[M.gang - 1] || 180) / 3.6;
    const rpmZiel = Math.max(P.leerlauf, Math.min(P.begrenzer * 1.02,
      P.leerlauf + (P.begrenzer - P.leerlauf) * (v / Math.max(4, gNowV)) + (M.rearSlip * 1800) + (M.schaltT > 0 ? -450 : 0)));
    M.rpm += (rpmZiel - M.rpm) * Math.min(1, sdt * 26);
    M.rpmFrac = Math.max(0, Math.min(1, (M.rpm - P.leerlauf) / Math.max(500, P.begrenzer - P.leerlauf)));

    // 4. Kombinierter Reibkreis, Antriebskraft, Bremskraft & Powerslide
    const absLean = Math.abs(M.lean);
    const cosL = Math.cos(absLean);
    const ayCamber = g * Math.tan(Math.max(-1.08, Math.min(1.08, M.lean)));
    const muMaxQuer = P.muH * muEff * g;
    const ayEff = Math.max(-muMaxQuer, Math.min(muMaxQuer, ayCamber));
    const querAuslast = Math.min(0.96, Math.abs(ayEff) / Math.max(1, muMaxQuer));
    // Verbleibender Laengsgrip im Kamm'schen Reibkreis (sanft progressiv fuer Rennspiel-Fahrbarkeit!)
    const laengsReserve = Math.sqrt(Math.max(0.14, 1 - querAuslast * querAuslast * 0.78));

    // Vortriebskraft am Hinterrad
    const cut = M.schaltT > 0 ? 0.12 : 1.0;
    const moment = vfMotoMoment(M.rpmFrac);
    const pWatt = P.kW * 1000 * moment * (0.35 + 0.65 * Math.min(1, M.rpmFrac * 1.45 + 0.18));
    const fAntriebRoh = gasIn * cut * Math.min(P.m * g * 1.05, pWatt / Math.max(4.5, v));
    // Progressives Hinterrad-Durchdrehen bei Vollgas in starker Schraeglage (kontrollierbarer Powerslide!)
    const fTraktMax = P.m * g * P.muH * muEff * (0.58 + 0.16 * (1 - cosL)) * laengsReserve;
    const hilfen = (typeof vfLcEffektivStufen === 'function') ? vfLcEffektivStufen(id) : { tc: 0, abs: 0 };
    const tcAktiv = hilfen.tc > 0 ? (0.45 + 0.08 * hilfen.tc) : 0;
    let fAntrieb = fAntriebRoh;
    let slipZiel = 0;
    if (fAntrieb > fTraktMax) {
      const ueber = (fAntrieb - fTraktMax) / Math.max(100, fTraktMax);
      if (tcAktiv > 0) {
        fAntrieb = fTraktMax * (1 + ueber * (1 - tcAktiv) * 0.25);
        slipZiel = ueber * (1 - tcAktiv) * 0.35;
      } else {
        fAntrieb = fTraktMax * (1.0 - Math.min(0.16, ueber * 0.12));
        slipZiel = Math.min(0.85, ueber * 0.75);
      }
    }
    M.rearSlip += (slipZiel - M.rearSlip) * Math.min(1, sdt * 14);

    // Progressive Bremskurve (vorn 78 % + hinten 22 % gekoppelt, ohne ABS sauber dosierbar!)
    const brProg = hilfen.abs > 0 ? brIn : (brIn < 0.75 ? brIn * 0.90 : 0.675 + (brIn - 0.75) * 1.30);
    const fBremsMax = P.m * g * P.bremsG * muEff * Math.max(0.42, laengsReserve * 1.08);
    const fBrems = Math.min(fBremsMax, brProg * P.m * g * P.bremsG * 1.05) * (v > 0.15 ? 1 : 0);
    M.frontSlip = (brIn > 0.78 && absLean > 0.55 && hilfen.abs <= 0) ? Math.min(0.5, (brIn - 0.78) * absLean * 1.4) : 0;

    // Motorbremse + Luftwiderstand (Aero-Tuck reduziert cwA!) + Rollwiderstand
    const cwEff = P.cwA * (1 - P.tuckBonus * M.tuck);
    const fLuft = 0.5 * 1.225 * cwEff * v * v;
    const fRoll = P.m * g * (0.015 + (VF.abseits ? 0.045 : 0)) * (v > 0.05 ? 1 : 0);
    const fSchlepp = (1 - gasIn) * (v > 1.2 ? (45 + 115 * M.rpmFrac) : 0);

    const ax = (fAntrieb - fBrems - fLuft - fRoll - fSchlepp) / P.m;
    M.ax = ax;
    M.vx = Math.max(0, v + ax * sdt);
    if (M.vx < 0.08 && gasIn < 0.02 && brIn > 0.1) M.vx = 0;

    // 5. Kurvenfahrt (echte Motorrad-Kinematik R = v^2 / ay + sanfter Powerslide am Heck!)
    let yawZiel = 0;
    if (M.vx > 0.6) {
      const yawLow = (M.vx / P.radstand) * Math.tan(M.steerHead) * (1 - speedBlend);
      const yawHigh = (ayEff / Math.max(3.5, M.vx)) * speedBlend;
      yawZiel = yawLow + yawHigh;
    }
    // Kontrollierbarer Powerslide am Kurvenausgang bei Hinterradschlupf in Schraeglage
    const slideZiel = Math.sign(M.lean) * M.rearSlip * Math.min(1, absLean / 0.55) * Math.min(3.8, M.vx * 0.16);
    M.vy += (slideZiel - M.vy) * Math.min(1, sdt * 8.5);
    M.yawRate += (yawZiel - M.yawRate) * Math.min(1, sdt * 16);
    M.ay = M.vx * M.yawRate;

    // Welt-Position & Kurs in OmegaSim-Bahnkoordinaten fortschreiben
    VF.h += M.yawRate * sdt * 180 / Math.PI;
    const beta = Math.atan2(M.vy, Math.max(1.0, M.vx));
    const rich = VF.h * Math.PI / 180 + beta;
    const mEcht = (VF.frei && VF.frei.massstab > 0) ? VF.frei.massstab : 0;
    const vSkala = mEcht > 0 ? (100 * TRACK_UNITS_PER_CM / (3.6 * mEcht)) : ((typeof REAL_SCALE === 'number' ? REAL_SCALE : 1) / 3.6);
    const vEinheit = (M.vx / Math.max(1e-6, vSkala)) / 3.6 * 100 * TRACK_UNITS_PER_CM;
    VF.x += Math.sin(rich) * vEinheit * sdt;
    VF.y -= Math.cos(rich) * vEinheit * sdt;

    // 6. Telegabel-Eintauchen, Schwingen-Squat, Wheelie & Stoppie!
    const axG = ax / g;
    const diveZiel = Math.max(0, Math.min(P.forkTravel, (-axG / 1.25) * P.forkTravel * 0.92));
    M.forkDive += (diveZiel - M.forkDive) * Math.min(1, sdt * 16);
    const squatZiel = Math.max(0, Math.min(0.065, (axG / 1.10) * 0.055));
    M.rearSquat += (squatZiel - M.rearSquat) * Math.min(1, sdt * 14);

    // Wheelie (Gas stark in Gang 1/2, aufrecht) & Stoppie (Vollbremsung aufrecht)
    let pitchZiel = 0;
    if (axG > P.wheelieSchwelle && absLean < 0.25 && M.gang <= 2) {
      pitchZiel = Math.min(0.32, (axG - P.wheelieSchwelle) * 0.45);
    } else if (-axG > P.stoppieSchwelle && absLean < 0.20 && M.vx > 5) {
      pitchZiel = -Math.min(0.14, (-axG - P.stoppieSchwelle) * 0.22);
    }
    const pAcc = 42 * (pitchZiel - M.wheelie) - 10 * M.wheelieRate;
    M.wheelieRate += pAcc * sdt;
    M.wheelie = Math.max(-0.18, Math.min(0.38, M.wheelie + M.wheelieRate * sdt));

    // 7. Realistische Fahrer-Koerperverlagerung (Hanging-Off + Knee-Down!)
    // Der Fahrer verlagert sein Gewicht sanft und etwas VOR dem vollen Schraeglagenwinkel zur Kurveninnenseite!
    const hangZiel = Math.max(-1, Math.min(1, (M.lean / Math.max(0.25, maxLeanRad * 0.85)) * 0.82 + steerCmd * 0.28 * speedBlend));
    M.hangOff += (hangZiel - M.hangOff) * Math.min(1, sdt * 7.5);
    // Linkes Knie klappt bei Linkskurve (lean < 0, hangOff < 0) weit heraus; rechtes bei Rechtskurve!
    const kLZiel = Math.max(0, Math.min(1, (-M.hangOff - 0.14) / 0.62));
    const kRZiel = Math.max(0, Math.min(1, ( M.hangOff - 0.14) / 0.62));
    M.kneeL += (kLZiel - M.kneeL) * Math.min(1, sdt * 9.5);
    M.kneeR += (kRZiel - M.kneeR) * Math.min(1, sdt * 9.5);

    // Rad-Drehung (Hinterrad dreht bei Powerslide schneller!)
    M.wheelRotF = (M.wheelRotF + M.vx * sdt / P.rV) % (Math.PI * 2);
    M.wheelRotR = (M.wheelRotR + M.vx * (1 + M.rearSlip * 0.55) * sdt / P.rH) % (Math.PI * 2);

    // Powerslide-Rauch am Hinterrad
    if (M.rearSlip > 0.22 && typeof vfRauchSchritt === 'function') {
      vfRauchSchritt(sdt, M.vx, true);
    }

    vfMotoSyncApp(M, st, gasIn, brIn);
  }

  function vfMotoSyncApp(M, st, gasIn, brIn) {
    VF.ax = M.ax;
    VF.ay = M.ay;
    VF.lenkWinkel = M.steerHead;
    VF.raddreh = M.wheelRotR;
    VF.pitch = M.wheelie - M.forkDive * 0.35;
    if (!VF.feder) VF.feder = { z: 0, vz: 0, th: 0, vth: 0, ph: 0, vph: 0 };
    VF.feder.z = M.rearSquat * 0.4 + M.forkDive * 0.4;
    VF.feder.th = M.forkDive * 0.55 - M.rearSquat * 0.45 - M.wheelie;
    VF.feder.ph = M.lean;
    // Sync mit physEngine fuer Tacho, Drehzahlmesser, Gang, Bremslicht & Motorsound!
    if (st) {
      const mEcht = (VF.frei && VF.frei.massstab > 0) ? VF.frei.massstab : 0;
      const sc = mEcht > 0 ? (100 * TRACK_UNITS_PER_CM / mEcht) : (typeof REAL_SCALE === 'number' ? REAL_SCALE : 1);
      st.speedKmh = (M.vx * 3.6) / Math.max(0.01, sc);
      st.gear = M.gang;
      st.rpm = M.rpm;
      st.rpmFrac = M.rpmFrac;
      st.gLong = Math.max(-2, Math.min(2, M.ax / 9.81));
      st.gLat = Math.max(-2.5, Math.min(2.5, M.ay / 9.81));
      st.rearSlip = M.rearSlip;
    }
    if (typeof physEngine !== 'undefined' && physEngine && physEngine.outputs) {
      if (!physEngine.outputs.lights) physEngine.outputs.lights = {};
      physEngine.outputs.lights.brake = brIn > 0.08;
    }
  }

  // ---- Pro Bild: 3D-Matrizen fuer Motorrad-Schraeglage, Gabel-Gegenlenken, Raeder & Hanging-Off-Fahrer ----
  // OmegaSim-Achsen (+X links, +Y oben, +Z vorn):
  //   vfRz(a): +X -> (+X cos a, +X sin a) => a > 0 hebt links (+X), kippt Motorrad nach RECHTS (+lean)!
  //   vfRx(a): +Z -> (+Z cos a, -Z sin a) => a < 0 hebt Nase (Wheelie!), a > 0 taucht Nase (Bremsen!)
  //   vfRy(a): +Z -> (+Z sin a, +Z cos a) => a > 0 dreht Nase nach LINKS (+X); a < 0 nach RECHTS (-X)!
  function vfMotoBild() {
    const M = VF.moto, mod = VF.modell;
    if (!M || !mod || !mod.meta || !mod.meta.motorrad || !mod.meta.moto) return;
    const rig = mod.meta.moto;
    const P = M.P;
    const s = VF_EINHEITEN_JE_M;
    const lage = vfMal(vfLage(VF.x, VF.y, VF.h), vfS(s, s, s));

    // 1. Motorrad-Gesamtlage: kippt exakt um den Reifen-Aufstandspunkt (y = 0, x = +-tireWidth/2*sin(lean))!
    // Durch den runden Reifenquerschnitt wandert der Kontaktpunkt leicht zur Kurveninnenseite -> kein Boden-Schweben!
    const contactShiftX = -Math.sin(M.lean) * 0.048;
    const pitchRad = (M.forkDive * 0.42 - M.rearSquat * 0.35) - M.wheelie;
    const zPivot = M.wheelie > 0.01 ? rig.rearAxle[2] : (M.wheelie < -0.01 ? rig.frontAxle[2] : 0.0);
    const bikeW = vfKette(
      lage,
      vfT(contactShiftX, 0, zPivot),
      vfRz(M.lean),
      vfRx(pitchRad),
      vfT(-contactShiftX, -(M.forkDive * 0.25 + M.rearSquat * 0.25), -zPivot)
    );
    mod.motoW = bikeW;

    // 2. Lenkbare Telegabel um echte 26-Grad-Lenkkopfachse + Gabel-Eintauchen!
    const sh = rig.steerHead, rake = (rig.rakeDeg || 26) * Math.PI / 180;
    const forkSteer = vfKette(
      bikeW,
      vfT(sh[0], sh[1], sh[2]),
      vfRx(-rake),
      vfRy(-M.steerHead),   // +steerHead = rechts -> -vfRy
      vfRx(rake),
      vfT(-sh[0], -sh[1], -sh[2])
    );

    // 3. Vorder- & Hinterrad (Vorderrad lenkt + federt entlang Gabelachse ein + rotiert!)
    const fa = rig.frontAxle, ra = rig.rearAxle;
    const diveDy = M.forkDive * Math.cos(rake), diveDz = -M.forkDive * Math.sin(rake);
    const wheelFW = vfKette(
      forkSteer,
      vfT(fa[0], fa[1] + diveDy, fa[2] + diveDz),
      vfRx(M.wheelRotF),
      vfT(-fa[0], -fa[1], -fa[2])
    );
    const wheelRW = vfKette(
      bikeW,
      vfT(ra[0], ra[1] + M.rearSquat * 0.65, ra[2]),
      vfRx(M.wheelRotR),
      vfT(-ra[0], -ra[1], -ra[2])
    );

    // 4. Artikulierter 3D-Rennfahrer: Hanging-Off (Huefte rutscht nach innen), Torso-Lean + Aero-Tuck,
    //    Helm-Horizontausgleich & Apex-Blick, sowie Knee-Down-Beinabspreizung!
    // Hinweis Vorzeichen: +hangOff = Rechtskurve -> Innen ist RECHTS = -X in OmegaSim!
    const hShiftX = -M.hangOff * P.riderHangMax;
    const hShiftY = -Math.abs(M.hangOff) * 0.035;
    const pelvP = rig.pelvisPivot, torP = rig.torsoPivot, neckP = rig.neckPivot;
    const hipL = rig.hipL, hipR = rig.hipR;

    const pelvisW = vfKette(
      bikeW,
      vfT(pelvP[0] + hShiftX, pelvP[1] + hShiftY, pelvP[2]),
      vfRz(M.hangOff * 0.16),
      vfT(-pelvP[0], -pelvP[1], -pelvP[2])
    );

    // Oberkoerper: kippt staerker in die Kurve (+0.32 * hangOff), duckt sich bei hohem Tempo tief ueber den Tank (tuck)!
    const tuckPitch = M.tuck * 0.36 - Math.max(0, -M.ax / 9.81) * 0.10;   // +vfRx kippt Oberkoerper nach vorn/unten!
    const torsoW = vfKette(
      bikeW,
      vfT(torP[0] + hShiftX * 1.12, torP[1] + hShiftY - M.tuck * 0.045, torP[2] + M.tuck * 0.035),
      vfRz(M.hangOff * 0.30),
      vfRx(tuckPitch),
      vfT(-torP[0], -torP[1], -torP[2])
    );

    // Helm: bleibt deutlich waagerechter zum Horizont (-55 % der Gesamt-Schraeglage!) und schaut in den Scheitelpunkt!
    const totalTorsoRoll = M.lean + M.hangOff * 0.30;
    const headCounterRoll = -totalTorsoRoll * 0.56;
    const apexYaw = -M.hangOff * 0.24;     // Rechtskurve (+hangOff) -> Kopf dreht nach rechts (-vfRy)!
    const headPitchUp = -tuckPitch * 0.72; // bei Aero-Tuck hebt Fahrer den Blick nach vorn!
    const headW = vfKette(
      torsoW,
      vfT(neckP[0], neckP[1], neckP[2]),
      vfRy(apexYaw),
      vfRz(headCounterRoll),
      vfRx(headPitchUp),
      vfT(-neckP[0], -neckP[1], -neckP[2])
    );

    // Linkes & rechtes Bein: kurveninneres Knie schwenkt weit heraus Richtung Asphalt (Knee-Down!),
    // kurvenaeusseres Bein schmiegt sich eng an den Tank!
    const kMax = (P.kneeOutMaxDeg || 38) * Math.PI / 180;
    const legLW = vfKette(
      bikeW,
      vfT(hipL[0] + hShiftX * 0.85, hipL[1] + hShiftY, hipL[2]),
      vfRy(M.kneeL * kMax * 0.55),     // Knie nach aussen-vorn (+X = links -> +vfRy dreht nach links!)
      vfRz(-M.kneeL * kMax * 0.78),    // Abduktion nach links aussen!
      vfT(-hipL[0], -hipL[1], -hipL[2])
    );
    const legRW = vfKette(
      bikeW,
      vfT(hipR[0] + hShiftX * 0.85, hipR[1] + hShiftY, hipR[2]),
      vfRy(-M.kneeR * kMax * 0.55),    // Knie nach rechts aussen (-vfRy!)
      vfRz(M.kneeR * kMax * 0.78),     // Abduktion nach rechts aussen!
      vfT(-hipR[0], -hipR[1], -hipR[2])
    );

    // Alle animierten Teile in M.animW (auf voll + LOD!) eintragen
    const setMap = (sub) => {
      if (!sub || !sub.aufbauTeile) return;
      const map = mod.animW || (mod.animW = new Map());
      const forkSet = rig.forkParts || [];
      for (const t of sub.aufbauTeile) {
        const n = t.name;
        if (forkSet.indexOf(n) >= 0) map.set(t, forkSteer);
        else if (n === rig.frontWheel) map.set(t, wheelFW);
        else if (n === rig.rearWheel) map.set(t, wheelRW);
        else if (n === rig.pelvisPart) map.set(t, pelvisW);
        else if (n === rig.torsoPart) map.set(t, torsoW);
        else if (n === rig.headPart) map.set(t, headW);
        else if (n === rig.legLPart) map.set(t, legLW);
        else if (n === rig.legRPart) map.set(t, legRW);
        else map.set(t, bikeW);
      }
      if (sub.glasTeile) {
        for (const t of sub.glasTeile) {
          if (forkSet.indexOf(t.name) >= 0) map.set(t, forkSteer);
          else map.set(t, bikeW);
        }
      }
    };
    mod.animW = new Map();
    setMap(mod);
    if (mod.lod) setMap(mod.lod);
  }

  // ---- Motorrad-Kameras (Helm-Kamera mit Horizont-Stabilisierung + dynamische Verfolger-Kamera) ----
  function vfMotoKamera(id, fx, fz, dt) {
    const M = VF.moto;
    if (!M) return null;
    const s = VF_EINHEITEN_JE_M;
    const lx = fz, lz = -fx;   // +X Modell (links) in Weltkoordinaten
    const rx = -fz, rz = fx;   // -X Modell (rechts) in Weltkoordinaten

    // 1. Helm- / Cockpit-Ansicht (Ride-5-/MotoGP-Gefuehl: faehrt mit Hanging-Off & Tuck mit + 42 % Horizont-Stabilisierung!)
    if (id === 'cockpit' || id === 'haube') {
      const P = M.P;
      const isHood = (id === 'haube');
      const ckEye = (!isHood && VF.modell && VF.modell.vrCockpit && VF.modell.vrCockpit.meta && Array.isArray(VF.modell.vrCockpit.meta.vr_eye))
        ? VF.modell.vrCockpit.meta.vr_eye : null;
      const eyeY = ckEye ? (ckEye[1] - 0.025) : 1.44;
      const eyeZ = ckEye ? (ckEye[2] - 0.075) : -0.02;
      const baseY = isHood ? 1.24 : (eyeY - M.tuck * 0.14);
      const baseZ = isHood ? 0.30 : (eyeZ + M.tuck * 0.12);
      const baseX = isHood ? 0.0 : (-M.hangOff * P.riderHangMax * 1.25);
      // Auge rotiert mit Motorrad-Schraeglage um Reifen-Aufstandspunkt!
      const cL = Math.cos(M.lean), sL = Math.sin(M.lean);
      const xLoc = baseX * cL - baseY * sL;
      const yLoc = Math.max(0.42, baseX * sL + baseY * cL);
      const zLoc = baseZ;
      const auge = [
        VF.x + (lx * xLoc + fx * zLoc) * s,
        yLoc * s,
        VF.y + (lz * xLoc + fz * zLoc) * s,
      ];
      // Blick leicht in den Kurvenscheitelpunkt + 42 % Horizont-Ausgleich (spuerbare Schraeglage ohne Schwindel!)
      const apexRad = M.hangOff * 0.085;
      const rB = VF.h * Math.PI / 180 + apexRad;
      const bFx = Math.sin(rB), bFz = -Math.cos(rB);
      const camRoll = M.lean * (isHood ? 0.65 : 0.56);
      const sinkt = Math.tan((isHood ? 0.085 : 0.178) - M.wheelie * 0.45 + M.forkDive * 0.45) * 30;
      const kc = {
        auge,
        ziel: [auge[0] + bFx * 30, auge[1] - sinkt, auge[2] + bFz * 30],
        oben: [rx * Math.sin(camRoll), Math.cos(camRoll), rz * Math.sin(camRoll)],
        fov: isHood ? 72 : (72 + Math.min(8, (M.vx * 3.6) / 28)),
        nah: 0.05,
      };
      VF.kam = kc.auge;
      return kc;
    }

    // 2. Verfolger-Kameras ('verfolger' / 'nah' / 'naeher'): nah am schlanken Motorrad mit dynamischem Apex-Blick!
    if (id === 'verfolger' || id === 'nah' || id === 'naeher') {
      const nah = id === 'nah', naeher = id === 'naeher';
      const hinten = (naeher ? 2.55 : nah ? 3.25 : 4.15) * s;
      const hoehe  = (naeher ? 1.48 : nah ? 1.72 : 2.02) * s;
      const zielH  = (naeher ? 0.96 : nah ? 1.02 : 1.08) * s;
      const vor    = (naeher ? 5.0 : nah ? 6.5 : 8.0) * s;
      // Kamera schwenkt weich zur Kurveninnenseite, damit man Schraeglage & Knee-Down optimal sieht!
      const apexBlick = M.hangOff * 0.14;
      const rK = VF.h * Math.PI / 180 + apexBlick;
      const fxK = Math.sin(rK), fzK = -Math.cos(rK);
      const seitOff = -M.hangOff * 0.24 * s;
      const sollRel = [-fxK * hinten + lx * seitOff, hoehe, -fzK * hinten + lz * seitOff];
      const tau = naeher ? 0.06 : nah ? 0.08 : 0.12;
      const a = 1 - Math.exp(-Math.max(0, dt || 0.016) / tau);
      VF.kamRel = (VF.kam && VF.kamRel) ? VF.kamRel.map((q, i) => q + (sollRel[i] - q) * a) : sollRel;
      VF.kam = [VF.x + VF.kamRel[0], VF.kamRel[1], VF.y + VF.kamRel[2]];
      const chaseRoll = M.lean * 0.18;
      return {
        auge: VF.kam,
        ziel: [VF.x + fxK * vor, zielH, VF.y + fzK * vor],
        oben: [rx * Math.sin(chaseRoll), Math.cos(chaseRoll), rz * Math.sin(chaseRoll)],
        fov: naeher ? 62 : nah ? 58 : 56,
        nah: 0.2,
      };
    }
    return null;
  }
