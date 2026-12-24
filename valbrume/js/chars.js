// Personnages : avatars réalistes, animations capturées, visages vivants, animaux
import * as THREE from 'three';
import {GLTFLoader} from '../lib/loaders/GLTFLoader.js';
import {clone as skClone} from '../lib/utils/SkeletonUtils.js';
import {bin,tex,clamp,lerp,damp,angDiff,load} from './util.js';

let CLIPS={};
export async function loadAnims(){
  const b=await bin('assets/anims.bin'),n=new DataView(b).getUint32(0,true),H=JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,n))),o=4+n,nb=H.bones.length;
  for(const c of H.clips){const q=new Int16Array(b.slice(o+c.q,o+c.q+c.n*nb*8)),p=new Float32Array(b.slice(o+c.p,o+c.p+c.n*12)),t=Float32Array.from({length:c.n},(_,i)=>i/c.fps),tr=[];
    H.bones.forEach((bn,j)=>{if(/Nub/.test(bn))return;const v=new Float32Array(c.n*4);for(let i=0;i<c.n;i++)for(let k=0;k<4;k++)v[i*4+k]=q[(i*nb+j)*4+k]/32767;tr.push(new THREE.QuaternionKeyframeTrack(bn.replace(/ /g,'_')+'.quaternion',t,v))});
    tr.push(new THREE.VectorKeyframeTrack('Bip01_Pelvis.position',t,p));const k=new THREE.AnimationClip(c.name,-1,tr);k.root=c.root;k.speed=c.root/k.duration;CLIPS[c.name]=k}
}
const gl=new GLTFLoader(),protos={};
async function proto(name,animal){
  return protos[name]||(protos[name]=(async()=>{
    const d=`chars/${name}/`,buf=await bin('assets/'+d+'mesh.glb'),g=await new Promise((r,e)=>gl.parse(buf,'',r,e));
    const T=(f,s=true)=>tex(d+f,{srgb:s,flip:false,repeat:false,aniso:4});const kinds=new Set();g.scene.traverse(o=>o.isMesh&&kinds.add(o.material.name));const M={};
    if(animal)M.M_body=new THREE.MeshStandardMaterial({map:await T('body_c.jpg'),roughness:.9});
    else await Promise.all([...kinds].map(async k=>{
      if(k==='M_opacity')M[k]=new THREE.MeshStandardMaterial({map:await T('opacity.webp'),alphaTest:.34,alphaToCoverage:true,side:THREE.DoubleSide,roughness:.6});
      else{const h=k==='M_head',[c,n]=await Promise.all([T(h?'head_c.jpg':'body_c.jpg'),T(h?'head_n.jpg':'body_n.jpg',false)]);const m=M[k]=new THREE.MeshStandardMaterial({map:c,normalMap:n,roughness:h?.52:.84});
        // peau : lumière douce qui déborde un peu dans l'ombre, teinte sang
        if(h)m.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`#if NUM_DIR_LIGHTS>0
          float wr=clamp((dot(normal,directionalLights[0].direction)+.45)/1.45,0.,1.)-max(dot(normal,directionalLights[0].direction),0.);outgoingLight+=diffuseColor.rgb*directionalLights[0].color*wr*vec3(.10,.035,.02);
          #endif
          #include <opaque_fragment>`)}}
    }));
    g.scene.traverse(o=>{if(o.isMesh){o.material=M[o.material.name]||M.M_body;o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false}});return g.scene})())
}
const _q=new THREE.Quaternion(),_r=new THREE.Quaternion(),_v=new THREE.Vector3(),_w=new THREE.Vector3();
export function addRot(bone,axis,ang){bone.parent.getWorldQuaternion(_q).invert();_v.copy(axis).applyQuaternion(_q).normalize();bone.quaternion.premultiply(_r.setFromAxisAngle(_v,ang));bone.updateMatrixWorld(true)}

export class Human{
  static async make(name,sex){const h=new Human();h.sex=sex;h.name=name;h.root=new THREE.Group();h.mesh=skClone(await proto(name));h.root.add(h.mesh);
    h.b={};h.mesh.traverse(o=>{if(o.isBone)h.b[o.name.replace('Bip01_','')]=o});h.face=[];h.mesh.traverse(o=>{if(o.isMesh&&o.morphTargetDictionary)h.face.push(o)});
    h.mix=new THREE.AnimationMixer(h.mesh);h.act={};h.cur=null;h.blink=1+Math.random()*3;h.talk=0;h.f={blink:0,jaw:0,oh:0,eh:0,smile:.12,brow:0};h.lookW=0;h.lookYaw=0;h.lookPitch=0;h.play('idle');h.mix.update(Math.random()*2);return h}
  action(n){return this.act[n]||(this.act[n]=this.mix.clipAction(CLIPS[(this.sex==='f'&&CLIPS['f_'+n])?'f_'+n:'m_'+n]))}
  clip(n){return this.action(n).getClip()}
  play(n,{fade=.28,once=false,ts=1,sync=false}={}){const a=this.action(n);if(this.cur===a){a.timeScale=ts;return a}
    a.reset();a.enabled=true;a.timeScale=ts;a.setLoop(once?THREE.LoopOnce:THREE.LoopRepeat,once?1:Infinity);a.clampWhenFinished=once;if(sync&&this.cur)a.time=(this.cur.time/this.cur.getClip().duration%1)*a.getClip().duration;
    a.setEffectiveWeight(1);a.play();if(this.cur)this.cur.crossFadeTo(a,fade,false);this.cur=a;this.curN=n;return a}
  // locomotion : choisit marche / course / sprint et cale la cadence sur la vitesse réelle
  move(v){if(v<.12)return this.play('idle',{fade:.25});const w=this.clip('walk').speed,r=this.clip('run').speed,s=this.clip('sprint').speed;const n=v<(w+r)/2?'walk':v<(r+s)/2?'run':'sprint';this.play(n,{fade:.22,sync:this.curN!=='idle',ts:v/this.clip(n).speed})}
  lookAt(p){this.look=p}
  update(dt,near=true){this.mix.update(dt);if(!near)return;
    // regard
    let w=0;if(this.look){this.b.Head.getWorldPosition(_w);_v.copy(this.look).sub(_w);const yaw=Math.atan2(_v.x,_v.z),d=angDiff(this.root.rotation.y,yaw),pit=Math.atan2(_v.y,Math.hypot(_v.x,_v.z));if(Math.abs(d)<1.75){w=1;this.lookYaw=damp(this.lookYaw,clamp(d,-1.05,1.05),5,dt);this.lookPitch=damp(this.lookPitch,clamp(pit,-.4,.4),5,dt)}}
    this.lookW=damp(this.lookW,w,4,dt);if(this.lookW>.01){this.root.updateMatrixWorld(true);const up=new THREE.Vector3(0,1,0),ri=new THREE.Vector3(Math.cos(this.root.rotation.y),0,-Math.sin(this.root.rotation.y));addRot(this.b.Neck,up,this.lookYaw*.4*this.lookW);addRot(this.b.Head,up,this.lookYaw*.45*this.lookW);addRot(this.b.Head,ri,-this.lookPitch*.6*this.lookW)}
    // visage
    const f=this.f;this.blink-=dt;if(this.blink<0)this.blink=2+Math.random()*3.6;f.blink=this.blink<.16?Math.sin(this.blink/.16*Math.PI):0;const t=performance.now()/1000;this.talk=Math.max(0,this.talk-dt);const k=this.talk>0?1:0,a=Math.abs(Math.sin(t*9.3))*.6+Math.abs(Math.sin(t*14.7+1))*.4;
    f.jaw=damp(f.jaw,k*a*.42,18,dt);f.oh=damp(f.oh,k*clamp(Math.sin(t*6.1),0,1)*.55,16,dt);f.eh=damp(f.eh,k*clamp(Math.sin(t*7.7+2),0,1)*.6,16,dt);f.brow=damp(f.brow,k*clamp(Math.sin(t*1.3),0,1)*.5,4,dt);
    for(const m of this.face){const D=m.morphTargetDictionary,I=m.morphTargetInfluences;for(const n in f)if(D[n]!=null)I[D[n]]=f[n]}}
  hold(o,side='R'){this.b[side+'_Hand'].add(o)}
}
// ---------- animaux : squelette animé par le code ----------
const AX=new THREE.Vector3(1,0,0),AY=new THREE.Vector3(0,1,0);
export class Animal{
  static async make(name,pre){const h=new Animal();h.root=new THREE.Group();h.mesh=skClone(await proto(name,true));h.root.add(h.mesh);h.b={};h.mesh.updateMatrixWorld(true);h.mesh.traverse(o=>{if(o.isBone){const k=o.name.replace(pre+'_','');h.b[k]=o;const pq=o.parent.getWorldQuaternion(new THREE.Quaternion()).invert();o.userData={q:o.quaternion.clone(),x:AX.clone().applyQuaternion(pq),y:AY.clone().applyQuaternion(pq),p:o.position.clone()}}});h.t=Math.random()*9;h.ph=0;h.sp=0;h.eat=0;return h}
  r(n,x,y=0){const b=this.b[n];if(!b)return;b.quaternion.copy(b.userData.q);if(y)b.quaternion.premultiply(_r.setFromAxisAngle(b.userData.y,y));b.quaternion.premultiply(_r.setFromAxisAngle(b.userData.x,x))}
  update(dt,v=0,{wag=0,eat=0,stride=.95,peck=false}={}){this.t+=dt;this.sp=damp(this.sp,v,8,dt);this.ph+=dt*this.sp/stride*Math.PI*2;this.eat=damp(this.eat,eat,3,dt);const s=clamp(this.sp/2.2,0,1),run=clamp((this.sp-2.8)/2.5,0,1),A=.42*s+.22*run,p=this.ph,t=this.t;
    const leg=(a,ph,up,mid,low,front)=>{const sw=Math.sin(ph),li=Math.max(0,Math.cos(ph));this.r(a+'_'+up,-sw*A);this.r(a+'_'+mid,(front?-1:1)*li*A*1.1+(front?0:-.1*A));this.r(a+'_'+low,(front?1.1:-.7)*li*A)};
    const d=lerp(Math.PI,Math.PI*.35,run);leg('L',p,'UpperArm','Forearm','Hand',1);leg('R',p+d,'UpperArm','Forearm','Hand',1);leg('R',p+(run>.5?Math.PI*.9:.25),'Thigh','Calf','Foot',0);leg('L',p+Math.PI+.25-run*.6,'Thigh','Calf','Foot',0);
    const br=Math.sin(t*1.9)*.012;this.r('Spine1',br+Math.sin(p*2)*.03*s+run*Math.sin(p)*.12);const e=this.eat;const pk=peck?Math.max(0,Math.sin(t*5))*.35*e:Math.sin(t*3.2)*.04*e;this.r('Neck',e*.75+pk+Math.sin(p*2)*.04*s,Math.sin(t*.43)*.2*(1-s));this.r('Neck1',e*.45);this.r('Head',-e*.15+Math.sin(t*.71)*.06,Math.sin(t*.6+1)*.3*(1-s)*(1-e));
    this.r('Xtra_Mouth',(wag||run)?.16+Math.sin(t*9)*.05:0);const w=Math.sin(t*(wag?13:3))*(wag?.5:.12);this.r('Tail',-.15*s-wag*.35,w);this.r('Tail1',0,w*.7);this.r('Tail2',0,w*.6);this.r('Ear_L',Math.max(0,Math.sin(t*.9))**12*.4);
    this.mesh.position.y=Math.abs(Math.sin(p))*.035*s+run*Math.max(0,Math.sin(p))*.07}
}
