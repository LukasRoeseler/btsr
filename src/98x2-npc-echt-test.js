  // ===== SELBSTTESTS: ECHTE NPCs, VORSCHLAEGE 2.1 BIS 2.7 (29.12.2026), v2.1.35 =====
  // BESTELLT: "Beinechten NPC Vorschlägen nicht den rückweg ab werk an, sonst dort auch alles umsetzen".
  // Ein kleines Feld ohne Funk, mit gestellter Uhr; danach steht alles wieder wie vorher.
  // o: { code: Streckencode, cfg: Werte fuer ghostCfg }
  function nePruefstand(o, fn) {
    const M = { g: garage.splice(0, garage.length), t: currentTrackTiles, c: Object.assign({}, ghostCfg), z: rennZeitJetzt, r: Math.random, rs: raceState, fs: flagState, fl: raceFormationLap, p: playerCar, hud: showHudToast, log }, u = { T: 9000000, autos: [], log: [] };
    try {
      currentTrackTiles = codeToTrack(o.code).tiles; lineCache = null; Object.assign(ghostCfg, WUERZE_AUS, { wuerzeUeberholen: true }, o.cfg || {});
      rennZeitJetzt = () => u.T; showHudToast = () => {}; log = (x) => u.log.push(x); raceState = 'idle'; flagState = 'green'; raceFormationLap = false; playerCar = null; u.n = currentTrackTiles.length;
      // Ein Auto auf Teil `teil`, `frueher` Sekunden vor der gestellten Uhr dort angekommen, je Teil `dauer` Sekunden (Zahl oder Funktion).
      u.auto = (name, teil, frueher, dauer) => {
        const c = OMEGA_TEST.attrappeGhost(name), g = c.ghost, d = (i) => (typeof dauer === 'function' ? dauer(i) : dauer); garage.push(c); u.autos.push(c); g.running = true;
        g.tileIndex = teil; g.tilesTotal = teil; g.querSoll = 0; g.dauerTeil = teil; g.dauerBahn = currentTrackTiles; g.dauerSeit = u.T - frueher * 1000; g.tempoVerh = 1;
        g.kachelDauer = []; g.kachelFrei = []; g.kachelQuer = []; g.kachelZeit = []; for (let i = 0; i < u.n && dauer; i++) { g.kachelDauer[i] = g.kachelFrei[i] = d(i); g.kachelQuer[i] = 0; } g.kachelZeit[teil] = u.T - frueher * 1000; return c;
      };
      return fn(u);
    } finally {
      for (const c of u.autos) stopGhost(c);
      garage.splice(0, garage.length); for (const c of M.g) garage.push(c);
      Math.random = M.r; rennZeitJetzt = M.z; showHudToast = M.hud; log = M.log; raceState = M.rs; flagState = M.fs; raceFormationLap = M.fl; playerCar = M.p; currentTrackTiles = M.t; lineCache = null; Object.assign(ghostCfg, M.c);
    }
  }
  // Ein Rennen in der Rennsimulation der App, mit festem Zufall. o: { code, saat, sekunden, cfg, tempo: [je Auto Prozent mehr oder weniger auf der Geraden], start: [Sekunden, je Auto], jeTakt(st) }
  function neRennen(o) {
    const M = { r: Math.random, t: currentTrackTiles, c: Object.assign({}, ghostCfg), rs: raceState, fs: flagState, fl: raceFormationLap, hud: showHudToast, log, g: $('sim-ghosts').value, l: $('sim-laps').value, f: $('sim-fast').checked, k: Object.assign({}, ueberholKonto) }, L = [];
    let s = (o.saat || 1) * 7919 + 13; const n = o.tempo.length;
    try {
      Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; showHudToast = () => {}; log = (x) => L.push(x); raceState = 'idle'; flagState = 'green'; raceFormationLap = false; Object.assign(ueberholKonto, { at: 0, guthaben: 0, stand: null });
      currentTrackTiles = codeToTrack(o.code).tiles; lineCache = null; Object.assign(ghostCfg, WUERZE_AUS, { wuerzeUeberholen: true, wuerzeAbstand: true, pitAn: false }, o.cfg || {});
      $('sim-ghosts').value = String(n); $('sim-laps').value = '10'; $('sim-fast').checked = false; simStart(); const st = simState; if (!st) return null; clearInterval(st.timer); st.runden = 1e9;
      const alle = st.autos.slice(); ghostCfg.tempoStreuung = 100; alle.forEach((a, i) => { a.car.ghost.tempoZ = o.tempo[i] / 100; }); st.autos.length = 0; const erg = { st, alle, log: L, hinten: 0, vorn: null };
      for (let k = 0; k * SIM_TAKT_MS < o.sekunden * 1000 && simState; k++) {
        while (st.autos.length < n && k * SIM_TAKT_MS >= (o.start ? o.start[st.autos.length] : 0) * 1000) { const a = alle[st.autos.length]; a.rundenStart = st.uhr; st.autos.push(a); }
        simSchritt(SIM_TAKT_MS); if (o.jeTakt) o.jeTakt(st, k);
      }
      erg.ort = alle.map((a) => ghostProgress(a.car)); erg.kontakte = st.kontakte; erg.runden = alle.map((a) => a.zeiten.slice(1).map((x) => x / 1000)); return erg;
    } finally {
      if (simState) simStop('Selbsttest');
      Math.random = M.r; showHudToast = M.hud; log = M.log; raceState = M.rs; flagState = M.fs; raceFormationLap = M.fl; currentTrackTiles = M.t; lineCache = null; Object.assign(ghostCfg, M.c); Object.assign(ueberholKonto, M.k); $('sim-ghosts').value = M.g; $('sim-laps').value = M.l; $('sim-fast').checked = M.f;
    }
  }

  // ---- 2.4 UEBERHOLEN NACH RECHNUNG (90a2-npc-ueberholplan.js) ----
  stAdd('Echte NPCs v2.1.35: Ueberholplan - schneller ja, gleich schnell nein, vor der Haarnadel nur wenn es reicht, die kuerzere Seite', () => {
    const f = [], m = [], beide = { '-1': true, '1': true }, OHNE = 'SG8R3G9R3';
    // Der Hintere 0,6 s zurueck auf Teil 1; `a` und `b` sind die Sekunden je Teil des Hinteren und des Vorderen.
    const plan = (code, a, b, o) => nePruefstand({ code }, (u) => { const x = o || {}, hi = u.auto('H', 1, 0, a), vo = u.auto('V', 1, 0.6, b); if (x.fn) x.fn(hi.ghost, vo.ghost, u); return ghostUeberPlan(hi, vo, x.seiten || beide, 1.15, false); });
    const p = plan(OHNE, 0.70, 0.84), GERADE = 'SG14R3G15R3', gleich = plan(GERADE, 0.76, 0.76), langsamer = plan(GERADE, 0.84, 0.70);
    if (!p || !(p.zeit > 2.5 && p.zeit < 8)) f.push('20 % schneller: ' + JSON.stringify(p)); else m.push('20 % schneller: ' + p.zeit.toFixed(1) + ' s, ' + p.teile + ' Teile');
    if (gleich !== false) f.push('gleich schnell: ' + JSON.stringify(gleich)); if (langsamer !== false) f.push('langsamer: ' + JSON.stringify(langsamer));
    // Dieselben Autos, aber eine Haarnadel nach fuenf Teilen: es reicht nicht mehr. Nach zwoelf reicht es.
    const nah = plan('SG5HG5H', 0.70, 0.84), weit = plan('SG12HG12H', 0.70, 0.84); if (nah !== false) f.push('Haarnadel in fuenf Teilen: ' + JSON.stringify(nah)); if (!weit) f.push('Haarnadel in zwoelf Teilen: kein Plan');
    // Die Innenseite der ersten Kurven ist kuerzer. Ist sie belegt, bleibt die andere oder keine.
    const re = plan('SGR3G9R3G9', 0.70, 0.80), li = plan('SGL3G9L3G9', 0.70, 0.80), zu = plan('SGR3G9R3G9', 0.70, 0.80, { seiten: { '-1': true, '1': false } });
    if (!re || re.seite !== 1) f.push('Rechtskurve: ' + JSON.stringify(re)); if (!li || li.seite !== -1) f.push('Linkskurve: ' + JSON.stringify(li)); if (zu && zu.seite !== -1) f.push('belegte Seite gewaehlt'); if (re && zu && !(zu.zeit > re.zeit)) f.push('aussen herum nicht laenger: ' + zu.zeit + ' / ' + re.zeit);
    if (plan('SGR3G9R3G9', 0.70, 0.80, { seiten: { '-1': false, '1': false } }) !== false) f.push('keine Seite frei, trotzdem ein Plan');
    // Ein stehendes Auto und ein Verbremser sind Gelegenheiten, auch bei gleichem Tempo.
    const steht = plan(GERADE, 0.76, 0.76, { fn: (h, v, u) => { v.dauerSeit = u.T - 4000; } }), ohneFehler = plan(OHNE, 0.70, 0.80), mitFehler = plan(OHNE, 0.70, 0.80, { fn: (h, v, u) => { v.mistakeUntil = u.T + 900; } });
    if (!steht) f.push('stehendes Auto: kein Plan'); if (!ohneFehler || !mitFehler || !(mitFehler.zeit < ohneFehler.zeit)) f.push('Verbremser hilft nicht: ' + JSON.stringify([ohneFehler, mitFehler]));
    // Ohne Zeiten je Teil weiss die App nichts: dann gilt der alte Wuerfel (null), und ohne Strecke auch.
    if (plan(OHNE, 0.70, null, { fn: (h, v) => { v.kachelDauer = null; } }) !== null) f.push('ohne Teilzeiten kein null'); if (plan(OHNE, 0.70, 0.84, { fn: () => { currentTrackTiles = []; } }) !== null) f.push('ohne Strecke kein null');
    // Mutige Fahrer und viel Rennhaerte verlangen weniger Reserve.
    const r = nePruefstand({ code: OHNE, cfg: { charakter: true } }, (u) => [0.75, 1, 1.25].map((x) => { const c = u.auto('R' + x, 1, 0, 0.7); c.ghost.charakter = Object.assign({}, CHARAKTER_EINS, { angriff: x }); return ghostUeberReserve(c); }));
    if (!(r[0] > r[1] && r[1] > r[2] && r[2] >= 0.9)) f.push('Reserve ' + r.map((x) => x.toFixed(2)).join('/'));
    return { ok: !f.length, mass: f.length ? f.join(' | ') : m.join(', ') + '; Reserve vorsichtig/mittel/mutig ' + r.map((x) => x.toFixed(2)).join('/') };
  });

  stAdd('Echte NPCs v2.1.35: laufendes Manoever - Abbruch vor der Haarnadel nur von hinten, Plaetze bleiben stehen, nur ein Angriff je Paar', () => {
    const f = [];
    nePruefstand({ code: 'SG5HG5H' }, (u) => {
      const h = u.auto('H', 4, 0, 0.7), v = u.auto('V', 4, 0.5, 0.8); h.ghost.passPlan = { seite: 1, zeit: 4, teile: 5 }; h.ghost.attackSide = 1; h.ghost.passZiel = v; h.ghost.tilesTotal = 4; v.ghost.tilesTotal = 4.6;
      if (ghostUeberAbbruch(h, v) !== 'die Haarnadel kommt') f.push('zwei Teile vor der Haarnadel: "' + ghostUeberAbbruch(h, v) + '"');
      h.ghost.tilesTotal = 5.2; if (ghostUeberAbbruch(h, v)) f.push('Abbruch, obwohl er schon vorn liegt'); h.ghost.tilesTotal = 4; h.ghost.passPlan = null; if (ghostUeberAbbruch(h, v)) f.push('Abbruch ohne Plan');
    });
    // Die Feldstaffel: solange der Angriff laeuft, bleibt der Angreifer der Hintere, auch eine Nasenlaenge vorn.
    nePruefstand({ code: 'SG8R3G9R3', cfg: { leaderBrake: true } }, (u) => {
      const h = u.auto('H', 4, 0, 0.7), v = u.auto('V', 4, 0.5, 0.8); h.ghost.tilesTotal = 4; v.ghost.tilesTotal = 5; h.ghost.laps = v.ghost.laps = 0; v.ghost.tileIndex = 5; const st = () => [ghostFeldStaffel(h), ghostFeldStaffel(v)];
      const vorher = st(); if (!(vorher[0] > 1 && vorher[1] < 1)) f.push('Staffel vorher ' + vorher.map((x) => x.toFixed(3)).join('/'));
      h.ghost.tileIndex = 6; v.ghost.tileIndex = 5; h.ghost.tilesTotal = 6; const frei = st(); h.ghost.attackUntil = u.T + 9000; h.ghost.passZiel = v; const im = st();
      if (!(frei[0] < 1 && frei[1] > 1)) f.push('ohne Angriff tauschen die Plaetze nicht: ' + frei.map((x) => x.toFixed(3)).join('/')); if (!(im[0] > 1 && im[1] < 1)) f.push('im Angriff getauscht: ' + im.map((x) => x.toFixed(3)).join('/'));
    });
    // Acht Autos: zwei Angriffe zugleich, aber nie zwei auf dasselbe Auto und keiner von einem, der gerade ueberholt wird.
    nePruefstand({ code: 'SG8R3G9R3' }, (u) => {
      const a = []; for (let i = 0; i < 8; i++) a.push(u.auto('A' + i, 2 * i, 0, 0.7)); a[0].ghost.attackUntil = u.T + 9000; a[0].ghost.passZiel = a[1]; a[0].ghost.passPhase = 'ansage';
      if (ghostAttackeErlaubt(a[2], a[1])) f.push('zweiter Angriff auf dasselbe Auto'); if (ghostAttackeErlaubt(a[1], a[3])) f.push('der Ueberholte greift an'); if (ghostAttackeErlaubt(a[2], a[0])) f.push('Angriff auf den Angreifer');
      if (!ghostAttackeErlaubt(a[4], a[5])) f.push('ein zweites Paar bei acht Autos gesperrt'); a[4].ghost.attackUntil = u.T + 9000; a[4].ghost.passZiel = a[5]; a[4].ghost.passPhase = 'vorbei'; if (ghostAttackeErlaubt(a[6], a[7])) f.push('dritter Angriff bei acht Autos'); a[0].ghost.passPhase = 'rein'; if (!ghostAttackeErlaubt(a[6], a[7])) f.push('Einordnen zaehlt noch als Angriff');
      // Neben dem Vordermann faehrt schon ein Drittes: kein Platz zum Ausweichen.
      a[0].ghost.attackUntil = a[4].ghost.attackUntil = 0; if (!ghostAttackeErlaubt(a[1], a[2])) f.push('ohne Nachbarn gesperrt'); a[3].ghost.tileIndex = a[2].ghost.tileIndex; a[3].ghost.tilesTotal = a[2].ghost.tilesTotal; if (ghostAttackeErlaubt(a[1], a[2])) f.push('Angriff auf ein Auto, neben dem schon eines faehrt');
    });
    return { ok: !f.length, mass: f.length ? f.join(' | ') : 'Abbruch nur von hinten, Staffel steht waehrend des Angriffs, bei acht Autos zwei getrennte Paare' };
  });

  stAdd('Echte NPCs v2.1.35: Ueberholen in der Rennsimulation - der Schnellere kommt ohne Abbruch und ohne Beruehrung vorbei, gleich schnelle bleiben hintereinander', () => {
    const f = [], m = [], zahl = (e, re) => e.log.filter((x) => re.test(x)).length;
    // Die dritte Strecke hat alle paar Teile eine Haarnadel: der Schnellere kommt nur langsam heran, und innen ist der Weg kuerzer, die Plaetze
    // wechseln dort auch ohne Manoever. Deshalb mehr Zeit und keine Aussage, wer am Ende vorn liegt.
    for (const [code, tempo, sekunden, wendig] of [['SR3GLR2GR2G2', 10, 90], ['SG8R3G9R3', 5, 90], ['SG2RLGR3LGHLGLJR4G3R2', 8, 150, true]]) {
      const e = neRennen({ code, saat: 1, sekunden, tempo: [-tempo, tempo], start: [0, 1.2], cfg: { leaderBrake: false } }); if (!e) { f.push('keine Simulation'); break; }
      const an = zahl(e, /setzt zum/), gut = zahl(e, /vorbei an/), ab = zahl(e, /bricht ab|kommt nicht vorbei/); m.push(code + ' ' + an + '/' + gut + '/' + ab + ', ' + e.kontakte + ' Beruehrungen');
      if (!(gut >= 1) || ab || an - gut > 1 || (an !== gut && !e.alle.some((a) => a.car.ghost.attackUntil))) f.push(code + ': ' + an + ' Versuche, ' + gut + ' geschafft, ' + ab + ' abgebrochen'); if (e.kontakte > 1) f.push(code + ': ' + e.kontakte + ' Beruehrungen'); if (!wendig && !(e.ort[1] > e.ort[0])) f.push(code + ': der Schnellere liegt hinten');
      // Jeder misst seine Zeiten je Teil.
      const d = e.alle.map((a) => (a.car.ghost.kachelFrei || []).filter((x) => x > 0.2).length); if (d.some((x) => x < codeToTrack(code).tiles.length - 1)) f.push(code + ': Teilzeiten ' + d.join('/'));
    }
    const g = neRennen({ code: 'SG8R3G9R3', saat: 4, sekunden: 60, tempo: [0, 0], start: [0, 1.2], cfg: { leaderBrake: false } }); if (g && zahl(g, /setzt zum/)) f.push('gleich schnell, trotzdem ' + zahl(g, /setzt zum/) + ' Versuche');
    return { ok: !f.length, mass: (f.length ? f.join(' | ') + ' || ' : '') + 'Versuche/geschafft/abgebrochen: ' + m.join('; ') + '; gleich schnell 0 Versuche' };
  });

  stAdd('Echte NPCs v2.1.35: auch die Zeiten der Spielerautos je Teil werden gemessen, Stillstand und Box zaehlen nicht als Rundenzeit', () => nePruefstand({ code: 'SG8R3G9R3' }, (u) => {
    const f = [], c = { role: 'player', alias: 'Fahrer', tileCount: 0, tileCode: 0x02, tileAt: 0, device: { id: 'ne-spieler', name: 'P' } }; c.ghost = null; garage.push(c); const alt = playerCar; playerCar = c;
    try {
      spielerOrtTick(c); const g = c.ghost; if (!g) return { ok: false, mass: 'keine Ortung' };
      const weiter = (ms) => { for (let t = 0; t < ms; t += 45) { u.T += 45; spielerOrtTick(c); } c.tileCount = (c.tileCount + 1) & 0xff; c.tileAt = u.T; spielerOrtTick(c); };
      for (let i = 0; i < 2 * u.n + 2; i++) weiter(720); const z = (g.kachelDauer || []).filter((x) => x > 0.6 && x < 0.85).length; if (z < u.n - 1) f.push('nur ' + z + ' von ' + u.n + ' Teilen gemessen: ' + (g.kachelDauer || []).map((x) => (x || 0).toFixed(2)).join(' ')); if (!(g.kachelZeit && g.kachelZeit.filter(Boolean).length >= u.n - 1)) f.push('Zeitstempel fehlen');
      const i = g.tileIndex, vor = g.kachelDauer[i]; weiter(5000); if (g.kachelDauer[i] !== vor) f.push('Stillstand als Rundenzeit gespeichert'); if (!(g.tempoVerh > 1.5)) f.push('Stillstand nicht als langsam gemerkt: ' + g.tempoVerh);
      for (let k = 0; k < 4; k++) weiter(720); if (!(Math.abs(g.tempoVerh - 1) < 0.02)) f.push('danach nicht wieder normal: ' + g.tempoVerh); currentTrackTiles = codeToTrack('SG4R3G5R3').tiles; weiter(720); if ((g.kachelDauer || []).some(Boolean)) f.push('Zeiten der alten Strecke behalten');
    } finally { playerCar = alt; const i = garage.indexOf(c); if (i >= 0) garage.splice(i, 1); }
    return { ok: !f.length, mass: f.length ? f.join(' | ') : u.n + ' Teile gemessen, Stillstand zaehlt nicht, neue Strecke faengt neu an' };
  }));

  // ---- 2.7 EIN FEHLER KOSTET NUR TEMPO ----
  stAdd('Echte NPCs v2.1.35: ein Fahrfehler kostet Tempo und nie die Spur (Rennsimulation: gleiche Querlage mit und ohne Fehler)', () => {
    const f = [], lauf = (fehler) => { const q = [], v = []; neRennen({ code: 'SR3GLR2GR2G2', saat: 5, sekunden: 14, tempo: [0, 0], start: [0, 60], cfg: { leaderBrake: false, wuerzeFehler: true, wuerzeUeberholen: false }, jeTakt: (st, k) => { const g = st.autos[0].car.ghost; g.mistakeArmed = 'x'; g.mistakeUntil = fehler && k >= 180 ? st.uhr + 500 : 0; if (k >= 180) { q.push([st.autos[0].s, g.querSoll]); v.push(g.engine.state.speedKmh); } } }); return { q, v }; };
    const ohne = lauf(false), mit = lauf(true), mi = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), vo = mi(ohne.v), vm = mi(mit.v); if (!(vm < vo * 0.93)) f.push('kein Tempoverlust: ' + vm.toFixed(2) + ' gegen ' + vo.toFixed(2));
    // Gleicher Ort auf der Bahn, gleiche Querlage: je Bahnabschnitt das Mittel beider Fahrten.
    const ort = (r) => { const b = {}; for (const [s, q] of r.q) { const k = Math.floor(s / 20); (b[k] = b[k] || []).push(q); } return b; }, A = ort(ohne), B = ort(mit); let gr = 0, n = 0; for (const k of Object.keys(A)) if (B[k]) { n++; gr = Math.max(gr, Math.abs(mi(A[k]) - mi(B[k]))); }
    if (n < 5) f.push('nur ' + n + ' gemeinsame Abschnitte'); if (gr > 0.2) f.push('Querlage bis ' + gr.toFixed(2) + ' anders');
    return { ok: !f.length, mass: (f.length ? f.join(' | ') + ' || ' : '') + 'Tempo ' + vo.toFixed(2) + ' -> ' + vm.toFixed(2) + ', Querlage je Abschnitt hoechstens ' + gr.toFixed(2) + ' anders (' + n + ' Abschnitte)' };
  });

  // ---- SPORT (EHEM. PACEJKA): BESCHLEUNIGUNG 100 % (3,2 s AUF 100) ----
  stAdd('Sport-Modus v2.1.35: Beschleunigung 100 % (3,2 s auf 100, phys-accel 1.0)', () => {
    const f = [], pv = PRESETS.propacejka && PRESETS.propacejka.v;
    if (!pv) return { ok: false, mass: 'PRESETS.propacejka fehlt' };
    if (pv['setting-zero-to-top'] !== 3.2) f.push('setting-zero-to-top=' + pv['setting-zero-to-top']);
    if (pv['phys-accel'] !== 1.0) f.push('phys-accel=' + pv['phys-accel']);
    const lbl = typeof accelLabel === 'function' ? accelLabel(pv['setting-zero-to-top']) : '';
    if (lbl !== '100 % (3,2 s auf 100)') f.push('accelLabel=' + lbl);
    if (PRESETS.propacejka.text.indexOf('3,2 s auf 100') < 0) f.push('Text nennt nicht 3,2 s');
    return { ok: !f.length, mass: f.length ? f.join(' | ') : lbl + ', phys-accel=' + pv['phys-accel'] };
  });
