/*
 * Simulador de la física de HaxBall para un x1, sin dibujo ni red.
 *
 * El bot lo usa para «imaginar» cientos de jugadas antes de decidir. Respeta el
 * mismo orden que el juego: patada, aceleración, movimiento, freno y choques.
 *
 * El estado son 16 números: pelota (x y vx vy), rojo (x y vx vy), azul (x y vx vy)
 * y, por jugador, si tenía la patada apretada y si todavía le queda sin usar.
 */
(function (root) {
  'use strict';
  var BITS = { all: 63, ball: 1, red: 2, blue: 4, redKO: 8, blueKO: 16, wall: 32, kick: 64, score: 128 };
  function mask(a, def) { if (a == null) return def; var m = 0; for (var i = 0; i < a.length; i++) m |= BITS[a[i]] || 0; return m; }
  var D = Math.SQRT1_2;
  // 0 quieto; 1..8 en sentido horario desde la derecha.
  var DX = [0, 1, D, 0, -D, -1, -D, 0, D], DY = [0, 0, D, 1, D, 0, -D, -1, -D];

  function load(st) {
    var tr = st.traits || {};
    var get = function (o, k) { return o[k] != null ? o[k] : (o.trait && tr[o.trait] ? tr[o.trait][k] : undefined); };
    var num = function (v, d) { return v == null ? d : +v; };
    var pp = st.playerPhysics || {}, balls = (st.ballPhysics === 'disc0') ? st.discs[0] : (st.ballPhysics || {});
    var W = {
      pr: num(pp.radius, 15), pb: num(pp.bCoef, 0.5), pm: num(pp.invMass, 0.5), pd: num(pp.damping, 0.96), pa: num(pp.acceleration, 0.1),
      pka: num(pp.kickingAcceleration, 0.07), pkd: num(pp.kickingDamping, 0.96), ks: num(pp.kickStrength, 5), kb: num(pp.kickback, 0),
      br: num(balls.radius, 10), bb: num(balls.bCoef, 0.5), bm: num(balls.invMass, 1), bd: num(balls.damping, 0.99),
      goals: (st.goals || []).map(function (g) { return { a: g.p0, b: g.p1, red: g.team === 'red' }; }),
      w: st.width, h: st.height
    };
    var P = [[], []], S = [[], []], V = [[], []], Q = [[], []]; // 0: contra la pelota, 1: contra jugadores
    var put = function (T, m, v) { if (m & 1) T[0].push(v); if (m & 6) T[1].push(v); };
    var key = {};
    (st.planes || []).forEach(function (p) { var n = p.normal, l = Math.hypot(n[0], n[1]) || 1; put(P, mask(get(p, 'cMask'), 63) * ((mask(get(p, 'cGroup'), 32) & 63) ? 1 : 0), [n[0] / l, n[1] / l, p.dist, num(get(p, 'bCoef'), 1)]); });
    (st.vertexes || []).forEach(function (v) { var m = mask(get(v, 'cMask'), 63); if (mask(get(v, 'cGroup'), 32) & 24) m = 0; var k = v.x + ',' + v.y + ',' + m; if (!m || key[k]) return; key[k] = 1; put(V, m, [+v.x, +v.y, num(get(v, 'bCoef'), 1)]); });
    (st.segments || []).forEach(function (s) {
      var m = mask(get(s, 'cMask'), 63); if (mask(get(s, 'cGroup'), 32) & 24) m = 0; // las líneas del saque se sueltan al tocarla
      if (!m) return;
      var a = st.vertexes[s.v0], b = st.vertexes[s.v1], c = num(get(s, 'curve'), 0), bias = num(get(s, 'bias'), 0);
      var k = [a.x, a.y, b.x, b.y, c, m, bias].join(','), k2 = [b.x, b.y, a.x, a.y, c, m, bias].join(',');
      if (key[k] || (!c && !bias && key[k2])) return; key[k] = 1;
      var o = { x0: +a.x, y0: +a.y, x1: +b.x, y1: +b.y, b: num(get(s, 'bCoef'), 1), bias: bias, arc: false, nx: 0, ny: 0, cx: 0, cy: 0, r: 0, t0x: 0, t0y: 0, t1x: 0, t1y: 0, big: false };
      if (c < 0) { c = -c; o.bias = -bias; var q = o.x0; o.x0 = o.x1; o.x1 = q; q = o.y0; o.y0 = o.y1; o.y1 = q; }
      var dx = o.x1 - o.x0, dy = o.y1 - o.y0;
      if (c > 10 && c < 340) {
        var t = 1 / Math.tan(c * Math.PI / 360); o.arc = true; o.cx = o.x0 + dx / 2 - dy / 2 * t; o.cy = o.y0 + dy / 2 + dx / 2 * t;
        o.r = Math.hypot(o.x0 - o.cx, o.y0 - o.cy);
        // tangentes en las puntas: deciden si un punto cae dentro del ángulo del arco
        o.t0x = -(o.y0 - o.cy); o.t0y = o.x0 - o.cx; o.t1x = o.y1 - o.cy; o.t1y = -(o.x1 - o.cx); o.big = c > 180;
      } else { var l = Math.hypot(dx, dy) || 1; o.nx = -dy / l; o.ny = dx / l; }
      put(S, m, o);
    });
    (st.discs || []).forEach(function (d, i) {
      if (i === 0 && st.ballPhysics === 'disc0') return;
      var m = mask(get(d, 'cMask'), 63), g = mask(get(d, 'cGroup'), 63); if (!(g & 7 || g & 32)) return;
      put(Q, m, [d.pos[0], d.pos[1], num(get(d, 'radius'), 10), num(get(d, 'bCoef'), 0.5), num(get(d, 'invMass'), 1)]);
    });
    W.P = P; W.S = S; W.V = V; W.Q = Q;
    W.near = [grid(W, 0, W.br), grid(W, 1, W.pr)];
    return W;
  }

  /*
   * Mapa de «acá no hay nada cerca»: cuadrados de 16 donde un disco de radio `r` no puede tocar
   * ninguna pared. Casi toda la cancha es así, y ahí no hace falta revisar cada línea.
   */
  var CELL = 16, GX = 60, GY = 40;
  function grid(W, kind, r) {
    var G = new Uint8Array(GX * GY), i, j, k, x, y, a, n, reach = r + CELL * 0.7072 + 0.01, hit, t, d, dx, dy, q;
    for (i = 0; i < GX; i++) for (j = 0; j < GY; j++) {
      x = (i - GX / 2 + 0.5) * CELL; y = (j - GY / 2 + 0.5) * CELL; hit = i === 0 || j === 0 || i === GX - 1 || j === GY - 1;
      for (k = 0; k < W.P[kind].length && !hit; k++) { a = W.P[kind][k]; hit = a[2] - (a[0] * x + a[1] * y) + reach > 0; }
      for (k = 0; k < W.Q[kind].length && !hit; k++) { a = W.Q[kind][k]; hit = Math.hypot(x - a[0], y - a[1]) < a[2] + reach; }
      for (k = 0; k < W.V[kind].length && !hit; k++) { a = W.V[kind][k]; hit = Math.hypot(x - a[0], y - a[1]) < reach; }
      for (k = 0; k < W.S[kind].length && !hit; k++) {
        n = W.S[kind][k]; if (n.bias) { d = Math.abs(n.bias); } else d = 0;
        if (n.arc) hit = Math.abs(Math.hypot(x - n.cx, y - n.cy) - n.r) < reach + d;
        else { dx = n.x1 - n.x0; dy = n.y1 - n.y0; q = dx * dx + dy * dy || 1; t = Math.max(0, Math.min(1, ((x - n.x0) * dx + (y - n.y0) * dy) / q)); hit = Math.hypot(x - n.x0 - dx * t, y - n.y0 - dy * t) < reach + d; }
      }
      G[i * GY + j] = hit ? 1 : 0;
    }
    return G;
  }
  /** Todo lo fijo de la cancha contra un disco que empieza en `i`. */
  function walls(W, s, i, r, bc, kind) {
    var a, n, k, x, y, d, l, v, L;
    k = Math.floor(s[i] / CELL) + GX / 2; l = Math.floor(s[i + 1] / CELL) + GY / 2; if (k >= 0 && k < GX && l >= 0 && l < GY && !W.near[kind][k * GY + l]) return;
    L = W.Q[kind];
    for (k = 0; k < L.length; k++) { a = L[k]; x = s[i] - a[0]; y = s[i + 1] - a[1]; l = x * x + y * y; d = a[2] + r; if (l > 0 && l <= d * d) { l = Math.sqrt(l); x /= l; y /= l; d -= l; s[i] += x * d; s[i + 1] += y * d; v = x * s[i + 2] + y * s[i + 3]; if (v < 0) { v *= bc * a[3] + 1; s[i + 2] -= x * v; s[i + 3] -= y * v; } } }
    L = W.P[kind];
    for (k = 0; k < L.length; k++) { a = L[k]; d = a[2] - (a[0] * s[i] + a[1] * s[i + 1]) + r; if (d > 0) { s[i] += a[0] * d; s[i + 1] += a[1] * d; v = a[0] * s[i + 2] + a[1] * s[i + 3]; if (v < 0) { v *= bc * a[3] + 1; s[i + 2] -= a[0] * v; s[i + 3] -= a[1] * v; } } }
    L = W.S[kind];
    for (k = 0; k < L.length; k++) {
      n = L[k];
      if (!n.arc) {
        x = n.x1 - n.x0; y = n.y1 - n.y0;
        if ((s[i] - n.x0) * x + (s[i + 1] - n.y0) * y <= 0 || (s[i] - n.x1) * x + (s[i + 1] - n.y1) * y >= 0) continue;
        x = n.nx; y = n.ny; d = x * (s[i] - n.x1) + y * (s[i + 1] - n.y1);
      } else {
        x = s[i] - n.cx; y = s[i + 1] - n.cy;
        var in0 = n.t0x * x + n.t0y * y > 0, in1 = n.t1x * x + n.t1y * y > 0;
        if (n.big ? !(in0 || in1) : !(in0 && in1)) continue;
        l = Math.sqrt(x * x + y * y); if (l === 0) continue; d = l - n.r; x /= l; y /= l;
      }
      if (n.bias === 0) { if (d < 0) { d = -d; x = -x; y = -y; } } else if (n.bias < 0) { d = -d; x = -x; y = -y; if (d < n.bias) continue; } else if (d < -n.bias) continue;
      if (d >= r) continue;
      d = r - d; s[i] += x * d; s[i + 1] += y * d; v = x * s[i + 2] + y * s[i + 3]; if (v < 0) { v *= bc * n.b + 1; s[i + 2] -= x * v; s[i + 3] -= y * v; }
    }
    L = W.V[kind];
    for (k = 0; k < L.length; k++) { a = L[k]; x = s[i] - a[0]; if (x > r || x < -r) continue; y = s[i + 1] - a[1]; l = x * x + y * y; if (l > 0 && l <= r * r) { l = Math.sqrt(l); x /= l; y /= l; d = r - l; s[i] += x * d; s[i + 1] += y * d; v = x * s[i + 2] + y * s[i + 3]; if (v < 0) { v *= bc * a[2] + 1; s[i + 2] -= x * v; s[i + 3] -= y * v; } } }
  }
  function pair(s, i, j, ri, rj, bi, bj, mi, mj) {
    var x = s[i] - s[j], y = s[i + 1] - s[j + 1], e = ri + rj, f = x * x + y * y;
    if (f <= 0 || f > e * e) return;
    f = Math.sqrt(f); x /= f; y /= f; var c = mi / (mi + mj); e -= f; var g = e * c;
    s[i] += x * g; s[i + 1] += y * g; e -= g; s[j] -= x * e; s[j + 1] -= y * e;
    e = x * (s[i + 2] - s[j + 2]) + y * (s[i + 3] - s[j + 3]);
    if (e < 0) { e *= bi * bj + 1; c *= e; s[i + 2] -= x * c; s[i + 3] -= y * c; c = e - c; s[j + 2] += x * c; s[j + 3] += y * c; }
  }
  /** Un jugador usa su tecla: dirección 0..8 y patada. Devuelve si le pegó. */
  function act(W, s, p, dir, kick) {
    var i = 4 + p * 4, k = 12 + p * 2, hit = false;
    if (kick) { if (!s[k]) s[k + 1] = 1; s[k] = 1; } else { s[k] = 0; s[k + 1] = 0; }
    if (s[k + 1]) {
      var x = s[0] - s[i], y = s[1] - s[i + 1], l = Math.sqrt(x * x + y * y);
      if (l - W.br - W.pr < 4) { x /= l; y /= l; s[2] += x * W.ks * W.bm; s[3] += y * W.ks * W.bm; if (W.kb) { s[i + 2] -= x * W.kb * W.pm; s[i + 3] -= y * W.kb * W.pm; } s[k + 1] = 0; hit = true; W.hit = 1; }
    }
    var a = s[k + 1] ? W.pka : W.pa; s[i + 2] += DX[dir] * a; s[i + 3] += DY[dir] * a;
    return hit;
  }
  /** `g`, si viene, son empujes de fichas (pelota y azul): HaxBall los suma después de mover. */
  function move(W, s, g) {
    var dr = s[13] ? W.pkd : W.pd, db = s[15] ? W.pkd : W.pd;
    s[0] += s[2]; s[1] += s[3]; s[2] *= W.bd; s[3] *= W.bd;
    s[4] += s[6]; s[5] += s[7]; s[6] *= dr; s[7] *= dr;
    s[8] += s[10]; s[9] += s[11]; s[10] *= db; s[11] *= db;
    if (g) { s[2] += g[0] * W.bd; s[3] += g[1] * W.bd; s[10] += g[2] * db; s[11] += g[3] * db; }
    pair(s, 0, 4, W.br, W.pr, W.bb, W.pb, W.bm, W.pm); pair(s, 0, 8, W.br, W.pr, W.bb, W.pb, W.bm, W.pm); walls(W, s, 0, W.br, W.bb, 0);
    pair(s, 4, 8, W.pr, W.pr, W.pb, W.pb, W.pm, W.pm); walls(W, s, 4, W.pr, W.pb, 1); walls(W, s, 8, W.pr, W.pb, 1);
  }
  /** Un cuadro entero. Devuelve 1 si es gol del rojo, 2 si es del azul, 0 si sigue. */
  function step(W, s, d1, k1, d2, k2) {
    W.hit = 0; act(W, s, 0, d1, k1); act(W, s, 1, d2, k2); // `hit`: alguien le dio con la X en este cuadro
    var x = s[0], y = s[1]; move(W, s);
    for (var i = 0; i < W.goals.length; i++) { // ¿cruzó la línea?
      var g = W.goals[i], gx = g.a[0]; if ((x < gx) === (s[0] < gx)) continue;
      var t = (gx - x) / (s[0] - x), yy = y + (s[1] - y) * t; if (yy >= Math.min(g.a[1], g.b[1]) && yy <= Math.max(g.a[1], g.b[1])) return g.red ? 2 : 1;
    }
    return 0;
  }
  var api = { load: load, step: step, move: move, act: act, DX: DX, DY: DY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HXSim = api;
})(typeof window !== 'undefined' ? window : this);
