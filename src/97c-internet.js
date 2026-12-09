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
  // denselben Weg wie im WLAN (autoGelb.fremd, 74b-autogelb.js). Virtuell: Geisterautos ohne Kollision (imGeisterMalen,
  // aus vfModellMalen in 60d gerufen), nicht in VF.npcs, also kein NPC, keine Physik, keine Wertung.
  const IM_RAUM_STORE = 'omegasim-im-raum';
  const IM_JA_STORE = 'omegasim-im-zustimmung';
  const IM_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const IM_CODE_LAENGE = 5;
  const IM_POLL_LOBBY_MS = 3000, IM_POLL_RENNEN_MS = 1000, IM_POLL_VERSTECKT_MS = 5000, IM_POLL_FEHLER_MAX_MS = 10000;
  const IM_AKTIV_S = 20;             // so lange ohne Lebenszeichen: blass, zaehlt nicht fuer Ziel und Gelb
  const IM_PROBE_MS = 333;           // Positionsprobe im Rennen (bis zu 3 gehen je Aufruf mit)
  const IM_GEIST_ALPHA = 0.5;
  const IM_GEIST_GLAETTEN_S = 0.12;  // Nachfuehren der Anzeige (Bildtakt)
  const im = { an: false, code: '', pid: '', tok: '', name: '', raum: null, timer: null, laeuft: false, fehler: 0,
               proben: [], offset: 0, rennenNr: 0, rennen: null, endeNr: -1, host: '', posPuffer: [], posTimer: null,
               geister: {}, frageUmgehen: false, zuletztOk: 0, planTimer: null, gelbToast: '', status: '',
               uebernehmen: null };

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

  // ---- Geist: Proben, Zwischenwerte, Anzeige -----------------------------------------------------------------------
  // Eine Probe ist [t (Server-Uhr), v, q]: v ist der Ort auf der Runde (virtuell: Anteil 0..1, echt: Teil + Anteil im Teil,
  // Periode = Teilezahl), q die Querlage (virtuell, Einheiten). v wird beim Eintreffen entwickelt (stetig ueber den
  // Rundenwechsel), damit das Zwischenrechnen nie ueber die Ziellinie zurueckspringt.
  function imGeistNeu(pid) { return { pid, proben: [], periode: 1, verzug: 1500, verzugZiel: 1500, lags: [], anz: null, auto: 'v5r', lack: '', livree: '', echt: false, kollision: false, npc: false }; }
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
  // Verzug aus den gemessenen Verspaetungen: so viel, dass meist schon die naechste Probe da ist (600 ms bis 4,5 s).
  function imGeistLag(g, lag) {
    if (!Number.isFinite(lag)) return;
    g.lags.push(Math.max(0, lag));
    if (g.lags.length > 8) g.lags.shift();
    g.verzugZiel = Math.max(600, Math.min(4500, Math.max.apply(null, g.lags) + 250));
  }
  // Ein Bildschritt der Anzeige: Verzug langsam nachziehen (hoechstens 0,25 s je s), Anzeige weich hinterher.
  function imGeistSchritt(g, tServer, dt) {
    const d = Math.max(0, Math.min(0.25, dt || 0));
    g.verzug += Math.max(-250 * d, Math.min(250 * d, g.verzugZiel - g.verzug));
    const ziel = imGeistWert(g, tServer - g.verzug);
    if (!ziel) return null;
    if (!g.anz || Math.abs(ziel.v - g.anz.v) > g.periode * 0.25) g.anz = { v: ziel.v, q: ziel.q };
    else {
      const a = 1 - Math.exp(-d / IM_GEIST_GLAETTEN_S);
      g.anz.v += (ziel.v - g.anz.v) * a;
      g.anz.q += (ziel.q - g.anz.q) * a;
    }
    return g.anz;
  }

  // ---- Strecke, Ort auf der Strecke ------------------------------------------------------------------------------
  let imStreckeMerk = null;
  function imStrecke() {
    const tiles = typeof currentTrackTiles !== 'undefined' ? currentTrackTiles : null;
    if (!tiles || tiles.length < 3) return { c: '', sk: '', n: 0 };
    if (imStreckeMerk && imStreckeMerk.tiles === tiles && imStreckeMerk.n === tiles.length) return imStreckeMerk.w;
    let c = '', sk = '';
    try { c = trackToCode(tiles); } catch (e) { c = ''; }
    try { sk = typeof skSchluessel === 'function' ? skSchluessel(tiles) : c; } catch (e) { sk = c; }
    const w = { c: String(c).slice(0, 160), sk: String(sk).slice(0, 120), n: tiles.length };
    imStreckeMerk = { tiles, n: tiles.length, w };
    return w;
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
    const o = { m: virt ? 'v' : 'r', sk: st.sk, c: st.c, a: '', l: '', lv: '' };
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
    im.endeNr = -1; im.host = ''; im.fehler = 0; im.geister = {};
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
  function imPlanBauen() {
    let p;
    try { p = mpPlanBauen(); } catch (e) { p = { modus: typeof raceMode !== 'undefined' ? raceMode : 'laps', limit: typeof raceLimit !== 'undefined' ? raceLimit : 5 }; }
    const x = { wetterPlan: p.wetterPlan, wind: p.wind, zev: p.zev };
    let xs = JSON.stringify(x);
    if (xs.length > 1500) { delete x.zev; xs = JSON.stringify(x); }
    if (xs.length > 1500) { delete x.wetterPlan; xs = JSON.stringify(x); }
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
  async function imStartFuerAlle() {
    if (!imIstHost()) { imStatus(t('Nur der Host startet das Rennen.'), true); return; }
    try {
      const j = await imPost({ a: 'start', code: im.code, pid: im.pid, tok: im.tok, plan: imPlanBauen() });
      if (!j || !j.ok) throw new Error(t((j && j.fehler) || 'abgelehnt'));
      imRaumAufnehmen(j.raum);
      imTaktPlanen(500);
    } catch (e) { imStatus(t('Start für alle fehlgeschlagen') + ': ' + (e.message || e), true); }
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
    const p = im.posPuffer.splice(0, im.posPuffer.length);
    return { r: String(im.rennen.nr), n: e ? e.laps : 0, z: e && Number.isFinite(e.summe) ? Math.round(e.summe) : null,
             l: e && e.letzte ? Math.round(e.letzte * 1000) : null, b: e && e.beste ? Math.round(e.beste * 1000) : null,
             f: raceState === 'finished' && im.rennen.gestartet ? 1 : 0, g: imGelbFeld(),
             pt: im.rennen.pt || 'v', p };
  }
  async function imTakt() {
    im.timer = null;
    if (!im.an || im.laeuft) { imTaktPlanen(imTaktMs()); return; }
    im.laeuft = true;
    try {
      const s = imStandJetzt();
      const j = await imPost({ a: 'zug', code: im.code, pid: im.pid, tok: im.tok, s: s || undefined });
      if (j && j.ok) { im.fehler = 0; im.zuletztOk = Date.now(); imRaumAufnehmen(j.raum); }
      else if (j && j.weg) { imZuruecksetzen(t('Der Raum ist geschlossen oder abgelaufen.')); return; }
      else if (j && j.fehler === 'zu schnell') { /* einfach naechster Takt */ }
      else throw new Error(t((j && j.fehler) || 'abgelehnt'));
    } catch (e) {
      im.fehler++;
      imStatus(t('Keine Verbindung zum Server, versuche weiter …') + (e && e.endgueltig ? ' (' + e.message + ')' : ''), true);
    } finally {
      im.laeuft = false;
      if (im.an) imTaktPlanen(imTaktMs());
    }
  }
  // Positionsproben im Rennen: alle 333 ms, bis zum naechsten Aufruf hoechstens 4 im Puffer.
  function imPosProbe() {
    if (!im.an || !im.rennen || !imImRennen()) return;
    const virt = typeof vfAktiv === 'function' && vfAktiv();
    const o = virt ? imVfOrt() : imEchtOrt();
    if (!o) return;
    im.rennen.pt = virt ? 'v' : 'r';
    im.posPuffer.push([Math.round(imServerJetzt()), Math.round(o.v * 10000) / 10000, Math.round(o.q * 100) / 100]);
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
  // Wie mpRennenUebernehmen (97-sessions.js), aber auch fuer die virtuelle Fahrt: die startet hier, wenn sie noch nicht
  // laeuft (wie konsoleLosfahren, extern 'rennen'), und die Rennseite wird dann nicht gezeigt.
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
    if (virt && typeof virtuellStarten === 'function' && !(typeof vfAktiv === 'function' && vfAktiv())) {
      if (!currentTrackTiles || currentTrackTiles.length < 4) { showHudToast(t('Diese Runde braucht eine Strecke: erst scannen, laden oder bauen.')); return false; }
      if (!virtuellStarten({ tiles: currentTrackTiles, extern: 'rennen' })) return false;
    }
    if (!virt) showTab('race');
    startRaceCountdown(lokal, plan);
    showHudToast(t('Rennen für alle: Ampel kommt gleich'));
    log('Internet Multiplayer: gemeinsamer Start in ' + Math.round((lokal - Date.now()) / 100) / 10 + ' s.', 'info');
    return true;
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
      g.name = p.name;
      imGeistInfoSetzen(g, info);
      const periode = g.echt ? Math.max(1, meins.n) : 1;
      let neu = false;
      for (const q of s.p) if (imGeistProbe(g, q[0], q[1], q[2], periode)) neu = true;
      if (neu) imGeistLag(g, jetzt - g.proben[g.proben.length - 1].t);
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
  function imGeisterZeichnen(gl, pv, blick, auge, geister, tS, uhr) {
    const pids = Object.keys(geister || {});
    if (!pids.length) return;
    const jetzt = performance.now(), dt = uhr.zuletzt ? (jetzt - uhr.zuletzt) / 1000 : 0;
    uhr.zuletzt = jetzt;
    for (const pid of pids) {
      const g = geister[pid];
      const anz = imGeistSchritt(g, tS, dt);
      const o = imGeistLage(g, anz);
      if (!o) continue;
      const M = imModell(gl, g.auto);
      if (!M) continue;
      g.raddreh = ((g.raddreh || 0) + Math.abs(o.s - (g.sAlt === undefined ? o.s : g.sAlt)) / (0.335 * VF_EINHEITEN_JE_M)) % (Math.PI * 2);
      g.sAlt = o.s;
      M.livreeFest = g.livree;
      const malen = () => vfModellZeichnen(gl, pv, blick, M, VF.tprog, o.x, o.y, o.h, null, 0, g.raddreh, VF.radModell,
        false, false, 1, 0, auge, g.lack || undefined);
      vfGeistA = IM_GEIST_ALPHA;
      try {
        // Wie der eigene Geist (vfGeistMalen): erst nur Tiefe, dann Farbe mit Tiefe <= gleich. In Performance ein Durchgang.
        if (VF.grafik) { gl.colorMask(false, false, false, false); malen(); gl.colorMask(true, true, true, true); }
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
        malen();
      } finally {
        vfGeistA = 0; delete M.livreeFest;
        gl.colorMask(true, true, true, true); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
      }
    }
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
    return (opt ? opt.textContent.trim() : plan.modus) + ' · ' + plan.limit;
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
        const strecke = !info.sk ? '–' : (meins.sk && info.sk === meins.sk ? t('gleiche Strecke') : t('andere Strecke'));
        const auto = info.m === 'v' && typeof vfAutoName === 'function' && info.a ? vfAutoName(info.a) : (info.a || '–');
        return '<tr class="' + (imAktiv(p) ? '' : 'im-blass') + (p.pid === im.pid ? ' im-ich' : '') + '"><td>' + (p.pid === raum.host ? '★' : '') + '</td>'
          + '<td>' + imEsc(p.name) + '</td><td title="' + imEsc(info.m === 'v' ? t('virtuell') : t('echt')) + '">' + IM_SYMBOL[info.m === 'v' ? 'v' : 'r'] + '</td>'
          + '<td>' + imEsc(auto) + '</td><td>' + imEsc(strecke) + '</td></tr>';
      });
      if ($('im-lobby')) $('im-lobby').innerHTML = rows.join('') || '<tr><td colspan="5" class="muted">–</td></tr>';
      const host = imIstHost();
      if ($('im-start')) $('im-start').hidden = !host;
      if ($('im-ende')) $('im-ende').hidden = !host;
      if (im.zuletztOk && !im.fehler) imStatus(t('Verbunden') + ' · ' + (raum.spieler || []).length + ' ' + t('Fahrer') + (host ? ' · ' + t('du bist Host') : ''));
    }
    imStandZeichnen();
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
    #sub-mp-inet .im-ich td { font-weight: 700; }`;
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
