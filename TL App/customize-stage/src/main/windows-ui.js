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

function css(p) {
  const own = p && p.label === 'Haxtral';
  const c = own ? S : { ink: p.bg, paper: p.text, panel: p.bg1, deep: p.bg, soft: p.panelTop, dim: p.dim, sub: p.dim, bad: S.bad, card: p.panel || p.bg1, inp: p.panelTop, inp2: p.accent2 || p.panelTop, on: p.accent, onx: p.bg, page: p.bg, glow: p.panelTop };
  const act = own ? '#7b3fe4' : p.accent;
  const glow = own ? '#9b5cff, #3a1885' : `${p.accent2 || p.accent}, ${p.panelTop}`;
  const back = own ? 'linear-gradient(155deg, #6b34db 0%, #3a1885 24%, #1a0b3d 52%, #0b0518 82%)' : p.bg;
  const T = '.room-view > .container > .teams', R = '.room-view > .container';
  const keys = `
@keyframes hxgOpen { from { opacity: 0; transform: translateY(22px) scale(.96); } }
@keyframes hxgDraw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes hxgLogoIn { from { opacity: 0; transform: translateY(60px) rotateY(-200deg) scale(.4); } }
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
@keyframes hxgWalk { 0%, 25% { transform: none; } 100% { transform: translateX(62px) rotate(200deg); } }
@keyframes hxgHit { 0%, 20% { transform: none; } 55% { transform: translateX(-14px); } 80% { transform: translateX(30px); } 100% { transform: none; } }
@keyframes hxgTie { 0%, 78% { transform: none; } 100% { transform: translateX(26px) rotate(50deg); } }
@keyframes hxgSpin { to { transform: rotate(360deg); } }
.hxg-art * { transform-box: view-box; }
.tvm-noanim .hxg-stage *, .tvm-noanim .player-list-view, .tvm-noanim .hxg-art *, .tvm-noanim .dialog, .tvm-noanim .room-view > .container { animation-duration: .001s !important; animation-delay: 0s !important; }
`;
  const small = `
@media (max-width: 1180px) { html:not(#_#_#_#_) .room-view > .container { grid-template-columns: minmax(0, 1fr) 270px minmax(0, 1fr) !important; gap: 12px !important; } html:not(#_#_#_#_) .hxg-logo { width: 230px !important; height: 230px !important; } html:not(#_#_#_#_) .room-view > .container > .settings > div { padding-left: 11px !important; } html:not(#_#_#_#_) .room-view > .container > .settings select { width: 46px !important; } }
@media (max-width: 860px) { html:not(#_#_#_#_) .room-view > .container { grid-template-columns: minmax(0, 1fr) 200px minmax(0, 1fr) !important; } html:not(#_#_#_#_) .room-view > .container > .settings { grid-template-columns: 1fr !important; } html:not(#_#_#_#_) .hxg-logo { width: 150px !important; height: 150px !important; } html:not(#_#_#_#_) .room-view > .container > h1 { font-size: 24px !important; padding-right: 150px !important; } html:not(#_#_#_#_) .room-view > .container > .header-btns [data-hxg]::after { display: none !important; } html:not(#_#_#_#_) .room-view > .container > .header-btns [data-hxg] { padding: 0 11px !important; } }
@media (max-height: 900px) { html:not(#_#_#_#_) .room-view > .container:not(.hxg-live) { height: min(calc(100% - 16px), 640px) !important; grid-template-rows: 50px minmax(150px, 1fr) auto auto !important; gap: 11px 16px !important; } html:not(#_#_#_#_) .hxg-logo { width: 220px !important; height: 220px !important; margin-top: 0 !important; } }
@media (max-height: 700px) { html:not(#_#_#_#_) .hxg-logo { width: 170px !important; height: 170px !important; } html:not(#_#_#_#_) .room-view > .container > .settings > div { height: 44px !important; } html:not(#_#_#_#_) .room-view > .container > .controls button { height: 46px !important; font-size: 17px !important; } html:not(#_#_#_#_) .room-view > .container.hxg-adm > .settings { margin-bottom: 56px !important; } }
@media (max-height: 650px) { html:not(#_#_#_#_) .hxg-logo { width: 96px !important; height: 96px !important; } }
html.tvm-over:not(#_#_#_#_), html.tvm-over:not(#_#_#_#_) body, html.tvm-over:not(#_#_#_#_) body > div, html.tvm-over:not(#_#_#_#_) :is(.roomlist-view, .connecting-view, .disconnected-view, .room-password-view, .choose-nickname-view, .simple-dialog-view, .create-room-view, .view-wrapper) { background: transparent !important; }
`;
  return keys + small + win(`
.roomlist-view, .connecting-view, .disconnected-view, .room-password-view, .choose-nickname-view, .simple-dialog-view, .create-room-view, .view-wrapper { background: ${back}; }

/* ── Todas las ventanas ── */
.dialog { box-sizing: border-box; padding: 18px 20px 20px; border: 0; border-radius: 16px; background: ${c.panel}; box-shadow: none; color: ${c.paper}; font-family: ${FONT}; overflow: hidden; animation: hxgOpen .28s cubic-bezier(.2, .9, .25, 1) both; }
.dialog.hxg { width: 380px; min-width: 0; max-width: calc(100vw - 24px); }
.dialog > h1 { margin: 0; padding: 0; border: 0; font: 800 21px/1.2 ${FONT}; letter-spacing: -.03em; color: ${c.paper}; text-transform: none; }
.dialog > h1::before, .dialog > h1::after { display: none; }
.dialog > p, .dialog p { margin: 6px 0 0; font: 500 15px/1.45 ${FONT}; color: ${c.sub}; }
.dialog button, .dialog .file-btn > label { min-height: 42px; padding: 0 16px; border: 0; border-radius: 10px; background: ${c.soft}; box-shadow: none; color: ${c.paper}; font: 700 15px/1.2 ${FONT}; letter-spacing: 0; text-transform: none; filter: none; transform: none; cursor: pointer; }
.dialog button:hover:not(:disabled), .dialog .file-btn > label:hover { filter: brightness(1.2); }
.dialog button:active:not(:disabled) { transform: scale(.97); }
.dialog button:disabled { opacity: .45; }
.dialog input:not([type="range"]):not([type="checkbox"]):not([type="file"]), .dialog select { box-sizing: border-box; height: 42px; padding: 0 13px; border: 0; border-radius: 10px; background: ${c.soft}; box-shadow: none; outline: 0; color: ${c.paper}; font: 500 15px ${FONT}; }
.dialog input:focus, .dialog select:focus { box-shadow: inset 0 0 0 2px #c9a8ff; }
.dialog .label-input { display: block; margin: 12px 0 0; padding: 0; border: 0; background: none; box-shadow: none; }
.dialog .label-input label { display: block; margin: 0 0 6px; padding: 0; font: 600 13px ${FONT}; color: ${c.sub}; }
.dialog .label-input input { width: 100%; }
.hxg-art { display: block; width: calc(100% + 40px); height: 106px; margin: -18px -20px 18px; background: linear-gradient(150deg, ${glow}); font-family: ${FONT}; }
.hxg-red > .hxg-art { background: linear-gradient(150deg, #f07a5e, #7a2352); }
.hxg-foot, .dialog.hxg .buttons, .dialog.hxg > .row { display: flex; gap: 8px; margin: 18px 0 0; padding: 0; }
.dialog.hxg button { margin: 0; }
.dialog.hxg .buttons > .hxg-foot { flex: 1; margin: 0; }
.hxg-foot button { white-space: nowrap; }
.hxg-foot.hxg-foot3 { flex-wrap: wrap; }
.hxg-foot.hxg-foot3 > button { flex: 1 1 40%; }
.hxg-foot.hxg-foot3 > .hxg-main { order: -1; flex-basis: 100%; }
.dialog button.hxg-main { flex: 1; background: ${c.paper}; color: ${c.ink}; font-weight: 800; }
.dialog button.hxg-main:hover:not(:disabled) { filter: brightness(.93); }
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
.dialog .hxg-chips button.is-on { background: ${c.paper}; color: ${c.ink}; }
.hxg-two { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 8px; margin: 16px 0 0; text-align: center; font: 500 13px ${FONT}; color: ${c.dim}; }
.dialog .hxg-two button { min-height: 46px; font-size: 16px; font-weight: 800; }
.dialog .hxg-two .hxg-ban { background: ${c.bad}; color: #ffffff; }
.dialog .hxg-x { position: absolute; right: 10px; top: 10px; width: 30px; min-height: 30px; height: 30px; padding: 0; border-radius: 8px; background: rgba(12, 5, 28, .5); font-size: 0; }
.dialog .hxg-x::before { content: ""; position: absolute; left: 8px; top: 8px; width: 14px; height: 14px; background: #ffffff; -webkit-mask: ${mask('M5 5l14 14M19 5 5 19', 3)} center / contain; }

/* ── Al tocar un jugador ── */
.game-view > [data-hook="popups"] { background: rgba(8, 3, 20, .55); }
.dialog.hxg-who { width: 232px; padding: 0 7px 7px; border-radius: 14px; }
.dialog.hxg-who > h1 { margin: 0 -7px 7px; padding: 14px 16px; background: linear-gradient(120deg, ${glow}); font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dialog.hxg-who > button { display: flex; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; min-height: 38px; margin: 1px 0 0; padding: 0 12px; border-radius: 9px; background: none; font-size: 14px; font-weight: 600; text-align: left; }
.dialog.hxg-who > button:hover:not(:disabled) { background: ${c.soft}; filter: none; }
.dialog.hxg-who > button[data-hook="kick"] { color: #ffa593; }
.dialog.hxg-who > button[data-hook="kick"]:hover { background: ${c.bad}; color: #ffffff; }
.dialog.hxg-who > button[data-hook="close"] { color: ${c.dim}; }
.dialog.hxg-who > .tvm-menu-sep { height: 1px; margin: 5px 10px; background: ${c.soft}; }
.dialog.hxg-who > .tvm-menu-note { margin: 0 0 5px; padding: 8px 12px; border: 0; border-radius: 9px; background: ${c.deep}; box-shadow: none; font-size: 13px; }

/* ── Elegir cancha: la lista de nombres ── */
.dialog.pick-stadium-view, .dialog.pick-stadium-view.hxg { width: 480px; min-width: 0; max-width: calc(100vw - 24px); }
.dialog.pick-stadium-view > .splitter { display: grid; grid-template-columns: minmax(0, 1fr) 132px; gap: 12px; margin: 14px 0 0; }
.dialog.pick-stadium-view > .splitter > .list { width: auto; height: 340px; max-height: 44vh; margin: 0; padding: 6px; border: 0; border-radius: 11px; background: ${c.deep}; box-shadow: none; overflow: hidden auto; }
.dialog.pick-stadium-view > .splitter > .list > * { margin: 0 0 1px; padding: 6px 12px; border-radius: 8px; background: none; box-shadow: none; font: 600 15px/1.3 ${FONT}; }
.dialog.pick-stadium-view > .splitter > .list > *:hover { background: ${c.soft}; }
.dialog.pick-stadium-view > .splitter > .list > .selected, .dialog.pick-stadium-view > .splitter > .list > .selected * { background: ${c.paper}; color: ${c.ink}; box-shadow: none; }
.dialog.pick-stadium-view > .splitter > .buttons { display: flex; flex-direction: column; gap: 8px; margin: 0; }
.dialog.pick-stadium-view > .splitter > .buttons > .spacer { flex: 1; }
.dialog.pick-stadium-view > .splitter > .buttons > * { margin: 0; width: 100%; }
.dialog.pick-stadium-view > .splitter > .buttons button, .dialog.pick-stadium-view > .splitter > .buttons .file-btn > label { display: grid; place-items: center; box-sizing: border-box; width: 100%; padding: 0 8px; border-radius: 10px; }
.dialog.pick-stadium-view button[data-hook="pick"] { background: ${c.paper}; color: ${c.ink}; font-weight: 800; }
.dialog.pick-stadium-view button[data-hook="delete"] { color: #ffa593; }
.dialog.pick-stadium-view > button { width: 100%; margin: 10px 0 0; }
.dialog.pick-stadium-view .tvm-maps input { height: 36px; border-radius: 9px; font-size: 14px; }
.dialog.pick-stadium-view .tvm-maps button { min-height: 34px; padding: 0 12px; font-size: 13px; border-radius: 8px; }

/* ── El menú de la sala: rojo contra azul, con el logo en el medio como la pelota del saque ── */
.room-view { box-sizing: border-box; display: flex; align-items: center; justify-content: center; background: none; }

/* El fondo mientras no hay partido: el césped de HaxBall en morado, tirando a cada equipo en su lado. */
.hxg-stage { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; z-index: 0; overflow: hidden; pointer-events: none; background: ${own ? 'radial-gradient(38vw 58vh at 50vw 38vh, rgba(116, 60, 226, .62), rgba(80, 38, 170, .22) 58%, transparent 100%), repeating-linear-gradient(135deg, rgba(255, 255, 255, .022) 0 70px, transparent 70px 140px), linear-gradient(96deg, #3a1330 0%, #1c0c30 30%, #140a2c 50%, #110d36 70%, #101f52 100%)' : `radial-gradient(38vw 58vh at 50vw 38vh, ${c.soft}, transparent 100%), repeating-linear-gradient(135deg, rgba(255, 255, 255, .02) 0 70px, transparent 70px 140px), ${c.deep}`}; }
.hxg-live .hxg-stage, .hxg-live .hxg-logo { display: none; }
.room-view.hxg-wait > * { visibility: hidden; animation: none; }
.hxg-lobby > .top-section { z-index: 0; }
.hxg-lobby > .bottom-section { z-index: 1; }
.hxg-lobby > [data-hook="popups"] { z-index: 5; }
.hxg-lobby .chatbox-view { opacity: 1; }
.hxg-lobby .chatbox-view-contents { background-color: rgba(12, 8, 24, .8); }
.hxg-lobby .chatbox-view-contents > .log .log-contents p { opacity: 1; }
.hxg-lobby .chatbox-view-contents > .log .log-contents p.notice { color: #cdbfe6; }

/* El logo, en el círculo del medio, con una pelota que le da la vuelta. */
.hxg-logo { position: relative; z-index: 0; grid-column: 2; grid-row: 2; align-self: start; justify-self: center; width: 300px; height: 300px; margin: 4px 0 0; perspective: 900px; pointer-events: none; }
.hxg-logo > b { position: absolute; left: 0; top: 0; box-sizing: border-box; width: 100%; height: 100%; border: 3px solid rgba(255, 255, 255, .2); border-radius: 50%; animation: hxgSpin 9s linear infinite; }
.hxg-logo > b::before { content: ""; position: absolute; left: 50%; top: -11px; box-sizing: border-box; width: 20px; height: 20px; margin-left: -10px; border: 3px solid #12091f; border-radius: 50%; background: #ffffff; }
.hxg-logo > i { position: absolute; left: 13%; top: 13%; width: 74%; height: 74%; transform-style: preserve-3d; animation: hxgLogoIn .9s cubic-bezier(.16, 1, .3, 1) both; }
.hxg-logo > i > i { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-style: preserve-3d; will-change: transform; animation: hxgSway 5.6s ease-in-out infinite alternate; }
.hxg-logo svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; }

${R} { position: relative; z-index: 1; box-sizing: border-box; width: min(1100px, calc(100% - 40px)); max-width: none; min-width: 0; height: auto; min-height: 0; max-height: calc(100% - 16px); margin: 0; padding: 0; overflow: visible; display: grid; grid-template-columns: minmax(0, 1fr) 340px minmax(0, 1fr); grid-template-rows: 56px minmax(150px, 500px) auto auto; gap: 14px 18px; flex: 0 1 auto; border: 0; border-radius: 0; background: none; box-shadow: none; animation: hxgOpen .26s cubic-bezier(.2, .9, .25, 1) both; font-family: ${FONT}; }
/* Con el partido en juego la cancha queda a la vista y el menú lleva su propia base. */
${R}.hxg-live { width: min(1120px, calc(100% - 32px)); padding: 8px 18px 18px; grid-template-columns: minmax(0, 1fr) 280px minmax(0, 1fr); grid-template-rows: 56px minmax(150px, 330px) auto auto; border-radius: 20px; background: linear-gradient(180deg, ${c.glow}, ${c.page} 210px); }
${R} > h1 { grid-column: 1 / -1; grid-row: 1; z-index: 1; align-self: center; margin: 0; padding: 0 430px 0 2px; border: 0; background: none; font: 800 32px/1.25 ${FONT}; letter-spacing: -.045em; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #ffffff; }
${R} > h1::before { display: none; }

/* Los botones: dibujo y nombre, del ancho de lo que dicen. */
${R} > .header-btns { position: static; grid-column: 1 / -1; grid-row: 1; justify-self: end; align-self: center; z-index: 2; display: flex; gap: 6px; margin: 0; }
${R} > .header-btns button, ${T} > .tools > button, ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act { position: static; box-sizing: border-box; flex: none; width: auto; min-width: 0; height: 40px; margin: 0; padding: 0 15px 0 12px; display: flex; align-items: center; justify-content: center; gap: 0; border: 0; border-radius: 11px; background: ${c.card}; box-shadow: none; color: ${c.paper}; font-size: 0; line-height: 0; transform: none; overflow: hidden; cursor: pointer; transition: background-color .14s, color .14s; }
${R} > .header-btns button:hover:not(:disabled), ${T} > .tools > button:hover:not(:disabled) { background: ${c.inp2}; transform: none; }
${R} > .header-btns button > *, ${T} > .tools > button > *, ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act > * { display: none; }
[data-hxg]::before { content: ""; position: static; flex: none; width: 19px; height: 19px; margin: 0 9px 0 0; background: currentColor; -webkit-mask: var(--ico) center / contain no-repeat; }
[data-hxg]::after { content: attr(data-hxg); font: 700 14px/1 ${FONT}; letter-spacing: 0; white-space: nowrap; }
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
${R} > .header-btns [data-hook="leave-btn"] { color: #ff9d8a; }
${R} > .header-btns [data-hook="leave-btn"]:hover:not(:disabled) { background: ${c.bad}; color: #ffffff; }

${T} { display: contents; }
${T} > .spacer { display: none; }
${T} > .tools { position: static; grid-column: 1 / -1; grid-row: 4; justify-self: center; align-self: center; z-index: 2; width: auto; max-width: 100%; min-width: 0; height: auto; display: none; flex-flow: row wrap; justify-content: center; gap: 6px; margin: 0; padding: 0; background: none; }
${R}.hxg-adm > .teams > .tools { display: flex; }
${T} > .tools > button.hxg-on { background: ${c.on}; color: ${c.onx}; }
.tvm-tools { position: static; display: contents; }
.tvm-tools__row { z-index: 3; display: flex; gap: 6px; min-height: 0; margin: 0; padding: 0; border-radius: 0; background: none; box-shadow: none; }
.tvm-tools__row[data-team="red"], .tvm-tools__row[data-team="blue"], .tvm-tools__row[data-team="spec"], .tvm-tools__head, .tvm-tools__row .tvm-tools__who { display: none; }
.tvm-tools__row[data-team="all"] { position: static; margin-left: 12px; }
${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act { color: #ff9d8a; }
${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act:hover:not(:disabled), ${T} > .tools .tvm-tools__row[data-team="all"] button.tvm-act.is-armed { background: ${c.bad}; color: #ffffff; }
${T} > .tools button:disabled { opacity: .4; cursor: default; }

/* Los equipos, uno a cada lado. */
${T} .player-list-view { box-sizing: border-box; min-width: 0; min-height: 0; width: auto; height: auto; margin: 0; padding: 0; display: flex; flex-direction: column; background: none; }
${T} .player-list-view.t-red, ${T} .player-list-view.t-blue { grid-row: 2; z-index: 1; border-radius: 18px; overflow: hidden; }
${T} .player-list-view.t-red { grid-column: 1; background: #2a1a26; animation: hxgL .42s .05s cubic-bezier(.16, 1, .3, 1) backwards; }
${T} .player-list-view.t-blue { grid-column: 3; background: #1a2038; animation: hxgR .42s .05s cubic-bezier(.16, 1, .3, 1) backwards; }
${T} .player-list-view .buttons { position: relative; flex: none; display: flex; flex-direction: row; align-items: center; gap: 6px; height: 62px; margin: 0; padding: 0 13px 0 17px; border: 0; background: none; }
${T} .player-list-view.t-red .buttons::before, ${T} .player-list-view.t-blue .buttons::before { content: attr(data-n); order: -1; flex: none; box-sizing: border-box; width: 38px; height: 38px; margin: 0 7px 0 0; border: 4px solid #12091f; border-radius: 50%; background: #e56e56; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .16); color: #12091f; font: 800 16px/30px ${FONT}; text-align: center; }
${T} .player-list-view.t-blue .buttons::before { background: #5689e5; }
${T} .player-list-view .buttons button[data-hook="join-btn"] { flex: 1; order: 0; display: flex; flex-direction: row; align-items: center; justify-content: space-between; height: 62px; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: #ffffff; font: 800 25px/1 ${FONT}; letter-spacing: -.04em; text-transform: none; text-shadow: none; cursor: pointer; }
${T} .player-list-view .buttons button[data-hook="join-btn"]::after { content: "Unirme"; flex: none; height: 38px; padding: 0 18px; display: grid; place-items: center; border-radius: 10px; background: #e56e56; color: #12091f; font: 800 15px/38px ${FONT}; letter-spacing: 0; transition: background-color .14s; }
${T} .player-list-view.t-blue .buttons button[data-hook="join-btn"]::after { background: #5689e5; }
${T} .player-list-view .buttons button[data-hook="join-btn"]:hover:not(:disabled)::after { background: #ffffff; }
${T} .player-list-view .buttons button[data-hook="join-btn"]:disabled::after { opacity: .4; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"]) { flex: none; order: 1; width: 38px; min-width: 0; height: 38px; margin: 0; padding: 0; display: flex; align-items: center; justify-content: center; gap: 0; line-height: 0; border: 0; border-radius: 10px; background: rgba(255, 255, 255, .09); box-shadow: none; color: ${c.paper}; font-size: 0; --ico: ${mask(I.eye)}; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"])::before { content: ""; width: 19px; height: 19px; background: currentColor; -webkit-mask: var(--ico) center / contain no-repeat; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"]):hover:not(:disabled) { background: rgba(255, 255, 255, .2); }
${T} .player-list-view .list { flex: 1; box-sizing: border-box; width: auto; height: auto; min-height: 0; margin: 0; padding: 0 10px 10px; border: 0; border-radius: 0; background: none; box-shadow: none; overflow: hidden auto; }
${T} .player-list-view.t-red .list:empty::before, ${T} .player-list-view.t-blue .list:empty::before { content: "Todavía no hay nadie"; display: grid; height: 100%; place-items: center; font: 500 15px ${FONT}; color: ${c.sub}; }
.room-view .player-list-item { box-sizing: border-box; width: fit-content; max-width: 100%; min-height: 40px; margin: 0 0 5px; padding: 0 13px; display: flex; align-items: center; border: 0; border-radius: 11px; font: 600 16px/1.2 ${FONT}; color: ${c.paper}; }
.room-view .player-list-item:not(.tvm-peer-row) { background: rgba(255, 255, 255, .055); box-shadow: none; }
.room-view .player-list-item:not(.tvm-peer-row):hover { background: rgba(255, 255, 255, .12); }
.room-view .player-list-item [data-hook="ping"] { color: ${c.sub}; font: 600 13px ${FONT}; }
/* En las tarjetas con diseño propio el dorado de admin no se leía: el nombre va con los colores de la tarjeta y la corona dice que es admin. */
.room-view .player-list-item.tvm-peer-row.admin [data-hook="name"] { background-image: var(--tvm-vip-name); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; text-shadow: none; }
.room-view .player-list-item.tvm-peer-row [data-hook="ping"] { background: rgba(12, 8, 24, .72); color: #ffffff; padding: 3px 7px; border-radius: 7px; }
.room-view .player-list-item [data-hook="name"] { flex: 0 1 auto; }
.room-view .player-list-item [data-hook="ping"] { flex: none; width: auto; margin-left: 10px; }
.room-view .t-red .player-list-item { animation: hxgL .3s cubic-bezier(.2, .9, .25, 1) backwards; }
.room-view .t-blue .player-list-item { animation: hxgR .3s cubic-bezier(.2, .9, .25, 1) backwards; }
.tvm-pa { background: ${c.card}; border-radius: 8px; box-shadow: none; }
.room-view .tvm-pa button.tvm-act { width: 28px; min-width: 28px; height: 26px; border-radius: 7px; background: ${c.inp2}; color: #ffffff; }
.room-view .tvm-pa button.tvm-act--danger:hover:not(:disabled), .room-view .tvm-pa button.tvm-act.is-armed { background: ${c.bad}; color: #ffffff; }

/* El medio: tiempo, goles, cancha y Empezar, abajo del logo. */
${R} > .settings { grid-column: 2; grid-row: 2; z-index: 1; align-self: end; box-sizing: border-box; min-width: 0; width: auto; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; border: 0; border-radius: 0; background: none; box-shadow: none; }
${R}.hxg-adm > .settings { margin-bottom: 68px; }
${R} > .settings > div { position: relative; box-sizing: border-box; min-width: 0; height: 50px; margin: 0; padding: 0 7px 0 15px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border-radius: 13px; background: ${c.card}; text-align: left; }
${R} > .settings > div:nth-child(3) { grid-column: 1 / -1; padding: 0 7px 0 15px; }
${R} > .settings > div:nth-child(n + 4) { display: none; }
${R} > .settings > div > .lbl { flex: none; width: auto; margin: 0; padding: 0; font: 600 14px ${FONT}; color: ${c.sub}; }
${R} > .settings > div > .val { flex: 1; min-width: 0; width: auto; margin: 0; padding: 0; display: block; font: 700 16px/1.3 ${FONT}; color: #ffffff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${R} > .settings select, ${R} > .settings button { box-sizing: border-box; }
${R} > .settings select { flex: none; min-width: 0; width: 58px; height: 36px; margin: 0; padding: 0 8px; border: 0; border-radius: 9px; background: ${c.inp}; box-shadow: none; color: #ffffff; font: 800 18px ${FONT}; -webkit-appearance: none; appearance: none; text-align: center; text-align-last: center; cursor: pointer; }
${R} > .settings select:hover:not(:disabled) { background: ${c.inp2}; }
${R} > .settings select:disabled { background: none; cursor: default; opacity: 1; }
${R} > .settings button { flex: none; width: auto; height: 36px; margin: 0; padding: 0 14px; border: 0; border-radius: 9px; background: ${c.inp}; box-shadow: none; color: ${c.paper}; font: 700 14px ${FONT}; }
${R} > .settings button:hover:not(:disabled) { background: ${c.inp2}; }
${R} > .controls { grid-column: 2; grid-row: 2; align-self: end; justify-self: center; z-index: 1; box-sizing: border-box; display: flex; gap: 8px; width: auto; margin: 0; padding: 0; }
${R}:not(.hxg-adm) > .controls { display: none; }
${R} > .controls button { flex: none; width: auto; height: 54px; margin: 0; padding: 0 34px; display: flex; align-items: center; justify-content: center; gap: 10px; border: 0; border-radius: 14px; background: ${c.card}; box-shadow: none; color: ${c.paper}; font: 800 19px ${FONT}; letter-spacing: -.02em; transform: none; filter: none; transition: transform .14s; }
${R} > .controls button[hidden] { display: none; }
${R} > .controls button[data-hook="start-btn"] { padding: 0 34px; background: ${c.paper}; color: ${c.ink}; }
${R} > .controls button[data-hook="stop-btn"] { background: ${c.bad}; color: #ffffff; }
${R} > .controls button[data-hook="pause-btn"] { padding: 0 18px; font-size: 15px; }
${R} > .controls button:hover:not(:disabled) { filter: brightness(.92); transform: scale(1.03); }
${R} > .controls button:active:not(:disabled) { transform: scale(.97); }

/* Los que miran, en fila. */
${T} .player-list-view.t-spec { grid-column: 1 / -1; grid-row: 3; z-index: 1; justify-self: center; max-width: 100%; flex-direction: row; align-items: flex-start; gap: 14px; padding: 9px 9px 9px 20px; border-radius: 16px; background: ${c.card}; }
${T} .player-list-view.t-spec .buttons { order: 2; height: 38px; margin: 0; padding: 0; background: none; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"] { flex: none; height: 38px; font-size: 0; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"]::after { content: "Ir a mirar"; background: ${c.inp}; color: ${c.paper}; font-weight: 700; font-size: 14px; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"]:hover:not(:disabled)::after { background: ${c.inp2}; }
${T} .player-list-view.t-spec .buttons button:not([data-hook="join-btn"]) { display: none; }
${T} .player-list-view.t-spec::before { content: "Mirando"; flex: none; font: 800 17px/38px ${FONT}; letter-spacing: -.02em; color: #ffffff; }
${T} .player-list-view.t-spec .list { flex: 0 1 auto; display: flex; flex-flow: row wrap; gap: 6px; max-height: 82px; min-height: 38px; padding: 0; align-content: flex-start; }
.room-view .t-spec .player-list-item { flex: 0 1 auto; width: auto; max-width: 260px; min-height: 38px; margin: 0; padding: 0 12px; font-size: 15px; animation: none; }
.room-view .t-spec .player-list-item:not(.tvm-peer-row) { background: ${c.inp}; }
.room-view .t-spec .player-list-item [data-hook="name"] { flex: 0 1 auto; }
.room-view .t-spec .player-list-item [data-hook="ping"] { width: auto; margin-left: 9px; }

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

/* El logo en volumen: la misma figura repetida hacia atrás, cada copia un poco más oscura. */
const LOGO = {
  body: '<path d="M65 32.500A76 76 0 0 0 65 167.500Z"/><path d="M135 32.500A76 76 0 0 1 135 167.500Z"/><path d="M65 80 100 107 135 80V122L100 149 65 122Z"/>',
  front: '<path fill="#f8f5ff" d="M65 32.500A76 76 0 0 0 65 167.500Z"/><path fill="#f8f5ff" d="M135 32.500A76 76 0 0 1 135 167.500Z"/><path fill="#cdb0ff" d="M65 80 100 107V149L65 122Z"/><path fill="#9b5cff" d="M135 80 100 107V149L135 122Z"/>',
  ball: '<circle cx="100" cy="56" r="22"/>'
};
const LAYERS = (() => {
  const svg = (z, inner, fill) => `<svg viewBox="0 0 200 200" style="transform:translateZ(${z}px)"${fill ? ` fill="${fill}"` : ''}>${inner}</svg>`;
  const deep = ['#1d0c4a', '#28135f', '#341977', '#422191', '#5029a8'];
  return deep.map((c, i) => svg(-16 + i * 7.5, LOGO.body + (i > 0 ? LOGO.ball : ''), c)).join('') + svg(21, LOGO.front) + svg(27, LOGO.ball, '#5b30ba') + svg(33, LOGO.ball, '#f8f5ff');
})();

/** El fondo del menú de la sala. Con el partido en juego el logo queda quieto: ahí manda la cancha. */
function roomStage(doc) {
  const box = doc.querySelector('.room-view > .container');
  const game = doc.querySelector('.game-view');
  if (!box) { if (game && game.classList.contains('hxg-lobby')) game.classList.remove('hxg-lobby'); return; }
  const view = box.parentElement;
  if (!view.querySelector(':scope > .hxg-stage')) {
    const s = doc.createElement('div');
    s.className = 'hxg-stage'; s.setAttribute('aria-hidden', 'true');
    view.prepend(s);
    const g = doc.createElement('div');
    g.className = 'hxg-logo'; g.setAttribute('aria-hidden', 'true');
    g.innerHTML = `<b></b><i><i>${LAYERS}</i></i>`;
    box.append(g);
  }
  const paint = () => {
    const stop = box.querySelector('[data-hook="stop-btn"]'), live = !!stop && !stop.hidden;
    for (const n of [box, view]) if (n.classList.contains('hxg-live') !== live) n.classList.toggle('hxg-live', live);
    if (game && game.classList.contains('hxg-lobby') !== !live) game.classList.toggle('hxg-lobby', !live);
  };
  /*
   * HaxBall avisa que hay partido mostrando «Parar», y eso es un atributo: nadie lo miraba y el
   * logo quedaba hasta la próxima vuelta (un segundo). Ahora se mira ese botón y el cambio entra
   * antes de que se dibuje. Al abrirse el menú, HaxBall lo completa recién en su cuadro siguiente:
   * hasta entonces no se muestra, para no pintar el fondo de «sin partido» en medio de uno.
   */
  if (!box._hxg) {
    const win = doc.defaultView;
    box._hxg = 'wait';
    view.classList.add('hxg-wait');
    const eye = new win.MutationObserver(() => { if (box._hxg === 'on') paint(); });
    eye.observe(box, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
    const ready = () => { if (box._hxg === 'on') return; box._hxg = 'on'; paint(); view.classList.remove('hxg-wait'); };
    win.requestAnimationFrame(() => win.requestAnimationFrame(ready));
    win.setTimeout(ready, 80);
    return;
  }
  if (box._hxg === 'on') paint();
}

/** Reubica en cada equipo los botones de «a todos» y marca si hay que mostrar las herramientas. */
function roomTools(doc) {
  const box = doc.querySelector('.room-view > .container');
  if (!box) return;
  roomStage(doc);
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
  for (const t of ['red', 'blue']) {
    const v = box.querySelector(`.player-list-view.t-${t}`), bar = v && v.querySelector('.buttons'); if (!bar) continue;
    const n = String(v.querySelectorAll('.player-list-item').length); if (bar.dataset.n !== n) bar.dataset.n = n;
    const out = [...bar.querySelectorAll('button')].find((b) => b.dataset.hook !== 'join-btn'); if (out && !out.title) out.title = 'Mandar a este equipo a mirar';
  }
}

module.exports = { css, decorate, roomTools, roomStage, reasonOf };
