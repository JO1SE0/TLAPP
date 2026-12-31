'use strict';

(function (root) {
// Small Canvas-only effect: no WebGL context, timers or changes to game physics.
const rolls = new WeakMap();
function motion(ctx, x, y, radius, now) {
  let s = rolls.get(ctx);
  if (!s || now - s.at > 500 || Math.hypot(x - s.x, y - s.y) > radius * 12) {
    s = { x, y, at: now, a: 0, b: 0, m: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
    rolls.set(ctx, s);
  }
  s.a = (s.a + (x - s.x) / radius) % (Math.PI * 2);
  s.b = (s.b - (y - s.y) / radius) % (Math.PI * 2);
  // Un poco más de giro que el real: a la velocidad del juego se lee mejor.
  roll(s.m, 1.3 * (x - s.x) / radius, -1.3 * (y - s.y) / radius);
  s.x = x; s.y = y; s.at = now;
  return s;
}
/**
 * Gira la orientación `m` (matriz 3×3 por filas) lo que rueda la pelota al
 * moverse: `th` alrededor del eje vertical (ir de lado) y `ph` alrededor del
 * horizontal (ir hacia arriba o abajo). Los ejes son los de la pantalla, así el
 * giro se compone sin ángulos de Euler y la pelota puede dar toda la vuelta.
 */
function roll(m, th, ph) {
  if (!th && !ph) return;
  const ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(ph), sp = Math.sin(ph);
  // Rx(ph) · Ry(th), y eso por la orientación que ya tenía.
  const a = [ct, 0, st, sp * st, cp, -sp * ct, -cp * st, sp, cp * ct];
  const out = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i * 3 + j] = a[i * 3] * m[j] + a[i * 3 + 1] * m[3 + j] + a[i * 3 + 2] * m[6 + j];
    }
  }
  // Se vuelve a ortonormalizar: tantas multiplicaciones juntas se van desviando.
  let n = Math.hypot(out[0], out[1], out[2]);
  for (let j = 0; j < 3; j++) out[j] /= n;
  const d = out[0] * out[3] + out[1] * out[4] + out[2] * out[5];
  for (let j = 0; j < 3; j++) out[3 + j] -= d * out[j];
  n = Math.hypot(out[3], out[4], out[5]);
  for (let j = 0; j < 3; j++) out[3 + j] /= n;
  out[6] = out[1] * out[5] - out[2] * out[4];
  out[7] = out[2] * out[3] - out[0] * out[5];
  out[8] = out[0] * out[4] - out[1] * out[3];
  for (let i = 0; i < 9; i++) m[i] = out[i];
}

/** Pasa un dibujo (imagen o canvas) a una textura cuadrada de lado `size`. */
function textureOf(doc, source, size) {
  const c = doc.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  g.clip();
  g.drawImage(source, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size).data;
  c.width = 0;
  return { size, data };
}

/*
 * Los lienzos de trabajo: uno por tamaño (la vista previa muestra varias a la vez y con uno solo
 * se rehacía en cada dibujo, que era lo que la trababa). Cada uno guarda, ya resuelto, qué punto
 * de la esfera hay en cada píxel: eso no cambia nunca y era la mitad del trabajo.
 */
const pool = new Map();
function workOf(doc, D) {
  let w = pool.get(D);
  if (w) return w;
  if (pool.size > 7) pool.delete(pool.keys().next().value);
  const cv = doc.createElement('canvas');
  cv.width = cv.height = D;
  const g = cv.getContext('2d'), img = g.createImageData(D, D), at = [], us = [], vs = [], ws = [];
  for (let py = 0, o = 0; py < D; py++) for (let px = 0; px < D; px++, o++) {
    const u = ((px + 0.5) / D) * 2 - 1, v = ((py + 0.5) / D) * 2 - 1, d = u * u + v * v;
    if (d > 1) continue;
    at.push(o); us.push(u); vs.push(v); ws.push(Math.sqrt(1 - d));
  }
  w = { cv, g, img, out: new Uint32Array(img.data.buffer), at: Uint32Array.from(at), u: Float32Array.from(us), v: Float32Array.from(vs), w: Float32Array.from(ws), m: null, tex: null };
  pool.set(D, w);
  return w;
}
// Giro mínimo (en la matriz) que justifica recalcular la esfera: ~0,25°, o sea menos de
// una décima de píxel en el borde de una pelota de tamaño normal. No se nota.
const REDRAW_EPS = 0.004;

/**
 * La pelota como esfera de verdad. Para cada píxel del círculo se busca qué
 * punto de la esfera hay ahí (proyección ortogonal), se lo gira con la
 * orientación de la pelota y se lee el color de esa parte del dibujo. El dibujo
 * se toma como las DOS caras de la pelota —frente y dorso, espejado— y se
 * mezclan cerca del borde para que no se note la costura: al rodar, el
 * estampado se corre, se achata hacia el borde, pasa por atrás y vuelve.
 *
 * Cuesta un recorrido por los píxeles de la pelota (unas pocas decenas por lado)
 * y sólo corre cuando hay pelota 3D con estilo o imagen.
 */
function sphere(ctx, x, y, r, s, tex) {
  const doc = ctx.canvas.ownerDocument;
  const t = ctx.getTransform ? ctx.getTransform() : null;
  // La escala real, aunque la cancha esté girada (vista vertical: ahí `a` vale 0).
  const sc = (t && Math.hypot(t.a, t.b)) || 1;
  const D = Math.max(8, Math.min(144, Math.round(2 * r * sc)));
  const W = workOf(doc, D), work = W.cv, workImage = W.img, lastM = W.m;
  const m = s.m;
  /*
   * Con FPS altos la pelota se redibuja cientos de veces por segundo y entre un
   * cuadro y el siguiente casi no gira. Si la orientación cambió menos que
   * `REDRAW_EPS`, se vuelve a estampar el mismo lienzo y no se recorren los
   * píxeles otra vez: es la parte cara.
   */
  let same = lastM && W.tex === tex;
  if (same) {
    for (let i = 0; i < 9; i++) if (Math.abs(m[i] - lastM[i]) > REDRAW_EPS) { same = false; break; }
  }
  if (same) {
    ctx.drawImage(work, x - r, y - r, r * 2, r * 2);
    return;
  }
  W.m = m.slice();
  W.tex = tex;
  const out = workImage.data;
  if (tex.cube) { sphereCube(W, m, tex); W.g.putImageData(workImage, 0, 0); ctx.drawImage(work, x - r, y - r, r * 2, r * 2); return; }
  const T = tex.size, src = tex.data;
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8];
  let o = 0;
  for (let py = 0; py < D; py++) {
    const v = ((py + 0.5) / D) * 2 - 1;
    for (let px = 0; px < D; px++, o += 4) {
      const u = ((px + 0.5) / D) * 2 - 1;
      const d = u * u + v * v;
      if (d > 1) { out[o + 3] = 0; continue; }
      const w = Math.sqrt(1 - d);
      // q = Rᵀ · (u, v, w): el punto de la pelota que mira hacia nosotros.
      // Se lee un pelito adentro del dibujo: justo en su borde los píxeles son
      // semitransparentes y dejaban puntitos en la costura entre frente y dorso.
      const qx = (m0 * u + m3 * v + m6 * w) * 0.955;
      const qy = (m1 * u + m4 * v + m7 * w) * 0.955;
      const qz = m2 * u + m5 * v + m8 * w;
      const row = Math.min(T - 1, ((qy + 1) * 0.5 * T) | 0) * T;
      const fi = (row + Math.min(T - 1, ((qx + 1) * 0.5 * T) | 0)) * 4;
      out[o + 3] = 255;
      if (qz >= 0.2) {
        out[o] = src[fi]; out[o + 1] = src[fi + 1]; out[o + 2] = src[fi + 2];
      } else {
        const bi = (row + Math.min(T - 1, ((1 - qx) * 0.5 * T) | 0)) * 4;
        if (qz <= -0.2) {
          out[o] = src[bi]; out[o + 1] = src[bi + 1]; out[o + 2] = src[bi + 2];
        } else {
          const k = (qz + 0.2) / 0.4;
          out[o] = src[bi] + (src[fi] - src[bi]) * k;
          out[o + 1] = src[bi + 1] + (src[fi + 1] - src[bi + 1]) * k;
          out[o + 2] = src[bi + 2] + (src[fi + 2] - src[bi + 2]) * k;
        }
      }
    }
  }
  W.g.putImageData(workImage, 0, 0);
  ctx.drawImage(work, x - r, y - r, r * 2, r * 2);
}

/*
 * Con un modelo de verdad (ball-models.js): para cada píxel, el punto de la
 * esfera que mira hacia nosotros, girado con la pelota, y su color en el cubo.
 * Ni costuras ni estiramientos: el dibujo existe en toda la esfera.
 * Ejes del cubo: ver `texelDir` en ball-models.js (la inversa exacta).
 */
function sphereCube(W, m, tex) {
  const n = tex.n, nn = n * n, h = n / 2, max = n - 1, N = W.at.length, at = W.at, U = W.u, V = W.v, Z = W.w, out = W.out;
  let src = tex.packed;
  if (!src) {
    // Un número por punto en vez de tres bytes: se lee y se escribe de una.
    const d = tex.data;
    src = tex.packed = new Uint32Array(d.length / 3);
    for (let i = 0, k = 0; i < src.length; i++, k += 3) src[i] = (255 << 24) | (d[k + 2] << 16) | (d[k + 1] << 8) | d[k];
  }
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8];
  for (let q = 0; q < N; q++) {
    const u = U[q], v = V[q], w = Z[q];
    const qx = m0 * u + m3 * v + m6 * w, qy = m1 * u + m4 * v + m7 * w, qz = m2 * u + m5 * v + m8 * w;
    const ax = qx < 0 ? -qx : qx, ay = qy < 0 ? -qy : qy, az = qz < 0 ? -qz : qz;
    let face, s, t;
    if (ax >= ay && ax >= az) { if (qx > 0) { face = 0; s = -qz / ax; } else { face = 1; s = qz / ax; } t = -qy / ax; } else if (ay >= az) { if (qy > 0) { face = 2; s = qx / ay; t = qz / ay; } else { face = 3; s = qx / ay; t = -qz / ay; } } else if (qz > 0) { face = 4; s = qx / az; t = -qy / az; } else { face = 5; s = -qx / az; t = -qy / az; }
    let i = ((s + 1) * h) | 0, j = ((t + 1) * h) | 0;
    if (i > max) i = max; if (j > max) j = max;
    out[at[q]] = src[face * nn + j * n + i];
  }
}

function surface(ctx, x, y, r, s) {
  // Use Path2D so the game's current circle remains intact for its outline.
  const Path = ctx.canvas.ownerDocument.defaultView.Path2D;
  const ca = Math.cos(s.a), sa = Math.sin(s.a), cb = Math.cos(s.b), sb = Math.sin(s.b);
  ctx.strokeStyle = 'rgba(25,30,40,0.7)';
  ctx.lineWidth = Math.max(0.5, r * 0.07);
  for (let axis = 0; axis < 3; axis++) {
    const line = new Path();
    let visible = false;
    for (let i = 0; i <= 48; i++) {
      const t = i * Math.PI / 24;
      const p = axis === 0 ? [0, Math.cos(t), Math.sin(t)]
        : axis === 1 ? [Math.cos(t), 0, Math.sin(t)] : [Math.cos(t), Math.sin(t), 0];
      const px = ca * p[0] + sa * p[2];
      const z = -sa * p[0] + ca * p[2];
      const py = cb * p[1] - sb * z, pz = sb * p[1] + cb * z;
      if (pz >= 0) {
        if (visible) line.lineTo(x + px * r, y + py * r);
        else line.moveTo(x + px * r, y + py * r);
      }
      visible = pz >= 0;
    }
    ctx.stroke(line);
  }
}
let shadeSheet = null;
function shade(ctx, x, y, r) {
  // La misma luz siempre: se dibuja una vez y se estampa.
  if (!shadeSheet || shadeSheet.ownerDocument !== ctx.canvas.ownerDocument) {
    const S = 128, c = ctx.canvas.ownerDocument.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), h = S / 2, light = g.createRadialGradient(h - h * 0.35, h - h * 0.4, h * 0.05, h, h, h);
    light.addColorStop(0, 'rgba(255,255,255,0.5)');
    light.addColorStop(0.45, 'rgba(255,255,255,0.04)');
    light.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = light; g.fillRect(0, 0, S, S);
    shadeSheet = c;
  }
  ctx.drawImage(shadeSheet, x - r, y - r, r * 2, r * 2);
}
const api = { motion, roll, surface, shade, sphere, textureOf };
if (typeof module === 'object' && module.exports && typeof require === 'function') module.exports = api; else root.TL_BALL_3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
