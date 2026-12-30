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
  check('interfaz: Haxtral viene de fábrica', store.DEFAULTS.appearance.layout === 'haxtral' && store.DEFAULTS.appearance.sparks === false && store.DEFAULTS.version === 37);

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
      const waves = document.querySelectorAll('#startScreen .hxwave').length;
      document.querySelector('#startForm').requestSubmit();
      await w(80); const out = !!document.querySelector('.hxout');
      await w(1500);
      return { waves, out, gone: document.querySelector('#startScreen').hidden && !document.querySelector('.hxout') };
    });
    check('entrada: olas, «Dale» y no queda nada', st.waves === 3 && st.out && st.gone, JSON.stringify(st));

    const j = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), rd = document.documentElement.dataset;
      joinRoom('t0'); await w(120); const br = document.querySelector('.browser'); br.scrollTop = 20; br.scrollLeft = 20;
      const a = { quieta: !br.scrollTop && !br.scrollLeft, bar: !!document.querySelector('.hxjoin'), mid: !!document.querySelector('.hxjoin--mid'), list: rd.stage !== 'game', st: state.stage, start: document.querySelector('#startScreen').hidden };
      handleViewEvent('connecting'); await w(60); a.step = document.querySelector('.hxjoin').dataset.step;
      handleViewEvent('game'); await w(60); a.curtain = !!document.querySelector('.hxcurtain'); await w(1100);
      a.end = rd.stage === 'game' && !document.querySelector('.hxjoin,.hxveil,.hxcurtain') && !HX.holding;
      a.anim = document.getAnimations().filter((x) => x.playState === 'running').length;
      return a;
    });
    check('entrar: se llena el renglón, cortina corta y a la cancha', j.quieta && j.bar && !j.mid && j.list && j.st === 'game' && j.start && j.step === '1' && j.curtain && j.end, JSON.stringify(j));
    check('adentro de la sala no queda nada moviéndose', j.anim === 0, `${j.anim} animaciones`);

    const l = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      onGameView('roomlist'); await w(50);
      joinRoom('zz9'); await w(500); const mid = !!document.querySelector('.hxjoin--mid'), name = document.querySelector('.hxjoin__name').textContent;
      document.querySelector('.hxjoin__x').click(); await w(60);
      const cancel = state.stage === 'browser' && !document.querySelector('.hxjoin,.hxveil') && document.documentElement.dataset.stage === 'browser';
      joinRoom('t0'); await w(120); handleViewEvent('disconnected'); await w(80); const cut = document.documentElement.dataset.stage === 'game' && !document.querySelector('.hxjoin,.hxcurtain');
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
    check('filtros: van al panel y vuelven a su barra con otra interfaz', f.a[0] === 'hxpop' && f.a[2] === 'notestack' && f.b[0] === 'rtoolbar' && f.b[1] === 'rtoolbar' && f.b[2] && f.c[0] === 'hxpop', JSON.stringify(f));

    const v = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), seen = (q) => { const e = document.querySelector(q); return !!(e && e.offsetWidth); };
      const o = { musica: seen('.hxmus'), pest: seen('#gameTabs') };
      setView('aspecto'); document.querySelector('[data-go=cancha]').click(); await w(200); o.pv = seen('#pv'); o.off = !seen('.hxmus') && !seen('#gameTabs') && !seen('#linkForm');
      setView('hostear'); await w(200); o.sinPv = !seen('#pv'); o.host = seen('.hxsizes') && seen('#hostGo');
      setView('play'); document.querySelector('#rail .profcard').click(); await w(300); o.perfil = seen('.hxshirt'); closeProfile();
      return o;
    });
    check('música y pestañas sólo en Salas; vista previa sólo en Personalización', v.musica && v.pest && v.pv && v.off && v.sinPv && v.host && v.perfil, JSON.stringify(v));
    const unnamed = await p.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.title || e.textContent || '').trim()).map((e) => e.className));
    check('interfaz: botones con nombre', unnamed.length === 0, unnamed.join(', '));
    check('interfaz sin errores', errs.length === 0, errs.join(' | '));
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
      o.marca = [...document.querySelectorAll('.hxn.is-on')].map((e) => e.dataset.sec).join(); o.linea = !!$q('[data-sec=trazos] .row').offsetHeight;
      const star = $q('[data-sec=trazos] .favstar'); star.click();
      $q('.hxn[data-mode=fav]').click(); await w(200);
      const vis = [...document.querySelectorAll('.page[data-page=aspecto] .sec .row')].filter((e) => e.offsetHeight);
      o.fav = vis.length === 1 && vis[0].contains(star) && $q('.hxn[data-mode=fav] i').textContent === '1'; star.click();
      $q('.hxn[data-go=fichas]').click(); await w(200);
      const a = $q('.page[data-page=aspecto]').getBoundingClientRect(), b = $q('#pvCanvas').getBoundingClientRect();
      o.pv = b.left >= a.right - 20 && b.width > 300 && [...document.querySelectorAll('#pv figcaption')].every((c) => c.getBoundingClientRect().top >= c.previousElementSibling.getBoundingClientRect().bottom - 1);
      const i = $q('#settingsSearch'); i.value = 'color'; i.dispatchEvent(new Event('input', { bubbles: true })); await w(200); o.busca = !$q('#pv').offsetHeight && document.querySelectorAll('.pnav__i').length > 3;
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); await w(100);
      goToSection('ajustes', 'teclas'); await w(300); o.teclas = !!$q('[data-sec=teclas] .sec__body').offsetHeight && $q('#secModal').hidden;
      o.repite = document.querySelectorAll('.panel .launch').length && ![...document.querySelectorAll('.panel .launch')].some((e) => e.offsetHeight);
      return o;
    });
    check('ajustes: ancho cómodo, sin estirar', r.ancho > 500 && r.ancho < 860, String(r.ancho));
    check('ajustes: el índice lleva a cada sección y la marca', r.marca === 'trazos' && r.linea && r.teclas && r.repite, JSON.stringify(r));
    check('ajustes: Favoritos junta las opciones con sus controles', r.fav, JSON.stringify(r));
    check('ajustes: vista previa al costado y con el texto aparte', r.pv && r.busca, JSON.stringify(r));
    check('ajustes sin errores', errs.length === 0, errs.join(' | '));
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

  // Las ventanas del juego
  {
    const win = loadMain('windows-ui.js'), themes = loadMain('themes.js');
    const why = [['Te banearon', 'banned'], ['You were kicked', 'kicked'], ['La sala está llena.', 'full'], ['La sala se cerró.', 'closed'], ['Contraseña incorrecta.', 'bad'], ['Conexión cerrada (1006)', 'net']];
    check('cortes: cada motivo con su cartel', why.every(([t, k]) => win.reasonOf(t) === k), why.map(([t]) => win.reasonOf(t)).join(','));
    const p = await browser.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const css = Object.keys(themes.BUILT_IN).map((id) => win.css(themes.palette(id))).every((c) => c.length > 5000 && !/undefined|NaN/.test(c));
    check('ventanas del juego: colores completos en todos los temas', css);
    await p.setContent(`<style>${win.css(themes.palette('haxtral'))}</style><div class="game-view"><div data-hook="popups"><div class="dialog kick-player-view"><h1 data-hook="title">Echar a Gonza</h1><input data-hook="reason"><button data-hook="ban-btn">Ban: <span data-hook="ban-text">No</span></button><div class="row"><button data-hook="close">Cancelar</button><button data-hook="kick">Echar</button></div></div></div></div>`);
    const k = await p.evaluate((src) => {
      const m = {}; new Function('module', src)(m);
      const t = document.querySelector('[data-hook=ban-text]'), log = [];
      document.querySelector('[data-hook=ban-btn]').onclick = () => { t.textContent = t.textContent === 'No' ? 'Sí' : 'No'; };
      document.querySelector('[data-hook=kick]').onclick = () => log.push(t.textContent + ':' + document.querySelector('[data-hook=reason]').value);
      m.exports.decorate(document); m.exports.decorate(document);
      const arts = document.querySelectorAll('.hxg-art').length;
      document.querySelector('.hxg-chips button').click();
      document.querySelector('.hxg-two .hxg-ban').click(); document.querySelector('.hxg-two .hxg-main').click();
      return { log, arts, title: document.querySelector('h1').textContent };
    }, fs.readFileSync(path.join(SRC, 'main', 'windows-ui.js'), 'utf8'));
    check('sacar a un jugador: Banear y Kickear hacen lo suyo', k.log[0] === 'Sí:Inactivo' && k.log[1] === 'No:Inactivo' && k.arts === 1 && k.title === 'Sacar a Gonza', JSON.stringify(k));
    check('ventanas del juego sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }
};
