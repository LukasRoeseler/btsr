  // ==================================================================================================
  // GRAFIK ULTRA (v1.7.17, WIP) - Paket 7 der Liste vom 29.11.
  // ==================================================================================================
  // BESTELLT: "Ultra-Grafikmodus" mit besserem Rauch (Sprites, die sich drehen und wachsen), Reifenspuren und mehr
  // Aufloesung. Ultra baut auf Quality auf (vfGrafikQual() ist auch in Ultra wahr) und legt drei Dinge drauf:
  //   - Rauch als zur Kamera gedrehte, weiche Wolken-Sprites (eigene Textur, aus Rauschen gemalt), die beim Aufsteigen
  //     wachsen und sich langsam drehen, von hinten nach vorn gezeichnet; mehr Wolken (Rauchstufe 2 statt 1,5);
  //   - Reifenspuren: rutscht die Hinterachse (Schraeglauf > 0,15 rad, ab 3 m/s, oder im Drift-Modell > 10 Grad), legen
  //     beide Hinterraeder dunkle Streifen auf die Fahrbahn (Ringpuffer, VF_SPUR_MAX Abschnitte, die aeltesten fallen weg);
  //   - Aufloesung bis 2-fach auf dem Handy (Quality 1,5).
  // Die Bildraten-Wache (vfWacheMessen) nimmt die Ultra-Zugaben schon mit ihrer ersten Stufe weg.
  // Offen (nicht in diesem Paket): eingebrannte Beleuchtung (Lightmap fuer Bahn und Boden).
  const VF_SPUR_MAX = 1600;
  function vfGrafikUltra() { return vfGrafik() === 'ultra'; }
  function vfUltraAn() { return !!(VF.ultra && vfWacheStufe() < 1 && !VF.ar && !VF.marker); }

  // ---- Rauch-Sprites ----
  function vfUltraRauchTextur(gl) {
    const N = 128, c = document.createElement('canvas');
    c.width = N; c.height = N;
    const x = c.getContext('2d');
    x.clearRect(0, 0, N, N);
    // Viele weiche Kleckse um die Mitte: ergibt eine unregelmaessige, nach aussen auslaufende Wolke.
    let saat = 7;
    const zufall = () => { saat = (saat * 16807) % 2147483647; return (saat - 1) / 2147483646; };
    for (let i = 0; i < 26; i++) {
      const w = zufall() * Math.PI * 2, r = zufall() * N * 0.22, px = N / 2 + Math.cos(w) * r, py = N / 2 + Math.sin(w) * r;
      const rad = N * (0.14 + zufall() * 0.16);
      const g = x.createRadialGradient(px, py, 0, px, py, rad);
      const hell = Math.round(200 + zufall() * 55);
      g.addColorStop(0, 'rgba(' + hell + ',' + hell + ',' + hell + ',0.35)');
      g.addColorStop(1, 'rgba(' + hell + ',' + hell + ',' + hell + ',0)');
      x.fillStyle = g;
      x.beginPath(); x.arc(px, py, rad, 0, Math.PI * 2); x.fill();
    }
    const tx = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tx;
  }
  function vfUltraRauchProg(gl) {
    const vs = 'attribute vec2 e; uniform mat4 pv; uniform vec3 mitte; uniform vec3 re; uniform vec3 ob; uniform float gr; uniform float dreh; varying vec2 uv;'
      + 'void main(){ float c = cos(dreh), s = sin(dreh); vec2 r = vec2(c * e.x - s * e.y, s * e.x + c * e.y);'
      + ' vec3 p = mitte + (re * r.x + ob * r.y) * gr; uv = e * 0.5 + 0.5; gl_Position = pv * vec4(p, 1.0); }';
    const fs = 'precision mediump float; uniform sampler2D tx; uniform float alf; uniform vec3 farbe; varying vec2 uv;'
      + 'void main(){ vec4 t = texture2D(tx, uv); gl_FragColor = vec4(farbe * (0.8 + 0.2 * t.r), t.a * alf); }';
    const p = gl.createProgram();
    gl.attachShader(p, vfShader(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, vfShader(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    const u = (n) => gl.getUniformLocation(p, n);
    return { p, b, e: gl.getAttribLocation(p, 'e'), pv: u('pv'), mitte: u('mitte'), re: u('re'), ob: u('ob'), gr: u('gr'), dreh: u('dreh'),
      tx: u('tx'), alf: u('alf'), farbe: u('farbe'), textur: vfUltraRauchTextur(gl), f16: new Float32Array(16) };
  }
  // Zeichnet VF.rauch als Sprites. true, wenn gezeichnet (sonst zeichnet vfSzeneMalen die Ikosaeder).
  function vfUltraRauchMalen(gl, pv, blick, auge) {
    if (!vfUltraAn() || !VF.rauch || !VF.rauch.length) return false;
    if (VF.ultraRauch === undefined) VF.ultraRauch = vfUltraRauchProg(gl);
    const P = VF.ultraRauch;
    if (!P) return false;
    gl.useProgram(P.p);
    for (let i = 0; i < 16; i++) P.f16[i] = pv[i];
    gl.uniformMatrix4fv(P.pv, false, P.f16);
    // Kamera-Achsen aus der Blickmatrix (Zeilen des Drehteils).
    gl.uniform3f(P.re, blick[0], blick[4], blick[8]);
    gl.uniform3f(P.ob, blick[1], blick[5], blick[9]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, P.textur);
    gl.uniform1i(P.tx, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.b);
    gl.enableVertexAttribArray(P.e);
    gl.vertexAttribPointer(P.e, 2, gl.FLOAT, false, 8, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    const a = auge || [0, 0, 0];
    const liste = VF.rauch.slice().sort((p, q) => Math.hypot(q.x - a[0], q.y - a[1], q.z - a[2]) - Math.hypot(p.x - a[0], p.y - a[1], p.z - a[2]));
    for (const p of liste) {
      const u = p.t / p.leben, s = (p.s0 + (p.s1 - p.s0) * Math.sqrt(u)) * 1.15;
      gl.uniform3f(P.mitte, p.x, p.y, p.z);
      gl.uniform1f(P.gr, s);
      gl.uniform1f(P.dreh, p.dreh + u * (p.spin || 1.2));
      gl.uniform1f(P.alf, Math.min(0.42, p.a0 * 0.8) * (1 - u) * Math.min(1, u * 6));
      const g = 0.86 - 0.12 * u;
      gl.uniform3f(P.farbe, g, g, g * 1.02);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(P.e);
    return true;
  }

  // ---- Reifenspuren ----
  function vfUltraSpurenSchritt() {
    if (!vfUltraAn() || VF.hubschrauber) { if (VF.spurLetzt) VF.spurLetzt = null; return; }
    const S = VF.spuren || (VF.spuren = { daten: new Float32Array(VF_SPUR_MAX * 36), n: 0, i: 0, b: null, schmutzig: false });
    const vMs = Math.abs(VF.dp ? VF.dp.vx : ((typeof physEngine !== 'undefined' && physEngine.state ? physEngine.state.speedKmh || 0 : 0) * REAL_SCALE / 3.6));
    const aH = VF.dyn && VF.dyn.aH ? Math.abs(VF.dyn.aH) : 0;
    const driftW = VF.dp && VF.dp.vx > 1 ? Math.abs(Math.atan2(VF.dp.vy || 0, VF.dp.vx)) : 0;
    const rutscht = vMs > 3 && (aH > 0.15 || driftW > 10 * Math.PI / 180);
    const h = VF.h * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
    const hinten = VF_AUTO.L * 0.32, quer = VF_AUTO.B * 0.42;
    const hz = (VF.hoehe && typeof vfHzSpieler === 'function') ? vfHzSpieler().z : 0;
    const raeder = [-1, 1].map((seite) => [VF.x - fx * hinten + rx * quer * seite, hz + 0.03, VF.y - fz * hinten + rz * quer * seite]);
    if (!rutscht) { VF.spurLetzt = null; return; }
    const L = VF.spurLetzt;
    VF.spurLetzt = raeder;
    if (!L) return;
    const breit = VF_AUTO.B * 0.07;
    for (let k = 0; k < 2; k++) {
      const a = L[k], b = raeder[k], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
      if (len < 0.02 || len > VF_AUTO.L) continue;
      const nx = -dz / len * breit, nz = dx / len * breit;
      const ecken = [[a[0] + nx, a[1], a[2] + nz], [a[0] - nx, a[1], a[2] - nz], [b[0] - nx, b[1], b[2] - nz],
        [a[0] + nx, a[1], a[2] + nz], [b[0] - nx, b[1], b[2] - nz], [b[0] + nx, b[1], b[2] + nz]];
      const o = S.i * 36;
      for (let j = 0; j < 6; j++) { S.daten.set([ecken[j][0], ecken[j][1], ecken[j][2], 0.04, 0.04, 0.045], o + j * 6); }
      S.i = (S.i + 1) % VF_SPUR_MAX;
      S.n = Math.min(VF_SPUR_MAX, S.n + 1);
      S.schmutzig = true;
    }
  }
  function vfUltraSpurenMalen(gl, L) {
    const S = VF.spuren;
    if (!vfUltraAn() || !S || !S.n) return;
    if (!S.b) { S.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, S.b); gl.bufferData(gl.ARRAY_BUFFER, S.daten.byteLength, gl.DYNAMIC_DRAW); S.schmutzig = true; }
    gl.bindBuffer(gl.ARRAY_BUFFER, S.b);
    if (S.schmutzig) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, S.daten); S.schmutzig = false; }
    gl.useProgram(VF.prog);
    for (let i = 0; i < 16; i++) L.w16[i] = VF_EINS[i];
    gl.uniformMatrix4fv(L.w, false, L.w16);
    gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.c);
    gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(L.c, 3, gl.FLOAT, false, 24, 12);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
    const cull = gl.isEnabled(gl.CULL_FACE);   // die Streifen haben je nach Fahrtrichtung beide Drehsinne
    if (cull) gl.disable(gl.CULL_FACE);
    gl.uniform1f(L.alf, 0.42);
    gl.drawArrays(gl.TRIANGLES, 0, S.n * 6);
    gl.uniform1f(L.alf, 1.0);
    if (cull) gl.enable(gl.CULL_FACE);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(L.p); gl.disableVertexAttribArray(L.c);
  }
