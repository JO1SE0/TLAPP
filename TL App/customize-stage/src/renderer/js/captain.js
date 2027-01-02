/*
 * Panel del admin. Todo se firma en el proceso principal (main/admin.js); acá sólo se pide y se
 * muestra. Los nombres y textos que vienen de otras apps van siempre como texto, nunca como HTML.
 *
 * Consumo: los datos se piden al abrir; después, cada 30 s se mira quién está en línea, y sólo si
 * cambió algo se vuelve a armar la pantalla. Jugando o con la ventana escondida no pide nada.
 */
(function () {
  'use strict';

  /** el('p', 'clase', hijos…): un hijo puede ser texto, un nodo o nada. */
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k); return e; };
  const btn = (label, cls, fn, title) => { const b = el('button', `btn ${cls || ''}`, label); b.type = 'button'; if (title) b.title = title; b.disabled = busy; b.addEventListener('click', fn); return b; };
  const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; };
  const cmp = (a, b) => {
    const p = (v) => String(v || '0').split('.').map((x) => parseInt(x, 10) || 0), x = p(a), y = p(b);
    for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
    return 0;
  };
  const DAY = 86400000;
  const ago = (ms) => {
    if (!ms) return 'nunca';
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 90) return 'recién';
    if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
    const d = Math.round(s / 86400); return d === 1 ? 'hace 1 día' : `hace ${d} días`;
  };
  const when = (ms) => new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const fmtDur = (mins) => {
    let m = Math.max(0, Math.round(mins)); const out = [];
    for (const [size, one, many] of [[10080, 'semana', 'semanas'], [1440, 'día', 'días'], [60, 'hora', 'horas'], [1, 'minuto', 'minutos']]) { const n = Math.floor(m / size); m -= n * size; if (n) out.push(plural(n, one, many)); }
    return out.slice(0, 3).join(', ') || '0 minutos';
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  };
  const readJson = (k, d) => { try { return JSON.parse(store.get(k, '')) || d; } catch (e) { return d; } };
  const readKnown = () => new Set(readJson('tl_cap_known', []));

  const SECTIONS = [
    ['inicio', 'Inicio', '<path d="M4 11.500 12 4l8 7.500V20h-5.500v-5h-5v5H4Z"/>'],
    ['usuarios', 'Usuarios', '<circle cx="9" cy="8.500" r="3.500"/><path d="M3 19.500c0-3.500 2.700-5.500 6-5.500s6 2 6 5.500M16 5.300a3.500 3.500 0 0 1 0 6.400M18 14.500c2 .8 3 2.500 3 5"/>'],
    ['rendimiento', 'Rendimiento', '<path d="M3 12h4l2.500-6.500 4.500 13 2.500-6.500H21"/>'],
    ['claves', 'Claves', '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.500-8.500M16 7l3 3"/>'],
    ['avisos', 'Avisos', '<path d="M4 10v4h3.500l6.500 4.500v-13L7.500 10ZM17.500 9a4.500 4.500 0 0 1 0 6"/>'],
    ['seguridad', 'Seguridad', '<path d="M12 3.500 5 6v5.500c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6Z"/>'],
    ['historial', 'Historial', '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>']
  ];
  const CATS = { crash: 'Se cerró la app', fail: 'Función que falló', bug: 'Bug', net: 'Conexión', tamper: 'Intento de crackeo' };
  const LOW_FPS = 250;
  const TRIAL_MAX = 30 * 1440;

  let box = null, main = null, nav = null, card = null; // el panel, su contenido, el menú y la ficha
  let data = null, stats = null, sec = null; // plantel y lista · uso, FPS y errores · entradas
  let tab = 'inicio', person = null, personData = null, busy = false, timer = 0, seen = '', back = null;
  let query = '', filter = 'Todos', perf = 'Errores', brief = null;
  let kind = 'prueba', dur = { w: 0, d: 0, h: 2, m: 0 }, newName = '';

  /* ── Datos ─────────────────────────────────────────────── */
  const members = () => (data && data.members) || [];
  const latest = () => members().reduce((best, m) => (m.version && cmp(m.version, best) > 0 ? m.version : best), '');
  const isOld = (m) => !!(m.version && latest() && cmp(m.version, latest()) < 0);
  const daysOf = (name) => ((stats && stats.people) || {})[name] || [];
  const fpsOf = (list) => { const ok = list.filter((d) => d.fn); const n = ok.reduce((s, d) => s + d.fn, 0); return n ? Math.round(ok.reduce((s, d) => s + d.fs, 0) / n) : 0; };
  const week = (name) => { const min = dayKey(6); return daysOf(name).filter((d) => d.k >= min); };
  function dayKey(back2) { const d = new Date(Date.now() - (back2 || 0) * DAY); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
  const logins = (name) => { const p = sec && (sec.people || []).find((x) => x.name === name); return p ? p.list : []; };
  /** Cuatro letras que identifican a una PC o a una conexión, siempre iguales. */
  const tag = (h) => (h ? h.slice(0, 4).toUpperCase() : '');
  const country = (c) => { try { return c ? new Intl.DisplayNames(['es'], { type: 'region' }).of(c) : ''; } catch (e) { return c || ''; } };
  const windows = (o) => { const m = /(\d+)\.\d+\.(\d+)/.exec(o || ''); return m ? `Windows ${m[1] === '10' && Number(m[2]) >= 22000 ? '11' : m[1]}` : (o || ''); };

  async function load() {
    try { data = await window.tvm.admin.get(); } catch (e) { toast(e.message || String(e), true); return; }
    if (!data || !box) return;
    if (!brief) makeBrief();
    refresh();
  }
  /** Lo pesado (uso, errores, entradas) se pide una vez por apertura; el proceso principal lo guarda un rato. */
  async function loadMore() {
    const [a, b] = await Promise.all([window.tvm.admin.stats().catch(() => ({ people: {}, failed: true })), window.tvm.admin.security().catch((e) => ({ error: e.message || String(e), people: [], warnings: [], bannedPcs: [] }))]);
    stats = a; sec = b;
    if (box) paint();
  }
  function makeBrief() {
    const last = Number(store.get('tl_cap_seen', '0')) || 0, known = readKnown(), entered = members().filter((m) => m.lastSeen > 0).map((m) => m.name);
    brief = { since: last, fresh: known.size ? entered.filter((n) => !known.has(n)) : [], came: last ? members().filter((m) => m.lastSeen > last && !m.self).length : 0 };
    store.set('tl_cap_seen', String(Date.now())); store.set('tl_cap_known', JSON.stringify(entered));
  }
  async function act(action) {
    if (busy) return null;
    busy = true; paint();
    let r = null;
    try {
      r = await window.tvm.admin.do(action);
      data = { doc: r.doc, members: r.members, alerts: r.alerts || [], attempts: r.attempts || [], trials: r.trials || [], undo: r.undo || null, version: data ? data.version : '' };
    } catch (e) { toast(e.message || String(e), true); }
    busy = false; paint();
    return r;
  }
  const actSay = async (action, text) => { const r = await act(action); if (r) toast(text); return r; };

  /* ── Ventanitas ────────────────────────────────────────── */
  let toastT = 0;
  function toast(text, bad) {
    if (!box) return;
    let n = box.querySelector('.toast'); if (!n) { n = el('div', 'toast'); n.setAttribute('role', 'status'); box.append(n); }
    n.textContent = text; n.classList.toggle('is-bad', !!bad); n.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { n.hidden = true; }, bad ? 6500 : 3500);
  }
  function dialog(kids, done) {
    const veil = el('div', 'veil'), c = el('div', 'dlg', kids); c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true');
    veil.done = (v) => { veil.remove(); done(v); };
    veil.addEventListener('mousedown', (e) => { if (e.target === veil) veil.done(null); });
    veil.append(c); box.append(veil);
    const f = c.querySelector('input, .btn.p'); if (f) setTimeout(() => f.focus(), 30);
    return veil;
  }
  /** Lo importante se confirma escribiendo una palabra. */
  function typed(message, word) {
    return new Promise((resolve) => {
      const input = el('input', 'inp'), ok = btn('Confirmar', 'p', () => d.done(true)); input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', `Escribí ${word}`); ok.disabled = true;
      input.addEventListener('input', () => { ok.disabled = input.value.trim().toUpperCase() !== word; });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !ok.disabled) d.done(true); });
      const d = dialog([el('b', 'dlg__t', message), el('p', 'sub', 'Para confirmar escribí ', el('b', null, word)), input, el('div', 'acc', ok, btn('Cancelar', '', () => d.done(false)))], (v) => resolve(!!v));
    });
  }
  function showKey(k) {
    const code = el('code', 'key', k.key), copy = btn('Copiar clave', 'p', () => { navigator.clipboard.writeText(k.key).then(() => { copy.textContent = 'Copiada'; }, () => { getSelection().selectAllChildren(code); }); }); copy.disabled = false;
    const d = dialog([el('b', 'dlg__t', `Clave de ${k.name}`), el('p', 'sub', k.minutes ? `Dura ${fmtDur(k.minutes)} desde que la use. ` : 'No vence. ', 'Se muestra una sola vez: pasásela por privado.'), code, el('div', 'acc', copy, btn('Listo', '', () => d.done()))], () => {});
    d.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  }
  function kick(m) {
    const why = el('input', 'inp'); why.placeholder = 'Motivo (opcional, lo ve esa persona)'; why.maxLength = 120;
    const go = (mode, text) => () => { d.done(); actSay({ type: 'kick', name: m.name, mode, why: why.value.trim() }, text); };
    const room = btn('Sacar de la sala', 'p', go('room', `Sacaste a ${m.name} de la sala.`)); room.disabled = !m.room;
    const d = dialog([el('b', 'dlg__t', `¿Sacar a ${m.name}?`), el('p', 'sub', m.room ? `Está en «${m.room}». ` : 'No está en ninguna sala. ', 'Conserva su clave: puede volver a entrar cuando quiera.'), why, el('div', 'acc', room, btn('Cerrarle la app', '', go('app', `Le cerraste la app a ${m.name}.`)), btn('Cancelar', '', () => d.done()))], () => {});
  }
  async function newKey(name) {
    if (!await typed(`¿Cambiar la clave de ${name}? La de ahora deja de funcionar.`, 'CLAVE')) return;
    const r = await act({ type: 'changeKey', name }); if (r && r.extra) showKey(r.extra);
  }
  async function removeUser(name) {
    if (!await typed(`¿Quitarle el acceso a ${name}? No va a poder usar la app.`, 'QUITAR')) return;
    if (await actSay({ type: 'removeUser', name }, `Le quitaste el acceso a ${name}.`)) closeCard();
  }
  async function banPc(name, h) {
    if (await typed(`¿Vetar la PC ${tag(h)} de ${name}? Desde esa computadora no se entra con ninguna clave, aunque reinstalen.`, 'VETAR') && await actSay({ type: 'banPc', name, pc: h }, `PC ${tag(h)} vetada.`)) loadMore();
  }
  const goRoom = (m, cls) => btn('Ir a la sala', cls || 's', () => { if (window.TLGoToRoom) { window.TLGoToRoom(m); close(); } });

  /* ── Piezas ────────────────────────────────────────────── */
  const face = (m) => el('span', `av ${m.online ? 'on' : 'off'}`, m.name.trim().slice(0, 2) || '?');
  const pan = (title, ...kids) => el('section', 'pan', title && el('h2', null, title), kids);
  const head = (title, ...right) => el('header', 'cab', el('h1', 'adm__t', title), right.length ? el('div', 'der', right) : null);
  const seg = (list, on, fn) => el('div', 'fil', list.map((x) => { const [id, label] = Array.isArray(x) ? x : [x, x], b = el('button', '', label); b.type = 'button'; b.setAttribute('aria-pressed', String(id === on)); b.addEventListener('click', () => fn(id)); return b; }));
  const line = (tone, title, text, ...acts) => el('li', null, el('span', `pt ${tone}`), el('div', null, el('b', null, title), text ? el('p', 'sub2', text) : null), el('div', 'acc', acts));
  const list = (items, empty) => el('ul', 'res', items.length ? items : line('ok', empty));
  const bar = (pct) => { const i = el('i'); i.style.width = `${Math.max(0, Math.min(100, pct))}%`; return el('span', 'barra', i); };
  const where = (m) => (m.online ? (m.room ? `En «${m.room}»` : 'En el menú') : m.lastSeen ? `Entró ${ago(m.lastSeen)}` : 'Nunca entró');
  function chart(values, cls) {
    if (values.filter(Boolean).length < 2) return el('span', 'sub2', 'Faltan datos');
    const v = values.filter(Boolean), a = Math.min(...v), b = Math.max(...v), s = icon(''); s.setAttribute('viewBox', '0 0 88 26'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('class', cls || 'spark');
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); l.setAttribute('points', v.map((x, i) => `${(i * 88 / (v.length - 1)).toFixed(1)},${(23 - (x - a) / ((b - a) || 1) * 20).toFixed(1)}`).join(' ')); s.append(l);
    return s;
  }
  const waiting = (what) => el('p', 'sub', what || 'Buscando los datos…');

  /* ── Lo pendiente ──────────────────────────────────────── */
  function pendings() {
    const out = [];
    for (const al of data.alerts || []) out.push(line('mal', `La clave de ${al.name} se usó desde otra PC`, `Pasó ${ago(al.at)}. Quedó bloqueada en las dos.`,
      btn('Resolver', 's p', () => {
        const d = dialog([el('b', 'dlg__t', `Clave de ${al.name}`), el('p', 'sub', '¿Qué pasó?'), el('div', 'ops',
          btn('Se la usaron sin permiso', '', () => { d.done(); actSay({ type: 'resetDevice', name: al.name, banDevice: al.device }, `${al.name} recuperó su clave y la otra PC quedó vetada.`); }),
          btn('Es la misma persona, cambió de PC', '', () => { d.done(); actSay({ type: 'resetDevice', name: al.name }, `PC de ${al.name} liberada.`); }),
          btn('La compartió: darle una clave nueva', '', () => { d.done(); newKey(al.name); }),
          btn('Descartar la alerta', 'r', () => { d.done(); act({ type: 'dismissAlert', name: al.name }); }))], () => {});
      })));
    const tries = (data.attempts || []).reduce((s, a) => s + a.n, 0);
    if (tries) out.push(line('', plural(tries, 'intento con clave incorrecta', 'intentos con claves incorrectas'), `Desde ${plural(data.attempts.length, 'PC', 'PCs')}, el último ${ago(data.attempts[0].at)}. Puede ser alguien que la escribió mal.`,
      btn('Limpiar', 's', async () => { try { await window.tvm.admin.clearAttempts(); data.attempts = []; paint(); } catch (e) { toast(e.message || String(e), true); } })));
    for (const w of (sec && sec.warnings) || []) out.push(line(w.level === 3 ? 'mal' : '', w.text, '', btn('Ver ficha', 's', () => openCard(w.name))));
    for (const m of members()) {
      const d = daysOf(m.name).filter((x) => x.fn), now = fpsOf(d.slice(-3)), old = fpsOf(d.slice(-14, -3));
      if (d.length > 5 && now && old && now < old * .75) out.push(line('', `A ${m.name} le bajaron los FPS`, `De ${old} a ${now} en los últimos días.`, btn('Ver ficha', 's', () => openCard(m.name))));
    }
    const old = members().filter(isOld);
    if (old.length) out.push(line('', plural(old.length, 'persona con versión vieja', 'personas con versión vieja'), old.map((m) => `${m.name} (${m.version})`).join(', '), btn('Ver', 's', () => { filter = 'Versión vieja'; go('usuarios'); })));
    for (const t of data.trials || []) if (t.end > Date.now() && t.end - Date.now() < DAY) out.push(line('', `La prueba de ${t.name} vence pronto`, `Le quedan ${fmtDur((t.end - Date.now()) / 60000)}.`, btn('+1 día', 's', () => addTime(t, 1440))));
    return out;
  }

  /* ── Pantallas ─────────────────────────────────────────── */
  const VIEW = {
    inicio() {
      const on = members().filter((m) => m.online), rooms = new Map();
      for (const m of on) { const k = m.room || ''; rooms.set(k, [...(rooms.get(k) || []), m]); }
      const text = !brief.since ? 'Es la primera vez que abrís el panel.' : `Desde tu última visita, ${ago(brief.since)}, ${brief.came === 1 ? 'entró 1 persona' : `entraron ${brief.came} personas`}.${brief.fresh.length ? ` Por primera vez: ${brief.fresh.join(', ')}.` : ''}`;
      const hero = el('section', 'hero', el('p', 'num', String(on.length)), el('div', null, el('h2', null, `en línea ahora, de ${members().length}`), el('p', 'sub', text),
        el('div', 'salas', [...rooms].sort((a, b) => (b[0] ? 1 : 0) - (a[0] ? 1 : 0)).map(([room, who]) => el('div', 'sala', el('span', 'fs', who.slice(0, 5).map(face)), el('div', null, el('b', null, room || 'En el menú'), el('span', 'sub2', who.map((m) => m.name).join(', '))), room && who.some((m) => !m.self) ? goRoom(who.find((m) => !m.self)) : null)))));
      const days = Array.from({ length: 21 }, (_, i) => { const k = dayKey(20 - i); return { k, n: members().filter((m) => daysOf(m.name).some((d) => d.k === k)).length }; }), top = Math.max(1, ...days.map((d) => d.n));
      const bars = el('div', 'bars', days.map((d) => { const i = el('i'), c = el('div', null, i); i.style.height = `${d.n / top * 100}%`; c.style.setProperty('--h', `${d.n / top * 100}%`); c.dataset.n = `${d.k.slice(6)}/${d.k.slice(4, 6)}: ${d.n}`; c.tabIndex = 0; c.setAttribute('aria-label', c.dataset.n); return c; }));
      const all = members().flatMap((m) => week(m.name)), errs = all.reduce((s, d) => s + Object.values(d.e).reduce((x, e) => x + e.c, 0), 0);
      const fact = (v, l) => el('div', null, el('b', null, v), el('span', 'sub2', l));
      return [hero, el('div', 'dos', pan('Personas por día', stats ? [el('p', 'sub', 'Las últimas tres semanas.'), bars, el('div', 'eje', el('span', null, 'hace 3 semanas'), el('span', null, 'hoy')),
        el('div', 'lin3', fact(String(fpsOf(all) || '—'), 'FPS promedio de la semana'), fact(String(errs), 'errores esta semana'), fact(`${members().filter((m) => m.version && !isOld(m)).length} de ${members().length}`, `con la última versión${latest() ? `, ${latest()}` : ''}`))] : waiting()),
        pan('Para resolver', list(pendings(), 'Todo en orden')))];
    },
    usuarios() {
      const F = { Todos: () => true, 'En línea': (m) => m.online, 'Versión vieja': isOld, Dormidos: (m) => !m.self && !m.online && Date.now() - (m.lastSeen || 0) > 14 * DAY, Invitados: (m) => m.soc || m.ext, 'De prueba': (m) => m.trial };
      const inp = el('input', 'inp bus'); inp.type = 'search'; inp.placeholder = 'Nombre, PC, IP o sala'; inp.setAttribute('aria-label', 'Buscar usuarios'); inp.value = query; inp.id = 'admBus';
      const rows = members().map((m) => {
        const l = logins(m.name), e = l[0], f = fpsOf(week(m.name)), b = el('button', 'fila fu', face(m),
          el('span', 'nom', el('b', null, m.name), m.self && el('em', 'tag', 'Vos'), m.trial && el('em', 'tag', 'Prueba'), (m.soc || m.ext) && el('em', 'tag', 'Invitado')), el('span', 'sub', where(m)),
          el('span', 'sub', e ? [e.h ? `PC ${tag(e.h)}` : '', e.i].filter(Boolean).join(' · ') : sec ? 'Sin entradas' : '…'), el('span', isOld(m) ? 'vieja' : 'sub', m.version || '—'), el('b', f && f < LOW_FPS ? 'baja' : '', f ? String(f) : '—'));
        b.type = 'button'; b.addEventListener('click', () => openCard(m.name));
        b.find = [m.name, m.room, m.version, ...l.flatMap((x) => [tag(x.h), tag(x.f), x.i, country(x.c)])].join(' ').toLowerCase(); b.show = F[filter](m);
        return b;
      });
      const none = el('p', 'sub vac', 'Nadie coincide con la búsqueda.');
      // Buscar sólo esconde filas: no se vuelve a armar nada.
      const apply = () => { const q = query.trim().toLowerCase(); let n = 0; for (const r of rows) { const ok = r.show && (!q || r.find.includes(q)); r.hidden = !ok; n += ok; } none.hidden = n > 0; };
      inp.addEventListener('input', () => { query = inp.value; apply(); }); apply();
      return [head('Usuarios', inp, btn('Agregar persona', 'p', () => { kind = 'permanente'; go('claves'); })), el('div', 'sobre', seg(Object.keys(F), filter, (x) => { filter = x; paint(); })),
        el('section', 'pan tab', el('div', 'fila fu cabf', el('span'), el('span', null, 'Persona'), el('span', null, 'Dónde está'), el('span', null, 'PC e IP'), el('span', null, 'Versión'), el('span', null, 'FPS')), rows, none)];
    },
    rendimiento() {
      let c;
      if (!stats) c = pan('', waiting());
      else if (perf === 'Errores') {
        const fixed = readJson('tl_cap_fixed', {}), all = new Map();
        for (const m of members()) for (const d of daysOf(m.name)) for (const [code, e] of Object.entries(d.e)) { const x = all.get(code) || { ...e, code, c: 0, l: 0, who: new Map() }; x.c += e.c; x.who.set(m.name, (x.who.get(m.name) || 0) + e.c); if (e.l >= x.l) { x.l = e.l; x.v = e.v; x.w = e.w; } all.set(code, x); }
        const rows = [...all.values()].map((e) => ({ ...e, ok: fixed[e.code] >= e.l })).sort((a, b) => a.ok - b.ok || b.c - a.c).slice(0, 60).map((e) => el('div', `fila ferr${e.ok ? ' is-ok' : ''}`, el('b', null, String(e.c)), el('div', null, el('b', null, e.t), el('em', 'tag', CATS[e.g] || 'Error'), el('span', 'sub2', `Estaba ${e.w}. Le pasó a ${[...e.who].map(([n, x]) => `${n} (${x})`).join(', ')}. Último ${ago(e.l)}, versión ${e.v}.`)),
          btn(e.ok ? 'Reabrir' : 'Marcar arreglado', 's', () => { if (e.ok) delete fixed[e.code]; else fixed[e.code] = e.l; store.set('tl_cap_fixed', JSON.stringify(fixed)); paint(); })));
        c = el('section', 'pan tab', rows.length ? rows : el('p', 'sub vac', 'Ningún error en las últimas tres semanas.'));
      } else if (perf === 'FPS') {
        const l = members().map((m) => ({ m, f: fpsOf(week(m.name)), g: (daysOf(m.name).slice(-1)[0] || {}).gpu })).filter((x) => x.f).sort((a, b) => a.f - b.f), top = Math.max(1, ...l.map((x) => x.f));
        c = el('section', 'pan tab', l.length ? l.map(({ m, f, g }) => { const b = el('button', 'fila ffps', face(m), el('b', null, m.name), bar(f / top * 100), el('span', null, el('b', f < LOW_FPS ? 'baja' : '', String(f)), el('span', 'sub2', g || ''))); b.type = 'button'; b.addEventListener('click', () => openCard(m.name)); return b; }) : el('p', 'sub vac', 'Todavía no hay FPS de esta semana.'));
      } else {
        const use = new Map(); for (const m of members()) { const mine = new Set(); for (const d of week(m.name)) for (const f of Object.keys(d.u)) mine.add(f); for (const f of mine) use.set(f, (use.get(f) || 0) + 1); }
        const l = [...use].sort((a, b) => b[1] - a[1]);
        c = el('section', 'pan tab', l.length ? l.map(([f, n]) => el('div', 'fila ffun', el('b', null, f), bar(n / members().length * 100), el('span', 'sub', `${n} de ${members().length}`))) : el('p', 'sub vac', 'Nadie usó funciones esta semana.'));
      }
      return [head('Rendimiento'), el('div', 'sobre', seg(['Errores', 'FPS', 'Funciones'], perf, (x) => { perf = x; paint(); })), c];
    },
    claves() {
      const mins = () => dur.w * 10080 + dur.d * 1440 + dur.h * 60 + dur.m, trial = kind === 'prueba';
      const name = el('input', 'inp'); name.placeholder = trial ? 'Nombre (si lo dejás vacío se pone solo)' : 'Nombre de la persona'; name.maxLength = 30; name.value = newName; name.id = 'admNom'; name.setAttribute('aria-label', 'Nombre'); name.addEventListener('input', () => { newName = name.value; });
      const total = el('b', null, ''), err = el('p', 'sub2 baja', ''), nums = {}, quick = el('div', 'fil');
      const PRE = [['30 min', 30], ['2 horas', 120], ['1 día', 1440], ['3 días', 4320], ['1 semana', 10080]];
      const show = () => { for (const k in nums) nums[k].textContent = String(dur[k]); total.textContent = fmtDur(mins()); err.textContent = mins() < 5 ? 'Tiene que durar al menos 5 minutos.' : mins() > TRIAL_MAX ? 'El máximo es 30 días.' : ''; gen.disabled = busy || (trial && !!err.textContent); [...quick.children].forEach((b, i) => b.setAttribute('aria-pressed', String(PRE[i][1] === mins()))); };
      const make = async (e) => {
        e.preventDefault(); if (busy) return;
        let n = newName.trim(); if (!n && trial) n = `Prueba ${1000 + Math.floor(Math.random() * 9000)}`; if (!n) { name.focus(); toast('Escribí el nombre de la persona.', true); return; }
        const like = similar(n);
        if (like.length && !await new Promise((ok) => { const d = dialog([el('b', 'dlg__t', `Se parece a ${like.join(', ')}`), el('p', 'sub', `¿Generar una clave para «${n}» igual?`), el('div', 'acc', btn('Generar igual', 'p', () => d.done(true)), btn('Cancelar', '', () => d.done(false)))], ok); })) return;
        const r = await act(trial ? { type: 'addTrial', name: n, minutes: mins() } : { type: 'addUser', name: n });
        if (r && r.extra) { newName = ''; paint(); showKey(r.extra); }
      };
      const gen = el('button', 'btn p', trial ? 'Generar clave de prueba' : 'Generar clave permanente'); gen.type = 'submit';
      for (const [l, m] of PRE) { const b = el('button', '', l); b.type = 'button'; b.addEventListener('click', () => { dur = { w: Math.floor(m / 10080), d: Math.floor(m % 10080 / 1440), h: Math.floor(m % 1440 / 60), m: m % 60 }; show(); }); quick.append(b); }
      const step = ([k, label, by, max]) => { nums[k] = el('span', 'pasos__n'); const b = (s, d, t) => { const x = el('button', 'btn', s); x.type = 'button'; x.setAttribute('aria-label', `${t} ${label.toLowerCase()}`); x.addEventListener('click', () => { dur[k] = Math.max(0, Math.min(max, dur[k] + d * by)); show(); }); return x; }; return el('div', null, el('span', 'sub', label), nums[k], el('div', 'acc', b('−', -1, 'Menos'), b('+', 1, 'Más'))); };
      const form = el('form', 'pan form', el('div', 'cabp', el('h2', null, 'Clave nueva'), seg([['prueba', 'De prueba'], ['permanente', 'Permanente']], kind, (x) => { kind = x; paint(); })), name,
        trial ? [el('div', 'rap', el('span', 'sub', 'Rápido'), quick), el('div', 'pasos', [['w', 'Semanas', 1, 4], ['d', 'Días', 1, 6], ['h', 'Horas', 1, 23], ['m', 'Minutos', 5, 55]].map(step))] : el('p', 'sub', 'No vence nunca. La persona entra con esa clave desde una sola PC, y se la podés quitar cuando quieras.'),
        el('div', 'fin', trial ? el('div', null, el('p', null, el('span', 'sub', 'Dura '), total), err, el('p', 'sub2', 'Empieza a contar cuando la usa por primera vez.')) : el('span'), gen));
      form.addEventListener('submit', make); show();
      const trials = (data.trials || []).map((t) => {
        const left = t.start ? Math.max(0, (t.end - Date.now()) / 60000) : t.minutes, over = t.start && !left;
        return el('li', 'prueba', el('div', 'cabp', el('b', null, t.name), el('span', `sub${over ? ' baja' : left <= 180 ? ' vieja' : ''}`, !t.start ? `Sin usar, dura ${fmtDur(t.minutes)}` : over ? `Venció ${ago(t.end)}` : `Le quedan ${fmtDur(left)}`)), bar(left / t.minutes * 100),
          el('div', 'acc', btn('+30 min', 's', () => addTime(t, 30)), btn('+1 día', 's', () => addTime(t, 1440)), btn('Hacer permanente', 's', async () => { if (await typed(`¿Pasar a ${t.name} a clave permanente?`, 'PERMANENTE')) actSay({ type: 'setTrial', name: t.name, minutes: 0 }, `La clave de ${t.name} ya no vence.`); }), btn('Quitar', 's r', () => removeUser(t.name))));
      });
      return [head('Claves'), form, el('div', 'dos dos--i', pan('Pruebas en curso', el('ul', 'res', trials.length ? trials : el('li', 'uno', el('p', 'sub', 'No hay ninguna. Generá una arriba.')))),
        pan('Quitados', el('ul', 'res', (data.doc.removed || []).length ? data.doc.removed.slice().reverse().map((u) => line('off', u.name, `Quitado ${ago(u.at)}`, btn('Reactivar', 's', () => actSay({ type: 'restoreUser', name: u.name }, `${u.name} vuelve a tener acceso con su clave.`), 'Con la misma clave de antes, en una PC libre'))) : el('li', 'uno', el('p', 'sub', 'No le quitaste el acceso a nadie.')))))];
    },
    avisos() {
      const f = {}, inp = (k, node, ph) => { f[k] = node; node.classList.add('inp'); if (ph) { node.placeholder = ph; node.setAttribute('aria-label', ph); } return node; };
      const sel = (k, label, opts) => { const s = inp(k, el('select')); for (const [v, t] of opts) { const o = el('option', null, t); o.value = v; s.append(o); } return el('label', 'lbl', label, s); };
      inp('title', el('input'), 'Título (opcional)').maxLength = 80; inp('text', el('textarea'), 'Qué querés avisar').maxLength = 600; f.text.rows = 4; inp('at', el('input')).type = 'datetime-local';
      f.urgent = el('button', 'sw'); f.urgent.type = 'button'; f.urgent.setAttribute('role', 'switch'); f.urgent.setAttribute('aria-checked', 'false'); f.urgent.setAttribute('aria-label', 'Urgente'); f.urgent.addEventListener('click', () => f.urgent.setAttribute('aria-checked', String(f.urgent.getAttribute('aria-checked') !== 'true')));
      const send = el('button', 'btn p', 'Mandar aviso'); send.type = 'submit'; send.disabled = busy;
      const form = el('form', 'pan form', el('h2', null, 'Escribir uno'), f.title, f.text, el('div', 'ren', sel('to', 'Para', [['', 'Todos'], ...(data.doc.users || []).filter((u) => u && u.name).map((u) => [u.name, u.name])]), el('label', 'lbl', 'Cuándo (vacío: ahora)', f.at), sel('repeat', 'Se repite', [['', 'No'], ['daily', 'Todos los días'], ['weekly', 'Todas las semanas']])), el('div', 'reg', el('div', null, el('b', null, 'Urgente'), el('p', 'sub2', 'Aparece enseguida en las apps abiertas.')), f.urgent), send);
      form.addEventListener('submit', async (e) => { e.preventDefault(); if (!f.text.value.trim()) { toast('Escribí el texto del aviso.', true); return; } const at = f.at.value ? Date.parse(f.at.value) : 0; const a = { type: 'addNotice', title: f.title.value, text: f.text.value, at, repeat: f.repeat.value || null, urgent: f.urgent.getAttribute('aria-checked') === 'true', to: f.to.value }; actSay(a, at > Date.now() ? 'Aviso programado.' : 'Aviso mandado.'); });
      const items = (data.doc.notices || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0)).map((n) => line(n.urgent ? 'mal' : n.at > Date.now() ? '' : 'ok', n.title || 'Aviso', el('span', null, n.text, el('br'), [n.at > Date.now() ? `Sale el ${when(n.at)}` : when(n.at), n.to ? `para ${n.to}` : 'para todos', n.repeat === 'daily' ? 'todos los días' : n.repeat === 'weekly' ? 'todas las semanas' : ''].filter(Boolean).join(', ')), btn('Borrar', 's', () => actSay({ type: 'removeNotice', id: n.id }, 'Aviso borrado.'))));
      const hooks = data.doc.hooks || {}, H = {}, save = el('button', 'btn', 'Guardar y probar'); save.type = 'submit'; save.disabled = busy;
      const hf = el('form', 'pan form', el('h2', null, 'Avisos a Discord'), el('p', 'sub', 'Pegá el link del webhook de cada canal. Vacío deja el que está; un guion (-) lo quita.'), ['crasheos', 'fallas', 'claves', 'versiones', 'resumen'].map((c) => { const i = H[c] = el('input', 'inp'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = hooks[c] ? 'Conectado' : 'Sin conectar'; return el('label', 'lbl lbl--f', `#${c}`, i); }), save);
      hf.addEventListener('submit', async (e) => {
        e.preventDefault(); const out = {}; for (const c in H) if (H[c].value.trim()) out[c] = H[c].value.trim();
        if (!Object.keys(out).length) { toast('Pegá al menos un link.', true); return; }
        const r = await act({ type: 'setHooks', hooks: out }); if (!r) return;
        const bad = Object.keys(out).filter((c) => out[c] !== '-' && !(r.hooksOk || []).includes(c)); toast(bad.length ? `Guardado, pero la prueba no llegó a ${bad.map((c) => `#${c}`).join(', ')}.` : 'Guardado. Mirá el mensaje de prueba en cada canal.', bad.length > 0);
      });
      return [head('Avisos'), el('div', 'dos', el('div', 'col', form, hf), pan('Los que están puestos', el('ul', 'res', items.length ? items : el('li', 'uno', el('p', 'sub', 'No hay avisos.')))))];
    },
    seguridad() {
      const doc = data.doc, rule = (title, text, on, fn) => { const s = el('button', 'sw'); s.type = 'button'; s.disabled = busy; s.setAttribute('role', 'switch'); s.setAttribute('aria-checked', String(on)); s.setAttribute('aria-label', title); s.addEventListener('click', fn); return el('div', 'reg', el('div', null, el('b', null, title), el('p', 'sub2', text)), s); };
      const v = el('input', 'inp'), why = el('input', 'inp'); v.placeholder = 'Ej: 1.0.60'; v.maxLength = 20; v.value = doc.minVersion || ''; v.setAttribute('aria-label', 'Versión mínima'); why.placeholder = 'Mensaje (opcional)'; why.maxLength = 200; why.value = doc.minMessage || ''; why.setAttribute('aria-label', 'Mensaje');
      const rules = pan('Reglas de entrada',
        rule('Entrar sólo con clave', doc.enabled ? 'Hace falta una clave para usar la app.' : 'Está apagado: entra cualquiera.', !!doc.enabled, async () => { if (doc.enabled && !await typed('¿Apagarlo? Cualquiera va a poder usar la app sin clave.', 'APAGAR')) return; act({ type: 'setEnabled', value: !doc.enabled }); }),
        rule('Actualización obligatoria', 'Al salir una versión nueva, nadie sigue con la vieja. A vos no te afecta.', doc.forceUpdate === true, async () => { const on = doc.forceUpdate !== true; if (on && !await typed('¿Activarla? Quien abra una versión vieja no la va a poder usar hasta actualizar.', 'ACTIVAR')) return; act({ type: 'setForceUpdate', value: on }); }),
        el('div', 'reg reg--v', el('div', null, el('b', null, 'Versión mínima'), el('p', 'sub2', `Las más viejas quedan bloqueadas. La tuya es la ${data.version}. Vacío: sin mínimo.`)), el('div', 'ren', v, why, btn('Guardar', '', async () => {
          const x = v.value.trim(); if (x) { const out = members().filter((m) => m.version && cmp(m.version, x) < 0).map((m) => m.name), warn = []; if (cmp(x, latest() || data.version) > 0) warn.push('Nadie tiene esa versión todavía: quedarían todos bloqueados.'); if (out.length) warn.push(`Quedan bloqueados hasta actualizar: ${out.join(', ')}.`); if (!await typed(`¿Poner la ${x} como mínima? ${warn.join(' ')}`, 'MINIMA')) return; }
          actSay({ type: 'setMinVersion', version: x, message: why.value }, x ? `Versión mínima: ${x}.` : 'Sin versión mínima.');
        }))));
      if (!sec) return [head('Seguridad'), el('div', 'dos', rules, pan('Últimas entradas', waiting()))];
      if (sec.error) return [head('Seguridad'), el('div', 'dos', rules, pan('Últimas entradas', el('p', 'baja', sec.error)))];
      const miss = sec.people.filter((p) => !p.ready && !p.self).map((p) => p.name), copy = (closed) => async (e) => { const b = e.currentTarget; if (closed && miss.length && !await typed(`Falta que actualicen: ${miss.join(', ')}. Si cerrás ahora no van a poder entrar. ¿Copiar igual?`, 'CERRAR')) return; try { await navigator.clipboard.writeText(await window.tvm.admin.rules(closed)); b.textContent = 'Copiadas'; } catch (x) { toast(x.message || String(x), true); } };
      const base = pan('Base de datos', el('p', sec.base === 'closed' ? 'sub' : 'vieja', { off: 'Sin proteger: falta conectar la identificación.', open: 'Abierta: la puede leer cualquiera que tenga la dirección.', closed: 'Cerrada: sólo entra la gente de tu lista.' }[sec.base] || 'No se pudo comprobar.'),
        sec.base !== 'off' && [el('p', 'sub2', miss.length ? `Faltan identificarse: ${miss.join(', ')}.` : 'Todos identificados.', ' Las reglas se pegan en Firebase, Realtime Database, Reglas.'), el('div', 'acc', btn('Copiar reglas de paso', 's', copy(false)), btn('Copiar reglas cerradas', 's', copy(true)))]);
      const ins = sec.people.filter((p) => p.list.length).sort((a, b) => b.list[0].t - a.list[0].t).map((p) => { const e = p.list[0]; return line('ok', p.name, [ago(e.t), e.h && `PC ${tag(e.h)}`, e.i && `IP ${e.i}`, country(e.c)].filter(Boolean).join(', '), btn('Ver ficha', 's', () => openCard(p.name))); });
      const ban = sec.bannedPcs.map((x) => line('mal', `PC ${tag(x.h)}`, `La usaba ${x.n || 'alguien'}. Vetada ${ago(x.t)}.`, btn('Levantar', 's', async () => { if (await actSay({ type: 'unbanPc', name: x.n, pc: x.h }, 'Veto levantado.')) loadMore(); })));
      return [head('Seguridad'), el('div', 'dos', el('div', 'col', rules, base), el('div', 'col', pan('Última entrada de cada uno', list(ins, 'Sin entradas todavía')), pan('PCs vetadas', el('ul', 'res', ban.length ? ban : el('li', 'uno', el('p', 'sub', 'Ninguna. Se vetan desde la ficha de cada persona.'))))))];
    },
    historial() {
      const u = data.undo, l = (data.doc.history || []).slice().reverse();
      return [head('Historial', u && btn('Deshacer lo último', '', async () => { if (await typed(`¿Deshacer «${u.label}»?`, 'DESHACER')) actSay({ type: 'undo' }, 'Listo, deshecho.'); }, u.label)), pan('', l.length ? el('ul', 'tl', l.map((h) => el('li', null, el('b', null, h.text), el('p', 'sub2', when(h.t))))) : el('p', 'sub', 'Todavía no hiciste nada desde el panel.'))];
    }
  };
  function addTime(t, more) {
    const used = t.start ? (Date.now() - t.start) / 60000 : 0, minutes = Math.ceil(Math.max(t.minutes, used) + more); // vencida: cuenta desde ahora
    if (minutes > TRIAL_MAX) { toast('Una prueba no puede pasar los 30 días: hacela permanente.', true); return; }
    actSay({ type: 'setTrial', name: t.name, minutes }, `${more >= 1440 ? '1 día' : '30 minutos'} más para ${t.name}.`);
  }
  /** Nombres que ya están y se parecen al nuevo. */
  function similar(name) {
    const flat = (s) => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, ''), f = flat(name);
    const near = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i += 1; j += 1; continue; } if ((d += 1) > 1) return false; if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; } } return d + (a.length - i) + (b.length - j) <= 1; };
    return [...(data.doc.users || []), ...(data.doc.removed || [])].map((u) => u.name).filter((n) => { const g = flat(n); return g === f || (f.length >= 3 && g.length >= 3 && (near(f, g) || g.startsWith(f) || f.startsWith(g))); });
  }

  /* ── Ficha ─────────────────────────────────────────────── */
  function openCard(name) {
    if (!person) back = document.activeElement;
    person = name; personData = null; paintCard(true);
    window.tvm.admin.person(name).then((r) => { if (person === name) { personData = r; paintCard(); } }, () => {});
  }
  function closeCard() { person = null; if (card) card.hidden = true; if (back && back.isConnected) back.focus({ preventScroll: true }); back = null; }
  function paintCard(fresh) {
    const m = members().find((x) => x.name === person); if (!m) { closeCard(); return; }
    const days = daysOf(m.name), wk = week(m.name), f = fpsOf(wk), hours = wk.reduce((s, d) => s + d.min, 0) / 60, l = logins(m.name), e = l[0], u = (data.doc.users || []).find((x) => x && x.name === m.name) || {}, guest = !!(m.soc || m.ext), t = (data.trials || []).find((x) => x.name === m.name);
    const x = btn('', 'x', closeCard); x.disabled = false; x.setAttribute('aria-label', 'Cerrar la ficha'); x.append(icon('<path d="M6 6l12 12M18 6 6 18"/>'));
    const kv = (v, k, tone) => el('div', null, el('b', tone || '', v), el('span', 'sub2', k)), row = (k, v) => v && el('div', 'dato', el('span', 'sub', k), el('b', null, v));
    const uses = {}; for (const d of wk) for (const [k, n] of Object.entries(d.u)) uses[k] = (uses[k] || 0) + n; const top = Object.entries(uses).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const errs = days.flatMap((d) => Object.values(d.e)).sort((a, b) => b.l - a.l).slice(0, 4);
    const pcs = new Map(), nets = new Map(); for (const y of l) { if (y.h && !pcs.has(y.h)) pcs.set(y.h, y); if (y.f && !nets.has(y.f)) nets.set(y.f, y); }
    const banned = new Set(((sec && sec.bannedPcs) || []).map((b) => b.h)), gpu = (days.slice().reverse().find((d) => d.gpu) || {}).gpu;
    const scroll = card.scrollTop;
    card.replaceChildren(...[x, el('h1', 'adm__n', m.name), el('p', 'sub', where(m), m.room && !m.online ? '' : null, guest ? ' · Invitado' : null, t ? ` · ${!t.start ? 'prueba sin usar' : t.end > Date.now() ? `le quedan ${fmtDur((t.end - Date.now()) / 60000)} de prueba` : 'prueba vencida'}` : null),
      el('div', 'kv', kv(f ? String(f) : '—', 'FPS de la semana', f && f < LOW_FPS ? 'baja' : ''), kv(`${Math.round(hours)} h`, 'en sala esta semana'), kv(m.version || '—', isOld(m) ? 'versión vieja' : 'versión', isOld(m) ? 'vieja' : '')),
      !m.self && el('section', null, el('h2', null, 'Acciones'), el('div', 'acc', m.online && m.room && goRoom(m, 's p'), btn('Liberar PC', 's', () => actSay({ type: 'resetDevice', name: m.name }, `PC de ${m.name} liberada.`), 'Que pueda usar su clave en otra PC'), btn('Clave nueva', 's', () => newKey(m.name)),
        btn(guest ? 'Sacar de invitados' : 'Hacer invitado', 's', () => actSay({ type: 'setSocio', name: m.name, value: !guest }, guest ? `${m.name} ya no es invitado.` : `${m.name} quedó como invitado.`), 'A los invitados nadie los ve con el logo ni el recuadro violeta'),
        btn(u.bt ? 'Sacar de beta' : 'Pasar a beta', 's', () => actSay({ type: 'setBeta', name: m.name, value: !u.bt }, u.bt ? `${m.name} vuelve a las versiones comunes.` : `${m.name} recibe las versiones beta.`)), m.online && btn('Sacar ahora', 's r', () => kick(m)), btn('Quitar acceso', 's r', () => removeUser(m.name)))),
      el('section', null, el('h2', null, 'PC y conexión'), !sec ? waiting() : e ? [row('PC', e.h ? `${tag(e.h)}${banned.has(e.h) ? ', vetada' : ''}` : 'Sin dato'), row('Sistema', windows(e.o)), row('Placa de video', gpu), row('IP', e.i), row('Conexión', tag(e.f)), row('País', country(e.c)), row('App', e.b === 'carpeta' ? 'Corre suelta, sin instalar' : e.b ? 'Instalada' : ''), row('Última entrada', when(e.t)), personData && row('PC registrada desde', personData.deviceSince ? when(personData.deviceSince) : m.self ? 'Sos el admin' : 'Ninguna todavía'), personData && personData.releases > 0 && row('Cambios de PC o clave', String(personData.releases)),
        el('p', 'sub2', `${plural(pcs.size, 'PC', 'PCs')} y ${plural(nets.size, 'conexión', 'conexiones')} en 21 días. Dos personas con las mismas cuatro letras usan la misma. La IP completa no se guarda.`),
        [...pcs.values()].filter(() => !m.self).map((y) => el('div', 'pc', el('div', null, el('b', null, `PC ${tag(y.h)}`), el('span', 'sub2', `${[y.i && `IP ${y.i}`, country(y.c), `última vez ${ago(y.t)}`].filter(Boolean).join(', ')}`)), banned.has(y.h) ? el('em', 'tag', 'Vetada') : y.h !== sec.myPc && btn('Vetar PC', 's r', () => banPc(m.name, y.h)))),
        l.length > 1 && (() => { const d = el('details', 'mas', el('summary', null, `Ver las últimas ${Math.min(20, l.length)} entradas`)); d.append(el('ul', 'tl', l.slice(0, 20).map((y) => el('li', null, el('b', null, when(y.t)), el('p', 'sub2', [`PC ${tag(y.h) || 'sin dato'}`, y.i && `IP ${y.i}`, tag(y.f), country(y.c), `versión ${y.v}`].filter(Boolean).join(', ')))))); return d; })()] : el('p', 'sub', sec.error || 'Todavía no hay entradas registradas.')),
      el('section', null, el('h2', null, 'FPS, últimos 14 días'), stats ? chart(days.slice(-14).map((d) => fpsOf([d])), 'grande') : waiting()),
      top.length > 0 && el('section', null, el('h2', null, 'Qué usa'), el('div', 'usa', top.map(([k, n]) => el('div', null, el('span', null, k), bar(n / top[0][1] * 100), el('span', null, String(n)))))),
      errs.length > 0 && el('section', null, el('h2', null, 'Sus errores'), el('ul', 'tl', errs.map((y) => el('li', null, el('b', null, y.t), el('p', 'sub2', `${plural(y.c, 'vez', 'veces')}, ${ago(y.l)}`))))),
      (() => { const h = (data.doc.history || []).filter((y) => y.who === m.name).slice(-8).reverse(); return h.length > 0 && el('section', null, el('h2', null, 'Movimientos'), el('ul', 'tl', h.map((y) => el('li', null, el('b', null, y.text), el('p', 'sub2', when(y.t)))))); })()].filter(Boolean));
    card.hidden = false; card.scrollTop = fresh ? 0 : scroll;
    if (fresh) x.focus({ preventScroll: true });
    window.HXScene.sync();
  }

  /* ── Armado ────────────────────────────────────────────── */
  function paintNav() {
    const n = data ? pendings().length : 0;
    nav.replaceChildren(...SECTIONS.map(([id, label, d]) => { const b = el('button', '', icon(d), el('span', null, label), id === 'inicio' && n ? el('i', null, String(n)) : null); b.type = 'button'; b.setAttribute('aria-current', id === tab ? 'page' : 'false'); b.addEventListener('click', () => go(id)); return b; }));
  }
  function paint(moved) {
    if (!box) return;
    const f = document.activeElement, keep = f && f.id && main.contains(f) ? [f.id, f.selectionStart] : null, y = main.scrollTop;
    paintNav();
    main.classList.toggle('is-new', !!moved);
    main.replaceChildren(...(data ? VIEW[tab]() : [head(SECTIONS.find((s) => s[0] === tab)[1]), pan('', waiting('Cargando…'))]).filter(Boolean));
    main.scrollTop = moved ? 0 : y;
    if (keep) { const n = document.getElementById(keep[0]); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep[1], keep[1]); } catch (e) { /* no es de texto */ } } }
    if (person) paintCard();
    seen = snap(); box.dataset.tab = tab;
    window.HXScene.sync();
  }
  function go(id) { if (person) closeCard(); tab = id; paint(true); }
  /** Lo que se ve: si no cambió, no se toca la pantalla. Los minutos que pasan no cuentan. */
  const snap = () => (data ? JSON.stringify([data.members.map((m) => [m.name, m.online, m.room, m.version]), data.alerts, data.attempts, data.trials, data.doc.at || 0, (data.doc.history || []).length]) : '');
  function refresh() {
    if (snap() === seen) return;
    // Escribiendo algo no se le arma la pantalla de nuevo en las manos.
    if (seen && (tab === 'avisos' || tab === 'claves' || tab === 'seguridad' || box.querySelector('.veil'))) { seen = snap(); paintNav(); return; }
    paint();
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    const v = [...box.querySelectorAll('.veil')].pop();
    if (v) v.done(null); else if (person) closeCard(); else close();
  }
  function close() {
    if (!box) return;
    clearInterval(timer); document.removeEventListener('keydown', onKey, true);
    box.remove(); box = main = nav = card = null; person = null; data = stats = sec = null;
    window.HXAura.clear(); window.HXScene.sync();
    if (typeof focusGame === 'function') focusGame(); // jugando, las teclas vuelven a la cancha
  }
  function open() {
    if (box) return;
    box = el('div', 'adm'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Panel del admin');
    nav = el('div', 'items'); main = el('main', 'cont'); card = el('aside', 'ficha'); card.hidden = true;
    const logo = window.HXAura.logo(30, { q: 1.5, float: false, chip: true });
    box.append(el('nav', 'nav', el('div', 'marca', logo, el('b', null, 'Admin')), nav, (() => { const b = btn('Volver a la app', '', close); b.disabled = false; return b; })()), main, card);
    document.body.append(box); document.addEventListener('keydown', onKey, true);
    busy = false; brief = null; seen = ''; tab = 'inicio'; query = ''; filter = 'Todos';
    paint(true); load(); loadMore();
    timer = setInterval(() => { if (!busy && !document.hidden && document.getElementById('app').dataset.stage !== 'game') load(); }, 30000);
  }

  /** Cuántas cosas hay sin ver, para el punto rojo del botón. */
  function pendingCount(p) {
    if (!p) return 0;
    const last = Number(store.get('tl_cap_seen', '0')) || 0, known = readKnown();
    return (p.alerts || []).length + (p.attempts || []).filter((a) => a.at > last).length + (known.size ? (p.members || []).filter((m) => m.lastSeen > 0 && !known.has(m.name)).length : 0);
  }

  window.TLCaptain = { open, close, pendingCount };
})();
