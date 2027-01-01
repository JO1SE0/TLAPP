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
    this.W = W; this.me = me; this.opp = 1 - me; this.net = new Net(mem);
    this.w = (opt && opt.w) || WEIGHTS; this.plan = null; this.tmp = new Float64Array(16); this.ff = new Float64Array(IN);
    this.gx = W.goals.reduce(function (a, g) { return Math.max(a, Math.abs(g.a[0])); }, 0); var g0 = W.goals[0]; this.gh = Math.abs(g0.a[1] - g0.b[1]) / 2;
    this.useNet = !(opt && opt.noNet); this.pend = []; this.eN = 20; this.eM = 20; this.ax = 0; this.ay = 0; this.still = 0; this.shake = 0;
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
      case 5: { // el rival «de manual»: si la tiene a mano remata, si no la corta
        var i = 4 + p * 4, d = Math.hypot(s[0] - s[i], s[1] - s[i + 1]); return d < 75 ? this.hit(s, p, at, s[9 - p * 4] > 0 ? -this.gh * 0.55 : this.gh * 0.55, 0) : this.meet(s, p);
      }
      default: { // la copia de cómo juega: sirve para lo inmediato; más allá, la jugada de manual
        if (t >= 27) return this.act(s, p, MAN, t);
        var o = this.net.run(this.net.see(s, p, this.ff)), b = 0; for (var j = 1; j < 9; j++) if (o[j] > o[b]) b = j; if (p) b = MIRX[b]; return b | (o[9] > 0.45 ? KICK : 0);
      }
    }
  };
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
    L.push(MEET, { k: 4, f: 0.22, n: 'arco' }, { k: 4, f: 0.42, n: 'tapar' }, { k: 4, f: 0.65, n: 'marcar' });
    for (y = 0; y < 9; y++) L.push({ k: 0, d: y, n: 9, then: MAN });
    for (y = 1; y < 9; y += 1) if (Math.hypot(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 40) L.push({ k: 0, d: y | KICK, n: 2, then: MAN });
    return L;
  };
  /**
   * Cada decisión anota dónde cree que vas a estar en 18 cuadros, según tu copia y según el
   * manual, y después mira quién acertó. De ahí sale cuánto le cree a cada una.
   */
  Brain.prototype.check = function (s, tick) {
    var j = 8 - this.me * 4, P = this.pend, e, k, self = this;
    while (P.length && P[0].t <= tick) { k = P.shift(); if (k.t < tick - 3) continue; e = Math.min(80, Math.hypot(k.nx - s[j], k.ny - s[j + 1])); this.eN += (e - this.eN) * 0.01; e = Math.min(80, Math.hypot(k.mx - s[j], k.my - s[j + 1])); this.eM += (e - this.eM) * 0.01; }
    if (this.net.n < 600 || !this.plan) return;
    var far = function (op) { var q = self.tmp, t, a = 0, b = 0, m = self.me; q.set(s); for (t = 0; t < 18; t++) { if (t % 3 === 0) { a = self.act(q, m, self.plan, t); b = self.act(q, self.opp, op, t); } if (m) Sim.step(self.W, q, b & 15, 0, a & 15, 0); else Sim.step(self.W, q, a & 15, 0, b & 15, 0); } return [q[j], q[j + 1]]; };
    var n = far(NET), m = far(MAN); P.push({ t: tick + 18, nx: n[0], ny: n[1], mx: m[0], my: m[1] });
  };
  Brain.prototype.trust = function () { if (!this.useNet || this.net.n < 900) return 0; var g = (this.eM - this.eN) / this.eM; return Math.max(0, Math.min(0.85, g * 1.8)); };
  /** Decide. `s` es el estado visto; devuelve dirección | patada. */
  Brain.prototype.think = function (s) {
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
    this.plan = best; this.score = bv; return this.act(s, this.me, best, 0);
  };
  var WEIGHTS = [1.1, 0.7, 0.55, 0.9, 0.5, 0.35, 0.25, 9, 3];
  /* Reflejos de cada nivel: cada cuántos cuadros decide, con cuánto atraso ve y cada cuánto se equivoca. */
  var LEVELS = [
    { id: 'facil', every: 14, see: 22, err: 0.24 },
    { id: 'medio', every: 10, see: 15, err: 0.13 },
    { id: 'dificil', every: 8, see: 9, err: 0.06 },
    { id: 'pro', every: 6, see: 5, err: 0.02 },
    { id: 'imbatible', every: 4, see: 0, err: 0 }
  ];
  var api = { LEVELS: LEVELS, Brain: Brain, Net: Net, WEIGHTS: WEIGHTS, aim: aim, KICK: KICK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HXBot = api;
})(typeof window !== 'undefined' ? window : this);
