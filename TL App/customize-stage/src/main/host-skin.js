'use strict';
/**
 * La ventana que hostea, vestida de Haxtral.
 *
 * Adentro está la página de HaxBall con su captcha, y eso manda: la ventana se abre tal cual y
 * recién se viste cuando el captcha YA se ve. Si vestida dejara de verse, se desviste sola.
 */
const CSS = `
html, body { background: #120a2b !important; }
body { color: #f5f0ff !important; font: 500 15px/1.5 "DM Sans", "Segoe UI", sans-serif !important; }
h1 { font-size: 0 !important; margin: 14px 8px 12px !important; }
h1::before { content: "Un paso y jugás"; font: 800 25px/1.2 "Segoe UI", sans-serif; letter-spacing: -.02em; color: #fff; }
a { color: #c9b2ff !important; }
#hx-tip { margin: 0 8px 14px; color: #d5cbe8; }
`;
/** ¿Se ve el captcha? Con tamaño, sin estar escondido y dentro de la ventana. */
const SEEN = `(function () { var f = document.querySelector('iframe[src*="recaptcha"], iframe[title="reCAPTCHA"]'); if (!f) return false; var r = f.getBoundingClientRect(), c = getComputedStyle(f); return r.width > 50 && r.height > 50 && r.top < innerHeight && r.left < innerWidth && c.visibility !== 'hidden' && c.opacity !== '0'; })()`;
const TIP = (bot) => `(function () { var h = document.querySelector('h1'); if (!h || document.getElementById('hx-tip')) return; var d = document.createElement('div'); d.id = 'hx-tip'; d.textContent = ${JSON.stringify(bot ? 'Marcá la casilla de abajo. Apenas pase, entrás solo.' : 'Marcá la casilla de abajo. Apenas pase, la sala sale al aire.')}; h.after(d); })()`;
const UNTIP = "(function () { var d = document.getElementById('hx-tip'); if (d) d.remove(); })()";

/**
 * Espera el captcha y viste la ventana. `waiting` dice si todavía hace falta (con token o con la
 * sala al aire, no) y `lost` avisa si pasó el tiempo y no apareció, con lo que se sabe del porqué.
 */
function dress(win, bot, waiting, lost) {
  const wc = win.webContents, t0 = Date.now(); let busy = false;
  const timer = setInterval(async () => {
    if (win.isDestroyed() || !waiting()) { clearInterval(timer); return; }
    if (busy) return; busy = true;
    try {
      if (!wc.isLoading() && await wc.executeJavaScript(SEEN)) {
        clearInterval(timer); lost('');
        const key = await wc.insertCSS(CSS); await wc.executeJavaScript(TIP(bot)); wc.invalidate(); // que Windows la vuelva a dibujar entera
        await new Promise((ok) => setTimeout(ok, 400));
        if (!await wc.executeJavaScript(SEEN)) { await wc.removeInsertedCSS(key); await wc.executeJavaScript(UNTIP); }
      } else if (Date.now() - t0 > 15000) { clearInterval(timer); lost(wc.isLoading() ? 'la página de HaxBall no termina de cargar' : 'HaxBall no mostró el captcha'); }
    } catch { /* se está recargando o la cerraron */ }
    busy = false;
  }, 500);
}

module.exports = { dress };
