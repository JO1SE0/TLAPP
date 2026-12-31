'use strict';

/* Compartido con el renderer: la vista previa del panel (renderer/js/preview.js)
   carga este archivo como script común. Por eso no puede usar `require` ni
   declarar al nivel de arriba nombres que ya use app.js. */

/**
 * Dibujo de la personalización visual: texturas de cancha, escudo central,
 * aspecto de las fichas, forma del aro propio y cola de color.
 *
 * Todo es local —sólo se ve en esta pantalla— y está pensado para costar casi
 * nada:
 *
 *   · Lo de la CANCHA (textura, escudo) se pinta adentro del cache del estadio,
 *     o sea una vez por invalidación y no una vez por cuadro.
 *   · Las texturas se generan UNA vez (un tile chico) y se reutilizan.
 *   · El aspecto de las fichas son un par de rellenos con degradé por disco; sin
 *     sombras ni `filter`, que son lo único caro de un canvas 2D.
 *   · La cola es un buffer circular fijo: cero asignaciones por cuadro.
 */

const TAU = Math.PI * 2;

/* ── Texturas de cancha ─────────────────────────────────────────────── */

/**
 * Cada acabado: un tono (se pinta con el modo `color`, que conserva las líneas
 * y las sombras de la cancha) y un tile de grano que se aplica con `overlay`.
 */
// Las texturas viejas (teñían el pasto de HaxBall) se reemplazaron por las
// canchas de abajo (SURFACES), que se pintan enteras. Queda vacío por compatibilidad.
const TEXTURES = {};

function textureSpec(key) {
  return TEXTURES[key] || null;
}

/** Generador pseudoaleatorio con semilla: el mismo tile siempre, sin `Math.random`. */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const tiles = new Map();
// Los acabados naturales usan un tile más grande: se nota menos que se repite.
const BIG_TILES = new Set(['wood', 'ice', 'sand', 'concrete', 'turf', 'clay', 'marble', 'snow', 'carbon']);

/** El tile de la textura: gris medio con variaciones, listo para `overlay`. */
function tileFor(doc, name) {
  if (name === 'none') return null;
  let tile = tiles.get(name);
  if (tile) return tile;
  const size = BIG_TILES.has(name) ? 256 : 128;
  tile = doc.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const c = tile.getContext('2d');
  let seed = 17;
  for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) >>> 0;
  const rand = rng(seed);
  c.fillStyle = 'rgb(128,128,128)';
  c.fillRect(0, 0, size, size);

  if (name === 'wood') {
    // Tablas con veta larga, nudos, juntas de testa y bisel arriba y abajo.
    const plank = 32;
    const wrap = (fn) => { for (const dx of [-size, 0, size]) fn(dx); };
    for (let y = 0, row = 0; y < size; y += plank, row++) {
      const shade = (rand() - 0.5) * 0.26;
      c.fillStyle = shade > 0 ? `rgba(255,255,255,${shade})` : `rgba(0,0,0,${-shade})`;
      c.fillRect(0, y, size, plank);
      // Veta: líneas largas que ondulan con períodos enteros, para que empalme.
      for (let i = 0; i < 16; i++) {
        const yy = y + 2 + rand() * (plank - 4);
        const k = 1 + Math.floor(rand() * 2);
        const ph = rand() * TAU;
        const amp = 0.4 + rand() * 1.1;
        c.strokeStyle = rand() > 0.35 ? `rgba(0,0,0,${0.05 + rand() * 0.1})` : `rgba(255,255,255,${0.04 + rand() * 0.07})`;
        c.lineWidth = 0.6 + rand() * 0.9;
        c.beginPath();
        for (let x = 0; x <= size; x += 6) c.lineTo(x, yy + Math.sin((x / size) * TAU * k + ph) * amp);
        c.stroke();
      }
      // Nudo ocasional.
      if (rand() > 0.55) {
        const kx = rand() * size;
        const ky = y + plank / 2 + (rand() - 0.5) * 6;
        wrap((dx) => {
          for (let r = 7; r > 1; r -= 1.5) {
            c.strokeStyle = `rgba(0,0,0,${0.06 + (7 - r) * 0.03})`;
            c.lineWidth = 0.8;
            c.beginPath();
            c.ellipse(kx + dx, ky, r * 1.8, r * 0.8, 0, 0, TAU);
            c.stroke();
          }
        });
      }
      // Bisel: luz arriba, sombra abajo.
      c.fillStyle = 'rgba(255,255,255,0.14)';
      c.fillRect(0, y, size, 1);
      c.fillStyle = 'rgba(0,0,0,0.46)';
      c.fillRect(0, y + plank - 1, size, 1);
      // Juntas de testa, corridas entre tablas.
      const jx = Math.floor(((row * 0.37 + rand() * 0.3) % 1) * size);
      c.fillStyle = 'rgba(0,0,0,0.38)';
      c.fillRect(jx, y, 1, plank);
      c.fillStyle = 'rgba(255,255,255,0.1)';
      c.fillRect(jx + 1, y, 1, plank);
    }
    for (let i = 0; i < 700; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${rand() * 0.06})` : `rgba(0,0,0,${rand() * 0.07})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  } else if (name === 'ice') {
    // Hielo pulido: velos de escarcha, grietas ramificadas y rayones de patín.
    for (let i = 0; i < 26; i++) {
      const bx = rand() * size, by = rand() * size, br = 26 + rand() * 40;
      for (let dx = -size; dx <= size; dx += size) {
        for (let dy = -size; dy <= size; dy += size) {
          const g = c.createRadialGradient(bx + dx, by + dy, 0, bx + dx, by + dy, br);
          g.addColorStop(0, rand() > 0.4 ? 'rgba(255,255,255,0.1)' : 'rgba(90,140,190,0.09)');
          g.addColorStop(1, 'rgba(128,128,128,0)');
          c.fillStyle = g; c.fillRect(0, 0, size, size);
        }
      }
    }
    const crack = (x, y, ang, len, depth) => {
      const pts = [[x, y]];
      let cx = x, cy = y, a = ang;
      for (let l = 0; l < len; l += 7) {
        a += (rand() - 0.5) * 0.7;
        cx += Math.cos(a) * 7; cy += Math.sin(a) * 7;
        pts.push([cx, cy]);
        if (depth < 2 && rand() > 0.88) crack(cx, cy, a + (rand() > 0.5 ? 0.9 : -0.9), len * 0.5, depth + 1);
      }
      for (const [col, w, off] of [['rgba(0,0,0,0.16)', 1.6, 0.8], ['rgba(255,255,255,0.5)', 0.8, 0]]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        pts.forEach(([px, py], i) => (i ? c.lineTo(px + off, py + off) : c.moveTo(px + off, py + off)));
        c.stroke();
      }
    };
    for (let i = 0; i < 3; i++) crack(rand() * size, rand() * size, rand() * TAU, 70 + rand() * 60, 0);
    c.lineWidth = 1;
    for (let i = 0; i < 46; i++) {
      c.strokeStyle = `rgba(255,255,255,${0.1 + rand() * 0.22})`;
      c.beginPath();
      const x = rand() * size, y = rand() * size;
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 30 + rand() * 40, y + (rand() - 0.5) * 20, x + 60 + rand() * 60, y + (rand() - 0.5) * 24);
      c.stroke();
    }
    for (let i = 0; i < 320; i++) {
      c.fillStyle = `rgba(255,255,255,${rand() * 0.14})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 2, 1);
    }
  } else if (name === 'sand') {
    // Dunas: ondulaciones largas con cresta clara y sombra, y grano fino.
    for (let y = 0; y < size; y += 14) {
      const k = 1 + Math.floor(rand() * 3);
      const ph = rand() * TAU;
      const amp = 2 + rand() * 3;
      for (const [col, dy, w] of [['rgba(0,0,0,0.13)', 2.2, 3], ['rgba(255,255,255,0.2)', 0, 1.6]]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        for (let x = 0; x <= size; x += 6) c.lineTo(x, y + dy + Math.sin((x / size) * TAU * k + ph) * amp);
        c.stroke();
      }
    }
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${rand() * 0.22})` : `rgba(0,0,0,${rand() * 0.2})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
    for (let i = 0; i < 26; i++) {
      const px = rand() * size, py = rand() * size, pr = 0.8 + rand() * 1.3;
      c.fillStyle = 'rgba(0,0,0,0.2)'; c.beginPath(); c.arc(px + 0.7, py + 0.7, pr, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.2)'; c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
    }
  } else if (name === 'concrete') {
    // Losas de hormigón: junta biselada, manchas, poros y fisuras finas.
    for (let gy = 0; gy < 2; gy++) {
      for (let gx = 0; gx < 2; gx++) {
        const sh = (rand() - 0.5) * 0.18;
        c.fillStyle = sh > 0 ? `rgba(255,255,255,${sh})` : `rgba(0,0,0,${-sh})`;
        c.fillRect(gx * 128, gy * 128, 128, 128);
      }
    }
    for (let i = 0; i < 16; i++) {
      const bx = rand() * size, by = rand() * size, br = 18 + rand() * 38;
      const col = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.09)';
      for (let dx = -size; dx <= size; dx += size) {
        for (let dy = -size; dy <= size; dy += size) {
          const g = c.createRadialGradient(bx + dx, by + dy, 0, bx + dx, by + dy, br);
          g.addColorStop(0, col); g.addColorStop(1, 'rgba(128,128,128,0)');
          c.fillStyle = g; c.fillRect(0, 0, size, size);
        }
      }
    }
    for (let i = 0; i < 1800; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${rand() * 0.13})` : `rgba(0,0,0,${rand() * 0.17})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1 + (rand() > 0.92 ? 1 : 0), 1);
    }
    for (let i = 0; i < 70; i++) {
      const px = Math.floor(rand() * size), py = Math.floor(rand() * size);
      c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(px, py, 2, 2);
      c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(px + 1, py + 2, 2, 1);
    }
    c.strokeStyle = 'rgba(0,0,0,0.2)'; c.lineWidth = 0.8;
    for (let i = 0; i < 2; i++) {
      let x = rand() * 128, y = rand() * 128;
      c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 7; k++) { x += (rand() - 0.5) * 12; y += 4 + rand() * 7; c.lineTo(x, y); }
      c.stroke();
    }
    for (const j of [0, 128]) {
      c.fillStyle = 'rgba(0,0,0,0.5)';
      c.fillRect(0, j, size, 2); c.fillRect(j, 0, 2, size);
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.fillRect(0, j + 2, size, 1); c.fillRect(j + 2, 0, 1, size);
    }
  } else if (name === 'turf') {
    // Pasto: franjas de corte con brillo alterno y hojitas inclinadas.
    for (let y = 0; y < size; y += 32) {
      c.fillStyle = (y / 32) % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
      c.fillRect(0, y, size, 32);
    }
    for (let i = 0; i < 3600; i++) {
      c.strokeStyle = rand() > 0.5 ? `rgba(255,255,255,${0.05 + rand() * 0.13})` : `rgba(0,0,0,${0.07 + rand() * 0.15})`;
      c.lineWidth = 1;
      const x = rand() * size, y = rand() * size, l = 2 + rand() * 4;
      const lean = (rand() - 0.5) * 2.4;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + lean, y - l); c.stroke();
    }
  } else if (name === 'clay') {
    // Tierra batida: grano grueso, pasadas de rastrillo y piedritas con sombra.
    for (let i = 0; i < 6; i++) {
      const y = rand() * size, k = 1 + Math.floor(rand() * 2), ph = rand() * TAU;
      c.strokeStyle = rand() > 0.5 ? 'rgba(255,225,205,0.1)' : 'rgba(60,10,0,0.1)';
      c.lineWidth = 3 + rand() * 4;
      c.beginPath();
      for (let x = 0; x <= size; x += 8) c.lineTo(x, y + Math.sin((x / size) * TAU * k + ph) * 4);
      c.stroke();
    }
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,220,200,${rand() * 0.22})` : `rgba(60,10,0,${rand() * 0.24})`;
      const q = rand() > 0.88 ? 2 : 1;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), q, q);
    }
    for (let i = 0; i < 28; i++) {
      const px = rand() * size, py = rand() * size, pr = 1 + rand() * 1.6;
      c.fillStyle = 'rgba(40,5,0,0.3)'; c.beginPath(); c.arc(px + 0.9, py + 0.9, pr, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,235,220,0.18)'; c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
    }
  } else if (name === 'checker') {
    // Damero.
    const q = 32;
    for (let y = 0; y < size; y += q) {
      for (let x = 0; x < size; x += q) {
        if (((x + y) / q) % 2) { c.fillStyle = 'rgba(255,255,255,0.2)'; c.fillRect(x, y, q, q); }
        else { c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x, y, q, q); }
      }
    }
  } else if (name === 'carbon') {
    // Fibra de carbono en sarga 2×2: cada hebra con su reflejo.
    const q = 8;
    for (let y = 0; y < size; y += q) {
      for (let x = 0; x < size; x += q) {
        const horiz = (((x + y * 2) / q) % 4 + 4) % 4 < 2;
        const g = horiz ? c.createLinearGradient(x, y, x, y + q) : c.createLinearGradient(x, y, x + q, y);
        g.addColorStop(0, horiz ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.1)');
        g.addColorStop(0.5, horiz ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.12)');
        g.addColorStop(1, horiz ? 'rgba(0,0,0,0.32)' : 'rgba(0,0,0,0.26)');
        c.fillStyle = g;
        c.fillRect(x, y, q, q);
        c.fillStyle = 'rgba(0,0,0,0.3)';
        if (horiz) c.fillRect(x, y + q - 1, q, 1); else c.fillRect(x + q - 1, y, 1, q);
      }
    }
    for (let i = 0; i < 400; i++) {
      c.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  } else if (name === 'marble') {
    // Mármol pulido: nubes suaves, venas que ramifican y un lustre.
    for (let i = 0; i < 14; i++) {
      const bx = rand() * size, by = rand() * size, br = 36 + rand() * 44;
      const col = rand() > 0.5 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.09)';
      for (let dx = -size; dx <= size; dx += size) {
        for (let dy = -size; dy <= size; dy += size) {
          const g = c.createRadialGradient(bx + dx, by + dy, 1, bx + dx, by + dy, br);
          g.addColorStop(0, col); g.addColorStop(1, 'rgba(128,128,128,0)');
          c.fillStyle = g; c.fillRect(0, 0, size, size);
        }
      }
    }
    // Las venas son sumas de senos con períodos enteros: empalman de borde a borde.
    const vein = (y0, amp, w, a, k1, k2) => {
      const p1 = rand() * TAU, p2 = rand() * TAU;
      c.lineWidth = w;
      c.beginPath();
      for (let x = 0; x <= size; x += 3) {
        const y = y0 + Math.sin((x / size) * TAU * k1 + p1) * amp + Math.sin((x / size) * TAU * k2 + p2) * amp * 0.45;
        c.lineTo(x, y);
      }
      c.stroke();
    };
    for (let i = 0; i < 5; i++) {
      const y0 = rand() * size;
      const amp = 5 + rand() * 9;
      c.strokeStyle = 'rgba(255,255,255,0.06)'; vein(y0, amp, 5, 0, 1 + (i % 2), 3);
      c.strokeStyle = `rgba(40,45,60,${0.14 + rand() * 0.18})`; vein(y0 + 0.5, amp, 0.8 + rand() * 0.8, 0, 1 + (i % 2), 3);
    }
    for (let i = 0; i < 3; i++) {
      c.strokeStyle = 'rgba(40,45,60,0.1)';
      vein(rand() * size, 6 + rand() * 8, 0.5, 0, 2, 5);
    }
    for (let i = 0; i < 500; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${rand() * 0.08})` : `rgba(0,0,0,${rand() * 0.06})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  } else if (name === 'hex') {
    // Panal de abejas.
    // Medidas pensadas para que el tile empalme sin costura: 4 períodos de 3r
    // de ancho y 7 filas de alto.
    tile.height = 129;
    c.fillStyle = 'rgb(128,128,128)';
    c.fillRect(0, 0, size, 129);
    c.strokeStyle = 'rgba(0,0,0,0.34)';
    c.lineWidth = 1.2;
    const r = size / 12, hh = 129 / 7;
    for (let row = -1; row < 8; row++) {
      for (let col = -1; col < 9; col++) {
        const cx = col * 1.5 * r, cy = row * hh + (col % 2 ? hh / 2 : 0);
        c.beginPath();
        for (let k = 0; k < 6; k++) c.lineTo(cx + r * Math.cos(k * TAU / 6), cy + r * Math.sin(k * TAU / 6));
        c.closePath(); c.stroke();
      }
    }
  } else if (name === 'stars') {
    // Cielo estrellado: puntos de varios tamaños, algunos con brillo.
    const dot = (x, y, rr, a) => {
      for (let dx = -size; dx <= size; dx += size) {
        for (let dy = -size; dy <= size; dy += size) {
          c.fillStyle = `rgba(255,255,255,${a})`;
          c.beginPath(); c.arc(x + dx, y + dy, rr, 0, TAU); c.fill();
        }
      }
    };
    for (let i = 0; i < 70; i++) dot(rand() * size, rand() * size, 0.5 + rand() * 0.6, 0.25 + rand() * 0.4);
    for (let i = 0; i < 8; i++) dot(rand() * size, rand() * size, 1.4 + rand() * 0.8, 0.8);
  } else if (name === 'brick') {
    // Ladrillos de 32×16, alternados; la mezcla es una línea oscura.
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 5; col++) {
        const x = col * 32 - (row % 2 ? 16 : 0);
        const sh = (rand() - 0.5) * 0.24;
        c.fillStyle = sh > 0 ? `rgba(255,255,255,${sh})` : `rgba(0,0,0,${-sh})`;
        c.fillRect(x, row * 16, 32, 16);
        c.fillStyle = 'rgba(0,0,0,0.42)';
        c.fillRect(x, row * 16, 32, 1.5);
        c.fillRect(x, row * 16, 1.5, 16);
      }
    }
    for (let i = 0; i < 500; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${rand() * 0.1})` : `rgba(0,0,0,${rand() * 0.12})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  } else if (name === 'snow') {
    // Nieve: capas suaves, ondulaciones de viento y destellos en cruz.
    for (let i = 0; i < 70; i++) {
      const bx = rand() * size, by = rand() * size, br = 10 + rand() * 24;
      for (let dx = -size; dx <= size; dx += size) {
        for (let dy = -size; dy <= size; dy += size) {
          const g = c.createRadialGradient(bx + dx, by + dy, 0, bx + dx, by + dy, br);
          g.addColorStop(0, rand() > 0.5 ? 'rgba(255,255,255,0.13)' : 'rgba(80,110,160,0.09)');
          g.addColorStop(1, 'rgba(128,128,128,0)');
          c.fillStyle = g; c.fillRect(0, 0, size, size);
        }
      }
    }
    for (let i = 0; i < 7; i++) {
      const y = rand() * size, k = 1 + Math.floor(rand() * 2), ph = rand() * TAU;
      for (const [col, dy, w] of [['rgba(70,100,150,0.09)', 2, 3], ['rgba(255,255,255,0.22)', 0, 1.5]]) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        for (let x = 0; x <= size; x += 8) c.lineTo(x, y + dy + Math.sin((x / size) * TAU * k + ph) * 5);
        c.stroke();
      }
    }
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.4})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
    for (let i = 0; i < 16; i++) {
      const sx = Math.floor(rand() * (size - 6)) + 3, sy = Math.floor(rand() * (size - 6)) + 3;
      c.fillStyle = 'rgba(255,255,255,0.8)';
      c.fillRect(sx, sy, 1, 1);
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(sx - 2, sy, 5, 1); c.fillRect(sx, sy - 2, 1, 5);
    }
  } else if (name === 'neon') {
    // Cuadrícula de neón: líneas finas y claras con un halo suave, sobre fondo
    // bien oscuro para que brillen (más clara y gruesa se veía como una red).
    for (let k = 0; k <= size; k += 48) {
      c.fillStyle = 'rgba(255,255,255,0.07)';
      c.fillRect(k - 2.5, 0, 6, size); c.fillRect(0, k - 2.5, size, 6);
      c.fillStyle = 'rgba(255,255,255,0.6)';
      c.fillRect(k, 0, 1, size); c.fillRect(0, k, size, 1);
    }
  } else if (name === 'lava') {
    // Magma: grietas brillantes sobre roca oscura.
    for (let i = 0; i < 4; i++) {
      const y0 = rand() * size;
      for (let pass = 0; pass < 2; pass++) {
        c.strokeStyle = pass ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.18)';
        c.lineWidth = pass ? 1.2 : 4;
        c.beginPath();
        let x = 0, y = y0;
        c.moveTo(x, y);
        const r2 = rng(seed + i * 101);
        while (x < size - 12) { x += 8 + r2() * 12; y += (r2() - 0.5) * 26; c.lineTo(Math.min(x, size), y); }
        c.lineTo(size, y0);
        c.stroke();
      }
    }
    for (let i = 0; i < 700; i++) {
      c.fillStyle = rand() > 0.5 ? `rgba(0,0,0,${rand() * 0.2})` : `rgba(255,255,255,${rand() * 0.08})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  } else if (name === 'waves') {
    // Agua: ondas que se repiten de punta a punta.
    for (let y = 0; y < size; y += 16) {
      c.strokeStyle = (y / 16) % 2 ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.16)';
      c.lineWidth = 1.6;
      c.beginPath();
      for (let x = 0; x <= size; x += 4) c.lineTo(x, y + 8 + Math.sin((x / size) * TAU * 2) * 4);
      c.stroke();
    }
  } else {
    // Grano: puntitos claros y oscuros.
    for (let i = 0; i < 1800; i++) {
      const light = rand() > 0.5;
      c.fillStyle = light ? `rgba(255,255,255,${rand() * 0.16})` : `rgba(0,0,0,${rand() * 0.16})`;
      c.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  }
  tiles.set(name, tile);
  return tile;
}

/**
 * Pinta el tile sobre la cancha. El contexto ya viene con el recorte puesto (o
 * no) por quien llama; acá sólo se rellena la superficie en coordenadas de
 * mundo, así las tablas y el grano se quedan quietos al mover la cámara.
 */
function paintTexture(ctx, world, view, name) {
  const tile = tileFor(ctx.canvas.ownerDocument, name);
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  try {
    ctx.setTransform(world);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = pattern;
    ctx.fillRect(view.x, view.y, view.w, view.h);
  } finally {
    ctx.restore();
  }
}

/* ── Luz de la cancha ───────────────────────────────────────────────── */

/**
 * Viñeta, foco o luces de esquina sobre la cancha. Corre dentro del caché de la
 * cancha (una vez por invalidación, no por cuadro), así que no cuesta cuadros.
 * `bounds` puede ser null: ahí se usa el centro de la superficie.
 */
/** Todas las luces de la cancha, en el orden en que se eligen. */
const LIGHTS = ['vignette', 'spot', 'corners', 'stadium', 'beams', 'dawn', 'golden', 'sunset', 'rays', 'shade', 'night', 'moon', 'gloom', 'neon', 'disco', 'aurora', 'inferno', 'deep', 'stripes', 'cinema', 'broadcast'];
function paintLight(ctx, w, h, world, bounds, mode) {
  const cx = bounds ? world.e : w / 2;
  const cy = bounds ? world.f : h / 2;
  const sx = bounds ? Math.abs(world.a) : 1;
  const hw = bounds ? bounds.halfW * sx : w / 2;
  const hh = bounds ? bounds.halfH * sx : h / 2;
  const diag = Math.hypot(hw, hh);
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    const dark = (r0, r1, stops) => {
      const g = ctx.createRadialGradient(cx, cy, diag * r0, cx, cy, diag * r1);
      for (const [o, c] of stops) g.addColorStop(o, c);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };
    const flood = (px, py, rad, color) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, color);
      g.addColorStop(0.5, color.replace(/[\d.]+\)$/, '0.08)'));
      g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };
    const linear = (x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); };
    if (mode === 'vignette') {
      // Caída suave en varios pasos: se nota el borde oscuro sin una "pared" negra.
      dark(0.4, 1.3, [[0, 'rgba(0,0,0,0)'], [0.4, 'rgba(0,0,0,0.12)'], [0.75, 'rgba(0,0,0,0.42)'], [1, 'rgba(0,0,0,0.62)']]);
    } else if (mode === 'stadium') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(0,4,18,0.24)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      for (const [kx, ky] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) flood(cx + kx * hw * 0.92, cy + ky * hh * 1.05, hw * 0.95, 'rgba(255,240,205,0.34)');
      flood(cx, cy, diag * 0.6, 'rgba(255,248,230,0.10)');
    } else if (mode === 'sunset') {
      const g = ctx.createLinearGradient(cx - hw, cy - hh, cx + hw, cy + hh);
      g.addColorStop(0, 'rgba(255,150,60,0.30)');
      g.addColorStop(0.5, 'rgba(255,90,120,0.06)');
      g.addColorStop(1, 'rgba(110,60,210,0.34)');
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      dark(0.55, 1.3, [[0, 'rgba(20,0,30,0)'], [1, 'rgba(20,0,30,0.4)']]);
    } else if (mode === 'beams') {
      // Reflectores: cuatro haces que se cruzan en el medio.
      ctx.fillStyle = 'rgba(2,6,20,0.42)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      for (const [kx, ky] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = cx + kx * hw * 1.04, py = cy + ky * hh * 1.1, a = Math.atan2(cy - ky * hh * 0.25 - py, cx + kx * hw * 0.12 - px), L = diag * 1.35;
        for (const [sp, al] of [[0.3, 0.1], [0.2, 0.12], [0.1, 0.12]]) {
          const g = ctx.createRadialGradient(px, py, 0, px, py, L);
          g.addColorStop(0, `rgba(255,250,226,${al * 2.4})`); g.addColorStop(0.6, `rgba(255,248,220,${al})`); g.addColorStop(1, 'rgba(255,248,220,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, L, a - sp, a + sp); ctx.closePath(); ctx.fill();
        }
        flood(px, py, hh * 0.5, 'rgba(255,252,236,0.7)');
      }
    } else if (mode === 'dawn') {
      linear(cx - hw, cy, cx + hw, cy, [[0, 'rgba(255,196,120,0.42)'], [0.45, 'rgba(255,170,190,0.16)'], [1, 'rgba(70,90,190,0.36)']]);
      ctx.globalCompositeOperation = 'screen'; flood(cx - hw * 1.05, cy, hw * 1.3, 'rgba(255,214,140,0.62)');
    } else if (mode === 'golden') {
      ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,170,40,0.6)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen'; flood(cx + hw * 0.95, cy - hh * 1.1, hw * 1.7, 'rgba(255,206,100,0.55)');
      dark(0.6, 1.4, [[0, 'rgba(70,24,0,0)'], [1, 'rgba(70,24,0,0.4)']]);
    } else if (mode === 'rays') {
      // Rayos de sol que entran por una esquina.
      const px = cx - hw * 1.1, py = cy - hh * 1.5, L = diag * 2.5;
      ctx.fillStyle = 'rgba(10,24,40,0.2)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(px, py, 0, px, py, L);
      g.addColorStop(0, 'rgba(255,240,190,0.5)'); g.addColorStop(0.55, 'rgba(255,236,180,0.2)'); g.addColorStop(1, 'rgba(255,236,180,0)');
      ctx.fillStyle = g;
      for (const [a, sp] of [[0.12, 0.035], [0.27, 0.06], [0.46, 0.04], [0.62, 0.075], [0.85, 0.05], [1.06, 0.07], [1.3, 0.04]]) for (const k of [1, 0.55]) { ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, L, a - sp * k, a + sp * k); ctx.closePath(); ctx.fill(); }
    } else if (mode === 'shade') {
      // Tarde de sol: la sombra del techo de la tribuna sobre media cancha.
      ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,238,180,0.55)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(138,150,176)';
      const y0 = cy - hh * 0.12, n = 9, bw = (hw * 2.6) / n;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, y0 - hh * 0.34);
      for (let i = n; i >= 0; i--) { const x = cx - hw * 1.3 + i * bw, y = y0 + ((cx - x) / hw) * hh * 0.26; ctx.lineTo(x, y); ctx.lineTo(x, y + hh * 0.07); ctx.lineTo(x - bw * 0.5, y + hh * 0.07 + bw * 0.5 * hh * 0.26 / hw); ctx.lineTo(x - bw * 0.5, y + bw * 0.5 * hh * 0.26 / hw); }
      ctx.lineTo(0, y0 + hh * 0.4); ctx.closePath(); ctx.fill();
    } else if (mode === 'moon') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(86,104,170)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen'; flood(cx + hw * 0.55, cy - hh * 0.7, hw * 0.95, 'rgba(205,222,255,0.5)'); flood(cx + hw * 0.55, cy - hh * 0.7, hh * 0.45, 'rgba(236,242,255,0.4)');
    } else if (mode === 'gloom') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(140,152,166)'; ctx.fillRect(0, 0, w, h);
      dark(0.2, 1.2, [[0, 'rgba(8,14,24,0)'], [1, 'rgba(8,14,24,0.55)']]);
      ctx.globalCompositeOperation = 'screen'; flood(cx - hw * 0.4, cy - hh, hw * 0.7, 'rgba(176,206,255,0.3)');
    } else if (mode === 'neon') {
      ctx.fillStyle = 'rgba(10,4,30,0.4)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen'; flood(cx - hw, cy, hw * 1.15, 'rgba(255,40,160,0.62)'); flood(cx + hw, cy, hw * 1.15, 'rgba(0,200,255,0.62)'); flood(cx, cy, hh * 0.9, 'rgba(150,90,255,0.32)');
    } else if (mode === 'disco') {
      ctx.fillStyle = 'rgba(8,4,24,0.46)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      const cs = ['255,70,140', '70,200,255', '255,220,80', '150,100,255', '90,255,160', '255,140,70'];
      for (let i = 0; i < 11; i++) { const px = cx - hw * 0.94 + (i * 0.188 + 0.02) * hw, py = cy + Math.sin(i * 2.4) * hh * 0.62, rr = hh * (0.3 + 0.13 * ((i * 7) % 3)), g = ctx.createRadialGradient(px, py, 0, px, py, rr); g.addColorStop(0, `rgba(${cs[i % 6]},0.6)`); g.addColorStop(0.7, `rgba(${cs[i % 6]},0.42)`); g.addColorStop(1, `rgba(${cs[i % 6]},0)`); ctx.fillStyle = g; ctx.fillRect(px - rr, py - rr, rr * 2, rr * 2); }
    } else if (mode === 'aurora') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(84,104,150)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      for (const [off, c1, amp] of [[-0.62, '60,255,170', 0.2], [-0.12, '70,210,255', 0.26], [0.36, '176,90,255', 0.2]]) {
        const n = 90, bw = (hw * 2.2) / n;
        for (let i = 0; i < n; i++) { const x = cx - hw * 1.1 + i * bw, t = i / n, y = cy + hh * (off + Math.sin(t * 7 + off * 5) * amp), L = hh * (0.5 + 0.22 * Math.sin(i * 1.7) * Math.sin(i * 0.31)), g = ctx.createLinearGradient(0, y - L, 0, y + hh * 0.06); g.addColorStop(0, `rgba(${c1},0)`); g.addColorStop(0.9, `rgba(${c1},${(0.3 + 0.16 * Math.sin(i * 0.9)).toFixed(3)})`); g.addColorStop(1, `rgba(${c1},0)`); ctx.fillStyle = g; ctx.fillRect(x, y - L, bw + 0.6, L + hh * 0.06); }
      }
    } else if (mode === 'inferno') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(176,120,104)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      linear(0, cy + hh * 1.05, 0, cy - hh * 0.35, [[0, 'rgba(255,90,10,0.62)'], [0.4, 'rgba(255,60,10,0.24)'], [1, 'rgba(255,40,0,0)']]);
      linear(0, cy - hh * 1.05, 0, cy + hh * 0.2, [[0, 'rgba(255,60,10,0.4)'], [1, 'rgba(255,40,0,0)']]);
      ctx.globalCompositeOperation = 'source-over'; dark(0.65, 1.4, [[0, 'rgba(30,0,0,0)'], [1, 'rgba(30,0,0,0.5)']]);
    } else if (mode === 'deep') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(92,170,206)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 7; i++) { const x = cx - hw * 0.95 + i * hw * 0.32, ww = hw * (0.05 + 0.035 * (i % 3)); ctx.fillStyle = (() => { const g = ctx.createLinearGradient(0, cy - hh, 0, cy + hh); g.addColorStop(0, 'rgba(190,250,255,0.36)'); g.addColorStop(1, 'rgba(120,230,255,0)'); return g; })(); ctx.beginPath(); ctx.moveTo(x, cy - hh * 1.1); ctx.lineTo(x + ww, cy - hh * 1.1); ctx.lineTo(x + ww * 2.6 + hh * 0.3, cy + hh); ctx.lineTo(x + hh * 0.3 - ww, cy + hh); ctx.closePath(); ctx.fill(); }
      ctx.globalCompositeOperation = 'source-over'; dark(0.5, 1.3, [[0, 'rgba(0,14,34,0)'], [1, 'rgba(0,14,34,0.5)']]);
    } else if (mode === 'broadcast') {
      // Como en la tele: más vivo, claro arriba y apenas oscuro en los bordes.
      ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,255,255,0.34)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'overlay'; linear(0, cy - hh, 0, cy + hh, [[0, 'rgba(255,255,255,0.3)'], [1, 'rgba(0,10,20,0.3)']]);
      dark(0.75, 1.4, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.34)']]);
    } else if (mode === 'night') {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(120,150,225)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      flood(cx, cy, diag * 0.85, 'rgba(190,215,255,0.26)');
      dark(0.6, 1.3, [[0, 'rgba(0,0,20,0)'], [1, 'rgba(0,0,20,0.42)']]);
    } else if (mode === 'stripes') {
      const n = 14;
      const bw = (hw * 2) / n;
      for (let i = 0; i < n; i += 1) {
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.07)';
        ctx.fillRect(cx - hw + i * bw, 0, bw, h);
      }
      dark(0.5, 1.3, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.36)']]);
    } else if (mode === 'cinema') {
      const bar = Math.max(h * 0.12, 40);
      for (const top of [true, false]) {
        const g = ctx.createLinearGradient(0, top ? 0 : h, 0, top ? bar * 2.2 : h - bar * 2.2);
        g.addColorStop(0, 'rgba(0,0,0,0.78)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, top ? 0 : h - bar * 2.2, w, bar * 2.2);
      }
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = 'rgba(255,170,90,0.18)';
      ctx.fillRect(0, 0, w, h);
      dark(0.5, 1.3, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.4)']]);
    } else if (mode === 'spot') {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, diag * 0.9);
      g.addColorStop(0, 'rgba(255,244,214,0.3)');
      g.addColorStop(0.55, 'rgba(255,244,214,0.1)');
      g.addColorStop(1, 'rgba(255,244,214,0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      dark(0.7, 1.35, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.3)']]);
    } else if (mode === 'corners') {
      ctx.globalCompositeOperation = 'screen';
      const rad = hw * 0.7;
      for (const [kx, ky] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = cx + kx * hw;
        const py = cy + ky * hh;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, 'rgba(255,248,225,0.3)');
        g.addColorStop(1, 'rgba(255,248,225,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }
  } finally {
    ctx.restore();
  }
}

/* ── Logo en el centro ────────────────────────────────────────────── */

/**
 * La marca de agua. `bounds` puede ser null (estadio sin medidas): ahí se usa
 * un tamaño fijo razonable.
 */
function paintCrest(ctx, world, bounds, img, opacity, sizeRatio) {
  if (!img || !(img.naturalWidth > 0)) return;
  const base = bounds ? Math.min(bounds.halfH, bounds.halfW / 2) * 2 : 280;
  const s = Math.max(20, base * sizeRatio);
  const ar = img.naturalHeight / img.naturalWidth || 1;
  ctx.save();
  try {
    ctx.setTransform(world);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.min(0.9, Math.max(0.02, opacity));
    ctx.drawImage(img, -s / 2, (-s * ar) / 2, s, s * ar);
  } finally {
    ctx.restore();
  }
}

/* ── Aspecto de las fichas ──────────────────────────────────────────── */

/**
 * Brillo y relieve sobre un disco ya rellenado. Usa el trazo en curso (el
 * círculo del disco) como recorte, así que se llama justo antes del `stroke()`.
 */
/* Los degradados de las fichas se arman una vez por estilo y tamaño, alrededor del (0,0), y se
   corren con translate. Antes se creaban de nuevo por cada ficha en cada cuadro. */
const discGrads = new Map();
function discGradient(ctx, style, r) {
  const key = style + '|' + r.toFixed(2);
  let g = discGrads.get(key);
  if (g) return g;
  if (style === 'metal') {
    g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,0.6)');
    g.addColorStop(0.32, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0.4)');
  } else if (style === 'glass') {
    g = ctx.createRadialGradient(-r * 0.3, -r * 0.45, r * 0.05, 0, 0, r);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.18)');
    g.addColorStop(0.7, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0.28)');
  } else {
    g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
    g.addColorStop(0, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.04)');
    g.addColorStop(1, 'rgba(0,0,0,0.5)');
  }
  if (discGrads.size > 48) discGrads.clear();
  discGrads.set(key, g);
  return g;
}

function discOverlay(ctx, style, x, y, r, strokeFn) {
  if (!(r > 0)) return;
  // Camino rápido: los estilos de un solo degradado rellenan el trazado del disco tal cual está
  // (sin recorte ni rectángulo), con el degradado guardado. El trazado queda intacto para el contorno.
  if (style === 'metal' || style === 'glass' || style === 'sphere' || !style) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = discGradient(ctx, style || 'sphere', r);
    ctx.fill();
    ctx.restore();
    return;
  }
  /*
   * Los demás estilos (neón, gema, lunares…) son varios trazados con recorte:
   * hacerlos de cero por ficha y por cuadro era lo más caro del dibujo con un
   * estilo puesto. Se arman UNA vez por estilo, tamaño y zoom en una figurita y
   * en cada cuadro sólo se pega. El trazado del disco no se toca (`drawImage` no
   * lo usa), así que el contorno que viene después sale igual.
   */
  if (typeof ctx.getTransform === 'function' && ctx.canvas && ctx.canvas.ownerDocument) {
    try {
      const m = ctx.getTransform();
      const sc = Math.hypot(m.a, m.b) || 1;
      const key = `${style}|${r}|${Math.round(sc * 8)}`;
      let spr = overlaySprites.get(key);
      if (!spr) {
        if (overlaySprites.size > 96) overlaySprites.clear();
        const half = Math.ceil(r * 1.15 * sc) + 2;
        const cv = ctx.canvas.ownerDocument.createElement('canvas');
        cv.width = cv.height = half * 2;
        const g = cv.getContext('2d');
        g.setTransform(sc, 0, 0, sc, half, half);
        g.beginPath();
        g.arc(0, 0, r, 0, TAU);
        overlayBody(g, style, 0, 0, r, strokeFn);
        spr = { cv, half: half / sc };
        overlaySprites.set(key, spr);
      }
      ctx.drawImage(spr.cv, x - spr.half, y - spr.half, spr.half * 2, spr.half * 2);
      return;
    } catch (e) { /* sin figurita: se dibuja directo, como antes */ }
  }
  overlayBody(ctx, style, x, y, r, strokeFn);
}

const overlaySprites = new Map();
function overlayBody(ctx, style, x, y, r, strokeFn) {
  // `stroke` es el que parchea el preload: llamarlo desde acá se re-entraba a sí
  // mismo (era lo que hacía desaparecer todo con «Neón»). Se usa el original.
  const doStroke = () => (strokeFn ? strokeFn.call(ctx) : ctx.stroke());
  let rebuild = false;
  ctx.save();
  try {
    ctx.clip();
    let fill = null;
    if (style === 'neon') {
      // Tubo de neón: el centro se oscurece un poco para que el aro brille de
      // verdad, y el aro lleva un halo ancho y tenue, uno medio y el filo claro.
      rebuild = true;
      const core = ctx.createRadialGradient(x, y, 0, x, y, r * 0.78);
      core.addColorStop(0, 'rgba(0,0,0,0.3)');
      core.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = core;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeStyle = '#ffffff';
      for (const [w, a] of [[0.3, 0.14], [0.17, 0.28], [0.07, 0.95]]) {
        ctx.globalAlpha = a;
        ctx.lineWidth = Math.max(0.5, r * w);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.74, 0, TAU);
        doStroke();
      }
      ctx.globalAlpha = 1;
    } else if (style === 'metal') {
      fill = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      fill.addColorStop(0, 'rgba(255,255,255,0.6)');
      fill.addColorStop(0.32, 'rgba(255,255,255,0)');
      fill.addColorStop(0.55, 'rgba(0,0,0,0.3)');
      fill.addColorStop(0.8, 'rgba(255,255,255,0.32)');
      fill.addColorStop(1, 'rgba(0,0,0,0.4)');
    } else if (style === 'glass') {
      fill = ctx.createRadialGradient(x - r * 0.3, y - r * 0.45, r * 0.05, x, y, r);
      fill.addColorStop(0, 'rgba(255,255,255,0.75)');
      fill.addColorStop(0.28, 'rgba(255,255,255,0.18)');
      fill.addColorStop(0.7, 'rgba(255,255,255,0)');
      fill.addColorStop(1, 'rgba(255,255,255,0.28)');
    } else if (style === 'bubble') {
      // Burbuja: borde claro y un reflejo chico arriba a la izquierda.
      fill = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      fill.addColorStop(0, 'rgba(255,255,255,0)');
      fill.addColorStop(0.8, 'rgba(255,255,255,0.18)');
      fill.addColorStop(1, 'rgba(255,255,255,0.55)');
      ctx.fillStyle = fill;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.12, -0.7, 0, TAU);
      ctx.fill();
      rebuild = true;
      fill = null;
    } else if (style === 'target') {
      // Diana: dos anillos concéntricos.
      rebuild = true;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = Math.max(0.5, r * 0.1);
      for (const k of [0.36, 0.7]) {
        ctx.beginPath();
        ctx.arc(x, y, r * k, 0, TAU);
        doStroke();
      }
    } else if (style === 'stripes') {
      // Rayas diagonales oscuras.
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      const w = r * 0.3;
      for (let i = -3; i <= 3; i += 2) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.785);
        ctx.fillRect(-r * 1.5, i * w - w / 2, r * 3, w);
        ctx.restore();
      }
    } else if (style === 'gem') {
      // Gema: ocho facetas alternando claro y oscuro.
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.26)' : 'rgba(255,255,255,0.24)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r * 1.1, (i * TAU) / 8, ((i + 1) * TAU) / 8);
        ctx.closePath();
        ctx.fill();
      }
      rebuild = true;
    } else if (style === 'cartoon') {
      // Sombreado de dibujo: media luna oscura abajo a la derecha + brillo.
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.arc(x, y, r * 1.1, 0, TAU);
      ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.95, 0, TAU, true);
      ctx.fill('evenodd');
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(x - r * 0.42, y - r * 0.44, r * 0.14, 0, TAU);
      ctx.fill();
      rebuild = true;
    } else if (style === 'dots') {
      // Lunares claros.
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      for (const [dx, dy] of [[0, 0], [0.55, 0.05], [-0.55, 0.05], [0.28, -0.5], [-0.28, -0.5], [0.28, 0.52], [-0.28, 0.52]]) {
        ctx.beginPath();
        ctx.arc(x + dx * r, y + dy * r, r * 0.13, 0, TAU);
        ctx.fill();
      }
      rebuild = true;
    } else {
      // sphere
      fill = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
      fill.addColorStop(0, 'rgba(255,255,255,0.5)');
      fill.addColorStop(0.45, 'rgba(255,255,255,0.04)');
      fill.addColorStop(1, 'rgba(0,0,0,0.5)');
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  } finally {
    ctx.restore();
    // Los estilos que dibujan con su propio trazado dejan el del disco hecho
    // pedazos, y el contorno que viene después lo usa: se vuelve a armar.
    if (rebuild) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
    }
  }
}

/* ── Aspecto de la pelota ───────────────────────────────────────────── */

function pentagon(ctx, cx, cy, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = rot + (i * TAU) / 5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

/**
 * El dibujo de un estilo (con su color) como textura cuadrada, para la pelota
 * 3D: se pinta UNA vez sobre un lienzo aparte con el mismo código de siempre y
 * se guardan los píxeles. Se reusa mientras no cambie el estilo ni el color.
 */
/* ── Pelotas con foto ──────────────────────────────────────────────────
 * Las fotos vienen de ball-photos.js ya recortadas y achicadas (256 la común,
 * 128 la «plana» para el 3D). Se crea un <img> por documento —el del juego y
 * el del menú son distintos— y se dibuja con un solo drawImage. Mientras la
 * foto no terminó de cargar se usa el dibujo de siempre de ese estilo.
 */
let ballPhotoMap = null;
let ballPhotoHook = null;
const ballPhotoCache = new WeakMap();
// Mientras se arma la textura del 3D va la versión sin la luz de la foto.
let ballPhotoFlat = false;
function setBallPhotos(map, onReady) {
  ballPhotoMap = map || null;
  ballPhotoHook = typeof onReady === 'function' ? onReady : null;
}
function hasBallPhoto(style) {
  return !!(ballPhotoMap && ballPhotoMap[style]);
}
function ballPhotoOf(doc, style, flat) {
  if (!doc || !hasBallPhoto(style)) return null;
  let byDoc = ballPhotoCache.get(doc);
  if (!byDoc) { byDoc = {}; ballPhotoCache.set(doc, byDoc); }
  const key = `${style}|${flat ? 1 : 0}`;
  let entry = byDoc[key];
  if (!entry) {
    const Img = doc.defaultView && doc.defaultView.Image;
    if (!Img) return null;
    const img = new Img();
    entry = byDoc[key] = { img, ok: false };
    img.onload = () => {
      entry.ok = true;
      // La textura 3D de este estilo se armó con el dibujo de respaldo: se rehace.
      for (const k of Array.from(ballTextures.keys())) if (k.startsWith(`${style}|`)) ballTextures.delete(k);
      if (ballPhotoHook) { try { ballPhotoHook(doc, style); } catch (e) { /* sólo avisa */ } }
    };
    img.src = ballPhotoMap[style][flat ? 'flat' : 'photo'];
  }
  return entry.ok ? entry.img : null;
}
/** Carga de antemano todas las fotos en un documento (el menú, para la galería). */
function preloadBallPhotos(doc) {
  if (!ballPhotoMap) return;
  for (const style of Object.keys(ballPhotoMap)) { ballPhotoOf(doc, style, false); ballPhotoOf(doc, style, true); }
}

const BALL_TEX = 128;
const ballTextures = new Map();
/*
 * Los modelos 3D de verdad (ball-models.js): cada estilo pintado sobre la esfera
 * entera. Sólo en el juego —en el menú esto se carga como script común y no hay
 * `require`—. Se arman de a pedacitos (ver `bakeAsync`): mientras tanto se usa
 * el dibujo plano de antes, un instante.
 */
let ballModels = null;
try { ballModels = typeof require === 'function' ? require('./ball-models') : (typeof window !== 'undefined' && window.TL_BALL_MODELS) || null; } catch (e) { ballModels = null; }
/* Las estelas de cada pelota (main/ball-trails.js). */
let ballTrails = null;
try { ballTrails = typeof require === 'function' ? require('./ball-trails') : (typeof window !== 'undefined' && window.TL_BALL_TRAILS) || null; } catch (e) { ballTrails = null; }
const ballModelPending = new Set();
function ballModelTexture(doc, style, tint) {
  if (!ballModels || !doc || !ballModels.has(style)) return null;
  // La foto sólo cuenta en los que la usan de calcomanía: cuando carga, se rearma.
  const decalPhoto = ballModels.usesDecal(style) && hasBallPhoto(style) && !!ballPhotoOf(doc, style, false);
  const key = `${style}|${tint || ''}|model${decalPhoto ? 1 : 0}`;
  const have = ballTextures.get(key);
  if (have) return have;
  if (ballModelPending.has(key)) return null;
  let deco = null;
  if (ballModels.usesMap && ballModels.usesMap(style)) {
    const img = ballMapOf(doc, style);
    if (!img) return null; // todavía cargando: mientras tanto va la foto
    const c = doc.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    deco = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    c.width = 0;
  }
  ballModelPending.add(key);
  if (ballModels.usesDecal(style)) {
    // La miniatura entera, como calcomanía (con la foto de verdad si ya cargó).
    const S = 256, h = S / 2;
    const c = doc.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(h, h, h, 0, TAU); g.fill();
    g.beginPath(); g.arc(h, h, h, 0, TAU);
    try { ballOverlay(g, style, h, h, h, null, '', null); } catch (e) { /* sin calcomanía */ }
    deco = { size: S, data: g.getImageData(0, 0, S, S).data };
    c.width = 0;
  }
  const win = doc.defaultView;
  const later = win && win.setTimeout ? win.setTimeout.bind(win) : setTimeout;
  ballModels.bakeAsync(style, deco, tint, (tex) => {
    ballModelPending.delete(key);
    if (!tex) return;
    // Se descarta la más vieja (no todas): borrar todo obligaba a rearmar la que se está usando.
    while (ballTextures.size >= 40) ballTextures.delete(ballTextures.keys().next().value);
    ballTextures.set(key, tex);
  }, later);
  return null;
}
/** El mapa entero de un planeta, ya cargado, o null si todavía no. */
function ballMapOf(doc, style) {
  const src = ballPhotoMap && ballPhotoMap[style] && (ballPhotoMap[style].map || ballPhotoMap[style].flat);
  if (!src) return null;
  let byDoc = ballPhotoCache.get(doc);
  if (!byDoc) { byDoc = {}; ballPhotoCache.set(doc, byDoc); }
  let e = byDoc[`${style}|map`];
  if (!e) {
    const Img = doc.defaultView && doc.defaultView.Image;
    if (!Img) return null;
    e = byDoc[`${style}|map`] = { img: new Img(), ok: false };
    e.img.onload = () => { e.ok = true; if (ballPhotoHook) { try { ballPhotoHook(doc, style); } catch (x) { /* sólo avisa */ } } };
    e.img.src = src;
  }
  return e.ok ? e.img : null;
}

/* ── Efectos de la pelota: lo que la rodea y la estela ────────────────────
 * Cada uno es una animación ya dibujada (assets/fx/*.webp): 32 cuadros de 160 px que
 * se repiten sin corte y, abajo, 16 edades de una bocanada para la estela. En la partida
 * no se calcula nada: se estampan dos cuadros fundidos (así va fluido a cualquier FPS) y
 * unas pocas bocanadas. Va DEBAJO de la pelota: el borde y el tamaño real no cambian.
 */
const FX_S = 160, FX_N = 32, FX_COLS = 8, FX_RM = 2.5, PUFF_S = 80, PUFF_N = 16, PUFF_RM = 1.55;
// [segundos por vuelta, cuánto gira el dibujo en una vuelta (para fundir sin que se vea doble)]
const FX = {
  fire: [1.5, 0], lava: [2.6, 0], sun: [3, 0], galaxy: [7, -Math.PI], void: [2.2, 0], plasma: [2.8, 0], thunder: [1.5, 0], aurora: [4.4, 0],
  toxic: [3, 0], holo: [4.4, 0], water: [2.6, 0], ice: [4, 0], quartz: [4, 0], gold: [3, 0], neon: [2.6, 0], orb: [2.4, Math.PI * 2], circuit: [2.6, 0],
  earth: [1, 0], neptune: [1, 0], gasgiant: [1, 0], saturn: [3.2, 0], disco: [5, Math.PI / 3], star: [2.6, 0]
};
const FX_IDS = Object.keys(FX);
let fxSource = null;
const fxCache = new WeakMap();
/** `fn(nombre)` devuelve de dónde se lee la hoja: en el menú una ruta, en el juego el archivo. */
function setFxSource(fn) { fxSource = fn; }
function fxSheet(doc, name) {
  let by = fxCache.get(doc);
  if (!by) { by = {}; fxCache.set(doc, by); }
  const hit = by[name];
  if (hit) return hit.img;
  const e = by[name] = { img: null };
  const win = doc.defaultView;
  if (!win || !fxSource) { delete by[name]; return null; }
  let src = null;
  try { src = fxSource(name); } catch (x) { return null; }
  if (!src) return null;
  const im = new win.Image();
  im.onload = () => {
    const done = (b) => { e.img = b; if (ballPhotoHook) { try { ballPhotoHook(doc, name); } catch (x) { /* sólo avisa */ } } };
    // Ya descomprimida: una <img> se puede volver a descomprimir en medio de la partida.
    if (win.createImageBitmap) win.createImageBitmap(im).then(done, () => done(im)); else done(im);
  };
  im.src = src;
  return null;
}
const hasAura = (style) => !!FX[style];
/** `ms`: reloj. `still`: el cuadro quieto de las miniaturas. */
function ballAura(ctx, style, x, y, r, ms, power, still) {
  const f = FX[style];
  if (!f || !(r > 0)) return;
  const doc = ctx.canvas.ownerDocument, k = r * FX_RM, al = ctx.globalAlpha, pw = power === undefined ? 1 : power;
  if (still) {
    const s = fxSheet(doc, 'stills'), n = FX_IDS.indexOf(style);
    if (s) ctx.drawImage(s, (n % 8) * FX_S, (n / 8 | 0) * FX_S, FX_S, FX_S, x - k, y - k, k * 2, k * 2);
    return;
  }
  const img = fxSheet(doc, style);
  if (!img) return;
  const p = ((ms / 1000 / f[0]) % 1) * FX_N, a = p | 0, b = (a + 1) % FX_N, q = p - a, step = f[1] / FX_N;
  const put = (i, alpha, rot) => {
    if (alpha < 0.01) return;
    ctx.globalAlpha = al * pw * alpha;
    if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(img, (i % FX_COLS) * FX_S, (i / FX_COLS | 0) * FX_S, FX_S, FX_S, -k, -k, k * 2, k * 2); ctx.restore(); } else ctx.drawImage(img, (i % FX_COLS) * FX_S, (i / FX_COLS | 0) * FX_S, FX_S, FX_S, x - k, y - k, k * 2, k * 2);
  };
  put(a, 1 - q * q, step * q);
  put(b, 1 - (1 - q) * (1 - q), -step * (1 - q));
  ctx.globalAlpha = al;
}

/*
 * Lo que se mueve ADENTRO de la pelota (assets/fx/dentro*.webp): 32 cuadros de 96 px ya
 * dibujados. Se pega encima del dibujo y debajo del borde; son dos `drawImage` por cuadro.
 */
const IN_S = 96;
const INSIDE = {
  fire: 1.5, lava: 5, sun: 4, galaxy: 7, void: 3.2, plasma: 2.4, thunder: 3, aurora: 5, toxic: 3.6, holo: 4, water: 3.4, ice: 3.6, quartz: 4.5, gold: 4, neon: 2.2, orb: 5,
  circuit: 2.8, earth: 9, neptune: 7, gasgiant: 8, saturn: 5, disco: 3.4, star: 3
};
function ballInside(ctx, style, x, y, r, ms) {
  const loop = INSIDE[style];
  if (!loop || !(r > 0)) return;
  const img = fxSheet(ctx.canvas.ownerDocument, `dentro${style}`);
  if (!img) return;
  const p = ((ms / 1000 / loop) % 1) * FX_N, a = p | 0, b = (a + 1) % FX_N, al = ctx.globalAlpha;
  ctx.drawImage(img, (a % FX_COLS) * IN_S, (a / FX_COLS | 0) * IN_S, IN_S, IN_S, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = al * (p - a);
  ctx.drawImage(img, (b % FX_COLS) * IN_S, (b / FX_COLS | 0) * IN_S, IN_S, IN_S, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = al;
}

/* ── La estela de la pelota ── */
const BT_N = 96;
const bt = { x: new Float32Array(BT_N), y: new Float32Array(BT_N), at: new Float64Array(BT_N), d: new Float64Array(BT_N), head: 0, count: 0 };
// El camino que se va a dibujar, de la pelota hacia atrás: punto, edad (0 a 1) y recorrido.
const tx = new Float32Array(BT_N), ty = new Float32Array(BT_N), ta = new Float32Array(BT_N), td = new Float64Array(BT_N);
/** Las pelotas sin dibujo propio dejan una cinta de su color. */
const RIBBON = {
  soccer: '#ffffff', vintage: '#c98a5a', tennis: '#d8f23c', basket: '#f08a3c', basketball: '#f08a3c', volley: '#ffd83c', volleyball: '#ffd83c', baseball: '#fff4e6', bowling: '#6a7bff', golf: '#ffffff', rugby: '#b9764a', beach: '#ff7a8a', pool: '#f2f2f2', eight: '#c8c8d2', puck: '#c8c8d2',
  moon: '#e6e6ee', io: '#f2e27a', asteroid: '#b8b0a8', orange: '#ff9a2a', grapefruit: '#ff8a5a', pomegranate: '#e0324a', coconut: '#c89a78', apple: '#f0503c', lychee: '#ff8aa0', melon: '#9be06a', pumpkin: '#ff8a1e', donut: '#ff8ad0', peso: '#ffe08a'
};
// Estas tres siguen con la bocanada de siempre; el resto tiene su forma en ball-trails.js.
const PUFF_TRAIL = { fire: 1, lava: 1, sun: 1 };
const trailPath = { x: tx, y: ty, a: ta, d: td, n: 0 };
const hasBallTrail = (style) => !!style && style !== 'default';
function resetBallTrail() { bt.head = bt.count = 0; }
function noteBallTrail(x, y, now) {
  const last = (bt.head - 1 + BT_N) % BT_N;
  let d = 0;
  if (bt.count) {
    const s = Math.hypot(x - bt.x[last], y - bt.y[last]);
    if (s > 160 || now - bt.at[last] > 400) resetBallTrail(); // saque del medio, corte o cambio de cancha
    else if (s < 0.6 || now - bt.at[last] < 6) return;
    else d = bt.d[last] + s;
  }
  bt.x[bt.head] = x; bt.y[bt.head] = y; bt.at[bt.head] = now; bt.d[bt.head] = d;
  bt.head = (bt.head + 1) % BT_N;
  if (bt.count < BT_N) bt.count++;
}
/** La estela de la pelota que está en (x, y). `len`: largo, `power`: fuerza. */
function drawBallTrail(ctx, style, x, y, r, now, tint, len, power) {
  const life = 460 * (len || 1);
  let n = 0;
  const h = (bt.head - 1 + BT_N) % BT_N;
  if (!bt.count) return;
  tx[0] = x; ty[0] = y; ta[0] = 0; td[0] = bt.d[h] + Math.hypot(x - bt.x[h], y - bt.y[h]); n = 1;
  for (let i = 0; i < bt.count && n < BT_N; i++) {
    const k = (h - i + BT_N) % BT_N, age = (now - bt.at[k]) / life;
    if (age >= 1) break;
    if (td[n - 1] - bt.d[k] < 0.01) continue;
    tx[n] = bt.x[k]; ty[n] = bt.y[k]; ta[n] = age; td[n] = bt.d[k]; n++;
  }
  paintBallTrail(ctx, style, r, n, tint, power === undefined ? 1 : power, x, y, now);
}
/** La misma estela sobre un camino inventado (la vista previa, con la pelota quieta en pantalla). */
function demoBallTrail(ctx, style, x, y, r, ms, tint, len, power) {
  const v = r * 0.0135, life = 460 * (len || 1);
  for (let i = 0; i < 40; i++) {
    const age = i / 39, s = v * life * age;
    tx[i] = x - s; ty[i] = y + Math.sin(s / (r * 4.4)) * r * 0.55; ta[i] = age; td[i] = v * ms - s + 1e4 * r;
  }
  paintBallTrail(ctx, style, r, 40, tint, power === undefined ? 1 : power, x, y, ms);
}
function paintBallTrail(ctx, style, r, n, tint, power, x, y, ms) {
  if (n < 2) return;
  const long = td[0] - td[n - 1];
  // Despacio no hay estela: aparece de a poco con la velocidad.
  const fast = Math.min(1, Math.max(0, (long - r * 1.4) / (r * 3.2)));
  if (fast <= 0) return;
  if (ballTrails && !PUFF_TRAIL[style] && ballTrails.has(style)) {
    trailPath.n = n;
    ballTrails.paint(ctx, style, trailPath, r, ms, power * fast, FX[style] ? '' : tint);
    return;
  }
  const al = ctx.globalAlpha, img = FX[style] ? fxSheet(ctx.canvas.ownerDocument, style) : null;
  if (!FX[style]) {
    const color = tint || RIBBON[style] || '#ffffff', e = n - 1;
    const g = ctx.createLinearGradient(x, y, tx[e], ty[e]);
    g.addColorStop(0, `${color}b8`); g.addColorStop(0.45, `${color}4d`); g.addColorStop(1, `${color}00`);
    // Dos capas: una ancha y suave y el centro más claro.
    ctx.fillStyle = g;
    for (const [wide, a2] of [[0.8, 0.7], [0.36, 1]]) {
      const P = new (ctx.canvas.ownerDocument.defaultView.Path2D)();
      for (let side = 1; side >= -1; side -= 2) for (let j = 0; j < n; j++) {
        const i = side > 0 ? j : e - j, a = Math.max(0, i - 1), b = Math.min(e, i + 1), dx = tx[a] - tx[b], dy = ty[a] - ty[b], m = Math.hypot(dx, dy) || 1, w = r * wide * (1 - ta[i]) * side;
        P.lineTo(tx[i] - dy / m * w, ty[i] + dx / m * w);
      }
      ctx.globalAlpha = al * power * fast * a2; ctx.fill(P);
    }
    ctx.globalAlpha = al;
    return;
  }
  if (!img) return;
  // Las bocanadas quedan clavadas en el camino: se numeran por el recorrido, no por el cuadro.
  const step = Math.max(r * 0.42, long / 26), first = Math.ceil(td[n - 1] / step), last = Math.floor(td[0] / step);
  let i = n - 1;
  for (let s = first; s <= last; s++) {
    const d = s * step;
    while (i > 0 && td[i - 1] < d) i--;
    if (i === 0) break;
    const u = (d - td[i]) / ((td[i - 1] - td[i]) || 1), age = ta[i] + (ta[i - 1] - ta[i]) * u, px = tx[i] + (tx[i - 1] - tx[i]) * u, py = ty[i] + (ty[i - 1] - ty[i]) * u;
    const h1 = Math.sin(s * 12.9898) * 43758.5453, h = h1 - Math.floor(h1), h2 = (h * 97.13) % 1;
    const z = r * PUFF_RM * (0.95 - age * 0.55) * (0.85 + h * 0.3), j = r * 0.34 * age, a = Math.pow(1 - age, 0.8);
    ctx.globalAlpha = al * power * fast * a;
    ctx.save();
    ctx.translate(px + (h - 0.5) * j * 2, py + (h2 - 0.5) * j * 2);
    ctx.rotate(h * TAU);
    ctx.drawImage(img, Math.min(PUFF_N - 1, age * PUFF_N | 0) * PUFF_S, FX_S * 4, PUFF_S, PUFF_S, -z, -z, z * 2, z * 2);
    ctx.restore();
  }
  ctx.globalAlpha = al;
}

/** Deja armado de antemano el modelo 3D de la pelota elegida (al cambiar el estilo). */
function warmBallModel(doc, style, tint) {
  try { ballModelTexture(doc, style, tint); } catch (e) { /* se arma al usarla */ }
}
function ballTexture(ctx, style, tint) {
  const model = ballModelTexture(ctx.canvas.ownerDocument, style, tint);
  if (model) return model;
  const key = `${style}|${tint || ''}`;
  let tex = ballTextures.get(key);
  if (tex) return tex;
  const photoReady = !hasBallPhoto(style) || !!ballPhotoOf(ctx.canvas.ownerDocument, style, true);
  const c = ctx.canvas.ownerDocument.createElement('canvas');
  c.width = c.height = BALL_TEX;
  const g = c.getContext('2d');
  const h = BALL_TEX / 2;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(h, h, h, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(h, h, h, 0, TAU);
  ballPhotoFlat = true;
  try { ballOverlay(g, style, h, h, h, null, tint, null); } finally { ballPhotoFlat = false; }
  tex = { size: BALL_TEX, data: g.getImageData(0, 0, BALL_TEX, BALL_TEX).data };
  c.width = 0;
  // Se guarda aunque la foto no haya llegado: si no, se rearmaría en cada cuadro
  // (y para siempre si la foto fallara). Cuando la foto carga, su `onload` borra
  // esta textura y la próxima sale con la foto.
  void photoReady;
  while (ballTextures.size >= 40) ballTextures.delete(ballTextures.keys().next().value);
  ballTextures.set(key, tex);
  return tex;
}

/**
 * Dibujo sobre la pelota ya rellenada. Igual que `discOverlay`: usa el trazo en
 * curso (el círculo de la pelota) como recorte y se llama justo antes del
 * `stroke()`. `strokeFn` es el `stroke` original, para no re-entrar al parche.
 */
function ballOverlay(ctx, style, x, y, r, strokeFn, tint, fx3d) {
  if (!(r > 0)) return;
  const doStroke = () => (strokeFn ? strokeFn.call(ctx) : ctx.stroke());
  // Con la pelota 3D puesta el dibujo gira con ella y el sombreado va ENCIMA
  // (antes el estilo se pintaba plano sobre el sombreado y lo tapaba).
  let turned = false;
  ctx.save();
  try {
    ctx.clip();
    // Pelota 3D de verdad: el dibujo se mapea sobre una esfera que rueda.
    if (fx3d && fx3d.sphere && fx3d.state) {
      fx3d.sphere(ctx, x, y, r, fx3d.state, ballTexture(ctx, style, tint));
      if (style === 'default' && fx3d.surface) fx3d.surface(ctx, x, y, r, fx3d.state);
      fx3d.shade(ctx, x, y, r);
      return;
    }
    // El color de la pelota: se multiplica sobre el relleno, así una blanca toma el
    // color elegido y una con imagen sólo se tiñe.
    if (tint) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = tint;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (fx3d) {
      ctx.save();
      turned = true;
      ctx.translate(x, y);
      ctx.rotate(fx3d.spin);
      ctx.translate(-x, -y);
    }
    const photo = hasBallPhoto(style) ? ballPhotoOf(ctx.canvas.ownerDocument, style, ballPhotoFlat || !!fx3d) : null;
    if (photo) {
      ctx.drawImage(photo, x - r, y - r, r * 2, r * 2);
    } else if (style === 'soccer') {
      // Pentágono negro al medio y cinco más cortados por el borde.
      ctx.fillStyle = '#16181d';
      pentagon(ctx, x, y, r * 0.36, -Math.PI / 2);
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 5 + TAU / 10;
        pentagon(ctx, x + Math.cos(a) * r * 0.98, y + Math.sin(a) * r * 0.98, r * 0.34, a);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(22,24,29,0.55)';
      ctx.lineWidth = Math.max(0.4, r * 0.06);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 5;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.36, y + Math.sin(a) * r * 0.36);
        ctx.lineTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
        doStroke();
      }
    } else if (style === 'neon') {
      // Esfera de neón: fondo oscuro, luz que sube desde el borde y un aro
      // brillante con su halo.
      ctx.fillStyle = 'rgba(6,12,34,0.86)';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      const glow = ctx.createRadialGradient(x, y, r * 0.3, x, y, r);
      glow.addColorStop(0, 'rgba(0,229,255,0)');
      glow.addColorStop(1, 'rgba(0,229,255,0.55)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeStyle = '#00e5ff';
      for (const [w, a] of [[0.26, 0.16], [0.13, 0.4]]) {
        ctx.globalAlpha = a;
        ctx.lineWidth = Math.max(0.6, r * w);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.66, 0, TAU);
        doStroke();
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(0.5, r * 0.05);
      ctx.strokeStyle = '#c9fdff';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.66, 0, TAU);
      doStroke();
      const core = ctx.createRadialGradient(x, y, 0, x, y, r * 0.3);
      core.addColorStop(0, 'rgba(200,253,255,0.5)');
      core.addColorStop(1, 'rgba(200,253,255,0)');
      ctx.fillStyle = core;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (style === 'gold') {
      const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      g.addColorStop(0, 'rgba(255,240,170,0.95)');
      g.addColorStop(0.45, 'rgba(214,170,60,0.92)');
      g.addColorStop(0.7, 'rgba(255,226,120,0.92)');
      g.addColorStop(1, 'rgba(150,108,30,0.95)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (style === 'beach') {
      const cols = ['#e5483f', '#ffffff', '#f2c230', '#ffffff', '#3b8be0', '#ffffff'];
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = cols[i];
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r * 1.1, (i * TAU) / 6, ((i + 1) * TAU) / 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (style === 'eight') {
      ctx.fillStyle = '#111317';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#111317';
      ctx.font = `bold ${(r * 0.8).toFixed(2)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('8', x, y + r * 0.04);
    } else if (style === 'star') {
      ctx.fillStyle = '#f2c230';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 ? r * 0.28 : r * 0.7;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(0.4, r * 0.07);
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      doStroke();
    } else if (style !== 'default') {
      extraBall(ctx, style, x, y, r);
    }
    if (turned) {
      turned = false;
      ctx.restore();
    }
    if (fx3d) fx3d.shade(ctx, x, y, r);
  } finally {
    if (turned) ctx.restore();
    ctx.restore();
    // El contorno que viene después usa el trazo del círculo: se vuelve a armar.
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
  }
}

/* ── Más pelotas ────────────────────────────────────────────────────────
 * Todas se dibujan ya recortadas contra el círculo de la pelota (ver
 * `ballOverlay`), con trazados simples: nada de imágenes ni de cuentas por
 * cuadro más allá de unas decenas de líneas. Cada una pinta su propio fondo.
 */
function disc(ctx, x, y, r, fill) {
  ctx.fillStyle = fill;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function polygon(ctx, cx, cy, r, sides, rot) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * TAU) / sides;
    if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
}

/** Dos costuras curvas, como las del tenis y el béisbol. */
function twoSeams(ctx, x, y, r, off, sweep) {
  ctx.beginPath();
  ctx.arc(x - r * off, y, r * 1.02, -sweep, sweep);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + r * off, y, r * 1.02, Math.PI - sweep, Math.PI + sweep);
  ctx.stroke();
}

function extraBall(ctx, style, x, y, r) {
  const lw = Math.max(0.4, r * 0.07);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (style === 'triangles') {
    // Fútbol de triángulos: uno al medio y tres cortados por el borde.
    disc(ctx, x, y, r, '#f4f4f2');
    ctx.fillStyle = '#d4312b';
    polygon(ctx, x, y, r * 0.42, 3, -Math.PI / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,24,34,0.55)';
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.fillStyle = '#1f3f8f';
    for (let k = 0; k < 3; k++) {
      const a = Math.PI / 6 + (k * TAU) / 3;
      polygon(ctx, x + Math.cos(a) * r * 1.0, y + Math.sin(a) * r * 1.0, r * 0.5, 3, a + Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  } else if (style === 'vintage') {
    // Fútbol de cuero: marrón, con costuras y la tira de cordones.
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, '#b9703a');
    g.addColorStop(1, '#6e3a18');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(40,20,8,0.7)';
    ctx.lineWidth = lw;
    twoSeams(ctx, x, y, r, 1.3, 0.9);
    ctx.strokeStyle = '#f0e2c0';
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.55);
    ctx.lineTo(x, y + r * 0.55);
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.18, y + i * r * 0.22 - r * 0.05);
      ctx.lineTo(x + r * 0.18, y + i * r * 0.22 + r * 0.05);
      ctx.stroke();
    }
  } else if (style === 'tennis') {
    disc(ctx, x, y, r, '#cfe232');
    ctx.fillStyle = 'rgba(120,140,10,0.22)';
    for (const [dx, dy] of [[-0.5, -0.3], [0.2, -0.6], [0.55, 0.1], [-0.2, 0.45], [0.3, 0.6], [-0.65, 0.3]]) {
      ctx.beginPath();
      ctx.arc(x + dx * r, y + dy * r, r * 0.16, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = '#fbfbf2';
    ctx.lineWidth = Math.max(0.6, r * 0.11);
    twoSeams(ctx, x, y, r, 1.28, 0.95);
  } else if (style === 'basket') {
    disc(ctx, x, y, r, '#df7a2b');
    ctx.strokeStyle = '#2a1608';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - r * 1.35, y, r * 1.02, -0.78, 0.78);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + r * 1.35, y, r * 1.02, Math.PI - 0.78, Math.PI + 0.78);
    ctx.stroke();
  } else if (style === 'volley') {
    disc(ctx, x, y, r, '#f7f4ea');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.7);
    ctx.fillStyle = '#2f6fdb';
    ctx.fillRect(-r * 1.4, -r * 0.62, r * 2.8, r * 0.42);
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(-r * 1.4, -r * 0.2, r * 2.8, r * 0.42);
    ctx.fillStyle = '#2f6fdb';
    ctx.fillRect(-r * 1.4, r * 0.22, r * 2.8, r * 0.42);
    ctx.restore();
    ctx.strokeStyle = 'rgba(30,30,40,0.45)';
    ctx.lineWidth = lw * 0.8;
    for (const k of [-0.62, -0.2, 0.22, 0.64]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.7);
      ctx.beginPath();
      ctx.moveTo(-r * 1.4, k * r);
      ctx.lineTo(r * 1.4, k * r);
      ctx.stroke();
      ctx.restore();
    }
  } else if (style === 'baseball') {
    disc(ctx, x, y, r, '#f6f1e4');
    ctx.strokeStyle = '#c4282f';
    ctx.lineWidth = Math.max(0.5, r * 0.09);
    ctx.setLineDash([r * 0.13, r * 0.1]);
    twoSeams(ctx, x, y, r, 1.2, 0.85);
    ctx.setLineDash([]);
  } else if (style === 'golf') {
    disc(ctx, x, y, r, '#f8f8f6');
    ctx.fillStyle = 'rgba(70,80,95,0.2)';
    ctx.beginPath();
    const step = r * 0.36;
    for (let j = -3; j <= 3; j++) {
      for (let i = -3; i <= 3; i++) {
        const px = x + i * step + (j & 1 ? step / 2 : 0);
        const py = y + j * step * 0.87;
        if ((px - x) * (px - x) + (py - y) * (py - y) < r * r * 1.2) {
          ctx.moveTo(px + step * 0.34, py);
          ctx.arc(px, py, step * 0.34, 0, TAU);
        }
      }
    }
    ctx.fill();
  } else if (style === 'bowling') {
    const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, '#2c4aa8');
    g.addColorStop(0.5, '#171f4a');
    g.addColorStop(1, '#3a1a5c');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = '#05060c';
    for (const [dx, dy, k] of [[-0.22, -0.5, 0.13], [0.2, -0.5, 0.13], [0, -0.22, 0.16]]) {
      ctx.beginPath();
      ctx.arc(x + dx * r, y + dy * r, r * k, 0, TAU);
      ctx.fill();
    }
  } else if (style === 'earth') {
    disc(ctx, x, y, r, '#2b6fb8');
    ctx.fillStyle = '#4ea35b';
    for (const [dx, dy, rx, ry, rot] of [[-0.35, -0.2, 0.42, 0.28, 0.5], [0.45, 0.25, 0.3, 0.45, -0.3], [-0.1, 0.62, 0.35, 0.16, 0.1], [0.3, -0.62, 0.3, 0.14, -0.2]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * r, y + dy * r, rx * r, ry * r, rot, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const [dx, dy, rx, ry] of [[0.1, -0.1, 0.4, 0.07], [-0.4, 0.4, 0.3, 0.06]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * r, y + dy * r, rx * r, ry * r, 0.3, 0, TAU);
      ctx.fill();
    }
  } else if (style === 'moon') {
    disc(ctx, x, y, r, '#b8b6ae');
    for (const [dx, dy, k] of [[-0.35, -0.3, 0.3], [0.38, 0.1, 0.22], [-0.05, 0.5, 0.2], [0.35, -0.55, 0.14], [-0.6, 0.25, 0.13]]) {
      ctx.fillStyle = 'rgba(70,70,66,0.38)';
      ctx.beginPath();
      ctx.arc(x + dx * r, y + dy * r, r * k, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = lw * 0.8;
      ctx.beginPath();
      ctx.arc(x + dx * r - r * 0.02, y + dy * r - r * 0.02, r * k, Math.PI * 0.9, Math.PI * 1.7);
      ctx.stroke();
    }
  } else if (style === 'disco') {
    disc(ctx, x, y, r, '#8d939c');
    const n = 6;
    const cell = (r * 2) / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h = (i * 37 + j * 53 + i * j * 11) % 5;
        ctx.fillStyle = ['#e9edf2', '#b4bac4', '#7d848f', '#d3d8e0', '#5d636d'][h];
        ctx.fillRect(x - r + i * cell + 0.4, y - r + j * cell + 0.4, cell - 0.8, cell - 0.8);
      }
    }
  } else if (style === 'orb') {
    // Orbe: espiral clara sobre un fondo violeta profundo, con núcleo brillante.
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#5ff0d0');
    g.addColorStop(0.3, '#2a8f9e');
    g.addColorStop(0.7, '#2a1466');
    g.addColorStop(1, '#0d0722');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(190,255,240,0.55)';
    ctx.lineWidth = Math.max(0.5, r * 0.08);
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * TAU * 1.6;
      const rad = r * (0.12 + t * 0.8);
      if (i) ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.stroke();
  } else if (style === 'pumpkin') {
    disc(ctx, x, y, r, '#e8741c');
    ctx.strokeStyle = 'rgba(110,40,0,0.5)';
    ctx.lineWidth = lw * 1.2;
    for (const k of [0, 0.38, 0.72]) {
      ctx.beginPath();
      ctx.ellipse(x, y, r * (1 - k) * 0.9 + r * 0.05, r * 1.05, 0, 0, TAU);
      ctx.stroke();
    }
  } else if (style === 'melon') {
    disc(ctx, x, y, r, '#3f9a45');
    ctx.strokeStyle = '#1d5a29';
    ctx.lineWidth = r * 0.16;
    for (const k of [-0.62, -0.2, 0.22, 0.64]) {
      ctx.beginPath();
      ctx.moveTo(x + k * r, y - r);
      ctx.quadraticCurveTo(x + k * r * 1.5, y, x + k * r, y + r);
      ctx.stroke();
    }
  } else if (style === 'eye') {
    disc(ctx, x, y, r, '#f4efe9');
    ctx.strokeStyle = 'rgba(200,60,60,0.45)';
    ctx.lineWidth = lw * 0.7;
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6 + 0.3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05);
      ctx.lineTo(x + Math.cos(a + 0.15) * r * 0.7, y + Math.sin(a + 0.15) * r * 0.7);
      ctx.stroke();
    }
    ctx.fillStyle = '#2a8bd6';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.52, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#05080f';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.24, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x - r * 0.16, y - r * 0.16, r * 0.1, 0, TAU);
    ctx.fill();
  } else if (style === 'argentina') {
    // Celeste y blanca, con el sol al medio.
    disc(ctx, x, y, r, '#ffffff');
    ctx.fillStyle = '#74acdf';
    ctx.fillRect(x - r, y - r, r * 2, r * 0.68);
    ctx.fillRect(x - r, y + r * 0.32, r * 2, r * 0.68);
    ctx.fillStyle = '#f6b40e';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      const rad = i % 2 ? r * 0.2 : r * 0.3;
      if (i) ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#85340a';
    ctx.lineWidth = lw * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.13, 0, TAU);
    ctx.stroke();
  } else if (style === 'fire') {
    // Bola de fuego: núcleo amarillo y lenguas naranjas.
    const g = ctx.createRadialGradient(x, y + r * 0.2, 0, x, y, r);
    g.addColorStop(0, '#fff6b0');
    g.addColorStop(0.35, '#ffc02e');
    g.addColorStop(0.7, '#f2581b');
    g.addColorStop(1, '#8e1606');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = 'rgba(255,230,120,0.45)';
    for (const [dx, k] of [[-0.45, 0.45], [0, 0.8], [0.42, 0.5]]) {
      ctx.beginPath();
      ctx.moveTo(x + (dx - 0.3) * r, y + r);
      ctx.quadraticCurveTo(x + (dx - 0.2) * r, y - r * (k - 0.25), x + dx * r, y - r * k);
      ctx.quadraticCurveTo(x + (dx + 0.2) * r, y - r * (k - 0.3), x + (dx + 0.3) * r, y + r);
      ctx.fill();
    }
  } else if (style === 'ice') {
    // Hielo: celeste claro con grietas blancas y un brillo.
    const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, '#e9fbff');
    g.addColorStop(0.5, '#9fdcf2');
    g.addColorStop(1, '#4fa6cf');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = lw * 0.6;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.1, y - r);
    ctx.lineTo(x - r * 0.05, y - r * 0.3);
    ctx.lineTo(x - r * 0.4, y + r * 0.1);
    ctx.lineTo(x - r * 0.3, y + r);
    ctx.moveTo(x - r * 0.05, y - r * 0.3);
    ctx.lineTo(x + r * 0.45, y + r * 0.05);
    ctx.lineTo(x + r, y - r * 0.1);
    ctx.moveTo(x + r * 0.45, y + r * 0.05);
    ctx.lineTo(x + r * 0.35, y + r * 0.6);
    ctx.stroke();
  } else if (style === 'yinyang') {
    disc(ctx, x, y, r, '#f4f4f2');
    ctx.fillStyle = '#121212';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.02, -Math.PI / 2, Math.PI / 2);
    ctx.arc(x, y + r / 2, r / 2, Math.PI / 2, -Math.PI / 2, true);
    ctx.arc(x, y - r / 2, r / 2, Math.PI / 2, -Math.PI / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y - r / 2, r * 0.14, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f4f4f2';
    ctx.beginPath();
    ctx.arc(x, y + r / 2, r * 0.14, 0, TAU);
    ctx.fill();
  } else if (style === 'smile') {
    disc(ctx, x, y, r, '#ffd23a');
    ctx.fillStyle = '#3b2a00';
    for (const dx of [-0.32, 0.32]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * r, y - r * 0.22, r * 0.1, r * 0.17, 0, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = '#3b2a00';
    ctx.lineWidth = Math.max(0.6, r * 0.11);
    ctx.beginPath();
    ctx.arc(x, y + r * 0.02, r * 0.5, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  } else if (style === 'sun') {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#fff3a6');
    g.addColorStop(0.55, '#ffc928');
    g.addColorStop(1, '#ff8a00');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      ctx.moveTo(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5);
      ctx.lineTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85);
    }
    ctx.stroke();
  } else if (style === 'donut') {
    disc(ctx, x, y, r, '#d9a45f');
    ctx.fillStyle = '#ff7eb6';
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i * TAU) / 24;
      const rad = r * (0.86 + (i % 2 ? 0.06 : -0.02));
      if (i) ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.fill();
    ctx.fillStyle = '#b07a3c';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.28, 0, TAU);
    ctx.fill();
    ctx.lineWidth = Math.max(0.5, r * 0.07);
    ctx.lineCap = 'round';
    const colors = ['#ffffff', '#5fd0ff', '#ffe066', '#7cf29c', '#b57bff'];
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      const rad = r * (0.45 + (i % 3) * 0.12);
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      ctx.strokeStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.moveTo(px - Math.cos(a + 1) * r * 0.06, py - Math.sin(a + 1) * r * 0.06);
      ctx.lineTo(px + Math.cos(a + 1) * r * 0.06, py + Math.sin(a + 1) * r * 0.06);
      ctx.stroke();
    }
  } else if (style === 'checker') {
    disc(ctx, x, y, r, '#f2f2f2');
    ctx.fillStyle = '#151515';
    const n = 4;
    const cell = (r * 2) / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if ((i + j) % 2) ctx.fillRect(x - r + i * cell, y - r + j * cell, cell, cell);
      }
    }
  } else if (style === 'candy') {
    // Caramelo: espiral roja y blanca.
    disc(ctx, x, y, r, '#ffffff');
    ctx.fillStyle = '#e3263b';
    for (let k = 0; k < 4; k++) {
      const a0 = (k * TAU) / 4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const a = a0 + t * 2.2;
        ctx.lineTo(x + Math.cos(a) * r * 1.1 * t, y + Math.sin(a) * r * 1.1 * t);
      }
      for (let i = 12; i >= 0; i--) {
        const t = i / 12;
        const a = a0 + 0.7 + t * 2.2;
        ctx.lineTo(x + Math.cos(a) * r * 1.1 * t, y + Math.sin(a) * r * 1.1 * t);
      }
      ctx.fill();
    }
  } else if (style === 'heart') {
    disc(ctx, x, y, r, '#ffe3ec');
    ctx.fillStyle = '#e8204f';
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.62);
    ctx.bezierCurveTo(x - r * 0.95, y + r * 0.05, x - r * 0.55, y - r * 0.75, x, y - r * 0.25);
    ctx.bezierCurveTo(x + r * 0.55, y - r * 0.75, x + r * 0.95, y + r * 0.05, x, y + r * 0.62);
    ctx.fill();
  } else if (style === 'saturn') {
    // Planeta con anillo.
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#f3d9a4');
    g.addColorStop(0.5, '#d49b5a');
    g.addColorStop(1, '#8a5a2e');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(255,240,210,0.9)';
    ctx.lineWidth = Math.max(0.6, r * 0.12);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.05, r * 0.28, -0.35, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(90,50,20,0.5)';
    ctx.lineWidth = Math.max(0.4, r * 0.04);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.9, r * 0.2, -0.35, 0, TAU);
    ctx.stroke();
  } else if (style === 'peso') {
    // Respaldo mientras carga la foto: centro dorado y anillo plateado.
    disc(ctx, x, y, r, '#b9bcc2');
    ctx.fillStyle = '#c9a64a';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.68, 0, TAU);
    ctx.fill();
  } else if (style === 'lava') {
    disc(ctx, x, y, r, '#1b0d0a');
    // Sin shadowBlur (es caro por cuadro): el resplandor es un trazo ancho y tenue debajo.
    const lavaPath = () => {
      ctx.beginPath();
      ctx.moveTo(x - r, y - r * 0.2);
      ctx.lineTo(x - r * 0.4, y - r * 0.05);
      ctx.lineTo(x - r * 0.1, y - r * 0.55);
      ctx.lineTo(x + r * 0.25, y - r * 0.15);
      ctx.lineTo(x + r, y - r * 0.35);
      ctx.moveTo(x - r * 0.4, y - r * 0.05);
      ctx.lineTo(x - r * 0.2, y + r * 0.5);
      ctx.lineTo(x + r * 0.4, y + r * 0.45);
      ctx.lineTo(x + r * 0.7, y + r);
      ctx.moveTo(x + r * 0.25, y - r * 0.15);
      ctx.lineTo(x + r * 0.4, y + r * 0.45);
    };
    lavaPath();
    ctx.strokeStyle = 'rgba(255,120,30,0.35)';
    ctx.lineWidth = Math.max(1, r * 0.28);
    ctx.stroke();
    ctx.strokeStyle = '#ffb02e';
    ctx.lineWidth = Math.max(0.5, r * 0.08);
    ctx.stroke();
  }
}

/* ── Aro propio ─────────────────────────────────────────────────────── */

const DASH = [0, 0];
const NO_DASH = [];

/**
 * Tu aro, con la forma elegida. `px` es el grosor de un píxel de pantalla en
 * unidades de cancha. Devuelve `false` si el estilo es el de siempre y lo tiene
 * que dibujar quien llama.
 */
function drawRing(ctx, style, color, x, y, r, px) {
  if (style === 'double') {
    ctx.beginPath();
    ctx.lineWidth = 4 * px;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.arc(x, y, r + 4 * px, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.lineWidth = 2.2 * px;
    ctx.strokeStyle = color;
    ctx.arc(x, y, r + 4 * px, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.lineWidth = 1.6 * px;
    ctx.arc(x, y, r + 8.5 * px, 0, TAU);
    ctx.stroke();
    return true;
  }
  if (style === 'dashed') {
    ctx.beginPath();
    ctx.lineWidth = 4.5 * px;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.arc(x, y, r + 4.5 * px, 0, TAU);
    ctx.stroke();
    DASH[0] = 6 * px;
    DASH[1] = 4 * px;
    ctx.setLineDash(DASH);
    ctx.beginPath();
    ctx.lineWidth = 2.6 * px;
    ctx.strokeStyle = color;
    ctx.arc(x, y, r + 4.5 * px, 0, TAU);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    return true;
  }
  if (style === 'crown') {
    // Una corona chiquita sobre la ficha: cinco puntas.
    const w = r * 1.3;
    const h = r * 0.9;
    const top = y - r - 3 * px - h;
    const left = x - w / 2;
    ctx.beginPath();
    ctx.moveTo(left, top + h);
    ctx.lineTo(left, top + h * 0.25);
    ctx.lineTo(left + w * 0.25, top + h * 0.6);
    ctx.lineTo(x, top);
    ctx.lineTo(left + w * 0.75, top + h * 0.6);
    ctx.lineTo(left + w, top + h * 0.25);
    ctx.lineTo(left + w, top + h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.stroke();
    return true;
  }
  if (style === 'glow') {
    // Halo: tres vueltas cada vez más finas y más claras.
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    const widths = [9, 5.5, 2.2];
    const alphas = [0.16, 0.3, 0.95];
    const prev = ctx.globalAlpha;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = prev * alphas[i];
      ctx.lineWidth = widths[i] * px;
      ctx.beginPath();
      ctx.arc(x, y, r + 4 * px, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = prev;
    return true;
  }
  if (style === 'dots') {
    // Un anillo de puntitos redondos.
    DASH[0] = 0.1;
    DASH[1] = 5.5 * px;
    ctx.setLineDash(DASH);
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.4 * px;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r + 5 * px, 0, TAU);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.lineCap = 'butt';
    return true;
  }
  if (style === 'arrow') {
    // Una flechita que apunta a tu ficha desde arriba.
    const w = r * 0.9;
    const h = r * 0.8;
    const tip = y - r - 3 * px;
    ctx.beginPath();
    ctx.moveTo(x, tip);
    ctx.lineTo(x - w / 2, tip - h);
    ctx.lineTo(x + w / 2, tip - h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.stroke();
    return true;
  }
  return false;
}

/* ── Cola de tu ficha ───────────────────────────────────────────────── */

const TRAIL_N = 32;
const TRAIL_LIFE_MS = 420;
const trail = {
  x: new Float32Array(TRAIL_N),
  y: new Float32Array(TRAIL_N),
  at: new Float64Array(TRAIL_N),
  head: 0,
  count: 0
};

function resetTrail() {
  trail.head = 0;
  trail.count = 0;
}

/** Una muestra por cada tanto de recorrido: la cola sigue el camino, no el reloj. */
function noteTrail(x, y, now) {
  if (trail.count) {
    const last = (trail.head - 1 + TRAIL_N) % TRAIL_N;
    const dx = x - trail.x[last];
    const dy = y - trail.y[last];
    if (dx * dx + dy * dy < 4) {
      trail.at[last] = now; // quieto: la última muestra se mantiene fresca
      return;
    }
  }
  trail.x[trail.head] = x;
  trail.y[trail.head] = y;
  trail.at[trail.head] = now;
  trail.head = (trail.head + 1) % TRAIL_N;
  if (trail.count < TRAIL_N) trail.count++;
}

/** Tres tramos con la opacidad bajando, hacia atrás desde lo más nuevo. */
function drawTrail(ctx, color, r, now) {
  if (trail.count < 2) return;
  let n = 0;
  while (n < trail.count) {
    const idx = (trail.head - 1 - n + TRAIL_N * 2) % TRAIL_N;
    if (now - trail.at[idx] > TRAIL_LIFE_MS) break;
    n++;
  }
  if (n < 2) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  const PARTS = 3;
  for (let part = 0; part < PARTS; part++) {
    const from = Math.floor((n * part) / PARTS);
    const to = Math.min(Math.floor((n * (part + 1)) / PARTS), n - 1);
    if (to - from < 1) continue;
    const t = part / PARTS;
    ctx.globalAlpha = 0.5 * (1 - t);
    ctx.lineWidth = r * (1.5 - 1.1 * t);
    ctx.beginPath();
    for (let i = from; i <= to; i++) {
      const idx = (trail.head - 1 - i + TRAIL_N * 2) % TRAIL_N;
      if (i === from) ctx.moveTo(trail.x[idx], trail.y[idx]);
      else ctx.lineTo(trail.x[idx], trail.y[idx]);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/* ── Colores ────────────────────────────────────────────────────────── */

/**
 * ¿Es una línea «clara» de las que se pueden recolorear? Los trazos de la cancha
 * que traen su propio color (los arcos rojo y azul, por ejemplo) se dejan como
 * están: sólo se cambia el blanquecino que viene por defecto.
 */
function isLightLine(color) {
  if (typeof color !== 'string') return false;
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max > 170 && max - min < 70;
}

/** Sólo acepta `#rrggbb`: viene de la config y se vuelve a escribir en el canvas. */
function safeColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '';
}



/* ── El anillo de tu ficha (el gris que dibuja HaxBall) ─────────────────
 * HaxBall pinta un aro blanco al 30 % de radio 25 alrededor de TU disco.
 * Acá se redibuja con color, opacidad, distancia y difuminado propios. Con
 * difuminado el aro es una banda con degradé hacia los dos lados, así que
 * nunca queda una línea dura que tape el fondo. */
function drawOwnRing(ctx, x, y, r, color, alpha, soft) {
  const hex = safeColor(color) || '#ffffff';
  const R = parseInt(hex.slice(1, 3), 16);
  const G = parseInt(hex.slice(3, 5), 16);
  const B = parseInt(hex.slice(5, 7), 16);
  const a = Math.min(1, Math.max(0.02, Number(alpha) || 0.3));
  const s = Math.min(1, Math.max(0, Number(soft) || 0));
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (s < 0.02) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = `rgba(${R},${G},${B},${a})`;
    } else {
      const half = 1.5 + s * 12;
      const g = ctx.createRadialGradient(x, y, Math.max(0, r - half), x, y, r + half);
      g.addColorStop(0, `rgba(${R},${G},${B},0)`);
      g.addColorStop(0.5, `rgba(${R},${G},${B},${a})`);
      g.addColorStop(1, `rgba(${R},${G},${B},0)`);
      ctx.lineWidth = half * 2;
      ctx.strokeStyle = g;
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

/* ── Clima de la cancha ─────────────────────────────────────────────────
 * Partículas en coordenadas de cancha, dibujadas por debajo de las fichas.
 * Reglas de costo: buffers fijos (cero asignaciones por cuadro), un trazo por
 * capa, sin sombras ni filtros, y el tiempo sale del reloj (no del cuadro), así
 * que a 60 o a 240 FPS cae igual de rápido. Es sólo ambientación.
 * ------------------------------------------------------------------ */

const WX_MAX = 320;
const newWeather = () => ({
  x: new Float32Array(WX_MAX),
  y: new Float32Array(WX_MAX),
  z: new Float32Array(WX_MAX),
  a: new Float32Array(WX_MAX),
  p: new Float32Array(WX_MAX),
  kind: '',
  last: 0,
  flashAt: 0,
  nextFlash: 0,
  sprite: null,
  fog: null
});
let wx = newWeather();
/** Cambia el juego de gotas o copos por otro: la vista previa usa uno por recuadro. Devuelve el que había. */
function swapWeather(w) { const old = wx; wx = w || old; return old; }

/** Textura de niebla que cierra en los bordes (se desliza sin costuras). */
function wxFogTexture() {
  if (wx.fog) return wx.fog;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  // Manchas con posiciones fijas (no al azar): la niebla se ve igual en cada arranque.
  const blobs = [[40, 90, 150], [150, 170, 120], [250, 60, 170], [340, 150, 140], [430, 80, 130], [90, 210, 110], [300, 220, 120], [470, 190, 100], [200, 120, 100]];
  const sprite = wxSprite();
  for (const [bx, by, br] of blobs) {
    for (const dx of [-512, 0, 512]) g.drawImage(sprite, bx + dx - br, by - br, br * 2, br * 2);
  }
  wx.fog = c;
  return c;
}

/** Mancha blanca y suave que se reutiliza para la niebla. */
function wxSprite() {
  if (wx.sprite) return wx.sprite;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  wx.sprite = c;
  return c;
}

/**
 * El velo de color de cada clima (el piso mojado, la niebla tenue…). Es plano y
 * va DEBAJO de los jugadores, así que el juego lo mete adentro del cache de la
 * cancha y lo paga una vez, no en cada cuadro (ver `skipVeil`).
 */
function weatherVeil(kind, amount) {
  const k = Math.min(1, Math.max(0.2, amount || 0.6));
  switch (kind) {
    case 'rain': return 'rgba(18,34,62,0.09)';
    case 'storm': return 'rgba(14,26,52,0.16)';
    case 'snow': return 'rgba(235,245,255,0.05)';
    case 'dust': return `rgba(196,146,78,${(0.04 + 0.07 * k).toFixed(3)})`;
    case 'leaves': return 'rgba(120,70,20,0.05)';
    case 'embers': return 'rgba(255,110,30,0.045)';
    case 'fireflies': return 'rgba(6,12,34,0.13)';
    case 'blizzard': return 'rgba(225,238,255,0.09)';
    case 'fog': return `rgba(214,224,234,${(0.03 + 0.06 * k).toFixed(3)})`;
    default: return null;
  }
}

/* Lo visible del cuadro, para envolver las partículas. Funciones fijas y no
   creadas en cada cuadro: el clima se dibuja cientos de veces por segundo. */
const wxBox = { vx: 0, vw: 1, vy: 0, vh: 1 };
function wrapX(x) { const b = wxBox; return b.vx + (((x - b.vx) % b.vw) + b.vw) % b.vw; }
function wrapY(y) { const b = wxBox; return b.vy + (((y - b.vy) % b.vh) + b.vh) % b.vh; }
function paintWeather(ctx, kind, amount, now, skipVeil) {
  const cv = ctx.canvas;
  if (!cv) return;
  const m = ctx.getTransform();
  const scale = Math.hypot(m.a, m.b);
  const det = m.a * m.d - m.b * m.c;
  if (!scale || !det) return;
  const W = cv.width;
  const H = cv.height;

  // El rectángulo de mundo que se ve (cajón que contiene a las cuatro esquinas).
  let vx = Infinity;
  let vy = Infinity;
  let mx = -Infinity;
  let my = -Infinity;
  for (let i = 0; i < 4; i++) {
    const sx = i & 1 ? W : 0;
    const sy = i & 2 ? H : 0;
    const wxp = (m.d * (sx - m.e) - m.c * (sy - m.f)) / det;
    const wyp = (m.a * (sy - m.f) - m.b * (sx - m.e)) / det;
    if (wxp < vx) vx = wxp;
    if (wxp > mx) mx = wxp;
    if (wyp < vy) vy = wyp;
    if (wyp > my) my = wyp;
  }
  const vw = mx - vx;
  const vh = my - vy;
  if (!(vw > 0) || !(vh > 0)) return;

  // Mundo por píxel de pantalla CSS: todo lo que se mide en píxeles pasa por acá.
  const px = (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) / scale;

  let dt = wx.last ? (now - wx.last) / 1000 : 0.016;
  wx.last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;

  if (wx.kind !== kind) {
    wx.kind = kind;
    for (let i = 0; i < WX_MAX; i++) {
      wx.x[i] = vx + Math.random() * vw;
      wx.y[i] = vy + Math.random() * vh;
      wx.z[i] = Math.random();
      wx.a[i] = Math.random();
    }
    wx.nextFlash = now + 4000 + Math.random() * 6000;
  }

  const k = Math.min(1, Math.max(0.2, amount || 0.6));
  const t = now / 1000;
  wxBox.vx = vx; wxBox.vw = vw; wxBox.vy = vy; wxBox.vh = vh;

  ctx.save();
  try {
    if (kind === 'rain' || kind === 'storm') {
      const storm = kind === 'storm';
      // El suelo se pone un poco más oscuro y azulado, como mojado.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = storm ? 'rgba(14,26,52,0.16)' : 'rgba(18,34,62,0.09)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);

      const total = Math.round(WX_MAX * (0.35 + 0.65 * k));
      const drops = Math.round(total * 0.62);
      const wind = storm ? 0.5 : 0.2;
      const nrm = Math.hypot(wind, 1);
      const dx = wind / nrm;
      const dy = 1 / nrm;
      ctx.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        // Las lejanas (z chico) finas y tenues; las cercanas más gruesas.
        ctx.beginPath();
        for (let i = 0; i < drops; i++) {
          const z = wx.z[i];
          if ((z > 0.5) !== (pass === 1)) continue;
          const speed = (storm ? 1250 : 900) + z * 550;
          const len = (storm ? 20 : 13) + z * 14;
          wx.x[i] = wrapX(wx.x[i] + dx * speed * px * dt);
          wx.y[i] = wrapY(wx.y[i] + dy * speed * px * dt);
          ctx.moveTo(wx.x[i], wx.y[i]);
          ctx.lineTo(wx.x[i] - dx * len * px, wx.y[i] - dy * len * px);
        }
        ctx.lineWidth = (pass ? 1.4 : 0.9) * px;
        ctx.strokeStyle = pass ? 'rgba(200,222,255,0.42)' : 'rgba(190,212,245,0.24)';
        ctx.stroke();
      }
      // Salpicaduras: anillos que se abren y se apagan en el piso.
      const rip0 = drops;
      for (let band = 0; band < 3; band++) {
        ctx.beginPath();
        for (let i = rip0; i < total; i++) {
          wx.a[i] += dt * (1.5 + wx.z[i] * 0.9);
          if (wx.a[i] >= 1) {
            wx.a[i] = 0;
            wx.x[i] = vx + Math.random() * vw;
            wx.y[i] = vy + Math.random() * vh;
          }
          if (Math.min(2, (wx.a[i] * 3) | 0) !== band) continue;
          const r = (1.5 + wx.a[i] * 11) * px;
          ctx.moveTo(wx.x[i] + r, wx.y[i]);
          ctx.arc(wx.x[i], wx.y[i], r, 0, TAU);
        }
        ctx.lineWidth = 1 * px;
        ctx.strokeStyle = `rgba(215,232,255,${[0.4, 0.24, 0.1][band]})`;
        ctx.stroke();
      }
      if (storm) {
        if (now > wx.nextFlash) {
          wx.flashAt = now;
          wx.nextFlash = now + 7000 + Math.random() * 9000;
        }
        const age = (now - wx.flashAt) / 360;
        if (wx.flashAt && age >= 0 && age < 1) {
          // Un destello corto con un segundo golpe tenue, nunca fuerte.
          const a = (age < 0.15 ? age / 0.15 : Math.max(0, 1 - age) / 0.85) * 0.1 * (1 + 0.5 * Math.sin(age * 22));
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = `rgba(225,235,255,${Math.max(0, a).toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
    } else if (kind === 'snow') {
      const total = Math.round(WX_MAX * (0.3 + 0.7 * k));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = 'rgba(235,245,255,0.05)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (let i = 0; i < total; i++) {
          const z = wx.z[i];
          if ((z > 0.55) !== (pass === 1)) continue;
          const fall = 38 + z * 70;
          wx.x[i] = wrapX(wx.x[i] + Math.sin(t * (0.5 + z * 0.9) + wx.a[i] * 6.283) * 22 * px * dt + 8 * px * dt);
          wx.y[i] = wrapY(wx.y[i] + fall * px * dt);
          const r = (pass ? 2.3 + z * 1.2 : 1.1 + z * 0.9) * px;
          ctx.moveTo(wx.x[i] + r, wx.y[i]);
          ctx.arc(wx.x[i], wx.y[i], r, 0, TAU);
        }
        ctx.fillStyle = pass ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.5)';
        ctx.fill();
      }
    } else if (kind === 'dust') {
      const total = Math.round(WX_MAX * (0.3 + 0.7 * k));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = `rgba(196,146,78,${(0.04 + 0.07 * k).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      ctx.beginPath();
      for (let i = 0; i < total; i++) {
        const z = wx.z[i];
        const speed = 140 + z * 260;
        wx.x[i] = wrapX(wx.x[i] + speed * px * dt);
        wx.y[i] = wrapY(wx.y[i] + Math.sin(t * 0.9 + wx.a[i] * 6.283) * 12 * px * dt + 14 * px * dt);
        const l = (4 + z * 9) * px;
        ctx.rect(wx.x[i], wx.y[i], l, 1.1 * px);
      }
      ctx.fillStyle = 'rgba(232,200,140,0.42)';
      ctx.fill();
    } else if (kind === 'leaves') {
      // Hojas de otoño: elipses giradas en cuatro colores, una pasada por color.
      const total = Math.round(WX_MAX * (0.14 + 0.2 * k));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = 'rgba(120,70,20,0.05)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      const cols = ['rgba(214,120,38,0.85)', 'rgba(190,60,36,0.85)', 'rgba(222,176,52,0.85)', 'rgba(120,132,40,0.85)'];
      for (let c = 0; c < 4; c++) {
        ctx.beginPath();
        for (let i = c; i < total; i += 4) {
          const z = wx.z[i];
          wx.x[i] = wrapX(wx.x[i] + (26 + z * 38 + Math.sin(t * 0.9 + wx.a[i] * 6.283) * 34) * px * dt);
          wx.y[i] = wrapY(wx.y[i] + (34 + z * 44) * px * dt);
          const rx = (3 + z * 3.2) * px;
          const rot = t * (0.7 + z) + wx.a[i] * 6.283;
          ctx.moveTo(wx.x[i] + rx * Math.cos(rot), wx.y[i] + rx * Math.sin(rot));
          ctx.ellipse(wx.x[i], wx.y[i], rx, rx * 0.5, rot, 0, TAU);
        }
        ctx.fillStyle = cols[c];
        ctx.fill();
      }
    } else if (kind === 'embers') {
      // Brasas que suben y titilan. Mezcla aditiva: brillan sobre el piso.
      const total = Math.round(WX_MAX * (0.2 + 0.3 * k));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = 'rgba(255,110,30,0.045)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      ctx.globalCompositeOperation = 'lighter';
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (let i = 0; i < total; i++) {
          const z = wx.z[i];
          if ((z > 0.5) !== (pass === 1)) continue;
          wx.x[i] = wrapX(wx.x[i] + Math.sin(t * 1.3 + wx.a[i] * 6.283) * 18 * px * dt);
          wx.y[i] = wrapY(wx.y[i] - (42 + z * 90) * px * dt);
          const r = (pass ? 1.8 + z : 0.9 + z) * px;
          ctx.moveTo(wx.x[i] + r, wx.y[i]);
          ctx.arc(wx.x[i], wx.y[i], r, 0, TAU);
        }
        ctx.fillStyle = pass ? 'rgba(255,170,70,0.5)' : 'rgba(255,120,40,0.4)';
        ctx.fill();
      }
    } else if (kind === 'fireflies') {
      // Luciérnagas: manchas suaves que pulsan, sobre un toque de noche.
      const total = Math.round(14 + 34 * k);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = 'rgba(6,12,34,0.13)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      // Halo tenue y centro por luciérnaga, AGRUPADOS por intensidad: cuatro niveles por capa,
      // un trazo por nivel (8 `fill` por cuadro en vez de ~100 con el estado cambiando cada vez).
      const B = 4;
      for (let i = 0; i < total; i++) {
        const z = wx.z[i];
        wx.x[i] = wrapX(wx.x[i] + Math.cos(t * (0.3 + z * 0.4) + wx.a[i] * 6.283) * 16 * px * dt);
        wx.y[i] = wrapY(wx.y[i] + Math.sin(t * (0.4 + z * 0.3) + wx.a[i] * 9) * 14 * px * dt);
        wx.p[i] = 0.5 + 0.5 * Math.sin(t * (1.2 + z * 1.4) + wx.a[i] * 20);
      }
      for (const core of [false, true]) {
        ctx.fillStyle = core ? 'rgb(255,252,190)' : 'rgb(200,255,110)';
        for (let bk = 0; bk < B; bk++) {
          const lo = bk / B;
          const hi = (bk + 1) / B;
          ctx.beginPath();
          let any = false;
          for (let i = 0; i < total; i++) {
            const pl = wx.p[i];
            if (pl < lo || (pl >= hi && bk < B - 1)) continue;
            const r = (2 + wx.z[i] * 1.6) * px * (core ? 1 : 3.2);
            ctx.moveTo(wx.x[i] + r, wx.y[i]);
            ctx.arc(wx.x[i], wx.y[i], r, 0, TAU);
            any = true;
          }
          if (!any) continue;
          const mid = (bk + 0.5) / B;
          ctx.globalAlpha = core ? 0.35 + 0.65 * mid : 0.1 + 0.25 * mid;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else if (kind === 'blizzard') {
      // Ventisca: nieve rápida y de costado.
      const total = Math.round(WX_MAX * (0.4 + 0.6 * k));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = 'rgba(225,238,255,0.09)';
      ctx.fillRect(0, 0, W, H); }
      ctx.setTransform(m);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < total; i++) {
        const z = wx.z[i];
        const sx = 520 + z * 380;
        const sy = 120 + z * 90;
        wx.x[i] = wrapX(wx.x[i] + sx * px * dt);
        wx.y[i] = wrapY(wx.y[i] + sy * px * dt);
        const len = (8 + z * 14) * px;
        const nr = Math.hypot(sx, sy);
        ctx.moveTo(wx.x[i], wx.y[i]);
        ctx.lineTo(wx.x[i] - (sx / nr) * len, wx.y[i] - (sy / nr) * len);
      }
      ctx.lineWidth = 1.5 * px;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.stroke();
    } else if (kind === 'fog') {
      // La niebla es una textura que se arma UNA vez (manchas que cierran en los
      // bordes) y se desliza: dos capas a distinta velocidad, cuatro `drawImage`.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!skipVeil) {ctx.fillStyle = `rgba(214,224,234,${(0.03 + 0.06 * k).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H); }
      // Una sola capa: dos `drawImage` que juntos cubren la pantalla una vez.
      const tex = wxFogTexture();
      const u = (((t * 0.009) % 1) + 1) % 1;
      const x0 = -u * W;
      ctx.globalAlpha = 0.22 + 0.4 * k;
      ctx.drawImage(tex, x0, 0, W, H);
      ctx.drawImage(tex, x0 + W, 0, W, H);
    }
  } finally {
    ctx.restore();
  }
}

/* ── Marcas de partido ──────────────────────────────────────────────────
 * El resultado, grande y muy tenue, pintado en el piso de cada mitad. Se ve
 * mientras la pelota espera en el medio y se va con una animación apenas sale
 * del saque. Sólo repite el marcador que ya está en pantalla.
 * ------------------------------------------------------------------ */

const mm = {
  p: 0, dir: 0, rest: 0, last: 0, red: -1, blue: -1,
  shR: -1, shB: -1, prevR: -1, prevB: -1, bumpR: 0, bumpB: 0, pendR: false, pendB: false
};

function resetMatchMark() {
  mm.p = 0; mm.dir = 0; mm.rest = 0; mm.last = 0; mm.red = -1; mm.blue = -1; mm.lv = undefined;
  mm.shR = mm.shB = mm.prevR = mm.prevB = -1;
  mm.bumpR = mm.bumpB = 0;
  mm.pendR = mm.pendB = false;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (v) => 1 - Math.pow(1 - v, 3);
const easeInCubic = (v) => v * v * v;
const easeOutBack = (v) => {
  const c1 = 1.9;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(v - 1, 3) + c1 * Math.pow(v - 1, 2);
};

const MM_FONTS = {
  default: '"Bahnschrift","Segoe UI","Arial Narrow",system-ui,sans-serif',
  impact: '"Impact","Haettenschweiler","Arial Narrow Bold",sans-serif',
  mono: '"Consolas","Cascadia Mono","Courier New",monospace',
  serif: '"Georgia","Times New Roman",serif',
  round: '"Arial Rounded MT Bold","Trebuchet MS","Segoe UI",sans-serif',
  outfit: '"Segoe UI Black","Segoe UI","Arial Black",sans-serif'
};

/*
 * Los números grandes, sin adornos: uno en cada mitad, del alto de la cancha que toque. Van siempre, así que
 * no se escriben en cada cuadro: cada número se dibuja una vez en su propio lienzo y después sólo se apoya.
 */
const bigNums = new Map();
let bigFont = '';
function bigNum(doc, txt, fill, font, px) {
  if (!bigFont && doc.fonts && doc.fonts.load) { bigFont = 'wait'; const done = () => { bigFont = 'ok'; bigNums.clear(); }; doc.fonts.load('800 40px Unbounded', '0123456789').then(done, done); }
  const key = `${txt}|${fill}|${font}|${px}`;
  let s = bigNums.get(key);
  if (s) return s;
  if (bigNums.size > 12) bigNums.clear();
  const cv = doc.createElement('canvas'), f = `800 ${px}px ${font}`;
  let c = cv.getContext('2d');
  c.font = f;
  const m = c.measureText(txt), up = m.actualBoundingBoxAscent || px * 0.72, low = Math.max(0, m.actualBoundingBoxDescent || 0), w = Math.max(1, Math.ceil(m.width));
  cv.width = w + 4; cv.height = Math.ceil(up + low) + 4;
  c = cv.getContext('2d');
  c.font = f; c.fillStyle = fill; c.textBaseline = 'alphabetic'; c.fillText(txt, 2, 2 + up);
  s = { cv, w: cv.width / px, h: cv.height / px };
  bigNums.set(key, s);
  return s;
}
function paintBigScore(ctx, o, now) {
  const doc = ctx.canvas && ctx.canvas.ownerDocument;
  if (!doc) return;
  const font = o.font && o.font !== 'default' ? MM_FONTS[o.font] || MM_FONTS.default : `Unbounded,${MM_FONTS.default}`;
  // El alto del número es media cancha y un poco más; en las angostas manda el ancho de la mitad.
  // Con la cancha parada (vista vertical) el número se endereza: ahí el ancho libre es el de la banda.
  const turn = o.turn || 0, long = turn ? o.halfW * 0.5 : o.halfH * 1.12, wide = turn ? o.halfH * 1.2 : o.halfW * 0.56;
  const tall = Math.min(long, wide) * (o.size > 0 ? o.size : 1), room = wide;
  const px = Math.min(768, Math.max(128, Math.ceil(tall * (o.zoom || 1) / 0.72 / 128) * 128));
  const side = (red) => {
    const fill = (red ? o.colorR : o.colorB) || (o.tint === 'team' ? (red ? '#ff6b5e' : '#5fa6ff') : o.line || '#ffffff');
    return { fill, now: bigNum(doc, String(red ? mm.shR : mm.shB), fill, font, px) };
  };
  const R = side(true), B = side(false), one = tall / 0.74;
  // Los dos del mismo tamaño: si uno llega a dos cifras y no entra, se achican juntos.
  const em = Math.min(one, room / Math.max(R.now.w, B.now.w));
  const come = o.mode === 'always' || o.still ? 1 : easeOutCubic(mm.p), mir = o.mirrored ? -1 : 1, pos = (o.pos > 0 ? o.pos : 0.5) + 0.03;
  ctx.save();
  try {
    for (const red of [true, false]) {
      const s = red ? R : B, bump = red ? mm.bumpR : mm.bumpB, since = bump ? (now - bump) / 1000 : 9, prev = red ? mm.prevR : mm.prevB;
      const base = Math.min(1, o.opacity * come * (1 + 1.5 * (since < 3 ? Math.exp(-since * 1.7) : 0)));
      const put = (n, k, a) => { if (a <= 0.003) return; ctx.globalAlpha = a; const w = n.w * em * k, h = n.h * em * k; ctx.drawImage(n.cv, -w / 2, -h / 2, w, h); };
      ctx.save();
      ctx.translate((red ? -1 : 1) * o.halfW * pos, 0);
      ctx.scale(mir, 1);
      if (turn) ctx.rotate(-turn * mir);
      const q = clamp01(since / 0.45);
      if (q < 1 && prev >= 0 && prev !== (red ? mm.shR : mm.shB)) { put(bigNum(doc, String(prev), s.fill, font, px), 1 - 0.12 * q, base * (1 - q)); put(s.now, 1.22 - 0.22 * easeOutCubic(q), base * q); } else put(s.now, 1, base);
      ctx.restore();
    }
  } finally { ctx.restore(); }
}

function paintMatchMark(ctx, o) {
  const now = o.now;
  // Vista previa del panel: el cartel quieto y entero, sin la entrada animada.
  if (o.still) {
    resetMatchMark();
    mm.red = mm.shR = o.red;
    mm.blue = mm.shB = o.blue;
    mm.p = 1; mm.dir = 1; mm.lv = 1; mm.last = now;
  } else {
  let dt = mm.last ? (now - mm.last) / 1000 : 0.016;
  mm.last = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;
  const always = o.mode === 'always';

  if (mm.red >= 0 && o.red !== mm.red) mm.pendR = true;
  if (mm.blue >= 0 && o.blue !== mm.blue) mm.pendB = true;
  mm.red = o.red;
  mm.blue = o.blue;
  if (mm.shR < 0) mm.shR = o.red;
  if (mm.shB < 0) mm.shB = o.blue;

  const near = o.hasBall && Math.hypot(o.ballX, o.ballY) < 3;
  if (near) { if (!mm.rest) mm.rest = now; } else mm.rest = 0;
  if (always) mm.dir = 1;
  else if (near && now - mm.rest > 220) mm.dir = 1;
  else if (!near) mm.dir = -1;
  // En modo «siempre» el cartel sigue ahí durante el juego, más apagado.
  const liveTarget = always && !near ? 0.42 : 1;
  mm.lv = mm.lv === undefined ? liveTarget : mm.lv + (liveTarget - mm.lv) * Math.min(1, dt * 5);

  // Entra en 0.75 s y sale en 0.5 s.
  mm.p += (mm.dir > 0 ? dt / 0.75 : -dt / 0.5) * (mm.dir ? 1 : 0);
  if (mm.p > 1) mm.p = 1;
  if (mm.p <= 0) { mm.p = 0; return; }

  // El marcador nuevo arranca el contador cuando el cartel ya casi llegó.
  if (mm.dir > 0 && mm.p > 0.55) {
    if (mm.pendR) { mm.prevR = mm.shR; mm.shR = o.red; mm.bumpR = now; mm.pendR = false; }
    if (mm.pendB) { mm.prevB = mm.shB; mm.shB = o.blue; mm.bumpB = now; mm.pendB = false; }
  }
  if (mm.dir < 0) {
    if (mm.pendR) { mm.shR = o.red; mm.pendR = false; }
    if (mm.pendB) { mm.shB = o.blue; mm.pendB = false; }
  }
  }

  if (o.style === 'cancha') { paintBigScore(ctx, o, now); return; }

  const k = o.size > 0 ? o.size : 1;
  const size = Math.min(o.halfH * 0.62, o.halfW * 0.3) * k;
  if (!(size > 4)) return;
  const base = Math.min(1, Math.max(0, o.opacity)) * mm.lv;
  const style = o.style || 'ring';
  const anim = o.anim || 'rise';
  const pos = o.pos > 0 ? o.pos : 0.5;
  const burst = o.burst !== false;

  ctx.save();
  try {
    ctx.font = `800 ${size.toFixed(1)}px ${MM_FONTS[o.font] || MM_FONTS.default}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const mir = o.mirrored ? -1 : 1;
    for (let side = -1; side <= 1; side += 2) {
      const red = side < 0;
      const lag = 0.22;
      let q;
      if (mm.dir >= 0) q = clamp01((mm.p - (red ? 0 : lag)) / (1 - lag));
      else q = clamp01((mm.p - (red ? lag : 0)) / (1 - lag));
      if (q <= 0) continue;

      let sc;
      let ox = 0;
      let oy = 0;
      let a;
      if (mm.dir >= 0) {
        const e = easeOutBack(q);
        a = easeOutCubic(q);
        if (anim === 'zoom') { sc = 2.2 - 1.2 * easeOutCubic(q); a = easeOutCubic(clamp01(q * 1.4)); }
        else if (anim === 'slide') { sc = 0.9 + 0.1 * e; ox = side * (1 - easeOutCubic(q)) * o.halfW * 0.5; }
        else if (anim === 'drop') { sc = 1; oy = -(1 - e) * size * 1.6; a = clamp01(q * 2.5); }
        else { sc = 0.7 + 0.3 * e; oy = (1 - e) * size * 0.35; ox = side * (1 - easeOutCubic(q)) * o.halfW * 0.06; }
      } else {
        const e = easeInCubic(1 - q);
        sc = 1 + e * 0.28;
        ox = side * e * o.halfW * 0.16;
        oy = -e * size * 0.1;
        a = q;
      }
      const bump = red ? mm.bumpR : mm.bumpB;
      const since = bump ? (now - bump) / 1000 : 9;
      const roll = clamp01(since / 0.55);
      const value = red ? mm.shR : mm.shB;
      const prev = red ? mm.prevR : mm.prevB;
      const flash = since < 0.9 ? Math.exp(-since * 4.5) : 0;
      const pop = 1 + (burst ? 0.12 : 0.05) * flash;
      const custom = red ? o.colorR : o.colorB;
      const fill = custom || (o.tint === 'team' ? (red ? '#ff6b5e' : '#5fa6ff') : '#ffffff');

      ctx.save();
      ctx.translate(side * o.halfW * pos + ox, oy);
      ctx.scale(mir * sc * pop, sc * pop);

      const ringR = size * 0.74;
      const sweep = mm.dir >= 0 ? easeOutCubic(q) : q;
      const hasRing = style === 'ring' || style === 'neon' || style === 'badge';

      // Fondo de la insignia: disco tenue del color del equipo.
      if (style === 'badge') {
        ctx.globalAlpha = base * a * 0.22;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, TAU);
        ctx.fill();
      }
      if (hasRing && sweep > 0.01) {
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, size * 0.022);
        ctx.strokeStyle = fill;
        ctx.globalAlpha = base * a * 0.85;
        ctx.beginPath();
        const start = -Math.PI / 2 + (mm.dir < 0 ? (1 - sweep) * TAU * 0.5 : 0);
        ctx.arc(0, 0, ringR, start, -Math.PI / 2 + TAU * sweep);
        if (style === 'neon') {
          // Brillo con trazos anchos y tenues en vez de `shadowBlur`: el desenfoque
          // se recalculaba en cada cuadro sobre un círculo enorme.
          const lw = ctx.lineWidth;
          const ga = ctx.globalAlpha;
          ctx.lineWidth = lw * 7; ctx.globalAlpha = ga * 0.12; ctx.stroke();
          ctx.lineWidth = lw * 3.5; ctx.globalAlpha = ga * 0.25; ctx.stroke();
          ctx.lineWidth = lw; ctx.globalAlpha = ga;
        }
        ctx.stroke();
      }
      if (burst && since < 0.9) {
        const pr = clamp01(since / 0.9);
        ctx.lineWidth = Math.max(1.5, size * 0.03 * (1 - pr));
        ctx.strokeStyle = fill;
        ctx.globalAlpha = base * a * (1 - pr) * 1.1;
        ctx.beginPath();
        ctx.arc(0, 0, ringR * (1 + 0.55 * easeOutCubic(pr)), 0, TAU);
        ctx.stroke();
        // Rayitas que salen del número al convertir.
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, size * 0.025 * (1 - pr));
        ctx.globalAlpha = base * a * (1 - pr);
        ctx.beginPath();
        const r0 = ringR * (1.05 + 0.2 * pr);
        const r1 = ringR * (1.15 + 0.7 * easeOutCubic(pr));
        for (let n = 0; n < 14; n++) {
          const ang = (n / 14) * TAU + 0.2;
          ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
          ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
        }
        ctx.stroke();
      }

      // El número.
      ctx.save();
      ctx.beginPath();
      ctx.rect(-size * 1.4, -size * 0.8, size * 2.8, size * 1.6);
      ctx.clip();
      const drawNum = (txt, yoff, alpha) => {
        if (alpha <= 0.002) return;
        const y = size * 0.03 + yoff;
        if (style === '3d') {
          // Volumen: copias hacia abajo y a la derecha, más oscuras.
          ctx.fillStyle = '#000000';
          ctx.globalAlpha = alpha * 0.45;
          const depth = Math.max(2, Math.round(size * 0.05));
          for (let d = depth; d >= 1; d--) ctx.fillText(txt, d * 0.9, y + d * 0.9);
          ctx.fillStyle = fill;
          ctx.globalAlpha = alpha;
          ctx.fillText(txt, 0, y);
        } else if (style === 'outline') {
          ctx.globalAlpha = alpha * 0.18;
          ctx.fillStyle = fill;
          ctx.fillText(txt, 0, y);
          ctx.globalAlpha = Math.min(1, alpha * 1.6);
          ctx.lineWidth = Math.max(2, size * 0.045);
          ctx.strokeStyle = fill;
          ctx.strokeText(txt, 0, y);
        } else if (style === 'neon') {
          ctx.globalAlpha = alpha * 0.25;
          ctx.fillStyle = fill;
          ctx.fillText(txt, 0, y);
          ctx.globalAlpha = Math.min(1, alpha * 1.5);
          const lw = Math.max(2, size * 0.03);
          const ga = ctx.globalAlpha;
          ctx.strokeStyle = fill;
          // Mismo brillo que con `shadowBlur`, sin desenfocar texto gigante por cuadro.
          ctx.lineWidth = lw * 6; ctx.globalAlpha = ga * 0.1; ctx.strokeText(txt, 0, y);
          ctx.lineWidth = lw * 3; ctx.globalAlpha = ga * 0.22; ctx.strokeText(txt, 0, y);
          ctx.lineWidth = lw; ctx.globalAlpha = ga;
          ctx.strokeText(txt, 0, y);
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = fill;
          ctx.fillText(txt, 0, y);
        }
      };
      if (roll < 1 && prev >= 0 && prev !== value) {
        const er = easeOutCubic(roll);
        drawNum(String(prev), -er * size * 0.8, base * a * (1 - er));
        const en = easeOutBack(roll);
        drawNum(String(value), (1 - en) * size * 0.8, base * a * clamp01(roll * 2.2));
      } else {
        drawNum(String(value), 0, base * a);
      }
      ctx.restore();

      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}


/* ══ Canchas («superficies») ═══════════════════════════════════════════
 *
 * A diferencia de las texturas viejas (que teñían el pasto de HaxBall y le
 * ponían un grano), una superficie se pinta ENTERA y opaca: no depende del color
 * del estadio, ni del brillo/contraste del menú, ni de «gráficos planos». Las
 * líneas de la cancha se conservan aparte (ver `lineMaskFor` en game-preload).
 *
 * Rendimiento: cada superficie se genera UNA vez por tamaño de cancha, en
 * pedacitos de pocos milisegundos (no traba), y queda en un canvas en
 * coordenadas de mundo. Cada armado del cache de la cancha sólo la pega con un
 * `drawImage`. En la partida no cuesta nada.
 */
const SPERM = new Uint8Array(512);
{
  const R = rng(42);
  const p = [];
  for (let i = 0; i < 256; i++) p.push(i);
  for (let i = 255; i > 0; i--) { const j = (R() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) SPERM[i] = p[i & 255];
}
function svn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (a, b) => SPERM[(SPERM[a & 255] + b) & 255] / 255;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function sfbm(x, y, o = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < o; i++) { s += a * svn(x * f, y * f); n += a; f *= 2; a *= 0.5; }
  return s / n;
}
const scl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
function shsl(h, s, l) {
  h = ((h % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
function sblob(c, x, y, r, col, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.globalAlpha = 1;
}
function sspeck(R, hw, hh, n, fn) { for (let i = 0; i < n; i++) fn((R() * 2 - 1) * hw, (R() * 2 - 1) * hh); }
function sblades(c, R, hw, hh, n, a, b) {
  sspeck(R, hw, hh, n, (x, y) => { c.strokeStyle = R() > 0.5 ? a : b; c.lineWidth = 0.7; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (R() - 0.5) * 1.5, y - 1.5 - R() * 3); c.stroke(); });
}
function snoise(c, R, hw, hh, n, a, b) {
  sspeck(R, hw, hh, n, (x, y) => { c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${b})`; c.fillRect(x, y, 1, 1); });
}
function sclouds(x, y, o, sx, sy) {
  const d = sfbm(x * 0.011 + o, y * 0.018, 5);
  const d2 = sfbm((x + sx) * 0.011 + o, (y + sy) * 0.018, 5);
  return [Math.max(0, d - 0.47) * 3.2, Math.max(0, d - d2) * 14];
}

/*
 * Cada superficie: `out` (el color de afuera de la cancha), y uno o más de:
 *  · `base`: color de fondo liso del campo.
 *  · `px(x, y, R, hw, hh)`: color por punto (coordenadas de mundo, origen en el centro).
 *  · `relief: { hf(x, y, hw), col(x, y, h, nx, ny, R, hw, hh) }`: con relieve.
 *  · `post(c, R, hw, hh, A)`: lo que se dibuja encima (vectorial, en unidades de
 *    mundo). `A` = área relativa a la del boceto, para escalar las cantidades.
 */
const SURFACES = {
  /* ── Canchas nuevas ── */
  turf: { out: '#1d4a2a', lines: '#ffffff', base: '#2f8a45', post(c, R, hw, hh, A) {
    const w = (2 * hw) / 14; for (let i = 0; i < 14; i++) { c.fillStyle = i % 2 ? '#2b8040' : '#36964d'; c.fillRect(-hw + i * w, -hh, w + 0.5, 2 * hh); }
    sblades(c, R, hw, hh, 5200 * A, 'rgba(170,255,180,.16)', 'rgba(0,40,10,.2)');
    sspeck(R, hw, hh, 1500 * A, (x, y) => { c.fillStyle = 'rgba(15,20,15,.5)'; c.fillRect(x, y, 1.1, 1.1); });
    c.fillStyle = 'rgba(0,30,10,.35)'; for (let i = 1; i < 14; i++) c.fillRect(-hw + i * w - 0.4, -hh, 0.8, 2 * hh);
  } },
  clay: { out: '#7d3420', lines: '#fff4e8', base: '#b9572f', post(c, R, hw, hh, A) {
    for (let i = 0; i < 26 * A; i++) sblob(c, (R() * 2 - 1) * hw, (R() * 2 - 1) * hh, hh * (0.15 + R() * 0.4), R() > 0.5 ? 'rgba(212,112,66,1)' : 'rgba(140,58,30,1)', 0.32);
    c.lineWidth = 0.7; for (let y = -hh; y < hh; y += 2.6) { c.strokeStyle = `rgba(${R() > 0.5 ? '255,190,150' : '90,30,12'},${0.05 + R() * 0.09})`; c.beginPath(); for (let x = -hw; x <= hw; x += 14) c.lineTo(x, y + Math.sin(x / 60 + y) * 0.8); c.stroke(); }
    sspeck(R, hw, hh, 22 * A, (x, y) => { c.strokeStyle = 'rgba(110,40,20,.35)'; c.lineWidth = 2.2; c.beginPath(); c.arc(x, y, 7 + R() * 14, R() * 6, R() * 6 + 1.1); c.stroke(); });
    snoise(c, R, hw, hh, 3600 * A, 0.12, 0.16);
  } },
  mud: { out: '#33261a', lines: '#efe7d6', px(x, y) {
    const n = sfbm(x * 0.02 + 9, y * 0.026, 5), g = sfbm(x * 0.008 + 40, y * 0.011, 4), k = Math.min(1, Math.max(0, (g - 0.5) * 7));
    const m = [92 + n * 46, 66 + n * 36, 40 + n * 26], v = [74 + n * 46, 100 + n * 50, 44 + n * 22];
    return [scl(m[0] + (v[0] - m[0]) * k), scl(m[1] + (v[1] - m[1]) * k), scl(m[2] + (v[2] - m[2]) * k)];
  }, post(c, R, hw, hh, A) {
    for (let i = 0; i < 16 * A; i++) { c.save(); c.translate((R() * 2 - 1) * hw, (R() * 2 - 1) * hh); c.scale(1.9, 0.8); sblob(c, 0, 0, hh * (0.1 + R() * 0.16), 'rgba(38,24,13,1)', 0.6); c.restore(); }
    c.lineCap = 'round'; sspeck(R, hw, hh, 16 * A, (x, y) => { const a = R() * 0.7 - 0.35, L = 24 + R() * 46; c.strokeStyle = 'rgba(40,25,14,.4)'; c.lineWidth = 3.2; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + L / 2, y + a * L, x + L, y + a * 8); c.stroke(); c.strokeStyle = 'rgba(190,150,105,.28)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y - 2.2); c.quadraticCurveTo(x + L / 2, y + a * L - 2.2, x + L, y + a * 8 - 2.2); c.stroke(); });
    sspeck(R, hw, hh, 70 * A, (x, y) => { c.fillStyle = 'rgba(28,18,10,.35)'; c.beginPath(); c.ellipse(x, y, 1.5, 2.6, R() * 3, 0, 7); c.fill(); });
    snoise(c, R, hw, hh, 1600 * A, 0.08, 0.2);
  } },
  snow: { out: '#b9cbdc', lines: '#d8432f', px(x, y) {
    const d = sfbm(x * 0.02, y * 0.026, 5), e = sfbm((x + 3) * 0.02, (y + 3) * 0.026, 5), s = (d - e) * 260; return [scl(228 + s), scl(237 + s), scl(247 + s * 0.6)];
  }, post(c, R, hw, hh, A) {
    for (let q = 0; q < 5 * A; q++) { let x = (R() * 2 - 1) * hw, y = (R() * 2 - 1) * hh, a = R() * 6.3; for (let i = 0; i < 12; i++) { a += (R() - 0.5) * 0.4; x += Math.cos(a) * 9; y += Math.sin(a) * 9; c.save(); c.translate(x + Math.cos(a + 1.57) * (i % 2 ? 2.6 : -2.6), y + Math.sin(a + 1.57) * (i % 2 ? 2.6 : -2.6)); c.rotate(a); c.fillStyle = 'rgba(110,145,185,.42)'; c.beginPath(); c.ellipse(0, 0, 2.9, 1.5, 0, 0, 7); c.fill(); c.restore(); } }
    sspeck(R, hw, hh, 300 * A, (x, y) => { c.fillStyle = 'rgba(255,255,255,.95)'; c.fillRect(x, y, 1.2, 1.2); });
  } },
  iceRink: { out: '#7fa9c8', lines: '#c8334a', px(x, y) {
    const n = sfbm(x * 0.009, y * 0.012, 4), t = n * 36; return [scl(184 + t), scl(214 + t * 0.8), scl(234 + t * 0.4)];
  }, post(c, R, hw, hh, A) {
    c.lineCap = 'round';
    sspeck(R, hw, hh, 120 * A, (x, y) => { const r = 20 + R() * 90, a = R() * 6.3; c.strokeStyle = `rgba(255,255,255,${0.25 + R() * 0.4})`; c.lineWidth = 0.5 + R() * 0.5; c.beginPath(); c.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r, a + 3, a + 3 + 0.3 + R() * 0.7); c.stroke(); });
    c.strokeStyle = 'rgba(80,130,170,.35)'; c.lineWidth = 0.7;
    for (let i = 0; i < 7 * A; i++) { let x = (R() * 2 - 1) * hw, y = (R() * 2 - 1) * hh, a = R() * 6.3; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 8; k++) { a += (R() - 0.5) * 1.1; x += Math.cos(a) * 12; y += Math.sin(a) * 12; c.lineTo(x, y); } c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,.13)'; for (const x of [-0.7, -0.2, 0.45]) { c.beginPath(); c.moveTo(hw * x, -hh); c.lineTo(hw * x + 46, -hh); c.lineTo(hw * x + 46 - hh, hh); c.lineTo(hw * x - hh, hh); c.closePath(); c.fill(); }
  } },
  marble: { out: '#8f8a92', lines: '#4c3a78', px(x, y) {
    const n = sfbm(x * 0.011, y * 0.013, 5), v = Math.abs(Math.sin((x * 0.013 + y * 0.02 + n * 5.4))), w = Math.pow(1 - v, 9), f = sfbm(x * 0.05, y * 0.05, 3), b = 224 + f * 26 - w * 88; return [scl(b), scl(b - 3 - w * 6), scl(b - 2 + w * 14)];
  }, post(c, R, hw, hh) { const s = hh / 2; c.strokeStyle = 'rgba(90,80,100,.4)'; c.lineWidth = 0.9; for (let x = 0; x <= hw; x += s) for (const q of [x, -x]) { c.beginPath(); c.moveTo(q, -hh); c.lineTo(q, hh); c.stroke(); } for (let y = -hh; y <= hh; y += s) { c.beginPath(); c.moveTo(-hw, y); c.lineTo(hw, y); c.stroke(); } } },
  lavaField: { out: '#150a08', lines: '#ffe9c2', px(x, y) {
    const n = sfbm(x * 0.013, y * 0.016, 5), m = sfbm(x * 0.013 + 31, y * 0.016 + 7, 4), v = Math.abs(n - 0.5) * 2 + Math.max(0, m - 0.5) * 0.9, k = Math.max(0, 1 - v * 9), h = k * k, r = sfbm(x * 0.07, y * 0.07, 3) * 26;
    return [scl(30 + r + k * 150 + h * 90), scl(19 + r * 0.8 + k * 34 + h * 130), scl(20 + r * 0.8 + h * 30)];
  } },
  seabed: { out: '#06324e', lines: '#eafcff', px(x, y) {
    const u = x * 0.045 + sfbm(x * 0.02, y * 0.02, 3) * 5, w = y * 0.055 + sfbm(x * 0.02 + 9, y * 0.02, 3) * 5, k = Math.pow(1 - Math.abs(Math.sin(u) * 0.5 + Math.cos(w) * 0.5), 7), n = sfbm(x * 0.008, y * 0.01, 3) * 40;
    return [scl(10 + n * 0.3 + k * 90), scl(104 + n + k * 120), scl(148 + n + k * 92)];
  }, post(c, R, hw, hh, A) { sspeck(R, hw, hh, 26 * A, (x, y) => { c.strokeStyle = 'rgba(225,252,255,.5)'; c.lineWidth = 0.8; c.beginPath(); c.arc(x, y, 1.4 + R() * 3.4, 0, 7); c.stroke(); }); } },
  violet: { out: '#15131a', lines: '#efe6ff', base: '#2a2140', post(c, R, hw, hh, A) {
    const w = 46; c.fillStyle = '#33274f'; for (let i = -40; i < 80; i += 2) { const x = -hw - hh + i * w * 0.5; c.beginPath(); c.moveTo(x, -hh); c.lineTo(x + w * 0.5, -hh); c.lineTo(x + w * 0.5 + hh, hh); c.lineTo(x + hh, hh); c.closePath(); c.fill(); }
    sblob(c, -hw, 0, hh * 1.5, 'rgba(229,110,86,1)', 0.22); sblob(c, hw, 0, hh * 1.5, 'rgba(86,137,229,1)', 0.24); snoise(c, R, hw, hh, 1400 * A, 0.05, 0.12);
  } },
  retro: { out: '#0b0620', lines: '#7af7ff', base: '#140a34', post(c, R, hw, hh) {
    const s = hh / 5; c.lineWidth = 0.9;
    const g = c.createLinearGradient(-hw, 0, hw, 0); g.addColorStop(0, '#ff3fa4'); g.addColorStop(0.5, '#9b4dff'); g.addColorStop(1, '#25c8ff');
    for (const [lw, al] of [[4, 0.14], [0.9, 0.7]]) { c.lineWidth = lw; c.globalAlpha = al; c.strokeStyle = g; for (let x = 0; x <= hw; x += s) for (const q of [x, -x]) { c.beginPath(); c.moveTo(q, -hh); c.lineTo(q, hh); c.stroke(); } for (let y = -hh; y <= hh + 0.1; y += s) { c.beginPath(); c.moveTo(-hw, y); c.lineTo(hw, y); c.stroke(); } }
    c.globalAlpha = 1; sblob(c, 0, 0, hh * 1.3, 'rgba(255,80,190,1)', 0.16);
  } },
  chess: { out: '#2b2420', lines: '#c23b3b', base: '#e7d9bd', post(c, R, hw, hh, A) {
    const s = hh / 4; for (let i = -Math.ceil(hw / s); i < hw / s; i++) for (let j = -4; j < 4; j++) if ((i + j) & 1) { const t = R() * 10; c.fillStyle = `rgb(${112 + t | 0},${78 + t | 0},${54 + t | 0})`; c.fillRect(i * s, j * s, s, s); }
    c.lineWidth = 0.5; for (let y = -hh; y < hh; y += 1.7) { c.strokeStyle = `rgba(60,30,10,${R() * 0.1})`; c.beginPath(); c.moveTo(-hw, y); c.lineTo(hw, y + (R() - 0.5) * 2); c.stroke(); }
  } },
  autumn: { out: '#4a3a1e', lines: '#fff8ea', base: '#7c8a3c', post(c, R, hw, hh, A) {
    for (let i = 0; i < 26 * A; i++) sblob(c, (R() * 2 - 1) * hw, (R() * 2 - 1) * hh, hh * (0.2 + R() * 0.4), R() > 0.5 ? 'rgba(150,140,60,1)' : 'rgba(88,104,46,1)', 0.45);
    sblades(c, R, hw, hh, 1700 * A, 'rgba(255,245,180,.14)', 'rgba(30,30,0,.16)');
    const col = ['#d9702a', '#c2401f', '#e2a531', '#a4581f', '#8d2a1c'];
    sspeck(R, hw, hh, 170 * A, (x, y) => { const z = 2.4 + R() * 3; c.save(); c.translate(x, y); c.rotate(R() * 6.3); c.fillStyle = 'rgba(30,25,5,.28)'; c.beginPath(); c.ellipse(0.8, 1.2, z, z * 0.5, 0, 0, 7); c.fill(); c.fillStyle = col[(R() * 5) | 0]; c.beginPath(); c.moveTo(-z, 0); c.quadraticCurveTo(0, -z * 0.95, z, 0); c.quadraticCurveTo(0, z * 0.95, -z, 0); c.fill(); c.strokeStyle = 'rgba(60,25,5,.5)'; c.lineWidth = 0.5; c.beginPath(); c.moveTo(-z * 1.4, 0); c.lineTo(z * 0.8, 0); c.stroke(); c.restore(); });
  } },
  futsalBlue: { out: '#e0562e', lines: '#ffffff', base: '#2464b0', post(c, R, hw, hh, A) {
    c.fillStyle = '#1d579e'; c.fillRect(-hw, -hh * 0.62, hw * 0.3, hh * 1.24); c.fillRect(hw * 0.7, -hh * 0.62, hw * 0.3, hh * 1.24);
    c.strokeStyle = 'rgba(255,255,255,.05)'; c.lineWidth = 0.7; for (let x = -hw; x < hw; x += hh / 3) { c.beginPath(); c.moveTo(x, -hh); c.lineTo(x, hh); c.stroke(); } for (let y = -hh; y < hh; y += hh / 3) { c.beginPath(); c.moveTo(-hw, y); c.lineTo(hw, y); c.stroke(); }
    for (const x of [-hw * 0.5, 0, hw * 0.5]) { c.save(); c.translate(x, -hh * 0.35); c.scale(1.7, 0.6); sblob(c, 0, 0, hh * 0.45, 'rgba(255,255,255,1)', 0.2); c.restore(); }
    snoise(c, R, hw, hh, 900 * A, 0.05, 0.08);
  } },
  potrero: { out: '#4b5a2a', lines: '#f6f4ea', base: '#7b9142', post(c, R, hw, hh, A) {
    for (let i = 0; i < 40 * A; i++) sblob(c, (R() * 2 - 1) * hw, (R() * 2 - 1) * hh, hh * (0.15 + R() * 0.35), R() > 0.5 ? '#6c8438' : '#8a9d4c', 0.6);
    for (const [x, y, r] of [[-hw * 0.86, 0, hh * 0.42], [hw * 0.86, 0, hh * 0.42], [0, 0, hh * 0.3]]) for (let i = 0; i < 6; i++) sblob(c, x + (R() - 0.5) * r * 0.8, y + (R() - 0.5) * r * 1.2, r * (0.4 + R() * 0.5), 'rgba(140,105,62,1)', 0.7);
    sblades(c, R, hw, hh, 1400 * A, 'rgba(255,255,200,.12)', 'rgba(0,0,0,.12)');
  } },
  playa: { out: '#c8a86a', lines: '#3f6fae', base: '#e6cf98', post(c, R, hw, hh, A) {
    c.strokeStyle = 'rgba(160,125,70,.25)'; c.lineWidth = 1;
    for (let y = -hh; y < hh; y += 7) { c.beginPath(); for (let x = -hw; x <= hw; x += 8) c.lineTo(x, y + Math.sin(x / 18 + y) * 2.2); c.stroke(); }
    sspeck(R, hw, hh, 60 * A, (x, y) => { c.fillStyle = 'rgba(150,115,65,.35)'; c.beginPath(); c.ellipse(x, y, 2.2, 3.6, R(), 0, 7); c.fill(); });
    sspeck(R, hw, hh, 14 * A, (x, y) => { c.fillStyle = '#fff3dc'; c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill(); });
    sspeck(R, hw, hh, 900 * A, (x, y) => { c.fillStyle = R() > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(120,90,40,.2)'; c.fillRect(x, y, 1, 1); });
  } },
  sand: { out: '#d8bf86', lines: '#2f62a8', base: '#efd9a2', post(c, R, hw, hh, A) {
    for (let y = -hh; y < hh; y += 5) {
      c.strokeStyle = 'rgba(255,248,225,.55)'; c.lineWidth = 1.2; c.beginPath(); for (let x = -hw; x <= hw; x += 6) c.lineTo(x, y + Math.sin(x / 30 + y / 9) * 1.4); c.stroke();
      c.strokeStyle = 'rgba(205,170,105,.35)'; c.lineWidth = 0.8; c.beginPath(); for (let x = -hw; x <= hw; x += 6) c.lineTo(x, y + 1.8 + Math.sin(x / 30 + y / 9) * 1.4); c.stroke();
    }
    sspeck(R, hw, hh, 1600 * A, (x, y) => { c.fillStyle = R() > 0.5 ? 'rgba(255,255,255,.4)' : 'rgba(190,150,90,.25)'; c.fillRect(x, y, 1, 1); });
  } },
  wood: { out: '#5a3a1e', lines: '#1e1a16', base: '#c58e54', post(c, R, hw, hh) {
    const ph = 9;
    for (let y = -hh, r = 0; y < hh; y += ph, r++) {
      let x = -hw - ((r * 37) % 60);
      while (x < hw) {
        const L = 50 + R() * 70, t = R();
        c.fillStyle = `rgb(${196 + t * 22 | 0},${142 + t * 20 | 0},${84 + t * 14 | 0})`; c.fillRect(x, y, L, ph);
        c.strokeStyle = 'rgba(90,55,25,.22)'; c.lineWidth = 0.6;
        for (let k = 0; k < 3; k++) { const yy = y + 1.5 + R() * (ph - 3); c.beginPath(); c.moveTo(x, yy); c.bezierCurveTo(x + L * 0.3, yy + (R() - 0.5) * 2, x + L * 0.7, yy + (R() - 0.5) * 2, x + L, yy); c.stroke(); }
        c.fillStyle = 'rgba(60,35,15,.45)'; c.fillRect(x + L - 0.6, y, 0.6, ph); x += L;
      }
      c.fillStyle = 'rgba(60,35,15,.35)'; c.fillRect(-hw, y + ph - 0.6, 2 * hw, 0.6);
    }
    for (const sx of [-1, 1]) { c.fillStyle = 'rgba(176,40,40,.55)'; c.fillRect(sx > 0 ? hw - hw * 0.28 : -hw, -hh * 0.3, hw * 0.28, hh * 0.6); }
    for (const x of [-hw * 0.5, hw * 0.5]) sblob(c, x, -hh * 0.3, hh * 0.9, 'rgba(255,240,210,1)', 0.22);
  } },
  concrete: { out: '#5b5e63', lines: '#f4f5f6', base: '#9a9ea4', post(c, R, hw, hh, A) {
    const s = hh / 2;
    for (let x = -hw; x < hw; x += s) for (let y = -hh; y < hh; y += s) {
      const t = (R() - 0.5) * 0.12; c.fillStyle = t > 0 ? `rgba(255,255,255,${t})` : `rgba(0,0,0,${-t})`; c.fillRect(x, y, s, s);
      c.strokeStyle = 'rgba(50,52,56,.5)'; c.lineWidth = 1; c.strokeRect(x, y, s, s);
    }
    for (let i = 0; i < 6 * A; i++) sblob(c, (R() * 2 - 1) * hw, (R() * 2 - 1) * hh, 10 + R() * 22, 'rgba(70,72,78,1)', 0.35);
    c.strokeStyle = 'rgba(40,40,44,.7)'; c.lineWidth = 0.8;
    for (let i = 0; i < 6 * A; i++) { let x = (R() * 2 - 1) * hw, y = (R() * 2 - 1) * hh; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 22; y += (R() - 0.5) * 22; c.lineTo(x, y); } c.stroke(); }
    snoise(c, R, hw, hh, 2000 * A, 0.15, 0.2);
  } },
  night: { out: '#08130e', lines: '#f2f7f2', base: '#1f4a36', post(c, R, hw, hh, A) {
    const w = (2 * hw) / 12; c.fillStyle = 'rgba(255,255,255,.04)';
    for (let i = 1; i < 12; i += 2) c.fillRect(-hw + i * w, -hh, w, 2 * hh);
    for (const [x, y] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) sblob(c, x * 0.6, y * 0.6, hh * 1.1, 'rgba(220,255,230,1)', 0.18);
    snoise(c, R, hw, hh, 1200 * A, 0.06, 0.15);
  } },
  stars: { out: '#04050d', lines: '#cfe0ff', base: '#070a1f', post(c, R, hw, hh, A) {
    for (let i = 0; i < 500 * A; i++) { const a = R() * 7, d = R() * hh * 0.9; c.fillStyle = `rgba(${150 + R() * 80 | 0},${70 + R() * 40 | 0},220,${0.05 + R() * 0.08})`; c.beginPath(); c.arc(-hw * 0.25 + Math.cos(a) * d * 1.6, -hh * 0.05 + Math.sin(a) * d * 0.6, 3 + R() * 7, 0, 7); c.fill(); }
    for (let i = 0; i < 300 * A; i++) { const a = R() * 7, d = R() * hh * 0.6; c.fillStyle = `rgba(60,${150 + R() * 60 | 0},230,${0.05 + R() * 0.08})`; c.beginPath(); c.arc(hw * 0.4 + Math.cos(a) * d * 1.3, hh * 0.3 + Math.sin(a) * d * 0.7, 2 + R() * 6, 0, 7); c.fill(); }
    c.save(); c.translate(hw * 0.62, -hh * 0.55); c.rotate(-0.4);
    for (let i = 0; i < 260; i++) { const t = R() * 9, arm = i % 2 ? 0 : Math.PI, r2 = t * 3.2; c.fillStyle = `rgba(255,240,220,${0.25 + R() * 0.5})`; c.fillRect(Math.cos(t + arm) * r2 * 1.4, Math.sin(t + arm) * r2 * 0.6, 1, 1); }
    sblob(c, 0, 0, 8, 'rgba(255,235,210,1)', 0.9); c.restore();
    sspeck(R, hw, hh, 420 * A, (x, y) => { const s = R(); c.fillStyle = `rgba(255,255,255,${0.35 + s * 0.65})`; c.fillRect(Math.round(x), Math.round(y), s > 0.93 ? 2 : 1, s > 0.93 ? 2 : 1); });
    sspeck(R, hw, hh, 9 * A, (x, y) => { c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 0.8; const L = 5 + R() * 5; c.beginPath(); c.moveTo(x - L, y); c.lineTo(x + L, y); c.moveTo(x, y - L); c.lineTo(x, y + L); c.stroke(); c.fillStyle = '#fff'; c.fillRect(x - 1, y - 1, 2, 2); });
    const px = -hw * 0.7, py = hh * 0.55; const pg = c.createLinearGradient(px - 10, py - 10, px + 10, py + 10); pg.addColorStop(0, '#f2b36a'); pg.addColorStop(1, '#a3542a'); c.fillStyle = pg; c.beginPath(); c.arc(px, py, 10, 0, 7); c.fill();
    c.strokeStyle = 'rgba(240,210,160,.8)'; c.lineWidth = 1.4; c.beginPath(); c.ellipse(px, py, 17, 4.5, -0.3, 0, 7); c.stroke();
    const sg = c.createLinearGradient(hw * 0.05, -hh * 0.7, hw * 0.35, -hh * 0.45); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(255,255,255,.95)'); c.strokeStyle = sg; c.lineWidth = 1.3; c.beginPath(); c.moveTo(hw * 0.05, -hh * 0.7); c.lineTo(hw * 0.35, -hh * 0.45); c.stroke();
  } },
  holo: { out: '#1c1730', lines: '#4a3a86', px(x, y) {
    const f = sfbm(x * 0.012, y * 0.012, 3); const h = (x * 0.004 + y * 0.007 + f * 2.2) * 6.283; const s = 0.5 + 0.5 * Math.sin(x * 0.05 + y * 0.05 + f * 8);
    return [scl(200 + 40 * Math.sin(h) + s * 15), scl(200 + 40 * Math.sin(h + 2.1) + s * 15), scl(215 + 40 * Math.sin(h + 4.2) + s * 15)];
  } },
  cielo: { out: '#5f9ed8', lines: '#ffffff', px(x, y, R, hw, hh) {
    const t = (y + hh) / (2 * hh); let r = 110 + t * 50, g = 170 + t * 40, b = 235;
    const k = Math.min(1, Math.max(0, sfbm(x * 0.012, y * 0.02, 5) - 0.48) * 3.2);
    r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; return [scl(r), scl(g), scl(b)];
  }, post(c, R, hw, hh) { sblob(c, -hw * 0.9, -hh * 0.9, hh * 1.2, 'rgba(255,250,220,1)', 0.5); } },
  sunsetClouds: { out: '#5a2e3a', lines: '#fff6ea', px(x, y, R, hw, hh) {
    const t = (y + hh) / (2 * hh); let r = 255 - t * 90, g = 150 - t * 70, b = 110 + t * 40;
    const [den, lit] = sclouds(x, y, 3, -6, -4); const k = Math.min(1, den);
    r += (245 + lit * 10 - r) * k; g += (150 + lit * 90 - g) * k; b += (150 + lit * 30 - b) * k;
    const sun = Math.exp(-((x + hw * 0.85) ** 2 + (y + hh * 0.8) ** 2) / (hh * hh * 0.15)); r += sun * 60; g += sun * 80; b += sun * 40;
    return [scl(r), scl(g), scl(b)];
  }, post(c, R, hw, hh) { sblob(c, -hw * 0.85, -hh * 0.8, hh * 0.9, 'rgba(255,235,180,1)', 0.55); } },
  sunsetClear: { out: '#4a2a4a', lines: '#fff6ea', px(x, y, R, hw, hh) {
    const t = (y + hh) / (2 * hh); let r = 90 + t * 170, g = 80 + t * 110, b = 160 - t * 40;
    const k = Math.min(1, Math.max(0, sfbm(x * 0.004, y * 0.06, 4) - 0.5) * 3);
    r += (255 - r) * k * 0.9; g += (170 + t * 50 - g) * k * 0.9; b += (170 - b) * k * 0.6; return [scl(r), scl(g), scl(b)];
  } },
  nightMoon: { out: '#0a1024', lines: '#e6eeff', px(x, y, R, hw, hh) {
    const t = (y + hh) / (2 * hh); let r = 10 + t * 16, g = 18 + t * 24, b = 48 + t * 36;
    const [den, lit] = sclouds(x, y, 7, 8, 6); const k = Math.min(1, den);
    const moon = Math.exp(-((x - hw * 0.6) ** 2 + (y + hh * 0.5) ** 2) / (hh * hh * 0.9));
    r += (60 + lit * 60 * moon + moon * 40 - r) * k; g += (72 + lit * 70 * moon + moon * 45 - g) * k; b += (110 + lit * 80 * moon + moon * 50 - b) * k;
    if (k < 0.05 && R() > 0.9965) { r = g = b = 255; }
    return [scl(r), scl(g), scl(b)];
  }, post(c, R, hw, hh) { sblob(c, hw * 0.6, -hh * 0.5, hh * 0.6, 'rgba(210,225,255,1)', 0.4); c.fillStyle = '#f3f6ff'; c.beginPath(); c.arc(hw * 0.6, -hh * 0.5, 11, 0, 7); c.fill(); } },
  milkyWay: { out: '#05070f', lines: '#e6eeff', px(x, y, R, hw, hh) {
    let r = 8, g = 12, b = 30; const u = (x * 0.5 + y) / hh; const band = Math.exp(-u * u * 3);
    const dust = sfbm(x * 0.02, y * 0.02, 5), dark = sfbm(x * 0.05 + 9, y * 0.05, 3);
    const m = band * (0.4 + dust * 0.9) * (dark > 0.58 ? 0.4 : 1); r += m * 120; g += m * 110; b += m * 130;
    if (R() > 0.993 - band * 0.01) { const v = 150 + R() * 105; r = v; g = v; b = v + 10; }
    const low = Math.max(0, (y - hh * 0.5) / (hh * 0.5)); const cld = Math.max(0, sfbm(x * 0.015, y * 0.04, 4) - 0.5) * 3 * low;
    r += cld * 50; g += cld * 55; b += cld * 70; return [scl(r), scl(g), scl(b)];
  } },
  felpa: { out: '#24451f', lines: '#f8faf4', relief: {
    hf(x, y, hw) { const bw = (2 * hw) / 12; const band = Math.floor((x + hw) / bw) % 2; return sfbm(x * 0.4, y * 0.4, 3) * 0.45 + sfbm((x + (band ? 0.3 : -0.3) * y) * 1.4, y * 0.45, 2) * 0.55; },
    col(x, y, h, nx, ny, R, hw) { const bw = (2 * hw) / 12; const band = Math.floor((x + hw) / bw) % 2; const fx = (((x + hw) % bw) + bw) % bw / bw; const big = sfbm(x * 0.008, y * 0.008, 3);
      let s = 0.82 + (nx * 0.5 + ny * 0.8) * 2.4 + (band ? 0.14 : -0.02) + Math.sin(fx * 3.14) * 0.06; s = Math.max(0.55, Math.min(1.35, s)); const b = band ? [100, 166, 70] : [76, 140, 62]; const v = 0.94 + big * 0.12;
      return [scl(b[0] * s * v), scl(b[1] * s * v), scl(b[2] * s * v + (band ? 0 : 4))]; }
  } },
  velvet: { out: '#173a1d', lines: '#f4f8f2', relief: {
    hf(x, y) { return sfbm(x * 0.6, y * 0.6, 2) * 0.5 + sfbm(x * 2.2, y * 2.2, 2) * 0.5; },
    col(x, y, h, nx, ny, R, hw, hh) { const bw = (2 * hw) / 10; const band = Math.floor((x + hw) / bw) % 2; const fx = (((x + hw) % bw) + bw) % bw / bw, fy = (y + hh) / (2 * hh);
      const sheen = Math.pow(Math.sin(fx * 3.14), 2) * (band ? 0.28 : 0.1) * (0.7 + 0.3 * Math.sin(fy * 3.14));
      let s = 0.78 + (nx * 0.4 + ny * 0.6) * 1.8 + sheen; s = Math.max(0.6, Math.min(1.4, s)); const b = band ? [64, 140, 70] : [48, 116, 60];
      return [scl(b[0] * s), scl(b[1] * s), scl(b[2] * s)]; }
  } },
  chrome: { out: '#0d1016', lines: '#18233a', px(x, y, R, hw, hh) {
    const brush = sfbm(x * 1.2, y * 0.004, 3); const t = (y + hh) / (2 * hh);
    const env = 0.45 + 0.3 * Math.sin(t * 5.5 + 1) + 0.15 * Math.sin(t * 13); const spec = Math.exp(-Math.pow((x - y * 0.8 + hw * 0.2) / 30, 2)) * 0.5;
    const l = env + (brush - 0.5) * 0.2 + spec; return [scl(110 + l * 120), scl(120 + l * 124), scl(138 + l * 120)];
  } }
};
/**
 * El dibujo del césped cortado: agrega al trazo las bandas de `n` franjas sobre un campo de
 * `hw × hh`. Lo usan el juego y la vista previa, así se ven iguales. Se pinta UNA vez, con la cancha.
 */
const CUTS = ['lines', 'diagonal', 'checker', 'circles', 'diamonds', 'waves', 'sunburst', 'zigzag', 'plaid', 'hexagons', 'arrows'];
function mowPath(c, kind, hw, hh, n) {
  const W = 2 * hw, H = 2 * hh, band = W / n, rows = Math.max(1, Math.round(H / band)), bh = H / rows;
  c.beginPath();
  if (kind === 'diagonal') {
    for (let i = 0; i * band < (W + H) * 2; i += 2) { const x = -hw - H + i * band; c.moveTo(x, -hh); c.lineTo(x + band, -hh); c.lineTo(x + band + H, hh); c.lineTo(x + H, hh); c.closePath(); }
  } else if (kind === 'checker') {
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) if ((i + j) % 2 === 0) c.rect(-hw + i * band, -hh + j * bh, band, bh);
  } else if (kind === 'circles') {
    const R = Math.hypot(hw, hh), st = R / Math.max(2, Math.round(n / 2));
    for (let r = st; r <= R + st; r += 2 * st) { c.moveTo(r, 0); c.arc(0, 0, r, 0, TAU, false); c.moveTo(r + st, 0); c.arc(0, 0, r + st, 0, TAU, true); }
  } else if (kind === 'diamonds') {
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) { const x = -hw + (i + 0.5) * band, y = -hh + (j + 0.5) * bh; c.moveTo(x, y - bh / 2); c.lineTo(x + band / 2, y); c.lineTo(x, y + bh / 2); c.lineTo(x - band / 2, y); c.closePath(); }
  } else if (kind === 'waves' || kind === 'zigzag' || kind === 'arrows') {
    const a = band * (kind === 'arrows' ? 1 : 0.55), L = kind === 'arrows' ? H : H / Math.max(2, Math.round(H / (band * 2.6))), st = kind === 'waves' ? L / 16 : L / 2;
    const f = (y) => (kind === 'waves' ? Math.sin(((y + hh) / L) * TAU) * a : (Math.abs((((y + hh) / L) % 1) - 0.5) * 4 - 1) * a);
    const side = (x) => (kind === 'arrows' && x > 0 ? -1 : 1);
    for (let i = -4; i < n + 4; i += 2) { const x = -hw + i * band, d = side(x + band / 2); c.moveTo(x + f(-hh) * d, -hh); for (let y = -hh + st; y <= hh + 0.01; y += st) c.lineTo(x + f(y) * d, y); for (let y = hh; y >= -hh - 0.01; y -= st) c.lineTo(x + band + f(y) * d, y); c.closePath(); }
  } else if (kind === 'sunburst') {
    const R = Math.hypot(hw, hh) * 1.05, m = Math.max(6, n * 2);
    for (let i = 0; i < m; i += 2) { c.moveTo(0, 0); c.arc(0, 0, R, (i / m) * TAU, ((i + 1) / m) * TAU); c.closePath(); }
  } else if (kind === 'plaid') {
    // Pasadas finas cruzadas, como un mantel.
    for (let i = 0; i < n; i++) c.rect(-hw + (i + 0.25) * band, -hh, band * 0.42, H);
    for (let j = 0; j < rows; j++) c.rect(-hw, -hh + (j + 0.25) * bh, W, bh * 0.42);
  } else if (kind === 'hexagons') {
    const r = band * 0.6, dx = r * Math.sqrt(3), dy = r * 1.5;
    for (let j = 0, y = -hh; y < hh + r; j++, y += dy) for (let i = 0, x = -hw + (j % 2 ? dx / 2 : 0); x < hw + r; i++, x += dx) { if ((((i - ((j - (j & 1)) >> 1) - j) % 3) + 3) % 3) continue; for (let k = 0; k < 6; k++) { const q = (k + 0.5) * TAU / 6; c[k ? 'lineTo' : 'moveTo'](x + Math.cos(q) * r, y + Math.sin(q) * r); } c.closePath(); }
  } else {
    for (let i = 0; i < n; i += 2) c.rect(-hw + i * band, -hh, band, H);
  }
}

const SURFACE_IDS = Object.keys(SURFACES);
function surfaceSpec(id) { return Object.prototype.hasOwnProperty.call(SURFACES, id) ? SURFACES[id] : null; }

/** Cuánto pesa la generación: se corta en pedazos de ~6 ms. */
const SURF_SLICE_MS = 6;
const surfCache = new Map();

/**
 * La superficie ya pintada para una cancha de `halfW × halfH`: un canvas en
 * coordenadas de mundo (k píxeles por unidad) que cubre el campo. Si todavía no
 * está, la empieza a generar de a pedazos y devuelve null; cuando termina llama
 * a `onReady` (para tirar el cache de la cancha y que se vea).
 */
function surfaceImage(doc, id, halfW, halfH, onReady) {
  const spec = surfaceSpec(id);
  if (!spec || !doc || !(halfW > 0) || !(halfH > 0)) return null;
  const key = `${id}|${Math.round(halfW)}|${Math.round(halfH)}`;
  const hit = surfCache.get(key);
  if (hit) { if (hit.ready) return hit; if (onReady) hit.wait.add(onReady); return null; }
  if (surfCache.size > 8) surfCache.clear();
  const area = 4 * halfW * halfH;
  const k = Math.max(0.5, Math.min(1.5, Math.sqrt(900000 / area)));
  const W = Math.max(8, Math.ceil(2 * halfW * k)), H = Math.max(8, Math.ceil(2 * halfH * k));
  const cv = doc.createElement('canvas'); cv.width = W; cv.height = H;
  const entry = { canvas: cv, k, halfW, halfH, out: spec.out, lines: spec.lines || '', ready: false, wait: new Set() };
  if (onReady) entry.wait.add(onReady);
  surfCache.set(key, entry);
  const c = cv.getContext('2d');
  const R = rng(9);
  const view = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  const later = (fn) => (view && view.setTimeout ? view.setTimeout(fn, 0) : setTimeout(fn, 0));
  const now = () => (view && view.performance ? view.performance.now() : Date.now());
  const finish = () => {
    if (spec.post) {
      c.save();
      c.setTransform(k, 0, 0, k, halfW * k, halfH * k);
      c.beginPath(); c.rect(-halfW, -halfH, 2 * halfW, 2 * halfH); c.clip();
      try { spec.post(c, rng(5), halfW, halfH, (halfW * halfH) / 26800); } catch (e) {}
      c.restore();
    }
    entry.ready = true;
    const fns = [...entry.wait]; entry.wait.clear();
    for (const fn of fns) { try { fn(); } catch (e) {} }
  };
  if (spec.base) { c.fillStyle = spec.base; c.fillRect(0, 0, W, H); }
  if (!spec.px && !spec.relief) { later(finish); return null; }
  const img = c.createImageData(W, 1);
  const d = img.data;
  let row = 0;
  const step = () => {
    const t0 = now();
    while (row < H) {
      const wy = (row + 0.5) / k - halfH;
      for (let px = 0; px < W; px++) {
        const wx = (px + 0.5) / k - halfW;
        let o;
        if (spec.relief) {
          const rf = spec.relief;
          const nx = rf.hf(wx + 1, wy, halfW) - rf.hf(wx - 1, wy, halfW);
          const ny = rf.hf(wx, wy + 1, halfW) - rf.hf(wx, wy - 1, halfW);
          o = rf.col(wx, wy, rf.hf(wx, wy, halfW), nx, ny, R, halfW, halfH);
        } else {
          o = spec.px(wx, wy, R, halfW, halfH);
        }
        const i = px * 4; d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = 255;
      }
      c.putImageData(img, 0, row);
      row++;
      if (now() - t0 > SURF_SLICE_MS) { later(step); return; }
    }
    finish();
  };
  later(step);
  return null;
}

module.exports = {
  warmBallModel,
  SURFACES,
  CUTS,
  mowPath,
  SURFACE_IDS,
  surfaceSpec,
  surfaceImage,
  TEXTURES,
  textureSpec,
  paintTexture,
  paintCrest,
  paintLight,
  discOverlay,
  ballOverlay,
  ballAura,
  ballInside,
  hasAura,
  setFxSource,
  hasBallTrail,
  noteBallTrail,
  drawBallTrail,
  demoBallTrail,
  resetBallTrail,
  LIGHTS,
  setBallPhotos,
  preloadBallPhotos,
  drawRing,
  noteTrail,
  drawTrail,
  resetTrail,
  isLightLine,
  paintWeather,
  weatherVeil,
  newWeather,
  swapWeather,
  drawOwnRing,
  paintMatchMark,
  resetMatchMark,
  safeColor
};
