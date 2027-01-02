/*
 * El bot, jugando en la práctica. Corre en un hilo aparte: la ventana del juego le cuenta cómo
 * quedó la cancha después de cada cuadro y él contesta qué teclas aprieta. Así, por más que piense,
 * no le saca ni un FPS al partido, y como contesta antes del cuadro que sigue no tiene retraso.
 *
 * Son teclas de verdad: la velocidad, el freno y la patada los pone el motor de HaxBall, igual
 * que los tuyos. Acá no hay ninguna ventaja física.
 *
 * Lo que llega y lo que sale son mensajes chicos (`t` dice cuál es):
 *   llega: init · tick · fresh · goal · level · mode · forget · save
 *   sale:  ready · keys · put · level · tally · mem · oops
 */
(function (root) {
  'use strict';
  function make(Sim, Bot, post) {
    var W = null, brain = null, PEOPLE = {}, who = '', lv = 1, auto = false, mode = 'jugar', streak = 0, savedAt = 0, learn = true, watch = false;
    var T = 0, since = 0, seen = [], thoughtAt = -99, queue = 0, held = 0, last = -1, before = null, DR = null, oops = {};
    var find = function (id) { for (var i = 0; i < Bot.LEVELS.length; i++) if (Bot.LEVELS[i].id === id) return i; return -1; };
    // dirección del cerebro (0 a 8) ↔ teclas de HaxBall (1 arriba, 2 abajo, 4 izquierda, 8 derecha, 16 patada)
    var BITS = [], DIRS = new Uint8Array(16), i;
    for (i = 0; i < 9; i++) BITS[i] = (Sim.DY[i] < -0.1 ? 1 : 0) | (Sim.DY[i] > 0.1 ? 2 : 0) | (Sim.DX[i] < -0.1 ? 4 : 0) | (Sim.DX[i] > 0.1 ? 8 : 0);
    for (i = 0; i < 16; i++) { var v = (i & 1 ? 0 : 1) * (i & 2 ? 2 : 0) | (i & 2 ? 0 : 1) * (i & 1 ? 1 : 0), h = (i & 4 ? 0 : 1) * (i & 8 ? 8 : 0) | (i & 8 ? 0 : 1) * (i & 4 ? 4 : 0); DIRS[i] = BITS.indexOf(v | h); }

    function level(id) { auto = id === 'auto'; var n = find(auto ? 'dificil' : id); if (n >= 0) lv = n; streak = 0; if (brain) brain.plan = null; }
    /*
     * Cada persona tiene su memoria. Si es alguien nuevo, arranca con lo que le funcionó contra los
     * demás, creyéndole a medias: le sirve de punto de partida y se acomoda rápido.
     */
    function know() {
      var m = PEOPLE[who], all = {}, k, q; if (m) { brain.load(m); return; }
      for (k in PEOPLE) for (q in PEOPLE[k].exp || {}) { var e = PEOPLE[k].exp[q], a = all[q] || (all[q] = [0, 0]); a[0] = (a[0] * a[1] + e[0] * e[1]) / Math.max(1, a[1] + e[1]); a[1] += e[1]; }
      for (q in all) all[q][1] = Math.min(6, all[q][1] / 2); brain.load({ exp: all });
    }
    function save(force) { var n = Date.now(); if (!learn || watch || !brain || brain.net.n <= 300 || !force && n - savedAt < 15000) return; savedAt = n; post({ t: 'mem', who: who, mem: brain.save() }); }
    /** Jugada nueva: se olvida de lo que venía pasando en la cancha, no de lo que aprendió. */
    function fresh() {
      T += 200; since = T; before = null; thoughtAt = -99; seen.length = 0; queue = held = 0; last = -1;
      brain.still = 0; brain.pickStyle(); brain.plan = null; brain.macro = null; brain.pend.length = 0; brain.done.length = 0; brain.lastNote = -99;
    }
    function press(w) { if (w !== last) { last = w; post({ t: 'keys', w: w }); } }

    /*
     * Rifles: pone la pelota contra la pared en cualquier lugar, se para en cualquier ángulo y tira.
     * Vos atajás. No cuenta para lo que aprende de vos.
     */
    function drill(s) {
      if (DR.wait > 0) { DR.wait--; return; }
      if (DR.shot) { if (!brain.macro && --DR.left <= 0) { DR.shot = false; DR.n++; DR.wait = 20; post({ t: 'tally', n: DR.n, g: DR.g }); } return; }
      if (DR.set) { // ya están puestos y quietos: elige el rifle con lo que ve
        DR.set = false; var M = brain.drill(s, DR.miss > 90 ? -1e9 : 300, 500, 0); if (!M) { DR.miss++; return; }
        DR.miss = 0; DR.shot = true; DR.left = 130; brain.macro = M; return;
      }
      var R = W.pr + W.br, x = -280 + Math.random() * 540, a = (30 + Math.random() * 100) * Math.PI / 180, side = Math.random() < 0.5 ? 1 : -1, z = Float64Array.from(s);
      z[0] = -x; z[1] = side * (brain.top - W.br - Math.random() * 12); z[2] = z[3] = 0; z[8] = -(x - Math.cos(a) * (R + 1)); z[9] = z[1] - side * Math.sin(a) * (R + 1); z[10] = z[11] = 0;
      if (Math.hypot(z[4] - z[8], z[5] - z[9]) < 60) return; if (!brain.drill(z, DR.miss > 90 ? -1e9 : 300, 200, 0)) { DR.miss++; return; }
      DR.set = true; DR.wait = 5; post({ t: 'put', b: [z[0], z[1], 0, 0], p: [z[8], z[9], 0, 0] });
    }

    /** Un cuadro (o `n` juntos, si la PC se atrasó). `d.s` es la cancha de ahora: pelota, rival y él. */
    function tick(d) {
      var n = d.n, s = new Float64Array(16), L = Bot.LEVELS[lv], i; s.set(d.s); T += n;
      if (d.over) { press(0); return; } // después de un gol, quieto hasta el saque
      // Tus teclas son las de verdad, no una deducción. En los niveles que no las leen, se ignoran.
      var w = d.w, dir1 = DIRS[w & 15], x1 = !!d.x;
      if (before && learn && !watch && !DR && T % 3 < n && Math.hypot(s[2], s[3]) > 0) brain.study(before, dir1, d.k || x1 ? 1 : 0);
      if (L.keys) brain.press(dir1, x1); else brain.press(-1);
      before = s; seen.push({ t: T, s: s }); while (seen.length > 40) seen.shift(); if (!DR && !watch) brain.note(s, T);
      if (DR) { drill(s); if (!brain.macro) { press(0); return; } }
      // Saque tuyo: no puede cruzar la mitad. Espera quieto cerca del círculo en vez de empujar la barrera temblando.
      if (d.wait && !DR) {
        var wx = 105 - s[8] - s[10] * 14, wy = s[5] * 0.25 - s[9] - s[11] * 14, wd = Math.hypot(wx, wy) > 7 ? Bot.aim(wx, wy) : 0; queue = wd; held = 0; brain.track(s); press(BITS[wd]); return;
      }
      brain.ace = !!L.ace && !DR; brain.rf = n < 2 ? L.rf : 0; brain.every = L.every;
      var mk = brain.next(s); for (i = 1; i < n && mk >= 0; i++) mk = brain.next(s);
      if (mk < 0 && T - thoughtAt >= brain.every) {
        thoughtAt = T; var o = seen[0]; for (i = seen.length - 1; i >= 0; i--) if (seen[i].t <= T - L.see) { o = seen[i]; break; } if (!L.see) o = seen[seen.length - 1];
        brain.lag = Math.min(L.see, T - o.t); brain.check(o.s, o.t);
        if (Math.random() < L.err) { queue = Math.floor(Math.random() * 9); brain.plan = null; /* un error a propósito no cuenta como jugada */ }
        else queue = brain.think(o.s, s, held);
        if (brain.macro) mk = queue;
      }
      var dir = (mk >= 0 ? mk : queue) & 15, kick = mk >= 0 ? mk >> 4 : queue >> 4 && T - thoughtAt < brain.every - 1 ? 1 : 0; held = kick; if (mk >= 0) queue = dir;
      press(BITS[dir] | (kick ? 16 : 0));
    }

    var ON = {
      init: function (d) {
        W = Sim.load(JSON.parse(d.map)); learn = d.learn !== false; PEOPLE = d.people || {}; who = String(d.who || '').trim().toLowerCase().slice(0, 25);
        brain = new Bot.Brain(W, 1, null, { ideas: 120 }); know(); level(d.level); fresh(); post({ t: 'ready', gx: brain.gx, gh: brain.gh, top: brain.top, R: W.pr + W.br, known: brain.net.n > 900 });
      },
      tick: tick,
      fresh: fresh,
      goal: function (d) { // `mine`: lo hizo el bot
        if (DR) { if (DR.shot) { DR.n++; if (d.mine) DR.g++; post({ t: 'tally', n: DR.n, g: DR.g }); } DR.shot = false; DR.wait = 30; return; }
        if (watch) return; // jugando otro bot no aprende nada de vos
        brain.judgeStyle(d.mine, T - since); brain.goal(d.mine); save(false);
        if (!auto) return; if (d.mine) streak = streak < 0 ? streak - 1 : -1; else streak = streak > 0 ? streak + 1 : 1;
        var was = lv; if (streak >= 1) lv = Math.min(Bot.LEVELS.length - 1, lv + 1); else if (streak <= -3) lv = Math.max(0, lv - 1);
        if (was !== lv) { streak = 0; post({ t: 'level', id: Bot.LEVELS[lv].id }); }
      },
      level: function (d) { level(d.id); },
      mode: function (d) { mode = d.id; watch = !!d.watch; DR = mode === 'rifles' ? { wait: 60, n: 0, g: 0, miss: 0 } : null; fresh(); },
      forget: function () { PEOPLE[who] = null; delete PEOPLE[who]; know(); fresh(); },
      save: function () { save(true); }
    };
    /** Un error del bot no puede llevarse puesta la práctica: se anota y ese cuadro se queda quieto. */
    return function (d) { try { if (ON[d.t] && (W || d.t === 'init')) ON[d.t](d); } catch (e) { var m = String(e && e.stack || e).slice(0, 400), k = m.slice(0, 80); if (brain) { brain.macro = null; brain.idea = null; brain.plan = null; } if (!oops[k]) { oops[k] = 1; post({ t: 'oops', m: m }); } press(0); } };
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { make: make }; return; }
  root.HXPlay = make;
  if (typeof document === 'undefined') { var run = make(root.HXSim, root.HXBot, function (m) { root.postMessage(m); }); root.onmessage = function (e) { run(e.data); }; }
})(typeof self !== 'undefined' ? self : this);
