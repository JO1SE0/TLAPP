'use strict';

/*
 * Qué se ve atrás en cada pantalla, qué efecto lleva cada título y de qué color es todo.
 * El dibujo lo hace main/aura.js; acá sólo se decide. Se entera de los cambios mirando los
 * atributos de <html> (pantalla, tema, sala), así que nadie tiene que avisarle.
 */
(() => {
  const root = document.documentElement, A = window.HXAura, D = root.dataset;
  const $ = (q) => document.querySelector(q);
  const say = (es, e) => (typeof isEn === 'function' && isEn() ? e : es);
  /* pantalla: fondo, desde dónde salen las ondas, cuánta luz y si lleva estrellas */
  const SCENE = {
    perfil: ['horizonte', 0, 1, 1], start: ['telas', 0, 1, 1], play: ['cortinas', 0, 1, 1], musica: ['ondas', [.17, .42], .82, 0], aspecto: ['ondas', [.9, .12], .82, 0],
    ajustes: ['ondas', [.62, 1.25], .82, 0], rendimiento: ['ondas', [.62, 1.25], .82, 0], cuenta: ['ondas', [.62, 1.25], .82, 0],
    hostear: ['gotas', 0, .95, 0], replays: ['horizonte', 0, .9, 1], informes: ['horizonte', 0, .9, 0]
  };
  /* El panel del admin: un fondo y un efecto por pantalla. */
  const ADM = { inicio: 'horizonte', usuarios: 'cortinas', rendimiento: 'ondas', claves: 'gotas', avisos: 'horizonte', seguridad: 'cortinas', historial: 'ondas' };
  const AFX = { inicio: 'cromo', usuarios: 'vidrio', rendimiento: 'estela', claves: 'persiana', avisos: 'ola', seguridad: 'blur', historial: 'ondas' };
  const TITLE = [...Object.keys(AFX).map((k) => [`.adm[data-tab="${k}"] .adm__t`, AFX[k], { keep: false }]), ['.adm .num', 'cromo', { shine: true, keep: false }], ['.adm__n', 'cromo', { shine: true, keep: false }],
    ['.hxtitle', 'vidrio'], ['.hxmh h1', 'ondas'], ['.app[data-view="aspecto"] .hxptitle', 'cromo'], ['.app:not([data-view="aspecto"]) .hxptitle', 'blur'],
    ['.page[data-page="hostear"] .club__title', 'estela'], ['.page[data-page="replays"] .pagehead h1', 'persiana'], ['.page[data-page="informes"] .club__title', 'ola'],
    ['.hxsg__t', 'halo'], ['.hxgo', 'halo'], ['.hxjoin__title', 'vidrio'], ['#profileName', 'cromo', { shine: true, fit: 26 }], ['.hxj__d', 'cromonegro', { sweep: false }], ['.hxnums b', 'ola', { sweep: false, keep: false }]];
  let bg = null, themed = '', intro = false, away = false;

  const front = () => { const s = $('#startScreen'); return !!(s && !s.hidden) || !!document.querySelector('.gate:not(.notice):not([hidden])'); };
  const on = () => D.layout === 'haxtral';
  window.HXAuraAwake = () => intro || (D.stage !== 'game' && !away);

  function colors() {
    const cs = getComputedStyle(root), accent = cs.getPropertyValue('--accent').trim(), light = D.scheme === 'light', key = `${accent}|${D.theme}|${light}`;
    if (key === themed) return;
    themed = key;
    const hex = /^#[0-9a-f]{6}/i.test(accent) ? accent : '#a56bff';
    A.theme({ accent: hex, home: D.theme === 'haxtral', light });
    const T = A.tone, put = (o) => { for (const k in o) root.style.setProperty(`--au-${k}`, o[k]); };
    put({
      cta: `radial-gradient(70% 130% at 22% 0%, ${T('#fff3e6')}, transparent 70%), linear-gradient(100deg, ${T('#f3c9f2')}, ${T('#a98bff')} 62%, ${T('#7d8bff')})`, ctax: T('#160a30'),
      fill: `linear-gradient(90deg, ${T('#ff9ad5')}, ${T('#a98bff')})`, a: T('#cdb0ff'), b: T('#ff9ad5'), ball: T('#12091f')
    });
    if (light) root.style.removeProperty('--hx-v'); else root.style.setProperty('--hx-v', T('#0c051c').replace(/[^\d,]/g, '').replace(/,/g, ' '));
    put(light ? {
      gl: 'linear-gradient(180deg, rgb(255 255 255 / 86%), rgb(255 255 255 / 92%))', line: 'rgb(20 10 38 / 9%)', in: 'rgb(20 10 38 / 7%)', in2: 'rgb(20 10 38 / 13%)', rail: 'rgb(255 255 255 / 72%)', base: '#f4f2f9', row: 'linear-gradient(90deg, rgb(20 10 38 / 12%), rgb(20 10 38 / 5%))', veil: 'rgb(244 242 249 / 80%)', solid: '#ffffff'
    } : {
      gl: `linear-gradient(180deg, ${T('#1a1232', .86)}, ${T('#0c0819', .93)})`, line: T('#e2ceff', .13), in: 'rgb(255 255 255 / 9%)', in2: 'rgb(255 255 255 / 17%)', rail: `linear-gradient(180deg, ${T('#1a1232', .62)}, ${T('#0c0819', .74)})`, base: T('#05030c'), row: `linear-gradient(90deg, ${T('#a98bff', .36)}, ${T('#f3c9f2', .13)})`, veil: T('#080414', .72), solid: T('#181029')
    });
  }

  /** El logo y el nombre grandes, arriba del casillero (nombre o clave). */
  function sign(card) {
    if (!card || card.querySelector('.hxsg')) return;
    const box = document.createElement('div'); box.className = 'hxsg'; box.setAttribute('aria-hidden', 'true');
    const t = document.createElement('p'); t.className = 'hxsg__t'; t.textContent = 'Haxtral';
    box.append(A.logo(138, { q: 1.4 }), t); card.prepend(box);
  }

  function sync() {
    if (!bg) return;
    colors();
    const st = front(), app = $('#app'), v = D.view || 'play', user = v === 'play' && app && app.dataset.menubg && app.dataset.menubg !== 'none';
    if (D.front !== (st ? '1' : '')) D.front = st ? '1' : '';
    // El cartel de la entrada se arma al mostrarse y se saca al irse: escondido seguiría flotando.
    if (!st && !intro) { const x = document.querySelector('#startForm .hxsg'); if (x) { x.remove(); A.clear(); } }
    if (st) { sign($('#startForm')); sign(document.querySelector('.gate:not(.notice) .gate__card')); }
    const pm = $('#profileModal'), prof = !!pm && !pm.hidden && D.stage !== 'game';
    if (prof) D.profile = '1'; else delete D.profile;
    const ab = $('.adm'), adm = !!ab && D.stage !== 'game'; if (adm) D.admin = '1'; else delete D.admin;
    A.C.rich = st || prof || intro; A.rest(D.stage === 'game' && !st);
    const show = st || prof || adm || (D.stage !== 'game' && (on() || v !== 'play') && !(user && !D.joining));
    let [scene, oc, dim, stars] = SCENE[prof ? 'perfil' : st ? 'start' : v] || SCENE.play;
    if (adm && !prof) { scene = ADM[ab.dataset.tab] || 'horizonte'; oc = [.92, .1]; dim = .85; stars = 0; }
    // El fondo que eligió en su perfil: ahí siempre, y en el resto si lo pidió.
    const [own, all] = (D.scene || '').split('|'); if (own && (prof || (all && !st && !adm))) { scene = own; if (prof || own === 'ondas') oc = prof ? [.22, .5] : [.9, .12]; }
    A.setStill(D.animations === 'off' || D.aurabg === 'off');
    if (!intro) bg.set({ off: !show, scene, oc: oc || [.5, .5], dim, stars: !!stars && (!user || prof), io: [.5, 9, 1, 0] });
    if (show || st) for (const [q, fx, o] of TITLE) for (const n of document.querySelectorAll(q)) if (n.offsetWidth) A.text(n, fx, o);
  }
  /** El logo de arriba y tu ficha de abajo: la misma chapa cromada, con el brillo que pasa. */
  function chips() {
    const crest = $('.topbar .brand__crest'), ring = $('#profCardRing');
    if (crest && !crest.querySelector('.aulogo')) crest.append(A.logo(25, { q: 1.5, float: false, chip: true }));
    if (ring && !ring.querySelector('canvas')) A.shape(ring, 38, 38, 'telas', (c) => { const r = 12, w = 38; c.beginPath(); c.moveTo(r, 0); c.arcTo(w, 0, w, w, r); c.arcTo(w, w, 0, w, r); c.arcTo(0, w, 0, 0, r); c.arcTo(0, 0, w, 0, r); c.fill(); }, { shine: true, px: 30, q: 1.5, chip: ring });
  }

  /* El menú se abre y le hace lugar a la pantalla: un solo acomodo y después sólo se desliza. */
  function railPush() {
    const rail = $('#rail'); let t = 0;
    const set = (o) => { clearTimeout(t); t = setTimeout(() => { if (o === (D.rail === 'open') || (!o && !D.rail)) return; D.rail = o ? 'open' : 'shut'; }, o ? 90 : 130); };
    rail.addEventListener('pointerenter', () => set(true)); rail.addEventListener('pointerleave', () => { if (!rail.querySelector(':focus-visible')) set(false); });
    rail.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) set(true); }); rail.addEventListener('focusout', (e) => { if (!rail.contains(e.relatedTarget) && !rail.matches(':hover')) set(false); });
  }

  let q = 0; const later = () => { if (!q) q = requestAnimationFrame(() => { q = 0; sync(); }); };

  function init() {
    bg = A.bg(document.body, { off: true });
    new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['style', 'data-view', 'data-stage', 'data-layout', 'data-theme', 'data-scheme', 'data-animations', 'data-aurabg', 'data-scene', 'data-joining'] });
    new MutationObserver(later).observe(document.body, { childList: true });
    for (const n of [$('#startScreen'), $('#profileModal'), $('#app')]) if (n) new MutationObserver(later).observe(n, { attributes: true, attributeFilter: ['hidden', 'data-menubg'] });
    if (document.fonts && document.fonts.load) Promise.all(['800 40px Unbounded', '400 40px "Dela Gothic One"'].map((f) => document.fonts.load(f, 'Aáñ'))).then(sync, sync);
    chips(); railPush(); sync();
    // En otra ventana no se dibuja. Pasar el foco al juego (que también es de la app) no cuenta.
    addEventListener('blur', () => setTimeout(() => { const f = document.activeElement; away = !document.hasFocus() && !(f && f.tagName === 'WEBVIEW'); }, 60));
    addEventListener('focus', () => { away = false; A.wake(); });
  }
  document.addEventListener('DOMContentLoaded', init);
  window.HXScene = { sync, say, get bg() { return bg; }, wave: (x = .5, y = .5) => { if (bg && innerHeight) { bg.wave(x * innerWidth / innerHeight, y); A.wake(1200); } }, intro(v) { intro = v; A.C.rich = !!v; if (v && bg) bg.set({ off: false, scene: 'telas', dim: 1, stars: true, io: [.47, .165, 0, 0] }); if (!v) sync(); } };
})();
