// Histoire, missions, petits boulots, économie
import * as THREE from 'three';
import {coastZ} from './terrain.js';
import {make,glint} from './props.js';
import {toast,hint,big,timing,reflex,lens,fade,eur} from './ui.js';
import {sfx} from './audio.js';
import {rng} from './util.js';

export const NPCS={
  capitaine:{n:'Capitaine Yann',f:'capitaine',s:'m',x:-15.6,z:93.5,ry:.3},
  maire:{n:'Le maire, Armand',f:'maire',s:'m',x:2.6,z:50.2,ry:.2},
  chef:{n:'Rosa, l’aubergiste',f:'chef',s:'f',x:-12.6,z:41.4,ry:1.4},
  docteur:{n:'Docteure Inès',f:'docteur',s:'f',x:13.2,z:35.6,ry:-1.5},
  epiciere:{n:'Mado, l’épicière',f:'epiciere',s:'f',x:-3.4,z:30.4,ry:.2},
  bucheron:{n:'Bruno, le bûcheron',f:'bucheron',s:'m',x:-101.6,z:2.6,ry:1.3},
  archeo:{n:'Claire, l’archéologue',f:'archeo',s:'f',x:-52.4,z:-83,ry:.4},
  marin:{n:'Anselme, le gardien',f:'marin',s:'m',x:117.6,z:95.2,ry:-1.9},
  villageois:{n:'Paul',f:'villageois',s:'m',walk:[[-9,33.6],[8,33.4],[11.5,40],[6,57],[-9,56],[-12,47]]},
  villageoise:{n:'Élise',f:'villageoise',s:'f',walk:[[7,57.5],[-3,59],[-12,78],[-15.5,90],[-10,74],[-2,63],[7,52],[9,40]]}
};
const CHAT={
  capitaine:['La mer est belle ce matin. Méfie-toi quand même du vent d’ouest.','Ton grand-père partait toujours seul, avec une corde et un carnet. Jamais compris ce qu’il cherchait.'],
  maire:['Le village compte sur toi, tu sais. Et moi aussi.','Quand j’étais gamin, Émile me racontait la légende de Montaigle. Je n’y croyais qu’à moitié.'],
  chef:['Mes tartes ne se font pas toutes seules ! Reviens quand tu as faim.','Un cèpe, ça se coupe au pied. On ne l’arrache pas.'],
  docteur:['Marche, respire, dors. C’est mon ordonnance préférée.','Brume ne tient pas en place. Comme sa maîtresse.'],
  bucheron:['Un arbre coupé, un arbre planté. C’est la règle de mon père.','Écoute la forêt. Quand les oiseaux se taisent, quelqu’un approche.'],
  archeo:['Ces murs ont huit cents ans et ils nous parlent encore.','Émile notait tout. Ses carnets valent de l’or, au sens propre peut-être.'],
  marin:['Trente ans que je veille sur ce feu. Il a son caractère.','Par nuit claire, on voit la côte d’en face.'],
  villageois:['Belle journée, pas vrai ?','Mado achète tout ce que tu ramènes. Même les vieilles bagues !','Le vieux Bruno paie bien, il paraît.'],
  villageoise:['Tu es de la famille d’Émile ? Tu as ses yeux.','Avec un détecteur, on trouve encore des pièces sur la plage.','Je fais le tour du port chaque jour. Ça garde en forme.']
};
export const ITEMS={cepe:['Cèpe',4,'shroom'],arnica:['Arnica',5,'flower'],bois:['Bûche',6,'log'],sardine:['Sardine',9,'fish'],maquereau:['Maquereau',15,'fish'],bar:['Bar de ligne',28,'fish'],homard:['Homard bleu',60,'fish'],piece:['Pièce ancienne',40,'coin'],boucle:['Boucle en argent',70,'gem'],bague:['Bague en or',120,'ring']};
export const GEAR={chaussures:['Chaussures de marche',80,'boot','Tu cours 15 % plus vite.'],sac:['Grand sac à dos',120,'bag','Tu portes 40 objets au lieu de 15.'],lampe:['Lampe frontale',60,'lamp','Éclaire devant toi dès la tombée du jour.'],canne:['Canne à pêche',90,'rod','Pêche au bout du ponton.'],detecteur:['Détecteur de métaux',150,'radar','Il bipe près des objets enterrés.'],jumelles:['Jumelles et carte annotée',100,'glass','Montre sur la carte tout ce qui se ramasse.']};
export const RANKS=[[1,'Voyageur','Voyageuse'],[2,'Randonneur','Randonneuse'],[3,'Débrouillard','Débrouillarde'],[4,'Éclaireur','Éclaireuse'],[5,'Aventurier','Aventurière'],[6,'Explorateur','Exploratrice'],[8,'Gardien de la vallée','Gardienne de la vallée'],[10,'Légende de Val-Brume','Légende de Val-Brume']];
export const need=l=>100+(l-1)*60;

const bx=x=>[x,coastZ(x)-5.2];
export const MISSIONS=[
 {id:'m1',t:'Bienvenue à Val-Brume',by:'capitaine',eur:30,xp:100,auto:true,
  offer:['capitaine:Terre ! Te voilà arrivé{e}. Attention à la marche, le ponton glisse.','moi:C’est donc ici que vivait mon grand-père…','capitaine:Émile Varenne, oui. La moitié du village lui doit quelque chose. L’autre moitié lui doit de l’argent !','capitaine:Le maire t’attend sur la place. Suis le chemin, tout droit après le port.'],
  steps:[{k:'talk',npc:'maire',t:'Rejoins le maire sur la place du village',l:['maire:Tu as les yeux d’Émile, pas de doute. Bienvenue chez toi.','moi:Sa lettre parlait d’un secret, dans les ruines de Montaigle.','maire:Il a cherché toute sa vie. Avant de partir, il a caché quelque chose pour toi. Où ? Il ne l’a dit à personne.','maire:Ici, la confiance se gagne en rendant service. Aide les gens, et les langues se délieront. Voici de quoi démarrer.']}]},
 {id:'m2',t:'La cuisine de Rosa',by:'chef',eur:55,xp:100,
  offer:['chef:Ah, le sang neuf ! J’ai douze couverts ce soir et pas un seul champignon.','chef:Il me faut six cèpes. Ils poussent sous les sapins, à l’ouest, le long du chemin du bûcheron.'],
  steps:[{k:'collect',what:'cepe',n:6,t:'Ramasse des cèpes dans la forêt',label:'Cueillir',at:[[-49,20],[-55,27],[-54,9],[-63,20],[-61,4],[-47,5],[-69,26],[-70,8]]},
   {k:'talk',npc:'chef',t:'Rapporte les cèpes à Rosa',l:['chef:Regarde-moi ça ! Fermes, parfumés… Tu as l’œil, comme lui.','chef:Tiens, pour ta peine. Et si tu en trouves d’autres, Mado les achète à l’épicerie.']}]},
 {id:'m3',t:'La cargaison du Goéland',by:'capitaine',eur:60,xp:110,
  offer:['capitaine:Quelle poisse. La houle a emporté quatre caisses du Goéland cette nuit.','capitaine:Elles se sont échouées sur la plage, des deux côtés du port. Tu me les retrouves ?'],
  steps:[{k:'collect',what:'caisse',n:4,t:'Retrouve les caisses échouées sur la plage',label:'Récupérer',at:[bx(-40),bx(-58),bx(6),bx(30)]},
   {k:'talk',npc:'capitaine',t:'Préviens le capitaine Yann',l:['capitaine:Quatre sur quatre, et sèches en plus ! Tu as le pied marin.','capitaine:La docteure Inès cherchait quelqu’un de débrouillard, tout à l’heure. Va la voir à la clinique.']}]},
 {id:'m4',t:'Brume a disparu',by:'docteur',eur:90,xp:150,
  offer:['docteur:Ma chienne n’est pas rentrée. Brume ne fait jamais ça.','moi:Vous l’avez vue où pour la dernière fois ?','docteur:Près de l’enclos des chèvres, à l’est. Il a plu, elle a dû laisser des traces. Je t’en prie, retrouve-la.'],
  steps:[{k:'tracks',t:'Suis les empreintes depuis l’enclos',at:[[41,16],[38,3],[30,-13],[17,-25],[2,-33],[-12,-41]],dog:[-22,-49]},
   {k:'talk',npc:'docteur',t:'Ramène Brume à la clinique',dog:true,l:['docteur:Brume ! Oh, ma belle… Tu trembles.','docteur:Elle t’a suivi{e} jusqu’ici ? Elle ne suit personne, d’habitude. Prends-la avec toi, elle adore marcher.','moi:On va bien s’entendre, elle et moi.']}],after:'dog'},
 {id:'m5',t:'Du bois pour l’hiver',by:'bucheron',eur:110,xp:170,
  offer:['bucheron:Mon dos m’a lâché, et l’hiver n’attend pas.','bucheron:Quatre sapins sont marqués autour du camp. Prends ma hache, elle est contre le billot. Frappe au bon moment, pas plus fort.'],
  steps:[{k:'collect',what:'hache',n:1,t:'Prends la hache de Bruno',label:'Prendre',at:[[-103.2,-.9]],near:1},
   {k:'chop',n:4,t:'Abats les sapins marqués autour du camp'},
   {k:'talk',npc:'bucheron',t:'Retourne voir Bruno',l:['bucheron:Joli travail. Les coupes sont propres, on voit que tu écoutes le bois.','bucheron:Garde la hache. Coupe quand tu veux, ça repousse, et vends les bûches chez Mado.']}],after:'axe'},
 {id:'m6',t:'Course contre la fièvre',by:'docteur',eur:140,xp:210,
  offer:['docteur:Tu tombes bien. Le petit Léo a quarante de fièvre et je n’ai plus d’arnica.','docteur:Elle pousse sur le promontoire, autour du phare. Il m’en faut cinq, et vite.'],
  steps:[{k:'collect',what:'arnica',n:5,t:'Cueille l’arnica près du phare',label:'Cueillir',time:170,at:[[99,86],[106,96],[109,85],[121,89],[128,94],[113,101]]},
   {k:'talk',npc:'docteur',t:'Rapporte l’arnica à la clinique',timed:true,l:['docteur:Juste à temps ! Donne.','docteur:Voilà… Sa respiration se calme. Tu viens de sauver un gamin, tu t’en rends compte ?']}]},
 {id:'m7',t:'Le phare muet',by:'marin',eur:200,xp:270,
  offer:['marin:Trois nuits que mon phare est éteint. Trois ! Un bateau finira sur les rochers.','marin:Les fusibles ont grillé. Mado en a un en réserve. Il y en avait un à la cabane du port, et un autre dans la chapelle.'],
  steps:[{k:'talk',npc:'epiciere',t:'Demande un fusible à Mado, à l’épicerie',l:['epiciere:Un fusible de phare ? Attends que je fouille… Tiens ! Cadeau de la maison.']},
   {k:'collect',what:'fusible',n:2,t:'Trouve les fusibles : cabane du port et chapelle',label:'Prendre',at:[[-9.6,86.6],[45.6,-3]],near:1},
   {k:'use',at:'phare',t:'Répare la lanterne du phare',label:'Réparer',act:'lens'},
   {k:'talk',npc:'marin',t:'Parle à Anselme',l:['marin:Regarde-moi cette lumière… Elle porte à vingt milles.','marin:Émile venait ici la nuit. Il disait que le phare montrait le chemin. Va voir Claire, aux ruines, au nord. Elle a ses carnets.']}]},
 {id:'m8',t:'Les pierres de Montaigle',by:'archeo',eur:250,xp:330,
  offer:['archeo:C’est toi, la famille d’Émile ? J’attendais ta venue. Son carnet s’arrête sur une énigme.','archeo:« Elle s’éveille et chasse la nuit. Elle touche d’abord la cime. Elle se couche dans les vagues. Alors vient celle qui guide. »','archeo:Quatre stèles, quatre signes. Touche-les dans le bon ordre.'],
  steps:[{k:'seq',t:'Touche les stèles dans l’ordre de l’énigme'},
   {k:'collect',what:'medaillon',n:1,t:'Prends ce qui est apparu au centre',label:'Prendre',at:[[-57,-93]],near:1},
   {k:'talk',npc:'archeo',t:'Montre le médaillon à Claire',l:['archeo:Le sceau de Montaigle… Émile avait raison depuis le début.','archeo:Il y a une phrase au dos. Laisse-moi la nuit pour la traduire, puis reviens me voir.']}]},
 {id:'m9',t:'Le trésor d’Émile',by:'archeo',eur:1000,xp:620,
  offer:['archeo:J’ai traduit ! « Là où sonne la cloche, lis la pierre du seuil. »','archeo:C’est la chapelle, à l’est du village. Prends ma pelle, je crois que tu vas en avoir besoin.'],
  steps:[{k:'use',at:[42.0,-3.7],t:'Lis la pierre au seuil de la chapelle',label:'Lire',read:['moi:« Va où l’eau chante au milieu des maisons, et penche-toi. »']},
   {k:'use',at:[2.9,46.2],t:'Va « où l’eau chante au milieu des maisons »',label:'Se pencher',read:['moi:Des mots gravés sous la margelle… « L’œil qui veille la nuit garde le sable à ses pieds, côté couchant. »','moi:L’œil qui veille… c’est le phare ! Le sable, à l’ouest de son rocher.']},
   {k:'dig',at:bx(80),t:'Creuse sur la plage à l’ouest du phare'},
   {k:'talk',npc:'maire',t:'Montre ta découverte au maire',l:['moi:Il y avait de l’or, et une lettre. « Le trésor, ce n’est pas ce coffre. C’est tous ceux que tu as croisés pour l’atteindre. »','maire:Du grand Émile… Il t’a fait faire le tour de la vallée, le vieux renard.','maire:Mes amis ! Val-Brume a retrouvé sa famille Varenne !']}],after:'fin'}
];
const V=(G,p)=>{const v=new THREE.Vector3(p[0],0,p[1]);v.y=G.C.ground(v.x,v.z);return v};

export class Quests{
  constructor(G){this.G=G;this.S=G.S;this.live=null;this.jobs=[]}
  get cur(){return this.S.q&&MISSIONS.find(m=>m.id===this.S.q.id)}
  get next(){return MISSIONS.find(m=>!this.S.done.includes(m.id))}
  start(){if(this.S.q)this.begin();this.free();this.refresh()}
  // ---------- déroulement ----------
  begin(){this.stop();const m=this.cur,st=m.steps[this.S.q.step];if(!st)return this.finish();this.live=this['k_'+st.k](st)||{};this.live.st=st;this.refresh();this.G.save()}
  stop(){if(this.live){this.live.stop&&this.live.stop();this.live=null}}
  advance(){const q=this.S.q;q.step++;q.n=0;q.got=[];if(!this.cur.steps[q.step])return this.finish();sfx.quest();this.begin()}
  async finish(){const m=this.cur,G=this.G;this.stop();this.S.q=null;this.S.timer=0;this.S.done.push(m.id);this.refresh();sfx.win();
    if(m.after==='dog'){this.S.dog=true;G.dog&&(G.dog.follow=true)}if(m.after==='axe')this.S.gear.hache=1;if(m.after==='fin')G.party();
    const b=big('Mission accomplie',`${m.t} · <b>+${eur(m.eur)}</b> · <b>+${m.xp} XP</b>`);G.money(m.eur);G.xp(m.xp);G.save();await b;this.refresh();
    if(m.id==='m2')setTimeout(()=>hint('L’épicerie de Mado est ouverte : tu peux y acheter de l’équipement et vendre tes trouvailles.',8),2600);
    if(m.id==='m5')setTimeout(()=>hint('Mado propose aussi des livraisons payées. Passe la voir quand tu veux.',7),2600)}
  // texte et repère de l'objectif courant
  refresh(){const G=this.G,m=this.cur,q=this.S.q;if(m&&this.live){const st=this.live.st,c=st.n>1?` (${q.n||0}/${st.n})`:'';G.track(m.t,st.t+c)}else{const n=this.next;if(this.S.job)G.track('Livraison',`Apporte le colis à ${NPCS[this.S.job.to].n}`);else if(n)G.track(n.auto?n.t:'Nouvelle mission',n.auto?'':`Va voir ${NPCS[n.by].n}`);else G.track('Val-Brume est à toi','Livraisons, pêche, coupe, trésors : gagne de l’argent comme tu veux')}}
  target(){if(this.S.job&&!this.S.q)return this.npcPos(this.S.job.to);if(this.live)return this.live.target?this.live.target():null;const n=this.next;return n&&!this.S.q?this.npcPos(n.by):null}
  npcPos(id){const n=this.G.npc[id];return n&&n.pos}
  // ---------- parler ----------
  async talk(id){const G=this.G,S=this.S,st=this.live&&this.live.st;
    if(st&&st.k==='talk'&&st.npc===id){await G.dialog(id,st.l);return this.advance()}
    if(S.job&&S.job.to===id)return this.deliver(id);
    const n=this.next;if(!S.q&&n&&n.by===id){const k=await G.dialog(id,n.offer,n.auto?null:['J’accepte','Plus tard']);if(k!==1){S.q={id:n.id,step:0,n:0,got:[]};sfx.quest();if(!n.auto)toast(`Nouvelle mission : <b>${n.t}</b>`);this.begin()}return}
    if(id==='epiciere'){G.npc[id].wave&&0;return G.shop()}
    const c=CHAT[id]||['Bonjour !'];G.ci=(G.ci||0)+1;await G.dialog(id,[id+':'+c[G.ci%c.length]])}
  mark(id){const st=this.live&&this.live.st;if(st&&st.k==='talk'&&st.npc===id)return 1;if(this.S.job&&this.S.job.to===id)return 1;const n=this.next;return!this.S.q&&n&&n.by===id?1:0}
  // ---------- types d'étapes ----------
  k_talk(st){const G=this.G;if(st.dog)G.ensureDog(true);return{target:()=>this.npcPos(st.npc)}}
  k_collect(st){const G=this.G,q=this.S.q,its=[];q.got=q.got||[];if(st.time&&!(this.S.timer>0))this.S.timer=st.time;
    st.at.forEach((p,i)=>{if(q.got.includes(i))return;const it=G.item({what:st.what,at:p,label:st.label,exact:st.near,quest:1,act:async()=>{await G.pick(it);q.got.push(i);q.n=(q.n||0)+1;const n=ITEMS[st.what];toast(n?`${n[0]} <b>${q.n}/${st.n}</b>`:({caisse:`Caisse <b>${q.n}/${st.n}</b>`,hache:'Hache de Bruno',fusible:`Fusible <b>${q.n+1}/3</b>`,medaillon:'Médaillon de Montaigle'})[st.what]);G.xp(5,true);its.splice(its.indexOf(it),1);if(q.n>=st.n){its.forEach(o=>G.drop(o));its.length=0;this.advance()}else{this.refresh();G.save()}}});its.push(it)});
    return{target:()=>{let b=null,d=1e9;for(const i of its){const e=i.pos.distanceTo(G.pos);if(e<d){d=e;b=i.pos}}return b},stop:()=>its.forEach(o=>G.drop(o))}}
  k_tracks(st){const G=this.G,S=this.S,ob=[];let i=S.q.n||0;const pts=st.at.map(p=>V(G,p)),end=V(G,st.dog);const lay=()=>{const a=i?pts[i-1]:V(G,[43,24]),b=pts[i]||end;const L=Math.hypot(b.x-a.x,b.z-a.z),r=Math.atan2(b.x-a.x,b.z-a.z);for(let k=0;k<L/.75;k++){const t=k*.75/L,m=make.trace(),x=a.x+(b.x-a.x)*t+Math.sin(k*.7)*.25+(k%2?.13:-.13)*Math.cos(r),z=a.z+(b.z-a.z)*t-(k%2?.13:-.13)*Math.sin(r);m.position.set(x,G.C.T.y(x,z)+.02,z);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),G.C.T.normal(x,z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),r));m.scale.setScalar(1.25);G.scene.add(m);ob.push(m)}};
    for(let k=0,n=i;k<=n;k++){i=k;lay()}G.ensureDog(false,end);let bark=3,met=false;
    return{target:()=>i<pts.length?pts[i]:end,update:dt=>{if(i<pts.length&&G.pos.distanceTo(pts[i])<4){i++;S.q.n=i;sfx.pick();lay();G.save();if(i===pts.length){sfx.bark();hint('Un aboiement ! Elle est tout près.',4)}}if((bark-=dt)<0&&i>=pts.length-1){bark=4;sfx.bark()}if(!met&&i>=pts.length&&G.pos.distanceTo(end)<4){met=true;S.q.n=0;G.dogMet().then(()=>this.advance())}},stop:()=>ob.forEach(o=>G.scene.remove(o))}}
  k_chop(st){const G=this.G;return{target:()=>{const t=G.trees.filter(t=>t.up);t.sort((a,b)=>a.pos.distanceTo(G.pos)-b.pos.distanceTo(G.pos));return t[0]&&t[0].pos}}}
  chopped(){const st=this.live&&this.live.st;if(st&&st.k==='chop'){this.S.q.n=(this.S.q.n||0)+1;toast(`Sapin abattu <b>${this.S.q.n}/${st.n}</b>`);G_xp(this.G,10);if(this.S.q.n>=st.n)this.advance();else{this.refresh();this.G.save()}return true}}
  k_use(st){const G=this.G,p=st.at==='phare'?G.doorL:V(G,st.at);const it=G.item({at:p,label:st.label,icon:st.act==='lens'?'gear':'eye',r:2.3,exact:1,quest:1,act:async()=>{if(st.act==='lens'){if(await G.lens())this.advance()}else{await G.dialog(null,st.read);this.advance()}}});return{target:()=>it.pos,stop:()=>G.drop(it)}}
  k_seq(st){const G=this.G,o=G.stones;let n=0;const its=o.map((s,i)=>G.item({at:s.position,label:'Toucher la stèle',icon:'hand',r:1.7,exact:1,quest:1,act:async()=>{G.face(s.position);await G.anim('work',.7);if(i===n){n++;s.userData.on=1;sfx.stone();sfx.pick();if(n===4){its.forEach(q=>G.drop(q));await G.wait(.6);sfx.win();toast('Les pierres <b>s’illuminent</b>');this.advance()}}else{n=0;o.forEach(q=>q.userData.on=0);sfx.miss();toast('Les signes <b>s’éteignent</b>. Relis l’énigme.',1);await G.dialog(null,['moi:« Elle s’éveille et chasse la nuit. Elle touche d’abord la cime. Elle se couche dans les vagues. Alors vient celle qui guide. »'])}}}));
    return{target:()=>G.stoneC,stop:()=>its.forEach(q=>G.drop(q))}}
  k_dig(st){const G=this.G,c=V(G,st.at);const a=G.time*7,p=V(G,[c.x+Math.cos(a)*7,Math.min(c.z+Math.sin(a)*3,coastZ(c.x)-3)]);let t=0,busy=false;const it=G.item({at:p,label:'Creuser ici',icon:'dig',r:1.25,exact:1,quest:1,act:async()=>{busy=true;G.face(p);G.hold('pelle');const ok=await G.game({title:'Appuie quand le curseur est dans la zone verte',hits:5,speed:1.0,anim:'dig',at:p});if(ok){G.drop(it);await G.chest(p);this.advance()}G.hold(null);busy=false}});
    return{target:()=>G.pos.distanceTo(c)>13?c:null,update:dt=>{const d=G.pos.distanceTo(p);if(d<16&&!busy&&(t-=dt)<0){t=.15+d*.09;sfx.beep(1-d/16);if(d>1.3)hint(d<3?'Brûlant !':d<6?'Très chaud…':d<10?'Tiède…':'Froid…',1.5)}},stop:()=>G.drop(it)}}
  // ---------- chrono ----------
  update(dt){const S=this.S;this.live&&this.live.update&&!this.G.busy&&this.live.update(dt);
    if(S.timer>0&&!this.G.busy){S.timer-=dt;if(S.timer<=0){S.timer=0;if(S.job){toast('Trop tard : la livraison est <b>annulée</b>',1);sfx.miss();S.job=null;this.G.hold(null);this.refresh()}else if(this.live){const m=this.cur;sfx.miss();this.stop();S.q.step=m.steps.findIndex(s=>s.time);S.q.n=0;S.q.got=[];this.G.dialog(null,['moi:Trop tard… L’arnica a flétri. Je dois recommencer, plus vite cette fois.']).then(()=>this.begin())}}}}
  // ---------- livraisons ----------
  startJob(){const G=this.G,S=this.S,L=['maire','chef','docteur','capitaine','bucheron','marin','archeo'].filter(i=>i!==S.lastJob&&G.npc[i]);const to=L[Math.random()*L.length|0],d=G.pos.distanceTo(this.npcPos(to));S.lastJob=to;S.job={to,pay:Math.round((14+d*.28+S.lvl*2)/5)*5,xp:Math.round(18+d*.18)};S.timer=Math.round(d/3.3+22);G.hold('colis');sfx.quest();toast(`Livraison pour <b>${NPCS[to].n}</b> : ${eur(S.job.pay)}`);this.refresh();G.save()}
  async deliver(id){const j=this.S.job;this.S.job=null;this.S.timer=0;this.G.hold(null);await this.G.dialog(id,[id+':'+['Un colis pour moi ? Merci, tu es rapide !','Ah, enfin ! Tiens, c’est mérité.','Mado ne perd pas de temps. Toi non plus !'][Math.random()*3|0]]);this.G.money(j.pay);this.G.xp(j.xp);this.S.stats.liv=(this.S.stats.liv||0)+1;this.refresh();this.G.save()}
  // ---------- ce qui se ramasse en liberté ----------
  free(){const G=this.G,T=G.C.T,R=rng(4242+(this.S.day|0));this.fr&&this.fr.forEach(i=>G.drop(i));this.fr=[];const S=this.S;if(S.fday!==S.day){S.fday=S.day;S.ftaken=[]}let id=0;
    const put=(what,x,z)=>{const n=id++;if(S.ftaken.includes(n))return;if(!G.C.free(x,z)||T.normal(x,z).y<.8||T.y(x,z)<1.4)return;const it=G.item({what,at:[x,z],label:'Cueillir',act:async()=>{if(G.full())return;await G.pick(it);S.ftaken.push(n);G.gain(what);G.xp(3,true)}});it.free=what;this.fr.push(it)};
    for(let i=0,c=0;i<900&&c<34;i++){const x=(R()-.5)*300,z=-140+R()*180;if(T.forest(x,z)>.55){c++;put('cepe',x,z)}}for(let i=0,c=0;i<900&&c<22;i++){const x=-60+R()*200,z=-30+R()*130;if(T.forest(x,z)<.1&&Math.hypot(x,z-45)>32&&T.y(x,z)>4.5){c++;put('arnica',x,z)}}
    // objets enterrés
    this.buried=[];for(let i=0;this.buried.length<12&&i<500;i++){const x=(R()-.5)*290,z=R()<.6?coastZ(x)-3-R()*8:-90+R()*150;if(G.C.free(x,z)&&T.normal(x,z).y>.86&&T.y(x,z)>.5)this.buried.push({p:V(G,[x,z]),k:R(),i})}
    S.dug=S.dugDay===S.day?S.dug||[]:[];S.dugDay=S.day}
}
const G_xp=(G,n)=>G.xp(n,true);
