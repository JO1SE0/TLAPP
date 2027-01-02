/*
 * El núcleo del bot en C: lo que se repite millones de veces (simular, jugar cada plan, las redes
 * y la búsqueda de jugadas nuevas). Es el MISMO cálculo que bot-sim.js y bot-brain.js, que quedan
 * como respaldo si el WebAssembly no anda; la prueba «bot: el núcleo da lo mismo» los compara.
 * Se compila con build.sh y queda adentro de src/main/host-scripts/bot-core.js.
 */
#include <wasm_simd128.h>
typedef double D; typedef float F;
#define EX(n) __attribute__((export_name(#n)))
#define MX(a,b) ((a)>(b)?(a):(b))
#define MN(a,b) ((a)<(b)?(a):(b))
static inline D ab(D x){return __builtin_fabs(x);} static inline D sq(D x){return __builtin_sqrt(x);} static inline D hyp(D x,D y){return sq(x*x+y*y);}
static const D H=0.70710678118654757; static const D DX[9]={0,1,.70710678118654757,0,-.70710678118654757,-1,-.70710678118654757,0,.70710678118654757},DY[9]={0,0,.70710678118654757,1,.70710678118654757,0,-.70710678118654757,-1,-.70710678118654757};
static const int MIRX[9]={0,5,4,3,2,1,8,7,6},MIRY[9]={0,1,8,7,6,5,4,3,2};
#define KICK 16
/* ---- cancha ---- */
/* C: pr pb pm pd pa pka pkd ks kb br bb bm bd | gx gh top re vt | me hold vm risk hasnet edge rf calm */
static D C[64]; enum{pr,pb_,pm,pd,pa,pka,pkd,ks,kb,br,bb,bm,bd,gx,gh,top,re_,vt,me_,hold,vm,wrisk,hasnet,edge,rf_,calm,br4,w0,star=42,seeme,seehe,vstar};
static int nP[2],nS[2],nV[2],nQ[2],nG; static D P[2][16][4],S[2][96][19],V[2][96][3],Q[2][16][5],G[4][4]; static unsigned char NEAR[2][2400];
static D KB[257],KG[257],KV[257]; /* cuánto avanza la pelota, cuánto un jugador por envión, y cuánto acelerando */
static D TB[257],TP[257],T996[257],T9985[257];
EX(cfg) D*cfg(void){return C;} EX(tP) D*tP(int k){return P[k][0];} EX(tS) D*tS(int k){return S[k][0];} EX(tV) D*tV(int k){return V[k][0];} EX(tQ) D*tQ(int k){return Q[k][0];} EX(tG) D*tG(void){return G[0];} EX(tN) unsigned char*tN(int k){return NEAR[k];}
EX(counts) void counts(int k,int a,int b,int c,int d){nP[k]=a;nS[k]=b;nV[k]=c;nQ[k]=d;} EX(goals) void goals(int n){nG=n;}
EX(ready) void ready(void){D a=1,b=1,c=1,d=1;for(int i=0;i<257;i++){TB[i]=a;TP[i]=b;T996[i]=c;T9985[i]=d;a*=C[bd];b*=C[pd];c*=0.996;d*=0.9985;}for(int i=0;i<257;i++){KB[i]=(1-TB[i])/(1-C[bd]);KG[i]=(1-TP[i])/(1-C[pd]);KV[i]=C[vt]*(i-KG[i]*C[pd]);}}
static inline D pwb(D t){if(t>=256)return 0;int k=(int)t;return k==t?TB[k]:TB[k]+(TB[k+1]-TB[k])*(t-k);} static inline D pwp(D t){if(t>=256)return 0;int k=(int)t;return k==t?TP[k]:TP[k]+(TP[k+1]-TP[k])*(t-k);}
static inline int fl(D x){int i=(int)x;return x<i?i-1:i;}
static void walls(D*s,int i,D r,D bc,int K){
  int k=fl(s[i]/16)+30,m=fl(s[i+1]/16)+20;D x,y,d,l,v; if(k>=0&&k<60&&m>=0&&m<40&&!NEAR[K][k*40+m])return;
  for(k=0;k<nQ[K];k++){D*a=Q[K][k];x=s[i]-a[0];y=s[i+1]-a[1];l=x*x+y*y;d=a[2]+r;if(l>0&&l<=d*d){l=sq(l);x/=l;y/=l;d-=l;s[i]+=x*d;s[i+1]+=y*d;v=x*s[i+2]+y*s[i+3];if(v<0){v*=bc*a[3]+1;s[i+2]-=x*v;s[i+3]-=y*v;}}}
  for(k=0;k<nP[K];k++){D*a=P[K][k];d=a[2]-(a[0]*s[i]+a[1]*s[i+1])+r;if(d>0){s[i]+=a[0]*d;s[i+1]+=a[1]*d;v=a[0]*s[i+2]+a[1]*s[i+3];if(v<0){v*=bc*a[3]+1;s[i+2]-=a[0]*v;s[i+3]-=a[1]*v;}}}
  for(k=0;k<nS[K];k++){D*n=S[K][k]; /* x0 y0 x1 y1 b bias arc nx ny cx cy r t0x t0y t1x t1y big */
    if(!n[6]){x=n[2]-n[0];y=n[3]-n[1];if((s[i]-n[0])*x+(s[i+1]-n[1])*y<=0||(s[i]-n[2])*x+(s[i+1]-n[3])*y>=0)continue;x=n[7];y=n[8];d=x*(s[i]-n[2])+y*(s[i+1]-n[3]);}
    else{x=s[i]-n[9];y=s[i+1]-n[10];int a=n[12]*x+n[13]*y>0,b=n[14]*x+n[15]*y>0;if(n[16]?!(a||b):!(a&&b))continue;l=sq(x*x+y*y);if(l==0)continue;d=l-n[11];x/=l;y/=l;}
    if(n[5]==0){if(d<0){d=-d;x=-x;y=-y;}}else if(n[5]<0){d=-d;x=-x;y=-y;if(d<n[5])continue;}else if(d<-n[5])continue;
    if(d>=r)continue; d=r-d;s[i]+=x*d;s[i+1]+=y*d;v=x*s[i+2]+y*s[i+3];if(v<0){v*=bc*n[4]+1;s[i+2]-=x*v;s[i+3]-=y*v;}}
  for(k=0;k<nV[K];k++){D*a=V[K][k];x=s[i]-a[0];if(x>r||x<-r)continue;y=s[i+1]-a[1];l=x*x+y*y;if(l>0&&l<=r*r){l=sq(l);x/=l;y/=l;d=r-l;s[i]+=x*d;s[i+1]+=y*d;v=x*s[i+2]+y*s[i+3];if(v<0){v*=bc*a[2]+1;s[i+2]-=x*v;s[i+3]-=y*v;}}}
}
static inline void pair(D*s,int i,int j,D ri,D rj,D bi,D bj,D mi,D mj){D x=s[i]-s[j],y=s[i+1]-s[j+1],e=ri+rj,f=x*x+y*y;if(f<=0||f>e*e)return;f=sq(f);x/=f;y/=f;D c=mi/(mi+mj);e-=f;D g=e*c;s[i]+=x*g;s[i+1]+=y*g;e-=g;s[j]-=x*e;s[j+1]-=y*e;e=x*(s[i+2]-s[j+2])+y*(s[i+3]-s[j+3]);if(e<0){e*=bi*bj+1;c*=e;s[i+2]-=x*c;s[i+3]-=y*c;c=e-c;s[j+2]+=x*c;s[j+3]+=y*c;}}
static int pegada; /* en este cuadro alguien le dio con la X: eso también es tocarla, aunque no haya contacto */
static inline void key(D*s,int p,int dir,int kick){int i=4+p*4,k=12+p*2;if(kick){if(!s[k])s[k+1]=1;s[k]=1;}else{s[k]=0;s[k+1]=0;}
  if(s[k+1]){D x=s[0]-s[i],y=s[1]-s[i+1],l=sq(x*x+y*y);if(l-C[br]-C[pr]<4){x/=l;y/=l;s[2]+=x*C[ks]*C[bm];s[3]+=y*C[ks]*C[bm];if(C[kb]){s[i+2]-=x*C[kb]*C[pm];s[i+3]-=y*C[kb]*C[pm];}s[k+1]=0;pegada=1;}}
  D a=s[k+1]?C[pka]:C[pa];s[i+2]+=DX[dir]*a;s[i+3]+=DY[dir]*a;}
static int stepc(D*s,int d1,int k1,int d2,int k2){pegada=0;
  key(s,0,d1,k1);key(s,1,d2,k2);D x=s[0],y=s[1],dr=s[13]?C[pkd]:C[pd],db=s[15]?C[pkd]:C[pd];
  s[0]+=s[2];s[1]+=s[3];s[2]*=C[bd];s[3]*=C[bd];s[4]+=s[6];s[5]+=s[7];s[6]*=dr;s[7]*=dr;s[8]+=s[10];s[9]+=s[11];s[10]*=db;s[11]*=db;
  pair(s,0,4,C[br],C[pr],C[bb],C[pb_],C[bm],C[pm]);pair(s,0,8,C[br],C[pr],C[bb],C[pb_],C[bm],C[pm]);walls(s,0,C[br],C[bb],0);pair(s,4,8,C[pr],C[pr],C[pb_],C[pb_],C[pm],C[pm]);walls(s,4,C[pr],C[pb_],1);walls(s,8,C[pr],C[pb_],1);
  for(int i=0;i<nG;i++){D X=G[i][0];if((x<X)==(s[0]<X))continue;D t=(X-x)/(s[0]-x),yy=y+(s[1]-y)*t;if(yy>=G[i][1]&&yy<=G[i][2])return G[i][3]?2:1;}
  return 0;}
/* ---- redes ---- */
#define VN 36
static D IN[16];
typedef struct{int n,k,q,ni;F A[128*40],B[128],c[64*128],d[64],E[12*64],f[12];}Net; static Net NT[6]; /* 0 valor, 1 instinto, 2 persona */
EX(net) F*net(int i,int ni,int n,int k,int q){NT[i].ni=ni;NT[i].n=n;NT[i].k=k;NT[i].q=q;return NT[i].A;} EX(netpart) F*netpart(int i,int w){Net*N=NT+i;return w==0?N->A:w==1?N->B:w==2?N->c:w==3?N->d:w==4?N->E:N->f;}
/* la red propia de este rival: 17 x 20 x 10, en f64 como en JS */
static D NA[340],NB[200],BA[340],BB[200]; EX(own) D*own(int w){return w==0?NA:w==1?NB:w==2?BA:BB;}
static inline D tanhr(D x){if(x>4.97)return 1;if(x<-4.97)return -1;D q=x*x;return x*(135135+q*(17325+q*(378+q)))/(135135+q*(62370+q*(3150+q*28)));}
static inline v128_t tanh4(v128_t x){const v128_t L=wasm_f32x4_splat(4.97f),m=wasm_f32x4_splat(-4.97f);x=wasm_f32x4_max(wasm_f32x4_min(x,L),m);v128_t q=wasm_f32x4_mul(x,x);
  v128_t a=wasm_f32x4_add(wasm_f32x4_splat(135135.f),wasm_f32x4_mul(q,wasm_f32x4_add(wasm_f32x4_splat(17325.f),wasm_f32x4_mul(q,wasm_f32x4_add(wasm_f32x4_splat(378.f),q)))));
  v128_t b=wasm_f32x4_add(wasm_f32x4_splat(135135.f),wasm_f32x4_mul(q,wasm_f32x4_add(wasm_f32x4_splat(62370.f),wasm_f32x4_mul(q,wasm_f32x4_add(wasm_f32x4_splat(3150.f),wasm_f32x4_mul(q,wasm_f32x4_splat(28.f)))))));
  return wasm_f32x4_div(wasm_f32x4_mul(x,a),b);}
/* pesos por columna (entrada): out += x_i * M[i][..]; filas rellenadas a múltiplo de 4 */
static void layer(const F*M,const F*x,int n,const F*B,F*o,int k,int sqz){int K=(k+3)&~3;v128_t v[32];int q=K>>2;for(int j=0;j<q;j++)v[j]=wasm_v128_load(B+j*4);
  for(int i=0;i<n;i++){if(x[i]==0)continue;v128_t a=wasm_f32x4_splat(x[i]);const F*m=M+i*K;for(int j=0;j<q;j++)v[j]=wasm_f32x4_add(v[j],wasm_f32x4_mul(a,wasm_v128_load(m+j*4)));}
  for(int j=0;j<q;j++)wasm_v128_store(o+j*4,sqz?tanh4(v[j]):v[j]);}
static D fexp(D x){ if(x<-40)return 0; int n=fl(x*1.4426950408889634+.5);D r=x-n*0.6931471805599453,t=1+r*(1+r*(.5+r*(1./6+r*(1./24+r*(1./120+r*(1./720+r/5040))))));union{D d;unsigned long long u;}c;c.u=(unsigned long long)(n+1023)<<52;return t*c.d;}
static int dirty,wallGoal;
static inline D wall(D y,D lim){for(int q=0;q<3;q++){if(y>lim)y=lim-(y-lim)*C[re_];else if(y<-lim)y=-lim-(y+lim)*C[re_];else break;}return y;}
static D Fr=-2,Ff=.95,Fg=3; /* alcance del rival y margen del palo: normal, o exigente cuando tiene que ser gol seguro */
static D fate(const D*s){int hit=dirty;wallGoal=0;if(s[2]*s[2]+s[3]*s[3]<6)return 0;D x=s[0],y=s[1],vx=s[2],vy=s[3],lim=C[top]-C[br],R=C[pr]+C[br]+Fr,dir=vx>0?1:-1,k=pwb(4),c=(1-k)/(1-C[bd]);int mine=(dir>0)==(C[me_]==0);
  if(ab(vx)/(1-C[bd])<C[gx]-x*dir)return 0;
  for(int t=4;t<=190;t+=4){x+=vx*c;y+=vy*c;vx*=k;vy*=k;if(y>lim||y<-lim){y=wall(y,lim);vy*=-C[re_];hit=1;}
    if(x*dir>=C[gx]){y-=vy/vx*(x-C[gx]*dir);int in=ab(y)<C[gh]-Fg;if(mine&&hit&&in)wallGoal=1;return in?(mine?(hit?-.25:1):(hit?-.5:-1))*T9985[t]:0;}
    D q=KG[t],r=R+MX(0,KV[t])*Ff;for(int p=0;p<2;p++){int i=4+p*4;D u=x-s[i]-s[i+2]*q,v=y-s[i+1]-s[i+3]*q;if(u*u+v*v<r*r)return 0;}}
  return 0;}
static inline D wallq(D y,D lim){return y<=lim&&y>=-lim?y:wall(y,lim);}
static int reachc(const D*s,int i){const D R=C[pr]+C[br],lim=C[top]-C[br],dx=s[0]-s[i];int t;for(t=0;t<90;t+=3){D k=KB[t],g=KG[t],r=KV[t]+R;if(r<=0)continue;D x=dx+s[2]*k-s[i+2]*g;if(ab(x)>=r)continue;D y=wallq(s[1]+s[3]*k,lim)-s[i+1]-s[i+3]*g;if(x*x+y*y<r*r)break;}return t;}
static D gapm(const D*s,D ax,int o){D dx=ax-s[0],best=0,px=s[o]-s[0],py=s[o+1]-s[1];for(int k=-1;k<=1;k++){D dy=k*C[gh]*.68-s[1],l=hyp(dx,dy);if(!l)l=1;D t=(px*dx+py*dy)/l,c=t<0?90:ab(px*dy-py*dx)/l;c-=22+MX(0,t/7.3-8)*2.2;if(c>best)best=c;}return MN(1,best/40);}
static D gapy;static int gap(const D*s,D ax,int o){D dx=ax-s[0],bm_=0,px=s[o]-s[0],py=s[o+1]-s[1];int f=0;for(int k=-1;k<=1;k++){D gy=k*C[gh]*.68,dy=gy-s[1],l=hyp(dx,dy);if(!l)l=1;if(l>640)continue;D t=(px*dx+py*dy)/l,c=ab(px*dy-py*dx)/l,need=22+MX(0,t/7.3-8)*2.2;if(t<0)c=200;if(c-need>bm_){bm_=c-need;gapy=gy;f=1;}}return f;}
static inline D cl15(D x){return x>1.5?1.5:x<-1.5?-1.5:x;}
static inline D covr(D bx,D by,D px,D py,D ax){D dx=ax-bx,dy=-by,l=dx*dx+dy*dy;if(!l)l=1;D t=((px-bx)*dx+(py-by)*dy)/l;t=MX(0,MN(1,t));return hyp(px-bx-dx*t,py-by-dy*t);}
static void look(const D*s,int m,F*f){D g=m?-1:1,h=s[1]<0?-1:1,X=C[gx],T=C[top],R=C[pr]+C[br];int i=4+m*4,j=8-m*4;
  D bx=s[0]*g,by=s[1]*h,vx=s[2]*g,vy=s[3]*h,mx=s[i]*g,my=s[i+1]*h,ox=s[j]*g,oy=s[j+1]*h,dm=hyp(bx-mx,by-my),dr=hyp(bx-ox,by-oy);int tm=reachc(s,i),to=reachc(s,j);D q=gapm(s,X*g,j),r=gapm(s,-X*g,i),e=fate(s);if(m!=(int)C[me_])e=-e;
  f[0]=bx/X;f[1]=by/T;f[2]=vx/6;f[3]=vy/6;f[4]=cl15((mx-bx)/100);f[5]=cl15((my-by)/100);f[6]=cl15((ox-bx)/100);f[7]=cl15((oy-by)/100);f[8]=s[i+2]*g/2.5;f[9]=s[i+3]*h/2.5;f[10]=s[j+2]*g/2.5;f[11]=s[j+3]*h/2.5;
  D a=fexp(-MX(0,dm-R)/12),b=fexp(-MX(0,dr-R)/12);f[12]=a;f[13]=b;f[14]=tm/60.;f[15]=to/60.;f[16]=cl15((to-tm)/20.);f[17]=cl15(covr(bx,by,mx,my,-X)/80);f[18]=cl15(covr(bx,by,ox,oy,X)/80);f[19]=q;f[20]=r;f[21]=e;
  f[22]=fexp(-(T-C[br]-by)/15);f[23]=fexp(-hyp(X-bx,by)/130);f[24]=fexp(-hyp(X+bx,by)/130);f[25]=mx<bx?a:0;f[26]=ox>bx?b:0;f[27]=a*q;f[28]=b*r;f[29]=mx/X;f[30]=ox/X;f[31]=my/T;f[32]=oy/T;f[33]=fexp(-MX(0,hyp(mx-ox,my-oy)-30)/25);f[34]=dirty?1:0;f[35]=C[edge]*(m==(int)C[me_]?1:-1);}
static F NF[40],NH[132],NG[68],NO[16];
static int HK,HT;static inline void held(const D*s,int p,int ago,F*x);static int now_;
static void run(int q,const D*s,int m){Net*N=NT+q;look(s,m,NF);if(q==5)held(s,m,HT+now_,NF);layer(N->A,NF,N->ni,N->B,NH,N->n,1);layer(N->c,NH,N->n,N->d,NG,N->k,1);layer(N->E,NG,N->k,N->f,NO,N->q,0);}
/* ---- vos: arranca siendo la red de personas y se va pareciendo a cómo jugás ---- */
#define RBN 8192
static F RBX[RBN][40]; static signed char RBD[RBN],RBK[RBN]; static int rbn,rbi; static unsigned RT=77777; static inline unsigned ri(void){RT^=RT<<13;RT^=RT>>17;RT^=RT<<5;return RT;}
/* qué venís apretando (0 a 8), si tenés la X, y hace cuántos cuadros lo vi: se le suma a lo que mira la red de personas */
static int HK,HX,HT; EX(hold_) void hold_(int k,int x,int t){HK=k;HX=x;HT=t;}
static inline void held(const D*s,int p,int ago,F*x){int k=HK;if(k<0){x[36]=x[37]=x[38]=x[39]=0;return;}if(p)k=MIRX[k];if(s[1]<0)k=MIRY[k];F w=HK<0?0:fexp(-ago/15.);x[36]=HK<0?0:DX[k]*w*2;x[37]=HK<0?0:DY[k]*w*2;x[38]=HK<0?0:(HX?1:0)*w*2;x[39]=HK<0?0:(HK==0?1:0)*w*2;}
EX(seat) void seat(void){NT[5]=NT[2];NT[5].ni=40;int K=(NT[5].n+3)&~3;for(int i=36*K;i<40*K;i++)NT[5].A[i]=0;rbn=rbi=0;HK=-1;}
static void fit(const F*x,int dir,int kick,F lr){Net*N=NT+5;int n=N->n,k=N->k,K1=(n+3)&~3,K2=(k+3)&~3,K3=(N->q+3)&~3;F h[132],g[68],o[16],e[12],dg[68],dh[132];layer(N->A,x,N->ni,N->B,h,n,1);layer(N->c,h,n,N->d,g,k,1);layer(N->E,g,k,N->f,o,N->q,0);
  F m=o[0],t=0;for(int j=1;j<9;j++)if(o[j]>m)m=o[j];for(int j=0;j<9;j++)t+=e[j]=fexp(o[j]-m);for(int j=0;j<9;j++)e[j]=((j==dir)-e[j]/t)*lr;e[9]=kick<0?0:((kick?1:0)-1/(1+fexp(-MX(-30,MN(30,o[9])))))*lr;e[10]=e[11]=0;
  for(int i=0;i<k;i++){F v=0;F*w=N->E+i*K3;for(int j=0;j<10;j++){v+=w[j]*e[j];w[j]+=e[j]*g[i];}dg[i]=v*(1-g[i]*g[i]);}for(int j=0;j<10;j++)N->f[j]+=e[j];
  for(int i=0;i<n;i++){F v=0;F*w=N->c+i*K2;for(int j=0;j<k;j++){v+=w[j]*dg[j];w[j]+=dg[j]*h[i];}dh[i]=v*(1-h[i]*h[i]);}for(int j=0;j<k;j++)N->d[j]+=dg[j];
  for(int i=0;i<N->ni;i++){F v=x[i];if(v==0)continue;F*w=N->A+i*K1;for(int j=0;j<n;j++)w[j]+=dh[j]*v;}for(int j=0;j<n;j++)N->B[j]+=dh[j];}
/* una tecla tuya: la aprende y repasa `again` de las viejas. Devuelve qué tecla esperaba (para saber cuánto acierta). */
EX(study) int study(int p,int dir,int kick,int again,double lr){F*x=RBX[rbi];for(int i=0;i<40;i++)x[i]=0;look(IN,p,x);held(IN,p,HT,x);if(p)dir=MIRX[dir];if(IN[1]<0)dir=MIRY[dir];
  Net*N=NT+5;layer(N->A,x,N->ni,N->B,NH,N->n,1);layer(N->c,NH,N->n,N->d,NG,N->k,1);layer(N->E,NG,N->k,N->f,NO,N->q,0);int b=0;for(int j=1;j<9;j++)if(NO[j]>NO[b])b=j;int ok=b==dir;
  RBD[rbi]=dir;RBK[rbi]=kick;rbi=(rbi+1)%RBN;if(rbn<RBN)rbn++;fit(x,dir,kick,lr);while(again--){int i=ri()%rbn;fit(RBX[i],RBD[i],RBK[i],lr);}return ok;}
/* ---- el jugador del gimnasio ---- */
#include "ojos.h"
static int rdirt; static D wstar;
static inline void runx(int q,const D*s,int p,int dt){Net*N=NT+q;int m=p==(int)C[me_];int fl=eyes(s,p,dt,m?(int)C[seeme]:(int)C[seehe],m?(int)C[seehe]:(int)C[seeme],NF);(void)fl;layer(N->A,NF,40,N->B,NH,N->n,1);layer(N->c,NH,N->n,N->d,NG,N->k,1);layer(N->E,NG,N->k,N->f,NO,N->q,0);}
static int ace(const D*s,int p,int q){runx(q,s,p,rdirt);int b=0;for(int j=1;j<9;j++)if(NO[j]>NO[b])b=j;if(s[1]<0)b=MIRY[b];if(p)b=MIRX[b];return b|(NF[18]>0&&NO[9]>0?KICK:0);}
static inline int aim(D dx,D dy){if(dx*dx+dy*dy<1.2)return 0;D x=ab(dx),y=ab(dy);if(y<x*.41421356)return dx>0?1:5;if(x<y*.41421356)return dy>0?3:7;return dx>0?(dy>0?2:8):(dy>0?4:6);}
static inline int go(const D*s,int i,D x,D y,D b){return aim(x-s[i]-s[i+2]*b,y-s[i+1]-s[i+3]*b);}
static int feel(const D*s,int p,int q){int b=0,i=4+p*4;D l=hyp(s[0]-s[i],s[1]-s[i+1]);run(q,s,p);for(int j=1;j<9;j++)if(NO[j]>NO[b])b=j;if(s[1]<0)b=MIRY[b];if(p)b=MIRX[b];
  if(l-C[pr]-C[br]>=3.9)return b;if(NO[9]>-.9)return b|KICK;D z[16];for(int k=0;k<16;k++)z[k]=s[k];D k=C[ks]*C[bm]/l;z[2]+=(s[0]-s[i])*k;z[3]+=(s[1]-s[i+1])*k;return b|(fate(z)*(p==(int)C[me_]?1:-1)>0?KICK:0);}
static int copyn(const D*A,const D*B,const D*s,int p){D g=p?-1:1,f[17],h[20],o[10];int i=4+p*4,j=8-p*4;D dx=(s[0]-s[i])*g,dy=s[1]-s[i+1],d=sq(dx*dx+dy*dy);if(!d)d=1;
  f[0]=s[0]*g/300;f[1]=s[1]/150;f[2]=s[2]*g/5;f[3]=s[3]/5;f[4]=s[i]*g/300;f[5]=s[i+1]/150;f[6]=s[i+2]*g/2.5;f[7]=s[i+3]/2.5;f[8]=s[j]*g/300;f[9]=s[j+1]/150;f[10]=s[j+2]*g/2.5;f[11]=s[j+3]/2.5;f[12]=dx/d;f[13]=dy/d;f[14]=MN(2,d/120);f[15]=d<30?1:0;f[16]=1;
  for(int q=0;q<20;q++){D v=0;for(int k=0;k<17;k++)v+=A[q*17+k]*f[k];h[q]=tanhr(v);}int b=0;for(int q=0;q<10;q++){D v=0;for(int k=0;k<20;k++)v+=B[q*20+k]*h[k];o[q]=v;if(q<9&&v>o[b])b=q;}if(p)b=MIRX[b];return b|(o[9]>-0.2006706954621511?KICK:0);}
/* ---- jugadas ---- */
typedef struct{D x,y,f,d,r,n,c,s;int k,then,a,b,o,qn,kd,pad;int q[8];}Plan; static Plan PL[256]; EX(plan) Plan*plan(int i){return PL+i;}
/* fijas: 0 MEET 1 MAN 2 HOLDL 3 HOLDR */
static int meet(const D*s,int p){int i=4+p*4,t;D R=C[pr]+C[br],lim=C[top]-C[br],x=s[0],y=s[1];for(t=2;t<=110;t+=3){D k=KB[t],g=KG[t],r=KV[t]+R-4;x=s[0]+s[2]*k;y=s[1]+s[3]*k;if(r<=0)continue;D u=x-s[i]-s[i+2]*g;if(ab(u)>=r)continue;y=wallq(y,lim);D v=y-s[i+1]-s[i+3]*g;if(u*u+v*v<r*r)break;}if(t>110)y=wall(s[1]+s[3]*KB[110],lim);
  D X=p?C[gx]:-C[gx],dx=x-X,dy=y,l=hyp(dx,dy);if(!l)l=1;return go(s,i,x-dx/l*(R-5),y-dy/l*(R-5),t>20?3:9);}
static int hitp(const D*s,int p,D ax,D ay,D push){int i=4+p*4;D R=C[pr]+C[br],KS=C[ks]*C[bm],d0=hyp(s[0]-s[i],s[1]-s[i+1]),tt=MX(0,MN(40,(d0-R)/2.4)),k=(1-pwb(tt))/(1-C[bd]),bx=s[0]+s[2]*k,by=wall(s[1]+s[3]*k,C[top]-C[br]);
  D ux=ax-bx,uy=ay-by,l=hyp(ux,uy);if(!l)l=1;ux/=l;uy/=l;D c=(s[2]*-uy+s[3]*ux)/KS;c=MX(-.8,MN(.8,c));D q=sq(1-c*c),nx=ux*q+uy*c,ny=uy*q-ux*c,far=hyp(ax-s[0],ay-s[1]);int kick=0;
  if(d0-R<3.9&&(!push||far<push)){D hx=(s[0]-s[i])/d0,hy=(s[1]-s[i+1])/d0,vx=s[2]+hx*KS,vy=s[3]+hy*KS,sp=hyp(vx,vy);if(!sp)sp=1;D miss=ab((ax-s[0])*vy-(ay-s[1])*vx)/sp;if((ax-s[0])*vx+(ay-s[1])*vy>0&&miss<MX(7,far*.045))kick=KICK;}
  D mx=bx-s[i],my=by-s[i+1],dot=mx*nx+my*ny,side=mx*-ny+my*nx,x,y;
  if(dot<R*.6){D sg=side>0?-1:1;x=bx-nx*R*1.35+-ny*sg*R*1.25;y=by-ny*R*1.35+nx*sg*R*1.25;if(dot<-R*.4){x=bx+-ny*sg*R*1.5-nx*6;y=by+nx*sg*R*1.5-ny*6;}}else{D cc=ab(side)>5?R+4:R-9;x=bx-nx*cc;y=by-ny*cc;}
  return go(s,i,x,y,dot<R*.6?7:ab(side)>5?6:1)|kick;}
static int act(const D*s,int p,int id,int t){for(;;){Plan*L=PL+id;D at=p?-C[gx]:C[gx];int i=4+p*4,j=8-p*4;switch(L->k){
  case 0:if(t<L->n)return L->kd;id=L->then;continue;
  case 1:return hitp(s,p,L->x,L->y,0);
  case 2:return hitp(s,p,L->x,L->y,L->r);
  case 3:return meet(s,p);
  case 4:return go(s,i,-at+(s[0]+s[2]*8+at)*L->f,(s[1]+s[3]*8)*(L->f*.9+.06),C[br4]);
  case 15:{int x=fl((t+L->o)/4.);if(x<L->qn)return L->q[x];id=L->then;continue;}
  case 14:{D bx=s[0]+s[2]*5,by=s[1]+s[3]*5,lx=-at-bx,ly=-by*.92,l=hyp(lx,ly);if(!l)l=1;D d=MN(L->d,l-12);return go(s,i,bx+lx/l*d,by+ly/l*d,8);}
  case 11:if(t<L->n)return act(s,p,L->a,t)&15;id=L->b;continue;
  case 12:{D lx=s[0]-s[i],ly=s[1]-s[i+1],ld=hyp(lx,ly),r=(s[2]*lx+s[3]*ly)/(ld?ld:1);return ld>30&&r>2.2?meet(s,p):hitp(s,p,L->x,L->y,0);}
  case 19:{D lim=C[top]-C[br],o0=0,o1=0,tt=12,ax=-at;for(int q=0;q<2;q++){D k=(1-pwb(tt))/(1-C[bd]),x=s[0]+s[2]*k,y=wall(s[1]+s[3]*k,lim);if(x*ax>0&&ab(x)>ab(ax)-8)x=ax>0?ax-8:ax+8;D lx=x-ax,ly=y*.95,l=hyp(lx,ly);if(!l)l=1;k=MN(L->d,l-20);o0=ax+lx/l*k;o1=y*.05+ly/l*k;tt=MN(60,hyp(o0-s[i],o1-s[i+1])/2.5);}return go(s,i,o0,o1,5);}
  case 13:{if(hyp(s[0]-s[i],s[1]-s[i+1])>48)return meet(s,p);if(gap(s,at,j))return hitp(s,p,at,gapy,0);
    if(hyp(s[j]-s[i],s[j+1]-s[i+1])<52){D u=s[j+1]>s[1]?-1:1,w=u*(ab(s[1])>C[top]*.55?(s[1]>0?1:-1)*u:1);return hitp(s,p,s[0]+(p?-1:1)*70,w*C[top],0);}id=p?2:3;continue;}
  case 10:{D ox=s[j]+s[j+2]*6-s[0],oy=s[j+1]+s[j+3]*6-s[1],ol=hyp(ox,oy);if(!ol)ol=1;D f=MX(0,MN(1,(150-ol)/80)),ux=ox/ol*(.45+f*.5)-L->x,uy=oy/ol*(.45+f*.5)-L->y,ul=hyp(ux,uy);if(!ul)ul=1;D rr=C[pr]+C[br]-3;return go(s,i,s[0]+s[2]*4+ux/ul*rr,s[1]+s[3]*4+uy/ul*rr,3);}
  case 7:{D g=p?-1:1,w=s[1]>0?1:-1,R=C[pr]+C[br]+1,hx=s[0]+s[2]*7-L->c*R*g,hy=s[1]+s[3]*7-L->s*R*w;return aim(hx-s[i]-s[i+2]*7+s[2]*2,hy-s[i+1]-s[i+3]*7);}
  case 5:return hyp(s[0]-s[i],s[1]-s[i+1])<75?hitp(s,p,at,s[j+1]>0?-C[gh]*.55:C[gh]*.55,0):meet(s,p);
  case 17:{if(t>=L->n){id=L->then;continue;}if(L->kd>15||hyp(s[0]-s[i],s[1]-s[i+1])>32)return L->kd;return L->kd|(act(s,p,L->then,t)&KICK);}
  case 20:return ace(s,p,3);case 21:now_=t;return feel(s,p,5);case 18:return feel(s,p,2);case 16:return feel(s,p,1);case 8:return copyn(BA,BB,s,p);
  default:if(t>=27){id=1;continue;}return copyn(NA,NB,s,p);}}}
/* ---- cuánto vale ---- */
static D value(const D*s){D e=fate(s);const D*w=C+w0;if(e)return e*(w[7]*100-190);int m=C[me_],i=4+m*4,j=8-m*4;D g=m?-1:1,X=C[gx],bx=s[0]*g,by=s[1],dm=hyp(s[0]+s[2]*8-s[i],s[1]+s[3]*8-s[i+1]),dr=hyp(s[0]+s[2]*8-s[j],s[1]+s[3]*8-s[j+1]),mx=s[i]*g,rx=s[j]*g,v=w[0]*bx/X+w[1]*s[2]*g/6+w[2]*(dr-dm)/100;
  v-=w[3]*MN(1,covr(bx,by,mx,s[i+1],-X)/110)*(1-bx/X)*.5;v+=w[4]*MN(1,covr(bx,by,rx,s[j+1],X)/110)*(1+bx/X)*.5;
  if(dr<34&&dr<dm&&gap(s,-X*g,i))v-=w[11];if(dm<34&&dm<dr&&gap(s,X*g,j))v+=w[11];if(mx>bx)v-=w[5]*MN(1,(mx-bx)/60);v-=w[6]*ab(by)/C[top]*(bx>0?1:-.6);
  if(dm<30&&dr<130){D qx=rx-bx,qy=s[j+1]-by,ql=hyp(qx,qy),cx=mx-bx,cy=s[i+1]-by,c=hyp(cx,cy);if(!ql)ql=1;if(!c)c=1;v+=w[10]*MX(-.3,(qx*cx+qy*cy)/(ql*c));}
  if(C[rf_]&&dm<32&&dr>45&&C[top]-C[br]-ab(by)<20&&(by-s[i+1])*(by>0?1:-1)>12&&mx<bx&&bx>-X*.35&&bx<X*.8)v+=w[9];return v*100;}
static D worth(const D*s){fate(s);if(wallGoal)return -220;if(C[vstar]){runx(4,s,(int)C[me_],dirty);D v=NO[0]>1?1:NO[0]<-1?-1:NO[0];return v*900*C[vstar]+(C[vstar]<1?value(s)*(1-C[vstar]):0);}if(!C[hasnet])return value(s);run(0,s,(int)C[me_]);return tanhr(NO[0])*900*C[vm]+value(s)*(1-C[vm]);}
static inline int bounced(const D*s,D vy,int was){if(pegada)was=0;D R=C[pr]+C[br]+.6,a=s[0]-s[4],b=s[1]-s[5];if(a*a+b*b<R*R)return 0;a=s[0]-s[8];b=s[1]-s[9];if(a*a+b*b<R*R)return 0;return vy*s[3]<0&&ab(vy)>.3&&ab(s[1])>C[top]-C[br]-9?1:was;}
static D ST[16]; EX(state) D*state(void){return IN;} static int dirt; EX(setdirt) void setdirt(int d){dirt=d;}
EX(roll) D roll(int pl,int op,int N){D*s=ST;rdirt=dirt;int m=C[me_],a=0,b=0,d=dirt,mi=4+m*4,oi=8-m*4,slow=(PL[op].k==17?PL[PL[op].then].k:PL[op].k)>=16;D risk=0,own_=0;for(int k=0;k<16;k++)s[k]=IN[k];dirty=0;
  for(int t=0;t<N;t++){if(t%3==0)a=act(s,m,pl,t);if((t%3==1&&(t<30||!slow||t%6==1))||!t)b=act(s,1-m,op,t);
    int ak=a>>4&&t%3!=2,bk=b>>4&&(t%3!=0||(PL[op].k==17&&t<PL[op].n));D vy=s[3];int r=m?stepc(s,b&15,bk,a&15,ak):stepc(s,a&15,ak,b&15,bk);
    if(r){D v=C[hasnet]?900*T996[t]:C[w0+7]*100-t*2;return r-1==m?(d?-150:v):-v;}d=bounced(s,vy,d);rdirt=d;
    if(C[hold]&&t%3==2){D cx=s[0]-s[mi],cy=s[1]-s[mi+1],cd=cx*cx+cy*cy;if(cd<1300){cx=s[0]-s[oi];cy=s[1]-s[oi+1];if(cd<cx*cx+cy*cy)own_+=3;}}
    if(t%9==8&&hyp(s[0]-s[oi],s[1]-s[oi+1])<27&&gap(s,m?C[gx]:-C[gx],mi))risk+=1-t/130.;}
  dirty=d;D v=(C[hasnet]?worth(s)*T996[N]:value(s))-risk*C[w0+12]*100*(1-C[vm])+own_*C[hold];dirty=0;return v;}
EX(actc) int actc(int p,int pl,int t){rdirt=dirt;return act(IN,p,pl,t);} EX(worthc) D worthc(int d){dirty=d;D v=worth(IN);dirty=0;return v;} EX(stepx) int stepx(int a,int b,int c,int d){return stepc(IN,a,b,c,d);}
/* ¿esta X terminaría en un gol de pared? entonces no se tira: en x1 no vale */
EX(dirtyshot) int dirtyshot(int dir){int m=C[me_],i=4+m*4;D y[16];for(int k=0;k<16;k++)y[k]=IN[k];
 for(int q=0;q<2;q++){/* la X queda apretada dos cuadros: puede salir en el primero o en el segundo */D x=y[0]-y[i],w=y[1]-y[i+1],l=sq(x*x+w*w);if(l>0&&l-C[pr]-C[br]<4){D z[16];for(int k=0;k<16;k++)z[k]=y[k];z[2]+=x/l*C[ks]*C[bm];z[3]+=w/l*C[ks]*C[bm];dirty=0;Fr=-12;Ff=.45;Fg=-3;fate(z);int r=wallGoal;Fr=-2;Ff=.95;Fg=3;return r;}if(m)stepc(y,0,0,dir,0);else stepc(y,dir,0,0,0);}return 0;}
/* ---- pensar: levantarla y definir ----
 * Busca teclas para el próximo medio segundo que terminen en un remate al que NADIE llega. El rival
 * se mueve como dice cada una de sus copias (la tecla que tiene apretada y después lo que haría él),
 * y la jugada tiene que servir contra todas. Si no hay ninguna segura, no dice nada y juega la red. */
static unsigned RS2=424242; static inline unsigned r2(void){RS2^=RS2<<13;RS2^=RS2>>17;RS2^=RS2<<5;return RS2;}
static int TK[64],TB_[64],tl,tbl; EX(think_keys) int*think_keys(void){return TB_;}
/* juega `n` teclas (una cada 3 cuadros, soltando la X en el tercero) y dice en qué cuadro patear al arco es gol seguro; -1 si no */
static int sure(const D*from,const int*q,int n,int op,int d0,int*when){D s[16];for(int i=0;i<16;i++)s[i]=from[i];int m=C[me_],i=4+m*4,d=d0,b=0;D R=C[pr]+C[br];
 for(int t=0;t<n*3;t++){if(t%3==0){rdirt=d;b=act(s,1-m,op,t);}
  /* ¿y si le pego ahora? */D x=s[0]-s[i],y=s[1]-s[i+1],l=sq(x*x+y*y);if(t%3==0&&l-R<3.9&&l>0){D z[16];for(int k=0;k<16;k++)z[k]=s[k];z[2]+=x/l*C[ks]*C[bm];z[3]+=y/l*C[ks]*C[bm];D g=m?-1:1;if(z[2]*g>3){dirty=0;Fr=4;Ff=1.02;Fg=9;D f=fate(z);Fr=-2;Ff=.95;Fg=3;if(f>.5){*when=t;return 1;}}}
  int a=q[t/3],ak=a>>4&&t%3!=2,bk=b>>4&&t%3!=2;D vy=s[3];int r=m?stepc(s,b&15,bk,a&15,ak):stepc(s,a&15,ak,b&15,bk);if(r)return 0;d=bounced(s,vy,d);
  /* si se la saca, no sirve */D u=hyp(s[0]-s[8-m*4],s[1]-s[9-m*4])-R;if(u<1&&t>3)return 0;}
 return 0;}
EX(still_on) int still_on(int n,int o1,int o2,int o3){int ops[3]={o1,o2,o3};for(int o=0;o<3;o++){if(ops[o]<0)continue;int w=0;int q[13];for(int i=0;i<13;i++)q[i]=i<n?TK[i]&15|(i<n-1?TK[i]&16:0):0;if(!sure(IN,q,MN(12,n+1),ops[o],dirt,&w))return 0;}return 1;}
EX(ask_keys) int*ask_keys(void){return TK;}
/* devuelve cuántas teclas tiene la jugada (en think_keys), o 0. `ops` copias del rival, `tries` intentos */
EX(ponder) int ponder(int tries,int o1,int o2,int o3){int ops[3]={o1,o2,o3},m=C[me_];D s[16];for(int i=0;i<16;i++)s[i]=IN[i];int best=8;tbl=0;/* más largo que esto nunca sale: el rival ya hizo otra cosa */int base[12];
 {/* la red, para tener de dónde partir */D z[16];for(int i=0;i<16;i++)z[i]=s[i];int d=dirt;for(int t=0;t<36;t++){if(t%3==0){rdirt=d;base[t/3]=act(z,m,252,t);}int a=base[t/3],b=t%3==0?act(z,1-m,ops[0],t):0;static int bb;if(t%3==0)bb=b;D vy=z[3];if(m?stepc(z,bb&15,bb>>4&&t%3!=2,a&15,a>>4&&t%3!=2):stepc(z,a&15,a>>4&&t%3!=2,bb&15,bb>>4&&t%3!=2)){for(int k=t/3+1;k<12;k++)base[k]=0;break;}d=bounced(z,vy,d);}}
 for(int k=0;k<tries;k++){int q[12];for(int i=0;i<12;i++)q[i]=base[i];if(k){if(k<10){for(int i=0;i<12;i++)q[i]=k-1;}else if(k<19){for(int i=0;i<12;i++)q[i]=k-10;q[0]|=KICK;}else{int cuts=1+r2()%3;while(cuts--){int j=r2()%8,len=1+r2()%4,d=r2()%9,x=r2()%3==0?KICK:0;while(len--&&j<12){q[j]=d|x;x=0;j++;}}}}
  int n=MN(12,best),w=0,ok=1,wm=0;for(int o=0;o<3&&ok;o++){if(ops[o]<0)continue;ok=sure(s,q,n,ops[o],dirt,&w);if(w>wm)wm=w;if(o&&w!=wm){/* tiene que ser en el mismo momento */}}
  if(ok&&wm/3<best){best=wm/3;for(int i=0;i<best;i++)TB_[i]=q[i];/* y el remate */TB_[best]=q[MN(11,best)]|KICK;tbl=best+1;if(best==0)break;}}
 return tbl;}
/* ---- inventar ---- */
static unsigned RS=12345; EX(seed) void seed(unsigned x){RS=x?x:1;} static inline D rnd(void){RS^=RS<<13;RS^=RS>>17;RS^=RS<<5;return RS/4294967296.;}
static inline int twist(int a,int b){a&=15;b&=15;if(!a||!b||a==b)return 0;int d=a>b?a-b:b-a;d=MN(d,8-d);return d<2?0:d==2?1:3;}
static D wob(const int*q,int n,int last){D c=twist(last,q[0]);for(int i=1;i<n;i++)c+=twist(q[i-1],q[i])*.6;return c*C[calm];}
#define SEQ 250
static D CV; static int POOL[3][8],np; EX(pool) int*pool(void){return POOL[0];} EX(npool) int npool(void){return np;}
static void tryseq(const int*q,int n){Plan*L=PL+SEQ;L->k=15;L->o=0;L->qn=n;for(int i=0;i<n;i++)L->q[i]=q[i];}
/* contra quién se prueba cada idea: hasta 5 maneras de jugar, con su peso. Vale el promedio y también la peor. */
static int OPS[5],nops; static D OW[5]; EX(rivals) int*rivals(int n){nops=n;return OPS;} EX(rivalw) D*rivalw(void){return OW;}
/* si ya con las primeras no puede ganarle a `need`, no sigue gastando */
static D score(int pl,int N,D need){D a=0,lo=1e9,left=1;for(int i=0;i<nops;i++){D v=roll(pl,OPS[i],N);a+=v*OW[i];left-=OW[i];if(v<lo)lo=v;if(i<nops-1&&(a+left*920)*.75+lo*.25<=need)return -1e9;}return a*.75+lo*.25;}
EX(judge) D judge(int pl,int N){return score(pl,N,-1e18);}
/* arranca: la secuencia está en PL[SEQ].q y su cola en .then */
EX(climb0) D climb0(int last,int N){np=0;CV=score(SEQ,N,-1e18)-wob(PL[SEQ].q,PL[SEQ].qn,last);return CV;}
EX(climb) int climb(int tries,int last,int N){int n=PL[SEQ].qn,base[8],c[8],ok=0;for(int i=0;i<n;i++)base[i]=PL[SEQ].q[i];
  while(tries--){for(int i=0;i<n;i++)c[i]=base[i];int cuts=1+(int)(rnd()*2);while(cuts--){int j=rnd()*n,len=1+(int)(rnd()*3);D kd=rnd();int d=kd<.45?((c[j]&15)?((c[j]&15)-1+(rnd()<.5?1:7))%8+1:1+(int)(rnd()*8)):kd<.9?(int)(rnd()*9):0,x=rnd()<.3?KICK:0;while(len--&&j<n){c[j]=d|x;x=0;j++;}}
    tryseq(c,n);D w=wob(c,n,last),v=score(SEQ,N,CV+w)-w;if(v>CV){CV=v;ok++;for(int i=0;i<n;i++)base[i]=c[i];if(np<3)np++;for(int q=np-1;q>0;q--)for(int i=0;i<8;i++)POOL[q][i]=POOL[q-1][i];for(int i=0;i<n;i++)POOL[0][i]=c[i];}}
  tryseq(base,n);return ok;}
