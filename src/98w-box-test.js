  // ===== SELBSTTESTS: BOXENSTOPP (70-race.js, 90-ghosts.js), v2.1.22 =====
  // BESTELLT (28.12.2026): "prüf die Implementierung des Pitstops im verschiedenen Varianten mit dem Pitstop Bahnelement (bzw den beiden elementen)".
  // Gestellte Uhr und gestellte Autos auf einer Strecke mit Boxengasse (Teil 3: 0x0e Einfahrt/Hauptspur, 0x0f Bucht); danach steht alles wieder wie vorher.
  function boxUmgebung(fn) {
    const P = zusatzPlaetze(), e = physEngine, tiefe = (x) => JSON.parse(JSON.stringify(x));
    const m = { zeit: rennZeitJetzt, pause: rennPauseAktiv, hud: showHudToast, sound: soundEnabled, garage: garage.slice(), tiles: currentTrackTiles, tm: trackMode, vf: VF.aktiv, vp2: VF.p2, boxN: VF.boxN, trig: pitTrigger, an: pitLaneEnabled, modus: pitModus,
      fh: fahrhilfeModus, zwei: zweiSpieler, auto: playerCar, kmh: e.state.speedKmh, thr: throttleY, sx: steerX, fuel, dmg: damage, ty: tyres, mw: mischungWunsch, vor: pitVorwahl, rearm: pitRearmBlockedUntil, tick: pitLastTick, phys: physicsEnabled, crash: crashDetectionEnabled,
      drain: fuelDrainPerSec, eff: e.config.tyreEffect, rs: raceState, flag: flagState, form: raceFormationLap, box: ghostCfg.pitBoxengasse, pAn: ghostCfg.pitAn, wetter: weather,
      z: P.map((z) => ({ car: z.car, thr: z.throttle, st: z.steer, box: tiefe(z.box), tank: z.tank.stand, ziel: z.tankZiel, rf: z.reifen, mw: z.mischungWunsch, dmg: z.schaden.wert, kmh: z.motor.state.speedKmh, eff: z.motor.config.tyreEffect, lt: z.lastTime })) };
    const u = { T: 5000000, hud: [], gesagt: (x) => u.hud.filter((h) => h.indexOf(x) >= 0).length };
    // Rechnet s Sekunden in Schritten von 50 ms; bricht ab, sobald schritt() wahr zurueckgibt. Rueckgabe: vergangene Sekunden.
    u.lauf = (s, schritt) => { for (let i = 1; i <= Math.round(s * 20); i++) { u.T += 50; if (schritt()) return i / 20; } return s; };
    try {
      rennZeitJetzt = () => u.T; rennPauseAktiv = () => false; showHudToast = (x) => { u.hud.push(String(x)); }; soundEnabled = false;
      setPitState('off'); dashBoxZuruecksetzen(); pitRearmBlockedUntil = 0; pitLastTick = null; pitPlaetze.fill(null);
      const tiles = codeToTrack('SGR2G2R2').tiles.map((x) => Object.assign({}, x)); tiles.splice(3, 0, { type: TILE_TYPE.PIT });
      currentTrackTiles = tiles; trackMode = 'on'; VF.aktiv = false; pitTrigger = 'anywhere'; pitLaneEnabled = true; pitModus = 'standard'; fahrhilfeModus = 'aus'; zweiSpieler = false; raceState = 'idle'; flagState = 'green'; raceFormationLap = false;
      physicsEnabled = true; crashDetectionEnabled = true; fuelDrainPerSec = 1; e.config.tyreEffect = 1; damage = 0; fuel = 100; weather = 'dry'; tyres = 'mittel'; mischungWunsch = null; pitVorwahl = { refuel: null, tyres: null, repair: null };
      e.state.speedKmh = 0; throttleY = 0; steerX = 0; ghostCfg.pitAn = true; ghostCfg.pitBoxengasse = true; garage.length = 0;
      playerCar = { role: 'player', alias: 'Eins', device: { id: 'box-1' }, ghost: { tileIndex: 0 } }; garage.push(playerCar);
      for (const z of P) { z.car = null; z.throttle = 0; z.steer = 0; boxLeeren(z, 'aus'); Object.assign(z.box, { drin: false, buchtSeit: 0, stehtSeit: 0, fremd: 0, erledigt: false, sperreBis: 0 }); z.motor.state.speedKmh = 0; z.motor.config.tyreEffect = 1; z.tankZiel = 100; z.reifen = 'mittel'; z.mischungWunsch = null; tankFuellenVon(z, 100); schadenSetzenVon(z, 0); }
      // Spieler nr bekommt ein Auto: kachel = Kachelcode, teil = Teil der Strecke, hilfe = Fahrhilfe.
      u.auto = (nr, kachel, teil, hilfe) => { const z = zusatzPlatz(nr); z.car = { role: 'player' + nr, alias: 'P' + nr, device: { id: 'box-' + nr }, tileCode: kachel, fahrhilfe: hilfe || 'aus', ghost: { tileIndex: teil }, testSenke: [] }; garage.push(z.car); zweiSpieler = true; z.throttle = 0; z.motor.state.speedKmh = 0; return z; };
      return fn(u);
    } finally {
      for (const z of P) { boxLeeren(z, 'aus'); stopPitLoopsFuer(z.nr); }
      setPitState('off'); dashBoxZuruecksetzen(); pitPlaetze.fill(null); garage.length = 0; m.garage.forEach((c) => garage.push(c));
      rennZeitJetzt = m.zeit; rennPauseAktiv = m.pause; showHudToast = m.hud; soundEnabled = m.sound; currentTrackTiles = m.tiles; trackMode = m.tm; VF.aktiv = m.vf; VF.p2 = m.vp2; VF.boxN = m.boxN; pitTrigger = m.trig; pitLaneEnabled = m.an; pitModus = m.modus;
      fahrhilfeModus = m.fh; zweiSpieler = m.zwei; playerCar = m.auto; e.state.speedKmh = m.kmh; throttleY = m.thr; steerX = m.sx; fuel = m.fuel; damage = m.dmg; tyres = m.ty; mischungWunsch = m.mw; pitVorwahl = m.vor; pitRearmBlockedUntil = m.rearm; pitLastTick = m.tick; physicsEnabled = m.phys; crashDetectionEnabled = m.crash;
      fuelDrainPerSec = m.drain; e.config.tyreEffect = m.eff; raceState = m.rs; flagState = m.flag; raceFormationLap = m.form; ghostCfg.pitBoxengasse = m.box; ghostCfg.pitAn = m.pAn; weather = m.wetter;
      P.forEach((z, i) => { const a = m.z[i]; z.car = a.car; z.throttle = a.thr; z.steer = a.st; Object.assign(z.box, a.box); z.tank.stand = a.tank; z.tankZiel = a.ziel; z.reifen = a.rf; z.mischungWunsch = a.mw; schadenSetzenVon(z, a.dmg); z.motor.state.speedKmh = a.kmh; z.motor.config.tyreEffect = a.eff; z.lastTime = a.lt; });
      applySurface(); applySpeedLimit(); refreshPitThrottleLock(); updatePitUI();
    }
  }

  stAdd('Boxenstopp v2.1.22: mitten im Stopp umgewaehlt - Reifen werden montiert, Tanken laeuft wieder an, im Minigame kostet es seine Zeit', () => boxUmgebung((u) => {
    const f = [], mass = [], los = () => { pitTrigger = 'anywhere'; currentTrackTiles = codeToTrack('SGR2G2R2').tiles; setPitState('off'); setPitState('limited'); pitLaneTick(); return pitState === 'servicing'; };
    // 1. Standard: nur Tanken geplant, nach 1 s kommen harte Reifen dazu.
    pitVorwahl = { refuel: 100, tyres: false, repair: false }; fuel = 50; mischungWunsch = 'hart'; physEngine.state.tyreWear = 0.6; physEngine.state.tyreWear4.fill(0.6);
    if (!los()) f.push('Stopp beginnt nicht');
    u.lauf(1, () => { pitLaneTick(); });
    if (tyres !== 'mittel') f.push('Reifen ohne Auftrag gewechselt'); pitToggle('tyres', true);
    if (tyres !== 'hart') f.push('mitten im Stopp gewaehlte Reifen nicht montiert (' + tyres + ')'); if (physEngine.state.tyreWear4.some((x) => x > 0)) f.push('neue Reifen abgenutzt');
    requestPitStop(); if (pitState !== 'servicing') f.push('Abbruch, obwohl Raeder ab sind');
    const s1 = 1 + u.lauf(12, () => { pitLaneTick(); return pitReady; });
    if (!(s1 > 1 + pitTyreTarget - 0.1 && s1 < 1 + pitTyreTarget + 0.2)) f.push('Reifen ab 1 s: fertig nach ' + s1.toFixed(2) + ' s, erwartet ' + (1 + pitTyreTarget).toFixed(2));
    if (Math.abs(fuel - 100) > 0.1) f.push('Tank ' + fuel.toFixed(1));
    // 2. Fertig ist fertig: ab da aendert Umwaehlen nichts mehr.
    pitToggle('tyres'); pitToggle('refuel'); if (!pitReady || !pitPlan.tyres || pitPlan.refuel !== 100 || pitThrottleLock) f.push('nach "Fertig" noch umwaehlbar');
    // 3. Tanken wieder aufgemacht und wieder zu: kein Abtanken, die Pumpe laeuft nur, wenn etwas fehlt.
    pitVorwahl = { refuel: 0, tyres: true, repair: false }; fuel = 40; if (!los()) f.push('zweiter Stopp beginnt nicht');
    u.lauf(1, () => { pitLaneTick(); }); if (fuel !== 40) f.push('ungefragt getankt'); pitToggle('refuel', 100); u.lauf(1, () => { pitLaneTick(); });
    if (!(fuel > 58 && fuel < 64)) f.push('nach 1 s Tanken ' + fuel.toFixed(1) + ' statt 62'); pitToggle('refuel', 50);
    if (!pitDone.refuel) f.push('ueber dem Ziel laeuft die Pumpe weiter'); const vorher = fuel; u.lauf(1, () => { pitLaneTick(); }); if (fuel !== vorher) f.push('abgetankt');
    // 4. Minigame: erst nach 4,5 s Tanken dazu. Vorher lief es anteilig mit und kostete fast nichts.
    pitModus = 'minigame'; pitVorwahl = { refuel: 0, tyres: true, repair: false }; fuel = 10; if (!los() || !pitSpiel) f.push('Minigame beginnt nicht');
    u.lauf(4.5, () => { pitLaneTick(); }); if (pitReady) f.push('Minigame zu frueh fertig'); pitToggle('refuel', 100); let steil = 0, alt = fuel;
    const s4 = 4.5 + u.lauf(20, () => { pitLaneTick(); steil = Math.max(steil, (fuel - alt) / 0.05); alt = fuel; return pitReady; }), soll = 4.5 + 90 / PIT_FUEL_PER_SEC + PIT_ERHOL_BASE;
    if (Math.abs(s4 - soll) > 0.25) f.push('Minigame fertig nach ' + s4.toFixed(2) + ' s statt ' + soll.toFixed(2)); if (steil > PIT_FUEL_PER_SEC * 1.1) f.push('tankt mit ' + steil.toFixed(0) + ' %/s'); if (Math.abs(fuel - 100) > 0.1) f.push('Minigame-Tank ' + fuel.toFixed(1));
    // 5. Und ohne Umwaehlen bleibt alles beim Alten; die erspielte Zeit bleibt auch nach dem Umwaehlen erhalten.
    pitVorwahl = { refuel: 100, tyres: false, repair: false }; fuel = 12; los(); const s5 = u.lauf(20, () => { pitLaneTick(); return pitReady; }); if (Math.abs(s5 - (5 + PIT_ERHOL_BASE)) > 0.15) f.push('Minigame ohne Umwaehlen ' + s5.toFixed(2) + ' s statt 6');
    pitVorwahl = { refuel: 0, tyres: true, repair: false }; fuel = 10; los(); let i = 0;
    const s6 = u.lauf(20, () => { pitLaneTick(); if (pitSpiel && !pitSpiel.vorbei && i < 5 && pitStandElapsed >= 0.4 * (i + 1)) { pitSpielTaste(pitSpiel.folge[pitSpiel.i]); i++; } if (i === 5 && pitStandElapsed >= 2.5 && !pitPlan.refuel) pitToggle('refuel', 100); return pitReady; });
    if (!(s6 < 2.5 + 90 / PIT_FUEL_PER_SEC + PIT_ERHOL_BASE + 0.2)) f.push('erspielte Zeit nach dem Umwaehlen verloren (' + s6.toFixed(2) + ' s)');
    mass.push('Reifen ab 1 s montiert, fertig nach ' + s1.toFixed(1) + ' s', 'Minigame mit spaetem Tanken ' + s4.toFixed(1) + ' s');
    return { ok: !f.length, mass: f.length ? f.join(' | ') : mass.join('; ') };
  }));

  stAdd('Boxenstopp v2.1.22: Spieler 2 bis 4 in der Boxengasse - Service nur in der Bucht 0x0f, Reifen kosten Zeit, ein Stopp je Besuch, Fahrhilfe haelt und gibt sanft frei', () => boxUmgebung((u) => {
    const f = [], mass = [];
    for (const nr of [2, 3]) {
      const z = u.auto(nr, 0x02, 1), B = z.box, tick = () => { boxTickVon(z); }, P = 'P' + nr + ' ';
      const fahr = (kachel, teil) => { z.car.tileCode = kachel; z.car.ghost.tileIndex = teil; z.motor.state.speedKmh = 1; z.throttle = 0.5; u.lauf(0.2, tick); }, halt = () => { z.motor.state.speedKmh = 0; z.throttle = 0; };
      // 1. Auf der Bahn und auf der Einfahrt gibt es nichts, und es wird gesagt, wohin.
      tankFuellenVon(z, 30); schadenSetzenVon(z, 20); z.mischungWunsch = 'hart'; u.hud.length = 0; boxAnfordernVon(z); u.lauf(2, tick);
      if (B.lage !== 'angefordert') f.push(P + 'Service auf 0x02: ' + B.lage); if (u.gesagt(t('In die Boxengasse fahren')) !== 1) f.push(P + 'Hinweis Boxengasse ' + u.gesagt(t('In die Boxengasse fahren')) + 'x');
      fahr(0x0e, 3); halt(); u.lauf(2, tick); if (B.lage !== 'angefordert') f.push(P + 'Service auf 0x0e: ' + B.lage); if (u.gesagt(t('In die Boxenbucht rechts fahren')) !== 1) f.push(P + 'Hinweis Bucht ' + u.gesagt(t('In die Boxenbucht rechts fahren')) + 'x');
      if (z.tank.stand !== 30) f.push(P + 'ausserhalb getankt');
      // 2. In der Bucht alles, und zwar gleichzeitig; die Raeder sind so lange ab wie bei Auto 1, solange geht weder Gas noch Abbruch.
      fahr(0x0f, 3); halt(); const s = u.lauf(15, () => { tick(); if (B.lage === 'service' && !B.reifenFertig) { if (boxDeckelVon(z) !== 0) { f.push(P + 'Gas trotz Reifenwechsel'); return true; } if (boxAnfordernVon(z) || B.lage !== 'service') { f.push(P + 'Abbruch beim Reifenwechsel'); return true; } } return B.fertig; });
      const reif = B.reifenS, soll = Math.max(reif, 70 / PIT_FUEL_PER_SEC); if (!(B.reifenS > 3 && B.reifenS < 5)) f.push(P + 'Reifenwechsel ' + B.reifenS); if (!B.fertig || s < soll - 0.05 || s > soll + 1.2) f.push(P + 'fertig nach ' + s.toFixed(2) + ' s, erwartet ab ' + soll.toFixed(2));
      if (z.reifen !== 'hart' || Math.abs(z.tank.stand - 100) > 0.1 || schadenVon(nr) > 0.05) f.push(P + 'Reifen ' + z.reifen + ', Tank ' + z.tank.stand.toFixed(1) + ', Schaden ' + schadenVon(nr).toFixed(1));
      // 3. Losgefahren und noch einmal in der Bucht gehalten: kein zweiter Stopp. Erst beim naechsten Besuch wieder, dann auch ohne Knopf.
      z.throttle = 0.6; z.motor.state.speedKmh = 0.6; u.lauf(0.2, tick); if (B.lage !== 'aus') f.push(P + 'endet beim Losfahren nicht'); halt(); u.lauf(8, tick); if (B.lage !== 'aus') f.push(P + 'zweiter Stopp im selben Besuch');
      fahr(0x02, 4); fahr(0x02, 0); fahr(0x0e, 3); fahr(0x0f, 3); u.lauf(1, tick); if (B.lage !== 'aus') f.push(P + 'Stopp beim Durchfahren'); halt(); const auto = u.lauf(2, () => { tick(); return B.lage === 'service'; });
      if (!(auto >= 0.2 && auto < 0.4)) f.push(P + 'Stopp ohne Knopf nach ' + auto.toFixed(2) + ' s');
      u.lauf(8, tick); fahr(0x02, 4); if (B.lage !== 'aus' || B.drin) f.push(P + 'Bucht verlassen, Stopp laeuft weiter');
      // 4. Nichts zu tun (Reifen nicht simuliert, Tank voll, heil): 5 s stehen wie Auto 1.
      const eff = physEngine.config.tyreEffect; physEngine.config.tyreEffect = 0; u.T += 9000; fahr(0x0f, 3); halt(); boxAnfordernVon(z); const leer = u.lauf(9, () => { tick(); return B.fertig; }); physEngine.config.tyreEffect = eff;
      if (Math.abs(leer - PIT_EMPTY_STOP_S) > 0.2) f.push(P + 'leerer Stopp ' + leer.toFixed(2) + ' s'); boxEndeVon(z, 'fertig'); fahr(0x02, 4);
      if (nr === 2) mass.push('Service nur auf 0x0f, ' + s.toFixed(1) + ' s mit ' + reif.toFixed(1) + ' s Reifen'); else mass.push('ohne Knopf nach ' + auto.toFixed(2) + ' s'); garage.pop(); z.car = null;
    }
    // 5. Mit Fahrhilfe haelt die Firmware das Auto in der Bucht: der Stopp beginnt von selbst, das Gas bleibt zu, danach geht es sanft hinaus.
    const z = u.auto(2, 0x02, 0, 'voll'), B = z.box, tick = () => { boxTickVon(z); }; tankFuellenVon(z, 60); z.throttle = 0.5; z.motor.state.speedKmh = 1; u.T += 9000; u.lauf(0.2, tick);
    z.car.tileCode = 0x0f; z.car.ghost.tileIndex = 3; const an = u.lauf(2, () => { tick(); return B.lage === 'service'; }); if (!(an >= 0.2 && an < 0.4)) f.push('Fahrhilfe: Stopp nach ' + an.toFixed(2) + ' s'); if (z.motor.state.speedKmh !== 0) f.push('Fahrhilfe: Tacho laeuft weiter');
    let auf = 0; u.lauf(12, () => { tick(); if (!B.fertig) auf = Math.max(auf, boxDeckelVon(z)); return B.fertig; }); if (auf !== 0 || !B.fertig) f.push('Fahrhilfe: Gas im Stopp ' + auf + ', fertig ' + B.fertig);
    z.motor.state.speedKmh = 0.6; tick(); if (B.lage !== 'aus') f.push('Fahrhilfe: endet nicht'); const r0 = boxDeckelVon(z); u.T += PIT_BOX_EXIT_RAMPE_MS / 2; const r1 = boxDeckelVon(z); u.T += PIT_BOX_EXIT_RAMPE_MS; const r2 = boxDeckelVon(z);
    if (!(r0 < 0.4 && r1 > r0 + 0.2 && r1 < 0.9 && r2 === 1)) f.push('Rampe ' + [r0, r1, r2].map((x) => x.toFixed(2)).join('/')); mass.push('Rampe ' + r0.toFixed(2) + ' > ' + r1.toFixed(2) + ' > 1');
    // 6. Lenkung mit Fahrhilfe: mit Boxenwunsch hinein, ohne vorbei, im Stand und hinaus gerade.
    const L = (hilfe, lage, kachel, teil, st, mehr) => { boxLeeren(z, lage); Object.assign(B, { drin: false, buchtSeit: 0, erledigt: false }, mehr); z.car.fahrhilfe = hilfe; z.car.tileCode = kachel; z.car.ghost.tileIndex = teil; z.steer = st; if (kachel === 0x0e || kachel === 0x0f) B.drin = true; if (kachel === 0x0f && !B.buchtSeit) B.buchtSeit = u.T; return boxMitlenkLenkVon(z, st); };
    for (const [soll, ...a] of [[0.1, 'aus', 'angefordert', 0x0e, 3, 0.1], [1, 'voll', 'angefordert', 0x02, 2, 0], [0, 'voll', 'angefordert', 0x02, 5, 0], [1, 'voll', 'angefordert', 0x0e, 3, 0], [1, 'voll', 'angefordert', 0x0f, 3, 0], [0, 'voll', 'angefordert', 0x0f, 3, 0, { buchtSeit: 1 }], [0, 'voll', 'service', 0x0f, 3, 0.8],
      [-0.2, 'voll', 'aus', 0x0e, 3, 0], [1, 'voll', 'aus', 0x0e, 3, 0.6], [0, 'voll', 'aus', 0x0f, 3, 0.6, { erledigt: true }], [1, 'quer', 'angefordert', 0x0e, 3, 0.3], [0.1, 'quer', 'angefordert', 0x0e, 3, 0.1], [0, 'quer', 'service', 0x0f, 3, 0.7], [-0.5, 'quer', 'service', 0x0f, 3, -0.5], [0.4, 'quer', 'aus', 0x0e, 3, 0.4]]) {
      const ist = L(...a); if (Math.abs(ist - soll) > 1e-9) f.push('Lenkung ' + a.slice(0, 5).join('/') + ': ' + ist + ' statt ' + soll);
    }
    // 7. Ohne Auto, im Derby und mit Ausloeser "ueberall": Auto 3 wird auch auf der Bahn bedient, wie bisher.
    z.car = null; boxLeeren(z, 'aus'); if (boxAnfordernVon(z)) f.push('Stopp ohne Auto'); currentTrackTiles = codeToTrack('SGR2G2R2').tiles; const z3 = u.auto(3, 0x02, 1); boxAnfordernVon(z3); u.lauf(0.2, () => { boxTickVon(z3); }); if (z3.box.lage !== 'service') f.push('"ueberall" beginnt nicht: ' + z3.box.lage);
    return { ok: !f.length, mass: f.length ? f.join(' | ') : mass.join('; ') };
  }));

  stAdd('Boxenstopp v2.1.22: eine Bucht, mehrere Autos - NPC und Spieler fahren nicht gleichzeitig hinein, "Box belegt" mit Namen', () => boxUmgebung((u) => {
    const f = [], npc = { role: 'ghost', alias: 'Max', device: { id: 'box-npc' }, sim: false, tileCode: 0x02, tileCount: 3, testSenke: [], ghost: { running: true, tileIndex: 1, pit: null } }; garage.push(npc);
    if (npcTankort() !== 'boxengasse') return { ok: false, mass: 'NPC-Tankort ' + npcTankort() };
    // 1. Der NPC steht in der Bucht: der Spieler hoert es, bleibt mit Fahrhilfe auf der Bahn und behaelt seinen Wunsch.
    npc.ghost.pit = { phase: 'stand', platz: 0 }; pitPlatzBelegen(npc, 0); const name = garageLabel(npc), wo = pitKachelFuer(0);
    if (wo !== 3 || boxNaechste(playerCar) !== 3) f.push('Bucht ' + wo + '/' + boxNaechste(playerCar)); if (boxBelegtVon(3, 1) !== name) f.push('belegt von "' + boxBelegtVon(3, 1) + '"');
    requestPitStop(); if (!u.gesagt(t('Box belegt') + ': ' + name)) f.push('Hinweis fehlt: ' + u.hud.join('/')); fahrhilfeModus = 'voll'; playerCar.ghost.tileIndex = 3; if (pitBoxMitlenkLenk(0) !== -0.2) f.push('faehrt mit Fahrhilfe in die belegte Bucht (' + pitBoxMitlenkLenk(0) + ')');
    if (pitState !== 'limited') f.push('Boxenwunsch weg'); const z = u.auto(2, 0x02, 3, 'voll'); u.hud.length = 0; boxAnfordernVon(z); if (!u.gesagt('P2: ' + t('Box belegt') + ': ' + name)) f.push('P2 ohne Hinweis: ' + u.hud.join('/')); if (boxMitlenkLenkVon(z, 0.1) !== -0.2) f.push('P2 faehrt in die belegte Bucht');
    // 2. Der NPC faehrt weg: beide duerfen wieder; Spieler 1 steht darin, dann ist sie fuer Spieler 2 belegt, und umgekehrt.
    npc.ghost.pit = null; if (boxBelegtVon(3, 1)) f.push('nach dem NPC noch belegt'); if (pitBoxMitlenkLenk(0) !== 1) f.push('freie Bucht wird nicht angefahren'); dashBoxCodePruefen(0x0f, 5); dashBoxCodePruefen(0x0f, 5);
    if (boxBelegtVon(3, 2) !== 'P1' || boxBelegtVon(3, 1)) f.push('P1 in der Bucht: "' + boxBelegtVon(3, 2) + '"/"' + boxBelegtVon(3, 1) + '"'); dashBoxZuruecksetzen(); z.car.tileCode = 0x0f; z.car.ghost.tileIndex = 3; z.motor.state.speedKmh = 1; z.throttle = 0.4; boxTickVon(z); if (boxBelegtVon(3, 1) !== 'P2') f.push('P2 in der Bucht: "' + boxBelegtVon(3, 1) + '"');
    // 3. Ein Spieler will hinein: der NPC bekommt keinen Platz, und eine laufende Anfahrt bricht er ab. Danach geht es wieder.
    z.box.lage = 'aus'; z.box.drin = false; z.box.buchtSeit = 0; z.car.tileCode = 0x02; if (pitPlatzFrei(npc)) f.push('NPC bekommt den Platz, obwohl Spieler 1 hinein will'); npc.ghost.pit = { phase: 'anfahrt', platz: 0, laenge: 4000, at: u.T, grund: 'sprit' }; pitPlatzBelegen(npc, 0); pitTick(npc);
    if (npc.ghost.pit) f.push('NPC faehrt trotzdem an'); setPitState('off'); if (!pitPlatzFrei(npc)) f.push('Platz bleibt gesperrt'); npc.ghost.pit = { phase: 'anfahrt', platz: 0, laenge: 4000, at: u.T, grund: 'sprit' }; pitPlatzBelegen(npc, 0); npc.ghost.tileIndex = 2; pitTick(npc);
    if (!npc.ghost.pit || npc.ghost.pit.phase !== 'box_einfahrt') f.push('NPC faehrt die freie Bucht nicht an');
    // 4. Zwei Buchten: jeder sieht die naechste in Fahrtrichtung.
    currentTrackTiles = currentTrackTiles.slice(); currentTrackTiles.splice(6, 0, { type: TILE_TYPE.PIT }); playerCar.ghost.tileIndex = 4; if (boxNaechste(playerCar) !== 6) f.push('naechste Bucht ab Teil 4: ' + boxNaechste(playerCar)); playerCar.ghost.tileIndex = 7; if (boxNaechste(playerCar) !== 3) f.push('naechste Bucht ab Teil 7: ' + boxNaechste(playerCar));
    return { ok: !f.length, mass: f.length ? f.join(' | ') : 'belegt von ' + name + ' > Hinweis, vorbei, Wunsch bleibt; Spieler haben Vorrang vor NPCs; zwei Buchten richtig' };
  }));

  stAdd('Boxenstopp v2.1.22: jede Meldung beim Boxenstopp in der Sprache der App (Englisch und Spanisch uebersetzt)', () => boxUmgebung((u) => {
    const f = [], m = lang; let n = 0;
    try {
      for (const fn of [setPitState, pitDoubleCheck, onPitMarkerCrossed, pitLaneTick, pitFertig, pitSpielStart, pitOrtText, boxBelegtMelden, boxAnfordernVon, boxEndeVon, boxTickVon, pitUmgewaehlt, pitToggle, pitPlanWorte, requestPitStop, fitTyresForWeather, dashBoxVerlassen]) {
        const q = fn.toString(); for (const x of q.matchAll(/showHudToast\(\s*(['"`])((?:(?!\1).)*)\1/g)) if (/[A-Za-z]{4}/.test(x[2].replace(/\$\{[^}]*\}/g, ''))) f.push(fn.name + ' ohne t(): ' + x[2]);
        for (const x of q.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)) { n++; const k = i18nNorm(x[1]); if (!I18N_EN[k] || !I18N_ES[k]) f.push('fehlt: ' + k); }
      }
      lang = 'en'; pitVorwahl = { refuel: 50, tyres: true, repair: true }; if (/[Tt]anken|Reifen|epari/.test(pitPlanWorte({ refuel: 50, tyres: true, repair: true }))) f.push('Plan deutsch: ' + pitPlanWorte({ refuel: 50, tyres: true, repair: true }));
    } finally { lang = m; }
    return { ok: !f.length && n > 20, mass: f.length ? f.join(' | ') : n + ' Meldungen uebersetzt' };
  }));

  stAdd('Boxenstopp v2.1.22: geteilter Bildschirm - Spieler 2 ohne echtes Auto wird in der virtuellen Boxenbucht bedient', () => boxUmgebung((u) => {
    const f = [], z = zusatzPlatz(2), B = z.box; VF.aktiv = true; VF.p2 = { inBox: false }; VF.boxN = 12; zweiSpieler = true; tankFuellenVon(z, 40);
    if (!boxAnfordernVon(z)) f.push('abgelehnt: ' + u.hud.join('/')); u.lauf(1, () => { boxTickVon(z); }); if (B.lage !== 'angefordert') f.push('Service neben der Bucht'); if (u.gesagt(t('In die Boxengasse fahren')) !== 1) f.push('kein Hinweis: ' + u.hud.join('/'));
    VF.p2.inBox = true; const s = u.lauf(12, () => { boxTickVon(z); return B.fertig; }); if (!B.fertig || Math.abs(z.tank.stand - 100) > 0.1) f.push('nicht bedient: ' + B.lage + ', Tank ' + z.tank.stand.toFixed(1)); z.throttle = 1; z.motor.state.speedKmh = 1; u.lauf(0.1, () => { boxTickVon(z); }); if (B.lage !== 'aus') f.push('endet nicht');
    z.throttle = 0; z.motor.state.speedKmh = 0; VF.boxN = 0; VF.p2.inBox = false; tankFuellenVon(z, 40); boxAnfordernVon(z); u.lauf(0.2, () => { boxTickVon(z); }); if (B.lage !== 'service') f.push('Strecke ohne Bucht: ' + B.lage);
    tankFuellenVon(z, 7); schadenSetzenVon(z, 60); z.motor.state.tyreWear4.fill(0.5); vfSplitFrisch(); if (z.tank.stand !== 100 || schadenVon(2) || z.motor.state.tyreWear4[0] || B.lage !== 'aus') f.push('neue Fahrt mit altem Tank, Schaden oder Reifen');
    if (vfRennenFrisch.toString().indexOf('vfSplitFrisch') < 0 || vfSplitStarten.toString().indexOf('vfSplitFrisch') < 0) f.push('vfSplitFrisch wird nicht gerufen');
    VF.p2 = null; if (boxAnfordernVon(z)) f.push('ohne Auto und ohne geteilten Bildschirm angenommen');
    return { ok: !f.length, mass: f.length ? f.join(' | ') : 'in der Bucht ' + s.toFixed(1) + ' s, ohne Bucht ueberall' };
  }));
