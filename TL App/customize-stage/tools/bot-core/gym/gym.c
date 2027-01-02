/* Gimnasio: PPO contra sí mismo, con una liga de versiones viejas, bots de manual y la red de personas. */
#define _GNU_SOURCE
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#define TLS __thread
#include "core_n.c"
static inline D*inp(void){return IN;}
typedef float f;
static inline int NANQ(f x){union{f a;unsigned b;}u={x};return (u.b&0x7fffffff)>0x7f800000;}
#define IN 40
#ifndef H1
#define H1 128
#define H2 64
#endif
#define OA 10
typedef struct{f a[IN*H1],b[H1],c[H1*H2],d[H2],e[H2*OA],g[OA];}Mlp; /* columnas: peso[i*H+j] */
#define NP (sizeof(Mlp)/sizeof(f))
typedef struct{unsigned x;}Rg; static inline f ru(Rg*r){r->x^=r->x<<13;r->x^=r->x>>17;r->x^=r->x<<5;return (r->x>>8)*(1.f/16777216.f);}
static inline f LG(f x){return logf(x>1e-7f?x:1e-7f);}static inline f LS(f z){return -logf(1+expf(-z));}
static f gs(Rg*r){f u=ru(r)+1e-9f,v=ru(r);return sqrtf(-2*logf(u))*cosf(6.2831853f*v);}
static void init(Mlp*m,Rg*r,f last){for(int i=0;i<IN*H1;i++)m->a[i]=gs(r)*1.0f/sqrtf(IN);for(int i=0;i<H1*H2;i++)m->c[i]=gs(r)*1.0f/sqrtf(H1);for(int i=0;i<H2*OA;i++)m->e[i]=gs(r)*last/sqrtf(H2);memset(m->b,0,sizeof m->b);memset(m->d,0,sizeof m->d);memset(m->g,0,sizeof m->g);}
static inline f tf(f x){x=x>4.97f?4.97f:x<-4.97f?-4.97f:x;f q=x*x;return x*(135135.f+q*(17325.f+q*(378.f+q)))/(135135.f+q*(62370.f+q*(3150.f+q*28.f)));}
static void fwd(const Mlp*restrict m,const f*restrict x,f*restrict h,f*restrict g,f*restrict o){for(int j=0;j<H1;j++)h[j]=m->b[j];for(int i=0;i<IN;i++){f v=x[i];if(v==0)continue;const f*w=m->a+i*H1;for(int j=0;j<H1;j++)h[j]+=v*w[j];}for(int j=0;j<H1;j++)h[j]=tf(h[j]);
 for(int j=0;j<H2;j++)g[j]=m->d[j];for(int i=0;i<H1;i++){f v=h[i];const f*w=m->c+i*H2;for(int j=0;j<H2;j++)g[j]+=v*w[j];}for(int j=0;j<H2;j++)g[j]=tf(g[j]);for(int j=0;j<OA;j++)o[j]=m->g[j];for(int i=0;i<H2;i++){f v=g[i];const f*w=m->e+i*OA;for(int j=0;j<OA;j++)o[j]+=v*w[j];}}
static void bwd(const Mlp*restrict m,Mlp*restrict G,const f*restrict x,const f*restrict h,const f*restrict g,const f*restrict dO){f dg[H2],dh[H1];for(int i=0;i<H2;i++){f v=0;const f*w=m->e+i*OA;f*u=G->e+i*OA;f gi=g[i];for(int j=0;j<OA;j++){v+=w[j]*dO[j];u[j]+=gi*dO[j];}dg[i]=v*(1-gi*gi);}for(int j=0;j<OA;j++)G->g[j]+=dO[j];
 for(int i=0;i<H1;i++){f v=0;const f*w=m->c+i*H2;f*u=G->c+i*H2;f hi=h[i];for(int j=0;j<H2;j++){v+=w[j]*dg[j];u[j]+=hi*dg[j];}dh[i]=v*(1-hi*hi);}for(int j=0;j<H2;j++)G->d[j]+=dg[j];
 for(int i=0;i<IN;i++){f v=x[i];if(v==0)continue;f*u=G->a+i*H1;for(int j=0;j<H1;j++)u[j]+=v*dh[j];}for(int j=0;j<H1;j++)G->b[j]+=dh[j];}
/* ---- lo que ve ---- */
#define OBSF
/* ---- mundo ---- */
#include "rival.h"
#ifndef NE
#define NE 1024
#define TT 64
#endif
#ifndef MB
#define MB 8192
#endif
#define HMAX 64
#define HIST 16
typedef struct{D s[16];D hist[HIST][16];int hp;int t,len,dirt,lastk[2];int dly[2];int kind;/*0 espejo, 1 liga, 2 manual, 3 persona*/int opp,side;Rg r;int plan;Plan pn;int ta,tt_,tid,wm;int who,when;int ult[2],prem[2],peg[2],can_;}Env;
typedef struct{f x[IN],xv[IN];signed char d,k;f lp,v,ret,adv,rew;char end,can;}Smp;
static int NT_=2;static Env*E;static Smp*B; /* B[env*2+agente][t] */ static f*LV;
static Mlp A,Cr,VOS,*POOL_;static int hayvos;static int*HN,nhn;static int npool,poolTot;static double pw[64],pl[64];
static f rega=.035f,hueK=1,styK=1,bcw=.0f;static f wallP=.05f;static volatile double annShape=1,entC=.01;
#define SM(e,p,t) (B+(((e)*2+(p))*TT+(t)))
static f ESQ[8*8000];static int nesq;
static f*HU;static int nhu,*GO,ngo;
static void reset(Env*e){Rg*r=&e->r;memset(e->s,0,sizeof e->s);e->t=0;e->dirt=0;e->who=-1;e->ult[0]=e->ult[1]=0;e->prem[0]=e->prem[1]=-9;e->peg[0]=e->peg[1]=0;e->lastk[0]=e->lastk[1]=0;D*s=e->s;f u=ru(r);
 if(u<.35){s[4]=-180+(ru(r)-.5)*120;s[8]=180+(ru(r)-.5)*120;s[5]=(ru(r)-.5)*120;s[9]=(ru(r)-.5)*120;}
 else{s[0]=(ru(r)-.5)*700;s[1]=(ru(r)-.5)*310;s[2]=(ru(r)-.5)*9;s[3]=(ru(r)-.5)*9;for(int i=4;i<12;i+=4){int near=ru(r)<.45;s[i]=near?s[0]+(ru(r)-.5)*110:(ru(r)-.5)*760;s[i+1]=near?s[1]+(ru(r)-.5)*110:(ru(r)-.5)*310;if(s[i+1]>150)s[i+1]=150;if(s[i+1]<-150)s[i+1]=-150;s[i+2]=(ru(r)-.5)*4;s[i+3]=(ru(r)-.5)*4;}
  if(ru(r)<.25){/* en su esquina, con el rival encima */int me=ru(r)<.5?4:8,he=12-me;D g=me==4?1:-1,h=ru(r)<.5?1:-1;s[0]=-g*(C[gx]-15-ru(r)*70);s[1]=h*(C[top]-12-ru(r)*55);s[2]=(ru(r)-.5)*2;s[3]=(ru(r)-.5)*2;if(nesq&&ru(r)<.7){/* tal cual estaba Miclo esquineando */f*q=ESQ+8*(int)(ru(r)*nesq);s[0]=g*q[0];s[1]=h*q[1];s[2]=g*q[2];s[3]=h*q[3];s[me]=g*q[4];s[me+1]=h*q[5];}else{D an=ru(r)*6.283;s[me]=s[0]+cos(an)*28;s[me+1]=s[1]+sin(an)*28;}D d=45+ru(r)*70;s[he]=s[0]+g*d*.8;s[he+1]=s[1]-h*d*.6;for(int i=6;i<12;i+=4)s[i]=s[i+1]=0;if(s[me+1]>155)s[me+1]=155;if(s[me+1]<-155)s[me+1]=-155;if(ab(s[me])>C[gx]-15)s[me]=-g*(C[gx]-15);}
  else if(ru(r)<.25){/* pegada a la pared con uno encima: de ahí salen los rifles */D h=ru(r)<.5?1:-1;s[1]=h*(C[top]-C[br]-ru(r)*6);s[2]=s[3]=0;int i=ru(r)<.5?4:8;D an=(30+ru(r)*110)*.0174533;s[i]=s[0]-cos(an)*(C[br]+C[pr]+1);s[i+1]=s[1]-h*sin(an)*(C[br]+C[pr]+1);s[i+2]=s[i+3]=0;}}
 if(nhu&&ru(r)<.5){/* una situación de partido de verdad, espejada al azar y con los papeles cambiados la mitad de las veces */f*q=HU+24*(ngo&&ru(r)<.45?GO[(int)(ru(r)*ngo)]:(int)(ru(r)*nhu));int fx=ru(r)<.5,fy=ru(r)<.5;for(int i=0;i<4;i++){D m=(i&1?fy:fx)?-1:1;s[i]=q[i]*m;s[(fx?8:4)+i]=q[4+i]*m;s[(fx?4:8)+i]=q[8+i]*m;}u=0;}
 if(u>=.35&&ru(r)<.16){/* de arquero: un tiro que ya va al arco, derecho o de rebote; el que patea queda atrás de la pelota */D z[16]={0};for(int q=0;q<60;q++){D x=(ru(r)-.5)*560,g=ru(r)<.5?1:-1,sp=7+ru(r)*4,an=(ru(r)-.5)*2.6;z[0]=x;z[1]=(ru(r)-.5)*300;z[2]=g*sp*cos(an);z[3]=sp*sin(an);z[4]=z[8]=-g*360;z[5]=150;z[9]=-150;dirty=0;if(ab(z[2])<2)continue;if(fate(z)==0)continue;memcpy(s,z,32);int k=g>0?4:8,d=12-k;s[k]=x-z[2]/sp*24;s[k+1]=z[1]-z[3]/sp*24;s[d]=g*(40+ru(r)*320);s[d+1]=(ru(r)-.5)*220;for(int i=6;i<12;i+=4)s[i]=(ru(r)-.5)*3,s[i+1]=(ru(r)-.5)*3;if(s[k+1]>150)s[k+1]=150;if(s[k+1]<-150)s[k+1]=-150;break;}}
 for(int i=0;i<HIST;i++)memcpy(e->hist[i],s,sizeof e->s);
 e->side=ru(r)<.5; f q=ru(r); e->kind=q<.42?0:q<.64?1:q<.68?2:q<.82?(hayvos?3:2):4;e->can_=ru(r)<.5;e->tt_=0;e->tid=-1;e->wm=ru(r)<.5;
 if(e->kind==1){/* más contra los que más le cuestan */double tot=0,w[64];for(int i=0;i<npool;i++){double l=(pl[i]+1)/(pw[i]+pl[i]+2);w[i]=l*l+.02;tot+=w[i];}double z=ru(r)*tot;int i=0;while(i<npool-1&&(z-=w[i])>0)i++;e->opp=i;}
 e->plan=ru(r)<.5?4:1;
 for(int p=0;p<2;p++)e->dly[p]=ru(r)<.5?0:(int)(ru(r)*11); if(e->kind>=2){e->dly[1-e->side]=e->kind==3?4+(int)(ru(r)*6):e->kind==4&&ru(r)<.4?0:(int)(ru(r)*9);if(ru(r)<.9)e->dly[e->side]=0;}}
static void seen(Env*e,int p,D*z){const D*h=e->hist[(e->hp-e->dly[p]+HIST*4)%HIST];memcpy(z,e->s,sizeof e->s);if(!e->dly[p])return;int o=8-p*4;for(int i=0;i<4;i++){z[i]=h[i];z[o+i]=h[o+i];}}
static inline D phi(const D*s){/* para red: rojo */D db1=hyp(s[0]-s[4],s[1]-s[5]),db2=hyp(s[0]-s[8],s[1]-s[9]);return .15*s[0]/C[gx]+.25*(MN(db2,300)-MN(db1,300))/300+.06*((db1<32)-(db2<32));}
/* lo que vale abrir el hueco: el que la tiene suma por tiro libre; el que marca pierde por dejarlo y por quedar pasado */
static inline D hueco(const D*s){D a=hyp(s[0]-s[4],s[1]-s[5])-21.25,b=hyp(s[0]-s[8],s[1]-s[9])-21.25;if(a<b&&a<30){D v=.16*gapm(s,C[gx],8);if(s[8]<s[0]-8)v+=.11;return v;}if(b<a&&b<30){D v=.16*gapm(s,-C[gx],4);if(s[4]>s[0]+8)v+=.11;return -v;}return 0;}
typedef struct{int id;Rg r;double goals[5][2];double dec,ent,kl,vl,sw;double pg;double wall;long kicks,pos;Mlp Ga,Gc;}Th; static Th TH[HMAX];
#define GAM .994f
#define LAM .95f
static int pick(Rg*r,const f*o,f*lp,int greedy,int can,int*kick){f p[9],m=o[0],t=0;for(int j=1;j<9;j++)if(o[j]>m)m=o[j];for(int j=0;j<9;j++)t+=p[j]=expf(o[j]-m);int d=0;if(greedy){for(int j=1;j<9;j++)if(p[j]>p[d])d=j;}else{f u=ru(r)*t;while(d<8&&(u-=p[d])>0)d++;}f z9=o[9]>9?9:o[9]<-9?-9:o[9],pk=1/(1+expf(-z9));int k=can?(greedy?pk>.5f:ru(r)<pk):0;*kick=k;*lp=LG(p[d]/t)+(can?LS(k?z9:-z9):0);return d;}
/* avanza 3 cuadros; devuelve gol (1 rojo 2 azul) y si fue de pared */
static int adv3(Env*e,int a0,int k0,int a1,int k1,int*wallg){int res=0;for(int q=0;q<3&&!res;q++){D vy=e->s[3];int dt=e->dirt;D c0=hyp(e->s[0]-e->s[4],e->s[1]-e->s[5]),c1=hyp(e->s[0]-e->s[8],e->s[1]-e->s[9]);int h0=k0&&q<2&&c0<25.25&&!(e->s[12]&&!e->s[13]),h1=k1&&q<2&&c1<25.25&&!(e->s[14]&&!e->s[15]);res=stepc(e->s,a0,k0&&q<2,a1,k1&&q<2);if(h0)e->peg[0]=1;if(h1)e->peg[1]=1;if(res){*wallg=dt;break;}e->dirt=bounced(e->s,vy,e->dirt);e->hp=(e->hp+1)%HIST;memcpy(e->hist[e->hp],e->s,sizeof e->s);}e->t++;return res;}
static int netact(const Mlp*m,Env*e,int p,int greedy,void*S);
static void canon(Env*e,int p){/* un rifle perfecto desde donde esté: enseña a ubicarse */D*s=e->s;int i=4+p*4;if(!e->can_||ru(&e->r)>.025||hyp(s[0]-s[i],s[1]-s[i+1])-21.25>4)return;D gx_=p?-C[gx]:C[gx],ty;{D best=-1;ty=0;for(int k=-1;k<=1;k++){D y=k*C[gh]*.68,dx_=gx_-s[0],dy_=y-s[1],L=hyp(dx_,dy_),px=s[8-p*4]-s[0],py=s[9-p*4]-s[1],t=(px*dx_+py*dy_)/L,c=t<0?200:ab(px*dy_-py*dx_)/L+ru(&e->r)*8;if(c>best){best=c;ty=y+(ru(&e->r)-.5)*16;}}}D dx=gx_-s[0],dy=ty-s[1],l=hyp(dx,dy),v=8.3+ru(&e->r)*2.2;s[2]=dx/l*v;s[3]=dy/l*v;e->dirt=0;}
static int scripted(Env*e,int p){if(e->kind>=2)canon(e,p);if(e->kind==3&&hayvos)return netact(&VOS,e,p,0,0);D z[16];seen(e,p,z);z[12]=z[13]=z[14]=z[15]=0;dirty=e->dirt;if(e->kind==4){if(e->tt_--<=0){e->tt_=2;int k=thinker(z,p,e->dirt,e->plan,e->wm,e->tid,&e->r,&e->tid);e->pn=PL[e->tid];return k;}
  /* sigue con la jugada elegida, mirando la cancha */D y[16]={0};if(p)memcpy(y,z,96);else for(int i=0;i<4;i++){D q=i&1?1:-1;y[i]=z[i]*q;y[4+i]=z[8+i]*q;y[8+i]=z[4+i]*q;}PL[200]=e->pn;int k=act(y,1,200,0),d=k&15;dirty=0;return (p?d:MIRX[d])|(k&16);}if(ru(&e->r)<.04)return (int)(ru(&e->r)*9);int a=e->kind==3?feel(z,p,2):act(z,p,e->plan,0);dirty=0;return a;}
static int netact(const Mlp*m,Env*e,int p,int greedy,void*S_){Smp*S=S_;D z[16];seen(e,p,z);int fl;f x[IN],h[H1],g[H2],o[OA],lp;fl=eyes(z,p,e->dirt,e->dly[p],e->dly[1-p],x);fwd(m,x,h,g,o);int can=x[18]>0,k;int d=pick(&e->r,o,&lp,greedy,can,&k);if(S){memcpy(S->x,x,sizeof x);S->d=d;S->k=k;S->lp=lp;S->can=can;eyes(e->s,p,e->dirt,e->dly[p],e->dly[1-p],S->xv);fwd(&Cr,S->xv,h,g,o);S->v=o[0];}return unfold(d,fl)|(k?16:0);}
static void*rollout(void*q){Th*T=q;plinit();int n0=(long)NE*T->id/NT_,n1=(long)NE*(T->id+1)/NT_;memset(T->goals,0,sizeof T->goals);T->dec=T->wall=0;T->kicks=T->pos=0;for(int i=n0;i<n1;i++){Env*e=E+i;
 for(int t=0;t<TT;t++){int a[2];for(int p=0;p<2;p++){int learner=e->kind==0||p==e->side;if(learner){a[p]=netact(&A,e,p,0,SM(i,p,t));T->dec++;}else{if(e->kind==1)canon(e,p);a[p]=e->kind==1?netact(POOL_+e->opp,e,p,0,0):scripted(e,p);SM(i,p,t)->adv=NAN;}}
  D f0=phi(e->s),g0=hueco(e->s);D a0g=gapm(e->s,C[gx],8),a1g=gapm(e->s,-C[gx],4);int wg=0;int r=adv3(e,a[0]&15,a[0]>>4,a[1]&15,a[1]>>4,&wg);D f1=r?0:phi(e->s),g1=r?0:hueco(e->s);f rw=0;if(r)rw=(r==1?1:-1)*(wg?-wallP:1.f);f sh=annShape*(GAM*f1-f0)+hueK*(GAM*g1-g0);int over=r!=0||e->t>=1100;
  /* esquinear: con la pelota y el rival encima, cada X cortita que vuelve al pie suma; tenerla suma sólo si la viene tocando; taparla quieto resta */
  f sty=0;if(!r){D*s=e->s;D d0=hyp(s[0]-s[4],s[1]-s[5])-21.25,d1=hyp(s[0]-s[8],s[1]-s[9])-21.25;int cer=hyp(s[4]-s[8],s[5]-s[9])<140;
   for(int p=0;p<2;p++){D d=p?d1:d0,o=p?d0:d1;f g=p?-1:1;e->ult[p]++;if(e->peg[p]){e->ult[p]=0;{D vx=s[2]*(p?-1:1);if(vx>3){D y=s[1]+s[3]/vx*(C[gx]-s[0]*(p?-1:1));if(ab(y)<C[gh]&&(p?a1g:a0g)<.12)sty-=g*.03f;}}if(cer&&e->who!=p){e->who=p;e->when=e->t;}e->peg[p]=0;}
    if(e->who==p){if(o<2){e->who=-1;if(e->t-e->when<32)sty-=g*rega;/* se la regaló */}else if(e->t-e->when>=3&&d<2.5){if(e->t-e->when<=45&&e->t-e->prem[p]>=7){sty+=g*styK*.014f;e->prem[p]=e->t;T->kicks++;}e->who=-1;}else if(e->t-e->when>45)e->who=-1;}
    if(d<14&&d<o&&cer){if(e->ult[p]<22)sty+=g*styK*.0007f;else if(d<4)sty-=g*styK*.0012f;T->pos++;}}}
  for(int p=0;p<2;p++){Smp*S=SM(i,p,t);int learner=e->kind==0||p==e->side;S->can=learner?S->can:0;if(!learner){S->lp=NAN;continue;}int tw=twist(a[p],e->lastk[p]);f c=((a[p]&15)!=(e->lastk[p]&15)?-.0005f:0)+(tw>=3?-.0015f:tw?-.0006f:0);S->rew=wg?-(r-1==p?.35f:.15f)+(p?-1:1)*sh+c:(p?-1:1)*(rw+sh+sty)+c;S->end=r?1:over?2:0;if(!r&&ab(e->s[2])+ab(e->s[3])<.15f)S->rew-=.003f;e->lastk[p]=a[p];
   if(over&&!r){f h[H1],g[H2],o[OA],x[IN];eyes(e->s,p,e->dirt,e->dly[p],e->dly[1-p],x);fwd(&Cr,x,h,g,o);S->rew+=GAM*o[0];}}
  if(r&&e->kind){int w=(r-1==e->side)!=wg;T->goals[e->kind][w?0:1]++;if(e->kind==1){if(w)pw[e->opp]++;else pl[e->opp]++;}}if(r&&wg)T->wall++;if(r&&!e->kind)T->goals[0][0]++;if(over)reset(e);}
 for(int p=0;p<2;p++){int learner=e->kind==0||p==e->side;f nv=0;if(NANQ(SM(i,p,TT-1)->lp))nv=0;else{f h[H1],g[H2],o[OA],x[IN];eyes(e->s,p,e->dirt,e->dly[p],e->dly[1-p],x);fwd(&Cr,x,h,g,o);nv=o[0];}(void)learner;f ad=0;for(int t=TT-1;t>=0;t--){Smp*S=SM(i,p,t);if(NANQ(S->lp)){ad=0;nv=0;continue;}f nx=S->end?0:nv;f dl=S->rew+GAM*nx-S->v;ad=dl+(S->end?0:GAM*LAM*ad);S->adv=ad;S->ret=ad+S->v;nv=S->v;}}}
 return 0;}
static int*ORD;static int nord,mb0,mb1;static f amean,astd;static int onlyV;
static void hobs(const f*u,int dly,f*x,int*d){D z[16]={0};for(int i=0;i<12;i++)z[i]=u[i];if(dly){for(int i=0;i<4;i++){z[i]=u[12+i];z[8+i]=u[16+i];}}eyes(z,0,0,dly,0,x);*d=(int)u[20];if(z[1]<0)*d=MIRY[*d];}
static void bcone(const Mlp*m,Mlp*G_,const f*u,int dly,f w,double*ok,double*ce){f x[IN],h[H1],g[H2],o[OA],dO[OA];int d;hobs(u,dly,x,&d);fwd(m,x,h,g,o);f p[9],mm=o[0],t=0;for(int j=1;j<9;j++)if(o[j]>mm)mm=o[j];int b=0;for(int j=0;j<9;j++){t+=p[j]=expf(o[j]-mm);if(o[j]>o[b])b=j;}for(int j=0;j<9;j++)dO[j]=w*(p[j]/t-(j==d));f z9=o[9]>9?9:o[9]<-9?-9:o[9],pk=1/(1+expf(-z9));int can=u[22]>0;f kw=u[21]>0?3.f:1.f;dO[9]=can?w*kw*(pk-(u[21]>0)):0;if(ok)*ok+=b==d;if(ce)*ce+=-LG(p[d]/t);if(G_)bwd(m,G_,x,h,g,dO);}
static void*grad(void*q){Th*T=q;memset(&T->Ga,0,sizeof(Mlp));memset(&T->Gc,0,sizeof(Mlp));if(bcw>0&&nhn)for(int i=0;i<192/NT_;i++)bcone(&A,&T->Ga,HU+24*HN[(int)(ru(&T->r)*nhn)],0,bcw/192,0,0);int n=mb1-mb0,a=mb0+(long)n*T->id/NT_,b=mb0+(long)n*(T->id+1)/NT_;f iv=1.f/n;for(int z=a;z<b;z++){Smp*S=B+ORD[z];f h[H1],g[H2],o[OA],dO[OA];
  fwd(&A,S->x,h,g,o);f p[9],m=o[0],t=0;for(int j=1;j<9;j++)if(o[j]>m)m=o[j];for(int j=0;j<9;j++)t+=p[j]=expf(o[j]-m);f H=0;for(int j=0;j<9;j++){p[j]/=t;H-=p[j]*LG(p[j]);}f z9=o[9]>9?9:o[9]<-9?-9:o[9],pk=1/(1+expf(-z9));f lp=LG(p[S->d])+(S->can?LS(S->k?z9:-z9):0);f lr=lp-S->lp;if(lr>5)lr=5;f ra=expf(lr),ad=(S->adv-amean)/astd;f u=ra*ad,c=(ra<.8f?.8f:ra>1.2f?1.2f:ra)*ad;f gl=u<=c?ra*ad:0; /* dL/dlogp */
  for(int j=0;j<9;j++)dO[j]=-gl*((j==S->d)-p[j])+entC*p[j]*(LG(p[j])+H);dO[9]=S->can?-gl*((S->k?1:0)-pk)+entC*pk*(1-pk)*z9:0;for(int j=0;j<OA;j++)dO[j]*=iv;bwd(&A,&T->Ga,S->x,h,g,dO);T->ent+=H;T->kl+=(ra-1)-lr;T->sw++;
  fwd(&Cr,S->xv,h,g,o);f dv=o[0]-S->ret;T->vl+=dv*dv;memset(dO,0,sizeof dO);dO[0]=dv*iv;bwd(&Cr,&T->Gc,S->xv,h,g,dO);}return 0;}
static void par(void*(*fn)(void*)){pthread_t h[HMAX];for(int i=1;i<NT_;i++)pthread_create(h+i,0,fn,TH+i);fn(TH);for(int i=1;i<NT_;i++)pthread_join(h[i],0);}
static f*ma,*va,*mc,*vc;static long stp;
static void adam(Mlp*P,Mlp*g0,f*m,f*v,f lr,f mx){f*p=(f*)P,*g=(f*)g0;double n=0;for(size_t i=0;i<NP;i++)n+=g[i]*g[i];n=sqrt(n);if(!(n<1e6)){fprintf(stderr,"grad raro\n");return;}f sc=n>mx?mx/n:1;f b1=1-powf(.9f,stp),b2=1-powf(.999f,stp);for(size_t i=0;i<NP;i++){f q=g[i]*sc;m[i]=.9f*m[i]+.1f*q;v[i]=.999f*v[i]+.001f*q*q;p[i]-=lr*(m[i]/b1)/(sqrtf(v[i]/b2)+1e-5f);}}
static void load(void){FILE*q=fopen("mundo.bin","rb");int n[4];
#define RD(p,s) if(fread(p,1,s,q)!=(size_t)(s))exit(9)
 RD(C,512);for(int k=0;k<2;k++){RD(n,16);nP[k]=n[0];nS[k]=n[1];nV[k]=n[2];nQ[k]=n[3];RD(P[k],16*32);RD(S[k],96*152);RD(V[k],96*24);RD(Q[k],16*40);RD(NEAR[k],2400);}RD(n,4);nG=n[0];RD(G,128);for(int i=0;i<3;i++){RD(n,16);NT[i].ni=n[0];NT[i].n=n[1];NT[i].k=n[2];NT[i].q=n[3];RD(NT[i].A,128*40*4);RD(NT[i].B,512);RD(NT[i].c,64*128*4);RD(NT[i].d,256);RD(NT[i].E,12*64*4);RD(NT[i].f,48);}RD(NA,340*8);RD(NB,1600);RD(BA,340*8);RD(BB,1600);fclose(q);ready();
 PL[0].k=3;PL[1].k=5;PL[2].k=10;PL[2].x=-.9;PL[3].k=10;PL[3].x=.9;PL[4].k=13;}
/* partido de prueba contra un tipo de rival: goles a favor y en contra. `who`: 2 manual/aguanta, 3 persona */
static double EV[5][2];static int evk,evn;static void*evalt(void*q){Th*T=q;plinit();Env*e=malloc(sizeof(Env));memset(e,0,sizeof*e);e->r.x=777+T->id*99+stp;double w=0,l=0;for(int g=0;g<evn/NT_;g++){do reset(e);while(0);e->kind=evk>=2?evk:1;e->plan=evk==2?4:1;e->side=g&1;e->dly[e->side]=0;e->dly[1-e->side]=evk==3?8:evk==1?0:evk==4?6:4;memset(e->s,0,sizeof e->s);e->s[4]=-180;e->s[8]=180;e->s[5]=(ru(&e->r)-.5)*40;e->s[9]=(ru(&e->r)-.5)*40;for(int i=0;i<HIST;i++)memcpy(e->hist[i],e->s,sizeof e->s);e->opp=0;
  for(int t=0;t<1200;t++){int a[2],wg=0;for(int p=0;p<2;p++)a[p]=p==e->side?netact(&A,e,p,1,0):evk==1?netact(POOL_,e,p,1,0):scripted(e,p);int r=adv3(e,a[0]&15,a[0]>>4,a[1]&15,a[1]>>4,&wg);if(r){if(!wg||evk==4&&r-1!=e->side){if(r-1==e->side)w++;else l++;}break;}}}T->goals[0][0]=w;T->goals[0][1]=l;free(e);return 0;}
static void evalk(int k,int n){evk=k;evn=n;par(evalt);EV[k][0]=EV[k][1]=0;for(int i=0;i<NT_;i++){EV[k][0]+=TH[i].goals[0][0];EV[k][1]+=TH[i].goals[0][1];}}
/* lee una red aunque sea más angosta: las neuronas nuevas arrancan sin opinar, así juega igual que antes y de ahí aprende */
static int leer(const char*name,Mlp*a,Mlp*c,int todo,Rg*r){FILE*q=fopen(name,"rb");if(!q)return 0;fseek(q,0,SEEK_END);long z=ftell(q);fseek(q,0,SEEK_SET);long w=sizeof(Mlp);if(z==6*w+8){RD(a,w);if(c)RD(c,w);if(todo&&c){RD(ma,w);RD(va,w);RD(mc,w);RD(vc,w);RD(&stp,8);}fclose(q);return 1;}
 int P1=128,P2=64;long v=4L*(IN*P1+P1+P1*P2+P2+P2*OA+OA);if(z!=6*v+8){fclose(q);return 0;}f*b=malloc(v);for(int k=0;k<(c?2:1);k++){Mlp*m=k?c:a;RD(b,v);init(m,r,0);f*p=b;for(int i=0;i<IN*H1;i++)m->a[i]*=.5f;for(int i=0;i<IN;i++)for(int j=0;j<P1;j++)m->a[i*H1+j]=*p++;for(int j=0;j<P1;j++)m->b[j]=*p++;for(int i=0;i<H1;i++)for(int j=0;j<H2;j++)if(i>=P1&&j<P2)m->c[i*H2+j]=0;else m->c[i*H2+j]*=.5f;for(int i=0;i<P1;i++)for(int j=0;j<P2;j++)m->c[i*H2+j]=*p++;for(int j=0;j<P2;j++)m->d[j]=*p++;for(int i=0;i<H2*OA;i++)m->e[i]=0;for(int i=0;i<P2;i++)for(int j=0;j<OA;j++)m->e[i*OA+j]=*p++;for(int j=0;j<OA;j++)m->g[j]=*p++;}free(b);fclose(q);return 2;}
static void save(const char*n){char z[200];snprintf(z,200,"%s.tmp",n);FILE*q=fopen(z,"wb");fwrite(&A,sizeof A,1,q);fwrite(&Cr,sizeof Cr,1,q);fwrite(ma,4,NP,q);fwrite(va,4,NP,q);fwrite(mc,4,NP,q);fwrite(vc,4,NP,q);fwrite(&stp,8,1,q);fclose(q);remove(n);rename(z,n);}
int main(int ac,char**av){{FILE*q=fopen("esq.bin","rb");if(q){nesq=fread(ESQ,32,8000,q);fclose(q);}}const char*name=av[1];double mins=atof(av[2]);double shapeM=ac>3?atof(av[3]):60;/* millones de decisiones hasta quitar la ayuda */const char*from=ac>4?av[4]:"";double lr0=ac>5?atof(av[5]):3e-4;double ent0=ac>6?atof(av[6]):.01;load();if(getenv("HILOS"))NT_=MX(1,MN(HMAX,atoi(getenv("HILOS"))));
 E=malloc(sizeof(Env)*NE);memset(E,0,sizeof(Env)*NE);B=malloc(sizeof(Smp)*NE*2*TT);memset(B,0,sizeof(Smp)*NE*2*TT);ORD=malloc(4*NE*2*TT);POOL_=malloc(sizeof(Mlp)*40);ma=calloc(NP,4);va=calloc(NP,4);mc=calloc(NP,4);vc=calloc(NP,4);
 Rg r={12345u^(unsigned)time(0)};init(&A,&r,.05f);init(&Cr,&r,.1f);if(*from&&*from!='-'&&!leer(from,&A,&Cr,1,&r)){printf("no pude leer %s\n",from);return 1;}
 {FILE*q=fopen("humano.bin","rb");HU=malloc(24*4*200000);nhu=fread(HU,96,200000,q);fclose(q);HN=malloc(4*nhu);GO=malloc(4*nhu);for(int i=0;i<nhu;i++)if(HU[24*i+23]>1.5)GO[ngo++]=i;printf("antes de tus goles: %d\n",ngo);for(int i=0;i<nhu;i++){f*q=HU+24*i;D a=hyp(q[0]-q[4],q[1]-q[5]),b=hyp(q[0]-q[8],q[1]-q[9]);if(a<48&&a<b)HN[nhn++]=i;}}
 if(!strcmp(av[1],"escuela")){/* red que te copia: lo que hacés con lo que veías hace 8 cuadros */double ok=0,ce=0;int nt=nhu*9/10;Mlp*G0=malloc(sizeof(Mlp));for(int ep=0;ep<atoi(av[2]);ep++){ok=ce=0;f lr=2e-3f*(1-.9f*ep/atoi(av[2]));for(int b=0;b<nt/256;b++){memset(G0,0,sizeof(Mlp));for(int i=0;i<256;i++)bcone(&A,G0,HU+24*(int)(ru(&r)*nt),8,1.f/256,&ok,&ce);f*p=(f*)&A,*gg_=(f*)G0;for(size_t i=0;i<NP;i++)gg_[i]+=3e-6f*p[i];stp++;adam(&A,G0,ma,va,lr,1);}double o2=0,c2=0;for(int i=nt;i<nhu;i++)bcone(&A,0,HU+24*i,8,0,&o2,&c2);printf("vuelta %d acierta %.1f%% | sin haberlas visto %.1f%% (%.2f)\n",ep,100*ok/(nt/256*256),100*o2/(nhu-nt),c2/(nhu-nt));}save("vos.bin");return 0;}
 hayvos=leer("vos.bin",&VOS,0,0,&r)>0;
 f bcw0=getenv("BCW")?atof(getenv("BCW")):0;bcw=bcw0;if(getenv("HUE"))hueK=atof(getenv("HUE"));if(getenv("STY"))styK=atof(getenv("STY"));
 for(int i=7;i<ac;i++)if(leer(av[i],POOL_+npool,0,0,&r))npool++;int keep=npool;
 for(int i=0;i<NT_;i++){TH[i].id=i;TH[i].r.x=99991*(i+1);}for(int i=0;i<NE;i++){E[i].r.x=r.x*(i*2+1)+i*7919+1;reset(E+i);E[i].t=ru(&r)*900;}
 struct timespec t0,t1;clock_gettime(CLOCK_MONOTONIC,&t0);double dec=0,lastsnap=0,lastlog=0;double gg[5][2]={{0}};long it=0;double kk=0,ps=0,wallc=0,lrm=1;f lr=lr0;
 for(;;it++){clock_gettime(CLOCK_MONOTONIC,&t1);double el=(t1.tv_sec-t0.tv_sec)+(t1.tv_nsec-t0.tv_nsec)/1e9,fr=el/60/mins;if(fr>=1)break;annShape=MX(0.05,1-dec/1e6/shapeM);wallP=.35f;entC=ent0*(1-.8*fr);bcw=bcw0*MX(.1,1-1.3*fr);lr=lr0*(1-.8*fr)*lrm;
  par(rollout);for(int i=0;i<NT_;i++){dec+=TH[i].dec;wallc+=TH[i].wall;kk+=TH[i].kicks;ps+=TH[i].pos;for(int k=0;k<5;k++)for(int j=0;j<2;j++)gg[k][j]+=TH[i].goals[k][j];}
  nord=0;double s=0,s2=0;for(int i=0;i<NE*2*TT;i++)if(!NANQ(B[i].lp)){ORD[nord++]=i;s+=B[i].adv;s2+=B[i].adv*B[i].adv;}amean=s/nord;astd=sqrt(s2/nord-amean*amean)+1e-6;
  for(int i=0;i<NT_;i++)TH[i].ent=TH[i].kl=TH[i].vl=TH[i].sw=0;for(int ep=0;ep<3;ep++){for(int i=nord-1;i>0;i--){int j=ru(&r)*(i+1);if(j>i)j=i;int t=ORD[i];ORD[i]=ORD[j];ORD[j]=t;}int M=MB;for(mb0=0;mb0+M/2<nord;mb0+=M){mb1=mb0+M>nord?nord:mb0+M;par(grad);f*x=(f*)&TH[0].Ga,*z=(f*)&TH[0].Gc;for(int i=1;i<NT_;i++){f*y=(f*)&TH[i].Ga,*w=(f*)&TH[i].Gc;for(size_t j=0;j<NP;j++){x[j]+=y[j];z[j]+=w[j];}}stp++;adam(&A,&TH[0].Ga,ma,va,lr,.5f);adam(&Cr,&TH[0].Gc,mc,vc,lr0*(1-.8*fr)*1.5f,.5f);}double kl=0,sw=0;for(int i=0;i<NT_;i++){kl+=TH[i].kl;sw+=TH[i].sw;}if(kl/sw>.03)break;}{double kl=0,sw=0;for(int i=0;i<NT_;i++){kl+=TH[i].kl;sw+=TH[i].sw;}kl/=sw;if(kl<.004)lrm=MN(8,lrm*1.03);if(kl>.007)lrm=MX(.1,lrm/1.15);}
  if(dec-lastsnap>4e6){lastsnap=dec;int at;if(npool<36)at=npool++;else{/* tira al que ya no enseña nada, menos los invitados */at=keep;double bst=-1;for(int i=keep;i<npool-4;i++){double v=pw[i]/(pw[i]+pl[i]+1);if(v>bst){bst=v;at=i;}}for(int i=at;i<npool-1;i++){POOL_[i]=POOL_[i+1];pw[i]=pw[i+1];pl[i]=pl[i+1];}at=npool-1;}POOL_[at]=A;pw[at]=pl[at]=0;for(int i=0;i<npool;i++){pw[i]*=.7;pl[i]*=.7;}for(int i=0;i<NE;i++)if(E[i].kind==1&&E[i].opp>=npool)E[i].opp=npool-1;}
  if(el-lastlog>(getenv("LOG")?atof(getenv("LOG")):60)||it==0&&getenv("LOG")){lastlog=el;double en=0,kl=0,vl=0,sw=0;for(int i=0;i<NT_;i++){en+=TH[i].ent;kl+=TH[i].kl;vl+=TH[i].vl;sw+=TH[i].sw;}evalk(2,100);evalk(3,100);evalk(1,600);evalk(4,200);printf("PIENSA %.0f-%.0f ancla %.0f-%.0f lr x%.1f |%4.0f min %5.0fM %3.0fk/s ent %.2f kl %.3f vl %.3f liga %.0f-%.0f aguanta %.0f-%.0f VOS %.0f-%.0f pared %.0f%% piques/min con la pelota %.0f\n",EV[4][0],EV[4][1],EV[1][0],EV[1][1],lrm,el/60,dec/1e6,dec/el/1e3,en/sw,kl/sw,vl/sw,gg[1][0],gg[1][1],EV[2][0],EV[2][1],EV[3][0],EV[3][1],100*wallc/(gg[0][0]+gg[1][0]+gg[1][1]+gg[2][0]+gg[2][1]+gg[3][0]+gg[3][1]+1),kk/(ps/1200.+1e-9));kk=ps=0;fflush(stdout);memset(gg,0,sizeof gg);wallc=0;save(name);{char z[200];snprintf(z,200,"%s.%d",name,((int)(el/60))/5%40);if((int)(el/60)%5==0)save(z);}}
 }save(name);}
