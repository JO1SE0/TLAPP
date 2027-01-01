'use strict';
/* El bot de entrenamiento: física, sala de mentira con física de verdad, y lo que recuerda. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.resolve(__dirname, '../../src/main/host-scripts');
const Sim = require(path.join(DIR, 'bot-sim.js')), Bot = require(path.join(DIR, 'bot-brain.js'));

function sala(level, mem) {
  const map = fs.readFileSync(path.join(DIR, 'maps/x1.hbs'), 'utf8'), W = Sim.load(JSON.parse(map)), s = new Float64Array(16);
  const ps = [{ id: 0, name: 'Haxtral Bot', team: 0 }], out = [], said = []; let on = false, g = [0, 0], vmax = 0, amax = 0;
  const grav = { x: 0, y: 0 }; const calls = { n: 0 };
  const disc = (i) => ({ x: s[i], y: s[i + 1], xspeed: s[i + 2], yspeed: s[i + 3] });
  const room = { getPlayerList: () => ps, getScores: () => (on ? {} : null), setPlayerTeam: (id, t) => { const p = ps.find((x) => x.id === id); if (p) p.team = t; }, setPlayerAdmin() {}, setCustomStadium() {}, setScoreLimit() {}, setTimeLimit() {}, setTeamsLock() {}, sendAnnouncement: (m) => said.push(m),
    startGame: () => { on = true; reset(); room.onGameStart && room.onGameStart(); }, stopGame: () => { if (on) { on = false; room.onGameStop && room.onGameStop(); } },
    getDiscProperties: () => (on ? disc(0) : null), getPlayerDiscProperties: (id) => (on ? disc(id === 0 ? 8 : 4) : null),
    setDiscProperties: (_i, v) => { if (v.x != null) { s[0] = v.x; s[1] = v.y; } s[2] = v.xspeed; s[3] = v.yspeed; }, setPlayerDiscProperties: (_id, v) => { if (v.x != null) { s[8] = v.x; s[9] = v.y; } if (v.xspeed != null) { s[10] = v.xspeed; s[11] = v.yspeed; } grav.x = v.xgravity; grav.y = v.ygravity; calls.n++; amax = Math.max(amax, Math.hypot(v.xgravity, v.ygravity)); } };
  function reset() { s.fill(0); s[4] = -180; s[8] = 180; grav.x = grav.y = 0; }
  const w = { __TL_HOST: { bot: { level, people: mem ? { miclo: mem } : {} }, botMap: map }, TLHost: { emit: (t, d) => out.push([t, d]) } }; w.window = w; w.HBInit = () => room; w.setTimeout = (f) => f(); Object.assign(w, { Math, Date });
  vm.createContext(w); for (const f of ['bot-sim.js', 'bot-base.js', 'bot-value.js', 'bot-rifles.js', 'bot-brain.js', 'bot-room.js']) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), w);
  return { room, ps, out, said, s, g, calls, join: () => { ps.push({ id: 1, name: 'Miclo', team: 0 }); room.onPlayerJoin(ps[1]); }, max: () => ({ vmax, amax }),
    play: (ticks, think) => { let a = 0; for (let t = 0; t < ticks; t++) {
      if (t % 5 === 0) a = think(s); if (Sim.act(W, s, 0, a & 15, a >> 4 && t % 5 < 4 ? 1 : 0)) room.onPlayerBallKick(ps[1]);
      const x = s[0], k = [s[12], s[13]]; s[14] = s[15] = 0; Sim.move(W, s); s[10] += grav.x * W.pd; s[11] += grav.y * W.pd; s[12] = k[0]; s[13] = k[1]; vmax = Math.max(vmax, Math.hypot(s[10], s[11]));
      room.onGameTick(); const gx = W.goals.map((o) => o.a[0]); let r = 0; if (x > gx[0] && s[0] <= gx[0]) r = 2; else if (x < gx[1] && s[0] >= gx[1]) r = 1;
      if (r) { g[r - 1]++; room.onTeamGoal(r); reset(); room.onPositionsReset(); }
    } return g; } };
}

module.exports = function bot(check) {
  const W = Sim.load(JSON.parse(fs.readFileSync(path.join(DIR, 'maps/x1.hbs'), 'utf8')));
  { // remate derecho al arco: gol del rojo
    const s = new Float64Array(16); s[0] = 200; s[4] = 177; s[8] = -300; let r = 0; for (let t = 0; t < 90 && !r; t++) r = Sim.step(W, s, 1, t % 2, 0, 0);
    check('bot: el simulador mete el gol que tiene que meter', r === 1, r);
  }
  { // el rifle: dos patadas contra la pared, más fuerte que una sola y al arco
    const s = new Float64Array(16); s[0] = 60; s[1] = 148; s[2] = 1.8; s[6] = 2; s[4] = 60 - Math.cos(1.36) * 22; s[5] = 148 - Math.sin(1.36) * 22; s[8] = -300; s[9] = -120;
    const br = new Bot.Brain(W, 0, null), M = br.rifle(s, -1e9); let v = 0, r = 0;
    if (M) for (let t = 0; t < 90 && !r; t++) { const k = t < M.length ? M[t] : 0; r = Sim.step(W, s, k & 15, k >> 4, 0, 0); if (t === M.length - 3) v = Math.hypot(s[2], s[3]); }
    check('bot: el rifle sale más fuerte que una patada y entra', !!M && v > 9.9 && r === 1, [v, r].join());
  }
  const H = new Bot.Brain(W, 0, null, { noNet: true }); const humano = (s) => { const d = Math.hypot(s[0] - s[4], s[1] - s[5]); return d < 90 ? H.hit(s, 0, H.gx, H.gh * 0.6, 0) : H.meet(s, 0); };
  const a = sala('pro'); a.join(); const ga = a.play(3600 * 3, humano).slice();
  check('bot: en la sala juega y gana al jugador de prueba', ga[1] > 5 && ga[1] > ga[0], ga.join());
  check('bot: no corre más que un jugador', a.max().amax <= W.pa / W.pd + 1e-9 && a.max().vmax < W.pa * W.pd / (1 - W.pd) + 1.2, JSON.stringify(a.max()));
  check('bot: no inunda la sala de órdenes', a.calls.n < 3600 * 3 * 0.25, a.calls.n);
  a.ps.splice(1); a.room.onPlayerLeave(); const mem = a.out.filter((e) => e[0] === 'learn').pop();
  check('bot: guarda lo que aprendió', !!mem && mem[1].mem.a.length === 340 && mem[1].mem.b.length === 200 && mem[1].mem.n > 1000);
  { // práctica de rifles: los pone en cualquier lado y entran
    const r = sala('imbatible'); r.join(); r.room.onPlayerChat(r.ps[1], '!rifles'); r.play(60 * 90, () => 0); const t = r.said.filter((x) => /goles de/.test(x)).pop(), n = t ? t.match(/(\d+) goles de (\d+)/) : [0, 0, 1];
    check('bot: en la práctica mete los rifles', +n[2] >= 10 && n[1] / n[2] > 0.6, t); r.room.onPlayerChat(r.ps[1], '!jugar'); check('bot: vuelve a jugar', /Volvemos/.test(r.said.join()) && !r.out.some((e) => e[0] === 'learn' && e[1].mem.n > 99999)); }
  const b = sala('auto', mem && mem[1].mem); b.join(); check('bot: se acuerda al volver', b.said.some((t) => /acuerdo de cómo jugás/.test(t)) && b.said.some((t) => /se adapta/.test(t)), b.said.join('|'));
  check('bot: se acuerda de qué jugadas le sirven', !!mem && Object.keys(mem[1].mem.exp).length > 3 && mem[1].mem.err.length === 3);
  { const src = fs.readFileSync(path.join(DIR, '../host.js'), 'utf8'), f = new Function(src.slice(src.indexOf('  function botMem(raw)'), src.indexOf('  function readBot()')) + 'return botMem;')(), m = mem && JSON.parse(JSON.stringify(mem[1].mem));
    const ok = m && f(m), malo = m && f({ ...m, exp: { '__proto__x<b>': [1, 1], remateb0: [99, 999], x: 'no' }, err: ['a'] });
    check('bot: lo guardado vuelve entero y lo raro se descarta', ok && Object.keys(ok.exp).length === Object.keys(m.exp).length && Object.keys(malo.exp).join() === 'remateb0' && malo.exp.remateb0[0] === 1 && malo.err === undefined, ok && [Object.keys(ok.exp).length, Object.keys(m.exp).filter((k) => !ok.exp[k]).join()].join()); }
  { const Mod = require('module'), os = require('os'), file = path.join(os.tmpdir(), 'bot-mem-' + process.pid + '.json'), on = {}; let wc; const old = JSON.parse(JSON.stringify(mem[1].mem));
    fs.writeFileSync(file, JSON.stringify(old)); // el archivo de antes, con una sola memoria
    class W { constructor() { this.webContents = wc = { on() {}, once() {}, isLoading: () => true, executeJavaScript: async () => false }; } isDestroyed() { return false; } on() {} loadURL() { return Promise.resolve(); } destroy() {} hide() {} }
    const h = require(path.join(DIR, '../host.js')).create({ BrowserWindow: W, ipcMain: { on: (k, f) => { on[k] = f; } }, mapDirs: [path.join(DIR, 'maps')], botMemory: file });
    h.start({ bot: { level: 'pro' }, hostNick: 'Miclo', token: 'x' }); const ev = { sender: wc }; on['host:config'](ev); const p1 = Object.keys(ev.returnValue.bot.people).join();
    on['host:event']({ sender: wc }, 'learn', { who: 'Ana', mem: old }); on['host:event']({ sender: wc }, 'learn', { who: 'Miclo ', mem: { ...old, n: 5000 } });
    const i1 = h.botInfo('miclo'), i2 = h.botInfo('ANA'); h.botForget('miclo'); const i3 = h.botInfo('miclo'), i4 = h.botInfo('ana'); h.stop(); try { fs.unlinkSync(file); } catch (e) { /* ya está */ }
    check('bot: una memoria por persona, y la vieja no se pierde', p1 === 'miclo' && i1.samples === 5000 && i1.people === 2 && i2.samples === old.n && i3.samples === 0 && i4.samples === old.n, JSON.stringify([p1, i1, i2, i3, i4])); }
  b.room.onTeamGoal(1); check('bot: si le hacés un gol, sube de nivel', b.said.some((t) => /Paso a Difícil/.test(t)));
  check('bot: !nivel lo cambia', b.room.onPlayerChat(b.ps[1], '!nivel fácil') === false && b.said.some((t) => t === 'Nivel Fácil.'));
  const f = sala('facil'); f.join(); const gf = f.play(3600 * 3, humano); check('bot: en fácil se le puede ganar', gf[0] >= gf[1], gf.join());
};
