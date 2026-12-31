'use strict';
/* El corte: una onda que pasa de la noche al papel, con el violeta borroso en el medio.
   Un solo dibujo en la placa de video sirve para la portada, los pases entre partes y el pie. */
window.HXP = (() => {
  const $ = (s) => document.querySelector(s), raiz = document.documentElement, calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), mez = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t)), css = (c) => `rgb(${c.join(',')})`;
  const luz = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
  let C = {};
  const FR = `precision highp float;uniform vec2 R;uniform vec4 U,L,G;uniform float T,Y,A,K,M,Z;uniform vec2 P;uniform vec3 n,v,p,b;uniform sampler2D X;
vec3 q(float f){return f<.18?n:f<.46?mix(n,v,smoothstep(.18,.46,f)):f<.58?v:f<.88?mix(v,p,smoothstep(.58,.88,f)):p;}
float on(float x){return A*(pow(abs(sin(x*1.75+.62+T*.09)),.62)*(.62+.38*sin(x*1.1+.9+T*.06))+.16*sin(x*2.6-T*.12));}
vec3 co(float d,float h){d/=h;if(d<0.){return d<-14.?mix(p,v,smoothstep(-29.,-14.,d)):d<-7.?v:mix(v,n,smoothstep(-7.,0.,d));}return mix(p,b,smoothstep(26.,64.,d));}
void main(){vec2 s=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);if(M>.5&&M<1.5)s.y=R.y-s.y;vec2 u=vec2((s.x-R.x*.5)*U.x+U.y,s.y/U.z);
float e=Y-on(u.x)-P.y*exp(-pow((u.x-P.x)*3.4,2.)),sf=K*(1.+.62*sin(u.x*2.3+1.+T*.08));float f=clamp(.5+(u.y-e)/(2.*sf),0.,1.);vec3 c;
if(M<1.5){c=q(f);float m=smoothstep(.9,1.,f)*smoothstep(.0,.9,sin(u.x*2.1+2.4+T*.05))*smoothstep(.04,.30,u.y-e);m*=smoothstep(0.,.13,R.y/U.z-u.y);c=mix(c,b,m*.42*Z);}else c=n;
if(M<.5){float g=smoothstep(.17+.03*sin(u.x*2.+1.),-.02,u.y);c=mix(c,v,g*.72*(1.-f));}
if(L.z>0.){vec2 w=(s-L.xy)/L.zw;if(w.x>0.&&w.x<1.&&w.y>0.&&w.y<1.){float a=texture2D(X,vec2(w.x*.5,w.y)).r;float k=L.z/152.;vec2 i=(s-L.xy-L.zw*.5)/k;float d=i.y-(10.*sin(i.x*.035+.6+T*.35)+7.*sin(i.x*.081+2.2-T*.22)+10.);c=mix(c,co(d,1.),a);}}
if(G.z>0.){vec2 w=(s-G.xy)/G.zw;if(w.x>0.&&w.x<1.&&w.y>0.&&w.y<1.){float a=texture2D(X,vec2(.5+w.x*.5,w.y)).r;vec3 t;
if(M<.5){float d=(u.y-e)*U.z;t=mix(p,n,smoothstep(-.8,.8,d));}else{float k=G.w/231.;vec2 i=(s-G.xy-vec2(G.z*.5,G.w*.45))/k;t=co(i.y-(9.*sin(i.x*.011+.6+T*.3)+5.*sin(i.x*.026-T*.2)-2.),.72);}
c=mix(c,t,a);}}
gl_FragColor=vec4(c,1.);}`;
  const gc = document.createElement('canvas'); let gl = gc.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }), un = {}, listo = false;
  if (gl) {
    const pr = gl.createProgram(), sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); gl.attachShader(pr, o); };
    sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'); sh(gl.FRAGMENT_SHADER, FR); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) gl = null; else {
      gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(pr, 'a'), 2, gl.FLOAT, false, 0, 0);
      for (const k of 'R,U,L,G,T,Y,A,K,M,Z,P,n,v,p,b,X'.split(',')) un[k] = gl.getUniformLocation(pr, k);
      gc.addEventListener('webglcontextlost', () => { gl = null; raiz.classList.add('singl'); });
    }
  }
  if (!gl) raiz.classList.add('singl');

  /* Las piezas: portada, pases y pie. Cada una se dibuja sólo mientras se ve. */
  /* modo 0: portada · .5: de noche a papel · 1: de papel a noche · 2: pie */
  const piezas = []; let mx = 0, my = 0, mxv = 0, myv = 0;
  const pieza = (cv, modo) => { const o = { cv, g: cv.getContext('2d'), modo, ve: false, fase: piezas.length * 1.9 }; piezas.push(o); ojo.observe(cv); return o; };
  const ojo = new IntersectionObserver((l) => { for (const x of l) { const o = piezas.find((z) => z.cv === x.target); o.ve = x.isIntersecting; o.sucia = true; } arranca(); }, { rootMargin: '60px' });
  const caja = (e, r, d) => { const b = e.getBoundingClientRect(); return [(b.left - r.left) * d, (b.top - r.top) * d, b.width * d, b.height * d]; };
  const dibujar = (o, t) => {
    const r = o.cv.getBoundingClientRect(), hero = o.modo === 0, d = o.modo && o.modo < 2 ? Math.min(1, 900 / r.width) : Math.min(r.width < 700 ? 2.5 : 1.5, devicePixelRatio || 1), W = Math.round(r.width * d), H = Math.round(r.height * d); if (!W || !H) return;
    if (gc.width < W || gc.height < H) { gc.width = Math.max(gc.width, W); gc.height = Math.max(gc.height, H); }
    if (o.cv.width !== W || o.cv.height !== H) { o.cv.width = W; o.cv.height = H; }
    gl.viewport(0, 0, W, H); const u1 = (k, v) => gl.uniform1f(un[k], v), alto = hero ? H : 900 * d, celu = r.width < 700;
    gl.uniform2f(un.R, W, H); gl.uniform4f(un.U, (celu ? 2.2 : 1) / alto, hero ? 0 : o.fase, alto, 0); u1('T', t + o.fase * 3); u1('M', o.modo); u1('Z', 1);
    let L = [0, 0, 0, 0], G = [0, 0, 0, 0];
    if (hero) {
      L = caja($('#hlogo'), r, d); G = caja($('#gig'), r, d); const medio = (G[1] + G[3] * .45) / H, s = Math.max(0, Math.min(1, scrollY / innerHeight));
      u1('A', celu ? .07 : .125); u1('K', celu ? .045 : .062); u1('Y', medio + (celu ? .035 : .062) - s * .2 + (1 - entra) * .5); gl.uniform2f(un.P, mx * (W / H) * (celu ? 2.2 : 1), my * .07);
    } else { const h = H / alto; u1('A', h * .42); u1('K', h * .13); u1('Y', h * .66); gl.uniform2f(un.P, 0, 0); if (o.modo === 2) G = caja($('#pie'), r, d); }
    if (!listo) L[2] = G[2] = 0;
    gl.uniform4f(un.L, ...L); gl.uniform4f(un.G, ...G);
    for (const k of 'nvpb') gl.uniform3f(un[k], ...C[k].map((x) => x / 255));
    gl.drawArrays(gl.TRIANGLES, 0, 3); o.g.drawImage(gc, 0, gc.height - H, W, H, 0, 0, W, H);
  };
  let corre = 0, ult = 0, reloj = 6, entra = calmo ? 1 : 0;
  const paso = (t) => {
    corre = 0; if (!gl || document.hidden) return; const dt = t - ult;
    if (dt < 26) { corre = requestAnimationFrame(paso); return; } /* 30 por segundo alcanzan: es lento */
    ult = t; if (!calmo) reloj += Math.min(.1, dt / 1000); if (listo) entra = Math.min(1, entra + (1 - entra) * .085 + .0008); mx += (mxv - mx) * .08; my += (myv - my) * .08;
    let hay = false; for (const o of piezas) if (o.ve) { hay = true; if (!calmo || o.sucia) dibujar(o, reloj); o.sucia = false; }
    if (hay && !calmo) corre = requestAnimationFrame(paso);
  };
  const arranca = () => { if (!corre) corre = requestAnimationFrame(paso); };
  const todas = () => { for (const o of piezas) o.sucia = true; arranca(); };
  pieza($('#portada'), 0); document.querySelectorAll('canvas.pase').forEach((c) => pieza(c, c.classList.contains('a-noche') ? 1 : .5)); pieza($('#pieonda'), 2);
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mxv = e.clientX / innerWidth - .5; myv = scrollY < innerHeight ? 1 : 0; } }, { passive: true });
  addEventListener('resize', todas); document.addEventListener('visibilitychange', arranca); if (calmo) addEventListener('scroll', todas, { passive: true });

  if (gl) Promise.all(['logo.svg', 'nombre.svg'].map((s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s; }))).then(([l, m]) => {
    const c = document.createElement('canvas'); c.width = 4096; c.height = 1024; const max = gl.getParameter(gl.MAX_TEXTURE_SIZE); if (max < 4096) { c.width = 2048; c.height = 512; }
    const q = c.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, c.width, c.height); q.drawImage(l, 0, 0, c.width / 2, c.height); q.drawImage(m, c.width / 2, 0, c.width / 2, c.height);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, c); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.generateMipmap(gl.TEXTURE_2D);
    listo = true; todas();
  }).catch(() => raiz.classList.add('singl'));

  /* El grano de las referencias, parejo en toda la página. */
  { const c = document.createElement('canvas'); c.width = c.height = 220; const q = c.getContext('2d'), d = q.createImageData(220, 220); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() < .5 ? 0 : 255; d.data[i + 3] = Math.random() * 20; } q.putImageData(d, 0, 0); $('#grano').style.backgroundImage = `url(${c.toDataURL()})`; }

  const tema = (accent, home) => {
    const v = rgb(home ? '#7a54ff' : accent); C = { v, n: mez([12, 11, 17], v, .055), p: mez([255, 255, 255], v, .085), b: mez([214, 210, 222], v, .3) };
    const e = raiz.style; e.setProperty('--v', css(v)); e.setProperty('--n', css(C.n)); e.setProperty('--p', css(C.p)); e.setProperty('--b', css(C.b)); e.setProperty('--sv', luz(v) > .24 ? css(C.n) : '#fff'); e.setProperty('--a', css(v));
    $('meta[name=theme-color]').content = css(C.n); todas();
  };
  /* El tema nuevo entra detrás de una onda. */
  const barrer = (f) => {
    if (!document.startViewTransition || calmo) return f(); const v = document.startViewTransition(f);
    v.ready.then(() => { const W = innerWidth, H = innerHeight, A = H * .09, k = (x, fz) => { const p = [`-${H}px 0px`]; for (let i = 0; i <= 28; i++) p.push(`${(x + Math.sin(i / 28 * 7.5 + fz) * A).toFixed(1)}px ${(i / 28 * H).toFixed(1)}px`); p.push(`-${H}px ${H}px`); return `polygon(${p.join(',')})`; };
      raiz.animate({ clipPath: [k(-A * 1.2, 0), k(W * .5, 1.6), k(W + A * 1.2, 3.2)] }, { duration: 850, easing: 'cubic-bezier(.6,0,.2,1)', pseudoElement: '::view-transition-new(root)' }); }).catch(() => {});
  };
  return { tema, barrer };
})();
