/*
 * La intro de Haxtral. En negro aparece un halo; el logo se arma desde lo borroso (los
 * costados, la V) y al final cae la pelota. El golpe abre el halo, que al crecer destapa
 * el fondo de la app; el nombre se enfoca de izquierda a derecha y abajo entra la pantalla
 * del nombre. No hay corte: el logo, el título y el fondo terminan donde ya están los de
 * verdad (escena.js), así que al final sólo se sacan los prestados.
 *
 * Una vez por arranque; se salta con un clic o cualquier tecla. Todo es función del segundo
 * que va sonando. El dibujo es de main/aura.js, el mismo del resto de la app.
 *
 * Sonido: assets/sfx/intro.ogg, mezcla propia hecha con grabaciones de FilmCow SFX (uso
 * libre en proyectos propios, también comerciales) y de VCSL (dominio público, CC0).
 */
(function () {
  'use strict';

  /** Segundos: el golpe de la pelota, cuándo entra el menú, cuándo termina la imagen y cuándo el sonido. */
  const T = { hit: 1.06, menu: 2.55, end: 3.45, sound: 5.4 };
  const u = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const out = (x, a, b, p = 4) => 1 - Math.pow(1 - u(x, a, b), p);
  const io = (x, a, b) => { const q = u(x, a, b); return q < .5 ? 8 * q * q * q * q : 1 - Math.pow(2 - 2 * q, 4) / 2; };

  let bytes = null;
  function loadSound() {
    if (!bytes) {
      bytes = Promise.resolve(window.tvm && window.tvm.introSound ? window.tvm.introSound() : null)
        .then((b) => (b ? new Uint8Array(b).buffer : null)).catch(() => null);
    }
    return bytes;
  }

  /** Arma la escena encima de todo. Devuelve `pinta(segundo)` y `suelta()`. */
  function scene(root) {
    const A = window.HXAura, bg = window.HXScene.bg, H = 138;
    const real = document.querySelector('.startscreen:not([hidden]) .hxsg'), box = document.createElement('div'), t = document.createElement('p');
    box.className = 'hxsg wl__sg'; t.className = 'hxsg__t'; t.textContent = 'Haxtral';
    const l = A.logo(H, { q: 1.8, float: false, parts: [[0], [1], [2, 3], [4]] }), [a, b, v, p] = l.items;
    box.append(l, t); root.append(box);
    const r = real && real.getBoundingClientRect();
    if (r && r.width) { box.style.left = `${r.left}px`; box.style.top = `${r.top}px`; box.style.width = `${r.width}px`; }
    else { box.style.left = '0'; box.style.width = '100%'; box.style.top = `${Math.max(20, innerHeight * .4 - 150)}px`; }
    const name = A.text(t, 'halo', { sweep: false, keep: false });
    const q = l.getBoundingClientRect(), dy = innerHeight * .47 - q.top - q.height / 2;
    let hit = false;
    const put = (o, x, y, s) => { o.cv.style.transform = `translate(${x}px, ${y}px)`; o.rv = [s, 0]; };
    const pinta = (x) => {
      const sa = out(x, .12, .86), sv = out(x, .34, .95), f = Math.pow(u(x, .6, T.hit), 2.1);
      put(a, -150 * (1 - sa), 0, u(x, .12, .8)); put(b, 150 * (1 - sa), 0, u(x, .12, .8)); put(v, 0, 80 * (1 - sv), u(x, .34, .9)); put(p, 0, -300 * (1 - f), u(x, .6, .86));
      const k = x - T.hit, sq = k > 0 ? Math.exp(-k * 7) * Math.sin(k * 24) * .13 : 0, g = io(x, 1.42, 2.12), z = 1.8 - .8 * g;
      l.style.transform = `translateY(${dy * (1 - g)}px) scale(${z * (1 + sq)}, ${z * (1 - sq)})`;
      if (bg) {
        const e = u(x, T.hit, 2.3);
        bg.S.io = [.47, .215 + (k > 0 ? 3.1 * Math.pow(e, 1.7) : -.05 * (1 - out(x, 0, .9))), k > 0 ? 1 : 0, out(x, 0, .7, 2) * (1 + .12 * Math.sin(x * 7)) * (k > 0 ? 1 : .86)];
        if (k > 0 && !hit) { hit = true; bg.wave(innerWidth / innerHeight / 2, .47); }
        bg.box.lastChild.style.opacity = u(x, 1.5, 2.4);
      }
      if (name) name.rv = [u(x, 1.5, 2.55), 1];
      t.style.transform = `scale(${1.14 - .14 * out(x, 1.5, 2.7)})`;
      A.wake();
    };
    return { pinta, suelta() { if (bg) bg.box.lastChild.style.opacity = ''; box.remove(); A.clear(); } };
  }

  let current = null;

  /** Corre la intro. `opts`: { sound, english }. */
  function play(opts) {
    if (current) return;
    const o = opts || {};
    const html = document.documentElement;
    const root = document.createElement('div');
    root.id = 'welcome';
    root.className = 'wl';
    root.setAttribute('role', 'presentation');
    const skip = document.createElement('div');
    skip.className = 'wl__skip';
    skip.textContent = o.english ? 'Click to skip' : 'Clic para saltar';
    root.append(skip);

    let ac = null, gain = null, raf = 0, done = false, menu = false, esc = null;
    const timers = [];
    const showMenu = () => { if (menu) return; menu = true; html.classList.remove('is-welcoming'); };
    const finish = (quick) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      window.removeEventListener('keydown', onSkip, true);
      root.removeEventListener('pointerdown', onSkip, true);
      showMenu();
      if (quick && gain && ac) {
        try { gain.gain.setValueAtTime(gain.gain.value, ac.currentTime); gain.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.22); } catch (e) { /* nada que hacer */ }
      }
      if (esc) { esc.suelta(); esc = null; }
      root.remove();
      html.classList.remove('is-intro');
      window.HXScene.intro(false);
      current = null;
      bytes = null;
      window.dispatchEvent(new Event('tl:welcome-done'));
      // La cola termina de sonar sola.
      if (ac) { const a = ac; setTimeout(() => a.close().catch(() => {}), quick ? 300 : (T.sound - T.end) * 1000 + 300); }
    };
    const onSkip = (e) => {
      if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); }
      finish(true);
    };
    current = { finish };

    // Mientras corre, el menú de abajo no pinta nada (visibility).
    html.classList.add('is-welcoming', 'is-intro');
    // Seguro: pase lo que pase (ventana minimizada, un error), el menú vuelve solo.
    timers.push(setTimeout(() => finish(true), 7500));
    window.addEventListener('keydown', onSkip, true);
    root.addEventListener('pointerdown', onSkip, true);
    document.body.append(root);
    try { window.HXScene.intro(true); esc = scene(root); esc.pinta(0); } catch (e) { finish(true); return; }

    const start = (buf) => {
      if (done) return;
      let t0 = performance.now() / 1000 + 0.03;
      if (buf && ac) {
        try {
          gain = ac.createGain();
          gain.gain.value = 0.8;
          gain.connect(ac.destination);
          const s = ac.createBufferSource();
          s.buffer = buf;
          s.connect(gain);
          const at = ac.currentTime + 0.05;
          s.start(at);
          t0 = performance.now() / 1000 + (at - ac.currentTime) + (ac.baseLatency || 0);
        } catch (e) { /* sin sonido, pero la intro sigue */ }
      }
      const step = () => {
        if (done) return;
        const t = performance.now() / 1000 - t0;
        if (t >= T.menu) showMenu();
        if (t >= T.end) { finish(false); return; }
        try { esc.pinta(Math.max(0, t)); } catch (e) { finish(true); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    if (!o.sound) { start(null); return; }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      ac = new Ctx();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
    // Si el sonido tarda, la intro no espera: arranca muda.
    const limit = new Promise((r) => timers.push(setTimeout(() => r(null), 600)));
    const sound = ac ? loadSound().then((b) => (b ? ac.decodeAudioData(b.slice(0)) : null)).catch(() => null) : null;
    Promise.race([sound, limit]).then(start);
  }

  window.TLWelcome = { play, scene, T };
})();
