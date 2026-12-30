'use strict';

/*
 * Música, a la manera de Haxtral.
 *
 *  · El tema que suena es una ficha parada en el centro de la cancha: lleva la tapa (o sus
 *    iniciales, como un avatar de HaxBall) y prende el aro blanco de patear en cada golpe.
 *  · Las rayitas de alrededor son los graves de los últimos instantes, que bajan de arriba.
 *  · La barra es la onda de verdad del archivo, y la pelota va por donde va el tema.
 *  · Al elegir uno de la lista, su ficha vuela hasta el centro; con siguiente/anterior,
 *    entra una y sale la otra, como un cambio.
 *
 * Todo esto vive sólo con la página abierta y fuera de una sala: `run()` se apaga solo.
 * Los golpes y la onda los saca `pulseLoad` (app.js) leyendo el archivo una vez.
 */
(() => {
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const $ = (s) => document.querySelector(s);
  const say = (es, en) => (isEn() ? en : es);
  const still = () => document.documentElement.dataset.animations === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const open = () => state.view === 'musica' && state.stage !== 'game' && !document.hidden;
  const U = { built: false, raf: 0, v: 0, hit: 0, last: 0, shocks: [], bars: [], n: 0, drawn: '', name: null, fly: null, dir: 1, drag: null, thumbs: new Map(), io: null, lit: false };
  const TEAM = ['#e56e56', '#5689e5', '#8a5cf0', '#3f9e74', '#d99a2b', '#c65590'];
  const hash = (s) => { let n = 7; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 99991; return n; };
  const ini = (t) => { const w = String(t.title || t.name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/); return ((w[0] || '?')[0] + ((w[1] || '')[0] || '')).toUpperCase(); };

  /* ── Tapas chicas: se achican una vez y se guarda sólo eso ── */
  function shrink(url) {
    return new Promise((done) => {
      const im = new Image();
      im.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 88;
          const g = c.getContext('2d'), k = Math.min(im.width, im.height);
          g.drawImage(im, (im.width - k) / 2, (im.height - k) / 2, k, k, 0, 0, 88, 88);
          const d = g.getImageData(0, 0, 88, 88).data; let r = 0, gr = 0, b = 0, w = 0;
          // El color de la tapa: pesan más los puntos con color que los grises.
          for (let i = 0; i < d.length; i += 28) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]), q = (hi - lo) * (hi / 255) + 1; r += d[i] * q; gr += d[i + 1] * q; b += d[i + 2] * q; w += q; }
          done({ url: c.toDataURL('image/jpeg', 0.82), color: vivid(r / w, gr / w, b / w) });
        } catch (e) { done(null); }
      };
      im.onerror = () => done(null); im.src = url;
    });
  }
  /** Un color de tapa, llevado a uno que se lea sobre oscuro (o sobre claro). */
  function vivid(r, g, b) {
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
    if (d < 14) return '';
    let h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = Math.round((h * 60 + 360) % 360);
    return `hsl(${h}, ${Math.round(Math.max(52, Math.min(86, (d / hi) * 100)))}%, ${document.documentElement.dataset.scheme === 'light' ? 42 : 68}%)`;
  }
  async function thumb(t) {
    if (U.thumbs.has(t.name)) return U.thumbs.get(t.name);
    let out = null;
    try { const url = await tvm.tracks.cover(t.name, !!t.user); if (url) out = await shrink(url); } catch (e) { /* sin tapa: van las iniciales */ }
    U.thumbs.set(t.name, out);
    return out;
  }
  function dress(d, t) {
    d.style.setProperty('--ficha', TEAM[hash(t.name) % TEAM.length]);
    d.dataset.av = ini(t);
    const got = U.thumbs.get(t.name);
    if (got) { d.style.backgroundImage = `url("${got.url}")`; d.classList.add('has-img'); }
  }
  /** La ficha de un tema en la lista. La tapa se busca recién cuando se ve. */
  function disc(t) {
    const d = el('span', 'hxfd'); d.setAttribute('aria-hidden', 'true'); d.__t = t;
    dress(d, t);
    if (!U.thumbs.has(t.name)) {
      U.io = U.io || new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { U.io.unobserve(e.target); U.q = (U.q || Promise.resolve()).then(async () => { if (e.target.isConnected && await thumb(e.target.__t)) dress(e.target, e.target.__t); }); } }, { rootMargin: '200px' });
      U.io.observe(d);
    }
    return d;
  }

  /* ── Armado (una vez) ── */
  function build() {
    if (U.built) return; U.built = true;
    const hero = $('.mus__hero'), cover = $('#musCover'), bar = $('#musBar'), lib = $('#musLibrary');
    const head = el('div', 'hxmh'); head.append(el('h1', '', say('Música', 'Music')), $('#musSrcSw')); hero.prepend(head);
    const st = el('div', 'hxst'); cover.before(st);
    const ring = el('canvas', 'hxmring'); ring.setAttribute('aria-hidden', 'true'); st.append(ring, cover); cover.dataset.av = '';
    const wave = el('canvas', 'hxmwave'); wave.setAttribute('aria-hidden', 'true');
    bar.append(wave, el('i', 'hxwb'), el('em', 'hxwt'));
    bar.tabIndex = 0; bar.setAttribute('role', 'slider'); bar.setAttribute('aria-label', say('Parte del tema', 'Song position')); bar.setAttribute('aria-valuemin', '0');
    const next = el('button', 'hxup'); next.type = 'button'; next.hidden = true; next.append(el('small', '', say('Después', 'Next')), el('span')); next.addEventListener('click', () => { U.dir = 1; window.TLMusic.next(); }); $('.mus__ctl').after(next);
    // Los ajustes, atrás de un botón: no hace falta verlos todo el tiempo.
    const sw = $('#musSwitches'), cfg = el('button', 'hxcfg', say('Ajustes', 'Settings')); cfg.type = 'button'; cfg.setAttribute('aria-expanded', 'false');
    cfg.addEventListener('click', () => { const on = lib.classList.toggle('is-cfg'); cfg.setAttribute('aria-expanded', String(on)); });
    lib.querySelector('.csec__head').append(cfg, $('#musAdd')); lib.querySelector('.csec__head').after(sw);
    $('#musPrev').addEventListener('click', () => { U.dir = -1; }, true); $('#musNext').addEventListener('click', () => { U.dir = 1; }, true);
    seekable(bar);
    window.addEventListener('resize', () => { U.drawn = ''; place(); sync(); });
    new ResizeObserver(() => { U.drawn = ''; place(); sync(); }).observe(st);
  }
  /** El centro de la cancha de atrás queda justo debajo de la ficha. */
  function place() {
    if (!open()) return;
    const st = $('.hxst'), card = $('#panel .panel__card'); if (!st || !st.offsetWidth) return;
    // Con los lugares de la maqueta: medir en pantalla mezclaba la animación de entrada.
    let x = st.offsetWidth / 2, y = st.offsetHeight / 2;
    for (let n = st; n && n !== card; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    window.HXCan.put('musica', x, y, (st.offsetWidth * 0.468) / 190);
  }

  /* ── Elegir dónde: clic, arrastrar o flechas ── */
  function seekable(bar) {
    const tip = bar.querySelector('.hxwt');
    const at = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
    const dur = () => window.TLMusic.time().dur, can = () => dur() > 0 && !bar.classList.contains('is-locked');
    const show = (f) => { tip.textContent = fmtT(f * dur()); tip.style.transform = `translateX(${Math.round(f * bar.offsetWidth)}px) translateX(-50%)`; bar.classList.add('is-tip'); };
    bar.addEventListener('pointermove', (e) => { if (!can()) return; const f = at(e); show(f); if (U.drag != null) { U.drag = f; sync(); } });
    bar.addEventListener('pointerleave', () => { if (U.drag == null) bar.classList.remove('is-tip'); });
    bar.addEventListener('pointerdown', (e) => { if (e.button || !can()) return; U.drag = at(e); bar.setPointerCapture(e.pointerId); show(U.drag); sync(); });
    const end = (go) => () => { if (U.drag == null) return; const f = U.drag; U.drag = null; bar.classList.remove('is-tip'); if (go) window.TLMusic.seek(f); sync(); };
    bar.addEventListener('pointerup', end(true)); bar.addEventListener('pointercancel', end(false));
    bar.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key]; if (!k || !can()) return;
      e.preventDefault(); e.stopPropagation(); const t = window.TLMusic.time(); window.TLMusic.seek((t.cur + k) / t.dur); sync();
    });
  }

  /* ── Dibujo ── */
  function fit(c) {
    const k = Math.min(2, window.devicePixelRatio || 1), W = Math.round(c.clientWidth * k), H = Math.round(c.clientHeight * k);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; U.drawn = ''; }
    const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); return [g, c.clientWidth, c.clientHeight];
  }
  const css = (n) => getComputedStyle($('.mus__hero')).getPropertyValue(n).trim();
  function look() { U.paper = css('--hx-tx') || '#fff'; U.song = css('--song') || css('--hx-on') || '#b48cff'; U.cal = `rgb(${css('--cal') || '255 255 255'} / 24%)`; U.drawn = ''; }
  function drawWave(entry, f) {
    const c = $('.hxmwave'); if (!c || !c.clientWidth) return false;
    const [g, W, H] = fit(c), n = Math.max(8, Math.floor((W + 2) / 5));
    if (U.n !== n) { U.n = n; U.bars = new Float32Array(n); }
    const w = entry && entry.wave; let moving = false;
    for (let i = 0; i < n; i++) {
      let to = 0;
      if (w) { const a = Math.floor((i / n) * w.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * w.length)); for (let j = a; j < b; j++) if (w[j] > to) to = w[j]; }
      const d = to - U.bars[i];
      if (Math.abs(d) > 0.004 && !still()) { U.bars[i] += d * (0.1 + 0.16 * (1 - i / n)); moving = true; } else U.bars[i] = to;
    }
    const key = `${W}|${Math.round(f * n * 4)}|${U.song}`;
    if (!moving && U.drawn === key) return false;
    U.drawn = key;
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const h = Math.max(3, U.bars[i] * (H - 4)), x = i * 5;
      g.fillStyle = (i + 0.5) / n <= f ? U.song : U.cal;
      g.fillRect(x, (H - h) / 2, 3, h);
    }
    return moving;
  }
  function drawRing(entry, cur, on, now) {
    const c = $('.hxmring'); if (!c || !c.clientWidth) return false;
    const [g, W] = fit(c), m = W / 2, r = W * 0.375, N = 80; let alive = false;
    U.lev = U.lev || new Float32Array(N / 2 + 1);
    const env = on && entry && entry.env;
    for (let k = 0; k <= N / 2; k++) {
      const i = env ? Math.floor((cur - k * 0.022) / entry.hop) : -1, to = i >= 0 && i < env.length ? env[i] : 0;
      U.lev[k] += (to - U.lev[k]) * (to > U.lev[k] ? 0.7 : 0.18);
      if (U.lev[k] > 0.01) alive = true; else U.lev[k] = 0;
    }
    g.clearRect(0, 0, W, W); g.lineCap = 'round'; g.lineWidth = Math.max(2, W * 0.009);
    for (let j = 0; j < N; j++) {
      const v = U.lev[Math.min(j, N - j)], a = (j / N) * Math.PI * 2 - Math.PI / 2, x = Math.cos(a), y = Math.sin(a), e = r + 1 + v * W * 0.1;
      g.strokeStyle = v > 0.06 ? U.song : U.cal; g.beginPath(); g.moveTo(m + x * r, m + y * r); g.lineTo(m + x * e, m + y * e); g.stroke();
    }
    // El golpe: un aro de cal que se abre.
    U.shocks = U.shocks.filter((t) => now - t < 460);
    for (const t of U.shocks) { const q = (now - t) / 460; g.globalAlpha = (1 - q) * 0.55; g.strokeStyle = U.paper; g.lineWidth = 3 * (1 - q) + 0.5; g.beginPath(); g.arc(m, m, W * (0.35 + 0.145 * (1 - (1 - q) * (1 - q))), 0, Math.PI * 2); g.stroke(); alive = true; }
    g.globalAlpha = 1;
    return alive;
  }
  function frame() {
    U.raf = 0;
    if (!U.built || !open()) return;
    const M = window.TLMusic, t = M.time(), now = performance.now(), play = M.playing, cv = $('#musCover');
    const nw = M.now, entry = nw && !M.spotify ? pulse.cache.get(nw.name) : null, f = U.drag != null ? U.drag : t.dur ? Math.min(1, t.cur / t.dur) : 0;
    const beat = play && !still() && state.config.appearance.musicPulse !== false;
    const more = drawWave(entry, f);
    $('.hxwb').style.transform = `translateX(${(f * $('#musBar').clientWidth).toFixed(1)}px)`;
    const alive = drawRing(entry, t.cur, beat, now);
    const v = beat && entry ? entry.env[Math.min(entry.env.length - 1, Math.floor(t.cur / entry.hop))] || 0 : 0;
    if (v > 0.62 && U.v <= 0.62 && now - U.hit > 190) { U.hit = now; U.shocks.push(now); }
    U.v = v;
    const kick = now - U.hit < 110; if (kick !== U.lit) { U.lit = kick; cv.classList.toggle('is-kick', kick); }
    if (play || more || alive || kick || U.drag != null) U.raf = requestAnimationFrame(frame);
  }
  function sync() { if (!U.raf && open()) U.raf = requestAnimationFrame(frame); }
  function stop() { if (U.raf) cancelAnimationFrame(U.raf); U.raf = 0; U.shocks = []; U.lit = false; const c = $('#musCover'); if (c) c.classList.remove('is-kick'); }

  /* ── Cambios de tema ── */
  /** Sale la ficha que estaba. La nueva entra con `enter`, cuando ya se sabe su tapa. */
  function leave() {
    const c = $('#musCover'); if (!U.built || !open() || still() || !c.offsetWidth) return;
    const g = c.cloneNode(true); g.removeAttribute('id'); g.classList.remove('is-kick'); g.classList.add('is-ghost'); c.before(g); c.style.opacity = '0';
    g.animate([{ transform: 'none', opacity: 1 }, { transform: U.fly ? 'scale(.7)' : `translateX(${-U.dir * 74}%) scale(.72)`, opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.5,0,.8,.4)' }).onfinish = () => g.remove();
  }
  async function enter(t, url) {
    if (!U.built || !t) return;
    const c = $('#musCover'), hero = $('.page[data-page="musica"]');
    c.style.setProperty('--ficha', TEAM[hash(t.name) % TEAM.length]); c.dataset.av = ini(t);
    const first = U.name == null; U.name = t.name;
    const color = url ? ((t.spotify ? await shrink(url) : U.thumbs.get(t.name) || await thumb(t)) || {}).color : '';
    if (U.name !== t.name) return;
    if (color) hero.style.setProperty('--song', color); else hero.style.removeProperty('--song');
    look();
    if (U.fly) await U.fly;
    U.fly = null; c.style.opacity = '';
    if (!open() || still() || first) { sync(); return; }
    if (U.landed) { U.landed = false; U.hit = performance.now(); U.shocks.push(U.hit); c.animate([{ transform: 'scale(.94)' }, { transform: 'scale(1.03)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' }); } else c.animate([{ transform: `translateX(${U.dir * 74}%) scale(.72)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 440, easing: 'cubic-bezier(.2,1.1,.4,1)' });
    for (const [q, d] of [['#musTitle', 0], ['#musArtist', 50]]) $(q).animate([{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(70%)' }, { clipPath: 'inset(-20% 0 -20% 0)', transform: 'none' }], { duration: 380, delay: d, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    sync();
  }
  /** La ficha de la lista vuela al centro. */
  function fly(d) {
    const c = $('#musCover'); if (!d || !U.built || still() || !c.offsetWidth) return;
    const a = d.getBoundingClientRect(), b = c.getBoundingClientRect(); if (b.bottom < 0) return;
    const g = d.cloneNode(true); g.classList.add('hxfd--fly'); g.style.left = `${b.left}px`; g.style.top = `${b.top}px`; g.style.width = g.style.height = `${b.width}px`; g.style.fontSize = `${Math.round(b.width * 0.36)}px`;
    document.body.append(g);
    const dx = a.left + a.width / 2 - b.left - b.width / 2, dy = a.top + a.height / 2 - b.top - b.height / 2, k = a.width / b.width;
    U.landed = true;
    U.fly = g.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: `translate(${dx * 0.42}px, ${dy * 0.42 - 60}px) scale(${(k + 1) / 2})`, offset: 0.52 }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.45,0,.25,1)' }).finished.catch(() => {}).then(() => { setTimeout(() => g.remove(), 40); });
    // Si el tema no llegó a cambiar (ya sonaba), la ficha del centro no queda escondida.
    setTimeout(() => { c.style.opacity = ''; U.fly = null; }, 1600);
  }

  /** Cada vez que se pinta la página: qué viene después y los nombres. */
  function paint() {
    if (!U.built) return;
    const M = window.TLMusic, up = M.upNext, nx = $('.hxup'), t = M.time(), bar = $('#musBar');
    nx.hidden = !up; if (up) nx.lastChild.textContent = up.artist ? `${up.title} · ${up.artist}` : up.title;
    $('.hxmh h1').textContent = say('Música', 'Music'); $('.hxcfg').textContent = say('Ajustes', 'Settings'); nx.firstChild.textContent = say('Después', 'Next');
    bar.setAttribute('aria-valuemax', String(Math.round(t.dur || 0))); bar.setAttribute('aria-valuenow', String(Math.round(t.cur || 0))); bar.setAttribute('aria-valuetext', `${fmtT(t.cur)} / ${fmtT(t.dur)}`);
    if (M.now && !M.now.spotify && !pulse.cache.has(M.now.name)) pulseLoad(M.now);
    const c = $('#musCover'); if (!M.now) { c.dataset.av = ''; c.style.opacity = ''; }
    sync();
  }
  /** Al abrir: la cancha se acomoda y las filas entran de a una. */
  function show() {
    build(); look(); place(); requestAnimationFrame(place);
    const p = $('.page[data-page="musica"]'); p.classList.remove('is-in'); void p.offsetWidth; p.classList.add('is-in'); clearTimeout(U.inT); U.inT = setTimeout(() => p.classList.remove('is-in'), 900);
    sync();
  }
  window.HXMus = { show, stop, sync, paint, disc, fly, leave, enter };
})();
