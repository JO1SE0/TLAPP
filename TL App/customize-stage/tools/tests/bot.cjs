'use strict';
/* El bot de entrenamiento: física, sala de mentira con física de verdad, y lo que recuerda. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.resolve(__dirname, '../../src/main/host-scripts');
const Sim = require(path.join(DIR, 'bot-sim.js')), Bot = require(path.join(DIR, 'bot-brain.js'));

const Play = require(path.join(DIR, 'bot-play.js')), Main = require(path.join(DIR, '../practice-main.js'));
/** La práctica sin la ventana: el bot manda teclas y el motor de prueba las aplica en el cuadro que sigue. */
function sala(level, mem, B = 1) {
  const map = fs.readFileSync(path.join(DIR, 'maps/x1.hbs'), 'utf8'), W = Sim.load(JSON.parse(map)), s = new Float64Array(16), out = [], g = [0, 0]; let bw = 0, hits = 0, orders = 0, over = 0, fr = 0;
  const bits = (w) => { const x = (w & 8 ? 1 : 0) - (w & 4 ? 1 : 0), y = (w & 2 ? 1 : 0) - (w & 1 ? 1 : 0); for (let d = 0; d < 9; d++) if (Math.sign(Sim.DX[d]) === x && Math.sign(Sim.DY[d]) === y) return d; return 0; };
  const back = (d) => (Sim.DY[d] < 0 ? 1 : 0) | (Sim.DY[d] > 0 ? 2 : 0) | (Sim.DX[d] < 0 ? 4 : 0) | (Sim.DX[d] > 0 ? 8 : 0);
  const on = Play.make(Sim, Bot, (m) => { out.push(m); if (m.t === 'keys') { bw = m.w; orders++; } if (m.t === 'put') { s.set(m.b, 0); s.set(m.p, 8); } });
  const reset = () => { s.fill(0); s[4] = -180; s[8] = 180; bw = 0; on({ t: 'fresh' }); };
  on({ t: 'init', map, level, who: 'Miclo', people: mem ? { miclo: mem } : {} }); reset();
  return { on, out, s, g, W, orders: () => orders, hits: () => hits,
    play: (ticks, think) => { let a = 0, n = 0, k = false; for (let t = 0; t < ticks; t++) {
      if (t % 5 === 0) a = think(s); const kick = a >> 4 && t % 5 < 4 ? 1 : 0, old = s[12]; const r = over ? 0 : Sim.step(W, s, a & 15, kick, bits(bw & 15), bw >> 4); if (kick && !old) k = true; n++; fr++;
      if (over) { if (!--over) reset(); } else if (r) { g[r - 1]++; over = 40; on({ t: 'goal', mine: r === 2 }); }
      if (fr % B === 0) { on({ t: 'tick', n, s: s.slice(0, 12), w: back(a & 15) | (kick ? 16 : 0), x: !!s[13], k, over: !!over, wait: false }); n = 0; k = false; }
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
  const a = sala('pro'), ga = a.play(3600 * 3, humano).slice();
  check('bot: juega y le gana al jugador de prueba', ga[1] > 5 && ga[1] > ga[0], ga.join());
  check('bot: no inunda de órdenes', a.orders() < 3600 * 3 * 0.5, a.orders());
  check('bot: sólo manda teclas que existen', a.out.filter((m) => m.t === 'keys').every((m) => m.w >= 0 && m.w < 32 && (m.w & 3) !== 3 && (m.w & 12) !== 12));
  check('bot: no se rompe nada en el camino', !a.out.some((m) => m.t === 'oops'), JSON.stringify(a.out.find((m) => m.t === 'oops')));
  { const t = sala('imbatible', null, 3); const q = t.play(3600 * 2, humano); check('bot: si la PC avanza de a 3 cuadros, igual juega', q[1] > q[0], q.join()); }
  a.on({ t: 'save' }); const sm = a.out.filter((m) => m.t === 'mem').pop(), mem = sm && JSON.parse(JSON.stringify(sm.mem));
  check('bot: guarda lo que aprendió', !!mem && mem.a.length === 340 && mem.b.length === 200 && mem.n > 1000);
  { // práctica de rifles: los pone en cualquier lado y entran
    const r = sala('imbatible'); r.out.length = 0; r.on({ t: 'mode', id: 'rifles' }); r.play(60 * 90, () => 0); const t = r.out.filter((m) => m.t === 'tally').pop();
    check('bot: en la práctica mete los rifles', !!t && t.n >= 10 && t.g / t.n > 0.6, JSON.stringify(t)); r.on({ t: 'mode', id: 'jugar' }); r.g.fill(0); r.play(3600, () => 0); check('bot: vuelve a jugar', r.g[1] > 3, r.g.join()); }
  { // un error del bot no se la lleva puesta
    const r = sala('imbatible'); let roto = ''; try { r.on({ t: 'tick' }); r.play(200, () => 1); } catch (e) { roto = String(e); } check('bot: un error suyo no corta la práctica', !roto && r.out.filter((m) => m.t === 'oops').length === 1 && r.out.some((m) => m.t === 'keys' && m.w > 0), roto); }
  const b = sala('auto', mem); check('bot: se acuerda al volver', b.out[0].t === 'ready' && b.out[0].known);
  check('bot: se acuerda de qué jugadas le sirven', !!mem && Object.keys(mem.exp).length > 3 && mem.err.length === 3);
  { const ok = Main.botMem(mem), malo = Main.botMem({ ...mem, exp: { '__proto__x<b>': [1, 1], remateb0: [99, 999], x: 'no' }, err: ['a'] });
    check('bot: lo guardado vuelve entero y lo raro se descarta', ok && Object.keys(ok.exp).length === Object.keys(mem.exp).length && Object.keys(malo.exp).join() === 'remateb0' && malo.exp.remateb0[0] === 1 && malo.err === undefined && Main.botMem({ a: [1] }) === null); }
  { const file = path.join(require('os').tmpdir(), 'bot-mem-' + process.pid + '.json'); fs.writeFileSync(file, JSON.stringify(mem)); // el archivo de antes, con una sola memoria
    const h = Main.create({ file }), p = h.pack('Miclo', { level: 'pro', mode: 'nada' }); h.learn('Ana', mem); h.learn('Miclo ', { ...mem, n: 5000 }); h.score('miclo', true); h.score('miclo', false); h.score('miclo', false);
    const i1 = h.info('miclo'), i2 = h.info('ANA'), i3 = h.forget('miclo'), i4 = h.info('ana'); try { fs.unlinkSync(file); } catch (e) { /* ya está */ }
    check('bot: una memoria por persona, y la vieja no se pierde', Object.keys(p.people).join() === 'miclo' && p.mode === 'jugar' && p.level === 'pro' && i1.samples === 5000 && i1.people === 2 && i2.samples === mem.n && i3.samples === 0 && i4.samples === mem.n, JSON.stringify([i1, i2, i3, i4]));
    check('bot: el marcador va aparte, por persona', i1.rec.g === 1 && i1.rec.c === 2 && i2.rec.g === 0 && i3.rec.c === 0); }
  b.on({ t: 'goal', mine: false }); check('bot: si le hacés un gol, sube de nivel', b.out.some((m) => m.t === 'level' && m.id === 'pro'));
  const f = sala('facil'), gf = f.play(3600 * 3, humano); check('bot: en fácil se le puede ganar', gf[0] >= gf[1], gf.join());
  { // la prueba de la PC: qué elige según lo que mide
    const P = require(path.join(DIR, '../pc-test.js')), m = (fps, mid, p99) => ({ fps, mid, p99, max: p99, frames: 1000 }), r = (...a) => a.map((x, i) => ({ id: ['completa', 'equilibrada', 'liviana'][i], m: x }));
    check('prueba de la PC: si aguanta todo, no toca nada', P.pickLevel(r(m(600, 1.6, 4)), 60) === 'completa');
    check('prueba de la PC: baja de a un escalón', P.pickLevel(r(m(90, 11, 25), m(260, 3.8, 6.5)), 60) === 'equilibrada' && P.pickLevel(r(m(50, 20, 40), m(55, 18, 38), m(100, 10, 18)), 60) === 'liviana');
    check('prueba de la PC: si bajar no cambia nada, deja lo lindo', P.pickLevel(r(m(50, 20, 40), m(52, 19, 39), m(53, 19, 38)), 60) === 'completa');
    check('prueba de la PC: tope sólo si saca tirones', P.pickCap(m(600, 1.6, 4), [], 60) === 0 && P.pickCap(m(500, 1.8, 12), [{ cap: 240, m: m(238, 4.2, 5) }], 60) === 240 && P.pickCap(m(500, 1.8, 12), [{ cap: 240, m: m(238, 4.2, 11) }], 60) === 0); }
};
