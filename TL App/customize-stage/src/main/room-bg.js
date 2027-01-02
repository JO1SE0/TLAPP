'use strict';
/*
 * Los fondos quietos: la onda de la página, con el logo cortado por ella. Se dibujan UNA vez en un
 * canvas y ahí quedan; no hay reloj, ni desenfoque, ni nada que recomponer en cada cuadro.
 *
 * Lo borroso se calcula en chico y se estira (es todo degradado, no se nota), así que armar uno
 * lleva unos pocos milisegundos. Lo usan la sala adentro del juego y la tarjeta de práctica en Salas.
 */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.HXFondo = make(); })(typeof window === 'object' ? window : this, function () {
  const KINDS = ['media', 'corte', 'gigante', 'techo', 'circulo', 'papel'];
  const LOGO = 'M65 32.5L60.9 34.8L56.2 37.9L51.8 41.3L47.6 45L43.7 49L40.1 53.2L36.8 57.8L34.8 60.9L32.1 65.8L29.8 70.9L27.8 76.2L26.8 79.7L25.8 83.3L24.8 88.8L24.2 94.4L24 100L24.2 105.6L24.8 111.2L25.8 116.7L26.8 120.3L28.4 125.6L29.8 129.1L32.1 134.2L34.8 139.1L37.9 143.8L41.3 148.2L43.7 151L47.6 155L51.8 158.7L56.2 162.1L60.9 165.2L65 167.5ZM175.9 96.3L175.4 90.7L174.5 85.2L173.2 79.7L172.2 76.2L170.2 70.9L168.7 67.5L167 64.2L164.2 59.3L161 54.7L157.5 50.4L155 47.6L151 43.7L148.2 41.3L143.8 37.9L139.1 34.8L135 32.5L135 167.5L139.1 165.2L143.8 162.1L148.2 158.7L152.4 155L156.3 151L159.9 146.8L163.2 142.2L166.1 137.5L168.7 132.5L170.9 127.4L172.2 123.8L173.7 118.5L174.9 113L175.6 107.4L176 101.9ZM65 122L100 149L100 107L65 80ZM100 107L100 149L135 122L135 80ZM122 56A22 22 0 1 0 78 56A22 22 0 1 0 122 56Z';
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const ss = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const S = Math.sin;
  /** De un lado `a`, del otro `b`, y en el medio la franja de color, borrosa. */
  const band = (d, a, v, b, w) => (d < 0 ? mix(a, v, ss(-w * 1.9, -w * 0.5, d)) : mix(v, b, ss(w * 0.35, w * 1.5, d)));
  /** El color de cada punto, en medidas de una pantalla de 1366 × 768. */
  const FIELD = {
    media: (x, y, v, n, p) => band(x - (683 + 70 * S(y / 150 + 0.4) + 24 * S(y / 61)), n, v, p, 30),
    corte: (x, y, v, n, p) => band(y - (545 + 92 * (0.5 - S(x / 224 + 0.9) * 0.9) + S(x / 170) * 12), n, v, p, 34 + 18 * S(x / 260 + 1)),
    papel: (x, y, v, n, p) => band(y - (600 - 62 * S(x / 224 + 0.9)), p, v, n, 30 + 12 * S(x / 190)),
    gigante: (x, y, v, n) => mix(n, v, 0.34 * ss(820, 0, Math.hypot(x - 1366, y - 768))),
    techo: (x, y, v, n) => mix(n, v, 0.8 * ss(360 + 50 * S(x / 210), -60, y)),
    circulo: (x, y, v, n) => mix(n, v, 0.95 * Math.pow(ss(120, 0, Math.abs(Math.hypot(x - 683, y - 350) - 330)), 1.5)),
    /* La tarjeta de práctica: papel arriba, la franja, y noche abajo para el botón. 262 × 470. */
    tarjeta: (x, y, v, n, p) => band(y - (352 + 15 * S(x / 52 + 0.6) + 6 * S(x / 21)), p, v, n, 15),
    /* La misma, acostada, para ventanas angostas. */
    franja: (x, y, v, n, p) => band(x - (690 + 26 * S(y / 30 + 0.4)), p, v, n, 26)
  };
  const SIZE = { tarjeta: [262, 470], franja: [1000, 84] };
  const LOGOS = { corte: [-300, 210, 640, 0], gigante: [700, -10, 820, 0.08], papel: [950, -190, 640, 0] };

  const canvas = (doc, w, h) => { const c = doc.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  /** El logo del tamaño `s`, cortado por su propia onda. `dark`: va sobre papel. */
  function cut(doc, s, { v, n, p }, dark) {
    const side = Math.min(640, Math.max(40, Math.round(s))), low = canvas(doc, side, side), g = low.getContext('2d'), im = g.createImageData(side, side), D = im.data, L = dark ? n : p, B = dark ? p : n, k = 152 / side;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const lx = x * k - 76, ly = y * k - 76, d = ly - (10 * S(lx * 0.035 + 0.6) + 7 * S(lx * 0.081 + 2.2) + 10), i = (y * side + x) * 4;
      const c = d < 0 ? (d < -14 ? mix(L, v, ss(-29, -14, d)) : d < -7 ? v : mix(v, B, ss(-7, 0, d))) : mix(B, mix(L, v, 0.35 * ss(26, 70, d)), ss(0, 1.1, d)); D[i] = c[0]; D[i + 1] = c[1]; D[i + 2] = c[2]; D[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const out = canvas(doc, s, s), o = out.getContext('2d'), P = doc.defaultView.Path2D; o.save(); o.scale(s / 152, s / 152); o.translate(-24, -24); o.clip(new P(LOGO)); o.translate(24, 24); o.drawImage(low, 0, 0, 152, 152); o.restore();
    return out;
  }
  function grain(doc, g, w, h) {
    const t = canvas(doc, 200, 200), q = t.getContext('2d'), im = q.createImageData(200, 200), D = im.data;
    for (let i = 0; i < D.length; i += 4) { const r = Math.random() - 0.5; D[i] = D[i + 1] = D[i + 2] = r > 0 ? 255 : 0; D[i + 3] = Math.abs(r) * 26; }
    q.putImageData(im, 0, 0); g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, w, h);
  }
  /** Pinta `kind` en el canvas `c` (que ya tiene su tamaño). Colores en [r, g, b]. */
  function paint(c, kind, col, opt) {
    const doc = c.ownerDocument, f = FIELD[kind] || FIELD.media, W = c.width, H = c.height, g = c.getContext('2d', { alpha: false }), [bw, bh] = SIZE[kind] || [1366, 768];
    // Como `cover`: llena la pantalla sin estirar el dibujo.
    const fit = Math.max(W / bw, H / bh), ox = (W - bw * fit) / 2, oy = (H - bh * fit) / 2, lw = Math.max(40, Math.min(360, Math.round(W / 3))), lh = Math.max(30, Math.round(lw * H / W));
    const low = canvas(doc, lw, lh), q = low.getContext('2d'), im = q.createImageData(lw, lh), D = im.data;
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { const k = f(((x + 0.5) * W / lw - ox) / fit, ((y + 0.5) * H / lh - oy) / fit, col.v, col.n, col.p), i = (y * lw + x) * 4; D[i] = k[0]; D[i + 1] = k[1]; D[i + 2] = k[2]; D[i + 3] = 255; }
    q.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(low, 0, 0, W, H);
    const L = LOGOS[kind]; if (L && !(opt && opt.logo === false)) { g.globalAlpha = 1 - L[3]; g.drawImage(cut(doc, L[2] * fit, col, kind === 'papel'), ox + L[0] * fit, oy + L[1] * fit); g.globalAlpha = 1; }
    if (!(opt && opt.grain === false)) grain(doc, g, W, H);
    return c;
  }
  return { KINDS, paint, cut, hasLogo: (k) => !!LOGOS[k] };
});
