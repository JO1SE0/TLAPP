'use strict';
/*
 * Práctica contra el bot, adentro de la ventana del juego.
 *
 * `window.__tvmPractice` (ver patchPractice en game-patch.js) arma un partido de HaxBall de verdad
 * que no sale de la PC. Acá se maneja: se sienta al bot, se le cuenta cada cuadro, se aprietan sus
 * teclas, y se acomodan las jugadas de cada modo.
 *
 * Todo lo que mueve la cancha pasa por las órdenes del propio juego (las mismas que usa una sala),
 * así que si tocás grabar, la grabación sale completa y se puede mirar como cualquier otra.
 */
const LEVELS = [['facil', 'Fácil'], ['medio', 'Medio'], ['dificil', 'Difícil'], ['pro', 'Pro'], ['imbatible', 'Imbatible'], ['auto', 'A tu medida']];
const MODES = [
  ['jugar', 'Jugar', 'x1 sin límite de goles'],
  ['marcar', 'Marcarlo', 'Él ataca, vos defendés'],
  ['pasar', 'Pasarlo', 'Vos atacás, él defiende'],
  ['esquina', 'Desde la esquina', 'Cada jugada arranca ahí'],
  ['gol', 'Último gol', 'Repetí la jugada que te hizo'],
  ['rifles', 'Sus rifles', 'Él patea, vos atajás'],
  ['mirar', 'Verlo esquinear', 'Sale con otro bot encima'],
  ['bots', 'Bot contra bot', 'Mirás y copiás']
];
const nameOf = (list, id) => (list.find((m) => m[0] === id) || list[0])[1];
const WATCH = new Set(['mirar', 'bots']);
const DRILL = new Set(['marcar', 'pasar', 'esquina', 'gol', 'mirar']);
const ME = 0, BOT = 1, BOT2 = 2;
const KEEP = 420; // 7 segundos de historia

function create({ send, log, typing, bound }) {
  let P = null, view = null, doc = null, F = null, opt = null, W1 = null, W2 = null, url = '', geo = null;
  let mode = 'jugar', level = 'auto', ready = 0, steps = 0, queued = false, wasPhase = 0, wanted = null, after = 0, since = 0, away = 0, lastX = 0, kicked = false, tally = { n: 0, ok: 0 }, rec = { g: 0, c: 0 }, autoLv = '';
  let now12 = new Float64Array(12); const ring = new Float64Array(KEEP * 12); let head = 0, filled = 0, lastGoal = null, offer = 0, fresh = true, hud = null, open = false, pausedByUs = false, clock = 0;

  const match = () => P.room[F.game];
  const player = (id) => { const L = P.room[F.players]; for (let i = 0; i < L.length; i++) if (L[i][F.playerId] === id) return L[i]; return null; };
  const phase = () => { const m = match(); return m ? m[F.practice.phase] : -1; };
  function disc(d, out, at) { const p = d[F.pos], v = d[F.practice.speed]; out[at] = p.x; out[at + 1] = p.y; out[at + 2] = v.x; out[at + 3] = v.y; }
  /** La cancha de ahora: pelota, rojo y azul. */
  function look(out) {
    const m = match(); if (!m) return false; const r = player(WATCH.has(mode) ? BOT2 : ME), b = player(BOT); if (!r || !b || !r[F.disc] || !b[F.disc]) return false;
    disc(m[F.world][F.discs][0], out, 0); disc(r[F.disc], out, 4); disc(b[F.disc], out, 8); return true;
  }
  /** Órdenes sin que el chat se llene de «se detuvo el partido», «empezó el partido»… */
  function quietly(fn) {
    const R = P.room, back = []; for (const k of Object.keys(R)) if (typeof R[k] === 'function' && !(k === F.practice.beat)) { back.push([k, R[k]]); R[k] = null; }
    try { fn(); } finally { for (const [k, v] of back) if (R[k] == null) R[k] = v; }
  }

  /* ── Las jugadas ── */
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sign = () => (Math.random() < 0.5 ? 1 : -1);
  function corner(sx, sy, gap, blue) { // el que la tiene, de espaldas al otro
    const bx = sx * (geo.w - 26), by = sy * (geo.h - 26), k = Math.SQRT1_2, R = geo.R + 2;
    const a = [bx - sx * k * R, by - sy * k * R, 0, 0], b = [bx - sx * k * (R + gap), by - sy * k * (R + gap), 0, 0];
    return { ball: [bx, by, sx * 0.02, 0], red: blue ? b : a, blue: blue ? a : b };
  }
  function scene() {
    const R = geo.R + 6, y = rnd(-geo.h * 0.55, geo.h * 0.55);
    if (mode === 'marcar') { const x = rnd(40, 170); return { ball: [x, y, 0.02, 0], blue: [x + R, y, 0, 0], red: [x - rnd(130, 210), y * 0.5, 0, 0] }; }
    if (mode === 'pasar') { const x = -rnd(40, 170); return { ball: [x, y, 0.02, 0], red: [x - R, y, 0, 0], blue: [x + rnd(130, 210), y * 0.5, 0, 0] }; }
    if (mode === 'esquina') return corner(sign(), sign(), 62, Math.random() < 0.5);
    if (mode === 'mirar') return corner(sign(), sign(), 62, true);
    if (mode === 'gol' && lastGoal) return lastGoal;
    return { ball: [0, 0, 0, 0], red: [-geo.w * 0.49, 0, 0, 0], blue: [geo.w * 0.49, 0, 0, 0], kickoff: true };
  }
  function place(s) {
    if (!match()) return; quietly(() => { P.put(false, 0, s.ball); P.put(true, WATCH.has(mode) ? BOT2 : ME, s.red); P.put(true, BOT, s.blue); });
    since = 0; away = 0; filled = 0; tell({ t: 'fresh' });
    if (s.hold) { quietly(() => { P.pause(true); P.pause(false); }); } // los dos segundos de cuenta de HaxBall, para acomodarte
  }
  /** Arranca de nuevo la jugada. `hard`: también corta un festejo (pone el marcador de la cancha en cero). */
  function restart(hard) {
    if (!P || !ready) return; wanted = null; after = 0; offer = 0; const ph = phase();
    if (ph < 0 || hard || ph >= 2) { quietly(() => { if (match()) P.stop(); if (!fresh) P.start(); }); if (fresh) { fresh = false; P.start(); } /* la primera vez va con aviso: así se cierra el menú de la sala */ wasPhase = 0; tell({ t: 'fresh' }); filled = 0; since = 0; }
    if (mode === 'jugar' || mode === 'bots' || mode === 'rifles') { if (!(ph < 0 || hard || ph >= 2)) place(scene()); } else place(scene());
    paint();
  }
  function seats() {
    const red = WATCH.has(mode) ? BOT2 : ME, out = red === ME ? BOT2 : ME;
    quietly(() => {
      if (match()) P.stop();
      if (red === BOT2 && !player(BOT2)) P.join(BOT2, 'Haxtral Bot 2', 'B2');
      if (opt.crowd && !player(10)) for (let i = 0; i < opt.crowd; i++) { P.join(10 + i, 'Jugador ' + (i + 1), String(i + 2)); P.team(10 + i, i % 2 ? P.red : P.blue); }
      if (player(out)) P.team(out, P.none); P.team(red, P.red); P.team(BOT, P.blue);
    });
  }
  function setMode(id) {
    if (id === 'gol' && !lastGoal) { flash('Todavía no te hizo ninguno'); return; }
    mode = id; tally = { n: 0, ok: 0 }; offer = 0; send('practice:prefs', { mode: id === 'gol' ? 'jugar' : id, level });
    if (WATCH.has(mode) && !W2) W2 = helper(true); if (!WATCH.has(mode) && W2) { W2.terminate(); W2 = null; }
    seats(); tell(modeMsg()); menu(false); restart(true);
  }
  const modeMsg = () => ({ t: 'mode', id: mode === 'rifles' ? 'rifles' : 'jugar', watch: WATCH.has(mode) });
  function setLevel(id) { level = id; autoLv = ''; if (W1) W1.postMessage({ t: 'level', id }); send('practice:prefs', { mode: mode === 'gol' ? 'jugar' : mode, level }); paint(); }

  /* ── Los bots ── */
  function tell(m) { if (W1) W1.postMessage(m); if (W2) W2.postMessage(m); }
  function helper(second) {
    const w = new view.Worker(url);
    w.onerror = (e) => log('error', 'práctica: ' + (e && e.message || 'el hilo del bot no arrancó'));
    w.onmessage = (e) => {
      const d = e.data; if (!P) return;
      if (d.t === 'keys') { if (match()) P.keys(second ? BOT2 : BOT, second ? flip(d.w) : d.w); }
      else if (d.t === 'put') { if (phase() >= 0 && phase() < 2) quietly(() => { P.put(false, 0, [d.b[0], d.b[1], 0.01, 0]); P.put(true, BOT, d.p); }); }
      else if (d.t === 'tally') { tally = { n: d.n, ok: d.n - d.g }; paint(); }
      else if (d.t === 'level') { autoLv = d.id; paint(); }
      else if (d.t === 'mem') send('practice:learn', { who: d.who, mem: d.mem });
      else if (d.t === 'oops') log('error', 'bot: ' + d.m);
      else if (d.t === 'ready' && !second) { geo = { w: d.gx, h: d.top, R: d.R }; ready = 1; seats(); restart(true); }
    };
    w.postMessage({ t: 'init', map: opt.map, people: second ? {} : opt.people, who: opt.nick, level: second ? 'imbatible' : level, learn: !second });
    return w;
  }
  const flip = (w) => (w & 19) | (w & 4 ? 8 : 0) | (w & 8 ? 4 : 0);
  /** El segundo bot juega de rojo: se le muestra la cancha dada vuelta, así es el mismo cerebro. */
  function swap(s) { const o = new Float64Array(12); for (const [a, b] of [[0, 0], [4, 8], [8, 4]]) { o[a] = -s[b]; o[a + 1] = s[b + 1]; o[a + 2] = -s[b + 2]; o[a + 3] = s[b + 3]; } return o; }

  /** Después de cada cuadro del motor. Anota y avisa; nada de pensar acá. */
  function beat() {
    const m = match(); if (!m) return; if (m[F.practice.wait] > 0) { steps = 0; return; }
    steps++; since++; if (opt.crowd && since % 15 === 0) crowd(); const me = player(ME), w = me ? me[F.practice.input] : 0; if ((w & 16) && !(lastX & 16)) kicked = true; lastX = w;
    if (!look(now12)) return; ring.set(now12, head * 12); head = (head + 1) % KEEP; if (filled < KEEP) filled++;
    const ph = m[F.practice.phase]; if (ph !== wasPhase) { if (ph === 2 && wasPhase < 2) goal(now12[0] < 0); if (ph === 0 && wasPhase >= 2) { tell({ t: 'fresh' }); filled = 0; since = 0; } wasPhase = ph; }
    if (wanted && ph < 2) { const s = wanted; wanted = null; place(s); return; }
    if (after && !--after) { restart(true); return; }
    if (ph === 1) judge();
    if (!queued) { queued = true; Promise.resolve().then(flush); }
  }
  /** La gente de relleno de la prueba de la PC: corren para cualquier lado, como una sala llena. */
  function crowd() { for (let i = 0; i < opt.crowd; i++) if (Math.random() < 0.5) P.keys(10 + i, Math.floor(Math.random() * 16)); }
  function flush() {
    queued = false; const n = steps; steps = 0; const m = match(); if (!P || !n || !m || !look(now12)) return;
    const ph = m[F.practice.phase], me = player(ME), r2 = player(BOT2), b = player(BOT), ko = ph === 0 ? m[F.practice.kicker] : null, over = ph >= 2;
    const bits = (p) => (p ? p[F.practice.input] : 0), x = (p) => !!(p && p[F.practice.fresh]), s = now12.slice();
    if (WATCH.has(mode)) {
      W1.postMessage({ t: 'tick', n, s, w: bits(r2), x: x(r2), k: false, over, wait: ko === P.red });
      if (W2) W2.postMessage({ t: 'tick', n, s: swap(s), w: flip(bits(b)), x: x(b), k: false, over, wait: ko === P.blue });
    } else W1.postMessage({ t: 'tick', n, s, w: bits(me), x: x(me), k: kicked, over, wait: ko === P.red });
    kicked = false;
  }
  function goal(mine) { // `mine`: lo hizo el bot (azul), la pelota terminó a la izquierda
    if (W1) W1.postMessage({ t: 'goal', mine }); if (W2) W2.postMessage({ t: 'goal', mine: !mine });
    if (mine && !WATCH.has(mode) && mode !== 'rifles' && mode !== 'gol' && filled > 40) { // tres segundos antes de que entrara
      const back = Math.min(filled - 1, 180), at = ((head - 1 - back + KEEP * 2) % KEEP) * 12, q = (i) => Array.from(ring.subarray(at + i, at + i + 4)); lastGoal = { ball: q(0), red: q(4), blue: q(8), hold: true };
      if (Math.abs(lastGoal.ball[2]) + Math.abs(lastGoal.ball[3]) < 0.01) lastGoal.ball[2] = 0.02;
    }
    if (mode === 'jugar') { if (mine) rec.c++; else rec.g++; send('practice:score', { who: opt.nick, mine: !mine }); offer = mine ? 1 : 0; }
    else if (DRILL.has(mode)) { tally.n++; if (mode === 'pasar' ? !mine : !mine) tally.ok++; after = 42; }
    paint();
  }
  /** En los ejercicios, cuándo la jugada ya se decidió sin gol. */
  function judge() {
    const x = now12[0], y = now12[1]; let end = 0;
    if (offer && since > 240) { offer = 0; paint(); }
    if (mode === 'marcar') end = x > geo.w * 0.72 && since > 60 ? 1 : 0; // se la sacaste y la mandaste lejos
    else if (mode === 'pasar') end = x < -geo.w * 0.78 && since > 60 ? -1 : 0; // te la sacó
    else if (mode === 'mirar') { const d = Math.hypot(geo.w - Math.abs(x), geo.h - Math.abs(y)); away = d > 190 ? away + 1 : 0; end = away > 50 || since > 900 ? 2 : 0; }
    if (!end) return; if (end < 2) { tally.n++; if (end > 0) tally.ok++; } restart(false);
  }
  function repeat() { if (!lastGoal) return; offer = 0; if (phase() >= 2) wanted = lastGoal; else if (phase() >= 0) place(lastGoal); paint(); }

  /* ── El cartelito y el menú ── */
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function dress() {
    if (!doc.getElementById('hxp-css')) { const st = el('style'); st.id = 'hxp-css'; st.textContent = CSS; doc.head.append(st); }
    const root = el('div', 'hxp'), bar = el('div', 'hxp-bar'), info = el('button', 'hxp-info'), name = el('b'), sub = el('span'), score = el('em'), keys = el('div', 'hxp-keys'), panel = el('div', 'hxp-menu');
    info.type = 'button'; info.title = 'Cambiar modo o nivel (M)'; info.append(name, sub); bar.append(info, score, keys); panel.hidden = true; root.append(bar, panel);
    const key = (k, text, fn) => { const b = el('button'); b.type = 'button'; b.append(el('kbd', '', k), el('span', '', text)); b.addEventListener('click', fn); keys.append(b); return b; };
    const again = key('R', 'Reiniciar', () => restart(false)), rep = key('F', 'Repetir esa jugada', repeat), m = key('M', 'Modos', () => menu());
    info.addEventListener('click', () => menu());
    for (const n of [root]) n.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    for (const b of root.querySelectorAll('button')) b.tabIndex = -1;
    const modes = el('div', 'hxp-modes'), levels = el('div', 'hxp-levels');
    for (const [id, a, t] of MODES) { const b = el('button'); b.type = 'button'; b.dataset.id = id; b.append(el('b', '', a), el('span', '', t)); b.addEventListener('click', () => setMode(id)); modes.append(b); }
    for (const [id, a] of LEVELS) { const b = el('button', '', a); b.type = 'button'; b.dataset.id = id; b.addEventListener('click', () => setLevel(id)); levels.append(b); }
    const head = el('header'), close = el('button', 'hxp-x', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Cerrar'); close.addEventListener('click', () => menu(false)); head.append(el('h2', '', 'Práctica'), close);
    const foot = el('footer'); const leave = el('button', '', 'Salir de la práctica'); leave.type = 'button'; leave.addEventListener('click', () => P && P.end()); const note = el('span'); foot.append(note, leave);
    panel.append(head, modes, el('h3', '', 'Nivel del bot'), levels, foot); doc.body.append(root);
    hud = { root, name, sub, score, again, rep, m, panel, modes, levels, note, tip: null };
  }
  function menu(want) {
    if (!hud) return; const to = want == null ? !open : !!want; if (to === open) return; open = to; hud.panel.hidden = !open;
    const m = match(); if (m) { if (open && m[F.practice.wait] !== 120) { pausedByUs = true; quietly(() => P.pause(true)); } else if (!open && pausedByUs) { pausedByUs = false; quietly(() => P.pause(false)); } }
    paint();
  }
  let flashT = 0;
  function flash(t) { if (!hud) return; hud.note.textContent = t; clearTimeout(flashT); flashT = setTimeout(() => { if (hud) paint(); }, 2400); }
  const put = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  function paint() {
    if (!hud) return; put(hud.name, nameOf(MODES, mode)); put(hud.sub, nameOf(LEVELS, level) + (level === 'auto' && autoLv ? ` · ${nameOf(LEVELS, autoLv)}` : ''));
    put(hud.score, mode === 'jugar' ? `${rec.g} - ${rec.c}` : WATCH.has(mode) ? '' : `${tally.ok} de ${tally.n}`);
    hud.score.title = mode === 'jugar' ? 'Tus goles y los del bot, de siempre' : 'Las que ganaste';
    hud.rep.hidden = !(offer && lastGoal);
    if (!open) return; for (const b of hud.modes.children) { b.setAttribute('aria-pressed', String(b.dataset.id === mode)); b.disabled = b.dataset.id === 'gol' && !lastGoal; }
    for (const b of hud.levels.children) b.setAttribute('aria-pressed', String(b.dataset.id === level));
    put(hud.note, 'No cuenta para tus estadísticas');
  }
  function onKey(e) {
    if (!P || e.repeat || e.ctrlKey || e.altKey || e.metaKey || typing(e)) return;
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); menu(false); return; }
    const fn = { KeyR: () => restart(false), KeyF: () => offer && repeat(), KeyM: () => menu() }[e.code]; if (!fn || bound(e.code)) return; e.preventDefault(); e.stopPropagation(); fn();
  }

  function start(v, pack) {
    if (P) return 'Ya estás en la práctica'; F = v.__tvmF; if (!v.__tvmPractice || !F || !F.practice) return 'Hay que recargar el juego una vez para usar la práctica';
    view = v; doc = v.document; opt = pack; mode = pack.mode === 'gol' ? 'jugar' : pack.mode; level = pack.level; rec = { ...pack.rec }; fresh = true; ready = 0; steps = 0; wanted = null; after = 0; offer = 0; lastGoal = null; autoLv = ''; tally = { n: 0, ok: 0 }; open = false; pausedByUs = false;
    url = v.URL.createObjectURL(new v.Blob([pack.src], { type: 'text/javascript' }));
    P = v.__tvmPractice({ name: 'Práctica', nick: pack.nick, avatar: pack.avatar, map: pack.map, onEnd: stop });
    P.none = player(ME)[F.team]; // recién creada la sala, estás mirando
    quietly(() => P.join(BOT, 'Haxtral Bot', 'HX'));
    const R = P.room, step = R[F.practice.beat]; R[F.practice.beat] = function (n) { const r = step.call(this, n); try { beat(); } catch (e) { log('error', 'práctica: ' + (e && e.stack || e)); R[F.practice.beat] = step; } return r; };
    // El partido avanza a tiempo aunque la pantalla vaya a menos de 60 FPS: si no, el bot jugaría a los saltos.
    clock = view.setInterval(() => { if (P) P.turn(); }, 5);
    if (!pack.crowd) { dress(); paint(); doc.addEventListener('keydown', onKey, true); }
    W1 = helper(false); if (WATCH.has(mode)) W2 = helper(true); tell(modeMsg());
    return '';
  }
  function stop() {
    if (!P) return; view.clearInterval(clock); if (W1) { const w = W1; w.onmessage = (e) => { if (e.data.t === 'mem') send('practice:learn', { who: e.data.who, mem: e.data.mem }); }; w.postMessage({ t: 'save' }); setTimeout(() => w.terminate(), 600); } if (W2) W2.terminate();
    W1 = W2 = null; try { view.URL.revokeObjectURL(url); } catch (e) { /* ya no está */ } doc.removeEventListener('keydown', onKey, true); if (hud) hud.root.remove(); hud = null; P = null; clearTimeout(flashT); send('practice:end', {});
  }
  /**
   * Cuadros de verdad durante `ms`: promedio, cuadro típico, 1 % peor y el más largo. Se mide sobre
   * los cuadros que dibuja el juego y sin crear basura, para que medir no cambie lo medido.
   */
  function measure(ms) {
    return new Promise((done) => {
      const w = view, t = new Float64Array(20000), own = w.__tvmTick; let n = 0, last = 0, from = 0, over = false;
      const end = (m) => { if (over) return; over = true; if (w.__tvmTick === hook) w.__tvmTick = own; done(m); };
      // `__tvmTick` lo llama el juego en cada cuadro que dibuja: con tope de FPS, pedir cuadros aparte mediría otro reloj.
      const hook = function (room) {
        const now = w.performance.now(); if (!from) from = now; else if (n < t.length) t[n++] = now - last; last = now;
        if (own) own.call(w, room); if (now - from < ms) return;
        const a = t.subarray(0, n).sort(), at = (q) => (n ? a[Math.min(n - 1, Math.floor(q * n))] : 0), round = (x) => Math.round(x * 100) / 100;
        end(P ? { frames: n, fps: Math.round(n * 1000 / Math.max(1, last - from)), mid: round(at(0.5)), p99: round(at(0.99)), max: round(n ? a[n - 1] : 0) } : null);
      };
      w.__tvmTick = hook; w.setTimeout(() => end(null), ms + 4000); // ventana minimizada: no hay cuadros
    });
  }
  return { start, stop, measure, leave: () => P && P.end(), on: () => !!P, get state() { return { mode, level, phase: P ? phase() : -1, tally, rec, offer, P, lastGoal: !!lastGoal, ready }; }, setMode, setLevel, restart, repeat, menu };
}

const CSS = `
.hxp { position: absolute; left: 12px; top: 12px; z-index: 6; font: 600 13px/1.25 Unbounded, 'Space Grotesk', system-ui, sans-serif; color: #f2ecff; user-select: none; }
.hxp button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; text-align: left; }
.hxp [hidden] { display: none !important; }
.hxp-bar { display: flex; align-items: center; height: 40px; background: #120b1f; border-radius: 9px; }
.hxp-info { display: flex; flex-direction: column; padding: 0 14px; }
.hxp-info b { font: 400 14px/1.1 'Dela Gothic One', Unbounded, sans-serif; }
.hxp-info span { font-size: 10px; font-weight: 500; color: #b9a5dc; }
.hxp-bar em { font: 400 19px/1 'Dela Gothic One', Unbounded, sans-serif; font-variant-numeric: tabular-nums; color: #cdb0ff; padding: 0 14px 0 2px; }
.hxp-bar em:empty { display: none; }
.hxp-keys { display: flex; gap: 2px; padding-right: 6px; }
.hxp-keys button { display: flex; align-items: center; gap: 7px; height: 30px; padding: 0 9px; border-radius: 7px; font-size: 10.5px; font-weight: 500; color: #cbbde4; }
.hxp-keys button:hover, .hxp-info:hover b { color: #fff; }
.hxp-keys button:hover { background: #24173a; }
.hxp-keys button:nth-child(2) { background: #7b3df0; color: #fff; }
.hxp kbd { font: 700 10.5px/1 Unbounded, sans-serif; min-width: 19px; padding: 4px 0; text-align: center; border-radius: 5px; background: #2c1d47; color: #fff; }
.hxp-keys button:nth-child(2) kbd { background: #4a1da3; }
.hxp-menu { margin-top: 8px; width: 468px; padding: 16px; background: #120b1f; border-radius: 12px; animation: hxp-in .16s ease-out; transform-origin: 0 0; }
@keyframes hxp-in { from { opacity: 0; transform: translateY(-8px) scale(.98); } }
.hxp-menu header { display: flex; justify-content: space-between; align-items: center; }
.hxp-menu h2 { margin: 0; font: 400 21px/1 'Dela Gothic One', Unbounded, sans-serif; color: #f2ecff; }
.hxp-menu h3 { margin: 16px 0 8px; font: 600 12px/1 Unbounded, sans-serif; color: #b9a5dc; }
.hxp-x { width: 30px; height: 30px; font-size: 20px !important; text-align: center !important; border-radius: 7px; color: #b9a5dc !important; }
.hxp-x:hover { background: #24173a; color: #fff !important; }
.hxp-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 14px; }
.hxp-modes button { padding: 10px 12px; border-radius: 8px; background: #1c1230; }
.hxp-modes b { display: block; font-size: 12.5px; }
.hxp-modes span { font-size: 10px; font-weight: 400; color: #a995cc; }
.hxp-modes button:hover:not(:disabled), .hxp-levels button:hover { background: #2a1b45; }
.hxp-modes button:disabled { opacity: .45; cursor: default; }
.hxp-levels { display: flex; gap: 4px; }
.hxp-levels button { flex: 1 1 auto; height: 32px; padding: 0 6px; text-align: center; font-size: 10.5px; border-radius: 7px; background: #1c1230; white-space: nowrap; }
.hxp-menu button[aria-pressed="true"] { background: #7b3df0 !important; color: #fff; }
.hxp-menu button[aria-pressed="true"] span { color: #e6dbff; }
.hxp-menu footer { display: flex; justify-content: space-between; align-items: center; margin-top: 16px; font-size: 10.5px; font-weight: 400; color: #a995cc; }
.hxp-menu footer button { height: 32px; padding: 0 12px; border-radius: 7px; background: #3a1222; color: #ffb3c4; font-weight: 600; }
.hxp-menu footer button:hover { background: #561a31; color: #fff; }
.hxp button:focus-visible { outline: 2px solid #cdb0ff; outline-offset: 2px; }
@media (max-width: 760px) { .hxp-keys span { display: none; } .hxp-menu { width: calc(100vw - 24px); box-sizing: border-box; } }
`;

module.exports = { create, LEVELS, MODES };
