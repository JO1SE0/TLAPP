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
  title: { es: 'La TL App ahora es Haxtral' },
  items: { es: [
    'Nombre, logo y colores nuevos. Tus ajustes, tu clave y tus amigos siguen igual.',
    'Intro nueva al abrir, con sonido. Se salta con un clic y se apaga en Personalización.',
    'Si preferís el azul y dorado, está en Personalización › Estilo, en el tema «Toda la Lecce».',
    'Tu imagen de césped se ve con sus colores de verdad.',
    'Las actualizaciones pesan mucho menos: la música del club se baja una sola vez.',
    'Más cuidado con las claves: cada vez que entrás se registra la PC, el país y parte de tu IP (nunca completa). Lo ve sólo Miclo y se borra a los 21 días.'
  ] }
};
