'use strict';
/*
 * Práctica contra el bot, del lado de la app: el código que corre en el hilo del bot, la cancha,
 * lo que aprendió de cada persona y el marcador aparte. El partido en sí vive en la ventana del
 * juego (ver practice-game.js): no hay sala, ni internet, ni captcha.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'host-scripts');
const PARTS = ['bot-sim.js', 'bot-base.js', 'bot-value.js', 'bot-rifles.js', 'bot-core.js', 'bot-wasm.js', 'bot-star.js', 'bot-brain.js', 'bot-play.js'];
const LEVELS = ['facil', 'medio', 'dificil', 'pro', 'imbatible', 'auto'];
const MODES = ['jugar', 'marcar', 'pasar', 'esquina', 'gol', 'rifles', 'mirar', 'bots'];

/** Lo que el bot aprendió: números y nada más. Lo que no tenga esa forma se descarta. */
function botMem(raw) {
  const list = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1000);
  return raw && list(raw.a, 340) && list(raw.b, 200) && Number.isFinite(raw.n) ? { v: 1, n: raw.n, acc: Number(raw.acc) || 0, a: raw.a, b: raw.b, exp: plays(raw.exp), err: list(raw.err, 3) ? raw.err : undefined, errI: Number(raw.errI) || undefined, errP: Number(raw.errP) || undefined, you: typeof raw.you === 'string' && raw.you.length < 40000 && /^[A-Za-z0-9+/=]+$/.test(raw.you) ? raw.you : undefined } : null;
}
/** Qué jugadas le funcionan contra vos: nombre corto → [qué tan bien, cuántas veces]. */
function plays(raw) {
  const out = {}; if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(raw).slice(0, 300)) { const v = raw[k]; if (/^[\wáéíóú ]{2,24}$/.test(k) && Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) out[k] = [Math.max(-1, Math.min(1, v[0])), Math.max(0, Math.min(60, v[1]))]; }
  return out;
}
const whoKey = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().toLowerCase().slice(0, 25);

function create({ file }) {
  let brain = null;
  const rec = (r) => ({ g: Math.max(0, Math.min(1e6, Math.round(Number(r && r.g)) || 0)), c: Math.max(0, Math.min(1e6, Math.round(Number(r && r.c)) || 0)) });
  /** La memoria, por persona. El archivo viejo tenía una sola: pasa a ser la del primero que juegue. */
  function read(nick) {
    const people = Object.create(null), recs = Object.create(null);
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')); if (!raw || typeof raw !== 'object') return { people, recs };
      if (Array.isArray(raw.a)) { const m = botMem(raw); if (m) people[whoKey(nick)] = m; return { people, recs }; }
      for (const k of Object.keys(raw.people || {}).slice(0, 20)) { const m = botMem(raw.people[k]), n = whoKey(k); if (m && n !== '__proto__') { m.at = Number(raw.people[k].at) || 0; people[n] = m; } }
      for (const k of Object.keys(raw.recs || {}).slice(0, 40)) { const n = whoKey(k); if (n !== '__proto__') recs[n] = rec(raw.recs[k]); }
    } catch { /* primera vez */ }
    return { people, recs };
  }
  // De a una y sin frenar el proceso principal: por acá pasan también las teclas del juego.
  let busy = false, next = null;
  function write(data) {
    cache = data; next = JSON.stringify({ v: 2, people: { ...data.people }, recs: { ...data.recs } }); if (busy) return; busy = true;
    const go = () => { const text = next; next = null; fs.writeFile(file + '.tmp', text, (e) => { if (e) { busy = false; return; } fs.rename(file + '.tmp', file, () => { if (next) go(); else busy = false; }); }); };
    go();
  }
  let cache = null;
  const all = (nick) => cache || (cache = read(nick));

  function learn(who, raw) {
    const m = botMem(raw), d = all(who), n = whoKey(who); if (!m || n === '__proto__') return false;
    d.people[n] = { ...m, at: Date.now() };
    const keep = Object.keys(d.people).sort((a, b) => (d.people[b].at || 0) - (d.people[a].at || 0)).slice(0, 20), people = Object.create(null); for (const k of keep) people[k] = d.people[k];
    write({ people, recs: d.recs }); return true;
  }
  /** Un gol más en el marcador contra el bot. No se mezcla con tus estadísticas. */
  function score(who, mine) { const d = all(who), n = whoKey(who); if (n === '__proto__') return null; const r = d.recs[n] || (d.recs[n] = { g: 0, c: 0 }); if (mine) r.g++; else r.c++; write(d); return r; }
  function info(nick) {
    const d = all(nick), m = d.people[whoKey(nick)] || null;
    return { people: Object.keys(d.people).filter(Boolean).length, samples: m ? m.n : 0, plays: m ? Object.values(m.exp || {}).reduce((a, v) => a + Math.round(v[1]), 0) : 0, rec: rec(d.recs[whoKey(nick)]) };
  }
  function forget(nick) { const d = all(nick); delete d.people[whoKey(nick)]; delete d.recs[whoKey(nick)]; write(d); return info(nick); }
  /** Todo lo que la ventana del juego necesita para armar el partido. */
  function pack(nick, opts) {
    if (!brain) brain = PARTS.map((f) => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n;\n');
    const o = opts || {}, d = all(nick);
    return { src: brain, map: fs.readFileSync(path.join(DIR, 'maps', 'x1.hbs'), 'utf8'), people: { ...d.people }, rec: rec(d.recs[whoKey(nick)]), nick: String(nick || '').trim().slice(0, 25) || 'Vos',
      level: LEVELS.includes(o.level) ? o.level : 'auto', mode: MODES.includes(o.mode) ? o.mode : 'jugar' };
  }
  return { learn, score, info, forget, pack };
}

module.exports = { create, botMem, LEVELS, MODES };
