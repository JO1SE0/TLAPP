#!/usr/bin/env node
'use strict';

/**
 * Arma el paquete de canciones del club para el Release «musica».
 *
 *   node tools/make-music-pack.js <carpeta con canciones> <salida> <Usuario/Repo>
 *
 * GitHub cambia los espacios y acentos de los nombres, así que cada archivo se sube
 * como <huella>.mp3 y el nombre verdadero va en `musica.json` (ver src/main/music-pack.js).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const [from, out, repo] = process.argv.slice(2);
if (!from || !out || !/^[\w.-]+\/[\w.-]+$/.test(repo || '')) { console.error('Uso: node tools/make-music-pack.js <canciones> <salida> <Usuario/Repo>'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(from).filter((n) => /\.(mp3|ogg|m4a)$/i.test(n)).sort().map((name) => {
  const bytes = fs.readFileSync(path.join(from, name));
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const asset = `${sha256.slice(0, 20)}${path.extname(name).toLowerCase()}`;
  fs.writeFileSync(path.join(out, asset), bytes);
  return { name, url: `https://github.com/${repo}/releases/download/musica/${asset}`, sha256, size: bytes.length };
});
fs.writeFileSync(path.join(out, 'musica.json'), JSON.stringify({ files }, null, 1));
console.log(`${files.length} canciones, ${Math.round(files.reduce((s, f) => s + f.size, 0) / 1048576)} MB`);
