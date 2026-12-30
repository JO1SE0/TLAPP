#!/usr/bin/env node
'use strict';

/**
 * Genera el `updates.json` que lee el actualizador de Haxtral.
 *
 * Lo llama .github/workflows/release.yml. A mano:
 *
 *   node tools/make-update-feed.js <instalador.exe> <version> [opciones]
 *     --repo Usuario/Repo   dónde se publica (si no, el de Toda la Lecce)
 *     --channel stable|beta
 *     --asar <app.asar>     para guardar su huella: el panel la compara con la de cada uno
 *     --previous <json>     el feed anterior, para no perder las huellas de otras versiones
 *     --notes "texto"
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const opt = (name, def = '') => { const i = args.indexOf(`--${name}`); return i < 0 ? def : String(args.splice(i, 2)[1] || def); };
const REPO = opt('repo', 'JO1SE0/TLAPP'), channel = opt('channel', 'stable'), asar = opt('asar'), previous = opt('previous'), notes = opt('notes');
const [installer, version] = args;
/** Cuántas versiones viejas se siguen reconociendo. */
const KEEP = 15;

if (!installer || !/^\d+\.\d+\.\d+$/.test(version || '') || !['stable', 'beta'].includes(channel) || !/^[\w.-]+\/[\w.-]+$/.test(REPO)) {
  console.error('Uso: node tools/make-update-feed.js <instalador.exe> <version X.Y.Z> [--channel beta] [--asar app.asar]');
  process.exit(1);
}
if (!fs.existsSync(installer)) {
  console.error(`No existe el archivo: ${installer}`);
  process.exit(1);
}

const bytes = fs.readFileSync(installer);
const name = path.basename(installer).replace(/[^A-Za-z0-9._-]/g, '');
const builds = {};
if (previous && fs.existsSync(previous)) {
  try {
    const old = JSON.parse(fs.readFileSync(previous, 'utf8')).channels[channel] || {};
    for (const [v, h] of Object.entries({ ...(old.builds || {}), [old.version]: old.asar }).slice(-KEEP)) if (/^[0-9a-f]{16}$/.test(String(h))) builds[v] = h;
  } catch { /* el anterior no se entiende: se arranca de cero */ }
}
// Los mismos 16 caracteres que calcula la app (src/main/logins.js).
const mark = asar ? crypto.createHash('sha256').update(fs.readFileSync(asar)).digest('hex').slice(0, 16) : '';
const feed = {
  channels: {
    [channel]: {
      version,
      url: `https://github.com/${REPO}/releases/download/${channel === 'beta' ? 'beta' : `v${version}`}/${name}`,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
      notes,
      ...(mark ? { asar: mark } : {}),
      builds
    }
  }
};

const out = path.join(path.dirname(installer), 'updates.json');
fs.writeFileSync(out, JSON.stringify(feed, null, 2) + '\n');
console.log(`Escrito ${out}\n  versión: ${version}\n  sha256:  ${feed.channels[channel].sha256}\n  url:     ${feed.channels[channel].url}`);
