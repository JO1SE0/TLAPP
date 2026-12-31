'use strict';

/*
 * Las vistas de Salas con canchas: Con vista, Fichas, Radar y Carteles.
 *
 * La de siempre (Lista) sigue siendo la primera y vive en app.js. Acá sólo se dibuja: elegir,
 * entrar, esperar lugar y las favoritas son las mismas funciones que usa la lista.
 *
 * Aunque haya mil salas se dibujan nada más que las que entran en la pantalla, y hay una sola
 * cancha en movimiento a la vez. Al entrar a una sala se corta todo (ver `wake`).
 */
(() => {
  const NEW = ['vista', 'fichas', 'radar', 'carteles'];
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const en = () => typeof isEn === 'function' && isEn();
  const say = (es, e) => (en() ? e : es);
  const still = () => document.documentElement.dataset.animations === 'off';
  const km = (r) => (r.distance != null ? `${r.distance.toLocaleString('es-AR')} km` : '');
  const full = (r) => r.players >= r.maxPlayers;
  const left = (r) => { const n = r.maxPlayers - r.players; return n <= 0 ? say('No quedan lugares', 'No spots left') : n === 1 ? say('Queda 1 lugar', '1 spot left') : say(`Quedan ${n} lugares`, `${n} spots left`); };
  const matesOf = (r) => clubRoomMap.get(String(r.name || '').trim().slice(0, 40).toLowerCase()) || [];
  const byToken = (t) => (state.rooms.list || []).find((r) => r.token === t);

  /* ── La cancha: fichas que corren a su lugar, la pelota que pasa y vos que entrás ── */
  /** Dónde se para cada uno de `k` jugadores en su mitad (0 a .5 de largo, 0 a 1 de ancho). */
  function form(k) {
    if (!k) return [];
    const out = [[0.08, 0.5]], lines = Math.min(4, Math.ceil((k - 1) / 4));
    let rest = k - 1;
    for (let c = 0; c < lines; c++) {
      const m = Math.ceil(rest / (lines - c)); rest -= m;
      for (let i = 0; i < m; i++) out.push([0.08 + 0.37 * (c + 1) / lines - (c === lines - 1 && i === (m - 1) / 2 ? 0.035 : 0), (i + 1) / (m + 1)]);
    }
    return out;
  }
  /** HaxBall sólo dice cuántos hay: se reparten mitad y mitad. */
  function spots(r) {
    const n = Math.min(30, r.players), a = Math.ceil(n / 2);
    const at = [...form(a).map(([x, y]) => [x, y, 0]), ...form(n - a).map(([x, y]) => [1 - x, y, 1])];
    const blue = n - a < a, [x, y] = form((blue ? n - a : a) + 1).pop();
    return { at, me: [blue ? 1 - x : x, Math.min(0.9, y + 0.06)] };
  }
  const LINES = '<svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true"><path d="M4 6H196V94H4ZM100 6V94M4 27H26V73H4M196 27H174V73H196"/><ellipse cx="100" cy="50" rx="14" ry="22"/></svg>';
  const X = (w, x) => w * (0.02 + x * 0.96), Y = (h, y) => h * (0.06 + y * 0.88);
  /** La misma cancha dibujada quieta, para los carteles que no están bajo el mouse. */
  function photo(r, w, h, d) {
    const c = spots(r).at.map(([x, y, b]) => `<circle cx="${X(w, x).toFixed(1)}" cy="${Y(h, y).toFixed(1)}" r="${(d * 0.4375).toFixed(1)}" stroke-width="${(d / 8).toFixed(1)}"${b ? ' class="b"' : ''}/>`).join('');
    return `${LINES}<svg class="hsp__ph" viewBox="0 0 ${w} ${h}" aria-hidden="true">${c}<circle class="p" cx="${X(w, 0.5)}" cy="${Y(h, 0.5)}" r="${(d * 0.22).toFixed(1)}" stroke-width="${(d / 11).toFixed(1)}"/></svg>`;
  }
  class Pitch {
    constructor() {
      this.el = el('div', 'hsp'); this.el.setAttribute('aria-hidden', 'true'); this.el.innerHTML = LINES;
      this.men = [];
      this.me = el('i', 'me is-off', (String(state.config.general.nickname || '').trim()[0] || 'H').toUpperCase());
      this.ball = el('i', 'p');
      this.el.append(this.me, this.ball);
      this.ro = new ResizeObserver(() => this.lay()); this.ro.observe(this.el);
    }
    /** `cold`: aparecen ya parados, sin correr. */
    set(r, cold) {
      const same = this.room && this.room.token === r.token && this.room.players === r.players && this.room.maxPlayers === r.maxPlayers;
      this.room = r;
      if (same) return this;
      const s = spots(r); this.at = s.at; this.spot = s.me;
      if (cold) this.el.classList.add('is-cold');
      while (this.men.length < this.at.length) {
        const i = el('i', 'is-off'); i.style.setProperty('--w', `${(this.men.length % 8) * 22}ms`);
        this.el.insertBefore(i, this.me); this.men.push(i); this.put(i, 0.5, cold ? 0.5 : 1.25);
      }
      if (!cold) void this.el.offsetWidth;
      this.lay();
      if (cold) { void this.el.offsetWidth; this.el.classList.remove('is-cold'); }
      if (this.on) this.pass(true);
      return this;
    }
    put(n, x, y) { n.style.transform = `translate(${X(this.w || 300, x).toFixed(1)}px, ${Y(this.h || 150, y).toFixed(1)}px)`; }
    lay() {
      this.w = this.el.clientWidth || this.w; this.h = this.el.clientHeight || this.h;
      if (!this.at) return;
      this.men.forEach((n, i) => { const p = this.at[i]; n.classList.toggle('is-off', !p); n.classList.toggle('b', !!p && !!p[2]); if (p) this.put(n, p[0], p[1]); else this.put(n, 0.5, 1.25); });
      this.join(this.inside);
      if (!this.on) this.put(this.ball, 0.5, 0.5);
    }
    /** Tu ficha entra al lugar que te tocaría (al pasar por «Entrar»). */
    join(yes) {
      this.inside = !!yes && !!this.room && !full(this.room);
      this.me.classList.toggle('is-off', !this.inside);
      if (this.inside) this.put(this.me, ...this.spot); else this.put(this.me, 0.5, 1.25);
    }
    pass(first) {
      if (!this.at || !this.at.length) { this.put(this.ball, 0.5, 0.5); return; }
      const i = first ? 0 : Math.floor(Math.random() * this.at.length), p = this.at[i], man = this.men[i];
      this.put(this.ball, p[0] + (p[2] ? -0.045 : 0.045), p[1]);
      clearTimeout(this.k); this.k = setTimeout(() => { man.classList.add('is-kick'); this.k = setTimeout(() => man.classList.remove('is-kick'), 140); }, 400);
    }
    play(yes) {
      yes = !!yes && !still();
      if (yes === !!this.on) return this;
      this.on = yes; clearInterval(this.t); clearTimeout(this.k);
      if (yes) { this.pass(true); this.t = setInterval(() => { if (!this.el.isConnected) this.play(false); else if (!document.hidden) this.pass(); }, 800); } else this.put(this.ball, 0.5, 0.5);
      return this;
    }
    end() { this.play(false); this.ro.disconnect(); this.el.remove(); }
  }

  /* ── Piezas ── */
  const flag = (r) => (typeof flagElement === 'function' ? flagElement(r.country) : el('span'));
  function title(r, cls) {
    const n = el('span', cls);
    if (r.password) { const l = el('span', 'hs__lock'); l.append(lineIcon('lock')); l.title = t('rooms.locked'); n.append(l); }
    n.append(el('span', 'hs__name', r.name));
    const m = matesOf(r).length; if (m) n.append(el('span', 'hs__club', say(`${m} de Haxtral`, `${m} on Haxtral`)));
    return n;
  }
  function star(r) {
    const on = isFavorite(r.token), b = el('button', `hs__fav${on ? ' is-on' : ''}`, on ? '★' : '☆');
    b.type = 'button'; b.dataset.fav = '1'; b.title = t('rooms.fav'); b.setAttribute('aria-label', `${t('rooms.fav')}: ${r.name}`); b.setAttribute('aria-pressed', String(on));
    return b;
  }
  function buttons(r) {
    const f = el('div', 'hs__btns'); f.append(...window.HX.roomButtons(r, 'hsb'));
    return f;
  }
  /** Al pasar por «Entrar» o «Auto-entrar» de `box`, tu ficha entra a esa cancha. */
  function previews(box, pitch) {
    const go = (yes) => (e) => { if (e.target.closest && e.target.closest('[data-go]')) pitch.join(yes); };
    box.addEventListener('pointerover', go(true)); box.addEventListener('pointerout', go(false)); box.addEventListener('focusin', go(true)); box.addEventListener('focusout', go(false));
  }
  const sign = (r) => `${r.name}|${r.players}|${r.maxPlayers}|${r.password}|${isFavorite(r.token)}|${matesOf(r).length}|${r.distance}`;

  /** Lista que dibuja sólo lo que se ve. `place(i)` dice dónde va cada una; las que ya están se reusan. */
  class Window {
    constructor(box, make) {
      this.box = box; this.make = make; this.nodes = new Map(); this.list = [];
      this.sheet = el('div', 'hsw'); box.append(this.sheet);
      let f = 0; box.addEventListener('scroll', () => { if (!f) f = requestAnimationFrame(() => { f = 0; this.draw(); }); }, { passive: true });
    }
    set(list, place, total) {
      this.list = list; this.place = place;
      this.sheet.style.height = `${total}px`;
      this.box.scrollTop = Math.min(this.box.scrollTop, Math.max(0, total - this.box.clientHeight));
      this.draw(true);
    }
    draw(check) {
      const a = this.box.scrollTop - 260, b = this.box.scrollTop + this.box.clientHeight + 260, seen = new Set(), add = document.createDocumentFragment();
      for (let i = 0; i < this.list.length; i++) {
        const p = this.place(i);
        if (p.y + p.h < a || p.y > b) continue;
        const r = this.list[i]; seen.add(r.token);
        let n = this.nodes.get(r.token);
        if (!n || (check && n._sg !== sign(r) + p.w + p.h)) {
          const old = n; n = this.make(r, p); n._sg = sign(r) + p.w + p.h; n.dataset.token = r.token; n.classList.add('hs');
          n.classList.toggle('is-selected', state.selected === r.token); n.classList.toggle('is-full', full(r)); n.classList.toggle('is-empty', !r.players);
          this.nodes.set(r.token, n);
          if (old) old.replaceWith(n); else add.append(n);
        }
        n.style.cssText = `width:${p.w}px;height:${p.h}px;transform:translate(${p.x}px,${p.y}px)`;
      }
      for (const [k, n] of this.nodes) if (!seen.has(k)) { n.remove(); this.nodes.delete(k); }
      this.sheet.append(add);
    }
    show(i) {
      const p = this.place(i); if (!p) return;
      const top = this.box.scrollTop, h = this.box.clientHeight;
      if (p.y < top) this.box.scrollTop = p.y; else if (p.y + p.h > top + h) this.box.scrollTop = p.y + p.h - h;
    }
  }

  /* ── Las cuatro vistas ── */
  const MAKE = {
    /** La lista a un lado y la sala elegida en grande al otro. */
    vista(root) {
      const listBox = el('div', 'hsv__l'), det = el('div', 'hsv__d'), info = el('div', 'hsv__i'), pitch = new Pitch();
      det.append(pitch.el, info); root.append(listBox, det); previews(info, pitch);
      const W = new Window(listBox, (r) => {
        const b = el('div', 'hsl'), tx = el('span', 'hsl__t'); b.tabIndex = -1;
        tx.append(title(r, 'hsl__n'), el('small', '', km(r)));
        b.append(flag(r), tx, el('b', 'hs__n', `${r.players}/${r.maxPlayers}`));
        return b;
      });
      let list = [], shown = '';
      const detail = () => {
        const r = list.find((x) => x.token === state.selected) || byToken(state.selected);
        if (!r) return;
        pitch.set(r).play(true);
        const sg = sign(r) + autoJoinOn(r.token); if (shown === r.token + sg) return;
        const fresh = !shown.startsWith(r.token); shown = r.token + sg;
        const h = el('h2', fresh && !still() ? 'is-new' : '', r.name), meta = el('p', 'hsv__m'), ping = estimatePing(r.distance);
        for (const [a, b] of [[`${r.players}/${r.maxPlayers}`, say('jugadores', 'players')], [km(r), say('de vos', 'away')], ping != null && [`${ping} ms`, say('de ping estimado', 'estimated ping')], r.password && [say('Con contraseña', 'Password'), '']].filter(Boolean)) if (a) { const s = el('span'); s.append(el('b', '', a), b ? ` ${b}` : ''); meta.append(s); }
        const bench = el('div', 'hsv__b'); for (let i = 0; i < Math.min(16, r.maxPlayers - r.players); i++) bench.append(el('i')); bench.append(el('span', '', left(r)));
        const foot = buttons(r); foot.append(star(r)); foot.dataset.token = r.token;
        info.replaceChildren(bench, h, meta);
        const m = matesOf(r); if (m.length) info.append(el('p', 'hsv__w', say(`Adentro: ${m.join(', ')}`, `Inside: ${m.join(', ')}`)));
        info.append(foot);
      };
      return {
        paint(l) { list = l; const w = listBox.clientWidth - 8; if (!l.some((r) => r.token === state.selected)) { state.selected = l[0].token; syncJoinButton(); } W.set(l, (i) => ({ x: 0, y: i * 56, w, h: 54 }), l.length * 56); detail(); },
        select() { for (const [k, n] of W.nodes) n.classList.toggle('is-selected', k === state.selected); detail(); },
        show: (i) => W.show(i), wake: (y) => pitch.play(y), end: () => pitch.end()
      };
    },

    /** La lista con los lugares como fichas; la elegida se abre ahí mismo. */
    fichas(root) {
      const box = el('div', 'hsf'); root.append(box);
      const pitch = new Pitch(), H = 50, OPEN = 232;
      const W = new Window(box, (r, p) => {
        const n = el('div', 'hsr'), h = el('div', 'hsr__h'), k = full(r) ? 8 : r.players ? Math.max(1, Math.min(7, Math.round(r.players / r.maxPlayers * 8))) : 0, d = el('span', 'hsr__d');
        for (let i = 0; i < 8; i++) { const x = el('i', i < k ? 'f' : ''); x.style.setProperty('--n', i); d.append(x); }
        h.append(star(r), flag(r), title(r, 'hsr__n'), el('span', 'hs__km', km(r)), d, el('b', 'hs__n', `${r.players}/${r.maxPlayers}`));
        const end = el('span', 'hsr__e'); if (full(r)) end.append(...window.HX.roomButtons(r, 'hsb')); h.append(end); n.append(h);
        if (p.h > H) {
          const b = el('div', 'hsr__b'), f = el('div', 'hsr__i');
          f.append(el('h2', '', r.name), el('p', '', [left(r), km(r) && say(`a ${km(r)} de vos`, `${km(r)} away`)].filter(Boolean).join(', ')), buttons(r));
          b.append(pitch.el, f); n.append(b); previews(f, pitch); pitch.set(r).play(true);
        }
        return n;
      });
      let list = [];
      const lay = () => { const at = list.findIndex((r) => r.token === state.selected), w = box.clientWidth - 8; W.set(list, (i) => ({ x: 0, y: i * H + (at >= 0 && i > at ? OPEN : 0), w, h: H + (i === at ? OPEN : 0) }), list.length * H + (at >= 0 ? OPEN : 0)); return at; };
      let tm = 0;
      return {
        paint(l) { list = l; if (lay() < 0) pitch.play(false); },
        select() {
          box.classList.add('is-moving'); clearTimeout(tm); tm = setTimeout(() => box.classList.remove('is-moving'), 420);
          pitch.play(false); pitch.room = null; pitch.men.forEach((m) => pitch.put(m, 0.5, 1.25));
          for (const [k, n] of W.nodes) n.classList.toggle('is-selected', k === state.selected);
          const i = lay(); if (i >= 0) W.show(i);
        },
        show: (i) => W.show(i), wake: (y) => pitch.play(y && list.some((r) => r.token === state.selected)), end: () => { clearTimeout(tm); pitch.end(); }
      };
    },

    /** Vos en el medio y las salas alrededor, según la distancia. */
    radar(root) {
      const MAX = 60, far = (d) => 95 + Math.log(1 + (d == null ? 12000 : d) / 60) / Math.log(1 + 11000 / 60) * 560;
      const sea = el('div', 'hsq__sea'), nodes = new Map();
      sea.innerHTML = `<svg viewBox="-900 -900 1800 1800" aria-hidden="true"><path d="M-900 0H900"/>${[200, 1000, 4000, 11000].map((k) => `<circle r="${far(k) | 0}"/><text y="${-(far(k) | 0) - 9}">${k.toLocaleString('es-AR')} km</text>`).join('')}</svg>`;
      const me = el('span', 'hsq__me', (String(state.config.general.nickname || '').trim()[0] || 'H').toUpperCase()), ball = el('i', 'hsq__ball'), key = el('div', 'hsq__key'), zoom = el('div', 'hsq__z'), note = el('span');
      sea.append(me, ball);
      for (const [k, x] of [['open', say('Con lugar', 'Open')], ['almost', say('Casi llena', 'Almost full')], ['full', say('Llena', 'Full')]]) { const s = el('span'), i = el('i'); i.style.background = FILL_COLORS[k]; s.append(i, x); key.append(s); }
      key.append(note);
      const T = { x: 0, y: 0, k: 1 }, fit = () => Math.min(1, root.clientHeight / 940, root.clientWidth / 900), mv = () => { sea.style.transform = `translate(${T.x}px, ${T.y}px) scale(${T.k})`; };
      for (const [x, l, f] of [['+', say('Acercar', 'Zoom in'), 1.25], ['−', say('Alejar', 'Zoom out'), 0.8], [say('Centrar', 'Center'), say('Centrar', 'Center'), 0]]) { const b = el('button', '', x); b.type = 'button'; b.setAttribute('aria-label', l); b.addEventListener('click', () => { if (f) T.k = Math.min(2.2, Math.max(0.4, T.k * f)); else { T.x = T.y = 0; T.k = fit(); } mv(); }); zoom.append(b); }
      root.append(sea, key, zoom);
      root.addEventListener('wheel', (e) => { if (e.target.closest('.hsq__c')) return; e.preventDefault(); const b = root.getBoundingClientRect(), px = e.clientX - b.left - b.width / 2 - T.x, py = e.clientY - b.top - b.height / 2 - T.y, k = Math.min(2.2, Math.max(0.4, T.k * Math.exp(-e.deltaY * 0.0012))), f = k / T.k; T.x -= px * (f - 1); T.y -= py * (f - 1); T.k = k; mv(); }, { passive: false });
      let g = null;
      root.addEventListener('pointerdown', (e) => { if (e.target.closest('button, .hs, .hsq__c')) return; g = [e.clientX - T.x, e.clientY - T.y]; root.setPointerCapture(e.pointerId); root.classList.add('is-drag'); });
      root.addEventListener('pointermove', (e) => { if (g) { T.x = e.clientX - g[0]; T.y = e.clientY - g[1]; mv(); } });
      for (const n of ['pointerup', 'pointercancel']) root.addEventListener(n, () => { g = null; root.classList.remove('is-drag'); });
      let list = [], sg = '', at = [], card = null, pitch = null, first = true, csg = '';
      const solve = () => {
        at = list.map((r, i) => { const a = i * 2.399 + 0.6, s = Math.round(38 + Math.sqrt(r.players) * 8), q = far(r.distance); return { r, s, q, x: Math.cos(a) * q, y: Math.sin(a) * q }; });
        // Se corren hasta no pisarse, sin perder mucho su distancia.
        for (let k = 0; k < 140; k++) for (const a of at) {
          for (const b of at) { if (a === b) continue; const dx = a.x - b.x, dy = (a.y - b.y) * 0.86, d = Math.hypot(dx, dy) || 1, m = (a.s + b.s) / 2 + 46; if (d < m) { a.x += dx / d * (m - d) * 0.3; a.y += dy / d * (m - d) * 0.3; } }
          const h = Math.hypot(a.x, a.y) || 1, w = Math.max(a.s / 2 + 62, h + (a.q - h) * 0.12); a.x *= w / h; a.y *= w / h;
        }
      };
      const pick = () => {
        for (const [k, n] of nodes) n.classList.toggle('is-selected', k === state.selected);
        const a = at.find((x) => x.r.token === state.selected);
        if (!a) { if (card) { pitch.end(); card.remove(); card = pitch = null; csg = ''; } ball.style.transform = 'translate(36px, 0)'; return; }
        const e = 1 - (a.s / 2 + 12) / Math.hypot(a.x, a.y); ball.style.transform = `translate(${a.x * e}px, ${a.y * e}px)`;
        if (csg === a.r.token + sign(a.r)) return; csg = a.r.token + sign(a.r);
        if (!card) { card = el('div', 'hsq__c'); pitch = new Pitch(); card.append(pitch.el, el('div')); root.append(card); previews(card, pitch); }
        const b = card.lastChild; card.dataset.token = a.r.token;
        b.replaceChildren(el('h2', '', a.r.name), el('p', '', [left(a.r), km(a.r) && say(`a ${km(a.r)} de vos`, `${km(a.r)} away`)].filter(Boolean).join(', ')), buttons(a.r));
        pitch.set(a.r).play(true);
      };
      return {
        paint(l) {
          const busy = l.filter((r) => r.players); list = (busy.length ? busy : l).slice().sort((a, b) => (a.distance == null ? 1e6 : a.distance) - (b.distance == null ? 1e6 : b.distance)).slice(0, MAX);
          note.textContent = l.length > list.length ? say(`Las ${list.length} más cercanas con gente`, `The ${list.length} closest with players`) : '';
          const s = list.map((r) => `${r.token}:${r.players}`).join();
          if (s !== sg) {
            sg = s; solve(); const keep = new Set();
            for (const a of at) {
              const r = a.r; keep.add(r.token); let n = nodes.get(r.token);
              if (!n) { n = el('button', 'hs hsq__r'); n.type = 'button'; n.dataset.token = r.token; n.append(el('b'), el('em')); n.style.transform = 'scale(0)'; sea.append(n); nodes.set(r.token, n); void n.offsetWidth; }
              n.classList.toggle('is-small', r.players < 5); n.firstChild.textContent = r.players; n.lastChild.textContent = r.name; n.setAttribute('aria-label', `${r.name}, ${r.players}/${r.maxPlayers}`);
              n.style.cssText = `--s:${a.s}px;--c:${FILL_COLORS[roomFill(r)]};--o:${r.players / r.maxPlayers * 100}%;--w:${first ? a.q * 0.35 | 0 : 0}ms;transform:translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`;
            }
            for (const [k, n] of nodes) if (!keep.has(k)) { nodes.delete(k); n.style.opacity = '0'; setTimeout(() => n.remove(), 260); }
          }
          if (first) { first = false; T.k = fit(); mv(); }
          pick();
        },
        select: pick, show() {}, wake: (y) => pitch && pitch.play(y), end: () => pitch && pitch.end()
      };
    },

    /** Cada sala, su canchita. La primera es la que te conviene ahora. */
    carteles(root) {
      const box = el('div', 'hsf hsc'); root.append(box);
      const pitch = new Pitch(); let hot = null, best = '';
      const cool = () => { if (!hot) return; pitch.play(false); pitch.el.remove(); hot.querySelector('.hsp').hidden = false; hot = null; };
      const warm = (n, r) => { if (hot === n) return; cool(); hot = n; const ph = n.querySelector('.hsp'); ph.hidden = true; ph.after(pitch.el); pitch.el.style.setProperty('--d', n._d + 'px'); pitch.room = null; pitch.set(r, true).play(true); };
      const W = new Window(box, (r, p) => {
        const big = r.token === best, n = el('div', `hsk${big ? ' is-big' : ''}`), h = p.h - 78, ph = el('div', 'hsp'), f = el('div', 'hsk__f'), m = el('span', 'hsk__m');
        n._d = big ? 32 : 18; ph.innerHTML = photo(r, Math.round(p.w), h, n._d);
        m.append(flag(r), el('span', '', km(r)), el('b', 'hs__n', `${r.players}/${r.maxPlayers}`)); f.append(title(r, 'hsk__n'), m);
        n.append(ph, star(r), buttons(r), f); if (big) n.append(el('b', 'hsk__tag', say('Para jugar ya', 'Play now')));
        n.addEventListener('pointerenter', () => warm(n, r)); n.addEventListener('pointerleave', () => { if (!big) cool(); });
        previews(n.querySelector('.hs__btns'), pitch);
        return n;
      });
      return {
        paint(l) {
          const G = 14, w0 = box.clientWidth - 8, per = Math.max(1, Math.floor((w0 + G) / (250 + G))), w = (w0 - G * (per - 1)) / per, h = 204;
          // La que más conviene: con gente, con lugar, sin clave y cerca.
          const top = per >= 3 && l.length > 4 && !$('#roomSearch').value.trim() ? l.filter((r) => !full(r) && !r.password && r.players > 1).sort((a, b) => b.players / ((b.distance || 0) + 300) - a.players / ((a.distance || 0) + 300))[0] : null;
          best = top ? top.token : ''; const list = top ? [top, ...l.filter((r) => r !== top)] : l, m = 2 * (per - 2);
          const place = (i) => {
            if (!top) return { x: (i % per) * (w + G), y: Math.floor(i / per) * (h + G), w, h };
            if (!i) return { x: 0, y: 0, w: w * 2 + G, h: h * 2 + G };
            let k = i - 1, c, r; if (k < m) { c = 2 + k % (per - 2); r = Math.floor(k / (per - 2)); } else { k -= m; c = k % per; r = 2 + Math.floor(k / per); }
            return { x: c * (w + G), y: r * (h + G), w, h };
          };
          const last = place(list.length - 1); if (hot && !hot.isConnected) hot = null;
          W.set(list, place, Math.max(last.y + last.h, top ? h * 2 + G : 0));
          if (hot && !hot.isConnected) { pitch.play(false); hot = null; }
          if (!hot && top) { const n = W.nodes.get(top.token); if (n) warm(n, top); }
        },
        select() { for (const [k, n] of W.nodes) n.classList.toggle('is-selected', k === state.selected); },
        show: (i) => W.show(i), wake: (y) => pitch.play(y && !!hot), end: () => pitch.end()
      };
    }
  };

  /* ── Encendido ── */
  const V = { name: '', view: null, root: null };
  function leave() { if (!V.view) return; V.view.end(); V.root.remove(); V.view = V.root = null; V.name = ''; }
  function paint(name, container, rows, list) {
    const h = Math.max(120, container.clientHeight - 8);
    if (V.name !== name) {
      leave(); V.root = el('div', `hsx hsx--${name}`); rows.className = 'hsxbox'; rows.style.height = `${h}px`; rows.replaceChildren(V.root); container.scrollTop = 0;
      V.view = MAKE[name](V.root); V.name = name;
    } else if (rows.firstChild !== V.root) { rows.className = 'hsxbox'; rows.replaceChildren(V.root); }
    rows.style.height = `${h}px`;
    V.view.paint(list);
  }
  const select = () => { if (V.view) V.view.select(); };
  /** Con la cancha a la vista no corre nada de acá. */
  const wake = (yes) => { if (V.view) V.view.wake(yes); };

  function bind() {
    const list = document.getElementById('roomList');
    const at = (e) => { const n = e.target.closest('[data-token]'); return n && n.closest('.hsx') ? n : null; };
    list.addEventListener('click', (e) => {
      const n = at(e); if (!n) return;
      if (e.target.closest('[data-fav]')) { e.stopPropagation(); toggleFavorite(n.dataset.token); return; }
      if (e.target.closest('button:not(.hs)') || n.classList.contains('hsq__c') || n.classList.contains('hs__btns') || e.target.closest('.hsr__b')) return;
      // En Fichas, tocar la abierta la cierra.
      selectRoom(V.name === 'fichas' && state.selected === n.dataset.token ? null : n.dataset.token);
    });
    list.addEventListener('dblclick', (e) => { const n = at(e); if (n && !e.target.closest('button:not(.hs)') && !n.classList.contains('hsq__c')) joinRoom(n.dataset.token); });
    document.addEventListener('keydown', (e) => {
      if (!V.view || V.name === 'radar' || e.ctrlKey || e.altKey || e.metaKey || state.view !== 'play' || state.stage === 'game' || window.HX.holding) return;
      if (!/^(ArrowUp|ArrowDown|Enter)$/.test(e.key) || e.target.closest('button, input:not(#roomSearch), select, textarea, [role="dialog"], .modal, .hxpop')) return;
      const l = roomView, i = l.findIndex((r) => r.token === state.selected);
      if (e.key === 'Enter') { if (i >= 0) { e.preventDefault(); joinRoom(l[i].token); } return; }
      if (V.name === 'carteles') return;
      e.preventDefault(); const k = Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      if (k !== i && l[k]) { selectRoom(l[k].token); V.view.show(k); }
    });
  }

  /* ── El botón «Vista» de la barra ── */
  const ICON = {
    list: 'M8 6.500h12M8 12h12M8 17.500h12M4 6.500h.01M4 12h.01M4 17.500h.01', vista: 'M4 5h6M4 9.500h6M4 14h6M4 18.500h6M13.500 5h7v13.500h-7Z', fichas: 'M4 7h6M4 17h6M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM15 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
    radar: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Z', carteles: 'M3.500 5h17v14h-17ZM12 5v14M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
    cards: 'M4 4h6.500v6.500H4ZM13.500 4H20v6.500h-6.500ZM4 13.500h6.500V20H4ZM13.500 13.500H20V20h-6.500Z', bars: 'M4 6.500h14M4 12h9M4 17.500h16', board: 'M4 4h4v16H4ZM10 4h4v11h-4ZM16 4h4v7h-4Z', map: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM3.500 12h17M12 3.500c4.500 5 4.500 12 0 17M12 3.500c-4.500 5-4.500 12 0 17'
  };
  function menu(bar, before) {
    const HX = window.HX, b = HX.btn('hxfilter hxview', say('Vista', 'View'), ICON.list, 18), pop = el('div', 'hxpop hxviews'); pop.hidden = true; b.setAttribute('aria-expanded', 'false');
    const NAMES = [['list', say('Lista', 'List'), say('La de siempre', 'The usual one')], ['vista', say('Con vista', 'With preview'), say('La elegida, en grande', 'The selected one, big')], ['fichas', say('Fichas', 'Discs'), say('Se abre en el lugar', 'Opens in place')], ['radar', 'Radar', say('Por distancia', 'By distance')], ['carteles', say('Carteles', 'Posters'), say('Cada una su cancha', 'A pitch for each')], ['cards', say('Tarjetas', 'Cards')], ['bars', say('Barras', 'Bars')], ['board', say('Tablero', 'Board')], ['map', say('Mapa', 'Map')]];
    const sync = () => { const v = roomViewName(); for (const x of pop.querySelectorAll('[data-view]')) { x.classList.toggle('is-on', x.dataset.view === v); x.setAttribute('aria-pressed', String(x.dataset.view === v)); } b.firstChild.firstChild.setAttribute('d', ICON[v] || ICON.list); };
    const shut = () => { pop.hidden = true; b.classList.remove('is-on'); b.setAttribute('aria-expanded', 'false'); };
    const more = el('div', 'hxviews__m');
    for (const [k, name, tip] of NAMES) {
      const o = el('button', 'hxviews__o'); o.type = 'button'; o.dataset.view = k; o.append(HX.svg(ICON[k], tip ? 20 : 17)); const tx = el('span'); tx.append(el('b', '', name)); if (tip) tx.append(el('small', '', tip)); o.append(tx);
      o.addEventListener('click', () => { setRoomView(k); sync(); shut(); b.focus(); }); (tip ? pop : more).append(o);
    }
    pop.append(more);
    b.addEventListener('click', () => { const o = pop.hidden; if (o) sync(); pop.hidden = !o; b.classList.toggle('is-on', o); b.setAttribute('aria-expanded', String(o)); });
    document.addEventListener('mousedown', (e) => { if (!pop.hidden && !e.target.closest('.hxviews, .hxview')) shut(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { shut(); e.stopPropagation(); } }, true);
    bar.insertBefore(b, before); bar.append(pop); sync(); bind();
  }

  window.HXSalas = { has: (v) => NEW.includes(v), paint, leave, select, wake, menu, get view() { return V.name; } };
})();
