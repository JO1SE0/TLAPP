'use strict';

/**
 * Las canciones del club, aparte del instalador.
 *
 * Pesan más de 100 MB y antes viajaban en cada actualización. Ahora están en un
 * Release propio («musica»): la app las baja una vez, de fondo y sin apuro, y
 * quedan en la carpeta de datos. Una versión nueva de la app no las toca; si el
 * club cambia una canción, se baja sólo esa.
 *
 * `musica.json` = { files: [{ name, url, sha256, size }] } (lo arma tools/make-music-pack.js).
 * Cada archivo se comprueba con su huella antes de usarlo.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const URL_JSON = 'https://github.com/JO1SE0/TLAPP/releases/download/musica/musica.json';
const MAX_FILE = 60 * 1024 * 1024;
const OK_NAME = /^[^\\/:*?"<>|\x00-\x1f]{1,140}\.(mp3|ogg|m4a)$/i;

let dir = '';
let opts = {};
let running = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const shaOf = (file) => new Promise((resolve) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('end', () => resolve(h.digest('hex'))).on('error', () => resolve(''));
});

function valid(j) {
  const files = (j && Array.isArray(j.files) ? j.files : []).filter((f) => f && OK_NAME.test(String(f.name)) && !String(f.name).startsWith('.') &&
    /^https:\/\/github\.com\//.test(String(f.url)) && /^[0-9a-f]{64}$/.test(String(f.sha256)) && Number(f.size) > 0 && Number(f.size) <= MAX_FILE);
  return files.length ? files.slice(0, 200) : null;
}

async function fetchFile(f) {
  const tmp = path.join(dir, `${f.sha256.slice(0, 16)}.parte`);
  const res = await fetch(f.url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const h = crypto.createHash('sha256');
  const out = fs.createWriteStream(tmp);
  let got = 0;
  let broken = null;
  out.on('error', (e) => { broken = e; out.emit('drain'); });
  try {

    for await (const chunk of res.body) {
      if (broken) throw broken;
      got += chunk.length;
      if (got > f.size) throw new Error('pesa más de lo anunciado');
      h.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      // En un partido, la conexión es para el partido.
      while (opts.busy && opts.busy()) await wait(3000);
    }
    await new Promise((resolve, reject) => { out.on('error', reject); out.end(resolve); });
    if (h.digest('hex') !== f.sha256) throw new Error('la huella no coincide');
    await fs.promises.rename(tmp, path.join(dir, f.name));
  } catch (err) {
    out.destroy();
    await fs.promises.unlink(tmp).catch(() => {});
    throw err;
  }
}

/** Baja lo que falte y saca lo que el club quitó. Devuelve cuántas canciones cambiaron. */
async function sync() {
  if (running || !dir) return 0;
  running = true;
  let changed = 0;
  try {
    const res = await fetch(URL_JSON, { headers: { 'cache-control': 'no-cache' } });
    const files = res.ok ? valid(await res.json()) : null;
    if (!files) return 0;
    await fs.promises.mkdir(dir, { recursive: true });
    const have = new Set(await fs.promises.readdir(dir));
    for (const f of files) {
      const file = path.join(dir, f.name);
      const st = have.has(f.name) ? await fs.promises.stat(file).catch(() => null) : null;
      if (st && st.size === f.size && (st.mtimeMs < Date.now() - 86400000 || await shaOf(file) === f.sha256)) continue;
      while (opts.busy && opts.busy()) await wait(3000);
      try { await fetchFile(f); changed++; if (opts.onChange) opts.onChange(); } catch (err) { if (opts.log) opts.log(`música de Haxtral: ${f.name}: ${err.message}`); }
    }
    const keep = new Set(files.map((f) => f.name));
    for (const n of have) if (!keep.has(n)) { await fs.promises.unlink(path.join(dir, n)).catch(() => {}); changed++; }
    if (changed && opts.onChange) opts.onChange();
  } catch (err) { if (opts.log) opts.log(`música de Haxtral: ${err.message}`); } finally { running = false; }
  return changed;
}

/** `o` = { busy(): ¿hay partido?, onChange(), log(texto) } */
function init(folder, o) { dir = folder; opts = o || {}; }

module.exports = { init, sync, valid, folder: () => dir };
