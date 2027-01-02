'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { app } = require('electron');
const haxball = require('./haxball-settings');

const FILE = 'config.json';

const DEFAULTS = {
  version: 41,
  general: {
    gameUrl: 'https://www.haxball.com/play',
    nickname: '',
    launchOnStartup: false,
    confirmOnExit: true,
    /** En la pantalla de inicio: racha, partidos, goles y horas jugadas. */
    welcomeSummary: true,
    /**
     * Resolución de LA CANCHA, no de la ventana: `'AnchoxAlto'` dibuja el juego
     * a ese tamaño y lo estira hasta llenar la ventana (o la pantalla), o
     * `'auto'`, que es dibujarlo del tamaño que tenga la ventana, sin estirar.
     * El estirado lo hace el preload del juego (`applyGameViewport`).
     */
    resolution: 'auto',
    /**
     * La primera vez que corre esta versión, el cliente se queda con lo que el
     * jugador ya tenía puesto dentro de HaxBall (extrapolación, avatar, sonido)
     * en vez de pisárselo con los valores de fábrica. Después manda la config.
     */
    adoptedGameSettings: false,
    /**
     * Con qué tecla se abre el resumen del partido.
     *
     * Tab viene de fábrica, pero es la MISMA que HaxBall usa para el chat, y el
     * preload la corta en captura para que no hagan las dos cosas a la vez. O
     * sea que mientras esto diga `Tab`, el chat no se abre con Tab — que es
     * exactamente de lo que se quejan los que juegan con el chat abierto.
     *
     * Con cualquier otro valor (o con `''`, que es «ninguna») el preload deja
     * pasar Tab y vuelve a ser de HaxBall.
     */
    summaryKey: 'Tab',
    /**
     * Atajos dentro de la cancha (vacío = sin tecla): gráficos planos, lado fijo
     * (cambia No → Rojo → Azul) y colores propios de los equipos. Se cambian en vivo.
     */
    keyFlat: 'F3',
    keyMirror: 'F7',
    keyTeamColors: 'F10'
  },
  /**
   * Cómo quedó la ventana la última vez, para volver a abrirla igual.
   *
   * `width`/`height` son del CONTENIDO y `x`/`y` del marco: son las unidades que
   * devuelven `getContentSize()` y `getBounds()`, y las mismas que espera
   * `win:set-size`. Mezclar el tamaño exterior con el del contenido es lo que
   * hacía que la ventana abriera unos píxeles corrida de donde se la dejó.
   *
   * En cero significa «nunca se guardó»: ahí manda `general.resolution`.
   */
  window: {
    width: 0,
    height: 0,
    x: null,
    y: null,
    maximized: false
  },
  appearance: {
    accent: '#8B5CF0',
    /** Un solo tema para toda la app y para las pantallas de HaxBall. */
    theme: 'haxtral',
    /** Temas que armó el jugador: { id, label, description, dark, bg, text, accent } */
    customThemes: [],
    language: 'es',
    cleanMode: true,
    animations: true,
    /** Fondos difuminados y títulos en movimiento en el menú. */
    auraBg: true,
    /** Fondo elegido desde el perfil ('' = el de fábrica), si va en toda la app, y la tela de la camiseta. */
    auraScene: '',
    auraSceneAll: false,
    shirtCloth: 'telas',
    /** Intro del club al abrir la app y su sonido. */
    welcome: true,
    welcomeSound: true,
    /** Partículas doradas flotando en el menú. */
    sparks: false,
    /** Estilo de las partículas del menú: oro | estrellas | luciernagas | nieve | confeti. */
    sparkStyle: 'oro',
    /** Cantidad de partículas: 20 | 40 | 80. */
    sparkCount: 40,
    /** Transición entre pantallas del menú: off | fade | slide | zoom. */
    pageTransition: 'rail',
    themeHover: false,
    /** Densidad de los menús: compact | normal | comfy. Sólo espaciado, no toca el juego. */
    density: 'normal',
    /** Opacidad de los paneles (1 = sólidos). Más bajo deja ver el fondo, sin desenfoque. */
    glass: 1,
    /** Ancho de los paneles: `narrow` · `normal` · `wide`. */
    panelWidth: 'normal',
    /** Botones principales: `normal` · `flat` · `shine` · `outline`. */
    btnStyle: 'normal',
    /** Interruptores: `normal` · `square` · `check` · `thin`. */
    switchStyle: 'normal',
    /** Al pasar el mouse por tarjetas y filas: `normal` · `lift` · `glow` · `scale` · `none`. */
    hoverFx: 'normal',
    /** Tarjeta de perfil del menú: `normal` · `compact` · `carnet` · `minimal`. */
    profCard: 'normal',
    /** Avisos: `normal` · `pill` · `card` · `bar`. */
    toastStyle: 'normal',
    /** Encabezado de las páginas: `normal` · `crest` · `flat`. */
    heroStyle: 'normal',
    /** Menús desplegables: `system` (los de Windows) · `glass` (los del cliente). */
    dropdowns: 'system',
    /** Escudo del Club y tarjetas que se inclinan siguiendo el mouse (sólo en el menú). */
    tilt: true,
    /** El fondo del menú se corre un poco con el mouse (profundidad). */
    parallax: true,
    /** La tapa de la página Música late con los golpes del tema. */
    musicPulse: true,
    /** De dónde sale la música del menú: `tl` (las canciones de la app) · `spotify` (lo que suena en tu Spotify). */
    musicSource: 'tl',
    /** Spotify suena en la propia app (librespot), sin abrir Spotify. */
    spotifyInApp: true,
    // Tamaño de la interfaz: 'auto' (según el monitor) o un porcentaje fijo (60–150).
    uiScale: 'auto',
    /** Con la ventana achicada, la interfaz y el juego se achican con ella (como una pantalla completa en chico). */
    scaleWithWindow: true,
    /** Estructura de la interfaz: haxtral (la de la app) | classic | top (barra superior) | dock (dock flotante). */
    layout: 'haxtral',
    /** Alto de las filas de la lista de salas: dense | normal | large. */
    roomRows: 'normal',
    /** Barra fina de estado abajo (hora, club conectado, jugadores online). Apagada por defecto. */
    statusBar: false,
    /** El escudo "respira" en la barra lateral y la pantalla de inicio. */
    crestBreath: true,
    /** Cortina con el escudo al entrar a una sala. */
    roomCurtain: true,
    /** Si alguien escribe tu apodo en el chat: la línea se resalta y suena un aviso corto. */
    mentionAlert: true,
    /** Los interruptores rebotan al cambiar. */
    toggleBounce: true,
    /** Las filas de salas y ajustes entran una tras otra. */
    listStagger: true,
    /** Resplandor que late abajo mientras suena la música del menú. */
    musicGlow: true,
    /** El acento cambia solo, muy despacio (sólo en temas que usan el acento del jugador). */
    accentDrift: false,
    /** Destello en los bordes de la pantalla al hacer un gol, con el color del equipo. */
    goalEdge: true,
    /** Chispas sobre el nombre cuando entra un integrante verificado del club. */
    joinSparkle: true,
    /** Música del menú de salas (archivos en assets/music) y su volumen. */
    music: true,
    /** Incluir las canciones del club (además de las propias). */
    musicClub: true,
    /** Música también dentro de una sala o partida (más baja). Apagarla da menos trabajo a la PC. */
    musicInGame: true,
    /** Sonidos suaves al pasar el mouse y apretar botones. */
    uiSounds: true,
    /** Estilo de esos sonidos: soft | modern | arcade. */
    uiSoundStyle: 'modern',
    musicVolume: 0.35,
    /** Temas con corazón (suenan más seguido) y temas ocultos (no suenan): nombres de archivo. */
    musicLikes: [],
    musicHidden: [],
    /** Saca el chat de la pantalla durante la partida y en la sala. */
    hideChat: false,
    /** Cartel de marcador: default | club | neon | minimal | tv | match | cream | split | led | float | outline. */
    scoreboard: 'default',
    /** Tamaño del cartel de marcador (0.7 a 1.8). */
    scoreboardScale: 1,
    /** Dónde va el marcador: arriba (como HaxBall) o abajo. */
    scoreboardPos: 'top',
    /** Sonido de gol incluido: default | bocina | campanas | aplausos | silbato | tribuna | retro. */
    goalSfx: 'default',
    goalSfxVolume: 0.7,
    /** Sonido de patada incluido: default | lofi | vinilo | cassette | madera | bongo | burbuja | gota | tecla | cuero | pelotazo | marimba | chasquido | vidrio | pluck | redoblante. */
    kickSfx: 'default',
    kickSfxVolume: 0.7,
    /** Tamaño de la botonera flotante de la partida. */
    hudScale: 1,
    /** Factor de zoom de cámara: conserva la resolución nativa del canvas. */
    gameZoom: 1
  },
  // Ajustes propios de HaxBall (ver haxball-settings.js)
  game: {
    ...haxball.defaults(),
    chatTimestamps: false
  },
  perf: {
    flatGraphics: false,
    /**
     * FPS siempre desbloqueados: se le saca a Chromium el V-Sync y el limitador
     * del compositor. Combinado con desynchronized: false en el canvas, Electron 13
     * entrega ~900-1000 FPS fluidos sin stuttering.
     */
    unlockFps: true,
    /**
     * Límite de FPS, en cuadros por segundo. `0` es sin límite.
     *
     * Mismos valores que el cliente Zero (0/30/60/144/240). Si se elige un
     * techo, el limitador saltea cuadros para no pasar de ese número.
     */
    fpsCap: 0,
    highProcessPriority: true,
    disableBackgroundThrottling: true,
    // GPU
    gpuRasterization: true,
    zeroCopy: true,
    /** Experimental: deja el canvas del juego en modo desincronizado (menos retardo de pantalla). */
    lowLatencyCanvas: false,
    forceGpu: false,
    highPerformanceGpu: true,
    noOcclusionPause: true,
    /** Preferencia de GPU de alto rendimiento y sin optimizaciones de pantalla completa de Windows para Haxtral.exe. */
    windowsTweaks: false,
    /** Plan de energía de máximo rendimiento sólo mientras estás en una partida (ver power-plan.js). */
    powerBoost: false,
    /** Abre la app ya en pantalla completa (para PCs que se traban al cambiar con F11 con el juego andando). */
    startFullscreen: true,
    /** Opcional: reusa la simulación del cuadro anterior si pasó <4 ms (ver patchLightSim). */
    lightSim: true,
    /** Vista 3D de la cancha (ver view-3d.js). Apagada de fábrica. Se prende y apaga en vivo. */
    view3d: false,
    /**
     * Vista vertical en 2D (ver vertical-patch.js): la cancha girada de arco a
     * arco, tu equipo atacando hacia arriba. En vivo. Con la vista 3D prendida
     * no se usa (la 3D tiene su propia cámara Vertical).
     */
    vertical: false,
    /**
     * Inclinación de la vista vertical: plana cerca de tu arco y, a medida que
     * la pelota avanza al arco rival, la cámara se inclina para ver más cancha
     * por delante (ver TILT en vertical-patch.js). En vivo.
     */
    verticalTilt: true,
    /** Perspectiva de la vista 3D: dron | tribuna | tv | vertical. Se cambia en vivo. */
    view3dCam: 'tribuna',
    /** «Modo PC lenta»: apaga de una vez lo visual que cuesta. `lowEndBackup` guarda lo que había para volver. */
    lowEnd: false,
    lowEndBackup: null,
    /** Resultado de la prueba de la PC (ver pc-test.js). `null`: todavía no se hizo y arranca sola. */
    pcTest: null,
    // Audio
    lowLatencyAudio: true,
    // Diagnóstico
    disableHardwareAcceleration: false
  },
  overlay: {
    enabled: false,
    position: 'top-right',
    opacity: 0.85,
    showFps: true,
    showPing: true,
    showLatency: false,
    showClock: false,
    showSession: true
  },
  replays: {
    folder: path.join(os.homedir(), 'Downloads')
  },
  /**
   * La última sala en la que estuviste, para poder volver. Ver `rememberRoom`
   * en main.js: se guarda el token porque es lo único con lo que se entra, y el
   * nombre sólo para poder decir a dónde se vuelve.
   */
  rooms: {
    lastToken: null,
    lastName: null,
    lastAt: 0
  },
  /**
   * Los avisos de amigos que además suenan.
   *
   * El aviso visual (el toast) sale siempre: es la respuesta a algo que pasó y
   * no molesta a nadie. El sonido sí interrumpe —suena arriba de la partida— así
   * que va por separado y cada tipo se apaga solo.
   *
   * No hay archivos de audio: los tonos los sintetiza la ventana con WebAudio
   * (ver `notifySound()` en app.js). Así el aviso no depende de un .mp3 que
   * empaquetar, y suena igual con el juego mudo.
   */
  notify: {
    messages: true,
    invites: true,
    requests: true,
    volume: 0.5
  },
  /** Tokens de salas marcadas como favoritas. */
  favorites: [],
  discord: {
    enabled: true,
    // Aplicación de Discord del cliente. El nombre que Discord muestra en
    // grande («jugando a …») es el nombre de ESTA aplicación, no algo que se
    // pueda mandar por RPC: se cambia en discord.com/developers.
    appId: '1557982543301574767',
    showRoom: false
  },
  avatar: {
    /** Avatar fijo de HaxBall: hasta 2 caracteres (clave `avatar`). */
    static: '',
    /** Si está en true, el cliente rota los cuadros con /avatar. */
    animated: false,
    frames: '',
    /** Piso real: 500 ms. Más rápido llena el chat de "Avatar set". */
    intervalMs: 700
  },
  /**
   * Controles del juego: { códigoDeTecla: acción }. Vacío significa "los que
   * tenga HaxBall"; en cuanto el jugador toca algo se guarda el mapa entero.
   */
  keys: {},
  /**
   * Bandera con la que te ven en las salas. Vacío = la que detecte HaxBall solo.
   * Se escribe en `geo_override`, que le gana a la detección automática.
   */
  countryOverride: '',
  /**
   * Personalización: avatar, pelota, sonidos y aspecto en la lista de jugadores.
   * El nombre `vip` es histórico y se conserva para no perder lo ya guardado;
   * en Haxtral todo está habilitado y no hay inicio de sesión con Discord.
   */
  vip: {
    /** Perfil de Discord, o null si nunca inició sesión. */
    discord: null,
    /** Imagen del avatar. Se copia a userData; sólo la ve quien la puso. */
    avatarImage: '',
    /**
     * Imagen de la pelota. Mismas reglas que el avatar: se copia a userData y la
     * dibuja tu propia máquina sobre la cancha, así que sólo la ves vos —
     * HaxBall no transmite nada del aspecto de la pelota.
     *
     * La imagen es de todos; que se MUEVA (un GIF) es lo que pide el rol.
     */
    ballImage: '',
    /** Zoom/posición/giro de cada imagen (editor «Ajustar imagen»). `on:false` = como siempre. */
    avatarCrop: { on: false, z: 1, x: 0, y: 0, r: 0, fx: false },
    ballCrop: { on: false, z: 1, x: 0, y: 0, r: 0, fx: false },
    /** Imagen propia de césped (sólo la ves vos) y su zoom/posición/giro. */
    pitchImage: '',
    pitchCrop: { on: false, z: 1, x: 0, y: 0, r: 0, fx: false, st: false },
    /** Sonido de gol propio. Idem: archivo copiado a userData. */
    goalSound: '',
    goalVolume: 0.7,
    /**
     * Sonido propio para los golpes a la pelota. Suena con los toques de
     * CUALQUIERA, no sólo con los tuyos, y sólo lo oís vos: es tu máquina la
     * que lo reproduce, igual que el sonido de gol.
     */
    hitSound: '',
    hitVolume: 0.7,
    /**
     * Cómo te ven en la lista de jugadores los OTROS que tienen el cliente.
     *
     * A diferencia del resto de los cosméticos, esto no lo dibuja tu máquina
     * sino la de ellos: viaja en el latido de presencia y el servidor lo limpia
     * antes de repartirlo. Vacío = como cualquiera.
     */
    cosmetics: {
      /** Id de uno de los degradados de la lista, o vacío. */
      gradient: '',
      font: 'default',
      /** Forma de la fila (ver PEER_STYLES en game-preload.js). La de entrada es Galaxia. */
      style: 'galaxia',
      /** Un emoji de una lista cerrada que va delante de tu nombre, o vacío. */
      icon: ''
    },
    /**
     * El cartel de teclas sobre la cancha.
     *
     * Muestra ACCIONES, no teclas: una flecha por dirección y un símbolo para
     * patear, que se encienden con cualquiera de las teclas atadas a esa acción
     * (ver `keystrokes` en game-preload.js). Sólo lo ve quien lo tiene puesto.
     */
    keystrokes: {
      enabled: false,
      /**
       * Dónde queda, en PORCENTAJE del alto y el ancho de la ventana.
       *
       * En porcentaje y no en píxeles a propósito: la resolución de la ventana
       * se cambia desde Ajustes, y una posición en píxeles dejaría el cartel
       * fuera de la pantalla —o encima de la cancha— cada vez que se achica.
       */
      x: 3,
      y: 70,
      /** De 0,7 a 1,6. Multiplica el lado de cada tecla. */
      scale: 1,
      /** Color del encendido. Vacío = el acento del tema. */
      color: '',
      /** El botón de patear se puede sacar y dejar sólo las direcciones. */
      showKick: true
    }
  },
  /**
   * Identidades de HaxBall. La clave real vive en el localStorage del juego
   * (`player_auth_key`); acá se guardan las que el jugador quiera conservar
   * para poder cambiar entre ellas.
   */
  auth: {
    items: [],
    activeId: null
  },
  updates: {
    /**
     * Sólo esto es configurable. La URL del feed y el canal están fijos en
     * updater.js: de ahí sale el instalador que después se ejecuta en la
     * máquina del jugador, así que no puede depender de la config.
     */
    autoCheck: true
  },
  /**
   * Lo que el cliente le cuenta al sitio. Las dos cosas son opcionales y se
   * pueden apagar: el cliente entero anda sin internet y sin cuenta. Qué sale
   * exactamente de la PC está en `src/main/panel.js`.
   */
  /**
   * Tu carrera en el cliente. Todo se cuenta acá, en tu PC: son números tuyos y
   * el cliente anda sin cuenta ni internet. Iniciar sesión sólo hace falta para
   * VERLOS (y, más adelante, para que suban a tu perfil del sitio).
   *
   * Los goles y las asistencias salen del mismo motor que arma el resumen del
   * partido, así que dependen del parche del bundle y sólo cuentan en partidas
   * de verdad: mirar un replay no suma nada.
   */
  stats: {
    sessions: 0,
    secondsPlayed: 0,
    lastPlayed: null,
    /** Partidos que arrancaron con vos adentro. */
    matches: 0,
    goals: 0,
    assists: 0,
    ownGoals: 0,
    /** Días seguidos abriendo el cliente, y el récord. */
    streak: 0,
    bestStreak: 0,
    /** El último día que se abrió, `YYYY-MM-DD` en hora local. */
    lastDay: null
  },

  /**
   * A quién no querés leer.
   *
   * Es una lista de APODOS, y no puede ser otra cosa: adentro de la cancha
   * HaxBall no tiene identidad —ver `myShare` en app.js—. De ahí salen los dos
   * límites, que están a la vista en la interfaz: si esa persona se cambia el
   * nombre vuelve a aparecer, y si otro se pone el mismo nombre también se
   * silencia. Se filtra en TU pantalla y nada más: no se le avisa a nadie ni
   * sale de la máquina.
   */
  chat: {
    muted: []
  },
  /*
   * Lo que el cliente dibuja SOBRE la cancha.
   *
   * Todo lo de acá pasa por un solo filtro: ¿le da al jugador información que
   * un rival con HaxBall pelado no tenga en ese mismo instante? Si la respuesta
   * es sí, no va. Lo que hay son ayudas de lectura —encontrarte a vos mismo,
   * distinguir equipos sin depender del color, seguir una pelota que va a mil—
   * y devoluciones de algo que ya pasó. Nada predice nada.
   *
   * `replay*` es la excepción y por eso está separado: en una grabación no hay
   * a quién ventajear, así que ahí las mismas ayudas van sin límite.
   */
  /**
   * Grosor de líneas y tamaño de fichas y pelota. Todo es un multiplicador sobre
   * lo que dibuja HaxBall (1 = como viene) y sólo cambia TU pantalla: no toca la
   * física ni lo que ven los demás. «Gráficos planos» (perf) manda sobre el
   * grosor. Ver `visual` en game-preload.js.
   */
  visual: {
    pitchLine: 1,
    discLine: 1,
    ballLine: 1,
    ballSize: 1,
    discSize: 1,
    /** Acabado de la cancha: `none` · `wood` · `ice` · `sand` · `concrete` · `night`. */
    texture: 'none',
    /** Escudo del club como marca de agua en el círculo del medio. */
    crest: false,
    crestOpacity: 0.18,
    crestSize: 0.45,
    /** Color de las líneas claras de la cancha y de los palos. Vacío = como viene. */
    lineColor: '',
    postColor: '',
    /** Estilo de los palos: `default` · `metal` · `gold` · `neon` · `wood` · `glass` · `ball`. */
    postStyle: 'default',
    /** Contorno de las fichas y de la pelota. Vacío = como viene. */
    discOutline: '',
    ballOutline: '',
    /** Aspecto de la pelota: `default` · `soccer` · `neon` · `gold` · `beach` · `eight` · `star`. */
    ballStyle: 'default',
    /** Resplandor alrededor de las pelotas con efecto (galaxia, fuego…). */
    ballAura: true,
    /** Estela de la pelota, según el diseño elegido. Con la pelota común no hay. */
    ballTrail: true,
    /** Largo de la estela y fuerza de los efectos (1 = como vienen). */
    ballTrailLen: 1,
    ballFx: 1,
    /** Color de la pelota (se multiplica sobre su relleno). Vacío = como viene. */
    ballColor: '',
    /** Brillo de neón en las líneas de la cancha. */
    lineGlow: false,
    /** Luz de la cancha: `none` · `vignette` · `spot` · `corners`. */
    pitchLight: 'none',
    /** Brillo y contraste de la cancha (1 = como viene). Van al cache del estadio: no cuestan nada por cuadro. */
    pitchBright: 1,
    pitchContrast: 1,
    /** Colores de los equipos sólo en tu pantalla: `room` = los de la sala, `mine` = los tuyos. */
    teamColors: 'room',
    teamRed: '#e0b04a',
    teamBlue: '#9aa3b5',
    /** Con esto sólo se cambian las camisetas de fábrica: las que puso la sala se respetan. */
    teamKeepKits: false,
    /** El anillo gris que HaxBall dibuja alrededor de tu ficha: color (vacío = blanco), opacidad, distancia y difuminado. */
    ownRingColor: '',
    ownRingAlpha: 0.3,
    ownRingRadius: 25,
    ownRingSoft: 0,
    /** Clima sobre la cancha: `none` · `rain` · `storm` · `snow` · `fog` · `dust`. */
    pitchWeather: 'none',
    /** Cuánto clima (0.2–1). */
    pitchWeatherAmount: 0.6,
    /** Marcador de piso en cada mitad: `none` · `white` · `team`. */
    pitchScore: 'white',
    /** Opacidad del marcador de piso. */
    pitchScoreOpacity: 0.13,
    /** Estilo del cartel: `cancha` (el número grande y tenue) · `ring` · `solid` · `outline` · `neon` · `badge` · `3d`. */
    pitchScoreStyle: 'cancha',
    /** Tipografía: `default` · `impact` · `mono` · `serif` · `round` · `outfit`. */
    pitchScoreFont: 'default',
    /** Tamaño (0.5–1.6) y distancia al medio (0.25–0.8 de media cancha). */
    pitchScoreSize: 1,
    pitchScorePos: 0.5,
    /** `kickoff` (sólo en el saque) o `always` (queda tenue durante el juego). */
    pitchScoreMode: 'always',
    /** Entrada: `rise` · `zoom` · `slide` · `drop`. */
    pitchScoreAnim: 'rise',
    /** Anillo y rayitas al convertir. */
    pitchScoreBurst: true,
    /** Colores propios por equipo (vacío = los del equipo). */
    pitchScoreColorR: '',
    pitchScoreColorB: '',
    /** Sombra suave bajo las fichas y la pelota. */
    softShadows: false,
    /** Aspecto de las fichas: `default` · `sphere` · `glass` · `neon` · `metal` · `bubble` · `target` · `stripes` · `gem` · `cartoon` · `dots`. */
    discStyle: 'default',
    /** Tu aro: `default` · `double` · `dashed` · `crown`. Color vacío = el acento. */
    ringStyle: 'default',
    ringColor: '',
    /** Cola de color detrás de tu ficha. */
    selfTrail: false,
    selfTrailColor: '',
    /** Nombres sobre las fichas. Vacío/1 = como vienen. */
    nameScale: 1,
    nameColor: '',
    nameOutline: false,
    nameFont: 'default',
    /** Chat del juego. `chatBg` -1 = como viene. */
    chatScale: 1,
    chatBg: -1,
    chatFont: 'default',
    /** Opacidad de todo el chat y del cuadro de FPS/ping. */
    chatOpacity: 1,
    statsOpacity: 1,
    statsStyle: 'default',
    /** El cuadro del ping: tamaño (`min` · `chico` · `medio`), dibujo (`line` · `bars` · `none`), FPS y lugar (`bl` · `br` · `tl`). */
    statsSize: 'min',
    statsGraph: 'line',
    statsFps: true,
    statsPos: 'bl',
    /** La sala: fondo (ver room-bg.js, o `vivo` para el que se mueve), títulos de Rojo y Azul, cuánto tapa el tablero y el grano. */
    roomBg: 'corte',
    roomHeads: 'luz',
    roomAlpha: 1,
    roomGrain: false,
    /** Chat, ping y botones de la sala: borde (`color` · `white` · `none`) y oscuridad del velo. */
    roomBorder: 'color',
    roomDark: 0.27,
    /** Sonido del palo cuando la pelota le pega. */
    /** Fondo de los menús: `none` · `club` · `aurora` · `grid`. */
    menuBg: 'none'
  },
  /**
   * Looks guardados con nombre: un conjunto de ajustes visuales que se aplica
   * de un clic. `saved`: [{ name, data }].
   */
  /**
   * Presets por cancha: { nombreDelMapa: { ballSize, discSize, ballLine, discLine, pitchLine } }.
   * Al entrar a una sala con ese mapa se usan esos tamaños y grosores en vez de los de siempre.
   */
  mapPresets: {},
  looks: {
    saved: []
  },
  pitch: {
    ball3d: false,
    /**
     * El color de la cancha. Ver el bloque grande de `skinPitch` en
     * game-preload.js para cómo se pinta sin tapar las líneas.
     *
     * Viene apagado: la cancha de HaxBall es parte de cómo se lee el juego y
     * cambiarla es una decisión, no un valor de fábrica.
     */
    skin: {
      /** `off` · `theme` (sigue el tema del cliente) · `custom` (el color de acá). */
      mode: 'off',
      color: '#2e7d5b',
      /** Cuánto pesa el tono nuevo, de 0 a 1. */
      strength: 0.8,
      /** Oscurecer (negativo) o aclarar (positivo), de -0,6 a 0,6. */
      brightness: 0,
      /**
       * El afuera de la cancha. Vacío = el mismo tono que el campo, que es lo
       * que se ve bien sin decidir nada: la fusión le respeta la luminosidad,
       * así que el borde igual queda más oscuro que el césped.
       */
      outside: '',
      /** Franjas de césped cortado. `0` las apaga; entre 4 y 24 se ven bien. */
      stripes: 0,
      /** Segundo color, el de las franjas ('' = el mismo del campo). */
      stripeColor: '',
      /** Forma del corte del césped: `lines` · `diagonal` · `checker` · `circles` · `diamonds`. */
      cut: 'lines',
      /** Cuánto se ve tu imagen de césped (vip.pitchImage). */
      imageAlpha: 1,
      /** Relieve de los bordes de la cancha: `none` · `sunken` (hundida) · `raised` (elevada). */
      relief: 'none',
      reliefAmount: 0.6
    },
    /**
     * Modo espejo: `off` · `red` · `blue`.
     *
     * El lado que querés ver SIEMPRE. Jugando del otro, la cancha se da vuelta
     * entera —y las teclas con ella— así que te seguís viendo donde estás
     * acostumbrado. Ver «Parche 8» en game-patch.js y `wantMirror` en
     * game-preload.js.
     *
     * Viene apagado. No es una ayuda que se pueda dejar puesta y olvidar: te
     * cambia izquierda por derecha, y eso hay que elegirlo.
     */
    mirror: 'off',
    /** Aro en tu propio disco. Encontrarte en un 4v4 es la fricción número uno. */
    selfRing: false,
    /**
     * Modo daltónico: un aro por equipo que se distingue por FORMA (lleno o
     * punteado) y no por color, así que sirve igual con los colores que le
     * ponga la sala.
     */
    teamRings: false,
    /** Destello del color del equipo que convirtió. */
    goalFlash: true,
    /** Sacudón de cámara en el gol. */
    goalShake: true,
    /** Festejo extra cuando mete un gol alguien del plantel verificado. */
    goalClub: true,
    /** Con 2+ socios en un equipo, ese equipo se ve con la camiseta del club (sólo en tu pantalla). */
    clubKit: false,
    /** Aro dorado en las fichas de los del club (sólo en tu pantalla). */
    clubGlow: false,
    /** Ver los efectos de ficha de los demás de Haxtral (burbuja, vidrio, neón…). Van pintados en su textura: no cuestan por cuadro. */
    peerFx: false,
    /** Camisetas lisas: cada equipo en su color, sin las camisetas de la sala (sólo en tu pantalla). */
    plainKits: false,
    /** Mapa chico de la cancha en la esquina de abajo a la derecha. */
    minimap: false,
    /** Mapa chico: tamaño (0.6–1.6), esquina (br, bl, tl), transparencia fija (0.3–1) y estilo (grass, dark, lines). */
    miniSize: 1,
    miniCorner: 'br',
    miniOpacity: 1,
    miniStyle: 'grass',
    /** Mapa chico: casi transparente cuando algo pasa por debajo. */
    miniFade: true,
    /** Mapa chico: puntito dorado en los del club. */
    miniClub: true,
    /** Mapa chico: tu ficha más grande. */
    miniBigMe: false,
    /** Mapa chico: pelota más grande, con aro amarillo. */
    miniBigBall: false,
    /** Cartel con el escudo cuando hay 3+ socios en la sala. */
    clubArrival: true,
    /** Línea de posesión en el borde de abajo del marcador. */
    possessionBar: true,
    /**
     * Estela de la pelota: por dónde ESTUVO, nunca por dónde va.
     *
     * Sólo en grabaciones. En vivo pasaba el filtro de arriba —es pasado, no
     * predicción— pero igual se sacó: encima de una pelota que va a mil, la
     * cola tapa justo el pedazo de cancha que hay que mirar. En un replay, en
     * cambio, es para lo que uno lo abre.
     */
    replayTrail: true,
    /** Cuánta cola se ve, en milisegundos de partido. */
    trailMs: 320,
    /**
     * La estela deja de ser una cola y pasa a ser todo el camino de la pelota
     * desde el saque. Viene APAGADA: encendida, la estela deja de parecer una
     * estela y se lee como una mancha —que es justo lo que hace el mapa de
     * calor— y las dos cosas se confunden. Quien la quiera, la prende.
     */
    replayFullTrail: false,
    /** En replays, un aro marca al último que tocó la pelota. */
    replayLastTouch: true,
    /**
     * Cámara libre en replays: arrastrar con el mouse corre la vista, doble
     * clic la devuelve. En vivo no existe — ver el bloque de arriba.
     */
    replayFreeCam: true,
    /** Mapa de calor de la pelota, acumulado durante la grabación. */
    replayHeatmap: false
  }
};

let cache = null;
const listeners = new Set();
function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function configPath() {
  return path.join(app.getPath('userData'), FILE);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Deep merge que conserva claves desconocidas pero garantiza los defaults. */
function merge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    // `{ clave: { __replace: X } }` pisa el subárbol en vez de fusionarlo. Hace
    // falta para poder BORRAR entradas de un mapa —desasignar una tecla de los
    // controles, por ejemplo—, cosa que un merge profundo por sí solo no puede.
    if (isPlainObject(value) && '__replace' in value) {
      out[key] = JSON.parse(JSON.stringify(value.__replace));
      continue;
    }
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? merge(out[key], value) : value;
  }
  return out;
}

/** Migra configs viejas: v1 tenía plugins, v2 pantalla completa automática. */
function migrate(stored) {
  if (!stored) return stored;
  const next = { ...stored };

  // YouTube Music se sacó del cliente: se limpian sus restos del config.
  delete next.music;
  if (next.discord) { next.discord = { ...next.discord }; delete next.discord.showMusic; }

  if (!(next.version >= 2)) {
    delete next.plugins;
    if (next.appearance) {
      delete next.appearance.theme;
      delete next.appearance.glass;
      delete next.appearance.zoom;
      delete next.appearance.gameFilter;
    }
  }
  if (!(next.version >= 3)) {
    if (next.general) delete next.general.fullscreenOnPlay;
    delete next.cloud;
  }

  // La app de Discord se agregó después: las configs que ya existían tienen el
  // campo vacío y el merge con los defaults no lo pisa.
  if (!(next.version >= 4) && next.discord && !next.discord.appId) {
    delete next.discord.appId;
    if (next.discord.enabled === false) delete next.discord.enabled;
  }

  // v5: el tema dejó de ser sólo del juego y pasó a mandar en toda la app.
  if (!(next.version >= 5)) {
    if (next.appearance && next.appearance.gameTheme) {
      next.appearance.theme = next.appearance.gameTheme;
      delete next.appearance.gameTheme;
    }
    // Antes el avatar animado se guardaba suelto y no se restauraba al abrir.
    if (next.avatar && next.avatar.frames && next.avatar.animated === undefined) {
      next.avatar.animated = true;
    }
    // Los ajustes que ahora maneja la app (extrapolación, sonido, avatar) los
    // tenía HaxBall en su propio localStorage: se adoptan en el primer arranque
    // en vez de reemplazarlos por los valores de fábrica.
    if (next.general) next.general.adoptedGameSettings = false;
  }

  // v6: el servidor de actualizaciones dejó de ser configurable. Se borran los
  // campos viejos para que un config.json de antes no siga arrastrando una URL.
  if (!(next.version >= 6) && next.updates) {
    delete next.updates.feedUrl;
    delete next.updates.channel;
  }

  // v7: los dos interruptores de cuadros pasaron a ser un solo modo de tres
  // estados. Tenerlos sueltos dejaba activar "sin límite" sin sacar el V-Sync,
  // que gastaba CPU sin dar un cuadro más.
  if (!(next.version >= 7) && next.perf) {
    if (next.perf.fpsMode === undefined) {
      next.perf.fpsMode = next.perf.uncapFps ? 'unlimited' : next.perf.noVsync ? 'nolimit' : 'vsync';
    }
    delete next.perf.noVsync;
    delete next.perf.uncapFps;
  }

  // v8: los modos de cuadros pasaron a ser un solo interruptor. El techo dejó
  // de configurarse a mano: lo calcula el cliente según el monitor.
  if (!(next.version >= 8) && next.perf) {
    if (next.perf.unlockFps === undefined) {
      // Sin un modo guardado, lo de fábrica: destrabado. Antes un `fpsMode` que
      // no existía contaba como «con V-Sync» y dejaba los FPS en los Hz del
      // monitor a todo el que venía de una versión vieja. Ver v18.
      next.perf.unlockFps = next.perf.fpsMode === undefined ||
        next.perf.fpsMode === 'unlimited' || next.perf.fpsMode === 'nolimit';
    }
    delete next.perf.fpsMode;
    delete next.perf.fpsTarget;
  }

  // v9: bloquear la publicidad de haxball.com dejó de ser opcional. Se borra la
  // clave para que un config viejo con el interruptor apagado no arrastre nada.
  if (!(next.version >= 9) && next.perf) delete next.perf.blockAds;

  // v10: el techo de cuadros dejó de ser configurable y quedó fijo en 3×.
  if (!(next.version >= 10) && next.perf) delete next.perf.fpsCeiling;

  // v11: el fondo dejó de animarse (blobs y aura quietos), así que «Fondo
  // animado» no apagaba nada. Se borra para que un config viejo no lo arrastre.
  if (!(next.version >= 11) && next.appearance) delete next.appearance.ambient;

  /*
   * v12: vuelve el techo de cuadros como opción del jugador, ahora con los
   * valores del cliente Zero. Se borró en la v10 porque el cliente lo calculaba
   * solo a partir del refresco; esa cuenta ya no existe.
   *
   * Los `fpsCeiling` viejos no se recuperan: eran un multiplicador del refresco
   * (2,5× / 1,5×), no cuadros por segundo, así que no hay a qué traducirlos.
   */
  if (!(next.version >= 12) && next.perf && next.perf.fpsCap === undefined) {
    next.perf.fpsCap = 0;
  }

  /*
   * v13: las ayudas sobre la cancha. No hay nada que migrar —es una rama nueva
   * y `merge` le pone los defaults sola—, pero la versión igual sube: es lo que
   * hace que un config viejo pase por acá una vez en vez de quedarse con la
   * rama a medias si mañana se le agrega un campo.
   */

  /*
   * v14: la estela pasó a ser sólo de grabaciones (`replayTrail`, que viene
   * prendida). `trail` era el interruptor en vivo y se borra: `merge` conserva
   * las claves que no conoce, así que si no se lo saca a mano queda para
   * siempre en el config de todos, sin que nadie lo lea.
   */
  if (!(next.version >= 14) && next.pitch) delete next.pitch.trail;

  /*
   * v16: el modo espejo (`pitch.mirror`). Campo nuevo con default, así que no
   * hay nada que traducir —`merge` se lo pone sola— pero la versión igual sube:
   * es lo que hace que un config viejo pase por acá una sola vez.
   */

  /*
   * v17: la resolución pasó a ser del juego y no de la ventana. Antes
   * `1360x860` era el tamaño con el que se creaba la ventana, y estaba en el
   * config de todos sin que nadie lo eligiera; con el significado nuevo sería
   * estirar la cancha a 1360×860 en cualquier ventana. Pasa a `'auto'`, que es
   * lo que ya se veía: la cancha del tamaño de la ventana. Una resolución
   * elegida a mano se respeta.
   */
  if (!(next.version >= 17) && next.general && next.general.resolution === '1360x860') {
    next.general.resolution = 'auto';
  }

  /*
   * v18: «FPS sin límite» vuelve a prenderse, una vez.
   *
   * La v8 lo dejaba apagado a los que venían de antes aunque nunca lo hubieran
   * elegido, y el interruptor se había caído del panel: esos jugadores quedaban
   * con los FPS clavados en el refresco del monitor sin forma de volver. Ahora
   * el interruptor está de nuevo en Rendimiento, así que el que lo quiera
   * apagado lo apaga y queda apagado.
   */
  if (!(next.version >= 18) && next.perf && next.perf.unlockFps === false) {
    next.perf.unlockFps = true;
  }

  if (!(next.version >= 19) && next.appearance && next.appearance.theme === 'tvm') {
    next.appearance.theme = 'toda';
  }

  if (next.overlay) next.overlay.enabled = false;

  if (!(next.version >= 20) && next.appearance) {
    const customThemes = Array.isArray(next.appearance.customThemes)
      ? next.appearance.customThemes
      : [];
    const keepsCustomTheme = customThemes.some((theme) => theme && theme.id === next.appearance.theme);
    if (!keepsCustomTheme) next.appearance.theme = 'toda';
  }

  if (!(next.version >= 21)) {
    if (next.discord) {
      next.discord.showRoom = false;
    }
  }

  // v23: la aplicación de Discord es una sola. El nombre de «jugando a …» sale de ella, y las
  // configs que venían de instalaciones viejas guardaban otra, así que a algunos les aparecía
  // con otro nombre. Se vuelve a la de siempre.
  if (!(next.version >= 23) && next.discord) next.discord.appId = DEFAULTS.discord.appId;

  // v24: «Modo daltónico» (aro punteado en los azules) le aparecía prendido a gente que nunca lo
  // eligió, con configs que venían de instalaciones viejas. Se apaga una sola vez; quien lo
  // quiera lo vuelve a prender en Fichas y queda así.
  if (!(next.version >= 24) && next.pitch) next.pitch.teamRings = false;

  // v25: la música del menú vuelve a venir prendida para todos, una sola vez (con la canción de
  // arranque nueva) y con el volumen al 50 %. Quien la tenía apagada la escucha al actualizar; la
  // puede volver a apagar o bajar desde la barra de arriba y queda así.
  if (!(next.version >= 25) && next.appearance) {
    next.appearance.music = true;
    next.appearance.musicClub = true;
    // Y el volumen, a la mitad: la canción nueva se tiene que oír aunque lo hubieran bajado.
    next.appearance.musicVolume = 0.5;
  }

  // v26: con las siete canciones nuevas (y sin la de Free Fire), la música del menú vuelve a venir
  // prendida para todos, una sola vez. Quien no la quiera la apaga desde Ajustes (o la barra de
  // arriba) y queda así.
  if (!(next.version >= 26) && next.appearance) {
    next.appearance.music = true;
    next.appearance.musicClub = true;
    next.appearance.musicVolume = 0.5;
  }

  // v27: festejo de gol, marcador en el piso y pantalla completa vienen prendidos para todos, una sola vez.
  if (!(next.version >= 27)) {
    if (next.pitch) { next.pitch.goalClub = true; next.pitch.goalFlash = true; }
    if (next.visual && (!next.visual.pitchScore || next.visual.pitchScore === 'none')) next.visual.pitchScore = 'team';
    if (next.perf) next.perf.startFullscreen = true;
  }

  if (next.vip) next.vip.discord = null;
  delete next.privacy;
  // v28: la simulación liviana viene prendida para todos, una sola vez. Con FPS
  // altos es la que más cuadros devuelve (deja de re-simular la sala en cada
  // cuadro dibujado) y las teclas propias siguen respondiendo al instante.
  if (!(next.version >= 28) && next.perf) next.perf.lightSim = true;

  // Quedaron dos: la de Haxtral y la clásica. Quien tenía otra pasa a la de Haxtral.
  if (next.appearance && !['haxtral', 'classic'].includes(next.appearance.layout)) next.appearance.layout = 'haxtral';

  // v31: la forma de entrada de la fila pasó de Vidrio a Galaxia. El config guardado
  // tiene 'glass' aunque nadie lo haya elegido, así que se pasa una vez.
  if (!(next.version >= 31) && next.vip && next.vip.cosmetics && next.vip.cosmetics.style === 'glass') {
    next.vip = { ...next.vip, cosmetics: { ...next.vip.cosmetics, style: 'galaxia' } };
  }

  // v32: la transición entre pantallas pasa a ser la «Rayita dorada». 'fade' era
  // el valor por defecto guardado aunque nadie lo eligiera, así que se pasa una vez.
  if (!(next.version >= 32) && next.appearance && (!next.appearance.pageTransition || next.appearance.pageTransition === 'fade')) {
    next.appearance = { ...next.appearance, pageTransition: 'rail' };
  }

  // v33: las canchas nuevas reemplazan a las texturas viejas. Las que se sacaron
  // vuelven a «Normal»; las que siguen (madera, arena, cemento…) mantienen el nombre.
  if (!(next.version >= 33) && next.visual && ['ice', 'clay', 'checker', 'carbon', 'marble', 'hex', 'brick', 'snow', 'neon', 'lava', 'waves'].includes(next.visual.texture)) {
    next.visual = { ...next.visual, texture: 'none' };
  }

  // v34: se sacaron los estadios (alrededores de la cancha): se borran sus ajustes.
  if (!(next.version >= 34) && next.visual) {
    const v = { ...next.visual };
    for (const k of ['pitchEnv', 'envAlive', 'envFresa', 'envJoaquin', 'envWelcome', 'envTifo', 'envCheer', 'envScoreLed', 'envNames', 'envFireworks']) delete v[k];
    next.visual = v;
  }

  // v35: la app pasa a llamarse Haxtral, con sus colores. Quien tenía el azul y dorado de
  // siempre (que venía puesto) pasa al nuevo una sola vez; está en Temas para volver cuando quiera.
  if (!(next.version >= 35) && next.appearance && next.appearance.theme === 'toda') next.appearance = { ...next.appearance, theme: 'haxtral' };

  // v36: la voz y la lista de nombres del menú se sacaron, y la camiseta de Haxtral pasa a ser opcional.
  if (!(next.version >= 36)) {
    delete next.voice;
    if (next.appearance && 'rosterStyle' in next.appearance) { const ap = { ...next.appearance }; delete ap.rosterStyle; next.appearance = ap; }
    if (next.pitch && next.pitch.clubKit === true) next.pitch = { ...next.pitch, clubKit: false };
  }

  // v37: la interfaz nueva de Haxtral. Entra para todos una sola vez, con sus colores y sin
  // las partículas del fondo; la clásica y los otros temas siguen en Personalización.
  if (!(next.version >= 37) && next.appearance) {
    next.appearance = { ...next.appearance, layout: 'haxtral', theme: 'haxtral', sparks: false, roomRows: 'normal' };
  }

  // v38: el marcador en el piso es otro (el número grande y tenue, a medida de cada cancha) y entra
  // para todos una sola vez, como quedó en la página. Después cada uno lo cambia o lo apaga.
  if (!(next.version >= 38) && next.visual) {
    next.visual = { ...next.visual, pitchScore: 'white', pitchScoreStyle: 'cancha', pitchScoreMode: 'always', pitchScoreFont: 'default', pitchScoreSize: 1, pitchScorePos: 0.5, pitchScoreOpacity: 0.13, pitchScoreColorR: '', pitchScoreColorB: '' };
  }

  // v39: la sala flotante. El chat y el cuadro del ping toman el mismo velo que los paneles; entra
  // para todos una sola vez y después cada uno le vuelve a poner el fondo que quiera.
  if (!(next.version >= 39) && next.visual) next.visual = { ...next.visual, chatBg: -1, statsStyle: 'default', statsOpacity: 1 };

  // El cartel y el resumen al terminar el partido se sacaron.
  if (next.pitch) { delete next.pitch.matchSummary; delete next.pitch.matchFull; }

  // v40: la prueba de la PC arranca sola sólo para el que recién llega; el resto la tiene a mano en Rendimiento.
  if (!(next.version >= 40) && Object.keys(stored).length) next.perf = { ...(next.perf || {}), pcTest: { at: 0, level: '', fps: 0 } };

  // «Corte» sin grano y «Luz en la esquina» pasaron a ser los de fábrica: quien ya abrió la versión
  // de un rato antes tiene guardado el anterior sin haberlo elegido.
  if (!(next.version >= 41) && next.visual) {
    const v = next.visual;
    next.visual = { ...v, roomHeads: v.roomHeads === 'lleno' ? 'luz' : v.roomHeads, roomBg: v.roomBg === 'media' ? 'corte' : v.roomBg, roomGrain: v.roomBg === 'media' ? false : v.roomGrain };
  }
  next.version = 41;
  return next;
}

/** Valores del selector. `0` = sin límite. Cualquier otra cosa cae en 0. */
const FPS_CAPS = [0, 30, 60, 144, 240];

function normalizeFpsCap(raw) {
  const n = parseInt(raw, 10);
  return FPS_CAPS.includes(n) ? n : 0;
}

function load() {
  if (cache) return cache;
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    try { stored = JSON.parse(fs.readFileSync(configPath() + '.bak', 'utf8')); }
    catch { stored = {}; }
  }
  cache = merge(JSON.parse(JSON.stringify(DEFAULTS)), migrate(stored));
  return cache;
}

function notifyListeners() {
  for (const fn of listeners) {
    try { fn(); } catch (err) { console.error('[store] respaldo por cuenta:', err.message); }
  }
}

/*
 * El guardado atómico en sí. `sync` usa las versiones bloqueantes (para cerrar
 * la app, donde no se puede esperar una promesa); sin `sync` escribe sin frenar
 * el proceso principal — ver 5.1 del plan de optimización: por el proceso
 * principal pasan las teclas antes de llegar al juego, así que un `writeFileSync`
 * en cada cambio de ajuste le metía demora a la tecla.
 *
 * Se escribe primero a un `.tmp` y después se renombra: si la app se cierra en
 * el medio, el `config.json` viejo queda intacto en vez de truncado — que era
 * una forma de "se me borró la configuración". Y la última copia válida se
 * conserva en `.bak`; nunca se pisa un respaldo bueno con JSON corrupto.
 */
async function writeConfig(sync) {
  const target = configPath();
  const temp = `${target}.tmp`;
  const body = JSON.stringify(cache, null, 2);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let previous = null;
  try { previous = fs.readFileSync(target, 'utf8'); JSON.parse(previous); }
  catch (err) { if (err.code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err; previous = null; }
  if (sync) {
    fs.writeFileSync(temp, body, 'utf8');
    if (previous != null) { fs.writeFileSync(target + '.bak.tmp', previous, 'utf8'); fs.renameSync(target + '.bak.tmp', target + '.bak'); }
    fs.renameSync(temp, target);
  } else {
    await fs.promises.writeFile(temp, body, 'utf8');
    if (previous != null) { await fs.promises.writeFile(target + '.bak.tmp', previous, 'utf8'); await fs.promises.rename(target + '.bak.tmp', target + '.bak'); }
    await fs.promises.rename(temp, target);
  }
}

/* Estado del guardado diferido. */
let saveTimer = null;   // cuenta regresiva hasta volcar a disco
let flushing = false;   // hay una escritura async en curso
let flushAgain = false; // llegó otro cambio mientras se escribía: repetir al terminar

/** Vuelca a disco sin bloquear. De a una: si ya hay una escritura, se reencola. */
function flushAsync() {
  if (flushing) { flushAgain = true; return; }
  flushing = true;
  // La cache es la verdad y ya tiene el valor nuevo; se serializa la de AHORA,
  // así que varios cambios seguidos se juntan en una sola escritura.
  writeConfig(false)
    .then(() => { notifyListeners(); })
    .catch((err) => { console.error('[store] no se pudo guardar la config (diferido):', err.message); })
    .finally(() => { flushing = false; if (flushAgain) { flushAgain = false; flushAsync(); } });
}

/** Agenda un volcado a disco dentro de ~300 ms, juntando los cambios rápidos. */
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flushAsync(); }, 300);
}

/*
 * Guardado inmediato y BLOQUEANTE. Se usa al cerrar la app y para datos que no
 * se pueden perder (claves y cuentas). También arrastra cualquier cambio
 * diferido que estuviera esperando su turno, así nada queda sin escribir.
 */
function save() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  flushAgain = false;
  try {
    writeConfig(true);
    notifyListeners();
    return true;
  } catch (err) {
    console.error('[store] no se pudo guardar la config:', err.message);
    return false;
  }
}

function get() {
  return load();
}

/** Aplica un patch parcial (profundo) y lo persiste. Devuelve la config entera. */
function set(patch, opts) {
  const previous = load();
  cache = merge(previous, patch);
  // El techo llega del `select` como texto y se usa como divisor en el preload:
  // un valor raro ahí deja los cuadros trabados sin que se note de dónde salió.
  if (cache.perf) cache.perf.fpsCap = normalizeFpsCap(cache.perf.fpsCap);
  /*
   * Claves y cuentas van al instante y bloqueante, así no se pierden nunca. El
   * resto se difiere (~300 ms, juntando los cambios) para no frenar el proceso
   * principal por el que pasan las teclas — la cache ya quedó con el valor nuevo,
   * o sea que la app lo ve al toque; sólo el disco se pone al día un rato después.
   */
  const immediate = (opts && opts.immediate)
    || (patch && Object.prototype.hasOwnProperty.call(patch, 'auth'));
  if (immediate) {
    if (!save()) { cache = previous; throw new Error('No se pudo guardar la configuración en disco'); }
  } else {
    saveSoon();
  }
  return cache;
}

function reset() {
  const current = load();
  cache = JSON.parse(JSON.stringify(DEFAULTS));
  cache.auth = current.auth;
  if (!save()) { cache = current; throw new Error('No se pudo guardar la configuración en disco'); }
  return cache;
}

/** Reemplaza toda la config (importar / restaurar desde la nube). */
function replace(next) {
  const previous = load();
  cache = merge(JSON.parse(JSON.stringify(DEFAULTS)), migrate(next) || {});
  if (!save()) { cache = previous; throw new Error('No se pudo guardar la configuración en disco'); }
  return cache;
}

module.exports = { DEFAULTS, FPS_CAPS, normalizeFpsCap, get, set, load, save, reset, replace, configPath, subscribe };
