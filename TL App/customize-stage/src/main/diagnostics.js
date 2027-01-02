'use strict';

/**
 * Datos para el admin: errores, crasheos, FPS y qué funciones se usan.
 *
 * Todo se junta EN MEMORIA y sale a Firebase cada 5 minutos, desde el proceso
 * principal: el juego corre en otro proceso, así que mandar esto no le toca un
 * solo cuadro. Lo único que pasa en el juego es sumar 1 a un contador por cuadro
 * (ver `diagFrames` en game-preload.js) y mandar el promedio una vez por minuto.
 *
 * En la base queda, por persona y por día, un casillero firmado con su clave:
 *
 *     tel/<pid>/<AAAAMMDD> = { p: JSON del día, s: firma }
 *
 * Los errores se cuentan aparte, sin datos de nadie más que el pid, para saber
 * si un error le pasó a más de uno sin leer los casilleros de todos:
 *
 *     errc/<AAAAMMDD>/<código>/<pid> = veces      (y `_s` = cuándo se avisó)
 *
 * Avisos a Discord: cada app los manda directo al webhook del canal que
 * corresponde. Los webhooks vienen en la lista firmada del admin (no en el
 * código), así que se pueden cambiar sin sacar una versión. Un error se avisa
 * recién a partir de la 2ª vez en el día, y cada app manda como mucho
 * `POSTS_PER_HOUR` mensajes por hora.
 *
 * Cierres de golpe: al arrancar se deja una marca «abierta» en disco y al cerrar
 * bien se baja. Si al arrancar la marca sigue arriba, la vez anterior la app no
 * llegó a cerrarse: se avisa ahí. Si además Crashpad dejó un volcado nuevo, fue
 * un crasheo seguro; si no, puede haber sido cerrada desde el Administrador de tareas.
 *
 * La app del admin, además, borra lo que tenga más de `KEEP_DAYS` días y manda
 * el parte del día al canal de resumen.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const identity = require('./identity');
const presence = require('./presence');

let accessMod = null;
const access = () => accessMod || (accessMod = require('./access'));

const FLUSH_MS = 5 * 60 * 1000;
const KEEP_DAYS = 21;
const POSTS_PER_HOUR = 8;
const RENOTIFY_MS = 10 * 60 * 1000;
const SHARED_CHECK_MS = 60 * 1000;
const MAX_ERRS = 30;
const MAX_USES = 40;
const HOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,120}$/;
const CHANNELS = ['crasheos', 'fallas', 'claves', 'versiones', 'resumen'];
const CATS = { crash: 'Se cerró la app', fail: 'Función que falló', bug: 'Bug', net: 'Conexión', tamper: 'Intento de crackeo' };
const VIEW_TEXT = { game: 'en un partido', room: 'en una sala', replay: 'viendo un replay', roomlist: 'en la lista de salas' };

let dir = '';
let version = '';
let agg = null;
let view = '';
let lastMinuteAt = Date.now();
let posts = [];
const checked = new Map();
const pending = [];
let started = false;
let configOf = () => ({});
/** Con un partido en juego nada de esto trabaja: ni red, ni disco, ni firmas. Se hace al terminar. */
let busy = () => false;
let flushTimer = null;
let sessionStart = 0;

const pad = (n) => String(n).padStart(2, '0');
function dayKey(t) { const d = new Date(t == null ? Date.now() : t); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

function freshDay() { return { k: dayKey(), v: version, fs: 0, fn: 0, fmin: 0, min: 0, ses: 0, u: {}, e: {}, gpu: agg && agg.gpu || '' }; }

function file(name) { return dir ? path.join(dir, name) : ''; }
function readJson(name) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return null; } }
function writeJson(name, obj) { try { if (dir) fs.writeFileSync(file(name), JSON.stringify(obj), 'utf8'); } catch { /* sin disco: dura la sesión */ } }

function today() {
  const k = dayKey();
  if (!agg || agg.k !== k) {
    if (agg && agg.k !== k) flush().catch(() => {}); // lo del día que terminó sale antes de empezar el nuevo
    agg = freshDay();
  }
  agg.v = version;
  return agg;
}

/* ── Quién soy ─────────────────────────────────────────────── */
function me() {
  try {
    const key = access().getKey();
    const url = presence.cleanUrl(access().presenceUrl());
    if (!key || !url) return null;
    const id = identity.fromKey(key);
    const st = access().get ? access().get() : null;
    const name = (st && st.name) || nameOfPid(id.pid) || 'Alguien';
    return { id, url, name };
  } catch { return null; }
}
function nameOfPid(pid) {
  try { const u = access().getRoster().find((r) => identity.pidOf(r.pub) === pid); return u ? u.name : ''; } catch { return ''; }
}

/* ── Discord ───────────────────────────────────────────────── */
function hooks() {
  try { const h = access().getEffective().hooks; return h && typeof h === 'object' ? h : {}; } catch { return {}; }
}
async function post(channel, content, force) {
  const url = hooks()[channel];
  if (!url || !HOOK_RE.test(url)) return false;
  const now = Date.now();
  posts = posts.filter((t) => now - t < 3600000);
  if (!force && posts.length >= POSTS_PER_HOUR) return false;
  posts.push(now);
  try {
    await presence.call(url, 'POST', { username: 'Haxtral', content: String(content).slice(0, 1900).replace(/@(everyone|here)/g, '@​$1'), allowed_mentions: { parse: [] } });
    return true;
  } catch { return false; }
}
/** Lo que necesita el nombre de la persona espera a que la clave esté verificada. */
function whenReady(fn) { const m = me(); if (m) fn(m); else pending.push(fn); }

/* ── Errores ───────────────────────────────────────────────── */
function codeOf(cat, title) { return crypto.createHash('sha1').update(`${cat}|${String(title).toLowerCase().replace(/\d+/g, '#')}`).digest('hex').slice(0, 10); }

/**
 * Un error. `cat`: crash · fail · bug · net. `title`: qué pasó, en una línea.
 * `doing`: qué estaba haciendo (si no se dice, se usa la pantalla en la que estaba).
 */
const codeCache = new Map();
function error(cat, title, doing) {
  if (!CATS[cat] || !title) return;
  const d = today();
  // Un error que se repite (por ejemplo, uno por cuadro) no se vuelve a procesar entero: sólo se cuenta.
  const raw = `${cat}|${title}`;
  let code = codeCache.get(raw);
  const t = clip(title, 140);
  if (!code) {
    code = codeOf(cat, t);
    if (codeCache.size > 200) codeCache.clear();
    codeCache.set(raw, code);
  }
  let e = d.e[code];
  if (!e) {
    if (Object.keys(d.e).length >= MAX_ERRS) return;
    e = d.e[code] = { g: cat, t, w: clip(doing || VIEW_TEXT[view] || 'en el menú', 140), c: 0, l: 0, v: version };
  }
  e.c++;
  e.l = Date.now();
  const last = checked.get(code) || 0;
  if (Date.now() - last < SHARED_CHECK_MS) return;
  checked.set(code, Date.now());
  whenReady((m) => { shared(m, code, e).catch(() => {}); });
}

/** Anota cuántas veces me pasó y, si entre todos ya van 2 o más, avisa a Discord. */
async function shared(m, code, e) {
  const k = dayKey();
  const base = `${m.url}/errc/${k}/${code}`;
  await presence.call(`${base}/${m.id.pid}.json`, 'PUT', Math.min(e.c, 9999));
  const all = (await presence.call(`${base}.json`, 'GET')) || {};
  let total = 0;
  const who = [];
  for (const [pid, n] of Object.entries(all)) {
    if (pid === '_s' || typeof n !== 'number') continue;
    total += n;
    who.push(`${nameOfPid(pid) || 'alguien'} ×${n}`);
  }
  if (total < 2) return;
  if (typeof all._s === 'number' && Date.now() - all._s < RENOTIFY_MS) return;
  await presence.call(`${base}/_s.json`, 'PUT', Date.now());
  const icon = e.g === 'crash' ? '🔴' : e.g === 'net' ? '🟣' : '🟠';
  post(e.g === 'crash' ? 'crasheos' : 'fallas',
    `${icon} **${CATS[e.g]}**: ${e.t}\nEstaba: ${e.w}\nVersión ${e.v} · hoy ${total} veces (${who.join(', ')})`);
}

/* ── Uso, FPS y tiempo ─────────────────────────────────────── */
function use(feature, n) {
  const f = clip(feature, 40);
  if (!f) return;
  const d = today();
  if (!(f in d.u) && Object.keys(d.u).length >= MAX_USES) return;
  d.u[f] = (d.u[f] || 0) + (n || 1);
}
function fps(value) {
  const v = Math.round(Number(value));
  if (!(v > 0 && v < 5000)) return;
  const d = today();
  d.fs += v; d.fn++;
  d.fmin = d.fmin ? Math.min(d.fmin, v) : v;
}
function setView(kind) {
  tickMinutes();
  view = String(kind || '');
  // Sin leer el disco: lo que hay que escribir ya se sabe, y se escribe sin frenar nada.
  if (sessionStart) fs.writeFile(file('diag-session.json'), JSON.stringify({ open: true, t: sessionStart, v: version, view }), () => {});
}
function tickMinutes() {
  const now = Date.now();
  if (view === 'game' || view === 'room' || view === 'replay') today().min += Math.round((now - lastMinuteAt) / 60000 * 10) / 10;
  lastMinuteAt = now;
}

/** Funciones que se «usan» por tenerlas prendidas: suman un rato cada 5 minutos en cancha. */
function stateUses() {
  if (view !== 'game') return;
  const c = configOf() || {};
  const on = (cond, name) => { if (cond) use(name); };
  on(c.perf && c.perf.view3d, 'Vista 3D');
  on(c.pitch && c.pitch.ball3d, 'Pelota 3D');
  on(c.pitch && c.pitch.peerFx, 'Efectos de los demás');
  on(c.pitch && c.pitch.skin && c.pitch.skin.mode && c.pitch.skin.mode !== 'off', 'Color de cancha');
  on(c.pitch && c.pitch.mirror && c.pitch.mirror !== 'off', 'Modo espejo');
  on(c.vip && c.vip.pitchImage, 'Imagen de cancha');
  on(c.vip && c.vip.avatarImage, 'Imagen de avatar');
  on(c.vip && c.vip.ballImage, 'Imagen de pelota');
  on(c.vip && c.vip.keystrokes && c.vip.keystrokes.enabled, 'Keystrokes');
  on(c.avatar && c.avatar.animated, 'Avatar animado');
  on(c.mapPresets && Object.keys(c.mapPresets).length, 'Presets de cancha');
  on(c.overlay && c.overlay.enabled, 'Overlay de FPS');
}

/* ── Envío ─────────────────────────────────────────────────── */
async function flush() {
  if (!agg) return;
  tickMinutes();
  writeJson('diag-day.json', agg);
  const m = me();
  if (!m) return;
  const snap = agg;
  const p = JSON.stringify(snap);
  await presence.call(`${m.url}/tel/${m.id.pid}/${snap.k}.json`, 'PUT', { p, s: m.id.sign(`tel|${p}`) });
}

/* ── Arranque y cierre ─────────────────────────────────────── */
function crashDumpsSince(t) {
  try {
    const { app } = require('electron');
    const root = app.getPath('crashDumps');
    const walk = (d, depth) => {
      let n = 0;
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory() && depth < 3) n += walk(full, depth + 1);
        else if (/\.dmp$/i.test(ent.name) && fs.statSync(full).mtimeMs > t) n++;
      }
      return n;
    };
    return walk(root, 0);
  } catch { return 0; }
}

function init(opts) {
  if (started) return;
  started = true;
  dir = opts.userDataDir;
  version = opts.version;
  configOf = opts.config || configOf;
  busy = opts.busy || busy;
  const saved = readJson('diag-day.json');
  agg = saved && saved.k === dayKey() ? { ...freshDay(), ...saved } : freshDay();
  if (saved && saved.k && saved.k !== dayKey()) {
    // Lo del último día que se usó la app quedó en disco sin subir: sale ni bien se sepa quién es.
    const old = saved;
    whenReady((m) => { const p = JSON.stringify(old); presence.call(`${m.url}/tel/${m.id.pid}/${old.k}.json`, 'PUT', { p, s: m.id.sign(`tel|${p}`) }).catch(() => {}); });
  }
  today().ses++;

  const prev = readJson('diag-session.json');
  if (prev && prev.open) {
    const dumps = crashDumpsSince(Number(prev.t) || 0);
    error('crash', dumps ? 'La app se cerró de golpe (crasheo)' : 'La app se cerró sin avisar (posible: cerrada desde el Administrador de tareas)',
      `${VIEW_TEXT[prev.view] || 'en el menú'}, versión ${prev.v || '?'}`);
  }
  if (prev && prev.v && prev.v !== version) {
    const from = prev.v;
    whenReady((m) => post('versiones', `⬆️ **${m.name}** actualizó de v${from} a v${version}`));
  }
  sessionStart = Date.now();
  writeJson('diag-session.json', { open: true, t: sessionStart, v: version, view: '' });

  try {
    const { app } = require('electron');
    app.getGPUInfo('basic').then((info) => {
      const dev = (info && info.gpuDevice || []).find((g) => g.active) || (info && info.gpuDevice || [])[0];
      const vendor = dev ? ({ 4318: 'NVIDIA', 4098: 'AMD', 32902: 'Intel' }[dev.vendorId] || 'otra') : '';
      if (vendor) today().gpu = vendor;
    }).catch(() => {});
  } catch { /* sin dato de placa */ }

  let due = 0;
  flushTimer = setInterval(() => {
    if (++due % 5 === 0) stateUses(); // sólo suma números
    if (due < 5 || busy()) return;
    due = 0;
    flush().catch(() => {});
  }, FLUSH_MS / 5);
  if (flushTimer.unref) flushTimer.unref();
}

/** Ya se sabe quién es: sale lo que esperaba el nombre, y si es el admin, su trabajo. */
function ready() {
  const m = me();
  if (!m) return;
  while (pending.length) { try { pending.shift()(m); } catch { /* sigue */ } }
  try { if (access().isCaptain()) adminDuties(m); } catch { /* sin admin */ }
}

function shutdown() {
  try { tickMinutes(); writeJson('diag-day.json', agg); } catch { /* nada */ }
  writeJson('diag-session.json', { open: false, t: Date.now(), v: version });
}

/* ── Sólo en la app del admin ──────────────────────────────── */
let adminStarted = false;
function adminDuties() {
  if (adminStarted) return;
  adminStarted = true;
  /** Hace `fn` cuando no haya un partido en juego. */
  const calm = (fn) => { if (!busy()) return fn(); const again = setTimeout(() => calm(fn), 15000); if (again.unref) again.unref(); return null; };
  setTimeout(() => calm(() => cleanup().catch(() => {})), 60 * 1000);
  const adm = require('./admin');
  const accounts = () => { if (!busy()) adm.syncAccounts().catch(() => {}); };
  setTimeout(accounts, 5 * 1000);
  const ta = setInterval(accounts, 60 * 1000);
  if (ta.unref) ta.unref();
  setTimeout(() => calm(() => adm.cleanLogins().catch(() => {})), 75 * 1000);
  const check = () => { if (!busy()) dailySummary().catch(() => {}); };
  setTimeout(check, 90 * 1000);
  const t = setInterval(check, 5 * 60 * 1000);
  if (t.unref) t.unref();
}

/** Borra lo que tenga más de KEEP_DAYS días: la base gratis no se llena. */
async function cleanup() {
  const m = me();
  if (!m) return;
  const limit = Number(dayKey(Date.now() - KEEP_DAYS * 86400000));
  const pids = Object.keys((await presence.call(`${m.url}/tel.json?shallow=true`, 'GET')) || {});
  for (const pid of pids) {
    const days = Object.keys((await presence.call(`${m.url}/tel/${pid}.json?shallow=true`, 'GET')) || {});
    for (const k of days) if (Number(k) < limit) await presence.call(`${m.url}/tel/${pid}/${k}.json`, 'DELETE').catch(() => {});
  }
  const ec = Object.keys((await presence.call(`${m.url}/errc.json?shallow=true`, 'GET')) || {});
  for (const k of ec) if (Number(k) < Number(dayKey(Date.now() - 3 * 86400000))) await presence.call(`${m.url}/errc/${k}.json`, 'DELETE').catch(() => {});
}

/** Lee el día de cada persona del plantel (sólo lo firmado por su clave). */
async function readDay(url, k) {
  const out = [];
  await Promise.all(access().getRoster().map(async (u) => {
    try {
      const rec = await presence.call(`${url}/tel/${identity.pidOf(u.pub)}/${k}.json`, 'GET');
      if (!rec || typeof rec.p !== 'string' || !identity.verify(u.pub, `tel|${rec.p}`, rec.s)) return;
      out.push({ name: u.name, d: JSON.parse(rec.p) });
    } catch { /* sin dato */ }
  }));
  return out;
}

/*
 * Todo lo que juntó cada persona en los últimos días, para el panel: un pedido por persona. Un día
 * ya firmado y comprobado no se vuelve a comprobar, y el resultado sirve por 3 minutos. Los números
 * se fuerzan a número y los textos se recortan: vienen de otras PCs.
 */
const statDays = new Map();
let statCache = { at: 0, value: null };
function cleanDay(k, d) {
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0), u = {}, e = {};
  for (const [f, n] of Object.entries(d.u || {}).slice(0, MAX_USES)) u[clip(f, 40)] = num(n);
  for (const [c, x] of Object.entries(d.e || {}).slice(0, MAX_ERRS)) if (x && typeof x === 'object') e[clip(c, 12)] = { g: CATS[x.g] ? x.g : 'bug', t: clip(x.t, 140), w: clip(x.w, 140), c: num(x.c), l: num(x.l), v: clip(x.v, 20) };
  return { k, v: clip(d.v, 20), fs: num(d.fs), fn: num(d.fn), fmin: num(d.fmin), min: num(d.min), ses: num(d.ses), gpu: clip(d.gpu, 60), u, e };
}
async function readStats() {
  if (statCache.value && Date.now() - statCache.at < 180000) return statCache.value;
  const m = me();
  if (!m) return { people: {} };
  const limit = dayKey(Date.now() - KEEP_DAYS * 86400000), people = {}, live = new Set();
  await Promise.all(access().getRoster().map(async (u) => {
    const pid = identity.pidOf(u.pub), days = [];
    const raw = await presence.call(`${m.url}/tel/${pid}.json`, 'GET').catch(() => null);
    for (const [k, rec] of Object.entries(raw || {})) {
      if (k < limit || !rec || typeof rec.p !== 'string' || typeof rec.s !== 'string') continue;
      const id = `${pid}|${k}|${rec.s}`; live.add(id);
      if (!statDays.has(id)) {
        let day = null;
        try { if (identity.verify(u.pub, `tel|${rec.p}`, rec.s)) day = cleanDay(k, JSON.parse(rec.p)); } catch { /* dañado */ }
        statDays.set(id, day);
      }
      if (statDays.get(id)) days.push(statDays.get(id));
    }
    people[u.name] = days.sort((a, b) => (a.k < b.k ? -1 : 1));
  }));
  for (const id of statDays.keys()) if (!live.has(id)) statDays.delete(id);
  statCache = { at: Date.now(), value: { people } };
  return statCache.value;
}

/** El parte del día, a las 23:55. Si la app estuvo cerrada a esa hora, sale el de ayer al abrirla. */
async function dailySummary() {
  const m = me();
  if (!m || !hooks().resumen) return;
  const now = new Date();
  const late = now.getHours() === 23 && now.getMinutes() >= 55;
  const targets = [dayKey(Date.now() - 86400000)];
  if (late) targets.push(dayKey());
  for (const k of targets) {
    const sent = await presence.call(`${m.url}/diagsum/${k}.json`, 'GET').catch(() => null);
    if (sent) continue;
    if (k === dayKey() && !late) continue;
    await presence.call(`${m.url}/diagsum/${k}.json`, 'PUT', Date.now());
    const day = await readDay(m.url, k);
    const fpsN = day.reduce((s, x) => s + (x.d.fn || 0), 0);
    const fpsAvg = fpsN ? Math.round(day.reduce((s, x) => s + (x.d.fs || 0), 0) / fpsN) : 0;
    const mins = Math.round(day.reduce((s, x) => s + (x.d.min || 0), 0));
    const errs = {};
    for (const x of day) for (const e of Object.values(x.d.e || {})) {
      const key = `${e.g}|${e.t}`;
      errs[key] = errs[key] || { ...e, c: 0, who: [] };
      errs[key].c += e.c; errs[key].who.push(x.name);
    }
    const errList = Object.values(errs).sort((a, b) => b.c - a.c);
    const byCat = {};
    for (const e of errList) byCat[e.g] = (byCat[e.g] || 0) + e.c;
    const uses = {};
    for (const x of day) for (const [f, n] of Object.entries(x.d.u || {})) uses[f] = (uses[f] || 0) + 1;
    const topUses = Object.entries(uses).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f, n]) => `${f} (${n})`).join(', ');
    const lowFps = day.filter((x) => x.d.fn && x.d.fs / x.d.fn < 250).map((x) => `${x.name} ${Math.round(x.d.fs / x.d.fn)}`);
    const roster = access().getRoster().map((u) => u.name);
    const came = new Set(day.map((x) => x.name));
    const pretty = `${k.slice(6, 8)}/${k.slice(4, 6)}`;
    const lines = [
      `📋 **Parte del ${pretty}**`,
      `👥 Entraron ${came.size} de ${roster.length} · ${Math.floor(mins / 60)} h ${mins % 60} min en sala entre todos`,
      `⚡ FPS promedio: ${fpsAvg || '—'}${lowFps.length ? ` · bajos: ${lowFps.join(', ')}` : ''}`,
      `🧯 Errores: ${errList.length ? Object.entries(byCat).map(([g, n]) => `${CATS[g]} ${n}`).join(' · ') : 'ninguno'}`
    ];
    for (const e of errList.slice(0, 3)) lines.push(`   • ${e.t} (${e.c}, ${[...new Set(e.who)].join(', ')})`);
    if (topUses) lines.push(`🎛️ Lo más usado: ${topUses}`);
    try {
      const trials = await require('./admin').readTrials();
      const soon = trials.filter((t) => t.end && t.end > Date.now() && t.end - Date.now() < 86400000).map((t) => t.name);
      if (soon.length) lines.push(`⏳ Pruebas que vencen en menos de 24 h: ${soon.join(', ')}`);
    } catch { /* sin pruebas */ }
    await post('resumen', lines.join('\n'), true);
  }
}

/* ── Panel: guardar webhooks y probarlos ───────────────────── */
function cleanHooks(raw, current) {
  const out = { ...(current || {}) };
  for (const c of CHANNELS) {
    const v = raw && typeof raw[c] === 'string' ? raw[c].trim() : null;
    if (v === null) continue;
    if (v === '') { continue; }
    if (v === '-') { delete out[c]; continue; }
    if (!HOOK_RE.test(v)) throw new Error(`El link de #${c} no es un webhook de Discord.`);
    out[c] = v;
  }
  return out;
}
async function testHooks(channels) {
  const ok = [];
  for (const c of channels) if (await post(c, `✅ Haxtral conectada a #${c}.`, true)) ok.push(c);
  return ok;
}

/** Avisos de claves (los dispara access.js). */
function keyEvent(kind, name, extra) {
  if (kind === 'shared') post('claves', `🔐 La clave de **${clip(name, 40)}** se intentó usar desde otra PC. Quedó bloqueada hasta que decidas en el panel.`);
  else if (kind === 'first') post('claves', `🆕 **${clip(name, 40)}** entró desde una PC nueva${extra ? ` (${extra})` : ''}.`);
  else if (kind === 'wrong') post('claves', `❌ Una PC probó claves incorrectas (${extra} intentos).`);
}

module.exports = { init, readStats, ready, shutdown, error, use, fps, setView, flush, post, keyEvent, cleanHooks, testHooks, CHANNELS, HOOK_RE, dayKey, codeOf };
