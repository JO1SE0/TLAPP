'use strict';
{
const $ = (s) => document.querySelector(s);
const calmo = matchMedia('(prefers-reduced-motion:reduce)');
const T = Math.PI * 2;
const crear = (tag, props = {}) => Object.assign(document.createElement(tag), props);

/* ── Lo que se puede elegir. Los nombres son los mismos que usa la app. ── */
const CANCHAS = {
  violeta: ['Violeta', '#33205A', '#3B2667', '#C9B0FF'], carbon: ['Carbón', '#25232B', '#2C2A33', '#B9B2C9'],
  cesped: ['Césped', '#2F6B45', '#37784E', '#E2F5E6'], noche: ['Nocturna', '#16294A', '#1B3157', '#A9C3F2'],
  ladrillo: ['Polvo de ladrillo', '#8C4631', '#975039', '#FBE6D6'], futsal: ['Futsal', '#28607C', '#2E6B89', '#E3F3FA'], hielo: ['Hielo', '#8FBAD3', '#9BC4DB', '#FFFFFF'],
};
const LUCES = { estadio: 'Estadio de noche', foco: 'Foco central', atardecer: 'Atardecer', fria: 'Noche fría', nada: 'Sin luz' };
const CLIMAS = { nieve: 'Nieve', lluvia: 'Lluvia', luciernagas: 'Luciérnagas', brasas: 'Brasas', hojas: 'Hojas de otoño', nada: 'Sin clima' };
const FICHAS = { esfera: 'Esfera', neon: 'Neón', cristal: 'Cristal', mitad: 'Mitad y mitad', eclipse: 'Eclipse', diana: 'Diana', cromo: 'Cromo líquido', nada: 'Como viene' };
const PELOTAS = { futbol: 'Futbolera', dorada: 'Dorada', neon: 'Neón', ocho: 'Bola 8', luna: 'Luna', playera: 'Playera', nada: 'Como viene' };
const AROS = { halo: 'Halo', doble: 'Doble', punteado: 'Punteado', corona: 'Corona', nada: 'Sin aro' };
const COLORES = ['#A566FF', '#E56E56', '#5689E5', '#3CC58B', '#F2B33D', '#EC5FA6', '#F4F0FA'];
const cfg = { cancha: 'violeta', luz: 'estadio', clima: 'nieve', ficha: 'esfera', pelota: 'futbol', aro: 'halo', color: COLORES[0], nick: 'vos', cara: '10', rf: 17, rp: 10, linea: 3, tres: false };

const mezcla = (a, b, t) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`;
};

/* ── Dibujo de fichas y pelotas (sirve en la cancha, en las muestras y de cerca) ── */
const bola = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, T); };
const rad = (g, x, y, r, paradas, fx = x, fy = y) => { const d = g.createRadialGradient(fx, fy, 0, x, y, r); paradas.forEach(([p, c]) => d.addColorStop(p, c)); return d; };
const aro = (g, x, y, r, tipo, c, t) => {
  if (tipo === 'nada') return;
  g.save(); g.strokeStyle = c; g.lineWidth = r * .12;
  if (tipo === 'halo') { g.fillStyle = rad(g, x, y, r * 2.1, [[0, c], [.45, c], [1, 'rgba(0,0,0,0)']]); g.globalAlpha = .5; bola(g, x, y, r * 2.1); g.fill(); }
  if (tipo === 'doble') { g.globalAlpha = .9; bola(g, x, y, r * 1.34); g.stroke(); g.globalAlpha = .45; bola(g, x, y, r * 1.66); g.stroke(); }
  if (tipo === 'punteado') { g.setLineDash([r * .3, r * .26]); g.lineDashOffset = -t * r * .4; bola(g, x, y, r * 1.42); g.stroke(); }
  if (tipo === 'corona') { g.fillStyle = c; for (let i = 0; i < 12; i++) { const a = i / 12 * T + t * .25; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 1.62, y + Math.sin(a) * r * 1.62); g.lineTo(x + Math.cos(a + .17) * r * 1.26, y + Math.sin(a + .17) * r * 1.26); g.lineTo(x + Math.cos(a - .17) * r * 1.26, y + Math.sin(a - .17) * r * 1.26); g.fill(); } }
  g.restore();
};
const ficha = (g, x, y, r, tipo, c, cara) => {
  const osc = mezcla(c, '#000000', .55), cla = mezcla(c, '#FFFFFF', .45);
  g.save();
  bola(g, x, y, r); g.save(); g.clip();
  g.fillStyle = c; g.fillRect(x - r, y - r, r * 2, r * 2);
  if (tipo === 'esfera') { g.fillStyle = rad(g, x, y, r * 1.05, [[0, cla], [.42, c], [1, osc]], x - r * .34, y - r * .38); g.fillRect(x - r, y - r, r * 2, r * 2); }
  if (tipo === 'neon') { g.fillStyle = '#0B0910'; g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = rad(g, x, y, r, [[0, 'rgba(0,0,0,0)'], [.55, 'rgba(0,0,0,0)'], [.86, c], [1, cla]]); g.fillRect(x - r, y - r, r * 2, r * 2); }
  if (tipo === 'cristal') { g.fillStyle = rad(g, x, y, r, [[0, mezcla(c, '#FFFFFF', .7)], [.7, c], [1, cla]], x + r * .25, y + r * .4); g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(x - r * .22, y - r * .5, r * .5, r * .24, -.4, 0, T); g.fill(); }
  if (tipo === 'mitad') { g.fillStyle = osc; g.beginPath(); g.moveTo(x + r, y - r); g.lineTo(x + r, y + r); g.lineTo(x - r, y + r); g.fill(); }
  if (tipo === 'eclipse') { g.fillStyle = '#0B0910'; bola(g, x + r * .3, y + r * .12, r * .92); g.fill(); g.fillStyle = rad(g, x, y, r, [[0, 'rgba(255,255,255,0)'], [.8, 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,.3)']]); g.fillRect(x - r, y - r, r * 2, r * 2); }
  if (tipo === 'diana') { [['#fff', .78], [c, .56], ['#fff', .3]].forEach(([k, q]) => { g.fillStyle = k; bola(g, x, y, r * q); g.fill(); }); }
  if (tipo === 'cromo') { const d = g.createLinearGradient(x, y - r, x, y + r); [[0, '#fff'], [.3, cla], [.47, mezcla(c, '#FFFFFF', .8)], [.5, osc], [.72, c], [1, '#fff']].forEach(([p, k]) => d.addColorStop(p, k)); g.fillStyle = d; g.fillRect(x - r, y - r, r * 2, r * 2); }
  g.restore();
  g.lineWidth = Math.max(1.6, r * .13); g.strokeStyle = '#0B0910'; bola(g, x, y, r); g.stroke();
  if (cara && tipo !== 'diana') { g.fillStyle = c === '#F4F0FA' && !['neon', 'eclipse'].includes(tipo) ? '#17131F' : '#fff'; g.font = `700 ${r * .95}px Onest,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(cara, x, y + r * .06); }
  g.restore();
};
const pelota = (g, x, y, r, tipo, giro) => {
  g.save(); bola(g, x, y, r); g.save(); g.clip(); g.translate(x, y); g.rotate(giro);
  const lleno = (c) => { g.fillStyle = c; g.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3); };
  lleno('#fff');
  if (tipo === 'futbol') { g.fillStyle = '#17131F'; const pent = (px, py, q, a0) => { g.beginPath(); for (let i = 0; i < 5; i++) g.lineTo(px + Math.cos(a0 + i * T / 5) * q, py + Math.sin(a0 + i * T / 5) * q); g.fill(); }; pent(0, 0, r * .38, -Math.PI / 2); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * T / 5; pent(Math.cos(a) * r, Math.sin(a) * r, r * .36, a); } }
  if (tipo === 'dorada') lleno(rad(g, 0, 0, r * 1.1, [[0, '#FFF3C4'], [.45, '#F0B93A'], [1, '#8A5A0C']], -r * .3, -r * .35));
  if (tipo === 'neon') { lleno('#0B0910'); g.fillStyle = rad(g, 0, 0, r, [[0, 'rgba(0,0,0,0)'], [.5, 'rgba(0,0,0,0)'], [.85, '#5CF2D6'], [1, '#D8FFF7']]); g.fillRect(-r, -r, r * 2, r * 2); }
  if (tipo === 'ocho') { lleno('#17131F'); g.fillStyle = '#fff'; bola(g, 0, 0, r * .52); g.fill(); g.fillStyle = '#17131F'; g.font = `800 ${r * .8}px Onest,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('8', 0, r * .04); }
  if (tipo === 'luna') { lleno('#D9D5E2'); g.fillStyle = '#ACA6BC'; [[-.35, -.2, .28], [.35, .3, .22], [.3, -.45, .16], [-.25, .5, .15]].forEach(([a, b, q]) => { bola(g, a * r, b * r, q * r); g.fill(); }); }
  if (tipo === 'playera') ['#E5484D', '#fff', '#F2B33D', '#fff', '#3E7BFA', '#fff'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r * 1.2, i * T / 6, (i + 1) * T / 6); g.fill(); });
  g.restore();
  if (tipo !== 'nada' && tipo !== 'neon') { g.fillStyle = rad(g, x, y, r, [[0, 'rgba(255,255,255,.28)'], [.6, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.4)']], x - r * .35, y - r * .4); bola(g, x, y, r); g.fill(); }
  g.lineWidth = Math.max(1.3, r * .16); g.strokeStyle = '#0B0910'; bola(g, x, y, r); g.stroke();
  g.restore();
};

/* ── Terreno: se dibuja una vez por cambio y queda guardado ── */
const F = { x: -400, y: -178, w: 800, h: 356, arco: 68 };
let grano = null;
const ruido = () => {
  if (grano) return grano; grano = crear('canvas', { width: 256, height: 256 });
  const g = grano.getContext('2d'), d = g.createImageData(256, 256); let s = 7;
  for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = s % 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 16; }
  g.putImageData(d, 0, 0); return grano;
};
const luzEn = (g, tipo, w, h) => {
  g.save();
  const cubrir = () => g.fillRect(-w / 2, -h / 2, w, h);
  if (tipo === 'estadio') {
    g.fillStyle = 'rgba(9,5,18,.5)'; cubrir(); g.globalCompositeOperation = 'color-dodge';
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { const x = a * 330, y = b * 205; g.fillStyle = rad(g, x, y, 430, [[0, 'rgba(165,150,165,.5)'], [.35, 'rgba(112,100,116,.3)'], [1, 'rgba(0,0,0,0)']]); cubrir(); });
  }
  if (tipo === 'foco') { g.fillStyle = rad(g, 0, 0, 470, [[0, 'rgba(4,2,10,0)'], [.3, 'rgba(4,2,10,.06)'], [1, 'rgba(4,2,10,.86)']]); cubrir(); }
  if (tipo === 'atardecer') { const d = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); d.addColorStop(0, 'rgba(255,150,70,.5)'); d.addColorStop(.5, 'rgba(255,90,120,.16)'); d.addColorStop(1, 'rgba(24,8,50,.72)'); g.fillStyle = d; cubrir(); }
  if (tipo === 'fria') { g.fillStyle = 'rgba(12,28,80,.5)'; cubrir(); g.fillStyle = rad(g, 160, -170, 620, [[0, 'rgba(170,210,255,.3)'], [1, 'rgba(0,0,0,0)']]); cubrir(); }
  g.restore();
};
const terreno = (g, w, h, c, luz, linea, sinLineas) => { // g con el origen en el medio
  const [, a, b, li] = CANCHAS[c];
  g.fillStyle = a; g.fillRect(-w / 2, -h / 2, w, h);
  g.fillStyle = b; for (let i = -14; i < 14; i += 2) g.fillRect(i * F.w / 10, -h / 2, F.w / 10, h);
  g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.rect(-w / 2, -h / 2, w, h); g.rect(F.x, F.y, F.w, F.h); g.fill('evenodd');
  g.save(); g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(ruido(), 'repeat'); g.fillRect(-w / 2, -h / 2, w, h); g.restore();
  if (!sinLineas) lineas(g, li, linea);
  luzEn(g, luz, w, h);
};
const lineas = (g, li, linea) => {
  g.save(); g.strokeStyle = li; g.lineWidth = linea; g.globalAlpha = .92; g.lineJoin = 'round';
  g.strokeRect(F.x, F.y, F.w, F.h);
  g.beginPath(); g.moveTo(0, F.y); g.lineTo(0, F.y + F.h); g.stroke(); bola(g, 0, 0, 66); g.stroke(); bola(g, 0, 0, linea * 1.6); g.fillStyle = li; g.fill();
  for (const s of [-1, 1]) {
    const x = s * 400; g.beginPath(); g.arc(x, 0, 116, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); g.stroke();
    g.save(); g.lineWidth = 1; g.globalAlpha = .34; g.beginPath(); for (let i = 0; i <= 4; i++) { g.moveTo(x + s * i * 9, -F.arco); g.lineTo(x + s * i * 9, F.arco); } for (let i = 0; i <= 15; i++) { g.moveTo(x, -F.arco + i * F.arco * 2 / 15); g.lineTo(x + s * 36, -F.arco + i * F.arco * 2 / 15); } g.stroke(); g.restore();
    g.beginPath(); g.moveTo(x, -F.arco); g.lineTo(x + s * 36, -F.arco); g.lineTo(x + s * 36, F.arco); g.lineTo(x, F.arco); g.stroke();
  }
  g.restore();
};

/* ── La cancha jugable ── */
const cv = $('#cancha'), g = cv.getContext('2d'), base = crear('canvas');
let W = 0, H = 0, k = 1, dpr = 1;
const nuevo = (x, y, m, f) => ({ x, y, vx: 0, vy: 0, m, f });
let llego = false, yo, ri, pe, goles = [0, 0], fiesta = 0, giro = 0, estela = [], papel = [], gotas = [], raton = null, patea = false, visto = true, sigue = false, ultimo = 0, resto = 0, toque = -1e9, reloj = 0;
const tecla = {};
let quieta = 0, cinta = [], rep = null, repPide = false, corte = null;
const saque = () => { yo = nuevo(-170, 0, 1, .94); ri = nuevo(190, 0, 1, .94); pe = nuevo(0, 0, .45, .988); estela = []; cinta = []; };
saque();
const choque = (a, b, ra, rb, reb) => {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01, s = ra + rb - d; if (s <= 0) return;
  const nx = dx / d, ny = dy / d, t = a.m + b.m; a.x -= nx * s * b.m / t; a.y -= ny * s * b.m / t; b.x += nx * s * a.m / t; b.y += ny * s * a.m / t;
  const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (v > 0) return; const j = -(1 + reb) * v / (1 / a.m + 1 / b.m);
  a.vx -= j * nx / a.m; a.vy -= j * ny / a.m; b.vx += j * nx / b.m; b.vy += j * ny / b.m;
};
const patada = (d) => { const dx = pe.x - d.x, dy = pe.y - d.y, l = Math.hypot(dx, dy) || .01; if (l < cfg.rf + cfg.rp + 8) { pe.vx += dx / l * 6.6; pe.vy += dy / l * 6.6; return true; } };
const empujar = (d, ax, ay, f) => { const l = Math.hypot(ax, ay); if (l > .01) { d.vx += ax / l * f; d.vy += ay / l * f; } };
const paso = () => {
  if (rep) { /* la repetición va a la mitad de velocidad */
    rep.i += .5; const f = rep.f[Math.floor(rep.i)]; if (!f) { rep = null; saque(); return; }
    [yo.x, yo.y, ri.x, ri.y, pe.x, pe.y, giro] = f; if (rep.i % 1 === 0) { estela.push([pe.x, pe.y]); if (estela.length > 16) estela.shift(); } return;
  }
  if (fiesta > 0 && --fiesta === 0) { if (repPide) { rep = { i: 0, f: cinta }; estela = []; repPide = false; return; } saque(); }
  const ax = (tecla.ArrowRight ? 1 : 0) - (tecla.ArrowLeft ? 1 : 0), ay = (tecla.ArrowDown ? 1 : 0) - (tecla.ArrowUp ? 1 : 0);
  if (!ax && !ay && raton) { const x = raton.x - yo.x, y = raton.y - yo.y; empujar(yo, x, y, .21 * Math.min(1, Math.hypot(x, y) / 26)); } else empujar(yo, ax, ay, .21);
  if (patea && patada(yo)) patea = false;
  const bx = pe.x + 18, by = pe.y * 1.08, atras = ri.x > pe.x + 6; /* el rival busca quedar del lado de su arco */
  empujar(ri, (atras ? pe.x - 6 : bx + 30) - ri.x, (atras ? by : by + (pe.y > 0 ? -36 : 36)) - ri.y, .098);
  if (atras && Math.abs(ri.y - pe.y) < 14 && Math.random() < .015) patada(ri);
  for (const d of [yo, ri, pe]) { d.x += d.vx; d.y += d.vy; d.vx *= d.f; d.vy *= d.f; }
  choque(yo, ri, cfg.rf, cfg.rf, .3); choque(yo, pe, cfg.rf, cfg.rp, .5); choque(ri, pe, cfg.rf, cfg.rp, .5);
  for (const d of [yo, ri]) { d.x = Math.max(-455, Math.min(455, d.x)); d.y = Math.max(-205, Math.min(205, d.y)); }
  const r = cfg.rp, enArco = Math.abs(pe.y) < F.arco - r * .4;
  if (pe.y < F.y + r) { pe.y = F.y + r; pe.vy = Math.abs(pe.vy) * .6; } if (pe.y > -F.y - r) { pe.y = -F.y - r; pe.vy = -Math.abs(pe.vy) * .6; }
  if (Math.abs(pe.x) > 400 - r) { const s = Math.sign(pe.x); if (!enArco && !fiesta) { pe.x = s * (400 - r); pe.vx *= -.6; } pe.x = s * Math.min(434 - r, Math.abs(pe.x)); }
  if (!fiesta && Math.abs(pe.x) > 400 + r) {
    const mio = pe.x > 0; goles[mio ? 0 : 1]++; fiesta = 105; repPide = mio && !calmo.matches; sacude = mio && !calmo.matches ? 16 : 0; $('#goles').textContent = `${goles[0]} a ${goles[1]}`;
    const c = mio ? [cfg.color, '#F4F0FA', '#F2B33D'] : ['#8C84A0', '#4A4358'];
    if (!calmo.matches) for (let i = 0; i < 90; i++) { const a = Math.random() * T, v = 2 + Math.random() * 9; papel.push({ x: pe.x, y: pe.y, vx: Math.cos(a) * v - pe.x / 80, vy: Math.sin(a) * v, a, va: Math.random() * .4 - .2, c: c[i % c.length], t: 60 + Math.random() * 50, s: 4 + Math.random() * 6 }); }
  }
  if (Math.abs(pe.vx) + Math.abs(pe.vy) < .25 && !fiesta) { if (++quieta > 210) { pe.vx -= Math.sign(pe.x || 1) * 3.2; pe.vy -= Math.sign(pe.y || 1) * 2.4; quieta = 0; } } else quieta = 0;
  giro += pe.vx * .06; estela.push([pe.x, pe.y]); if (estela.length > 16) estela.shift();
  if (fiesta === 0 || fiesta > 80) { cinta.push([yo.x, yo.y, ri.x, ri.y, pe.x, pe.y, giro]); if (cinta.length > 130) cinta.shift(); }
};
let sacude = 0;
/* ── Entrada: primero se marcan las líneas, después caen las fichas ── */
let entra = calmo.matches || location.hash.startsWith('#look-') ? 1 : 0; const pelado = crear('canvas'), t00 = performance.now();
const suave = (t) => 1 - (1 - t) ** 3, tramo = (a, b) => Math.max(0, Math.min(1, (entra - a) / (b - a)));
const salto = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2);
const trazo = (largo, p, camino) => { if (p <= 0) return; g.setLineDash([largo * p, largo]); g.beginPath(); camino(); g.stroke(); if (p < 1) return; g.setLineDash([]); };
const pintarEntrada = () => {
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(pelado, 0, 0); g.setTransform(dpr * k, 0, 0, dpr * k, dpr * W / 2, dpr * H / 2);
  g.save(); g.strokeStyle = CANCHAS[cfg.cancha][3]; g.lineWidth = cfg.linea; g.lineCap = 'round'; g.shadowColor = cfg.color; g.shadowBlur = 18 * (1 - tramo(.5, .8));
  const a = suave(tramo(0, .42)), b = suave(tramo(.12, .5)), c = suave(tramo(.24, .62));
  for (const s of [-1, 1]) trazo(1156, a, () => { g.moveTo(0, s * 178); g.lineTo(s * 400, s * 178); g.lineTo(s * 400, -s * 178); g.lineTo(0, -s * 178); });
  for (const s of [-1, 1]) trazo(178, b, () => { g.moveTo(0, 0); g.lineTo(0, s * 178); }); trazo(66 * T, b, () => g.arc(0, 0, 66, -Math.PI / 2, T * .75));
  for (const s of [-1, 1]) { trazo(116 * Math.PI, c, () => g.arc(s * 400, 0, 116, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2)); trazo(208, c, () => { g.moveTo(s * 400, -68); g.lineTo(s * 436, -68); g.lineTo(s * 436, 68); g.lineTo(s * 400, 68); }); }
  g.restore();
  const f = tramo(.62, .78); if (f > 0) { g.save(); g.globalAlpha = f; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0); g.restore(); }
  [[yo, .56, (z) => { aro(g, yo.x, yo.y, cfg.rf * z, cfg.aro, cfg.color, reloj); ficha(g, yo.x, yo.y, cfg.rf * z, cfg.ficha, cfg.color, cfg.cara); }], [ri, .64, (z) => ficha(g, ri.x, ri.y, cfg.rf * z, cfg.ficha, '#5B5468', '')], [pe, .74, (z) => pelota(g, pe.x, pe.y, cfg.rp * z, cfg.pelota, 0)]].forEach(([d, ini, dib]) => { const p = tramo(ini, ini + .24); if (p > 0) { const alt = (1 - suave(p)) * 90; g.fillStyle = `rgba(0,0,0,${.34 * p})`; bola(g, d.x + 5, d.y + 7, 16 * p); g.fill(); g.save(); g.translate(0, -alt); g.globalAlpha = Math.min(1, p * 3); dib(Math.max(.01, salto(p))); g.restore(); } });
  g.save(); g.globalAlpha = tramo(.5, 1); climaDibujo(g, gotas, cfg.clima); g.restore();
};
/* ── Nieve que se junta: las fichas y la pelota dejan huella ── */
const manto = crear('canvas'), huella = crear('canvas'), junta = crear('canvas'); let mk = 1, pasoN = 0, nevada = calmo.matches ? 1 : 0;
const hacerManto = () => {
  mk = Math.min(1, 900 / W); for (const c of [manto, huella, junta]) { c.width = Math.round(W * mk); c.height = Math.round(H * mk); }
  const m = manto.getContext('2d'), w = manto.width, h = manto.height; let s = 11; const az = () => (s = (s * 16807) % 2147483647) / 2147483647;
  m.fillStyle = 'rgba(232,236,255,.13)'; m.fillRect(0, 0, w, h);
  for (let i = 0; i < 130; i++) { const x = az() * w, y = az() * h, borde = Math.max(Math.abs(y / h - .5), Math.abs(x / w - .5)) * 2, r = 20 + az() * 70; m.fillStyle = rad(m, x, y, r, [[0, `rgba(236,240,255,${.02 + borde * .06})`], [1, 'rgba(236,240,255,0)']]); m.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < w * h / 26; i++) { const v = az(); m.fillStyle = `rgba(255,255,255,${.05 + v * v * .42})`; const z = .6 + az() * 1.5; m.fillRect(az() * w, az() * h, z, z); }
};
const pisar = () => {
  const q = huella.getContext('2d'), z = k * mk; q.setTransform(z, 0, 0, z, huella.width / 2, huella.height / 2); q.lineCap = 'round'; q.strokeStyle = '#000';
  for (const [d, r] of [[yo, cfg.rf], [ri, cfg.rf], [pe, cfg.rp * .8]]) { if (Math.abs(d.vx) + Math.abs(d.vy) < .06) continue; q.globalAlpha = .55; q.lineWidth = r * 1.7; q.beginPath(); q.moveTo(d.x - d.vx, d.y - d.vy); q.lineTo(d.x + .01, d.y); q.stroke(); }
  q.globalAlpha = 1; if (++pasoN % 8 === 0) { q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'destination-out'; q.fillStyle = 'rgba(0,0,0,.035)'; q.fillRect(0, 0, huella.width, huella.height); q.globalCompositeOperation = 'source-over'; }
};
const ponerManto = () => { const j = junta.getContext('2d'); j.globalCompositeOperation = 'copy'; j.drawImage(manto, 0, 0); j.globalCompositeOperation = 'destination-out'; j.drawImage(huella, 0, 0); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = nevada; g.drawImage(junta, 0, 0, cv.width, cv.height); g.restore(); };
const climaPaso = () => {
  const n = { lluvia: 130, nieve: 150, luciernagas: 34, brasas: 46, hojas: 26 }[cfg.clima] || 0, w = W / k, h = H / k;
  while (gotas.length < n) gotas.push({ x: (Math.random() - .5) * w, y: (Math.random() - .5) * h, z: .4 + Math.random() * .6, f: Math.random() * T });
  gotas.length = n;
  for (const p of gotas) {
    p.f += .03;
    if (cfg.clima === 'lluvia') { p.x -= 2.6 * p.z; p.y += 15 * p.z; } if (cfg.clima === 'nieve') { p.ix = (p.ix || 0) * .95; p.iy = (p.iy || 0) * .95; for (const d of [yo, pe]) { const dx = p.x - d.x, dy = p.y - d.y, q = dx * dx + dy * dy, v = Math.abs(d.vx) + Math.abs(d.vy); if (q < 5200 && v > .8) { const e = (1 - q / 5200) * Math.min(1.2, v * .11), l = Math.sqrt(q) || 1; p.ix += dx / l * e + d.vx * .03; p.iy += dy / l * e + d.vy * .03; } } p.x += Math.sin(p.f * .6 + p.z * 9) * .5 + .35 * p.z + p.ix; p.y += (.5 + 1.25 * p.z) + p.iy; }
    if (cfg.clima === 'luciernagas') { p.x += Math.cos(p.f * .7 + p.z * 9) * .5; p.y += Math.sin(p.f * .5) * .4; } if (cfg.clima === 'brasas') { p.x += Math.sin(p.f) * .7 + .4; p.y -= 1.3 * p.z; } if (cfg.clima === 'hojas') { p.x += 1.1 + Math.sin(p.f) * 1.3; p.y += .9 * p.z; }
    if (p.y > h / 2 + 12) p.y = -h / 2 - 10; if (p.y < -h / 2 - 12) p.y = h / 2 + 10; if (p.x > w / 2 + 12) p.x = -w / 2 - 10; if (p.x < -w / 2 - 12) p.x = w / 2 + 10;
  }
};
const brillo = {};
const brilloDe = (c) => { if (!brillo[c]) { const s = crear('canvas', { width: 64, height: 64 }), q = s.getContext('2d'); q.fillStyle = rad(q, 32, 32, 32, [[0, '#fff'], [.09, '#fff'], [.16, c], [.4, c + '44'], [1, c + '00']]); q.fillRect(0, 0, 64, 64); brillo[c] = s; } return brillo[c]; };
let coposIm = null; const copo = () => { if (!coposIm) { coposIm = crear('canvas', { width: 48, height: 48 }); const q = coposIm.getContext('2d'); q.fillStyle = rad(q, 24, 24, 24, [[0, '#fff'], [.42, 'rgba(255,255,255,.95)'], [.7, 'rgba(255,255,255,.35)'], [1, 'rgba(255,255,255,0)']]); q.fillRect(0, 0, 48, 48); } return coposIm; };
const climaDibujo = (c, lista, tipo) => {
  c.save();
  if (tipo === 'lluvia') { c.strokeStyle = 'rgba(205,220,255,.4)'; c.lineWidth = 1.3; c.beginPath(); for (const p of lista) { c.moveTo(p.x, p.y); c.lineTo(p.x + 3 * p.z, p.y - 17 * p.z); } c.stroke(); }
  if (tipo === 'nieve') { const im = copo(); for (const p of lista) { const q = p.z > .93 ? 26 : 4 + 9 * p.z; c.globalAlpha = p.z > .93 ? .32 : .35 + .6 * p.z; c.drawImage(im, p.x - q / 2, p.y - q / 2, q, q); } }
  if (tipo === 'luciernagas' || tipo === 'brasas') { const im = brilloDe(tipo === 'brasas' ? '#FF7A2E' : '#D6F25C'); c.globalCompositeOperation = 'lighter'; for (const p of lista) { const v = .2 + .8 * Math.abs(Math.sin(p.f)), q = (tipo === 'brasas' ? 26 : 40) * p.z; c.globalAlpha = v; c.drawImage(im, p.x - q / 2, p.y - q / 2, q, q); } }
  if (tipo === 'hojas') for (const p of lista) { c.save(); c.translate(p.x, p.y); c.rotate(p.f); c.fillStyle = p.z > .7 ? '#D9822B' : '#B5532A'; c.beginPath(); c.ellipse(0, 0, 8 * p.z, 3.6 * p.z, 0, 0, T); c.fill(); c.restore(); }
  c.restore();
};
const sombra = (x, y, r) => { g.fillStyle = 'rgba(0,0,0,.34)'; g.beginPath(); g.ellipse(x + r * .28, y + r * .42, r * 1.05, r * .95, 0, 0, T); g.fill(); };
const pintar = () => {
  if (!W) return; if (entra < 1) { pintarEntrada(); return; } g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0);
  const sx = sacude > 0 ? (Math.random() - .5) * sacude * .5 : 0, sy = sacude > 0 ? (Math.random() - .5) * sacude * .5 : 0; if (sacude > 0) { sacude--; g.drawImage(base, sx * dpr, sy * dpr); }
  g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 + sx), dpr * (H / 2 + sy));
  if (cfg.clima === 'nieve') ponerManto();
  /* marcador en el piso */
  g.save(); g.globalAlpha = fiesta ? .3 : .1; g.fillStyle = CANCHAS[cfg.cancha][3]; g.font = '600 170px Unbounded,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(goles[0], -205, 10); g.fillText(goles[1], 205, 10); g.restore();
  const v = Math.hypot(pe.vx, pe.vy);
  if (v > 2) { g.save(); g.lineCap = 'round'; g.strokeStyle = cfg.pelota === 'neon' ? '#5CF2D6' : cfg.pelota === 'dorada' ? '#F0B93A' : '#fff'; for (let i = 1; i < estela.length; i++) { g.globalAlpha = i / estela.length * .4; g.lineWidth = cfg.rp * 1.7 * i / estela.length; g.beginPath(); g.moveTo(...estela[i - 1]); g.lineTo(...estela[i]); g.stroke(); } g.restore(); }
  sombra(ri.x, ri.y, cfg.rf); sombra(yo.x, yo.y, cfg.rf); sombra(pe.x, pe.y, cfg.rp);
  aro(g, yo.x, yo.y, cfg.rf, cfg.aro, cfg.color, reloj);
  ficha(g, ri.x, ri.y, cfg.rf, cfg.ficha, '#5B5468', ''); ficha(g, yo.x, yo.y, cfg.rf, cfg.ficha, cfg.color, cfg.cara);
  if (patea) { g.strokeStyle = '#fff'; g.lineWidth = 2.4; bola(g, yo.x, yo.y, cfg.rf + 3); g.stroke(); }
  pelota(g, pe.x, pe.y, cfg.rp, cfg.pelota, giro);
  g.fillStyle = 'rgba(255,255,255,.94)'; g.font = '500 13px Onest,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(cfg.nick, yo.x, yo.y - cfg.rf * (cfg.aro === 'corona' || cfg.aro === 'doble' ? 1.8 : 1.35) - 6); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText('rival', ri.x, ri.y - cfg.rf * 1.35 - 6);
  climaDibujo(g, gotas, cfg.clima);
  for (const p of papel) { g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = Math.min(1, p.t / 25); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .62); g.restore(); }
  if (fiesta && Math.abs(pe.x) > 390) { const mio = pe.x > 0, n = mio ? (/^(vos)?$/i.test(cfg.nick.trim()) ? '¡Golazo!' : `Gol de ${cfg.nick.trim()}`) : 'Gol del rival', to = 105, e = Math.min(1, (to - fiesta) / 9); g.save(); g.globalAlpha = Math.min(1, fiesta / 14) * e; g.fillStyle = '#fff'; g.font = '500 58px Unbounded,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const an = Math.min(1, 720 / g.measureText(n).width) * (1.12 - .12 * e); g.scale(an, an); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 26; g.fillText(n, 0, 0); g.restore(); }
  if (corte) { /* lo de antes se va por un tajo en diagonal */
    const u = 1 - (1 - corte.t) ** 3, inc = H * .47, x = -inc + u * (W + inc * 2); g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath(); g.moveTo(x + inc, 0); g.lineTo(W + inc * 2, 0); g.lineTo(W + inc * 2, H); g.lineTo(x - inc, H); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(corte.c, 0, 0); g.restore();
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); const an = 5 + 30 * Math.sin(Math.PI * Math.min(1, corte.t * 1.1)); g.fillStyle = cfg.color; g.beginPath(); g.moveTo(x + inc * 1.25, -H * .12); g.lineTo(x + an, H * .47); g.lineTo(x - inc * 1.25, H * 1.12); g.lineTo(x - an, H * .53); g.fill(); g.restore();
  }
  if (rep) { g.save(); g.fillStyle = '#fff'; g.font = '600 16px Onest,sans-serif'; g.textAlign = 'left'; g.globalAlpha = .9; g.fillText('Repetición', F.x + 16, F.y + 30); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(F.x + 16, F.y + 40, 90, 3); g.fillStyle = cfg.color; g.fillRect(F.x + 16, F.y + 40, 90 * rep.i / rep.f.length, 3); g.restore(); }
};
const cuadro = (t) => {
  if (!sigue) return;
  resto += Math.min(60, t - ultimo); ultimo = t;
  while (resto >= 1000 / 60) { /* si nadie juega, el partido espera; el clima no */
    if (t - toque < 4000 || Object.values(tecla).some(Boolean) || fiesta || rep) paso();
    if (entra < 1 && llego) entra = Math.min(1, entra + 1 / 118);
    climaPaso(); reloj += 1 / 60; if (cfg.clima === 'nieve' && entra >= 1) { nevada = Math.min(1, nevada + 1 / 420); if (!rep) pisar(); } else nevada = 0; if (corte && (corte.t += 1 / 34) >= 1) corte = null; papel = papel.filter((p) => { p.x += p.vx; p.y += p.vy; p.vx *= .95; p.vy = p.vy * .95 + .05; p.a += p.va; return --p.t > 0; }); resto -= 1000 / 60;
  }
  pintar(); revisar(); if (sigue) requestAnimationFrame(cuadro);
};
const revisar = () => {
  const juega = performance.now() - toque < 4500 || fiesta || rep || Object.values(tecla).some(Boolean);
  const va = visto && !document.hidden && (juega || entra < 1 || corte || papel.length || (!calmo.matches && cfg.clima !== 'nada'));
  if (va && !sigue) { sigue = true; ultimo = performance.now(); requestAnimationFrame(cuadro); } else if (!va) sigue = false;
};
const hacerBase = () => { if (!W) return; base.width = cv.width; base.height = cv.height; const b = base.getContext('2d'); b.setTransform(dpr * k, 0, 0, dpr * k, dpr * W / 2, dpr * H / 2); terreno(b, W / k + 2, H / k + 2, cfg.cancha, cfg.luz, cfg.linea); if (entra < 1) { pelado.width = cv.width; pelado.height = cv.height; const p = pelado.getContext('2d'); p.setTransform(dpr * k, 0, 0, dpr * k, dpr * W / 2, dpr * H / 2); terreno(p, W / k + 2, H / k + 2, cfg.cancha, cfg.luz, cfg.linea, true); } };
const medir = () => { W = cv.clientWidth; H = cv.clientHeight; if (!W) return; dpr = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); k = Math.min(W / 900, H / 430); gotas = []; if (!calmo.matches) climaPaso(); hacerBase(); hacerManto(); pintar(); revisar(); };
const empezar = () => { toque = performance.now(); revisar(); };
const lugar = (e) => ({ x: (e.offsetX - W / 2) / k, y: (e.offsetY - H / 2) / k });
cv.addEventListener('pointermove', (e) => { raton = lugar(e); empezar(); });
cv.addEventListener('pointerdown', (e) => { if (rep) { rep = null; saque(); } raton = lugar(e); patea = true; empezar(); cv.focus({ preventScroll: true }); });
addEventListener('pointerup', (e) => { patea = false; if (e.pointerType === 'touch') raton = null; });
cv.addEventListener('pointerleave', () => { raton = null; });
const DE = { w: 'ArrowUp', a: 'ArrowLeft', s: 'ArrowDown', d: 'ArrowRight' };
cv.addEventListener('keydown', (e) => { const q = DE[e.key.toLowerCase()] || e.key; if (q.startsWith('Arrow')) { tecla[q] = true; raton = null; } else if (e.key === ' ' || e.key.toLowerCase() === 'x') patea = true; else return; e.preventDefault(); empezar(); });
addEventListener('keyup', (e) => { const q = DE[e.key.toLowerCase()] || e.key; if (q in tecla) tecla[q] = false; if (e.key === ' ' || e.key.toLowerCase() === 'x') patea = false; });
cv.addEventListener('blur', () => { for (const q in tecla) tecla[q] = false; patea = false; });
const ojoCancha = new IntersectionObserver((l) => { const u = l[l.length - 1]; visto = u.isIntersecting; if (u.intersectionRatio > .3) llego = true; if (!visto && document.activeElement === cv) cv.blur(); revisar(); }, { threshold: [0, .35, .7] }); ojoCancha.observe(cv);
const reglaCancha = new ResizeObserver(medir); reglaCancha.observe(cv);

/* ── La mesa de opciones ── */
const muestra = (dib) => { const c = crear('canvas', { width: 208, height: 144 }), q = c.getContext('2d'); q.translate(104, 72); dib(q); return c; };
const piso = (q, cancha = cfg.cancha, luz = 'nada') => { q.save(); q.scale(.42, .42); terreno(q, 500, 345, cancha, luz, 5); q.restore(); };
const azarGotas = (n) => { let a = 31; const z = () => (a = (a * 16807) % 2147483647) / 2147483647; z(); return Array.from({ length: n }, () => ({ x: z() * 208 - 104, y: z() * 144 - 72, z: .4 + z() * .5, f: z() * T })); };
const PES = {
  Cancha: ['cancha', CANCHAS, (id) => muestra((q) => piso(q, id))],
  Luz: ['luz', LUCES, (id) => muestra((q) => { q.scale(.23, .33); terreno(q, 906, 438, cfg.cancha, id, 6); })],
  Clima: ['clima', CLIMAS, (id) => muestra((q) => { piso(q); q.fillStyle = 'rgba(8,5,16,.45)'; q.fillRect(-104, -72, 208, 144); climaDibujo(q, azarGotas({ lluvia: 34, nieve: 26 }[id] || 13), id); })],
  Fichas: ['ficha', FICHAS, (id) => muestra((q) => { piso(q); ficha(q, 0, 0, 44, id, cfg.color, ''); })],
  Pelota: ['pelota', PELOTAS, (id) => muestra((q) => { piso(q); pelota(q, 0, 0, 38, id, .3); })],
};
let pes = 'Cancha';
const cortar = () => { if (calmo.matches || !W || !visto) return; const c = crear('canvas', { width: cv.width, height: cv.height }); c.getContext('2d').drawImage(cv, 0, 0); corte = { c, t: 0 }; };
const cambio = () => { cortar(); hacerBase(); pintar(); grandeYa(); revisar(); };
const relleno = (i) => i.style.setProperty('--v', `${(i.value - i.min) / (i.max - i.min) * 100}%`);
const mesa = () => {
  const op = $('#op'); op.replaceChildren(); op.scrollLeft = 0;
  document.querySelectorAll('#pes [role=tab]').forEach((b) => b.setAttribute('aria-selected', b.textContent === pes));
  if (pes === 'Medidas') {
    for (const [q, n, a, b, s] of [['rf', 'Tamaño de las fichas', 11, 25, 1], ['rp', 'Tamaño de la pelota', 6, 17, 1], ['linea', 'Grosor de las líneas', 1, 8, .5]]) {
      const l = crear('label', { textContent: n }), i = crear('input', { type: 'range', min: a, max: b, step: s, value: cfg[q] }); relleno(i);
      i.oninput = () => { cfg[q] = +i.value; relleno(i); if (q === 'linea') hacerBase(); pintar(); compararLuego(); }; l.append(i); op.append(l);
    }
    const b = crear('button', { type: 'button', className: 'palanca', textContent: 'Vista 3D' }); b.setAttribute('aria-pressed', cfg.tres);
    b.onclick = () => { cfg.tres = !cfg.tres; cv.classList.toggle('tres', cfg.tres); b.setAttribute('aria-pressed', cfg.tres); }; op.append(b); return;
  }
  const [q, lista, ver] = PES[pes];
  for (const id in lista) {
    const b = crear('button', { type: 'button' }); b.append(ver(id), Array.isArray(lista[id]) ? lista[id][0] : lista[id]); b.setAttribute('aria-pressed', cfg[q] === id);
    b.onclick = () => { cfg[q] = id; if (q === 'clima') { gotas = []; if (!calmo.matches) climaPaso(); } [...op.children].forEach((x) => x.setAttribute('aria-pressed', x === b)); cambio(); }; op.append(b);
  }
};
for (const n of [...Object.keys(PES), 'Medidas']) { const b = crear('button', { type: 'button', textContent: n }); b.setAttribute('role', 'tab'); b.onclick = () => { pes = n; mesa(); }; $('#pes').append(b); }
/* ── Diseño para pasar por link: #look-… con el número de cada opción ── */
const orden = [['cancha', CANCHAS], ['luz', LUCES], ['clima', CLIMAS], ['ficha', FICHAS], ['pelota', PELOTAS], ['aro', AROS]];
const aHex = (t) => [...new TextEncoder().encode(t)].map((b) => b.toString(16).padStart(2, '0')).join('') || '0';
const deHex = (t) => { try { return t === '0' ? '' : new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(t.match(/../g) || [], (x) => parseInt(x, 16))); } catch { return ''; } };
const escribirLook = () => 'look-' + [...orden.map(([q, l]) => Object.keys(l).indexOf(cfg[q])), COLORES.indexOf(cfg.color), cfg.rf, cfg.rp, Math.round(cfg.linea * 2), +cfg.tres, aHex(cfg.nick), aHex(cfg.cara)].join('-');
const leerLook = () => {
  const p = location.hash.replace(/^#look-/, '').split('-'); if (!location.hash.startsWith('#look-') || p.length !== 13) return;
  orden.forEach(([q, l], i) => { const c = Object.keys(l)[+p[i]]; if (c) cfg[q] = c; }); cfg.color = COLORES[+p[6]] || cfg.color;
  const n = (x, a, b, d) => (Number.isFinite(+x) ? Math.max(a, Math.min(b, +x)) : d); cfg.rf = n(p[7], 11, 25, 17); cfg.rp = n(p[8], 6, 17, 10); cfg.linea = n(p[9], 2, 16, 6) / 2; cfg.tres = p[10] === '1'; cfg.nick = deHex(p[11]).slice(0, 14); cfg.cara = deHex(p[12]).slice(0, 2);
  cv.classList.toggle('tres', cfg.tres); $('#nick').value = cfg.nick; $('#cara').value = cfg.cara;
};
{ const boton = (t, f) => { const b = crear('button', { type: 'button', textContent: t }); b.onclick = () => f(b); $('#acc').append(b); return b; }, uno = (o) => { const l = Object.keys(o).filter((x) => x !== 'nada'); return l[Math.floor(Math.random() * l.length)]; };
  boton('Sorprendeme', () => { Object.assign(cfg, { cancha: uno(CANCHAS), luz: uno(LUCES), clima: uno(CLIMAS), ficha: uno(FICHAS), pelota: uno(PELOTAS), aro: uno(AROS), color: COLORES[Math.floor(Math.random() * COLORES.length)] }); gotas = []; if (!calmo.matches) climaPaso(); mesa(); tiras(); cambio(); });
  boton('Copiar mi diseño', async (b) => { try { await navigator.clipboard.writeText(`https://jo1se0.github.io/TLAPP/#${escribirLook()}`); b.textContent = 'Link copiado'; } catch { b.textContent = 'No se pudo copiar'; } setTimeout(() => { b.textContent = 'Copiar mi diseño'; }, 2200); }); }

/* ── Tu ficha de cerca ── */
const gr = $('#grande'), G = gr.getContext('2d'); let grVisto = false, grCorre = false, inc = [0, 0], incv = [0, 0];
const grandeYa = (solo) => {
  if (solo !== true) compararLuego();
  const s = gr.clientWidth, d = Math.min(2, devicePixelRatio || 1); if (!s) return; const h = gr.clientHeight, l = Math.min(s, h);
  if (gr.width !== Math.round(s * d) || gr.height !== Math.round(h * d)) { gr.width = Math.round(s * d); gr.height = Math.round(h * d); }
  G.setTransform(d, 0, 0, d, d * s / 2, d * h / 2); G.clearRect(-s, -h, s * 2, h * 2);
  G.save(); bola(G, 0, 0, l * .49); G.clip(); G.save(); G.scale(l / 330, l / 330); terreno(G, 340, 340, cfg.cancha, cfg.luz === 'foco' ? 'nada' : cfg.luz, cfg.linea); G.restore(); G.restore();
  const x = inc[0] * l * .035, y = inc[1] * l * .035 + l * .03, r = l * .2;
  G.fillStyle = 'rgba(0,0,0,.36)'; G.beginPath(); G.ellipse(x * -.6 + r * .16, y + r * .34, r * 1.04, r * .98, 0, 0, T); G.fill();
  aro(G, x, y, r, cfg.aro, cfg.color, reloj2); ficha(G, x, y, r, cfg.ficha, cfg.color, cfg.cara);
  G.fillStyle = '#fff'; G.font = `600 ${l * .062}px Onest,sans-serif`; G.textAlign = 'center'; G.textBaseline = 'alphabetic'; G.fillText(cfg.nick, x, y - r * 1.75);
};
let reloj2 = 0;
const grLoop = () => { grCorre = false; if (!grVisto || document.hidden) return; inc = inc.map((v, i) => v + (incv[i] - v) * .1); reloj2 += 1 / 60; grandeYa(true); const mueve = Math.abs(inc[0] - incv[0]) + Math.abs(inc[1] - incv[1]) > .002 || (!calmo.matches && ['punteado', 'corona'].includes(cfg.aro)); if (mueve) { grCorre = true; requestAnimationFrame(grLoop); } };
const grMover = () => { if (!grCorre) { grCorre = true; requestAnimationFrame(grLoop); } };
$('#ficha').addEventListener('pointermove', (e) => { if (calmo.matches) return; const b = gr.getBoundingClientRect(); incv = [Math.max(-1, Math.min(1, (e.clientX - b.left - b.width / 2) / 400)), Math.max(-1, Math.min(1, (e.clientY - b.top - b.height / 2) / 400))]; grMover(); });
const ojoGrande = new IntersectionObserver((l) => { grVisto = l[l.length - 1].isIntersecting; if (grVisto) grMover(); }); ojoGrande.observe(gr);
const reglaGrande = new ResizeObserver(() => grandeYa(true)); reglaGrande.observe(gr);
$('#nick').addEventListener('input', (e) => { cfg.nick = e.target.value; grandeYa(); pintar(); });
$('#cara').addEventListener('input', (e) => { cfg.cara = e.target.value; grandeYa(); pintar(); });
const tiras = () => {
  $('#tcolor').replaceChildren(...COLORES.map((c, i) => { const b = crear('button', { type: 'button', className: 'c' }); b.style.background = c; b.setAttribute('aria-label', ['Violeta', 'Rojo', 'Azul', 'Verde', 'Dorado', 'Rosa', 'Blanco'][i]); b.setAttribute('aria-pressed', cfg.color === c); b.onclick = () => { cfg.color = c; tiras(); if (pes === 'Fichas') mesa(); pintar(); grandeYa(); }; return b; }));
  $('#taro').replaceChildren(...Object.entries(AROS).map(([id, n]) => { const b = crear('button', { type: 'button', className: 't', textContent: n }); b.setAttribute('aria-pressed', cfg.aro === id); b.onclick = () => { cfg.aro = id; tiras(); pintar(); grandeYa(); grMover(); }; return b; }));
};

/* ── De como viene a como lo ves vos: un tajo que se arrastra ── */
const co = $('#compara'), C = co.getContext('2d'); let coX = .46, coMano = false, coLados = null;
const JUGADA = [[-250, -70, 0], [-90, 70, 0], [40, -96, 0], [150, 34, 1], [265, -40, 1], [342, 40, 1]], BOLA = [92, 4];
CANCHAS.original = ['Como viene', '#718C5A', '#718C5A', '#C7E6BD'];
const lado = (mio, w, h, d, esc) => {
  const c = crear('canvas', { width: Math.round(w * d), height: Math.round(h * d) }), q = c.getContext('2d'); q.setTransform(d * esc, 0, 0, d * esc, d * w / 2, d * h / 2);
  terreno(q, w / esc + 2, h / esc + 2, mio ? cfg.cancha : 'original', mio ? cfg.luz : 'nada', mio ? cfg.linea : 3);
  const rf = mio ? cfg.rf : 15, rp = mio ? cfg.rp : 10;
  if (mio) { q.save(); q.lineCap = 'round'; q.strokeStyle = '#fff'; for (let i = 1; i < 16; i++) { q.globalAlpha = i / 16 * .4; q.lineWidth = rp * 1.7 * i / 16; q.beginPath(); q.moveTo(BOLA[0] - (17 - i) * 7, BOLA[1] - (17 - i) * 4.6); q.lineTo(BOLA[0] - (16 - i) * 7, BOLA[1] - (16 - i) * 4.6); q.stroke(); } q.restore(); }
  JUGADA.forEach(([x, y, e], i) => { const yoSoy = i === 2; if (mio) { q.fillStyle = 'rgba(0,0,0,.34)'; q.beginPath(); q.ellipse(x + rf * .28, y + rf * .42, rf * 1.05, rf * .95, 0, 0, T); q.fill(); if (yoSoy) aro(q, x, y, rf, cfg.aro, cfg.color, 1); } ficha(q, x, y, rf, mio ? cfg.ficha : 'nada', mio ? (yoSoy ? cfg.color : e ? '#5B5468' : mezclaHex(cfg.color)) : e ? '#5689E5' : '#E56E56', yoSoy ? cfg.cara : String(i + 2)); });
  pelota(q, ...BOLA, rp, mio ? cfg.pelota : 'nada', .4);
  q.fillStyle = '#fff'; q.font = '500 13px Onest,sans-serif'; q.textAlign = 'center'; q.fillText(cfg.nick, JUGADA[2][0], JUGADA[2][1] - rf * 1.8 - 5);
  if (mio) climaDibujo(q, (() => { let a = 77; const z = () => (a = (a * 16807) % 2147483647) / 2147483647; z(); return Array.from({ length: { lluvia: 130, nieve: 110 }[cfg.clima] || 44 }, () => ({ x: (z() - .5) * w / esc, y: (z() - .5) * h / esc, z: .4 + z() * .6, f: z() * T })); })(), cfg.clima);
  return c;
};
const mezclaHex = (c) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * .62).toString(16).padStart(2, '0')).join('');
const comparar = (nuevo) => {
  const w = co.clientWidth, h = co.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return;
  if (co.width !== Math.round(w * d) || co.height !== Math.round(h * d)) { co.width = Math.round(w * d); co.height = Math.round(h * d); nuevo = true; }
  if (nuevo || !coLados) { const e = Math.max(Math.min(w / 860, h / 400), .1); coLados = [lado(false, w, h, d, e), lado(true, w, h, d, e)]; }
  const x = coX * w, inc = h * .24; C.setTransform(1, 0, 0, 1, 0, 0); C.drawImage(coLados[0], 0, 0); C.setTransform(d, 0, 0, d, 0, 0);
  C.save(); C.beginPath(); C.moveTo(x + inc, 0); C.lineTo(w + h, 0); C.lineTo(w + h, h); C.lineTo(x - inc, h); C.clip(); C.setTransform(1, 0, 0, 1, 0, 0); C.drawImage(coLados[1], 0, 0); C.restore();
  C.fillStyle = cfg.color; C.beginPath(); C.moveTo(x + inc * 1.12, -h * .06); C.lineTo(x + 8, h * .485); C.lineTo(x - inc * 1.12, h * 1.06); C.lineTo(x - 8, h * .515); C.fill();
  C.fillStyle = '#fff'; bola(C, x, h / 2, 25); C.fill(); C.fillStyle = '#0D0B12'; for (const s of [-1, 1]) { C.beginPath(); C.moveTo(x + s * 15, h / 2); C.lineTo(x + s * 6, h / 2 - 6); C.lineTo(x + s * 6, h / 2 + 6); C.fill(); }
};
{ const poner = (v) => { coMano = true; coX = Math.max(.04, Math.min(.96, v)); co.setAttribute('aria-valuenow', Math.round(coX * 100)); comparar(); }; let ag = false;
  co.addEventListener('pointerdown', (e) => { ag = true; co.setPointerCapture(e.pointerId); poner(e.offsetX / co.clientWidth); }); co.addEventListener('pointermove', (e) => { if (ag) poner(e.offsetX / co.clientWidth); }); for (const ev of ['pointerup', 'pointercancel']) co.addEventListener(ev, () => { ag = false; });
  co.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); poner(coX + (e.key === 'ArrowLeft' ? -.04 : .04)); } }); }
let coPide = 0; const compararLuego = () => { if (!coPide) coPide = requestAnimationFrame(() => { coPide = 0; comparar(true); }); };
const reglaCo = new ResizeObserver(() => comparar(true)); reglaCo.observe(co);

/* ── Cuadro por cuadro ── */
const ar = $('#arco'), A = ar.getContext('2d'), sl = $('#fps'); let arVisto = false, arCorre = 0, arT = .55;
const curva = (u, w, h, r) => { const n = 3, x = r + u * (w - r * 2), f = (u * n) % 1, i = Math.floor(u * n), alto = (h - r * 2.4) * [1, .72, .5][Math.min(2, i)]; return [x, h - r * 1.2 - 4 * f * (1 - f) * alto]; };
const arcoYa = () => {
  const w = ar.clientWidth, h = ar.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return;
  if (ar.width !== Math.round(w * d) || ar.height !== Math.round(h * d)) { ar.width = Math.round(w * d); ar.height = Math.round(h * d); }
  A.setTransform(d, 0, 0, d, 0, 0); A.clearRect(0, 0, w, h); const fps = +sl.value, r = Math.max(15, h * .075), n = Math.round(fps * .7), col = getComputedStyle(document.documentElement).getPropertyValue('--a').trim();
  const act = Math.floor(arT * n);
  for (let i = 0; i <= n; i++) { const [x, y] = curva(i / n, w, h, r), cerca = act - i; A.globalAlpha = cerca >= 0 && cerca < n * .3 ? .1 + .5 * (1 - cerca / (n * .3)) : .3; A.fillStyle = col; bola(A, x, y, cerca >= 0 && cerca < n * .3 ? r * .82 : r * .2); A.fill(); }
  A.globalAlpha = 1; const [x, y] = curva(act / n, w, h, r); pelota(A, x, y, r, cfg.pelota, act / n * 9);
};
let arU = 0; const arLoop = (t) => { arCorre = 0; if (!arVisto || document.hidden) return; arT = (arT + Math.min(.05, (t - arU) / 1000) / 3.4) % 1; arU = t; arcoYa(); if (!calmo.matches) arCorre = requestAnimationFrame(arLoop); };
const arVa = () => { if (arVisto && !arCorre && !calmo.matches) { arU = performance.now(); arCorre = requestAnimationFrame(arLoop); } };
sl.addEventListener('input', () => { $('#nfps').textContent = `${sl.value} FPS`; relleno(sl); arcoYa(); }); relleno(sl);
let demo = calmo.matches; for (const ev of ['pointerdown', 'keydown']) sl.addEventListener(ev, () => { demo = true; demoVa = 0; });
let demoVa = 0; const demoFps = (t) => { if (!demoVa) return; const u = Math.min(1, (t - demoVa) / 2600), e = u < .5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2; sl.value = 25 + 155 * e; $('#nfps').textContent = `${sl.value} FPS`; relleno(sl); if (u < 1) requestAnimationFrame(demoFps); else demoVa = 0; };
const ojoArco = new IntersectionObserver((l) => { arVisto = l[l.length - 1].isIntersecting; arVa(); if (l[l.length - 1].intersectionRatio > .6 && !demo) { demo = true; demoVa = performance.now(); requestAnimationFrame(demoFps); } }, { threshold: [0, .65] }); ojoArco.observe(ar);
const reglaArco = new ResizeObserver(arcoYa); reglaArco.observe(ar);

/* ── Cartel de teclas ── */
{ const te = $('#teclado'), desde = {}, DEK = { arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd', ' ': 'x' }; let teVisto = false;
  const de = (q) => te.querySelector(`[data-k="${q}"]`);
  const baja = (q) => { const b = de(q); if (!b || desde[q]) return; desde[q] = performance.now(); b.classList.add('va'); };
  const sube = (q) => { const b = de(q); if (!b || !desde[q]) return; const ms = Math.round(performance.now() - desde[q]); desde[q] = 0; b.classList.remove('va'); $('#dura').textContent = `La ${q.toUpperCase()} estuvo apretada ${ms} milésimas.`; };
  const cual = (e) => { const q = (e.key || '').toLowerCase(); return DEK[q] || q; }, escribe = (e) => /^(INPUT|TEXTAREA)$/.test(e.target.tagName || '');
  addEventListener('keydown', (e) => { if (teVisto && !e.repeat && !escribe(e) && e.target !== cv) baja(cual(e)); }); addEventListener('keyup', (e) => sube(cual(e))); addEventListener('blur', () => Object.keys(desde).forEach(sube));
  te.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (!b) return; e.preventDefault(); b.setPointerCapture(e.pointerId); baja(b.dataset.k); });
  for (const ev of ['pointerup', 'pointercancel']) te.addEventListener(ev, (e) => { const b = e.target.closest('button'); if (b) sube(b.dataset.k); });
  let sola = calmo.matches, relojes = []; const basta = () => { relojes.forEach(clearTimeout); if (relojes.length) te.querySelectorAll('.va').forEach((b) => { if (!desde[b.dataset.k]) b.classList.remove('va'); }); relojes = []; };
  const muestraT = () => { sola = true; [['d', 0, 620], ['w', 330, 420], ['x', 700, 110], ['d', 960, 300], ['s', 1130, 460], ['x', 1520, 110], ['a', 1760, 300], ['x', 1900, 110]].forEach(([q, t, d]) => { relojes.push(setTimeout(() => de(q).classList.add('va'), 350 + t), setTimeout(() => { if (!desde[q]) de(q).classList.remove('va'); }, 350 + t + d)); }); };
  addEventListener('keydown', basta); te.addEventListener('pointerdown', basta, true);
  const ojoTeclas = new IntersectionObserver((l) => { teVisto = l[l.length - 1].isIntersecting; if (l[l.length - 1].intersectionRatio > .7 && !sola) muestraT(); }, { threshold: [0, .75] }); ojoTeclas.observe(te);
  const pinta = (c) => { te.style.setProperty('--t', c); [...$('#tcartel').children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === c)); };
  COLORES.forEach((c, i) => { const b = crear('button', { type: 'button', className: 'c' }); b.dataset.c = c; b.style.background = c; b.setAttribute('aria-label', ['Violeta', 'Rojo', 'Azul', 'Verde', 'Dorado', 'Rosa', 'Blanco'][i]); b.onclick = () => pinta(c); $('#tcartel').append(b); }); pinta(COLORES[0]);
}

/* ── Reflejos ── */
{ const b = $('#boton'), n = $('#rn'), d = $('#rd'); let est = 'fin', t0 = 0, id = 0, mejor = Infinity;
  const di = (c, x, y) => { b.className = c; n.textContent = x; d.textContent = y; };
  const tocar = () => {
    if (est === 'fin') { est = 'espera'; di('espera', 'Esperá…', 'Todavía no.'); id = setTimeout(() => { est = 'ya'; di('ya', '¡Pateá!', 'Ahora.'); requestAnimationFrame(() => { t0 = performance.now(); }); }, 1200 + Math.random() * 2600); }
    else if (est === 'espera') { clearTimeout(id); est = 'fin'; di('', 'Te adelantaste', 'Tocá para probar otra vez.'); }
    else { const ms = Math.max(1, Math.round(performance.now() - t0)); mejor = Math.min(mejor, ms); est = 'fin'; di('', `${ms} milésimas`, `${mejor < ms ? `Tu mejor marca es ${mejor}. ` : ''}A 60 FPS cada cuadro tarda 17 milésimas en salir. A 240 tarda 4. Eso no depende de tus manos. Tocá para probar otra vez.`); }
  };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.focus({ preventScroll: true }); tocar(); });
  b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter' || e.key.toLowerCase() === 'x') && !e.repeat) { e.preventDefault(); tocar(); } });
  b.addEventListener('click', (e) => { if (e.detail === 0 && e.isTrusted && !b.matches(':focus-visible')) tocar(); });
}

/* ── Temas ── */
const TEMAS = [['Haxtral', '#A566FF', '#0D0B12', '#17131F', '#2B2438', '#0D0B12'], ['Medianoche', '#4C8DFF', '#080C16', '#101728', '#1F2A44', '#080C16'], ['Esmeralda', '#1FC487', '#06100C', '#0D1C16', '#1A3329', '#06100C'], ['Carmesí', '#F2495C', '#120709', '#201013', '#3A1D22', '#120709'], ['Cyberpunk', '#F23BA5', '#0C0716', '#170F27', '#2C1E47', '#0C0716']];
const tema = (i) => {
  const [n, a, f, al, bo, so] = TEMAS[i], e = document.documentElement.style; [['--a', a], ['--fondo', f], ['--alto', al], ['--borde', bo], ['--sobre', so]].forEach(([q, v]) => e.setProperty(q, v));
  const fo = $('#foto'); let im = fo.querySelector(`[data-i="${i}"]`); const poner = () => fo.querySelectorAll('img').forEach((x) => x.classList.toggle('va', x === im));
  if (!im) { im = crear('img', { src: `app-${i}.webp`, alt: `La app con el tema ${n}`, width: 1360, height: 902 }); im.dataset.i = i; fo.append(im); im.decode().then(poner, poner); } else poner();
  document.querySelectorAll('#tt button').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); arcoYa();
};
TEMAS.forEach(([n, a], i) => { const b = crear('button', { type: 'button', title: n }); b.style.background = a; b.setAttribute('aria-label', n); b.onclick = () => { if (document.startViewTransition && !calmo.matches) document.startViewTransition(() => tema(i)); else tema(i); }; $('#tt').append(b); });

/* ── Versión y peso, si GitHub contesta ── */
fetch('https://api.github.com/repos/JO1SE0/TLAPP/releases/latest').then((r) => (r.ok ? r.json() : null)).then((r) => {
  const a = r && (r.assets || []).find((x) => x.name === 'Haxtral-Setup.exe') || r && (r.assets || []).find((x) => x.name === 'TL-App-Setup.exe');
  if (a) document.querySelectorAll('a.bajar').forEach((l) => { l.href = l.href.replace(/[^/]+$/, a.name); });
  if (a) $('#dato').textContent = `Versión ${String(r.tag_name).replace(/^v/, '')}, ${Math.round(a.size / 1048576)} MB. Windows 10 y 11 de 64 bits`;
}).catch(() => {});

/* ── El aire de toda la página: el clima elegido sigue cayendo atrás del texto ── */
const ai = $('#aire'), AI = ai.getContext('2d'); let copos = [], aiCorre = 0, aiU = 0, aiTipo = '', aiPaso = 0, vientoY = 0, ulY = scrollY;
const aireMedir = () => { const d = Math.min(1.5, devicePixelRatio || 1); ai.width = Math.round(innerWidth * d); ai.height = Math.round(innerHeight * d); AI.setTransform(d, 0, 0, d, 0, 0); };
const aire = (t) => { aiCorre = 0; if (document.hidden || calmo.matches) return; aiCorre = requestAnimationFrame(aire); if (t - aiU < 15) return; aiU = t;
  const w = innerWidth, h = innerHeight, n = cfg.clima === 'nada' ? 0 : Math.round({ nieve: 46, lluvia: 34, luciernagas: 16, brasas: 22, hojas: 12 }[cfg.clima] * Math.min(1, w / 1200));
  if (aiTipo !== cfg.clima) { copos = []; aiTipo = cfg.clima; } while (copos.length < n) copos.push({ x: Math.random() * w, y: Math.random() * h, z: .4 + Math.random() * .6, f: Math.random() * T }); copos.length = n;
  const dy = scrollY - ulY; ulY = scrollY; vientoY += (dy * .35 - vientoY) * .2;
  AI.clearRect(0, 0, w, h); if (!n) return; const ve = { nieve: .9, lluvia: 9, luciernagas: 0, brasas: -1, hojas: .8 }[cfg.clima];
  for (const p of copos) { p.f += .02; p.y += ve * p.z - vientoY * p.z; p.x += Math.sin(p.f + p.z * 9) * .5 + (cfg.clima === 'hojas' ? .9 : 0) - (cfg.clima === 'lluvia' ? 1.6 * p.z : 0); if (p.y > h + 14) { p.y = -12; p.x = Math.random() * w; } if (p.y < -14) { p.y = h + 12; p.x = Math.random() * w; } if (p.x > w + 14) p.x = -12; if (p.x < -14) p.x = w + 12; }
  AI.save(); AI.globalAlpha = 1; climaDibujo(AI, copos, cfg.clima); AI.restore(); };
aireMedir(); addEventListener('resize', aireMedir); const aireVa = () => { if (!aiCorre && !calmo.matches) aiCorre = requestAnimationFrame(aire); }; aireVa();

/* ── Cuatro escenas chiquitas ── */
{ const es = [...document.querySelectorAll('.mas canvas')].map((c) => ({ c, q: c.getContext('2d'), v: false, t: 0 })); let co2 = 0, u0 = 0;
  const color = () => getComputedStyle(document.documentElement).getPropertyValue('--a').trim(), eo = (t) => 1 - (1 - t) ** 3;
  const arco = (q, x, y) => { q.save(); q.strokeStyle = 'rgba(255,255,255,.28)'; q.lineWidth = 1; q.beginPath(); for (let i = 0; i <= 5; i++) { q.moveTo(x + i * 6, y - 42); q.lineTo(x + i * 6, y + 42); } for (let i = 0; i <= 14; i++) { q.moveTo(x, y - 42 + i * 6); q.lineTo(x + 30, y - 42 + i * 6); } q.stroke(); q.strokeStyle = '#fff'; q.lineWidth = 3; q.beginPath(); q.moveTo(x, y - 42); q.lineTo(x + 30, y - 42); q.lineTo(x + 30, y + 42); q.lineTo(x, y + 42); q.stroke(); q.restore(); };
  const DIB = {
    gol(q, t, a) { const u = t % 3.2; arco(q, 62, 0); if (u < .7) { const e = eo(u / .7); ficha(q, -72 + 14 * Math.min(1, u * 5), 0, 17, cfg.ficha, cfg.color, cfg.cara); pelota(q, -48 + 122 * e, -14 * Math.sin(Math.PI * e), 9, cfg.pelota, e * 8); } else { const p = u - .7; ficha(q, -58, -Math.abs(Math.sin(p * 7)) * 20 * Math.max(0, 1 - p / 2), 17, cfg.ficha, cfg.color, cfg.cara); pelota(q, 76, 0, 9, cfg.pelota, 8); q.save(); for (let i = 0; i < 34; i++) { const an = i * 2.4, v = 40 + (i * 37) % 80; q.globalAlpha = Math.max(0, 1 - p / 1.9); q.fillStyle = [a, '#fff', '#F2B33D'][i % 3]; q.save(); q.translate(70 + Math.cos(an) * v * eo(Math.min(1, p)) - 34 * p, Math.sin(an) * v * eo(Math.min(1, p)) + 26 * p * p); q.rotate(p * 5 + i); q.fillRect(-3, -2, 6, 4); q.restore(); } q.restore(); } },
    musica(q, t, a) { const lat = .5 + .5 * Math.sin(t * 7.4), r = 33 + lat * 3; q.fillStyle = a; for (let i = 0; i < 40; i++) { const an = i / 40 * T, al = 7 + 20 * Math.abs(Math.sin(i * 1.7 + t * 5) * Math.sin(i * .6 - t * 2.6)); q.save(); q.rotate(an); q.globalAlpha = .45 + .55 * al / 27; q.fillRect(-1.6, 47, 3.2, al); q.restore(); } q.save(); q.rotate(t * .8); bola(q, 0, 0, r); q.fillStyle = '#0B0910'; q.fill(); q.strokeStyle = 'rgba(255,255,255,.16)'; q.lineWidth = 1; for (const z of [.55, .7, .85]) { bola(q, 0, 0, r * z); q.stroke(); } q.beginPath(); q.arc(0, 0, r * .77, -.5, .3); q.strokeStyle = 'rgba(255,255,255,.5)'; q.lineWidth = 3; q.stroke(); bola(q, 0, 0, r * .33); q.fillStyle = a; q.fill(); bola(q, 0, 0, 3); q.fillStyle = '#fff'; q.fill(); q.restore(); },
    replay(q, t, a) { const u = (t % 4) / 4, e = u < .5 ? u * 2 : 2 - u * 2, k2 = e * e * (3 - 2 * e); q.strokeStyle = 'rgba(255,255,255,.22)'; q.lineWidth = 2; bola(q, 0, -14, 40); q.stroke(); q.beginPath(); q.moveTo(0, -84); q.lineTo(0, 50); q.stroke(); const px = (z) => [-82 + 164 * z, -14 + Math.sin(z * 9) * 32]; for (let i = 0; i < 12; i++) { const z = k2 - i * .022 * (u < .5 ? 1 : -1); if (z < 0 || z > 1) continue; q.globalAlpha = .3 * (1 - i / 12); q.fillStyle = a; bola(q, ...px(z), 9); q.fill(); } q.globalAlpha = 1; pelota(q, ...px(k2), 10, cfg.pelota, k2 * 14); q.fillStyle = 'rgba(255,255,255,.2)'; q.fillRect(-82, 64, 164, 4); q.fillStyle = a; q.fillRect(-82, 64, 164 * k2, 4); q.fillStyle = '#fff'; bola(q, -82 + 164 * k2, 66, 6); q.fill(); },
    rapido(q, t, a) { const u = t % 1.5, ap = u < .22, z = Math.max(0, u - .03); q.fillStyle = ap ? a : '#352C46'; q.beginPath(); q.roundRect(-82, -26 + (ap ? 4 : 0), 52, 52, 12); q.fill(); q.fillStyle = ap ? '#0D0B12' : '#fff'; q.font = '500 21px Unbounded,sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('X', -56, 1 + (ap ? 4 : 0)); const x = 6 + 130 * eo(Math.min(1, z / .9)); if (z < .7) { q.save(); const d = q.createLinearGradient(6, 0, x, 0); d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(1, a); q.globalAlpha = 1 - z / .7; q.fillStyle = d; q.fillRect(6, -8, x - 6, 16); q.restore(); } pelota(q, x, 0, 12, cfg.pelota, x * .07); },
  };
  const una = (e) => { const w = e.c.clientWidth, h = e.c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return; if (e.c.width !== Math.round(w * d)) { e.c.width = Math.round(w * d); e.c.height = Math.round(h * d); } const z = d * w / 230; e.q.setTransform(1, 0, 0, 1, 0, 0); e.q.clearRect(0, 0, e.c.width, e.c.height); e.q.setTransform(z, 0, 0, z, e.c.width / 2, e.c.height / 2); DIB[e.c.dataset.e](e.q, e.t, color()); };
  const vuelta = (t) => { co2 = 0; const dt = Math.min(.05, (t - u0) / 1000); u0 = t; let al = false; for (const e of es) if (e.v) { al = true; e.t += dt; una(e); } if (al && !document.hidden && !calmo.matches) co2 = requestAnimationFrame(vuelta); };
  const va2 = () => { if (!co2 && !calmo.matches) { u0 = performance.now(); co2 = requestAnimationFrame(vuelta); } };
  const oj = new IntersectionObserver((l) => { l.forEach((x) => { es.find((e) => e.c === x.target).v = x.isIntersecting; }); if (calmo.matches) es.forEach((e, i) => { e.t = [1.1, 1, 1.2, .2][i]; una(e); }); else va2(); }); es.forEach((e) => oj.observe(e.c)); document.addEventListener('visibilitychange', va2);
}

/* ── La pelota que baja con vos ── */
const cami = $('#camino'), [cp0, cp1, cp2] = cami.children, ru = $('#rueda'), RU = ru.getContext('2d'); let tabla = [], largo = 0, ruL = 0, ruX = 0, ruDib = '';
const trazarCamino = () => {
  const m = $('main'), y0 = m.getBoundingClientRect().top, Wm = m.clientWidth, alt = (q, f = 0) => { const b = $(q).getBoundingClientRect(); return b.top - y0 + b.height * f; }, cont = Math.min(1240, Wm - 44), mg = Math.max(11, Math.min((Wm - cont) / 2 - 34, (Wm - cont) / 4 + 6)), I = mg, D = Wm - mg;
  const li = $('.instalar ol').getBoundingClientRect(), fx = li.left - m.getBoundingClientRect().left + 17, fy = li.top - y0 - 6;
  const cruces = [['.ficha', D, I], ['.temas', I, D], ['.cuadros', D, I], ['.teclas', I, D], ['.mas', D, I]]; let x = D, d = `M${D} ${alt('.antes', .3)}`;
  for (const [q, a, b] of cruces) { const y = alt(q), g = Math.min(90, Wm * .09); d += `L${a} ${y - g}C${a} ${y + g * .4} ${b} ${y - g * .4} ${b} ${y + g}`; x = b; }
  d += `L${x} ${fy - 170}C${x} ${fy - 40} ${fx} ${fy - 130} ${fx} ${fy}`;
  cp0.setAttribute('d', d); cp1.setAttribute('d', d); cp2.setAttribute('d', d); largo = cp0.getTotalLength(); tabla = Array.from({ length: 501 }, (_, i) => { const p = cp0.getPointAtLength(largo * i / 500); return [p.y, p.x]; }); cp1.style.strokeDasharray = cp2.style.strokeDasharray = `${largo} ${largo}`;
};
const ruedaPaso = () => { if (!tabla.length) return false; const Y = innerHeight * .56 - $('main').getBoundingClientRect().top; let i = tabla.findIndex((p) => p[0] >= Y); if (i < 0) i = 500; let meta = i / 500; if (i > 0 && i < 500) { const a = tabla[i - 1][0], b = tabla[i][0]; meta = (i - 1 + (Y - a) / (b - a || 1)) / 500; }
  const antes = ruL; ruL = calmo.matches ? meta : ruL + (meta - ruL) * .16; if (Math.abs(meta - ruL) < .00002) ruL = meta; const p = cp0.getPointAtLength(largo * ruL); ruX += (ruL - antes) * largo / 22;
  if (ruDib !== cfg.pelota) { ruDib = cfg.pelota; RU.clearRect(0, 0, 88, 88); pelota(RU, 44, 44, 38, cfg.pelota, 0); }
  ru.style.transform = `translate(${p.x}px,${p.y}px) rotate(${ruX}rad)`; ru.style.opacity = ruL > .001 ? 1 : 0; cp1.style.strokeDashoffset = cp2.style.strokeDashoffset = largo * (1 - ruL); return ruL !== meta; };
let ruCorre = 0; const ruLoop = () => { ruCorre = 0; if (ruedaPaso()) ruCorre = requestAnimationFrame(ruLoop); }, ruVa = () => { if (!ruCorre) ruCorre = requestAnimationFrame(ruLoop); };
const reglaCam = new ResizeObserver(() => { trazarCamino(); ruVa(); }); reglaCam.observe($('main')); addEventListener('scroll', ruVa, { passive: true });

/* ── Lo que se mueve con el desplazamiento ── */
if (!calmo.matches) {
  const bi = $('.bien'), fo = $('#foto'), li = $('.instalar ol'), pasos = [...li.children], sua = (t) => t * t * (3 - 2 * t); let pide = 0, tit = [...document.querySelectorAll('h2')]; document.documentElement.classList.add('anima');
  const [l1, l2] = document.querySelectorAll('.luces i'); let ix = 0, iy = 0; addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { ix = e.clientX / innerWidth - .5; iy = e.clientY / innerHeight - .5; pedir(); } }, { passive: true });
  const mover = () => { pide = 0; const vh = innerHeight; const av = scrollY / (document.body.scrollHeight - vh || 1); l1.style.transform = `translate(${av * 62 + ix * 5}vw,${Math.sin(av * 9) * 24 + iy * 5}vh)`; l2.style.transform = `translate(${-av * 58 - ix * 5}vw,${Math.cos(av * 8) * 22 - iy * 5}vh)`; tit = tit.filter((h) => { if (h.getBoundingClientRect().top > vh * .84) return true; h.classList.add('va'); return false; });
    if (scrollY < vh) { bi.style.setProperty('--s', Math.round(Math.max(0, scrollY * .55))); }
    const a = co.getBoundingClientRect(); if (a.top < vh && a.bottom > 0 && !coMano) { const u = Math.max(0, Math.min(1, (vh * .9 - a.top) / (vh * .8))), n = .95 - .67 * sua(u); if (Math.abs(n - coX) > .0005) { coX = n; co.setAttribute('aria-valuenow', Math.round(coX * 100)); comparar(); } }
    const f = fo.getBoundingClientRect(); if (f.top < vh * 1.2 && f.bottom > 0) { const u = sua(Math.max(0, Math.min(1, (vh - f.top) / (vh * .72)))); fo.style.transform = u < 1 ? `perspective(1500px) rotateX(${(1 - u) * 34}deg) scale(${.86 + .14 * u})` : `perspective(1500px) rotateX(${-iy * 4}deg) rotateY(${ix * 5}deg)`; }
    const l = li.getBoundingClientRect(); if (l.top < vh) { const u = Math.max(0, Math.min(1, (vh * .78 - l.top) / l.height)); li.style.setProperty('--u', u); pasos.forEach((p, i) => p.classList.toggle('va', u > i / pasos.length + .02)); }
  };
  function pedir() { if (!pide) pide = requestAnimationFrame(mover); } addEventListener('scroll', pedir, { passive: true }); addEventListener('resize', pedir); pedir();
}
document.addEventListener('visibilitychange', () => { revisar(); arVa(); aireVa(); });
leerLook(); mesa(); tiras(); tema(0); medir();
addEventListener('hashchange', () => { leerLook(); mesa(); tiras(); gotas = []; cambio(); });
document.fonts.ready.then(() => { mesa(); pintar(); grandeYa(); });
}
