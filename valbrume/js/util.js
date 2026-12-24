import * as THREE from 'three';
export const clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,t)=>a+(b-a)*t, smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
export const damp=(a,b,k,dt)=>lerp(a,b,1-Math.exp(-k*dt));
export const angDiff=(a,b)=>{let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d};
export function rng(seed){let s=seed>>>0;return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// bruit de valeur 2D lissé
const hsh=(x,y)=>{let h=Math.imul(x,374761393)+Math.imul(y,668265263)|0;h=Math.imul(h^h>>>13,1274126177);return((h^h>>>16)>>>0)/4294967296};
export function vnoise(x,y){const xi=Math.floor(x),yi=Math.floor(y),f=x-xi,g=y-yi,u=f*f*(3-2*f),v=g*g*(3-2*g);return lerp(lerp(hsh(xi,yi),hsh(xi+1,yi),u),lerp(hsh(xi,yi+1),hsh(xi+1,yi+1),u),v)}
export function fbm(x,y,o=4){let s=0,a=.5,t=0;for(let i=0;i<o;i++){s+=a*vnoise(x,y);t+=a;a*=.5;x=x*2.03+17.1;y=y*2.03+9.7}return s/t}
export function segDist(px,pz,a,b){const dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((px-a[0])*dx+(pz-a[1])*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(px-a[0]-dx*t,pz-a[1]-dz*t)}

// ---------- chargement avec progression ----------
export const load={total:0,done:0,cb:null,errors:[]};
const tick=()=>{load.done++;load.cb&&load.cb(load.done/load.total)};
async function retry(f){for(let i=0;;i++){try{return await f()}catch(e){if(i>=2){load.errors.push(String(e));throw e}await new Promise(r=>setTimeout(r,400*(i+1)))}}}
export async function bin(url){load.total++;const b=await retry(async()=>{let r=await fetch(url).catch(()=>null);if(r&&r.ok&&!/html/.test(r.headers.get('content-type')||''))return r.arrayBuffer();
  // certains hébergeurs refusent .bin et .glb : copie en base64 dans un .json voisin
  r=await fetch(url+'.json');if(!r.ok)throw new Error(url+' '+r.status);const t=atob((await r.json())[0]),a=new Uint8Array(t.length);for(let i=0;i<t.length;i++)a[i]=t.charCodeAt(i);return a.buffer});tick();return b}
export async function image(url){load.total++;const im=await retry(()=>new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ko(new Error(url));i.src=url}));if(im.decode)await im.decode().catch(()=>{});tick();return im}
const cache={};
export async function tex(name,{srgb=true,repeat=true,flip=true,aniso=4}={}){
  if(cache[name])return cache[name];
  return cache[name]=(async()=>{const t=new THREE.Texture(await image('assets/'+name));t.flipY=flip;if(srgb)t.colorSpace=THREE.SRGBColorSpace;if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=aniso;t.needsUpdate=true;return t})();
}
// props.bin : géométries quantifiées
export async function loadProps(){
  const b=await bin('assets/props.bin'),n=new DataView(b).getUint32(0,true),H=JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,n))),o=4+n,G={};
  for(const k in H){const e=H[k],g=new THREE.BufferGeometry();const q=new Int16Array(b,o+e.p,e.nv*4),p=new Float32Array(e.nv*3),s=e.s/32767;
    for(let i=0;i<e.nv;i++){p[i*3]=q[i*4]*s;p[i*3+1]=q[i*4+1]*s;p[i*3+2]=q[i*4+2]*s}
    g.setAttribute('position',new THREE.BufferAttribute(p,3));const nn=new Int8Array(b,o+e.n,e.nv*4),m=new Float32Array(e.nv*3);for(let i=0;i<e.nv;i++){m[i*3]=nn[i*4]/127;m[i*3+1]=nn[i*4+1]/127;m[i*3+2]=nn[i*4+2]/127}
    g.setAttribute('normal',new THREE.BufferAttribute(m,3));g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(b.slice(o+e.u,o+e.u+e.nv*8)),2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(b.slice(o+e.i,o+e.i+e.ni*2)),1));g.computeBoundingBox();g.computeBoundingSphere();G[k]=g}
  return G;
}
// ---------- constructeur de géométrie fusionnée par matériau ----------
export class Kit{
  constructor(){this.b={};this.M=new THREE.Matrix4();this.st=[];this._v=new THREE.Vector3();this._n=new THREE.Vector3()}
  push(x,y,z,ry=0,rx=0,rz=0){this.st.push(this.M.clone());this.M.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz,'YXZ')),new THREE.Vector3(1,1,1)));return this}
  pop(){this.M=this.st.pop();return this}
  buf(m){return this.b[m]||(this.b[m]={p:[],n:[],u:[],c:[],i:[]})}
  // quad a,b,c,d (sens trigo), uv en mètres / échelle
  quad(m,a,b,c,d,us=.5,col=[1,1,1],col2=null,uv=null){
    const B=this.buf(m),o=B.p.length/3,v=this._v,A=new THREE.Vector3(...a),e1=new THREE.Vector3(...b).sub(A),e2=new THREE.Vector3(...d).sub(A),n=e1.clone().cross(e2).normalize(),w=e1.length(),h=e2.length();n.transformDirection(this.M);
    col2=col2||col;[a,b,c,d].forEach((q,i)=>{v.set(...q).applyMatrix4(this.M);B.p.push(v.x,v.y,v.z);B.n.push(n.x,n.y,n.z);const k=i<2?col:col2;B.c.push(k[0],k[1],k[2])});
    const j=(Math.abs(v.x*7.3+v.z*3.1)%1);
    if(uv)B.u.push(...uv);else B.u.push(j,j,j+w*us,j,j+w*us,j+h*us,j,j+h*us);B.i.push(o,o+1,o+2,o,o+2,o+3)}
  box(m,x,y,z,sx,sy,sz,{us=.5,col=[1,1,1],bot=null,ry=0,rx=0,rz=0,swap=false,top=true,bottom=true}={}){
    this.push(x,y,z,ry,rx,rz);const X=sx/2,Y=sy/2,Z=sz/2,b=bot||col,Q=(a,b1,c,d,c1,c2)=>swap?this.quad(m,b1,c,d,a,us,c1,c2):this.quad(m,a,b1,c,d,us,c1,c2);
    const s=swap?col:b;
    Q([-X,-Y,Z],[X,-Y,Z],[X,Y,Z],[-X,Y,Z],s,col);Q([X,-Y,-Z],[-X,-Y,-Z],[-X,Y,-Z],[X,Y,-Z],s,col);
    Q([X,-Y,Z],[X,-Y,-Z],[X,Y,-Z],[X,Y,Z],s,col);Q([-X,-Y,-Z],[-X,-Y,Z],[-X,Y,Z],[-X,Y,-Z],s,col);
    if(top)this.quad(m,[-X,Y,Z],[X,Y,Z],[X,Y,-Z],[-X,Y,-Z],us,col);if(bottom)this.quad(m,[-X,-Y,-Z],[X,-Y,-Z],[X,-Y,Z],[-X,-Y,Z],us,b);this.pop()}
  tri(m,a,b,c,us=.5,col=[1,1,1]){const B=this.buf(m),o=B.p.length/3,A=new THREE.Vector3(...a),n=new THREE.Vector3(...b).sub(A).cross(new THREE.Vector3(...c).sub(A)).normalize(),v=this._v;const h=Math.abs(n.z)>.5?0:2;n.transformDirection(this.M);for(const q of[a,b,c]){v.set(...q).applyMatrix4(this.M);B.p.push(v.x,v.y,v.z);B.n.push(n.x,n.y,n.z);B.c.push(...col);B.u.push(q[h]*us,q[1]*us)}B.i.push(o,o+1,o+2)}
  // profil tournant [[r,y],...]
  lathe(m,x,y,z,pr,seg=12,{us=.5,col=[1,1,1],smoothN=true,ang=Math.PI*2}={}){const B=this.buf(m),o=B.p.length/3,v=this._v;let L=0;for(let j=0;j<pr.length;j++){if(j)L+=Math.hypot(pr[j][0]-pr[j-1][0],pr[j][1]-pr[j-1][1]);const a=pr[Math.max(0,j-1)],b=pr[Math.min(pr.length-1,j+1)],dr=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dr,dy)||1;const rr=Math.max(...pr.map(q=>q[0]));
      for(let i=0;i<=seg;i++){const t=i/seg*ang,c=Math.cos(t),s=Math.sin(t);v.set(x+c*pr[j][0],y+pr[j][1],z+s*pr[j][0]).applyMatrix4(this.M);B.p.push(v.x,v.y,v.z);v.set(c*dy/l,-dr/l,s*dy/l).transformDirection(this.M);B.n.push(v.x,v.y,v.z);const k=pr[j][2]??1;B.c.push(col[0]*k,col[1]*k,col[2]*k);B.u.push(i/seg*Math.max(1,Math.round(rr*ang*us)),L*us)}}
    for(let j=0;j<pr.length-1;j++)for(let i=0;i<seg;i++){const a=o+j*(seg+1)+i,b=a+seg+1;B.i.push(a,b,a+1,a+1,b,b+1)}}
  cyl(m,x,y,z,r,h,seg=8,opt={}){this.lathe(m,x,y,z,[[0,0],[r,0],[r,0],[opt.r2??r,h],[opt.r2??r,h],[0,h]],seg,opt)}
  build(mats){const g=new THREE.Group();for(const k in this.b){const B=this.b[k],q=new THREE.BufferGeometry();q.setAttribute('position',new THREE.Float32BufferAttribute(B.p,3));q.setAttribute('normal',new THREE.Float32BufferAttribute(B.n,3));q.setAttribute('uv',new THREE.Float32BufferAttribute(B.u,2));q.setAttribute('color',new THREE.Float32BufferAttribute(B.c,3));q.setIndex(B.i);const m=new THREE.Mesh(q,mats[k]);if(!mats[k])console.error('matériau absent',k);m.castShadow=m.receiveShadow=true;m.name=k;g.add(m)}return g}
}
