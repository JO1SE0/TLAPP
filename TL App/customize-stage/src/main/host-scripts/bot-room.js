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

  var room = HBInit({ roomName: String(CFG.name || 'Entrenamiento'), playerName: 'Haxtral Bot', maxPlayers: 4, public: false, password: CFG.password || undefined, token: CFG.token || undefined });
  var ME = 1, HOST = 0, brain = new Bot.Brain(W, ME, null), rival = null, tick = 0, seen = [], queue = 0, gx = 0, gy = 0;
  var key = new Float64Array(16), last = null, kicked = false, streak = 0, held = 0, rec = { g: 0, c: 0 }, savedAt = 0;
  var say = function (m, id) { try { room.sendAnnouncement(m, id == null ? null : id, 0xCDB0FF, 'normal', 1); } catch (e) { /* sin chat */ } };
  var save = function (force) { var n = Date.now(); if (!force && n - savedAt < 15000) return; savedAt = n; if (brain.net.n > 300) BR.emit('learn', { who: who, mem: brain.save() }); };

  room.setCustomStadium(map); room.setScoreLimit(5); room.setTimeLimit(0); room.setTeamsLock(true);
  room.onRoomLink = function (u) { BR.emit('link', u); };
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
    jobId++; tips = []; if (!HELP.length || every > 6) return; var job = brain.ahead(s); if (!job) return;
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
    say('Nivel ' + (auto ? 'que se adapta a vos' : NAMES[Bot.LEVELS[lv].id]) + '. Cambialo con !nivel facil, medio, dificil, pro, imbatible o auto. Con !rifles practica al arco.' + (brain.net.n > 900 ? ' Ya me acuerdo de cómo jugás.' : ''), rival);
  }
  room.onPlayerJoin = setup; room.onPlayerLeave = function (p) { if (p && p.id === rival) { save(true); PEOPLE[who] = brain.save(); } setup(); };
  room.onPositionsReset = function () { jobId++; tips = []; seen.length = 0; queue = 0; last = null; key.fill(0); brain.plan = null; brain.macro = null; brain.pend.length = 0; brain.done.length = 0; brain.lastNote = -99; forget(); over = false; };
  room.onGameStop = function () { save(true); BR.emit('bot', { level: Bot.LEVELS[lv].id, rec: rec }); PEOPLE[who] = brain.save();
    // Queda en la grabación: sirve para saber cómo venía pensando.
    if (brain.thinks > 20) { say('Nivel ' + NAMES[Bot.LEVELS[lv].id] + ' · ' + Math.round(brain.tried / brain.thinks) + ' ideas por jugada en ' + (brain.spent / brain.thinks).toFixed(0) + ' ms' + (HELP.length ? ' · ' + HELP.length + ' ayudantes, llegan a tiempo el ' + Math.round(got / Math.max(1, asked) * 100) + '%' : '')); got = asked = 0; brain.tried = brain.thinks = brain.spent = 0; }
    /*
     * Sólo arranca solo si el partido terminó por goles. Si lo paraste vos, queda parado hasta
     * que toques «Empezar»: antes volvía a arrancar a los dos segundos y te pisaba los botones.
     */
    clearTimeout(again); if (!DR && done) again = setTimeout(go, 4000); done = false; };
  var again = 0, done = false;
  function go() { if (rival == null || room.getScores()) return; room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); room.startGame(); }
  room.onTeamVictory = function () { done = true; };
  room.onGameStart = function () {
    clearTimeout(again); done = false; room.onPositionsReset();
    // Si te mandaste a mirar o lo sacaste a él, se respeta; si no hay nadie en la cancha, se acomodan.
    var L = room.getPlayerList(), out = L.every(function (p) { return !p.team; }); if (out && rival != null) { room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); }
  };
  room.onPlayerBallKick = function (p) { if (p.id === rival) kicked = true; };
  room.onTeamGoal = function (t) {
    over = true;
    if (DR) { if (DR.shot) { DR.n++; if (t === 2) DR.g++; tally(); } DR.shot = false; DR.wait = 30; return; }
    brain.goal(t === 2);
    if (t === 2) { rec.g++; streak = streak < 0 ? streak - 1 : -1; } else { rec.c++; streak = streak > 0 ? streak + 1 : 1; }
    if (auto) { var was = lv; if (streak >= 1 && t === 1) lv = Math.min(Bot.LEVELS.length - 1, lv + 1); else if (streak <= -3) { lv = Math.max(0, lv - 1); } if (was !== lv) { streak = 0; say('Paso a ' + NAMES[Bot.LEVELS[lv].id] + '.'); } }
    save(false);
  };
  room.onPlayerChat = function (p, text) {
    var c = /^!ayudantes\s+([0-6])$/i.exec(String(text || '').trim()); if (c) { crew(+c[1]); say(HELP.length ? HELP.length + ' ayudantes pensando con él.' : 'Sin ayudantes.'); return false; }
    c = /^!(rifles|jugar)$/i.exec(String(text || '').trim()); if (c) { var want = c[1].toLowerCase() === 'rifles'; if (p.id === rival && want !== !!DR) drills(want); return false; }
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
    clearTimeout(again); again = setTimeout(go, 400);
    say(on ? 'Práctica de rifles: atajá si podés. Para volver a jugar, !jugar.' : 'Volvemos a jugar.');
  }
  function drillTick(s, p) {
    if (DR.wait > 0) { DR.wait--; return; }
    if (DR.shot) { // ya tiró: espera el gol o que se pase el tiempo
      if (!brain.macro && --DR.left <= 0) { DR.shot = false; DR.n++; DR.wait = 20; tally(); } return;
    }
    if (DR.set) { // ya están puestos y quietos: elige el rifle con lo que ve
      DR.set = false; var M = brain.drill(p, DR.miss > 90 ? -1e9 : 300, 500, 0); if (!M) { DR.miss++; return; }
      DR.miss = 0; DR.shot = true; DR.left = 130; brain.macro = M; return;
    }
    var R = W.pr + W.br, x = -280 + Math.random() * 540, a = (30 + Math.random() * 100) * Math.PI / 180, h = Math.random() < 0.5 ? 1 : -1, z = Float64Array.from(s);
    z[0] = -x; z[1] = h * (brain.top - W.br - Math.random() * 12); z[2] = z[3] = 0; z[8] = -(x - Math.cos(a) * (R + 1)); z[9] = z[1] - h * Math.sin(a) * (R + 1); z[10] = z[11] = 0;
    if (Math.hypot(z[4] - z[8], z[5] - z[9]) < 60) return; if (!brain.drill(z, DR.miss > 90 ? -1e9 : 300, 200, 0)) { DR.miss++; return; }
    DR.set = true; DR.wait = LAG + 4; room.setDiscProperties(0, { x: z[0], y: z[1], xspeed: 0, yspeed: 0 }); room.setPlayerDiscProperties(HOST, { x: z[8], y: z[9], xspeed: 0, yspeed: 0 });
  }
  function tally() { if (DR.n % 10 === 0) say('Rifles: ' + DR.g + ' goles de ' + DR.n + '.'); }
  /*
   * Las órdenes llegan tarde. HaxBall aplica lo que manda la sala 2 cuadros después, y al empuje
   * de una ficha lo suma recién después de moverla: en total, lo que el bot decide ahora se ve
   * 3 cuadros más adelante. Sin saberlo pateaba dos veces la misma pelota (salía con el doble
   * de fuerza) y corría tarde. Acá lleva la cuenta de lo que ya mandó, calcula cómo va a estar
   * la cancha cuando llegue la próxima orden, y decide sobre eso.
   *
   * La patada suma siempre la misma fuerza que la de un jugador. Si estás cerca de la pelota va
   * como un empujón, que no borra la que le hayas dado vos; si no, como la velocidad exacta, que
   * en tu pantalla se ve más limpia.
   */
  var LAG = 2, votes = [0, 0, 0, 0, 0, 0], kicks = [], RING = 32, acc = new Float64Array(RING * 2), imp = new Float64Array(RING * 2), exact = new Uint8Array(RING), bx = 0, by = 0, raw = null, over = false;
  function forget() { acc.fill(0); imp.fill(0); exact.fill(0); kicks.length = 0; raw = null; gx = gy = bx = by = NaN; }
  function push(x, y) { if (x !== gx || y !== gy) { gx = x; gy = y; room.setPlayerDiscProperties(HOST, { xgravity: x / W.pd, ygravity: y / W.pd }); } }
  function shove(x, y) { if (x !== bx || y !== by) { bx = x; by = y; try { room.setDiscProperties(0, { xgravity: x / W.bd, ygravity: y / W.bd }); } catch (e) { /* se fue la cancha */ } } }
  /** Mide el atraso con sus propias patadas, por si HaxBall lo cambia. */
  function clockLag(s) {
    if (!raw || !kicks.length) return; var dx = s[2] / W.bd - raw[2], dy = s[3] / W.bd - raw[3], k, q, n;
    for (k = 0; k < kicks.length; k++) { q = kicks[k]; n = tick - q.t - 1; if (n > 5) { kicks.splice(k--, 1); continue; } if (n >= 0 && Math.hypot(dx - q.x, dy - q.y) < 0.6) { votes[n]++; kicks.splice(k, 1); if (votes[n] > votes[LAG] + 2) { LAG = n; acc.fill(0); imp.fill(0); } break; } }
  }
  room.onGameTick = function () {
    if (rival == null) return;
    var b = room.getDiscProperties(0), me = room.getPlayerDiscProperties(HOST), he = room.getPlayerDiscProperties(rival); if (!b || !me || !he) return;
    if (over) { push(0, 0); shove(0, 0); return; } // después de un gol, quieto hasta el saque
    var s = new Float64Array(16), k = tick % RING * 2, N = LAG + 1, f, q, press = null; s[0] = b.x; s[1] = b.y; s[2] = b.xspeed; s[3] = b.yspeed; s[4] = he.x; s[5] = he.y; s[6] = he.xspeed; s[7] = he.yspeed; s[8] = me.x; s[9] = me.y; s[10] = me.xspeed; s[11] = me.yspeed;
    clockLag(s); raw = Float64Array.from(s);
    // Lo que mandó para este cuadro ya está sumado en las velocidades: se lo saca, así no cuenta dos veces.
    s[2] -= imp[k]; s[3] -= imp[k + 1]; s[10] -= acc[k]; s[11] -= acc[k + 1];
    // Qué tecla tenés apretada se deduce de cuánto aceleró tu ficha.
    if (last) {
      var ax = s[6] / W.pd - last[6], ay = s[7] / W.pd - last[7], a = Math.hypot(ax, ay), x1 = a > W.pa * 0.3 && a < (W.pa + W.pka) / 2;
      if (a < W.pa * 1.25) { press = { d: a < W.pa * 0.3 ? 0 : Bot.aim(ax * 100, ay * 100), x: x1 }; if (!DR && tick % 3 === 0 && Math.hypot(s[2], s[3]) > 0) { brain.net.learn(last, 0, press.d, kicked || x1 ? 1 : 0); kicked = false; } }
    }
    var L = Bot.LEVELS[lv]; if (!press || L.keys) { if (press) brain.press(press.d, press.x); } else brain.press(-1);
    last = s; seen.push(s); if (!DR) brain.note(s, tick); if (seen.length > 40) seen.shift();
    // La cancha de acá a N cuadros, con lo que ya mandó y lo que estás apretando.
    var p = Float64Array.from(s), W3 = brain.mix(), op = brain.M[W3.indexOf(Math.max(W3[0], W3[1], W3[2], W3[3]))], o = 0; p[12] = p[13] = brain.key && brain.key.x ? 1 : 0;
    for (f = 0; f < N; f++) { q = (tick + f) % RING * 2; if (f % 3 === 0) o = brain.act(p, 0, op, f); p[2] += imp[q]; p[3] += imp[q + 1]; if (f === N - 1 && exact[q / 2]) { exact[q / 2] = 0; try { room.setDiscProperties(0, { xspeed: p[2], yspeed: p[3] }); } catch (e) { /* se fue la cancha */ } } p[10] += acc[q]; p[11] += acc[q + 1]; Sim.act(W, p, 0, o & 15, o >> 4); Sim.move(W, p); }
    p[12] = p[13] = p[14] = p[15] = 0; acc[k] = acc[k + 1] = imp[k] = imp[k + 1] = 0; q = (tick + N) % RING * 2;
    if (DR) { drillTick(s, p); if (!brain.macro) { acc[q] = acc[q + 1] = imp[q] = imp[q + 1] = 0; push(0, 0); shove(0, 0); tick++; return; } }
    // Un rifle en marcha se termina cuadro por cuadro; recién después vuelve a pensar.
    var mk = brain.next(p), fresh = mk < 0 && tick % L.every === 0; brain.rf = L.rf; brain.lag = L.see ? Math.min(L.see, seen.length - 1) + N : 0; brain.every = L.every;
    if (fresh) { brain.check(seen[Math.max(0, seen.length - 1 - L.see)], tick); if (Math.random() < L.err) { queue = Math.floor(Math.random() * 9); brain.plan = null; jobId++; tips = []; /* un error a propósito no cuenta como jugada */ } else { brain.tips = tips.length ? tips : null; queue = brain.think(L.see ? seen[Math.max(0, seen.length - 1 - L.see)] : p, p, held); ask(p, L.every); } if (brain.macro) mk = queue; }
    var dir = (mk >= 0 ? mk : queue) & 15, kick = mk >= 0 ? mk >> 4 : queue >> 4 && tick % L.every < L.every - 1 ? 1 : 0; held = kick; if (mk >= 0) queue = dir;
    // La patada la resuelve el mismo simulador: misma distancia y misma fuerza que la de un jugador.
    key.set(p.subarray(0, 12)); if (Sim.act(W, key, ME, dir, kick)) { imp[q] = key[2] - p[2]; imp[q + 1] = key[3] - p[3]; BR.emit('kick'); kicks.push({ t: tick, x: imp[q], y: imp[q + 1] }); } else imp[q] = imp[q + 1] = 0;
    var m = key[15] ? W.pka : W.pa; acc[q] = Sim.DX[dir] * m; acc[q + 1] = Sim.DY[dir] * m; push(acc[q], acc[q + 1]); exact[q / 2] = (imp[q] || imp[q + 1]) && Math.hypot(p[0] - p[4], p[1] - p[5]) > 50 ? 1 : 0; if (exact[q / 2]) shove(0, 0); else shove(imp[q], imp[q + 1]); tick++;
  };
  BR.emit('ready', { size: 'bot' });
})();
