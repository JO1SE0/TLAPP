'use strict';

/**
 * Registro de entradas: desde dónde se usó cada clave.
 *
 *     logins/<pid>/<id> = { t, d, h, i, f, c, v, b, o, s }
 *
 *   d  número de esta instalación           h  huella de la PC (sale de Windows: reinstalar no la cambia)
 *   i  la IP recortada (181.45.x.x)         f  huella de la IP entera: sirve para comparar, no para leerla
 *   c  país                                 v  versión de la app
 *   b  huella del programa: si alguien lo modificó, no coincide con el publicado
 *   o  Windows                              s  firma con la clave
 *
 * Se anota al entrar y, si queda abierta, cuando cambia la IP. La IP completa no
 * se guarda nunca. Lo ve sólo el admin y se borra a los 21 días. La pantalla de la
 * clave y Ajustes lo dicen: quien usa la app sabe que esto se registra.
 */

const crypto = require('crypto');
const os = require('os');
const path = require('path');
const identity = require('./identity');

const KEEP_MS = 21 * 86400000;
const REPEAT_MS = 6 * 3600000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const textOf = (e) => ['login', e.t, e.d, e.h, e.i, e.f, e.c, e.v, e.b, e.o].join('|');

let hwid = null;
/** Huella de la PC ('' si no se pudo). El dato de Windows no sale de la máquina: sólo su huella. */
function hardware() {
  if (hwid !== null) return Promise.resolve(hwid);
  if (process.platform !== 'win32') { hwid = ''; return Promise.resolve(hwid); }
  return new Promise((resolve) => {
    require('child_process').execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { timeout: 5000, windowsHide: true }, (err, out) => {
      const m = err ? null : /MachineGuid\s+REG_SZ\s+([0-9a-f-]{30,40})/i.exec(String(out || ''));
      hwid = m ? sha(`tl-app:pc:${m[1].toLowerCase()}`) : '';
      resolve(hwid);
    });
  });
}

let build = null;
/** Huella del programa instalado, o «carpeta» si corre suelto (así prueba Jefe, y así corre una app desarmada). */
function program() {
  if (build !== null) return Promise.resolve(build);
  const file = path.join(process.resourcesPath || '', 'app.asar');
  if (!__dirname.startsWith(file)) { build = 'carpeta'; return Promise.resolve(build); }
  return new Promise((resolve) => {
    try {
      // `original-fs`: el `fs` de Electron ve el .asar como una carpeta.
      const h = crypto.createHash('sha256');
      require('original-fs').createReadStream(file).on('data', (b) => h.update(b))
        .on('end', () => { build = h.digest('hex').slice(0, 16); resolve(build); })
        .on('error', () => { build = ''; resolve(build); });
    } catch { build = ''; resolve(build); }
  });
}

/** 181.45.12.9 → { i: '181.45.x.x', f: huella }. En IPv6 cuenta la red de la casa (/64), no el equipo. */
function maskIp(ip) {
  const v = String(ip || '').trim().toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return { i: `${v.split('.').slice(0, 2).join('.')}.x.x`, f: sha(`tl-app:ip:${v}`) };
  if (/^[0-9a-f:]+$/.test(v) && v.includes(':')) {
    const [a, b = ''] = v.split('::');
    const left = a ? a.split(':') : [], right = b ? b.split(':') : [];
    const full = v.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
    const net = full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, ''));
    return { i: `${net.slice(0, 2).join(':')}::x`, f: sha(`tl-app:ip:${net.join(':')}`) };
  }
  return { i: '', f: '' };
}

/** IP y país con que se sale a internet (Cloudflare lo contesta en texto plano, gratis y sin cuenta). */
async function network() {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 6000);
  try {
    const res = await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: c.signal });
    const txt = res.ok ? await res.text() : '';
    const get = (k) => (new RegExp(`^${k}=(.*)$`, 'm').exec(txt) || [])[1] || '';
    const loc = get('loc');
    return { ...maskIp(get('ip')), c: /^[A-Z]{2}$/.test(loc) ? loc : '' };
  } catch { return { i: '', f: '', c: '' }; } finally { clearTimeout(timer); }
}

let last = null;
/** Anota esta entrada, si es nueva o cambió algo. `ctx` = { base, key, device, version, call }. */
async function record(ctx) {
  if (!ctx.base || !ctx.key) return false;
  const id = identity.fromKey(ctx.key);
  const [h, b, net] = await Promise.all([hardware(), program(), network()]);
  const sig = `${id.pid}|${h}|${net.f}|${ctx.version}`;
  if (last && last.sig === sig && Date.now() - last.at < REPEAT_MS) return false;
  const t = Date.now();
  const e = { t, d: ctx.device, h, i: net.i, f: net.f, c: net.c, v: String(ctx.version).slice(0, 20), b, o: `Windows ${os.release()}`.slice(0, 20) };
  e.s = id.sign(textOf(e));
  await ctx.call(`${ctx.base}/logins/${id.pid}/${t.toString(36)}${crypto.randomBytes(3).toString('hex')}.json`, 'PUT', e);
  last = { sig, at: t };
  return true;
}

/** Las entradas de una persona que tienen su firma, de la más nueva a la más vieja. */
function verified(pub, raw) {
  const out = [];
  for (const [id, e] of Object.entries(raw || {})) {
    if (!e || typeof e !== 'object' || typeof e.t !== 'number' || typeof e.s !== 'string') continue;
    const x = { t: e.t };
    for (const k of ['d', 'h', 'i', 'f', 'c', 'v', 'b', 'o']) x[k] = typeof e[k] === 'string' ? e[k] : '';
    if (identity.verify(pub, textOf(x), e.s)) out.push({ id, ...x });
  }
  return out.sort((a, b) => b.t - a.t);
}

/**
 * Lo que llama la atención, comparando a todos con todos.
 * `people` = [{ name, self, list }], `official` = { versión: huella (o huellas) publicada }.
 */
function warnings(people, official, now = Date.now()) {
  const out = [];
  const byPc = new Map();
  for (const p of people) {
    const recent = p.list.filter((e) => now - e.t < 7 * 86400000);
    for (const h of new Set(p.list.map((e) => e.h).filter(Boolean))) byPc.set(h, [...(byPc.get(h) || []), p.name]);
    const pcs = new Set(recent.map((e) => e.h).filter(Boolean));
    if (pcs.size > 1 && !p.self) out.push({ level: 2, name: p.name, text: `La clave de ${p.name} entró desde ${pcs.size} PCs distintas esta semana.` });
    const day = p.list.filter((e) => now - e.t < 86400000);
    const lands = [...new Set(day.map((e) => e.c).filter(Boolean))];
    if (lands.length > 1) out.push({ level: 1, name: p.name, text: `${p.name} entró desde ${lands.join(' y ')} en menos de un día (puede ser una VPN).` });
    const cur = p.list[0];
    if (cur && !p.self) {
      if (cur.b === 'carpeta') out.push({ level: 3, name: p.name, text: `${p.name} usa la app desarmada (el código suelto en una carpeta), no la instalada.` });
      else if (cur.b && official && official[cur.v] && !official[cur.v].split(' ').includes(cur.b)) out.push({ level: 3, name: p.name, text: `La app de ${p.name} (v${cur.v}) no es igual a la que publicaste: está modificada.` });
    }
  }
  for (const names of byPc.values()) if (names.length > 1) out.push({ level: 2, name: names[0], text: `Usan la misma PC: ${names.join(' y ')}.` });
  return out.sort((a, b) => b.level - a.level);
}

module.exports = { record, verified, warnings, maskIp, hardware, program, textOf, KEEP_MS };
