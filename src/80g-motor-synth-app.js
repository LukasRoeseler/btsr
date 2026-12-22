  // =========================================================================
  // DER LIVE GERECHNETE MOTORKLANG IN DER APP (v2.0.9)
  // =========================================================================
  // 80f rechnet, hier haengt es am Ton der App: laden, Stimmen starten, Fahrzustand einspeisen, Rueckfall.
  //
  // EINE STIMME ist ein Stimmenspeicher wie bisher ({ master, nodes, car, ... } in 80-sound.js), nur dass statt der Schleifen
  // `store.kern` darin steckt: AudioWorkletNode -> ConvolverNode -> (Gegner: mono und Entfernungsfilter) -> store.master.
  // Alles, was am Speicher haengt (Lautstaerke, Stereoseite, Zusatzkette), bleibt; am Ende laufen alle Motoren durch
  // einen gemeinsamen weichen Begrenzer (motorAusgang).
  //
  // RUECKFALL auf die Schleifen: ohne AudioWorklet, bei einem Fehler im Tonfaden, auf einem zu langsamen Geraet (die Stimmen
  // messen ihre Rechenzeit selbst) und mit dem Schalter "Motorklang: bisherige Schleifen". Motoren aus der Motorwerkstatt
  // haben keinen Parametersatz und spielen immer ihre Schleifen.
  const MS = { an: false, gesperrt: false, antwort: Object.create(null), offen: Object.create(null), arbeiter: null, stimmen: new Set(), bus: null, senke: null, fernMax: 6, langsam: 0, ruhig: 0, modulCtx: null, lauf: 0 };
  let motorKlangAlt = false;

  // ---- Laden -------------------------------------------------------------------------------------------------------
  // Der Text fuer den Tonfaden: der Kern und die Huelle, die ihn an die Knoten haengt. `rpm` und `last` kommen als
  // AudioParam (rampbar, ohne Muell), Ereignisse als Nachricht.
  function motorSynthProzessorText() {
    return motorSynthKern.toString() + '\n' + `registerProcessor('omegasim-motor', class extends AudioWorkletProcessor {
      static get parameterDescriptors() { return [['rpm', 1000, 30000], ['last', 0, 1]].map(([name, defaultValue, maxValue]) => ({ name, defaultValue, minValue: 0, maxValue, automationRate: 'k-rate' })); }
      constructor(o) {
        super(); const p = o.processorOptions, K = this.K = motorSynthKern(sampleRate); this.ms = this.n = 0; this.an = this.wach = true;
        K.samen(p.samen); K.setze(p.P); K.start(p.rpm, 0);
        this.port.onmessage = (e) => { const d = e.data; if (d.ende) this.an = false; else if (d.wach !== undefined) this.wach = d.wach; else K.ereignis(d); };
      }
      process(ein, aus, p) {
        if (!this.an) return false;
        const a = aus[0]; if (!this.wach || !a || a.length < 2) return true;
        const t = Date.now(), K = this.K, n = a[0].length; K.rpmZ = p.rpm[0]; K.lastZ = p.last[0]; K.fuellen(a[0], a[1], n);
        this.ms += Date.now() - t; this.n += n;
        if (this.n > 2 * sampleRate) { this.port.postMessage(this.ms / 1000 / (this.n / sampleRate)); this.ms = this.n = 0; }
        return true;
      }
    });`;
  }
  // Gibt true zurueck, wenn die App live rechnen kann. Danach kennt jeder Motor sein Drehzahlband, ohne eine Datei.
  async function motorSynthLaden() {
    if (motorKlangAlt || MS.gesperrt || !audioCtx || !audioCtx.audioWorklet || typeof AudioWorkletNode !== 'function') return false;
    if (MS.modulCtx !== audioCtx) {
      const text = motorSynthProzessorText(), frist = (p) => Promise.race([p, new Promise((_, nein) => setTimeout(() => nein(new Error('Zeit')), 5000))]);
      let da = false;
      for (const adresse of [() => URL.createObjectURL(new Blob([text], { type: 'text/javascript' })), () => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(text)]) {
        if (!da) try { await frist(audioCtx.audioWorklet.addModule(adresse())); da = true; } catch (e) { /* naechster Weg */ }
      }
      if (!da) return false;
      MS.modulCtx = audioCtx;
    }
    if (motorKlangAlt) return false;
    if (!MS.an) {
      for (const k of Object.keys(MOTOR_SYNTH)) {
        const P = motorSynthSatz(k);
        sampleEngine.band[k] = { idle: P.min, limiter: P.max }; sampleEngine.rpmScale[k] = 1; sampleEngine.crackle[k] = MOTOR_SYNTH[k][4]; sampleEngine.turbo[k] = P.turbo;
      }
      MS.an = true;
    }
    return true;
  }
  // Die Antwort eines Motors ablegen: vierkanalig fuer Spieler (jede Bank auf beide Ohren), zweikanalig und kuerzer fuer Gegner.
  function motorSynthAblegen(k, ir) {
    const sr = audioCtx.sampleRate, n = ir[0].length, m = Math.min(n, Math.round(sr * 0.09)), voll = audioCtx.createBuffer(4, n, sr), klein = audioCtx.createBuffer(2, m, sr);
    ir.forEach((x, i) => voll.getChannelData(i).set(x));
    for (let b = 0; b < 2; b++) { const z = klein.getChannelData(b), l = ir[2 * b], r = ir[2 * b + 1]; for (let i = 0; i < m; i++) z[i] = (l[i] + r[i]) / 2 * (i > m - 600 ? (m - i) / 600 : 1); }
    MS.antwort[k] = { voll, klein };
  }
  function motorSynthArbeiter() {
    if (MS.arbeiter !== null) return MS.arbeiter;
    try {
      const w = new Worker(URL.createObjectURL(new Blob([[motorSynthKern, motorSynthFFT, motorSynthAntwort].map(String).join('\n')
        + '\nonmessage = (e) => { const { k, P, sr } = e.data; let ir = null; try { ir = motorSynthAntwort(P, sr, motorSynthKern, motorSynthFFT).ir; } catch (f) { /* der Hauptfaden rechnet */ } postMessage({ k, ir }); };'], { type: 'text/javascript' })));
      w.onmessage = (e) => { const auf = MS.offen[e.data.k]; if (auf) auf.da(e.data.ir); };
      w.onerror = () => { MS.arbeiter = false; for (const k of Object.keys(MS.offen)) MS.offen[k].da(null); };
      MS.arbeiter = w;
    } catch (e) { MS.arbeiter = false; }
    return MS.arbeiter;
  }
  // Einen Motor spielbereit machen (rund 50 ms im Web Worker, auf dem Handy einige Zehntel). Mehrfach rufen schadet nicht.
  function motorKlangHolen(k) {
    const P = MS.an && audioCtx ? motorSynthSatz(k) : null;
    if (!P) return Promise.resolve(false);
    if (MS.antwort[k]) return Promise.resolve(true);
    if (MS.offen[k]) return MS.offen[k].p;
    const auf = {}, w = motorSynthArbeiter(), sr = audioCtx.sampleRate;
    auf.p = new Promise((fertig) => {
      auf.da = (ir) => {
        if (MS.offen[k] !== auf) return;
        delete MS.offen[k];
        try { motorSynthAblegen(k, ir || motorSynthAntwort(P, sr, motorSynthKern, motorSynthFFT).ir); fertig(true); } catch (e) { motorSynthAusfall('Antwort: ' + e.message); fertig(false); }
      };
    });
    MS.offen[k] = auf;
    if (w) w.postMessage({ k, P, sr }); else setTimeout(() => auf.da(null), 0);
    return auf.p;
  }
  // Kann dieser Motor jetzt spielen - live gerechnet oder aus geladenen Schleifen?
  function motorKlangDa(k) {
    if (!k) return false;
    if (MS.an && motorSynthSatz(k)) return !!MS.antwort[k];
    return !!(sampleEngine.buffers[k] && powerBands(k).length);
  }
  // Laeuft der Ton gerade live gerechnet? Auch waehrend des Starts fragbar (die Dateien davor bauen schon ihre Seiten).
  function motorKlangLive() { try { return MS.an; } catch (e) { return false; } }
  function motorKlangListe() { return [...new Set([...(MS.an ? Object.keys(MS.antwort) : []), ...Object.keys(sampleEngine.buffers)])].filter(motorKlangDa); }

  // ---- Eine Stimme --------------------------------------------------------------------------------------------------
  // Weicher Begrenzer: bis 0,6 unveraendert, darueber rund auf 0,9. Echte Zuendungen haben Spitzen, die Schleifen nicht hatten,
  // und zwei Spieler oder ein Pulk Gegner kaemen zusammen ueber Vollpegel - dort schneidet der Browser hart ab.
  function motorSynthKurveKlemme() { return Float32Array.from({ length: 4097 }, (_, i) => { const x = (i / 2048 - 1) * 4, a = Math.abs(x); return Math.sign(x) * (a <= 0.6 ? a : 0.6 + 0.3 * Math.tanh((a - 0.6) / 0.3)); }); }
  // Der gemeinsame Ausgang aller Motorstimmen (80-sound.js), einmal je Tonkontext.
  function motorAusgang() {
    if (!MS.bus || MS.bus.context !== audioCtx) {
      const klemme = audioCtx.createWaveShaper(); MS.bus = audioCtx.createGain(); MS.bus.gain.value = 0.25; klemme.curve = motorSynthKurveKlemme();
      MS.bus.connect(klemme).connect(audioCtx.destination);
    }
    return MS.bus;
  }
  // `fern`: Gegner - eine Quelle aus einer Richtung (mono), kuerzere Antwort, halber Aufwand.
  function motorSynthStimme(k, ziel, fern, rpm) {
    const P = motorSynthSatz(k), A = MS.antwort[k];
    if (!P || !A) return null;
    const node = new AudioWorkletNode(audioCtx, 'omegasim-motor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { P, samen: Math.floor(Math.random() * 2e9), rpm: rpm || P.min } });
    const conv = audioCtx.createConvolver();
    conv.normalize = false; conv.buffer = fern ? A.klein : A.voll;
    const K = { node, conv, P, fern: null, knoten: [node, conv], rpm: node.parameters.get('rpm'), last: node.parameters.get('last'), r: [P.min, 0, P.min, 0], l: [0, 0, 0, 0], ab: performance.now(), takt: 0.045, lastVor: 0, rpmVor: 0, schleif: 0, gang: undefined, begrAb: 0, begr: false, tc: 0, knallLaut: 1, stillAb: 0, wach: true, cpu: 0 };
    node.port.onmessage = (e) => { K.cpu = +e.data || 0; motorSynthWaechter(); };
    node.onprocessorerror = () => motorSynthAusfall('Fehler im Tonfaden');
    if (fern) {
      const mono = audioCtx.createGain(), f = audioCtx.createBiquadFilter();
      mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.gain.value = 2;   // beide Baenke zusammen
      f.type = 'lowpass'; f.Q.value = 0.5; f.frequency.value = 5000;   // steht hinter dem eigenen Auto; virtuell stellt es der Abstand
      node.connect(conv).connect(mono).connect(f).connect(ziel); K.fern = f; K.knoten.push(mono, f);
    } else node.connect(conv).connect(ziel);
    return K;
  }
  // Loesen statt abreissen: der Tonfaden muss den Knoten noch einmal rechnen, um ihn freizugeben - an einer stummen Senke.
  function motorSynthEnde(K) {
    if (!MS.senke) { MS.senke = audioCtx.createGain(); MS.senke.gain.value = 0; MS.senke.connect(audioCtx.destination); }
    try {
      K.node.onprocessorerror = null; K.node.port.onmessage = null; K.node.port.postMessage({ ende: 1 });
      for (const x of K.knoten) x.disconnect();
      K.node.connect(MS.senke);
      setTimeout(() => { try { K.node.disconnect(); K.node.port.close(); } catch (e) { /* schon weg */ } }, 400);
    } catch (e) { /* schon weg */ }
  }
  function motorSynthStarten(store, k, fern) {
    let K = null;
    try { K = motorSynthStimme(k, store.master, fern); } catch (e) { motorSynthAusfall('Stimme: ' + e.message); }
    if (!K) return false;
    store.kern = K; store.nodes = []; store.over = null; store.car = k;
    MS.stimmen.add(store);
    return true;
  }
  function motorSynthStoppen(store) {
    const K = store.kern;
    if (!K) return;
    store.kern = null; MS.stimmen.delete(store);
    motorSynthEnde(K);
  }
  // Ein Wert auf seiner Rampe: [von, abZeit, nach, bisZeit]. Selbst gefuehrt, weil AudioParam.value je Browser anders nachlaeuft.
  function motorSynthRampe(param, R, z, t, dauer) {
    const v = t >= R[3] ? R[2] : R[0] + (R[2] - R[0]) * Math.max(0, (t - R[1]) / Math.max(1e-6, R[3] - R[1]));
    param.cancelScheduledValues(t); param.setValueAtTime(v, t); param.linearRampToValueAtTime(z, t + dauer);
    R[0] = v; R[1] = t; R[2] = z; R[3] = t + dauer;
  }
  // DER TAKT, aus updateSampleEngineIn() gerufen (45 ms beim echten Fahren, je Bild virtuell): der Fahrzustand geht als Rampe
  // in Drehzahl und Last, was dazwischen passiert, als Ereignis.
  function motorSynthTakt(store, rpm, load, silent, motor, dop) {
    const K = store.kern, P = K.P, st = (motor && motor.state) || {}, t = audioCtx.currentTime, jetzt = performance.now(), sag = (e) => K.node.port.postMessage(e);
    const dt = Math.max(0.008, Math.min(0.1, (jetzt - K.ab) / 1000)); K.ab = jetzt; K.takt += (dt - K.takt) * 0.25;
    // Schlafen, solange nichts zu hoeren ist: kostet dann keine Rechenzeit.
    if (!silent) K.stillAb = 0; else if (!K.stillAb) K.stillAb = jetzt;
    const wach = !(K.stillAb && jetzt - K.stillAb > 1200);
    if (wach !== K.wach) { K.wach = wach; sag({ wach }); }
    let l = Number.isFinite(load) ? Math.max(0, Math.min(1, load)) : 0;
    // GANGWECHSEL. Hoch unter Last: die Zuendung setzt gut 50 ms aus, dann knallt es; die Last bleibt fuer den Klang stehen
    // (die Physik meldet waehrend der Schaltpause 0). Runter: Zwischengas. Lange Schaltpausen (H-Schaltung) sind keine
    // Zuendunterbrechung, da geht der Fahrer vom Gas.
    const gang = st.anzGang !== undefined ? st.anzGang : st.currentGear, pause = (motor && motor.config && motor.config.shiftMs) || 0;
    if (gang !== undefined && K.gang !== undefined && gang !== K.gang && !silent) {
      // Je nach Takt kommt der neue Gang einen Schritt vor der neuen Drehzahl; dann haelt die Unterbrechung so lange an.
      if (gang > K.gang) { if (K.lastVor > 0.25 && pause <= 200) { sag({ schnitt: 48 + (rpm > K.rpmVor * 0.97 ? Math.min(60, K.takt * 1000) : 0), knall: P.knall * 0.95 * K.lastVor }); K.halt = jetzt + Math.max(140, pause + 40); } }
      else if (gang >= 0) sag({ gas: 120, last: 0.72 });
    }
    K.gang = gang; K.rpmVor = rpm;
    if (st.isShifting && jetzt < (K.halt || 0)) l = K.lastVor; else K.lastVor = l;
    // Der Begrenzer greift erst, wenn die Drehzahl wirklich ansteht (beim Runterschalten schiesst sie kurz darueber).
    if (!st.onLimiter) K.begrAb = 0; else if (!K.begrAb) K.begrAb = jetzt;
    const begr = !!K.begrAb && jetzt - K.begrAb > 80 && l > 0.1;
    if (begr !== K.begr) { K.begr = begr; sag({ begr }); }
    // Traktionskontrolle (LibreCorsa, nur Spieler 1): einzelne Zuendungen fallen aus.
    const tc = motor === physEngine && typeof VF !== 'undefined' && VF.aktiv && typeof vfHandling === 'function' && vfHandling() === 'librecorsa' && VF.dyn ? Math.round((VF.dyn.tcAktiv || 0) * 5) / 5 : 0;
    if (tc !== K.tc) { K.tc = tc; sag({ tc }); }
    const laut = extrasOn ? knallVolume * (K.fern ? 0.8 : 1) : 0;
    if (laut !== K.knallLaut) { K.knallLaut = laut; sag({ knallLaut: laut }); }
    // ANFAHREN: im ersten Gang schleift die Kupplung, bis das Auto die Drehzahl eingeholt hat. Die Physik rechnet dort die
    // Drehzahl aus dem Tempo, der Motor broellte also bei Vollgas im Leerlauf los. Nur der Ton, nicht die Anzeige.
    const schleift = gang === 0 && st.driveMode !== 'neutral' && st.driveMode !== 'reverse' && l > 0.3 && !st.isShifting;
    K.schleif += ((schleift ? 0.38 * l : 0) - K.schleif) * (1 - Math.exp(-dt / 0.11));
    if (Number.isFinite(rpm)) rpm = Math.max(rpm, P.min + K.schleif * (P.max - P.min));
    if (wach) {
      const r = Number.isFinite(rpm) ? Math.max(P.min * 0.7, Math.min(P.max * 1.06, rpm)) * (Number.isFinite(dop) ? dop : 1) : P.min;
      motorSynthRampe(K.rpm, K.r, r, t, K.takt * 1.1); motorSynthRampe(K.last, K.l, l, t, K.takt * 0.6);
    }
    store.master.gain.setTargetAtTime(silent ? 0 : engineVolume * (store.laut || 1), t, silent ? 0.09 : 0.05);
  }
  // Was die Stimme gerade tut, in der Form von stimmeLage(): eine "Schleife", deren Rate die Drehzahl in Tausend ist.
  function motorSynthLage(store, pan) {
    const K = store.kern;
    return { baender: 1, modell: store.car, raten: [+(K.r[2] / 1000).toFixed(4)], verst: [1], master: store.master ? +store.master.gain.value.toFixed(4) : null, seite: pan ? +pan.pan.value.toFixed(3) : 0, puffer: K.conv.buffer, kern: true, cpu: K.cpu };
  }

  // ---- Waechter und Rueckfall -----------------------------------------------------------------------------------------
  // Jede Stimme meldet alle zwei Sekunden, welchen Anteil der Echtzeit sie rechnet. Wird es eng, spielen zuerst weniger Gegner
  // (sie nehmen dann den leichten Ersatzmotor), und wenn schon das eigene Auto zu teuer ist, gelten wieder die Schleifen.
  function motorSynthWaechter() {
    let summe = 0, eigen = 0, fern = 0;
    // Bekommt eine Stimme keinen Takt mehr (Ton aus, Helikopter, RC-Drift, Fenster verdeckt), schlaeft sie; der naechste Takt weckt sie.
    const jetzt = performance.now();
    for (const s of MS.stimmen) if (s.kern && s.kern.wach && jetzt - s.kern.ab > 2500) { s.kern.wach = false; s.kern.node.port.postMessage({ wach: false }); }
    for (const s of MS.stimmen) if (s.kern && s.kern.wach) { summe += s.kern.cpu; if (s.kern.fern) fern++; else eigen = Math.max(eigen, s.kern.cpu); }
    MS.cpu = summe;
    if (summe > 0.3 && fern > 0) {
      MS.fernMax = Math.max(0, fern - 1);
      let letzte = null; for (const s of MS.stimmen) if (s.kern && s.kern.fern) letzte = s;
      if (letzte) stopSampleEngineIn(letzte);
      MS.ruhig = 0;
    } else if (MS.fernMax < 6 && summe < 0.12 && ++MS.ruhig > 20) { MS.fernMax++; MS.ruhig = 0; }   // es war nur ein Engpass
    MS.langsam = eigen > 0.35 ? MS.langsam + 1 : 0;
    if (MS.langsam >= 3) motorSynthAusfall('Gerät zu langsam (' + Math.round(eigen * 100) + ' %)');
  }
  // Platz fuer noch einen Gegner? Stimmen, die seit Sekunden keinen Takt mehr bekamen (Rennen neu gestartet, Auto entfernt),
  // geben ihren frei; braucht ihr Auto sie doch noch, startet sein naechster Takt sie neu.
  function motorSynthPlatz() {
    const jetzt = performance.now(); let n = 0;
    for (const s of [...MS.stimmen]) if (s.kern && s.kern.fern) { if (jetzt - s.kern.ab > 4000) stopSampleEngineIn(s); else n++; }
    return n < MS.fernMax;
  }
  function motorSynthAusfall(warum) {
    if (MS.gesperrt) return;
    MS.gesperrt = true;
    log('Live gerechneter Motorklang aus (' + warum + '), es spielen die Schleifen.', 'warn');
    setTimeout(motorKlangNeu, 0);
  }
  // Alles neu starten - nach dem Umschalten in den Optionen oder einem Ausfall. Laufende Motoren spielen danach weiter.
  function motorKlangNeu() {
    const war = sampleEngine.nodes ? sampleEngine.car : null;
    stopSampleEngine();
    if (typeof garage !== 'undefined') for (const c of garage) if (c.ghost && c.ghost.stimme) ghostStimmeStoppen(c);
    if (typeof vfNpcStimmenAus === 'function') vfNpcStimmenAus();
    MS.an = false; MS.langsam = 0; MS.fernMax = 6; MS.lauf++;   // ein noch laufendes Laden hoert damit auf
    sampleEngine.ready = sampleEngine.loading = false;
    if (!audioCtx || !soundEnabled) return Promise.resolve(false);
    return loadEngineSamples().then(() => { const k = war && typeof VF !== 'undefined' && VF.aktiv ? vfMotorZiel() : war; return k && sampleEngine.car !== k ? motorKlangStarten(k) : true; });
  }
  // Einen Motor spielen, sobald er kann (Spieler 1).
  function motorKlangStarten(k) {
    if (startSampleEngine(k)) return Promise.resolve(true);
    return motorKlangHolen(k).then((da) => da && startSampleEngine(k));
  }
  if ($('setting-motorklang-alt')) {
    const el = $('setting-motorklang-alt');
    motorKlangAlt = el.checked;
    el.addEventListener('change', () => { if (motorKlangAlt === el.checked) return; motorKlangAlt = el.checked; MS.gesperrt = false; motorKlangNeu(); });
  }

  // ---- Vorbeifahrt im Meisterschafts-Intro -------------------------------------------------------------------------------
  // Drei vorbeifahrende Autos (73-meisterschaft.js) spielten geladene Schleifen; live gerechnet sind es drei Stimmen, deren
  // Drehzahl der Doppler-Kurve folgt. `ziel` ist die Verstaerkung der Spur, `kurve` der Doppler-Faktor ueber `dauer` Sekunden.
  function motorSynthVorbei(ziel, nr, kurve, ab, dauer) {
    const L = motorKlangListe().filter((k) => MS.antwort[k]);
    if (!MS.an || !L.length) return false;
    const k = L[nr % L.length], P = motorSynthSatz(k), rpm = P.min + (0.78 + 0.07 * nr) * (P.max - P.min), K = motorSynthStimme(k, ziel, true, rpm);
    if (!K) return false;
    K.last.setValueAtTime(1, audioCtx.currentTime); K.rpm.setValueAtTime(rpm * kurve[0], audioCtx.currentTime);
    K.rpm.setValueCurveAtTime(Float32Array.from(kurve, (v) => v * rpm), ab, dauer);
    setTimeout(() => motorSynthEnde(K), (ab - audioCtx.currentTime + dauer + 0.1) * 1000);
    return true;
  }
