/*
 * Script de sala de Haxtral (API headless de HaxBall).
 *
 * Lo inyecta el cliente en https://html5.haxball.com/headless con dos cosas ya
 * puestas en `window`:
 *   · __TL_HOST — la configuración (nombre, cupo, modo, clave de admin…).
 *   · TLHost    — el puente con el cliente: TLHost.emit(tipo, datos).
 *
 * Maneja la sala con comandos, lleva la tabla de la sesión y, si se pidió,
 * graba el replay de cada partido y cambia reglas después de cada gol.
 *
 * Todo lo que se escribe con «!» es comando y no se muestra en el chat.
 */
(function () {
  'use strict';

  var CFG = window.__TL_HOST || {};
  var BR = window.TLHost || { emit: function () {} };
  var RECORD = CFG.record === true;
  var ADMIN_KEY = String(CFG.adminKey || '');
  var HOST_NICK = String(CFG.hostNick || '').toLowerCase();
  // Mutadores de gol. Se pueden prender y apagar con !mutadores.
  var MUT_LIST = (CFG.mutators && CFG.mutators.on) ? CFG.mutators.list : [];
  var MUT_SECS = Math.max(15, Math.min(180, Number(CFG.mutators && CFG.mutators.secs) || 45));
  // Cuándo salen: en cada gol, cada tanto tiempo, o por votación en el chat.
  var MUT_WHEN = ['gol', 'tiempo', 'voto'].indexOf(CFG.mutators && CFG.mutators.when) >= 0 ? CFG.mutators.when : 'gol';
  var MUT_EVERY = Math.max(60, Math.min(600, Number(CFG.mutators && CFG.mutators.every) || 120));
  var VOTE_SECS = 15;
  var mutOn = MUT_LIST.length > 0;

  /* ── Canchas y reglas por modo ─────────────────────────────────────────── */
  var SIZES = {
    x1: { size: 1, score: 3, time: 3 },
    x3: { size: 3, score: 0, time: 10 },
    x4: { size: 4, score: 0, time: 10 },
    x5: { size: 5, score: 0, time: 10 },
    x7: { size: 7, score: 0, time: 12 },
    train: { size: 0, score: 0, time: 0 }
  };
  var CUSTOM_MAPS = CFG.maps || {};
  var MAPS = {
    classic: 'Classic', easy: 'Easy', small: 'Small', big: 'Big', rounded: 'Rounded',
    hockey: 'Hockey', bighockey: 'Big Hockey', bigeasy: 'Big Easy', bigrounded: 'Big Rounded', huge: 'Huge'
  };

  /* ── Camisetas ─────────────────────────────────────────────────────────── */
  var KITS = {
    argentina: [90, 0x101010, [0x75AADB, 0xFFFFFF, 0x75AADB]],
    brasil: [0, 0x1B6B2F, [0xFFDF00]],
    boca: [0, 0xF7D117, [0x0A2A66, 0xF7D117, 0x0A2A66]],
    river: [45, 0xE30613, [0xFFFFFF, 0xE30613, 0xFFFFFF]],
    haxtral: [45, 0xF4F0FA, [0x7B3FE4, 0x9B5CFF, 0x7B3FE4]],
    racing: [90, 0x111111, [0x7FC6F0, 0xFFFFFF, 0x7FC6F0]],
    independiente: [0, 0xFFFFFF, [0xD7141A]],
    sanlorenzo: [90, 0xFFFFFF, [0x0A2A66, 0xC8102E, 0x0A2A66]],
    rojo: [0, 0xFFFFFF, [0xE56E56]],
    azul: [0, 0xFFFFFF, [0x5689E5]],
    negro: [0, 0xFFFFFF, [0x1B1B1B]],
    blanco: [0, 0x222222, [0xF2F2F2]],
    verde: [0, 0xFFFFFF, [0x2E9E4F]],
    amarillo: [0, 0x222222, [0xF2D12E]],
    naranja: [0, 0xFFFFFF, [0xE8832A]],
    violeta: [0, 0xFFFFFF, [0x7B4FC9]]
  };

  var room = HBInit({
    roomName: String(CFG.name || 'Sala Haxtral'),
    maxPlayers: Math.max(2, Math.min(30, Number(CFG.maxPlayers) || 16)),
    public: CFG.listed !== false,
    noPlayer: true,
    password: CFG.password ? String(CFG.password) : undefined,
    token: CFG.token ? String(CFG.token) : undefined
  });

  var sizeKey = CFG.size === 'train' ? 'train' : SIZES['x' + CFG.size] ? 'x' + CFG.size : 'x3';
  var uniforms = { 1: null, 2: null };
  var game = null;
  var session = {}; // por nombre: { w, l, g, a, o, m } mientras la sala vive

  /* ── Utilidades ────────────────────────────────────────────────────────── */
  var fold = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var players = function () { return room.getPlayerList(); };
  var byId = function (id) { return players().filter(function (p) { return p.id === id; })[0] || null; };
  var running = function () { return !!room.getScores(); };

  function say(msg, to, color) {
    try { room.sendAnnouncement(msg, to == null ? null : to, color == null ? 0xE8CF8E : color, 'normal', 1); }
    catch (e) { try { room.sendChat(msg, to == null ? undefined : to); } catch (e2) { /* sin chat */ } }
  }

  function b64(u8) {
    var s = '';
    var step = 0x8000;
    for (var i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
    return btoa(s);
  }

  function ensureAdmin() {
    var list = players();
    if (!list.length) return;
    if (list.some(function (p) { return p.admin; })) return;
    room.setPlayerAdmin(list[0].id, true);
    say(list[0].name + ' quedó como admin.');
  }

  /* ── Aplicar un modo (cancha, límites) ─────────────────────────────────── */
  function applyMode(key, announce) {
    var m = SIZES[key];
    if (!m) return false;
    sizeKey = key;
    var text = CUSTOM_MAPS[key];
    var loaded = false;
    if (text) { try { room.setCustomStadium(text); loaded = true; } catch (e) { loaded = false; } }
    room.setScoreLimit(m.score);
    room.setTimeLimit(m.time);
    room.setTeamsLock(false);
    if (announce) {
      var lim = (m.score ? m.score + ' goles' : 'sin límite de goles') + ', ' + (m.time ? m.time + ' min' : 'sin tiempo');
      say('Modo ' + key + ': ' + lim + '.' + (loaded ? '' : ' (Falta el mapa de ' + key + ': queda la cancha actual.)'));
    }
    BR.emit('mode', { mode: key });
    return true;
  }

  /* ── Equipos ───────────────────────────────────────────────────────────── */
  function swapTeams() {
    players().forEach(function (p) {
      if (p.team === 1) room.setPlayerTeam(p.id, 2);
      else if (p.team === 2) room.setPlayerTeam(p.id, 1);
    });
    var u = uniforms[1]; uniforms[1] = uniforms[2]; uniforms[2] = u;
    say('Equipos cambiados de lado.');
  }

  function shuffleTeams() {
    var m = SIZES[sizeKey];
    if (!m.size) { say('En !train no hay equipos para mezclar.'); return; }
    var pool = players().slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    pool.forEach(function (p, idx) {
      var team = idx < m.size ? 1 : idx < m.size * 2 ? 2 : 0;
      room.setPlayerTeam(p.id, team);
    });
    say('Equipos mezclados al azar (' + sizeKey + ').');
  }

  function setKit(team, name) {
    var kit = KITS[fold(name)];
    if (!kit) return false;
    room.setTeamColors(team, kit[0], kit[1], kit[2]);
    uniforms[team] = fold(name);
    return true;
  }

  function resetKit(team) {
    room.setTeamColors(team, 0, 0, []);
    uniforms[team] = null;
  }

  function applyKit(team, name) {
    if (!name) { resetKit(team); return; }
    setKit(team, name);
  }

  function kitCommand(args) {
    var a = args.map(fold);
    if (!a.length) {
      say('Camisetas: !camis rojo|azul <nombre> · !camis swap · !camis reset');
      say('Disponibles: ' + Object.keys(KITS).join(', '));
      return;
    }
    if (a[0] === 'swap') {
      var u1 = uniforms[1]; var u2 = uniforms[2];
      applyKit(1, u2); applyKit(2, u1);
      uniforms[1] = u2; uniforms[2] = u1;
      say('Camisetas intercambiadas.');
      return;
    }
    if (a[0] === 'reset') { resetKit(1); resetKit(2); say('Camisetas restablecidas.'); return; }
    var team = a[0] === 'rojo' || a[0] === 'red' ? 1 : a[0] === 'azul' || a[0] === 'blue' ? 2 : 0;
    if (!team || !a[1]) { say('Uso: !camis rojo|azul <nombre>'); return; }
    if (a[1] === 'reset') { resetKit(team); say('Camiseta del equipo ' + (team === 1 ? 'rojo' : 'azul') + ' restablecida.'); return; }
    if (!setKit(team, a[1])) { say('No conozco esa camiseta. Probá !camis para ver la lista.'); return; }
    say('Equipo ' + (team === 1 ? 'rojo' : 'azul') + ': ' + a[1] + '.');
  }

  /* ── Estadísticas de la sala ───────────────────────────────────────────── */
  function row(name) { return session[name] || (session[name] = { w: 0, l: 0, g: 0, a: 0, o: 0, m: 0 }); }

  function statsText() {
    var names = Object.keys(session);
    if (!names.length) return 'Todavía no hay partidos en esta sala.';
    names.sort(function (x, y) { return session[y].w - session[x].w || session[y].g - session[x].g; });
    return names.slice(0, 8).map(function (n, i) {
      var r = session[n];
      return (i + 1) + '. ' + n + ' — ' + r.w + ' ganados, ' + r.g + ' goles, ' + r.a + ' asist.';
    }).join('\n');
  }

  /* ── Registro de partido ─────────────────────────────────────── */
  function ensure(p) {
    if (!game || !p) return null;
    var s = game.stats[p.id];
    if (!s) s = game.stats[p.id] = { name: p.name, team: p.team, g: 0, a: 0, o: 0 };
    s.name = p.name;
    if (p.team > 0) s.team = p.team;
    return s;
  }

  function startGame() {
    game = { at: Date.now(), kicks: [], stats: {}, done: false };
    players().forEach(function (p) { if (p.team > 0) ensure(p); });
    if (RECORD) { try { room.startRecording(); } catch (e) { /* sin grabación */ } }
  }

  function finishGame(scores) {
    if (!game || game.done) return;
    game.done = true;
    var winner = scores.red > scores.blue ? 1 : scores.blue > scores.red ? 2 : 0;
    var onField = {};
    players().forEach(function (p) { if (p.team > 0) { onField[p.id] = p.team; ensure(p); } });
    var merged = {};
    Object.keys(game.stats).forEach(function (id) {
      var s = game.stats[id];
      var endTeam = onField[id] || 0;
      var played = endTeam > 0;
      if (!played && s.g === 0 && s.a === 0 && s.o === 0) return;
      var key = s.name;
      var r = merged[key] || (merged[key] = { n: key, t: (endTeam || s.team) - 1, g: 0, a: 0, o: 0, p: 0, w: 0 });
      r.g += s.g; r.a += s.a; r.o += s.o;
      if (played) { r.p = 1; if (winner && endTeam === winner) r.w = 1; r.t = endTeam - 1; }
    });
    var list = Object.keys(merged).map(function (k) { return merged[k]; });
    list.forEach(function (r) {
      var s = row(r.n);
      s.g += r.g; s.a += r.a; s.o += r.o;
      if (r.p) { s.m++; if (winner) { if (r.w) s.w++; else s.l++; } }
    });
    var who = winner === 1 ? 'Rojo' : winner === 2 ? 'Azul' : 'Empate';
    say('Final: Rojo ' + scores.red + ' – ' + scores.blue + ' Azul (' + who + '). !stats para ver la tabla.');
    if (RECORD) {
      try {
        var rec = room.stopRecording();
        if (rec && rec.length) BR.emit('replay', { name: sizeKey + '-' + new Date(game.at).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '-' + scores.red + 'a' + scores.blue, data: b64(rec) });
      } catch (e) { /* sin replay */ }
    }
  }

  /* ── Eventos de la sala ────────────────────────────────────────────────── */
  room.onRoomLink = function (url) { BR.emit('link', url); };

  room.onPlayerJoin = function (p) {
    say('Bienvenido ' + p.name + '. Escribí !ayuda para ver los comandos.', p.id);
    if (!players().some(function (x) { return x.admin; }) || (HOST_NICK && fold(p.name) === HOST_NICK)) {
      room.setPlayerAdmin(p.id, true);
    }
    BR.emit('players', { count: players().length });
  };

  room.onPlayerLeave = function () {
    ensureAdmin();
    BR.emit('players', { count: players().length });
  };

  room.onPlayerTeamChange = function (p) {
    if (game && !game.done) ensure(byId(p.id));
    // Quien entra a la cancha con un mutador en marcha juega con las mismas reglas.
    if (!mut.saved) return;
    delete mut.saved.players[p.id];
    var m = MUTATORS[mut.id];
    if (p.team && m && m.all) { try { touchPlayer(p.id, m.all); } catch (e) { /* todavía sin disco */ } }
  };


  /* ── Mutadores ──────────────────────────────────────────────────────────
     Cambian una regla durante unos segundos, para los dos equipos por igual.
     Salen en cada gol, cada tanto tiempo o por votación (MUT_WHEN). Lo que se
     toca se anota antes y se devuelve al terminar o cuando el partido se frena.
     `ball`, `all` y `posts` dicen qué propiedades cambian; `tick` se repite
     mientras dura, cada `each` milisegundos. */
  var MUTATORS = {
    gigante:    { name: 'Pelota gigante',     ball: function (b) { return { radius: b.radius * 1.8 }; } },
    mini:       { name: 'Pelota mini',        ball: function (b) { return { radius: Math.max(3, b.radius * 0.6) }; } },
    pesada:     { name: 'Pelota pesada',      ball: function (b) { return { invMass: b.invMass * 0.35, damping: Math.min(0.999, b.damping - 0.004) }; } },
    resbalosa:  { name: 'Pelota resbalosa',   ball: function () { return { damping: 0.999 }; } },
    rebotona:   { name: 'Pelota rebotona',    ball: function () { return { bCoeff: 1.05, damping: 0.995 }; } },
    loca:       { name: 'Pelota loca',        each: 1500, tick: tickCrazy },
    iman:       { name: 'Pelota imán',        each: 200, ball: function () { return { xgravity: 0, ygravity: 0 }; }, tick: tickMagnet },
    chicos:     { name: 'Discos chicos',      all: function (d) { return { radius: Math.max(6, d.radius * 0.65) }; } },
    grandes:    { name: 'Discos grandes',     all: function (d) { return { radius: d.radius * 1.5 }; } },
    turbo:      { name: 'Turbo',              all: function (d) { return { damping: slip(d.damping, 0.75) }; } },
    lentos:     { name: 'Cámara lenta',       all: function (d) { return { damping: slip(d.damping, 1.6) }; } },
    chocadores: { name: 'Autitos chocadores', all: function () { return { bCoeff: 1.2 }; } },
    fantasmas:  { name: 'Fantasmas (los jugadores se atraviesan)', all: function (d) { return { cMask: d.cMask & ~TEAMS_MASK }; } },
    viento:     { name: 'Viento',             ball: function () { return { xgravity: (Math.random() < 0.5 ? -1 : 1) * 0.02 }; } },
    gravedad:   { name: 'Gravedad (todo cae para abajo)', ball: function () { return { ygravity: 0.025 }; }, all: function () { return { ygravity: 0.03 }; } },
    arcos:      { name: 'Arcos chicos',       posts: function (d) { return { radius: Math.max(d.radius, Math.abs(d.y) * 0.4) }; } }
  };
  var CF = room.CollisionFlags || { red: 2, blue: 4 };
  var TEAMS_MASK = CF.red | CF.blue;
  var mut = { pending: null, saved: null, id: '', timer: 0, tick: 0, last: '', next: 0 };
  var vote = null; // { options, by, timer } mientras se vota

  /** Más o menos frenado que lo normal: con menos freno se corre más rápido. */
  function slip(damping, k) { return 1 - (1 - (damping || 0.96)) * k; }

  function tickCrazy() {
    var b = room.getDiscProperties(0);
    // Quieta en el saque no se toca: si no, la pelota saca sola.
    if (!b || Math.abs(b.xspeed) + Math.abs(b.yspeed) < 0.3) return;
    var a = Math.random() * Math.PI * 2;
    room.setDiscProperties(0, { xspeed: b.xspeed + Math.cos(a) * 2.2, yspeed: b.yspeed + Math.sin(a) * 2.2 });
  }

  function tickMagnet() {
    var b = room.getDiscProperties(0);
    if (!b) return;
    var near = null, best = 130;
    players().forEach(function (p) {
      if (!p.team || !p.position) return;
      var d = Math.sqrt(Math.pow(p.position.x - b.x, 2) + Math.pow(p.position.y - b.y, 2));
      if (d < best && d > 1) { best = d; near = p.position; }
    });
    var gx = near ? (near.x - b.x) / best * 0.045 : 0, gy = near ? (near.y - b.y) / best * 0.045 : 0;
    // Sin nadie cerca y ya sin tirón no se manda nada: no se le carga la red a la sala.
    if (!near && !b.xgravity && !b.ygravity) return;
    room.setDiscProperties(0, { xgravity: gx, ygravity: gy });
  }

  /** Los palos: de los discos fijos a cada lado, el par más cercano al medio del arco. */
  function findPosts() {
    var n = room.getDiscCount ? room.getDiscCount() : 0;
    var all = [], far = 0;
    for (var i = 1; i < n; i++) {
      var d = room.getDiscProperties(i);
      if (!d || d.invMass || !(d.radius >= 2 && d.radius <= 20)) continue;
      all.push({ i: i, d: d });
      far = Math.max(far, Math.abs(d.x));
    }
    var out = [];
    [-1, 1].forEach(function (side) {
      [-1, 1].forEach(function (half) {
        var c = all.filter(function (o) { return o.d.x * side > far * 0.6 && o.d.y * half > 15; })
          .sort(function (a, b) { return Math.abs(a.d.y) - Math.abs(b.d.y); })[0];
        if (c) out.push(c.i);
      });
    });
    return out.length === 4 ? out : [];
  }

  /** Cambia un disco anotando cómo estaba. Si ya estaba anotado, parte de lo original. */
  function touch(store, key, get, set, change) {
    var now = get();
    if (!now) return;
    var orig = store[key] || {};
    var base = {};
    Object.keys(now).forEach(function (k) { base[k] = k in orig ? orig[k] : now[k]; });
    var next = change(base);
    Object.keys(next).forEach(function (k) { if (!(k in orig)) orig[k] = base[k] == null ? 0 : base[k]; });
    store[key] = orig;
    set(next);
  }
  function touchDisc(i, change) {
    touch(mut.saved.discs, i, function () { return room.getDiscProperties(i); }, function (v) { room.setDiscProperties(i, v); }, change);
  }
  function touchPlayer(id, change) {
    touch(mut.saved.players, id, function () { return room.getPlayerDiscProperties(id); }, function (v) { room.setPlayerDiscProperties(id, v); }, change);
  }

  function mutPaint(m) {
    if (m.ball) touchDisc(0, m.ball);
    if (m.posts) mut.saved.posts.forEach(function (i) { touchDisc(i, m.posts); });
    if (m.all) players().forEach(function (p) { if (p.team) touchPlayer(p.id, m.all); });
  }

  function mutRestore() {
    clearTimeout(mut.timer);
    clearInterval(mut.tick);
    mut.timer = mut.tick = 0;
    mut.id = '';
    var s = mut.saved;
    mut.saved = null;
    if (!s) return;
    Object.keys(s.discs).forEach(function (i) { try { room.setDiscProperties(Number(i), s.discs[i]); } catch (e) { /* ya no está */ } });
    Object.keys(s.players).forEach(function (id) { try { room.setPlayerDiscProperties(Number(id), s.players[id]); } catch (e) { /* ya se fue */ } });
  }

  function options() {
    // Sin palos reconocibles (mapas raros), «Arcos chicos» no entra en el sorteo.
    return MUT_LIST.filter(function (id) { return MUTATORS[id] && (id !== 'arcos' || findPosts().length); });
  }

  function pick() {
    var pool = options().filter(function (id) { return id !== mut.last; });
    if (!pool.length) pool = options();
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }

  function mutApply(id) {
    var m = MUTATORS[id];
    if (!m || !game || game.done || !room.getDiscProperties(0)) return false;
    mutRestore();
    mut.saved = { discs: {}, players: {}, posts: m.posts ? findPosts() : [] };
    if (m.posts && !mut.saved.posts.length) { mut.saved = null; return false; }
    mut.id = mut.last = id;
    mutPaint(m);
    if (m.tick) mut.tick = setInterval(function () { try { m.tick(); } catch (e) { /* sin pelota */ } }, m.each);
    say('Mutador: ' + m.name + ' durante ' + MUT_SECS + ' s.', null, 0xFFD23F);
    mut.timer = setTimeout(function () {
      mutRestore();
      say('Vuelve todo a la normalidad.', null, 0xB8C0D0);
    }, MUT_SECS * 1000);
    return true;
  }

  /* Votación: tres opciones; se vota escribiendo 1, 2 o 3 en el chat. */
  function voteClose() { if (vote) clearTimeout(vote.timer); vote = null; }

  function voteStart() {
    if (vote || !game || game.done) return false;
    var pool = options().filter(function (id) { return id !== mut.last; });
    if (pool.length < 2) { mutApply(pick()); return true; }
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    var opts = pool.slice(0, 3);
    vote = { options: opts, by: {}, timer: setTimeout(voteEnd, VOTE_SECS * 1000) };
    say('¡A votar! Escribí el número en el chat (' + VOTE_SECS + ' s):  ' +
      opts.map(function (id, n) { return (n + 1) + ' = ' + MUTATORS[id].name; }).join('  ·  '), null, 0xB48CFF);
    return true;
  }

  function voteEnd() {
    var v = vote;
    voteClose();
    if (!v || !game || game.done || !mutOn) return;
    var count = v.options.map(function () { return 0; });
    var ids = players().map(function (p) { return String(p.id); });
    Object.keys(v.by).forEach(function (id) { if (ids.indexOf(id) >= 0) count[v.by[id]]++; });
    var top = Math.max.apply(null, count);
    var best = v.options.filter(function (id, n) { return count[n] === top; });
    var win = best[Math.floor(Math.random() * best.length)];
    say(top ? 'Ganó «' + MUTATORS[win].name + '» con ' + top + (top === 1 ? ' voto.' : ' votos.') : 'Nadie votó: sale uno al azar.', null, 0xB48CFF);
    mutApply(win);
  }

  /** Un voto. Devuelve true si el mensaje era eso (y entonces no va al chat). */
  function voteTake(p, text) {
    var n = vote && /^\s*[1-3]\s*$/.test(text) ? Number(text) - 1 : -1;
    if (n < 0 || n >= vote.options.length) return false;
    vote.by[p.id] = n;
    say('Votaste ' + MUTATORS[vote.options[n]].name + '.', p.id);
    return true;
  }

  // El reloj es el del partido: con el juego en pausa o entre goles no corre.
  if (MUT_LIST.length && MUT_WHEN !== 'gol') {
    setInterval(function () {
      if (!mutOn || !game || game.done || vote) return;
      var sc = room.getScores();
      if (!sc || sc.time < mut.next) return;
      mut.next = sc.time + MUT_EVERY;
      try { if (MUT_WHEN === 'voto') voteStart(); else mutApply(pick()); } catch (e) { /* se prueba en la próxima */ }
    }, 1000);
  }

  function mutStop() { mut.pending = null; voteClose(); mutRestore(); }

  // Los discos vuelven al medio después del gol: ahí recién se aplica, para que
  // el cambio no los agarre en pleno festejo ni en una posición rara.
  room.onPositionsReset = function () {
    try {
      if (mut.pending) { var id = mut.pending; mut.pending = null; mutApply(id); }
      else if (mut.id) mutPaint(MUTATORS[mut.id]);
    } catch (e) { /* sin mutador */ }
  };

  room.onGameStart = function () { mutStop(); mut.next = MUT_EVERY; startGame(); };

  room.onGameStop = function () {
    mutStop();
    if (game && !game.done) {
      game.done = true;
      if (RECORD) { try { room.stopRecording(); } catch (e) { /* nada */ } }
    }
  };

  room.onPlayerBallKick = function (p) {
    if (!game || game.done) return;
    game.kicks.push({ id: p.id, team: p.team, name: p.name, t: Date.now() });
    if (game.kicks.length > 8) game.kicks.shift();
  };

  room.onTeamGoal = function (team) {
    if (!game || game.done) return;
    var kicks = game.kicks;
    var last = kicks[kicks.length - 1];
    var line = 'Gol del equipo ' + (team === 1 ? 'rojo' : 'azul');
    if (last) {
      var s = ensure(byId(last.id)) || { g: 0, a: 0, o: 0 };
      if (last.team === team) {
        s.g++;
        var prev = kicks[kicks.length - 2];
        line = 'Gol de ' + last.name;
        if (prev && prev.team === team && prev.id !== last.id && Date.now() - prev.t < 12000) {
          var as = ensure(byId(prev.id));
          if (as) as.a++;
          line += ' (asist. ' + prev.name + ')';
        }
      } else {
        s.o++;
        line = 'Gol en contra de ' + last.name;
      }
    }
    game.kicks = [];
    say(line + '.');
    if (mutOn && MUT_WHEN === 'gol') { mutRestore(); mut.pending = pick(); }
  };

  room.onTeamVictory = function (scores) { finishGame(scores); };

  /* ── Comandos ──────────────────────────────────────────────────────────── */
  var HELP = [
    'Comandos de todos: !ayuda · !stats · !admin <clave>',
    'Admin: !x1 !x3 !x4 !x5 !x7 !train · !swap · !mezclar · !camis · !mutadores · !mutador nombre · !votar · !start · !stop · !pausa · !limite N · !tiempo N · !mapa nombre · !spec · !kick nombre'
  ];

  function isAdmin(p) { var cur = byId(p.id); return !!(cur && cur.admin); }

  function command(p, text) {
    var parts = text.slice(1).trim().split(/\s+/);
    var cmd = fold(parts.shift());
    var args = parts;

    if (cmd === 'ayuda' || cmd === 'help' || cmd === 'comandos') { HELP.forEach(function (l) { say(l, p.id); }); return; }
    if (cmd === 'stats' || cmd === 'tabla') { say(statsText(), p.id); return; }
    if (cmd === 'admin') {
      if (ADMIN_KEY && args[0] === ADMIN_KEY) { room.setPlayerAdmin(p.id, true); say(p.name + ' es admin.'); }
      else say('Clave incorrecta.', p.id);
      return;
    }
    if (!isAdmin(p)) { say('Ese comando es sólo para admins.', p.id); return; }

    if (SIZES[cmd]) {
      if (running()) { say('Frená el partido primero (!stop).', p.id); return; }
      applyMode(cmd, true);
      return;
    }
    switch (cmd) {
      case 'swap': case 'cambiar':
        if (running()) { say('Con el partido en juego no. Usá !stop primero.', p.id); return; }
        swapTeams(); return;
      case 'mezclar': case 'random':
        if (running()) { say('Con el partido en juego no. Usá !stop primero.', p.id); return; }
        shuffleTeams(); return;
      case 'camis': case 'camisetas': case 'camiseta': kitCommand(args); return;
      case 'mutadores':
        if (!MUT_LIST.length) { say('Los mutadores se eligen al hostear la sala.', p.id); return; }
        mutOn = !mutOn;
        if (!mutOn) mutStop();
        say('Mutadores ' + (mutOn ? 'activados' : 'desactivados') + '.');
        return;
      case 'mutador': {
        var want = fold(args.join(''));
        if (want === 'fin' || want === 'nada') { mutStop(); say('Vuelve todo a la normalidad.', null, 0xB8C0D0); return; }
        if (!MUTATORS[want]) { say('Uso: !mutador nombre (o fin). Hay: ' + Object.keys(MUTATORS).join(', '), p.id); return; }
        if (!game || game.done) { say('Hace falta un partido en juego.', p.id); return; }
        voteClose();
        if (!mutApply(want)) say('Ese mutador no anda en esta cancha.', p.id);
        return;
      }
      case 'votar':
        if (!MUT_LIST.length) { say('Los mutadores se eligen al hostear la sala.', p.id); return; }
        if (!voteStart()) say(vote ? 'Ya hay una votación.' : 'Hace falta un partido en juego.', p.id);
        return;
      case 'start': case 'iniciar': room.startGame(); return;
      case 'stop': case 'parar': room.stopGame(); return;
      case 'pausa': room.pauseGame(!room.isGamePaused()); return;
      case 'reiniciar': room.stopGame(); setTimeout(function () { room.startGame(); }, 400); return;
      case 'limite': { var n = parseInt(args[0], 10); if (n >= 0 && n <= 30) { room.setScoreLimit(n); say('Límite de goles: ' + (n || 'sin límite') + '.'); } else say('Uso: !limite 7', p.id); return; }
      case 'tiempo': { var t = parseInt(args[0], 10); if (t >= 0 && t <= 60) { room.setTimeLimit(t); say('Tiempo: ' + (t || 'sin límite') + ' min.'); } else say('Uso: !tiempo 7', p.id); return; }
      case 'mapa': {
        if (running()) { say('Frená el partido primero (!stop).', p.id); return; }
        var name = MAPS[fold(args.join(''))];
        if (!name) { say('Mapas: ' + Object.keys(MAPS).join(', '), p.id); return; }
        room.setDefaultStadium(name); say('Cancha: ' + name + '.'); return;
      }
      case 'spec': players().forEach(function (x) { room.setPlayerTeam(x.id, 0); }); say('Todos a espectadores.'); return;
      case 'kick': {
        var target = fold(args.join(' '));
        var victim = players().filter(function (x) { return fold(x.name) === target; })[0];
        if (!victim) { say('No encuentro a ese jugador.', p.id); return; }
        room.kickPlayer(victim.id, 'Expulsado por un admin', false); return;
      }
      default: say('No conozco ese comando. !ayuda', p.id);
    }
  }

  room.onPlayerChat = function (p, text) {
    if (typeof text === 'string' && voteTake(p, text)) return false;
    if (typeof text === 'string' && text.charAt(0) === '!') {
      try { command(p, text); } catch (e) { say('Error en el comando: ' + (e && e.message), p.id); }
      return false;
    }
    return true;
  };

  applyMode(sizeKey, false);
  BR.emit('ready', { size: sizeKey });
})();
