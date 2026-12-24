// Village, végétation, ruines, phare : tout ce qui pousse ou se construit
import * as THREE from 'three';
import {clamp,lerp,smooth,rng,vnoise,fbm,tex,Kit} from './util.js';
import {HALF,SIZE,N,pathDist,coastZ} from './terrain.js';

// ---------- collisions ----------
export class Collide{
  constructor(T){this.T=T;this.box=[];this.circ=[];this.plat=[];this.R=2;this.W=SIZE*this.R;this.grid=new Uint8Array(this.W*this.W)}
  addBox(x,z,hw,hd,ry,y0=-99,y1=99){this.box.push({x,z,hw,hd,c:Math.cos(ry),s:Math.sin(ry),y0,y1,r:Math.hypot(hw,hd)})}
  addCirc(x,z,r){this.circ.push({x,z,r})}
  addPlat(x,z,hw,hd,ry,y){this.plat.push({x,z,hw,hd,c:Math.cos(ry),s:Math.sin(ry),y})}
  // empreinte d'un maillage lourd (ruines, falaises) sur une grille de 50 cm
  stamp(g,M,lo=.35,hi=1.75){const p=g.attributes.position,ix=g.index.array,a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),q=new THREE.Vector3();
    for(let i=0;i<ix.length;i+=3){a.fromBufferAttribute(p,ix[i]).applyMatrix4(M);b.fromBufferAttribute(p,ix[i+1]).applyMatrix4(M);c.fromBufferAttribute(p,ix[i+2]).applyMatrix4(M);const l=Math.max(a.distanceTo(b),b.distanceTo(c),a.distanceTo(c)),k=Math.min(24,Math.ceil(l/.35));
      for(let u=0;u<=k;u++)for(let v=0;v<=k-u;v++){q.set(0,0,0).addScaledVector(a,u/k).addScaledVector(b,v/k).addScaledVector(c,1-(u+v)/k);const y=q.y-this.T.y(q.x,q.z);if(y>lo&&y<hi){const X=((q.x+HALF)*this.R)|0,Z=((q.z+HALF)*this.R)|0;if(X>=0&&Z>=0&&X<this.W&&Z<this.W)this.grid[Z*this.W+X]=1}}}}
  blocked(x,z){const X=((x+HALF)*this.R)|0,Z=((z+HALF)*this.R)|0;return X<0||Z<0||X>=this.W||Z>=this.W||this.grid[Z*this.W+X]===1}
  ground(x,z){let y=this.T.y(x,z),p=false;for(const b of this.plat){const dx=x-b.x,dz=z-b.z,u=dx*b.c-dz*b.s,v=dx*b.s+dz*b.c;if(Math.abs(u)<b.hw&&Math.abs(v)<b.hd&&b.y>y){y=b.y;p=true}}this.onPlat=p;return y}
  free(x,z,r=.3){return!(this.blocked(x+r,z)||this.blocked(x-r,z)||this.blocked(x,z+r)||this.blocked(x,z-r))}
  resolve(p,r){for(let k=0;k<2;k++){for(const b of this.box){const dx=p.x-b.x,dz=p.z-b.z;if(dx*dx+dz*dz>(b.r+r)**2||p.y>b.y1||p.y+1.7<b.y0)continue;const u=dx*b.c-dz*b.s,v=dx*b.s+dz*b.c,cu=clamp(u,-b.hw,b.hw),cv=clamp(v,-b.hd,b.hd);let nu=u-cu,nv=v-cv,d=Math.hypot(nu,nv);if(d>=r)continue;let U,V;if(d>1e-5){const m=(r-d)/d;U=nu*m;V=nv*m}else{const a=b.hw-Math.abs(u),e=b.hd-Math.abs(v);if(a<e){U=Math.sign(u||1)*(a+r);V=0}else{U=0;V=Math.sign(v||1)*(e+r)}}p.x+=U*b.c+V*b.s;p.z+=-U*b.s+V*b.c}
      for(const c of this.circ){const dx=p.x-c.x,dz=p.z-c.z,R=c.r+r,d2=dx*dx+dz*dz;if(d2<R*R&&d2>1e-6){const d=Math.sqrt(d2);p.x+=dx/d*(R-d);p.z+=dz/d*(R-d)}}}}
  hitBox(x,y,z,m=.25){for(const b of this.box){if(y>b.y1||y<b.y0)continue;const dx=x-b.x,dz=z-b.z;if(Math.abs(dx*b.c-dz*b.s)<b.hw+m&&Math.abs(dx*b.s+dz*b.c)<b.hd+m)return true}return false}
}
// ---------- matériaux ----------
export async function makeMats(){
  const S=async(n,o={},nn=n)=>{const [c,m]=await Promise.all([tex(`tex/${n}_c.jpg`),tex(`tex/${nn}_n.jpg`,{srgb:false})]);return new THREE.MeshStandardMaterial({map:c,normalMap:m,vertexColors:true,roughness:.92,...o})};
  const [wall,plaster,brick,roof,planks,wood]=await Promise.all(['wall','plaster','brick','roof','planks','wood'].map(k=>S(k)));
  wall.color.set(0xffffff).multiplyScalar(2.1);wall.color.b*=1.02;planks.color.setScalar(1.05);roof.roughness=.72;roof.normalScale.set(1.2,1.2);roof.side=THREE.DoubleSide;wood.color.setScalar(.95);brick.color.setScalar(1.15);
  const P=(o)=>new THREE.MeshStandardMaterial({vertexColors:true,...o});
  const glass=P({roughness:.08,metalness:.2,emissive:0xffa94d,emissiveIntensity:0}),lamp=P({roughness:.4,emissive:0xffb45e,emissiveIntensity:0});
  return{wall,plaster,brick,roof,planks,wood,glass,lamp,metal:P({roughness:.45,metalness:.75}),paint:P({roughness:.62}),cloth:P({roughness:1,side:THREE.DoubleSide})}
}
const W=[1,1,1],DK=[.55,.53,.5];
// ---------- maisons ----------
function win(k,x,y,z,w,h,sh,{arch=false}={}){
  k.quad('glass',[x-w/2,y,z+.015],[x+w/2,y,z+.015],[x+w/2,y+h,z+.015],[x-w/2,y+h,z+.015],.5,[.05,.07,.09],[.13,.17,.21]);
  const f=[.86,.83,.76],t=.06;k.box('paint',x-w/2,y+h/2,z+.03,t,h,.07,{col:f});k.box('paint',x+w/2,y+h/2,z+.03,t,h,.07,{col:f});k.box('paint',x,y+h,z+.03,w,t,.07,{col:f});k.box('paint',x,y+.03,z+.03,w,t,.07,{col:f});
  k.box('paint',x,y+h/2,z+.03,.045,h,.05,{col:f});k.box('paint',x,y+h*.62,z+.03,w,.035,.05,{col:f});
  k.box('brick',x,y+h+.13,z+.045,w+.42,.24,.13,{col:[.92,.9,.86],us:.8});k.box('brick',x,y-.07,z+.09,w+.34,.13,.24,{col:[.95,.93,.88],us:.8});
  for(const s of[-1,1]){k.box('brick',x+s*(w/2+.11),y+h/2,z+.02,.16,h,.09,{col:[.86,.84,.8],us:.8});if(sh){k.push(x+s*(w/2+.22+w/4),y+h/2,z+.075,s*-.12);k.box('planks',0,0,0,w/2,h+.06,.045,{col:sh,us:1.1});k.box('planks',0,h*.3,.035,w/2-.03,.09,.03,{col:sh.map(c=>c*.8)});k.box('planks',0,-h*.3,.035,w/2-.03,.09,.03,{col:sh.map(c=>c*.8)});k.pop()}}
}
function door(k,x,z,w,h,col){k.box('planks',x,h/2,z+.03,w,h,.08,{col,us:1.3});for(let i=1;i<5;i++)k.box('planks',x-w/2+w*i/5,h/2,z+.075,.015,h-.04,.012,{col:col.map(c=>c*.35)});for(const y of[.35,h-.4])k.box('metal',x-.05,y,z+.085,w*.8,.05,.015,{col:[.13,.13,.14]});k.lathe('metal',x+w*.36,h*.47,z+.13,[[0,0],[.035,.02],[.04,.05],[0,.08]],8,{col:[.5,.42,.25]});
  k.box('brick',x,h+.16,z+.05,w+.6,.3,.2,{col:[.92,.9,.86],us:.8});for(const s of[-1,1])k.box('brick',x+s*(w/2+.15),h/2,z+.04,.28,h,.16,{col:[.88,.86,.82],us:.8});k.box('brick',x,.07,z+.45,w+.7,.16,.9,{col:[.8,.79,.76],us:.6})}
function lantern(k,x,y,z,ry=0){k.push(x,y,z,ry);k.box('metal',0,.22,.16,.03,.03,.34,{col:[.1,.1,.11]});k.box('metal',0,.12,.3,.02,.2,.02,{col:[.1,.1,.11]});k.lathe('lamp',0,-.18,.3,[[.055,0],[.085,.2]],6,{col:[1,.92,.75]});k.lathe('metal',0,.02,.3,[[.12,0],[.02,.11]],6,{col:[.1,.1,.11]});k.lathe('metal',0,-.21,.3,[[0,0],[.07,0],[.07,.04]],6,{col:[.1,.1,.11]});k.pop()}
export function house(k,C,x,z,ry,{w=8,d=6.4,h=5,rise=2.7,mat='wall',tint=W,rt=W,sh=[.35,.5,.55],dc=[.45,.3,.2],floors=2,sign=0,lean=0,seed=1}={}){
  const y=C.T.y(x,z),R=rng(seed);k.push(x,y,z,ry);const X=w/2,Z=d/2,bot=tint.map(c=>c*.62),ov=.42;
  // murs (ombre portée au pied et sous l'avant-toit dans les couleurs)
  const face=(a,b)=>{const s=(y0,y1,c0,c1)=>k.quad(mat,[a[0],y0,a[1]],[b[0],y0,b[1]],[b[0],y1,b[1]],[a[0],y1,a[1]],.42,c0,c1);s(-1,1.1,bot,tint);s(1.1,h-.9,tint,tint);s(h-.9,h,tint,tint.map(c=>c*.6))};
  face([-X,Z],[X,Z]);face([X,Z],[X,-Z]);face([X,-Z],[-X,-Z]);face([-X,-Z],[-X,Z]);
  for(const s of[-1,1])s>0?k.tri(mat,[X,h,Z],[X,h,-Z],[X,h+rise,0],.42,tint.map(c=>c*.85)):k.tri(mat,[-X,h,-Z],[-X,h,Z],[-X,h+rise,0],.42,tint.map(c=>c*.85));
  if(mat==='plaster'){k.box('wall',0,.15,0,w+.16,1.5,d+.16,{col:[.8,.8,.8],bot:DK,us:.42})}
  // chaînes d'angle
  for(const sx of[-1,1])for(const sz of[-1,1])for(let i=0;i<Math.floor(h/.42);i++){const o=i%2;k.box('brick',sx*(X-.12+(o?.02:0)),.24+i*.42,sz*(Z-.12),o?.62:.4,.4,o?.4:.62,{col:[.9,.88,.84].map(c=>c*(.85+R()*.25)*(i<2?.75:1)),us:.8})}
  // toit : pans épais, tuiles, rives, faîtage
  const L=Math.hypot(Z+ov,rise*(Z+ov)/Z),sl=rise/Z,ey=h-ov*sl;for(const s of[1,-1]){const e=[s*(X+.38),0,s*(Z+ov)];const a=[-e[0],ey+.1,e[2]],b=[e[0],ey+.1,e[2]],c=[e[0],h+rise+.1,0],dd=[-e[0],h+rise+.1,0];k.quad('roof',a,b,c,dd,.42,rt.map(q=>q*.9),rt);
    k.quad('planks',[b[0],b[1]-.14,b[2]],[a[0],a[1]-.14,a[2]],[dd[0],dd[1]-.14,0],[c[0],c[1]-.14,0],.6,[.42,.38,.34]);k.quad('wood',[a[0],a[1]-.14,a[2]],[b[0],b[1]-.14,b[2]],b,a,.6,[.4,.36,.32]);
    for(const q of[-1,1]){const xx=q*(X+.38);k.push(xx,(ey+h+rise)/2+.02,s*(Z+ov)/2,0,s*Math.atan2(h+rise-ey,Z+ov));k.box('wood',0,0,0,.09,.24,L+.02,{col:[.42,.37,.32],us:.7});k.pop()}
    for(let i=0;i<=w/.9;i++)k.box('wood',-X+.1+i*(w-.2)/Math.floor(w/.9),h-.12,s*(Z+.18),.1,.13,.42,{col:[.34,.3,.26]});
    // gouttière et descente
    k.push(0,ey+.02,s*(Z+ov+.06),0,0,Math.PI/2);k.cyl('metal',0,-(X+.36),0,.06,w+.72,6,{col:[.33,.35,.36]});k.pop();k.cyl('metal',s*(X-.25),0,s*(Z+.1),.045,h-.2,6,{col:[.33,.35,.36]})}
  k.push(-X-.4,h+rise+.12,0,0,0,-Math.PI/2);k.cyl('roof',0,0,0,.13,w+.8,7,{col:rt.map(c=>c*.95),us:1});k.pop();
  // cheminée
  const cx=(R()>.5?1:-1)*(X-1);k.box('brick',cx,h+rise-.1,-.5,.75,2,.65,{col:[.82,.78,.74],bot:DK,us:.6});k.box('brick',cx,h+rise+.94,-.5,.95,.14,.85,{col:[.75,.73,.7]});k.cyl('paint',cx-.15,h+rise+1,-.5,.11,.32,8,{col:[.6,.34,.24],r2:.09});k.cyl('paint',cx+.17,h+rise+1,-.5,.11,.26,8,{col:[.6,.34,.24],r2:.09});
  // ouvertures
  const dx=sign?0:-w*.18;door(k,dx,Z,1.15,2.15,dc);lantern(k,dx+1.05,2.35,Z);
  const n=w>8.5?2:1;for(const wx of w>8.5?[-w*.33,w*.33]:[w*.24])win(k,wx,.95,Z,1.05,1.3,sh);
  if(floors>1){for(const wx of w>8.5?[-w*.33,0,w*.33]:[-w*.22,w*.22])win(k,wx,3.15,Z,.9,1.15,sh)}
  for(const s of[1,-1]){k.push(0,0,0,s*Math.PI/2);win(k,-d*.2,.95,X,.85,1.15,sh);if(floors>1)win(k,d*.12,3.15,X,.8,1.05,sh);win(k,0,h+.35,X,.55,.7,null);k.pop()}
  k.push(0,0,0,Math.PI);win(k,-w*.22,.95,Z,.95,1.2,sh);if(floors>1)win(k,w*.2,3.15,Z,.85,1.1,sh);k.pop();
  // jardinières fleuries, banc, tonneau
  if(R()>.25){const wx=w>8.5?w*.33:w*.24;k.box('planks',wx,.78,Z+.28,1.1,.2,.22,{col:[.5,.36,.25],us:1});for(let i=0;i<16;i++){const c=R()>.4?[.8,.12,.14]:R()>.5?[.92,.85,.8]:[.24,.42,.14];k.box('paint',wx-.5+R()*1,.93+R()*.14,Z+.2+R()*.16,.09,.08,.09,{col:c,ry:R()*3,rx:R()*2})}}
  if(sign){k.box('wood',dx-1.5,3.0,Z+.55,.07,.07,1.1,{col:[.3,.26,.22]});k.push(dx-1.5,2.55,Z+.65);k.box('planks',0,0,0,.05,.6,.85,{col:sign,us:1});k.pop()}
  k.pop();C.addBox(x,z,X+.1,Z+.1,ry,y-2,y+h+rise);return{x,z,y,ry}}
const barrel=(k,x,y,z,s=1)=>{k.lathe('planks',x,y,z,[[0,0],[.27*s,0],[.34*s,.28*s],[.36*s,.45*s],[.34*s,.62*s],[.27*s,.9*s],[.25*s,.88*s],[0,.88*s]],12,{us:1.2,col:[.75,.6,.45]});for(const h of[.12,.3,.6,.78])k.lathe('metal',x,y+h*s,z,[[.335*s+(h>.2&&h<.7?.018:-.022),0],[.335*s+(h>.2&&h<.7?.018:-.022),.05]],12,{col:[.16,.15,.15]})};
export const crate=(k,x,y,z,s,ry,col=[.8,.68,.52])=>{k.push(x,y+s/2,z,ry);k.box('planks',0,0,0,s*.94,s*.94,s*.94,{col,us:1.1});const t=s*.1;for(const a of[-1,1])for(const b of[-1,1]){k.box('wood',a*(s-t)/2,0,b*(s-t)/2,t,s,t,{col:col.map(c=>c*.85),us:1});k.box('wood',0,a*(s-t)/2,b*(s-t)/2,s,t,t,{col:col.map(c=>c*.85),us:1});k.box('wood',a*(s-t)/2,b*(s-t)/2,0,t,t,s,{col:col.map(c=>c*.85),us:1})}k.pop()};
const post=(k,x,y,z,h,r=.09)=>k.cyl('wood',x,y,z,r,h,7,{col:[.62,.56,.5],us:.8});
function fence(k,C,a,b){const L=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.round(L/2.2),ry=Math.atan2(-(b[1]-a[1]),b[0]-a[0]);for(let i=0;i<=n;i++){const x=lerp(a[0],b[0],i/n),z=lerp(a[1],b[1],i/n);k.box('wood',x,C.T.y(x,z)+.5,z,.13,1.3,.13,{col:[.6,.55,.48],ry:ry+.1,us:.8});if(i<n){const x2=lerp(a[0],b[0],(i+1)/n),z2=lerp(a[1],b[1],(i+1)/n),y1=C.T.y(x,z),y2=C.T.y(x2,z2),l=Math.hypot(x2-x,z2-z),rz=Math.atan2(y2-y1,l);for(const h of[.45,.9])k.box('wood',(x+x2)/2,(y1+y2)/2+h,(z+z2)/2,Math.hypot(l,y2-y1)+.1,.12,.05,{col:[.58,.53,.46],ry,rz,us:.7})}}C.addBox((a[0]+b[0])/2,(a[1]+b[1])/2,L/2,.12,ry)}
function wallLow(k,C,a,b,h=1){const L=Math.hypot(b[0]-a[0],b[1]-a[1]),ry=Math.atan2(-(b[1]-a[1]),b[0]-a[0]),n=Math.max(1,Math.round(L/2));for(let i=0;i<n;i++){const t=(i+.5)/n,x=lerp(a[0],b[0],t),z=lerp(a[1],b[1],t),y=C.T.y(x,z);k.box('wall',x,y+h/2-.3,z,L/n+.02,h+.6,.45,{col:[.92,.92,.9],bot:DK,ry,us:.42});k.box('brick',x,y+h+.05,z,L/n+.04,.14,.58,{col:[.85,.84,.8],ry,us:.6})}C.addBox((a[0]+b[0])/2,(a[1]+b[1])/2,L/2,.28,ry)}
function lampPost(k,C,x,z,lamps,y=C.T.y(x,z)){k.push(x,y,z);k.lathe('metal',0,0,0,[[0,0],[.16,0],[.16,.12],[.09,.3],[.055,.5],[.045,3],[.07,3.05],[.04,3.1],[0,3.1]],8,{col:[.11,.13,.13]});k.lathe('lamp',0,3.12,0,[[.1,0],[.16,.36]],6,{col:[1,.92,.75]});k.lathe('metal',0,3.48,0,[[.21,0],[.05,.17],[.03,.26],[0,.28]],6,{col:[.11,.13,.13]});k.pop();C.addCirc(x,z,.16);lamps.push(new THREE.Vector3(x,y+3.2,z))}
export function boat(k,x,y,z,ry,L=5,col=[.18,.36,.46],rz=0){k.push(x,y,z,ry,0,rz);const n=10,B=1.7*L/5,pt=(t,v)=>{const w=B/2*Math.pow(Math.sin(Math.PI*clamp(.14+t*.86,0,1)),.62)*(1-.15*v),yy=.75*L/5*(.0+v)+.25*t*t*v;return[w*(v<.01?.25:.65+.35*v),yy,(t-.5)*L]};
  for(let i=0;i<n;i++){const t0=i/n,t1=(i+1)/n;for(const s of[1,-1])for(const[v0,v1,c]of[[0,.5,col.map(q=>q*.55)],[.5,.86,col],[.86,1,[.88,.86,.8]]]){const m=p=>[p[0]*s,p[1],p[2]],a=m(pt(t0,v0)),b=m(pt(t1,v0)),c1=m(pt(t1,v1)),d=m(pt(t0,v1));s>0?k.quad('paint',b,a,d,c1,.5,c):k.quad('paint',a,b,c1,d,.5,c);const f=p=>[p[0]*.93,p[1]+.03,p[2]*.97];s>0?k.quad('planks',f(a),f(b),f(c1),f(d),.8,[.7,.6,.48]):k.quad('planks',f(b),f(a),f(d),f(c1),.8,[.7,.6,.48])}}
  k.box('planks',0,.16*L/5,0,B*.62,.05,L*.8,{col:[.6,.52,.42],us:.8});for(const q of[-.22,.05,.3])k.box('planks',0,.52*L/5,q*L,B*.9,.06,.3,{col:[.72,.6,.46],us:1});k.pop()}

// ---------- assemblage du monde bâti ----------
export function buildVillage(C,M){
  const T=C.T,lamps=[],grp=new THREE.Group(),P={},k=new Kit();
  const sh=[[.30,.47,.50],[.50,.58,.42],[.55,.24,.2],[.32,.38,.52],[.62,.55,.42]];const cream=[1.06,1.03,.96],rose=[1.12,.95,.84],och=[1.1,.96,.7];
  P.inn=house(k,C,-18.5,39,Math.PI/2*.92,{w:11.5,d:7.4,h:5.4,rise:3.2,mat:'plaster',tint:cream,sh:sh[2],dc:[.42,.2,.15],sign:[.75,.3,.22],seed:3});
  P.shop=house(k,C,-6,25.2,.06,{w:9,d:6.6,h:5.1,rise:2.8,mat:'wall',tint:W,sh:sh[0],dc:[.25,.42,.44],sign:[.3,.55,.55],seed:5});
  P.clinic=house(k,C,18.5,37,-Math.PI/2*1.05,{w:9.4,d:6.8,h:5.2,mat:'plaster',tint:rose,sh:sh[3],dc:[.3,.36,.5],sign:[.9,.9,.88],seed:8});
  house(k,C,18,53,-Math.PI/2*.9,{w:7.6,d:6.2,h:4.9,mat:'wall',tint:[1.05,1,.94],sh:sh[1],dc:[.4,.42,.3],seed:12});
  house(k,C,-17.5,56.5,Math.PI/2*1.15,{w:7.8,d:6.2,h:5,mat:'plaster',tint:och,sh:sh[4],dc:[.5,.35,.22],seed:15});
  P.hall=house(k,C,7.5,24.6,-.08,{w:9.6,d:7,h:5.8,rise:3,mat:'wall',tint:[1.08,1.05,1],sh:sh[3],dc:[.28,.3,.42],sign:[.3,.35,.6],seed:21});
  house(k,C,30,28,-.7,{w:7,d:5.6,h:3.4,rise:2.5,floors:1,mat:'wall',sh:sh[2],dc:[.45,.24,.2],seed:31});
  house(k,C,-33,49,1.2,{w:7.4,d:5.8,h:3.4,rise:2.5,floors:1,mat:'plaster',tint:cream,sh:sh[0],dc:[.3,.42,.45],seed:35});
  house(k,C,-30,22,.6,{w:7,d:5.6,h:3.4,rise:2.4,floors:1,mat:'wall',sh:sh[4],dc:[.5,.4,.28],seed:44});
  house(k,C,33,60,-1.9,{w:7.6,d:6,h:4.8,mat:'plaster',tint:[1.02,1.04,1.06],sh:sh[3],dc:[.3,.35,.46],seed:48});
  // fontaine de la place
  const vy=T.y(0,45);k.lathe('brick',0,vy-.2,45,[[0,0],[2.5,0],[2.5,.62],[2.55,.62],[2.55,.78],[2.1,.78],[2.1,.4],[0,.4]],20,{us:.7,col:[.92,.9,.85]});k.lathe('brick',0,vy,45,[[.55,0],[.45,.3],[.24,.5],[.2,1.5],[.3,1.6],[.95,1.78],[1.05,1.95],[.9,1.95],[.2,1.8],[.14,2.3],[.22,2.4],[.12,2.6],[0,2.62]],14,{us:.7,col:[.9,.88,.83]});C.addCirc(0,45,2.6);P.fountain=new THREE.Vector3(0,vy+.42,45);
  // mobilier
  for(const[x,z]of[[-9,36],[9,36],[-10,53],[10,54],[0,60.5]])lampPost(k,C,x,z,lamps);
  const bench=(x,z,ry)=>{const y=T.y(x,z);k.push(x,y,z,ry);for(const s of[-.7,.7]){k.box('metal',s,.22,0,.05,.44,.42,{col:[.13,.14,.14]});k.box('metal',s,.62,-.2,.05,.5,.05,{col:[.13,.14,.14],rx:-.18})}for(let i=0;i<4;i++)k.box('planks',0,.46,-.15+i*.115,1.7,.045,.1,{col:[.72,.5,.33],us:1});for(let i=0;i<3;i++)k.box('planks',0,.6+i*.13,-.21-i*.022,1.7,.1,.035,{col:[.72,.5,.33],us:1});k.pop();C.addBox(x,z,.9,.3,ry)};
  bench(-5.2,41,.9);bench(5.2,41.5,-.9);bench(4.8,50.4,-2.3);bench(-4.6,50.6,2.3);
  // étal du marché
  const stall=(x,z,ry,c)=>{const y=T.y(x,z);k.push(x,y,z,ry);for(const a of[-1.3,1.3])for(const b of[-.8,.8])k.box('wood',a,1.15,b,.09,2.3,.09,{col:[.62,.52,.4]});k.box('planks',0,.85,.1,2.7,.08,1.4,{col:[.78,.62,.45],us:1});k.box('planks',0,.42,.75,2.7,.8,.05,{col:[.66,.5,.36],us:1});for(let i=0;i<7;i++){const cc=i%2?[.9,.87,.8]:c,x0=-1.5+i*3/7,x1=x0+3/7;k.quad('cloth',[x0,2.15,1.25],[x1,2.15,1.25],[x1,2.7,-.05],[x0,2.7,-.05],.5,cc);k.quad('cloth',[x1,2.15,-1.2],[x0,2.15,-1.2],[x0,2.7,-.05],[x1,2.7,-.05],.5,cc);k.quad('cloth',[x0,1.95,1.27],[x1,1.95,1.27],[x1,2.15,1.25],[x0,2.15,1.25],.5,cc.map(q=>q*.85))}
    const R=rng(x*7|0);for(let t=0;t<4;t++){const bx=-1+t*.66;k.box('planks',bx,.95,.15,.56,.14,.7,{col:[.6,.46,.32],us:1.4});const fc=[[.75,.16,.1],[.85,.55,.12],[.35,.5,.16],[.55,.28,.4]][(t+(x|0))&3];for(let i=0;i<14;i++)k.lathe('paint',bx-.2+R()*.4,1+R()*.05,-.1+R()*.5,[[0,0],[.055,.03],[.06,.07],[0,.115]],6,{col:fc.map(q=>q*(.75+R()*.4))})}k.pop();C.addBox(x,z,1.4,.85,ry)};
  stall(-9.5,46,1.35,[.62,.16,.14]);stall(9.8,45.5,-1.45,[.16,.36,.42]);
  for(const[x,z,s]of[[-13.6,34.2,1],[-13.2,33.4,.9],[-1.2,29.6,1],[12.4,29.6,.95],[13.9,41.8,1]]){barrel(k,x,T.y(x,z),z,s);C.addCirc(x,z,.36)}
  for(const[x,z,s,r]of[[-11.8,33.2,.8,.2],[-11.6,33.3,.8,.5],[2.3,29.2,.75,.3],[13.5,43.2,.7,.4]]){crate(k,x,T.y(x,z)+(x==-11.6?.8:0),z,x==-11.6?.6:s,r);C.addCirc(x,z,s*.6)}
  // puits + murets + clôtures
  wallLow(k,C,[-22,63],[-9,66]);wallLow(k,C,[3,66],[22,62.5]);wallLow(k,C,[25,46],[27,54]);wallLow(k,C,[24,20],[17,18]);
  fence(k,C,[34,40],[52,34]);fence(k,C,[52,34],[56,22]);fence(k,C,[56,22],[40,18]);fence(k,C,[34,40],[33,33]);P.pen={x:45,z:28};
  // chapelle
  {const x=44,z=-10,y=T.y(x,z),ry=-2.75;k.push(x,y,z,ry);const X=3.1,Z=5,h=4.6,ri=3,c=[1,.98,.94],b=DK;const f=(a,q)=>{k.quad('wall',[a[0],-1,a[1]],[q[0],-1,q[1]],[q[0],1.2,q[1]],[a[0],1.2,a[1]],.42,b,c);k.quad('wall',[a[0],1.2,a[1]],[q[0],1.2,q[1]],[q[0],h,q[1]],[a[0],h,a[1]],.42,c,c.map(v=>v*.75))};f([-X,Z],[X,Z]);f([X,Z],[X,-Z]);f([X,-Z],[-X,-Z]);f([-X,-Z],[-X,Z]);
    k.tri('wall',[-X,h,Z],[X,h,Z],[0,h+ri,Z],.42,c);k.tri('wall',[X,h,-Z],[-X,h,-Z],[0,h+ri,-Z],.42,c);for(const s of[1,-1]){const e=[s*(X+.35),h-.35*ri/X+.08],zz=s*(Z+.3);k.quad('roof',[e[0],e[1],zz],[e[0],e[1],-zz],[0,h+ri+.08,-zz],[0,h+ri+.08,zz],.42,[.95,.95,1])}
    k.box('wall',0,4.6,-Z+.4,2.6,11,2.6,{col:c,bot:b,us:.42});for(const s of[0,1,2,3]){k.push(0,0,-Z+.4,s*Math.PI/2);k.quad('glass',[-.45,7.6,1.32],[.45,7.6,1.32],[.45,9.2,1.32],[-.45,9.2,1.32],.5,[.02,.02,.02]);k.box('brick',0,9.35,1.32,1.3,.25,.14,{col:[.9,.88,.84]});k.quad('roof',[-1.6,10,1.6],[1.6,10,1.6],[.02,13.4,0],[-.02,13.4,0],.42,[.9,.92,1]);k.pop()}k.box('metal',0,13.9,-Z+.4,.07,1.2,.07,{col:[.2,.2,.2]});k.box('metal',0,14.1,-Z+.4,.55,.07,.07,{col:[.2,.2,.2]});
    door(k,0,Z,1.5,2.5,[.42,.28,.2]);for(const s of[1,-1]){k.push(0,0,0,s*Math.PI/2);for(const q of[-2.6,0,2.6]){k.quad('glass',[q-.3,1.6,X+.02],[q+.3,1.6,X+.02],[q+.3,3.3,X+.02],[q-.3,3.3,X+.02],.5,[.10,.14,.22],[.22,.12,.16]);k.box('brick',q,3.42,X+.04,1,.22,.12,{col:[.9,.88,.84]});k.box('brick',q,1.5,X+.06,.9,.14,.18,{col:[.9,.88,.84]});for(const e of[-.38,.38])k.box('brick',q+e,2.45,X+.03,.16,1.7,.1,{col:[.86,.84,.8]})}k.pop()}k.pop();C.addBox(x,z,X+.1,Z+.3,ry,y-2,y+12)}
  grp.add(k.build(M));
  // ---- ponton et port
  const q=new Kit();{const x=-18,z0=coastZ(-18)-7,L=38,y=1.15;P.pier={x,z0,z1:z0+L,y};for(let i=0;i<L/.34;i++)q.box('planks',x+Math.sin(i*7.1)*.03,y-.04,z0+i*.34,3.3,.07,.3,{col:[.62,.55,.47].map(c=>c*(.82+.3*vnoise(i*3.1,2))),us:.7,ry:Math.sin(i*3.7)*.012,bottom:false});for(const s of[-1.5,1.5])q.box('wood',x+s,y-.2,z0+L/2,.18,.24,L,{col:[.4,.36,.32]});for(let i=0;i<=9;i++)for(const s of[-1.62,1.62])q.cyl('wood',x+s,-6,z0+i*L/9,.15,7.2+(i%3==0?.9:.15),8,{col:[.45,.4,.36],us:.6});
    q.box('planks',x+4.2,y-.04,z0+L-3.5,5.4,.07,6.6,{col:[.58,.52,.45],us:.6});for(const a of[2,6.6])for(const b of[-6.3,-.6])q.cyl('wood',x+a,-6,z0+L+b,.15,8,8,{col:[.45,.4,.36]});
    C.addPlat(x,z0+L/2,1.65,L/2+.15,0,y);C.addPlat(x+4.2,z0+L-3.5,2.75,3.3,0,y);lampPost(q,C,x-1.35,z0+L-.4,lamps,y);lampPost(q,C,x+1.4,z0+1.2,lamps,y+.05);
    barrel(q,x+5.8,y,z0+L-5.6);barrel(q,x+5,y,z0+L-6);crate(q,x+6.2,y,z0+L-4.4,.8,.3);boat(q,x-3.6,-.2,z0+22,.05,6.2,[.14,.32,.42]);boat(q,x+3.9,-.18,z0+16,-.06,5.4,[.62,.18,.14]);boat(q,x+12,T.y(x+12,z0-1)+.05,z0-1,1.1,4.6,[.86,.8,.66],.22);
    // cabane du port
    house(q,C,x+9.5,z0-13,.25,{w:6.4,d:5,h:3.1,rise:2.1,floors:1,mat:'plaster',tint:[.86,1.0,1.06],sh:[.85,.85,.82],dc:[.16,.34,.44],seed:60});crate(q,x+4.5,T.y(x+4.5,z0-9),z0-9,.9,.4);crate(q,x+5.3,T.y(x+5.3,z0-8.2),z0-8.2,.7,.9);C.addCirc(x+4.9,z0-8.6,.9)}
  grp.add(q.build(M));
  // ---- phare
  const f=new Kit(),lh=P.light=new THREE.Vector3(126,0,103);{lh.y=T.y(lh.x,lh.z);const pr=[[3.6,-1],[3.6,.9],[3.35,1.1],[3.05,1.1]];f.lathe('brick',lh.x,lh.y,lh.z,pr,22,{us:.5,col:[.85,.84,.8]});
    for(let i=0;i<8;i++){const a=3.0-i*.135,b=3.0-(i+1)*.135;f.lathe(i%3==1?'paint':'plaster',lh.x,lh.y+1.1+i*2.1,lh.z,[[a,0],[b,2.1]],26,{us:.4,col:i%3==1?[.60,.12,.09]:[1.12,1.12,1.1]})}
    const ty=lh.y+1.1+16.8;f.lathe('brick',lh.x,ty-.7,lh.z,[[1.9,0],[2.65,.5],[2.7,.75],[0,.75]],24,{us:.5,col:[.85,.84,.8]});for(let i=0;i<20;i++){const a=i/20*Math.PI*2;f.box('metal',lh.x+Math.cos(a)*2.5,ty+.55,lh.z+Math.sin(a)*2.5,.05,1.05,.05,{col:[.14,.14,.15]})}for(const h of[.55,1.08])f.lathe('metal',lh.x,ty+h,lh.z,[[2.52,0],[2.52,.05],[2.47,.05],[2.47,0]],24,{col:[.14,.14,.15]});
    f.lathe('glass',lh.x,ty+.1,lh.z,[[1.35,0],[1.35,2]],12,{col:[.2,.26,.3]});for(let i=0;i<8;i++){const a=i/8*Math.PI*2;f.box('metal',lh.x+Math.cos(a)*1.38,ty+1.1,lh.z+Math.sin(a)*1.38,.08,2,.08,{col:[.5,.1,.08]})}f.lathe('metal',lh.x,ty+2.1,lh.z,[[1.7,0],[1.6,.15],[1.1,.8],[.3,1.25],[.12,1.5],[.12,1.9],[0,1.95]],18,{col:[.5,.1,.08]});P.lens=new THREE.Vector3(lh.x,ty+1.1,lh.z);
    f.push(lh.x,lh.y+.1,lh.z,Math.PI*1.22);door(f,0,3.42,1.2,2.2,[.2,.36,.42]);lantern(f,1.05,2.5,3.35);for(const y of[5.5,9.5,13.5])win(f,0,y,3.0-(y-1.1)/2.1*.135+.0,.6,.95,null);f.pop();C.addCirc(lh.x,lh.z,3.7);
    house(f,C,112,108,2.35,{w:7.6,d:5.8,h:3.3,rise:2.4,floors:1,mat:'plaster',tint:[1.1,1.1,1.08],sh:[.5,.14,.12],dc:[.5,.14,.12],rt:[1,1,1.05],seed:70});wallLow(f,C,[136,113],[124,121],.9);wallLow(f,C,[139,99],[136,113],.9);wallLow(f,C,[124,121],[110,120],.9);lampPost(f,C,117,99,lamps)}
  grp.add(f.build(M));
  // ---- camp du bûcheron
  const c=new Kit();{const cx=-106,cz=4;P.camp=house(c,C,-112,-3,.9,{w:7.2,d:5.6,h:3,rise:2.4,floors:1,mat:'planks',tint:[.85,.72,.58],sh:[.35,.42,.3],dc:[.38,.28,.2],rt:[.9,1,.85],seed:81});
    const logs=(x,z,ry,n)=>{const y=T.y(x,z);c.push(x,y,z,ry);let r=0;for(let w=n;w>0;w--,r++)for(let i=0;i<w;i++){c.push((i-(w-1)/2)*.46,.23+r*.4,-1.5,0,Math.PI/2);c.lathe('wood',0,0,0,[[0,0],[.22,0]],9,{col:[1.1,.88,.6],us:1});c.lathe('wood',0,0,0,[[.22,0],[.22,3]],9,{col:[.5,.42,.34],us:.7});c.lathe('wood',0,3,0,[[.22,0],[0,0]],9,{col:[1.15,.9,.62],us:1});c.pop()}c.pop();C.addBox(x,z,n*.25,1.6,ry)};logs(-114,8,.4,5);logs(-110.5,12,1.2,4);logs(-98,-5,1.9,4);
    // chevalet de sciage
    const y=T.y(-104,1);c.push(-104,y,1,.5);for(const s of[-.7,.7])for(const a of[-1,1])c.box('wood',s,.45,0,.09,1.15,.09,{rx:a*.55,col:[.6,.5,.38]});c.push(-1.2,.72,0,0,0,-Math.PI/2);c.cyl('wood',0,0,0,.17,2.4,9,{col:[.62,.5,.38]});c.pop();c.pop();C.addBox(-104,1,1.2,.5,.5);barrel(c,-108,T.y(-108,-1.6),-1.6);C.addCirc(-108,-1.6,.36);lampPost(c,C,-101,8.5,lamps);
    // feu de camp
    P.fire=new THREE.Vector3(-103,T.y(-103,6),6);for(let i=0;i<9;i++){const a=i/9*6.28;c.lathe('brick',-103+Math.cos(a)*.62,P.fire.y-.05,6+Math.sin(a)*.62,[[0,0],[.16,.04],[.14,.17],[0,.22]],6,{col:[.6,.58,.55]})}for(let i=0;i<5;i++){c.push(-103,P.fire.y+.12,6,i*1.26,1.15);c.cyl('wood',0,-.1,0,.06,.65,6,{col:[.2,.17,.15]});c.pop()}C.addCirc(-103,6,.75)}
  grp.add(c.build(M));
  P.lamps=lamps;return{grp,P}}

// ---------- végétation ----------
const windU={value:0};
const WIND=`float ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.27;`;
function foliage(map,{near=true,color=0xffffff,alphaTest=.45,sway=.05,cardH=0}={}){
  const m=new THREE.MeshStandardMaterial({map,alphaTest,side:THREE.DoubleSide,roughness:.85,color,metalness:0});m.envMapIntensity=.75;
  m.onBeforeCompile=s=>{s.uniforms.uW=windU;s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nuniform float uW;');
    if(cardH){s.vertexShader=s.vertexShader.replace('#include <beginnormal_vertex>',`vec3 ip=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;vec2 dd=normalize(cameraPosition.xz-ip.xz);vec3 objectNormal=normalize(vec3(dd.x*.55+position.x*.10*dd.y,.62,dd.y*.55-position.x*.10*dd.x));`).replace('#include <defaultnormal_vertex>','vec3 transformedNormal=normalMatrix*objectNormal;').replace('#include <begin_vertex>','vec3 transformed=vec3(position.x*dd.y,position.y,-position.x*dd.x);')
      // la carte tourne vers la caméra : on ignore la rotation de l'instance
    }else s.vertexShader=s.vertexShader.replace('#include <begin_vertex>',`vec3 transformed=position;${WIND}float am=${sway.toFixed(3)}*(.3+position.y*.12);transformed.x+=sin(uW*1.3+ph+position.y*.35)*am+sin(uW*3.7+position.x*2.1+position.z*1.7+ph)*am*.35;transformed.z+=cos(uW*1.1+ph+position.y*.3)*am*.7;`);
    s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>',THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0','1.0'))};
  m.customProgramCacheKey=()=>'fol'+sway+cardH;return m}
// bouquet de fleurs des champs (couleurs par sommet)
export function flower(k,n=5){const R=rng(k*91+7),p=[],c=[],nn=[],ix=[],pc=[[.92,.9,.84],[.95,.62,.04],[.42,.3,.72]][k%3],cc=k==1?[.75,.36,.03]:[.9,.66,.08],v=(x,y,z,col)=>{p.push(x,y,z);c.push(...col);nn.push(0,1,0);return p.length/3-1};
  for(let i=0;i<n;i++){const x=(R()-.5)*.42,z=(R()-.5)*.42,h=.24+R()*.2,lx=x+(R()-.5)*.1,lz=z+(R()-.5)*.1,g=[.1,.17,.05],r=.034+R()*.014,tl=.25+R()*.3,ta=R()*6.28;const a=v(x-.004,0,z,g),b=v(x+.004,0,z,g),d=v(lx,h,lz,g);ix.push(a,b,d);const l0=v(x,h*.2,z,g),l1=v(x+.05,h*.42,z+.03,[.16,.26,.07]),l2=v(x+.012,h*.4,z-.01,g);ix.push(l0,l1,l2);
    const P=(a,q,up=0)=>{const dx=Math.cos(a)*q,dz=Math.sin(a)*q;return[lx+dx,h+up+(dx*Math.cos(ta)+dz*Math.sin(ta))*tl,lz+dz]};const N=k==1?9:7;for(let j=0;j<N;j++){const a=j/N*6.28,o=v(...P(a,r*.2),pc.map(q=>q*.7)),e=v(...P(a-.3,r),pc),f=v(...P(a+.3,r),pc);ix.push(o,f,e)}const m=v(lx,h+.012,lz,cc);const o=p.length/3;for(let j=0;j<6;j++)v(...P(j/6*6.28,r*.34,.004),cc.map(q=>q*.7));for(let j=0;j<6;j++)ix.push(m,o+(j+1)%6,o+j)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nn,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(p.length/3*2),2));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));g.setIndex(ix);return g}
class Species{ // LOD : maillages proches, cartes au loin
  constructor(scene,parts,card,near,far,cap){this.items=[];this.near=near;this.far=far;const mk=(g,m,n,sh)=>{const i=new THREE.InstancedMesh(g,m,n);i.count=0;i.frustumCulled=false;i.castShadow=sh;i.receiveShadow=true;scene.add(i);return i};this.n=parts.map(([g,m])=>mk(g,m,cap,true));this.f=card?mk(card[0],card[1],1200,false):null}
  add(x,y,z,s,ry,tilt){this.items.push({x,y,z,m:new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt?tilt[0]:0,ry,tilt?tilt[1]:0)),new THREE.Vector3(s,s,s)),c:new THREE.Matrix4().makeScale(s,s,s).setPosition(x,y,z),on:true});return this.items[this.items.length-1]}
  update(cx,cz,fx,fz){let a=0,b=0;const n2=this.near**2,f2=this.far**2,cap=this.n[0].instanceMatrix.count;for(const t of this.items){if(!t.on)continue;const dx=t.x-cx,dz=t.z-cz,d=dx*dx+dz*dz;if(d>f2)continue;const vis=dx*fx+dz*fz>-14;if(d<n2&&a<cap){if(!vis&&d>900)continue;for(const m of this.n)m.setMatrixAt(a,t.m);a++}else if(this.f&&vis&&b<1200)this.f.setMatrixAt(b++,t.c)}
    for(const m of this.n){m.count=a;m.visible=a>0;m.instanceMatrix.needsUpdate=true}if(this.f){this.f.count=b;this.f.visible=b>0;this.f.instanceMatrix.needsUpdate=true}}
}
export async function buildFlora(C,G,scene,P){
  const T=C.T,sp={},R=rng(77);
  const cu=(n,o)=>tex(`tex/${n}.webp`,{repeat:false,aniso:2,...o});
  const std=async(n,o={})=>{const[c,m]=await Promise.all([tex(`tex/${n}_c.jpg`),tex(`tex/${n}_n.jpg`,{srgb:false})]);return new THREE.MeshStandardMaterial({map:c,normalMap:m,roughness:.95,...o})};
  const unflip=async(n,o={})=>{const[c,m]=await Promise.all([tex(`tex/${n}_c.jpg`,{flip:false}),tex(`tex/${n}_n.jpg`,{srgb:false,flip:false})]);return new THREE.MeshStandardMaterial({map:c,normalMap:m,roughness:.92,...o})};
  const card=(w,h)=>{const g=new THREE.PlaneGeometry(w,h);g.translate(0,h/2,0);return g};
  const [bp,bo,bb,lp,lo,la,ls,...im]=await Promise.all([std('bark_pine'),std('bark_oak'),std('bark_birch'),cu('leaf_pine'),cu('leaf_oak'),cu('leaf_aspen'),cu('leaf_ash'),cu('pin1_imp'),cu('pin2_imp'),cu('chene_imp'),cu('bouleau_imp'),cu('buisson_imp')]);
  const c1=0xd2dcc2,fo={pin:foliage(lp,{color:0xcfdcc0,sway:.05}),chene:foliage(lo,{color:0xb9c293,sway:.07}),boul:foliage(la,{color:0xe8d7a8,sway:.09}),buis:foliage(ls,{color:0xa9bd86,sway:.05})};
  const cd=(t,col=0xffffff)=>foliage(t,{cardH:1,alphaTest:.4,color:col});
  sp.pin1=new Species(scene,[[G.pin1_t,bp],[G.pin1_f,fo.pin]],[card(9.98,15),cd(im[0],0xd4e0c4)],27,330,34);
  sp.pin2=new Species(scene,[[G.pin2_t,bp],[G.pin2_f,fo.pin]],[card(10.71,19),cd(im[1],0xd4e0c4)],27,330,34);
  sp.chene=new Species(scene,[[G.chene_t,bo],[G.chene_f,fo.chene]],[card(8.97,9.5),cd(im[2],0xb9c293)],34,300,14);
  sp.boul=new Species(scene,[[G.bouleau_t,bb],[G.bouleau_f,fo.boul]],[card(6.55,11),cd(im[3],0xe8d7a8)],34,300,16);
  sp.buis=new Species(scene,[[G.buisson_f,fo.buis]],[card(2.38,1.7),cd(im[4],0xa9bd86)],24,120,40);
  const ok=(x,z,m=2)=>!C.hitBox(x,T.y(x,z)+1,z,m)&&T.y(x,z)>2.2&&T.normal(x,z).y>.72;
  const grid=new Map(),far=(x,z,d)=>{const k=Math.floor(x/8)+','+Math.floor(z/8);for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)for(const p of grid.get((Math.floor(x/8)+i)+','+(Math.floor(z/8)+j))||[])if(Math.hypot(p[0]-x,p[1]-z)<d)return false;(grid.get(k)||grid.set(k,[]).get(k)).push([x,z]);return true};
  // sapins de forêt
  for(let i=0;i<5200;i++){const x=(R()-.5)*384,z=-196+R()*300,f=T.forest(x,z);if(R()>f*.9||!ok(x,z,3))continue;const e=Math.min(x+HALF,HALF-x,z+HALF);if(!far(x,z,e<30?6.5:4.6))continue;const s=.7+R()*.55,y=T.y(x,z)-.15;(R()>.45?sp.pin1:sp.pin2).add(x,y,z,s,R()*6.28);C.addCirc(x,z,.34*s)}
  // feuillus autour du village et le long des chemins
  const tr=(k,x,z,s)=>{if(!ok(x,z,2.6)||pathDist(x,z)<2.4)return;if(!far(x,z,5))return;sp[k].add(x,T.y(x,z)-.12,z,s,R()*6.28);C.addCirc(x,z,(k=='chene'?.42:.2)*s)};
  tr('chene',-26,38,1.05);tr('chene',27,36.5,.95);tr('chene',-8,69,1);tr('chene',24,68,1.1);tr('chene',36,-18,1);tr('chene',52,-6,.95);
  for(let i=0;i<420;i++){const x=-110+R()*230,z=-40+R()*125;if(Math.hypot(x,z-45)<26||T.forest(x,z)>.55)continue;if(R()>.34)continue;tr(R()>.45?'boul':'chene',x,z,.75+R()*.5)}
  for(let i=0;i<900;i++){const x=(R()-.5)*330,z=-150+R()*240;if(Math.hypot(x,(z-45))<21||pathDist(x,z)<2.2||!ok(x,z,.9)||R()>.4)continue;sp.buis.add(x,T.y(x,z)-.12,z,.6+R()*.7,R()*6.28)}
  // petits éléments : fougères, touffes, rochers, bois mort
  const fernT=await cu('fern',{flip:false});const fernM=foliage(fernT,{sway:.12,color:0xc4d49a,alphaTest:.35}),flM=foliage(null,{sway:.1,alphaTest:0});flM.vertexColors=true;
  const [r1,r2,tk,dt,br,rt]=await Promise.all(['rock_moss_set_01','rock_moss_set_02','tree_trunk','dead_tree','dry_branches_medium_01','tree_roots_01'].map(n=>unflip(n)));
  r1.color.setScalar(1.25);r2.color.setScalar(1.15);
  const small=(g,m,near,cap)=>new Species(scene,[[g,m]],null,near,near,cap);
  const F=[2,3,4].map(i=>sp['fern'+i]=small(G['fern_02_'+i],fernM,38,150)),GR=[0,1,2].map(i=>sp['fl'+i]=small(flower(i),flM,30,150));
  for(let i=0;i<5200;i++){const x=(R()-.5)*340,z=-165+R()*260;const f=T.forest(x,z);if(f>.3&&R()<.75&&ok(x,z,.6))F[i%3].add(x,T.y(x,z)+.18,z,.8+R()*.75,R()*6.28)}
  for(let i=0;i<5200;i++){const x=(R()-.5)*320,z=-150+R()*250,k=vnoise(x*.09+40,z*.09);if(k<.52||T.forest(x,z)>.5||T.y(x,z)<3||pathDist(x,z)<1.7||Math.hypot(x,(z-45)*1.12)<20.5||!ok(x,z,.4))continue;GR[(vnoise(x*.05,z*.05+9)*3+R()*.6)|0]?.add(x,T.y(x,z)-.02,z,.8+R()*.6,R()*6.28)}
  const RK=[3,4,6].map(i=>sp['rk'+i]=small(G['rock_moss_set_02_'+i],r2,95,70)),RS=[5,6].map(i=>sp['rs'+i]=small(G['rock_moss_set_01_'+i],r1,34,60));
  for(let i=0;i<520;i++){const x=(R()-.5)*330,z=-165+R()*285;if(pathDist(x,z)<2.4||Math.hypot(x,(z-45)*1.1)<22||C.hitBox(x,T.y(x,z)+.5,z,1.4)||T.y(x,z)<-.4)continue;const big=R()<.35,s=big?1.4+R()*1.5:.6+R()*.7,k=RK[i%3];k.add(x,T.y(x,z)+.08*s,z,s,R()*6.28,[R()*.5-.25,R()*.5-.25]);if(s>1.1)C.addCirc(x,z,.42*s)}
  for(let i=0;i<900;i++){const x=(R()-.5)*320,z=-160+R()*270;if(R()>.6)RS[i&1].add(x,T.y(x,z)+.05,z,.8+R()*1.6,R()*6.28,[R(),R()])}
  sp.trunk=small(G.tree_trunk_1,tk,70,20);sp.dead=small(G.dead_tree_1,dt,70,30);sp.br=small(G.dry_branches_medium_01_1,br,26,60);sp.roots=small(G.tree_roots_01_1,rt,50,30);
  for(let i=0;i<900;i++){const x=(R()-.5)*320,z=-160+R()*200;if(T.forest(x,z)<.5||pathDist(x,z)<3||!ok(x,z,1))continue;const q=R();if(q<.05)sp.trunk.add(x,T.y(x,z)+.2,z,1,R()*6),C.addCirc(x,z,.5);else if(q<.12)sp.dead.add(x,T.y(x,z)+.15,z,1.2+R(),R()*6),0;else if(q<.2)sp.roots.add(x,T.y(x,z)+.1,z,1+R()*.5,R()*6);else if(q<.75)sp.br.add(x,T.y(x,z)+.08,z,1.4+R(),R()*6)}
  // ruines et falaises
  const heavy=async(n,g,x,z,ry,s,dy,opt={})=>{const m=await unflip(n,{color:opt.c||0xffffff,side:opt.ds?THREE.DoubleSide:THREE.FrontSide});const o=new THREE.Mesh(g,m);o.position.set(x,(opt.y??T.y(x,z))+dy,z);o.rotation.y=ry;o.scale.setScalar(s);o.castShadow=o.receiveShadow=true;o.updateMatrixWorld();scene.add(o);if(!opt.ghost)C.stamp(g,o.matrixWorld);return o};
  const col=(r,g,b)=>new THREE.Color(r,g,b);
  P.ruins=await Promise.all([heavy('montaigle_ruins_01',G.montaigle_ruins_01_1,-58,-119,-.1,1,0,{y:31,c:col(1.35,1.27,1.15),ds:1}),heavy('montaigle_ruins_02',G.montaigle_ruins_02_1,-33,-101,.75,1.05,0,{y:30.6,c:col(2.5,2.15,1.75),ds:1}),heavy('montaigle_ruins_03',G.montaigle_ruins_03_1,-83,-98,-1.0,.95,0,{y:31.6,c:col(1.5,1.35,1.2),ds:1})]);
  const cl=(n,g,x,z,ry,s,y)=>heavy(n,g,x,z,ry,s,0,{y,c:0xfff0e0});
  await Promise.all([cl('namaqualand_cliff_02',G.namaqualand_cliff_02_1||G.namaqualand_cliff_02,130,131,3.2,1.5,.2),cl('namaqualand_cliff_02',G.namaqualand_cliff_02_1||G.namaqualand_cliff_02,152,112,4.4,1.4,.2),cl('coastal_cliff_01',G.coastal_cliff_01,112,131,3.6,1.1,-.6),cl('namaqualand_cliff_02',G.namaqualand_cliff_02,-70,102,2.9,.7,-.3),cl('namaqualand_cliff_01',G.namaqualand_cliff_01,60,112,1,1.4,1.2),cl('coastal_cliff_01',G.coastal_cliff_01,-150,86,2.6,1.1,-1)]);
  return sp}

// ---------- herbe dense autour du joueur ----------
export function makeGrass(T,count){
  const R=rng(5),blades=9,p=[],ix=[],n=[];for(let b=0;b<blades;b++){const a=R()*6.28,r=R()*.22,bx=Math.cos(a)*r,bz=Math.sin(a)*r,w=.011+R()*.009,h=.17+R()*.22,d=R()*6.28,cx=Math.cos(d),cz=Math.sin(d),le=.05+R()*.13,o=p.length/3;
    p.push(bx-cx*w,0,bz-cz*w,bx+cx*w,0,bz+cz*w,bx-cx*w*.75+cz*le*.35,h*.55,bz-cz*w*.75-cx*le*.35,bx+cx*w*.75+cz*le*.35,h*.55,bz+cz*w*.75-cx*le*.35,bx+cz*le,h,bz-cx*le);for(let i=0;i<5;i++)n.push(cz*.25,1,-cx*.25);ix.push(o,o+1,o+2,o+2,o+1,o+3,o+2,o+3,o+4)}
  const g=new THREE.InstancedBufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));g.setIndex(ix);const RAD=20,off=new Float32Array(count*4);for(let i=0;i<count;i++){off[i*4]=R()*RAD*2;off[i*4+1]=R()*RAD*2;off[i*4+2]=R();off[i*4+3]=R()}g.setAttribute('off',new THREE.InstancedBufferAttribute(off,4));g.instanceCount=count;
  const m=new THREE.MeshStandardMaterial({roughness:.8,side:THREE.DoubleSide});const uP={value:new THREE.Vector3()};m.envMapIntensity=.7;
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,{uW:windU,uP,tH:{value:T.hTex},tC:{value:T.ctlTex},tZ:{value:T.noise}});
    s.vertexShader=s.vertexShader.replace('#include <common>',`#include <common>\nattribute vec4 off;uniform float uW;uniform vec3 uP;uniform sampler2D tH,tC,tZ;varying vec3 vG;`)
    .replace('#include <begin_vertex>',`vec2 q=uP.xz+mod(off.xy-uP.xz,${(RAD*2).toFixed(1)})-${RAD.toFixed(1)};vec2 cuv=q/${SIZE.toFixed(1)}+.5;vec2 huv=cuv*${(N/(N+1)).toFixed(6)}+${(.5/(N+1)).toFixed(6)};float H=texture2D(tH,huv).r;vec4 c=texture2D(tC,cuv);vec3 z1=texture2D(tZ,q*.013).rgb;vec3 z2=texture2D(tZ,q*.11).rgb;
      float e=${(SIZE/N).toFixed(4)}/${SIZE.toFixed(1)};float hx=texture2D(tH,huv+vec2(e,0.)).r,hz=texture2D(tH,huv+vec2(0.,e)).r;float slope=length(vec2(hx-H,hz-H))/${(SIZE/N).toFixed(4)};
      float k=1.-smoothstep(.22,.42,c.r+(z1.r+z2.g-1.)*.5);k*=1.-smoothstep(.2,.4,c.b);k*=1.-smoothstep(.35,.7,c.g)*.82;k*=smoothstep(2.3,3.1,H);k*=1.-smoothstep(.55,.8,slope);k*=step(off.z,.5+.9*z1.b);float d=length(q-uP.xz);k*=1.-smoothstep(${(RAD*.55).toFixed(1)},${RAD.toFixed(1)},d);
      float sc=k*(.6+off.w*.75);float an=off.z*6.28;mat2 ro=mat2(cos(an),sin(an),-sin(an),cos(an));vec3 transformed=position*vec3(1.+.5*off.w,1.,1.+.5*off.w)*sc;transformed.xz=ro*transformed.xz;float t=position.y*position.y*6.;transformed.x+=(sin(uW*1.6+q.x*.35+q.y*.2)*.05+sin(uW*4.1+q.x*1.7)*.018)*t;transformed.z+=cos(uW*1.3+q.y*.4)*.035*t;
      vec2 pv=q-uP.xz;float pd=length(pv);transformed.xz+=normalize(pv+.001)*smoothstep(.75,.1,pd)*.22*position.y*2.5;transformed+=vec3(q.x,H-.02,q.y);if(k<.03)transformed.y-=50.;
      float gr=smoothstep(.0,.42,position.y);vG=mix(vec3(.045,.062,.018),mix(vec3(.17,.235,.055),vec3(.33,.31,.10),smoothstep(.35,.75,z1.g)*.7+off.w*.22),gr);`)
    .replace('#include <project_vertex>','vec4 mvPosition=viewMatrix*vec4(transformed,1.);gl_Position=projectionMatrix*mvPosition;')
    .replace('#include <worldpos_vertex>','#if defined(USE_SHADOWMAP)||defined(USE_ENVMAP)\nvec4 worldPosition=vec4(transformed,1.);\n#endif');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vG;').replace('#include <map_fragment>','diffuseColor.rgb=vG;').replace('#include <normal_fragment_begin>',THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0','1.0'))};
  const o=new THREE.Mesh(g,m);o.frustumCulled=false;o.receiveShadow=true;o.userData.uP=uP;return o}
export const wind=windU;
