// Interface : affichage, dialogues, panneaux, mini-jeux, écran tourné
import {clamp,lerp} from './util.js';
import {sfx} from './audio.js';
export const $=s=>document.querySelector(s),el=(h)=>{const t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstChild};
export const ICON={
  talk:'M4 5h16v11H11l-5 4v-4H4z',hand:'M8 12V6a1.500 1.500 0 0 1 3 0v5M11 11V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 7-6 7-3 0-4.500-1.500-6-4l-2-3.500c-.6-1.500 1-2.300 2-1.200L8 15',
  axe:'M6 21L15 7M12 4c3-2 7 0 8 5-3 .5-6-.5-8.500-2.500z',dig:'M20 4l-9 9M17 3l4 4M12 11l-6 1-3 9 9-3 1-6',fish:'M3 12c4-6 11-6 15 0-4 6-11 6-15 0zM18 12l3.500-3.500v7zM7.500 11h.01',eye:'M2 12c5-7 15-7 20 0-5 7-15 7-20 0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  gear:'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',shop:'M4 10l1-6h14l1 6M4 10a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0 2.700 2.700 0 0 0 5.300 0M5 13v8h14v-8',boot:'M7 3h6v9l6 3c2 1 2 3 2 5H7zM7 17h14',bag:'M6 9a6 6 0 0 1 12 0v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM9 4.600V3h6v1.600M6 13h12',lamp:'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 11c.5.5.5 1 .5 2h6c0-1 0-1.500.5-2A6 6 0 0 0 12 3',rod:'M4 21L19 3M19 3c2 6 1 10 0 13M19 16v2a2 2 0 0 1-3 0',radar:'M5 21l9-12M14 9l3 2M12 7l7 5M16.500 12.500a4 2 30 1 0 .1 0M4 18l3 2',glass:'M5 8a4 4 0 0 1 6 0v9a4 4 0 0 1-8 0zM13 8a4 4 0 0 1 6 0l2 9a4 4 0 0 1-8 0zM11 10h2',
  shroom:'M3 11c0-10 18-10 18 0zM9 11c0 4-1 6-2 9h10c-1-3-2-5-2-9',flower:'M12 9a3 3 0 1 0 0 .01M12 6c-2-5 2-5 0 0M15 8c5-2 5 2 0 2M9 8c-5-2-5 2 0 2M12 12v9M12 18c3 0 5-1 5-4',log:'M4 8h13a3.500 3.500 0 0 1 0 8H4M4 8a3.500 4 0 1 0 0 8 3.500 4 0 0 0 0-8M9 11h5',box:'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',coin:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M14.500 9c-3-2-6 0-6 3s3 5 6 3M7.500 11h5M7.500 13h5',gem:'M6 4h12l4 6-10 11L2 10zM2 10h20M9 10l3 11 3-11-3-6z',map:'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',x:'M6 6l12 12M18 6L6 18',check:'M5 13l4 4L19 7',fuse:'M7 8h10v8H7zM7 12H3M17 12h4M10 8v8M14 8v8',ring:'M12 8a6 6 0 1 0 0 12 6 6 0 0 0 0-12M9 8L7 4h10l-2 4',book:'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14'};
export const svg=(n,c='')=>`<svg class="${c}" viewBox="0 0 24 24"><path d="${ICON[n]||ICON.box}"/></svg>`;
export const eur=v=>Math.round(v).toLocaleString('fr-FR')+' €';

// ---------- écran : tourne le jeu si le téléphone est en portrait ----------
export const view={w:0,h:0,rot:false};
export function layout(){const W=innerWidth,H=innerHeight,r=H>W;view.rot=r;view.w=r?H:W;view.h=r?W:H;const s=$('#root').style;$('#root').classList.toggle('rot',r);s.width=view.w+'px';s.height=view.h+'px';s.transform=r?`translateX(${W}px) rotate(90deg)`:'none'}
export const pt=e=>view.rot?{x:e.clientY,y:innerWidth-e.clientX}:{x:e.clientX,y:e.clientY};

// ---------- messages ----------
export function toast(h,bad){const t=el(`<div class="toast ${bad?'bad':''}">${h}</div>`),b=$('#toasts');b.append(t);while(b.children.length>3)b.firstChild.remove();setTimeout(()=>t.remove(),3200)}
let ht;export function hint(t,s=6){const h=$('#hint');clearTimeout(ht);if(!t){h.classList.remove('on');return}h.textContent=t;h.classList.add('on');ht=setTimeout(()=>h.classList.remove('on'),s*1000)}
let bigQ=Promise.resolve();
export function big(t,sub,s=2.6){return bigQ=bigQ.then(()=>new Promise(r=>{const b=$('#big');b.innerHTML=`<h2>${t}</h2>${sub?`<p>${sub}</p>`:''}`;b.className='';setTimeout(()=>b.className='out',s*1000);setTimeout(()=>{b.className='off';r()},s*1000+500)}))}
export const fade=on=>new Promise(r=>{$('#fade').classList.toggle('on',on);setTimeout(r,470)});
export const bars=on=>$('#bars').classList.toggle('on',on);
export const hud=on=>$('#hud').classList.toggle('hid',!on);

// ---------- dialogues ----------
let dl=null;
export function say(name,text,{choices=null,onChar=null}={}){
  const D=$('#dlg'),P=D.querySelector('p'),C=D.querySelector('.ch');D.classList.remove('off');D.querySelector('h3').textContent=name;C.innerHTML='';P.textContent='';
  return new Promise(res=>{let i=0,iv;const end=()=>{clearInterval(iv);iv=null;P.textContent=text;D.classList.remove('typing');if(choices){D.querySelector('.nx').style.visibility='hidden';choices.forEach((c,k)=>{const b=el(`<button class="btn ${k?'alt':''}">${c}</button>`);b.onclick=e=>{e.stopPropagation();sfx.tap();fin(k)};C.append(b)})}else D.querySelector('.nx').style.visibility=''};
    const fin=k=>{dl=null;D.onpointerdown=null;res(k)};D.classList.add('typing');iv=setInterval(()=>{i+=2;P.textContent=text.slice(0,i);if(i%6===0)onChar&&onChar();if(i>=text.length)end()},26);
    dl={next(){if(iv)end();else if(!choices){sfx.tap();fin(0)}else if(choices.length===1)fin(0)}};D.onpointerdown=e=>{if(!e.target.closest('button'))dl&&dl.next()}})}
export const sayNext=()=>dl&&dl.next();
export const sayEnd=()=>{$('#dlg').classList.add('off')};

// ---------- panneaux ----------
let pclose=null;
export function panel(html,{map=false,onClose}={}){const p=$('#panel');p.innerHTML=map?html:`<div class="pn">${html}<button class="x" aria-label="Fermer">${svg('x')}</button></div>`;p.classList.remove('off');pclose=()=>{p.classList.add('off');p.innerHTML='';pclose=null;onClose&&onClose()};p.querySelector('.x').onclick=()=>{sfx.tap();pclose()};
  // défilement manuel quand l'écran est tourné
  const s=p.querySelector('.scroll');if(s){let y=null;s.onpointerdown=e=>{if(view.rot)y=pt(e).y};s.onpointermove=e=>{if(y!==null&&view.rot){const n=pt(e).y;s.scrollTop+=y-n;y=n}};s.onpointerup=s.onpointercancel=s.onpointerleave=()=>y=null}
  return p}
export const panelOpen=()=>!!pclose,closePanel=()=>pclose&&pclose();

// ---------- jeu d'adresse : arrêter le curseur dans la zone ----------
let tapF=null;export const mgTap=()=>tapF&&tapF();export const mgOpen=()=>!!tapF;
export function timing({title,hits=3,speed=1,size=.24,onHit,onMiss,miss=99}){
  const G=$('#mini-game');G.classList.remove('off');G.innerHTML=`<div class="mg"><h4>${title}</h4><div class="tbar"><u></u><u></u><s></s></div><div class="pips">${'<i></i>'.repeat(hits)}</div></div>`;
  const B=G.querySelector('.tbar'),[z,z2]=B.querySelectorAll('u'),c=B.querySelector('s'),pips=G.querySelectorAll('.pips i');let n=0,bad=0,t=Math.random(),pos=0,a=0,w=size,lock=.35,last=performance.now(),raf;
  const zone=()=>{w=size*(1-n*.09);a=.08+Math.random()*(.84-w);z.style.left=a*100+'%';z.style.width=w*100+'%';z2.style.left=(a+w*.36)*100+'%';z2.style.width=w*28+'%'};zone();
  return new Promise(res=>{const fr=()=>{const q=performance.now(),dt=Math.min(.05,(q-last)/1000);last=q;lock-=dt;if(lock<0||n===0)t+=dt*speed*(1+n*.12);const u=t%2;pos=u<1?u:2-u;pos=pos*pos*(3-2*pos)*.4+pos*.6;c.style.left=pos*100+'%';raf=requestAnimationFrame(fr)};raf=requestAnimationFrame(fr);
    const end=r=>{cancelAnimationFrame(raf);tapF=null;G.onpointerdown=null;setTimeout(()=>{if(!tapF)G.classList.add('off');res(r)},260)};
    tapF=()=>{if(lock>0)return;lock=.32;const k=pos>=a-.012&&pos<=a+w+.012,perf=pos>=a+w*.36&&pos<=a+w*.64;B.classList.remove('hit','miss');void B.offsetWidth;B.classList.add(k?'hit':'miss');setTimeout(()=>B.classList.remove('hit','miss'),190);if(k){pips[n]&&pips[n].classList.add('on');n++;if(perf&&n<hits&&hits>3){pips[n].classList.add('on');n++}onHit&&onHit(n,perf);if(n>=hits)return end(true);zone()}else{bad++;onMiss&&onMiss(bad);if(bad>=miss)return end(false)}};
    G.onpointerdown=e=>{e.preventDefault();tapF&&tapF()}})}
// attente puis réflexe (pêche)
export function reflex({wait,title,go,win=.95}){const G=$('#mini-game');G.classList.remove('off');G.innerHTML=`<div class="mg"><h4>${title}</h4></div>`;const H=G.querySelector('h4');return new Promise(res=>{let st=0;const end=r=>{clearTimeout(a);clearTimeout(b);tapF=null;G.onpointerdown=null;G.classList.add('off');res(r)};let b;const a=setTimeout(()=>{st=1;H.textContent=go;H.style.color='var(--gold)';H.style.fontSize='26px';sfx.splash();b=setTimeout(()=>end('tard'),win*1000)},wait*1000);tapF=()=>end(st?'ok':'tot');setTimeout(()=>{if(tapF)G.onpointerdown=()=>tapF&&tapF()},300)})}
// ---------- énigme de la lentille du phare ----------
export function lens(){const G=$('#mini-game');G.classList.remove('off');const R=[96,70,44],col=['#e9bd62','#d9d2bd','#9fc0b4'];let a=[3,5,2];
  const arc=(r,i)=>{const o=.32,p=(q)=>`${120+Math.sin(q)*r} ${120-Math.cos(q)*r}`;return`<g data-i="${i}"><circle cx="120" cy="120" r="${r}" stroke="transparent" stroke-width="26" pointer-events="stroke"/><path stroke="${col[i]}" stroke-width="15" stroke-linecap="butt" d="M${p(o)} A${r} ${r} 0 1 1 ${p(-o)}"/><circle cx="${120+Math.sin(Math.PI)*r}" cy="${120+r}" r="3" fill="#16201b" stroke="none"/></g>`};
  G.innerHTML=`<div id="lens" class="lens"><svg viewBox="0 0 240 240"><path id="beam" d="M120 120L100 2h40z" fill="#ffe9a8" stroke="none" opacity=".12"/>${R.map(arc).join('')}<circle cx="120" cy="120" r="17" fill="#ffd978" stroke="none"/></svg><div><h4>La lentille</h4><p>Touche les anneaux pour les tourner. Les trois ouvertures doivent regarder vers le haut, vers la mer. Attention : un anneau entraîne celui qu’il contient.</p><button class="btn alt">Partir</button></div></div>`;
  const g=[...G.querySelectorAll('g')],turn=[...a],draw=()=>g.forEach((e,i)=>{e.style.transformOrigin='120px 120px';e.style.transform=`rotate(${turn[i]*45}deg)`});draw();
  return new Promise(res=>{let done=false;const end=r=>{tapF=null;G.classList.add('off');res(r)};G.onpointerdown=null;tapF=()=>{};G.querySelector('button').onclick=()=>end(false);g.forEach((e,i)=>e.addEventListener('pointerdown',ev=>{ev.preventDefault();if(done)return;sfx.stone&&sfx.tap();turn[i]++;if(i<2)turn[i+1]++;draw();if(turn.every(t=>t%8===0)){done=true;G.querySelector('#beam').setAttribute('opacity','.85');sfx.win();setTimeout(()=>end(true),1300)}}))})}
