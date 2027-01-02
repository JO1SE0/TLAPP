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
  var VALUE = typeof module !== 'undefined' && module.exports ? require('./bot-value.js') : root.HXValue;
  var DRILLS = typeof module !== 'undefined' && module.exports ? require('./bot-rifles.js') : root.HXRifles;
  var WA = typeof module !== 'undefined' && module.exports ? require('./bot-wasm.js') : root.HXWasm;
  if (WA) WA.ready();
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
/* Cuentas que se hacen millones de veces por segundo: sin funciones lentas. */
  function hyp(x, y) { return Math.sqrt(x * x + y * y); }
  function powers(b) { var T = new Float64Array(257), i; for (i = 0; i < 257; i++) T[i] = Math.pow(b, i); return function (t) { if (t >= 256) return 0; var k = t | 0; return k === t ? T[k] : T[k] + (T[k + 1] - T[k]) * (t - k); }; }
  /** La dirección de las 8 que más se parece. */
  function aim(dx, dy) {
    if (dx * dx + dy * dy < 1.2) return 0; var x = dx < 0 ? -dx : dx, y = dy < 0 ? -dy : dy;
    if (y < x * 0.41421356) return dx > 0 ? 1 : 5; if (x < y * 0.41421356) return dy > 0 ? 3 : 7;
    return dx > 0 ? (dy > 0 ? 2 : 8) : (dy > 0 ? 4 : 6);
  }
  function go(s, i, x, y, br) { return aim(x - s[i] - s[i + 2] * br, y - s[i + 1] - s[i + 3] * br); }
  /*
   * El jugador del gimnasio: dos redes que aprendieron solas, jugando millones de jugadas contra
   * sí mismas, contra sus versiones viejas y contra la copia de personas. Una dice qué tecla
   * apretar y la otra cuánto vale cada situación.
   */
  var STAR = typeof module !== 'undefined' && module.exports ? (function () { try { return require('./bot-star.js'); } catch (e) { return null; } })() : root.HXStar || null;
  var UNZ = null;
  function unstar(v) {
    if (!v) return null;
    var one = function (o) { var t = atob(o.w), I = new Int16Array(t.length / 2), i, at = 0, S = [40 * 128, 128, 128 * 64, 64, 640, 10], out = []; for (i = 0; i < I.length; i++) { I[i] = t.charCodeAt(i * 2) | t.charCodeAt(i * 2 + 1) << 8; } S.forEach(function (n, k) { var a = new Float64Array(n), j; for (j = 0; j < n; j++) a[j] = I[at + j] * o.m[k]; at += n; out.push(a); }); return { col: true, s: [128, 64], A: out[0], B: out[1], C: out[2], D: out[3], E: out[4], F: out[5] }; };
    if (!UNZ || UNZ.v !== v) UNZ = { v: v, r: { play: v.play.map(one), worth: one(v.worth) } }; return UNZ.r;
  }
  var KICK = 16, clock = typeof performance !== 'undefined' ? function () { return performance.now(); } : Date.now;

  function Brain(W, me, mem, opt) {
    this.pb = powers(W.bd); this.pp = powers(W.pd);
    this.W = W; this.me = me; this.opp = 1 - me; this.net = new Net(mem || BASE); this.base = new Net(BASE); // arranca sabiendo cómo juega gente buena
    this.w = (opt && opt.w) || WEIGHTS; this.plan = null; this.tmp = new Float64Array(16); this.ff = new Float64Array(IN);
    this.gx = W.goals.reduce(function (a, g) { return Math.max(a, Math.abs(g.a[0])); }, 0); var g0 = W.goals[0]; this.gh = Math.abs(g0.a[1] - g0.b[1]) / 2;
    this.setNet(opt && opt.val !== undefined ? opt.val : Math.abs(this.gx - 370) < 25 ? VALUE : null); // aprendida en la cancha de x1
    this.near370 = Math.abs(this.gx - 374) < 8;
    this.hold = opt && opt.hold != null ? opt.hold : 4;
    this.dirt = this.dirty = 0; this.seenBall = null; this.edge = 0;
     this.key = null; this.lastKey = 0; this.pica = 45; this.calm = 12; this.br4 = 8;
    this.vm = this.vnet ? opt && opt.vm != null ? opt.vm : 0.3 : 0; this.selfW = opt && opt.selfW != null ? opt.selfW : 1;
    this.useBase = !(opt && opt.noBase); this.useNet = !(opt && opt.noNet); this.pend = []; this.done = []; this.lastNote = -99; this.load(mem); this.tried = 0; this.thinks = 0; this.spent = 0; this.ax = 0; this.ay = 0; this.still = 0; this.shake = 0; this.macro = null; this.lag = opt && opt.lag || 0; this.every = opt && opt.every || 4; this.fast = opt && opt.fast || 1; this.star = unstar(opt && opt.star !== undefined ? opt.star : STAR); this.seeHe = opt && opt.seeHe != null ? opt.seeHe : 8; this.vs = opt && opt.vs != null ? opt.vs : 1; this.models = this.star ? [MAN, HOLD, YOU, ACE, PERSON] : MODELS; this.M = this.models; this.slow = !!(opt && opt.slow); this.lead = opt && opt.lead || 0; this.ace = !!(opt && opt.ace); this.deep = opt && opt.deep != null ? opt.deep : 260; this.idea = null; this.ideas = opt && opt.ideas != null ? opt.ideas : 120; this.budget = opt && opt.budget || 14; this.rf = opt && opt.rf != null ? opt.rf : 1;
    this.top = 170; var t = 1e9; W.P[0].forEach(function (p) { if (Math.abs(p[1]) > 0.9) t = Math.min(t, Math.abs(p[2])); }); if (t < 1e9) this.top = t;
    // Con cuánta fuerza vuelve la pelota de la pared. En HaxBall pierde más de la mitad: sin esto la iba a buscar a otro lado.
    this.re = W.bb; W.P[0].forEach(function (p) { if (Math.abs(p[1]) > 0.9) this.re = p[3] * W.bb; }, this); this.vt = W.pa * W.pd / (1 - W.pd);
  }
  /** El hueco para rematar: a qué altura del arco hay lugar de verdad, o null si está tapado. */
  Brain.prototype.gap = function (s, ax, o) {
    var k, gy, dx = ax - s[0], dy, l, t, c, need, best = null, bm = 0, px = s[o] - s[0], py = s[o + 1] - s[1];
    for (k = -1; k <= 1; k++) {
      gy = k * this.gh * 0.68; dy = gy - s[1]; l = hyp(dx, dy) || 1; if (l > 640) continue;
      t = (px * dx + py * dy) / l; c = Math.abs(px * dy - py * dx) / l; need = 22 + Math.max(0, t / 7.3 - 8) * 2.2;
      if (t < 0) c = 200; if (c - need > bm) { bm = c - need; best = gy; }
    }
    return best;
  };
  /** Ponerse la memoria de una persona (o arrancar con lo aprendido de los buenos). */
  Brain.prototype.load = function (mem) {
    this.net = new Net(mem && mem.a ? mem : BASE); this.err = mem && mem.err && mem.err.length === 3 ? mem.err.slice() : [13, 12, 12]; this.err[3] = mem && mem.errI > 0 && mem.errI < 99 ? mem.errI : 12; this.err[4] = mem && mem.errP > 0 && mem.errP < 99 ? mem.errP : 11; this.exp = {};
    this.seat = mem && typeof mem.you === 'string' ? mem.you : ''; if (this.core) this.core.sit(this.seat); this.keys = []; this.style = -1;
    if (mem && mem.exp) for (var k in mem.exp) this.exp[k] = [mem.exp[k][0], mem.exp[k][1]];
  };
  /** Cortar: ir a donde la pelota va a estar cuando llegue. */
  Brain.prototype.meet = function (s, p) {
    var i = 4 + p * 4, W = this.W, k, x = s[0], y = s[1], R = W.pr + W.br, lim = this.top - W.br, t, g, cx, cy, dx, dy, l;
    for (t = 2; t <= 110; t += 3) {
      k = (1 - this.pb(t)) / (1 - W.bd); x = s[0] + s[2] * k; y = this.wall(s[1] + s[3] * k, lim);
      // A dónde llega de verdad en ese tiempo: lo que trae de envión más lo que puede acelerar.
      g = (1 - this.pp(t)) / (1 - W.pd); cx = s[i] + s[i + 2] * g; cy = s[i + 1] + s[i + 3] * g;
      if (hyp(x - cx, y - cy) - R + 4 < this.vt * (t - g * W.pd)) break;
    }
    var gx = p ? this.gx : -this.gx; dx = x - gx; dy = y; l = hyp(dx, dy) || 1; // llega del lado de su arco
    return go(s, i, x - dx / l * (R - 5), y - dy / l * (R - 5), t > 20 ? 3 : 9);
  };
  /** Dónde queda una coordenada después de rebotar en las paredes de arriba y abajo. */
  Brain.prototype.wall = function (y, lim) { for (var q = 0; q < 3; q++) { if (y > lim) y = lim - (y - lim) * this.re; else if (y < -lim) y = -lim - (y + lim) * this.re; else break; } return y; };
  /** Pegarle hacia (ax, ay); `push` = llevarla sin patear hasta estar a esa distancia del punto. */
  Brain.prototype.hit = function (s, p, ax, ay, push) {
    var i = 4 + p * 4, W = this.W, R = W.pr + W.br, KS = W.ks * W.bm;
    var d0 = hyp(s[0] - s[i], s[1] - s[i + 1]), tt = Math.max(0, Math.min(40, (d0 - R) / 2.4)), k = (1 - this.pb(tt)) / (1 - W.bd);
    var bx = s[0] + s[2] * k, by = s[1] + s[3] * k, lim = this.top - W.br; by = this.wall(by, lim);
    var ux = ax - bx, uy = ay - by, l = hyp(ux, uy) || 1; ux /= l; uy /= l;
    var c = (s[2] * -uy + s[3] * ux) / KS; c = Math.max(-0.8, Math.min(0.8, c)); var q = Math.sqrt(1 - c * c);
    var nx = ux * q + uy * c, ny = uy * q - ux * c; // dirección del golpe, compensando lo que ya trae
    var far = hyp(ax - s[0], ay - s[1]), kick = 0;
    if (d0 - R < 3.9 && (!push || far < push)) {
      var hx = (s[0] - s[i]) / d0, hy = (s[1] - s[i + 1]) / d0, vx = s[2] + hx * KS, vy = s[3] + hy * KS, sp = hyp(vx, vy) || 1;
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
      case 4: { var x = -at + (s[0] + s[2] * 8 + at) * pl.f, y = (s[1] + s[3] * 8) * (pl.f * 0.9 + 0.06); return go(s, 4 + p * 4, x, y, this.br4); }
      case 15: { // inventada: teclas propias al principio y después una jugada conocida
        var ix = Math.floor((t + pl.o) / 4); return ix < pl.q.length ? pl.q[ix] : this.act(s, p, pl.then, t);
      }
      case 14: { // achicar: sobre la línea entre la pelota y su arco, a cierta distancia
        var bx1 = s[0] + s[2] * 5, by1 = s[1] + s[3] * 5, lx1 = -at - bx1, ly1 = -by1 * 0.92, ll = hyp(lx1, ly1) || 1, D1 = Math.min(pl.d, ll - 12);
        return go(s, 4 + p * 4, bx1 + lx1 / ll * D1, by1 + ly1 / ll * D1, 8);
      }
      case 11: return t < pl.n ? this.act(s, p, pl.a, t) & 15 : this.act(s, p, pl.b, t); // amague: arranca una cosa y termina en otra
      case 12: { // pique: se la tira a un lugar y corre a buscarla
        var w1 = 4 + p * 4, lx = s[0] - s[w1], ly = s[1] - s[w1 + 1], ld = hyp(lx, ly), run = (s[2] * lx + s[3] * ly) / (ld || 1);
        return ld > 30 && run > 2.2 ? this.meet(s, p) : this.hit(s, p, pl.x, pl.y, 0);
      }
      case 19: { // volver a toda: derecho a la línea entre la pelota y su arco, sin frenar hasta llegar
        var e9 = 4 + p * 4, q9 = this.reachAt(s, e9, pl.d, -at); return go(s, e9, q9[0], q9[1], 5);
      }
      case 13: { // el que la aguanta: cuerpea para adelante y patea recién cuando ve el hueco
        var h1 = 4 + p * 4, o1 = 8 - p * 4, hd = hyp(s[0] - s[h1], s[1] - s[h1 + 1]);
        if (hd > 48) return this.meet(s, p);
        var gy = this.gap(s, at, o1, true); if (gy !== null) return this.hit(s, p, at, gy, 0);
        if (hyp(s[o1] - s[h1], s[o1 + 1] - s[h1 + 1]) < 52) { var wy = (s[o1 + 1] > s[1] ? -1 : 1) * (Math.abs(s[1]) > this.top * 0.55 ? (s[1] > 0 ? 1 : -1) * (s[o1 + 1] > s[1] ? -1 : 1) : 1); return this.hit(s, p, s[0] + (p ? -1 : 1) * 70, wy * this.top, 0); }
        return this.act(s, p, p ? HOLDL : HOLDR, t);
      }
      case 10: { // cuerpear: el cuerpo entre el rival y la pelota, llevándola para el lado que conviene
        var e = 4 + p * 4, f = 8 - p * 4, ox = s[f] + s[f + 2] * 6 - s[0], oy = s[f + 1] + s[f + 3] * 6 - s[1], ol = hyp(ox, oy) || 1, far1 = Math.max(0, Math.min(1, (150 - ol) / 80));
        var ux1 = ox / ol * (0.45 + far1 * 0.5) - pl.x, uy1 = oy / ol * (0.45 + far1 * 0.5) - pl.y, ul = hyp(ux1, uy1) || 1, rr = this.W.pr + this.W.br - 3;
        return go(s, e, s[0] + s[2] * 4 + ux1 / ul * rr, s[1] + s[3] * 4 + uy1 / ul * rr, 3);
      }
      case 7: { // ponerse al costado de la pelota, casi derecho contra la pared, sin dejar de avanzar
        var q = 4 + p * 4, sg = p ? -1 : 1, wl = s[1] > 0 ? 1 : -1, RR = this.W.pr + this.W.br + 1, hx = s[0] + s[2] * 7 - pl.c * RR * sg, hy = s[1] + s[3] * 7 - pl.s * RR * wl;
        return aim(hx - s[q] - s[q + 2] * 7 + s[2] * 2, hy - s[q + 1] - s[q + 3] * 7);
      }
      case 5: { // el rival «de manual»: si la tiene a mano remata, si no la corta
        var i = 4 + p * 4, d = hyp(s[0] - s[i], s[1] - s[i + 1]); return d < 75 ? this.hit(s, p, at, s[9 - p * 4] > 0 ? -this.gh * 0.55 : this.gh * 0.55, 0) : this.meet(s, p);
      }
      case 17: if (t >= pl.n) return this.act(s, p, pl.then, t); if (pl.d > 15 || hyp(s[0] - s[4 + p * 4], s[1] - s[5 + p * 4]) > 32) return pl.d; return pl.d | (this.act(s, p, pl.then, t) & KICK); // la tecla que tenés apretada ahora, y después lo que harías
      case 20: if (this.core) return this.core.act(s, p, pl, t); return this.mind ? this.feelNet(s, p) : this.act(s, p, HOLD, t); // el jugador del gimnasio
      case 21: if (this.core) return this.core.act(s, p, pl, t); return this.act(s, p, NET, t); // tu copia
      case 18: return this.feelNet(s, p, this.human); // como lo haría una persona, copiado de partidas de verdad
      case 16: return this.feelNet(s, p); // como lo haría él mismo, sin pararse a pensar
      case 8: return this.copy(this.base, s, p); // como lo haría un jugador bueno
      default: { // la copia de cómo juega: sirve para lo inmediato; más allá, la jugada de manual
        if (t >= 27) return this.act(s, p, MAN, t);
        return this.copy(this.net, s, p);
      }
    }
  };
  Brain.prototype.copy = function (net, s, p) { var o = net.run(net.see(s, p, this.ff)), b = 0, j; for (j = 1; j < 9; j++) if (o[j] > o[b]) b = j; if (p) b = MIRX[b]; return b | (o[9] > 0.45 ? KICK : 0); };
  var SETS = [55, 70, 78, 86, 100].map(function (d) { return { k: 7, c: Math.cos(d * Math.PI / 180), s: Math.sin(d * Math.PI / 180), n: 'acomodar' }; });
  var HOLDR = { k: 10, x: 0.9, y: 0 }, HOLDL = { k: 10, x: -0.9, y: 0 }, HOLD = { k: 13 };
  var KEEP = { k: 4, f: 0.3 };
  var MEET = { k: 3 }, MAN = { k: 5 }, NET = { k: 9 }, SELF = { k: 16, n: 'instinto' }, ACE = { k: 20, n: 'instinto' }, YOU = { k: 21, n: 'como vos' }, PERSON = { k: 18 };
  /**
   * ¿A dónde termina la pelota si nadie la toca? Un remate de arco a arco tarda más de dos
   * segundos: más de lo que dura lo imaginado. Devuelve 1 si entra en el arco rival y nadie
   * llega, -1 si entra en el propio, 0 si no.
   */
  Brain.prototype.fate = function (s) {
    var hit = this.dirty; this.wallGoal = false;
    if (s[2] * s[2] + s[3] * s[3] < 6) return 0;
    var W = this.W, x = s[0], y = s[1], vx = s[2], vy = s[3], lim = this.top - W.br, R = W.pr + W.br - 2, dir = vx > 0 ? 1 : -1, t, p, i, q, k = this.pb(4), c = (1 - k) / (1 - W.bd), mine = (dir > 0) === (this.me === 0);
    if (Math.abs(vx) / (1 - W.bd) < this.gx - x * dir) return 0; // no llega
    for (t = 4; t <= 190; t += 4) {
      x += vx * c; y += vy * c; vx *= k; vy *= k; if (y > lim || y < -lim) { y = this.wall(y, lim); vy *= -this.re; hit = 1; }
      if (x * dir >= this.gx) { y -= vy / vx * (x - this.gx * dir); if (mine && hit && Math.abs(y) < this.gh - 3) this.wallGoal = true; return Math.abs(y) < this.gh - 3 ? (mine ? hit ? -0.25 : 1 : hit ? -0.5 : -1) * Math.pow(0.9985, t) : 0; }
      for (p = 0; p < 2; p++) { i = 4 + p * 4; q = (1 - this.pp(t)) / (1 - W.pd); if (hyp(x - s[i] - s[i + 2] * q, y - s[i + 1] - s[i + 3] * q) < R + this.vt * Math.max(0, t - q * W.pd) * 0.95) return 0; } // alguien la corta
    }
    return 0;
  };
  /** Lo que aprendió jugando, con un poco del criterio de manual para que no se confíe en situaciones raras. */
  Brain.prototype.worth = function (s) {
    if (this.core) return this.core.worth(s, this.dirty);
    this.fate(s); if (this.wallGoal) return -220; /* va de la pared derecho al arco: no vale */ return this.vnet ? this.judgeNet(s, this.me) * 900 * this.vm + this.value(s) * (1 - this.vm) : this.value(s); };
  /** Engancha el núcleo compilado apenas está listo, y le pasa lo que cambió desde la última decisión. */
  Brain.prototype.arm = function () { if (!this.core && WA && !this.slow) { this.core = WA.make(this); if (this.core) { this.core.sit(this.seat); this.pickStyle(); } } if (this.core) this.core.sync(); };
  Brain.prototype.value = function (s) {
    var end = this.fate(s); if (end) return end * (this.w[7] * 100 - 190);
    var w = this.w, m = this.me, g = m ? -1 : 1, i = 4 + m * 4, j = 8 - m * 4, gx = this.gx, bx = s[0] * g, by = s[1];
    var dm = hyp(s[0] + s[2] * 8 - s[i], s[1] + s[3] * 8 - s[i + 1]), dr = hyp(s[0] + s[2] * 8 - s[j], s[1] + s[3] * 8 - s[j + 1]);
    var mx = s[i] * g, rx = s[j] * g, v = w[0] * bx / gx + w[1] * s[2] * g / 6 + w[2] * (dr - dm) / 100;
    // quién tapa a quién: distancia del jugador a la línea pelota–arco
    var cov = function (px, py, ax) { var dx = ax - bx, dy = -by, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - bx) * dx + (py - by) * dy) / l)); return hyp(px - bx - dx * t, py - by - dy * t); };
    v -= w[3] * Math.min(1, cov(mx, s[i + 1], -gx) / 110) * (1 - bx / gx) * 0.5; v += w[4] * Math.min(1, cov(rx, s[j + 1], gx) / 110) * (1 + bx / gx) * 0.5;
    // Tener la pelota con tiro limpio, para cualquiera de los dos, vale mucho.
    if (dr < 34 && dr < dm && this.gap(s, -gx * g, i) !== null) v -= w[11]; if (dm < 34 && dm < dr && this.gap(s, gx * g, j) !== null) v += w[11];
    if (mx > bx) v -= w[5] * Math.min(1, (mx - bx) / 60); // quedar del lado de afuera
    v -= w[6] * Math.abs(by) / this.top * (bx > 0 ? 1 : -0.6);
    // Con la pelota en los pies y el cuerpo entre ella y el rival: eso es tenerla de verdad.
    if (dm < 30 && dr < 130) { var qx = rx - bx, qy = s[j + 1] - by, ql = hyp(qx, qy) || 1, cx = mx - bx, cy = s[i + 1] - by, cl = hyp(cx, cy) || 1; v += (this.w[10] || 0) * Math.max(-0.3, (qx * cx + qy * cy) / (ql * cl)); }
    // Pegada a la pared y con el cuerpo puesto: desde ahí sale el rifle.
    if (this.rf && dm < 32 && dr > 45 && this.top - this.W.br - Math.abs(by) < 20 && (by - s[i + 1]) * (by > 0 ? 1 : -1) > 12 && mx < bx && bx > -gx * 0.35 && bx < gx * 0.8) v += this.w[9] || 0;
    return v * 100;
  };
  /**
   * Lo que mira para saber quién está mejor: 34 números, siempre como si atacara para la derecha
   * y con la pelota en la mitad de abajo (la cancha es simétrica, así aprende el doble).
   */
  var VN = 36;
  Brain.prototype.look = function (s, m, f) {
    var g = m ? -1 : 1, W = this.W, i = 4 + m * 4, j = 8 - m * 4, h = s[1] < 0 ? -1 : 1, gx = this.gx, top = this.top, R = W.pr + W.br;
    var bx = s[0] * g, by = s[1] * h, vx = s[2] * g, vy = s[3] * h, mx = s[i] * g, my = s[i + 1] * h, mvx = s[i + 2] * g, mvy = s[i + 3] * h, ox = s[j] * g, oy = s[j + 1] * h, ovx = s[j + 2] * g, ovy = s[j + 3] * h;
    var cl = function (x) { return x > 1.5 ? 1.5 : x < -1.5 ? -1.5 : x; }, cov = function (px, py, ax) { var dx = ax - bx, dy = -by, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - bx) * dx + (py - by) * dy) / l)); return cl(hyp(px - bx - dx * t, py - by - dy * t) / 80); };
    var dm = hyp(bx - mx, by - my), dr = hyp(bx - ox, by - oy), tm = this.reach(s, i), to = this.reach(s, j), q = this.gapm(s, gx * g, j), r = this.gapm(s, -gx * g, i), e = this.fate(s); if (m !== this.me) e = -e;
    f[0] = bx / gx; f[1] = by / top; f[2] = vx / 6; f[3] = vy / 6; f[4] = cl((mx - bx) / 100); f[5] = cl((my - by) / 100); f[6] = cl((ox - bx) / 100); f[7] = cl((oy - by) / 100);
    f[8] = mvx / 2.5; f[9] = mvy / 2.5; f[10] = ovx / 2.5; f[11] = ovy / 2.5; f[12] = Math.exp(-Math.max(0, dm - R) / 12); f[13] = Math.exp(-Math.max(0, dr - R) / 12); f[14] = tm / 60; f[15] = to / 60; f[16] = cl((to - tm) / 20);
    f[17] = cov(mx, my, -gx); f[18] = cov(ox, oy, gx); f[19] = q; f[20] = r; f[21] = e; f[22] = Math.exp(-(top - W.br - by) / 15); f[23] = Math.exp(-hyp(gx - bx, by) / 130); f[24] = Math.exp(-hyp(gx + bx, by) / 130);
    f[25] = f[12] * (mx < bx ? 1 : 0); f[26] = f[13] * (ox > bx ? 1 : 0); f[27] = f[12] * q; f[28] = f[13] * r; f[29] = mx / gx; f[30] = ox / gx; f[31] = my / top; f[32] = oy / top; f[33] = Math.exp(-Math.max(0, hyp(mx - ox, my - oy) - 30) / 25);
    f[34] = this.dirty ? 1 : 0; f[35] = this.edge * (m === this.me ? 1 : -1); // viene de rebote; y quién de los dos tiene mejores reflejos
    return f;
  };
  function tanh(x) { if (x > 4.97) return 1; if (x < -4.97) return -1; var q = x * x; return x * (135135 + q * (17325 + q * (378 + q))) / (135135 + q * (62370 + q * (3150 + q * 28))); }
  /** El instinto: la tecla que elegiría él mismo, copiada de sus propias partidas. Si tiene el gol servido, patea. */
  Brain.prototype.feelNet = function (s, p, N) {
    var o = this.vo, j, b = 0, i = 4 + p * 4, l = hyp(s[0] - s[i], s[1] - s[i + 1]); this.run(N || this.mind, s, p, o);
    for (j = 1; j < 9; j++) if (o[j] > o[b]) b = j; if (s[1] < 0) b = MIRY[b]; if (p) b = MIRX[b];
    if (l - this.W.pr - this.W.br >= 3.9) return b; if (o[9] > -0.9) return b | KICK;
    var z = this.vz, k = this.W.ks * this.W.bm / l; z.set(s); z[2] += (s[0] - s[i]) * k; z[3] += (s[1] - s[i + 1]) * k; return b | (this.fate(z) * (p === this.me ? 1 : -1) > 0 ? KICK : 0);
  };
  /** Una capa: `M` tiene una fila por salida. De a cuatro cuentas por vuelta, que es mucho más rápido. */
  function layer(M, x, n, B, out, k, sq) {
    var j, i, v, p = 0, e = n & ~3; for (j = 0; j < k; j++) { v = B[j]; for (i = 0; i < e; i += 4, p += 4) v += M[p] * x[i] + M[p + 1] * x[i + 1] + M[p + 2] * x[i + 2] + M[p + 3] * x[i + 3]; for (; i < n; i++, p++) v += M[p] * x[i]; out[j] = sq ? tanh(v) : v; }
  }
  Brain.prototype.run = function (N, s, m, out) { var f = this.look(s, m, this.vf), n = N.s[0], k = N.s[1]; layer(N.A, f, N.A.length / n, N.B, N.h, n, true); layer(N.C, N.h, n, N.D, N.g, k, true); layer(N.E, N.g, k, N.F, out, N.F.length, false); };
  /** La red que dice cuánto vale una situación: de -1 (se viene el gol en contra) a 1. */
  Brain.prototype.judgeNet = function (s, m) { this.run(this.vnet, s, m, this.vo); return tanh(this.vo[0]); };
  Brain.prototype.setNet = function (v) {
    this.core = null;
    var F = function (a) { return Float64Array.from(a); }, T = function (a, n) { var k = a.length / n, o = new Float64Array(a.length), i, j; for (i = 0; i < n; i++) for (j = 0; j < k; j++) o[j * n + i] = a[i * k + j]; return o; }, mk = function (n) { return n ? { s: n.s, A: T(n.a, n.a.length / n.s[0]), B: F(n.b), C: T(n.c, n.s[0]), D: F(n.d), E: T(n.e, n.s[1]), F: F(n.f), h: new Float64Array(n.s[0]), g: new Float64Array(n.s[1]) } : null; };
    this.vf = new Float64Array(VN); this.vo = new Float64Array(10); this.vz = new Float64Array(16); this.vnet = mk(v && v.value); this.mind = mk(v && v.move); this.human = mk(v && v.human);
  };
  /** En cuántos cuadros puede llegar un jugador a la pelota. */
  Brain.prototype.reach = function (s, i) {
    var W = this.W, R = W.pr + W.br, lim = this.top - W.br, t, k, g;
    for (t = 0; t < 90; t += 3) { k = (1 - this.pb(t)) / (1 - W.bd); g = (1 - this.pp(t)) / (1 - W.pd); if (hyp(s[0] + s[2] * k - s[i] - s[i + 2] * g, this.wall(s[1] + s[3] * k, lim) - s[i + 1] - s[i + 3] * g) - R < this.vt * (t - g * W.pd)) break; }
    return t;
  };
  /** El punto de la línea pelota–arco, a `d` del arco, mirando dónde va a estar la pelota cuando llegue. */
  Brain.prototype.reachAt = function (s, i, d, ax) {
    var W = this.W, lim = this.top - W.br, o = this.ra || (this.ra = [0, 0]), q, t = 12, k, x = 0, y = 0, lx, ly, l;
    for (q = 0; q < 2; q++) { k = (1 - this.pb(t)) / (1 - W.bd); x = s[0] + s[2] * k; y = this.wall(s[1] + s[3] * k, lim); if (x * ax > 0 && Math.abs(x) > Math.abs(ax) - 8) x = ax > 0 ? ax - 8 : ax + 8; lx = x - ax; ly = y * 0.95; l = hyp(lx, ly) || 1; k = Math.min(d, l - 20); o[0] = ax + lx / l * k; o[1] = y * 0.05 + ly / l * k; t = Math.min(60, hyp(o[0] - s[i], o[1] - s[i + 1]) / 2.5); }
    return o;
  };
  /** Cuánto lugar tiene el mejor tiro, de 0 (tapado) a 1 (solo). */
  Brain.prototype.gapm = function (s, ax, o) {
    var k, dx = ax - s[0], dy, l, t, c, best = 0, px = s[o] - s[0], py = s[o + 1] - s[1];
    for (k = -1; k <= 1; k++) { dy = k * this.gh * 0.68 - s[1]; l = hyp(dx, dy) || 1; t = (px * dx + py * dy) / l; c = t < 0 ? 90 : Math.abs(px * dy - py * dx) / l; c -= 22 + Math.max(0, t / 7.3 - 8) * 2.2; if (c > best) best = c; }
    return Math.min(1, best / 40);
  };
  Brain.prototype.roll = function (s0, pl, op, N) {
    if (this.core) return this.core.roll(s0, pl, op, N);
    var s = this.tmp, W = this.W, m = this.me, a = 0, b = 0, t, r, risk = 0, d = this.dirt, vx, vy, own = 0, mi = 4 + m * 4, oi = 8 - m * 4, cx, cy, cd; s.set(s0); this.dirty = 0;
    for (t = 0; t < N; t++) {
      if (t % 3 === 0) a = this.act(s, m, pl, t); if (t % 3 === 1 && (t < 30 || (op.then || op).k < 16 || t % 6 === 1) || !t) b = this.act(s, this.opp, op, t);
      // entre decisión y decisión, soltar la patada: HaxBall pide apretar de nuevo
      var ak = a >> 4 && t % 3 !== 2 ? 1 : 0, bk = b >> 4 && (t % 3 !== 0 || op.k === 17 && t < op.n) ? 1 : 0;
      vx = s[2]; vy = s[3]; r = m ? Sim.step(W, s, b & 15, bk, a & 15, ak) : Sim.step(W, s, a & 15, ak, b & 15, bk);
      if (r) return r - 1 === m ? (d ? -150 : this.vnet ? 900 * Math.pow(0.996, t) : this.w[7] * 100 - t * 2) : -(this.vnet ? 900 * Math.pow(0.996, t) : this.w[7] * 100 - t * 2);
      d = this.bounced(s, vx, vy, d);
      // Tenerla vale: cada rato que la cuida, o que la recupera después de picarla, suma. Así no remata por rematar.
      if (this.hold && t % 3 === 2) { cx = s[0] - s[mi]; cy = s[1] - s[mi + 1]; cd = cx * cx + cy * cy; if (cd < 1300) { cx = s[0] - s[oi]; cy = s[1] - s[oi + 1]; if (cd < cx * cx + cy * cy) own += 3; } }
      if (t % 9 === 8) { var j = 8 - m * 4, i = 4 + m * 4; if (hyp(s[0] - s[j], s[1] - s[j + 1]) < 27 && this.gap(s, m ? this.gx : -this.gx, i) !== null) risk += 1 - t / 130; }
    }
    this.dirty = d; t = (this.vnet ? this.worth(s) * Math.pow(0.996, N) : this.value(s)) - risk * this.w[12] * 100 * (1 - this.vm) + own * this.hold; this.dirty = 0; return t;
  };
  Brain.prototype.plans = function (s) {
    var g = this.me ? -1 : 1, gx = this.gx * g, h = this.gh, L = [], far = this.top - this.W.br, y;
    for (y = -0.78; y < 0.8; y += 0.39) L.push({ k: 1, x: gx, y: h * y, n: 'remate' });
    var up;
    L.push({ k: 2, x: gx, y: h * 0.6, r: 260, n: 'rifle' }, { k: 2, x: gx, y: -h * 0.6, r: 260, n: 'rifle' }, { k: 2, x: gx, y: h * 0.7, r: 170, n: 'rifle' }, { k: 2, x: gx, y: -h * 0.7, r: 170, n: 'rifle' }, { k: 2, x: gx, y: 0, r: 120, n: 'llevar' });
    L.push({ k: 2, x: s[0] + 90 * g, y: s[1] + 110, r: 1, n: 'gambeta' }, { k: 2, x: s[0] + 90 * g, y: s[1] - 110, r: 1, n: 'gambeta' }, { k: 1, x: s[0] + 60 * g, y: far, n: 'pique' }, { k: 1, x: s[0] + 60 * g, y: -far, n: 'pique' });
    // Acomodarla contra la pared para el rifle: la aprieta ahí mientras avanza.
    var wy = s[1] > 0 ? 1 : -1; if (this.rf && far - Math.abs(s[1]) < 90 && s[0] * g > -150) L.push({ k: 2, x: s[0] + 40 * g, y: wy * (far + 75), r: 1, n: 'a la pared' });
    if (hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 70) { L.push({ k: 10, x: g * 0.9, y: 0, n: 'cuerpear' }, { k: 10, x: g * 0.5, y: 0.75, n: 'cuerpear' }, { k: 10, x: g * 0.5, y: -0.75, n: 'cuerpear' }, { k: 10, x: -g * 0.2, y: s[1] > 0 ? -0.8 : 0.8, n: 'cuerpear' }); }
    if (this.star && this.core) L.push(ACE); else if (this.mind) L.push(SELF); if (this.useBase) L.push({ k: 8, n: 'de jugador' }); if (this.net.n > 1500) L.push({ k: 9, n: 'como vos' });
    if (hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 80) {
      // Piques: a la espalda del rival por afuera, por la pared y a las dos esquinas.
      var fx = s[8 - this.me * 4]; up = Math.min(gx * g, Math.max(fx * g, s[0] * g) + 110) * g;
      L.push({ k: 12, x: up, y: far * 0.72, n: 'pique' }, { k: 12, x: up, y: -far * 0.72, n: 'pique' }, { k: 12, x: s[0] + 80 * g, y: far + 30, n: 'pique' }, { k: 12, x: s[0] + 80 * g, y: -far - 30, n: 'pique' }, { k: 12, x: (gx * g - 40) * g, y: far * 0.9, n: 'esquina' }, { k: 12, x: (gx * g - 40) * g, y: -far * 0.9, n: 'esquina' });
      // Autopase: la pica contra la pared para que vuelva del otro lado del rival, y corre a buscarla.
      for (y = 110; y < 240; y += 60) for (var w0 = -1; w0 < 2; w0 += 2) { var tx = Math.min(gx * g - 20, s[0] * g + y) * g; L.push({ k: 12, x: tx, y: w0 * (far + (far - w0 * s[1] * 0.3) / this.re), n: 'autopase' }, { k: 12, x: tx, y: w0 * (far + far * 0.35 / this.re), n: 'autopase' }); }
      L.push({ k: 12, x: s[0] - 60 * g, y: s[1] > 0 ? -far : far, n: 'toque' }, { k: 12, x: s[0], y: s[1] > 0 ? -far - 60 : far + 60, n: 'toque' });
      L.push({ k: 13, n: 'aguantar' });
    }
    L.push({ k: 14, d: 24, n: 'achicar' }, { k: 14, d: 48, n: 'achicar' }, { k: 14, d: 90, n: 'achicar' }, { k: 14, d: 150, n: 'achicar' });
    L.push({ k: 19, d: 35, n: 'volver' }, { k: 19, d: 80, n: 'volver' }, { k: 19, d: 140, n: 'volver' });
    L.push(MEET, { k: 4, f: 0.22, n: 'arco' }, { k: 4, f: 0.42, n: 'tapar' }, { k: 4, f: 0.65, n: 'marcar' });
    for (y = 0; y < 9; y++) L.push({ k: 0, d: y, n: 9, then: MAN });
    for (y = 1; y < 9; y += 1) if (hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 40) L.push({ k: 0, d: y | KICK, n: 2, then: MAN });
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
    if (lim - Math.abs(s0[1]) > 34 || hyp(s0[0] - s0[i], s0[1] - s0[i + 1]) - R >= 3.9 || (s0[1] - s0[i + 1]) * side < R * 0.5) return null;
    var best = null, bv = floor, a = new Float64Array(16), b = new Float64Array(16), d0, d, t, q, v, res;
    var go1 = function (z, da, ka, op) { return m ? Sim.step(W, z, op & 15, op >> 4, da, ka) : Sim.step(W, z, da, ka, op & 15, op >> 4); };
    for (d0 = 0; d0 < 9; d0++) for (d = 0; d < 9; d++) {
      if (DX[d] * g < -0.1) continue;
      a.set(s0); a[12 + m * 2] = a[13 + m * 2] = 0; var op = 0;
      for (t = 0; t < 27; t++) {
        if (t % 3 === 0) op = self.act(a, self.opp, MAN, t) & 15;
        if (t > 2 && hyp(a[0] - a[i], a[1] - a[i + 1]) - R < 4) {
          // ¿esta segunda patada va al arco? si no, ni se simula
          var l = hyp(a[0] - a[i], a[1] - a[i + 1]), vx = a[2] + (a[0] - a[i]) / l * W.ks * W.bm, vy = a[3] + (a[1] - a[i + 1]) / l * W.ks * W.bm;
          if (vx * g > 7 && hyp(vx, vy) > 9) {
            var y = a[1] + vy / vx * (gx - a[0]); // derecho: de rebote no vale
            if (Math.abs(y) < this.gh - 11) {
              b.set(a); res = go1(b, d, 1, op); for (q = 1; q < 62 && !res; q++) { if (q % 3 === 0) op = self.act(b, self.opp, MAN, q); res = go1(b, 0, 0, op); }
              v = res ? (res - 1 === m ? 1 : -1) * (this.w[7] * 100 - (t + q) * 2) : this.worth(b);
              if (v > bv) { bv = v; best = { d0: d0, d: d, t: t, v: v }; }
            }
          }
        }
        if (go1(a, t ? d : d0, t ? 0 : 1, op)) break;
      }
    }
    if (!best) return null;
    b.set(s0); b[12 + m * 2] = b[13 + m * 2] = 0; res = 0; op = 0;
    var dt = 0, px = 0, py = 0; for (q = 0; q < 75 && !res; q++) { if (q) dt = self.bounced(b, px, py, dt); px = b[2]; py = b[3]; if (q % 3 === 0) op = self.act(b, self.opp, KEEP, q); res = go1(b, q > best.t + 2 ? 0 : q ? best.d : best.d0, q === 0 || q === best.t ? 1 : 0, op); }
    if (res - 1 === m && dt) return null; // iría de la pared al arco: no vale
    best.v = best.v * 0.65 + (res ? (res - 1 === m ? 1 : -1) * (this.w[7] * 100 - q * 2) : this.worth(b)) * 0.35; if (best.v <= floor) return null;
    var L = []; for (t = 0; t <= best.t; t++) L.push((t ? best.d : best.d0) | (t === 0 || t === best.t ? KICK : 0)); L.push(best.d, best.d); L.v = best.v; return L;
  };
  /** Los rifles practicados, por lugar. */
  var BOOK = null;
  function book() {
    if (BOOK) return BOOK; BOOK = {}; var n = function (c) { return parseInt(c, 36); };
    String(DRILLS || '').split(' ').forEach(function (e) { if (e) BOOK[e.slice(0, 4)] = e.slice(4).split('.').map(function (m) { return { p: n(m[0]), t: n(m[1]), d: m.slice(2).split('').map(Number) }; }); });
    return BOOK;
  }
  /**
   * Busca en lo practicado los rifles más parecidos a cómo está parado ahora, les retoca los
   * tiempos y las inclinaciones, y elige el que entra con vos ahí adelante. `tries` = retoques.
   */
  Brain.prototype.drill = function (s0, floor, tries, held) {
    var W = this.W, m = this.me, g = m ? -1 : 1, i = 4 + m * 4, R = W.pr + W.br, lim = this.top - W.br, h = s0[1] < 0 ? -1 : 1, self = this, z = this.dz || (this.dz = new Float64Array(16));
    var px = s0[0] * g, gapw = lim - s0[1] * h, dx = (s0[0] - s0[i]) * g, dy = (s0[1] - s0[i + 1]) * h; if (!DRILLS || !this.near370 || gapw > 30 || hyp(dx, dy) - R > 9) return null;
    var B = book(), ang = Math.atan2(dy, dx) * 180 / Math.PI, fx = (px + 320) / 40, fa = (ang + 10) / 10, xi = Math.round(fx), ai = Math.round(fa), gi = gapw < 4 ? 0 : gapw < 13 ? 1 : 2, vi = (s0[2] + s0[i + 2]) * g > 1.5 ? 1 : 0, C = [], a, b, c, q, k, L;
    for (a = -1; a < 2; a++) for (b = -1; b < 2; b++) for (c = 0; c < 2; c++) { if (a && b && tries < 20) continue; L = B[(xi + a).toString(36) + (ai + b).toString(36) + gi + (c ? 1 - vi : vi)]; if (xi + a >= 0 && ai + b >= 0 && L) for (q = 0; q < L.length; q++) C.push(L[q]); }
    if (!C.length) return null;
    var turn = function (d) { if (h < 0) d = MIRY[d]; return m ? MIRX[d] : d; };
    // Sólo los toques, sin rival: a cuánto del arco iría y con qué fuerza. Es rápido, así puede afinar mucho.
    var aimed = function (r) {
      var e = r.p + r.t, t, kk, l, sp, vx, x, y, miss; if (held && !r.p) return -1e9; z.set(s0); z[12] = z[13] = z[14] = z[15] = 0; z[8 - m * 4] = -350 * g; z[9 - m * 4] = -150 * h; z[10 - m * 4] = z[11 - m * 4] = 0;
      for (t = 0; t <= e; t++) {
        kk = t === r.p || t === e ? 1 : 0; if (kk) { l = hyp(z[0] - z[i], z[1] - z[i + 1]) - R; if (l >= 3.9) return -500 - l * 5 - (t === r.p ? 500 : 0); }
        if (m) Sim.step(W, z, 0, 0, turn(r.d[Math.min(r.d.length - 1, t / 3 | 0)]), kk); else Sim.step(W, z, turn(r.d[Math.min(r.d.length - 1, t / 3 | 0)]), kk, 0, 0);
      }
      vx = z[2] * g; sp = hyp(z[2], z[3]); x = self.gx - z[0] * g; if (vx < 1 || vx * 100 < x + 20) return -300 + vx * 10; if (sp < 7.4) return -60 + sp * 6;
      y = z[1] + z[3] / vx * x; miss = Math.max(0, Math.abs(y) - (self.gh - 11)); r.y = y; return miss > 0 ? -miss + sp * 2 - 20 : 100 + sp * 14 - e * 0.8;
    };
    // Y completo, contra un rival imaginario: los toques, la pelota volando, y cómo queda si no entra.
    var play = function (r, op) {
      var e = r.p + r.t, t, kk, o = 0, res, dt = 0, vx, vy; z.set(s0); z[12] = z[13] = z[14] = z[15] = 0;
      for (t = 0; t < e + 75; t++) {
        kk = t === r.p || t === e ? 1 : 0; if (t % 3 === 0) o = self.act(z, self.opp, op, t); if (kk && hyp(z[0] - z[i], z[1] - z[i + 1]) - R >= 3.99) break;
        var d = t <= e ? turn(r.d[Math.min(r.d.length - 1, t / 3 | 0)]) : t % 3 === 0 ? self.act(z, m, MEET, t) & 15 : d;
        vx = z[2]; vy = z[3]; res = m ? Sim.step(W, z, o & 15, o >> 4, d, kk) : Sim.step(W, z, d, kk, o & 15, o >> 4); if (res) return res - 1 === m ? (dt ? -200 : 900 - t * 2) : t * 2 - 900; dt = self.bounced(z, vx, vy, dt);
      }
      self.dirty = dt; t = self.worth(z); self.dirty = 0; return t;
    };
    var best = null, bv = -1e18, v, r, n, top3 = [null, null, null], pool = [], keep = function (r, v) { r.v = v; if (v > 100) { n = r.y < -16 ? 0 : r.y > 16 ? 2 : 1; if (!top3[n] || v > top3[n].v) top3[n] = r; } };
    for (k = 0; k < C.length; k++) { r = { p: C[k].p, t: C[k].t, d: C[k].d, v: 0, y: 0 }; keep(r, aimed(r)); if (r.v > -1e8) pool.push(r); }
    pool.sort(function (a, b) { return b.v - a.v; }); pool.length = Math.min(pool.length, 5); if (!pool.length) return null;
    for (k = 0; k < tries; k++) {
      c = Math.floor(Math.random() * pool.length); b = pool[c]; r = { p: b.p, t: b.t, d: b.d.slice(), v: 0, y: 0 }; n = Math.random();
      if (n < 0.25) r.p = Math.max(held ? 1 : 0, Math.min(18, r.p + Math.floor(Math.random() * 5) - 2)); else if (n < 0.5) r.t = Math.max(3, Math.min(20, r.t + Math.floor(Math.random() * 5) - 2)); else { a = Math.floor(Math.random() * r.d.length); r.d[a] = Math.floor(Math.random() * 9); if (Math.random() < 0.4 && a + 1 < r.d.length) r.d[a + 1] = r.d[a]; }
      v = aimed(r); keep(r, v); if (v >= b.v) pool[c] = r;
    }
    var W3 = this.mix();
    for (k = 0; k < 3; k++) if (top3[k]) { var sum = 0, lo = 1e9; for (q = 0; q < 5; q++) if (W3[q] > 0.08) { v = play(top3[k], this.M[q]); sum += v * W3[q]; if (v < lo) lo = v; } v = sum * 0.75 + lo * 0.25; if (v > bv) { bv = v; best = top3[k]; } }
    if (!best || bv <= floor + 15) return null;
    L = []; for (k = 0; k <= best.p + best.t; k++) L.push(turn(best.d[Math.min(best.d.length - 1, k / 3 | 0)]) | (k === best.p || k === best.p + best.t ? KICK : 0)); L.v = bv;
    // Por dónde tiene que ir la pelota: si en el medio se la tocan, corta y vuelve a pensar.
    L.path = []; z.set(s0); z[12] = z[13] = z[14] = z[15] = 0; for (k = 0; k < L.length; k++) { L.path.push(z[0], z[1]); z[8 - m * 4] = -350 * g; z[9 - m * 4] = -150 * h; z[10 - m * 4] = z[11 - m * 4] = 0; if (m) Sim.step(W, z, 0, 0, L[k] & 15, L[k] >> 4); else Sim.step(W, z, L[k] & 15, L[k] >> 4, 0, 0); }
    return L;
  };
  /** ¿Vale la pena acomodarse para un rifle? Imagina el acomode y, cuando queda a tiro, el rifle. */
  Brain.prototype.setup = function (s0, floor) {
    var W = this.W, m = this.me, g = m ? -1 : 1, i = 4 + m * 4, R = W.pr + W.br, lim = this.top - W.br, x = s0[0] * g, best = null, bv = floor, k, t, M, a, b, res, near, z = new Float64Array(16);
    if (lim - Math.abs(s0[1]) > 60 || x < -320 || x > 250 || hyp(s0[0] - s0[i], s0[1] - s0[i + 1]) > 95) return null;
    for (k = 0; k < SETS.length; k++) {
      z.set(s0); near = 0; a = b = 0;
      for (t = 0; t < 33; t++) {
        if (t % 3 === 0) { a = this.act(z, m, SETS[k], t) & 15; b = this.act(z, this.opp, MAN, t); }
        res = m ? Sim.step(W, z, b & 15, b >> 4, a, 0) : Sim.step(W, z, a, 0, b & 15, b >> 4); if (res) break;
        if (t % 4 === 3 && near < 3 && hyp(z[0] - z[i], z[1] - z[i + 1]) - R < 3.9) { M = this.rifle(z, bv + t * 2) || this.drill(z, bv + t * 2, 12, 0); if (M || (z[1] - z[i + 1]) * z[1] > 0) near++; if (M) { bv = M.v - t * 2; best = SETS[k]; } }
      }
    }
    return best && { plan: best, v: bv };
  };
  /*
   * La regla del x1: un gol que va de la pared derecho al arco, sin que nadie la vuelva a tocar, no
   * vale. La pared sí vale para el rifle, para acomodarse o para hacer pasar de largo al rival. Hay que entrar con rifle, oleando o encontrando el espacio. `dirty` = la pelota viene de
   * rebote; se limpia cuando alguien la toca. Un gol así, para él, es regalar la pelota.
   */
  Brain.prototype.bounced = function (s, vx, vy, was) {
    if (this.W.hit) was = 0; // la X también es tocarla, aunque pegue a unos píxeles
    var R = this.W.pr + this.W.br + 0.6, a = s[0] - s[4], b = s[1] - s[5]; if (a * a + b * b < R * R) return 0; a = s[0] - s[8]; b = s[1] - s[9]; if (a * a + b * b < R * R) return 0;
    return vy * s[3] < 0 && Math.abs(vy) > 0.3 && Math.abs(s[1]) > this.top - this.W.br - 9 ? 1 : was;
  };
  /** Mira la pelota de verdad, cuadro por cuadro. */
  Brain.prototype.track = function (s) { var q = this.seenBall, bd = this.W.bd; this.W.hit = q && hyp(s[2] / bd - q[2], s[3] / bd - q[3]) > 3.5 && Math.min(hyp(q[0] - s[4], q[1] - s[5]), hyp(q[0] - s[8], q[1] - s[9])) < this.W.pr + this.W.br + 9 ? 1 : 0; if (q && hyp(s[0] - q[0] - q[2], s[1] - q[1] - q[3]) < 12) this.dirt = this.bounced(s, q[2], q[3], this.dirt); else this.dirt = 0; this.seenBall = [s[0], s[1], s[2], s[3]]; };
  /** Con un rifle en marcha, la tecla de este cuadro; si no, -1. */
  Brain.prototype.next = function (s) {
    if (s) this.track(s);
    if (!this.macro) return -1; var P = this.macro.path, n = this.macro.at || 0; if (P && s && n && hyp(s[0] - P[n * 2], s[1] - P[n * 2 + 1]) > 7) { this.macro = null; return -1; } this.macro.at = n + 1; var k = this.macro.shift(); if (!this.macro.length) this.macro = null; return k; };

  /**
   * Cada decisión anota dónde cree que vas a estar en 18 cuadros, según tu copia y según el
   * manual, y después mira quién acertó. De ahí sale cuánto le cree a cada una.
   */
  Brain.prototype.check = function (s, tick) {
    var j = 8 - this.me * 4, P = this.pend, k, q, E = this.err, self = this, e;
    while (P.length && P[0].t <= tick) { k = P.shift(); if (k.t < tick - 3) continue; for (q = 0; q < k.p.length; q++) { e = Math.min(80, hyp(k.p[q][0] - s[j], k.p[q][1] - s[j + 1])); E[q] += (e - E[q]) * 0.02; } }
    if (!this.useNet || !this.plan) return;
    var far = function (op) { var z = self.tmp, t, a = 0, b = 0, m = self.me; z.set(s); for (t = 0; t < 18; t++) { if (t % 3 === 0) { a = self.act(z, m, self.plan, t); b = self.act(z, self.opp, op, t); } if (m) Sim.step(self.W, z, b & 15, 0, a & 15, 0); else Sim.step(self.W, z, a & 15, 0, b & 15, 0); } return [z[j], z[j + 1]]; };
    P.push({ t: tick + 18, p: this.M.slice(0, this.human ? 5 : this.mind ? 4 : 3).map(far) });
  };
  /** Peso de cada manera de jugar del rival: la que viene adivinando mejor pesa más. */
  Brain.prototype.mix = function () {
    if (!this.useNet) return [0.5, 0.5, 0, 0, 0];
    var E = this.err, n = this.human ? 5 : this.mind ? 4 : 3, m = 1e9, t = 0, a = [0, 0, 0, 0, 0], q; for (q = 0; q < n; q++) if (E[q] < m) m = E[q];
    for (q = 0; q < n; q++) t += a[q] = Math.exp(-(E[q] - m) / 2.2) * (q === 3 ? this.selfW : 1); for (q = 0; q < n; q++) a[q] /= t; return a;
  };
  /*
   * Lo que le funciona contra vos. Cada jugada que hace se anota con la zona y si te tenía encima;
   * un segundo y medio después mira cómo terminó, y los goles pesan mucho más. Lo que sale bien
   * sube, lo que le robás baja, y queda guardado para la próxima.
   */
  var GUSTO = 14;
  Brain.prototype.tag = function (pl, s) { var g = this.me ? -1 : 1, i = 4 + this.me * 4, j = 8 - this.me * 4, x = s[0] * g / this.gx; return (pl.k === 11 ? 'amague' : pl.n || 'k' + pl.k) + (x < -0.33 ? 'a' : x < 0.33 ? 'b' : 'c') + (hyp(s[i] - s[j], s[i + 1] - s[j + 1]) < 60 ? 1 : 0); };
  Brain.prototype.taste = function (pl, s) { return this.liked(pl, s) + this.flair(pl, s); };
  /** Ganas de picarla: la prueba unas cuantas veces de cada forma; después manda si le funcionó o no. */
  Brain.prototype.flair = function (pl, s) { var q = pl.k === 15 ? pl.then : pl; return q && q.k === 12 && hyp(s[4] - s[8], s[5] - s[9]) < 130 && hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 45 ? this.pica * Math.max(0.35, 1 - ((this.exp[this.tag(pl, s)] || [0, 0])[1]) / 10) : 0; };
  Brain.prototype.liked = function (pl, s) { var q = this.exp[this.tag(pl.k === 0 ? pl.then : pl, s)]; return q ? q[0] * GUSTO * Math.min(1, q[1] / 8) : 0; };
  Brain.prototype.note = function (s, tick) {
    var D = this.done, d, v; while (D.length && D[0].t + 90 <= tick) { d = D.shift(); v = Math.max(-1, Math.min(1, (this.worth(s) - d.v) / 90)); this.feel(d.tag, v, 1); }
    if (this.plan && tick - this.lastNote >= 20 && hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 60) { this.lastNote = tick; D.push({ t: tick, v: this.worth(s), tag: this.tag(this.plan.k === 0 ? this.plan.then : this.plan, s) }); }
  };
  Brain.prototype.feel = function (tag, v, w) { var q = this.exp[tag] || (this.exp[tag] = [0, 0]); q[1] = Math.min(60, q[1] + w); q[0] += (v - q[0]) * Math.min(0.5, w / (q[1] + 4)); };
  /** Terminó en gol: premia o castiga lo que venía haciendo. */
  /**
   * Con qué estilo te juega. Hay varias redes, entrenadas distinto, y cada una puede suponer que
   * reaccionás rápido o lento. Después de cada gol anota cómo le fue (un gol rápido vale más) y
   * elige: casi siempre lo que mejor le anda con vos, y de vez en cuando prueba lo que menos usó.
   */
  Brain.prototype.pickStyle = function () {
    if (!this.star) return; var n = this.star.play.length, i, q, b = -1, bv = -1e9, v, T = 1; for (i = 0; i < n * 2; i++) if (this.exp['red2e' + i + 'a0']) T += this.exp['red2e' + i + 'a0'][1];
    for (i = 0; i < n * 2; i++) { q = this.exp['red2e' + i + 'a0'] || [0, 0]; v = (q[0] * q[1] + 0.7 * 3) / (q[1] + 3) + 0.45 * Math.sqrt(Math.log(T + 1) / (q[1] + 1)) - i * 0.03 + Math.random() * 0.05; if (v > bv) { bv = v; b = i; } }
    this.style = b; this.seeHe = b % 2 ? 4 : 9; if (this.core) this.core.lay(3, this.star.play[b >> 1]);
  };
  Brain.prototype.judgeStyle = function (mine, ticks) { if (this.ace && this.style >= 0) this.feel('red2e' + this.style + 'a0', mine ? 0.4 + 0.6 * Math.exp(-ticks / 1200) : -1, 1); };
  Brain.prototype.goal = function (mine) { var D = this.done, i; for (i = Math.max(0, D.length - 5); i < D.length; i++) this.feel(D[i].tag, mine ? 1 : -1, 2); D.length = 0; this.lastNote = -99; this.pend.length = 0; };
  Brain.prototype.save = function () { var o = this.net.save(), k, e = {}; for (k in this.exp) e[k] = [Math.round(this.exp[k][0] * 1000) / 1000, this.exp[k][1]]; o.exp = e; if (this.core) o.you = this.core.you(); else if (this.seat) o.you = this.seat; o.err = this.err.slice(0, 3).map(function (v) { return Math.round(v * 100) / 100; }); o.errI = Math.round(this.err[3] * 100) / 100; o.errP = Math.round(this.err[4] * 100) / 100; return o; };
  /** Decide. `s` es el estado visto; devuelve dirección | patada. */
  /**
   * Inventar. Toma la mejor idea que tiene, anota las teclas que usaría en el próximo medio
   * segundo y les cambia pedazos al azar: otra dirección, una X antes o después, frenar. Cada
   * versión se juega en la cabeza; la que mejora pasa a ser la nueva base y se sigue desde ahí.
   * De acá salen jugadas que nadie le enseñó.
   */
  Brain.prototype.invent = function (s, plan, v0, judge, op, t0) {
    var n = 8, q = [], z = this.tmp2 || (this.tmp2 = new Float64Array(16)), W = this.W, m = this.me, t, a = 0, b = 0, k, j, c, base, cv, v, self = this, tail = plan.k === 15 ? plan.then : plan;
    if (plan.k === 15) for (k = 0; k < n; k++) { j = k + Math.floor(plan.o / 4); q.push(j < plan.q.length ? plan.q[j] : plan.q[plan.q.length - 1] & 15); }
    else { z.set(s); for (t = 0; t < n * 4; t++) { if (t % 4 === 0) { a = this.act(z, m, plan, t); q.push(a); } if (t % 3 === 0) b = this.act(z, this.opp, op, t); if (m) Sim.step(W, z, b & 15, b >> 4 && t % 3 < 2 ? 1 : 0, a & 15, a >> 4 && t % 4 < 3 ? 1 : 0); else Sim.step(W, z, a & 15, a >> 4 && t % 4 < 3 ? 1 : 0, b & 15, b >> 4 && t % 3 < 2 ? 1 : 0); } }
    if (tail.k === 0 || tail.k === 11) tail = tail.then || tail.b || MAN;
    var make = function (seq) { return { k: 15, q: seq, o: 0, then: tail, n: 'invento' }; }, pool = [];
    if (this.core) {
      this.core.from(s, q, tail, this.lastKey, 72);
      for (k = 0; k < this.ideas * this.fast && clock() - t0 < this.budget; k += 12) this.core.climb(12);
      this.tried += k; this.spent += clock() - t0; pool = this.core.found(3).reverse();
    } else {
    base = q; cv = this.roll(s, make(q), op, 72) - this.wobble(make(q), s);
    for (k = 0; k < this.ideas && clock() - t0 < this.budget; k++) {
      c = base.slice(); var cuts = 1 + Math.floor(Math.random() * 2);
      while (cuts--) { j = Math.floor(Math.random() * n); var len = 1 + Math.floor(Math.random() * 3), kind = Math.random(), d = kind < 0.45 ? (c[j] & 15 ? ((c[j] & 15) - 1 + (Math.random() < 0.5 ? 1 : 7)) % 8 + 1 : 1 + Math.floor(Math.random() * 8)) : kind < 0.9 ? Math.floor(Math.random() * 9) : 0, x = Math.random() < 0.3 ? KICK : 0; while (len-- && j < n) { c[j] = d | x; x = 0; j++; } }
      v = this.roll(s, make(c), op, 72) - this.wobble(make(c), s); if (v > cv) { cv = v; base = c; pool.push(c); }
    }
    this.tried += k; this.spent += clock() - t0;
    }
    var best = null, bv = v0; // las últimas mejoras rinden examen contra todas las maneras de jugar
    for (k = pool.length - 1; k >= 0 && k >= pool.length - 3; k--) { c = make(pool[k]); v = judge(c, 78) + this.taste(c, s) - this.wobble(c, s); if (v > bv + 2) { bv = v; best = c; } }
    return best && { plan: best, v: bv };
  };
  /** Ve tarde, como cualquiera: con lo último que vio imagina dónde está cada cosa ahora. Lo propio lo sabe exacto. */
  Brain.prototype.guess = function (s, now, lag) {
    var z = Float64Array.from(s), W3 = this.mix(), op = this.M[W3.indexOf(Math.max.apply(null, W3))], t, b = 0, m = this.me, i = 4 + m * 4, k; z[12] = z[13] = z[14] = z[15] = 0;
    for (t = 0; t < lag; t++) { if (t % 3 === 0) b = this.act(z, this.opp, op, t); if (m) Sim.step(this.W, z, b & 15, b >> 4 && t % 3 < 2 ? 1 : 0, 0, 0); else Sim.step(this.W, z, 0, 0, b & 15, b >> 4 && t % 3 < 2 ? 1 : 0); }
    for (k = 0; k < 4; k++) z[i + k] = now[i + k]; z[12] = z[13] = z[14] = z[15] = 0; return z;
  };
  /*
   * Ayudantes: mientras se ve una jugada, otros núcleos ya van pensando la que sigue. Reciben
   * cómo va a estar la cancha en la próxima decisión y devuelven su mejor idea, que igual
   * tiene que ganarles a las demás con la cancha de verdad.
   */
  /*
   * Tus teclas. De un cuadro al otro, cuánto cambió tu velocidad dice exactamente qué dirección
   * estás apretando y si tenés la X apretada. Una tecla no se suelta al instante: suponer que
   * seguís así unos cuadros más, y recién después adivinar, yerra la mitad.
   */
  Brain.prototype.press = function (d, x) {
    var b = 12 + this.opp * 2; this.key = d < 0 ? null : { d: d, x: !!x }; if (this.core) this.core.x.hold_(d < 0 ? -1 : d, x ? 1 : 0, 0); this.M = d < 0 ? this.models : this.models.map(function (m) { return { k: 17, d: d | (x ? KICK : 0), n: HOLDK, then: m }; }); return b;
  };
  /**
   * Una tecla tuya, para aprender. Además de la cancha mira qué apretabas hace un ratito: así
   * aprende cuándo cambiás y para dónde, que es lo que le sirve para adelantarse.
   */
  Brain.prototype.study = function (s, d, x) {
    this.net.learn(s, this.opp, d, x); if (!this.core) return; var L = this.keys, h = L.length > 7 ? L[L.length - 2 - Math.floor(Math.random() * Math.min(7, L.length - 1))] : null;
    this.core.S.set(s); if (h) this.core.x.hold_(h.d, h.x, (L.n - h.n + 1) * 3); else this.core.x.hold_(-1, 0, 0);
    this.core.x.study(this.opp, d, x ? 1 : 0, 4, 0.01); L.n = (L.n || 0) + 1; L.push({ d: d, x: x ? 1 : 0, n: L.n }); if (L.length > 12) L.shift(); this.core.x.hold_(d, x ? 1 : 0, 0);
  };
  Brain.prototype.ahead = function (s) {
    if (!this.plan || this.macro) return null; var z = Float64Array.from(s), W3 = this.mix(), op = this.M[W3.indexOf(Math.max.apply(null, W3))], m = this.me, a = this.act(z, m, this.plan, 0), b = this.act(z, this.opp, op, 0), t, r; z[12] = z[13] = z[14] = z[15] = 0;
    for (t = 0; t < this.every; t++) { var ak = a >> 4 && t < this.every - 1 ? 1 : 0, bk = b >> 4 && t % 3 < 2 ? 1 : 0; r = m ? Sim.step(this.W, z, b & 15, bk, a & 15, ak) : Sim.step(this.W, z, a & 15, ak, b & 15, bk); if (r) return null; }
    z[12] = z[13] = z[14] = z[15] = 0; return { s: z, plan: this.plan, err: this.err, every: this.every, rf: this.rf, key: this.key, last: a };
  };
  Brain.prototype.dream = function (job) { this.plan = job.plan; this.err = job.err; this.every = job.every; this.rf = job.rf; this.lastKey = job.last; if (job.key) this.press(job.key.d, job.key.x); else this.press(-1); this.think(job.s, job.s, 0); return this.plan; };
  /** Mover como una persona: cada volantazo cuesta un poco, así no tiembla por diferencias que no valen nada. */
  Brain.prototype.twist = function (a, b) { a &= 15; b &= 15; if (!a || !b || a === b) return 0; var d = Math.abs(a - b); d = Math.min(d, 8 - d); return d < 2 ? 0 : d === 2 ? 1 : 3; };
  Brain.prototype.wobble = function (pl, s) { var c = this.twist(this.lastKey, pl.k === 15 ? pl.q[Math.min(pl.q.length - 1, pl.o >> 2)] : this.act(s, this.me, pl, 0)), i; if (pl.k === 15) for (i = (pl.o >> 2) + 1; i < pl.q.length; i++) c += this.twist(pl.q[i - 1], pl.q[i]) * 0.6; return c * this.calm; };
  /**
   * La red manda: mira la cancha y aprieta. No imagina nada, así que tarda menos de una décima de
   * milisegundo. Si ve con atraso (nivel Pro), lo propio lo sabe exacto y el resto es lo último
   * que vio, igual que cuando se entrenó.
   */
  Brain.prototype.reflex = function (s, now) {
    this.macro = null; this.plan = null; this.thinks++; var z = this.rz || (this.rz = new Float64Array(16)), i = 4 + this.me * 4, k; z.set(s); if (now) for (k = 0; k < 4; k++) z[i + k] = now[i + k]; z[12] = z[13] = z[14] = z[15] = 0;
    this.core.C[43] = this.lag; this.core.x.setdirt(this.dirt);
    // Nada de quedarse esperando: si la pelota no se movió en un segundo va a buscarla, y si está trabada la saca jugando.
    if (hyp(s[0] - this.ax, s[1] - this.ay) > 9) { this.ax = s[0]; this.ay = s[1]; this.still = 0; } else this.still++;
    if (this.still > 20 && this.still < 1e6) { k = this.core.act(z, this.me, hyp(s[0] - z[i], s[1] - z[i + 1]) > 34 ? MEET : this.still % 40 < 20 ? HOLD : ACE, 0); return this.lastKey = k; }
    // Pensar: con la pelota cerca y en campo para definir, busca una levantada que termine en gol seguro contra lo que harías vos.
    if (this.deep && !this.lag) {
      var g = this.me ? -1 : 1; if (this.idea && this.idea.length) { // tiene una en marcha: la revisa con la cancha de ahora antes de seguir
        k = this.idea; if (this.holds(z, k)) { this.hits = (this.hits || 0) + 1; return this.lastKey = this.idea.shift(); } this.idea = null;
      }
      if (hyp(s[0] - z[i], s[1] - z[i + 1]) < 44 && s[0] * g > -this.gx * 0.75) {
        this.idea = this.core.ponder(z, this.deep, this.foes()); if (this.idea) { this.ideas2 = (this.ideas2 || 0) + 1; return this.lastKey = this.idea.shift(); }
      }
    }
    k = this.core.act(z, this.me, ACE, 0); if (k & KICK) { this.core.S.set(z); if (this.core.x.dirtyshot(k & 15)) k &= 15; } return this.lastKey = k;
  };
  /** Las copias tuyas contra las que tiene que servir una jugada: la que aprende de vos, el que te sale a cortar y el que se queda. */
  Brain.prototype.foes = function () { return this.M === this.models ? [YOU, MEET, KEEP] : [this.M[2], FOE2, FOE3].map(function (m, i) { return i ? { k: 17, d: this.key ? this.key.d : 0, n: HOLDK, then: m } : m; }, this); };
  /** ¿La jugada que venía haciendo todavía termina en gol? */
  Brain.prototype.holds = function (z, L) { var q = this.core.check(z, L, this.foes()); return q; };
  Brain.prototype.think = function (s, now, held) {
    if (this.ace) { this.arm(); if (this.core && this.star) return this.reflex(s, now); }
    var t0 = clock(); this.arm();
    this.macro = null; if (now && now !== s && this.lag) s = this.guess(s, now, this.lag);
    var L = this.plans(s), best = null, bv = -1e18, i, k, v, top = [], W3 = this.mix(), near = hyp(s[0] - s[4 + this.me * 4], s[1] - s[5 + this.me * 4]) < 60, self = this;
    if (this.plan && this.plan.k === 15) { this.plan.o += this.every; if (this.plan.o >= this.plan.q.length * 4) this.plan = this.plan.then; }
    if (this.plan && this.plan.k !== 11) L.push(this.plan);
    if (!this.dreamer) { // un ayudante sólo imagina: esto es cosa del que juega
    // Pelota trabada (los dos empujando contra la pared): suelta y entra por otro lado.
    if (hyp(s[0] - this.ax, s[1] - this.ay) > 14) { this.ax = s[0]; this.ay = s[1]; this.still = 0; } else this.still++;
    if (this.still > 42 && near) { this.still = 0; this.shake = 7; this.sd = 1 + Math.floor(Math.random() * 8); }
    if (this.shake > 0) { this.shake--; this.plan = null; return this.shake > 2 ? this.sd : (this.sd + 3) % 8 + 1 | KICK; }
    }
    // Cada jugada se mide contra las maneras de jugar que puede tener el rival. Cuenta el promedio
    // y también la peor: una jugada que sólo anda si el otro se equivoca no sirve.
    var judge = function (pl, N) { var a = 0, lo = 1e9, q, x; for (q = 0; q < 5; q++) { if (W3[q] < 0.08) continue; x = self.roll(s, pl, self.M[q], N); a += x * W3[q]; if (x < lo) lo = x; } return a * 0.75 + lo * 0.25; };
    var main = W3.indexOf(Math.max.apply(null, W3));
    if (this.core) { // las mismas cuentas, adentro del núcleo
      var rv = [], rw = []; for (i = 0; i < 5; i++) { k = (main + i) % 5; if (W3[k] >= 0.08) { rv.push(this.M[k]); rw.push(W3[k]); } }
      this.core.rivals(rv, rw); judge = function (pl, N) { return self.core.judge(s, pl, N); };
    }
    for (i = 0; i < L.length; i++) top.push([this.roll(s, L[i], this.M[main], 66) + this.taste(L[i], s) + (L[i] === this.plan ? this.w[8] : 0), L[i]]);
    top.sort(function (a, b) { return b[0] - a[0]; }); var n1 = Math.min(near ? 9 : 7, top.length), C = top.slice(0, n1).map(function (x) { return x[1]; }); if (this.lead && C.indexOf(ACE) < 0) C.unshift(ACE);
    if (near) { // amagues: empezar para un lado y salir por otro
      for (i = 0; i < 3 && i < n1; i++) for (k = 0; k < 3 && k < n1; k++) if (i !== k && C[i].k !== 0 && C[k].k !== 11) C.push({ k: 11, n: i ? 9 : 15, a: C[k], b: C[i], name: 'amague' });
    }
    if (this.tips) { for (i = 0; i < this.tips.length; i++) C.unshift(this.tips[i]); this.tips = null; }
    var order = [];
    for (i = 0; i < C.length; i++) { if (i > 3 && clock() - t0 > this.budget) break; /* en una PC lenta, piensa menos antes que trabarla */ v = judge(C[i], 78) + this.taste(C[i], s) - this.wobble(C[i], s) + (C[i] === this.plan ? this.w[8] : 0) + (C[i] === ACE ? this.lead : 0); order.push([v, C[i]]); if (v > bv) { bv = v; best = C[i]; } }
    this.thinks++;
    var from = best, versus = this.M[main];
    if (this.dreamer) { // cada ayudante arranca de otra idea y contra otro rival, para no pensar todos lo mismo
      order.sort(function (a, b) { return b[0] - a[0]; }); from = order[Math.min(order.length - 1, this.dreamer - 1)][1];
      if (this.dreamer % 2 === 0) { var two = -1; for (i = 0; i < 5; i++) if (i !== main && W3[i] > 0.1 && (two < 0 || W3[i] > W3[two])) two = i; if (two >= 0) versus = this.M[two]; }
    }
    if (this.ideas) { if (this.lead && this.core && this.star && !this.dreamer) from = ACE; var I = this.invent(s, from, bv, judge, versus, t0); if (I) { best = I.plan; bv = I.v; } }
    if (this.rf && !held && !this.dreamer && Math.random() < this.rf) {
      // El rifle es cosa de dedos: se ejecuta sobre lo que tiene en los pies, no sobre lo que vio tarde.
      var z = now || s; if (now && now !== s) { z = Float64Array.from(now); var j = 8 - this.me * 4; for (i = 0; i < 4; i++) z[j + i] = s[j + i]; }
      var M = this.rifle(z, bv), D = this.drill(z, M ? M.v : bv, 260, held); if (D) { M = D; this.drills = (this.drills || 0) + 1; } if (M) { this.macro = M; this.rifles = (this.rifles || 0) + 1; this.plan = null; this.score = M.v; return this.next(); }
      var P = this.setup(z, bv); if (P) { this.plan = P.plan; this.score = P.v; this.sets = (this.sets || 0) + 1; return this.act(z, this.me, P.plan, 0); }
    }
    this.plan = best; this.score = bv; return this.lastKey = this.act(s, this.me, best, 0);
  };
  var HOLDK = 8, FOE2 = MEET, FOE3 = KEEP;
  var MODELS = [MAN, HOLD, NET, SELF, PERSON];
  // Evo IV · Reflejo — pesos entrenados (noche 02/01). Mejoran el cerebro de
  // criterio, aunque con la red activada quedan parejos con los de antes.
  // Para volver al anterior, descomentá la línea de abajo y borrá la de Evo IV.
  // var WEIGHTS = [0.9, 0.8, 0.48, 1.05, 0.97, 0.28, 0.3, 9, 3, 0.5, 0.45, 1.8, 0.2];
  var WEIGHTS = [0.86021, 0.5295, 0.27975, 0.8909, 1.67723, 0.18316, 0.51817, 18.48549, 1.95976, 0.63992, 0.63821, 1.49674, 0.16235];
  /* Reflejos de cada nivel: cada cuántos cuadros decide, con cuánto atraso ve y cada cuánto se equivoca. */
  var LEVELS = [
    { id: 'facil', every: 14, see: 22, err: 0.24, rf: 0 },
    { id: 'medio', every: 10, see: 15, err: 0.13, rf: 0.25 },
    { id: 'dificil', every: 8, see: 9, err: 0.06, rf: 0.6 },
    { id: 'pro', every: 3, see: 6, err: 0.02, rf: 0.9, keys: 1, ace: 1 },
    { id: 'imbatible', every: 3, see: 0, err: 0, rf: 1, keys: 1, ace: 1 }
  ];
  var api = { LEVELS: LEVELS, Brain: Brain, Net: Net, WEIGHTS: WEIGHTS, aim: aim, KICK: KICK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HXBot = api;
})(typeof window !== 'undefined' ? window : this);
