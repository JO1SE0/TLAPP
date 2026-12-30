#!/usr/bin/env node
'use strict';

/**
 * Arma la app de un club a partir de `clubes/<club>/club.json`.
 *
 *   node tools/make-club.js <club> <carpeta de salida>
 *
 * Copia la app y cambia nombre, equipo, admin, colores, escudo, repositorio y
 * código del instalador. La de Toda la Lecce sale igual a la original: es la que
 * se usa de molde, y lo comprueba una prueba. No toca nada de cómo funciona.
 */

const fs = require('fs');
const path = require('path');

const STAGE = path.resolve(__dirname, '..');
const CLUBS = path.resolve(STAGE, '..', '..', 'clubes');
const TEXT = /\.(js|html|css|json|iss)$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function read(club, base = CLUBS) {
  if (!/^[a-z0-9-]{1,30}$/.test(String(club || ''))) throw new Error('El club va en minúsculas, sin espacios (por ejemplo: avh).');
  const dir = path.join(base, club);
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'club.json'), 'utf8'));
  for (const k of ['app', 'equipo', 'corto', 'admin', 'repo', 'id', 'instalador', 'tema']) {
    if (typeof c[k] !== 'string' || !c[k].trim()) throw new Error(`Falta «${k}» en clubes/${club}/club.json`);
    // Van a parar adentro de textos del código: nada que los pueda cortar.
    if (/['"`\\<>${}\r\n]/.test(c[k])) throw new Error(`«${k}» tiene un carácter que no se puede usar.`);
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error('«repo» va como Usuario/Repositorio.');
  if (!/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i.test(c.instalador)) throw new Error('«instalador» no es un código válido.');
  if (!/^[A-Z0-9]{2,4}$/.test(c.corto)) throw new Error('«corto» son de 2 a 4 mayúsculas o números (por ejemplo: AVH).');
  for (const [k, v] of Object.entries(c.colores || {})) if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`El color «${k}» no es válido.`);
  return { ...c, dir };
}

function rules(c, tl) {
  const up = (s) => s.toLocaleUpperCase('es');
  const words = (s) => `[${up(s).split(/\s+/).map((w) => `'${w}'`).join(', ')}]`;
  const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const out = [
    [esc(words(tl.equipo)), words(c.equipo)],
    [esc(tl.tema), c.tema],
    [esc(tl.id), c.id],
    [esc(tl.repo), c.repo],
    [esc(tl.instalador), c.instalador],
    [esc(up(tl.equipo)), up(c.equipo)],
    [esc(tl.equipo), c.equipo],
    // La mudanza de la carpeta vieja es sólo de TL: otro club no tiene que copiar esos datos.
    ["'TVM Client'", `'${c.app}'`],
    ["'TL App'", `'${c.app}'`],
    [`${esc(slug(tl.app))}(?=-)`, slug(c.app)],
    [esc(up(tl.app)), up(c.app)],
    [esc(tl.app), c.app],
    [`\\b${cap(tl.admin)}\\b`, cap(c.admin)],
    [`\\b${tl.admin}\\b`, c.admin],
    // Las siglas sueltas, sólo donde se ven (en el código hay nombres internos con «TL»).
    [`(marca|wear the|Ajustes de|Interno|Amistoso|Sala|SOCIO|SOCIO ·|azul|Dark) ${tl.corto}\\b`, `$1 ${c.corto}`],
    [`'${tl.corto}'`, `'${c.corto}'`],
    [`\`${tl.corto}-(?=\\$\\{part|pizarra)`, `\`${c.corto}-`],
    [`${tl.corto}-XXXX-XXXX-XXXX`, `${c.corto}-XXXX-XXXX-XXXX`]
  ];
  for (const [k, v] of Object.entries(tl.colores)) if (c.colores && c.colores[k]) out.push([esc(v), c.colores[k], 'gi']);
  return out.map(([from, to, flags]) => [new RegExp(from, flags || 'g'), to]);
}

/**
 * Los morados de la marca (y los dorados y azules del festejo) que están escritos a mano en la hoja (acceso, bienvenida,
 * panel, cartel de gol) pasan al tono del club, con la misma claridad: así el contraste no
 * cambia. Los que siguen al tema ya cambian solos. Medallas y podio quedan dorados.
 */
const PAINTED = new Set(['app.css', 'theme.css', 'club-goal.js', 'room-ui.js']);
const MEDALS = /\.(pod|stats|vipmark|starspark|cn)\b/;
const LIT = /#([0-9a-f]{6})\b|(rgba?\(\s*)(\d+)([ ,]+)(\d+)([ ,]+)(\d+)/gi;
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0, l];
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function rgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
}
const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function painter(colores) {
  const gold = hsl(...parse(colores.acento)), navy = hsl(...parse(colores.fondo));
  const turn = (c) => {
    const [h, s, l] = hsl(...c);
    if (((h >= 36 && h <= 54 && l > 0.2) || (h >= 258 && h <= 268 && l > 0.3)) && s > 0.25 && l < 0.93) return rgb(gold[0], Math.min(1, gold[1] * (0.6 + s * 0.6)), l);
    if (((h >= 205 && h <= 232 && s > 0.3) || (h >= 254 && h <= 262 && s > 0.1)) && l < 0.3) return rgb(navy[0], navy[1], l);
    return null;
  };
  const text = (t) => t.replace(LIT, (m, hex, open, r, s1, g, s2, b) => {
    const c = turn(hex ? parse(`#${hex}`) : [+r, +g, +b]);
    if (!c) return m;
    return hex ? `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}` : open + c[0] + s1 + c[1] + s2 + c[2];
  });
  return (name, t) => (name.endsWith('.css') ? t.replace(/([^{}]*)\{([^{}]*)\}/g, (m, sel, body) => (MEDALS.test(sel) ? m : `${sel}{${text(body)}}`)) : text(t));
}

function make(club, outDir, base) {
  const c = read(club, base), tl = read('tl');
  const subs = rules(c, tl);
  const paint = painter({ ...tl.colores, ...(c.colores || {}) });
  let changed = 0;
  const walk = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name), b = path.join(to, e.name);
      if (e.isDirectory()) { if (!(from === STAGE && ['tools', 'node_modules', '.git'].includes(e.name))) walk(a, b); continue; }
      // Las fotos de pelotas son texto, pero son imágenes: no hay nada del club ahí.
      if (!TEXT.test(e.name) || e.name === 'ball-photos.js') { fs.copyFileSync(a, b); continue; }
      const src = fs.readFileSync(a, 'utf8');
      let t = src;
      if (club !== 'tl') {
        if (PAINTED.has(e.name)) t = paint(e.name, t);
        for (const [re, v] of subs) t = t.replace(re, v);
        // El tema azul y dorado, las novedades y la limpieza del nombre viejo son sólo de acá.
        if (e.name === 'themes.js') t = t.replace(/ {2}\/\* club:inicio \*\/[\s\S]*?\/\* club:fin \*\/\r?\n/, '');
        if (e.name === 'novedades.js') t = 'window.TL_NEWS = null;\n';
        // La intro dibuja el nombre y el logo de Haxtral: otro club arranca directo en el menú.
        if (e.name === 'welcome.js') t = 'window.TLWelcome = null;\n';
        if (e.name === 'installer.iss') t = t.replace(/\[InstallDelete\][\s\S]*?(?=\[Icons\])/, '');
        if (e.name === 'index.html') t = t.replace(/<img src="[^"]*haxtral-nombre\.svg"[^>]*>/, c.app);
        // Los nombres del plantel que decoran el inicio.
        if (e.name === 'index.html') t = t.replace(/(<ul class="roster__list">)[\s\S]*?(<\/ul>)/, (_m, a1, z) => a1 + (c.plantel || []).map((n) => `<li>${String(n).replace(/[<>&"]/g, '')}</li>`).join('') + z);
      }
      if (t !== src) changed++;
      fs.writeFileSync(b, t, 'utf8');
    }
  };
  walk(STAGE, outDir);
  const own = (f) => path.join(c.dir, f);
  if (club !== 'tl') {
    for (const f of ['escudo.png', 'icono.ico']) if (!fs.existsSync(own(f))) throw new Error(`Falta clubes/${club}/${f}`);
    // Chromium mira el contenido y no la extensión: el mismo PNG sirve para los dos.
    for (const f of ['haxtral.png', 'toda-la-lecce.png', 'toda-la-lecce.webp']) fs.copyFileSync(own('escudo.png'), path.join(outDir, 'assets', f));
    if (fs.existsSync(own('tema.ogg'))) fs.copyFileSync(own('tema.ogg'), path.join(outDir, 'assets', 'club-theme.ogg'));
  }
  return { club: c, changed };
}

module.exports = { make, read };

if (require.main === module) {
  const [club, out] = process.argv.slice(2);
  if (!club || !out) { console.error('Uso: node tools/make-club.js <club> <carpeta de salida>'); process.exit(1); }
  const r = make(club, path.resolve(out));
  console.log(`${r.club.app} (${r.club.equipo}) en ${out} · ${r.changed} archivos cambiados`);
}
