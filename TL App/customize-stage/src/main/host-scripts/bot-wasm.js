/*
 * El puente con el núcleo compilado (bot-core.js). El cerebro anda igual sin él, sólo que
 * imagina muchas menos jugadas. Cada bot tiene su propia memoria; el programa se compila una vez.
 */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports, CODE = node ? require('./bot-core.js') : root.HXCore, mod = null, want = null, spare = [], sync = node || typeof document === 'undefined';
  function bytes() { var t = atob(CODE), b = new Uint8Array(t.length), i; for (i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; }
  /** Compila en segundo plano (la página no deja hacerlo de golpe). `cb` avisa cuando está. */
  function ready(cb) {
    if (mod) return cb && cb(true); if (typeof WebAssembly === 'undefined' || !CODE) return cb && cb(false);
    if (sync) { try { mod = new WebAssembly.Module(bytes()); } catch (e) { mod = null; } return cb && cb(!!mod); }
    if (!want) want = WebAssembly.compile(bytes()).then(function (m) { return more(m).then(function () { mod = m; return true; }); }).catch(function () { return false; });
    want.then(function (ok) { if (cb) cb(ok); });
  }
  /* La página tampoco deja armar uno de golpe: siempre hay uno hecho de antes, esperando. */
  function more(m) { return WebAssembly.instantiate(m, {}).then(function (x) { spare.push(x); }); }
  var KEYS = ['pr', 'pb', 'pm', 'pd', 'pa', 'pka', 'pkd', 'ks', 'kb', 'br', 'bb', 'bm', 'bd'];
  function Core(B, made) {
    var X = this.x = made.exports, M = X.memory.buffer, W = B.W, k, i;
    var f64 = function (p, n) { return new Float64Array(M, p, n); }, f32 = function (p, n) { return new Float32Array(M, p, n); };
    this.C = f64(X.cfg(), 64); this.S = f64(X.state(), 16); for (i = 0; i < KEYS.length; i++) this.C[i] = W[KEYS[i]];
    var C = this.C; C[13] = B.gx; C[14] = B.gh; C[15] = B.top; C[16] = B.re; C[17] = B.vt; C[18] = B.me; C[22] = B.vnet ? 1 : 0;
    for (k = 0; k < 2; k++) {
      var P = W.P[k], S = W.S[k], V = W.V[k], Q = W.Q[k]; if (P.length > 16 || S.length > 96 || V.length > 96 || Q.length > 16 || W.goals.length > 4) throw new Error('cancha grande');
      P.forEach(function (a, n) { f64(X.tP(k) + n * 32, 4).set(a); }); V.forEach(function (a, n) { f64(X.tV(k) + n * 24, 3).set(a); }); Q.forEach(function (a, n) { f64(X.tQ(k) + n * 40, 5).set(a); });
      S.forEach(function (o, n) { f64(X.tS(k) + n * 152, 17).set([o.x0, o.y0, o.x1, o.y1, o.b, o.bias, o.arc ? 1 : 0, o.nx, o.ny, o.cx, o.cy, o.r, o.t0x, o.t0y, o.t1x, o.t1y, o.big ? 1 : 0]); });
      new Uint8Array(M, X.tN(k), 2400).set(W.near[k]); X.counts(k, P.length, S.length, V.length, Q.length);
    }
    W.goals.forEach(function (g, n) { f64(X.tG() + n * 32, 4).set([g.a[0], Math.min(g.a[1], g.b[1]), Math.max(g.a[1], g.b[1]), g.red ? 1 : 0]); }); X.goals(W.goals.length);
    // Las redes: el cerebro las guarda con una fila por salida; acá van por entrada, rellenadas de a 4.
    [B.vnet, B.mind, B.human, B.star && B.star.play[0], B.star && B.star.worth].forEach(function (N, q) { if (N) this.lay(q, N); }, this);
    // Tu copia: seis pedazos que empiezan siendo la red de personas y cambian con tus teclas.
    X.seat(); this.parts = []; if (B.human) { var n5 = B.human.s[0], k5 = B.human.s[1]; [40 * ((n5 + 3) & ~3), n5, n5 * ((k5 + 3) & ~3), k5, k5 * 12, 10].forEach(function (len, w) { this.parts.push(f32(X.netpart(5, w), len)); }, this); }
    this.own = [f64(X.own(0), 340), f64(X.own(1), 200)]; f64(X.own(2), 340).set(B.base.a); f64(X.own(3), 200).set(B.base.b);
    this.pf = f64(X.plan(0), 256 * 16); this.pi = new Int32Array(M, X.plan(0), 256 * 32); this.pool = new Int32Array(M, X.pool(), 24);
    X.ready(); X.seed(Math.floor(Math.random() * 4e9) + 1); this.B = B; this.map = new Map(); this.n = 4; this.sync();
    this.put(0, { k: 3 }); this.put(1, { k: 5 }); this.put(2, { k: 10, x: -0.9, y: 0 }); this.put(3, { k: 10, x: 0.9, y: 0 });
  }
  /** Pone la red `N` en el lugar `q`. */
  Core.prototype.lay = function (q, N) {
    var X = this.x, M = X.memory.buffer, n = N.s[0], k2 = N.s[1], o = N.F.length, ni = N.A.length / n; X.net(q, ni, n, k2, o);
    var put = function (w, A, a, b) { var K = (b + 3) & ~3, T = new Float32Array(M, X.netpart(q, w), a * K), i2, j; for (i2 = 0; i2 < a; i2++) for (j = 0; j < b; j++) T[i2 * K + j] = N.col ? A[i2 * b + j] : A[j * a + i2]; };
    put(0, N.A, ni, n); new Float32Array(M, X.netpart(q, 1), n).set(N.B); put(2, N.C, n, k2); new Float32Array(M, X.netpart(q, 3), k2).set(N.D); put(4, N.E, k2, o); new Float32Array(M, X.netpart(q, 5), o).set(N.F);
  };
  /** Lo que cambia entre decisión y decisión: lo aprendido de vos y los ajustes. */
  Core.prototype.sync = function () {
    var B = this.B, C = this.C; C[19] = B.hold; C[20] = B.vm; C[23] = B.edge; C[24] = B.rf ? 1 : 0; C[25] = B.calm; C[26] = B.br4; C[43] = 0; C[44] = B.seeHe; C[45] = B.star ? B.vs : 0;
    for (var i = 0; i < B.w.length; i++) C[27 + i] = B.w[i] || 0; this.own[0].set(B.net.a); this.own[1].set(B.net.b); this.map.clear(); this.n = 4;
  };
  /* Un plan: 8 decimales (x y f d r n c s) y 16 enteros (k then a b o qn tecla - q[8]). */
  Core.prototype.put = function (i, p) {
    var F = this.pf, I = this.pi, f = i * 16, n = i * 32 + 16, k;
    F[f] = p.x || 0; F[f + 1] = p.y || 0; F[f + 2] = p.f || 0; F[f + 3] = p.d || 0; F[f + 4] = p.r || 0; F[f + 5] = typeof p.n === 'number' ? p.n : 0; F[f + 6] = p.c || 0; F[f + 7] = p.s || 0;
    I[n] = p.k; I[n + 1] = p.then ? this.id(p.then) : 0; I[n + 2] = p.a ? this.id(p.a) : 0; I[n + 3] = p.b ? this.id(p.b) : 0; I[n + 4] = p.o || 0; I[n + 5] = p.q ? p.q.length : 0; I[n + 6] = p.d | 0;
    if (p.q) for (k = 0; k < 8; k++) I[n + 8 + k] = p.q[k] | 0;
  };
  Core.prototype.id = function (p) { var i = this.map.get(p); if (i !== undefined) return i; if (this.n > 248) { this.map.clear(); this.n = 4; } i = this.n++; this.map.set(p, i); this.put(i, p); return i; };
  Core.prototype.roll = function (s, pl, op, N) { this.S.set(s); this.x.setdirt(this.B.dirt); var a = this.id(pl), b = this.id(op); return this.x.roll(a, b, N); };
  Core.prototype.act = function (s, p, pl, t) { this.S.set(s); return this.x.actc(p, this.id(pl), t); };
  Core.prototype.worth = function (s, d) { this.S.set(s); return this.x.worthc(d ? 1 : 0); };
  /** Contra quién se prueba lo que viene: maneras de jugar y sus pesos. */
  Core.prototype.rivals = function (ops, w) { var n = ops.length, I = new Int32Array(this.x.memory.buffer, this.x.rivals(n), 5), F = new Float64Array(this.x.memory.buffer, this.x.rivalw(), 5), i; for (i = 0; i < n; i++) { I[i] = this.id(ops[i]); F[i] = w[i]; } };
  Core.prototype.judge = function (s, pl, N) { this.S.set(s); this.x.setdirt(this.B.dirt); return this.x.judge(this.id(pl), N); };
  /** Empieza a inventar desde las teclas `q` y la jugada `tail`. */
  Core.prototype.from = function (s, q, tail, last, N) { this.S.set(s); this.x.setdirt(this.B.dirt); this.last = last; this.N = N; this.put(250, { k: 15, q: q, o: 0, then: tail }); return this.x.climb0(last, N); };
  Core.prototype.climb = function (tries) { return this.x.climb(tries, this.last, this.N); };
  Core.prototype.found = function (n) { var L = [], k, c = this.x.npool(), m = this.pi[250 * 32 + 21]; for (k = 0; k < c && k < n; k++) L.push(Array.from(this.pool.subarray(k * 8, k * 8 + m))); return L; };
  /** Piensa: una levantada o un amague que termine en un remate al que nadie llega. Lista de teclas (una cada 3 cuadros) o null. */
  Core.prototype.ponder = function (s, tries, ops) { this.S.set(s); this.x.setdirt(this.B.dirt); this.put(252, { k: 20 }); var o = ops.map(this.id, this), n = this.x.ponder(tries, o[0], o.length > 1 ? o[1] : -1, o.length > 2 ? o[2] : -1); return n ? Array.from(new Int32Array(this.x.memory.buffer, this.x.think_keys(), n)) : null; };
  Core.prototype.check = function (s, L, ops) { this.S.set(s); this.x.setdirt(this.B.dirt); new Int32Array(this.x.memory.buffer, this.x.ask_keys(), 13).set(L.slice(0, 13)); var o = ops.map(this.id, this); return this.x.still_on(L.length, o[0], o.length > 1 ? o[1] : -1, o.length > 2 ? o[2] : -1) === 1; };
  /** Tu copia en texto, para guardarla; y volver a ponerla. */
  Core.prototype.you = function () { var n = 0, at = 0, k, a, t = ''; this.parts.forEach(function (p) { n += p.length; }); a = new Float32Array(n); this.parts.forEach(function (p) { a.set(p, at); at += p.length; }); a = new Uint8Array(a.buffer); for (k = 0; k < a.length; k++) t += String.fromCharCode(a[k]); return btoa(t); };
  Core.prototype.sit = function (text) {
    this.x.seat(); if (!text || !this.parts.length) return false; var n = 0, at = 0, k, t, a; this.parts.forEach(function (p) { n += p.length; });
    try { t = atob(text); } catch (e) { return false; } if (t.length !== n * 4) return false; a = new Uint8Array(t.length); for (k = 0; k < t.length; k++) a[k] = t.charCodeAt(k); a = new Float32Array(a.buffer);
    for (k = 0; k < n; k++) if (!(Math.abs(a[k]) < 50)) return false; // roto: mejor arrancar de la red de personas
    this.parts.forEach(function (p) { p.set(a.subarray(at, at + p.length)); at += p.length; }); return true;
  };
  var api = { ready: ready, make: function (B) { if (!mod || !sync && !spare.length) return null; try { var x = sync ? new WebAssembly.Instance(mod, {}) : spare.pop(); if (!sync) more(mod).catch(function () { /* queda el que hay */ }); return new Core(B, x); } catch (e) { return null; } } };
  if (node) module.exports = api; else root.HXWasm = api;
})(typeof window !== 'undefined' ? window : this);
