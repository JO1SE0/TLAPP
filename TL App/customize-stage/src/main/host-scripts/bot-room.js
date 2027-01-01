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
  var PEOPLE = OPT.people || {}, who = '';
  function know() {
    var m = PEOPLE[who], all = {}, k, q; if (m) { brain.load(m); return; }
    for (k in PEOPLE) for (q in PEOPLE[k].exp || {}) { var v = PEOPLE[k].exp[q], a = all[q] || (all[q] = [0, 0]); a[0] = (a[0] * a[1] + v[0] * v[1]) / Math.max(1, a[1] + v[1]); a[1] += v[1]; }
    for (q in all) all[q][1] = Math.min(6, all[q][1] / 2); brain.load({ exp: all });
  }
  function setup() {
    var h = humans(); BR.emit('players', { count: h.length });
    if (!h.length) { rival = null; if (room.getScores()) room.stopGame(); return; }
    if (rival != null && h.some(function (p) { return p.id === rival; })) return;
    rival = h[0].id; who = String(h[0].name || '').trim().toLowerCase().slice(0, 25); know(); room.stopGame(); room.setPlayerAdmin(rival, true); room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); room.startGame();
    say('Nivel ' + (auto ? 'que se adapta a vos' : NAMES[Bot.LEVELS[lv].id]) + '. Cambialo con !nivel facil, medio, dificil, pro, imbatible o auto.' + (brain.net.n > 900 ? ' Ya me acuerdo de cómo jugás.' : ''), rival);
  }
  room.onPlayerJoin = setup; room.onPlayerLeave = function (p) { if (p && p.id === rival) { save(true); PEOPLE[who] = brain.save(); } setup(); };
  room.onPositionsReset = function () { seen.length = 0; queue = 0; last = null; key.fill(0); brain.plan = null; brain.macro = null; brain.pend.length = 0; brain.done.length = 0; brain.lastNote = -99; gx = gy = NaN; };
  room.onGameStart = room.onPositionsReset;
  room.onGameStop = function () { save(true); BR.emit('bot', { level: Bot.LEVELS[lv].id, rec: rec }); PEOPLE[who] = brain.save();
    // Queda en la grabación: sirve para saber cómo venía pensando.
    if (brain.thinks > 20) { say('Nivel ' + NAMES[Bot.LEVELS[lv].id] + ' · ' + Math.round(brain.tried / brain.thinks) + ' ideas por jugada en ' + (brain.spent / brain.thinks).toFixed(0) + ' ms'); brain.tried = brain.thinks = brain.spent = 0; } setTimeout(function () { if (rival != null && !room.getScores()) { room.setPlayerTeam(HOST, 2); room.setPlayerTeam(rival, 1); room.startGame(); } }, 2500); };
  room.onPlayerBallKick = function (p) { if (p.id === rival) kicked = true; };
  room.onTeamGoal = function (t) {
    brain.goal(t === 2);
    if (t === 2) { rec.g++; streak = streak < 0 ? streak - 1 : -1; } else { rec.c++; streak = streak > 0 ? streak + 1 : 1; }
    if (auto) { var was = lv; if (streak >= 1 && t === 1) lv = Math.min(Bot.LEVELS.length - 1, lv + 1); else if (streak <= -3) { lv = Math.max(0, lv - 1); } if (was !== lv) { streak = 0; say('Paso a ' + NAMES[Bot.LEVELS[lv].id] + '.'); } }
    save(false);
  };
  room.onPlayerChat = function (p, text) {
    var m = /^!nivel\s+(\S+)/i.exec(String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')); if (!m) return true;
    var id = m[1].toLowerCase(), k = find(id); if (id === 'auto') { auto = true; say('Ahora me adapto a vos.'); } else if (k >= 0) { auto = false; lv = k; say('Nivel ' + NAMES[id] + '.'); } else say('Niveles: facil, medio, dificil, pro, imbatible, auto.', p.id);
    return false;
  };

  room.onGameTick = function () {
    if (rival == null) return;
    var b = room.getDiscProperties(0), me = room.getPlayerDiscProperties(HOST), he = room.getPlayerDiscProperties(rival); if (!b || !me || !he) return;
    var s = new Float64Array(16); s[0] = b.x; s[1] = b.y; s[2] = b.xspeed; s[3] = b.yspeed; s[4] = he.x; s[5] = he.y; s[6] = he.xspeed; s[7] = he.yspeed; s[8] = me.x; s[9] = me.y; s[10] = me.xspeed; s[11] = me.yspeed;
    // Lo que apretaste se deduce de cuánto aceleró tu ficha.
    if (last && tick % 3 === 0 && Math.hypot(s[2], s[3]) > 0) {
      var ax = s[6] / W.pd - last[6], ay = s[7] / W.pd - last[7], a = Math.hypot(ax, ay);
      if (a < W.pa * 1.25) brain.net.learn(last, 0, a < W.pa * 0.3 ? 0 : Bot.aim(ax * 100, ay * 100), kicked || (a > W.pa * 0.3 && a < (W.pa + W.pka) / 2) ? 1 : 0);
      kicked = false;
    }
    last = s; seen.push(s); brain.note(s, tick); if (seen.length > 40) seen.shift();
    // Un rifle en marcha se termina cuadro por cuadro; recién después vuelve a pensar.
    var L = Bot.LEVELS[lv], mk = brain.next(), fresh = mk < 0 && tick % L.every === 0; brain.rf = L.rf; brain.lag = Math.min(L.see, seen.length - 1); brain.every = L.every;
    if (fresh) { var o = seen[Math.max(0, seen.length - 1 - L.see)]; brain.check(o, tick); if (Math.random() < L.err) { queue = Math.floor(Math.random() * 9); brain.plan = null; /* un error a propósito no cuenta como jugada */ } else queue = brain.think(o, s, held); if (brain.macro) mk = queue; }
    var dir = (mk >= 0 ? mk : queue) & 15, kick = mk >= 0 ? mk >> 4 : queue >> 4 && tick % L.every < L.every - 1 ? 1 : 0; held = kick; if (mk >= 0) queue = dir; tick++;
    // La patada la resuelve el mismo simulador: misma distancia y misma fuerza que la de un jugador.
    key.set(s.subarray(0, 12)); if (Sim.act(W, key, ME, dir, kick)) { try { room.setDiscProperties(0, { xspeed: key[2], yspeed: key[3] }); } catch (e) { /* se fue la cancha */ } }
    var f = key[15] ? W.pka : W.pa, x = Sim.DX[dir] * f, y = Sim.DY[dir] * f;
    if (x !== gx || y !== gy) { gx = x; gy = y; room.setPlayerDiscProperties(HOST, { xgravity: x, ygravity: y }); }
  };
  BR.emit('ready', { size: 'bot' });
})();
