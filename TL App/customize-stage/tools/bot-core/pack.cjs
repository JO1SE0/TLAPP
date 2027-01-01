const fs = require('fs'), path = require('path');
const b = fs.readFileSync(path.join(__dirname, 'core.wasm')).toString('base64');
fs.writeFileSync(path.join(__dirname, '../../src/main/host-scripts/bot-core.js'), `/* El núcleo del bot compilado (tools/bot-core/core.c). No editar: sale de build.sh. */
(function (root) {
  var V = '${b}';
  if (typeof module !== 'undefined' && module.exports) module.exports = V; else root.HXCore = V;
})(typeof window !== 'undefined' ? window : this);
`);
console.log('núcleo', Math.round(b.length / 1024), 'KB');
