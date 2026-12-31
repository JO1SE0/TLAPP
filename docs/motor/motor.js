'use strict';
/* El mismo dibujo de la app, acomodado para la página: canchas, luces, clima, fichas, aros, palos y pelotas. */
window.HXM = (() => {
  const L = window.HXLook, B3 = window.TL_BALL_3D, ART = window.TL_DISC_ART, T = Math.PI * 2;
  const CANCHAS = { violet: 'Violeta', night: 'Césped nocturno', turf: 'Sintético', felpa: 'Felpa', velvet: 'Terciopelo', autumn: 'Otoño', potrero: 'Potrero', clay: 'Polvo de ladrillo', mud: 'Barro', futsalBlue: 'Futsal azul', wood: 'Madera', concrete: 'Cemento', chess: 'Tablero', marble: 'Mármol', playa: 'Playa', sand: 'Arena', snow: 'Nieve', iceRink: 'Pista de hielo', seabed: 'Fondo del mar', lavaField: 'Lava', cielo: 'Cielo', sunsetClear: 'Atardecer', sunsetClouds: 'Entre nubes', nightMoon: 'Noche con luna', milkyWay: 'Vía Láctea', stars: 'Galaxia', holo: 'Holográfico', chrome: 'Cromo', retro: 'Neón retro', nada: 'Como viene' };
  const LUCES = { stadium: 'Estadio de noche', spot: 'Foco central', corners: 'Luces de esquina', beams: 'Reflectores', vignette: 'Viñeta', dawn: 'Amanecer', golden: 'Hora dorada', sunset: 'Atardecer', rays: 'Rayos de sol', shade: 'Sombra de tribuna', night: 'Noche fría', moon: 'Luz de luna', gloom: 'Tormenta', neon: 'Neón', disco: 'Boliche', aurora: 'Aurora', inferno: 'Infierno', deep: 'Bajo el agua', stripes: 'Franjas', cinema: 'Cine', broadcast: 'Como en la tele', nada: 'Sin luz' };
  const CLIMAS = { nieve: 'Nieve', rain: 'Lluvia', storm: 'Tormenta', blizzard: 'Ventisca', fog: 'Niebla', dust: 'Polvo y viento', leaves: 'Hojas de otoño', embers: 'Brasas', fireflies: 'Luciérnagas', nada: 'Sin clima' };
  const FICHAS = { chrome: 'Cromo líquido', sphere: 'Esfera', glass: 'Cristal', neon: 'Neón', metal: 'Metálico', bubble: 'Burbuja', target: 'Diana', stripes: 'Rayas', gem: 'Gema', cartoon: 'Dibujo', dots: 'Lunares', bevel: 'Botón biselado', satin: 'Satinado', rimlight: 'Contraluz', window: 'Reflejo', crystal: 'Bola de cristal', jelly: 'Gelatina', golddrip: 'Oro chorreado', goldleaf: 'Pan de oro', goldsplash: 'Salpicón dorado', kintsugi: 'Kintsugi', enamel: 'Pin esmaltado', crown: 'Corona dorada', treerelief: 'Logo en relieve', goldtree: 'Logo dorado', nightwolf: 'Logo de noche', crestpin: 'Pin del logo', half: 'Mitad y mitad', sash: 'Banda', eclipse: 'Eclipse', galaxy: 'Galaxia', sunset: 'Atardecer', ink: 'Tinta', embers: 'Brasas', tigereye: 'Ojo de tigre', nada: 'Como viene' };
  const AROS = { glow: 'Halo', double: 'Doble', dashed: 'Punteado', crown: 'Corona', dots: 'Puntos', arrow: 'Flecha', nada: 'Sin aro' };
  const PALOS = { gold: 'Oro', metal: 'Metal', neon: 'Neón', wood: 'Madera', glass: 'Vidrio', ball: 'Bolita', nada: 'Como vienen' };
  const PELOTAS = { fire: 'Bola de fuego', galaxy: 'Galaxia', thunder: 'Rayo', plasma: 'Plasma', void: 'Vacío', aurora: 'Aurora', holo: 'Holograma', lava: 'Lava', ice: 'Hielo', water: 'Agua', toxic: 'Veneno', quartz: 'Cuarzo', circuit: 'Circuito', sun: 'Sol', neon: 'Neón', gold: 'Dorada', orb: 'Orbe místico', star: 'Estrella', disco: 'Bola de espejos', earth: 'Planeta Tierra', saturn: 'Planeta', neptune: 'Neptuno', gasgiant: 'Gigante gaseoso', moon: 'Luna', io: 'Luna de azufre', asteroid: 'Asteroide', soccer: 'Futbolera', triangles: 'Triángulos', vintage: 'Fútbol de cuero', argentina: 'Celeste y blanca', tennis: 'Tenis', basket: 'Básquet', volley: 'Vóley', baseball: 'Béisbol', golf: 'Golf', bowling: 'Bowling', beach: 'Playera', eight: 'Bola 8', orange: 'Naranja', grapefruit: 'Pomelo', pomegranate: 'Granada', coconut: 'Coco', apple: 'Manzana', lychee: 'Lichi', melon: 'Sandía', pumpkin: 'Calabaza', donut: 'Dona', candy: 'Caramelo', peso: 'Moneda de un peso', heart: 'Corazón', smile: 'Carita', eye: 'Ojo', yinyang: 'Yin yang', checker: 'Cuadros', nada: 'Como viene' };
  let avisar = () => {}, pide = 0; const luego = () => { if (!pide) pide = setTimeout(() => { pide = 0; avisar(); }, 60); };
  L.setFxSource((n) => `motor/fx/${n}.webp`);
  const linea = (c) => (L.surfaceSpec(c) || {}).lines || '#c7e6bd';
  const bola = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, T); };
  const F = { x: -400, y: -178, w: 800, h: 356, arco: 68 };
  /** El piso, con el origen en el medio de la cancha. */
  const piso = (g, w, h, c, luz) => {
    const s = L.surfaceSpec(c) ? L.surfaceImage(document, c, 400, 178, luego) : null;
    g.save(); g.fillStyle = s ? s.out : c === 'nada' ? '#718c5a' : '#1a1430'; g.fillRect(-w / 2, -h / 2, w, h);
    if (s) g.drawImage(s.canvas, F.x, F.y, F.w, F.h);
    if (c === 'nada') { g.fillStyle = 'rgba(255,255,255,.045)'; for (let i = 0; i < 12; i += 2) g.fillRect(F.x + i * F.w / 12, F.y, F.w / 12, F.h); }
    g.restore();
    if (luz && luz !== 'nada') { const m = g.getTransform(); L.paintLight(g, g.canvas.width, g.canvas.height, m, { halfW: 400, halfH: 178 }, luz); }
  };
  piso.luz = (g, luz) => L.paintLight(g, g.canvas.width, g.canvas.height, g.getTransform(), { halfW: 400, halfH: 178 }, luz);
  const palos = (g, tipo) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const X = sx * 400, Y = sy * F.arco, q = g.createRadialGradient(X - 3, Y - 3.4, .4, X, Y, 8), st = { metal: ['#ffffff', '#8d96a3', '#3a414b'], gold: ['#fff6cf', '#d9a93f', '#5e3f0e'], wood: ['#e0aa72', '#b07040', '#7a4a28'], glass: ['rgba(255,255,255,.95)', 'rgba(220,235,255,.5)', 'rgba(40,60,80,.7)'], ball: ['#ffffff', '#ffffff', '#222222'], neon: ['#0b0f14', '#0b0f14', '#45f0ff'] }[tipo] || ['#ffffff', '#ffffff', '#ffffff'];
      q.addColorStop(0, st[0]); q.addColorStop(.55, st[1]); q.addColorStop(1, st[2]); if (tipo === 'neon') { g.save(); g.globalAlpha = .3; g.fillStyle = '#45f0ff'; bola(g, X, Y, 13); g.fill(); g.restore(); }
      g.fillStyle = q; bola(g, X, Y, 8); g.fill(); g.lineWidth = 2; g.strokeStyle = tipo === 'neon' ? '#45f0ff' : '#000'; g.stroke();
    }
  };
  const aro = (g, x, y, r, tipo, c) => { if (tipo === 'nada') return; g.save(); L.drawRing(g, tipo, c, x, y, r, r / 15); g.restore(); };
  const ficha = (g, x, y, r, tipo, c, cara) => {
    g.save(); g.fillStyle = c; bola(g, x, y, r); g.fill();
    if (tipo !== 'nada') { if (ART.has(tipo)) ART.paint(g, tipo, x, y, r, luego); else L.discOverlay(g, tipo, x, y, r, null); }
    bola(g, x, y, r); g.lineWidth = r * .133; g.strokeStyle = '#000'; g.stroke();
    if (cara) { g.fillStyle = c === '#F4F0FA' && ['nada', 'glass', 'sphere', 'bubble', 'satin', 'bevel', 'window', 'dots', 'half', 'sash', 'stripes', 'gem', 'target', 'jelly', 'chrome', 'metal', 'cartoon'].includes(tipo) ? '#1a1430' : '#fff'; g.font = `800 ${r * (cara.length > 1 ? .92 : 1.05)}px Archivo,"Segoe UI Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(cara, x, y + r * .07); }
    g.restore();
  };
  const uno = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
  /** `giro`: la orientación de la esfera, o un número (cuánto rodó hacia la derecha). `fx`: 0 sin efectos. */
  const pelota = (g, x, y, r, tipo, giro, ms = performance.now(), fx = 1) => {
    let m = giro; if (!Array.isArray(m)) { m = uno(); B3.roll(m, giro || 0, .35); }
    g.save(); if (fx && L.hasAura(tipo)) L.ballAura(g, tipo, x, y, r, ms, 1);
    g.fillStyle = '#fff'; bola(g, x, y, r); g.fill();
    if (tipo !== 'nada') { L.ballOverlay(g, tipo, x, y, r, null, '', { spin: 0, shade: B3.shade, sphere: B3.sphere, surface: B3.surface, state: { m, a: 0, b: 0 } }); L.ballInside(g, tipo, x, y, r, ms); }
    bola(g, x, y, r); g.lineWidth = Math.max(1, r * .16); g.strokeStyle = '#000'; g.stroke(); g.restore();
  };
  const estela = (g, x, y, r, tipo, ms) => { L.noteBallTrail(x, y, ms); if (tipo !== 'nada') { g.save(); L.drawBallTrail(g, tipo, x, y, r, ms, '', 1, 1); g.restore(); } };
  /** La estela sobre un camino inventado (para las escenas quietas). */
  const demo = (g, tipo, P, r) => { g.save(); if (TL_BALL_TRAILS.has(tipo) && !['fire', 'lava', 'sun'].includes(tipo)) TL_BALL_TRAILS.paint(g, tipo, P, r, 900, 1, ''); else L.demoBallTrail(g, tipo, P.x[0], P.y[0], r, 900, '', 1, 1); g.restore(); };
  const caen = {};
  const clima = (g, tipo, ms, quien = 0) => {
    const v = L.weatherVeil(tipo, .7), antes = L.swapWeather(caen[quien] || (caen[quien] = L.newWeather())); g.save();
    try { if (v) { const m = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = v; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.setTransform(m); } L.paintWeather(g, tipo, .7, ms, true); } finally { g.restore(); L.swapWeather(antes); }
  };
  /* Las fotos de las pelotas pesan: llegan después de que la página ya anda. */
  const fotos = () => { const s = document.createElement('script'); s.src = 'motor/ball-photos.js'; s.onload = () => L.setBallPhotos(window.TL_BALL_PHOTOS, luego); document.head.append(s); };
  if (document.readyState === 'complete') fotos(); else addEventListener('load', () => setTimeout(fotos, 200));
  return { CANCHAS, LUCES, CLIMAS, FICHAS, AROS, PALOS, PELOTAS, F, linea, piso, palos, aro, ficha, pelota, estela, demo, clima, uno, roll: B3.roll, cola: (g, x, y, r, c, ms) => { L.noteTrail(x, y, ms); g.save(); L.drawTrail(g, c, r, ms); g.restore(); }, alLlegar: (f) => { avisar = f; } };
})();
