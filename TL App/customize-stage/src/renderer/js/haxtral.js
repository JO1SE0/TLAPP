'use strict';

/*
 * La interfaz de Haxtral: lo que no se puede hacer sólo con CSS.
 *
 * Vive aparte de app.js, que la llama por `window.HX` en pocos lugares (la fila de
 * la lista, elegir sala, entrar, salir). Las ventanas, los avisos y
 * las páginas son iguales en las dos interfaces; con la clásica cambian el menú, la
 * barra de arriba, la lista de salas y la música (eso es lo que mira `on`).
 *
 * Reglas de la casa: jugando no corre nada de acá (ni temporizadores ni animaciones),
 * y lo que se mueve es transform, opacity o clip-path.
 */
(() => {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const on = () => document.documentElement.dataset.layout === 'haxtral';
  const still = () => document.documentElement.dataset.animations === 'off';
  const en = () => typeof isEn === 'function' && isEn();
  const say = (es, e) => (en() ? e : es);
  const ICO = {
    salas: 'M4 6.5h16M4 12h16M4 17.5h10', filtro: 'M4 7h16M7 12h10M10 17h4', mas: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18',
    ant: 'M18 6v12l-9-6zM6 6v12', sig: 'M6 6v12l9-6zM18 6v12', link: 'M10 14a4 4 0 0 0 5.5 0l3-3a4 4 0 0 0-5.5-5.5L12 6.5M14 10a4 4 0 0 0-5.5 0l-3 3a4 4 0 0 0 5.5 5.5L12 17.5',
    vol: 'M4 9.5v5h3.5L12 18V6L7.500 9.500ZM15.5 9.500a3.500 3.500 0 0 1 0 5M18 7a7 7 0 0 1 0 10', cora: 'M12 19.500s-7-4.300-7-9.500a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.200-7 9.500-7 9.500Z', casa: 'M4 11l8-7 8 7v9H4Z', reset: 'M20 12a8 8 0 1 1-2.5-5.800M20 4v5h-5'
  };
  const svg = (d, size = 16, w = 1.9) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', w); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p);
    return s;
  };
  const btn = (cls, label, icon, size) => { const b = el('button', cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); if (icon) b.append(svg(icon, size)); return b; };

  /* ── Las olas del fondo (entrada y salida) ─────────────────────────────── */
  const WAVE = [['M-200 900V560C100 380 330 660 640 500S1160 220 1600 400V900Z', '#8A4BF5', '#4A20A6'], ['M-200 900V660C140 520 420 760 760 600S1240 420 1600 560V900Z', '#B78BFF', '#6B34DB'], ['M-200 900V770C200 640 460 850 840 720S1300 620 1600 700V900Z', '#E6D8FF', '#9B5CFF']];
  const WAVES = `<div class="hxwaves" aria-hidden="true">${WAVE.map(([d, a, b], i) => `<svg class="hxwave hxwave--${i}" viewBox="0 0 1360 850" preserveAspectRatio="none"><defs><linearGradient id="hxw${i}" x1="0" y1="0" x2="1" y2=".3"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path d="${d}" fill="url(#hxw${i})"/></svg>`).join('')}</div>`;
  let nWave = 0;
  // Cada copia con sus propios nombres: un degradado que vive en una pantalla escondida no pinta en otra.
  const putWaves = (host) => { if (host && !host.querySelector('.hxwaves')) { nWave++; host.insertAdjacentHTML('afterbegin', WAVES.replace(/hxw(\d)/g, `hxw${nWave}_$1`)); } };

  /** La pantalla del nombre: se arma una vez sobre la que ya existe. */
  function buildStart() {
    const screen = document.getElementById('startScreen');
    const form = document.getElementById('startForm');
    if (!screen || !form || form.dataset.hx) return;
    form.dataset.hx = '1';
    putWaves(screen);
    const ok = el('span', 'hxok'); ok.setAttribute('aria-hidden', 'true');
    ok.append(svg('M5 12.5l4.5 4.5L19 7.500', 18, 2.8), document.createTextNode(say('Clave correcta', 'Key accepted')));
    form.append(ok);
    document.getElementById('startNick').setAttribute('placeholder', say('Escribí tu nombre', 'Type your name'));
    document.getElementById('startNick').setAttribute('aria-label', say('Tu nombre', 'Your name'));
  }

  function startShown() {
    buildStart();
    const screen = document.getElementById('startScreen');
    let key = false;
    try { key = !!sessionStorage.getItem('hx-key'); sessionStorage.removeItem('hx-key'); } catch (e) { /* sin guardado */ }
    screen.classList.remove('is-leaving');
    screen.classList.toggle('is-keyok', key && !still());
    if (key) setTimeout(() => { screen.classList.remove('is-keyok'); }, 1600);
  }

  /** Al tocar Entrar: las olas suben, tapan, dicen «Dale, nombre» y se van. Devuelve si se hizo cargo. */
  function startLeave(nick) {
    const screen = document.getElementById('startScreen');
    if (still() || !screen || screen.hidden || document.querySelector('.hxgo')) return false;
    const o = el('p', 'hxgo', say(`Dale, ${nick}`, `Let's go, ${nick}`)); o.setAttribute('aria-hidden', 'true');
    const rd = document.documentElement.dataset;
    screen.classList.add('is-leaving'); rd.leaving = '1';
    setTimeout(() => { screen.hidden = true; screen.classList.remove('is-leaving'); document.body.append(o); window.HXScene.wave(.5, .46); }, 230);
    setTimeout(() => { delete rd.leaving; }, 980);
    setTimeout(() => o.remove(), 1250);
    return true;
  }

  /** La clave se aceptó: se deja anotado para que, al recargar, siga en la misma pantalla. */
  function keyAccepted() { try { sessionStorage.setItem('hx-key', '1'); } catch (e) { /* sin guardado */ } }

  /* ── La lista de salas ─────────────────────────────────────────────────── */
  function row(node, room) {
    if (!on()) return;
    const bar = el('i', 'rrow__bar'); bar.append(el('i'));
    node.querySelector('.rrow__players').before(bar);
    const left = Math.max(0, (room.maxPlayers || 0) - (room.players || 0));
    const free = el('span', 'rrow__free');
    free.append(el('span', 'rrow__left', left ? '' : say('Llena', 'Full')));
    if (!left) free.append(...roomButtons(room));
    node.append(free);
    const club = node.querySelector('.rrow__club');
    if (club) { const n = club.textContent.trim(); club.replaceChildren(document.createTextNode(say(`${n} de Haxtral`, `${n} on Haxtral`))); }
    if (node.classList.contains('is-selected')) actions(node, room);
  }
  /** Los botones de una sala, iguales en todas las vistas: otra pestaña, auto-entrar y entrar. */
  function roomButtons(room, cls = 'rrow__btn') {
    const full = !!room && room.players >= room.maxPlayers, wait = !!room && autoJoinOn(room.token);
    const mk = (mod, text, go, tip) => { const b = el('button', `${cls} ${cls}--${mod}`, text); b.type = 'button'; b.dataset.go = go; if (tip) b.title = tip; return b; };
    const auto = mk(full ? 'go' : 'auto', wait ? say('Esperando…', 'Waiting…') : say('Auto-entrar', 'Auto-join'), 'wait', wait ? say('Tocá para dejar de esperar', 'Click to stop waiting') : say('Espera un lugar y entra solo', 'Waits for a spot and joins by itself'));
    auto.classList.toggle('is-on', wait); auto.setAttribute('aria-pressed', String(wait));
    return full ? [auto] : [mk('tab', say('Otra pestaña', 'New tab'), 'tab'), auto, mk('go', say('Entrar', 'Join'), 'join')];
  }
  function actions(node, room) {
    const free = node.querySelector('.rrow__free');
    if (!free || free.querySelector('.rrow__btn')) return;
    free.append(...roomButtons(room));
  }
  function select(token) {
    if (!on()) return;
    for (const r of document.querySelectorAll('.rrow')) {
      const me = r.dataset.token === token;
      if (me) actions(r, (state.rooms.list || []).find((x) => x.token === token));
      else if (!r.classList.contains('is-full')) for (const b of r.querySelectorAll('.rrow__btn')) b.remove();
    }
  }

  /** Cartelito de «esperando lugar», abajo de la lista en cualquier vista. */
  let W = null;
  function waiting() {
    for (const b of document.querySelectorAll('#roomList [data-go="wait"]')) {
      const at = b.closest('[data-token]'), wait = !!at && autoJoinOn(at.dataset.token);
      if (b.classList.contains('is-on') !== wait) { b.classList.toggle('is-on', wait); b.setAttribute('aria-pressed', String(wait)); b.textContent = wait ? say('Esperando…', 'Waiting…') : say('Auto-entrar', 'Auto-join'); }
    }
    const token = state.autoJoin;
    if (!token) { if (W) { W.remove(); W = null; } return; }
    const room = (state.rooms.list || []).find((r) => r.token === token);
    if (!W) {
      W = el('div', 'hxwait'); W.setAttribute('role', 'status');
      const x = el('button', 'hxwait__x', say('Cancelar', 'Cancel')); x.type = 'button'; x.addEventListener('click', () => { if (state.autoJoin) toggleAutoJoin(); });
      W.append(el('i', 'hxwait__o'), el('span', 'hxwait__t', say('Esperando lugar en', 'Waiting for a spot in')), el('b', 'hxwait__n'), el('span', 'hxwait__c'), x);
      document.querySelector('#browser .rpanel').append(W);
    }
    W.querySelector('.hxwait__n').textContent = room ? room.name : say('la sala', 'the room');
    W.querySelector('.hxwait__c').textContent = room ? `${room.players}/${room.maxPlayers}` : '';
  }

  /* ── Entrar: se llena el renglón (o la barra del link) ─────────────────── */
  const J = { box: null, hold: false, ready: false, timer: 0, from: null };
  const STEPS = () => [say('Conectando con HaxBall', 'Connecting to HaxBall'), say('Conectando con el host', 'Connecting to the host'), say('Entrando a la cancha', 'Getting on the pitch')];
  function setStep(i) {
    if (!J.box || J.box.dataset.step === String(i)) return;
    J.box.dataset.step = String(i);
    J.box.querySelector('.hxjoin__step').replaceChildren(el('span', '', STEPS()[i]));
  }
  /*
   * El dibujo de la espera: los tuyos se la pasan. Conectando con HaxBall, atrás; con el
   * host, ya en ataque; y cuando entrás, al arco. Cada pase sale de donde está la pelota,
   * así que nunca salta. Se corta solo cuando el cartel se va.
   */
  const MEN = [[78, 62], [78, 150], [178, 106], [282, 52], [282, 160]], WAY = [[0, 1, 2], [2, 3, 4]];
  function scene() {
    if (on()) { // con la interfaz nueva: el logo flotando y «Conectando»
      const top = document.createDocumentFragment(), l = window.HXAura.logo(176), w = el('div', 'hxjl'), h = el('h2', 'hxjoin__title', say('Conectando', 'Connecting'));
      w.append(l); w.shoot = () => { w.classList.add('is-in'); window.HXScene.wave(.5, .4); }; top.append(w, h);
      return top;
    }
    const box = el('div', 'hxjs'); box.setAttribute('aria-hidden', 'true');
    box.innerHTML = '<svg viewBox="0 0 460 210"><path pathLength="1" d="M20 18H424V192H20Z"/><path pathLength="1" d="M222 18V192"/><path pathLength="1" d="M192 105a30 30 0 1 0 60 0a30 30 0 1 0 -60 0"/><path pathLength="1" d="M424 70H446V140H424"/><path pathLength="1" d="M424 48H360V162H424"/></svg>';
    const put = (n, [x, y]) => { n.style.transform = `translate(${x}px, ${y}px)`; return n; };
    const men = MEN.map((q) => { const m = put(el('i'), q); box.append(m); return m; });
    const gk = put(el('i', 'b'), [408, 105]); box.append(gk, put(el('i', 'b'), [330, 106]));
    const ball = put(el('i', 'p'), [MEN[0][0] + 22, MEN[0][1]]); box.append(ball);
    let at = 0, pos = [MEN[0][0] + 22, MEN[0][1]], over = false;
    const kick = (i) => { men[i].classList.add('is-kick'); setTimeout(() => men[i].classList.remove('is-kick'), 130); };
    const move = (to, ms) => { const a = ball.animate([{ transform: `translate(${pos[0]}px, ${pos[1]}px)` }, { transform: `translate(${to[0]}px, ${to[1]}px)` }], { duration: ms, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' }); pos = to; return a; };
    const next = () => {
      if (over || !box.isConnected) return;
      const way = WAY[J.box && J.box.dataset.step === '1' ? 1 : 0], k = way.indexOf(at), to = way[(k + 1) % way.length], [x, y] = MEN[to];
      kick(at);
      // La recibe en el borde de la ficha, del lado de donde viene.
      const dx = x - pos[0], dy = y - pos[1], d = Math.hypot(dx, dy) || 1, end = [Math.round(x - dx / d * 25), Math.round(y - dy / d * 25)];
      at = to;
      move(end, 200 + d * 1.6).onfinish = () => setTimeout(next, 130);
    };
    if (!still()) setTimeout(next, 420);
    box.shoot = () => { over = true; if (still()) return; kick(at); move([440, 88], 200); gk.animate([{ transform: 'translate(408px, 105px)' }, { transform: 'translate(406px, 128px)' }], { duration: 200, easing: 'ease-out', fill: 'forwards' }); };
    return box;
  }
  /** Desde dónde sale el cartel: el renglón de la sala, la barra del link o «Última sala». */
  function joinStart(room, name) {
    // «Otra pestaña» ya lo mostró mientras la pestaña se abría.
    if (J.hold && J.token && room && J.token === room.token) return true;
    joinEnd();
    J.last = { room, name };
    const box = el('div', 'hxjoin');
    box.setAttribute('role', 'status');
    const cancel = el('button', 'hxjoin__x', say('Cancelar', 'Cancel')); cancel.type = 'button';
    cancel.addEventListener('click', () => cancelConnecting());
    const line = el('div', 'hxjoin__in');
    if (room && typeof flagElement === 'function') { const fl = el('span', 'hxjoin__fl'); fl.append(flagElement(room.country)); line.append(fl); }
    const pasos = el('span', 'hxjoin__pasos'); pasos.append(el('u'), el('u'), el('u'));
    line.append(el('b', 'hxjoin__name', name || say('Sala por link', 'Room by link')), el('span', 'hxjoin__step'), cancel, pasos);
    box.append(scene(), line);
    box.classList.add('hxjoin--mid');
    const src = room && [...document.querySelectorAll('#roomList [data-token]')].find((r) => r.dataset.token === room.token);
    const veil = el('div', 'hxveil');
    document.body.append(veil, box);
    // Sale del renglón (o de la barra del link) y crece hasta el medio.
    const from = src && src.offsetHeight ? src : J.from && J.from.isConnected ? J.from : null;
    if (from && !still() && !on()) {
      const o = from.getBoundingClientRect(), b = box.getBoundingClientRect();
      box.animate([{ opacity: 0, transform: `translate(${Math.round(o.left + o.width / 2 - b.left - b.width / 2)}px, calc(-50% + ${Math.round(o.top + o.height / 2 - b.top - b.height / 2)}px)) scale(.4)` }, { opacity: 1, offset: .35 }, { opacity: 1, transform: 'translateY(-50%)' }], { duration: 380, easing: 'cubic-bezier(.3,0,.1,1)' });
    }
    J.from = null;
    J.box = box; J.veil = veil; J.hold = true; J.ready = false; J.token = room ? room.token : '';
    document.documentElement.dataset.joining = '1';
    setStep(0);
    return true;
  }
  /** Sigue el cartel donde quedó (después del captcha o de reintentar). */
  function joinAgain() { const l = J.last || {}; joinStart(l.room || null, l.name || state.joinedRoomName || state.gameRoomName || say('Tu sala', 'Your room')); }
  function joinEnd() {
    clearTimeout(J.timer); clearTimeout(J.wait);
    if (J.box) J.box.remove();
    if (J.veil) J.veil.remove();
    J.box = J.veil = null; J.hold = false; J.ready = false;
    delete document.documentElement.dataset.joining;
  }
  /** El juego contó en qué pantalla está. Con sala o partido se abre la cortina; con un cartel, se muestra ya. */
  function joinView(kind) {
    if (!J.hold) return;
    clearTimeout(J.wait);
    if (kind === 'connecting') { setStep(1); return; }
    if (kind === 'loading') return;
    // Un cartel del juego (el captcha) se muestra; el que pasa de largo mientras carga, no.
    if (kind === 'dialog') { J.wait = setTimeout(() => { if (J.hold && state.gameView === 'dialog') reveal(false); }, 700); return; }
    if (kind === 'roomlist' || kind === 'nickname' || !kind) return;
    const inside = kind === 'room' || kind === 'game' || kind === 'replay';
    if (inside) { setStep(2); const sc = J.box && J.box.querySelector('.hxjs, .hxjl'); if (sc) sc.shoot(); }
    reveal(inside);
  }
  function reveal(withCurtain) {
    if (!J.hold) return;
    J.hold = false;
    const show = () => { joinEnd(); if (state.stage === 'game') paintStage('game'); focusGame(); };
    const rd = document.documentElement.dataset;
    if (!withCurtain || still() || rd.roomCurtain === 'off') { show(); return; }
    curtain();
    J.timer = setTimeout(show, 210);
  }
  /** «Entrando»: las dos mitades de la cancha se cierran, sacan del medio y se abren. Menos de un segundo y no frena nada. */
  function curtain() {
    const info = state.curtainInfo || {};
    state.curtainInfo = null;
    if (document.querySelector('.hxcurtain')) return;
    const c = el('div', 'hxcurtain'); c.setAttribute('aria-hidden', 'true');
    c.append(el('i', 'hxcurtain__h hxcurtain__h--l'), el('i', 'hxcurtain__h hxcurtain__h--r'), el('i', 'hxcurtain__ball'),
      el('b', 'hxcurtain__n', String(info.name || state.gameRoomName || state.joinedRoomName || 'Haxtral').slice(0, 60)));
    document.body.append(c);
    setTimeout(() => c.remove(), 950);
  }

  /** «No hay lugar»: el cartel que cae. */
  function fullRoom(room) {
    if (!room || room.players < room.maxPlayers) return false;
    const w = win({ art: `<g class="hxsign"><path d="M150 -30V34M250 -30V34" stroke="#FAF7FF" stroke-width="4"/><rect x="122" y="32" width="156" height="50" rx="10" fill="#FAF7FF"/><circle cx="150" cy="41" r="3.5" fill="#6B34DB"/><circle cx="250" cy="41" r="3.5" fill="#6B34DB"/><text x="200" y="69" text-anchor="middle" font-weight="900" font-size="28" letter-spacing="1" fill="#5A28C4">${say('LLENA', 'FULL')}</text></g>`,
      title: say('No hay lugar', 'No room left'), label: say('Sala llena', 'Room is full') });
    const p = el('p', 'hxwin__p'); p.append(el('b', '', room.name), document.createTextNode(say(` tiene ${room.players} de ${room.maxPlayers}. Si esperás, entrás solo apenas haya un lugar.`, ` has ${room.players} of ${room.maxPlayers}. Wait and you will join as soon as a spot opens.`)));
    w.body.append(p, w.foot([say('Ver otras salas', 'Other rooms'), w.close], [say('Auto-entrar', 'Auto-join'), () => { w.close(); if (!autoJoinOn(room.token)) autoJoinRoom(room.token); }]));
    return true;
  }

  /** Ventanita con dibujo arriba. La usan «sala llena» y las que se agreguen. */
  function win({ art, title, label, red }) {
    const old = document.querySelector('.hxwin'); if (old) old.remove();
    const back = el('div', 'hxwin' + (red ? ' is-red' : ''));
    const card = el('section', 'hxwin__card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', label || title); card.tabIndex = -1;
    card.innerHTML = `<svg class="hxwin__art" viewBox="0 0 400 112" aria-hidden="true">${art}</svg>`;
    const x = btn('hxwin__x', say('Cerrar', 'Close'), ICO.x, 14);
    const body = el('div', 'hxwin__body'); body.append(el('h1', '', title));
    card.append(x, body); back.append(card); document.body.append(back);
    const prev = document.activeElement;
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); if (prev && prev.focus) prev.focus(); };
    document.addEventListener('keydown', key, true);
    x.addEventListener('click', close);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    const foot = (a, b) => {
      const f = el('div', 'hxwin__foot');
      for (const [i, d] of [a, b].entries()) { if (!d) continue; const q = el('button', `hxb${i ? ' hxb--main' : ''}`, d[0]); q.type = 'button'; q.addEventListener('click', d[1]); f.append(q); }
      return f;
    };
    setTimeout(() => { const m = card.querySelector('.hxb--main'); (m || card).focus(); }, 30);
    return { back, card, body, close, foot };
  }

  /* ── Barra de música de Salas ──────────────────────────────────────────── */
  const M = { bar: null, tick: 0, cover: '' };
  const mmss = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  function buildMusic() {
    if (M.bar) return;
    const bar = el('section', 'hxmus'); bar.setAttribute('aria-label', say('Música', 'Music'));
    const a = el('div', 'hxmus__a');
    const open = btn('hxmus__now', say('Abrir Música', 'Open Music'));
    const tx = el('span', 'hxmus__tx'); tx.append(el('b'), el('small'));
    const eq = el('span', 'hxmus__eq'); eq.append(el('i'), el('i'), el('i'));
    open.append(el('span', 'hxmus__cover'), tx, eq);
    const like = btn('hxmus__like', say('Me gusta', 'Like'), ICO.cora, 16);
    a.append(open, like);
    const c = el('div', 'hxmus__c');
    const bs = el('div', 'hxmus__bs');
    const prev = btn('hxmus__b', say('Anterior', 'Previous'), ICO.ant, 17), play = btn('hxmus__p', say('Pausar', 'Pause')), next = btn('hxmus__b', say('Siguiente', 'Next'), ICO.sig, 17);
    play.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path class="p" d="M7 5h3.600v14H7zM13.400 5H17v14h-3.600z"/><path class="r" d="M8 5l11 7-11 7z"/></svg>';
    bs.append(prev, play, next);
    const sk = el('div', 'hxmus__sk');
    const line = el('button', 'hxmus__line'); line.type = 'button'; line.setAttribute('aria-label', say('Avance del tema', 'Song position')); line.append(el('i'));
    sk.append(el('span', '', '0:00'), line, el('span', '', '0:00'));
    c.append(bs, sk);
    const v = el('div', 'hxmus__v');
    const mute = btn('hxmus__b', say('Silenciar', 'Mute'), ICO.vol, 17);
    const range = el('input'); range.type = 'range'; range.min = 0; range.max = 1; range.step = 0.01; range.setAttribute('aria-label', say('Volumen de la música', 'Music volume'));
    v.append(mute, range);
    bar.append(a, c, v);
    document.querySelector('.body').append(bar);
    const T = () => window.TLMusic;
    prev.addEventListener('click', () => T() && T().prev()); next.addEventListener('click', () => T() && T().next());
    play.addEventListener('click', () => {
      if (state.config.appearance.music === false) return void patchConfig({ appearance: { music: true } });
      if (T()) T().toggle();
    });
    open.addEventListener('click', () => setView('musica'));
    like.addEventListener('click', () => document.getElementById('npLike').click());
    line.addEventListener('click', (e) => { const r = line.getBoundingClientRect(); if (T() && r.width) { T().seek((e.clientX - r.left) / r.width); tick(); } });
    mute.addEventListener('click', () => patchConfig({ appearance: { music: state.config.appearance.music === false } }));
    range.addEventListener('input', () => { const n = document.getElementById('audVol'); n.value = range.value; n.dispatchEvent(new Event('input')); fill(range); });
    range.addEventListener('change', () => document.getElementById('audVol').dispatchEvent(new Event('change')));
    Object.assign(M, { bar, title: tx.children[0], artist: tx.children[1], cov: open.children[0], like, line: line.firstChild, t0: sk.children[0], t1: sk.children[2], play, mute, range });
  }
  const fill = (r) => r.style.setProperty('--v', `${Math.round(r.value * 100)}%`);
  async function paintMusic() {
    if (!M.bar) return;
    if (!state.config) { setTimeout(paintMusic, 300); return; }
    const T = window.TLMusic, ap = state.config.appearance, now = T && T.now;
    const playing = !!(T && T.playing) && ap.music !== false;
    M.bar.classList.toggle('is-playing', playing);
    M.bar.classList.toggle('is-muted', ap.music === false);
    M.title.textContent = (now && now.title) || say('Nada suena', 'Nothing playing');
    M.artist.textContent = (now && now.artist) || say('Tocá para elegir un tema', 'Pick a song');
    M.play.title = playing ? say('Pausar', 'Pause') : say('Reproducir', 'Play'); M.play.setAttribute('aria-label', M.play.title);
    M.like.classList.toggle('is-on', !!(now && now.name && (ap.musicLikes || []).includes(now.name)));
    const v = document.getElementById('audVol');
    if (document.activeElement !== M.range) { M.range.value = v.value; M.range.disabled = v.disabled; fill(M.range); }
    const key = now ? `${now.name || now.title}|${(T.spotify && T.spotify.cover) || ''}` : '';
    if (key !== M.cover) {
      M.cover = key;
      let url = T && T.spotify ? T.spotify.cover : null;
      if (!url && now && now.name) { try { url = await tvm.tracks.cover(now.name, !!now.user); } catch (e) { url = null; } }
      if (M.cover === key) M.cov.style.backgroundImage = url ? `url("${url}")` : '';
    }
    schedule();
  }
  function tick() {
    const T = window.TLMusic; if (!T || !M.bar) return;
    const t = T.time();
    M.line.style.transform = `scaleX(${(t.dur ? Math.min(1, t.cur / t.dur) : 0).toFixed(3)})`;
    M.t0.textContent = mmss(t.cur); M.t1.textContent = mmss(t.dur);
  }
  /** El reloj de la barra corre sólo si la barra se ve y suena algo. */
  function schedule() {
    clearInterval(M.tick); M.tick = 0;
    if (!on() || state.stage === 'game' || state.view !== 'play' || document.hidden) return;
    tick();
    if (window.TLMusic && window.TLMusic.playing) M.tick = setInterval(tick, 1000);
  }

  /* ── Cabecera de Salas: el título, crear sala y el botón de filtros ────── */
  function buildHead() {
    const modes = document.getElementById('roomModes');
    if (!modes || modes.dataset.hx) return;
    modes.dataset.hx = '1';
    const h = el('h1', 'hxtitle', say('Salas', 'Rooms'));
    modes.prepend(h);
    const bar = document.querySelector('.rtoolbar');
    const f = btn('hxfilter', say('Filtros', 'Filters'), ICO.filtro, 18);
    f.setAttribute('aria-expanded', 'false');
    const c = btn('hxnew', say('Crear sala', 'Create room'), ICO.mas, 17); c.append(el('span', '', say('Crear sala', 'Create room')));
    c.addEventListener('click', () => document.getElementById('actCreate').click());
    const pop = el('div', 'hxpop'); pop.hidden = true;
    // Los mismos controles de siempre, guardados en un panel chico: menos cosas a la vista y ninguna perdida.
    // Con otra interfaz vuelven a su lugar (ver `layout`).
    H.head = [[el('b', '', say('Mostrar', 'Show'))], ['#hideLocked'], ['#hideFull'], [el('b', '', say('Ordenar por', 'Sort by'))], ['#roomSort'], ['#roomsSummary']]
      .map(([q]) => (typeof q === 'string' ? document.querySelector(q) : q));
    H.pop = pop;
    H.home = H.head.map((n) => (n.parentNode ? [n.parentNode, n.nextElementSibling] : null));
    const shut = () => { pop.hidden = true; f.setAttribute('aria-expanded', 'false'); f.classList.remove('is-on'); };
    f.addEventListener('click', () => { const o = pop.hidden; pop.hidden = !o; f.setAttribute('aria-expanded', String(o)); f.classList.toggle('is-on', o); });
    document.addEventListener('mousedown', (e) => { if (!pop.hidden && !e.target.closest('.hxpop,.hxfilter,.gselect,[class*="glasssel"]')) shut(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { shut(); e.stopPropagation(); } }, true);
    bar.append(f, c, pop);
    window.HXSalas.menu(bar, f);
  }

  /* ── Páginas: el título al lado de las partes ──────────────────────────── */
  function panelTitle() {
    const nav = document.getElementById('panelNav');
    let h = nav.querySelector('.hxptitle');
    if (!h) { h = el('h1', 'hxptitle'); nav.prepend(h); }
    h.textContent = t(NAV_PAGE_LABEL[state.view] || 'nav.config');
    document.querySelector('#panel .panel__card').setAttribute('aria-label', h.textContent);
  }

  /* ── Personalización y Configuración ──────────────────────────────────────
   * Izquierda: los apartados, con su dibujo; el abierto muestra sus partes colgadas de
   * un hilo. Medio: el nombre del apartado bien grande y sus partes en tarjetas.
   * Derecha: cómo queda. «Favoritos» y «Lo que cambié» son una lista de títulos: se
   * toca uno y la app te lleva hasta esa opción. */
  const S = { mode: {}, sec: {} };
  const STAR = 'M12 4.2l2.400 5 5.400.700-4 3.800 1 5.400-4.800-2.700-4.800 2.700 1-5.400-4-3.800 5.400-.700z', PEN = 'M4.500 19.500l1-4L16 5a2.100 2.100 0 0 1 3 3L8.500 18.500z';
  const secsOf = (page, tab) => [...page.querySelectorAll(`.page__inner > .sec[data-tab="${tab}"]`)].filter((x) => !x.hidden);
  const isFav = (r) => !!r.querySelector('.favstar.is-on');
  const mode = (page) => S.mode[page || state.view] || 'sec';
  /** Las opciones que se ven en las dos páginas (una fila adentro de otra no cuenta). */
  const allRows = () => NAV_PAGES.flatMap((n) => { const p = navPage(n); return p ? [...p.querySelectorAll('.page__inner > .sec:not([hidden]) .row')].filter((r) => !r.hidden && !r.parentElement.closest('.row')) : []; }).concat(DOWN.rows.map((x) => x.r));
  const picked = (m) => allRows().filter(m === 'fav' ? isFav : rowChanged);
  const nameOf = (r) => { const l = r.querySelector('.row__label'); if (!l) return ''; const c = l.cloneNode(true); for (const x of c.querySelectorAll('.hint, .favstar')) x.remove(); return c.textContent.replace(/\s+/g, ' ').trim(); };
  /** Cómo está puesta esa opción ahora, en una palabra (o un color). */
  function valueOf(r) {
    const ck = r.querySelector('input[type="checkbox"], [role="switch"]');
    if (ck) return (ck.type === 'checkbox' ? ck.checked : ck.getAttribute('aria-checked') === 'true') ? say('Prendido', 'On') : say('Apagado', 'Off');
    const v = r.querySelector('.row__val'); if (v && v.textContent.trim()) return v.textContent.trim();
    const se = r.querySelector('select'); if (se && se.selectedOptions[0]) return se.selectedOptions[0].textContent.trim();
    const co = r.querySelector('input[type="color"]'); if (co) return { color: co.value };
    const on1 = r.querySelector('.row__ctl .is-active, .row__ctl .is-on'); if (on1) { const x = (on1.querySelector('b, span') || on1).textContent.trim(); if (x && x.length < 26) return x; }
    const tx = r.querySelector('input[type="text"]'); return tx ? tx.value.trim() : '';
  }

  function side(name) {
    const page = navPage(name), list = document.getElementById('panelNavList');
    const tab = currentTab(name), secs = secsOf(page, tab);
    if (!secs.some((x) => x.dataset.sec === S.sec[name])) S.sec[name] = secs[0] && secs[0].dataset.sec;
    const top = el('div', 'hxq');
    for (const [m, es, e, ic] of [['fav', 'Favoritos', 'Favorites', STAR], ['chg', 'Lo que cambié', 'What I changed', PEN]]) {
      const b = el('button', 'hxq__b'); b.type = 'button'; b.dataset.mode = m;
      const h = el('span', 'hxq__h'); h.append(svg(ic, 18, 1.8), el('i', '', '0'));
      b.append(h, el('span', 'hxq__t', say(es, e)));
      b.addEventListener('click', () => show(name, m));
      top.append(b);
    }
    const nav = el('div', 'hxnav');
    for (const x of PANEL_TABS[name]) {
      const mine = secsOf(page, x.id);
      if (!mine.length) continue;
      const g = el('div', 'hxg'), b = el('button', 'hxg__b');
      b.type = 'button'; b.dataset.go = x.id;
      const ic = el('span', 'hxg__ic'); ic.append(svg(TAB_ICONS[x.id] || '', 17, 1.9));
      b.append(ic, el('span', '', t(x.label)));
      b.addEventListener('click', () => { S.mode[name] = 'sec'; S.sec[name] = null; S.move = true; goToTab(name, x.id); });
      g.append(b);
      if (x.id === tab && mine.length > 1) {
        const box = el('div', 'hxsubs'); box.append(el('i', 'hxsubs__on'));
        for (const sec of mine) {
          const c = el('button', 'hxs', secTitle(sec)); c.type = 'button'; c.dataset.part = sec.dataset.sec;
          c.addEventListener('click', () => show(name, 'sec', sec.dataset.sec));
          box.append(c);
        }
        g.append(box);
      }
      nav.append(g);
    }
    list.replaceChildren(top, nav);
    show(name, mode(name), S.sec[name], true);
  }

  /** Arriba de las tarjetas: en qué apartado estás. */
  function heading(ic, title, text) {
    const body = document.querySelector('#panel .panel__body');
    let h = body.querySelector('.hxcat');
    if (!h) { h = el('header', 'hxcat'); body.append(h); }
    const box = el('span', 'hxcat__ic'); box.append(svg(ic, 24, 1.8));
    const tx = el('div'); tx.append(el('h2', '', title), el('p', '', text));
    const same = h.dataset.t === title; h.dataset.t = title;
    h.replaceChildren(box, tx);
    if (!same) { h.classList.remove('is-in'); void h.offsetWidth; h.classList.add('is-in'); }
  }

  /** Muestra las partes de un apartado, o la lista de títulos de favoritos / cambios. */
  function show(name, m, sec, keep) {
    const page = navPage(name), panel = document.getElementById('panel');
    if (!page) return;
    if (window.HXKeys) window.HXKeys.stop();
    sideBack();
    const was = S.last;
    S.mode[name] = m; if (sec) S.sec[name] = sec;
    applyTab(name);
    { const all = secsOf(page, currentTab(name)); if (!all.some((x) => x.dataset.sec === S.sec[name])) S.sec[name] = all[0] && all[0].dataset.sec; }
    const line = [...page.querySelectorAll('.page__inner > .sec')].filter((x) => !x.hidden), tabs = PANEL_TABS[name].map((x) => x.id);
    const order = tabs.flatMap((id) => line.filter((x) => x.dataset.tab === id)), here = order.findIndex((x) => x.dataset.sec === S.sec[name]);
    S.last = `${name}|${m}|${m === 'sec' ? S.sec[name] : ''}`;
    const inn0 = page.querySelector('.page__inner'); inn0.style.setProperty('--dir', S.idx != null && here < S.idx ? -1 : 1); S.idx = here;
    for (const x of page.querySelectorAll('.page__inner > .sec')) x.classList.toggle('is-hxoff', m !== 'sec' || (x.dataset.tab === currentTab(name) && x.dataset.sec !== S.sec[name]));
    panel.classList.toggle('hxmix', m !== 'sec');
    const old = page.querySelector('.hxlist'); if (old) old.remove();
    const cat = PANEL_TABS[name].find((x) => x.id === currentTab(name));
    if (m === 'sec') heading(TAB_ICONS[cat.id] || '', t(cat.label), t(cat.hint));
    else {
      const rows = picked(m);
      heading(m === 'fav' ? STAR : PEN, m === 'fav' ? say('Favoritos', 'Favorites') : say('Lo que cambié', 'What I changed'), rows.length ? say('Tocá una y te llevo hasta ahí', 'Pick one and I will take you there') : '');
      page.querySelector('.page__inner').append(titles(rows, m));
    }
    window.HXCan.go(m === 'sec' ? `${cat.id}/${S.sec[name]}` : m);
    { let nx = page.querySelector('.hxnext'); if (nx) nx.remove(); const to = m === 'sec' && order[here + 1];
      if (to) { nx = el('button', 'hxnext'); nx.type = 'button'; nx.append(el('small', '', say('Sigue', 'Next')), el('span', '', secTitle(to)), svg('M5 12h13M12.500 6.500 18 12l-5.500 5.500', 18, 2.1)); nx.addEventListener('click', () => goSection(name, to)); page.querySelector('.page__inner').append(nx); } }
    light(name);
    if (was !== S.last && !still()) { const inn = page.querySelector('.page__inner'); inn.classList.remove('is-in');
      for (const x of inn.querySelectorAll('.is-i')) x.classList.remove('is-i');
      const sec1 = m === 'sec' && page.querySelector(`.sec[data-sec="${S.sec[name]}"]`);
      if (sec1) [...sec1.querySelectorAll('.row, .sec__sub, .subhead, .kbd')].filter((x) => !x.hidden && x.offsetHeight).slice(0, 14).forEach((x, i) => { x.classList.add('is-i'); x.style.setProperty('--i', i); });
      void inn.offsetWidth; inn.classList.add('is-in'); }
    if (!keep) {
      paintPreview();
      page.scrollTop = 0;
    }
    counts();
    sideFill();
  }

  /** La lista de títulos, agrupada por apartado. Entran de a uno; en total, menos de medio segundo. */
  function titles(rows, m) {
    const box = el('div', 'hxlist');
    if (!rows.length) {
      const no = el('div', 'hxnone'); const ic = el('span', 'hxnone__ic'); ic.append(svg(m === 'fav' ? STAR : PEN, 26, 1.6));
      no.append(ic, el('b', '', m === 'fav' ? say('Todavía no tenés favoritos', 'No favorites yet') : say('No cambiaste nada', 'Nothing changed')),
        el('p', '', m === 'fav' ? say('Tocá la estrella al lado de una opción y la vas a encontrar acá.', 'Tap the star next to an option and it will show up here.') : say('Cuando cambies una opción, va a aparecer acá.', 'When you change an option it will show up here.')));
      box.append(no); return box;
    }
    let n = 0;
    for (const page of NAV_PAGES) for (const tab of PANEL_TABS[page]) {
      const mine = rows.filter((r) => { const x = secOf(r); return x.dataset.tab === tab.id && x.closest('.page').dataset.page === page; });
      if (!mine.length) continue;
      const g = el('section', 'hxlist__g'), h = el('h3', 'hxlist__h');
      h.append(svg(TAB_ICONS[tab.id] || '', 16, 1.9), el('span', '', t(tab.label)), el('i', '', String(mine.length)));
      const grid = el('div', 'hxlist__in');
      for (const r of mine) {
        const x = secOf(r), b = el('button', 'hxt'), title = nameOf(r) || secTitle(x), where = secTitle(x), v = valueOf(r);
        b.type = 'button'; b.style.setProperty('--d', `${Math.min(n++, 14) * 22}ms`);
        const tx = el('span', 'hxt__tx'); tx.append(el('b', '', title)); if (where !== title) tx.append(el('small', '', where));
        const val = el('span', 'hxt__v'); if (v && v.color) { val.classList.add('is-color'); val.style.background = v.color; } else val.textContent = v || '';
        const go = el('span', 'hxt__go'); go.append(svg('M5 12h13M12.500 6.500 18 12l-5.500 5.500', 16, 2.1));
        b.append(tx, val, go);
        b.addEventListener('click', () => goRow(page, r));
        grid.append(b);
      }
      g.append(h, grid); box.append(g);
    }
    return box;
  }

  /** Va hasta una opción puntual y la señala un momento. */
  function goRow(name, r) {
    const x = secOf(r);
    panelTab[name] = x.dataset.tab;
    goSec(name, x.dataset.sec);
    let n = 0;
    const land = () => {
      r.scrollIntoView({ block: 'center' });
      if (++n < 6) return void requestAnimationFrame(land);
      S.lock = Date.now() + 250;
      r.classList.remove('is-flash'); void r.offsetWidth; r.classList.add('is-flash');
      setTimeout(() => r.classList.remove('is-flash'), 1700);
    };
    requestAnimationFrame(() => requestAnimationFrame(land));
  }

  /** Marca en la lista lo que se está viendo. */
  function light(name) {
    const m = mode(name), list = document.getElementById('panelNavList');
    const put = (b, is) => { b.classList.toggle('is-on', is); if (is) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); };
    for (const b of list.querySelectorAll('.hxq__b')) put(b, b.dataset.mode === m);
    for (const b of list.querySelectorAll('.hxg__b')) put(b, m === 'sec' && b.dataset.go === currentTab(name));
    let on1 = null;
    for (const b of list.querySelectorAll('.hxs')) { const is = m === 'sec' && b.dataset.part === S.sec[name]; put(b, is); if (is) on1 = b; }
    const bar = list.querySelector('.hxsubs__on');
    if (bar) { bar.style.opacity = on1 ? '1' : '0'; if (on1) bar.style.transform = `translateY(${on1.offsetTop}px)`; }
    for (const d of document.querySelectorAll('#pv .hxhud [data-w]')) d.classList.toggle('is-on', d.dataset.w === WHERE[S.sec.aspecto]);
  }
  /** Va a una parte, sea del apartado que sea. */
  function goSection(name, x) { panelTab[name] = x.dataset.tab; goSec(name, x.dataset.sec); }
  /** La explicación de una opción aparece al pasar por ella (o al llegar con el Tab): el nombre le hace lugar. */
  function tips(panel) {
    let at = null;
    const set = (r) => {
      if (r === at) return;
      if (at) at.classList.remove('is-tip');
      at = r; if (!r) return;
      const d = r.querySelector(':scope > .row__text > .row__desc:not([hidden]):not([id$="Note"])');
      if (!d || !d.textContent.trim()) { at = null; return; }
      r.style.setProperty('--up', Math.round(d.offsetHeight / 2) + 1); r.classList.add('is-tip');
    };
    const row = (e) => { const r = e.target.closest && e.target.closest('.sec__body .row:not(.row--block)'); return r || null; };
    panel.addEventListener('pointerover', (e) => set(row(e))); panel.addEventListener('pointerleave', () => set(null));
    panel.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) set(row(e)); });
  }
  /** Opciones en una pista: lo elegido se desliza hasta la nueva. */
  function slides(panel) {
    panel.addEventListener('click', (e) => {
      const c = e.target.closest('.chips > .chip, .page[data-page="musica"] .seg > button, .mus__srcsw > button'); if (!c || still()) return;
      const box = c.parentElement, id = box.id, old = box.querySelector('.is-active, .is-on'); if (!old || old === c) return;
      const o = old.getBoundingClientRect(), txt = old.textContent; let n = 0;
      const look = () => {
        const b = box.isConnected ? box : id && document.getElementById(id); if (!b) return;
        const now = b.querySelector('.is-active, .is-on');
        if (!now || now.textContent === txt) { if (++n < 30) requestAnimationFrame(look); return; }
        const r = now.getBoundingClientRect();
        now.animate([{ transform: `translate(${o.left - r.left}px, ${o.top - r.top}px) scaleX(${o.width / r.width})` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3,1.15,.5,1)', pseudoElement: '::before' });
      };
      requestAnimationFrame(look);
    }, true);
  }
  function counts() {
    if (!navPage(state.view)) return;
    for (const m of ['fav', 'chg']) { const b = document.querySelector(`#panelNavList .hxq__b[data-mode="${m}"] i`); if (b) b.textContent = String(picked(m).length); }
  }
  /** Con búsqueda se ve todo lo que coincide, de cualquier sección. */
  function sideSearch() {
    sideBack();
    for (const x of document.querySelectorAll('#panel .is-hxoff')) x.classList.remove('is-hxoff');
    for (const x of document.querySelectorAll('#panel .hxlist')) x.remove();
    heading('M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13ZM16 16l4.500 4.500', say('Resultados', 'Results'), say('Todo lo que coincide con tu búsqueda', 'Everything that matches your search'));
    document.getElementById('panel').classList.remove('hxmix');
    paintPreview();
  }
  function goSec(name, sec) {
    S.mode[name] = 'sec'; S.sec[name] = sec;
    if (state.view !== name) setView(name); else buildPanelNav();
    requestAnimationFrame(() => show(name, 'sec', sec));
  }

  /*
   * Debajo de la vista previa quedaba un hueco, y a la izquierda había que bajar mucho: los
   * ajustes cortos que no entran en la pantalla pasan a ese hueco. Son las mismas filas, no
   * copias: cada una deja una marca en su lugar y vuelve ahí al cambiar de parte o al buscar.
   */
  const DOWN = { rows: [], watch: null, t: 0 };
  const secOf = (r) => { const m = DOWN.rows.find((x) => x.r === r); return m ? m.sec : r.closest('.sec'); };
  function sideBack() {
    if (DOWN.watch) DOWN.watch.disconnect(); clearTimeout(DOWN.t);
    for (const x of DOWN.rows) { x.r.classList.remove('is-i'); if (x.mark.isConnected) x.mark.replaceWith(x.r); else x.r.remove(); }
    DOWN.rows = []; const b = document.querySelector('#pv .hxmore'); if (b) b.hidden = true;
  }
  function sideFill() {
    sideBack();
    const pv = document.getElementById('pv'), page = navPage('aspecto'), kind = pvKind(); if (!kind || !pv.offsetHeight) return;
    const sec = page.querySelector(`.sec[data-sec="${S.sec.aspecto}"]`); if (!sec || !sec.offsetHeight) return;
    let box = pv.querySelector('.hxmore');
    if (!box) { box = el('section', 'hxmore'); box.append(el('h3', 'hxmore__t', say('Más ajustes', 'More settings')), el('div', 'sec__body hxmore__in')); pv.append(box); }
    const last = [...pv.children].filter((x) => x !== box && x.offsetHeight).reduce((a, x) => Math.max(a, x.getBoundingClientRect().bottom), 0);
    const caps = [...pv.querySelectorAll('figure')].reduce((a, x) => Math.max(a, x.getBoundingClientRect().bottom), last);
    const low = page.getBoundingClientRect().bottom, free = low - caps - 70, top = page.scrollTop;
    const look = () => { DOWN.watch = new MutationObserver((l) => { if (l.some((x) => [...x.addedNodes].some((n) => n.nodeType === 1 && (n.matches('.row') || n.querySelector('.row'))))) { clearTimeout(DOWN.t); DOWN.t = setTimeout(sideFill, 60); } }); DOWN.watch.observe(sec, { childList: true, subtree: true }); };
    if (free < 50) { look(); return; }
    const sub = sec.querySelector('.sec__sub'), list = box.querySelector('.hxmore__in'); let used = 0;
    for (const r of sec.querySelectorAll('.row')) {
      if (r.classList.contains('row--block') || r.hidden || !r.offsetHeight || r.offsetHeight > 76 || r.querySelector('.chips')) continue;
      if (r.parentElement.closest('.row') || (sub && sub.compareDocumentPosition(r) & 4)) continue; // lo que cuelga de un subtítulo se queda con él
      if (r.getBoundingClientRect().bottom + top <= low + 4) continue;
      if (used + 52 > free) break; used += 52;
      DOWN.rows.push({ r, sec, mark: document.createComment('') });
    }
    for (const x of DOWN.rows) { x.r.replaceWith(x.mark); list.append(x.r); }
    box.hidden = !DOWN.rows.length; look();
  }
  { let t = 0; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (document.getElementById('pv').offsetHeight) sideFill(); }, 200); }); }
  /** Qué va en la columna de la derecha: la cancha, tu ficha, la app, o dónde queda en la pantalla. */
  function pvKind() {
    if (state.view !== 'aspecto' || document.getElementById('panel').classList.contains('is-searching')) return '';
    if (mode() !== 'sec') return '';
    return currentTab('aspecto') === 'controles' ? '' : currentTab('aspecto');
  }
  const WHERE = { partida: 'chat', hudpartida: 'score', goles: 'goal', statslook: 'stats', overlay: 'stats', lista: 'list' };
  function paintSide(draw) {
    const box = document.getElementById('pv'), kind = pvKind();
    box.dataset.kind = kind;
    let app = box.querySelector('.hxapp');
    if (!app) {
      app = el('div', 'hxapp'); app.setAttribute('aria-hidden', 'true');
      app.innerHTML = '<div class="hxapp__top"><u></u><u></u></div><div class="hxapp__in"><div class="hxapp__rail"><u></u><u></u><u></u><u></u></div><div class="hxapp__main"><b></b><p><s style="width:62%"></s><em style="width:80%"></em></p><p><s style="width:44%"></s><em style="width:45%"></em></p><p class="is-on"><s style="width:54%"></s><i></i></p><p><s style="width:70%"></s><em style="width:62%"></em></p><p><s style="width:38%"></s><em style="width:30%"></em></p></div></div><div class="hxapp__bar"><u></u><s></s></div>';
      const hud = el('div', 'hxhud'); hud.setAttribute('aria-hidden', 'true');
      hud.innerHTML = '<div data-w="score"><u class="r"></u><b>2 - 1</b><u class="b"></u><b>1:24</b></div><div data-w="stats">240 FPS<br>32 ms</div><div data-w="goal"></div><div data-w="list"><p><u class="r"></u><s></s></p><p><u class="b"></u><s></s></p><p><u class="r"></u><s></s></p></div><div data-w="keys"><i></i><i></i><i></i><i></i></div><div data-w="chat"><s style="width:52%"></s><s style="width:70%"></s><s style="width:38%"></s></div>';
      hud.querySelector('[data-w="goal"]').textContent = say('¡GOL!', 'GOAL!');
      box.append(app, hud, el('p', 'hxpvt'));
      if (typeof paintScoreboardPreviews === 'function') paintScoreboardPreviews((state.config.appearance || {}).scoreboard || 'default');
    }
    light('aspecto');
    box.querySelector('.hxpvt').textContent = kind === 'estilo' ? say('Así queda la app', 'How the app looks') : kind === 'partida' ? say('Dónde se ve en la partida', 'Where it shows in a match') : kind === 'cancha' ? say('Así queda la cancha', 'How the pitch looks') : say('Así te ves en la cancha', 'How you look on the pitch');
    if (!kind || kind === 'estilo') return;
    const cv = (id) => { const c = document.getElementById(id), r = c.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1) * 1.5; const W = Math.round(r.width * k), H = Math.round(r.height * k); if (!W || !H) return null; if (c.width !== W) c.width = W; if (c.height !== H) c.height = H; return c; };
    const cap = (id, tx) => { const c = document.getElementById(id).parentElement.querySelector('figcaption'); c.removeAttribute('data-i18n'); c.textContent = tx; };
    const big = cv('pvCanvas'); if (!big) return;
    if (kind === 'partida') { draw(big, { w: 640, cx: 0 }); return; }
    if (kind === 'cancha') {
      draw(big, { w: 676, cx: 0 });
      cap('pvMe', say('El arco', 'The goal')); cap('pvBall', say('El medio', 'The middle'));
      draw(cv('pvMe'), { w: 190, cx: -291, cy: 0 }); draw(cv('pvBall'), { w: 190, cx: 0, cy: 0 });
      return;
    }
    const sp = window.TLPreview.SPOTS;
    draw(big, { w: 262, cx: -122, cy: 4 });
    cap('pvMe', say('Tu ficha', 'Your disc')); cap('pvBall', say('La pelota', 'The ball'));
    draw(cv('pvMe'), { w: 82, cx: sp.me.x, cy: sp.me.y - 8 }); draw(cv('pvBall'), { w: 50, cx: sp.ball.x, cy: sp.ball.y });
  }

  /* ── Hostear: tres columnas (tu sala, la cancha, los mutadores) ────────── */
  const SIZES = [['1', 'x1', 26], ['3', 'x3', 32], ['4', 'x4', 38], ['5', 'x5', 44], ['7', 'x7', 50], ['train', 'Train', 30]];
  const pitch = (w) => { const h = Math.round(w * 0.56), x = (54 - w) / 2, y = (32 - h) / 2; return `<svg width="54" height="32" viewBox="0 0 54 32" fill="none" stroke="currentColor" stroke-width="1.700" aria-hidden="true"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.500"/><path d="M27 ${y}v${h}"/><circle cx="27" cy="16" r="${Math.max(3, h / 5).toFixed(1)}"/></svg>`; };
  function buildHost() {
    const form = document.getElementById('hostForm');
    if (!form || form.dataset.hx) return;
    form.dataset.hx = '1';
    const [room, maps, opts] = form.querySelectorAll('.hcard');
    const $$id = (id) => document.getElementById(id);
    room.querySelector('.hcard__t').textContent = say('Tu sala', 'Your room');
    for (const [id, es, e] of [['hostName', 'Nombre', 'Name'], ['hostMax', 'Lugares', 'Spots'], ['hostPass', 'Contraseña', 'Password'], ['hostAdminKey', 'Contraseña de admin', 'Admin password'], ['hostNick', 'Tu nombre en la sala', 'Your name in the room']]) form.querySelector(`label[for="${id}"]`).textContent = say(es, e);
    $$id('hostPass').placeholder = say('Abierta', 'Open'); $$id('hostAdminKey').placeholder = say('Para el comando !admin', 'For !admin'); $$id('hostNick').placeholder = say('Quedás de admin', 'You become admin');
    room.append($$id('hostListed').closest('label'), $$id('hostRecordRow'), $$id('hostScriptRow'));
    // La cancha: se elige tocando y abajo queda el mapa que usa.
    maps.querySelector('.hcard__t').textContent = say('Cancha', 'Pitch');
    const sel = $$id('hostSize'), old = sel.closest('.field'); old.hidden = true;
    const view = el('div'); view.innerHTML = '<svg class="hxpitch" viewBox="0 0 320 170" aria-hidden="true"><g fill="none" stroke="#c7e6bd" stroke-width="2.500"><rect x="34" y="18" width="252" height="134"/><path d="M160 18v134"/><circle cx="160" cy="85" r="24"/><path d="M34 62H20v46h14M286 62h14v46h-14"/></g><g id="hxdots" stroke="#1a1026" stroke-width="2"></g></svg>';
    const grid = el('div', 'hxsizes');
    for (const [v, n, w] of SIZES) { const b = el('button'); b.type = 'button'; b.dataset.size = v; b.innerHTML = pitch(w); b.append(el('span', '', n)); b.addEventListener('click', () => { sel.value = v; sel.dispatchEvent(new Event('change')); hostSize(); }); grid.append(b); }
    const mf = maps.querySelector('.field'); mf.classList.add('hxmaps'); mf.querySelector(':scope > label').hidden = true; mf.querySelector('.hostscript').before($$id('hostMaps')); $$id('hostMapsInfo').textContent = '';
    maps.querySelector('.hcard__t').after(view, grid);
    // Mutadores.
    opts.querySelector('.hcard__t').textContent = say('Mutadores', 'Mutators');
    opts.append($$id('hostMutRow'));
    for (const l of document.querySelectorAll('#hostMutList .hostchk')) { const tx = l.textContent.trim().replace(/^Pelota /, '').replace(/^./, (c) => c.toUpperCase()); for (const n of [...l.childNodes]) if (n.nodeType === 3) n.remove(); l.append(el('span', '', tx)); }
    document.getElementById('hostMutList').addEventListener('change', hostCount);
    for (const n of form.querySelectorAll('.note')) { if (n.textContent.length < 90) continue; const d = el('details', 'hxayuda'); d.append(el('summary', '', n.closest('.hcard') === maps ? say('Cómo usar tus mapas', 'Using your maps') : say('Cómo funcionan', 'How they work'))); n.before(d); d.append(n); }
    // Arriba, al lado del título: el estado y «Abrir sala».
    const hero = document.querySelector('.page[data-page="hostear"] .club__hero'), box = el('div', 'hxhost');
    $$id('hostGo').textContent = say('Abrir sala', 'Open room'); $$id('hostStop').textContent = say('Cerrar sala', 'Close room');
    box.append($$id('hostTag'), $$id('hostStop'), $$id('hostGo')); hero.append(box);
    hostSize(); hostCount();
  }
  function hostSize() {
    const sel = document.getElementById('hostSize'); if (!sel) return;
    for (const b of document.querySelectorAll('.hxsizes button')) b.setAttribute('aria-pressed', String(b.dataset.size === sel.value));
    const key = sel.value === 'train' ? 'train' : `x${sel.value}`;
    for (const r of document.querySelectorAll('#hostMaps .hostmaps__row')) r.classList.toggle('is-now', r.dataset.map === key);
    window.HXCan.dots(sel.value);
  }
  function hostCount() {
    const h = document.querySelector('#hostMutRow'), title = h && h.closest('.hcard') && h.closest('.hcard').querySelector('.hcard__t');
    if (!title || !document.getElementById('hostForm').dataset.hx) return;
    const all = document.querySelectorAll('#hostMutList input'), k = [...all].filter((i) => i.checked).length;
    title.textContent = document.getElementById('hostMut').checked ? say(`Mutadores: ${k} de ${all.length}`, `Mutators: ${k} of ${all.length}`) : say('Mutadores', 'Mutators');
  }

  /** Tus últimos veinte partidos: una barra por partido, goles abajo y asistencias arriba. */
  function matches(box, mine) {
    const l = mine && typeof matchLog === 'function' ? matchLog().slice(-20) : []; box.hidden = !mine; if (!mine) return;
    const key = `${l.length}|${l.length ? l[l.length - 1].t : 0}`; if (box.dataset.k === key) return; box.dataset.k = key;
    const head = el('div', 'hxmt__h'); head.append(el('h2', '', say('Últimos partidos', 'Recent matches')));
    if (!l.length) { box.replaceChildren(head, el('p', 'hxmt__no', say('Terminá un partido y acá vas a ver cómo venís.', 'Finish a match and your form will show up here.'))); return; }
    const g = l.reduce((a, m) => a + m.g, 0), known = l.filter((m) => m.w === 0 || m.w === 1); let run = 0; for (let i = l.length - 1; i >= 0 && l[i].g > 0; i--) run++;
    const info = [say(`${(g / l.length).toFixed(1).replace('.', ',')} goles por partido`, `${(g / l.length).toFixed(1)} goals a match`)];
    if (run > 1) info.push(say(`${run} seguidos convirtiendo`, `scored in ${run} straight`));
    if (known.length > 2) info.push(say(`${known.filter((m) => m.w).length} ganados de ${known.length}`, `${known.filter((m) => m.w).length} won of ${known.length}`));
    const tx = el('p', 'hxmt__i'); for (const x of info) tx.append(el('span', '', x)); head.append(tx);
    const top = Math.max(3, ...l.map((m) => m.g + m.a)), bars = el('div', 'hxmt__b'); bars.setAttribute('role', 'list');
    for (const m of l) {
      const b = el('div', 'hxmt__c'), d = new Date(m.t), say1 = `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${m.g} ${m.g === 1 ? say('gol', 'goal') : say('goles', 'goals')}, ${m.a} ${m.a === 1 ? say('asistencia', 'assist') : say('asistencias', 'assists')}. ${say('Terminó', 'Final')} ${m.r} a ${m.b}`;
      b.setAttribute('role', 'listitem'); b.setAttribute('aria-label', say1); b.title = say1;
      for (const [k, v] of [['a', m.a], ['g', m.g]]) if (v) { const i = el('i', `is-${k}`); i.style.height = `${v / top * 100}%`; b.append(i); }
      if (!m.g && !m.a) b.append(el('i', 'is-0')); bars.append(b);
    }
    const leg = el('p', 'hxmt__l'); leg.append(el('span', 'is-g', say('Goles', 'Goals')), el('span', 'is-a', say('Asistencias', 'Assists')));
    box.replaceChildren(head, bars, leg);
  }

  /* ── Tu perfil: la camiseta colgada ────────────────────────────────────── */
  function profile(who, mine) {
    const card = document.querySelector('#profileModal .profile__card');
    if (!card || !who) return;
    let sh = card.querySelector('.hxj');
    if (!sh) {
      // La camiseta: la tela es el mismo fondo vivo de la app y los vivos van cromados.
      const A = window.HXAura, P = (d) => new Path2D(d), C = P('M104 22C88 30 71 34 58 41 40 52 24 80 9 102 8 104 8 106 10 107L48 137C50 139 53 138 54 136 60 128 67 121 75 114 79 160 78 262 73 317 73 321 75 323 79 324 126 331 174 331 221 324 225 323 227 321 227 317 222 262 221 160 225 114 233 121 240 128 246 136 247 138 250 139 252 137L290 107C292 106 292 104 291 102 276 80 260 52 242 41 229 34 212 30 196 22 186 44 114 44 104 22Z'), K = 1.26;
      const trim = P('M6 105 52 142 64 127 20 88ZM294 105 248 142 236 127 280 88ZM70 304Q150 316 230 304V334H70ZM70 100V312H83Q88 200 84 104ZM230 100V312H217Q212 200 216 104Z'), neck = P('M104 22C114 44 186 44 196 22');
      const box = el('div', 'hxjb'); box.setAttribute('aria-hidden', 'true');
      sh = el('div', 'hxj'); const cloth = el('div', 'hxj__c'), num = el('p', 'hxj__d'), nm = el('p', 'hxj__n');
      card.hxCloth = A.shape(cloth, 300 * K, 340 * K, 'telas', (c) => { c.scale(K, K); c.fill(C); }, { px: 190, seed: 9 });
      A.shape(cloth, 300 * K, 340 * K, 'cromo', (c) => { c.scale(K, K); c.clip(C); c.fill(trim); c.strokeStyle = '#fff'; c.lineWidth = 13; c.stroke(neck); }, { px: 95, shine: true });
      // Los pliegues, una sola vez y encima: la tela se mueve por debajo.
      const fold = document.createElement('canvas'), W = 300 * K, H = 340 * K, dpr = 2, f = fold.getContext('2d'); fold.className = 'hxj__f'; fold.width = W * dpr; fold.height = H * dpr;
      f.scale(K * dpr, K * dpr); f.clip(C); f.lineCap = 'round';
      for (const [d, w, col, b] of [['M75 116C86 102 91 88 94 70', 7, '8,0,30,.34', 10], ['M225 116C214 102 209 88 206 70', 7, '8,0,30,.34', 10], ['M73 122C79 170 77 260 72 324', 13, '8,0,30,.46', 14], ['M227 122C221 170 223 260 228 324', 15, '8,0,30,.5', 16], ['M82 122C104 148 122 156 146 160', 7, '8,0,30,.34', 8], ['M218 122C198 146 182 152 164 156', 7, '8,0,30,.34', 8], ['M80 262C110 246 126 250 152 268', 9, '8,0,30,.3', 11], ['M222 236C196 246 186 268 178 300', 9, '8,0,30,.32', 11], ['M96 316C98 290 108 276 122 268', 7, '8,0,30,.3', 9], ['M88 132C110 158 128 166 150 169', 4, '255,255,255,.34', 7], ['M214 131C196 154 182 160 168 163', 4, '255,255,255,.34', 7], ['M66 48C50 66 36 86 26 102', 6, '255,255,255,.3', 9], ['M234 48C250 66 264 86 274 102', 6, '255,255,255,.22', 9], ['M212 240C190 254 180 276 170 304', 4, '255,255,255,.26', 7]]) { f.filter = `blur(${b}px)`; f.strokeStyle = `rgba(${col})`; f.lineWidth = w * 1.7; f.stroke(P(d)); }
      f.filter = 'none';
      const mid = el('div', 'hxj__w'); mid.append(num); cloth.append(fold); sh.append(cloth, nm, mid); const fl = el('div', 'hxjf'); fl.append(sh); box.append(el('i', 'hxjb__s'), fl); card.prepend(box);
      const modal = document.getElementById('profileModal');
      modal.addEventListener('pointermove', (e) => { if (still()) return; const r = box.getBoundingClientRect(); sh.style.setProperty('--ry', `${Math.max(-16, Math.min(16, (e.clientX - r.left - r.width / 2) / 38)).toFixed(1)}deg`); sh.style.setProperty('--rx', `${Math.max(-11, Math.min(11, -(e.clientY - r.top - r.height / 2) / 38)).toFixed(1)}deg`); });
      const nums = el('div', 'hxnums'); card.querySelector('.profile__level').after(nums); nums.after(el('section', 'hxmt'));
      const nick = el('button', 'hxedit', say('Cambiar nombre', 'Change name')); nick.type = 'button'; nick.dataset.hx = 'nick';
      nick.addEventListener('click', () => { closeProfile(); showStart(null); });
      card.querySelector('.profile__id').after(nick);
      const look = el('button', 'hxedit', say('Personalizar', 'Customize')); look.type = 'button'; look.dataset.hx = 'look';
      const wrap = document.getElementById('profileLookWrap');
      look.addEventListener('click', () => { const o = wrap.classList.toggle('is-open'); card.classList.toggle('is-edit', o); look.textContent = o ? say('Listo', 'Done') : say('Personalizar', 'Customize'); if (o) { buildEditor(card); paintEditor(card); } });
      document.getElementById('profileLookPreview').after(look);
    }
    const name = String(who.name || ''), av = String((state.config.avatar || {}).static || '').trim(), st = who.stats || {};
    const n = sh.querySelector('.hxj__n'), d = sh.querySelector('.hxj__d'), dorsal = mine && /^[\w!?]{1,2}$/.test(av) ? av : String(st.level || 1);
    if (n.textContent !== name.slice(0, 16)) { n.textContent = name.slice(0, 16); n.style.fontSize = `${Math.min(30, Math.round(250 / Math.max(7, n.textContent.length)))}px`; }
    if (d.textContent !== dorsal) { d.textContent = dorsal; }
    document.fonts.load('400 40px "Dela Gothic One"', dorsal + name).catch(() => 0).then(() => { const box0 = card.querySelector('.hxjb').offsetWidth, m = document.createElement('canvas').getContext('2d'); m.font = `400 100px ${getComputedStyle(d).fontFamily}`; d.style.fontSize = `${Math.min(124, Math.floor(15200 / (m.measureText(dorsal).width * .955)))}px`; 
      // Un nombre largo achica la letra antes que cortarse.
      const room = card.clientWidth - (box0 ? 458 : 0) - 170; card.style.setProperty('--nz', `${Math.max(26, Math.floor(room * 97 / Math.max(1, m.measureText(name).width)))}px`); window.HXScene.sync(); });
    const h = Math.floor((st.secondsPlayed || 0) / 3600);
    const nums = card.querySelector('.hxnums'), vals = [[st.matches, 'partidos', 'matches'], [st.goals, 'goles', 'goals'], [st.assists, 'asistencias', 'assists'], [h, 'horas', 'hours']], key = JSON.stringify([who.id, vals]);
    if (nums.dataset.k !== key) {
      nums.dataset.k = key;
      nums.replaceChildren(...vals.map(([v, es, e]) => { const q = el('div'); q.append(el('b', '', String(v || 0)), el('span', '', say(es, e))); return q; }));
    }
    matches(card.querySelector('.hxmt'), mine);
    window.HXScene.sync();
    for (const b of card.querySelectorAll('.hxedit')) b.hidden = !mine || (b.dataset.hx === 'look' && document.getElementById('profileLookEdit').hidden);
    if (!mine && card.classList.contains('is-edit')) card.querySelector('.hxedit[data-hx=look]').click();
    { const A = window.HXAura, w = (mine && state.config.appearance.shirtCloth) || 'telas', c = A.FX[w]; card.dataset.cloth = w; if (card.hxCloth.mode !== c) { card.hxCloth.mode = c; card.hxCloth.done = false; A.wake(); } }
    if (card.classList.contains('is-edit')) paintEditor(card);
    document.getElementById('profileWhere').hidden = !!mine;
  }

  /* ── Personalizar, sin salir del perfil ──
   * Cuatro solapas del mismo alto: cambiar algo repinta marcas, nunca mueve la pantalla. */
  const SCENES = [['', 'El de fábrica', 'Default'], ['horizonte', 'Horizonte', 'Horizon'], ['telas', 'Telas', 'Silk'], ['cortinas', 'Cortinas', 'Curtains'], ['gotas', 'Gotas', 'Drops'], ['ondas', 'Ondas', 'Waves']];
  const CLOTHS = [['telas', 'Telas', 'Silk'], ['cromosol', 'Atardecer', 'Sunset'], ['galaxia', 'Galaxia', 'Galaxy'], ['perla', 'Perla', 'Pearl'], ['cromo', 'Cromo', 'Chrome'], ['cromonegro', 'Cromo negro', 'Black chrome']];
  function buildEditor(card) {
    if (card.querySelector('.hxed')) return;
    const box = el('div', 'hxed'), tabs = el('div', 'hxed__tabs'), panes = {}; tabs.setAttribute('role', 'tablist');
    const show = (id) => { for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.t === id)); for (const k in panes) panes[k].hidden = k !== id; box.dataset.t = id; };
    for (const [id, es, e] of [['nombre', 'Nombre', 'Name'], ['fondo', 'Fondo', 'Background'], ['camiseta', 'Camiseta', 'Shirt'], ['color', 'Color', 'Colour']]) {
      const b = el('button', '', say(es, e)); b.type = 'button'; b.dataset.t = id; b.setAttribute('role', 'tab'); b.addEventListener('click', () => show(id)); tabs.append(b);
      const p = panes[id] = el('div', 'hxed__p'); p.setAttribute('role', 'tabpanel'); box.append(p);
    }
    box.prepend(tabs);
    const pick = (host, cls, id, label, fn) => { const b = el('button', cls); b.type = 'button'; b.dataset.id = id; b.append(el('span', '', label)); b.addEventListener('click', fn); host.append(b); return b; };
    // Nombre: el degradado de siempre y las letras a la vista, cada una escrita con la suya.
    const fonts = el('div', 'hxed__fonts'), sel = document.getElementById('profileLookFont');
    for (const o of sel.options) pick(fonts, 'hxed__font', o.value, o.textContent, () => saveLooks({ font: o.value })).style.fontFamily = LOOK_FONTS[o.value] || '';
    const clear = document.getElementById('profileLookClear');
    panes.nombre.append(document.getElementById('profileGradients'), fonts, clear);
    // Fondo
    const grid = el('div', 'hxed__grid'); panes.fondo.append(grid);
    for (const [id, es, e] of SCENES) pick(grid, 'hxed__sc', id, say(es, e), () => patchConfig({ appearance: { auraScene: id } }).then(() => paintEditor(card)));
    const all = el('div', 'hxed__seg');
    for (const [v, es, e] of [[false, 'Sólo en mi perfil', 'Only my profile'], [true, 'En toda la app', 'Whole app']]) pick(all, '', String(v), say(es, e), () => patchConfig({ appearance: { auraSceneAll: v } }).then(() => paintEditor(card)));
    panes.fondo.append(all);
    // Camiseta
    const cg = el('div', 'hxed__grid'); panes.camiseta.append(cg);
    for (const [id, es, e] of CLOTHS) {
      const b = pick(cg, 'hxed__sc', id, say(es, e), () => patchConfig({ appearance: { shirtCloth: id } }).then(() => paintProfile()));
      const h = el('i', 'hxed__sw'); b.prepend(h); window.HXAura.shape(h, 132, 62, id, (c) => c.fillRect(-9, -9, 150, 80), { px: 60, seed: 9 });
    }
    // Color: los temas de la app
    const dots = el('div', 'hxed__dots'); panes.color.append(dots);
    for (const [id, m] of Object.entries(state.schema.themes)) {
      const b = pick(dots, 'hxed__dot', id, m.label, () => patchConfig({ appearance: { theme: id } }).then(() => { paintEditor(card); setTimeout(() => { box.dataset.shot = ''; paintEditor(card); }, 380); })), p = m.preview, i = el('i');
      i.style.background = `radial-gradient(90% 90% at 25% 15%, ${p.accent2 || p.accent}, ${p.accent} 45%, ${p.bg} 100%)`; b.prepend(i);
    }
    document.getElementById('profileLookPreview').parentElement.append(box);
    show('nombre');
  }
  function paintEditor(card) {
    const box = card.querySelector('.hxed'), ap = state.config.appearance; if (!box) return;
    const mark = (q, v) => { for (const b of box.querySelectorAll(q)) { b.classList.toggle('is-on', b.dataset.id === v); b.setAttribute('aria-pressed', String(b.dataset.id === v)); } };
    mark('.hxed__font', looksOf().font || 'default'); mark('[data-id].hxed__dot', ap.theme);
    const [g1, g2] = box.querySelectorAll('.hxed__grid'); for (const [g, v] of [[g1, ap.auraScene || ''], [g2, ap.shirtCloth || 'telas']]) for (const b of g.children) { b.classList.toggle('is-on', b.dataset.id === v); b.setAttribute('aria-pressed', String(b.dataset.id === v)); }
    mark('.hxed__seg button', String(ap.auraSceneAll === true));
    if (box.dataset.shot !== ap.theme) { // las fotos de los fondos, del color del tema
      box.dataset.shot = ap.theme;
      requestAnimationFrame(() => requestAnimationFrame(() => { window.HXScene.sync(); const t = window.HXAura.thumbs(['horizonte', 'telas', 'cortinas', 'gotas', 'ondas'], 264, 124); for (const b of g1.children) { const old = b.querySelector('canvas'); if (old) old.remove(); const c = t[b.dataset.id]; if (c) b.prepend(c); else if (!b.querySelector('i')) b.prepend(el('i', 'hxed__auto')); } }));
    }
  }

  /** «Crear sala» lleva arriba la cancha que se dibuja sola. */
  function buildCreate() {
    const head = document.querySelector('#createModal .modal__head');
    if (!head || head.querySelector('.hxart')) return;
    head.insertAdjacentHTML('afterbegin', '<svg class="hxart" viewBox="0 0 400 106" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g class="hxdraw" fill="none" stroke="#faf7ff" stroke-width="3.500"><rect pathLength="1" x="112" y="16" width="176" height="74" rx="3"/><path pathLength="1" d="M200 16v74"/><circle pathLength="1" cx="200" cy="53" r="17"/><path pathLength="1" d="M112 38h-11v30h11M288 38h11v30h-11"/></g><circle class="hxpop1" cx="200" cy="53" r="6.500" fill="#fff" stroke="#1a0b3d" stroke-width="2.500"/></svg>');
  }

  /* La tapa violeta con dibujo, también en las ventanas que venían sin nada. */
  const TOPS = {
    askModal: '<g transform="translate(200 56)"><g class="hxpen"><path d="M-8 20 34-30a8 8 0 0 1 12 10L4 30-14 34Z" fill="#faf7ff"/><path d="M-8 20 4 30-14 34Z" fill="#141218"/></g><path class="hxdraw1" pathLength="1" d="M-96 36c22-14 34 10 52 0s18-6 30-2" fill="none" stroke="#e6d8ff" stroke-width="4" stroke-linecap="round"/></g>',
    themeModal: ['#e56e56', '#f2c14e', '#59c98a', '#5689e5', '#cdb0ff'].map((c, i) => `<circle class="hxdot" style="--i:${i}" cx="${112 + i * 44}" cy="54" r="19" fill="${c}" stroke="#12091f" stroke-width="4"/>`).join('')
  };
  function buildTops() {
    for (const id in TOPS) {
      const head = document.querySelector(`#${id} .modal__head`);
      if (!head || head.querySelector('.hxart')) continue;
      head.parentElement.classList.add('has-top');
      head.insertAdjacentHTML('afterbegin', `<svg class="hxart" viewBox="0 0 400 106" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${TOPS[id]}</svg>`);
    }
  }

  const H = { was: null };
  /** Pasa los controles al panel de filtros (Haxtral) o los devuelve a su barra (clásica). */
  function layout() {
    const is = on();
    if (!H.head || H.was === is) return;
    H.was = is;
    if (!is && window.HXSalas.has(roomViewName())) document.documentElement.dataset.roomview = 'list';
    if (is) H.pop.append(...H.head);
    else for (let i = H.head.length - 1; i >= 0; i--) { const h = H.home[i]; if (h) h[0].insertBefore(H.head[i], h[1] && h[1].parentNode === h[0] ? h[1] : null); else H.head[i].remove(); }
    if (roomParts) paintRoomWindow(true);
    schedule();
  }

  /** La pestaña recién abierta tarda un instante en estar lista para recibir la sala. */
  function whenTab(run, n = 0) {
    const tab = state.activeTab;
    if (tab && tab.wcId != null && tab.view) return void run();
    if (n < 100) setTimeout(() => whenTab(run, n + 1), 80);
  }

  /**
   * Nombres para quien usa lector de pantalla: el control toma el de su renglón. Y con una
   * ventana abierta, el Tab da la vuelta adentro en vez de irse a lo que quedó atrás.
   */
  function nameControls(root) {
    for (const r of (root || document).querySelectorAll('.row')) {
      const name = nameOf(r); if (!name) continue;
      for (const c of r.querySelectorAll('.row__ctl :is(input, select, [role="switch"])')) if (!c.getAttribute('aria-label') && !(c.labels && c.labels.length)) c.setAttribute('aria-label', name);
    }
    for (const c of (root || document).querySelectorAll('.colorinput:not([aria-label])')) c.setAttribute('aria-label', c.title || say('Elegir color', 'Pick a colour'));
    for (const [q, es, e] of [['#roomSort', 'Ordenar salas', 'Sort rooms'], ['#replaySort', 'Ordenar replays', 'Sort replays']]) { const c = document.querySelector(q); if (c) c.setAttribute('aria-label', say(es, e)); }
    for (const b of document.querySelectorAll('[role="tablist"] > button:not([role])')) b.setAttribute('role', 'tab');
  }
  function trapTab(e) {
    if (e.key !== 'Tab') return;
    const open = [...document.querySelectorAll('.hxwin, .modal:not([hidden]), .gate.notice:not([hidden]), .kicknote:not([hidden])')].filter((m) => m.offsetWidth).pop();
    if (!open) return;
    const all = [...open.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((x) => !x.disabled && x.offsetWidth && x.tabIndex >= 0);
    if (!all.length) return;
    const at = all.indexOf(document.activeElement), next = e.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at === all.length - 1 || at < 0 ? 0 : at + 1);
    e.preventDefault(); all[next].focus();
  }

  function init() {
    document.addEventListener('keydown', trapTab, true);
    let q = 0; const names = () => { if (!q) q = requestAnimationFrame(() => { q = 0; if (state.view !== 'play') nameControls(document.getElementById('panel')); }); };
    new MutationObserver(names).observe(document.getElementById('panel'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); nameControls();
    // Igual en las dos interfaces: avisos apilados, vista previa en su columna y Hostear.
    const ts = document.getElementById('toasts'), ns = document.querySelector('.notestack'); if (ts && ns) ns.append(ts);
    const pv = document.getElementById('pv'); if (pv) document.querySelector('#panel .panel__body').append(pv);
    buildHost(); tips(document.getElementById('panel')); slides(document.getElementById('panel'));
    const ps = document.querySelector('#rail .railitem[data-view="play"] svg');
    if (ps) ps.replaceChildren(svg(ICO.salas).firstChild);
    buildStart(); buildHead(); buildMusic(); buildCreate(); buildTops(); layout(); paintMusic();
    const again = () => paintMusic();
    window.addEventListener('tl:track', again); window.addEventListener('tl:musicstate', again);
    document.addEventListener('visibilitychange', schedule);
    const list = document.getElementById('roomList');
    list.addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]'); if (!go) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const token = go.closest('[data-token]').dataset.token;
      if (go.dataset.go === 'wait') { autoJoinRoom(token); return; }
      if (go.dataset.go === 'tab') { if (state.tabs.length >= MAX_GAME_TABS) return void toast(t('tabs.max', { n: MAX_GAME_TABS }), 'err'); newGameTab(); {
        const r = (state.rooms.list || []).find((x) => x.token === token);
        if (r && state.stage !== 'game' && String(state.config.general.nickname || '').trim()) { joinStart(r, r.name); whenTab(() => { if (J.hold) doJoin(token); }); } else whenTab(() => joinRoom(token));
        return;
      } }
      joinRoom(token);
    }, true);
    for (const id of ['linkForm', 'topLastRoom', 'lastRoom']) { const n = document.getElementById(id); if (n) n.addEventListener(n.tagName === 'FORM' ? 'submit' : 'click', () => { J.from = n; }, true); }
  }
  document.addEventListener('DOMContentLoaded', init);

  window.HX = { profile, panelTitle, side, sideSearch, goSec, sideCounts: counts, pvKind, paintSide, hostSize, hostCount, on, layout, el, btn, svg, win, say, startShown, startLeave, keyAccepted, putWaves, row, select, roomButtons, waiting, joinStart, joinAgain, joinEnd, joinView, reveal, fullRoom, paintMusic, schedule, get holding() { return J.hold; } };
})();
