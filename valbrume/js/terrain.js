// Terrain, ciel, eau : la vallée de Val-Brume
import * as THREE from 'three';
import {clamp,lerp,smooth,fbm,vnoise,segDist,image,tex} from './util.js';

export const SIZE=400,N=256,CELL=SIZE/N,HALF=SIZE/2;
export const PATHS=[
  [[0,30],[-8,4],[-28,-26],[-44,-56],[-55,-86]],
  [[-14,42],[-45,32],[-74,16],[-98,8]],
  [[16,44],[50,50],[80,64],[102,82],[116,92]],
  [[-5,60],[-14,80],[-18,104]],
  [[9,32],[24,12],[40,-4]]
];
export const pathDist=(x,z)=>{let d=1e9;for(const p of PATHS)for(let i=0;i<p.length-1;i++){const k=segDist(x,z,p[i],p[i+1]);if(k<d)d=k}return d};
const coast=x=>106+9*Math.sin(x*.022+1.2)+7*(vnoise(x*.05,3.3)-.5)+smooth(110,175,x)*10;
export const coastZ=coast;
const flat=(h,x,z,cx,cz,r0,r1,H)=>lerp(H,h,smooth(r0,r1,Math.hypot(x-cx,z-cz)));
function rawH(x,z){
  const s=coast(x)-z;let h;
  if(s<0)h=Math.max(-9,s*.16);else h=s<24?s*.105:lerp(2.52,4.2,smooth(24,46,s));
  const dv=Math.hypot(x,z-45),pd=pathDist(x,z);
  if(s>0){
    const a=smooth(42,130,dv)*smooth(10,60,s);
    h+=a*(fbm(x*.016+5,z*.016+2,4)*30-9)*lerp(.55,1,smooth(2,16,pd));
    h+=(fbm(x*.09,z*.09,3)-.5)*1.5*smooth(3,9,pd)*smooth(34,60,dv)*smooth(4,20,s);
  }
  // colline des ruines
  const dr=Math.hypot(x+56,z+98);h=lerp(24,h,smooth(24,66,dr));h+=(10+5*fbm(x*.06,z*.06,2))*smooth(23,35,Math.hypot(x+57,z+90))*smooth(-90,-106,z)*smooth(68,44,Math.abs(x+57));
  h=flat(h,x,z,-106,4,15,34,7.5);h=flat(h,x,z,44,-10,11,26,9);
  h=flat(h,x,z,0,45,40,62,4.2);
  // promontoire du phare
  const dh=Math.hypot(x-126,(z-104)*.9),ph=13.2+(fbm(x*.08,z*.08,2)-.5)*1.6;h=lerp(ph,h,smooth(25,z>98?34:58,dh));
  // barrière de montagnes
  const e=Math.min(x+HALF,HALF-x,z+HALF);h+=smooth(46,4,e)*(26+34*fbm(x*.03,z*.03,3))*smooth(-6,30,s);
  return h}
export class Terrain{
  constructor(){const n=N+1;this.h=new Float32Array(n*n);for(let j=0;j<n;j++)for(let i=0;i<n;i++)this.h[j*n+i]=rawH(i*CELL-HALF,j*CELL-HALF)}
  y(x,z){const n=N+1,u=clamp((x+HALF)/CELL,0,N-.001),v=clamp((z+HALF)/CELL,0,N-.001),i=u|0,j=v|0,f=u-i,g=v-j,h=this.h,a=h[j*n+i],b=h[j*n+i+1],c=h[(j+1)*n+i],d=h[(j+1)*n+i+1];
    return f+g<=1?a+(b-a)*f+(c-a)*g:d+(c-d)*(1-f)+(b-d)*(1-g)}
  normal(x,z,o=new THREE.Vector3()){const e=1;return o.set(this.y(x-e,z)-this.y(x+e,z),2*e,this.y(x,z-e)-this.y(x,z+e)).normalize()}
  forest(x,z){const dv=Math.hypot(x,z-45),s=coast(x)-z;let f=smooth(50,72,dv+(fbm(x*.05,z*.05,2)-.5)*26)*smooth(24,44,s);f*=smooth(22,30,Math.hypot(x+57,z+92)*.86);f*=smooth(13,20,Math.hypot(x+106,z-4));f*=smooth(11,17,Math.hypot(x-44,z+10));f*=smooth(60,20,x-30+Math.max(0,z-10)*1.1);return f*smooth(2,5,pathDist(x,z))}
  async build(sky){
    const n=N+1,geoms=new THREE.Group(),C=32,K=N/C;const h=this.h;
    const nor=(i,j)=>{const l=h[j*n+Math.max(0,i-1)],r=h[j*n+Math.min(N,i+1)],u=h[Math.max(0,j-1)*n+i],d=h[Math.min(N,j+1)*n+i];const x=l-r,y=2*CELL,z=u-d,k=1/Math.hypot(x,y,z);return[x*k,y*k,z*k]};
    // carte de contrôle : R chemin, V forêt, B pavés
    const S=512,ctl=this.ctl=new Uint8Array(S*S*4);
    for(let j=0;j<S;j++)for(let i=0;i<S;i++){const x=(i+.5)/S*SIZE-HALF,z=(j+.5)/S*SIZE-HALF,o=(j*S+i)*4,nz=(vnoise(x*.35,z*.35)-.5)*1.6;
      let p=smooth(2.6,1.1,pathDist(x,z)+nz);p=Math.max(p,smooth(12.5,9,Math.hypot(x+106,z-4)+nz*2),smooth(9,6,Math.hypot(x-120,z-95)+nz)*.9,smooth(8.5,6,Math.hypot(x-44,z+10)+nz)*.7);
      const pv=smooth(20.5,18.5,Math.hypot(x,(z-45)*1.12)+nz*.6);ctl[o]=p*255;ctl[o+1]=this.forest(x,z)*255;ctl[o+2]=pv*255;ctl[o+3]=255}
    const ct=this.ctlTex=new THREE.DataTexture(ctl,S,S);ct.magFilter=ct.minFilter=THREE.LinearFilter;ct.needsUpdate=true;
    const hf=new Uint16Array(n*n);for(let i=0;i<n*n;i++)hf[i]=THREE.DataUtils.toHalfFloat(h[i]);
    const ht=this.hTex=new THREE.DataTexture(hf,n,n,THREE.RedFormat,THREE.HalfFloatType);ht.magFilter=ht.minFilter=THREE.LinearFilter;ht.needsUpdate=true;
    // tableaux de textures
    const names=['grass','forest','path','sand','rock','paver'];
    const arr=async(suf,sz,srgb)=>{const im=await Promise.all(names.map(k=>image(`assets/tex/t_${k}_${suf}.jpg`)));const cv=document.createElement('canvas');cv.width=cv.height=sz;const g=cv.getContext('2d',{willReadFrequently:true}),d=new Uint8Array(sz*sz*4*im.length);im.forEach((m,i)=>{g.drawImage(m,0,0,sz,sz);d.set(g.getImageData(0,0,sz,sz).data,i*sz*sz*4)});
      const t=new THREE.DataArrayTexture(d,sz,sz,im.length);t.format=THREE.RGBAFormat;if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;return t};
    const [D,Nn,noise]=await Promise.all([arr('c',1024,true),arr('n',512,false),tex('tex/noise.jpg',{srgb:false})]);this.noise=noise;
    const mat=new THREE.MeshStandardMaterial({roughness:.95,metalness:0});
    mat.onBeforeCompile=s=>{Object.assign(s.uniforms,{tD:{value:D},tN:{value:Nn},tC:{value:ct},tZ:{value:noise}});
      s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWP;varying vec3 vWN;').replace('#include <begin_vertex>','#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz;vWN=normal;');
      s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
      precision highp sampler2DArray;uniform sampler2DArray tD;uniform sampler2DArray tN;uniform sampler2D tC;uniform sampler2D tZ;varying vec3 vWP;varying vec3 vWN;vec3 gN;float gWet;`)
      .replace('#include <map_fragment>',`
      vec2 P=vWP.xz;vec4 c=texture2D(tC,P/${SIZE.toFixed(1)}+.5);vec3 z1=texture2D(tZ,P*.013).rgb;vec3 z2=texture2D(tZ,P*.11).rgb;float zz=(z1.r+z2.g-1.);
      float up=normalize(vWN).y;float wr=smoothstep(.80,.66,up+zz*.16);float ws=smoothstep(2.5,1.3,vWP.y+zz*1.3)*(1.-wr*.8);
      float wp=smoothstep(.35,.65,c.r+zz*.5)*(1.-wr)*(1.-ws);float wv=smoothstep(.4,.6,c.b+zz*.25)*(1.-wr);float wf=smoothstep(.25,.75,c.g+zz*.7)*(1.-wr)*(1.-ws)*(1.-wp);wp*=1.-wv;ws*=1.-wv;wf*=1.-wv;
      float wg=max(0.,1.-wr-ws-wp-wv-wf);vec3 col=vec3(0.);vec3 nn=vec3(0.);
      if(wg>.01){vec3 a=texture(tD,vec3(P*.42,0.)).rgb,b=texture(tD,vec3(P*.09+.3,0.)).rgb;vec3 g=mix(a,b,.45)*vec3(1.12,1.24,.88);g*=mix(vec3(1.12,1.03,.7),vec3(.82,1.,.86),smoothstep(.3,.7,z1.g));g*=.72+.56*z1.b;col+=wg*g;nn+=wg*(texture(tN,vec3(P*.42,0.)).rgb*2.-1.);}
      if(wf>.01){vec3 a=mix(texture(tD,vec3(P*.36,1.)).rgb,texture(tD,vec3(P*.07,1.)).rgb,.35);a=mix(a*vec3(.92,.82,.72),a*vec3(.62,.8,.42),smoothstep(.42,.68,z1.r));col+=wf*a;nn+=wf*(texture(tN,vec3(P*.36,1.)).rgb*2.-1.);}
      if(wp>.01){vec3 a=mix(texture(tD,vec3(P*.38,2.)).rgb,texture(tD,vec3(P*.1,2.)).rgb,.35)*vec3(.98,.9,.8);col+=wp*a*(.8+.4*z1.g);nn+=wp*(texture(tN,vec3(P*.38,2.)).rgb*2.-1.);}
      gWet=smoothstep(.75,.05,vWP.y);
      if(ws>.01){vec3 a=mix(texture(tD,vec3(P*.3,3.)).rgb,texture(tD,vec3(P*.055,3.)).rgb,.4)*vec3(1.28,1.14,.92);a*=mix(1.,.52,gWet);col+=ws*a*(.86+.28*z1.b);nn+=ws*(texture(tN,vec3(P*.3,3.)).rgb*2.-1.);}
      if(wr>.01){vec2 q=abs(vWN.x)>abs(vWN.z)?vWP.zy:vWP.xy;vec3 a=mix(texture(tD,vec3(q*.16,4.)).rgb,texture(tD,vec3(q*.045,4.)).rgb,.5);a=mix(vec3(dot(a,vec3(.33))),a,.45)*vec3(1.05,1.02,.98);a=mix(a,a*vec3(.55,.68,.36),smoothstep(.55,.8,z1.g+up*.25)*.7);col+=wr*a*(.75+.5*z1.r);nn+=wr*1.3*(texture(tN,vec3(q*.16,4.)).rgb*2.-1.);}
      if(wv>.01){vec3 a=texture(tD,vec3(P*.3,5.)).rgb*vec3(1.06,1.,.92);col+=wv*a*(.72+.5*z1.r);nn+=wv*(texture(tN,vec3(P*.3,5.)).rgb*2.-1.);}
      gWet*=ws;gN=normalize(normalize(vWN)+vec3(nn.x,0.,-nn.y)*.85);diffuseColor.rgb=col;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(.94,.42,gWet);')
      .replace('#include <normal_fragment_maps>','normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')};
    for(let cj=0;cj<K;cj++)for(let ci=0;ci<K;ci++){const p=[],q=[],ix=[];for(let j=0;j<=C;j++)for(let i=0;i<=C;i++){const a=ci*C+i,b=cj*C+j;p.push(a*CELL-HALF,h[b*n+a],b*CELL-HALF);q.push(...nor(a,b))}
      for(let j=0;j<C;j++)for(let i=0;i<C;i++){const a=j*(C+1)+i;ix.push(a,a+C+1,a+1,a+1,a+C+1,a+C+2)}
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(q,3));g.setIndex(ix);const m=new THREE.Mesh(g,mat);m.receiveShadow=true;m.matrixAutoUpdate=false;geoms.add(m)}
    this.group=geoms;return geoms}
}
// ------------------------------------------------------------------ ciel
const SKY=`uniform vec3 uSun,uZen,uHor,uGlow,uGnd;uniform float uT,uNight;
vec3 skyBase(vec3 d){float y=max(d.y,0.);vec3 c=mix(uHor,uZen,1.-pow(1.-y,3.2));float s=max(dot(d,uSun),0.);c+=uGlow*(pow(s,6.)*.28+pow(s,48.)*.55)*(1.-.4*y);return c;}`;
const KEY=[ // élévation, zénith, horizon, lueur, soleil, intensité, ambiance
  [-.35,[.012,.02,.05],[.03,.05,.095],[0,0,0],[.5,.62,.95],1.3,2.6],
  [-.08,[.05,.08,.19],[.30,.21,.25],[.5,.2,.1],[.7,.6,.8],.35,2.6],
  [.06,[.15,.21,.38],[.86,.52,.34],[1.0,.45,.16],[1,.56,.28],2.9,1.45],
  [.28,[.15,.29,.55],[.80,.74,.65],[.7,.5,.28],[1,.80,.56],4.1,1.02],
  [.75,[.12,.28,.58],[.60,.70,.78],[.4,.36,.28],[1,.92,.78],4.6,.95]
];
export class Sky{
  constructor(renderer,scene,noise){this.r=renderer;this.scene=scene;
    this.u={uSun:{value:new THREE.Vector3(0,1,0)},uZen:{value:new THREE.Color()},uHor:{value:new THREE.Color()},uGlow:{value:new THREE.Color()},uGnd:{value:new THREE.Color(.1,.11,.07)},uT:{value:0},uNight:{value:0},tZ:{value:noise}};
    const mk=clouds=>new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,uniforms:this.u,vertexShader:'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader:SKY+`uniform sampler2D tZ;varying vec3 vD;float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      void main(){vec3 d=normalize(vD);vec3 c=skyBase(d);
      ${clouds?`float s=dot(d,uSun);if(uNight<.5)c+=uGlow*2.+vec3(0.),c-=uGlow*2.,c+=vec3(1.,.9,.7)*6.*smoothstep(.99965,.9999,s);
      if(d.y>.0){vec2 q=d.xz/(d.y+.16);float n=texture2D(tZ,q*.045+uT*.0011).r*.62+texture2D(tZ,q*.13+uT*.0019).g*.28+texture2D(tZ,q*.41).r*.1;float n2=texture2D(tZ,(q+uSun.xz*.35)*.045+uT*.0011).r*.62+texture2D(tZ,(q+uSun.xz*.35)*.13+uT*.0019).g*.38;
      float k=smoothstep(.43,.62,n);float lit=clamp(.55+(n-n2)*3.2,0.,1.);vec3 cc=mix(mix(uHor,uZen,.45)*.82,uHor*.55+vec3(.5)*(1.-uNight*.95)+uGlow*.35,lit);c=mix(c,cc,k*.9*smoothstep(.015,.2,d.y));
      vec2 g=floor(d.xz/(d.y+.35)*170.);float st=h21(g);c+=uNight*(1.-k)*step(.9965,st)*(.3+.7*h21(g+7.))*smoothstep(.02,.2,d.y);}
      float m=dot(d,normalize(vec3(-.45,.5,-.62)));c+=uNight*(vec3(.95,.96,1.)*smoothstep(.9992,.9995,m)*1.4+vec3(.1,.13,.2)*pow(max(m,0.),60.));`:''}
      if(d.y<0.)c=mix(uHor*.9,uGnd,smoothstep(0.,-.18,d.y));
      ${clouds?'':'c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.45)*vec3(1.06,1.,.93);'}gl_FragColor=vec4(c,1.);${clouds?'\n#include <tonemapping_fragment>\n#include <colorspace_fragment>':''}}`});
    this.dome=new THREE.Mesh(new THREE.SphereGeometry(500,32,20),mk(true));this.dome.frustumCulled=false;this.dome.renderOrder=-10;scene.add(this.dome);
    this.env=new THREE.Scene();const e=new THREE.Mesh(new THREE.SphereGeometry(50,24,16),mk(false));e.frustumCulled=false;this.env.add(e);this.pm=new THREE.PMREMGenerator(renderer);
    const L=this.sun=new THREE.DirectionalLight(0xffffff,3);L.castShadow=true;L.shadow.mapSize.set(2048,2048);const c=L.shadow.camera;c.left=c.bottom=-34;c.right=c.top=34;c.near=1;c.far=130;L.shadow.bias=-.0003;L.shadow.normalBias=.03;L.shadow.radius=2.2;scene.add(L,L.target);
    scene.fog=new THREE.FogExp2(0xffffff,.0052);this.envEl=99}
  set(hour,p,force){ // hour 0..24
    const a=(hour-6.2)/24*Math.PI*2,el=Math.sin(a)*.86+.02,sx=Math.cos(a);this.el=el;
    let i=0;while(i<KEY.length-2&&el>KEY[i+1][0])i++;const A=KEY[i],B=KEY[i+1],t=clamp((el-A[0])/(B[0]-A[0]),0,1),mix=(k,c)=>c.setRGB(lerp(A[k][0],B[k][0],t),lerp(A[k][1],B[k][1],t),lerp(A[k][2],B[k][2],t));
    mix(1,this.u.uZen.value);mix(2,this.u.uHor.value);mix(3,this.u.uGlow.value);const S=this.sun;mix(4,S.color);S.intensity=lerp(A[5],B[5],t);
    const night=this.night=smooth(.04,-.14,el);this.u.uNight.value=night;const d=this.u.uSun.value;d.set(sx*.8,el,.42).normalize();
    this.u.uGnd.value.setRGB(.10,.105,.065).multiplyScalar(lerp(1.25,.12,night)*lerp(.6,1,smooth(0,.4,el)));
    this.scene.fog.color.copy(this.u.uHor.value).lerp(this.u.uZen.value,.22);this.scene.fog.density=lerp(.0048,.0068,smooth(.35,.02,Math.abs(el)));
    const l=night>.5?new THREE.Vector3(-.45,.62,-.5).normalize():d.clone().setY(Math.max(d.y,.13)).normalize();if(night>.02&&night<=.98)S.intensity*=Math.abs(night-.5)*2;
    // l'ombre suit le joueur, calée sur les texels
    if(p){const tx=68/2048*4;const px=Math.round(p.x/tx)*tx,pz=Math.round(p.z/tx)*tx;S.target.position.set(px,p.y,pz);S.position.copy(S.target.position).addScaledVector(l,70)}
    this.scene.environmentIntensity=lerp(A[6],B[6],t)*1.05;
    if(force||Math.abs(el-this.envEl)>.07){this.envEl=el;const old=this.rt;this.rt=this.pm.fromScene(this.env,0,.1,100,{size:128});this.scene.environment=this.rt.texture;old&&old.dispose()}
  }
}
// ------------------------------------------------------------------ eau
export async function makeWater(T,sky){
  const nt=await tex('tex/water_n.jpg',{srgb:false});
  const m=new THREE.ShaderMaterial({transparent:true,fog:true,uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),...sky.u,tW:{value:nt},tH:{value:T.hTex},uSC:{value:sky.sun.color}},
    vertexShader:`varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vec4 mvPosition=viewMatrix*w;gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader:SKY+`uniform sampler2D tW,tH,tZ;uniform vec3 uSC;varying vec3 vW;\n#include <fog_pars_fragment>
    void main(){vec2 p=vW.xz;float dist=length(cameraPosition-vW);vec2 uv=(p/${SIZE.toFixed(1)}+.5)*${(N/(N+1)).toFixed(6)}+${(.5/(N+1)).toFixed(6)};float h=(uv.x<0.||uv.x>1.||uv.y>1.)?-9.:texture2D(tH,uv).r;float swell=sin(uT*.7+p.y*.12+p.x*.03)*.09;float dep=max(0.,swell-h);
    vec3 n=texture2D(tW,p*.035+uT*vec2(.012,.02)).xyz+texture2D(tW,p*.083-uT*vec2(.021,-.013)).xyz+texture2D(tW,p*.21+uT*vec2(-.03,.034)).xyz;n=n/1.5-1.;float far=1./(1.+dist*.012);vec3 N=normalize(vec3(n.x*.55*far,1.,n.y*.55*far));
    vec3 V=normalize(cameraPosition-vW);float f=.025+.975*pow(1.-max(dot(N,V),0.),5.);vec3 R=reflect(-V,N);R.y=abs(R.y);vec3 sk=skyBase(R);
    float day=1.-uNight*.93;vec3 deep=vec3(.012,.075,.105)*day,shal=vec3(.10,.30,.29)*day*(.5+.5*max(uSun.y+.2,0.));vec3 body=mix(shal,deep,1.-exp(-dep*.55));
    vec3 H=normalize(V+uSun);float sp=pow(max(dot(N,H),0.),420.)*7.*day;vec3 c=mix(body,sk,f)+uSC*sp;
    float fn=texture2D(tZ,p*.09+uT*.012).r+texture2D(tZ,p*.31-uT*.02).g*.6;float line=dep-.10-.22*(.5+.5*sin(uT*.85+p.x*.12+fn*3.));float foam=smoothstep(.16,.0,abs(line))*smoothstep(.55,.95,fn)+smoothstep(.12,.0,dep)*smoothstep(.6,.95,fn);foam+=smoothstep(.98,1.16,fn)*.12*smoothstep(.0,3.,dep);
    c=mix(c,vec3(.88,.92,.93)*(day*.95+.04),clamp(foam,0.,.85));float al=clamp(1.-exp(-dep*1.7)+f*.6+foam,0.,.985);al*=smoothstep(0.,.05,dep);gl_FragColor=vec4(c,al);
    #include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n}`});
  const w=new THREE.Mesh(new THREE.PlaneGeometry(1400,700,1,1).rotateX(-Math.PI/2),m);w.position.set(0,0,430-50);w.renderOrder=2;return w}
// montagnes lointaines
export function makeRange(sky,noise){
  const p=[],q=[],ix=[],n=220;for(let r=0;r<3;r++){const R=330+r*110,o=p.length/3;for(let i=0;i<=n;i++){const a=Math.PI*(.88+1.24*i/n),x=Math.cos(a)*R,z=Math.sin(a)*R*1.0;const e=smooth(0,.09,i/n)*smooth(1,.91,i/n);const h=(26+r*34+fbm(i*.12+r*31,r*7,4)*(70+r*62)+fbm(i*.5,r*3+9,2)*16)*e;p.push(x,-12,z,x*1.12,h,z*1.12);q.push(0,r,1,r)}for(let i=0;i<n;i++){const a=o+i*2;ix.push(a,a+2,a+1,a+1,a+2,a+3)}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(q,2));g.setIndex(ix);
  const m=new THREE.ShaderMaterial({side:THREE.DoubleSide,fog:false,uniforms:{...sky.u},vertexShader:'varying vec2 vU;varying vec3 vP;void main(){vU=uv;vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:SKY+`uniform sampler2D tZ;varying vec2 vU;varying vec3 vP;void main(){vec3 d=normalize(vP);vec3 air=mix(uHor,uZen,.3);float n=texture2D(tZ,vec2(atan(vP.x,vP.z)*2.6,vP.y*.006)).r,n2=texture2D(tZ,vec2(atan(vP.x,vP.z)*9.,vP.y*.02)).g;float snow=smoothstep(92.,135.,vP.y+n*60.-n2*34.);vec3 rock=mix(vec3(.12,.15,.11),vec3(.27,.27,.29),smoothstep(20.,95.,vP.y+n*30.));float li=.55+.75*n2;vec3 c=mix(rock*li,vec3(.86,.9,.97)*(.6+.5*n2),snow)*(uHor*.9+.12)*(1.-uNight*.8);c=mix(c,air,.34+.14*vU.y+.25*smoothstep(60.,-10.,vP.y));gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`});
  const w=new THREE.Mesh(g,m);w.frustumCulled=false;w.renderOrder=-5;return w}
