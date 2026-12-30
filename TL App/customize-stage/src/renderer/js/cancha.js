'use strict';

/*
 * La cancha: lo que hace distinta a Haxtral.
 *
 * Atrás de las páginas hay una sola cancha enorme, dibujada con cal, y cada página o
 * apartado es un lugar de esa cancha: al cambiar, la cámara viaja. Es un dibujo quieto
 * que se corre con `transform` y no existe mientras se juega (ver cancha.css).
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  // Dónde está cada apartado en la cancha (2400×1400); sus partes quedan cerca, una al lado de la otra.
  const SPOTS = {
    estilo: [1200, 700], cancha: [330, 560], fichas: [2070, 560], partida: [1200, 130], controles: [2240, 130],
    hostear: [330, 700], replays: [2200, 1200], fav: [160, 160], chg: [160, 1200]
  };
  const REST = [[1200, 640], [2070, 640], [1200, 130], [330, 640], [160, 1200], [2200, 1200], [1200, 1200], [2240, 160]];
  const C = { box: null, at: '' };

  function build() {
    const card = document.querySelector('#panel .panel__card');
    if (!card || C.box) return;
    const box = document.createElement('div'); box.className = 'hxcan is-first'; box.setAttribute('aria-hidden', 'true');
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 2400 1400');
    const arc = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    for (const d of ['M60 60H2340V1340H60Z', 'M1200 60V1340', arc(1200, 700, 190), arc(1200, 700, 9), 'M60 330H470V1070H60', 'M2340 330H1930V1070H2340', 'M60 510H210V890H60', 'M2340 510H2190V890H2340',
      'M470 560A190 190 0 0 1 470 840', 'M1930 560A190 190 0 0 0 1930 840', arc(350, 700, 9), arc(2050, 700, 9), 'M60 130A70 70 0 0 0 130 60', 'M2270 60A70 70 0 0 0 2340 130', 'M60 1270A70 70 0 0 1 130 1340', 'M2270 1340A70 70 0 0 1 2340 1270',
      'M60 600H8V800H60', 'M2340 600H2392V800H2340']) {
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('pathLength', '1'); s.append(p);
    }
    const cam = document.createElement('div'); cam.className = 'hxcam';
    box.append(s); cam.append(box); card.prepend(cam); C.box = box;
    box.addEventListener('animationend', () => box.classList.remove('is-first'));
    window.addEventListener('resize', () => { const a = C.at; if (a === 'musica') return; C.at = ''; go(a); });
  }

  /** Lleva la cámara a un lugar. */
  function go(place) {
    build();
    if (!C.box || !place || place === C.at) return;
    C.at = place;
    const [zone, part = ''] = place.split('/'), num = (t) => { let n = 7; for (const c of t) n = (n * 31 + c.charCodeAt(0)) % 9973; return n; };
    const k = num(part), [a, b] = SPOTS[zone] || REST[num(zone) % REST.length], x = a + (part ? (k % 7 - 3) * 70 : 0), y = b + (part ? (k % 5 - 2) * 80 : 0);
    C.box.style.transform = `translate(${Math.round(innerWidth * 0.62 - x)}px, ${Math.round(170 - y)}px)`;
  }

  /** Pone el centro de la cancha, parada, en un punto de la pantalla (Música: debajo de la ficha). */
  function put(name, x, y, k = 1) {
    build(); if (!C.box) return;
    C.at = name; C.box.style.transform = `translate(${Math.round(x - 1200)}px, ${Math.round(y - 700)}px) rotate(90deg) scale(${k.toFixed(3)})`;
  }

  /* ── Hostear: las fichas corren a su lugar, y si tocás una se la pasan ── */
  const FORM = {
    1: [[92, 85]], train: [[96, 60], [96, 110]], 3: [[62, 85], [112, 46], [112, 124]], 4: [[58, 85], [94, 42], [94, 128], [130, 85]],
    5: [[56, 85], [90, 44], [90, 126], [128, 58], [128, 112]], 7: [[48, 85], [78, 42], [78, 128], [94, 85], [126, 40], [126, 130], [140, 85]]
  };
  function dots(size) {
    const g = document.getElementById('hxdots'); if (!g) return;
    if (!g.firstChild) {
      for (let i = 0; i < 14; i++) { const c = document.createElementNS(NS, 'circle'); c.setAttribute('r', '8'); c.setAttribute('class', 'hxd is-out'); c.setAttribute('fill', i % 2 ? '#5689e5' : '#e56e56'); c.style.transform = `translate(${i % 2 ? 176 : 144}px, 186px)`; c.style.setProperty('--w', `${(i >> 1) * 28}ms`); g.append(c); }
      const b = document.createElementNS(NS, 'circle'); b.setAttribute('r', '5'); b.setAttribute('fill', '#fff'); b.setAttribute('class', 'hxdball'); g.append(b);
      g.addEventListener('click', (e) => { const c = e.target.closest('.hxd'); if (c) pass(g, c); });
    }
    const P = FORM[size] || [], solo = size === 'train';
    [...g.querySelectorAll('.hxd')].forEach((c, i) => {
      const at = P[i >> 1], on = !!at && !(solo && i % 2);
      c.classList.toggle('is-out', !on);
      c.dataset.at = on ? `${i % 2 ? 320 - at[0] : at[0]},${at[1]}` : '';
      c.style.transform = on ? `translate(${c.dataset.at.replace(',', 'px, ')}px)` : `translate(${i % 2 ? 176 : 144}px, 186px)`;
    });
    g.lastChild.style.transform = 'translate(160px, 85px)';
  }
  function pass(g, c) {
    const [x, y] = c.dataset.at.split(',').map(Number), side = c.getAttribute('fill') === '#e56e56' ? 1 : -1;
    g.lastChild.style.transform = `translate(${x + side * 14}px, ${y}px)`;
    setTimeout(() => { c.classList.add('is-kick'); setTimeout(() => c.classList.remove('is-kick'), 180); }, 260);
  }

  window.HXCan = { go, put, dots };
})();
