'use strict';
/**
 * La ventana que hostea, vestida de Haxtral.
 *
 * Adentro está la página de HaxBall y su captcha: eso no se toca, sólo se centra. Se le pone
 * el fondo, una barra propia para mover y cerrar, y un texto que dice qué hacer.
 */
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="24 24 152 152" width="1024" height="1024"><path fill="#fff" d="M65.0 32.5L60.9 34.8L56.2 37.9L51.8 41.3L47.6 45.0L43.7 49.0L40.1 53.2L36.8 57.8L34.8 60.9L32.1 65.8L29.8 70.9L27.8 76.2L26.8 79.7L25.8 83.3L24.8 88.8L24.2 94.4L24.0 100.0L24.2 105.6L24.8 111.2L25.8 116.7L26.8 120.3L28.4 125.6L29.8 129.1L32.1 134.2L34.8 139.1L37.9 143.8L41.3 148.2L43.7 151.0L47.6 155.0L51.8 158.7L56.2 162.1L60.9 165.2L65.0 167.5Z"/><path fill="#fff" d="M175.9 96.3L175.4 90.7L174.5 85.2L173.2 79.7L172.2 76.2L170.2 70.9L168.7 67.5L167.0 64.2L164.2 59.3L161.0 54.7L157.5 50.4L155.0 47.6L151.0 43.7L148.2 41.3L143.8 37.9L139.1 34.8L135.0 32.5L135.0 167.5L139.1 165.2L143.8 162.1L148.2 158.7L152.4 155.0L156.3 151.0L159.9 146.8L163.2 142.2L166.1 137.5L168.7 132.5L170.9 127.4L172.2 123.8L173.7 118.5L174.9 113.0L175.6 107.4L176.0 101.9Z"/><path fill="#fff" d="M65.0 122.0L100.0 149.0L100.0 107.0L65.0 80.0Z"/><path fill="#fff" d="M100.0 107.0L100.0 149.0L135.0 122.0L135.0 80.0Z"/><path fill="#fff" d="M122.0 56.0L121.6 51.7L120.3 47.6L118.3 43.8L115.6 40.4L112.2 37.7L108.4 35.7L104.3 34.4L100.0 34.0L95.7 34.4L91.6 35.7L87.8 37.7L84.4 40.4L81.7 43.8L79.7 47.6L78.4 51.7L78.0 56.0L78.4 60.3L79.7 64.4L81.7 68.2L84.4 71.6L87.8 74.3L91.6 76.3L95.7 77.6L100.0 78.0L104.3 77.6L108.4 76.3L112.2 74.3L115.6 71.6L118.3 68.2L120.3 64.4L121.6 60.3Z"/></svg>';
const CSS = `
html, body { margin: 0; min-height: 100vh; background: #0c0818; }
body { box-sizing: border-box; padding: 226px 20px 24px; color: #f5f0ff; font: 500 15px/1.5 "DM Sans", "Segoe UI", sans-serif; text-align: center;
  background: radial-gradient(75% 46% at 12% 0%, #4a23c4 0%, rgba(74, 35, 196, 0) 100%), radial-gradient(70% 40% at 100% 100%, #7a3fd0 0%, rgba(122, 63, 208, 0) 100%), radial-gradient(60% 34% at 20% 104%, #c77bd8 0%, rgba(199, 123, 216, 0) 100%), #0c0818 !important; background-attachment: fixed !important; }
h1, a.hx-off { display: none !important; }
body a { color: #c9b2ff; }
iframe[title="reCAPTCHA"] { border-radius: 6px; }
#hx-bar { position: fixed; z-index: 10; left: 0; right: 0; top: 0; height: 44px; display: flex; align-items: center; gap: 9px; padding: 0 6px 0 14px; -webkit-app-region: drag; font-size: 14px; font-weight: 600; text-align: left; }
#hx-bar svg { width: 22px; height: 22px; } #hx-bar span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#hx-bar button { -webkit-app-region: no-drag; width: 36px; height: 32px; padding: 0; border: 0; border-radius: 9px; background: none; color: #f5f0ff; font: 400 20px/1 "Segoe UI", sans-serif; cursor: pointer; }
#hx-bar button:hover { background: rgba(255, 255, 255, .14); } #hx-bar button:last-child:hover { background: #d9432f; } #hx-bar button:focus-visible { outline: 2px solid #fff; }
#hx-top { position: absolute; left: 0; right: 0; top: 62px; } #hx-top svg { width: 62px; height: 62px; }
#hx-top h2 { margin: 8px 20px 2px; font: 800 25px/1.2 "Segoe UI", sans-serif; letter-spacing: -.02em; } #hx-top p { margin: 0 24px; color: #d5cbe8; }
`;
/* Lo mínimo para poder mover y cerrar la ventana si hubo que sacar el resto. */
const BARE = CSS.slice(CSS.indexOf('#hx-bar {'), CSS.indexOf('#hx-top {')) + 'html, body { background: #fff !important; color: #111; } body { padding-top: 54px !important; } #hx-bar { background: #1c1040; color: #fff; }';
const script = (name, bot) => `(function () {
  if (document.getElementById('hx-bar')) return;
  var logo = ${JSON.stringify(LOGO)}, bar = document.createElement('div'), top = document.createElement('div');
  bar.id = 'hx-bar'; bar.innerHTML = logo + '<span></span><button type="button" title="Esconder" aria-label="Esconder">\\u2013</button><button type="button" title="Cerrar la sala" aria-label="Cerrar la sala">\\u00d7</button>';
  bar.querySelector('span').textContent = ${JSON.stringify(name)};
  var b = bar.querySelectorAll('button'); b[0].onclick = function () { window.TLHost.emit('hide'); }; b[1].onclick = function () { window.close(); };
  top.id = 'hx-top'; top.innerHTML = logo + '<h2></h2><p></p>';
  top.querySelector('h2').textContent = 'Un paso y jugás'; top.querySelector('p').textContent = ${JSON.stringify(bot ? 'Marcá la casilla de abajo. Apenas pase, entrás solo.' : 'Marcá la casilla de abajo. Apenas pase, la sala sale al aire.')};
  document.body.append(bar, top);
  // La página trae un título y un enlace a su ayuda. Se apagan el texto y el enlace sueltos,
  // nunca una caja: el captcha aparece después, adentro de alguna de ellas.
  var quiet = function (n) { [].slice.call(n.childNodes).forEach(function (c) { if (c.nodeType === 3) { if (/^\\s*Documentation/i.test(c.textContent)) c.textContent = ''; } else if (c.nodeType === 1 && c.id !== 'hx-bar' && c.id !== 'hx-top') { if (c.tagName === 'A' && /github\\.com|wiki/i.test(c.href)) c.classList.add('hx-off'); else if (!/^(SCRIPT|STYLE|IFRAME)$/.test(c.tagName)) quiet(c); } }); };
  quiet(document.body);
  var seat = function () { var f = document.querySelector('iframe[title="reCAPTCHA"]'); if (!f) return; for (var n = f.parentElement, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) { n.style.marginLeft = n.style.marginRight = 'auto'; } };
  new MutationObserver(seat).observe(document.body, { childList: true, subtree: true }); seat();
  window.__hxListo = function () { top.querySelector('h2').textContent = 'Sala abierta'; top.querySelector('p').textContent = 'Dejá esta ventana escondida: si la cerrás, se corta la sala.'; };
})();`;

/** ¿Se ve el captcha (o ya no hace falta)? Visible de verdad: con tamaño y sin nada que lo esconda. */
const SEEN = `(function () { var f = document.querySelector('iframe[src*="recaptcha"], iframe[title="reCAPTCHA"]'); if (!f) return false; var r = f.getBoundingClientRect(); return r.width > 50 && r.height > 50 && getComputedStyle(f).visibility !== 'hidden'; })()`;
const UNDO = `(function () { ['hx-top'].forEach(function (id) { var n = document.getElementById(id); if (n) n.remove(); }); [].forEach.call(document.querySelectorAll('.hx-off'), function (n) { n.classList.remove('hx-off'); }); })()`;

function dress(win, name, bot, waiting) {
  const wc = win.webContents;
  const css = wc.insertCSS(CSS).catch(() => null);
  wc.executeJavaScript(script(name, bot)).catch(() => { /* sin barra anda igual */ });
  // Si a los cinco segundos el captcha no se ve y la sala no salió, se saca toda la decoración:
  // antes que linda, la ventana tiene que dejar jugar.
  setTimeout(async () => {
    try {
      if (win.isDestroyed() || (waiting && !waiting())) return;
      if (await wc.executeJavaScript(SEEN)) return;
      const key = await css; if (key) await wc.removeInsertedCSS(key);
      await wc.insertCSS(BARE); await wc.executeJavaScript(UNDO);
    } catch { /* la cerraron */ }
  }, 5000);
}
const ready = (win) => win.webContents.executeJavaScript('window.__hxListo && window.__hxListo()').catch(() => { /* ya cerrada */ });

module.exports = { dress, ready };
