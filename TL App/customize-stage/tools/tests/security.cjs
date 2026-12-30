/*
 * El acceso y la base, de punta a punta y sin internet: una Firebase de mentira que
 * aplica las reglas de verdad (fbrules.js, con `targaryen` si está instalado) y
 * cuatro apps: el admin, alguien de antes, alguien nuevo y alguien de afuera.
 */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const Module = require('module');
const SRC = path.resolve(__dirname, '../../src/main');
let T = null; try { T = require('targaryen'); } catch (e) { /* sin las reglas: se prueba sólo el flujo */ }

module.exports = async function (check) {
  const real = globalThis.fetch;
  const identity = require(path.join(SRC, 'identity.js'));
  const BASE = 'https://club-de-prueba.firebaseio.com', API = 'A'.repeat(39);
  const K = { admin: 'TL-ADMN-AAAA-AAAA', viejo: 'TL-VIEJ-BBBB-BBBB', otro: 'TL-OTRO-CCCC-CCCC', falsa: 'TL-FALS-DDDD-DDDD' };
  const user = (n) => ({ name: n, hash: identity.hashKey(K[n]), pub: identity.fromKey(K[n]).pub });
  const list = { enabled: true, presence: BASE, firebaseKey: API, captains: [user('admin').pub], users: ['admin', 'viejo', 'otro'].map(user) };
  let data = {}, rules = null, signups = 0;
  const accounts = new Map(), tokens = new Map();
  const at = (p) => p.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), data);
  const put = (p, v) => { let o = data; for (const k of p.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; if (v === null) delete o[p[p.length - 1]]; else o[p[p.length - 1]] = v; };
  const reply = (status, body) => ({ ok: status < 300, status, headers: { get: () => new Date().toUTCString() }, json: async () => JSON.parse(JSON.stringify(body === undefined ? null : body)), text: async () => String(body) });
  let ip = '181.45.12.9';
  const fake = async (url, o = {}) => {
    const u = new URL(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null;
    if (u.host === 'raw.githubusercontent.com') return reply(200, list);
    if (u.host === 'www.cloudflare.com') return reply(200, `fl=1\nip=${ip}\nloc=AR\n`);
    if (u.host === 'identitytoolkit.googleapis.com') {
      const up = u.pathname.endsWith('signUp'), a = accounts.get(body.email);
      if (up && a) return reply(400, { error: { message: 'EMAIL_EXISTS' } });
      if (!up && (!a || a !== body.password)) return reply(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
      if (up) { accounts.set(body.email, body.password); signups++; }
      const tk = crypto.randomBytes(8).toString('hex'); tokens.set(tk, body.email);
      return reply(200, { idToken: tk, refreshToken: 'r' + tk, expiresIn: '3600' });
    }
    if (u.origin !== BASE) throw new Error('sin red: ' + u.host);
    const p = u.pathname.replace(/\.json$/, '').split('/').filter(Boolean);
    if (rules && T) {
      const mail = tokens.get(u.searchParams.get('auth'));
      const db = T.database(rules, data, Date.now()).with({ auth: mail ? { uid: mail, email: mail, token: { email: mail } } : null });
      const r = method === 'GET' ? db.read('/' + p.join('/')) : db.write('/' + p.join('/'), method === 'DELETE' ? null : body);
      if (!r.allowed) return reply(401, { error: 'Permission denied' });
    }
    if (method === 'GET') return reply(200, at(p));
    put(p, method === 'DELETE' ? null : body);
    return reply(200, body);
  };
  /** Una app aparte: sus propios módulos y su propia carpeta. */
  const app = (hw) => {
    const saved = {};
    for (const k of Object.keys(require.cache)) if (k.startsWith(SRC)) { saved[k] = require.cache[k]; delete require.cache[k]; }
    const load = Module._load;
    Module._load = function (r) { if (r === 'electron') return { app: { getPath: () => os.tmpdir() }, net: {} }; return load.apply(this, arguments); };
    const m = {};
    try { for (const n of ['access', 'admin', 'fbauth', 'fbrules', 'logins', 'diagnostics']) m[n] = require(path.join(SRC, n + '.js')); } finally { Module._load = load; }
    for (const k of Object.keys(require.cache)) if (k.startsWith(SRC)) delete require.cache[k];
    Object.assign(require.cache, saved);
    m.logins.hardware = async () => hw;
    m.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-seg-'));
    return m;
  };
  const start = async (m) => { await m.access.init(m.dir, () => {}, '1.0.62'); return m; };
  const calm = () => new Promise((r) => setTimeout(r, 60));
  globalThis.fetch = fake;
  try {
    const A = await start(app('a'.repeat(16)));
    await A.access.submit(K.admin); await calm();
    check('seguridad: el admin entra con la base abierta y queda identificado', A.access.isCaptain() && !!A.fbauth.current(), JSON.stringify(A.access.get().state));
    await A.admin.run({ type: 'setForceUpdate', value: false });
    const mk = (closed) => JSON.parse(A.admin.rulesText(closed));
    rules = mk(false); await A.access.recheck();
    const V = await start(app('b'.repeat(16)));
    await V.access.submit(K.viejo); await calm();
    const claimed = Object.keys(data.claims || {}).length;
    await A.admin.syncAccounts(); await V.access.recheck(); await calm();
    let sec = await A.admin.readSecurity({});
    check('seguridad: alguien de antes se presenta y la app del admin lo habilita sola', V.access.get().state === 'ok' && claimed === 1 && !Object.keys(data.claims || {}).length && sec.people.find((p) => p.name === 'viejo').ready && !sec.people.find((p) => p.name === 'otro').ready, `presentados ${claimed}`);
    const e = sec.people.find((p) => p.name === 'viejo').list[0];
    check('seguridad: la entrada queda registrada con la IP recortada', !!e && e.i === '181.45.x.x' && e.c === 'AR' && !JSON.stringify(data.logins).includes('181.45.12'), JSON.stringify(e));

    rules = mk(true);
    check('seguridad: la app reconoce la base cerrada', !T || (await A.access.baseState()) === 'closed', T ? '' : 'sin targaryen');
    await V.access.recheck(); await A.access.recheck();
    check('seguridad: con la base cerrada siguen entrando los habilitados', V.access.get().state === 'ok' && A.access.isCaptain(), V.access.get().reason);
    const before = signups;
    const F = await start(app('f'.repeat(16)));
    await F.access.submit(K.falsa);
    check('seguridad: una clave inventada no entra ni crea una cuenta', F.access.get().state === 'locked' && F.access.get().reason === 'bad-key' && signups === before, F.access.get().reason);
    const O = await start(app('c'.repeat(16)));
    await O.access.submit(K.otro); const first = O.access.get().reason; await calm();
    await A.admin.syncAccounts(); await O.access.recheck();
    check('seguridad: el que llega tarde espera y entra solo', !T || (first === 'pending' && O.access.get().state === 'ok'), `${first} → ${O.access.get().state}`);
    const made = await A.admin.run({ type: 'addUser', name: 'Nueva' });
    const N = await start(app('d'.repeat(16)));
    await N.access.submit(made.extra.key); await calm();
    check('seguridad: una clave recién creada entra en el acto', N.access.get().state === 'ok' && N.access.get().name === 'Nueva', N.access.get().reason);
    await A.admin.run({ type: 'removeUser', name: 'Nueva' }); await calm(); await A.admin.syncAccounts();
    await N.access.recheck();
    check('seguridad: a quien se quita se le cierra también la base', N.access.get().state === 'locked' && N.access.get().reason === 'revoked', N.access.get().reason);
    await A.admin.run({ type: 'restoreUser', name: 'Nueva' });
    await N.access.recheck(); await calm(); await A.admin.syncAccounts(); await N.access.recheck();
    check('seguridad: al reactivarlo vuelve a entrar', N.access.get().state === 'ok', N.access.get().reason);
    await A.admin.run({ type: 'banPc', name: 'viejo', pc: 'b'.repeat(16) }); await V.access.recheck();
    const V2 = await start(app('b'.repeat(16))); await V2.access.submit(K.otro);
    check('seguridad: una PC vetada no entra ni reinstalando ni con otra clave', V.access.get().reason === 'banned' && V2.access.get().reason === 'banned', `${V.access.get().reason}/${V2.access.get().reason}`);
    let mine = ''; try { await A.admin.run({ type: 'banPc', name: 'admin', pc: 'a'.repeat(16) }); } catch (err) { mine = err.message; }
    check('seguridad: el admin no puede vetar su propia PC', /tu PC/.test(mine), mine);
    await A.admin.run({ type: 'setBeta', name: 'otro', value: true }); await O.access.recheck();
    check('beta: la reciben el admin y los anotados', A.access.isBeta() && O.access.isBeta() && !N.access.isBeta(), '');
  } finally { globalThis.fetch = real; }

  /* ── Avisos y versiones, sin red ── */
  const L = require(path.join(SRC, 'logins.js'));
  const now = Date.now(), ent = (o) => ({ t: now - 1000, h: 'p1', f: 'x', c: 'AR', v: '1.0.62', b: 'bueno', ...o });
  const w = L.warnings([{ name: 'Ana', list: [ent(), ent({ h: 'p2', c: 'ES' })] }, { name: 'Beto', list: [ent({ b: 'otro' })] }, { name: 'Caro', list: [ent({ h: 'p9', b: 'carpeta' })] }, { name: 'Dani', list: [ent({ h: 'p8' })] }], { '1.0.62': 'bueno' }, now).map((x) => x.text).join(' | ');
  check('seguridad: avisa PC compartida, varias PCs, dos países y app modificada', /Ana entró desde/.test(w) && /2 PCs/.test(w) && /misma PC: Ana y Beto/.test(w) && /Beto.*modificada/.test(w) && /Caro usa la app desarmada/.test(w) && !/Dani/.test(w), w);
  check('seguridad: la IPv6 compara la casa y no el equipo', L.maskIp('2800:810:4a1:b2::1').f === L.maskIp('2800:0810:04a1:00b2:9:8:7:6').f && L.maskIp('2800:810:4a1:b3::1').f !== L.maskIp('2800:810:4a1:b2::1').f, L.maskIp('2800:810:4a1:b2::1').i);
  const U = require(path.join(SRC, 'updater.js'));
  const feeds = (s, b) => { globalThis.fetch = async (u) => { const v = /\/beta\//.test(u) ? b : s; return { ok: !!v, status: v ? 200 : 404, json: async () => ({ channels: { [/\/beta\//.test(u) ? 'beta' : 'stable']: { version: v, url: 'https://github.com/x.exe' } } }) }; }; };
  const out = [];
  try { for (const [s, b, on] of [['1.0.62', '1.0.63', true], ['1.0.62', '1.0.63', false], ['1.0.64', '1.0.63', true], ['1.0.62', '', true]]) { feeds(s, b); out.push((await U.check('1.0.61', on)).latest); } } finally { globalThis.fetch = real; }
  check('beta: cada uno recibe la versión que le toca', out.join() === '1.0.63,1.0.62,1.0.64,1.0.62', out.join());
};
