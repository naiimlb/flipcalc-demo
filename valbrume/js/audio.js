// Son entièrement synthétisé : ambiance, pas, effets, musique
import {clamp,smooth} from './util.js';
let A=null,out,mus,noiseB,wind,sea,crick,fire;export const opt={sound:true,music:true};
const now=()=>A.currentTime;
export function unlock(){
  if(A){if(A.state!=='running')A.resume().catch(()=>{});return}
  const C=window.AudioContext||window.webkitAudioContext;if(!C)return;A=new C();
  const cp=A.createDynamicsCompressor();cp.connect(A.destination);out=A.createGain();out.gain.value=opt.sound?.8:0;out.connect(cp);mus=A.createGain();mus.gain.value=opt.music?.34:0;
  // réverbération simple pour la musique
  const cv=A.createConvolver(),ir=A.createBuffer(2,A.sampleRate*2.6,A.sampleRate);for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,2.6)}cv.buffer=ir;const wet=A.createGain();wet.gain.value=.55;mus.connect(cp);mus.connect(cv);cv.connect(wet);wet.connect(cp);
  noiseB=A.createBuffer(1,A.sampleRate*3,A.sampleRate);const d=noiseB.getChannelData(0);let b=0;for(let i=0;i<d.length;i++){const w=Math.random()*2-1;b=(b+.03*w)/1.03;d[i]=w*.35+b*4}
  const loop=(type,f,q)=>{const s=A.createBufferSource();s.buffer=noiseB;s.loop=true;const fl=A.createBiquadFilter();fl.type=type;fl.frequency.value=f;fl.Q.value=q;const g=A.createGain();g.gain.value=0;s.connect(fl);fl.connect(g);g.connect(out);s.start(0,Math.random()*2);return{g:g.gain,f:fl.frequency}};
  wind=loop('lowpass',420,.4);sea=loop('lowpass',620,.3);crick=loop('bandpass',4700,22);fire=loop('bandpass',900,.6);
}
export function apply(){if(!A)return;out.gain.setTargetAtTime(opt.sound?.8:0,now(),.1);mus.gain.setTargetAtTime(opt.music?.34:0,now(),.3)}
export function pause(p){if(A)p?A.suspend().catch(()=>{}):A.resume().catch(()=>{})}
const env=(g,a,d,v)=>{const t=now();g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+d)};
function tone(f,d,v=.2,{type='sine',a=.005,to=0,at=0,dest=out}={}){if(!A||A.state!=='running')return;const o=A.createOscillator(),g=A.createGain(),t=now()+at;o.type=type;o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(to,t+d);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+d);o.connect(g);g.connect(dest);o.start(t);o.stop(t+a+d+.05)}
function burst(f,d,v,{type='bandpass',q=1,at=0,to=0}={}){if(!A||A.state!=='running')return;const s=A.createBufferSource(),fl=A.createBiquadFilter(),g=A.createGain(),t=now()+at;s.buffer=noiseB;fl.type=type;fl.frequency.setValueAtTime(f,t);if(to)fl.frequency.exponentialRampToValueAtTime(to,t+d);fl.Q.value=q;g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);s.connect(fl);fl.connect(g);g.connect(out);s.start(t,Math.random()*2);s.stop(t+d+.05)}
export const sfx={
  step(s){const k=.8+Math.random()*.4;s==='bois'?(tone(150*k,.07,.16,{type:'triangle',to:80}),burst(700*k,.05,.12)):s==='pierre'?(burst(1900*k,.045,.16,{q:.8}),tone(190*k,.03,.05)):s==='sable'?burst(900*k,.13,.13,{q:.5}):burst(1300*k,.1,.11,{q:.5,to:600})},
  tap(){tone(660,.05,.07,{type:'triangle'})},type(p=1){tone(190*p*(1+Math.random()*.18),.035,.035,{type:'triangle'})},
  coin(){tone(1318,.09,.14,{type:'triangle'});tone(1760,.35,.16,{type:'triangle',at:.08})},
  pick(){tone(520,.1,.14,{type:'triangle'});tone(780,.16,.14,{type:'triangle',at:.07})},
  chop(ok=true){tone(ok?120:220,.11,.4,{type:'triangle',to:50});burst(ok?800:2600,.09,ok?.55:.25,{q:.7});if(ok)burst(2300,.05,.25)},
  fall(){burst(500,1.5,.35,{q:.4,to:180});for(let i=0;i<8;i++)burst(1200+Math.random()*1600,.05,.2,{at:.1*i+Math.random()*.08});tone(58,.7,.6,{at:1.45,to:30});burst(260,.7,.6,{type:'lowpass',at:1.45})},
  dig(){burst(700,.2,.35,{q:.5,to:300});tone(90,.09,.2,{type:'triangle'})},splash(){burst(1400,.5,.35,{q:.4,to:400})},
  beep(k){tone(500+k*900,.06,.11,{type:'square'})},miss(){tone(200,.18,.16,{type:'sawtooth',to:110})},
  bark(){for(const at of[0,.24]){tone(520,.12,.3,{type:'sawtooth',to:260,at});burst(900,.11,.35,{q:1.4,at})}},bleat(){tone(430,.5,.07,{type:'sawtooth',to:380})},
  stone(){burst(220,1.6,.6,{type:'lowpass'});tone(48,1.5,.35)},bell(){for(const[f,v]of[[392,.2],[790,.1],[1180,.05]])tone(f,2.6,v)},horn(){tone(98,2.4,.28,{type:'sawtooth',a:.2});tone(147,2.4,.16,{type:'sawtooth',a:.2})},
  quest(){[392,523,659].forEach((f,i)=>tone(f,.5,.15,{type:'triangle',at:i*.12}))},
  win(){[523,659,784,1047].forEach((f,i)=>tone(f,.7,.17,{type:'triangle',at:i*.13}));tone(262,1.3,.13,{at:.4})},
  level(){[392,494,587,784,988,1175].forEach((f,i)=>tone(f,.9,.15,{type:'triangle',at:i*.09}));for(const f of[196,294,392])tone(f,2,.1,{at:.5,a:.1})}
};
// ambiance suivant le lieu et l'heure ; musique générative calme
let nb=2,nm=3,ch=0,bar=0;const CH=[[57,64,69,72,76],[53,60,65,69,72],[48,55,60,64,67],[55,62,67,71,74]],hz=m=>440*2**((m-69)/12);
export function tick(dt,{sea:s,night,forest,fire:f,mood=0}){
  if(!A||A.state!=='running')return;const t=now();wind.g.setTargetAtTime(.05+.03*Math.sin(t*.21)+.025*Math.sin(t*.57),t,.6);wind.f.setTargetAtTime(360+160*Math.sin(t*.13),t,.8);sea.g.setTargetAtTime(s*(.17+.1*Math.sin(t*.72)),t,.5);crick.g.setTargetAtTime(night*.10*(Math.sin(t*23)>.1?1:.25),t,.02);fire.g.setTargetAtTime(f*(.1+Math.random()*.12),t,.05);
  if((nb-=dt)<0){nb=1.2+Math.random()*(night>.5?9:4.5);if(night<.5&&Math.random()<.35+forest*.5){const b=2300+Math.random()*2100,n=2+Math.random()*4|0,v=.018+Math.random()*.03;for(let i=0;i<n;i++)tone(b*(1+Math.random()*.2),.07,v,{at:i*.12,to:b*(.8+Math.random()*.5)})}else if(night>.5&&Math.random()<.3){tone(420,.35,.05,{to:380});tone(400,.7,.05,{at:.5,to:350})}if(s>.5&&Math.random()<.4)for(let i=0;i<3;i++)tone(1150,.2,.03,{type:'sawtooth',to:760,at:i*.27})}
  if((nm-=dt)<0){const c=CH[ch];if(bar%8===0){for(const m of c.slice(0,3))tone(hz(m-(mood?0:12)),5.2,.085,{a:1.4,dest:mus});if(bar)ch=(ch+1)%4}if(Math.random()<.62){const m=c[1+Math.random()*4|0]+(Math.random()<.3?12:0);tone(hz(m),1.8,.13,{type:'triangle',dest:mus});if(Math.random()<.25)tone(hz(m+7),1.5,.06,{type:'triangle',at:.32,dest:mus})}bar++;nm=.66}
}
