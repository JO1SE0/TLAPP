/*
 * La interfaz de Haxtral: entrar, la barra que se llena, la cortina, sala llena,
 * los filtros que se mudan de lugar, el perfil, y las ventanas del juego.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const SRC = path.resolve(__dirname, '../../src');

function loadMain(file) {
  const orig = Module._load;
  Module._load = function (r) { return r === 'electron' ? { app: { getPath: () => require('os').tmpdir(), isPackaged: false, getVersion: () => '0' } } : orig.apply(this, arguments); };
  try { return require(path.join(SRC, 'main', file)); } finally { Module._load = orig; }
}

module.exports = async function run(check, browser, { page, fixture, mock, tidy }) {
  // La configuración vieja pasa a la interfaz nueva una sola vez.
  const store = loadMain('store.js');
  check('interfaz: Haxtral viene de fábrica', store.DEFAULTS.appearance.layout === 'haxtral' && store.DEFAULTS.appearance.sparks === false && store.DEFAULTS.version === 40);

  const open = async (size) => {
    const p = await browser.newPage({ viewport: size || { width: 1280, height: 800 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript({ content: fixture + ';window.__H.cfg.appearance.layout="haxtral";' + mock + tidy });
    await p.goto(page); await p.waitForTimeout(1400);
    return { p, errs };
  };

  {
    const { p, errs } = await open();
    const st = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = document.querySelector('#splash'); if (s) s.remove();
      const sign = !!document.querySelector('#startForm .hxsg .aulogo') && document.querySelector('.hxsg__t').textContent === 'Haxtral';
      document.querySelector('#startForm').requestSubmit();
      await w(300); const out = !!document.querySelector('.hxgo');
      await w(1500);
      return { sign, out, gone: document.querySelector('#startScreen').hidden && !document.querySelector('.hxgo, .hxsg') };
    });
    check('entrada: logo y nombre, «Dale» y no queda nada', st.sign && st.out && st.gone, JSON.stringify(st));

    const j = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), rd = document.documentElement.dataset;
      joinRoom('t0'); await w(120); const br = document.querySelector('.browser'); br.scrollTop = 20; br.scrollLeft = 20;
      const a = { quieta: !br.scrollTop && !br.scrollLeft, bar: !!document.querySelector('.hxjoin'), mid: !!document.querySelector('.hxjoin--mid'), list: rd.stage !== 'game', st: state.stage, start: document.querySelector('#startScreen').hidden };
      handleViewEvent('connecting'); await w(60); a.step = document.querySelector('.hxjoin').dataset.step;
      handleViewEvent('game'); await w(60); a.curtain = !!document.querySelector('.hxcurtain'); await w(1100);
      a.end = rd.stage === 'game' && !document.querySelector('.hxjoin,.hxveil,.hxcurtain') && !HX.holding;
      { const g = document.createElement('canvas').getContext('webgl'); let n = 0; if (g) { const P = Object.getPrototypeOf(g), d = P.drawArrays; P.drawArrays = function () { n++; return d.apply(this, arguments); }; await w(400); P.drawArrays = d; } a.gl = n; }
      a.anim = document.getAnimations().filter((x) => x.playState === 'running').length;
      return a;
    });
    check('entrar: se llena el renglón, cortina corta y a la cancha', j.quieta && j.bar && j.mid && j.list && j.st === 'game' && j.start && j.step === '1' && j.curtain && j.end, JSON.stringify(j));
    check('adentro de la sala no queda nada moviéndose', j.anim === 0, `${j.anim} animaciones`);
    check('jugando no se dibuja ni el fondo ni los títulos', j.gl === 0, `${j.gl} dibujos`);

    const l = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      onGameView('roomlist'); await w(50);
      joinRoom('zz9'); await w(500); const mid = !!document.querySelector('.hxjoin--mid'), name = document.querySelector('.hxjoin__name').textContent;
      document.querySelector('.hxjoin__x').click(); await w(60);
      const cancel = state.stage === 'browser' && !document.querySelector('.hxjoin,.hxveil') && document.documentElement.dataset.stage === 'browser';
      joinRoom('t0'); await w(120); handleViewEvent('disconnected'); await w(80); const cut = document.documentElement.dataset.over === 'disconnected' && getComputedStyle(document.getElementById('browser')).display !== 'none' && !document.querySelector('.hxjoin,.hxcurtain');
      onGameView('roomlist'); await w(50);
      joinRoom('t4'); await w(60); const full = !!document.querySelector('.hxwin') && state.stage === 'browser';
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await w(30);
      return { mid, name, cancel, cut, full, closed: !document.querySelector('.hxwin') };
    });
    check('entrar por link: barra al medio, y Cancelar vuelve', l.mid && l.name === 'Sala por link' && l.cancel, JSON.stringify(l));
    check('entrar: si la sala corta, se ve el cartel enseguida', l.cut);
    check('sala llena: avisa y se cierra con Esc', l.full && l.closed, JSON.stringify(l));

    const f = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), par = (q) => document.querySelector(q).parentElement.className;
      const a = [par('#hideLocked'), par('#roomSort'), par('#toasts')];
      state.config.appearance.layout = 'classic'; applyConfig(state.config); await w(60);
      const b = [par('#hideLocked'), par('#roomSort'), document.querySelector('#toasts').parentElement === document.body];
      state.config.appearance.layout = 'haxtral'; applyConfig(state.config); await w(60);
      return { a, b, c: [par('#hideLocked'), par('#roomSort')] };
    });
    check('filtros: van al panel y vuelven a su barra con otra interfaz', f.a[0] === 'hxpop' && f.a[2] === 'notestack' && f.b[0] === 'rtoolbar' && f.b[1] === 'rtoolbar' && f.c[0] === 'hxpop', JSON.stringify(f));

    const v = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), seen = (q) => { const e = document.querySelector(q); return !!(e && e.offsetWidth); };
      const o = { musica: seen('.hxmus'), pest: seen('#gameTabs') };
      setView('aspecto'); document.querySelector('[data-go=cancha]').click(); await w(200); o.pv = seen('#pv'); o.off = !seen('.hxmus') && !seen('#gameTabs') && !seen('#linkForm');
      setView('hostear'); await w(200); o.sinPv = !seen('#pv'); o.host = seen('.hxsizes') && seen('#hostGo');
      setView('play'); document.querySelector('#rail .profcard').click(); await w(300); o.perfil = seen('.hxj') && document.documentElement.dataset.profile === '1'; closeProfile();
      return o;
    });
    check('música y pestañas sólo en Salas; vista previa sólo en Personalización', v.musica && v.pest && v.pv && v.off && v.sinPv && v.host && v.perfil, JSON.stringify(v));
    const ad = await p.evaluate(async (src) => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), q = (s) => document.querySelector(`.adm ${s}`), all = (s) => [...document.querySelectorAll(`.adm ${s}`)], real = window.tvm, fake = eval(`(${src})`)();
      Object.defineProperty(window, 'tvm', { value: new Proxy(real, { get: (x, k) => (k === 'admin' ? fake : x[k]) }), configurable: true, writable: true }); const o = {};
      window.TLCaptain.open(); await w(400);
      o.inicio = all('.bars > div').length === 21 && /Entreno/.test(q('.hero').textContent); o.texto = true;
      for (const b of all('.items button').map((x, i) => i)) { all('.items button')[b].click(); await w(60); if (/\[object|undefined|NaN/.test(q('.cont').textContent)) o.texto = `pantalla ${b}`; }
      all('.items button')[1].click(); await w(60); o.html = !q('.fila b b');
      const s = q('#admBus'); s.value = 'a3c1'; s.dispatchEvent(new Event('input')); o.busca = all('button.fila:not([hidden])').map((x) => x.querySelector('b').textContent).join() === 'Mati,Santi';
      q('button.fila:not([hidden])').click(); await w(80); o.ficha = /181\.48\.x\.x/.test(q('.ficha').textContent) && /Windows 11/.test(q('.ficha').textContent) && !/undefined|object/.test(q('.ficha').textContent);
      all('.items button')[3].click(); await w(60); q('.pasos div:nth-child(2) .btn:last-child').click(); q('form').requestSubmit(); await w(80);
      const c = window.__calls.pop(); o.prueba = c.type === 'addTrial' && c.minutes === 1560 && /^Prueba \d{4}$/.test(c.name) && !!q('.key'); document.querySelector('.adm .dlg .btn:last-child').click();
      all('.cabp .fil button')[1].click(); await w(60); q('#admNom').value = 'Zulma'; q('#admNom').dispatchEvent(new Event('input')); q('form').requestSubmit(); await w(80);
      const d = window.__calls.pop(); o.fija = d.type === 'addUser' && d.name === 'Zulma';
      for (let i = 0; i < 2; i += 1) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await w(60); o.cierra = !document.querySelector('.adm') && !document.documentElement.dataset.admin;
      window.tvm = real; return o;
    }, require('./mock-admin.js').toString());
    check('panel del admin: datos, buscador, ficha con PC e IP, y claves de prueba y permanentes', Object.values(ad).every((x) => x === true), JSON.stringify(ad));
    const lay = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), was = [state.gameView, state.stage];
      state.gameView = 'game'; setStage('game'); await w(120);
      const n = [...document.querySelectorAll('.aulogo, .aufx, .aushape, .aubg')].filter((x) => x.offsetWidth).length, shown = [...document.querySelectorAll('.aubg')].every((x) => x.hidden);
      state.gameView = was[0]; setStage('browser'); await w(200);
      return { n, shown, back: !!document.querySelector('.topbar .aulogo').offsetWidth };
    });
    check('jugando no queda ninguna capa animada encima de la cancha', lay.n === 0 && lay.shown && lay.back, JSON.stringify(lay));
    const unnamed = await p.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.title || e.textContent || '').trim()).map((e) => e.className));
    check('interfaz: botones con nombre', unnamed.length === 0, unnamed.join(', '));
    check('interfaz sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  // Dos interfaces, y pasar de una a la otra no deja nada roto
  {
    const { p, errs } = await open({ width: 1920, height: 1080 });
    const r = await p.evaluate(async () => {
      const w = (ms) => new Promise((x) => setTimeout(x, ms)), $q = (q) => document.querySelector(q), rect = (q) => $q(q).getBoundingClientRect(), o = {};
      const s = $q('#splash'); if (s) s.remove(); $q('#startForm').requestSubmit(); await w(1500);
      const lay = async (l) => { state.config.appearance.layout = l; applyConfig(state.config); await w(150); };
      // Las ventanas y las páginas tienen que verse igual con las dos.
      const look = async () => {
        const out = {}, css = (q) => { const e = $q(q), c = getComputedStyle(e); return [c.backgroundColor, c.backgroundImage.length, c.borderRadius, c.fontSize, c.color, c.display].join(); };
        openProfile(); await w(80); out.perfil = css('#profileModal .profile__card'); closeProfile();
        $q('#actCreate').click(); await w(80); out.crear = css('#createModal .modal__card'); document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
        for (const v of ['aspecto', 'ajustes', 'hostear', 'replays']) { setView(v); await w(80); out[v] = css('#panel .panel__card'); }
        out.titulo = css('.hxptitle'); setView('play'); toast('Aviso ' + Math.random(), 'ok', { label: 'Ver', run() {} }); await w(40); out.aviso = css('.toast'); document.querySelectorAll('.toast').forEach((t) => t.remove());
        return JSON.stringify(out);
      };
      const a = await look(); await lay('classic'); const b = await look(); o.igual = a === b; if (!o.igual) o.dif = [a, b];
      const l = rect('.browser__shell'), rail = rect('#rail');
      o.ancho = l.left <= rail.right + 2 && innerWidth - l.right < 4;
      const items = [...document.querySelectorAll('#rail .railitem')].filter((e) => e.offsetHeight).map((e) => e.getBoundingClientRect());
      o.menu = items.length >= 5 && items[0].top - rect('#profCard').bottom < 30 && items.every((e, i) => !i || e.top - items[i - 1].bottom < 12);
      window.dispatchEvent(new CustomEvent('tl:track', { detail: { playing: true, title: 'Tema', artist: 'Alguien', name: 'x' } })); await w(500);
      const np = rect('#nowPlaying'); o.musica = np.height > 60 && np.right <= rail.right && np.top > items[items.length - 1].bottom;
      o.filtros = $q('#hideLocked').parentElement.className === 'rtoolbar' && !$q('.hxmus').offsetHeight;
      await lay('haxtral'); o.vuelve = $q('.hxmus').offsetHeight > 0 && !$q('#nowPlaying').offsetHeight && (await look()) === a;
      await lay('dock'); o.vieja = document.documentElement.dataset.layout === 'haxtral';
      o.tarjetas = [...document.querySelectorAll('#layoutCards [data-lay]')].map((e) => e.dataset.lay).join();
      return o;
    });
    check('interfaces: quedan dos, y una guardada de antes pasa a Haxtral', r.tarjetas === 'haxtral,classic' && r.vieja, JSON.stringify(r));
    check('interfaces: ventanas y páginas iguales en las dos', r.igual && r.vuelve, JSON.stringify(r));
    check('clásica: sin huecos (lista a lo ancho, menú junto, música al pie)', r.ancho && r.menu && r.musica && r.filtros, JSON.stringify(r));
    check('cambiar de interfaz sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  // Personalización y Configuración: índice, sección y vista previa
  {
    const { p, errs } = await open({ width: 1920, height: 1080 });
    const r = await p.evaluate(async () => {
      const w = (ms) => new Promise((x) => setTimeout(x, ms)), $q = (q) => document.querySelector(q), o = {};
      document.querySelector('#startForm').requestSubmit(); await w(1500);
      setView('aspecto'); await w(300);
      o.ancho = $q('.page[data-page=aspecto] .page__inner').getBoundingClientRect().width;
      goToSection('aspecto', 'trazos'); await w(400);
      o.marca = [...document.querySelectorAll('.hxs.is-on')].map((e) => e.dataset.part).join(); o.linea = !!$q('[data-sec=trazos] .row').offsetHeight;
      const star = $q('[data-sec=trazos] .favstar'); star.click();
$q('.hxq__b[data-mode=fav]').click(); await w(200);
      const cards = [...document.querySelectorAll('.hxlist .hxt')], row = star.closest('.row');
      o.fav = cards.length === 1 && ![...document.querySelectorAll('.page[data-page=aspecto] .sec')].some((e) => e.offsetHeight) && $q('.hxq__b[data-mode=fav] i').textContent === '1' && !!cards[0].querySelector('small').textContent;
      cards[0].click(); await w(400); const rr = row.getBoundingClientRect(); o.lleva = rr.height > 0 && rr.top > 100 && rr.bottom < innerHeight && row.classList.contains('is-flash') && !$q('.hxlist');
      o.titulos = parseFloat(getComputedStyle($q('.hxcat h2')).fontSize) > 1.2 * parseFloat(getComputedStyle($q('[data-sec=trazos] .sec__title')).fontSize) && $q('.hxcat h2').textContent === 'Cancha';
      star.click();
      $q('.hxg__b[data-go=fichas]').click(); await w(200);
      const a = $q('.page[data-page=aspecto]').getBoundingClientRect(), b = $q('#pvCanvas').getBoundingClientRect();
      o.pv = b.left >= a.right - 20 && b.width > 300 && [...document.querySelectorAll('#pv figcaption')].every((c) => c.getBoundingClientRect().top >= c.previousElementSibling.getBoundingClientRect().bottom - 1);
      const i = $q('#settingsSearch'); i.value = 'color'; i.dispatchEvent(new Event('input', { bubbles: true })); await w(200); o.busca = !$q('#pv').offsetHeight && document.querySelectorAll('.pnav__i').length > 3;
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); await w(100);
      goToSection('ajustes', 'teclas'); await w(300); o.teclas = state.view === 'aspecto' && !!$q('.kbd__plate').offsetHeight && $q('.hxcat h2').textContent === 'Controles';
      o.repite = !document.querySelector('.panel .launch');
      return o;
    });
    check('ajustes: ancho cómodo, sin estirar', r.ancho > 500 && r.ancho < 860, String(r.ancho));
    check('ajustes: el índice lleva a cada sección y la marca', r.marca === 'trazos' && r.linea && r.teclas && r.repite, JSON.stringify(r));
    check('ajustes: Favoritos muestra los títulos, y al tocar uno te lleva', r.fav && r.lleva && r.titulos, JSON.stringify(r));
    check('ajustes: vista previa al costado y con el texto aparte', r.pv && r.busca, JSON.stringify(r));
    check('ajustes sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  // El teclado: elegir, tocar, apretar, no quedarse sin teclas
  {
    const { p, errs } = await open({ width: 1920, height: 1080 });
    await p.evaluate(async () => { const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); await new Promise((r) => setTimeout(r, 1500)); goToSection('aspecto', 'teclas'); });
    await p.waitForTimeout(500);
    const cap = (c) => `.kc[data-code="${c}"]`, act = (c) => p.evaluate((x) => (activeKeys()[x] || ''), c);
    const r = {};
    r.dib = await p.evaluate(() => { const b = [...document.querySelectorAll('.kc')].map((e) => ({ c: e.dataset.code, r: e.getBoundingClientRect() })); const pl = document.querySelector('.kbd__plate').getBoundingClientRect(); let pisa = 0; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const x = b[i].r, y = b[j].r; if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) pisa++; } return { n: b.length, pisa, fuera: b.filter((k) => k.r.right > pl.right || k.r.bottom > pl.bottom || k.r.width < 20).length, rep: b.length - new Set(b.map((k) => k.c)).size }; });
    await p.click('.ka--kick'); await p.click(cap('KeyJ')); await p.waitForTimeout(150); r.clic = await act('KeyJ');
    await p.keyboard.press('KeyK'); await p.waitForTimeout(150); r.apretar = await act('KeyK'); r.suelta = await p.evaluate(() => !document.querySelector('.ka.is-on'));
    await p.click(cap('KeyG')); await p.waitForTimeout(150); await p.click('.kbd__menu .ka--chat'); await p.waitForTimeout(150); r.menu = await act('KeyG');
    await p.click(cap('KeyG')); await p.click('.kbd__opt--no'); await p.waitForTimeout(150); r.libre = await act('KeyG');
    await p.evaluate(async () => { undoLast = 0; await HXKeys.assign('KeyH', 'Up'); const con = activeKeys().KeyH; await undoLastChange(); window.__des = [con, activeKeys().KeyH || '', activeKeys().KeyK]; }); r.deshacer = (await p.evaluate(() => window.__des)).join();
    await p.evaluate(() => patchConfig({ keys: { __replace: { KeyW: 'Up', KeyS: 'Down', KeyA: 'Left', KeyD: 'Right', Space: 'Kick' } } })); await p.evaluate(() => renderKeys());
    await p.evaluate(() => HXKeys.assign('Space', null)); r.ultima = await act('Space');
    await p.evaluate(() => HXKeys.assign('F3', 'Kick')); r.app = await act('F3');
    r.sinRecarga = await p.evaluate(() => !reloadPending);
    check('teclado: dibujado entero, sin pisarse ni repetirse', r.dib.n > 95 && !r.dib.pisa && !r.dib.fuera && !r.dib.rep, JSON.stringify(r.dib));
    check('teclado: se asigna tocando, apretando o desde la tecla', r.clic === 'Kick' && r.apretar === 'Kick' && r.suelta && r.menu === 'ToggleChat' && r.libre === '' && r.deshacer === 'Up,,Kick', JSON.stringify(r));
    check('teclado: no te deja sin teclas ni pisa las de la app, y no recarga la sala', r.ultima === 'Kick' && r.app === '' && r.sinRecarga, JSON.stringify(r));
    // Tab adentro de una ventana, limpiar filtros y nombres para lectores
    const a = await p.evaluate(async () => { const w = (ms) => new Promise((x) => setTimeout(x, ms)), o = {}; await w(100);
      o.sinNombre = [...document.querySelectorAll('.panel .row__ctl :is(select, [role="switch"], input[type="range"], input[type="color"])')].filter((e) => !e.getAttribute('aria-label') && !(e.labels && e.labels.length) && !e.getAttribute('title') && !e.textContent.trim()).map((e) => e.id || e.className);
      setView('play'); const q = document.querySelector('#roomSearch'); q.value = 'zzzz'; q.dispatchEvent(new Event('input', { bubbles: true })); await w(400); const b = document.querySelector('#roomList .empty__actions button, .rpanel .empty__actions button'); o.boton = !!b; if (b) b.click(); await w(300); o.limpio = q.value === '' && document.querySelectorAll('.rrow').length > 5;
      document.querySelector('#actCreate').click(); await w(200); return o; });
    for (let i = 0; i < 12; i++) await p.keyboard.press('Tab');
    a.tab = await p.evaluate(() => !!document.activeElement.closest('#createModal'));
    check('accesible: controles con nombre y el Tab no se escapa de la ventana', a.sinNombre.length === 0 && a.tab, JSON.stringify(a));
    check('salas: sin resultados se limpia de un toque', a.boton && a.limpio, JSON.stringify(a));
    check('teclado sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  // Entrar: nada del HaxBall sin estilo en el medio, y «Otra pestaña» igual. Escape sale de todo. Una parte por vez.
  {
    const { p, errs } = await open({ width: 1366, height: 768 });
    const r = await p.evaluate(async () => {
      const w = (ms) => new Promise((x) => setTimeout(x, ms)), rd = document.documentElement.dataset, o = {}, esc = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); await w(1500);
      const tapado = () => rd.stage !== 'game' && !!document.querySelector('.hxjoin') && HX.holding;
      joinRoom('t0'); await w(100); const pasos = [];
      for (const k of ['loading', 'dialog', 'loading', 'roomlist', 'dialog', 'connecting']) { handleViewEvent(k); await w(60); pasos.push(tapado()); }
      state.themed = true; await w(900); pasos.push(tapado()); o.entrar = pasos.join();
      esc(); await w(60); o.escEntrar = !HX.holding && state.stage === 'browser' && !document.querySelector('.hxjoin,.hxveil');
      joinRoom('t0'); await w(100); handleViewEvent('dialog'); await w(850); o.captcha = rd.over === 'dialog' && rd.stage === 'browser' && !document.querySelector('.hxjoin'); onGameView('roomlist'); await w(60);
      HX.select('t0'); state.selected = 't0'; await w(50); const b = document.querySelector('.rrow[data-token="t0"] [data-go="tab"]'); if (b) b.click(); await w(20); o.pestana = !!b && tapado();
      cancelConnecting(); await w(80);
      const cierra = [];
      setView('ajustes'); await w(80); document.querySelector('#settingsSearch').focus(); esc(); cierra.push(state.view);
      setView('aspecto'); await w(80); document.querySelector('.page.is-active select, .page.is-active button').focus(); esc(); cierra.push(state.view);
      setView('replays'); await w(80); if (document.activeElement) document.activeElement.blur(); esc(); cierra.push(state.view);
      openProfile(); await w(80); esc(); cierra.push(state.profileOpen ? 'no' : 'play'); openCreateModal(); await w(80); esc(); cierra.push(document.querySelector('#createModal').hidden ? 'play' : 'no');
      o.cierra = cierra.join();
      goToSection('aspecto', 'detalles'); await w(500); const ve = () => [...document.querySelectorAll('.page.is-active .sec')].filter((x) => x.offsetHeight).map((x) => x.dataset.sec).join();
      o.una = ve(); document.querySelector('.hxnext').click(); await w(500); o.sigue = ve();
      const row = [...document.querySelectorAll('.page.is-active .sec[data-sec="animaciones"] .row')].find((x) => x.offsetHeight && x.querySelector('.row__desc')), d = row.querySelector('.row__desc');
      const antes = getComputedStyle(d).opacity; row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await w(350); o.explica = antes + getComputedStyle(d).opacity;
      o.scroll = document.querySelector('#panel .panel__card').scrollTop + document.querySelector('#panel .panel__card').scrollLeft;
      return o;
    });
    check('entrar: el «Loading» de HaxBall no se ve, el captcha sí', r.entrar === 'true,true,true,true,true,true,true' && r.captcha, JSON.stringify(r));
    check('entrar en otra pestaña: tapado desde el primer clic', r.pestana, JSON.stringify(r));
    check('escape: cierra todo, estés donde estés', r.escEntrar && r.cierra === 'play,play,play,play,play', JSON.stringify(r));
    check('ajustes: una parte por vez, con la explicación al pasar', r.una === 'detalles' && r.sigue === 'animaciones' && r.explica === '01' && !r.scroll, JSON.stringify(r));
    check('entrar y ajustes sin errores', !errs.length, errs.join(' | '));
    await p.close();
  }

  // Música: la ficha, la onda del archivo, elegir dónde, volar desde la lista y no gastar nada en la sala
  {
    const { p, errs } = await open({ width: 1366, height: 768 });
    const r = await p.evaluate(async () => {
      const w = (ms) => new Promise((x) => setTimeout(x, ms)), o = {};
      const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); await w(1400);
      // Un tema de mentira: 20 s con un golpe por medio segundo, y un reproductor que se deja mirar.
      const SR = 8000, D = 20, N = SR * D, b = new Uint8Array(44 + N * 2), v = new DataView(b.buffer), W = (at, t) => { for (let i = 0; i < t.length; i++) v.setUint8(at + i, t.charCodeAt(i)); };
      W(0, 'RIFF'); v.setUint32(4, 36 + N * 2, true); W(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); W(36, 'data'); v.setUint32(40, N * 2, true);
      for (let i = 0; i < N; i++) { const t = i / SR, q = t % 0.5; v.setInt16(44 + i * 2, Math.sin(377 * q) * Math.exp(-q * 14) * (t > 10 ? 30000 : 6000), true); }
      window.__BYTES = () => b;
      const T = [['a.mp3', 'Vámonos', 'ASAN'], ['b.mp3', 'Goteo', 'Duki'], ['c.mp3', 'Mi tema', '', true]].map(([name, title, artist, user]) => ({ name, title, artist, user: !!user }));
      const F = { i: 0, cur: 0, playing: true, enabled: true, spotify: null, tracks: T, get now() { return T[this.i]; }, get upNext() { return T[(this.i + 1) % 3]; }, time() { return { cur: this.cur, dur: D }; }, seek(f) { this.cur = f * D; }, playName(n) { this.i = T.findIndex((t) => t.name === n); this.cur = 0; return true; }, next() { this.i = (this.i + 1) % 3; }, prev() {}, toggle() {}, setInGame() {}, setInGameMusic() {}, configure() {}, setLists() {}, spotifyRefresh() {}, hold() {}, start() {}, reload() {} };
      window.TLMusic = F; setView('musica'); await w(1500);
      const pinta = (q) => { const c = document.querySelector(q), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
      const e = pulse.cache.get('a.mp3'); o.onda = !!e && e.wave.length > 100 && e.wave[Math.floor(e.wave.length * 0.8)] > 2 * e.wave[Math.floor(e.wave.length * 0.2)]; o.dibujo = pinta('.hxmwave') > 300 && pinta('.hxmring') > 100;
      F.cur = 12.45; await w(80); F.cur = 12.56; await w(40); o.patea = document.querySelector('#musCover').classList.contains('is-kick');
      const bar = document.querySelector('#musBar'), q = bar.getBoundingClientRect(), pe = (t, x) => bar.dispatchEvent(new PointerEvent(t, { clientX: q.left + q.width * x, clientY: q.top + 9, pointerId: 1, bubbles: true }));
      bar.setPointerCapture = () => {}; pe('pointermove', 0.25); o.cartel = document.querySelector('.hxwt').textContent; pe('pointerdown', 0.25); pe('pointermove', 0.5); await w(50); o.antes = F.cur > 12; pe('pointerup', 0.5); await w(60); o.salto = Math.abs(F.cur - 10) < 0.2; const wb = document.querySelector('.hxwb').getBoundingClientRect(); o.pelota = Math.abs(wb.left + wb.width / 2 - q.left - q.width / 2) < 3;
      document.querySelectorAll('.mus__row')[1].click(); await w(60); o.vuela = !!document.querySelector('.hxfd--fly'); await w(1100); const c = document.querySelector('#musCover'); o.llega = !document.querySelector('.hxfd--fly') && !document.querySelector('.is-ghost') && c.dataset.av === 'G' && getComputedStyle(c).opacity === '1' && document.querySelector('#musTitle').textContent === 'Goteo';
      document.querySelector('.hxup').click(); window.dispatchEvent(new Event('tl:track')); await w(900); o.sigue = c.dataset.av === 'MT' && document.querySelectorAll('.mus__cover').length === 1;
      const cfg = document.querySelector('#musSwitches'); o.ajustes = !cfg.offsetHeight; document.querySelector('.hxcfg').click(); o.ajustes = o.ajustes && cfg.offsetHeight > 50;
      let n = 0; const raf = window.requestAnimationFrame; setView('play'); await w(200); window.requestAnimationFrame = (f) => { const de = new Error().stack; if (/musica\.js/.test(de)) n++; else o.otro = de.split('\n')[2]; return raf(f); }; await w(400); window.requestAnimationFrame = raf; o.quieto = n < 3 && getComputedStyle(document.querySelector('.hxcam')).display === 'none'; o.n = n;
      return o;
    });
    check('música: la barra es la onda del tema y la ficha patea en el golpe', r.onda && r.dibujo && r.patea, JSON.stringify(r));
    check('música: arrastrar elige dónde, recién al soltar', r.cartel === '0:05' && r.antes && r.salto && r.pelota, JSON.stringify(r));
    check('música: la ficha vuela de la lista al centro y no queda nada colgado', r.vuela && r.llega && r.sigue && r.ajustes, JSON.stringify(r));
    check('música: cerrada no dibuja nada', r.quieto && !errs.length, JSON.stringify(r) + errs.join(' | '));
    await p.close();
  }

  // Ningún nombre usado sin definir, y la X y el Escape cierran todo
  {
    const u = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'undef.cjs'), SRC], { encoding: 'utf8', env: process.env });
    check('código: nada se usa sin estar definido', u.status === 0, (u.stdout + u.stderr).slice(0, 400));
    const { p, errs } = await open({ width: 1366, height: 768 });
    await p.evaluate(async () => { const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); await new Promise((r) => setTimeout(r, 1500)); });
    const mal = [];
    for (const v of ['musica', 'replays', 'aspecto', 'ajustes', 'hostear', 'informes']) {
      for (const how of ['x', 'esc']) {
        await p.evaluate((q) => setView(q), v); await p.waitForTimeout(120);
        if (how === 'x') await p.click('#panelClose'); else await p.keyboard.press('Escape');
        await p.waitForTimeout(80); if (await p.evaluate(() => state.view) !== 'play') mal.push(v + ' ' + how);
      }
    }
    check('cerrar: la X y el Escape salen de todas las páginas', !mal.length && !errs.length, mal.join(', ') + errs.join(' | '));
    await p.close();
  }

  // Nada se sale ni se corta en ventana chica
  {
    const { p } = await open({ width: 1000, height: 620 });
    const bad = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), out = [];
      const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); await w(1500);
      for (const v of ['play', 'aspecto', 'ajustes', 'hostear', 'musica', 'replays']) {
        setView(v); await w(200);
        for (const e of document.querySelectorAll('button, h1, h2')) { const r = e.getBoundingClientRect(); if (e.offsetParent && r.width && r.right > innerWidth + 1) out.push(`${v}: ${e.id || e.className}`); }
      }
      return out;
    });
    check('ventana chica: nada se sale', bad.length === 0, bad.slice(0, 5).join(' | '));
    await p.close();
  }

  // Las vistas con canchas, auto-entrar en todas y lo del juego encima de Salas
  {
    const { p } = await open({ width: 1366, height: 800 });
    const v = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), o = {};
      const sp = document.querySelector('#splash'); if (sp) sp.remove(); document.querySelector('#startForm').requestSubmit(); await w(1500);
      o.primera = roomViewName() === 'list';
      const base = state.rooms.list[0];
      state.rooms.list = Array.from({ length: 1000 }, (_, i) => ({ ...base, token: 'z' + i, name: 'Sala ' + i, players: i % 12, maxPlayers: 11, distance: i * 7, password: false }));
      for (const k of ['vista', 'fichas', 'radar', 'carteles']) {
        setRoomView(k); renderRooms(); selectRoom('z3'); await w(250);
        const n = document.querySelectorAll('#roomList .hs').length;
        o[k] = n > 3 && n < 120 && !!document.querySelector('#roomList [data-go="join"]') && !!document.querySelector('#roomList [data-go="wait"]');
      }
      selectRoom('z11'); autoJoinRoom('z11'); o.espera = state.autoJoin === 'z11' && !!document.querySelector('.hxwait');
      document.querySelector('.hxwait__x').click(); o.corta = !state.autoJoin && !document.querySelector('.hxwait');
      setRoomView('list'); renderRooms(); await w(60); o.vuelve = !document.querySelector('.hsx') && document.querySelectorAll('.rrow').length > 5; o.llena = !!document.querySelector('.rrow.is-full [data-go="wait"]');
      joinRoom('z3'); await w(80); handleViewEvent('dialog'); await w(800); handleViewEvent('connecting'); await w(80); o.sigue = !!document.querySelector('.hxjoin');
      handleViewEvent('game'); await w(1300); o.sala = document.documentElement.dataset.stage === 'game' && !('over' in document.documentElement.dataset);
      return o;
    });
    check('salas: la lista de siempre primero, y las cuatro vistas nuevas con mil salas', v.primera && v.vista && v.fichas && v.radar && v.carteles && v.vuelve, JSON.stringify(v));
    check('auto-entrar: a la vista en todas, y se corta de un toque', v.espera && v.corta && v.llena, JSON.stringify(v));
    check('captcha: encima de Salas, y después sigue conectando', v.sigue && v.sala, JSON.stringify(v));
    await p.close();
  }

  // Las ventanas del juego
  {
    const win = loadMain('windows-ui.js'), themes = loadMain('themes.js');
    const why = [['Te banearon', 'banned'], ['You were kicked', 'kicked'], ['La sala está llena.', 'full'], ['La sala se cerró.', 'closed'], ['Contraseña incorrecta.', 'bad'], ['Conexión cerrada (1006)', 'net']];
    check('cortes: cada motivo con su cartel', why.every(([t, k]) => win.reasonOf(t) === k), why.map(([t]) => win.reasonOf(t)).join(','));
    const p = await browser.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const css = Object.keys(themes.BUILT_IN).map((id) => win.css(themes.palette(id))).every((c) => c.length > 5000 && !/undefined|NaN/.test(c));
    check('ventanas del juego: colores completos en todos los temas', css);
    await p.setContent(`<style>${win.css(themes.palette('haxtral'))}</style><div class="game-view"><div data-hook="popups"><div class="dialog kick-player-view"><h1 data-hook="title">Echar a Gonza</h1><input data-hook="reason"><button data-hook="ban-btn">Ban: <span data-hook="ban-text">No</span></button><div class="row"><button data-hook="close">Cancelar</button><button data-hook="kick">Echar</button></div></div></div></div>`);
    const k = await p.evaluate(([src, au, bg]) => {
      const x = { exports: {} }, y = { exports: {} }; new Function('module', au)(x); new Function('module', bg)(y); const m = {}; new Function('module', 'require', src)(m, (n) => (/room-bg/.test(n) ? y : x).exports);
      const t = document.querySelector('[data-hook=ban-text]'), log = [];
      document.querySelector('[data-hook=ban-btn]').onclick = () => { t.textContent = t.textContent === 'No' ? 'Sí' : 'No'; };
      document.querySelector('[data-hook=kick]').onclick = () => log.push(t.textContent + ':' + document.querySelector('[data-hook=reason]').value);
      m.exports.decorate(document); m.exports.decorate(document);
      const arts = document.querySelectorAll('.hxg-art').length;
      document.querySelector('.hxg-chips button').click();
      document.querySelector('.hxg-two .hxg-ban').click(); document.querySelector('.hxg-two .hxg-main').click();
      return { log, arts, title: document.querySelector('h1').textContent };
    }, ['windows-ui.js', 'aura.js', 'room-bg.js'].map((n) => fs.readFileSync(path.join(SRC, 'main', n), 'utf8')));
    check('sacar a un jugador: Banear y Kickear hacen lo suyo', k.log[0] === 'Sí:Inactivo' && k.log[1] === 'No:Inactivo' && k.arts === 1 && k.title === 'Sacar a Gonza', JSON.stringify(k));
    const l = await p.evaluate(async ([src, au, bg]) => {
      const x = { exports: {} }, y = { exports: {} }; new Function('module', au)(x); new Function('module', bg)(y); const m = {}; new Function('module', 'require', src)(m, (n) => (/room-bg/.test(n) ? y : x).exports);
      document.body.innerHTML = '<div class="game-view"><div class="top-section"><div class="room-view"><div class="container"><div class="controls"><button data-hook="start-btn"></button><button data-hook="stop-btn" hidden></button></div></div></div></div></div>';
      const g = document.querySelector('.game-view'), stop = document.querySelector('[data-hook=stop-btn]'), run = () => m.exports.roomStage(document);
      const wait = () => new Promise((r) => setTimeout(r, 120));
      run(); const a = g.classList.contains('hxg-lobby') && document.querySelectorAll('.hxg-stage').length === 1;
      stop.hidden = false; await Promise.resolve(); const b = !g.classList.contains('hxg-lobby') && !!document.querySelector('.container.hxg-live');
      stop.hidden = true; await Promise.resolve(); const stage = document.querySelector('.hxg-stage'); document.querySelector('.room-view').remove(); run(); const c = !g.classList.contains('hxg-lobby');
      // Abrir el menú en pleno partido no arma ni un lienzo; en la sala se reusa el mismo fondo.
      const open = async (live) => { const t = document.querySelector('.top-section'); t.innerHTML = `<div class="room-view"><div class="container"><h1>Sala</h1><div class="controls"><button data-hook="stop-btn" ${live ? '' : 'hidden'}></button></div></div></div>`; run(); await wait(); run(); };
      await open(true); const d = !document.querySelector('.room-view canvas'); await open(false); const e = document.querySelector('.hxg-stage') === stage && !!stage;
      // Como hace HaxBall: saca y vuelve a poner el MISMO menú, y avisa sólo con la clase. El fondo entra solo, sin esperar ningún repaso.
      const top = document.querySelector('.top-section'), view = document.querySelector('.room-view'), sb = view.querySelector('[data-hook=stop-btn]'), tick = () => new Promise((r) => setTimeout(r, 30)); let f = true;
      g.classList.add('showing-room-view'); await tick();
      for (let i = 0; i < 6; i++) { g.classList.remove('showing-room-view'); view.remove(); await tick(); if (document.querySelector('.hxg-stage') || g.classList.contains('hxg-lobby')) f = false; g.classList.add('showing-room-view'); top.append(view); sb.hidden = !(i % 2); await tick(); sb.hidden = true; await tick(); if (!document.querySelector('.room-view .hxg-stage') || !g.classList.contains('hxg-lobby')) f = false; }
      // Con el botón «Menú» de HaxBall: reabrirlo en pleno partido no muestra ni un cuadro del fondo de antes, aunque «Parar» todavía no se haya enterado.
      const bar = document.createElement('div'); bar.className = 'buttons'; bar.innerHTML = '<button data-hook="menu"></button>'; g.append(bar); const mb = bar.firstChild; mb.disabled = true; top.innerHTML = '<div class="room-view"><div class="container"><h1>Sala</h1><div class="controls"><button data-hook="stop-btn" hidden></button></div></div></div>'; run(); const v2 = document.querySelector('.room-view'), lob = !!v2.querySelector('.hxg-stage');
      g.classList.remove('showing-room-view'); v2.remove(); mb.disabled = false; await tick(); top.append(v2); g.classList.add('showing-room-view'); await Promise.resolve(); const h = lob && !v2.querySelector('.hxg-stage') && v2.classList.contains('hxg-live');
      // El fondo de fábrica es un dibujo quieto: un lienzo solo, pintado, que no vuelve a cambiar.
      mb.disabled = true; await tick(); run(); await wait(); const cv = document.querySelectorAll('.hxg-stage canvas'), px = () => cv[0].getContext('2d').getImageData(4, 4, 1, 1).data.join(), p0 = cv.length && px(), o0 = cv[0]; await wait(); const i = cv.length === 1 && px() === p0 && !/^0,0,0/.test(p0) && document.querySelector('.hxg-stage canvas') === o0 && document.getAnimations().filter((q) => q.effect.target.closest && q.effect.target.closest('.hxg-stage, .hxg-logo') && q.effect.getTiming().iterations === Infinity).length === 0;
      return { a, b, c, d, e, f, h, i };
    }, ['windows-ui.js', 'aura.js', 'room-bg.js'].map((n) => fs.readFileSync(path.join(SRC, 'main', n), 'utf8')));
    check('menú de la sala: el fondo y el logo sólo mientras no hay partido, y vuelven al pararlo', l.a && l.b && l.c && l.d && l.e && l.f && l.h && l.i, JSON.stringify(l));
    check('ventanas del juego sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }
};
