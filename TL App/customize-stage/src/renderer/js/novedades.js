/*
 * Novedades de la versión: el cartel «Qué hay de nuevo» que sale UNA vez al abrir
 * la app después de actualizar.
 *
 * Para publicar novedades nuevas: cambiá el `id` (cualquier texto distinto al
 * anterior, por ejemplo la versión) y reescribí `items`. Mientras el `id` sea el
 * mismo, nadie vuelve a ver el cartel. Sin cartel: `window.TL_NEWS = null`.
 */
window.TL_NEWS = {
  id: '1.0.62',
  title: { es: 'Bienvenido a Haxtral' },
  items: { es: [
    'Estética nueva: fondos que se mueven distintos en cada pantalla, títulos con efecto, el logo flotando y un gol a toda pantalla. Sigue el color de tu tema y se apaga en Estilo → Animaciones.',
    'Tu perfil, a pantalla completa: camiseta con tu número y todo para personalizar desde ahí, el nombre, la letra, el fondo, la tela y el color.',
    'Interfaz nueva en toda la app: la entrada, la lista de salas, el menú de la sala, tu perfil y todas las ventanas. La clásica sigue en Personalización → Estilo → Interfaz.',
    'La app cambió de nombre, logo y colores, y ahora es para todos. Tus ajustes, tu clave y tus amigos siguen igual.',
    'Intro nueva al abrir, con sonido. Se salta con un clic y se apaga en Personalización.',
    'Hostear es para todos: abrí tu sala con mapas, replays y 16 mutadores que salen por gol, por tiempo o votando en el chat, o cargá tu propio script.',
    'Los informes de partido también son para todos.',
    'Tu imagen de césped se ve con sus colores de verdad.',
    'Las actualizaciones pesan mucho menos: la música de Haxtral se baja una sola vez.',
    'Más cuidado con las claves: cada vez que entrás se registra la PC, el país y parte de tu IP (nunca completa). Lo ve sólo Miclo y se borra a los 21 días.'
  ] }
};
