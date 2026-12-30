'use strict';

/*
 * Controles: un teclado dibujado con las teclas que usás pintadas.
 *
 * Se elige qué querés hacer (Arriba, Patear…) y se toca la tecla en el dibujo o se la
 * aprieta de verdad. Lo que aprietes también se hunde en el dibujo, para probar. Se
 * guarda y se aplica en el acto, aunque estés adentro de una sala (`applyKeysLive`,
 * en game-preload.js). Son elementos quietos: sólo se mueve la tecla que se toca.
 */
(() => {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const say = (es, en) => (isEn() ? en : es);

  /* Cuatro casilleros por tecla normal. [código, texto, ancho, columna de arranque]. */
  const row = (y, x, keys) => keys.map(([code, text, w = 4]) => { const k = { code, text, x, y, w, h: 1 }; x += w; return code ? k : null; }).filter(Boolean);
  const letters = (s) => [...s].map((c) => [`Key${c}`, c]);
  const KEYS = [
    ...row(1, 1, [['Escape', 'Esc'], [null, '', 4], ['F1', 'F1'], ['F2', 'F2'], ['F3', 'F3'], ['F4', 'F4'], [null, '', 2], ['F5', 'F5'], ['F6', 'F6'], ['F7', 'F7'], ['F8', 'F8'], [null, '', 2], ['F9', 'F9'], ['F10', 'F10'], ['F11', 'F11'], ['F12', 'F12']]),
    ...row(2, 1, [['Backquote', '|'], ...'1234567890'.split('').map((d) => [`Digit${d}`, d]), ['Minus', "'"], ['Equal', '¿'], ['Backspace', '←', 8]]),
    ...row(3, 1, [['Tab', 'Tab', 6], ...letters('QWERTYUIOP'), ['BracketLeft', '´'], ['BracketRight', '+']]),
    { code: 'Enter', text: 'Enter', x: 56, y: 3, w: 5, h: 2 },
    ...row(4, 1, [['CapsLock', 'Mayús', 7], ...letters('ASDFGHJKL'), ['Semicolon', 'Ñ'], ['Quote', '{'], ['Backslash', '}']]),
    ...row(5, 1, [['ShiftLeft', 'Shift', 5], ['IntlBackslash', '<'], ...letters('ZXCVBNM'), ['Comma', ','], ['Period', '.'], ['Slash', '-'], ['ShiftRight', 'Shift', 11]]),
    ...row(6, 1, [['ControlLeft', 'Ctrl', 5], ['MetaLeft', 'Win', 5], ['AltLeft', 'Alt', 5], ['Space', 'Espacio', 25], ['AltRight', 'AltGr', 5], ['MetaRight', 'Win', 5], ['ContextMenu', 'Menú', 5], ['ControlRight', 'Ctrl', 5]]),
    ...row(2, 63, [['Insert', 'Ins'], ['Home', 'Inicio'], ['PageUp', 'RePág']]),
    ...row(3, 63, [['Delete', 'Supr'], ['End', 'Fin'], ['PageDown', 'AvPág']]),
    ...row(5, 67, [['ArrowUp', '↑']]), ...row(6, 63, [['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']]),
    ...row(2, 77, [['NumLock', 'Num'], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']]),
    ...row(3, 77, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9']]), { code: 'NumpadAdd', text: '+', x: 89, y: 3, w: 4, h: 2 },
    ...row(4, 77, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6']]),
    ...row(5, 77, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3']]), { code: 'NumpadEnter', text: '↵', x: 89, y: 5, w: 4, h: 2 },
    ...row(6, 77, [['Numpad0', '0', 8], ['NumpadDecimal', '.']])
  ];
  const ARROW = 'M12 19V5M6 11l6-6 6 6';
  const ICON = {
    Up: ARROW, Down: 'M12 5v14M6 13l6 6 6-6', Left: 'M19 12H5M11 6l-6 6 6 6', Right: 'M5 12h14M13 6l6 6-6 6',
    Kick: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8.600l3.200 2.300-1.200 3.700h-4l-1.200-3.700z', ToggleChat: 'M5 5h14v10h-8l-4 4v-4H5z'
  };
  const icon = (a, s) => window.HX.svg(ICON[a], s || 16, 2.1);
  const kind = (a) => (a === 'Kick' ? 'kick' : a === 'ToggleChat' ? 'chat' : 'move');
  const nameOf = (a) => (ACTION_LABELS[isEn() ? 'en' : 'es'] || {})[a] || a;

  const S = { box: null, caps: new Map(), acts: null, tip: null, pick: null, menu: null, names: null };

  /** Las teclas de la app (F3, F7…), para que se vean y no se pisen. */
  function shortcuts() {
    const g = state.config.general || {}, out = {};
    const put = (code, text) => { if (code) out[code] = text; };
    put(typeof g.summaryKey === 'string' ? g.summaryKey : 'Tab', say('Resumen', 'Summary'));
    put(typeof g.keyFlat === 'string' ? g.keyFlat : 'F3', say('Gráficos planos', 'Flat graphics'));
    put(typeof g.keyMirror === 'string' ? g.keyMirror : 'F7', say('Lado fijo', 'Fixed side'));
    put(typeof g.keyTeamColors === 'string' ? g.keyTeamColors : 'F10', say('Camisetas lisas', 'Plain kits'));
    Object.assign(out, { F5: say('Recargar', 'Reload'), F6: say('Medidor', 'Meter'), F8: say('Datos en vivo', 'Live data'), F9: say('Amigos', 'Friends'), F11: say('Pantalla completa', 'Full screen'), Escape: say('Menú', 'Menu') });
    return out;
  }

  function build() {
    const host = document.getElementById('keyList');
    if (!host || S.box) return;
    host.className = 'kbd';
    S.acts = el('div', 'kbd__acts'); S.acts.setAttribute('role', 'group'); S.acts.setAttribute('aria-label', say('Qué querés hacer', 'Action'));
    S.tip = el('p', 'kbd__tip'); S.tip.setAttribute('aria-live', 'polite');
    const plate = el('div', 'kbd__plate');
    for (const k of KEYS) {
      const b = el('button', k.text.length > 4 && k.w < 5 ? 'kc kc--long' : 'kc'); b.type = 'button'; b.tabIndex = -1; b.dataset.code = k.code;
      b.style.gridArea = `${k.y} / ${k.x} / span ${k.h} / span ${k.w}`; b.style.setProperty('--d', `${k.x * 3 + k.y * 14}ms`);
      b.append(el('span', 'kc__n', k.text), el('i', 'kc__a'));
      b.addEventListener('click', (e) => { e.stopPropagation(); tap(k.code, b); });
      plate.append(b); S.caps.set(k.code, b);
    }
    S.box = plate;
    host.replaceChildren(S.acts, S.tip, plate);
    // El dibujo usa las letras del teclado que tenga puesto cada uno (la Ñ, por ejemplo).
    try { navigator.keyboard.getLayoutMap().then((m) => { S.names = m; paint(); }).catch(() => {}); } catch (e) { /* quedan las de acá */ }
  }

  function paint() {
    if (!S.box) return;
    const map = activeKeys(), own = shortcuts();
    S.acts.replaceChildren(...state.schema.actions.map((a) => {
      const mine = Object.keys(map).filter((c) => map[c] === a), on = S.pick === a;
      const b = el('button', `ka ka--${kind(a)}${on ? ' is-on' : ''}`); b.type = 'button'; b.setAttribute('aria-pressed', String(on));
      const ic = el('span', 'ka__ic'); ic.append(icon(a, 18));
      const tx = el('span', 'ka__tx'); tx.append(el('b', '', nameOf(a)), el('small', '', mine.length ? mine.slice(0, 2).map(keyLabel).join(' · ') + (mine.length > 2 ? ` · +${mine.length - 2}` : '') : say('Sin tecla', 'No key')));
      b.append(ic, tx);
      b.addEventListener('click', () => choose(on ? null : a));
      return b;
    }));
    S.box.classList.toggle('is-picking', !!S.pick);
    S.box.dataset.pick = S.pick ? kind(S.pick) : '';
    S.tip.textContent = S.pick ? say(`Tocá una tecla del dibujo, o apretala, para «${nameOf(S.pick)}». Tocá una pintada para sacarla.`, `Click a key, or press it, for “${nameOf(S.pick)}”. Click a painted one to remove it.`)
      : say('Elegí una acción, o tocá directo una tecla. Lo que aprietes se hunde acá, así probás.', 'Pick an action, or click a key. Whatever you press moves here, so you can test it.');
    for (const [code, b] of S.caps) {
      const a = map[code], n = b.firstChild, had = b.dataset.kind || '';
      const m = /^(Key|Digit|Semicolon|Quote|Backslash|Bracket|Minus|Equal|Backquote|Intl|Comma|Period|Slash)/.test(code) && S.names && S.names.get(code);
      if (m) n.textContent = m.toUpperCase();
      if (code === 'Space') n.textContent = say('Espacio', 'Space');
      const k = a ? kind(a) : own[code] ? 'app' : '';
      if (k !== had || b.dataset.act !== (a || '')) {
        b.dataset.kind = k; b.dataset.act = a || '';
        b.lastChild.replaceChildren(...(a && !/^Arrow/.test(code) ? [icon(a, 13)] : []));
        b.classList.remove('is-new'); if (a && had !== null && S.ready) { void b.offsetWidth; b.classList.add('is-new'); }
      }
      b.classList.toggle('is-mine', !!S.pick && a === S.pick);
      const label = `${keyLabel(code)}: ${a ? nameOf(a) : own[code] || say('libre', 'free')}`;
      b.title = label; b.setAttribute('aria-label', label);
    }
    S.ready = true;
  }

  function choose(a) { S.pick = a; closeMenu(); paint(); }
  function shake(code) { const b = S.caps.get(code); if (b) { b.classList.remove('is-no'); void b.offsetWidth; b.classList.add('is-no'); } }

  /** Una tecla queda para una acción (o sin ninguna, con `null`). */
  async function assign(code, action) {
    const map = { ...activeKeys() }, was = map[code], own = shortcuts()[code];
    if (was === (action || undefined)) return;
    if (action && own) { shake(code); toast(say(`${keyLabel(code)} ya la usa la app: ${own}`, `${keyLabel(code)} is used by the app: ${own}`), 'err'); return; }
    if (was && was !== 'ToggleChat' && Object.keys(map).filter((c) => map[c] === was).length < 2) {
      shake(code); toast(say(`Es la única tecla de «${nameOf(was)}». Agregale otra antes.`, `It is the only key for “${nameOf(was)}”. Add another one first.`), 'err'); return;
    }
    if (action) map[code] = action; else delete map[code];
    await patchConfig({ keys: { __replace: map } });
    paint();
  }

  function tap(code, b) {
    if (S.pick) { assign(code, activeKeys()[code] === S.pick ? null : S.pick); return; }
    openMenu(code, b);
  }

  /** Sin acción elegida, la tecla pregunta para qué la querés. */
  function openMenu(code, b) {
    closeMenu();
    const now = activeKeys()[code], own = shortcuts()[code];
    if (own && !now) { shake(code); toast(say(`${keyLabel(code)} la usa la app: ${own}`, `${keyLabel(code)} is used by the app: ${own}`), ''); return; }
    const m = el('div', 'kbd__menu'); m.setAttribute('role', 'menu');
    m.append(el('b', '', keyLabel(code)));
    for (const a of state.schema.actions) {
      const o = el('button', `kbd__opt ka--${kind(a)}${now === a ? ' is-on' : ''}`); o.type = 'button'; o.setAttribute('role', 'menuitem');
      const ic = el('span', 'ka__ic'); ic.append(icon(a, 15)); o.append(ic, document.createTextNode(nameOf(a)));
      o.addEventListener('click', () => { closeMenu(); assign(code, a); });
      m.append(o);
    }
    if (now) { const o = el('button', 'kbd__opt kbd__opt--no', say('Dejarla libre', 'Leave it free')); o.type = 'button'; o.setAttribute('role', 'menuitem'); o.addEventListener('click', () => { closeMenu(); assign(code, null); }); m.append(o); }
    document.body.append(m);
    const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    m.style.top = `${r.bottom + h + 10 < innerHeight ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
    b.classList.add('is-ask'); S.menu = { m, b };
    m.querySelector('button').focus({ preventScroll: true });
  }
  function closeMenu() { if (S.menu) { S.menu.m.remove(); S.menu.b.classList.remove('is-ask'); S.menu = null; } }

  /** ¿Se está viendo el teclado? Afuera de esa pantalla no se escucha nada. */
  const seen = () => !!S.box && state.view === 'aspecto' && S.box.offsetParent !== null;
  const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  window.addEventListener('keydown', (e) => {
    if (!seen() || toggleKeyCapture) return;
    if (S.menu && e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
    if (S.pick) {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      const a = S.pick;
      if (e.code !== 'Escape') { const b = S.caps.get(e.code); if (b) b.classList.add('is-down'); assign(e.code, a); }
      choose(null);
      return;
    }
    if (typing(e.target)) return;
    const b = S.caps.get(e.code); if (b) b.classList.add('is-down');
  }, true);
  window.addEventListener('keyup', (e) => { const b = S.caps.get(e.code); if (b) b.classList.remove('is-down'); }, true);
  window.addEventListener('blur', () => { for (const b of S.caps.values()) b.classList.remove('is-down'); });
  document.addEventListener('mousedown', (e) => { if (S.menu && !e.target.closest('.kbd__menu')) closeMenu(); }, true);
  document.addEventListener('scroll', closeMenu, true);

  window.HXKeys = { render() { build(); paint(); }, stop() { S.pick = null; closeMenu(); if (S.box) paint(); }, assign };
})();
