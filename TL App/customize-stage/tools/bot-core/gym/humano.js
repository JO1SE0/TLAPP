// tus partidas → (cancha, cancha como la veías 8 cuadros antes, tecla, X). Vos siempre atacás a la derecha.
const fs=require('fs');const D='/home/claude/tlapp/TL App/customize-stage/src/main/host-scripts/';const B=require(D+'bot-brain.js');const out=[];let tot=0,kk=0;
for(const f of process.argv.slice(2)){const o=JSON.parse(fs.readFileSync('/tmp/recs/'+f+'.json')),R=o.rows;const U=+Object.keys(o.names).find(k=>/miclo/i.test(o.names[k]));if(isNaN(U)){console.log('sin miclo',f);continue}const sq=f==='m2';
 const g=(r,t)=>{for(let i=9;i<r.length;i+=8)if((r[i]===U)===t)return r.slice(i,i+8)};
 const st=r=>{const u=g(r,true);let q=g(r,false);if(!u)return null;const gx=sq?1:u[1]===1?1:-1;const s=new Float32Array(13);if(sq){ // el cuadrado: cada esquina pasa a ser tu esquina; rival imaginario cerca
   const sx=r[5]<0?1:-1,sy=r[6]>0?1:-1,dx=113.7-Math.abs(r[5]),dy=113.7-Math.abs(r[6]);if(dx>100||dy>100)return null;const X=-361.75+dx,Y=164.5-dy;s[0]=X;s[1]=Y;s[2]=r[7]*sx;s[3]=r[8]*sy;s[4]=X+(u[2]-r[5])*sx;s[5]=Y+(u[3]-r[6])*sy;s[6]=u[4]*sx;s[7]=u[5]*sy;s[8]=X+75;s[9]=Y-65;s[12]=sx+2*sy;return s}
  if(!q)return null;s[0]=r[5]*gx;s[1]=r[6];s[2]=r[7]*gx;s[3]=r[8];[u,q].forEach((z,i)=>{s[4+i*4]=z[2]*gx;s[5+i*4]=z[3];s[6+i*4]=z[4]*gx;s[7+i*4]=z[5]});return s};
 const S=R.map(st);const preg=new Uint8Array(R.length);if(!sq)for(let i=1;i<R.length;i++)if(R[i][3]!==R[i-1][3]||R[i][4]!==R[i-1][4]){const u=g(R[i-1],true);if(!u)continue;const red=R[i][4]>R[i-1][4];if((u[1]===1)===red)for(let k=Math.max(0,i-230);k<i-25;k++)preg[k]=1}let ng=0;let n=0;for(let i=10;i+4<R.length;i+=sq?1:2){const a=S[i],b=S[i+1],h=S[i-8];if(!a||!b||!h||R[i+3][0]-R[i-8][0]!==11||a[12]!==b[12]||a[12]!==h[12])continue;if(Math.hypot(a[2],a[3])===0&&a[0]===0)continue;
  const ax=b[6]/.96-a[6],ay=b[7]/.96-a[7],l=Math.hypot(ax,ay);if(l>.15)continue;const d=l<.03?0:B.aim(ax*100,ay*100);let k=0;const d0=Math.hypot(a[0]-a[4],a[1]-a[5])-21.25;
  for(let q=0;q<3;q++){const u=S[i+q],v=S[i+q+1];if(!u||!v||u[12]!==v[12])break;const j=Math.hypot(v[2]/.99-u[2],v[3]/.99-u[3]);if(j>4.5&&Math.hypot(u[0]-u[4],u[1]-u[5])-21.25<4.3&&(sq||Math.hypot(u[0]-u[8],u[1]-u[9])-21.25>4)){k=1;break}}
  const z=Array.from(h.slice(0,4)).concat(Array.from(h.slice(8,12)));out.push(...a.slice(0,12),...z,d,k,d0<4?1:0,preg[i]?(ng++,2):Math.hypot(a[0]-a[4],a[1]-a[5])<75?1:0);n++;if(k)kk++}
 tot+=n;console.log(f,n,'antes de tus goles',ng)}
console.log('muestras',tot,'con X',kk);fs.writeFileSync('/tmp/gym/humano.bin',Buffer.from(new Float32Array(out).buffer));
