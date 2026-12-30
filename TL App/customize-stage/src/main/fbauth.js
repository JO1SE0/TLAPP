'use strict';

/**
 * Cuenta de cada persona en Firebase, sacada de su clave.
 *
 * Hasta acá la base aceptaba a cualquiera que supiera la dirección: las firmas
 * evitaban que alguien se hiciera pasar por otro, pero no que leyera todo o lo
 * borrara. Ahora cada app entra con una cuenta (correo y contraseña que salen de
 * la clave: nadie los ve ni los escribe) y las reglas de la base sólo dejan
 * pasar a quien el admin habilitó:
 *
 *     who/<mid>    = <pid>          lo escribe SÓLO el admin
 *     claims/<mid> = { p, s, t }    «esta cuenta es de esta clave», firmado
 *
 * `mid` sale de la clave y no se puede deducir de nada público. Las claves nuevas
 * se habilitan al crearlas; las de antes dejan un `claims` y la app del admin lo
 * comprueba y lo pasa a `who` sola.
 *
 * Sin `firebaseKey` en access.json todo esto queda apagado y la base se usa como
 * antes. Con las reglas viejas (abiertas) también anda: la identificación viaja
 * igual y la base la ignora. Por eso se puede publicar primero y cerrar después.
 */

const crypto = require('crypto');
const identity = require('./identity');

const DOMAIN = 'tlapp.example.com'; // reservado (RFC 2606): nunca le llega un correo a nadie
const TIMEOUT_MS = 10000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const midOf = (key) => sha(`tl-app:mail:${identity.normalizeKey(key)}`).slice(0, 32);
const passOf = (key) => sha(`tl-app:pass:${identity.normalizeKey(key)}`);
const mailOf = (key) => `${midOf(key)}@${DOMAIN}`;
const claimText = (mid, t) => `claim|${mid}|${t}`;

let apiKey = '';
let host = '';
let cur = null; // { norm, mid, token, refresh, until }
let pending = null;

function configure(opts) {
  const k = String((opts && opts.apiKey) || '');
  apiKey = /^[A-Za-z0-9_-]{20,80}$/.test(k) ? k : '';
  try { host = opts && opts.base ? new URL(opts.base).host : ''; } catch { host = ''; }
}
const enabled = () => !!(apiKey && host);

async function post(url, body) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', signal: c.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(String((j && j.error && j.error.message) || `HTTP ${res.status}`));
      err.code = err.message.split(/[ :]/)[0];
      throw err;
    }
    return j;
  } finally { clearTimeout(timer); }
}
const account = (what, key) => post(`https://identitytoolkit.googleapis.com/v1/accounts:${what}?key=${apiKey}`, { email: mailOf(key), password: passOf(key), returnSecureToken: true });

const NO_ACCOUNT = new Set(['EMAIL_NOT_FOUND', 'INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD']);

/**
 * Entra con la clave. `create`: si no tiene cuenta, hacérsela (sólo para claves
 * que ya se sabe que son del club: una clave inventada no crea nada).
 * → 'off' (sin configurar) · 'ok' · 'none' (no hay cuenta) · 'error' (sin red)
 */
async function login(key, create) {
  if (!enabled() || !key) return 'off';
  const norm = identity.normalizeKey(key);
  if (cur && cur.norm === norm && cur.until > Date.now() + 60000) return 'ok';
  let r;
  try { r = await account('signInWithPassword', key); }
  catch (e) {
    if (!NO_ACCOUNT.has(e.code)) return 'error';
    if (!create) { if (cur && cur.norm !== norm) cur = null; return 'none'; }
    try { r = await account('signUp', key); } catch { return 'error'; }
  }
  if (!r || !r.idToken) return 'error';
  cur = { norm, mid: midOf(key), token: r.idToken, refresh: r.refreshToken || '', until: Date.now() + (Number(r.expiresIn) || 3600) * 1000 };
  return 'ok';
}

/** Deja hecha la cuenta de una clave recién creada (sin cambiar con cuál estoy adentro). */
async function ensure(key) {
  if (!enabled()) return;
  try { await account('signUp', key); } catch (e) { if (e.code !== 'EMAIL_EXISTS') throw e; }
}

/** El pase vigente ('' si no hay). Dura una hora; se renueva 5 minutos antes. */
async function token() {
  if (!enabled() || !cur) return '';
  if (cur.until > Date.now() + 5 * 60000) return cur.token;
  if (!pending) {
    const mine = cur;
    pending = post(`https://securetoken.googleapis.com/v1/token?key=${apiKey}`, { grant_type: 'refresh_token', refresh_token: mine.refresh })
      .then((r) => {
        if (!r.id_token) return;
        mine.token = r.id_token;
        mine.refresh = r.refresh_token || mine.refresh;
        mine.until = Date.now() + (Number(r.expires_in) || 3600) * 1000;
      }).catch(() => {}).then(() => { pending = null; });
  }
  await pending;
  return cur && cur.until > Date.now() ? cur.token : '';
}

/** La misma dirección con el pase puesto, si es de nuestra base. Cualquier otra sale igual que entró. */
async function sign(url) {
  if (!enabled() || !cur) return url;
  try { if (new URL(url).host !== host) return url; } catch { return url; }
  const t = await token();
  return t ? `${url}${url.includes('?') ? '&' : '?'}auth=${encodeURIComponent(t)}` : url;
}

const reset = () => { cur = null; };

module.exports = { configure, enabled, login, ensure, token, sign, reset, midOf, claimText, DOMAIN, current: () => (cur ? cur.mid : '') };
