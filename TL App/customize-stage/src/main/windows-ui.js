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
  ink: '#1a0b3d', paper: '#faf7ff', panel: '#170b31', deep: '#0f0722', soft: '#2c1a57', dim: '#b8a9d6', sub: '#d3c7ea', bad: '#e5533c'
};
const FONT = '"DM Sans", "Segoe UI", "Segoe UI Emoji", system-ui, sans-serif';
const mask = (d, w = 2.1) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='${w}' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;
const I = {
  auto: 'M4 8h11l-3-3M20 16H9l3 3', rand: 'M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 4.500 20.500 7 18 9.500M18 14.500 20.500 17 18 19.500', lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6Z', open: 'M7 11V8a5 5 0 0 1 9.700-1.700M6 11h12v9H6Z',
  reset: 'M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5', rec: 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9Z', link: 'M10 14a4 4 0 0 0 5.500 0l3-3a4 4 0 0 0-5.500-5.500L12 6.500M14 10a4 4 0 0 0-5.500 0l-3 3a4 4 0 0 0 5.500 5.500L12 17.500',
  leave: 'M14 5H6v14h8M11 12h9M16.500 8.500 20 12l-3.500 3.500', back: 'M5 12h14M11 6l-6 6 6 6'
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
  const c = own ? S : { ink: p.bg, paper: p.text, panel: p.bg1, deep: p.bg, soft: p.panelTop, dim: p.dim, sub: p.dim, bad: S.bad };
  const act = own ? '#7b3fe4' : p.accent;
  const glow = own ? '#9b5cff, #3a1885' : `${p.accent2 || p.accent}, ${p.panelTop}`;
  const back = own ? 'linear-gradient(155deg, #6b34db 0%, #3a1885 24%, #1a0b3d 52%, #0b0518 82%)' : p.bg;
  const T = '.room-view > .container > .teams', R = '.room-view > .container';
  const keys = `
@keyframes hxgOpen { from { opacity: 0; transform: translateY(22px) scale(.96); } }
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
.tvm-noanim .hxg-art *, .tvm-noanim .dialog, .tvm-noanim .room-view > .container { animation-duration: .001s !important; animation-delay: 0s !important; }
`;
  return keys + win(`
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
.dialog.pick-stadium-view { width: 480px; min-width: 0; max-width: calc(100vw - 24px); }
.dialog.pick-stadium-view > .splitter { display: grid; grid-template-columns: minmax(0, 1fr) 132px; gap: 12px; margin: 14px 0 0; }
.dialog.pick-stadium-view > .splitter > .list { width: auto; height: 380px; max-height: 60vh; margin: 0; padding: 6px; border: 0; border-radius: 11px; background: ${c.deep}; box-shadow: none; overflow: hidden auto; }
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

/* ── El menú de la sala: los equipos cara a cara ── */
.room-view { display: flex; align-items: center; justify-content: center; background: rgba(8, 3, 20, .4); }
${R} { position: relative; box-sizing: border-box; width: min(860px, calc(100% - 20px)); max-width: none; min-width: 0; height: auto; min-height: 0; max-height: calc(100% - 20px); margin: auto; padding: 0; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr) 158px minmax(0, 1fr); grid-template-rows: 54px minmax(228px, 1fr) auto auto; flex: 0 1 auto; border: 0; border-radius: 16px; background: ${c.panel}; box-shadow: none; animation: hxgOpen .26s cubic-bezier(.2, .9, .25, 1) both; font-family: ${FONT}; }
${R} > h1 { grid-column: 1 / -1; grid-row: 1; align-self: center; margin: 0; padding: 0 150px 0 20px; border: 0; background: none; font: 800 19px/1.2 ${FONT}; letter-spacing: -.03em; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: ${c.paper}; }
${R}.hxg-adm > h1 { padding-right: 400px; }
${R} > h1::before { display: none; }
${R} > .header-btns { position: absolute; right: 12px; top: 11px; display: flex; gap: 5px; margin: 0; }
${R} > .header-btns button, ${T} > .tools > button { position: relative; box-sizing: border-box; width: 32px; min-width: 0; height: 32px; margin: 0; padding: 0; border: 0; border-radius: 9px; background: ${c.soft}; box-shadow: none; color: ${c.paper}; font-size: 0; line-height: 0; transform: none; overflow: hidden; cursor: pointer; transition: background-color .12s; }
${T} > .tools > button { background: ${c.deep}; }
${R} > .header-btns button:hover:not(:disabled), ${T} > .tools > button:hover:not(:disabled) { background: ${act}; transform: none; }
${R} > .header-btns button > *, ${T} > .tools > button > * { display: none; }
${R} > .header-btns button::before, ${T} > .tools > button::before { content: ""; position: absolute; left: 8px; top: 8px; width: 16px; height: 16px; background: currentColor; -webkit-mask-position: center; -webkit-mask-size: contain; -webkit-mask-repeat: no-repeat; }
${R} > .header-btns [data-hook="rec-btn"]::before { -webkit-mask-image: ${mask(I.rec, 2.4)}; }
${R} > .header-btns [data-hook="rec-btn"].active { background: ${c.bad}; color: #ffffff; }
${R} > .header-btns [data-hook="link-btn"]::before { -webkit-mask-image: ${mask(I.link)}; }
${R} > .header-btns [data-hook="leave-btn"] { background: ${c.paper}; color: #b03a2a; }
${R} > .header-btns [data-hook="leave-btn"]::before { -webkit-mask-image: ${mask(I.leave)}; }
${R} > .header-btns [data-hook="leave-btn"]:hover:not(:disabled) { background: ${c.bad}; color: #ffffff; }
${T} { display: contents; }
${T} > .spacer { display: none; }
${T} > .tools { position: static; grid-column: 1 / -1; grid-row: 1; justify-self: end; align-self: center; z-index: 2; width: auto; min-width: 0; height: 32px; display: flex; flex-direction: row; gap: 5px; margin: 0 142px 0 0; padding: 0; background: none; }
${T} > .tools [data-hook="auto-btn"]::before { -webkit-mask-image: ${mask(I.auto)}; }
${T} > .tools [data-hook="rand-btn"]::before { -webkit-mask-image: ${mask(I.rand)}; }
${T} > .tools [data-hook="lock-btn"]::before { -webkit-mask-image: ${mask(I.open)}; }
${T} > .tools [data-hook="lock-btn"].hxg-on { background: ${act}; }
${T} > .tools [data-hook="lock-btn"].hxg-on::before { -webkit-mask-image: ${mask(I.lock)}; }
${T} > .tools [data-hook="reset-btn"]::before { -webkit-mask-image: ${mask(I.reset)}; }
/* Kickear / banear a un grupo entero: al lado de cada «Unirme». */
.tvm-tools { position: static; display: contents; }
.tvm-tools__row { position: absolute; z-index: 3; top: 67px; display: flex; gap: 4px; min-height: 0; margin: 0; padding: 0; background: none; box-shadow: none; }
.tvm-tools__row[data-team="red"] { left: 84px; }
.tvm-tools__row[data-team="blue"] { right: 84px; }
.tvm-tools__row[data-team="spec"] { display: none; }
.tvm-tools__row[data-team="all"] { position: static; margin-left: 5px; padding-left: 10px; align-items: center; border-left: 1px solid rgba(255, 255, 255, .22); border-radius: 0; }
.tvm-tools__head, .tvm-tools__row .tvm-tools__who { display: none; }
.room-view > .container > .teams > .tools .tvm-tools__row button.tvm-act { position: static; width: 28px; min-width: 28px; height: 28px; border-radius: 8px; background: rgba(12, 5, 28, .38); color: #ffffff; }
.room-view > .container > .teams > .tools .tvm-tools__row button.tvm-act:hover:not(:disabled) { background: ${c.bad}; }
.room-view > .container > .teams > .tools .tvm-tools__row button.tvm-act.is-armed { background: ${c.bad}; box-shadow: 0 0 0 2px #ffffff; }
${T} .player-list-view { box-sizing: border-box; min-width: 0; min-height: 0; width: auto; height: auto; margin: 0; padding: 12px 10px 10px; display: flex; flex-direction: column; background: none; }
${T} .player-list-view.t-red { grid-column: 1; grid-row: 2; background: linear-gradient(90deg, #c2543f, #6e2b33); }
${T} .player-list-view.t-blue { grid-column: 3; grid-row: 2; background: linear-gradient(270deg, #4472cc, #263b7e); }
${T} .player-list-view .buttons { position: relative; flex: none; display: flex; align-items: center; gap: 4px; height: 30px; margin: 0 0 8px; padding: 0 0 0 10px; border: 0; background: none; }
${T} .player-list-view.t-blue .buttons { flex-direction: row-reverse; padding: 0 10px 0 0; }
${T} .player-list-view .buttons button[data-hook="join-btn"] { flex: 1; display: flex; align-items: center; justify-content: space-between; height: 30px; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: #ffffff; font: 800 22px/1 ${FONT}; letter-spacing: -.04em; text-transform: none; text-shadow: none; cursor: pointer; }
${T} .player-list-view.t-blue .buttons button[data-hook="join-btn"] { flex-direction: row-reverse; }
${T} .player-list-view .buttons button[data-hook="join-btn"]::after { content: "Unirme"; flex: none; height: 28px; padding: 0 12px; display: grid; place-items: center; border-radius: 8px; background: rgba(12, 5, 28, .38); font: 700 13px/28px ${FONT}; letter-spacing: 0; }
${T} .player-list-view .buttons button[data-hook="join-btn"]:hover:not(:disabled)::after { background: rgba(12, 5, 28, .75); }
${T} .player-list-view .buttons button[data-hook="join-btn"]:disabled::after { opacity: .5; }
${T} .player-list-view .buttons button:not([data-hook="join-btn"]) { flex: none; width: 28px; min-width: 0; height: 28px; margin: 0; padding: 0; display: grid; place-items: center; border-radius: 8px; background: rgba(12, 5, 28, .38); color: #ffffff; font-size: 13px; }
${T} .player-list-view .list { flex: 1; box-sizing: border-box; width: auto; height: auto; min-height: 0; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; overflow: hidden auto; }
.room-view .player-list-item { box-sizing: border-box; min-height: 36px; margin: 0 0 2px; padding: 0 12px; display: flex; align-items: center; border: 0; border-radius: 9px; font: 700 15px/1.2 ${FONT}; color: #ffffff; }
.room-view .player-list-item:not(.tvm-peer-row) { background: none; box-shadow: none; }
.room-view .player-list-item:not(.tvm-peer-row):hover { background: rgba(255, 255, 255, .13); }
.room-view .player-list-item [data-hook="ping"] { color: rgba(255, 255, 255, .8); font: 600 13px ${FONT}; }
.room-view .t-red .player-list-item { animation: hxgL .3s cubic-bezier(.2, .9, .25, 1) backwards; }
.room-view .t-blue .player-list-item { animation: hxgR .3s cubic-bezier(.2, .9, .25, 1) backwards; }
.tvm-pa { background: ${c.panel}; border-radius: 8px; box-shadow: none; }
.room-view .tvm-pa button.tvm-act { width: 26px; min-width: 26px; height: 24px; border-radius: 7px; background: ${c.soft}; color: #ffffff; }
.room-view .tvm-pa button.tvm-act--danger:hover:not(:disabled), .room-view .tvm-pa button.tvm-act.is-armed { background: ${c.bad}; color: #ffffff; }

/* Los que miran, en fila. */
${T} .player-list-view.t-spec { grid-column: 1 / -1; grid-row: 3; flex-direction: row; align-items: flex-start; gap: 12px; padding: 12px 16px 0; background: ${c.panel}; }
${T} .player-list-view.t-spec .buttons { order: 2; height: 34px; margin: 0; padding: 0; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"] { flex: none; height: 34px; font-size: 0; }
${T} .player-list-view.t-spec .buttons button[data-hook="join-btn"]::after { content: "Ir a mirar"; height: 34px; padding: 0 13px; background: ${c.soft}; font: 700 14px/34px ${FONT}; }
${T} .player-list-view.t-spec::before { content: "Mirando"; flex: none; font: 700 14px/34px ${FONT}; color: ${c.dim}; }
${T} .player-list-view.t-spec .list { display: flex; flex-flow: row wrap; gap: 6px; max-height: 114px; min-height: 34px; align-content: flex-start; }
.room-view .t-spec .player-list-item { flex: 0 1 auto; width: auto; max-width: 220px; min-height: 34px; margin: 0; padding: 0 11px; font-size: 14px; animation: none; }
.room-view .t-spec .player-list-item:not(.tvm-peer-row) { background: ${c.soft}; }
.room-view .t-spec .player-list-item [data-hook="name"] { flex: 0 1 auto; }
.room-view .t-spec .player-list-item [data-hook="ping"] { width: auto; margin-left: 8px; color: ${c.dim}; }

/* El medio: tiempo, goles y estadio. */
${R} > .settings { grid-column: 2; grid-row: 2; box-sizing: border-box; min-width: 0; width: auto; margin: 0; padding: 12px; display: flex; flex-direction: column; justify-content: space-evenly; gap: 10px; border: 0; border-radius: 0; background: ${c.deep}; box-shadow: none; }
${R} > .settings > div { display: grid; justify-items: center; gap: 5px; margin: 0; padding: 0; text-align: center; }
${R} > .settings > div > .lbl { width: auto; margin: 0; padding: 0; font: 600 13px ${FONT}; color: ${c.dim}; }
${R} > .settings > div > .val { width: 100%; margin: 0; padding: 0; font: 800 15px/1.25 ${FONT}; color: ${c.paper}; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
${R} > .settings select, ${R} > .settings button { box-sizing: border-box; }
${R} > .settings select { width: 100%; height: 34px; margin: 0; padding: 0 10px; border: 0; border-radius: 9px; background-color: ${c.soft}; box-shadow: none; color: ${c.paper}; font: 700 15px ${FONT}; text-align: center; text-align-last: center; }
${R} > .settings select:disabled { -webkit-appearance: none; appearance: none; background: none; opacity: 1; font-size: 19px; font-weight: 800; height: 26px; }
${R} > .settings button { width: 100%; height: 32px; margin: 0; padding: 0 10px; border: 0; border-radius: 9px; background: ${c.soft}; box-shadow: none; color: ${c.paper}; font: 700 14px ${FONT}; }
${R} > .settings button:hover:not(:disabled) { background: ${act}; }

${R} > .controls { grid-column: 1 / -1; grid-row: 4; box-sizing: border-box; display: flex; gap: 8px; width: auto; margin: 0; padding: 14px 16px 16px; }
${R} > .controls button { flex: 1; height: 46px; margin: 0; padding: 0 16px; display: flex; align-items: center; justify-content: center; gap: 9px; border: 0; border-radius: 10px; background: ${c.soft}; box-shadow: none; color: ${c.paper}; font: 800 16px ${FONT}; transform: none; filter: none; }
${R} > .controls button[hidden] { display: none; }
${R} > .controls button[data-hook="start-btn"] { padding: 0 16px; background: ${c.paper}; color: ${c.ink}; }
${R} > .controls button[data-hook="stop-btn"] { flex: 1; background: ${c.bad}; color: #ffffff; }
${R} > .controls button:hover:not(:disabled) { filter: brightness(1.12); transform: none; }
${R} > .controls button[data-hook="start-btn"]:hover:not(:disabled) { filter: brightness(.93); }

/* Pantallas chicas: todo un poco más apretado, sin cortar nada. */
.hxg-tight ${R} { grid-template-rows: 48px minmax(150px, 1fr) auto auto; }
`);
}

/* ── Los dibujos ───────────────────────────────────────────────────────── */
const disc = (x, y, r, col, tx, st = '') => `<g transform="translate(${x} ${y})"><g style="${st}"><circle r="${r}" fill="${col}" stroke="#1a0b3d" stroke-width="${(r * 0.13).toFixed(1)}"/><text y="${(r * 0.36).toFixed(1)}" text-anchor="middle" font-weight="800" font-size="${Math.round(r)}" fill="#fff">${tx}</text></g></g>`;
const E = 'cubic-bezier(.2,.9,.25,1)';
const lockArt = (arc, body, key) => `<g transform="translate(200 56)"><g style="${body};transform-origin:0 34px"><path d="M-15-6V-18A15 15 0 0 1 15-18V-6" fill="none" stroke="#faf7ff" stroke-width="8" style="${arc};transform-origin:15px -6px"/><rect x="-27" y="-8" width="54" height="42" rx="10" fill="#faf7ff"/><circle cy="10" r="6" fill="#6b34db"/><path d="M0 12V22" stroke="#6b34db" stroke-width="5" stroke-linecap="round"/></g></g><g style="${key};transform-origin:129px 66px"><g transform="translate(118 66)" fill="none" stroke="#f2c14e" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><circle cx="-20" r="15"/><path d="M-5 0H42M28 0V11M39 0V13"/></g></g>`;
const ART = {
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
    } else if (h && /humanos|humans/i.test(h.textContent)) {
      d.dataset.hxg = '1'; d.classList.add('hxg-captcha');
      art(doc, d, 'captcha'); h.textContent = s.captcha;
    } else if (q('link') && q('copy')) {
      d.dataset.hxg = '1'; art(doc, d, 'link'); const cp = q('copy'); cp.classList.add('hxg-main');
    }
  }
}

/** Reubica en cada equipo los botones de «a todos» y marca si hay que mostrar las herramientas. */
function roomTools(doc) {
  const box = doc.querySelector('.room-view > .container');
  if (!box) return;
  const tools = box.querySelector('.teams > .tools');
  const adm = !!(tools && tools.querySelector('.tvm-tools'));
  if (box.classList.contains('hxg-adm') !== adm) box.classList.toggle('hxg-adm', adm);
  const lock = tools && tools.querySelector('[data-hook="lock-btn"]');
  if (lock) { const on = !!lock.querySelector('.icon-lock') || /destrabar|unlock/i.test(lock.textContent); if (lock.classList.contains('hxg-on') !== on) lock.classList.toggle('hxg-on', on); }
  const T = { 'auto-btn': 'Completar equipos', 'rand-btn': 'Al azar', 'lock-btn': 'Trabar equipos', 'reset-btn': 'Todos a mirar' };
  if (tools) for (const k in T) { const b = tools.querySelector(`:scope > [data-hook="${k}"]`); if (b && b.title !== T[k]) b.title = T[k]; }
  const H = { 'rec-btn': 'Grabar', 'link-btn': 'Copiar link', 'leave-btn': 'Salir de la sala' };
  for (const k in H) { const b = box.querySelector(`.header-btns [data-hook="${k}"]`); if (b && b.title !== H[k]) b.title = H[k]; }
}

module.exports = { css, decorate, roomTools, reasonOf };
