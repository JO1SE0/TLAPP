/* Lo que ve la red nueva: 40 números, siempre atacando para la derecha y con la pelota abajo. Devuelve el giro usado. */
static int eyes(const D*s,int p,int dirt_,int mydly,int hisdly,F*f){D g=p?-1:1,h=s[1]<0?-1:1,X=C[gx],T=C[top],R=C[pr]+C[br],lim=T-C[br];int i=4+p*4,j=8-p*4;
  D bx=s[0]*g,by=s[1]*h,vx=s[2]*g,vy=s[3]*h,mx=s[i]*g,my=s[i+1]*h,mu=s[i+2]*g,mv=s[i+3]*h,ox=s[j]*g,oy=s[j+1]*h,ou=s[j+2]*g,ov=s[j+3]*h,dm=hyp(bx-mx,by-my),dr=hyp(bx-ox,by-oy);
  f[0]=bx/X;f[1]=by/T;f[2]=vx/5;f[3]=vy/5;f[4]=(mx-bx)/100;f[5]=(my-by)/100;f[6]=(ox-bx)/100;f[7]=(oy-by)/100;f[8]=mu/2.5;f[9]=mv/2.5;f[10]=ou/2.5;f[11]=ov/2.5;
  f[12]=fexp(-MX(0,dm-R)/12);f[13]=fexp(-MX(0,dr-R)/12);f[14]=mx/X;f[15]=my/T;f[16]=ox/X;f[17]=oy/T;f[18]=dm-R<3.99?1:0;f[19]=dr-R<3.99?1:0;
  f[20]=fexp(-(lim-by)/12);f[21]=fexp(-hyp(X-bx,by)/130);f[22]=fexp(-hyp(X+bx,by)/130);f[23]=dirt_?1:0;f[24]=mydly/10.;f[25]=hisdly/10.;f[26]=(mx-ox)/100;f[27]=(my-oy)/100;f[28]=fexp(-MX(0,hyp(mx-ox,my-oy)-30)/25);
  D x1=bx+vx*KB[15],y1=wallq(by+vy*KB[15],lim),x2=bx+vx*KB[30],y2=wallq(by+vy*KB[30],lim);f[29]=(x1-mx-mu*KG[15])/100;f[30]=(y1-my-mv*KG[15])/100;f[31]=(x2-mx-mu*KG[30])/150;f[32]=(y2-my-mv*KG[30])/150;f[33]=(x2-ox-ou*KG[30])/150;f[34]=(y2-oy-ov*KG[30])/150;
  f[35]=covr(bx,by,ox,oy,X)/80;f[36]=covr(bx,by,mx,my,-X)/80;f[37]=gapm(s,X*g,j);f[38]=gapm(s,-X*g,i);f[39]=((mu-vx)*(bx-mx)+(mv-vy)*(by-my))/(dm+1)/3;
  for(int k=4;k<8;k++)f[k]=MX(-2.5,MN(2.5,f[k]));for(int k=26;k<37;k++)f[k]=MX(-2.5,MN(2.5,f[k]));return p|(s[1]<0?2:0);}
static inline int unfold(int d,int fl){if(fl&2)d=MIRY[d];if(fl&1)d=MIRX[d];return d;}
