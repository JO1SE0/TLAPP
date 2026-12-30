/*
 * La intro de Haxtral: «Tajos». El nombre entra de golpe, tres tajos abren la pantalla y
 * adentro hay otro color, una ráfaga la hace pedazos, un último corte (la raya de la X)
 * deja la marca y, al salir, todo estalla en astillas y atrás aparece el menú.
 *
 * Se muestra una vez por arranque, después de la pantalla de carga; se salta con un clic o
 * cualquier tecla. Es un solo lienzo 2D: lo pesado (el nombre gigante, el fondo) se dibuja
 * UNA vez en hojas aparte y cada cuadro sólo mueve pedazos de esas hojas. Todo es función
 * del segundo que va sonando, así imagen y sonido no se separan aunque se pierda un cuadro.
 * Al terminar se saca del DOM y no deja nada corriendo.
 *
 * Sonido: assets/sfx/intro.ogg, mezcla propia hecha con grabaciones de FilmCow SFX (uso
 * libre en proyectos propios, también comerciales) y de VCSL (dominio público, CC0).
 */
(function () {
  'use strict';

  /** Segundos: cuándo empieza a verse el menú, cuándo termina la imagen y cuándo el sonido. */
  const T = { menu: 2.85, exit: 3.35, end: 3.92, sound: 4.7 };
  const W = 1360, H = 902;

  /* El dibujo de la marca, en contornos: letras, raya de la X e ícono. */
  const P = {"cx":472.41025137697056,"cy":72.34789709633532,"letras":[{"c":[["#F4F0FA","M40.6 112.2L40.6 74.9L144.7 74.9L144.7 112.2L185.3 112.2L185.3 8.1L144.7 8.1L144.7 44.1L40.6 44.1L40.6 8.1L0.0 8.1L0.0 112.2Z"]],"b":[-1.0,7.1,186.3,113.2]},{"c":[["#F4F0FA","M272.1 114.3L281.2 113.6L286.5 112.8L290.5 111.9L294.4 110.9L299.1 109.5L303.4 107.8L306.6 106.3L309.7 104.6L313.2 102.4L315.8 100.4L318.7 97.8L321.4 95.0L323.2 92.6L324.8 90.1L326.4 87.2L327.1 100.0L327.8 106.4L328.6 112.2L365.3 112.2L365.3 32.5L326.3 32.5L326.3 57.2L323.7 52.6L321.9 50.2L319.8 47.8L315.2 43.6L309.7 39.9L303.4 36.7L296.3 34.1L288.5 32.1L280.1 30.8L271.0 30.2L260.4 30.2L252.2 30.9L243.3 32.4L235.0 34.8L228.5 37.4L222.7 40.7L217.7 44.5L214.8 47.4L212.8 49.7L211.0 52.2L209.5 54.8L208.2 57.6L206.9 61.5L206.2 64.6L205.8 67.8L205.5 71.2L205.7 75.6L206.0 78.8L206.9 82.8L207.8 85.6L209.0 88.4L211.0 91.9L212.8 94.3L217.0 98.8L219.3 100.9L222.7 103.4L228.5 106.7L231.6 108.2L236.1 109.9L243.3 112.0L252.2 113.6L261.8 114.4ZM275.5 89.6L266.8 88.8L262.6 88.0L259.5 87.1L256.1 85.8L253.7 84.6L251.2 82.9L249.4 81.3L247.8 79.1L246.7 76.8L246.1 74.2L246.0 71.6L246.4 68.9L247.3 66.4L248.3 64.7L250.1 62.6L252.3 60.8L255.9 58.9L260.1 57.4L265.0 56.2L270.6 55.4L276.8 55.0L283.9 55.0L291.7 55.3L299.1 55.9L305.2 56.7L309.9 57.6L314.1 58.9L318.4 60.7L321.5 62.6L323.5 64.5L325.2 67.1L326.1 69.6L326.3 72.3L326.1 75.1L325.2 77.5L324.2 79.3L322.4 81.2L320.1 82.9L317.3 84.4L313.5 85.9L309.9 86.9L306.0 87.8L300.9 88.6L294.5 89.2L288.8 89.6L281.8 89.7Z"]],"b":[204.5,29.2,366.3,115.4]},{"c":[["#F4F0FA","M480.9 48.8L468.7 32.5L420.9 32.5L449.7 72.3L458.2 72.3L464.5 65.0Z"],["#C9A8FF","M516.5 37.5L486.6 72.3L498.4 72.3L497.1 70.6L573.7 32.5L525.9 32.5ZM428.5 107.0L458.2 72.3L449.7 72.3L371.1 112.2L418.9 112.2Z"],["#9B5CFF","M527.2 112.2L498.4 72.3L486.6 72.3L480.3 79.7L465.7 94.0L479.4 112.2Z"]],"b":[370.1,31.5,574.7,113.2]},{"c":[["#F4F0FA","M646.0 112.2L646.0 56.9L674.3 56.9L674.3 32.5L646.0 32.5L646.0 8.1L606.9 8.1L606.9 32.5L578.7 32.5L578.7 56.9L606.9 56.9L606.9 112.2Z"]],"b":[577.7,7.1,675.3,113.2]},{"c":[["#F4F0FA","M727.0 73.2L731.7 70.5L736.2 68.5L740.8 66.9L746.7 65.2L751.8 64.1L757.2 63.3L762.9 62.8L768.9 62.6L768.9 30.1L765.6 30.2L762.4 30.5L759.3 31.1L756.3 31.9L753.5 33.0L750.2 34.5L747.2 36.1L744.3 38.0L739.2 42.3L734.5 47.4L732.2 50.7L730.1 53.9L728.4 57.1L727.0 60.1L727.0 32.5L687.9 32.5L687.9 112.2L727.0 112.2Z"]],"b":[686.9,29.1,769.9,113.2]},{"c":[["#F4F0FA","M847.6 114.3L856.6 113.6L861.9 112.8L866.0 111.9L869.9 110.9L874.5 109.5L878.8 107.8L882.0 106.3L885.1 104.6L888.6 102.4L891.2 100.4L894.2 97.8L896.8 95.0L898.6 92.6L900.3 90.1L901.8 87.2L902.5 100.0L903.2 106.4L904.0 112.2L940.8 112.2L940.8 32.5L901.8 32.5L901.8 57.2L899.1 52.6L897.3 50.2L895.3 47.8L890.6 43.6L885.1 39.9L878.8 36.7L871.7 34.1L863.9 32.1L855.5 30.8L846.4 30.2L835.9 30.2L827.7 30.9L818.7 32.4L810.4 34.8L803.9 37.4L798.2 40.7L793.2 44.5L790.2 47.4L788.2 49.7L786.4 52.2L784.9 54.8L783.7 57.6L782.6 60.5L781.6 64.6L781.2 67.8L781.0 71.2L781.1 75.6L781.6 79.8L782.3 82.8L783.3 85.6L784.5 88.4L786.4 91.9L788.2 94.3L792.4 98.8L795.6 101.6L798.2 103.4L803.9 106.7L807.1 108.2L811.5 109.9L818.7 112.0L827.7 113.6L837.3 114.4ZM850.9 89.6L842.2 88.8L838.0 88.0L834.9 87.1L831.5 85.8L829.1 84.6L826.6 82.9L824.9 81.3L823.3 79.1L822.2 76.8L821.6 74.2L821.5 71.6L821.9 68.9L822.7 66.4L824.1 64.1L825.5 62.6L827.8 60.8L831.3 58.9L835.6 57.4L840.5 56.2L846.0 55.4L852.2 55.0L859.3 55.0L867.1 55.3L874.5 55.9L880.6 56.7L885.4 57.6L889.6 58.9L893.9 60.7L897.0 62.6L899.0 64.5L900.7 67.1L901.5 69.6L901.8 72.3L901.5 75.1L900.7 77.5L899.6 79.3L897.8 81.2L895.5 82.9L892.7 84.4L889.6 85.7L885.4 86.9L881.4 87.8L876.3 88.6L870.0 89.2L864.3 89.6L857.3 89.7Z"]],"b":[780.0,29.2,941.8,115.4]},{"c":[["#F4F0FA","M1000.0 0.0L961.0 0.0L961.0 112.2L1000.0 112.2Z"]],"b":[960.0,-1.0,1001.0,113.2]}],"hoja":"M366.5 186.0L467.7 68.0L578.4 -41.3L477.1 76.7Z","icono":[["#F4F0FA","M65.0 32.5L60.9 34.8L56.2 37.9L51.8 41.3L47.6 45.0L43.7 49.0L40.1 53.2L36.8 57.8L34.8 60.9L32.1 65.8L29.8 70.9L27.8 76.2L26.8 79.7L25.8 83.3L24.8 88.8L24.2 94.4L24.0 100.0L24.2 105.6L24.8 111.2L25.8 116.7L26.8 120.3L28.4 125.6L29.8 129.1L32.1 134.2L34.8 139.1L37.9 143.8L41.3 148.2L43.7 151.0L47.6 155.0L51.8 158.7L56.2 162.1L60.9 165.2L65.0 167.5Z",[23.0,31.5,66.0,168.5]],["#F4F0FA","M175.9 96.3L175.4 90.7L174.5 85.2L173.2 79.7L172.2 76.2L170.2 70.9L168.7 67.5L167.0 64.2L164.2 59.3L161.0 54.7L157.5 50.4L155.0 47.6L151.0 43.7L148.2 41.3L143.8 37.9L139.1 34.8L135.0 32.5L135.0 167.5L139.1 165.2L143.8 162.1L148.2 158.7L152.4 155.0L156.3 151.0L159.9 146.8L163.2 142.2L166.1 137.5L168.7 132.5L170.9 127.4L172.2 123.8L173.7 118.5L174.9 113.0L175.6 107.4L176.0 101.9Z",[134.0,31.5,177.0,168.5]],["#C9A8FF","M65.0 122.0L100.0 149.0L100.0 107.0L65.0 80.0Z",[64.0,79.0,101.0,150.0]],["#9B5CFF","M100.0 107.0L100.0 149.0L135.0 122.0L135.0 80.0Z",[99.0,79.0,136.0,150.0]],["#F4F0FA","M122.0 56.0L121.6 51.7L120.3 47.6L118.3 43.8L115.6 40.4L112.2 37.7L108.4 35.7L104.3 34.4L100.0 34.0L95.7 34.4L91.6 35.7L87.8 37.7L84.4 40.4L81.7 43.8L79.7 47.6L78.4 51.7L78.0 56.0L78.4 60.3L79.7 64.4L81.7 68.2L84.4 71.6L87.8 74.3L91.6 76.3L95.7 77.6L100.0 78.0L104.3 77.6L108.4 76.3L112.2 74.3L115.6 71.6L118.3 68.2L120.3 64.4L121.6 60.3Z",[77.0,33.0,123.0,79.0]]]};

  const LX = 230, LY = 500, LK = .8964, IX = 580, IY = 205;
  const EQ = [LX + (P.cx + 2) * LK, LY + (P.cy + 2) * LK];
  const A = -.8203, UX = Math.cos(A), UY = Math.sin(A), NX = -UY, NY = UX;
  const cl=x=>x<0?0:x>1?1:x,u=(t,a,b)=>cl((t-a)/(b-a)),mix=(a,b,k)=>a+(b-a)*k;
  const out=(t,a,d,p=5)=>1-Math.pow(1-u(t,a,a+d),p),expo=(t,a,d)=>{const x=u(t,a,a+d);return x>=1?1:x<=0?0:1-Math.pow(2,-10*x)},inn=(t,a,d,p=4)=>Math.pow(u(t,a,a+d),p),io=(t,a,d,p=5)=>{const x=u(t,a,a+d);return x<.5?Math.pow(2*x,p)/2:1-Math.pow(2-2*x,p)/2};
  const BL='#F4F0FA',LI='#C9A8FF',VI='#9B5CFF',F0='#08060D',F1='#120C1F',F2='#1B1130',F3='#28184A';

  /** Arma la escena sobre un lienzo. Devuelve `pinta(segundo)` y `calienta()`. */
  function scene(cv) {
    const g0 = cv.getContext('2d');
    let c = g0, w = 0, h = 0, k = 1, calidad = 1, capas = {};
    const hoja = document.createElement('canvas');
    const medir = () => {
      const cw = cv.clientWidth || window.innerWidth, ch = cv.clientHeight || window.innerHeight;
      const a = Math.max(320, Math.round(Math.min(1600, cw * Math.min(1.5, window.devicePixelRatio || 1)) * calidad));
      const b = Math.max(200, Math.round(a * ch / cw));
      if (a === w && b === h) return;
      w = cv.width = a; h = cv.height = b; k = Math.max(w / W, h / H); capas = {};
    };
    const fondo = (co) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = co; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); };
    /* Una hoja aparte (ov = cuánto más grande que la pantalla), dibujada una sola vez. */
    const capa = (n, ov, f) => {
      if (!capas[n]) {
        const o = document.createElement('canvas');
        o.width = Math.round(W * ov * k); o.height = Math.round(H * ov * k);
        const antes = c;
        c = o.getContext('2d');
        c.setTransform(k, 0, 0, k, (ov - 1) * W * k / 2, (ov - 1) * H * k / 2);
        try { f(); } finally { c = antes; }
        capas[n] = { o, ov };
      }
      return capas[n];
    };
    const LP=P.letras.map(l=>l.c.map(([co,d])=>[co,new Path2D(d)])),LB=P.letras.map(l=>l.b),HO=new Path2D(P.hoja),IC=P.icono.map(([co,d])=>[co,new Path2D(d)]);
    const con=(f)=>{c.save();f();c.restore()},cam=(z,x,y,X=680,Y=451)=>{c.translate(X,Y);c.scale(z,z);c.translate(-x,-y)};
    const letra=(i,co)=>{c.save();c.translate(LX,LY);c.scale(LK,LK);c.translate(2,2);for(const [q,p] of LP[i]){c.fillStyle=co||q;c.fill(p)}c.restore()};
    const palabra=(co,f)=>{for(let i=0;i<7;i++)f?con(()=>{if(f(i)!==false)letra(i,co)}):letra(i,co)};
    const pieza=(i,co)=>{c.save();c.translate(IX,IY);c.fillStyle=co||IC[i][0];c.fill(IC[i][1]);c.restore()};
    const icono=(co,f)=>{for(let i=0;i<5;i++)f?con(()=>{if(f(i)!==false)pieza(i,co)}):pieza(i,co)};
    const raya=(p,gr=1,co=VI)=>{if(p<=0)return;con(()=>{c.translate(...EQ);c.rotate(A);c.scale(p,gr);c.rotate(-A);c.translate(-EQ[0],-EQ[1]);c.translate(LX,LY);c.scale(LK,LK);c.translate(2,2);c.fillStyle=co;c.fill(HO)})};
    const BY=new Path2D("M13.29 0.33Q11.31 0.33 9.90 -0.38Q8.49 -1.08 7.62 -2.23Q6.75 -3.39 6.33 -4.75Q5.91 -6.12 5.91 -7.44Q5.91 -9.09 6.31 -10.50Q6.72 -11.91 7.59 -12.97Q8.46 -14.04 9.87 -14.64Q11.28 -15.24 13.29 -15.24Q15.60 -15.24 17.38 -14.27Q19.17 -13.29 20.20 -11.55Q21.24 -9.81 21.24 -7.44Q21.24 -5.13 20.19 -3.38Q19.14 -1.62 17.34 -0.65Q15.54 0.33 13.29 0.33ZM12.03 -2.67Q13.62 -2.67 14.79 -3.27Q15.96 -3.87 16.61 -4.93Q17.25 -6.00 17.25 -7.44Q17.25 -9.60 15.88 -10.92Q14.52 -12.24 12.03 -12.24Q10.29 -12.24 9.00 -11.67Q7.71 -11.10 7.00 -10.04Q6.30 -8.97 6.30 -7.44Q6.30 -6.03 6.99 -4.95Q7.68 -3.87 8.97 -3.27Q10.26 -2.67 12.03 -2.67ZM6.30 -20.91V-3.84Q6.30 -2.88 6.21 -1.78Q6.12 -0.69 6.03 0.00H2.40V-20.91ZM23.27 -14.91H27.41L33.86 -0.60L30.50 0.00ZM41.51 -14.91 31.19 6.00H27.14L31.55 -2.22L37.34 -14.91Z"),MI=new Path2D("M68.39 -1.98H66.50L77.66 -19.41H81.65V0.00H77.66V-14.10L78.62 -13.83L69.71 0.00H65.24L56.33 -13.77L57.29 -14.04V0.00H53.30V-19.41H57.29ZM90.73 -21.45V-18.03H86.20V-21.45ZM86.50 -14.91H90.40V0.00H86.50ZM112.50 -5.88Q112.35 -3.93 111.25 -2.52Q110.16 -1.11 108.24 -0.37Q106.32 0.36 103.68 0.36Q100.92 0.36 98.75 -0.52Q96.57 -1.41 95.32 -3.13Q94.08 -4.86 94.08 -7.41Q94.08 -9.96 95.32 -11.70Q96.57 -13.44 98.75 -14.34Q100.92 -15.24 103.68 -15.24Q106.32 -15.24 108.21 -14.50Q110.10 -13.77 111.19 -12.39Q112.29 -11.01 112.47 -9.06H108.90Q108.39 -10.56 107.01 -11.40Q105.63 -12.24 103.68 -12.24Q102.12 -12.24 100.84 -11.70Q99.57 -11.16 98.81 -10.09Q98.04 -9.03 98.04 -7.41Q98.04 -5.82 98.79 -4.75Q99.54 -3.69 100.83 -3.17Q102.12 -2.64 103.68 -2.64Q105.78 -2.64 107.12 -3.48Q108.45 -4.32 108.93 -5.88ZM116.18 -20.91H120.08V0.00H116.18ZM133.30 0.36Q130.48 0.36 128.33 -0.54Q126.19 -1.44 124.99 -3.17Q123.79 -4.89 123.79 -7.41Q123.79 -9.93 124.99 -11.68Q126.19 -13.44 128.33 -14.34Q130.48 -15.24 133.30 -15.24Q136.12 -15.24 138.24 -14.34Q140.35 -13.44 141.55 -11.68Q142.75 -9.93 142.75 -7.41Q142.75 -4.89 141.55 -3.17Q140.35 -1.44 138.24 -0.54Q136.12 0.36 133.30 0.36ZM133.30 -2.64Q134.86 -2.64 136.10 -3.19Q137.35 -3.75 138.07 -4.81Q138.79 -5.88 138.79 -7.41Q138.79 -8.94 138.07 -10.04Q137.35 -11.13 136.12 -11.70Q134.89 -12.27 133.30 -12.27Q131.74 -12.27 130.48 -11.70Q129.22 -11.13 128.49 -10.05Q127.75 -8.97 127.75 -7.41Q127.75 -5.88 128.47 -4.81Q129.19 -3.75 130.45 -3.19Q131.71 -2.64 133.30 -2.64Z"),FX=LX+(LB[6][2]-1+2)*LK-184.7;
    const hola=(t,a)=>{const p=expo(t,a,.5),q=expo(t,a+.09,.5);if(p<=0)return;con(()=>{c.beginPath();c.rect(FX-10,622,205,54);c.clip();c.translate(FX,660);c.scale(1.28,1.28);con(()=>{c.translate(0,-40*(1-p));c.fillStyle='#9C8FB8';c.fill(BY)});con(()=>{c.translate(0,-40*(1-q));c.fillStyle=BL;c.fill(MI)})})};
    const gigante=(z,x,y,co,f)=>con(()=>{cam(z,680,305,x,y);icono(co,f)});
    const mitad=(an,s,x=680,y=451,g=0)=>{const a=Math.cos(an),b=Math.sin(an),L=2800;c.beginPath();for(const [p,q] of [[-L,g],[L,g],[L,L],[-L,L]])c.lineTo(x+a*p-b*q*s,y+b*p+a*q*s);c.closePath()};
    const pega=({o,ov})=>c.drawImage(o,(1-ov)*W/2,(1-ov)*H/2,W*ov,H*ov);
    const listo=(t)=>{fondo(F0);gigante(8,1130,451,F1);icono();palabra()};
    const final=(t,a,z=1.3,d=.5)=>{const e=expo(t,a,d);gigante(8,1130,451,F1,()=>{c.globalAlpha=u(t,a,a+.4);return true});return e};
    const fondo0=co=>{c.fillStyle=co;c.fillRect(-1300,-1100,4000,3100)};
    const celdas=lineas=>{let P0=[[[-60,-60],[W+60,-60],[W+60,H+60],[-60,H+60]]];for(const [x,y,an] of lineas){const nx=-Math.sin(an),ny=Math.cos(an),o=[];for(const p of P0){const a=[],b=[];for(let i=0;i<p.length;i++){const u1=p[i],v1=p[(i+1)%p.length],d=(u1[0]-x)*nx+(u1[1]-y)*ny,e=(v1[0]-x)*nx+(v1[1]-y)*ny;(d>=0?a:b).push(u1);if(d*e<0){const q=d/(d-e),m=[mix(u1[0],v1[0],q),mix(u1[1],v1[1],q)];a.push(m);b.push(m)}}if(a.length>2)o.push(a);if(b.length>2)o.push(b)}P0=o}
     return P0.map(p=>{const g=[p.reduce((a,q)=>a+q[0],0)/p.length,p.reduce((a,q)=>a+q[1],0)/p.length],xs=p.map(q=>q[0]),ys=p.map(q=>q[1]);return {p,g,b:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]}})};
    const trozo=(L,{p,b})=>{c.beginPath();p.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.save();c.clip();const {o,ov}=L,e=o.width/(W*ov),ox=(1-ov)*W/2,oy=(1-ov)*H/2,x0=Math.max(b[0],ox),y0=Math.max(b[1],oy),x1=Math.min(b[2],ox+W*ov),y1=Math.min(b[3],oy+H*ov);if(x1>x0&&y1>y0)c.drawImage(o,(x0-ox)*e,(y0-oy)*e,(x1-x0)*e,(y1-y0)*e,x0,y0,x1-x0,y1-y0);c.restore()};
    const FINAL=()=>capa('tjf',1,()=>{listo();raya(1);hola(9,0)});
    const HE=[[.34,560,470,-.34,1500],[.64,840,420,-2.2,1300],[.86,640,520,.42,1500]],RA=[[1.02,330,300,-.95],[1.075,1010,560,-.6],[1.13,520,690,.12],[1.18,960,250,-2.75],[1.225,250,560,-1.9],[1.265,1130,380,-1.15],[1.3,700,451,-.1]],TC=1.42,TU=2.02,TS2=3.35;
    const CE=celdas([...HE.map(h=>[h[1],h[2],h[3]]),...RA.map(h=>[h[1],h[2],h[3]])]),CS=celdas([[680,451,.3],[660,440,1.25],[700,460,-.75],[680,451,2.2],[420,300,.9],[960,610,.7],[380,640,-.5],[1000,260,-.35],[680,120,.08],[680,800,-.06]]);
    const herida=(x,y,an,L,hw)=>{const ca=Math.cos(an),sa=Math.sin(an),q=(a,b)=>[x+ca*a-sa*b,y+sa*a+ca*b];c.moveTo(...q(-L/2,0));c.quadraticCurveTo(...q(-L*.06,-hw*2),...q(L/2,0));c.quadraticCurveTo(...q(L*.08,hw*1.7),...q(-L/2,0));c.closePath()};
    const chispa2=(t,T,x,y,an,g=11,d=.17)=>{const a=u(t,T-.055,T+.02),b=u(t,T+.012,T+d);if(a<=0||b>=1)return;con(()=>{c.translate(x,y);c.rotate(an);const x0=mix(-1700,1700,b*b),x1=mix(-1700,1700,a);c.fillStyle=BL;c.beginPath();c.moveTo(x0,0);c.lineTo(mix(x0,x1,.6),-g*(1-b));c.lineTo(x1,0);c.lineTo(mix(x0,x1,.6),g*(1-b));c.fill()})};
    const tajos2=t=>{
     if(t>=TS2){const L=FINAL(),q=t-TS2;for(const e of CS){const dx=e.g[0]-680,dy=e.g[1]-451,D=Math.hypot(dx,dy)||1,T=TS2+.03+D*.00009,p=inn(t,T,.4,1.7),k0=out(t,TS2,.09,3)*7;if(p>=1)continue;con(()=>{c.translate(e.g[0]+dx/D*(k0+p*1500),e.g[1]+dy/D*(k0+p*1100));c.rotate((dx>0?1:-1)*p*(1.1+D*.001));c.scale(1+p*.9,1+p*.9);c.translate(-e.g[0],-e.g[1]);trozo(L,e);if(q<.3){c.lineWidth=2.5;c.strokeStyle=(e.g[0]+e.g[1])%2>1?LI:VI;c.stroke()}})}for(let i=0;i<4;i++)chispa2(t,TS2+.012*i,680,451,[.3,1.25,-.75,2.2][i],8,.14);return}
     fondo(F0);const PI3=capa('t2a',1.12,()=>{fondo0(F1);gigante(8.4,680,451,F2);con(()=>{cam(2.62,...EQ);palabra()})}),AD=capa('t2b',1.12,()=>{fondo0(VI);gigante(7,680,470,'#8B49EE');icono(F0);palabra(F0)});
     let sx=0,sy=0;const gol=(T,an,f)=>{if(t<T)return;const e=Math.exp(-(t-T)*17)*f*Math.sin((t-T)*75+1.2);sx+=Math.cos(an)*e;sy+=Math.sin(an)*e};HE.forEach((h,i)=>gol(h[0],h[3],[15,18,22][i]));RA.forEach(h=>gol(h[0],h[3],13));gol(TC,1.2,26);gol(TU,A,24);c.translate(sx,sy);
     const en=out(t,.08,.16,3);
     if(t<TC){c.globalAlpha=en;con(()=>{const z=mix(1.3,1,en)*(1+.03*u(t,.2,TC));c.translate(680,451);c.scale(z,z);c.translate(-680,-451);pega(PI3)});c.globalAlpha=1;
       const ab=[];HE.forEach(([T,x,y,an,L],i)=>t>T&&ab.push([x,y,an,L,(out(t,T,.22,4)*[44,52,62][i]+(t-T)*30)]));RA.forEach(([T,x,y,an])=>t>T&&ab.push([x,y,an,1250,out(t,T,.12,3)*30+(t-T)*30]));
       if(ab.length){con(()=>{for(const a2 of ab){c.save();c.beginPath();herida(...a2);c.clip();pega(AD);c.restore()}});c.lineWidth=3;c.strokeStyle=LI;c.beginPath();for(const a2 of ab)herida(...a2);c.stroke();
        con(()=>{if(ab.length>1){for(const a2 of ab){c.beginPath();herida(...a2);c.save();c.clip();pega(AD);c.restore()}}})}}
     else if(t<TU+.02||t<TC+.8){if(t<TU)pega(AD)}
     if(t>=TU){/* lo violeta se parte por la raya y se va */final(t,TU);const e=expo(t,TU+.02,.5),z=mix(1.14,1,e);con(()=>{cam(z,680,451);icono();palabra();raya(expo(t,TU,.25),1+2.4*(1-out(t,TU,.45)))});const q=inn(t,TU+.03,.42,1.8);if(q<1)for(const d of [-1,1])con(()=>{c.translate(d*(q*260*UX)-d*(-1)*NX*(8+q*1100)*1,d*(q*260*UY)+d*NY*(8+q*1100));c.rotate(d*q*.12);mitad(A,d,EQ[0],EQ[1]);c.clip();pega(AD)})}
     if(t>=TC&&t<TC+.75)CE.forEach((e,i)=>{const r=((i*73)%17)/17,T=TC+r*.09+Math.abs(e.g[0]-680)*.00006,q=Math.max(0,t-T),dx=(e.g[0]-680);con(()=>{c.translate(e.g[0]+dx*q*(.6+r),e.g[1]-190*q*(1-r)+2700*q*q);c.rotate((r-.5)*9*q+(dx>0?1:-1)*q*1.2);const k3=.92-.1*q;c.scale(k3,k3);c.translate(-e.g[0],-e.g[1]);trozo(PI3,e)})});
     HE.forEach((h,i)=>chispa2(t,h[0],h[1],h[2],h[3],[11,12,15][i]));RA.forEach(h=>chispa2(t,h[0],h[1],h[2],h[3],8,.11));chispa2(t,TC,680,451,.95,12,.13);chispa2(t,TC+.02,680,451,-1.3,12,.13);chispa2(t,TU,EQ[0],EQ[1],A,17,.2);hola(t,2.55)};

    const pinta = (t) => {
      medir();
      c = g0;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.clearRect(0, 0, w, h);
      c.setTransform(k, 0, 0, k, (w - W * k) / 2, (h - H * k) / 2);
      c.save();
      try { tajos2(t); } finally { c.restore(); }
    };
    /* Antes de arrancar arma las hojas y mide los momentos más pesados: si la PC viene justa, baja la resolución. */
    const calienta = () => {
      const probar = () => { let peor = 0; for (const t of [1.33, 1.6, 2.2, TS2 + .15]) { const a = performance.now(); pinta(t); g0.getImageData(0, 0, 1, 1); peor = Math.max(peor, performance.now() - a); } return peor; };
      probar();
      if (probar() > 12) { calidad = .7; probar(); }
      pinta(0);
    };
    // Los lienzos ocupan memoria de video: se sueltan al terminar, sin esperar al recolector.
    const suelta = () => { for (const n of Object.keys(capas)) { const o = capas[n].o; if (o) o.width = o.height = 0; } capas = {}; hoja.width = hoja.height = 0; cv.width = cv.height = 0; };
    return { pinta, calienta, suelta };
  }

  /* El sonido se lee del disco una sola vez, mientras está la pantalla de carga. */
  let bytes = null;
  function loadSound() {
    if (!bytes) {
      bytes = Promise.resolve(window.tvm && window.tvm.introSound ? window.tvm.introSound() : null)
        .then((b) => (b && b.byteLength ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : null))
        .catch(() => null);
    }
    return bytes;
  }
  loadSound();

  let current = null;

  /** Corre la intro. `opts`: { sound, english }. */
  function play(opts) {
    if (current) return;
    const o = opts || {};
    const html = document.documentElement;
    const root = document.createElement('div');
    root.id = 'welcome';
    root.className = 'wl';
    root.setAttribute('role', 'presentation');
    const cv = document.createElement('canvas');
    cv.className = 'wl__cv';
    const skip = document.createElement('div');
    skip.className = 'wl__skip';
    skip.textContent = o.english ? 'Click to skip' : 'Clic para saltar';
    root.append(cv, skip);
    document.body.append(root);

    let ac = null, out = null, raf = 0, done = false, menu = false;
    const timers = [];
    const showMenu = () => { if (menu) return; menu = true; html.classList.remove('is-welcoming'); };
    const finish = (quick) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      window.removeEventListener('keydown', onSkip, true);
      root.removeEventListener('pointerdown', onSkip, true);
      showMenu();
      root.classList.add('is-out');
      if (quick && out && ac) {
        try { out.gain.setValueAtTime(out.gain.value, ac.currentTime); out.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.22); } catch (e) { /* nada que hacer */ }
      }
      setTimeout(() => {
        root.remove();
        current = null;
        if (esc) { esc.suelta(); esc = null; }
        bytes = null;
        window.dispatchEvent(new Event('tl:welcome-done'));
      }, quick ? 240 : 30);
      // La cola del último golpe termina de sonar sola.
      if (ac) { const a = ac; setTimeout(() => a.close().catch(() => {}), quick ? 300 : (T.sound - T.end) * 1000 + 300); }
    };
    const onSkip = (e) => {
      if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); }
      finish(true);
    };
    current = { finish };

    // Mientras corre, el menú de abajo no pinta nada (visibility) y las partículas se frenan.
    html.classList.add('is-welcoming');
    // Seguro: pase lo que pase (ventana minimizada, un error), el menú vuelve solo.
    timers.push(setTimeout(() => finish(true), 7500));
    window.addEventListener('keydown', onSkip, true);
    root.addEventListener('pointerdown', onSkip, true);

    let esc;
    try { esc = scene(cv); esc.calienta(); } catch (e) { finish(true); return; }

    const start = (buf) => {
      if (done) return;
      let t0 = performance.now() / 1000 + 0.03;
      if (buf && ac) {
        try {
          out = ac.createGain();
          out.gain.value = 0.8;
          out.connect(ac.destination);
          const s = ac.createBufferSource();
          s.buffer = buf;
          s.connect(out);
          const at = ac.currentTime + 0.05;
          s.start(at);
          t0 = performance.now() / 1000 + (at - ac.currentTime) + (ac.baseLatency || 0);
        } catch (e) { /* sin sonido, pero la intro sigue */ }
      }
      const step = () => {
        if (done) return;
        const t = performance.now() / 1000 - t0;
        // El menú se pinta un ratito antes de la salida, tapado por la marca quieta: así no traba el estallido.
        if (t >= T.menu) showMenu();
        if (t >= T.exit) root.classList.add('is-open');
        if (t >= T.end) { finish(false); return; }
        try { esc.pinta(Math.max(0, t)); } catch (e) { finish(true); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    if (!o.sound) { start(null); return; }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      ac = new Ctx();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
    // Si el sonido tarda, la intro no espera: arranca muda.
    const limit = new Promise((r) => timers.push(setTimeout(() => r(null), 600)));
    const sound = ac ? loadSound().then((b) => (b ? ac.decodeAudioData(b.slice(0)) : null)).catch(() => null) : null;
    Promise.race([sound, limit]).then(start);
  }

  window.TLWelcome = { play, scene, T };
})();
