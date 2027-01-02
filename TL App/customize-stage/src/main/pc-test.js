'use strict';
/*
 * La prueba de la PC: mide el juego de verdad, en tu máquina, y elige lo mejor que aguanta.
 *
 * Abre un partido local con la sala llena (ver practice-game.js), prueba los gráficos de más lindo
 * a más liviano y se queda con el primero que va fluido. No adivina por el nombre de la placa: cuenta
 * cuadros. Lo del equipo (núcleos, memoria, placa) sólo sirve para avisar y para decidir empates.
 */
const os = require('os');

/** Lo que se saca primero: adornos que cuestan en cada cuadro y casi no se extrañan. */
const BALANCED = { visual: { menuBg: 'none', pitchWeather: 'none', softShadows: false }, pitch: { ball3d: false } };
/** Lo mínimo: lo mismo que el Modo PC lenta, que es quien lo aplica. */
const LIGHT = { visual: { menuBg: 'none', pitchWeather: 'none', pitchScore: 'none', discStyle: 'default', softShadows: false, selfTrail: false, ringStyle: 'default', ballStyle: 'default' }, pitch: { ball3d: false, goalFlash: false, goalShake: false }, perf: { flatGraphics: true, view3d: false } };
const LEVELS = [['completa', {}], ['equilibrada', BALANCED], ['liviana', LIGHT]];
const CAPS = [240, 144];

const merge = (a, b) => { const o = { ...a }; for (const k of Object.keys(b)) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(o[k] || {}, b[k]) : b[k]; return o; };

/** ¿Va fluido? Dos veces lo que muestra el monitor, y que ni los peores cuadros se noten. */
function smooth(m, hz) { return !!m && m.fps >= Math.max(120, hz * 2) && m.p99 <= Math.max(1000 / hz, 6.95); }

/** Con qué gráficos quedarse. `runs`: lo medido en cada nivel, de más lindo a más liviano. */
function pickLevel(runs, hz) {
  const ok = runs.find((r) => smooth(r.m, hz)); if (ok) return ok.id;
  // Ninguno llega: bajar sólo si se gana algo de verdad (un 15 % de FPS o de parejo).
  let best = runs[0]; for (const r of runs.slice(1)) if (r.m && (!best.m || r.m.fps > best.m.fps * 1.15 || r.m.p99 < best.m.p99 * 0.8 && r.m.fps >= best.m.fps)) best = r;
  return best.id;
}
/** ¿Conviene un tope? Sólo si sin tope hay tirones y con tope desaparecen. */
function pickCap(free, caps, hz) {
  if (!free || free.p99 <= free.mid * 2.5 || free.p99 < 5) return 0;
  const c = caps.find((x) => x.m && x.cap >= hz && x.m.fps >= x.cap * 0.93 && x.m.p99 < free.p99 * 0.7); return c ? c.cap : 0;
}

function machine(gpuStatus, hz) {
  const cpus = os.cpus() || [], soft = !!gpuStatus && /disabled|software|unavailable/i.test(String(gpuStatus['2d_canvas'] || gpuStatus.gpu_compositing || ''));
  return { cpu: String(cpus[0] && cpus[0].model || '').replace(/\s+/g, ' ').trim().slice(0, 60), cores: cpus.length, ram: Math.round(os.totalmem() / 1073741824), gpu: !soft, hz };
}

/**
 * `io`: open() abre el partido, look(cfg) cambia los gráficos sin guardarlos, measure(ms), close().
 * `tell(paso, total)` avisa por dónde va.
 */
async function run({ config, info, io, tell, settle = 900, each = 2600 }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), runs = [], total = LEVELS.length + 1; let step = 0;
  const base = merge(config, { perf: { fpsCap: 0 } });
  const take = async (cfg, ms) => { await io.look(cfg); await wait(settle); const m = await io.measure(ms); if (!m) throw new Error('corte'); return m; };
  await io.open();
  try {
    await wait(settle); await io.measure(700); // el primer segundo arma cosas: no cuenta
    for (const [id, patch] of LEVELS) { tell(++step, total); const m = await take(merge(base, patch), each); runs.push({ id, m }); if (smooth(m, info.hz)) break; }
    const level = pickLevel(runs, info.hz), won = runs.find((r) => r.id === level), look = merge(base, LEVELS.find((l) => l[0] === level)[1]), caps = [];
    if (won.m.p99 > won.m.mid * 2.5 && won.m.p99 >= 5) for (const cap of CAPS) if (cap >= info.hz && cap <= won.m.fps * 0.85) caps.push({ cap, m: await take(merge(look, { perf: { fpsCap: cap } }), 1800) });
    tell(total, total);
    return { ok: true, level, cap: pickCap(won.m, caps, info.hz), patch: level === 'equilibrada' ? BALANCED : {}, runs, caps, info, first: runs[0].m, final: won.m, smooth: smooth(won.m, info.hz) };
  } finally { await io.look(config); await io.close(); }
}

module.exports = { run, pickLevel, pickCap, smooth, machine, LEVELS };
