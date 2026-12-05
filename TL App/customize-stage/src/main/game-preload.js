'use strict';

/**
 * Se ejecuta DENTRO de la página de HaxBall, antes que sus propios scripts.
 *
 * Corre con contextIsolation desactivado, así que comparte el `window` de la
 * página. `require` vive sólo en el scope de este módulo y nunca se cuelga de
 * window, de modo que la página no recibe Node.
 *
 * Trabajos:
 *   1. Escribir la configuración del usuario en el localStorage de haxball.com
 *      ANTES de que el juego arranque, así la toma como propia.
 *   2. Re-estilizar el juego (tema) y sacarle el sitio de alrededor.
 *   3. Overlay, telemetría y detección de partida en curso.
 *   4. Comandos propios del chat, avatar y moderación.
 */

const { ipcRenderer } = require('electron');
const ball3d = require('./ball-3d');
const lookfx = require('./look');
const discArt = require('./disc-art');
lookfx.setBallPhotos(require('./ball-photos'));
const zoomControl = require('./game-zoom');
const themes = require('./themes');
const roomUi = require('./room-ui');
const clubGoal = require('./club-goal');
let goalSfx = null;
try { goalSfx = require('../renderer/js/goal-sfx.js'); } catch { /* sin sonidos incluidos */ }
/* Las grabaciones de «Pelota real» se leen del disco acá mismo (assets/sfx). */
try {
  if (goalSfx && goalSfx.setSampleSource) {
    goalSfx.setSampleSource((kind) => {
      const fs = require('fs');
      const path = require('path');
      const dir = path.join(__dirname, '..', '..', 'assets', 'sfx');
      const files = fs.readdirSync(dir).filter((f) => f.startsWith(`${kind}-`) && f.endsWith('.ogg')).sort();
      return files.map((f) => { const b = fs.readFileSync(path.join(dir, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
    });
  }
} catch { /* sin grabaciones: suena el sintetizado */ }
const gif = require('./gif');
const haxball = require('./haxball-settings');
const countries = require('./countries');
const { canonicalTeam, isAvatarNotice } = require('./game-i18n');

/* ------------------------------------------------------------------ *
 * Desactivación de desynchronized en Canvas 2D (Fijación HaxZero L6317)
 * ------------------------------------------------------------------ *
 * HaxBall web pide getContext('2d', { desynchronized: true }). En Electron /
 * Chromium con el V-Sync apagado, desynchronized: true desborda el pipeline
 * gráfico a 2200 FPS y produce tirones visuales (stuttering).
 *
 * HaxZero lo soluciona de dos formas:
 *   1. Pone low_latency_canvas = false por defecto (game-min-original.js:L8035)
 *   2. Fuerza desynchronized: false en getContext (game-min-original.js:L6317)
 *
 * El hook en el window de este preload cubre los canvas del documento principal.
 * El del iframe se instala aparte en onNewGameDocument() porque cada iframe
 * tiene su propio prototipo de HTMLCanvasElement.
 */
function hookDesynchronized(win) {
  try {
    const proto = win.HTMLCanvasElement && win.HTMLCanvasElement.prototype;
    if (!proto || proto.__tvmDesyncHooked) return;
    proto.__tvmDesyncHooked = true;
    const orig = proto.getContext;
    proto.getContext = function (type, options) {
      if (type === '2d') {
        // Modo experimental de baja latencia: se respeta lo que pide el juego (desincronizado).
        let lowLat = false;
        try { lowLat = !!(state.config && state.config.perf && state.config.perf.lowLatencyCanvas); } catch (e) { /* state aún sin armar */ }
        /*
         * La cancha opaca. HaxBall marca su canvas con `mozOpaque`: con eso se
         * le pide además `alpha: false`, así la placa no tiene que mezclar la
         * cancha con lo que hay debajo en cada cuadro. Las texturas de las
         * fichas y los nombres no llevan la marca y quedan transparentes.
         */
        if (this.mozOpaque === true) {
          if (!options) options = {};
          if (typeof options === 'object') options.alpha = false;
        }
        if (lowLat) return orig.call(this, type, options);
        if (!options) options = { desynchronized: false };
        else if (typeof options === 'object') options.desynchronized = false;
      }
      return orig.call(this, type, options);
    };
  } catch (e) {}
}
hookDesynchronized(window);

const state = {
  config: null,
  startedAt: Date.now(),
  fps: 0,
  ping: null,
  overlayVisible: true,
  playing: false,
  view: null,
  /** Nombre de la sala en la que estás, o null. Último recurso para identificarla. */
  roomName: null,
  /**
   * El código de la sala (el del link `?c=`), dicho por HaxBall al entrar o al
   * hostear. Es lo que junta en el sitio a los clientes de una misma sala: ver
   * `reportRoomInfo`.
   */
  roomToken: null,
  /** Hay un panel del cliente abierto encima de la cancha. */
  clientPanelOpen: false,
  /** La ventana está minimizada: nadie está mirando esto. */
  minimized: false,
  /**
   * Esta pestaña de juego está ATRÁS: hay otra al frente. Se sigue jugando
   * —la sala, la conexión y la simulación siguen— pero a un ritmo de cuadros
   * mínimo y sin sonido. Lo pone el proceso principal (`game:background`).
   */
  background: false,
  /**
   * Si el rol VIP está activo. Lo dice el proceso principal (`isVip()`), que es
   * el único que sabe del vencimiento: la config sola no alcanza.
   */
  vip: false
};

/**
 * Resolución interna que la interfaz pide para la cancha.
 *
 * Es la resolución que el jugador eligió en Ajustes: el iframe del juego se
 * dibuja a ese tamaño y se ESTIRA hasta llenar lo que haya —la ventana o la
 * pantalla entera—, deformándose si la proporción no coincide. Es lo que se
 * pide con «1080x1080»: una cancha cuadrada estirada a lo ancho, no una ventana
 * cuadrada. La ventana no cambia de tamaño por esto.
 */
let gameViewport = { enabled: false, width: 16, height: 9 };

function applyGameViewport() {
  const frame = document.querySelector('iframe.gameframe') || document.querySelector('iframe[src*="game"]');
  if (!frame) return;

  const host = frame.parentElement;
  /*
   * Atrás, o sin resolución pedida, el iframe vuelve al CSS normal de HaxBall.
   *
   * Atrás importa: el `<webview>` de una pestaña de atrás mide 1×1 px (ver
   * `.stage__frame webview.is-bg` en app.css), y estirar la resolución elegida
   * sobre eso sería pedirle a Chromium una superficie de 1360×860 para
   * componerla en un píxel. Sin esto, el iframe se queda con el tamaño del
   * documento, que es ese píxel: el canvas se dibuja de 1×1 y no cuesta nada.
   */
  if (!gameViewport.enabled || state.background) {
    ['position', 'width', 'height', 'left', 'top', 'transform', 'transform-origin', 'border'].forEach((name) => {
      frame.style.removeProperty(name);
    });
    return;
  }

  const vw = Math.max(1, (host && host.clientWidth) || window.innerWidth || 1);
  const vh = Math.max(1, (host && host.clientHeight) || window.innerHeight || 1);
  const wantedW = Math.max(1, Number(gameViewport.width) || 16);
  const wantedH = Math.max(1, Number(gameViewport.height) || 9);

  // La cancha conserva internamente la resolución elegida, pero se estira hasta
  // llenar la pantalla. Si la medida pedida supera el monitor, primero se baja
  // en bloque para no crear una superficie gigante (la causa de varios freezes).
  const safeScale = Math.min(1, vw / wantedW, vh / wantedH);
  const width = Math.max(1, Math.round(wantedW * safeScale));
  const height = Math.max(1, Math.round(wantedH * safeScale));
  const scaleX = vw / width;
  const scaleY = vh / height;

  frame.style.setProperty('position', 'absolute', 'important');
  frame.style.setProperty('width', `${width}px`, 'important');
  frame.style.setProperty('height', `${height}px`, 'important');
  frame.style.setProperty('left', '0', 'important');
  frame.style.setProperty('top', '0', 'important');
  frame.style.setProperty('transform-origin', '0 0', 'important');
  frame.style.setProperty('transform', `scale(${scaleX}, ${scaleY})`, 'important');
  frame.style.setProperty('border', '0', 'important');
}

/* ------------------------------------------------------------------ *
 * 1 · Configuración de HaxBall
 * ------------------------------------------------------------------ */

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

let _isTVMSyncingStorage = false;
function writeStorage(key, value) {
  try {
    if (localStorage.getItem(key) === value) return false;
    _isTVMSyncingStorage = true;
    localStorage.setItem(key, value);
    _isTVMSyncingStorage = false;
    return true;
  } catch {
    _isTVMSyncingStorage = false;
    return false; // modo privado o storage lleno
  }
}

// Interceptamos setItem globalmente porque el evento 'storage' no se dispara
// en la misma ventana que hace el cambio, y HaxBall comparte el `window` con nosotros.
const origSetItem = Storage.prototype.setItem;
Storage.prototype.setItem = function(key, value) {
  origSetItem.call(this, key, value);
  if (_isTVMSyncingStorage) return;
  
  if (this === localStorage) {
    const patch = haxball.fromStorage((k) => k === key ? value : null);
    if (Object.keys(patch).length > 0) {
      ipcRenderer.send('cfg:set', { game: patch });
    }

    /*
     * El apodo también, y no es un detalle: es lo ÚNICO que ata una fila de la
     * lista de jugadores con un cliente.
     *
     * `fromStorage` sólo devuelve ajustes de juego; el apodo va aparte porque
     * `toStorage` lo recibe aparte. O sea que cambiarlo con el botón «Change
     * Nick» de HaxBall no volvía nunca a la config: el cliente seguía creyendo
     * que te llamabas como la última vez que lo escribiste acá. Y con eso roto
     * se rompe todo lo que depende del nombre — tu escudo y tu diamante no
     * aparecían en la lista, y los demás con el cliente tampoco te veían,
     * porque el latido de presencia le decía al sitio el nombre viejo.
     */
    // `state.config` puede no existir todavía: esto se instala antes de `boot()`.
    if (key === haxball.NICK_KEY && state.config) {
      const nick = String(value || '').trim();
      if (nick && nick !== (state.config.general.nickname || '').trim()) {
        state.config.general.nickname = nick;
        ipcRenderer.send('cfg:set', { general: { nickname: nick } });
        safe(paintPeersNow);
        reportRoomInfo(state.view);
      }
    }
  }
};

/** Repinta las marcas de la lista, si hay lista. */
function paintPeersNow() {
  const doc = gameDocument();
  if (doc) paintPeers(doc);
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nada que hacer */
  }
}

/**
 * HaxBall lee estas claves al iniciar. El preload corre antes que sus scripts
 * y comparte origen con el iframe del juego, así que alcanza con escribirlas.
 */
function writeGameSettings() {
  const values = haxball.toStorage(
    state.config.game,
    state.config.general.nickname,
    state.config.avatar && state.config.avatar.static
  );

  // HaxBall conserva su propio `fps_limit` en localStorage y, si quedó en 1
  // desde una sesión anterior, saltea dibujos hasta rondar los 35 FPS aunque el
  // cliente diga «Sin límite». El techo opcional del cliente ya se aplica por
  // separado; el limitador interno debe quedar siempre apagado.
  values.fps_limit = '0';

  let written = 0;
  for (const [key, value] of Object.entries(values)) {
    if (writeStorage(key, value)) written++;
  }

  // Tolerancia de input en 0 para mínima latencia del motor
  writeStorage('input_tolerance', '0');

  // Forzar low_latency_canvas a 0: en Electron con V-Sync apagado,
  // desynchronized: true causa 2200 FPS descontrolados con stuttering.
  // HaxZero también lo deja apagado por defecto (game-min-original.js:L8035).
  writeStorage('low_latency_canvas', '0');

  // La identidad activa, si el jugador eligió una de las guardadas.
  const auth = activeAuthKey();
  if (auth && writeStorage(haxball.AUTH_KEY, auth)) written++;

  // Controles: sólo si el jugador los tocó desde el cliente. Un mapa vacío
  // significa "dejá los que tenga HaxBall".
  const keys = state.config.keys;
  if (keys) {
    if (Object.keys(keys).length) {
      if (writeStorage(haxball.KEYS_KEY, haxball.serializeKeys(keys))) written++;
    } else {
      removeStorage(haxball.KEYS_KEY);
      written++;
    }
  }

  // Bandera elegida a mano. Sin elección se borra el override, para que vuelva
  // a mandar la detección automática de HaxBall.
  const country = countryFor(state.config.countryOverride);
  if (country) {
    if (writeStorage(haxball.GEO_OVERRIDE_KEY, haxball.serializeGeo(country))) written++;
  } else {
    removeStorage(haxball.GEO_OVERRIDE_KEY);
  }

  // Y lo mismo, pero al juego que ya está corriendo: el localStorage sólo lo
  // mira al arrancar. Sin esto nada de lo de arriba se ve hasta recargar.
  safe(applyGameSettingsLive, gameDocument(), values);

  return written;
}

/* ── Ajustes de HaxBall en vivo ──────────────────────────────────────────────
 *
 * Escribir el localStorage no alcanza: el juego lee cada opción UNA vez, al
 * arrancar, y se queda con el valor cacheado adentro (`class ra`). Por eso
 * cambiar la cámara o la escala de resolución no hacía nada hasta recargar — y
 * recargar te saca de la sala, así que en la práctica no se aplicaban nunca.
 *
 * `game-patch.js` publica el objeto de ajustes en `window.__tvmSettings`. Cada
 * opción es un objeto con la clave de storage adentro y dos métodos: leer y
 * escribir. Escribir actualiza el valor cacheado Y el localStorage de una, que
 * es lo que hace la propia HaxBall desde su menú.
 *
 * Los nombres están minificados y cambian entre versiones, así que no se
 * hardcodea ninguno: la opción se busca por su clave de storage y los métodos
 * por su aridad (leer no toma argumentos, escribir toma uno).
 */

/** Cache de la introspección: se rehace si cambia el objeto (recarga del juego). */
let liveSettingsFor = null;
let liveSettingsIndex = null;

function gameSettingsObject(doc) {
  const view = doc && doc.defaultView;
  const cfg = view && view.__tvmSettings;
  return cfg && typeof cfg === 'object' ? cfg : null;
}

/**
 * Mapa `clave de storage` → { set(valor) } para todas las opciones del juego.
 */
function buildLiveSettingsIndex(cfg) {
  const index = new Map();

  for (const field of Object.keys(cfg)) {
    const entry = cfg[field];
    if (!entry || typeof entry !== 'object') continue;

    // La clave de storage es la única cadena que guarda cada opción.
    const key = Object.keys(entry).map((k) => entry[k]).find((v) => typeof v === 'string');
    if (!key) continue;

    const proto = Object.getPrototypeOf(entry);
    if (!proto) continue;
    const methods = Object.getOwnPropertyNames(proto)
      .filter((n) => n !== 'constructor' && typeof proto[n] === 'function');
    const getter = methods.find((n) => proto[n].length === 0);
    const setter = methods.find((n) => proto[n].length === 1);
    if (!getter || !setter) continue;

    index.set(key, {
      get: () => entry[getter](),
      set: (value) => entry[setter](value)
    });

    if (!proto.__tvmWrapped) {
      proto.__tvmWrapped = true;
      const origSetter = proto[setter];
      proto[setter] = function(value) {
        const selfKey = Object.keys(this).map((k) => this[k]).find((v) => typeof v === 'string');
        const setting = selfKey && haxball.SETTINGS.find(s => s.key === selfKey);
        if (setting && setting.type === 'range') value = Number(haxball.normalize(setting, value));
        const result = origSetter.call(this, value);
        if (_isTVMSyncingLive) return result;
        if (setting) reportGameSetting(setting.id, haxball.normalize(setting, this[getter]()));
        return result;
      };
    }
  }

  return index;
}

function liveSettings(doc) {
  const cfg = gameSettingsObject(doc);
  if (!cfg) return null;
  if (liveSettingsFor !== cfg) {
    liveSettingsFor = cfg;
    liveSettingsIndex = safe(buildLiveSettingsIndex, cfg) || new Map();
  }
  return liveSettingsIndex;
}

/**
 * Empuja los valores al juego ya andando. Devuelve cuántos cambiaron.
 *
 * El valor va CONVERTIDO al tipo que espera cada opción: adentro del juego son
 * números y booleanos, no las cadenas "0"/"1" del storage. Escribir la cadena
 * dejaría `"0"` como valor vivo, que es verdadero.
 *
 * @param {Document} doc
 * @param {Record<string,string>} values  lo mismo que va al localStorage
 */
let _isTVMSyncingLive = false;
let pendingGameSettings = {}, gameSettingsTimer = null;
function reportGameSetting(id, value) {
  if (state.config.game[id] === value) return;
  state.config.game[id] = value;
  pendingGameSettings[id] = value;
  clearTimeout(gameSettingsTimer);
  gameSettingsTimer = setTimeout(() => {
    ipcRenderer.send('game:settings-changed', pendingGameSettings);
    pendingGameSettings = {};
  }, 80);
}
function applyGameSettingsLive(doc, values) {
  const index = liveSettings(doc);
  if (!index) return 0;

  let changed = 0;
  _isTVMSyncingLive = true;
  for (const [key, raw] of Object.entries(values)) {
    const entry = index.get(key);
    if (!entry) continue;
    try {
      const current = entry.get();
      const next = coerceLike(current, raw);
      if (next === null || next === current) continue;
      entry.set(next);
      changed++;
    } catch {
      /* una opción rara no puede tumbar a las demás */
    }
  }
  _isTVMSyncingLive = false;
  return changed;
}

/** Convierte el texto del storage al tipo que ya tiene esa opción adentro. */
function coerceLike(current, raw) {
  const text = String(raw);
  if (typeof current === 'boolean') return text !== '0' && text !== 'false';
  if (typeof current === 'number') {
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof current === 'string' || current === null || current === undefined) return text;
  return null;
}



function countryFor(code) {
  if (!code) return null;
  return countries.find(code);
}

function activeAuthKey() {
  const auth = state.config.auth;
  if (!auth || !auth.activeId) return null;
  const item = (auth.items || []).find((a) => a.id === auth.activeId);
  return item && item.key ? item.key : null;
}

/**
 * Primer arranque de esta versión: el cliente pasó a manejar ajustes que antes
 * sólo vivían dentro de HaxBall (extrapolación, avatar, sonido). En vez de
 * pisarlos con los valores de fábrica, se adopta lo que el jugador ya tenía.
 */
function adoptExistingSettings() {
  if (state.config.general.adoptedGameSettings) return;

  const game = haxball.fromStorage(readStorage);
  const nickname = readStorage(haxball.NICK_KEY) || '';
  const avatarFace = readStorage(haxball.AVATAR_KEY) || '';
  const authKey = readStorage(haxball.AUTH_KEY) || '';

  ipcRenderer.send('game:adopt-settings', {
    game,
    nickname: state.config.general.nickname || nickname,
    avatar: avatarFace,
    authKey
  });

  // Se aplica también en memoria para que este arranque ya sea coherente.
  Object.assign(state.config.game, game);
  if (!state.config.general.nickname && nickname) state.config.general.nickname = nickname;
  if (!state.config.avatar.static && avatarFace) state.config.avatar.static = avatarFace;
  state.config.general.adoptedGameSettings = true;
}

/* ------------------------------------------------------------------ *
 * 2 · Apariencia
 * ------------------------------------------------------------------ */

/** Saca el header del sitio y la publicidad: queda sólo la cancha. */
function applyCleanMode(enabled) {
  // El preload corre antes que el documento exista; en ese caso no hay dónde
  // colgar el <style> todavía y se reintenta cuando el body está listo.
  const mount = document.head || document.documentElement;
  if (!mount) return;

  let style = document.getElementById('tvm-clean');
  if (!enabled) {
    if (style) style.remove();
    return;
  }
  if (!style) {
    style = document.createElement('style');
    style.id = 'tvm-clean';
    mount.append(style);
  }
  style.textContent = `
    .header, .rightbar { display: none !important; }
    .container { width: 100vw !important; height: 100vh !important; position: relative !important; overflow: hidden !important; background: #000 !important; }
    .gameframe { width: 100% !important; height: 100% !important; border: 0 !important; }
    body { overflow: hidden !important; background: #000 !important; margin: 0 !important; }
  `;
}

function currentPalette() {
  const look = state.config.appearance;
  const p = themes.palette(look.theme, look.accent, look.customThemes);
  // Colores de los equipos a elección: también los usa la interfaz de la sala
  // (marcador, listas, chat) para que todo diga lo mismo.
  const v = state.config.visual || {};
  if (v.teamColors === 'mine') {
    if (/^#[0-9a-f]{6}$/i.test(v.teamRed || '')) p.red = v.teamRed;
    if (/^#[0-9a-f]{6}$/i.test(v.teamBlue || '')) p.blue = v.teamBlue;
  }
  return p;
}

/*
 * Camisetas a elección (ver `patchTeamKit` en game-patch.js). Se llama por
 * jugador y por cuadro: con la opción apagada devuelve lo mismo que recibió, y
 * prendida devuelve un objeto cacheado — así HaxBall ve «la misma camiseta» y no
 * rearma la textura. Se rearma sola una vez cuando cambia el color.
 */
const HB_RED = 15035990;   // #E56E56, la camiseta roja de fábrica
const HB_BLUE = 5671397;   // #5689E5, la azul
const teamKits = new WeakMap();
const teamPick = { on: false, red: -1, blue: -1, keep: false };
function syncTeamPick() {
  const v = state.config.visual || {};
  const hex = (h) => (/^#[0-9a-f]{6}$/i.test(h || '') ? parseInt(h.slice(1), 16) : -1);
  teamPick.red = hex(v.teamRed);
  teamPick.blue = hex(v.teamBlue);
  // «Los míos» sin ningún color elegido no cambia nada (y no tapa la del club).
  teamPick.on = v.teamColors === 'mine' && (teamPick.red >= 0 || teamPick.blue >= 0);
  teamPick.keep = !!v.teamKeepKits;
}
/*
 * ── La camiseta del club ────────────────────────────────────────────────
 *
 * Con dos o más socios verificados en un equipo, ese equipo se pinta con la
 * camiseta de Toda la Lecce (sólo en la pantalla de quien tiene la app). Si los
 * dos equipos califican —un interno—, el rojo usa la titular y el azul la
 * alternativa, así no quedan iguales.
 *
 * Las camisetas van en el formato del comando /colors de HaxBall:
 *   «<ángulo> <color del número> <franja 1> [franja 2] [franja 3]»
 * PROVISORIAS hasta que lleguen las del club: azul marino y dorado del escudo.
 */
const CLUB_KITS = {
  home: '60 C9A85C 0F1D3A 172A50 0F1D3A',
  away: '60 0F1D3A C9A85C E9D49A C9A85C'
};
function parseKit(line) {
  const parts = String(line || '').trim().split(/\s+/);
  const angle = Number(parts[0]);
  const hex = parts.slice(1).filter((x) => /^[0-9a-f]{6}$/i.test(x)).map((x) => parseInt(x, 16));
  if (!Number.isFinite(angle) || hex.length < 2) return null;
  return { sd: angle, pd: hex[0], ib: hex.slice(1, 4) };
}
const clubKit = { teams: { 1: false, 2: false }, kits: { 1: parseKit(CLUB_KITS.home), 2: parseKit(CLUB_KITS.away) }, checkedAt: 0 };
/** Cuántos socios hay en cada equipo (una vez por segundo, con la sala a mano). */
function syncClubKit(f, room, now) {
  if (now - clubKit.checkedAt < 1000) return;
  clubKit.checkedAt = now;
  const on = !!(state.config.pitch && state.config.pitch.clubKit !== false);
  const count = { 1: 0, 2: 0 };
  const players = on && room && f.team && f.name ? room[f.players] : null;
  if (players) {
    const me = myNick();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const t = p && p[f.team];
      if (!t) continue;
      const side = canonicalTeam(String(t[f.name] || ''));
      const id = side === 'Red' ? 1 : side === 'Blue' ? 2 : 0;
      if (!id) continue;
      const nick = String(p[f.name] || '').trim();
      const peer = nick ? peers.get(nick) : null;
      if ((peer && peer.name && !peer.soc) || (selfClub && selfClub.name && !selfClub.soc && nick && nick === me)) count[id]++;
    }
  }
  const both = count[1] >= 2 && count[2] >= 2;
  clubKit.teams[1] = count[1] >= 2;
  clubKit.teams[2] = count[2] >= 2;
  // Interno: titular el rojo, alternativa el azul. Si califica uno solo, lleva la titular.
  clubKit.kits[1] = parseKit(CLUB_KITS.home);
  clubKit.kits[2] = parseKit(both ? CLUB_KITS.away : CLUB_KITS.home);
}
const clubKitCache = new Map();
function clubKitFor(team) {
  const kit = clubKit.kits[team];
  if (!kit) return null;
  const key = `${team}|${kit.sd}|${kit.pd}|${kit.ib.join(',')}`;
  let obj = clubKitCache.get(key);
  if (!obj) { obj = kit; clubKitCache.set(key, obj); }
  return obj;
}
/*
 * Camisetas lisas (pitch.plainKits): cada equipo en su color liso con el número
 * en blanco, sin las camisetas que puso la sala. Sólo en tu pantalla. El
 * objeto se arma una vez por color: mismo objeto, misma textura.
 */
const plainKitCache = new Map();
function plainKit(team) {
  // El rojo y el azul de siempre de HaxBall: lisas es «sin colores de nadie».
  const c = team === 1 ? HB_RED : HB_BLUE;
  let k = plainKitCache.get(c);
  if (!k) { k = { sd: 0, pd: 0xffffff, ib: [c] }; plainKitCache.set(c, k); }
  return k;
}
function teamKit(team, kit) {
  return teamKitPick(team, kit);
}

function teamKitPick(team, kit) {
  // La camiseta del club va primero: sale con las lisas prendidas o apagadas.
  if (kit && clubKit.teams[team]) return clubKitFor(team) || kit;
  if (kit && (team === 1 || team === 2) && state.config && state.config.pitch && state.config.pitch.plainKits) return plainKit(team);
  if (!teamPick.on || !kit) return kit;
  const col = team === 1 ? teamPick.red : team === 2 ? teamPick.blue : -1;
  if (col < 0) return kit;
  if (teamPick.keep && !(kit.ib && kit.ib.length === 1 && kit.ib[0] === (team === 1 ? HB_RED : HB_BLUE))) return kit;
  let per = teamKits.get(kit);
  if (!per) { per = new Map(); teamKits.set(kit, per); }
  let mine = per.get(col);
  if (!mine) {
    const r = (col >> 16) & 255, g = (col >> 8) & 255, b = col & 255;
    // El número del avatar, legible sobre el color nuevo.
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    mine = { sd: kit.sd, pd: lum > 0.62 ? 0x111111 : 0xffffff, ib: [col] };
    per.set(col, mine);
  }
  return mine;
}

/**
 * La tipografía del cliente (Outfit) en un documento que no es del cliente: el
 * del juego y el de arriba, donde viven los carteles. Una vez por documento —
 * son 56 KB de fuentes y no cambian con el tema—. Ver `fontFaceCss`.
 */
function ensureFontFace(doc) {
  if (!doc || doc.getElementById('tvm-font')) return;
  const css = roomUi.fontFaceCss();
  const mount = doc.head || doc.documentElement;
  if (!css || !mount) return;
  const style = doc.createElement('style');
  style.id = 'tvm-font';
  style.textContent = css;
  mount.append(style);
}

/** Inyecta el tema dentro del documento del juego (el iframe). */
function applyGameTheme(doc) {
  if (!doc) return;
  const mount = doc.head || doc.documentElement;
  if (!mount) return;

  const css = themes.gameCss(currentPalette(), { hudScale: state.config.appearance.hudScale, scoreboard: state.config.appearance.scoreboard, scoreboardScale: state.config.appearance.scoreboardScale, scoreboardPos: state.config.appearance.scoreboardPos });
  let style = doc.getElementById('tvm-theme');
  if (!css) {
    if (style) style.remove();
    return;
  }
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tvm-theme';
    mount.append(style);
  }
  style.textContent = css;
  safe(checkScoreboardBottom, doc);
}

/*
 * Marcador abajo. El CSS del tema cubre los dos armados posibles del juego
 * (flex: `order`; posicionado: `top/bottom`). Por si HaxBall lo tiene en el
 * flujo común, se mide: si después de un cuadro sigue en la mitad de arriba,
 * se lo fija abajo de la pantalla del juego.
 */
function checkScoreboardBottom(doc) {
  const want = (state.config.appearance || {}).scoreboardPos === 'bottom';
  const root = doc.documentElement;
  if (!want) { root.classList.remove('tvm-sb-fixed'); return; }
  const view = doc.defaultView;
  (view.requestAnimationFrame || setTimeout)(() => {
    const box = doc.querySelector('.game-state-view .bar-container');
    const host = box && box.parentElement;
    if (!box || !host || root.classList.contains('tvm-sb-fixed')) return;
    const b = box.getBoundingClientRect(), hRect = host.getBoundingClientRect();
    if (!(hRect.height > 0) || b.top + b.height / 2 >= hRect.top + hRect.height / 2) return;
    // Fijo, pero apoyado en el borde de abajo de la cancha (no de la ventana:
    // abajo de todo está el chat). Se recalcula si cambia el tamaño.
    const place = () => {
      const r = host.getBoundingClientRect();
      root.style.setProperty('--tvm-sb-bottom', `${Math.max(0, Math.round(view.innerHeight - r.bottom + 10))}px`);
    };
    // Primero se lo saca del flujo y recién ahí se mide: con el marcador
    // adentro, la cancha medía de más.
    root.classList.add('tvm-sb-fixed');
    place();
    if (!view.__tvmSbResize) { view.__tvmSbResize = true; view.addEventListener('resize', () => safe(place)); }
  });
}

/**
 * Reglas que no dependen del tema y van siempre, incluso con «Clásico» puesto
 * (que a propósito no re-estiliza nada):
 *
 *   · Los links del chat, en azul y clickeables.
 *   · Ocultar el chat, si el jugador lo pidió.
 *   · Mantener ligera la lista nativa de HaxBall cuando no está visible.
 *
 * La lista nativa se reutiliza al salir de una sala. No se debe ocultar su
 * contenido con `content-visibility: hidden`: eso también la deja vacía cuando
 * vuelve a mostrarse y los filtros ya no pueden repintar las filas.
 */
function applyClientStyles(doc) {
  if (!doc) return;
  const mount = doc.head || doc.documentElement;
  if (!mount) return;

  let style = doc.getElementById('tvm-client');
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tvm-client';
    mount.append(style);
  }

  const p = currentPalette();
  const hideChat = !!state.config.appearance.hideChat;
  // Estilo del chat, sólo en esta pantalla. Vacío = como viene el juego.
  const vis = state.config.visual || {};
  const chatScale = clampNum(vis.chatScale, 0.7, 1.8, 1);
  const chatBg = Number(vis.chatBg);
  const chatFamily = FONT_FAMILIES[vis.chatFont];
  /*
   * Mismo selector que el del tema (`.chatbox-view-contents > .log …`) más un
   * ancestro: así gana por especificidad sin depender del orden de las hojas.
   * Antes el tamaño se pedía en % con un selector más flaco y el tema, que fija
   * px con !important, lo pisaba: la escala no hacía nada.
   */
  const CHAT = '.chatbox-view .chatbox-view-contents > .log .log-contents';
  const chatCss = [
    chatScale !== 1
      ? `${CHAT} p { font-size: ${(15 * chatScale).toFixed(1)}px !important; }\n    ${CHAT} p.notice { font-size: ${(14 * chatScale).toFixed(1)}px !important; }\n    .chatbox-view .chatbox-view-contents > .input input[type="text"] { font-size: ${(14.5 * chatScale).toFixed(1)}px !important; }`
      : '',
    // Fondo propio. Con poco fondo el texto queda sobre la cancha: se refuerza la sombra.
    chatBg >= 0 && chatBg <= 0.95
      ? `html .game-view:not(.chat-bg-full) .chatbox-view .chatbox-view-contents.chatbox-view-contents { background: rgba(8, 12, 22, ${chatBg.toFixed(2)}) !important; }\n    ${CHAT} { background: transparent !important; }${chatBg < 0.4 ? `\n    ${CHAT} p { text-shadow: 0 0 3px #000, 0 1px 2px #000, 0 0 6px rgba(0,0,0,.9) !important; }` : ''}`
      : '',
    chatFamily ? `${CHAT} p, .chatbox-view .chatbox-view-contents > .input input { font-family: ${chatFamily} !important; }` : ''
  ].join('\n    ');

  /*
   * Opacidad de todo el chat y cuadro de FPS/ping (abajo a la izquierda).
   * Son reglas de CSS estáticas: no hay nada que correr por cuadro. El chat
   * vuelve a verse entero mientras se escribe, para no escribir a ciegas.
   */
  const chatOpacity = clampNum(vis.chatOpacity, 0.15, 1, 1);
  const statsOpacity = clampNum(vis.statsOpacity, 0.1, 1, 1);
  const statsStyle = String(vis.statsStyle || 'default');
  const STATS = '.game-view:not(.chat-bg-full) .stats-view';
  const STATS_STYLES = {
    minimal: `${STATS} { background: transparent !important; box-shadow: none !important; border: 0 !important; text-shadow: 0 0 3px #000, 0 1px 2px #000; }`,
    glass: `${STATS} { background: rgba(10, 14, 24, .5) !important; border: 1px solid rgba(255,255,255,.14) !important; border-radius: 10px !important; }`,
    solid: `${STATS} { background: rgba(8, 12, 22, .88) !important; border: 1px solid rgba(255,255,255,.08) !important; border-radius: 6px !important; }`,
    pill: `${STATS} { background: rgba(8, 12, 22, .7) !important; border-radius: 999px !important; padding-left: 12px !important; padding-right: 12px !important; }`
  };
  const hudCss = [
    chatOpacity < 1
      ? `html .game-view:not(.chat-bg-full) .chatbox-view { opacity: ${chatOpacity.toFixed(2)}; transition: opacity .15s; }\n    html .game-view:not(.chat-bg-full) .chatbox-view:focus-within { opacity: 1; }`
      : '',
    STATS_STYLES[statsStyle] || '',
    statsOpacity < 1 ? `${STATS} { opacity: ${statsOpacity.toFixed(2)}; }` : ''
  ].filter(Boolean).join('\n    ');

  /*
   * «Ancho completo»: el chat y el cuadro de FPS/ping son UNA barra con UN
   * fondo y UNA opacidad (la del chat de HaxBall, `--chat-opacity`). Antes cada
   * uno se pintaba por su lado y quedaban de colores distintos. Los ajustes
   * propios de fondo y opacidad aplican sólo en «compacto»; acá se ignoran.
   */
  const bar = (() => {
    const hex = String(p.bg || '').replace('#', '');
    const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
    const n = /^[0-9a-f]{6}$/i.test(full) ? parseInt(full, 16) : 0x0c0c0f;
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  })();
  const fullBarCss = `
    html .game-view.chat-bg-full .bottom-section { background: rgba(${bar}, var(--chat-opacity, .8)) !important; }
    html .game-view.chat-bg-full .chatbox-view-contents,
    html .game-view.chat-bg-full .stats-view {
      background: transparent !important;
      border: 0 !important;
      box-shadow: none !important;
    }`;

  style.textContent = `
    ${hudCss}
    ${fullBarCss}
    .tvm-link {
      color: ${p.blue} !important;
      text-decoration: underline;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .tvm-link:hover { filter: brightness(1.25); }

    /*
     * Modo espejo: el marcador acompaña a la cancha.
     *
     * El marcador es HTML —el canvas no lo toca—, así que con la cancha dada
     * vuelta quedaba el rojo a la izquierda con el rojo jugando a la derecha.
     * HaxBall lo arma simétrico (icono, tanto, guión, tanto, icono), así que
     * darlo vuelta es una línea y sale igual de prolijo que el original.
     * La clase la prende onMirrorFlip().
     */
    html.tvm-mirror .game-state-view .bar > .scoreboard { flex-direction: row-reverse; }
    html.tvm-sb-fixed .game-state-view .bar-container { position: fixed !important; left: 0 !important; right: 0 !important; top: auto !important; bottom: var(--tvm-sb-bottom, 10px) !important; z-index: 5; pointer-events: none; }
    html.tvm-sb-fixed .game-state-view .bar-container > * { pointer-events: auto; }
    html .game-state-view .bar { position: relative; }
    #tvm-poss { position: absolute; left: 12px; right: 12px; bottom: 0; height: 3px; border-radius: 3px 3px 0 0; overflow: hidden; display: flex; pointer-events: none; }
    #tvm-poss[hidden] { display: none; }
    #tvm-poss > i { display: block; flex: 50 1 0; transition: flex-grow .9s ease; }
    #tvm-poss > .r { background: #e25555; }
    #tvm-poss > .b { background: #4f7fe0; }
    html.tvm-mirror #tvm-poss { flex-direction: row-reverse; }

    /* ── Reproductor de replays: barra flotante ──────────────────────────
       Una tarjeta abajo en el centro con DOS filas:
         1. el tiempo y la línea de tiempo a todo lo ancho (con las marcas de
            colores de cada gol, que son de HaxBall);
         2. los botones: reiniciar y play, velocidades, ±5 s, ir a gol, Resumen,
            Pizarra y Salir, centrados.
       Lo de HaxBall que se repite con nuestros botones (el «1x» con su - y +) se
       esconde. El alto lo decide el contenido (HaxBall lo fija y cortaba la
       línea de tiempo cuando no entraba todo en una fila). Como flota, el chat
       sube lo que mide la barra (--tvm-replay-h, la pone el JS) para no quedar
       tapado. Sin blur ni sombras animadas. */
    /* El contenedor ocupa TODO el ancho, como el original: HaxBall calcula dónde
       está el mouse sobre la línea de tiempo contando con que la barra arranca en
       el borde izquierdo, y con una tarjeta angosta y centrada el tiempo (y el
       salto al hacer clic) salía corrido. La tarjeta que se ve es el ::before,
       centrado, y el contenedor deja pasar el mouse (sólo los botones lo toman). */
    html .replay-controls-view {
      position: fixed !important;
      left: 0 !important;
      right: 0 !important;
      margin: 0 !important;
      top: auto !important;
      bottom: calc(14px + var(--tvm-dy, 0px)) !important;
      width: auto !important;
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      overflow: visible !important;
      box-sizing: border-box !important;
      transform: none !important;
      display: flex !important;
      flex-wrap: wrap !important;
      justify-content: center !important;
      align-items: center !important;
      gap: 10px 8px !important;
      padding: 12px calc(var(--tvm-side) + 18px) !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: none !important;
      box-shadow: none !important;
      pointer-events: none;
      z-index: 2147481000;
    }
    /* La franja de abajo («cine»): una banda sólida a todo el ancho donde viven los
       controles, el chat y los FPS. La cancha se acaba arriba de ella, así que ni
       con zoom queda nada tapado. Es el ::before del contenedor (que ya mide todo
       el ancho) y llega hasta el borde de la pantalla. */
    html { --tvm-card: min(1180px, calc(100vw - 32px)); --tvm-side: calc((100vw - var(--tvm-card)) / 2); }
    html .replay-controls-view::before {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: calc(-14px - var(--tvm-dy, 0px));
      height: var(--tvm-reserve, 0px);
      z-index: -1;
      border-top: 1px solid ${p.accent || p.blue}66;
      background: linear-gradient(180deg, ${p.panel || '#141a2c'}, ${p.bg || '#0a0e1a'});
      box-shadow: 0 -12px 28px -14px rgba(0, 0, 0, .85), inset 0 1px 0 rgba(255, 255, 255, .06);
    }
    html .replay-controls-view > * { pointer-events: auto; }
    /* El chat de la replay va siempre escondido: HaxBall mide su alto para enfocar la
       cancha, así que abierto la corría hacia arriba, y tapa cancha de todos modos. */
    html .game-view.replayer .chatbox-view { display: none !important; }
    html .game-view.replayer .stats-view {
      position: fixed !important;
      left: 8px !important;
      bottom: 4px !important;
      top: auto !important;
      right: auto !important;
      z-index: 2147481100 !important;
    }
    /* La barra flota, así que la cancha ocuparía toda la pantalla y quedaría
       tapada abajo: se le reserva lo que mide la barra y HaxBall la redibuja
       entera por encima (el JS pone --tvm-reserve y avisa el cambio de tamaño). */
    html .game-view.replayer { padding-bottom: var(--tvm-reserve, 0px) !important; box-sizing: border-box !important; }
    html .replay-controls-view > * { order: 11; }
    /* Salto de fila entre la línea de tiempo y los botones. */
    html .replay-controls-view::after { content: ''; order: 3; flex: 0 0 100%; height: 0; }
    html .replay-controls-view button {
      height: 34px;
      flex: 0 0 auto;
      min-width: 36px;
      margin: 0 !important;
      padding: 0 11px !important;
      border: 0 !important;
      border-radius: 11px !important;
      background: rgba(255, 255, 255, .07) !important;
      box-shadow: none !important;
      font-weight: 700;
      color: #fff !important;
      white-space: nowrap;
      transition: background .15s ease, transform .15s ease;
    }
    html .replay-controls-view button:hover:not(:disabled) { background: rgba(255, 255, 255, .15) !important; transform: translateY(-1px); }
    html .replay-controls-view button:active:not(:disabled) { transform: translateY(0) scale(.97); }
    /* Lo que HaxBall repite con nuestras velocidades. */
    html .replay-controls-view .tvm-dup { display: none !important; }

    /* Fila 1: tiempo + línea de tiempo (la ancha es lo que se arrastra). */
    html .replay-controls-view > [data-hook="time"] {
      order: 1;
      flex: 0 0 auto;
      min-width: 48px;
      text-align: left;
      font-variant-numeric: tabular-nums;
      font-weight: 800;
      font-size: 15px;
      color: #fff !important;
    }
    html .replay-controls-view > .timebar {
      order: 2;
      position: relative !important;
      flex: 1 1 0 !important;
      min-width: 0 !important;
      width: auto !important;
      height: auto !important;
      min-height: 18px;
      margin: 0 !important;
      padding: 0 !important;
    }
    html .replay-controls-view .timebar .barbg {
      height: 8px !important;
      margin-top: 5px !important;
      border-radius: 8px !important;
      background: rgba(255, 255, 255, .16) !important;
    }
    html .replay-controls-view .timebar .bar {
      border-radius: 8px !important;
      background: linear-gradient(90deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}) !important;
    }

    /* Fila 2: botones, en este orden. */
    html .replay-controls-view > .tvm-restart { order: 4; }
    html .replay-controls-view > .tvm-play {
      order: 5;
      min-width: 44px;
      height: 38px;
      border-radius: 50% !important;
      background: linear-gradient(135deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}) !important;
    }
    html .replay-controls-view > .tvm-speeds { order: 6; }
    html .replay-controls-view > .tvm-skipnav { order: 7; }
    html .replay-controls-view > .tvm-goalnav { order: 8; }
    html .replay-controls-view > .tvm-stats-btn { order: 9; }
    html .replay-controls-view > .tvm-board-btn { order: 10; }
    /* En pantallas anchas todo entra en UNA fila (botones y después la línea de
       tiempo): la franja queda baja y la cancha tiene más alto. */
    @media (min-width: 1760px) {
      html { --tvm-card: min(1640px, calc(100vw - 32px)); }
      html .replay-controls-view::after { display: none; }
      html .replay-controls-view > [data-hook="time"] { order: 12; margin-left: 10px; }
      html .replay-controls-view > .timebar { order: 13; flex: 1 1 300px !important; min-width: 240px !important; }
    }

    /* Cada grupo es un control segmentado con su propio fondo. */
    .replay-controls-view .tvm-speeds {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 14px;
      background: rgba(0, 0, 0, .32);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .06);
    }
    html .replay-controls-view .tvm-speeds button {
      min-width: 38px;
      height: 30px;
      padding: 0 9px !important;
      border-radius: 11px !important;
      background: transparent !important;
    }
    html .replay-controls-view .tvm-speeds button:hover:not(.is-on) { background: rgba(255, 255, 255, .1) !important; }
    html .replay-controls-view .tvm-speeds button.is-on {
      background: linear-gradient(135deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}) !important;
      color: #fff !important;
      box-shadow: 0 6px 16px -6px ${p.accent || p.blue} !important;
    }
    html .replay-controls-view .tvm-stats-btn,
    html .replay-controls-view .tvm-board-btn { padding: 0 14px !important; }
    html .replay-controls-view .tvm-board-btn.is-on {
      background: ${p.accent || p.blue} !important;
      color: #fff !important;
    }

    /* ── Barra del replay «16B»: UNA fila de lado a lado ─────────────────
       reiniciar · play · [◀ Gol | −5 s | +5 s | Gol ▶] · tiempo · línea ·
       perilla de velocidad · [Resumen | Pizarra] · salir. */
    html body .replay-controls-view { flex-wrap: nowrap !important; gap: 8px !important; padding: 10px calc(var(--tvm-side) + 14px) !important; }
    html body .replay-controls-view::after { display: none !important; }
    html body .replay-controls-view > .tvm-restart { order: 1; }
    html body .replay-controls-view > .tvm-play { order: 2; }
    html body .replay-controls-view > .tvm-jump { order: 3; }
    html body .replay-controls-view > [data-hook="time"] { order: 4; margin-left: 6px; font-size: 14px; min-width: 44px; }
    html body .replay-controls-view > .timebar { order: 5; flex: 1 1 auto !important; min-width: 120px !important; }
    html body .replay-controls-view > .tvm-spd { order: 6; }
    html body .replay-controls-view > .tvm-tools { order: 7; }
    html body .replay-controls-view > .tvm-leave { order: 8; }
    html body .replay-controls-view button {
      height: 34px; border-radius: 10px !important;
      background: rgba(255, 255, 255, .07) !important;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .1) !important;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      font-weight: 700; font-size: 13px;
    }
    html body .replay-controls-view button:hover:not(:disabled) { background: rgba(255, 255, 255, .14) !important; transform: none; }
    html body .replay-controls-view button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
    html body .replay-controls-view > .tvm-play { width: 40px; min-width: 40px; height: 40px; border-radius: 50% !important; box-shadow: 0 6px 16px -8px ${p.accent || p.blue} !important; }
    html body .replay-controls-view .tvm-seg {
      flex: 0 0 auto; display: inline-flex; border-radius: 11px; overflow: hidden;
      background: rgba(255, 255, 255, .07); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .1);
    }
    html body .replay-controls-view .tvm-seg button {
      background: transparent !important; box-shadow: none !important; border-radius: 0 !important;
      padding: 0 10px !important; min-width: 36px; border-right: 1px solid rgba(255, 255, 255, .1) !important;
    }
    html body .replay-controls-view .tvm-seg button:last-child { border-right: 0 !important; }
    html body .replay-controls-view .tvm-seg button:hover:not(:disabled) { background: rgba(255, 255, 255, .1) !important; }
    html body .replay-controls-view .tvm-tools .tvm-board-btn.is-on { background: ${p.accent || p.blue} !important; }
    html body .replay-controls-view .tvm-spd { position: relative; flex: 0 0 auto; }
    html body .replay-controls-view .tvm-spdbtn {
      padding: 0 10px 0 12px !important; min-width: 62px;
      color: ${p.accent2 || p.accent || '#fff'} !important;
      background: ${p.accent || p.blue}22 !important;
      box-shadow: inset 0 0 0 1px ${p.accent || p.blue}aa !important;
    }
    html body .replay-controls-view .tvm-spdbtn svg { width: 13px; height: 13px; transition: transform .15s ease; }
    html body .replay-controls-view .tvm-spd.is-open .tvm-spdbtn svg { transform: rotate(180deg); }
    html body .replay-controls-view .tvm-spdmenu {
      display: none; position: absolute; bottom: calc(100% + 10px); left: 50%; transform: translateX(-50%);
      flex-direction: column-reverse; gap: 2px; padding: 4px; border-radius: 12px;
      background: ${p.panel || '#141a2c'}; box-shadow: 0 10px 28px rgba(0, 0, 0, .6), inset 0 0 0 1px rgba(255, 255, 255, .1);
    }
    html body .replay-controls-view .tvm-spd.is-open .tvm-spdmenu { display: flex; }
    html body .replay-controls-view .tvm-spdmenu button { min-width: 62px; height: 28px; box-shadow: none !important; background: transparent !important; }
    html body .replay-controls-view .tvm-spdmenu button.is-on { background: linear-gradient(135deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}) !important; }
    html body .replay-controls-view > .tvm-leave { color: #ff9a9a !important; background: rgba(255, 90, 90, .1) !important; box-shadow: inset 0 0 0 1px rgba(255, 90, 90, .3) !important; padding: 0 11px !important; }

    /* ── Barra del replay, versión mínima ────────────────────────────────
       Una píldora flotante angosta: ya no hay franja de lado a lado ni se le
       quita alto a la cancha. Si no movés el mouse 2,5 s mientras se reproduce,
       se esconde (sólo opacidad); al mover el mouse vuelve. */
    html body { --tvm-card: min(1100px, calc(100vw - 24px)); --tvm-side: calc((100vw - var(--tvm-card)) / 2); }
    html body .game-view.replayer { padding-bottom: 0 !important; }
    html body .replay-controls-view { gap: 6px !important; padding: 6px calc(var(--tvm-side) + 8px) !important; transition: opacity .25s ease; }
    html body .replay-controls-view.tvm-idle { opacity: 0; }
    html.tvm-noanim body .replay-controls-view { transition: none; }
    html body .replay-controls-view::before {
      left: var(--tvm-side); right: var(--tvm-side); top: 0; bottom: 0; height: auto;
      border: 1px solid rgba(255, 255, 255, .14); border-radius: 16px;
      /* «Vidrio» sin desenfoque (el desenfoque encima de la cancha costaría FPS):
         translúcido, con un brillo arriba y el borde claro. */
      background: linear-gradient(180deg, rgba(255, 255, 255, .10), rgba(255, 255, 255, .03) 55%), rgba(12, 18, 34, .42);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 8px 22px -12px rgba(0, 0, 0, .7);
    }
    /* Los grupos siempre en fila (HaxBall apilaba los div en columna y la barra crecía). */
    html body .replay-controls-view .tvm-seg { display: inline-flex !important; flex-direction: row !important; align-items: center; flex-wrap: nowrap; height: 28px; }
    html body .replay-controls-view .tvm-seg button,
    html body .replay-controls-view button { background-color: rgba(255, 255, 255, .06) !important; }
    html body .replay-controls-view .tvm-seg button { background: transparent !important; }
    html body .replay-controls-view .tvm-seg { background: rgba(255, 255, 255, .06); }
    html body .replay-controls-view > .tvm-play { background: linear-gradient(135deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}) !important; }
    html body .replay-controls-view .tvm-spdbtn { background: ${p.accent || p.blue}22 !important; }
    html body .replay-controls-view > .tvm-leave { background: rgba(255, 90, 90, .1) !important; }
    html body .replay-controls-view button { height: 28px; min-width: 30px; font-size: 12px; border-radius: 9px !important; }
    html body .replay-controls-view button svg { width: 14px; height: 14px; }
    html body .replay-controls-view > .tvm-play { width: 32px; min-width: 32px; height: 32px; }
    html body .replay-controls-view .tvm-seg { border-radius: 10px; }
    html body .replay-controls-view .tvm-seg button { padding: 0 8px !important; min-width: 30px; }
    html body .replay-controls-view > [data-hook="time"] { font-size: 12.5px; min-width: 38px; margin-left: 2px; }
    html body .replay-controls-view .timebar .barbg { height: 5px !important; margin-top: 6px !important; }
    html body .replay-controls-view .tvm-spdbtn { min-width: 52px; padding: 0 8px 0 10px !important; }
    html body .replay-controls-view > .tvm-leave { padding: 0 9px !important; }
    /* El cartelito del tiempo de la línea no agarra el mouse: seguía debajo del
       cursor al pasar a la velocidad y la línea creía que seguías encima. Los
       botones de al lado van por encima de la línea, por las dudas. */
    html body .replay-controls-view .timebar .timetooltip { pointer-events: none !important; }
    html body .replay-controls-view > .timebar { z-index: 1; margin-right: 6px !important; }
    html body .replay-controls-view > .tvm-spd,
    html body .replay-controls-view > .tvm-tools,
    html body .replay-controls-view > .tvm-leave { position: relative; z-index: 3; }

    /* ── Pizarra táctica ─────────────────────────────────────────────────
       La cancha congelada con tus dibujos encima. Los controles van arriba. */
    .tvm-board { position: fixed; inset: 0; z-index: 2147480500; touch-action: none; cursor: crosshair; background: #000; }
    .tvm-boardbar {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147481200;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 8px 12px;
      border-radius: 18px;
      border: 1px solid ${p.accent || p.blue}66;
      background: linear-gradient(180deg, ${p.panel || '#141a2c'}f5, ${p.bg || '#0a0e1a'}f8);
      box-shadow: 0 18px 44px -14px rgba(0, 0, 0, .85);
      color: #fff;
      font: 600 12.5px/1 system-ui, sans-serif;
      user-select: none;
    }
    .tvm-boardbar .grp { display: flex; align-items: center; gap: 4px; padding: 3px; border-radius: 13px; background: rgba(0, 0, 0, .32); }
    .tvm-boardbar button {
      all: unset;
      box-sizing: border-box;
      cursor: pointer;
      height: 32px;
      min-width: 32px;
      padding: 0 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      border-radius: 10px;
      color: #fff;
      opacity: .8;
      transition: background .15s, opacity .15s;
    }
    .tvm-boardbar button:hover { opacity: 1; background: rgba(255, 255, 255, .12); }
    .tvm-boardbar button.is-on { opacity: 1; background: linear-gradient(135deg, ${p.accent || p.blue}, ${p.accent2 || p.accent || p.blue}); }
    .tvm-boardbar button.sw { width: 26px; min-width: 26px; height: 26px; padding: 0; border-radius: 50%; margin: 0 2px; border: 2px solid transparent; opacity: 1; }
    .tvm-boardbar button.sw.is-on { border-color: #fff; background: none; }
    .tvm-boardbar button.sw i { width: 16px; height: 16px; border-radius: 50%; display: block; }
    .tvm-boardbar button.cta { background: ${p.accent || p.blue}; opacity: 1; }
    .tvm-boardbar button svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
    /* Herramientas: columna a la izquierda, centrada en el alto. */
    .tvm-boardbar.tvm-bb-tools { left: 14px; top: 50%; transform: translateY(-50%); flex-direction: column; padding: 6px; }
    .tvm-boardbar.tvm-bb-tools .grp { flex-direction: column; }
    .tvm-boardbar.tvm-bb-tools button { width: 40px; height: 40px; padding: 0; border-radius: 12px; }
    /* Acciones: arriba a la derecha. */
    .tvm-boardbar.tvm-bb-acts { left: auto; right: 14px; transform: none; gap: 8px; padding: 6px; }
    .tvm-boardbar.tvm-bb-acts button { padding: 0 9px; }
    .tvm-boardbar.tvm-bb-style { padding: 6px 10px; gap: 10px; }
    .tvm-boardtext {
      position: fixed; z-index: 2147481300; transform: translateY(-50%); min-width: 160px;
      background: rgba(0, 0, 0, .55); border: 1px dashed rgba(255, 255, 255, .6); border-radius: 6px;
      padding: 2px 6px; font-family: system-ui, sans-serif; font-weight: 800; outline: none;
    }

    /* El cartelito del carrete de goles. Arriba y al medio, que es donde no
       tapa ni el marcador ni el chat, y por encima de todo lo del juego. */
    .tvm-reel {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147481400;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 10px 7px 14px;
      border-radius: 999px;
      border: 1px solid ${p.accent || p.blue};
      background: rgba(0, 0, 0, 0.72);
      color: #fff;
      font: 600 13px/1 system-ui, sans-serif;
      letter-spacing: .02em;
      white-space: nowrap;
      pointer-events: auto;
    }
    .tvm-reel button {
      all: unset;
      cursor: pointer;
      padding: 2px 6px;
      border-radius: 999px;
      opacity: .65;
      font-size: 12px;
    }
    .tvm-reel button:hover { opacity: 1; background: rgba(255, 255, 255, 0.14); }

    /* ── Mapas guardados ─────────────────────────────────────────────────
       El diálogo de HaxBall es .dialog.pick-stadium-view y adentro reparte
       .splitter en .list + .buttons. La barra va ARRIBA del splitter: meterla
       adentro le rompería ese reparto horizontal.
       (Sin comillas invertidas acá: esto vive dentro de un template literal.) */
    .pick-stadium-view .tvm-maps {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0 0 8px;
    }
    .pick-stadium-view .tvm-maps__search { flex: 1 1 150px; min-width: 0; }

    /* Las migas: dónde estás parado, y cada tramo salta a ese nivel.
       En la raíz no se dibuja ninguna, y ahí la regla de vacío se lleva también
       el renglón — si no, queda un hueco de 8 px arriba del buscador. */
    .pick-stadium-view .tvm-maps__crumbs {
      flex: 1 0 100%;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 2px;
    }
    .pick-stadium-view .tvm-maps__crumbs:empty { display: none; }
    .pick-stadium-view .tvm-maps__crumb {
      background: none;
      border: 0;
      padding: 2px 4px;
      color: ${p.blue};
      cursor: pointer;
    }
    /* El último tramo es dónde estás: no es un link a ningún lado. */
    .pick-stadium-view .tvm-maps__crumb[disabled] { color: ${p.text}; cursor: default; }
    .pick-stadium-view .tvm-maps__sep { color: ${p.faint}; }

    /* El editor de nombre y carpeta ocupa su propio renglón: al lado del
       buscador, en un diálogo angosto, no entra nada. */
    .pick-stadium-view .tvm-maps__edit { flex: 1 0 100%; display: flex; gap: 6px; }
    .pick-stadium-view .tvm-maps__edit[hidden] { display: none; }
    .pick-stadium-view .tvm-maps__field { flex: 1 1 auto; min-width: 0; }

    .pick-stadium-view .tvm-maps input {
      background: ${p.field};
      color: ${p.text};
      border: 1px solid ${p.line};
      border-radius: 4px;
      padding: 4px 6px;
    }
    .pick-stadium-view .tvm-maps input:focus { border-color: ${p.accent}; }

    /* ── Filas de carpeta ────────────────────────────────────────────────
       Llevan la clase .elem de HaxBall a propósito: así heredan el alto, el
       hover y el resaltado de la lista, y no hay que copiar nada de su CSS. */
    .pick-stadium-view .tvm-row {
      display: flex;
      align-items: center;
      gap: 7px;
      font-weight: 500;
    }
    .pick-stadium-view .tvm-row svg {
      flex: none;
      width: 15px;
      height: 15px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
      opacity: 0.8;
    }
    /* Mientras arrastrás: el mapa se atenúa y la carpeta de destino se enciende. */
    .pick-stadium-view .tvm-maps--dragging { opacity: 0.45; }
    .pick-stadium-view .tvm-maps--drop {
      outline: 1px dashed ${p.accent};
      outline-offset: -2px;
      background: ${p.surfaceHi};
    }

    /* Se esconde con clase y no con el atributo hidden: HaxBall le pone
       display a .elem y el atributo perdería. */
    .pick-stadium-view .tvm-maps--off { display: none !important; }

    /* El marcador de arriba en su propia capa: el reloj cambia cada segundo y
       así se repinta sólo esa barrita, no lo que tiene alrededor. */
    .game-state-view .bar { will-change: transform; }

    /* La carpeta va contra el borde derecho de la fila. Flota en vez de ser un
       hijo más porque .elem no es flex y no hay que convertirlo en uno. */
    .pick-stadium-view .tvm-maps__tag {
      float: right;
      margin-left: 8px;
      color: ${p.faint};
      font-size: 0.85em;
    }
    .pick-stadium-view .tvm-maps__btn[disabled] { opacity: 0.45; cursor: default; }

    /* Todo lo que el cliente agrega a la sala —moderación, kick/ban por
       jugador, insignias y la fila de un VIP— sale de room-ui.js, que se
       aplica también con el tema Clásico. Ver el encabezado de ese archivo. */
    ${roomUi.css(p, { animations: state.config.appearance.animations !== false })}

    ${hideChat ? '.game-view .chatbox-view, .room-view .chatbox-view { display: none !important; }' : ''}
    ${chatCss}
  `;
}

/* ------------------------------------------------------------------ *
 * 3 · Puente al documento del juego
 * ------------------------------------------------------------------ *
 * HaxBall vive en <iframe class="gameframe">, mismo origen. El chat, la lista
 * de jugadores y la cancha están ahí adentro, no en el documento de arriba.
 */
function gameDocument() {
  try {
    const frame = document.querySelector('iframe.gameframe') || document.querySelector('iframe[src*="game"]');
    return frame && frame.contentDocument && frame.contentDocument.body ? frame.contentDocument : null;
  } catch {
    return null; // otro origen
  }
}

let lastDocument = null;
let viewObserver = null;
/**
 * La comprobación de vista del documento actual, para poder repetirla desde
 * afuera del MutationObserver. Ver el porqué en `watchGame`.
 */
let recheckView = null;

/** Corre cada vez que aparece un documento de juego nuevo (incluye recargas). */
function onNewGameDocument(doc) {
  applyCameraZoom(doc);
  // Los canvas del documento viejo ya no existen: la marca de "este disco es el
  // mío" no puede sobrevivir a una recarga, ni las texturas del avatar animado,
  // ni la tira de cuadros de la pelota.
  forgetMyTexture();
  forgetGifTextures();
  forgetBallFrames();
  /*
   * El parche del bundle llama acá cuando HaxBall rearma la textura de un
   * disco. Se cuelga de la ventana del JUEGO, que es donde corre el bundle.
   */
  if (doc.defaultView) {
    doc.defaultView.__tvmAvatar = (obj, texto, prop) => {
      if (obj && obj.__tvmP && avatarFields.length < 2) safe(learnAvatarField, obj.__tvmP, texto, true);
      safe(onAvatarTexture, obj, texto, prop);
      safe(notePeerPattern, obj, prop);
    };
    /*
     * Llega un instante antes que el anterior, con la textura todavía en
     * blanco, y es el único momento en que se sabe de quién es antes de que el
     * gancho del `fillText` tenga que decidir si le mete la imagen encima.
     */
    doc.defaultView.__tvmAvatarPre = (obj) => {
      textureOwner = obj && typeof obj.__tvmMine === 'boolean' ? obj.__tvmMine : null;
      textureMineHint = textureOwner;
      if (textureOwner !== null) ownerVerdictSeen = true;
      safe(noteDiscObj, obj);
    };
    doc.defaultView.__tvmTeamKit = teamKit;
  }
  if (gifBytes) safe(buildGifFrames);
  /*
   * Y la pelota igual que el avatar. Esta línea faltaba, y era la mitad de por
   * qué el GIF de la pelota se animaba al elegirlo y quedaba quieto al volver a
   * abrir el cliente.
   *
   * Los cuadros viven en un canvas del documento del JUEGO, así que se los lleva
   * cualquier recarga —y el arranque tiene dos documentos, el `about:blank` del
   * iframe y el de verdad—. Los bytes, en cambio, están acá arriba y sobreviven.
   * Sin este rearmado quedaba `ballSheet` apuntando a un canvas muerto, y por
   * `wantBallGif` no se volvía a pedir nada: el archivo ya figuraba preguntado.
   */
  if (ballGifBytes) safe(buildBallFrames);
  applyGameViewport();
  ensureFontFace(doc);
  applyGameTheme(doc);
  applyClientStyles(doc);
  watchChatLog(doc);
  attachHotkeys(doc);
  attachFreeCam(doc);
  attachHudActions(doc);
  watchViews(doc);
  watchScore(doc);
  // Hook de desynchronized: false en la ventana del iframe del juego.
  // Cada iframe tiene su propio HTMLCanvasElement.prototype.
  if (doc.defaultView) hookDesynchronized(doc.defaultView);
  // El techo de cuadros va sobre la ventana del juego, que es la que dibuja.
  installFrameLimiter(doc.defaultView);
  // El motor de estadísticas se cuelga del estado que publica el parche.
  installTracking(doc.defaultView);
  // Vistas de la cancha (3D y vertical): según el ajuste, y en vivo de acá en adelante.
  safe(applyViews, doc.defaultView);
  /*
   * Los ganchos del canvas, antes de que se dibuje el primer cuadro.
   *
   * Va acá y NO adentro de `loadAvatarImage`, que es de donde se llamaba: esa
   * función corta antes si no hay una imagen de avatar VIP, así que los ganchos
   * se instalaban únicamente para un VIP con avatar propio. Ahí adentro vive
   * también «Gráficos planos», o sea que para todos los demás el interruptor no
   * hacía absolutamente nada — y para quien lo tenía, dependía de un ajuste que
   * no tiene nada que ver.
   */
  installCanvasHooks(doc);
  loadAvatarImage(doc.defaultView);
  // Va acá y no más arriba: el hook se publica en el `window` del juego, que en
  // cada navegación es uno nuevo.
  loadBallImage(doc.defaultView);
  reportFlags(doc);
  // Si el parche de ajustes no entró (HaxBall actualizado, cache vieja), la
  // interfaz tiene que saberlo para volver a ofrecer la recarga.
  ipcRenderer.send('game:live-settings', { available: liveSettings(doc) !== null });

  // ¿HaxBall se quedó con la identidad elegida? Se avisa a la interfaz (sin
  // carteles del navegador, que frenan el juego hasta que alguien los cierra).
  setTimeout(() => {
    try {
      const expected = activeAuthKey();
      if (!expected) return;
      const actual = readStorage(haxball.AUTH_KEY);
      ipcRenderer.send('game:auth-check', { ok: !actual || actual === expected });
      reportAuth();
    } catch { /* sin storage */ }
  }, 2000);
}

/* ------------------------------------------------------------------ *
 * Sonido de gol propio (VIP)
 * ------------------------------------------------------------------ *
 * HaxBall no avisa los goles por ninguna API, pero el marcador del HUD sí los
 * canta: `[data-hook="red-score"]` y `blue-score` cambian de texto en el
 * momento exacto. Se vigilan esos dos nodos —nada más— y cuando alguno sube, se
 * dispara el sonido.
 *
 * Se observa `characterData` además de `childList` porque HaxBall reescribe el
 * nodo de texto, no el elemento.
 */
let scoreObserver = null;

/* ── El gol de verdad ──────────────────────────────────────────────────── *
 *
 * El marcador del HUD no alcanza para decir que hubo gol. Sube y baja solo: la
 * extrapolación adelanta la simulación local, y cuando el estado del host la
 * corrige el número vuelve para atrás. Ese es el cartel que aparecía sin que
 * nadie hubiera hecho un gol. Los 400 ms de confirmación tapaban el caso corto
 * y nada más — con ping alto la corrección llega mucho después, y de paso el
 * mismo agujero se abría al ENTRAR a una sala con el partido empezado, cuando
 * el marcador sincroniza de 0-0 al resultado real y eso se lee como dos goles.
 *
 * El motor, en cambio, sí sabe: hay un punto —el que hace sonar el gol— que
 * corre una vez por gol y nunca por una predicción fallada. Ya estamos ahí
 * parados por el sonido propio (`__tvmGoal`), así que ahora el cartel pide las
 * dos cosas: que el marcador haya subido Y que el motor lo haya cantado.
 *
 * Con una salvaguarda: si el parche de sonidos no entró —HaxBall actualizado,
 * cache vieja—, `__tvmGoal` no existe y pedirlo dejaría al cliente sin carteles
 * para siempre. Por eso se mira si el motor habló ALGUNA vez en este documento,
 * cosa que la patada contesta a los pocos segundos de cualquier partido; si
 * nunca habló, se vuelve solo al criterio de antes.                          */

/**
 * El último marcador que se vio, para poder decir cómo terminó el partido.
 *
 * Contar los goles que pasaron por el cliente NO sirve: si entraste con el
 * partido 3-0 empezado, esos tres no los viste, y un partido perdido quedaría
 * anotado como empate en el historial de todos los que estaban en la cancha.
 * Esto, en cambio, es lo que dice el marcador, y el marcador lo sincroniza la
 * sala apenas entrás.
 */
const lastScore = { red: 0, blue: 0 };

/** ¿El parche de sonidos está puesto acá? Lo contestan la patada y el gol. */
let soundHookSeen = false;
/** Cuándo cantó el gol el motor. */
let engineGoalAt = 0;

/**
 * @param {number} desde  momento en que el marcador subió
 * @returns {boolean} si se le puede creer al marcador
 */
function engineSaidGoal(desde) {
  if (!soundHookSeen) return true; // sin parche, el marcador es lo único que hay
  return engineGoalAt >= desde - 1500;
}

function stopScoreWatch() {
  if (!scoreObserver) return;
  scoreObserver.disconnect();
  scoreObserver = null;
}

function watchScore(doc) {
  stopScoreWatch();
  if (!doc) return;

  const read = (hook) => {
    const node = doc.querySelector(`.game-state-view [data-hook="${hook}"]`);
    const n = node ? parseInt((node.textContent || '').trim(), 10) : NaN;
    return Number.isFinite(n) ? n : null;
  };

  // El marcador sólo existe durante la partida. Enganchar el observador al
  // `body` entero mientras tanto —con subtree y characterData— era carísimo:
  // la lista de salas se actualiza sola todo el tiempo y disparaba el callback
  // sin parar. Medido, ese observador solo tenía al proceso del juego en más de
  // un núcleo completo estando quieto en la lista.
  const bar = doc.querySelector('.game-state-view .bar');
  if (!bar) return; // ya se volverá a llamar cuando arranque el partido

  const watchTime = Date.now();
  let red = read('red-score');
  let blue = read('blue-score');
  lastScore.red = red || 0;
  lastScore.blue = blue || 0;

  const check = () => {
    const nextRed = read('red-score');
    const nextBlue = read('blue-score');
    if (nextRed === null || nextBlue === null) return;
    lastScore.red = nextRed;
    lastScore.blue = nextBlue;

    // Sólo cuando SUBE: al empezar un partido el marcador vuelve a 0 y eso no
    // es un gol. Además, se ignora el primer segundo y medio para evitar
    // que el sonido salte al sincronizar el estado inicial al entrar a la sala.
    const scoredRed = nextRed > (red ?? 0);
    const scoredBlue = nextBlue > (blue ?? 0);
    const scored = (scoredRed || scoredBlue) && (Date.now() - watchTime > 1500);

    red = nextRed;
    blue = nextBlue;

    /*
     * Con la sala real enganchada, el gol lo anota el motor en el cuadro exacto
     * (ver `realGoal`), y con los toques confirmados. Este camino queda para
     * cuando el bundle no la publicó: si mandara igual, cada gol llegaría dos
     * veces a la interfaz.
     */
    if (scored && realActive()) return;

    if (scored) {
      /*
       * El autor se resuelve ACÁ y no después de confirmar: los 400 ms de
       * confirmación son 3 segundos de partido a 8x, y para entonces el saque
       * del medio ya ensució la lista de toques. Se guarda la foto ahora y se
       * manda —o se descarta— cuando el marcador se confirma.
       */
      const goal = describeGoal(scoredRed ? 'Red' : 'Blue', doc, {
        red: nextRed,
        blue: nextBlue
      });
      /* Sin confirmar y a propósito: el destello lo dispara el juego (ver
         `__tvmGoal`) y lo único que busca acá es de qué color pintarse. Si esto
         resultara ser una ilusión de la extrapolación, el destello no salió —
         porque el juego tampoco sonó— y este dato se vence solo a los 600 ms. */
      noteGoalTeam(scoredRed ? 'Red' : 'Blue');
      const subioAt = Date.now();
      setTimeout(() => {
        const confirmRed = read('red-score');
        const confirmBlue = read('blue-score');
        // El motor tiene la última palabra: sin su aviso, esto fue el marcador
        // moviéndose solo. Ver `engineSaidGoal`.
        if (!engineSaidGoal(subioAt)) {
          log('info', 'marcador arriba sin gol del motor: no se muestra el cartel', 'juego');
          return;
        }
        // Si el marcador bajó, fue una ilusión por la extrapolación.
        if (confirmRed !== null && confirmBlue !== null) {
          if ((scoredRed && confirmRed >= nextRed) || (scoredBlue && confirmBlue >= nextBlue)) {
            // El sonido NO se dispara acá: lo llama el propio juego, en el
            // instante en que haría sonar el suyo (ver `patchSounds`). Esto es
            // sólo el aviso a la interfaz, que sí necesita la confirmación
            // porque un marcador que sube y baja es una ilusión de la
            // extrapolación.
            noteGoalNames(goal);
            safe(summaryGoal, goal);
            ipcRenderer.send('game:goal', goal);
          }
        }
      }, 400);
    }
  };

  scoreObserver = new MutationObserver(check);
  scoreObserver.observe(bar, { childList: true, subtree: true, characterData: true });
}

/* ── El interruptor de sonido del juego ─────────────────────────────────── *
 *
 * Los sonidos propios (la patada y el gol) son elementos `<audio>` nuestros, no
 * pasan por el mezclador de HaxBall. O sea que el botón del altavoz de la
 * botonera —el que todo el mundo usa para callar el juego— no los apagaba: se
 * bajaba el suyo y los nuestros seguían sonando a todo volumen.
 *
 * Del propio bundle, ese botón y su barrita no hacen otra cosa que escribir dos
 * ajustes de siempre y recalcular la ganancia del nodo maestro:
 *
 *   b.get("sound-btn").onclick = function(){ m.j.ye.ia(!m.j.ye.v()); c.A() };
 *   …  Fi(){ let a = m.j.Xi.v(); m.j.ye.v() || (a = 0); this.qg.gain.value = a }
 *
 * donde `ye` es `sound_main` y `Xi` es `sound_volume`. Así que preguntar por
 * esas dos claves es preguntar exactamente lo mismo que se pregunta el juego
 * antes de sonar, sin depender de ningún nombre minificado: los ajustes vivos
 * ya están indexados por su clave de storage (ver `applyGameSettingsLive`).
 *
 * Devuelve 0..1: el mismo número que HaxBall le pone a su ganancia maestra. Sin
 * introspección disponible devuelve 1, que es como sonaba antes de esto.
 */
function gameSoundLevel() {
  const index = liveSettings(gameDocument());
  if (!index) return 1;
  try {
    const main = index.get('sound_main');
    // Sólo un `false` explícito calla: si la opción no está, no se inventa un
    // mudo que el jugador no pidió.
    if (main && main.get() === false) return 0;
    const volume = index.get('sound_volume');
    if (!volume) return 1;
    const n = Number(volume.get());
    if (!Number.isFinite(n)) return 1;
    return Math.min(1, Math.max(0, n));
  } catch {
    return 1;
  }
}

let goalAudio = null;

/**
 * Igual que el de la patada: `true` si sonó el propio y el del juego se saltea.
 * Lo llama el bundle en el punto exacto donde iba a sonar el suyo, así que no
 * hace falta ni adivinar el momento ni callar nada por otro lado.
 */
function playGoalSound() {
  const file = state.config.vip && state.config.vip.goalSound;
  if (!file) {
    // Sonido incluido en la app (sintetizado), si el jugador eligió uno.
    const ap = state.config.appearance || {};
    if (goalSfx && ap.goalSfx && ap.goalSfx !== 'default' && goalSfx.has(ap.goalSfx)) {
      const lv = gameSoundLevel();
      if (lv <= 0) return true;
      const vol = Math.min(1, Math.max(0, Number(ap.goalSfxVolume)));
      return goalSfx.play(ap.goalSfx, (Number.isFinite(vol) ? vol : 0.7) * lv);
    }
    return false;
  }

  /*
   * Con el juego callado no suena tampoco el propio. Se contesta `true` —«de
   * este gol me ocupo yo»— y no `false`: con `false` el bundle armaría igual su
   * buffer, que en silencio no molesta pero es trabajo al pedo.
   */
  const level = gameSoundLevel();
  if (level <= 0) return true;

  try {
    // Un solo elemento reutilizado: crear uno por gol dejaba nodos colgando.
    if (!goalAudio || goalAudio.dataset.src !== file) {
      goalAudio = new Audio(assetUrl('goal', hashOf(file)));
      goalAudio.dataset.src = file;
    }
    // El volumen del jugador POR el del juego: así la barrita del altavoz sube
    // y baja el sonido propio igual que el de fábrica.
    const wanted = Math.min(1, Math.max(0, Number(state.config.vip.goalVolume) || 0.7));
    goalAudio.volume = wanted * level;
    goalAudio.currentTime = 0;
    goalAudio.play().catch(() => { /* el archivo puede haberse borrado */ });
    return true;
  } catch (err) {
    log('error', `No se pudo reproducir el sonido de gol: ${err.message}`, 'vip');
    return false;
  }
}

/* ── El sonido de la patada ─────────────────────────────────────────────── *
 *
 * Suena cuando CUALQUIERA patea la pelota, no sólo vos. Patear, no tocar:
 * llevarla pegada, un rebote o la que te pega yendo no suenan.
 *
 * Sale de un solo lugar, `installKickHook`, que es el enganche que el motor
 * llama al ejecutar la patada — el mismo con el que HaxBall hace sonar su
 * `kick.wav`. Por eso no lo ensucia la extrapolación: no se está mirando quién
 * está cerca de la pelota, se está escuchando al motor decir "pateó".
 *
 * Antes también sonaba desde el camino de los toques por cercanía, y de ahí
 * salían los dos falsos: sonaba al llevar la pelota sin apretar la patada, y
 * sonaba al falsear, porque con la extrapolación ese camino ve contactos que
 * nunca pasaron.                                                            */

/**
 * UN solo elemento, que se reinicia en cada golpe.
 *
 * Primero eran cuatro turnándose, para que un golpe no cortara al anterior. Es
 * lo contrario de lo que se quiere: el sonido acompaña al golpe, así que si
 * llega otro antes de que el primero termine, el que vale es el nuevo. Con las
 * voces turnándose se superponían y sonaba a eco.
 */
/**
 * La patada incluida en la app (sintetizada, sin archivos). `true` si sonó y el
 * del juego se saltea; `false` si no hay ninguna elegida y suena el de HaxBall.
 */
function playBuiltInKick() {
  const ap = state.config.appearance || {};
  const style = ap.kickSfx;
  if (!goalSfx || !style || style === 'default' || !goalSfx.hasKick(style)) return false;
  const lv = gameSoundLevel();
  if (lv <= 0) return true;
  const now = Date.now();
  if (now - lastHitSoundAt < HIT_SOUND_GAP_MS) return true;
  lastHitSoundAt = now;
  const vol = Number(ap.kickSfxVolume);
  const own = Math.min(1, Math.max(0, Number.isFinite(vol) ? vol : 0.7));
  return goalSfx.playKick(style, own * lv);
}

/** El renderer del último cuadro: de ahí sale quién sos (`__tvmMe`). */
let lastRenderer = null;
let hitAudio = null;
let hitAudioFor = '';
let hitStopTimer = null;

/**
 * Dos patadas más juntas que esto son el mismo ruido.
 *
 * Ahora que sólo suena la patada alcanza con que sea corto: el juego ya le pone
 * su propia espera a cada jugador entre patada y patada. Esto es para dos
 * jugadores que patean en el mismo instante —un forcejeo—, que si no sonaría
 * como un eco. Era mucho más largo cuando el sonido salía también del empujón
 * sostenido, que sí se repetía cuadro tras cuadro.
 */
const HIT_SOUND_GAP_MS = 50;
let lastHitSoundAt = 0;

/**
 * Hasta acá se lo deja sonar, por más largo que sea el archivo.
 *
 * Un sonido de golpe es un golpe: si alguien pone una canción de tres minutos,
 * se corta sola. Se hace al reproducir y no al elegir el archivo a propósito —
 * la duración real recién se sabe con el audio ya decodificado, y rechazar el
 * archivo obligaría a esperar esa carga adentro del diálogo.
 */
const HIT_SOUND_MAX_MS = 3000;

/**
 * Devuelve `true` si sonó el propio, y entonces el del juego se saltea.
 *
 * Devolver `false` es decirle al bundle «no tengo nada, sonás vos»: sin sonido
 * propio o sin rol, HaxBall suena como siempre. Ver `patchSounds`.
 */
function playHitSound() {
  // Al saltar en una replay el reproductor simula de golpe todo lo que se saltea,
  // y cada patada de esa simulación sonaría: una ráfaga seguida que asusta. Mientras
  // busca no suena ninguna (ni la de fábrica: `true` es «ya me ocupé»).
  if (replaySeeking()) return true;
  const cfg = state.config.vip;
  const file = cfg && cfg.hitSound;
  // Sin archivo propio: el sonido incluido que haya elegido (si eligió alguno).
  if (!file) return playBuiltInKick();

  // Callado el juego, callado esto. Va ANTES de la espera entre patadas: si no,
  // la patada muda dejaría marcada la hora y la primera de después de sacar el
  // mudo se comería a sí misma. Ver `gameSoundLevel`.
  const level = gameSoundLevel();
  if (level <= 0) return true;

  // El corte va por reloj de pared y no por el de la partida: es sobre lo que
  // el oído aguanta, no sobre lo que pasa en la cancha. Se contesta `true`
  // igual: si dijéramos `false`, el aviso de fábrica llenaría el hueco y el
  // corte no serviría de nada.
  const now = Date.now();
  if (now - lastHitSoundAt < HIT_SOUND_GAP_MS) return true;
  lastHitSoundAt = now;

  try {
    if (hitAudioFor !== file) {
      hitAudioFor = file;
      hitAudio = new Audio(assetUrl('hit', hashOf(file)));
    }

    // `|| 0.7` no sirve acá: dejar el volumen en cero es una opción válida y
    // con `||` se convertiría en 70%.
    const wanted = Number(cfg.hitVolume);
    const own = Math.min(1, Math.max(0, Number.isFinite(wanted) ? wanted : 0.7));
    hitAudio.volume = own * level;

    // Reiniciar es todo: si el anterior seguía sonando, este golpe lo pisa.
    hitAudio.currentTime = 0;
    hitAudio.play().catch(() => { /* el archivo puede haberse borrado */ });

    clearTimeout(hitStopTimer);
    hitStopTimer = setTimeout(() => {
      try {
        hitAudio.pause();
        hitAudio.currentTime = 0;
      } catch { /* se cambió el archivo en el medio */ }
    }, HIT_SOUND_MAX_MS);
    return true;
  } catch (err) {
    log('error', `No se pudo reproducir el sonido de la patada: ${err.message}`, 'vip');
    return false;
  }
}

/** Los beneficios VIP locales están habilitados para esta instalación del club. */
function isVipNow() {
  return true;
}

/**
 * Los recursos del jugador NO se pueden cargar por `file://`: esta página es
 * https y Chromium bloquea la mezcla, en silencio. Van por el esquema propio
 * que sirve el proceso principal (ver registerAssetProtocol en main.js).
 *
 * La marca de tiempo fuerza a saltear la caché cuando el jugador cambia el
 * archivo pero la URL sigue siendo la misma.
 */
function assetUrl(kind, version) {
  return `tvm-asset://${kind}/?v=${version || 0}`;
}

/** Qué pantalla de HaxBall está montada, para que la interfaz sepa qué mostrar. */
const VIEW_KINDS = [
  /*
   * El replay NO tiene vista propia: HaxBall monta la MISMA `.game-view` y le
   * agrega la clase `replayer` (`this.l.f.classList.add("replayer")` en el
   * bundle). Por eso hay que mirarlo antes que `.game-view`, y por eso el
   * `.replay-view` que se buscaba acá antes no existía en ninguna versión: la
   * vista nunca daba 'replay', así que los controles del cliente —los botones de
   * velocidad, el resumen— no se enganchaban nunca.
   */
  ['.game-view.replayer', 'replay'],
  /*
   * `.game-view` está montada desde que entrás a la sala, con partido o sin él:
   * la vista de sala no es su hermana, es su HIJA (ver `xe()` en el bundle y el
   * comentario de `watchRoomPanel`). Así que esto no significa "está jugando"
   * sino "está adentro de una sala", y `.room-view` de abajo nunca gana.
   */
  ['.game-view', 'game'],
  ['.room-view', 'room'],
  ['.roomlist-view', 'roomlist'],
  // La sala pide contraseña. Es una vista propia y hay que mostrarla: mientras
  // no estaba en esta lista, el cliente la tomaba por "todavía cargando",
  // dejaba el juego escondido y no había dónde escribir nada.
  ['.room-password-view', 'password'],
  ['.choose-nickname-view', 'nickname'],
  ['.connecting-view', 'connecting'],
  ['.disconnected-view', 'disconnected'],
  // Verificación anti-bot y errores: hay que mostrárselo al usuario sí o sí.
  ['.simple-dialog-view', 'dialog']
];

/** Cualquier pantalla de HaxBall se llama `algo-view` y cuelga del envoltorio. */
const VIEW_CLASS = /(?:^|\s)[a-z0-9-]+-view(?:\s|$)/i;

function isViewVisible(doc, selector) {
  const view = doc.querySelector(selector);
  if (!view) return false;

  for (let node = view; node && node !== doc; node = node.parentElement) {
    if (node.hidden) return false;
    const style = doc.defaultView.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
      return false;
    }
  }
  return true;
}

function viewAtCenter(doc) {
  if (!doc.elementFromPoint) return null;
  const win = doc.defaultView;
  const target = doc.elementFromPoint(
    Math.floor((win.innerWidth || doc.documentElement.clientWidth) / 2),
    Math.floor((win.innerHeight || doc.documentElement.clientHeight) / 2)
  );

  for (let node = target; node && node !== doc; node = node.parentElement) {
    for (const [selector, kind] of VIEW_KINDS) {
      if (!node.matches || !node.matches(selector)) continue;
      // The room panel is nested in the game view; it does not mean we left the room.
      return kind === 'room' ? 'game' : kind;
    }
  }
  return null;
}

function currentView(doc) {
  const hitTestKind = viewAtCenter(doc);
  if (hitTestKind) return hitTestKind;

  for (const [selector, kind] of VIEW_KINDS) {
    if (isViewVisible(doc, selector)) return kind;
  }

  for (const [selector, kind] of VIEW_KINDS) {
    if (doc.querySelector(selector)) return kind;
  }

  /*
   * Pantalla que no conocemos.
   *
   * Devolver "loading" acá era una trampa: la interfaz esconde el juego
   * mientras carga, así que cualquier pantalla nueva de HaxBall quedaba
   * invisible y el cliente trabado esperando algo que ya había pasado. Si hay
   * una vista montada, se muestra: es preferible que se vea HaxBall crudo a que
   * no se vea nada.
   */
  const wrapper = doc.body && doc.body.firstElementChild;
  const mounted = wrapper && [...wrapper.children].some((el) => VIEW_CLASS.test(el.className || ''));
  return mounted ? 'dialog' : 'loading';
}

/**
 * Detecta el cambio de pantalla con un MutationObserver en vez de sondear.
 * Un setInterval corriendo en el mismo proceso que el juego le roba tiempo al
 * hilo principal justo cuando más importa: durante la partida.
 *
 * HaxBall monta las vistas en `body > div`, así que alcanza con vigilar los
 * hijos de ese contenedor — nada de `subtree: true`, que dispararía con cada
 * mensaje de chat.
 */
function watchViews(doc) {
  if (viewObserver) viewObserver.disconnect();
  let wrapper = null;

  const check = () => {
    const kind = currentView(doc);
    if (kind !== state.view) {
      state.view = kind;
      safe(syncStreamer);
      refreshFrameBudget();
      ipcRenderer.send('game:view', kind);
      syncFpsMeter();
      syncTelemetry();
      // El marcador aparece recién con la partida: es acá donde hay HUD al que
      // engancharse, y fuera de la partida se suelta. El replay usa el mismo
      // marcador, así que los goles de una grabación se cuentan igual.
      if (kind === 'game' || kind === 'replay') {
        safe(watchScore, doc);
        safe(checkTrackingPatch, doc);
      } else {
        stopScoreWatch();
        resetTracker();
      }
      // La pantalla de nickname la resolvemos nosotros: el usuario ya puso su
      // nombre en el cliente, no tiene por qué verla dos veces.
      if (kind === 'nickname') skipNicknameScreen(doc);
      // La contraseña la escribe el usuario: le dejamos el cursor puesto.
      if (kind === 'password') safe(focusPasswordField, doc);
      /*
       * También con la vista en `game`, y acá está la razón de que la lista no
       * se pintara NUNCA.
       *
       * La vista de sala no es hermana de la de partida: vive ADENTRO. En el
       * bundle, la clase de la cancha construye la de la sala como un hijo
       * (`this.Xa = new ib(a)`) y la mete y la saca de `.top-section` cuando
       * tocás el botón Menu:
       *
       *   xe(a){ this.od!=a && (this.od=a,
       *          this.f.classList.toggle("showing-room-view", this.od),
       *          this.od ? this.ws.appendChild(this.Xa.f) : this.Xa.f.remove()) }
       *
       * O sea que `.game-view` está montada desde que entrás a la sala, con
       * partido o sin él. Y como se mira antes que `.room-view`, la vista da
       * `game` todo el tiempo: el arranque de acá, condicionado a `room`, no
       * corría jamás — ni el escudo, ni los degradados, ni los botones de
       * kick/ban de cada fila.
       *
       * El vigilante ya busca el contenedor en un temporizador, así que se banca
       * solo que la sala aparezca y desaparezca con el botón Menu.
       */
      kind === 'room' || kind === 'game' ? watchRoomPanel(doc) : stopRoomPanel();
      // El menú del escudo es de la sala y la partida: en la lista de salas no va.
      if (qm && qm.root) { qm.root.hidden = !(kind === 'game' || kind === 'room' || kind === 'replay'); if (qm.root.hidden) toggleQuickMenu(false); }
      if (kind === 'roomlist') recBtn = null;
      else if (kind === 'room' || kind === 'game') safe(noteRecButton, doc);
      // El festejo de gol queda listo antes del primer gol (estilo y escudo ya cargados).
      if (kind === 'room' || kind === 'game') { safe(() => clubGoal.warm(doc, assetUrl('crest'))); safe(warmGoalFx, doc); }
      // El selector de estadios sale del panel de la sala, así que sigue la
      // misma vida que él: fuera de la sala no hay diálogo que vigilar.
      kind === 'room' || kind === 'game' ? watchStadiumPicker(doc) : stopStadiumPicker();
      // Los botones del HUD y el chat se montan recién al entrar a la partida.
      if (kind === 'game' || kind === 'room' || kind === 'replay') {
        attachChatCommands(doc);
        attachHudActions(doc);
        safe(installQuickMenu, doc);
        watchChatLogSoon(doc);
      }
      if (kind === 'replay') safe(watchReplayView, doc);
      reportRoomName(doc, kind);
      safe(reportRoomInfo, kind);
      positionOverlay();
    }

    /*
     * Va afuera del cambio de vista, no adentro.
     *
     * HaxBall rehace el chat también sin cambiar de pantalla —entrar y salir del
     * menú de la sala, por ejemplo—, y ahí los botones se irían con el DOM viejo
     * para no volver nunca. Acá se revisa en cada vuelta: si ya están puestos,
     * `mountChatTools` sale en un `querySelector` y no cuesta nada.
     */
    safe(mountChatTools, doc);

    const playing = kind === 'game';
    if (playing === state.playing) return;
    state.playing = playing;
    ipcRenderer.send('game:playing', playing);
  };

  const attach = () => {
    const next = doc.body.firstElementChild;
    if (next && next !== wrapper) {
      wrapper = next;
      viewObserver.observe(wrapper, { childList: true });
    }
    if (!wrapper) return;
    for (const view of wrapper.children) {
      if (VIEW_CLASS.test(view.className || '')) {
        viewObserver.observe(view, {
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
        });
      }
    }
  };

  viewObserver = new MutationObserver(() => {
    attach();
    check();
  });
  viewObserver.observe(doc.body, { childList: true });
  attach();
  check();
  recheckView = check;
}

/**
 * El iframe del juego se recrea al recargar y para eso no hay evento, así que
 * hay que sondear. Al principio rápido —si el tema tarda, se ve un parpadeo de
 * HaxBall sin estilar— y una vez enganchado, lento, para no robarle tiempo al
 * hilo del juego durante la partida.
 */
function watchGame() {
  let delay = 60;
  // Después de cargar un documento nuevo (entrar a una sala, salir) la pantalla
  // cambia varias veces seguidas y un aviso perdido se nota: se mira cada 300 ms
  // durante 20 s y recién después se afloja a 1,2 s para no robarle tiempo al juego.
  let fastUntil = 0;
  const tick = () => {
    const doc = gameDocument();
    if (doc && doc !== lastDocument) {
      lastDocument = doc;
      safe(onNewGameDocument, doc);
      fastUntil = Date.now() + 20000;
      ipcRenderer.send('game:themed');
    }
    if (doc) delay = Date.now() < fastUntil ? 300 : 1200;
    /*
     * La vista se vuelve a mirar en cada vuelta, aunque el documento sea el
     * mismo.
     *
     * El MutationObserver de `watchViews` sigue siendo el que reacciona
     * rápido; esto es la red. Si una sola notificación se pierde —el
     * contenedor que se recrea, un error en el medio del `check`— la vista
     * queda congelada en la anterior, y de ahí salían dos cosas que parecían
     * no tener nada que ver: el techo de cuadros de reposo (60) puesto durante
     * toda la partida, porque para `frameBudgetMs` seguíamos fuera de la
     * cancha, y la sala sin nombre en la presencia de Discord, porque el
     * nombre se lee justo cuando la vista cambia.
     *
     * Cuesta un puñado de `querySelector` cada 1,2 s y sólo hace algo cuando
     * la vista de verdad cambió.
     */
    if (doc && recheckView) safe(recheckView);
    // El nombre de la sala también se remira: puede llegar tarde (el título lo
    // rellena el juego cuando el servidor contesta) o cambiar en el medio si el
    // host renombra la sala.
    if (doc) safe(refreshRoomName, doc);
    setTimeout(tick, delay);
  };
  tick();
}

/* ------------------------------------------------------------------ *
 * Botonera flotante de la partida
 * ------------------------------------------------------------------ *
 * HaxBall arma este HUD así (sacado de su propio bundle):
 *
 *   <div class='buttons'>
 *     <div class='sound-button-container' data-hook="sound"> … </div>
 *     <button data-hook='menu'><i class='icon-menu'></i>Menu<span class='tooltip'>…</span></button>
 *     <button data-hook='settings'><i class='icon-cog'></i></button>
 *   </div>
 *
 * El engranaje abre el diálogo de ajustes de HaxBall, que ahora es redundante:
 * todos esos ajustes están en la pestaña Ajustes del cliente, mejor explicados
 * y persistidos. Se intercepta el click y se abre la del cliente.
 */
function attachHudActions(doc) {
  const buttons = doc.querySelector('.game-view > .buttons');
  if (!buttons || buttons.dataset.tvmHud) return;
  buttons.dataset.tvmHud = '1';

  buttons.addEventListener('click', (event) => {
    const gear = event.target.closest && event.target.closest('button[data-hook="settings"]');
    if (!gear) return;
    event.preventDefault();
    event.stopPropagation();
    ipcRenderer.send('game:open-settings');
  }, true);
}

/* ------------------------------------------------------------------ *
 * Menú del escudo (arriba a la derecha de la partida)
 * ------------------------------------------------------------------ *
 * Reemplaza la botonera de HaxBall: un botón dorado con el escudo que
 * despliega, por grupos, lo que se cambia seguido. Cada cambio va a la
 * config (main.js: `game:quick-set`, con lista blanca) y vuelve como
 * siempre, así que se ve en vivo en la cancha y queda guardado igual que si
 * se tocara en el panel.
 *
 * Nada de esto corre por cuadro. Los controles no se quedan con el foco del
 * teclado (mousedown sin foco, sin <input>): las flechas siguen yendo al
 * juego aunque tengas el menú abierto.
 */
const QM_TEXTURES = [['none', 'Normal'], ...Object.entries({"potrero": "Potrero", "playa": "Playa", "sand": "Arena", "wood": "Madera", "night": "Césped nocturno", "concrete": "Cemento", "felpa": "Felpa", "velvet": "Terciopelo", "cielo": "Cielo", "sunsetClouds": "Atardecer en las nubes", "sunsetClear": "Atardecer despejado", "nightMoon": "Noche con luna", "milkyWay": "Vía Láctea", "stars": "Galaxia", "holo": "Holográfico", "chrome": "Cromo"})];
const QM_WEATHER = [['none', 'Sin clima'], ...Object.entries({"rain": "Lluvia", "storm": "Tormenta", "snow": "Nieve", "fog": "Niebla", "dust": "Polvo y viento", "leaves": "Hojas de otoño", "embers": "Brasas", "fireflies": "Luciérnagas", "blizzard": "Ventisca"})];
const QM_BALLS = [['default', 'Como viene'], ...Object.entries({"soccer": "Futbolera", "neon": "Neón", "gold": "Dorada", "beach": "Playera", "eight": "Bola 8", "star": "Estrella", "triangles": "Fútbol triángulos", "vintage": "Fútbol de cuero", "tennis": "Tenis", "basket": "Básquet", "volley": "Vóley", "baseball": "Béisbol", "golf": "Golf", "bowling": "Bowling", "earth": "Planeta Tierra", "moon": "Luna", "disco": "Bola de espejos", "orb": "Orbe místico", "pumpkin": "Calabaza", "melon": "Sandía", "eye": "Ojo", "argentina": "Celeste y blanca", "fire": "Bola de fuego", "ice": "Hielo", "yinyang": "Yin yang", "smile": "Carita", "sun": "Sol", "donut": "Dona", "checker": "Cuadros", "candy": "Caramelo", "heart": "Corazón", "saturn": "Planeta", "lava": "Lava", "peso": "Moneda de un peso"})];
const qmDiscs = () => [['default', 'Como viene'], ...Object.entries(DISC_NAMES)];
const QM_KICKS = [['default', 'El del juego'], ['real1', 'Pelotazo real'], ['real2', 'Golpe seco'], ['real3', 'Patada real'], ['real4', 'Toque rápido'], ['real5', 'Bombazo'], ['real6', 'Zapatazo']];
const QM_LIGHTS = [['none', 'Sin luz'], ['vignette', 'Viñeta'], ['spot', 'Foco central'], ['corners', 'Luces de esquina'], ['stadium', 'Estadio de noche'], ['sunset', 'Atardecer'], ['night', 'Noche fría'], ['stripes', 'Franjas de césped'], ['cinema', 'Cine']];
const QM_BALL_COLORS = [['', 'Como viene'], ['#ecd593', 'Dorado'], ['#e56b6b', 'Rojo'], ['#5689e5', 'Azul'], ['#5ccf7a', 'Verde'], ['#ff9f43', 'Naranja'], ['#b07cff', 'Violeta']];
const QM_OUTLINES = [['', 'Como viene'], ['#ffffff', 'Blanco'], ['#000000', 'Negro'], ['#ecd593', 'Dorado'], ['#e56b6b', 'Rojo'], ['#5689e5', 'Azul']];
let qm = null; // { doc, root, panel, open, rows: Map }
let recBtn = null;

/*
 * Deshacer: cada cambio del menú guarda cómo estaba eso antes (sólo las claves
 * que tocó). «Deshacer» manda lo guardado y lo saca de la pila; apretado de
 * nuevo, deshace el anterior. Los cambios que se hacen desde el panel no
 * entran: esto es para lo que se tocó acá.
 */
const QM_UNDO_MAX = 30;
/*
 * La pila queda guardada (almacenamiento del juego, que persiste): sigue ahí al
 * cambiar de sala, al terminar la partida y al cerrar la app, hasta que se use.
 */
const QM_UNDO_KEY = 'tvm_qm_undo';
const qmUndo = (() => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(QM_UNDO_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((e) => e && e.patch && typeof e.patch === 'object').slice(-QM_UNDO_MAX) : [];
  } catch (e) { return []; }
})();
function saveUndo() {
  try { window.localStorage.setItem(QM_UNDO_KEY, JSON.stringify(qmUndo)); } catch (e) { /* sin lugar: queda en memoria */ }
}
// Por si una clave todavía no está en la config (no debería: llega con los valores de fábrica).
const QM_FALLBACK = { pitchLight: 'none', texture: 'none', pitchWeather: 'none', discStyle: 'default', ballStyle: 'default',
  ballColor: '', ballOutline: '', discOutline: '', mirror: 'off', kickSfx: 'default', discSize: 1, ballSize: 1,
  scoreboardPos: 'top', scoreboardScale: 1, pitchBright: 1, pitchContrast: 1 };
let qmCurLabel = '';
function quickSet(patch, label) {
  const before = {};
  const cfg = state.config || {};
  for (const [g, vals] of Object.entries(patch || {})) {
    for (const k of Object.keys(vals || {})) {
      let cur = cfg[g] ? cfg[g][k] : undefined;
      if (cur === undefined) cur = QM_FALLBACK[k];
      if (cur !== undefined && cur !== vals[k]) (before[g] = before[g] || {})[k] = cur;
    }
  }
  if (Object.keys(before).length) {
    qmUndo.push({ patch: before, label: label || qmCurLabel });
    if (qmUndo.length > QM_UNDO_MAX) qmUndo.shift();
    saveUndo();
  }
  ipcRenderer.send('game:quick-set', patch);
}
function quickUndo() {
  const last = qmUndo.pop();
  saveUndo();
  if (last) ipcRenderer.send('game:quick-set', last.patch);
  safe(refreshQuickMenu);
}

/** El botón «Rec» de HaxBall vive en la vista de la sala; se lo guarda apenas aparece (sigue andando aunque no esté a la vista). */
function noteRecButton(doc) {
  const b = doc && doc.querySelector('.room-view [data-hook="rec-btn"]');
  if (b) recBtn = b;
}
function hbSoundButton(doc) { return doc && doc.querySelector('.game-view > .buttons [data-hook="sound-btn"]'); }

function quickCss(doc) {
  if (doc.getElementById('tvm-qm-css')) return;
  const st = doc.createElement('style');
  st.id = 'tvm-qm-css';
  st.textContent = `
    /* La botonera de HaxBall (sonido con su volumen y Menu) como pastilla de
       vidrio redonda; el engranaje lo reemplaza el botón de TL. Gana a la del
       tema por especificidad (html body …). */
    html body .game-view > .buttons { top: 10px !important; right: 12px !important; height: auto !important; display: flex !important;
      align-items: center !important; gap: 2px !important; padding: 3px !important; margin: 0 !important;
      background: rgba(11,18,36,.55) !important; border: 0 !important; border-radius: 999px !important; box-shadow: none !important; }
    html body .game-view > .buttons > * { margin: 0 !important; }
    /* El engranaje de HaxBall lo reemplaza el botón de TL. Con el mismo refuerzo (#tvm-x) que
       las reglas de los botones: si no, la de abajo le ganaba y volvía a aparecer (cuadrado blanco). */
    html body .game-view > .buttons > button[data-hook="settings"]:not(#tvm-x) { display: none !important; }
    html body .game-view > .buttons button:not(#tvm-x) { width: 32px !important; min-width: 32px !important; max-width: none !important; height: 28px !important;
      padding: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 0 !important; border: 0 !important; border-radius: 999px !important;
      background: transparent !important; color: #cfd5e3 !important; box-shadow: none !important; font-size: 0 !important; overflow: visible !important;
      cursor: pointer !important; transition: background .12s ease, color .12s ease !important; filter: none !important; }
    html body .game-view > .buttons button:not(#tvm-x) > i { line-height: 1 !important; margin: 0 !important; opacity: 1 !important; }
    /* Íconos propios (los de HaxBall vienen con sus márgenes y quedaban corridos): mismos trazos y tamaño que el de TL. */
    html body .game-view > .buttons button:not(#tvm-x) > i { display: block !important; width: 17px !important; height: 17px !important; font-size: 0 !important; background: currentColor !important;
      -webkit-mask: none center / 17px 17px no-repeat; mask: none center / 17px 17px no-repeat; }
    html body .game-view > .buttons button:not(#tvm-x) > i::before { content: none !important; display: none !important; }
    html body .game-view > .buttons button:not(#tvm-x) > i.icon-volume-up { -webkit-mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M15.5%209a4%204%200%200%201%200%206M18.5%206.5a7.5%207.5%200%200%201%200%2011%22%2F%3E%3C%2Fsvg%3E"); mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M15.5%209a4%204%200%200%201%200%206M18.5%206.5a7.5%207.5%200%200%201%200%2011%22%2F%3E%3C%2Fsvg%3E"); }
    html body .game-view > .buttons button:not(#tvm-x) > i.icon-volume-down { -webkit-mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M15.5%209a4%204%200%200%201%200%206%22%2F%3E%3C%2Fsvg%3E"); mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M15.5%209a4%204%200%200%201%200%206%22%2F%3E%3C%2Fsvg%3E"); }
    html body .game-view > .buttons button:not(#tvm-x) > i.icon-volume-off { -webkit-mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M16%209.5l5%205M21%209.5l-5%205%22%2F%3E%3C%2Fsvg%3E"); mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%209.5h3.5L12%205.5v13l-4.5-4H4z%22%2F%3E%3Cpath%20d%3D%22M16%209.5l5%205M21%209.5l-5%205%22%2F%3E%3C%2Fsvg%3E"); }
    html body .game-view > .buttons button:not(#tvm-x) > i.icon-menu { -webkit-mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M5%207h14M5%2012h14M5%2017h14%22%2F%3E%3C%2Fsvg%3E"); mask-image: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M5%207h14M5%2012h14M5%2017h14%22%2F%3E%3C%2Fsvg%3E"); }
    html body .game-view > .buttons button:not(#tvm-x):hover:not(:disabled) { background: rgba(255,255,255,.1) !important; color: #fff !important; }
    html body .game-view > .buttons button:not(#tvm-x) .tooltip { font-size: 11.5px !important; }
    html body .game-view > .buttons button:not(#tvm-x).tvm-qm-btn { color: #ecd593 !important; background: rgba(236,213,147,.16) !important; }
    html body .game-view > .buttons button:not(#tvm-x).tvm-qm-btn:hover, html body .game-view > .buttons button:not(#tvm-x).tvm-qm-btn.is-open { background: rgba(236,213,147,.3) !important; color: #f6e6b4 !important; }
    html body .game-view > .buttons button:not(#tvm-x).tvm-qm-btn svg { width: 17px; height: 17px; pointer-events: none; }
    #tvm-qm { position: fixed; right: 12px; top: 10px; width: 0; height: 0; z-index: 2147482400; font-family: Outfit, Bahnschrift, 'Segoe UI', sans-serif; user-select: none; }
    #tvm-qm .qm-panel { position: absolute; right: 0; top: 44px; width: 300px; max-height: calc(100vh - 80px); overflow-y: auto; overscroll-behavior: contain;
      padding: 6px 8px 8px; border-radius: 18px; background: rgba(11,18,36,.97); color: #e9edf6;
      box-shadow: 0 18px 36px -12px rgba(0,0,0,.85), inset 0 0 0 1px rgba(255,255,255,.08);
      transform-origin: top right; animation: tvmQmIn .16s cubic-bezier(.2,.9,.3,1.15) both; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
    #tvm-qm .qm-panel[hidden] { display: none; }
    /* Barra de scroll de la lista, del estilo del menú (Chromium 91 no entiende scrollbar-color). */
    #tvm-qm .qm-panel::-webkit-scrollbar { width: 6px; }
    #tvm-qm .qm-panel::-webkit-scrollbar-track { background: transparent; margin: 14px 0; }
    #tvm-qm .qm-panel::-webkit-scrollbar-thumb { background: rgba(236,213,147,.28); border-radius: 999px; }
    #tvm-qm .qm-panel::-webkit-scrollbar-thumb:hover { background: rgba(236,213,147,.5); }
    #tvm-qm .qm-panel::-webkit-scrollbar-button { display: none; height: 0; }
    @keyframes tvmQmIn { from { opacity: 0; transform: translateY(-6px) scale(.97); } }
    #tvm-qm .qm-h { font-size: 10px; letter-spacing: .24em; color: #ecd593; font-weight: 800; padding: 10px 8px 4px; }
    #tvm-qm .qm-row { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 3px 8px; border-radius: 12px; font-size: 13.5px; }
    #tvm-qm .qm-row:hover { background: rgba(255,255,255,.04); }
    #tvm-qm .qm-row[hidden] { display: none; }
    #tvm-qm .qm-row > span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-qm .qm-tg { flex: none; width: 32px; height: 18px; border-radius: 999px; background: rgba(255,255,255,.18); position: relative; cursor: pointer; transition: background .15s; }
    #tvm-qm .qm-tg::after { content: ''; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left .15s; }
    #tvm-qm .qm-tg.on { background: #c39a45; } #tvm-qm .qm-tg.on::after { left: 16px; }
    #tvm-qm .qm-seg { flex: none; display: flex; gap: 2px; background: rgba(255,255,255,.07); border-radius: 999px; padding: 2px; }
    #tvm-qm .qm-seg b { font-weight: 700; font-size: 12px; padding: 4px 9px; border-radius: 999px; cursor: pointer; color: #cfd5e3; }
    #tvm-qm .qm-seg b.on { background: #ecd593; color: #13254a; }
    #tvm-qm .qm-pick { flex: none; display: flex; align-items: center; gap: 4px; max-width: 150px; }
    #tvm-qm .qm-pick i { font-style: normal; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
      background: rgba(255,255,255,.08); font-size: 13px; color: #fff; }
    #tvm-qm .qm-pick i:hover { background: rgba(236,213,147,.25); }
    #tvm-qm .qm-pick em { font-style: normal; font-size: 12.5px; font-weight: 700; color: #ecd593; min-width: 0; max-width: 98px; text-align: center;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-qm .qm-sl { flex: none; width: 120px; height: 18px; position: relative; cursor: pointer; touch-action: none; }
    #tvm-qm .qm-sl::before { content: ''; position: absolute; left: 0; right: 0; top: 7px; height: 4px; border-radius: 4px; background: rgba(255,255,255,.15); }
    #tvm-qm .qm-sl u { position: absolute; left: 0; top: 7px; height: 4px; border-radius: 4px; background: #ecd593; }
    #tvm-qm .qm-sl s { position: absolute; top: 2px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.5); }
    #tvm-qm .qm-val { flex: none; width: 36px; text-align: right; font-size: 11.5px; opacity: .7; }
    #tvm-qm .qm-sw { flex: none; display: flex; gap: 5px; }
    #tvm-qm .qm-sw i { width: 18px; height: 18px; border-radius: 50%; cursor: pointer; box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.25); }
    #tvm-qm .qm-sw i.on { box-shadow: 0 0 0 2px #ecd593, inset 0 0 0 1.5px rgba(0,0,0,.3); }
    #tvm-qm .qm-sw i.none { background: repeating-linear-gradient(135deg, #3a4560 0 3px, #2a3350 3px 6px); }
    #tvm-qm .qm-top { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 8px 8px; }
    #tvm-qm .qm-title { font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: #ecd593; }
    #tvm-qm .qm-undo { flex: none; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 10px; cursor: pointer; display: grid; place-items: center;
      color: #ecd593; background: rgba(236,213,147,.14); transition: background .15s, color .15s; }
    #tvm-qm .qm-undo svg { width: 17px; height: 17px; }
    #tvm-qm .qm-undo:hover:not(:disabled) { background: rgba(236,213,147,.28); }
    #tvm-qm .qm-undo:disabled { color: rgba(233,237,246,.3); background: rgba(255,255,255,.04); cursor: default; }
    #tvm-qm .qm-tabs { display: grid; grid-template-columns: repeat(6, 1fr); gap: 2px; padding: 3px; margin: 0 2px 6px; border-radius: 14px; background: rgba(255,255,255,.05); }
    #tvm-qm .qm-tab { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 7px 0 6px; border: 0; border-radius: 11px; cursor: pointer;
      background: transparent; color: #9aa3b8; font: 700 9.5px Outfit, Bahnschrift, 'Segoe UI', sans-serif; transition: background .15s, color .15s; }
    #tvm-qm .qm-tab svg { width: 18px; height: 18px; }
    #tvm-qm .qm-tab:hover { color: #e9edf6; background: rgba(255,255,255,.05); }
    #tvm-qm .qm-tab.on { color: #ecd593; background: rgba(236,213,147,.16); }
    #tvm-qm .qm-pane[hidden] { display: none; }
    #tvm-qm .qm-pane { animation: tvmQmPane .14s ease both; }
    @keyframes tvmQmPane { from { opacity: 0; transform: translateY(3px); } }
    #tvm-qm .qm-block { display: block; padding-top: 6px; padding-bottom: 6px; }
    #tvm-qm .qm-bt { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
    #tvm-qm .qm-cur { font-style: normal; font-size: 12.5px; font-weight: 700; color: #ecd593; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
    #tvm-qm .qm-strip { display: flex; gap: 6px; overflow-x: auto; overflow-y: hidden; padding: 2px 2px 6px; scroll-behavior: smooth; overscroll-behavior: contain; }
    #tvm-qm .qm-strip::-webkit-scrollbar { height: 4px; }
    #tvm-qm .qm-strip::-webkit-scrollbar-thumb { background: rgba(236,213,147,.25); border-radius: 999px; }
    #tvm-qm .qm-strip::-webkit-scrollbar-button { display: none; width: 0; }
    #tvm-qm .qm-it { flex: none; cursor: pointer; padding: 5px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap;
      color: #cfd5e3; background: rgba(255,255,255,.07); box-shadow: inset 0 0 0 1px transparent; transition: background .12s, color .12s, box-shadow .12s; }
    #tvm-qm .qm-it:hover { background: rgba(236,213,147,.14); color: #fff; }
    #tvm-qm .qm-it.on { color: #13254a; background: #ecd593; }
    #tvm-qm .qm-strip.th .qm-it { padding: 3px; border-radius: 50%; background: transparent; }
    #tvm-qm .qm-strip.th .qm-it canvas { display: block; width: 38px; height: 38px; }
    #tvm-qm .qm-strip.th .qm-it:hover { background: rgba(255,255,255,.08); }
    #tvm-qm .qm-strip.th .qm-it.on { background: transparent; box-shadow: inset 0 0 0 2px #ecd593; }
    #tvm-qm .qm-strip.th.sq .qm-it { border-radius: 10px; }
    #tvm-qm .qm-strip.th.sq .qm-it canvas { width: 46px; height: 46px; border-radius: 7px; }
    #tvm-qm .qm-av { display: flex; align-items: center; gap: 6px; }
    #tvm-qm .qm-inp { width: 64px; height: 26px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.3);
      color: #fff; font: 700 14px inherit; text-align: center; outline: none; padding: 0 6px; }
    #tvm-qm .qm-inp:focus { border-color: rgba(226,196,111,.8); }
    #tvm-qm .qm-faces { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; max-width: 210px; }
    #tvm-qm .qm-faces b { min-width: 28px; height: 26px; padding: 0 5px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center;
      background: rgba(255,255,255,.08); cursor: pointer; font: 700 13px inherit; }
    #tvm-qm .qm-faces b:hover { background: rgba(255,255,255,.16); }
    #tvm-qm .qm-faces b.on { background: rgba(226,196,111,.9); color: #1a1408; }
    #tvm-qm .qm-act { flex: none; border: 0; border-radius: 999px; padding: 4px 12px; font: 700 12px inherit; cursor: pointer; background: rgba(255,255,255,.1); color: #fff; }
    #tvm-qm .qm-act.on { background: #e05252; }
    html.tvm-noanim #tvm-qm .qm-panel { animation: none; }`;
  (doc.head || doc.documentElement).append(st);
}

/** El botón de TL, al final de la botonera de HaxBall (que se arma de nuevo en cada sala). */
function mountQuickButton(doc) {
  if (!qm || qm.doc !== doc) return;
  const bar = doc.querySelector('.game-view > .buttons');
  if (bar && qm.btn.parentNode !== bar) bar.append(qm.btn);
}

function installQuickMenu(doc) {
  if (!doc || !doc.body) return;
  noteRecButton(doc);
  if (qm && qm.doc === doc && qm.root.isConnected) { qm.root.hidden = false; mountQuickButton(doc); return; }
  if (qm && qm.doc !== doc) recBtn = null; // el botón de grabar era de la otra sala
  quickCss(doc);
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const root = el('div');
  root.id = 'tvm-qm';
  const btn = el('button', 'tvm-qm-btn');
  btn.type = 'button';
  btn.tabIndex = -1;
  btn.title = 'Ajustes de TL';
  btn.setAttribute('aria-label', 'Ajustes de TL');
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1"/><circle cx="14" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>';
  const panel = el('div', 'qm-panel');
  panel.hidden = true;
  root.append(panel);
  // Nada de foco: el teclado sigue siendo del juego.
  for (const n of [root, btn]) n.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggleQuickMenu(); });
  // Una sola vez por documento, y siempre contra el menú de ahora (si HaxBall
  // rearma la pantalla, el menú se vuelve a poner y no quedan oyentes del viejo).
  if (!doc.__tvmQmBound) {
    doc.__tvmQmBound = true;
    doc.addEventListener('mousedown', (e) => { if (qm && qm.open && qm.doc === doc && !qm.root.contains(e.target) && !qm.btn.contains(e.target)) toggleQuickMenu(false); }, true);
    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && qm && qm.open && qm.doc === doc) { e.preventDefault(); e.stopPropagation(); toggleQuickMenu(false); }
    }, true);
  }
  doc.body.append(root);
  qm = { doc, root, btn, panel, open: false, rows: [] };
  mountQuickButton(doc);
  buildQuickMenu();
  safe(syncMinimap);
}

function toggleQuickMenu(force) {
  if (!qm) return;
  qm.open = force === undefined ? !qm.open : !!force;
  qm.panel.hidden = !qm.open;
  qm.btn.classList.toggle('is-open', qm.open);
  if (qm.open) { noteRecButton(qm.doc); refreshQuickMenu(); showQuickTab(qm.tab || 'VISTA'); }
}

function buildQuickMenu() {
  const doc = qm.doc;
  const panel = qm.panel;
  panel.replaceChildren();
  qm.rows = [];
  qm.strips = [];
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  /*
   * Cabecera (título + Deshacer), pestañas con ícono y un panel por grupo: se ve
   * un grupo por vez. La pestaña elegida se recuerda mientras dure el juego.
   */
  const header = el('div', 'qm-top');
  header.append(el('span', 'qm-title', 'Ajustes de TL'));
  const tabsBar = el('div', 'qm-tabs');
  const panes = el('div', 'qm-panes');
  panel.append(header, tabsBar, panes);
  const ICONS = {
    VISTA: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
    FICHAS: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
    PELOTA: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.6l3.4 2.5-1.3 4h-4.2l-1.3-4z"/><path d="M12 3.5v4.1M15.4 10.1l3.8-1.2M14.1 14.1l2.4 3.3M9.9 14.1l-2.4 3.3M8.6 10.1L4.8 8.9"/>',
    SONIDO: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    STREAM: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 20h8M12 17v3"/><circle cx="12" cy="11" r="2.2"/>',
    MAPA: '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
    VOS: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.3-3.6 4.2-5.4 7.5-5.4s6.2 1.8 7.5 5.4"/>',
    PARTIDO: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
  };
  let section = '';
  let pane = null;
  const tabs = [];
  const head = (t) => {
    section = t ? t.charAt(0) + t.slice(1).toLowerCase() : '';
    pane = el('div', 'qm-pane');
    pane.dataset.tab = t;
    panes.append(pane);
    const b = el('button', 'qm-tab');
    b.type = 'button';
    b.tabIndex = -1;
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[t] || ''}</svg>`;
    b.append(el('span', null, section));
    b.addEventListener('click', () => showQuickTab(t));
    tabsBar.append(b);
    tabs.push({ t, b, pane });
  };
  qm.tabs = tabs;
  // `when`: la fila sólo se muestra si da verdadero (las del mapa, con el mapa prendido).
  let when = null;
  const row = (label, ctl, sync) => {
    // Lo que se toque en esta fila se anota con su nombre (para «Deshacer …»).
    const named = `${label.replace(/^↳ /, '')}${section ? ` · ${section}` : ''}`;
    ctl.addEventListener('pointerdown', () => { qmCurLabel = named; }, true);
    const r = el('div', 'qm-row');
    r.append(el('span', null, label), ctl);
    (pane || panel).append(r);
    const w = when;
    qm.rows.push(w ? () => { r.hidden = !w(); if (!r.hidden) sync(); } : sync);
  };
  /*
   * Tira deslizable (para elegir entre muchos): título y elegido arriba, la tira
   * abajo. Se mueve con la rueda del mouse; un toque elige. Con `thumb`, cada uno
   * lleva su dibujo de verdad (pelotas y fichas).
   */
  const strip = (label, list, get, set, thumb, cls) => {
    const named = `${label}${section ? ` · ${section}` : ''}`;
    const r = el('div', 'qm-row qm-block');
    const top = el('div', 'qm-bt');
    const cur = el('em', 'qm-cur');
    top.append(el('span', null, label), cur);
    const st = el('div', thumb ? `qm-strip th${cls ? ` ${cls}` : ''}` : 'qm-strip');
    const items = list.map(([v, t]) => {
      const b = el('div', 'qm-it');
      b.title = t;
      if (thumb) { const c = el('canvas'); c.width = c.height = 64; b.append(c); b.__draw = () => safe(thumb, c, v); } else b.textContent = t;
      b.addEventListener('pointerdown', () => { qmCurLabel = named; }, true);
      b.addEventListener('click', () => set(v));
      st.append(b);
      return [v, b];
    });
    st.addEventListener('wheel', (e) => {
      if (st.scrollWidth <= st.clientWidth) return;
      e.preventDefault();
      st.scrollLeft += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    }, { passive: false });
    r.append(top, st);
    (pane || panel).append(r);
    const entry = { st, items, get, drawn: false };
    qm.strips.push({ pane, entry });
    qm.rows.push(() => {
      const v = get();
      const hit = list.find(([k]) => k === v) || list[0];
      cur.textContent = hit[1];
      for (const [k, b] of items) b.classList.toggle('on', k === hit[0]);
    });
  };
  // Dibujos de la tira: la pelota con su estilo y la ficha con el suyo, como en la cancha.
  const ballThumb = (c, style) => {
    const g = c.getContext('2d');
    ownDraw++;
    try {
      g.clearRect(0, 0, 64, 64);
      g.save();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2);
      if (style !== 'default') lookfx.ballOverlay(g, style, 32, 32, 27, null, '', null);
      g.restore();
      g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,.55)';
      g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.stroke();
    } finally { ownDraw--; }
  };
  const discThumb = (c, style) => {
    const g = c.getContext('2d');
    ownDraw++;
    try {
      g.clearRect(0, 0, 64, 64);
      g.save();
      g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#e56b6b';
      g.fillRect(0, 0, 64, 64);
      // Dos familias, como en la cancha: los dibujos nuevos (disc-art) y los de
      // siempre (look.js: esfera, vidrio, neón…), que pintan sobre el círculo.
      if (discArt.has(style)) discArt.paint(g, style, 32, 32, 28, () => { if (c.isConnected) safe(discThumb, c, style); });
      else if (style !== 'default') {
        g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2);
        lookfx.discOverlay(g, style, 32, 32, 28, () => {});
      }
      g.restore();
      g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,.6)';
      g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.stroke();
    } finally { ownDraw--; }
  };
  const cfg = () => state.config;
  const toggle = (label, get, set) => {
    const t = el('i', 'qm-tg');
    t.addEventListener('click', () => set(!get()));
    row(label, t, () => t.classList.toggle('on', !!get()));
  };
  const seg = (label, opts, get, set) => {
    const box = el('div', 'qm-seg');
    const bs = opts.map(([v, t]) => { const b = el('b', null, t); b.addEventListener('click', () => set(v)); box.append(b); return [v, b]; });
    row(label, box, () => { const cur = get(); for (const [v, b] of bs) b.classList.toggle('on', v === cur); });
  };
  const slider = (label, min, max, get, set) => {
    const wrap = el('div');
    wrap.style.display = 'flex'; wrap.style.alignItems = 'center'; wrap.style.gap = '6px';
    const sl = el('div', 'qm-sl'), fill = el('u'), knob = el('s'), val = el('span', 'qm-val');
    sl.append(fill, knob);
    wrap.append(sl, val);
    let live = null;
    const paint = (v) => { const t = (v - min) / (max - min); fill.style.width = `${t * 100}%`; knob.style.left = `${t * 100}%`; val.textContent = `${Math.round(v * 100)}%`; };
    const at = (e) => { const r = sl.getBoundingClientRect(); const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); return Math.round((min + t * (max - min)) * 20) / 20; };
    sl.addEventListener('pointerdown', (e) => {
      sl.setPointerCapture(e.pointerId);
      live = at(e); paint(live);
      const move = (ev) => { live = at(ev); paint(live); };
      const up = () => { sl.removeEventListener('pointermove', move); sl.removeEventListener('pointerup', up); sl.removeEventListener('pointercancel', up); if (live != null) set(live); live = null; };
      sl.addEventListener('pointermove', move);
      sl.addEventListener('pointerup', up);
      sl.addEventListener('pointercancel', up);
    });
    row(label, wrap, () => { if (live == null) paint(Number(get()) || 1); });
  };
  const swatches = (label, list, get, set) => {
    const box = el('div', 'qm-sw');
    const is = list.map(([v, t]) => { const i = el('i', v ? null : 'none'); if (v) i.style.background = v; i.title = t; i.addEventListener('click', () => set(v)); box.append(i); return [v, i]; });
    row(label, box, () => { const cur = get() || ''; for (const [v, i] of is) i.classList.toggle('on', v.toLowerCase() === cur.toLowerCase()); });
  };

  // Deshacer, en la cabecera: vuelve lo último que tocaste a como estaba (el
  // cartelito dice qué).
  const undo = el('button', 'qm-undo');
  undo.type = 'button';
  undo.tabIndex = -1;
  undo.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
  undo.addEventListener('click', () => quickUndo());
  header.append(undo);
  qm.rows.push(() => {
    const last = qmUndo[qmUndo.length - 1];
    undo.disabled = !last;
    undo.title = last ? `Deshacer «${last.label || 'último cambio'}»` : 'Nada para deshacer';
    undo.setAttribute('aria-label', undo.title);
  });

  head('VISTA');
  seg('Vista', [['2d', '2D'], ['vertical', 'Vertical'], ['3d', '3D']],
    () => (cfg().perf.view3d ? '3d' : cfg().perf.vertical ? 'vertical' : '2d'),
    (v) => quickSet({ perf: { view3d: v === '3d', vertical: v === 'vertical' } }));
  seg('Lado fijo', [['off', 'No'], ['red', 'Rojo'], ['blue', 'Azul']], () => cfg().pitch.mirror || 'off', (v) => quickSet({ pitch: { mirror: v } }));
  toggle('Gráficos planos', () => cfg().perf.flatGraphics, (v) => quickSet({ perf: { flatGraphics: v } }));
  toggle('Mapa chico', () => cfg().pitch.minimap, (v) => quickSet({ pitch: { minimap: v } }));
  when = () => !!cfg().pitch.minimap;
  slider('↳ Tamaño', 0.6, 1.6, () => cfg().pitch.miniSize, (v) => quickSet({ pitch: { miniSize: v } }));
  seg('↳ Esquina', [['tl', '↖'], ['bl', '↙'], ['br', '↘']], () => cfg().pitch.miniCorner || 'br', (v) => quickSet({ pitch: { miniCorner: v } }));
  when = null;
  strip('Cancha', QM_TEXTURES, () => cfg().visual.texture || 'none', (v) => quickSet({ visual: { texture: v } }));
  strip('Clima', QM_WEATHER, () => cfg().visual.pitchWeather || 'none', (v) => quickSet({ visual: { pitchWeather: v } }));
  strip('Luz', QM_LIGHTS, () => cfg().visual.pitchLight || 'none', (v) => quickSet({ visual: { pitchLight: v } }));
  toggle('Escudo en la cancha', () => cfg().visual.crest, (v) => quickSet({ visual: { crest: v } }));
  const ap = () => cfg().appearance || {};
  seg('Marcador', [['top', 'Arriba'], ['bottom', 'Abajo']], () => (ap().scoreboardPos === 'bottom' ? 'bottom' : 'top'),
    (v) => quickSet({ appearance: { scoreboardPos: v } }));
  // Tres tamaños fijos; si en el panel quedó uno intermedio se marca el más cercano.
  const SB_SIZES = { s: 0.85, m: 1, l: 1.3 };
  seg('↳ Tamaño', [['s', 'Chico'], ['m', 'Normal'], ['l', 'Grande']],
    () => { const k = Number(ap().scoreboardScale) || 1; return k < 0.93 ? 's' : k > 1.15 ? 'l' : 'm'; },
    (v) => quickSet({ appearance: { scoreboardScale: SB_SIZES[v] } }));
  slider('Brillo', 0.5, 1.5, () => cfg().visual.pitchBright ?? 1, (v) => quickSet({ visual: { pitchBright: v } }));
  slider('Contraste', 0.6, 1.6, () => cfg().visual.pitchContrast ?? 1, (v) => quickSet({ visual: { pitchContrast: v } }));

  head('FICHAS');
  slider('Tamaño', 0.6, 1.6, () => cfg().visual.discSize, (v) => quickSet({ visual: { discSize: v } }));
  strip('Estilo de tu ficha', qmDiscs(), () => cfg().visual.discStyle || 'default', (v) => quickSet({ visual: { discStyle: v } }), discThumb);
  swatches('Contorno', QM_OUTLINES, () => cfg().visual.discOutline, (v) => quickSet({ visual: { discOutline: v } }));
  toggle('Sombras suaves', () => cfg().visual.softShadows, (v) => quickSet({ visual: { softShadows: v } }));
  toggle('Club resaltado', () => cfg().pitch.clubGlow, (v) => quickSet({ pitch: { clubGlow: v } }));
  toggle('Efectos de ficha de los demás', () => !!cfg().pitch.peerFx, (v) => quickSet({ pitch: { peerFx: v } }));
  toggle('Camiseta del club', () => cfg().pitch.clubKit !== false, (v) => quickSet({ pitch: { clubKit: v } }));
  toggle('Camisetas lisas', () => cfg().pitch.plainKits, (v) => quickSet({ pitch: { plainKits: v } }));

  head('PELOTA');
  strip('Estilo', QM_BALLS, () => cfg().visual.ballStyle || 'default', (v) => quickSet({ visual: { ballStyle: v } }), ballThumb);
  slider('Tamaño', 0.6, 1.8, () => cfg().visual.ballSize, (v) => quickSet({ visual: { ballSize: v } }));
  swatches('Color', QM_BALL_COLORS, () => cfg().visual.ballColor, (v) => quickSet({ visual: { ballColor: v } }));
  swatches('Contorno', QM_OUTLINES, () => cfg().visual.ballOutline, (v) => quickSet({ visual: { ballOutline: v } }));
  toggle('Pelota 3D', () => cfg().pitch.ball3d, (v) => quickSet({ pitch: { ball3d: v } }));

  head('SONIDO');
  toggle('Sonido del juego', () => gameSoundLevel() > 0, () => {
    const b = hbSoundButton(doc);
    if (b) { b.click(); setTimeout(() => safe(refreshQuickMenu), 60); }
  });
  strip('Sonido de patada', QM_KICKS, () => cfg().appearance.kickSfx || 'default', (v) => quickSet({ appearance: { kickSfx: v } }));

  head('MAPA');
  {
    // Preset de esta cancha: tamaños de ficha y pelota y grosor de las líneas.
    const KEYS = ['discSize', 'ballSize', 'discLine', 'ballLine', 'pitchLine'];
    const preset = () => { const all = cfg().mapPresets || {}; return currentMapName && all[currentMapName] ? all[currentMapName] : null; };
    const cur = () => { const v = cfg().visual || {}; const o = {}; for (const k of KEYS) o[k] = Number(v[k]) || 1; return o; };
    const getV = (k) => { const p = preset(); return p ? Number(p[k]) || 1 : Number(cfg().visual[k]) || 1; };
    const setV = (k, v) => {
      const p = preset();
      if (p) ipcRenderer.send('game:map-preset', { name: currentMapName, values: { ...p, [k]: v } });
      else quickSet({ visual: { [k]: v } });
    };
    const name = el('span', 'qm-val');
    name.style.maxWidth = '170px'; name.style.overflow = 'hidden'; name.style.textOverflow = 'ellipsis'; name.style.whiteSpace = 'nowrap';
    row('Esta cancha', name, () => { name.textContent = currentMapName || '—'; name.title = currentMapName || ''; });
    const act = el('div', 'qm-av');
    const save = el('button', 'qm-act', 'Guardar');
    save.type = 'button'; save.tabIndex = -1;
    const del = el('button', 'qm-act', 'Quitar');
    del.type = 'button'; del.tabIndex = -1;
    save.addEventListener('click', () => {
      if (!currentMapName) { notify('Entrá a una sala para guardar el preset de su cancha', 'err'); return; }
      ipcRenderer.send('game:map-preset', { name: currentMapName, values: preset() || cur() });
      notify(`Preset guardado para «${currentMapName}»`, 'ok');
    });
    del.addEventListener('click', () => {
      if (!currentMapName || !preset()) return;
      ipcRenderer.send('game:map-preset', { name: currentMapName, values: null });
      notify(`Preset quitado de «${currentMapName}»`, 'ok');
    });
    act.append(save, del);
    row('Preset', act, () => {
      const has = !!preset();
      save.textContent = has ? 'Guardado ✓' : 'Guardar';
      save.classList.toggle('on', has);
      del.hidden = !has;
      save.disabled = !currentMapName;
      save.style.opacity = currentMapName ? '' : '.45';
    });
    slider('Ficha', 0.6, 1.6, () => getV('discSize'), (v) => setV('discSize', v));
    slider('Pelota', 0.6, 1.8, () => getV('ballSize'), (v) => setV('ballSize', v));
    slider('Línea de la ficha', 0.3, 3, () => getV('discLine'), (v) => setV('discLine', v));
    slider('Línea de la pelota', 0.3, 3, () => getV('ballLine'), (v) => setV('ballLine', v));
    slider('Líneas de la cancha', 0.3, 3, () => getV('pitchLine'), (v) => setV('pitchLine', v));
    const hint = el('div', 'qm-hint', 'Con preset guardado, estos valores son sólo de esta cancha y se ponen solos al entrar.');
    hint.style.cssText = 'font-size:11px;opacity:.6;padding:2px 2px 4px;line-height:1.35';
    (pane || panel).append(hint);
  }

  head('STREAM');
  {
    const sc = () => cfg().stream || {};
    const setS = (patch, label) => quickSet({ stream: patch }, label);
    /* Abrir la ventana DENTRO del clic: así cuenta como algo que pidió la persona y
       ningún bloqueador de ventanas la frena. Después la config la sostiene. */
    const openNow = () => { try { const c = streamCfg(); c.on = true; if (ensureStreamWindow(c)) { try { streamer.win.focus(); } catch (e) { /* sin foco */ } } } catch (e) { log('error', `modo streamer: ${e && e.message}`, 'Modo streamer'); } };
    toggle('Ventana de transmisión', () => !!sc().on, (v) => { if (v) openNow(); setS({ on: v }, 'Modo streamer'); });
    {
      const b = el('button', 'qm-act', 'Abrir ventana');
      b.type = 'button'; b.tabIndex = -1;
      b.addEventListener('click', () => { openNow(); if (!sc().on) setS({ on: true }, 'Modo streamer'); });
      row('Si no aparece', b, () => {});
    }
    const hint = el('div', 'qm-hint', 'Compartí en Discord la ventana «TL App — Transmisión». Tu juego sigue sin límite de FPS.');
    hint.style.cssText = 'font-size:11px;opacity:.6;padding:2px 2px 6px;line-height:1.35';
    (pane || panel).append(hint);
    seg('Cuadros', [[30, '30'], [60, '60']], () => (Number(sc().fps) >= 60 ? 60 : 30), (v) => setS({ fps: v }));
    seg('Calidad', [[480, '480p'], [720, '720p'], [1080, '1080p']], () => Number(sc().quality) || 720, (v) => setS({ quality: v }));
    slider('Zoom (acercar)', 1, 2, () => Number(sc().zoom) || 1, (v) => setS({ zoom: v }));
    /* Texto propio. El juego se come las teclas: mismo truco que el avatar de «Vos».
       Se guarda al apretar Enter o al salir del campo, no en cada letra. */
    const text = (label, max, get, put, ph) => {
      const inp = el('input', 'qm-inp');
      inp.type = 'text'; inp.maxLength = max; inp.placeholder = ph || ''; inp.spellcheck = false;
      inp.style.width = '150px';
      const save = () => { const v = inp.value.replace(/[\u0000-\u001f]/g, '').trim(); if (v !== String(get() || '')) put(v); };
      for (const ev of ['keydown', 'keyup', 'keypress']) inp.addEventListener(ev, (e) => {
        e.stopPropagation();
        if (ev !== 'keydown') return;
        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); return; }
        if (!e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const at = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
        const to = inp.selectionEnd == null ? at : inp.selectionEnd;
        if (e.key === 'Backspace') { const from = at === to ? Math.max(0, at - 1) : at; inp.value = inp.value.slice(0, from) + inp.value.slice(to); inp.setSelectionRange(from, from); }
        else if (e.key === 'Delete') { inp.value = inp.value.slice(0, at) + inp.value.slice(at === to ? at + 1 : to); inp.setSelectionRange(at, at); }
        else if (e.key.length === 1 && inp.value.length - (to - at) < max) { inp.value = inp.value.slice(0, at) + e.key + inp.value.slice(to); inp.setSelectionRange(at + 1, at + 1); }
      });
      let grabbedAt = 0;
      const grab = (e) => { e.stopPropagation(); grabbedAt = Date.now(); setTimeout(() => { try { inp.focus(); } catch (err) { /* sin foco */ } }, 0); };
      inp.addEventListener('mousedown', grab);
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      inp.addEventListener('click', grab);
      inp.addEventListener('blur', () => { if (Date.now() - grabbedAt < 300) { setTimeout(() => { try { inp.focus(); } catch (err) { /* sin foco */ } }, 0); return; } save(); });
      row(label, inp, () => { if (doc.activeElement !== inp) inp.value = String(get() || ''); });
    };
    toggle('Marcador estilo TV', () => sc().score !== false, (v) => setS({ score: v }));
    text('Nombre rojo', 20, () => sc().red, (v) => setS({ red: v }), 'Opcional');
    text('Nombre azul', 20, () => sc().blue, (v) => setS({ blue: v }), 'Opcional');
    toggle('Escudo en la esquina', () => sc().crest !== false, (v) => setS({ crest: v }));
    toggle('Pantalla de espera', () => sc().brb !== false, (v) => setS({ brb: v }));
    when = () => sc().brb !== false;
    text('Título', 40, () => sc().brbTitle || 'Ya vuelvo', (v) => setS({ brbTitle: v || 'Ya vuelvo' }), 'Ya vuelvo');
    text('Texto abajo', 60, () => sc().brbText, (v) => setS({ brbText: v }), 'Opcional');
    seg('Fondo', [['club', 'Club'], ['negro', 'Negro'], ['cancha', 'Cancha'], ['noche', 'Noche']], () => sc().brbBg || 'club', (v) => setS({ brbBg: v }));
    toggle('Escudo grande', () => sc().brbCrest !== false, (v) => setS({ brbCrest: v }));
    toggle('Mostrar la hora', () => !!sc().brbClock, (v) => setS({ brbClock: v }));
    when = null;
  }

  head('VOS');
  {
    // Avatar fijo: se escribe (hasta 2 caracteres, como HaxBall) y se pone al toque.
    const box = el('div', 'qm-av');
    const inp = el('input', 'qm-inp');
    inp.type = 'text';
    inp.maxLength = 8;
    inp.placeholder = '⚽';
    inp.spellcheck = false;
    const ok = el('button', 'qm-act', 'Poner');
    ok.type = 'button';
    ok.tabIndex = -1;
    const put = (raw) => {
      const face = haxball.clampAvatar(String(raw || '').trim());
      if (raw && !face) { notify('Ese avatar no entra: hasta 2 letras o un emoji', 'err'); return; }
      inp.value = face;
      quickSet({ avatar: { static: face, animated: false } }, 'Avatar fijo');
    };
    // Lo que escribís acá es tuyo: ni el juego ni los atajos lo agarran.
    for (const ev of ['keydown', 'keyup', 'keypress']) inp.addEventListener(ev, (e) => {
      e.stopPropagation();
      if (ev !== 'keydown') return;
      if (e.key === 'Enter') { e.preventDefault(); put(inp.value); inp.blur(); return; }
      // Si el juego ya frenó la tecla antes de llegar acá, se escribe a mano.
      if (!e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
      const to = inp.selectionEnd == null ? at : inp.selectionEnd;
      if (e.key === 'Backspace') {
        const from = at === to ? Math.max(0, at - 1) : at;
        inp.value = inp.value.slice(0, from) + inp.value.slice(to);
        inp.setSelectionRange(from, from);
      } else if (e.key === 'Delete') {
        inp.value = inp.value.slice(0, at) + inp.value.slice(at === to ? at + 1 : to);
        inp.setSelectionRange(at, at);
      } else if (e.key.length === 1 && inp.value.length - (to - at) < inp.maxLength) {
        inp.value = inp.value.slice(0, at) + e.key + inp.value.slice(to);
        inp.setSelectionRange(at + 1, at + 1);
      }
    });
    ok.addEventListener('click', () => put(inp.value));
    /* HaxBall le devuelve el foco al juego en cada clic: el campo se quedaba sin
       foco y no se podía escribir. Se agarra el foco a la fuerza y, si se lo
       sacan enseguida de haber tocado el campo, se lo vuelve a dar. */
    let grabbedAt = 0;
    const grab = (e) => { e.stopPropagation(); grabbedAt = Date.now(); setTimeout(() => { try { inp.focus(); } catch (err) { /* sin foco */ } }, 0); };
    inp.addEventListener('mousedown', grab);
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    inp.addEventListener('click', grab);
    inp.addEventListener('blur', () => { if (Date.now() - grabbedAt < 300) setTimeout(() => { try { inp.focus(); } catch (err) { /* sin foco */ } }, 0); });
    box.append(inp, ok);
    row('Avatar fijo', box, () => { if (doc.activeElement !== inp) inp.value = (cfg().avatar || {}).static || ''; });
    // Los de un toque.
    const QUICK_FACES = ['⚽', '🔥', '👑', '⭐', '😎', '🐐', '💀', 'TL', '10', '7'];
    const faces = el('div', 'qm-faces');
    const fbs = QUICK_FACES.map((f) => { const b = el('b', null, f); b.addEventListener('click', () => put(f)); faces.append(b); return [f, b]; });
    row('Rápidos', faces, () => { const cur = (cfg().avatar || {}).static || ''; for (const [f, b] of fbs) b.classList.toggle('on', f === cur); });
    when = () => haxball.graphemes((cfg().avatar || {}).frames || '').length >= 2;
    toggle('Avatar animado', () => !!(cfg().avatar || {}).animated, (v) => quickSet({ avatar: { animated: v } }, 'Avatar animado'));
    when = null;
  }

  head('PARTIDO');
  const rec = el('button', 'qm-act', 'Grabar');
  rec.type = 'button';
  rec.tabIndex = -1;
  rec.addEventListener('click', () => {
    if (!recBtn) noteRecButton(doc);
    if (recBtn) { recBtn.click(); setTimeout(() => safe(refreshQuickMenu), 80); }
  });
  toggle('Final del partido', () => cfg().pitch.matchSummary !== false, (v) => quickSet({ pitch: { matchSummary: v } }));
  toggle('Resumen completo al final', () => !!cfg().pitch.matchFull, (v) => quickSet({ pitch: { matchFull: v } }));
  toggle('Posesión en el marcador', () => cfg().pitch.possessionBar !== false, (v) => quickSet({ pitch: { possessionBar: v } }));
  row('Grabar partido', rec, () => {
    const on = !!(recBtn && recBtn.classList.contains('active'));
    rec.classList.toggle('on', on);
    rec.textContent = on ? 'Grabando' : 'Grabar';
    rec.disabled = !recBtn;
    rec.style.opacity = recBtn ? '' : '.45';
  });
  showQuickTab(qm.tab || 'VISTA');
  refreshQuickMenu();
}

/** Muestra un grupo: su pestaña marcada, sus tiras con los dibujos y lo elegido a la vista. */
function showQuickTab(t) {
  if (!qm || !qm.tabs) return;
  qm.tab = t;
  for (const x of qm.tabs) {
    const on = x.t === t;
    x.b.classList.toggle('on', on);
    x.pane.hidden = !on;
  }
  qm.panel.scrollTop = 0;
  if (!qm.open) return;
  for (const { pane, entry } of qm.strips || []) {
    if (!pane || pane.dataset.tab !== t) continue;
    // Los dibujos se hacen al mostrar la pestaña (las fotos de las pelotas pueden
    // haber llegado después) y la tira se centra en lo elegido.
    for (const [, b] of entry.items) if (b.__draw) b.__draw();
    const v = entry.get();
    const hit = entry.items.find(([k]) => k === v);
    if (hit) entry.st.scrollLeft = Math.max(0, hit[1].offsetLeft - entry.st.clientWidth / 2 + hit[1].offsetWidth / 2);
  }
}

function refreshQuickMenu() {
  if (!qm || !qm.open) return;
  for (const fn of qm.rows) safe(fn);
}

/* ------------------------------------------------------------------ *
 * Mapa chico
 * ------------------------------------------------------------------ *
 * Abajo a la derecha: la cancha entera con las fichas y la pelota. Se
 * dibuja 20 veces por segundo en un canvas chiquito (unos círculos), así que
 * el costo no se nota. Con la vertical se para; con el espejo se da vuelta,
 * igual que la cancha. Si una ficha o la pelota pasa por debajo, se vuelve
 * casi transparente para no tapar la jugada.
 *
 * Para saber qué hay debajo hace falta dónde cae cada ficha en pantalla: el
 * parche deja la transformación de la cancha en `__tvmView` (sólo mientras el
 * mapa está prendido, ver `__tvmWantView` en game-patch.js).
 */
const MINI_W = 220, MINI_MS = 50;
const MINI_STYLES = {
  grass: { frame: 'rgb(250,247,238)', field: '#4f8a45', line: 'rgba(255,255,255,.65)', pad: 6 },
  dark: { frame: 'rgb(19,37,74)', field: '#0e1a33', line: 'rgba(236,213,147,.55)', pad: 5 },
  lines: { frame: 'transparent', field: 'rgba(8,14,28,.35)', line: 'rgba(255,255,255,.8)', pad: 0 }
};
/** Lo que se eligió para el mapa, ya acotado (el panel también puede escribir la config). */
function miniOpts() {
  // Ojo: esto también corre antes de que llegue la config (state.config es null al cargar).
  const p = (state.config && state.config.pitch) || {};
  const clamp = (v, a, b, d) => { v = Number(v); return v >= a && v <= b ? v : d; };
  return {
    size: clamp(p.miniSize, 0.6, 1.6, 1),
    corner: ['br', 'bl', 'tl'].includes(p.miniCorner) ? p.miniCorner : 'br',
    opacity: clamp(p.miniOpacity, 0.3, 1, 1),
    style: MINI_STYLES[p.miniStyle] ? p.miniStyle : 'grass',
    fade: p.miniFade !== false,
    club: p.miniClub !== false,
    bigMe: !!p.miniBigMe,
    bigBall: !!p.miniBigBall
  };
}
const minimap = { on: false, el: null, cv: null, ctx: null, at: 0, faded: false, vert: false, mirror: false, w: 0, h: 0, box: null,
  bg: null, bgKey: '', sum: NaN, dpr: 1, fx: 0, o: null, optKey: '' };

/** Esquina, transparencia y estilo van en el estilo del recuadro: se ponen cuando cambian, no por dibujo. */
function applyMiniLook() {
  const el = minimap.el;
  if (!el) return;
  const o = minimap.o = miniOpts();
  const key = JSON.stringify(o);
  if (key === minimap.optKey) return;
  minimap.optKey = key;
  const st = MINI_STYLES[o.style];
  const s = el.style;
  s.left = s.right = s.top = s.bottom = '';
  if (o.corner === 'tl') { s.left = '14px'; s.top = '14px'; }
  else if (o.corner === 'bl') { s.left = '14px'; s.bottom = '14px'; }
  else { s.right = '14px'; s.bottom = '14px'; }
  s.setProperty('--o', String(o.opacity));
  s.background = st.frame;
  s.padding = `${st.pad}px`;
  s.boxShadow = o.style === 'lines' ? 'none' : '';
  if (!o.fade && minimap.faded) { minimap.faded = false; el.classList.remove('fade'); }
  minimap.box = null; minimap.sum = NaN; minimap.bgKey = '';
}
function syncMinimap() {
  const doc = gameDocument();
  const want = !!(state.config && state.config.pitch && state.config.pitch.minimap) && !!doc;
  minimap.on = want;
  if (doc && doc.defaultView && !want) { doc.defaultView.__tvmWantView = 0; doc.defaultView.__tvmView = null; }
  if (!want) { if (minimap.el) { minimap.el.remove(); minimap.el = null; minimap.bg = null; } return; }
  if (minimap.el && minimap.el.ownerDocument === doc && minimap.el.isConnected) { applyMiniLook(); return; }
  if (!doc.getElementById('tvm-mini-css')) {
    const st = doc.createElement('style');
    st.id = 'tvm-mini-css';
    st.textContent = `
      #tvm-mini { position: fixed; z-index: 2147482300; padding: 6px; border-radius: 14px; pointer-events: none; opacity: var(--o, 1);
        background: rgb(250,247,238); box-shadow: 0 6px 14px -8px rgba(0,0,0,.6); transition: opacity .15s ease; contain: layout paint; will-change: opacity; }
      #tvm-mini.fade { opacity: calc(var(--o, 1) * .2); }
      #tvm-mini canvas { display: block; border-radius: 8px; }`;
    (doc.head || doc.documentElement).append(st);
  }
  const el = doc.createElement('div');
  el.id = 'tvm-mini';
  el.hidden = true;
  const cv = doc.createElement('canvas');
  el.append(cv);
  doc.body.append(el);
  minimap.el = el; minimap.cv = cv; minimap.ctx = cv.getContext('2d'); minimap.w = 0; minimap.box = null; minimap.bg = null; minimap.bgKey = ''; minimap.optKey = '';
  applyMiniLook();
  const win = doc.defaultView;
  if (win && !win.__tvmMiniResize) { win.__tvmMiniResize = 1; win.addEventListener('resize', () => { minimap.box = null; }, { passive: true }); }
}

/*
 * La cancha del mapa (pasto, líneas, círculo) se pinta una sola vez en un
 * canvas aparte y se pega entera en cada dibujo: lo único que se dibuja de
 * nuevo son las fichas y la pelota.
 */
function minimapBackground(doc, W, H, b, vert) {
  const mo = minimap.o || (minimap.o = miniOpts());
  const sty = MINI_STYLES[mo.style];
  const key = `${W}x${H}|${b.halfW}|${b.halfH}|${vert ? 1 : 0}|${minimap.dpr}|${mo.style}`;
  if (minimap.bg && minimap.bgKey === key) return minimap.bg;
  const dpr = minimap.dpr;
  const cv = minimap.bg || doc.createElement('canvas');
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const c = cv.getContext('2d');
  const fx = minimap.fx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  c.fillStyle = sty.field;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = sty.line;
  c.lineWidth = 1.2;
  const hw = b.halfW * fx, hh = b.halfH * fx, cx = W / 2, cy = H / 2;
  c.beginPath();
  if (vert) { c.rect(cx - hh, cy - hw, hh * 2, hw * 2); c.moveTo(cx - hh, cy); c.lineTo(cx + hh, cy); }
  else { c.rect(cx - hw, cy - hh, hw * 2, hh * 2); c.moveTo(cx, cy - hh); c.lineTo(cx, cy + hh); }
  const rc = 75 * fx;
  c.moveTo(cx + rc, cy);
  c.arc(cx, cy, rc, 0, Math.PI * 2);
  c.stroke();
  minimap.bg = cv; minimap.bgKey = key;
  return cv;
}

/** ¿Es del club (verificado)? Para el puntito dorado del mapa. */
function isClubPeer(nick) {
  if (!nick) return false;
  const p = peers.get(nick);
  return !!(p && !p.self && (p.name || p.soc));
}

function minimapTick(f, room, match) {
  const now = Date.now();
  if (now - minimap.at < MINI_MS) return;
  minimap.at = now;
  if (!minimap.el || !minimap.el.isConnected) { syncMinimap(); if (!minimap.el) return; }
  const doc = minimap.el.ownerDocument;
  if (doc.hidden) return;
  const view = doc.defaultView;
  const b = pitchBounds(currentStadium) || matchGeom(currentStadium);
  const world = match[f.world];
  const discs = world && world[f.discs];
  if (!b || !(b.halfW > 0) || !(b.halfH > 0) || !discs) { if (!minimap.el.hidden) minimap.el.hidden = true; return; }
  const vert = !!(view && view.__tvmVertOn);
  const mirror = !!(view && view.__tvmMirror);
  const ratio = (b.halfH * 2 + 40) / (b.halfW * 2 + 40);
  const o = minimap.o || (minimap.o = miniOpts());
  const base = Math.round(MINI_W * o.size);
  const W = vert ? Math.round(base * ratio) : base;
  const H = vert ? base : Math.round(base * ratio);
  const dpr = Math.min(2, (view && view.devicePixelRatio) || 1);
  if (minimap.w !== W || minimap.h !== H || minimap.vert !== vert || minimap.mirror !== mirror || minimap.dpr !== dpr) {
    minimap.w = W; minimap.h = H; minimap.vert = vert; minimap.mirror = mirror; minimap.dpr = dpr;
    minimap.cv.width = Math.round(W * dpr); minimap.cv.height = Math.round(H * dpr);
    minimap.cv.style.width = `${W}px`; minimap.cv.style.height = `${H}px`;
    minimap.box = null; minimap.sum = NaN;
  }
  minimap.fx = (W - 8) / ((vert ? b.halfH : b.halfW) * 2 + 40);
  const bk = b.halfW * 10007 + b.halfH;
  if (bk !== minimap.bk) { minimap.bk = bk; minimap.sum = NaN; }
  if (minimap.el.hidden) { minimap.el.hidden = false; minimap.box = null; }

  const players = room[f.players] || [];
  const ball = discs[0] && discs[0][f.pos];
  // ¿Se movió algo? Con la partida en pausa (o todos quietos) no se redibuja.
  let sum = ball ? ball.x * 1.3 + ball.y * 2.7 : 0;
  for (let i = 0; i < players.length; i++) {
    const d = players[i] && players[i][f.disc];
    const at = d && d[f.pos];
    if (at) sum += (at.x + i * 7.1) * (i + 3.3) + at.y * (i + 1.7);
  }
  // Con «transparente al pasar» apagado no hace falta saber dónde cae nada en pantalla.
  const T = o.fade && view ? view.__tvmView : null;
  // La posición de la cancha en pantalla se pide para el próximo cuadro (una vez, no todos).
  if (view && o.fade) view.__tvmWantView = 1;
  // El mismo giro que la cancha en la vertical: rojo −90°, azul +90° (cada uno ataca para arriba).
  // Si cambia (te pasaste de equipo), se redibuja aunque nadie se haya movido.
  const rs = view && view.__tvmRot > 0 ? 1 : -1;
  if (rs !== minimap.rs) { minimap.rs = rs; minimap.sum = NaN; }
  const moved = sum !== minimap.sum;
  minimap.sum = sum;

  const fx = minimap.fx, cx = W / 2, cy = H / 2;
  const sgn = mirror ? -1 : 1;
  const c = minimap.ctx;
  if (moved) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.drawImage(minimapBackground(doc, W, H, b, vert), 0, 0, W, H);
  }

  // Fichas: un solo trazo por equipo (tres llamadas de dibujo en vez de una por ficha).
  const me = myNick();
  let meX = NaN, meY = 0, under = false, clubN = 0;
  const clubXY = minimap.clubXY || (minimap.clubXY = new Float32Array(64));
  if (!minimap.box) {
    const r = minimap.el.getBoundingClientRect();
    minimap.box = { l: r.left - 12, t: r.top - 12, r: r.right + 12, bo: r.bottom + 12 };
  }
  const bx = minimap.box;
  const gcv = view && view.__tvmViewCv;
  const sc = gcv && gcv.width ? (gcv.clientWidth || gcv.width) / gcv.width : 1;
  const hit = (x, y) => {
    if (!T || under) return;
    const sx = (T.a * x + T.c * y + T.e) * sc, sy = (T.b * x + T.d * y + T.f) * sc;
    if (sx > bx.l && sx < bx.r && sy > bx.t && sy < bx.bo) under = true;
  };
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    if (moved) c.beginPath();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const d = p && p[f.disc];
      const at = d && d[f.pos];
      if (!at) continue;
      const t = p[f.team];
      const side = t ? canonicalTeam(String(t[f.name] || '')) : '';
      const k = side === 'Red' ? 0 : side === 'Blue' ? 1 : 2;
      if (k !== pass) continue;
      if (moved) {
        const px = sgn * at.x, py = at.y;
        const mx = cx + (vert ? -rs * py : px) * fx, my = cy + (vert ? rs * px : py) * fx;
        const nick = p[f.name];
        const mine = !!me && nick === me;
        const r = mine && o.bigMe ? 6 : 4;
        c.moveTo(mx + r, my);
        c.arc(mx, my, r, 0, Math.PI * 2);
        any = true;
        if (mine) { meX = mx; meY = my; }
        else if (o.club && clubN < 32 && isClubPeer(nick)) { clubXY[clubN * 2] = mx; clubXY[clubN * 2 + 1] = my; clubN++; }
      }
      hit(at.x, at.y);
    }
    if (any) {
      c.fillStyle = pass === 0 ? '#e56b6b' : pass === 1 ? '#5689e5' : '#cccccc';
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = '#13254a';
      c.stroke();
    }
  }
  if (moved) {
    if (clubN) {
      c.beginPath();
      for (let i = 0; i < clubN; i++) { const x = clubXY[i * 2], y = clubXY[i * 2 + 1]; c.moveTo(x + 1.7, y); c.arc(x, y, 1.7, 0, Math.PI * 2); }
      c.fillStyle = '#ecd593';
      c.fill();
    }
    if (meX === meX) {
      const rr = o.bigMe ? 9 : 6.5;
      c.beginPath(); c.arc(meX, meY, rr, 0, Math.PI * 2); c.strokeStyle = '#ecd593'; c.lineWidth = o.bigMe ? 2.4 : 1.8; c.stroke();
    }
    if (ball) {
      const px = sgn * ball.x, py = ball.y;
      const mx = cx + (vert ? -rs * py : px) * fx, my = cy + (vert ? rs * px : py) * fx;
      const br = o.bigBall ? 3.8 : 2.6;
      if (o.bigBall) { c.beginPath(); c.arc(mx, my, br + 2.6, 0, Math.PI * 2); c.strokeStyle = '#ffd84a'; c.lineWidth = 2; c.stroke(); }
      c.beginPath(); c.arc(mx, my, br, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#000'; c.stroke();
    }
  }
  if (ball) hit(ball.x, ball.y);
  if (under !== minimap.faded) { minimap.faded = under; minimap.el.classList.toggle('fade', under); }
}

/* ------------------------------------------------------------------ *
 * Reproducción de replays
 * ------------------------------------------------------------------ *
 * HaxBall trae su propio reproductor: el botón "Replays" de la lista de salas
 * es un <label class="file-btn"> con un <input type="file" accept=".hbr2">.
 * Le pasamos el archivo por código y el juego hace el resto.
 */
async function playReplay({ name, base64 }) {
  const doc = gameDocument();
  if (!doc) {
    notify('El juego todavía no cargó', 'err');
    return;
  }
  // Los goles del carrete son de la grabación que se está por cerrar.
  safe(stopReel);

  const input = await waitForReplayInput(doc);
  if (!input) {
    notify('Salí de la sala para ver un replay', 'err');
    return;
  }

  try {
    const view = doc.defaultView;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const transfer = new view.DataTransfer();
    transfer.items.add(new view.File([bytes], name, { type: 'application/octet-stream' }));
    input.files = transfer.files;
    input.dispatchEvent(new view.Event('change', { bubbles: true }));

    // El aviso de "reproduciendo" lo muestra la interfaz del cliente: si lo
    // mandáramos también desde acá, el usuario vería dos carteles.
    log('info', `Replay abierto: ${name}`, 'replay');
  } catch (err) {
    notify('No se pudo abrir el replay', 'err');
    log('error', `No se pudo abrir el replay: ${err.message}`, 'replay');
  }
}

/**
 * El reproductor sólo existe en la lista de salas. Si el juego quedó en la
 * pantalla de nickname le damos Ok y esperamos, en vez de mandar al usuario
 * a hacerlo a mano.
 */
function waitForReplayInput(doc) {
  return waitFor(doc, 'input[data-hook="replayfile"]');
}

/* ------------------------------------------------------------------ *
 * Velocidades del reproductor
 * ------------------------------------------------------------------ *
 * HaxBall ya trae `-` y `+` al lado del `1x`, sólo que su lista llegaba hasta
 * 3x. El parche del bundle la agranda hasta 16x y publica un control en
 * `window.__tvmReplay` para poder saltar a una velocidad exacta; acá se agregan
 * los botones directos que usan ese control.
 *
 * Esto acelera la SIMULACIÓN entera —físicas, chat, marcador—, no el dibujo: por
 * eso el resumen del partido se sigue armando bien a 8x. Para el resumen de la
 * grabación entera no se usa la velocidad: se la simula aparte y sin dibujarla,
 * ver `analyzeReplay`.
 */
const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
/* Íconos de la barra del replay (trazos simples, se pintan con el color del texto). */
const RP_ICON = {
  prevGoal: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  nextGoal: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  back5: '<svg viewBox="0 0 24 24"><path d="M11 7l-5 5 5 5M18 7l-5 5 5 5"/></svg>',
  fwd5: '<svg viewBox="0 0 24 24"><path d="M13 7l5 5-5 5M6 7l5 5-5 5"/></svg>',
  stats: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>',
  board: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>'
};

async function watchReplayView(doc) {
  const controls = await waitFor(doc, '.replay-controls-view');
  if (!controls || controls.dataset.tvmSpeed) return;

  const view = doc.defaultView;
  if (!view.__tvmReplay) {
    // Sin parche no hay a qué pedirle la velocidad, y unos botones que no hacen
    // nada son peor que no tenerlos.
    log('warn', 'el parche del reproductor no entró: quedan las velocidades de HaxBall', 'replay');
    return;
  }
  controls.dataset.tvmSpeed = '1';

  // Ordenar la barra: los dos primeros botones son reiniciar y play; el «1x» de
  // HaxBall con su - y + se esconde (las velocidades directas ya lo cubren).
  const own = [...controls.children].filter((el) => el.tagName === 'BUTTON');
  if (own[0]) own[0].classList.add('tvm-restart');
  if (own[1]) own[1].classList.add('tvm-play');
  const spd = controls.querySelector('[data-hook="spd"]');
  if (spd) spd.classList.add('tvm-dup');
  for (const el of own) if (/^[-+−]$/.test((el.textContent || '').trim())) el.classList.add('tvm-dup');
  // Lo que queda de HaxBall (el botón de salir) va al final, en rojo suave.
  for (const el of own.slice(2)) if (!el.classList.contains('tvm-dup')) el.classList.add('tvm-leave');

  // El chat se corre lo que mide la barra para no quedar tapado (ver el CSS), y
  // la barra se sube lo que haga falta si el contenedor de HaxBall la corre y el
  // borde de la pantalla la corta: se mide dónde quedó y se compensa.
  const root = doc.documentElement;
  let lastReserve = -1;
  const syncHeight = () => {
    // Cada replay trae su barra nueva: la de uno anterior ya no mide nada.
    if (!controls.isConnected) return;
    try {
      root.style.setProperty('--tvm-replay-h', `${controls.offsetHeight}px`);
      root.style.setProperty('--tvm-dy', '0px');
      const gap = view.innerHeight - controls.getBoundingClientRect().bottom;
      const dy = Math.round(14 - gap);
      root.style.setProperty('--tvm-dy', `${dy}px`);
      // Lo que se le reserva a la cancha: la barra, su margen y un respiro.
      const reserve = controls.offsetHeight + 14 + Math.max(0, dy) + 8;
      if (reserve !== lastReserve) {
        lastReserve = reserve;
        root.style.setProperty('--tvm-reserve', `${reserve}px`);
        // (La barra ya no le quita alto a la cancha —flota—, así que no hace
        // falta avisarle al juego: cada aviso le hacía rearmar el lienzo.)
      }
    } catch (_) { /* sin medidas */ }
  };
  if (view.ResizeObserver) new view.ResizeObserver(syncHeight).observe(controls);
  view.addEventListener('resize', syncHeight);
  view.setTimeout(syncHeight, 400);
  syncHeight();

  /*
   * Espacio pausa y reanuda la replay. Es el botón de play de HaxBall, así que
   * pausa y reanuda exactamente igual que hacerle clic. Sólo cuando hay una
   * replay en pantalla y no se está escribiendo en un campo. Se corta también el
   * keyup: si el foco quedó en un botón, el Espacio lo activaría una vez más.
   */
  const playBtn = () => (controls.isConnected ? controls.querySelector('.tvm-play') : null);
  const spaceOk = (e) => {
    if (e.code !== 'Space' && e.key !== ' ') return false;
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return false;
    const a = doc.activeElement;
    const tag = a && a.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (a && a.isContentEditable)) return false;
    return !!playBtn();
  };
  doc.addEventListener('keydown', (e) => {
    if (!spaceOk(e)) return;
    e.preventDefault();
    e.stopPropagation();
    playBtn().click();
  }, true);
  doc.addEventListener('keyup', (e) => {
    if ((e.code === 'Space' || e.key === ' ') && playBtn()) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  const bar = doc.createElement('div');
  bar.className = 'tvm-speeds';

  for (const speed of REPLAY_SPEEDS) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = `${speed}x`;
    button.dataset.tvmSpeed = String(speed);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      try {
        view.__tvmReplay.set(speed);
      } catch (err) {
        log('error', `no se pudo cambiar la velocidad: ${err.message}`, 'replay');
      }
    });
    bar.append(button);
  }

  const stats = doc.createElement('button');
  stats.type = 'button';
  stats.className = 'tvm-stats-btn';
  stats.innerHTML = RP_ICON.stats;
  stats.title = 'Resumen de toda la grabación';
  // Acá el resumen es de la grabación ENTERA, no de lo que se vio hasta ahora:
  // el análisis simula lo que falta sin reproducirlo. Ver `analyzeReplay`.
  stats.addEventListener('click', (event) => {
    event.preventDefault();
    ipcRenderer.send('game:toggle-stats', { analyze: true });
  });

  /*
   * ◀⚽ / ⚽▶: al gol anterior o al siguiente.
   *
   * La lista de goles sale de `analyzeReplay` (simula la grabación sin
   * dibujarla) y se hace UNA sola vez por grabación, recién cuando se aprieta
   * el primer botón: abrir un replay no cuesta nada. Después cada clic es un
   * salto, que usa el mismo `seekReplay` que el carrete.
   */
  const goalBar = doc.createElement('div');
  goalBar.className = 'tvm-speeds tvm-goalnav';
  for (const dir of [-1, 1]) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.innerHTML = dir < 0 ? `${RP_ICON.prevGoal}Gol` : `Gol${RP_ICON.nextGoal}`;
    b.title = dir < 0 ? 'Ir al gol anterior' : 'Ir al gol siguiente';
    b.addEventListener('click', (event) => {
      event.preventDefault();
      safe(jumpToGoal, dir);
    });
    goalBar.append(b);
  }

  // ⏪ 5s / 5s ⏩: saltos cortos para ver una jugada otra vez.
  const skipBar = doc.createElement('div');
  skipBar.className = 'tvm-speeds tvm-skipnav';
  for (const sec of [-5, 5]) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.innerHTML = sec < 0 ? `${RP_ICON.back5}5s` : `5s${RP_ICON.fwd5}`;
    b.title = sec < 0 ? 'Retroceder 5 segundos' : 'Adelantar 5 segundos';
    b.addEventListener('click', (event) => {
      event.preventDefault();
      safe(skipReplay, sec);
    });
    skipBar.append(b);
  }

  // La pizarra táctica: congela la cancha y deja dibujar encima.
  const boardBtn = doc.createElement('button');
  boardBtn.type = 'button';
  boardBtn.className = 'tvm-board-btn';
  boardBtn.innerHTML = RP_ICON.board;
  boardBtn.title = 'Dibujar jugadas sobre la cancha (P)';
  boardBtn.addEventListener('click', (event) => {
    event.preventDefault();
    safe(toggleBoard);
  });

  // Antes del cronómetro: los botones de velocidad quedan todos juntos y la
  // barra de tiempo no se corre de lugar.
  const time = controls.querySelector('[data-hook="time"]');
  // Saltos en una sola pieza: ◀ Gol | −5 s | +5 s | Gol ▶.
  const jump = doc.createElement('div');
  jump.className = 'tvm-seg tvm-jump';
  // (Se toman antes de mover: `append` saca cada botón de su barra al moverlo.)
  const [goalPrev, goalNext] = [...goalBar.children];
  const [skipBack, skipFwd] = [...skipBar.children];
  jump.append(goalPrev, skipBack, skipFwd, goalNext);
  // Velocidad: una perilla «1x ▴» que despliega las seis.
  const spdWrap = doc.createElement('div');
  spdWrap.className = 'tvm-spd';
  const spdBtn = doc.createElement('button');
  spdBtn.type = 'button';
  spdBtn.className = 'tvm-spdbtn';
  spdBtn.title = 'Velocidad';
  spdBtn.addEventListener('click', (event) => { event.preventDefault(); spdWrap.classList.toggle('is-open'); });
  bar.classList.add('tvm-spdmenu');
  bar.addEventListener('click', () => spdWrap.classList.remove('is-open'));
  doc.addEventListener('pointerdown', (event) => { if (!spdWrap.contains(event.target)) spdWrap.classList.remove('is-open'); }, true);
  spdWrap.append(spdBtn, bar);
  // Resumen y Pizarra en otra pieza.
  const tools = doc.createElement('div');
  tools.className = 'tvm-seg tvm-tools';
  tools.append(stats, boardBtn);
  controls.insertBefore(jump, time);
  controls.insertBefore(spdWrap, time);
  controls.insertBefore(tools, time);

  // La tecla P abre y cierra la pizarra.
  doc.addEventListener('keydown', (event) => {
    // Sólo con ESTE replay en pantalla: si no, cada replay visto sumaba otra
    // tecla P (dos replays = abre y cierra a la vez) y en un partido la P abría
    // la pizarra.
    if (!controls.isConnected) return;
    const tag = event.target && event.target.tagName;
    if (event.key && event.key.toLowerCase() === 'p' && !event.ctrlKey && !event.metaKey && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      safe(toggleBoard);
    }
  }, true);
  // Al salir del flujo, la cancha gana el alto de la barra: se le avisa para que se redibuje.
  setTimeout(() => { try { view.dispatchEvent(new view.Event('resize')); } catch (_) { /* sin resize */ } }, 60);

  const paint = () => {
    const current = view.__tvmReplay && view.__tvmReplay.speed;
    for (const button of bar.children) {
      button.classList.toggle('is-on', Number(button.dataset.tvmSpeed) === Number(current));
    }
    spdBtn.innerHTML = `${Number(current) || 1}x${RP_ICON.chev}`;
  };

  // Se esconde sola: 2,5 s sin mover el mouse mientras se reproduce. Pausada,
  // con el mouse encima o con la velocidad desplegada, queda a la vista.
  let idleT = 0;
  let lastWake = 0;
  const wake = () => {
    if (!controls.isConnected) return;
    // Mover el mouse dispara esto cientos de veces: con una vez cada 200 ms alcanza.
    const now = Date.now();
    if (now - lastWake < 200 && !controls.classList.contains('tvm-idle')) return;
    lastWake = now;
    controls.classList.remove('tvm-idle');
    view.clearTimeout(idleT);
    idleT = view.setTimeout(() => {
      if (!controls.isConnected) return;
      const playing = !!(view.__tvmReplay && view.__tvmReplay.playing);
      if (!playing || controls.matches(':hover') || spdWrap.classList.contains('is-open')) return wake();
      controls.classList.add('tvm-idle');
    }, 2500);
  };
  doc.addEventListener('pointermove', wake, true);
  doc.addEventListener('keydown', wake, true);
  wake();

  // El `+`/`-` de HaxBall también cambia la velocidad, así que se repinta con
  // cualquier click de la barra —el nuestro incluido— en vez de sondear.
  controls.addEventListener('click', () => setTimeout(paint, 0), true);

  /*
   * Tocar los controles corta el carrete de goles.
   *
   * Es la señal más clara de "me lo llevo yo": si el usuario pausa, cambia la
   * velocidad o arrastra la barra y el carrete siguiera saltando al gol
   * siguiente, la grabación se le movería sola de las manos. La cruz del
   * cartelito no cuenta, que vive fuera de esta barra y ya corta por su lado.
   */
  controls.addEventListener('pointerdown', () => safe(stopReel), true);

  paint();
}


/* ------------------------------------------------------------------ *
 * Pizarra táctica
 * ------------------------------------------------------------------ *
 * Sobre una replay: se toma una foto de la cancha tal como está en ese
 * momento y se dibuja encima. Como trabaja con la foto, no depende de
 * pausar el reproductor ni de cómo esté hecho el de HaxBall.
 *
 * Herramientas: lápiz, flecha y zona. Atajos: P abre y cierra, Esc cierra,
 * Ctrl+Z deshace. Se puede guardar como imagen o copiar para pegarla en un
 * chat. Todo corre sólo mientras está abierta.
 */
const boardState = { open: false, root: null };
const BOARD_COLORS = ['#ff5a5f', '#4dabff', '#ffffff', '#ffd23f', '#3ddc97'];

function toggleBoard() {
  if (!boardState.open) { try { ipcRenderer.send('diag:use', 'Pizarra'); } catch (e) { /* sin datos */ } }
  if (boardState.open) return closeBoard();
  const doc = gameDocument();
  if (!doc) return;
  const game = [...doc.querySelectorAll('canvas')].sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
  if (!game) return notify('No encontré la cancha para dibujar', 'err');
  // Con la pizarra abierta el replay se pausa (si no, sigue sonando de fondo).
  boardState.paused = false;
  const rp = doc.defaultView && doc.defaultView.__tvmReplay;
  const play = doc.querySelector('.replay-controls-view .tvm-play');
  if (rp && rp.playing && play) { play.click(); boardState.paused = true; }
  openBoard(doc, game);
}

function closeBoard() {
  // Si la pizarra pausó el replay, al cerrarla sigue desde donde estaba.
  if (boardState.paused) {
    boardState.paused = false;
    const d = gameDocument();
    const play = d && d.querySelector('.replay-controls-view .tvm-play');
    if (play) play.click();
  }
  if (boardState.root) boardState.root.forEach((el) => el.remove());
  boardState.root = null;
  boardState.open = false;
  const btn = gameDocument() && gameDocument().querySelector('.tvm-board-btn');
  if (btn) btn.classList.remove('is-on');
}

function openBoard(doc, game) {
  const view = doc.defaultView;
  const W = view.innerWidth;
  const H = view.innerHeight;
  const dpr = Math.min(2, view.devicePixelRatio || 1);

  // La cancha se estira para llenar el alto y el ancho sin deformarse.
  const canvas = doc.createElement('canvas');
  canvas.className = 'tvm-board';
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const rect = game.getBoundingClientRect();
  let frozen = null;
  try {
    frozen = doc.createElement('canvas');
    frozen.width = game.width;
    frozen.height = game.height;
    frozen.getContext('2d').drawImage(game, 0, 0);
  } catch (_) { frozen = null; }

  const shapes = [];
  let tool = 'pen';
  let color = BOARD_COLORS[0];
  let size = 4;
  let cur = null;

  const paint = () => {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (frozen) ctx.drawImage(frozen, rect.left, rect.top, rect.width, rect.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of cur ? [...shapes, cur] : shapes) drawShape(ctx, s);
  };

  const pos = (e) => ({ x: e.clientX, y: e.clientY });
  // Goma: borra el dibujo que está debajo del mouse (el de más arriba primero).
  let erasing = false;
  const eraseAt = (p) => {
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (boardHit(ctx, shapes[i], p)) { shapes.splice(i, 1); paint(); return; }
    }
  };
  // Texto: aparece un campo donde hiciste clic; Enter lo deja, Esc lo cancela.
  let typing = null;
  const commitText = () => {
    if (!typing) return;
    const { input, at, col, sz } = typing;
    typing = null;
    const text = input.value.trim();
    input.remove();
    if (text) shapes.push({ tool: 'text', color: col, size: sz, text, a: at, b: at, pts: [at] });
    paint();
  };
  const placeText = (at) => {
    commitText();
    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'tvm-boardtext';
    input.maxLength = 60;
    input.placeholder = 'Escribí y Enter';
    input.style.left = `${at.x}px`;
    input.style.top = `${at.y}px`;
    input.style.color = color;
    input.style.fontSize = `${boardFont(size)}px`;
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commitText(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); input.value = ''; commitText(); }
    });
    input.addEventListener('blur', () => setTimeout(commitText, 0));
    doc.body.append(input);
    boardState.root.push(input);
    typing = { input, at, col: color, sz: size };
    setTimeout(() => input.focus(), 0);
  };
  canvas.addEventListener('pointerdown', (e) => {
    const a = pos(e);
    if (tool === 'text') { e.preventDefault(); placeText(a); return; }
    commitText();
    canvas.setPointerCapture(e.pointerId);
    if (tool === 'eraser') { erasing = true; eraseAt(a); return; }
    cur = { tool, color, size, pts: [a], a, b: a };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (erasing) { eraseAt(pos(e)); return; }
    if (!cur) return;
    const b = pos(e);
    if (cur.tool === 'pen') cur.pts.push(b);
    cur.b = b;
    paint();
  });
  const end = () => {
    erasing = false;
    if (!cur) return;
    const moved = Math.hypot(cur.b.x - cur.a.x, cur.b.y - cur.a.y) > 3 || cur.pts.length > 2;
    if (moved) shapes.push(cur);
    cur = null;
    paint();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  // Las barras: herramientas en columna a la izquierda, color y grosor arriba
  // al medio, y las acciones arriba a la derecha.
  const mkBar = (cls) => { const el = doc.createElement('div'); el.className = `tvm-boardbar ${cls}`; return el; };
  const toolBar = mkBar('tvm-bb-tools');
  const bar = mkBar('tvm-bb-style');
  const actBar = mkBar('tvm-bb-acts');
  const group = (parent = bar) => { const g = doc.createElement('div'); g.className = 'grp'; parent.append(g); return g; };
  const mk = (parent, label, title, fn, cls = '') => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.innerHTML = label;
    b.title = title;
    if (cls) b.className = cls;
    b.addEventListener('click', (e) => { e.preventDefault(); fn(b); });
    parent.append(b);
    return b;
  };

  const tools = group(toolBar);
  const toolBtns = {};
  const CURSORS = { text: 'text', eraser: 'cell' };
  for (const [id, title] of [
    ['pen', 'Lápiz: dibujo libre'],
    ['arrow', 'Flecha: arrastrá de un punto a otro'],
    ['pass', 'Pase: flecha punteada'],
    ['zone', 'Zona: marcá un sector'],
    ['text', 'Texto: hacé clic donde va'],
    ['eraser', 'Goma: borrá un dibujo']
  ]) {
    toolBtns[id] = mk(tools, BOARD_ICON[id], title, () => {
      commitText();
      tool = id;
      canvas.style.cursor = CURSORS[id] || 'crosshair';
      for (const k in toolBtns) toolBtns[k].classList.toggle('is-on', k === id);
    });
  }
  toolBtns.pen.classList.add('is-on');

  const colors = group();
  const swBtns = [];
  for (const c of BOARD_COLORS) {
    const b = mk(colors, '', 'Color', () => {
      color = c;
      swBtns.forEach((x) => x.classList.toggle('is-on', x === b));
    }, 'sw');
    const dot = doc.createElement('i');
    dot.style.background = c;
    b.append(dot);
    swBtns.push(b);
  }
  swBtns[0].classList.add('is-on');

  const sizes = group();
  const sizeBtns = [];
  for (const [n, label] of [[3, 'Fino'], [6, 'Medio'], [10, 'Grueso']]) {
    const b = mk(sizes, label, 'Grosor', () => {
      size = n;
      sizeBtns.forEach((x) => x.classList.toggle('is-on', x === b));
    });
    sizeBtns.push(b);
  }
  sizeBtns[0].classList.add('is-on');
  size = 3;

  const acts = group(actBar);
  mk(acts, BOARD_ICON.undo, 'Deshacer (Ctrl+Z)', () => { shapes.pop(); paint(); });
  mk(acts, BOARD_ICON.trash, 'Borrar todo', () => { shapes.length = 0; paint(); });

  const out = group(actBar);
  const png = () => new Promise((resolve) => canvas.toBlob((b) => {
    const r = new view.FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(b);
  }, 'image/png'));
  mk(out, BOARD_ICON.copy, 'Copiar la imagen para pegarla en un chat', async () => ipcRenderer.send('game:board-image', { mode: 'copy', url: await png() }));
  mk(out, `${BOARD_ICON.save}Guardar`, 'Guardar como imagen', async () => ipcRenderer.send('game:board-image', { mode: 'save', url: await png() }), 'cta');
  mk(out, BOARD_ICON.close, 'Cerrar (Esc)', closeBoard);

  const onKey = (e) => {
    if (typing) return;
    if (e.key === 'Escape') { e.preventDefault(); closeBoard(); doc.removeEventListener('keydown', onKey, true); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); shapes.pop(); paint(); }
  };
  doc.addEventListener('keydown', onKey, true);

  doc.body.append(canvas, toolBar, bar, actBar);
  boardState.root = [canvas, toolBar, bar, actBar];
  boardState.open = true;
  const btn = doc.querySelector('.tvm-board-btn');
  if (btn) btn.classList.add('is-on');
  paint();
}

const BOARD_ICON = (() => {
  const i = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  return {
    pen: i('M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4'),
    arrow: i('M6 18 18 6M9 6h9v9'),
    pass: i('M5 19l2-2M10 14l2-2M15 9l3-3M11 6h7v7'),
    zone: i('M12 4a8 8 0 0 1 0 16a8 8 0 0 1 0-16'),
    text: i('M5 6V4.5h14V6M12 4.5v15M9 19.5h6'),
    eraser: i('M8 20h11M5.5 13.5l7-7a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L12 19H8.5l-3-3a1.8 1.8 0 0 1 0-2.5zM10 9l5 5'),
    undo: i('M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'),
    trash: i('M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3'),
    copy: i('M9 9h10v10H9zM5 15V5h10'),
    save: i('M12 4v11M7 10l5 5 5-5M5 20h14'),
    close: i('M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6')
  };
})();
const boardFont = (size) => 14 + size * 2;

/** ¿El punto `p` toca el dibujo `s`? (para la goma). */
function boardHit(ctx, s, p) {
  const tol = 10 + (s.size || 3);
  const segDist = (a, b) => {
    const dx = b.x - a.x; const dy = b.y - a.y;
    const L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  if (s.tool === 'pen') {
    for (let i = 1; i < s.pts.length; i++) if (segDist(s.pts[i - 1], s.pts[i]) < tol) return true;
    return s.pts.length === 1 && Math.hypot(p.x - s.pts[0].x, p.y - s.pts[0].y) < tol;
  }
  if (s.tool === 'arrow' || s.tool === 'pass') return segDist(s.a, s.b) < tol;
  if (s.tool === 'zone') {
    const cx = (s.a.x + s.b.x) / 2; const cy = (s.a.y + s.b.y) / 2;
    const rx = Math.max(1, Math.abs(s.b.x - s.a.x) / 2); const ry = Math.max(1, Math.abs(s.b.y - s.a.y) / 2);
    return ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1.15;
  }
  if (s.tool === 'text') {
    ctx.font = `800 ${boardFont(s.size)}px system-ui, sans-serif`;
    const w = ctx.measureText(s.text).width;
    const h = boardFont(s.size);
    return p.x >= s.a.x - 4 && p.x <= s.a.x + w + 4 && Math.abs(p.y - s.a.y) <= h / 2 + 4;
  }
  return false;
}

function drawShape(ctx, s) {
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.shadowColor = 'rgba(0,0,0,.6)';
  ctx.shadowBlur = 4;
  if (s.tool === 'pen') {
    ctx.beginPath();
    s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  } else if (s.tool === 'text') {
    ctx.font = `800 ${boardFont(s.size)}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(s.text, s.a.x, s.a.y);
  } else if (s.tool === 'arrow' || s.tool === 'pass') {
    const { a, b } = s;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const head = 10 + s.size * 2.2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x - Math.cos(ang) * head * 0.6, b.y - Math.sin(ang) * head * 0.6);
    if (s.tool === 'pass') ctx.setLineDash([s.size * 3 + 6, s.size * 2 + 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45));
    ctx.lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  } else if (s.tool === 'zone') {
    const cx = (s.a.x + s.b.x) / 2;
    const cy = (s.a.y + s.b.y) / 2;
    const rx = Math.abs(s.b.x - s.a.x) / 2;
    const ry = Math.abs(s.b.y - s.a.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.setLineDash([10, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.shadowBlur = 0;
}

/** Espera a que aparezca un selector, pasando la pantalla de nickname si estorba. */
function waitFor(doc, selector, timeout = 8000) {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeout;
    const tick = () => {
      const found = doc.querySelector(selector);
      if (found) return resolve(found);
      doc.querySelector('.choose-nickname-view [data-hook="ok"]')?.click();
      if (Date.now() > deadline) return resolve(null);
      setTimeout(tick, 250);
    };
    tick();
  });
}

/* ------------------------------------------------------------------ *
 * Crear sala
 * ------------------------------------------------------------------ *
 * Llenamos el formulario propio de HaxBall desde la interfaz del cliente.
 * Si HaxBall pide su verificación anti-bot ("Only humans"), no se toca: se
 * muestra tal cual y la resuelve el usuario.
 */
async function createRoom({ name, password, maxPlayers, listed }) {
  const doc = gameDocument();
  if (!doc) {
    notify('El juego todavía no cargó', 'err');
    return;
  }

  const button = await waitFor(doc, '.roomlist-view [data-hook="create"]');
  if (!button) {
    notify('Salí de la sala para crear otra', 'err');
    return;
  }
  button.click();

  const dialog = await waitFor(doc, '.dialog [data-hook="max-pl"]', 5000);
  if (!dialog) {
    notify('No apareció el formulario de sala', 'err');
    return;
  }

  const view = doc.defaultView;
  const box = doc.querySelector('.dialog');

  setInputValue(view, box.querySelector('[data-hook="name"]'), name);
  setInputValue(view, box.querySelector('[data-hook="pass"]'), password || '');

  const max = box.querySelector('[data-hook="max-pl"]');
  if (max) {
    max.value = String(maxPlayers);
    max.dispatchEvent(new view.Event('change', { bubbles: true }));
  }

  const visibility = box.querySelector('[data-hook="unlisted"]');
  if (visibility) setListed(visibility, !!listed);

  await new Promise((r) => setTimeout(r, 250));
  box.querySelector('[data-hook="create"]')?.click();
  log('info', `Creando sala: ${name}`, 'sala');
}

/**
 * Si la sala va a aparecer en la lista pública, según el botón de HaxBall.
 *
 * El estado no está en ninguna clase ni atributo: el único lugar donde vive es
 * el texto del botón, que en el bundle se arma así —
 *
 *     Yj(a){ this.fn=a; this.en.textContent="Show in room list: "+(a?"No":"Yes") }
 *
 * y que el parche traduce a «Aparecer en la lista: » + «Sí»/«No». Por eso hay
 * que entender los dos idiomas: el juego puede venir sin traducir si el parche
 * del bundle no entró.
 *
 * Se mira SÓLO lo que va después de los dos puntos, y por la primera letra.
 * Antes esto era un `/:\s*(yes|s[íi])\b/i` y con el juego en español no
 * matcheaba nunca: `\b` se calcula con `[A-Za-z0-9_]`, así que después de la
 * «í» de «Sí» no hay borde de palabra. El cliente creía siempre que la sala
 * estaba oculta y la opción salía justo al revés de lo que se había pedido.
 *
 * @returns {boolean|null} `null` si el texto no se reconoce
 */
function readListed(button) {
  const text = button.textContent || '';
  const at = text.lastIndexOf(':');
  const value = (at < 0 ? '' : text.slice(at + 1)).trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith('s') || value.startsWith('y')) return true; // Sí · Si · Yes
  if (value.startsWith('n')) return false;                         // No
  return null;
}

/**
 * Deja el botón en el estado pedido.
 *
 * Después del clic se vuelve a leer y, si no quedó como se pidió, se deshace.
 * Acá el peor final no es "no se aplicó la opción" sino "se aplicó al revés":
 * una sala que tenía que ser privada publicada en la lista de todo el mundo. Si
 * algún día HaxBall cambia el texto, esto se planta en el valor por omisión en
 * vez de invertirlo, y queda dicho en el log.
 */
function setListed(button, listed) {
  const before = readListed(button);
  if (before === null) {
    log('warn', 'no se pudo leer «Aparecer en la lista»: queda como la deja HaxBall', 'sala');
    return;
  }
  if (before === listed) return;

  button.click();
  if (readListed(button) === listed) return;

  button.click();
  log('warn', 'el botón de «Aparecer en la lista» no respondió: queda como la deja HaxBall', 'sala');
}

/** React ignora `input.value` directo: hay que usar el setter nativo. */
function setInputValue(view, el, value) {
  if (!el) return;
  const setter = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new view.Event('input', { bubbles: true }));
}

/* ------------------------------------------------------------------ *
 * 4 · Funciones integradas
 * ------------------------------------------------------------------ */

/**
 * Completa el nick y confirma, para que el usuario nunca vea el diálogo de
 * HaxBall: ya cargó su nombre en el cliente.
 */
function skipNicknameScreen(doc) {
  const nick = state.config.general.nickname;
  if (!nick) return; // sin nombre configurado lo pide la interfaz del cliente

  const input = doc.querySelector('.choose-nickname-view input');
  if (!input) return;

  if (!input.value) setInputValue(doc.defaultView, input, nick);
  doc.querySelector('.choose-nickname-view [data-hook="ok"]')?.click();
}

/**
 * La sala pide contraseña. Acá no hay nada que resolver por el usuario: sólo se
 * le deja el cursor en el campo para que la escriba y listo.
 */
function focusPasswordField(doc) {
  const view = doc.querySelector('.room-password-view');
  const input = view && view.querySelector('input');
  if (!input) return;
  input.focus();
  safe(passwordLock, doc, view, input);
}

/*
 * 62 · Sala con clave: un candado arriba del campo. Al mandar la clave se abre;
 * si la sala vuelve a pedirla (estaba mal), el candado y el campo se sacuden en
 * rojo. Sólo DOM de la pantalla de la clave, nada en la cancha.
 */
const pwTry = { at: 0 };
function passwordLock(doc, view, input) {
  if (!doc.getElementById('tvm-pwlock-css')) {
    const st = doc.createElement('style');
    st.id = 'tvm-pwlock-css';
    st.textContent = `
      .tvm-pwlock { display: block; width: 34px; height: 40px; margin: 0 auto 10px; }
      .tvm-pwlock path, .tvm-pwlock rect { fill: none; stroke: #e2c46f; stroke-width: 2.4; stroke-linecap: round; }
      .tvm-pwlock .sh { transition: transform .35s cubic-bezier(.3,1.5,.5,1); transform-origin: 24px 16px; }
      .tvm-pwlock.is-open .sh { transform: translateY(-5px) rotate(28deg); }
      .tvm-pwlock.is-bad path, .tvm-pwlock.is-bad rect { stroke: #ff7a6a; }
      .tvm-pwlock.is-bad, .room-password-view input.tvm-pwbad { animation: tvmPwShake .4s; }
      .room-password-view input.tvm-pwbad { border-color: #e56e56 !important; box-shadow: 0 0 0 3px rgba(229,110,86,.2) !important; }
      @keyframes tvmPwShake { 20% { transform: translateX(-6px); } 40% { transform: translateX(5px); } 60% { transform: translateX(-4px); } 80% { transform: translateX(2px); } }
      html.tvm-noanim .tvm-pwlock, html.tvm-noanim .room-password-view input { animation: none !important; }`;
    (doc.head || doc.documentElement).appendChild(st);
  }
  let lock = view.querySelector('.tvm-pwlock');
  if (!lock) {
    lock = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lock.setAttribute('viewBox', '0 0 34 40');
    lock.setAttribute('class', 'tvm-pwlock');
    lock.innerHTML = '<path class="sh" d="M10 18v-6a7 7 0 0 1 14 0v6"/><rect x="5" y="18" width="24" height="18" rx="4"/>';
    input.parentElement.insertBefore(lock, input);
    const sent = () => { pwTry.at = Date.now(); lock.classList.add('is-open'); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') sent(); });
    const ok = view.querySelector('[data-hook="ok"]');
    if (ok) ok.addEventListener('click', sent);
    input.addEventListener('input', () => { lock.classList.remove('is-bad'); input.classList.remove('tvm-pwbad'); });
  }
  // Volvió a pedirla poco después de mandarla: estaba mal.
  if (Date.now() - pwTry.at < 15000) {
    pwTry.at = 0;
    lock.classList.remove('is-open', 'is-bad'); input.classList.remove('tvm-pwbad');
    void lock.getBoundingClientRect();
    lock.classList.add('is-bad'); input.classList.add('tvm-pwbad');
  } else lock.classList.remove('is-open', 'is-bad');
}

/**
 * El nombre de la sala, para la presencia de Discord.
 *
 * Antes salía de la fila que el jugador había marcado en NUESTRA lista, así que
 * al entrar por un link —o a una sala que no está publicada— no había fila y
 * Discord mostraba «HaxBall» a secas. El nombre real lo tiene HaxBall en el
 * título de la sala; se lee de ahí y se recuerda, porque durante la partida esa
 * pantalla se desmonta.
 *
 * Se reintenta hasta encontrarlo en vez de leer dos veces y darse por vencido.
 * Al CREAR una sala la vista se monta apenas se resuelve el CAPTCHA y el título
 * llega bastante después: con las dos lecturas fijas de antes (0 y 600 ms) la
 * sala recién creada se quedaba sin nombre para siempre, y la presencia de
 * Discord terminaba mostrando el de otra sala.
 */

/**
 * Esperas entre lecturas, en ms. Arrancan cortas porque al ENTRAR a una sala el
 * título ya está, y se estiran porque al CREARLA hay que aguantar el CAPTCHA y
 * el alta en el servidor. Suman ~11 s: más que eso, la sala no se creó.
 */
const ROOM_NAME_RETRIES = [150, 300, 600, 1000, 1500, 2500, 2500, 2500];
let roomNameTimer = null;

/** Dentro de una sala. Es donde hay nombre que leer y donde tiene sentido. */
/**
 * El último nombre que dijo el motor, para no repetir trabajo en cada cuadro.
 * Se olvida al salir de la sala: si volvés a la misma, hay que volver a
 * anunciarla. Ver `onGameTick`.
 */
let engineRoomName = null;

function inRoom(kind) {
  return kind === 'room' || kind === 'game';
}

/**
 * De dónde sale el nombre.
 *
 * El h1 lo arma el propio bundle y lo marca con su hook:
 *
 *   ib.O = "<div class='room-view'><div class='container'><h1 data-hook='room-name'></h1>…"
 *
 * y lo rellena en `A()` cuando el servidor contesta. Se busca por el hook, que
 * es lo que el juego usa para encontrarlo él mismo, y se deja la posición como
 * respaldo por si algún día le cambian el atributo.
 *
 * Acá había además una primera lectura de `doc.title`, esperando un
 * "HaxBall - NombreSala". No servía nunca: `game.html` no trae ningún <title> y
 * en todo game-min.js no hay una sola escritura de `document.title`. Se fue,
 * porque hacía parecer que había dos fuentes cuando siempre hubo una.
 */
function readRoomName(doc) {
  const title = doc.querySelector('.room-view [data-hook="room-name"]')
    || doc.querySelector('.room-view > .container > h1');
  return title ? (title.textContent || '').trim() : '';
}

/** Sólo se avisa cuando cambia: esto se remira una vez por segundo y pico. */
function sendRoomName(name) {
  const next = name ? name.slice(0, 100) : null;
  if (next === state.roomName) return;
  state.roomName = next;
  ipcRenderer.send('game:room-name', state.roomName);
  // Hosteando, el nombre es lo único con lo que se identifica la sala: hasta
  // que se lee, la presencia no tenía qué mandar.
  safe(reportRoomInfo, state.view);
}

/**
 * Relectura desde el vigilante del documento, sin reintentos propios.
 *
 * Fuera de la sala no borra nada: de eso se encarga el cambio de vista. Acá
 * sólo se atiende el caso de que el nombre aparezca (o cambie) más tarde.
 */
function refreshRoomName(doc) {
  if (!inRoom(state.view)) return;
  const name = readRoomName(doc);
  if (name) sendRoomName(name);
}

function reportRoomName(doc, kind) {
  // Cortar la búsqueda de la sala anterior: si no, una lectura tardía podría
  // pisar el nombre de la sala en la que ya está el jugador.
  clearTimeout(roomNameTimer);
  roomNameTimer = null;

  /*
   * Cualquier pantalla que no sea la sala deja la presencia sin nombre, no sólo
   * la lista y el "desconectado". Con las otras —el diálogo que aparece cuando
   * te echan, la pantalla de contraseña— Discord se quedaba anunciando la sala
   * anterior.
   */
  if (!inRoom(kind)) {
    engineRoomName = null;
    sendRoomName(null);
    return;
  }

  let attempt = 0;
  const read = () => {
    roomNameTimer = null;
    // Si mientras tanto se salió de la sala, ya no hay nada que leer.
    if (!inRoom(state.view)) return;

    const name = readRoomName(doc);
    if (name) {
      sendRoomName(name);
      return;
    }
    if (attempt < ROOM_NAME_RETRIES.length) roomNameTimer = setTimeout(read, ROOM_NAME_RETRIES[attempt++]);
  };
  read();
}

/**
 * Saca del game.css vivo el sprite de banderas y la posición de cada país,
 * para poder dibujarlas en la interfaz del cliente. La URL lleva un hash de
 * build, así que se lee de la hoja de estilos en vez de hardcodearla.
 */
function reportFlags(doc) {
  try {
    const sheet = [...doc.styleSheets].find((s) => s.href && s.href.includes('game.css'));
    if (!sheet) return;

    const positions = {};
    for (const rule of sheet.cssRules) {
      const match = rule.selectorText && rule.selectorText.match(/^\.f-([a-z]{2,3})$/i);
      if (!match) continue;
      const pos = rule.style.backgroundPosition;
      const coords = pos && pos.match(/(-?\d+)px\s+(-?\d+)px/);
      if (coords) positions[match[1].toUpperCase()] = [Number(coords[1]), Number(coords[2])];
    }
    if (!Object.keys(positions).length) return;

    const spriteUrl = new URL('images/flags.png', sheet.href).href;
    ipcRenderer.send('game:flags', { spriteUrl, positions });
  } catch {
    /* la hoja puede no estar accesible todavía */
  }
}

/** HaxBall guarda la ubicación detectada; la usamos para la distancia a las salas. */
function reportGeo() {
  try {
    const raw = localStorage.getItem('geo') || localStorage.getItem('geo_override');
    if (!raw) return;
    const { lat, lon, code } = JSON.parse(raw);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      ipcRenderer.send('game:geo', { lat, lon, code });
    }
  } catch { /* todavía no la detectó */ }
}

/** La identidad que HaxBall tiene puesta ahora mismo. */
function reportAuth() {
  ipcRenderer.send('game:auth', { key: readStorage(haxball.AUTH_KEY) || null });
}

/**
 * El avatar que HaxBall tiene guardado ahora mismo. La interfaz lo usa como
 * punto de partida: si el jugador nunca configuró uno en el cliente, muestra el
 * que ya venía usando en vez de un hueco.
 */
function reportAvatar() {
  ipcRenderer.send('game:avatar-current', { face: readStorage(haxball.AVATAR_KEY) || '' });
}

/**
 * Los controles que HaxBall tiene puestos. Si el cliente todavía no maneja
 * ninguno, la interfaz muestra éstos en vez de los de fábrica: puede que el
 * jugador ya los haya cambiado dentro del juego.
 */
function reportKeys() {
  ipcRenderer.send('game:keys-current', {
    keys: haxball.parseKeys(readStorage(haxball.KEYS_KEY)) || haxball.DEFAULT_KEYS
  });
}

let chatObserver = null;
let chatDoc = null;

/*
 * Los avisos que HaxBall se escribe al cambiar el avatar —`case "avatar"` y
 * `case "clear_avatar"` en game-min.js— los reconoce `isAvatarNotice`, que vive
 * en game-i18n.js.
 *
 * Va allá y no acá porque este cliente TRADUCE el juego: con el idioma en
 * español el chat dice «Avatar puesto», y la expresión regular que había acá
 * buscaba «Avatar set». No encajaba nunca, así que la animación del avatar
 * llenaba el chat de avisos — que es justo lo que el filtro existía para evitar.
 * La lista ahora se genera de la misma tabla que hace la traducción.
 */

/**
 * Links del chat.
 *
 * Se marcan en azul y se abren en el navegador del sistema de un solo click, en
 * vez de tener que seleccionar el texto y copiarlo a mano. La detección es
 * deliberadamente conservadora: http(s) o algo que arranque con "www.".
 */
const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]{2,}/gi;
/** Puntuación pegada al final de la frase que no forma parte del link. */
const LINK_TAIL = /[.,;:!?)\]}'"»]+$/;
/**
 * Al menos un dominio de verdad. Sin esto, escribir "www..." dejaba un link
 * azul que no lleva a ningún lado.
 */
const LINK_OK = /\.[a-z]{2,}/i;

function linkify(doc, p) {
  if (p.dataset.tvmLinked) return;
  p.dataset.tvmLinked = '1';

  const view = doc.defaultView;
  const walker = doc.createTreeWalker(p, view.NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);

  for (const node of texts) {
    const text = node.nodeValue || '';
    LINK_RE.lastIndex = 0;
    if (!LINK_RE.test(text)) continue;

    LINK_RE.lastIndex = 0;
    const frag = doc.createDocumentFragment();
    let last = 0;
    let match;
    while ((match = LINK_RE.exec(text)) !== null) {
      const raw = match[0].replace(LINK_TAIL, '');
      if (!raw || !LINK_OK.test(raw)) {
        // Sin esto el índice no avanzaría y el bucle no terminaría nunca.
        LINK_RE.lastIndex = match.index + match[0].length;
        continue;
      }
      if (match.index > last) frag.append(doc.createTextNode(text.slice(last, match.index)));

      const link = doc.createElement('span');
      link.className = 'tvm-link';
      link.textContent = raw;
      // El destino va aparte del texto: así "www.algo.com" abre con https y lo
      // que se abre es siempre lo que el jugador está viendo.
      link.dataset.tvmUrl = /^https?:/i.test(raw) ? raw : `https://${raw}`;
      link.title = link.dataset.tvmUrl;
      frag.append(link);

      last = match.index + raw.length;
      LINK_RE.lastIndex = last;
    }
    if (last < text.length) frag.append(doc.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
}

/** Un solo manejador por documento para todos los links del chat. */
const linkDocs = new WeakSet();

function attachChatLinks(doc) {
  if (!doc || linkDocs.has(doc)) return;
  linkDocs.add(doc);
  doc.addEventListener('click', (event) => {
    const link = event.target && event.target.closest && event.target.closest('.tvm-link');
    if (!link || !link.dataset.tvmUrl) return;
    event.preventDefault();
    event.stopPropagation();
    ipcRenderer.send('game:open-url', link.dataset.tvmUrl);
  });
}

/**
 * Un solo observador para todo lo que hacemos sobre el chat: los links, la hora
 * delante de cada mensaje y el filtrado de los avisos del avatar.
 *
 * Se engancha al propio `.log-contents` y sin `subtree`. Antes miraba `body`
 * entero con subtree, así que durante la partida —donde el DOM se mueve en cada
 * cuadro— el callback se disparaba sin parar para revisar nodos que nunca eran
 * mensajes.
 */
/* ------------------------------------------------------------------ *
 * Silenciar a alguien
 * ------------------------------------------------------------------ *
 * HaxBall escribe cada mensaje como una línea de texto pelada:
 *
 *   a.Rl = function(d,e){ c.l.Ka.da("" + d.D + ": " + e, …) }
 *
 * o sea `<p>Apodo: lo que dijo</p>`, sin un elemento aparte para el autor. Así
 * que el autor se reconoce por el prefijo, que es exactamente lo que se ve en
 * pantalla.
 *
 * Dos cosas que esto NO puede hacer, y que la interfaz dice:
 *
 *   · Un mensaje que empiece con «Otro: » se va a leer como si fuera de Otro.
 *     Es la misma confusión que ya tiene cualquiera mirando el chat, porque el
 *     chat de HaxBall no distingue una cosa de la otra.
 *   · El que se cambia el apodo vuelve a aparecer.
 *
 * Los avisos de la sala —entró, salió, lo echaron— no llevan prefijo de autor y
 * se siguen viendo. Está bien que así sea: enterarse de que alguien entró no es
 * leerlo.
 */
function mutedNicks() {
  const list = (state.config.chat && state.config.chat.muted) || [];
  return Array.isArray(list) ? list : [];
}

function isMuted(nick) {
  const clean = String(nick || '').trim();
  if (!clean) return false;
  return mutedNicks().some((m) => String(m).trim() === clean);
}

/** Saca del chat lo que ya estaba escrito por alguien recién silenciado. */
function sweepMutedChat(doc) {
  if (!doc || !mutedNicks().length) return;
  const log = doc.querySelector('.log-contents');
  if (!log) return;
  for (const node of [...log.children]) {
    if (isMutedLine(node)) node.remove();
  }
}

function isMutedLine(node) {
  const list = mutedNicks();
  if (!list.length) return false;
  // Los avisos de la sala no son de nadie: `notice`, `announcement` y demás
  // salen de otra rama del bundle y nunca llevan el «Apodo: » adelante.
  if (node.className && node.className !== 'highlight') return false;
  const text = node.textContent || '';
  return list.some((nick) => {
    const clean = String(nick || '').trim();
    return clean && text.startsWith(`${clean}: `);
  });
}

/**
 * El que habla, en el color de su equipo.
 *
 * HaxBall escribe cada mensaje como UN texto, «Nick: mensaje», así que no hay
 * nada que pintar por CSS. Se separa el nick en su propio `<span>` y la hoja
 * (room-ui.js) lo colorea: en un chat de sala llena, saber de un vistazo si el
 * que habla es de tu equipo es la mitad de leerlo.
 *
 * El nick sale de la sala —la real si la hay, si no la copia dibujada—, no de
 * adivinar hasta los dos puntos: un nick puede tener «: » adentro. Gana el más
 * largo que encaje, así «Pepe» no le roba la línea a «Pepe: el crack».
 *
 * Sólo líneas de jugador: los avisos y anuncios no son de nadie (la misma
 * regla que `isMutedLine`). El texto de la línea queda idéntico, que es lo que
 * miran el filtro de silenciados y `linkify`.
 */
function tagSpeaker(doc, node) {
  if (node.className && node.className !== 'highlight') return;
  if (node.querySelector('.tvm-chat-nick')) return;
  const first = node.firstChild;
  if (!first || first.nodeType !== 3) return;

  const room = real.room || tracker.room;
  const f = tracker.fields || (doc.defaultView && doc.defaultView.__tvmF);
  const players = room && f && f.players && f.name ? room[f.players] : null;
  if (!players) return;

  const text = first.nodeValue || '';
  let who = null;
  for (let i = 0; i < players.length; i++) {
    const name = String(players[i][f.name] || '');
    if (name && text.startsWith(`${name}: `) && (!who || name.length > who.name.length)) {
      who = { name, player: players[i] };
    }
  }
  if (!who) return;

  const team = teamNameOf(f, who.player);
  const span = doc.createElement('span');
  span.className = `tvm-chat-nick tvm-chat-nick--${team === 'Red' ? 'red' : team === 'Blue' ? 'blue' : 'spec'}`;
  span.textContent = who.name;
  first.nodeValue = text.slice(who.name.length);
  node.insertBefore(span, first);
}

/*
 * Te nombraron en el chat: la línea se marca.
 * Sólo líneas de jugador (las que `tagSpeaker` pudo separar), nunca las tuyas,
 * y tu apodo como palabra entera (sin importar mayúsculas).
 */
let mentionRe = null;
let mentionNick = '';
function checkMention(node) {
  const ap = state.config && state.config.appearance;
  if (!ap || ap.mentionAlert === false) return;
  const nickEl = node.querySelector('.tvm-chat-nick');
  if (!nickEl) return;
  const me = String((state.config.general && state.config.general.nickname) || '').trim();
  if (me.length < 2) return;
  const speaker = nickEl.textContent || '';
  if (speaker.trim().toLowerCase() === me.toLowerCase()) return;
  if (me !== mentionNick) {
    mentionNick = me;
    const esc = me.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { mentionRe = new RegExp(`(^|[^\\p{L}\\p{N}_])${esc}($|[^\\p{L}\\p{N}_])`, 'iu'); } catch (e) { mentionRe = null; }
  }
  if (!mentionRe) return;
  const msg = (node.textContent || '').slice(speaker.length + 1);
  if (!mentionRe.test(msg)) return;
  // Sólo se resalta: el sonido ya lo pone HaxBall («Aviso cuando te nombran», en
  // Sonido). Con el ding propio sonaban dos avisos juntos.
  node.classList.add('tvm-mention');
}

function watchChatLog(doc) {
  if (chatObserver) {
    chatObserver.disconnect();
    chatObserver = null;
  }
  chatDoc = doc || null;
  if (!doc) return false;

  // Con el chat oculto nadie lee las líneas: no se gasta trabajo marcándolas
  // (menos DOM tocado por mensaje mientras se juega). Al mostrarlo otra vez,
  // `refreshChatWatcher` vuelve a engancharlo.
  if (state.config && state.config.appearance && state.config.appearance.hideChat) return true;

  const log = doc.querySelector('.log-contents');
  if (!log) return false; // fuera de la sala no hay chat todavía

  attachChatLinks(doc);

  const stamps = !!state.config.game.chatTimestamps;
  const stamp = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const handle = (node) => {
    if (node.nodeType !== 1 || node.tagName !== 'P') return;

    // Silenciado: la línea no se esconde, se saca. Escondida seguiría corriendo
    // el chat hacia arriba y el hueco delataría que dijo algo.
    if (isMutedLine(node)) {
      node.remove();
      return;
    }

    // Se filtra mientras la animación del avatar corre y durante el refresco de
    // la textura, que manda dos comandos seguidos.
    if ((avatarTimer || Date.now() < avatarNoiseUntil) &&
        isAvatarNotice(node.textContent)) {
      node.remove();
      return;
    }

    safe(tagSpeaker, doc, node);
    safe(checkMention, node);

    if (stamps && !node.dataset.tvmStamped) {
      node.dataset.tvmStamped = '1';
      const tag = doc.createElement('span');
      tag.textContent = `[${stamp()}] `;
      tag.style.cssText = 'opacity:.6;font-variant-numeric:tabular-nums';
      node.prepend(tag);
    }
    safe(linkify, doc, node);
  };

  chatObserver = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) handle(node);
    }
  });
  chatObserver.observe(log, { childList: true });

  // Lo que ya estaba escrito antes de engancharnos también se marca.
  for (const node of log.children) safe(linkify, doc, node);
  return true;
}

/**
 * El chat se monta junto con la sala, pero no siempre en el mismo latido que la
 * vista. Si al entrar todavía no estaba, se prueba de nuevo una vez: es eso o
 * quedarse sin links y sin horas hasta la próxima recarga.
 */
function watchChatLogSoon(doc) {
  if (watchChatLog(doc)) return;
  setTimeout(() => safe(watchChatLog, doc), 400);
}

/** El filtro depende de si la animación está corriendo: hay que reevaluarlo. */
function refreshChatWatcher() {
  watchChatLog(chatDoc || gameDocument());
}

/*
 * En CAPTURA, y esto es lo que hace que Tab sea del resumen y de nadie más.
 *
 * HaxBall también escucha Tab: se engancha con
 * `window.document.addEventListener("keydown", …)` y su mapa de teclas trae
 * `Tab → ToggleChat`, que enfoca el chat. Con el listener en burbuja los dos
 * corrían y Tab hacía las dos cosas a la vez — `preventDefault()` no alcanza,
 * porque sólo cancela la acción del navegador y no impide que el otro
 * manejador se entere.
 *
 * Escuchando en captura y cortando ahí, el evento no llega nunca al de
 * HaxBall. Sirve además sin importar qué mapa de teclas tenga guardado el
 * jugador, que es lo que no arreglaba tocar sólo los controles por defecto.
 */
const HOTKEY_OPTS = { capture: true };

/**
 * La tecla que abre el resumen del partido, según la config.
 *
 * `''` significa «ninguna»: ahí el resumen se abre sólo desde la interfaz y
 * ninguna tecla se intercepta.
 */
/*
 * Atajos de la cancha (config `general.keyFlat`, `keyMirror`, `keyTeamColors`):
 * prenden y apagan en vivo lo mismo que el menú de TL, con su Deshacer. No
 * cuentan escribiendo en el chat, ni con Ctrl/Alt, ni con la tecla mantenida.
 */
function toggleHotkey(event) {
  const g = (state.config && state.config.general) || {};
  // Por `code` (la tecla física): con letras, Shift o la distribución no la cambian.
  const key = event.code || event.key;
  if (!key || event.ctrlKey || event.altKey || event.metaKey) return false;
  const pick = (k, def) => (typeof g[k] === 'string' ? g[k] : def);
  const which = key === pick('keyFlat', 'F3') ? 'flat' : key === pick('keyMirror', 'F7') ? 'mirror' : key === pick('keyTeamColors', 'F10') ? 'colors' : '';
  if (!which) return false;
  const active = event.target && event.target.ownerDocument ? event.target.ownerDocument.activeElement : null;
  const tag = active && active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return true;
  const cfg = state.config || {};
  if (which === 'flat') {
    const on = !(cfg.perf && cfg.perf.flatGraphics);
    quickSet({ perf: { flatGraphics: on } }, 'Gráficos planos');
    notify(on ? 'Gráficos planos: prendidos' : 'Gráficos planos: apagados');
  } else if (which === 'mirror') {
    const cur = (cfg.pitch && cfg.pitch.mirror) || 'off';
    const next = cur === 'off' ? 'red' : cur === 'red' ? 'blue' : 'off';
    quickSet({ pitch: { mirror: next } }, 'Lado fijo');
    notify(next === 'off' ? 'Lado fijo: no' : next === 'red' ? 'Lado fijo: siempre del lado rojo' : 'Lado fijo: siempre del lado azul');
  } else {
    // Camisetas lisas: ignorar (o no) las camisetas que puso la sala. La del
    // club no depende de esto: si está prendida, sigue saliendo igual.
    const on = !(cfg.pitch && cfg.pitch.plainKits);
    quickSet({ pitch: { plainKits: on } }, 'Camisetas lisas');
    notify(on ? 'Camisetas lisas: sin los colores de la sala' : 'Camisetas lisas: con los colores de la sala');
  }
  return true;
}

function summaryKey() {
  const key = state.config && state.config.general && state.config.general.summaryKey;
  return typeof key === 'string' ? key : 'Tab';
}

/**
 * Qué pidió la combinación de zoom: `'in'`, `'out'`, `'reset'` o nada.
 *
 * Se miran `key` Y `code` porque con una sola de las dos se pierde medio teclado:
 *
 *   · `key` es la letra que sale, y depende de la distribución y de Shift. En el
 *     teclado latinoamericano el `+` de la fila de números necesita Shift, así
 *     que sin Shift lo que llega es `'='`; en el español el `+` está en otra
 *     tecla. Por eso valen los dos, igual que en cualquier navegador.
 *   · `code` es la posición FÍSICA, sin importar la distribución: es lo que
 *     rescata al `+` y al `-` del teclado numérico —que no mandan `'+'` ni `'-'`
 *     como `key` en todos lados— y a las distribuciones donde esa tecla saca
 *     cualquier otro símbolo.
 *
 * La misma tabla está en app.js, para cuando el foco está en la interfaz. Son
 * dos mundos separados (preload del juego y documento de la app) y no comparten
 * módulos: si se toca una, se toca la otra.
 */
function zoomAction(event) {
  return zoomControl.action(event);
}

function applyCameraZoom(doc = gameDocument()) {
  if (doc && doc.defaultView) {
    doc.defaultView.__tvmCameraZoom = zoomControl.normalize(state.config.appearance.gameZoom);
    doc.defaultView.__tvmMemo = !!(state.config.perf && state.config.perf.lightSim);
  }
}

const perfProbe = { frames: 0, tickMs: 0, t0: 0 };
/* Cuántas veces pasa el juego por los ganchos del canvas mientras mide F6 (sólo cuenta con el medidor prendido). */
const probeCalls = { on: false, arc: 0, fill: 0, stroke: 0, text: 0 };

function togglePerfProbe(view) {
  const win = view || (gameDocument() && gameDocument().defaultView);
  const S = win && win.__tvmStadiumStats;
  if (!S) { notify('Medidor no disponible en esta sala', 'err'); return; }
  const now = performance.now();
  if (!S.on) {
    S.on = true; S.hits = 0; S.misses = 0; S.why = {}; S.drawMs = 0; S.skinMs = 0; S.pintarMs = 0;
    perfProbe.frames = 0; perfProbe.tickMs = 0; perfProbe.t0 = now;
    probeCalls.on = true; probeCalls.arc = probeCalls.fill = probeCalls.stroke = probeCalls.text = 0;
    ipcRenderer.send('game:perf', { phase: 'start' });
    notify('Midiendo… jugá un rato y apretá F6 de nuevo');
    return;
  }
  S.on = false;
  const secs = Math.max(0.001, (now - perfProbe.t0) / 1000);
  const frames = Math.max(1, perfProbe.frames);
  const total = S.hits + S.misses;
  const why = Object.keys(S.why).map((k) => `${k} ${S.why[k]}`).join(', ') || 'ninguna';
  const per = (ms) => (ms / frames).toFixed(2);
  const msg = `${Math.round(frames / secs)} FPS · caché ${total ? Math.round((100 * S.hits) / total) : 0}% de aciertos (fallas: ${why}) · por cuadro: cancha ${per(S.drawMs)} ms, color/textura ${per(S.skinMs)} ms, ayudas ${per(S.pintarMs)} ms, estadísticas ${per(perfProbe.tickMs)} ms`;
  notify(msg);
  log('info', `Medidor F6: ${msg}`, 'rendimiento');
  probeCalls.on = false;
  // El informe completo (con los procesos y lo prendido) queda en rendimiento.log.
  let hooks = {};
  try { hooks = { arc: probeCalls.arc / frames, fill: probeCalls.fill / frames, stroke: probeCalls.stroke / frames, text: probeCalls.text / frames }; } catch (e) { /* sin datos */ }
  let on = {};
  try {
    on = {
      flat: flatOn(), sizes: !!visual.sizes, lines: !!visual.lines, discFx: !!visual.discFx, peerFx: !!peerFxOn,
      score: visual.score || '', ownRing: !!visual.ownRing, discOff: !!(win && win.__tvmDiscOff),
      vert: !!(win && win.__tvmVertOn), v3d: !!(win && win.__tvm3d), canvas: pitchCanvas ? `${pitchCanvas.width}x${pitchCanvas.height}` : '', dpr: win ? win.devicePixelRatio : 0
    };
  } catch (e) { /* sin datos */ }
  ipcRenderer.send('game:perf', { phase: 'end', msg, fps: Math.round(frames / secs), hooks, on });
}

/** Soltar la tecla de las estadísticas las cierra (en vivo; en un replay siguen siendo abrir/cerrar). */
function onKeyUp(event) {
  const wanted = summaryKey();
  if (!wanted || event.key !== wanted) return;
  const active = event.target && event.target.ownerDocument ? event.target.ownerDocument.activeElement : null;
  const tag = active && active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return;
  event.preventDefault();
  event.stopPropagation();
  ipcRenderer.send('game:toggle-stats', { hold: 'up' });
}

function onKeyDown(event) {
  /*
   * El resumen del partido, con la tecla que diga la config (Tab de fábrica).
   *
   * Tiene que escucharse ACÁ. El panel lo dibuja la interfaz del cliente, pero
   * mientras jugás el foco está adentro del <webview>, y las teclas de un
   * webview no llegan nunca al documento de la app: el listener que había en
   * `app.js` sólo funcionaba estando en la lista de salas, o sea justo donde no
   * hay ningún partido que resumir.
   *
   * Que la tecla salga de la config es lo que le devuelve Tab a HaxBall: si el
   * resumen está en otra —o en ninguna—, este bloque no se ejecuta para Tab, no
   * se corta el evento, y el chat vuelve a abrirse como en el juego original.
   */
  const wanted = summaryKey();
  if (wanted && event.key === wanted && !event.ctrlKey && !event.altKey && !event.metaKey) {
    const active = event.target && event.target.ownerDocument
      ? event.target.ownerDocument.activeElement
      : null;
    const tag = active && active.tagName;
    // Escribiendo en el chat, Tab es Tab.
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return;
    event.preventDefault();
    // Que no le llegue a HaxBall, que si no abre el chat además del resumen.
    event.stopPropagation();
    // Las estadísticas se ven MIENTRAS se mantiene la tecla: la repetición
    // del teclado no cuenta, y al soltarla `onKeyUp` las cierra.
    if (!event.repeat) ipcRenderer.send('game:toggle-stats', { hold: 'down' });
    return;
  }

  /*
   * F6: medidor de rendimiento. La primera vez empieza a medir; la segunda
   * muestra qué se llevó el tiempo de cada cuadro y apaga la medición.
   */
  if (event.key === 'F6') {
    event.preventDefault();
    safe(togglePerfProbe, event.target && event.target.ownerDocument && event.target.ownerDocument.defaultView);
    return;
  }

  if (toggleHotkey(event)) return;

  if (event.key === 'F8') {
    state.overlayVisible = !state.overlayVisible;
    paintOverlayVisibility();
    notify(state.overlayVisible ? 'Overlay visible' : 'Overlay oculto');
    return;
  }

  /*
   * F11 es de la VENTANA, no del juego, y por eso estaba roto justamente cuando
   * más se usa.
   *
   * Se atendía en dos lugares —el `keydown` de app.js y un `before-input-event`
   * sobre el webContents de la ventana—, y los dos son el mismo lugar: el
   * documento de la app. Jugando, el foco está adentro de este webview, que
   * tiene su propio webContents y no le pasa las teclas a nadie. Resultado: F11
   * andaba sólo después de hacer clic en la barra de arriba, y en la cancha no
   * hacía nada.
   *
   * Es el mismo camino que F8, F9 y Tab: la tecla se agarra acá, donde de
   * verdad llega, y se le pide a quien puede hacerlo.
   */
  if (event.key === 'F11') {
    event.preventDefault();
    // Mantenerla apretada repite el evento: sólo cuenta la primera pulsación.
    if (!event.repeat) ipcRenderer.send('win:action', 'fullscreen');
    return;
  }

  /*
   * Ctrl +, Ctrl - y Ctrl 0: la lupa del navegador sobre la página del juego.
   *
   * Mismo camino que F11: la tecla se agarra acá porque acá es donde llega, y el
   * zoom lo aplica el proceso principal, que es el que tiene el webContents. Ver
   * el bloque «Zoom del juego» en main.js para por qué esto no lo hace Electron
   * solo y en qué se diferencia del zoom de cámara de HaxBall.
   *
   * No se pregunta si estás escribiendo en el chat: en un navegador Ctrl + y
   * Ctrl - también funcionan con el cursor metido en un campo de texto, y
   * ninguna de las tres combinaciones escribe nada.
   */
  if (event.ctrlKey && !event.altKey && !event.metaKey) {
    const zoom = zoomAction(event);
    if (zoom) {
      event.preventDefault();
      // Que no le llegue a HaxBall: Ctrl no es de nadie, pero el `0` y el `-`
      // sueltos sí pueden estar asignados a algo.
      event.stopPropagation();
      ipcRenderer.send('game:zoom', zoom);
      return;
    }
  }

  /*
   * Las pestañas de juego: Alt+T abre una, Alt+W cierra ésta, Alt+1…4 pasa a
   * esa. Mismo camino que F11: llegan acá porque acá está el foco, y las
   * pestañas las lleva la interfaz.
   *
   * Con Alt y no con Ctrl como en un navegador, y no es capricho: Ctrl y Shift
   * son PATEAR de fábrica en HaxBall, y W es arriba. Ctrl+W jugando es patear
   * yendo para arriba, que pasa cien veces por partido — cerrar la pestaña con
   * eso sería cerrar la sala en medio de una jugada. Alt no está atado a nada,
   * y si el jugador se lo ató, el atajo se apaga solo (ver `tabAction`).
   */
  const tab = tabAction(event);
  if (tab) {
    event.preventDefault();
    event.stopPropagation();
    ipcRenderer.send('tabs:key', tab);
    return;
  }

  /*
   * Acá estaban Shift+K (echar a todos) y Shift+B (banear a todos). Se sacaron.
   *
   * Eran teclas imprimibles sin ninguna guarda de "estoy escribiendo", así que
   * cualquier B o K mayúscula en el chat —«Buenas», «Bien», «Kick»— disparaba
   * la moderación de la sala ENTERA. Sin ser admin sólo molestaba con el cartel
   * de «Necesitás ser admin»; siendo admin, escribir en el chat echaba o
   * baneaba a todos.
   *
   * La moderación en lote sigue estando donde se la puede ver antes de usarla:
   * los botones de la lista de jugadores (`injectPlayerActions`) y el canal
   * `game:moderate` de la interfaz.
   */
}

/**
 * Qué pide una tecla de pestañas, o `null` si no es de eso.
 *
 * Sólo con Alt, y sólo si ni Alt ni la tecla están atados a una acción del
 * juego: si el jugador puso Alt para patear, o el 2 para algo, esa combinación
 * es suya y acá no se toca.
 */
function tabAction(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const code = String(event.code || '');
  let action = null;
  if (code === 'KeyT') action = 'new';
  else if (code === 'KeyW') action = 'close';
  else if (/^(Digit|Numpad)[1-4]$/.test(code)) action = `go:${code.slice(-1)}`;
  if (!action) return null;

  const bound = haxball.parseKeys(readStorage(haxball.KEYS_KEY)) || haxball.DEFAULT_KEYS;
  if (bound.AltLeft || bound.AltRight || bound[code]) return null;
  return action;
}

/* ------------------------------------------------------------------ *
 * Moderación de la sala
 * ------------------------------------------------------------------ *
 * Expulsar a alguien en HaxBall son DOS cuadros, no uno. Del bundle:
 *
 *   Eb.O = "<div class='dialog' style='min-width:200px'>
 *             <h1 data-hook='name'></h1>
 *             <button data-hook='admin'></button>
 *             <button data-hook='kick'>Kick</button>
 *             <button data-hook='close'>Close</button></div>"
 *
 *   ub.O = "<div class='dialog kick-player-view'>
 *             <h1 data-hook='title'></h1>
 *             <input data-hook='reason'/>
 *             <button data-hook='ban-btn'>Ban from rejoining:
 *                <span data-hook='ban-text'></span></button>
 *             <button data-hook='close'>Cancel</button>
 *             <button data-hook='kick'>Kick</button></div>"
 *
 * El `kick` del PRIMERO no echa a nadie: sólo abre el segundo
 * (`this.df.onclick = function(){ D.h(d.ti, d.Rb) }`). El que ejecuta es el
 * `kick` del SEGUNDO:
 *
 *   this.df.onclick = function(){ rc.h(c.ti, c.Rb, c.Di.value, c.bk) }
 *
 * y `bk` —banear o no— es un INTERRUPTOR que se maneja con `ban-btn`:
 *
 *   this.eo.onclick = function(){ c.Tj(!c.bk) }
 *   Tj(a){ this.bk = a; this.ho.textContent = a ? "Yes" : "No" }
 *
 * ── Qué estaba roto ────────────────────────────────────────────────────────
 *
 * Esto buscaba los dos botones en el PRIMER cuadro, que es donde no están:
 *
 *   · «K» encontraba el `kick` del primero y lo clickeaba, o sea que abría el
 *     cuadro de HaxBall y ahí se quedaba. Un atajo que no ahorra ningún paso.
 *
 *   · «B» buscaba `ban-btn`, que en ese cuadro no existe, y caía al respaldo
 *     por TEXTO: cualquier botón del documento que dijera «ban». El que decía
 *     «ban» era el «Ban all» de nuestra propia barra, así que lo apretaba —y
 *     de ahí salía el «Baneados: 10» sin que se baneara nadie.
 *
 * La búsqueda por texto se fue entera. Los `data-hook` son con lo que el propio
 * HaxBall encuentra sus botones y no los toca la traducción (`game-i18n.js`
 * cambia «>Kick</button>» por «>Echar</button>» y deja el atributo igual), así
 * que no hay nada de qué hacer respaldo — y el respaldo era justamente lo que
 * podía terminar apretando un botón nuestro.
 */

/**
 * Los cajones del panel de equipos.
 *
 * NO se buscan por `data-hook`, y ahí estaba el error. La sala se arma con tres
 * divs de marca —`red-list`, `spec-list`, `blue-list`— pero al montar cada lista
 * HaxBall los REEMPLAZA por el elemento de la lista:
 *
 *   di(a,b,c){ x.replaceWith(a, b.f); … }              // `a` es el div de marca
 *   static replaceWith(a,b){ a.parentElement.replaceChild(b,a) }
 *
 * O sea que esos `data-hook` no existen en el documento vivo: duran lo que tarda
 * el constructor en leerlos. `doc.querySelector('[data-hook="red-list"]')`
 * devolvía null siempre, y con el cajón en null esto devolvía la lista vacía:
 * las SEIS teclas por equipo —K y B de rojo, azul y espectadores— no hacían
 * nada más que contestar «no hay jugadores para moderar». La fila «Todos» era la
 * única que andaba, justamente porque es la única que no busca cajón.
 *
 * Lo que sí queda puesto es la clase del equipo, que la lista se agrega sola al
 * construirse (`this.f.className += " " + a.Qo`) y sale de la tabla de equipos
 * del bundle — las mismas tres con las que el propio game.css pinta los botones
 * de «Join»:
 *
 *   u.Pa = new u(0, …, "Spectators", "t-spec", …)
 *   u.ja = new u(1, …, "Red",        "t-red",  …)
 *   u.Da = new u(2, …, "Blue",       "t-blue", …)
 */
const TEAM_LISTS = {
  red: '.player-list-view.t-red',
  blue: '.player-list-view.t-blue',
  spec: '.player-list-view.t-spec'
};

/** Las filas de un equipo, o las de toda la sala si no se pide ninguno. */
function playerRows(doc, team) {
  const selector = team && TEAM_LISTS[team];
  const scope = selector ? doc.querySelector(selector) : doc;
  return scope ? [...scope.querySelectorAll('.player-list-item')] : [];
}

function rowNick(row) {
  const name = row.querySelector('[data-hook="name"]');
  return name ? (name.textContent || '').trim() : '';
}

/**
 * ¿Esta fila sos vos?
 *
 * Va por el nombre porque no hay otra cosa. Acá se miraba
 * `row.classList.contains('self')`, y esa clase NO EXISTE: HaxBall arma cada
 * fila con `this.f.className = "player-list-item" + (admin ? " admin" : "")` y
 * nada más. O sea que la comprobación daba siempre que no, y «expulsar a todos»
 * se incluía a vos mismo en la lista.
 *
 * Dos jugadores con el mismo nombre se saltean los dos. Es lo que conviene: de
 * los dos errores posibles, no expulsar de más es el barato.
 */
function isSelfRow(row) {
  const nick = myNick();
  return !!nick && rowNick(row) === nick;
}

/** El cuadro de clic derecho: nombre, admin, kick y cerrar. */
function playerMenuDialog(doc) {
  return [...doc.querySelectorAll('.dialog')].find(
    (el) => el.querySelector('[data-hook="admin"]') && el.querySelector('[data-hook="kick"]')
  ) || null;
}

/** El segundo cuadro: motivo, interruptor de ban y el kick que sí ejecuta. */
function kickDialog(doc) {
  return doc.querySelector('.kick-player-view');
}

/**
 * Espera a que `find` devuelva algo.
 *
 * Los dos cuadros los monta HaxBall adentro del mismo gesto, así que casi
 * siempre están en el primer intento. Se espera igual porque eso depende de que
 * sus señales sean síncronas, que es una promesa que el bundle no hizo — y si
 * un día no llega, esto se rinde en un cuarto de segundo en vez de colgarse.
 */
function waitForDialog(doc, find, tries = 15) {
  return new Promise((resolve) => {
    let left = tries;
    const look = () => {
      const found = safe(find, doc);
      if (found) return resolve(found);
      if (left-- <= 0) return resolve(null);
      setTimeout(look, 16);
    };
    look();
  });
}

/** Deja el paso a medio hacer cerrado, sin tocar ningún otro cuadro abierto. */
function closeModDialogs(doc) {
  for (const dialog of [kickDialog(doc), playerMenuDialog(doc)]) {
    const close = dialog && dialog.querySelector('button[data-hook="close"]');
    if (close) close.click();
  }
}

/**
 * Pone «que no pueda volver» en sí.
 *
 * El cuadro se construye con `this.Tj(!1)`, así que arranca siempre en «No» y
 * alcanza con un clic. Se comprueba igual que el texto haya cambiado, y no se
 * compara contra «Yes»: eso lo traduce `game-i18n.js`. Si no cambió, el que
 * llama cancela — banear de menos se arregla a mano, echar a alguien creyendo
 * que quedó baneado no se nota hasta que vuelve.
 */
function turnBanOn(dialog) {
  const toggle = dialog.querySelector('button[data-hook="ban-btn"]');
  const text = dialog.querySelector('[data-hook="ban-text"]');
  if (!toggle || !text) return false;
  const before = (text.textContent || '').trim();
  toggle.click();
  return (text.textContent || '').trim() !== before;
}

/**
 * Echa (o banea) al jugador de una fila, recorriendo los dos cuadros.
 *
 * @returns {Promise<boolean>} si se llegó a apretar el botón que ejecuta
 */
async function moderateOne(doc, row, action) {
  row.dispatchEvent(new doc.defaultView.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  const menu = await waitForDialog(doc, playerMenuDialog);
  const open = menu && menu.querySelector('button[data-hook="kick"]');
  /*
   * Deshabilitado quiere decir que no sos admin o que el elegido es el host:
   * `this.df.disabled = !b || 0 == this.Rb`. Apretarlo no haría nada, así que
   * se cierra y se cuenta como que no se pudo.
   */
  if (!open || open.disabled) {
    closeModDialogs(doc);
    return false;
  }
  open.click();

  const dialog = await waitForDialog(doc, kickDialog);
  if (!dialog) {
    closeModDialogs(doc);
    return false;
  }

  if (action === 'ban' && !turnBanOn(dialog)) {
    closeModDialogs(doc);
    return false;
  }

  const confirm = dialog.querySelector('button[data-hook="kick"]');
  if (!confirm) {
    closeModDialogs(doc);
    return false;
  }
  confirm.click();
  return true;
}

/**
 * ¿Somos admin? HaxBall sólo monta los controles de partida para quien puede
 * usarlos, así que su presencia es la señal más confiable.
 */
function isAdmin(doc) {
  return !!doc.querySelector('[data-hook="start-btn"], [data-hook="stop-btn"]');
}

/**
 * Un botón de moderación: el ícono y nada más, con la acción dicha en el título.
 *
 * Eran una «K» y una «B» a 10 px, que había que saber leer y que a esa medida
 * se confundían entre sí. Ahora son la puerta de salida y el círculo de
 * prohibido, los mismos dos gestos que usa HaxBall en sus propios botones.
 */
function modButton(doc, action, label) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `tvm-act${action === 'ban' ? ' tvm-act--danger' : ''}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  const svg = roomUi.icon(doc, action);
  if (svg) button.append(svg);
  return button;
}

/* ── El seguro de dos clics ─────────────────────────────────────────────── *
 *
 * «B» al lado de «Todos» baneaba la sala entera con UN clic, en un botón de 24
 * píxeles pegado a otro. Ahora el primer clic arma el botón —se pone rojo y la
 * fila pregunta «¿Banear 7?»— y recién el segundo ejecuta. Si pasan unos
 * segundos o el mouse se va, se desarma solo.
 *
 * Echar a UN jugador sigue siendo un clic: puede volver a entrar. Banearlo, no.
 */
const ARM_MS = 3500;
let armedAct = null;

function disarmAct() {
  if (!armedAct) return;
  const { button, marks, label, text, timer, leaveFrom, onLeave } = armedAct;
  armedAct = null;
  clearTimeout(timer);
  button.classList.remove('is-armed');
  for (const el of marks) el.classList.remove('is-armed');
  if (label) label.textContent = text;
  if (leaveFrom) leaveFrom.removeEventListener('mouseleave', onLeave);
}

/**
 * @param {Element} button
 * @param {{marks?: Element[], label?: Element, prompt?: string, leaveFrom?: Element}} how
 * @param {() => void} run lo que hace el segundo clic
 */
function armOrRun(button, how, run) {
  if (armedAct && armedAct.button === button) {
    disarmAct();
    run();
    return;
  }
  disarmAct();
  const marks = how.marks || [];
  const label = how.label || null;
  button.classList.add('is-armed');
  for (const el of marks) el.classList.add('is-armed');
  const text = label ? label.textContent : '';
  if (label && how.prompt) label.textContent = how.prompt;
  const onLeave = () => disarmAct();
  if (how.leaveFrom) how.leaveFrom.addEventListener('mouseleave', onLeave);
  armedAct = { button, marks, label, text, leaveFrom: how.leaveFrom || null, onLeave, timer: setTimeout(disarmAct, ARM_MS) };
}

/**
 * Botones de kick/ban en cada jugador de la lista. Se ponen sólo si sos admin,
 * y se rehacen cuando cambia la lista.
 */
function injectPlayerActions(doc) {
  if (!isAdmin(doc)) {
    doc.querySelectorAll('.tvm-pa').forEach((el) => el.remove());
    doc.querySelectorAll('.tvm-has-pa').forEach((el) => el.classList.remove('tvm-has-pa'));
    return;
  }

  for (const row of doc.querySelectorAll('.player-list-item')) {
    if (row.querySelector('.tvm-pa') || isSelfRow(row)) continue;

    const nick = rowNick(row);
    const box = doc.createElement('span');
    box.className = 'tvm-pa';

    const run = async (action) => {
      // Un lote en curso está usando los mismos cuadros: no se mete en el medio.
      if (moderating) return;
      moderating = true;
      try {
        const ok = await moderateOne(doc, row, action);
        if (!ok) notify('No se pudo: ¿sos admin? Al host no se lo puede echar.', 'err');
        else if (action === 'ban') notify(`Baneado: ${nick || 'jugador'}`, 'ok');
      } catch (err) {
        log('error', err && err.message ? err.message : String(err), 'sala');
      } finally {
        moderating = false;
      }
    };

    const kick = modButton(doc, 'kick', nick ? `Expulsar a ${nick}` : 'Expulsar');
    kick.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      disarmAct();
      run('kick');
    });
    const ban = modButton(doc, 'ban', nick ? `Banear a ${nick} (dos clics)` : 'Banear (dos clics)');
    ban.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      armOrRun(ban, { marks: [box], leaveFrom: row }, () => run('ban'));
    });

    box.append(kick, ban);
    row.append(box);
    // Con los botones puestos, el ping se aparta al pasar el mouse (ver room-ui.js).
    row.classList.add('tvm-has-pa');
  }
}

/* ------------------------------------------------------------------ *
 * El menú de clic derecho de un jugador
 * ------------------------------------------------------------------ *
 * HaxBall abre ahí un cuadro con el nombre arriba y los botones de admin, kick
 * y cerrar. En el bundle es la clase `Eb`:
 *
 *   Eb.O = "<div class='dialog' style='min-width:200px'>
 *             <h1 data-hook='name'></h1>
 *             <button data-hook='admin'></button>
 *             <button data-hook='kick'>Kick</button>
 *             <button data-hook='close'>Close</button></div>"
 *
 * Es el lugar donde uno ya está mirando a esa persona, así que es donde tienen
 * que estar «ver su perfil» y «agregarlo». Los botones se meten como hermanos de
 * los de HaxBall —sin envoltorio— para que hereden su estilo tal cual: el cuadro
 * se sigue viendo como el del juego y no como un injerto.
 *
 * No hace falta observar nada: el cuadro lo monta HaxBall adentro del MISMO
 * gesto de clic derecho, así que alcanza con mirar el DOM justo después. Un
 * observador sobre la vista del juego se dispararía miles de veces por partido
 * para atender un menú que se abre una vez cada tanto.
 */

const menuWatched = new WeakSet();

function watchPlayerMenu(doc) {
  if (menuWatched.has(doc)) return;
  menuWatched.add(doc);
  // En burbuja y un turno después: el manejador de HaxBall corre primero y deja
  // el cuadro puesto.
  doc.addEventListener('contextmenu', () => {
    setTimeout(() => safe(injectPeerMenu, doc), 0);
  });
}

function injectPeerMenu(doc) {
  const dialog = [...doc.querySelectorAll('.dialog')].find(
    (el) => el.querySelector('[data-hook="admin"]') && el.querySelector('[data-hook="kick"]')
  );
  const close = dialog && dialog.querySelector('[data-hook="close"]');
  if (!close || dialog.querySelector('.tvm-menu-btn')) return;

  const title = dialog.querySelector('[data-hook="name"]');
  const nick = title ? (title.textContent || '').trim() : '';
  if (!nick) return;

  const button = (text, iconName, onClick) => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'tvm-menu-btn';
    const svg = roomUi.icon(doc, iconName);
    if (svg) el.append(svg);
    el.append(doc.createTextNode(text));
    el.addEventListener('click', () => {
      onClick();
      close.click(); // el cuadro se cierra como con cualquiera de sus botones
    });
    return el;
  };

  const added = [];

  /*
   * Silenciar, en cambio, es para cualquiera: no depende de que el otro tenga
   * nada instalado, porque el que deja de leerlo sos vos y en tu pantalla.
   * A vos mismo no, que no tiene sentido.
   */
  if (nick !== myNick()) {
    const muted = isMuted(nick);
    added.push(button(muted ? 'Dejar de silenciar' : 'Silenciar en el chat', muted ? 'unmute' : 'mute', () => {
      ipcRenderer.send('game:mute', { nick, muted: !muted });
      notify(muted ? `Vuelve a verse lo que escribe ${nick}` : `Silenciado: ${nick}`, 'ok');
    }));
  }

  if (!added.length) return;
  // Una raya separa lo de HaxBall (admin, echar) de lo del cliente.
  const sep = doc.createElement('div');
  sep.className = 'tvm-menu-sep';
  close.before(sep, ...added);
}

/* ------------------------------------------------------------------ *
 * El cuadro de echar
 * ------------------------------------------------------------------ *
 * El de HaxBall dice «Ban from rejoining: No» en un botón que hay que leer para
 * saber qué hace, y confirma con «Kick» aunque se esté baneando. Sin tocar nada
 * de cómo funciona (los clics siguen yendo a SUS botones, que es de lo que
 * depende `moderateOne`), se le pone un interruptor que se ve prendido o
 * apagado, y el botón de confirmar dice lo que va a pasar.
 *
 * El estado se deduce del texto de `ban-text`: el cuadro nace siempre en «No»
 * (`this.Tj(!1)`), así que lo que haya al abrirlo es el apagado. No se compara
 * contra «Yes»: la traducción lo cambia.
 */
const kickWatched = new WeakSet();

function watchKickDialog(doc) {
  if (kickWatched.has(doc)) return;
  kickWatched.add(doc);
  // El cuadro lo abre el «Echar» del menú del jugador, adentro de un clic: se
  // mira un turno después, igual que el menú. Nada de observar la vista entera.
  doc.addEventListener('click', () => {
    setTimeout(() => safe(enhanceKickDialog, doc), 0);
  });
}

function enhanceKickDialog(doc) {
  const dialog = doc.querySelector('.kick-player-view');
  if (!dialog || dialog.dataset.tvm) return;
  const toggle = dialog.querySelector('button[data-hook="ban-btn"]');
  const text = dialog.querySelector('[data-hook="ban-text"]');
  const confirm = dialog.querySelector('.row > button[data-hook="kick"]') ||
    dialog.querySelector('button[data-hook="kick"]');
  if (!toggle || !text || !confirm) return;
  dialog.dataset.tvm = '1';

  const off = (text.textContent || '').trim();
  const kickLabel = confirm.textContent;

  const knob = doc.createElement('span');
  knob.className = 'tvm-switch';
  knob.setAttribute('aria-hidden', 'true');
  toggle.classList.add('tvm-has-switch');
  toggle.append(knob);

  const paint = () => {
    const on = (text.textContent || '').trim() !== off;
    dialog.classList.toggle('tvm-ban-on', on);
    toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    // El texto del botón, no su manejador: el clic lo sigue atendiendo HaxBall.
    confirm.textContent = on ? 'Banear' : kickLabel;
  };
  // Después del de HaxBall, que es el que cambia el texto.
  toggle.addEventListener('click', () => setTimeout(paint, 0));
  paint();
}

/**
 * Mete los botones de moderación en el panel de equipos de la sala, junto a
 * Auto/Rand/Reset que ya trae HaxBall. Es donde el host los busca.
 */
/**
 * Los grupos de la moderación en lote. `who` es cómo se dice en el título del
 * botón: «Banear al equipo rojo» se entiende sin mirar la fila.
 */
const MOD_GROUPS = [
  { team: null, label: 'Todos', who: 'a toda la sala' },
  { team: 'red', label: 'Rojo', who: 'al equipo rojo' },
  { team: 'blue', label: 'Azul', who: 'al equipo azul' },
  { team: 'spec', label: 'Espec.', who: 'a los espectadores' }
];

function injectRoomTools(doc) {
  const tools = doc.querySelector('.room-view > .container > .teams > .tools');
  if (!tools) return;

  // Sin permisos no tiene sentido mostrarlos
  if (!isAdmin(doc)) {
    tools.querySelector('.tvm-tools')?.remove();
    return;
  }

  let box = tools.querySelector('.tvm-tools');
  if (!box) {
    box = buildRoomTools(doc);
    tools.append(box);
  }
  countRoomTools(doc, box);
}

/*
 * Una fila por grupo: a quién, cuántos son, y los dos botones.
 *
 * Antes eran dos botones sueltos que siempre alcanzaban a la sala entera.
 * Vaciar un equipo es lo que de verdad hace falta cuando se te mete media sala
 * en rojo, y hacerlo a mano son dos cuadros por jugador.
 */
function buildRoomTools(doc) {
  const box = doc.createElement('div');
  box.className = 'tvm-tools';

  const head = doc.createElement('div');
  head.className = 'tvm-tools__head';
  const shield = roomUi.icon(doc, 'shield');
  if (shield) head.append(shield);
  head.append(doc.createTextNode('Moderación'));
  box.append(head);

  for (const group of MOD_GROUPS) {
    const line = doc.createElement('div');
    line.className = 'tvm-tools__row';
    line.dataset.team = group.team || 'all';

    const who = doc.createElement('span');
    who.className = `tvm-tools__who tvm-tools__who--${group.team || 'all'}`;
    if (group.team) {
      const dot = doc.createElement('i');
      dot.className = 'tvm-tools__dot';
      who.append(dot);
    }
    const label = doc.createElement('span');
    label.className = 'tvm-tools__label';
    label.textContent = group.label;
    const count = doc.createElement('span');
    count.className = 'tvm-tools__count';
    who.append(label, count);
    line.append(who);

    for (const action of ['kick', 'ban']) {
      const verb = action === 'ban' ? 'Banear' : 'Expulsar';
      const button = modButton(doc, action, `${verb} ${group.who}`);
      button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const n = moderationTargets(doc, group.team).length;
        armOrRun(button, {
          marks: [line],
          label,
          prompt: `¿${action === 'ban' ? 'Banear' : 'Echar'} ${n}?`,
          leaveFrom: line
        }, () => moderateAll(action, group.team));
      });
      line.append(button);
    }
    box.append(line);
  }
  return box;
}

/** A quiénes alcanzaría un lote: todos los del grupo menos vos. */
function moderationTargets(doc, team) {
  return playerRows(doc, team).filter((row) => !isSelfRow(row));
}

/**
 * Cuántos hay en cada grupo, y los botones apagados donde no hay nadie. Corre
 * con cada repaso de la sala (ver `watchRoomPanel`), que ya va agrupado: toca
 * el DOM sólo si el número cambió.
 */
function countRoomTools(doc, box) {
  for (const line of box.querySelectorAll('.tvm-tools__row')) {
    if (armedAct && armedAct.marks.includes(line)) continue; // está preguntando
    const team = line.dataset.team === 'all' ? null : line.dataset.team;
    const n = moderationTargets(doc, team).length;
    const count = line.querySelector('.tvm-tools__count');
    const text = String(n);
    if (count && count.textContent !== text) count.textContent = text;
    for (const button of line.querySelectorAll('button.tvm-act')) {
      if (button.disabled !== (n === 0)) button.disabled = n === 0;
    }
  }
}

let roomObserver = null;
let roomRefreshTimer = null;
let roomPollTimer = null;

/**
 * La lista de jugadores cambia sola (entra gente, cambian de equipo), así que
 * los botones hay que reponerlos. Se observa el contenedor de la sala.
 *
 * El repaso va agrupado: dentro de la sala, el ping de cada jugador se reescribe
 * una vez por segundo, así que el observador se dispara decenas de veces por
 * segundo y sin esto cada una recorría la lista entera reponiendo botones que ya
 * estaban puestos.
 */
function watchRoomPanel(doc) {
  stopRoomPanel();
  watchPlayerMenu(doc);
  watchKickDialog(doc);
  let watched = null;

  const refresh = () => {
    roomRefreshTimer = null;
    safe(noteRecButton, doc);
    safe(injectRoomTools, doc);
    safe(injectPlayerActions, doc);
    // La lista se rehace sola cuando entra o sale gente: las marcas se vuelven
    // a poner acá, y no cuando llega el latido, que es cada treinta segundos.
    safe(paintPeers, doc);
    safe(paintRowAvatars, doc);
  };

  /*
   * Dos velocidades, y esto es el punto.
   *
   * Al cambiar de equipo, HaxBall NO mueve tu fila: cada lista lleva su propio
   * mapa de filas por jugador, así que te borra de una y te construye una fila
   * nueva en la otra. La nueva viene pelada, sin el escudo ni el diamante, y
   * con un solo camino agrupado a 250 ms se veía el bache — la fila aparecía
   * primero desnuda y las marcas caían un cuarto de segundo después.
   *
   * Los 250 ms tienen que quedar igual para lo demás: dentro de la sala el ping
   * de cada jugador se reescribe una vez por segundo, así que el observador se
   * dispara decenas de veces por segundo y sin el freno cada una recorrería la
   * lista entera.
   *
   * La salida es no frenar lo que sí es un cambio de lista. Se distingue solo:
   * reescribir un ping cambia un NODO DE TEXTO, agregar o sacar un jugador
   * cambia un ELEMENTO `.player-list-item`. Filtrando por eso, el repintado sale
   * en el mismo cuadro y el resto sigue agrupado.
   */
  roomObserver = new MutationObserver((records) => {
    // Jugando, HaxBall saca la sala de la pantalla pero sigue reescribiendo los
    // pings de esa lista suelta: sin este corte, el repaso corría cuatro veces
    // por segundo en pleno partido sobre algo que no se ve.
    if (!watched || !watched.isConnected) {
      // Lo único que no espera: si entró alguien, se piden sus datos ya, así al
      // volver a la sala su fila sale con las marcas puestas.
      if (records.some(changesPlayerList)) safe(askForPeers);
      return;
    }
    if (records.some(changesPlayerList)) {
      safe(paintPeers, doc);
      safe(paintRowAvatars, doc);
      safe(injectPlayerActions, doc);
      // Puede haber entrado alguien con el cliente: `peers` es de la respuesta
      // del latido anterior y no lo incluye todavía.
      safe(askForPeers);
    }
    // Si lo único que cambió fueron pings (texto), no hay nada que reponer: el
    // repaso de cada segundo (`tick`) cubre lo demás. Antes cada tanda de pings
    // disparaba el repaso completo cuatro veces por segundo, y con el menú de la
    // sala abierto en plena partida eso le sacaba cuadros al juego.
    if (records.every(onlyText)) return;
    if (roomRefreshTimer) return;
    roomRefreshTimer = setTimeout(refresh, 250);
  });

  /*
   * El contenedor se busca en un temporizador y no una sola vez.
   *
   * Antes se resolvía al entrar a la sala y listo, y de ahí salían las marcas
   * que a veces no aparecían: si la vista pasaba a `room` un instante antes de
   * que HaxBall montara el contenedor, no había a qué engancharse y ya no se
   * pintaba más nada; y cuando HaxBall lo REEMPLAZA —al empezar y al terminar
   * la partida— el observador se quedaba mirando un nodo que ya no estaba en la
   * pantalla, así que todo lo que pasara después no se veía.
   *
   * El repintado de cada vuelta es la red de seguridad para lo que se escape:
   * si ya está puesto no toca nada, y treinta filas una vez por segundo no le
   * cuestan nada a nadie — encima esto sólo corre en la sala, nunca jugando.
   */
  const tick = () => {
    const container = doc.querySelector('.room-view > .container');
    if (container && container !== watched) {
      watched = container;
      roomObserver.disconnect();
      roomObserver.observe(container, { childList: true, subtree: true });
      refresh();
      // Queda dicho en el log: es la línea que separa "no se enganchó" de "se
      // enganchó y algo más falla", que sin esto había que adivinar.
      log('info', 'lista de la sala enganchada', 'sala');
    } else if (container) {
      // Sólo con la sala a la vista: jugando no hay lista que repintar, y esto
      // corre en el proceso del juego mientras se está jugando.
      safe(paintPeers, doc);
      safe(paintRowAvatars, doc);
    }
    roomPollTimer = setTimeout(tick, 1000);
  };
  tick();
}

/**
 * ¿Esta mutación agregó o sacó una fila de jugador?
 *
 * Lo que se pinta después son las filas, así que no alcanza con mirar los nodos
 * agregados: al cambiar de equipo hay un `remove()` de un lado y un `append()`
 * del otro, y pueden llegar en tandas distintas.
 *
 * No dispara con lo que agregamos NOSOTROS —las marcas y los botones son
 * `<span>`, no filas—, así que repintar acá adentro no se llama a sí mismo.
 */
/** Una mutación que sólo cambia texto (el ping que se reescribe). */
function onlyText(record) {
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) if (node.nodeType === 1) return false;
  }
  return true;
}

function changesPlayerList(record) {
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) {
      // El ping reescribe su `textContent`: eso es un nodo de texto, no un
      // elemento. Es la mutación que hay que dejar pasar de largo.
      if (node.nodeType !== 1) continue;
      if (node.classList && node.classList.contains('player-list-item')) return true;
      // La lista entera puede aparecer de una, con las filas adentro.
      if (node.querySelector && node.querySelector('.player-list-item')) return true;
    }
  }
  return false;
}

/* ── Pedir peers frescos cuando cambia la lista ──────────────────────── *
 *
 * Las marcas se pintan con lo que hay en `peers`, y `peers` sólo se renueva
 * cuando contesta el latido de presencia, que es cada treinta segundos. Entrar
 * vos a una sala ya disparaba un latido en el acto (ver `game:room-info` en
 * `main.js`); que entre OTRO no disparaba ninguno, así que su escudo tardaba
 * hasta medio minuto en aparecer.
 *
 * Va agrupado porque esto se dispara bastante más seguido que «entró alguien»:
 * al cambiar de equipo HaxBall no mueve la fila, la destruye y la rehace (ver
 * el comentario de las dos velocidades en `watchRoomPanel`). El freno de verdad
 * —el que protege al sitio— está del otro lado, en `main.js`: acá sólo se junta
 * la ráfaga.
 */
const PEERS_ASK_MS = 4000;
let peersAskTimer = null;
let peersAskedAt = 0;

function askForPeers() {
  if (peersAskTimer) return;
  const wait = Math.max(0, PEERS_ASK_MS - (Date.now() - peersAskedAt));
  peersAskTimer = setTimeout(() => {
    peersAskTimer = null;
    peersAskedAt = Date.now();
    ipcRenderer.send('game:peers-stale');
  }, wait);
}

function stopRoomPanel() {
  clearTimeout(roomRefreshTimer);
  clearTimeout(roomPollTimer);
  // Sin esto queda un pedido en vuelo para una sala de la que ya te fuiste.
  clearTimeout(peersAskTimer);
  roomRefreshTimer = null;
  roomPollTimer = null;
  peersAskTimer = null;
  if (!roomObserver) return;
  roomObserver.disconnect();
  roomObserver = null;
}

/* ------------------------------------------------------------------ *
 * Mapas guardados: buscador, carpetas y renombrar
 * ------------------------------------------------------------------ *
 * HaxBall guarda los estadios que te bajás en IndexedDB, base `stadiums`:
 *
 *   files ─ el `.hbs` entero, con clave autoincremental
 *   meta  ─ { id, name }, donde `id` es la clave del archivo
 *
 * Y el selector arma cada fila así (sacado de su propio bundle):
 *
 *   ml(nombre, cargar, borrar) {
 *     d.textContent = nombre; d.className = "elem";
 *     if (borrar != null) d.classList.add("custom");   // los tuyos
 *   }
 *   zi(lista) { primero los de fábrica, después los de `meta.getAll()` }
 *
 * De ahí salen las dos cosas que hacían falta: los mapas guardados son
 * `.elem.custom`, y van en el MISMO orden que `meta.getAll()` —que IndexedDB
 * devuelve por clave ascendente—. Así cada fila se empareja con su registro sin
 * adivinar.
 *
 * El emparejamiento igual se VERIFICA por nombre antes de habilitar nada: si
 * algún día HaxBall cambia el orden o mete filas nuevas, esto se apaga solo y
 * deja andando el buscador, que sólo mira texto. Renombrar el mapa equivocado
 * sería mucho peor que quedarse corto.
 *
 * La carpeta se guarda en el propio registro de `meta`, en un campo nuestro.
 * HaxBall sólo hace `add` y `delete` sobre ese almacén —nunca lo reescribe—,
 * así que el campo sobrevive solo y no hace falta un archivo aparte que se
 * pueda desincronizar de la base.
 */

const STADIUM_DB = 'stadiums';
const STADIUM_DB_VERSION = 1;

/** El campo nuestro adentro del registro de HaxBall. */
const FOLDER_FIELD = 'tvmFolder';

/** Un pedido a IndexedDB como promesa. */
function ask(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('el pedido a la base falló'));
  });
}

/**
 * Abre la base de estadios del juego.
 *
 * El esquema que se crea es EXACTAMENTE el de HaxBall: si el jugador todavía no
 * guardó ningún mapa la base no existe, y crearla distinta se la rompería a él.
 */
function openStadiums(win) {
  return new Promise((resolve, reject) => {
    if (!win || !win.indexedDB) return reject(new Error('esta ventana no tiene IndexedDB'));
    const request = win.indexedDB.open(STADIUM_DB, STADIUM_DB_VERSION);
    request.onerror = () => reject(request.error || new Error('no se pudo abrir la base de estadios'));
    request.onblocked = () => reject(new Error('la base de estadios está ocupada'));
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { autoIncrement: true });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
  });
}

/*
 * Cerrar la base SIEMPRE, y por eso todo lo de acá abajo va con `finally`.
 * HaxBall la abre y la cierra en cada operación, y su borrado se cancela solo
 * (`onblocked`) si alguien la dejó abierta: una conexión nuestra colgada le
 * rompería el botón Delete.
 */

async function readStadiums(win) {
  const db = await openStadiums(win);
  try {
    return (await ask(db.transaction(['meta']).objectStore('meta').getAll())) || [];
  } finally {
    db.close();
  }
}

async function saveStadiumFolder(win, record, folder) {
  const db = await openStadiums(win);
  try {
    const next = { ...record };
    if (folder) next[FOLDER_FIELD] = folder;
    else delete next[FOLDER_FIELD];
    await ask(db.transaction(['meta'], 'readwrite').objectStore('meta').put(next));
    return next;
  } finally {
    db.close();
  }
}

/**
 * Renombra un mapa en los DOS lugares donde vive su nombre.
 *
 * `meta` es lo que se ve en esta lista. Adentro del archivo hay otro nombre, y
 * ese es el que HaxBall anuncia al cargar el estadio en una sala y el que viaja
 * si lo exportás. Cambiar sólo el primero deja el mapa llamándose distinto
 * según dónde lo mires.
 *
 * @returns {Promise<{record: object, deep: boolean}>} `deep` dice si se pudo
 *          tocar también el archivo.
 */
async function renameStadium(win, record, name) {
  const db = await openStadiums(win);
  try {
    const tx = db.transaction(['meta', 'files'], 'readwrite');
    const next = { ...record, name };
    await ask(tx.objectStore('meta').put(next));

    const file = await ask(tx.objectStore('files').get(record.id));
    const rewritten = renameInsideFile(file, name);
    if (rewritten !== null) await ask(tx.objectStore('files').put(rewritten, record.id));
    return { record: next, deep: rewritten !== null };
  } finally {
    db.close();
  }
}

/**
 * El `.hbs` es JSON de texto: HaxBall lo lee con `readAsText` y avisa del error
 * con el número de línea.
 *
 * Devuelve null —y entonces no se toca el archivo— cuando no se lo puede leer
 * con seguridad. El selector acepta también `.json5`, que admite comentarios y
 * comas colgadas y no pasa por `JSON.parse`: en ese caso vale mucho más dejar
 * el archivo intacto y renombrar sólo la lista que escribirlo mal y que el mapa
 * deje de cargar.
 */
function renameInsideFile(text, name) {
  if (typeof text !== 'string') return null;
  try {
    const map = JSON.parse(text);
    if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
    map.name = name;
    return JSON.stringify(map);
  } catch {
    return null;
  }
}

/** Minúsculas y sin tildes: buscar "muro" tiene que encontrar "Murõ". */
function foldText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/* ── Carpetas de verdad, no un filtro ────────────────────────────────────
 *
 * Se navegan como en el explorador: doble click entra, `..` sube, las migas de
 * arriba saltan a cualquier nivel, y los mapas se arrastran adentro.
 *
 * Dónde vive cada cosa:
 *
 *   · La carpeta de CADA MAPA va en su registro de `meta`, en un campo nuestro.
 *     HaxBall sólo hace `add` y `delete` sobre ese almacén —nunca lo reescribe—,
 *     así que el campo sobrevive solo.
 *   · La LISTA de carpetas va aparte, en el `localStorage` del juego. Hace falta
 *     porque una carpeta vacía no está en ningún mapa, y no puede ir como un
 *     registro más de `meta`: el selector de HaxBall recorre `meta.getAll()` y
 *     le armaría una fila de mapa fantasma.
 *
 * Las rutas son texto con `/`, así que las carpetas anidan sin código extra.
 *
 * Los mapas que trae HaxBall van todos juntos en una carpeta que no se guarda en
 * ningún lado: no están en la base —no tienen registro donde anotar nada— pero
 * sí se distinguen solos, porque el selector les pone `.elem` sin `custom`.
 */

/** Carpeta donde van los mapas que trae HaxBall. No se guarda: se deduce. */
const BUILTIN_FOLDER = 'Mapas de HaxBall';

/** La lista de carpetas, incluidas las vacías. */
const FOLDERS_KEY = 'tvm_map_folders';

/** Sin barras de sobra ni espacios en los bordes. */
function cleanPath(value) {
  return String(value || '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

function parentPath(path) {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

function leafName(path) {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? path : path.slice(cut + 1);
}

function readFolders(win) {
  try {
    const raw = win.localStorage.getItem(FOLDERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map(cleanPath).filter(Boolean))];
  } catch {
    return [];
  }
}

function writeFolders(win, list) {
  try {
    win.localStorage.setItem(FOLDERS_KEY, JSON.stringify([...new Set(list.filter(Boolean))]));
  } catch (err) {
    log('warn', `no se pudo guardar la lista de carpetas: ${err.message}`, 'mapas');
  }
}

/** Las carpetas que cuelgan DIRECTO de `path`, no las nietas. */
function childFolders(all, path) {
  const prefix = path ? `${path}/` : '';
  const out = new Set();
  for (const folder of all) {
    if (!folder.startsWith(prefix)) continue;
    const rest = folder.slice(prefix.length);
    if (!rest) continue;
    out.add(prefix + rest.split('/')[0]);
  }
  return [...out].sort((a, b) => leafName(a).localeCompare(leafName(b), 'es'));
}

let pickerObserver = null;
let pickerPollTimer = null;

/**
 * Vigila el contenedor de diálogos, que es donde HaxBall monta el selector.
 *
 * Observar ese contenedor y no el documento entero es lo que hace que esto sea
 * barato: sólo cambia cuando se abre o se cierra un diálogo, nunca mientras se
 * juega. `subtree` hace falta igual porque la lista se llena DESPUÉS de montado
 * el diálogo — `zi()` la completa cuando vuelve `meta.getAll()`.
 */
function watchStadiumPicker(doc) {
  stopStadiumPicker();
  let watched = null;

  const sweep = () => {
    const view = doc.querySelector('.pick-stadium-view');
    if (view) safe(enhanceStadiumPicker, view, doc);
  };

  pickerObserver = new MutationObserver(sweep);

  // El contenedor se busca en un temporizador por lo mismo que la lista de la
  // sala: puede no estar montado todavía cuando la vista cambia.
  const tick = () => {
    const popups = doc.querySelector('[data-hook="popups"]');
    if (popups && popups !== watched) {
      watched = popups;
      pickerObserver.disconnect();
      pickerObserver.observe(popups, { childList: true, subtree: true });
    }
    sweep();
    pickerPollTimer = setTimeout(tick, 1000);
  };
  tick();
}

function stopStadiumPicker() {
  clearTimeout(pickerPollTimer);
  pickerPollTimer = null;
  if (!pickerObserver) return;
  pickerObserver.disconnect();
  pickerObserver = null;
}

function enhanceStadiumPicker(view, doc) {
  const list = view.querySelector('.list');
  if (!list) return;

  if (!view.dataset.tvmMaps) {
    view.dataset.tvmMaps = '1';
    buildPickerTools(view, doc, list);
  }

  // La lista se llena sola un rato después de montarse el diálogo, así que hay
  // que volver a emparejar cuando cambia la cantidad de filas de HaxBall (las
  // nuestras no cuentan: las ponemos y sacamos nosotros en cada repintado).
  const count = list.querySelectorAll('.elem:not(.tvm-row)').length;
  if (view.dataset.tvmCount === String(count)) return;
  view.dataset.tvmCount = String(count);
  if (count) syncStadiumRecords(view, doc);
}

/** El nombre de una fila, sin la etiqueta de carpeta que le colgamos nosotros. */
function mapNameOf(item) {
  if (item.dataset.tvmName) return item.dataset.tvmName;
  const first = item.firstChild;
  const raw = first && first.nodeType === 3 ? first.nodeValue : item.textContent;
  return String(raw || '').trim();
}

/**
 * Repinta una fila de mapa. `folder` sólo se pasa cuando hay que decir DÓNDE
 * está: navegando ya se sabe, pero un resultado de búsqueda puede venir de
 * cualquier carpeta.
 */
function paintMapItem(item, doc, folder) {
  item.textContent = item.dataset.tvmName || mapNameOf(item);
  if (!folder) return;
  const tag = doc.createElement('span');
  tag.className = 'tvm-maps__tag';
  tag.textContent = folder;
  item.append(tag);
}

const FOLDER_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const UP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';

/** Una fila nuestra: `..` para subir, o una carpeta. */
function makeFolderRow(doc, kind, path, label) {
  const row = doc.createElement('div');
  // `elem` a propósito: hereda el alto, el hover y el resaltado de HaxBall.
  row.className = 'elem tvm-row';
  row.dataset.tvmKind = kind;
  row.dataset.tvmPath = path;
  row.innerHTML = kind === 'up' ? UP_SVG : FOLDER_SVG;
  row.append(doc.createTextNode(label));
  return row;
}

function buildPickerTools(view, doc, list) {
  const tools = {
    list,
    path: '',
    records: null,
    items: new Map(),
    folders: [],
    builtins: [],
    paired: false
  };
  view.__tvmMaps = tools;

  const bar = doc.createElement('div');
  bar.className = 'tvm-maps';

  const crumbs = doc.createElement('div');
  crumbs.className = 'tvm-maps__crumbs';

  const search = doc.createElement('input');
  search.type = 'search';
  search.className = 'tvm-maps__search';
  search.placeholder = 'Buscar mapa…';

  const editor = doc.createElement('form');
  editor.className = 'tvm-maps__edit';
  editor.hidden = true;
  const field = doc.createElement('input');
  field.type = 'text';
  field.className = 'tvm-maps__field';
  const accept = doc.createElement('button');
  accept.type = 'submit';
  accept.textContent = 'Guardar';
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancelar';
  editor.append(field, accept, cancel);

  bar.append(crumbs, search, editor);
  // Arriba del `.splitter` y no adentro: el splitter reparte a lo ancho la
  // lista y la botonera, y meterle un tercer hijo le rompería ese reparto.
  view.insertBefore(bar, view.querySelector('.splitter'));

  tools.crumbs = crumbs;
  tools.search = search;

  const buttons = view.querySelector('.buttons');
  const folderBtn = doc.createElement('button');
  folderBtn.type = 'button';
  folderBtn.className = 'tvm-maps__btn';
  folderBtn.textContent = 'Nueva carpeta';
  const rename = doc.createElement('button');
  rename.type = 'button';
  rename.className = 'tvm-maps__btn';
  rename.textContent = 'Renombrar';
  const remove = buttons && buttons.querySelector('[data-hook="delete"]');
  if (remove) {
    remove.after(folderBtn);
    folderBtn.after(rename);
  } else if (buttons) {
    buttons.prepend(folderBtn, rename);
  }

  /*
   * Los botones de HaxBall siguen apuntando a lo último que él seleccionó.
   *
   * Al elegir una fila NUESTRA se le saca el resaltado a la suya, pero su
   * selección interna no se puede tocar desde afuera: sin esto, `Pick` cargaría
   * el mapa de antes. Se apagan, y él mismo los vuelve a encender en cuanto se
   * clickea una fila suya, que es cuando corre su `Xg()`.
   */
  const setGameButtons = (on) => {
    for (const hook of ['pick', 'delete', 'export']) {
      const el = buttons && buttons.querySelector(`[data-hook="${hook}"]`);
      if (el) el.disabled = !on;
    }
  };

  const pickedFolder = () => list.querySelector('.tvm-row.selected[data-tvm-kind="folder"]:not([data-tvm-builtin])');
  const pickedMap = () => list.querySelector('.elem.custom.selected');

  const refreshButtons = () => {
    rename.disabled = !tools.paired || (!pickedMap() && !pickedFolder());
    // Adentro de la carpeta de HaxBall no se crean subcarpetas: sus mapas no
    // tienen dónde anotar que están en una.
    folderBtn.disabled = !tools.paired || tools.path === BUILTIN_FOLDER;
  };
  tools.refreshButtons = refreshButtons;

  let mode = null;
  const closeEditor = () => {
    mode = null;
    editor.hidden = true;
    field.value = '';
  };
  const openEditor = (next) => {
    mode = next;
    editor.hidden = false;
    if (next === 'folder') {
      field.value = '';
      field.placeholder = 'Nombre de la carpeta nueva';
    } else {
      const folder = pickedFolder();
      field.value = folder ? leafName(folder.dataset.tvmPath) : (pickedMap() || {}).dataset.tvmName || '';
      field.placeholder = folder ? 'Nombre de la carpeta (vacío la saca)' : 'Nombre del mapa';
    }
    field.focus();
    field.select();
  };

  folderBtn.addEventListener('click', () => openEditor('folder'));
  rename.addEventListener('click', () => openEditor('rename'));
  cancel.addEventListener('click', closeEditor);

  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    const what = mode;
    const value = field.value.trim();
    const folder = pickedFolder();
    const map = pickedMap();
    closeEditor();
    if (what === 'folder') createFolder(view, doc, value);
    else if (folder) renameFolder(view, doc, folder.dataset.tvmPath, value);
    else if (map) renameMap(view, doc, map, value);
  });

  /*
   * Las teclas no pueden salir de estos campos.
   *
   * HaxBall escucha el teclado en el documento para moverse y para el chat, así
   * que sin esto escribir el nombre de un mapa le manda cada letra al juego —y
   * el `Escape` del editor le cerraría el diálogo entero.
   */
  const swallow = (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && event.type === 'keydown') {
      event.preventDefault();
      closeEditor();
    }
  };
  for (const el of [search, field]) {
    for (const type of ['keydown', 'keyup', 'keypress']) el.addEventListener(type, swallow, true);
  }

  search.addEventListener('input', () => renderPicker(view, doc));

  list.addEventListener('click', (event) => {
    const row = event.target.closest && event.target.closest('.elem');
    if (!row) return;
    if (row.classList.contains('tvm-row')) {
      for (const el of list.querySelectorAll('.elem.selected')) el.classList.remove('selected');
      row.classList.add('selected');
      setGameButtons(false);
    } else {
      // Fila de HaxBall: la marca vuelve a ser suya y sus botones también.
      for (const el of list.querySelectorAll('.tvm-row.selected')) el.classList.remove('selected');
    }
    setTimeout(refreshButtons, 0);
  });

  list.addEventListener('dblclick', (event) => {
    const row = event.target.closest && event.target.closest('.tvm-row');
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    goToFolder(view, doc, row.dataset.tvmKind === 'up' ? parentPath(tools.path) : row.dataset.tvmPath);
  });

  refreshButtons();
}

function goToFolder(view, doc, path) {
  const tools = view.__tvmMaps;
  if (!tools) return;
  tools.path = path || '';
  tools.search.value = '';
  renderPicker(view, doc);
  tools.refreshButtons();
}

async function syncStadiumRecords(view, doc) {
  const tools = view.__tvmMaps;
  if (!tools) return;

  let records;
  try {
    records = await readStadiums(doc.defaultView);
  } catch (err) {
    log('warn', `no se pudo leer los mapas guardados: ${err.message}`, 'mapas');
    return;
  }

  const items = [...tools.list.querySelectorAll('.elem.custom')];
  const paired = records.length === items.length &&
    items.every((item, i) => records[i] && mapNameOf(item) === records[i].name);

  tools.paired = paired;
  tools.records = paired ? records : null;
  tools.items = new Map();
  tools.builtins = [...tools.list.querySelectorAll('.elem:not(.custom):not(.tvm-row)')];

  if (!paired) {
    log(
      'warn',
      `la lista de mapas no coincide con la base (${items.length} a la vista, ${records.length} guardados): ` +
      'queda el buscador, pero las carpetas y el renombrar se apagan',
      'mapas'
    );
    tools.folders = [];
    tools.path = '';
  } else {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const record = records[i];
      item.dataset.tvmId = String(record.id);
      item.dataset.tvmName = record.name;
      item.dataset.tvmFolder = cleanPath(record[FOLDER_FIELD] || '');
      item.draggable = true;
      tools.items.set(String(record.id), item);
      wireDragSource(item);
    }
    // Las carpetas guardadas MÁS las que algún mapa esté usando: si la lista se
    // borrara, las carpetas con mapas adentro siguen existiendo igual.
    tools.folders = [...new Set([
      ...readFolders(doc.defaultView),
      ...records.map((record) => cleanPath(record[FOLDER_FIELD] || '')).filter(Boolean)
    ])];
  }

  tools.refreshButtons();
  renderPicker(view, doc);
}

function wireDragSource(item) {
  if (item.dataset.tvmDrag) return;
  item.dataset.tvmDrag = '1';
  item.addEventListener('dragstart', (event) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', item.dataset.tvmId || '');
    item.classList.add('tvm-maps--dragging');
  });
  item.addEventListener('dragend', () => item.classList.remove('tvm-maps--dragging'));
}

function wireDropTarget(view, doc, row, path) {
  const over = (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    row.classList.add('tvm-maps--drop');
  };
  row.addEventListener('dragenter', over);
  row.addEventListener('dragover', over);
  row.addEventListener('dragleave', () => row.classList.remove('tvm-maps--drop'));
  row.addEventListener('drop', (event) => {
    event.preventDefault();
    row.classList.remove('tvm-maps--drop');
    const id = event.dataTransfer.getData('text/plain');
    if (id) moveMapTo(view, doc, id, path);
  });
}

function renderPicker(view, doc) {
  const tools = view.__tvmMaps;
  if (!tools) return;
  const { list } = tools;
  const term = foldText(tools.search.value);
  // Buscando se muestra todo lo que coincida, venga de donde venga —como el
  // explorador—, así que no hay carpetas en pantalla ni nivel actual.
  const flat = !!term || !tools.paired;

  for (const row of [...list.querySelectorAll('.tvm-row')]) row.remove();

  if (!flat) {
    const rows = [];
    if (tools.path) rows.push(makeFolderRow(doc, 'up', parentPath(tools.path), '..'));
    for (const folder of childFolders(tools.folders, tools.path)) {
      rows.push(makeFolderRow(doc, 'folder', folder, leafName(folder)));
    }
    if (!tools.path && tools.builtins.length) {
      const row = makeFolderRow(doc, 'folder', BUILTIN_FOLDER, BUILTIN_FOLDER);
      // No acepta mapas tuyos: sus filas no tienen registro donde anotar nada.
      row.dataset.tvmBuiltin = '1';
      rows.push(row);
    }
    // Arriba de todo y en orden, como en el explorador.
    for (let i = rows.length - 1; i >= 0; i--) list.prepend(rows[i]);
    for (const row of rows) {
      if (row.dataset.tvmBuiltin) continue;
      wireDropTarget(view, doc, row, row.dataset.tvmKind === 'up' ? parentPath(tools.path) : row.dataset.tvmPath);
    }
  }

  for (const item of list.querySelectorAll('.elem:not(.tvm-row)')) {
    const custom = item.classList.contains('custom');
    const folder = custom ? (item.dataset.tvmFolder || '') : BUILTIN_FOLDER;
    const show = flat ? (!term || foldText(mapNameOf(item)).includes(term)) : folder === tools.path;
    item.classList.toggle('tvm-maps--off', !show);
    // La carpeta se dice sólo cuando no se deduce de dónde estás parado.
    paintMapItem(item, doc, flat && custom ? folder : '');
  }

  paintCrumbs(view, doc);

  /*
   * La lista vive dentro de un PerfectScrollbar que HaxBall se guarda para sí
   * (`this.bm`), así que no se le puede pedir un `update()`. Cambiar las filas
   * cambia el alto y su barra queda desfasada hasta que algo la recalcule; un
   * evento de scroll alcanza. Si ni eso lo tomara, el desplazamiento nativo
   * sigue andando igual: lo único que se vería raro es el tamaño del pulgar.
   */
  list.dispatchEvent(new Event('scroll'));
}

function paintCrumbs(view, doc) {
  const tools = view.__tvmMaps;
  const crumbs = tools.crumbs;
  crumbs.replaceChildren();
  if (!tools.paired) return;

  const add = (label, path, last) => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'tvm-maps__crumb';
    el.textContent = label;
    el.disabled = last;
    el.addEventListener('click', () => goToFolder(view, doc, path));
    crumbs.append(el);
  };

  const parts = tools.path ? tools.path.split('/') : [];

  /*
   * En la raíz no se dibuja nada. Una miga sola que dice «Mapas» y no lleva a
   * ningún lado es una etiqueta suelta arriba del buscador: ocupa una línea
   * para repetir dónde estás, que es el único lugar donde ya se sabe. Adentro
   * de una carpeta sí aparece, porque ahí «Mapas› Torneo» dice algo y el
   * primer tramo es el camino de vuelta.
   */
  if (!parts.length) return;

  add('Mapas', '', false);
  let walked = '';
  parts.forEach((part, i) => {
    walked = walked ? `${walked}/${part}` : part;
    const sep = doc.createElement('span');
    sep.className = 'tvm-maps__sep';
    sep.textContent = '›';
    crumbs.append(sep);
    add(part, walked, i === parts.length - 1);
  });
}

function createFolder(view, doc, name) {
  const tools = view.__tvmMaps;
  if (!tools || !tools.paired) return;
  const leaf = leafName(cleanPath(name));
  if (!leaf) return;

  const path = tools.path ? `${tools.path}/${leaf}` : leaf;
  if (path === BUILTIN_FOLDER) {
    log('warn', `«${BUILTIN_FOLDER}» es la carpeta de los mapas que trae HaxBall: elegí otro nombre`, 'mapas');
    return;
  }
  if (tools.folders.includes(path)) return;

  tools.folders = [...tools.folders, path];
  writeFolders(doc.defaultView, tools.folders);
  renderPicker(view, doc);
}

async function moveMapTo(view, doc, id, path) {
  const tools = view.__tvmMaps;
  if (!tools || !tools.paired) return;
  const record = (tools.records || []).find((one) => String(one.id) === String(id));
  const item = tools.items.get(String(id));
  if (!record || !item) return;
  if ((item.dataset.tvmFolder || '') === path) return;

  try {
    const saved = await saveStadiumFolder(doc.defaultView, record, path);
    Object.assign(record, saved);
    // `Object.assign` no borra: si quedó suelto hay que quitarlo a mano.
    if (!path) delete record[FOLDER_FIELD];
  } catch (err) {
    log('error', `no se pudo mover el mapa: ${err.message}`, 'mapas');
    return;
  }

  item.dataset.tvmFolder = path;
  renderPicker(view, doc);
}

async function renameMap(view, doc, item, value) {
  const tools = view.__tvmMaps;
  if (!tools || !tools.paired || !value) return;
  const record = (tools.records || []).find((one) => String(one.id) === String(item.dataset.tvmId));
  if (!record) return;

  try {
    const out = await renameStadium(doc.defaultView, record, value);
    Object.assign(record, out.record);
    item.dataset.tvmName = value;
    if (!out.deep) {
      log('warn', `«${value}»: el archivo no es JSON legible, así que el nombre cambió sólo en la lista`, 'mapas');
    }
  } catch (err) {
    log('error', `no se pudo renombrar el mapa: ${err.message}`, 'mapas');
    return;
  }

  renderPicker(view, doc);
}

/**
 * Renombra una carpeta y arrastra con ella todo lo que tenga adentro, incluidas
 * las subcarpetas.
 *
 * Con el nombre vacío la carpeta desaparece y sus mapas quedan sueltos en el
 * nivel de arriba. Es a propósito: borrar una carpeta no puede llevarse puestos
 * mapas que costó bajar.
 */
async function renameFolder(view, doc, from, value) {
  const tools = view.__tvmMaps;
  if (!tools || !tools.paired) return;

  const leaf = leafName(cleanPath(value));
  const up = parentPath(from);
  const to = leaf ? (up ? `${up}/${leaf}` : leaf) : '';
  if (to === from) return;
  if (to && to === BUILTIN_FOLDER) {
    log('warn', `«${BUILTIN_FOLDER}» es la carpeta de los mapas que trae HaxBall: elegí otro nombre`, 'mapas');
    return;
  }

  const under = (path) => path === from || path.startsWith(`${from}/`);
  const rebase = (path) => (to ? to + path.slice(from.length) : '');

  try {
    for (const record of tools.records || []) {
      const folder = cleanPath(record[FOLDER_FIELD] || '');
      if (!under(folder)) continue;
      const next = rebase(folder);
      const saved = await saveStadiumFolder(doc.defaultView, record, next);
      Object.assign(record, saved);
      if (!next) delete record[FOLDER_FIELD];
      const item = tools.items.get(String(record.id));
      if (item) item.dataset.tvmFolder = next;
    }
  } catch (err) {
    log('error', `no se pudo renombrar la carpeta: ${err.message}`, 'mapas');
    return;
  }

  const folders = tools.folders.map((path) => (under(path) ? rebase(path) : path)).filter(Boolean);
  if (to) folders.push(to);
  tools.folders = [...new Set(folders)];
  writeFolders(doc.defaultView, tools.folders);

  // Si estabas parado adentro de la que se renombró, te vas con ella.
  if (under(tools.path)) tools.path = rebase(tools.path);

  renderPicker(view, doc);
  tools.refreshButtons();
}

/* ------------------------------------------------------------------ *
 * Quién más tiene el cliente
 * ------------------------------------------------------------------ *
 * HaxBall no transmite nada con lo que reconocer a otro cliente: la sala manda
 * nombre, avatar y posición. Los dos se enteran porque los dos le cuentan al
 * sitio dónde están y reciben la lista del otro (ver `panel.js` y el latido en
 * `main.js`). Acá sólo llega esa lista ya resuelta y se pinta.
 *
 * El único hilo entre una fila de la lista y un cliente es EL NOMBRE: es lo
 * único que HaxBall muestra. Por eso la marca va como hermana del nombre y
 * nunca adentro — meterle un hijo cambiaría el `textContent` con el que se
 * emparejan las filas en la pasada siguiente.
 */

/** nick → { vip, cosmetics }. Lo que mandó el último latido. */
let peers = new Map();

/** Las fuentes que el sitio deja elegir, y con qué se dibuja cada una. */
const PEER_FONTS = {
  outfit: 'Outfit, system-ui, sans-serif',
  mono: 'ui-monospace, Consolas, monospace',
  serif: 'Georgia, "Times New Roman", serif',
  round: '"Comic Sans MS", "Segoe UI", sans-serif',
  impact: 'Impact, "Arial Black", sans-serif'
};

/**
 * Los colores que puede elegir un VIP para su fila.
 *
 * Es una lista cerrada y no un color libre a propósito: esto lo dibuja la
 * pantalla de OTRA persona, así que un valor raro sería un problema de ella. El
 * que viaja por la red es el `id` nada más; el CSS lo pone cada cliente.
 *
 * Los ids tienen que ser los mismos en los tres lados: acá, en la interfaz
 * (`app.js`) y en el sitio, que es el que los valida (`client.routes.js`).
 *
 * Son dos tonos por color —uno claro y uno pleno— y no una cadena de CSS: con
 * los tonos sueltos se puede armar el aura, que necesita los mismos colores con
 * distintas transparencias. Van CLAROS porque ahora alumbran sobre el fondo de
 * la lista en vez de taparlo; los de antes iban de medio a oscuro porque
 * rellenaban la fila entera.
 */
const PEER_GRADIENTS = {
  violeta:    { a: '#a78bfa', b: '#7c3aed', text: '#ddd0ff' },
  oceano:     { a: '#7dd3fc', b: '#0ea5e9', text: '#cdeeff' },
  esmeralda:  { a: '#6ee7b7', b: '#10b981', text: '#ccf5e4' },
  fuego:      { a: '#fdba74', b: '#f97316', text: '#ffe0c4' },
  rubi:       { a: '#fda4af', b: '#f43f5e', text: '#ffd7dc' },
  rosa:       { a: '#f9a8d4', b: '#ec4899', text: '#ffd9ed' },
  oro:        { a: '#fde68a', b: '#f59e0b', text: '#ffeeb8' },
  medianoche: { a: '#94a3b8', b: '#475569', text: '#dbe3ec' }
};

/**
 * La fila de un VIP: la receta está en `roomUi.peerLook` y la forma en la hoja
 * de room-ui.js. Acá sólo se decide si el tema es claro, que cambia el tono del
 * nombre.
 *
 * Ojo con `transparent` a secas en un degradado: interpola hacia negro
 * transparente y deja una banda sucia en el medio. Por eso la receta termina
 * siempre en el MISMO color con alfa 0.
 */
function auraStyle(look) {
  return roomUi.peerLook(look, { light: currentPalette().dark === false });
}

/** Las variables que puede dejar puestas `applyPeerLook`, para poder sacarlas. */
const PEER_LOOK_VARS = ['--tvm-vip-bg', '--tvm-vip-bg-hi', '--tvm-vip-edge', '--tvm-vip-name', '--tvm-a-rgb', '--tvm-b-rgb'];
/** Listas cerradas de lo que se puede elegir para la fila (se validan igual en presence.js). */
const PEER_STYLES = new Set(['glass', 'solid', 'outline', 'neon', 'bar', 'minimal', 'galaxia', 'lujo', 'pincel', 'marmol', 'acuarela', 'acuanoche', 'humo']);
const PEER_ICONS = new Set(['⚡', '🔥', '👑', '⭐', '🎯', '🧤', '🐐', '🦁', '🐺', '🚀', '💀', '🍀']);

let selfClub = null;

/**
 * Cartelito propio: el `title` nativo no siempre se muestra dentro del juego, así que
 * lo que lleve `data-tvm-tip` (escudo y nombre de quien está verificado) se dibuja acá.
 */
function installTip(doc) {
  if (doc.__tvmTip) return;
  doc.__tvmTip = true;
  const tip = doc.createElement('div');
  tip.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;display:none;padding:5px 9px;border-radius:6px;'
    + 'font:600 12px/1.2 system-ui,sans-serif;color:#f3e3b4;background:#203860;border:1px solid #d0b878;box-shadow:0 4px 14px rgba(0,0,0,.5);white-space:nowrap';
  (doc.body || doc.documentElement).appendChild(tip);
  const find = (el) => (el && el.closest ? el.closest('[data-tvm-tip]') : null);
  doc.addEventListener('mouseover', (e) => {
    const t = find(e.target);
    if (!t) return;
    tip.textContent = t.dataset.tvmTip;
    tip.style.display = 'block';
    const r = t.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(4, Math.min(r.left, (doc.documentElement.clientWidth || 800) - w - 4))}px`;
    tip.style.top = `${r.bottom + 6}px`;
  }, true);
  doc.addEventListener('mouseout', (e) => { if (find(e.target)) tip.style.display = 'none'; }, true);
}

function setPeers(list) {
  peers = new Map();
  selfClub = null;
  for (const peer of list || []) {
    const nick = String((peer && peer.nick) || '').trim();
    if (peer && peer.self) { selfClub = { name: String(peer.name || ''), noLogo: !!peer.noLogo, soc: !!peer.soc }; continue; }
    if (nick) peers.set(nick, peer);
  }
  const doc = gameDocument();
  if (doc) safe(paintPeers, doc);
  safe(syncPeerDiscs);
  // El cartel del club sale apenas se cumple, esté o no abierto el menú de la sala.
  safe(checkArrival);
}

/*
 * ═══ Estilo de ficha de los demás de TL App ═══
 *
 * Cada uno manda su estilo de ficha en su casillero de la sala (presence.js) y
 * acá se le pinta a SU ficha, igual que el tuyo a la tuya:
 *  · las formas (disc-art.js) se pintan en la textura de su ficha cuando el
 *    juego la arma: cero costo por cuadro;
 *  · los que van encima (burbuja, vidrio, neón…) se dibujan al trazar su ficha,
 *    y sólo esas fichas salen del atajo «figurita» (`__tvmPeerPat`).
 * Para saber de quién es cada ficha y pedir que se rearme cuando llega o cambia
 * un estilo, ver disc-share-patch.js (`__tvmNick` y `__tvmRedo`).
 */
const PEER_OVERLAY = new Set(['sphere', 'glass', 'neon', 'metal', 'bubble', 'target', 'stripes', 'gem', 'cartoon', 'dots']);
/** ¿Hay alguien en la sala con un estilo de los que se dibujan encima? Prende los ganchos que hacen falta. */
let peerFxOn = false;
/** Patrón de la ficha de alguien → su estilo (de los que van encima). */
const peerPatStyle = new WeakMap();
/** Los mismos patrones, para que el atajo «figurita» los deje pasar al dibujo real. */
const peerPatSet = new WeakSet();
/** Nick → la ficha (objeto del juego) y el estilo con que se pintó la última vez. */
const discObjs = new Map();
/** El nick de la ficha cuya textura está armando el juego ahora (lo consume el `fillText`). */
let textureNick = null;

/** ¿Se dibujan los efectos de ficha de los demás? (cuestan en cada cuadro: apagado de entrada). */
function peerFxWanted() { return !!(state.config && state.config.pitch && state.config.pitch.peerFx); }
function peerDiscOf(nick) {
  const p = nick ? peers.get(nick) : null;
  const d = p && p.cosmetics ? p.cosmetics.disc : '';
  if (typeof d !== 'string') return '';
  // Las formas van en la textura (gratis); los efectos de encima sólo si los querés ver.
  if (discArt.has(d)) return d;
  return PEER_OVERLAY.has(d) && peerFxWanted() ? d : '';
}

/*
 * La foto de avatar de alguien de TL App (la baja el proceso principal, ya
 * verificada: ver presence.js). Se decodifica una vez; mientras tanto, null.
 */
const peerAvatarImgs = new Map(); // data URL → { img, ok }
function peerAvatarImg(nick) {
  const p = nick ? peers.get(nick) : null;
  const data = p && p.cosmetics ? p.cosmetics.avatarData : null;
  if (typeof data !== 'string' || data.length > 12000 || !data.startsWith('data:image/jpeg;base64,')) return null;
  let rec = peerAvatarImgs.get(data);
  if (!rec) {
    const img = new Image();
    rec = { img, ok: false };
    img.onload = () => { rec.ok = true; safe(syncPeerDiscs); };
    img.src = data;
    peerAvatarImgs.set(data, rec);
    if (peerAvatarImgs.size > 80) peerAvatarImgs.delete(peerAvatarImgs.keys().next().value);
  }
  return rec.ok ? rec.img : null;
}

/** Lo que tiene que llevar la ficha de alguien: si cambia, se rearma. */
function peerSig(nick) {
  const p = nick ? peers.get(nick) : null;
  return `${peerDiscOf(nick)}|${peerAvatarImg(nick) && p.cosmetics.avatar ? p.cosmetics.avatar : ''}|${clubGlowFor(nick) ? 1 : 0}`;
}

/*
 * «Fichas del club resaltadas» (pitch.clubGlow): un borde dorado adentro de
 * la ficha de cada uno del club. Va pintado en SU textura, que se arma una
 * vez: no cuesta nada por cuadro.
 */
function clubGlowFor(nick) {
  if (!(state.config && state.config.pitch && state.config.pitch.clubGlow) || !nick) return false;
  const p = peers.get(nick);
  return !!(p && !p.self && (p.name || p.soc));
}
function paintClubGlow(ctx) {
  ownDraw++;
  try {
    ctx.save();
    ctx.beginPath();
    ctx.arc(32, 32, 29.5, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ecd593';
    ctx.stroke();
    ctx.restore();
  } finally { ownDraw--; }
}

/** El juego está por armar la textura de una ficha: de quién es. */
function noteDiscObj(obj) {
  const nick = obj && typeof obj.__tvmNick === 'string' ? obj.__tvmNick : '';
  textureNick = nick && !obj.__tvmMine ? nick : null;
  if (!textureNick) return;
  const prev = discObjs.get(textureNick);
  discObjs.set(textureNick, { obj, sig: prev && prev.obj === obj ? prev.sig : '' });
  if (discObjs.size > 64) discObjs.delete(discObjs.keys().next().value);
}

/** La textura ya está armada y tiene su patrón: se anota con qué estilo quedó. */
function notePeerPattern(obj, prop) {
  const nick = obj && typeof obj.__tvmNick === 'string' ? obj.__tvmNick : '';
  if (!nick || obj.__tvmMine) return;
  const style = peerDiscOf(nick);
  const rec = discObjs.get(nick);
  if (rec && rec.obj === obj) rec.sig = peerSig(nick);
  const pat = obj[prop];
  // (Los efectos de los demás ya van en su textura: no hace falta marcar el patrón
  // ni sacarlo del atajo «figurita», que es lo que costaba en cada cuadro.)
  void pat; void style;
}

/** Llegó la sala de nuevo: a las fichas cuyo estilo cambió se les pide rearmarse. */
function syncPeerDiscs() {
  for (const [nick, rec] of discObjs) {
    if (peerSig(nick) !== rec.sig) rec.obj.__tvmRedo = 1;
  }
  let fx = false;
  // Los efectos de los demás van en su textura: nunca hace falta el dibujo por cuadro.
  if (fx !== peerFxOn) { peerFxOn = fx; safe(syncProtoHooks); }
}

/**
 * Vos mismo, como si fueras un peer más.
 *
 * El sitio nunca te devuelve en tu propia lista —ya sabés que estás—, así que tu
 * fila hay que marcarla acá. Y conviene que sea acá: es lo único de todo esto
 * que no depende de internet ni de que el sitio esté al día, así que tu escudo y
 * tus colores se ven aunque la presencia no llegue a ninguna parte.
 */
function selfPeer() {
  const nick = myNick();
  if (!nick) return null;
  const looks = (state.config.vip && state.config.vip.cosmetics) || null;
  // Si el plantel te verificó, tu fila lleva el aura dorada (salvo que un VIP elija otra).
  // Sin degradado elegido, el aura del plantel es la dorada (igual que en la fila de los demás).
  // Un socio lleva el recuadro plateado de socio (el dorado es del plantel).
  const base = selfClub && selfClub.soc ? 'medianoche' : 'oro';
  const cosmetics = (isVipNow() || selfClub) && looks
    ? { ...looks, gradient: looks.gradient || (selfClub ? base : '') }
    : selfClub ? { gradient: base } : null;
  return { nick, vip: isVipNow(), cosmetics, name: selfClub ? selfClub.name : '', noLogo: !!(selfClub && selfClub.noLogo), soc: !!(selfClub && selfClub.soc) };
}

/**
 * Cómo te llamás EN EL JUEGO, que no siempre es cómo te llamás en la config.
 *
 * Manda lo que HaxBall tiene guardado, no lo que el cliente escribió alguna vez:
 * el jugador puede cambiarse el nombre con el botón «Change Nick» de HaxBall, y
 * a partir de ahí el de la config es historia. La fila de la lista dice el
 * nombre nuevo, así que buscarte por el viejo no encuentra nada.
 *
 * (La config se pone al día sola cuando eso pasa —ver el interceptor de
 * `setItem`—, así que las dos fuentes suelen coincidir. El respaldo es para el
 * primer arranque, antes de que HaxBall escriba nada.)
 */
function myNick() {
  const live = String(readStorage(haxball.NICK_KEY) || '').trim();
  return live || (state.config.general.nickname || '').trim();
}

/**
 * Nada de esto se acuerda de lo que hizo la pasada anterior: mira el DOM y lo
 * deja como tiene que estar.
 *
 * Es a propósito. Antes había una marca (`dataset.tvmPeer`) para no repetir
 * trabajo, y cambiando de equipo la insignia desaparecía para siempre: HaxBall
 * mueve la fila de una lista a la otra reusando el elemento, así que la marca
 * seguía puesta pero los hijos ya no estaban. Preguntándole al DOM en vez de a
 * una bandera propia, la fila se arregla sola en la pasada siguiente.
 */
/*
 * ── Llegada del club ────────────────────────────────────────────────────
 *
 * Con tres o más socios verificados en la sala sale, una vez por sala, un
 * cartel arriba con el escudo y los nombres. Es un único elemento que entra,
 * se queda un rato y se va; después se borra entero.
 *
 * La entrada tiene pasos (tarjeta → escudo → título → nombres de a uno →
 * brillo que cruza → línea dorada) pero todo es transform y opacity, una sola
 * vez por sala: lo resuelve el compositor y no toca el dibujo de la cancha.
 * Con «Animaciones» apagado aparece quieto y se va igual.
 */
const arrival = { room: '', shown: false };
const ARRIVAL_MS = 5200;

/*
 * Los del plantel que están en la sala, sacados de la presencia (llega en vivo,
 * ~1 s) y no de la lista de jugadores: esa sólo existe en pantalla con el menú
 * de la sala abierto, y por eso el cartel salía tarde o recién al apretar Esc.
 * Cada uno con su foto, si la compartió.
 */
function clubMembersNow() {
  const out = [];
  const seen = new Set();
  const add = (name, photo) => { if (name && !seen.has(name)) { seen.add(name); out.push({ name, photo: photo || '' }); } };
  if (selfClub && selfClub.name && !selfClub.soc) {
    let mine = '';
    try { mine = sharedAvatar || ''; } catch { mine = ''; }
    add(selfClub.name, mine);
  }
  for (const p of peers.values()) {
    if (!p || !p.name || p.soc) continue;
    const ph = p.cosmetics && typeof p.cosmetics.avatarData === 'string' && p.cosmetics.avatarData.startsWith('data:image/jpeg;base64,') ? p.cosmetics.avatarData : '';
    add(p.name, ph);
  }
  return out;
}
function checkArrival() {
  const doc = gameDocument();
  if (doc) clubArrival(doc, clubMembersNow());
}

/*
 * ── Llegada del club ────────────────────────────────────────────────────
 *
 * Con tres o más del plantel en la sala sale, una vez por sala, un cartel
 * arriba: escudo con halo, título dorado, el número grande y cada uno con su
 * foto. Entra, se queda un rato y se va; después se borra entero.
 *
 * Todo lo que se mueve es transform y opacity (lo resuelve el compositor, no
 * toca el dibujo de la cancha). Nada de filtros, desenfoques ni sombras
 * animadas, que son lo que gasta. Con «Animaciones» apagado aparece quieto.
 */
function clubArrival(doc, members) {
  const room = String(state.roomName || engineRoomName || '');
  if (room !== arrival.room) { arrival.room = room; arrival.shown = false; }
  if (!room || arrival.shown || members.length < 3) return;
  if (!(state.config.pitch && state.config.pitch.clubArrival !== false)) return;
  if (!doc.body) return;
  arrival.shown = true;
  if (!doc.getElementById('tvm-arrival-css3')) {
    doc.getElementById('tvm-arrival-css')?.remove();
    doc.getElementById('tvm-arrival-css2')?.remove();
    const st = doc.createElement('style');
    st.id = 'tvm-arrival-css3';
    st.textContent = `
      #tvm-arrival { position: fixed; left: 50%; top: 56px; z-index: 2147482500; pointer-events: none;
        width: max-content; max-width: 92vw; transform: translate(-50%, -26px) scale(.9); opacity: 0;
        font-family: Outfit, Bahnschrift, 'Segoe UI', sans-serif; color: #13254a; }
      #tvm-arrival .a-pill { position: relative; display: flex; align-items: center; gap: 14px;
        padding: 6px 22px 6px 6px; border-radius: 999px; background: #faf7ee;
        box-shadow: 0 16px 32px -12px rgba(0,0,0,.65), 0 0 0 1px rgba(0,0,0,.06); }
      #tvm-arrival .a-gold { position: relative; overflow: hidden; flex: none; display: flex; align-items: center; gap: 6px;
        height: 52px; padding: 0 16px 0 10px; border-radius: 999px;
        background: linear-gradient(135deg, #f3dc98, #c39a45); transform: scaleX(.6); transform-origin: left center; opacity: 0; }
      #tvm-arrival .a-gold img { width: 34px; height: 34px; object-fit: contain; transform: rotate(-20deg) scale(.5); opacity: 0; }
      #tvm-arrival .a-gold b { font-size: 20px; font-weight: 900; letter-spacing: .02em; color: #13254a; transform: translateX(-6px); opacity: 0; }
      #tvm-arrival .a-shine { position: absolute; top: -20%; bottom: -20%; left: 0; width: 45%;
        background: linear-gradient(100deg, transparent, rgba(255,255,255,.65), transparent);
        transform: translateX(-130%) skewX(-18deg); }
      #tvm-arrival .a-text { min-width: 0; }
      #tvm-arrival .a-title { font-size: 15px; font-weight: 700; white-space: nowrap; transform: translateX(-8px); opacity: 0; }
      #tvm-arrival .a-row { display: flex; align-items: center; margin-top: 4px; }
      #tvm-arrival .a-av { width: 22px; height: 22px; border-radius: 50%; flex: none; margin-left: -6px; object-fit: cover;
        border: 2px solid #faf7ee; background: #13254a; box-sizing: content-box; transform: scale(.3); opacity: 0; }
      #tvm-arrival .a-av:first-child { margin-left: 0; }
      #tvm-arrival i.a-av { display: grid; place-items: center; font-style: normal; font-size: 10px; font-weight: 800; color: #ecd593; }
      #tvm-arrival .a-names { font-size: 12px; color: #5b6478; margin-left: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        max-width: 46vw; opacity: 0; }

      #tvm-arrival.is-on { animation: tvmArrIn ${ARRIVAL_MS}ms cubic-bezier(.2,.8,.2,1) both; }
      #tvm-arrival.is-on .a-gold { animation: tvmArrGold .5s cubic-bezier(.2,.9,.3,1) .12s both; }
      #tvm-arrival.is-on .a-gold img { animation: tvmArrCrest .6s cubic-bezier(.3,1.6,.5,1) .3s both; }
      #tvm-arrival.is-on .a-gold b { animation: tvmArrFade .4s ease-out .42s both; }
      #tvm-arrival.is-on .a-shine { animation: tvmArrShine 1s ease-in-out 1s both; }
      #tvm-arrival.is-on .a-title { animation: tvmArrFade .4s ease-out .38s both; }
      #tvm-arrival.is-on .a-av { animation: tvmArrPop .4s cubic-bezier(.3,1.7,.5,1) both; }
      #tvm-arrival.is-on .a-names { animation: tvmArrNames .4s ease-out both; }

      @keyframes tvmArrIn {
        0% { transform: translate(-50%, -26px) scale(.9); opacity: 0; }
        7% { transform: translate(-50%, 3px) scale(1.02); opacity: 1; }
        11% { transform: translate(-50%, 0) scale(1); opacity: 1; }
        90% { transform: translate(-50%, 0) scale(1); opacity: 1; }
        100% { transform: translate(-50%, -14px) scale(.97); opacity: 0; } }
      @keyframes tvmArrGold { to { transform: none; opacity: 1; } }
      @keyframes tvmArrCrest { to { transform: none; opacity: 1; } }
      @keyframes tvmArrFade { to { transform: none; opacity: 1; } }
      @keyframes tvmArrPop { to { transform: none; opacity: 1; } }
      @keyframes tvmArrNames { to { opacity: 1; } }
      @keyframes tvmArrShine { to { transform: translateX(330%) skewX(-18deg); } }

      html.tvm-noanim #tvm-arrival.is-on { animation: tvmArrStill ${ARRIVAL_MS}ms linear both; }
      html.tvm-noanim #tvm-arrival.is-on * { animation: none !important; }
      html.tvm-noanim #tvm-arrival .a-gold, html.tvm-noanim #tvm-arrival .a-gold img, html.tvm-noanim #tvm-arrival .a-gold b,
      html.tvm-noanim #tvm-arrival .a-title, html.tvm-noanim #tvm-arrival .a-av, html.tvm-noanim #tvm-arrival .a-names { transform: none; opacity: 1; }
      html.tvm-noanim #tvm-arrival .a-shine { display: none; }
      @keyframes tvmArrStill { 0%, 90% { transform: translate(-50%, 0); opacity: 1; } 100% { transform: translate(-50%, 0); opacity: 0; } }`;
    (doc.head || doc.documentElement).append(st);
  }
  doc.getElementById('tvm-arrival')?.remove();
  const el = (tag, cls) => { const n = doc.createElement(tag); if (cls) n.className = cls; return n; };
  const box = el('div');
  box.id = 'tvm-arrival';
  box.setAttribute('aria-hidden', 'true');
  const pill = el('div', 'a-pill');

  const gold = el('div', 'a-gold');
  const img = el('img');
  img.src = assetUrl('crest');
  img.alt = '';
  const tl = el('b');
  tl.textContent = 'TL';
  gold.append(img, tl, el('div', 'a-shine'));

  const txt = el('div', 'a-text');
  const title = el('div', 'a-title');
  title.textContent = 'Toda la Lecce está en la sala';
  const row = el('div', 'a-row');
  const faces = members.slice(0, 6);
  faces.forEach((m, i) => {
    let f;
    if (m.photo) { f = el('img', 'a-av'); f.src = m.photo; f.alt = ''; }
    else { f = el('i', 'a-av'); f.textContent = (m.name[0] || '?').toUpperCase(); }
    f.style.animationDelay = `${520 + i * 80}ms`;
    row.append(f);
  });
  // «Jefe, Santi, Lucho y Nico» (y «+2» si son muchos).
  const list = members.map((m) => m.name);
  const head = list.slice(0, 5);
  const rest = list.length - head.length;
  const names = el('span', 'a-names');
  names.textContent = rest > 0 ? `${head.join(', ')} y ${rest} más`
    : head.length > 1 ? `${head.slice(0, -1).join(', ')} y ${head[head.length - 1]}` : head.join('');
  names.style.animationDelay = `${560 + faces.length * 80}ms`;
  row.append(names);
  txt.append(title, row);

  pill.append(gold, txt);
  box.append(pill);
  doc.body.append(box);
  if (state.config.appearance && state.config.appearance.animations === false) doc.documentElement.classList.add('tvm-noanim');
  else doc.documentElement.classList.remove('tvm-noanim');
  box.classList.add('is-on');
  setTimeout(() => box.remove(), ARRIVAL_MS + 100);
}

function paintPeers(doc) {
  const me = selfPeer();
  const rows = playerRows(doc);
  safe(sparkleJoiners, doc, rows);

  for (const row of rows) {
    const name = row.querySelector('[data-hook="name"]');
    if (!name) continue;

    const nick = (name.textContent || '').trim();
    const peer = nick ? (me && nick === me.nick ? me : peers.get(nick)) : null;

    const marks = ensureMarks(doc, row, !!peer);
    if (!peer) {
      applyPeerLook(row, name, null);
      continue;
    }

    // Un socio se ve con su recuadro, pero sin el logo de TL.
    marks.logo.hidden = !!peer.noLogo;
    marks.logo.style.display = peer.noLogo ? 'none' : '';
    const tip = peer.soc ? `Socio de Toda la Lecce${peer.name ? ` · ${peer.name}` : ''}` : peer.name ? `Toda la Lecce · ${peer.name}` : 'Está jugando con TL App';
    marks.logo.title = tip;
    marks.logo.dataset.tvmTip = tip;
    if (peer.name || peer.soc) { name.title = tip; name.dataset.tvmTip = tip; } else delete name.dataset.tvmTip;
    // Distintivo de socio: una chapita plateada «SOCIO», distinta del escudo del plantel.
    // Al aparecer la marca de socio (entró a la sala o se acaba de verificar),
    // entra con un saltito una sola vez. Nada más: sin brillos ni avisos.
    // HaxBall rearma las filas seguido: sólo salta si hacía rato que no estaba.
    if (peer.soc) {
      const key = nick;
      const seen = socioSeen.get(key) || 0, now = Date.now();
      if (marks.socio.hidden && now - seen > 30000) { marks.socio.classList.remove('tvm-mark--in'); void marks.socio.offsetWidth; marks.socio.classList.add('tvm-mark--in'); }
      socioSeen.set(key, now);
      if (socioSeen.size > 200) socioSeen.clear();
    }
    marks.socio.hidden = !peer.soc;
    marks.socio.dataset.tvmTip = tip;
    installTip(doc);
    /*
     * Quién de los que están en la cancha es amigo tuyo.
     *
     * Lo decide el sitio y llega en el latido (ver `peers` en el panel): acá no
     * se puede resolver, porque en la sala hay nicks de HaxBall y la lista de
     * amigos son cuentas de Discord — emparejarlos por texto marcaría como amigo
     * al primero que se copie el nombre.
     *
     * Tu propia fila no lleva la marca: `selfPeer` no trae `friend` y no tendría
     * sentido que lo trajera.
     */
    marks.friend.hidden = !peer.friend;
    const box = row.querySelector('.tvm-marks');
    if (box) box.style.display = (marks.logo.hidden && marks.friend.hidden && marks.socio.hidden) ? 'none' : '';
    applyPeerLook(row, name, peer.cosmetics);
  }
}

/**
 * Deja la fila con (o sin) las insignias y devuelve las que hay.
 *
 * Cada pieza se busca por su clase y se repone si falta, en vez de darlas por
 * puestas cuando existe el cajón. Ahí estaba el «a veces sale a medias»: se
 * devolvía `firstElementChild` y `lastElementChild`, así que si el cajón llegaba
 * a quedar con UNA sola insignia —porque el escudo no cargó, porque HaxBall
 * rehízo la fila entre dos pasadas— las dos referencias apuntaban al mismo
 * elemento, y la línea de abajo (`marks.vip.hidden = !peer.vip`) escondía el
 * ESCUDO en todo el que no fuera VIP. Que es exactamente lo que se veía.
 *
 * @returns {{logo: Element, vip: Element, friend: Element}|null}
 */
/* ── El avatar de cada jugador en la lista de la sala ──────────────── *
 *
 * HaxBall sabe el avatar de todos (lo dibuja en los discos) pero no lo muestra
 * en la lista. Acá se pone al lado del nombre.
 *
 * El dato vive en el objeto del jugador, en un campo con nombre minificado que
 * cambia entre versiones del bundle. Se aprende solo, comparando un texto de
 * avatar conocido contra los campos del jugador dueño:
 *   · el tuyo, en la sala: tu nombre + el avatar que HaxBall tiene guardado;
 *   · el de cualquiera, jugando: el texto que se escribe en la textura de su
 *     disco junto con su jugador (ver `__tvmP` en game-patch.js).
 * Sólo se acepta si encaja en UN campo: con dos (alguien llamado «SG» con avatar
 * «SG») no se adivina. Lo aprendido se guarda para la próxima vez.
 *
 * Corre en las mismas pasadas que las insignias: con la sala a la vista, nunca
 * jugando.
 */
const AVATAR_FIELD_KEY = 'tvm_avatar_field';
/*
 * Puede haber DOS campos de avatar: el que elige el jugador y el que le pone la
 * sala encima (salas con bots que marcan a los jugadores). HaxBall dibuja el
 * de la sala si existe. Antes se aprendía uno solo: si el primero que se
 * aprendía era el de la sala, a todos los que no tenían uno puesto por la sala
 * no se les veía nada. Ahora se guardan hasta dos y se muestra el primero que
 * tenga algo, con el de la sala adelante.
 */
let avatarFields = [];
let avatarFieldSure = false;
try {
  const saved = localStorage.getItem(AVATAR_FIELD_KEY) || '';
  avatarFields = saved ? saved.split(',').filter(Boolean).slice(0, 2) : [];
} catch { /* sin storage */ }
function saveAvatarFields() {
  try { localStorage.setItem(AVATAR_FIELD_KEY, avatarFields.join(',')); } catch { /* sin storage */ }
}

function learnAvatarField(player, text, fromDisc) {
  if (!player || typeof player !== 'object' || typeof text !== 'string' || !text) return;
  let found = null;
  for (const k of Object.keys(player)) {
    if (player[k] !== text) continue;
    if (found) return;
    found = k;
  }
  if (!found) return;
  avatarFieldSure = true;
  const before = avatarFields.join(',');
  if (!avatarFields.includes(found)) {
    avatarFields.push(found);
    if (avatarFields.length > 2) avatarFields.shift();
  }
  // Lo que se dibuja en el disco gana: si este jugador tiene otro campo con
  // otro valor, el que coincide con el disco es el de la sala y va primero.
  if (fromDisc) {
    const other = avatarFields.find((k) => k !== found);
    if (other && typeof player[other] === 'string' && player[other] && player[other] !== text) {
      avatarFields = [found, other];
    }
  }
  if (avatarFields.join(',') !== before) saveAvatarFields();
}
function avatarOf(player) {
  for (const k of avatarFields) {
    const v = player[k];
    if (typeof v === 'string' && v) return v;
  }
  return null;
}

function paintRowAvatars(doc) {
  const room = real.room || tracker.room;
  const f = tracker.fields || (doc.defaultView && doc.defaultView.__tvmF);
  const players = room && f && f.players && f.name ? room[f.players] : null;
  const rows = playerRows(doc);
  if (!players || !rows.length) return;

  // Por nombre, sin espacios de más: la fila muestra el nombre recortado.
  const byName = new Map();
  for (let i = 0; i < players.length; i++) {
    const n = String(players[i][f.name] || '').trim();
    if (n && !byName.has(n)) byName.set(n, players[i]);
  }

  if (!avatarFieldSure) {
    const me = byName.get(myNick());
    const face = String(readStorage(haxball.AVATAR_KEY) || '');
    if (me && face) learnAvatarField(me, face, false);
  }
  // Campos guardados de otra versión del bundle: si alguno apunta a algo que
  // no es texto, se olvidan y se vuelven a aprender.
  if (avatarFields.length && !avatarFieldSure) {
    for (const p of byName.values()) {
      if (avatarFields.some((k) => p[k] != null && typeof p[k] !== 'string')) { avatarFields = []; saveAvatarFields(); break; }
    }
  }

  for (const row of rows) {
    const name = row.querySelector('[data-hook="name"]');
    if (!name) continue;
    const player = byName.get((name.textContent || '').trim());
    const face = player ? avatarOf(player) : null;
    let chip = row.querySelector('.tvm-av');
    if (!face) {
      if (chip) chip.remove();
      continue;
    }
    if (!chip) {
      chip = doc.createElement('span');
      chip.className = 'tvm-av';
      name.before(chip);
    }
    if (chip.textContent !== face) chip.textContent = face;
  }
}

function ensureMarks(doc, row, wanted) {
  let box = row.querySelector('.tvm-marks');
  if (!wanted) {
    box?.remove();
    return null;
  }

  if (!box) {
    box = doc.createElement('span');
    box.className = 'tvm-marks';
    row.querySelector('[data-hook="name"]').after(box);
  }

  let logo = box.querySelector('.tvm-mark--logo');
  let friend = box.querySelector('.tvm-mark--friend');
  let vip = box.querySelector('.tvm-mark--vip');
  if (!logo) box.prepend(logo = logoMark(doc));
  /*
   * El orden es escudo · amigo · VIP. El de amigo va en el medio a propósito:
   * los de los extremos son fijos por persona —tiene el cliente, tiene el rol— y
   * éste depende de quién esté mirando, así que agregarlo o sacarlo no corre las
   * otras dos de lugar.
   *
   * Se inserta ANTES del diamante y no después del escudo: el escudo se saca
   * solo si el PNG no cargó (ver `logoMark`), y colgarse de un elemento que
   * puede no estar en el árbol dejaría la marca de amigo sin dibujar.
   */
  // El diamante del VIP de la app vieja ya no existe: se limpia si quedó de antes.
  if (vip) vip.remove();
  if (!friend) box.append(friend = friendMark(doc));
  let socio = box.querySelector('.tvm-mark--socio');
  if (!socio) box.prepend(socio = socioMark(doc));
  return { logo, friend, socio };
}

/** El escudo del club, servido por el proceso principal (la página es https). */
/* ------------------------------------------------------------------ *
 * Perfil de alguien del club
 * ------------------------------------------------------------------ *
 * Se abre tocando el escudo de TL en su fila de la lista de la sala. Los
 * números los busca el proceso principal (presence.profileOf: stats y
 * online, firmados) recién al abrir: mientras se juega no cuesta nada. La
 * tarjeta es DOM quieto, con una entrada corta de transform/opacity.
 */
const DISC_NAMES = {"sphere": "Esfera", "glass": "Cristal", "neon": "Neón", "bubble": "Burbuja", "target": "Diana", "stripes": "Rayas", "gem": "Gema", "cartoon": "Dibujo", "dots": "Lunares", "half": "Mitad y mitad", "sash": "Banda", "eclipse": "Eclipse", "galaxy": "Galaxia", "sunset": "Atardecer", "crystal": "Bola de cristal", "jelly": "Gelatina", "ink": "Mancha de tinta", "embers": "Brasas", "tigereye": "Ojo de tigre", "kintsugi": "Kintsugi", "enamel": "Pin esmaltado", "chrome": "Cromo líquido", "bevel": "Botón biselado", "satin": "Satinado", "rimlight": "Contraluz", "window": "Reflejo de ventana", "treerelief": "Árbol en relieve", "goldtree": "Árbol dorado", "nightwolf": "Lobo de noche", "crestpin": "Pin del escudo", "golddrip": "Oro chorreado", "goldleaf": "Pan de oro", "goldsplash": "Salpicón dorado", "crown": "Corona dorada", "metal": "Metálico"};
let profileSeq = 0;
const profileWait = new Map();
ipcRenderer.on('game:profile', (_e, msg) => {
  const fn = msg && profileWait.get(msg.id);
  if (!fn) return;
  profileWait.delete(msg.id);
  fn(msg.data);
});
function profileCss(doc) {
  if (doc.getElementById('tvm-profile-css')) return;
  const st = doc.createElement('style');
  st.id = 'tvm-profile-css';
  st.textContent = `
    #tvm-profile { position: fixed; inset: 0; z-index: 2147482600; display: grid; place-items: center;
      background: rgba(5, 8, 16, .45); font-family: Outfit, Bahnschrift, 'Segoe UI', sans-serif; animation: tvmPfBg .18s ease-out both; }
    #tvm-profile .pf { position: relative; width: 380px; max-width: 92vw; background: #faf7ee; color: #13254a; border-radius: 20px; overflow: hidden;
      box-shadow: 0 30px 60px -20px rgba(0,0,0,.85); animation: tvmPfIn .26s cubic-bezier(.2,.9,.3,1.15) both; }
    #tvm-profile .cover { height: 70px; background: linear-gradient(135deg, #1d3a70, #0b1630); position: relative; }
    #tvm-profile .cover img { position: absolute; right: 14px; top: 12px; width: 32px; height: 32px; object-fit: contain; }
    #tvm-profile .role { position: absolute; left: 16px; top: 14px; font-size: 10px; font-weight: 900; letter-spacing: .24em; color: #ecd593; }
    #tvm-profile .x { position: absolute; right: 56px; top: 12px; width: 28px; height: 28px; border-radius: 50%; border: 0; cursor: pointer;
      background: rgba(255,255,255,.12); color: #fff; font-size: 16px; line-height: 28px; padding: 0; }
    #tvm-profile .who { position: relative; z-index: 1; display: flex; align-items: flex-end; gap: 12px; padding: 0 18px; margin-top: -32px; }
    #tvm-profile .ph { width: 72px; height: 72px; flex: none; border-radius: 50%; object-fit: cover; border: 4px solid #faf7ee; background: #13254a;
      box-shadow: 0 6px 14px rgba(0,0,0,.3); display: grid; place-items: center; color: #ecd593; font-size: 28px; font-weight: 900; box-sizing: border-box; }
    #tvm-profile .nm { min-width: 0; padding-bottom: 4px; }
    #tvm-profile .nm b { display: block; font-size: 21px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-profile .nm span { display: block; font-size: 12px; color: #6b7184; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-profile .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 14px 18px 6px; }
    #tvm-profile .stats div { background: #f1ecdf; border-radius: 12px; padding: 8px 0; text-align: center; }
    #tvm-profile .stats b { display: block; font-size: 19px; font-weight: 900; }
    #tvm-profile .stats small { font-size: 9px; font-weight: 800; letter-spacing: .12em; color: #a3833c; }
    #tvm-profile .sub { display: flex; gap: 8px; padding: 0 18px; font-size: 12px; color: #6b7184; }
    #tvm-profile .sub span { flex: 1; text-align: center; }
    #tvm-profile .now { display: flex; align-items: center; gap: 8px; margin: 12px 18px 16px; font-size: 13px; background: #13254a; color: #fff;
      border-radius: 12px; padding: 10px 12px; }
    #tvm-profile .now i { width: 8px; height: 8px; border-radius: 50%; flex: none; background: #9aa0ad; }
    #tvm-profile .now.on i { background: #4ade80; box-shadow: 0 0 0 3px rgba(74,222,128,.25); }
    #tvm-profile .now b { color: #ecd593; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-profile .load { padding: 26px 18px 30px; text-align: center; color: #6b7184; font-size: 13px; }
    @keyframes tvmPfBg { from { opacity: 0; } }
    @keyframes tvmPfIn { from { opacity: 0; transform: translateY(14px) scale(.96); } }
    html.tvm-noanim #tvm-profile, html.tvm-noanim #tvm-profile .pf { animation: none; }`;
  (doc.head || doc.documentElement).append(st);
}
// El aviso de Esc del perfil abierto: se saca al cerrarlo de cualquier forma (X, click afuera o Esc).
let profileKey = null;
function closeProfile(doc) {
  doc.getElementById('tvm-profile')?.remove();
  if (profileKey) { doc.removeEventListener('keydown', profileKey, true); profileKey = null; }
}
function openProfile(doc, nick) {
  profileCss(doc);
  closeProfile(doc);
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const wrap = el('div');
  wrap.id = 'tvm-profile';
  const card = el('div', 'pf');
  const cover = el('div', 'cover');
  const role = el('span', 'role', 'TODA LA LECCE');
  const crest = el('img');
  crest.src = assetUrl('crest');
  crest.alt = '';
  const x = el('button', 'x', '×');
  x.type = 'button';
  cover.append(role, x, crest);
  const body = el('div', 'load', 'Cargando…');
  card.append(cover, body);
  wrap.append(card);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeProfile(doc); });
  x.addEventListener('click', () => closeProfile(doc));
  const onKey = (e) => { if (e.key === 'Escape') closeProfile(doc); };
  profileKey = onKey;
  doc.addEventListener('keydown', onKey, true);
  doc.body.append(wrap);

  const id = ++profileSeq;
  const timer = setTimeout(() => { if (profileWait.delete(id)) body.textContent = 'No se pudo cargar el perfil.'; }, 8000);
  profileWait.set(id, (data) => {
    clearTimeout(timer);
    if (!doc.getElementById('tvm-profile') || wrap.parentNode == null) return;
    if (!data) { body.textContent = 'No hay datos de este jugador.'; return; }
    role.textContent = data.soc ? 'SOCIO' : data.host ? 'ANFITRIÓN' : 'PLANTEL';
    body.remove();
    const who = el('div', 'who');
    let ph;
    if (data.photo && /^data:image\/jpeg;base64,/.test(data.photo)) { ph = el('img', 'ph'); ph.src = data.photo; ph.alt = ''; }
    else ph = el('div', 'ph', (String(data.name || nick)[0] || '?').toUpperCase());
    const nm = el('div', 'nm');
    nm.append(el('b', null, data.name || nick));
    const disc = DISC_NAMES[data.disc] ? ` · Ficha: ${DISC_NAMES[data.disc]}` : '';
    nm.append(el('span', null, `${data.nick && data.nick !== data.name ? `«${data.nick}»` : 'Toda la Lecce'}${disc}`));
    who.append(ph, nm);
    card.append(who);
    const s = data.stats;
    const stats = el('div', 'stats');
    const cell = (n, l) => { const c = el('div'); c.append(el('b', null, n), el('small', null, l)); return c; };
    stats.append(
      cell(s ? String(s.matches) : '–', 'PARTIDOS'),
      cell(s ? String(s.goals) : '–', 'GOLES'),
      cell(s ? String(s.assists) : '–', 'ASIST.'),
      cell(s && s.matches ? (s.goals / s.matches).toFixed(2) : '–', 'GOL/PART.')
    );
    card.append(stats);
    if (s) {
      const sub = el('div', 'sub');
      const hrs = Math.floor((s.seconds || 0) / 3600), mins = Math.round(((s.seconds || 0) % 3600) / 60);
      sub.append(el('span', null, `${hrs ? `${hrs} h ` : ''}${mins} min jugados`), el('span', null, `${s.ownGoals} en contra`));
      card.append(sub);
    }
    const now = el('div', `now${data.online ? ' on' : ''}`);
    now.append(el('i'));
    if (data.self || data.sameRoom) {
      now.append(doc.createTextNode('Está en esta sala'));
    } else if (data.online && data.room) {
      now.append(doc.createTextNode('Jugando en '), el('b', null, data.room));
    } else if (data.lastSeen) {
      const ago = Math.max(1, Math.round((Date.now() - data.lastSeen) / 60000));
      now.append(doc.createTextNode(ago < 60 ? `Visto hace ${ago} min` : ago < 1440 ? `Visto hace ${Math.round(ago / 60)} h` : `Visto hace ${Math.round(ago / 1440)} días`));
    } else now.append(doc.createTextNode('Sin conexión'));
    card.append(now);
  });
  ipcRenderer.send('game:profile', { id, nick });
}

function logoMark(doc) {
  const img = doc.createElement('img');
  img.className = 'tvm-mark tvm-mark--logo';
  img.src = assetUrl('logo');
  img.alt = '';
  img.title = 'Está jugando con TL App';
  // Tocarlo abre su perfil. Se frena el evento: el clic en la fila es el de
  // HaxBall (menú de admin) y no tiene que saltar.
  img.style.cursor = 'pointer';
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  img.addEventListener('mousedown', stop);
  img.addEventListener('click', (e) => {
    stop(e);
    const row = img.closest('.player-list-item');
    const name = row && row.querySelector('[data-hook="name"]');
    const nick = name ? (name.textContent || '').trim() : '';
    if (nick) safe(openProfile, doc, nick);
  });
  /*
   * Si no cargó, se saca. No es rendirse: `ensureMarks` repone lo que falta en
   * la pasada siguiente —y hay una por segundo—, así que un tropiezo del
   * esquema `tvm-asset://` al arrancar se arregla solo en vez de dejar un hueco
   * para toda la sesión.
   */
  img.addEventListener('error', () => img.remove());
  return img;
}

/**
 * La marca de amigo: dos personas, de contorno, como el resto.
 *
 * No dice quién es, y eso es deliberado: en la sala están todos mirando la misma
 * lista, y poner ahí el nombre de Discord de alguien sería publicárselo a
 * treinta desconocidos. La marca contesta «a éste lo conocés» y el nombre lo
 * dice el perfil, que se abre con el clic derecho a propósito.
 *
 * Verde y no violeta: el violeta ya es el acento de la app y el celeste ya es el
 * VIP, que está a dos píxeles. A 14 px lo único que separa dos insignias es el
 * color, así que la tercera tenía que ser un tono que no estuviera en juego.
 */
/** Socio → última vez que se vio su fila (para que la marca salte sólo al entrar). */
const socioSeen = new Map();
function socioMark(doc) {
  const mark = doc.createElement('span');
  mark.className = 'tvm-mark tvm-mark--socio';
  mark.textContent = 'SOCIO';
  mark.hidden = true;
  return mark;
}

function friendMark(doc) {
  const mark = doc.createElement('span');
  mark.className = 'tvm-mark tvm-mark--friend';
  mark.title = 'Es tu amigo';
  mark.hidden = true;
  mark.innerHTML = FRIEND_SVG;
  return mark;
}

/*
 * Los dos dibujos están en room-ui.js, al lado de la hoja que los pinta. El del
 * diamante está también en `index.html` (`.looksdemo__gem`), que es la muestra
 * de «cómo te ven en la lista» del panel VIP: si se cambia uno hay que cambiar
 * el otro, o la muestra deja de mostrar la verdad.
 */
const { FRIEND_SVG, VIP_GEM_SVG } = roomUi;

/**
 * El degradado va en la FILA y no en el nombre: es la línea entera del jugador
 * la que se pinta, como una tarjeta.
 *
 * El color del texto también se pone en la fila, y eso no es un detalle: el
 * nombre lo hereda, pero HaxBall pinta de dorado el de los admins con una regla
 * más específica (`.admin [data-hook=name]`). Poniéndolo acá, un VIP que además
 * es admin conserva su dorado en vez de perderlo debajo del cosmético.
 */
function applyPeerLook(row, name, looks) {
  // Se repasa cada segundo: si la fila ya tiene este aspecto no se toca nada,
  // así no se invalida el estilo (ni se repintan sus degradados) por gusto.
  const sig = looks ? `${looks.gradient}|${looks.font}|${looks.style}|${looks.icon}|${state.config.appearance.theme}|${state.config.appearance.accent}` : '';
  if (row.__tvmLookSig === sig && (!sig || row.classList.contains('tvm-peer-row'))) return;
  row.__tvmLookSig = sig;
  const look = looks && PEER_GRADIENTS[looks.gradient];
  const font = looks && PEER_FONTS[looks.font];
  const aura = look ? auraStyle(look) : null;

  row.classList.toggle('tvm-peer-row', !!look);
  // Los colores van acá y no en la hoja de estilos porque son los elegidos: en
  // el CSS habría que declarar las ocho variantes. Van como variables, y la
  // hoja decide dónde se usan (también en el hover, que antes los borraba).
  for (const key of PEER_LOOK_VARS) {
    if (aura) row.style.setProperty(key, aura[key]);
    else row.style.removeProperty(key);
  }
  // Lo que ponía la receta anterior en línea. Se limpia por si la fila viene
  // de una pasada de antes de la actualización.
  // Sin forma elegida (o de una versión que no la manda) va la de entrada: Galaxia.
  const shape = looks && PEER_STYLES.has(looks.style) ? looks.style : 'galaxia';
  const style = look && shape !== 'glass' ? shape : '';
  const icon = look && looks.icon && PEER_ICONS.has(looks.icon) ? looks.icon : '';
  if (style) row.dataset.tvmStyle = style; else delete row.dataset.tvmStyle;
  if (icon) row.dataset.tvmIcon = icon; else delete row.dataset.tvmIcon;
  row.style.backgroundImage = '';
  row.style.boxShadow = '';
  row.style.color = look ? look.text : '';
  name.style.fontFamily = font || '';
}

/* ------------------------------------------------------------------ *
 * Dónde estoy, para que me reconozcan
 * ------------------------------------------------------------------ *
 * La sala se identifica por su código, el de `/play?c=…`. De acá sale en claro y
 * no pasa de la app: el que lo hashea antes de que salga de la PC es `panel.js`,
 * en el proceso principal.
 *
 * El código sale de HaxBall mismo (`__tvmRoomLink`, ver ROOM_LINK_SITE en
 * game-patch.js) y no de la dirección. La dirección sólo lo tiene si se entró
 * por un link: el que entraba desde la lista de salas, o hosteaba, caía al
 * nombre de la sala, y para el sitio ésa era OTRA sala que la de los que
 * entraron por link. Por eso a varios con el cliente no se les veía el escudo.
 *
 * El nombre queda como último recurso (bundle sin parchear). Dos salas con el
 * mismo nombre caerían en el mismo grupo: lo peor que puede pasar es una marca
 * de más, y no se filtra nada, porque lo que viaja es un hash.
 */
function reportRoomInfo(kind) {
  // Fuera de una sala no hay a quién reconocer, y el sitio no tiene por qué
  // saber que la app está abierta en la lista.
  if (kind !== 'room' && kind !== 'game') {
    // Salir de la sala es soltar su código: el de la próxima llega al entrar.
    if (kind === 'roomlist') state.roomToken = null;
    ipcRenderer.send('game:room-info', { room: null, token: null, name: null, nick: null });
    return;
  }

  const token = state.roomToken || new URLSearchParams(window.location.search).get('c');
  // El nombre con el que estás EN LA SALA: es por el que te van a buscar los
  // otros clientes. Ver `myNick`.
  const nick = myNick();
  ipcRenderer.send('game:room-info', {
    room: token || (state.roomName ? `name:${state.roomName}` : null),
    /*
     * El token pelado va aparte de la huella: es lo que se le manda a un amigo
     * para que pueda entrar, y por eso NO sale de la app salvo que toques
     * "Invitar". Con el código que publica HaxBall existe también hosteando.
     */
    token: token || null,
    name: state.roomName || null,
    nick: nick || null
  });
}

/* ------------------------------------------------------------------ *
 * Avatar con imagen sobre el disco (VIP)
 * ------------------------------------------------------------------ *
 * HaxBall arma la textura de cada disco en un canvas de 64×64: pinta las
 * franjas del equipo y encima el avatar, y de ese canvas saca el patrón con el
 * que dibuja el disco en la cancha. En game-min.js:
 *
 *   sr(a){ ...franjas...
 *          this.Kb.font = "900 34px 'Arial Black',...";
 *          this.Kb.fillText(a, 32, 44);
 *          this.ak = this.Kb.createPattern(this.Kb.canvas, "no-repeat") }
 *
 * Enganchándose a ese `fillText` se cambia el texto por una imagen, y queda
 * dibujada sobre el disco, en la cancha.
 *
 * Cómo se reconoce cuál disco es el tuyo: por el texto del avatar. Es lo único
 * que llega hasta acá, porque el canvas de la textura no sabe de jugadores. Por
 * eso hace falta tener puesto un avatar de dos caracteres — es la marca. Si
 * otro jugador usa exactamente el mismo, en TU pantalla también le va a salir
 * tu imagen; no se puede distinguir y es sólo cosmético.
 *
 * Todo esto es local: a la sala sigue viajando el avatar de dos caracteres, que
 * es lo único que HaxBall transmite.
 */
let avatarImage = null;
/** La imagen tal cual se cargó; `avatarImage` es ésta ya recortada (zoom/posición/giro). */
let avatarRaw = null;
let avatarImageSrc = '';
const hookedWindows = new WeakSet();
/*
 * Los métodos del canvas que se enganchan, por ventana: el original y el
 * enganchado. `syncProtoHooks` pone uno u otro según lo que esté prendido, así
 * que con todo de fábrica el juego dibuja con los métodos de Chromium tal cual,
 * sin pasar por el cliente en cada círculo, relleno y trazo.
 */
const protoHooks = [];
function syncProtoHooks() {
  const flat = flatOn();
  const arcOn = visual.ownRing || visual.sizes || visual.lines || visual.discFx || peerFxOn;
  const strokeOn = flat || arcOn || !!visual.lineColor || visual.lineGlow;
  // Lo que quedó a medias de un disco se descarta: al cambiar de método no
  // llega el trazo que lo cerraba.
  if (pend.on && pend.k === 1) pend.on = false;
  // Las fichas «figurita» del parche (ver `__tvmDisc` en game-patch.js) se
  // apartan cuando algo de acá tiene que ver el dibujo real de cada ficha.
  const discOff = !!(flat || visual.sizes || visual.lines || visual.discFx);
  for (const h of protoHooks) {
    try { if (h.view) { h.view.__tvmDiscOff = discOff; h.view.__tvmPeerPat = peerPatSet; } } catch (e) { /* ventana cerrada */ }
    const want = { arc: arcOn, fill: flat, stroke: strokeOn };
    for (const m of ['arc', 'fill', 'stroke']) {
      const next = want[m] ? h[m][1] : h[m][0];
      if (h.proto[m] !== next) h.proto[m] = next;
    }
    for (const [prop, pair] of [['shadowBlur', h.sb], ['shadowColor', h.sc]]) {
      if (!pair) continue;
      const desc = flat ? pair[1] : pair[0];
      if (h[prop] !== desc) { try { Object.defineProperty(h.proto, prop, desc); h[prop] = desc; } catch (e) { /* queda como estaba */ } }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Imagen de la pelota
 * ------------------------------------------------------------------ *
 * El parche del bundle llama a `window.__tvmBall(ctx, x, y, r)` justo donde el
 * juego iba a rellenar la pelota, con el trazo del círculo ya armado. Ver
 * `BALL_SITE` en `game-patch.js`.
 *
 * Devolver `true` significa «ya la dibujé yo»; cualquier otra cosa deja pasar
 * el relleno de siempre. Por eso todo acá adentro es a prueba de balas: si algo
 * falla, la pelota se ve normal en vez de desaparecer.
 *
 * Es local, como el avatar sobre el disco: HaxBall no transmite nada del
 * aspecto de la pelota, así que esto lo ve únicamente quien lo puso.
 */
let ballImage = null;
let ballRaw = null;

/*
 * Zoom, posición y giro de la imagen propia (editor «Ajustar imagen» de la app).
 * Se aplica UNA vez, al cargar o al cambiar el ajuste: se arma un canvas cuadrado
 * ya recortado y el juego dibuja ése. En la partida no cuesta nada extra.
 * `x`/`y`: corrimiento del centro, en mitades del ancho/alto de la imagen.
 */
function cropOf(kind) {
  const c = (state.config.vip || {})[kind === 'ball' ? 'ballCrop' : 'avatarCrop'];
  return c && c.on ? c : null;
}
const cropKey = (c) => (c ? [c.z, c.x, c.y, c.r, c.fx ? 1 : 0].join(',') : '');
function paintCropped(ctx, src, sw, sh, dx, dy, S, c) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, S, S);
  ctx.clip();
  ctx.translate(dx + S / 2, dy + S / 2);
  ctx.rotate(((+c.r || 0) * Math.PI) / 180);
  const k = (Math.min(8, Math.max(0.2, +c.z || 1)) * S) / Math.min(sw, sh);
  ctx.scale(c.fx ? -k : k, k);
  ctx.translate(-(sw / 2 + ((+c.x || 0) * sw) / 2), -(sh / 2 + ((+c.y || 0) * sh) / 2));
  ctx.drawImage(src, 0, 0, sw, sh);
  ctx.restore();
}
function cropped(img, kind, S) {
  const c = cropOf(kind);
  if (!img || !c) return img;
  try {
    const cv = img.ownerDocument ? img.ownerDocument.createElement('canvas') : document.createElement('canvas');
    cv.width = S; cv.height = S;
    paintCropped(cv.getContext('2d'), img, img.naturalWidth || img.width, img.naturalHeight || img.height, 0, 0, S, c);
    return cv;
  } catch (err) {
    log('error', `no se pudo ajustar la imagen: ${err.message}`, 'vip');
    return img;
  }
}
let ballImageSrc = '';

/**
 * Lado de cada cuadro del GIF, en píxeles.
 *
 * 128 y no 64 como el avatar: el disco del jugador se dibuja siempre sobre una
 * textura de 64, pero la pelota se escala con la cámara y de cerca queda bastante
 * más grande que eso. Los cuadros van todos en UNA tira, así que la memoria es
 * fija y no depende de cuánto pese el archivo.
 */
const BALL_PX = 128;

let ballSheet = null;
let ballDelays = null;
let ballTotalMs = 0;
let ballGifBytes = null;
let ballGifAsked = '';

function ballGifOn() {
  return !!(ballSheet && ballDelays && ballDelays.length > 1);
}

/**
 * Qué cuadro del GIF toca ahora.
 *
 * El índice sale del reloj y no de un temporizador: esto corre una vez por
 * cuadro dibujado, así que mirar la hora sale más barato que mantener vivo un
 * `setTimeout` — y de paso la animación no se desincroniza si el juego pierde
 * cuadros ni sigue corriendo cuando no hay nada que dibujar.
 */
function ballFrameIndex() {
  if (!ballTotalMs) return 0;
  let t = performance.now() % ballTotalMs;
  for (let i = 0; i < ballDelays.length; i++) {
    t -= ballDelays[i];
    if (t < 0) return i;
  }
  return ballDelays.length - 1;
}

/** El estadio de la sala actual, capturado cuando el juego dibuja la cancha. */
let currentStadium = null;
let ballDrawFailed = false;
let ball3dLogged = false;
const BALL_STYLES = [
  'soccer', 'neon', 'gold', 'beach', 'eight', 'star',
  'triangles', 'vintage', 'tennis', 'basket', 'volley', 'baseball', 'golf', 'bowling',
  'earth', 'moon', 'disco', 'orb', 'pumpkin', 'melon', 'eye',
  'argentina', 'fire', 'ice', 'yinyang', 'smile', 'sun', 'donut', 'checker', 'candy', 'heart', 'saturn', 'lava', 'peso'
];
/** Para que el estilo/color de la pelota gire y se sombree con la pelota 3D. */
const ballFx3d = { spin: 0, shade: ball3d.shade, sphere: ball3d.sphere, surface: ball3d.surface, state: null };
let ballFx3dOn = false;
const ballTexCache = new WeakMap();

/**
 * Lo que el juego llama por cada disco sin jugador. Acá se resuelve el tamaño
 * y el grosor propios de la pelota; el dibujo en sí está en `drawBallInner`.
 */
/**
 * Sombra suave bajo una ficha o la pelota: un solo círculo oscuro corrido hacia
 * abajo a la derecha. `rebuild` rearma el trazo del círculo, que el juego todavía
 * tiene que rellenar (la pelota); en las fichas lo rearma el `arc` que sigue.
 */
function softShadow(ctx, x, y, r, rebuild) {
  // Con `ownDraw` arriba el `arc` de abajo no vuelve a entrar al gancho de fichas.
  ownDraw++;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.arc(x + r * 0.16, y + r * 0.3, r * 1.04, 0, 2 * Math.PI, false);
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.globalAlpha = 1;
    ctx.fill();
  } finally {
    ctx.restore();
    ctx.beginPath();
    if (rebuild) ctx.arc(x, y, r, 0, 2 * Math.PI, false);
    ownDraw--;
  }
}

const postSprites = new Map();
/** El palo dibujado una vez (128 px, con margen para el brillo) por estilo y color. */
function postSprite(ctx, style, color) {
  const key = `${style}|${color}`;
  let spr = postSprites.get(key);
  if (spr !== undefined) return spr;
  spr = null;
  try {
    const doc = ctx.canvas && ctx.canvas.ownerDocument;
    const cv = doc.createElement('canvas');
    cv.width = 160; cv.height = 160;
    const c = cv.getContext('2d');
    const R = 64; const C = 80;
    const base = /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff';
    const rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
    const mix = (t, to) => `rgb(${rgb.map((v, i) => Math.round(v + ((to[i] - v) * t))).join(',')})`;
    c.beginPath(); c.arc(C, C, R, 0, Math.PI * 2);
    if (style === 'metal') {
      const g = c.createRadialGradient(C - R * 0.4, C - R * 0.45, R * 0.05, C, C, R);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#e4e8ee'); g.addColorStop(0.6, '#8d96a3'); g.addColorStop(1, '#3a414b');
      c.fillStyle = g; c.fill();
      c.lineWidth = 6; c.strokeStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.arc(C, C, R * 0.72, Math.PI * 1.05, Math.PI * 1.55); c.stroke();
    } else if (style === 'gold') {
      const g = c.createRadialGradient(C - R * 0.4, C - R * 0.45, R * 0.05, C, C, R);
      g.addColorStop(0, '#fff6cf'); g.addColorStop(0.3, '#f3cf62'); g.addColorStop(0.7, '#b8862a'); g.addColorStop(1, '#5e3f0e');
      c.fillStyle = g; c.fill();
    } else if (style === 'neon') {
      const glow = /^#[0-9a-f]{6}$/i.test(color) && !['#000000', '#ffffff'].includes(color.toLowerCase()) ? color : '#45f0ff';
      c.fillStyle = '#0b0f14'; c.fill();
      c.shadowColor = glow; c.shadowBlur = 22;
      c.lineWidth = 12; c.strokeStyle = glow; c.beginPath(); c.arc(C, C, R - 8, 0, Math.PI * 2); c.stroke();
      c.shadowBlur = 0; c.lineWidth = 4; c.strokeStyle = '#ffffff'; c.globalAlpha = 0.8; c.beginPath(); c.arc(C, C, R - 8, 0, Math.PI * 2); c.stroke();
    } else if (style === 'wood') {
      const g = c.createRadialGradient(C, C, 0, C, C, R);
      g.addColorStop(0, '#d9a066'); g.addColorStop(1, '#8a5530');
      c.fillStyle = g; c.fill();
      c.strokeStyle = 'rgba(80,45,20,0.45)'; c.lineWidth = 3;
      for (let rr = 10; rr < R; rr += 11) { c.beginPath(); c.arc(C + 3, C - 2, rr, 0, Math.PI * 2); c.stroke(); }
    } else if (style === 'glass') {
      const g = c.createRadialGradient(C - R * 0.35, C - R * 0.4, R * 0.05, C, C, R);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, mix(0.35, [255, 255, 255]).replace('rgb', 'rgba').replace(')', ',0.55)')); g.addColorStop(1, mix(0.2, [0, 0, 0]).replace('rgb', 'rgba').replace(')', ',0.75)'));
      c.fillStyle = g; c.fill();
      c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.arc(C, C, R - 2, 0, Math.PI * 2); c.stroke();
    } else if (style === 'ball') {
      // Palo con forma de bolita brillante del color del palo.
      const g = c.createRadialGradient(C - R * 0.4, C - R * 0.45, R * 0.05, C, C, R);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, mix(0.15, [255, 255, 255])); g.addColorStop(1, mix(0.55, [0, 0, 0]));
      c.fillStyle = g; c.fill();
    } else {
      return null;
    }
    spr = cv;
  } catch (err) {
    log('error', `no se pudo armar el palo: ${err.message}`, 'juego');
  }
  if (postSprites.size > 40) postSprites.clear();
  postSprites.set(key, spr);
  return spr;
}

function drawBall(ctx, x, y, r, indice) {
  // La tapa de la pelota de la vista 3D (canvas marcado `__tvmFlat`): el tamaño y la
  // sombra los pone la 3D. Si se hacían acá también, salían dobles (y recortada).
  const flat3d = !!(ctx.canvas && ctx.canvas.__tvmFlat);
  const wantSize = indice === 0 && visual.ballSize !== 1 && !flat3d;
  if (wantSize) {
    // El trazo del círculo ya está armado con el radio de HaxBall, y un trazo
    // ya armado no se agranda con la escala: se rehace con el radio nuevo.
    r *= visual.ballSize;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI, false);
  }
  // Palos con color propio: el relleno que sigue lo hace el juego con este color.
  if (indice > 0 && visual.postColor) ctx.fillStyle = visual.postColor;
  // Palos con estilo: una figura armada una vez por estilo/color/tamaño y pegada.
  if (indice > 0 && visual.postStyle !== 'default' && r > 0) {
    const spr = postSprite(ctx, visual.postStyle, visual.postColor || String(ctx.fillStyle));
    if (spr) {
      ctx.drawImage(spr, x - r * 1.25, y - r * 1.25, r * 2.5, r * 2.5);
      if (visual.lines) { pend.on = true; pend.kind = 'post'; pend.k = 1; pend.x = x; pend.y = y; pend.r = r; }
      return true;
    }
  }
  if (visual.shadows && indice === 0 && r > 0 && !flat3d) softShadow(ctx, x, y, r, true);
  let handled = false;
  try {
    handled = drawBallInner(ctx, x, y, r, indice);
  } finally {
    // Lo que sigue en el juego es el `stroke()` de este mismo disco.
    if (indice === 0 && (visual.lines || visual.ballOutline || visual.ballColor || visual.ballStyle !== 'default')) {
      pend.on = true; pend.kind = 'ball'; pend.k = 1; pend.x = x; pend.y = y; pend.r = r;
    } else if (indice > 0 && visual.lines) {
      pend.on = true; pend.kind = 'post'; pend.k = 1; pend.x = x; pend.y = y; pend.r = r;
    }
  }
  return handled;
}

function drawBallInner(ctx, x, y, r, indice) {
  /*
   * Sólo el disco 0. Los PALOS DEL ARCO también son discos sin jugador y
   * entraban por acá, así que salían con la imagen puesta igual que la pelota.
   * El índice lo trae el parche desde el bucle de dibujo; que la pelota sea el
   * disco 0 lo decide HaxBall, no nosotros (ver BALL_SITE en `game-patch.js`).
   */
  if (indice !== 0) return false;
  if (!(r > 0)) return false;
  const animada = ballGifOn();
  // En la vista 3D la pelota se dibuja plana: la esfera, el giro y la luz los pone la 3D (ver FS3 en view-3d.js).
  const depth = !!(state.config.pitch && state.config.pitch.ball3d) && !(ctx.canvas && ctx.canvas.__tvmFlat);
  ballFx3dOn = false;
  if (!animada && !ballImage && !depth) return false;
  if (depth && !ball3dLogged) { ball3dLogged = true; log('info', 'pelota 3D: dibujando', 'juego'); }

  try {
    ctx.save();
    // El trazo del círculo ya está armado por el `arc()` del juego: recortando
    // contra él la imagen queda redonda sola, sea cuadrada o no.
    ctx.clip();
    /*
     * Con el espejo puesto (ver `wantMirror`), la imagen saldría dada vuelta
     * como todo lo que se dibuja en coordenadas de cancha —y una pelota con un
     * escudo se nota—. Se la vuelve a dar vuelta alrededor de su propio
     * centro. El recorte no se mueve: ya quedó fijado contra el círculo, y un
     * círculo espejado es el mismo círculo.
     */
    if (mirrorOn && !(ctx.canvas && ctx.canvas.__tvmFlat)) {
      ctx.translate(2 * x, 0);
      ctx.scale(-1, 1);
    }
    const roll = depth ? ball3d.motion(ctx, x, y, r, performance.now()) : null;
    ballFx3dOn = depth && (visual.ballStyle !== 'default' || !!visual.ballColor);
    if (ballFx3dOn) { ballFx3d.spin = roll.a + roll.b; ballFx3d.state = roll; }
    if (depth && ballImage && !animada && !ballFx3dOn) {
      // Imagen propia con pelota 3D: se la mapea sobre la esfera y rueda de verdad.
      let tex = ballTexCache.get(ballImage);
      if (!tex) { tex = ball3d.textureOf(ctx.canvas.ownerDocument, ballImage, 128); ballTexCache.set(ballImage, tex); }
      ball3d.sphere(ctx, x, y, r, roll, tex);
      ball3d.shade(ctx, x, y, r);
      ctx.restore();
      return true;
    }
    if (depth) {
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(roll.a + roll.b);
      ctx.translate(-x, -y);
    }
    try { if (animada) {
      const i = ballFrameIndex();
      ctx.drawImage(ballSheet, i * BALL_PX, 0, BALL_PX, BALL_PX, x - r, y - r, 2 * r, 2 * r);
    } else if (ballImage) {
      ctx.drawImage(ballImage, x - r, y - r, 2 * r, 2 * r);
    } } finally { if (depth) ctx.restore(); }
    if (depth && !ballFx3dOn) {
      if (!animada && !ballImage) ball3d.surface(ctx, x, y, r, roll);
      ball3d.shade(ctx, x, y, r);
    }
    ctx.restore();
    return true;
  } catch (err) {
    // El `restore()` va igual: si el clip se queda puesto, se lleva puesto el
    // resto del dibujo de la cancha y no sólo a la pelota.
    try { ctx.restore(); } catch {}
    if (!ballDrawFailed) {
      ballDrawFailed = true;
      log('error', `la pelota no se pudo dibujar: ${err && err.message ? err.message : err}`, 'juego');
    }
    return false;
  }
}

function currentAvatarText() {
  return haxball.clampAvatar(state.config.avatar && state.config.avatar.static);
}

/**
 * ¿Este texto de avatar es MÍO?
 *
 * Antes se comparaba sólo contra el avatar fijo de la config, así que la imagen
 * se caía apenas el avatar cambiaba: con la animación andando (cada cuadro es
 * un texto distinto), al escribir /avatar a mano en el chat, o con la config
 * recién editada. Ahora entran los tres orígenes:
 *
 *   · el avatar fijo de la config
 *   · cada cuadro de la animación
 *   · lo que HaxBall tenga guardado ahora mismo, que es lo que gana si el
 *     jugador lo cambió por fuera del cliente
 */
let cachedAvatarTexts = null;

function invalidateAvatarTextsCache() {
  cachedAvatarTexts = null;
}

function myAvatarTexts() {
  if (cachedAvatarTexts) return cachedAvatarTexts;
  const avatar = state.config.avatar || {};
  const texts = new Set();

  const add = (value) => {
    const clean = haxball.clampAvatar(value);
    if (clean) texts.add(clean);
  };

  add(avatar.static);
  add(readStorage(haxball.AVATAR_KEY));
  if (avatar.animated) for (const frame of avatarFrames(avatar.frames)) add(frame);

  cachedAvatarTexts = texts;
  return texts;
}

/**
 * Precarga la imagen en el contexto del juego: al dibujar tiene que estar lista.
 *
 * La imagen NO pide rol: es un dibujo que hace tu propia máquina sobre tu
 * propio disco y no sale de tu pantalla. Lo que sí pide rol es que se MUEVA,
 * o sea el GIF; sin rol, un GIF se ve como se vería en cualquier lado sin
 * animación: su primer cuadro, quieto.
 */
function loadAvatarImage(view) {
  const file = (state.config.vip && state.config.vip.avatarImage) || '';
  if (!file) {
    // Si había una imagen puesta, la ficha ya está pintada con ella: hay que
    // rehacer la textura o queda la imagen vieja hasta el próximo cambio de avatar.
    const habia = !!(avatarImage || avatarImageSrc || gifSheet);
    avatarImage = null;
    avatarRaw = null;
    avatarImageSrc = '';
    stopGifAvatar();
    safe(shareMyAvatar);
    if (habia) {
      myTextureCanvas = null;
      safe(refreshAvatarTexture);
    }
    return;
  }

  installCanvasHooks(view && view.document);
  // Los cuadros se piden aparte y por IPC: del <img> no se pueden sacar.
  wantGifAvatar(file);

  if (avatarImageSrc === file && avatarImage) return;

  avatarImageSrc = file;
  avatarImage = null;
  const img = new view.Image();
  // Con permiso CORS: una imagen sin él deja la cancha «contaminada» y el navegador
  // no la deja pasar a video (los clips fallaban por eso). Ver `registerAssetProtocol`.
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (avatarImageSrc !== file) return;
    avatarRaw = img;
    avatarImage = cropped(img, 'avatar', 128);
    refreshAvatarTexture();
  };
  img.onerror = () => {
    if (avatarImageSrc !== file) return;
    avatarImage = null;
    log('error', 'No se pudo cargar la imagen del avatar', 'vip');
  };
  img.src = assetUrl('avatar', hashOf(file));
}

/**
 * Deja la pelota lista: publica el hook y carga lo que haya configurado.
 *
 * El hook se publica SIEMPRE, aunque no haya imagen puesta. El parche del
 * bundle pregunta por él en cada cuadro y si no existe rellena como siempre,
 * así que publicarlo de entrada evita depender de en qué orden pasan la carga
 * del juego y el primer cambio de configuración.
 */
function loadBallImage(view) {
  if (!view) return;
  try {
    view.__tvmBall = drawBall;
  } catch (err) {
    log('error', `no se pudo enganchar la pelota: ${err.message}`, 'vip');
    return;
  }

  const file = (state.config.vip && state.config.vip.ballImage) || '';
  if (!file) {
    ballImage = null;
    ballRaw = null;
    ballImageSrc = '';
    stopBallGif();
    return;
  }

  // Los cuadros se piden aparte y por IPC, igual que los del avatar: de un
  // `<img>` no se pueden sacar.
  wantBallGif(file);

  if (ballImageSrc === file && ballImage) return;

  ballImageSrc = file;
  ballImage = null;
  const img = new view.Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => { if (ballImageSrc === file) { ballRaw = img; ballImage = cropped(img, 'ball', 256); } };
  img.onerror = () => {
    if (ballImageSrc !== file) return;
    ballImage = null;
    log('error', 'No se pudo cargar la imagen de la pelota', 'vip');
  };
  img.src = assetUrl('ball', hashOf(file));
}

/** Sin rol no hay animación; la imagen fija la puede poner cualquiera. */
function wantBallGif(file) {
  if (!file) {
    if (ballGifAsked) stopBallGif();
    return;
  }
  // Ya se preguntó por este archivo: la respuesta, sea la que sea, ya llegó.
  if (ballGifAsked === file) return;
  ballGifAsked = file;
  ipcRenderer.send('game:want-ball-gif');
}

function stopBallGif() {
  ballGifBytes = null;
  ballGifAsked = '';
  forgetBallFrames();
}

/** Lo que vive en el documento del juego y no sobrevive a una recarga. */
function forgetBallFrames() {
  ballSheet = null;
  ballDelays = null;
  ballTotalMs = 0;
}

/**
 * Decodifica el GIF de la pelota a una tira de cuadros de 128×128.
 *
 * Mucho más simple que el del avatar: aquel tiene que REEMPLAZAR el
 * `CanvasPattern` con el que HaxBall dibuja el disco, porque un patrón se queda
 * con una foto del canvas. Acá no hay patrón — el hook dibuja directo sobre el
 * contexto en cada cuadro —, así que alcanza con tener los cuadros a mano.
 */
function buildBallFrames() {
  const doc = gameDocument();
  const view = doc && doc.defaultView;
  if (!doc || !view || !ballGifBytes) return;

  forgetBallFrames();

  const corte = cropOf('ball');
  const delays = [];
  let sheet = null;
  let sheetCtx = null;
  let tmp = null;
  let tmpCtx = null;
  let datos = null;

  const onCuadro = (rgba, retardo, indice, ancho, alto) => {
    if (!sheet) {
      sheet = doc.createElement('canvas');
      sheet.width = BALL_PX * gif.MAX_CUADROS;
      sheet.height = BALL_PX;
      sheetCtx = sheet.getContext('2d');
      tmp = doc.createElement('canvas');
      tmp.width = ancho;
      tmp.height = alto;
      tmpCtx = tmp.getContext('2d');
      // El ImageData se crea en el realm del juego: el buffer que entrega el
      // decodificador es de este módulo y se reusa entre cuadros.
      datos = new view.ImageData(ancho, alto);
    }
    datos.data.set(rgba);
    tmpCtx.putImageData(datos, 0, 0);
    sheetCtx.clearRect(indice * BALL_PX, 0, BALL_PX, BALL_PX);
    if (corte) paintCropped(sheetCtx, tmp, ancho, alto, indice * BALL_PX, 0, BALL_PX, corte);
    else sheetCtx.drawImage(tmp, 0, 0, ancho, alto, indice * BALL_PX, 0, BALL_PX, BALL_PX);
    delays.push(retardo);
  };

  /*
   * Si el GIF no se puede leer hay que DECIRLO: quedarse con la imagen fija en
   * silencio es indistinguible de que todo haya andado bien. Es la misma
   * lección que dejó el GIF de 640×640 del avatar.
   */
  try {
    gif.decode(ballGifBytes, onCuadro);
  } catch (err) {
    log('error', `El GIF de la pelota no se pudo leer: ${err.message}`, 'vip');
    notify(`Ese GIF no se puede animar: ${err.message}`, 'err');
    return;
  }

  if (!sheet || delays.length < 2) {
    log('info', 'El GIF de la pelota tiene un solo cuadro: se usa como imagen fija', 'vip');
    return;
  }

  ballSheet = sheet;
  ballDelays = delays;
  ballTotalMs = delays.reduce((sum, ms) => sum + ms, 0) || 0;
  log('info', `pelota animada: ${delays.length} cuadros`, 'vip');
}

/* ------------------------------------------------------------------ *
 * Avatar animado (GIF)
 * ------------------------------------------------------------------ *
 * El disco se dibuja con un CanvasPattern que HaxBall arma una sola vez, al
 * cambiar el avatar. Para animarlo hay que REEMPLAZAR ese patrón: repintar la
 * textura no sirve, porque un patrón se queda con una foto del canvas y no lo
 * vuelve a mirar (medido en Chromium 91).
 *
 * Reemplazarlo, en cambio, no cuesta nada: el que dibuja el disco hace
 * `fillStyle = b.ak` en cada cuadro y por cada disco, así que alcanza con
 * escribirle esa propiedad cada tanto. Medido: dibujar el disco cuesta 4,86 µs
 * con el patrón de siempre y 5,18 µs rotando veinte patrones EN CADA CUADRO
 * —el peor caso imaginable, que no es el real—, y una asignación son 0,012 µs.
 *
 * El trabajo de verdad se paga una sola vez y fuera de la partida:
 * decodificar el GIF (≈5 ms) y armar una textura por cuadro (≈3,4 ms cada una,
 * repartidas para no comerse un cuadro entero).
 *
 * Quién nos da el objeto del disco es el parche del bundle: ver `patchAvatar`
 * en game-patch.js. Sin parche no hay animación y queda la imagen fija, que es
 * exactamente el comportamiento anterior.
 */

/** Bytes del archivo, para poder rearmar todo si el juego se recarga. */
let gifBytes = null;
let gifSrc = '';
/** Por qué archivo se preguntó ya, sea GIF o no. Ver `wantGifAvatar`. */
let gifAsked = '';
/**
 * Los cuadros, todos en un mismo canvas de 64·N × 64 y sin las franjas debajo.
 *
 * Una tira y no un canvas por cuadro porque reservar un canvas cuesta ~3 ms:
 * con veinte cuadros eran 68 ms de tirón. Así se reserva uno solo y cada cuadro
 * se saca con el rectángulo de origen de `drawImage`.
 */
let gifSheet = null;
/** Cuánto dura cada cuadro, en ms. Su largo es la cantidad de cuadros. */
let gifDelays = null;
/** El patrón terminado de cada cuadro (franjas + dibujo), armado a demanda. */
let gifPatterns = null;
let gifIndex = 0;
let gifTimer = null;
/** Vigila que el aviso del parche llegue. Ver el final de `buildGifFrames`. */
let gifCheckTimer = null;
/** Canvas donde se componen las texturas. Se reusa: el patrón se queda con una
 *  foto, así que el mismo canvas sirve para todos los cuadros. */
let gifCompose = null;
/** Las franjas del equipo, tal como estaban antes de pintarles el avatar. */
let avatarBase = null;
/** Tu disco y el nombre de la propiedad del patrón. Lo da el parche. */
let avatarTarget = null;
/** Si el último `fillText` sobre una textura de 64×64 era el de tu disco. */
let lastTextureMine = false;

/**
 * De quién es la textura que se está rearmando AHORA, dicho por el juego.
 *
 * `true`/`false` es un veredicto de identidad: el parche comparó el jugador de
 * esta textura contra el jugador local, por su id de sala. `null` es «no se
 * sabe» y tiene dos causas, las dos legítimas:
 *
 *   · El parche del bundle no aplicó (HaxBall se actualizó y los anclajes ya no
 *     encajan).
 *   · No hay jugador local: un replay, o la vista previa de una sala.
 *
 * En esos dos casos se vuelve al criterio viejo —el texto del avatar—, que se
 * equivoca con los que copian tu avatar pero al menos te pinta a vos.
 */
let textureOwner = null;

/**
 * Las texturas de disco que son TUYAS, para los estilos de ficha (metal, vidrio,
 * neón…), que son sólo para tu ficha. Se marcan en `createPattern`, a partir del
 * veredicto que `__tvmAvatarPre` deja justo antes de rearmar cada textura.
 * `ownerVerdictSeen` dice si alguna vez llegó un veredicto: si el parche del
 * bundle no aplicó nunca llega, y en ese caso el estilo vale para todas las
 * fichas en vez de no verse en ninguna.
 */
let textureMineHint = null;
let ownerVerdictSeen = false;
const minePatterns = new WeakSet();

function gifOn() {
  return !!(gifSheet && gifDelays && gifDelays.length > 1);
}

/**
 * Le pide los bytes al proceso principal. Sin rol no hay animación.
 *
 * Acá NO se mira si el archivo termina en `.gif`, y eso es a propósito: la
 * extensión miente. Un GIF bajado de la web se guarda como `.png` todo el
 * tiempo, y con el filtro puesto acá ese avatar no animaba nunca sin que nada lo
 * dijera. Quién es un GIF de verdad lo decide el proceso principal, que es el
 * único que puede abrir el archivo y mirarle la firma; si no lo es, contesta
 * `null` y se apaga solo.
 */
function wantGifAvatar(file) {
  if (!file) {
    if (gifSrc || gifAsked) stopGifAvatar();
    return;
  }
  // Ya se preguntó por este archivo: la respuesta, sea la que sea, ya llegó.
  // Sin esto, una imagen que no es GIF se volvía a pedir en cada carga.
  if (gifAsked === file) return;
  gifAsked = file;
  ipcRenderer.send('game:want-avatar-gif');
}

function stopGifAvatar() {
  gifBytes = null;
  gifSrc = '';
  gifAsked = '';
  forgetGifTextures();
}

/** Lo que vive en el documento del juego y no sobrevive a una recarga. */
function forgetGifTextures() {
  clearTimeout(gifTimer);
  clearTimeout(gifCheckTimer);
  gifTimer = null;
  gifCheckTimer = null;
  gifSheet = null;
  gifDelays = null;
  gifPatterns = null;
  gifCompose = null;
  avatarBase = null;
  avatarTarget = null;
  gifIndex = 0;
}

/**
 * Decodifica el GIF y deja los cuadros listos para pintar.
 *
 * Se escala todo a 64×64 acá, que es el tamaño de la textura del disco: así la
 * memoria no depende del tamaño del archivo —16 KB por cuadro, mida el GIF 64
 * píxeles de lado o 512— y componer después es un `drawImage` sin escalado.
 */
function buildGifFrames() {
  const doc = gameDocument();
  const view = doc && doc.defaultView;
  if (!doc || !view || !gifBytes) return;

  clearTimeout(gifTimer);
  gifTimer = null;
  gifPatterns = null;
  gifIndex = 0;

  const corte = cropOf('avatar');
  const delays = [];
  let sheet = null;
  let sheetCtx = null;
  let tmp = null;
  let tmpCtx = null;
  let datos = null;

  const onCuadro = (rgba, retardo, indice, ancho, alto) => {
    if (!sheet) {
      // Cuántos cuadros tiene el GIF se sabe recién al terminar de leerlo, así
      // que la tira se reserva para el tope: 1 MB de canvas que se libera con
      // el documento. Agrandarla después costaría copiar todo lo dibujado.
      sheet = doc.createElement('canvas');
      sheet.width = 64 * gif.MAX_CUADROS;
      sheet.height = 64;
      sheetCtx = sheet.getContext('2d');
      tmp = doc.createElement('canvas');
      tmp.width = ancho;
      tmp.height = alto;
      tmpCtx = tmp.getContext('2d');
      // El ImageData se crea en el realm del juego y se copia adentro: el
      // buffer que entrega el decodificador es de este módulo y se reusa.
      datos = new view.ImageData(ancho, alto);
    }
    datos.data.set(rgba);
    tmpCtx.putImageData(datos, 0, 0);
    sheetCtx.clearRect(indice * 64, 0, 64, 64);
    if (corte) paintCropped(sheetCtx, tmp, ancho, alto, indice * 64, 0, 64, corte);
    else sheetCtx.drawImage(tmp, 0, 0, ancho, alto, indice * 64, 0, 64, 64);
    delays.push(retardo);
  };

  /*
   * Si el GIF no se puede leer hay que DECIRLO.
   *
   * Esto corría dentro de un `safe()`, que manda el error al registro y sigue:
   * el avatar quedaba fijo y desde afuera era idéntico a que todo hubiera
   * andado. Es exactamente lo que pasó con un GIF de 640×640, que el tope viejo
   * de 512 rechazaba (ver MAX_LADO en gif.js).
   */
  const t0 = Date.now();
  let info;
  try {
    info = gif.decode(gifBytes, onCuadro);
  } catch (err) {
    log('error', `El GIF del avatar no se pudo leer: ${err.message}`, 'vip');
    notify(`Ese GIF no se puede animar: ${err.message}`, 'err');
    return;
  }

  if (!sheet || delays.length < 2) {
    log('info', 'El GIF del avatar tiene un solo cuadro: se usa como imagen fija', 'vip');
    return;
  }

  gifSheet = sheet;
  gifDelays = delays;
  gifCompose = doc.createElement('canvas');
  gifCompose.width = gifCompose.height = 64;

  log('info',
    `Avatar animado listo: ${delays.length} cuadros de ${info.ancho}×${info.alto}` +
    `${info.recortado ? ` (recortado a ${gif.MAX_CUADROS})` : ''} en ${Date.now() - t0} ms`,
    'vip');

  // Si el disco ya estaba identificado, arranca sin esperar al próximo cambio
  // de avatar; si no, arranca cuando el parche lo avise.
  if (avatarTarget) startGifAvatar();

  /*
   * Y si ese aviso no llega nunca, se dice.
   *
   * Sin el parche del bundle no hay a quién cambiarle el patrón: el GIF queda
   * quieto en su primer cuadro, que es exactamente lo que se ve cuando todo
   * anduvo salvo el parche. Sin este renglón, esos dos casos son idénticos
   * desde afuera — y ya pasó una vez, con la copia parcheada vieja guardada en
   * disco (ver PATCH_VERSION en game-patch.js).
   */
  clearTimeout(gifCheckTimer);
  gifCheckTimer = setTimeout(() => {
    gifCheckTimer = null;
    if (avatarTarget || state.view !== 'game') return;
    log('error',
      'El GIF se decodificó pero el disco no se pudo enganchar: el parche del bundle no aplicó y el avatar queda quieto',
      'vip');
  }, 8000);
}

/**
 * Guarda las franjas del equipo, que es lo que va DEBAJO del dibujo.
 *
 * Se copian en el momento justo: adentro del hook de `fillText`, cuando la
 * textura ya tiene las franjas pintadas y todavía no tiene el avatar encima.
 */
function keepAvatarBase(ctx) {
  const doc = gameDocument();
  if (!doc) return;
  if (!avatarBase || avatarBase.width !== 64) {
    avatarBase = doc.createElement('canvas');
    avatarBase.width = avatarBase.height = 64;
  }
  const base = avatarBase.getContext('2d');
  base.clearRect(0, 0, 64, 64);
  try {
    base.drawImage(ctx.canvas, 0, 0);
  } catch {
    avatarBase = null;
  }
}

/** La textura terminada de un cuadro: franjas abajo, dibujo encima. */
function gifPattern(indice) {
  if (!gifOn() || !avatarBase || !gifCompose) return null;
  if (!gifPatterns) gifPatterns = new Array(gifDelays.length).fill(null);
  if (gifPatterns[indice]) return gifPatterns[indice];

  const ctx = gifCompose.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.drawImage(avatarBase, 0, 0);
  ctx.drawImage(gifSheet, indice * 64, 0, 64, 64, 0, 0, 64, 64);
  // `createPattern` se queda con una FOTO del canvas, así que el mismo canvas
  // sirve para el cuadro siguiente sin pisar el patrón que ya se armó.
  gifPatterns[indice] = ctx.createPattern(gifCompose, 'no-repeat');
  return gifPatterns[indice];
}

/**
 * El parche avisa que HaxBall rearmó la textura de un disco.
 *
 * Llega para TODOS los discos; el nuestro se reconoce por el `fillText` que
 * acaba de pasar (mismo `sr()`, dos líneas antes). Y llega también cuando
 * cambian las franjas —te cambiaste de equipo, la sala cambió los colores—,
 * que es justo cuando las texturas armadas dejan de servir.
 */
function onAvatarTexture(obj, texto, prop) {
  /*
   * El veredicto del propio objeto gana sobre el que dejó el `fillText`: es el
   * mismo dato pero de primera mano, y no depende de que el gancho del canvas
   * haya llegado a correr para esta textura.
   */
  const mia = obj && typeof obj.__tvmMine === 'boolean' ? obj.__tvmMine : lastTextureMine;
  if (!mia || !obj || typeof prop !== 'string') {
    // Dejó de ser tuyo (el host te puso otro avatar): se suelta y HaxBall
    // sigue dibujando lo suyo.
    if (avatarTarget && avatarTarget.obj === obj) {
      avatarTarget = null;
      clearTimeout(gifTimer);
      gifTimer = null;
    }
    return;
  }

  avatarTarget = { obj, prop };
  // Las franjas de abajo son otras: lo armado ya no vale.
  gifPatterns = null;
  gifIndex = 0;
  if (gifOn()) startGifAvatar();
}

function startGifAvatar() {
  clearTimeout(gifTimer);
  gifTimer = null;
  if (!gifOn() || !avatarTarget) return;
  gifTimer = setTimeout(() => safe(tickGif), gifDelays[gifIndex] || 100);
}

/**
 * ¿Hay alguien mirando el disco?
 *
 * Mismo criterio que el techo de cuadros: fuera de la cancha, minimizado o con
 * un panel del cliente encima no hay nada que animar. No es por lo que cuesta
 * —una asignación son 12 ns— sino porque un temporizador que corre para nadie
 * despierta al proceso y se lleva su rebanada del hilo del juego.
 */
function gifWanted() {
  return state.view === 'game' && !state.minimized && !state.clientPanelOpen;
}

function tickGif() {
  gifTimer = null;
  if (!gifOn() || !avatarTarget) return;

  if (!gifWanted()) {
    // Pausado: se vuelve a mirar cada tanto en vez de dejar de existir.
    gifTimer = setTimeout(() => safe(tickGif), 250);
    return;
  }

  gifIndex = (gifIndex + 1) % gifDelays.length;
  const patron = gifPattern(gifIndex);
  // Esto es TODO el costo por cuadro de animación: una asignación.
  if (patron) avatarTarget.obj[avatarTarget.prop] = patron;
  gifTimer = setTimeout(() => safe(tickGif), gifDelays[gifIndex] || 100);
}


/** Number corto y estable a partir de la ruta: sirve de versión para la caché. */
function hashOf(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/* ── Cuando el host te cambia el avatar ──────────────────────────────────────
 *
 * Muchas salas tienen scripts que le ponen un avatar temporal a los jugadores
 * (el número de pick, un ⚽ al que hizo el gol, una marca del equipo). Con eso
 * puesto, el texto que llega al canvas ya no es el tuyo y la imagen se caía
 * hasta que el host lo soltaba.
 *
 * Se puede arreglar porque en `game-min.js` el avatar del jugador son DOS
 * campos, y el del host gana:
 *
 *     A(a,b){ ... let d = null != a.Sd ? a.Sd : a.Zb ...   // Sd = el del host
 *             ... this.sr(this.Zf) }                        // Zb = el tuyo
 *
 * Al hook sólo le llega el texto ya elegido, así que por texto no hay forma de
 * distinguirlos. Pero la textura sí se puede: cada jugador tiene SU PROPIO
 * canvas de 64×64, creado una sola vez en el constructor de su renderer —
 *
 *     let a=window.document.createElement("canvas");
 *     a.width=64; a.height=64; this.Kb=a.getContext("2d",null);
 *
 * — y ese objeto no cambia en toda la partida. Así que la primera vez que se
 * reconoce tu avatar por texto se recuerda EL CANVAS, y de ahí en más ése es
 * tu disco, diga lo que diga el texto.
 *
 * Si otro jugador usa exactamente tu mismo avatar de texto, la marca se pasa a
 * su canvas: es la misma limitación que ya tenía el mecanismo por texto, y es
 * sólo cosmético y local.
 */
let myTextureCanvas = null;

/** El canvas de tu disco deja de valer cuando se recarga el juego. */
function forgetMyTexture() {
  discObjs.clear();
  textureNick = null;
  myTextureCanvas = null;
}

/* ------------------------------------------------------------------ *
 * 5 · Quién hizo el gol
 * ------------------------------------------------------------------ *
 * HaxBall no dice el autor por ningún lado: el chat canta "Red Scores!" y el
 * marcador sube, nada más. El autor hay que deducirlo, y para eso hace falta
 * saber dónde está la pelota y dónde está cada jugador en cada cuadro.
 *
 * Ese estado lo publica el parche del bundle: llama a `window.__tvmTick(sala)`
 * una vez por cuadro dentro del dibujo del minimapa, y deja en `window.__tvmF`
 * los nombres minificados de los campos que hacen falta. Ver `game-patch.js`.
 *
 * Con eso el cálculo es el clásico: el último que tocó la pelota hizo el gol, y
 * el anterior —si es del mismo equipo, es otro jugador y tocó hace poco— dio la
 * asistencia. Si el último toque es de un jugador del equipo contrario al que
 * sumó, es gol en contra y no lleva asistencia.
 *
 * ── El reloj es el de la PARTIDA, no el de la pared ─────────────────────────
 *
 * En un replay a 8x, siete segundos de partido pasan en menos de uno real. Si
 * la ventana de asistencia se midiera con `Date.now()`, a velocidad alta
 * entrarían pases de hace media cancha y a 0.25x no entraría ninguno. Por eso
 * el tiempo se acumula multiplicado por la velocidad del reproductor, que el
 * mismo parche publica en `window.__tvmReplay`.
 */

/** Cuánto tiempo de partido puede haber pasado entre la asistencia y el gol. */
const ASSIST_WINDOW_MS = 8000;

/** Tras un gol no se cuentan toques: el saque del medio no es un pase. */
const GOAL_GRACE_MS = 3000;

/** El mismo jugador pegado a la pelota es UN toque, no sesenta por segundo. */
const TOUCH_REPEAT_MS = 400;

/**
 * Margen sobre la suma de radios para dar un toque por bueno.
 *
 * Era 3 px, y de ahí salía la mitad de las atribuciones equivocadas: con ese
 * margen "estar cerca" contaba como tocar, así que el arquero parado al lado se
 * llevaba el gol de un tiro que nunca tocó. Ahora los radios se tienen que estar
 * pisando de verdad, y las patadas —que son casi todos los goles— ya no dependen
 * de esto: las canta el motor (ver `installKickHook`).
 */
const TOUCH_SLACK = 1.5;

/* ── Que el contacto haya sido un golpe de verdad ───────────────────────── *
 *
 * Estar pegado a la pelota no es tocarla, y con la extrapolación puesta esa
 * diferencia importa: el cliente simula hacia adelante para tapar el ping, así
 * que lo que se ve va adelantado y un jugador puede aparecer pisando la pelota
 * sin haberla tocado nunca. De ahí salían los toques inventados —amagar pegado
 * a la pelota contaba como toque— y con ellos goles y asistencias mal dadas.
 *
 * La cercanía sola no alcanza, entonces: además tiene que haberle pasado algo a
 * la pelota. La fricción la frena y NUNCA la desvía, así que si acelera o
 * cambia de rumbo, alguien la golpeó. Un amague no la mueve, y deja de contar.
 *
 * Los rebotes contra las paredes y los postes también la desvían, pero eso no
 * ensucia nada: el toque se le adjudica igual a un jugador en contacto, y con
 * la pared no hay nadie en contacto.
 */

/** Por debajo de esto está quieta y no hay rumbo que comparar (px por ms). */
const BALL_STILL = 0.02;
/** Cuánto tiene que acelerar para ser un golpe y no ruido de la medición. */
const BALL_SPEED_JUMP = 1.15;
/** Coseno del giro que tiene que dar el rumbo para contar como golpe (~20°). */
const BALL_TURN_COS = 0.94;

/** La memoria de la pelota, para poder comparar contra el cuadro anterior. */
function newBallMemory() {
  return { x: 0, y: 0, vx: 0, vy: 0, seen: false };
}

/**
 * ¿La pelota acaba de recibir un golpe?
 *
 * La velocidad se saca de las posiciones de dos cuadros seguidos, así que no
 * hace falta que el parche capture ningún campo nuevo. `advanced` son los
 * milisegundos de PARTIDO entre los dos, que es el reloj con el que se mueve la
 * pelota (en un replay a 8x, un cuadro son ocho milisegundos de partido).
 *
 * Hay que llamarla en TODOS los cuadros, incluso cuando el resultado se va a
 * descartar: si se saltea alguno, la velocidad anterior queda vieja y la
 * comparación siguiente compara contra cualquier cosa.
 */
/** La posición de la pelota, o null. La pelota es siempre el disco 0. */
function ballPos(f, match) {
  const world = match && match[f.world];
  const discs = world && world[f.discs];
  const ball = discs && discs[0];
  return (ball && ball[f.pos]) || null;
}

function ballWasHit(into, f, match, advanced) {
  const at = ballPos(f, match);
  if (!at) return false;

  const memory = into.ball;

  // Primer cuadro, o un salto en la barra de tiempo del replay: se toma la
  // posición como punto de partida y recién el próximo cuadro puede opinar.
  if (!memory.seen || !(advanced > 0)) {
    memory.x = at.x;
    memory.y = at.y;
    memory.vx = 0;
    memory.vy = 0;
    memory.seen = true;
    return false;
  }

  const vx = (at.x - memory.x) / advanced;
  const vy = (at.y - memory.y) / advanced;
  const wasVx = memory.vx;
  const wasVy = memory.vy;

  memory.x = at.x;
  memory.y = at.y;
  memory.vx = vx;
  memory.vy = vy;

  const before = Math.sqrt(wasVx * wasVx + wasVy * wasVy);
  const now = Math.sqrt(vx * vx + vy * vy);

  // Quieta y sigue quieta: no hay nada que mirar.
  if (before < BALL_STILL && now < BALL_STILL) return false;

  // Aceleró. Sola no puede: la fricción sólo la frena.
  if (now > before * BALL_SPEED_JUMP + BALL_STILL) return true;

  // Cambió de rumbo. La fricción tampoco la dobla.
  if (before >= BALL_STILL && now >= BALL_STILL) {
    const aligned = (wasVx * vx + wasVy * vy) / (before * now);
    if (aligned < BALL_TURN_COS) return true;
  }

  return false;
}

/** Radios de fábrica, por si el parche no pudo capturar el campo del radio. */
const DEFAULT_PLAYER_RADIUS = 15;
const DEFAULT_BALL_RADIUS = 10;

const tracker = {
  /** Los nombres de campo que dejó el parche, o null si no entró. */
  fields: null,
  /** Milisegundos de PARTIDO acumulados. Base de todas las ventanas. */
  clock: 0,
  lastAt: 0,
  /** Últimos toques, del más viejo al más nuevo: `{ name, team, at }`. */
  touches: [],
  /** Dónde y cómo venía la pelota, para saber si un contacto la movió. */
  ball: newBallMemory(),
  /** Hasta cuándo (en reloj de partido) se ignoran los toques. */
  quietUntil: 0,
  /**
   * El objeto de la partida que estamos siguiendo.
   *
   * Se guarda el objeto y no un `boolean`: HaxBall arma uno nuevo por partido, y
   * mirar sólo si hay o no hay partido no alcanza. Entre un partido y el
   * siguiente el anterior queda en null un ratito, y a 8x ese hueco puede caer
   * entero entre dos cuadros dibujados — el resumen seguía sumando goles del
   * partido nuevo abajo de los del viejo. Comparando la identidad, un partido
   * nuevo se nota aunque no hayamos visto el hueco.
   */
  match: null,
  /** La sala a la que ya se le enganchó la patada. */
  room: null,
  /** La ficha del partido: posesión, pases, distancia y remates. */
  card: newCard()
};

/* ------------------------------------------------------------------ *
 * La ficha del partido
 * ------------------------------------------------------------------ *
 * Todo esto sale del tick que ya corría: no hace falta capturar ni un campo
 * nuevo del bundle. Son cuatro cuentas por cuadro y ninguna asigna memoria en
 * el camino caliente — los Map se llenan una vez por jugador, no por cuadro.
 *
 * Qué es cada cosa, porque los números tienen que poder explicarse:
 *
 *   posesión ...... milisegundos en los que la pelota "era" de ese jugador, o
 *                   sea desde que la tocó hasta que la tocó otro. Es la misma
 *                   definición que usa el fútbol de verdad.
 *   pases ......... dos toques seguidos del MISMO equipo. Si el segundo es del
 *                   rival, es pérdida. No distingue un pase buscado de un
 *                   rebote afortunado: nadie puede, ni mirándolo.
 *   distancia ..... la suma de lo que se movió el disco, cuadro a cuadro.
 *   remate ........ la velocidad de la pelota más alta que se le vio a cada uno
 *                   justo después de tocarla.
 * ------------------------------------------------------------------ */

function newCard() {
  return {
    /** nombre → { team, possession, passes, turnovers, distance, topShot, touches } */
    players: new Map(),
    /** Quién tiene la pelota ahora mismo, para cobrarle la posesión. */
    owner: null,
    /** Posición anterior de cada disco, para la distancia. */
    lastAt: new Map(),
    /** Cuántos ms de partido se contaron, para sacar porcentajes. */
    total: 0,
    /** La posesión por equipo, en ms: la línea del marcador. */
    teamMs: { Red: 0, Blue: 0 }
  };
}

function cardEntry(card, name, team) {
  let e = card.players.get(name);
  if (!e) {
    e = { team, possession: 0, passes: 0, turnovers: 0, distance: 0, topShot: 0, touches: 0 };
    card.players.set(name, e);
  }
  // El equipo puede cambiar en medio del partido: vale el último.
  if (team) e.team = team;
  return e;
}

/**
 * Un toque, desde el punto de vista de la ficha.
 *
 * Lo llama `recordTouch` sólo cuando el toque es NUEVO —no en cada cuadro que
 * el jugador sigue pegado a la pelota— así que un pase es un pase y no
 * doscientos.
 */
function cardTouch(card, name, team) {
  const e = cardEntry(card, name, team);
  e.touches++;

  const antes = card.owner;
  if (antes && antes.name !== name) {
    const suyo = cardEntry(card, antes.name, antes.team);
    if (antes.team && team && antes.team === team) suyo.passes++;
    else suyo.turnovers++;
  }
  card.owner = { name, team };
}

/** La distancia recorrida y la posesión, que se cobran por cuadro. */
/* Nombre y equipo de cada jugador, leídos una vez y no en cada cuadro: antes cada cuadro armaba
   dos cadenas nuevas por jugador (22 jugadores a 144 cuadros por segundo son miles por segundo). */
const cardNames = new WeakMap();

function cardTick(card, f, room, advanced) {
  if (!(advanced > 0)) return;
  card.total += advanced;

  if (card.owner) {
    cardEntry(card, card.owner.name, card.owner.team).possession += advanced;
    if (card.teamMs[card.owner.team] !== undefined) card.teamMs[card.owner.team] += advanced;
  }

  const players = room[f.players];
  if (!players || !f.name) return;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const disc = p[f.disc];
    const at = disc && disc[f.pos];
    if (!at) continue;

    const raw = p[f.name];
    let c = cardNames.get(p);
    if (!c || c.raw !== raw) {
      c = { raw, name: String(raw || '').trim(), traw: undefined, team: null };
      cardNames.set(p, c);
    }
    const name = c.name;
    if (!name) continue;

    const prev = card.lastAt.get(name);
    if (prev) {
      const dx = at.x - prev.x;
      const dy = at.y - prev.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      // Un salto grande es un saque del medio o un cambio de partido, no una
      // corrida: se descarta en vez de inflar el número.
      if (d < 60) {
        const t = p[f.team];
        const traw = t ? t[f.name] : '';
        if (c.traw !== traw) { c.traw = traw; c.team = t ? canonicalTeam(String(traw || '')) : null; }
        cardEntry(card, name, c.team).distance += d;
      }
      prev.x = at.x;
      prev.y = at.y;
    } else {
      card.lastAt.set(name, { x: at.x, y: at.y });
    }
  }
}

/** El identificador de equipo, ya canónico (ver `whoIs`). */
function teamNameOf(f, player) {
  if (!f.name || !player[f.team]) return null;
  return canonicalTeam(String(player[f.team][f.name] || ''));
}

/**
 * La ficha lista para mandar. Se ordena acá y no del otro lado: el que sabe qué
 * significa cada número es este archivo.
 */
function cardPayload(card) {
  if (!card || !card.players.size) return null;
  const total = card.total || 1;
  const filas = [];
  for (const [name, e] of card.players) {
    filas.push({
      name,
      team: e.team || null,
      possession: Math.round((e.possession / total) * 100),
      passes: e.passes,
      turnovers: e.turnovers,
      /* De unidades de cancha a metros de mentira: la cancha clásica mide 840
         de ancho y se la trata como 100 m, que es lo que hace que el número se
         pueda leer («corrió 2,1 km») en vez de ser un entero sin unidad. */
      distance: Math.round((e.distance / 8.4) / 10) * 10,
      topShot: Math.round(e.topShot),
      touches: e.touches
    });
  }
  filas.sort((a, b) => b.possession - a.possession || b.touches - a.touches);

  const equipos = { Red: 0, Blue: 0 };
  for (const fila of filas) if (fila.team && equipos[fila.team] !== undefined) equipos[fila.team] += fila.possession;

  return { players: filas.slice(0, 12), teams: equipos, seconds: Math.round(total / 1000) };
}

/* ── Bitácora del partido (para el informe) ──────────────────────────────────
 *
 * Todo lo que pide el informe de un partido oficial: quiénes jugaron, quién
 * entró por quién, goles y asistencias por equipo, goles en contra, y el
 * momento en que a cada equipo le hicieron el primer gol (la valla invicta).
 *
 * Costo: UNA muestra por segundo de partido (no por cuadro). Cada muestra
 * recorre los ~10 jugadores una vez. Ya no corre en vivo: sólo cuando se pide el
 * informe de una grabación (`analyzeReplay` con `report`).
 *
 */
const mlog = {
  on: false,
  lastSec: -1,
  startedAt: 0,
  side: null,          // { Red: -1|1, Blue: -1|1 }: de qué lado de x=0 defiende cada uno
  teams: { Red: null, Blue: null },
  goals: [],
  subs: [],
  starters: { Red: [], Blue: [] },
  everyone: new Map(), // nombre → equipo con el que más estuvo
  conceded: { Red: null, Blue: null } // reloj del primer gol que recibió cada equipo
};

function mlogStart() {
  mlog.on = true;
  mlog.lastSec = -1;
  mlog.startedAt = Date.now();
  mlog.side = null;
  mlog.teams = { Red: null, Blue: null };
  mlog.goals = [];
  mlog.subs = [];
  mlog.starters = { Red: [], Blue: [] };
  mlog.everyone = new Map();
  mlog.conceded = { Red: null, Blue: null };
}

function mlogClockText(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Una vez por segundo de partido. */
function mlogTick(f, room, match) {
  if (!mlog.on || !f.name) return;
  const S = f.score;
  const sec = S ? Number(match[S.time]) : NaN;
  if (!Number.isFinite(sec)) return;
  const whole = Math.floor(sec);
  if (whole === mlog.lastSec) return;
  mlog.lastSec = whole;

  const players = room[f.players];
  if (!players) return;

  // Quién está en cada equipo ahora y quién es el más atrasado.
  const now = { Red: new Set(), Blue: new Set() };
  const sum = { Red: 0, Blue: 0 };
  const count = { Red: 0, Blue: 0 };
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const disc = p && p[f.disc];
    const at = disc && disc[f.pos];
    if (!at) continue;
    const { name, team } = whoIs(f, p);
    if (!name || (team !== 'Red' && team !== 'Blue')) continue;
    now[team].add(name);
    sum[team] += at.x;
    count[team]++;
  }

  // Primera muestra con gente en los dos equipos: ahí quedan los titulares y
  // se sabe de qué lado defiende cada uno (el que tiene la media en x < 0 defiende la izquierda).
  if (!mlog.side) {
    if (!count.Red || !count.Blue) return;
    mlog.side = { Red: sum.Red / count.Red < 0 ? -1 : 1, Blue: sum.Blue / count.Blue < 0 ? -1 : 1 };
    mlog.starters = { Red: [...now.Red], Blue: [...now.Blue] };
    mlog.teams = { Red: new Set(now.Red), Blue: new Set(now.Blue) };
    for (const t of ['Red', 'Blue']) for (const n of now[t]) mlog.everyone.set(n, t);
    return;
  }

  // Cambios: quien aparece en un equipo y quien se fue de él, en orden.
  for (const t of ['Red', 'Blue']) {
    const before = mlog.teams[t];
    const entered = [];
    const left = [];
    for (const n of now[t]) if (!before.has(n)) entered.push(n);
    for (const n of before) if (!now[t].has(n)) left.push(n);
    if (entered.length || left.length) {
      const n = Math.max(entered.length, left.length);
      for (let i = 0; i < n && mlog.subs.length < 60; i++) {
        mlog.subs.push({ team: t, in: entered[i] || null, out: left[i] || null, at: mlogClockText(sec) });
      }
      for (const name of entered) mlog.everyone.set(name, t);
    }
    mlog.teams[t] = new Set(now[t]);
  }
}

/** Anota un gol (ya con autor y asistencia). */
function mlogGoal(goal) {
  if (!mlog.on || !goal) return;
  const scoring = goal.team === 'Red' ? 'Red' : 'Blue';
  const conceding = scoring === 'Red' ? 'Blue' : 'Red';
  const clock = goal.clock || mlogClockText(0);
  mlog.goals.push({
    team: scoring,
    scorer: goal.scorer || null,
    scorerTeam: goal.scorerTeam || null,
    assist: goal.assist || null,
    own: !!goal.own,
    clock
  });
  // El primer gol que recibe cada equipo es lo que corta su valla invicta.
  if (!mlog.conceded[conceding]) mlog.conceded[conceding] = clock;
}

/** Arma el informe del partido que se acaba de recorrer. Devuelve null si no llegó a nada. */
function mlogBuild(score) {
  if (!mlog.on) return null;
  mlog.on = false;
  if (!mlog.side) return null; // nunca hubo dos equipos en cancha
  const endSec = mlog.lastSec;
  if (endSec < 30) return null; // un partido que no llegó a nada no se informa

  const side = (t) => {
    const starters = mlog.starters[t].slice();
    const first = new Set(starters);
    // Cambios: el que aparece y no era de los iniciales; si en ese mismo
    // momento se fue alguien, es el que salió.
    const seen = new Set();
    const changes = [];
    for (const x of mlog.subs) {
      if (x.team !== t || !x.in || first.has(x.in) || seen.has(x.in)) continue;
      seen.add(x.in);
      changes.push({ in: x.in, out: x.out && x.out !== x.in ? x.out : null });
    }
    return {
      starters,
      changes,
      goals: mlog.goals.filter((g) => g.team === t && !g.own).map((g) => ({ scorer: g.scorer, assist: g.assist, clock: g.clock })),
      // En contra: los que convirtió el rival en su propio arco, anotados al que se lo hizo.
      ownGoals: mlog.goals.filter((g) => g.own && g.scorerTeam === t).map((g) => ({ scorer: g.scorer, clock: g.clock })),
      // Cuándo le hicieron el primer gol (null: no recibió ninguno).
      conceded: mlog.conceded[t]
    };
  };

  return {
    score: { red: score ? score.red : 0, blue: score ? score.blue : 0 },
    end: mlogClockText(endSec),
    Red: side('Red'),
    Blue: side('Blue')
  };
}

function resetTracker() {
  try { goalFxTally.by.clear(); } catch (e) { /* todavía no se declaró: arranque */ }
  tracker.clock = 0;
  tracker.lastAt = 0;
  tracker.touches.length = 0;
  tracker.ball = newBallMemory();
  tracker.quietUntil = 0;
  tracker.match = null;
  /* La estela es de ESTE partido. Sin esto, el primer cuadro del siguiente
     arrancaba con una raya cruzando la cancha desde donde había quedado la
     pelota en el anterior. */
  resetTrail();
  resetHeat();
  resetFreeCam();
  tracker.card = newCard();
}

/** ¿Está el reproductor de replays andando y a qué velocidad? */
function replaySpeed(view) {
  if (state.view !== 'replay') return 1;
  const control = view && view.__tvmReplay;
  if (!control) return 1;
  return control.playing ? Number(control.speed) || 0 : 0;
}

/**
 * Engancha el motor a la ventana del juego. Es idempotente: `__tvmTick` se
 * pisa con la misma función en cada documento nuevo.
 *
 * Los nombres de campo NO se leen acá: este documento aparece antes de que se
 * cargue el bundle, así que `__tvmF` todavía no existe. Se resuelven en el
 * primer cuadro, que por definición ya es después.
 */
function installTracking(view) {
  if (!view) return;

  /*
   * Los dos sonidos propios, colgados donde el juego reproduce los suyos.
   *
   * El bundle parcheado los consulta justo antes de sonar: si contestan que ya
   * sonó lo del jugador, se saltea el de fábrica; si contestan que no, suena
   * HaxBall como siempre (ver `patchSounds` en `game-patch.js`). Por eso no hay
   * que callar nada por afuera ni adivinar cuándo fue la patada: es el propio
   * juego el que avisa, en el mismo instante y las mismas veces.
   */
  // El audio de la patada incluida se prepara ahora y no en el primer golpe
  // (crearlo tarda y el primer toque saldría tarde).
  try {
    const kickChoice = state.config.appearance && state.config.appearance.kickSfx;
    if (goalSfx && kickChoice && kickChoice !== 'default') goalSfx.warm();
  } catch { /* sin audio: suena el del juego */ }
  /*
   * La patada propia, en el momento en que se VE (ver KICK_STEP_SITE en
   * game-patch.js). El paso de física avisa desde todas las simulaciones; la que
   * se dibuja va adelantada un ping respecto de la confirmada, así que tu
   * patada suena acá, con lo que ves, y la confirmada que le corresponde
   * después se calla. Cada cuadro la copia se vuelve a simular desde lo
   * confirmado y la misma patada avisa otra vez: se la reconoce por el lugar
   * (la ficha está en el mismo punto) y no vuelve a sonar.
   */
  const F = () => view.__tvmF || {};
  const ownId = () => {
    const f = F();
    const me = lastRenderer && lastRenderer.__tvmMe;
    return me && f.playerId ? me[f.playerId] : undefined;
  };
  const kickSpot = (player) => {
    const f = F();
    const disc = player && player[f.disc || 'I'];
    return disc && disc[f.pos || 'a'];
  };
  /*
   * Cada patada se reconoce por el RELOJ del partido en el que pasó (ver
   * MATCH_CLOCK_SITE en game-patch.js): la copia que se dibuja la vuelve a
   * simular en cada cuadro con el mismo reloj, y la confirmada trae el mismo
   * (o uno o dos pasos corrido, si tu tecla le llegó tarde al servidor). Antes
   * se reconocían por el LUGAR y dos patadas seguidas desde el mismo punto se
   * tomaban por una sola: la segunda no sonaba al verse.
   */
  const FRAME = 1 / 60;
  const earlyKicks = [];
  const kickClock = (match) => {
    const f = F();
    const c = f.clock && match ? Number(match[f.clock]) : NaN;
    return Number.isFinite(c) ? c : NaN;
  };
  const dist2 = (e, p) => { const dx = e.x - p.x; const dy = e.y - p.y; return dx * dx + dy * dy; };
  /** ¿Es la misma patada que ya se vio? (la copia la repite en cada cuadro). */
  const sameKick = (e, p, clock, now) => {
    if (clock === clock && e.clock === e.clock) {
      const dc = Math.abs(e.clock - clock);
      if (dc < FRAME * 0.5) return now - e.last < 1000 && dist2(e, p) <= 14 * 14;
      // Si lo confirmado se corrió un poco, la copia puede ver la misma patada uno o
      // dos pasos antes o después: misma, sólo si es en el mismo lugar y recién vista.
      return dc <= FRAME * 3.5 && dist2(e, p) <= 8 * 8 && now - e.last < 150;
    }
    return dist2(e, p) <= 8 * 8 && now - e.last < 400; // sin reloj: como antes
  };
  const rememberKick = (p, now, clock, used, played) => {
    const e = { x: p.x, y: p.y, clock, first: now, last: now, used: !!used, played: !!played, timer: 0 };
    earlyKicks.push(e);
    if (earlyKicks.length > 16) { const old = earlyKicks.shift(); if (old.timer) clearTimeout(old.timer); }
    return e;
  };

  /*
   * El falseo: tocar patear con la pelota en el BORDE del alcance (4 unidades)
   * sin llegar a pegarle. La copia que se dibuja es una predicción y tu tecla le
   * llega al servidor un instante después; en el borde, ese instante decide, y
   * la copia a veces ve un contacto que en el partido de verdad no existe. Si
   * sonaba ahí, sonaba una patada que no fue.
   *
   * Por eso sólo suena al verse la patada SEGURA: la pelota bien adentro del
   * alcance, o la tecla apretada desde antes (entonces un corrimiento de un par
   * de pasos no cambia nada: la pelota entra al alcance con la tecla puesta
   * igual). La dudosa —borde y tecla recién tocada, o sea el falseo— espera al
   * partido de verdad: si pateaste, suena al confirmarse; si no, no suena.
   */
  const SOLID_GAP = 2;      // pelota a 2 unidades o más adentro del alcance
  const SOLID_HOLD_MS = 60; // o la tecla apretada desde hace 60 ms o más
  const kickKey = { down: false, at: -1e9 };
  view.__tvmKickKey = (bit) => {
    const down = !!bit;
    if (down !== kickKey.down) { kickKey.down = down; kickKey.at = performance.now(); }
  };
  const ballGap = (player, match) => {
    const f = F();
    try {
      const ball = match[f.world][f.discs][0];
      const me = player[f.disc];
      const a = ball[f.pos];
      const b = me[f.pos];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      return Math.sqrt(dx * dx + dy * dy) - (Number(ball[f.radius]) || 0) - (Number(me[f.radius]) || 0);
    } catch (e) { return NaN; }
  };
  const solidKick = (player, match, now) => {
    if (!F().kickKey) return true; // sin el dato de la tecla: como antes
    const gap = ballGap(player, match);
    if (gap === gap && gap <= 4 - SOLID_GAP) return true;
    return kickKey.down && now - kickKey.at >= SOLID_HOLD_MS;
  };

  /*
   * La extrapolación de HaxBall (`!extrapolation`, o el ajuste). Con un valor
   * positivo la copia que se dibuja va ADELANTADA respecto del presente: simula
   * esos milisegundos de más suponiendo que seguís apretando lo que apretás
   * ahora. Por eso con extrapolación la patada temprana espera exactamente esos
   * milisegundos —el momento en que el contacto llega al presente— y suena sólo
   * si la copia la sigue mostrando. Se lee cada 2 s, no en cada patada.
   */
  let extrapMs = 0;
  let extrapReadAt = -1e9;
  const extrapolation = (now) => {
    if (now - extrapReadAt < 2000) return extrapMs;
    extrapReadAt = now;
    try {
      const idx = liveSettings(view.document);
      const opt = idx && idx.get('extrapolation');
      const v = Number(opt ? opt.get() : view.localStorage.getItem('extrapolation'));
      extrapMs = Number.isFinite(v) ? Math.max(0, Math.min(1000, v)) : 0;
    } catch (e) { extrapMs = 0; }
    return extrapMs;
  };
  /** Suena la patada propia: la elegida, o la de fábrica si no hay otra. */
  const ownKickSound = () => {
    if (!playHitSound() && typeof view.__tvmKickDefault === 'function') {
      try { view.__tvmKickDefault(); } catch (e) { /* sin sonido de fábrica */ }
    }
  };
  view.__tvmKickAt = (player, match) => {
    try {
      const f = F();
      if (!f.playerId || replaySeeking()) return;
      // La confirmada tiene su propio aviso (abajo): acá sólo la que se dibuja.
      if (match && f.matchRoom && real.room && match[f.matchRoom] === real.room) return;
      const id = ownId();
      if (id === undefined || !player || player[f.playerId] !== id) return;
      const p = kickSpot(player);
      if (!p) return;
      const now = performance.now();
      const clock = kickClock(match);
      for (const e of earlyKicks) {
        if (sameKick(e, p, clock, now)) { e.last = now; return; }
      }
      const e = rememberKick(p, now, clock, false, false);
      // Dudosa (falseo posible): no suena acá; la decide el partido de verdad.
      if (!solidKick(player, match, now)) return;
      const ahead = extrapolation(now);
      if (ahead < 8) {
        e.played = true;
        ownKickSound();
        return;
      }
      // Copia adelantada: espera a que el contacto sea presente. Mientras tanto,
      // cada cuadro la vuelve a simular y actualiza `last`; si soltaste antes del
      // contacto, la patada desaparece de la copia y no suena nada.
      e.timer = setTimeout(() => {
        e.timer = 0;
        if (e.used || e.played) return;
        if (performance.now() - e.last > 100) return;
        e.played = true;
        ownKickSound();
      }, ahead);
    } catch (e) { /* una patada sin sonido adelantado suena igual al confirmarse */ }
  };

  view.__tvmKick = (player, room) => {
    // El motor habló: el parche de sonidos está puesto en este documento. Ver
    // `engineSaidGoal`.
    soundHookSeen = true;
    // La patada confirmada, una sola vez: de acá sale el autor del gol. Ver
    // «Los toques, sobre la simulación de verdad». Si la sala se instaló antes
    // de que este documento se viera (entrar por un enlace es rápido), el primer
    // aviso la adopta: `this` en el bundle es justamente la sala real.
    if (room && !real.room) view.__tvmRoom(room);
    if (player && room && room === real.room && realActive()) {
      try { realKick(view, player); } catch { /* un toque perdido no apaga el sonido */ }
    }
    // Tu patada: si ya sonó al verse, la confirmada se calla (true = «ya me ocupé»).
    try {
      const f = F();
      const id = ownId();
      if (f.playerId && id !== undefined && player && player[f.playerId] === id && !replaySeeking()) {
        const p = kickSpot(player);
        if (p) {
          const now = performance.now();
          const clock = kickClock(room && f.game ? room[f.game] : null);
          // La vista más cercana en el reloj (o en el lugar, sin reloj) que no se haya usado.
          let hit = null;
          let best = Infinity;
          for (const e of earlyKicks) {
            if (e.used || now - e.first > 2500) continue;
            let d;
            if (clock === clock && e.clock === e.clock) {
              d = Math.abs(e.clock - clock);
              if (d > FRAME * 6.5) continue;
            } else {
              d = dist2(e, p);
              if (d > 14 * 14) continue;
            }
            if (d < best) { best = d; hit = e; }
          }
          if (hit) {
            hit.used = true;
            hit.last = now;
            if (hit.timer) { clearTimeout(hit.timer); hit.timer = 0; }
            if (hit.played) return true;
            // Estaba en duda (o esperando la extrapolación): era de verdad, suena ahora.
            hit.played = true;
            return playHitSound();
          }
          // No se vio antes (sos el host, o la copia no llegó a simularla): suena
          // ahora y queda anotada para que la copia no la repita.
          rememberKick(p, now, clock, true, true);
        }
      }
    } catch (e) { /* sigue el camino de siempre */ }
    return playHitSound();
  };

  /*
   * La sala de verdad. La publica el bundle cuando le instala sus avisos, que
   * es exactamente la sala confirmada: la que se dibuja es una copia (ver
   * SOUND_SITE en game-patch.js).
   */
  view.__tvmRoom = (room) => {
    try {
      adoptRealRoom(view, room);
    } catch (err) {
      dropRealRoom();
      log('error', `no se pudo seguir la sala real: ${err && err.message ? err.message : err}`, 'juego');
    }
  };

  /*
   * El código de la sala, dicho por HaxBall al entrar (invitado) o cuando el
   * servidor se lo asigna (host). Ver ROOM_LINK_SITE en game-patch.js y
   * `reportRoomInfo`: es lo que hace que te reconozcan los que entraron a la
   * misma sala por otro camino.
   */
  state.roomToken = null;
  view.__tvmRoomLink = (id) => {
    const code = typeof id === 'string' ? id.trim() : '';
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(code) || code === state.roomToken) return;
    state.roomToken = code;
    // El host lo recibe con la sala ya a la vista: se vuelve a contar.
    if (state.view === 'room' || state.view === 'game') safe(reportRoomInfo, state.view);
  };
  /*
   * El gol dispara además el destello y el sacudón. Va acá y no en el
   * observador del marcador porque este punto es el gol de VERDAD —es donde el
   * juego hace sonar el suyo— mientras que el marcador del DOM sube y baja
   * cuando la extrapolación se equivoca, y un sacudón fantasma es peor que no
   * tener sacudón. El valor que se devuelve no cambia: sigue siendo «¿sonó lo
   * del jugador?», que es lo que el bundle consulta para saltear el suyo.
   */
  view.__tvmGoal = (team, room) => {
    soundHookSeen = true;
    engineGoalAt = Date.now();
    /*
     * El gol confirmado, con el equipo que lo dice el motor. Se resuelve el
     * autor ACÁ, en el mismo paso de física en que la pelota cruzó la línea, así
     * que la lista de toques está exactamente como tiene que estar: ni un toque
     * de más de la predicción ni uno de menos por no haberse dibujado.
     */
    let scored = null;
    if (room && !real.room) view.__tvmRoom(room);
    if (room && room === real.room && realActive()) {
      try { scored = realGoal(view, team, room); } catch (err) {
        log('error', `no se pudo anotar el gol: ${err && err.message ? err.message : err}`, 'juego');
      }
    }
    // El destello ya sabe de qué color va, sin esperar al marcador del DOM.
    if (scored) noteGoalTeam(scored);
    goalTextArmedUntil = Date.now() + 400;
    // Festejo propio (opcional). Si se dibujó, y el jugador lo pidió, reemplaza al destello del club.
    let customPlayed = false;
    try {
      let tName = scored;
      if (!tName) {
        const ff = view.__tvmF;
        tName = ff && ff.name && team ? canonicalTeam(String(team[ff.name] || '')) : '';
      }
      customPlayed = goalCelebration(tName);
    } catch (e) {}
    try { goalImpact(customPlayed); } catch (e) {}
    return playGoalSound();
  };

  resetTracker();
  tracker.fields = null;
  // Documento nuevo, sala nueva: hay que volver a engancharle la patada.
  tracker.room = null;
  dropRealRoom();
  warnedNoPatch = false;
  // Documento nuevo: el parche de sonidos hay que volver a verlo entrar, y el
  // último gol del motor es de una partida que ya no está.
  soundHookSeen = false;
  engineGoalAt = 0;

  /*
   * Guarda propia y no `safe()`: esto corre doscientas veces por segundo dentro
   * del dibujo del juego, y `safe` manda un log por IPC en cada error. Un fallo
   * repetido ahí no sería un aviso, sería una inundación que se lleva puesto el
   * hilo que justamente estamos cuidando. Al primer error se avisa y el motor se
   * apaga hasta la próxima carga.
   */
  let broken = false;
  view.__tvmTick = (room) => {
    if (broken) return;
    const stats = view.__tvmStadiumStats;
    const t0 = stats && stats.on ? performance.now() : 0;
    try {
      onGameTick(view, room);
      if (t0) { perfProbe.frames++; perfProbe.tickMs += performance.now() - t0; }
    } catch (err) {
      broken = true;
      log('error', `el motor de estadísticas se apagó: ${err && err.message ? err.message : err}`, 'juego');
    }
  };

  resetTrail();
  resetHeat();
  resetFreeCam();
  resetMirror();

  /* Lo consulta el PRELUDE una vez por cuadro para correr la vista. */
  view.__tvmCam = (cam, zoom, canvas) => camOffset(cam, zoom, canvas);

  /*
   * El espejo, que el PRELUDE pregunta antes de dibujar nada. No lleva guarda
   * propia: del otro lado ya viene envuelto en un `try` que, ante cualquier
   * error, dibuja el cuadro derecho y sigue.
   */
  view.__tvmWantMirror = (renderer) => wantMirror(renderer);

  /*
   * El pincel. Mismo trato que el tick y por la misma razón: corre adentro del
   * dibujo, así que se apaga solo al primer error en vez de tirar un log por
   * cuadro. Apagar el pincel deja el juego intacto — lo único que se pierde son
   * los adornos.
   */
  let brushBroken = false;
  /* Medidas de la cancha para el cache del estadio (ver `__tvmStadium` en
     game-patch.js): con esto el cache cubre la cancha entera y mover la cámara
     no lo invalida. Se calcula una vez por estadio. */
  const boxes = new WeakMap();
  view.__tvmFieldBox = (stadium) => {
    if (!stadium || typeof stadium !== 'object') return null;
    if (boxes.has(stadium)) return boxes.get(stadium);
    let b = null;
    try { b = pitchBounds(stadium) || matchGeom(stadium); } catch (e) { b = null; }
    const box = b && b.halfW > 0 && b.halfH > 0 ? { halfW: b.halfW, halfH: b.halfH } : null;
    // Sin los campos del parche todavía no se sabe: no se guarda el «no».
    if (box || tracker.fields) boxes.set(stadium, box);
    return box;
  };
  view.__tvmPaint = (ctx, renderer, zoom) => {
    lastRenderer = renderer;
    if (brushBroken) return;
    ownDraw++;
    try {
      paintPitch(ctx, renderer, zoom);
    } catch (err) {
      brushBroken = true;
      log('error', `las ayudas de cancha se apagaron: ${err && err.message ? err.message : err}`, 'juego');
    } finally {
      ownDraw--;
    }
  };

  /*
   * El color de la cancha. Se apaga solo al primer error, igual que el pincel:
   * un adorno no puede dejar la cancha sin dibujar.
   */
  let skinBroken = false;
  view.__tvmSkin = (ctx, w, h, stadium, floor3d) => {
    if (!floor3d && stadium !== currentStadium) { currentStadium = stadium; try { lookfx.resetTrail(); lookfx.resetMatchMark(); } catch (e) {} safe(noteMapChange, stadium, view); }
    if (skinBroken) return;
    ownDraw++;
    try {
      skinPitch(ctx, w, h, stadium, !!floor3d);
    } catch (err) {
      skinBroken = true;
      log('error', `el color de cancha se apagó: ${err && err.message ? err.message : err}`, 'juego');
    } finally {
      ownDraw--;
    }
  };
}

/* ------------------------------------------------------------------ *
 * El color de la cancha
 * ------------------------------------------------------------------ *
 * Repintar la cancha no es pintarle un color encima. Un color encima tapa: se
 * van las líneas, el círculo del medio y el sombreado, y queda una alfombra
 * lisa que no se parece a una cancha.
 *
 * Lo que se usa acá es el modo de fusión `color`, que se queda con el TONO de
 * lo que uno pinta y con la LUMINOSIDAD de lo que ya estaba. Traducido: el
 * césped cambia de color y las líneas siguen siendo más claras que el césped,
 * las sombras siguen siendo sombras y el afuera sigue siendo más oscuro que el
 * adentro. Es el mismo recurso con el que se colorea una foto en blanco y
 * negro, y es la razón de que esto se lea como otra cancha y no como un filtro.
 *
 * Dónde corre importa tanto como qué hace: lo llama el PRELUDE justo después de
 * dibujar el estadio y ADENTRO del camino del cache (ver `skin()` en
 * game-patch.js). En ese instante lo único pintado es la cancha —ni discos, ni
 * pelota, ni nombres—, así que se la puede tratar como una imagen entera; y
 * como el cache guarda el resultado, el costo se paga una vez por invalidación
 * y no una vez por cuadro.
 *
 * Es local y sólo lo ve quien lo puso, igual que la imagen de la pelota: nada
 * de esto viaja a la sala. Y no cambia lo que se puede ver —las líneas siguen
 * donde estaban y con el mismo contraste relativo—, así que no toca la regla de
 * la casa que está escrita más abajo.
 * ------------------------------------------------------------------ */

/**
 * El color elegido, ya resuelto. `null` = no hay nada que hacer.
 *
 * `theme` no usa el acento pelado: el acento es un violeta saturado pensado
 * para botones, y una cancha entera de ese color es ilegible. Se lo lleva hacia
 * el fondo del tema, que es lo que le da el aire de la app sin gritar.
 */
function pitchSkinColor() {
  const skin = (state.config.pitch && state.config.pitch.skin) || {};
  if (skin.mode === 'custom') return skin.color || null;
  if (skin.mode !== 'theme') return null;
  const palette = currentPalette();
  if (!palette || !palette.accent) return null;
  return themes.mix(palette.accent, palette.bg, 0.55);
}

/**
 * El color de afuera de la cancha.
 *
 * Vacío quiere decir «el mismo que el campo», que es lo que viene puesto: con
 * un solo tono para todo, el afuera igual queda más oscuro que el césped porque
 * la fusión respeta su luminosidad, y eso ya se ve bien. Elegirlo aparte es
 * para el que quiere el contraste fuerte —campo verde, borde negro— y ahí sí
 * hace falta decirlo.
 *
 * Con el tema puesto se usa el fondo del tema, que es exactamente lo que rodea
 * al resto de la app: la cancha queda embebida en el cliente.
 */
function pitchOutsideColor(field) {
  const skin = (state.config.pitch && state.config.pitch.skin) || {};
  if (skin.mode === 'theme') {
    const palette = currentPalette();
    return (palette && palette.bg) || field;
  }
  if (skin.mode !== 'custom') return null;
  return skin.outside || field;
}

/*
 * ── Canchas («superficies», look.js) ─────────────────────────────────
 *
 * Las líneas de la cancha (las del fondo de HaxBall: medio, círculo, áreas) se
 * leen UNA vez por estadio y zoom y se guardan en un canvas en coordenadas de
 * mundo; si la cámara llega a una zona que todavía no se leyó, se lee sólo esa.
 * Así cada armado del cache es pegar dos imágenes, sin `getImageData`. Las paredes
 * y los arcos van después (los dibuja el cache), así que no hace falta cuidarlos.
 */
const lineMasks = new Map();
function lineMaskFor(ctx, world, bounds, stadium, w, h) {
  const k = Math.hypot(world.a, world.b);
  if (!(k > 0)) return null;
  // Sin el zoom en la clave: leer las líneas es copiar de la placa a la
  // memoria (`getImageData`), y hacerlo en cada zoom nuevo era parte del tirón
  // al cambiar el zoom. Una máscara leída con zoom de sobra sirve para todos los
  // zooms más chicos; sólo se vuelve a leer si se acerca bastante más.
  const key = `${bounds.halfW}|${bounds.halfH}|${visual.lineColor}|${visual.pitchLine}|${flatGraphicsEnabled}`;
  let lm = lineMasks.get(key);
  if (lm && lm.stadium !== stadium) { lineMasks.delete(key); lm = null; }
  if (lm) {
    const capK = Math.sqrt(10e6 / ((2 * (bounds.halfW + lm.pad)) * (2 * (bounds.halfH + lm.pad))));
    if (lm.mk < Math.min(k, capK) * 0.7) { lineMasks.delete(key); lm = null; }
  }
  if (!lm) {
    if (lineMasks.size > 3) lineMasks.clear();
    const pad = 12;
    const ww = 2 * (bounds.halfW + pad), wh = 2 * (bounds.halfH + pad);
    const mk = Math.min(k, Math.sqrt(10e6 / (ww * wh)));
    const doc = ctx.canvas.ownerDocument;
    const cv = doc.createElement('canvas');
    cv.width = Math.ceil(ww * mk); cv.height = Math.ceil(wh * mk);
    lm = { stadium, canvas: cv, mk, pad, cov: [], M: new DOMMatrix([mk, 0, 0, mk, (bounds.halfW + pad) * mk, (bounds.halfH + pad) * mk]) };
    lineMasks.set(key, lm);
  }
  // Lo que de la cancha (con su margen) cae en esta superficie, en píxeles.
  const pts = [[-bounds.halfW - lm.pad, -bounds.halfH - lm.pad], [bounds.halfW + lm.pad, -bounds.halfH - lm.pad], [bounds.halfW + lm.pad, bounds.halfH + lm.pad], [-bounds.halfW - lm.pad, bounds.halfH + lm.pad]]
    .map(([x, y]) => [world.a * x + world.c * y + world.e, world.b * x + world.d * y + world.f]);
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0]))));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1]))));
  const x1 = Math.min(w, Math.ceil(Math.max(...pts.map((p) => p[0]))));
  const y1 = Math.min(h, Math.ceil(Math.max(...pts.map((p) => p[1]))));
  if (x1 - x0 < 2 || y1 - y0 < 2) return lm;
  // Ese rectángulo en mundo, para ver si ya está leído.
  const inv = world.inverse();
  const wp = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [inv.a * x + inv.c * y + inv.e, inv.b * x + inv.d * y + inv.f]);
  const r = { x0: Math.min(...wp.map((p) => p[0])), y0: Math.min(...wp.map((p) => p[1])), x1: Math.max(...wp.map((p) => p[0])), y1: Math.max(...wp.map((p) => p[1])) };
  const eps = 2;
  // Una zona leída con poco zoom se ve borrosa de cerca: vale si se leyó con un zoom parecido o mayor.
  const covered = lm.cov.some((c) => c.k >= k * 0.7 && r.x0 >= c.x0 - eps && r.y0 >= c.y0 - eps && r.x1 <= c.x1 + eps && r.y1 <= c.y1 + eps);
  if (covered) return lm;
  const cw = x1 - x0, ch = y1 - y0;
  if (cw * ch > 16e6) return lm;
  const data = ctx.getImageData(x0, y0, cw, ch);
  const px = data.data;
  const lums = [];
  for (let gy = 1; gy < 16; gy++) for (let gx = 1; gx < 16; gx++) {
    const i = ((Math.floor((ch * gy) / 16) * cw) + Math.floor((cw * gx) / 16)) * 4;
    lums.push(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
  }
  lums.sort((a, b) => a - b);
  const grass = lums[lums.length >> 1];
  for (let i = 0; i < px.length; i += 4) {
    const dl = Math.abs(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] - grass);
    px[i + 3] = dl <= 22 ? 0 : dl >= 48 ? 255 : Math.round(((dl - 22) / 26) * 255);
  }
  const doc = ctx.canvas.ownerDocument;
  const off = doc.createElement('canvas');
  off.width = cw; off.height = ch;
  off.getContext('2d').putImageData(data, 0, 0);
  const mc = lm.canvas.getContext('2d');
  mc.save();
  mc.setTransform(lm.M.multiply(inv));
  mc.globalCompositeOperation = 'copy';
  mc.beginPath(); mc.rect(x0, y0, cw, ch); mc.clip();
  mc.drawImage(off, x0, y0);
  mc.restore();
  r.k = k;
  lm.cov.push(r);
  return lm;
}

/** La máscara de líneas pintada de un color (se rehace sólo si se leyó otra zona). */
function tintedMask(lm, col) {
  if (lm.tint && lm.tint.col === col && lm.tint.n === lm.cov.length) return lm.tint.canvas;
  const cv = (lm.tint && lm.tint.canvas) || lm.canvas.ownerDocument.createElement('canvas');
  cv.width = lm.canvas.width; cv.height = lm.canvas.height;
  const c = cv.getContext('2d');
  c.drawImage(lm.canvas, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = col;
  c.fillRect(0, 0, cv.width, cv.height);
  lm.tint = { col, n: lm.cov.length, canvas: cv };
  return cv;
}

/**
 * Pinta la cancha elegida (si hay una y ya está generada). Devuelve true si la
 * pintó: ahí el resto de la piel no tiñe ni filtra el campo.
 */
function paintSurface(ctx, w, h, stadium) {
  const id = visual.texture;
  if (!id || id === 'none' || !lookfx.surfaceSpec(id)) return false;
  const bounds = pitchBounds(stadium);
  if (!bounds) return false;
  const doc = ctx.canvas && ctx.canvas.ownerDocument;
  const view = doc && doc.defaultView;
  const surf = lookfx.surfaceImage(doc, id, bounds.halfW, bounds.halfH, () => flushStadiumCache(view));
  if (!surf) return false;
  const world = ctx.getTransform();
  const lm = lineMaskFor(ctx, world, bounds, stadium, w, h);
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = surf.out;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(world);
    ctx.beginPath();
    roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
    ctx.save();
    ctx.clip();
    ctx.drawImage(surf.canvas, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH);
    ctx.restore();
    if (lm) {
      ctx.setTransform(world.multiply(lm.M.inverse()));
      // Las líneas en el color de la cancha (para que se lean sobre arena, cielo…),
      // salvo que el jugador haya elegido el suyo en Personalizar.
      const col = !visual.lineColor && surf.lines ? surf.lines : '';
      ctx.drawImage(col ? tintedMask(lm, col) : lm.canvas, 0, 0);
    }
  } finally {
    ctx.restore();
  }
  return true;
}

/**
 * Repinta la cancha recién dibujada. Ver el bloque de arriba.
 *
 * @param {CanvasRenderingContext2D} ctx  el contexto donde acaba de quedar la cancha
 * @param {number} w  ancho en píxeles de esa superficie
 * @param {number} h  alto en píxeles
 */
function skinPitch(ctx, w, h, stadium, floor3d) {
  if (!(w > 0) || !(h > 0)) return;

  const skin = (state.config.pitch && state.config.pitch.skin) || {};

  /*
   * El modo manda sobre TODO, y esto es un arreglo.
   *
   * La luz y las franjas se leían sueltas de la config, sin mirar el modo. Como
   * las canchas listas dejan puestos los dos —«Carbón» baja la luz y pone
   * catorce franjas—, elegir «como viene HaxBall» después de haber probado una
   * dejaba la cancha oscura y rayada: apagaba el color y nada más. Los valores
   * se guardan igual, para que volver a prenderlo te devuelva lo que tenías.
   */
  /*
   * Una cancha («superficie») se pinta entera y opaca y manda sobre el color de
   * la cancha, las franjas, el brillo y el contraste (y no la tocan los gráficos
   * planos: va por `ownDraw`). Mientras se genera la primera vez, se ve la de
   * siempre. Lo que va encima —tu imagen, la luz, el clima, los alrededores, el
   * escudo— se sigue dibujando igual.
   */
  /*
   * Tu imagen de césped se ve con sus colores de verdad: con imagen, encima del
   * campo no va ni el tinte de la cancha, ni las franjas, ni la luz, ni el
   * brillo ni el contraste del menú (antes la teñían y la oscurecían). Las
   * líneas se leen ANTES de pintar nada (máscara guardada por estadio).
   */
  const imgOn = !!(pitchImage(ctx) && pitchBounds(stadium));
  const imgLines = imgOn ? lineMaskFor(ctx, ctx.getTransform(), pitchBounds(stadium), stadium, w, h) : null;
  const surfReal = paintSurface(ctx, w, h, stadium);
  const surfOn = surfReal || imgOn;
  // El color de afuera de la cancha sigue valiendo con tu imagen (el campo lo tapa la foto).
  const modeOn = !surfReal && (skin.mode === 'theme' || skin.mode === 'custom');
  const tex = surfOn ? null : lookfx.textureSpec(visual.texture);
  const pimg = pitchImage(ctx);
  const relief = ['sunken', 'raised'].includes(skin.relief) ? skin.relief : '';
  const veil = visual.weather ? lookfx.weatherVeil(visual.weather, visual.weatherAmount) : null;
  const tone = !surfOn && Math.abs(visual.contrast - 1) > 0.005;
  if (!modeOn && !tex && !visual.crest && !visual.light && !pimg && !relief && !veil && !visual.bright && !tone) { return; }

  let field = modeOn ? pitchSkinColor() : null;
  let outside = modeOn ? pitchOutsideColor(field) : null;
  let brightness = modeOn ? clampNum(skin.brightness, -0.6, 0.6, 0) : 0;
  const stripes = modeOn ? Math.round(clampNum(skin.stripes, 0, 24, 0)) : 0;
  let strength = clampNum(skin.strength, 0, 1, 0.8);
  // Un acabado sin color propio de cancha trae el suyo.
  if (tex && !modeOn) {
    field = tex.tint;
    outside = tex.tint;
    strength = tex.strength;
    // El 'color' conserva la luz del césped original: los acabados claros
    // (arena, cemento, mármol) la levantan para no quedar barrosos.
    brightness = tex.lum || 0;
  }
  // El brillo del menú de TL se suma al de la cancha (que sólo vale con color propio).
  brightness = surfOn ? 0 : Math.max(-0.6, Math.min(0.6, brightness + (visual.bright || 0)));
  if (!field && !outside && !brightness && !stripes && !tex && !visual.crest && !visual.light && !pimg && !relief && !veil && !tone) return;

  /*
   * El contexto llega con la transformación de mundo puesta: es la que usó el
   * juego para dibujar, y la única forma de saber dónde cae la cancha adentro de
   * esta superficie. Se guarda antes de tocar nada. El `save`/`restore` de
   * afuera los pone el PRELUDE.
   */
  const world = ctx.getTransform();
  const bounds = pitchBounds(stadium);

  /* ── El campo y el afuera ───────────────────────────────────────────
     Con medidas y dos colores distintos, cada zona va por su lado. Sin
     medidas —un estadio con un fondo que no reconocemos— se pinta todo de
     una: es exactamente lo que hacía antes de saber dónde termina la cancha,
     así que se pierde la separación y no la función. */
  if (bounds && outside !== field) {
    if (field) tintRegion(ctx, w, h, world, bounds, 'in', field, strength);
    if (outside) tintRegion(ctx, w, h, world, bounds, 'out', outside, strength);
  } else if (field) {
    tintRegion(ctx, w, h, world, null, 'all', field, strength);
  }

  // Tu imagen de césped: adentro del campo, opaca y con sus colores; las líneas
  // de la cancha encima (las originales, sin tocar).
  if (pimg && bounds) {
    ctx.save();
    try {
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.setTransform(world);
      ctx.beginPath();
      roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
      ctx.clip();
      // Debajo, el color medio de la foto: si queda corrida, achicada o con
      // transparencia, no asoma el pasto de HaxBall con otro color.
      ctx.fillStyle = imageAverage(pimg);
      ctx.fillRect(-bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH);
      ctx.globalAlpha = clampNum(skin.imageAlpha, 0.1, 1, 1);
      paintCover(ctx, pimg, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, (state.config.vip || {}).pitchCrop);
      ctx.globalAlpha = 1;
      if (imgLines) {
        ctx.setTransform(world.multiply(imgLines.M.inverse()));
        ctx.drawImage(imgLines.canvas, 0, 0);
      }
    } catch (err) {
      log('error', `la imagen de la cancha no se pudo dibujar: ${err.message}`, 'vip');
    } finally {
      ctx.restore();
    }
  }

  const cut = ['diagonal', 'checker', 'circles', 'diamonds'].includes(skin.cut) ? skin.cut : 'lines';
  if (stripes && bounds && !surfOn) {
    if (cut === 'lines') paintStripes(ctx, w, h, world, bounds, stripes);
    else paintCut(ctx, w, h, world, bounds, stripes, cut);
  }

  if (tex) {
    ctx.save();
    try {
      if (bounds) {
        ctx.setTransform(world);
        ctx.beginPath();
        roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
        ctx.clip();
      }
      lookfx.paintTexture(ctx, world, worldView(world, w, h), tex.tile);
    } finally {
      ctx.restore();
    }
  }

  if (visual.light && !imgOn) lookfx.paintLight(ctx, w, h, world, bounds, visual.light);

  if (relief && bounds && !imgOn) paintRelief(ctx, w, h, world, bounds, relief, clampNum(skin.reliefAmount, 0.1, 1, 0.6));

  // El velo del clima (piso mojado, niebla tenue…): plano y debajo de los jugadores.
  if (veil) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (visual.crest) {
    lookfx.paintCrest(ctx, world, bounds, crestImage(ctx), visual.crestOpacity, visual.crestSize);
  }

  /*
   * Oscurecer o aclarar va último y sobre todo, con `multiply` y `screen`, que
   * son las dos que respetan lo que hay debajo: multiplicar por un gris apaga
   * sin ensuciar y `screen` levanta sin lavar. Un negro o un blanco con alfa por
   * encima haría lo mismo de lejos y aplastaría el contraste de las líneas, que
   * es justo lo que no se quiere perder.
   */
  if (brightness) {
    const level = Math.round(255 * (1 - Math.abs(brightness)));
    const gray = brightness < 0 ? level : 255 - level;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = brightness < 0 ? 'multiply' : 'screen';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgb(${gray},${gray},${gray})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Contraste: la superficie se redibuja sobre sí misma con el filtro. Una vez
  // por cache del estadio, no por cuadro.
  if (tone && 'filter' in ctx && ctx.canvas) {
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.filter = `contrast(${visual.contrast.toFixed(2)})`;
      ctx.drawImage(ctx.canvas, 0, 0);
    } finally {
      ctx.restore();
    }
  }
}

/**
 * El escudo del club para la marca de agua. Se carga una vez; cuando llega, se
 * le tira el cache al estadio para que se dibuje.
 */
let crestImg = null;
/*
 * Imagen propia de césped (Personalización → Cancha). Se carga una vez y, cuando
 * llega, se tira el cache del estadio: queda adentro de la cancha ya dibujada, así
 * que en la partida no cuesta nada. Zoom/posición/giro: `pitch.skin.imageCrop`.
 */
let pitchImg = null;
let pitchImgFile = '';
/** El color medio de una imagen (una vez por imagen): fondo debajo de la foto. */
const imgAvg = new WeakMap();
function imageAverage(img) {
  let c = imgAvg.get(img);
  if (c) return c;
  c = '#3c5a34';
  try {
    const cv = img.ownerDocument ? img.ownerDocument.createElement('canvas') : document.createElement('canvas');
    cv.width = 8; cv.height = 8;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    c = `rgb(${Math.round(r / 64)},${Math.round(gg / 64)},${Math.round(b / 64)})`;
  } catch (e) { /* imagen de otro origen: queda el verde */ }
  imgAvg.set(img, c);
  return c;
}

function pitchImage(ctx) {
  const file = (state.config.vip && state.config.vip.pitchImage) || '';
  if (!file) { pitchImg = null; pitchImgFile = ''; return null; }
  if (pitchImgFile === file) return pitchImg && pitchImg.complete && pitchImg.naturalWidth ? pitchImg : null;
  const doc = ctx && ctx.canvas && ctx.canvas.ownerDocument;
  const view = doc && doc.defaultView;
  if (!view) return null;
  pitchImgFile = file;
  const img = new view.Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => { if (pitchImgFile === file) flushStadiumCache(view); };
  img.onerror = () => log('error', 'No se pudo cargar la imagen de la cancha', 'vip');
  img.src = assetUrl('pitch', hashOf(file));
  pitchImg = img;
  return null;
}

/** La imagen cubre el rectángulo (como `cover`), con el zoom/posición/giro del editor. */
function paintCover(ctx, img, x, y, W, H, c) {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return;
  const cc = c || {};
  ctx.save();
  ctx.translate(x + W / 2, y + H / 2);
  ctx.rotate(((+cc.r || 0) * Math.PI) / 180);
  const z = Math.min(8, Math.max(0.2, +cc.z || 1));
  // «Estirar»: la foto entera ocupa la cancha exacta (cada eje por su lado).
  const k = cc.st ? z * (W / sw) : z * Math.max(W / sw, H / sh);
  const ky = cc.st ? z * (H / sh) : k;
  ctx.scale(cc.fx ? -k : k, ky);
  ctx.translate(-(sw / 2 + ((+cc.x || 0) * sw) / 2), -(sh / 2 + ((+cc.y || 0) * sh) / 2));
  ctx.drawImage(img, 0, 0, sw, sh);
  ctx.restore();
}

/** Cortes de césped que no son franjas rectas. `n` = cuántas bandas. */
function paintCut(ctx, w, h, world, bounds, n, kind) {
  ctx.save();
  try {
    ctx.setTransform(world);
    ctx.beginPath();
    roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
    ctx.clip();
    const dark = isLightAt(ctx, world, w, h);
    ctx.globalCompositeOperation = dark ? 'multiply' : 'screen';
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark ? 'rgb(240,240,240)' : 'rgb(26,26,26)';
    const W = 2 * bounds.halfW;
    const H = 2 * bounds.halfH;
    const band = W / n;
    ctx.beginPath();
    if (kind === 'diagonal') {
      const L = W + H;
      for (let i = 0; i * band < L * 2; i += 2) {
        const x0 = -bounds.halfW - H + i * band;
        ctx.moveTo(x0, -bounds.halfH); ctx.lineTo(x0 + band, -bounds.halfH);
        ctx.lineTo(x0 + band + H, bounds.halfH); ctx.lineTo(x0 + H, bounds.halfH); ctx.closePath();
      }
    } else if (kind === 'checker') {
      const rows = Math.max(1, Math.round(H / band));
      const bh = H / rows;
      for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) if ((i + j) % 2 === 0) ctx.rect(-bounds.halfW + i * band, -bounds.halfH + j * bh, band, bh);
    } else if (kind === 'circles') {
      const R = Math.hypot(bounds.halfW, bounds.halfH);
      const step = R / Math.max(2, Math.round(n / 2));
      for (let r = step; r <= R + step; r += 2 * step) {
        ctx.moveTo(r, 0); ctx.arc(0, 0, r, 0, Math.PI * 2, false);
        ctx.moveTo(r + step, 0); ctx.arc(0, 0, r + step, 0, Math.PI * 2, true);
      }
    } else if (kind === 'diamonds') {
      const rows = Math.max(1, Math.round(H / band));
      const bh = H / rows;
      for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
        const cx = -bounds.halfW + (i + 0.5) * band;
        const cy = -bounds.halfH + (j + 0.5) * bh;
        ctx.moveTo(cx, cy - bh / 2); ctx.lineTo(cx + band / 2, cy); ctx.lineTo(cx, cy + bh / 2); ctx.lineTo(cx - band / 2, cy); ctx.closePath();
      }
    }
    ctx.fill(kind === 'circles' ? 'nonzero' : 'nonzero');
  } finally {
    ctx.restore();
  }
}

/*
 * Relieve: sombra de los bordes del campo. Hundida = la sombra cae hacia adentro;
 * elevada = cae hacia afuera y el borde lleva un filo de luz. Una vez por armado.
 */
function paintRelief(ctx, w, h, world, bounds, kind, amount) {
  const zoom = Math.hypot(world.a, world.b) || 1;
  const blur = 26 * zoom * (0.5 + amount);
  const field = () => { ctx.beginPath(); roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner); };
  ctx.save();
  try {
    ctx.setTransform(world);
    if (kind === 'sunken') {
      field();
      ctx.clip();
      // Un marco enorme alrededor del campo, con sombra: lo único que se ve es la sombra que entra.
      ctx.beginPath();
      ctx.rect(-bounds.halfW - 4000, -bounds.halfH - 4000, 2 * bounds.halfW + 8000, 2 * bounds.halfH + 8000);
      roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
      ctx.shadowColor = `rgba(0,0,0,${(0.35 + amount * 0.5).toFixed(2)})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 6 * zoom * amount;
      ctx.fillStyle = '#000';
      ctx.fill('evenodd');
    } else {
      // Afuera del campo: la sombra que tira el campo «levantado».
      ctx.beginPath();
      ctx.rect(-bounds.halfW - 4000, -bounds.halfH - 4000, 2 * bounds.halfW + 8000, 2 * bounds.halfH + 8000);
      roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
      ctx.clip('evenodd');
      field();
      ctx.shadowColor = `rgba(0,0,0,${(0.4 + amount * 0.45).toFixed(2)})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetY = 10 * zoom * amount;
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.setTransform(world);
      // Filo de luz arriba y sombra fina abajo, sobre el borde del campo.
      const g = ctx.createLinearGradient(0, -bounds.halfH, 0, bounds.halfH);
      g.addColorStop(0, `rgba(255,255,255,${(0.18 + amount * 0.25).toFixed(2)})`);
      g.addColorStop(0.5, 'rgba(255,255,255,0)');
      g.addColorStop(1, `rgba(0,0,0,${(0.15 + amount * 0.25).toFixed(2)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      field();
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function crestImage(ctx) {
  if (crestImg) return crestImg;
  const doc = ctx && ctx.canvas && ctx.canvas.ownerDocument;
  const view = doc && doc.defaultView;
  if (!view) return null;
  const img = new view.Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => flushStadiumCache(view);
  img.src = assetUrl('crest');
  crestImg = img;
  return img;
}

/**
 * Qué tiene la cancha de verdad: arcos y medidas, mirando el estadio.
 *
 * El fondo dibujado (`pitchBounds`) no alcanza: muchos mapas —los de x7, por
 * ejemplo— no traen fondo y quedaban sin medidas. Acá se miran los arcos y los
 * vértices del propio estadio, que están siempre. Los nombres de los campos
 * están minificados, así que se reconocen por su forma:
 *   · arco: un objeto con dos puntos {x, y} sueltos y un equipo;
 *   · vértice: un objeto con un punto {x, y} en `a` y un coeficiente de rebote.
 * Devuelve { goals, halfW, halfH } o null si no se pudo leer nada. Se calcula
 * una vez por estadio.
 */
const matchGeomCache = new WeakMap();
const isPoint = (o) => !!o && typeof o === 'object' && Number.isFinite(o.x) && Number.isFinite(o.y) && Object.keys(o).length === 2;

function matchGeom(stadium) {
  if (!stadium || typeof stadium !== 'object') return null;
  if (matchGeomCache.has(stadium)) return matchGeomCache.get(stadium);
  let res = null;
  try {
    const goals = [];
    const pts = [];
    for (const key of Object.keys(stadium)) {
      const arr = stadium[key];
      if (!Array.isArray(arr) || !arr.length || arr.length > 2000) continue;
      const first = arr[0];
      if (!first || typeof first !== 'object') continue;
      const own = Object.keys(first);
      const pointProps = own.filter((k) => isPoint(first[k]));
      const hasTeam = own.some((k) => first[k] && typeof first[k] === 'object' && !isPoint(first[k]) && !Array.isArray(first[k]));
      if (pointProps.length === 2 && hasTeam && arr.length <= 24 && !own.some((k) => typeof first[k] === 'number' && !Number.isInteger(first[k]))) {
        for (const g of arr) {
          const a = g && g[pointProps[0]];
          const b = g && g[pointProps[1]];
          if (isPoint(a) && isPoint(b)) goals.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
        }
      } else if (own.some((k) => isPoint(first[k]) && k.length <= 2) && own.some((k) => typeof first[k] === 'number')) {
        // Vértices (y discos): sirven para estimar el alto cuando no hay fondo.
        const pk = own.find((k) => isPoint(first[k]));
        for (const v of arr) if (v && isPoint(v[pk])) pts.push(v[pk]);
      }
    }
    let halfW = 0;
    for (const g of goals) halfW = Math.max(halfW, Math.abs(g.x0), Math.abs(g.x1));
    let halfH = 0;
    const bounds = pitchBounds(stadium);
    if (bounds) {
      halfH = bounds.halfH;
      if (!halfW) halfW = bounds.halfW;
    } else {
      if (!halfW && pts.length) {
        const xs = pts.map((p) => Math.abs(p.x)).sort((a, b) => b - a);
        halfW = xs[Math.floor(xs.length * 0.1)] || 0;
      }
      const ys = pts.filter((p) => !halfW || Math.abs(p.x) <= halfW * 1.05).map((p) => Math.abs(p.y)).sort((a, b) => b - a);
      halfH = ys.length ? ys[Math.floor(ys.length * 0.1)] : 0;
      if (halfW) halfH = Math.min(halfH, halfW * 0.95);
    }
    if (halfW > 0 && halfH > 0) {
      // Los arcos: el alto de la boca (de los postes) y hasta dónde llega la red
      // (los puntos de la cancha cerca del arco y detrás de la línea). Los
      // alrededores se corren detrás de los arcos con esto.
      let goalY = 0;
      for (const g of goals) goalY = Math.max(goalY, Math.abs(g.y0), Math.abs(g.y1));
      let goalBack = halfW;
      if (goalY) {
        for (const p of pts) {
          const ax = Math.abs(p.x);
          if (Math.abs(p.y) <= goalY + 20 && ax > halfW - 2 && ax <= halfW + 260) goalBack = Math.max(goalBack, ax);
        }
      }
      /*
       * El ancho de la cancha de verdad. Muchos mapas (LHL, futsal, x7, RS)
       * dibujan las líneas con segmentos y declaran un «pasto» más chico que la
       * cancha: los alrededores se ponían adentro. Las líneas de banda son
       * puntos a la misma altura que van de punta a punta: la más cercana al
       * medio (más afuera del arco) es la banda.
       */
      let sideY = 0;
      if (pts.length) {
        // Por fila (altura): si hay puntos en las cuatro esquinas (arriba y
        // abajo, en las dos puntas). Las áreas de los dos arcos también tienen
        // puntos a la misma altura en las dos puntas; la banda es la MÁS de
        // afuera de esas filas (las paredes de afuera quedan más allá de 1,1×).
        const rows = new Map();
        for (const p of pts) {
          const ax = Math.abs(p.x);
          if (ax > halfW * 1.1) continue;
          const k = Math.round(Math.abs(p.y));
          const r = rows.get(k) || { l: false, r: false, t: false, b: false };
          if (p.x <= -halfW * 0.8) r.l = true;
          if (p.x >= halfW * 0.8) r.r = true;
          if (p.y < 0) r.t = true; else r.b = true;
          rows.set(k, r);
        }
        for (const [k, r] of rows) {
          if (!(r.l && r.r && r.t && r.b) || k <= Math.max(goalY * 1.2, 20) || k > halfW * 1.1) continue;
          if (k > sideY) sideY = k;
        }
      }
      // Entrenamiento: por el nombre del mapa (training, entrenamiento, práctica…).
      let training = false;
      for (const key of Object.keys(stadium)) {
        const v = stadium[key];
        if (typeof v === 'string' && v.length < 80 && /train|entren|pr[aá]ctic|practice|warm ?up|calentam|1v0/i.test(v)) { training = true; break; }
      }
      // Canchas raras, donde los alrededores quedarían atravesados: arcos arriba y
      // abajo (girada), o arcos que no están a la misma distancia del medio
      // (descentrada). Ahí no se ponen.
      let odd = false;
      const xs = goals.map((g) => (Math.abs(g.x0) + Math.abs(g.x1)) / 2);
      for (const g of goals) if (Math.abs(g.x1 - g.x0) > Math.abs(g.y1 - g.y0)) odd = true;
      if (xs.length && Math.min(...xs) < Math.max(...xs) * 0.85) odd = true;
      if (goals.length >= 2 && !(goals.some((g) => g.x0 < 0) && goals.some((g) => g.x0 > 0))) odd = true;
      res = { goals: goals.length, halfW, halfH, goalY, goalDepth: goalBack - halfW > 4 ? goalBack - halfW : null, sideY, training, odd };
    }
  } catch (e) { res = null; }
  matchGeomCache.set(stadium, res);
  return res;
}

/**
 * Las medidas de la cancha, en coordenadas de cancha. `null` si el parche no
 * las pudo capturar o si el estadio no tiene fondo dibujado (`bgType` 0), que
 * es donde no hay ningún borde que respetar.
 */
function pitchBounds(stadium) {
  const f = tracker.fields && tracker.fields.pitch;
  if (!f || !stadium) return null;
  const halfW = Number(stadium[f.halfW]);
  const halfH = Number(stadium[f.halfH]);
  if (!(halfW > 0) || !(halfH > 0)) return null;
  if (!Number(stadium[f.bgType])) return null;
  return { halfW, halfH, corner: Math.max(0, Number(stadium[f.corner]) || 0) };
}

/**
 * Tiñe una zona: adentro de la cancha, afuera, o todo.
 *
 * El recorte se arma en coordenadas de CANCHA —que es donde se conocen las
 * medidas— y el relleno se hace en píxeles: un recorte sigue puesto aunque
 * después se cambie la transformación, así que se puede pintar la superficie
 * entera y dejar que el recorte decida qué queda.
 *
 * El afuera se recorta con la regla par-impar: se dibuja todo lo visible y
 * encima el rectángulo de la cancha, y con esa regla el segundo agujerea al
 * primero. Sale más barato y más exacto que pintar cuatro franjas alrededor.
 */
function tintRegion(ctx, w, h, world, bounds, region, color, alpha) {
  ctx.save();
  try {
    if (bounds) {
      ctx.setTransform(world);
      const view = worldView(world, w, h);
      ctx.beginPath();
      if (region === 'out') ctx.rect(view.x, view.y, view.w, view.h);
      roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
      ctx.clip('evenodd');
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'color';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  } finally {
    ctx.restore();
  }
}

/**
 * Las franjas del césped recién cortado.
 *
 * Van en coordenadas de cancha y no de pantalla, que es lo que hace que se
 * queden quietas cuando la cámara se mueve: si se dibujaran por píxel, nadarían
 * sobre el campo en cada movimiento.
 *
 * El tono se elige mirando la cancha en vez de suponerlo. Sobre un césped claro
 * una franja más oscura se lee y una más clara desaparece; sobre una cancha
 * nocturna es al revés. Se lee UN píxel del centro del campo —una sola vez por
 * invalidación del cache— y se decide con eso.
 */
function paintStripes(ctx, w, h, world, bounds, count) {
  ctx.save();
  try {
    ctx.setTransform(world);
    ctx.beginPath();
    roundedRect(ctx, -bounds.halfW, -bounds.halfH, 2 * bounds.halfW, 2 * bounds.halfH, bounds.corner);
    ctx.clip();

    const dark = isLightAt(ctx, world, w, h);
    ctx.globalCompositeOperation = dark ? 'multiply' : 'screen';
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark ? 'rgb(240,240,240)' : 'rgb(26,26,26)';

    const band = (2 * bounds.halfW) / count;
    // De dos en dos: se pintan las pares y las impares quedan como estaban, que
    // es lo que hace la diferencia entre una franja y la de al lado.
    for (let i = 0; i < count; i += 2) {
      ctx.fillRect(-bounds.halfW + i * band, -bounds.halfH, band, 2 * bounds.halfH);
    }
  } finally {
    ctx.restore();
  }
}

/** ¿El centro de la cancha es claro? Un píxel alcanza y se lee una sola vez. */
/*
 * Se guarda por cancha y piel: leer aunque sea un píxel obliga a la placa a
 * terminar todo lo pendiente y mandarlo (una espera), y esto corría en CADA
 * armado del cache —al mover la cámara de más o cambiar el zoom—.
 */
const lightMemo = new WeakMap();
function isLightAt(ctx, world, w, h) {
  const st = currentStadium && typeof currentStadium === 'object' ? currentStadium : null;
  const print = st ? pitchSkinPrint() : '';
  const memo = st && lightMemo.get(st);
  if (memo && memo.print === print) return memo.v;
  const v = isLightAtNow(ctx, world, w, h);
  if (st && v !== null) lightMemo.set(st, { print, v });
  return v === null ? true : v;
}
function isLightAtNow(ctx, world, w, h) {
  try {
    // El centro de la cancha es el origen del mundo, y en la matriz eso son
    // directamente los dos desplazamientos.
    const x = Math.round(world.e);
    const y = Math.round(world.f);
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const px = ctx.getImageData(x, y, 1, 1).data;
    // Luminosidad percibida, no el promedio: el verde pesa mucho más que el
    // azul para el ojo, y una cancha es justamente verde.
    return (0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]) > 110;
  } catch {
    return true; // un canvas que no se puede leer no puede apagar las franjas
  }
}

/** Lo que se ve, en coordenadas de cancha. Se invierte la transformación. */
function worldView(m, w, h) {
  const det = m.a * m.d - m.b * m.c;
  if (!det) return { x: -1e5, y: -1e5, w: 2e5, h: 2e5 };
  const at = (x, y) => ({
    x: (m.d * (x - m.e) - m.c * (y - m.f)) / det,
    y: (m.a * (y - m.f) - m.b * (x - m.e)) / det
  });
  const a = at(0, 0);
  const b = at(w, h);
  // Un margen: el cache se dibuja más grande que la ventana a propósito.
  const pad = Math.abs(b.x - a.x) * 0.25 + 200;
  return {
    x: Math.min(a.x, b.x) - pad,
    y: Math.min(a.y, b.y) - pad,
    w: Math.abs(b.x - a.x) + 2 * pad,
    h: Math.abs(b.y - a.y) + 2 * pad
  };
}

/**
 * Rectángulo con esquinas redondeadas. A mano y no con `ctx.roundRect`, que es
 * de Chrome 99 y este cliente corre sobre Chromium 91 (ver `applyBootFlags`).
 */
function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  if (!radius) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/**
 * Huella de todo lo que decide cómo queda pintada la cancha: los ajustes y el
 * color que sale del tema. Si esto cambia, el cache del estadio ya no sirve.
 */
function pitchSkinPrint() {
  const skin = (state.config.pitch && state.config.pitch.skin) || {};
  const field = pitchSkinColor();
  const vip = state.config.vip || {};
  return `${skin.mode}|${field}|${pitchOutsideColor(field)}|${skin.strength}|${skin.brightness}|${skin.stripes}|${skin.cut}|${skin.imageAlpha}|${skin.relief}|${skin.reliefAmount}|${visual.weather}|${visual.weatherAmount}|${vip.pitchImage}|${JSON.stringify(vip.pitchCrop || null)}|${visual.pitchLine}|${flatGraphicsEnabled}|${visual.texture}|${visual.light}|${visual.crest}|${visual.crestOpacity}|${visual.crestSize}|${visual.lineColor}|${visual.lineGlow}|${visual.bright}|${visual.contrast}`;
}

/** Le tira el cache al estadio para que se vuelva a dibujar con el color nuevo. */
function flushStadiumCache(view) {
  if (view && typeof view.__tvmStadiumFlush === 'function') view.__tvmStadiumFlush();
  if (view3dApi) view3dApi.refreshFloor();
}

/*
 * Vistas de la cancha, en vivo y sin reiniciar.
 *
 * Los enganches de las dos van siempre en el juego servido, dormidos (ver
 * viewsBody en main.js). Acá se despiertan o se duermen cada vez que cambia el
 * ajuste:
 *  · 3D (view-3d.js): se arma al prenderla; al apagarla se desarma entera
 *    (canvas, texturas, flechas) y vuelve a verse el 2D. Apagada, ni se carga.
 *  · Vertical (vertical-patch.js): una bandera, `__tvmVertOn`. Con la 3D
 *    prendida no se usa: la 3D tiene su propia cámara Vertical.
 */
let view3dApi = null;
let view3dView = null;
function applyViews(view) {
  if (!view) return;
  const perf = state.config.perf || {};
  const want3d = !!perf.view3d;
  if (want3d && (!view3dApi || view3dView !== view)) installView3d(view);
  if (!want3d && view3dApi) {
    try { view3dApi.dispose(); } catch (e) { /* ya estaba desarmada */ }
    view3dApi = null;
    view3dView = null;
    /*
     * Volviendo a 2D, los nombres de las fichas quedaban en blanco: mientras
     * dibuja la 3D, el juego no pasa por la parte del cuadro que escribe los
     * nombres, y lo que quedó pendiente ahí no se volvía a hacer. Se le borra a
     * cada ficha el nombre anotado para que el juego los reescriba en el próximo
     * cuadro 2D (una sola vez, nada por cuadro). Y otra vez un rato después, por
     * los que entran justo en el cambio.
     */
    safe(refreshNameTextures);
    setTimeout(() => safe(refreshNameTextures), 400);
  }
  // «Vista vertical» con la 3D prendida es la cámara Vertical de la 3D (detrás de tu arco).
  if (view3dApi) view3dApi.setCam(perf.vertical ? 'vertical' : perf.view3dCam);
  // La vertical: el juego la lee en el próximo cuadro y reacomoda las flechas solo.
  view.__tvmVertOn = !!perf.vertical && !want3d;
  // Su inclinación (ver TILT en vertical-patch.js): apagada, vuelve sola a plana.
  view.__tvmTiltOn = view.__tvmVertOn && perf.verticalTilt !== false;
  /*
   * Con la 3D dibujando, el cuadro 2D no llega a la parte que actualiza las
   * flechas de la vertical: si la vertical estaba prendida, las flechas
   * quedaban giradas (izquierda y derecha subían y bajaban), y con la cámara
   * Vertical de la 3D se sumaban los dos giros. Se apagan acá, en el acto: en
   * 3D las flechas las gira sólo la 3D (`__tvm3dRot`).
   */
  if (!view.__tvmVertOn && (view.__tvmRotKeys || view.__tvmRot)) {
    view.__tvmRot = 0;
    view.__tvmRotKeys = null;
    try { if (view.__tvmInputSync && typeof view.__tvmInputSync.A === 'function') view.__tvmInputSync.A(); } catch (e) { /* nada */ }
  }
}
function installView3d(view) {
  if (!view || view3dView === view) return;
  view3dView = view;
  const perf = state.config.perf || {};
  view3dApi = require('./view-3d').install(view, {
    cam: perf.vertical ? 'vertical' : perf.view3dCam,
    // Sin antialias: cuesta ~1/3 del dibujo y medido en partida, sin él suben mucho los FPS.
    antialias: false,
    lowLatency: !!perf.lowLatencyCanvas,
    /* Con «Gráficos planos» la 3D no dibuja la red de los arcos. */
    flat: () => flatOn(),
    /* Lo del cliente que en 2D se dibuja aparte y la 3D hace a su manera. */
    look: () => ({
      shadows: !!visual.shadows,
      discSize: visual.discSize,
      ballSize: visual.ballSize,
      ringColor: visual.ownRingColor,
      ringAlpha: visual.ownRingAlpha,
      ringRadius: visual.ownRingRadius,
      nameScale: visual.nameScale
    }),
    /* ¿La pelota tiene algo del cliente? Entonces la 3D la dibuja con los mismos
       pasos del 2D (y se ve igual); si no, una esfera simple. */
    ballCustom: () => !!(ballImage || ballGifOn() || (state.config.pitch && state.config.pitch.ball3d) ||
      visual.ballStyle !== 'default' || visual.ballColor || visual.ballOutline || visual.ballSize !== 1 || visual.lines),
    log: (level, message) => log(level, message, 'juego')
  });
}

/** Un número de la config, acotado y con respaldo. Entra de afuera. */
function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/* ------------------------------------------------------------------ *
 * Lo que el cliente dibuja sobre la cancha
 * ------------------------------------------------------------------ *
 * Todo esto se pinta desde `__tvmPaint`, al que llama el PRELUDE del parche
 * justo después de poner la cancha y justo antes de los discos. O sea que va
 * en coordenadas de cancha —los mismos números que usa el motor, sin convertir
 * nada— y por debajo de los jugadores, que es lo que hace que se lea como
 * parte del piso y no como una calcomanía encima.
 *
 * ── Regla de la casa ───────────────────────────────────────────────────
 *
 * Nada de acá adivina el futuro. La estela dice por dónde ESTUVO la pelota,
 * el aro dice cuál disco sos vos, los aros de equipo repiten con una forma lo
 * que el color ya dice. Un rival con HaxBall pelado tiene toda esa información
 * en pantalla en el mismo instante: lo único que cambia es cuánto cuesta
 * leerla. Lo que sí sería ventaja —dónde va a picar la pelota— no está y no va
 * a estar.
 *
 * ── Coste por cuadro ───────────────────────────────────────────────────
 *
 * Esto corre doscientas veces por segundo. Las reglas que se siguen acá:
 *
 *   · Salida temprana antes de tocar el contexto si no hay nada encendido.
 *   · Cero asignaciones: la estela es un buffer circular que se llena una vez
 *     y se pisa; no hay `push`, ni `slice`, ni objetos por muestra.
 *   · Un solo `beginPath` por cosa dibujada.
 *   · Sin sombras ni `filter`: son lo único de un canvas 2D que se paga por
 *     píxel (la misma razón por la que existe el modo Gráficos Planos).
 * ------------------------------------------------------------------ */

/** Muestras de la estela. A 60 Hz de física son ~8 segundos de pelota. */
const TRAIL_MAX = 512;

/*
 * Buffer circular plano: `x`, `y` y el reloj de partido de cada muestra en tres
 * arrays paralelos de números. Tres arrays y no uno de objetos porque un objeto
 * por muestra serían decenas de asignaciones por segundo dentro del dibujo, que
 * es exactamente lo que este archivo evita en todos lados.
 */
/** Última posición vista de la pelota (la deja el tick; la lee el marcador de piso). */
const liveBall = { x: 0, y: 0, t: 0 };

const trail = {
  x: new Float32Array(TRAIL_MAX),
  y: new Float32Array(TRAIL_MAX),
  at: new Float64Array(TRAIL_MAX),
  /** Dónde se escribe la próxima. */
  head: 0,
  /** Cuántas hay de verdad (hasta TRAIL_MAX). */
  count: 0
};

function resetTrail() {
  trail.head = 0;
  trail.count = 0;
}

/**
 * Una muestra de la pelota. La llama el tick, que ya tiene la posición en la
 * mano y ya corre una vez por cuadro: muestrear acá sale gratis.
 */
function recordTrail(x, y, clock) {
  trail.x[trail.head] = x;
  trail.y[trail.head] = y;
  trail.at[trail.head] = clock;
  trail.head = (trail.head + 1) % TRAIL_MAX;
  if (trail.count < TRAIL_MAX) trail.count++;
}

/** ¿Estamos mirando una grabación? Ahí las ayudas van sin límite. */
function onReplay() {
  return state.view === 'replay';
}

/**
 * Cuánta cola se dibuja, en milisegundos de partido.
 *
 * Con la estela completa encendida es todo lo que haya en el buffer — no hay a
 * quién ventajear con el camino que la pelota YA hizo, y de eso se trata mirar
 * una grabación. Si no, lo que eligió el jugador.
 */
function trailWindow(cfg) {
  if (cfg.replayFullTrail) return Infinity;
  return Math.max(60, Number(cfg.trailMs) || 320);
}

/** El acento del tema, que es con lo que se pinta tu aro. */
function pitchAccent() {
  const p = currentPalette();
  return (p && p.accent) || '#7b3fe4';
}

let pitchAlphaLogged = false;
/* Las opciones del marcador y de los aros se reusan: armar un objeto nuevo en
   cada cuadro, a cientos de cuadros por segundo, es basura que después junta
   el recolector de memoria en medio del partido (el tirón de un instante). */
const mmOpts = {};
const ringOpts = { self: false, teams: false, touch: false, selfTrail: false };
function paintPitch(ctx, renderer, zoom) {
  /*
   * El canvas del juego, de paso. Es lo que sacude el gol, y desde acá se sabe
   * cuál es sin salir a buscarlo por el DOM: el contexto que nos pasan es
   * literalmente el suyo. Se guarda antes de cualquier salida temprana, porque
   * el sacudón tiene que andar aunque todas las ayudas estén apagadas.
   */
  if (ctx.canvas) pitchCanvas = ctx.canvas;
  diagFrames++;
  if (!pitchAlphaLogged && ctx.getContextAttributes) {
    pitchAlphaLogged = true;
    try { log('info', `cancha ${ctx.getContextAttributes().alpha ? 'con' : 'sin'} transparencia (${ctx.canvas.width}×${ctx.canvas.height})`, 'juego'); } catch (e) { /* sin dato */ }
  }
  // El arrastre de la cámara libre necesita el zoom para pasar píxeles de
  // pantalla a unidades de cancha, y éste es el único lugar donde lo tenemos.
  freeCam.zoom = zoom || 1;

  const cfg = state.config.pitch;
  if (!cfg) return;

  const replay = onReplay();
  // La estela es sólo de grabaciones: ver el comentario de `replayTrail` en
  // `store.js`. La completa la implica, para que prenderla alcance.
  const wantTrail = replay && (cfg.replayTrail || cfg.replayFullTrail);
  const wantTeams = cfg.teamRings;
  // Elegir una forma o un color de aro propio ya implica querer el aro: antes
  // había que prender además «Marcar tu disco» y nadie lo sabía.
  const wantSelf = cfg.selfRing || visual.ringStyle !== 'default' || !!visual.ringColor;
  const wantTouch = replay && cfg.replayLastTouch;
  const wantHeat = replay && cfg.replayHeatmap;
  const wantSelfTrail = visual.selfTrail && !replay;
  const wantWeather = !!visual.weather;
  const wantScore = !!visual.score;
  if (!wantTrail && !wantTeams && !wantSelf && !wantTouch && !wantHeat && !wantSelfTrail && !wantWeather && !wantScore) return;

  // El velo plano va en el cache de la cancha (`skinPitch`): acá sólo lo que se mueve.
  if (wantWeather) lookfx.paintWeather(ctx, visual.weather, visual.weatherAmount, performance.now(), true);
  if (wantScore) {
    // Sólo con arcos: sin ellos no hay resultado que mostrar.
    const geom = matchGeom(currentStadium);
    const bounds = geom && geom.goals > 0 ? geom : null;
    const now = performance.now();
    if (bounds) {
      mmOpts.now = now;
      mmOpts.hasBall = now - liveBall.t < 600;
      mmOpts.ballX = liveBall.x;
      mmOpts.ballY = liveBall.y;
      mmOpts.red = lastScore.red;
      mmOpts.blue = lastScore.blue;
      mmOpts.halfW = bounds.halfW;
      mmOpts.halfH = bounds.halfH;
      mmOpts.tint = visual.score;
      mmOpts.opacity = visual.scoreOpacity;
      mmOpts.style = visual.scoreStyle;
      mmOpts.font = visual.scoreFont;
      mmOpts.size = visual.scoreSize;
      mmOpts.pos = visual.scorePos;
      mmOpts.mode = visual.scoreMode;
      mmOpts.anim = visual.scoreAnim;
      mmOpts.burst = visual.scoreBurst;
      mmOpts.colorR = visual.scoreColorR;
      mmOpts.colorB = visual.scoreColorB;
      mmOpts.mirrored = mirrorOn;
      lookfx.paintMatchMark(ctx, mmOpts);
    }
  }

  const f = tracker.fields;
  if (!f) return;

  /*
   * El grosor se divide por el zoom para que una línea de 2 px se vea de 2 px
   * en pantalla con la cámara cerca y con la cámara lejos. Sin esto, alejarse
   * adelgazaba todo hasta que desaparecía.
   */
  const px = 1 / (zoom || 1);

  // El mapa va primero: es el piso de todo lo demás.
  if (wantHeat) {
    const doc = ctx.canvas && ctx.canvas.ownerDocument;
    if (doc) paintHeat(ctx, doc);
  }
  if (wantTrail) paintTrail(ctx, cfg, px);
  if (wantTeams || wantSelf || wantTouch || wantSelfTrail) {
    ringOpts.self = wantSelf; ringOpts.teams = wantTeams; ringOpts.touch = wantTouch; ringOpts.selfTrail = wantSelfTrail;
    paintRings(ctx, renderer, f, px, ringOpts);
  }
}

/**
 * La estela.
 *
 * Se recorre de la muestra más nueva hacia atrás y se corta al salir de la
 * ventana, así que una estela corta no paga por las muestras viejas que igual
 * están en el buffer. Se dibuja como UN solo trazo con `globalAlpha` bajando
 * por tramos en vez de un trazo por segmento: un trazo por segmento serían
 * quinientos `stroke()` por cuadro.
 */
function paintTrail(ctx, cfg, px) {
  if (trail.count < 2) return;

  const ventana = trailWindow(cfg);
  const ahora = trail.at[(trail.head - 1 + TRAIL_MAX) % TRAIL_MAX];

  /*
   * Primero cuántas muestras entran en la ventana, y recién después se dibuja.
   *
   * Son dos vueltas en vez de una, pero la primera es leer números de un
   * Float64Array y cortar —microsegundos— y a cambio el dibujo queda con los
   * límites resueltos de antemano. Mezclar las dos cosas en un solo bucle era
   * lo que hacía falta razonar para saber si un tramo se cortaba a la mitad.
   */
  let n = 0;
  while (n < trail.count) {
    const idx = (trail.head - 1 - n + TRAIL_MAX * 2) % TRAIL_MAX;
    if (ahora - trail.at[idx] > ventana) break;
    n++;
  }
  if (n < 2) return;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = pitchAccent();

  /*
   * Cuatro tramos de opacidad en vez de uno por muestra. A ojo la diferencia es
   * nula —es un degradé igual— y son cuatro `stroke()` por cuadro en vez de
   * quinientos. Cada tramo llega hasta el primer punto del siguiente para que no
   * queden huecos entre uno y otro.
   */
  const TRAMOS = 4;
  for (let tramo = 0; tramo < TRAMOS; tramo++) {
    const desde = Math.floor((n * tramo) / TRAMOS);
    const hasta = Math.min(Math.floor((n * (tramo + 1)) / TRAMOS), n - 1);
    if (hasta - desde < 1) continue;

    // El tramo 0 es la punta, o sea lo más nuevo: opaco y grueso.
    const t = tramo / TRAMOS;
    ctx.globalAlpha = 0.55 * (1 - t);
    ctx.lineWidth = (3.2 - 2.2 * t) * px;

    ctx.beginPath();
    for (let i = desde; i <= hasta; i++) {
      const idx = (trail.head - 1 - i + TRAIL_MAX * 2) % TRAIL_MAX;
      if (i === desde) ctx.moveTo(trail.x[idx], trail.y[idx]);
      else ctx.lineTo(trail.x[idx], trail.y[idx]);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
}

/**
 * Los aros: el tuyo, los de equipo y el del último que tocó.
 *
 * `renderer.__tvmMe` lo deja el parche del jugador local (ver `patchSelf`), y
 * es el objeto del jugador, no un nombre ni un avatar: es la única forma que no
 * se confunde cuando dos jugadores se llaman igual.
 */
function paintRings(ctx, renderer, f, px, want) {
  const room = tracker.room;
  const players = room && room[f.players];
  if (!players) return;

  const yo = renderer && renderer.__tvmMe;
  const ultimo = want.touch && tracker.touches.length
    ? tracker.touches[tracker.touches.length - 1].name
    : null;

  // El trazo entra limpio pase lo que pase: el punteado del modo daltónico se
  // devuelve solo, pero esto cubre que el juego haya dejado uno puesto.
  ctx.setLineDash(EMPTY_DASH);
  const ahora = performance.now();

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const disc = p && p[f.disc];
    const at = disc && disc[f.pos];
    if (!at) continue;

    const r = (f.radius && disc[f.radius]) || DEFAULT_PLAYER_RADIUS;
    const esMio = yo != null && p === yo;

    if (want.teams && !esMio) {
      /*
       * Modo daltónico. La diferencia la hace la FORMA del trazo —lleno contra
       * punteado— y no el color, que es justamente lo que no se puede
       * distinguir. El color de la sala se respeta igual, así que para el que
       * sí lo ve no cambia nada.
       *
       * El equipo se lee del objeto y no del nombre: traducir «Red» a «Rojo»
       * ya nos rompió el conteo de goles una vez.
       */
      const equipo = p[f.team];
      const rojo = equipo && equipo[f.color] != null && esRojo(equipo[f.color]);
      ctx.beginPath();
      ctx.lineWidth = 1.8 * px;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      // Sólo el punteado toca el dash, y lo devuelve al terminar. El lleno no
      // pide nada porque el trazo entra siempre limpio: o no lo tocó nadie, o
      // lo dejó así la vuelta anterior.
      if (!rojo) {
        DASH[0] = 4 * px;
        DASH[1] = 4 * px;
        ctx.setLineDash(DASH);
      }
      ctx.arc(at.x, at.y, r + 3.2 * px, 0, TAU);
      ctx.stroke();
      if (!rojo) ctx.setLineDash(EMPTY_DASH);
    }

    /*
     * El nombre se lee suelto y no con `whoIs`, que arma un objeto: acá estamos
     * adentro del dibujo y por jugador. Y sólo se lee si de verdad hay a quién
     * marcar, o sea únicamente en un replay.
     */
    if (want.touch && ultimo && f.name && String(p[f.name] || '').trim() === ultimo) {
      ctx.beginPath();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = 'rgba(255,214,0,0.9)';
      ctx.arc(at.x, at.y, r + 6 * px, 0, TAU);
      ctx.stroke();
    }

    if (want.selfTrail && esMio) {
      lookfx.noteTrail(at.x, at.y, ahora);
      lookfx.drawTrail(ctx, visual.selfTrailColor || pitchAccent(), r, ahora);
    }

    if (want.self && esMio && lookfx.drawRing(ctx, visual.ringStyle, visual.ringColor || pitchAccent(), at.x, at.y, r, px)) {
      // El aro con forma propia ya se dibujó.
    } else if (want.self && esMio) {
      /*
       * Dos trazos y no uno: el de afuera es oscuro y el de adentro es el
       * acento. Con un solo aro del color del tema, sobre una cancha clara o
       * sobre un disco del mismo color, no se veía — y «no sé si funciona» es
       * el peor resultado posible para lo único que existe para encontrarte.
       */
      ctx.beginPath();
      ctx.lineWidth = 4.5 * px;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.arc(at.x, at.y, r + 4.5 * px, 0, TAU);
      ctx.stroke();

      ctx.beginPath();
      ctx.lineWidth = 2.6 * px;
      ctx.strokeStyle = visual.ringColor || pitchAccent();
      ctx.arc(at.x, at.y, r + 4.5 * px, 0, TAU);
      ctx.stroke();
    }
  }
}

const TAU = Math.PI * 2;
/* Reutilizados en cada cuadro: `setLineDash` recibe un array y crear uno nuevo
   por disco y por cuadro es basura para el recolector, adentro del dibujo. */
const DASH = [4, 4];
const EMPTY_DASH = [];

/**
 * ¿Este color de equipo es el rojo?
 *
 * La sala puede pintar los equipos de cualquier color, así que «rojo» acá
 * quiere decir «el que tira más al rojo que al azul». Con eso alcanza: lo único
 * que se necesita es partir a los dos equipos en dos grupos estables, no
 * nombrar el color.
 */
function esRojo(color) {
  /* El color de equipo es un entero de 32 bits: el propio bundle lo desarma con
     `(a&16711680)>>>16` para armar su `rgba(...)`. Acá alcanza con comparar el
     canal rojo contra el azul. */
  const n = Number(color) || 0;
  return ((n & 0xff0000) >>> 16) >= (n & 0xff);
}

/* ------------------------------------------------------------------ *
 * Modo espejo
 * ------------------------------------------------------------------ *
 * Elegís un lado —rojo o azul— y te ves siempre de ese lado. Cuando te toca el
 * equipo de enfrente la cancha se da vuelta entera, y con ella las teclas.
 *
 * Todo el dibujo lo hace el parche del bundle (ver «Parche 8» en
 * `game-patch.js`). Acá se decide UNA sola cosa, una vez por cuadro: si este
 * cuadro va espejado o no. El parche llama a `__tvmWantMirror` antes de dibujar
 * nada y usa la respuesta para el cuadro entero.
 *
 * ── Por qué esto NO es una ventaja ─────────────────────────────────────────
 *
 * Es una transformación de la vista y un cambio de nombre entre dos teclas. No
 * muestra un centímetro más de cancha que el estadio permita —la cámara y el
 * zoom no se tocan—, no revela nada que no estuviera en pantalla, y el input
 * que sale para el servidor es exactamente el que saldría si el jugador
 * hubiese apretado la otra tecla. Va sin restricción de rol, como el resto de
 * las ayudas de cancha.
 *
 * ── De qué lado está el rojo ───────────────────────────────────────────────
 *
 * De la izquierda. Es la convención de HaxBall y la respetan todos los estadios
 * de fábrica; los puntos de aparición son del estadio, así que un mapa hecho a
 * mano podría dar vuelta los lados y ahí el espejo elegiría al revés. No se
 * intenta adivinarlo mirando dónde están parados los jugadores: al saque del
 * medio están todos amontonados y la respuesta saldría distinta cada vez, que
 * es peor que equivocarse siempre igual.
 */

/** El lado elegido, o `null` con el modo apagado. */
function mirrorSide() {
  const raw = (state.config.pitch || {}).mirror;
  return raw === 'red' || raw === 'blue' ? raw : null;
}

/**
 * Si el cuadro que se está por dibujar va espejado.
 *
 * Se guarda para dos cosas que no pueden mirar el `window` del juego: la imagen
 * de la pelota, que se dibuja desde acá y hay que enderezar, y saber CUÁNDO
 * cambió, que es el único momento en que hay trabajo que hacer.
 */
let mirrorOn = false;

/*
 * El último objeto de equipo visto y qué equipo resultó ser.
 *
 * Sin esto, decidir el espejo costaba un `canonicalTeam()` POR CUADRO, y ése
 * normaliza con `String()`, `trim()` y `toLowerCase()` — o sea que asigna un
 * puñado de strings cortos cada vez. Doscientas veces por segundo eso es basura
 * para el recolector adentro del camino crítico del dibujo, que es exactamente
 * lo que el resto de este archivo se cuida de no hacer (ver `onGameTick`).
 *
 * HaxBall tiene un único objeto por equipo y se lo cuelga a todos sus
 * jugadores, así que comparar por identidad alcanza: mientras no te muevan de
 * equipo es un `!==` entre dos punteros y nada más. Y cuando te mueven, el
 * objeto cambia y se vuelve a resolver una sola vez.
 */
let mirrorTeamObj = null;
let mirrorTeamId = '';

/** Documento nuevo: la clase del marcador y el equipo cacheado se fueron con él. */
function resetMirror() {
  mirrorOn = false;
  mirrorTeamObj = null;
  mirrorTeamId = '';
}

/**
 * Lo consulta el parche una vez por cuadro, antes de dibujar. Ver
 * `__tvmWantMirror` en el PRELUDE de `game-patch.js`.
 *
 * `f.mirror` es el permiso del parche y no un detalle: lo publica el paso que
 * da vuelta las teclas y los nombres, así que si una actualización de HaxBall
 * rompe ese anclaje, acá se contesta que no y el modo queda apagado solo. La
 * alternativa —espejar igual— sería dejar al jugador con la vista dada vuelta y
 * los controles al derecho, que es bastante peor que no tener la función.
 */
function wantMirror(renderer) {
  let quiero = false;
  const lado = mirrorSide();
  const f = tracker.fields;

  if (lado && f && f.mirror && f.mirror.input && f.team && f.name) {
    /*
     * `__tvmMe` es el objeto del jugador local, puesto por `patchSelf`. En una
     * grabación o en la vista previa de una sala no hay «vos» y vale `null`:
     * ahí no hay lado propio que respetar y el espejo no se prende. Es también
     * lo que lo mantiene lejos de la cámara libre, que existe sólo en replays.
     */
    const yo = renderer && renderer.__tvmMe;
    const suEquipo = yo ? yo[f.team] : null;
    if (suEquipo !== mirrorTeamObj) {
      mirrorTeamObj = suEquipo;
      mirrorTeamId = suEquipo ? canonicalTeam(String(suEquipo[f.name] || '')) : '';
    }
    // De espectador tampoco: no estás de ningún lado.
    if (mirrorTeamId === 'Red') quiero = lado !== 'red';
    else if (mirrorTeamId === 'Blue') quiero = lado !== 'blue';
  }

  if (quiero !== mirrorOn) {
    mirrorOn = quiero;
    // Con `safe` y no a pelo: esto corre adentro del dibujo, pero sólo cuando
    // el espejo cambia —o sea al cambiar de equipo—, así que un log acá no
    // puede inundar nada.
    safe(onMirrorFlip, renderer, quiero);
  }
  return quiero;
}

/**
 * Lo que hay que acomodar cuando el espejo se da vuelta. Son dos cosas, y
 * ninguna la puede hacer el parche.
 */
function onMirrorFlip(renderer, on) {
  const ctx = renderer && renderer.c;
  const doc = ctx && ctx.canvas && ctx.canvas.ownerDocument;
  if (!doc) return;

  /*
   * 1. El marcador. Es HTML y no canvas, así que el espejo no lo toca: quedaba
   *    el rojo a la izquierda con el rojo jugando a la derecha, que es
   *    exactamente el dato que uno mira de reojo para ubicarse. La regla la
   *    pone `applyClientStyles`; acá sólo se prende.
   */
  if (doc.documentElement) doc.documentElement.classList.toggle('tvm-mirror', on);

  /*
   * 2. El input, si hay una tecla apretada en este momento.
   *
   *    El juego sólo manda el input cuando CAMBIA, así que si el espejo se da
   *    vuelta mientras vas corriendo, el número que el servidor tiene guardado
   *    sigue siendo el de antes y seguís yendo para el otro lado hasta que
   *    sueltes y vuelvas a apretar. Volver a llamar al método que lo arma
   *    recalcula con el espejo nuevo y, si cambió, lo manda.
   */
  const view = doc.defaultView;
  const metodo = tracker.fields && tracker.fields.mirror && tracker.fields.mirror.input;
  const sync = view && view.__tvmInputSync;
  if (sync && metodo && typeof sync[metodo] === 'function') sync[metodo]();
}

/* ------------------------------------------------------------------ *
 * Cámara libre — sólo en grabaciones
 * ------------------------------------------------------------------ *
 * En vivo esto sería la ventaja más grande que puede dar un cliente: ver la
 * cancha donde vos quieras es exactamente lo que el estadio limita con su
 * ancho máximo de vista. En una grabación no hay a quién ventajear — la jugada
 * ya pasó— así que acá sí se puede soltar la cámara.
 *
 * El desvío no pisa la cámara del juego: se lo suma el PRELUDE del parche, que
 * además lo trata como parte de la cámara para invalidar su cache. Ver
 * `__tvmCam` en `game-patch.js`.
 * ------------------------------------------------------------------ */

const freeCam = {
  x: 0,
  y: 0,
  arrastrando: false,
  desdeX: 0,
  desdeY: 0,
  baseX: 0,
  baseY: 0,
  /** El zoom del último cuadro, para pasar píxeles de pantalla a cancha. */
  zoom: 1,
  /** La cámara del juego en el último cuadro, para centrar y para el clic. */
  camX: 0,
  camY: 0,
  /** El canvas del juego, para pasar un clic a coordenadas de cancha. */
  canvas: null,
  /** El nombre del jugador que se está siguiendo, o null. */
  siguiendo: null
};

/** ¿La cámara libre está disponible ahora mismo? */
function freeCamOn() {
  return onReplay() && !!(state.config.pitch || {}).replayFreeCam;
}

function resetFreeCam() {
  freeCam.x = 0;
  freeCam.y = 0;
  freeCam.arrastrando = false;
  freeCam.siguiendo = null;
}

/**
 * El disco del jugador que estamos siguiendo, o null.
 *
 * Se guarda el NOMBRE y no el objeto: entre un partido y el siguiente de la
 * misma grabación, HaxBall arma jugadores nuevos, y guardando el objeto se
 * seguía a un fantasma que ya no se mueve.
 */
function followedDisc() {
  if (!freeCam.siguiendo) return null;
  const f = tracker.fields;
  const room = tracker.room;
  const players = f && room && room[f.players];
  if (!players || !f.name) return null;

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (String(p[f.name] || '').trim() !== freeCam.siguiendo) continue;
    const disc = p[f.disc];
    return (disc && disc[f.pos]) || null;
  }
  return null;
}

/**
 * A quién le hiciste clic.
 *
 * El punto de pantalla se pasa a cancha con la misma cuenta que hace el juego
 * para dibujar, al revés: correr el origen al centro del canvas, dividir por el
 * zoom y sumar la cámara (que ya incluye el desvío nuestro).
 */
function playerAt(clientX, clientY) {
  const f = tracker.fields;
  const room = tracker.room;
  const players = f && room && room[f.players];
  const cv = freeCam.canvas;
  if (!players || !cv || !f.name) return null;

  const caja = cv.getBoundingClientRect();
  const z = freeCam.zoom || 1;
  // El centro del canvas en pantalla, en las mismas unidades que el clic.
  const mundoX = (clientX - caja.left - caja.width / 2) / z + freeCam.camX + freeCam.x;
  const mundoY = (clientY - caja.top - caja.height / 2) / z + freeCam.camY + freeCam.y;

  let mejor = null;
  let mejorDist = Infinity;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const disc = p[f.disc];
    const at = disc && disc[f.pos];
    if (!at) continue;
    const r = (f.radius && disc[f.radius]) || DEFAULT_PLAYER_RADIUS;
    const dx = at.x - mundoX;
    const dy = at.y - mundoY;
    const d = Math.sqrt(dx * dx + dy * dy);
    /*
     * El margen se divide por el zoom para que sea constante EN PANTALLA.
     * Fijo en unidades de cancha, con la cámara lejos quedaban cuatro píxeles
     * de blanco alrededor de un disco que ya era diminuto: había que acertarle
     * al centro exacto de algo que se mueve. Así son siempre ~20 px, esté la
     * cámara donde esté.
     */
    if (d > r + 20 / (freeCam.zoom || 1) || d >= mejorDist) continue;
    mejorDist = d;
    mejor = String(p[f.name] || '').trim();
  }
  return mejor;
}

/**
 * Lo que consulta el parche una vez por cuadro. Devolver `null` es "no toques
 * nada", y es lo que contesta siempre que no estemos en una grabación con la
 * cámara suelta: así el camino normal del juego queda idéntico al de antes.
 */
function camOffset(cam, zoom, canvas) {
  // Se guardan aunque la cámara libre esté apagada: el clic para elegir a quién
  // seguir los necesita, y llegan por acá una vez por cuadro.
  if (cam) { freeCam.camX = cam.x; freeCam.camY = cam.y; }
  if (zoom) freeCam.zoom = zoom;
  if (canvas && canvas.getBoundingClientRect) freeCam.canvas = canvas;

  if (!freeCamOn()) return null;

  /*
   * Siguiendo a alguien, el desvío no lo elige el mouse: es exactamente lo que
   * hay que sumarle a la cámara del juego para que ese disco quede en el
   * centro. Se recalcula por cuadro, que es lo que hace que la vista lo
   * acompañe en vez de quedarse donde estaba cuando lo elegiste.
   */
  const disco = followedDisc();
  if (disco && cam) {
    freeCam.x = disco.x - cam.x;
    freeCam.y = disco.y - cam.y;
    return freeCam;
  }

  if (!freeCam.x && !freeCam.y) return null;
  return freeCam;
}

function attachFreeCam(doc) {
  if (!doc || doc.__tvmFreeCam) return;
  doc.__tvmFreeCam = true;

  /*
   * En captura y sobre el documento: el canvas se rearma solo cuando cambia la
   * resolución, así que colgarse de él obligaría a volver a enganchar. Y todos
   * los manejadores cortan solos si no estamos en una grabación con la cámara
   * suelta, o sea que en una partida en vivo esto es una comparación y nada más.
   */
  doc.addEventListener('mousedown', (e) => {
    if (!freeCamOn() || e.button !== 0) return;
    // Sobre los controles del reproductor no: ahí el clic es del reproductor.
    if (e.target && e.target.closest && e.target.closest('.replay-controls, .game-state-view, input, button')) return;

    /*
     * Clic sobre un disco = seguirlo. Clic en el pasto = soltarlo y volver a
     * arrastrar a mano. Se resuelve acá y no en el `click` para que el arrastre
     * no arranque cuando lo que se quiso fue elegir a alguien.
     */
    const quien = playerAt(e.clientX, e.clientY);
    if (quien) {
      freeCam.siguiendo = freeCam.siguiendo === quien ? null : quien;
      notify(freeCam.siguiendo ? `Siguiendo a ${quien}` : 'Cámara suelta');
      if (!freeCam.siguiendo) { freeCam.x = 0; freeCam.y = 0; }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (freeCam.siguiendo) {
      freeCam.siguiendo = null;
      notify('Cámara suelta');
    }

    freeCam.arrastrando = true;
    freeCam.desdeX = e.clientX;
    freeCam.desdeY = e.clientY;
    freeCam.baseX = freeCam.x;
    freeCam.baseY = freeCam.y;
  }, true);

  doc.addEventListener('mousemove', (e) => {
    if (!freeCam.arrastrando) return;
    // Arrastrar gana: si venías siguiendo a alguien, lo soltás moviendo la vista.
    freeCam.siguiendo = null;
    /*
     * De píxeles de pantalla a unidades de cancha: dividir por el zoom. Sin
     * eso, con la cámara lejos la vista volaba y con la cámara cerca no se
     * movía. El signo es negativo porque arrastrar hacia la derecha tiene que
     * traer la cancha hacia la derecha, o sea correr la cámara a la izquierda.
     */
    const z = freeCam.zoom || 1;
    freeCam.x = freeCam.baseX - (e.clientX - freeCam.desdeX) / z;
    freeCam.y = freeCam.baseY - (e.clientY - freeCam.desdeY) / z;
  }, true);

  const soltar = () => { freeCam.arrastrando = false; };
  doc.addEventListener('mouseup', soltar, true);
  doc.addEventListener('mouseleave', soltar, true);

  // Doble clic vuelve a la cámara del juego. Es la salida que se prueba sola.
  doc.addEventListener('dblclick', (e) => {
    if (!freeCamOn()) return;
    resetFreeCam();
    notify('Cámara del juego');
    e.preventDefault();
  }, true);
}

/* ------------------------------------------------------------------ *
 * Mapa de calor de la pelota — sólo en grabaciones
 * ------------------------------------------------------------------ *
 * Dónde se jugó el partido. Se acumula en una grilla mientras la grabación
 * corre y se dibuja debajo de todo.
 *
 * El coste está en el lugar correcto: acumular es UNA cuenta por cuadro, y el
 * dibujo no recorre la grilla en cada cuadro sino que la vuelca a un canvas
 * aparte cada tanto y después lo estampa de una. Es el mismo truco que el cache
 * del estadio y por el mismo motivo.
 * ------------------------------------------------------------------ */

/** Lado de cada celda, en unidades de cancha. */
const HEAT_CELL = 18;
/** Cada cuánto se rehace el canvas del mapa, en milisegundos de reloj de pared. */
const HEAT_REDRAW_MS = 400;

const heat = {
  /** clave `x|y` de celda → cuántas veces pasó la pelota por ahí. */
  celdas: new Map(),
  max: 0,
  canvas: null,
  ctx: null,
  /** Esquina de la grilla dibujada, en unidades de cancha. */
  x0: 0,
  y0: 0,
  ancho: 0,
  alto: 0,
  pintadoEn: 0,
  sucio: false
};

function resetHeat() {
  heat.celdas.clear();
  heat.max = 0;
  heat.sucio = true;
  heat.pintadoEn = 0;
}

/** Una muestra de la pelota. La llama el tick, que ya tiene la posición. */
/*
 * La clave de cada celda es un número (columna y fila empaquetadas) y no un
 * texto: esto corre unas 125 veces por segundo y armar «x|y» en cada muestra
 * era basura para el recolector en pleno partido. Si la pelota sigue en la
 * misma celda que la muestra anterior, ni se busca: se suma directo.
 */
const HEAT_OFF = 4096, HEAT_SPAN = 8192;
const heatKey = (cx, cy) => (cx + HEAT_OFF) * HEAT_SPAN + (cy + HEAT_OFF);
const heatCol = (k) => Math.floor(k / HEAT_SPAN) - HEAT_OFF;
const heatRow = (k) => (k % HEAT_SPAN) - HEAT_OFF;
let heatLastKey = -1, heatLastN = 0;
function recordHeat(x, y) {
  const k = heatKey(Math.round(x / HEAT_CELL), Math.round(y / HEAT_CELL));
  let n;
  if (k === heatLastKey && heat.celdas.get(k) === heatLastN) n = heatLastN + 1;
  else n = (heat.celdas.get(k) || 0) + 1;
  heat.celdas.set(k, n);
  heatLastKey = k; heatLastN = n;
  if (n > heat.max) heat.max = n;
  heat.sucio = true;
}

/**
 * Vuelca la grilla a su propio canvas. Corre como mucho dos veces y media por
 * segundo, nunca por cuadro.
 */
function renderHeat(doc) {
  if (!heat.celdas.size) return false;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const clave of heat.celdas.keys()) {
    const cx = heatCol(clave);
    const cy = heatRow(clave);
    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;
  }

  const cols = maxX - minX + 1;
  const filas = maxY - minY + 1;
  if (!(cols > 0) || !(filas > 0)) return false;

  if (!heat.canvas) {
    heat.canvas = doc.createElement('canvas');
    heat.ctx = heat.canvas.getContext('2d');
  }
  if (!heat.ctx) return false;

  /*
   * Un píxel del canvas por celda: el estampado lo escala solo. Pintar el mapa
   * a resolución de cancha serían cientos de miles de píxeles para una mancha
   * que de todas formas se ve borrosa.
   */
  if (heat.canvas.width !== cols || heat.canvas.height !== filas) {
    heat.canvas.width = cols;
    heat.canvas.height = filas;
  }
  heat.ctx.clearRect(0, 0, cols, filas);

  for (const [clave, n] of heat.celdas) {
    const cx = heatCol(clave) - minX;
    const cy = heatRow(clave) - minY;
    /* Raíz y no lineal: con lineal, las dos o tres celdas donde la pelota se
       queda quieta se llevan todo el color y el resto del mapa queda en negro. */
    const t = Math.sqrt(n / heat.max);
    heat.ctx.fillStyle = heatColor(t);
    heat.ctx.fillRect(cx, cy, 1, 1);
  }

  heat.x0 = (minX - 0.5) * HEAT_CELL;
  heat.y0 = (minY - 0.5) * HEAT_CELL;
  heat.ancho = cols * HEAT_CELL;
  heat.alto = filas * HEAT_CELL;
  heat.sucio = false;
  return true;
}

/** De frío a caliente, con la opacidad subiendo junto con el calor. */
function heatColor(t) {
  const r = Math.round(60 + 195 * t);
  const g = Math.round(90 + 90 * Math.max(0, 1 - Math.abs(t - 0.5) * 2));
  const b = Math.round(220 * (1 - t));
  return `rgba(${r},${g},${b},${0.1 + 0.42 * t})`;
}

/**
 * El mapa terminado, como imagen, para el resumen del partido.
 *
 * Va en PNG y no como lista de celdas: son ~40x25 píxeles —uno por celda— así
 * que pesa menos que el JSON de las mismas celdas, y del otro lado se muestra
 * con un `<img>` sin que nadie tenga que volver a dibujar nada.
 */
function heatImage(doc) {
  if (!heat.celdas.size) return null;
  if (!renderHeat(doc)) return null;
  try {
    return {
      url: heat.canvas.toDataURL('image/png'),
      /* La proporción de la CANCHA cubierta, para que el resumen no lo estire:
         el canvas tiene un píxel por celda y las celdas son cuadradas. */
      w: heat.ancho,
      h: heat.alto,
      muestras: heat.celdas.size
    };
  } catch (e) {
    return null;
  }
}

/**
 * Manda el mapa al resumen. Se llama al terminar el partido y ANTES de
 * `resetTracker()`, que es el que vacía la grilla.
 */
function sendHeatmap() {
  try {
    const doc = gameDocument();
    if (!doc) return;
    const img = heatImage(doc);
    const card = cardPayload(tracker.card);
    if (img || card) ipcRenderer.send('game:heatmap', { heat: img, card });
  } catch (e) {
    /* Un mapa que no se pudo armar no puede costarle el resumen a nadie. */
  }
}

function paintHeat(ctx, doc) {
  const ahora = Date.now();
  if ((heat.sucio && ahora - heat.pintadoEn > HEAT_REDRAW_MS) || !heat.canvas) {
    heat.pintadoEn = ahora;
    if (!renderHeat(doc)) return;
  }
  if (!heat.canvas || !heat.ancho) return;

  /* Suavizado puesto a propósito: el canvas tiene un píxel por celda y es el
     escalado el que convierte los cuadraditos en una mancha. */
  const antes = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(heat.canvas, heat.x0, heat.y0, heat.ancho, heat.alto);
  ctx.imageSmoothingEnabled = antes;
}

/* ------------------------------------------------------------------ *
 * El gol se siente: destello y sacudón
 * ------------------------------------------------------------------ *
 * Nada de esto pasa por el canvas. El sacudón es un `transform` sobre el
 * elemento del juego y el destello es un div encima: los dos los resuelve el
 * compositor sin pedirle un solo píxel más al hilo que está dibujando la
 * cancha, que es justo el que no hay que molestar en el momento de un gol.
 *
 * Es también la razón de que el sacudón NO mueva la cámara del juego: mover la
 * cámara invalidaría el cache del estadio (ver el PRELUDE en `game-patch.js`) y
 * lo obligaría a redibujar la cancha entera en cada cuadro del sacudón —
 * exactamente el gasto que ese cache existe para evitar.
 * ------------------------------------------------------------------ */

/** El canvas del juego. Lo deja `paintPitch`, que lo tiene en la mano. */
let pitchCanvas = null;

/*
 * FPS para el admin (ver diagnostics.js). Sumar 1 por cuadro es lo único que
 * toca el dibujo; el promedio sale una vez por minuto y sólo estando en cancha.
 */
let diagFrames = 0;
let diagSince = 0;
setInterval(() => {
  const now = Date.now();
  if (state.view === 'game' && diagSince && diagFrames > 0) {
    try { ipcRenderer.send('diag:fps', Math.round(diagFrames * 1000 / (now - diagSince))); } catch (e) { /* sin datos */ }
  }
  diagFrames = 0;
  diagSince = now;
}, 60000);
let flashEl = null;
let fxStyled = false;

/**
 * De qué equipo fue el último gol, y cuándo se supo.
 *
 * Lo anota el observador del marcador, que es el único que sabe el equipo. El
 * destello lo consulta y lo usa sólo si es reciente: si el marcador todavía no
 * se movió, el destello sale del color del cliente en vez de inventar un equipo.
 */
const lastGoal = { team: null, at: 0 };

function noteGoalTeam(team) {
  lastGoal.team = team;
  lastGoal.at = Date.now();
  safe(goalPulse, gameDocument(), team);
}

/*
 * 1 · Gol: el borde de la pantalla destella dorado un instante y el marcador
 * late, con el número del que metió cayendo. Sin tapar nada de la cancha:
 * un marco con sombra interna y el marcador de HaxBall, sólo transform/opacity.
 */
function goalPulse(doc, team) {
  if (!doc || !doc.body || (state.config.appearance && state.config.appearance.animations === false)) return;
  /*
   * (El destello del borde lo hace `goalEdgeFx`, con el color del equipo. Acá
   * había otro de pantalla entera con sombra difuminada: se rasterizaba en el
   * cuadro del gol —el tirón— y después quedaba como capa encima de la cancha
   * para siempre. Tampoco van más los `offsetWidth`, que maquetaban todo.)
   */
  if (!doc.getElementById('tvm-goalpulse-css')) {
    const st = doc.createElement('style');
    st.id = 'tvm-goalpulse-css';
    st.textContent = `
      .tvm-sbpulse { animation: tvmSbPulse .9s cubic-bezier(.2,.8,.2,1); transform-origin: center top; }
      @keyframes tvmSbPulse { 20% { transform: scale(1.18); } 100% { transform: none; } }
      .tvm-scdrop { display: inline-block; animation: tvmScDrop .5s .12s cubic-bezier(.3,1.4,.5,1) both; }
      @keyframes tvmScDrop { 0% { transform: translateY(-10px); opacity: 0; } 100% { transform: none; opacity: 1; } }`;
    (doc.head || doc.documentElement).appendChild(st);
  }
  const old = doc.getElementById('tvm-goalpulse');
  if (old) old.remove();
  const board = doc.querySelector('.game-state-view .scoreboard') || doc.querySelector('[data-hook="red-score"]')?.parentElement;
  if (board) {
    restartFx(board, 'tvm-sbpulse');
    board.addEventListener('animationend', () => board.classList.remove('tvm-sbpulse'), { once: true });
  }
  const num = doc.querySelector(`[data-hook="${team === 'Blue' ? 'blue' : 'red'}-score"]`);
  if (num) restartFx(num, 'tvm-scdrop');
}

/**
 * Quién la metió y quién la dio, para escribirlo debajo del «GOL» del efecto.
 * Llega por dos caminos —el gol del motor, ya con autor, o el marcador del DOM
 * unos 400 ms después— y en los dos se completa el cartel que ya está en pantalla.
 */
const goalNames = { scorer: null, assist: null, own: false, at: 0 };

function noteGoalNames(goal) {
  if (!goal) return;
  goalNames.scorer = goal.scorer || null;
  goalNames.assist = goal.assist || null;
  goalNames.own = !!goal.own;
  goalNames.at = Date.now();
  paintGoalNames();
  try { upgradeGoalFx(); } catch (e) { /* adorno */ }
}

/** Escribe los nombres en el cartel si está armado y el gol es reciente. */
function paintGoalNames() {
  if (!flashEl || !flashEl.isConnected) return;
  const box = flashEl.querySelector('.tvm-gn');
  if (!box) return;
  const fresh = Date.now() - goalNames.at < 2500;
  const scorer = fresh ? goalNames.scorer : null;
  const assist = fresh && !goalNames.own ? goalNames.assist : null;
  box.firstChild.textContent = scorer ? (goalNames.own ? `EN CONTRA · ${scorer}` : scorer) : '';
  box.lastChild.textContent = assist ? `Asist. ${assist}` : '';
  box.style.display = scorer || assist ? '' : 'none';
}

/*
 * El cartel grande que dibuja HaxBall en la cancha («Rojo» arriba, «¡GOL!»
 * abajo) sobra cuando está el efecto del club: se lo saca en el `fillText`.
 *
 * Son dos renglones y el de arriba («Rojo» / «Azul») es el mismo que usa el
 * «¡GANA!», así que no se puede tirar a ciegas. El de abajo sí es sólo del gol:
 * cuando aparece se anota la hora, y el de arriba se saltea únicamente mientras
 * esa hora sea fresca (el renglón de arriba se dibuja ANTES, por eso también se
 * arma una ventana corta desde el aviso del gol del motor).
 */
const GOAL_LINE_TOP = new Set(['Rojo', 'Azul', 'Red', 'Blue']);
const GOAL_LINE_MAIN = new Set(['¡GOL!', 'Scores!']);
let goalTextSeenAt = 0;
let goalTextArmedUntil = 0;
// Los colores de equipo de HaxBall (rojo e56e56, azul 5689e5), como los devuelve
// `fillStyle` según cómo se los haya escrito.
const TEAM_FILL = /^(#e56e56|#5689e5|rgba?\(\s*229\s*,\s*110\s*,\s*86|rgba?\(\s*86\s*,\s*137\s*,\s*229)/i;

function goalTextReplaced() {
  const cfg = state.config.pitch;
  return !!(cfg && cfg.goalFlash && state.config.appearance && state.config.appearance.animations);
}

/**
 * ¿Parece el renglón de arriba del cartel? «Rojo»/«Red» también es un nombre
 * posible de jugador, así que no alcanza con el texto: el cartel es grande y va
 * con el color del equipo; un nombre es chico y blanco.
 *
 * Antes se miraba la hora del renglón de abajo, y fallaba justo en lo que más
 * importa: si HaxBall arma el cartel una sola vez y lo copia cuadro a cuadro,
 * el renglón de arriba se dibuja ANTES que el de abajo y la hora siempre estaba
 * vieja, o sea que «Red» quedaba siempre. Y «Red» a secas ni estaba en la lista.
 */
function looksLikeGoalBanner(ctx) {
  if (!ctx) return false;
  const m = /(\d+(?:\.\d+)?)px/.exec(String(ctx.font || ''));
  if (m && Number(m[1]) >= 28) return true;
  return typeof ctx.fillStyle === 'string' && TEAM_FILL.test(ctx.fillStyle);
}

/** ¿Este texto es parte del cartel de gol de HaxBall? Barato: casi siempre sale en el primer `if`. */
function isGoalAnnounce(text, ctx) {
  if (typeof text !== 'string' || text.length > 7) return false;
  if (GOAL_LINE_MAIN.has(text)) {
    if (!goalTextReplaced()) return false;
    goalTextSeenAt = Date.now();
    return true;
  }
  if (GOAL_LINE_TOP.has(text)) return goalTextReplaced() && looksLikeGoalBanner(ctx);
  return false;
}

function ensurePitchFxStyle(doc) {
  // Por documento, no una vez para siempre: si el juego se recarga, el
  // documento nuevo no tenía el estilo y el destello salía sin formato.
  if (!doc || !doc.head || doc.getElementById('tvm-pitch-fx')) return;
  fxStyled = true;
  const style = doc.createElement('style');
  style.id = 'tvm-pitch-fx';
  /*
   * Sólo `transform` y `opacity`, que son las dos que el compositor resuelve
   * solo. El sacudón son cuatro golpes que se apagan, no un temblor parejo:
   * un temblor parejo se lee como un error de render y no como un impacto.
   */
  style.textContent = `
    @keyframes tvmGoalShake {
      0%   { transform: translate3d(0,0,0); }
      12%  { transform: translate3d(-7px, 4px, 0); }
      26%  { transform: translate3d(6px, -4px, 0); }
      42%  { transform: translate3d(-4px, -2px, 0); }
      60%  { transform: translate3d(3px, 2px, 0); }
      78%  { transform: translate3d(-1px, 1px, 0); }
      100% { transform: translate3d(0,0,0); }
    }
    .tvm-shake { animation: tvmGoalShake 0.42s cubic-bezier(0.36, 0.07, 0.19, 0.97); }
    /* Gol: onda dorada, escudo, chispas y un borde azul marino. Todo con
       transform y opacity, y sólo mientras dura (la clase is-on). */
    #tvm-goal-flash {
      position: fixed; inset: 0; z-index: 2147481500;
      pointer-events: none; opacity: 0; overflow: hidden;
      contain: layout style paint;
    }
    #tvm-goal-flash.is-on { opacity: 1; }
    /* Fuera del gol no existe para el compositor: una capa transparente de
       pantalla entera encima del canvas le impide al navegador mandar la cancha
       derecho a la pantalla, y eso suma un paso de composición en cada cuadro. */
    #tvm-goal-flash:not(.is-on), #tvm-goal-edge:not(.is-on) { display: none; }
    #tvm-goal-flash > * { position: absolute; left: 50%; top: 50%; opacity: 0; }
    @keyframes tvmGoalVeil {
      0%   { opacity: 0; }
      12%  { opacity: 1; }
      100% { opacity: 0; }
    }
    #tvm-goal-flash .tvm-gv {
      left: 0; top: 0; width: 100%; height: 100%;
      background:
        radial-gradient(circle at 50% 50%, transparent 38%, rgb(12 22 48 / 62%) 100%),
        radial-gradient(circle at 50% 50%, transparent 55%, rgb(208 184 120 / 30%) 100%);
    }
    #tvm-goal-flash.is-on .tvm-gv { animation: tvmGoalVeil 1.15s ease-out both; }
    @keyframes tvmGoalRing {
      0%   { opacity: 0; transform: scale(.2); }
      10%  { opacity: .95; }
      100% { opacity: 0; transform: scale(2.6); }
    }
    #tvm-goal-flash .tvm-gr {
      width: 30vmin; height: 30vmin; margin: -15vmin 0 0 -15vmin;
      border-radius: 50%; border: 3px solid #d0b878;
      /* El resplandor es un degradé y no una sombra difuminada: la sombra se
         volvía a calcular en el cuadro de cada gol (medido: era la mitad del
         tirón). El degradé no cuesta nada y se ve igual sobre el aro. */
      background: radial-gradient(closest-side, transparent 72%, rgb(208 184 120 / 34%) 94%, rgb(208 184 120 / 8%) 100%);
    }
    #tvm-goal-flash.is-on .tvm-gr { animation: tvmGoalRing .95s cubic-bezier(.15,.7,.3,1) both; }
    #tvm-goal-flash.is-on .tvm-gr + .tvm-gr { animation-delay: .14s; border-color: #f4f0df; }
    @keyframes tvmGoalLogo {
      0%   { opacity: 0; transform: scale(.4) rotate(-10deg); }
      20%  { opacity: 1; transform: scale(1.12) rotate(2deg); }
      38%  { opacity: 1; transform: scale(1) rotate(0); }
      78%  { opacity: 1; transform: scale(1) rotate(0); }
      100% { opacity: 0; transform: scale(1.15) rotate(3deg); }
    }
    #tvm-goal-flash .tvm-gl {
      width: clamp(104px, 21vmin, 240px); height: auto;
      margin: calc(clamp(104px, 21vmin, 240px) / -2 - 4vmin) 0 0 calc(clamp(104px, 21vmin, 240px) / -2);
    }
    /* El halo del escudo: un degradé detrás, en vez de dos drop-shadow que se
       difuminaban de cero en cada gol. Se mueve con la misma animación. */
    #tvm-goal-flash .tvm-gg {
      width: clamp(190px, 38vmin, 440px); height: clamp(190px, 38vmin, 440px);
      margin: calc(clamp(190px, 38vmin, 440px) / -2 - 4vmin) 0 0 calc(clamp(190px, 38vmin, 440px) / -2);
      border-radius: 50%;
      background: radial-gradient(closest-side, rgb(208 184 120 / 55%) 0%, rgb(208 184 120 / 30%) 38%, rgb(32 56 96 / 55%) 62%, rgb(32 56 96 / 0%) 100%);
    }
    #tvm-goal-flash.is-on .tvm-gl, #tvm-goal-flash.is-on .tvm-gg { animation: tvmGoalLogo 1.1s cubic-bezier(.2,.75,.25,1) both; }
    @keyframes tvmGoalText {
      0%   { opacity: 0; transform: translate(-50%, 30%) scale(.7, .7); }
      11%  { opacity: 1; transform: translate(-50%, 0) scale(1.08); }
      18%  { opacity: 1; transform: translate(-50%, 0) scale(1); }
      84%  { opacity: 1; transform: translate(-50%, 0) scale(1); }
      100% { opacity: 0; transform: translate(-50%, -20%) scale(1); }
    }
    #tvm-goal-flash .tvm-gt {
      margin-top: 12vmin;
      font: 900 clamp(32px, 9vmin, 92px)/1 Impact, "Arial Black", sans-serif;
      letter-spacing: .1em; white-space: nowrap;
      color: #e9d49a; -webkit-text-stroke: 2px #0c1630; paint-order: stroke fill;
      text-shadow: 0 4px 0 #0c1630;
      transform: translate(-50%, 0);
    }
    #tvm-goal-flash.is-on .tvm-gt { animation: tvmGoalText 2.2s cubic-bezier(.2,.75,.25,1) both; }
    /* Goleador y asistidor, debajo del GOL. */
    #tvm-goal-flash .tvm-gn {
      margin-top: calc(12vmin + clamp(32px, 9vmin, 92px) + 1.6vmin);
      display: flex; flex-direction: column; align-items: center; gap: .6vmin;
      white-space: nowrap; transform: translate(-50%, 0);
      font-family: "Arial Black", Arial, sans-serif; text-align: center;
    }
    #tvm-goal-flash .tvm-gn > span:first-child {
      font-size: clamp(18px, 4.4vmin, 44px); font-weight: 900; letter-spacing: .06em;
      text-transform: uppercase; color: #f4f0df;
      -webkit-text-stroke: 1.5px #0c1630; paint-order: stroke fill;
      text-shadow: 0 3px 0 #0c1630;
    }
    #tvm-goal-flash .tvm-gn > span:last-child {
      font-size: clamp(12px, 2.5vmin, 24px); font-weight: 700; letter-spacing: .08em;
      color: #d0b878; text-shadow: 0 2px 0 #0c1630;
    }
    #tvm-goal-flash.is-on .tvm-gn { animation: tvmGoalText 2.2s cubic-bezier(.2,.75,.25,1) .08s both; }
    @keyframes tvmGoalSpark {
      0%   { opacity: 0; transform: translate(-50%, -50%) rotate(var(--rot)) scale(.4); }
      12%  { opacity: 1; }
      100% { opacity: 0; transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) rotate(calc(var(--rot) + 150deg)) scale(1); }
    }
    #tvm-goal-flash .tvm-gp { width: 1vmin; height: 2.4vmin; border-radius: 2px; }
    #tvm-goal-flash.is-on .tvm-gp { animation: tvmGoalSpark .95s cubic-bezier(.1,.7,.3,1) both; }
  `;
  doc.head.append(style);
}

/*
 * Efectos chicos de personalización (borde de gol y chispas al entrar un
 * compañero). Un estilo por documento, nodos que se borran solos y sólo
 * `opacity` / `transform`: nada corre entre un efecto y el siguiente.
 */
function ensureFx2Style(doc) {
  if (!doc || !doc.head || doc.getElementById('tvm-fx2')) return;
  const st = doc.createElement('style');
  st.id = 'tvm-fx2';
  st.textContent = `
    #tvm-goal-edge { position: fixed; inset: 0; z-index: 2147482990; pointer-events: none; opacity: 0;
      /* Degradés y no una sombra difuminada: la sombra de pantalla completa se
         rasterizaba justo en el cuadro del gol (el tirón). Se ve igual. */
      background:
        linear-gradient(90deg, var(--tvm-edge, #d0b878), transparent 9vmin, transparent calc(100% - 9vmin), var(--tvm-edge, #d0b878)),
        linear-gradient(180deg, var(--tvm-edge, #d0b878), transparent 9vmin, transparent calc(100% - 9vmin), var(--tvm-edge, #d0b878));
      background-blend-mode: normal; }
    #tvm-goal-edge.is-on { animation: tvmEdge 1.3s ease-out both; }
    @keyframes tvmEdge { 0% { opacity: 0; } 14% { opacity: .95; } 100% { opacity: 0; } }
    .tvm-spk { position: relative; display: inline-block; width: 0; height: 0; overflow: visible; pointer-events: none; vertical-align: middle; }
    .tvm-spk b { position: absolute; left: 0; top: 0; font: 700 11px/1 system-ui, sans-serif; color: #f6df98;
      text-shadow: 0 0 6px #d0b878; opacity: 0; animation: tvmSpk 1.3s ease-out var(--w) both; }
    @keyframes tvmSpk { 0% { opacity: 0; transform: translate(0, 4px) scale(.4); }
      30% { opacity: 1; } 100% { opacity: 0; transform: translate(var(--x), var(--y)) scale(1.1) rotate(80deg); } }
    .tvm-spk-name { animation: tvmSpkName 1.4s ease-out both; }
    @keyframes tvmSpkName { 0%, 100% { opacity: 1; } 25% { opacity: .55; } 50% { opacity: 1; } 75% { opacity: .7; } }`;
  doc.head.append(st);
}

/** Pulso en el borde de la pantalla con el color del equipo que anotó. */
function goalEdgeFx(doc) {
  const ap = state.config.appearance;
  if (ap.goalEdge === false || !ap.animations) return;
  ensureFx2Style(doc);
  let el = doc.getElementById('tvm-goal-edge');
  if (!el) {
    el = doc.createElement('div');
    el.id = 'tvm-goal-edge';
    el.setAttribute('aria-hidden', 'true');
    doc.body.append(el);
  }
  const fresh = Date.now() - lastGoal.at < 1500;
  const color = fresh && lastGoal.team === 'Red' ? '#e56e56' : fresh && lastGoal.team === 'Blue' ? '#5689e5' : '#d0b878';
  el.style.setProperty('--tvm-edge', color);
  restartFx(el, 'is-on');
  // Al terminar se saca la clase: así vuelve a display:none y no queda una capa
  // transparente de pantalla entera encima de la cancha hasta el próximo gol.
  el.addEventListener('animationend', () => el.classList.remove('is-on'), { once: true });
}

/*
 * Reinicia una animación CSS sin forzar un recálculo de diseño.
 *
 * El truco de siempre (`void el.offsetWidth` entre sacar y poner la clase)
 * obliga al navegador a maquetar TODO el documento en ese instante. En el gol se
 * hacía tres veces seguidas (borde, sacudón, destello), justo en el cuadro más
 * cargado. Sacando la clase y poniéndola en el cuadro siguiente pasa lo mismo
 * sin maquetar a la fuerza.
 */
function restartFx(el, cls) {
  if (!el) return;
  if (!el.classList.contains(cls)) { el.classList.add(cls); return; }
  el.classList.remove(cls);
  const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
  win.requestAnimationFrame(() => el.classList.add(cls));
}

/*
 * Chispas cuando entra a la sala alguien del plantel (verificado por clave).
 * Los que ya estaban al entrar vos NO brillan: los primeros 3,5 s sólo se anotan.
 */
const sparkleSeen = new Set();
let sparkleSeedAt = 0;

function sparkleJoiners(doc, rows) {
  const ap = state.config.appearance;
  const me = myNick();
  const now = [];
  for (const row of rows) {
    const name = row.querySelector('[data-hook="name"]');
    if (!name) continue;
    const nick = (name.textContent || '').trim();
    const peer = nick && nick !== me ? peers.get(nick) : null;
    if (peer && peer.name && !peer.soc) now.push([nick, name]);
  }
  if (!rows.length) { sparkleSeen.clear(); sparkleSeedAt = 0; return; }
  if (!sparkleSeedAt) sparkleSeedAt = Date.now();
  const seeding = Date.now() - sparkleSeedAt < 3500;
  const current = new Set(now.map((x) => x[0]));
  for (const [nick, name] of now) {
    if (sparkleSeen.has(nick)) continue;
    sparkleSeen.add(nick);
    if (seeding || ap.joinSparkle === false || !ap.animations) continue;
    ensureFx2Style(doc);
    const spk = doc.createElement('span');
    spk.className = 'tvm-spk';
    for (let i = 0; i < 5; i++) {
      const b = doc.createElement('b');
      b.textContent = i % 2 ? '✦' : '✧';
      b.style.setProperty('--x', `${Math.round((Math.random() - 0.3) * 46)}px`);
      b.style.setProperty('--y', `${Math.round(-8 - Math.random() * 18)}px`);
      b.style.setProperty('--w', `${(i * 0.09).toFixed(2)}s`);
      spk.append(b);
    }
    name.after(spk);
    name.classList.add('tvm-spk-name');
    setTimeout(() => { spk.remove(); name.classList.remove('tvm-spk-name'); }, 1700);
  }
  for (const nick of [...sparkleSeen]) if (!current.has(nick)) sparkleSeen.delete(nick);
}

/**
 * Festejo de gol (club-goal.js), con los colores del club.
 *
 * Si convirtió alguien del plantel que usa la app (verificado por clave, o yo
 * mismo con el club activo) va la versión completa; con cualquier otro, una
 * corta. Devuelve true si lo dibujó.
 *
 * El autor puede llegar unos cientos de ms después del gol (por el marcador del
 * DOM): `upgradeGoalFx` cambia la versión corta por la completa si resulta que
 * era del club.
 */
const goalFxTally = { at: 0, by: new Map() };
const goalFxLast = { at: 0, mode: 'lite' };

function isClubScorer(nick) {
  const n = String(nick || '').trim();
  if (!n) return false;
  const peer = peers.get(n);
  const me = myNick();
  return !!((peer && peer.name && !peer.soc) || (selfClub && selfClub.name && !selfClub.soc && me && n === me));
}

function isSocioScorer(nick) {
  const n = String(nick || '').trim();
  if (!n) return false;
  const peer = peers.get(n);
  const me = myNick();
  return !!((peer && peer.name && peer.soc) || (selfClub && selfClub.name && selfClub.soc && me && n === me));
}

/** 'club' (plantel), 'socio' o 'lite' (cualquier otro, o gol en contra). */
function goalFxMode() {
  const cfg = state.config.pitch || {};
  const fresh = Date.now() - goalNames.at < 2500;
  if (cfg.goalClub === false || !fresh || goalNames.own) return 'lite';
  if (isClubScorer(goalNames.scorer)) return 'club';
  if (isSocioScorer(goalNames.scorer)) return 'socio';
  return 'lite';
}

function playGoalFx(doc, mode) {
  const club = mode === 'club';
  const cfg = state.config.pitch || {};
  const scorer = Date.now() - goalNames.at < 2500 ? goalNames.scorer : null;
  const who = String(scorer || '').trim().toLowerCase();
  const now = Date.now();
  if (now - goalFxTally.at > 10 * 60 * 1000) goalFxTally.by.clear();
  let count = 1;
  if (club && who && !goalNames.own) {
    count = (goalFxTally.by.get(who) || 0) + 1;
    goalFxTally.by.set(who, count);
    goalFxTally.at = now;
  }
  goalFxLast.at = now;
  goalFxLast.mode = mode;
  return clubGoal.play(doc, {
    mode,
    team: Date.now() - lastGoal.at < 2500 ? lastGoal.team : '',
    name: scorer || '',
    assist: goalNames.assist || '',
    own: !!goalNames.own,
    count,
    crest: club ? assetUrl('crest') : ''
  });
}

function goalCelebration(team) {
  const cfg = state.config.pitch || {};
  if (!cfg.goalFlash) return false;
  if (state.config.appearance && state.config.appearance.animations === false) return false;
  const doc = gameDocument();
  if (!doc || !doc.body) return false;
  return playGoalFx(doc, goalFxMode());
}

/** Llegó el autor tarde: si era del club, se pasa de la versión corta a la completa. */
function upgradeGoalFx() {
  const cfg = state.config.pitch || {};
  if (!cfg.goalFlash || cfg.goalClub === false) return;
  if (state.config.appearance && state.config.appearance.animations === false) return;
  if (goalFxLast.mode !== 'lite' || !goalFxLast.at || Date.now() - goalFxLast.at > 1800) return;
  const mode = goalFxMode();
  if (mode === 'lite') return;
  const doc = gameDocument();
  if (doc && doc.body) playGoalFx(doc, mode);
}

function goalImpact(skipFlash) {
  const cfg = state.config.pitch;
  if (!cfg) return;
  // El interruptor global de animaciones manda: si el jugador las apagó, es
  // porque quiere que nada se mueva, y esto es lo primero que sobra.
  if (!state.config.appearance.animations) return;
  {
    const d0 = gameDocument();
    if (d0 && d0.body) safe(goalEdgeFx, d0);
  }
  if (!cfg.goalFlash && !cfg.goalShake) return;

  const doc = gameDocument();
  if (!doc || !doc.body) return;
  ensurePitchFxStyle(doc);

  if (cfg.goalShake && pitchCanvas && pitchCanvas.isConnected) {
    // Se saca y se vuelve a poner para que reinicie: dos goles seguidos con la
    // clase ya puesta no vuelven a animar nada.
    restartFx(pitchCanvas, 'tvm-shake');
    setTimeout(() => {
      if (pitchCanvas) pitchCanvas.classList.remove('tvm-shake');
    }, 460);
  }

  if (cfg.goalFlash && !skipFlash) {
    if (!flashEl || !flashEl.isConnected) buildGoalFlash(doc);
    restartFx(flashEl, 'is-on');
    paintGoalNames();
    setTimeout(() => {
      if (flashEl) flashEl.classList.remove('is-on');
    }, 2400);
  }
}

/** El destello de gol: se arma una vez (y de antemano, ver `warmGoalFx`). */
function buildGoalFlash(doc) {
  ensurePitchFxStyle(doc);
  flashEl = doc.createElement('div');
  flashEl.id = 'tvm-goal-flash';
  flashEl.setAttribute('aria-hidden', 'true');
  const add = (cls, tag = 'div') => {
    const el = doc.createElement(tag);
    el.className = cls;
    flashEl.append(el);
    return el;
  };
  add('tvm-gv');
  add('tvm-gr');
  add('tvm-gr');
  // Chispas: se reparten una sola vez y salen en abanico cada gol.
  const palette = ['#d0b878', '#f4f0df', '#3a5a9a', '#e9d49a'];
  const n = 18;
  for (let i = 0; i < n; i++) {
    const spark = add('tvm-gp');
    const angle = (i / n) * Math.PI * 2 + (i % 2 ? 0.12 : -0.12);
    const dist = 20 + (i % 3) * 7;
    spark.style.background = palette[i % palette.length];
    spark.style.setProperty('--dx', `${(Math.cos(angle) * dist).toFixed(1)}vmin`);
    spark.style.setProperty('--dy', `${(Math.sin(angle) * dist).toFixed(1)}vmin`);
    spark.style.setProperty('--rot', `${Math.round(angle * 57.3)}deg`);
  }
  add('tvm-gg');
  const crest = add('tvm-gl', 'img');
  crest.alt = '';
  crest.src = assetUrl('crest');
  const text = add('tvm-gt');
  text.textContent = 'GOL';
  const names = add('tvm-gn');
  names.append(doc.createElement('span'), doc.createElement('span'));
  names.style.display = 'none';
  doc.body.append(flashEl);
}

/*
 * Todo lo del gol queda listo al entrar a la sala, no en el primer gol: los
 * estilos, el destello con sus 25 piezas, el borde y las FUENTES. La primera vez
 * que se usa una fuente (Impact, Bahnschrift…) Windows la busca y la carga, y
 * eso caía justo en el cuadro del gol o la primera vez que aparecía el marcador
 * en la cancha.
 */
let goalFxWarmDoc = null;
function warmGoalFx(doc) {
  if (!doc || !doc.body || goalFxWarmDoc === doc) return;
  goalFxWarmDoc = doc;
  ensurePitchFxStyle(doc);
  ensureFx2Style(doc);
  if (!flashEl || !flashEl.isConnected) buildGoalFlash(doc);
  if (!doc.getElementById('tvm-goal-edge')) {
    const el = doc.createElement('div');
    el.id = 'tvm-goal-edge';
    el.setAttribute('aria-hidden', 'true');
    doc.body.append(el);
  }
  try {
    const fams = ['Impact', '"Arial Black"', '"Bahnschrift"', '"Segoe UI Black"', '"Segoe UI"', '"Arial Narrow"', '"Consolas"', '"Georgia"', '"Arial Rounded MT Bold"', '"Trebuchet MS"'];
    const cv = doc.createElement('canvas');
    const c2 = cv.getContext('2d');
    for (const f of fams) for (const w of ['700', '800', '900']) { c2.font = `${w} 48px ${f}, sans-serif`; c2.measureText('GOL 0123456789'); }
    const probe = doc.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;white-space:nowrap;contain:strict;width:1px;height:1px;overflow:hidden';
    probe.innerHTML = fams.map((f) => `<span style="font:900 20px ${f.replace(/"/g, "'")},sans-serif">GOL DOBLETE 0123456789</span>`).join('');
    doc.body.append(probe);
    setTimeout(() => probe.remove(), 4000);
  } catch (e) { /* sin precalentado de fuentes */ }
}

/** Se avisa una sola vez por documento, y sólo si de verdad hacía falta. */
let warnedNoPatch = false;

/**
 * Si el parche no entró, el resumen no puede existir: hay que decirlo en vez de
 * dejar un panel vacío para siempre. Se mira al entrar a la cancha, que es
 * cuando el bundle seguro ya cargó.
 */
function checkTrackingPatch(doc) {
  const view = doc && doc.defaultView;
  if (!view || warnedNoPatch) return;
  const fields = view.__tvmF;
  if (fields && fields.game && fields.players) return;
  warnedNoPatch = true;
  log('warn', 'el parche del juego no entró: los goles quedan sin autor', 'juego');
}

/**
 * Una vez por cuadro dibujado, con la sala en la mano.
 *
 * Corre en el hilo del juego y en el camino crítico del dibujo, así que no hace
 * nada que asigne memoria: recorre los jugadores, mide distancias y sale.
 */
/** Cada cuánto, como mínimo, se miden las estadísticas del partido (ms). */
const TRACK_MIN_MS = 8;

function onGameTick(view, room) {
  if (!room) return;

  let f = tracker.fields;
  if (!f) {
    f = view.__tvmF;
    if (!f || !f.game || !f.players) return;
    tracker.fields = f;
  }

  if (room !== tracker.room) {
    tracker.room = room;
    /*
     * Esto ya NO hace sonar nada: es sólo para las estadísticas, o sea para
     * saber quién tocó la pelota y poder darle el gol o la asistencia. El
     * sonido va por otro lado (ver `installTracking`), enganchado adentro del
     * juego, porque desde acá afuera no hay forma de distinguir una patada de
     * verdad de una que la extrapolación simuló y después deshizo.
     */
    // Con la sala real enganchada, esta copia no anota nada: sus patadas son
    // predicciones (ver «Los toques, sobre la simulación de verdad»).
    installKickHook(room, f, (player) => {
      if (!realActive()) recordTouch(tracker, f, player);
    });
  }

  /*
   * El nombre de la sala, del motor y no del DOM.
   *
   * Va ACÁ ARRIBA a propósito: unas líneas más abajo esto se vuelve si no hay
   * partido en curso, y el nombre hace falta igual —en la sala esperando es
   * justamente cuando la presencia y los escudos de la lista tienen que estar
   * puestos—. Ver ROOM_NAME_SITE en game-patch.js para por qué el DOM no sirve.
   *
   * Se compara contra la última que se vio y no se llama a `sendRoomName` de
   * una: esto corre en cada cuadro dibujado y esa función recorta la cadena
   * antes de comparar, o sea que estaría reservando memoria doscientas veces
   * por segundo para llegar siempre a la misma conclusión.
   */
  if (f.roomName) {
    const name = room[f.roomName];
    if (typeof name === 'string' && name !== engineRoomName) {
      engineRoomName = name;
      if (name) safe(sendRoomName, name);
    }
  }

  const match = room[f.game];
  if (!match && minimap.el && !minimap.el.hidden) minimap.el.hidden = true;
  if (!match) {
    // Se terminó. El resumen NO se vacía acá: al terminar un partido se quiere
    // poder mirarlo. Se vacía cuando arranca el siguiente.
    if (tracker.match) {
      tracker.match = null;
      closeMatch(f, room);
    }
    return;
  }

  if (match !== tracker.match) {
    // Un partido nuevo cierra el anterior. Hace falta además del caso de arriba:
    // entre dos partidos seguidos el hueco puede durar un solo cuadro y caer
    // entero entre dos dibujados, y entonces el final no se ve pasar. Es lo
    // normal en las salas con bot (paran y arrancan en el mismo instante): antes
    // este camino cerraba el partido SIN el resumen, y el resumen no salía nunca.
    if (tracker.match) closeMatch(f, room, true);
    resetTracker();
    tracker.match = match;
    safe(summaryReset);
    ipcRenderer.send('game:match-start');
  }

  // Cuánto va el partido, del reloj del motor (el del HUD ya no está cuando el
  // partido terminó, y el resumen lo necesita justo ahí).
  if (f.clock) { const c = Number(match[f.clock]); if (Number.isFinite(c)) msum.sec = c; }

  // El reloj de partido. El tope de 100 ms tapa los saltos de un alt-tab o de
  // un salto en la barra de tiempo del replay.
  const now = Date.now();
  /*
   * Como mucho ~125 veces por segundo, no en cada cuadro dibujado.
   *
   * La física de HaxBall avanza 60 veces por segundo: con 600-900 FPS esto
   * medía distancias, posesión y contactos diez veces por cada paso real del
   * juego, y con sala llena eso es recorrer a todos los jugadores miles de
   * veces por segundo en el mismo hilo que dibuja. A 125 Hz se ve cada paso de
   * física (hasta dos veces) y el resto del tiempo queda para dibujar. En una
   * grabación acelerada se muestrea más seguido, en proporción.
   */
  if (tracker.lastAt && now - tracker.lastAt < TRACK_MIN_MS / Math.max(1, replaySpeed(view))) return;
  syncClubKit(f, room, now);
  let advanced = 0;
  if (tracker.lastAt) {
    const elapsed = Math.min(now - tracker.lastAt, 100);
    advanced = elapsed * replaySpeed(view);
    tracker.clock += advanced;
  }
  tracker.lastAt = now;

  /*
   * Va SIEMPRE, aunque el resultado no se use: es lo que mantiene al día por
   * dónde venía la pelota. Salteándolo en los cuadros callados, la comparación
   * del cuadro siguiente arrancaría de una velocidad vieja.
   */
  // El resultado ya no decide el autor (ver abajo): se la llama por su efecto,
  // que es mantener al día por dónde y a qué velocidad venía la pelota.
  ballWasHit(tracker, f, match, advanced);

  // La ficha del partido: posesión y distancia se cobran por cuadro.
  cardTick(tracker.card, f, room, advanced);
  // Con «Lado fijo» el juego espeja la cancha (cache incluido): los textos de
  // los alrededores se rehacen al revés cuando cambia. Es una comparación.
  if (tracker.clock - possAt >= 1000 || tracker.clock < possAt) { possAt = tracker.clock; safe(paintPossession, view.document, tracker.card); }
  if (minimap.on) safe(minimapTick, f, room, match);

  /*
   * La posición se lee acá y NO de `tracker.ball`, que es la memoria interna
   * del detector de golpes.
   *
   * Estaban acoplados y no tenían por qué: `ballWasHit` tiene salidas tempranas
   * —sin pelota en el mundo, o un cuadro sin tiempo transcurrido— y en algunas
   * no llega a marcar su bandera `seen`. Cuando eso pasaba, la estela y el mapa
   * dejaban de recibir muestras en silencio, para siempre, aunque la pelota
   * estuviera ahí a la vista. Ahora lo único que necesitan es que haya pelota.
   */
  const pelota = ballPos(f, match);
  if (pelota) {
    liveBall.x = pelota.x;
    liveBall.y = pelota.y;
    liveBall.t = performance.now();
    /* La estela se muestrea sólo donde se puede dibujar, que es en una
       grabación: en un partido en vivo el buffer no lo mira nadie. */
    if (onReplay()) recordTrail(pelota.x, pelota.y, tracker.clock);
    /* El mapa, en cambio, se acumula SIEMPRE —en vivo y en grabaciones— porque
       de acá sale el del resumen del partido. Lo que decide la vista es si
       además se lo dibuja sobre la cancha, que es cosa aparte. */
    recordHeat(pelota.x, pelota.y);
  }

  if (tracker.clock < tracker.quietUntil) return;

  // Los toques los cuenta la sala real, cuadro de física por cuadro de física.
  // Lo de abajo queda para cuando el bundle no la publicó.
  if (realActive()) return;

  /*
   * ═══ Rozarla es tocarla ═══
   *
   * Acá había una guarda de más: sólo se buscaba autor si la pelota había
   * CAMBIADO de rumbo o acelerado. Y eso deja afuera media docena de toques
   * reales — la roza que la desvía un pelo, la que te pega yendo, la que
   * frenás con el cuerpo. Todos son toques, y en un gol el que la rozó último
   * es el autor tanto como el que la reventó.
   *
   * La guarda no hace falta porque `nearestToucher` no mide cercanía sino
   * CONTACTO: exige que la distancia entre centros sea menor que la suma de
   * los radios más una holgura chica. Pasar cerca no entra; tocarla, sí.
   *
   * Y llevar la pelota pegada tampoco inunda la lista: `recordTouch` junta los
   * cuadros seguidos del mismo jugador en un solo toque (ver TOUCH_REPEAT_MS).
   *
   * `ballWasHit` se sigue llamando en todos los cuadros: es lo que mantiene
   * al día la velocidad de la pelota, de la que va a salir la velocidad del
   * remate. Lo que ya no hace es decidir quién la tocó.
   */
  const closest = nearestToucher(f, room, match);
  if (!closest) return;
  /*
   * Se anota el toque, pero acá NO suena nada.
   *
   * Este camino es el de la pelota tocada sin patear: un rebote, un empujón,
   * la que te pega yendo. Para el gol y la asistencia eso cuenta —el último que
   * la tocó es el autor, la haya pateado o no— pero para el oído no: el sonido
   * es el de la patada. Sonar acá lo disparaba al llevar la pelota pegada, y
   * también al falsear, porque con la extrapolación este camino ve contactos
   * que nunca pasaron. El sonido sale de `installKickHook` y de ningún otro
   * lado.
   */
  recordTouch(tracker, f, closest);
}

/**
 * Engancha el aviso de patada de la sala.
 *
 * El motor llama a este enganche cada vez que alguien le llega a la pelota con
 * la tecla apretada — lo usa para hacer sonar la patada (ver KICK_SITE en
 * `game-patch.js`). Es la única fuente exacta de "este jugador tocó la pelota":
 * pasa adentro de la física, o sea sesenta veces por segundo, y no depende de
 * qué se llegó a dibujar.
 *
 * Se ENVUELVE y no se pisa: si lo reemplazáramos, el juego se quedaría sin el
 * sonido de la patada. Y se marca la función propia para no envolverla dos veces
 * si la sala vuelve a pasar por acá.
 */
function installKickHook(room, f, onKick) {
  if (!f.kick) return false;
  const current = room[f.kick];
  if (current && current.__tvm) return true;

  const wrapped = function (player) {
    try {
      if (player) onKick(player);
    } catch { /* un toque perdido no puede tirar abajo la física */ }
    // Siempre se llama al original: es el que decide si suena el aviso de
    // fábrica o el del jugador, y esa decisión ahora vive adentro del juego.
    if (current) return current.apply(this, arguments);
  };
  wrapped.__tvm = true;
  room[f.kick] = wrapped;
  return true;
}

/**
 * El jugador que está tocando la pelota en este cuadro, o null.
 *
 * El más cerca gana: en un amontonamiento tocan varios y el que empuja es el que
 * está pegado. Sirve igual para la partida en vivo que para una grabación que se
 * simula sin dibujar, así que no toca ningún estado: recibe todo por parámetro.
 */
function nearestToucher(f, room, match) {
  const world = match[f.world];
  const discs = world && world[f.discs];
  const ball = discs && discs[0];
  const ballAt = ball && ball[f.pos];
  if (!ballAt) return null;
  const ballRadius = (f.radius && ball[f.radius]) || DEFAULT_BALL_RADIUS;

  const players = room[f.players];
  if (!players || !players.length) return null;

  let closest = null;
  let closestGap = Infinity;

  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const disc = player && player[f.disc];
    const at = disc && disc[f.pos];
    if (!at) continue; // espectador: no tiene disco en la cancha

    const dx = at.x - ballAt.x;
    const dy = at.y - ballAt.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const reach = ((f.radius && disc[f.radius]) || DEFAULT_PLAYER_RADIUS) + ballRadius + TOUCH_SLACK;
    if (distance > reach) continue;

    const gap = distance - reach;
    if (gap < closestGap) {
      closestGap = gap;
      closest = player;
    }
  }

  return closest;
}

/**
 * El nombre del jugador y el IDENTIFICADOR de su equipo.
 *
 * El equipo no se devuelve tal como lo guarda el juego: se pasa por
 * `canonicalTeam()`. Lo que el juego guarda es el nombre para mostrar (`fa.D`),
 * y desde que el cliente traduce HaxBall ese nombre es «Rojo» y no «Red».
 * Todo lo de acá abajo compara equipos —el gol en contra, la asistencia— y
 * comparaba contra 'Red' y 'Blue' escritos a mano: con el juego en español la
 * comparación fallaba SIEMPRE y cada gol salía marcado como en contra.
 *
 * El identificador es interno y no se muestra nunca: la interfaz lo traduce por
 * su cuenta (`stats.red` / `stats.blue`).
 */
function whoIs(f, player) {
  const name = f.name ? String(player[f.name] || '').trim() : '';
  const raw = f.name && player[f.team] ? String(player[f.team][f.name] || '') : '';
  return { name, team: canonicalTeam(raw) };
}

/**
 * Anota un toque en una lista de toques. `into` es el tracker de la partida en
 * vivo o el del análisis de una grabación: los dos llevan `clock` y `touches`.
 */
function recordTouch(into, f, player) {
  const { name, team } = whoIs(f, player);
  if (!name) return null;

  const list = into.touches;
  const last = list[list.length - 1];
  // Pegado a la pelota se dispara en cada cuadro: mientras siga siendo el
  // mismo, es el mismo toque y sólo se le corre la hora.
  if (last && last.name === name && into.clock - last.at < TOUCH_REPEAT_MS) {
    last.at = into.clock;
    return null;
  }

  list.push({ name, team, at: into.clock });
  if (list.length > 8) list.shift();

  /* La ficha sólo se entera de los toques NUEVOS —acá abajo del filtro de
     repetición— que es lo que hace que un pase sea un pase y no doscientos
     por llevar la pelota pegada. `into.card` no existe en el tracker del
     análisis de grabaciones, y por eso se pregunta. */
  if (into.card) {
    cardTouch(into.card, name, team);
    /* El remate: la velocidad que lleva la pelota justo después de que la
       tocó. En unidades de cancha por milisegundo, se pasa a km/h al
       armar la ficha. El rastreador de la sala real no trae `ball`: ése mide
       el remate cuadro a cuadro DESPUÉS del toque (ver `onRealStep`), que es
       cuando la pelota ya salió con la velocidad nueva. */
    if (into.ball) noteShotSpeed(into.card, name, team, into.ball.vx, into.ball.vy);
  }

  return { name, team };
}

/** El remate más fuerte de cada uno, en km/h. `vx`/`vy` en unidades por ms. */
function noteShotSpeed(card, name, team, vx, vy) {
  const v = Math.sqrt(vx * vx + vy * vy);
  const e = cardEntry(card, name, team);
  const kmh = v * 1000 / 8.4 * 3.6;
  if (kmh > e.topShot && kmh < 400) e.topShot = kmh;
}

/* ── Los toques, sobre la simulación de verdad ─────────────────────────── *
 *
 * Lo que llega a `__tvmTick` NO es la sala: es la copia que se dibuja. El
 * juego la arma en cada cuadro clonando el estado confirmado y simulándolo
 * hacia adelante hasta «ahora», para tapar el ping (ver SOUND_SITE en
 * game-patch.js). Contar toques sobre esa copia se equivocaba de tres formas,
 * y las tres terminaban en goles y asistencias mal dadas:
 *
 *   · La misma patada se volvía a simular en cada cuadro mientras seguía dentro
 *     de la predicción, y se anotaba intercalada con los contactos de otros:
 *     [arquero, delantero, arquero…]. Si la lista cerraba con el arquero, tu
 *     gol salía «en contra» de él.
 *   · La predicción supone que el rival sigue apretando lo que apretaba, así
 *     que le inventa patadas que nunca pasaron.
 *   · Una patada que el estado confirmado resolvía entre dos cuadros dibujados,
 *     sin que ninguna predicción la hubiera visto, no se anotaba nunca. Con el
 *     techo de cuadros puesto, o con la pestaña atrás a diez cuadros, casi
 *     ninguna — y el gol quedaba para el que había tocado antes.
 *
 * Ahora los toques salen de la sala real, que el bundle publica al instalarle
 * sus avisos: la patada del motor (una vez por patada confirmada), el paso de
 * física `Ct` (una vez por cuadro SIMULADO, para los toques que no son patada)
 * y el gol del motor, que cierra la jugada en el mismo cuadro en que la pelota
 * cruza la línea. El reloj cuenta cuadros de física, así que tampoco depende de
 * la velocidad de un replay ni de los FPS.
 *
 * Si el bundle no publicó la sala (HaxBall actualizado, copia vieja), nada de
 * esto se activa y se sigue contando como antes, sobre la copia.
 */

/** Un cuadro de física de HaxBall, en ms de partido: el motor corre a 60. */
const STEP_MS = 1000 / 60;

/**
 * El festejo del motor dura 150 cuadros (`this.zc = 150` al anotar) y recién
 * ahí se acomoda el saque del medio. Contando cuadros de verdad, el silencio
 * mide exactamente eso: ni el remate a la red durante el festejo cuenta como
 * pase, ni se pierde el primer toque del saque.
 */
const REAL_GOAL_GRACE_MS = 150 * STEP_MS;

/** Cuánto después de un toque se sigue midiendo la pelota para el remate. */
const SHOT_WINDOW_MS = 250;

/** Más que esto en un cuadro no es un remate: es un saque del medio o un salto del replay. */
const BALL_TELEPORT = 40;

const real = {
  /** La sala confirmada, o null: sin ella se cuenta sobre la copia dibujada. */
  room: null,
  /** Si ya tiene colgado el paso de física. Sin eso no hay reloj. */
  stepping: false,
  /** La partida que se está siguiendo; una distinta es un partido nuevo. */
  match: null,
  clock: 0,
  touches: [],
  quietUntil: 0,
  /** Dónde estaba la pelota al empezar el cuadro anterior. */
  ballX: 0,
  ballY: 0,
  ballSeen: false,
  /** A quién se le está midiendo el remate, y hasta cuándo. */
  shot: null,
  /** La ficha es una sola, la del partido: la que maneja `tracker`. */
  get card() { return tracker.card; }
};

function realActive() {
  return !!(real.room && real.stepping);
}

function resetRealTouches() {
  real.match = null;
  real.clock = 0;
  real.touches = [];
  real.quietUntil = 0;
  real.ballSeen = false;
  real.shot = null;
}

/** Se suelta la sala: lo que queda es el conteo de antes, sobre la copia. */
function dropRealRoom() {
  real.room = null;
  real.stepping = false;
  resetRealTouches();
}

/**
 * Engancha el paso de física a la sala real. Idempotente: el reproductor de
 * replays vuelve a instalar los avisos cada vez que se salta en la barra de
 * tiempo, y la sala es la misma.
 */
function adoptRealRoom(view, room) {
  if (!room || typeof room !== 'object') return;
  if (room !== real.room) {
    real.room = room;
    real.stepping = false;
  }
  /*
   * Sala nueva, o la misma otra vez. Lo segundo sólo pasa en un replay, al
   * terminar un salto en la barra de tiempo (`Fq` → `Gi`): lo de antes del
   * salto no tiene nada que ver con lo de después, y un toque de otro minuto no
   * puede terminar siendo la asistencia del gol que sigue.
   */
  resetRealTouches();

  const f = view.__tvmF;
  // Sin el nombre del paso no hay reloj de cuadros: se sigue como antes.
  if (!f || !f.step || !f.game || !f.players) return;

  const current = room[f.step];
  if (current && current.__tvm) {
    real.stepping = true;
    return;
  }

  /*
   * Guarda propia, igual que el tick: esto corre adentro de la física, sesenta
   * veces por segundo. Al primer error se suelta la sala y se vuelve al conteo
   * de antes, en vez de mandar un log por cuadro.
   */
  const step = function () {
    if (real.room === room && real.stepping) {
      try {
        onRealStep(view, room);
      } catch (err) {
        dropRealRoom();
        log('error', `el conteo de toques se apagó: ${err && err.message ? err.message : err}`, 'juego');
      }
    }
    // Si alguien más lo usaba (el juego web no), se le sigue llamando.
    if (typeof current === 'function') return current.apply(this, arguments);
  };
  step.__tvm = true;
  room[f.step] = step;
  real.stepping = true;
}

/**
 * Un cuadro de física de la sala real, ANTES de patadas y movimiento: las
 * posiciones son las del final del cuadro anterior, con los choques ya
 * resueltos. Dos discos que chocaron quedan exactamente tocándose, que es lo
 * que mide `nearestToucher`.
 */
/* ------------------------------------------------------------------ *
 * La posesión en el marcador
 * ------------------------------------------------------------------ *
 * Sale de la ficha que ya se llevaba y se repinta una vez por segundo: no
 * dibuja nada por cuadro ni toca el juego.
 * ------------------------------------------------------------------ */
let possAt = 0;
const pitchOpt = (k) => (state.config.pitch || {})[k] !== false;

/** La línea de posesión en el borde de abajo del marcador. */
function paintPossession(doc, card) {
  if (!doc) return;
  let el = doc.getElementById('tvm-poss');
  const on = pitchOpt('possessionBar') && card && card.total > 3000;
  const bar = doc.querySelector('.game-state-view .bar');
  if (!on || !bar) { if (el) el.hidden = true; return; }
  if (!el || el.parentNode !== bar) {
    if (el) el.remove();
    el = doc.createElement('div');
    el.id = 'tvm-poss';
    el.innerHTML = '<i class="r"></i><i class="b"></i>';
    bar.append(el);
  }
  const t = card.teamMs.Red + card.teamMs.Blue;
  if (!(t > 0)) { el.hidden = true; return; }
  const red = Math.round((card.teamMs.Red / t) * 100);
  el.hidden = false;
  if (el.dataset.red !== String(red)) {
    el.dataset.red = String(red);
    el.firstChild.style.flexGrow = String(red);
    el.lastChild.style.flexGrow = String(100 - red);
    el.title = `Posesión ${red}% - ${100 - red}%`;
  }
}

function onRealStep(view, room) {
  const f = tracker.fields || view.__tvmF;
  if (!f || !f.game || !f.players) return;

  const match = room[f.game];
  if (!match) {
    real.match = null;
    return;
  }
  if (match !== real.match) {
    resetRealTouches();
    real.match = match;
  }
  real.clock += STEP_MS;

  const at = ballPos(f, match);
  if (at) {
    if (real.ballSeen && real.shot && real.clock <= real.shot.until) {
      const dx = at.x - real.ballX;
      const dy = at.y - real.ballY;
      if (Math.abs(dx) < BALL_TELEPORT && Math.abs(dy) < BALL_TELEPORT) {
        noteShotSpeed(tracker.card, real.shot.name, real.shot.team, dx / STEP_MS, dy / STEP_MS);
      }
    }
    real.ballX = at.x;
    real.ballY = at.y;
    real.ballSeen = true;
  }

  if (real.clock < real.quietUntil) return;
  const who = nearestToucher(f, room, match);
  if (who) realTouch(f, who);
}

/** Anota un toque confirmado y abre la ventana del remate. */
function realTouch(f, player) {
  recordTouch(real, f, player);
  // La ventana se renueva aunque el toque se haya juntado con el anterior:
  // conducir y rematar es el mismo toque, y lo que importa es el remate.
  const { name, team } = whoIs(f, player);
  if (name) real.shot = { name, team, until: real.clock + SHOT_WINDOW_MS };
}

/** La patada que cantó el motor, sobre la sala real. */
function realKick(view, player) {
  const f = tracker.fields || view.__tvmF;
  if (!f || !f.name) return;
  // El festejo: patear la pelota a la red después del gol no es un pase.
  if (real.clock < real.quietUntil) return;
  realTouch(f, player);
}

/**
 * El gol que cantó el motor. Devuelve el equipo que sumó ('Red'/'Blue') o null.
 *
 * El marcador sale de la partida real y no del HUD: el HUD muestra la copia, que
 * en un cliente va adelantada y en un replay atrasada un cuadro.
 */
function realGoal(view, teamObj, room) {
  const f = tracker.fields || view.__tvmF;
  if (!f || !f.name || !teamObj) return null;
  const team = canonicalTeam(String(teamObj[f.name] || ''));
  if (team !== 'Red' && team !== 'Blue') return null;

  const match = room[f.game];
  /*
   * El roce en la línea: si la pelota le pegó a alguien en el mismo cuadro en
   * que entró, el choque se resolvió en este paso y el `Ct` del siguiente ya
   * llegaría tarde. Se mira una vez más acá, con las posiciones finales.
   */
  if (match && real.clock >= real.quietUntil) {
    const last = nearestToucher(f, room, match);
    if (last) recordTouch(real, f, last);
  }

  const S = f.score;
  const score = S && match
    ? { red: Number(match[S.red]) || 0, blue: Number(match[S.blue]) || 0 }
    : null;
  const doc = gameDocument();
  const seconds = S && match ? Number(match[S.time]) : NaN;

  const credit = creditGoal(real, team, REAL_GOAL_GRACE_MS);
  noteGoalNames(credit);
  const goalMsg = {
    ...credit,
    clock: Number.isFinite(seconds) ? formatMatchSeconds(seconds) : matchClock(doc),
    score,
    replay: state.view === 'replay',
    speed: replaySpeed(view) || 1
  };
  safe(summaryGoal, goalMsg);
  ipcRenderer.send('game:goal', goalMsg);
  return team;
}

/* ------------------------------------------------------------------ *
 * Resumen del partido
 * ------------------------------------------------------------------ *
 * Al terminar: arriba una píldora con el resultado (rojo y azul que se
 * funden hacia el escudo) y abajo una barra con cada gol en su minuto y la
 * figura. Los goles se anotan en vivo, con los mismos avisos que ya usa el
 * cartel de gol (autor y asistencia). La figura: 3 por gol, 2 por
 * asistencia, -2 por gol en contra; en empate, más goles.
 *
 * DOM quieto: entra con transform/opacity, se queda unos segundos y se va.
 * Durante el partido sólo se anota un gol cuando hay gol.
 */
const msum = { goals: [], keys: new Set(), sec: NaN };

/**
 * Cierra el partido que terminaba: mapa de calor, aviso a la interfaz y el
 * resumen. Una sola función para los dos finales posibles (la sala queda sin
 * partido, o arranca otro en el mismo instante), así ninguno se olvida de nada.
 */
function closeMatch(f, room, nextStarted) {
  safe(sendHeatmap);
  ipcRenderer.send('game:match-end', { red: lastScore.red, blue: lastScore.blue });
  // Si ya arrancó el siguiente, el resumen dura menos: tapa el marcador y el chat.
  safe(showSummary, f, room, nextStarted ? SUMMARY_QUICK_MS : SUMMARY_MS);
}
const SUMMARY_MS = 9000;
const SUMMARY_QUICK_MS = 6000;
function summaryReset() {
  msum.goals.length = 0;
  msum.keys.clear();
  msum.sec = NaN;
  const doc = gameDocument();
  if (doc) { doc.getElementById('tvm-summary')?.remove(); doc.getElementById('tvm-final')?.remove(); }
}

/**
 * Final del partido «El marcador»: un marcador propio (el de HaxBall ya no está
 * cuando el partido terminó) sale del lugar del de arriba, baja, se agranda con
 * borde dorado y dice FINAL; después vuelve y se va. Un solo nodo, sólo
 * transform/opacity, y se borra al terminar.
 */
function showFinalBoard(doc, red, blue, endSec, ms) {
  doc.getElementById('tvm-final')?.remove();
  if (!doc.getElementById('tvm-final-css')) {
    const st = doc.createElement('style');
    st.id = 'tvm-final-css';
    st.textContent = `
      #tvm-final { position: fixed; left: 50%; top: 8px; z-index: 2147482550; pointer-events: none; display: flex; align-items: center; gap: 10px;
        padding: 6px 16px; border-radius: 10px; background: rgba(8,16,31,.92); color: #eef1f8; transform-origin: top center;
        font-family: Outfit, Bahnschrift, 'Segoe UI', sans-serif; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap;
        transform: translateX(-50%); opacity: 0; animation: tvmFinal var(--dur, 4s) cubic-bezier(.2,.8,.2,1) forwards; }
      #tvm-final.bot { top: auto; bottom: 8px; transform-origin: bottom center; animation-name: tvmFinalBot; }
      #tvm-final .tag { font-size: 11px; letter-spacing: .24em; color: #e2c46f; font-weight: 800; padding-right: 2px; }
      #tvm-final .d { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid #000; box-sizing: border-box; }
      #tvm-final .r { background: #e56e56; } #tvm-final .b { background: #5689e5; }
      #tvm-final .t { font-size: 13px; color: #e2c46f; font-weight: 600; padding-left: 4px; }
      @keyframes tvmFinal {
        0% { opacity: 0; transform: translateX(-50%) scale(1); box-shadow: none; }
        6% { opacity: 1; }
        16%, 84% { opacity: 1; transform: translateX(-50%) translateY(70px) scale(1.9); box-shadow: 0 0 0 1px #e2c46f, 0 0 26px rgba(226,196,111,.35), 0 18px 40px rgba(0,0,0,.5); }
        100% { opacity: 0; transform: translateX(-50%) scale(1); box-shadow: none; } }
      @keyframes tvmFinalBot {
        0% { opacity: 0; transform: translateX(-50%) scale(1); box-shadow: none; }
        6% { opacity: 1; }
        16%, 84% { opacity: 1; transform: translateX(-50%) translateY(-70px) scale(1.9); box-shadow: 0 0 0 1px #e2c46f, 0 0 26px rgba(226,196,111,.35), 0 18px 40px rgba(0,0,0,.5); }
        100% { opacity: 0; transform: translateX(-50%) scale(1); box-shadow: none; } }`;
    (doc.head || doc.documentElement).appendChild(st);
  }
  const box = doc.createElement('div');
  box.id = 'tvm-final';
  if ((state.config.appearance || {}).scoreboardPos === 'bottom') box.className = 'bot';
  const dur = Math.max(3000, Math.min(5000, (ms || 9000) / 2));
  box.style.setProperty('--dur', `${dur}ms`);
  const span = (cls, text) => { const e = doc.createElement('span'); e.className = cls; if (text != null) e.textContent = text; return e; };
  box.append(span('tag', 'FINAL'), span('d r'), span('n', `${red} - ${blue}`), span('d b'));
  if (Number.isFinite(endSec) && endSec > 0) box.append(span('t', `${Math.floor(endSec / 60)}:${String(endSec % 60).padStart(2, '0')}`));
  doc.body.appendChild(box);
  setTimeout(() => box.remove(), dur + 100);
}
const clockSec = (c) => {
  const m = /^(\d+):(\d{2})$/.exec(String(c || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
function summaryGoal(g) {
  if (!g || g.replay || state.view === 'replay') return;
  const sc = g.score;
  // El mismo gol puede llegar por los dos caminos (motor y marcador): uno por marcador.
  const key = sc ? `${sc.red}-${sc.blue}` : `${g.team}|${g.scorer}|${g.clock}`;
  if (msum.keys.has(key)) return;
  msum.keys.add(key);
  msum.goals.push({ team: g.team === 'Blue' ? 'Blue' : 'Red', scorer: g.scorer || null, scorerTeam: g.scorerTeam || null, assist: g.assist || null, own: !!g.own, sec: clockSec(g.clock) });
}
function summaryPhoto(name) {
  if (!name) return '';
  if (name === myNick()) return sharedAvatar || '';
  const p = peers.get(name);
  const d = p && p.cosmetics && p.cosmetics.avatarData;
  return typeof d === 'string' && d.startsWith('data:image/jpeg;base64,') ? d : '';
}
function summaryCss(doc) {
  if (doc.getElementById('tvm-summary-css')) return;
  const st = doc.createElement('style');
  st.id = 'tvm-summary-css';
  st.textContent = `
    #tvm-summary { position: fixed; inset: 0; z-index: 2147482550; pointer-events: none; font-family: Outfit, Bahnschrift, 'Segoe UI', sans-serif; color: #fff; }
    #tvm-summary .top, #tvm-summary .bot { pointer-events: auto; cursor: pointer; position: absolute; left: 24px; right: 24px; display: flex; align-items: center;
      box-shadow: 0 14px 30px -12px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,255,255,.08); }
    #tvm-summary .top { top: 18px; height: 84px; border-radius: 999px; overflow: hidden;
      background: linear-gradient(90deg, #c24848 0%, #0b1224 34%, #0b1224 66%, #3768c4 100%); animation: tvmSmTop .5s cubic-bezier(.2,.9,.3,1.1) both; }
    #tvm-summary .side { width: 30%; font-weight: 900; letter-spacing: .3em; font-size: 16px; }
    #tvm-summary .side.r { padding-left: 48px; } #tvm-summary .side.b { text-align: right; padding-right: 48px; }
    #tvm-summary .mid { flex: 1; display: flex; justify-content: center; align-items: center; gap: 20px; }
    #tvm-summary .mid b { font-size: 54px; font-weight: 900; line-height: 1; }
    #tvm-summary .mid img { width: 44px; height: 44px; padding: 8px; border-radius: 50%; object-fit: contain; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 1px rgba(236,213,147,.45); }
    #tvm-summary .bot { bottom: 18px; height: 100px; border-radius: 28px; gap: 20px; padding: 0 10px 0 36px; background: #0b1224; animation: tvmSmBot .5s cubic-bezier(.2,.9,.3,1.1) .12s both; }
    #tvm-summary .lbl { font-size: 11px; letter-spacing: .3em; color: #ecd593; font-weight: 800; }
    #tvm-summary .tl { position: relative; flex: 1; height: 80px; }
    #tvm-summary .ln { position: absolute; left: 0; right: 0; top: 38px; height: 3px; border-radius: 3px; background: rgba(255,255,255,.18); }
    #tvm-summary .none { position: absolute; left: 0; right: 0; top: 30px; text-align: center; font-size: 13px; opacity: .7; }
    #tvm-summary .ev { position: absolute; top: 24px; transform: translateX(-50%); animation: tvmSmEv .35s cubic-bezier(.3,1.6,.5,1) both; }
    #tvm-summary .ev .av { width: 30px; height: 30px; border-radius: 50%; object-fit: cover; border: 2.5px solid; box-sizing: border-box; display: grid; place-items: center;
      background: #24427e; color: #ecd593; font-size: 12px; font-weight: 800; font-style: normal; }
    #tvm-summary .ev.r .av { border-color: #ff8a8a; } #tvm-summary .ev.b .av { border-color: #8ab4ff; }
    #tvm-summary .ev span { position: absolute; left: 50%; transform: translateX(-50%); bottom: 34px; font-size: 12.5px; white-space: nowrap;
      background: rgba(255,255,255,.07); padding: 2px 9px; border-radius: 999px; }
    #tvm-summary .ev.dn span { bottom: auto; top: 34px; }
    #tvm-summary .ev small { opacity: .6; }
    #tvm-summary .mv { display: flex; align-items: center; gap: 10px; height: 80px; padding: 0 24px 0 10px; border-radius: 22px;
      background: linear-gradient(135deg, #f3dc98, #c39a45); color: #13254a; animation: tvmSmMv .45s cubic-bezier(.3,1.6,.5,1) .5s both; }
    #tvm-summary .mv .mav { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; border: 3px solid #13254a; box-sizing: border-box; display: grid; place-items: center;
      background: #13254a; color: #ecd593; font-size: 22px; font-weight: 900; font-style: normal; }
    #tvm-summary .mv small { display: block; font-size: 9.5px; letter-spacing: .26em; font-weight: 900; }
    #tvm-summary .mv b { display: block; font-size: 20px; max-width: 180px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #tvm-summary .mv span { font-size: 12px; }
    #tvm-summary.out .top { animation: tvmSmTopOut .35s ease-in both; }
    #tvm-summary.out .bot { animation: tvmSmBotOut .35s ease-in both; }
    @keyframes tvmSmTop { from { transform: translateY(-130%); opacity: 0; } }
    @keyframes tvmSmBot { from { transform: translateY(130%); opacity: 0; } }
    @keyframes tvmSmTopOut { to { transform: translateY(-130%); opacity: 0; } }
    @keyframes tvmSmBotOut { to { transform: translateY(130%); opacity: 0; } }
    @keyframes tvmSmEv { from { transform: translateX(-50%) scale(.3); opacity: 0; } }
    @keyframes tvmSmMv { from { transform: scale(.6); opacity: 0; } }
    html.tvm-noanim #tvm-summary * { animation: none !important; }`;
  (doc.head || doc.documentElement).append(st);
}
function showSummary(f, room, ms) {
  if (!(state.config.pitch && state.config.pitch.matchSummary !== false)) return;
  if (state.view === 'replay') return;
  const doc = gameDocument();
  if (!doc || !doc.body) return;
  const red = lastScore.red | 0, blue = lastScore.blue | 0;
  // Un partido sin goles y que casi no se jugó (lo pararon de una) no se resume.
  // Lo jugado: el reloj del motor (siempre está); el del HUD sólo si no hay otro.
  const endSec = Number.isFinite(msum.sec) ? Math.floor(msum.sec) : clockSec(matchClock(doc));
  if (!msum.goals.length && !(endSec >= 30)) return;
  // Por defecto, el final es el marcador agrandado con FINAL (ver `showFinalBoard`).
  if (!state.config.pitch.matchFull) { showFinalBoard(doc, red, blue, endSec, ms); return; }

  // Figura.
  const pts = new Map();
  const add = (name, team, k, g, a) => {
    if (!name) return;
    const e = pts.get(name) || { name, team, pts: 0, g: 0, a: 0 };
    e.pts += k; e.g += g; e.a += a; if (!e.team) e.team = team;
    pts.set(name, e);
  };
  for (const g of msum.goals) {
    if (g.own) add(g.scorer, g.scorerTeam, -2, 0, 0);
    else { add(g.scorer, g.team, 3, 1, 0); add(g.assist, g.team, 2, 0, 1); }
  }
  let mvp = null;
  for (const e of pts.values()) {
    if (e.pts <= 0) continue;
    if (!mvp || e.pts > mvp.pts || (e.pts === mvp.pts && e.g > mvp.g)) mvp = e;
  }

  summaryCss(doc);
  doc.getElementById('tvm-summary')?.remove();
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const face = (name, cls) => {
    const ph = summaryPhoto(name);
    if (ph) { const i = el('img', cls); i.src = ph; i.alt = ''; return i; }
    return el('i', cls, (String(name || '?')[0] || '?').toUpperCase());
  };
  const box = el('div');
  box.id = 'tvm-summary';
  box.setAttribute('aria-hidden', 'true');

  const top = el('div', 'top');
  const crest = el('img');
  crest.src = assetUrl('crest');
  crest.alt = '';
  const mid = el('div', 'mid');
  mid.append(el('b', null, String(red)), crest, el('b', null, String(blue)));
  top.append(el('div', 'side r', 'ROJO'), mid, el('div', 'side b', 'AZUL'));

  const bot = el('div', 'bot');
  const tl = el('div', 'tl');
  tl.append(el('div', 'ln'));
  const goals = msum.goals.slice().sort((a, b) => (a.sec || 0) - (b.sec || 0));
  const last = goals.length ? Math.max(...goals.map((g) => g.sec || 0)) : 0;
  const total = Math.max(60, Number.isFinite(endSec) ? endSec : 0, last + 15);
  if (!goals.length) tl.append(el('div', 'none', 'Sin goles'));
  let lastX = -99, flip = false;
  goals.slice(0, 14).forEach((g, i) => {
    const x = Math.min(97, Math.max(3, ((g.sec || 0) / total) * 100));
    // Dos goles muy juntos: un nombre arriba y otro abajo, para que no se pisen.
    flip = x - lastX < 9 ? !flip : false;
    lastX = x;
    const ev = el('div', `ev ${g.team === 'Blue' ? 'b' : 'r'}${flip ? ' dn' : ''}`);
    ev.style.left = `${x}%`;
    ev.style.animationDelay = `${350 + i * 90}ms`;
    const who = g.scorer || '?';
    const label = el('span', null, `${who}${g.own ? ' (e/c)' : ''} `);
    label.append(el('small', null, Number.isFinite(g.sec) ? `${Math.floor(g.sec / 60)}'${String(g.sec % 60).padStart(2, '0')}` : ''));
    ev.append(face(who, 'av'), label);
    tl.append(ev);
  });
  bot.append(el('div', 'lbl', 'GOLES'), tl);
  if (mvp) {
    const mv = el('div', 'mv');
    const t = el('div');
    t.append(el('small', null, 'FIGURA'), el('b', null, mvp.name), el('span', null, `${mvp.g} G · ${mvp.a} A`));
    mv.append(face(mvp.name, 'mav'), t);
    bot.append(mv);
  }
  box.append(top, bot);
  doc.body.append(box);
  if (state.config.appearance && state.config.appearance.animations === false) doc.documentElement.classList.add('tvm-noanim');

  let gone = false;
  const close = () => {
    if (gone) return;
    gone = true;
    doc.removeEventListener('keydown', onKey, true);
    box.classList.add('out');
    setTimeout(() => box.remove(), 380);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  doc.addEventListener('keydown', onKey, true);
  top.addEventListener('click', close);
  bot.addEventListener('click', close);
  setTimeout(close, Number(ms) > 0 ? ms : SUMMARY_MS);
}

/** «MM:SS» a partir de los segundos de partido, como lo escribe el HUD. */
function formatMatchSeconds(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Arma el gol que se le manda a la interfaz. Se llama en el momento exacto en
 * que el marcador sube, con la lista de toques todavía fresca.
 *
 * @param {'Red'|'Blue'} team el equipo que sumó
 */
function describeGoal(team, doc, score) {
  return {
    ...creditGoal(tracker, team),
    clock: matchClock(doc),
    score: score || null,
    replay: state.view === 'replay',
    // Para que el cartel de TV no se quede puesto: a 8x, cinco segundos de
    // pantalla son cuarenta de partido y taparían la jugada siguiente.
    speed: replaySpeed(gameWindow(doc)) || 1
  };
}

/**
 * La regla del autor y la asistencia, sobre una lista de toques cualquiera:
 * la de la partida en vivo o la del análisis de una grabación. Consume los
 * toques, porque un gol cierra la jugada.
 *
 * @param {{clock: number, touches: Array, quietUntil: number}} from
 * @param {'Red'|'Blue'} team el equipo que sumó
 * @param {number} [grace] cuánto reloj de partido se ignoran los toques después
 */
function creditGoal(from, team, grace = GOAL_GRACE_MS) {
  const list = from.touches;
  const scorer = list.length ? list[list.length - 1] : null;
  // El saque del medio y los rebotes de la celebración no son toques.
  from.quietUntil = from.clock + grace;
  from.touches = [];

  // El equipo viene del marcador, que es la verdad. Si el que la tocó último es
  // del otro equipo, fue en contra — y ahí no hay asistencia que valga.
  const own = !!(scorer && scorer.team && scorer.team !== team);

  let assist = null;
  if (scorer && !own) {
    for (let i = list.length - 2; i >= 0; i--) {
      const touch = list[i];
      if (touch.name === scorer.name) continue;    // el mismo jugador, no asiste
      if (touch.team !== scorer.team) break;       // se la sacó el rival: no fue pase
      if (from.clock - touch.at > ASSIST_WINDOW_MS) break;
      assist = touch;
      break;
    }
  }

  return {
    team,
    scorer: scorer ? scorer.name : null,
    scorerTeam: scorer ? scorer.team : null,
    assist: assist ? assist.name : null,
    own
  };
}

/** La ventana del juego, que es donde el parche publica todo. */
function gameWindow(doc) {
  return doc && doc.defaultView;
}

/**
 * El reloj del partido, "MM:SS", leído del HUD.
 *
 * Se lee del DOM y no del estado porque el cronómetro son cuatro `<span
 * class="digit">` que HaxBall ya mantiene al día, y una lectura por gol no le
 * cuesta nada a nadie. Vale igual en vivo que en un replay, que es lo que hace
 * falta: la hora de la pared no significa nada en una grabación.
 */
function matchClock(doc) {
  try {
    const digits = doc.querySelectorAll('.game-state-view .game-timer-view .digit');
    if (digits.length < 4) return null;
    return `${digits[0].textContent}${digits[1].textContent}:${digits[2].textContent}${digits[3].textContent}`;
  } catch {
    return null;
  }
}

/* ── Analizar la grabación entera ────────────────────────────────────────────
 *
 * Mirar un replay entero para saber cómo terminó es al revés: los datos ya están
 * TODOS en el archivo desde el primer segundo. Lo único que hacía falta era poder
 * simularlo sin mirarlo, y eso es lo que abre el parche del reproductor: los
 * nombres de sus campos internos (`window.__tvmF.replay`) y el reproductor mismo
 * (`window.__tvmReplay.player`). Ver `game-patch.js`.
 *
 * Con eso, analizar es correr a mano el mismo `for` que corre el juego —evento,
 * cuadro de física, evento, cuadro de física— de punta a punta, mirando la sala
 * después de cada cuadro. No se dibuja nada, no se espera nada: un partido de
 * diez minutos son 36.000 cuadros y se van en un par de segundos.
 *
 * Los goles NO se leen del HUD acá: nadie está dibujando el HUD. Se leen del
 * marcador de la partida, que es de donde el HUD los saca (`__tvmF.score`), y
 * eso además los hace exactos: en vivo el marcador se mira por el DOM y a 16x se
 * puede perder alguno entre dos cuadros dibujados.
 *
 * Mientras dura, el juego se queda quieto: es una sola vuelta sincrónica. Es a
 * propósito — si se dejara respirar entre tanda y tanda, el reproductor dibujaría
 * cuadros de una partida que está a mitad de rebobinado.
 */

/** Tope de trabajo. Una grabación rota no puede dejar el juego colgado. */
const SCAN_BUDGET_MS = 20000;

/** Cada cuánto se anota quién está en cancha, en cuadros (1 s de partido). */
const ROSTER_EVERY = 60;

/**
 * Recorre la grabación abierta de punta a punta y devuelve todo lo que pasó.
 * Deja el reproductor exactamente donde estaba.
 */
/*
 * El análisis simula la grabación ENTERA de un tirón: es lo que más cuesta de
 * un replay. Se guarda el resultado por reproductor, así «Resumen», «◀ Gol» y
 * «Gol ▶» no lo vuelven a hacer cada vez.
 */
let analysisCache = { player: null, result: null };
function analyzeReplay(opts) {
  const doc0 = gameDocument();
  const pl0 = doc0 && doc0.defaultView && doc0.defaultView.__tvmReplay && doc0.defaultView.__tvmReplay.player;
  const wantReport0 = !!(opts && opts.report);
  if (!wantReport0 && pl0 && analysisCache.player === pl0 && analysisCache.result) return analysisCache.result;
  const result = analyzeReplayNow(opts);
  if (!wantReport0 && pl0 && result && result.ok && !result.partial) analysisCache = { player: pl0, result };
  return result;
}
function analyzeReplayNow(opts) {
  const wantReport = !!(opts && opts.report);
  const reports = [];
  const doc = gameDocument();
  const view = doc && doc.defaultView;
  const f = view && view.__tvmF;
  const R = f && f.replay;
  const S = f && f.score;
  const player = view && view.__tvmReplay && view.__tvmReplay.player;

  if (state.view !== 'replay') {
    return { ok: false, reason: 'Abrí un replay para poder analizarlo.' };
  }
  if (!f || !f.players || !f.name || !R || !S || !player) {
    return { ok: false, reason: 'El parche del juego no entró: la grabación no se puede analizar.' };
  }

  const total = Number(player[R.total]) || 0;
  if (total < 2) return { ok: false, reason: 'La grabación no tiene nada adentro.' };

  const msPerFrame = Number(player[R.msPerFrame]) || 1000 / 60;
  const gameField = f.game || S.game;

  // Dónde estaba el reproductor: al terminar hay que dejarlo igual que estaba.
  const wasFrame = Number(player[R.frame]) || 0;
  const wasClock = Number(player[R.clock]) || 0;

  /* La ficha y el mapa se arman también acá: el resumen de una grabación
     tiene que traer los mismos números que el de un partido jugado, o son
     dos cosas distintas con el mismo nombre. */
  const scan = { clock: 0, touches: [], quietUntil: 0, ball: newBallMemory(), card: newCard() };
  resetHeat();
  const roster = new Map();
  const goals = [];
  const matches = [];
  let match = null;
  let red = 0;
  let blue = 0;
  let partial = false;

  const startedAt = Date.now();
  const unmute = muteRoom(player[R.room]);

  // La sala quedó muda, y con ella el aviso de patada: se pone el nuestro, que
  // es de donde sale el autor de cada gol. `unmute()` lo saca al terminar.
  installKickHook(player[R.room], f, (who) => {
    const touch = recordTouch(scan, f, who);
    if (touch) rosterOf(roster, touch.name, touch.team).touches++;
  });

  try {
    player[R.rewind]();

    while (player[R.frame] < total) {
      stepReplay(player, R);

      const frame = player[R.frame];
      scan.clock = frame * msPerFrame;

      if ((frame & 4095) === 0 && Date.now() - startedAt > SCAN_BUDGET_MS) {
        partial = true;
        break;
      }

      const room = player[R.room];
      const now = room[gameField];

      if (now !== match) {
        // Partido nuevo: el marcador vuelve a cero y los toques del anterior ya
        // no valen. Se compara la identidad y no "hay partido o no": entre dos
        // partidos seguidos el hueco puede durar un solo cuadro.
        // El informe del partido que termina (si se pidió) se arma acá, con su marcador final.
        if (wantReport && mlog.on) {
          const last = matches[matches.length - 1];
          const rep = mlogBuild(last ? { red: last.red, blue: last.blue } : null);
          if (rep) reports.push(rep);
        }
        match = now;
        red = 0;
        blue = 0;
        scan.touches = [];
        scan.quietUntil = 0;
        scan.ball = newBallMemory();
        /* La ficha NO se reinicia: una grabación puede traer diez partidos
           seguidos y lo que se quiere es la ficha de todo lo que se grabó, que
           es lo que dice el título del resumen. El mapa, por lo mismo, tampoco. */
        if (match) matches.push({ red: 0, blue: 0, seconds: 0, goals: 0 });
        if (wantReport && match) mlogStart();
      }
      if (!match) continue; // entre partidos no hay nada que medir

      const current = matches[matches.length - 1];
      current.seconds = Number(match[S.time]) || current.seconds;
      if (wantReport) mlogTick(f, room, match);

      // Acá cada vuelta es un cuadro de la simulación, así que lo que avanza la
      // pelota entre dos vueltas es siempre `msPerFrame`. La regla del golpe es
      // la misma que en vivo a propósito: si el resumen de la grabación contara
      // los toques con otra vara, no daría los mismos números que el partido.
      // Se la llama por su efecto: mantiene al día la velocidad de la pelota,
      // que es de donde sale el remate más fuerte de cada uno.
      ballWasHit(scan, f, match, msPerFrame);

      cardTick(scan.card, f, room, msPerFrame);
      const pelotaScan = ballPos(f, match);
      if (pelotaScan) recordHeat(pelotaScan.x, pelotaScan.y);

      /*
       * Primero el toque y después el marcador: si el gol entra en este mismo
       * cuadro, el empujón que lo metió tiene que estar ya anotado.
       *
       * La vara es la misma que en vivo —contacto, no cambio de rumbo— y eso
       * NO es un detalle: si la grabación contara los toques distinto, el
       * resumen del replay no daría los mismos números que el del partido.
       */
      if (scan.clock >= scan.quietUntil) {
        const toucher = nearestToucher(f, room, match);
        if (toucher) {
          const who = recordTouch(scan, f, toucher);
          if (who) rosterOf(roster, who.name, who.team).touches++;
        }
      }

      const nextRed = match[S.red] | 0;
      const nextBlue = match[S.blue] | 0;
      if (nextRed > red || nextBlue > blue) {
        const goal = creditGoal(scan, nextRed > red ? 'Red' : 'Blue');
        goal.match = matches.length - 1;
        goal.clock = clockText(match[S.time]);
        goal.score = { red: nextRed, blue: nextBlue };
        /* En qué milisegundo de la GRABACIÓN entró, que es cosa distinta del
           reloj del partido: una grabación puede traer varios partidos y en
           todos hay un minuto 3. Esto es lo que hace posible saltar al gol y
           encadenarlos en el carrete. */
        goal.at = Math.round(scan.clock);
        if (wantReport) mlogGoal(goal);
        goals.push(goal);
        current.goals++;
      }
      red = nextRed;
      blue = nextBlue;
      current.red = nextRed;
      current.blue = nextBlue;

      // Los goles y las asistencias los tiene la lista de arriba; esto es para
      // que en la tabla figure también el que jugó todo el partido sin tocarla.
      if (frame % ROSTER_EVERY === 0) takeRoster(roster, f, room);
    }
    if (wantReport && mlog.on) {
      const last = matches[matches.length - 1];
      const rep = mlogBuild(last ? { red: last.red, blue: last.blue } : null);
      if (rep) reports.push(rep);
    }
  } finally {
    mlog.on = false;
    // Pase lo que pase, el reproductor vuelve a donde estaba: el usuario dejó
    // la grabación en un punto y el análisis no es motivo para moverla.
    try {
      player[R.rewind]();
      while (player[R.frame] < wasFrame) stepReplay(player, R);
      player[R.clock] = wasClock;
      player[R.seek] = -1;
      // Sin esto, el próximo cuadro cree que pasaron los segundos que tardó el
      // análisis y salta hacia adelante.
      player[R.last] = view.performance.now();
    } catch (err) {
      log('error', `el reproductor quedó descolocado: ${err && err.message}`, 'replay');
    }
    unmute();
  }

  const seconds = Math.round((total * msPerFrame) / 1000);
  log('info', `grabación analizada: ${goals.length} goles en ${matches.length} partidos ` +
    `(${Date.now() - startedAt} ms)`, 'replay');

  return {
    ok: true,
    partial,
    seconds,
    matches,
    goals,
    players: [...roster.values()],
    card: cardPayload(scan.card),
    heat: heatImage(doc),
    reports
  };
}

/* ── Saltar a un momento, y el carrete de goles ──────────────────────────────
 *
 * El análisis deja anotado en qué milisegundo de la grabación entró cada gol
 * (`goal.at`). Con eso, «ver los goles» deja de ser buscarlos con la barrita:
 * son saltos exactos.
 *
 * El salto NO lo hacemos a mano moviendo el cuadro: el reproductor ya sabe
 * adelantar solo. En su bucle hay una rama de búsqueda —`0 < this.seek`— que,
 * mientras el reloj no llegue al destino, avanza 10 segundos de partido por
 * cuadro de pantalla en vez de avanzar tiempo real, simulando todo lo que hay
 * en el medio. Es lo que usa la barra de tiempo de HaxBall, y por eso adelantar
 * así respeta la física entera: no se saltea nada, se lo corre rápido.
 *
 * La única limitación es que esa rama sólo va HACIA ADELANTE. Para ir para
 * atrás hay que volver al principio primero, que es exactamente lo que hace la
 * barra de HaxBall cuando la arrastrás hacia la izquierda.
 */

/** Cuánto se ve antes del gol. Una jugada de gol se arma en estos segundos. */
const REEL_BEFORE_MS = 6000;

/** Y cuánto después: lo que dura el festejo antes de que sirvan del medio. */
const REEL_AFTER_MS = 2500;

/** Cada cuánto se mira si el gol de turno ya terminó. */
const REEL_WATCH_MS = 250;

const reel = {
  /** Los goles del carrete, en milisegundos de grabación. */
  goals: [],
  /** Los nombres, para el cartelito. Mismo largo que `goals`. */
  names: [],
  /** En cuál va, o -1 si no hay carrete andando. */
  i: -1,
  timer: 0,
  badge: null
};

/** El reproductor y sus nombres de campo, o null si no hay grabación abierta. */
function replayPlayer() {
  const doc = gameDocument();
  const view = doc && doc.defaultView;
  const f = view && view.__tvmF;
  const R = f && f.replay;
  const player = view && view.__tvmReplay && view.__tvmReplay.player;
  return R && player ? { doc, view, R, player } : null;
}

/**
 * Deja el reloj de la grabación en `ms`.
 *
 * Devuelve si se pudo. Hacia atrás vuelve al principio y adelanta desde ahí:
 * la rama de búsqueda del reproductor no sabe retroceder.
 */
function seekReplay(ms) {
  const it = replayPlayer();
  if (!it) return false;
  const { R, player } = it;

  // El destino tiene que ser > 0: la propia condición del reproductor es
  // `0 < this.seek`, así que un 0 se leería como "no estoy buscando nada".
  const target = Math.max(1, Math.round(Number(ms) || 0));
  if (target < Number(player[R.clock])) player[R.rewind]();
  player[R.seek] = target;
  return true;
}

/** `true` mientras el reproductor está adelantando hacia un destino (un salto). */
let seekMuteUntil = 0;
function replaySeeking() {
  const view = state.view === 'replay' ? (gameDocument() || {}).defaultView : null;
  const control = view && view.__tvmReplay;
  const f = view && view.__tvmF;
  const R = f && f.replay;
  const player = control && control.player;
  if (!R || !player) return false;
  const now = Date.now();
  if (Number(player[R.seek]) > 0) { seekMuteUntil = now + 250; return true; }
  // Un rato de gracia: el último cuadro del salto suena ya con la búsqueda terminada.
  return now < seekMuteUntil;
}

/** Salta `sec` segundos (negativo: hacia atrás) desde donde está la grabación. */
function skipReplay(sec) {
  const it = replayPlayer();
  if (!it) return;
  const { R, player } = it;
  const msPerFrame = Number(player[R.msPerFrame]) || 1000 / 60;
  const end = Math.max(1, (Number(player[R.total]) - 1) * msPerFrame);
  const now = Number(player[R.clock]) || 0;
  safe(stopReel);
  seekMuteUntil = Date.now() + 250;
  seekReplay(Math.min(end, Math.max(1, now + sec * 1000)));
}

/** Goles de la grabación abierta, calculados una vez (ver `jumpToGoal`). */
let goalNav = { player: null, goals: null };

/** Salta al gol anterior (-1) o al siguiente (1) de la grabación abierta. */
function jumpToGoal(dir) {
  const it = replayPlayer();
  if (!it) return;
  const { R, player } = it;

  if (goalNav.player !== player || !goalNav.goals) {
    notify('Buscando los goles…', 'ok');
    const summary = analyzeReplay();
    if (!summary || !summary.ok) {
      notify((summary && summary.reason) || 'No se pudieron buscar los goles', 'err');
      return;
    }
    goalNav = { player, goals: summary.goals.map((g) => Number(g.at)).filter(Number.isFinite) };
  }

  const goals = goalNav.goals;
  if (!goals.length) return notify('No hay goles en esta grabación', 'err');

  // Cada gol se mira desde unos segundos antes, igual que en el carrete.
  const now = Number(player[R.clock]) || 0;
  let target = -1;
  if (dir > 0) {
    target = goals.findIndex((at) => at - REEL_BEFORE_MS > now + 500);
  } else {
    for (let i = goals.length - 1; i >= 0; i--) {
      if (goals[i] - REEL_BEFORE_MS < now - 2500) { target = i; break; }
    }
  }
  if (target < 0) return notify(dir > 0 ? 'No hay más goles adelante' : 'No hay goles antes', 'ok');

  safe(stopReel);
  seekReplay(goals[target] - REEL_BEFORE_MS);
  notify(`Gol ${target + 1} de ${goals.length}`, 'ok');
}

/**
 * Arranca el carrete: salta al primer gol y va encadenando los demás.
 *
 * @param {Array<{at:number,name:string}>} goals en milisegundos de grabación
 */
function startReel(goals) {
  stopReel();
  const list = (goals || []).filter((g) => g && Number.isFinite(Number(g.at)));
  if (!list.length) {
    notify('No hay goles en esta grabación', 'err');
    return;
  }
  if (!replayPlayer()) {
    notify('Abrí un replay para ver el carrete', 'err');
    return;
  }

  reel.goals = list.map((g) => Number(g.at));
  reel.names = list.map((g) => g.name || '');
  reel.i = -1;

  // A 8x un gol dura menos que el parpadeo del cartel: el carrete se mira a
  // velocidad normal o no se mira.
  playAtNormalSpeed();
  reel.timer = setInterval(() => safe(watchReel), REEL_WATCH_MS);
  nextInReel();
}

function stopReel() {
  if (reel.timer) clearInterval(reel.timer);
  reel.timer = 0;
  reel.i = -1;
  reel.goals = [];
  reel.names = [];
  if (reel.badge) {
    reel.badge.remove();
    reel.badge = null;
  }
}

/** Al gol siguiente, o se termina el carrete. */
function nextInReel() {
  reel.i++;
  if (reel.i >= reel.goals.length) {
    stopReel();
    notify('Fin del carrete', 'ok');
    return;
  }
  seekReplay(reel.goals[reel.i] - REEL_BEFORE_MS);
  paintReelBadge();
}

/**
 * ¿Terminó el gol de turno?
 *
 * Mientras el reproductor está buscando (`seek > 0`) no se mira el reloj: en
 * esa rama avanza a los saltos y ya pasó de largo el final del gol anterior.
 */
function watchReel() {
  const it = replayPlayer();
  if (!it || reel.i < 0) return stopReel();
  const { R, player } = it;

  if (Number(player[R.seek]) > 0) return;
  if (Number(player[R.clock]) >= reel.goals[reel.i] + REEL_AFTER_MS) nextInReel();
}

/**
 * Velocidad normal, sin pelearse con el control de HaxBall.
 *
 * `set(1)` mueve la lista y el cartel de velocidad, pero con el reproductor en
 * pausa deja el campo en 0 —así se pausa— y el carrete se quedaría quieto. Por
 * eso, si después de pedir 1x sigue en cero, se lo despausa a mano.
 */
function playAtNormalSpeed() {
  const it = replayPlayer();
  if (!it) return;
  const { view, R, player } = it;
  try {
    view.__tvmReplay.set(1);
  } catch { /* la lista de velocidades no es indispensable para el carrete */ }
  if (!Number(player[R.speed])) player[R.speed] = 1;
}

/** «Gol 2 de 7 · Ana», arriba de la cancha, con una cruz para cortar. */
function paintReelBadge() {
  const doc = gameDocument();
  if (!doc || !doc.body) return;

  if (!reel.badge) {
    const badge = doc.createElement('div');
    badge.className = 'tvm-reel';
    const text = doc.createElement('span');
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = '✕';
    close.title = 'Cortar el carrete';
    close.addEventListener('click', () => safe(stopReel));
    badge.append(text, close);
    doc.body.append(badge);
    reel.badge = badge;
  }

  const nombre = reel.names[reel.i];
  reel.badge.firstChild.textContent =
    `Gol ${reel.i + 1} de ${reel.goals.length}${nombre ? ` · ${nombre}` : ''}`;
}

/** Un cuadro de simulación: los eventos que tocaban y la física. */
function stepReplay(player, R) {
  const room = player[R.room];
  while (player[R.next] != null && player[R.nextFrame] === player[R.frame]) {
    player[R.next].apply(room);
    player[R.read]();
  }
  player[R.frame]++;
  room[R.step](1);
}

/**
 * Descuelga los enganches de interfaz de la sala mientras dura el análisis.
 *
 * El juego le cuelga a la sala sus avisos —el sonido del gol, el chat, el cartel
 * de «Red Scores!»— y todos salen de adentro de la física. Simular la grabación
 * entera de una sentada los dispararía todos juntos: la grabación sonaría y se
 * escribiría de golpe en dos segundos.
 *
 * Se descuelgan TODAS las funciones propias de la sala en vez de una lista con
 * nombres: están minificados y cambian entre versiones. Los métodos del motor
 * viven en el prototipo, así que acá caen sólo los enganches — y el juego los
 * llama siempre con un `null !=` adelante, justamente porque pueden no estar.
 */
function muteRoom(room) {
  const saved = [];
  if (!room) return () => {};
  for (const key of Object.keys(room)) {
    if (typeof room[key] === 'function') {
      saved.push([key, room[key]]);
      room[key] = null;
    }
  }
  return () => {
    for (const [key, value] of saved) room[key] = value;
  };
}

/** Quiénes están en cancha ahora mismo, para que figuren aunque no la toquen. */
function takeRoster(roster, f, room) {
  const players = room[f.players];
  if (!players) return;
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    if (!player || !player[f.disc]) continue; // espectador
    const { name, team } = whoIs(f, player);
    if (name) rosterOf(roster, name, team);
  }
}

function rosterOf(roster, name, team) {
  let entry = roster.get(name);
  if (!entry) {
    entry = { name, team: team || '', touches: 0 };
    roster.set(name, entry);
  } else if (team) {
    entry.team = team;
  }
  return entry;
}

/** Segundos de partido → "MM:SS", igual que el cronómetro del HUD. */
function clockText(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * ¿Está puesto «Gráficos planos»?
 *
 * Esta consulta ocurre muchas veces por cuadro desde setters del Canvas. No se
 * recorre `state.config` en la ruta caliente: se actualiza la bandera sólo al
 * arrancar o cuando llega una configuración nueva.
 */
let flatGraphicsEnabled = false;

/*
 * Grosor de líneas y tamaño de fichas y pelota, sólo en esta pantalla.
 *
 * Son multiplicadores sobre lo que dibuja HaxBall: 1 es «como viene». Se
 * guardan acá, ya acotados, por la misma razón que la bandera de arriba: se
 * consultan en cada trazo.
 */
const visual = {
  pitchLine: 1, discLine: 1, ballLine: 1, ballSize: 1, discSize: 1, lines: false, sizes: false,
  texture: 'none', crest: false, crestOpacity: 0.18, crestSize: 0.45,
  lineColor: '', postColor: '', postStyle: 'default', discOutline: '', ballOutline: '',
  discStyle: 'default', ownRing: false, ownRingColor: '', ownRingAlpha: 0.3, ownRingRadius: 25, ownRingSoft: 0, weather: '', weatherAmount: 0.6, score: '', scoreOpacity: 0.16, scoreStyle: 'ring', scoreFont: 'default', scoreSize: 1, scorePos: 0.5, scoreMode: 'kickoff', scoreAnim: 'rise', scoreBurst: true, scoreColorR: '', scoreColorB: '', ballStyle: 'default', ringStyle: 'default', ringColor: '', light: '', shadows: false, ballColor: '', lineGlow: false,
  selfTrail: false, selfTrailColor: '',
  nameScale: 1, nameColor: '', nameOutline: false, nameFont: 'default',
  /** Hay algo que hacerle a las fichas o a la pelota en el `stroke()`. */
  discFx: false,
  /** Hay algo que hacerle al texto de los nombres. */
  names: false
};

const FONT_FAMILIES = {
  outfit: 'Outfit, system-ui, sans-serif',
  mono: 'Consolas, "Courier New", monospace',
  serif: 'Georgia, "Times New Roman", serif',
  round: '"Comic Sans MS", "Comic Neue", cursive',
  impact: 'Impact, "Arial Black", sans-serif'
};

/* ── Modo streamer ───────────────────────────────────────────────────────
 * Una ventana aparte («TL App — Transmisión») que muestra SÓLO la cancha. Se
 * abre desde el juego (mismo proceso: ver `nativeWindowOpen` en main.js), así
 * que copiar la cancha es un `drawImage` de placa a placa, sin leer píxeles.
 * Se copia a 30 o 60 cuadros por segundo; tu juego sigue sin límite. Lo que se
 * ve ahí nunca incluye menús, chat, link ni contraseña. No tiene sonido.
 *
 * Por cuadro sólo hay un `drawImage`. Marcador y pantalla de espera se miran
 * dos veces por segundo, y sólo se toca el DOM si algo cambió.
 */
const streamer = { win: null, timer: 0, fps: 0, lastHud: 0, sig: '', warned: false, out: null, g: null, src: null, srcAt: 0, cfg: null, cfgAt: 0 };
const STREAM_SIZE = { 480: [854, 480], 720: [1280, 720], 1080: [1920, 1080] };
const STREAM_BG = {
  club: 'radial-gradient(ellipse at center,#14203d,#070b16)',
  negro: '#000',
  cancha: 'radial-gradient(ellipse at center,#2f6d45,#123222)',
  noche: 'radial-gradient(ellipse at center,#2a1747,#0a0614)'
};
const sText = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').slice(0, n);
function streamCfg() {
  const s = (state.config && state.config.stream) || {};
  return {
    on: !!s.on, fps: Number(s.fps) >= 60 ? 60 : 30, q: STREAM_SIZE[s.quality] ? Number(s.quality) : 720, zoom: clampNum(s.zoom, 1, 2, 1),
    score: s.score !== false, red: sText(s.red, 20), blue: sText(s.blue, 20), crest: s.crest !== false,
    brb: s.brb !== false, brbTitle: sText(s.brbTitle, 40) || 'Ya vuelvo', brbText: sText(s.brbText, 60),
    brbBg: STREAM_BG[s.brbBg] ? s.brbBg : 'club', brbCrest: s.brbCrest !== false, brbClock: !!s.brbClock
  };
}
function streamOpen() {
  const w = streamer.win;
  try { return !!(w && !w.closed && w.document); } catch (e) { return false; }
}
function stopStreamer(close) {
  if (streamer.timer) { try { clearInterval(streamer.timer); } catch (e) { /* sin timer */ } }
  streamer.timer = 0; streamer.fps = 0;
  if (close && streamOpen()) { try { streamer.win.close(); } catch (e) { /* ya estaba */ } }
  if (close) streamer.win = null;
  streamer.out = null; streamer.g = null; streamer.src = null;
}
/** La ventana (la misma de antes si existe: Discord no corta) con su interfaz armada. */
function ensureStreamWindow(c) {
  const doc = gameDocument();
  const v = doc && doc.defaultView;
  if (!v) return false;
  if (!streamOpen()) {
    const [w, h] = STREAM_SIZE[c.q];
    // Con el nombre, una ventana ya abierta (de la sala anterior) se reusa.
    let win = null;
    let why = '';
    // Primero desde la página de arriba del webview (no se recrea con cada sala); si no, desde el juego.
    for (const host of [window, v]) {
      try { win = host.open('', 'tvm-stream', `width=${w},height=${h}`); } catch (e) { why = e && e.message ? e.message : String(e); win = null; }
      if (win) break;
    }
    if (!win) {
      if (!streamer.warned) {
        streamer.warned = true;
        log('error', `modo streamer: no se pudo abrir la ventana${why ? ` (${why})` : ' (el pedido fue rechazado)'}`, 'Modo streamer');
        notify('No se pudo abrir la ventana de transmisión. Probá con «Abrir ventana» en la pestaña Stream.', 'err');
      }
      return false;
    }
    streamer.warned = false;
    streamer.win = win;
  }
  const sd = streamer.win.document;
  if (!sd.getElementById('tvm-s')) {
    sd.title = 'TL App — Transmisión';
    sd.head.innerHTML = `<style>
      html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:system-ui,'Segoe UI',sans-serif;color:#fff}
      #tvm-s{position:fixed;inset:0}
      #tvm-s canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
      #sb{position:absolute;left:50%;top:2.2vh;transform:translateX(-50%);display:flex;border-radius:8px;overflow:hidden;font-weight:800;font-size:2.6vh;box-shadow:0 4px 14px rgba(0,0,0,.5)}
      #sb span{padding:.5vh 1.4vh;font-variant-numeric:tabular-nums;white-space:nowrap}
      #sb .r{background:#c0392b}#sb .s{background:#111}#sb .b{background:#2b5fc0}#sb .t{background:#000;color:#e2c46f}
      #sb .n{font-weight:700;font-size:2.2vh;display:flex;align-items:center}
      #wm{position:absolute;right:2vh;bottom:2vh;height:8vh;opacity:.85}
      #card{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:1.6vh;text-align:center;padding:0 6vw}
      #card img{height:18vh}#card b{font-size:6vh;line-height:1.1}#card span{font-size:2.6vh;color:rgba(255,255,255,.72)}#card i{font-style:normal;font-size:3.4vh;color:#e2c46f;font-variant-numeric:tabular-nums}
    </style>`;
    sd.body.innerHTML = `<div id="tvm-s"><canvas></canvas><div id="sb"><span class="r n"></span><span class="r">0</span><span class="s">–</span><span class="b">0</span><span class="b n"></span><span class="t">00:00</span></div><img id="wm" alt=""><div id="card"><img alt=""><b></b><span></span><i></i></div></div>`;
    try { sd.getElementById('wm').src = assetUrl('crest'); sd.querySelector('#card img').src = assetUrl('crest'); } catch (e) { /* sin escudo */ }
    streamer.sig = '';
  }
  const cv = sd.querySelector('#tvm-s canvas');
  const [w, h] = STREAM_SIZE[c.q];
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return true;
}
/** El lienzo que se ve de la cancha (el del juego, o el de la 3D si está prendida). */
function streamSource(doc) {
  let best = null, area = 0;
  for (const cv of doc.querySelectorAll('.game-view canvas')) {
    if (!cv.width || !cv.height || cv.style.visibility === 'hidden' || !cv.offsetParent) continue;
    const a = cv.width * cv.height;
    if (a > area) { area = a; best = cv; }
  }
  return best;
}
const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
const setShow = (el, on, how) => { const d = on ? (how || '') : 'none'; if (el && el.style.display !== d) el.style.display = d; };
function streamTick() {
  /*
   * Esto corre 30 o 60 veces por segundo, en el proceso del juego: lo único que
   * hace por cuadro es UN drawImage. El lienzo de salida, su contexto, el lienzo
   * de la cancha y la config quedan guardados y se revisan una vez por segundo
   * (buscar el lienzo con `offsetParent` obliga a recalcular el diseño: por
   * cuadro sería un costo de verdad).
   */
  const t = performance.now();
  if (!streamer.out || t - streamer.cfgAt > 1000) {
    if (!streamOpen()) { stopStreamer(false); return; }
    streamer.cfgAt = t;
    streamer.cfg = streamCfg();
    const out = streamer.win.document.querySelector('#tvm-s canvas');
    if (out !== streamer.out) { streamer.out = out; streamer.g = out ? out.getContext('2d', { alpha: false }) : null; }
  }
  const c = streamer.cfg;
  const out = streamer.out;
  const g = streamer.g;
  if (!out || !g) return;
  const doc = gameDocument();
  if (!doc) return;
  const inMatch = state.view === 'game' || state.view === 'replay';
  if (!inMatch) streamer.src = null;
  else if (!streamer.src || !streamer.src.isConnected || t - streamer.srcAt > 1000) { streamer.srcAt = t; streamer.src = streamSource(doc); }
  const src = streamer.src;
  const waiting = !src && c.brb;
  if (src && src.width && src.height) {
    // Recorte al centro (zoom de transmisión) y «cubrir» el 16:9 sin deformar.
    const W = out.width, H = out.height;
    let sw = src.width / c.zoom, sh = src.height / c.zoom;
    if (sw / sh > W / H) sw = sh * (W / H); else sh = sw / (W / H);
    g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
  }
  const sd = streamer.win.document;
  const now = Date.now();
  if (now - streamer.lastHud < 500) return;
  streamer.lastHud = now;
  // Pantalla de espera.
  const card = sd.getElementById('card');
  setShow(card, waiting, 'flex');
  if (waiting) {
    const sig = `${c.brbTitle}|${c.brbText}|${c.brbBg}|${c.brbCrest}`;
    if (sig !== streamer.sig) {
      streamer.sig = sig;
      card.style.background = STREAM_BG[c.brbBg];
      setText(card.querySelector('b'), c.brbTitle);
      setText(card.querySelector('span'), c.brbText);
      setShow(card.querySelector('span'), !!c.brbText);
      setShow(card.querySelector('img'), c.brbCrest);
    }
    const clock = card.querySelector('i');
    setShow(clock, c.brbClock);
    if (c.brbClock) { const d = new Date(); setText(clock, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`); }
  }
  // Marcador.
  const sb = sd.getElementById('sb');
  const showSb = c.score && !!src;
  setShow(sb, showSb, 'flex');
  if (showSb) {
    const r = doc.querySelector('[data-hook="red-score"]'), bl = doc.querySelector('[data-hook="blue-score"]');
    const s = sb.children;
    setText(s[0], c.red); setShow(s[0], !!c.red, 'flex');
    setText(s[1], r ? r.textContent : '0');
    setText(s[3], bl ? bl.textContent : '0');
    setText(s[4], c.blue); setShow(s[4], !!c.blue, 'flex');
    setText(s[5], matchClock(doc) || '');
  }
  setShow(sd.getElementById('wm'), c.crest && !!src);
  if (!src && !waiting) { g.fillStyle = '#000'; g.fillRect(0, 0, out.width, out.height); }
}
/** Prende, apaga o reajusta la transmisión según la config. */
function syncStreamer() {
  const c = streamCfg();
  if (!c.on) { if (streamer.win || streamer.timer) stopStreamer(true); return; }
  if (!ensureStreamWindow(c)) return;
  if (streamer.timer && streamer.fps === c.fps) return;
  stopStreamer(false);
  const doc = gameDocument();
  const v = doc && doc.defaultView;
  if (!v) return;
  streamer.fps = c.fps;
  streamer.timer = v.setInterval(() => safe(streamTick), Math.round(1000 / c.fps));
}

/* ── Presets por cancha ──────────────────────────────────────────────────
   El mapa se reconoce por su nombre (el texto del estadio de HaxBall). Se mira
   una vez por estadio nuevo, no por cuadro. */
let currentMapName = '';
const mapNames = new WeakMap();
function mapNameOfStadium(st) {
  if (!st || typeof st !== 'object') return '';
  if (mapNames.has(st)) return mapNames.get(st);
  let name = '';
  try {
    for (const k of Object.keys(st)) {
      const v = st[k];
      if (typeof v === 'string' && v.trim() && v.length <= 80) { name = v.trim(); break; }
    }
  } catch (e) { name = ''; }
  mapNames.set(st, name);
  return name;
}
function mapPresetNow() {
  const all = (state.config && state.config.mapPresets) || {};
  return currentMapName && all[currentMapName] && typeof all[currentMapName] === 'object' ? all[currentMapName] : null;
}
/** Cambió el estadio: si cambia el preset que corresponde, se aplica y se rearma la cancha. */
function noteMapChange(stadium, view) {
  const name = mapNameOfStadium(stadium);
  if (name === currentMapName) return;
  const before = JSON.stringify(mapPresetNow());
  currentMapName = name;
  if (JSON.stringify(mapPresetNow()) !== before) {
    syncCanvasHotFlags();
    if (view) setTimeout(() => flushStadiumCache(view), 0);
  }
  if (qm && qm.panel && !qm.panel.hidden) safe(refreshQuickMenu);
}

function syncCanvasHotFlags() {
  syncTeamPick();
  flatGraphicsEnabled = !!(state.config && state.config.perf && state.config.perf.flatGraphics);
  const cfg = (state.config && state.config.visual) || {};
  visual.pitchLine = clampNum(cfg.pitchLine, 0.3, 4, 1);
  visual.discLine = clampNum(cfg.discLine, 0.3, 4, 1);
  visual.ballLine = clampNum(cfg.ballLine, 0.3, 4, 1);
  visual.ballSize = clampNum(cfg.ballSize, 0.5, 2, 1);
  visual.discSize = clampNum(cfg.discSize, 0.5, 2, 1);
  visual.lines = visual.pitchLine !== 1 || visual.discLine !== 1 || visual.ballLine !== 1;
  visual.sizes = visual.ballSize !== 1 || visual.discSize !== 1;
  // El preset de la cancha puesta (si tiene) manda sobre tamaños y grosores.
  const mp = mapPresetNow();
  if (mp) {
    visual.pitchLine = clampNum(mp.pitchLine, 0.3, 4, 1);
    visual.discLine = clampNum(mp.discLine, 0.3, 4, 1);
    visual.ballLine = clampNum(mp.ballLine, 0.3, 4, 1);
    visual.ballSize = clampNum(mp.ballSize, 0.5, 2, 1);
    visual.discSize = clampNum(mp.discSize, 0.5, 2, 1);
    visual.lines = visual.pitchLine !== 1 || visual.discLine !== 1 || visual.ballLine !== 1;
    visual.sizes = visual.ballSize !== 1 || visual.discSize !== 1;
  }

  visual.texture = lookfx.surfaceSpec(cfg.texture) ? cfg.texture : 'none';
  visual.crest = !!cfg.crest;
  visual.crestOpacity = clampNum(cfg.crestOpacity, 0.02, 0.9, 0.18);
  visual.crestSize = clampNum(cfg.crestSize, 0.15, 1.2, 0.45);
  visual.lineColor = lookfx.safeColor(cfg.lineColor);
  visual.postColor = lookfx.safeColor(cfg.postColor);
  visual.postStyle = ['metal', 'gold', 'neon', 'wood', 'glass', 'ball'].includes(cfg.postStyle) ? cfg.postStyle : 'default';
  visual.discOutline = lookfx.safeColor(cfg.discOutline);
  visual.ballOutline = lookfx.safeColor(cfg.ballOutline);
  const prevDisc = visual.discStyle;
  visual.discStyle = ['sphere', 'glass', 'neon', 'metal', 'bubble', 'target', 'stripes', 'gem', 'cartoon', 'dots'].includes(cfg.discStyle) || discArt.has(cfg.discStyle) ? cfg.discStyle : 'default';
  // Las formas pintadas viven en la textura del disco: si cambian, hay que rehacerla.
  if (prevDisc !== visual.discStyle && (discArt.has(prevDisc) || discArt.has(visual.discStyle))) {
    myTextureCanvas = null;
    safe(refreshAvatarTexture);
  }
  visual.bright = clampNum(cfg.pitchBright, 0.5, 1.5, 1) - 1;
  visual.contrast = clampNum(cfg.pitchContrast, 0.6, 1.6, 1);
  visual.light = ['vignette', 'spot', 'corners', 'stadium', 'sunset', 'night', 'stripes', 'cinema'].includes(cfg.pitchLight) ? cfg.pitchLight : '';
  visual.ownRingColor = lookfx.safeColor(cfg.ownRingColor);
  visual.ownRingAlpha = clampNum(cfg.ownRingAlpha, 0.02, 1, 0.3);
  visual.ownRingRadius = clampNum(cfg.ownRingRadius, 16, 80, 25);
  visual.ownRingSoft = clampNum(cfg.ownRingSoft, 0, 1, 0);
  visual.ownRing = !!visual.ownRingColor || Math.abs(visual.ownRingAlpha - 0.3) > 0.005 || visual.ownRingRadius !== 25 || visual.ownRingSoft > 0.01;
  visual.weather = ['rain', 'storm', 'snow', 'fog', 'dust', 'leaves', 'embers', 'fireflies', 'blizzard'].includes(cfg.pitchWeather) ? cfg.pitchWeather : '';
  visual.weatherAmount = clampNum(cfg.pitchWeatherAmount, 0.2, 1, 0.6);
  visual.score = ['white', 'team'].includes(cfg.pitchScore) ? cfg.pitchScore : '';
  visual.scoreOpacity = clampNum(cfg.pitchScoreOpacity, 0.06, 0.7, 0.16);
  visual.scoreStyle = ['ring', 'solid', 'outline', 'neon', 'badge', '3d'].includes(cfg.pitchScoreStyle) ? cfg.pitchScoreStyle : 'ring';
  visual.scoreFont = ['impact', 'mono', 'serif', 'round', 'outfit'].includes(cfg.pitchScoreFont) ? cfg.pitchScoreFont : 'default';
  visual.scoreSize = clampNum(cfg.pitchScoreSize, 0.5, 1.6, 1);
  visual.scorePos = clampNum(cfg.pitchScorePos, 0.25, 0.8, 0.5);
  visual.scoreMode = cfg.pitchScoreMode === 'always' ? 'always' : 'kickoff';
  visual.scoreAnim = ['zoom', 'slide', 'drop'].includes(cfg.pitchScoreAnim) ? cfg.pitchScoreAnim : 'rise';
  visual.scoreBurst = cfg.pitchScoreBurst !== false;
  visual.scoreColorR = lookfx.safeColor(cfg.pitchScoreColorR);
  visual.scoreColorB = lookfx.safeColor(cfg.pitchScoreColorB);
  visual.shadows = !!cfg.softShadows;
  visual.ballColor = lookfx.safeColor(cfg.ballColor);
  visual.lineGlow = !!cfg.lineGlow;
  // «Fútbol moderno» se sacó: quien la tenía queda con la clásica (ahora con foto).
  const ballStyle = cfg.ballStyle === 'panels' ? 'soccer' : cfg.ballStyle;
  visual.ballStyle = BALL_STYLES.includes(ballStyle) ? ballStyle : 'default';
  visual.ringStyle = ['double', 'dashed', 'crown', 'glow', 'dots', 'arrow'].includes(cfg.ringStyle) ? cfg.ringStyle : 'default';
  visual.ringColor = lookfx.safeColor(cfg.ringColor);
  visual.selfTrail = !!cfg.selfTrail;
  visual.selfTrailColor = lookfx.safeColor(cfg.selfTrailColor);
  visual.nameScale = clampNum(cfg.nameScale, 0.6, 2, 1);
  visual.nameColor = lookfx.safeColor(cfg.nameColor);
  visual.nameOutline = !!cfg.nameOutline;
  visual.nameFont = FONT_FAMILIES[cfg.nameFont] ? cfg.nameFont : 'default';
  visual.discFx = visual.shadows || visual.discStyle !== 'default' || visual.ballStyle !== 'default' || !!visual.ballColor || !!visual.discOutline || !!visual.ballOutline;
  visual.names = visual.nameScale !== 1 || !!visual.nameColor || visual.nameOutline || visual.nameFont !== 'default';
  syncProtoHooks();
  // Los nombres ya dibujados se rehacen con el aspecto nuevo (ver `refreshNameTextures`).
  const nameSig = `${visual.nameScale}|${visual.nameColor}|${visual.nameOutline}|${visual.nameFont}`;
  if (nameSig !== lastNameSig) {
    const first = lastNameSig === null;
    lastNameSig = nameSig;
    if (!first) safe(refreshNameTextures);
  }
}

/*
 * Los nombres en tiempo real.
 *
 * HaxBall no escribe el nombre en cada cuadro: lo dibuja UNA vez en un lienzo
 * propio de cada jugador y después pega ese lienzo. Sólo lo rehace si el nombre
 * cambia:
 *
 *   a.w != this.w && (this.w = a.w, this.jp())     // jp() = dibujar el nombre
 *
 * Por eso cambiar el color, el tamaño o la fuente no se veía hasta que el
 * jugador salía y volvía a entrar: nuestro gancho de `fillText` no tenía quién
 * lo llamara. Acá se le borra a cada ficha el nombre que tiene anotado, así en
 * el cuadro siguiente el propio juego lo vuelve a dibujar — pasando por el
 * gancho, ya con el aspecto nuevo. Corre sólo cuando cambia el ajuste.
 *
 * Las fichas están en un Map del renderer. Se reconocen por la forma: tienen
 * lienzos propios y NO son los jugadores de la sala (a esos no se les toca nada).
 */
let lastNameSig = null;
function refreshNameTextures() {
  const renderer = lastRenderer;
  const f = tracker.fields;
  if (!renderer || !f || !f.name) return;
  const players = new Set((tracker.room && tracker.room[f.players]) || []);
  if (real.room && real.room[f.players]) for (const p of real.room[f.players]) players.add(p);
  const isCtx = (v) => !!v && typeof v === 'object' && typeof v.fillText === 'function' && !!v.canvas;
  for (const key of Object.keys(renderer)) {
    const map = renderer[key];
    if (!(map instanceof Map) && !(map && typeof map.forEach === 'function' && typeof map.get === 'function')) continue;
    map.forEach((deco) => {
      if (!deco || typeof deco !== 'object' || players.has(deco)) return;
      if (typeof deco[f.name] !== 'string') return;
      let hasCanvas = false;
      for (const k of Object.keys(deco)) { if (isCtx(deco[k])) { hasCanvas = true; break; } }
      if (hasCanvas) deco[f.name] = null;
    });
  }
}

function flatOn() {
  return flatGraphicsEnabled;
}

/**
 * Patrón original → el mismo patrón aplanado a un color.
 *
 * Débil a propósito: las claves son los `CanvasPattern` del renderer de HaxBall,
 * y cuando se descarta la sala se los lleva el recolector con todo lo demás.
 */
const flatPatterns = new WeakMap();

/**
 * El texto de los nombres sobre las fichas, con el tamaño, color, contorno y
 * fuente que eligió el jugador. Sólo se llega acá con algo cambiado.
 */
function drawNameText(ctx, original, text, x, y, rest) {
  const font = ctx.font;
  const fill = ctx.fillStyle;
  const m = /^(.*?)(\d+(?:\.\d+)?)px\s+(.*)$/.exec(font);
  if (m) {
    const family = visual.nameFont !== 'default' ? FONT_FAMILIES[visual.nameFont] : m[3];
    ctx.font = `${m[1]}${(Number(m[2]) * visual.nameScale).toFixed(1)}px ${family}`;
  }
  try {
    if (visual.nameOutline) {
      const prevStroke = ctx.strokeStyle;
      const prevWidth = ctx.lineWidth;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
      ctx.strokeStyle = prevStroke;
      ctx.lineWidth = prevWidth;
    }
    if (visual.nameColor) ctx.fillStyle = visual.nameColor;
    return original.call(ctx, text, x, y, ...rest);
  } finally {
    ctx.font = font;
    ctx.fillStyle = fill;
  }
}

/** Texturas de jugador (canvas de 64×64): lo que distingue a una ficha de la cancha. */
const playerPatterns = new WeakSet();

/**
 * Lo que está esperando su `stroke()`: el disco que se acaba de armar y cómo
 * deshacer su agrandado. `kind`: `disc` (ficha) · `ball` · `post` (palos).
 */
const pend = { on: false, kind: '', k: 1, x: 0, y: 0, r: 0, mine: false, peer: '' };

/** > 0 mientras dibuja el propio cliente (ayudas, color de cancha): no se toca. */
let ownDraw = 0;

function installCanvasHooks(doc) {
  const view = doc && doc.defaultView;
  if (!view || hookedWindows.has(view)) return;
  const proto = view.CanvasRenderingContext2D && view.CanvasRenderingContext2D.prototype;
  if (!proto || !proto.fillText) return;
  hookedWindows.add(view);

  // --- Modo Gráficos Planos (Rendimiento) ---
  const hookEntry = { proto, view };
  const origShadowBlur = Object.getOwnPropertyDescriptor(proto, 'shadowBlur');
  if (origShadowBlur && origShadowBlur.set) {
    Object.defineProperty(proto, 'shadowBlur', {
      get: origShadowBlur.get,
      set: function (value) {
        if (flatOn() && ownDraw === 0) {
          origShadowBlur.set.call(this, 0);
        } else {
          origShadowBlur.set.call(this, value);
        }
      }
    });
  }

  if (origShadowBlur && origShadowBlur.set) hookEntry.sb = [origShadowBlur, Object.getOwnPropertyDescriptor(proto, 'shadowBlur')];

  const origShadowColor = Object.getOwnPropertyDescriptor(proto, 'shadowColor');
  if (origShadowColor && origShadowColor.set) {
    Object.defineProperty(proto, 'shadowColor', {
      get: origShadowColor.get,
      set: function (value) {
        if (flatOn() && ownDraw === 0) {
          origShadowColor.set.call(this, 'transparent');
        } else {
          origShadowColor.set.call(this, value);
        }
      }
    });
  }

  if (origShadowColor && origShadowColor.set) hookEntry.sc = [origShadowColor, Object.getOwnPropertyDescriptor(proto, 'shadowColor')];

  /*
   * ── La textura de la cancha ─────────────────────────────────────────────
   *
   * HaxBall arma los tres patrones (pasto, cemento, cemento2) UNA sola vez, en
   * el constructor del renderer:
   *
   *   this.tp = this.c.createPattern(m.sp, null)   ← images/grass.png
   *   this.Fo = this.c.createPattern(m.Eo, null)
   *   this.Do = this.c.createPattern(m.Co, null)
   *
   * y después dibuja la cancha con `fillStyle = this.tp; fill()`.
   *
   * O sea que aplanar en `createPattern` sólo servía si el interruptor ya estaba
   * puesto cuando se montó la sala: prenderlo jugando no cambiaba nada, y
   * apagarlo tampoco. Por eso acá se guarda la versión plana de cada patrón y el
   * cambio se hace en el `fill`, que es donde se usa. Prender y apagar funciona
   * en el acto, en los dos sentidos.
   *
   * Lo que NO se toca es el disco de cada jugador: HaxBall lo arma en un CANVAS
   * de 64×64 con las franjas del equipo y el avatar encima, y aplanarlo dejaría
   * a todos los jugadores de un color liso. Antes se lo salvaba por el tamaño
   * —«si no mide 64×64, aplanalo»—, y ahí estaba el bug del pasto: grass.png
   * también mide 64×64, así que la cancha entraba en la misma excepción y no se
   * aplanaba nunca. Ahora se distingue por lo que son: la cancha es un <img> y
   * el disco un <canvas>, y sólo un canvas tiene `getContext`.
   */
  const origCreatePattern = proto.createPattern;
  proto.createPattern = function (image, repetition) {
    const pattern = origCreatePattern.call(this, image, repetition);
    if (pattern && image && typeof image.getContext === 'function') {
      // La textura de un jugador (un canvas de 64×64): así se reconoce su disco.
      playerPatterns.add(pattern);
      if (textureMineHint === true) minePatterns.add(pattern);
      return pattern;
    }
    if (!pattern || !image) return pattern;

    try {
      const targetDoc = (this.canvas && this.canvas.ownerDocument) || doc;
      const temp = targetDoc.createElement('canvas');
      temp.width = 1;
      temp.height = 1;
      /*
       * La imagen ENTERA achicada a un píxel, que es su color promedio. Antes se
       * copiaba el píxel de arriba a la izquierda y la cancha quedaba del color
       * de una brizna suelta en vez del verde del pasto.
       */
      temp.getContext('2d').drawImage(image, 0, 0, 1, 1);
      flatPatterns.set(pattern, origCreatePattern.call(this, temp, 'repeat'));
    } catch {
      /* la imagen puede no estar decodificada todavía: se dibuja con textura */
    }
    return pattern;
  };

  const origFill = proto.fill;
  /*
   * `fill`, `stroke`, `fillText` y `strokeText` corren decenas de veces por cuadro
   * (cada ficha, la pelota, los palos). Van sin `...args`: eso armaba un arreglo
   * nuevo en cada llamada, miles por segundo, y el recolector de basura cortaba
   * cuadros para juntarlos. Se reenvía con la misma cantidad de argumentos que
   * llegó, porque `fill(undefined)` no es lo mismo que `fill()`.
   */
  const callFill = (ctx, n, a, b) => (n === 0 ? origFill.call(ctx) : n === 1 ? origFill.call(ctx, a) : origFill.call(ctx, a, b));
  proto.fill = function (a, b) {
    const n = arguments.length;
    if (probeCalls.on) probeCalls.fill++;
    // `WeakMap.get` con una cadena —un color— devuelve undefined y no tira, así
    // que no hace falta preguntar antes de qué tipo es el relleno.
    const flat = flatOn() && flatPatterns.get(this.fillStyle);
    if (!flat) return callFill(this, n, a, b);

    const before = this.fillStyle;
    this.fillStyle = flat;
    try {
      return callFill(this, n, a, b);
    } finally {
      this.fillStyle = before;
    }
  };

  const origCreateRadialGradient = proto.createRadialGradient;
  proto.createRadialGradient = function (x0, y0, r0, x1, y1, r1) {
    const grad = origCreateRadialGradient.call(this, x0, y0, r0, x1, y1, r1);
    // «Gráficos planos» aplana lo de HaxBall, no lo que pone el cliente (estilo
    // de ficha, textura de cancha): eso se sigue viendo con el modo prendido.
    if (flatOn() && ownDraw === 0) {
      const origAddColorStop = grad.addColorStop;
      grad.addColorStop = function (offset, color) {
        origAddColorStop.call(this, offset, 'transparent');
      };
    }
    return grad;
  };

  const origCreateLinearGradient = proto.createLinearGradient;
  proto.createLinearGradient = function (x0, y0, x1, y1) {
    const grad = origCreateLinearGradient.call(this, x0, y0, x1, y1);
    if (flatOn() && ownDraw === 0) {
      const origAddColorStop = grad.addColorStop;
      let firstColor = null;
      grad.addColorStop = function (offset, color) {
        if (!firstColor) firstColor = color;
        origAddColorStop.call(this, offset, firstColor);
      };
    }
    return grad;
  };

  /*
   * ── Líneas simples ──────────────────────────────────────────────────────
   *
   * TODO trazo pasa a 1 px, la pelota y los discos incluidos. Antes el ancho se
   * tocaba sólo si el trazo NO era negro, y el contorno de los discos y el de
   * la bocha son justamente negros: quedaban en su grosor original mientras las
   * líneas de la cancha se afinaban, o sea la mitad del efecto y encima
   * despareja.
   *
   * Es lo mismo que hace el cliente Zero, que lo resuelve en su copia del
   * bundle poniendo el ancho una vez por grupo de dibujo:
   *
   *     this.c.lineWidth = simple_lines ? 1 : 3    // cancha y el resto
   *     this.c.lineWidth = simple_lines ? 1 : 2    // antes del bucle de discos
   *
   * Nosotros no servimos el bundle, así que se hace en el `stroke`: sale el
   * mismo dibujo, y prende y apaga en caliente.
   *
   * El ancho va en unidades de mundo —el contexto ya viene escalado por el
   * zoom cuando se llama—, así que 1 acá es 1 allá.
   *
   * El blanqueo sigue siendo sólo para los trazos de color: un contorno blanco
   * alrededor de una pelota blanca no se ve, y el negro es lo que separa a los
   * discos del pasto.
   */
  const BLACK_STROKES = new Set(['#000000', '#000', 'black', 'rgba(0, 0, 0, 1)']);

  const origStroke = proto.stroke;
  // Ver `callFill`: mismo trato, sin arreglos por llamada.
  const callStroke = (ctx, n, p) => (n === 0 ? origStroke.call(ctx) : origStroke.call(ctx, p));
  const baseStroke = function (n, p) {
    if (!flatOn()) {
      // Grosor y colores propios. «Gráficos planos» manda sobre esto.
      if (!(visual.lines || visual.discFx || visual.lineColor || visual.lineGlow || peerFxOn) || ownDraw > 0) return callStroke(this, n, p);
      let mul = 1;
      let color = '';
      let overlay = false;
      let overlayStyle = '';
      let ballFx = false;
      let glow = '';
      if (pend.on) {
        if (pend.kind === 'ball') {
          mul = visual.ballLine;
          color = visual.ballOutline;
          ballFx = visual.ballStyle !== 'default' || !!visual.ballColor;
        } else if (pend.kind === 'disc') {
          mul = visual.discLine;
          color = visual.discOutline;
          // Tu estilo en tu ficha; el de cada uno de TL App en la suya.
          overlayStyle = pend.mine ? visual.discStyle : pend.peer;
          overlay = !!overlayStyle && overlayStyle !== 'default' && !discArt.has(overlayStyle);
        } else {
          mul = visual.pitchLine;
        }
      } else if (Math.abs(this.lineWidth - 3) < 0.01) {
        mul = visual.pitchLine; // las líneas de la cancha las dibuja HaxBall a 3
        if (visual.lineColor && lookfx.isLightLine(this.strokeStyle)) color = visual.lineColor;
        if (visual.lineGlow && lookfx.isLightLine(this.strokeStyle)) glow = color || this.strokeStyle;
      }
      // `ownDraw` arriba: el overlay rearma el círculo con un `arc`, y sin la guarda ese
      // `arc` volvía a entrar al gancho de fichas, agrandaba la ficha OTRA vez y el
      // `stroke` deshacía una sola: la escala se filtraba a todo lo que se dibuja después.
      if (overlay) {
        ownDraw++;
        try {
          lookfx.discOverlay(this, overlayStyle, pend.x, pend.y, pend.r, origStroke);
        } finally {
          ownDraw--;
        }
      }
      if (ballFx) {
        ownDraw++;
        try {
          lookfx.ballOverlay(this, visual.ballStyle, pend.x, pend.y, pend.r, origStroke, visual.ballColor, ballFx3dOn ? ballFx3d : null);
        } finally {
          ownDraw--;
        }
      }
      if (glow) {
        // Brillo de neón: la línea se dibuja dos veces, ancha y tenue abajo, y la normal arriba.
        // Va dentro del caché de la cancha, así que se paga una vez por invalidación.
        const w0 = this.lineWidth;
        const s0 = this.strokeStyle;
        const a0 = this.globalAlpha;
        ownDraw++;
        try {
          this.strokeStyle = glow;
          this.globalAlpha = a0 * 0.18;
          this.lineWidth = w0 * mul * 4;
          callStroke(this, n, p);
          this.globalAlpha = a0 * 0.35;
          this.lineWidth = w0 * mul * 2;
          callStroke(this, n, p);
        } finally {
          ownDraw--;
          this.lineWidth = w0;
          this.strokeStyle = s0;
          this.globalAlpha = a0;
        }
      }
      if (mul === 1 && !color) return callStroke(this, n, p);
      const prevWidth = this.lineWidth;
      const prevStyle = color ? this.strokeStyle : null;
      this.lineWidth = prevWidth * mul;
      if (color) {
        this.strokeStyle = color;
        // Con un contorno de color elegido, nunca por debajo de 1 píxel de pantalla:
        // más fino se desvanece y el color parece no andar.
        const px = 1 / (freeCam.zoom || 1);
        if (this.lineWidth < px) this.lineWidth = px;
      }
      try {
        return callStroke(this, n, p);
      } finally {
        this.lineWidth = prevWidth;
        if (color) this.strokeStyle = prevStyle;
      }
    }

    // Con gráficos planos tu estilo de ficha (metal, vidrio…) se ve igual: es
    // del cliente, no de HaxBall.
    if (pend.on && ownDraw === 0) {
      const dStyle = pend.kind === 'disc' ? (pend.mine ? visual.discStyle : pend.peer) : '';
      const discFx = !!dStyle && dStyle !== 'default' && !discArt.has(dStyle);
      const ballFx = pend.kind === 'ball' && (visual.ballStyle !== 'default' || !!visual.ballColor);
      if (discFx || ballFx) {
        ownDraw++;
        try {
          if (discFx) lookfx.discOverlay(this, dStyle, pend.x, pend.y, pend.r, origStroke);
          else lookfx.ballOverlay(this, visual.ballStyle, pend.x, pend.y, pend.r, origStroke, visual.ballColor, ballFx3dOn ? ballFx3d : null);
        } finally {
          ownDraw--;
        }
      }
    }

    const style = this.strokeStyle;
    const width = this.lineWidth;
    const recolor = typeof style === 'string' && !BLACK_STROKES.has(style);

    /*
     * Gráficos planos deja todo en 1 px, pero lo que el jugador ELIGIÓ a mano
     * (grosor y color de contorno de pelota, fichas y líneas) tiene que ganar:
     * no cuesta nada de rendimiento y antes se ignoraba sin decir nada.
     */
    let mul = 1;
    let custom = '';
    if (ownDraw === 0) {
      if (pend.on) {
        if (pend.kind === 'ball') { mul = visual.ballLine; custom = visual.ballOutline; }
        else if (pend.kind === 'disc') { mul = visual.discLine; custom = visual.discOutline; }
        else mul = visual.pitchLine;
      } else if (Math.abs(width - 3) < 0.01) {
        mul = visual.pitchLine;
        if (visual.lineColor && lookfx.isLightLine(style)) custom = visual.lineColor;
      }
    }
    this.lineWidth = mul;
    if (custom) {
      this.strokeStyle = custom;
      const px = 1 / (freeCam.zoom || 1);
      if (this.lineWidth < px) this.lineWidth = px;
    } else if (recolor) this.strokeStyle = '#FFFFFF';
    try {
      return callStroke(this, n, p);
    } finally {
      this.lineWidth = width;
      if (recolor || custom) this.strokeStyle = style;
    }
  };

  proto.stroke = function (p) {
    const n = arguments.length;
    if (probeCalls.on) probeCalls.stroke++;
    if (!pend.on) return baseStroke.call(this, n, p);
    const k = pend.k, x = pend.x, y = pend.y;
    try {
      return baseStroke.call(this, n, p);
    } finally {
      pend.on = false;
      // Se deshace el agrandado de este disco: la escala se hizo alrededor de
      // su centro y se saca igual, así el resto del cuadro no se entera.
      if (k !== 1) {
        this.translate(x, y);
        this.scale(1 / k, 1 / k);
        this.translate(-x, -y);
      }
    }
  };

  /*
   * ── Tamaño de la ficha ──────────────────────────────────────────────────
   *
   * El disco de un jugador se arma con `arc()` y el relleno es la textura del
   * equipo con el avatar. En vez de tocar el radio —y que la textura quede
   * del tamaño viejo— se agranda TODO el dibujo del disco alrededor de su
   * centro, y se deshace en el `stroke()` que cierra ese disco.
   */
  const origArc = proto.arc;
  proto.arc = function (x, y, r, a0, a1, ccw) {
    if (probeCalls.on) probeCalls.arc++;
    /*
     * El anillo gris de tu ficha: HaxBall lo arma con un arco de radio 25, blanco
     * y al 30 %, justo antes de los discos. Se lo reemplaza por el propio y se
     * deja el trazo vacío, así el `stroke` que viene después no dibuja nada.
     */
    if (visual.ownRing && ownDraw === 0 && r === 25 && a1 > 6.28 && this.strokeStyle === '#ffffff' && Math.abs(this.globalAlpha - 0.3) < 0.01) {
      ownDraw++;
      try {
        lookfx.drawOwnRing(this, x, y, visual.ownRingRadius, visual.ownRingColor, visual.ownRingAlpha, visual.ownRingSoft);
      } finally {
        ownDraw--;
      }
      this.beginPath();
      return undefined;
    }
    if ((visual.sizes || visual.lines || visual.discFx || peerFxOn) && ownDraw === 0 && playerPatterns.has(this.fillStyle)) {
      // Red de seguridad: si el disco anterior quedó agrandado y su `stroke` nunca
      // llegó, se deshace acá. Sin esto la escala se acumulaba y corría todo lo que
      // se dibujaba después (puntos del mapa, pelota, fichas de otros).
      if (pend.on && pend.k !== 1) {
        this.translate(pend.x, pend.y);
        this.scale(1 / pend.k, 1 / pend.k);
        this.translate(-pend.x, -pend.y);
        pend.on = false;
      }
      // En la tapa de una ficha de la vista 3D (canvas `__tvmFlat`) el tamaño y la
      // sombra los pone la 3D: acá iban dobles (ficha recortada y sombra pintada encima).
      const flat3d = !!(this.canvas && this.canvas.__tvmFlat);
      const k = flat3d ? 1 : visual.discSize;
      // La sombra va antes de agrandar: se agranda junto con la ficha.
      if (visual.shadows && !flat3d) softShadow(this, x, y, r, false);
      pend.on = true;
      pend.kind = 'disc';
      pend.k = k;
      pend.x = x;
      pend.y = y;
      pend.r = r;
      // Los estilos de ficha son sólo para la tuya (o para todas si el juego
      // no nos dice cuál es la tuya: ver `ownerVerdictSeen`).
      pend.mine = !ownerVerdictSeen || minePatterns.has(this.fillStyle);
      // Si no es la tuya y es de alguien de TL App con un estilo de los que van encima.
      pend.peer = pend.mine ? '' : (peerPatStyle.get(this.fillStyle) || '');
      if (k !== 1) {
        this.translate(x, y);
        this.scale(k, k);
        this.translate(-x, -y);
      }
    }
    return origArc.call(this, x, y, r, a0, a1, ccw);
  };

  /* --- Hook de Avatar ---
   *
   * Además de dibujar la imagen, acá se resuelven dos cosas que necesita el
   * avatar animado y que sólo se saben en este punto:
   *
   *   · Si la textura que se está armando es la TUYA. El parche del bundle
   *     avisa dos líneas después, cuando ya no hay ningún texto que mirar, así
   *     que el veredicto se deja anotado en `lastTextureMine`.
   *   · Cómo son las franjas del equipo. En este instante la textura las tiene
   *     pintadas y todavía no tiene el avatar encima: es el único momento en el
   *     que se pueden copiar limpias.
   */
  const originalFillText = proto.fillText;
  const NO_REST = Object.freeze([]);
  proto.fillText = function (text, x, y, maxW) {
    const nArgs = arguments.length;
    if (probeCalls.on) probeCalls.text++;
    const esTextura = this.canvas && this.canvas.width === 64 && this.canvas.height === 64;
    // De quién es esta textura, si es de alguien de TL App (se consume acá).
    const texNick = esTextura ? textureNick : null;
    if (esTextura) textureNick = null;
    if (esTextura && (avatarImage || gifOn())) {
      try {
        /*
         * Quién es el dueño manda; el texto es el plan B.
         *
         * El texto solo era el bug: dos jugadores con el mismo avatar tenían la
         * misma textura a los ojos del cliente, así que la imagen se le ponía a
         * los dos. Con `textureOwner` la pregunta pasa a ser por id de jugador,
         * que es único en la sala y no lo puede copiar nadie. Ver `patchSelf` en
         * game-patch.js y `textureOwner` acá arriba para cuándo vale `null`.
         */
        const porTexto = myAvatarTexts().has(String(text));
        /*
         * El dueño se CONSUME: vale para esta textura y para ninguna otra.
         *
         * Sin esto, un `fillText` sobre cualquier otro canvas de 64×64 que no
         * venga de `sr()` —hoy no hay ninguno, mañana quién sabe— se llevaría el
         * veredicto de la textura anterior, que es el peor error posible acá:
         * silencioso y a favor de pintar de más.
         */
        const deQuienEs = textureOwner;
        textureOwner = null;
        const mia = deQuienEs !== null
          ? deQuienEs
          : (porTexto || this.canvas === myTextureCanvas);
        lastTextureMine = mia;
        if (mia) {
          if (porTexto) myTextureCanvas = this.canvas;
          keepAvatarBase(this);
          paintDiscArt(this);
          // Con GIF se dibuja el primer cuadro: es lo que se ve hasta que la
          // animación arranca, y lo que queda si el parche no aplicó.
          if (gifOn()) this.drawImage(gifSheet, 0, 0, 64, 64, 0, 0, 64, 64);
          else this.drawImage(avatarImage, 0, 0, 64, 64);
          return undefined;
        }
      } catch {}
    } else if (esTextura && discArt.has(visual.discStyle)) {
      // Forma pintada sin imagen de avatar: se decide igual de quién es la
      // textura y, si es tuya, se pinta debajo del número que sigue.
      const deQuienEs = textureOwner;
      textureOwner = null;
      const mia = deQuienEs !== null
        ? deQuienEs
        : (myAvatarTexts().has(String(text)) || this.canvas === myTextureCanvas);
      lastTextureMine = mia;
      if (mia) { if (deQuienEs === null) myTextureCanvas = this.canvas; safe(paintDiscArt, this); }
    } else if (esTextura) {
      lastTextureMine = false;
    }
    // La forma de ficha de otro de TL App, en SU textura, debajo de su número.
    if (texNick && !lastTextureMine) {
      const st = peerDiscOf(texNick);
      if (discArt.has(st)) safe(paintDiscArt, this, st, texNick);
      const glow = clubGlowFor(texNick);
      // Y su foto, como la tuya en tu ficha: en lugar del texto del avatar.
      const img = peerAvatarImg(texNick);
      // Su efecto de encima (burbuja, vidrio, neón…) también va EN su textura,
      // que se arma una vez: verlo no cuesta nada por cuadro.
      const ov = PEER_OVERLAY.has(st) ? st : '';
      if (img) {
        ownDraw++;
        try { this.drawImage(img, 0, 0, 64, 64); } finally { ownDraw--; }
        if (ov) safe(bakePeerOverlay, this, ov);
        if (glow) safe(paintClubGlow, this);
        return undefined;
      }
      if (ov) {
        if (glow) safe(paintClubGlow, this);
        const out = nArgs > 3 ? originalFillText.call(this, text, x, y, maxW) : originalFillText.call(this, text, x, y);
        safe(bakePeerOverlay, this, ov);
        return out;
      }
      if (glow) safe(paintClubGlow, this);
    }
    if (!esTextura && isGoalAnnounce(text, this)) return undefined;
    if (visual.names && !esTextura && ownDraw === 0) {
      return drawNameText(this, originalFillText, text, x, y, nArgs > 3 ? [maxW] : NO_REST);
    }
    return nArgs > 3 ? originalFillText.call(this, text, x, y, maxW) : originalFillText.call(this, text, x, y);
  };

  /** El efecto de ficha de otro, pintado una vez en su textura de 64×64. */
  function bakePeerOverlay(ctx, style) {
    ownDraw++;
    try {
      ctx.save();
      // Algunos estilos rellenan el trazado del disco: se arma el círculo de la textura.
      ctx.beginPath();
      ctx.arc(32, 32, 32, 0, Math.PI * 2);
      lookfx.discOverlay(ctx, style, 32, 32, 32, origStroke);
      ctx.restore();
    } finally { ownDraw--; }
  }

  // El cartel de gol también puede llevar contorno: se saca igual que el relleno.
  const originalStrokeText = proto.strokeText;
  proto.strokeText = function (text, x, y, maxW) {
    if (isGoalAnnounce(text, this)) return undefined;
    return arguments.length > 3 ? originalStrokeText.call(this, text, x, y, maxW) : originalStrokeText.call(this, text, x, y);
  };

  /*
   * Acá vivían los hooks del "motor de tracking": `drawImage` para los discos,
   * `arc` para la pelota y un envoltorio de `requestAnimationFrame` para cerrar
   * el cuadro. Se fueron enteros y a propósito:
   *
   *   · Nunca corrían. `installCanvasHooks` se llama sólo desde
   *     `loadAvatarImage`, que corta antes si no hay imagen de avatar VIP — o
   *     sea que el motor existía únicamente para los VIP con avatar propio.
   *   · Aunque corrieran, del canvas salen posiciones y nunca nombres, así que
   *     el gol no podía tener autor.
   *   · Envolver `requestAnimationFrame` acá peleaba con el limitador de cuadros
   *     (`installFrameLimiter`), que envuelve la misma función.
   *
   * Ahora el estado sale del propio juego, ya con nombres: ver `installTracking`
   * y el parche del minimapa en `game-patch.js`.
   */
  hookEntry.arc = [origArc, proto.arc];
  hookEntry.fill = [origFill, proto.fill];
  hookEntry.stroke = [origStroke, proto.stroke];
  hookEntry.shadowBlur = hookEntry.sb ? hookEntry.sb[1] : null;
  hookEntry.shadowColor = hookEntry.sc ? hookEntry.sc[1] : null;
  protoHooks.push(hookEntry);
  syncProtoHooks();
}

/**
 * HaxBall rehace la textura del disco sólo cuando CAMBIA el avatar, así que una
 * imagen nueva no se vería hasta el próximo cambio. Se fuerza con
 * /clear_avatar + /avatar: los dos avisos que eso escribe en el chat los tapa
 * `watchChatLog` durante la ventana de silencio.
 */
let avatarNoiseUntil = 0;

/**
 * Pinta tu forma de ficha (disc-art.js) en la textura de 64×64 de tu disco,
 * antes del número. Corre sólo cuando HaxBall rehace esa textura: en la partida
 * no cuesta nada. Las del club esperan al escudo; cuando llega, se rehace.
 */
// Los dorados del escudo se arman fuera del dibujo de la textura: también van protegidos.
discArt.setGuard((fn) => { ownDraw++; try { return fn(); } finally { ownDraw--; } });

function paintDiscArt(ctx, style = visual.discStyle, nick = '') {
  if (!discArt.has(style)) return;
  /*
   * `ownDraw` arriba: lo que dibuja el cliente no pasa por los ganchos de
   * «Gráficos planos» ni de «Líneas simples». Sin esto, con gráficos planos los
   * degradados de la forma salían transparentes o de un solo color (sin las
   * sombras y con el brillo lleno: se veían mucho más claras que en
   * Personalización), y con líneas simples los trazos quedaban de 1 px.
   */
  ownDraw++;
  try {
    // paint() guarda y restaura el estado del lienzo: el número sale igual que siempre.
    // Las del club esperan al escudo: cuando llega, se rehace la textura (la tuya o la del otro).
    const ready = nick
      ? () => { const rec = discObjs.get(nick); if (rec) rec.obj.__tvmRedo = 1; }
      : () => { myTextureCanvas = null; safe(refreshAvatarTexture); };
    discArt.paint(ctx, style, 32, 32, 32, ready);
  } finally {
    ownDraw--;
  }
}

/*
 * Tu foto de avatar para los demás de TL App: la misma que se ve en tu ficha
 * (ya recortada), en 64×64 y JPG (unos 4 KB). Se manda sólo si cambió; el
 * proceso principal la sube firmada (presence.js). Sin foto, se manda null.
 */
let sharedAvatar = null;
function shareMyAvatar() {
  let data = '';
  if (avatarImage) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d');
      x.fillStyle = '#000';
      x.fillRect(0, 0, 64, 64);
      x.drawImage(avatarImage, 0, 0, 64, 64);
      for (const q of [0.86, 0.72, 0.55]) { data = c.toDataURL('image/jpeg', q); if (data.length <= 12000) break; }
      if (data.length > 12000) data = '';
    } catch (e) { data = ''; }
  }
  if (data === sharedAvatar) return;
  sharedAvatar = data;
  ipcRenderer.send('game:my-avatar', data || null);
}

function refreshAvatarTexture() {
  safe(shareMyAvatar);
  const doc = gameDocument();
  const face = currentAvatarText();
  if (!doc || !chatInput(doc) || !face) return;

  avatarNoiseUntil = Date.now() + 2000;
  refreshChatWatcher();
  sendChat(doc, '/clear_avatar');
  setTimeout(() => sendChat(doc, `/avatar ${face}`), 80);
  setTimeout(refreshChatWatcher, 2100);
}

/**
 * Un lote de moderación no se pisa con otro: son varios cuadros abriéndose y
 * cerrándose sobre el mismo documento, y dos series a la vez se roban los
 * botones entre sí.
 */
let moderating = false;

/**
 * Echa o banea a todos, o a un equipo.
 *
 * @param {'kick'|'ban'} action
 * @param {'red'|'blue'|'spec'} [team] sin esto, la sala entera
 */
async function moderateAll(action, team) {
  const doc = gameDocument();
  if (!doc || moderating) return;

  if (!isAdmin(doc)) {
    notify('Necesitás ser admin de la sala', 'err');
    return;
  }

  /*
   * Se anotan los NOMBRES, no las filas.
   *
   * Cada expulsión rehace la lista de jugadores, así que las filas que uno
   * guardó al principio quedan fuera del documento a la segunda vuelta: el clic
   * derecho sobre una fila huérfana no llega a ninguna parte. La fila se vuelve
   * a buscar por nombre antes de cada paso, y el que ya se fue se saltea.
   */
  /*
   * Que el cajón no aparezca no es lo mismo que que esté vacío, y confundirlos
   * fue justamente lo que hizo que este error tardara en verse: durante meses
   * las teclas por equipo contestaron «no hay jugadores» estando la sala llena.
   * Si HaxBall vuelve a cambiar cómo arma el panel, esto lo va a decir.
   */
  if (team && !doc.querySelector(TEAM_LISTS[team])) {
    notify('No encontré la lista de ese equipo', 'err');
    log('error', `no está el cajón del equipo (${TEAM_LISTS[team]})`, 'sala');
    return;
  }

  const targets = playerRows(doc, team)
    .filter((row) => !isSelfRow(row))
    .map(rowNick)
    .filter(Boolean);

  if (!targets.length) {
    notify('No hay jugadores para moderar');
    return;
  }

  moderating = true;
  let done = 0;
  try {
    for (const nick of targets) {
      const row = playerRows(doc, team).find((r) => rowNick(r) === nick);
      if (!row) continue; // se fue solo mientras tanto
      if (await moderateOne(doc, row, action)) done++;
    }
  } catch (err) {
    // Nadie espera esta promesa —sale de un clic o de un atajo—, así que un
    // throw suelto acá terminaría en un unhandledRejection y en nada más.
    log('error', err && err.message ? err.message : String(err), 'sala');
  } finally {
    moderating = false;
    safe(closeModDialogs, doc);
  }

  if (done) {
    notify(`${action === 'ban' ? 'Baneados' : 'Expulsados'}: ${done}`, 'ok');
    log('info', `${action} en lote (${team || 'todos'}): ${done} jugadores`, 'sala');
  } else {
    notify('No se pudo moderar a nadie', 'err');
  }
}

/* ------------------------------------------------------------------ *
 * Avatar
 * ------------------------------------------------------------------ *
 * HaxBall guarda el avatar fijo en localStorage (clave `avatar`, 2 caracteres)
 * y lo cambia en caliente con el comando /avatar. No hay otra forma de cambiarlo
 * en caliente: rotando los cuadros con ese comando se ve animado.
 *
 * Eso trae dos molestias, las dos sólo del lado del jugador (el comando no
 * viaja a la sala):
 *
 *   · HaxBall se escribe "Avatar set" en el chat por cada cambio. Lo filtra
 *     `watchChatLog`.
 *   · El comando se manda por el mismo <input> del chat, así que pisaba lo que
 *     estabas escribiendo. Ahora la animación espera a que sueltes el chat, y
 *     por las dudas `sendChat` guarda y repone el borrador.
 */
const MIN_AVATAR_MS = 500;
let avatarTimer = null;
let avatarIndex = 0;

function chatInput(doc) {
  return doc.querySelector('.chatbox-view-contents > .input input[type="text"]');
}

/* ── Los botones del chat ───────────────────────────────────────────────── *
 *
 * Dos cosas que se querían a mano y no enterradas en Ajustes: callar el sonido
 * del chat y poner emojis. Van pegados al `<input>` de HaxBall, que es donde se
 * los busca.
 *
 * El mute NO recarga el juego: escribe el ajuste `sound_chat` del propio
 * HaxBall por `applyGameSettingsLive`, que lo cambia en caliente y además lo
 * guarda en la config del cliente (ver el envoltorio del setter en
 * `buildLiveSettingsIndex`). Es el mismo interruptor que el de Ajustes, así que
 * los dos siempre dicen lo mismo.                                           */

const CHAT_TOOLS_STYLE = 'tvm-chat-tools-style';

const EMOJIS = [
  '😀', '😂', '😅', '😊', '😉', '😍', '😎', '🤔', '😐', '😴',
  '😢', '😭', '😡', '🤡', '💀', '👀', '🙈', '🤝', '👏', '🙏',
  '👍', '👎', '💪', '🔥', '⭐', '✨', '💯', '❤️', '💔', '🎉',
  '⚽', '🥅', '🧤', '🏆', '🥇', '🎯', '🚀', '🐐', '🤖', '👑'
];

function chatInputBox(doc) {
  return doc.querySelector('.chatbox-view-contents > .input');
}

/** ¿Está sonando el chat? Sale del ajuste del juego, no de una copia nuestra. */
function chatSoundOn(doc) {
  const index = liveSettings(doc);
  const entry = index && index.get('sound_chat');
  if (!entry) return true;
  try {
    return entry.get() !== false;
  } catch {
    return true;
  }
}

function ensureChatToolsStyle(doc) {
  if (doc.getElementById(CHAT_TOOLS_STYLE)) return;
  const style = doc.createElement('style');
  style.id = CHAT_TOOLS_STYLE;
  style.textContent = `
    .chatbox-view-contents > .input { display: flex; align-items: center; }
    .chatbox-view-contents > .input input[type="text"] { flex: 1 1 auto; min-width: 0; }
    .tvm-chattools { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; position: relative; }
    .tvm-chatbtn {
      background: none; border: 0; cursor: pointer; padding: 2px 4px;
      font-size: 15px; line-height: 1; opacity: .65; color: inherit;
    }
    .tvm-chatbtn:hover { opacity: 1; }
    .tvm-chatbtn.is-off { opacity: .35; }
    .tvm-emojis {
      position: absolute; bottom: 100%; right: 0; margin-bottom: 6px; z-index: 30;
      display: grid; grid-template-columns: repeat(10, 1fr); gap: 2px;
      padding: 6px; border-radius: 8px; width: max-content; max-width: 320px;
      background: #1b1b22; border: 1px solid rgba(255,255,255,.14);
      box-shadow: 0 8px 24px rgba(0,0,0,.45);
    }
    .tvm-emojis[hidden] { display: none; }
    .tvm-emoji { background: none; border: 0; cursor: pointer; font-size: 17px; line-height: 1; padding: 3px; border-radius: 5px; }
    .tvm-emoji:hover { background: rgba(255,255,255,.12); }
  `;
  (doc.head || doc.documentElement).appendChild(style);
}

/**
 * Mete el emoji donde está el cursor y devuelve el foco al chat.
 *
 * Se respeta la posición del cursor a propósito: pegarlo siempre al final
 * obliga a reescribir el mensaje si el emoji iba en el medio.
 */
function insertInChat(doc, text) {
  const input = chatInput(doc);
  if (!input) return;
  const view = doc.defaultView;
  const value = String(input.value || '');
  const start = Number.isInteger(input.selectionStart) ? input.selectionStart : value.length;
  const end = Number.isInteger(input.selectionEnd) ? input.selectionEnd : value.length;

  setInputValue(view, input, value.slice(0, start) + text + value.slice(end));
  input.focus();
  try {
    const caret = start + text.length;
    input.setSelectionRange(caret, caret);
  } catch { /* el input puede haberse recreado */ }
}

/**
 * Cuelga los botones del chat. Es idempotente: HaxBall rehace este DOM cada vez
 * que se entra o se sale de una sala, y esto se llama en cada cambio de vista.
 */
function mountChatTools(doc) {
  const box = chatInputBox(doc);
  if (!box || box.querySelector('.tvm-chattools')) return;

  ensureChatToolsStyle(doc);

  const tools = doc.createElement('div');
  tools.className = 'tvm-chattools';

  /* ── Emojis ── */
  const panel = doc.createElement('div');
  panel.className = 'tvm-emojis';
  panel.hidden = true;

  for (const emoji of EMOJIS) {
    const item = doc.createElement('button');
    item.type = 'button';
    item.className = 'tvm-emoji';
    item.textContent = emoji;
    item.addEventListener('click', (e) => {
      e.preventDefault();
      insertInChat(doc, emoji);
      panel.hidden = true;
    });
    panel.appendChild(item);
  }

  const emojiBtn = doc.createElement('button');
  emojiBtn.type = 'button';
  emojiBtn.className = 'tvm-chatbtn';
  emojiBtn.textContent = '😀';
  emojiBtn.title = 'Emojis';
  emojiBtn.addEventListener('click', (e) => {
    e.preventDefault();
    panel.hidden = !panel.hidden;
    if (panel.hidden) {
      const input = chatInput(doc);
      if (input) input.focus();
    }
  });

  /* ── Sonido del chat ── */
  const muteBtn = doc.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'tvm-chatbtn';

  const paintMute = () => {
    const on = chatSoundOn(doc);
    muteBtn.textContent = on ? '🔔' : '🔕';
    muteBtn.title = on ? 'Silenciar el sonido del chat' : 'Volver a escuchar el chat';
    muteBtn.classList.toggle('is-off', !on);
  };

  muteBtn.addEventListener('click', (e) => {
    e.preventDefault();
    const next = chatSoundOn(doc) ? '0' : '1';
    applyGameSettingsLive(doc, { sound_chat: next });
    paintMute();
    const input = chatInput(doc);
    if (input) input.focus();
  });
  paintMute();

  tools.append(panel, emojiBtn, muteBtn);
  box.appendChild(tools);
  watchChatToolsDismiss(doc);
}

/**
 * Un clic afuera cierra la grilla, como cualquier menú.
 *
 * Se registra UNA vez por documento y busca el panel abierto en el momento, en
 * vez de quedarse con el de esta pasada: el chat se rehace varias veces por
 * sesión, y un oyente por montaje sería una pila de oyentes apuntando a nodos
 * que ya no existen.
 */
function watchChatToolsDismiss(doc) {
  if (doc.__tvmChatDismiss) return;
  doc.__tvmChatDismiss = true;
  doc.addEventListener('mousedown', (e) => {
    const open = doc.querySelector('.tvm-emojis:not([hidden])');
    if (!open) return;
    const tools = open.parentElement;
    if (tools && !tools.contains(e.target)) open.hidden = true;
  });
}

/** ¿Está escribiendo? Con foco en el chat o algo tipeado, no lo interrumpimos. */
function isTyping(doc) {
  const input = chatInput(doc);
  if (!input) return false;
  return doc.activeElement === input || String(input.value || '').trim() !== '';
}

/**
 * Manda un texto por el chat de HaxBall.
 *
 * Guarda y repone el borrador: los comandos automáticos usan el mismo input y
 * sin esto le borraban al jugador el mensaje a medio escribir. El envío es
 * síncrono —HaxBall lee el valor durante el propio keydown—, así que reponerlo
 * inmediatamente después es seguro.
 */
function sendChat(doc, text, { keepDraft = true } = {}) {
  const input = chatInput(doc);
  if (!input) return false;
  const view = doc.defaultView;
  const draft = keepDraft ? String(input.value || '') : '';
  const caret = keepDraft ? input.selectionStart : 0;

  setInputValue(view, input, text);
  input.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }));

  if (draft) {
    setInputValue(view, input, draft);
    try {
      input.setSelectionRange(caret, caret);
    } catch { /* el input puede haberse recreado */ }
  }
  return true;
}

function stopAvatar() {
  clearInterval(avatarTimer);
  avatarTimer = null;
  avatarIndex = 0;
  /*
   * Media segundo de gracia al apagar.
   *
   * El aviso del último `/avatar` puede estar todavía en camino —y `disconnect()`
   * TIRA los cambios que el observador no alcanzó a procesar—, así que con el
   * temporizador ya en null no lo tapaba nadie y quedaba uno suelto en el chat
   * cada vez que apagabas la animación.
   */
  avatarNoiseUntil = Math.max(avatarNoiseUntil, Date.now() + 500);
  refreshChatWatcher();
}

/** @param {string} frames Cada "cuadro" es un carácter o emoji. */
function startAvatar(frames, intervalMs) {
  stopAvatar();
  const list = avatarFrames(frames);
  if (list.length < 2) return;

  const every = Math.max(MIN_AVATAR_MS, Number(intervalMs) || 700);
  avatarTimer = setInterval(() => {
    const doc = gameDocument();
    if (!doc || !chatInput(doc)) return; // fuera de sala no hay nada que animar
    if (isTyping(doc)) return; // el chat es tuyo mientras escribís
    // Cada cuadro pasa por el mismo recorte que usa HaxBall: un emoji con
    // modificador ocupa más de dos unidades y llegaría partido.
    sendChat(doc, `/avatar ${haxball.clampAvatar(list[avatarIndex % list.length])}`);
    avatarIndex++;
  }, every);

  // Con la animación andando hay que filtrar los "Avatar set" del chat.
  refreshChatWatcher();
  log('info', `Avatar animado: ${list.length} cuadros cada ${every} ms`, 'avatar');
}

/**
 * Parte el texto en cuadros. Se usa `Intl.Segmenter` porque un emoji compuesto
 * (una bandera, o uno con modificador de tono) son varios code points y con
 * `[...texto]` se partía al medio, mandando basura al chat.
 */
function avatarFrames(frames) {
  return haxball.graphemes(frames);
}

/** Aplica el avatar fijo ahora mismo, si estamos dentro de una sala. */
function applyStaticAvatar() {
  const face = haxball.clampAvatar(state.config.avatar?.static);
  const doc = gameDocument();
  if (!doc || !chatInput(doc)) return;
  sendChat(doc, `/avatar ${face}`);
}

/** Arranca o detiene la animación según lo que diga la config. */
function syncAvatar() {
  invalidateAvatarTextsCache();
  const avatar = state.config.avatar || {};
  if (avatar.animated && avatarFrames(avatar.frames).length >= 2) {
    startAvatar(avatar.frames, avatar.intervalMs);
  } else {
    stopAvatar();
  }
}

function attachHotkeys(doc) {
  // El foco casi siempre está dentro del iframe, así que escuchamos en los dos.
  // Las opciones tienen que ser las MISMAS al sacar y al poner: un `remove` sin
  // el `capture` no saca nada y se irían apilando manejadores.
  doc.removeEventListener('keydown', onKeyDown, HOTKEY_OPTS);
  doc.addEventListener('keydown', onKeyDown, HOTKEY_OPTS);
  doc.removeEventListener('keyup', onKeyUp, HOTKEY_OPTS);
  doc.addEventListener('keyup', onKeyUp, HOTKEY_OPTS);
  attachChatCommands(doc);
  attachChatCommands(doc);
  // El cartel de teclas mira lo mismo, pero sin tocar el evento.
  watchKeystrokes(doc);
}

/* ------------------------------------------------------------------ *
 * Comandos propios del cliente
 * ------------------------------------------------------------------ *
 *   /anim ⚽🔥⭐   → avatar animado con esos cuadros
 *   /anim off      → lo detiene
 *   /tvm           → recuerda los comandos
 *
 * Antes esto se enganchaba al <input> del chat en cuanto aparecía un documento
 * de juego nuevo. Pero el chat no existe hasta que entrás a una sala, así que
 * el listener nunca llegaba a colgarse y `/anim` viajaba tal cual a la sala:
 * el bot del host respondía "comando desconocido".
 *
 * Ahora escucha en el documento, en fase de captura, así que funciona sin
 * importar cuándo se monte el chat y corre antes que el manejador de HaxBall.
 */
const COMMANDS = /^\/(anim|tvm)\b\s*(.*)$/i;
const commandDocs = new WeakSet();

function attachChatCommands(doc) {
  if (!doc || commandDocs.has(doc)) return;
  commandDocs.add(doc);
  safe(attachSlashHelp, doc);

  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;

    const input = event.target;
    if (!input || input !== chatInput(doc)) return;

    const match = String(input.value || '').trim().match(COMMANDS);
    if (!match) return;

    event.preventDefault();
    event.stopPropagation();
    // El comando no tiene que llegar a la sala.
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    setInputValue(doc.defaultView, input, '');
    safe(runCommand, match[1].toLowerCase(), match[2].trim());
  }, true);
}

/* ── Ayuda de comandos: escribir «/» en el chat ────────────────────────────
 *
 * Al escribir `/` arriba del chat aparece la lista de comandos de HaxBall (y los
 * del cliente), que se va filtrando mientras seguís escribiendo. Flechas para
 * moverse, Tab o click para completar. Enter manda lo que escribiste, igual que
 * siempre: esto nunca envía nada por su cuenta.
 *
 * Sólo existe mientras el texto del chat empieza con «/»; el resto del tiempo no
 * hay nada en pantalla ni escuchando más de lo necesario.
 */
const SLASH_COMMANDS = [
  { name: 'avatar', args: '<texto>', text: 'Pone tu avatar (hasta 2 caracteres).' },
  { name: 'clear_avatar', args: '', text: 'Borra tu avatar.' },
  { name: 'colors', args: '<equipo> <ángulo> <texto> <colores…>', text: 'Cambia los colores de un equipo.', host: true },
  { name: 'set_password', args: '<clave>', text: 'Pone una contraseña a la sala.', host: true },
  { name: 'clear_password', args: '', text: 'Saca la contraseña de la sala.', host: true },
  { name: 'clear_bans', args: '', text: 'Limpia todos los baneos.', host: true },
  { name: 'kick_ratelimit', args: '<mín> <ritmo> <ráfaga>', text: 'Límite de expulsiones seguidas.', host: true },
  { name: 'recaptcha', args: '<on|off>', text: 'Pide o no el captcha para entrar.', host: true },
  { name: 'store', args: '', text: 'Guarda el estadio actual para usarlo después.' },
  { name: 'checksum', args: '', text: 'Muestra si el estadio es de fábrica o su checksum.' },
  { name: 'extrapolation', args: '<ms>', text: 'Extrapolación local (de -200 a 1000 ms).' },
  { name: 'handicap', args: '<ms>', text: 'Ping extra a propósito (de 0 a 300 ms).' },
  { name: 'anim', args: '<emojis|off>', text: 'Avatar animado del cliente: /anim ⚽🔥', club: true },
  { name: 'tvm', args: '', text: 'Ayuda de los comandos del cliente.', club: true }
];
const slashDocs = new WeakSet();

function attachSlashHelp(doc) {
  if (!doc || slashDocs.has(doc)) return;
  slashDocs.add(doc);
  const view = doc.defaultView;
  let box = null;
  let items = [];
  let index = 0;

  const ensureBox = () => {
    if (box && box.isConnected) return box;
    if (!doc.getElementById('tvm-slash-style')) {
      const style = doc.createElement('style');
      style.id = 'tvm-slash-style';
      style.textContent = `
        #tvm-slash { position: fixed; z-index: 99999; max-height: 42vh; overflow-y: auto; padding: 6px; box-sizing: border-box;
          background: rgba(14,18,32,.97); border: 1px solid rgba(255,255,255,.14); border-radius: 12px;
          box-shadow: 0 14px 40px -12px rgba(0,0,0,.7); font: 13px "Segoe UI", system-ui, sans-serif; color: #e8ecf8; }
        #tvm-slash .tvm-sl { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 6px 10px; border-radius: 8px; cursor: pointer; }
        #tvm-slash .tvm-sl.is-on { background: rgba(255,255,255,.1); }
        #tvm-slash .tvm-sl b { font-family: Consolas, "Courier New", monospace; font-weight: 700; color: #fff; white-space: nowrap; }
        #tvm-slash .tvm-sl i { font-style: normal; font-family: Consolas, "Courier New", monospace; color: #8f9abd; white-space: nowrap; }
        #tvm-slash .tvm-sl span { margin-left: auto; padding-left: 12px; color: #aab3cf; text-align: right; }
        #tvm-slash .tvm-sl em { font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase;
          padding: 1px 6px; border-radius: 99px; background: rgba(255,181,74,.18); color: #ffb54a; white-space: nowrap; }
        #tvm-slash .tvm-sl em.club { background: rgba(90,170,255,.18); color: #7bb8ff; }
        #tvm-slash .tvm-hint { padding: 4px 10px 6px; font-size: 11px; color: #8f9abd; }`;
      (doc.head || doc.documentElement).append(style);
    }
    box = doc.createElement('div');
    box.id = 'tvm-slash';
    box.addEventListener('mousedown', (e) => {
      e.preventDefault(); // el chat no pierde el foco
      const row = e.target.closest('.tvm-sl');
      if (row) pick(Number(row.dataset.i));
    });
    doc.body.append(box);
    return box;
  };

  const hide = () => {
    items = [];
    if (box) box.remove();
    box = null;
  };

  const place = (input) => {
    const rect = input.getBoundingClientRect();
    box.style.left = `${Math.max(8, rect.left)}px`;
    box.style.width = `${Math.min(view.innerWidth - 16, Math.max(rect.width, 440))}px`;
    box.style.bottom = `${Math.max(8, view.innerHeight - rect.top + 6)}px`;
  };

  const paint = (input) => {
    ensureBox();
    box.replaceChildren();
    items.forEach((cmd, i) => {
      const row = doc.createElement('div');
      row.className = 'tvm-sl' + (i === index ? ' is-on' : '');
      row.dataset.i = String(i);
      const name = doc.createElement('b');
      name.textContent = '/' + cmd.name;
      row.append(name);
      if (cmd.args) {
        const args = doc.createElement('i');
        args.textContent = cmd.args;
        row.append(args);
      }
      if (cmd.host || cmd.club) {
        const tag = doc.createElement('em');
        tag.textContent = cmd.host ? 'host' : 'cliente';
        if (cmd.club) tag.className = 'club';
        row.append(tag);
      }
      const text = doc.createElement('span');
      text.textContent = cmd.text;
      row.append(text);
      box.append(row);
    });
    const hint = doc.createElement('div');
    hint.className = 'tvm-hint';
    hint.textContent = '↑↓ moverse · Tab completar · «host» = solo el host o admin';
    box.append(hint);
    place(input);
    const on = box.querySelector('.is-on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  };

  const refresh = () => {
    const input = chatInput(doc);
    if (!input || doc.activeElement !== input) return hide();
    const value = String(input.value || '');
    const m = /^\/([a-z_]*)$/i.exec(value);
    if (!m) return hide();
    const q = m[1].toLowerCase();
    const starts = SLASH_COMMANDS.filter((c) => c.name.startsWith(q));
    const next = starts.length ? starts : SLASH_COMMANDS.filter((c) => c.name.includes(q));
    if (!next.length || (next.length === 1 && next[0].name === q && !next[0].args)) return hide();
    const keep = items[index] && items[index].name;
    items = next;
    const at = keep ? items.findIndex((c) => c.name === keep) : -1;
    index = at >= 0 ? at : 0;
    paint(input);
  };

  const pick = (i) => {
    const input = chatInput(doc);
    const cmd = items[i];
    if (!input || !cmd) return;
    setInputValue(view, input, '/' + cmd.name + (cmd.args ? ' ' : ''));
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* sin selección */ }
    input.focus();
    hide();
  };

  doc.addEventListener('input', (e) => {
    if (e.target && e.target === chatInput(doc)) refresh();
  }, true);
  doc.addEventListener('focusout', (e) => {
    if (e.target && e.target === chatInput(doc)) hide();
  }, true);
  doc.addEventListener('keydown', (e) => {
    if (!box || !items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      index = (index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      paint(chatInput(doc));
    } else if (e.key === 'Tab') {
      // En captura y cortando acá: HaxBall usa Tab para entrar y salir del chat.
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      pick(index);
    } else if (e.key === 'Escape') {
      hide();
    }
  }, true);
}

function runCommand(name, args) {
  if (name === 'tvm') {
    notify('Comandos: /anim ⚽🔥 para animar el avatar · /anim off para parar');
    return;
  }

  // /anim
  if (!args || /^(off|stop|no)$/i.test(args)) {
    stopAvatar();
    ipcRenderer.send('game:avatar-saved', { animated: false });
    notify('Avatar animado detenido', 'ok');
    return;
  }

  const frames = avatarFrames(args);
  if (frames.length < 2) {
    notify('Poné al menos dos cuadros: /anim ⚽🔥', 'err');
    return;
  }

  startAvatar(args, state.config.avatar?.intervalMs);
  ipcRenderer.send('game:avatar-saved', { animated: true, frames: args });
  notify(`Avatar animado: ${frames.join(' ')}`, 'ok');
}

/* ------------------------------------------------------------------ *
 * 5 · Overlay
 * ------------------------------------------------------------------ */

/**
 * Arriba a la derecha vive la botonera de HaxBall (`.game-view > .buttons`,
 * 35 px pegados al borde) y, en la sala, los botones Rec/Link/Leave. El overlay
 * arrancaba en top:14px y quedaba justo encima. Se corre debajo cuando hay algo
 * que esquivar.
 */
const POSITIONS = {
  'top-left': (offset) => `top:${offset}px;left:14px;`,
  'top-right': (offset) => `top:${offset}px;right:14px;`,
  'bottom-left': () => 'bottom:14px;left:14px;',
  'bottom-right': () => 'bottom:14px;right:14px;'
};

/**
 * Alto que ocupa la botonera de la partida, más aire. Se calcula con la misma
 * escala que usa el tema para dibujarla: con el HUD agrandado, un número fijo
 * se quedaba corto y el overlay volvía a taparla.
 */
function hudClearance() {
  const hud = Math.min(1.4, Math.max(0.8, Number(state.config.appearance.hudScale) || 1));
  // 8 arriba + padding + alto del botón + bordes + 8 de aire
  return Math.round(18 + 40 * hud);
}

let overlayEl = null;
/** Nodos de texto de cada fila: se actualizan sin tocar la estructura. */
const overlayValues = new Map();

/**
 * El overlay se construye una sola vez y después sólo se le cambian los nodos
 * de texto. Nada de innerHTML por segundo ni de backdrop-filter: un desenfoque
 * encima del canvas obliga a recomponer el cuadro entero del juego.
 */
function buildOverlay() {
  if (!document.body) return;
  if (overlayEl) overlayEl.remove();
  overlayValues.clear();
  overlayEl = null;

  const cfg = state.config.overlay;
  if (!cfg.enabled) return;

  const p = currentPalette();

  overlayEl = document.createElement('div');
  overlayEl.id = 'tvm-overlay';
  overlayEl.style.cssText = `
    position:fixed;z-index:2147482000;pointer-events:none;
    contain:layout style paint;
    font-family:Bahnschrift,'Segoe UI',system-ui,sans-serif;
    font-size:12px;line-height:1.35;color:${p.text};
    transition:opacity .25s ease, top .2s ease;
  `;

  const card = document.createElement('div');
  card.style.cssText = `
    min-width:126px;padding:9px 11px;border-radius:12px;
    background:linear-gradient(160deg,${rgbaOf(p.panelTop, 0.95)},${rgbaOf(p.bg, 0.96)});
    border:1px solid ${rgbaOf(p.accent, 0.42)};
    box-shadow:0 10px 28px rgba(0,0,0,.55);
  `;

  const title = document.createElement('div');
  title.textContent = 'TL App';
  title.style.cssText = `font-weight:700;letter-spacing:.16em;font-size:10px;color:${p.accent};margin-bottom:6px;`;
  card.append(title);

  const rows = [
    ['fps', 'FPS', cfg.showFps],
    ['ping', 'Ping', cfg.showPing],
    ['latency', 'Entrada', cfg.showLatency],
    ['netlat', 'Tecla→red', cfg.showLatency],
    ['session', 'Sesión', cfg.showSession],
    ['clock', 'Hora', cfg.showClock]
  ];

  for (const [key, label, enabled] of rows) {
    if (!enabled) continue;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:12px;justify-content:space-between;font-variant-numeric:tabular-nums';

    const name = document.createElement('span');
    name.textContent = label;
    name.style.color = p.dim;

    const value = document.createElement('span');
    value.style.fontWeight = '600';
    const node = document.createTextNode('—');
    value.append(node);
    overlayValues.set(key, node);

    row.append(name, value);
    card.append(row);
  }

  overlayEl.append(card);
  document.body.append(overlayEl);
  positionOverlay();
  paintOverlayVisibility();
  paintOverlay();
}

function positionOverlay() {
  if (!overlayEl) return;
  const place = POSITIONS[state.config.overlay.position] || POSITIONS['top-right'];
  // Sólo hay botones que esquivar mientras jugás o estás en la sala.
  const crowded = state.view === 'game' || state.view === 'room';
  const rules = place(crowded ? hudClearance() : 14);
  overlayEl.style.top = '';
  overlayEl.style.bottom = '';
  overlayEl.style.left = '';
  overlayEl.style.right = '';
  for (const rule of rules.split(';')) {
    const [prop, value] = rule.split(':');
    if (prop && value) overlayEl.style[prop.trim()] = value.trim();
  }
}

function paintOverlayVisibility() {
  if (!overlayEl) return;
  const visible = state.overlayVisible && state.config.overlay.enabled;
  overlayEl.style.opacity = visible ? String(state.config.overlay.opacity) : '0';
  overlayEl.style.transform = visible ? 'scale(1)' : 'scale(.94)';
  // Al aparecer sale con los números del momento, no con los de cuando se escondió.
  if (visible) paintOverlay();
}

/** Escribe sólo si el texto cambió: un write igual también invalida pintura. */
function setValue(key, text) {
  const node = overlayValues.get(key);
  if (node && node.nodeValue !== text) node.nodeValue = text;
}

function paintOverlay() {
  // Escondido no se escribe nada: cada texto nuevo es trabajo para el hilo del juego.
  if (!overlayEl || !(state.overlayVisible && state.config.overlay.enabled)) return;
  setValue('fps', state.fps ? String(state.fps) : '—');
  setValue('ping', state.ping == null ? '—' : `${state.ping} ms`);
  setValue('latency', latency.text);
  setValue('netlat', latency.netText);
  setValue('session', clock((Date.now() - state.startedAt) / 1000));
  setValue('clock', new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
}

function clock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

function rgbaOf(hex, alpha) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex).trim());
  if (!m) return hex;
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Los avisos los muestra la interfaz del cliente, no el juego. Antes había dos
 * sistemas de carteles —uno dibujado acá en el medio de la pantalla y otro en
 * la esquina de la app— y una misma acción sacaba los dos.
 */
function notify(message, kind = '') {
  ipcRenderer.send('game:toast', { message, kind });
}

/* ------------------------------------------------------------------ *
 * Cartel de teclas (keystrokes) · VIP
 * ------------------------------------------------------------------ *
 * Cuatro flechas y un botón de patear, encima de la cancha, que se encienden
 * mientras la tecla está apretada.
 *
 * ── Muestra ACCIONES, no teclas ────────────────────────────────────────────
 *
 * Ésta es la decisión que define todo lo demás. Un cartel que dibuja «W A S D»
 * miente en cuanto alguien juega con las flechas, y HaxBall deja atar VARIAS
 * teclas a la misma acción (`player_keys` es `{ código: acción }`, y de fábrica
 * ya trae `ArrowUp` y `KeyW` las dos en `Up`). Así que la celda no es una tecla:
 * es una dirección, y se prende con cualquiera de las que estén atadas a ella.
 *
 * De ahí sale el resto:
 *
 *   · El mapa se lee del `player_keys` vivo, que es el que está usando el
 *     juego, y no de `config.keys` —que puede estar vacío, que quiere decir
 *     «los que tenga HaxBall».
 *   · Cada acción cuenta las teclas que la tienen apretada, no un booleano. Con
 *     `ArrowUp` y `KeyW` apretadas a la vez, soltar una sola no apaga la flecha.
 *
 * ── Por qué está en el documento de ARRIBA ─────────────────────────────────
 *
 * Como el overlay: la cancha es un canvas que se redibuja entero por cuadro y
 * cualquier cosa metida adentro del iframe entra en ese trabajo. Acá arriba es
 * una capa aparte que el compositor mueve sola.
 */

/** Lo que se dibuja, en orden de grilla. `null` es un hueco. */
const KEYSTROKE_CELLS = [
  [null, 'Up', null],
  ['Left', 'Down', 'Right']
];

/**
 * El dibujo de cada celda, en una caja de 24×24.
 *
 * Cada flecha son dos trazos: el palo, y la punta como una sola línea quebrada
 * que PASA por el extremo. Dibujar la punta como dos segmentos sueltos desde el
 * extremo deja el vértice sin unir —`stroke-linejoin` no une trazos distintos—
 * y a 20 px se le ve el escalón.
 */
const KEYSTROKE_ICONS = {
  Up: 'M12 18.5V5.5M6.4 11.1 12 5.5l5.6 5.6',
  Down: 'M12 5.5V18.5M6.4 12.9 12 18.5l5.6-5.6',
  Left: 'M18.5 12H5.5M11.1 6.4 5.5 12l5.6 5.6',
  Right: 'M5.5 12H18.5M12.9 6.4 18.5 12l-5.6 5.6'
};

let keysEl = null;
/** Acción → el nodo de su celda, para prenderla sin volver a buscarla. */
const keysCells = new Map();
/** Acción → los códigos de tecla que la tienen apretada AHORA. */
const keysHeld = new Map();
/** Código de tecla → acción, tal como lo tiene puesto el juego. */
let keysMap = {};

/** ¿Se dibuja? Necesita el rol activo, no sólo la casilla marcada. */
function keystrokesOn() {
  const cfg = (state.config.vip || {}).keystrokes;
  return !!(cfg && cfg.enabled);
}

/** El color del encendido: el elegido, o el acento del tema. */
function keystrokeColor() {
  const chosen = ((state.config.vip || {}).keystrokes || {}).color;
  return /^#[0-9a-f]{6}$/i.test(String(chosen || '')) ? chosen : currentPalette().accent;
}

/**
 * Relee qué tecla hace qué.
 *
 * Sale del localStorage del juego y no de `config.keys`: ahí un mapa vacío
 * significa «los que tenga HaxBall», y el cartel tiene que mostrar los que el
 * jugador está usando de verdad.
 */
function readKeyMap() {
  keysMap = haxball.parseKeys(readStorage(haxball.KEYS_KEY)) || haxball.DEFAULT_KEYS;
}

function buildKeystrokes() {
  if (keysEl) keysEl.remove();
  keysCells.clear();
  keysHeld.clear();
  keysEl = null;
  if (!document.body || !keystrokesOn()) return;

  readKeyMap();
  const cfg = state.config.vip.keystrokes;
  const scale = Math.min(1.6, Math.max(0.7, Number(cfg.scale) || 1));
  const side = Math.round(38 * scale);
  const gap = Math.round(5 * scale);
  const p = currentPalette();

  keysEl = document.createElement('div');
  keysEl.id = 'tvm-keystrokes';
  keysEl.style.cssText = `
    position:fixed;z-index:2147481900;pointer-events:none;
    /*
     * El valor "paint" NO va en contain: recorta a los hijos contra la caja del
     * cartel, y la luz de las teclas del borde es una sombra que se sale 14 px
     * para afuera — con recorte quedaba cortada en seco contra el canto.
     *
     * will-change lo saca a su propia capa del compositor. Sin eso, encender una
     * tecla ensucia la capa del documento de arriba, que ocupa la ventana entera
     * y está justo encima de la cancha.
     */
    contain:layout style;
    will-change:transform;
    display:flex;flex-direction:column;align-items:center;gap:${gap}px;
  `;

  const makeRow = () => {
    const row = document.createElement('div');
    row.style.cssText = `display:flex;gap:${gap}px;`;
    return row;
  };

  const radius = Math.round(9 * scale);
  const color = keystrokeColor();
  // Con las animaciones apagadas el encendido es instantáneo. No se pierde nada:
  // la luz sigue estando, sólo que sin los 90 ms de subida.
  const fade = state.config.appearance.animations ? 'transition:opacity .09s linear;' : '';

  /*
   * Cada tecla son DOS cajas: la apagada, que se dibuja una vez y no se toca
   * nunca más, y la encendida encima con `opacity:0`. Prender es subirle la
   * opacidad — y nada más.
   *
   * Ésta es la parte que importa de todo el cartel. La primera versión cambiaba
   * `background`, `border-color`, `color` y `box-shadow` con una transición, y
   * las cuatro son propiedades de PINTURA: cada cuadro de esa animación obliga a
   * volver a rasterizar la celda, sombra difuminada de 14 px incluida. Y en este
   * juego las direcciones se tocan y se sueltan varias veces por segundo, así
   * que la animación no terminaba nunca: era un rerasterizado permanente encima
   * de la cancha, y ahí se iban los cuadros.
   *
   * Con la capa aparte, la versión encendida se rasteriza UNA vez al construir
   * el cartel y después el compositor sólo la mezcla con más o menos opacidad,
   * sin repintar nada. Es la misma regla que el resto del cliente sigue desde
   * hace rato y que yo me salteé (ver el encabezado de `app.css`).
   */
  const makeCell = (action, width) => {
    const cell = document.createElement('div');
    cell.style.cssText = `
      position:relative;
      width:${width}px;height:${side}px;border-radius:${radius}px;
      display:flex;align-items:center;justify-content:center;
      background:${rgbaOf(p.bg, 0.5)};
      border:1px solid ${rgbaOf(p.text, 0.22)};
      color:${rgbaOf(p.text, 0.82)};
    `;

    const glow = document.createElement('div');
    glow.style.cssText = `
      position:absolute;
      /* -1 px para tapar exactamente el borde de la caja apagada, que si no se
         asoma por debajo del encendido. */
      inset:-1px;border-radius:${radius + 1}px;
      background:${rgbaOf(color, 0.34)};
      border:1px solid ${color};
      box-shadow:0 0 14px ${rgbaOf(color, 0.75)}, inset 0 0 12px ${rgbaOf(color, 0.35)};
      opacity:0;
      /* Que se rasterice una vez y quede en su propia capa del compositor. */
      will-change:opacity;
      ${fade}
    `;
    cell.append(glow);
    // Lo que se guarda es la capa encendida: es lo único que se toca al pintar.
    if (action) keysCells.set(action, glow);
    return cell;
  };

  for (const line of KEYSTROKE_CELLS) {
    const row = makeRow();
    for (const action of line) {
      if (!action) {
        // Un hueco del mismo tamaño: la flecha de arriba tiene que quedar
        // centrada sobre la de abajo, y sin esto se apoya contra la izquierda.
        const hole = document.createElement('div');
        hole.style.cssText = `width:${side}px;height:${side}px;`;
        row.append(hole);
        continue;
      }
      const cell = makeCell(action, side);
      cell.append(keystrokeIcon(KEYSTROKE_ICONS[action], scale));
      row.append(cell);
    }
    keysEl.append(row);
  }

  if (cfg.showKick) {
    const wide = side * 3 + gap * 2;
    const kick = makeCell('Kick', wide);
    kick.append(kickIcon(scale));
    keysEl.append(kick);
  }

  keysEl.addEventListener('pointerdown', (e) => safe(startKeystrokeDrag, e));
  document.body.append(keysEl);
  placeKeystrokes();
  // Reconstruirlo mientras se está acomodando no puede apagarle el modo mover:
  // cambiar el color o el tamaño desde el panel rehace el cartel entero.
  setKeystrokesMoveMode(keysMoving);
  paintKeystrokes();
}

/** Una flecha. Trazo grueso y puntas redondeadas, como el resto de los iconos. */
function keystrokeIcon(path, scale) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(Math.round(20 * scale)));
  svg.setAttribute('height', String(Math.round(20 * scale)));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // Posicionado para que quede POR ENCIMA de la capa encendida: entre un
  // elemento posicionado y uno que no lo está, gana el posicionado sin importar
  // el orden del DOM, y la luz le pasaba por arriba al dibujo.
  svg.style.cssText = 'position:relative;';
  svg.innerHTML = `<path d="${path}"/>`;
  return svg;
}

/**
 * El símbolo de patear: la pelota saliendo, con las marcas del golpe atrás.
 *
 * Un dibujo y no la letra de la tecla, por lo mismo que las flechas: patear se
 * puede tener en X, en espacio, en Ctrl o en Shift —de fábrica están las cuatro
 * a la vez— así que no hay ninguna letra que sea «la» tecla de patear.
 *
 * Las marcas van en abanico y de largos distintos. Antes eran tres rayas rectas,
 * paralelas y del mismo largo, y a este tamaño eso no se lee como un golpe: se
 * lee como el icono de un menú al lado de un círculo.
 */
function kickIcon(scale) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 34 24');
  svg.setAttribute('width', String(Math.round(30 * scale)));
  svg.setAttribute('height', String(Math.round(21 * scale)));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // Igual que las flechas: posicionado para quedar arriba de la luz.
  svg.style.cssText = 'position:relative;';
  svg.innerHTML =
    '<circle cx="23.5" cy="12" r="6.6"/>' +
    '<path d="M11.5 7.4h3.4M5.5 12h9M11.5 16.6h3.4"/>';
  return svg;
}

/** La posición es porcentaje del viewport: ver el comentario en `store.js`. */
function placeKeystrokes() {
  if (!keysEl) return;
  const cfg = state.config.vip.keystrokes;
  keysEl.style.left = `${Math.min(97, Math.max(0, Number(cfg.x) || 0))}%`;
  keysEl.style.top = `${Math.min(97, Math.max(0, Number(cfg.y) || 0))}%`;
}

/** Repinta todas las celdas según lo que esté apretado. */
function paintKeystrokes() {
  for (const action of keysCells.keys()) paintKeystroke(action);
}

/**
 * Prender o apagar una tecla.
 *
 * Una sola propiedad, y a propósito: `opacity` la resuelve el compositor sin
 * repintar nada. Todo el aspecto del encendido ya está dibujado en la capa de
 * arriba desde que se construyó el cartel (ver `makeCell`).
 */
function paintKeystroke(action) {
  const glow = keysCells.get(action);
  if (!glow) return;
  const on = (keysHeld.get(action) || new Set()).size > 0;
  const value = on ? '1' : '0';
  // Escribir el mismo valor también invalida estilo: se mira antes.
  if (glow.style.opacity !== value) glow.style.opacity = value;
}

/**
 * Una tecla se apretó o se soltó.
 *
 * @param {string} code   `event.code`, que es la tecla FÍSICA — que es con lo
 *                        que HaxBall arma `player_keys`.
 * @param {boolean} down
 */
function trackKey(code, down) {
  if (!keysEl) return;
  const action = keysMap[code];
  if (!action || !keysCells.has(action)) return;

  let held = keysHeld.get(action);
  if (!held) keysHeld.set(action, (held = new Set()));

  const before = held.size;
  if (down) held.add(code);
  else held.delete(code);
  // Sólo se repinta cuando la celda cambia de estado: con la tecla apretada,
  // `keydown` se repite decenas de veces por segundo.
  if ((before > 0) !== (held.size > 0)) paintKeystroke(action);
}

/** Al perder el foco no llega ningún `keyup`: se apaga todo o quedan prendidas. */
function releaseAllKeys() {
  if (!keysEl) return;
  for (const held of keysHeld.values()) held.clear();
  paintKeystrokes();
}

/**
 * Escucha en un documento.
 *
 * En captura y sin tocar el evento: esto MIRA lo que pasa, no lo decide. Un
 * `preventDefault()` acá dejaría al jugador sin poder moverse.
 */
const keyWatched = new WeakSet();

function watchKeystrokes(doc) {
  if (!doc || keyWatched.has(doc)) return;
  keyWatched.add(doc);
  doc.addEventListener('keydown', (e) => safe(trackKey, e.code, true), true);
  doc.addEventListener('keyup', (e) => safe(trackKey, e.code, false), true);
  // Voz: la tecla de «apretar para hablar» también vale con el foco en la cancha.
  // Sólo se mira; el juego recibe la tecla igual. Escribiendo en el chat no cuenta.
  doc.addEventListener('keydown', (e) => safe(voicePttKey, e, true), true);
  doc.addEventListener('keyup', (e) => safe(voicePttKey, e, false), true);
  const w = doc.defaultView;
  if (w) w.addEventListener('blur', () => { if (voicePttDown) { voicePttDown = false; ipcRenderer.send('game:voice-ptt', false); } });
}

let voicePttDown = false;
function voicePttKey(e, down) {
  const v = state.config && state.config.voice;
  if (!v || v.mode === 'open' || !v.pttKey || e.code !== v.pttKey) return;
  if (down && (e.repeat || voicePttDown)) return;
  const t = e.target;
  if (down && t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (!down && !voicePttDown) return;
  voicePttDown = down;
  ipcRenderer.send('game:voice-ptt', down);
}

/* ── Moverlo por la pantalla ───────────────────────────────────────────────
 *
 * Mientras dura el modo mover, el cartel recibe el puntero y se arrastra. El
 * cómo está en `makeDragger`, acá abajo, que lo comparte con el de música. */

let keysMoving = false;

/* ── Acomodar un cartel ─────────────────────────────────────────────────── *
 *
 * Son dos los carteles que se acomodan arrastrándolos —el de teclas y el de
 * música— y el gesto es exactamente el mismo, así que las dos piezas que lo
 * hacen están escritas una sola vez y se arman con el cartel que corresponda.
 */

/**
 * Terminar de acomodar con un clic en cualquier otro lado.
 *
 * Antes la única salida era volver al panel y tocar el mismo botón, que para
 * entonces podía estar diciendo cualquier cosa (ver el comentario de
 * `paintKeysMoveButton` en app.js). Un clic afuera es lo que hace cualquier cosa
 * que se acomoda, y de paso el modo no puede quedarse encendido sin que se note.
 *
 * La trampa que obliga a escribir esto: hay que escuchar en DOS documentos. El
 * cartel vive en el de arriba, pero todo lo que pasa sobre la cancha se lo queda
 * el iframe del juego y arriba no llega nada. Y el del juego se recrea en cada
 * recarga, así que se anotan para poder soltarlos y volver a engancharlos.
 *
 * @param {() => Element|null} getEl  el cartel, preguntado en el momento
 * @param {() => void} onOutside      qué hacer cuando el clic cayó afuera
 * @returns {(on: boolean) => void}   enciende y apaga la escucha
 */
function makeOutsideWatch(getEl, onOutside) {
  const docs = new Set();
  const handler = (event) => {
    const el = getEl();
    // El clic que agarra el cartel para arrastrarlo no es "afuera".
    if (el && event.target && el.contains(event.target)) return;
    onOutside();
  };

  return (on) => {
    for (const doc of docs) doc.removeEventListener('pointerdown', handler, true);
    docs.clear();
    if (!on) return;
    for (const doc of [document, gameDocument()]) {
      if (!doc || docs.has(doc)) continue;
      // En captura: el juego se queda con sus propios clics, y esto sólo mira.
      doc.addEventListener('pointerdown', handler, true);
      docs.add(doc);
    }
  };
}

const watchKeystrokesOutside = makeOutsideWatch(() => keysEl, () => {
  setKeystrokesMoveMode(false);
  ipcRenderer.send('keystrokes:move-off');
});

function setKeystrokesMoveMode(on) {
  keysMoving = !!on;
  watchKeystrokesOutside(keysMoving && !!keysEl);
  if (!keysEl) return;
  keysEl.style.pointerEvents = keysMoving ? 'auto' : 'none';
  keysEl.style.cursor = keysMoving ? 'move' : '';
  keysEl.style.outline = keysMoving ? `2px dashed ${keystrokeColor()}` : '';
  keysEl.style.outlineOffset = keysMoving ? '6px' : '';
}

/**
 * El arrastre.
 *
 * Va con PointerEvents y captura, y ése es el punto importante: el juego vive en
 * un iframe, así que apenas el mouse pasa por encima de la cancha los
 * `mousemove` se los queda el iframe y el documento de arriba deja de enterarse
 * — el cartel se quedaba pegado a mitad de camino. `setPointerCapture` redirige
 * todos los eventos del gesto al mismo elemento, pase por encima de lo que pase.
 *
 * @param {() => Element|null} getEl
 * @param {() => boolean} enabled  si el modo acomodar está puesto
 * @param {(at: {x:number, y:number}) => void} save
 */
function makeDragger(getEl, enabled, save) {
  return (event) => {
    const el = getEl();
    if (!enabled() || !el) return;
    event.preventDefault();

    const box = el.getBoundingClientRect();
    const grabX = event.clientX - box.left;
    const grabY = event.clientY - box.top;
    el.setPointerCapture(event.pointerId);

    const move = (e) => {
      const x = ((e.clientX - grabX) / window.innerWidth) * 100;
      const y = ((e.clientY - grabY) / window.innerHeight) * 100;
      el.style.left = `${Math.min(97, Math.max(0, x))}%`;
      el.style.top = `${Math.min(97, Math.max(0, y))}%`;
    };

    const drop = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', drop);
      el.removeEventListener('pointercancel', drop);
      // Se guarda lo que quedó dibujado, no lo que se calculó: es lo que se ve.
      save({ x: parseFloat(el.style.left), y: parseFloat(el.style.top) });
    };

    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
  };
}

const startKeystrokeDrag = makeDragger(
  () => keysEl,
  () => keysMoving,
  (at) => ipcRenderer.send('keystrokes:moved', at)
);

/* ------------------------------------------------------------------ *
 * 6 · Telemetría
 * ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ *
 * Limitador de cuadros
 * ------------------------------------------------------------------ *
 * El problema, medido sobre el propio game-min.js:
 *
 *   sf(){ this.Re = window.requestAnimationFrame(M(this,this.sf));
 *         this.za.A(); this.Rc() }
 *   Rc(){ let a = performance.now();
 *         1 == m.j.Qh.v() && 28.333 > a - this.hd || (this.hd=a, this.Bd++,
 *                                                     ..., this.l.A(this.za)) }
 *
 * O sea: HaxBall dibuja en CADA rAF. Su propio "fps_limit" sólo hace algo
 * cuando vale 1, y ahí tira a ~35 cuadros. Con "sin límite" no hay freno
 * ninguno: la tasa la decide enteramente Chromium.
 *
 * De ahí salían los dos problemas:
 *
 *   · Sacar sólo el V-Sync deja el limitador del compositor puesto, así que
 *     rAF sigue llegando al refresco del monitor: 144 y no se mueve de ahí.
 *   · Sacar también el limitador (--disable-frame-rate-limit) manda rAF a mil y
 *     pico por segundo. El redibujado completo del canvas corre en el mismo
 *     hilo que el input y el netcode, y los deja sin tiempo. Eso es el delay.
 *
 * La solución es hacer las dos cosas: se le sacan los dos frenos a Chromium y
 * el techo lo pone el cliente, envolviendo `requestAnimationFrame`. Así se
 * pasa de 144 sin llegar a fundir la CPU.
 *
 * El bucle se re-arma con `window.requestAnimationFrame` en cada cuadro, así
 * que alcanza con reemplazar esa función. `cancelAnimationFrame` se envuelve
 * también: el juego lo usa al salir de la partida (`cancelAnimationFrame(this.Re)`)
 * y sin esto el bucle seguiría corriendo para siempre.
 */

/**
 * El ritmo se saca del refresco real del monitor, que el proceso principal lee
 * con `screen.getPrimaryDisplay().displayFrequency`.
 *
 * ── Por qué 1,5× y no 2,5× con piso de 240 ──────────────────────────────────
 *
 * Ese era el techo anterior y era demasiado. Dos motivos, los dos medidos:
 *
 *   · El piso de 240 no miraba el monitor. En una pantalla de 60 Hz forzaba
 *     CUATRO veces el refresco; en una de 143 Hz el multiplicador daba 358
 *     cuadros por segundo. HaxBall redibuja el canvas entero —1360×818— en cada
 *     uno de esos cuadros, y eso es lo que aparecía como "mucho uso de CPU".
 *
 *   · Lo que se gana al pasar del refresco es que el cuadro que la pantalla
 *     muestra sea más nuevo. Esa ganancia se agota rapidísimo: de 1× a 1,5× se
 *     recorta la mayor parte de la espera; de 1,5× a 2,5× quedan décimas de
 *     milisegundo, a cambio de dibujar un 66% más. Es un mal cambio, y a partir
 *     de cierto punto se da vuelta —el redibujado le come el tiempo al input y
 *     al netcode, que corren en el mismo hilo— que es exactamente lo que ya
 *     habíamos medido cuando esto corría sin ningún techo.
 *
 * A 143 Hz esto pasa de 358 a 215 cuadros por segundo; a 60 Hz, de 240 a 90.
 */
/** Cuadros cuando NO estás jugando: lista de salas, menús, panel abierto. */
const IDLE_FPS = 60;

/**
 * Cuadros con la ventana minimizada.
 *
 * Es el mismo número, pero por otro motivo y con otra condición, así que va
 * aparte: el techo de reposo depende de `unlockFps` y de estar fuera de la
 * cancha; éste se aplica siempre, porque minimizado no hay nada que mirar y lo
 * que se está protegiendo es el REGRESO — ver el comentario de `minimize` en
 * main.js, que es donde está la explicación de la pantalla negra.
 */
const MINIMIZED_FPS = 60;

/**
 * Cuadros con la pestaña ATRÁS de otra.
 *
 * Mucho menos que minimizado, y a propósito: minimizado se está protegiendo el
 * regreso; acá se está dejando la CPU y la GPU para la pestaña que sí se ve, y
 * el jugador puede quedarse así una partida entera. A este ritmo HaxBall sigue
 * simulando —hace varios pasos por cuadro para ponerse al día, es cómo trabaja
 * su bucle— y la conexión con la sala no se entera. No se baja a cero: sin
 * ningún cuadro el bucle del juego se detiene del todo y al volver hay que
 * resincronizar con el host, que es lo que se ve como un salto.
 */
const BACKGROUND_FPS = 10;

/**
 * Milisegundos mínimos entre cuadros. `0` = sin techo, el rAF va derecho.
 *
 * El techo lo elige el jugador (Rendimiento → Techo de cuadros) con los mismos
 * valores que el cliente Zero, y como allá **sólo frena hacia abajo**: quien
 * hace que se pueda pasar del refresco del monitor es `unlockFps`, que apaga el
 * V-Sync desde main.js. Los dos son independientes a propósito —se puede poner
 * un techo de 60 con el V-Sync puesto, y sirve igual.
 */
let cachedFrameBudgetMs = 0;

function refreshFrameBudget() {
  const perf = state.config.perf || {};

  const cap = Number(perf.fpsCap) || 0;
  let budget = cap > 0 ? 1000 / cap : 0;

  /*
   * Fuera de la cancha alcanza con 60: el jugador está mirando la lista de
   * salas o un panel del cliente, y el proceso de GPU que los dibuja es el
   * mismo que atiende al juego.
   */
  if (perf.unlockFps && (state.view !== 'game' || state.clientPanelOpen)) {
    // El más restrictivo de los dos gana: presupuesto más grande = menos cuadros.
    budget = Math.max(budget, 1000 / IDLE_FPS);
  }

  // Minimizado, sin mirar `unlockFps`: acá no se está ahorrando para que la
  // partida vaya mejor, se está dejando la GPU libre para el primer cuadro de
  // cuando vuelva. Nadie está viendo la cancha mientras tanto.
  if (state.minimized) budget = Math.max(budget, 1000 / MINIMIZED_FPS);

  // Atrás de otra pestaña, lo mismo pero más: ver `BACKGROUND_FPS`.
  if (state.background) budget = Math.max(budget, 1000 / BACKGROUND_FPS);

  cachedFrameBudgetMs = budget;
}

function frameBudgetMs() {
  return cachedFrameBudgetMs;
}

const limitedWindows = new WeakSet();

/**
 * El techo se aplica salteando cuadros, y saltear un cuadro tiene una trampa.
 *
 * HaxBall re-arma el bucle desde ADENTRO de su propio callback, en la primera
 * línea:
 *
 *   sf(){ this.Re = window.requestAnimationFrame(M(this,this.sf)); ... }
 *
 * Así que el que no llama al callback no está salteando el dibujo: está
 * apagando el bucle. Nadie pide el cuadro siguiente y la cancha queda congelada
 * para siempre — con el panel del cliente abierto, al primer salto.
 *
 * Por eso, cuando salteamos, el que vuelve a pedir el cuadro somos nosotros.
 *
 * Lo mismo hace el cliente Zero, pero al revés: como ellos sirven su propia
 * copia de game-min.js, meten el `if (saltar) return` DESPUÉS del re-armado y
 * listo. Nosotros cargamos el game-min.js real de haxball.com, así que el
 * re-armado lo tenemos que sostener desde afuera.
 */
function installFrameLimiter(win) {
  if (!win || limitedWindows.has(win)) return;

  /*
   * Se instala siempre, no sólo con `unlockFps`. Dos motivos:
   *
   *   · El techo también sirve con el V-Sync puesto (elegir 60 en un monitor de
   *     144 Hz es una razón válida para entrar acá).
   *   · Cambiar el techo desde el panel tiene que aplicarse en el momento. Si el
   *     envoltorio dependiera de una bandera leída al arrancar, pasar de "sin
   *     límite" a 60 no haría nada hasta reiniciar.
   *
   * Cuando no hay techo, `frameBudgetMs()` da 0 y el callback va derecho al rAF
   * real: el costo es una llamada por cuadro.
   */
  const realRaf = win.requestAnimationFrame;
  const realCancel = win.cancelAnimationFrame;
  if (typeof realRaf !== 'function' || typeof realCancel !== 'function') return;
  limitedWindows.add(win);

  /*
   * Cada bucle lleva su propio reloj. Con uno solo compartido, dos bucles de
   * animación en el mismo documento —el del juego y el contador de cuadros— se
   * roban los cuadros entre sí y cada uno termina a la mitad del techo.
   *
   * Un rAF pedido desde adentro de un callback es ese bucle re-armándose, así
   * que hereda el reloj; uno pedido desde afuera arranca un bucle nuevo.
   */
  let running = null;

  /*
   * Handle que conoce el que pidió el cuadro → su bucle.
   *
   * Hace falta porque al saltear nos re-armamos con un handle que el juego no
   * vio nunca, y su `cancelAnimationFrame(this.Re)` de la salida quedaría
   * cancelando uno viejo: el bucle seguiría girando después del partido.
   *
   * Guarda una sola entrada por bucle vivo —la del handle que el que pidió el
   * cuadro tiene en la mano ahora mismo—, y la suelta cuando pide el siguiente
   * o cuando el bucle se termina.
   */
  const chains = new Map();

  /*
   * Despertador preciso para el cuadro que toca.
   *
   * Antes el cuadro salteado se volvía a pedir con rAF. Medido: con el V-Sync
   * apagado, un cuadro que no dibuja nada deja al compositor sin trabajo y el
   * rAF siguiente tarda ~18 ms en llegar, así que CUALQUIER techo terminaba
   * dando ~54-100 FPS desparejos (techo 144 → 54 FPS reales). Ahora se espera
   * con un temporizador hasta el momento justo y el cuadro se dibuja desde ahí
   * (medido: techo 60/144/240 → 60,5/144,5/240, cuadros parejos).
   *
   * El temporizador de Windows puede ser grueso (con batería, 15 ms): se mide
   * cuánto se atrasa de verdad y el último tramo de la espera se hace con un
   * mensaje (MessageChannel), que no tiene ese atraso.
   */
  let timerSlop = 1.5;
  let fakeIds = 0x40000000;
  const queue = [];
  const port = (() => {
    try {
      const mc = new win.MessageChannel();
      mc.port1.onmessage = () => { const fns = queue.splice(0); for (const fn of fns) fn(); };
      return mc.port2;
    } catch (e) { return null; }
  })();
  const post = (fn) => { if (port) { queue.push(fn); port.postMessage(0); } else win.setTimeout(fn, 0); };
  const wakeAt = (target, fn) => {
    const tok = { id: 0, dead: false };
    const go = () => {
      if (tok.dead) return;
      const now = win.performance.now();
      const left = target - now;
      if (left <= 0.05) { fn(now); return; }
      if (left > timerSlop + 1) {
        const ask = left - timerSlop - 0.5;
        const t0 = now;
        tok.id = win.setTimeout(() => {
          const late = win.performance.now() - (t0 + ask);
          timerSlop = Math.min(20, Math.max(0.5, timerSlop * 0.85 + Math.max(0.5, late + 0.5) * 0.15));
          go();
        }, ask);
      } else post(go);
    };
    go();
    return tok;
  };
  const dropPending = (chain) => {
    const p = chain.pending;
    if (!p) return;
    if (p.tok) { p.tok.dead = true; win.clearTimeout(p.tok.id); }
    else if (p.raf) realCancel.call(win, p.raf);
    chain.pending = null;
  };

  win.requestAnimationFrame = function (callback) {
    // Sin techo no hay nada que envolver: el callback va derecho al rAF real.
    if (frameBudgetMs() <= 0) return realRaf.call(win, callback);

    const chain = running || { next: 0, pending: null, owned: 0, cancelled: false };

    const step = (now) => {
      if (chain.cancelled) return;

      const budget = frameBudgetMs();
      if (budget > 0 && now < chain.next - 0.2) {
        // Salteamos el dibujo, no el bucle. Ojo: se mueve `pending`, no
        // `owned`. El juego sigue con el handle viejo y tiene que servirle.
        // Con la página escondida se deja el rAF (el navegador lo frena solo).
        chain.pending = win.document.hidden ? { raf: realRaf.call(win, step) } : { tok: wakeAt(chain.next, step) };
        return;
      }

      // Cadencia pareja: el próximo cuadro se cuenta desde el que tocaba, no
      // desde el que salió (si no, cada atraso se acumula). Atrasado por más de
      // un cuadro, se vuelve a empezar desde ahora.
      if (budget > 0 && chain.next && now - chain.next < budget) chain.next += budget;
      else chain.next = budget > 0 ? now + budget : 0;
      const armed = chain.owned;
      const previous = running;
      running = chain;
      try {
        callback(now);
      } finally {
        running = previous;
      }
      // Si el callback no volvió a pedir cuadro, el bucle terminó acá. Sin esto
      // el mapa se llenaría con cada rAF de una sola vez que haya en la página.
      if (chain.owned === armed) chains.delete(armed);
    };

    if (chain.owned) chains.delete(chain.owned);
    dropPending(chain);
    let id;
    if (running === chain && !win.document.hidden) {
      // El bucle re-armándose desde su propio cuadro, con techo: se queda en el
      // despertador. Volver al rAF del navegador acá le sumaba otra espera de
      // cuadro (medido: techo 144 → 111 FPS).
      id = ++fakeIds;
      chain.pending = { tok: wakeAt(chain.next, step) };
    } else {
      id = realRaf.call(win, step);
      chain.pending = { raf: id };
    }
    chain.owned = id;
    chains.set(chain.owned, chain);
    return chain.owned;
  };

  win.cancelAnimationFrame = function (handle) {
    const chain = chains.get(handle);
    if (chain) {
      chain.cancelled = true;
      chains.delete(handle);
      dropPending(chain);
      return;
    }
    realCancel.call(win, handle);
  };
}

/**
 * Contador de cuadros.
 *
 * Dos cosas que costaban caro y ya no:
 *
 * 1. **Corría en el documento de arriba, no en el del juego.** El contador se
 *    re-agenda solo en cada cuadro, así que obligaba a ESE documento a producir
 *    cuadros a la tasa del monitor, para siempre. Y arriba no se mueve nada:
 *    ahí sólo vive el overlay, que se repinta una vez por segundo. Eran dos
 *    bucles de animación en el mismo proceso — el del juego, que sirve, y éste,
 *    que no dibujaba nada. Ahora cuenta sobre la ventana del juego, que es la
 *    que ya está produciendo cuadros: se cuelga de los que hay en vez de pedir
 *    los suyos.
 *
 * 2. **Corría aunque nadie mirara el número.** Se encendía en la sala y en la
 *    partida, tuviera o no el overlay encendido. Ahora corre sólo si el overlay
 *    está puesto, con los FPS activados, y estando en la cancha: en la sala no
 *    se dibuja nada, así que contar cuadros ahí no significa nada.
 */
let fpsMeterOn = false;

function fpsMeterWanted() {
  const cfg = state.config.overlay || {};
  return state.view === 'game' && !!cfg.enabled && (!!cfg.showFps || !!cfg.showLatency);
}

function syncFpsMeter() {
  const wanted = fpsMeterWanted();
  if (wanted === fpsMeterOn) return;
  fpsMeterOn = wanted;
  if (wanted) runFpsMeter();
  else state.fps = 0;
}

/**
 * Latencia de entrada: desde que apretás una tecla hasta el próximo cuadro del juego.
 *
 * Es lo que tarda la app en «ver» tu tecla y arrancar el cuadro que la va a mostrar
 * (espera del cuadro + lo que trabe el hilo principal). NO incluye el ping: eso es la
 * red y va aparte. Con 60 Hz el piso es de unos 8 ms de promedio; más que eso es
 * ruido de la PC (V-Sync, ventanas tapando, la compu justa).
 */
const latency = { pending: 0, samples: [], text: '—', net: 0, netSamples: [], netText: '—' };

function onLatencyKey(e) {
  if (e.repeat || latency.pending) return;
  const el = e.target;
  if (el && el.tagName && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return; // chat y campos de texto
  latency.pending = e.timeStamp;
  if (!latency.net) latency.net = e.timeStamp;
}

/**
 * «Tecla→red»: cuánto pasa desde que apretás una tecla hasta que sale el primer
 * paquete por el canal de datos del juego (RTCDataChannel). Es lo que decide el
 * delay de verdad: «Entrada» sólo mide hasta el próximo cuadro. Sólo corre con el
 * medidor encendido; al apagarlo se devuelve `send` como estaba. Es aproximado: un
 * paquete de control que salga justo después de la tecla también cuenta.
 */
function hookNetLatency(win) {
  const proto = win.RTCDataChannel && win.RTCDataChannel.prototype;
  if (!proto || typeof proto.send !== 'function' || proto.send.__tvmNet) return () => {};
  const orig = proto.send;
  // `send` lleva un solo dato: sin `...args`, que armaba un arreglo por paquete.
  const wrapped = function (data) {
    if (latency.net) {
      const lat = win.performance.now() - latency.net;
      latency.net = 0;
      if (lat >= 0 && lat < 200) {
        latency.netSamples.push(lat);
        if (latency.netSamples.length > 40) latency.netSamples.shift();
      }
    }
    return orig.call(this, data);
  };
  wrapped.__tvmNet = true;
  proto.send = wrapped;
  return () => { if (proto.send === wrapped) proto.send = orig; };
}

function runFpsMeter() {
  const doc = gameDocument();
  const win = (doc && doc.defaultView) || window;
  let frames = 0;
  let last = win.performance.now();
  let lastLat = last;
  latency.pending = 0;
  latency.samples = [];
  latency.text = '—';
  latency.net = 0;
  latency.netSamples = [];
  latency.netText = '—';
  if (doc) doc.addEventListener('keydown', onLatencyKey, true);
  const unhookNet = hookNetLatency(win);
  const tick = (now) => {
    if (!fpsMeterOn) { // fuera de la cancha se corta el bucle
      if (doc) doc.removeEventListener('keydown', onLatencyKey, true);
      unhookNet();
      return;
    }
    frames++;
    if (latency.pending) {
      const lat = win.performance.now() - latency.pending;
      latency.pending = 0;
      if (lat >= 0 && lat < 500) {
        latency.samples.push(lat);
        if (latency.samples.length > 40) latency.samples.shift();
      }
    }
    if (now - last >= 1000) {
      state.fps = Math.round((frames * 1000) / (now - last));
      frames = 0;
      last = now;
    }
    if (now - lastLat >= 1000) {
      lastLat = now;
      const s = latency.samples;
      if (s.length) {
        const avg = s.reduce((a, b) => a + b, 0) / s.length;
        const worst = Math.max(...s);
        latency.text = `${avg.toFixed(0)} ms (máx ${worst.toFixed(0)})`;
      }
      const n = latency.netSamples;
      if (n.length) {
        const navg = n.reduce((a, b) => a + b, 0) / n.length;
        latency.netText = `${navg.toFixed(1)} ms (máx ${Math.max(...n).toFixed(0)})`;
      }
    }
    win.requestAnimationFrame(tick);
  };
  win.requestAnimationFrame(tick);
}

/**
 * HaxBall no expone el ping por API, así que se lee de la pantalla. Hay dos
 * lugares distintos y antes sólo se miraba uno:
 *
 *   · En la SALA, la lista de jugadores lo trae por jugador
 *     (`.player-list-item [data-hook="ping"]`, un número pelado).
 *   · En la PARTIDA esa lista no existe. El ping vive en el recuadro de
 *     estadísticas —`.stats-view [data-hook="ping"]`— y con otro formato:
 *     "Ping: 10 - 22" (mínimo y máximo entre los pares).
 *
 * Como el overlay se mira justamente mientras se juega, leyendo sólo la lista
 * el ping quedaba en "—" todo el partido. Se prueban los dos, la partida
 * primero.
 */
function readPing() {
  const doc = gameDocument();
  if (!doc) return null;

  try {
    const stats = doc.querySelector('.stats-view [data-hook="ping"]');
    if (stats) {
      // Del "Ping: 10 - 22" se toma el máximo, que es el que se sufre.
      const numbers = (stats.textContent || '').match(/\d+/g);
      if (numbers && numbers.length) {
        const worst = Math.max(...numbers.map(Number));
        if (worst >= 0 && worst < 2000) return worst;
      }
    }

    for (const node of doc.querySelectorAll('.player-list-item [data-hook="ping"]')) {
      const value = parseInt((node.textContent || '').trim(), 10);
      if (Number.isFinite(value) && value >= 0 && value < 2000) return value;
    }
  } catch { /* el iframe puede estar recargando */ }
  return null;
}

/**
 * Telemetría (ping, FPS y tiempo de sesión).
 *
 * Corre SÓLO dentro de una sala o partida, que es donde se mira el overlay.
 * Antes era un intervalo eterno: una vez por segundo recorría el DOM del juego
 * buscando el ping, repintaba el overlay y cruzaba un mensaje al proceso
 * principal — estando quieto en la lista de salas, donde no hay ni ping ni
 * overlay que mostrar. Un latido por segundo también alcanza para que el motor
 * no baje nunca a reposo.
 */
let telemetryTimer = null;

function syncTelemetry() {
  const wanted = state.view === 'game' || state.view === 'room';
  if (wanted === !!telemetryTimer) return;

  if (!wanted) {
    clearInterval(telemetryTimer);
    telemetryTimer = null;
    state.ping = null;
    // La interfaz apaga sus indicadores en vez de dejar el último valor colgado.
    ipcRenderer.send('game:telemetry', { fps: 0, ping: null, playing: false });
    return;
  }

  const tick = () => {
    state.ping = readPing();
    paintOverlay();
    ipcRenderer.send('game:telemetry', {
      fps: state.fps,
      ping: state.ping,
      seconds: Math.round((Date.now() - state.startedAt) / 1000),
      playing: state.playing
    });
  };
  telemetryTimer = setInterval(tick, 1000);
  tick();
}

/* ------------------------------------------------------------------ *
 * Utilidades
 * ------------------------------------------------------------------ */
/*
 * Sin `...args`: `safe` corre varias veces por cuadro (alrededores, mapa chico,
 * marcador) y cada `...args` era un arreglo nuevo por llamada, basura que después
 * el recolector frena a juntar en medio del partido.
 */
function safe(fn, a, b, c, d) {
  try {
    switch (arguments.length) {
      case 1: return fn();
      case 2: return fn(a);
      case 3: return fn(a, b);
      case 4: return fn(a, b, c);
      case 5: return fn(a, b, c, d);
      default: return fn.apply(null, Array.prototype.slice.call(arguments, 1));
    }
  } catch (err) {
    log('error', err && err.message ? err.message : String(err));
  }
}

function log(level, message, source = 'cliente') {
  ipcRenderer.send('game:log', { level, message, source, at: Date.now() });
}

function whenBodyReady(cb) {
  if (document.body) return cb();
  document.addEventListener('DOMContentLoaded', cb, { once: true });
}

/* ------------------------------------------------------------------ *
 * Arranque
 * ------------------------------------------------------------------ */
function boot() {
  try {
    const res = ipcRenderer.sendSync('game:bootstrap');
    if (!res || !res.ok) throw new Error((res && res.error) || 'bootstrap falló');
    state.config = res.data.config;
    state.displayHz = res.data.displayHz || 60;
    state.devMode = !!res.data.devMode;
  } catch (err) {
    console.error('[TVM] no se pudo obtener la configuración:', err);
    return;
  }

  syncCanvasHotFlags();
  refreshFrameBudget();

  // Antes que nada: quedarse con lo que el jugador ya tenía y después dejar la
  // config donde HaxBall la va a leer.
  safe(adoptExistingSettings);
  const written = writeGameSettings();
  if (written) log('info', `${written} ajustes de HaxBall aplicados`, 'juego');

  // El documento de arriba comparte proceso y fuente de cuadros con el juego:
  // si acá se pidieran cuadros sin techo, el freno del iframe no serviría.
  installFrameLimiter(window);
  applyCleanMode(state.config.appearance.cleanMode);

  whenBodyReady(() => {
    applyCleanMode(state.config.appearance.cleanMode);
    buildOverlay();
    // El cartel de teclas necesita saber si el rol está activo, y eso lo tiene
    // el proceso principal: se pide ahora y se dibuja cuando conteste.
    ipcRenderer.send('game:want-vip');
    watchKeystrokes(document);
    // Soltar todo al perder el foco: sin ventana activa no llega ningún `keyup`
    // y las teclas que estaban apretadas quedarían encendidas para siempre.
    window.addEventListener('blur', () => safe(releaseAllKeys));
    watchGame();
    reportGeo();
    reportAuth();
    reportAvatar();
    reportKeys();
    setTimeout(reportGeo, 1500);
    setTimeout(reportGeo, 4000);
    setTimeout(reportGeo, 7000);
    setTimeout(reportAuth, 4000); // la identidad se genera en el primer arranque
    window.addEventListener('keydown', onKeyDown, HOTKEY_OPTS);
    window.addEventListener('keyup', onKeyUp, HOTKEY_OPTS);
    // El avatar animado quedaba guardado pero no se volvía a arrancar al abrir
    // la app: la animación se perdía en cada reinicio.
    syncAvatar();
    log('info', 'Motor listo', 'juego');
  });

  /**
   * La interfaz abrió (o cerró) un panel encima. Mientras esté abierto, la
   * cancha baja el ritmo: el jugador está mirando el panel, y el proceso de GPU
   * que lo tiene que dibujar es el mismo que atiende al juego.
   */
  ipcRenderer.on('game:ui-panel', (_e, abierto) => {
    state.clientPanelOpen = !!abierto;
    refreshFrameBudget();
  });

  /**
   * La ventana se minimizó o volvió. Minimizada, la cancha baja a 60: ver
   * `frameBudgetMs()` y el comentario de `minimize` en main.js.
   */
  ipcRenderer.on('game:minimized', (_e, minimizada) => {
    state.minimized = !!minimizada;
    refreshFrameBudget();
  });

  /**
   * Esta pestaña pasó atrás de otra, o volvió al frente. Al volver se vuelve a
   * estirar la cancha (atrás el iframe se dejó sin tamaño, ver
   * `applyGameViewport`) y se pide el cuadro con el ritmo normal.
   */
  ipcRenderer.on('game:background', (_e, background) => {
    const next = !!background;
    if (next === state.background) return;
    state.background = next;
    refreshFrameBudget();
    safe(applyGameViewport);
    // Al irse atrás, las teclas que estuvieran apretadas quedarían prendidas:
    // el `keyup` va a llegar a la pestaña nueva, no a ésta.
    if (next) safe(releaseAllKeys);
  });

  /** Esta pestaña pasó al frente: la sala en la que está vuelve a ser «la sala». */
  ipcRenderer.on('game:report-room', () => safe(reportRoomInfo, state.view));

  ipcRenderer.on('game:viewport', (_e, layout) => {
    gameViewport = {
      enabled: !!(layout && layout.enabled),
      width: Math.max(1, Number(layout && layout.width) || 16),
      height: Math.max(1, Number(layout && layout.height) || 9)
    };
    safe(applyGameViewport);
  });

  window.addEventListener('resize', () => safe(applyGameViewport));

  /*
   * Segunda fuente para lo mismo, y no está de más.
   *
   * El techo de minimizado es lo único que puede dejar la partida clavada en 60
   * cuadros sin que nadie se dé cuenta, así que no depende de que llegue un solo
   * aviso. Si el documento se ve, la ventana no está minimizada: eso es seguro y
   * no hay carrera posible.
   *
   * Va con el evento y no mirando `document.hidden` de a ratos a propósito: si
   * en algún Electron el documento de un <webview> no cambiara de visibilidad al
   * minimizar, esto simplemente no se dispara nunca y el aviso del proceso
   * principal sigue mandando, en vez de apagar el techo de un lado y del otro.
   */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      state.minimized = false;
      refreshFrameBudget();
    }
  });

  /** El veredicto del rol. Es lo que habilita el cartel de teclas. */
  ipcRenderer.on('game:vip', (_e, activo) => {
    const antes = state.vip;
    state.vip = !!activo;
    safe(buildKeystrokes);
    if (antes === state.vip) return;
    // Tu fila: el diamante y el color dependen del rol (ver `selfPeer`).
    safe(paintPeersNow);
  });

  /**
   * Los cuadros del avatar animado.
   *
   * Vienen por IPC y no por el `<img>` que ya carga la imagen porque de un
   * `<img>` no se pueden sacar: `drawImage` devuelve siempre el mismo cuadro
   * (medido). Hay que leer el archivo y decodificarlo, y eso es lo que hace
   * `gif.js` con estos bytes.
   */
  ipcRenderer.on('game:avatar-gif', (_e, payload) => {
    if (!payload || !payload.bytes) {
      // «No es un GIF» es una respuesta, no un error: se suelta lo animado pero
      // se deja anotado que ya se preguntó (`gifAsked`), o si no se vuelve a
      // preguntar por el mismo archivo en cada carga del juego.
      const preguntado = gifAsked;
      stopGifAvatar();
      gifAsked = preguntado;
      return;
    }
    gifBytes = new Uint8Array(payload.bytes);
    gifSrc = payload.file || '';
    safe(buildGifFrames);
  });

  ipcRenderer.on('game:ball-gif', (_e, payload) => {
    if (!payload || !payload.bytes) {
      // Igual que arriba: «no es un GIF» es una respuesta. Se suelta lo animado
      // pero queda anotado que ya se preguntó por este archivo.
      const preguntado = ballGifAsked;
      stopBallGif();
      ballGifAsked = preguntado;
      return;
    }
    ballGifBytes = new Uint8Array(payload.bytes);
    safe(buildBallFrames);
  });

  ipcRenderer.on('game:keystrokes-move', (_e, on) => safe(setKeystrokesMoveMode, on));

  ipcRenderer.on('game:play-replay', (_e, replay) => safe(playReplay, replay));
  ipcRenderer.on('game:analyze-replay', (_e, opts) => {
    const summary = safe(analyzeReplay, opts);
    ipcRenderer.send('game:replay-summary', summary || {
      ok: false,
      reason: 'El análisis de la grabación falló.'
    });
  });
  /* Saltar a un gol corta el carrete: son dos formas de manejar lo mismo y la
     última que se pide es la que manda. */
  ipcRenderer.on('game:seek-replay', (_e, { ms } = {}) => {
    safe(stopReel);
    safe(seekReplay, ms);
  });
  ipcRenderer.on('game:reel', (_e, { goals } = {}) => safe(startReel, goals));

  ipcRenderer.on('game:peers', (_e, list) => safe(setPeers, list));
  ipcRenderer.on('game:create-room', (_e, options) => safe(createRoom, options));
  ipcRenderer.on('game:moderate', (_e, action) => safe(moderateAll, action));
  ipcRenderer.on('game:avatar-preview', () => safe(applyStaticAvatar));

  ipcRenderer.on('game:zoom-factor', (_e, factor) => {
    state.config.appearance.gameZoom = zoomControl.normalize(factor);
    applyCameraZoom();
    const doc = gameDocument();
    if (doc && doc.defaultView && doc.defaultView.__tvmF && !doc.defaultView.__tvmF.cameraZoom) {
      ipcRenderer.send('game:toast', { message: 'El zoom no es compatible con esta versión del juego. Recargá para actualizar el parche.', kind: 'warn' });
    }
  });

  // La interfaz avisa cuando el usuario cambia algo.
  ipcRenderer.on('game:config', (_e, config) => {
    const beforeAvatar = JSON.stringify(state.config.avatar || {});
    const beforeImage = (state.config.vip || {}).avatarImage;
    const beforeCropA = cropKey(cropOf('avatar'));
    const beforeCropB = cropKey(cropOf('ball'));
    /*
     * El color de la cancha vive DENTRO del cache del estadio, así que cambiarlo
     * no se ve hasta que el cache se rehace — y el cache está justamente hecho
     * para no rehacerse. Se anota qué había para poder tirarlo si cambió.
     *
     * El tema entra en la cuenta porque el modo «seguir el tema» saca el color
     * de ahí: cambiar de tema sin esto dejaba la cancha con el color anterior.
     */
    const beforeSkin = pitchSkinPrint();
    state.config = config;
    safe(syncStreamer);
    applyCameraZoom();
    syncCanvasHotFlags();
    refreshFrameBudget();

    writeGameSettings();
    applyCleanMode(config.appearance.cleanMode);
    buildOverlay();
    // Se rehace entero: cambiar el color, el tamaño o los controles cambia lo
    // que hay dibujado, y son cinco celdas.
    safe(buildKeystrokes);
    // Encender o apagar el overlay cambia si hace falta contar cuadros.
    syncFpsMeter();

    const doc = gameDocument();
    if (doc) {
      applyGameTheme(doc);
      applyClientStyles(doc);
      watchChatLog(doc);
      // Imagen nueva (o VIP recién activado): se recarga y se repinta el disco.
      if ((config.vip || {}).avatarImage !== beforeImage) {
        safe(loadAvatarImage, doc.defaultView);
      }
      /*
       * La pelota se recarga siempre, no sólo si cambió el archivo: el rol
       * también entra acá. Un VIP recién activado tiene el mismo `ballImage` de
       * antes, y si esto mirara sólo el nombre del archivo su GIF no empezaría a
       * moverse hasta la próxima carga del juego. Cuesta una comparación de
       * cadenas adentro de `loadBallImage`, que corta solo si no cambió nada.
       */
      safe(loadBallImage, doc.defaultView);
      // Cambió el zoom/posición/giro: se rehace el recorte (y los cuadros del GIF).
      if (cropKey(cropOf('avatar')) !== beforeCropA && (config.vip || {}).avatarImage === beforeImage) {
        if (avatarRaw) avatarImage = cropped(avatarRaw, 'avatar', 128);
        if (gifBytes) safe(buildGifFrames);
        safe(refreshAvatarTexture);
      }
      if (cropKey(cropOf('ball')) !== beforeCropB) {
        if (ballRaw) ballImage = cropped(ballRaw, 'ball', 256);
        if (ballGifBytes) safe(buildBallFrames);
      }
      if (pitchSkinPrint() !== beforeSkin) safe(flushStadiumCache, doc.defaultView);
      safe(applyViews, doc.defaultView);
      // Silenciar a alguien tiene que llevarse también lo que ya había dicho:
      // si no, queda su última frase en pantalla justo después de silenciarlo.
      safe(sweepMutedChat, doc);
    }

    if (JSON.stringify(config.avatar || {}) !== beforeAvatar) {
      syncAvatar();
      if (!config.avatar.animated) safe(applyStaticAvatar);
    }

    // Con otro nombre sos otra fila de la lista: hay que volver a decirlo o los
    // demás te seguirían buscando por el anterior. Y tu propia marca —el escudo
    // y tus colores— se repinta acá, que es donde llegan los cosméticos nuevos.
    safe(reportRoomInfo, state.view);
    if (doc) safe(paintPeers, doc);
    // Menú del escudo, aro del club y mapa chico: al día con lo que cambió.
    safe(refreshQuickMenu);
    // La pelota 3D con estilo: su modelo se arma ya (de a pedacitos), no cuando rueda.
    if (doc && state.config.pitch && state.config.pitch.ball3d && visual.ballStyle && visual.ballStyle !== 'default') {
      safe(lookfx.warmBallModel, doc, visual.ballStyle, visual.ballColor || '');
    }
    safe(syncPeerDiscs);
    safe(syncMinimap);
  });
}

/*
 * Atrapar el error no es decorativo: sin esto, todo lo que viene después de la
 * línea que falló —el overlay, los atajos, los `ipcRenderer.on`— simplemente no
 * se engancha, y el cliente arranca a medias sin decir una palabra. Fue
 * exactamente así como pasó desapercibido que faltaba `installFrameLimiter`.
 *
 * Va con try/catch y no con `.catch`: `boot` es síncrona. Mientras se la llamó
 * como `boot().catch(…)` lo único que hacía era tirar un TypeError sobre
 * `undefined` en cada arranque, que es justamente lo que este bloque existe
 * para que no pase.
 */
try {
  boot();
} catch (err) {
  const detail = err && err.message ? err.message : String(err);
  console.error('[TVM] el arranque del juego falló:', err);
  log('error', `el arranque del juego falló: ${detail}`, 'juego');
}
