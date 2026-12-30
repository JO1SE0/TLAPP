'use strict';

/**
 * Actualizaciones servidas desde los Releases de GitHub del repo del equipo.
 *
 * Cada Release lleva dos archivos: el instalador y un `updates.json` (lo genera
 * `tools/make-update-feed.js`). La URL de abajo apunta siempre al `updates.json`
 * del ÚLTIMO Release, así que publicar una versión nueva alcanza para que todos
 * la reciban: el cliente pide el JSON, compara versiones y, si hay una nueva,
 * baja el instalador, verifica el sha256 y lo abre.
 *
 * El feed se ve así:
 *
 *   {
 *     "channels": {
 *       "stable": {
 *         "version": "1.0.42",
 *         "url": "https://github.com/JO1SE0/TLAPP/releases/download/v1.0.42/Haxtral-Setup-1.0.42.exe",
 *         "sha256": "9f86d081884c7d65…",
 *         "size": 78123456,
 *         "notes": "Qué cambió en esta versión"
 *       }
 *     }
 *   }
 *
 * Un feed sin `channels` también sirve: se lo toma como el canal único.
 *
 * `sha256` es opcional pero conviene ponerlo: es lo único que distingue al
 * instalador de verdad de cualquier otra cosa que llegue por esa URL. Si el
 * feed lo trae y no coincide, el archivo se borra y no se ejecuta nada.
 *
 * La URL está fija acá a propósito: es de dónde sale el código que después se
 * ejecuta en la máquina del jugador, así que no se lee de la configuración ni
 * viaja por IPC. Un config.json importado no puede apuntarla a otro lado.
 */

const FEED_URL = 'https://github.com/JO1SE0/TLAPP/releases/latest/download/updates.json';
/** Versiones para probar: un Release fijo («beta») que se pisa con cada una. Sólo lo miran los anotados. */
const BETA_URL = 'https://github.com/JO1SE0/TLAPP/releases/download/beta/updates.json';
const CHANNEL = 'stable';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHECK_TIMEOUT_MS = 10000;
/** Un instalador de Electron pesa ~80 MB; 400 corta cualquier disparate. */
const MAX_INSTALLER_BYTES = 400 * 1024 * 1024;

/** Compara "0.10.2" contra "0.9.7" por número, no por texto. */
function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

/**
 * Sólo HTTPS. Un feed que apunte a http:// dejaría que cualquiera en el camino
 * cambie el instalador que se va a ejecutar.
 */
function assertHttps(url, what) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    throw new Error(`${what}: la URL no es válida.`);
  }
  if (parsed.protocol !== 'https:') throw new Error(`${what}: tiene que ser una URL https.`);
  return parsed;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'cache-control': 'no-cache' }
    });
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * La versión que le toca: la común o, si está anotado en las beta, la más nueva de
 * las dos. Así, cuando sale la definitiva, el que probaba la beta también pasa.
 */
async function pick(beta) {
  const read = (feed, ch) => (feed && feed.channels && feed.channels[ch]) || (ch === CHANNEL ? feed : null);
  const [main, test] = await Promise.all([
    fetchJson(FEED_URL).catch((err) => { if (!beta) throw err; return null; }),
    beta ? fetchJson(BETA_URL).catch(() => null) : null
  ]);
  const a = read(main, CHANNEL), b = read(test, 'beta');
  if (b && b.version && (!a || !a.version || compareVersions(b.version, a.version) > 0)) return { ...b, beta: true };
  if (!a) throw new Error('No se pudo consultar si hay versiones nuevas.');
  return a;
}

/** Huella de cada versión publicada (`asar` del feed), para saber si una app fue modificada. */
async function official() {
  const out = {};
  for (const [url, ch] of [[FEED_URL, CHANNEL], [BETA_URL, 'beta']]) {
    try {
      const e = ((await fetchJson(url)).channels || {})[ch];
      if (!e) continue;
      for (const [v, h] of Object.entries({ ...(e.builds || {}), [e.version]: e.asar })) if (/^[0-9a-f]{16}$/.test(String(h))) out[v] = out[v] ? `${out[v]} ${h}` : h; // la beta y la definitiva pueden llevar el mismo número
    } catch { /* sin ese canal */ }
  }
  return out;
}

/** @param {string} currentVersion @param {boolean} beta */
async function check(currentVersion, beta) {
  if (!FEED_URL) {
    return { status: 'uptodate', current: currentVersion, latest: currentVersion, notes: '', size: null, canDownload: false,
      message: 'Las actualizaciones automáticas están desactivadas en Haxtral.' };
  }
  const entry = await pick(beta);
  if (!entry || !entry.version) throw new Error('El feed no incluye un campo "version".');

  const behind = compareVersions(entry.version, currentVersion) > 0;
  // Sin `url` se puede avisar de la versión nueva, pero no bajarla.
  const canDownload = behind && !!entry.url;
  if (entry.url) assertHttps(entry.url, 'El instalador');

  return {
    status: behind ? 'available' : 'uptodate',
    current: currentVersion,
    latest: entry.version,
    notes: entry.notes ? String(entry.notes).slice(0, 2000) : '',
    beta: entry.beta === true,
    size: Number(entry.size) || null,
    canDownload,
    message: behind
      ? `Hay una versión ${entry.beta ? 'beta' : 'nueva'}: ${entry.version} (tenés la ${currentVersion})`
      : `Estás en la última versión (${currentVersion}).`
  };
}

/**
 * Baja el instalador de la versión que anuncia el feed.
 *
 * Se vuelve a pedir el feed en vez de confiar en lo que mande la interfaz: así
 * la URL que se descarga siempre sale del servidor, nunca del renderer.
 *
 * @param {string} currentVersion
 * @param {string} targetDir      dónde dejar el archivo
 * @param {(p:{received:number,total:number|null,percent:number|null}) => void} onProgress
 */
async function download(currentVersion, targetDir, onProgress, beta) {
  if (!FEED_URL) throw new Error('Las actualizaciones automáticas están desactivadas.');
  const entry = await pick(beta);
  if (!entry || !entry.version) throw new Error('El feed no incluye un campo "version".');
  if (compareVersions(entry.version, currentVersion) <= 0) throw new Error('Ya estás en la última versión.');
  if (!entry.url) throw new Error('El feed no incluye la URL del instalador.');

  const url = assertHttps(entry.url, 'El instalador');
  // El nombre sale de la URL, nunca del feed: un "name" con ../ escribiría
  // fuera de la carpeta temporal.
  const name = sanitizeName(path.basename(url.pathname), entry.version);

  const res = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
  if (!res.body) throw new Error('La descarga vino vacía.');

  const declared = Number(res.headers.get('content-length')) || Number(entry.size) || null;
  if (declared && declared > MAX_INSTALLER_BYTES) throw new Error('El instalador es demasiado grande.');

  fs.mkdirSync(targetDir, { recursive: true });
  const file = path.join(targetDir, name);
  const handle = fs.createWriteStream(file);
  const hash = crypto.createHash('sha256');
  let received = 0;

  try {
    for await (const chunk of res.body) {
      received += chunk.length;
      if (received > MAX_INSTALLER_BYTES) throw new Error('El instalador es demasiado grande.');
      hash.update(chunk);
      // El write puede devolver false (buffer lleno): esperamos el drain para
      // no comerse la memoria con un archivo de 80 MB.
      if (!handle.write(chunk)) {
        await new Promise((resolve, reject) => {
          handle.once('drain', resolve);
          handle.once('error', reject);
        });
      }
      if (onProgress) {
        onProgress({
          received,
          total: declared,
          percent: declared ? Math.min(100, Math.round((received / declared) * 100)) : null
        });
      }
    }
    await new Promise((resolve, reject) => {
      handle.end((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    handle.destroy();
    safeUnlink(file);
    throw err;
  }

  // Si el feed publica el hash, el archivo tiene que coincidir o no se ejecuta.
  if (entry.sha256) {
    const got = hash.digest('hex');
    const want = String(entry.sha256).trim().toLowerCase();
    if (got !== want) {
      safeUnlink(file);
      throw new Error('El instalador descargado no coincide con el sha256 del feed. No se ejecutó.');
    }
  }

  return { path: file, version: entry.version, size: received, verified: !!entry.sha256 };
}

/** Deja sólo un nombre de archivo plano y con extensión conocida. */
function sanitizeName(raw, version) {
  const base = String(raw || '').replace(/[^A-Za-z0-9._-]/g, '');
  return /\.(exe|msi)$/i.test(base) ? base : `Haxtral-${version}.exe`;
}

function safeUnlink(file) {
  try {
    fs.unlinkSync(file);
  } catch {
    /* puede no haberse llegado a crear */
  }
}

module.exports = { pick, official, check, download, compareVersions, FEED_URL };
