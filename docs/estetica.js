'use strict';
/* La estética de la app en la página: fondos que se mueven, títulos con efecto y logo. Usa el mismo motor (aura.js). */
window.HXP = (() => {
  const A = window.HXAura, $ = (s) => document.querySelector(s), calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;
  if (calmo) A.setStill(true);
  if (matchMedia('(pointer:coarse)').matches) A.C.gap = 2; // en el celular, la mitad de cuadros: no calienta
  const fondo = A.bg($('#fondo'), { scene: 'telas', oc: [.5, .5], dim: 1, stars: true });

  /* Cada parte de la página tiene su fondo. */
  const PARTES = [['.bien', 'telas', [.5, .5], 1, true], ['#jugar', 'ondas', [.9, .1], .62], ['.antes', 'cortinas', [.5, .5], .6], ['.ficha', 'gotas', [.5, .5], .74], ['.temas', 'horizonte', [.5, .5], .85, true], ['.cuadros', 'ondas', [.1, 1.05], .42], ['.teclas', 'telas', [.5, .5], .5], ['.mas', 'cortinas', [.5, .5], .45], ['.instalar', 'horizonte', [.5, .5], .7, true]].map(([q, scene, oc, dim, stars]) => ({ e: $(q), scene, oc, dim: innerWidth < 700 && dim < 1 ? dim * .68 : dim, stars: !!stars }));
  let cual = PARTES[0], pide = 0;
  const mirar = () => { pide = 0; let n = PARTES[0]; for (const p of PARTES) if (p.e.getBoundingClientRect().top < innerHeight * .55) n = p; if (n !== cual) { cual = n; fondo.set({ scene: n.scene, oc: n.oc, dim: n.dim, stars: n.stars }); } };
  addEventListener('scroll', () => { if (!pide) pide = requestAnimationFrame(mirar); }, { passive: true }); mirar();

  /* Lo que no está a la vista no se dibuja. */
  const ojo = new IntersectionObserver((l) => { for (const x of l) for (const o of x.target.dibujos || []) { o.idle = !x.isIntersecting; if (!o.idle) o.done = false; } A.wake(); }, { rootMargin: '80px' });
  const mirarlo = (e, d) => { e.dibujos = d; ojo.observe(e); };

  /* Los efectos van de a un renglón: el título se parte igual que lo parte el navegador. */
  const partir = (h) => {
    const t = h.dataset.t || (h.dataset.t = h.textContent.trim()); h.textContent = t;
    const n = h.firstChild, r = document.createRange(), re = []; let y = null;
    for (const m of t.matchAll(/\S+/g)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const a = r.getBoundingClientRect().top; if (y === null || a - y > 6) { re.push([]); y = a; } re[re.length - 1].push(m[0]); }
    h.replaceChildren(...re.flatMap((p, i) => { const s = document.createElement('span'); s.className = 'ln'; s.textContent = p.join(' '); return i ? [' ', s] : [s]; }));
    A.clear(); mirarlo(h, [...h.querySelectorAll('.ln')].map((s) => A.text(s, h.dataset.fx || 'cromo', { sweep: !h.listo })).filter(Boolean)); h.listo = true;
  };
  const titulo = (h) => { h.classList.add('va'); document.fonts.ready.then(() => partir(h)); };

  const logo = (host, alto, o) => { const b = A.logo(alto, o); host.append(b); mirarlo(host, b.items); return b; };
  const celu = innerWidth < 700;
  logo($('#hlogo'), Math.round(Math.min(celu ? 124 : 210, innerHeight * .24)), { q: 1, shine: true });
  logo($('#clogo'), 30, { float: false, shine: false, q: 1.5 });
  $('#hlogo').addEventListener('click', () => { const b = $('#hlogo').getBoundingClientRect(); fondo.wave((b.left + b.width / 2) / innerHeight, 1 - (b.top + b.height / 2) / innerHeight); A.wake(1200); });

  document.fonts.load('80px "Dela Gothic One"').then(() => { mirarlo($('#gig'), [A.text($('#gig'), 'halo', { sweep: true, shine: true })]); document.documentElement.classList.add('listo'); });
  let ancho = innerWidth; addEventListener('resize', () => { if (innerWidth === ancho) return; ancho = innerWidth; document.querySelectorAll('h2.va').forEach(partir); });

  const tema = (accent, home) => {
    A.theme({ accent, home, light: false });
    const T = A.tone, e = document.documentElement.style, v = {
      cta: `radial-gradient(70% 130% at 22% 0%, ${T('#fff3e6')}, transparent 70%), linear-gradient(100deg, ${T('#f3c9f2')}, ${T('#a98bff')} 62%, ${T('#7d8bff')})`, sobre: T('#160a30'),
      lleno: `linear-gradient(90deg, ${T('#ff9ad5')}, ${T('#a98bff')})`, ac: T('#cdb0ff'), vid: `linear-gradient(180deg, ${T('#1a1232', .8)}, ${T('#0c0819', .9)})`, lin: T('#e2ceff', .14), fondo: T('#05030c'), alto: T('#181029'), borde: T('#2e2148'), gris: T('#c9bfdd')
    };
    for (const k in v) e.setProperty(`--${k}`, v[k]);
    $('meta[name=theme-color]').content = v.fondo;
  };
  return { titulo, tema };
})();
