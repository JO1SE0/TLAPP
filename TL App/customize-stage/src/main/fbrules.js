'use strict';

/**
 * Las reglas de la base de Firebase, armadas para TU club.
 *
 * `build(mid, true)`  = cerradas: sólo entra quien está en `who`, y cada uno
 *                       escribe nada más que lo suyo. La lista la toca sólo el admin.
 * `build(mid, false)` = de paso: lo viejo sigue abierto (las versiones anteriores
 *                       de la app no saben identificarse) y lo nuevo ya va cerrado.
 *
 * Se copian desde el panel (Seguridad), porque llevan la cuenta del admin.
 */

const { DOMAIN } = require('./fbauth');

const S = (n) => `newData.isString() && newData.val().length <= ${n}`;
const N = 'newData.isNumber()';
const REST = { '.validate': false };
const shape = (need, fields, extra) => {
  const o = { '.validate': `${extra ? `${extra} && ` : ''}newData.hasChildren([${need.map((k) => `'${k}'`).join(',')}])` };
  for (const [k, v] of Object.entries(fields)) o[k] = typeof v === 'string' ? { '.validate': v } : v;
  o.$other = REST;
  return o;
};

function build(adminMid, closed) {
  if (!/^[0-9a-f]{32}$/.test(String(adminMid || ''))) throw new Error('Falta la cuenta del admin.');
  const MID = `auth.token.email.replace('@${DOMAIN}', '')`;
  const A = `(auth != null && auth.token.email == '${adminMid}@${DOMAIN}')`;
  const M = `(auth != null && (auth.token.email == '${adminMid}@${DOMAIN}' || root.child('who').child(${MID}).exists()))`;
  const own = (v) => `(auth != null && root.child('who').child(${MID}).val() == ${v})`;
  const old = (field, hours) => `(${M} && !newData.exists() && data.child('${field}').val() < now - ${hours * 3600000})`;
  // Lo nuevo va cerrado siempre; lo de antes, sólo con `closed`.
  const r = (rule) => (closed ? rule : true);
  const PID = '$pid.length == 16';
  const DAY = '$day.matches(/^[0-9]{8}$/)';

  return {
    rules: {
      '.read': false,
      '.write': false,
      who: { '.read': A, $mid: { '.read': `auth != null && ${MID} == $mid`, '.write': A, '.validate': `$mid.length == 32 && ${S(16)}` } },
      claims: { '.read': A, $mid: { '.write': `${A} || (auth != null && ${MID} == $mid)`, ...shape(['p', 's', 't'], { p: S(16), s: S(100), t: N }, '$mid.length == 32') } },
      logins: { '.read': A, $pid: { '.write': `${A} && !newData.exists()`, $id: {
        '.write': `(${own('$pid')} && !data.exists()) || (${A} && !newData.exists())`,
        ...shape(['t', 'd', 's'], { t: `${N} && newData.val() <= now + 300000`, d: S(16), h: S(16), i: S(40), f: S(16), c: S(2), v: S(20), b: S(16), o: S(20), s: S(100) }, PID) } } },
      rooms: { $fp: { '.read': r(M), $pid: {
        '.write': r(`${own('$pid')} || ${old('t', 1)}`),
        ...shape(['n', 't', 's'], {
          n: S(40), t: N, s: S(100), c: { g: { '.validate': S(20) }, f: { '.validate': S(20) }, $other: REST }, cs: S(100),
          x: { y: { '.validate': S(20) }, i: { '.validate': S(8) }, $other: REST }, xs: S(100), d: S(24), a: `newData.isString() && newData.val().matches(/^[0-9a-f]{16}$/)`, ds: S(100)
        }, PID) } } },
      online: { '.read': r(M), $pid: { '.write': r(own('$pid')), ...shape(['t', 's'], { t: N, r: S(40), v: S(20), x: N, s: S(100) }, PID) } },
      stats: { '.read': r(M), $pid: { '.write': r(own('$pid')), ...shape(['g', 'a', 'o', 'm', 's', 't', 'sig'],
        { ...Object.fromEntries(['g', 'a', 'o', 'm', 's'].map((k) => [k, `${N} && newData.val() >= 0`])), t: N, sig: S(100) }, PID) } },
      interno: { '.read': r(M), $id: { '.write': closed ? `${M} && !data.exists()` : '!data.exists()', ...shape(['t', 'by', 'd', 'sig'], { t: N, by: 'newData.isString() && newData.val().length == 16', d: S(6000), sig: S(100) }) } },
      admin: { state: { '.read': r(M), '.write': r(A), ...shape(['p', 's'], { p: S(60000), s: S(200) }) } },
      devices: { $pid: { '.read': r(`${A} || ${own('$pid')}`), '.write': r(`${A} || ${own('$pid')}`), ...shape(['d', 'e', 't', 's'], { d: S(20), e: N, t: N, s: S(100) }, PID) } },
      alerts: { '.read': r(A), $pid: { '.read': r(`${A} || ${own('$pid')}`), '.write': r(`${A} || (${own('$pid')} && newData.exists())`), ...shape(['d', 'e', 't', 's'], { d: S(20), e: N, t: N, s: S(100) }, PID) } },
      // Quien prueba una clave equivocada no tiene cuenta: puede sumar un intento, no leer ni borrar.
      attempts: { '.read': r(A), $d: { '.write': r(`${A} || newData.exists()`), ...shape(['n', 't'], { n: `${N} && newData.val() < 100000`, t: `${N} && newData.val() <= now + 86400000` }, '$d.matches(/^[0-9a-f]{16}$/)') } },
      avatars: { $pid: { '.read': r(M), '.write': r(own('$pid')), ...shape(['i', 'h', 't', 's'],
        { i: `${S(12000)} && newData.val().beginsWith('data:image/jpeg;base64,')`, h: 'newData.isString() && newData.val().matches(/^[0-9a-f]{16}$/)', t: N, s: S(100) }, PID) } },
      voice: { $ch: {
        '.validate': '$ch.matches(/^(club|r[0-9a-f]{16})$/)',
        m: { '.read': r(M), $pid: { '.write': r(`${own('$pid')} || ${old('t', 0.15)}`), ...shape(['n', 't', 'i', 'u', 's'], { n: S(40), t: N, i: S(24), u: N, s: S(100) }, PID) } },
        q: { $to: { '.read': r(own('$to')), '.write': r(own('$to')), '.validate': '$to.length == 16', $msg: {
          ...(closed ? { '.write': `${M} && !data.exists() && ${own("newData.child('f').val()")}` } : {}),
          ...shape(['f', 'i', 'd', 't', 's'], { f: 'newData.isString() && newData.val().length == 16', i: S(24), d: S(12000), t: N, s: S(100) }, '$msg.length <= 24') } } },
        $other: REST } },
      kicks: { $pid: { '.read': r(`${A} || ${own('$pid')}`), '.write': r(`${A} || (${own('$pid')} && !newData.exists())`),
        ...shape(['m', 'w', 't', 's'], { m: "newData.isString() && (newData.val() == 'room' || newData.val() == 'app')", w: S(120), t: N, s: S(100) }, PID) } },
      tel: { '.read': r(A), $pid: { $day: { '.write': r(`${own('$pid')} || (${A} && !newData.exists())`), ...shape(['p', 's'], { p: S(40000), s: S(100) }, `${PID} && ${DAY}`) } } },
      errc: { '.read': r(M), $day: { '.write': r(`${A} && !newData.exists()`), '.validate': DAY, $code: { '.validate': '$code.matches(/^[0-9a-f]{10}$/)', $who: {
        '.write': r(`${M} && ($who == '_s' || ${own('$who')})`), '.validate': `${N} && ($who == '_s' || $who.length == 16)` } } } },
      diagsum: { '.read': r(A), $day: { '.write': r(A), '.validate': `${DAY} && ${N}` } }
    }
  };
}

module.exports = { build, text: (mid, closed) => `${JSON.stringify(build(mid, closed), null, 2)}\n` };
