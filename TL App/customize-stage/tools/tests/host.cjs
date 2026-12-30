'use strict';
/* La sala hosteada: el script de Haxtral con una sala de mentira y reloj a mano. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.resolve(__dirname, '../../src/main/host-scripts');

function sala(cfg, map) {
  const j = map ? JSON.parse(fs.readFileSync(path.join(DIR, 'maps', map + '.hbs'), 'utf8')) : { discs: [] };
  const tr = j.traits || {}, val = (d, k) => (k in d ? d[k] : (tr[d.trait] || {})[k]);
  const discs = [{ x: 0, y: 0, xspeed: 0, yspeed: 0, xgravity: 0, ygravity: 0, radius: 6, bCoeff: 0.5, invMass: 1.5, damping: 0.99, cMask: 63 }];
  for (const d of (j.discs || []).slice(1)) discs.push({ x: d.pos[0], y: d.pos[1], xspeed: 0, yspeed: 0, radius: val(d, 'radius'), invMass: val(d, 'invMass') || 0 });
  const ps = [[1, 'Ana', 1], [2, 'Beto', 2], [3, 'Caro', 0]].map(([id, name, team]) => ({ id, name, team, admin: id === 1, position: team ? { x: team === 1 ? -50 : 60, y: 0 } : null }));
  const pd = {}; const fresh = () => ({ radius: 15, damping: 0.96, bCoeff: 0.5, invMass: 0.5, cMask: 39, ygravity: 0 });
  for (const p of ps) if (p.team) pd[p.id] = fresh();
  const said = []; let time = 0, now = 0, seq = 0; const timers = new Map();
  const room = { CollisionFlags: { ball: 1, red: 2, blue: 4 }, getPlayerList: () => ps, getScores: () => ({ red: 0, blue: 0, time }), getDiscCount: () => discs.length,
    getDiscProperties: (i) => (discs[i] ? { ...discs[i] } : null), setDiscProperties: (i, v) => Object.assign(discs[i], v),
    getPlayerDiscProperties: (id) => (pd[id] ? { ...pd[id] } : null), setPlayerDiscProperties: (id, v) => { if (pd[id]) Object.assign(pd[id], v); }, sendAnnouncement: (m) => said.push(m) };
  const R = new Proxy(room, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const add = (fn, ms, rep) => { timers.set(++seq, { fn, at: now + ms, rep: rep ? ms : 0 }); return seq; };
  const w = { __TL_HOST: cfg, TLHost: { emit() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(DIR, 'room.js'), 'utf8'), { window: w, HBInit: () => R, setTimeout: (f, ms) => add(f, ms), setInterval: (f, ms) => add(f, ms, true), clearTimeout: (i) => timers.delete(i), clearInterval: (i) => timers.delete(i), btoa, Math, Date, JSON });
  const run = (secs) => { for (let k = 0; k < secs * 10; k++) { now += 100; time += 0.1; for (const [i, t] of [...timers]) if (t.at <= now && timers.has(i)) { if (t.rep) t.at += t.rep; else timers.delete(i); t.fn(); } } };
  const snap = () => JSON.stringify([discs, pd]);
  return { room, discs, pd, ps, said, run, snap, fresh, chat: (id, t) => room.onPlayerChat(ps.find((p) => p.id === id), t) };
}

module.exports = function host(check) {
  const ids = [...fs.readFileSync(path.join(DIR, '../host.js'), 'utf8').match(/MUT_IDS = \[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const html = fs.readFileSync(path.join(DIR, '../../renderer/index.html'), 'utf8');
  check('hostear: los mutadores del panel son los de la sala', ids.length === 16 && ids.every((id) => html.includes(`data-mut="${id}"`)) && (html.match(/data-mut="/g) || []).length === ids.length, ids.length);
  const cfg = (when, list) => ({ size: 3, mutators: { on: true, secs: 30, list: list || ids, when, every: 60 } });
  const bad = [];
  for (const id of ids) {
    const s = sala(cfg('gol'), 'x3');
    s.room.onGameStart(); s.discs[0].xspeed = 1;
    const before = s.snap();
    s.chat(1, '!mutador ' + id); s.run(2);
    if (s.snap() === before) bad.push(id + ' no cambia nada');
    s.run(31); s.discs[0].xspeed = 1; s.discs[0].yspeed = 0;
    if (s.snap() !== before) bad.push(id + ' no vuelve');
  }
  check('hostear: los 16 mutadores cambian algo y vuelven a la normalidad', !bad.length, bad.join(', '));
  {
    const mal = ['x1', 'x3', 'x4', 'x5', 'x7'].filter((m) => { const s = sala(cfg('gol'), m); s.room.onGameStart(); const a = s.discs.map((d) => d.radius); s.chat(1, '!mutador arcos'); const ch = s.discs.filter((d, i) => d.radius !== a[i]); return !(ch.length === 4 && ch.every((d) => Math.abs(d.y) < 115)); });
    const s = sala(cfg('gol'), null); s.room.onGameStart(); s.chat(1, '!mutador arcos');
    check('hostear: «Arcos chicos» encuentra los palos en todos los mapas', !mal.length && s.said.some((t) => /no anda en esta cancha/.test(t)), mal.join());
  }
  {
    const s = sala(cfg('gol', ['gigante'])); s.room.onGameStart(); s.run(130);
    const quieto = s.discs[0].radius === 6; s.room.onTeamGoal(1); const espera = s.discs[0].radius === 6; s.room.onPositionsReset();
    check('hostear: por gol, sale recién cuando la pelota vuelve al medio', quieto && espera && s.discs[0].radius > 10, s.discs[0].radius);
  }
  {
    const s = sala(cfg('tiempo', ['gigante'])); s.room.onGameStart(); s.run(50); const antes = s.discs[0].radius; s.run(15); const en = s.discs[0].radius;
    s.room.onTeamGoal(1); s.room.onPositionsReset(); const sigue = s.discs[0].radius; s.run(35); const fin = s.discs[0].radius; s.run(25);
    check('hostear: por tiempo, sale con el reloj del partido y sigue después de un gol', antes === 6 && en === sigue && en > 10 && fin === 6 && s.discs[0].radius > 10, [antes, en, sigue, fin].join());
  }
  {
    const s = sala(cfg('voto', ['gigante', 'mini'])); s.room.onGameStart(); s.run(62);
    const op = s.said.find((t) => /A votar/.test(t)) || ''; const n = /1 = Pelota gigante/.test(op) ? '1' : '2';
    const oculto = s.chat(1, n) === false && s.chat(2, n) === false; s.chat(3, n === '1' ? '2' : '1'); const normal = s.chat(2, 'hola') === true; s.run(16);
    const gano = s.discs[0].radius > 10 && s.said.some((t) => /Pelota gigante» con 2 votos/.test(t));
    check('hostear: por votación, gana el más votado y los votos no ensucian el chat', oculto && normal && gano && s.chat(1, '1') === true, s.discs[0].radius);
  }
  {
    const s = sala(cfg('gol')); s.room.onGameStart(); s.chat(1, '!mutador turbo');
    s.ps[2].team = 1; s.pd[3] = s.fresh(); s.room.onPlayerTeamChange(s.ps[2]); const entra = s.pd[3].damping === s.pd[1].damping && s.pd[3].damping > 0.96;
    s.room.onGameStop(); check('hostear: el que entra juega con el mutador y al parar se va todo', entra && s.pd[1].damping === 0.96 && s.pd[3].damping === 0.96, s.pd[3].damping);
    const g = sala(cfg('gol')); g.room.onGameStart(); g.chat(2, '!mutador turbo'); check('hostear: sólo un admin tira mutadores', g.pd[1].damping === 0.96);
  }
};
