'use strict';

/**
 * Las ventanas de HaxBall con el diseño de Haxtral: el menú de la sala, elegir
 * cancha, contraseña, captcha, sacar a un jugador, salir y los cortes (se cerró,
 * te echaron, te banearon, sala llena, sin conexión).
 *
 * Son las ventanas DE HaxBall: acá se les cambia la forma y se les pone un dibujo
 * arriba. Los botones siguen siendo los suyos (se encuentran por `data-hook`), así
 * que lo que hace cada uno no cambia.
 *
 * Nada corre mientras se juega: los dibujos se mueven una vez al abrirse y se quedan
 * quietos, y no hay ni un desenfoque.
 */

const S = {
  ink: '#141218', paper: '#f4f2f8', panel: '#131217', deep: '#0c0b10', soft: '#25232c', dim: '#a5a1b0', sub: '#c9c5d4', bad: '#e5533c', card: '#211d29', inp: '#2f2a3a', inp2: '#3d3650', on: '#b184ff', onx: '#12081f', page: '#15131a', glow: '#5a32a8'
};
const FONT = '"DM Sans", "Segoe UI", "Segoe UI Emoji", system-ui, sans-serif';
const DELA = `"Dela Gothic One", ${FONT}`, UNB = `Unbounded, ${FONT}`;
const aura = require('./aura');
const quiet = require('./room-bg');
const mask = (d, w = 2.1) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='${w}' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;
const I = {
  auto: 'M4 8h11l-3-3M20 16H9l3 3', rand: 'M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 4.500 20.500 7 18 9.500M18 14.500 20.500 17 18 19.500', lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6Z', open: 'M7 11V8a5 5 0 0 1 9.700-1.700M6 11h12v9H6Z',
  reset: 'M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5', rec: 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9Z', link: 'M10 14a4 4 0 0 0 5.500 0l3-3a4 4 0 0 0-5.500-5.500L12 6.500M14 10a4 4 0 0 0-5.500 0l-3 3a4 4 0 0 0 5.500 5.500L12 17.500',
  leave: 'M14 5H6v14h8M11 12h9M16.500 8.500 20 12l-3.500 3.500', back: 'M5 12h14M11 6l-6 6 6 6',
  fill: 'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M19 7v7M15.500 10.500h7', dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', ban: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM6 6l12 12'
};

/** Agrega el prefijo que le gana a los temas y el !important a cada valor. */
function win(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => {
    const pre = sel.trim();
    if (/^(from|to|[\d.%,\s]+)$/.test(pre) || pre.startsWith('@')) return m;
    const b = body.split(';').map((x) => x.trim()).filter(Boolean).map((x) => `${x} !important`).join('; ');
    return `${pre.split(/,(?![^(]*\))/).map((x) => `html:not(#_#_#_) ${x.trim()}`).join(', ')} { ${b} }\n`;
  });
}

/**
 * Lo que se elige de la sala (Personalización): `borde` color · white · none, `velo` 0 a 0.8,
 * `chat` false si el chat tiene fondo propio, y el cuadro del ping.
 */
/** Cómo entra el color en los títulos de Rojo y Azul. */
const HEADS = ['lleno', 'degradado', 'cae', 'luz', 'linea'];
const GROUNDS = [...quiet.KINDS, 'vivo'];
const ROOM = { fondo: 'media', titulos: 'lleno', tablero: 1, grano: true, borde: 'color', velo: 0.27, chat: true, box: true, size: 'min', graph: 'line', fps: true, pos: 'bl', hud: 1 };
function css(p, opt) {
  const o = Object.assign({}, ROOM, opt);
  const own = p && p.label === 'Haxtral';
  // El menú de la sala es siempre oscuro: con un tema claro las letras oscuras del tema no se veían.
  const c = own || (p && p.dark === false) ? S : { ink: p.bg, paper: p.text, panel: p.bg1, deep: p.bg, soft: p.panelTop, dim: p.dim, sub: p.dim, bad: S.bad, card: p.panel || p.bg1, inp: p.panelTop, inp2: p.accent2 || p.panelTop, on: p.accent, onx: p.bg, page: p.bg, glow: p.panelTop };
  const act = own ? '#7b3fe4' : p.accent;
  const glow = own ? '#9b5cff, #3a1885' : `${p.accent2 || p.accent}, ${p.panelTop}`;
  const back = own ? 'linear-gradient(155deg, #2a1a52 0%, #120a26 45%, #05030c 85%)' : p.bg;
  const T = '.room-view > .container > .teams', R = '.room-view > .container';
  const t = aura.tint({ accent: p && p.accent, home: own });
  // Las ventanas de adentro del juego, con los mismos tonos que el menú de la sala.
  const D = { panel: t('#140d26'), paper: '#ffffff', ink: t('#160a30'), sub: t('#cfc6e2'), dim: t('#ada3c4'), soft: 'rgba(255, 255, 255, .1)', deep: 'rgba(0, 0, 0, .3)', bad: c.bad, line: t('#e2ceff', .13), on: t('#a98bff', .32), cta: `linear-gradient(100deg, ${t('#e3c4f6')}, ${t('#ab90ff')} 58%, ${t('#8f8cff')})` };
  /*
   * Todo flota: cada parte lleva apenas un velo y, si se quiere, un borde muy tenue que sólo se
   * ve en dos esquinas y se apaga antes de cerrarse. Con partido el velo es un poco más firme.
   */
  const veil = `rgba(9, 5, 22, ${o.velo})`, veilLive = `rgba(9, 5, 22, ${Math.min(0.86, Math.max(o.velo, 0.05) * 1.6).toFixed(3)})`;
  const LINE = o.borde === 'none' ? '' : o.borde === 'white' ? 'rgba(255, 255, 255, .26)' : t('#b296e0', 0.36);
  const edge = (sel, col) => (LINE ? `${sel.split(',').map((x) => `${x.trim()}::before`).join(', ')} { content: ""; display: block; position: absolute; left: 0; top: 0; right: 0; bottom: 0; z-index: 0; width: auto; height: auto; margin: 0; border: 1.5px solid ${o.borde === 'white' ? LINE : col || LINE}; border-radius: inherit; background: none; pointer-events: none; -webkit-mask: radial-gradient(ellipse at 0 0, #000 12%, transparent 72%) 0 0 / 62% 72% no-repeat, radial-gradient(ellipse at 100% 100%, #000 12%, transparent 72%) 100% 100% / 62% 72% no-repeat; }` : '');
  const solid = t('#1b1628', o.tablero), board = solid, rule = 'rgba(255, 255, 255, .085)';
  const RED = '#ff8468', BLUE = '#78a5ff', H = (k) => `${T} .player-list-view.t-${k}`, join = (k) => `${H(k)} .buttons button[data-hook="join-btn"]`, rest = (k) => `${H(k)} .buttons button:not([data-hook="join-btn"])`;
  const rgb = (x, a) => `rgba(${[1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)).join(', ')}, ${a})`;
  const two = (fn) => [['red', RED, '#2b0a03'], ['blue', BLUE, '#04143a']].map(([k, x, ink]) => fn(k, x, ink)).join('\n');
  const heads = {
    lleno: two((k, x, ink) => `${H(k)} .buttons { background: ${x}; } ${join(k)}, ${rest(k)} { color: ${ink}; }`),
    degradado: two((k, x, ink) => `${H(k)} .buttons { background: linear-gradient(90deg, ${x} 30%, ${rgb(x, 0.12)}); } ${join(k)} { color: ${ink}; } ${join(k)}::after { color: ${x}; } ${rest(k)} { color: ${x}; }`),
    cae: two((k, x) => `${H(k)} { background: linear-gradient(180deg, ${rgb(x, 0.62)}, ${rgb(x, 0.16)} 88px, ${rgb(x, 0)} 210px); } ${join(k)}, ${rest(k)} { color: #ffffff; }`),
    luz: two((k, x) => `${H(k)} { background: radial-gradient(120% 190px at ${k === 'red' ? '0 0' : '100% 0'}, ${rgb(x, 0.72)}, ${rgb(x, 0)}); } ${join(k)}, ${rest(k)} { color: #ffffff; }`),
    linea: two((k, x) => `${H(k)} .buttons { box-shadow: inset 0 4px 0 ${x}; } ${join(k)}, ${rest(k)} { color: ${x}; }`)
  }[o.titulos] || '';
  const HV = '.game-view:not(.replayer):not(.chat-bg-full)', h = (n) => `${Math.round(n * o.hud)}px`;
  const keys = `
@keyframes hxgOpen { from { opacity: 0; transform: translateY(14px) scale(.985); } }
@keyframes hxgDraw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes hxgLogoIn { from { opacity: 0; transform: translateY(60px) rotateY(-200deg) scale(.4); } }
@keyframes hxgFade { from { opacity: 0; } }
@keyframes hxgUp { from { opacity: 0; transform: translateY(12px); } }
@keyframes hxgSway { from { transform: rotateX(10deg) rotateY(-36deg) translateY(4px); } to { transform: rotateX(4deg) rotateY(36deg) translateY(-4px); } }
@keyframes hxgL { from { opacity: 0; transform: translateX(-26px); } }
@keyframes hxgR { from { opacity: 0; transform: translateX(26px); } }
@keyframes hxgKey { 0% { transform: translateX(-170px); } 45% { transform: translateX(38px); } 55% { transform: translateX(38px); } 80%, 100% { transform: translateX(38px) scaleY(-1); } }
@keyframes hxgArc { 0%, 74% { transform: none; } 100% { transform: translateY(-9px) rotate(28deg); } }
@keyframes hxgBadKey { 0% { transform: translateX(38px); } 12% { transform: translateX(38px) rotate(7deg); } 22% { transform: translateX(38px) rotate(-5deg); } 32% { transform: translateX(38px); } 60% { transform: translate(-40px, -34px) rotate(-160deg); } 100% { transform: translate(-190px, 60px) rotate(-420deg); } }
@keyframes hxgNo { 0%, 100% { transform: none; } 15%, 45%, 75% { transform: rotate(-13deg); } 30%, 60% { transform: rotate(13deg); } }
@keyframes hxgShake { 0%, 100% { transform: none; } 20%, 60% { transform: translateX(-9px); } 40%, 80% { transform: translateX(8px); } }
@keyframes hxgBar { 0%, 25% { transform: none; } 100% { transform: rotate(78deg); } }
@keyframes hxgPass { 0% { transform: translateX(-90px) rotate(-250deg); } 35%, 60% { transform: none; } 100% { transform: translateX(8px) rotate(40deg); } }
@keyframes hxgFly { 0%, 25% { transform: none; opacity: 1; } 99% { transform: translate(230px, -70px) rotate(760deg); opacity: 1; } 100% { opacity: 0; } }
@keyframes hxgPush { 0% { transform: translateX(-60px); } 28% { transform: translateX(12px); } 50%, 100% { transform: none; } }
@keyframes hxgCard { 0% { transform: translateY(110px) rotate(40deg); } 70% { transform: translateY(-4px) rotate(4deg); } 100% { transform: rotate(8deg); } }
@keyframes hxgSad { 0%, 50% { transform: none; } 100% { transform: translate(-8px, 3px) rotate(-12deg); } }
@keyframes hxgCabA { 0%, 30% { transform: translateX(6px); } 60% { transform: translateX(-30px); } 100% { transform: translateX(-22px); } }
@keyframes hxgCabB { 0%, 30% { transform: none; } 60% { transform: translateX(28px); } 100% { transform: translateX(20px); } }
@keyframes hxgSpark { 0%, 32% { opacity: 0; } 40%, 62% { opacity: 1; } 100% { opacity: 0; } }
@keyframes hxgOff { 0% { opacity: 1; } 30% { opacity: .2; } 45% { opacity: .9; } 60%, 100% { opacity: 0; } }
@keyframes hxgNight { from { opacity: 0; } to { opacity: .62; } }
@keyframes hxgSign { 0% { transform: translateY(-130px); } 20% { transform: translateY(8px) rotate(5deg); } 38% { transform: rotate(-6deg); } 56% { transform: rotate(4deg); } 74% { transform: rotate(-2deg); } 100% { transform: none; } }
@keyframes hxgDoor { 0%, 20% { transform: none; } 100% { transform: scaleX(.22); } }
@keyframes hxgWalk { 0%, 25% { transform: none; } 100% { transform: translateX(62px) rotate(360deg); } }
@keyframes hxgHit { 0%, 20% { transform: none; } 55% { transform: translateX(-14px); } 80% { transform: translateX(30px); } 100% { transform: none; } }
@keyframes hxgTie { 0%, 78% { transform: none; } 100% { transform: translateX(26px) rotate(50deg); } }
@keyframes hxgSpin { to { transform: rotate(360deg); } }
.hxg-art * { transform-box: view-box; }
.tvm-noanim .hxg-stage *, .tvm-noanim .player-list-view, .tvm-noanim .hxg-art *, .tvm-noanim .dialog, .tvm-noanim .room-view > .container { animation-duration: .001s !important; animation-delay: 0s !important; }
`;
  const small = `
html:not(#_#_#_#_) .room-view > .container > .settings > div:nth-child(3) > .lbl { display: none !important; } 
@media (max-width: 1150px) { html:not(#_#_#_#_) .room-view > .container > .settings > div > .val { max-width: 120px !important; } html:not(#_#_#_#_) .room-view > .container .player-list-view .buttons button[data-hook="join-btn"] { font-size: 17px !important; } }
@media (max-width: 900px) { html:not(#_#_#_#_) .room-view > .container > .header-btns [data-hxg]::after { display: none !important; } html:not(#_#_#_#_) .room-view > .container > .header-btns [data-hxg]::before { margin: 0 !important; } html:not(#_#_#_#_) .room-view > .container > .header-btns [data-hxg] { padding: 0 11px !important; } html:not(#_#_#_#_) .room-view > .container > h1 { font-size: 23px !important; max-width: calc(100% - 180px) !important; } html:not(#_#_#_#_) .room-view > .container > .settings > div > .lbl { display: none !important; } html:not(#_#_#_#_) .room-view > .container > .settings > div { padding-left: 6px !important; } html:not(#_#_#_#_) .room-view > .container > .teams > .tools { gap: 0 !important; } html:not(#_#_#_#_) .room-view > .container > .controls button { padding: 0 18px !important; font-size: 15px !important; } html:not(#_#_#_#_) .hxg-logo { display: none !important; } }
@media (max-height: 760px) { html:not(#_#_#_#_) html:not(#_#_#_#_) .room-view > .container:not(.room-low) { height: calc(100% - 20px) !important; } html:not(#_#_#_#_) .room-view > .container .player-list-view { height: calc(100% - 108px) !important; } html:not(#_#_#_#_) .room-view > .container > h1, html:not(#_#_#_#_) .room-view > .container > .header-btns { height: 54px !important; } html:not(#_#_#_#_) .room-view > .container > h1 { line-height: 50px !important; font-size: 23px !important; } html:not(#_#_#_#_) .room-view > .container > .settings, html:not(#_#_#_#_) .room-view > .container > .controls, html:not(#_#_#_#_) .room-view > .container > .teams > .tools { height: 54px !important; } }
html.tvm-over:not(#_#_#_#_), html.tvm-over:not(#_#_#_#_) body, html.tvm-over:not(#_#_#_#_) body > div, html.tvm-over:not(#_#_#_#_) :is(.roomlist-view, .connecting-view, .disconnected-view, .room-password-view, .choose-nickname-view, .simple-dialog-view, .create-room-view, .view-wrapper) { background: transparent !important; }
`;
  return keys + small + win(`
.roomlist-view, .connecting-view, .disconnected-view, .room-password-view, .choose-nickname-view, .simple-dialog-view, .create-room-view, .view-wrapper { background: ${back}; }

/* ── Todas las ventanas ── */
.dialog { box-sizing: border-box; padding: 18px 20px 20px; border: 0; border-radius: 22px; background: ${D.panel}; box-shadow: inset 0 0 0 1px ${D.line}, 0 30px 80px rgba(2, 0, 12, .55); color: ${D.paper}; font-family: ${FONT}; overflow: hidden; animation: hxgOpen .28s cubic-bezier(.2, .9, .25, 1) both; }
.dialog.hxg { width: 380px; min-width: 0; max-width: calc(100vw - 24px); }
.dialog > h1 { margin: 0; padding: 0; border: 0; font: 800 19px/1.25 ${UNB}; letter-spacing: -.04em; color: ${D.paper}; text-transform: none; }
.dialog > h1::before, .dialog > h1::after { display: none; }
.dialog > p, .dialog p { margin: 6px 0 0; font: 500 15px/1.45 ${FONT}; color: ${D.sub}; }
.dialog button, .dialog .file-btn > label { min-height: 42px; padding: 0 16px; border: 0; border-radius: 10px; background: ${D.soft}; box-shadow: none; color: ${D.paper}; font: 700 15px/1.2 ${FONT}; letter-spacing: 0; text-transform: none; filter: none; transform: none; cursor: pointer; }
.dialog button:hover:not(:disabled), .dialog .file-btn > label:hover { filter: brightness(1.2); }
.dialog button:active:not(:disabled) { transform: scale(.97); }
.dialog button:disabled { opacity: .45; }
.dialog input:not([type="range"]):not([type="checkbox"]):not([type="file"]), .dialog select { box-sizing: border-box; height: 42px; padding: 0 13px; border: 0; border-radius: 10px; background: ${D.soft}; box-shadow: none; outline: 0; color: ${D.paper}; font: 500 15px ${FONT}; }
.dialog input:focus, .dialog select:focus { box-shadow: inset 0 0 0 2px #c9a8ff; }
.dialog .label-input { display: block; margin: 12px 0 0; padding: 0; border: 0; background: none; box-shadow: none; }
.dialog .label-input label { display: block; margin: 0 0 6px; padding: 0; font: 600 13px ${FONT}; color: ${D.sub}; }
.dialog .label-input input { width: 100%; }
.hxg-art { display: block; width: calc(100% + 40px); height: 101px; margin: -18px -20px 14px; background: linear-gradient(180deg, ${t('#33205f')}, ${D.panel}); font-family: ${FONT}; }
.dialog.pick-stadium-view > .hxg-art { height: 128px; }
.hxg-red > .hxg-art { background: linear-gradient(180deg, #4a1c33, ${D.panel}); }
.hxg-foot, .dialog.hxg .buttons, .dialog.hxg > .row { display: flex; gap: 8px; margin: 18px 0 0; padding: 0; }
.dialog.hxg button { margin: 0; }
.dialog.hxg .buttons > .hxg-foot { flex: 1; margin: 0; }
.hxg-foot button { white-space: nowrap; }
.hxg-foot.hxg-foot3 { flex-wrap: wrap; }
.hxg-foot.hxg-foot3 > button { flex: 1 1 40%; }
.hxg-foot.hxg-foot3 > .hxg-main { order: -1; flex-basis: 100%; }
.dialog button.hxg-main { flex: 1; background: ${D.cta}; color: ${D.ink}; font-weight: 800; }
.dialog button.hxg-main:hover:not(:disabled) { filter: brightness(1.08); }
.dialog button.hxg-main > i, .dialog.hxg button > i { display: none; }
.dialog.hxg-pass.is-bad { animation: hxgShake .45s; }
.dialog.hxg-pass.is-bad input { box-shadow: inset 0 0 0 2px #ff8f7c; }
.dialog.hxg-captcha { width: auto; min-width: 380px; }
.dialog.hxg-captcha > :not(h1):not(.hxg-art) { margin-top: 14px; }
.dialog.hxg-captcha > button { align-self: flex-end; }

/* ── Sacar a un jugador ── */
.dialog.kick-player-view { width: 380px; min-width: 0; }
.dialog.kick-player-view > button[data-hook="ban-btn"], .dialog.kick-player-view.hxg > .row, .dialog.kick-player-view.hxg [data-hook="close"], .dialog.kick-player-view.hxg [data-hook="kick"] { display: none; }
.hxg-chips { display: flex; gap: 6px; margin: 12px 0 8px; }
.dialog .hxg-chips button { min-height: 32px; padding: 0 11px; border-radius: 8px; font-size: 14px; }
.dialog .hxg-chips button.is-on { background: ${D.on}; }
.hxg-two { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 8px; margin: 16px 0 0; text-align: center; font: 500 13px ${FONT}; color: ${D.dim}; }
.dialog .hxg-two button { min-height: 46px; font-size: 16px; font-weight: 800; }
.dialog .hxg-two .hxg-ban { background: ${D.bad}; color: #ffffff; }
.dialog .hxg-x { position: absolute; right: 10px; top: 10px; width: 30px; min-height: 30px; height: 30px; padding: 0; border-radius: 8px; background: rgba(12, 5, 28, .5); font-size: 0; }
.dialog .hxg-x::before { content: ""; position: absolute; left: 8px; top: 8px; width: 14px; height: 14px; background: #ffffff; -webkit-mask: ${mask('M5 5l14 14M19 5 5 19', 3)} center / contain; }

/* ── Al tocar un jugador ── */
.game-view > [data-hook="popups"] { background: rgba(8, 3, 20, .55); }
.dialog.hxg-who { width: 232px; padding: 0 7px 7px; border-radius: 14px; }
.dialog.hxg-who > h1 { margin: 0 -7px 7px; padding: 14px 16px; background: ${t('#241645')}; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dialog.hxg-who > button { display: flex; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; min-height: 38px; margin: 1px 0 0; padding: 0 12px; border-radius: 9px; background: none; font-size: 14px; font-weight: 600; text-align: left; }
.dialog.hxg-who > button:hover:not(:disabled) { background: ${D.soft}; filter: none; }
.dialog.hxg-who > button[data-hook="kick"] { color: #ffa593; }
.dialog.hxg-who > button[data-hook="kick"]:hover { background: ${D.bad}; color: #ffffff; }
.dialog.hxg-who > button[data-hook="close"] { color: ${D.dim}; }
.dialog.hxg-who > .tvm-menu-sep { height: 1px; margin: 5px 10px; background: ${D.soft}; }
.dialog.hxg-who > .tvm-menu-note { margin: 0 0 5px; padding: 8px 12px; border: 0; border-radius: 9px; background: ${D.deep}; box-shadow: none; font-size: 13px; }

/* ── Elegir cancha: la lista de nombres ── */
.dialog.pick-stadium-view, .dialog.pick-stadium-view.hxg { width: 480px; min-width: 0; max-width: calc(100vw - 24px); }
.dialog.pick-stadium-view > .splitter { display: grid; grid-template-columns: minmax(0, 1fr) 132px; gap: 12px; margin: 14px 0 0; }
.dialog.pick-stadium-view > .splitter > .list { width: auto; height: 340px; max-height: 44vh; margin: 0; padding: 6px; border: 0; border-radius: 11px; background: ${D.deep}; box-shadow: none; overflow: hidden auto; }
.dialog.pick-stadium-view > .splitter > .list > * { margin: 0 0 1px; padding: 6px 12px; border-radius: 8px; background: none; box-shadow: none; font: 600 15px/1.3 ${FONT}; }
.dialog.pick-stadium-view > .splitter > .list > *:hover { background: ${D.soft}; }
.dialog.pick-stadium-view > .splitter > .list > .selected, .dialog.pick-stadium-view > .splitter > .list > .selected * { background: ${D.on}; color: #ffffff; box-shadow: none; }
.dialog.pick-stadium-view > .splitter > .list > .selected * { background: none; }
.dialog.pick-stadium-view > .splitter > .buttons { display: flex; flex-direction: column; gap: 8px; margin: 0; }
.dialog.pick-stadium-view > .splitter > .buttons > .spacer { flex: 1; }
.dialog.pick-stadium-view > .splitter > .buttons > * { margin: 0; width: 100%; }
.dialog.pick-stadium-view > .splitter > .buttons button, .dialog.pick-stadium-view > .splitter > .buttons .file-btn > label { display: grid; place-items: center; box-sizing: border-box; width: 100%; padding: 0 8px; border-radius: 10px; }
.dialog.pick-stadium-view button[data-hook="pick"] { background: ${D.cta}; color: ${D.ink}; font-weight: 800; }
.dialog.pick-stadium-view button[data-hook="delete"] { color: #ffa593; }
.dialog.pick-stadium-view > button { width: 100%; margin: 10px 0 0; }
.dialog.pick-stadium-view .tvm-maps input { height: 36px; border-radius: 9px; font-size: 14px; }
.dialog.pick-stadium-view .tvm-maps button { min-height: 34px; padding: 0 12px; font-size: 13px; border-radius: 8px; }

/* ── El menú de la sala: el orden de HaxBall (Rojo, Espectadores, Azul) en un solo bloque, con el logo asomando en la luz ── */
.room-view { box-sizing: border-box; display: flex; align-items: center; justify-content: center; background: none; }

/* El fondo mientras no hay partido (aura.js). */
.hxg-stage { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; z-index: 0; overflow: hidden; pointer-events: none; background: ${t('#05030c')}; }
.hxg-stage > * { animation: hxgFade .35s ease-out both; }
.hxg-stage.is-out { opacity: 0; transition: opacity .24s ease-out; animation: none; }
.tvm-noanim .hxg-stage > * { animation: none; } .tvm-noanim .hxg-stage.is-out { transition: none; }
/* Con partido, el menú va en su propia capa y sin sombra: abrirlo dibuja sólo la tarjeta y no la pantalla entera (medido: de 65 a 42 ms). */
.room-view.hxg-live > .container { will-change: transform; }
.room-view.hxg-live > .container { animation: none; }
.room-view.hxg-in { animation: hxgOpen .2s cubic-bezier(.16, 1, .3, 1) both; } .tvm-noanim .room-view.hxg-in { animation: none; }
@media (prefers-reduced-motion: reduce) { .room-view.hxg-in { animation: none; } }
.aubg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.aubg canvas, .aubg__g, .aubg__s { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.aubg__g { opacity: .4; }
.aubg__s { display: none; } .aubg.is-stars .aubg__s { display: block; }
.aubg__s i { position: absolute; background: #fff3fb; will-change: transform, opacity; clip-path: polygon(50% 0, 53.5% 41%, 59% 46.5%, 100% 50%, 59% 53.5%, 53.5% 59%, 50% 100%, 46.5% 59%, 41% 53.5%, 0 50%, 41% 46.5%, 46.5% 41%); }
.hxg-lobby > .top-section { z-index: 0; }
.hxg-lobby > .bottom-section { z-index: 1; }
.hxg-lobby > [data-hook="popups"] { z-index: 5; }
.hxg-lobby .chatbox-view { opacity: 1; }
.hxg-lobby .chatbox-view-contents > .log .log-contents p { opacity: 1; }
.hxg-lobby .chatbox-view-contents > .log .log-contents p.notice { color: #cdbfe6; }

/* El logo flota arriba, en el medio. */
.hxg-logo { position: absolute; left: 50%; top: -6px; z-index: 3; width: 84px; height: 74px; margin: 0 0 0 -42px; pointer-events: none; }
.aulogo { position: relative; display: block; } .aulogo canvas { position: absolute; }
.aufx { position: absolute; z-index: 0; pointer-events: none; }

${R} { position: relative; z-index: 1; box-sizing: border-box; width: min(1090px, calc(100% - 32px)); max-width: none; min-width: 0; height: min(700px, calc(100% - 48px)); min-height: 0; max-height: none; margin: 0; padding: 0; overflow: visible; display: flex; flex-flow: row wrap; align-content: space-between; align-items: center; gap: 18px 22px; flex: 0 1 auto; border: 0; border-radius: 0; background: none; box-shadow: none; animation: hxgOpen .2s cubic-bezier(.16, 1, .3, 1) both; font-family: ${FONT}; }
/* El menú deja libre lo que ocupan el chat y el ping de abajo. */
${R}.room-low { height: min(700px, calc(100% - var(--hxg-low, 190px))); }
${R}::before, ${R}::after { content: ""; flex: 0 0 100%; order: 2; height: 0; margin: -18px 0 0; }
${R}::after { order: 4; }
${R} > h1, ${R} > .header-btns, ${T} .player-list-view, ${T} > .tools, ${R} > .settings > div { position: relative; background: ${veil}; }
.hxg-live > h1, .hxg-live > .header-btns, .hxg-live > .teams .player-list-view, .hxg-live > .teams > .tools, .hxg-live > .settings > div, .hxg-live > .controls { background: ${veilLive}; }
${edge(`${R} > h1, ${R} > .header-btns, ${T} .player-list-view.t-spec, ${T} > .tools, ${R} > .settings > div, .hxg-live > .controls`)}
${edge(`${T} .player-list-view.t-red`, 'rgba(222, 138, 126, .46)')}
${edge(`${T} .player-list-view.t-blue`, 'rgba(126, 158, 224, .46)')}
${R} > h1 { order: 1; flex: 0 1 auto; box-sizing: border-box; height: 62px; max-width: calc(50% - 64px); margin: 0; padding: 0 26px 3px 22px; border: 0; border-radius: 18px; font: 400 30px/59px ${DELA}; letter-spacing: -.02em; word-spacing: .1em; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #ffffff; text-shadow: 0 2px 16px rgba(4, 1, 14, .55); }
.hxg-live > h1 { max-width: calc(100% - 420px); }

/* Arriba a la derecha: grabar, link y salir. */
${R} > .header-btns { order: 1; top: auto; right: auto; box-sizing: border-box; height: 62px; margin: 0 0 0 auto; padding: 0 9px; z-index: 2; display: flex; align-items: center; gap: 4px; border-radius: 18px; }
${R} > .header-btns button { position: static; box-sizing: border-box; flex: none; width: auto; min-width: 0; height: 42px; margin: 0; padding: 0 14px 0 11px; display: flex; align-items: center; justify-content: center; gap: 0; border: 0; border-radius: 12px; background: none; box-shadow: none; color: ${c.paper}; font-size: 0; line-height: 0; transform: none; overflow: hidden; cursor: pointer; transition: background-color .14s, transform .12s; }
${R} > .header-btns button:hover:not(:disabled) { background: rgba(255, 255, 255, .17); transform: none; }
${R} > .header-btns button:active:not(:disabled), ${T} > .tools button:active:not(:disabled) { transform: scale(.96); }
${R} > .header-btns button > *, ${T} > .tools > button > *, ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act > * { display: none; }
.room-view [data-hxg]::before { content: ""; position: static; flex: none; width: 19px; height: 19px; margin: 0 9px 0 0; background: currentColor; -webkit-mask: var(--ico) center / contain no-repeat; }
.room-view [data-hxg]::after { content: attr(data-hxg); font: 700 14px/1 ${FONT}; letter-spacing: 0; white-space: nowrap; }
[data-do="rec"] { --ico: ${mask(I.rec, 2.4)}; }
[data-do="link"] { --ico: ${mask(I.link)}; }
[data-do="leave"] { --ico: ${mask(I.leave)}; }
[data-do="auto"] { --ico: ${mask(I.fill)}; }
[data-do="rand"] { --ico: ${mask(I.dice)}; }
[data-do="lock"] { --ico: ${mask(I.lock)}; }
[data-do="unlock"] { --ico: ${mask(I.open)}; }
[data-do="reset"] { --ico: ${mask(I.eye)}; }
[data-do="kick"] { --ico: ${mask(I.leave)}; }
[data-do="ban"] { --ico: ${mask(I.ban)}; }
${R} > .header-btns [data-hook="rec-btn"].active { background: ${c.bad}; color: #ffffff; }
${R} > .header-btns [data-hook="leave-btn"] { color: #ffab9b; }
${R} > .header-btns [data-hook="leave-btn"]:hover:not(:disabled) { background: ${c.bad}; color: #ffffff; }

/* Las tres columnas y las herramientas entran sueltas en la misma grilla que lo demás. */
${T} { display: contents; }
${T} > .spacer { display: none; }
/* Las herramientas: sólo el dibujo, sin fondo, y el nombre al pasar. */
${T} > .tools { top: auto; right: auto; order: 6; flex: none; box-sizing: border-box; width: auto; min-width: 0; height: 50px; display: none; flex-direction: row; align-items: center; justify-content: flex-start; gap: 0; margin: 0 0 0 -14px; padding: 0 5px; border-radius: 15px; overflow: visible; }
${R}.hxg-adm > .teams > .tools { display: flex; }
.tvm-tools { position: static; display: block; width: auto; margin: 0; padding: 0; border: 0; background: none; box-shadow: none; }
.tvm-tools__row { display: flex; flex-direction: row; align-items: center; gap: 2px; min-height: 0; margin: 0; padding: 0; border-radius: 0; background: none; box-shadow: none; }
.tvm-tools__row[data-team="red"], .tvm-tools__row[data-team="blue"], .tvm-tools__row[data-team="spec"], .tvm-tools__head, .tvm-tools__row .tvm-tools__who { display: none; }
${T} > .tools > button, ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act { position: relative; box-sizing: border-box; flex: none; width: 40px; min-width: 0; height: 40px; margin: 0; padding: 0; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 11px; background: none; box-shadow: none; color: ${c.paper}; font-size: 0; line-height: 0; transform: none; overflow: visible; cursor: pointer; transition: background-color .14s, color .14s, transform .12s; }
${T} > .tools > button:hover:not(:disabled) { background: rgba(255, 255, 255, .17); transform: none; }
${T} > .tools [data-hxg]::before { width: 21px; height: 21px; margin: 0; }
${T} > .tools [data-hxg]::after { position: absolute; left: 50%; bottom: 48px; z-index: 60; height: 30px; padding: 0 12px; border-radius: 9px; background: #faf7ff; color: #12091f; font: 600 14px/30px ${FONT}; opacity: 0; transform: translate(-50%, 6px); pointer-events: none; transition: opacity .12s, transform .16s; }
${T} > .tools [data-hxg]:hover::after, ${T} > .tools [data-hxg]:focus-visible::after { opacity: 1; transform: translate(-50%, 0); }
${T} > .tools > button.hxg-on { background: ${t('#cdb0ff')}; color: ${t('#160a30')}; }
${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act { color: #ffab9b; }
${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act:hover:not(:disabled), ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act.is-armed { background: ${c.bad}; color: #ffffff; }
${T} > .tools button:disabled { opacity: .4; cursor: default; }

/* Las tres columnas, cada una suelta. */
${T} .player-list-view { --c: ${t('#a89fbb')}; order: 3; flex: 1 1 30%; box-sizing: border-box; min-width: 0; min-height: 0; width: auto; height: calc(100% - 148px); margin: 0; padding: 8px 6px 6px; display: flex; flex-direction: column; border: 0; border-radius: 20px; overflow: hidden; }
${T} .player-list-view.t-red { --c: #ffb7a5; }
${T} .player-list-view.t-blue { --c: #b4ceff; }
${T} .player-list-view.t-spec { flex: 0 1 26%; }
${T} .player-list-view .buttons { flex: none; display: flex; flex-direction: row; align-items: center; gap: 0; height: 54px; margin: 0; padding: 0 6px; border: 0; background: none; }
${T} .player-list-view .buttons button { box-sizing: border-box; height: 36px; margin: 0; border: 0; border-radius: 10px; background: none; box-shadow: none; transform: none; cursor: pointer; transition: background-color .14s; }
${T} .player-list-view .buttons button:hover:not(:disabled) { background: rgba(255, 255, 255, .15); }
${T} .player-list-view .buttons button[data-hook="join-btn"] { position: relative; flex: 1; order: 0; min-width: 0; padding: 0 9px; display: flex; align-items: center; justify-content: flex-start; font: 400 21px/1.1 ${DELA}; letter-spacing: -.01em; text-align: left; text-transform: none; text-shadow: 0 1px 10px rgba(4, 1, 14, .55); color: var(--c); white-space: nowrap; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"] { color: #ffffff; }
${T} .player-list-view .buttons button[data-hook="join-btn"]::before { display: none; }
${T} .player-list-view .buttons button[data-hook="join-btn"]::after { content: attr(data-n); margin-left: 9px; font: 700 15px/1 ${FONT}; color: ${c.sub}; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"]) { flex: none; order: 1; width: 36px; min-width: 0; padding: 0; display: flex; align-items: center; justify-content: center; gap: 0; font-size: 0; line-height: 0; color: ${c.sub}; --ico: ${mask(I.eye)}; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"])::before { content: ""; width: 19px; height: 19px; background: currentColor; -webkit-mask: var(--ico) center / contain no-repeat; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"]) > * { display: none; }
${T} .player-list-view.t-spec .buttons button:not([data-hook="join-btn"]) { display: none; }
${T} .player-list-view .buttons button:disabled { opacity: .88; cursor: default; }
${T} .player-list-view .list { flex: 1; box-sizing: border-box; width: auto; height: auto; min-height: 0; margin: 0; padding: 4px 7px 7px; border: 0; border-radius: 0; background: none; box-shadow: none; overflow: hidden auto; }
.room-view .player-list-item { box-sizing: border-box; width: auto; max-width: 100%; min-height: 38px; margin: 0 0 6px; padding: 0 11px; display: flex; align-items: center; border: 0; border-radius: 11px; font: 650 16px/1.2 ${FONT}; color: ${c.paper}; text-shadow: 0 1px 6px rgba(4, 1, 14, .65); animation: hxgUp .26s cubic-bezier(.2, .9, .25, 1) backwards; }
/* Las filas con decoración miden lo que mide el nombre: así el dibujo no se estira. */
.room-view .player-list-item.tvm-peer-row { width: fit-content; margin: 0 0 6px; text-shadow: none; }
/* Cada jugador en su fila: un fondo apenas visible y una línea fina, para que los nombres no floten sueltos. */
.room-view .player-list-item:not(.tvm-peer-row) { background: rgba(255, 255, 255, .055); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .075); }
.room-view .player-list-item:not(.tvm-peer-row):hover { background: rgba(255, 255, 255, .12); }
.room-view .player-list-item [data-hook="name"] { flex: 1 1 auto; min-width: 0; }
.room-view .player-list-item:not(.tvm-peer-row):not(.admin) [data-hook="name"] { color: #ffffff; }
.room-view .player-list-item.admin:not(.tvm-peer-row) [data-hook="name"] { color: #ffd15c; }
.room-view .player-list-item [data-hook="ping"] { flex: none; width: auto; margin-left: 10px; color: ${c.sub}; font: 600 13px ${FONT}; }
/* En las tarjetas con diseño propio el dorado de admin no se leía: el nombre va con los colores de la tarjeta y la corona dice que es admin. */
.room-view .player-list-item.tvm-peer-row.admin [data-hook="name"] { background-image: var(--tvm-vip-name); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; text-shadow: none; }
.room-view .player-list-item.tvm-peer-row [data-hook="ping"] { background: rgba(12, 8, 24, .72); color: #ffffff; padding: 3px 7px; border-radius: 7px; }
.tvm-pa { background: ${t('#241a42')}; border-radius: 8px; box-shadow: none; }
.room-view .tvm-pa button.tvm-act { width: 28px; min-width: 28px; height: 26px; border-radius: 7px; background: rgba(255, 255, 255, .13); color: #ffffff; }
.room-view .tvm-pa button.tvm-act--danger:hover:not(:disabled), .room-view .tvm-pa button.tvm-act.is-armed { background: ${c.bad}; color: #ffffff; }

/* Abajo, en un renglón: tiempo, goles, estadio y Empezar. */
${R} > .settings { order: 5; box-sizing: border-box; min-width: 0; width: auto; height: 50px; margin: 0; padding: 0; display: flex; flex-direction: row; align-items: center; gap: 8px; border: 0; border-radius: 0; background: none; box-shadow: none; }
${R} > .settings > div { box-sizing: border-box; flex: 0 1 auto; width: auto; min-width: 0; height: 50px; margin: 0; padding: 0 7px 0 16px; display: flex; align-items: center; gap: 10px; border-radius: 15px; text-align: left; }
${R} > .settings > div:nth-child(n + 4) { display: none; }
${R} > .settings > div > .lbl { flex: none; width: auto; margin: 0; padding: 0; font: 600 15px ${FONT}; color: ${t('#d0c5e6')}; }
${R} > .settings > div > .val { flex: 0 1 auto; max-width: 128px; min-width: 0; width: auto; margin: 0; padding: 0 10px 0 0; display: block; font: 700 16px/1.3 ${FONT}; color: #ffffff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${R} > .settings select { box-sizing: border-box; flex: none; min-width: 0; width: 56px; height: 36px; margin: 0; padding: 0 8px; border: 0; border-radius: 10px; background: rgba(255, 255, 255, .1); box-shadow: none; color: #ffffff; font: 800 17px ${FONT}; -webkit-appearance: none; appearance: none; text-align: center; text-align-last: center; cursor: pointer; transition: background-color .14s; }
${R} > .settings select option { background: ${t('#181029')}; color: #ffffff; }
${R} > .settings select:hover:not(:disabled), ${R} > .settings button:hover:not(:disabled) { background: rgba(255, 255, 255, .2); }
${R} > .settings select:disabled { background: none; cursor: default; opacity: 1; }
${R} > .settings button { box-sizing: border-box; flex: none; width: auto; height: 36px; margin: 0; padding: 0 14px; border: 0; border-radius: 10px; background: rgba(255, 255, 255, .1); box-shadow: none; color: ${c.paper}; font: 700 14px ${FONT}; transition: background-color .14s; }
${R} > .controls { order: 7; box-sizing: border-box; display: flex; flex-direction: row-reverse; justify-content: flex-start; align-items: center; gap: 8px; width: auto; margin: 0 0 0 auto; padding: 0; }
${R}:not(.hxg-adm) > .controls { display: none; }
.room-view:not(.admin) > .container .admin-only, .room-view:not(.admin):not(#_) > .container > .teams .player-list-view .buttons > button.admin-only { display: none; }
.game-view.replayer .room-view > .container > .header-btns { display: none; }
${R} > .controls button { flex: none; width: auto; height: 52px; margin: 0; padding: 0 20px; display: flex; align-items: center; justify-content: center; gap: 10px; border: 0; border-radius: 16px; background: none; box-shadow: none; color: ${c.paper}; font: 700 16px ${FONT}; letter-spacing: 0; transform: none; filter: none; transition: transform .12s, filter .14s; }
${R} > .controls button[hidden] { display: none; }
${R} > .controls button > i { display: none; }
${R} > .controls button:not([data-hook="start-btn"]):not([data-hook="stop-btn"]):hover:not(:disabled) { background: rgba(255, 255, 255, .14); }
${R} > .controls button[data-hook="start-btn"], ${R} > .controls button[data-hook="stop-btn"] { padding: 0 38px; font: 400 19px/1 ${DELA}; }
${R} > .controls button[data-hook="start-btn"] { background: linear-gradient(100deg, ${t('#e3c4f6')}, ${t('#ab90ff')} 58%, ${t('#8f8cff')}); color: ${t('#160a30')}; }
${R} > .controls button[data-hook="stop-btn"] { background: ${c.bad}; color: #ffffff; }
/* Con partido, Pausar y Parar van juntos en su propio panel. */
${R}.hxg-live > .controls { position: relative; height: 50px; padding: 0 5px; border-radius: 15px; gap: 2px; }
${R}.hxg-live > .controls button { height: 40px; padding: 0 16px; border-radius: 11px; }
${R}.hxg-live > .controls button[data-hook="stop-btn"] { padding: 0 26px; font-size: 17px; }
${R} > .controls button:hover:not(:disabled) { filter: brightness(1.08); }
${R} > .controls button:active:not(:disabled) { transform: scale(.97); }

/*
 * El tablero: todo adentro de una sola pieza lisa. Ni velos, ni bordes, ni desenfoque: se dibuja
 * una vez y no hay nada que recomponer con la cancha atrás.
 */
${R} { gap: 0; border-radius: 16px; background: ${board}; box-shadow: none; }
.hxg-live > h1, .hxg-live > .header-btns, .hxg-live > .teams .player-list-view, .hxg-live > .teams > .tools, .hxg-live > .settings > div, .hxg-live > .controls { background: none; }
${R}::before, ${R}::after { margin: 0; }
${['h1', '.header-btns', '.teams .player-list-view', '.teams > .tools', '.settings > div', '.controls'].map((x) => `${R} > ${x}::before`).join(', ')} { display: none; }
${['red', 'spec', 'blue'].map((k) => `${H(k)}::before`).join(', ')} { display: none; }
${R} > h1, ${R} > .header-btns, ${T} .player-list-view, ${T} > .tools, ${R} > .settings > div, ${R}.hxg-live > .controls { background: none; border-radius: 0; }
${R} > h1 { height: 70px; padding: 0 20px 0 24px; font: 400 27px/66px ${DELA}; text-shadow: none; }
${R} > .header-btns { height: 70px; padding: 0 14px 0 0; gap: 8px; }
${R} > .header-btns button { border-radius: 11px; background: rgba(255, 255, 255, .09); }
${T} .player-list-view { height: calc(100% - 140px); padding: 0; border-radius: 0; box-shadow: inset 0 1px 0 ${rule}, inset 0 -1px 0 ${rule}; }
${T} .player-list-view.t-spec { box-shadow: inset 1px 0 0 ${rule}, inset -1px 0 0 ${rule}, inset 0 1px 0 ${rule}, inset 0 -1px 0 ${rule}; }
${T} .player-list-view .buttons { height: 48px; margin: 0 0 8px; padding: 0 8px 0 10px; }
${T} .player-list-view.t-spec .buttons { background: rgba(255, 255, 255, .06); }
${T} .player-list-view .buttons button[data-hook="join-btn"] { font: 400 20px/1.1 ${DELA}; text-shadow: none; }
${T} .player-list-view .buttons button[data-hook="join-btn"]::after { margin-left: auto; font: 400 19px/1 ${DELA}; color: inherit; }
${heads}
${T} .player-list-view .list { padding: 0 9px 9px; }
.room-view .player-list-item { min-height: 36px; margin: 0 0 2px; border-radius: 9px; text-shadow: none; animation: none; }
.room-view .player-list-item.tvm-peer-row { margin: 0 0 5px; }
.room-view .player-list-item:not(.tvm-peer-row) { background: none; box-shadow: none; }
.room-view .player-list-item:not(.tvm-peer-row):hover { background: rgba(255, 255, 255, .1); }
.room-view .player-list-item.hxg-me:not(.tvm-peer-row), .room-view .player-list-item.hxg-me:not(.tvm-peer-row):hover { background: ${t('#7a4dff')}; }
.room-view .player-list-item.hxg-me:not(.tvm-peer-row) [data-hook="ping"] { color: #ffffff; }
${R} > .settings { height: 70px; padding: 0 0 0 14px; }
${R} > .settings > div { height: 42px; padding: 0 5px 0 14px; border-radius: 11px; background: rgba(255, 255, 255, .065); }
${R} > .settings select, ${R} > .settings button { height: 32px; border-radius: 8px; }
${T} > .tools { height: 70px; margin: 0; padding: 0 0 0 6px; }
${T} > .tools [data-hxg]::after { bottom: 46px; }
${R} > .controls, ${R}.hxg-live > .controls { height: 70px; padding: 0 14px 0 0; }
${R} > .controls button, ${R}.hxg-live > .controls button { height: 44px; border-radius: 11px; }
${R} > .controls button[data-hook="start-btn"] { background: ${t('#7a4dff')}; color: #ffffff; }
/* En la sala sin partido, chat y ping van lisos como el tablero: atrás hay un dibujo y no la cancha. */
.game-view.hxg-lobby:not(.replayer):not(.chat-bg-full) .chatbox-view-contents, .game-view.hxg-lobby:not(.replayer):not(.chat-bg-full) .stats-view, .game-view.hxg-lobby > .buttons button { background: ${board}; }
.game-view.hxg-lobby:not(.replayer):not(.chat-bg-full) .chatbox-view-contents::before, .game-view.hxg-lobby:not(.replayer):not(.chat-bg-full) .stats-view::before, .game-view.hxg-lobby > .buttons button::before { display: none; }
.hxg-stage > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; }
.hxg-logo { top: auto; bottom: calc(100% + 8px); width: auto; height: auto; margin: 0; transform: translateX(-50%); } .hxg-logo > canvas { display: block; }

/* ── Con la sala abierta y jugando: chat, botones de arriba y ping, con el mismo velo ── */
${HV} .chatbox-view { width: min(740px, 60vw); bottom: 12px; }
${HV} .chatbox-view-contents > .drag { top: 2px; }
${o.chat ? `${HV} .chatbox-view-contents { background: ${veilLive}; }` : ''}
${HV} .chatbox-view-contents { box-sizing: border-box; padding: 3px 12px 6px; border: 0; border-radius: 16px; box-shadow: none; font-family: ${FONT}; }
${edge(`${HV} .chatbox-view-contents`)}
${HV} .chatbox-view-contents > .log .log-contents p { text-shadow: 0 1px 4px rgba(4, 1, 14, .8); }
${HV} .chatbox-view-contents > .input { position: relative; height: 25px; margin: 2px 0 0; padding: 0 5px 0 0; border-radius: 11px; background: rgba(255, 255, 255, .1); }
${HV} .chatbox-view-contents > .input:focus-within { background: rgba(255, 255, 255, .19); }
${HV} .chatbox-view-contents > .input input[type="text"], ${HV} .chatbox-view-contents > .input input[type="text"]:focus { height: 100%; padding: 0 12px; border: 0; border-radius: 11px; background: none; box-shadow: none; outline: 0; color: #ffffff; }
${HV} .chatbox-view-contents > .input button { background: none; box-shadow: none; border: 0; }
${HV} .chatbox-view-contents > .input .tvm-chatbtn { padding: 3px 7px; border-radius: 7px; }
${HV} .chatbox-view-contents > .input .tvm-chatbtn:hover { background: rgba(255, 255, 255, .15); }
${HV} .stats-view-container + .chatbox-view + .bottom-spacer { display: none; }
.game-view > .buttons { top: ${h(14)}; right: ${h(14)}; height: auto; padding: 0; gap: ${h(8)}; border: 0; border-radius: 0; background: none; box-shadow: none; }
.game-view > .buttons button { position: relative; min-width: ${h(44)}; height: ${h(40)}; padding: 0 ${h(12)}; border: 0; border-radius: ${h(13)}; background: ${veilLive}; box-shadow: none; color: #ffffff; transition: background-color .14s; }
.game-view > .buttons button[data-hook="settings"], .game-view > .buttons button[data-hook="sound-btn"] { padding: 0; }
.game-view > .buttons button:hover:not(:disabled) { background: rgba(74, 52, 128, .86); border: 0; }
${edge('.game-view > .buttons button')}
.stats-view > p, .stats-view > div:not(.hxg-ping) { display: none; }
${HV} .stats-view-container { position: fixed; ${{ bl: 'left: 14px; bottom: 12px', br: 'right: 14px; bottom: 12px', tl: 'left: 14px; top: 14px' }[o.pos] || 'left: 14px; bottom: 12px'}; z-index: 2; margin: 0; pointer-events: none; }
.stats-view { position: relative; box-sizing: border-box; width: auto; margin: 0; line-height: 1.2; font-size: ${{ min: 13, chico: 15, medio: 18 }[o.size] || 13}px; }
${o.box ? `${HV} .stats-view { padding: .5em .75em .55em; border: 0; border-radius: 13px; background: ${veilLive}; text-shadow: 0 1px 4px rgba(4, 1, 14, .8); }\n${edge(`${HV} .stats-view`)}` : ''}
.hxg-ping { position: relative; display: block; font-family: ${FONT}; font-variant-numeric: tabular-nums; color: #ffffff; }
.hxg-ping > span { display: flex; align-items: baseline; gap: .3em; }
.hxg-ping b { font: ${o.size === 'min' ? `750 1.2em/1.1 ${FONT}` : `400 1.6em/1.1 ${DELA}`}; }
.hxg-ping em, .hxg-ping u { font-style: normal; text-decoration: none; font-weight: 600; font-size: .88em; color: #d8cdea; }
.hxg-ping u { display: ${o.fps ? 'inline' : 'none'}; margin-left: auto; padding-left: .9em; }
.hxg-ping u strong { font-weight: 750; color: #ffffff; }
.hxg-ping canvas { display: ${o.graph === 'none' ? 'none' : 'block'}; width: 9.2em; height: 1.7em; margin-top: .35em; }

/* Todo lo que HaxBall muestra antes de estar en la sala flota sobre la lista de Salas. */
`);
}

/* ── Los dibujos ───────────────────────────────────────────────────────── */
const disc = (x, y, r, col, tx, st = '') => `<g transform="translate(${x} ${y})"><g style="${st}"><circle r="${r}" fill="${col}" stroke="#1a0b3d" stroke-width="${(r * 0.13).toFixed(1)}"/><text y="${(r * 0.36).toFixed(1)}" text-anchor="middle" font-weight="800" font-size="${Math.round(r)}" fill="#fff">${tx}</text></g></g>`;
const E = 'cubic-bezier(.2,.9,.25,1)';
const lockArt = (arc, body, key) => `<g transform="translate(200 56)"><g style="${body};transform-origin:0 34px"><path d="M-15-6V-18A15 15 0 0 1 15-18V-6" fill="none" stroke="#faf7ff" stroke-width="8" style="${arc};transform-origin:15px -6px"/><rect x="-27" y="-8" width="54" height="42" rx="10" fill="#faf7ff"/><circle cy="10" r="6" fill="#6b34db"/><path d="M0 12V22" stroke="#6b34db" stroke-width="5" stroke-linecap="round"/></g></g><g style="${key};transform-origin:129px 66px"><g transform="translate(118 66)" fill="none" stroke="#f2c14e" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><circle cx="-20" r="15"/><path d="M-5 0H42M28 0V11M39 0V13"/></g></g>`;
const ART = {
  pitch: `<g fill="none" stroke="#faf7ff" stroke-width="3.500">${['M112 16H288V90H112Z', 'M200 16V90', 'M183 53a17 17 0 1 0 34 0a17 17 0 1 0-34 0', 'M112 38H101V68H112M288 38H299V68H288'].map((d, i) => `<path pathLength="1" stroke-dasharray="1" d="${d}" style="animation:hxgDraw .7s ${i * 0.1}s both"/>`).join('')}</g><circle cx="200" cy="53" r="6.500" fill="#fff" stroke="#141218" stroke-width="2.500"/>`,
  pass: lockArt('animation:hxgArc 1.1s .1s both', '', `animation:hxgKey 1s .1s ${E} both`),
  bad: lockArt('', 'animation:hxgNo .5s .25s', 'animation:hxgBadKey 1s ease-in both'),
  captcha: `<path d="M0 82H400V106H0Z" fill="#1a0b3d" opacity=".45"/><rect x="246" y="26" width="16" height="58" rx="5" fill="#faf7ff"/><g style="animation:hxgBar .8s .5s ${E} both;transform-origin:254px 46px"><rect x="150" y="40" width="108" height="12" rx="6" fill="#faf7ff"/><path d="M168 40h16l-8 12h-16ZM202 40h16l-8 12h-16ZM236 40h14l-8 12h-14Z" fill="#e5533c"/></g>${disc(196, 64, 18, '#e56e56', 'M', `animation:hxgPass 1.5s ${E} both`)}`,
  closed: `<ellipse cx="200" cy="96" rx="150" ry="18" fill="none" stroke="#e6d8ff" stroke-width="2.500" opacity=".8"/><circle cx="200" cy="92" r="8" fill="#fff" stroke="#120b1e" stroke-width="2"/>${[[46, 1], [110, 0.8], [354, -1], [290, -0.8]].map(([x, s], i) => `<g transform="translate(${x} 0) scale(${s} 1)"><path d="M0 106V20" stroke="#1a0b3d" stroke-width="5"/><rect x="-15" y="8" width="30" height="16" rx="4" fill="#1a0b3d"/><g style="animation:hxgOff .4s ${0.3 + i * 0.28}s both"><path d="M12 24 150 106H20L-8 24Z" fill="#fff3c4" opacity=".3"/><rect x="-12" y="11" width="24" height="10" rx="3" fill="#fff3c4"/></g></g>`).join('')}<rect width="400" height="106" fill="#0b0518" style="animation:hxgNight 1.2s .3s both"/>`,
  kicked: `${disc(170, 56, 17, '#5689e5', '!', `animation:hxgPush .8s ${E} both`)}<g transform="translate(214 56)"><g style="animation:hxgFly 1.1s .15s cubic-bezier(.2,.6,.4,1) both"><circle r="17" fill="#e56e56" stroke="#1a0b3d" stroke-width="2.500"/><text y="6" text-anchor="middle" font-weight="800" font-size="17" fill="#fff">M</text></g></g>`,
  banned: `${disc(152, 62, 20, '#e56e56', 'M', 'animation:hxgSad .9s both')}<g transform="translate(236 58)"><g style="animation:hxgCard .6s .1s cubic-bezier(.3,1.4,.5,1) both;transform-origin:0 60px"><rect x="-20" y="-40" width="40" height="58" rx="6" fill="#ff4b3e" stroke="#faf7ff" stroke-width="3.500"/></g></g>`,
  net: '<g style="animation:hxgCabA .9s .2s both"><path d="M-10 54H150" stroke="#faf7ff" stroke-width="8"/><path d="M148 34H168A20 20 0 0 1 168 74H148Z" fill="#faf7ff"/><path d="M186 44H202M186 64H202" stroke="#faf7ff" stroke-width="6" stroke-linecap="round"/></g><g style="animation:hxgCabB .9s .2s both"><path d="M250 54H410" stroke="#faf7ff" stroke-width="8"/><path d="M206 32H236Q254 32 254 54T236 76H206Z" fill="#faf7ff"/></g><g stroke="#ffd37a" stroke-width="5" stroke-linecap="round" style="animation:hxgSpark 1s .2s both"><path d="M202 24 196 10M202 84 208 98M214 22 224 11M190 86 180 96"/></g>',
  full: '<g style="animation:hxgSign 1.8s cubic-bezier(.4,0,.4,1) both;transform-origin:200px -30px"><path d="M150 -30V32M250 -30V32" stroke="#faf7ff" stroke-width="4"/><rect x="122" y="30" width="156" height="50" rx="10" fill="#faf7ff"/><circle cx="150" cy="39" r="3.500" fill="#6b34db"/><circle cx="250" cy="39" r="3.500" fill="#6b34db"/><text x="200" y="67" text-anchor="middle" font-weight="900" font-size="28" letter-spacing="1" fill="#5a28c4">LLENA</text></g>',
  leave: `<rect x="222" y="14" width="62" height="92" rx="4" fill="#1a0b3d"/><g style="animation:hxgDoor .5s .15s ${E} both;transform-origin:284px 0"><rect x="222" y="14" width="62" height="92" rx="4" fill="#faf7ff"/><circle cx="233" cy="62" r="4" fill="#6b34db"/></g>${disc(130, 82, 18, '#e56e56', 'M', `animation:hxgWalk .8s .45s ${E} both`)}`,
  kick: `<path d="M300 -5V112" stroke="#faf7ff" stroke-width="4" stroke-dasharray="10 8"/>${disc(140, 54, 20, '#e56e56', 'M', 'animation:hxgHit .8s .15s both')}${disc(222, 54, 20, '#5a4490', '?', 'animation:hxgTie .8s .15s both')}`,
  link: '<g transform="translate(200 54)" fill="none" stroke-width="10"><rect x="-61" y="-17" width="74" height="34" rx="17" stroke="#faf7ff"/><rect x="-13" y="-17" width="74" height="34" rx="17" stroke="#c9a8ff"/></g>'
};

function art(doc, dialog, kind, red) {
  const old = dialog.querySelector(':scope > .hxg-art');
  if (old) old.remove();
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'hxg-art'); svg.setAttribute('viewBox', '0 0 400 106'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ART[kind];
  dialog.prepend(svg);
  dialog.classList.add('hxg');
  dialog.classList.toggle('hxg-red', !!red);
}

/** Qué pasó, según el texto de HaxBall (en inglés o ya traducido). */
function reasonOf(text) {
  const t = String(text || '');
  if (/bane|banned/i.test(t)) return 'banned';
  if (/echaron|kicked/i.test(t)) return 'kicked';
  if (/llena|full/i.test(t)) return 'full';
  if (/incorrecta|wrong password/i.test(t)) return 'bad';
  if (/se cerró|was closed/i.test(t)) return 'closed';
  return 'net';
}
const SAY = {
  es: { banned: 'Te banearon', kicked: 'Te echaron de la sala', full: 'No hay lugar', bad: 'Contraseña incorrecta', closed: 'La sala se cerró', net: 'Se cortó la conexión', again: 'Reintentar', back: 'Volver a entrar', other: 'Ver otras salas', stay: 'Quedarme', captcha: '¿Sos una persona?', pass: 'Esta sala tiene contraseña', badP: 'Fijate las mayúsculas y probá de nuevo.', passP: 'Pedísela al que la creó.', netP: 'Fijate si tenés internet.', closedP: 'La cerró el host o se le cortó internet.', kick: 'Kickear', ban: 'Banear', k1: 'Puede volver a entrar', b1: 'No puede volver', out: 'Sacar a', chips: ['Inactivo', 'Insultos', 'Juega mal'], reason: 'O escribí el motivo', x: 'Cerrar' },
  en: { banned: 'You were banned', kicked: 'You were kicked', full: 'No room left', bad: 'Wrong password', closed: 'The room was closed', net: 'Connection lost', again: 'Try again', back: 'Join again', other: 'Other rooms', stay: 'Stay', captcha: 'Are you human?', pass: 'This room has a password', badP: 'Check the capitals and try again.', passP: 'Ask whoever created it.', netP: 'Check your internet connection.', closedP: 'The host closed it or lost connection.', kick: 'Kick', ban: 'Ban', k1: 'Can join again', b1: 'Cannot come back', out: 'Remove', chips: ['Inactive', 'Insults', 'Trolling'], reason: 'Or type the reason', x: 'Close' }
};

/**
 * Viste las ventanas que haya abiertas. `o.again` (opcional) vuelve a entrar a la misma sala.
 * Cada ventana se viste una sola vez: queda marcada.
 */
function decorate(doc, o = {}) {
  const s = SAY[o.en ? 'en' : 'es'];
  const btn = (label, cls, run) => { const b = doc.createElement('button'); b.type = 'button'; b.className = cls || ''; b.textContent = label; b.addEventListener('click', run); return b; };
  for (const d of doc.querySelectorAll('.dialog')) {
    if (d.dataset.hxg) continue;
    const h = d.querySelector(':scope > h1');
    const q = (hook) => d.querySelector(`[data-hook="${hook}"]`);
    if (d.closest('.disconnected-view')) {
      d.dataset.hxg = '1';
      const ps = [...d.querySelectorAll('p, [data-hook="reason"]')];
      const text = ps.map((x) => x.textContent).join(' ').trim() || d.textContent;
      const kind = reasonOf(text);
      art(doc, d, kind, kind !== 'closed' && kind !== 'full');
      if (h) h.textContent = s[kind];
      // «Te echaron» y los demás casos claros ya están en el título; si HaxBall dio un motivo, se deja.
      const why = text.match(/[:(«"]\s*([^)»"]{2,120})/);
      if (ps[0] && !(why && (kind === 'kicked' || kind === 'banned'))) ps[0].textContent = { closed: s.closedP, net: `${s.netP} ${text}`.trim(), bad: s.badP }[kind] || text;
      const ok = q('ok') || [...d.querySelectorAll('button')].pop();
      if (ok) {
        ok.textContent = s.other; ok.classList.add('hxg-main');
        const foot = doc.createElement('div'); foot.className = 'hxg-foot';
        const rep = q('replay') || q('replay-btn') || [...d.querySelectorAll('button')].find((b) => b !== ok && /replay/i.test(b.textContent));
        ok.parentElement.insertBefore(foot, ok);
        if (rep) foot.append(rep);
        if (o.again && kind !== 'banned') foot.append(btn(kind === 'kicked' ? s.back : s.again, '', o.again));
        foot.append(ok);
        if (foot.children.length > 2) foot.classList.add('hxg-foot3');
        if (ps[0] && ps[0].textContent.replace(/\W/g, '') === s[kind].replace(/\W/g, '')) ps[0].style.display = 'none';
      }
    } else if (d.closest('.room-password-view')) {
      d.dataset.hxg = '1';
      const bad = !!o.badPass;
      art(doc, d, bad ? 'bad' : 'pass', bad);
      d.classList.add('hxg-pass'); d.classList.toggle('is-bad', bad);
      if (h) h.textContent = bad ? s.bad : s.pass;
      const p = doc.createElement('p'); p.textContent = bad ? s.badP : s.passP; if (h) h.after(p);
      const ok = q('ok'); if (ok) { ok.classList.add('hxg-main'); const no = q('cancel'); if (no && no.parentElement === ok.parentElement) ok.parentElement.append(ok); }
    } else if (d.classList.contains('kick-player-view')) {
      const kick = q('kick'), ban = q('ban-btn'), text = q('ban-text'), why = q('reason'), no = q('close');
      if (!kick || !ban || !text) continue;
      d.dataset.hxg = '1'; d.dataset.tvm = '1';
      const who = h ? h.textContent.replace(/^\s*(Kick|Echar)\s*(a\s+)?/i, '').trim() : '';
      art(doc, d, 'kick', true);
      if (h) h.textContent = `${s.out} ${/\w/.test(who) ? who : ''}`.trim();
      const off = text.textContent.trim();
      const go = (b) => { if ((text.textContent.trim() !== off) !== b) ban.click(); kick.click(); };
      const chips = doc.createElement('div'); chips.className = 'hxg-chips';
      for (const c of s.chips) chips.append(btn(c, '', (e) => { why.value = c; why.dispatchEvent(new Event('input', { bubbles: true })); for (const x of chips.children) x.classList.toggle('is-on', x === e.currentTarget); }));
      if (why) { why.placeholder = s.reason; why.style.width = '100%'; const row = why.closest('.label-input'); (row || why).before(chips); if (row) { const l = row.querySelector('label'); if (l) l.style.display = 'none'; } }
      const two = doc.createElement('div'); two.className = 'hxg-two';
      const a = doc.createElement('span'), b = doc.createElement('span'); a.textContent = s.k1; b.textContent = s.b1;
      two.append(btn(s.kick, 'hxg-main', () => go(false)), btn(s.ban, 'hxg-ban', () => go(true)), a, b);
      d.append(two);
      if (no) { const x = btn('', 'hxg-x', () => no.click()); x.setAttribute('aria-label', s.x); d.append(x); }
    } else if (q('admin') && q('kick')) {
      d.dataset.hxg = '1'; d.classList.add('hxg-who');
    } else if (d.classList.contains('leave-room-view') || q('leave')) {
      d.dataset.hxg = '1';
      art(doc, d, 'leave');
      const go = q('leave'), no = q('cancel') || q('close');
      if (no) { no.textContent = s.stay; no.classList.add('hxg-main'); }
      if (go) go.style.setProperty('color', '#ffa593', 'important');
      if (go && no && go.parentElement === no.parentElement) { const f = doc.createElement('div'); f.className = 'hxg-foot'; go.before(f); f.append(go, no); }
    } else if (d.classList.contains('pick-stadium-view')) {
      d.dataset.hxg = '1'; art(doc, d, 'pitch');
      if (h) h.textContent = o.en ? 'Pick a stadium' : 'Elegir cancha';
    } else if (h && /humanos|humans/i.test(h.textContent)) {
      d.dataset.hxg = '1'; d.classList.add('hxg-captcha');
      art(doc, d, 'captcha'); h.textContent = s.captcha;
    } else if (q('link') && q('copy')) {
      d.dataset.hxg = '1'; art(doc, d, 'link'); const cp = q('copy'); cp.classList.add('hxg-main');
    }
  }
}

/* Un motor por documento: el juego se recarga y el documento cambia. */
const engines = new WeakMap();
function engine(doc) {
  let e = engines.get(doc);
  if (!e) { e = { lobby: false, back: false }; e.a = aura(doc, () => e.lobby && !e.back); engines.set(doc, e); }
  return e;
}
/** Con la pestaña atrás de otra no se dibuja: esa placa es de la sala que se está jugando. */
function background(doc, on) { const e = engines.get(doc); if (!e || e.back === on) return; e.back = on; if (e.logo && e.logo.anim && e.lobby) { if (on) e.logo.anim.pause(); else e.logo.anim.play(); } if (!on) e.a.wake(); }
/** El tema del momento para el fondo, el título y el logo. */
function tint(doc, p, still) {
  const e = engine(doc), own = p && p.label === 'Haxtral', key = `${p && p.accent}|${own}`;
  if (e.key !== key) { e.key = key; e.a.theme({ accent: p && p.accent, home: own }); }
  e.a.setStill(!!still); e.a.wake(0, true);
}

/**
 * El festejo: «¡GOOOL!» grande sobre la cancha. El cartel queda dibujado de antemano (al
 * entrar a la sala) y en el gol sólo se mueve con transform y opacity: no se dibuja nada
 * mientras la pelota está en juego.
 */
const GOLCSS = `#hxg-gol{position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;visibility:hidden;contain:layout style;font-family:${FONT}}
#hxg-gol.is-on{visibility:visible}#hxg-gol.is-on>*{will-change:transform,opacity}
#hxg-gol>.v{position:absolute;left:12%;top:10%;width:76%;height:68%;opacity:0;background:radial-gradient(closest-side,rgba(5,2,16,.72),rgba(5,2,16,0))}
#hxg-gol>.t{position:relative;margin:0;font:800 min(150px,12.5vw)/1.3 ${UNB};letter-spacing:-.035em;white-space:nowrap;color:#fff;opacity:0}
#hxg-gol>.t.is-aufx{color:transparent}
#hxg-gol>.l{position:absolute;left:50%;top:50%;height:104px;margin:-222px 0 0 -58px;opacity:0}
#hxg-gol:not(.is-club)>.l{visibility:hidden}
#hxg-gol>.n{position:relative;margin:2px 0 0;max-width:90vw;font:800 min(26px,3.6vw)/1.35 ${FONT};color:#fff;text-align:center;text-shadow:0 1px 7px rgba(5,2,16,.85);opacity:0}
#hxg-gol>.n small{display:block;font-size:.72em;font-weight:600}
#hxg-gol .aufx,#hxg-gol .aulogo canvas{position:absolute}#hxg-gol .aulogo{position:relative;display:block}`;
function goalReady(doc, en) {
  const e = engine(doc);
  if (e.gol && e.gol.isConnected) return e.gol;
  const mk = (t, c) => { const n = doc.createElement(t); n.className = c; return n; };
  const st = doc.createElement('style'); st.textContent = GOLCSS;
  const g = doc.createElement('div'), t = mk('p', 't'), l = mk('div', 'l');
  g.id = 'hxg-gol'; g.setAttribute('aria-hidden', 'true'); t.textContent = en ? 'GOOOAL!' : '¡GOOOL!';
  l.append(e.a.logo(104, { shine: false, float: false }));
  g.append(st, mk('div', 'v'), l, t, mk('p', 'n')); doc.body.append(g); e.gol = g;
  e.a.text(t, 'telas', { sweep: false, once: true });
  const bake = () => e.a.wake(0, true);
  bake();
  try {
    doc.fonts.load('800 40px Unbounded', 'GOL¡').then(bake, bake);
    // La letra del nombre, abierta de antemano: hacerlo en el primer gol trababa un cuarto de segundo.
    doc.fonts.load(`800 26px ${FONT}`, 'aÁ1'); doc.fonts.load(`600 26px ${FONT}`, 'aÁ1');
  } catch (x) { /* sin aviso de fuentes */ }
  return g;
}
/** Suelta el festejo. `again`: ya está en pantalla y sólo llegó quién lo hizo. */
function goal(doc, o) {
  const g = goalReady(doc, o.en), n = g.querySelector('.n'), e = engine(doc), say = (es, x) => (o.en ? x : es);
  const STREAK = say(['', '', 'Doblete', 'Triplete', 'Póker', 'Manito'], ['', '', 'Brace', 'Hat-trick', 'Four goals', 'Five goals']);
  const team = { red: say('Gol del Rojo', 'Red scores'), blue: say('Gol del Azul', 'Blue scores') }[o.team] || '';
  n.textContent = o.name ? (o.own ? say(`En contra, de ${o.name}`, `Own goal by ${o.name}`) : o.count > 1 && STREAK[o.count] ? say(`${STREAK[o.count]} de ${o.name}`, `${STREAK[o.count]} for ${o.name}`) : o.name) : team;
  if (o.assist && !o.own) { const a = doc.createElement('small'); a.textContent = say(`Asistencia de ${o.assist}`, `Assist by ${o.assist}`); n.append(a); }
  g.classList.toggle('is-club', !!o.club);
  if (o.again && e.golAt && Date.now() - e.golAt < 2200) return true;
  e.golAt = Date.now(); clearTimeout(e.golT); g.classList.add('is-on');
  const D = 2600, E = 'cubic-bezier(.2, 1.3, .35, 1)', out = { opacity: 0, transform: 'translateY(-14px)' }, on = { opacity: 1, transform: 'none' };
  const go = (q, from, d, at) => { const x = g.querySelector(q); if (x && x.animate) x.animate([Object.assign({ offset: 0, easing: E }, from), Object.assign({ offset: d / (D - at) }, on), Object.assign({ offset: 1 - 240 / (D - at) }, on), Object.assign({ offset: 1 }, out)], { duration: D - at, delay: at, fill: 'both' }); };
  go('.v', { opacity: 0, transform: 'none' }, 180, 0); go('.t', { opacity: 0, transform: 'scale(2) rotate(-5deg)' }, 560, 0); go('.l', { opacity: 0, transform: 'translateY(-60px) scale(.6)' }, 520, 140); go('.n', { opacity: 0, transform: 'translateY(18px)' }, 420, 300);
  e.golT = setTimeout(() => { g.classList.remove('is-on'); for (const x of g.children) if (x.getAnimations) for (const a of x.getAnimations()) a.cancel(); }, D + 40);
  return true;
}

/** Corta el festejo en seco: en una grabación se saltó a otro momento. */
function goalStop(doc) {
  const e = engines.get(doc);
  if (!e || !e.gol || !e.gol.classList.contains('is-on')) return;
  clearTimeout(e.golT); e.golAt = 0; e.gol.classList.remove('is-on');
  for (const x of e.gol.children) if (x.getAnimations) for (const a of x.getAnimations()) a.cancel();
}

/* Los colores de la casa llevados al tema, en [r, g, b]. */
function shades(accent, own) {
  const t = aura.tint({ accent, home: own }), read = (hex) => { const m = String(t(hex)).match(/^#([0-9a-f]{6})/i); if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); return (String(t(hex)).match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number); };
  return { v: read('#7a4dff'), n: read('#130e1f'), p: read('#f0ecfb') };
}
/** El fondo quieto y el logo de arriba del tablero. Se dibujan de nuevo sólo si cambió algo de lo elegido. */
function ground(doc, e, view, box) {
  const o = Object.assign({}, ROOM, e.look), kind = GROUNDS.includes(o.fondo) ? o.fondo : 'media', w = Math.min(1920, view.clientWidth || 1366), h = Math.round(w * (view.clientHeight || 768) / (view.clientWidth || 1366));
  const top = Math.max(0, (view.clientHeight - box.offsetHeight) / 2), size = Math.min(74, Math.floor(top - 20)), key = [kind, e.key, o.grano, Math.round(w / 160), Math.round(h / 160), size].join();
  if (e.groundKey === key) return; e.groundKey = key; e.live = kind === 'vivo'; e.stage.replaceChildren(); e.mark.replaceChildren(); e.logo = null; e.bg = null;
  if (kind === 'vivo') { e.a.C.calm = true; e.logo = e.a.logo(74, { keep: true }); e.mark.append(e.logo); e.bg = e.a.bg(e.stage, { scene: 'telas', oc: [.5, .5], dim: .6 }); e.a.wake(0, true); return; }
  const c = doc.createElement('canvas'), col = shades(...String(e.key || '#a56bff|true').split('|').map((x, i) => (i ? x === 'true' : x === 'undefined' ? '' : x))); c.width = w; c.height = h; quiet.paint(c, kind, col, { grain: o.grano }); e.stage.append(c);
  if (!quiet.hasLogo(kind) && size >= 34) { const z = doc.defaultView.devicePixelRatio || 1, l = quiet.cut(doc, Math.round(size * z), col, false); l.style.cssText = `width:${size}px;height:${size}px`; e.mark.append(l); }
}

/**
 * El cuadro del ping. HaxBall ya escribe el ping y los FPS (los FPS, una vez por segundo): esto sólo
 * escucha cuando los escribe y los acomoda, así que entre medio no corre nada.
 */
function pingBox(doc, opt) {
  const e = engine(doc); if (opt) e.look = opt;
  const o = Object.assign({}, ROOM, e.look), host = doc.querySelector('.stats-view'); if (!host) return;
  let k = host._hx;
  if (!k) {
    const el = doc.createElement('div'); el.className = 'hxg-ping'; el.innerHTML = '<span><b>–</b><em>ms</em><u><strong>–</strong> FPS</u></span><canvas width="184" height="34"></canvas>'; host.append(el);
    const pp = host.querySelector('[data-hook="ping"]'), pf = host.querySelector('[data-hook="fps"]'), b = el.querySelector('b'), f = el.querySelector('strong'), cv = el.querySelector('canvas');
    k = host._hx = { list: [], o };
    k.draw = () => {
      if (k.o.graph === 'none') return;
      const g = cv.getContext('2d'), W = 184, H = 34, L = k.list, col = (v) => (v < 80 ? '#7fe0a3' : v < 150 ? '#ffd35c' : '#ff8a73'), top = Math.max(120, ...L), y = (v) => H - 3 - Math.min(1, v / top) * (H - 7);
      g.clearRect(0, 0, W, H); if (!L.length) return;
      if (k.o.graph === 'bars') { L.forEach((v, i) => { const x = W - (L.length - i) * 6; g.fillStyle = col(v); g.fillRect(x, y(v), 4, H - y(v)); }); return; }
      g.beginPath(); L.forEach((v, i) => g.lineTo(W - 2 - (L.length - 1 - i) * 6, y(v))); g.lineWidth = 3; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = col(L[L.length - 1]); g.stroke();
    };
    const read = () => { const v = /(\d+)/.exec(pp ? pp.textContent : ''); if (!v) return; const n = Math.min(999, +v[1]); b.textContent = n; k.list.push(n); if (k.list.length > 31) k.list.shift(); k.draw(); };
    const fps = () => { const v = /(\d+)/.exec(pf ? pf.textContent : ''); if (v) f.textContent = v[1]; };
    const MO = doc.defaultView.MutationObserver; if (pp) new MO(read).observe(pp, { childList: true, characterData: true, subtree: true }); if (pf) new MO(fps).observe(pf, { childList: true, characterData: true, subtree: true });
    read(); fps();
  }
  if (k.o.graph !== o.graph) { k.o = o; k.draw(); }
}

function roomStage(doc) {
  pingBox(doc);
  const box = doc.querySelector('.room-view > .container');
  const game = doc.querySelector('.game-view');
  /* HaxBall marca la pantalla con una clase al abrir y cerrar el menú. Se mira directo: el aviso general
     a veces se saltea (depende de qué haya en el centro de la pantalla) y el fondo llegaba un segundo tarde. */
  if (game && !game._hxgEye) {
    let open = game.classList.contains('showing-room-view');
    game._hxgEye = new doc.defaultView.MutationObserver(() => { const now = game.classList.contains('showing-room-view'); if (now !== open) { open = now; roomStage(doc); } });
    game._hxgEye.observe(game, { attributes: true, attributeFilter: ['class'] });
  }
  if (!box) {
    const o = engines.get(doc);
    if (o && o.box) { o.inside = false; clearTimeout(o.inT); o.box.parentElement && o.box.parentElement.classList.remove('hxg-in'); if (o.stage) { clearTimeout(o.bye); o.stage.remove(); o.stage.classList.remove('is-out'); } o.lobby = false; o.box = null; if (o.logo && o.logo.anim) o.logo.anim.pause(); }
    if (game && game.classList.contains('hxg-lobby')) game.classList.remove('hxg-lobby'); if (doc.documentElement.classList.contains('hxg-idle')) doc.documentElement.classList.remove('hxg-idle');
    return;
  }
  const view = box.parentElement, e = engine(doc), win = doc.defaultView;
  /*
   * El fondo, el logo y el título con efecto son sólo de la sala sin partido, y se arman una vez:
   * HaxBall rehace el menú cada vez que se abre, y ellos se mudan al nuevo. En pleno partido no se
   * toca nada de esto: armarlo ahí congelaba la cancha (medido: 436 ms la primera vez).
   */
  const dress = () => {
    if (!e.stage) {
      e.stage = doc.createElement('div'); e.stage.className = 'hxg-stage'; e.stage.setAttribute('aria-hidden', 'true');
      e.mark = doc.createElement('div'); e.mark.className = 'hxg-logo'; e.mark.setAttribute('aria-hidden', 'true');
      view.prepend(e.stage);
    }
    if (e.stage.parentElement !== view) view.prepend(e.stage);
    if (e.mark.parentElement !== box) box.append(e.mark);
    ground(doc, e, view, box);
  };
  /*
   * ¿Hay partido? El botón «Menú» de HaxBall se apaga cuando no hay, y se entera en el acto aunque el
   * menú esté cerrado. «Parar» se actualiza recién un cuadro después de abrirlo, y mientras tanto
   * recordaba la vez anterior: de ahí salían el fondo viejo sobre la cancha y la cancha verde vacía.
   */
  const menuB = doc.querySelector('.game-view > .buttons [data-hook="menu"]');
  const paint = () => {
    const stop = box.querySelector('[data-hook="stop-btn"]'), live = menuB ? !menuB.disabled : !!stop && !stop.hidden;
    for (const n of [box, view]) if (n.classList.contains('hxg-live') !== live) n.classList.toggle('hxg-live', live);
    if (game && game.classList.contains('hxg-lobby') !== !live) game.classList.toggle('hxg-lobby', !live);
    const top = doc.documentElement; if (top.classList.contains('hxg-idle') !== !live) top.classList.toggle('hxg-idle', !live);
    if (e.lobby === !live && e.box === box) { if (!live && e.stage) ground(doc, e, view, box); return; }
    const seen = e.box === box && e.lobby; // ¿estaba a la vista el fondo de «sin partido»?
    e.lobby = !live; e.box = box;
    { const ch = doc.querySelector('.chatbox-view-contents'), b = ch && ch.getBoundingClientRect(), low = b && b.height > 4 ? doc.defaultView.innerHeight - b.top : 78; box.style.setProperty('--hxg-low', `${Math.round(Math.min(doc.defaultView.innerHeight * .5, Math.max(78, low) * 2 + 20))}px`); box.classList.add('room-low'); }
    // La entrada con partido la hace la pantalla entera del menú, con el desenfoque incluido.
    if (live && !seen && !e.inside) { view.classList.add('hxg-in'); win.clearTimeout(e.inT); e.inT = win.setTimeout(() => view.classList.remove('hxg-in'), 260); } e.inside = true;
    // Al arrancar con el menú abierto el fondo se desvanece y aparece la cancha; al parar, al revés.
    win.clearTimeout(e.bye); e.bye = 0;
    if (!live) { dress(); e.stage.classList.remove('is-out'); }
    else if (e.stage) { e.mark.remove(); if (seen && e.stage.parentElement === view) { e.stage.classList.add('is-out'); e.bye = win.setTimeout(() => { e.stage.remove(); e.stage.classList.remove('is-out'); }, 260); } else e.stage.remove(); }
    if (e.logo && e.logo.anim) { if (live) e.logo.anim.pause(); else e.logo.anim.play(); }
    e.a.rest(live || !e.live); if (!live && e.live) e.a.wake(0, true);
  };
  if (!box._hxg) {
    // HaxBall reescribe estos atributos en cada cuadro aunque no cambien: se actúa sólo si cambiaron.
    const mark = menuB || box.querySelector('[data-hook="stop-btn"]'), key = menuB ? 'disabled' : 'hidden'; let was = mark ? mark[key] : null;
    const eye = new win.MutationObserver(() => { if (mark[key] === was) return; was = mark[key]; if (box.isConnected) box._paint(); });
    if (mark) eye.observe(mark, { attributes: true, attributeFilter: [key] });
  }
  box._hxg = 'on'; box._paint = paint;
  if (box._hxg === 'on') paint();
}

/** Reubica en cada equipo los botones de «a todos» y marca si hay que mostrar las herramientas. */
function roomTools(doc, nick) {
  const box = doc.querySelector('.room-view > .container');
  if (!box) return;
  roomStage(doc);
  if (nick) for (const r of box.querySelectorAll('.player-list-item')) { const n = r.querySelector('[data-hook="name"]'), me = !!n && n.textContent.trim() === nick; if (r.classList.contains('hxg-me') !== me) r.classList.toggle('hxg-me', me); }
  const tools = box.querySelector('.teams > .tools');
  const adm = !!(tools && tools.querySelector('.tvm-tools'));
  if (box.classList.contains('hxg-adm') !== adm) box.classList.toggle('hxg-adm', adm);
  /* Cada botón dice qué hace. Los del medio se reconocen por su lugar: HaxBall no siempre les pone el mismo nombre. */
  const name = (b, what, label, tip) => { if (!b) return; if (b.dataset.do !== what) b.dataset.do = what; if (b.dataset.hxg !== label) b.dataset.hxg = label; if (b.title !== tip) b.title = tip; };
  const four = tools ? [...tools.children].filter((x) => x.tagName === 'BUTTON') : [];
  const lock = four[2], on = !!lock && (!!lock.querySelector('.icon-lock') || /destrabar|unlock/i.test(lock.textContent));
  name(four[0], 'auto', 'Completar equipos', 'Pasa a los próximos dos que miran, uno a cada equipo');
  name(four[1], 'rand', 'Armar al azar', 'Pasa a dos que miran, elegidos al azar');
  name(lock, on ? 'lock' : 'unlock', on ? 'Equipos trabados' : 'Trabar equipos', on ? 'Nadie se puede cambiar de equipo. Tocá para destrabar' : 'Que nadie se pueda cambiar de equipo solo');
  if (lock && lock.classList.contains('hxg-on') !== on) lock.classList.toggle('hxg-on', on);
  name(four[3], 'reset', 'Todos a mirar', 'Saca a todos de los equipos');
  if (tools) { const all = tools.querySelectorAll('.tvm-tools__row[data-team="all"] .tvm-act'); name(all[0], 'kick', 'Echar a todos', 'Echar a todos: pueden volver a entrar'); name(all[1], 'ban', 'Banear a todos', 'Banear a todos: no pueden volver'); }
  const head = (k) => box.querySelector(`.header-btns [data-hook="${k}"]`), rec = head('rec-btn'), rolling = !!rec && rec.classList.contains('active');
  name(rec, 'rec', rolling ? 'Grabando' : 'Grabar', rolling ? 'Tocá para terminar y guardar la grabación' : 'Grabar el partido para verlo después');
  name(head('link-btn'), 'link', 'Copiar link', 'Copiar el link de la sala');
  name(head('leave-btn'), 'leave', 'Salir', 'Salir de la sala');
  for (const t of ['red', 'spec', 'blue']) {
    const v = box.querySelector(`.player-list-view.t-${t}`), bar = v && v.querySelector('.buttons'); if (!bar) continue;
    const n = String(v.querySelectorAll('.player-list-item').length); const jb = bar.querySelector('[data-hook="join-btn"]'); if (jb && jb.dataset.n !== n) jb.dataset.n = n;
    const out = [...bar.querySelectorAll('button')].find((b) => b.dataset.hook !== 'join-btn'); if (out && !out.title) out.title = 'Mandar a este equipo a mirar';
  }
}

module.exports = { shades, HEADS, GROUNDS, css, pingBox, tint, background, goal, goalReady, goalStop, decorate, roomTools, roomStage, reasonOf };
