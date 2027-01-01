/*
 * El cerebro del bot de entrenamiento (x1).
 *
 * Cada pocos cuadros imagina unas treinta jugadas (pegarle a cada palo, a la
 * pared, arrancar en carrera y rematar, gambetear, cortar, tapar el arco…), las
 * juega en el simulador contra un modelo de VOS y se queda con la mejor.
 *
 * Aprende de dos maneras: una red chica copia cómo te movés y cuándo pateás, y
 * esa copia es la que usa para adelantarse; y guarda qué tan seguido acierta.
 */
(function (root) {
  'use strict';
  var Sim = typeof module !== 'undefined' && module.exports ? require('./bot-sim.js') : root.HXSim;
  var BASE = typeof module !== 'undefined' && module.exports ? require('./bot-base.js') : root.HXBotBase;
  var DX = Sim.DX, DY = Sim.DY;
  var HID = 20, IN = 17, OUT = 10;

  /* ── La red que aprende al rival ─────────────────────────────────────────── */
  function Net(mem) {
    this.n = 0; this.acc = 0.2;
    var k, a = this.a = new Float64Array(IN * HID), b = this.b = new Float64Array(HID * OUT);
    var sd = 7, rnd = function () { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - 0.5; };
    for (k = 0; k < a.length; k++) a[k] = rnd() * 0.8; for (k = 0; k < b.length; k++) b[k] = rnd() * 0.1;
    if (mem && mem.a && mem.a.length === a.length && mem.b && mem.b.length === b.length) {
      var fin = function (v) { return typeof v === 'number' && isFinite(v) ? Math.max(-20, Math.min(20, v)) : 0; };
      for (k = 0; k < a.length; k++) a[k] = fin(mem.a[k]); for (k = 0; k < b.length; k++) b[k] = fin(mem.b[k]);
      this.n = Math.max(0, Math.min(1e9, +mem.n || 0)); this.acc = Math.max(0, Math.min(1, +mem.acc || 0));
    }
    this.h = new Float64Array(HID); this.o = new Float64Array(OUT); this.f = new Float64Array(IN); this.buf = [];
  }
  /** Lo que ve un jugador, siempre como si atacara a la derecha. */
  Net.prototype.see = function (s, p, out) {
    var g = p ? -1 : 1, i = 4 + p * 4, j = 8 - p * 4, dx = (s[0] - s[i]) * g, dy = s[1] - s[i + 1], d = Math.sqrt(dx * dx + dy * dy) || 1;
    out[0] = s[0] * g / 300; out[1] = s[1] / 150; out[2] = s[2] * g / 5; out[3] = s[3] / 5; out[4] = s[i] * g / 300; out[5] = s[i + 1] / 150; out[6] = s[i + 2] * g / 2.5; out[7] = s[i + 3] / 2.5;
    out[8] = s[j] * g / 300; out[9] = s[j + 1] / 150; out[10] = s[j + 2] * g / 2.5; out[11] = s[j + 3] / 2.5; out[12] = dx / d; out[13] = dy / d; out[14] = Math.min(2, d / 120); out[15] = d < 30 ? 1 : 0; out[16] = 1;
    return out;
  };
  Net.prototype.run = function (f) {
    var h = this.h, o = this.o, a = this.a, b = this.b, i, j, v, m = -1e9, t = 0;
    for (j = 0; j < HID; j++) { v = 0; for (i = 0; i < IN; i++) v += a[j * IN + i] * f[i]; h[j] = Math.tanh(v); }
    for (j = 0; j < OUT; j++) { v = 0; for (i = 0; i < HID; i++) v += b[j * HID + i] * h[i]; o[j] = v; }
    for (j = 0; j < 9; j++) if (o[j] > m) m = o[j];
    for (j = 0; j < 9; j++) { o[j] = Math.exp(o[j] - m); t += o[j]; } for (j = 0; j < 9; j++) o[j] /= t;
    o[9] = 1 / (1 + Math.exp(-o[9])); return o;
  };
  Net.prototype.fit = function (f, dir, kick, lr) {
    var o = this.run(f), h = this.h, a = this.a, b = this.b, i, j, e, g = new Float64Array(HID);
    for (j = 0; j < OUT; j++) { e = (j < 9 ? (j === dir ? 1 : 0) - o[j] : (kick ? 1 : 0) - o[9]) * lr; for (i = 0; i < HID; i++) { g[i] += e * b[j * HID + i]; b[j * HID + i] += e * h[i]; } }
    for (j = 0; j < HID; j++) { e = g[j] * (1 - h[j] * h[j]); for (i = 0; i < IN; i++) a[j * IN + i] += e * f[i]; }
  };
  var MIRX = [0, 5, 4, 3, 2, 1, 8, 7, 6], MIRY = [0, 1, 8, 7, 6, 5, 4, 3, 2], NEG = [1, 3, 5, 7, 9, 11, 13];
  Net.prototype.learn = function (s, p, dir, kick) {
    var f = this.see(s, p, new Float32Array(IN)), d = p ? MIRX[dir] : dir, o = this.run(f), best = 0, i, r;
    for (i = 1; i < 9; i++) if (o[i] > o[best]) best = i;
    this.acc += ((best === d ? 1 : 0) - this.acc) * 0.004; this.n++;
    this.buf[this.n % 6000] = [f, d, kick];
    this.fit(f, d, kick, 0.02);
    for (i = 0; i < 6; i++) {
      r = this.buf[Math.floor(Math.random() * this.buf.length)]; if (!r) continue;
      if (Math.random() < 0.5) this.fit(r[0], r[1], r[2], 0.02);
      else { var m = Float32Array.from(r[0]); for (var k = 0; k < NEG.length; k++) m[NEG[k]] = -m[NEG[k]]; this.fit(m, MIRY[r[1]], r[2], 0.02); }
    }
  };
  Net.prototype.save = function () { var c = function (x) { return Array.from(x, function (v) { return Math.round(v * 1e4) / 1e4; }); }; return { v: 1, n: this.n, acc: Math.round(this.acc * 1000) / 1000, a: c(this.a), b: c(this.b) }; };

  /* ── Jugadas ──────────────────────────────────────────────────────────────── */
  function aim(dx, dy) { if (dx * dx + dy * dy < 1.2) return 0; var a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)); return (a + 8) % 8 + 1; }
  function go(s, i, x, y, br) { return aim(x - s[i] - s[i + 2] * br, y - s[i + 1] - s[i + 3] * br); }
  var KICK = 16;

  function Brain(W, me, mem, opt) {
    this.W = W; this.me = me; this.opp = 1 - me; this.net = new Net(mem || BASE); this.base = new Net(BASE); // arranca sabiendo cómo juega gente buena
    this.w = (opt && opt.w) || WEIGHTS; this.plan = null; this.tmp = new Float64Array(16); this.ff = new Float64Array(IN);
    this.gx = W.goals.reduce(function (a, g) { return Math.max(a, Math.abs(g.a[0])); }, 0); var g0 = W.goals[0]; this.gh = Math.abs(g0.a[1] - g0.b[1]) / 2;
    this.useBase = !(opt && opt.noBase); this.useNet = !(opt && opt.noNet); this.pend = []; this.eN = 20; this.eM = 20; this.ax = 0; this.ay = 0; this.still = 0; this.shake = 0; this.macro = null; this.rf = opt && opt.rf != null ? opt.rf : 1;
    this.top = 170; var t = 1e9; W.P[0].forEach(function (p) { if (Math.abs(p[1]) > 0.9) t = Math.min(t, Math.abs(p[2])); }); if (t < 1e9) this.top = t;
  }
  /** Cortar: ir a donde la pelota va a estar cuando llegue. */
  Brain.prototype.meet = function (s, p) {
    var i = 4 + p * 4, k = 1, x = s[0], y = s[1], R = this.W.pr + this.W.br, lim = this.top - this.W.br;
    for (var t = 4; t <= 72; t += 4) {
      k = (1 - Math.pow(this.W.bd, t)) / (1 - this.W.bd); x = s[0] + s[2] * k; y = s[1] + s[3] * k; if (y > lim) y = 2 * lim - y; if (y < -lim) y = -2 * lim - y;
      if (Math.hypot(x - s[i] - s[i + 2] * 10, y - s[i + 1] - s[i + 3] * 10) - R < 2.3 * t) break;
    }
    var gx = p ? this.gx : -this.gx, dx = x - gx, dy = y, l = Math.hypot(dx, dy) || 1; // llega del lado de su arco
    return go(s, i, x - dx / l * (R - 5), y - dy / l * (R - 5), 9);
  };
  /** Pegarle hacia (ax, ay); `push` = llevarla sin patear hasta estar a esa distancia del punto. */
  Brain.prototype.hit = function (s, p, ax, ay, push) {
    var i = 4 + p * 4, W = this.W, R = W.pr + W.br, KS = W.ks * W.bm;
    var d0 = Math.hypot(s[0] - s[i], s[1] - s[i + 1]), tt = Math.max(0, Math.min(40, (d0 - R) / 2.4)), k = (1 - Math.pow(W.bd, tt)) / (1 - W.bd);
    var bx = s[0] + s[2] * k, by = s[1] + s[3] * k, lim = this.top - W.br; if (by > lim) by = 2 * lim - by; if (by < -lim) by = -2 * lim - by;
    var ux = ax - bx, uy = ay - by, l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
    var c = (s[2] * -uy + s[3] * ux) / KS; c = Math.max(-0.8, Math.min(0.8, c)); var q = Math.sqrt(1 - c * c);
    var nx = ux * q + uy * c, ny = uy * q - ux * c; // dirección del golpe, compensando lo que ya trae
    var far = Math.hypot(ax - s[0], ay - s[1]), kick = 0;
    if (d0 - R < 3.9 && (!push || far < push)) {
      var hx = (s[0] - s[i]) / d0, hy = (s[1] - s[i + 1]) / d0, vx = s[2] + hx * KS, vy = s[3] + hy * KS, sp = Math.hypot(vx, vy) || 1;
      var miss = Math.abs((ax - s[0]) * vy - (ay - s[1]) * vx) / sp; if ((ax - s[0]) * vx + (ay - s[1]) * vy > 0 && miss < Math.max(7, far * 0.045)) kick = KICK;
    }
    var mx = bx - s[i], my = by - s[i + 1], dot = mx * nx + my * ny, side = mx * -ny + my * nx, x, y;
    if (dot < R * 0.6) { var sg = side > 0 ? -1 : 1; x = bx - nx * R * 1.35 - -ny * 0 + -ny * sg * R * 1.25; y = by - ny * R * 1.35 + nx * sg * R * 1.25; if (dot < -R * 0.4) { x = bx + -ny * sg * R * 1.5 - nx * 6; y = by + nx * sg * R * 1.5 - ny * 6; } }
    else { var cl = Math.abs(side) > 5 ? R + 4 : R - 9; x = bx - nx * cl; y = by - ny * cl; }
    return go(s, i, x, y, dot < R * 0.6 ? 7 : Math.abs(side) > 5 ? 6 : 1) | kick;
  };
  Brain.prototype.act = function (s, p, pl, t) {
    var at = p ? -this.gx : this.gx;
    switch (pl.k) {
      case 0: return t < pl.n ? pl.d : this.act(s, p, pl.then || MEET, t);
      case 1: return this.hit(s, p, pl.x, pl.y, 0);
      case 2: return this.hit(s, p, pl.x, pl.y, pl.r);
      case 3: return this.meet(s, p);
      case 4: { var x = -at + (s[0] + s[2] * 8 + at) * pl.f, y = (s[1] + s[3] * 8) * (pl.f * 0.9 + 0.06); return go(s, 4 + p * 4, x, y, 14); }
      case 10: { // cuerpear: el cuerpo entre el rival y la pelota, llevándola para el lado que conviene
        var e = 4 + p * 4, f = 8 - p * 4, ox = s[f] + s[f + 2] * 6 - s[0], oy = s[f + 1] + s[f + 3] * 6 - s[1], ol = Math.hypot(ox, oy) || 1, far1 = Math.max(0, Math.min(1, (150 - ol) / 80));
        var ux1 = ox / ol * (0.45 + far1 * 0.5) - pl.x, uy1 = oy / ol * (0.45 + far1 * 0.5) - pl.y, ul = Math.hypot(ux1, uy1) || 1, rr = this.W.pr + this.W.br - 3;
        return go(s, e, s[0] + s[2] * 4 + ux1 / ul * rr, s[1] + s[3] * 4 + uy1 / ul * rr, 3);
      }
      case 7: { // ponerse al costado de la pelota, casi derecho contra la pared, sin dejar de avanzar
        var q = 4 + p * 4, sg = p ? -1 : 1, wl = s[1] > 0 ? 1 : -1, RR = this.W.pr + this.W.br + 1, hx = s[0] + s[2] * 7 - pl.c * RR * sg, hy = s[1] + s[3] * 7 - pl.s * RR * wl;
        return aim(hx - s[q] - s[q + 2] * 7 + s[2] * 2, hy - s[q + 1] - s[q + 3] * 7);
      }
      case 5: { // el rival «de manual»: si la tiene a mano remata, si no la corta
        var i = 4 + p * 4, d = Math.hypot(s[0] - s[i], s[1] - s[i + 1]); return d < 75 ? this.hit(s, p, at, s[9 - p * 4] > 0 ? -this.gh * 0.55 : this.gh * 0.55, 0) : this.meet(s, p);
      }
      case 8: return this.copy(this.base, s, p); // como lo haría un jugador bueno
      default: { // la copia de cómo juega: sirve para lo inmediato; más allá, la jugada de manual
        if (t >= 27) return this.act(s, p, MAN, t);
        return this.copy(this.net, s, p);
      }
    }
  };
  Brain.prototype.copy = function (net, s, p) { var o = net.run(net.see(s, p, this.ff)), b = 0, j; for (j = 1; j < 9; j++) if (o[j] > o[b]) b = j; if (p) b = MIRX[b]; return b | (o[9] > 0.45 ? KICK : 0); };
  var SETS = [70, 78, 86].map(function (d) { return { k: 7, c: Math.cos(d * Math.PI / 180), s: Math.sin(d * Math.PI / 180), n: 'acomodar' }; });
  var KEEP = { k: 4, f: 0.3 };
  var MEET = { k: 3 }, MAN = { k: 5 }, NET = { k: 9 };
  Brain.prototype.value = function (s) {
    var w = this.w, m = this.me, g = m ? -1 : 1, i = 4 + m * 4, j = 8 - m * 4, gx = this.gx, bx = s[0] * g, by = s[1];
    var dm = Math.hypot(s[0] + s[2] * 8 - s[i], s[1] + s[3] * 8 - s[i + 1]), dr = Math.hypot(s[0] + s[2] * 8 - s[j], s[1] + s[3] * 8 - s[j + 1]);
    var mx = s[i] * g, rx = s[j] * g, v = w[0] * bx / gx + w[1] * s[2] * g / 6 + w[2] * (dr - dm) / 100;
    // quién tapa a quién: distancia del jugador a la línea pelota–arco
    var cov = function (px, py, ax) { var dx = ax - bx, dy = -by, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - bx) * dx + (py - by) * dy) / l)); return Math.hypot(px - bx - dx * t, py - by - dy * t); };
    v -= w[3] * Math.min(1, cov(mx, s[i + 1], -gx) / 110) * (1 - bx / gx) * 0.5; v += w[4] * Math.min(1, cov(rx, s[j + 1], gx) / 110) * (1 + bx / gx) * 0.5;
    if (mx > bx) v -= w[5] * Math.min(1, (mx - bx) / 60); // quedar del lado de afuera
    v -= w[6] * Math.abs(by) / this.top * (bx > 0 ? 1 : -0.6);
    // Con la pelota en los pies y el cuerpo entre ella y el rival: eso es tenerla de verdad.
    if (dm < 30 && dr < 130) { var qx = rx - bx, qy = s[j + 1] - by, ql = Math.hypot(qx, qy) || 1, cx = mx - bx, cy = s[i + 1] - by, cl = Math.hypot(cx, cy) || 1; v += (this.w[10] || 0) * Math.max(-0.3, (qx * cx + qy * cy) / (ql * cl)); }
    // Pegada a la pared y con el cuerpo puesto: desde ahí sale el rifle.
    if (this.rf && dm < 32 && dr > 45 && this.top - this.W.br - Math.abs(by) < 20 && (by - s[i + 1]) * (by > 0 ? 1 : -1) > 12 && mx < bx && bx > -gx * 0.35 && bx < gx * 0.8) v += this.w[9] || 0;
    return v * 100;
  };
  Brain.prototype.roll = function (s0, pl, op, N) {
    var s = this.tmp, W = this.W, m = this.me, a = 0, b = 0, t, r; s.set(s0);
    for (t = 0; t < N; t++) {
      if (t % 3 === 0) a = this.act(s, m, pl, t); if (t % 3 === 1 || !t) b = this.act(s, this.opp, op, t);
      // entre decisión y decisión, soltar la patada: HaxBall pide apretar de nuevo
      var ak = a >> 4 && t % 3 !== 2 ? 1 : 0, bk = b >> 4 && t % 3 !== 0 ? 1 : 0;
      r = m ? Sim.step(W, s, b & 15, bk, a & 15, ak) : Sim.step(W, s, a & 15, ak, b & 15, bk);
      if (r) return (r - 1 === m ? 1 : -1) * (this.w[7] * 100 - t * 2);
    }
    return this.value(s);
  };
  Brain.prototype.plans = function (s) {
    var g = this.me ? -1 : 1, gx = this.gx * g, h = this.gh, L = [], far = this.top - this.W.br, y;
    for (y = -0.78; y < 0.8; y += 0.39) L.push({ k: 1, x: gx, y: h * y, n: 'remate' });
    L.push({ k: 1, x: gx, y: 2 * far - h * 0.3, n: 'pared' }, { k: 1, x: gx, y: -2 * far + h * 0.3, n: 'pared' }, { k: 1, x: gx, y: 2 * far + h * 0.4, n: 'pared' }, { k: 1, x: gx, y: -2 * far - h * 0.4, n: 'pared' });
    L.push({ k: 2, x: gx, y: h * 0.6, r: 260, n: 'rifle' }, { k: 2, x: gx, y: -h * 0.6, r: 260, n: 'rifle' }, { k: 2, x: gx, y: h * 0.7, r: 170, n: 'rifle' }, { k: 2, x: gx, y: -h * 0.7, r: 170, n: 'rifle' }, { k: 2, x: gx, y: 0, r: 120, n: 'llevar' });
    L.push({ k: 2, x: s[0] + 90 * g, y: s[1] + 110, r: 1, n: 'gambeta' }, { k: 2, x: s[0] + 90 * g, y: s[1] - 110, r: 1, n: 'gambeta' }, { k: 1, x: s[0] + 60 * g, y: far, n: 'pique' }, { k: 1, x: s[0] + 60 * g, y: -far, n: 'pique' });
    // Acomodarla contra la pared para el rifle: la aprieta ahí mientras avanza.
    var wy = s[1] > 0 ? 1 : -1; if (this.rf && far - Math.abs(s[1]) < 90 && s[0] * g > -150) L.push({ k: 2, x: s[0] + 40 * g, y: wy * (far + 75), r: 1, n: 'a la pared' });
    if (Math.hypot(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 70) { L.push({ k: 10, x: g * 0.9, y: 0, n: 'cuerpear' }, { k: 10, x: g * 0.5, y: 0.75, n: 'cuerpear' }, { k: 10, x: g * 0.5, y: -0.75, n: 'cuerpear' }, { k: 10, x: -g * 0.2, y: s[1] > 0 ? -0.8 : 0.8, n: 'cuerpear' }); }
    if (this.useBase) L.push({ k: 8, n: 'de jugador' });
    L.push(MEET, { k: 4, f: 0.22, n: 'arco' }, { k: 4, f: 0.42, n: 'tapar' }, { k: 4, f: 0.65, n: 'marcar' });
    for (y = 0; y < 9; y++) L.push({ k: 0, d: y, n: 9, then: MAN });
    for (y = 1; y < 9; y += 1) if (Math.hypot(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 40) L.push({ k: 0, d: y | KICK, n: 2, then: MAN });
    return L;
  };
  /*
   * El rifle: dos patadas seguidas contra la pared. La primera la hace rebotar, el bot se
   * inclina y en cuanto vuelve le pega de nuevo: las dos fuerzas se suman y la pelota sale
   * más rápido que con cualquier patada sola. La inclinación y el momento de la segunda
   * deciden si va por la línea o sube al otro palo.
   *
   * Prueba todas las inclinaciones y los momentos, cuadro por cuadro, y se queda con la que
   * mejor termina. Devuelve la lista de teclas o null.
   */
  Brain.prototype.rifle = function (s0, floor) {
    var W = this.W, m = this.me, i = 4 + m * 4, R = W.pr + W.br, g = m ? -1 : 1, lim = this.top - W.br, side = s0[1] > 0 ? 1 : -1, gx = this.gx * g, self = this;
    if (lim - Math.abs(s0[1]) > 34 || Math.hypot(s0[0] - s0[i], s0[1] - s0[i + 1]) - R >= 3.9 || (s0[1] - s0[i + 1]) * side < R * 0.5) return null;
    var best = null, bv = floor, a = new Float64Array(16), b = new Float64Array(16), d0, d, t, q, v, res;
    var go1 = function (z, da, ka, op) { return m ? Sim.step(W, z, op & 15, op >> 4, da, ka) : Sim.step(W, z, da, ka, op & 15, op >> 4); };
    for (d0 = 0; d0 < 9; d0++) for (d = 0; d < 9; d++) {
      if (DX[d] * g < -0.1) continue;
      a.set(s0); a[12 + m * 2] = a[13 + m * 2] = 0; var op = 0;
      for (t = 0; t < 27; t++) {
        if (t % 3 === 0) op = self.act(a, self.opp, MAN, t) & 15;
        if (t > 2 && Math.hypot(a[0] - a[i], a[1] - a[i + 1]) - R < 4) {
          // ¿esta segunda patada va al arco? si no, ni se simula
          var l = Math.hypot(a[0] - a[i], a[1] - a[i + 1]), vx = a[2] + (a[0] - a[i]) / l * W.ks * W.bm, vy = a[3] + (a[1] - a[i + 1]) / l * W.ks * W.bm;
          if (vx * g > 7 && Math.hypot(vx, vy) > 9) {
            var y = a[1] + vy / vx * (gx - a[0]); while (Math.abs(y) > lim) y = (y > 0 ? 2 : -2) * lim - y;
            if (Math.abs(y) < this.gh - 4) {
              b.set(a); res = go1(b, d, 1, op); for (q = 1; q < 62 && !res; q++) { if (q % 3 === 0) op = self.act(b, self.opp, MAN, q); res = go1(b, 0, 0, op); }
              v = res ? (res - 1 === m ? 1 : -1) * (this.w[7] * 100 - (t + q) * 2) : this.value(b);
              if (v > bv) { bv = v; best = { d0: d0, d: d, t: t, v: v }; }
            }
          }
        }
        if (go1(a, t ? d : d0, t ? 0 : 1, op)) break;
      }
    }
    if (!best) return null;
    b.set(s0); b[12 + m * 2] = b[13 + m * 2] = 0; res = 0; op = 0;
    for (q = 0; q < 75 && !res; q++) { if (q % 3 === 0) op = self.act(b, self.opp, KEEP, q); res = go1(b, q > best.t + 2 ? 0 : q ? best.d : best.d0, q === 0 || q === best.t ? 1 : 0, op); }
    best.v = best.v * 0.65 + (res ? (res - 1 === m ? 1 : -1) * (this.w[7] * 100 - q * 2) : this.value(b)) * 0.35; if (best.v <= floor) return null;
    var L = []; for (t = 0; t <= best.t; t++) L.push((t ? best.d : best.d0) | (t === 0 || t === best.t ? KICK : 0)); L.push(best.d, best.d); L.v = best.v; return L;
  };
  /** ¿Vale la pena acomodarse para un rifle? Imagina el acomode y, cuando queda a tiro, el rifle. */
  Brain.prototype.setup = function (s0, floor) {
    var W = this.W, m = this.me, g = m ? -1 : 1, i = 4 + m * 4, R = W.pr + W.br, lim = this.top - W.br, x = s0[0] * g, best = null, bv = floor, k, t, M, a, b, res, near, z = new Float64Array(16);
    if (lim - Math.abs(s0[1]) > 60 || x < -140 || x > 210 || Math.hypot(s0[0] - s0[i], s0[1] - s0[i + 1]) > 95) return null;
    for (k = 0; k < SETS.length; k++) {
      z.set(s0); near = 0; a = b = 0;
      for (t = 0; t < 33; t++) {
        if (t % 3 === 0) { a = this.act(z, m, SETS[k], t) & 15; b = this.act(z, this.opp, MAN, t); }
        res = m ? Sim.step(W, z, b & 15, b >> 4, a, 0) : Sim.step(W, z, a, 0, b & 15, b >> 4); if (res) break;
        if (t % 4 === 3 && near < 3 && Math.hypot(z[0] - z[i], z[1] - z[i + 1]) - R < 3.9) { M = this.rifle(z, bv + t * 2); if (M || (z[1] - z[i + 1]) * z[1] > 0) near++; if (M) { bv = M.v - t * 2; best = SETS[k]; } }
      }
    }
    return best && { plan: best, v: bv };
  };
  /** Con un rifle en marcha, la tecla de este cuadro; si no, -1. */
  Brain.prototype.next = function () { if (!this.macro) return -1; var k = this.macro.shift(); if (!this.macro.length) this.macro = null; return k; };

  /**
   * Cada decisión anota dónde cree que vas a estar en 18 cuadros, según tu copia y según el
   * manual, y después mira quién acertó. De ahí sale cuánto le cree a cada una.
   */
  Brain.prototype.check = function (s, tick) {
    var j = 8 - this.me * 4, P = this.pend, e, k, self = this;
    while (P.length && P[0].t <= tick) { k = P.shift(); if (k.t < tick - 3) continue; e = Math.min(80, Math.hypot(k.nx - s[j], k.ny - s[j + 1])); this.eN += (e - this.eN) * 0.01; e = Math.min(80, Math.hypot(k.mx - s[j], k.my - s[j + 1])); this.eM += (e - this.eM) * 0.01; }
    if (!this.useNet || !this.plan) return;
    var far = function (op) { var q = self.tmp, t, a = 0, b = 0, m = self.me; q.set(s); for (t = 0; t < 18; t++) { if (t % 3 === 0) { a = self.act(q, m, self.plan, t); b = self.act(q, self.opp, op, t); } if (m) Sim.step(self.W, q, b & 15, 0, a & 15, 0); else Sim.step(self.W, q, a & 15, 0, b & 15, 0); } return [q[j], q[j + 1]]; };
    var n = far(NET), m = far(MAN); P.push({ t: tick + 18, nx: n[0], ny: n[1], mx: m[0], my: m[1] });
  };
  Brain.prototype.trust = function () { if (!this.useNet) return 0; var g = (this.eM - this.eN) / this.eM; return Math.max(0, Math.min(0.85, g * 1.8)); };
  /** Decide. `s` es el estado visto; devuelve dirección | patada. */
  Brain.prototype.think = function (s, now, held) {
    this.macro = null;
    var L = this.plans(s), best = null, bv = -1e18, trust = this.trust(), i, v, top = [];
    if (this.plan) L.push(this.plan);
    // Pelota trabada (los dos empujando contra la pared): suelta y entra por otro lado.
    if (Math.hypot(s[0] - this.ax, s[1] - this.ay) > 14) { this.ax = s[0]; this.ay = s[1]; this.still = 0; } else this.still++;
    if (this.still > 42 && Math.hypot(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 60) { this.still = 0; this.shake = 7; this.sd = 1 + Math.floor(Math.random() * 8); }
    if (this.shake > 0) { this.shake--; this.plan = null; return this.shake > 2 ? this.sd : (this.sd + 3) % 8 + 1 | KICK; }
    for (i = 0; i < L.length; i++) { v = this.roll(s, L[i], MAN, 78); if (L[i] === this.plan) v += this.w[8]; top.push([v, L[i]]); }
    top.sort(function (a, b) { return b[0] - a[0]; });
    for (i = 0; i < Math.min(12, top.length); i++) { // las mejores se prueban también contra tu copia y contra alguien que espera
      v = top[i][0]; var u = this.roll(s, top[i][1], { k: 4, f: 0.3 }, 60), z = trust ? this.roll(s, top[i][1], NET, 78) : 0;
      v = (v * 0.65 + u * 0.35) * (1 - trust) + z * trust; if (v > bv) { bv = v; best = top[i][1]; }
    }
    if (this.rf && !held && Math.random() < this.rf) {
      // El rifle es cosa de dedos: se ejecuta sobre lo que tiene en los pies, no sobre lo que vio tarde.
      var z = now || s; if (now && now !== s) { z = Float64Array.from(now); var j = 8 - this.me * 4; for (i = 0; i < 4; i++) z[j + i] = s[j + i]; }
      var M = this.rifle(z, bv); if (M) { this.macro = M; this.rifles = (this.rifles || 0) + 1; this.plan = null; this.score = M.v; return this.next(); }
      var P = this.setup(z, bv); if (P) { this.plan = P.plan; this.score = P.v; this.sets = (this.sets || 0) + 1; return this.act(z, this.me, P.plan, 0); }
    }
    this.plan = best; this.score = bv; return this.act(s, this.me, best, 0);
  };
  var WEIGHTS = [1.1, 0.7, 0.55, 0.9, 0.5, 0.35, 0.25, 9, 3, 0.5, 0.45];
  /* Reflejos de cada nivel: cada cuántos cuadros decide, con cuánto atraso ve y cada cuánto se equivoca. */
  var LEVELS = [
    { id: 'facil', every: 14, see: 22, err: 0.24, rf: 0 },
    { id: 'medio', every: 10, see: 15, err: 0.13, rf: 0.25 },
    { id: 'dificil', every: 8, see: 9, err: 0.06, rf: 0.6 },
    { id: 'pro', every: 6, see: 5, err: 0.02, rf: 0.9 },
    { id: 'imbatible', every: 4, see: 0, err: 0, rf: 1 }
  ];
  var api = { LEVELS: LEVELS, Brain: Brain, Net: Net, WEIGHTS: WEIGHTS, aim: aim, KICK: KICK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HXBot = api;
})(typeof window !== 'undefined' ? window : this);
