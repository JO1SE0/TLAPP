'use strict';

/**
 * Lista de acceso del equipo.
 *
 * El dueño publica un `access.json` en la raíz del repo (rama main):
 *
 *   {
 *     "enabled": false,
 *     "users": [ { "name": "Cuti", "hash": "<sha256 de la clave>" } ]
 *   }
 *
 * `enabled: false` (el valor de fábrica) deja pasar a todos: nadie se queda afuera
 * hasta que se active. Cada persona tiene su clave (la genera `tools/make-access-key.js`);
 * en el JSON sólo viaja el hash. Sacar a alguien = borrar su línea.
 *
 * Límites honestos: esto corre en la PC del jugador, así que alguien con ganas y
 * conocimientos puede saltearlo editando la app. Frena a quien no tiene clave y
 * permite revocar, no es seguridad de servidor.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const identity = require('./identity');
const presenceMod = require('./presence');
const fbauth = require('./fbauth');
const logins = require('./logins');

const ACCESS_URL = 'https://raw.githubusercontent.com/JO1SE0/TLAPP/main/access.json';
const FILE = 'access-state.json';
const TIMEOUT_MS = 10000;
const DEFAULT_GRACE_DAYS = 3;
const RECHECK_MS = 60 * 60 * 1000;
const DAY = 24 * 3600 * 1000;

let dir = null;
let saved = { key: '', enabled: null, name: '', validatedAt: 0, admin: null, device: '', trialKey: '', trialStart: 0, trialMins: 0, member: false };
let status = { state: 'ok', name: '', reason: '', notice: null };
/** Último anuncio del admin que se pudo leer (se conserva si después no hay conexión). */
let notice = null;
/** Plantel con llave pública y dirección de la base de presencia (de access.json). */
let roster = [];
let presence = '';
/** Servidores para la voz (STUN/TURN) que puede publicar el club en access.json → `voiceIce`. */
let voiceIce = [];
/** Versión de esta app (para la «versión mínima»). La pasa main al iniciar. */
let appVersion = '0.0.0';
/** Última lista de GitHub que se pudo leer, para reevaluar sin volver a bajarla. */
let lastList = null;
/** Lo que manda: la lista oficial firmada por el admin si la hay, y si no access.json. */
let eff = { enabled: false, users: [], notices: [], minVersion: '', minMessage: '', captains: [], legacyNotice: null, seq: 0, source: 'github', removed: [], forceUpdate: false, history: [], bannedPcs: [] };
const ADMIN_POLL_MS = 60 * 1000;
const NOTICE_TICK_MS = 30 * 1000;
const HEX64 = /^[0-9a-f]{64}$/i;
let timer = null;
let onChange = () => {};

const normalize = identity.normalizeKey;
const hashKey = identity.hashKey;

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
    saved = { key: String(j.key || ''), enabled: j.enabled === true ? true : j.enabled === false ? false : null,
      name: String(j.name || ''), validatedAt: Number(j.validatedAt) || 0,
      admin: j.admin && typeof j.admin.p === 'string' && typeof j.admin.s === 'string' ? { p: j.admin.p, s: j.admin.s } : null,
      device: /^[0-9a-f]{16}$/.test(String(j.device || '')) ? String(j.device) : '', failed: Number(j.failed) || 0,
      trialKey: String(j.trialKey || ''), trialStart: Number(j.trialStart) || 0, trialMins: Number(j.trialMins) || 0, member: j.member === true };
  } catch { /* primera vez */ }
}

function persist() {
  try { fs.writeFileSync(path.join(dir, FILE), JSON.stringify(saved), 'utf8'); } catch { /* sin disco: dura la sesión */ }
}

async function fetchList() {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ACCESS_URL}?t=${Date.now()}`, { signal: controller.signal, headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    if (!j || typeof j !== 'object') throw new Error('formato');
    return j;
  } finally { clearTimeout(t); }
}

/** Un anuncio válido: texto corto, sólo texto (la interfaz lo muestra sin HTML). */
function cleanNotice(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string' || !raw.text.trim()) return null;
  const text = raw.text.trim().slice(0, 600);
  const id = String(raw.id || crypto.createHash('sha1').update(text).digest('hex').slice(0, 10)).slice(0, 40);
  return { id, title: String(raw.title || '').trim().slice(0, 80), text };
}

/* ── Lista oficial del admin (Firebase) ───────────────────────────────
 * El admin firma con su clave un documento con la lista de acceso, los avisos y la
 * versión mínima, y lo deja en `admin/state`. Acá sólo se acepta si la firma
 * es de alguno de los `captains` de access.json y su `seq` no retrocede.
 * Si Firebase no responde o no hay nada, se usa lo último verificado y, en su
 * defecto, access.json: nunca queda la app sin lista.
 */
const toNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function verifiedDoc(raw, captains) {
  if (!raw || typeof raw.p !== 'string' || typeof raw.s !== 'string') return null;
  for (const pub of captains) {
    if (!identity.verify(pub, raw.p, raw.s)) continue;
    try {
      const d = JSON.parse(raw.p);
      if (d && Number.isInteger(d.seq) && Array.isArray(d.users)) return d;
    } catch { /* firma buena pero contenido roto: se ignora */ }
  }
  return null;
}

/** La base contestó «no tenés permiso» la última vez que se pidió la lista (reglas cerradas). */
let denied = false;
async function fetchAdminRaw(url) {
  try {
    const raw = await presenceMod.call(`${url}/admin/state.json?t=${Date.now()}`, 'GET');
    denied = false;
    return raw;
  } catch (err) {
    denied = fbauth.enabled() && (err.status === 401 || err.status === 403);
    throw err;
  }
}

/* ── La cuenta en la base (ver fbauth.js) ─────────────────────────────
 * → { state: 'off' | 'ok' | 'none' | 'error', member }. `member`: el admin ya la habilitó. */
async function enterBase(key) {
  const url = presenceMod.cleanUrl(presence);
  if (!url || !key || !fbauth.enabled()) return { state: 'off', member: false };
  const h = hashKey(key);
  const known = eff.users.some((u) => u && String(u.hash).toLowerCase() === h) ||
    ((lastList && lastList.users) || []).some((u) => u && String(u.hash).toLowerCase() === h);
  const state = await fbauth.login(key, known);
  if (state !== 'ok') return { state, member: false };
  const mid = fbauth.current();
  const id = identity.fromKey(key);
  try {
    const mine = await presenceMod.call(`${url}/who/${mid}.json`, 'GET');
    if (mine === id.pid) return { state, member: true };
    if (isCaptainKey(key)) { await presenceMod.call(`${url}/who/${mid}.json`, 'PUT', id.pid); return { state, member: true }; }
    const t = Date.now();
    await presenceMod.call(`${url}/claims/${mid}.json`, 'PUT', { p: id.pid, s: id.sign(fbauth.claimText(mid, t)), t });
  } catch { /* con las reglas de antes estas carpetas no existen: se sigue como siempre */ }
  return { state, member: false };
}

/** Webhooks de Discord de la lista del admin: sólo los que tienen forma de webhook. */
function cleanHooksDoc(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const re = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,120}$/;
  for (const c of ['crasheos', 'fallas', 'claves', 'versiones', 'resumen']) if (typeof raw[c] === 'string' && re.test(raw[c])) out[c] = raw[c];
  return out;
}
const diag = () => { try { return require('./diagnostics'); } catch { return null; } };

/** Arma `eff` con lo de GitHub y, encima, lo último verificado del admin. */
function rebuild(list) {
  const base = list || {};
  const captains = (Array.isArray(base.captains) ? base.captains : []).filter((p) => HEX64.test(String(p))).map((p) => String(p).toLowerCase());
  const d = captains.length ? verifiedDoc(saved.admin, captains) : null;
  if (d) {
    eff = {
      enabled: d.enabled === true,
      users: d.users.filter((u) => u && u.hash),
      notices: Array.isArray(d.notices) ? d.notices : [],
      minVersion: typeof d.minVersion === 'string' ? d.minVersion : '',
      minMessage: typeof d.minMessage === 'string' ? d.minMessage : '',
      captains, legacyNotice: null, seq: d.seq, source: 'captain',
      removed: Array.isArray(d.removed) ? d.removed : [],
      forceUpdate: d.forceUpdate === true,
      history: Array.isArray(d.history) ? d.history : [],
      hooks: cleanHooksDoc(d.hooks),
      bannedPcs: (Array.isArray(d.bannedPcs) ? d.bannedPcs : []).filter((x) => x && /^[0-9a-f]{16}$/.test(String(x.h))).slice(-100)
    };
  } else {
    eff = {
      enabled: base.enabled === true,
      users: Array.isArray(base.users) ? base.users : [],
      notices: [], minVersion: '', minMessage: '', captains,
      legacyNotice: cleanNotice(base.announcement), seq: 0, source: 'github', removed: [], forceUpdate: false, history: [], hooks: {}, bannedPcs: []
    };
  }
  roster = eff.users.filter((u) => u && HEX64.test(String(u.pub || ''))).map((u) => ({ name: String(u.name || '').slice(0, 40), pub: String(u.pub).toLowerCase(), trial: Number(u.trial) > 0, rep: u.rep === true, host: u.host === true, ext: u.ext === true || u.soc === true, soc: u.soc === true || u.ext === true,
    // Voz: el plantel la tiene salvo que el admin se la saque; los socios, sólo si el admin se la da.
    voz: (u.soc === true || u.ext === true) ? u.voz === true : u.voz !== false }));
  presence = typeof base.presence === 'string' ? base.presence : '';
  fbauth.configure({ apiKey: base.firebaseKey, base: presenceMod.cleanUrl(presence) });
  voiceIce = (Array.isArray(base.voiceIce) ? base.voiceIce : []).slice(0, 6).map((x) => {
    const urls = [].concat(x && x.urls || []).map(String).filter((u) => /^(stun|turns?):[^\s]{3,200}$/i.test(u)).slice(0, 4);
    if (!urls.length) return null;
    const out = { urls };
    if (typeof x.username === 'string') out.username = x.username.slice(0, 200);
    if (typeof x.credential === 'string') out.credential = x.credential.slice(0, 200);
    return out;
  }).filter(Boolean);
}

/** Baja lo del admin. Devuelve true si cambió algo respecto de lo guardado. */
async function refreshAdmin() {
  const url = presenceMod.cleanUrl(presence);
  if (!url || !eff.captains.length) return false;
  let raw;
  try { raw = await fetchAdminRaw(url); } catch { return false; }
  const d = verifiedDoc(raw, eff.captains);
  if (!d) return false;
  const have = saved.admin ? verifiedDoc(saved.admin, eff.captains) : null;
  if (have && d.seq < have.seq) return false; // una copia vieja no pisa a la nueva
  if (have && d.seq === have.seq && raw.p === saved.admin.p) return false;
  saved.admin = { p: raw.p, s: raw.s };
  persist();
  rebuild(lastList);
  return true;
}

/* ── Avisos con fecha ─────────────────────────────────────── */
const PERIOD = { daily: DAY, weekly: 7 * DAY };

/** Los avisos que corresponde mostrar AHORA. Los que se repiten tienen un id distinto por vez. */
function activeNotices(now, myName) {
  const out = [];
  const me = String(myName || '').trim().toLowerCase();
  for (const n of eff.notices) {
    if (!n || typeof n.text !== 'string' || !n.text.trim()) continue;
    // Mensaje directo: sólo lo ve la persona nombrada.
    if (n.to && String(n.to).trim().toLowerCase() !== me) continue;
    const at = toNum(n.at);
    let occ = at;
    let id = String(n.id || at);
    const step = PERIOD[n.repeat];
    if (step) {
      if (now < at) continue;
      occ = at + Math.floor((now - at) / step) * step;
      id = `${id}@${occ}`;
      if (now - occ > DAY) continue;
    } else if (now < at || now - at > 7 * DAY) continue;
    out.push({ id: id.slice(0, 60), title: String(n.title || '').slice(0, 80), text: n.text.trim().slice(0, 600), urgent: n.urgent === true, at: occ });
  }
  return out.sort((a, b) => b.at - a.at);
}

const cmpVersion = (a, b) => {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  return 0;
};

function isCaptainKey(key) {
  try { return !!key && eff.captains.includes(identity.fromKey(key).pub); } catch { return false; }
}

/** ¿Esta clave es de alguien ajeno al club? (el admin nunca) */
function isExternalKey(key) {
  try {
    if (!key) return false;
    const pub = identity.fromKey(key).pub;
    if (eff.captains.includes(pub)) return false;
    const me = eff.users.find((u) => u && String(u.pub || '').toLowerCase() === pub);
    return !!(me && (me.ext === true || me.soc === true));
  } catch { return false; }
}

/** ¿Esta clave es de un socio? (el admin nunca) */
function isSocioKey(key) {
  try {
    if (!key) return false;
    const pub = identity.fromKey(key).pub;
    if (eff.captains.includes(pub)) return false;
    const me = eff.users.find((u) => u && String(u.pub || '').toLowerCase() === pub);
    return !!(me && (me.soc === true || me.ext === true));
  } catch { return false; }
}

/** ¿Esta clave puede ver los informes? El admin siempre; los demás si él se lo dio. */
function reportsAllowed(key) {
  try {
    if (!key) return false;
    const pub = identity.fromKey(key).pub;
    if (eff.captains.includes(pub)) return true;
    const me = eff.users.find((u) => u && String(u.pub || '').toLowerCase() === pub);
    return !!(me && me.rep === true);
  } catch { return false; }
}

/** ¿Recibe las versiones beta? El admin siempre; los demás si él los anotó. */
function betaAllowed(key) {
  try {
    if (!key) return false;
    const pub = identity.fromKey(key).pub;
    if (eff.captains.includes(pub)) return true;
    const me = eff.users.find((u) => u && String(u.pub || '').toLowerCase() === pub);
    return !!(me && me.bt === true);
  } catch { return false; }
}

/** ¿Esta clave puede hostear internos? El admin siempre; los demás si él se lo dio. */
function hostAllowed(key) {
  try {
    if (!key) return false;
    const pub = identity.fromKey(key).pub;
    if (eff.captains.includes(pub)) return true;
    const me = eff.users.find((u) => u && String(u.pub || '').toLowerCase() === pub);
    return !!(me && me.host === true && me.ext !== true && me.soc !== true);
  } catch { return false; }
}

/** Las llaves públicas cuyos resultados de interno valen: el admin y los habilitados. */
function hostPubs() {
  const out = new Set((eff.captains || []).map((p) => String(p).toLowerCase()));
  for (const u of eff.users) if (u && u.host === true && u.ext !== true && u.soc !== true && HEX64.test(String(u.pub || ''))) out.add(String(u.pub).toLowerCase());
  return out;
}

function set(next) {
  const now = Date.now();
  const active = activeNotices(now, next.name);
  const urgent = active.find((n) => n.urgent && now - n.at < 2 * 3600 * 1000) || null;
  const normal = active.find((n) => !n.urgent) || null;
  next.notice = normal ? { id: normal.id, title: normal.title, text: normal.text } : (notice || eff.legacyNotice);
  next.urgent = urgent ? { id: urgent.id, title: urgent.title, text: urgent.text } : null;
  next.minVersion = eff.minVersion || '';
  next.captain = next.state === 'ok' && isCaptainKey(saved.key);
  next.forceUpdate = eff.forceUpdate === true;
  next.reports = next.state === 'ok' && reportsAllowed(saved.key);
  next.host = next.state === 'ok' && hostAllowed(saved.key);
  next.external = next.state === 'ok' && isExternalKey(saved.key);
  next.socio = next.state === 'ok' && isSocioKey(saved.key);
  next.trialEnd = next.state === 'ok' && saved.trialMins && saved.trialStart ? saved.trialStart + saved.trialMins * MIN : 0;
  const changed = next.state !== status.state || next.reason !== status.reason || next.name !== status.name ||
    JSON.stringify([next.notice, next.urgent, next.minVersion, next.captain, next.minMessage, next.forceUpdate, next.trialEnd, next.reports, next.external, next.host, next.socio]) !==
    JSON.stringify([status.notice, status.urgent, status.minVersion, status.captain, status.minMessage, status.forceUpdate, status.trialEnd, status.reports, status.external, status.host, status.socio]);
  status = next;
  if (changed) onChange(status);
}

/* ── Una clave, una PC ────────────────────────────────────────
 * La primera PC que usa una clave deja en Firebase `devices/<pid>` (firmado con esa clave).
 * Si después otra PC con la misma clave ve que ya hay una registrada, se bloquea y deja
 * una alerta para el admin, que puede liberarla (`epoch` + 1) o cambiar la clave.
 * El admin no se ata a una PC (así nunca se queda afuera de su propio panel).
 * Es una barrera del lado del cliente, como la lista: frena el uso compartido
 * normal, no a quien edite la app. Sin conexión con Firebase, deja pasar. */
let lastDev = null;
/** Cuándo se registró por primera vez la PC de la clave (la hora del servidor, firmada): arranca las pruebas. */
let devFirst = null;
function deviceId() {
  if (!saved.device) { saved.device = crypto.randomBytes(8).toString('hex'); persist(); }
  return saved.device;
}

/** Devuelve 'ok' | 'other-pc' (la clave es de otra PC) | 'shared' (alguien más la usó) | 'banned' (esta PC fue vetada). */
async function deviceCheck(me, candidate) {
  const url = presenceMod.cleanUrl(presence);
  if (!url || isCaptainKey(candidate)) return 'ok';
  const epoch = Number(me.epoch) || 0;
  const norm = normalize(candidate);
  const mine = deviceId();
  if (eff.bannedPcs.length) { const h = await logins.hardware(); if (h && eff.bannedPcs.some((x) => x.h === h)) return 'banned'; }
  if (Array.isArray(me.banned) && me.banned.includes(mine)) return 'banned';
  try {
    const id = identity.fromKey(candidate);
    if (lastDev && lastDev.key === norm && lastDev.epoch === epoch && Date.now() - lastDev.at < 10 * 60 * 1000) {
      return (await ownAlert(url, id, epoch)) ? 'shared' : 'ok'; // ya registrada: sólo se mira si hubo un intento ajeno
    }
    const rec = await presenceMod.call(`${url}/devices/${id.pid}.json`, 'GET');
    const valid = rec && typeof rec.d === 'string' && Number.isInteger(rec.e) && typeof rec.t === 'number' && typeof rec.s === 'string' &&
      identity.verify(id.pub, `dev|${rec.d}|${rec.e}|${rec.t}`, rec.s);
    if (valid && rec.e === epoch && rec.d !== mine) {
      const t = Date.now();
      presenceMod.call(`${url}/alerts/${id.pid}.json`, 'PUT', { d: mine, e: epoch, t, s: id.sign(`alert|${mine}|${epoch}|${t}`) }).catch(() => {});
      try { diag().keyEvent('shared', me.name); } catch { /* sin aviso */ }
      return 'other-pc';
    }
    if (!(valid && rec.e === epoch && rec.d === mine)) {
      const t = Date.now();
      await presenceMod.call(`${url}/devices/${id.pid}.json`, 'PUT', { d: mine, e: epoch, t, s: id.sign(`dev|${mine}|${epoch}|${t}`) });
      devFirst = { key: norm, t };
      try { diag().keyEvent('first', me.name, valid ? 'le liberaron la PC o cambió de PC' : 'primera vez'); } catch { /* sin aviso */ }
    } else if (await ownAlert(url, id, epoch)) {
      return 'shared'; // soy la PC dueña, pero otra intentó usar mi clave: los dos quedan frenados
    }
    if (valid && rec.e === epoch && rec.d === mine) devFirst = { key: norm, t: rec.t };
    lastDev = { key: norm, epoch, at: Date.now() };
    return 'ok';
  } catch { return 'ok'; }
}

/** ¿Hay una alerta vigente (de esta época) sobre mi clave? */
async function ownAlert(url, id, epoch) {
  const a = await presenceMod.call(`${url}/alerts/${id.pid}.json`, 'GET');
  return !!(a && typeof a.d === 'string' && Number.isInteger(a.e) && a.e === epoch && typeof a.t === 'number' && typeof a.s === 'string' &&
    identity.verify(id.pub, `alert|${a.d}|${a.e}|${a.t}`, a.s));
}

/** Una clave equivocada: se anota (por PC, sin la clave) para que el admin vea quién anda probando. */
function reportAttempt() {
  const url = presenceMod.cleanUrl(presence);
  if (!url) return;
  saved.failed = (Number(saved.failed) || 0) + 1;
  persist();
  presenceMod.call(`${url}/attempts/${deviceId()}.json`, 'PUT', { n: saved.failed, t: Date.now() }).catch(() => {});
  if ([3, 10, 25].includes(saved.failed)) { try { diag().keyEvent('wrong', '', saved.failed); } catch { /* sin aviso */ } }
}

/* ── Claves de prueba ─────────────────────────────────────────
 * Una clave con `trial` (minutos) en la lista del admin sirve ese tiempo, contado desde la
 * primera vez que se usó (la hora del registro de su PC en Firebase, o la local si no hay red).
 * Al vencer, la app se bloquea con «trial-ended». Es una barrera del lado del cliente, igual
 * que el resto: alguien que cambie la hora de su PC o edite la app la puede saltear.
 * Los de prueba no llevan la insignia del plantel (ver `trial` en presence.js). */
const MIN = 60 * 1000;

/** Arranque y fin de la prueba de esta clave, o null si no es de prueba. */
function trialInfo(me, norm) {
  const mins = Number(me && me.trial) || 0;
  if (mins <= 0) return null;
  let start = saved.trialKey === norm && saved.trialStart ? saved.trialStart : 0;
  const srv = devFirst && devFirst.key === norm ? devFirst.t : 0;
  if (srv && (!start || srv < start)) start = srv;
  if (!start) start = Date.now();
  return { start, mins, end: start + mins * MIN };
}

/** ¿La prueba guardada ya venció? (sin red: sólo con lo último que se supo) */
function trialExpired() {
  return !!(saved.trialMins && saved.trialStart && Date.now() >= saved.trialStart + saved.trialMins * MIN);
}

/** «ok», salvo que la app sea más vieja que la versión mínima que pidió el admin (él no se bloquea). */
function allow(name, candidate) {
  if (eff.minVersion && cmpVersion(appVersion, eff.minVersion) < 0 && !isCaptainKey(candidate || saved.key)) {
    return set({ state: 'locked', name: '', reason: 'outdated', minMessage: eff.minMessage || '' });
  }
  const r = set({ state: 'ok', name, reason: '' });
  setImmediate(() => {
    try { diag().ready(); } catch { /* sin datos */ }
    // Desde dónde se entró (ver logins.js): sólo con la base identificada.
    if (fbauth.current() && getKey()) logins.record({ base: presenceMod.cleanUrl(presence), key: getKey(), device: deviceId(), version: appVersion, call: presenceMod.call }).catch(() => {});
  });
  return r;
}

/** Decide con la lista (si hay) y lo guardado. `key` es opcional (clave recién tipeada). */
async function evaluate(key, opts) {
  let list = null;
  if (opts && opts.skipGithub) list = lastList;
  else { try { list = await fetchList(); } catch { list = null; } }
  const candidate = key != null ? key : saved.key;

  if (list) {
    lastList = list;
    rebuild(list);
    const base = await enterBase(candidate);
    if (!(opts && opts.skipGithub) || denied) await refreshAdmin();
    // Reglas cerradas y esta cuenta no está habilitada: no manda lo guardado (si no,
    // a quien se quitó le seguiría sirviendo la última lista que alcanzó a leer).
    if (denied && candidate && base.state !== 'error' && base.state !== 'off' && !isCaptainKey(candidate)) {
      const was = saved.member && key == null;
      if (base.state === 'none' && key != null) reportAttempt();
      if (base.state === 'ok') saved = { ...saved, key: normalize(candidate) };
      saved.validatedAt = 0;
      persist();
      return set({ state: 'locked', name: '', reason: was ? 'revoked' : base.state === 'ok' ? 'pending' : 'bad-key' });
    }
    notice = null;
    const enabled = eff.enabled;
    saved.enabled = enabled;
    if (!enabled) { saved.validatedAt = Date.now(); persist(); return allow(saved.name, candidate); }
    const users = eff.users;
    const h = candidate ? hashKey(candidate) : '';
    const me = h && users.find((u) => u && String(u.hash).toLowerCase() === h);
    if (me) {
      const dev = await deviceCheck(me, candidate);
      if (dev !== 'ok') {
        // Se guarda la clave (sin darla por validada): cuando el admin resuelva, entra sola.
        saved = { ...saved, key: normalize(candidate), name: String(me.name || ''), validatedAt: 0 };
        persist();
        lastDev = null;
        return set({ state: 'locked', name: '', reason: dev });
      }
      const tr = trialInfo(me, normalize(candidate));
      saved = { key: normalize(candidate), enabled: true, name: String(me.name || ''), validatedAt: Date.now(), admin: saved.admin, device: saved.device, failed: saved.failed,
        trialKey: tr ? normalize(candidate) : '', trialStart: tr ? tr.start : 0, trialMins: tr ? tr.mins : 0, member: base.member };
      if (tr && Date.now() >= tr.end) {
        saved.validatedAt = 0;
        persist();
        return set({ state: 'locked', name: '', reason: 'trial-ended' });
      }
      persist();
      return allow(saved.name, candidate);
    }
    if (saved.key && key == null) { saved.validatedAt = 0; persist(); }
    if (key != null && candidate) reportAttempt();
    return set({ state: 'locked', name: '', reason: candidate ? (key != null ? 'bad-key' : 'revoked') : 'need-key' });
  }

  // Sin conexión con la lista.
  if (saved.enabled === false) return allow(saved.name, candidate);
  if (saved.enabled === null) return set({ state: 'ok', name: '', reason: '' }); // nunca se supo que estuviera activa
  const graceMs = DEFAULT_GRACE_DAYS * DAY;
  if (saved.key && saved.validatedAt && Date.now() - saved.validatedAt < graceMs) {
    if (trialExpired()) return set({ state: 'locked', name: '', reason: 'trial-ended' });
    return allow(saved.name, candidate);
  }
  return set({ state: 'locked', name: '', reason: key != null ? 'offline' : saved.key ? 'expired' : 'need-key' });
}

function init(userDataDir, cb, version) {
  dir = userDataDir;
  if (version) appVersion = String(version);
  if (cb) onChange = cb;
  load();
  // Hasta saber algo, se parte de lo guardado: si estaba activa y sin clave, cerrado.
  if (saved.enabled === true && !(saved.key && saved.validatedAt)) status = { state: 'locked', name: '', reason: 'need-key' };
  const run = () => evaluate(null).catch(() => {});
  const first = run();
  timer = setInterval(run, RECHECK_MS);
  if (timer.unref) timer.unref();
  // Lo del admin se mira cada minuto (avisos urgentes, bajas, versión mínima)…
  const poll = async () => {
    if (lastList && await refreshAdmin()) { await evaluate(null, { skipGithub: true }); return; }
    // Bloqueada por la PC o por una clave compartida: se reintenta sola, para entrar apenas el admin resuelva.
    if (lastList && denied && status.state === 'ok') { await evaluate(null, { skipGithub: true }); return; }
    if (lastList && status.state === 'locked' && ['shared', 'other-pc', 'pending', 'revoked'].includes(status.reason)) { await evaluate(null, { skipGithub: true }); return; }
    // Si otra PC usó mi clave, esta también se frena (sin esperar a la próxima revisión de la hora).
    if (lastList && status.state === 'ok' && saved.key && saved.enabled && !isCaptainKey(saved.key)) {
      const url = presenceMod.cleanUrl(presence);
      const me = eff.users.find((u) => u && String(u.hash).toLowerCase() === hashKey(saved.key));
      if (url && me) {
        try { if (await ownAlert(url, identity.fromKey(saved.key), Number(me.epoch) || 0)) { lastDev = null; await evaluate(null, { skipGithub: true }); } } catch { /* sin red */ }
      }
    }
  };
  const t2 = setInterval(() => { poll().catch(() => {}); }, ADMIN_POLL_MS);
  // …y cada medio minuto se recalcula qué aviso toca según la hora, sin red.
  const t3 = setInterval(() => {
    // Una prueba vencida corta la sesión sin esperar la revisión de la hora.
    if (status.state === 'ok' && trialExpired()) { evaluate(null, { skipGithub: true }).catch(() => {}); return; }
    if (lastList) set({ ...status });
  }, NOTICE_TICK_MS);
  if (t2.unref) t2.unref();
  if (t3.unref) t3.unref();
  return first;
}

const get = () => status;
const isLocked = () => status.state === 'locked';
const submit = async (key) => { await evaluate(String(key || '')); return status; };
const recheck = async () => { await evaluate(null); return status; };

/** Clave guardada de esta persona (sólo si entró con una válida). */
const getKey = () => (status.state === 'ok' && saved.key && saved.enabled ? saved.key : '');
const getRoster = () => roster;
const presenceUrl = () => presence;
const getVoiceIce = () => voiceIce.map((x) => ({ ...x }));

/** Copia de lo que rige hoy (para el panel del admin). */
const getEffective = () => JSON.parse(JSON.stringify({
  enabled: eff.enabled, users: eff.users, notices: eff.notices, minVersion: eff.minVersion, minMessage: eff.minMessage,
  seq: eff.seq, source: eff.source, captains: eff.captains, removed: eff.removed, forceUpdate: eff.forceUpdate, history: eff.history, hooks: eff.hooks || {}, bannedPcs: eff.bannedPcs || []
}));
const isCaptain = () => !!status.captain;
const canReports = () => !!status.reports;
const canHost = () => !!status.host;
const isBeta = () => status.state === 'ok' && betaAllowed(saved.key);
/** Si la base ya está cerrada a los de afuera: 'off' sin configurar, 'open' o 'closed'. */
async function baseState() {
  const url = presenceMod.cleanUrl(presence);
  if (!url || !fbauth.enabled()) return 'off';
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), TIMEOUT_MS);
  try { const res = await fetch(`${url}/admin/state/s.json`, { signal: c.signal }); return res.status === 401 || res.status === 403 ? 'closed' : res.ok ? 'open' : 'off'; }
  catch { return 'off'; } finally { clearTimeout(t); }
}
const isExternal = () => !!status.external;
const isSocio = () => !!status.socio;
/** El admin acaba de publicar: se adopta al instante, sin esperar el próximo minuto. */
async function adoptAdmin(raw) {
  if (!lastList) return;
  saved.admin = { p: raw.p, s: raw.s };
  persist();
  rebuild(lastList);
  await evaluate(null, { skipGithub: true });
}

module.exports = { getEffective, isCaptain, canReports, canHost, isBeta, baseState, hostPubs, isExternal, isSocio, adoptAdmin, getKey, getRoster, presenceUrl, getVoiceIce, init, get, isLocked, submit, recheck, hashKey, normalize, ACCESS_URL };
