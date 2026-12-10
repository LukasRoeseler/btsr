  // ============================== ECHTE ONLINE-GEGNER (v1.8.166, WIP) ==============================
  //
  // BESTELLT (2026-12-09): "multiplayer fuer echte autos so bauen, dass deren position ueber die
  // mitgeteilte zeit und position uebertragen wird (ich also online fahren kann und das gegner
  // auto bei mir auf der matte faehrt)"
  //
  // Ein ferner Spieler, der auf GENAU derselben Strecke (gleicher Streckencode) ein ECHTES Auto
  // faehrt (Modus 'r' im Internet Multiplayer im.geister oder WLAN-Mehrspieler mg.geister),
  // erscheint hier im echten Fahren wie ein NPC:
  //   1. Mit einem eigenen physischen Auto (Garagenrolle 'online', "Online-Gegner (WIP)"): ein
  //      geschlossener Temporegler (eoZielTempo) ueber dem normalen NPC-Fahren (Leitplankenmodus,
  //      Kurven-/Haarnadeldeckel, sicheres MAX-Profil, Abgangsschutz) regelt das Gas anhand des
  //      gemessenen Orts des eigenen Autos (ghostOrtGes) gegen die geglaettete Zielposition aus
  //      den Proben des Gegners (nie rueckwaerts, nie schneller als das sichere Profil, haelt bei
  //      ausbleibenden Proben sauber an).
  //   2. Sichtbar auf Karte (Editor, Cockpit-Uebersicht, Info-Screen), in der Rangliste und im
  //      Ergebnis mit Namen und Online-/WLAN-Zeichen; Runden und Zeiten kommen ausschliesslich
  //      aus den gemeldeten Runden des fernen Spielers, nicht aus lokaler Zaehlung.
  //   3. Keine Wirkung auf das eigene Auto: keine Kollision, kein Blocken, kein Windschatten,
  //      kein lokales Auto-Gelb, keine Rammstrafe, kein Boxenstopp, kein Mehraufwand im
  //      45-ms-Sendetakt des Spielers.

  const EO_STORE = 'omegasim-echt-online';
  const EO_STALE_MS = 4500;          // aeltere Proben: Gegner gilt als weg / Auto haelt an
  const EO_KP = 0.45;                // Reglerverstaerkung: Zieltempo je Kachel Lagefehler
  const EO_TOTBAND = 0.04;           // Totband in Kacheln (gegen Gas-Pendeln am Zielpunkt)
  const EO_STEHT_RATE = 0.04;        // Kacheln/s: darunter gilt der ferne Fahrer als stehend
  const EO_HALT_ABW = -0.85;         // ab so vielen Kacheln Vorsprung darf das Auto bis auf 0 bremsen
  const EO_SYNC_MS = 40;             // Drossel fuer den Quellenabgleich (hoechstens ~25 Hz)
  const EO_FARBEN = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#fb923c'];

  const eo = {
    liste: [],         // aktuelle ferne Echt-Gegner auf derselben Strecke
    nachId: {},        // key -> Eintrag (behaelt geglaetteten Ort und Rundenhistorie ueber Takte)
    bindung: {},       // carKey -> remoteKey (stabile 1:1-Zuordnung je physischem 'online'-Auto)
    letzteUhr: 0,      // performance.now() des letzten Schritts
    syncAt: 0,         // performance.now() des letzten Quellenabgleichs
  };

  // ---- Option (Standard AN, gespeichert unter EO_STORE) -------------------------------------------
  function eoOptionAn() {
    const el = typeof $ === 'function' ? $('on-echt-online') : null;
    if (el) return !!el.checked;
    try { return localStorage.getItem(EO_STORE) !== '0'; } catch (e) { return true; }
  }
  function eoOptionSetzen(an) {
    const v = !!an;
    try { localStorage.setItem(EO_STORE, v ? '1' : '0'); } catch (e) { /* privat */ }
    const el = typeof $ === 'function' ? $('on-echt-online') : null;
    if (el && el.checked !== v) el.checked = v;
    if (!v) eoZuruecksetzen();
    if (typeof mpPosTakt === 'function') mpPosTakt();
    if (typeof mpPollTakt === 'function') mpPollTakt();
  }
  (function eoOptionInit() {
    const el = typeof $ === 'function' ? $('on-echt-online') : null;
    if (!el) return;
    try { el.checked = localStorage.getItem(EO_STORE) !== '0'; } catch (e) { el.checked = true; }
    el.addEventListener('change', () => eoOptionSetzen(!!el.checked));
  })();

  function eoZuruecksetzen() {
    eo.liste = [];
    eo.nachId = {};
    eo.bindung = {};
    eo.letzteUhr = 0;
    eo.syncAt = 0;
  }

  function eoEsc(x) {
    return String(x === undefined || x === null ? '' : x)
      .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  // Kleines Zeichen fuer Rangliste und Ergebnis: Weltkugel (Internet) oder Funkwellen (WLAN).
  function eoBadgeHtml(quelle) {
    const tip = quelle === 'mp' ? t('WLAN-Mehrspieler') : t('Internet Multiplayer');
    const svg = quelle === 'mp'
      ? '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">'
        + '<path d="M2 6.5a8.5 8.5 0 0 1 12 0M4.5 9.2a5 5 0 0 1 7 0M7 12a1.4 1.4 0 0 1 2 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">'
        + '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/>'
        + '<ellipse cx="8" cy="8" rx="2.8" ry="6" fill="none" stroke="currentColor" stroke-width="1.2"/>'
        + '<path d="M2.2 8h11.6" stroke="currentColor" stroke-width="1.2"/></svg>';
    return '<span class="eo-badge eo-badge-' + (quelle === 'mp' ? 'mp' : 'im')
      + '" title="' + eoEsc(tip) + '">' + svg + '</span>';
  }

  // ---- Hilfen fuer Ort, Farbe und gemeldete Runden ------------------------------------------------
  function eoFarbeFuer(key) {
    let h = 0;
    const s = String(key || '');
    for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
    return EO_FARBEN[Math.abs(h) % EO_FARBEN.length];
  }

  function eoAutoKey(car) {
    if (!car) return '';
    return String((car.device && car.device.id) || car.tag || car.alias || '');
  }

  // Rundenliste fuer raceAllCars()/ovDaten()/renderRaceResults() aus den GEMELDETEN Runden des fernen
  // Spielers (nie lokal simuliert). Behaelt beobachtete Einzelrunden und gleicht Gesamtzeit ueber
  // vorlauf ab, damit die Sortierung (Runden, dann Gesamtzeit) exakt dem Fernstand entspricht.
  function eoRundenAbgleichen(e, n, summeMs, letzteMs, besteMs) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (n === 0) {
      e.laps = [];
      e.vorlauf = 0;
      e.rundenN = 0;
      return;
    }
    const gLetzte = Number.isFinite(letzteMs) && letzteMs > 0 ? Math.round(letzteMs) : 0;
    const gBeste = Number.isFinite(besteMs) && besteMs > 0 ? Math.round(besteMs) : 0;
    const gSumme = Number.isFinite(summeMs) && summeMs > 0 ? Math.round(summeMs) : 0;
    if (!Array.isArray(e.laps) || n < e.rundenN) e.laps = [];
    if (n === e.rundenN + 1 && gLetzte > 0) {
      e.laps.push({ ms: gLetzte });
    } else if (n !== e.laps.length) {
      const ersatz = gLetzte || gBeste || (gSumme ? Math.round(gSumme / n) : 10000);
      while (e.laps.length < n) e.laps.push({ ms: ersatz });
      if (e.laps.length > n) e.laps.length = n;
    }
    if (gLetzte > 0 && e.laps.length) e.laps[e.laps.length - 1] = { ms: gLetzte };
    if (gBeste > 0 && e.laps.length) {
      let minMs = Infinity;
      for (let i = 0; i < e.laps.length; i++) if (e.laps[i].ms < minMs) minMs = e.laps[i].ms;
      if (minMs > gBeste) {
        const idx = e.laps.length > 1 ? 0 : 0;
        e.laps[idx] = { ms: gBeste };
      }
    }
    let sum = 0;
    for (let i = 0; i < e.laps.length; i++) sum += e.laps[i].ms;
    e.vorlauf = gSumme > 0 ? Math.max(0, gSumme - sum) : 0;
    e.rundenN = n;
  }

  // Adaptiver Verzug fuer die Interpolation des fernen Autos (ms): bei direktem WebRTC / TURN (~20-25 Hz)
  // knapp hinter der neuesten Probe (~60-150 ms), beim Relais/WLAN passend zur gemessenen Verspaetung.
  function eoAdaptiverVerzug(g, mono) {
    const p2pFrisch = !!(g && g.p2pAt && (mono - g.p2pAt) < 1800);
    const lags = g && Array.isArray(g.lags) ? g.lags : [];
    const letzterLag = lags.length ? lags[lags.length - 1] : (p2pFrisch ? 45 : 400);
    if (p2pFrisch) return Math.max(60, Math.min(250, letzterLag + 55));
    const ziel = g && Number.isFinite(g.verzugZiel) ? g.verzugZiel * 0.55 : (letzterLag + 200);
    return Math.max(250, Math.min(2200, ziel));
  }

  // Ein Zeitschritt fuer den geglaetteten Sollort eines fernen Gegners: interpoliert aus dem
  // Probenpuffer (imGeistZiel mit adaptivem Verzug) und bewegt sich streng monoton (nie rueckwaerts).
  function eoGegnerSchritt(e, g, tNow, dt, n, mono) {
    if (!g || !g.proben || !g.proben.length || !(n >= 3)) return false;
    const verzug = eoAdaptiverVerzug(g, mono);
    const ziel = imGeistZiel(g, tNow - verzug);
    if (!ziel || !Number.isFinite(ziel.v)) return false;
    const rate = Math.max(0, Number.isFinite(ziel.r) ? ziel.r : 0);
    const d = Math.max(0, Math.min(0.25, dt || 0));
    if (e.ort === null || e.ort === undefined) {
      e.ort = ziel.v;
    } else if (ziel.v - e.ort > n * 0.45) {
      // Grosser Vorwaertssprung (z. B. nach langer Pause): nachziehen statt ewig hinterherkriechen.
      e.ort = ziel.v;
    } else {
      const fehl = ziel.v - e.ort;
      const korrMax = (0.6 * rate + 0.02 * n) * d;
      let schritt = rate * d + Math.max(-korrMax, Math.min(korrMax, fehl * (1 - Math.exp(-d / 0.25))));
      // Streng vorwaerts: faehrt das Auto vorwaerts (oder ist eine Probe leicht zurueckgesprungen),
      // wartet der Sollort statt rueckwaerts zu gehen.
      if (schritt < 0) schritt = 0;
      e.ort += schritt;
    }
    const w = ((e.ort % n) + n) % n;
    e.index = Math.floor(w);
    e.phase = Math.max(0, Math.min(0.999999, w - e.index));
    e.rate = rate;
    e.verzug = verzug;
    e.ortGes = (e.rundenN || 0) * n + w;
    return true;
  }

  // ---- Quellen sammeln: Internet Multiplayer (im.geister) und WLAN-Mehrspieler (mg.geister) -------
  // Nur Modus 'r', nur GENAU derselbe Streckencode, nur frische Proben (<= EO_STALE_MS).
  function eoQuellenSync(erzwingen) {
    const mono = performance.now();
    if (!erzwingen && eo.syncAt && mono - eo.syncAt < EO_SYNC_MS) return eo.liste;
    const dt = eo.letzteUhr ? Math.max(0, Math.min(0.25, (mono - eo.letzteUhr) / 1000)) : 0.05;
    eo.syncAt = mono;
    eo.letzteUhr = mono;

    const virt = typeof vfAktiv === 'function' && vfAktiv();
    if (!eoOptionAn() || virt) {
      eo.liste = [];
      return eo.liste;
    }
    const meins = typeof imStrecke === 'function' ? imStrecke() : { c: '', n: 0 };
    const n = meins.n || (typeof currentTrackTiles !== 'undefined' && currentTrackTiles ? currentTrackTiles.length : 0);
    if (!meins.c || !(n >= 3)) {
      eo.liste = [];
      return eo.liste;
    }

    const aktiv = {};
    const neuListe = [];

    // 1. Internet Multiplayer (WebRTC P2P ~50 Hz oder Apps-Script-Relais)
    if (typeof im !== 'undefined' && im && im.an && im.raum && im.geister) {
      const tIm = typeof imRennenServerJetzt === 'function' ? imRennenServerJetzt() : (typeof imServerJetzt === 'function' ? imServerJetzt() : Date.now());
      const tP2p = typeof imP2pJetzt === 'function' ? imP2pJetzt() : tIm;
      const spieler = im.raum.spieler || [];
      for (const p of spieler) {
        if (!p || !p.pid || p.pid === im.pid) continue;
        if (typeof imAktiv === 'function' && !imAktiv(p)) continue;
        const info = p.info || {};
        if (info.c !== meins.c) continue;
        const g = im.geister[p.pid];
        if (!g || !g.echt || !g.proben || !g.proben.length) continue;
        const letzte = g.proben[g.proben.length - 1];
        const tG = g.p2pClock ? tP2p : tIm;
        const p2pAlter = g.p2pAt ? Math.max(0, mono - g.p2pAt) : Infinity;
        const serverAlter = Math.max(0, tG - letzte.t);
        const alter = Math.min(p2pAlter, serverAlter);
        if (!(alter <= EO_STALE_MS)) continue;

        const key = 'im:' + p.pid;
        const e = eo.nachId[key] || (eo.nachId[key] = {
          key, pid: String(p.pid), quelle: 'im', name: '', farbe: eoFarbeFuer(key),
          ort: null, ortGes: null, index: 0, phase: 0, rate: 0, verzug: 0,
          laps: [], vorlauf: 0, rundenN: 0,
        });
        e.name = (typeof imSchildName === 'function' ? imSchildName(p.name) : String(p.name || '')).trim() || 'Online';
        e.alter = alter;
        e.geist = g;
        e.p2p = p2pAlter < 1800;
        const s = im.rennen && typeof imStandVon === 'function' ? imStandVon(p, im.rennen.nr) : null;
        if (s) {
          eoRundenAbgleichen(e, s.n, s.z, s.l, s.b);
        } else {
          eoRundenAbgleichen(e, 0, 0, 0, 0);
        }
        if (eoGegnerSchritt(e, g, tG, dt, n, mono)) {
          aktiv[key] = true;
          neuListe.push(e);
        }
      }
    }

    // 2. WLAN-Mehrspieler (mg.geister aus dem w-Feld der Kartenpunkte)
    if (typeof mp !== 'undefined' && mp && mp.an && typeof mg !== 'undefined' && mg && mg.geister) {
      const tMp = typeof mgHostJetzt === 'function' ? mgHostJetzt() : Date.now();
      const fahrer = (typeof mpLetzterStand !== 'undefined' && mpLetzterStand && mpLetzterStand.fahrer) || [];
      for (const f of fahrer) {
        if (!f || !f.id || f.id === mp.id) continue;
        if (typeof mpAktiv === 'function' && !mpAktiv(f)) continue;
        if (f.posAlter !== undefined && !(Number(f.posAlter) <= EO_STALE_MS / 1000)) continue;
        const g = mg.geister[f.id];
        if (!g || !g.echt || !g.proben || !g.proben.length) continue;
        const letzte = g.proben[g.proben.length - 1];
        const alter = Math.max(0, tMp - letzte.t);
        if (!(alter <= EO_STALE_MS)) continue;

        const key = 'mp:' + f.id;
        const e = eo.nachId[key] || (eo.nachId[key] = {
          key, pid: String(f.id), quelle: 'mp', name: '', farbe: eoFarbeFuer(key),
          ort: null, ortGes: null, index: 0, phase: 0, rate: 0, verzug: 0,
          laps: [], vorlauf: 0, rundenN: 0,
        });
        e.name = (typeof imSchildName === 'function' ? imSchildName(f.name) : String(f.name || '')).trim() || 'WLAN';
        e.alter = alter;
        e.geist = g;
        e.p2p = false;
        const summeMs = Number.isFinite(f.summe) ? Number(f.summe) : 0;
        const letzteMs = Number.isFinite(f.letzte) && f.letzte > 0 ? Math.round(f.letzte * 1000) : 0;
        const besteMs = Number.isFinite(f.beste) && f.beste > 0 ? Math.round(f.beste * 1000) : 0;
        eoRundenAbgleichen(e, f.laps || 0, summeMs, letzteMs, besteMs);
        if (eoGegnerSchritt(e, g, tMp, dt, n, mono)) {
          aktiv[key] = true;
          neuListe.push(e);
        }
      }
    }

    // Veraltete Eintraege aufraeumen.
    Object.keys(eo.nachId).forEach((k) => { if (!aktiv[k]) delete eo.nachId[k]; });
    neuListe.sort((a, b) => a.key.localeCompare(b.key));
    eo.liste = neuListe;
    eoBindungenAbgleichen();
    return eo.liste;
  }

  // ---- Stabile 1:1-Zuordnung zwischen physischen 'online'-Autos und fernen Gegnern ----------------
  function eoBindungenAbgleichen() {
    if (typeof garage === 'undefined' || !Array.isArray(garage)) return;
    const onlineAutos = garage.filter((c) => c && c.role === 'online');
    const autoKeys = new Set(onlineAutos.map(eoAutoKey).filter(Boolean));
    // Verschwundene Autos oder verschwundene Gegner loesen.
    Object.keys(eo.bindung).forEach((ck) => {
      if (!autoKeys.has(ck) || !eo.nachId[eo.bindung[ck]]) delete eo.bindung[ck];
    });
    const belegt = new Set(Object.values(eo.bindung));
    for (const car of onlineAutos) {
      const ck = eoAutoKey(car);
      if (!ck || eo.bindung[ck]) continue;
      const frei = eo.liste.find((e) => !belegt.has(e.key));
      if (frei) {
        eo.bindung[ck] = frei.key;
        belegt.add(frei.key);
      }
    }
  }

  function eoBindung(car) {
    if (!car || car.role !== 'online') return null;
    eoQuellenSync(false);
    const ck = eoAutoKey(car);
    const rk = ck ? eo.bindung[ck] : null;
    return rk ? (eo.nachId[rk] || null) : null;
  }

  function eoAutoFuerGegner(remoteKey) {
    if (typeof garage === 'undefined' || !Array.isArray(garage)) return null;
    for (const car of garage) {
      if (!car || car.role !== 'online') continue;
      const ck = eoAutoKey(car);
      if (ck && eo.bindung[ck] === remoteKey) return car;
    }
    return null;
  }

  // ---- Geschlossener Temporegler fuer das physische 'online'-Auto (aus ghostTick gerufen) ----------
  //
  // target (basis): das sichere Grundtempo nach Kurvenabzug, Haarnadel- und Weitkurvendeckel, Gelb.
  // Gibt ein neues Zieltempo in [0, maxSicher] zurueck:
  //   - Ziel voraus (abw > 0): schneller als basis, gedeckelt durch das sichere NPC-Profil (ghostMaxTempo /
  //     Haarnadel-Deckel / Gelb). Kann das Auto dem Gegner in einer Kurve nicht folgen, faehrt es dort
  //     sicher am Profil-Limit und holt auf der naechsten Geraden auf.
  //   - Ziel dahinter (abw < 0): langsamer als basis; bei kleinem Vorsprung weich gebremst (ueber der
  //     Leseschwelle, damit das Muster weiter gelesen wird), bei grossem Vorsprung bis auf 0.
  //   - Gegner steht oder Proben veraltet/weg: 0 (haelt ruhig an, ohne Abgangsalarm).
  //   - Nie rueckwaerts (immer >= 0).
  function eoReglerRechnen(basis, abw, maxSicher, gegnerRate) {
    const maxT = Math.max(0, Math.min(1, Number.isFinite(maxSicher) ? maxSicher : basis));
    const b = Math.max(0, Math.min(maxT, Number.isFinite(basis) ? basis : 0));
    if (gegnerRate !== undefined && gegnerRate < EO_STEHT_RATE && abw <= 0.15) return 0;
    const effAbw = Math.abs(abw) <= EO_TOTBAND ? 0 : (abw - Math.sign(abw) * EO_TOTBAND);
    let soll = b + EO_KP * effAbw;
    if (abw < 0) {
      if (abw <= EO_HALT_ABW) {
        soll = Math.max(0, soll);
      } else {
        // Maessig voraus: sanft drosseln, aber ueber dem Leseboden halten solange der Abstand klein ist.
        const leseBoden = Math.min(b, typeof GHOST_READ_MIN === 'number' ? GHOST_READ_MIN : 0.35);
        soll = Math.max(leseBoden * Math.max(0, 1 + abw / Math.abs(EO_HALT_ABW)), soll);
      }
    }
    return Math.max(0, Math.min(maxT, soll));
  }

  function eoZielTempo(car, basis, tight, here, now) {
    const g = car && car.ghost;
    if (!g || car.role !== 'online') return basis;
    eoQuellenSync(false);
    const gegner = eoBindung(car);
    if (!gegner) {
      g.onlineWartet = true;
      g.eoZielId = null;
      g.eoAbw = null;
      g.gnadeBis = Math.max(g.gnadeBis || 0, (now || rennZeitJetzt()) + (typeof GHOST_START_GNADE_MS === 'number' ? GHOST_START_GNADE_MS : 3000));
      return 0;
    }
    // Proben-Stille oder Gegner steht: ruhig anhalten, Startgnade erneuern.
    const n = currentTrackTiles ? currentTrackTiles.length : 0;
    const ist = typeof ghostOrtGes === 'function' ? ghostOrtGes(car) : null;
    if (ist === null || !(n >= 3)) {
      if (gegner.rate < EO_STEHT_RATE) {
        g.onlineWartet = true;
        g.gnadeBis = Math.max(g.gnadeBis || 0, (now || rennZeitJetzt()) + (typeof GHOST_START_GNADE_MS === 'number' ? GHOST_START_GNADE_MS : 3000));
        return 0;
      }
      // Erstes Anfahren, bis die erste Kachel gemeldet wurde: sicher im Grundtempo anrollen.
      g.onlineWartet = false;
      return Math.max(0, Math.min(basis, typeof ghostMaxTempo === 'function' ? ghostMaxTempo(car) : basis));
    }

    // Stetige Ausrichtung ueber Runden ohne Sprung an der halben Runde.
    if (g.eoZielId !== gegner.key || g.eoLapShift === undefined || g.eoLapShift === null) {
      g.eoZielId = gegner.key;
      g.eoLapShift = Math.round((gegner.ort - ist) / n);
    }
    let abw = (gegner.ort - g.eoLapShift * n) - ist;
    if (Math.abs(abw) > n * 0.85) {
      g.eoLapShift = Math.round((gegner.ort - ist) / n);
      abw = (gegner.ort - g.eoLapShift * n) - ist;
    }
    g.eoAbw = abw;
    g.eoZielOrt = gegner.ort;
    g.eoIstOrt = ist;

    // Sichere Obergrenze aus dem NPC-Profil (MAX-Profil je Teil, Haarnadel und Gelb noch enger).
    let maxSicher = typeof ghostMaxTempo === 'function' ? ghostMaxTempo(car) : 1;
    const haar = (here >= 2) || (tight >= 2);
    if (haar) {
      const hm = typeof ghostCfg !== 'undefined' && Number.isFinite(ghostCfg.haarnadelMax) ? ghostCfg.haarnadelMax : 0.35;
      maxSicher = Math.min(maxSicher, hm, basis);
    }
    if (typeof flagState !== 'undefined' && flagState !== 'green') {
      maxSicher = Math.min(maxSicher, basis);
    }
    if (typeof raceFormationLap !== 'undefined' && raceFormationLap) {
      maxSicher = Math.min(maxSicher, basis);
    }

    const ziel = eoReglerRechnen(basis, abw, maxSicher, gegner.rate);
    g.onlineWartet = ziel <= 0.01;
    if (g.onlineWartet) {
      g.gnadeBis = Math.max(g.gnadeBis || 0, (now || rennZeitJetzt()) + (typeof GHOST_START_GNADE_MS === 'number' ? GHOST_START_GNADE_MS : 3000));
    }
    return ziel;
  }

  // ---- Anzeige: Karte, Rangliste, Garage ----------------------------------------------------------
  function eoKartenKuerzel(e) {
    const n = String((e && e.name) || 'ON').trim();
    return n.slice(0, 3) || 'ON';
  }

  // Kartenpunkte fuer trackCarMarks() (60-track.js): alle aktiven fernen Gegner, die NICHT schon
  // durch ein physisches 'online'-Auto mit gemessenem Ort in der Liste stehen.
  function eoKartenMarken(schonGebunden) {
    const liste = eoQuellenSync(false);
    if (!liste.length) return [];
    const out = [];
    for (const e of liste) {
      if (schonGebunden && schonGebunden.has(e.key)) continue;
      const auto = eoAutoFuerGegner(e.key);
      const farbe = auto && typeof carColor === 'function' ? carColor(auto).hex : e.farbe;
      const modell = auto && typeof carModellWert === 'function' ? carModellWert(auto.modellId) : '';
      out.push({
        index: e.index,
        phase: e.phase,
        farbe,
        modell,
        kuerzel: eoKartenKuerzel(e),
        quer: 0,
        rolle: 'online',
        fern: true,
        quelle: e.quelle,
        onlineId: e.key,
      });
    }
    return out;
  }

  // Eintraege fuer raceAllCars() (70-race.js): Name, Farbe (vom gebundenen physischen Auto oder
  // fest je Gegner), gemeldete Runden/Zeiten des fernen Spielers und sein Ort auf der Strecke.
  function eoStandDaten() {
    const liste = eoQuellenSync(false);
    if (!liste.length) return [];
    return liste.map((e) => {
      const auto = eoAutoFuerGegner(e.key);
      const farbe = auto && typeof carColor === 'function' ? carColor(auto).hex : e.farbe;
      const modellId = auto && typeof carModellWert === 'function' ? carModellWert(auto.modellId) : '';
      return {
        name: e.name,
        role: 'online',
        id: 'eo:' + e.key,
        fernId: e.pid,
        quelle: e.quelle,
        online: true,
        farbe,
        farbeId: null,
        kennung: null,
        modellId,
        alias: e.name,
        ort: e.ortGes,
        laps: e.laps || [],
        vorlauf: e.vorlauf || 0,
        sektoren: [],
      };
    });
  }

  // Kurzstatus fuer die Garagenkarte eines physischen 'online'-Autos.
  function eoGarageStatus(car) {
    if (!eoOptionAn()) return t('Option „Online-Gegner als Auto zeigen“ ist aus');
    const g = eoBindung(car);
    if (g) {
      const cfAn = typeof imCf !== 'undefined' && imCf && imCf.aktiv;
      const weg = g.quelle === 'mp' ? 'WLAN' : (cfAn ? t('EU-Server') : (g.p2p ? 'P2P' : 'Online'));
      return t('Folgt') + ' ' + g.name + ' (' + weg + ')';
    }
    return t('Wartet auf Online-Gegner auf derselben Strecke');
  }
