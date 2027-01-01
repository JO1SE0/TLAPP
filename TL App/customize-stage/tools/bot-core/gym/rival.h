/* El que piensa: arma una veintena de jugadas, las imagina 48 cuadros y elige. Siempre piensa como azul (C[me_]=1). */
static TLS int plready;
static void plinit(void){if(plready)return;plready=1;memset(PL,0,sizeof PL);PL[0].k=3;PL[1].k=5;PL[2].k=10;PL[2].x=-.9;PL[3].k=10;PL[3].x=.9;PL[4].k=13;}
static int thinker(const D*z0,int p,int dt,int opp,int wallman,int lastid,Rg*r,int*out){ /* devuelve la tecla; *out = jugada elegida */
 D*s=inp();for(int i=0;i<16;i++)s[i]=0;if(p){for(int i=0;i<12;i++)s[i]=z0[i];}else{for(int i=0;i<4;i++){D q=i&1?1:-1;s[i]=z0[i]*q;s[4+i]=z0[8+i]*q;s[8+i]=z0[4+i]*q;}}
 D X=-C[gx],h=C[gh],far=C[top]-C[br];int n=6;
#define ADD(K,A_,B_) PL[n].k=K;PL[n].x=A_;PL[n].y=B_;n++
 for(int i=-2;i<=2;i++){ADD(1,X,h*.39*i);}for(int i=-1;i<=1;i+=2){ADD(2,X,h*.6*i);PL[n-1].r=260;ADD(2,X,h*.7*i);PL[n-1].r=170;ADD(1,s[0]-60,far*i);ADD(12,MN(s[8],s[0])-110<X?X:MN(s[8],s[0])-110,far*.72*i);ADD(2,s[0]-90,s[1]+110*i);PL[n-1].r=1;ADD(10,-.5,.75*i);}
 ADD(10,-.9,0);ADD(3,0,0);ADD(13,0,0);ADD(4,0,0);PL[n-1].f=.35;ADD(14,0,0);PL[n-1].d=60;ADD(19,0,0);PL[n-1].d=110;
 if(wallman){for(int i=-1;i<=1;i+=2){ADD(1,X,(2*far-20)*i);ADD(1,X,(2*far+25)*i);}}
 wok=wallman;dirt=dt;D best=-1e18;int b=6;for(int i=6;i<n;i++){D v=roll(i,opp,48)+(i==lastid?8:0);if(v>best){best=v;b=i;}}wok=0;dirt=0;*out=b;
 int a=act(s,1,b,0);int d=a&15;if(!p)d=MIRX[d];return d|(a&16);}
