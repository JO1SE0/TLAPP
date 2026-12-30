/*
 * Panel del admin: plantel (quién usó la app, con qué versión), avisos
 * programados y urgentes, alta y baja de gente, pausa de la lista y versión mínima.
 * Todo se firma en el proceso principal (main/admin.js); acá sólo se pide y se muestra.
 */
(function () {
  'use strict';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const cmp = (a, b) => {
    const pa = String(a || '0').split('.').map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '0').split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
    return 0;
  };
  const ago = (ms) => {
    if (!ms) return 'nunca';
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 90) return 'recién';
    if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
    return `hace ${Math.round(s / 86400)} d`;
  };
  const when = (ms) => new Date(ms).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  /** «90 min» → «1 h 30 min», «1440» → «1 día». */
  const fmtDur = (mins) => {
    const m = Math.max(0, Math.round(mins));
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    const mm = m % 60;
    const parts = [];
    if (d) parts.push(`${d} ${d === 1 ? 'día' : 'días'}`);
    if (h) parts.push(`${h} h`);
    if (mm && !d) parts.push(`${mm} min`);
    return parts.join(' ') || '0 min';
  };
  const UNITS = [['minutos', 1], ['horas', 60], ['días', 1440]];

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  };
  const readKnown = () => { try { return new Set(JSON.parse(store.get('tl_cap_known', '[]'))); } catch (e) { return new Set(); } };
  const THEMES = [['club', 'Azul y dorado (club)'], ['claro', 'Claro'], ['cancha', 'Verde cancha'], ['carmesi', 'Carmesí']];

  /** Confirmación escrita para lo importante: hay que tipear la palabra para poder seguir. */
  function typedConfirm(message, word) {
    return new Promise((resolve) => {
      const back = el('div', 'cap__modal');
      const card = el('div', 'cap__mcard');
      card.append(el('p', null, message), el('p', 'cap__muted', `Para confirmar escribí: ${word}`));
      const input = el('input', 'cap__input'); input.autocomplete = 'off'; input.spellcheck = false;
      const row = el('div', 'cap__form');
      const ok = el('button', 'cap__btn', 'Confirmar'); ok.type = 'button'; ok.disabled = true;
      const no = el('button', 'cap__btn cap__btn--ghost', 'Cancelar'); no.type = 'button';
      const done = (v) => { back.remove(); resolve(v); };
      input.addEventListener('input', () => { ok.disabled = input.value.trim().toUpperCase() !== word.toUpperCase(); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !ok.disabled) done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
      ok.addEventListener('click', () => done(true));
      no.addEventListener('click', () => done(false));
      row.append(ok, no);
      card.append(input, row);
      back.append(card);
      box.append(back);
      setTimeout(() => input.focus(), 30);
    });
  }

  /** Sacar a alguien en el momento: de la sala o de la app, con un motivo opcional. */
  function kickDialog(m) {
    const back = el('div', 'cap__modal');
    const card = el('div', 'cap__mcard');
    card.append(el('p', null, `¿Sacar a ${m.name}?`), el('p', 'cap__muted', `${m.room ? `Está en «${m.room}». ` : ''}No le cambia la clave: puede volver a entrar cuando quiera.`));
    const input = el('input', 'cap__input'); input.placeholder = 'Motivo (opcional, lo ve él)'; input.maxLength = 120;
    const row = el('div', 'cap__form');
    const room = el('button', 'cap__btn', 'Sacarlo de la sala'); room.type = 'button'; room.disabled = !m.room;
    if (!m.room) room.title = 'No está en ninguna sala ahora.';
    const appB = el('button', 'cap__btn', 'Cerrarle la app'); appB.type = 'button';
    const no = el('button', 'cap__btn cap__btn--ghost', 'Cancelar'); no.type = 'button';
    const go = async (mode) => {
      back.remove();
      if (await act({ type: 'kick', name: m.name, mode, why: input.value.trim() })) flash(mode === 'app' ? `Le cerraste la app a ${m.name}.` : `Sacaste a ${m.name} de la sala.`);
    };
    room.addEventListener('click', () => go('room'));
    appB.addEventListener('click', () => go('app'));
    no.addEventListener('click', () => back.remove());
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); back.remove(); } });
    row.append(room, appB, no);
    card.append(input, row);
    back.append(card);
    box.append(back);
    setTimeout(() => input.focus(), 30);
  }

  const flat = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  function dist(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  }
  /** Nombres ya existentes (activos o quitados) que se parecen al que se quiere agregar. */
  function similarNames(name) {
    const f = flat(name);
    const all = [...(data.doc.users || []), ...(data.doc.removed || [])].map((u) => u.name);
    return all.filter((n) => { const g = flat(n); return g === f || dist(f, g) <= 1 || (f.length >= 3 && g.length >= 3 && (g.startsWith(f) || f.startsWith(g))); });
  }

  let box = null;
  let data = null;
  let person = null;
  let brief = null;
  let briefShown = false;
  let tab = 'plantel';
  let theme = store.get('tl_cap_theme', 'club');
  let busy = false;
  let lastView = '';
  let lastKey = null; // { name, key }
  let msg = null;
  let timer = null;

  function flash(text, bad) { msg = { text, bad: !!bad }; paint(); setTimeout(() => { if (msg && msg.text === text) { msg = null; paint(); } }, 6000); }

  function makeBrief() {
    const lastSeen = Number(store.get('tl_cap_seen', '0')) || 0;
    const known = readKnown();
    const members = data.members || [];
    const entered = members.filter((m) => m.lastSeen > 0).map((m) => m.name);
    const fresh = known.size ? entered.filter((n) => !known.has(n)) : [];
    const att = (data.attempts || []).filter((a) => a.at > lastSeen);
    const latest = latestVersion();
    brief = {
      since: lastSeen,
      fresh,
      alerts: (data.alerts || []).length,
      attempts: att.reduce((s, a) => s + a.n, 0),
      never: members.filter((m) => !m.lastSeen).length,
      old: members.filter((m) => m.version && latest && cmp(m.version, latest) < 0).length
    };
    store.set('tl_cap_seen', String(Date.now()));
    store.set('tl_cap_known', JSON.stringify(entered));
  }

  async function load() {
    try { data = await window.tvm.admin.get(); } catch (e) { data = null; flash(e.message || String(e), true); }
    if (data && !briefShown) { briefShown = true; makeBrief(); }
    paint();
  }

  async function act(action) {
    if (busy) return null;
    busy = true;
    paint();
    try {
      const r = await window.tvm.admin.do(action);
      data = { doc: r.doc, members: r.members, alerts: r.alerts || [], attempts: r.attempts || [], trials: r.trials || [], undo: r.undo || null, version: data ? data.version : '' };
      return r;
    } catch (e) { flash(e.message || String(e), true); return null; } finally { busy = false; paint(); }
  }

  async function newKey(name) {
    if (!await typedConfirm(`¿Cambiar la clave de ${name}? La actual deja de funcionar y tenés que pasarle la nueva.`, 'CLAVE')) return;
    const r = await act({ type: 'changeKey', name });
    if (r && r.extra) { lastKey = r.extra; tab = 'plantel'; paint(); }
  }

  function latestVersion() {
    let best = '';
    for (const m of (data && data.members) || []) if (m.version && cmp(m.version, best) > 0) best = m.version;
    return best;
  }

  /* ── pestañas ─────────────────────────────────────────── */
  function tabPlantel(root) {
    const members = data.members || [];
    const latest = latestVersion();
    const online = members.filter((m) => m.online).length;
    const old = members.filter((m) => m.version && latest && cmp(m.version, latest) < 0).length;
    if (brief && !brief.hidden) {
      const lines = [];
      if (brief.fresh.length) lines.push(`🆕 Entraron por primera vez: ${brief.fresh.join(', ')}.`);
      if (brief.alerts) lines.push(`⚠ ${brief.alerts} alerta${brief.alerts > 1 ? 's' : ''} de clave compartida sin resolver.`);
      if (brief.attempts) lines.push(`🔑 ${brief.attempts} intento${brief.attempts > 1 ? 's' : ''} con clave incorrecta desde tu última visita.`);
      if (brief.old) lines.push(`⬇ ${brief.old} persona${brief.old > 1 ? 's' : ''} con versión vieja.`);
      if (brief.never) lines.push(`💤 ${brief.never} nunca entr${brief.never > 1 ? 'aron' : 'ó'} a la app.`);
      const card = el('div', 'cap__brief');
      card.append(el('b', null, brief.since ? `Desde tu última visita (${ago(brief.since)})` : 'Primera vez que abrís el panel'));
      if (!lines.length) lines.push('Todo tranquilo: no hay novedades.');
      for (const l of lines) card.append(el('div', null, l));
      const okb = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Entendido'); okb.type = 'button';
      okb.addEventListener('click', () => { brief.hidden = true; paint(); });
      card.append(okb);
      root.append(card);
    }
    for (const al of data.alerts || []) {
      const box = el('div', 'cap__alert');
      box.append(el('b', null, '⚠'), el('span', null, `La clave de ${al.name} se usó desde otra PC (${ago(al.at)}). Quedó bloqueada en las dos.`));
      const keep = el('button', 'cap__btn cap__btn--sm', 'Perdonar al dueño'); keep.type = 'button'; keep.disabled = busy;
      keep.title = 'Libera la clave y deja VETADA la PC que la usó sin permiso: el dueño la recupera, el otro queda afuera.';
      keep.addEventListener('click', async () => { if (await act({ type: 'resetDevice', name: al.name, banDevice: al.device })) flash(`${al.name} liberado; la otra PC quedó vetada.`); });
      const free = el('button', 'cap__btn cap__btn--sm cap__btn--ghost', 'Solo liberar'); free.type = 'button'; free.disabled = busy;
      free.title = 'Por si es la misma persona cambiando de PC: la primera que entre se queda con la clave.';
      free.addEventListener('click', async () => { if (await act({ type: 'resetDevice', name: al.name })) flash(`PC de ${al.name} liberada.`); });
      const nk = el('button', 'cap__btn cap__btn--sm', 'Clave nueva'); nk.type = 'button'; nk.disabled = busy;
      nk.title = 'Anula la clave actual y genera otra (por si la compartió).';
      nk.addEventListener('click', () => newKey(al.name));
      const no = el('button', 'cap__btn cap__btn--sm cap__btn--ghost', 'Descartar'); no.type = 'button'; no.disabled = busy;
      no.addEventListener('click', () => act({ type: 'dismissAlert', name: al.name }));
      box.append(keep, free, nk, no);
      root.append(box);
    }
    if ((data.attempts || []).length) {
      const att = el('div', 'cap__alert');
      const total = data.attempts.reduce((s, a) => s + a.n, 0);
      att.append(el('b', null, '🔑'), el('span', null, `${data.attempts.length} PC${data.attempts.length > 1 ? 's' : ''} probaron claves incorrectas (${total} intento${total > 1 ? 's' : ''}; la última ${ago(data.attempts[0].at)}). Es orientativo: puede ser alguien equivocándose al escribir.`));
      const clr = el('button', 'cap__btn cap__btn--sm cap__btn--ghost', 'Limpiar'); clr.type = 'button'; clr.disabled = busy;
      clr.addEventListener('click', async () => { try { await window.tvm.admin.clearAttempts(); data.attempts = []; paint(); } catch (e) { flash(e.message || String(e), true); } });
      att.append(clr);
      root.append(att);
    }
    const tiles = el('div', 'cap__tiles');
    const tile = (n, label, tone, sub) => { const t = el('div', `cap__tile${tone ? ` is-${tone}` : ''}`); t.append(el('b', null, String(n)), el('span', null, label)); if (sub) t.append(el('small', null, sub)); tiles.append(t); };
    tile(members.length, 'Personas', '', null);
    tile(online, 'Conectadas ahora', online ? 'good' : '', null);
    tile(old, 'Versión vieja', old ? 'warn' : '', latest ? `última: v${latest}` : null);
    tile(members.filter((m) => !m.lastSeen && !m.self).length, 'Nunca entraron', '', null);
    root.append(tiles);

    const table = el('div', 'cap__table cap__table--cards');
    for (const m of members) {
      const row = el('div', `cap__row cap__mem${m.online ? ' is-online' : ''}`);
      const av = el('span', 'cap__av', (m.name.trim()[0] || '?').toUpperCase());
      av.append(el('i', `cap__dot${m.online ? ' is-on' : ''}`));
      const name = el('span', 'cap__name');
      name.append(document.createTextNode(m.name));
      const badge = (t, c) => name.append(el('em', `cap__badge${c ? ` is-${c}` : ''}`, t));
      if (m.self) badge('Vos', 'me');
      if (m.trial) badge('Prueba', 'warn');
      if (m.soc || m.ext) badge('Socio', 'soc');
      if (m.host) badge('Hostea', '');
      if (m.rep) badge('Informes', '');
      name.classList.add('is-link');
      name.title = 'Ver la ficha';
      name.addEventListener('click', () => { person = m.name; personData = null; paint(); loadPerson(m.name); });
      const state = el('span', 'cap__state', m.online ? (m.room ? `En línea · ${m.room}` : 'En línea') : (m.lastSeen ? `Último acceso ${ago(m.lastSeen)}${m.lastRoom ? ` · ${m.lastRoom}` : ''}` : 'Nunca entró'));
      state.title = m.lastSeen ? new Date(m.lastSeen).toLocaleString('es-AR') : '';
      const outdated = m.version && latest && cmp(m.version, latest) < 0;
      const ver = el('span', `cap__ver${outdated ? ' is-old' : ''}`, m.version ? `v${m.version}${outdated ? ' ⚠' : ''}` : '—');
      const acts = el('span', 'cap__acts');
      const free = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Liberar PC');
      free.type = 'button'; free.disabled = m.self || busy;
      free.title = 'Que pueda usar su clave en otra PC.';
      free.addEventListener('click', async () => { if (await act({ type: 'resetDevice', name: m.name })) flash(`PC de ${m.name} liberada.`); });
      const nk = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Clave nueva');
      nk.type = 'button'; nk.disabled = m.self || busy;
      nk.addEventListener('click', () => newKey(m.name));
      const del = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Quitar');
      del.type = 'button';
      del.disabled = m.self || busy;
      del.addEventListener('click', async () => {
        if (!await typedConfirm(`¿Quitarle el acceso a ${m.name}? Dejará de poder usar la app.`, 'QUITAR')) return;
        await act({ type: 'removeUser', name: m.name });
      });
      const rep = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', m.rep ? 'Informes: sí' : 'Informes: no');
      rep.type = 'button'; rep.disabled = m.self || busy;
      rep.title = 'Que pueda ver los informes de partido.';
      rep.addEventListener('click', async () => { if (await act({ type: 'setReports', name: m.name, value: !m.rep })) flash(m.rep ? `${m.name} ya no ve los informes.` : `${m.name} ahora ve los informes.`); });
      const host = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', m.host ? 'Hostea: sí' : 'Hostea: no');
      host.type = 'button'; host.disabled = m.self || busy || !!m.ext || !!m.soc;
      host.title = 'Que pueda hostear internos y amistosos. Los resultados del interno que cargue cuentan para «Los reyes del x7».';
      host.addEventListener('click', async () => { if (await act({ type: 'setHost', name: m.name, value: !m.host })) flash(m.host ? `${m.name} ya no hostea.` : `${m.name} ahora puede hostear.`); });
      const soc = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', (m.soc || m.ext) ? 'Socio: sí' : 'Socio: no');
      soc.type = 'button'; soc.disabled = m.self || busy;
      soc.title = 'Socio: queda aparte del equipo. Nadie lo ve con la insignia ni el recuadro dorado (él sí ve los de los demás y se ve a sí mismo con su recuadro, sin el logo). No suma stats. Ve el panel Club y quién está conectado. La voz la tiene apagada hasta que se la habilites.';
      soc.addEventListener('click', async () => { if (await act({ type: 'setSocio', name: m.name, value: !(m.soc || m.ext) })) flash((m.soc || m.ext) ? `${m.name} ya no es socio.` : `${m.name} quedó catalogado como socio.`); });
      const voz = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', m.voz ? 'Voz: sí' : 'Voz: no');
      voz.type = 'button'; voz.disabled = m.self || busy;
      voz.title = 'Que pueda entrar a la voz del club y de las salas. El plantel la tiene de entrada; los socios, sólo si se la das.';
      voz.addEventListener('click', async () => { if (await act({ type: 'setVoice', name: m.name, value: !m.voz })) flash(m.voz ? `${m.name} ya no puede usar la voz.` : `${m.name} ahora puede usar la voz.`); });
      for (const [b, on] of [[soc, !!(m.soc || m.ext)], [host, !!m.host], [rep, !!m.rep], [voz, !!m.voz]]) b.classList.add('cap__chip', ...(on ? ['is-on'] : []));
      const who = el('div', 'cap__who'); who.append(name, state);
      acts.append(soc, host, rep, voz, free, nk, del);
      if (m.online && !m.self) {
        const kk = el('button', 'cap__btn cap__btn--sm cap__btn--kick', 'Sacar');
        kk.type = 'button'; kk.disabled = busy;
        kk.title = 'Sacarlo de la sala o cerrarle la app ahora (sin tocar su clave).';
        kk.addEventListener('click', () => kickDialog(m));
        acts.prepend(kk);
      }
      if (m.online && m.room && !m.self) who.append(goBtn(m, 'cap__btn cap__btn--sm cap__go'));
      row.append(av, who, ver, acts);
      table.append(row);
    }
    root.append(table);

    const never = members.filter((m) => !m.lastSeen && !m.self);
    if (never.length) {
      root.append(el('h3', 'cap__h', 'Todavía no entraron'));
      root.append(el('p', 'cap__muted', `${never.map((m) => m.name).join(', ')}. ¿Les llegó la clave?`));
    }

    const form = el('form', 'cap__form');
    const input = el('input', 'cap__input');
    input.placeholder = 'Nombre de la persona nueva';
    input.maxLength = 30;
    const add = el('button', 'cap__btn', 'Agregar y generar clave');
    add.type = 'submit';
    add.disabled = busy;
    form.append(input, add);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      const like = similarNames(input.value);
      if (like.length && !window.confirm(`Se parece a: ${like.join(', ')}. ¿Agregar a "${input.value.trim()}" igual?`)) return;
      const r = await act({ type: 'addUser', name: input.value });
      if (r && r.extra) lastKey = r.extra;
      paint();
    });
    root.append(form);

    // ── Claves de prueba ──
    root.append(el('h3', 'cap__h', 'Claves de prueba'));
    root.append(el('p', 'cap__muted', 'Para que alguien pruebe la app un rato: la clave vence sola. El tiempo empieza a contar la primera vez que la use, no se muestra con la insignia del club y no cuenta como plantel.'));
    const tform = el('form', 'cap__form');
    const tname = el('input', 'cap__input');
    tname.placeholder = 'Nombre (ej: Prueba Juan)';
    tname.maxLength = 30;
    const tnum = el('input', 'cap__input');
    tnum.type = 'number'; tnum.min = '1'; tnum.step = '1'; tnum.value = '2';
    tnum.style.maxWidth = '84px';
    const tunit = el('select', 'cap__input');
    for (const [label, mult] of UNITS) { const o = el('option', null, label); o.value = String(mult); tunit.append(o); }
    tunit.value = '60';
    tunit.style.maxWidth = '110px';
    const presets = el('div', 'cap__presets');
    for (const [label, mins] of [['30 min', 30], ['2 h', 120], ['1 día', 1440], ['3 días', 4320], ['7 días', 10080]]) {
      const b = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', label); b.type = 'button';
      b.addEventListener('click', () => {
        const unit = mins % 1440 === 0 ? 1440 : mins % 60 === 0 ? 60 : 1;
        tunit.value = String(unit); tnum.value = String(mins / unit);
      });
      presets.append(b);
    }
    const tadd = el('button', 'cap__btn', 'Generar clave de prueba');
    tadd.type = 'submit'; tadd.disabled = busy;
    tform.append(tname, tnum, tunit, tadd);
    tform.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!tname.value.trim()) return;
      const minutes = Math.round(Number(tnum.value) * Number(tunit.value));
      const r = await act({ type: 'addTrial', name: tname.value, minutes });
      if (r && r.extra) lastKey = r.extra;
      paint();
    });
    root.append(tform, presets);

    const trials = data.trials || [];
    if (trials.length) {
      root.append(el('h3', 'cap__h', 'Pruebas en curso'));
      for (const t of trials) {
        const row = el('div', 'cap__notice');
        let status;
        if (!t.start) status = `todavía no la usó · dura ${fmtDur(t.minutes)}`;
        else if (Date.now() >= t.end) status = `venció ${ago(t.end)} (duraba ${fmtDur(t.minutes)})`;
        else status = `quedan ${fmtDur((t.end - Date.now()) / 60000)} de ${fmtDur(t.minutes)}`;
        row.append(el('span', null, `${t.name} · ${status}`));
        const n = el('input', 'cap__input'); n.type = 'number'; n.min = '1'; n.step = '1'; n.style.maxWidth = '70px';
        const u = el('select', 'cap__input'); for (const [label, mult] of UNITS) { const o = el('option', null, label); o.value = String(mult); u.append(o); }
        const best = t.minutes % 1440 === 0 ? 1440 : t.minutes % 60 === 0 ? 60 : 1;
        u.value = String(best); n.value = String(t.minutes / best);
        const save = el('button', 'cap__btn cap__btn--sm', 'Cambiar tiempo'); save.type = 'button'; save.disabled = busy;
        save.title = 'Cuenta desde el primer uso: si la ya venció, alargarla la reactiva.';
        save.addEventListener('click', async () => {
          if (await act({ type: 'setTrial', name: t.name, minutes: Math.round(Number(n.value) * Number(u.value)) })) flash(`Prueba de ${t.name} actualizada.`);
        });
        const perm = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Hacer permanente'); perm.type = 'button'; perm.disabled = busy;
        perm.addEventListener('click', async () => {
          if (!await typedConfirm(`¿Pasar a ${t.name} a acceso común sin vencimiento? Pasa a contar como plantel (con la insignia).`, 'PERMANENTE')) return;
          if (await act({ type: 'setTrial', name: t.name, minutes: 0 })) flash(`${t.name} ya no es de prueba.`);
        });
        const del = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Quitar'); del.type = 'button'; del.disabled = busy;
        del.addEventListener('click', async () => {
          if (!await typedConfirm(`¿Quitar la prueba de ${t.name}?`, 'QUITAR')) return;
          await act({ type: 'removeUser', name: t.name });
        });
        row.append(n, u, save, perm, del);
        root.append(row);
      }
    }

    const gone = (data.doc.removed || []);
    if (gone.length) {
      root.append(el('h3', 'cap__h', 'Quitados'));
      for (const u of gone) {
        const row = el('div', 'cap__notice');
        row.append(el('span', null, `${u.name} · quitado ${ago(u.at)}`));
        const back = el('button', 'cap__btn cap__btn--sm', 'Reactivar'); back.type = 'button'; back.disabled = busy;
        back.title = 'Vuelve a tener acceso con la misma clave de antes, en una PC libre.';
        back.addEventListener('click', async () => { if (await act({ type: 'restoreUser', name: u.name })) flash(`${u.name} reactivado.`); });
        row.append(back);
        root.append(row);
      }
    }

    if (lastKey) {
      const k = el('div', 'cap__key');
      k.append(el('div', null, lastKey.minutes ? `Clave de prueba de ${lastKey.name} (dura ${fmtDur(lastKey.minutes)} desde que la use) — se muestra una sola vez, pasásela por privado:` : `Clave de ${lastKey.name} — se muestra una sola vez, pasásela por privado:`));
      const code = el('code', null, lastKey.key);
      const copy = el('button', 'cap__btn', 'Copiar');
      copy.type = 'button';
      copy.addEventListener('click', () => { try { navigator.clipboard.writeText(lastKey.key); copy.textContent = 'Copiada'; } catch (e) { /* se copia a mano */ } });
      const close = el('button', 'cap__btn cap__btn--ghost', 'Listo');
      close.type = 'button';
      close.addEventListener('click', () => { lastKey = null; paint(); });
      k.append(code, copy, close);
      root.append(k);
    }
  }

  let personData = null;
  async function loadPerson(name) {
    try { personData = await window.tvm.admin.person(name); } catch (e) { personData = { error: e.message || String(e) }; }
    paint();
  }

  function goBtn(m, cls) {
    const go = el('button', cls || 'cap__btn cap__btn--sm cap__go', 'Ir a la sala →'); go.type = 'button';
    go.title = `Entrar a «${m.room}» (sólo lo ves vos como admin, también con los socios)`;
    go.addEventListener('click', () => { if (window.TLGoToRoom) { window.TLGoToRoom(m); close(); } });
    return go;
  }

  function tabPerson(root) {
    const m = (data.members || []).find((x) => x.name === person);
    const back = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', '← Volver al plantel'); back.type = 'button';
    back.style.alignSelf = 'flex-start';
    back.addEventListener('click', () => { person = null; paint(); });
    root.append(back);
    if (!m) { root.append(el('p', 'cap__muted', 'Esa persona ya no está en la lista.')); return; }
    const latest = latestVersion();
    const outdated = m.version && latest && cmp(m.version, latest) < 0;
    const isSoc = !!(m.soc || m.ext);

    // Portada
    const hero = el('div', `cap__hero${m.online ? ' is-online' : ''}`);
    const av = el('span', 'cap__av cap__av--xl', (m.name.trim()[0] || '?').toUpperCase());
    av.append(el('i', `cap__dot${m.online ? ' is-on' : ''}`));
    const info = el('div', 'cap__who');
    const nm = el('div', 'cap__name'); nm.append(document.createTextNode(m.name));
    const badge = (t, c) => nm.append(el('em', `cap__badge${c ? ` is-${c}` : ''}`, t));
    if (m.self) badge('Vos', 'me'); if (m.trial) badge('Prueba', 'warn'); if (isSoc) badge('Socio', 'soc');
    if (m.host) badge('Hostea'); if (m.rep) badge('Informes');
    const st = el('span', 'cap__state', m.online ? (m.room ? `En línea · en «${m.room}»` : 'En línea · en el menú') : (m.lastSeen ? `Último acceso ${ago(m.lastSeen)} · ${new Date(m.lastSeen).toLocaleString('es-AR')}` : 'Nunca entró'));
    st.style.whiteSpace = 'normal';
    info.append(nm, st);
    hero.append(av, info);
    if (m.online && m.room && !m.self) hero.append(goBtn(m));
    root.append(hero);

    // Datos clave
    const tiles = el('div', 'cap__tiles');
    const tile = (v, label, tone, sub) => { const t = el('div', `cap__tile${tone ? ` is-${tone}` : ''}`); const b = el('b', null, v); b.style.fontSize = '20px'; t.append(b, el('span', null, label)); if (sub) t.append(el('small', null, sub)); tiles.append(t); };
    tile(m.version ? `v${m.version}` : '—', 'Versión', outdated ? 'warn' : '', outdated ? `desactualizada (última v${latest})` : (m.version ? 'al día' : null));
    if (personData && !personData.error) {
      tile(personData.deviceSince ? new Date(personData.deviceSince).toLocaleDateString('es-AR') : (m.self ? 'Admin' : 'Ninguna'), 'PC registrada desde', '', personData.deviceSince ? new Date(personData.deviceSince).toLocaleTimeString('es-AR') : null);
      tile(String(personData.releases), 'PC liberada / clave cambiada', personData.releases > 2 ? 'warn' : '', 'veces');
      tile(String(personData.banned), 'PCs vetadas', personData.banned ? 'warn' : '', null);
    } else tile(personData && personData.error ? 'Error' : '…', 'Datos de su PC', '', personData && personData.error ? personData.error : 'cargando');
    root.append(tiles);

    // Detalle
    const t = (data.trials || []).find((x) => x.name === m.name);
    const rows = [['Última sala conocida', m.lastRoom ? `«${m.lastRoom}»` : '—']];
    const u = ((data.doc && data.doc.users) || []).find((x) => x && x.name === m.name);
    rows.push(['Permisos', [m.host ? 'hostear' : '', m.rep ? 'ver informes' : '', isSoc ? 'socio (no suma stats, sólo lo ves vos)' : ''].filter(Boolean).join(' · ') || 'comunes']);
    if (t) rows.push(['Clave de prueba', !t.start ? `todavía no la usó · dura ${fmtDur(t.minutes)}` : (Date.now() >= t.end ? `venció ${ago(t.end)}` : `quedan ${fmtDur((t.end - Date.now()) / 60000)} de ${fmtDur(t.minutes)}`)]);
    if (u && u.at) rows.push(['Agregado', when(u.at)]);
    const sec = el('section', 'cap__sec'); sec.append(el('h3', 'cap__h', 'Detalle'));
    const table = el('div', 'cap__table');
    for (const [k, v] of rows) { const r = el('div', 'cap__row cap__row--kv'); r.append(el('span', 'cap__muted', k), el('span', null, v)); table.append(r); }
    sec.append(table);
    root.append(sec);

    // Acciones rápidas
    if (!m.self) {
      const q = el('section', 'cap__sec'); q.append(el('h3', 'cap__h', 'Acciones'));
      const acts = el('div', 'cap__acts'); acts.style.justifyContent = 'flex-start';
      const mk = (label, fn, on) => { const b = el('button', `cap__btn cap__btn--ghost cap__btn--sm${on ? ' cap__chip is-on' : ''}`, label); b.type = 'button'; b.disabled = busy; b.addEventListener('click', fn); acts.append(b); };
      mk(isSoc ? 'Socio: sí' : 'Socio: no', async () => { if (await act({ type: 'setSocio', name: m.name, value: !isSoc })) flash(isSoc ? `${m.name} ya no es socio.` : `${m.name} quedó como socio.`); }, isSoc);
      mk(m.rep ? 'Informes: sí' : 'Informes: no', async () => { if (await act({ type: 'setReports', name: m.name, value: !m.rep })) flash('Listo.'); }, m.rep);
      if (!isSoc) mk(m.host ? 'Hostea: sí' : 'Hostea: no', async () => { if (await act({ type: 'setHost', name: m.name, value: !m.host })) flash('Listo.'); }, m.host);
      mk(m.voz ? 'Voz: sí' : 'Voz: no', async () => { if (await act({ type: 'setVoice', name: m.name, value: !m.voz })) flash('Listo.'); }, m.voz);
      if (m.online) mk('Sacar ahora…', () => kickDialog(m));
      { const bt = !!(u && u.bt); mk(bt ? 'Beta: sí' : 'Beta: no', async () => { if (await act({ type: 'setBeta', name: m.name, value: !bt })) flash(bt ? `${m.name} vuelve a las versiones comunes.` : `${m.name} recibe las versiones beta.`); }, bt); }
      mk('Liberar PC', async () => { if (await act({ type: 'resetDevice', name: m.name })) { flash(`PC de ${m.name} liberada.`); loadPerson(m.name); } });
      mk('Clave nueva', () => newKey(m.name));
      q.append(acts);
      root.append(q);
    }

    // Desde dónde entró
    const sp = sec2 && sec2.people && sec2.people.find((x) => x.name === m.name);
    if (sp) root.append(loginsOf(sp));
    else if (!sec2) loadSec();

    // Línea de tiempo
    const mine = (data.doc.history || []).filter((h) => h.who === m.name).slice().reverse().slice(0, 20);
    const tl = el('section', 'cap__sec'); tl.append(el('h3', 'cap__h', `Movimientos (${mine.length})`));
    if (!mine.length) tl.append(el('p', 'cap__muted', 'Sin movimientos registrados.'));
    const line = el('div', 'cap__tline');
    for (const h of mine) { const r = el('div', 'cap__hist'); r.append(el('span', 'cap__muted', when(h.t)), el('b', null, h.text)); line.append(r); }
    tl.append(line);
    root.append(tl);
  }

  /* ── Seguridad ─────────────────────────────────────────── */
  let sec2 = null;
  let secBusy = false;
  async function loadSec() {
    if (secBusy) return;
    secBusy = true;
    try { sec2 = await window.tvm.admin.security(); } catch (e) { sec2 = { error: e.message || String(e), people: [], warnings: [], bannedPcs: [] }; }
    secBusy = false;
    paint();
  }
  /** Un nombre corto para una huella, igual siempre: «PC 4F2A». */
  const tagOf = (h) => (h ? h.slice(0, 4).toUpperCase() : '—');
  async function banPc(name, h) {
    if (!await typedConfirm(`¿Vetar la PC ${tagOf(h)} de ${name}? Desde esa computadora no se va a poder entrar con NINGUNA clave, aunque reinstale la app.`, 'VETAR')) return;
    if (await act({ type: 'banPc', name, pc: h })) { flash(`PC ${tagOf(h)} vetada.`); loadSec(); }
  }
  function loginsOf(p) {
    const s = el('section', 'cap__sec');
    s.append(el('h3', 'cap__h', `Entradas (${p.list.length})`));
    if (!p.list.length) { s.append(el('p', 'cap__muted', 'Sin entradas registradas todavía (hace falta que use la versión nueva).')); return s; }
    const banned = new Set((sec2.bannedPcs || []).map((x) => x.h));
    const t = el('div', 'cap__table');
    for (const e of p.list.slice(0, 20)) {
      const r = el('div', 'cap__notice');
      const info = el('span', null, [when(e.t), `PC ${tagOf(e.h)}`, e.i ? `IP ${e.i} (${tagOf(e.f)})` : 'IP sin dato', e.c, `v${e.v}`, e.b === 'carpeta' ? 'app desarmada' : ''].filter(Boolean).join(' · '));
      r.append(info);
      if (e.h && banned.has(e.h)) r.append(el('em', 'cap__badge is-warn', 'Vetada'));
      else if (e.h && !p.self && e.h !== sec2.myPc) { const b = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Vetar PC'); b.type = 'button'; b.disabled = busy; b.addEventListener('click', () => banPc(p.name, e.h)); r.append(b); }
      t.append(r);
    }
    s.append(el('p', 'cap__muted', 'Las cuatro letras identifican a esa PC o esa conexión: si dos personas tienen las mismas, es la misma.'), t);
    return s;
  }
  async function copyRules(closed, btn) {
    try { await navigator.clipboard.writeText(await window.tvm.admin.rules(closed)); btn.textContent = 'Copiadas ✓'; } catch (e) { flash(e.message || String(e), true); }
  }
  function tabSeguridad(page) {
    if (!sec2) { page.append(el('p', 'cap__muted', 'Cargando…')); if (!secBusy) loadSec(); return; }
    if (sec2.error) { page.append(el('p', 'cap__msg is-bad', sec2.error)); return; }
    const mkSec = (title) => { const s = el('section', 'cap__sec'); s.append(el('h3', 'cap__h', title)); page.append(s); return s; };
    const people = sec2.people;
    const missing = people.filter((p) => !p.ready && !p.self);

    const b = mkSec('Base de datos');
    const st = { off: 'SIN PROTEGER: falta conectar la identificación (la clave web de Firebase en access.json).', open: 'ABIERTA: las reglas de ahora dejan leer y borrar a cualquiera que tenga la dirección.', closed: 'CERRADA: sólo entra la gente de tu lista.' }[sec2.base];
    b.append(el('p', sec2.base === 'closed' ? null : 'cap__msg is-bad', st));
    if (sec2.base !== 'off') {
      const row = el('div', 'cap__form');
      const one = el('button', 'cap__btn', '1. Copiar reglas de paso'); one.type = 'button'; one.addEventListener('click', () => copyRules(false, one));
      const two = el('button', 'cap__btn', '2. Copiar reglas cerradas'); two.type = 'button';
      two.addEventListener('click', async () => {
        if (missing.length && !await typedConfirm(`Todavía no se identificaron: ${missing.map((p) => p.name).join(', ')}. Si cerrás ahora, no van a poder entrar hasta que actualicen y vos los habilites. ¿Copiar igual?`, 'CERRAR')) return;
        copyRules(true, two);
      });
      row.append(one, two);
      b.append(el('p', 'cap__muted', 'Se pegan en Firebase › Realtime Database › Reglas › Publicar. Primero las de paso, que no cambian nada para los demás. Cuando todos hayan actualizado, las cerradas.'), row);
      b.append(el('p', 'cap__muted', sec2.rulesReady ? (missing.length ? `Identificados ${people.length - missing.length} de ${people.length}. Faltan: ${missing.map((p) => p.name).join(', ')}.` : 'Todos identificados: ya podés cerrar la base.') : 'Todavía no están puestas las reglas de paso.'));
    }

    const w = mkSec(`Para mirar (${sec2.warnings.length})`);
    if (!sec2.warnings.length) w.append(el('p', 'cap__muted', 'Nada raro.'));
    for (const x of sec2.warnings) {
      const r = el('div', 'cap__alert');
      r.append(el('b', null, x.level === 3 ? '⛔' : '⚠'), el('span', null, x.text));
      const go = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Ver ficha'); go.type = 'button';
      go.addEventListener('click', () => { person = x.name; personData = null; tab = 'plantel'; paint(); loadPerson(x.name); });
      r.append(go); w.append(r);
    }

    const l = mkSec('Última entrada de cada uno');
    const table = el('div', 'cap__table');
    for (const p of people.slice().sort((a, c) => ((c.list[0] || {}).t || 0) - ((a.list[0] || {}).t || 0))) {
      const e = p.list[0];
      const r = el('div', 'cap__notice');
      const nm = el('b', 'is-link', p.name); nm.style.cursor = 'pointer';
      nm.addEventListener('click', () => { person = p.name; personData = null; tab = 'plantel'; paint(); loadPerson(p.name); });
      const pcs = new Set(p.list.map((x) => x.h).filter(Boolean)).size, ips = new Set(p.list.map((x) => x.f).filter(Boolean)).size;
      r.append(nm, el('span', 'cap__muted', e ? [ago(e.t), `PC ${tagOf(e.h)}`, e.i ? `IP ${e.i}` : '', e.c, `v${e.v}`, `${pcs} PC${pcs === 1 ? '' : 's'} y ${ips} conexi${ips === 1 ? 'ón' : 'ones'} en 21 días`].filter(Boolean).join(' · ') : 'sin entradas'));
      table.append(r);
    }
    l.append(table);

    const v = mkSec(`PCs vetadas (${sec2.bannedPcs.length})`);
    if (!sec2.bannedPcs.length) v.append(el('p', 'cap__muted', 'Ninguna. Se vetan desde la ficha de cada persona.'));
    for (const x of sec2.bannedPcs) {
      const r = el('div', 'cap__notice');
      r.append(el('span', null, `PC ${tagOf(x.h)} · la usaba ${x.n || '—'} · vetada ${ago(x.t)}`));
      const un = el('button', 'cap__btn cap__btn--ghost cap__btn--sm', 'Levantar'); un.type = 'button'; un.disabled = busy;
      un.addEventListener('click', async () => { if (await act({ type: 'unbanPc', name: x.n, pc: x.h })) { flash('Veto levantado.'); loadSec(); } });
      r.append(un); v.append(r);
    }
  }

  function tabHistorial(root) {
    const list = (data.doc.history || []).slice().reverse();
    root.append(el('p', 'cap__sum', `${list.length} acción${list.length === 1 ? '' : 'es'} registrada${list.length === 1 ? '' : 's'} (se guardan las últimas 200).`));
    if (!list.length) root.append(el('p', 'cap__muted', 'Todavía no hiciste nada desde el panel.'));
    for (const h of list) {
      const r = el('div', 'cap__hist');
      r.append(el('span', 'cap__muted', when(h.t)), document.createTextNode(` — ${h.text}`));
      root.append(r);
    }
  }

  function tabAvisos(root) {
    const form = el('form', 'cap__form cap__form--col');
    const title = el('input', 'cap__input'); title.placeholder = 'Título (opcional)'; title.maxLength = 80;
    const text = el('textarea', 'cap__input cap__text'); text.placeholder = 'Texto del aviso'; text.maxLength = 600; text.rows = 3;
    const line = el('div', 'cap__line');
    const at = el('input', 'cap__input'); at.type = 'datetime-local';
    const atLabel = el('label', 'cap__lbl', 'Cuándo (vacío = ahora)'); atLabel.append(at);
    const rep = el('select', 'cap__input');
    for (const [v, t] of [['', 'No se repite'], ['daily', 'Todos los días'], ['weekly', 'Todas las semanas']]) { const o = el('option', null, t); o.value = v; rep.append(o); }
    const repLabel = el('label', 'cap__lbl', 'Repetir'); repLabel.append(rep);
    const toSel = el('select', 'cap__input');
    { const o0 = el('option', null, 'Todos'); o0.value = ''; toSel.append(o0);
      for (const u of ((data.doc && data.doc.users) || [])) { if (!u || !u.name || u.banned) continue; const o = el('option', null, u.name); o.value = u.name; toSel.append(o); } }
    const toLabel = el('label', 'cap__lbl', 'Para'); toLabel.append(toSel);
    const urg = el('input'); urg.type = 'checkbox';
    const urgLabel = el('label', 'cap__chk'); urgLabel.append(urg, document.createTextNode(' Urgente (aparece enseguida en todas las apps abiertas)'));
    line.append(toLabel, atLabel, repLabel);
    const go = el('button', 'cap__btn', 'Publicar aviso'); go.type = 'submit'; go.disabled = busy;
    form.append(title, text, line, urgLabel, go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!text.value.trim()) { flash('Escribí el texto del aviso.', true); return; }
      const when = at.value ? Date.parse(at.value) : 0;
      const r = await act({ type: 'addNotice', title: title.value, text: text.value, at: when || 0, repeat: rep.value || null, urgent: urg.checked, to: toSel.value || '' });
      if (r) { flash(when && when > Date.now() ? 'Aviso programado.' : 'Aviso publicado.'); title.value = ''; text.value = ''; at.value = ''; urg.checked = false; toSel.value = ''; }
    });
    root.append(form);

    root.append(el('h3', 'cap__h', 'Avisos publicados'));
    const notices = (data.doc.notices || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    if (!notices.length) root.append(el('p', 'cap__muted', 'No hay avisos.'));
    for (const n of notices) {
      const row = el('div', 'cap__notice');
      const info = el('div', 'cap__ninfo');
      const future = n.at > Date.now();
      const tags = [n.to ? `solo para ${n.to}` : '', n.urgent ? 'URGENTE' : '', n.repeat === 'daily' ? 'cada día' : n.repeat === 'weekly' ? 'cada semana' : '', future ? 'programado' : (!n.repeat && Date.now() - n.at > 7 * 86400000 ? 'vencido' : '')].filter(Boolean).join(' · ');
      info.append(el('b', null, n.title || '(sin título)'), el('span', 'cap__muted', ` — ${when(n.at)}${tags ? ` · ${tags}` : ''}`), el('div', 'cap__ntext', n.text));
      const del = el('button', 'cap__btn cap__btn--ghost', 'Borrar'); del.type = 'button'; del.disabled = busy;
      del.addEventListener('click', () => act({ type: 'removeNotice', id: n.id }));
      row.append(info, del);
      root.append(row);
    }
  }

  function tabAcceso(page) {
    const doc = data.doc;
    let root = page;
    const sec = (title, icon) => { root = el('section', 'cap__sec'); root.append(el('h3', 'cap__h', `${icon}  ${title}`)); page.append(root); };
    sec('Lista de acceso', '🔐');
    root.append(el('p', 'cap__muted', doc.enabled ? 'ACTIVA: hace falta clave para usar la app.' : 'PAUSADA: entra cualquiera, sin clave.'));
    const tog = el('button', 'cap__btn', doc.enabled ? 'Pausar la lista (abrir a todos)' : 'Activar la lista (exigir clave)');
    tog.type = 'button'; tog.disabled = busy;
    tog.addEventListener('click', async () => {
      if (doc.enabled && !await typedConfirm('¿Pausar la lista? Cualquiera podrá usar la app sin clave hasta que la actives de nuevo.', 'PAUSAR')) return;
      await act({ type: 'setEnabled', value: !doc.enabled });
    });
    root.append(tog);

    sec('Actualización obligatoria', '⬆');
    root.append(el('p', 'cap__muted', doc.forceUpdate === true
      ? 'ACTIVA: cuando publicás una versión nueva, a todos (menos a vos) les sale un cartel al abrir la app y no pueden usarla hasta actualizar.'
      : 'APAGADA: nadie queda obligado a actualizar (salvo que pongas una versión mínima). Cuando esté activa, el cartel solo sale al abrir la app.'));
    const force = el('button', 'cap__btn', doc.forceUpdate === true ? 'Apagar la actualización obligatoria' : 'Activar la actualización obligatoria');
    force.type = 'button'; force.disabled = busy;
    force.addEventListener('click', async () => {
      if (doc.forceUpdate !== true && !await typedConfirm('¿Activar la actualización obligatoria? Desde ahora, quien abra la app con una versión vieja no va a poder usarla hasta actualizar.', 'ACTIVAR')) return;
      await act({ type: 'setForceUpdate', value: doc.forceUpdate !== true });
    });
    root.append(force);

    sec('Versión mínima', '🏷');
    const latest = latestVersion();
    root.append(el('p', 'cap__muted', `Quien tenga una versión más vieja queda bloqueado hasta actualizar (vos no). Tu versión: v${data.version}${latest ? ` · la más nueva en el plantel: v${latest}` : ''}. ${doc.minVersion ? `Ahora exige: v${doc.minVersion}.` : 'Ahora no se exige ninguna.'}`));
    const form = el('form', 'cap__form');
    const v = el('input', 'cap__input'); v.placeholder = 'Ej: 1.0.49 (vacío = sin mínimo)'; v.value = doc.minVersion || ''; v.maxLength = 20;
    const m = el('input', 'cap__input'); m.placeholder = 'Mensaje (opcional)'; m.value = doc.minMessage || ''; m.maxLength = 200;
    const go = el('button', 'cap__btn', 'Guardar'); go.type = 'submit'; go.disabled = busy;
    form.append(v, m, go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ver = v.value.trim();
      if (ver) {
        const out = ((data.members || []).filter((x) => x.version && cmp(x.version, ver) < 0)).map((x) => x.name);
        const warn = [];
        if (cmp(ver, latest || data.version) > 0) warn.push(`Ninguna versión que yo vea llega a v${ver}: si todavía no la publicaste, TODOS quedarían bloqueados.`);
        if (out.length) warn.push(`Quedarían bloqueados hasta actualizar: ${out.join(', ')}.`);
        if (!await typedConfirm(`${warn.join(' ')} ¿Poner v${ver} como versión mínima?`, 'MINIMA')) return;
      }
      const r = await act({ type: 'setMinVersion', version: ver, message: m.value });
      if (r) flash(ver ? `Versión mínima: v${ver}` : 'Sin versión mínima.');
    });
    root.append(form);

    sec('Avisos a Discord', '📣');
    root.append(el('p', 'cap__muted', 'Pegá el link del webhook de cada canal. Vacío = queda el que está; un guion (-) lo quita. Al guardar, cada canal recibe un mensaje de prueba.'));
    const hooks = doc.hooks || {};
    const hf = el('form', 'cap__form');
    hf.style.flexDirection = 'column'; hf.style.alignItems = 'stretch';
    const inputs = {};
    for (const c of ['crasheos', 'fallas', 'claves', 'versiones', 'resumen']) {
      const row = el('label', 'cap__lbl', `#${c} ${hooks[c] ? '· conectado ✓' : '· sin conectar'}`);
      const i = el('input', 'cap__input'); i.type = 'password'; i.autocomplete = 'off'; i.spellcheck = false;
      i.placeholder = hooks[c] ? 'Conectado (pegá otro para cambiarlo)' : 'https://discord.com/api/webhooks/…';
      inputs[c] = i; row.append(i); hf.append(row);
    }
    const hgo = el('button', 'cap__btn', 'Guardar y probar'); hgo.type = 'submit'; hgo.disabled = busy;
    hf.append(hgo);
    hf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = {};
      for (const [c, i] of Object.entries(inputs)) if (i.value.trim()) out[c] = i.value.trim();
      if (!Object.keys(out).length) { flash('Pegá al menos un link.', true); return; }
      const r = await act({ type: 'setHooks', hooks: out });
      if (r) {
        const ok = r.hooksOk || [];
        const bad = Object.keys(out).filter((c) => out[c] !== '-' && !ok.includes(c));
        flash(bad.length ? `Guardado, pero no llegó la prueba a: ${bad.map((c) => '#' + c).join(', ')}. Revisá esos links.` : 'Guardado. Fijate el mensaje de prueba en cada canal.', bad.length > 0);
      }
    });
    root.append(hf);
  }

  /* ── armado ───────────────────────────────────────────── */
  function paint() {
    if (!box) return;
    const body = box.querySelector('.cap__body');
    body.textContent = '';
    box.querySelectorAll('.cap__tab').forEach((t) => t.classList.toggle('is-on', t.dataset.tab === tab));
    if (msg) { const m = el('div', `cap__msg${msg.bad ? ' is-bad' : ''}`, msg.text); body.append(m); }
    if (!data) { body.append(el('p', 'cap__muted', 'Cargando…')); return; }
    const undoBtn = box.querySelector('.cap__undo');
    if (undoBtn) {
      const u = data.undo;
      undoBtn.hidden = !u;
      if (u) { undoBtn.textContent = '↩ Deshacer'; undoBtn.title = `Deshacer: ${u.label}`; undoBtn.disabled = busy; }
    }
    if (tab === 'plantel' && person) tabPerson(body);
    else if (tab === 'plantel') tabPlantel(body);
    else if (tab === 'seguridad') tabSeguridad(body);
    else if (tab === 'avisos') tabAvisos(body);
    else if (tab === 'historial') tabHistorial(body);
    else tabAcceso(body);
    const vk = `${tab}|${person || ''}`;
    if (vk !== lastView) { lastView = vk; body.scrollTop = 0; }
  }

  function close() {
    if (!box) return;
    clearInterval(timer);
    document.removeEventListener('keydown', onKey, true);
    box.remove();
    box = null;
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  function open() {
    if (box) return;
    box = el('div', 'cap');
    box.dataset.theme = theme;
    const card = el('div', 'cap__card');
    const head = el('div', 'cap__head');
    const ttl = el('div', 'cap__ttl');
    ttl.append(el('span', 'cap__logo', '★'));
    const tt = el('div'); tt.append(el('h2', null, 'Panel del admin'), el('small', null, 'Toda la Lecce · control del plantel'));
    ttl.append(tt);
    head.append(ttl);
    const tools = el('div', 'cap__tools');
    const undo = el('button', 'cap__btn cap__btn--ghost cap__btn--sm cap__undo', '↩ Deshacer'); undo.type = 'button'; undo.hidden = true;
    undo.addEventListener('click', async () => {
      const u = data && data.undo;
      if (!u || !await typedConfirm(`¿Deshacer "${u.label}"?`, 'DESHACER')) return;
      if (await act({ type: 'undo' })) flash('Listo, deshecho.');
    });
    const sel = el('select', 'cap__input cap__theme'); sel.title = 'Tema del panel';
    for (const [v, t] of THEMES) { const o = el('option', null, `Tema: ${t}`); o.value = v; if (v === theme) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => { theme = sel.value; store.set('tl_cap_theme', theme); box.dataset.theme = theme; });
    const x = el('button', 'cap__x', '×'); x.type = 'button'; x.addEventListener('click', close);
    tools.append(undo, sel);
    // La X va afuera de la tarjeta, arriba a la derecha de la pantalla (como Club).
    x.classList.add('cap__x--out'); x.textContent = ''; x.setAttribute('aria-label', 'Cerrar'); x.title = 'Cerrar (Esc)';
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6"/></svg>';
    head.append(tools);
    const tabs = el('div', 'cap__tabs');
    for (const [id, label] of [['plantel', 'Plantel'], ['avisos', 'Avisos'], ['seguridad', 'Seguridad'], ['acceso', 'Acceso y versión'], ['historial', 'Historial']]) {
      const b = el('button', 'cap__tab', label); b.type = 'button'; b.dataset.tab = id;
      b.addEventListener('click', () => { tab = id; paint(); if (id === 'seguridad') loadSec(); });
      tabs.append(b);
    }
    card.append(head, tabs, el('div', 'cap__body'));
    box.append(card, x);
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    document.body.append(box);
    document.addEventListener('keydown', onKey, true);
    data = null;
    person = null;
    sec2 = null;
    briefShown = false;
    paint();
    load();
    timer = setInterval(() => { if (!busy && tab === 'plantel' && !box.querySelector('input:focus, textarea:focus, select:focus')) load(); }, 30000);
  }

  /** Cuántas cosas hay sin ver (para el punto rojo del botón): alertas, intentos nuevos y entradas nuevas. */
  function pendingCount(p) {
    if (!p) return 0;
    const lastSeen = Number(store.get('tl_cap_seen', '0')) || 0;
    const known = readKnown();
    const fresh = known.size ? (p.members || []).filter((m) => m.lastSeen > 0 && !known.has(m.name)).length : 0;
    return (p.alerts || []).length + (p.attempts || []).filter((a) => a.at > lastSeen).length + fresh;
  }

  window.TLCaptain = { open, close, pendingCount };
})();
