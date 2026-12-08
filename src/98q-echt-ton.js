  // ============================ ECHTES FAHREN: MOTORSOUND UND GETRIEBE FOLGEN DEM FAHRZEUG (v1.8.13, WIP) ============================
  //
  // BESTELLT: "Real driving: tie the sounds and gearbox to the car selection, and add another option 'Custom' where I
  // can choose the sound myself." Im virtuellen Fahren hat jedes Auto seinen festen Motorklang (VF_MOTOR_FEST, v1.6.39).
  // Beim echten Fahren war die Motorwahl (#sound-profile, -2, -3) und das Getriebe (#setting-gearbox) bisher
  // unabhaengig vom gewaehlten Fahrzeug (Garage: "Marke / Modell", CAR_MODELLE in 90-ghosts.js).
  //
  // Jetzt gibt es in Optionen > Ton die Wahl "Motorsound und Getriebe": "Nach Fahrzeug" (Vorgabe) oder "Eigene".
  //   - Nach Fahrzeug: je Spieler 1 bis 3 folgt der Motorklang dem Modell des gefahrenen Autos, das Getriebe dem Modell
  //     von Spieler 1 (die Physik hat ein gemeinsames Getriebe). Wo es dasselbe Auto virtuell gibt, wird VF_MOTOR_FEST
  //     wiederverwendet; sonst der naechste passende Klang. Ohne Modell ("Nicht zugeordnet") bleibt der alte Standard
  //     (Porsche 911 GT3 R, GT3-Getriebe).
  //   - Eigene: wie bisher, die freie Wahl des Klangs und des Getriebes. Wer einen Klang oder das Getriebe von Hand
  //     waehlt, landet automatisch hier (sonst wuerde die Wahl nach einer Sekunde wieder ueberschrieben).
  //   - Bestandsnutzer: hatte jemand Klang oder Getriebe ausdruecklich gewaehlt (abgelegter Wert ungleich Vorgabe),
  //     beginnt er einmalig auf "Eigene" und behaelt seine Wahl.
  //
  // v1.8.105 BESTELLT: "echtes Fahren: führe auch eine direkte Zuordnung zwischen gewähltem Auto und Sound durch. Frag
  // mich, falls du irgendwo unsicher bist. Blende die Sound-Spalte aus, aber erlaube Sound-Einstellungen im Töne-Menü
  // (dort will ich die anderen Töne auswählen können und im Engine-Sim dann auch Konfigurationen speichern, die dann in
  // der Auswahl vorkommen unter dem von mir ausgesuchten Namen)".
  //   - Die Zuordnung steht jetzt DIREKT in einer Tabelle (ECHT_TON_MODELLE), ohne Umweg ueber VF_MOTOR_FEST: ein
  //     Klangwechsel bei einem virtuellen Auto aenderte vorher still den Klang des echten.
  //   - Die Motorsound-Zeile der Garage ist ausgeblendet (GAR_MOTOR_ZEILE in 90-ghosts.js).
  //   - Optionen > Ton > Motorton (#echt-motorton): "Passend zum Auto" (= Nach Fahrzeug) oder ein anderer Motor oder ein
  //     in der Motorwerkstatt gespeicherter Motor (unter seinem Namen). Ein gewaehlter Motor gilt fuer alle Spieler.
  //     #sound-modus bleibt als Datenhaltung (ausgeblendete Zeile).
  const ECHT_TON_STORE = 'omegasim-echt-ton-modus';
  const ECHT_TON_STANDARD = { motor: 'p992gt3r', getriebe: 'gt3' };
  // v1.8.105: modellId (CAR_MODELLE) -> { motor (Wert in #sound-profile), getriebe (GEARBOXES), unsicher }.
  // unsicher: true heisst, das genaue Vorbild ist nicht bekannt oder es gibt keinen eigenen Klang; gewaehlt ist der
  // naechste passende, die Alternativen stehen im Kommentar (offene Frage an den Nutzer).
  const ECHT_TON_MODELLE = {
    // Porsche 911 (Carrera: 911 GT3 R / RSR): Boxer-6 des 911 GT3 R. Alternative: sd_boxer_dunkel (wie der virtuelle GT3).
    porsche911:  { motor: 'p992gt3r',     getriebe: 'gt3' },
    // Ford Mustang GT3: V8 Cross-Plane, eigene Aufnahme des Nutzers (mustang2v). Fuer einen klassischen Mustang
    // passte mustang68 (390 GT 1968) oder sd_v8alt (Shelby GT350 1965). UNSICHER: welcher Mustang.
    fordmustang: { motor: 'mustang2v',    getriebe: 'gt3', unsicher: true },
    // Ferrari: angenommen 296 GT3 (V6 120 Grad). UNSICHER: bei 488 GT3 / 458 (V8) passte sd_cavallo, bei einem
    // V12-Ferrari sd_v12 oder f330p4.
    ferrari:     { motor: 'f296gt3',      getriebe: 'gt3', unsicher: true },
    // Audi: angenommen RS5 DTM (Reihen-4 Turbo, wie das virtuelle Audi-Modell). UNSICHER: bei einem R8 LMS GT3 (V10)
    // passte sd_v10 (Aufnahme) oder huracan.
    audi:        { motor: 'rs5dtm',       getriebe: 'gt3', unsicher: true },
    // Red Bull: Formel 1, V6 Turbo-Hybrid nach Reglement 2026, 8-Gang.
    redbull:     { motor: 'f1_2026',      getriebe: 'f1' },
    // VW Kaefer: der getunte 1303 RS mit Boxster-Motor (BESTELLT 13.11.2026), Getriebe 5-Gang. Alternative fuer einen
    // Serien-Kaefer: kaefer1300.
    vwkaefer:    { motor: 'boxster986',   getriebe: 'p412' },
    // BMW: angenommen M4 GT3 (Reihen-6). UNSICHER: bei M6 GT3 / M8 GTE (V8) passte vantagegt3 oder amggt3.
    bmw:         { motor: 'm4gt3',        getriebe: 'gt3', unsicher: true },
    // Mercedes: Mercedes-AMG GT3, V8, eigene Aufnahme des Nutzers. Alternativen: amg_gt3_dunkel (wie das virtuelle
    // AMG GT), amggt3 (gerechnet).
    mercedes:    { motor: 'amg_gt3',      getriebe: 'gt3' },
    // McLaren (720S GT3: 4,0 l V8 Biturbo, Flat-Plane): kein eigener Klang, naechster ist der Flat-Plane-V8 der
    // Corvette Z06 GT3.R. UNSICHER. Alternativen: sd_cavallo (Ferrari-360-V8, Aufnahme), sd_v8gt.
    mclaren:     { motor: 'z06gt3r',      getriebe: 'gt3', unsicher: true },
  };
  function echtTonFuerModell(id) {
    const m = ECHT_TON_MODELLE[id];
    if (!m) return { motor: ECHT_TON_STANDARD.motor, getriebe: ECHT_TON_STANDARD.getriebe };
    return { motor: m.motor, getriebe: m.getriebe };
  }
  function echtTonModus() {
    const el = $('sound-modus');
    return el && el.value === 'eigene' ? 'eigene' : 'modell';
  }
  // Einmalige Bestimmung des Anfangsmodus fuer Bestandsnutzer.
  function echtTonStartModus() {
    let v = null;
    try { v = localStorage.getItem(ECHT_TON_STORE); } catch (e) { /* privat */ }
    if (v === 'eigene' || v === 'modell') return v;
    let eigene = false;
    try {
      const cfg = JSON.parse(localStorage.getItem('chc.auto.v1') || '{}') || {};
      for (const id of ['sound-profile', 'sound-profile-2', 'sound-profile-3']) {
        if (typeof cfg[id] === 'string' && cfg[id] && cfg[id] !== ECHT_TON_STANDARD.motor) eigene = true;
      }
      const g = localStorage.getItem('chc.gearbox.v1');
      if (g && g !== ECHT_TON_STANDARD.getriebe) eigene = true;
    } catch (e) { /* kaputte Ablage: dann Vorgabe */ }
    v = eigene ? 'eigene' : 'modell';
    try { localStorage.setItem(ECHT_TON_STORE, v); } catch (e) { /* privat */ }
    return v;
  }
  let echtTonAnwendend = false;
  function echtTonSetzen(sel, wert) {
    if (!sel || sel.value === wert) return false;
    const opt = Array.prototype.find.call(sel.options, (o) => o.value === wert && !o.disabled);
    if (!opt) return false;
    echtTonAnwendend = true;
    try { sel.value = wert; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    finally { echtTonAnwendend = false; }
    return true;
  }
  // Auto des Spielers nr (1..3) oder null.
  function echtTonAuto(nr) {
    if (nr === 1) return (typeof playerCar !== 'undefined' && playerCar) || null;
    try { const z = zusatzPlatz(nr); return (z && z.car) || null; } catch (e) { return null; }
  }
  function echtTonAnwenden() {
    if (echtTonModus() !== 'modell') return false;
    // Virtuell hat seinen eigenen festen Klang (VF_MOTOR_FEST); die echte Motorwahl bleibt unberuehrt.
    if (typeof vfAktiv === 'function' && vfAktiv()) return false;
    // Das Tutorial fuehrt den Klangwechsel vor; der Abgleich darf ihn nicht zuruecknehmen.
    if (typeof tut !== 'undefined' && tut && tut.an) return false;
    let geaendert = false;
    for (let nr = 1; nr <= 3; nr++) {
      const car = echtTonAuto(nr);
      if (!car) continue;
      const w = echtTonFuerModell(carModellWert(car.modellId));
      if (echtTonSetzen($(nr === 1 ? 'sound-profile' : 'sound-profile-' + nr), w.motor)) geaendert = true;
      if (nr === 1 && echtTonSetzen($('setting-gearbox'), w.getriebe)) geaendert = true;
    }
    return geaendert;
  }
  // ============================ v1.8.105: OPTIONEN > TON > MOTORTON (WIP) ============================
  // BESTELLT: "erlaube Sound-Einstellungen im Töne-Menü (dort will ich die anderen Töne auswählen können und im
  // Engine-Sim dann auch Konfigurationen speichern, die dann in der Auswahl vorkommen unter dem von mir ausgesuchten
  // Namen)". Werte von #echt-motorton: 'auto' (Passend zum Auto), ein Motor aus #sound-profile, oder 'mw:<Name>' fuer
  // einen gespeicherten Motor der Motorwerkstatt (Ablage chc.motorwerkstatt.v1, 94-engine-workshop.js). Ein
  // Werkstattmotor wird beim Waehlen gerechnet (mwBaenderRechnen, drei Baender wie beim Uebernehmen) und als Motor
  // 'mwslot:<Name>' in #sound-profile, -2, -3 angemeldet; die Wahl liegt in omegasim-echt-motorton (in der Sicherung).
  const ECHT_MOTORTON_STORE = 'omegasim-echt-motorton';
  const ECHT_MW_PRAEFIX = 'mwslot:';
  const ECHT_MOTORTON_PROFILE = ['sound-profile', 'sound-profile-2', 'sound-profile-3'];
  const echtMwGerechnet = {};   // Name -> JSON der Werte, aus denen die Baender gerade gerechnet sind
  let echtMotortonLauf = 0;     // zaehlt Wahlen hoch; eine aeltere, noch rechnende Wahl verwirft sich selbst

  function echtMwAblage() {
    try { return (typeof mwSlots === 'function' ? mwSlots() : null) || {}; } catch (e) { return {}; }
  }
  function echtMotortonGespeichert() {
    try { return localStorage.getItem(ECHT_MOTORTON_STORE); } catch (e) { return null; }
  }
  function echtMotortonMerken(w) {
    try { localStorage.setItem(ECHT_MOTORTON_STORE, w); } catch (e) { /* privat */ }
  }
  function echtMotortonAusProfil(v) {
    return v && v.indexOf(ECHT_MW_PRAEFIX) === 0 ? 'mw:' + v.slice(ECHT_MW_PRAEFIX.length) : (v || 'auto');
  }
  // Was die Auswahl zeigen soll: Passend zum Auto, der wartende Werkstattmotor, oder der Motor von Spieler 1.
  function echtMotortonWert() {
    if (echtTonModus() === 'modell') return 'auto';
    const w = echtMotortonGespeichert();
    if (w && w.indexOf('mw:') === 0 && echtMwAblage()[w.slice(3)]) return w;
    const sp = $('sound-profile');
    return echtMotortonAusProfil(sp ? sp.value : '');
  }
  // Die Liste: Passend zum Auto, dann alle Motoren aus #sound-profile in ihren Gruppen (ohne angemeldete
  // Werkstattmotoren), dann die gespeicherten Werkstattmotoren unter ihrem Namen.
  function echtMotortonListe() {
    const sel = $('echt-motorton'), quelle = $('sound-profile');
    if (!sel || !quelle) return;
    sel.textContent = '';
    const auto = document.createElement('option');
    auto.value = 'auto';
    auto.textContent = 'Passend zum Auto';
    sel.appendChild(auto);
    const motorOk = (o) => o.tagName === 'OPTION' && !o.disabled && o.value && o.value.indexOf(ECHT_MW_PRAEFIX) !== 0;
    const kopie = (o) => { const k = o.cloneNode(true); k.selected = false; k.removeAttribute('selected'); return k; };
    for (const kind of quelle.children) {
      if (kind.tagName === 'OPTGROUP') {
        const g = document.createElement('optgroup');
        g.label = kind.label;
        for (const o of kind.children) if (motorOk(o)) g.appendChild(kopie(o));
        if (g.children.length) sel.appendChild(g);
      } else if (motorOk(kind)) sel.appendChild(kopie(kind));
    }
    const namen = Object.keys(echtMwAblage()).sort();
    if (namen.length) {
      const g = document.createElement('optgroup');
      g.label = t('Motorwerkstatt');
      for (const n of namen) {
        const o = document.createElement('option');
        o.value = 'mw:' + n;
        o.textContent = n;            // textContent: der Name kommt aus einem Textfeld
        o.setAttribute('data-i18n-skip', '');
        g.appendChild(o);
      }
      sel.appendChild(g);
    }
    echtMotortonZeigen(true);
  }
  function echtMotortonZeigen(nachListe) {
    const sel = $('echt-motorton');
    if (!sel) return;
    const w = echtMotortonWert();
    if (sel.value === w) return;
    if (![...sel.options].some((o) => o.value === w)) {
      // Ein Motor, den die Liste noch nicht kennt (z. B. eben in der Werkstatt uebernommen): Liste neu bauen.
      if (!nachListe) { echtMotortonListe(); return; }
      return;
    }
    sel.value = w;
  }
  // Einen gespeicherten Werkstattmotor rechnen (falls noch nicht oder mit anderen Werten) und als Motor anmelden.
  // Gibt den Motorwert ('mwslot:<Name>') zurueck oder null, wenn es den Platz nicht gibt.
  async function echtMwBereit(name) {
    const cfg = echtMwAblage()[name];
    if (!cfg || typeof mwBaenderRechnen !== 'function') return null;
    const motor = ECHT_MW_PRAEFIX + name;
    const sig = JSON.stringify(cfg);
    let neu = false;
    if (!(sampleEngine.buffers[motor] && echtMwGerechnet[name] === sig)) {
      const r = await mwBaenderRechnen(cfg, cfg.preset || null);
      sampleEngine.buffers[motor] = r.built;
      echtMwGerechnet[name] = sig;
      neu = true;
    }
    if (!SAMPLE_CARS.includes(motor)) SAMPLE_CARS.push(motor);
    for (const id of ECHT_MOTORTON_PROFILE) {
      const s = $(id);
      if (!s || [...s.options].some((o) => o.value === motor)) continue;
      const o = document.createElement('option');
      o.value = motor;
      o.textContent = name + ' (' + t('Motorwerkstatt') + ')';
      o.setAttribute('data-i18n-skip', '');
      s.appendChild(o);
    }
    return { motor, neu };
  }
  // Einen Werkstattmotor abmelden (umbenannt oder geloescht): Optionen und Baender weg.
  function echtMwAbmelden(name) {
    const motor = ECHT_MW_PRAEFIX + name;
    for (const id of ECHT_MOTORTON_PROFILE) {
      const s = $(id);
      if (!s) continue;
      for (const o of [...s.options]) if (o.value === motor) o.remove();
    }
    const i = SAMPLE_CARS.indexOf(motor);
    if (i >= 0) SAMPLE_CARS.splice(i, 1);
    delete sampleEngine.buffers[motor];
    delete echtMwGerechnet[name];
  }
  // Die Wahl im Motorton anwenden. Gibt true zurueck, wenn sie gilt.
  async function echtMotortonSetzen(w) {
    const lauf = ++echtMotortonLauf;
    const modus = $('sound-modus');
    if (!modus) return false;
    w = w || 'auto';
    echtMotortonMerken(w);
    if (w === 'auto') {
      modus.value = 'modell';
      try { localStorage.setItem(ECHT_TON_STORE, 'modell'); } catch (e) { /* privat */ }
      echtTonAnwenden();
      echtMotortonZeigen();
      return true;
    }
    modus.value = 'eigene';
    try { localStorage.setItem(ECHT_TON_STORE, 'eigene'); } catch (e) { /* privat */ }
    let motor = w, neu = false;
    if (w.indexOf('mw:') === 0) {
      let r = null;
      try { r = await echtMwBereit(w.slice(3)); } catch (e) { r = null; }
      if (lauf !== echtMotortonLauf) return false;      // inzwischen anders gewaehlt
      if (!r) return echtMotortonSetzen('auto');        // Platz gibt es nicht mehr: zurueck auf Passend zum Auto
      motor = r.motor; neu = r.neu;
    }
    for (const id of ECHT_MOTORTON_PROFILE) echtTonSetzen($(id), motor);
    // Neu gerechnet, waehrend genau dieser Motor schon spielt (gespeichert mit geaenderten Werten): neu starten.
    if (neu && typeof sampleEngine !== 'undefined' && sampleEngine.car === motor && typeof startSampleEngine === 'function') {
      startSampleEngine(motor);
    }
    echtMotortonZeigen();
    return true;
  }
  // Von der Motorwerkstatt gerufen (mwAblageGeaendert): gespeichert, umbenannt oder geloescht.
  function echtMotortonAblageGeaendert(was) {
    was = was || {};
    const w = echtMotortonGespeichert() || '';
    const name = w.indexOf('mw:') === 0 ? w.slice(3) : null;
    if (was.alt && was.neu) {
      echtMwAbmelden(was.alt);
      if (name === was.alt) echtMotortonSetzen('mw:' + was.neu);
    } else if (was.geloescht) {
      echtMwAbmelden(was.geloescht);
      if (name === was.geloescht) echtMotortonSetzen('auto');
    } else if (was.gespeichert && name === was.gespeichert && echtTonModus() === 'eigene') {
      echtMotortonSetzen(w);    // mit den neuen Werten neu rechnen
    }
    echtMotortonListe();
  }
  function echtMotortonStart() {
    const sel = $('echt-motorton');
    if (!sel) return;
    echtMotortonListe();
    sel.addEventListener('change', () => { echtMotortonSetzen(sel.value); });
    // Beim Laden: ein gewaehlter Werkstattmotor muss erst gerechnet werden (die Baender liegen nicht in der Ablage).
    const w = echtMotortonGespeichert();
    if (w && w.indexOf('mw:') === 0 && echtTonModus() === 'eigene') echtMotortonSetzen(w);
    if (typeof i18nOnLangChange === 'function') i18nOnLangChange(echtMotortonListe);
  }

  (function echtTonStart() {
    const modus = $('sound-modus');
    if (!modus) return;
    modus.value = echtTonStartModus();
    modus.addEventListener('change', () => {
      try { localStorage.setItem(ECHT_TON_STORE, echtTonModus()); } catch (e) { /* privat */ }
      echtTonAnwenden();
      echtMotortonZeigen();
    });
    // Eine Handwahl von Klang oder Getriebe ist "Eigene".
    for (const id of ['sound-profile', 'sound-profile-2', 'sound-profile-3', 'setting-gearbox']) {
      const el = $(id);
      if (el) el.addEventListener('change', () => {
        // v1.8.105: eine Handwahl (Cockpit-Knopf) ist auch die neue Wahl im Motorton (Optionen > Ton).
        if (!echtTonAnwendend && id === 'sound-profile') echtMotortonMerken(echtMotortonAusProfil(el.value));
        if (echtTonAnwendend || echtTonModus() !== 'modell') { echtMotortonZeigen(); return; }
        modus.value = 'eigene';
        try { localStorage.setItem(ECHT_TON_STORE, 'eigene'); } catch (e) { /* privat */ }
        modus.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    // Das Auto wechselt an vielen Stellen (Garage, Verbinden, Spielerplatz): ein billiger Abgleich je Sekunde statt
    // Haken an jeder davon. Er tut nichts, solange alles schon stimmt.
    setInterval(() => { try { echtTonAnwenden(); echtMotortonZeigen(); } catch (e) { /* nie die Fahrt stoeren */ } }, 1000);
    echtTonAnwenden();
    echtMotortonStart();
  })();
