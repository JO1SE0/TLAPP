/*
 * Música del menú: las canciones del club (`assets/music`) y las que cada jugador
 * suma desde su PC suenan en el menú de salas.
 *
 * - Cada vez que aparece el menú arranca una distinta, al azar (nunca la misma).
 * - Si te quedás, siguen en orden (la 5, la 6, la 7...) y se funden una con otra.
 * - Al entrar a una sala sigue sonando, más bajo (hay que oír el juego).
 * - Arranca cuando termina la bienvenida.
 *
 * Dos reproductores se turnan para poder fundir el final de un tema con el
 * principio del siguiente. Cada cambio de tema avisa con el evento `tl:track`.
 */
(function () {
  'use strict';

  const FADE_MS = 700;
  const M = {
    all: [], tracks: [], index: 0, pool: [], cur: 0,
    enabled: true, volume: 0.35, club: true,
    allowed: false, inGame: false, started: false, userPaused: false, held: false,
    likes: new Set(), hidden: new Set(), hist: [], queued: -1,
    introDone: false, errors: 0, xfade: 3000, crossing: false, loading: null, timers: new WeakMap()
  };

  // Dentro de una sala la música sigue, pero más baja, para oír el juego.
  const IN_GAME_GAIN = 0.4;
  const gain = () => Math.min(1, Math.max(0, M.volume)) * (M.inGame ? IN_GAME_GAIN : 1);
  const wantPlaying = () => M.enabled && M.allowed && !M.userPaused && !M.held && !S.on && M.tracks.length > 0 && !(M.inGame && M.inGameOff);
  const current = () => M.pool[M.cur];
  /** Una canción del club que empieza con «00» es la de arranque (hoy no hay ninguna): suena una sola vez, al abrir la app. */
  const isIntro = (t) => !!t && !t.user && /^\s*0+\s*[-.)]/.test(t.name || '');

  function titleOf(name) {
    return String(name || '').replace(/\.[a-z0-9]+$/i, '').replace(/^\s*\d+\s*[-.)]\s*/, '').replace(/_/g, ' ').trim();
  }

  function fade(a, target, ms, done) {
    if (!a) return;
    clearInterval(M.timers.get(a));
    const from = a.volume;
    const t0 = performance.now();
    const id = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
      try { a.volume = Math.min(1, Math.max(0, from + (target - from) * k)); } catch (e) { /* nada */ }
      if (k >= 1) { clearInterval(id); if (done) done(); }
    }, 40);
    M.timers.set(a, id);
  }

  /** Frena y suelta el archivo: un reproductor parado no tiene por qué seguir con el mp3 abierto. */
  function release(a) {
    try { a.pause(); if (a !== current()) { a.removeAttribute('src'); a.load(); } } catch (e) { /* nada */ }
  }

  function state() {
    window.dispatchEvent(new CustomEvent('tl:musicstate', { detail: { paused: M.userPaused } }));
  }

  function announce() {
    const t = M.tracks[M.index % M.tracks.length];
    if (!t) return;
    window.dispatchEvent(new CustomEvent('tl:track', { detail: { title: t.title, artist: t.artist || '', name: t.name, user: !!t.user, playing: true } }));
  }

  function make() {
    const a = new Audio();
    a.preload = 'auto';
    a.volume = 0;
    a.addEventListener('timeupdate', () => onTime(a));
    a.addEventListener('ended', () => { if (a === current()) { M.errors = 0; step(1, false); } });
    a.addEventListener('error', () => {
      if (a !== current()) return;
      // Un archivo roto se salta; si fallan todos, se corta para no entrar en un ciclo.
      M.errors += 1;
      if (M.errors >= M.tracks.length) { M.errors = 0; return; }
      step(1, false);
    });
    return a;
  }

  function ensure() {
    if (!M.pool.length) M.pool = [make(), make()];
  }

  function load(a) {
    a.src = M.tracks[M.index % M.tracks.length].url;
    const p = a.play();
    if (p && p.catch) p.catch(() => { /* sin permiso todavía: se reintenta con el próximo gesto */ });
  }

  /** Empieza la pista `M.index` en el otro reproductor, fundiendo con la que sonaba. */
  function playIndex(crossMs) {
    try { window.tvm && window.tvm.diag && window.tvm.diag.use('Música'); } catch (e) { /* sin datos */ }
    if (!M.tracks.length) return;
    ensure();
    const old = current();
    M.cur = M.cur ? 0 : 1;
    const a = current();
    load(a);
    a.volume = 0;
    fade(a, gain(), Math.max(FADE_MS, crossMs || 0));
    if (old && !old.paused) fade(old, 0, Math.max(400, crossMs || 0), () => release(old));
    announce();
  }

  /**
   * El que sigue: al azar, pero los que marcaste con corazón salen tres veces más seguido, no repite
   * ninguno de los últimos que sonaron y la de bienvenida no vuelve. Se elige de antemano para poder
   * mostrar «Sigue:» en la tarjeta.
   */
  function pickNext() {
    const n = M.tracks.length;
    if (n < 2) return n ? 0 : -1;
    const recent = new Set(M.hist.slice(-Math.min(4, Math.floor(n / 2))));
    const cur = M.index % n;
    const cand = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const t = M.tracks[i];
      if (i === cur || recent.has(t.name) || (M.introDone && isIntro(t))) continue;
      const w = M.likes.has(t.name) ? 3 : 1;
      cand.push([i, w]);
      total += w;
    }
    if (!cand.length) return (cur + 1) % n;
    let r = Math.random() * total;
    for (const [i, w] of cand) { r -= w; if (r <= 0) return i; }
    return cand[cand.length - 1][0];
  }
  const queued = () => {
    if (!(M.queued >= 0 && M.queued < M.tracks.length) || M.queued === M.index % M.tracks.length) M.queued = pickNext();
    return M.queued;
  };

  /** Avanza (o retrocede). Atrás vuelve a los que ya sonaron, en orden. */
  function step(dir, smooth) {
    if (!M.tracks.length) return;
    // Saltear con la música en pausa la retoma.
    if (M.userPaused) { M.userPaused = false; state(); }
    const n = M.tracks.length;
    const here = M.tracks[M.index % n];
    if (dir > 0) {
      if (here) { M.hist.push(here.name); if (M.hist.length > 40) M.hist.shift(); }
      M.index = queued();
      M.queued = -1;
    } else {
      let i = -1;
      while (M.hist.length && i < 0) i = M.tracks.findIndex((t) => t.name === M.hist.pop());
      M.index = i >= 0 ? i : ((M.index - 1) % n + n) % n;
      M.queued = -1;
    }
    if (wantPlaying()) playIndex(smooth ? M.xfade : 0);
  }

  function onTime(a) {
    if (a !== current() || M.crossing || a.paused || !isFinite(a.duration)) return;
    if (M.tracks.length < 2 || !wantPlaying()) return;
    if (a.duration - a.currentTime <= M.xfade / 1000 && a.duration > (M.xfade / 1000) * 2) {
      M.crossing = true;
      setTimeout(() => { M.crossing = false; }, M.xfade + 300);
      step(1, true);
    }
  }

  function sync() {
    ensure();
    const a = current();
    if (wantPlaying()) {
      if (!a.src) playIndex(0);
      else if (a.paused) {
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        fade(a, gain(), FADE_MS);
        announce();
      } else fade(a, gain(), 250);
    } else if (a && !a.paused) {
      fade(a, 0, 500, () => { if (!wantPlaying()) a.pause(); });
      window.dispatchEvent(new CustomEvent('tl:track', { detail: { playing: false } }));
    }
  }

  function applyFilter() {
    const keep = M.all.filter((t) => (t.user || M.club) && !M.hidden.has(t.name));
    M.queued = -1;
    // Se conserva la pista que suena si sigue en la lista.
    const now = M.tracks[M.index % (M.tracks.length || 1)];
    M.tracks = keep;
    const at = now ? keep.findIndex((t) => t.url === now.url) : -1;
    M.index = at >= 0 ? at : 0;
  }

  async function loadTracks() {
    try {
      const list = await window.tvm.tracks.list();
      M.all = (Array.isArray(list) ? list : []).map((t) => (typeof t === 'string'
        ? { name: t, title: titleOf(t), artist: '', url: `../../assets/music/${encodeURIComponent(t)}`, user: false }
        : { name: t.name, title: t.title || titleOf(t.name), artist: t.artist || '', url: t.url, user: !!t.user }));
    } catch (e) { M.all = []; }
    applyFilter();
  }

  // Las canciones del club se bajan aparte y de a una (main/music-pack.js): cuando llega
  // alguna se rehace la lista, sin cortar lo que suena, y si no sonaba nada arranca.
  if (window.tvm && window.tvm.tracks && window.tvm.tracks.onChange) {
    window.tvm.tracks.onChange(async () => {
      const empty = !M.tracks.length;
      await loadTracks();
      window.dispatchEvent(new Event('tl:tracks'));
      if (empty && M.tracks.length && wantPlaying()) playIndex(0);
    });
  }

  /* ── Spotify como fuente ───────────────────────────────────────────────
   * Con «Spotify» elegido, las canciones de la app se callan y todo lo que ya
   * existe (tarjeta «Ahora suena», barra de arriba, página Música, botones)
   * muestra y maneja lo que suena en Spotify. Se le pregunta a Windows cada
   * ~1,5 s SÓLO en el menú y con la ventana a la vista: en una sala o partida
   * no se pregunta nada (lo último que se supo queda en la barra, y los botones
   * piden una sola lectura al tocarlos). */
  const S = {
    on: false, playing: false, title: '', artist: '', album: '', key: '', cover: '',
    pos: 0, dur: 0, at: 0, canSeek: false, status: 'idle', timer: 0, busy: false, heldPause: false,
    vol: -1, volAt: 0, volWant: null, volBusy: false,
    // Con la cuenta conectada (API web) se lee y se maneja por ahí; si no, por Windows.
    api: false, uri: '', device: null, shuffle: false, repeat: 'off', context: ''
  };
  const sNow = () => (S.title ? { title: S.title, artist: S.artist, name: `spotify:${S.key}`, user: false, spotify: true } : null);
  const sCur = () => {
    if (!S.dur) return 0;
    const extra = S.playing ? (performance.now() - S.at) / 1000 : 0;
    return Math.min(S.dur, Math.max(0, S.pos + extra));
  };
  function sEmit(changedTrack, changedPlay) {
    if (changedTrack || changedPlay) {
      const n = sNow();
      window.dispatchEvent(new CustomEvent('tl:track', { detail: n ? { ...n, playing: S.playing } : { playing: false } }));
    }
    if (changedPlay) window.dispatchEvent(new CustomEvent('tl:musicstate', { detail: { paused: !S.playing } }));
    // Estado o volumen nuevos: sólo cuando cambian, para no redibujar en cada lectura.
    const sig = `${S.status}|${S.vol >= 0 ? S.vol.toFixed(2) : '-'}`;
    if (sig !== S.sig) { S.sig = sig; window.dispatchEvent(new CustomEvent('tl:spotify', { detail: { status: S.status } })); }
  }
  /** Lo que devuelve la API, con la misma forma que lo que lee Windows. */
  async function sReadApi() {
    let r = null;
    try { r = await window.tvm.spotifyApi.player(); } catch (e) { r = null; }
    if (!r) return { ok: false, error: 'api' };
    if (!r.ok) {
      // Sin sesión válida: se vuelve a leer por Windows.
      if (r.code === 'login') { S.api = false; window.dispatchEvent(new CustomEvent('tl:spotifyapi', { detail: { connected: false } })); }
      return { ok: false, error: r.code || 'api' };
    }
    const d = r.data || {};
    S.device = d.device || null;
    S.shuffle = !!d.shuffle;
    S.repeat = d.repeat || 'off';
    S.context = d.context || '';
    if (!d.active || !d.item) return { ok: true, running: true, nodevice: !d.active };
    const it = d.item;
    S.uri = it.uri || '';
    return {
      ok: true, running: true, playing: d.playing, title: it.title, artist: it.artist, album: it.album,
      key: it.uri, cover: it.coverBig || '', pos: d.pos, dur: it.dur, age: 0, canSeek: true,
      vol: d.device && d.device.vol >= 0 ? d.device.vol : undefined
    };
  }
  /*
   * Lo que se acaba de pedir (pausa, saltar, otro tema) se muestra al toque y
   * se sostiene hasta que Spotify lo confirme (o pasen unos segundos): antes,
   * una lectura que llegaba un pelito tarde lo pisaba con lo viejo y parecía
   * que la pausa tardaba, que saltar no andaba o que el cambio de tema tosía.
   */
  const expectOn = () => S.expect && performance.now() < S.expect.until;
  function sExpect(e) { S.expect = { ...(expectOn() ? S.expect : {}), ...e, until: performance.now() + 3000 }; S.seq = (S.seq || 0) + 1; }
  async function sRead() {
    if (!S.on || S.busy || !window.tvm || !window.tvm.spotify) return;
    S.busy = true;
    const seq = S.seq || 0;
    let r = null;
    if (S.api && window.tvm.spotifyApi) r = await sReadApi();
    else { try { r = await window.tvm.spotify.get(); } catch (e) { r = null; } }
    S.busy = false;
    if (!S.on) return;
    // Una orden salió mientras leíamos: esta lectura ya es vieja.
    if (seq !== (S.seq || 0)) { setTimeout(sRead, 200); return; }
    if (r && r.ok !== false && expectOn()) {
      const E = S.expect;
      let pending = false;
      if (typeof E.playing === 'boolean' && !!r.playing !== E.playing) { r.playing = S.playing; r.pos = sCur(); r.age = 0; pending = true; }
      if (typeof E.pos === 'number' && Math.abs((Number(r.pos) || 0) + (r.playing ? Math.max(0, Number(r.age) || 0) : 0) - (E.pos + (S.playing ? (performance.now() - E.posAt) / 1000 : 0))) > 2.5) { r.pos = sCur(); r.age = 0; pending = true; }
      if (E.notKey && String(r.key || `${r.artist}|${r.title}`) === E.notKey) { pending = true; r.key = S.key; r.title = S.title; r.artist = S.artist; r.album = S.album; r.cover = S.cover; r.dur = S.dur; r.pos = sCur(); r.age = 0; }
      if (!pending) S.expect = null;
      else setTimeout(sRead, 450);
    }
    if (!r || r.ok === false) {
      const was = S.status;
      S.status = r && r.error === 'not windows' ? 'nowin' : 'error';
      if (was !== S.status) sEmit(false, false);
      return;
    }
    const title = String(r.title || '');
    const artist = String(r.artist || '');
    const key = String(r.key || `${artist}|${title}`);
    const playing = !!r.playing && !!title;
    const changedTrack = key !== S.key || title !== S.title;
    const changedPlay = playing !== S.playing;
    S.status = r.nodevice ? 'nodevice' : !r.running ? 'closed' : (title ? 'ok' : 'idle');
    S.title = title; S.artist = artist; S.album = String(r.album || ''); S.key = key;
    if (typeof r.cover === 'string') S.cover = r.cover;
    else if (changedTrack && r.mode !== 'smtc') S.cover = '';
    S.playing = playing;
    S.dur = Number(r.dur) || 0;
    S.pos = (Number(r.pos) || 0) + (playing ? Math.max(0, Number(r.age) || 0) : 0);
    S.at = performance.now();
    S.canSeek = !!r.canSeek && S.dur > 0;
    // Mientras se arrastra la barra no se pisa con lo que dice Windows.
    if (typeof r.vol === 'number' && performance.now() - S.volAt > 1500) S.vol = r.vol;
    sEmit(changedTrack, changedPlay);
    if (changedTrack) window.dispatchEvent(new CustomEvent('tl:spotifycover'));
  }
  function sLoop() {
    clearTimeout(S.timer);
    S.timer = 0;
    if (!S.on || M.inGame) return;
    if (!document.hidden) sRead();
    // En pausa se pregunta menos (el tiempo avanza solo mientras suena).
    S.timer = setTimeout(sLoop, document.hidden ? 5000 : S.playing ? 1500 : 4000);
  }
  /** Orden por la API; `false` si no se pudo (sin Premium, sin dispositivo…). */
  async function sApi(name, arg) {
    if (!S.api || !window.tvm.spotifyApi) return false;
    let r = null;
    try { r = await window.tvm.spotifyApi.cmd(name, arg); } catch (e) { r = null; }
    if (r && !r.ok && r.code) window.dispatchEvent(new CustomEvent('tl:spotifyerr', { detail: { code: r.code } }));
    return !!(r && r.ok);
  }
  async function sCmd(name, arg) {
    if (!window.tvm || !window.tvm.spotify) return;
    const apiName = name === 'toggle' ? (S.playing ? 'play' : 'pause') : name;
    if (name === 'toggle') sExpect({ playing: S.playing });
    else if (name === 'seek') sExpect({ pos: Number(arg) || 0, posAt: performance.now() });
    else if (name === 'prev' && sCur() > 3) { sExpect({ pos: 0, posAt: performance.now() }); S.pos = 0; S.at = performance.now(); }
    else if (name === 'next' || name === 'prev') { sExpect({ notKey: S.key }); S.pos = 0; S.at = performance.now(); }
    // `S.playing` ya se dio vuelta (optimista) antes de llamar acá: por eso 'play' si ahora dice que suena.
    const viaApi = await sApi(apiName, arg);
    if (!viaApi) { try { await window.tvm.spotify.cmd(name, arg); } catch (e) { /* sin Spotify */ } }
    // Spotify tarda un pelito en publicar el cambio: se relee enseguida.
    sRead();
    setTimeout(sRead, 600);
  }
  /** Volumen de Spotify (0–1), el del mezclador de Windows. Manda el último valor, uno a la vez. */
  async function sVolume(v) {
    S.vol = Math.min(1, Math.max(0, Number(v) || 0));
    S.volAt = performance.now();
    S.volWant = S.vol;
    if (S.volBusy || !window.tvm || !window.tvm.spotify) return;
    S.volBusy = true;
    while (S.volWant !== null) {
      const want = S.volWant;
      S.volWant = null;
      // Con cuenta: el volumen del dispositivo de Spotify (anda también en el celu). Si no, el de Windows.
      const viaApi = S.api && S.device && S.device.canVol ? await sApi('volume', want) : false;
      if (!viaApi) { try { await window.tvm.spotify.cmd('setvol', want); } catch (e) { /* sin Spotify */ } }
    }
    S.volBusy = false;
  }
  function setSpotify(on) {
    if (on === S.on) return;
    S.on = on;
    if (on) {
      S.status = 'idle';
      sync();
      sLoop();
    } else {
      clearTimeout(S.timer);
      S.timer = 0;
      Object.assign(S, { playing: false, title: '', artist: '', album: '', key: '', cover: '', dur: 0, pos: 0, heldPause: false });
      try { window.tvm.spotify.stop(); } catch (e) { /* nada */ }
      window.dispatchEvent(new CustomEvent('tl:track', { detail: { playing: false } }));
      S.sig = '';
      S.vol = -1;
      window.dispatchEvent(new CustomEvent('tl:spotify', { detail: { status: 'off' } }));
      sync();
    }
  }
  document.addEventListener('visibilitychange', () => { if (S.on && !document.hidden && !M.inGame) sLoop(); });

  window.TLMusic = {
    /** Interruptor, volumen (0–1) y si entran las canciones del club. */
    configure(enabled, volume, club, source) {
      M.enabled = enabled !== false;
      if (source !== undefined) M.source = source === 'spotify' ? 'spotify' : 'tl';
      setSpotify(M.enabled && M.source === 'spotify');
      if (typeof volume === 'number' && isFinite(volume)) M.volume = Math.min(1, Math.max(0, volume));
      const wantClub = club !== false;
      const clubChanged = wantClub !== M.club;
      M.club = wantClub;
      if (clubChanged && M.all.length) {
        const was = current();
        applyFilter();
        if (M.allowed && was && !was.paused) { playIndex(0); return; }
      }
      const a = current();
      if (a && !a.paused && wantPlaying()) fade(a, gain(), 150);
      if (M.allowed) sync();
    },
    /** La bienvenida terminó (o no hay): desde acá puede sonar. */
    async start() {
      M.allowed = true;
      if (!M.loading) M.loading = loadTracks();
      await M.loading;
      // La primera de la sesión es al azar; después van en orden.
      if (!M.started) {
        const intro = M.tracks.findIndex(isIntro);
        if (intro >= 0) M.index = intro;
        else if (M.tracks.length > 1) M.index = Math.floor(Math.random() * M.tracks.length);
      }
      M.started = true;
      sync();
    },
    /** Después de agregar o quitar canciones propias. */
    async reload() {
      const now = M.tracks[M.index % (M.tracks.length || 1)];
      await loadTracks();
      const at = now ? M.tracks.findIndex((t) => t.url === now.url) : -1;
      if (at >= 0) M.index = at;
      if (M.allowed && wantPlaying() && !(current() && !current().paused)) sync();
    },
    /** `false` = no suena música mientras hay una sala o partida abierta (menos trabajo para la PC). */
    setInGameMusic(on) {
      M.inGameOff = !on;
      if (M.allowed && M.inGame) this.setInGame(true);
    },
    /** `true` dentro de una sala o partida: se silencia. */
    setInGame(flag) {
      M.inGame = !!flag;
      if (S.on) { if (M.inGame) { clearTimeout(S.timer); S.timer = 0; } else sLoop(); }
      if (!M.allowed) return;
      // No se corta ni cambia de tema: sólo baja (en sala) o vuelve (en el menú).
      const a = current();
      if (a && !a.paused && wantPlaying()) fade(a, gain(), 900);
      else sync();
    },
    /** Cuánto va de la canción que suena (0 a 1), para la barrita del cartel. */
    progress() { if (S.on) return S.dur ? sCur() / S.dur : 0; const a = current(); return a && isFinite(a.duration) && a.duration ? Math.min(1, a.currentTime / a.duration) : 0; },
    /** Los temas con corazón (suenan más seguido) y los ocultos (no suenan). Son nombres de archivo. */
    setLists(likes, hidden) {
      M.likes = new Set(Array.isArray(likes) ? likes : []);
      const next = new Set(Array.isArray(hidden) ? hidden : []);
      const changed = next.size !== M.hidden.size || [...next].some((x) => !M.hidden.has(x));
      M.hidden = next;
      M.queued = -1;
      if (changed && M.all.length) {
        const now = M.tracks[M.index % (M.tracks.length || 1)];
        applyFilter();
        // Si el que suena quedó oculto, se pasa al siguiente.
        if (now && next.has(now.name) && M.allowed && wantPlaying()) { M.index = Math.floor(Math.random() * Math.max(1, M.tracks.length)); playIndex(0); }
      }
    },
    /** Pausa / reanuda sin tocar el interruptor de ajustes. */
    toggle() {
      if (S.on) {
        S.pos = sCur(); S.at = performance.now();
        S.playing = !S.playing;
        S.heldPause = false;
        sEmit(false, true);
        sCmd('toggle');
        return;
      }
      if (!M.allowed || !M.enabled) return;
      const a = current();
      if (!M.userPaused) {
        M.userPaused = true;
        if (a && !a.paused) fade(a, 0, 250, () => { if (M.userPaused) a.pause(); });
        state();
      } else {
        M.userPaused = false;
        state();
        if (a && a.src) {
          const p = a.play();
          if (p && p.catch) p.catch(() => {});
          fade(a, gain(), 300);
        } else sync();
      }
    },
    get paused() { return S.on ? !S.playing : M.userPaused; },
    /**
     * Otra cosa necesita el parlante (el tema de la página Club): se baja y se
     * frena el que suena, sin tocar la pausa del jugador ni cambiar de tema. Al
     * soltarlo sigue desde donde quedó.
     */
    hold(flag) {
      const next = !!flag;
      if (next === M.held) return;
      M.held = next;
      // Spotify también se pausa mientras tanto, y sigue sólo si lo pausamos nosotros.
      if (S.on) {
        if (next && S.playing) { S.heldPause = true; S.playing = false; sEmit(false, true); sCmd('toggle'); }
        else if (!next && S.heldPause) { S.heldPause = false; S.playing = true; S.at = performance.now(); sEmit(false, true); sCmd('toggle'); }
      }
      if (M.allowed) sync();
    },
    get enabled() { return M.enabled; },
    get volume() { return M.volume; },
    /** Salta a una parte del tema actual (0 a 1). */
    seek(f) {
      if (S.on) {
        if (!S.canSeek) return;
        const t = Math.min(1, Math.max(0, f)) * S.dur;
        S.pos = t; S.at = performance.now();
        sCmd('seek', t);
        return;
      }
      const a = current(); if (a && isFinite(a.duration) && a.duration) a.currentTime = Math.min(1, Math.max(0, f)) * a.duration; },
    /** Segundos que lleva y que dura el tema actual. */
    time() { if (S.on) return { cur: sCur(), dur: S.dur }; const a = current(); return a && isFinite(a.duration) ? { cur: a.currentTime, dur: a.duration } : { cur: 0, dur: 0 }; },
    /** Lugar en la lista y el tema que viene. */
    get position() { if (S.on) return { i: 0, n: 0 }; return { i: M.tracks.length ? (M.index % M.tracks.length) + 1 : 0, n: M.tracks.length }; },
    get upNext() { if (S.on) return null; const n = M.tracks.length; const t = n > 1 ? M.tracks[queued()] : null; return t ? { title: t.title, artist: t.artist } : null; },
    /** Pasa a un tema puntual (por nombre de archivo). `false` si no está entre los que suenan. */
    playName(name) {
      if (S.on) return false;
      const i = M.tracks.findIndex((t) => t.name === name);
      if (i < 0) return false;
      if (M.index % M.tracks.length === i && this.playing) return true;
      const here = M.tracks[M.index % M.tracks.length];
      if (here) { M.hist.push(here.name); if (M.hist.length > 40) M.hist.shift(); }
      M.index = i;
      M.queued = -1;
      if (M.userPaused) { M.userPaused = false; state(); }
      if (M.allowed && wantPlaying()) playIndex(0);
      return true;
    },
    next() { if (S.on) sCmd('next'); else step(1, false); },
    prev() { if (S.on) sCmd('prev'); else step(-1, false); },
    skip() { if (S.on) sCmd('next'); else step(1, false); },
    /** Spotify: si está elegido, en qué anda (`ok` · `idle` · `closed` · `error` · `nowin`) y la tapa (data URL). */
    get spotify() { return S.on ? { status: S.status, cover: S.cover, canSeek: S.canSeek, album: S.album, vol: S.vol, api: S.api, uri: S.uri, device: S.device, shuffle: S.shuffle, repeat: S.repeat, context: S.context } : null; },
    /** La cuenta de Spotify quedó conectada (o se desconectó): de dónde leer. */
    setSpotifyApi(on) { const next = !!on; if (next === S.api) return; S.api = next; S.cover = ''; S.key = ''; if (S.on) sRead(); },
    /** Una orden de la API (poner un tema, cola, aleatorio…) y releer. */
    async spotifyApi(name, arg) { const ok = await sApi(name, arg); setTimeout(sRead, 400); setTimeout(sRead, 1200); return ok; },
    /** Cambia el volumen de Spotify (0–1). */
    spotifyVolume(v) { if (S.on) sVolume(v); },
    /** Una lectura ya (por ejemplo, al abrir la página Música dentro de una sala). */
    spotifyRefresh() { if (S.on) sRead(); },
    /** Sólo para pruebas: duración del fundido. */
    setCrossfade(ms) { M.xfade = Math.max(0, Number(ms) || 0); },
    get count() { return M.tracks.length; },
    get tracks() { return M.all.map((t) => ({ name: t.name, title: t.title, artist: t.artist, user: t.user })); },
    /** El tema que suena ahora: { title, artist, name, user }. */
    get now() { if (S.on) return sNow(); const t = M.tracks[M.index % (M.tracks.length || 1)]; return t ? { title: t.title, artist: t.artist, name: t.name, user: !!t.user } : null; },
    get playing() { if (S.on) return S.playing; const a = current(); return !!(a && !a.paused && wantPlaying()); }
  };
})();
