/*
 * Sonidos de la interfaz: un "tic" suave al pasar el mouse por un botón y un "pop"
 * al apretarlo, con variantes para los interruptores (sube al prender, baja al
 * apagar). Se sintetizan con Web Audio (sin archivos) y son cortitos y bajos.
 *
 * Un solo oyente delegado en el documento: no se le agrega nada a cada botón.
 * No suena dentro de una sala/partida ni durante la bienvenida.
 */
(function () {
  'use strict';

  const TARGETS = 'button, .btn, .iconbtn, .ghostbtn, .wbtn, .railitem, a[href], select, summary, [role="button"], [role="tab"], [role="switch"], .launch, .rrow, .themecard, .chip, [data-sfx]';
  const HOVER_GAP_MS = 55;
  const SCALE = [1568, 1760, 1976, 2349, 2637]; // notas agudas, todas de la misma escala

  let enabled = true;
  let ac = null;
  let out = null;
  let lastHover = 0;
  let lastEl = null;

  function ctx() {
    if (!ac) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        ac = new Ctx();
        out = ac.createGain();
        out.gain.value = 0.7;
        out.connect(ac.destination);
      } catch (e) { ac = null; return null; }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }

  function blocked() {
    const app = document.getElementById('app');
    if (app && app.dataset.stage === 'game') return true;
    return !!document.getElementById('welcome');
  }

  /** Una nota corta: frecuencia inicial → final, con ataque casi instantáneo. */
  function blip(type, f0, f1, dur, peak, delay, cut, detune) {
    const a = ctx();
    if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cut || 6500;
    if (detune) o.detune.value = detune;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  /*
   * Tres estilos. Cada uno define los cuatro sonidos con las mismas notas base, así
   * que cambiar de estilo cambia el carácter, no el volumen general.
   */
  const STYLES = {
    // Moderno: tics cristalinos y pops redondos.
    modern: {
      hover() { const f = SCALE[Math.floor(Math.random() * SCALE.length)]; blip('sine', f, f * 1.12, 0.05, 0.028); },
      click() { blip('triangle', 520, 1040, 0.075, 0.07); blip('sine', 1560, 1560, 0.045, 0.03, 0.012); },
      on() { blip('triangle', 700, 700, 0.07, 0.055); blip('triangle', 1050, 1050, 0.1, 0.055, 0.065); },
      off() { blip('triangle', 1050, 1050, 0.07, 0.05); blip('triangle', 700, 700, 0.1, 0.05, 0.065); }
    },
    // Suave: sólo senos graves y largos, casi un susurro.
    soft: {
      hover() { const f = SCALE[Math.floor(Math.random() * 3)] * 0.5; blip('sine', f, f, 0.11, 0.016); },
      click() { blip('sine', 392, 523, 0.14, 0.05); },
      on() { blip('sine', 523, 523, 0.12, 0.04); blip('sine', 659, 659, 0.16, 0.04, 0.08); },
      off() { blip('sine', 659, 659, 0.12, 0.035); blip('sine', 523, 523, 0.16, 0.035, 0.08); }
    },
    // Arcade: ondas cuadradas de 8 bits, con arpegios.
    arcade: {
      hover() { const f = [988, 1175, 1319][Math.floor(Math.random() * 3)]; blip('square', f, f, 0.03, 0.014); },
      click() { blip('square', 440, 880, 0.06, 0.035); blip('square', 1320, 1320, 0.04, 0.025, 0.05); },
      on() { [523, 659, 784].forEach((f, i) => blip('square', f, f, 0.06, 0.03, i * 0.055)); },
      off() { [784, 659, 523].forEach((f, i) => blip('square', f, f, 0.06, 0.03, i * 0.055)); }
    }
  };
  /** Un chasquido de vinilo, bajito: da el aire de lofi. */
  function crackle(peak, delay) {
    const a = ctx();
    if (!a) return;
    const t = a.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(a.sampleRate * 0.012));
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = a.createBufferSource();
    src.buffer = buf;
    const hp = a.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = a.createGain();
    g.gain.value = peak;
    src.connect(hp); hp.connect(g); g.connect(out);
    src.start(t);
  }
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const wob = () => (Math.random() * 24 - 12); // desafinación leve, tipo cinta
  // Escalas pentatónicas menores: cualquier nota combina con cualquier otra.
  const LOFI = [262, 294, 330, 392, 440, 523];
  const WOOD = [523, 587, 659, 784, 880];

  STYLES.lofi = {
    hover() { blip('triangle', pick(LOFI), pick(LOFI), 0.1, 0.022, 0, 1500, wob()); },
    click() { crackle(0.02); blip('triangle', 294, 294, 0.17, 0.05, 0, 1600, wob()); blip('triangle', 440, 440, 0.2, 0.04, 0.02, 1500, wob()); },
    on() { crackle(0.015); blip('triangle', 330, 330, 0.14, 0.045, 0, 1500, wob()); blip('triangle', 494, 494, 0.2, 0.045, 0.09, 1500, wob()); },
    off() { crackle(0.015); blip('triangle', 494, 494, 0.14, 0.04, 0, 1500, wob()); blip('triangle', 330, 330, 0.2, 0.04, 0.09, 1500, wob()); }
  };

  // Madera: golpecitos de marimba, redondos y cortos.
  const wood = (f, peak, delay) => {
    blip('sine', f, f, 0.14, peak, delay, 3200);
    blip('sine', f * 4, f * 4, 0.035, peak * 0.35, delay, 5000);
  };
  STYLES.wood = {
    hover() { const f = pick(WOOD); blip('sine', f, f, 0.06, 0.022, 0, 3000); },
    click() { wood(392, 0.08); },
    on() { wood(523, 0.06); wood(784, 0.06, 0.07); },
    off() { wood(784, 0.055); wood(523, 0.055, 0.07); }
  };

  // Burbuja: gotitas de agua, el tono sube rápido y se apaga.
  STYLES.bubble = {
    hover() { const f = 500 + Math.random() * 300; blip('sine', f, f * 1.7, 0.05, 0.02, 0, 3500); },
    click() { blip('sine', 320, 980, 0.1, 0.06, 0, 4000); blip('sine', 640, 1500, 0.07, 0.025, 0.015, 4000); },
    on() { blip('sine', 380, 900, 0.08, 0.05, 0, 4000); blip('sine', 560, 1300, 0.09, 0.05, 0.07, 4000); },
    off() { blip('sine', 560, 1300, 0.08, 0.045, 0, 4000); blip('sine', 380, 900, 0.09, 0.045, 0.07, 4000); }
  };

  let style = 'modern';
  const sounds = {
    hover: () => STYLES[style].hover(),
    click: () => STYLES[style].click(),
    on: () => STYLES[style].on(),
    off: () => STYLES[style].off()
  };

  const isOff = (el) => el.disabled || el.getAttribute('aria-disabled') === 'true';
  const isSwitch = (el) => el.matches('[role="switch"], .switch');

  document.addEventListener('pointerover', (e) => {
    if (!enabled || e.pointerType === 'touch' || blocked()) return;
    const el = e.target.closest && e.target.closest(TARGETS);
    if (!el || isOff(el) || el === lastEl) return;
    lastEl = el;
    const now = performance.now();
    if (now - lastHover < HOVER_GAP_MS) return;
    lastHover = now;
    sounds.hover();
  }, true);
  document.addEventListener('pointerout', (e) => {
    if (lastEl && (!e.relatedTarget || !lastEl.contains(e.relatedTarget))) lastEl = null;
  }, true);

  document.addEventListener('pointerdown', (e) => {
    if (!enabled || blocked() || e.button !== 0) return;
    const el = e.target.closest && e.target.closest(TARGETS);
    if (!el || isOff(el) || isSwitch(el)) return;
    sounds.click();
  }, true);

  // Los interruptores suenan según quedaron: se lee después de que la app procesa el clic.
  document.addEventListener('click', (e) => {
    if (!enabled || blocked()) return;
    const el = e.target.closest && e.target.closest('[role="switch"], .switch');
    if (!el || isOff(el)) return;
    setTimeout(() => {
      const on = el.getAttribute('aria-checked') === 'true' || el.classList.contains('is-on') || el.classList.contains('on');
      (on ? sounds.on : sounds.off)();
    }, 30);
  }, true);

  /*
   * ═══ Barras: un «clic» por cada marca ═══
   *
   * Al arrastrar una barra suena un toquecito cada vez que pasa por una de sus
   * 10 marcas, como una perilla con muescas. La nota sube con el valor (escala
   * pentatónica, así nunca desafina), se corre de izquierda a derecha en los
   * parlantes según dónde está y tiene un eco cortito que la envuelve. En las
   * puntas suena un golpe más grave, de tope. El timbre sigue el estilo de
   * sonidos elegido. Es una nota por marca (máximo una cada 28 ms): no cuesta nada.
   */
  const DETENT = [392, 440, 523, 587, 659, 784, 880, 1047, 1175, 1319, 1568];
  const TIMBRE = {
    modern: { type: 'triangle', cut: 5200, dur: 0.06 },
    soft: { type: 'sine', cut: 2400, dur: 0.09 },
    arcade: { type: 'square', cut: 3800, dur: 0.035 },
    lofi: { type: 'triangle', cut: 1500, dur: 0.08 },
    wood: { type: 'sine', cut: 3200, dur: 0.07 },
    bubble: { type: 'sine', cut: 4000, dur: 0.05 }
  };
  let room = null;
  function roomIn() {
    const a = ctx();
    if (!a) return null;
    if (room) return room;
    try {
      // Eco de ida y vuelta entre parlantes, oscuro y corto: da el aire envolvente.
      const send = a.createGain(); send.gain.value = 0.22;
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      const dl = a.createDelay(0.5); dl.delayTime.value = 0.085;
      const dr = a.createDelay(0.5); dr.delayTime.value = 0.13;
      const fb = a.createGain(); fb.gain.value = 0.32;
      const merge = a.createChannelMerger(2);
      send.connect(lp); lp.connect(dl); dl.connect(dr); dr.connect(fb); fb.connect(dl);
      dl.connect(merge, 0, 0); dr.connect(merge, 0, 1);
      merge.connect(out);
      room = send;
    } catch (e) { room = null; }
    return room;
  }
  function detent(pos, edge) {
    const a = ctx();
    if (!a) return;
    const tb = TIMBRE[style] || TIMBRE.modern;
    const t = a.currentTime;
    const f = DETENT[Math.max(0, Math.min(10, pos))];
    let pan = null;
    try { pan = a.createStereoPanner(); pan.pan.value = (pos / 10) * 1.4 - 0.7; pan.connect(out); } catch (e) { pan = null; }
    const dest = pan || out;
    const wet = roomIn();
    const note = (type, f0, f1, dur, peak, cut, delay) => {
      const s = t + (delay || 0);
      const o = a.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, s);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, s + dur);
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut;
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, s);
      g.gain.linearRampToValueAtTime(peak, s + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.connect(lp); lp.connect(g); g.connect(dest);
      if (wet) g.connect(wet);
      o.start(s); o.stop(s + dur + 0.03);
    };
    // El «clic» de la muesca (agudo, cortísimo) y la nota que dice dónde estás.
    note('square', 3200, 2400, 0.012, 0.012, 6000);
    note(tb.type, f, f, tb.dur, 0.045, tb.cut);
    if (style === 'wood') note('sine', f * 4, f * 4, 0.03, 0.014, 5000);
    if (edge) { note('sine', 150, 90, 0.16, 0.08, 900); note(tb.type, f * 1.5, f * 1.5, tb.dur * 1.6, 0.03, tb.cut, 0.05); }
  }
  const lastTick = new WeakMap();
  let lastDetent = 0;
  const tickOf = (el) => {
    const min = Number(el.min || 0), max = Number(el.max || 100), v = Number(el.value);
    if (!(max > min)) return 0;
    return Math.round(((v - min) / (max - min)) * 10);
  };
  document.addEventListener('pointerdown', (e) => {
    const el = e.target;
    if (el && el.matches && el.matches('input[type="range"]')) lastTick.set(el, tickOf(el));
  }, true);
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!enabled || blocked() || !el || !el.matches || !el.matches('input[type="range"]') || el.disabled) return;
    const k = tickOf(el);
    const prev = lastTick.has(el) ? lastTick.get(el) : k;
    lastTick.set(el, k);
    if (k === prev) return;
    const now = performance.now();
    if (now - lastDetent < 28) return;
    lastDetent = now;
    detent(k, k === 0 || k === 10);
  }, true);

  window.TLSfx = {
    configure(flag, name) {
      enabled = flag !== false;
      if (name && STYLES[name]) style = name;
    },
    play(name) { if (enabled && sounds[name]) sounds[name](); }
  };
})();
