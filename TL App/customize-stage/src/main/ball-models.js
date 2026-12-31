'use strict';

/*
 * Pelotas 3D modeladas sobre la esfera entera.
 *
 * Antes la pelota 3D usaba el dibujo plano de la miniatura como cara de
 * adelante y el mismo dibujo espejado como cara de atrás. Lo que en el dibujo
 * está cerca del borde viene aplastado, así que al girar se estiraba, y donde se
 * juntaban las dos caras las formas no coincidían.
 *
 * Acá cada estilo es una función de la DIRECCIÓN (un punto de la esfera) a un
 * color: la de fútbol tiene sus 12 pentágonos y 20 hexágonos de verdad, la de
 * tenis su costura que da la vuelta, la Tierra sus continentes. Se calcula una
 * sola vez por estilo en un mapa de cubo (6 caras de N×N) y al dibujar sólo se
 * lee: girar no cuesta más que antes.
 *
 * Ejes: +z mira hacia la pantalla (la cara que coincide con la miniatura), +x a
 * la derecha y +y hacia ABAJO (como el canvas).
 */

(function (root) {
const N = 128; // texels por lado de cada cara del cubo

/* ── Vectores y ruido ───────────────────────────────────────────── */
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
    r += hash3(xi + i, yi + j, zi + k) * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
  }
  return r;
}
function fbm(p, freq, oct, seed) {
  let a = 0.5, f = freq, s = 0, n = 0;
  for (let o = 0; o < oct; o++) {
    s += a * vnoise(p[0] * f + seed * 17.1, p[1] * f + seed * 3.7, p[2] * f - seed * 9.3);
    n += a; a *= 0.5; f *= 2.03;
  }
  return s / n;
}
/** Puntos casi parejos sobre la esfera (espiral de Fibonacci). */
function fibonacci(n, seed) {
  const out = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * g + seed;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}
function randomPoints(n, seed) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = hash3(i, seed, 7) * Math.PI * 2;
    const z = hash3(i, seed, 11) * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    out.push([Math.cos(a) * r, Math.sin(a) * r, z]);
  }
  return out;
}
/** Mejor y segundo mejor coseno contra una lista de centros (celdas de Voronoi). */
function nearest2(p, centers) {
  let b1 = -2, b2 = -2, i1 = -1;
  for (let i = 0; i < centers.length; i++) {
    const d = dot(p, centers[i]);
    if (d > b1) { b2 = b1; b1 = d; i1 = i; } else if (d > b2) b2 = d;
  }
  return { i: i1, d1: b1, d2: b2 };
}

/* ── Sólidos ────────────────────────────────────────────────────── */
// Icosaedro con un vértice mirando a la pantalla (+z): la de fútbol muestra un
// pentágono en el centro, como la miniatura.
const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  // Rotar para que v[5] quede en +z.
  const target = v[5];
  const ax = norm([target[1], -target[0], 0]); // eje perpendicular a target y z
  const ang = Math.acos(target[2]);
  const rot = (p) => { // Rodrigues: rota `ang` alrededor de `ax` (lleva target → +z)
    const c = Math.cos(ang), s = Math.sin(ang), k = ax;
    const kd = dot(k, p);
    const cr = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
    return norm([p[0] * c + cr[0] * s + k[0] * kd * (1 - c), p[1] * c + cr[1] * s + k[1] * kd * (1 - c), p[2] * c + cr[2] * s + k[2] * kd * (1 - c)]);
  };
  v = v.map(rot);
  if (v[5][2] < 0) v = v.map((p) => [p[0], p[1], -p[2]]);
  // Caras: tríos de vértices a distancia de arista.
  const edge = Math.max(...v.slice(1).map((p) => dot(p, v[0])));
  const faces = [];
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) {
    if (dot(v[a], v[b]) > edge - 1e-6 && dot(v[a], v[c]) > edge - 1e-6 && dot(v[b], v[c]) > edge - 1e-6) {
      faces.push(norm([v[a][0] + v[b][0] + v[c][0], v[a][1] + v[b][1] + v[c][1], v[a][2] + v[b][2] + v[c][2]]));
    }
  }
  return { verts: v, faces };
})();

/** Curva de la costura de tenis / béisbol (da la vuelta entera). */
const SEAM = (() => {
  const pts = [];
  const a = 0.5, b = 0.5; // forma clásica: x=a cos t + b cos 3t …
  for (let i = 0; i < 160; i++) {
    const t = (i / 160) * Math.PI * 2;
    const p = norm([a * Math.cos(t) + b * Math.cos(3 * t), a * Math.sin(t) - b * Math.sin(3 * t), 2 * Math.sqrt(a * b) * Math.sin(2 * t)]);
    // Se acuesta para que de frente se vea como en la miniatura (dos arcos a los costados).
    pts.push({ p: [p[0], p[2], p[1]], t });
  }
  return pts;
})();
function seamDist(p) {
  let best = -2, bt = 0;
  for (const s of SEAM) { const d = dot(p, s.p); if (d > best) { best = d; bt = s.t; } }
  return { ang: Math.acos(Math.min(1, best)), t: bt };
}

/* ── Calcomanías: un dibujo plano puesto sobre un casquete ─────── */
/*
 * Para lo que es un DIBUJO (el 8, la carita, el ojo, la moneda…): el centro de
 * la miniatura se pega sobre un casquete chico, donde casi no se deforma. Lo
 * demás de la pelota sigue con su material.
 */
function decal(src, p, center, right, down, alpha, srcFrac) {
  const c = dot(p, center);
  const ca = Math.cos(alpha);
  if (c <= ca) return null;
  const sa = Math.sin(alpha);
  const a = dot(p, right) / sa;
  const b = dot(p, down) / sa;
  const R = src.size / 2;
  const sx = R + a * srcFrac * R;
  const sy = R + b * srcFrac * R;
  const ix = Math.min(src.size - 1, Math.max(0, sx | 0));
  const iy = Math.min(src.size - 1, Math.max(0, sy | 0));
  const k = (iy * src.size + ix) * 4;
  const d = src.data;
  // Borde suave del casquete, para que no quede un recorte.
  const edge = smooth(ca, ca + (1 - ca) * 0.18, c);
  return { c: [d[k], d[k + 1], d[k + 2]], a: (d[k + 3] / 255) * edge };
}
const FRONT = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
const BACK = [[0, 0, -1], [-1, 0, 0], [0, 1, 0]];
function withDecal(base, d) { return d ? mixc(base, d.c, d.a) : base; }

/** Corre el punto con ruido: da formas que fluyen en vez de manchas redondas. */
function warp(p, f, k, seed) {
  const q = [p[0] + (fbm(p, f, 3, seed) - 0.5) * 2 * k, p[1] + (fbm(p, f, 3, seed + 1) - 0.5) * 2 * k, p[2] + (fbm(p, f, 3, seed + 2) - 0.5) * 2 * k], l = Math.hypot(q[0], q[1], q[2]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l];
}

/** Lee el mapa de un planeta (longitud × latitud) en el punto `p`. */
function planet(p, map) {
  if (!map) return [120, 120, 128];
  const u = (Math.atan2(p[0], p[2]) / (Math.PI * 2) + 0.5) * map.w, v = (Math.asin(Math.max(-1, Math.min(1, p[1]))) / Math.PI + 0.5) * map.h;
  const k = (Math.min(map.h - 1, v | 0) * map.w + Math.min(map.w - 1, u | 0)) * 4, d = map.data;
  return [d[k], d[k + 1], d[k + 2]];
}

/** Una fruta: la foto se proyecta desde los tres ejes y se funde, sin costura ni bordes. */
function fruit(p, map) {
  if (!map) return [150, 110, 70];
  const w = [p[2], p[0], p[1]].map((v) => v * v * v * v), k = 1 / (w[0] + w[1] + w[2]), at = (a, b) => {
    const x = Math.min(map.w - 1, ((a * 0.62 + 1) / 2) * map.w | 0), y = Math.min(map.h - 1, ((b * 0.62 + 1) / 2) * map.h | 0); return (y * map.w + x) * 4;
  };
  const i = at(p[0], p[1]), j = at(p[2], p[1]), l = at(p[0], p[2]), d = map.data;
  return [0, 1, 2].map((c) => (d[i + c] * w[0] + d[j + c] * w[1] + d[l + c] * w[2]) * k);
}

/* ── Los modelos ───────────────────────────────────────────────── */
const C = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const RANDOM = {};
const ptsOf = (key, make) => RANDOM[key] || (RANDOM[key] = make());

const MODELS = {
  soccer(p) {
    const cells = ptsOf('soccer', () => ICO.verts.concat(ICO.faces));
    const n = nearest2(p, cells);
    if (n.d1 - n.d2 < 0.012) return [55, 58, 66];
    return n.i < 12 ? [22, 24, 29] : [246, 246, 244];
  },
  triangles(p) {
    p = TRI_ROT(p); // una cara (no un vértice) mirando al frente, como la miniatura
    const n = nearest2(p, ICO.faces);
    if (n.d1 - n.d2 < 0.012) return [236, 236, 240];
    return [[217, 40, 52], [246, 246, 248], [30, 60, 140]][TRI_COLORS()[n.i]];
  },
  vintage(p) { return panelBall(p, [C('#7a4a2a'), C('#8a5632'), C('#6d4024')], [52, 30, 18], 0.35); },
  volley(p) { return panelBall(p, [C('#f3f3f0'), C('#1f4fa8'), C('#f2c418')], [120, 120, 130], 0.05); },
  tennis(p) {
    const s = seamDist(p);
    const fuzz = fbm(p, 9, 3, 2);
    const base = mixc(C('#c9e33a'), C('#e2f25a'), fuzz);
    if (s.ang < 0.05) return mixc([250, 250, 245], base, smooth(0.035, 0.05, s.ang));
    return base;
  },
  baseball(p) {
    const s = seamDist(p);
    const base = mixc(C('#f4f1ea'), C('#e6e1d6'), fbm(p, 6, 2, 3));
    if (s.ang < 0.018) return mixc(C('#cfc8bb'), base, s.ang / 0.018);
    if (s.ang > 0.03 && s.ang < 0.085 && Math.sin(s.t * 110) > 0.15) return C('#d0262f');
    return base;
  },
  basket(p) {
    const base = mixc(C('#e3631e'), C('#c9521a'), fbm(p, 14, 2, 5));
    // Dos círculos máximos (el ecuador y uno de costado) y las dos curvas
    // alrededor del eje que queda libre, un poco girado para que de frente se vea
    // como la miniatura: una línea al medio y dos arcos a los lados.
    const c = Math.cos(0.35), sn = Math.sin(0.35);
    const q = [p[0] * c + p[2] * sn, p[1], -p[0] * sn + p[2] * c];
    const w = 0.022;
    if (Math.abs(q[1]) < w || Math.abs(q[2]) < w) return [28, 22, 20];
    if (Math.abs(Math.abs(q[0]) - 0.72) < w * 1.1) return [28, 22, 20];
    return base;
  },
  golf(p) {
    const pts = ptsOf('golf', () => fibonacci(420, 0.3));
    const n = nearest2(p, pts);
    const ang = Math.acos(Math.min(1, n.d1));
    const base = [246, 246, 246];
    if (ang < 0.07) {
      // Hoyuelo: más oscuro en el lado de arriba a la izquierda (la luz viene de ahí).
      const c = pts[n.i];
      const side = (p[0] - c[0]) * -0.7 + (p[1] - c[1]) * -0.7;
      const k = 1 - ang / 0.07;
      return mixc(base, side > 0 ? [190, 192, 196] : [222, 224, 228], k);
    }
    return base;
  },
  bowling(p) {
    const m = fbm(p, 2.5, 4, 8);
    const swirl = Math.sin((p[0] * 3 + m * 6) + p[1] * 2);
    let c = mixc(C('#0b0d16'), C('#2a2f4a'), clamp01(0.5 + 0.5 * swirl) * 0.8);
    const holes = [[-0.17, -0.28], [0.17, -0.28], [0, 0.05]];
    for (const [hx, hy] of holes) {
      const h = norm([hx, hy, 1]);
      const ang = Math.acos(Math.min(1, dot(p, h)));
      if (ang < 0.085) c = mixc([4, 4, 6], c, smooth(0.06, 0.085, ang));
    }
    return c;
  },
  earth(p) {
    const lat = -p[1]; // arriba = −y
    if (Math.abs(lat) > 0.9 + 0.04 * fbm(p, 5, 2, 1)) return [240, 245, 250];
    const land = fbm(p, 2.2, 5, 4);
    if (land > 0.53) {
      const dry = fbm(p, 6, 2, 9);
      return mixc(C('#3f8f3a'), C('#a08048'), smooth(0.45, 0.7, dry) * (1 - Math.abs(lat)));
    }
    return mixc(C('#1d5fb4'), C('#2b7ad0'), smooth(0.35, 0.53, land));
  },
  moon(p) {
    let g = 150 + 60 * (fbm(p, 4, 4, 6) - 0.5);
    const craters = ptsOf('moon', () => randomPoints(26, 5).map((c, i) => ({ c, r: 0.06 + 0.16 * hash3(i, 2, 3) })));
    for (const k of craters) {
      const ang = Math.acos(Math.min(1, dot(p, k.c)));
      if (ang < k.r) g -= 38 * (1 - ang / k.r);
      else if (ang < k.r * 1.25) g += 28 * (1 - (ang - k.r) / (k.r * 0.25));
    }
    g = Math.max(60, Math.min(230, g));
    return [g, g, g + 6];
  },
  disco(p) {
    const lat = Math.asin(Math.max(-1, Math.min(1, p[1])));
    const rows = 18;
    const ri = Math.floor(((lat + Math.PI / 2) / Math.PI) * rows);
    const cols = Math.max(4, Math.round(36 * Math.cos(((ri + 0.5) / rows) * Math.PI - Math.PI / 2)));
    const lon = Math.atan2(p[0], p[2]);
    const cf = ((lon + Math.PI) / (Math.PI * 2)) * cols;
    const ci = Math.floor(cf);
    const rf = ((lat + Math.PI / 2) / Math.PI) * rows - ri;
    if (rf < 0.1 || cf - ci < 0.1) return [40, 40, 46];
    const b = 120 + 135 * hash3(ri, ci, 4);
    return [b, b, b + 8];
  },
  orb(p) { return spiral(p, C('#1a0f3a'), C('#53e0ff'), 0.6); },
  candy(p) {
    const th = Math.acos(Math.max(-1, Math.min(1, p[2])));
    const s = Math.sin(3 * Math.atan2(p[1], p[0]) + 5 * th);
    return s > 0 ? [216, 32, 50] : [250, 250, 250];
  },
  pumpkin(p) {
    const lon = Math.atan2(p[0], p[2]), rib = Math.abs(Math.cos(5 * lon));
    let c = mixc(C('#9c3f08'), C('#ff8f1c'), 0.25 + 0.75 * Math.pow(rib, 0.6));
    c = mixc(c, C('#ffb04a'), smooth(0.55, 0.8, fbm(p, 6, 3, 12)) * 0.35);
    if (-p[1] > 0.9) c = mixc(C('#3d5a1e'), C('#6b4a22'), fbm(p, 9, 2, 3));
    if (p[2] <= 0) return c;
    // La cara calada: dos ojos, la nariz y una boca con dientes; adentro, la vela.
    const x = Math.abs(p[0]), y = p[1], tri = (cx, top, bot, w) => Math.min(y - top, bot - y, w * (y - top) / (bot - top) - Math.abs(x - cx));
    const curve = 0.2 + 0.42 * (0.42 - x * x), tooth = Math.sin(p[0] * 15) > 0.25 ? 0.075 : 0;
    const mouth = x < 0.62 ? Math.min(y - (curve - 0.13 + (x < 0.45 ? tooth : 0)), curve + 0.12 * (1 - x) - y, 0.62 - x) : -1;
    const d = Math.max(tri(0.32, -0.42, -0.1, 0.19), tri(0, -0.04, 0.09, 0.08), mouth);
    if (d <= -0.035) return c;
    if (d <= 0.012) return C('#3a1604');
    return mixc(C('#ff9a14'), C('#fff0a0'), smooth(0.02, 0.1, d));
  },
  melon(p) {
    const lon = Math.atan2(p[0], p[2]);
    const lat = Math.asin(Math.max(-1, Math.min(1, p[1])));
    const s = Math.sin(9 * lon + 0.8 * Math.sin(5 * lat) + 1.5 * fbm(p, 5, 2, 4));
    return s > 0.25 ? mixc(C('#0f4d16'), C('#123d12'), fbm(p, 8, 2, 1)) : mixc(C('#3c9a2c'), C('#58b83a'), fbm(p, 7, 2, 2));
  },
  sun(p) {
    // Granos que hierven, filamentos claros y un par de manchas.
    const q = warp(p, 2.2, 0.35, 3), g = fbm(q, 9, 4, 3), f = 1 - Math.abs(fbm(q, 4, 4, 11) - 0.5) * 2;
    let c = mixc(C('#c8480a'), C('#ff9a1a'), smooth(0.3, 0.62, g));
    c = mixc(c, C('#ffe27a'), smooth(0.86, 0.985, f) * 0.95);
    c = mixc(c, C('#fff9dc'), smooth(0.62, 0.8, g) * 0.75);
    return mixc(c, C('#7a2404'), smooth(0.7, 0.78, fbm(p, 2.6, 3, 44)) * 0.7);
  },
  fire(p) {
    // Lenguas que se retuercen: el calor se deforma dos veces antes de darle color.
    const q = warp(warp(p, 1.8, 0.55, 7), 3.6, 0.22, 19), t = clamp01((fbm(q, 3.1, 5, 2) - 0.27) * 2.25), v = 1 - Math.abs(fbm(q, 5.2, 3, 33) - 0.5) * 2;
    let c = t < 0.35 ? mixc(C('#3a0603'), C('#a81a06'), t / 0.35) : t < 0.65 ? mixc(C('#a81a06'), C('#f45a10'), (t - 0.35) / 0.3) : mixc(C('#f45a10'), C('#ffb52a'), (t - 0.65) / 0.35);
    c = mixc(c, C('#ffe48a'), smooth(0.9, 0.99, v) * smooth(0.3, 0.7, t));
    return mixc(c, C('#fffbe2'), smooth(0.86, 1, t));
  },
  lava(p) {
    // Placas de roca con los bordes quebrados y la lava viva en las grietas, más ancha donde junta calor.
    const q = warp(p, 3.2, 0.2, 5), n = nearest2(q, ptsOf('lava', () => randomPoints(26, 9))), hot = fbm(p, 2.1, 3, 14);
    const crack = (n.d1 - n.d2) / (0.5 + hot * 1.5), fine = 1 - Math.abs(fbm(q, 7, 3, 27) - 0.5) * 2;
    const rock = fbm(p, 9, 4, 1), rim = smooth(0.085, 0.025, crack);
    let c = mixc(C('#120a0c'), C('#4a3230'), smooth(0.3, 0.75, rock));
    c = mixc(c, C('#7a1a08'), rim * 0.75);
    c = mixc(c, C('#e0480c'), smooth(0.955, 0.995, fine) * smooth(0.42, 0.6, hot) * 0.9);
    c = mixc(c, C('#f2500c'), smooth(0.034, 0.018, crack));
    c = mixc(c, C('#ffb02a'), smooth(0.018, 0.008, crack));
    return mixc(c, C('#fff3b0'), smooth(0.007, 0.002, crack));
  },
  ice(p) {
    // Bloque de hielo: facetas con distinta luz, fracturas blancas y aire atrapado adentro.
    const n = nearest2(warp(p, 2.4, 0.12, 8), ptsOf('ice', () => randomPoints(24, 3))), k = hash3(n.i, 4, 7), deep = fbm(p, 2.6, 4, 5);
    let c = mixc(C('#2f8fc8'), C('#c6efff'), clamp01(k * 0.55 + deep * 0.7 - 0.1));
    c = mixc(c, C('#ffffff'), smooth(0.93, 0.99, 1 - Math.abs(fbm(warp(p, 3, 0.2, 2), 4.5, 3, 9) - 0.5) * 2) * 0.55);
    c = mixc(c, C('#f4fdff'), smooth(0.02, 0.003, n.d1 - n.d2));
    const s = nearest2(p, ptsOf('iceair', () => randomPoints(60, 12)));
    return s.d1 > 0.9985 ? mixc(c, [255, 255, 255], 0.8) : c;
  },
  gold(p) {
    // Oro cincelado: gajos con filete grabado, vetas de pulido y reflejos.
    const n = nearest2(p, ptsOf('gold', () => { const o = [], f = (1 + Math.sqrt(5)) / 2, l = Math.hypot(1, f); for (const u of [-1, 1]) for (const v of [-f, f]) o.push([0, u / l, v / l], [u / l, v / l, 0], [v / l, 0, u / l]); return o; })), e = n.d1 - n.d2;
    const m = fbm([p[0] * 0.6, p[1] * 3.2, p[2] * 0.6], 3.4, 4, 6), sh = 0.5 + 0.5 * Math.sin((p[0] * 0.8 + p[1] * 1.1 + p[2] * 0.4) * 5 + m * 4);
    let c = mixc(C('#a86a0c'), C('#ffdf78'), clamp01(0.25 + m * 0.5 + sh * 0.35));
    c = mixc(c, C('#fffbe0'), smooth(0.86, 1, sh) * 0.7);
    if (e < 0.05) c = mixc(C('#5e3604'), c, smooth(0.008, 0.03, e));
    return mixc(c, C('#fff0b4'), smooth(0.03, 0.045, e) * smooth(0.075, 0.055, e) * 0.85);
  },
  neon(p) {
    let c = mixc(C('#04121f'), C('#0b3446'), fbm(p, 3, 2, 3));
    for (const z0 of [0.75, -0.75]) {
      const d = Math.abs(p[2] - z0);
      c = mixc(c, C('#00e5ff'), Math.exp(-(d * d) / 0.02) * 0.55);
      if (d < 0.025) c = mixc(C('#c9fdff'), c, d / 0.025);
    }
    return c;
  },
  beach(p) {
    if (Math.abs(p[2]) > 0.94) return [250, 250, 250];
    const a = Math.atan2(p[0], -p[1]);
    const i = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 6 + 0.5) % 6;
    return [C('#f3c331'), C('#f6f6f6'), C('#e94b3c'), C('#f6f6f6'), C('#3d8fdc'), C('#f6f6f6')][(i + 6) % 6];
  },
  argentina(p, deco) {
    const c = Math.abs(p[1]) < 0.33 ? [250, 250, 250] : C('#74acdf');
    let out = withDecal(c, deco && decal(deco, p, ...FRONT, 0.2, 0.2));
    out = withDecal(out, deco && decal(deco, p, ...BACK, 0.2, 0.2));
    return out;
  },
  checker(p) {
    const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
    let s, t, f;
    if (ax >= ay && ax >= az) { s = p[1] / ax; t = p[2] / ax; f = p[0] > 0 ? 0 : 1; } else if (ay >= az) { s = p[0] / ay; t = p[2] / ay; f = p[1] > 0 ? 2 : 3; } else { s = p[0] / az; t = p[1] / az; f = p[2] > 0 ? 4 : 5; }
    const i = Math.floor((s + 1) * 1.5), j = Math.floor((t + 1) * 1.5);
    return (i + j + f) % 2 ? [20, 20, 22] : [246, 246, 246];
  },
  yinyang(p) {
    // De frente es el yin-yang de la miniatura; el color depende sólo de (x, y),
    // así que da la vuelta sin costuras.
    const x = p[0], y = p[1];
    const dTop = Math.hypot(x, y + 0.5), dBot = Math.hypot(x, y - 0.5);
    if (dTop < 0.15) return [245, 245, 245];
    if (dBot < 0.15) return [18, 18, 20];
    let dark = x > 0;
    if (dTop < 0.5) dark = true;
    if (dBot < 0.5) dark = false;
    return dark ? [18, 18, 20] : [245, 245, 245];
  },
  saturn(p) {
    const lat = p[1] + 0.25 * p[0];
    const b = Math.sin(lat * 14 + 1.5 * fbm(p, 4, 2, 1));
    let c = mixc(C('#c98f4a'), C('#efcf96'), 0.5 + 0.5 * b);
    if (Math.abs(lat) < 0.05) c = mixc(c, [80, 50, 30], 0.6);
    return c;
  },
  eight(p, deco) { return withDecal([16, 16, 18], deco && decal(deco, p, ...FRONT, 0.5, 0.5)); },
  smile(p, deco) { return withDecal(C('#ffd43b'), deco && decal(deco, p, ...FRONT, 0.95, 0.82)); },
  heart(p, deco) {
    let c = withDecal(C('#fde2ea'), deco && decal(deco, p, ...FRONT, 0.75, 0.66));
    return withDecal(c, deco && decal(deco, p, ...BACK, 0.75, 0.66));
  },
  star(p, deco) {
    let c = withDecal([250, 250, 250], deco && decal(deco, p, ...FRONT, 0.8, 0.74));
    return withDecal(c, deco && decal(deco, p, ...BACK, 0.8, 0.74));
  },
  eye(p) {
    const th = Math.acos(Math.max(-1, Math.min(1, p[2])));
    if (th < 0.2) {
      const hl = Math.hypot(p[0] + 0.07, p[1] + 0.08);
      return hl < 0.045 ? [255, 255, 255] : [10, 10, 14];
    }
    if (th < 0.42) return mixc(C('#1c63c4'), C('#4fa6f0'), (th - 0.2) / 0.22);
    if (th < 0.45) return [20, 40, 80];
    let c = [246, 243, 238];
    // Venitas finas, sólo hacia los costados y el fondo.
    if (th > 1.0) {
      const v = Math.abs(vnoise(p[0] * 4 + 3, p[1] * 4, p[2] * 4) - 0.5);
      if (v < 0.018) c = mixc(c, C('#d23a3a'), (1 - v / 0.018) * 0.7 * smooth(1.0, 1.4, th));
    }
    return c;
  },
  donut(p) {
    const th = Math.acos(Math.abs(p[2]));
    if (th < 0.32) return mixc(C('#6b3a1c'), C('#9b5a2c'), th / 0.32);
    const sp = ptsOf('donut', () => randomPoints(140, 4));
    const n = nearest2(p, sp);
    if (n.d1 > 0.9985) return [[255, 255, 255], [80, 170, 255], [255, 220, 60], [120, 220, 120], [255, 120, 60]][n.i % 5];
    return mixc(C('#f27fb0'), C('#f9a6cc'), fbm(p, 5, 2, 2));
  },
  /* ── Con efecto: el dibujo va en la esfera y el resplandor de afuera lo pone look.js (ballAura) ── */
  galaxy(p) {
    // Dos brazos que salen del centro, polvo oscuro entre medio y estrellas sueltas.
    const th = Math.acos(Math.max(-1, Math.min(1, Math.abs(p[2])))), a = Math.atan2(p[1], p[0]);
    const n = fbm(p, 3.2, 5, 21), arm = Math.pow(clamp01(0.5 + 0.5 * Math.cos(2 * a - 5.2 * th + n * 3.4)), 2.4);
    let c = mixc(C('#0a0522'), C('#3a1684'), clamp01(arm * 0.9 + (n - 0.42) * 1.2));
    c = mixc(c, C('#c04be0'), smooth(0.55, 1, arm) * 0.75 * smooth(1.5, 0.3, th));
    c = mixc(c, C('#58d2ff'), smooth(0.6, 0.78, fbm(p, 5, 3, 4)) * 0.6);
    c = mixc(c, C('#fff0d2'), Math.exp(-th * th * 9));
    const s = nearest2(p, ptsOf('galaxy', () => randomPoints(150, 31)));
    return s.d1 > 0.9994 ? [255, 255, 255] : s.d1 > 0.9987 ? mixc(c, [255, 255, 255], 0.45) : c;
  },
  void(p) {
    // Un agujero negro: nada adentro y la luz doblada en un anillo finito.
    const lat = p[1] * 0.93 + p[2] * 0.37, w = Math.abs(lat) + (fbm(p, 7, 3, 12) - 0.5) * 0.09;
    let c = mixc([2, 1, 6], [16, 8, 34], smooth(0.45, 0.8, fbm(p, 3, 3, 8)));
    c = mixc(c, C('#ff7a1e'), smooth(0.2, 0.05, w) * 0.9);
    c = mixc(c, C('#fff3d6'), smooth(0.075, 0.015, w));
    return nearest2(p, ptsOf('void', () => randomPoints(70, 77))).d1 > 0.9995 ? [210, 220, 255] : c;
  },
  plasma(p) {
    const v = Math.abs(fbm(p, 2.6, 4, 15) - 0.5) + Math.abs(fbm(p, 5.5, 2, 6) - 0.5) * 0.35;
    let c = mixc(C('#1b0440'), C('#6a12c8'), fbm(p, 2, 3, 3));
    c = mixc(c, C('#ff4fd8'), smooth(0.13, 0.03, v));
    return mixc(c, C('#fff2ff'), smooth(0.05, 0.008, v));
  },
  thunder(p) {
    let best = 9;
    for (let i = 0; i < 4; i++) {
      const b = ptsOf('thunder', () => randomPoints(4, 41))[i];
      best = Math.min(best, Math.abs(dot(p, b) + (fbm(p, 4.5, 4, 50 + i) - 0.5) * 0.62));
    }
    let c = mixc(C('#0b1230'), C('#33457e'), smooth(0.3, 0.75, fbm(p, 3, 4, 19)));
    c = mixc(c, C('#4aa8ff'), smooth(0.09, 0.02, best) * 0.8);
    return mixc(c, C('#fffde0'), smooth(0.026, 0.006, best));
  },
  aurora(p) {
    const lon = Math.atan2(p[0], p[2]), lat = -p[1], w = 0.2 * Math.sin(3 * lon + 1) + 0.12 * Math.sin(7 * lon) + (fbm(p, 3, 3, 22) - 0.5) * 0.5;
    let c = mixc(C('#040b22'), C('#12285a'), clamp01(0.5 - lat * 0.6));
    for (const [z, col, k] of [[0.42, '#35ffa5', 1], [0.02, '#2fd3e6', 0.85], [-0.42, '#a657ff', 0.95]]) {
      const d = lat - z - w; const g = d > 0 ? Math.exp(-d * 4.6) : Math.exp(d * 26);
      c = mixc(c, C(col), clamp01(g * k * (0.72 + 0.28 * Math.sin(lon * 34 + w * 20))));
    }
    return nearest2(p, ptsOf('aurora', () => randomPoints(60, 13))).d1 > 0.9995 ? [255, 255, 255] : c;
  },
  toxic(p) {
    const n = nearest2(p, ptsOf('toxic', () => randomPoints(40, 61))), g = fbm(p, 4, 4, 33);
    let c = mixc(C('#123a08'), C('#6ee01c'), smooth(0.35, 0.7, g));
    const b = Math.acos(Math.min(1, n.d1)), r = 0.09 + 0.12 * hash3(n.i, 3, 9);
    if (b < r) c = mixc(C('#e6ff7a'), C('#5cc411'), smooth(0.2, 1, b / r));
    else if (b < r * 1.16) c = C('#1c4a08');
    return c;
  },
  holo(p) {
    const h = (p[0] * 0.8 + p[1] * 1.2 + fbm(p, 2, 3, 5) * 1.5) * 5.2, l = 0.5 + 0.5 * Math.sin(h * 1.7 + p[2] * 4);
    return [178 + 72 * Math.sin(h) + l * 14, 178 + 70 * Math.sin(h + 2.1) + l * 14, 196 + 58 * Math.sin(h + 4.2) + l * 14].map((v) => Math.max(0, Math.min(255, v)));
  },
  water(p) {
    const n = nearest2([p[0] + (fbm(p, 4, 2, 1) - 0.5) * 0.3, p[1] + (fbm(p, 4, 2, 2) - 0.5) * 0.3, p[2]], ptsOf('water', () => randomPoints(46, 17)));
    const c = mixc(C('#05407e'), C('#1f9fd6'), fbm(p, 2.4, 4, 18));
    return mixc(c, C('#d8fbff'), smooth(0.05, 0, n.d1 - n.d2) * 0.85);
  },
  quartz(p) {
    const n = nearest2(p, ptsOf('quartz', () => randomPoints(30, 91))), k = hash3(n.i, 5, 2);
    let c = mixc(C('#7a2bd0'), C('#e9c4ff'), k);
    c = mixc(c, C('#ffffff'), clamp01((p[0] * -0.6 + p[1] * -0.6 + p[2] * 0.4) * 0.35 * hash3(n.i, 8, 1)));
    return n.d1 - n.d2 < 0.012 ? [255, 246, 255] : c;
  },
  circuit(p) {
    const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
    let s, t, f;
    if (ax >= ay && ax >= az) { s = p[1] / ax; t = p[2] / ax; f = p[0] > 0 ? 0 : 1; } else if (ay >= az) { s = p[0] / ay; t = p[2] / ay; f = p[1] > 0 ? 2 : 3; } else { s = p[0] / az; t = p[1] / az; f = p[2] > 0 ? 4 : 5; }
    const u = (s + 1) * 4, v = (t + 1) * 4, i = Math.floor(u), j = Math.floor(v), x = u - i - 0.5, y = v - j - 0.5, h = hash3(i, j, f + 2);
    let d = 9;
    if (h < 0.42) d = Math.abs(x); else if (h < 0.8) d = Math.abs(y);
    const h2 = hash3(i, j, f + 40); if (h2 < 0.3) d = Math.min(d, Math.abs(Math.hypot(x, y) - 0.24));
    const base = mixc(C('#02140f'), C('#0a3a2c'), fbm(p, 6, 2, 3));
    return mixc(mixc(base, C('#0fe08a'), smooth(0.2, 0.05, d) * 0.6), C('#c9ffe6'), smooth(0.06, 0.02, d));
  },
  /* ── Con foto entera (mapa del planeta): `deco` es el mapa ── */
  neptune: planet, io: planet, gasgiant: planet, asteroid: planet,
  orange: fruit, grapefruit: fruit, pomegranate: fruit, coconut: fruit, apple: fruit, lychee: fruit,
  peso(p, deco) {
    let c = mixc(C('#9a9ca2'), C('#d6d8de'), fbm(p, 8, 2, 4));
    c = withDecal(c, deco && decal(deco, p, ...FRONT, 1.15, 0.98));
    return withDecal(c, deco && decal(deco, p, ...BACK, 1.15, 0.98));
  }
};
// Estilos cuyo modelo usa la miniatura como calcomanía.
const DECALS = new Set(['eight', 'smile', 'heart', 'star', 'peso', 'argentina']);

/* Gira un punto para que la cara del icosaedro más de frente quede justo en +z
   (se usa al revés: se gira el punto que se consulta). */
let triRot = null;
function TRI_ROT(p) {
  if (!triRot) {
    const f = ICO.faces.reduce((a, b) => (b[2] > a[2] ? b : a));
    // Rotación que lleva +z a f; aplicarla al punto consultado equivale a girar el sólido.
    const ax = norm([-f[1], f[0], 0]);
    const ang = Math.acos(Math.max(-1, Math.min(1, f[2])));
    triRot = { ax, c: Math.cos(ang), s: Math.sin(ang) };
  }
  const { ax: k, c, s } = triRot;
  const kd = dot(k, p);
  const cr = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
  return [p[0] * c + cr[0] * s + k[0] * kd * (1 - c), p[1] * c + cr[1] * s + k[1] * kd * (1 - c), p[2] * c + cr[2] * s + k[2] * kd * (1 - c)];
}

/* Colores de las caras del icosaedro: tres, sin que dos vecinas se repitan,
   con la de adelante (la de la miniatura) en rojo. */
let triColors = null;
function TRI_COLORS() {
  if (triColors) return triColors;
  const F = ICO.faces;
  const near = Math.max(...F.slice(1).map((f) => dot(f, F[0])));
  const order = F.map((f, i) => i).sort((a, b) => F[b][2] - F[a][2]);
  const col = new Array(F.length).fill(-1);
  for (const i of order) {
    const used = new Set();
    for (let j = 0; j < F.length; j++) if (j !== i && col[j] >= 0 && dot(F[i], F[j]) > near - 1e-6) used.add(col[j]);
    let c = i === order[0] ? 0 : 0;
    while (used.has(c)) c++;
    col[i] = c % 3;
  }
  triColors = col;
  return col;
}

/** Paneles de cuero (de a tres por cara del cubo, alternando el sentido). */
function panelBall(p, colors, seam, grain) {
  const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
  let f, s;
  if (ax >= ay && ax >= az) { f = 0; s = p[1] / ax; } else if (ay >= az) { f = 1; s = p[2] / ay; } else { f = 2; s = p[0] / az; }
  const strip = s < -1 / 3 ? 0 : s < 1 / 3 ? 1 : 2;
  const edge = Math.min(Math.abs(s + 1 / 3), Math.abs(s - 1 / 3));
  const corner = Math.max(ax, ay, az);
  const second = ax + ay + az - corner - Math.min(ax, ay, az);
  if (edge < 0.035 || corner - second < 0.03) return seam;
  let c = colors[(strip + f) % colors.length];
  if (grain) c = mixc(c, [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], fbm(p, 12, 2, f) * grain * 2);
  return c;
}
function spiral(p, dark, bright, k) {
  const th = Math.acos(Math.max(-1, Math.min(1, p[2])));
  const s = Math.sin(Math.atan2(p[1], p[0]) + th * 7);
  const g = Math.pow(clamp01(0.5 + 0.5 * s), 6) * k;
  return mixc(mixc(dark, [60, 30, 110], fbm(p, 3, 2, 1) * 0.6), bright, g);
}

/* ── El cubo ───────────────────────────────────────────────────── */
function texelDir(face, s, t) {
  switch (face) {
    case 0: return norm([1, -t, -s]);
    case 1: return norm([-1, -t, s]);
    case 2: return norm([s, 1, t]);
    case 3: return norm([s, -1, -t]);
    case 4: return norm([s, -t, 1]);
    default: return norm([-s, -t, -1]);
  }
}

const MAPS = new Set(['neptune', 'io', 'gasgiant', 'asteroid', 'orange', 'grapefruit', 'pomegranate', 'coconut', 'apple', 'lychee']);
/** ¿Se pinta con el mapa entero del planeta? */
function usesMap(style) { return MAPS.has(style); }
/** ¿Hay modelo 3D para este estilo? */
function has(style) { return !!MODELS[style]; }
function usesDecal(style) { return DECALS.has(style); }

/**
 * Arma el cubo de un estilo: 6·N·N colores, con 2×2 muestras por texel (bordes
 * suaves). `deco` es la miniatura (para los que la usan como calcomanía) y
 * `tint` el color elegido para la pelota (se multiplica).
 */
function bake(style, deco, tint) {
  const fn = MODELS[style];
  if (!fn) return null;
  const data = new Uint8ClampedArray(6 * N * N * 3);
  const tc = tint && /^#[0-9a-f]{6}$/i.test(tint) ? C(tint) : null;
  let o = 0;
  for (let face = 0; face < 6; face++) {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++, o += 3) {
        let r = 0, g = 0, b = 0;
        for (let sj = 0; sj < 2; sj++) for (let si = 0; si < 2; si++) {
          const s = ((i + 0.25 + si * 0.5) / N) * 2 - 1;
          const t = ((j + 0.25 + sj * 0.5) / N) * 2 - 1;
          const c = fn(texelDir(face, s, t), deco);
          r += c[0]; g += c[1]; b += c[2];
        }
        r /= 4; g /= 4; b /= 4;
        if (tc) { r = (r * tc[0]) / 255; g = (g * tc[1]) / 255; b = (b * tc[2]) / 255; }
        data[o] = r; data[o + 1] = g; data[o + 2] = b;
      }
    }
  }
  return { cube: true, n: N, data };
}

/**
 * Lo mismo que `bake`, pero de a pedacitos de ~4 ms entre cuadro y cuadro: los
 * más pesados tardan hasta ~250 ms y hechos de una vez se notaban como un tirón
 * en pleno partido. `done(tex)` se llama al terminar.
 */
function bakeAsync(style, deco, tint, done, timer) {
  const fn = MODELS[style];
  if (!fn) { done(null); return; }
  const later = timer || setTimeout;
  const data = new Uint8ClampedArray(6 * N * N * 3);
  const tc = tint && /^#[0-9a-f]{6}$/i.test(tint) ? C(tint) : null;
  let row = 0; // fila global: cara·N + j
  const total = 6 * N;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const step = () => {
    const until = now() + 4;
    while (row < total && now() < until) {
      const face = (row / N) | 0, j = row % N;
      let o = (face * N * N + j * N) * 3;
      for (let i = 0; i < N; i++, o += 3) {
        let r = 0, g = 0, b = 0;
        for (let sj = 0; sj < 2; sj++) for (let si = 0; si < 2; si++) {
          const c = fn(texelDir(face, ((i + 0.25 + si * 0.5) / N) * 2 - 1, ((j + 0.25 + sj * 0.5) / N) * 2 - 1), deco);
          r += c[0]; g += c[1]; b += c[2];
        }
        r /= 4; g /= 4; b /= 4;
        if (tc) { r = (r * tc[0]) / 255; g = (g * tc[1]) / 255; b = (b * tc[2]) / 255; }
        data[o] = r; data[o + 1] = g; data[o + 2] = b;
      }
      row++;
    }
    if (row < total) later(step, 0);
    else done({ cube: true, n: N, data });
  };
  later(step, 0);
}

// En el juego es un módulo; en el menú, un script común (para la vista previa que gira).
const api = { has, usesDecal, usesMap, bake, bakeAsync, N, texelDir };
if (typeof module === 'object' && module.exports && typeof require === 'function') module.exports = api; else root.TL_BALL_MODELS = api;
})(typeof window !== 'undefined' ? window : globalThis);
