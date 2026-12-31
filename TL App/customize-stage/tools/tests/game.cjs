/*
 * Pruebas de lo que vive DENTRO del juego (sin HaxBall ni Electron).
 *
 * Cada prueba arma la parte real del código (se recorta de game-preload.js,
 * look.js, etc.) con lo mínimo de alrededor y compara con lo esperado. Cubre lo
 * que ya se rompió alguna vez sin que se viera en una captura:
 *
 *   · La pastilla de arriba a la derecha: exactamente sonido, Menu y TL, del
 *     mismo tamaño y con el ícono centrado, con CADA tema (el engranaje volvió
 *     a aparecer como un cuadrado blanco por una regla de un tema).
 *   · El menú de TL: cada control manda un cambio que main acepta; abre, cierra
 *     (botón, click afuera, Esc), no se queda con el teclado; Deshacer en orden
 *     y guardado entre cargas.
 *   · El mapa chico: dibuja, se hace transparente, gira como la cancha.
 *   · El sonido de patada: falseo, patadas rápidas, confirmadas.
 *   · Las pelotas 3D: los 34 estilos con modelo y sin valores rotos.
 *   · La lista blanca de main y el caché del parche.
 *
 * Si está la variable HB_BUNDLE (ruta a un game-min.js de HaxBall) también se
 * prueba el parche del juego entero. El bundle no va en el repo.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const SRC = path.resolve(__dirname, '../../src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const between = (s, a, b) => { const i = s.indexOf(a); const j = s.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error(`no se encontró «${a.slice(0, 40)}»`); return s.slice(i, j); };

/** Carga un módulo de main con Electron simulado (store, themes). */
function loadMain(file) {
  const orig = Module._load;
  Module._load = function (r) {
    if (r === 'electron') return { app: { getPath: () => require('os').tmpdir(), isPackaged: false, getVersion: () => '0' } };
    return orig.apply(this, arguments);
  };
  try { return require(path.join(SRC, 'main', file)); } finally { Module._load = orig; }
}

const GP = read('main/game-preload.js');
const QM_CODE = between(GP, 'const QM_TEXTURES', '/* ------------------------------------------------------------------ *\n * Mapa chico');
const MINI_CODE = between(GP, 'const MINI_W = 220', '/* ------------------------------------------------------------------ *\n * Reproducción de replays');
const DISC_NAMES = between(GP, 'const DISC_NAMES = ', ';\n') + ';';
const KICK_CODE = between(GP, '  const F = () => view.__tvmF || {};', '  /*\n   * La sala de verdad.');
const MAIN = read('main/main.js');
const QUICK_CODE = between(MAIN, 'const QUICK_KEYS', "listen('game:quick-set'");
const cleanQuick = new Function(QUICK_CODE + ';return cleanQuick;')();

const HB_TEMPLATE = "<div class='game-view' tabindex='-1'><div class='buttons'><div class='sound-button-container' data-hook='sound'><div class='sound-slider' data-hook='sound-slider'><div class='sound-slider-bar-bg'><div class='sound-slider-bar'></div></div></div><button data-hook='sound-btn'><i class='icon-volume-up' data-hook='sound-icon'></i></button></div><button data-hook='menu'><i class='icon-menu'></i>Menu<span class='tooltip'>Toggle room menu [Escape]</span></button><button data-hook='settings'><i class='icon-cog'></i></button></div></div><div class='room-view' style='display:none'><button data-hook='rec-btn' onclick=\"this.classList.toggle('active')\">rec</button></div>";
const HB_CSS = '.game-view{position:absolute;inset:0}.game-view>.buttons{position:absolute;right:0;top:0;display:flex;height:35px}.game-view>.buttons button{background:#244967;color:#fff;font:bold 15px sans-serif;border:0;padding:0 10px}.sound-slider{display:none}.tooltip{display:none}';

function menuPage(config, themeCss) {
  return `<!doctype html><html><head><style>${HB_CSS}</style><style id="th">${themeCss || ''}</style></head>
<body style="margin:0;width:1280px;height:900px;background:#4a5a3e">${HB_TEMPLATE}
<script>
const state={config:${JSON.stringify(config)}};
let snd=1;document.querySelector('[data-hook=sound-btn]').onclick=()=>{snd=snd?0:1};
const gameSoundLevel=()=>snd;
window.SENT=[];
const ipcRenderer={send:(c,p)=>{window.SENT.push([c,JSON.stringify(p)]);if(c==='game:quick-set'){for(const g in p)Object.assign(state.config[g],p[g]);refreshQuickMenu();}}};
const assetUrl=()=>'';const safe=(f,...a)=>{try{return f(...a)}catch(e){console.error(e.message)}};
function syncMinimap(){}
const haxball={clampAvatar:(v)=>[...String(v||'')].slice(0,2).join(''),graphemes:(t)=>[...String(t||'')]};const notify=()=>{};let currentMapName='Futsal x4';
let ownDraw=0;
const lookfx={ballOverlay(g){g.fillStyle='#888';g.fill();}};
const discArt={has:(s)=>s!=='default',paint(g){g.fillStyle='#246';g.fillRect(20,20,24,24);}};
${DISC_NAMES}
${QM_CODE}
installQuickMenu(document);
</script></body></html>`;
}

module.exports = async function runGameChecks(check, browser) {
  const store = loadMain('store.js');
  const themes = loadMain('themes.js');
  const D = JSON.parse(JSON.stringify(store.DEFAULTS));
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tl-game-'));
  const write = (name, html) => { const f = path.join(tmp, name); fs.writeFileSync(f, html); return 'file://' + f; };

  /* ── La pastilla con cada tema ─────────────────────────────────── */
  {
    const p = await browser.newPage({ viewport: { width: 1280, height: 600 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(write('pill.html', menuPage(D, '')));
    const bad = [];
    for (const id of Object.keys(themes.BUILT_IN)) {
      let css = '';
      try { css = themes.gameCss(themes.palette(id), { hudScale: 1.3 }); } catch (e) { bad.push(`${id}: ${e.message}`); continue; }
      await p.evaluate((c) => { document.getElementById('th').textContent = c; }, css);
      const r = await p.evaluate(() => {
        const btns = [...document.querySelectorAll('.game-view>.buttons button')].filter((b) => getComputedStyle(b).display !== 'none');
        return {
          names: btns.map((b) => b.dataset.hook || (b.classList.contains('tvm-qm-btn') ? 'tl' : '?')).join(','),
          sizes: [...new Set(btns.map((b) => Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height)))].join('|'),
          off: Math.max(...btns.map((b) => { const i = b.querySelector('i,svg'); const a = b.getBoundingClientRect(); const c = i.getBoundingClientRect(); return Math.abs(c.left + c.width / 2 - a.left - a.width / 2) + Math.abs(c.top + c.height / 2 - a.top - a.height / 2); })),
          mask: btns.filter((b) => b.querySelector('i')).every((b) => getComputedStyle(b.querySelector('i')).webkitMaskImage.startsWith('url('))
        };
      });
      if (r.names !== 'sound-btn,menu,tl' || r.sizes !== '32x28' || r.off > 0.6 || !r.mask) bad.push(`${id}: ${JSON.stringify(r)}`);
    }
    check('pastilla: sonido, Menu y TL iguales y centrados con los 17 temas', bad.length === 0 && errs.length === 0, bad.concat(errs).join(' | '));
    // Los tres íconos de sonido de HaxBall.
    const icons = await p.evaluate(() => ['icon-volume-up', 'icon-volume-down', 'icon-volume-off'].map((c) => {
      const i = document.querySelector('[data-hook=sound-btn] i'); i.className = c; return getComputedStyle(i).webkitMaskImage.length > 30;
    }));
    check('pastilla: ícono para los tres volúmenes', icons.every(Boolean), JSON.stringify(icons));
    await p.close();
  }

  /* ── El menú de TL ─────────────────────────────────────────────── */
  {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    const url = write('menu.html', menuPage(JSON.parse(JSON.stringify(D)), ''));
    await p.goto(url);
    await p.evaluate(() => localStorage.removeItem('tvm_qm_undo'));
    await p.reload();
    await p.click('.tvm-qm-btn');
    const open1 = await p.evaluate(() => !document.querySelector('#tvm-qm .qm-panel').hidden);
    await p.mouse.click(300, 500);
    const closedOut = await p.evaluate(() => document.querySelector('#tvm-qm .qm-panel').hidden);
    await p.click('.tvm-qm-btn');
    await p.keyboard.press('Escape');
    const closedEsc = await p.evaluate(() => document.querySelector('#tvm-qm .qm-panel').hidden);
    await p.click('.tvm-qm-btn');
    await p.click('.tvm-qm-btn');
    const closedBtn = await p.evaluate(() => document.querySelector('#tvm-qm .qm-panel').hidden);
    check('menú: abre y cierra (botón, click afuera, Esc)', open1 && closedOut && closedEsc && closedBtn, JSON.stringify({ open1, closedOut, closedEsc, closedBtn }));

    // Cada pestaña y, en cada una, cada control (en las tiras, el segundo y el
    // primero de la lista); nada se queda con el foco del teclado.
    await p.click('.tvm-qm-btn');
    const tabNames = await p.$$eval('#tvm-qm .qm-tab', (b) => b.map((x) => x.textContent));
    const tabsOk = tabNames.join(',') === 'Vista,Fichas,Pelota,Sonido,Mapa,Vos,Partido';
    let clicked = 0;
    let oneVisible = true;
    for (let ti = 0; ti < tabNames.length; ti++) {
      await (await p.$$('#tvm-qm .qm-tab'))[ti].click();
      const vis = await p.$$eval('#tvm-qm .qm-pane', (ps) => ps.filter((x) => !x.hidden).length);
      if (vis !== 1) oneVisible = false;
      const sel = '#tvm-qm .qm-pane:not([hidden]) :is(.qm-tg, .qm-seg b, .qm-sw i)';
      const n = await p.evaluate((s) => document.querySelectorAll(s).length, sel);
      for (let k = 0; k < n; k++) {
        const els = await p.$$(sel);
        if (k >= els.length || !(await els[k].isVisible())) continue;
        await els[k].scrollIntoViewIfNeeded();
        await els[k].click();
        clicked++;
      }
      for (const st of await p.$$('#tvm-qm .qm-pane:not([hidden]) .qm-strip')) {
        const its = await st.$$('.qm-it');
        for (const it of [its[1], its[0]]) { if (!it) continue; await it.scrollIntoViewIfNeeded(); await it.click(); clicked++; }
      }
      for (const sl of await p.$$('#tvm-qm .qm-pane:not([hidden]) .qm-sl')) {
        if (!(await sl.isVisible())) continue;
        await sl.scrollIntoViewIfNeeded();
        const bb = await sl.boundingBox();
        await p.mouse.move(bb.x + 4, bb.y + 9); await p.mouse.down(); await p.mouse.move(bb.x + bb.width * 0.9, bb.y + 9, { steps: 4 }); await p.mouse.up();
        clicked++;
      }
    }
    check('menú: siete pestañas y un grupo a la vista por vez', tabsOk && oneVisible, `${tabNames.join(',')} · uno por vez: ${oneVisible}`);
    const sent = await p.evaluate(() => window.SENT.filter((x) => x[0] === 'game:quick-set').map((x) => x[1]));
    const rejected = sent.map(JSON.parse).filter((pt) => JSON.stringify(cleanQuickWrap(pt)) !== JSON.stringify(pt));
    function cleanQuickWrap(pt) { return cleanQuick(pt); }
    // Lo que importa: que el foco nunca quede DENTRO del menú (las flechas son del juego).
    const focus = await p.evaluate(() => { const a = document.activeElement; return a && document.getElementById('tvm-qm').contains(a) ? 'menú: ' + a.tagName + '.' + a.className : 'fuera'; });
    check('menú: cada control manda un cambio que main acepta', clicked > 40 && sent.length >= clicked - 2 && rejected.length === 0, `${clicked} tocados, ${sent.length} enviados${rejected.length ? ', rechazados: ' + rejected.map((x) => JSON.stringify(x)).join(' ') : ''}`);
    check('menú: no se queda con el teclado', focus === 'fuera', `foco ${focus}`);

    // Deshacer: en orden y guardado.
    const stack = await p.evaluate(() => JSON.parse(localStorage.getItem('tvm_qm_undo') || '[]').length);
    await p.reload();
    await p.click('.tvm-qm-btn');
    const after = await p.evaluate(() => ({ label: document.querySelector('#tvm-qm .qm-undo').title, dis: document.querySelector('#tvm-qm .qm-undo').disabled }));
    check('menú: Deshacer queda guardado al recargar', stack === 30 && !after.dis && /Deshacer «/.test(after.label), `${stack} guardados, botón «${after.label}»`);
    let undone = 0;
    while (!(await p.evaluate(() => document.querySelector('#tvm-qm .qm-undo').disabled)) && undone < 40) { await p.click('#tvm-qm .qm-undo'); undone++; }
    const left = await p.evaluate(() => JSON.parse(localStorage.getItem('tvm_qm_undo') || '[]').length);
    check('menú: Deshacer se vacía de a uno', undone === 30 && left === 0, `${undone} deshechos, quedan ${left}`);
    check('menú: sin errores', errs.length === 0, errs.slice(0, 3).join(' | '));
    await p.close();
  }

  /* ── El mapa chico ─────────────────────────────────────────────── */
  {
    const html = `<!doctype html><html><body style="margin:0;width:1280px;height:720px;background:#3d6e36">
<canvas id="g" width="1280" height="720" style="width:1280px;height:720px;position:absolute;left:0;top:0"></canvas>
<script>
const state={config:{pitch:{minimap:true}}};const safe=(f,...a)=>{try{return f(...a)}catch(e){console.error(e.message)}};
const gameDocument=()=>document;const gameWindow=()=>window;const myNick=()=>'Yo';const canonicalTeam=(s)=>s;
const currentStadium={};const pitchBounds=()=>({halfW:370,halfH:170});const matchGeom=()=>null;const tracker={};const peers=new Map([['Club',{name:'Club'}]]);
${MINI_CODE}
const f={world:'w',discs:'d',pos:'p',players:'pl',disc:'di',team:'t',name:'n'};
const mk=(n,team,x,y)=>({n,t:{n:team},di:{p:{x,y}}});
window.players=[mk('Yo','Red',-100,20),mk('Club','Red',-200,-80),mk('Ri','Blue',150,40),mk('Va','Blue',260,-60)];
window.room={pl:players};window.match={w:{d:[{p:{x:-30,y:10}}]}};
const g=document.getElementById('g').getContext('2d');g.setTransform(1.4,0,0,1.4,640,360);
window.__tvmView=g.getTransform();window.__tvmViewCv=document.getElementById('g');
window.tick=()=>{minimap.at=0;minimapTick(f,room,match);};
window.topColor=()=>{const c=minimap.cv,x=c.getContext('2d');const d=x.getImageData(0,0,c.width,c.height/2).data;let b=0,r=0;for(let i=0;i<d.length;i+=4){if(d[i+2]>200&&d[i]<120)b++;if(d[i]>200&&d[i+2]<140&&d[i+1]<140)r++}return b>r?'azul':'rojo'};
syncMinimap();
</script></body></html>`;
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(write('mini.html', html));
    const r = await p.evaluate(() => {
      const out = {};
      tick(); tick();
      out.visible = !minimap.el.hidden && minimap.cv.width > 0;
      players[3].di.p = { x: 400, y: 200 }; window.__tvmView = document.getElementById('g').getContext('2d').getTransform(); tick();
      out.fade = minimap.el.classList.contains('fade');
      players[3].di.p = { x: 260, y: -60 }; tick(); tick();
      out.unfade = !minimap.el.classList.contains('fade');
      window.__tvmVertOn = true; window.__tvmRot = -Math.PI / 2; tick(); out.red = topColor();
      window.__tvmRot = Math.PI / 2; tick(); out.blue = topColor();
      window.__tvmVertOn = false; window.__tvmRot = 0;
      for (const st of ['grass', 'dark', 'lines']) { state.config.pitch.miniStyle = st; syncMinimap(); tick(); }
      for (const c of ['br', 'bl', 'tl']) { state.config.pitch.miniCorner = c; syncMinimap(); tick(); out[c] = Math.round(minimap.el.getBoundingClientRect().left) < 640 ? 'izq' : 'der'; }
      state.config.pitch.minimap = false; syncMinimap(); out.off = !document.getElementById('tvm-mini');
      return out;
    });
    check('mapa chico: dibuja, se hace transparente y vuelve', r.visible && r.fade && r.unfade, JSON.stringify(r));
    check('mapa chico: en la vertical gira como la cancha (rojo y azul)', r.red === 'azul' && r.blue === 'rojo', `rojo ve arriba al ${r.red}, azul ve arriba al ${r.blue}`);
    check('mapa chico: esquinas, estilos y apagado', r.br === 'der' && r.bl === 'izq' && r.tl === 'izq' && r.off && errs.length === 0, JSON.stringify(r) + errs.join(' | '));
    await p.close();
  }

  /* ── Los replays: el parche y los saltos (con un juego de juguete) ── */
  {
    const gp = loadMain('game-patch.js');
    // Mismas formas que el bundle, con otros nombres y saltos de línea en el medio.
    const toy = `class Rd{constructor(a,b){this.s=a;this.Ua=b;this.p=0}F(){return this.s.getUint8(this.p++)}N(){let a=this.s.getInt32(this.p);this.p+=4;return a}}
class Wr{static ka(a){let b=new Wr;b.s=new DataView(new ArrayBuffer(a));b.a=0;return b}R(a){this.s.setInt32(this.a,a);this.a+=4}Vg(){let a=new ArrayBuffer(this.a),b=new Uint8Array(this.s.buffer,this.s.byteOffset,this.a);(new Uint8Array(a)).set(b);return a}}
class Sala{constructor(){this.x=0;this.v=1}ha(a){a.R(this.x);a.R(this.v)}na(a){this.x=a.N();this.v=a.N()}A(){this.x=(this.x*31+this.v)|0}}
class Ev{constructor(a){this.k=a}apply(a){a.v+=this.k}}
class Gra{constructor(a,b){this.Rf=Wr.ka(16384);this.version=b;let c=this.oh=
a.Y;this.zj=a;a.T.ha(this.Rf);let d=this}}
class Rep{constructor(s){this.hi=0;this.Pl=1;this.Pd=-1;this.Bf=6E3;this.uh=1E3/60;this.Ec=.06;this.hc=null;this.T=new Sala;this.Sc=new Rd(s,!1);this.Ji()}dm(){var a=this.Sc;0<a.s.byteLength-a.p?(this.vg+=a.F(),this.ug=new Ev(a.F())):this.ug=null}
A(){var a=window.performance.now(),b=a-this.hi;this.hi=a;0<this.Pd?(this.Ub+=1E4,this.Ub>this.Pd&&(this.Ub=this.Pd,this.Pd=-1)):this.Ub+=b*this.Pl;a=this.Bf*this.uh;this.Ub>a&&(this.Ub=a);b=this.Ub*this.Ec;a=b|0;for(this.Nk=b-a;this.Y<a;){for(;null!=this.ug&&this.vg==this.Y;)b=this.ug,b.apply(this.T),null!=this.hc&&this.hc(b),this.dm();this.Y++;this.T.A(1)}}Ji(){this.vg=0;this.Ub=this.Y=this.Sc.p=0;this.T.na(this.Sc);this.dm()}}
class Bar{constructor(a){let d=this;this.lg=!1;this.q=[];this.Gq=()=>this.q.push("calla");this.El=()=>this.q.push("limpia");window.__tvmReplay={player:a,playing:!1,set:function(s){var i=0}};let k={offsetLeft:0,clientWidth:100};k.onclick=function(t){a.Qr((t.pageX-k.offsetLeft)/k.clientWidth*a.uh*a.Bf);d.lg||(d.lg=!0,d.Gq(),d.
El())}}}`;
    const out = gp.patchReplayTools(toy);
    check('replays: el parche encuentra las piezas aunque cambien los nombres', out.applied && out.fields.replayState.pos === 'p' && out.fields.replayState.load === 'na', out.reason);
    check('replays: sin las piezas, el juego queda como estaba', (() => { const r = gp.patchReplayTools('var a=1;'); return !r.applied && r.source === 'var a=1;'; })());

    const win = { performance: { now: () => 0 } };
    const G = new Function('window', `${out.source};return {Rep,Bar}`)(win);
    // Estado inicial y un evento cada tanto (algunos en el mismo cuadro).
    const bytes = [0, 0, 0, 1, 0, 0, 0, 3]; let r = 5; for (let i = 0; i < 400; i++) { r = (r * 73 + 41) % 251; bytes.push(i % 9 === 0 ? 0 : r % 40, r % 7); }
    const data = () => new DataView(new Uint8Array(bytes).buffer);
    const player = new G.Rep(data()); const bar = new G.Bar(player);
    const R = { last: 'hi', seek: 'Pd', clock: 'Ub', speed: 'Pl', total: 'Bf', msPerFrame: 'uh', framesPerMs: 'Ec', frame: 'Y', next: 'ug', nextFrame: 'vg', room: 'T', read: 'dm', step: 'A', rewind: 'Ji' };
    const code = between(GP, '/** Un reproductor aparte sobre la misma grabación', '/** El recorrido de esta grabación') + between(GP, '/** El último milisegundo al que se puede ir. */', 'function replaySeeking() {').replace(/\/\*\* `true` mientras[\s\S]*$/, '') + between(GP, '/** Un cuadro de simulación', '/** Quiénes están en cancha');
    const kit = { R, player, st: out.fields.replayState, ctl: win.__tvmReplay, doc: { getElementById: () => null } };
    const env = { replayPlayer: () => kit, replayKit: () => kit, resetTrail() {}, safe: () => {}, winUi: {}, log: (...a) => { throw new Error(a.join(' ')); }, scan: { player, frames: [] }, seekMuteUntil: 0 };
    const H = new Function(...Object.keys(env), code + ';return {twinPlayer, stepReplay, seekReplay, replayEnded, replayEnd}')(...Object.values(env));
    const twin = H.twinPlayer(kit); const truth = new Map();
    while (twin.Y < 6000) { truth.set(twin.Y, `${twin.T.x}/${twin.T.v}/${twin.vg}/${twin.Sc.p}`); if (twin.Y % 300 === 0) env.scan.frames.push({ frame: twin.Y, at: twin.__at, base: twin.__base, bytes: kit.ctl.save(twin.T) }); H.stepReplay(twin, R); }
    check('replays: el recorrido no toca lo que se está mirando', player.Y === 0 && player.T.x === 1, String(player.Y));
    let bad = 0, most = 0; r = 11;
    for (let i = 0; i < 300; i++) {
      r = (r * 7919 + 13) % 5999; const from = player.Y; H.seekReplay(r * 1000 / 60 + 1); const start = player.Y; player.A();
      if (`${player.T.x}/${player.T.v}/${player.vg}/${player.Sc.p}` !== truth.get(player.Y) || Math.abs(player.Y - r) > 1 || player.Pd > 0) bad++;
      if (r < from) most = Math.max(most, player.Y - start);
    }
    check('replays: 300 saltos caen exactos, y para atrás nunca se rehace más de 5 s', bad === 0 && most <= 301, `${bad} mal, hasta ${most} cuadros`);
    check('replays: cada salto avisa al juego como su propia barra', bar.q.join() === 'calla,limpia' && bar.lg === true, bar.q.join());
    H.seekReplay(1e9); player.A();
    check('replays: se reconoce el final', H.replayEnded(kit) === true && player.Y >= 5999);
    H.seekReplay(-50); player.A();
    check('replays: se vuelve al principio', player.Y === 0 && !H.replayEnded(kit));
  }
  /* ── Lo que ve el que no es admin, y los colores de los goles ──── */
  {
    const isAdmin = new Function(between(GP, 'function isAdmin(doc) {', '\n}\n') + '\n};return isAdmin;')();
    const doc = (cls) => ({ querySelector: (q) => (q === '.room-view.admin' ? cls.includes('admin') || null : {}) });
    check('sala: sólo el admin cuenta como admin', isAdmin(doc('room-view admin')) && !isAdmin(doc('room-view')));
    check('sala: sin admin, sus botones no se ven', /\.room-view:not\(\.admin\) > \.container \.admin-only/.test(read('main/windows-ui.js')));
    check('replays: la marca de gol lleva el color del que lo hizo', /marker\.k1 \{ background: \$\{p\.blue\}/.test(read('main/themes.js')) && /marker\.k2 \{ background: \$\{p\.red\}/.test(read('main/themes.js')));
  }

  /* ── El sonido de patada (simulado en Node) ────────────────────── */
  {
    const run = (scenario) => {
      let t = 0; const timers = []; const sounds = [];
      const env = {
        view: { __tvmF: { playerId: 'Z', disc: 'I', pos: 'a', radius: 'V', world: 'va', discs: 'H', game: 'M', matchRoom: 'Sa', clock: 'Nc', kickKey: 1 }, __tvmKickDefault: () => sounds.push(t), localStorage: { getItem: () => '0' }, document: {} },
        lastRenderer: { __tvmMe: { Z: 7 } }, real: { room: { id: 'real' } },
        replaySeeking: () => false, playHitSound: () => { sounds.push(t); return true; },
        liveSettings: () => null, realKick: () => {}, realActive: () => false, soundHookSeen: false, log: () => {},
        performance: { now: () => t },
        setTimeout: (fn, ms) => { timers.push({ at: t + ms, fn }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; }
      };
      const view = new Function(...Object.keys(env), KICK_CODE + '; return view;')(...Object.values(env));
      view.__tvmRoom = () => {};
      const tick = (ms) => { t += ms; for (const x of timers) if (x.fn && x.at <= t) { const f = x.fn; x.fn = null; f(); } };
      const mk = (ballX, clock, copy = true) => ({ player: { Z: 7, I: { a: { x: 0, y: 0 }, V: 15 } }, match: { Sa: copy ? { id: 'copy' } : env.real.room, Nc: clock, va: { H: [{ a: { x: ballX, y: 0 }, V: 10 }] } } });
      const key = (d) => view.__tvmKickKey(d ? 16 : 0);
      t = 500; scenario({ view, tick, mk, key });
      return sounds.map((x) => Math.round(x - 500));
    };
    const F = 1 / 60;
    const normal = run(({ view, tick, mk, key }) => { key(true); tick(16); for (let i = 0; i < 5; i++) { const k = mk(25, 10); view.__tvmKickAt(k.player, k.match); tick(16); } key(false); tick(80); const c = mk(25, 10, false); view.__tvmKick(c.player, { M: c.match }); });
    const falseo = run(({ view, tick, mk, key }) => { key(true); tick(16); for (let i = 0; i < 4; i++) { const k = mk(28.5, 20); view.__tvmKickAt(k.player, k.match); tick(16); } key(false); tick(300); });
    const borde = run(({ view, tick, mk, key }) => { key(true); tick(16); const k = mk(28.5, 30); view.__tvmKickAt(k.player, k.match); tick(16); key(false); tick(70); const c = mk(28.5, 30, false); view.__tvmKick(c.player, { M: c.match }); });
    const rapidas = run(({ view, tick, mk, key }) => { for (let n = 0; n < 5; n++) { key(true); for (let i = 0; i < 2; i++) { const k = mk(25, 50 + n * 6 * F); view.__tvmKickAt(k.player, k.match); tick(16); } key(false); tick(68); } for (let n = 0; n < 5; n++) { const c = mk(25, 50 + n * 6 * F, false); view.__tvmKick(c.player, { M: c.match }); } });
    const host = run(({ view, mk }) => { const c = mk(25, 90, false); view.__tvmKick(c.player, { M: c.match }); });
    check('patada: suena al instante y una sola vez', normal.length === 1 && normal[0] <= 16, JSON.stringify(normal));
    check('patada: el falseo no suena', falseo.length === 0, JSON.stringify(falseo));
    check('patada: la del borde suena al confirmarse', borde.length === 1, JSON.stringify(borde));
    check('patada: cinco rápidas suenan cada una a tiempo', rapidas.length === 5 && rapidas.every((x, i) => x === i * 100), JSON.stringify(rapidas));
    check('patada: siendo host suena la confirmada', host.length === 1, JSON.stringify(host));
  }

  /* ── Las pelotas 3D ───────────────────────────────────────────── */
  {
    const M = require(path.join(SRC, 'main', 'ball-models.js'));
    const styles = Object.keys(JSON.parse(between(GP, 'const QM_BALLS', '\n').match(/Object\.entries\((\{.*\})\)/)[1]));
    const bad = [];
    for (const st of styles) {
      if (!M.has(st)) { bad.push(`${st}: sin modelo`); continue; }
      // Los de calcomanía reciben la miniatura; acá, un dibujo de prueba (un círculo blanco).
      let deco = null;
      if (M.usesDecal(st)) {
        const S = 64, data = new Uint8ClampedArray(S * S * 4);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = (y * S + x) * 4; const on = Math.hypot(x - 32, y - 32) < 14; data[k] = data[k + 1] = data[k + 2] = on ? 255 : 30; data[k + 3] = 255; }
        deco = { size: S, data };
      }
      // Los planetas y las frutas reciben la foto entera.
      if (M.usesMap(st)) {
        const w = 64, h = 32, data = new Uint8ClampedArray(w * h * 4);
        for (let k = 0; k < w * h * 4; k++) data[k] = k % 4 === 3 ? 255 : (k * 37) % 256;
        deco = { w, h, data };
      }
      const tex = M.bake(st, deco, '#e56b6b');
      if (!tex || tex.data.length !== 6 * M.N * M.N * 3) { bad.push(`${st}: tamaño`); continue; }
      let flat = true; const d = tex.data;
      for (let i = 3; i < d.length; i += 3) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) { flat = false; break; }
      if (flat) bad.push(`${st}: color único`);
    }
    check(`pelotas 3D: los ${styles.length} estilos con modelo y dibujo`, styles.length >= 30 && bad.length === 0, bad.join(', '));
    let worst = 0;
    for (let k = 0; k < 20000; k++) {
      let q = [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1]; const l = Math.hypot(...q); q = q.map((x) => x / l);
      const [qx, qy, qz] = q; const ax = Math.abs(qx), ay = Math.abs(qy), az = Math.abs(qz); let face, s, t;
      if (ax >= ay && ax >= az) { if (qx > 0) { face = 0; s = -qz / ax; } else { face = 1; s = qz / ax; } t = -qy / ax; } else if (ay >= az) { if (qy > 0) { face = 2; s = qx / ay; t = qz / ay; } else { face = 3; s = qx / ay; t = -qz / ay; } } else if (qz > 0) { face = 4; s = qx / az; t = -qy / az; } else { face = 5; s = -qx / az; t = -qy / az; }
      const dd = M.texelDir(face, s, t); worst = Math.max(worst, Math.hypot(dd[0] - qx, dd[1] - qy, dd[2] - qz));
    }
    const b3 = read('main/ball-3d.js');
    check('pelotas 3D: el mapa se lee igual que se pinta', worst < 1e-9 && b3.includes('function sphereCube'), `error ${worst}`);
  }

  /* ── Lista blanca de main ─────────────────────────────────────── */
  {
    const ok = [{ visual: { pitchLight: 'vignette' } }, { pitch: { minimap: true, miniSize: 1.2 } }, { visual: { ballColor: '#ecd593' } }, { perf: { vertical: true } }, { perf: { view3d: true } }];
    const no = [{ visual: { pitchLight: 'noexiste' } }, { visual: { ballColor: 'red;x' } }, { pitch: { possessionBar: 'si' } }, { perf: { view3d: 'si' } }, { voice: { mode: 'open' } }, { pitch: { miniSize: 9 } }];
    const okR = ok.every((pt) => JSON.stringify(cleanQuick(pt)) === JSON.stringify(pt));
    const noR = no.every((pt) => cleanQuick(pt) === null);
    check('main: acepta lo válido y rechaza lo raro', okR && noR, JSON.stringify({ okR, noR }));
    const missing = [];
    const K = new Function(QUICK_CODE + ';return QUICK_KEYS;')();
    for (const g of Object.keys(K)) for (const k of Object.keys(K[g])) if (!(store.DEFAULTS[g] && k in store.DEFAULTS[g])) missing.push(`${g}.${k}`);
    check('main: cada opción del menú tiene valor de fábrica', missing.length === 0, missing.join(', '));
    {
      const pal = themes.palette('toda');
      const up = themes.gameCss(pal, { scoreboard: 'default', scoreboardScale: 1.3 });
      const down = themes.gameCss(pal, { scoreboard: 'default', scoreboardScale: 1.3, scoreboardPos: 'bottom' });
      const ok = !/order: 9/.test(up) && /transform-origin: top center/.test(up)
        && /order: 9/.test(down) && /bottom: 0 !important/.test(down) && /transform-origin: bottom center/.test(down)
        && D.appearance.scoreboardPos === 'top' && D.visual.pitchBright === 1 && D.visual.pitchContrast === 1
        && /tvm-sb-fixed/.test(GP) && /contrast\(\$\{visual\.contrast/.test(GP);
      check('marcador abajo y brillo/contraste: CSS, valores de fábrica y respaldo', ok);
    }

  /* ── La posesión en el marcador ───────────────────────────────── */
  {
    const CARD = between(GP, 'function newCard()', '/** La distancia recorrida y la posesión');
    const TICK = between(GP, 'function cardTick(card, f, room, advanced)', '/** El identificador de equipo');
    const POSS = between(GP, 'let possAt = 0;', 'function onRealStep(view, room) {');
    const html = `<!doctype html><html><body><div class="game-state-view"><div class="bar">2-1</div></div><script>
      const state = { config: { pitch: {}, appearance: {} } };
      const cardNames = new WeakMap();
      const canonicalTeam = (t) => t;
      const tracker = { card: null };
      ${CARD}
      ${TICK}
      ${POSS}
      tracker.card = newCard();
    </script></body></html>`;
    const p = await browser.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(write('poss.html', html));
    const r = await p.evaluate(() => {
      const c = tracker.card;
      cardTouch(c, 'a', 'Red');
      cardTick(c, { players: 'pl' }, { pl: [] }, 6000);
      cardTouch(c, 'z', 'Blue');
      cardTick(c, { players: 'pl' }, { pl: [] }, 4000);
      paintPossession(document, c);
      const line = document.getElementById('tvm-poss');
      const grow = line ? [line.firstChild.style.flexGrow, line.lastChild.style.flexGrow].join('/') : '';
      state.config.pitch.possessionBar = false; paintPossession(document, c);
      return { grow, inBar: line && line.parentNode.className, off: line && line.hidden };
    });
    check('posesión: cuenta por equipo, línea 60/40 adentro del marcador y se apaga', r.grow === '60/40' && r.inBar === 'bar' && r.off && errs.length === 0, JSON.stringify(r) + errs.join('|'));
    await p.close();
  }
  }

  /* ── El «Loading» de HaxBall no es una pantalla ─────────────── */
  {
    const src = between(GP, 'function isBootDialog(doc) {', '\nfunction currentView');
    const p = await browser.newPage(); await p.goto('about:blank');
    const is = (h) => p.evaluate(([c, x]) => { document.body.innerHTML = x; return new Function(`${c};return isBootDialog(document)`)(); }, [src, h]);
    const a = [await is('<div><div class="loader-view"><div class="dialog"><h1>Loading</h1><div class="loader"></div></div></div></div>'), await is('<div><div class="simple-dialog-view"><div class="dialog"><h1>Cargando</h1></div></div></div>'),
      await is('<div><div class="simple-dialog-view"><div class="dialog"><h1>Loading failed</h1><button>Ok</button></div></div></div>'), await is('<div><div class="simple-dialog-view"><div class="dialog"><h1>Captcha</h1><iframe></iframe></div></div></div>'), await is('<div><div class="game-view"><div class="dialog"><h1>Loading</h1></div></div></div>')];
    check('juego: el «Loading» se toma como carga, los carteles de verdad no', a.join() === 'true,true,false,false,false', a.join());
    await p.close();
  }

  /* ── Controles en vivo ─────────────────────────────────────── */
  {
    const src = between(GP, 'const liveKeys = {', '/** Convierte el texto del storage');
    const hs = fs.readFileSync(path.join(__dirname, '../../src/main/haxball-settings.js'), 'utf8');
    const html = `<!doctype html><body><input id=chat><script>
const module={exports:{}};(function(module){${hs}})(module);const haxball=module.exports;
const safe=(f,...a)=>{try{return f(...a)}catch(e){console.error(e.message)}};const state={config:{keys:{}}};
let store=new Map(Object.entries(haxball.HAXBALL_KEYS)),index=null;const liveSettings=()=>index;
const inst={zz:store};let guardado=0;const real=()=>new Map([[haxball.KEYS_KEY,{get:()=>inst,set:()=>{guardado++}}]]);
let engine=null;window.LOG=[];const act=(c)=>(engine||store).get(c);
document.addEventListener('keydown',e=>{const a=act(e.code);if(a)LOG.push('+'+a)});document.addEventListener('keyup',e=>{const a=act(e.code);if(a)LOG.push('-'+a)});
${src}
<\/script>`.replace('<\\/script>', '</script>').replace('<\/script>', '</script>');
    const p = await browser.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(write('teclas.html', html));
    const set = (k) => p.evaluate((x) => { state.config.keys = x; applyKeysLive(document); }, k);
    const mine = { KeyI: 'Up', KeyK: 'Down', KeyJ: 'Left', KeyL: 'Right', KeyP: 'Kick', KeyW: 'Kick' };
    // 1: el juego deja tocar su mapa.
    await p.evaluate(() => { index = real(); }); await set({}); await set(mine);
    await p.keyboard.press('KeyI'); await p.keyboard.press('KeyW'); await p.keyboard.press('ArrowUp');
    const one = await p.evaluate(() => ({ log: LOG.splice(0).join(' '), puente: liveKeys.bridge, guardado }));
    check('controles: cambian en el acto, sin salir de la sala', one.log === '+Up -Up +Kick -Kick' && !one.puente && one.guardado === 1, JSON.stringify(one));
    // 2: HaxBall cambió por dentro y el mapa no aparece: se traduce la tecla.
    await p.reload(); await p.evaluate(() => { engine = new Map(Object.entries(haxball.HAXBALL_KEYS)); index = new Map(); }); await set({}); await set(mine);
    await p.keyboard.press('KeyI'); await p.keyboard.press('KeyW'); await p.keyboard.press('ArrowUp');
    await p.keyboard.down('KeyP'); await p.keyboard.down('KeyW'); await p.keyboard.up('KeyP'); await p.keyboard.up('KeyW');
    const two = await p.evaluate(() => ({ log: LOG.splice(0).join(' '), puente: liveKeys.bridge }));
    await p.focus('#chat'); await p.keyboard.type('hip'); const chat = await p.evaluate(() => [document.querySelector('#chat').value, LOG.splice(0).filter((x) => x === '+Up' || x === '+Kick').length]);
    await p.evaluate(() => document.activeElement.blur()); await p.keyboard.down('KeyI'); await set({}); const stuck = await p.evaluate(() => LOG.splice(0).join(' ')); await p.keyboard.up('KeyI');
    check('controles: si el juego no deja, se traducen igual', two.log === '+Up -Up +Kick -Kick +Kick +Kick -Kick' && two.puente, JSON.stringify(two));
    check('controles: en el chat se escribe normal y nada queda apretado al cambiar', chat[0] === 'hip' && chat[1] === 0 && stuck === '+Up -Up' && errs.length === 0, JSON.stringify([chat, stuck]) + errs.join('|'));
    await p.close();
  }

  /* ── Final del partido ─────────────────────────────────────── */
  {
    // Los dos finales pasan por closeMatch, que avisa a la interfaz y no dibuja nada en la cancha.
    const tick = between(GP, '  const match = room[f.game];', '  // El reloj de partido.');
    check('final: los dos finales de partido avisan', (tick.match(/closeMatch\(\)/g) || []).length === 2 && !/tvm-summary|tvm-final|matchSummary|matchFull/.test(GP));
  }

  /* ── Panel: el cartel de marcador con vistas previas ─────────── */
  {
    const look = store.DEFAULTS.appearance;
    const pal = themes.palette('clasico', look.accent, look.customThemes); // el tema en el que salían todos iguales
    const sbIds = [...fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf8').match(/const SCOREBOARDS = \[([\s\S]*?)\n\];/)[1].matchAll(/\['(\w+)'/g)].map((m) => m[1]);
    const sbcss = {};
    for (const id of sbIds) sbcss[id] = themes.scoreboardPreviewCss(pal, id);
    check('marcador: con «HaxBall original» también se aplica jugando', sbIds.every((id) => id === 'default' ? themes.gameCss(pal, { scoreboard: id }) === '' : themes.gameCss(pal, { scoreboard: id }).includes('.game-state-view .bar')) && themes.gameCss(pal, { scoreboardPos: 'bottom', scoreboardScale: 1.2 }).includes('scale(1.20)'));
    const here = __dirname;
    const fixture = fs.readFileSync(path.join(here, 'fixture-config.js'), 'utf8').replace(/"welcome":true/g, '"welcome":false');
    const mock = fs.readFileSync(path.join(here, 'mock-tvm.js'), 'utf8');
    const tidy = ';setInterval(()=>{for(const s of ["#news","#backcard"]){const e=document.querySelector(s);e&&e.remove()}},50);';
    for (const width of [1400, 980]) {
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.addInitScript({ content: `window.__SBCSS=${JSON.stringify(sbcss)};` + fixture + mock + tidy });
      await p.goto('file://' + path.resolve(here, '../../src/renderer/index.html'));
      await p.waitForTimeout(1500);
      await p.evaluate(() => { const s = document.querySelector('#splash'); if (s) s.remove(); document.querySelector('#startForm').requestSubmit(); });
      await p.waitForTimeout(600);
      await p.evaluate(() => { const pg = document.querySelector('#scoreboardChips').closest('.page').dataset.page; goToSection(pg, 'hudpartida'); });
      await p.waitForTimeout(1200);
      const r = await p.evaluate(() => {
        const card = document.querySelector('[data-sec="hudpartida"]').getBoundingClientRect();
        const lab = document.querySelector('#scoreboardLabel').getBoundingClientRect();
        const items = [...document.querySelectorAll('#scoreboardChips .sbprev')];
        const rects = items.map((e) => e.getBoundingClientRect());
        const look = (e) => { const b = e.querySelector('.sbv').shadowRoot.querySelector('.bar'), c = getComputedStyle(b), t = getComputedStyle(b.querySelector('.score')); return [c.backgroundColor, c.backgroundImage, c.border, c.borderRadius, t.color, t.backgroundColor, t.fontSize, t.clipPath].join(); };
        const styled = new Set(items.map(look)).size;
        const cut = items.filter((e) => { const v = e.querySelector('.sbprev__view').getBoundingClientRect(), b = e.querySelector('.sbv').shadowRoot.querySelector('.bar').getBoundingClientRect(); return b.width < 40 || b.left < v.left || b.right > v.right || b.bottom > v.bottom; }).map((e) => e.dataset.sb).join();
        return {
          n: items.length, styled, cut,
          out: rects.filter((i) => i.right > card.right + 0.5 || i.left < card.left - 0.5).length,
          overlap: rects.filter((i) => !(i.top >= lab.bottom || i.bottom <= lab.top || i.left >= lab.right || i.right <= lab.left)).length
        };
      });
      check(`panel: marcador con ${r.n} vistas previas, sin salirse ni pisar el título (${width} px)`, r.n === sbIds.length && r.n >= 23 && r.styled === r.n && !r.cut && r.out === 0 && r.overlap === 0 && errs.length === 0, JSON.stringify(r) + errs.join(' | '));
      if (width === 1400) {
        await p.click('#scoreboardChips .sbprev[data-sb="neon"]');
        await p.waitForTimeout(400);
        const sel = await p.evaluate(() => [state.config.appearance.scoreboard, (document.querySelector('#scoreboardChips .is-active') || {}).dataset]);
        check('panel: tocar una vista previa elige ese marcador', sel[0] === 'neon' && sel[1] && sel[1].sb === 'neon', JSON.stringify(sel));
        await p.$eval('[data-sec="hudpartida"]', (e) => e.scrollIntoView());
        await p.waitForTimeout(300);
        await (await p.$('[data-sec="hudpartida"]')).screenshot({ path: path.join(tmp, 'marcadores.png') });
        process.env.TL_SB_SHOT = path.join(tmp, 'marcadores.png');
      }
      await p.close();
    }
  }

  /* ── Tu imagen de césped: la máscara de líneas no lleva el color del pasto ── */
  {
    const code = between(GP, 'const lineMasks = new Map();', '/** La máscara de líneas pintada de un color');
    const p = await browser.newPage();
    const r = await p.evaluate((src) => {
      const put = CanvasRenderingContext2D.prototype.putImageData;
      let mask = null;
      CanvasRenderingContext2D.prototype.putImageData = function (im, x, y) { mask = im; return put.call(this, im, x, y); };
      const fn = new Function('visual', 'flatGraphicsEnabled', src + ';return lineMaskFor;')({ lineColor: '', pitchLine: 1 }, false);
      const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 700;
      const c = cv.getContext('2d', { alpha: false });
      c.fillStyle = '#718c5a'; c.fillRect(0, 0, 1200, 700);
      c.setTransform(1.3, 0, 0, 1.3, 600, 350);
      c.strokeStyle = '#C7E6BD'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -200); c.lineTo(0, 200); c.stroke();
      const world = c.getTransform();
      const lm = fn(c, world, { halfW: 370, halfH: 170 }, {}, 1200, 700);
      let dirty = 0;
      for (let i = 0; i < mask.data.length; i += 4) if (!mask.data[i + 3] && (mask.data[i] || mask.data[i + 1] || mask.data[i + 2])) dirty++;
      c.fillStyle = '#000'; c.fillRect(-370, -170, 740, 340);
      c.setTransform(world.multiply(lm.M.inverse())); c.drawImage(lm.canvas, 0, 0);
      const at = (x, y) => [...c.getImageData(600 + 1.3 * x, 350 + 1.3 * y, 1, 1).data].slice(0, 3);
      return { dirty, foto: at(-200, 50), linea: at(0, -120) };
    }, code);
    check('imagen de cancha: la foto no se mezcla con el pasto y las líneas quedan', r.dirty === 0 && r.foto.every((v) => v === 0) && r.linea[1] > 200, JSON.stringify(r));
    await p.close();
  }

  /* ── El limitador: un pedido de más en el mismo cuadro no le roba el turno al juego ── */
  {
    const p = await browser.newPage(); await p.setContent('<body></body>');
    const r = await p.evaluate(async (code) => {
      new Function('frameBudgetMs', 'window', `${code}; installFrameLimiter(window);`)(() => 1000 / 60, window);
      let game = 0, extra = 0, id = 0;
      const loop = () => { id = requestAnimationFrame(loop); game++; if (game % 5 === 0) requestAnimationFrame(() => { extra++; }); };
      requestAnimationFrame(loop); await new Promise((ok) => setTimeout(ok, 1000));
      const n = game; cancelAnimationFrame(id); await new Promise((ok) => setTimeout(ok, 200));
      return { n, extra, stops: game - n <= 1 };
    }, between(GP, 'const limitedWindows', '/**\n * Contador de cuadros.'));
    check('limitador: los efectos no le pisan cuadros a la cancha, y al salir se detiene', r.n > 40 && r.extra > 5 && r.stops, JSON.stringify(r));
    await p.close();
  }

  /* ── El marcador en el piso: dónde sale y dónde no ───────────── */
  {
    const code = between(read('main/game-preload.js'), 'const matchGeomCache', '/**\n * Las medidas de la cancha');
    const geom = new Function('pitchBounds', `${code};return matchGeom`)(() => null);
    const goal = (x, y = 64) => ({ a: { x, y: -y }, b: { x, y }, t: { id: 1 } });
    const pts = [-370, 370].flatMap((x) => [-170, 170].map((y) => ({ a: { x, y }, r: 0.5 })));
    const map = (name, goals) => ({ v: name, g: goals, p: pts });
    const duel = (n, g) => { const r = geom(map(n, g)); return !!(r && r.duel); };
    check('marcador en el piso: con un arco de cada lado', duel('Futsal x5', [goal(-370), goal(370)]));
    check('marcador en el piso: sin arcos, con uno solo o con los dos del mismo lado no sale', !duel('Libre', []) && !duel('Tiros', [goal(370)]) && !duel('Penales', [goal(370), goal(360)]));
    check('marcador en el piso: un arco sin boca no cuenta', !duel('Raro', [goal(-370, 0), goal(370, 0)]));
    const tr = geom(map('Entrenamiento x3', [goal(-370), goal(370)]));
    check('marcador en el piso: reconoce la cancha de entrenar', tr && tr.training && tr.duel);
    check('marcador en el piso: en las de entrenar espera al primer gol', /geom\.duel && \(!geom\.training \|\| lastScore\.red \+ lastScore\.blue > 0\)/.test(read('main/game-preload.js')));
  }

  /* ── El parche del juego (si hay un bundle a mano) ───────────── */
  const bundle = process.env.HB_BUNDLE;
  if (bundle && fs.existsSync(bundle)) {
    const gp = require(path.join(SRC, 'main', 'game-patch.js'));
    const src = fs.readFileSync(bundle, 'utf8');
    const r = gp.patch(src, { lang: 'es' });
    let out = require(path.join(SRC, 'main', 'disc-share-patch.js')).patchDiscShare(r.source).source;
    const v = require(path.join(SRC, 'main', 'vertical-patch.js')).patchVertical(out);
    let compiles = true; try { new Function(v.source); } catch (e) { compiles = false; }
    const fields = (v.source.match(/__tvmF=(\{[^;]*\});/) || [])[1];
    const F2 = fields ? JSON.parse(fields) : {};
    const missingP = /sin aplicar: (.*)\)$/.exec(r.reason);
    check('parche: todo aplicado, vertical enganchada y compila', r.applied && !missingP && v.applied && compiles, missingP ? missingP[1] : `vertical ${v.applied}, compila ${compiles}`);
    check('parche: reloj y tecla de patear publicados', F2.clock && F2.kickKey === 1 && F2.playerId, JSON.stringify({ clock: F2.clock, kickKey: F2.kickKey }));
    // Caché vieja: se rearma al arrancar.
    const dir = path.join(tmp, 'cache');
    gp.saveCache(dir, 'https://x/game-min.js', r.source, 'es', src);
    for (const name of fs.readdirSync(dir)) { const f = path.join(dir, name); const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.v = 1; fs.writeFileSync(f, JSON.stringify(j)); }
    const made = gp.repatchStale(dir, 'es');
    check('parche: la caché de una versión vieja se rearma', made === 1 && gp.loadCache(dir, 'es').size === 1, `rearmadas ${made}`);
  } else {
    console.log('(sin HB_BUNDLE: no se prueba el parche del juego entero)');
  }
};
