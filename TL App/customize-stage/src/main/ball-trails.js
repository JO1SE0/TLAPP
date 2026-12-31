'use strict';

/*
 * Las estelas de la pelota. Cada pelota deja algo distinto y con otra FORMA, no la misma nube
 * de otro color: la de fuego una llama, el rayo un rayo, la de agua ondas en el piso.
 *
 * Todo sale del camino que hizo la pelota (`P`: punto, edad de 0 a 1 y recorrido, de la
 * pelota hacia atrás). Lo que se estampa se dibuja una sola vez y después se pega; el resto
 * son dos o tres trazos por cuadro. Sin sombras, sin filtros y sin píxeles a mano.
 */
(function (root) {
const TAU = Math.PI * 2, S = 64;
const frac = (v) => v - Math.floor(v);
const rnd = (n, k) => frac(Math.sin(n * 12.9898 + (k || 0) * 78.233) * 43758.5453);
const hex = (c, a) => c + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');

/* ── Figuritas ─────────────────────────────────────────────────────── */
const sheets = new WeakMap();
/** Un dibujo de 64×64 que se arma la primera vez. `f(g)` dibuja con el centro en 0,0 y radio 1. */
function pic(ctx, key, f) {
  const doc = ctx.canvas.ownerDocument;
  let by = sheets.get(doc);
  if (!by) { by = new Map(); sheets.set(doc, by); }
  let c = by.get(key);
  if (c) return c;
  c = doc.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2); g.scale(S / 2 - 1, S / 2 - 1); g.lineJoin = g.lineCap = 'round';
  f(g);
  by.set(key, c);
  return c;
}
const poly = (g, p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
const ball = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); };
const D = {
  luz: (c) => (g) => { const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, hex(c, 1)); q.addColorStop(0.3, hex(c, 0.55)); q.addColorStop(1, hex(c, 0)); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); },
  humo: (c) => (g) => { for (let i = 0; i < 9; i++) { const a = i * 2.4, d = i ? 0.42 : 0, x = Math.cos(a) * d, y = Math.sin(a) * d, r = 0.55, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, hex(c, 0.34)); q.addColorStop(1, hex(c, 0)); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); } },
  chispa: (c) => (g) => { const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, '#ffffff'); q.addColorStop(0.35, c); q.addColorStop(1, hex(c, 0.2)); g.fillStyle = q; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8, d = i % 2 ? 0.17 : 1; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.fill(); },
  estrella: (c, b) => (g) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * TAU / 10, d = i % 2 ? 0.42 : 0.95; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.closePath(); g.fillStyle = c; g.fill(); g.lineWidth = 0.12; g.strokeStyle = b; g.stroke(); },
  burbuja: (c) => (g) => { ball(g, 0, 0, 0.86); g.fillStyle = hex(c, 0.28); g.fill(); g.lineWidth = 0.15; g.strokeStyle = c; g.stroke(); ball(g, -0.32, -0.34, 0.2); g.fillStyle = '#ffffff'; g.fill(); },
  aro: (c) => (g) => { ball(g, 0, 0, 0.88); g.lineWidth = 0.13; g.strokeStyle = c; g.stroke(); },
  cristal: (a, b, c) => (g) => { poly(g, [0, -1, 0.34, -0.25, 0.2, 0.95, -0.2, 0.95, -0.34, -0.25]); g.fillStyle = a; g.fill(); poly(g, [0, -1, 0.34, -0.25, 0.2, 0.95, 0, 0.95]); g.fillStyle = b; g.fill(); poly(g, [0, -1, 0.34, -0.25, 0, -0.1, -0.34, -0.25]); g.fillStyle = c; g.fill(); },
  espejo: (c) => (g) => { g.fillStyle = c; g.fillRect(-0.72, -0.72, 1.44, 1.44); poly(g, [-0.72, -0.72, 0.72, -0.72, -0.72, 0.72]); g.fillStyle = 'rgba(255,255,255,.55)'; g.fill(); g.lineWidth = 0.1; g.strokeStyle = 'rgba(20,16,40,.5)'; g.strokeRect(-0.72, -0.72, 1.44, 1.44); },
  runa: (c, k) => (g) => { g.lineWidth = 0.13; g.strokeStyle = c; ball(g, 0, 0, 0.86); g.stroke(); g.beginPath(); if (k === 0) { g.moveTo(-0.4, 0.45); g.lineTo(0, -0.5); g.lineTo(0.4, 0.45); g.moveTo(-0.22, 0.1); g.lineTo(0.22, 0.1); } else if (k === 1) { g.moveTo(0, -0.55); g.lineTo(0, 0.55); g.moveTo(-0.4, -0.2); g.lineTo(0, 0.15); g.lineTo(0.4, -0.2); } else { g.moveTo(-0.4, -0.4); g.lineTo(0.4, 0.4); g.moveTo(0.4, -0.4); g.lineTo(-0.4, 0.4); } g.stroke(); },
  corazon: (c, b) => (g) => { g.beginPath(); g.moveTo(0, 0.85); g.bezierCurveTo(-1.35, -0.1, -0.7, -1.05, 0, -0.38); g.bezierCurveTo(0.7, -1.05, 1.35, -0.1, 0, 0.85); g.fillStyle = c; g.fill(); ball(g, -0.38, -0.32, 0.17); g.fillStyle = b; g.fill(); },
  moneda: (g) => { ball(g, 0, 0, 0.92); g.fillStyle = '#a8761c'; g.fill(); ball(g, 0, 0, 0.78); g.fillStyle = '#ffd65a'; g.fill(); g.fillStyle = '#8f6212'; g.font = 'bold 1.25px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 0.08); },
  cara: (g) => { ball(g, 0, 0, 0.92); g.fillStyle = '#ffd43b'; g.fill(); g.lineWidth = 0.1; g.strokeStyle = '#7a5200'; g.stroke(); g.fillStyle = '#4a3200'; ball(g, -0.32, -0.2, 0.13); g.fill(); ball(g, 0.32, -0.2, 0.13); g.fill(); g.beginPath(); g.arc(0, 0.06, 0.48, 0.3, Math.PI - 0.3); g.strokeStyle = '#4a3200'; g.lineWidth = 0.13; g.stroke(); },
  hoja: (c, b) => (g) => { g.beginPath(); g.moveTo(0, -0.95); g.quadraticCurveTo(0.85, -0.1, 0, 0.95); g.quadraticCurveTo(-0.85, -0.1, 0, -0.95); g.fillStyle = c; g.fill(); g.beginPath(); g.moveTo(0, -0.7); g.lineTo(0, 0.95); g.lineWidth = 0.1; g.strokeStyle = b; g.stroke(); },
  gajo: (piel, pulpa) => (g) => { g.beginPath(); g.arc(0, -0.35, 0.95, 0, Math.PI); g.closePath(); g.fillStyle = piel; g.fill(); g.beginPath(); g.arc(0, -0.35, 0.78, 0, Math.PI); g.closePath(); g.fillStyle = '#fff3dc'; g.fill(); g.fillStyle = pulpa; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(0, -0.28); g.arc(0, -0.3, 0.68, 0.1 + i * 1.02, 0.98 + i * 1.02); g.closePath(); g.fill(); } },
  semilla: (c, b) => (g) => { g.beginPath(); g.moveTo(0, -0.8); g.quadraticCurveTo(0.75, 0.55, 0, 0.75); g.quadraticCurveTo(-0.75, 0.55, 0, -0.8); g.fillStyle = c; g.fill(); ball(g, -0.14, 0.18, 0.14); g.fillStyle = b; g.fill(); },
  roca: (g) => { poly(g, [-0.8, -0.2, -0.3, -0.85, 0.45, -0.7, 0.9, 0.05, 0.4, 0.8, -0.45, 0.7]); g.fillStyle = '#8b8178'; g.fill(); poly(g, [-0.8, -0.2, -0.3, -0.85, 0.45, -0.7, 0.05, -0.05]); g.fillStyle = '#c2b8ac'; g.fill(); ball(g, 0.35, 0.25, 0.17); g.fillStyle = '#5e564e'; g.fill(); },
  murcielago: (g) => { g.beginPath(); g.moveTo(0, -0.2); g.quadraticCurveTo(0.35, -0.75, 1, -0.4); g.quadraticCurveTo(0.72, -0.1, 0.72, 0.3); g.quadraticCurveTo(0.42, 0.05, 0.22, 0.42); g.lineTo(0, 0.62); g.lineTo(-0.22, 0.42); g.quadraticCurveTo(-0.42, 0.05, -0.72, 0.3); g.quadraticCurveTo(-0.72, -0.1, -1, -0.4); g.quadraticCurveTo(-0.35, -0.75, 0, -0.2); g.fillStyle = '#241030'; g.fill(); g.lineWidth = 0.08; g.strokeStyle = '#ff9a2a'; g.stroke(); },
  triangulo: (c) => (g) => { poly(g, [0, -0.85, 0.8, 0.6, -0.8, 0.6]); g.lineWidth = 0.17; g.strokeStyle = c; g.stroke(); },
  hoyuelo: (g) => { ball(g, 0, 0, 0.8); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(); g.beginPath(); g.arc(0, 0.1, 0.55, Math.PI, 0); g.lineWidth = 0.16; g.strokeStyle = 'rgba(120,130,145,.8)'; g.stroke(); },
  pasto: (g) => { g.strokeStyle = '#7ec850'; g.lineWidth = 0.17; for (const x of [-0.45, 0, 0.45]) { g.beginPath(); g.moveTo(x * 0.5, 0.85); g.quadraticCurveTo(x * 0.6, 0, x * 1.5, -0.8); g.stroke(); } },
  granito: (c) => (g) => { g.beginPath(); g.moveTo(-0.6, 0); g.lineTo(0.6, 0); g.lineWidth = 0.62; g.strokeStyle = c; g.stroke(); },
  gota: (c) => (g) => { g.beginPath(); g.moveTo(0, -0.95); g.bezierCurveTo(0.2, -0.35, 0.68, 0, 0.62, 0.4); g.arc(0, 0.36, 0.62, 0.06, Math.PI - 0.06); g.bezierCurveTo(-0.68, 0, -0.2, -0.35, 0, -0.95); g.fillStyle = c; g.fill(); ball(g, -0.2, 0.36, 0.17); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(); },
  vena: (g) => { g.beginPath(); g.moveTo(-0.95, 0); g.bezierCurveTo(-0.3, -0.7, 0.1, 0.7, 0.95, -0.1); g.moveTo(-0.1, 0.02); g.quadraticCurveTo(0.2, -0.3, 0.45, -0.75); g.lineWidth = 0.15; g.strokeStyle = '#e0343c'; g.stroke(); }
};

/* ── Trazos sobre el camino ────────────────────────────────────────── */
/** Hacia dónde apunta el costado del camino en el punto `i`. */
const side = { x: 0, y: 0 };
function normal(P, i) {
  const a = Math.max(0, i - 1), b = Math.min(P.n - 1, i + 1), dx = P.x[a] - P.x[b], dy = P.y[a] - P.y[b], m = Math.hypot(dx, dy) || 1;
  side.x = -dy / m; side.y = dx / m;
  return side;
}
const pathOf = (ctx) => new (ctx.canvas.ownerDocument.defaultView.Path2D)();
/** Una cinta a lo largo del camino. `w(edad, i)`: medio ancho; `off(edad, i)`: corrida hacia el costado. */
function tape(ctx, P, w, off) {
  const p = pathOf(ctx), e = P.n - 1;
  for (let i = 0; i <= e; i++) { const q = normal(P, i), k = (off ? off(P.a[i], i) : 0) + w(P.a[i], i); p.lineTo(P.x[i] + q.x * k, P.y[i] + q.y * k); }
  for (let i = e; i >= 0; i--) { const q = normal(P, i), k = (off ? off(P.a[i], i) : 0) - w(P.a[i], i); p.lineTo(P.x[i] + q.x * k, P.y[i] + q.y * k); }
  return p;
}
/** Una línea que acompaña el camino, corrida `off`. */
function line(ctx, P, off) {
  const p = pathOf(ctx);
  for (let i = 0; i < P.n; i++) { const k = off ? off(P.a[i], i) : 0, q = normal(P, i); p.lineTo(P.x[i] + q.x * k, P.y[i] + q.y * k); }
  return p;
}
/** Degradé de la pelota a la punta. Pares: lugar, color, fuerza. */
function fade(ctx, P, ...st) {
  const e = P.n - 1, g = ctx.createLinearGradient(P.x[0], P.y[0], P.x[e] + 0.01, P.y[e]);
  for (let i = 0; i < st.length; i += 3) g.addColorStop(st[i], hex(st[i + 1], st[i + 2]));
  return g;
}
/**
 * Recorre el camino cada `step` de cancha, numerando por el recorrido: así cada cosa queda
 * clavada donde nació y no se corre con la pelota.
 */
const spot = { x: 0, y: 0, a: 0, s: 0, nx: 0, ny: 0, dir: 0 };
function walk(P, step, max, f) {
  const e = P.n - 1, gap = Math.max(step, (P.d[0] - P.d[e]) / max);
  let i = e;
  for (let s = Math.ceil(P.d[e] / gap), last = Math.floor(P.d[0] / gap); s <= last; s++) {
    const d = s * gap;
    while (i > 0 && P.d[i - 1] < d) i--;
    if (i === 0) break;
    const u = (d - P.d[i]) / ((P.d[i - 1] - P.d[i]) || 1), q = normal(P, i);
    spot.x = P.x[i] + (P.x[i - 1] - P.x[i]) * u; spot.y = P.y[i] + (P.y[i - 1] - P.y[i]) * u; spot.a = P.a[i] + (P.a[i - 1] - P.a[i]) * u;
    spot.s = s; spot.nx = q.x; spot.ny = q.y; spot.dir = Math.atan2(-q.x, q.y);
    f(spot);
  }
}
function stamp(ctx, img, x, y, z, rot, squash) {
  if (!(z > 0.05)) return;
  if (!rot && !squash) { ctx.drawImage(img, x - z, y - z, z * 2, z * 2); return; }
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); if (squash) ctx.scale(squash, 1);
  ctx.drawImage(img, -z, -z, z * 2, z * 2); ctx.restore();
}

/* ── Recetas que comparten varias (con otros dibujos y colores) ────── */
/** Cosas que van cayendo por el camino. */
function drops(c, pics, o) {
  const { ctx, P, r, B } = c;
  walk(P, r * (o.each || 0.8), o.max || 14, (p) => {
    const h = rnd(p.s, 1), h2 = rnd(p.s, 2), img = pics[Math.floor(rnd(p.s, 3) * pics.length)], sp = (h - 0.5) * r * (o.wide || 1) * (0.5 + p.a);
    ctx.globalAlpha = B * Math.min(1, (1 - p.a) * (o.hold || 2));
    stamp(ctx, img, p.x + p.nx * sp, p.y + p.ny * sp + (o.fall || 0) * r * p.a * p.a, r * (o.size || 0.34) * (0.75 + h2 * 0.5) * (1 - p.a * (o.shrink === undefined ? 0.4 : o.shrink)), o.along ? p.dir + (h2 - 0.5) * 0.6 : (h2 - 0.5) * TAU + (o.turn || 0) * p.a * (h > 0.5 ? 1 : -1));
  });
}
/** Franjas de colores pegadas, como una cinta de bandera. */
function stripes(c, cols, half, alpha, wave) {
  const { ctx, P, r, B, ms } = c, n = cols.length, w = half * r / n;
  for (let k = 0; k < n; k++) {
    const at = (k - (n - 1) / 2) * w * 2;
    ctx.globalAlpha = B * alpha * 0.8; ctx.fillStyle = cols[k]; // color parejo: se afina hasta la punta en vez de desvanecerse
    ctx.fill(tape(ctx, P, (a) => w * (1.04 - a), (a, i) => at * (1 - a) + (wave ? Math.sin(P.d[i] / (r * 1.5) - ms * 0.006) * r * wave * a : 0)));
  }
}
function soft(c, col, half, a1) {
  const { ctx, P, r, B } = c;
  ctx.globalAlpha = B; ctx.fillStyle = fade(ctx, P, 0, col, a1, 0.5, col, a1 * 0.42, 1, col, 0);
  ctx.fill(tape(ctx, P, (a) => r * half * (1 - a)));
}
/** Dos o más hilos que se cruzan. */
function braid(c, cols, amp, wide, turns, speed) {
  const { ctx, P, r, B, ms } = c;
  ctx.lineCap = ctx.lineJoin = 'round';
  cols.forEach((col, k) => {
    const l = line(ctx, P, (a, i) => Math.sin(P.d[i] / (r * turns) - ms * speed + k * TAU / cols.length) * r * amp * Math.min(1, a * 5 + 0.15));
    ctx.globalAlpha = B; ctx.strokeStyle = fade(ctx, P, 0, col, 0.95, 0.6, col, 0.6, 1, col, 0); ctx.lineWidth = r * wide; ctx.stroke(l);
  });
}
const J = (ctx, cols, kind) => cols.map((c) => pic(ctx, `${kind}${c}`, D[kind](c)));

/* ── Una por pelota ────────────────────────────────────────────────── */
const T = {
  fire(c) { // lenguas que ondulan y chispas que suben
    const { ctx, P, r, B, ms } = c, lick = (k, f) => (a, i) => r * k * (1 - a) * (0.78 + 0.34 * Math.sin(P.d[i] / (r * f) + ms * 0.02) + 0.2 * Math.sin(P.d[i] / (r * f * 0.43) - ms * 0.033)), sway = (a, i) => Math.sin(P.d[i] / (r * 1.1) - ms * 0.014) * r * 0.3 * a;
    for (const [col, k, f, a0, l] of [['#ff2a00', 1.02, 0.9, 0.72, 1], ['#ff8a00', 0.72, 0.7, 0.9, 0.8], ['#ffe27a', 0.4, 0.6, 1, 0.55]]) { ctx.globalAlpha = B; ctx.fillStyle = fade(ctx, P, 0, col, a0, l * 0.6, col, a0 * 0.7, l, col, 0); ctx.fill(tape(ctx, P, lick(k, f), sway)); }
    const img = pic(ctx, 'ch', D.luz('#ffc23c'));
    walk(P, r * 0.6, 12, (p) => { const h = rnd(p.s, 1); ctx.globalAlpha = B * (1 - p.a); stamp(ctx, img, p.x + p.nx * (h - 0.5) * r * (1 + p.a * 1.6), p.y + p.ny * (h - 0.5) * r * 2 - p.a * r * (0.6 + h * 1.4), r * 0.2 * (1.2 - p.a)); });
  },
  lava(c) { // goterones que se enfrían: del amarillo a la costra
    const { ctx, P, r, B } = c; soft(c, '#ff4a00', 0.62, 0.6);
    const hot = pic(ctx, 'lv1', (g) => { D.luz('#ff6a00')(g); ball(g, 0, 0, 0.6); g.fillStyle = '#ffd23c'; g.fill(); }), mid = pic(ctx, 'lv2', (g) => { D.luz('#ff3a00')(g); ball(g, 0, 0, 0.62); g.fillStyle = '#e8420a'; g.fill(); }), cold = pic(ctx, 'lv3', (g) => { ball(g, 0, 0, 0.62); g.fillStyle = '#34130c'; g.fill(); g.lineWidth = 0.09; g.strokeStyle = '#ff5a14'; g.beginPath(); g.moveTo(-0.4, -0.1); g.lineTo(-0.05, 0.12); g.lineTo(0.1, -0.2); g.lineTo(0.42, 0.1); g.stroke(); });
    walk(P, r * 0.75, 12, (p) => { const h = rnd(p.s, 1), x = p.x + p.nx * (h - 0.5) * r * 0.9, y = p.y + p.ny * (h - 0.5) * r * 0.9, z = r * (0.34 + h * 0.36) * (1 - p.a * 0.35), k = p.a * 2.4; ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 3); stamp(ctx, k > 1.3 ? cold : mid, x, y, z, h * TAU); if (k < 1) { ctx.globalAlpha = B * (1 - k); stamp(ctx, hot, x, y, z * 1.1); } });
  },
  sun(c) { // corona con arcos que saltan a los costados
    const { ctx, P, r, B } = c; soft(c, '#ffb300', 1.25, 0.5); soft(c, '#fff2b0', 0.5, 0.95);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#ffd44a'; ctx.lineWidth = r * 0.1;
    walk(P, r * 1.05, 9, (p) => { const k = p.s % 2 ? 1 : -1, z = r * (0.45 + rnd(p.s, 1) * 0.5) * Math.sin(Math.min(1, p.a * 3 + 0.2) * Math.PI / 2); ctx.globalAlpha = B * (1 - p.a); const q = pathOf(ctx); const ox = p.ny * k * z * 0.55, oy = -p.nx * k * z * 0.55; q.moveTo(p.x - ox, p.y - oy); q.bezierCurveTo(p.x - ox + p.nx * k * z * 1.7, p.y - oy + p.ny * k * z * 1.7, p.x + ox + p.nx * k * z * 1.7, p.y + oy + p.ny * k * z * 1.7, p.x + ox, p.y + oy); ctx.stroke(q); });
  },
  galaxy(c) { // nebulosa con dos brazos de estrellas que giran
    const { ctx, P, r, B, ms } = c; const neb = [pic(ctx, 'g1', D.humo('#7a3cff')), pic(ctx, 'g2', D.humo('#2f6bff')), pic(ctx, 'g3', D.humo('#ff5ad8'))];
    walk(P, r * 0.7, 12, (p) => { ctx.globalAlpha = B * (1 - p.a); stamp(ctx, neb[p.s % 3 < 0 ? 0 : p.s % 3], p.x, p.y, r * (1.25 - p.a * 0.45), rnd(p.s, 2) * TAU); });
    const st = pic(ctx, 'gs', D.chispa('#d8c8ff'));
    walk(P, r * 0.42, 20, (p) => { const k = Math.sin(p.s * 0.75) * r * 0.85 * (0.4 + p.a); ctx.globalAlpha = B * (1 - p.a) * (0.45 + 0.55 * Math.sin(ms * 0.012 + p.s * 2)); for (const q of [1, -1]) stamp(ctx, st, p.x + p.nx * k * q, p.y + p.ny * k * q, r * (0.12 + rnd(p.s, q) * 0.16)); });
  },
  void(c) { // un tajo negro que se cierra, y polvo que vuelve hacia la pelota
    const { ctx, P, r, B, ms } = c, w = (k) => (a, i) => r * k * Math.pow(1 - a, 0.7) * (0.85 + 0.15 * Math.sin(P.d[i] / (r * 0.4)));
    ctx.globalAlpha = B; ctx.fillStyle = fade(ctx, P, 0, '#ff9a4a', 0.9, 0.35, '#a03cff', 0.85, 1, '#5a1cff', 0); ctx.fill(tape(ctx, P, w(0.86))); ctx.fillStyle = fade(ctx, P, 0, '#030008', 1, 0.75, '#030008', 0.95, 1, '#030008', 0); ctx.fill(tape(ctx, P, w(0.62)));
    const img = pic(ctx, 'vd', D.luz('#e0b0ff')), e = P.n - 1;
    for (let k = 0; k < 9; k++) { const u = 1 - frac(ms * 0.0011 + k / 9), i = Math.min(e, Math.round(u * e)), q = normal(P, i), o = (rnd(k, 1) - 0.5) * r * 2.6 * u; ctx.globalAlpha = B * Math.sin(u * Math.PI); stamp(ctx, img, P.x[i] + q.x * o, P.y[i] + q.y * o, r * 0.2); }
  },
  plasma(c) { // doble hélice con puentes
    const { ctx, P, r, B, ms } = c; soft(c, '#b03cff', 1, 0.42); braid(c, ['#ff5cf0', '#8a5cff'], 0.62, 0.17, 1.05, 0.012); braid(c, ['#fff0ff', '#e6dcff'], 0.62, 0.06, 1.05, 0.012);
    ctx.lineWidth = r * 0.05; ctx.strokeStyle = '#ffd8ff'; const q = pathOf(ctx); let any = 0;
    for (let i = 2; i < P.n - 2; i += 4) { const k = Math.sin(P.d[i] / (r * 1.05) - ms * 0.012) * r * 0.62, n = normal(P, i); q.moveTo(P.x[i] + n.x * k, P.y[i] + n.y * k); q.lineTo(P.x[i] - n.x * k, P.y[i] - n.y * k); any = 1; } if (any) { ctx.globalAlpha = B * 0.5; ctx.stroke(q); }
  },
  thunder(c) { // un rayo quebrado que cambia, con ramas
    const { ctx, P, r, B, ms } = c, seed = Math.floor(ms / 55), p = pathOf(ctx), b = pathOf(ctx); soft(c, '#5c8cff', 0.8, 0.4); let k = 0;
    p.moveTo(P.x[0], P.y[0]);
    walk(P, r * 0.62, 16, () => { k++; }); const last = k; k = 0; const pts = [];
    walk(P, r * 0.62, 16, (q) => { const o = (rnd(q.s, seed) - 0.5) * r * 1.5 * Math.min(1, (last - k) / 2); pts.push(q.x + q.nx * o, q.y + q.ny * o, q.nx, q.ny); k++; });
    for (let i = pts.length - 4; i >= 0; i -= 4) { p.lineTo(pts[i], pts[i + 1]); if (rnd(i, seed) > 0.62) { const s = rnd(i, seed + 1) > 0.5 ? 1 : -1; b.moveTo(pts[i], pts[i + 1]); b.lineTo(pts[i] + pts[i + 2] * s * r * 0.7 + (rnd(i, 7) - 0.5) * r, pts[i + 1] + pts[i + 3] * s * r * 0.7); b.lineTo(pts[i] + pts[i + 2] * s * r * 1.2, pts[i + 1] + pts[i + 3] * s * r * 1.2 + (rnd(i, 9) - 0.5) * r); } }
    ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.strokeStyle = fade(ctx, P, 0, '#6f9cff', 0.8, 0.7, '#6f9cff', 0.5, 1, '#6f9cff', 0); ctx.globalAlpha = B; ctx.lineWidth = r * 0.34; ctx.stroke(p); ctx.lineWidth = r * 0.14; ctx.stroke(b); ctx.strokeStyle = fade(ctx, P, 0, '#ffffff', 1, 0.7, '#e8f0ff', 0.9, 1, '#c8dcff', 0); ctx.lineWidth = r * 0.13; ctx.stroke(p); ctx.lineWidth = r * 0.05; ctx.stroke(b);
  },
  aurora(c) { // cortinas de luz que flamean hacia un lado
    const { ctx, P, r, B, ms } = c;
    for (const [col, k, h, f] of [['#7b5cff', 1.5, 0.95, 1.7], ['#2ad0ff', 0.95, 0.8, 1.3], ['#4dffb0', 0.42, 0.55, 1]]) { const y = (a, i) => r * k * a * 1.1 + Math.sin(P.d[i] / (r * f) - ms * 0.005) * r * 0.4 * a; ctx.globalAlpha = B * 0.85; ctx.fillStyle = fade(ctx, P, 0, col, 0.75, 0.5, col, 0.5, 1, col, 0); ctx.fill(tape(ctx, P, (a) => r * h * 0.5 * (0.55 + a * 0.5), y)); }
    ctx.globalAlpha = B; ctx.lineWidth = r * 0.09; ctx.strokeStyle = fade(ctx, P, 0, '#eafff4', 0.95, 1, '#eafff4', 0); ctx.stroke(line(ctx, P, (a, i) => Math.sin(P.d[i] / r - ms * 0.005) * r * 0.4 * a));
  },
  toxic(c) { // baba y burbujas que suben y revientan
    const { ctx, P, r, B } = c; ctx.globalAlpha = B; ctx.fillStyle = fade(ctx, P, 0, '#8cff1e', 0.85, 0.6, '#4cc814', 0.6, 1, '#4cc814', 0); ctx.fill(tape(ctx, P, (a, i) => r * 0.55 * (1 - a) * (0.75 + 0.45 * Math.sin(P.d[i] / (r * 0.55)))));
    const b = pic(ctx, 'bb1', D.burbuja('#c8ff5a')), pop = pic(ctx, 'ar1', D.aro('#d8ff7a'));
    walk(P, r * 0.62, 14, (p) => { const h = rnd(p.s, 1), life = 0.55 + h * 0.4, k = p.a / life, x = p.x + p.nx * (h - 0.5) * r * 1.5 + Math.sin(k * 6 + p.s) * r * 0.12, y = p.y + p.ny * (h - 0.5) * r * 1.5 - k * r * 1.1, z = r * (0.18 + h * 0.3) * (0.6 + k * 0.5); if (k < 0.86) { ctx.globalAlpha = B; stamp(ctx, b, x, y, z); } else if (k < 1.1) { ctx.globalAlpha = B * (1.1 - k) * 4; stamp(ctx, pop, x, y, z * (1 + (k - 0.86) * 3.5)); } });
  },
  holo(c) { // copias de la pelota, partidas en colores
    const { ctx, P, r, B, ms } = c, R = pic(ctx, 'h1', D.aro('#ff3c8c')), G = pic(ctx, 'h2', D.aro('#3cffb4')), A = pic(ctx, 'h3', D.aro('#3ca0ff')), F = pic(ctx, 'h4', (g) => { ball(g, 0, 0, 0.88); g.fillStyle = 'rgba(120,220,255,.28)'; g.fill(); g.strokeStyle = 'rgba(220,250,255,.75)'; g.lineWidth = 0.07; g.save(); g.clip(); g.beginPath(); for (let y = -0.8; y < 0.9; y += 0.27) { g.moveTo(-1, y); g.lineTo(1, y); } g.stroke(); g.restore(); });
    walk(P, r * 1.25, 7, (p) => { const j = rnd(p.s, Math.floor(ms / 90)) > 0.82 ? r * 0.5 : 0, z = r * (1 - p.a * 0.25), o = r * (0.08 + p.a * 0.3); ctx.globalAlpha = B * (1 - p.a) * 0.9; stamp(ctx, F, p.x + j, p.y, z); stamp(ctx, R, p.x - o + j, p.y, z); stamp(ctx, G, p.x + j, p.y, z); stamp(ctx, A, p.x + o + j, p.y, z); });
  },
  water(c) { // ondas que se abren en el piso y gotas
    const { ctx, P, r, B } = c; soft(c, '#8fe4ff', 0.55, 0.75); const o = pic(ctx, 'w1', D.aro('#c8f4ff')), g = pic(ctx, 'w2', D.gota('#4cc4ff'));
    walk(P, r * 1.3, 8, (p) => { ctx.globalAlpha = B * (1 - p.a) * 0.9; stamp(ctx, o, p.x, p.y, r * (0.35 + p.a * 1.35)); ctx.globalAlpha *= 0.6; stamp(ctx, o, p.x, p.y, r * (0.15 + p.a * 0.85)); });
    walk(P, r * 0.7, 12, (p) => { const h = rnd(p.s, 1), k = h > 0.5 ? 1 : -1, t = p.a * 1.7; if (t > 1) return; const u = r * (0.4 + h) * t; ctx.globalAlpha = B * (1 - t * 0.6); stamp(ctx, g, p.x + p.nx * k * u, p.y + p.ny * k * u - Math.sin(t * Math.PI) * r * 0.7, r * 0.22 * (1.1 - t * 0.4), (t - 0.5) * k); });
  },
  ice(c) { // agujas de hielo que brotan a los dos lados
    const { ctx, P, r, B } = c; soft(c, '#dff6ff', 0.42, 0.95); const f = pic(ctx, 'i1', D.cristal('#bfe8ff', '#7cc4f4', '#ffffff'));
    walk(P, r * 0.55, 16, (p) => { const k = p.s % 2 ? 1 : -1, h = rnd(p.s, 1), g = Math.min(1, p.a * 7 + 0.1), z = r * (0.32 + h * 0.42) * g; ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 2.2); stamp(ctx, f, p.x + p.nx * k * z * 0.95, p.y + p.ny * k * z * 0.95, z, Math.atan2(p.ny * k, p.nx * k) + Math.PI / 2 + (h - 0.5) * 0.9, 0.8); });
  },
  quartz(c) { // facetas: una cinta quebrada que se astilla
    const { ctx, P, r, B, ms } = c, q = []; walk(P, r * 0.85, 11, (p) => { const k = p.s % 2 ? 1 : -1, w = r * (0.5 + rnd(p.s, 1) * 0.35) * (1 - p.a * 0.75) * k; q.push(p.x + p.nx * w, p.y + p.ny * w, p.a, p.s); });
    const cols = ['#5a1cb0', '#9a4cf0', '#d29cff', '#f6e8ff'];
    for (let i = 0; i + 8 < q.length; i += 4) { const t = pathOf(ctx); t.moveTo(q[i], q[i + 1]); t.lineTo(q[i + 4], q[i + 5]); t.lineTo(q[i + 8], q[i + 9]); t.closePath(); const k = Math.floor(rnd(q[i + 3], 4) * 3 + (Math.sin(ms * 0.006 + q[i + 3] * 2) > 0.75 ? 1 : 0)); ctx.globalAlpha = B * (1 - q[i + 2]) * 0.9; ctx.fillStyle = cols[k]; ctx.fill(t); ctx.lineWidth = r * 0.05; ctx.strokeStyle = '#ffffff'; ctx.stroke(t); }
  },
  gold(c) { // oro líquido y destellos
    const { ctx, P, r, B, ms } = c; ctx.globalAlpha = B; ctx.fillStyle = fade(ctx, P, 0, '#b8780e', 0.95, 0.6, '#d8961e', 0.8, 1, '#ffd75a', 0); ctx.fill(tape(ctx, P, (a) => r * 0.6 * (1 - a))); ctx.fillStyle = fade(ctx, P, 0, '#fff6c8', 1, 0.5, '#ffd75a', 0.95, 1, '#ffd75a', 0); ctx.fill(tape(ctx, P, (a) => r * 0.22 * (1 - a), (a, i) => Math.sin(P.d[i] / (r * 0.9)) * r * 0.2 * (1 - a)));
    const s = pic(ctx, 'o1', D.chispa('#ffe27a')); walk(P, r * 0.55, 16, (p) => { const h = rnd(p.s, 1), o = (h - 0.5) * r * 2; ctx.globalAlpha = B * (1 - p.a) * Math.abs(Math.sin(ms * 0.008 + p.s * 1.7)); stamp(ctx, s, p.x + p.nx * o, p.y + p.ny * o + p.a * r * 0.5, r * (0.18 + h * 0.3)); });
  },
  neon(c) { // dos tubos parejos, como los de un cartel
    const { ctx, P, r, B } = c; ctx.lineCap = ctx.lineJoin = 'round';
    for (const [col, k] of [['#00e8ff', 0.5], ['#ff2ad4', -0.5]]) { const l = line(ctx, P, () => r * k); for (const [w, a, cc] of [[0.55, 0.22, col], [0.24, 0.9, col], [0.08, 1, '#ffffff']]) { ctx.globalAlpha = B * a; ctx.lineWidth = r * w; ctx.strokeStyle = fade(ctx, P, 0, cc, 1, 0.8, cc, 0.9, 1, cc, 0); ctx.stroke(l); } }
  },
  orb(c) { // runas que quedan flotando y se apagan de a una
    const { ctx, P, r, B, ms } = c; soft(c, '#5a48ff', 0.75, 0.55); braid(c, ['#5fe8ff'], 0.4, 0.09, 1.3, 0.008); const R = [0, 1, 2].map((k) => pic(ctx, `ru${k}`, D.runa('#c8f8ff', k)));
    walk(P, r * 1.35, 7, (p) => { ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 1.8); stamp(ctx, R[Math.abs(p.s) % 3], p.x, p.y, r * (0.72 - p.a * 0.32), ms * 0.002 * (p.s % 2 ? 1 : -1) + p.s); });
  },
  circuit(c) { // pistas en ángulo recto con un pulso que corre
    const { ctx, P, r, B, ms } = c, u = r * 0.62, sn = (v) => Math.round(v / u) * u, q = pathOf(ctx), q2 = pathOf(ctx), nodes = []; let px = P.x[0], py = P.y[0]; q.moveTo(px, py);
    let n = 0; const pts = []; walk(P, r * 0.9, 13, (p) => pts.push(sn(p.x), sn(p.y), p.a, p.s));
    for (let i = pts.length - 4; i >= 0; i -= 4) { const x = pts[i], y = pts[i + 1]; if (Math.abs(x - px) + Math.abs(y - py) < 0.1) continue; if (pts[i + 3] % 2) q.lineTo(x, py); else q.lineTo(px, y); q.lineTo(x, y); if (n++ % 2 === 0) { const k = pts[i + 3] % 4 < 2 ? 1 : -1; q2.moveTo(x, y); q2.lineTo(x, y + k * u); q2.lineTo(x - u, y + k * u); nodes.push(x - u, y + k * u, pts[i + 2]); } else nodes.push(x, y, pts[i + 2]); px = x; py = y; }
    ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.globalAlpha = B; ctx.lineWidth = r * 0.17; ctx.strokeStyle = fade(ctx, P, 0, '#19c67c', 0.95, 0.7, '#19c67c', 0.7, 1, '#19c67c', 0); ctx.stroke(q); ctx.lineWidth = r * 0.1; ctx.stroke(q2);
    ctx.setLineDash([r * 0.7, r * 2.6]); ctx.lineDashOffset = ms * 0.03 * r / 10; ctx.lineWidth = r * 0.13; ctx.strokeStyle = fade(ctx, P, 0, '#e8fff4', 1, 1, '#e8fff4', 0); ctx.stroke(q); ctx.setLineDash([]);
    ctx.fillStyle = '#8dffc8'; for (let i = 0; i < nodes.length; i += 3) { ctx.globalAlpha = B * (1 - nodes[i + 2]); ctx.fillRect(nodes[i] - r * 0.14, nodes[i + 1] - r * 0.14, r * 0.28, r * 0.28); }
  },
  earth(c) { // nubes blancas y una luna que la persigue
    const { ctx, P, r, B, ms } = c; soft(c, '#5cb8ff', 0.8, 0.6); const n = pic(ctx, 'e1', D.humo('#ffffff'));
    walk(P, r * 0.8, 11, (p) => { const o = (rnd(p.s, 1) - 0.5) * r * 1.1; ctx.globalAlpha = B * (1 - p.a) * 0.95; stamp(ctx, n, p.x + p.nx * o, p.y + p.ny * o, r * (0.5 + p.a * 0.35), rnd(p.s, 2) * TAU); });
    const m = pic(ctx, 'e2', (g) => { ball(g, 0, 0, 0.9); g.fillStyle = '#e4e4ea'; g.fill(); g.fillStyle = '#b4b4be'; ball(g, 0.25, -0.2, 0.24); g.fill(); ball(g, -0.3, 0.3, 0.17); g.fill(); }), i = Math.min(P.n - 1, Math.round(P.n * 0.4)), q = normal(P, i), o = Math.sin(ms * 0.005) * r * 1.1; ctx.globalAlpha = B; stamp(ctx, m, P.x[i] + q.x * o, P.y[i] + q.y * o, r * 0.27);
  },
  neptune(c) { // rachas de viento de distinto largo
    const { ctx, P, r, B, ms } = c; ctx.lineCap = 'round'; soft(c, '#2a6cff', 0.85, 0.4);
    [[-0.78, 0.11, '#9ad0ff', 0.7], [-0.4, 0.2, '#4c8cff', 1], [0, 0.13, '#e8f6ff', 0.8], [0.38, 0.22, '#2f6cf0', 1], [0.76, 0.1, '#bfe4ff', 0.6]].forEach(([k, w, col, l], j) => { ctx.globalAlpha = B; ctx.lineWidth = r * w; ctx.strokeStyle = fade(ctx, P, 0, col, 0.95, l * 0.6, col, 0.8, l, col, 0); ctx.stroke(line(ctx, P, (a, i) => r * k + Math.sin(P.d[i] / (r * 1.8) - ms * 0.004 + j) * r * 0.16 * a)); });
  },
  gasgiant(c) { stripes(c, ['#b8683a', '#f6e6c6', '#d08a4c', '#fff2d8', '#a8522c'], 0.9, 0.95, 0.35); },
  saturn(c) { // anillos que se van abriendo atrás
    const { ctx, P, r, B } = c; soft(c, '#e8cf9a', 0.5, 0.75); const a = pic(ctx, 's1', (g) => { g.lineWidth = 0.13; g.strokeStyle = '#f4dfb0'; ball(g, 0, 0, 0.9); g.stroke(); g.lineWidth = 0.09; g.strokeStyle = '#c49a5c'; ball(g, 0, 0, 0.7); g.stroke(); });
    walk(P, r * 1.15, 8, (p) => { ctx.globalAlpha = B * (1 - p.a); stamp(ctx, a, p.x, p.y, r * (0.8 + p.a * 0.95), p.dir, 0.34); });
  },
  disco(c) { // espejitos de colores que giran y brillan
    const { ctx, P, r, B, ms } = c, m = J(ctx, ['#ff3cac', '#3cc8ff', '#ffe23c', '#9a5cff', '#5cff9a'], 'espejo');
    walk(P, r * 0.36, 24, (p) => { const h = rnd(p.s, 1), o = (h - 0.5) * r * (1.3 + p.a * 1.4), f = Math.cos(ms * 0.009 + p.s * 2.1); ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 1.8) * (0.45 + 0.55 * Math.abs(f)); stamp(ctx, m[Math.floor(rnd(p.s, 2) * 5)], p.x + p.nx * o, p.y + p.ny * o, r * (0.2 + h * 0.12), p.s, Math.max(0.2, Math.abs(f))); });
  },
  star(c) { // arcoíris con estrellas
    stripes(c, ['#ff4a5c', '#ff9a2a', '#ffe23c', '#4cdc6a', '#3ca0ff', '#a05cff'], 0.78, 0.85); drops(c, [pic(c.ctx, 'st', D.estrella('#fff3a0', '#ffb000'))], { each: 1.25, max: 8, size: 0.36, wide: 2.2, turn: 3 });
  },

  /* Las que no llevan halo. */
  soccer(c) { // cuatro rayitas en un solo trazo: es la pelota más usada, tiene que ser la más barata
    const { ctx, P, r, B } = c, p = pathOf(ctx), e = P.n - 1;
    for (const [k, l, w] of [[-0.72, 0.7, 0.065], [-0.25, 1, 0.1], [0.25, 0.85, 0.1], [0.72, 0.6, 0.065]]) for (let v = 1; v >= -1; v -= 2) for (let q = 0; q <= e; q++) {
      const i = v > 0 ? q : e - q, a = P.a[i], n = normal(P, i), o = r * k * (1 - a * 0.4) + v * r * w * Math.max(0, 1 - a / l);
      if (v > 0 && !q) p.moveTo(P.x[i] + n.x * o, P.y[i] + n.y * o); else p.lineTo(P.x[i] + n.x * o, P.y[i] + n.y * o);
    }
    ctx.globalAlpha = B * 0.72; ctx.fillStyle = '#ffffff'; ctx.fill(p);
    drops(c, [pic(ctx, 'ps', D.pasto)], { each: 2, max: 4, size: 0.32, wide: 1.8, fall: 0.5, turn: 4 });
  },
  triangles(c) { soft(c, '#ffffff', 0.4, 0.55); drops(c, J(c.ctx, ['#ffffff', '#ff5a5f', '#4dabff'], 'triangulo'), { each: 0.85, max: 11, size: 0.42, wide: 1.2, turn: 5 }); },
  vintage(c) { const { ctx, P, r, B } = c, h = pic(ctx, 'vt', D.humo('#c9a27a')); walk(P, r * 0.9, 9, (p) => { ctx.globalAlpha = B * (1 - p.a); stamp(ctx, h, p.x + p.nx * (rnd(p.s, 1) - 0.5) * r, p.y + p.ny * (rnd(p.s, 1) - 0.5) * r + p.a * r * 0.3, r * (0.65 + p.a * 0.7), 0); }); },
  tennis(c) { const { ctx, P, r, B } = c; soft(c, '#d8f23c', 0.95, 0.75); ctx.globalAlpha = B; ctx.lineWidth = r * 0.15; ctx.strokeStyle = fade(ctx, P, 0, '#ffffff', 1, 0.6, '#ffffff', 0.7, 1, '#ffffff', 0); ctx.stroke(line(ctx, P, (a, i) => Math.sin(P.d[i] / (r * 0.95)) * r * 0.5 * (1 - a))); },
  basket(c) { const { ctx, P, r, B } = c, b = pic(ctx, 'bk', (g) => { ball(g, 0, 0, 0.9); g.fillStyle = '#f08a3c'; g.fill(); g.lineWidth = 0.11; g.strokeStyle = '#3a1a08'; g.stroke(); g.beginPath(); g.moveTo(-0.9, 0); g.lineTo(0.9, 0); g.moveTo(0, -0.9); g.lineTo(0, 0.9); g.stroke(); }); walk(P, r * 1.2, 7, (p) => { ctx.globalAlpha = B * (1 - p.a) * 0.75; stamp(ctx, b, p.x, p.y - Math.abs(Math.sin(p.s * 1.57)) * r * 0.45, r * (0.86 - p.a * 0.5), p.s * 0.7); }); },
  volley(c) { stripes(c, ['#ffd83c', '#f6f6f6', '#2f6cf0'], 0.78, 0.9); },
  baseball(c) { const { ctx, P, r, B } = c; soft(c, '#fff8ec', 0.75, 0.9); ctx.strokeStyle = '#e0343c'; ctx.lineWidth = r * 0.1; ctx.lineCap = 'round'; walk(P, r * 0.42, 18, (p) => { const q = pathOf(ctx); q.moveTo(p.x + p.nx * r * 0.3 - p.ny * r * 0.16, p.y + p.ny * r * 0.3 + p.nx * r * 0.16); q.lineTo(p.x, p.y); q.lineTo(p.x - p.nx * r * 0.3 - p.ny * r * 0.16, p.y - p.ny * r * 0.3 + p.nx * r * 0.16); ctx.globalAlpha = B * (1 - p.a); ctx.stroke(q); }); },
  golf(c) { soft(c, '#ffffff', 0.35, 0.5); drops(c, [pic(c.ctx, 'hy', D.hoyuelo)], { each: 0.55, max: 16, size: 0.24, wide: 1.5, shrink: 0.7 }); },
  bowling(c) { const { ctx, P, r, B, ms } = c; stripes(c, ['#0c1a5c', '#2f48d8', '#0c1a5c'], 0.72, 0.9); ctx.globalAlpha = B; ctx.lineWidth = r * 0.12; ctx.strokeStyle = fade(ctx, P, 0, '#dfe6ff', 1, 1, '#dfe6ff', 0); ctx.setLineDash([r * 1.1, r * 0.9]); ctx.lineDashOffset = ms * 0.02; ctx.stroke(line(ctx, P, (a) => -r * 0.25 * (1 - a))); ctx.setLineDash([]); },
  beach(c) { const { ctx, P, r, B } = c, cols = ['#e5483f', '#ffffff', '#f2c230', '#3b8be0'], n = P.n; for (let k = 0; k < 4; k++) { ctx.globalAlpha = B * 0.95; ctx.fillStyle = fade(ctx, P, 0, cols[k], 1, 1, cols[k], 0); ctx.fill(tape(ctx, P, (a, i) => (Math.floor(P.d[i] / (r * 0.9)) % 4 === k ? r * 0.72 * (1 - a) : 0))); } void n; },
  eight(c) { const { ctx } = c; soft(c, '#0a0a10', 0.9, 0.9); drops(c, [pic(ctx, '8', (g) => { ball(g, 0, 0, 0.85); g.fillStyle = '#ffffff'; g.fill(); g.fillStyle = '#0a0a10'; g.font = 'bold 1.3px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('8', 0, 0.08); })], { each: 1.35, max: 7, size: 0.36, wide: 0.4, turn: 2 }); },
  moon(c) { const { ctx, P, r, B } = c, h = pic(ctx, 'ln', D.humo('#d0d0da')), k = pic(ctx, 'cr', (g) => { ball(g, 0, 0, 0.8); g.fillStyle = 'rgba(70,70,84,.55)'; g.fill(); g.lineWidth = 0.16; g.strokeStyle = 'rgba(235,235,245,.8)'; g.beginPath(); g.arc(0, 0, 0.8, 2.6, 5.6); g.stroke(); }); walk(P, r * 0.8, 11, (p) => { ctx.globalAlpha = B * (1 - p.a); stamp(ctx, h, p.x, p.y, r * (0.7 + p.a * 0.4), p.s); stamp(ctx, k, p.x + p.nx * (rnd(p.s, 1) - 0.5) * r, p.y + p.ny * (rnd(p.s, 1) - 0.5) * r, r * (0.16 + rnd(p.s, 2) * 0.2)); }); },
  pumpkin(c) { soft(c, '#ff7a14', 0.6, 0.6); const { ctx, P, r, B, ms } = c, b = pic(ctx, 'mu', D.murcielago); walk(P, r * 1.3, 7, (p) => { const k = p.s % 2 ? 1 : -1; ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 2); stamp(ctx, b, p.x + p.nx * k * r * p.a * 1.3, p.y + p.ny * k * r * p.a * 1.3 - p.a * r * 0.6, r * 0.52, 0.001, 0.55 + 0.45 * Math.abs(Math.sin(ms * 0.014 + p.s))); }); },
  melon(c) { stripes(c, ['#2f9a3c', '#f2ffe0', '#ff4a5c'], 0.62, 0.85); drops(c, [pic(c.ctx, 'sm', D.semilla('#241008', '#8a6a50'))], { each: 0.75, max: 11, size: 0.2, wide: 1.5, along: true }); },
  eye(c) { soft(c, '#ffe4e4', 0.4, 0.7); drops(c, [pic(c.ctx, 'vn', D.vena)], { each: 0.7, max: 11, size: 0.52, wide: 0.9, along: true }); },
  argentina(c) { stripes(c, ['#6cb4ee', '#ffffff', '#6cb4ee'], 0.8, 0.95, 0.4); drops(c, [pic(c.ctx, 'so', D.chispa('#ffc52a'))], { each: 1.9, max: 5, size: 0.3, wide: 0.1 }); },
  yinyang(c) { braid(c, ['#0a0a10', '#ffffff'], 0.42, 0.5, 1.15, 0.006); },
  smile(c) { soft(c, '#ffd43b', 0.4, 0.55); drops(c, [pic(c.ctx, 'ca', D.cara)], { each: 1.15, max: 8, size: 0.42, wide: 1, turn: 2, shrink: 0.7 }); },
  donut(c) { soft(c, '#ff9ad8', 0.55, 0.7); drops(c, J(c.ctx, ['#ffffff', '#5ce0ff', '#ffe23c', '#7dff8a', '#ff4a8c'], 'granito'), { each: 0.36, max: 22, size: 0.19, wide: 2, turn: 4, hold: 3 }); },
  checker(c) { const { ctx, P, r, B } = c, A = pathOf(ctx), Z = pathOf(ctx); walk(P, r * 0.62, 16, (p) => { const q = r * 0.31, tx = -p.ny * q, ty = p.nx * q; for (const v of [-1, 1]) { const T2 = (p.s + (v > 0 ? 1 : 0)) & 1 ? A : Z, x = p.x + p.nx * v * q, y = p.y + p.ny * v * q, ux = p.nx * q, uy = p.ny * q; T2.moveTo(x + ux + tx, y + uy + ty); T2.lineTo(x - ux + tx, y - uy + ty); T2.lineTo(x - ux - tx, y - uy - ty); T2.lineTo(x + ux - tx, y + uy - ty); T2.closePath(); } }); ctx.globalAlpha = B * 0.92; for (const [T2, col] of [[A, '#ffffff'], [Z, '#101014']]) { ctx.fillStyle = fade(ctx, P, 0, col, 1, 0.6, col, 0.8, 1, col, 0); ctx.fill(T2); } },
  candy(c) { braid(c, ['#ff2a4a', '#ffffff'], 0.32, 0.42, 0.9, 0.007); },
  heart(c) { soft(c, '#ff5a8a', 0.4, 0.55); const { ctx, P, r, B } = c, h = pic(ctx, 'co', D.corazon('#ff3c6e', '#ffd0dc')); walk(P, r * 0.85, 11, (p) => { const k = rnd(p.s, 1); ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 1.7); stamp(ctx, h, p.x + p.nx * (k - 0.5) * r * 1.4 + Math.sin(p.a * 7 + p.s) * r * 0.2, p.y + p.ny * (k - 0.5) * r * 1.4 - p.a * r * 1.2, r * (0.24 + k * 0.24), Math.sin(p.s) * 0.4); }); },
  peso(c) { const { ctx, P, r, B, ms } = c, m = pic(ctx, 'mo', D.moneda); soft(c, '#ffe08a', 0.35, 0.6); walk(P, r * 0.95, 9, (p) => { const k = rnd(p.s, 1); ctx.globalAlpha = B * Math.min(1, (1 - p.a) * 2); stamp(ctx, m, p.x + p.nx * (k - 0.5) * r * 1.5, p.y + p.ny * (k - 0.5) * r * 1.5 - Math.abs(Math.sin(p.a * 7)) * r * 0.6 * (1 - p.a), r * 0.38, 0.001, 0.25 + 0.75 * Math.abs(Math.cos(ms * 0.007 + p.s))); }); },
  io(c) { const { ctx, P, r, B } = c, y = pic(ctx, 'io', D.humo('#ffe23c')), g = pic(ctx, 'io2', D.humo('#ff8a1e')); walk(P, r * 0.7, 13, (p) => { const k = p.s % 2 ? 1 : -1; ctx.globalAlpha = B * (1 - p.a); stamp(ctx, p.a > 0.45 ? g : y, p.x + p.nx * k * r * p.a, p.y + p.ny * k * r * p.a, r * (0.5 + p.a * 0.65), p.s); }); },
  asteroid(c) { soft(c, '#a89a8c', 0.7, 0.5); drops(c, [pic(c.ctx, 'rc', D.roca)], { each: 0.55, max: 15, size: 0.3, wide: 2, turn: 5, shrink: 0.65 }); },
  orange(c) { soft(c, '#ffa62a', 0.5, 0.7); drops(c, [pic(c.ctx, 'gn', D.gajo('#ff8a14', '#ffb03c'))], { each: 1, max: 9, size: 0.42, wide: 1.4, turn: 4 }); },
  grapefruit(c) { soft(c, '#ff8a7a', 0.5, 0.65); drops(c, [pic(c.ctx, 'gp', D.gajo('#ffc04a', '#ff5a5a')), pic(c.ctx, 'gg', D.gota('#ff7a6a'))], { each: 0.8, max: 11, size: 0.38, wide: 1.6, turn: 3, fall: 0.6 }); },
  pomegranate(c) { drops(c, [pic(c.ctx, 'gr', D.semilla('#d0123c', '#ff9ab0'))], { each: 0.34, max: 24, size: 0.24, wide: 1.8, turn: 2, fall: 0.5 }); },
  coconut(c) { stripes(c, ['#6a4428', '#ffffff', '#6a4428'], 0.55, 0.8); drops(c, [pic(c.ctx, 'lc', D.gota('#ffffff'))], { each: 0.95, max: 9, size: 0.26, wide: 1.8, fall: 0.8, along: true }); },
  apple(c) { soft(c, '#ff5a4a', 0.5, 0.65); drops(c, [pic(c.ctx, 'hj', D.hoja('#58b83c', '#2f7a1e'))], { each: 0.95, max: 9, size: 0.42, wide: 1.6, turn: 3 }); },
  lychee(c) { drops(c, [pic(c.ctx, 'p1', D.hoja('#ffb0c4', '#ff7a9c')), pic(c.ctx, 'p2', D.hoja('#ff8aa8', '#e04a78'))], { each: 0.5, max: 17, size: 0.32, wide: 1.9, turn: 4, fall: 0.4 }); }
};
/* El camino llega con hasta 96 puntos (uno por cuadro): dibujado con todos no se ve mejor y cuesta el triple. */
const thin = { x: new Float32Array(64), y: new Float32Array(64), a: new Float32Array(64), d: new Float64Array(64), n: 0 };
function lighten(P, r) {
  const e = P.n - 1, want = Math.max(12, Math.min(44, Math.ceil((P.d[0] - P.d[e]) / (r * 0.6))));
  if (P.n <= want + 4) return P;
  for (let k = 0; k <= want; k++) { const i = Math.round(k * e / want); thin.x[k] = P.x[i]; thin.y[k] = P.y[i]; thin.a[k] = P.a[i]; thin.d[k] = P.d[i]; }
  thin.n = want + 1;
  return thin;
}
const plain = (c, col) => { soft(c, col, 0.8, 0.7); soft(c, col, 0.36, 0.9); };

/**
 * Pinta la estela. `P`: { x, y, a, d, n }. `B`: fuerza total (0 a 1). `tint`: el color elegido por
 * el jugador, que reemplaza a la estela propia en las pelotas que no llevan efecto.
 */
function paint(ctx, style, P, r, ms, B, tint) {
  if (P.n < 3 || !(B > 0.004)) return;
  const al = ctx.globalAlpha, c = { ctx, P: lighten(P, r), r, ms, B: B * al };
  ctx.save();
  try { const f = !tint && T[style]; if (f) f(c); else plain(c, tint || '#ffffff'); } finally { ctx.restore(); ctx.globalAlpha = al; }
}
const api = { paint, has: (s) => !!T[s], STYLES: Object.keys(T) };
if (typeof module === 'object' && module.exports && typeof require === 'function') module.exports = api; else root.TL_BALL_TRAILS = api;
})(typeof window !== 'undefined' ? window : globalThis);
