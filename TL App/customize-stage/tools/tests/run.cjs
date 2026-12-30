/*
 * Pruebas de la interfaz de Haxtral (sin HaxBall ni Electron).
 *
 * Abre `src/renderer/index.html` en un Chromium con el puente `tvm` simulado y
 * revisa lo que ya se rompió alguna vez:
 *
 *   1. Ninguna pantalla tira errores al abrirse.
 *   2. Auto-entrar: espera, entra cuando hay lugar, y si la sala lo rechaza
 *      vuelve a esperar en vez de rendirse.
 *   3. Las estrellitas de favoritos siguen en todos los ajustes.
 *   4. Ningún botón visible queda sin nombre (accesibilidad).
 *
 * Uso:  node tools/tests/run.cjs     (necesita `playwright` instalado)
 * No va en el instalador: es sólo para desarrollo.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const here = __dirname;
const page = 'file://' + path.resolve(here, '../../src/renderer/index.html');
const fixture = fs.readFileSync(path.join(here, 'fixture-config.js'), 'utf8').replace(/"welcome":true/g, '"welcome":false');
const mock = fs.readFileSync(path.join(here, 'mock-tvm.js'), 'utf8')
  .replace("'rooms.list': () => ({ rooms,", "'rooms.join': (t) => (window.__j=(window.__j||0)+1, { token: t }), 'rooms.list': () => (window.__n=(window.__n||0)+1, window.__free && (rooms[4].players=9), { rooms,");
const tidy = ';setInterval(()=>{for(const s of ["#news","#backcard"]){const e=document.querySelector(s);e&&e.remove()}},50);';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${detail ? ' — ' + detail : ''}`); };

async function open(browser) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript({ content: fixture + mock + tidy });
  await p.goto(page);
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); });
  await p.waitForTimeout(600);
  return { p, errs };
}

(async () => {
  // 0 · Los preloads del juego cargan sin errores (si no, el juego queda sin la app)
  for (const f of ['game-preload.js', 'preload.js', 'host-preload.js']) {
    const out = require('child_process').spawnSync(process.execPath, [path.join(here, 'preload-load.cjs'), path.resolve(here, '../../src/main', f)], { encoding: 'utf8', timeout: 30000 });
    const text = String(out.stdout || '') + String(out.stderr || '');
    check(`${f} carga sin errores`, /CARGÓ SIN ERRORES/.test(text), /CARGÓ SIN ERRORES/.test(text) ? '' : text.split('\n').slice(0, 3).join(' '));
  }

  // Acceso, base, panel de seguridad y canal beta (ver security.cjs)
  try { await require('./security.cjs')(check); } catch (e) { check('seguridad sin romperse', false, e.stack.split('\n').slice(0, 3).join(' ')); }

  // La app armada para otro club (ver tools/make-club.js)
  try { require('./host.cjs')(check); } catch (e) { check('hostear sin romperse', false, e.stack.split('\n').slice(0, 3).join(' ')); }
  try { for (const [n, v, x] of require('./club.cjs')()) check(n, v, x); } catch (e) { check('armado por club', false, e.message); }

  const browser = await chromium.launch();

  // 5 · Lo de adentro del juego: pastilla, menú de TL, mapa chico, patada, pelotas 3D… (ver game.cjs)
  try { await require('./game.cjs')(check, browser); } catch (e) { check('pruebas del juego sin romperse', false, e.stack.split('\n').slice(0, 3).join(' ')); }

  // La interfaz nueva (ver haxtral.cjs)
  try { await require('./haxtral.cjs')(check, browser, { page, fixture, mock, tidy }); } catch (e) { check('interfaz nueva sin romperse', false, e.stack.split('\n').slice(0, 3).join(' ')); }

  // La intro: corre entera, deja ver el menú antes de irse, no queda nada en la página y se salta con una tecla
  {
    const { p, errs } = await open(browser);
    const r = await p.evaluate(async () => {
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), hidden = () => getComputedStyle(document.querySelector('#app')).visibility === 'hidden';
      let ends = 0;
      window.addEventListener('tl:welcome-done', () => ends++);
      window.TLWelcome.play({ sound: false });
      await wait(900);
      const cv = document.querySelector('#welcome canvas'), g = cv.getContext('2d');
      const px = g.getImageData(0, 0, cv.width, cv.height).data;
      let ink = 0; for (let i = 0; i < px.length; i += 4000) if (px[i] > 120) ink++;
      const covered = hidden();
      await new Promise((ok) => { const t = setInterval(() => { if (ends) { clearInterval(t); ok(); } }, 50); setTimeout(ok, 9000); });
      const clean = !document.querySelector('#welcome') && !hidden() && ends === 1;
      window.TLWelcome.play({ sound: false });
      await wait(300);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      await wait(500);
      // Lo que se ve al salir tapa toda la pantalla, también en ventanas anchas (si no, el menú asoma antes de tiempo)
      const wide = document.createElement('canvas'); wide.style.cssText = 'position:fixed;left:0;top:0;width:1900px;height:900px'; document.body.append(wide);
      const sc = window.TLWelcome.scene(wide); sc.pinta(window.TLWelcome.T.exit);
      const e = wide.getContext('2d').getImageData(0, 0, wide.width, wide.height).data; let holes = 0; for (let i = 3; i < e.length; i += 400) if (!e[i]) holes++;
      wide.remove();
      return { ink, covered, clean, skipped: !document.querySelector('#welcome') && ends === 2 && !hidden(), holes: holes / (e.length / 400) };
    });
    check('intro: dibuja y tapa el menú', r.ink > 10 && r.covered, `${r.ink} puntos claros`);
    check('intro: termina y no deja nada', r.clean);
    check('intro: se salta con una tecla', r.skipped);
    check('intro: sin huecos antes de estallar', r.holes < 0.02, `${(r.holes * 100).toFixed(1)}%`);
    check('intro sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  // 1 · Todas las pantallas abren sin errores
  {
    const { p, errs } = await open(browser);
    const views = ['replays', 'club', 'musica', 'aspecto', 'ajustes'];
    for (const v of views) { await p.evaluate((x) => { const e = document.querySelector(`[data-view="${x}"]`); if (e) e.click(); }, v); await p.waitForTimeout(500); }
    check('pantallas sin errores', errs.length === 0, errs.join(' | '));

    // 3 · Favoritos
    const stars = await p.evaluate(() => document.querySelectorAll('#panel .favstar').length);
    check('estrellas de favoritos', stars > 150, `${stars} estrellas`);

    // 4 · Botones con nombre
    const unnamed = await p.evaluate(() => {
      const out = [];
      for (const e of document.querySelectorAll('button,[role=button],a[href]')) {
        if (e.offsetParent === null) continue;
        const name = (e.getAttribute('aria-label') || e.title || e.textContent || '').trim() || e.getAttribute('aria-labelledby');
        if (!name) out.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ')[0]);
      }
      return [...new Set(out)];
    });
    check('botones con nombre', unnamed.length === 0, unnamed.join(', '));
    await p.close();
  }

  // 2 · Auto-entrar
  {
    const { p, errs } = await open(browser);
    await p.evaluate(() => { state.selected = 't4'; window.__n = 0; toggleAutoJoin(); });
    await p.waitForTimeout(7500);
    const a = await p.evaluate(() => ({ n: window.__n, auto: state.autoJoin, j: window.__j || 0 }));
    check('auto-entrar: sigue pidiendo la lista', a.n >= 3 && a.auto === 't4' && a.j === 0, JSON.stringify(a));
    await p.evaluate(() => { window.__free = true; });
    await p.waitForTimeout(3500);
    const b = await p.evaluate(() => ({ j: window.__j || 0, stage: state.stage }));
    check('auto-entrar: entra cuando hay lugar', b.j === 1 && b.stage === 'game', JSON.stringify(b));
    await p.evaluate(() => { onGameView('connecting'); onGameView('disconnected'); });
    await p.waitForTimeout(300);
    const c = await p.evaluate(() => ({ auto: state.autoJoin, stage: state.stage }));
    check('auto-entrar: si la sala rechaza, vuelve a esperar', c.auto === 't4' && c.stage === 'browser', JSON.stringify(c));
    await p.waitForTimeout(3500);
    await p.evaluate(() => { onGameView('room'); });
    await p.waitForTimeout(3500);
    const d = await p.evaluate(() => ({ j: window.__j || 0, auto: state.autoJoin }));
    check('auto-entrar: adentro, deja de insistir', d.j === 2 && d.auto === null, JSON.stringify(d));
    check('auto-entrar sin errores', errs.length === 0, errs.join(' | '));
    await p.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} pruebas pasaron`);
  process.exit(failed ? 1 : 0);
})();
