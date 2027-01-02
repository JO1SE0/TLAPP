/*
 * Sala privada para entrenar x1 contra el bot (API headless de HaxBall).
 *
 * El bot es el jugador del host. Se mueve con la misma aceleración y el mismo
 * freno que cualquiera, en las ocho direcciones del teclado, y patea con la
 * misma fuerza y a la misma distancia: no tiene velocidad ni potencia extra.
 */
(function () {
  'use strict';
  var CFG = window.__TL_HOST || {}, BR = window.TLHost || { emit: function () {} }, Sim = window.HXSim, Bot = window.HXBot;
  var OPT = CFG.bot || {}, NAMES = { facil: 'Fácil', medio: 'Medio', dificil: 'Difícil', pro: 'Pro', imbatible: 'Imbatible' };
  var find = function (id) { for (var i = 0; i < Bot.LEVELS.length; i++) if (Bot.LEVELS[i].id === id) return i; return -1; };
  var auto = OPT.level === 'auto', lv = find(OPT.level); if (lv < 0) lv = 1;

  var map = null, W = null, texts = [(CFG.maps || {}).x1, CFG.botMap];
  for (var q = 0; q < texts.length && !W; q++) { try { map = texts[q]; W = Sim.load(JSON.parse(map)); if (W.goals.length < 2) W = null; } catch (e) { W = null; } }
  if (!W) throw new Error('No se pudo leer la cancha de x1');

  /*
   * La sala da un paso cada 50 ms. Acá se le pide que lo dé cada 8: avanza de a un cuadro, el bot
   * reacciona como una persona y a vos las órdenes te llegan más parejas. Se toca sólo ese reloj,
   * sólo hasta que la sala esté abierta (el captcha puede tardar lo que tarde quien lo hace); si
   * no se puede, el bot juega igual con lo que haya.
   */
  var unfine = function () {};
  function fine(make) {
    var homes = [window], back = [], i; try { homes.push(HBInit.constructor('return window')()); } catch (e) { /* la página no deja */ }
    try { var F = document.querySelectorAll('iframe'); for (i = 0; i < F.length; i++) { try { if (F[i].contentWindow.setInterval) homes.push(F[i].contentWindow); } catch (e) { /* de otro sitio (el captcha) */ } } } catch (e) { /* sin página */ }
    homes.forEach(function (h) { if (!h || !h.setInterval || h.setInterval.hxFine) return; var old = h.setInterval, f = function (fn, ms) { var a = Array.prototype.slice.call(arguments); if (ms === 50) a[1] = 8; return old.apply(h, a); }; f.hxFine = true; try { h.setInterval = f; back.push(function () { h.setInterval = old; }); } catch (e) { /* no se deja tocar */ } });
    unfine = function () { unfine = function () {}; setTimeout(function () { back.forEach(function (b) { b(); }); }, 3000); };
    return make();
  }
  var room = fine(function () { return HBInit({ roomName: String(CFG.name || 'Entrenamiento'), playerName: 'Haxtral Bot', maxPlayers: 4, public: false, password: CFG.password || undefined, token: CFG.token || undefined }); });
  var ME = 1, HOST = 0, brain = new Bot.Brain(W, ME, null), rival = null, tick = 0, seen = [], queue = 0, gx = 0, gy = 0;
  var key = new Float64Array(16), last = null, kicked = false, streak = 0, held = 0, rec = { g: 0, c: 0 }, savedAt = 0;
  var say = function (m, id) { try { room.sendAnnouncement(m, id == null ? null : id, 0xCDB0FF, 'normal', 1); } catch (e) { /* sin chat */ } };
  var save = function (force) { var n = Date.now(); if (!force && n - savedAt < 15000) return; savedAt = n; if (brain.net.n > 300) BR.emit('learn', { who: who, mem: brain.save() }); };

  room.setCustomStadium(map); room.setScoreLimit(5); room.setTimeLimit(0); room.setTeamsLock(true);
  room.onRoomLink = function (u) { unfine(); BR.emit('link', u); };
  var humans = function () { return room.getPlayerList().filter(function (p) { return p.id !== HOST; }); };
  /*
   * Cada persona tiene su memoria. Si es alguien nuevo, arranca con lo que le funcionó contra
   * los demás, creyéndole a medias: le sirve de punto de partida y se acomoda rápido.
   */
  /*
   * Ayudantes: el mismo cerebro corriendo en otros núcleos. Mientras se ve una jugada van
   * pensando la próxima. Dejan libre la mayoría de la PC para que el juego no pierda FPS, y
   * si no se pueden abrir, el bot juega igual con lo suyo.
   */
  var HELP = [], jobId = 0, tips = [], syncAt = 0, got = 0, asked = 0;
  function crew(n) {
    HELP.forEach(function (h) { h.w.terminate(); }); HELP = []; tips = [];
    try {
      if (typeof Worker === 'undefined' || !window.__HX_BRAIN) return;
      var url = URL.createObjectURL(new Blob([window.__HX_BRAIN + ';(' + helper + ')(self)'], { type: 'text/javascript' }));
      for (var i = 0; i < n; i++) (function (i) {
        var h = { w: new Worker(url), busy: 0 }; HELP.push(h);
        h.w.onmessage = function (e) { h.busy = 0; if (e.data.id === jobId && e.data.plan) { tips.push(e.data.plan); got++; } };
        h.w.onerror = function () { HELP = HELP.filter(function (x) { return x !== h; }); if (!HELP.length) brain.ideas = 120; };
        h.w.postMessage({ map: map, n: i + 1 });
      })(i);
    } catch (e) { HELP = []; }
    brain.ideas = HELP.length ? 70 : 120; syncAt = 0;
  }
  function helper(self) {
    var W = null, b = null;
    self.onmessage = function (e) {
      var d = e.data; if (d.map) { W = self.HXSim.load(JSON.parse(d.map)); b = new self.HXBot.Brain(W, 1, null, { ideas: 5000 }); b.dreamer = d.n; return; }
      if (d.mem) b.load(d.mem); if (!d.job) return;
      b.budget = d.ms; var p = null; try { p = b.dream(d.job); } catch (x) { /* sin idea esta vez */ } self.postMessage({ id: d.id, plan: p });
    };
  }
  /** Les pasa la próxima decisión a los que estén libres. */
  function ask(s, every) {
    jobId++; tips = []; if (brain.ace && brain.core || !HELP.length || every > 6) return; var job = brain.ahead(s); if (!job) return;
    var n = Date.now(), mem = null; if (n - syncAt > 10000) { syncAt = n; mem = brain.save(); }
    HELP.forEach(function (h) { if (mem) h.w.postMessage({ mem: mem }); if (h.busy && n - h.busy < 2000) return; h.busy = n; asked++; h.w.postMessage({ id: jobId, job: job, ms: every * 16.6 - 28 }); });
  }
  crew(Math.min(3, Math.floor((typeof navigator !== 'undefined' && navigator.hardwareConcurrency || 2) / 4)));
  var PEOPLE = OPT.people || {}, who = '';
  function know() {
    var m = PEOPLE[who], all = {}, k, q; syncAt = 0; if (m) { brain.load(m); return; }
    for (k in PEOPLE) for (q in PEOPLE[k].exp || {}) { var v = PEOPLE[k].exp[q], a = all[q] || (all[q] = [0, 0]); a[0] = (a[0] * a[1] + v[0] * v[1]) / Math.max(1, a[1] + v[1]); a[1] += v[1]; }
    for (q in all) all[q][1] = Math.min(6, all[q][1] / 2); brain.load({ exp: all });
  }
  function setup() {
    var h = humans(); BR.emit('players', { count: h.length });
    if (!h.length) { rival = null; if (DR) { DR = null; room.stopGame(); room.setScoreLimit(5); } if (room.getScores()) room.stopGame(); return; }
    if (rival != null && h.some(function (p) { return p.id === rival; })) return;
    rival = h[0].id; who = String(h[0].name || '').trim().toLowerCase().slice(0, 25); know(); room.stopGame(); room.setPlayerAdmin(rival, true); room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); room.startGame();
    say('Nivel ' + (auto ? 'que se adapta a vos' : NAMES[Bot.LEVELS[lv].id]) + '. Cambialo con !nivel facil, medio, dificil, pro, imbatible o auto. Con !rifles practica al arco. También: !parar, !pausa, !seguir y !empezar.' + (brain.net.n > 900 ? ' Ya me acuerdo de cómo jugás.' : ''), rival);
  }
  room.onPlayerJoin = setup; room.onPlayerLeave = function (p) { if (p && p.id === rival) { save(true); PEOPLE[who] = brain.save(); } setup(); };
  room.onPositionsReset = function () { since = T; brain.still = 0; brain.pickStyle(); jobId++; tips = []; seen.length = 0; queue = 0; last = null; key.fill(0); brain.plan = null; brain.macro = null; brain.pend.length = 0; brain.done.length = 0; brain.lastNote = -99; forget(); over = false; };
  room.onGameStop = function () { save(true); BR.emit('bot', { level: Bot.LEVELS[lv].id, rec: rec }); PEOPLE[who] = brain.save();
    // Queda en la grabación: sirve para saber cómo venía pensando.
    if (brain.thinks > 20 && brain.ace && brain.core) { say('Nivel ' + NAMES[Bot.LEVELS[lv].id] + ' · jugó con la red entrenada'); brain.thinks = brain.tried = brain.spent = 0; }
    else if (brain.thinks > 20) { say('Nivel ' + NAMES[Bot.LEVELS[lv].id] + ' · ' + Math.round(brain.tried / brain.thinks) + ' ideas por jugada en ' + (brain.spent / brain.thinks).toFixed(0) + ' ms' + (HELP.length ? ' · ' + HELP.length + ' ayudantes, llegan a tiempo el ' + Math.round(got / Math.max(1, asked) * 100) + '%' : '')); got = asked = 0; brain.tried = brain.thinks = brain.spent = 0; }
    /*
     * Sólo arranca solo si el partido terminó por goles. Si lo paraste vos, queda parado hasta
     * que toques «Empezar»: antes volvía a arrancar a los dos segundos y te pisaba los botones.
     */
    clearTimeout(again); if (!DR && done) again = setTimeout(go, 4000); done = false; };
  var again = 0, swap = 0, done = false;
  function go() { if (rival == null || room.getScores()) return; room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); room.startGame(); }
  room.onTeamVictory = function () { done = true; };
  room.onGameStart = function () {
    clearTimeout(again); done = false; yours = true; room.onPositionsReset();
    // Si te mandaste a mirar o lo sacaste a él, se respeta; si no hay nadie en la cancha, se acomodan.
    var L = room.getPlayerList(), out = L.every(function (p) { return !p.team; }); if (out && rival != null) { room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); }
  };
  room.onPlayerBallKick = function (p) { if (p.id === rival) kicked = true; };
  room.onTeamGoal = function (t) {
    over = true; yours = t === 2; // saca el que recibió el gol
    if (DR) { if (DR.shot) { DR.n++; if (t === 2) DR.g++; tally(); } DR.shot = false; DR.wait = 30; return; }
    brain.judgeStyle(t === 2, T - since); brain.goal(t === 2);
    if (t === 2) { rec.g++; streak = streak < 0 ? streak - 1 : -1; } else { rec.c++; streak = streak > 0 ? streak + 1 : 1; }
    if (auto) { var was = lv; if (streak >= 1 && t === 1) lv = Math.min(Bot.LEVELS.length - 1, lv + 1); else if (streak <= -3) { lv = Math.max(0, lv - 1); } if (was !== lv) { streak = 0; say('Paso a ' + NAMES[Bot.LEVELS[lv].id] + '.'); } }
    save(false);
  };
  room.onPlayerChat = function (p, text) {
    var c = /^!ayudantes\s+([0-6])$/i.exec(String(text || '').trim()); if (c) { crew(+c[1]); say(HELP.length ? HELP.length + ' ayudantes pensando con él.' : 'Sin ayudantes.'); return false; }
    c = /^!(parar|pausa|seguir|empezar)$/i.exec(String(text || '').trim()); if (c && p.id === rival) { // lo mismo que los botones, por si algún día no responden
      var o = c[1].toLowerCase(); if (o === 'parar') room.stopGame(); else if (o === 'pausa') room.pauseGame(true); else if (o === 'seguir') room.pauseGame(false); else go(); return false; }
    c = /^!(rifles|jugar)$/i.exec(String(text || '').trim()); if (c) { var want = c[1].toLowerCase() === 'rifles'; if (p.id === rival && want !== !!DR) { if (want && batch > 1.5) say('La práctica de rifles necesita que la sala avance cuadro por cuadro, y esta no pudo. Cerrala y abrila de nuevo.', p.id); else drills(want); } return false; }
    var m = /^!nivel\s+(\S+)/i.exec(String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')); if (!m) return true;
    var id = m[1].toLowerCase(), k = find(id); if (id === 'auto') { auto = true; say('Ahora me adapto a vos.'); } else if (k >= 0) { auto = false; lv = k; say('Nivel ' + NAMES[id] + '.'); } else say('Niveles: facil, medio, dificil, pro, imbatible, auto.', p.id);
    return false;
  };

  /*
   * Práctica de rifles (!rifles): se pone la pelota contra la pared en cualquier lugar, se para
   * en cualquier ángulo y tira. Vos podés atajar. No cuenta para lo que aprende de vos.
   */
  var DR = null;
  function drills(on) {
    DR = on ? { wait: 60, n: 0, g: 0, miss: 0 } : null; room.stopGame(); room.setScoreLimit(on ? 0 : 5); brain.macro = null; brain.plan = null;
    clearTimeout(swap); swap = setTimeout(go, 400); // aparte del otro reloj: el aviso de «paró» llega después de esta línea
    say(on ? 'Práctica de rifles: atajá si podés. Para volver a jugar, !jugar.' : 'Volvemos a jugar.');
  }
  function drillTick(s) {
    if (DR.wait > 0) { DR.wait--; return; }
    if (DR.shot) { // ya tiró: espera el gol o que se pase el tiempo
      if (!brain.macro && --DR.left <= 0) { DR.shot = false; DR.n++; DR.wait = 20; tally(); } return;
    }
    if (DR.set) { // ya están puestos y quietos: elige el rifle con lo que ve
      DR.set = false; var M = brain.drill(s, DR.miss > 90 ? -1e9 : 300, 500, 0); if (!M) { DR.miss++; return; }
      DR.miss = 0; DR.shot = true; DR.left = 130; brain.macro = M; return;
    }
    var R = W.pr + W.br, x = -280 + Math.random() * 540, a = (30 + Math.random() * 100) * Math.PI / 180, h = Math.random() < 0.5 ? 1 : -1, z = Float64Array.from(s);
    z[0] = -x; z[1] = h * (brain.top - W.br - Math.random() * 12); z[2] = z[3] = 0; z[8] = -(x - Math.cos(a) * (R + 1)); z[9] = z[1] - h * Math.sin(a) * (R + 1); z[10] = z[11] = 0;
    if (Math.hypot(z[4] - z[8], z[5] - z[9]) < 60) return; if (!brain.drill(z, DR.miss > 90 ? -1e9 : 300, 200, 0)) { DR.miss++; return; }
    DR.set = true; DR.wait = 5; room.setDiscProperties(0, { x: z[0], y: z[1], xspeed: 0, yspeed: 0 }); room.setPlayerDiscProperties(HOST, { x: z[8], y: z[9], xspeed: 0, yspeed: 0 });
  }
  function tally() { if (DR.n % 10 === 0) say('Rifles: ' + DR.g + ' goles de ' + DR.n + '.'); }
  /*
   * Cómo maneja la sala el tiempo: HaxBall junta cuadros (3 cada 50 ms), avisa de cada uno y
   * recién al terminar la tanda aplica, todo junto, lo que el script ordenó. Decidir adentro del
   * aviso era manejar a ciegas: las órdenes llegaban tarde y se pisaban entre ellas (de ahí la
   * patada doble y el temblor). Por eso:
   *  - la sala avanza de a un cuadro (ver `fine`), como la pantalla de cualquiera;
   *  - el bot decide cuando la tanda terminó, con la cancha exacta de ese momento, y lo que
   *    ordena vale desde el cuadro siguiente. No hay nada que adivinar.
   *
   * La patada se calcula sobre la velocidad real de la pelota: suma una vez la fuerza de un
   * jugador, nunca más.
   */
  var queued = false, steps = 0, batch = 1, T = 0, thoughtAt = -99, before = null, over = false, yours = true, since = 0;
  function forget() { before = null; gx = gy = 0; T += 200; thoughtAt = -99; }
  /** Mueve la ficha como si apretara una tecla. HaxBall suma el empuje después de mover: la velocidad ya lleva el primero puesto. */
  function press(x, y, vx, vy) { if (x !== gx || y !== gy) { gx = x; gy = y; room.setPlayerDiscProperties(HOST, { xspeed: vx + x, yspeed: vy + y, xgravity: x / W.pd, ygravity: y / W.pd }); } }
  function look() {
    var b = room.getDiscProperties(0), me = room.getPlayerDiscProperties(HOST), he = room.getPlayerDiscProperties(rival); if (!b || !me || !he) return null;
    var s = new Float64Array(16); s[0] = b.x; s[1] = b.y; s[2] = b.xspeed; s[3] = b.yspeed; s[4] = he.x; s[5] = he.y; s[6] = he.xspeed; s[7] = he.yspeed; s[8] = me.x; s[9] = me.y; s[10] = me.xspeed; s[11] = me.yspeed; return s;
  }
  room.onGameTick = function () {
    if (rival == null) return; steps++; before = look(); // cómo estaba antes de este cuadro
    alive++; if (!queued) { queued = true; Promise.resolve().then(safe); }
  };
  /*
   * Un error del bot no puede llevarse puesta la sala: se anota, y en ese cuadro se queda quieto.
   * Además avisa cada tanto que sigue viva, así si se cuelga queda escrito qué estaba haciendo.
   */
  var alive = 0, oops = {};
  function safe() { try { turn(); } catch (e) { queued = false; var m = String(e && e.stack || e).slice(0, 400), k = m.slice(0, 80); brain.macro = null; brain.idea = null; brain.plan = null; if (!oops[k]) { oops[k] = 1; BR.emit('oops', m); } try { press(0, 0, 0, 0); } catch (x) { /* sin cancha */ } } }
  setInterval(function () { BR.emit('alive', { t: alive, play: !!room.getScores(), batch: Math.round(batch * 10) / 10, who: humans().length, drill: !!DR }); }, 5000);
  function turn() {
    var n = steps, s; queued = false; steps = 0; if (rival == null || !(s = look())) return; T += n; batch += (n - batch) * 0.02;
    s[10] -= gx; s[11] -= gy; if (over) { press(0, 0, s[10], s[11]); return; } // después de un gol, quieto hasta el saque
    // Qué tecla tenés apretada se deduce de cuánto aceleró tu ficha en el último cuadro.
    var L = Bot.LEVELS[lv], key1 = null;
    if (before) {
      var ax = s[6] / W.pd - before[6], ay = s[7] / W.pd - before[7], a = Math.hypot(ax, ay), x1 = a > W.pa * 0.3 && a < (W.pa + W.pka) / 2;
      if (a < W.pa * 1.25) { key1 = { d: a < W.pa * 0.3 ? 0 : Bot.aim(ax * 100, ay * 100), x: x1 }; if (!DR && T % 3 < n && Math.hypot(s[2], s[3]) > 0) { brain.study(before, key1.d, kicked || x1 ? 1 : 0); kicked = false; } }
    }
    if (!L.keys) brain.press(-1); else if (key1) brain.press(key1.d, key1.x);
    seen.push({ t: T, s: s }); while (seen.length > 40) seen.shift(); if (!DR) brain.note(s, T);
    if (DR) { drillTick(s); if (!brain.macro) { press(0, 0, s[10], s[11]); return; } }
    // Saque tuyo: no puede cruzar la mitad. Espera quieto cerca del círculo en vez de empujar la barrera temblando.
    if (yours && !DR) {
      if (Math.hypot(s[0], s[1]) > 1.5 || Math.hypot(s[2], s[3]) > 0.3) yours = false;
      else { var wx = 105 - s[8] - s[10] * 14, wy = s[5] * 0.25 - s[9] - s[11] * 14, wd = Math.hypot(wx, wy) > 7 ? Bot.aim(wx, wy) : 0; queue = wd; held = 0; brain.track(s); press(Sim.DX[wd] * W.pa, Sim.DY[wd] * W.pa, s[10], s[11]); return; }
    }
    // Los toques cuadro por cuadro (rifles) sólo salen si la sala avanza de a uno.
    brain.ace = !!L.ace && !DR;
    brain.rf = batch < 1.5 ? L.rf : 0; brain.every = Math.max(L.every, Math.round(batch));
    var mk = brain.next(s), i; for (i = 1; i < n && mk >= 0; i++) mk = brain.next(s);
    if (mk < 0 && T - thoughtAt >= brain.every) {
      thoughtAt = T; var o = seen[0]; for (i = seen.length - 1; i >= 0; i--) if (seen[i].t <= T - L.see) { o = seen[i]; break; } if (!L.see) o = seen[seen.length - 1];
      brain.lag = Math.min(L.see, T - o.t); brain.check(o.s, o.t);
      if (Math.random() < L.err) { queue = Math.floor(Math.random() * 9); brain.plan = null; jobId++; tips = []; /* un error a propósito no cuenta como jugada */ }
      else { brain.tips = tips.length ? tips : null; queue = brain.think(o.s, s, held); ask(s, brain.every); }
      if (brain.macro) mk = queue;
    }
    var dir = (mk >= 0 ? mk : queue) & 15, kick = mk >= 0 ? mk >> 4 : queue >> 4 && T - thoughtAt < brain.every - 1 ? 1 : 0; held = kick; if (mk >= 0) queue = dir;
    // La patada la resuelve el mismo simulador: misma distancia y misma fuerza que la de un jugador.
    key.set(s.subarray(0, 12)); if (Sim.act(W, key, ME, dir, kick)) { try { room.setDiscProperties(0, { xspeed: key[2], yspeed: key[3] }); BR.emit('kick'); } catch (e) { /* se fue la cancha */ } }
    var f = key[15] ? W.pka : W.pa; press(Sim.DX[dir] * f, Sim.DY[dir] * f, s[10], s[11]);
  }
  BR.emit('ready', { size: 'bot' });
})();
