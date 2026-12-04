  // ==================================================================================================
  // FOTOLOOK ULTRA (v1.7.115, WIP) - Nachbearbeitung wie ein Foto der echten Bahn
  // ==================================================================================================
  // BESTELLT (04.12.2026): "Improve the graphics of virtual driving in the ultra mode further. They should be photorealistic,
  // that is, a screenshot of the game should look indistinguishable from a real photograph of a Carrera Hybrid track that
  // would be on a Rollrennstrecke/racing mat or a floor of a house. let me know if this creates issues for other aims (e.g.,
  // performance on a good computer) and maybe we can prioritize visuals."
  //
  // Was ein Foto von einem Spielzeugauto auf dem Boden von einem Spielbild unterscheidet und was hier dazukommt (nur Ultra,
  // nur ganzes Bild, nicht AR, nicht geteilter Bildschirm; die Bildraten-Wache nimmt es mit ihrer ersten Stufe weg):
  //   1. Die Szene wird in einen eigenen Puffer mit Tiefe gezeichnet (WEBGL_depth_texture), auf kleinen Schirmen bis
  //      1,5-fach ueberabgetastet (glatte Kanten ohne MSAA, das ein eigener Puffer in WebGL1 nicht hat).
  //   2. Umgebungsverdeckung aus der Tiefe (Bodenkontakt der Autos, Radhaeuser, Ecken des Zimmers, Fuss der Bahn).
  //   3. Spiegelungen im Bild (Screen-Space): Fahrbahn (glatter Kunststoff) und Boden (Laminat, Holz, Stein) spiegeln
  //      Autos, Waende und Fenster mit Fresnel, weich je nach Glanz. Welche Pixel spiegeln, steht nach der Szene im
  //      Alphakanal (vfFotoMaske: Bahn, Randstein und Boden noch einmal, nur Alpha, mit dem Tiefentest der Szene).
  //   4. Tiefenunschaerfe wie eine echte Linse (duenne Linse: Unschaerfekreis = Blende x Brennweite x |1/zf - 1/z|),
  //      scharf auf dem eigenen Auto. Option "Fotolinse": Aus, Handy (Blende ~3 mm wie eine Handykamera), Kamera
  //      (~10 mm, Systemkamera mit Makro). v1.7.43 war die alte Unschaerfe (feste Bildbaender) weg ("das Verschwimmen
  //      wegmachen"); diese haengt an der echten Tiefe, das Auto bleibt immer scharf, und sie laesst sich abschalten.
  //   5. Linse und Sensor: leichte Vignette, Farbsaum am Rand, feines Korn.
  //   6. Das Zimmer hat in Ultra eine Decke (vfDeckeDaten), statt dass ueber den Waenden der Himmel zu sehen ist.
  // Ideen nach bekannten freien Verfahren (Alchemy/HBAO-artige Verdeckung, Screen-Space-Reflexionen nach McGuire,
  // Tiefenunschaerfe in einem Durchgang nach Dennis Gustafsson); der Code ist hier neu geschrieben.
  const VF_FOTO_STORE = 'omegasim-vf-fotolinse';
  const VF_FOTO_LINSEN = [{ id: 'aus', name: 'Aus', blende: 0 }, { id: 'handy', name: 'Handy', blende: 0.3 }, { id: 'kamera', name: 'Kamera', blende: 1.0 }];
  // Spiegelstaerke je Flaeche (mal Glanz der Textur im Alphakanal): Bahn = glatter Kunststoff, Randstein etwas matter.
  const VF_FOTO_GLANZ = { bahn: 0.62, rand: 0.45, boden: 1.5 };
  const VF_FOTO_SCHAERFE = 9;   // cm vor und hinter dem Schaerfepunkt bleiben scharf (das ganze Auto)
  function vfFotoLinse() {
    let v = 'handy';
    try { v = localStorage.getItem(VF_FOTO_STORE) || 'handy'; } catch (e) { /* Vorgabe */ }
    return VF_FOTO_LINSEN.find((x) => x.id === v) || VF_FOTO_LINSEN[1];
  }
  function vfFotoAn() { return !!(vfUltraAn() && !VF.p2 && !VF.fotoKaputt && VF.gl); }

  // TX: Lesen ohne Ableitungen (texture2DLodEXT). Texturzugriffe in Schleifen mit Abbruch zwingen den D3D-Uebersetzer
  // (ANGLE) sonst zum Ausrollen aller Schleifen; das dauerte auf Intel-Grafik Sekunden und riss den GPU-Prozess mit.
  function vfFotoKopf(gl) {
    const NL = String.fromCharCode(10);
    return gl.getExtension('EXT_shader_texture_lod') ? '#extension GL_EXT_shader_texture_lod : enable' + NL + '#define TX(s, u) texture2DLodEXT(s, u, 0.0)' + NL
      : '#define TX(s, u) texture2D(s, u)' + NL;
  }
  function vfFotoProg(gl, frag) {
    const p = gl.createProgram();
    gl.attachShader(p, vfShader(gl, gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 vuv; void main(){ vuv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }'));
    gl.attachShader(p, vfShader(gl, gl.FRAGMENT_SHADER, vfFotoKopf(gl) + 'precision highp float; varying vec2 vuv;' + frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i); u[inf.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, inf.name); }
    return { p, u, a: gl.getAttribLocation(p, 'a') };
  }
  // Gemeinsame GLSL-Teile: lineare Tiefe und Ort im Blickraum aus der Tiefentextur.
  const VF_FOTO_GLSL = 'uniform sampler2D tiefe; uniform vec2 nf; uniform vec2 tanH;'
    + 'float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * nf.x * nf.y / (nf.y + nf.x - z * (nf.y - nf.x)); }'
    + 'float tz(vec2 uv){ return lin(TX(tiefe, uv).r); }'
    + 'vec3 ort(vec2 uv){ float z = tz(uv); return vec3((uv * 2.0 - 1.0) * tanH * z, -z); }'
    + 'float h12(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }'
    + 'float ign(vec2 q){ return fract(52.9829189 * fract(dot(q, vec2(0.06711056, 0.00583715)))); }'
    // Schaerfebereich: das ganze eigene Auto (zf +- fr) ist scharf, davor und dahinter waechst der Unschaerfekreis.
    + 'uniform float fr; uniform float nahScharf; float cocz(float K, float zf, float z){ float a = max(zf - fr, 1.0), b = zf + fr; return z < a ? K * (1.0 / z - 1.0 / a) * (1.0 - nahScharf) : z > b ? K * (1.0 / b - 1.0 / z) : 0.0; }';

  function vfFotoBauen(gl) {
    const ext = gl.getExtension('WEBGL_depth_texture') || gl.getExtension('WEBKIT_WEBGL_depth_texture');
    if (!ext) throw new Error('keine Tiefentextur');
    const F = { ext, quad: gl.createBuffer(), W: 0, H: 0, w: 0, h: 0 };
    gl.bindBuffer(gl.ARRAY_BUFFER, F.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    // Umgebungsverdeckung (halbe Aufloesung): 12 Proben auf einer Scheibe um den Punkt, Hoehe ueber der Tangentialebene.
    F.ao = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform vec2 px; uniform float rad; uniform float fpx;'
      + 'void main(){ float d0 = texture2D(tiefe, vuv).r; if (d0 > 0.99999) { gl_FragColor = vec4(1.0); return; }'
      + ' vec3 P = ort(vuv);'
      + ' vec3 pr = ort(vuv + vec2(px.x, 0.0)), pl = ort(vuv - vec2(px.x, 0.0)), pu = ort(vuv + vec2(0.0, px.y)), pd = ort(vuv - vec2(0.0, px.y));'
      + ' vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl; vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;'
      + ' vec3 N = normalize(cross(dx, dy)); if (dot(N, P) > 0.0) N = -N;'
      + ' float rpx = min(rad * fpx / -P.z, 90.0); float w = ign(gl_FragCoord.xy) * 6.2832; float j = ign(gl_FragCoord.yx + 7.0); float s = 0.0;'
      + ' for (int i = 0; i < 16; i++) { float fi = float(i); float r = (fi + j) / 16.0; float an = w + fi * 2.39996;'
      + '  vec3 v = ort(vuv + vec2(cos(an), sin(an)) * r * rpx * px) - P; float vv = dot(v, v);'
      + '  s += max(dot(v, N) * inversesqrt(vv + 1e-6) - 0.12, 0.0) * max(1.0 - vv / (rad * rad * 1.6), 0.0); }'
      + ' gl_FragColor = vec4(vec3(clamp(1.0 - s / 16.0 * 2.0, 0.0, 1.0)), 1.0); }');
    // Spiegelungen (halbe Aufloesung): Strahl im Blickraum an der Senkrechten (alle spiegelnden Flaechen sind waagerecht).
    F.ssr = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform sampler2D szene; uniform vec3 oben;'
      + 'vec2 proj(vec3 q){ return (q.xy / (-q.z) / tanH) * 0.5 + 0.5; }'
      + 'void main(){ float m = 1.0 - texture2D(szene, vuv).a; if (m < 0.01) { gl_FragColor = vec4(0.0); return; }'
      + ' vec3 P = ort(vuv); vec3 V = normalize(P); vec3 R = reflect(V, oben);'
      + ' float c = max(dot(-V, oben), 0.0); float fr = 0.04 + 0.96 * pow(1.0 - c, 5.0);'
      + ' float zP = -P.z, st = zP * 0.012 * (0.7 + 0.6 * ign(gl_FragCoord.xy)), t = 0.0; vec2 tr = vec2(-1.0); float vor = 0.0;'
      + ' for (int i = 0; i < 40; i++) { vor = t; t += st; st *= 1.09; vec3 Q = P + R * t; if (-Q.z < nf.x) break;'
      + '  vec2 uv = proj(Q); if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;'
      + '  float dz = -Q.z - tz(uv); if (dz > 0.0 && dz < max(st * 2.5, zP * 0.02)) { tr = vec2(vor, t); break; } }'
      + ' if (tr.x < 0.0) { gl_FragColor = vec4(0.0); return; }'
      + ' float a = tr.x, b = tr.y; for (int k = 0; k < 6; k++) { float mi = 0.5 * (a + b); vec3 M = P + R * mi; if (-M.z - tz(proj(M)) > 0.0) b = mi; else a = mi; }'
      + ' tr = proj(P + R * b);'
      + ' vec2 e = smoothstep(vec2(0.0), vec2(0.08), tr) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - tr);'
      + ' float st2 = clamp(m, 0.0, 1.0) * fr * e.x * e.y * (1.0 - smoothstep(0.75, 1.0, length(tr - vuv) * 1.3));'
      + ' gl_FragColor = vec4(TX(szene, tr).rgb, st2); }');
    // Weichzeichnen (halbe Aufloesung, getrennt waagerecht/senkrecht), mit Tiefe als Kante.
    F.weich = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform sampler2D tx; uniform vec2 dir;'
      + 'void main(){ float z0 = tz(vuv); vec4 s = texture2D(tx, vuv) * 0.2; float g = 0.2;'
      + ' for (int i = 1; i <= 4; i++) { float fi = float(i), w = exp(-fi * fi / 8.0);'
      + '  vec2 o = dir * fi; float za = tz(vuv + o), zb = tz(vuv - o);'
      + '  float wa = w * exp(-abs(za - z0) / (z0 * 0.03)), wb = w * exp(-abs(zb - z0) / (z0 * 0.03));'
      + '  s += TX(tx, vuv + o) * wa + TX(tx, vuv - o) * wb; g += wa + wb; }'
      + ' gl_FragColor = s / g; }');
    // Zusammensetzen (volle Pufferaufloesung): Verdeckung, Spiegelung.
    F.misch = vfFotoProg(gl, 'uniform sampler2D szene; uniform sampler2D ao; uniform sampler2D refl; uniform float aoK;'
      + 'void main(){ vec3 c = texture2D(szene, vuv).rgb; float o = texture2D(ao, vuv).r; c *= mix(1.0, o, aoK);'
      + ' vec4 r = texture2D(refl, vuv); c = mix(c, r.rgb * mix(1.0, o, aoK * 0.5), clamp(r.a, 0.0, 0.85)); gl_FragColor = vec4(c, 1.0); }');
    // Tiefenunschaerfe (halbe Aufloesung): Sammeln auf einer Spirale, Proben dahinter nur bis zur doppelten eigenen Unschaerfe.
    F.dof = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform sampler2D bild; uniform vec2 px; uniform float K; uniform float zf; uniform float maxR;'
      + 'float coc(float z){ return clamp(cocz(K, zf, z), 0.0, maxR); }'
      // Feste 32 Proben gleichmaessig auf der Scheibe (Radius ~ Wurzel), ohne Abbruch: v1 mit bis zu 72 Proben und break
      // liess auf Intel-Grafik gelegentlich den Kontext verlieren.
      + 'void main(){ float z0 = tz(vuv); float s0 = coc(z0); vec3 c = texture2D(bild, vuv).rgb; float tot = 1.0; float an = ign(gl_FragCoord.xy) * 6.2832;'
      + ' for (int i = 0; i < 32; i++) { float r = sqrt((float(i) + 0.5) / 32.0) * maxR; vec2 tc = vuv + vec2(cos(an), sin(an)) * px * r; float z = tz(tc); float s = coc(z);'
      + '  if (z > z0) s = clamp(s, 0.0, s0 * 2.0); float m = smoothstep(r - 0.5, r + 0.5, s);'
      + '  c += mix(c / tot, TX(bild, tc).rgb, m); tot += 1.0; an += 2.39996; }'
      + ' gl_FragColor = vec4(c / tot, 1.0); }');
    // Ausgabe auf den Schirm: scharf/unscharf nach Unschaerfekreis, Farbsaum, Vignette, Korn.
    F.aus = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform sampler2D bild; uniform sampler2D weich; uniform float K; uniform float zf; uniform float maxR;'
      + 'uniform float asp; uniform float zeit; uniform float korn; uniform float saum;'
      + 'void main(){ vec2 d = vuv - 0.5; vec2 ca = d * saum;'
      + ' vec3 c = vec3(texture2D(bild, vuv + ca).r, texture2D(bild, vuv).g, texture2D(bild, vuv - ca).b);'
      + ' float cc = clamp(cocz(K, zf, tz(vuv)), 0.0, maxR * 2.0);'
      + ' c = mix(c, texture2D(weich, vuv).rgb, smoothstep(0.8, 2.6, cc));'
      + ' float v = length(d * vec2(asp, 1.0)) / length(vec2(asp, 1.0) * 0.5); c *= 1.0 - 0.24 * pow(v, 2.4);'
      + ' float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); float g = h12(gl_FragCoord.xy + vec2(zeit * 37.0, zeit * 91.0)) - 0.5;'
      + ' c += g * korn * (1.0 - 0.6 * l); gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }');
    // Pruefansicht (VF.fotoDebug): eine Zwischenstufe direkt zeigen ('a' = Alpha, 't' = Tiefe).
    F.zeig = vfFotoProg(gl, VF_FOTO_GLSL + 'uniform sampler2D tx; uniform float art;'
      + 'void main(){ vec4 c = texture2D(tx, vuv); if (art > 1.5) c = vec4(vec3(fract(tz(vuv) / 50.0)), 1.0); else if (art > 0.5) c = vec4(vec3(c.a), 1.0); gl_FragColor = vec4(c.rgb, 1.0); }');
    // Maske der spiegelnden Flaechen: nur Alpha (1 - Spiegelstaerke), Glanz der Textur im Alphakanal.
    {
      const p = gl.createProgram();
      gl.attachShader(p, vfShader(gl, gl.VERTEX_SHADER, 'attribute vec3 p; attribute vec2 uv; uniform mat4 m; varying vec2 vuv; void main(){ vuv = uv; gl_Position = m * vec4(p, 1.0); }'));
      gl.attachShader(p, vfShader(gl, gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 vuv; uniform sampler2D tx; uniform float g;'
        + 'void main(){ float a = vuv.y < -0.5 ? 1.0 : texture2D(tx, vuv).a; gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - clamp(g * a, 0.0, 1.0)); }'));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      F.maske = { p, m: gl.getUniformLocation(p, 'm'), tx: gl.getUniformLocation(p, 'tx'), g: gl.getUniformLocation(p, 'g'),
        ap: gl.getAttribLocation(p, 'p'), auv: gl.getAttribLocation(p, 'uv'), f16: new Float32Array(16) };
    }
    return F;
  }
  function vfFotoTex(gl, w, h, tiefe) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (tiefe) gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = tiefe ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function vfFotoFb(gl, tex, tiefe) {
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (tiefe) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tiefe, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('Foto-Puffer unvollstaendig');
    return { fb, tex };
  }
  // Ueberabtastung: kleine Schirme bis 1,5-fach, grosse nicht ueber ~5 Mio. Pixel.
  // Handy/Tablet (Touch): keine Ueberabtastung, Ultra rechnet dort schon mit bis zu 2-facher Aufloesung (vfMalen).
  function vfFotoFaktor(w, h, touch) { return touch ? 1 : Math.max(1, Math.min(1.5, Math.sqrt(5.0e6 / Math.max(1, w * h)))); }
  // Puffer fuer ein Bild w x h (Leinwand). Liefert F oder null (dann zeichnet vfMalen wie bisher).
  function vfFotoZiel(gl, w, h) {
    if (VF.foto === undefined || (VF.foto && VF.foto.gl !== gl)) {
      try { VF.foto = vfFotoBauen(gl); VF.foto.gl = gl; } catch (e) { VF.foto = null; VF.fotoKaputt = true; log('Virtuell: Fotolook aus (' + e.message + ').', 'info'); }
    }
    const F = VF.foto;
    if (!F) return null;
    if (F.w !== w || F.h !== h) {
      const k = vfFotoFaktor(w, h, navigator.maxTouchPoints > 0), max = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
      const W = Math.min(max, Math.round(w * k)), H = Math.min(max, Math.round(h * k)), hw = Math.max(1, W >> 1), hh = Math.max(1, H >> 1);
      [F.tz, F.S && F.S.tex, F.C && F.C.tex, F.A1 && F.A1.tex, F.A2 && F.A2.tex, F.R1 && F.R1.tex, F.R2 && F.R2.tex, F.D && F.D.tex].forEach((x) => { if (x) gl.deleteTexture(x); });
      [F.S, F.C, F.A1, F.A2, F.R1, F.R2, F.D].forEach((x) => { if (x) gl.deleteFramebuffer(x.fb); });
      try {
        F.tz = vfFotoTex(gl, W, H, true);
        F.S = vfFotoFb(gl, vfFotoTex(gl, W, H), F.tz);
        F.C = vfFotoFb(gl, vfFotoTex(gl, W, H));
        F.A1 = vfFotoFb(gl, vfFotoTex(gl, hw, hh)); F.A2 = vfFotoFb(gl, vfFotoTex(gl, hw, hh));
        F.R1 = vfFotoFb(gl, vfFotoTex(gl, hw, hh)); F.R2 = vfFotoFb(gl, vfFotoTex(gl, hw, hh));
        F.D = vfFotoFb(gl, vfFotoTex(gl, hw, hh));
      } catch (e) { VF.foto = null; VF.fotoKaputt = true; log('Virtuell: Fotolook aus (' + e.message + ').', 'info'); return null; }
      F.w = w; F.h = h; F.W = W; F.H = H; F.hw = hw; F.hh = hh;
    }
    return F;
  }
  // Maske der spiegelnden Flaechen in den Alphakanal von S (nach der Szene, gleicher Tiefenpuffer).
  function vfFotoMaske(gl, F, pv) {
    const FL = VF.flaeche, M = F.maske;
    if (!FL || !FL.strasse) return;
    gl.useProgram(M.p);
    for (let i = 0; i < 16; i++) M.f16[i] = pv[i];
    gl.uniformMatrix4fv(M.m, false, M.f16);
    gl.uniform1i(M.tx, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.enableVertexAttribArray(M.ap); gl.enableVertexAttribArray(M.auv);
    const zeichne = (pu, tx, g, o1, o2) => {
      if (!pu || g <= 0) return;
      gl.polygonOffset(o1, o2);
      gl.uniform1f(M.g, g);
      gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.bindBuffer(gl.ARRAY_BUFFER, pu.b);
      gl.vertexAttribPointer(M.ap, 3, gl.FLOAT, false, 32, 0);
      gl.vertexAttribPointer(M.auv, 2, gl.FLOAT, false, 32, 12);
      gl.drawArrays(gl.TRIANGLES, 0, pu.n);
    };
    const war = { tiefe: gl.isEnabled(gl.DEPTH_TEST), blend: gl.isEnabled(gl.BLEND), func: gl.getParameter(gl.DEPTH_FUNC) };
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.BLEND);
    gl.colorMask(false, false, false, true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    const art = FL.art || {};
    // Boden: in der Szene mit polygonOffset(2, 16) gezeichnet; hier etwas weiter vorn, damit er den eigenen Tiefenwert trifft.
    if (art.art !== 'rasen') zeichne(FL.boden, FL.txBoden, (art.glanz || 0) * VF_FOTO_GLANZ.boden, 1, 8);
    zeichne(FL.strasse, FL.txBahn, VF_FOTO_GLANZ.bahn, -1, -4);
    zeichne(FL.rand, FL.txRand, VF_FOTO_GLANZ.rand, -1, -4);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true); gl.depthMask(true); gl.depthFunc(war.func);
    if (!war.tiefe) gl.disable(gl.DEPTH_TEST); if (war.blend) gl.enable(gl.BLEND);
    gl.disableVertexAttribArray(M.ap); gl.disableVertexAttribArray(M.auv);
  }
  function vfFotoZug(gl, F, P, ziel, w, h, tex, setze) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, ziel ? ziel.fb : null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.p);
    for (let i = 0; i < tex.length; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex[i][1]);
      if (P.u[tex[i][0]]) gl.uniform1i(P.u[tex[i][0]], i);
    }
    setze(P.u);
    gl.bindBuffer(gl.ARRAY_BUFFER, F.quad);
    gl.enableVertexAttribArray(P.a);
    gl.vertexAttribPointer(P.a, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(P.a);
    for (let i = tex.length - 1; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
  }
  // Schaerfe: Abstand zum eigenen Auto entlang der Blickrichtung (Motorhaube: 60 cm voraus).
  function vfFotoFokus(K) {
    const a = K.auge, b = K.blick;
    const fx = -b[2], fy = -b[6], fz = -b[10];   // Blickrichtung = -dritte Zeile des Drehteils
    if (K.haube) return 60 * TRACK_UNITS_PER_CM;
    const d = (VF.x - a[0]) * fx + (2 - a[1]) * fy + (VF.y - a[2]) * fz;
    return Math.max(4, d);
  }
  // Nach der Szene (in F.S): alle Durchgaenge, Ausgabe auf die Leinwand w x h.
  function vfFotoNach(gl, F, w, h) {
    const K = VF.fotoKam;
    if (!K) return;
    // Zustand der Szene merken und am Ende genau so zurueck (die Szene laeuft ohne Rueckseiten-Weglassen).
    const war = { tiefe: gl.isEnabled(gl.DEPTH_TEST), cull: gl.isEnabled(gl.CULL_FACE), blend: gl.isEnabled(gl.BLEND) };
    const zurueck = () => { gl.activeTexture(gl.TEXTURE0); if (war.tiefe) gl.enable(gl.DEPTH_TEST); if (war.cull) gl.enable(gl.CULL_FACE); if (war.blend) gl.enable(gl.BLEND); gl.viewport(0, 0, w, h); };
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    const n = K.nah, f = K.fern, ty = Math.tan(K.fov * Math.PI / 360), tx = ty * F.W / F.H;
    const fpx = F.H / 2 / ty;
    const allg = (u) => { gl.uniform2f(u.nf, n, f); gl.uniform2f(u.tanH, tx, ty); if (u.fr) gl.uniform1f(u.fr, VF_FOTO_SCHAERFE * TRACK_UNITS_PER_CM); if (u.nahScharf) gl.uniform1f(u.nahScharf, K.haube ? 1 : 0); };
    const T = ['tiefe', F.tz];
    // 1. Verdeckung, 2. Spiegelung (halbe Aufloesung), je zweimal weich.
    vfFotoZug(gl, F, F.ao, F.A1, F.hw, F.hh, [T], (u) => { allg(u); gl.uniform2f(u.px, 1 / F.W, 1 / F.H); gl.uniform1f(u.rad, 1.6 * TRACK_UNITS_PER_CM); gl.uniform1f(u.fpx, fpx); });
    const b = K.blick;
    vfFotoZug(gl, F, F.ssr, F.R1, F.hw, F.hh, [T, ['szene', F.S.tex]], (u) => { allg(u); gl.uniform3f(u.oben, b[4], b[5], b[6]); });
    for (const [A, B] of [[F.A1, F.A2], [F.R1, F.R2]]) {
      vfFotoZug(gl, F, F.weich, B, F.hw, F.hh, [T, ['tx', A.tex]], (u) => { allg(u); gl.uniform2f(u.dir, 1.5 / F.hw, 0); });
      vfFotoZug(gl, F, F.weich, A, F.hw, F.hh, [T, ['tx', B.tex]], (u) => { allg(u); gl.uniform2f(u.dir, 0, 1.5 / F.hh); });
    }
    // 3. Zusammensetzen in C.
    vfFotoZug(gl, F, F.misch, F.C, F.W, F.H, [['szene', F.S.tex], ['ao', F.A1.tex], ['refl', F.R1.tex]], (u) => { gl.uniform1f(u.aoK, 0.85); });
    // 4. Tiefenunschaerfe (halbe Aufloesung; Unschaerfekreis dort in halben Pixeln).
    const L = vfFotoLinse(), zf = vfFotoFokus(K);
    const Kf = L.blende * TRACK_UNITS_PER_CM * fpx;   // Pixel des Puffers mal Einheiten
    const maxR = Math.min(28, F.H * 0.018);
    if (Kf > 0) vfFotoZug(gl, F, F.dof, F.D, F.hw, F.hh, [T, ['bild', F.C.tex]], (u) => { allg(u); gl.uniform2f(u.px, 1 / F.hw, 1 / F.hh); gl.uniform1f(u.K, Kf / 2); gl.uniform1f(u.zf, zf); gl.uniform1f(u.maxR, maxR / 2); });
    if (VF.fotoDebug) {
      const dbg = VF.fotoDebug, t = { s: F.S.tex, a: F.S.tex, t: F.S.tex, o: F.A1.tex, r: F.R1.tex, c: F.C.tex, d: F.D.tex }[dbg] || F.C.tex;
      vfFotoZug(gl, F, F.zeig, null, w, h, [T, ['tx', t]], (u) => { allg(u); gl.uniform1f(u.art, dbg === 'a' ? 1 : dbg === 't' ? 2 : 0); });
      zurueck();
      return;
    }
    // 5. Ausgabe.
    vfFotoZug(gl, F, F.aus, null, w, h, [T, ['bild', F.C.tex], ['weich', Kf > 0 ? F.D.tex : F.C.tex]], (u) => {
      allg(u); gl.uniform1f(u.K, Kf); gl.uniform1f(u.zf, zf); gl.uniform1f(u.maxR, Kf > 0 ? maxR : 0);
      gl.uniform1f(u.asp, w / Math.max(1, h)); gl.uniform1f(u.zeit, (performance.now() / 1000) % 100);
      gl.uniform1f(u.korn, 0.018); gl.uniform1f(u.saum, 0.002);
    });
    zurueck();
  }

  // ---- Decke des Zimmers (nur Ultra) ----
  // Weisse Decke auf Wandhoehe, zu den Waenden hin etwas dunkler (wie die Wandecken, vfWandEcke), ueber den Fenstern
  // heller. 6 Zahlen je Ecke wie die Waende (Ort, Farbe), ein Raster aus 12 x 12 Feldern.
  function vfDeckeDaten(pts, art) {
    const K = vfRaumKasten(pts, art);
    if (!K.zimmer) return [];
    const a = [], N = 12, H = K.H, cm = K.cm;
    const hell = (x, z) => {
      const d = Math.min(x - K.x0, K.x1 - x, z - K.z0, K.z1 - z) / cm;
      return 0.80 * (1 - 0.28 * Math.exp(-Math.max(0, d) / 60)) * (0.92 + 0.08 * Math.min(1, d / 200));
    };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const xa = K.x0 + (K.x1 - K.x0) * i / N, xb = K.x0 + (K.x1 - K.x0) * (i + 1) / N;
      const za = K.z0 + (K.z1 - K.z0) * j / N, zb = K.z0 + (K.z1 - K.z0) * (j + 1) / N;
      [[xa, za], [xb, za], [xb, zb], [xa, za], [xb, zb], [xa, zb]].forEach(([x, z]) => { const k = hell(x, z); a.push(x, H, z, k * 0.98, k * 0.97, k * 0.95); });
    }
    return a;
  }
