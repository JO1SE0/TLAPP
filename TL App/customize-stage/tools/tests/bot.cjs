'use strict';
/* El bot de entrenamiento: física, sala de mentira con física de verdad, y lo que recuerda. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.resolve(__dirname, '../../src/main/host-scripts');
const Sim = require(path.join(DIR, 'bot-sim.js')), Bot = require(path.join(DIR, 'bot-brain.js'));

function sala(level, mem, B = 1) {
  // Un HaxBall de mentira con lo que importa: avanza de a tandas de `B` cuadros, lo que el script ordena vale al terminar la tanda, y el empuje se suma después de mover.
  const map = fs.readFileSync(path.join(DIR, 'maps/x1.hbs'), 'utf8'), W = Sim.load(JSON.parse(map)), s = new Float64Array(16), G = new Float64Array(4);
  const ps = [{ id: 0, name: 'b', team: 0 }], out = [], said = [], g = [0, 0], calls = { n: 0 }, timers = []; let on = false, fr = 0, Q = [], vmax = 0, nv = 0, kick = 0, fast = 0, over = 0;
  const Later = { resolve: () => ({ then: (f) => Q.push(f) }) };
  const disc = (i) => ({ x: s[i], y: s[i + 1], xspeed: s[i + 2], yspeed: s[i + 3] });
  const put = (i, k) => (v) => { if (v.x != null) { s[i] = v.x; s[i + 1] = v.y; } if (v.xspeed != null) { s[i + 2] = v.xspeed; s[i + 3] = v.yspeed; } if (v.xgravity != null) { G[k] = v.xgravity; G[k + 1] = v.ygravity; } };
  const room = { getPlayerList: () => ps.slice(), getScores: () => (on ? {} : null), setPlayerTeam: (id, t) => { const p = ps.find((q) => q.id === id); if (p) p.team = t; }, setPlayerAdmin() {}, setCustomStadium() {}, setScoreLimit() {}, setTimeLimit() {}, setTeamsLock() {}, sendAnnouncement: (m) => said.push(m),
    startGame: () => { if (on) return; on = true; reset(); Q = []; room.onGameStart && room.onGameStart(); }, stopGame: () => { if (on) { on = false; room.onGameStop && room.onGameStop(); } },
    getDiscProperties: () => (on ? disc(0) : null), getPlayerDiscProperties: (id) => (on ? disc(id === 0 ? 8 : 4) : null),
    setDiscProperties: (_i, v) => { if (v.xspeed != null && v.x == null) kick = Math.max(kick, Math.hypot(v.xspeed - s[2], v.yspeed - s[3])); put(0, 0)(v); }, setPlayerDiscProperties: (_id, v) => { put(8, 2)(v); calls.n++; } };
  function reset() { s.fill(0); s[4] = -180; s[8] = 180; G.fill(0); }
  const w = { __TL_HOST: { bot: { level, people: mem ? { miclo: mem } : {} }, botMap: map }, TLHost: { emit: (t, d) => out.push([t, d]) } }; w.window = w; w.HBInit = () => room; w.setTimeout = (f) => timers.push(f); w.clearTimeout = (n) => { timers[n - 1] = null; }; w.setInterval = () => 0; Object.assign(w, { Math, Date });
  const run = (f) => new Function('window', 'module', 'HBInit', 'setTimeout', 'clearTimeout', 'navigator', 'Promise', 'setInterval', fs.readFileSync(path.join(DIR, f), 'utf8'))(w, undefined, w.HBInit, w.setTimeout, w.clearTimeout, undefined, Later, w.setInterval);
  for (const f of ['bot-sim.js', 'bot-base.js', 'bot-value.js', 'bot-rifles.js', 'bot-core.js', 'bot-wasm.js', 'bot-star.js', 'bot-brain.js', 'bot-room.js']) run(f);
  const later = () => { for (const f of timers.splice(0)) if (f) f(); };
  return { room, ps, out, said, s, g, calls, later, isOn: () => on, join: () => { ps.push({ id: 1, name: 'Miclo', team: 0 }); room.onPlayerJoin(ps[1]); }, max: () => ({ pasado: vmax / Math.max(1, nv), kick, fast }),
    play: (ticks, think) => { let a = 0; for (let t = 0; t < ticks; t++) {
      fr++; room.onGameTick();
      if (t % 5 === 0) a = think(s); if (Sim.act(W, s, 0, a & 15, a >> 4 && t % 5 < 4 ? 1 : 0)) room.onPlayerBallKick(ps[1]);
      const x = s[0], k = [s[12], s[13]]; s[14] = s[15] = 0; const px = s[8], py = s[9]; Sim.move(W, s, G); s[12] = k[0]; s[13] = k[1]; if (Math.hypot(s[4] - s[8], s[5] - s[9]) > 40) { const v = Math.hypot(s[8] - px, s[9] - py); if (v < 20) { nv++; if (v > W.pa / (1 - W.pd) + 0.05) vmax++; } } // pasarse un instante es un pelotazo o un choque; sostenido sería trampa
      if (fast < Math.hypot(s[2], s[3])) fast = Math.hypot(s[2], s[3]); const end = () => { if (fr % B === 0) for (const f of Q.splice(0)) f(); };
      if (over) { if (!--over) { reset(); room.onPositionsReset(); } end(); continue; }
      let r = 0; for (const o of W.goals) if ((x < o.a[0]) !== (s[0] < o.a[0]) && Math.abs(s[1]) < 64) r = o.a[0] < 0 ? 2 : 1;
      if (r) { g[r - 1]++; over = 40; room.onTeamGoal(r); }
      end();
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
  { // la regla del x1: de la pared derecho al arco no vale; derecho sí, y de la pared con toque en el medio también
    const b = new Bot.Brain(W, 1, null), s = new Float64Array(16), quieto = { k: 0, d: 0, n: 300 }; s[0] = -60; s[1] = -40; s[2] = -7; s[3] = -6; s[4] = 340; s[8] = 200; const w = b.fate(s); s[0] = -250; s[1] = 0; s[2] = -7; s[3] = 0; const d = b.fate(s), r = b.roll(s, quieto, quieto, 60); b.dirt = 1; const x = b.roll(s, quieto, quieto, 60);
    check('bot: el gol de pared no le sirve, el derecho sí', w <= 0 && d > 0.9 && r > 600 && x < 0, [w, d, r, x].join()); }
  { // el núcleo compilado tiene que dar lo mismo que el cerebro en JavaScript
    const WA = require(path.join(DIR, 'bot-wasm.js')); let n = 0, mal = 0, teclas = 0;
    for (let g = 0; g < 40; g++) {
      const b = new Bot.Brain(W, g % 2, null, { star: null }), c = WA.make(b), s = new Float64Array(16); if (!c) { mal = 1e9; break; }
      s[0] = (Math.random() - 0.5) * 700; s[1] = (Math.random() - 0.5) * 300; s[2] = (Math.random() - 0.5) * 12; s[3] = (Math.random() - 0.5) * 12; for (const i of [4, 8]) { s[i] = s[0] + (Math.random() - 0.5) * 200; s[i + 1] = (Math.random() - 0.5) * 300; }
      b.plans(s).forEach((p, i) => { for (const q of [0, 1]) if (b.act(s, q, p, 0) !== c.act(s, q, p, 0)) teclas++; const op = b.M[i % 5]; n++; if (!(Math.abs(b.roll(s, p, op, 66) - c.roll(s, p, op, 66)) < 2)) mal++; });
    }
    check('bot: el núcleo compilado piensa igual', teclas < n * 0.01 && mal < n * 0.02, [teclas, mal, n].join()); }
  { // el estilo: se queda con el que mejor le anda con esa persona, y no se le olvida
    const b = new Bot.Brain(W, 1, null, { ace: true }), usos = {}; b.pickStyle(); for (let i = 0; i < 120; i++) { usos[b.style] = (usos[b.style] || 0) + 1; b.judgeStyle(b.style === 3 || Math.random() < 0.4, 600); b.pickStyle(); }
    const c = new Bot.Brain(W, 1, JSON.parse(JSON.stringify(b.save())), { ace: true }); let tres = 0; for (let i = 0; i < 20; i++) { c.pickStyle(); if (c.style === 3) tres++; }
    check('bot: aprende qué estilo te complica más', usos[3] > 60 && tres > 15, JSON.stringify([usos, tres])); }
  const H = new Bot.Brain(W, 0, null, { noNet: true }); const humano = (s) => { const d = Math.hypot(s[0] - s[4], s[1] - s[5]); return d < 90 ? H.hit(s, 0, H.gx, H.gh * 0.6, 0) : H.meet(s, 0); };
  const a = sala('pro'); a.join(); const ga = a.play(3600 * 3, humano).slice();
  check('bot: en la sala juega y gana al jugador de prueba', ga[1] > 5 && ga[1] > ga[0], ga.join());
  check('bot: no corre más que un jugador', a.max().pasado < 0.04, JSON.stringify(a.max()));
  check('bot: patea con la misma fuerza que un jugador', Math.abs(a.max().kick - W.ks * W.bm) < 0.01, a.max().kick);
  { const t = sala('imbatible', null, 3); t.join(); t.play(3600 * 2, humano); check('bot: si la sala avanza de a 3 cuadros, igual patea normal', Math.abs(t.max().kick - W.ks * W.bm) < 0.01 && t.max().fast < 17, JSON.stringify(t.max())); }
  check('bot: no inunda la sala de órdenes', a.calls.n < 3600 * 3 * 0.25, a.calls.n);
  a.ps.splice(1); a.room.onPlayerLeave(); const mem = a.out.filter((e) => e[0] === 'learn').pop();
  check('bot: guarda lo que aprendió', !!mem && mem[1].mem.a.length === 340 && mem[1].mem.b.length === 200 && mem[1].mem.n > 1000);
  { // práctica de rifles: los pone en cualquier lado y entran
    const r = sala('imbatible'); r.join(); r.room.onPlayerChat(r.ps[1], '!rifles'); r.later(); r.play(60 * 90, () => 0); const t = r.said.filter((x) => /goles de/.test(x)).pop(), n = t ? t.match(/(\d+) goles de (\d+)/) : [0, 0, 1];
    check('bot: en la práctica mete los rifles', +n[2] >= 10 && n[1] / n[2] > 0.6, t); r.room.onPlayerChat(r.ps[1], '!jugar'); check('bot: vuelve a jugar', /Volvemos/.test(r.said.join()) && !r.out.some((e) => e[0] === 'learn' && e[1].mem.n > 99999)); }
  { // parar y arrancar: si lo paraste vos, no arranca solo; si terminó por goles, sí
    const r = sala('medio'); r.join(); r.play(200, () => 0); r.room.stopGame(); r.later(); const quieto = !r.isOn(); r.room.startGame(); const anda = r.isOn(); r.play(200, () => 0);
    r.room.onTeamVictory({}); r.room.stopGame(); const fin = !r.isOn(); r.later(); check('bot: parar y arrancar no se pisan', quieto && anda && fin && r.isOn(), [quieto, anda, fin, r.isOn()].join()); }
  { // comandos de la sala, y un error del bot no se la lleva puesta
    const r = sala('imbatible'); r.join(); r.play(100, () => 0); r.room.onPlayerChat(r.ps[1], '!parar'); const p = !r.isOn(); r.room.onPlayerChat(r.ps[1], '!empezar'); check('bot: !parar y !empezar andan', p && r.isOn());
    r.room.getDiscProperties = ((f) => { let n = 0; return () => { if (++n % 7 === 0) throw new Error('prueba'); return f(); }; })(r.room.getDiscProperties); let roto = ''; try { r.play(120, () => 1); } catch (e) { roto = String(e); } check('bot: un error adentro se anota y la sala sigue', r.isOn() && (r.out.some((e) => e[0] === 'oops') || /prueba/.test(roto)), roto); }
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
