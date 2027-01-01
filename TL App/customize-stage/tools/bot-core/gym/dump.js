// vuelca la cancha, las redes y las jugadas fijas para el gimnasio, usando el mismo puente que la app
const fs=require('fs');const D='/home/claude/tlapp/TL App/customize-stage/src/main/host-scripts/';const Sim=require(D+'bot-sim.js'),{Brain}=require(D+'bot-brain.js'),WA=require(D+'bot-wasm.js');WA.ready();
const W=Sim.load(JSON.parse(fs.readFileSync(D+'maps/x1.hbs')));const B=new Brain(W,1,null,{}),C=WA.make(B),X=C.x,M=X.memory.buffer;const out=[];const put=(p,n)=>out.push(Buffer.from(M.slice(p,p+n)));
const i32=(...a)=>out.push(Buffer.from(new Int32Array(a).buffer));
put(X.cfg(),512);for(const k of[0,1]){i32(W.P[k].length,W.S[k].length,W.V[k].length,W.Q[k].length);put(X.tP(k),16*32);put(X.tS(k),96*152);put(X.tV(k),96*24);put(X.tQ(k),16*40);put(X.tN(k),2400)}i32(W.goals.length);put(X.tG(),4*32);
for(const q of[0,1,2]){const N=[B.vnet,B.mind,B.human][q];const n=N.s[0],k=N.s[1];i32(N.A.length/n,n,k,N.F.length);[128*40,128,64*128,64,12*64,12].forEach((l,w)=>put(X.netpart(q,w),l*4))}
for(let w=0;w<4;w++)put(X.own(w),(w&1?200:340)*8);fs.writeFileSync('/tmp/gym/mundo.bin',Buffer.concat(out));console.log('ok',Buffer.concat(out).length);
