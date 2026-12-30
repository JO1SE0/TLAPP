#!/usr/bin/env node
'use strict';

/**
 * Deja el código de una versión difícil de leer, justo antes de empaquetarla.
 *
 *   node tools/protect.js <carpeta de la app ya copiada>     (nunca sobre el original)
 *
 *   · Todo: sin comentarios, en una línea y con los nombres internos cambiados.
 *     Corre igual de rápido: es el mismo programa escrito más corto.
 *   · Acceso, claves, base y panel (GUARD): además desordenado y con los textos
 *     cifrados. Eso sí cuesta algo de velocidad, y por eso NO se le hace a nada
 *     de lo que corre durante un partido.
 *
 * No hay forma de que un programa que corre en la PC de otro sea imposible de
 * copiar. Esto hace que copiarlo cueste mucho; lo que no se puede saltear es la
 * base, que ya no le contesta a nadie que no esté en la lista (ver fbrules.js).
 */

const fs = require('fs');
const path = require('path');

const GUARD = new Set(['access', 'admin', 'fbauth', 'fbrules', 'identity', 'logins', 'presence', 'kick', 'diagnostics', 'updater'].map((n) => path.join('src', 'main', `${n}.js`)));

async function protect(root) {
  if (fs.existsSync(path.join(root, 'tools'))) throw new Error('Esa carpeta es la original (tiene tools/). Pasale una copia.');
  const { minify } = require('terser');
  const obf = require('javascript-obfuscator');
  const count = { min: 0, guard: 0, before: 0, after: 0 };
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else files.push(f); } };
  walk(path.join(root, 'src'));
  for (const f of files) {
    const rel = path.relative(root, f);
    const src = fs.readFileSync(f, 'utf8');
    let out = null;
    if (f.endsWith('.js')) {
      const r = await minify(src, { ecma: 2020, compress: { passes: 1, keep_fargs: true }, mangle: true, format: { comments: false } });
      out = r.code;
      count.min++;
      if (GUARD.has(rel)) {
        out = obf.obfuscate(out, { target: 'node', compact: true, seed: 7, identifierNamesGenerator: 'mangled-shuffled', stringArray: true, stringArrayThreshold: 1,
          stringArrayEncoding: ['base64'], stringArrayRotate: true, stringArrayShuffle: true, splitStrings: false, controlFlowFlattening: true, controlFlowFlatteningThreshold: 0.3,
          deadCodeInjection: false, selfDefending: false, renameGlobals: false, transformObjectKeys: false }).getObfuscatedCode();
        count.guard++;
      }
      new Function(out); // que al menos compile: si no, corta la publicación acá
    } else if (f.endsWith('.html')) out = src.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
    else if (f.endsWith('.css')) out = src.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\/\*[\s\S]*?\*\//g, (_m, str) => str || '');
    if (out === null) continue;
    count.before += src.length; count.after += out.length;
    fs.writeFileSync(f, out, 'utf8');
  }
  if (count.guard !== GUARD.size) throw new Error(`Se esperaban ${GUARD.size} archivos protegidos y hay ${count.guard}.`);
  return count;
}

module.exports = { protect, GUARD };

if (require.main === module) {
  protect(path.resolve(process.argv[2] || '')).then((c) => console.log(`${c.min} archivos reducidos, ${c.guard} cifrados · ${Math.round(c.before / 1024)} KB → ${Math.round(c.after / 1024)} KB`), (e) => { console.error(e.message); process.exit(1); });
}
