  // ============================== INTERNET MULTIPLAYER (v1.8.105, WIP) ==============================
  //
  // BESTELLT: "Online racing: I want an online mode where each of the racers drives individually and sees each other's
  // times. That mode should work with all existing real and virtual things. Players should not have to share their IP
  // addresses [...]. For virtual racing, each player should be able to see the other but without collisions. For this,
  // the multiplayer button should have a third option "Internet Multiplayer", that is independent of the device."
  //
  // ---- WEG DER DATEN -----------------------------------------------------------------------------------------------
  // Kein direkter Kontakt zwischen den Geraeten (kein WebRTC): jedes Geraet spricht nur mit der Web-App der Online-Zeiten
  // (Apps Script, chOnline().url, Block RAUM in tools/challenges-apps-script.gs). So sieht kein Mitspieler eine
  // IP-Adresse, und es lernt auch keine neue Stelle etwas: Google sieht die Anfragen ohnehin schon (Online-Zeiten).
  // Ein "geheimer Hash im Repo" haette nichts verborgen, das Repo ist oeffentlich; der Umweg ueber den Server schon.
  // Der Server haelt alles nur im CacheService (1 h nach der letzten Aenderung weg), nie im Sheet.
  //
  // ---- ABLAUF ------------------------------------------------------------------------------------------------------
  // Raum erstellen -> 5 Zeichen Raumcode (ohne I, L, O, 0, 1). Beitreten mit dem Code. Wer erstellt, ist Host; ist er
  // 45 s still, wird der naechste Spieler Host (der Server entscheidet). Der Host setzt den Rennplan aus den eigenen
  // Renneinstellungen (mpPlanBauen wie im WLAN) und startet: der Server nennt eine Startzeit 15 s voraus in SEINER Uhr,
  // jedes Geraet rechnet sie mit dem Uhrversatz (kuerzester Hin- und Rueckweg, wie mpUhrProbe, aber ohne die 300-ms-Grenze:
  // ueber das Internet dauert ein Aufruf 0,5 bis 2 s) in die eigene Uhr um und laesst seine eigene Ampel laufen.
  // Im Rennen jede Sekunde ein Aufruf (eigener Stand rein, Raum raus), in der Lobby alle 3 s.
  // Gelb: das Feld `gelb` wie im WLAN (autoGelbMpFeld), dazu Gelb von Hand; auf echten Bahnen folgt die eigene Bahn ueber
  // denselben Weg wie im WLAN (autoGelb.fremd, 74b-autogelb.js). Virtuell: die Autos der anderen mit Namensschild, ohne Kollision (v1.8.136; imGeisterMalen,
  // aus vfSzeneMalen in 60d gerufen), nicht in VF.npcs, also kein NPC, keine Physik, keine Wertung.
  const IM_RAUM_STORE = 'omegasim-im-raum';
  const IM_JA_STORE = 'omegasim-im-zustimmung';
  const IM_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const IM_CODE_LAENGE = 5;
  const IM_POLL_LOBBY_MS = 3000, IM_POLL_RENNEN_MS = 1000, IM_POLL_VERSTECKT_MS = 5000, IM_POLL_FEHLER_MAX_MS = 10000;
  const IM_AKTIV_S = 20;             // so lange ohne Lebenszeichen: blass, zaehlt nicht fuer Ziel und Gelb
  // v1.8.155: Probe alle 250 ms (vorher 333), und beim Senden geht zusaetzlich eine frische Probe mit (imStandJetzt).
  const IM_PROBE_MS = 250;           // Positionsprobe im Rennen (bis zu 4 gehen je Aufruf mit)
  const IM_GEIST_GLAETTEN_S = 0.12;  // Nachfuehren der Querlage (Bildtakt)
  // v1.8.155: Hochrechnen (dead reckoning) statt Anzeige weit hinter der neuesten Probe, siehe imGeistZiel/imGeistSchritt.
  const IM_EXTRA_MIN_MS = 600, IM_EXTRA_MAX_MS = 4000;   // so weit ueber die neueste Probe hinaus wird hochgerechnet
  const IM_KORR_TAU_S = 0.35;        // Zeitkonstante der Korrektur zur hochgerechneten Lage
  const IM_LENK_MAX = 0.6;           // rad: Lenkwinkel in der Probe (6 Bit, -31..31)
  const IM_START_MAX_MS = 30000;     // so lange hoechstens das Ladesymbol auf "Rennen fuer alle starten"
  const im = { an: false, code: '', pid: '', tok: '', name: '', raum: null, timer: null, laeuft: false, fehler: 0,
               proben: [], offset: 0, rennenNr: 0, rennen: null, endeNr: -1, host: '', posPuffer: [], posTimer: null,
               geister: {}, frageUmgehen: false, zuletztOk: 0, planTimer: null, gelbToast: '', status: '',
               uebernehmen: null, startLaeuft: false, startUhr: null, infoGesendet: '', stGesendet: '', ortVor: null };

  // ---- Reine Helfer (Selbsttests) ----------------------------------------------------------------------------------
  function imCodeGueltig(c) {
    return typeof c === 'string' && c.length === IM_CODE_LAENGE && c.split('').every((z) => IM_ZEICHEN.indexOf(z) >= 0);
  }
  // Eingabe aufraeumen: Grossbuchstaben, Leerzeichen und Striche weg. Verwechselbare Zeichen sind im Code nie dabei, also
  // wird nichts geraten (ein O bleibt ungueltig).
  function imCodeNorm(s) {
    const c = String(s || '').toUpperCase().replace(/[\s\-_.]/g, '');
    return imCodeGueltig(c) ? c : '';
  }
  function imEsc(x) { return String(x === undefined || x === null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
  // Uhrversatz zur Server-Uhr: Probe mit dem kuerzesten Weg der letzten 10. Ueber das Internet sind Wege von 0,5-2 s
  // normal; der Fehler ist die halbe Asymmetrie des Weges (Google leitet die Antwort um, also eher spaet).
  function imUhrProbe(t0, t1, zeit) {
    if (!Number.isFinite(zeit)) return;
    const weg = t1 - t0;
    if (!(weg >= 0) || weg > 10000) return;
    im.proben.push({ weg, off: zeit - (t0 + t1) / 2 });
    if (im.proben.length > 10) im.proben.shift();
    im.offset = im.proben.reduce((a, x) => (x.weg < a.weg ? x : a)).off;
  }
  function imServerJetzt() { return Date.now() + im.offset; }
  function imAktiv(p) { return !(p && Number.isFinite(p.alter) && p.alter > IM_AKTIV_S); }
  // Der Stand eines Spielers zaehlt nur fuer das laufende Rennen (Feld r = Rennnummer).
  function imStandVon(p, nr) { return p && p.s && String(p.s.r) === String(nr) ? p.s : null; }
  function imIstTraining(modus) { return modus === 'practice' || modus === 'qualifying'; }
  // Rangliste aus Sicht dieses Geraets: Spieler auf derselben Strecke (Schluessel sk) werden gewertet, die anderen stehen
  // darunter mit "andere Strecke" (Zeiten nicht vergleichbar). Rennen: Runden, dann Gesamtzeit; Training/Qualifying:
  // beste Runde. Abstand zum Ersten in s, bei weniger Runden in Runden.
  function imStandZeilen(spieler, meinSk, modus, nr, meinPid) {
    const zeilen = (spieler || []).map((p, i) => {
      const s = imStandVon(p, nr) || {};
      const info = p.info || {};
      return { pid: p.pid, name: p.name || '?', m: info.m === 'v' ? 'v' : 'r', ich: p.pid === meinPid,
               anders: !(meinSk && info.sk && info.sk === meinSk), n: s.n || 0, z: Number.isFinite(s.z) ? s.z : null,
               l: Number.isFinite(s.l) ? s.l : null, b: Number.isFinite(s.b) ? s.b : null, f: !!s.f, g: !!s.g,
               aktiv: imAktiv(p), ord: i, rang: null, abstand: '' };
    });
    const nachZeit = (a, b) => (a === null ? Infinity : a) - (b === null ? Infinity : b);
    const ordnen = imIstTraining(modus)
      ? (a, b) => nachZeit(a.b, b.b) || a.ord - b.ord
      : (a, b) => (b.n - a.n) || nachZeit(a.z, b.z) || a.ord - b.ord;
    const gleich = zeilen.filter((z) => !z.anders).sort(ordnen);
    const andere = zeilen.filter((z) => z.anders).sort(ordnen);
    const erster = gleich[0];
    gleich.forEach((z, i) => {
      z.rang = i + 1;
      if (!i) return;
      if (imIstTraining(modus)) { if (z.b !== null && erster.b !== null) z.abstand = '+' + ((z.b - erster.b) / 1000).toFixed(3); }
      else if (z.n < erster.n) z.abstand = '+' + (erster.n - z.n) + ' ' + t('Rd.');
      else if (z.z !== null && erster.z !== null) z.abstand = '+' + ((z.z - erster.z) / 1000).toFixed(3);
    });
    return gleich.concat(andere);
  }
  // Das erste fremde Gelb im Raum (aktiver Spieler, laufendes Rennen): { feld, name } oder null.
  function imGelbAusRaum(raum, meinPid, nr) {
    for (const p of ((raum && raum.spieler) || [])) {
      if (!p || p.pid === meinPid || !imAktiv(p)) continue;
      const s = imStandVon(p, nr);
      if (s && s.g) return { feld: String(s.g), name: String(p.name || '') };
    }
    return null;
  }
  // Das eigene Gelb fuer den Stand: automatisch (autoGelbMpFeld, wie im WLAN) oder von Hand (Rennleitung).
  // Ein uebernommenes fremdes Gelb wird nie weitergemeldet (autoGelb.phase 'gelb' mit leerer Liste -> '').
  function imGelbFeld() {
    const auto = typeof autoGelbMpFeld === 'function' ? autoGelbMpFeld() : '';
    if (auto) return auto;
    const vonHand = typeof flagState !== 'undefined' && flagState === 'yellow'
      && typeof autoGelb !== 'undefined' && autoGelb.phase === 'aus'
      && typeof raceState !== 'undefined' && (raceState === 'racing' || raceState === 'finishing');
    return vonHand ? '0|||' + String(im.name || '').replace(/\|/g, ' ').slice(0, 30) : '';
  }
  function imGelbAktiv() { return im.an && !!im.rennen; }

  // ---- Proben: Format, Empfang (v1.8.155, unabhaengig vom Weg) -----------------------------------------------------
  // v1.8.155 BESTELLT: "Ich habe einen Lag von ca. 4 Sekunden zwischen den Autos beim Multiplayer [...]. Das andere Auto
  // soll einen möglichst kleinen Lag haben. Außerdem sollten die Räder richtig lenken und das Bremslicht und richtige Licht
  // (z. B. auch Lichthupe) gut synchronisiert werden."
  // Eine Probe ist das Feld [t, v, q, k]:
  //   t  Zeit in der Uhr der Quelle (Internet: Server-Uhr, WLAN: Host-Uhr), ms
  //   v  Ort auf der Runde, auf 3 Stellen gerundet (virtuell: Anteil 0..1, echt: Teil + Anteil im Teil, Periode = Teilezahl)
  //   q  Querlage in Einheiten (virtuell), 2 Stellen
  //   k  (neu, ganze Zahl; alte Fassungen lesen nur t, v, q und uebergehen k) =
  //        Schalter (Bit 0 Bremslicht, 1 Licht, 2 Lichthupe, 3 faehrt rueckwaerts, 4 = k gueltig)
  //      + 32 * (Lenkung + 32)        Lenkwinkel in 31steln von IM_LENK_MAX (-31..31)
  //      + 2048 * (Rest + 50)         feiner Ort: v - gerundetes v in 1e-5 Runden (-50..50)
  //      + 262144 * Tempo             Runden je s mal 1e5 (0..131071, also Runden ab 0,77 s)
  // Das Apps Script (raumStand) laesst 4 Zahlen je Probe durch und rundet auf 3 Nachkommastellen; ganze Zahlen bleiben
  // also heil, es braucht KEIN neues Skript. Derselbe Aufbau taugt fuer einen spaeteren direkten Weg (Datenkanal): der
  // ruft fuer jede Probe imSampleDecode und gibt sie mit imGeistFuettern an denselben Geist; Zeichnen bleibt gleich.
  function imSampleEncode(s) {
    const v = Number(s && s.v) || 0, v3 = Math.round(v * 1000) / 1000;
    const fl = (s.br ? 1 : 0) | (s.li ? 2 : 0) | (s.fl ? 4 : 0) | (Number(s.rate) < 0 ? 8 : 0) | 16;
    const lenk = Number.isFinite(s.lenk) ? Math.max(-31, Math.min(31, Math.round(s.lenk / IM_LENK_MAX * 31))) : 0;
    const rest = Math.max(-50, Math.min(50, Math.round((v - v3) * 1e5)));
    const tempo = Math.max(0, Math.min(131071, Math.round(Math.abs(Number(s.rate) || 0) * 1e5)));
    return [Math.round(Number(s.t) || 0), v3, Math.round((Number(s.q) || 0) * 100) / 100,
      fl + 32 * (lenk + 32) + 2048 * (rest + 50) + 262144 * tempo];
  }
  // Gegenstueck: { t, v, q, mehr, br, li, fl, lenk (rad), rate (Runden je s, rueckwaerts negativ) }. Ohne k (alte Fassung)
  // ist mehr false, Licht an, keine Bremse, Lenkung 0 und rate null (dann aus den Proben). Kaputt: null.
  function imSampleDecode(a) {
    if (!Array.isArray(a)) return null;
    const t = Number(a[0]), v = Number(a[1]), q = Number(a[2]);
    if (!Number.isFinite(t) || !Number.isFinite(v)) return null;
    const s = { t, v, q: Number.isFinite(q) ? q : 0, mehr: false, br: false, li: true, fl: false, lenk: 0, rate: null };
    const k = Number(a[3]);
    if (!Number.isFinite(k) || k < 16 || k > 4e10 || Math.floor(k) !== k || !((k % 32) & 16)) return s;
    const fl = k % 32;
    s.mehr = true;
    s.br = !!(fl & 1); s.li = !!(fl & 2); s.fl = !!(fl & 4);
    s.lenk = (Math.floor(k / 32) % 64 - 32) / 31 * IM_LENK_MAX;
    s.v = v + (Math.floor(k / 2048) % 128 - 50) / 1e5;
    s.rate = Math.floor(k / 262144) / 1e5 * ((fl & 8) ? -1 : 1);
    return s;
  }
  // DER Einstieg fuer neue Proben eines Mitspielers (Internet, WLAN, spaeter ein direkter Weg): proben = entschluesselte
  // Proben (imSampleDecode), periode wie bei imGeistProbe, jetzt = Uhr der Quelle beim Eintreffen (fuer die Verspaetung).
  // Gibt true zurueck, wenn mindestens eine neue dabei war.
  function imGeistFuettern(g, proben, periode, jetzt) {
    let neu = null, flNeu = false;
    for (const s of (proben || [])) {
      if (!s || !imGeistProbe(g, s.t, s.v, s.q, periode)) continue;
      const p = g.proben[g.proben.length - 1];
      p.r = Number.isFinite(s.rate) ? s.rate * (g.periode > 0 ? g.periode : 1) : null;   // in Einheiten von v je s
      if (s.mehr && s.fl) flNeu = true;
      neu = s;
    }
    if (!neu) return false;
    g.mehr = !!neu.mehr;
    if (neu.mehr) {
      g.br = neu.br; g.li = neu.li; g.fl = neu.fl; g.lenkZiel = neu.lenk;
      if (flNeu) g.flBis = performance.now() + (typeof FLASH_MS !== 'undefined' ? FLASH_MS : 920);
    }
    if (Number.isFinite(jetzt)) imGeistLag(g, jetzt - g.proben[g.proben.length - 1].t);
    return true;
  }
  // Licht eines Mitspielers jetzt: Licht an/aus, mit Lichthupe im selben Takt wie am eigenen Auto (vfLichtMitHupe).
  // Alte Fassung ohne Angaben: wie bisher an (wie ein NPC).
  function imGeistLicht(g, jetzt) {
    if (!g.mehr) return true;
    const tJetzt = jetzt === undefined ? performance.now() : jetzt;
    const flAn = jetzt !== undefined ? !!g.fl : tJetzt < (g.flBis || 0);
    if (!flAn) return !!g.li;
    const per = typeof FLASH_PERIOD_MS !== 'undefined' ? FLASH_PERIOD_MS : 350, an = typeof FLASH_ON_MS !== 'undefined' ? FLASH_ON_MS : 220;
    return (tJetzt % per) < an ? !g.li : !!g.li;
  }
  // Die eigene Probe (Internet und WLAN): Ort o = { v, q } (imVfOrt / imEchtOrt), Tempo aus der vorigen eigenen Probe
  // (Runden je s, leicht geglaettet), Lenkung, Bremslicht, Licht und Lichthupe wie am eigenen Auto (vfModellMalen).
  function imEigeneProbe(tz, virt, o, periode) {
    const P = periode > 0 ? periode : 1;
    const s = { t: tz, v: o.v, q: o.q || 0, rate: 0, lenk: 0, br: false, li: false, fl: false };
    const vor = im.ortVor;
    if (vor && vor.virt === virt && vor.P === P && tz > vor.t && tz - vor.t < 3000) {
      let d = o.v - vor.v;
      d -= Math.round(d / P) * P;
      const r = d / P / ((tz - vor.t) / 1000);
      s.rate = Number.isFinite(vor.rate) ? vor.rate * 0.35 + r * 0.65 : r;
    }
    im.ortVor = { t: tz, v: o.v, virt, P, rate: s.rate };
    try {
      s.li = typeof headlightsOn !== 'undefined' ? !!headlightsOn : false;
      s.fl = typeof lightFx !== 'undefined' && typeof rennZeitJetzt === 'function' && rennZeitJetzt() < lightFx.flashUntil;
      s.br = !!(typeof physEngine !== 'undefined' && physEngine.outputs && physEngine.outputs.lights && physEngine.outputs.lights.brake);
      if (virt && typeof VF !== 'undefined' && Number.isFinite(VF.lenkWinkel)) s.lenk = VF.lenkWinkel;
    } catch (e) { /* ohne Angaben */ }
    return s;
  }

  // ---- Geist: Proben, Zwischenwerte, Anzeige -----------------------------------------------------------------------
  // Eine Probe ist [t (Server-Uhr), v, q]: v ist der Ort auf der Runde (virtuell: Anteil 0..1, echt: Teil + Anteil im Teil,
  // Periode = Teilezahl), q die Querlage (virtuell, Einheiten). v wird beim Eintreffen entwickelt (stetig ueber den
  // Rundenwechsel), damit das Zwischenrechnen nie ueber die Ziellinie zurueckspringt.
  // v1.8.155: verzug ist 0 (die Anzeige wird auf JETZT hochgerechnet), horizont = wie weit hochgerechnet werden darf.
  function imGeistNeu(pid) { return { pid, proben: [], periode: 1, verzug: 0, verzugZiel: 1500, horizont: IM_EXTRA_MAX_MS, lags: [], anz: null, auto: 'v5r', lack: '', livree: '', echt: false, kollision: false, npc: false, mehr: false, br: false, li: true, fl: false, flBis: 0, lenk: 0, lenkZiel: 0 }; }
  function imGeistProbe(g, tz, v, q, periode) {
    if (!Number.isFinite(tz) || !Number.isFinite(v)) return false;
    if (periode > 0 && periode !== g.periode) { g.periode = periode; g.proben.length = 0; g.anz = null; }
    const P = g.periode, l = g.proben[g.proben.length - 1];
    if (l && tz <= l.t) return false;   // doppelt oder veraltet
    let wert = ((v % P) + P) % P;
    if (l) {
      let d = wert - (((l.v % P) + P) % P);
      d -= Math.round(d / P) * P;          // kuerzester Weg ueber die Ziellinie
      wert = l.v + d;
    }
    g.proben.push({ t: tz, v: wert, q: Number.isFinite(q) ? q : 0 });
    if (g.proben.length > 16) g.proben.shift();
    return true;
  }
  // Wert zur Zeit t: zwischen zwei Proben linear, danach hoechstens 1,5 s mit dem letzten Tempo weiter, davor die erste.
  function imGeistWert(g, t) {
    const P = g.proben;
    if (!P.length) return null;
    if (t <= P[0].t) return { v: P[0].v, q: P[0].q };
    for (let i = 1; i < P.length; i++) {
      if (t <= P[i].t) {
        const a = P[i - 1], b = P[i], f = (t - a.t) / Math.max(1, b.t - a.t);
        return { v: a.v + (b.v - a.v) * f, q: a.q + (b.q - a.q) * f };
      }
    }
    const b = P[P.length - 1], a = P.length > 1 ? P[P.length - 2] : null;
    const tempo = a && b.t > a.t ? (b.v - a.v) / (b.t - a.t) : 0;
    return { v: b.v + tempo * Math.min(1500, t - b.t), q: b.q };
  }
  // Verspaetungen der Proben merken. v1.8.155: daraus der Horizont des Hochrechnens: groesste Verspaetung plus ein
  // Abrufabstand (bis das naechste Paket kommt, 1,5 s), 0,6 bis 4 s. verzugZiel bleibt als Messwert, wird nicht mehr benutzt.
  function imGeistLag(g, lag) {
    if (!Number.isFinite(lag)) return;
    g.lags.push(Math.max(0, lag));
    if (g.lags.length > 8) g.lags.shift();
    const m = Math.max.apply(null, g.lags);
    g.verzugZiel = Math.max(600, Math.min(4500, m + 250));
    g.horizont = Math.max(IM_EXTRA_MIN_MS, Math.min(IM_EXTRA_MAX_MS, m + 1500));
  }
  // Tempo an der neuesten Probe in Einheiten von v je s: mitgeschickt (k) oder aus den letzten zwei Proben.
  function imGeistTempo(g) {
    const P = g.proben, b = P[P.length - 1], a = P.length > 1 ? P[P.length - 2] : null;
    if (!b) return 0;
    let r = Number.isFinite(b.r) ? b.r : (a && b.t > a.t ? (b.v - a.v) / (b.t - a.t) * 1000 : 0);
    const grenze = 2 * (g.periode || 1);   // mehr als 2 Runden je s ist Unsinn
    return Math.max(-grenze, Math.min(grenze, r));
  }
  // v1.8.155: die Lage zur Zeit t (Uhr der Quelle). Bis zur neuesten Probe wie bisher zwischen den Proben, danach
  // HOCHGERECHNET (dead reckoning) mit Tempo und Beschleunigung der neuesten Proben, hoechstens g.horizont ms weit; ein
  // bremsendes Auto kommt dabei zum Stehen statt rueckwaerts zu rollen. Gibt { v, q, r } zurueck (r = Tempo jetzt).
  function imGeistZiel(g, t) {
    const P = g.proben;
    if (!P.length) return null;
    const b = P[P.length - 1], a = P.length > 1 ? P[P.length - 2] : null;
    const r = imGeistTempo(g);
    if (t <= b.t) { const w = imGeistWert(g, t); return { v: w.v, q: w.q, r }; }
    let acc = 0;
    if (a && Number.isFinite(a.r) && Number.isFinite(b.r) && b.t - a.t >= 50) {
      acc = (b.r - a.r) / ((b.t - a.t) / 1000);
      const am = Math.abs(r) + 0.02 * (g.periode || 1);   // hoechstens das ganze Tempo je s
      acc = Math.max(-am, Math.min(am, acc));
    }
    let h = Math.min(t - b.t, g.horizont || IM_EXTRA_MAX_MS) / 1000;
    if (acc && Math.sign(acc) !== Math.sign(r) && r) h = Math.min(h, Math.abs(r / acc));   // bis zum Stillstand
    const qr = a && b.t > a.t ? (b.q - a.q) / (b.t - a.t) * 1000 : 0;
    return { v: b.v + r * h + 0.5 * acc * h * h, q: b.q + qr * Math.min(h, 0.4), r: r + acc * h };
  }
  // Ein Bildschritt der Anzeige (v1.8.155): die Anzeige faehrt mit dem hochgerechneten Tempo weiter und wird WEICH zur
  // hochgerechneten Lage gezogen (Zeitkonstante IM_KORR_TAU_S, Korrektur hoechstens 60 % des Tempos plus 2 % Runde je s),
  // also ohne Spruenge. Faehrt das Auto vorwaerts, geht die Anzeige nie rueckwaerts (zu weit vorne: sie wartet). Nur ein
  // stehendes Auto wird weich auf seine gemeldete Stelle zurueckgezogen. Mehr als eine Viertelrunde daneben: neu setzen.
  function imGeistSchritt(g, tServer, dt) {
    const d = Math.max(0, Math.min(0.25, dt || 0));
    const ziel = imGeistZiel(g, tServer - (g.verzug || 0));
    if (!ziel) return null;
    const P = g.periode || 1;
    if (!g.anz || Math.abs(ziel.v - g.anz.v) > P * 0.25) { g.anz = { v: ziel.v, q: ziel.q }; g.lenk = g.lenkZiel || 0; return g.anz; }
    const fehl = ziel.v - g.anz.v;
    const korrMax = (0.6 * Math.abs(ziel.r) + 0.02 * P) * d;
    let schritt = ziel.r * d + Math.max(-korrMax, Math.min(korrMax, fehl * (1 - Math.exp(-d / IM_KORR_TAU_S))));
    const steht = 0.002 * P, rNeu = imGeistTempo(g);   // gemeldetes Tempo der neuesten Probe
    if (rNeu > steht) schritt = Math.max(0, schritt);
    else if (rNeu < -steht) schritt = Math.min(0, schritt);
    else schritt = Math.max(-0.05 * P * d, Math.min(0.05 * P * d, fehl * (1 - Math.exp(-d / 0.5))));   // steht: langsam hin
    g.anz.v += schritt;
    const a = 1 - Math.exp(-d / IM_GEIST_GLAETTEN_S);
    g.anz.q += (ziel.q - g.anz.q) * a;
    g.lenk = (g.lenk || 0) + ((g.lenkZiel || 0) - (g.lenk || 0)) * (1 - Math.exp(-d / 0.08));
    return g.anz;
  }

  // ---- Strecke, Ort auf der Strecke ------------------------------------------------------------------------------
  // v1.8.155 GEMELDET: "Ich habe sogar auf dem Gastgerät und Host 'Törnerschleife 2.0' ausgewählt, aber es wurde in eine
  // andere Strecke geladen." Bis 1.8.154 war die Strecke hier IMMER die gebaute Bahn (currentTrackTiles), auch wenn
  // virtuell eine freie Strecke (Toernerschleife, Hockenheim, ...) oder die Gegenrichtung gewaehlt war. Jetzt die Strecke,
  // die wirklich gefahren wird: virtuell die laufende Fahrt (VF.freiId bzw. die Bahn, Richtung VF.gegen) oder die Wahl im
  // Menue (vfFreiWahl, vfGegenAn; ohne gebaute Bahn die Ersatzstrecke), echt die gebaute Bahn. Kennung c / Schluessel sk:
  // freie Strecke 'frei:<id>', Bahn ihr Code; Gegenrichtung mit '|g' dahinter.
  function imVirtuell() {
    return (typeof vfAktiv === 'function' && vfAktiv()) || (typeof fahrModusVirtuell === 'function' && fahrModusVirtuell());
  }
  let imErsatzMerk = null;
  function imErsatzTiles() {
    let code = '';
    try { code = typeof vfErsatzCode === 'function' ? vfErsatzCode() : ''; } catch (e) { code = ''; }
    if (!code && typeof VF_ERSATZ_CODE !== 'undefined') code = VF_ERSATZ_CODE;
    if (imErsatzMerk && imErsatzMerk.code === code) return imErsatzMerk.tiles;
    let tiles = null;
    try { const p = codeToTrack(code); tiles = p && p.tiles && p.tiles.length >= 3 ? p.tiles : null; } catch (e) { tiles = null; }
    imErsatzMerk = { code, tiles };
    return tiles;
  }
  // Virtuelle Strecke jetzt: { f: freie Strecke oder '', g: Gegenrichtung, tiles: Bahn (ohne freie Strecke) }.
  function imVirtWahl() {
    if (typeof vfAktiv === 'function' && vfAktiv()) {
      if (VF.freiId) return { f: VF.freiId, g: !!VF.gegen, tiles: null };
      const tl = typeof currentTrackTiles !== 'undefined' && currentTrackTiles && currentTrackTiles.length >= 3 ? currentTrackTiles : VF.tiles;
      return { f: '', g: !!VF.gegen, tiles: tl || null };
    }
    const f = typeof vfFreiWahl === 'function' ? vfFreiWahl() : '';
    const g = typeof vfGegenAn === 'function' && vfGegenAn();
    if (f) return { f, g, tiles: null };
    const tl = typeof currentTrackTiles !== 'undefined' && currentTrackTiles && currentTrackTiles.length >= 3 ? currentTrackTiles : imErsatzTiles();
    return { f: '', g, tiles: tl };
  }
  let imStreckeMerk = null;
  function imStrecke() {
    let tiles = null, frei = '', gegen = false;
    if (imVirtuell()) { const w = imVirtWahl(); tiles = w.tiles; frei = w.f; gegen = !!w.g; }
    else tiles = typeof currentTrackTiles !== 'undefined' ? currentTrackTiles : null;
    const zu = gegen ? '|g' : '';
    if (frei) {
      const fc = typeof vfFreiCache !== 'undefined' && vfFreiCache[frei];
      const id = 'frei:' + frei + zu;
      return { c: id, sk: id, n: fc && fc.tiles ? fc.tiles.length : 0, f: frei, g: gegen };
    }
    if (!tiles || tiles.length < 3) return { c: '', sk: '', n: 0 };
    if (imStreckeMerk && imStreckeMerk.tiles === tiles && imStreckeMerk.n === tiles.length && imStreckeMerk.zu === zu) return imStreckeMerk.w;
    let c = '', sk = '';
    try { c = trackToCode(tiles); } catch (e) { c = ''; }
    try { sk = typeof skSchluessel === 'function' ? skSchluessel(tiles) : c; } catch (e) { sk = c; }
    const w = { c: c ? String(c).slice(0, 160 - zu.length) + zu : '', sk: sk ? String(sk).slice(0, 120 - zu.length) + zu : '', n: tiles.length, f: '', g: gegen };
    imStreckeMerk = { tiles, n: tiles.length, zu, w };
    return w;
  }
  // v1.8.155 BESTELLT: "Die Strecke soll vom Host bestimmt sein [...]. Und die Strecke, auf der das Rennen stattfindet, soll
  // diejenige sein, die aktuell im Menü ist." Die Strecke im Menue (bzw. der laufenden Fahrt) fuer den Rennplan:
  // { f: freie Strecke, g: Gegenrichtung 0/1, c: Code der Bahn (ohne freie Strecke), m: 'v'/'r', n: Name }. Echt: die gebaute
  // Bahn (virtuelle Gaeste fahren dann genau diese Bahn virtuell).
  function imMenueStrecke() {
    if (imVirtuell()) {
      const w = imVirtWahl();
      if (w.f) return { m: 'v', f: w.f, g: w.g ? 1 : 0, c: '', n: (typeof VF_FREIE !== 'undefined' && VF_FREIE[w.f] ? VF_FREIE[w.f].name : w.f) };
      let c = '';
      try { c = w.tiles ? trackToCode(w.tiles) : ''; } catch (e) { c = ''; }
      return { m: 'v', f: '', g: w.g ? 1 : 0, c: String(c).slice(0, 600), n: '' };
    }
    const tiles = typeof currentTrackTiles !== 'undefined' ? currentTrackTiles : null;
    let c = '';
    try { c = tiles && tiles.length >= 3 ? trackToCode(tiles) : ''; } catch (e) { c = ''; }
    return { m: 'r', f: '', g: 0, c: String(c).slice(0, 600), n: '' };
  }
  // Schluessel (wie imStrecke().sk) einer Strecke aus dem Plan, gemerkt je Code.
  const imStSkMerk = new Map();
  function imStSk(st) {
    if (!st) return '';
    const zu = st.g ? '|g' : '';
    if (st.f) return 'frei:' + st.f + zu;
    if (!st.c) return '';
    if (!imStSkMerk.has(st.c)) {
      let sk = '';
      try { const p = codeToTrack(st.c); sk = p && p.tiles && p.tiles.length >= 3 ? String(typeof skSchluessel === 'function' ? skSchluessel(p.tiles) : st.c).slice(0, 120) : ''; } catch (e) { sk = ''; }
      if (imStSkMerk.size > 20) imStSkMerk.clear();
      imStSkMerk.set(st.c, sk);
    }
    const sk = imStSkMerk.get(st.c);
    return sk ? sk.slice(0, 120 - zu.length) + zu : '';
  }
  // Die Strecke im Plan des Raums (Feld st im Text x) oder null (alter Host ohne Strecke).
  let imPlanStMerk = { x: null, st: null };
  function imPlanSt(plan) {
    if (!plan) return null;
    if (plan.st && typeof plan.st === 'object') return plan.st;
    const x = typeof plan.x === 'string' ? plan.x : '';
    if (imPlanStMerk.x !== x) {
      let st = null;
      try { const o = x ? JSON.parse(x) : null; st = o && o.st && typeof o.st === 'object' && (o.st.f || o.st.c) ? o.st : null; } catch (e) { st = null; }
      imPlanStMerk = { x, st };
    }
    return imPlanStMerk.st;
  }
  function imStName(st) {
    if (!st) return '';
    const name = st.f ? t((typeof VF_FREIE !== 'undefined' && VF_FREIE[st.f] ? VF_FREIE[st.f].name : st.n) || st.f)
      : st.m === 'r' ? t('Echte Bahn des Hosts') : t('Gebaute Bahn des Hosts');
    return name + (st.g ? ' (' + t('Gegenrichtung') + ')' : '');
  }
  // Was ein virtueller Fahrer fuer das gemeinsame Rennen laedt: { frei, gegen } oder { tiles, gegen } oder { fehler }.
  // Ohne Strecke im Plan (Host mit alter Fassung): die eigene Wahl im Menue.
  function imPlanStreckeAufloesen(st) {
    if (!st || (!st.f && !st.c)) {
      const w = imVirtWahl();
      if (w.f) return { frei: w.f, gegen: !!w.g };
      return w.tiles && w.tiles.length >= 3 ? { tiles: w.tiles, gegen: !!w.g } : { fehler: t('Diese Runde braucht eine Strecke: erst scannen, laden oder bauen.') };
    }
    if (st.f) {
      return typeof VF_FREIE !== 'undefined' && VF_FREIE[st.f] ? { frei: st.f, gegen: !!st.g }
        : { fehler: t('Die Strecke des Hosts gibt es in dieser App-Fassung nicht. Bitte die App aktualisieren.') + ' (' + String(st.n || st.f).slice(0, 40) + ')' };
    }
    let p = null;
    try { p = codeToTrack(st.c); } catch (e) { p = null; }
    return p && p.tiles && p.tiles.length >= 3 ? { tiles: p.tiles, gegen: !!st.g } : { fehler: t('Die Strecke des Hosts lässt sich nicht laden.') };
  }
  // Startplatz in der gemeinsamen Aufstellung: Reihenfolge ord aus dem Plan (Host zuerst), fremde Kennung dahinter.
  function imGitterPlatz(ord) {
    const L = Array.isArray(ord) ? ord.filter((x) => typeof x === 'string' && x).slice(0, 8) : [];
    let i = L.indexOf(im.pid);
    if (i < 0) i = L.length;
    return { platz: i, menschen: Math.max(L.length, i + 1) };
  }
  // Reihenfolge fuer den Plan: der Host (dieses Geraet) vorne, dann die aktiven anderen in der Reihenfolge des Raums.
  function imReihenfolge() {
    const L = im.pid ? [im.pid] : [];
    for (const p of ((im.raum && im.raum.spieler) || [])) if (p && p.pid && p.pid !== im.pid && imAktiv(p) && L.length < 8) L.push(String(p.pid));
    return L;
  }
  // Bogenlaenge der Mittellinie und je Teil der erste Punkt (VF.pts[i].tile), gemerkt je Punktliste.
  let imBogenMerk = null;
  function imBogen(pts) {
    if (imBogenMerk && imBogenMerk.pts === pts) return imBogenMerk;
    const n = pts.length, bogen = [0];
    for (let i = 1; i <= n; i++) { const a = pts[i - 1], b = pts[i % n]; bogen[i] = bogen[i - 1] + Math.hypot(b.x - a.x, b.y - a.y); }
    const teilS = [];
    for (let i = 0; i < n; i++) { const k = pts[i].tile; if (k >= 0 && teilS[k] === undefined) teilS[k] = bogen[i]; }
    imBogenMerk = { pts, bogen, runde: bogen[n], teilS };
    return imBogenMerk;
  }
  // Eigener Ort in der virtuellen Fahrt: Anteil der Runde und Querlage.
  function imVfOrt() {
    if (typeof VF === 'undefined' || !VF.aktiv || !VF.pts || !VF.nrm || VF.hubschrauber) return null;
    const P = VF.pts, N = VF.nrm, n = P.length, i = VF.idx || 0;
    if (!P[i] || !N[i]) return null;
    const B = imBogen(P), a = P[i], b = P[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    const laengs = Math.max(-L, Math.min(L, ((VF.x - a.x) * dx + (VF.y - a.y) * dy) / L));
    const s = B.bogen[i] + laengs;
    return { v: (((s / B.runde) % 1) + 1) % 1, q: (VF.x - a.x) * N[i].x + (VF.y - a.y) * N[i].y };
  }
  // Ort des eigenen echten Autos: Teil + Anteil (trackCarMarks, wie die Karte und der Info-Screen).
  function imEchtOrt() {
    const m = typeof trackCarMarks === 'function' ? trackCarMarks().find((x) => x && x.rolle === 'player' && x.index !== null && x.index !== undefined) : null;
    return m ? { v: m.index + Math.max(0, Math.min(0.999, m.phase || 0)), q: 0 } : null;
  }
  // Ort eines Geists in der eigenen virtuellen Welt: Bogenlaenge -> Punkt, Querlage entlang der Normalen, Richtung aus
  // der Linie 1,5 Einheiten davor und dahinter (wie die NPCs).
  function imPfadPunkt(B, pts, nrm, s) {
    const n = pts.length;
    s = ((s % B.runde) + B.runde) % B.runde;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (B.bogen[m] <= s) lo = m; else hi = m - 1; }
    const j = lo, f = Math.max(0, Math.min(1, (s - B.bogen[j]) / Math.max(1e-9, B.bogen[j + 1] - B.bogen[j])));
    const a = pts[j], b = pts[(j + 1) % n], na = nrm[j], nb = nrm[(j + 1) % n];
    return { j, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, nx: na.x + (nb.x - na.x) * f, ny: na.y + (nb.y - na.y) * f };
  }
  function imGeistLage(g, anz) {
    if (typeof VF === 'undefined' || !VF.pts || !VF.nrm || !anz) return null;
    const B = imBogen(VF.pts);
    let s;
    if (g.echt) {
      const N = g.periode, w = ((anz.v % N) + N) % N, k = Math.floor(w), f = w - k;
      const s0 = B.teilS[k], s1 = B.teilS[(k + 1) % N];
      if (s0 === undefined || s1 === undefined) return null;
      s = s0 + (((s1 - s0) % B.runde) + B.runde) % B.runde * f;
    } else s = (((anz.v % 1) + 1) % 1) * B.runde;
    const p = imPfadPunkt(B, VF.pts, VF.nrm, s);
    const a = imPfadPunkt(B, VF.pts, VF.nrm, s - 1.5), b = imPfadPunkt(B, VF.pts, VF.nrm, s + 1.5);
    const q = g.echt ? 0 : anz.q;
    return { x: p.x + p.nx * q, y: p.y + p.ny * q, h: Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI, s };
  }

  // ---- Zustimmung und Name -----------------------------------------------------------------------------------------
  function imZugestimmt() { try { return localStorage.getItem(IM_JA_STORE) === '1'; } catch (e) { return false; } }
  function imNameLesen() { try { return String((chOnline().fahrer || '')).trim().slice(0, 16); } catch (e) { return ''; } }
  function imNameSetzen(n) {
    n = String(n || '').trim().slice(0, 16);
    if (!n) return;
    if (typeof skNameSetzen === 'function') skNameSetzen(n);
    else { const o = chOnline(); o.fahrer = n; chSchreiben(CH_ONLINE_STORE, o); }
  }
  // Einmal vor der ersten Nutzung (wie die Frage nach den Online-Zeiten): was gesendet wird und wie lange es bleibt.
  // Fehlt der Name, steht das Namensfeld gleich mit im Dialog.
  function imZustimmungText() {
    return t('Internet Multiplayer sendet über den Server der Online-Zeiten (Google Apps Script): deinen Namen, den Raumcode, den Streckencode, dein Auto, deine Rundenzeiten und in der virtuellen Fahrt deine Position auf der Strecke.')
      + '\n' + t('Die Daten liegen nur vorübergehend auf dem Server und sind nach dem Rennen, spätestens nach 1 Stunde, gelöscht.')
      + '\n' + t('Die Mitspieler sehen deine IP-Adresse nicht; nur Google sieht sie, wie bei den Online-Zeiten.');
  }
  function imVorbereiten(weiter) {
    const name = imNameLesen();
    const eingabe = name ? null : { label: t('Mein Name'), wert: '' };
    const nameAusDialog = () => { const feld = $('k-frage-eingabe-feld'); return ((feld ? feld.value : '') || (typeof kFrageWert !== 'undefined' ? kFrageWert : '') || '').trim(); };
    if (imZugestimmt() && name) { weiter(); return; }
    if (imZugestimmt()) {
      konsoleFrage(t('Internet Multiplayer'), t('Unter welchem Namen sehen dich die anderen?'),
        [[t('Weiter'), () => { const n = nameAusDialog(); if (!n) { imStatus(t('Ohne Namen geht es nicht.'), true); return; } imNameSetzen(n); weiter(); }],
         [t('Abbrechen'), null]], true, null, eingabe);
      return;
    }
    konsoleFrage(t('Internet Multiplayer'), imZustimmungText(),
      [[t('Einverstanden'), () => {
         if (!name) { const n = nameAusDialog(); if (!n) { imStatus(t('Ohne Namen geht es nicht.'), true); return; } imNameSetzen(n); }
         try { localStorage.setItem(IM_JA_STORE, '1'); } catch (e) { /* dann wird beim naechsten Mal wieder gefragt */ }
         weiter();
       }],
       [t('Abbrechen'), null]], true, null, eingabe);
  }

  // ---- Server ----------------------------------------------------------------------------------------------------
  function imUrl() { try { return chOnline().url || CH_STANDARD_URL; } catch (e) { return CH_STANDARD_URL; } }
  async function imPost(d) {
    const t0 = Date.now();
    // text/plain ohne JSON-Kopf: kein CORS-Vorabruf (wie chEintragSenden).
    const r = await fetch(imUrl(), { method: 'POST', body: JSON.stringify(Object.assign({ art: 'raum' }, d)), cache: 'no-store' });
    const t1 = Date.now();
    const j = await r.json();
    if (j && Number.isFinite(j.zeit)) imUhrProbe(t0, t1, j.zeit);
    // Ein altes Skript ohne Block RAUM antwortet mit der Pruefung der Challenge-Zeiten.
    if (j && !j.ok && j.fehler === 'unbekannte Challenge') throw Object.assign(new Error(t('Der Server kennt Internet Multiplayer noch nicht (Apps Script neu bereitstellen).')), { endgueltig: true });
    return j;
  }
  function imInfo() {
    const virt = typeof fahrModusVirtuell === 'function' && fahrModusVirtuell();
    const st = imStrecke();
    const o = { m: virt ? 'v' : 'r', sk: st.sk, c: st.c, a: '', l: '', lv: '', sn: '' };
    // v1.8.155: Name der Strecke (freie Strecke) fuer die Lobby; das Skript kennt das Feld sn schon seit 1.8.105.
    try { if (st.f && typeof VF_FREIE !== 'undefined' && VF_FREIE[st.f]) o.sn = String(VF_FREIE[st.f].name).slice(0, 32); } catch (e) { o.sn = ''; }
    try {
      if (virt && typeof vfAutoWahl === 'function') { o.a = vfAutoWahl(); o.l = vfLack() || ''; o.lv = vfLivree(o.a) || ''; }
      else if (typeof playerCar !== 'undefined' && playerCar) o.a = String(carModellWert(playerCar.modellId) || '').slice(0, 24);
    } catch (e) { /* ohne Auto */ }
    return o;
  }
  function imSpeichern() {
    try {
      if (!im.an) localStorage.removeItem(IM_RAUM_STORE);
      else localStorage.setItem(IM_RAUM_STORE, JSON.stringify({ code: im.code, pid: im.pid, tok: im.tok, at: Date.now() }));
    } catch (e) { /* privat */ }
  }
  function imGemerkt() { try { return JSON.parse(localStorage.getItem(IM_RAUM_STORE) || 'null'); } catch (e) { return null; } }
  function imStatus(text, schlecht) {
    im.status = text;
    const el = $('im-status');
    if (el) { el.textContent = text; el.style.color = schlecht ? 'var(--bad)' : ''; }
  }
  function imBeitretenFertig(j) {
    im.an = true; im.code = j.code; im.pid = j.pid; im.tok = j.tok; im.name = imNameLesen();
    im.endeNr = -1; im.host = ''; im.fehler = 0; im.geister = {}; im.infoGesendet = ''; im.stGesendet = '';
    imSpeichern();
    if (j.raum) imRaumAufnehmen(j.raum);
    imTaktPlanen(200);
  }
  async function imErstellen() {
    if (im.an) { imStatus(t('Du bist schon in einem Raum.')); return; }
    imVorbereiten(async () => {
      imStatus(t('Raum wird erstellt …'));
      try {
        const j = await imPost({ a: 'neu', k: 'n' + Math.random().toString(36).slice(2, 12), name: imNameLesen(), info: imInfo(), plan: imPlanBauen() });
        if (!j || !j.ok) throw new Error(t((j && j.fehler) || 'abgelehnt'));
        imBeitretenFertig(j);
        imStatus(t('Raum erstellt. Sag den anderen den Code.'));
      } catch (e) { imStatus(t('Fehler') + ': ' + (e.message || e), true); }
    });
  }
  async function imBeitreten(roh) {
    const code = imCodeNorm(roh !== undefined ? roh : ($('im-code-feld') || { value: '' }).value);
    if (!code) { imStatus(t('Der Raumcode hat 5 Zeichen (Buchstaben und Ziffern).'), true); return; }
    if (im.an) { imStatus(t('Du bist schon in einem Raum.')); return; }
    imVorbereiten(async () => {
      imStatus(t('Trete bei …'));
      try {
        // Derselbe Raum wie zuletzt (Funkloch, neu geladen): mit der alten Kennung weiter, nicht als neuer Spieler.
        const alt = imGemerkt();
        if (alt && alt.code === code && alt.pid && alt.tok) {
          const w = await imPost({ a: 'zug', code, pid: alt.pid, tok: alt.tok, info: imInfo() });
          if (w && w.ok) { imBeitretenFertig({ code, pid: alt.pid, tok: alt.tok, raum: w.raum }); imStatus(t('Wieder im Raum.')); return; }
        }
        const j = await imPost({ a: 'bei', k: 'n' + Math.random().toString(36).slice(2, 12), code, name: imNameLesen(), info: imInfo() });
        if (!j || !j.ok) throw new Error(t((j && j.fehler) || 'abgelehnt'));
        imBeitretenFertig(j);
        imStatus(t('Im Raum. Der Host startet das Rennen.'));
      } catch (e) { imStatus(t('Fehler') + ': ' + (e.message || e), true); }
    });
  }
  function imZuruecksetzen(text) {
    im.an = false; im.raum = null; im.rennen = null; im.geister = {}; im.posPuffer = [];
    imStartLaedt(false);
    if (im.timer) { clearTimeout(im.timer); im.timer = null; }
    imPosTakt();
    if (typeof autoGelb !== 'undefined' && autoGelb) autoGelb.fremd = '';
    imSpeichern();
    imZeichnen();
    if (text) imStatus(text);
  }
  async function imVerlassen() {
    if (!im.an) return;
    const d = { a: 'weg', code: im.code, pid: im.pid, tok: im.tok };
    imZuruecksetzen(t('Raum verlassen.'));
    try { await imPost(d); } catch (e) { /* der Server raeumt nach 3 min selbst auf */ }
  }
  // Rennplan: derselbe wie "Rennen fuer alle" im WLAN (mpPlanBauen: Modus, Laenge, Wetter, Wind, Zufallsevents,
  // automatische Gelbe Flagge, Preset). Wetterplan, Wind und Zufallsevents gehen als ein Textfeld x mit (hoechstens
  // 1500 Zeichen; zu gross: erst ohne Zufallsevents, dann ohne Wetterplan).
  // v1.8.155: in x ausserdem die Strecke des Hosts (st, imMenueStrecke) und die Startreihenfolge (ord, Host zuerst). Das
  // Skript laesst x unveraendert durch (kein neues Skript noetig); alte Fassungen uebergehen die neuen Felder.
  function imPlanBauen() {
    let p;
    try { p = mpPlanBauen(); } catch (e) { p = { modus: typeof raceMode !== 'undefined' ? raceMode : 'laps', limit: typeof raceLimit !== 'undefined' ? raceLimit : 5 }; }
    let st = null;
    try { st = imMenueStrecke(); } catch (e) { st = null; }
    if (st && !st.f && !st.c) st = null;
    const x = { st: st || undefined, ord: imReihenfolge(), wetterPlan: p.wetterPlan, wind: p.wind, zev: p.zev };
    let xs = JSON.stringify(x);
    if (xs.length > 1500) { delete x.zev; xs = JSON.stringify(x); }
    if (xs.length > 1500) { delete x.wetterPlan; xs = JSON.stringify(x); }
    if (xs.length > 1500) { delete x.wind; xs = JSON.stringify(x); }
    if (st) im.stGesendet = JSON.stringify(st);
    return { modus: p.modus, limit: p.limit, wx: p.wx, wxChange: !!p.wxChange, fliegend: !!p.fliegend, pit: p.pit || 0,
             tank: p.tank || 0, autoGelb: p.autoGelb || 'aus', preset: p.preset || '', ampelVerzog: p.ampelVerzog || 0, x: xs };
  }
  function imPlanAuspacken(plan) {
    const p = Object.assign({}, plan || {});
    try { if (p.x) Object.assign(p, JSON.parse(p.x)); } catch (e) { /* ohne Wetterplan */ }
    delete p.x;
    return p;
  }
  function imIstHost() { return im.an && im.raum && im.raum.host === im.pid; }
  // v1.8.155 BESTELLT: "Wenn ich 'Rennen für alle starten' drücke, soll ein Ladesymbol angezeigt werden (sofern dann etwas
  // passiert)." Vom Druck bis zur Ampel (oder einer Fehlermeldung) drehen sich ein Symbol am Knopf der Lobby und an der
  // Kachel auf FAHREN; ein zweiter Druck tut in der Zeit nichts. Hoechstens IM_START_MAX_MS, dann von selbst aus.
  function imStartLaedt(an) {
    im.startLaeuft = !!an;
    clearTimeout(im.startUhr);
    im.startUhr = an ? setTimeout(() => imStartLaedt(false), IM_START_MAX_MS) : null;
    const b = $('im-start');
    if (b) { b.disabled = !!an; b.classList.toggle('im-laedt', !!an); b.setAttribute('aria-busy', an ? 'true' : 'false'); }
    imFahrenKachel();
  }
  async function imStartFuerAlle() {
    if (im.startLaeuft) return;   // kein Doppeldruck
    if (!imIstHost()) { imStatus(t('Nur der Host startet das Rennen.'), true); return; }
    imStartLaedt(true);
    imStatus(t('Start für alle wird vorbereitet …'));
    const nrVor = im.rennenNr;
    try {
      const j = await imPost({ a: 'start', code: im.code, pid: im.pid, tok: im.tok, plan: imPlanBauen() });
      if (!j || !j.ok) throw new Error(t((j && j.fehler) || 'abgelehnt'));
      imRaumAufnehmen(j.raum);
      // Nichts uebernommen (Start zu knapp, Uhr daneben): kein Ladesymbol stehen lassen. Sonst endet es mit der Ampel
      // (imRennenUebernehmen), auch wenn die Strecke erst noch geladen wird.
      if (im.rennenNr === nrVor || !im.rennen) imStartLaedt(false);
      imTaktPlanen(500);
    } catch (e) {
      imStartLaedt(false);
      const txt = t('Start für alle fehlgeschlagen') + ': ' + (e.message || e);
      imStatus(txt, true);
      if (typeof showHudToast === 'function') showHudToast(txt);
    }
  }
  async function imEndeFuerAlle() {
    if (!imIstHost()) { imStatus(t('Nur der Host beendet das Rennen.'), true); return; }
    try {
      const j = await imPost({ a: 'ende', code: im.code, pid: im.pid, tok: im.tok });
      if (!j || !j.ok) throw new Error(t((j && j.fehler) || 'abgelehnt'));
      if (j.raum) { im.endeNr = j.raum.endeNr; imRaumAufnehmen(j.raum); }
      if (typeof kRennenLaeuft === 'function' && kRennenLaeuft()) requestRaceStop();
      showHudToast(t('Rennen für alle beendet'));
    } catch (e) { imStatus(t('Fehler') + ': ' + (e.message || e), true); }
  }
  // Der Host aendert Modus oder Laenge: der Plan in der Lobby zieht nach (gebuendelt, 800 ms).
  function imPlanGeaendert() {
    if (!imIstHost() || (im.raum && im.raum.phase === 'rennen' && im.rennen)) return;
    clearTimeout(im.planTimer);
    im.planTimer = setTimeout(() => {
      imPost({ a: 'plan', code: im.code, pid: im.pid, tok: im.tok, plan: imPlanBauen() })
        .then((j) => { if (j && j.ok && j.raum) imRaumAufnehmen(j.raum); }).catch(() => { /* naechster Abruf */ });
    }, 800);
  }

  // ---- Takt --------------------------------------------------------------------------------------------------------
  function imImRennen() { return typeof raceState !== 'undefined' && ['countdown', 'racing', 'finishing'].indexOf(raceState) >= 0; }
  function imTaktPlanen(ms) {
    if (im.timer) clearTimeout(im.timer);
    im.timer = im.an ? setTimeout(imTakt, Math.max(0, ms)) : null;
  }
  function imTaktMs() {
    if (im.fehler) return Math.min(IM_POLL_FEHLER_MAX_MS, IM_POLL_RENNEN_MS * Math.pow(2, Math.min(4, im.fehler)));
    if (imImRennen() || (im.rennen && Date.now() < im.rennen.lokal + 2000)) return IM_POLL_RENNEN_MS;
    if (document.hidden) return IM_POLL_VERSTECKT_MS;
    return IM_POLL_LOBBY_MS;
  }
  // Der eigene Stand fuer das laufende Rennen (dieselben Zahlen wie im WLAN, mpEigenerStand).
  function imStandJetzt() {
    if (!im.rennen) return null;
    let e = null;
    try { e = mpEigenerStand(); } catch (x) { e = null; }
    imPosProbe();   // v1.8.155: die neueste Probe frisch mitschicken (nicht bis zu 333 ms alt)
    const p = im.posPuffer.splice(0, im.posPuffer.length).slice(-4);
    return { r: String(im.rennen.nr), n: e ? e.laps : 0, z: e && Number.isFinite(e.summe) ? Math.round(e.summe) : null,
             l: e && e.letzte ? Math.round(e.letzte * 1000) : null, b: e && e.beste ? Math.round(e.beste * 1000) : null,
             f: raceState === 'finished' && im.rennen.gestartet ? 1 : 0, g: imGelbFeld(),
             pt: im.rennen.pt || 'v', p };
  }
  async function imTakt() {
    im.timer = null;
    if (!im.an || im.laeuft) { imTaktPlanen(imTaktMs()); return; }
    im.laeuft = true;
    const t0 = Date.now();
    try {
      // v1.8.155: der Host zieht den Plan nach, wenn er im Menue eine andere Strecke waehlt (Lobby).
      if (imIstHost() && !(im.raum && im.raum.phase === 'rennen' && im.rennen)) {
        let stJ = '';
        try { stJ = JSON.stringify(imMenueStrecke()); } catch (x) { stJ = ''; }
        if (stJ && stJ !== im.stGesendet) { im.stGesendet = stJ; imPlanGeaendert(); }
      }
      const s = imStandJetzt();
      const d = { a: 'zug', code: im.code, pid: im.pid, tok: im.tok, s: s || undefined };
      // v1.8.155: Strecke, Auto und Fahrart gingen nur beim Beitreten mit; wer danach die Strecke wechselte, stand bei den
      // anderen weiter mit der alten ("andere Strecke", Auto unsichtbar). Jetzt bei jeder Aenderung (das Skript traegt
      // sie dann unter der Sperre nach, sonst ohne Sperre).
      let info = null, infoJ = '';
      try { info = imInfo(); infoJ = JSON.stringify(info); } catch (x) { info = null; }
      if (info && infoJ !== im.infoGesendet) d.info = info;
      const j = await imPost(d);
      if (j && j.ok) { im.fehler = 0; im.zuletztOk = Date.now(); if (d.info) im.infoGesendet = infoJ; imRaumAufnehmen(j.raum); }
      else if (j && j.weg) { imZuruecksetzen(t('Der Raum ist geschlossen oder abgelaufen.')); return; }
      else if (j && j.fehler === 'zu schnell') { /* einfach naechster Takt */ }
      else throw new Error(t((j && j.fehler) || 'abgelehnt'));
    } catch (e) {
      im.fehler++;
      imStatus(t('Keine Verbindung zum Server, versuche weiter …') + (e && e.endgueltig ? ' (' + e.message + ')' : ''), true);
    } finally {
      im.laeuft = false;
      // v1.8.155: im Rennen zaehlt der Takt ab dem Beginn des Aufrufs (vorher 1 s NACH der Antwort, mit 0,5 bis 2 s je Aufruf
      // also nur alle 1,5 bis 3 s ein neuer Stand). Weiter hoechstens ein Aufruf zur Zeit, also unter der Drossel des Skripts.
      const dauer = Date.now() - t0;
      if (im.an) imTaktPlanen(!im.fehler && imImRennen() ? Math.max(100, imTaktMs() - dauer) : imTaktMs());
    }
  }
  // Positionsproben im Rennen: alle 250 ms, bis zum naechsten Aufruf hoechstens 4 im Puffer.
  // v1.8.155: als [t, v, q, k] mit Tempo, Lenkung, Bremslicht, Licht und Lichthupe (imSampleEncode).
  function imPosProbe() {
    if (!im.an || !im.rennen || !imImRennen()) return;
    const virt = typeof vfAktiv === 'function' && vfAktiv();
    const o = virt ? imVfOrt() : imEchtOrt();
    if (!o) return;
    im.rennen.pt = virt ? 'v' : 'r';
    const tz = Math.round(imServerJetzt()), l = im.posPuffer[im.posPuffer.length - 1];
    if (l && tz <= l[0]) return;
    im.posPuffer.push(imSampleEncode(imEigeneProbe(tz, virt, o, virt ? 1 : Math.max(1, imStrecke().n))));
    if (im.posPuffer.length > 4) im.posPuffer.shift();
  }
  function imPosTakt() {
    const soll = im.an && !!im.rennen;
    if (soll && !im.posTimer) im.posTimer = setInterval(imPosProbe, IM_PROBE_MS);
    if (!soll && im.posTimer) { clearInterval(im.posTimer); im.posTimer = null; }
  }

  // ---- Raumstand verarbeiten ---------------------------------------------------------------------------------------
  function imRaumAufnehmen(raum) {
    if (!raum) return;
    const vorher = im.raum;
    im.raum = raum;
    if (im.endeNr < 0) im.endeNr = raum.endeNr || 0;
    // Hostwechsel melden.
    if (im.host && raum.host !== im.host && raum.host === im.pid) showHudToast(t('Du bist jetzt Host des Raums.'));
    im.host = raum.host;
    if (vorher && vorher.spieler) {
      const neu = (raum.spieler || []).filter((p) => !vorher.spieler.some((q) => q.pid === p.pid));
      neu.forEach((p) => { if (p.pid !== im.pid) showHudToast(t('Neu im Raum') + ': ' + p.name); });
    }
    imStartPruefen(raum);
    imEndePruefen(raum);
    imZielPruefen(raum);
    imGelbPruefen(raum);
    imGeisterAktualisieren(raum);
    imZeichnen();
  }
  function imStartPruefen(raum) {
    const st = raum.start;
    if (!st || raum.phase !== 'rennen' || !(st.nr > im.rennenNr)) return false;
    const lokal = st.at - im.offset;
    im.rennenNr = st.nr;
    if (lokal < Date.now() + 1500) {
      showHudToast(t('Das Rennen im Raum läuft schon, du steigst beim nächsten ein.'));
      return false;
    }
    im.rennen = { nr: st.nr, at: st.at, lokal, pt: (typeof fahrModusVirtuell === 'function' && fahrModusVirtuell()) ? 'v' : 'r', gestartet: false };
    im.posPuffer = [];
    const ok = (im.uebernehmen || imRennenUebernehmen)(imPlanAuspacken(raum.plan), lokal);
    if (ok === false) { im.rennen = null; return false; }
    im.rennen.gestartet = true;
    imPosTakt();
    return true;
  }
  // Wie mpRennenUebernehmen (97-sessions.js), aber auch fuer die virtuelle Fahrt: die startet hier (wie konsoleLosfahren,
  // extern 'rennen'), und die Rennseite wird dann nicht gezeigt.
  // v1.8.155 BESTELLT: "Die Strecke soll vom Host bestimmt sein und wenn ich starte, will ich auf dem startenden PC auch ins
  // Rennen starten." Bis 1.8.154 startete die virtuelle Fahrt hier immer auf currentTrackTiles (gebaute Bahn oder
  // Ersatzstrecke) statt auf der freien Strecke aus dem Menue, und ohne gebaute Bahn gar nicht ("Diese Runde braucht eine
  // Strecke", also auch nicht auf dem startenden Geraet). Jetzt laedt JEDES virtuelle Geraet die Strecke aus dem Plan
  // (st, die Strecke im Menue des Hosts, imPlanStreckeAufloesen), eine freie Strecke notfalls erst nach (vfFreiLaden),
  // auf dem Startplatz aus ord (imGitterPlatz, v1.8.155 Startaufstellung). Eine laufende virtuelle Fahrt endet vorher
  // (sonst stuende man auf der alten Strecke bzw. am alten Platz).
  function imRennenUebernehmen(plan, lokal) {
    if (typeof challengeLaeuft === 'function' && challengeLaeuft()) challengeAbbrechen();
    if (raceState === 'racing' || raceState === 'countdown' || raceState === 'finishing') requestRaceStop();
    chSetzen('race-mode', plan.modus);
    chSetzen('race-limit', plan.limit);
    if (plan.wx) chSetzen('race-wx-start', plan.wx);
    chSetzen('race-wx-change', !!plan.wxChange);
    chSetzen('race-flying', !!plan.fliegend);
    chSetzen('race-pit-required', String(plan.pit || 0));
    if (plan.tank) chSetzen('race-fuel-start', plan.tank);
    if (plan.autoGelb) chSetzen('race-auto-gelb', plan.autoGelb);
    if (plan.preset && typeof applyPreset === 'function') { try { applyPreset(plan.preset); } catch (e) { /* eigene Abstimmung */ } }
    const virt = typeof fahrModusVirtuell === 'function' && fahrModusVirtuell();
    const ampel = () => {
      startRaceCountdown(lokal, plan);
      showHudToast(t('Rennen für alle: Ampel kommt gleich'));
      log('Internet Multiplayer: gemeinsamer Start in ' + Math.round((lokal - Date.now()) / 100) / 10 + ' s.', 'info');
      imStartLaedt(false);
      return true;
    };
    if (!virt || typeof virtuellStarten !== 'function') {
      // Echt: die eigene Bahn. Faehrt der Host eine andere, ein klarer Hinweis (gewertet wird getrennt, "andere Strecke").
      const st = imPlanSt(plan), sk = imStSk(st), meins = imStrecke().sk;
      if (sk && meins && sk !== meins) showHudToast(t('Der Host fährt eine andere Strecke. Du fährst auf deiner Bahn, gewertet wird getrennt.'));
      showTab('race');
      return ampel();
    }
    const ziel = imPlanStreckeAufloesen(imPlanSt(plan));
    const fehlschlag = (text) => {
      if (text) { showHudToast(text); imStatus(text, true); }
      imStartLaedt(false);
      return false;
    };
    if (ziel.fehler) return fehlschlag(ziel.fehler);
    const nr = im.rennen ? im.rennen.nr : null;
    const platz = imGitterPlatz(plan.ord);
    const los = () => {
      if (nr !== null && (!im.rennen || im.rennen.nr !== nr)) return fehlschlag('');   // inzwischen anders
      if (lokal < Date.now() + 300) return fehlschlag(t('Das Rennen im Raum läuft schon, du steigst beim nächsten ein.'));
      if (typeof vfAktiv === 'function' && vfAktiv() && typeof virtuellBeenden === 'function') virtuellBeenden();
      const opts = { extern: 'rennen', gegen: !!ziel.gegen, mp: platz };
      if (ziel.frei) opts.frei = ziel.frei; else opts.tiles = ziel.tiles;
      if (!virtuellStarten(opts)) return fehlschlag(t('Die virtuelle Fahrt startet nicht.'));
      return ampel();
    };
    if (ziel.frei && typeof vfFreiCache !== 'undefined' && !vfFreiCache[ziel.frei]) {
      vfFreiLaden(ziel.frei).then(() => {
        if (!los() && im.rennen && im.rennen.nr === nr) im.rennen = null;
      }, () => {
        fehlschlag(t('Strecke konnte nicht geladen werden'));
        if (im.rennen && im.rennen.nr === nr) im.rennen = null;
      });
      return true;   // die Ampel kommt, sobald die Strecke da ist
    }
    return los();
  }
  // v1.8.155: zurueck in die virtuelle Fahrt waehrend eines gemeinsamen Rennens (konsoleInsCockpit): auf der Strecke des
  // Plans statt auf der eigenen gebauten Bahn. false = nicht zustaendig.
  function imVirtuellWieder() {
    if (!im.an || !im.rennen || !im.raum || !imImRennen() || typeof virtuellStarten !== 'function') return false;
    const plan = imPlanAuspacken(im.raum.plan), ziel = imPlanStreckeAufloesen(imPlanSt(im.raum.plan));
    if (ziel.fehler || (ziel.frei && typeof vfFreiCache !== 'undefined' && !vfFreiCache[ziel.frei])) return false;
    const opts = { extern: 'rennen', gegen: !!ziel.gegen, mp: imGitterPlatz(plan.ord) };
    if (ziel.frei) opts.frei = ziel.frei; else opts.tiles = ziel.tiles;
    return !!virtuellStarten(opts);
  }
  // Feinabgleich im Vorlauf: jede Antwort schaerft den Uhrversatz; die Ampel rueckt nach, solange keine Lampe brennt.
  function imFeinabgleich() {
    const r = im.rennen;
    if (!r || typeof raceState === 'undefined' || raceState !== 'countdown') return;
    const neu = r.at - im.offset, delta = neu - r.lokal;
    if (Math.abs(delta) >= 25 && typeof ampelVerschieben === 'function' && ampelVerschieben(delta)) {
      log('Internet Multiplayer: Ampel um ' + Math.round(delta) + ' ms nachgestellt (Uhrabgleich).', 'info');
      r.lokal = neu;
    }
  }
  function imEndePruefen(raum) {
    imFeinabgleich();
    const n = raum.endeNr || 0;
    if (n <= im.endeNr) return;
    im.endeNr = n;
    if (raum.host === im.pid) return;
    if (typeof kRennenLaeuft === 'function' && kRennenLaeuft()) { requestRaceStop(); showHudToast(t('Rennen für alle beendet')); }
  }
  // Rennende fuer alle (wie mpZielPruefen): im Rundenrennen hat ein anderer das Ziel -> hier letzte Runde.
  function imZielPruefen(raum) {
    if (!im.rennen || typeof raceState === 'undefined' || raceState !== 'racing' || raceMode !== 'laps') return;
    const fertig = (raum.spieler || []).find((p) => p.pid !== im.pid && imAktiv(p) && (imStandVon(p, im.rennen.nr) || {}).n >= raceLimit);
    if (!fertig) return;
    raceState = 'finishing';
    if ($('race-status')) $('race-status').textContent = t('Ein Mitspieler ist im Ziel, laufende Runde zählt noch');
    showHudToast(t('Letzte Runde') + ' · ' + (fertig.name || ''));
  }
  // Fremdes Gelb: auf der echten Bahn ueber denselben Weg wie im WLAN (autoGelb.fremd -> autoGelbTick setzt Gelb und
  // spaeter die Anfahrt-Ampel). In der virtuellen Fahrt nur anzeigen.
  function imGelbPruefen(raum) {
    if (!im.rennen) return;
    const g = imGelbAusRaum(raum, im.pid, im.rennen.nr);
    const virt = typeof vfAktiv === 'function' && vfAktiv();
    if (!virt && typeof autoGelb !== 'undefined' && autoGelb) {
      autoGelb.fremd = g ? g.feld : '';
      autoGelb.fremdName = g ? (g.feld.split('|')[3] || g.name) + (g.name && g.feld.split('|')[3] !== g.name ? ' (' + g.name + ')' : '') : '';
    }
    const schl = g ? g.feld + '|' + g.name : '';
    if (schl && schl !== im.gelbToast && virt) showHudToast(t('GELBE FLAGGE') + ': ' + (g.feld.split('|')[3] || g.name));
    im.gelbToast = schl;
  }
  // Geister: andere Spieler auf GENAU derselben Strecke (Code), mit Proben aus dem laufenden Rennen.
  function imGeisterAktualisieren(raum) {
    const meins = imStrecke();
    const da = {};
    const jetzt = imServerJetzt();
    for (const p of (raum.spieler || [])) {
      if (!im.rennen || p.pid === im.pid) continue;
      const s = imStandVon(p, im.rennen.nr), info = p.info || {};
      if (!s || !s.p || !s.p.length || !meins.c || info.c !== meins.c) continue;
      const g = im.geister[p.pid] || (im.geister[p.pid] = imGeistNeu(p.pid));
      da[p.pid] = true;
      g.echt = s.pt === 'r';
      g.name = imSchildName(p.name);   // v1.8.136: fuer das Namensschild aufgeraeumt
      imGeistInfoSetzen(g, info);
      const periode = g.echt ? Math.max(1, meins.n) : 1;
      // v1.8.155: ueber den gemeinsamen Einstieg (alte Proben [t, v, q] und neue [t, v, q, k] gleich).
      imGeistFuettern(g, s.p.map(imSampleDecode), periode, jetzt);
    }
    Object.keys(im.geister).forEach((pid) => { if (!da[pid]) delete im.geister[pid]; });
  }

  // Modell, Lack und Lackierung eines Geists aus der Info des Spielers (m 'v'/'r', a Auto, l Lack, lv Lackierung).
  // Echte Fahrer und unbekannte Modelle: v5r ohne Lack. v1.8.130: auch fuer die WLAN-Geister (97d-wlan-geister.js).
  function imGeistInfoSetzen(g, info) {
    info = info || {};
    g.auto = info.m === 'v' && typeof VF_MODELL_PFADE !== 'undefined' && VF_MODELL_PFADE[info.a] ? info.a : 'v5r';
    g.lack = info.m === 'v' ? (info.l || '') : '';
    g.livree = info.m === 'v' && typeof VF_LIVREES !== 'undefined' && (VF_LIVREES[g.auto] || []).some(([x]) => x === info.lv) ? info.lv : '';
  }

  // ---- Geister zeichnen (aus vfModellMalen, 60d-virtuell.js) --------------------------------------------------------
  const imModelle = {};
  function imModell(gl, auto) {
    const pfad = VF_MODELL_PFADE[auto] || VF_MODELL_PFADE.v5r;
    let e = imModelle[auto];
    if (e && e.gl !== gl) { delete imModelle[auto]; e = null; }
    if (!e) {
      e = imModelle[auto] = { gl, M: null };
      vfModellDaten(pfad).then((d) => { if (VF.gl === gl && imModelle[auto] === e) e.M = vfModellBauen(gl, d, pfad); })
        .catch(() => { e.fehl = true; });
    }
    return e.M;
  }
  const imMalUhr = { zuletzt: 0 };
  function imGeisterMalen(gl, pv, blick, auge) {
    if (!im.an || !im.rennen || !VF.tprog || !VF.pts) return;
    imGeisterZeichnen(gl, pv, blick, auge, im.geister, imServerJetzt(), imMalUhr);
  }
  // v1.8.130: der gemeinsame Teil fuer beide Quellen (Internet: im.geister mit Server-Uhr; WLAN: mg.geister mit Host-Uhr,
  // 97d-wlan-geister.js). uhr merkt je Quelle das letzte Bild (Bildschritt fuer Verzug und Glaetten).
  // v1.8.136 BESTELLT: "When driving virtually, the other players appear as see-through cars that you can't collide with.
  // They are not NPCs and don't count in your results. --> they should appear as solid cars with a transparent nametag above
  // them." Die Mitspieler sind jetzt UNDURCHSICHTIG wie ein NPC (ein Durchgang, Tiefe schreiben, Licht, Bodenschatten bzw.
  // Schattenkarte ueber imGeisterSchatten), weiter ohne Kollision, nicht in VF.npcs, keine Physik, keine Wertung. Darueber
  // ein Namensschild (imSchildMalen). vfGeistA bleibt fuer den eigenen Bestzeit-Geist (vfGeistMalen) unveraendert.
  // Ein Bildschritt aller Geister einer Quelle: Anzeige nachfuehren, Lage (g.o), Modell (g.M), Raddrehung. Wird aus der
  // Schattenkarte UND aus dem Zeichnen gerufen; der zweite Aufruf im selben Bild hat dt fast 0 (gleiche Lage).
  function imGeisterLagen(gl, geister, tS, uhr) {
    const pids = Object.keys(geister || {});
    if (!pids.length) return pids;
    const jetzt = performance.now(), dt = uhr.zuletzt ? (jetzt - uhr.zuletzt) / 1000 : 0;
    uhr.zuletzt = jetzt;
    for (const pid of pids) {
      const g = geister[pid];
      const anz = imGeistSchritt(g, tS, dt);
      const o = imGeistLage(g, anz);
      g.o = o;
      g.M = o ? imModell(gl, g.auto) : null;
      if (!o) continue;
      g.raddreh = ((g.raddreh || 0) + Math.abs(o.s - (g.sAlt === undefined ? o.s : g.sAlt)) / (0.335 * VF_EINHEITEN_JE_M)) % (Math.PI * 2);
      g.sAlt = o.s;
    }
    return pids;
  }
  function imGeisterZeichnen(gl, pv, blick, auge, geister, tS, uhr) {
    const pids = imGeisterLagen(gl, geister, tS, uhr);
    if (!pids.length) return;
    for (const pid of pids) {
      const g = geister[pid], o = g.o, M = g.M;
      if (!o || !M) continue;
      M.livreeFest = g.livree;
      try {
        // Wie ein NPC (Neigung wie die NPCs). v1.8.155: Lenkung, Licht (mit Lichthupe) und Bremslicht aus den Proben des
        // Mitspielers (imSampleDecode); alte Fassungen ohne diese Angaben wie bisher: Licht an, keine Bremse, geradeaus.
        vfModellZeichnen(gl, pv, blick, M, VF.tprog, o.x, o.y, o.h, null, g.mehr ? (g.lenk || 0) : 0, g.raddreh, VF.radModell,
          imGeistLicht(g), !!(g.mehr && g.br), VF_NPC_NEIGUNG, 0, auge, g.lack || undefined);
      } finally { delete M.livreeFest; }
    }
    // Schilder nach allen Autos (durchscheinend, schreiben keine Tiefe).
    for (const pid of pids) imSchildMalen(gl, pv, auge, geister[pid]);
  }
  // Schattenkarte (aus vfSchattenPass, 60d-virtuell.js): die Mitspieler werfen Schatten wie die NPCs.
  function imGeisterSchattenQuelle(gl, SP, geister, tS, uhr) {
    const pids = imGeisterLagen(gl, geister, tS, uhr);
    for (const pid of pids) {
      const g = geister[pid];
      if (!g.o || !g.M) continue;
      vfModellSchatten(gl, SP, g.M, g.o.x, g.o.y, g.o.h, null, g.mehr ? (g.lenk || 0) : 0, g.raddreh, VF.radModell, VF_NPC_NEIGUNG, 0, VF.schM);
    }
  }
  function imGeisterSchatten(gl, SP) {
    if (!im.an || !im.rennen || !VF.tprog || !VF.pts) return;
    imGeisterSchattenQuelle(gl, SP, im.geister, imServerJetzt(), imMalUhr);
  }

  // ---- Namensschild ueber jedem Mitspieler (v1.8.136) ---------------------------------------------------------------
  // Weisser Name auf dunkler, abgerundeter, durchscheinender Platte, immer zur Kamera gedreht (Rechteck im Bildraum um den
  // projizierten Punkt ueber dem Dach), Groesse mit der Entfernung, aber auf IM_SCHILD.minPx..maxPx (CSS-Pixel) begrenzt;
  // weit weg ausgeblendet (ab fernL Wagenlaengen weich, ab ausL weg), hinter der Kamera nie. Tiefe des Ankerpunkts, also
  // von Gebaeuden davor verdeckt. Leicht fuers Handy: je Name EINE kleine Canvas-Textur, gemerkt (imSchilder), nur bei
  // einem neuen Namen neu gerastert; je Bild keine Canvas-Arbeit und keine neuen Objekte (feste Puffer imSchildOrt).
  // Nicht in den Rueckspiegeln (vfSpiegelMalen zeichnet die Mitspieler gar nicht).
  const IM_SCHILD = { minPx: 13, maxPx: 28, weltH: 0.7, ueberDach: 0.45, fernL: 28, ausL: 40, alpha: 0.92, platteH: 48, schrift: 26, max: 12 };
  // Name fuer das Schild und die Anzeige: ohne Steuer- und Richtungszeichen, hoechstens 16 Zeichen (Codepunkte).
  function imSchildName(n) {
    const s = String(n === undefined || n === null ? '' : n).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .replace(/[\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
    return Array.from(s).slice(0, 16).join('').trim();
  }
  // Wo das Schild steht (rein, fuer den Selbsttest): pv = Projektion mal Blick, (ax, ay, az) Ankerpunkt ueber dem Dach,
  // weltH Hoehe des Schilds in Welteinheiten, W/H Bildausschnitt in Pixeln, dpr Pixel je CSS-Pixel, entf Abstand Auge-Anker.
  // Fuellt out = { an, x, y, z, h (NDC, halbe Hoehe), alf } und gibt es zurueck.
  const imSchildOrt = { an: false, x: 0, y: 0, z: 0, h: 0, alf: 0 };
  function imSchildLage(pv, ax, ay, az, weltH, W, H, dpr, entf, out) {
    out = out || imSchildOrt;
    out.an = false;
    const L = VF_AUTO.L;
    if (!(entf < IM_SCHILD.ausL * L) || !(W > 0) || !(H > 0)) return out;
    const cw = pv[3] * ax + pv[7] * ay + pv[11] * az + pv[15];
    if (!(cw > 0.05)) return out;   // hinter der Kamera (oder darin)
    const cx = pv[0] * ax + pv[4] * ay + pv[8] * az + pv[12];
    const cy = pv[1] * ax + pv[5] * ay + pv[9] * az + pv[13];
    const cz = pv[2] * ax + pv[6] * ay + pv[10] * az + pv[14];
    const ay2 = ay + weltH;
    const cw2 = pv[3] * ax + pv[7] * ay2 + pv[11] * az + pv[15];
    const cy2 = pv[1] * ax + pv[5] * ay2 + pv[9] * az + pv[13];
    const x = cx / cw, y = cy / cw, z = cz / cw;
    if (z > 1 || z < -1 || Math.abs(x) > 1.3 || Math.abs(y) > 1.3) return out;
    let px = cw2 > 0.05 ? Math.abs(cy2 / cw2 - y) * H / 2 : IM_SCHILD.maxPx * dpr;
    px = Math.max(IM_SCHILD.minPx * dpr, Math.min(IM_SCHILD.maxPx * dpr, px));
    out.an = true; out.x = x; out.y = y; out.z = z;
    out.h = px / H;                          // halbe Hoehe in NDC (Hoehe px = 2 * h * H / 2)
    const fern = IM_SCHILD.fernL * L, aus = IM_SCHILD.ausL * L;
    out.alf = IM_SCHILD.alpha * Math.max(0, Math.min(1, (aus - entf) / (aus - fern)));
    if (out.alf <= 0.01) out.an = false;
    return out;
  }
  // Textur je Name (gemerkt; hoechstens IM_SCHILD.max, die am laengsten unbenutzte faellt raus). Gibt den Eintrag
  // { name, gl, tex, asp } zurueck oder null (kein Name). g.schild zeigt auf den zuletzt benutzten Eintrag.
  const imSchilder = new Map();
  let imSchildCanvas = null, imSchildUhr = 0;
  function imSchildTextur(gl, g) {
    const name = g.name || '';
    if (!name) return null;
    let e = g.schild;
    if (!e || e.name !== name || e.gl !== gl || !imSchilder.has(name) || imSchilder.get(name) !== e) {
      e = imSchilder.get(name);
      if (e && e.gl !== gl) { imSchilder.delete(name); e = null; }
      if (!e) {
        e = imSchildRastern(gl, name);
        imSchilder.set(name, e);
        while (imSchilder.size > IM_SCHILD.max) {
          let altK = null, altT = Infinity;
          imSchilder.forEach((v, k) => { if (v !== e && v.t < altT) { altT = v.t; altK = k; } });
          if (altK === null) break;
          const weg = imSchilder.get(altK);
          imSchilder.delete(altK);
          try { if (weg.gl && weg.tex) weg.gl.deleteTexture(weg.tex); } catch (x) { /* Kontext weg */ }
        }
      }
      g.schild = e;
    }
    e.t = ++imSchildUhr;
    return e;
  }
  function imSchildRastern(gl, name) {
    const c = imSchildCanvas || (imSchildCanvas = document.createElement('canvas'));
    const H = IM_SCHILD.platteH, fs = IM_SCHILD.schrift;
    const font = '600 ' + fs + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    let ctx = c.getContext('2d');
    ctx.font = font;
    const tw = Math.ceil(ctx.measureText(name).width);
    const W = Math.min(512, Math.max(H, tw + Math.round(H * 0.7)));
    c.width = W; c.height = H;               // setzt den Zustand zurueck
    ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const r = H * 0.3, i = 2;
    ctx.beginPath();
    ctx.moveTo(i + r, i); ctx.lineTo(W - i - r, i); ctx.quadraticCurveTo(W - i, i, W - i, i + r);
    ctx.lineTo(W - i, H - i - r); ctx.quadraticCurveTo(W - i, H - i, W - i - r, H - i);
    ctx.lineTo(i + r, H - i); ctx.quadraticCurveTo(i, H - i, i, H - i - r);
    ctx.lineTo(i, i + r); ctx.quadraticCurveTo(i, i, i + r, i); ctx.closePath();
    ctx.fillStyle = 'rgba(12, 14, 20, 0.62)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, W / 2, H / 2 + 1, W - H * 0.5);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { name, gl, tex, asp: W / H, t: 0 };
  }
  // Kleines eigenes Programm: ein Rechteck im Bildraum (Mitte, halbe Breite/Hoehe in NDC) auf fester Tiefe.
  let imSchildP = null;
  function imSchildProgramm(gl) {
    if (imSchildP && imSchildP.gl === gl && !imSchildP.kaputt) return imSchildP;
    const p = gl.createProgram();
    gl.attachShader(p, vfShader(gl, gl.VERTEX_SHADER,
      'attribute vec2 a; uniform vec4 r; uniform float z; varying vec2 uv;'
      + 'void main(){ uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(r.xy + a * r.zw, z, 1.0); }'));
    gl.attachShader(p, vfShader(gl, gl.FRAGMENT_SHADER,
      'precision mediump float; varying vec2 uv; uniform sampler2D tx; uniform float alf;'
      + 'void main(){ vec4 c = texture2D(tx, uv); gl_FragColor = vec4(c.rgb, c.a * alf); }'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    imSchildP = { gl, p, b, a: gl.getAttribLocation(p, 'a'), r: gl.getUniformLocation(p, 'r'), z: gl.getUniformLocation(p, 'z'),
      tx: gl.getUniformLocation(p, 'tx'), alf: gl.getUniformLocation(p, 'alf') };
    return imSchildP;
  }
  function imSchildMalen(gl, pv, auge, g) {
    if (!g || !g.o || !g.name || !auge || (imSchildP && imSchildP.gl === gl && imSchildP.kaputt)) return;
    const o = g.o, s = VF_EINHEITEN_JE_M;
    const dach = g.M && g.M.d && g.M.d.hoehe > 0 ? g.M.d.hoehe * s : VF_AUTO.H;
    const boden = VF.hoehe ? vfHz(o.x, o.y, o.h).z : 0;
    const ay = boden + dach + IM_SCHILD.ueberDach * VF_AUTO.H;
    const entf = Math.hypot(auge[0] - o.x, auge[1] - ay, auge[2] - o.y);
    const W = VF.malW || gl.drawingBufferWidth, H = VF.malH || gl.drawingBufferHeight;
    const dpr = VF.cv && VF.cv.clientWidth ? VF.cv.width / VF.cv.clientWidth : 1;
    const L = imSchildLage(pv, o.x, ay, o.y, IM_SCHILD.weltH * VF_AUTO.H, W, H, dpr, entf, imSchildOrt);
    if (!L.an) return;
    let P, e;
    try { P = imSchildProgramm(gl); e = imSchildTextur(gl, g); }
    catch (x) { imSchildP = { gl, kaputt: true }; return; }   // ohne Schilder weiterfahren (je Kontext)
    if (!e) return;
    const hy = L.h, hx = hy * e.asp * H / W;
    gl.useProgram(P.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.b);
    gl.enableVertexAttribArray(P.a);
    gl.vertexAttribPointer(P.a, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    gl.uniform1i(P.tx, 0);
    gl.uniform4f(P.r, L.x, L.y + hy, hx, hy);   // Unterkante am Ankerpunkt
    gl.uniform1f(P.z, L.z);
    gl.uniform1f(P.alf, L.alf);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    try { gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    finally { gl.depthMask(true); gl.disable(gl.BLEND); gl.disableVertexAttribArray(P.a); }
  }

  // ---- Rennen-Taste im Raum ---------------------------------------------------------------------------------------
  // Aus toggleRace (70-race.js): im Raum mit anderen fragen. Der Host startet fuer alle oder nur fuer sich, die anderen
  // nur fuer sich (das gemeinsame Rennen startet der Host).
  function imRennenFrage() {
    if (!im.an || im.frageUmgehen || !im.raum) return false;
    const andere = (im.raum.spieler || []).filter((p) => p.pid !== im.pid && imAktiv(p));
    if (!andere.length) return false;
    const nurIch = [t('Nur ich'), () => { im.frageUmgehen = true; try { toggleRace(); } finally { im.frageUmgehen = false; } }];
    if (imIstHost()) {
      konsoleFrage(t('Internet Multiplayer'), t('Für alle im Raum starten (gemeinsame Ampel) oder nur für dich?'),
        [[t('Für alle'), () => imStartFuerAlle()], nurIch, [t('Abbrechen'), null]], true);
    } else {
      konsoleFrage(t('Internet Multiplayer'), t('Das gemeinsame Rennen startet der Host des Raums.'), [nurIch, [t('Abbrechen'), null]], true);
    }
    return true;
  }

  // ---- Anzeige: Lobby (Unterseite) und Rangliste im Rennen ---------------------------------------------------------
  const IM_SYMBOL = { v: '🖥', r: '🏎' };
  function imPlanText(plan) {
    if (!plan) return '';
    const sel = $('race-mode');
    const opt = sel ? [...sel.options].find((o) => o.value === plan.modus) : null;
    const st = imPlanSt(plan);   // v1.8.155: dazu die Strecke des Hosts
    return (opt ? opt.textContent.trim() : plan.modus) + ' · ' + plan.limit + (st ? ' · ' + imStName(st) : '');
  }
  // v1.8.155: Spalte Strecke der Lobby. Mit Strecke im Plan laden virtuelle Fahrer beim Start genau diese (also kein
  // "andere Strecke" nur weil im eigenen Menue noch eine andere steht); echte Fahrer werden mit ihr verglichen.
  // Ohne Strecke im Plan (Host mit alter Fassung) wie bisher mit der eigenen Strecke.
  function imLobbyStrecke(p, raum, meins) {
    const info = p.info || {}, st = imPlanSt(raum.plan);
    if (st) {
      if (p.pid === raum.host) return imStName(st);
      if (info.m === 'v') return t('Strecke des Hosts');
      const sk = imStSk(st);
      return !info.sk ? '–' : (sk && info.sk === sk ? t('gleiche Strecke') : t('andere Strecke'));
    }
    return !info.sk ? '–' : (meins.sk && info.sk === meins.sk ? t('gleiche Strecke') : t('andere Strecke'));
  }
  // v1.8.155 BESTELLT: "Rennen für alle starten-Kachel soll auch dann im FAHREN Menü stehen." Im Raum (als Host) wird die
  // Startkachel auf FAHREN zu "Rennen für alle starten" (echt und virtuell), mit Raumcode und Zahl der Fahrer darunter und
  // dem Ladesymbol nach dem Druck. Gaeste behalten die normale Kachel (das gemeinsame Rennen startet der Host).
  function imFahrenKachelAn() {
    return im.an && !!im.raum && imIstHost() && !(typeof kRennenLaeuft === 'function' && kRennenLaeuft());
  }
  function imFahrenKachel() {
    const el = $('fa-start'), ti = $('fa-start-titel'), un = $('fa-start-unter');
    if (!el || !ti || !un) return;
    const an = imFahrenKachelAn(), war = el.classList.contains('im-start-kachel');
    el.classList.toggle('im-start-kachel', an);
    el.classList.toggle('im-laedt', an && im.startLaeuft);
    el.setAttribute('aria-busy', an && im.startLaeuft ? 'true' : 'false');
    if (an) {
      ti.textContent = t('Rennen für alle starten');
      const n = ((im.raum && im.raum.spieler) || []).filter((p) => imAktiv(p)).length;
      un.textContent = (im.startLaeuft ? t('Start für alle wird vorbereitet …') : t('Internet Multiplayer') + ' · ' + im.code)
        + ' · ' + n + ' ' + t('Fahrer');
    } else if (war && typeof konsoleFahrenZeichnen === 'function') konsoleFahrenZeichnen();   // normale Beschriftung zurueck
  }
  // Aus dem Klick auf die Startkachel (51-konsole.js): true = hier erledigt.
  function imFahrenStart() {
    if (!imFahrenKachelAn()) return false;
    imStartFuerAlle();
    return true;
  }
  function imZeichnen() {
    const aussen = $('im-aussen'), innen = $('im-innen');
    if (aussen) aussen.hidden = im.an;
    if (innen) innen.hidden = !im.an;
    const raum = im.raum;
    if (im.an && raum) {
      if ($('im-code')) $('im-code').textContent = im.code;
      if ($('im-plan')) $('im-plan').textContent = t('Rennen') + ': ' + imPlanText(raum.plan) + (raum.phase === 'rennen' ? ' · ' + t('läuft') : '');
      const meins = imStrecke();
      const rows = (raum.spieler || []).map((p) => {
        const info = p.info || {};
        const strecke = imLobbyStrecke(p, raum, meins);
        const auto = info.m === 'v' && typeof vfAutoName === 'function' && info.a ? vfAutoName(info.a) : (info.a || '–');
        return '<tr class="' + (imAktiv(p) ? '' : 'im-blass') + (p.pid === im.pid ? ' im-ich' : '') + '"><td>' + (p.pid === raum.host ? '★' : '') + '</td>'
          + '<td>' + imEsc(p.name) + '</td><td title="' + imEsc(info.m === 'v' ? t('virtuell') : t('echt')) + '">' + IM_SYMBOL[info.m === 'v' ? 'v' : 'r'] + '</td>'
          + '<td>' + imEsc(auto) + '</td><td>' + imEsc(strecke) + '</td></tr>';
      });
      if ($('im-lobby')) $('im-lobby').innerHTML = rows.join('') || '<tr><td colspan="5" class="muted">–</td></tr>';
      const host = imIstHost();
      if ($('im-start')) $('im-start').hidden = !host;
      if ($('im-ende')) $('im-ende').hidden = !host;
      if (im.zuletztOk && !im.fehler && !im.startLaeuft) imStatus(t('Verbunden') + ' · ' + (raum.spieler || []).length + ' ' + t('Fahrer') + (host ? ' · ' + t('du bist Host') : ''));
    }
    imStandZeichnen();
    imFahrenKachel();
  }
  function imZeit(ms) { return Number.isFinite(ms) && ms > 0 ? (ms / 1000).toFixed(3) : '–'; }
  function imStandZeichnen() {
    const el = $('im-stand');
    if (!el) return;
    const zeigen = im.an && !!im.rennen && !!im.raum && (imImRennen() || raceState === 'finished');
    el.hidden = !zeigen;
    if (!zeigen) return;
    const plan = im.raum.plan || {};
    const z = imStandZeilen(im.raum.spieler, imStrecke().sk, plan.modus, im.rennen.nr, im.pid);
    el.innerHTML = '<div class="im-stand-kopf">' + imEsc(t('Raumcode')) + ' ' + imEsc(im.code) + '</div><table>'
      + z.map((r) => '<tr class="' + (r.ich ? 'im-ich' : '') + (r.aktiv ? '' : ' im-blass') + '"><td>' + (r.rang || '') + '</td><td>' + IM_SYMBOL[r.m] + '</td>'
        + '<td class="im-n">' + imEsc(r.name) + (r.anders ? ' <i>' + imEsc(t('andere Strecke')) + '</i>' : '') + '</td><td>' + r.n + '</td><td>' + imEsc(r.abstand) + '</td>'
        + '<td>' + imZeit(r.l) + '</td><td>' + imZeit(r.b) + '</td><td>' + (r.f ? '🏁' : (r.g ? '<b class="im-gelb">⚑</b>' : '')) + '</td></tr>').join('')
      + '</table>';
  }

  // ---- Seite und Knoepfe ----------------------------------------------------------------------------------------
  (function imEinrichten() {
    const stil = document.createElement('style');
    stil.textContent = `
    #im-stand { position: fixed; z-index: 450; top: max(52px, env(safe-area-inset-top)); right: 8px; max-width: min(430px, 70vw);
      background: rgba(11, 12, 16, .72); color: #fff; font: 11px/1.35 system-ui, sans-serif; padding: 4px 6px; border-radius: 6px;
      pointer-events: none; }
    #im-stand table { border-collapse: collapse; width: 100%; }
    #im-stand td { padding: 0 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    #im-stand td.im-n { max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
    #im-stand td.im-n i { color: #ffb02e; font-style: normal; font-size: 9px; }
    #im-stand .im-stand-kopf { font-size: 10px; opacity: .75; letter-spacing: .08em; }
    #im-stand .im-ich td { color: #3ddc84; font-weight: 700; }
    #im-stand .im-gelb { color: #ffd400; }
    .im-blass { opacity: .5; }
    #sub-mp-inet .im-code-zeile { font-size: 15px; margin: 6px 0; }
    #sub-mp-inet #im-code { font: 700 26px/1.2 monospace; letter-spacing: .18em; margin: 0 8px; }
    #sub-mp-inet #im-code-feld { text-transform: uppercase; letter-spacing: .15em; font-family: monospace; width: 8em; }
    #sub-mp-inet .im-ich td { font-weight: 700; }
    /* v1.8.155: Ladesymbol nach "Rennen fuer alle starten" (Knopf der Lobby und Startkachel auf FAHREN). */
    #im-start.im-laedt::before, #fa-start.im-laedt #fa-start-titel::before { content: ''; display: inline-block; width: .9em; height: .9em;
      margin-right: .45em; vertical-align: -.1em; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
      animation: im-dreh .8s linear infinite; }
    #im-start.im-laedt { cursor: progress; opacity: .85; }
    #fa-start.im-laedt { cursor: progress; }
    @keyframes im-dreh { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { #im-start.im-laedt::before, #fa-start.im-laedt #fa-start-titel::before { animation-duration: 2.4s; } }`;
    document.head.appendChild(stil);
    const stand = document.createElement('div');
    stand.id = 'im-stand'; stand.hidden = true;
    stand.setAttribute('data-i18n-skip', '');
    document.body.appendChild(stand);
    const kn = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', fn); };
    kn('im-neu', () => imErstellen());
    kn('im-bei', () => imBeitreten());
    kn('im-weg', () => imVerlassen());
    kn('im-start', () => imStartFuerAlle());
    kn('im-ende', () => imEndeFuerAlle());
    kn('im-code-kopieren', () => { try { navigator.clipboard.writeText(im.code); showHudToast(t('Kopiert')); } catch (e) { /* egal */ } });
    kn('im-erkl-knopf', (e) => { e.stopPropagation(); if (typeof optInfoOeffnen === 'function') optInfoOeffnen(t('Internet Multiplayer'), $('im-erkl').innerHTML); });
    const feld = $('im-code-feld');
    if (feld) feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') imBeitreten(); });
    ['race-mode', 'race-limit'].forEach((id) => { const el = $(id); if (el) el.addEventListener('change', imPlanGeaendert); });
    // Neu geladen oder kurz weg: mit der gemerkten Kennung weiter (hoechstens 15 min alt, nur mit Zustimmung).
    setTimeout(() => {
      try { if (navigator.webdriver) return; } catch (e) { /* egal */ }
      const alt = imGemerkt();
      if (!alt || !alt.code || !imZugestimmt() || Date.now() - (alt.at || 0) > 15 * 60000) return;
      im.an = true; im.code = alt.code; im.pid = alt.pid; im.tok = alt.tok; im.name = imNameLesen(); im.endeNr = -1;
      imStatus(t('Wieder im Raum.'));
      imTaktPlanen(500);
    }, 4000);
    imZeichnen();
  })();
