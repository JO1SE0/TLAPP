'use strict';
/* Armado por club: Haxtral sale idéntica, y otro club no arrastra nada de ella a la vista. */
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { make } = require('../make-club');

module.exports = function club() {
  const res = [], ok = (n, v, x) => res.push([n, !!v, x || '']);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'club-'));
  const stage = path.resolve(__dirname, '../..');
  const files = (d, r = '') => fs.readdirSync(path.join(d, r), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(d, path.join(r, e.name)) : [path.join(r, e.name)]));
  try {
    make('tl', path.join(tmp, 'tl'));
    ok('club: Haxtral sale igual a la original', files(path.join(stage, 'src')).every((f) => fs.readFileSync(path.join(stage, 'src', f)).equals(fs.readFileSync(path.join(tmp, 'tl/src', f)))));
    const dir = path.join(tmp, 'clubes/otro');
    fs.mkdirSync(dir, { recursive: true });
    const tl = JSON.parse(fs.readFileSync(path.resolve(stage, '../../clubes/tl/club.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, 'club.json'), JSON.stringify({ ...tl, app: 'AVH App', equipo: 'Otro Club Hax', corto: 'AVH', admin: 'pepe', repo: 'Otro/Repo', id: 'Otro.App', instalador: '11111111-2222-3333-4444-555555555555', tema: 'Otros colores.', colores: { ...tl.colores, acento: '#8ecbf0', fondo: '#1a0810' } }));
    for (const f of ['escudo.png', 'icono.ico']) fs.writeFileSync(path.join(dir, f), 'x');
    const out = path.join(tmp, 'otro');
    make('otro', out, path.join(tmp, 'clubes'));
    const left = [], broken = [];
    for (const f of ['installer.iss', ...files(path.join(out, 'src')).map((x) => path.join('src', x))]) {
      if (!/\.(js|html|css|iss)$/.test(f) || /ball-photos/.test(f)) continue;
      const t = fs.readFileSync(path.join(out, f), 'utf8');
      if (/Lecce|LECCE|JO1SE0|TL App|Haxtral|HAXTRAL|\bmiclo\b|\bMiclo\b|#c9a85c|#a974ff|Miclovin|'HX'|HX-/.test(t)) left.push(f);
      if (f.endsWith('.js')) { try { new vm.Script(`(function(){${t}\n})`); } catch (e) { broken.push(`${f}: ${e.message}`); } }
    }
    ok('club: otro club sin nada de Haxtral', !left.length, left.join(', '));
    ok('club: el código sigue siendo válido', !broken.length, broken.join(', '));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return res;
};
