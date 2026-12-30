'use strict';

/**
 * Acciones del admin: cada una arma la lista oficial nueva (acceso, avisos,
 * versión mínima), la firma con la clave del admin y la deja en Firebase.
 * Las apps de los demás sólo la aceptan si la firma es de un admin de access.json.
 */

const identity = require('./identity');
const presence = require('./presence');
const access = require('./access');
const kick = require('./kick');
const fbauth = require('./fbauth');
const fbrules = require('./fbrules');
const logins = require('./logins');
/** Tope de admin/state/p en las reglas de Firebase (dejar un poco de margen). */
const STATE_MAX = 58000;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I
const crypto = require('crypto');

function newKey() {
  const part = () => Array.from(crypto.randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `TL-${part()}-${part()}-${part()}`;
}

const TRIAL_MAX_MIN = 30 * 24 * 60;

const fmtMin = (m) => (m % 1440 === 0 ? `${m / 1440} d` : m % 60 === 0 ? `${m / 60} h` : m > 90 ? `${Math.round(m / 60)} h` : `${m} min`);

const cleanText = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);

const fmtDate = (ms) => new Date(ms).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });

/** Una línea legible para el historial. `who` es la persona afectada, si hay. */
function describe(action, extra) {
  const n = String(action.name || '');
  switch (action.type) {
    case 'addUser': return { text: `Agregó a ${extra ? extra.name : n}`, who: extra ? extra.name : n };
    case 'setReports': return { text: action.value === true ? `Le dio acceso a los informes a ${n}` : `Le sacó el acceso a los informes a ${n}`, who: n };
    case 'setHost': return { text: action.value === true ? `Le dio permiso para hostear internos a ${n}` : `Le sacó el permiso para hostear internos a ${n}`, who: n };
    case 'setExternal': return { text: action.value === true ? `Marcó a ${n} como ajeno al club` : `Marcó a ${n} como parte del club`, who: n };
    case 'setVoice': return { text: action.value === true ? `Le habilitó la voz a ${n}` : `Le sacó la voz a ${n}`, who: n };
    case 'setSocio': return { text: action.value === true ? `Catalogó a ${n} como socio` : `Sacó a ${n} de socios`, who: n };
    case 'addTrial': return { text: `Creó una clave de prueba para ${extra ? extra.name : n} (${fmtMin(Math.round(Number(action.minutes)) || 0)})`, who: extra ? extra.name : n };
    case 'setTrial': return { text: Math.round(Number(action.minutes)) === 0 ? `Pasó a ${n} de prueba a acceso común` : `Cambió la prueba de ${n} a ${fmtMin(Math.round(Number(action.minutes)) || 0)}`, who: n };
    case 'removeUser': return { text: `Quitó a ${n}`, who: n };
    case 'restoreUser': return { text: `Reactivó a ${n}`, who: n };
    case 'changeKey': return { text: `Cambió la clave de ${n}`, who: n };
    case 'resetDevice': return { text: `Liberó la PC de ${n}${action.banDevice ? ' y vetó la PC que la usó sin permiso' : ''}`, who: n };
    case 'setEnabled': return { text: action.value === true ? 'Activó la lista de acceso' : 'Pausó la lista de acceso', who: '' };
    case 'setForceUpdate': return { text: action.value === true ? 'Activó la actualización obligatoria' : 'Apagó la actualización obligatoria', who: '' };
    case 'setMinVersion': return { text: action.version ? `Versión mínima: v${action.version}` : 'Quitó la versión mínima', who: '' };
    case 'addNotice': {
      const when = Number(action.at) > Date.now() ? ` (programado ${fmtDate(Number(action.at))})` : '';
      const to = cleanText(action.to, 40);
      return { text: `${to ? `Mensaje a ${to}` : action.urgent ? 'Aviso URGENTE' : 'Aviso'}: ${cleanText(action.title || action.text, 50)}${when}`, who: to };
    }
    case 'removeNotice': return { text: 'Borró un aviso', who: '' };
    case 'setBeta': return { text: action.value === true ? `Anotó a ${n} en las versiones beta` : `Sacó a ${n} de las versiones beta`, who: n };
    case 'banPc': return { text: `Vetó la PC de ${n}`, who: n };
    case 'unbanPc': return { text: `Levantó el veto de la PC de ${n}`, who: n };
    case 'setHooks': return { text: 'Cambió los avisos a Discord', who: '' };
    case 'kick': return { text: `${action.mode === 'app' ? `Le cerró la app a ${n}` : `Sacó a ${n} de la sala`}${cleanText(action.why, 120) ? ` («${cleanText(action.why, 120)}»)` : ''}`, who: n };
    default: return { text: String(action.type || 'Acción'), who: '' };
  }
}

/** Para deshacer: lo último que se hizo, mientras la app siga abierta (15 min). */
let undoSnap = null;
const UNDO_MS = 15 * 60 * 1000;
const SNAP_KEYS = ['enabled', 'users', 'removed', 'notices', 'minVersion', 'minMessage', 'forceUpdate', 'history', 'hooks', 'bannedPcs'];
const snapshotOf = (cur) => JSON.parse(JSON.stringify(SNAP_KEYS.reduce((o, k) => { o[k] = cur[k]; return o; }, {})));
const undoInfo = () => (undoSnap && Date.now() - undoSnap.at < UNDO_MS ? { label: undoSnap.label, at: undoSnap.at } : null);

/** Aplica una acción sobre la lista vigente. Devuelve { doc, extra }. */
function applyAction(cur, action, myPub) {
  const doc = {
    enabled: cur.enabled === true,
    users: cur.users.map((u) => ({ name: u.name, hash: u.hash, pub: u.pub, epoch: Number(u.epoch) || 0, banned: Array.isArray(u.banned) ? u.banned.slice(-5) : [], ...(Number(u.trial) > 0 ? { trial: Number(u.trial) } : {}), ...(u.rep === true ? { rep: true } : {}), ...(u.host === true ? { host: true } : {}), ...(u.ext === true ? { ext: true } : {}), ...(u.soc === true ? { soc: true } : {}), ...(typeof u.voz === 'boolean' ? { voz: u.voz } : {}), ...(u.bt === true ? { bt: true } : {}) })),
    removed: (cur.removed || []).slice(),
    notices: cur.notices.slice(),
    minVersion: cur.minVersion || '',
    minMessage: cur.minMessage || '',
    forceUpdate: cur.source === 'captain' ? cur.forceUpdate === true : false,
    history: (cur.history || []).slice(-199),
    hooks: { ...(cur.hooks || {}) },
    bannedPcs: (cur.bannedPcs || []).slice(-100)
  };
  let extra = null;
  switch (action && action.type) {
    case 'addUser': {
      const name = cleanText(action.name, 30);
      if (!name) throw new Error('Falta el nombre.');
      const taken = (u) => String(u.name).toLowerCase() === name.toLowerCase();
      if (doc.users.some(taken) || doc.removed.some(taken)) throw new Error(`Ya existe "${name}" (si la quitaste, reactivala desde "Quitados").`);
      const key = newKey();
      doc.users.push({ name, hash: identity.hashKey(key), pub: identity.fromKey(key).pub, epoch: 0 });
      extra = { key, name };
      break;
    }
    case 'addTrial': {
      const name = cleanText(action.name, 30);
      if (!name) throw new Error('Falta el nombre.');
      const minutes = Math.round(Number(action.minutes));
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > TRIAL_MAX_MIN) throw new Error('El tiempo de prueba tiene que ir de 5 minutos a 30 días.');
      const taken = (u) => String(u.name).toLowerCase() === name.toLowerCase();
      if (doc.users.some(taken) || doc.removed.some(taken)) throw new Error(`Ya existe "${name}" (si la quitaste, reactivala desde "Quitados").`);
      const key = newKey();
      doc.users.push({ name, hash: identity.hashKey(key), pub: identity.fromKey(key).pub, epoch: 0, trial: minutes });
      extra = { key, name, minutes };
      break;
    }
    case 'setExternal': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (target.pub === myPub) throw new Error('Vos sos el admin, no podés marcarte como ajeno.');
      if (action.value === true) { target.ext = true; delete target.rep; delete target.host; } else delete target.ext;
      break;
    }
    case 'setSocio': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (target.pub === myPub) throw new Error('Vos sos el admin, no podés marcarte como socio.');
      if (action.value === true) { target.soc = true; delete target.rep; delete target.host; } else { delete target.soc; delete target.ext; }
      delete target.voz; // vuelve a lo de fábrica: con voz si es del plantel, sin voz si es socio
      break;
    }
    case 'setVoice': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      target.voz = action.value === true;
      break;
    }
    case 'setReports': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (action.value === true) target.rep = true; else delete target.rep;
      break;
    }
    case 'setHost': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (target.ext === true || target.soc === true) throw new Error('Esa persona es socio: los socios no hostean.');
      if (action.value === true) target.host = true; else delete target.host;
      break;
    }
    case 'setTrial': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (!(Number(target.trial) > 0)) throw new Error('Esa persona no tiene una clave de prueba.');
      const minutes = Math.round(Number(action.minutes));
      // 0 = la prueba pasa a ser un acceso común (sin vencimiento).
      if (minutes === 0) { delete target.trial; break; }
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > TRIAL_MAX_MIN) throw new Error('El tiempo de prueba tiene que ir de 5 minutos a 30 días.');
      target.trial = minutes;
      break;
    }
    case 'removeUser': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (target.pub === myPub) throw new Error('No podés sacarte a vos mismo.');
      doc.users = doc.users.filter((u) => u !== target);
      doc.removed = [...doc.removed.filter((u) => u.name !== target.name), { name: target.name, hash: target.hash, pub: target.pub, epoch: target.epoch, banned: target.banned || [], trial: target.trial || 0, rep: target.rep === true, host: target.host === true, ext: target.ext === true, soc: target.soc === true, ...(typeof target.voz === 'boolean' ? { voz: target.voz } : {}), ...(target.bt === true ? { bt: true } : {}), at: Date.now() }].slice(-100);
      break;
    }
    case 'restoreUser': {
      const back = doc.removed.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!back) throw new Error('No encontré a esa persona entre los quitados.');
      doc.removed = doc.removed.filter((u) => u !== back);
      doc.users.push({ name: back.name, hash: back.hash, pub: back.pub, epoch: (Number(back.epoch) || 0) + 1, banned: back.banned || [], ...(Number(back.trial) > 0 ? { trial: Number(back.trial) } : {}), ...(back.rep === true ? { rep: true } : {}), ...(back.host === true ? { host: true } : {}), ...(back.ext === true ? { ext: true } : {}), ...(back.soc === true ? { soc: true } : {}), ...(typeof back.voz === 'boolean' ? { voz: back.voz } : {}), ...(back.bt === true ? { bt: true } : {}) });
      break;
    }
    case 'changeKey': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (target.pub === myPub) throw new Error('Tu clave de admin no se cambia desde acá.');
      const key = newKey();
      target.hash = identity.hashKey(key);
      target.pub = identity.fromKey(key).pub;
      target.epoch = (Number(target.epoch) || 0) + 1;
      extra = { key, name: target.name };
      break;
    }
    case 'resetDevice': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      target.epoch = (Number(target.epoch) || 0) + 1;
      // Con `banDevice`: la PC que intentó usar la clave queda vetada para siempre.
      if (/^[0-9a-f]{16}$/.test(String(action.banDevice || ''))) target.banned = [...(target.banned || []), String(action.banDevice)].slice(-5);
      break;
    }
    case 'setEnabled':
      doc.enabled = action.value === true;
      break;
    case 'kick': // no cambia la lista: sólo queda anotado en el historial
      break;
    case 'addNotice': {
      const text = cleanText(action.text, 600);
      if (!text) throw new Error('Escribí el texto del aviso.');
      const at = Number(action.at);
      doc.notices.push({
        id: Date.now().toString(36),
        title: cleanText(action.title, 80),
        text,
        at: Number.isFinite(at) && at > 0 ? at : Date.now(),
        repeat: action.repeat === 'daily' || action.repeat === 'weekly' ? action.repeat : null,
        urgent: action.urgent === true,
        to: cleanText(action.to, 40)
      });
      doc.notices = doc.notices.slice(-60);
      break;
    }
    case 'removeNotice':
      doc.notices = doc.notices.filter((n) => String(n.id) !== String(action.id));
      break;
    case 'setBeta': {
      const target = doc.users.find((u) => String(u.name).toLowerCase() === String(action.name || '').toLowerCase());
      if (!target) throw new Error('No encontré a esa persona.');
      if (action.value === true) target.bt = true; else delete target.bt;
      break;
    }
    case 'banPc': {
      const h = String(action.pc || '');
      if (!/^[0-9a-f]{16}$/.test(h)) throw new Error('No tengo la huella de esa PC.');
      if (h === action.myPc) throw new Error('Esa es tu PC: no la podés vetar.');
      doc.bannedPcs = [...doc.bannedPcs.filter((x) => x.h !== h), { h, n: cleanText(action.name, 30), t: Date.now() }].slice(-100);
      break;
    }
    case 'unbanPc':
      doc.bannedPcs = doc.bannedPcs.filter((x) => x.h !== String(action.pc || ''));
      break;
    case 'setHooks':
      doc.hooks = require('./diagnostics').cleanHooks(action.hooks, doc.hooks);
      break;
    case 'setForceUpdate':
      doc.forceUpdate = action.value === true;
      break;
    case 'setMinVersion': {
      const v = cleanText(action.version, 20);
      if (v && !/^\d+\.\d+\.\d+$/.test(v)) throw new Error('La versión tiene que ser como 1.0.49.');
      doc.minVersion = v;
      doc.minMessage = cleanText(action.message, 200);
      break;
    }
    default:
      throw new Error('Acción desconocida.');
  }
  return { doc, extra };
}

async function run(action) {
  if (!access.isCaptain()) throw new Error('Sólo el admin puede hacer esto.');
  const url = presence.cleanUrl(access.presenceUrl());
  const key = access.getKey();
  if (!url || !key) throw new Error('No hay conexión con la base de datos del club.');
  const id = identity.fromKey(key);
  const cur = access.getEffective();
  const alertPid = (name) => {
    const u = cur.users.find((x) => String(x.name).toLowerCase() === String((action && action.name) || '').toLowerCase());
    return u && u.pub ? identity.pidOf(u.pub) : null;
  };
  if (action && action.type === 'dismissAlert') {
    const pid = alertPid();
    if (pid) await presence.call(`${url}/alerts/${pid}.json`, 'DELETE');
    return { doc: cur, extra: null };
  }
  let doc;
  let extra = null;
  let entry;
  if (action && action.type === 'banPc') action = { ...action, myPc: await logins.hardware() };
  if (action && action.type === 'kick') await kick.send(action.name, action.mode, action.why);
  if (action && action.type === 'undo') {
    if (!undoInfo()) throw new Error('Ya no hay nada para deshacer.');
    doc = { ...JSON.parse(JSON.stringify(undoSnap.snap)) };
    entry = { text: `Deshizo: ${undoSnap.label}`, who: undoSnap.who || '' };
  } else {
    ({ doc, extra } = applyAction(cur, action, id.pub));
    entry = describe(action, extra);
  }
  const before = snapshotOf(cur);
  doc.history = [...(doc.history || []), { t: Date.now(), text: entry.text, who: entry.who }].slice(-200);
  doc.seq = (cur.seq || 0) + 1;
  doc.ts = Date.now();
  // La base acepta hasta STATE_MAX caracteres (reglas: admin/state/p). Con mucho
  // plantel y mucho historial se podía pasar y el cambio fallaba: se recorta el
  // historial (lo más viejo) hasta que entre.
  let p = JSON.stringify(doc);
  while (p.length > STATE_MAX && doc.history.length > 20) {
    doc.history = doc.history.slice(Math.ceil(doc.history.length / 4));
    p = JSON.stringify(doc);
  }
  if (p.length > STATE_MAX) throw new Error('La lista del club quedó demasiado grande para la base. Borrá avisos viejos o gente de «Quitados».');
  const raw = { p, s: id.sign(p) };
  await presence.call(`${url}/admin/state.json`, 'PUT', raw);
  await access.adoptAdmin(raw);
  if (extra && extra.key) await enableKey(url, extra.key).catch(() => {});
  if (['removeUser', 'changeKey', 'undo'].includes(action.type)) syncAccounts().catch(() => {});
  if (action.type !== 'kick') undoSnap = action.type === 'undo' ? null : { snap: before, label: entry.text, who: entry.who, at: Date.now() };
  // Liberada la PC o cambiada la clave, la alerta ya no corresponde.
  if (action.type === 'resetDevice' || action.type === 'changeKey') {
    const pid = alertPid();
    if (pid) presence.call(`${url}/alerts/${pid}.json`, 'DELETE').catch(() => {});
  }
  return { doc: access.getEffective(), extra };
}

/** Una clave nueva queda habilitada en la base en el acto (ver fbauth.js). */
async function enableKey(url, key) {
  if (!fbauth.enabled()) return;
  await fbauth.ensure(key);
  await presence.call(`${url}/who/${fbauth.midOf(key)}.json`, 'PUT', identity.fromKey(key).pid);
}

/**
 * Pone al día quién puede usar la base: habilita a los que se presentaron con su
 * clave (la firma tiene que ser de alguien de la lista) y saca a los que ya no están.
 * Corre sola cada minuto en la app del admin.
 */
async function syncAccounts() {
  const url = presence.cleanUrl(access.presenceUrl());
  if (!access.isCaptain() || !url || !fbauth.enabled() || !fbauth.current()) return null;
  const cur = access.getEffective();
  const pubs = new Map();
  for (const u of cur.users) if (u && u.pub) pubs.set(identity.pidOf(u.pub), String(u.pub));
  for (const p of cur.captains) pubs.set(identity.pidOf(p), p);
  const [claims, who] = await Promise.all([presence.call(`${url}/claims.json`, 'GET'), presence.call(`${url}/who.json`, 'GET')]);
  const have = { ...(who || {}) };
  for (const [mid, c] of Object.entries(claims || {})) {
    const pub = c && pubs.get(c.p);
    if (!/^[0-9a-f]{32}$/.test(mid) || !pub || !identity.verify(pub, fbauth.claimText(mid, c.t), c.s)) continue;
    await presence.call(`${url}/who/${mid}.json`, 'PUT', c.p);
    have[mid] = c.p;
    await presence.call(`${url}/claims/${mid}.json`, 'DELETE');
  }
  for (const [mid, pid] of Object.entries(have)) {
    if (pubs.has(pid)) continue;
    await presence.call(`${url}/who/${mid}.json`, 'DELETE');
    delete have[mid];
  }
  return new Set(Object.values(have));
}

/** Todo lo de la pestaña Seguridad: quién entra desde dónde, qué llama la atención y cómo está la base. */
async function readSecurity(official) {
  if (!access.isCaptain()) throw new Error('Sólo el admin puede hacer esto.');
  const url = presence.cleanUrl(access.presenceUrl());
  const cur = access.getEffective();
  const myPid = identity.fromKey(access.getKey()).pid;
  const base = await access.baseState();
  const [ready, raw] = await Promise.all([
    syncAccounts().catch(() => null),
    base === 'off' ? {} : presence.call(`${url}/logins.json`, 'GET').catch(() => ({}))
  ]);
  const people = cur.users.filter((u) => u && u.pub).map((u) => {
    const pid = identity.pidOf(u.pub);
    return { name: u.name, self: pid === myPid, beta: u.bt === true, ready: !!(ready && ready.has(pid)), list: logins.verified(u.pub, (raw || {})[pid]).slice(0, 60) };
  });
  return { base, rulesReady: !!ready, people, warnings: logins.warnings(people, official || {}), bannedPcs: cur.bannedPcs, myPc: await logins.hardware() };
}

/** Las reglas para pegar en Firebase, con la cuenta de este admin adentro. */
function rulesText(closed) {
  if (!access.isCaptain()) throw new Error('Sólo el admin puede hacer esto.');
  return fbrules.text(fbauth.midOf(access.getKey()), closed === true);
}

/** Borra las entradas de más de 21 días. */
async function cleanLogins() {
  const url = presence.cleanUrl(access.presenceUrl());
  if (!access.isCaptain() || !url || !fbauth.current()) return;
  const raw = (await presence.call(`${url}/logins.json`, 'GET')) || {};
  for (const [pid, list] of Object.entries(raw)) for (const [id, e] of Object.entries(list || {})) {
    if (!e || !(Date.now() - Number(e.t) < logins.KEEP_MS)) await presence.call(`${url}/logins/${pid}/${id}.json`, 'DELETE').catch(() => {});
  }
}

/** Alertas de «esta clave se usó desde otra PC», ya verificadas contra la llave de cada persona. */
async function readAlerts() {
  const url = presence.cleanUrl(access.presenceUrl());
  if (!url) return [];
  const data = (await presence.call(`${url}/alerts.json`, 'GET')) || {};
  const out = [];
  for (const u of access.getRoster()) {
    const e = data[identity.pidOf(u.pub)];
    if (e && typeof e.d === 'string' && Number.isInteger(e.e) && typeof e.t === 'number' && typeof e.s === 'string' && identity.verify(u.pub, `alert|${e.d}|${e.e}|${e.t}`, e.s)) {
      out.push({ name: u.name, at: e.t, device: e.d });
    }
  }
  return out.sort((x, y) => y.at - x.at);
}

/** PCs que probaron claves incorrectas: { device, n, at }. Sin firma (quien falla no tiene clave), así que es sólo orientativo. */
async function readAttempts() {
  const url = presence.cleanUrl(access.presenceUrl());
  if (!url) return [];
  const data = (await presence.call(`${url}/attempts.json`, 'GET')) || {};
  return Object.entries(data)
    .filter(([d, e]) => /^[0-9a-f]{16}$/.test(d) && e && typeof e.n === 'number' && typeof e.t === 'number')
    .map(([d, e]) => ({ device: d, n: Math.min(e.n, 9999), at: e.t }))
    .sort((x, y) => y.at - x.at)
    .slice(0, 30);
}

async function clearAttempts() {
  if (!access.isCaptain()) throw new Error('Sólo el admin puede hacer esto.');
  const url = presence.cleanUrl(access.presenceUrl());
  if (!url) return;
  const list = await readAttempts();
  await Promise.all(list.map((e) => presence.call(`${url}/attempts/${e.device}.json`, 'DELETE').catch(() => {})));
}

/** Datos de la ficha de una persona: desde cuándo tiene su PC registrada y cuántas veces se la liberaron. */
async function readPerson(name) {
  const url = presence.cleanUrl(access.presenceUrl());
  const cur = access.getEffective();
  const u = cur.users.find((x) => String(x.name).toLowerCase() === String(name || '').toLowerCase());
  if (!u) throw new Error('No encontré a esa persona.');
  let since = 0;
  try {
    const rec = url ? await presence.call(`${url}/devices/${identity.pidOf(u.pub)}.json`, 'GET') : null;
    if (rec && typeof rec.t === 'number' && rec.e === (Number(u.epoch) || 0) && identity.verify(u.pub, `dev|${rec.d}|${rec.e}|${rec.t}`, rec.s)) since = rec.t;
  } catch { /* sin dato */ }
  return { name: u.name, deviceSince: since, releases: Number(u.epoch) || 0, banned: Array.isArray(u.banned) ? u.banned.length : 0 };
}

/** Pruebas en curso: { name, minutes, start, end } (start = 0 si todavía no usó la clave). */
async function readTrials() {
  const url = presence.cleanUrl(access.presenceUrl());
  const cur = access.getEffective();
  // Una consulta por clave de prueba, todas juntas (antes una atrás de otra).
  return Promise.all(cur.users.filter((u) => (Number(u.trial) || 0) > 0).map(async (u) => {
    const minutes = Number(u.trial) || 0;
    let start = 0;
    try {
      const rec = url ? await presence.call(`${url}/devices/${identity.pidOf(u.pub)}.json`, 'GET') : null;
      if (rec && typeof rec.t === 'number' && rec.e === (Number(u.epoch) || 0) && identity.verify(u.pub, `dev|${rec.d}|${rec.e}|${rec.t}`, rec.s)) start = rec.t;
    } catch { /* sin dato */ }
    return { name: u.name, minutes, start, end: start ? start + minutes * 60000 : 0 };
  }));
}

module.exports = { syncAccounts, readSecurity, rulesText, cleanLogins, readTrials, run, applyAction, readAlerts, readAttempts, clearAttempts, readPerson, undoInfo };
