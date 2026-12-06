/*
 * ═══ Panel de Personalización y Configuración, diseño 2 («Mezcla A») ═══
 *
 * No reescribe las páginas: muda piezas que ya existen y les pone otra ropa.
 *
 *   ┌ barra: escudo · Personalización/Configuración · buscador ────────────┐
 *   │ vista previa grande          │ ajustes de la pestaña (con scroll)    │
 *   │ dock de pestañas (bolitas)   │                                       │
 *   │ «Qué hace» │ «Lo que cambiaste»                                      │
 *   └──────────────────────────────────────────────────────────────────────┘
 *
 * Sólo vale en las dos páginas con índice (`data-nav="on"`); Cuenta, Club,
 * Música, Replays… siguen como estaban (ver `.panel.v2[data-nav="off"]`).
 *
 * Rendimiento: nada de `backdrop-filter` (el panel puede estar encima de una
 * partida viva y el desenfoque se recalcularía en cada cuadro del juego). El
 * «vidrio» es un degradé translúcido sobre un fondo quieto. El dibujo del fondo
 * no se mueve, así que se pinta una vez. Lo único que corre por evento es
 * acomodar la burbujita de las barras y la lista de cambios (por cuadro, junto).
 */
(function panelV2() {
  'use strict';
  const panel = document.getElementById('panel');
  const card = panel && panel.querySelector('.panel__card');
  const body = card && card.querySelector('.panel__body');
  const nav = document.getElementById('panelNav');
  const list = document.getElementById('panelNavList');
  const search = nav && nav.querySelector('.pnav__search');
  if (!panel || !card || !body || !nav || !list || !search) return;
  const en = () => (typeof isEn === 'function' ? isEn() : false);
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };

  panel.classList.add('v2');

  // Fondo: piso de cancha en perspectiva con líneas que brillan. Quieto.
  const bg = el('div', 'p2bg', '<div class="p2bg__floor"><i class="o"></i><i class="m"></i><i class="c"></i><i class="l"></i><i class="r"></i></div><div class="p2bg__fog"></div>');
  bg.setAttribute('aria-hidden', 'true');
  card.prepend(bg);

  // Barra de arriba.
  const bar = el('header', 'p2bar');
  const crest = el('span', 'p2crest', 'TL');
  const mode = el('div', 'p2mode');
  mode.setAttribute('role', 'tablist');
  const modeBtn = (page) => {
    const b = el('button', 'p2mode__b');
    b.type = 'button';
    b.dataset.page = page;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => { if (state.view !== page) setView(page); });
    return b;
  };
  const bPers = modeBtn('aspecto');
  const bConf = modeBtn('ajustes');
  mode.append(bPers, bConf);
  search.classList.add('p2search');
  bar.append(crest, mode, search);
  body.before(bar);

  // Columna izquierda: vista previa, dock y el panel de abajo.
  const left = el('div', 'p2left');
  const pv = document.getElementById('pv');
  const dock = el('div', 'p2dock');
  list.classList.add('p2dock__list');
  dock.append(list);
  // Índice de la pestaña: las secciones que hay a la derecha, para ir directo.
  // Reemplaza la fila de pastillas que estaba arriba de las opciones.
  const idx = el('div', 'p2idx');
  const idxHead = el('div', 'p2idx__head');
  const idxH = el('div', 'p2low__h');
  const idxOpen = el('button', 'p2idx__fold'); idxOpen.type = 'button';
  const idxClose = el('button', 'p2idx__fold'); idxClose.type = 'button';
  idxHead.append(idxH, idxOpen, idxClose);
  const idxList = el('div', 'p2idx__list');
  idx.append(idxHead, idxList);
  const tabSecs = () => {
    const page = typeof navPage === 'function' ? navPage(state.view) : null;
    if (!page) return [];
    const cur = typeof currentTab === 'function' ? currentTab(state.view) : '';
    return [...page.querySelectorAll('.page__inner > .sec[data-tab]')].filter((sec) => sec.dataset.tab === cur && !sec.dataset.modal && !sec.hidden);
  };
  idxOpen.addEventListener('click', () => { for (const sec of tabSecs()) setSecOpen(sec, true, true); });
  idxClose.addEventListener('click', () => { for (const sec of tabSecs()) setSecOpen(sec, false, true); });
  const pages = card.querySelector('.panel__pages');
  const paintIndex = () => {
    const secs = panel.classList.contains('is-searching') ? [] : tabSecs();
    idx.hidden = secs.length < 2;
    idxList.replaceChildren(...secs.map((sec) => {
      const b = el('button', 'p2idx__i');
      b.type = 'button';
      b.textContent = typeof secTitle === 'function' ? secTitle(sec) : clean(sec.querySelector('.sec__title'));
      if (sec.classList.contains('has-changed')) b.classList.add('has-changed');
      b.addEventListener('click', () => { setSecOpen(sec, true, true); sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
      return b;
    }));
    spy();
  };
  // Marca en el índice la sección que estás viendo (sólo al scrollear, una vez por cuadro).
  let spyQueued = false;
  const spy = () => {
    spyQueued = false;
    const items = idxList.children;
    if (!items.length) return;
    const secs = tabSecs();
    const top = (pages ? pages.getBoundingClientRect().top : 0) + 40;
    let on = 0;
    secs.forEach((sec, i) => { if (sec.getBoundingClientRect().top <= top) on = i; });
    for (let i = 0; i < items.length; i++) items[i].classList.toggle('is-on', i === on);
  };
  const favs = document.getElementById('favList');
  const low = el('div', 'p2low');
  const info = el('div', 'p2low__col p2info');
  const infoH = el('div', 'p2low__h');
  const infoL = el('b', 'p2info__l');
  const infoD = el('div', 'p2info__d');
  info.append(infoH, infoL, infoD);
  const chg = el('div', 'p2low__col p2chg');
  const chgHead = el('div', 'p2chg__head');
  const chgH = el('div', 'p2low__h');
  chgHead.append(chgH);
  const chgList = el('div', 'p2chg__list');
  const chgNone = el('div', 'p2chg__none');
  chg.append(chgHead, chgList, chgNone);
  low.append(info, chg);
  if (pv) left.append(pv);
  left.append(dock, idx);
  if (favs) left.append(favs);
  left.append(low);
  body.prepend(left);
  // «Sólo lo que cambié» se muda arriba de la lista de cambios.
  const moveOnly = () => { const only = document.getElementById('onlyChanged'); if (only && only.parentNode !== chgHead) chgHead.append(only); };
  moveOnly();

  // Textos (se rehacen si cambia el idioma: cada vez que se arma el índice).
  const texts = () => {
    const e = en();
    bPers.textContent = e ? 'Personalization' : 'Personalización';
    bConf.textContent = e ? 'Settings' : 'Configuración';
    infoH.textContent = e ? 'What it does' : 'Qué hace';
    chgH.textContent = e ? 'What you changed' : 'Lo que cambiaste';
    chgNone.textContent = e ? 'Everything is as it came.' : 'Todo está como vino de fábrica.';
    idxH.textContent = e ? 'In this tab' : 'En esta pestaña';
    idxOpen.textContent = e ? 'Open all' : 'Abrir todo';
    idxClose.textContent = e ? 'Close all' : 'Cerrar todo';
    panel.style.setProperty('--p2-on', JSON.stringify(e ? 'On' : 'Activado'));
    panel.style.setProperty('--p2-off', JSON.stringify(e ? 'Off' : 'Apagado'));
    if (!hovered) idleInfo();
  };
  const idleInfo = () => {
    infoL.textContent = en() ? 'Point at a setting' : 'Pasá el mouse por un ajuste';
    infoD.textContent = en() ? 'Its explanation shows up here.' : 'Acá aparece qué hace.';
  };

  // «Qué hace»: la descripción del ajuste que tenés abajo del mouse.
  const clean = (node) => {
    if (!node) return '';
    const c = node.cloneNode(true);
    c.querySelectorAll('.hint, .favstar, .row__restart').forEach((n) => n.remove());
    return c.textContent.replace(/\s+/g, ' ').trim();
  };
  let hovered = null;
  let lastTab = '';
  if (pages) {
    pages.addEventListener('scroll', () => { if (!spyQueued) { spyQueued = true; requestAnimationFrame(spy); } }, { capture: true, passive: true });
    pages.addEventListener('mouseover', (e) => {
      if (panel.dataset.nav !== 'on') return;
      const row = e.target.closest && e.target.closest('.row');
      if (!row || row === hovered) return;
      const label = clean(row.querySelector('.row__label'));
      if (!label) return;
      hovered = row;
      const hint = row.querySelector('.hint');
      const desc = clean(row.querySelector('.row__desc')) || (hint && hint.dataset.hintText) || '';
      const sec = row.closest('.sec');
      infoL.textContent = label;
      infoD.textContent = desc || clean(sec && sec.querySelector('.sec__desc')) || (en() ? 'No extra notes.' : 'Sin más detalles.');
      const restart = row.querySelector('.row__restart');
      info.classList.toggle('needs-restart', !!restart);
    });
  }

  // «Lo que cambiaste»: los ajustes marcados por markChanged, como pastillas que llevan a su lugar.
  const sync = () => {
    if (panel.hidden || panel.dataset.nav !== 'on') return;
    texts();
    moveOnly();
    bPers.classList.toggle('is-on', state.view === 'aspecto');
    bConf.classList.toggle('is-on', state.view === 'ajustes');
    bPers.setAttribute('aria-selected', String(state.view === 'aspecto'));
    bConf.setAttribute('aria-selected', String(state.view === 'ajustes'));
    const page = typeof navPage === 'function' ? navPage(state.view) : null;
    const rows = page ? [...page.querySelectorAll('.row.is-changed')] : [];
    const chips = [];
    const seen = new Set();
    for (const row of rows) {
      const label = clean(row.querySelector('.row__label'));
      if (!label || seen.has(label)) continue;
      seen.add(label);
      const b = el('button', 'p2chip');
      b.type = 'button';
      b.textContent = label;
      b.title = en() ? 'Go to the setting' : 'Ir al ajuste';
      b.addEventListener('click', () => {
        const sec = row.closest('.sec');
        if (sec && sec.dataset.tab && typeof currentTab === 'function' && currentTab(state.view) !== sec.dataset.tab) goToTab(state.view, sec.dataset.tab);
        requestAnimationFrame(() => {
          if (sec && typeof setSecOpen === 'function') setSecOpen(sec, true);
          row.scrollIntoView({ block: 'center' });
          row.classList.remove('p2flash'); void row.offsetWidth; row.classList.add('p2flash');
        });
      });
      chips.push(b);
      if (chips.length >= 30) break;
    }
    chgList.replaceChildren(...chips);
    chgNone.hidden = chips.length > 0;
    const only = document.getElementById('onlyChanged');
    if (only) only.hidden = !chips.length && !panel.classList.contains('only-changed');
    paintRanges(page);
    paintIndex();
    // Cambiaste de pestaña: «Qué hace» vuelve a su texto de espera (no queda lo de la otra).
    const tabKey = state.view + ':' + (typeof currentTab === 'function' ? currentTab(state.view) : '');
    if (tabKey !== lastTab) { lastTab = tabKey; hovered = null; idleInfo(); }
    // Columnas del dock: hasta 6 en una fila; si son más, dos filas parejas y centradas.
    const n = list.querySelectorAll(':scope > .pnav__tab').length;
    list.style.setProperty('--p2-cols', String(n <= 6 ? Math.max(1, n) : Math.ceil(n / 2)));
  };

  // Barras: marcas abajo y el número en una burbujita encima de la bolita.
  const placeBubble = (input) => {
    const ctl = input.parentNode;
    if (!ctl || !ctl.classList || !ctl.classList.contains('p2range')) return;
    const min = Number(input.min), max = Number(input.max);
    const p = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
    ctl.style.setProperty('--p', String(Math.max(0, Math.min(100, p))));
  };
  const paintRanges = (page) => {
    if (!page) return;
    for (const input of page.querySelectorAll('input[type="range"]')) {
      const ctl = input.parentNode;
      if (!ctl || !ctl.classList || !ctl.classList.contains('row__ctl')) continue;
      if (!ctl.classList.contains('p2range') && ctl.firstElementChild === input && ctl.querySelector(':scope > .row__val')) ctl.classList.add('p2range');
      placeBubble(input);
    }
  };
  panel.addEventListener('input', (e) => {
    if (e.target && e.target.matches && e.target.matches('input[type="range"]')) placeBubble(e.target);
  }, true);

  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    // Dos cuadros: markChanged marca las filas en el suyo; leemos después.
    requestAnimationFrame(() => requestAnimationFrame(() => { queued = false; sync(); }));
  };
  const wrap = (name) => {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () { const r = orig.apply(this, arguments); later(); return r; };
  };
  wrap('markChanged');
  wrap('buildPanelNav');
  wrap('setView');
  new MutationObserver(() => { if (!panel.hidden) { hovered = null; idleInfo(); later(); } })
    .observe(panel, { attributes: true, attributeFilter: ['hidden', 'data-nav'] });
  texts();
  later();
})();
