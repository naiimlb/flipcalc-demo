// Val-Brume : boucle de jeu, joueur, caméra, commandes
import * as THREE from 'three';
import {Terrain,Sky,makeWater,makeRange,coastZ,SIZE,HALF} from './terrain.js';
import {Collide,makeMats,buildVillage,buildFlora,makeGrass,wind} from './world.js';
import {loadAnims,Human,Animal,addRot} from './chars.js';
import {load,loadProps,clamp,lerp,smooth,damp,angDiff,rng} from './util.js';
import {setMats,make,glint,glowTex} from './props.js';
import * as UI from './ui.js';
import {$,el,ICON,svg,eur,toast,hint,big,fade} from './ui.js';
import * as SND from './audio.js';
import {sfx} from './audio.js';
import {Quests,NPCS,ITEMS,GEAR,RANKS,MISSIONS,need} from './missions.js';

const V3=THREE.Vector3,KEY='valbrume1',wait=s=>new Promise(r=>setTimeout(r,s*1000)),UP=new V3(0,1,0);
const touch=matchMedia('(pointer:coarse)').matches;if(!touch)document.body.classList.add('touchless');
// ---------- sauvegarde ----------
const blank=()=>({v:1,sex:'m',lvl:1,xp:0,money:0,inv:{},gear:{},done:[],q:null,job:null,timer:0,time:9.5,day:0,stats:{},dog:false,light:false,opt:{sound:true,music:true},pos:null});
let S=blank(),had=false;try{const j=JSON.parse(localStorage.getItem(KEY));if(j&&j.v===1){S=Object.assign(blank(),j);had=!!(S.pos||S.done.length)}}catch(e){}
Object.assign(SND.opt,S.opt);
// ---------- moteur ----------
UI.layout();
const R=new THREE.WebGLRenderer({canvas:$('#gl'),antialias:true,powerPreference:'high-performance'});R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.02;R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFShadowMap;R.shadowMap.autoUpdate=false;
let pr=Math.min(devicePixelRatio||1,2);const prMax=pr;const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(56,2,.12,1300);
function size(){UI.layout();R.setPixelRatio(pr);R.setSize(UI.view.w,UI.view.h,false);cam.aspect=UI.view.w/UI.view.h;cam.updateProjectionMatrix()}
addEventListener('resize',size);addEventListener('orientationchange',()=>setTimeout(size,250));size();
let T,C,sky,water,range,M,W,sp,grass,hero,Q;
const G={S,scene,npc:{},trees:[],stones:[],pos:new V3(),get time(){return S.time},busy:0,items:[]};window.VB=G;
const P={pos:G.pos,ry:Math.PI,v:0,vy:0,stam:1,step:0,lock:0};
const camS={yaw:0,pitch:.12,dist:3.7,cur:3.7,idle:0,mode:'title',fov:56};

// ---------- commandes ----------
const inp={x:0,y:0,run:false,keys:{}};let jid=null,jc=null,lid=null,lp=null;const J=$('#joy'),JK=J.querySelector('i');
const tz=$('#touch');
tz.addEventListener('pointerdown',e=>{e.preventDefault();SND.unlock();const p=UI.pt(e);try{tz.setPointerCapture(e.pointerId)}catch(_){}
  if(e.pointerType!=='mouse'&&p.x<UI.view.w*.42&&jid===null){jid=e.pointerId;const r=60;const bx=clamp(p.x,r+14,UI.view.w*.4),by=clamp(p.y,UI.view.h*.35,UI.view.h-r-8);jc={x:bx,y:by};J.style.left=bx-56+'px';J.style.top=by-56+'px';J.style.bottom='auto';J.classList.add('on');mv(p)}else if(lid===null){lid=e.pointerId;lp=p}});
const mv=p=>{let x=(p.x-jc.x)/48,y=(p.y-jc.y)/48,l=Math.hypot(x,y);if(l>1){x/=l;y/=l;if(l>1.7){jc.x+=(p.x-jc.x)*(1-1.7/l);jc.y+=(p.y-jc.y)*(1-1.7/l);J.style.left=jc.x-56+'px';J.style.top=jc.y-56+'px'}}inp.x=x;inp.y=y;JK.style.transform=`translate(${x*40}px,${y*40}px)`};
tz.addEventListener('pointermove',e=>{const p=UI.pt(e);if(e.pointerId===jid)mv(p);else if(e.pointerId===lid){camS.yaw-=(p.x-lp.x)*.0062;camS.pitch=clamp(camS.pitch+(p.y-lp.y)*.0045,-.42,1.15);camS.idle=0;lp=p}});
const up=e=>{if(e.pointerId===jid){jid=null;inp.x=inp.y=0;JK.style.transform='';J.classList.remove('on');J.style.left=J.style.top=J.style.bottom=''}else if(e.pointerId===lid)lid=null};for(const n of['pointerup','pointercancel','lostpointercapture'])tz.addEventListener(n,up);
for(const n of['touchstart','touchmove','gesturestart','contextmenu','dblclick'])document.addEventListener(n,e=>{if(e.cancelable&&!e.target.closest('button,.scroll'))e.preventDefault()},{passive:false});
$('#brun').addEventListener('pointerdown',e=>{e.preventDefault();inp.run=!inp.run;$('#brun').classList.toggle('on',inp.run);sfx.tap()});
$('#bact').addEventListener('pointerdown',e=>{e.preventDefault();SND.unlock();act()});
addEventListener('keydown',e=>{SND.unlock();if(e.repeat)return;inp.keys[e.code]=1;if(['Space','KeyE','Enter'].includes(e.code)){if(document.activeElement&&document.activeElement.closest('button')&&e.code!=='KeyE'&&!UI.mgOpen())return;e.preventDefault();if(UI.mgOpen())UI.mgTap();else if(G.busy)UI.sayNext();else act()}if(e.code==='Escape'){if(UI.panelOpen())UI.closePanel();else if(play&&!G.busy)pauseMenu()}if(e.code==='KeyM'&&play&&!G.busy)UI.panelOpen()?UI.closePanel():mapPanel();if(e.code==='KeyI'&&play&&!G.busy)UI.panelOpen()?UI.closePanel():bag()});
addEventListener('keyup',e=>inp.keys[e.code]=0);addEventListener('blur',()=>inp.keys={});
document.addEventListener('visibilitychange',()=>{SND.pause(document.hidden);if(document.hidden&&play)G.save()});addEventListener('pagehide',()=>play&&G.save());

// ---------- chargement ----------
let play=false;
load.cb=()=>{const f=load.done/Math.max(load.total,175);$('#load i').style.width=Math.min(100,f*100)+'%'};
async function boot(){
  if(!R.getContext())throw new Error('webgl');
  T=new Terrain();C=G.C=new Collide(T);await T.build();sky=new Sky(R,scene,T.noise);sky.set(16.5,{x:0,y:4,z:45},true);scene.add(T.group);
  const pw=makeWater(T,sky),pg=loadProps(),pm=makeMats(),pa=loadAnims();
  water=await pw;scene.add(water);range=makeRange(sky);scene.add(range);const Gm=await pg;M=await pm;setMats(M);W=buildVillage(C,M);scene.add(W.grp);
  // sapins à couper : placés avant la forêt pour réserver leur place
  sp=await buildFlora(C,Gm,scene,W.P);grass=makeGrass(T,touch?6200:7600);scene.add(grass);await pa;
  extras();
  const[hm,hf,ma]=await Promise.all([Human.make('hero_m','m'),Human.make('hero_f','f'),Human.make('maire','m')]);G.heroes={m:hm,f:hf};for(const h of[hm,hf]){scene.add(h.root);h.root.visible=false}
  for(const id in NPCS){const n=NPCS[id];const o=G.npc[id]={id,...n,pos:new V3(n.x??n.walk[0][0],0,n.z??n.walk[0][1]),ry:n.ry||0,ry0:n.ry||0,h:null,wi:0,wt:0};C.resolve(o.pos,.35);o.pos.y=C.ground(o.pos.x,o.pos.z)}
  attach(G.npc.maire,ma);
  setHero(S.sex);titleScene();loop();
  await wait(.25);$('#title').classList.add('ready');$('#load').classList.add('off');menu();later();
}
const attach=(n,h)=>{n.h=h;scene.add(h.root);h.root.position.copy(n.pos);h.root.rotation.y=n.ry;warm(h.root)};
const warm=o=>o.traverse(m=>{if(m.isMesh)for(const k of['map','normalMap'])if(m.material[k])R.initTexture(m.material[k])});
async function later(){ // les autres habitants arrivent pendant l'écran d'accueil, du plus proche au plus lointain
  for(const id of['capitaine','chef','epiciere','docteur','villageois','villageoise','bucheron','marin','archeo']){try{attach(G.npc[id],await Human.make(NPCS[id].f,NPCS[id].s))}catch(e){console.error(id,e)}await wait(.1)}
  try{G.goats=[];for(const[x,z,r]of[[42,27,1],[47,30,3],[45,24,5]]){const a=await Animal.make('chevre','goat');a.root.position.set(x,T.y(x,z),z);a.root.rotation.y=r;scene.add(a.root);G.goats.push({a,t:Math.random()*4,v:0,r})}
    G.hens=[];for(const[x,z,r]of[[-24,43,1],[-25,45,3],[27,45,5],[28,43.5,2]]){const a=await Animal.make('poule','chicken');a.root.position.set(x,T.y(x,z),z);a.root.rotation.y=r;scene.add(a.root);G.hens.push({a,t:Math.random()*4,v:0,r,x,z})}}catch(e){console.error(e)}
}
function setHero(sex){S.sex=sex;for(const k in G.heroes)G.heroes[k].root.visible=k===sex;const o=hero;hero=G.hero=G.heroes[sex];if(o&&o!==hero){hero.root.position.copy(o.root.position);hero.root.rotation.copy(o.root.rotation)}}
// ---------- décor vivant ----------
let fireS=[],smoke=[],gulls=[],flies,pl=[],beam,halo,fount,mapC,mapCtl;
function extras(){
  const P0=W.P;P0.lens&&(G.doorL=new V3(P0.light.x+Math.sin(Math.PI*1.22)*4.3,P0.light.y,P0.light.z+Math.cos(Math.PI*1.22)*4.3));G.doorL.y=C.ground(G.doorL.x,G.doorL.z);
  // feu, fumées
  const spr=(c,add,op)=>{const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex(),color:c,transparent:true,depthWrite:false,opacity:op,blending:add?THREE.AdditiveBlending:THREE.NormalBlending}));scene.add(s);return s};
  for(let i=0;i<9;i++){const s=spr(i%3?0xff7a1e:0xffc04a,true,.8);s.userData.o=i/9;fireS.push(s)}for(let i=0;i<8;i++){const s=spr(0x8d8f92,false,.12);s.userData={o:i/8,p:i<4?P0.fire:new V3(W.P.inn.x+1,W.P.inn.y+10.4,W.P.inn.z+3)};smoke.push(s)}
  // mouettes
  const gg=new THREE.BufferGeometry();gg.setAttribute('position',new THREE.Float32BufferAttribute([0,0,.28,0,0,-.22,.62,.0,-.02, 0,0,.28,-.62,0,-.02,0,0,-.22],3));gg.computeVertexNormals();const gm=new THREE.MeshStandardMaterial({color:0xf2f2ee,side:2,roughness:.9});for(let i=0;i<9;i++){const a=new THREE.Group();const l=new THREE.Mesh(gg.clone(),gm);a.add(l);a.userData={r:14+Math.random()*26,h:13+Math.random()*12,s:(.16+Math.random()*.12)*(i%2?1:-1),o:Math.random()*6,x:i<6?-14:120,z:i<6?118:110,l};scene.add(a);gulls.push(a)}
  // lucioles
  const n=70,p=new Float32Array(n*3),r=rng(3);for(let i=0;i<n*3;i++)p[i]=r();const fg=new THREE.BufferGeometry();fg.setAttribute('position',new THREE.BufferAttribute(p,3));flies=new THREE.Points(fg,new THREE.PointsMaterial({map:glowTex(),size:.16,color:0xd8ff8a,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0}));flies.frustumCulled=false;scene.add(flies);
  // lumières mobiles : deux lanternes les plus proches (l'une devient la lampe frontale)
  for(let i=0;i<2;i++){const l=new THREE.PointLight(0xffb469,0,15,1.6);scene.add(l);pl.push(l)}
  // faisceau du phare
  const bg=new THREE.CylinderGeometry(.5,7,110,20,1,true);bg.translate(0,-55,0);bg.rotateX(-Math.PI/2);beam=new THREE.Mesh(bg,new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:2,blending:THREE.AdditiveBlending,uniforms:{o:{value:0}},vertexShader:'varying float vZ;varying vec3 vN,vV;void main(){vZ=abs(position.z)/110.;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-p.xyz;gl_Position=projectionMatrix*p;}',fragmentShader:'uniform float o;varying float vZ;varying vec3 vN,vV;void main(){float f=pow(abs(dot(normalize(vN),normalize(vV))),1.6);gl_FragColor=vec4(vec3(1.,.88,.62)*o*f*pow(1.-vZ,1.7),1.);}'}));beam.position.copy(P0.lens);beam.frustumCulled=false;scene.add(beam);halo=spr(0xffe2a0,true,0);halo.position.copy(P0.lens);halo.scale.setScalar(7);
  // jets de la fontaine
  const fgm=new THREE.BufferGeometry(),fp=new Float32Array(220*3);fgm.setAttribute('position',new THREE.BufferAttribute(fp,3));fount=new THREE.Points(fgm,new THREE.PointsMaterial({map:glowTex(),size:.11,color:0xcfe4ea,transparent:true,opacity:.55,depthWrite:false}));fount.position.copy(P0.fountain);fount.frustumCulled=false;fount.userData.r=Array.from({length:220},()=>[Math.random(),Math.random()*6.283,Math.random()]);scene.add(fount);const wt=new THREE.Mesh(new THREE.CircleGeometry(2.08,28).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({color:0x2c4a4c,roughness:.06,metalness:.1,normalMap:null}));wt.position.copy(P0.fountain).y+=.12;scene.add(wt);
  // stèles
  const c=G.stoneC=new V3(-57,0,-93);c.y=T.y(c.x,c.z);[[2,-6.2,-2.2],[0,-2.6,-6],[3,3.2,-5.8],[1,6.4,-1.6]].forEach(([i,x,z])=>{const s=make.stele(i);const X=c.x+x,Z=c.z+z;s.position.set(X,T.y(X,Z),Z);s.rotation.y=Math.atan2(c.x-X,c.z+3-Z);s.userData.on=0;C.addCirc(X,Z,.6);scene.add(s);G.stones[i]=s});
  // sapins à couper autour du camp
  const cx=-106,cz=4;for(let i=0,a=.4;G.trees.length<6&&i<60;i++,a+=.62){const r=15.5+(i%3),x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;if(!C.free(x,z)||C.hitBox(x,T.y(x,z)+1,z,2)||T.normal(x,z).y<.78||G.trees.some(t=>Math.hypot(t.pos.x-x,t.pos.z-z)<6))continue;if([...C.circ].some(q=>Math.hypot(q.x-x,q.z-z)<2.2+q.r))continue;const y=T.y(x,z),s=.62;const it=sp.pin1.add(x,y-.1,z,s,a);const ci={x,z,r:.3};C.circ.push(ci);const st=make.souche();st.position.set(x,y,z);st.scale.setScalar(.8);st.visible=false;scene.add(st);
    const band=new THREE.Mesh(new THREE.CylinderGeometry(.215,.225,.12,12,1,true),new THREE.MeshStandardMaterial({color:0xd8382a,roughness:.7,side:2}));band.position.set(x,y+1.35,z);scene.add(band);const t={pos:new V3(x,y,z),it,ci,st,band,up:true,s,a};G.trees.push(t);
    G.item({at:t.pos,label:'Abattre',icon:'axe',r:1.45,exact:1,on:()=>t.up&&(S.gear.hache||(Q.live&&Q.live.st.k==='chop')),act:()=>chop(t)})}
  // sable, pêche
  G.fishP=new V3(W.P.pier.x+3.6,W.P.pier.y,W.P.pier.z1-1.2);G.item({at:G.fishP,label:'Pêcher',icon:'fish',r:2.4,exact:1,on:()=>S.gear.canne,act:fish});G.item({at:G.fishP,label:'Regarder l’horizon',icon:'eye',r:1.6,exact:1,on:()=>!S.gear.canne,act:()=>G.dialog(null,['moi:Ça mord, par ici. Avec une canne à pêche, je pourrais en vivre.'])});
  drawMap();
}
// ---------- carte ----------
function drawMap(){const n=400,c=document.createElement('canvas');c.width=c.height=n;const x=c.getContext('2d'),im=x.createImageData(n,n),d=im.data,m=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){const X=(i+.5)/n*SIZE-HALF,Z=(j+.5)/n*SIZE-HALF,h=T.y(X,Z),o=(j*n+i)*4,k=(((j/n*512)|0)*512+((i/n*512)|0))*4,ct=T.ctl;let q;if(h<-.05)q=m([98,146,150],[44,88,104],clamp(-h/6,0,1));else{q=h<2?[214,196,152]:m([139,152,92],[164,156,128],smooth(18,52,h));q=m(q,[70,96,62],ct[k+1]/255*.85);q=m(q,[222,204,166],ct[k]/255);q=m(q,[196,188,172],ct[k+2]/255);const s=(T.y(X-1.5,Z-1.5)-T.y(X+1.5,Z+1.5))*.085;q=q.map(v=>v*clamp(1-s,.62,1.28))}d[o]=q[0];d[o+1]=q[1];d[o+2]=q[2];d[o+3]=255}
  x.putImageData(im,0,0);const k=n/SIZE;x.fillStyle='#5b4334';for(const b of C.box){if(b.hw<1.8&&b.hd<1.8||b.hd<.5)continue;x.save();x.translate((b.x+HALF)*k,(b.z+HALF)*k);x.rotate(Math.atan2(-b.s,b.c));x.fillRect(-b.hw*k,-b.hd*k,b.hw*2*k,b.hd*2*k);x.restore()}
  const p=W.P.pier;x.fillStyle='#8a6b4c';x.fillRect((p.x-1.8+HALF)*k,(p.z0+HALF)*k,3.6*k,(p.z1-p.z0)*k);x.fillStyle='#c0392b';x.beginPath();x.arc((126+HALF)*k,(103+HALF)*k,3.4,0,7);x.fill();mapC=c}
const mini=$('#mini canvas').getContext('2d');let mt=0;
function minimap(dt){if((mt-=dt)>0)return;mt=.07;const c=mini,n=240,z=2.6;c.save();c.fillStyle='#2c5868';c.fillRect(0,0,n,n);c.translate(n/2,n/2);c.rotate(camS.yaw+Math.PI);c.scale(z,z);const k=SIZE/mapC.width;c.imageSmoothingEnabled=true;c.drawImage(mapC,-HALF-P.pos.x,-HALF-P.pos.z,mapC.width*k,mapC.height*k);
  const dot=(p,col,r)=>{c.fillStyle=col;c.beginPath();c.arc(p.x-P.pos.x,p.z-P.pos.z,r/z,0,7);c.fill()};for(const i in G.npc)dot(G.npc[i].pos,'#f4f0e6',4.5);if(S.gear.jumelles)for(const i of G.items)if(i.free)dot(i.pos,i.free==='cepe'?'#a55a2a':'#f2b632',4);
  const t=Q&&Q.target();c.restore();if(t){let a=t.x-P.pos.x,b=t.z-P.pos.z;const w=camS.yaw+Math.PI,co=Math.cos(w),si=Math.sin(w);let X=(a*co-b*si)*z,Y=(a*si+b*co)*z;const l=Math.hypot(X,Y);if(l>104){X*=104/l;Y*=104/l}c.fillStyle='#e9bd62';c.strokeStyle='#201703';c.lineWidth=3;c.save();c.translate(n/2+X,n/2+Y);c.rotate(.785);c.fillRect(-8,-8,16,16);c.strokeRect(-8,-8,16,16);c.restore()}
  c.save();c.translate(n/2,n/2);c.rotate(-(P.ry-camS.yaw)+0);c.fillStyle='#fff';c.strokeStyle='#14201a';c.lineWidth=3;c.beginPath();c.moveTo(0,-13);c.lineTo(9,10);c.lineTo(0,5);c.lineTo(-9,10);c.closePath();c.stroke();c.fill();c.restore();
  const u=$('#mini u'),q=camS.yaw+Math.PI;u.style.transform=`translate(${Math.sin(q)*39}px,${-Math.cos(q)*39}px)`}
function mapPanel(){sfx.tap();const pn=UI.panel(`<div class="map"><canvas width="1000" height="1000"></canvas><button class="x" aria-label="Fermer">${svg('x')}</button></div>`,{map:true,onClose:()=>G.busy--});G.busy++;const c=pn.querySelector('canvas').getContext('2d'),k=1000/SIZE;c.drawImage(mapC,0,0,1000,1000);const at=p=>[(p.x+HALF)*k,(p.z+HALF)*k];c.textAlign='center';c.lineJoin='round';
  if(S.gear.jumelles)for(const i of G.items)if(i.free){c.fillStyle=i.free==='cepe'?'#8a4319':'#f2b632';c.beginPath();c.arc(...at(i.pos),6,0,7);c.fill()}
  const tx=(s,x,z,sz=27)=>{c.font=sz+'px Marcellus';c.lineWidth=6;c.strokeStyle='rgba(20,28,22,.8)';c.fillStyle='#f4f0e6';c.strokeText(s,(x+HALF)*k,(z+HALF)*k);c.fillText(s,(x+HALF)*k,(z+HALF)*k)};tx('Val-Brume',0,18,34);tx('Port',-34,118);tx('Phare',126,95);tx('Chapelle',46,-20);tx('Camp de Bruno',-106,-14);tx('Ruines de Montaigle',-57,-124);
  for(const i in G.npc){const n=G.npc[i];if(n.walk)continue;const[x,y]=at(n.pos);c.fillStyle='#f4f0e6';c.strokeStyle='#14201a';c.lineWidth=3;c.beginPath();c.arc(x,y,7,0,7);c.fill();c.stroke()}
  const t=Q.target();if(t){const[x,y]=at(t);c.save();c.translate(x,y);c.rotate(.785);c.fillStyle='#e9bd62';c.strokeStyle='#201703';c.lineWidth=5;c.fillRect(-13,-13,26,26);c.strokeRect(-13,-13,26,26);c.restore()}
  const[x,y]=at(P.pos);c.save();c.translate(x,y);c.rotate(Math.PI-P.ry);c.fillStyle='#fff';c.strokeStyle='#14201a';c.lineWidth=5;c.beginPath();c.moveTo(0,-19);c.lineTo(13,14);c.lineTo(0,7);c.lineTo(-13,14);c.closePath();c.stroke();c.fill();c.restore()}
$('#mini').onclick=()=>play&&!G.busy&&mapPanel();$('#track').onclick=()=>play&&!G.busy&&mapPanel();$('#bpause').onclick=()=>play&&!G.busy&&pauseMenu();$('#bbag').onclick=()=>play&&!G.busy&&bag();

// ---------- objets interactifs ----------
G.item=o=>{const p=o.pos=new V3();if(o.at.isVector3)p.copy(o.at);else{p.set(o.at[0],0,o.at[1]);if(!o.exact)C.resolve(p,.5);p.y=C.ground(p.x,p.z)}o.r=o.r||1.7;o.icon=o.icon||'hand';
  if(o.what){o.m=make[o.what]();o.m.position.copy(p);o.m.rotation.y=(p.x*3)%6;if(o.what==='hache'){o.m.position.y+=.12;o.m.rotation.set(.35,1,.1)}if(o.what==='medaillon'){o.m.position.y+=1;o.spin=1}if(o.what==='fusible'){o.m.scale.setScalar(1.3)}scene.add(o.m);o.g=glint();o.g.position.copy(p);o.g.position.y+=o.what==='medaillon'?1:.32;scene.add(o.g)}G.items.push(o);return o};
G.drop=o=>{const i=G.items.indexOf(o);if(i>=0)G.items.splice(i,1);if(o.m)scene.remove(o.m);if(o.g)scene.remove(o.g)};
G.pick=async o=>{G.face(o.pos);const low=!['caisse','medaillon'].includes(o.what);await G.anim(low?'crouch':'work',low?.85:.6);sfx.pick();G.drop(o)};
G.face=p=>{P.ry=Math.atan2(p.x-P.pos.x,p.z-P.pos.z)};
G.anim=async(n,s)=>{G.busy++;P.v=0;hero.play(n,{fade:.2});await wait(s);G.busy--;hero.play('idle',{fade:.25})};G.wait=wait;
const count=()=>Object.values(S.inv).reduce((a,b)=>a+b,0),cap=()=>S.gear.sac?40:15;
G.full=()=>{if(count()<cap())return false;toast(`Sac plein (${cap()} objets). Vends chez <b>Mado</b>.`,1);sfx.miss();return true};
G.gain=(k,n=1)=>{S.inv[k]=(S.inv[k]||0)+n;toast(`+${n} ${ITEMS[k][0]} <b>${count()}/${cap()}</b>`);G.save()};
let heldO=null;const HOLD={hache:[[.0,.0,.05],[1.45,0,0]],pelle:[[0,0,.05],[1.45,0,0]],canne:[[0,0,.03],[.9,0,0]],detecteur:[[0,0,.05],[2.4,0,0]],colis:null};
G.hold=n=>{if(heldO){heldO.parent&&heldO.parent.remove(heldO);heldO=null}G.held=n;if(!n)return;heldO=make[n]();heldO.traverse(o=>o.isMesh&&(o.castShadow=true));scene.add(heldO)};
// place l'objet tenu dans la main (ou les bras) en coordonnées monde
const _a=new V3(),_b=new V3(),_c=new V3(),_q=new THREE.Quaternion();
function heldUpdate(){if(!heldO)return;const b=hero.b;b.R_Hand.getWorldPosition(_a);b.R_Forearm.getWorldPosition(_b);const fw=_c.set(Math.sin(P.ry),0,Math.cos(P.ry));if(G.held==='colis'){b.L_Hand.getWorldPosition(_b);heldO.position.copy(_a).lerp(_b,.5).addScaledVector(fw,.1);heldO.position.y-=.12;heldO.rotation.set(0,P.ry,0);return}
  const d=_a.clone().sub(_b).normalize();heldO.position.copy(_a).addScaledVector(d,.08);const dir=G.held==='canne'?fw.clone().multiplyScalar(.75).add(new V3(0,.85,0)):G.held==='detecteur'?fw.clone().multiplyScalar(.75).add(new V3(0,-.8,0)):d.clone().multiplyScalar(.35).add(fw.clone().multiplyScalar(.95)).add(new V3(0,swing.a>0?1.1-swing.a*1.9:.15,0));heldO.quaternion.setFromUnitVectors(UP,dir.normalize());heldO.quaternion.multiply(_q.setFromAxisAngle(UP,P.ry))}
// geste de frappe ajouté par-dessus l'animation
const swing={t:9,a:0,k:'chop'};
function pose(h){const ri=_c.set(-Math.cos(P.ry),0,Math.sin(P.ry)).clone();if(G.held==='colis'){for(const s of['L','R']){addRot(h.b[s+'_UpperArm'],ri,.35);addRot(h.b[s+'_Forearm'],ri,1.25)}return}
  if(G.held==='canne'||G.held==='detecteur'){addRot(h.b.R_UpperArm,ri,.35);addRot(h.b.R_Forearm,ri,G.held==='canne'?.62:.4);if(G.held==='canne'){addRot(h.b.L_UpperArm,ri,.32);addRot(h.b.L_Forearm,ri,.6)}return}
  if(!swing.on)return;const t=swing.t;let a=t<.0?0:t<.13?-1+2*(t/.13):t<.3?1:1-2*smooth(.3,.85,t);swing.a=(a+1)/2;const d=swing.k==='dig'?.5:1;addRot(h.b.Spine1||h.b.Spine,ri,-.18-.38*swing.a);for(const s of['R','L']){addRot(h.b[s+'_UpperArm'],ri,(1.75-1.15*swing.a)*d);addRot(h.b[s+'_Forearm'],ri,(.95-.6*swing.a))}}
const chips=[];function puff(p,c,n=10,up=2){const g=new THREE.BoxGeometry(.05,.02,.07),m=new THREE.MeshStandardMaterial({color:c,roughness:1});for(let i=0;i<n;i++){const o=new THREE.Mesh(g,m);o.position.copy(p);scene.add(o);chips.push({o,v:new V3((Math.random()-.5)*3,up*(.6+Math.random()),(Math.random()-.5)*3),t:.9})}}
G.game=async({title,hits,speed,anim,at,size,miss})=>{G.busy++;swing.on=true;swing.t=.3;swing.k=anim;camS.mode='work';camS.at=at;UI.hud(false);const r=await UI.timing({title,hits,speed,size,miss,onHit:(n,perf)=>{swing.t=0;setTimeout(()=>{anim==='dig'?sfx.dig():sfx.chop();puff(_a.clone().copy(at).setY(at.y+(anim==='dig'?.1:1)),anim==='dig'?0x4a3420:0xd9ab6b,perf?16:9);if(G.onhit)G.onhit(perf)},110)},onMiss:()=>{swing.t=0;setTimeout(()=>sfx.chop(false),110)}});await wait(.25);swing.on=false;swing.a=0;camS.mode='play';UI.hud(true);G.busy--;return r};
async function chop(t){const quest=Q.live&&Q.live.st.k==='chop';if(!quest&&G.full())return;const d=_a.copy(P.pos).sub(t.pos).setY(0).normalize().clone();P.pos.x=t.pos.x+d.x*.95;P.pos.z=t.pos.z+d.z*.95;G.face(t.pos);G.hold('hache');G.onhit=()=>{t.shake=1};const ok=await G.game({title:'Frappe quand le curseur est dans la zone verte',hits:5,speed:.95+S.lvl*.03,anim:'chop',at:t.pos});G.onhit=null;
  if(ok){G.busy++;t.up=false;t.it.on=false;t.band.visible=false;t.st.visible=true;t.ci.r=0;sfx.fall();const g=new THREE.Group();for(const m of sp.pin1.n){const i=new THREE.InstancedMesh(m.geometry,m.material,1);i.setMatrixAt(0,new THREE.Matrix4().makeScale(t.s,t.s,t.s));i.castShadow=true;i.frustumCulled=false;g.add(i)}g.position.copy(t.pos);g.position.y+=.3;scene.add(g);sp.pin1.update(cam.position.x,cam.position.z,0,0);const ax=new V3(-d.z,0,d.x),q0=new THREE.Quaternion().setFromAxisAngle(UP,t.a);let a=0,w=.12;await new Promise(r=>{G.tick=dt=>{w+=dt*(.25+a*2.6);a+=w*dt;if(a>1.5){a=1.5;G.tick=null;camS.shake=.5;puff(t.pos,0x6b5a3a,18,3);r()}g.quaternion.setFromAxisAngle(ax,-a).multiply(q0)}});await wait(.7);G.tick=null;let k=1;G.tick=dt=>{k-=dt*1.4;g.position.y-=dt*1.6;if(k<=0){scene.remove(g);G.tick=null}};G.busy--;t.day=S.day;if(!Q.chopped()){G.gain('bois',3);G.xp(8,true)}}
  G.hold(null)}
async function fish(){if(G.full())return;const w=[P.pos.x,W.P.pier.z1+3];G.face({x:G.fishP.x+.4,z:w[1]});G.busy++;G.hold('canne');hero.play('idle');camS.mode='work';camS.at=new V3(G.fishP.x,W.P.pier.y+.2,w[1]);UI.hud(false);sfx.splash();const r=await UI.reflex({wait:2+Math.random()*4.5,title:'Patience… touche l’écran quand ça mord',go:'Ça mord !'});let got=null;
  if(r==='ok'){G.busy--;got=await UI.timing({title:'Remonte la ligne : touche dans la zone verte',hits:3,speed:1.25,size:.26,miss:3,onHit:()=>sfx.splash(),onMiss:()=>sfx.miss()});G.busy++}camS.mode='play';UI.hud(true);G.busy--;G.hold(null);
  if(got){const q=Math.random()+S.lvl*.008,k=q>.95?'homard':q>.72?'bar':q>.4?'maquereau':'sardine';sfx.win();G.gain(k);G.xp(k==='homard'?30:10,true);S.stats.fish=(S.stats.fish||0)+1}else{toast(r==='tot'?'Trop tôt ! <b>Attends la touche.</b>':'Le poisson s’est <b>échappé</b>.',1);sfx.miss()}}
// détecteur de métaux
let dt0=0;function detector(dt){if(!S.gear.detecteur||S.q||G.busy||!Q||!Q.buried||S.job){if(G.held==='detecteur')G.hold(null);return}let b=null,d=22;for(const o of Q.buried){if(S.dug.includes(o.i))continue;const e=Math.hypot(o.p.x-P.pos.x,o.p.z-P.pos.z);if(e<d){d=e;b=o}}if(!b){if(G.held==='detecteur')G.hold(null);G.dig=null;return}if(G.held!=='detecteur'&&!G.held)G.hold('detecteur');if((dt0-=dt)<0){dt0=.12+d*.075;sfx.beep(1-d/22)}G.dig=d<1.4?b:null}
async function digUp(b){if(G.full())return;G.hold('pelle');G.face(b.p);const ok=await G.game({title:'Creuse : touche dans la zone verte',hits:4,speed:1,anim:'dig',at:b.p});G.hold(null);if(ok){S.dug.push(b.i);const k=b.k>.86?'bague':b.k>.5?'boucle':'piece';const m=make.tas();m.position.copy(b.p);scene.add(m);setTimeout(()=>scene.remove(m),6e4);sfx.win();G.gain(k);G.xp(15,true)}G.dig=null}
G.chest=async p=>{G.busy++;const c=make.coffre();c.position.copy(p);c.position.y-=.75;c.rotation.y=P.ry+Math.PI;scene.add(c);const m=make.tas();m.position.copy(p);m.scale.setScalar(1.35);scene.add(m);camS.mode='work';camS.at=p;sfx.stone();let t=0;await new Promise(r=>G.tick=d=>{t+=d;c.position.y=p.y-.75+smooth(0,1.6,t)*.72;c.userData.lid.rotation.x=-smooth(1.8,2.8,t)*1.9;if(t>3){G.tick=null;r()}});sfx.win();const g=glint();g.scale.setScalar(3);g.position.copy(p).y+=.5;scene.add(g);await wait(1);G.busy--;await G.dialog(null,['moi:De l’or… et une enveloppe à mon nom. L’écriture d’Émile.']);camS.mode='play';scene.remove(g);S.chest=[p.x,p.z]};
G.lens=async()=>{G.busy++;UI.hud(false);sfx.tap();const r=await UI.lens();if(r){await fade(true);S.light=true;S.time=21.3;sky.set(S.time,P.pos,true);await wait(.5);const l=W.P.light;camS.mode='shot';camS.from=new V3(l.x-34,l.y+5,l.z-26);camS.at=new V3(l.x,l.y+13,l.z);await fade(false);sfx.horn();await wait(3.4);await fade(true);camS.mode='play';await fade(false)}UI.hud(true);G.busy--;return r};
G.party=()=>{G.partyT=90;S.time=Math.max(S.time,20.2);let i=0;for(const id of['maire','capitaine','chef','docteur','epiciere','bucheron','archeo','marin']){const n=G.npc[id],a=-.9+i*.62;n.pos.set(Math.cos(a)*6.2,0,45+Math.sin(a)*6.2);C.resolve(n.pos,.4);n.pos.y=C.ground(n.pos.x,n.pos.z);n.ry=n.ry0=Math.atan2(P.pos.x-n.pos.x,P.pos.z-n.pos.z);n.party=1;n.h&&n.h.play(i%3?'cheer':'wave',{fade:.4});i++}sfx.bell();setTimeout(()=>hint('La vallée est à toi. Livraisons, pêche, coupe de bois et trésors continuent.',9),7000)};

// ---------- progression ----------
G.track=(a,b)=>{$('#tname').textContent=a;$('#ttext').textContent=b};
const hudStat=()=>{$('#lvl').textContent=S.lvl;$('#money').textContent=eur(S.money);$('#xpring').style.strokeDasharray=clamp(S.xp/need(S.lvl)*100,0,100)+' 200';$('#rank').textContent=rank()};
const rank=(l=S.lvl)=>{let r=RANKS[0];for(const k of RANKS)if(l>=k[0])r=k;return r[S.sex==='f'?2:1]};
G.money=n=>{const a=S.money;S.money+=n;if(n>0){sfx.coin();S.stats.won=(S.stats.won||0)+n;const m=$('#money');m.classList.remove('up');void m.offsetWidth;m.classList.add('up')}let i=0;const iv=setInterval(()=>{i++;$('#money').textContent=eur(lerp(a,S.money,i/14));if(i>=14){clearInterval(iv);hudStat()}},35)};
G.xp=(n,q)=>{S.xp+=n;let u=false;while(S.xp>=need(S.lvl)){S.xp-=need(S.lvl);S.lvl++;u=true}hudStat();if(u){const l=S.lvl,b=l*5;S.money+=b;P.stam=1;setTimeout(()=>sfx.level(),300);big(`Niveau ${l}`,`${rank(l)} · endurance et vitesse en hausse · <b>+${eur(b)}</b>`).then(hudStat);if(hero&&!G.busy)hero.play('cheer',{once:true})}};
let sv=0;G.save=()=>{if(!play&&!G.ok)return;S.pos=[P.pos.x,P.pos.z,P.ry];S.opt=SND.opt;try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};

// ---------- dialogues filmés ----------
let dq=Promise.resolve();G.dialog=(...a)=>dq=dq.catch(()=>{}).then(()=>talkScene(...a));
const talkScene=async(id,lines,choices)=>{G.busy++;P.v=0;inp.x=inp.y=0;const n=id&&G.npc[id];UI.hud(false);UI.bars(true);if(hint)hint('');
  if(n){const d=_a.copy(P.pos).sub(n.pos).setY(0);if(d.lengthSq()<.01)d.set(0,0,1);d.normalize();const x=n.pos.x+d.x*1.55,z=n.pos.z+d.z*1.55;if(C.free(x,z,.2)){P.pos.x=x;P.pos.z=z}G.face(n.pos);n.ry=Math.atan2(d.x,d.z);n.talk=1;camS.side=C.hitBox(n.pos.x+d.x+d.z*1.2,n.pos.y+1.4,n.pos.z+d.z-d.x*1.2)?-1:1}
  hero.play('idle');let r=0;const e=S.sex==='f'?'e':'';
  for(let i=0;i<lines.length;i++){const m=lines[i].match(/^(\w+):([\s\S]*)$/),w=m[1],tx=m[2].replace(/\{e\}/g,e),me=w==='moi',h=me?hero:n&&n.h;camS.mode='talk';camS.who=me?hero.root:n&&n.h&&n.h.root;camS.h=h;camS.me=me;camS.cut=1;const pit=me?(S.sex==='f'?1.35:.95):NPCS[w].s==='f'?1.3:.8;const dur=tx.length*.017;if(h){h.talk=dur;h.f.smile=/!/.test(tx)?.35:.1;if(!me)h.play(Math.random()<.5?'talk1':'talk2',{fade:.35});else h.play('idle')}
    r=await UI.say(me?'Toi':NPCS[w].n,tx,{choices:i===lines.length-1?choices:null,onChar:()=>sfx.type(pit)});if(h){h.talk=0;if(!me)h.play('idle',{fade:.4})}}
  UI.sayEnd();UI.bars(false);UI.hud(true);if(n){n.talk=0;camS.yaw=P.ry+Math.PI*0}camS.mode='play';camS.cut=1;G.busy--;return r};

// ---------- chien ----------
G.ensureDog=(follow,p)=>{const go=()=>{if(p){G.dog.a.root.position.set(p.x,C.ground(p.x,p.z),p.z)}else if(G.dog.a.root.position.distanceTo(P.pos)>25)G.dog.a.root.position.set(P.pos.x-1.5,P.pos.y,P.pos.z-1);G.dog.follow=!!follow;G.dog.a.root.visible=true};if(G.dog)return go();if(G.dogP)return G.dogP.then(go);G.dogP=Animal.make('chien','dog').then(a=>{scene.add(a.root);warm(a.root);G.dog={a,v:0,ry:0,follow:false};go()}).catch(e=>console.error(e))};
G.dogMet=async()=>{G.busy++;P.v=0;await G.dogP;const d=G.dog.a.root.position;G.face(d);sfx.bark();camS.mode='work';camS.at=d.clone();hero.play('crouch');G.dog.wag=1;await wait(1.8);G.busy--;await G.dialog(null,['moi:Brume ! Te voilà. Doucement… On rentre à la maison.']);G.dog.follow=true;camS.mode='play'};
function dogUpdate(dt){const D=G.dog;if(!D)return;const r=D.a.root,p=r.position;let v=0;if(D.follow){const dx=P.pos.x-p.x,dz=P.pos.z-p.z,d=Math.hypot(dx,dz);if(d>45){p.set(P.pos.x-Math.sin(P.ry)*4,0,P.pos.z-Math.cos(P.ry)*4)}if(d>2.3||(D.go&&d>1.7)){D.go=1;v=clamp((d-1.2)*1.9,1,7.4);D.ry+=angDiff(D.ry,Math.atan2(dx,dz))*Math.min(1,dt*7);const q=_a.set(p.x+Math.sin(D.ry)*v*dt,p.y,p.z+Math.cos(D.ry)*v*dt);C.resolve(q,.28);p.x=q.x;p.z=q.z}else D.go=0}p.y=damp(p.y,Math.max(C.ground(p.x,p.z),-.25),14,dt);r.rotation.y=D.ry;D.v=damp(D.v,v,8,dt);D.a.update(dt,D.v,{wag:D.v<.6||D.wag?1:0});r.visible=p.distanceTo(cam.position)<90}

// ---------- panneaux ----------
const ro=(ic,n,d,b)=>`<div class="it">${svg(ic)}<div><strong>${n}</strong><small>${d}</small></div>${b||''}</div>`;
G.shop=async()=>{const n=G.npc.epiciere;const k=await G.dialog('epiciere',['epiciere:'+['Entre, entre ! Tu cherches quelque chose, ou tu vends ?','Tiens, te revoilà ! Qu’est-ce que je te sers ?'][S.stats.shop?1:0]],['Voir la boutique','Au revoir']);if(k)return;S.stats.shop=1;shopPanel('buy')};
function shopPanel(tab){G.busy++;const back=()=>{G.busy--;G.save()};const draw=()=>{const sell=Object.keys(ITEMS).filter(k=>S.inv[k]>0),tot=sell.reduce((a,k)=>a+S.inv[k]*ITEMS[k][1],0);
    const body=tab==='buy'?`<div class="list">${Object.entries(GEAR).map(([k,g])=>ro(g[2],g[0],g[3],S.gear[k]?'<span class="own">Acheté</span>':`<button class="btn" data-b="${k}" ${S.money<g[1]?'disabled':''}>${eur(g[1])}</button>`)).join('')}</div>`
      :tab==='sell'?(sell.length?`<div class="list">${sell.map(k=>ro(ITEMS[k][2],`${ITEMS[k][0]} × ${S.inv[k]}`,`${eur(ITEMS[k][1])} pièce`,`<button class="btn alt" data-s="${k}">+${eur(S.inv[k]*ITEMS[k][1])}</button>`)).join('')}</div><div class="row"><button class="btn" data-all>Tout vendre : ${eur(tot)}</button></div>`:'<p>Ton sac est vide. Cèpes, arnica, bûches, poissons et vieux objets : j’achète tout.</p>')
      :`<p>Un colis, une adresse, un délai. Plus c’est loin, mieux c’est payé.</p><div class="row"><button class="btn" data-job ${S.q||S.job?'disabled':''}>${S.job?'Livraison en cours':S.q?'Termine d’abord ta mission':'Prendre une livraison'}</button></div>`;
    const p=UI.panel(`<header><h2>Chez Mado</h2><div class="tabs">${[['buy','Acheter'],['sell','Vendre'],['job','Livraisons']].map(([a,b])=>`<button data-t="${a}" class="${a===tab?'on':''}">${b}</button>`).join('')}</div><b>${eur(S.money)}</b></header><div class="scroll">${body}</div>`,{onClose:back});
    p.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{sfx.tap();tab=b.dataset.t;draw()});p.querySelectorAll('[data-b]').forEach(b=>b.onclick=()=>{const k=b.dataset.b,g=GEAR[k];S.gear[k]=1;S.money-=g[1];hudStat();sfx.coin();toast(`${g[0]} : <b>acheté</b>`);G.save();draw()});
    const sellK=k=>{const v=S.inv[k]*ITEMS[k][1];delete S.inv[k];return v};p.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{G.money(sellK(b.dataset.s));G.save();draw()});const a=p.querySelector('[data-all]');if(a)a.onclick=()=>{G.money(sell.reduce((s,k)=>s+sellK(k),0));G.save();draw()};const j=p.querySelector('[data-job]');if(j)j.onclick=()=>{UI.closePanel();Q.startJob()}};draw()}
function bag(){sfx.tap();G.busy++;const it=Object.keys(ITEMS).filter(k=>S.inv[k]>0),ge=Object.keys(GEAR).filter(k=>S.gear[k]);const p=UI.panel(`<header><h2>Mon sac</h2><span>${count()}/${cap()} objets</span><b>${eur(S.money)}</b></header><div class="scroll"><div class="bar"><i style="width:${S.xp/need(S.lvl)*100}%"></i></div><p>Niveau ${S.lvl}, ${rank().toLowerCase()} · encore ${need(S.lvl)-S.xp} XP avant le niveau ${S.lvl+1}</p><h5>Trouvailles</h5>${it.length?`<div class="list">${it.map(k=>ro(ITEMS[k][2],`${ITEMS[k][0]} × ${S.inv[k]}`,`${eur(ITEMS[k][1])} pièce chez Mado`)).join('')}</div>`:'<p>Rien pour l’instant. Les cèpes poussent en forêt, l’arnica dans les prés.</p>'}<h5>Équipement</h5>${ge.length||S.gear.hache?`<div class="list">${S.gear.hache?ro('axe','Hache de Bruno','Coupe les sapins marqués du camp.'):''}${ge.map(k=>ro(GEAR[k][2],GEAR[k][0],GEAR[k][3])).join('')}</div>`:'<p>Mado vend de quoi t’équiper, sur la place.</p>'}<h5>Missions</h5><div class="list">${MISSIONS.map((m,i)=>S.done.includes(m.id)?ro('check',m.t,`+${eur(m.eur)}`):S.q&&S.q.id===m.id?ro('map',m.t,'En cours'):i===S.done.length?ro('talk',m.t,`Parle à ${NPCS[m.by].n}`):'').join('')}</div></div>`,{onClose:()=>G.busy--})}
function pauseMenu(){sfx.tap();G.busy++;const o=SND.opt,sw=(k,n)=>`<div class="set"><span>${n}</span><button class="btn alt" data-o="${k}">${o[k]?'Activé':'Coupé'}</button></div>`;const p=UI.panel(`<header><h2>Pause</h2></header><div class="scroll">${sw('sound','Sons et ambiance')}${sw('music','Musique')}<div class="set"><span>Débloquer mon personnage<br><small>Revenir sur la place du village</small></span><button class="btn alt" data-home>Place</button></div><div class="row"><button class="btn" data-go>Reprendre</button><button class="btn alt" data-new>Recommencer à zéro</button></div></div>`,{onClose:()=>{G.busy--;G.save()}});p.querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>{o[b.dataset.o]=!o[b.dataset.o];b.textContent=o[b.dataset.o]?'Activé':'Coupé';SND.apply();sfx.tap()});p.querySelector('[data-go]').onclick=()=>UI.closePanel();p.querySelector('[data-home]').onclick=()=>{UI.closePanel();P.pos.set(2,0,40);P.pos.y=C.ground(2,40)};const nw=p.querySelector('[data-new]');nw.onclick=()=>{if(nw.dataset.s){play=false;G.ok=false;try{localStorage.removeItem(KEY)}catch(e){}location.reload()}else{nw.dataset.s=1;nw.textContent='Tout effacer ? Touche encore'}}}

// ---------- accueil ----------
function titleScene(){camS.mode='title';P.pos.set(3.4,0,55);P.pos.y=C.ground(3.4,55);P.ry=-1.0;hero.root.position.copy(P.pos);hero.root.rotation.y=P.ry}
function menu(){const m=$('#menu');m.classList.remove('off');const pick=()=>{m.innerHTML=`<p>Qui débarque à Val-Brume ?</p><div class="who"><button data-h="m">Lui</button><button data-h="f">Elle</button></div><button class="btn">Commencer l’aventure</button>`;const up=()=>m.querySelectorAll('[data-h]').forEach(b=>b.classList.toggle('on',b.dataset.h===S.sex));m.querySelectorAll('[data-h]').forEach(b=>b.onclick=()=>{SND.unlock();sfx.tap();setHero(b.dataset.h);hero.play('wave',{once:true});setTimeout(()=>hero.play('idle'),2600);up()});up();m.querySelector('.btn').onclick=()=>{const x=S.sex,o=SND.opt;Object.assign(S,blank(),{sex:x,opt:o});start(true)}};
  if(had){m.innerHTML=`<p>Niveau ${S.lvl}, ${eur(S.money)}, ${S.done.length} mission${S.done.length>1?'s':''} sur ${MISSIONS.length}</p><div class="row"><button class="btn">Continuer</button><button class="btn alt">Nouvelle partie</button></div>`;const[a,b]=m.querySelectorAll('.btn');a.onclick=()=>start(false);b.onclick=()=>{sfx.tap();pick()}}else pick()}
async function start(fresh){SND.unlock();sfx.tap();if(document.documentElement.requestFullscreen&&touch)document.documentElement.requestFullscreen().then(()=>screen.orientation&&screen.orientation.lock&&screen.orientation.lock('landscape')).catch(()=>{});
  await fade(true);$('#title').classList.add('out');setTimeout(()=>$('#title').classList.add('off'),700);
  if(fresh||!S.pos){const p=W.P.pier;P.pos.set(p.x,p.y,p.z0+13);P.ry=Math.PI;S.time=8.6}else{P.pos.set(S.pos[0],0,S.pos[1]);P.ry=S.pos[2]||0}P.pos.y=C.ground(P.pos.x,P.pos.z);camS.yaw=P.ry;camS.pitch=.14;camS.mode='play';camS.cut=1;hero.play('idle');sky.set(S.time,P.pos,true);
  Q=G.Q=new Quests(G);G.ok=true;if(S.dog)G.ensureDog(true);if(S.chest){const c=make.coffre();c.position.set(S.chest[0],T.y(...S.chest),S.chest[1]);c.userData.lid.rotation.x=-1.9;scene.add(c)}hudStat();$('#hud').classList.remove('off');Q.start();if(S.job)G.hold('colis');lod=0;await wait(.35);if(fresh)G.busy++;play=true;await fade(false);if(fresh)G.busy--;
  if(fresh){G.busy++;const n=G.npc.capitaine;while(!n.h)await wait(.2);n.pos.set(P.pos.x+.5,P.pos.y,P.pos.z-1.9);n.ry=0;sfx.horn();await wait(1);G.busy--;await Q.talk('capitaine');G.save();n.back=1;hint(touch?'Pouce gauche pour marcher, pouce droit pour regarder. Pousse à fond pour trotter.':'ZQSD ou flèches pour marcher, souris pour regarder, Maj pour courir, E pour agir.',9)}}

// ---------- action contextuelle ----------
let near=null;function findAct(){let b=null,s=1e9;const f=(p,r,o)=>{const dx=p.x-P.pos.x,dz=p.z-P.pos.z,d=Math.hypot(dx,dz);if(d>r||Math.abs(p.y-P.pos.y)>2.2)return;const a=Math.abs(angDiff(P.ry,Math.atan2(dx,dz))),k=d+a*.5;if(k<s){s=k;b=o}};
  for(const i of G.items)if(!i.on||i.on())f(i.pos,i.r,i);for(const id in G.npc){const n=G.npc[id];if(n.h)f(n.pos,2.5,n.act||(n.act={label:'Parler',icon:'talk',act:()=>Q.talk(id)}))}if(G.dig)b={label:'Creuser',icon:'dig',act:()=>digUp(G.dig)};
  if(b!==near||(b&&b.label!==findAct.l)){near=b;findAct.l=b&&b.label;const e=$('#bact');e.classList.toggle('off',!b);if(b){e.querySelector('path').setAttribute('d',ICON[b.icon]);e.querySelector('span').textContent=b.label}}}
function act(){if(!play||G.busy||UI.panelOpen())return;if(near){sfx.tap();const n=near;Promise.resolve(n.act()).catch(e=>{console.error(e);G.busy=0;UI.hud(true);camS.mode='play'})}}

// ---------- mise à jour ----------
const surf=()=>C.onPlat?'bois':(()=>{const x=P.pos.x,z=P.pos.z,k=(clamp((z+HALF)/SIZE*512|0,0,511)*512+clamp((x+HALF)/SIZE*512|0,0,511))*4;return T.ctl[k+2]>120?'pierre':P.pos.y<2.1?'sable':'herbe'})();
function player(dt){let x=inp.x,y=inp.y;const k=inp.keys;if(k.KeyW||k.KeyZ||k.ArrowUp)y-=1;if(k.KeyS||k.ArrowDown)y+=1;if(k.KeyA||k.KeyQ||k.ArrowLeft)x-=1;if(k.KeyD||k.ArrowRight)x+=1;let m=Math.min(1,Math.hypot(x,y));if(G.busy||UI.panelOpen())m=0;
  const run=(inp.run||k.ShiftLeft||k.ShiftRight)&&m>.5&&!P.tired&&G.held!=='colis';const boost=(S.gear.chaussures?1.15:1)*(1+Math.min(S.lvl-1,10)*.012);let sp0=m<.12?0:m<.75?lerp(1,1.9,(m-.12)/.63):3.7;if(run)sp0=6.1;if(!touch&&m&&!run)sp0=3.4;sp0*=boost;
  const cap=1+Math.min(S.lvl-1,10)*.1;if(run){P.stam-=dt/(9*cap);if(P.stam<=0){P.tired=1;P.stam=0}}else{P.stam=Math.min(1,P.stam+dt/(m?7:4));if(P.stam>.35)P.tired=0}const sb=$('#stam');sb.classList.toggle('on',P.stam<.995);sb.classList.toggle('low',!!P.tired);sb.firstChild.style.width=P.stam*100+'%';
  if(m>.12){const a=camS.yaw+Math.atan2(-x,-y);P.ry+=angDiff(P.ry,a)*Math.min(1,dt*(P.v>4?8:11))}
  P.v=damp(P.v,sp0,sp0>P.v?6:10,dt);if(P.v>.05){const ox=P.pos.x,oz=P.pos.z,n=T.normal(ox,oz,_b),fx=Math.sin(P.ry),fz=Math.cos(P.ry),up=-(n.x*fx+n.z*fz);const sl=C.onPlat?1:clamp(1-up*.55,.45,1.12);const st=P.v*dt*sl;const ok=(a,b)=>{if(!C.free(a,b,.28)||Math.abs(a)>192||b<-192)return false;const g=C.ground(a,b);if(g<-.55)return false;const e=T.normal(a,b,_c);return C.onPlat||e.y>.6||g<=P.pos.y+.02};let nx=ox+fx*st,nz=oz+fz*st;if(!ok(nx,nz)){if(ok(nx,oz))nz=oz;else if(ok(ox,nz))nx=ox;else{nx=ox;nz=oz}}P.pos.x=nx;P.pos.z=nz;C.resolve(P.pos,.32);for(const id in G.npc){const q=G.npc[id].pos,dx=P.pos.x-q.x,dz=P.pos.z-q.z,d=Math.hypot(dx,dz);if(d<.62&&d>.01){P.pos.x+=dx/d*(.62-d);P.pos.z+=dz/d*(.62-d)}}if(!C.free(P.pos.x,P.pos.z,.2)||C.ground(P.pos.x,P.pos.z)<-.6){P.pos.x=ox;P.pos.z=oz}const mv=Math.hypot(P.pos.x-ox,P.pos.z-oz)/dt;P.rv=damp(P.rv||0,mv,12,dt);P.step+=mv*dt;const sl2=P.v>5?1.35:P.v>2.6?1.05:.74;if(P.step>sl2){P.step=0;C.ground(P.pos.x,P.pos.z);sfx.step(surf())}}else P.rv=damp(P.rv||0,0,14,dt);
  const gy=C.ground(P.pos.x,P.pos.z);if(P.pos.y>gy+.05){P.vy-=14*dt;P.pos.y=Math.max(gy,P.pos.y+P.vy*dt,P.v>.1&&P.pos.y-gy<.45?damp(P.pos.y,gy,14,dt):-99)}else{P.vy=0;P.pos.y=damp(P.pos.y,gy,18,dt)}
  if(!G.busy){if(P.rv>.15)hero.move(P.rv);else if(hero.curN!=='idle'&&!['cheer','wave'].includes(hero.curN))hero.play('idle',{fade:.22});else if(['cheer','wave'].includes(hero.curN)&&(!hero.cur.isRunning()||P.v>.2))hero.play('idle')}
  hero.root.position.copy(P.pos);hero.root.rotation.y+=angDiff(hero.root.rotation.y,P.ry)*Math.min(1,dt*14)}
const _t=new V3(),_e=new V3(),cp=new V3(),ct=new V3();
function camera(dt){const m=camS.mode;let k=camS.cut?1:1-Math.exp(-9*dt);camS.shake=Math.max(0,(camS.shake||0)-dt);let fov=56;
  if(m==='title'){const t=performance.now()/1000,a=P.ry-.02+Math.sin(t*.09)*.10;_e.set(P.pos.x+Math.sin(a)*3.0,P.pos.y+1.42,P.pos.z+Math.cos(a)*3.0);_t.set(P.pos.x,P.pos.y+1.18,P.pos.z);const rx=Math.cos(a)*-1.0,rz=Math.sin(a)*1.0;_e.x+=rx*-.0;_t.x+=Math.cos(a)*-.95;_t.z-=Math.sin(a)*-.95;fov=38;k=1}
  else if(m==='talk'&&camS.h){const h=camS.h;h.b.Head.getWorldPosition(_t);const a=h.root.rotation.y+(camS.side||1)*(camS.me?-.42:.42),d=1.22;_t.y=h.root.position.y+(h.sex==='f'?1.56:1.67);_e.set(_t.x+Math.sin(a)*d,_t.y+.03,_t.z+Math.cos(a)*d);if(!camS.cut&&camS.lt)_t.lerp(camS.lt,.9);camS.lt=(camS.lt||new V3()).copy(_t);_t.y-=.13;fov=36;k=camS.cut?1:1-Math.exp(-4*dt)}
  else if(m==='work'){const a=P.ry+2.25;_t.copy(P.pos).lerp(camS.at,.5);_t.y=P.pos.y+.62;_e.set(P.pos.x+Math.sin(a)*3.3,P.pos.y+1.75,P.pos.z+Math.cos(a)*3.3);_e.y=Math.max(_e.y,T.y(_e.x,_e.z)+.5);k=1-Math.exp(-4.5*dt)}
  else if(m==='shot'){_e.copy(camS.from);_t.copy(camS.at);k=1}
  else{const kc=inp.keys;if(P.v>.5&&lid===null){camS.idle+=dt;if(camS.idle>1.1){const d=angDiff(camS.yaw,P.ry);if(Math.abs(d)<2.5)camS.yaw+=d*Math.min(1,dt*.75)*smooth(1.1,2,camS.idle);camS.pitch=damp(camS.pitch,.16,.5,dt)}}
    const y=camS.yaw,p=camS.pitch,sh=.34;const tx=P.pos.x-Math.cos(y)*sh,ty=P.pos.y+1.5,tz1=P.pos.z+Math.sin(y)*sh;const dx=-Math.sin(y)*Math.cos(p),dy=Math.sin(p),dz=-Math.cos(y)*Math.cos(p);let D=camS.dist;for(let s=.35;s<=camS.dist;s+=.22){const a=tx+dx*s,b=ty+dy*s,c=tz1+dz*s;if(C.hitBox(a,b,c,.22)||T.y(a,c)>b-.22||(C.blocked(a,c)&&s>.8)){D=Math.max(.45,s-.25);break}}
    camS.cur=D<camS.cur?damp(camS.cur,D,22,dt):damp(camS.cur,D,3.2,dt);if(camS.cut)camS.cur=D;const d=camS.cur;_t.set(tx,ty,tz1);_e.set(tx+dx*d,ty+dy*d,tz1+dz*d);fov=56+smooth(4.5,6.5,P.rv||0)*6;k=camS.cut?1:1-Math.exp(-16*dt)}
  if(k===1){cp.copy(_e);ct.copy(_t)}else{cp.lerp(_e,k);ct.lerp(_t,k);if(m==='play'){const dx=P.pos.x-(camS.px??P.pos.x),dz=P.pos.z-(camS.pz??P.pos.z)}}
  camS.cut=0;cam.position.copy(cp);if(camS.shake)cam.position.y+=Math.sin(performance.now()*.06)*.05*camS.shake;cam.lookAt(ct);camS.fov=m==='play'?damp(camS.fov,fov,4,dt):fov;if(Math.abs(cam.fov-camS.fov)>.02){cam.fov=camS.fov;cam.updateProjectionMatrix()}
  // le héros s'efface si la caméra est collée
  hero.root.visible=!(m==='play'&&camS.cur<.75)&&!(m==='talk'&&!camS.me&&cam.position.distanceTo(_a.copy(P.pos).setY(cam.position.y))<.45)}
const fr=new THREE.Frustum(),fm=new THREE.Matrix4(),sph=new THREE.Sphere(new V3(),1.3);
function npcs(dt){fm.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);fr.setFromProjectionMatrix(fm);for(const id in G.npc){const n=G.npc[id];if(!n.h)continue;const d=n.pos.distanceTo(P.pos),h=n.h;let v=0;
    if(n.back&&!G.busy&&d>22){n.back=0;n.pos.set(n.x,0,n.z);C.resolve(n.pos,.35);n.pos.y=C.ground(n.pos.x,n.pos.z);n.ry=n.ry0}
    if(n.walk&&!n.talk){if(n.wt>0){n.wt-=dt}else if(d<2&&!G.busy){n.wt=1}else{const w=n.walk[n.wi],dx=w[0]-n.pos.x,dz=w[1]-n.pos.z,e=Math.hypot(dx,dz);if(e<.6){n.wi=(n.wi+1)%n.walk.length;n.wt=Math.random()<.5?2+Math.random()*5:0}else{v=1.35;n.ry+=angDiff(n.ry,Math.atan2(dx,dz))*Math.min(1,dt*4);n.pos.x+=Math.sin(n.ry)*v*dt;n.pos.z+=Math.cos(n.ry)*v*dt;C.resolve(n.pos,.33);n.pos.y=damp(n.pos.y,C.ground(n.pos.x,n.pos.z),12,dt)}}if(!G.busy||h.curN==='walk'||v)h.move(v)}
    else if(!n.walk&&!n.talk&&!n.party){if(d>7)n.ry+=angDiff(n.ry,n.ry0)*Math.min(1,dt*2);else if(d<3.2&&!n.back)n.ry+=angDiff(n.ry,Math.atan2(P.pos.x-n.pos.x,P.pos.z-n.pos.z))*Math.min(1,dt*2.4);if(d<9&&d>6&&!n.hi&&Q&&Q.mark(id)){n.hi=1;h.play('wave',{once:true})}if(d>25)n.hi=0;if(h.curN==='wave'&&!h.cur.isRunning())h.play('idle');if(h.curN==='idle'&&h.sex==='m'&&Math.random()<dt*.04&&!n.i2){n.i2=6;h.play('idle2',{fade:.6})}if(n.i2&&(n.i2-=dt)<=0){n.i2=0;h.play('idle',{fade:.6})}}
    if(n.party&&G.partyT<=0){n.party=0;h.play('idle')}
    h.root.position.copy(n.pos);h.root.rotation.y+=angDiff(h.root.rotation.y,n.ry)*Math.min(1,dt*6);sph.center.copy(n.pos).y+=.9;const cd=n.pos.distanceTo(cam.position),vis=cd<75&&(fr.intersectsSphere(sph)||cd<9);h.root.visible=vis;h.look=d<6||n.talk?_e.copy(hero.root.position).setY(P.pos.y+(hero.sex==='f'?1.58:1.68)).clone():null;if(vis&&(cd<30||((fc+id.length)&1)))h.update(cd<30?dt:dt*2,cd<14);
    // repère au-dessus de la tête
    if(!n.mk){n.mk=new THREE.Mesh(new THREE.OctahedronGeometry(.11),new THREE.MeshStandardMaterial({color:0xe9a92f,emissive:0xd98a10,emissiveIntensity:.9,roughness:.35}));n.mk.scale.y=1.6;scene.add(n.mk)}n.mk.visible=!!Q&&play&&!G.busy&&!!Q.mark(id)&&cd<70;if(n.mk.visible){n.mk.position.copy(n.pos).y+=2.15+Math.sin(tm*2.4)*.05;n.mk.rotation.y=tm*1.6}}
  if(G.partyT>0){G.partyT-=dt;for(const i in G.npc){const n=G.npc[i];if(n.party&&n.h&&!n.talk&&!n.h.cur.isRunning())n.h.play('cheer')}if(G.partyT<=0)for(const i in G.npc)G.npc[i].back=1}
  const an=(L,o)=>{if(L)for(const g of L){const p=g.a.root.position,cd=p.distanceTo(cam.position);g.a.root.visible=cd<60;if(cd>60)continue;if((g.t-=dt)<0){g.t=2+Math.random()*5;g.v=Math.random()<.4?.55:0;g.e=!g.v&&Math.random()<.75;g.r+=Math.random()*3-1.5}if(g.v){g.a.root.rotation.y+=angDiff(g.a.root.rotation.y,g.r)*dt*2;const r=g.a.root.rotation.y;_a.set(p.x+Math.sin(r)*g.v*dt,p.y,p.z+Math.cos(r)*g.v*dt);C.resolve(_a,.4);if(Math.hypot(_a.x-(g.x??45),_a.z-(g.z??28))>(g.x?3:6))g.r=Math.atan2((g.x??45)-_a.x,(g.z??28)-_a.z);p.set(_a.x,T.y(_a.x,_a.z),_a.z)}g.a.update(dt,g.v,{eat:g.e?1:0,...o})}};an(G.goats,{stride:.6});an(G.hens,{stride:.25,peck:true})}
let tm=0,lod=0,ly=0,fc=0;
function ambient(dt){const n=sky.night,P0=W.P;M.glass.emissiveIntensity=n*1.3;M.lamp.emissiveIntensity=n*5;
  for(const s of fireS){const t=(tm*1.1+s.userData.o)%1,p=P0.fire;s.position.set(p.x+Math.sin(tm*5+s.userData.o*40)*.13*(1-t),p.y+.12+t*.95,p.z+Math.cos(tm*4+s.userData.o*30)*.13*(1-t));s.scale.setScalar(.75*(1-t)+.12);s.material.opacity=.85*(1-t)}for(const s of smoke){const t=(tm*.13+s.userData.o)%1,p=s.userData.p;s.position.set(p.x+t*1.8+Math.sin(tm+s.userData.o*9)*.2,p.y+.8+t*5,p.z);s.scale.setScalar(.7+t*2.6);s.material.opacity=.13*(1-t)*Math.min(1,t*6)}
  for(const g of gulls){const u=g.userData,a=tm*u.s+u.o;g.position.set(u.x+Math.cos(a)*u.r,u.h+Math.sin(tm*.4+u.o)*2,u.z+Math.sin(a)*u.r*.8);g.rotation.set(0,-a+(u.s>0?0:Math.PI),u.s>0?.3:-.3);const f=Math.sin(tm*6+u.o)*.28*(Math.sin(tm*.5+u.o)>.1?1:.12),q=u.l.geometry.attributes.position;q.setY(2,f);q.setY(4,f);q.needsUpdate=true}
  flies.visible=n>.3;if(flies.visible){flies.material.opacity=n*(.5+.3*Math.sin(tm*2));flies.position.set(Math.round(P.pos.x/8)*8-14,T.y(P.pos.x,P.pos.z)+.3,Math.round(P.pos.z/8)*8-14);flies.scale.set(28,2.2,28);flies.rotation.y=Math.sin(tm*.1)*.04}
  if(P.pos.distanceTo(fount.position)<60){const q=fount.geometry.attributes.position;fount.userData.r.forEach(([o,a,s],i)=>{const t=(tm*.9+o)%1,v=.55+s*.5;q.setXYZ(i,Math.cos(a)*v*t*1.25,2.15+1.5*t-3.6*t*t,Math.sin(a)*v*t*1.25)});q.needsUpdate=true}
  // lanternes proches
  const L=[...P0.lamps].sort((a,b)=>a.distanceToSquared(P.pos)-b.distanceToSquared(P.pos));const hd=S.gear.lampe&&play&&n>.2;pl[0].position.copy(L[0]);pl[0].intensity=n*26;pl[0].color.set(0xffb469);if(P.pos.distanceTo(P0.fire)<18){pl[0].position.copy(P0.fire).y+=.9;pl[0].intensity=(4+n*22)*(.85+.15*Math.sin(tm*13)*Math.sin(tm*7));pl[0].color.set(0xff8a3a)}
  if(hd){pl[1].position.set(P.pos.x+Math.sin(P.ry)*2.6,P.pos.y+2,P.pos.z+Math.cos(P.ry)*2.6);pl[1].color.set(0xfff2d8);pl[1].intensity=n*20}else{pl[1].position.copy(L[1]);pl[1].color.set(0xffb469);pl[1].intensity=n*26}
  const on=S.light?1:0;beam.material.uniforms.o.value=on*(.05+.42*n);beam.visible=!!on;beam.rotation.y=tm*.5;halo.material.opacity=on*(.25+.75*n);
  for(const s of G.stones){const g=s.userData.glow;const t=s.userData.on||S.done.includes('m8')?2.6:0;g.emissiveIntensity=damp(g.emissiveIntensity,t,4,dt)}
  for(const i of G.items){if(!i.m)continue;const d=i.pos.distanceTo(P.pos),v=d<60;i.m.visible=v;i.g.visible=v&&(i.quest?d<45:d<13);if(i.g.visible){i.g.material.opacity=(.35+.3*Math.sin(tm*3+i.pos.x))*(i.quest?1:.6);i.g.scale.setScalar(i.quest?.8:.45)}if(i.spin)i.m.rotation.y=tm*1.5}
  for(const t of G.trees){if(!t.up&&S.day!==t.day&&t.pos.distanceTo(P.pos)>30){t.up=true;t.it.on=true;t.st.visible=false;t.ci.r=.3}t.band.visible=t.up&&(S.gear.hache||Q&&Q.live&&Q.live.st.k==='chop')}
  for(let i=chips.length-1;i>=0;i--){const c=chips[i];c.t-=dt;c.v.y-=9*dt;c.o.position.addScaledVector(c.v,dt);c.o.rotation.x+=dt*9;c.o.rotation.z+=dt*7;if(c.t<0){scene.remove(c.o);chips.splice(i,1)}}
  if(G.tick)G.tick(dt)}
function hud3(){const e=$('#mark'),t=!G.busy&&Q&&Q.target();if(!t){e.style.display='none';return}const d=t.distanceTo(P.pos);if(d<2.6){e.style.display='none';return}_a.copy(t).y+=2.5;_a.project(cam);let x=_a.x,y=-_a.y;const back=_a.z>1;if(back){x=-x;y=1}const mx=.86,my=.62;const s=Math.max(Math.abs(x)/mx,Math.abs(y)/my,back?1:0);if(s>1||back){const q=1/Math.max(s,.001);x*=q;y*=q}e.style.display='block';e.style.transform=`translate(${(x+1)/2*UI.view.w}px,${(y+1)/2*UI.view.h}px) translate(-50%,-50%)`;e.lastChild.textContent=Math.round(d)+' m'}
let last=0,acc=0,af=0,slow=0,ut=0;
function frame(now){const dt=Math.min(.05,(now-last)/1000||.016);last=now;tm+=dt;fc++;wind.value+=dt;sky.u.uT.value+=dt;
  if(play){player(dt);if(!UI.panelOpen()&&!G.busy){S.time+=dt/45;if(S.time>=24){S.time-=24;S.day++;Q.free()}}if(Q)Q.update(dt);detector(dt);if((ut-=dt)<0){ut=.12;if(!G.busy)findAct();const h=Math.floor(S.time),mi=Math.floor((S.time-h)*6)*10;$('#clock').textContent=`${h} h ${String(mi).padStart(2,'0')}`;const q=$('#timer');q.style.display=S.timer>0?'block':'none';if(S.timer>0){q.textContent=`${Math.floor(S.timer/60)}:${String(Math.floor(S.timer%60)).padStart(2,'0')}`;q.classList.toggle('low',S.timer<20)}}if((sv+=dt)>12){sv=0;G.save()}}
  sky.set(play?S.time:16.5,P.pos);swing.t+=dt;hero.look=G.busy&&camS.mode==='talk'&&!camS.me&&camS.h?camS.h.root.position.clone().setY(camS.h.root.position.y+1.6):!play?cam.position.clone():null;hero.update(dt,true);hero.root.updateMatrixWorld(true);pose(hero);heldUpdate();camera(dt);npcs(dt);dogUpdate(dt);ambient(dt);
  sky.dome.position.copy(cam.position);range.position.set(cam.position.x*.8,0,cam.position.z*.8);grass.userData.uP.value.copy(P.pos);
  const f=cam.getWorldDirection(_a),fy=Math.atan2(f.x,f.z);if((lod-=dt)<0||Math.abs(angDiff(ly,fy))>.22){lod=.4;ly=fy;const l=Math.hypot(f.x,f.z)||1;for(const k in sp)sp[k].update(cam.position.x,cam.position.z,f.x/l,f.z/l)}
  R.shadowMap.needsUpdate=(fc&1)===0||pr===prMax&&!touch;R.render(scene,cam);
  if(play){minimap(dt);hud3();SND.tick(dt,{sea:smooth(60,8,coastZ(P.pos.x)-P.pos.z),night:sky.night,forest:T.forest(P.pos.x,P.pos.z),fire:smooth(16,3,P.pos.distanceTo(W.P.fire))})}else SND.tick(dt,{sea:.1,night:0,forest:.3,fire:0});
  // résolution adaptative
  acc+=now-(frame.l||now);frame.l=now;if(++af>=50){const a=acc/af;acc=af=0;if(document.hidden)return;if(a>25&&pr>.9){if(++slow>=2){slow=0;pr=Math.max(.9,pr-.2);size();if(pr<1.35){sky.sun.shadow.mapSize.set(1024,1024);sky.sun.shadow.map&&(sky.sun.shadow.map.dispose(),sky.sun.shadow.map=null);grass.geometry.instanceCount=3800}}}else slow=0}}
G.dbg={P,camS,inp,cam,R,scene,get Q(){return Q},get sky(){return sky},get T(){return T},get W(){return W},get hero(){return hero},swing,shopPanel,mapPanel,bag,get play(){return play},get pr(){return pr},set pr(v){pr=v;size()},act,near:()=>near,frame:n=>{for(let i=0;i<n;i++)frame(last+33)}};
function loop(){last=performance.now();const l=n=>{if(!G.stop)frame(n);requestAnimationFrame(l)};requestAnimationFrame(l)}
boot().catch(e=>{console.error(e);$('#load span').textContent=/webgl/i.test(String(e))?'Ce navigateur ne gère pas la 3D (WebGL).':'Le chargement a échoué. Vérifie ta connexion puis recharge la page.'});
