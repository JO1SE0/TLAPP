'use strict';
/*
 * Aura: los fondos difuminados, los títulos con efecto y el logo que flota.
 *
 * Lo usan la app (src/renderer) y la sala adentro del juego (game-preload), cada uno con
 * su documento. Un solo reloj a 24 cuadros mueve todo; el fondo se dibuja chico (560 de
 * ancho) porque es puro degradado, y el grano es una hoja quieta. Jugando no corre nada:
 * `awake` lo decide quien lo usa. Si la PC no tiene aceleración de video, se dibuja una
 * sola vez y queda quieto.
 */
(function (root, make) {
  if (typeof module === 'object' && module.exports) { module.exports = make; make.tint = (o) => make(null).tint(o); }
  else root.HXAura = make(document, () => (root.HXAuraAwake ? root.HXAuraAwake() : true));
})(typeof window === 'object' ? window : this, function (doc, awake) {
  const win = doc && doc.defaultView;
  /* ── Colores: todo sale del acento del tema ── */
  function hsl(hex) { const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16) || 0, r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, a = Math.max(r, g, b), i = Math.min(r, g, b), d = a - i, l = (a + i) / 2; let h = 0; if (d) h = a === r ? ((g - b) / d) % 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; }
  function matrix(deg, sat) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), L = [.213, .715, .072];
    const R = [[.213 + c * .787 - s * .213, .715 - c * .715 - s * .715, .072 - c * .072 + s * .928], [.213 - c * .213 + s * .143, .715 + c * .285 + s * .14, .072 - c * .072 - s * .283], [.213 - c * .213 - s * .787, .715 - c * .715 + s * .715, .072 + c * .928 + s * .072]];
    return R.map((row) => row.map((v, k) => v * sat + L[k] * (1 - sat)));
  }
  const mat = ({ accent, home }) => { const [h, s] = hsl(accent || '#a56bff'), d = home ? 0 : h - 264, sat = home ? 1 : Math.min(1, s / .5); return Math.abs(d) < 8 && sat > .9 ? null : matrix(d, sat); };
  /** El color de un tono del violeta de la casa, llevado al tema. */
  const paintOf = (M, hex, alpha) => { const n = parseInt(hex.slice(1), 16), v = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], q = M ? M.map((r) => Math.round(255 * Math.min(1, Math.max(0, r[0] * v[0] + r[1] * v[1] + r[2] * v[2])))) : v.map((x) => Math.round(x * 255)); return alpha == null ? `rgb(${q.join(',')})` : `rgba(${q.join(',')},${alpha})`; };
  if (!doc) return { tint: (o) => { const m = mat(o); return (hex, alpha) => paintOf(m, hex, alpha); } };
  const el = (t, c) => { const n = doc.createElement(t); if (c) n.className = c; return n; };
  const BG = { telas: 0, horizonte: 1, cortinas: 2, gotas: 3, ondas: 4 };
  const FX = { blur: 0, vibe: 1, holo: 2, halo: 3, ola: 4, olav: 5, eclipse: 6, cromo: 7, telas: 8, estela: 9, ondas: 10, persiana: 11, vidrio: 12, cromorosa: 13, cromonegro: 14, cromosol: 15, perla: 16, neon: 17, galaxia: 18 };
  /* Los que ya son de todos los colores no siguen el matiz del tema. */
  const RAINBOW = [2, 15, 16];
  const FS = `precision highp float;uniform vec2 R;uniform float t,mode;uniform vec3 wv;uniform vec2 ms;uniform vec4 io;uniform float dim,mx,m0;uniform vec2 oc;uniform mat3 HM;uniform float lt;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float s2(vec2 p){return n(p)*.68+n(p*1.9+13.)*.32;}
vec3 night(float x){vec3 c=mix(vec3(.012,.006,.045),vec3(.03,.07,.33),smoothstep(.0,.34,x));c=mix(c,vec3(.33,.27,.93),smoothstep(.28,.56,x));c=mix(c,vec3(.9,.56,.94),smoothstep(.54,.78,x));return mix(c,vec3(1.,.9,.93),smoothstep(.77,1.,x));}
vec3 mezc(float x){vec3 c=mix(vec3(.02,.012,.05),vec3(.075,.05,.2),smoothstep(.1,.36,x));c=mix(c,vec3(.36,.25,.92),smoothstep(.32,.56,x));c=mix(c,vec3(.86,.6,.97),smoothstep(.55,.76,x));return mix(c,vec3(.965,.92,.875),smoothstep(.76,.98,x));}

float fold(float g,float w){float f=fract(g);return smoothstep(0.,1.,f)*(1.-smoothstep(1.-w,1.,f));}
vec3 scene(float m,vec2 p,float a){float T=t*.028;vec2 c=vec2(p.x-a*.5,p.y-.5);vec2 dm=p-ms;float md=exp(-dot(dm,dm)*9.);vec2 u=p-dm*md*.16;float wd=length(p-wv.xy)-wv.z*.7,rg=wv.z<2.?exp(-wd*wd*34.)*exp(-wv.z*1.7):0.;u+=normalize(p-wv.xy+1e-4)*rg*.13;vec3 col;float x;
 if(m<.5){
  vec2 k=vec2(u.x*.62+u.y*.5,u.y*.95-u.x*.24),w=vec2(s2(k*1.15+vec2(T,-T*.8)),s2(k*1.15+vec2(6.3,2.1)-T*.7));float g=s2(k*1.02+w*1.25+vec2(-T*.5,T)),wid=mix(.05,.62,smoothstep(.25,.75,n(u*1.7+vec2(3.,T*2.)))),f=fold(g*3.3+T*1.2,wid),edge=smoothstep(.12,.62,length(c*vec2(.62,1.25))),low=smoothstep(.35,1.05,p.y+(w.x-.5)*.5);
  x=f*mix(.5,1.12,max(edge,low));x=mix(x,1.-(1.-x)*(1.-smoothstep(.62,1.12,p.y+(w.x-.5)*.7)*.75),.8);col=mezc(clamp(x,0.,1.));
 }else if(m<1.5){
  vec2 q=(u-vec2(a*(.5+.05*sin(T*3.)),2.25))*vec2(.72,1.);float b=s2(vec2(u.x*1.5+T*3.,T*2.)),e=length(q)-1.24-(b-.5)*.05;
  x=e>0.?exp(-e*mix(8.5,3.4,smoothstep(.25,.75,b)))*1.02:exp(e*15.);float up=s2(u*vec2(1.1,1.9)+vec2(-T*2.,T));x+=smoothstep(.42,.86,up)*smoothstep(.62,-.05,p.y)*.72;col=night(clamp(x,0.,1.));
 }else if(m<2.5){
  float w=n(vec2(u.x*1.3+T*2.,u.y*.55-T)),g=s2(vec2(u.x*1.15+w*.55+T*1.4,u.y*.16+T*.6)),f=fold(g*4.6+w*.4,mix(.16,.6,w)),len=.62+.8*n(vec2(u.x*2.3-T*3.,4.));
  float side=smoothstep(.1,.75,abs(c.x)/a*1.9);x=f*exp(-pow(max(p.y,0.)/len,2.)*1.5)*mix(.62,1.12,side);float fl=smoothstep(.62,1.1,p.y+(s2(vec2(u.x*1.2-T*2.,T))-.5)*.5);x=1.-(1.-x)*(1.-fl*(.7+.24*f));col=mezc(clamp(x*1.04,0.,1.));
 }else if(m<3.5){
  float v=0.;for(int i=0;i<5;i++){float k=float(i),s=1.+k*.37;vec2 o=vec2(a*(.5+.52*sin(T*2.1*s+k*2.4)),.5+.55*cos(T*1.7*s+k*1.9+.6));float z=.17+.05*sin(k*3.1);vec2 q=u-o;v+=z*z/(dot(q,q)+.012);}
  x=smoothstep(.28,1.9,v);float rim=smoothstep(.34,.62,v)*(1.-smoothstep(.62,1.35,v));x=x*.62+rim*.42;x*=.86+.3*s2(u*1.6+T);col=night(clamp(x,0.,1.));
 }else{
  vec2 q=u-vec2(a*oc.x,oc.y);float d=length(q),an=atan(q.y,q.x),b=s2(vec2(cos(an),sin(an))*1.1+vec2(T*2.,d*.9)),f=fold(d*2.5-t*.075+(b-.5)*.95,mix(.12,.55,b));
  x=f*(.45+.8*smoothstep(.15,1.2,d))*mix(.72,1.16,b);col=mezc(clamp(x,0.,1.));}
 return col+vec3(.7,.5,1.)*rg*.2;}
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)/R.y;float a=R.x/R.y;vec3 col=mx>.001?scene(mode,p,a):vec3(0.);if(mx<.999)col=mix(scene(m0,p,a),col,mx);
 if(io.y<3.){vec2 q=p-vec2(a*.5,io.x);float d=length(q),an=atan(q.y,q.x),b=s2(vec2(cos(an),sin(an))*1.4+vec2(t*.5,-t*.3)),e=d-io.y-(b-.5)*(.05+io.y*.16);float hl=exp(-abs(e)*(e>0.?mix(11.,4.6,b):mix(20.,9.,b)))*io.w;vec3 H=night(clamp(hl,0.,1.));col=mix(H,max(col*io.z,H),smoothstep(.04,-.3,e));}
 col*=mix(vec3(.74,.6,1.),vec3(1.),smoothstep(.5,.8,dim));col=clamp(HM*col,0.,1.);if(lt>.5){float X=max(col.r,max(col.g,col.b));col=mix(vec3(.957,.95,.975),col/(X+.001)*.42+.56,smoothstep(.12,.95,X)*.85);}else col*=dim;col+=(h(gl_FragCoord.xy)-.5)*.012;
 gl_FragColor=vec4(col,1);}`;
  const TS = `precision highp float;uniform vec2 R;uniform float t,mode,px,amp;uniform vec2 rv;uniform float sn;uniform mat3 HM;uniform float hx;uniform sampler2D M;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
vec4 T(vec2 p){return texture2D(M,vec2(p.x,p.y)/R);}
float lv(vec4 c,float w){return w<1.?mix(c.r,c.g,w):w<2.?mix(c.g,c.b,w-1.):mix(c.b,c.a,w-2.);}
vec3 st(vec3 a,vec3 b,float x,float y,float v){return mix(a,b,smoothstep(x,y,v));}
float OP;
vec4 crom(vec4 c,vec2 q,vec2 g,float gl,vec3 lo,vec3 mi,vec3 hi,vec3 ti,float sp){float z=q.y*.9+g.y*1.5+g.x*.5+n(q*.75+vec2(t*.09,0.))*sp,u=.5+.5*sin(z*7.2+t*.35);vec3 k=mix(lo,mi,smoothstep(.08,.4,u));k=mix(k,hi,smoothstep(.42,.7,u));k=mix(k,ti,smoothstep(.84,1.,u)*.8);float ed=1.-smoothstep(.62,.97,c.g);k=mix(k,vec3(1.),ed*smoothstep(0.,.25,g.y+g.x*.4));k*=1.-.4*ed*smoothstep(0.,.3,-g.y);return vec4(k*c.r+vec3(.03,.01,.1)*gl*.9,c.r+gl*.9);}
void paint(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y),q=p/px;vec4 c=T(p);vec3 k;float a;float A=rv.x*(1.+rv.y)-rv.y*p.x/R.x,b=3.*(1.-smoothstep(0.,1.,A));OP=smoothstep(0.,.4,A);if(b>.02)c=vec4(min(1.,lv(c,b)*(1.+b*.35)));
 float w=smoothstep(.36,.74,n(q*.62+vec2(t*.11,3.7-t*.07))*.62+n(q*1.25+vec2(9.-t*.09,t*.12))*.38);
 if(mode<.5){
  float v=lv(c,.62+w*2.38*amp);v*=1.+w*.5;k=st(vec3(.02,.05,.3),vec3(.16,.3,.96),.02,.2,v);k=st(k,vec3(.66,.36,.98),.17,.33,v);k=st(k,vec3(1.,.56,.42),.3,.46,v);k=st(k,vec3(1.,.87,.66),.44,.58,v);k=st(k,vec3(.93,.97,1.),.56,.78,v);a=smoothstep(.015,.26,v);
 }else if(mode<1.5){
  float v=lv(c,.72+.23*smoothstep(.3,1.,amp)+w*1.75*amp);v*=1.+w*.35;k=st(vec3(.03,.1,.45),vec3(.17,.42,1.),.03,.22,v);k=st(k,vec3(.87,.55,.98),.2,.36,v);k=st(k,vec3(1.,.3,.22),.36,.49,v);k=st(k,vec3(1.,.66,.14),.5,.61,v);k=st(k,vec3(1.,.925,.87),.6,.76,v);a=smoothstep(.02,.27,v);
 }else if(mode<2.5){
  float e=max(1.,px*.02);vec2 g=vec2(T(p+vec2(e,0)).g-T(p-vec2(e,0)).g,T(p+vec2(0,e)).g-T(p-vec2(0,e)).g);float s=q.x*.42+q.y*.8+n(q*.8+t*.12)*.95+t*.07+(g.x+g.y)*.7;s=fract(s)*6.;
  vec3 A=vec3(1.,.32,.45),B=vec3(1.,.72,.34),C=vec3(1.,.95,.84),D=vec3(.98,.8,.96),E=vec3(.36,.76,1.),F=vec3(.5,.5,1.);k=s<1.?mix(A,B,smoothstep(0.,1.,s)):s<2.?mix(B,C,smoothstep(0.,1.,s-1.)):s<3.?mix(C,D,smoothstep(0.,1.,s-2.)):s<4.?mix(D,E,smoothstep(0.,1.,s-3.)):s<5.?mix(E,F,smoothstep(0.,1.,s-4.)):mix(F,A,smoothstep(0.,1.,s-5.));
  vec2 o=q-vec2(R.x/px*(.5+.36*sin(t*.35)),R.y/px*.62);float an=atan(o.y,o.x);k+=vec3(1.)*(pow(abs(cos(an*1.5+.5)),34.)*.75+pow(abs(cos(an*2.5-.8)),60.)*.4)*exp(-length(o)*.55);
  float ed=1.-smoothstep(.7,.97,c.g);k=mix(k,mix(vec3(1.,.36,.4),vec3(.55,.95,1.),step(0.,g.x+g.y)),ed*.75);k+=dot(g,vec2(-.5,-.85))*1.9*ed;k*=1.-.55*smoothstep(.5,.62,c.g)*(1.-smoothstep(.62,.74,c.g));
  a=c.r;float sh=lv(T(p-vec2(0.,px*.045)),1.5)*.6*(1.-a);gl_FragColor=vec4(k*a,a+sh);return;
 }else if(mode<3.5){
  vec4 u=T(p+vec2(0.,px*.055));float v=lv(u,1.35+w*1.65*amp)*(1.+w*.8);k=st(vec3(.0,.08,.36),vec3(.05,.33,.86),.03,.28,v);k=st(k,vec3(.95,.56,.98),.3,.62,v);a=smoothstep(.01,.42,v)*.96;vec3 f=mix(vec3(.93,.83,.93),vec3(1.,.72,.98),w*.55*smoothstep(1.,.55,c.g));k=mix(k*a,f,c.r);a=max(a,c.r);gl_FragColor=vec4(k,a);return;
 }else if(mode>5.5){float e=max(1.,px*.045);vec2 g=vec2(T(p+vec2(e,0)).b-T(p-vec2(e,0)).b,T(p+vec2(0,e)).b-T(p-vec2(0,e)).b);float gl=lv(c,2.2)*(1.-c.r),yy=clamp((p.y-R.y*.5)/px+.5,0.,1.);
  if(mode<6.5){
   float v=lv(T(p+vec2(0.,px*.03)),1.+w*2.*amp),up=.8+.5*w;k=st(vec3(.02,.05,.32),vec3(.28,.25,1.),.03,.25,v);k=st(k,vec3(.95,.55,.95),.22,.42,v);k=st(k,vec3(1.,.94,.9),.4,.58,v);a=smoothstep(.01,.45,v)*min(1.,up+.35);float ed=(1.-smoothstep(.62,1.,c.g))*c.r;vec3 f=mix(vec3(.035,.015,.085),vec3(1.,.8,.98),ed*(.45+.55*w));gl_FragColor=vec4(mix(k*a,f,c.r),max(a,c.r));return;
  }else if(mode<7.5){
   float z=q.y*.9+g.y*1.5+g.x*.5+n(q*.75+vec2(t*.09,0.))*.7,u=.5+.5*sin(z*7.2+t*.35);k=mix(vec3(.13,.07,.3),vec3(.6,.46,.98),smoothstep(.08,.38,u));k=mix(k,vec3(.985,.96,1.),smoothstep(.4,.66,u));k=mix(k,vec3(.98,.76,.95),smoothstep(.86,1.,u)*.7);float ed=1.-smoothstep(.62,.97,c.g);k=mix(k,vec3(1.),ed*smoothstep(.0,.25,g.y+g.x*.4));k*=1.-.5*ed*smoothstep(.0,.3,-g.y);k=max(k,vec3(.36,.24,.7));gl_FragColor=vec4(k*c.r+vec3(.03,.01,.1)*gl*.9,c.r+gl*.9);return;
  }else if(mode<8.5){
   float f=fract(n(q*vec2(.7,1.1)+vec2(t*.07,-t*.05))*3.+n(q*1.6-t*.05)*.5+q.x*.18);f=smoothstep(0.,.86,f)*(1.-smoothstep(.88,1.,f));k=mix(vec3(.4,.27,.98),vec3(.7,.5,1.),smoothstep(.0,.3,f));k=mix(k,vec3(.98,.68,.95),smoothstep(.28,.6,f));k=mix(k,vec3(1.,.95,.9),smoothstep(.58,.88,f));gl_FragColor=vec4(k*c.r+vec3(.05,.02,.16)*gl*1.1,c.r+gl*1.1);return;
  }else if(mode<9.5){
   vec3 A2=vec3(0.);float al=0.;for(int i=7;i>0;i--){float f=float(i),d=f*px*(.052+.012*sin(t*.8));float m=T(p-vec2(d*.55*sin(t*.5+.6),d)).r;vec3 q2=f<2.5?vec3(1.,.66,.86):f<4.5?vec3(.74,.46,1.):vec3(.32,.28,.98);float o2=m*(1.05-f*.125);A2=mix(A2,q2*(1.-f*.05),o2);al=max(al,o2);}
   float ln=T(p+vec2(0.,px*.02)).g;k=vec3(1.,.965,.94);A2*=1.-.55*smoothstep(.15,.7,c.g)*(1.-c.r);gl_FragColor=vec4(mix(A2,k,c.r),max(al,c.r));return;
  }else if(mode<10.5){
   float v=c.a*.62+c.b*.38,f=fract(v*5.5+t*.32),l=smoothstep(.0,.16,f)*(1.-smoothstep(.4,.62,f));k=mix(vec3(.3,.28,1.),vec3(1.,.6,.9),smoothstep(.06,.5,v));float o2=l*smoothstep(.03,.2,v)*(1.-smoothstep(.02,.3,c.g))*.95;vec3 f2=mix(vec3(1.,.96,.93),vec3(.94,.8,1.),yy);gl_FragColor=vec4(mix(k*o2,f2,c.r),max(o2,c.r));return;
  }else if(mode<11.5){
   float r=fract((p.y-R.y*.5)/px*9.+t*.12),cut=smoothstep(.42,.95,yy)*.62,m=smoothstep(cut-.07,cut+.07,r+step(yy,.42));k=mix(vec3(1.,.95,.86),vec3(1.,.66,.62),smoothstep(.12,.45,yy));k=mix(k,vec3(.93,.45,.95),smoothstep(.4,.66,yy));k=mix(k,vec3(.42,.34,1.),smoothstep(.62,.9,yy));m*=c.r;gl_FragColor=vec4(k*m+vec3(.08,.03,.22)*gl*.9,m+gl*.9);return;
  }else if(mode>12.5&&mode<13.5){gl_FragColor=crom(c,q,g,gl,vec3(.62,.14,.52),vec3(1.,.5,.78),vec3(1.,.95,.96),vec3(1.,.8,.62),.75);return;
  }else if(mode>13.5&&mode<14.5){gl_FragColor=crom(c,q,g,gl,vec3(.05,.03,.1),vec3(.17,.12,.3),vec3(.5,.42,.78),vec3(.97,.93,1.),.7);float ed=(1.-smoothstep(.5,.96,c.g))*c.r;gl_FragColor.rgb+=vec3(.72,.6,1.)*ed*.75;return;
  }else if(mode>14.5&&mode<15.5){gl_FragColor=crom(c,q,g,gl,vec3(.36,.16,.72),vec3(.96,.36,.52),vec3(1.,.8,.46),vec3(1.,.98,.9),.9);return;
  }else if(mode>15.5&&mode<16.5){
   float z=n(q*1.1+vec2(t*.1,-t*.07))*1.5+g.x*.9+g.y*1.3+q.y*.35;vec3 ir=.5+.5*cos(6.283*(z+vec3(0.,.18,.42)));k=mix(vec3(.96,.92,.98),ir,.36);k=mix(k,vec3(1.),smoothstep(.55,1.,.5+.5*sin(z*5.))*.55);float ed=1.-smoothstep(.6,.97,c.g);k=mix(k,vec3(1.),ed*max(g.y,0.)*1.6);k=mix(k,vec3(.62,.5,.86),ed*clamp(-g.y*2.6,0.,1.)*.75);gl_FragColor=vec4(k*c.r+vec3(.05,.02,.16)*gl,c.r+gl);return;
  }else if(mode>16.5&&mode<17.5){
   float ln=smoothstep(.12,.42,c.g)*(1.-smoothstep(.72,.98,c.g)),ha=lv(c,2.4)*.9,fl=.9+.1*sin(t*9.)*step(.93,n(vec2(t*1.7,4.)));vec3 a1=mix(vec3(1.,.42,.86),vec3(.42,.5,1.),smoothstep(.2,.8,n(q*.8+t*.12)));k=a1*ha*.75+mix(a1,vec3(1.),.72)*ln;a=clamp(ha*.8+ln+c.r*.35,0.,1.);gl_FragColor=vec4(k*fl,a);return;
  }else if(mode>17.5){
   float v=n(q*1.3+vec2(t*.06,-t*.04))*.6+n(q*3.1-vec2(t*.05,0.))*.4;k=mix(vec3(.1,.04,.3),vec3(.42,.2,.95),smoothstep(.2,.52,v));k=mix(k,vec3(.98,.5,.86),smoothstep(.48,.72,v));k=mix(k,vec3(1.,.93,.86),smoothstep(.7,.88,v));vec2 cl=q*9.,id=floor(cl),fr=fract(cl)-.5;float rn=h(id+3.),tw=.5+.5*sin(t*(1.5+rn*3.)+rn*40.);k+=vec3(1.)*step(.78,rn)*smoothstep(.2,.0,length(fr-(vec2(h(id),h(id+9.))-.5)*.5))*tw;float ed=(1.-smoothstep(.55,.97,c.g))*c.r;k+=vec3(.85,.65,1.)*ed*.7;gl_FragColor=vec4(k*c.r+vec3(.3,.16,.8)*gl*.8,c.r+gl*.9);return;
  }else{
   float ed=1.-smoothstep(.55,.98,c.g),li=clamp(dot(g,vec2(.45,.9))*2.4,-1.,1.);vec3 f=mix(vec3(.8,.7,1.),vec3(1.,.8,.95),yy);float al=.5+.24*(1.-yy)+.12*w;al=clamp(al+ed*(.22+.75*max(li,0.)),0.,1.);k=mix(f,vec3(1.),ed*max(li,0.));k=mix(k,vec3(.55,.42,1.),ed*max(-li,0.)*.8);al=max(al,ed*max(-li,0.)*.8);gl_FragColor=vec4(k*al*c.r+vec3(.04,.02,.14)*gl*1.1,al*c.r+gl*1.1);return;}
 }else{
  float sh=c.r;
  float y=p.y/R.y,m=.56+.075*sin(q.x*1.15-t*.55)+.035*sin(q.x*2.3+t*.4),z=(y-m)*R.y/px;
  if(mode<4.5)k=z<0.?mix(vec3(1.,.97,.93),mix(vec3(.95,.83,1.),mix(vec3(.74,.6,1.),vec3(.45,.33,.98),smoothstep(.3,1.,amp)),smoothstep(-.3,-.02,z)),smoothstep(-.62,-.18,z)):mix(vec3(1.),vec3(.88,.76,1.),smoothstep(.0,.5,z));
  else{float s=step(R.x*.5,p.x),l=.5+.5*sin(q.x*2.2+q.y*1.4-t*.7);k=mix(mix(vec3(.74,.56,1.),vec3(.98,.84,1.),l),mix(vec3(.4,.2,.98),vec3(.72,.42,1.),l),s);}
  k=mix(k,vec3(.8,.5,1.),b*.24);float gl=lv(c,2.2)*.55*(1.-sh);gl_FragColor=vec4(k*sh+mix(vec3(.05,.02,.16),vec3(.4,.28,1.),smoothstep(.6,1.,amp))*gl,sh+gl*mix(1.35,1.,smoothstep(.6,1.,amp)));return;}
 float gr=fract(sin(dot(floor(gl_FragCoord.xy)+fract(floor(t*12.)*.137)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;k+=gr*.07;gl_FragColor=vec4(k*a,a);}
void main(){paint();if(hx>.5)gl_FragColor.rgb=clamp(HM*gl_FragColor.rgb,0.,gl_FragColor.a);if(sn>-.5){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);float d=(p.x+p.y*.45)/(R.x+R.y*.45)-sn;gl_FragColor.rgb+=vec3(1.,.97,1.)*T(p).r*(exp(-d*d*420.)*.95+exp(-(d+.09)*(d+.09)*1600.)*.6);gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(gl_FragColor.a));}gl_FragColor*=OP;}`;
  const ICO = ["M65.0 32.5L60.9 34.8L56.2 37.9L51.8 41.3L47.6 45.0L43.7 49.0L40.1 53.2L36.8 57.8L34.8 60.9L32.1 65.8L29.8 70.9L27.8 76.2L26.8 79.7L25.8 83.3L24.8 88.8L24.2 94.4L24.0 100.0L24.2 105.6L24.8 111.2L25.8 116.7L26.8 120.3L28.4 125.6L29.8 129.1L32.1 134.2L34.8 139.1L37.9 143.8L41.3 148.2L43.7 151.0L47.6 155.0L51.8 158.7L56.2 162.1L60.9 165.2L65.0 167.5Z", "M175.9 96.3L175.4 90.7L174.5 85.2L173.2 79.7L172.2 76.2L170.2 70.9L168.7 67.5L167.0 64.2L164.2 59.3L161.0 54.7L157.5 50.4L155.0 47.6L151.0 43.7L148.2 41.3L143.8 37.9L139.1 34.8L135.0 32.5L135.0 167.5L139.1 165.2L143.8 162.1L148.2 158.7L152.4 155.0L156.3 151.0L159.9 146.8L163.2 142.2L166.1 137.5L168.7 132.5L170.9 127.4L172.2 123.8L173.7 118.5L174.9 113.0L175.6 107.4L176.0 101.9Z", "M65.0 122.0L100.0 149.0L100.0 107.0L65.0 80.0Z", "M100.0 107.0L100.0 149.0L135.0 122.0L135.0 80.0Z", "M122.0 56.0L121.6 51.7L120.3 47.6L118.3 43.8L115.6 40.4L112.2 37.7L108.4 35.7L104.3 34.4L100.0 34.0L95.7 34.4L91.6 35.7L87.8 37.7L84.4 40.4L81.7 43.8L79.7 47.6L78.4 51.7L78.0 56.0L78.4 60.3L79.7 64.4L81.7 68.2L84.4 71.6L87.8 74.3L91.6 76.3L95.7 77.6L100.0 78.0L104.3 77.6L108.4 76.3L112.2 74.3L115.6 71.6L118.3 68.2L120.3 64.4L121.6 60.3Z"];
  const now = () => win.performance.now();
  const STEP = 13.9, TK = (t) => Math.floor(t / STEP);
  const C = { still: false, soft: false, fast: 0, light: false, hm: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: 46 };

  /* ── WebGL ── */
  function ctxOf(cv, o) {
    const base = Object.assign({ antialias: false, powerPreference: 'low-power' }, o);
    let gl = null;
    try { gl = cv.getContext('webgl', Object.assign({ failIfMajorPerformanceCaveat: !win.__auraSoft }, base)); } catch (e) { gl = null; }
    if (!gl) { C.soft = true; try { gl = cv.getContext('webgl', base); } catch (e) { gl = null; } }
    return gl;
  }
  /* Jugando no se dibuja nada y los títulos quedan en letra común. Los lienzos no se sueltan: rehacerlos traba la placa de video justo al abrir el menú. */
  // Los logos que flotan. Uno que salió de la pantalla sin frenarse sigue pidiendo cuadros para siempre.
  const floats = new Set();
  let resting = false;
  const hold = (gl) => gl && gl.getExtension('WEBGL_lose_context');
  function rest(v) {
    if (resting === !!v) return;
    resting = !!v;
    for (const n of floats) { if (!n.isConnected) { n.anim.cancel(); floats.delete(n); } else if (v) n.anim.pause(); else n.anim.play(); }
    if (v) for (const o of items) if (o.sync && !o.once) { o.host.classList.remove('is-aufx'); if (o.cv.parentNode) o.cv.remove(); }
    if (!v) { late = 0; C.gap = 1; if (C.lazy) C.soft = C.lazy = false; wake(); }
  }
  function program(gl, fs, names) {
    const sh = (t, x) => { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error('aura', gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(), U = {};
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}')); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of names) U[n] = gl.getUniformLocation(p, n);
    return U;
  }

  /* ── El reloj: uno para todo ── */
  const parts = new Set();
  let timer = 0, raf = 0, tk = -1, last = 0;
  const live = () => !C.still && !C.soft && !doc.hidden && awake();
  /*
   * Unos 72 cuadros por segundo: siempre hay uno nuevo para cada refresco de un monitor de 60, así
   * el movimiento es parejo. Si la PC no llega (un par de segundos seguidos tarde), afloja sola:
   * la mitad, un tercio, y al final quieto. Un tirón suelto no cuenta.
   */
  let late = 0, fr = 0;
  /* Pantallas de trabajo: el fondo va a media velocidad y con la mitad de los cuadros. Entre uno y otro se mueve lo mismo que antes, así que se ve igual de parejo. */
  const gap = (t) => Math.max(C.gap, C.calm && C.fast <= t ? 2 : 1);
  function judge(t) {
    if (!last || C.fast > t) return;
    late = t - last > STEP * gap(t) * 1.75 ? late + 1 : Math.max(0, late - .5);
    if (late > 90 / C.gap) { late = 0; if (C.gap < 3) C.gap += 1; else C.soft = C.lazy = true; }
  }
  C.gap = 1; C.rich = false;
  /** Menús: el fondo va con todos los cuadros y los títulos con la mitad. Entrada, intro y perfil, todo. */
  const slow = (t) => live() && !C.rich && C.fast <= t;
  function step(t) {
    raf = 0;
    if (!C.force && (doc.hidden || !awake())) { last = 0; return; }
    C.force = false; judge(t);
    const dt = last ? Math.min(.06, (t - last) / 1000) : .03; last = t; tk = TK(t); fr += 1; C.t += C.calm ? dt * .5 : dt;
    for (const p of parts) p(t, dt);
    next();
  }
  function next() {
    if (raf || timer || !live()) return;
    // Con los FPS destrabados pedir cuadro tras cuadro serían miles por segundo: se espera al reloj.
    const to = tk + gap(now());
    timer = win.setTimeout(() => { timer = 0; raf = win.requestAnimationFrame((x) => step(Math.max(x, to * STEP + .1))); }, Math.max(0, to * STEP - now()));
  }
  /** Algo cambió: se dibuja ya. Quieto o en marcha, da igual. */
  function wake(ms, force) {
    if (force) C.force = true;
    if (ms && !C.still && !C.soft) C.fast = Math.max(C.fast, now() + ms);
    if (timer) { win.clearTimeout(timer); timer = 0; }
    if (!raf) raf = win.requestAnimationFrame(step);
  }
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) wake(); });

  /* ── Fondo ── */
  function bg(host, o) {
    const S = Object.assign({ scene: 'telas', oc: [.5, .5], dim: 1, stars: false, io: [.5, 9, 1, 0] }, o);
    const box = el('div', 'aubg'); box.setAttribute('aria-hidden', 'true');
    const cv = el('canvas'), gn = el('div', 'aubg__g'), sp = el('div', 'aubg__s');
    box.append(cv, gn, sp);
    { const c = el('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), d = x.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() - .5; d.data[i] = d.data[i + 1] = d.data[i + 2] = v > 0 ? 255 : 0; d.data[i + 3] = Math.abs(v) * 2 * (v > 0 ? 30 : 62); } x.putImageData(d, 0, 0); gn.style.backgroundImage = `url(${c.toDataURL()})`; }
    const stars = [[8.5, 17, 92, 3.4], [13.6, 9, 34, 2.3], [4.6, 30, 26, 2.8], [92, 13, 58, 3], [95.5, 24, 24, 2.1], [90, 72, 104, 3.8], [95, 60, 30, 2.4], [7, 78, 40, 2.7], [50, 5.5, 30, 2.6], [85.5, 86, 22, 2]].map(([x, y, z, d]) => { const i = el('i'); i.style.cssText = `left:${x}%;top:${y}%;width:${z}px;height:${z}px;margin:${-z / 2}px;opacity:.6`; sp.append(i); return { i, d, o: x }; });
    host.insertBefore(box, host.firstChild);
    let gl = ctxOf(cv, { alpha: false }), U = null, ext = hold(gl), m0 = 0, m1 = -1, mk = 1, oc = null, dm = S.dim, wv = [0, 0, 9];
    const init = () => { if (gl) U = program(gl, FS, ['R', 't', 'mode', 'wv', 'ms', 'io', 'dim', 'mx', 'm0', 'oc', 'HM', 'lt']); };
    init();
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); U = null; });
    cv.addEventListener('webglcontextrestored', () => { init(); size(); });
    const size = () => { const w = box.offsetWidth, h = box.offsetHeight; if (!w || !h) return; const q = Math.min(1, 460 / w); const W = Math.max(2, Math.round(w * q)), H = Math.max(2, Math.round(h * q)); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; if (gl) gl.viewport(0, 0, W, H); } wake(); };
    if (win.ResizeObserver) new win.ResizeObserver(size).observe(box);
    const draw = (t, dt) => {
      if (S.off || !U || !box.offsetWidth) return;
      const go = BG[S.scene] || 0;
      if (m1 < 0) m0 = m1 = go;
      if (go !== m1 && mk >= 1) { m0 = m1; m1 = go; mk = 0; }
      mk = live() ? Math.min(1, mk + dt * 2.6) : 1; wv[2] += dt;
      const k = live() && oc ? 1 - Math.exp(-dt * 2.6) : 1, h = live() ? Math.min(1, dt * 5) : 1;
      oc = oc ? [oc[0] + (S.oc[0] - oc[0]) * k, oc[1] + (S.oc[1] - oc[1]) * k] : S.oc.slice(); dm += (S.dim - dm) * h;
      gl.uniform2f(U.R, cv.width, cv.height); gl.uniform1f(U.t, C.t); gl.uniform1f(U.mode, m1); gl.uniform1f(U.m0, m0); gl.uniform1f(U.mx, mk * mk * (3 - 2 * mk));
      gl.uniform2f(U.oc, oc[0], oc[1]); gl.uniform3f(U.wv, wv[0], wv[1], wv[2]); gl.uniform2f(U.ms, -9, -9); gl.uniform4f(U.io, S.io[0], S.io[1], S.io[2], S.io[3]);
      gl.uniform1f(U.dim, dm); gl.uniformMatrix3fv(U.HM, false, C.hm); gl.uniform1f(U.lt, C.light ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (S.stars && live()) for (const q of stars) { const v = .5 - .5 * Math.cos(t / 1000 / q.d * Math.PI + q.o); q.i.style.opacity = (.25 + .75 * v).toFixed(3); q.i.style.transform = `scale(${(.35 + .65 * v).toFixed(3)}) rotate(${(-14 + 14 * v).toFixed(1)}deg)`; }
    };
    parts.add(draw);
    const set = (n) => { Object.assign(S, n); box.classList.toggle('is-stars', !!S.stars); box.hidden = !!S.off; if (mk < 1 || BG[S.scene] !== m1) wake(520); else wake(); };
    set({}); size();
    return { box, S, set, size, wave(x, y) { wv = [x, y, 0]; }, drop() { parts.delete(draw); box.remove(); U = null; if (ext) ext.loseContext(); } };
  }

  /** Una foto de cada fondo, para elegirlos. Se dibujan una vez y se suelta la placa. */
  function thumbs(names, w, h) {
    const cv = el('canvas'); cv.width = w; cv.height = h;
    const gl = ctxOf(cv, { alpha: false, preserveDrawingBuffer: true }), U = gl && program(gl, FS, ['R', 't', 'mode', 'wv', 'ms', 'io', 'dim', 'mx', 'm0', 'oc', 'HM', 'lt']), out = {};
    for (const n of names) {
      const c = out[n] = el('canvas'); c.width = w; c.height = h; if (!U) continue;
      gl.viewport(0, 0, w, h); gl.uniform2f(U.R, w, h); gl.uniform1f(U.t, 46); gl.uniform1f(U.mode, BG[n]); gl.uniform1f(U.m0, BG[n]); gl.uniform1f(U.mx, 1); gl.uniform2f(U.oc, .5, .5); gl.uniform3f(U.wv, 0, 0, 9); gl.uniform2f(U.ms, -9, -9); gl.uniform4f(U.io, .5, 9, 1, 0); gl.uniform1f(U.dim, 1); gl.uniformMatrix3fv(U.HM, false, C.hm); gl.uniform1f(U.lt, C.light ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); c.getContext('2d').drawImage(cv, 0, 0);
    }
    const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext();
    return out;
  }

  /* ── Textos y logo: cuatro niveles de desenfoque por canal, pintados con el efecto ── */
  const items = new Set();
  let tcv = null, tg = null, TU = null;
  const PEN = el('canvas').getContext('2d');
  function pen() {
    if (tcv) return;
    tcv = el('canvas'); tcv.width = tcv.height = 16;
    tg = ctxOf(tcv, { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); hold(tg);
    const init = () => { TU = tg ? program(tg, TS, ['R', 't', 'mode', 'px', 'amp', 'rv', 'sn', 'HM', 'hx']) : null; for (const o of items) { o.tex = null; if (!o.once) o.done = false; } };
    init();
    tcv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); TU = null; });
    tcv.addEventListener('webglcontextrestored', () => { init(); wake(); });
  }
  const dpr = () => Math.min(2, Math.max(1, win.devicePixelRatio || 1));
  /** Letra por letra: la separación entre letras no existe en este Chromium. */
  const spell = (c, text, x, y, ls, ws) => { let sp = 0; for (let i = 0; i < text.length; i++) { c.fillText(text[i], x + c.measureText(text.slice(0, i + 1)).width - c.measureText(text[i]).width + ls * i + sp, y); if (text[i] === ' ') sp += ws; } };
  /** Desenfoque a mano (tres pasadas de promedio), sólo del canal que se usa. */
  function boxBlur(d, W, H, sig) {
    const R = Math.max(1, Math.round(sig * .94)), N = R * 2 + 1; let a = new Float32Array(W * H), b = new Float32Array(W * H);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
    const pass = (src, dst, n, m, step, line) => { for (let y = 0; y < m; y++) { const o = y * line; let sum = 0; for (let k = -R; k <= R; k++) sum += k >= 0 && k < n ? src[o + k * step] : 0; for (let x = 0; x < n; x++) { dst[o + x * step] = sum / N; const add = x + R + 1, del = x - R; sum += (add < n ? src[o + add * step] : 0) - (del >= 0 ? src[o + del * step] : 0); } } };
    for (let k = 0; k < 3; k++) { pass(a, b, W, H, 1, W); pass(b, a, H, W, W, 1); }
    const out = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < a.length; i++) out[i * 4] = a[i]; return out;
  }
  function build(o) {
    const D = o.D = dpr() * (o.q || 1), px = o.px * D, W = o.W = Math.ceil(o.w * D), H = o.H = Math.ceil(o.h * D);
    const l = el('canvas'); l.width = W; l.height = H;
    const m = l.getContext('2d'); m.fillStyle = '#fff';
    if (o.draw) { m.scale(D, D); m.translate(o.pad, o.pad); o.draw(m); m.setTransform(1, 0, 0, 1, 0, 0); } else if (o.paths) { m.setTransform(o.s * D, 0, 0, o.s * D, (o.pad - 24 * o.s) * D, (o.pad - 32.5 * o.s) * D); for (const q of o.paths) m.fill(q); } else { m.font = o.font.replace(/[\d.]+px/, `${px}px`); m.textBaseline = 'middle'; spell(m, o.text, o.pad * D, H * .52 + (o.dy || 0) * D, o.ls * D, (o.ws || 0) * D); }
    const soft = 'filter' in m ? null : (px, rad) => boxBlur(px, W, H, rad); // Safari no tiene filtros en el lienzo
    const chan = (b) => { const c = el('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); if (b && !soft) g.filter = `blur(${b * px}px)`; g.drawImage(l, 0, 0); const d = g.getImageData(0, 0, W, H).data; return b && soft ? soft(d, b * px) : d; };
    const A = chan(0), B = chan(.028), E = chan(.085), F = chan(.185), X = new Uint8Array(W * H * 4);
    for (let i = 0; i < X.length; i += 4) { X[i] = A[i]; X[i + 1] = B[i]; X[i + 2] = E[i]; X[i + 3] = F[i]; }
    if (o.cv.width !== W) o.cv.width = W; if (o.cv.height !== H) o.cv.height = H;
    o.cv.style.width = `${o.w}px`; o.cv.style.height = `${o.h}px`; o.k = dpr();
    if (!tg) return;
    if (o.tex) tg.deleteTexture(o.tex);
    o.tex = tg.createTexture(); tg.bindTexture(tg.TEXTURE_2D, o.tex); tg.texImage2D(tg.TEXTURE_2D, 0, tg.RGBA, W, H, 0, tg.RGBA, tg.UNSIGNED_BYTE, X);
    for (const [a, b] of [[tg.TEXTURE_MIN_FILTER, tg.LINEAR], [tg.TEXTURE_WRAP_S, tg.CLAMP_TO_EDGE], [tg.TEXTURE_WRAP_T, tg.CLAMP_TO_EDGE]]) tg.texParameteri(tg.TEXTURE_2D, a, b);
  }
  function paint(o, t) {
    if (!TU) return;
    if (!o.tex || o.k !== dpr()) build(o);
    if (tcv.width < o.W) tcv.width = o.W; if (tcv.height < o.H) tcv.height = o.H;
    const g = tg, born = t - o.born;
    const rv = o.sweep && born < 620 && live() ? [1 - Math.pow(1 - Math.min(1, born / 600), 2), 1] : o.rv;
    g.viewport(0, 0, o.W, o.H); g.bindTexture(g.TEXTURE_2D, o.tex);
    g.uniform2f(TU.R, o.W, o.H); g.uniform1f(TU.t, C.t + o.seed); g.uniform1f(TU.px, o.px * o.D); g.uniform1f(TU.amp, o.px < 44 ? .3 : o.px < 80 ? .62 : 1); g.uniform1f(TU.mode, o.mode);
    g.uniform1f(TU.sn, o.shine ? o.shine(t) : -9); g.uniform2f(TU.rv, rv[0], rv[1]); g.uniformMatrix3fv(TU.HM, false, C.hm); g.uniform1f(TU.hx, RAINBOW.includes(o.mode) ? 0 : 1);
    g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3);
    const c = o.cx || (o.cx = o.cv.getContext('2d')); c.clearRect(0, 0, o.W, o.H); c.drawImage(tcv, 0, tcv.height - o.H, o.W, o.H, 0, 0, o.W, o.H);
    o.done = true;
  }
  const free = (o) => { items.delete(o); if (o.host.anim && !o.host.isConnected) { o.host.anim.cancel(); floats.delete(o.host); } if (o.tex && tg) tg.deleteTexture(o.tex); };
  if (doc.fonts && doc.fonts.addEventListener) doc.fonts.addEventListener('loadingdone', () => { for (const o of items) { if (o.draw) o.tex = null; else if (!o.paths) o.font = ''; } wake(0, true); });
  parts.add((t) => { for (const o of items) { if (o.idle || (o.sync && !o.sync())) continue; if (!o.host.isConnected) { if (!o.keep) free(o); continue; } if (o.once && o.done && o.k === dpr()) continue; const sh = o.shine && o.shine(t) > -1; if (o.beat && (sh || o.hot)) { o.hot = sh; o.beat(sh ? (o.shine(t) + .15) / 1.35 : 0); } if (o.done && slow(t) && !sh && !(o.sweep && t - o.born < 640) && fr % (C.calm ? 3 : 2)) continue; if (!o.cv.offsetWidth) continue; paint(o, t); } });

  /* La chapa chica de los menús: brilla cada tanto y ahí pega un latido. No flota sin parar: eso solo obliga a rearmar la pantalla 60 veces por segundo. */
  const chipShine = (t) => { const x = (t / 1000) % 5.2; return x < .95 ? -.15 + 1.35 * x / .95 : -9; };
  const beatOf = (n) => (x) => { const a = Math.sin(x * Math.PI); n.style.transform = a > .001 ? `scale(${(1 + .14 * a).toFixed(3)}) rotate(${(-9 * Math.sin(x * Math.PI * 2)).toFixed(1)}deg)` : ''; };
  const shineOf = (t) => { const x = (t / 1000) % 3.2; return x < .95 ? -.15 + 1.35 * x / .95 : -9; };
  /** Un título con efecto. El texto sigue siendo el del nodo (se lee, se copia y se traduce igual). */
  const titles = new WeakMap();
  function text(node, fx, opt) {
    if (!node) return null;
    pen();
    let o = titles.get(node);
    if (o) { if (resting) o.sync(); o.mode = FX[fx]; o.done = false; wake(); return o; }
    o = Object.assign({ host: node, cv: el('canvas', 'aufx'), mode: FX[fx], text: '', seed: 5, rv: [1, 0], sweep: true, born: now(), keep: true }, opt, opt && opt.shine ? { shine: shineOf } : null);
    o.cv.setAttribute('aria-hidden', 'true');
    o.sync = () => {
      const x = node.textContent;
      if (!node.isConnected || !node.offsetWidth) { o.gone = true; return false; }
      if (C.light || !TU || resting) { // jugando, letra común: se lee igual y no dibuja nada
        node.classList.remove('is-aufx'); if (o.cv.parentNode) o.cv.remove(); return false; }
      if (o.fit && x !== o.seen) { // entra en su lugar: se achica, y si tiene dibujitos queda como texto común
        o.seen = x; node.style.removeProperty('font-size'); o.plain = !/^[\u0020-\u024f¡¿·–—«»]+$/.test(x);
        node.classList.remove('is-aufx'); if (o.cv.parentNode) o.cv.remove(); let z = parseFloat(win.getComputedStyle(node).fontSize);
        while (z > o.fit && node.scrollWidth > node.clientWidth + 1) { z -= 1; node.style.setProperty('font-size', `${z}px`, 'important'); }
        if (node.scrollWidth > node.clientWidth + 1) o.plain = true;
      }
      if (o.plain) return false;
      const cs = win.getComputedStyle(node); if (cs.visibility === 'hidden' && !o.once) return false; // tapado por otra pantalla
      const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      if (o.gone) { o.gone = false; o.born = now(); if (o.sweep) C.fast = Math.max(C.fast, now() + 620); }
      if (x !== o.text || font !== o.font || !o.cv.parentNode) {
        const fresh = x !== o.text;
        o.px = parseFloat(cs.fontSize); o.ls = parseFloat(cs.letterSpacing) || 0; o.ws = parseFloat(cs.wordSpacing) || 0; o.text = x; o.font = font; o.pad = o.px * .6; o.seed = x.length * 3.7;
        PEN.font = font; o.w = PEN.measureText(x).width + o.ls * x.length + o.ws * (x.split(' ').length - 1) + o.pad * 2; o.h = o.px * 2.5; o.tex = o.tex && tg ? (tg.deleteTexture(o.tex), null) : null; o.done = false;
        const top = (node.clientHeight - o.h) / 2;
        o.cv.style.left = `${(parseFloat(cs.paddingLeft) || 0) - o.pad}px`; o.cv.style.top = `${top}px`;
        node.append(o.cv); node.classList.add('is-aufx');
        if (fresh && o.sweep) { o.born = now(); C.fast = Math.max(C.fast, now() + 620); }
      }
      return true;
    };
    titles.set(node, o); items.add(o); if (resting) o.sync(); wake(620);
    return o;
  }

  /** Un dibujo cualquiera con un efecto: `draw(c)` lo pinta en blanco, en un cuadro de w por h. */
  function shape(host, w, h, fx, draw, opt) {
    pen();
    const px = (opt && opt.px) || h * .62, pad = px * .5, cv = el('canvas', 'aushape');
    cv.style.position = 'absolute'; cv.style.left = cv.style.top = `${-pad}px`; cv.setAttribute('aria-hidden', 'true'); host.append(cv);
    const o = Object.assign({ host, cv, draw, px, pad, w: w + pad * 2, h: h + pad * 2, seed: 3, rv: [1, 0], mode: FX[fx], born: 0 }, opt, { px, shine: opt && opt.shine ? opt.chip ? chipShine : shineOf : null, beat: opt && opt.chip ? beatOf(opt.chip) : null });
    items.add(o); wake();
    return o;
  }

  /* ── El logo: flota y cada tanto lo cruza un brillo ── */
  function logo(hg, opt) {
    pen();
    const O = Object.assign({ fx: 'cromo', float: true, shine: true, q: 1, parts: [[0, 1, 2, 3, 4]] }, opt), s = hg / 135, box = el('span', 'aulogo'), px = hg * .62, pad = px * .5;
    box.style.width = `${152 * s}px`; box.style.height = `${hg}px`; box.setAttribute('aria-hidden', 'true');
    box.items = O.parts.map((p) => { const cv = el('canvas'); cv.style.left = cv.style.top = `${-pad}px`; box.append(cv); const o = { host: box, cv, paths: p.map((i) => new win.Path2D(ICO[i])), s, px, pad, w: 152 * s + pad * 2, h: hg + pad * 2, seed: 3, rv: [1, 0], mode: FX[O.fx], q: O.q, born: 0, keep: O.keep }; if (O.shine) o.shine = O.chip ? chipShine : shineOf; if (O.chip) o.beat = beatOf(box); items.add(o); return o; });
    box.float = () => { if (C.still || !box.animate) return; const e = 'ease-in-out', g = (y, r) => ({ transform: `translateY(${(y * hg).toFixed(1)}px) rotate(${r}deg)`, easing: e }); box.anim = box.animate([g(-.045, -2.2), g(.045, 2.2)], { duration: 1900, direction: 'alternate', iterations: Infinity }); };
    if (O.float) { box.float(); if (box.anim) floats.add(box); }
    wake();
    return box;
  }

  let M = null;
  const tone = (hex, alpha) => paintOf(M, hex, alpha);
  function theme({ accent, home, light }) {
    M = mat({ accent, home }); C.light = !!light;
    C.hm = M ? [M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (const o of items) o.done = false;
    wake();
  }
  return { BG, FX, C, bg, text, logo, shape, thumbs, rest, theme, tone, wake, ICO, live, setStill(v) { if (C.still === !!v) return; C.still = !!v; wake(); }, clear() { for (const o of [...items]) if (!o.host.isConnected) free(o); } };
});
