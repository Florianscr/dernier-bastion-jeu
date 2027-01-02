/* Render-only smoothing. Health, collisions, rewards and combat stay on the host.
   Guests' heroes live in game.allies (each with its own slot); the local player's hero is the one with this.slot. */
(function(root){
  'use strict';
  class CoopMotion {
    constructor(){this.reset();this.slot=1;}
    reset(){this.target=null;this.view=null;this.at=0;this.previous=null;this.off=null;this.sens=1;this.allure=1;this.rythme=[];this.attente=.4;this.oublier();}
    /* 9.29 (D468) : son propre heros. Avant, on le tirait vers la derniere position connue de l'hote, qui a du retard : a chaque changement de direction il
       reculait ou filait a 2,5 fois sa vitesse. Maintenant l'hote dit quelle commande il a deja appliquee et depuis combien de temps (ni, nt) : on compare
       avec NOTRE position a cet instant-la, et on ne corrige que l'ecart, en douceur. */
    oublier(){this.pas=[];this.envois=new Map();this.cx=this.cy=this.ex=this.ey=0;this.suivi=false;}
    envoye(n,now=performance.now()){this.envois.set(n,now);if(this.envois.size>60)this.envois.delete(this.envois.keys().next().value);}
    comparer(now){
      const t=(this.target.allies||[]).find(q=>q.slot===this.slot),v=(this.view.allies||[]).find(q=>q.slot===this.slot);this.suivi=false;
      if(!t||!v||!Number.isFinite(t.ni)||!this.envois.has(t.ni))return;
      const quand=this.envois.get(t.ni)+Math.max(0,Math.min(1000,+t.nt||0)),L=this.pas;
      if(v.x===t.x&&v.y===t.y){this.pas=[];this.ex=this.ey=0;return;}   /* il vient d'etre repose sur la position de l'hote (depart, grand saut) */
      if(!L.length||quand<L[0][0])return;
      let i=L.length-1;while(i>0&&L[i-1][0]>=quand)i--;const b=L[i],a=L[i-1]||b,f=b[0]>a[0]?Math.min(1,(quand-a[0])/(b[0]-a[0])):1,m=j=>a[j]+(b[j]-a[j])*f;
      /* l'ecart d'alors, moins ce qui a deja ete corrige depuis */
      this.ex=t.x-m(1)-(this.cx-m(3));this.ey=t.y-m(2)-(this.cy-m(4));this.suivi=true;
    }
    /* 9.47 (D468) : quand l'appareil de l'hote rame, sa partie avance au ralenti (0,05 s au plus par image). Avant, l'invite faisait courir les monstres a pleine vitesse, ils prenaient
       trop d'avance, puis s'arretaient net pour l'attendre, plusieurs fois par seconde. L'allure (1 = normale) se lit sur les dix derniers messages, sans les deux plus en retard :
       un seul arret de l'hote ne compte pas. */
    mesurer(ecoule,reel){
      const L=this.rythme;if(!(ecoule>0)||!(reel>0)||reel>2){if(reel>2)L.length=0;return;}
      L.push([ecoule/this.sens,reel]);if(L.length>10)L.shift();if(L.length<5)return;
      const G=L.slice().sort((a,b)=>(a[1]-a[0])-(b[1]-b[0])).slice(0,L.length-2);let t=0,r=0;for(const q of G){t+=q[0];r+=q[1];}
      const v=t/r;this.allure=v>.9?1:Math.max(.1,v);this.attente=Math.max(.4,Math.min(.9,r/G.length*1.6));
    }
    accept(game,now=performance.now()){
      /* 9.28 (D410) : la vitesse des choses se calcule avec l'heure du jeu de l'hote (game.t), pas avec l'heure d'arrivee du message, qui varie avec le reseau. */
      const old=this.view,previous=this.target,ecoule=previous?game.t-previous.t:0,bon=ecoule>.02&&ecoule<1.2;
      /* l'heure de l'hote, ramenee a maintenant : elle avance a son allure entre deux messages */
      const passe=(now-this.at)/1000;if(this.off!==null)this.off-=passe*this.sens*(1-this.allure);
      const sens=game.v2?2:1;if(sens!==this.sens)this.rythme.length=0;this.sens=sens;const off=game.t-now/1000*this.sens;
      this.off=this.off===null||Math.abs(off-this.off)>.35*this.sens?off:this.off+(off-this.off)*.12;
      if(previous)this.mesurer(ecoule,passe);
      this.target=game;this.at=now;
      this.view={...game};
      const copy=(item,before,prior)=>{
        if(!item)return item;
        const q={...item};
        if(before&&Math.hypot(item.x-before.x,item.y-before.y)<180){q.x=before.x;q.y=before.y;}
        if(item.pet)q.pet=copy(item.pet,before?.pet,prior?.pet);
        /* une balle a sa propre vitesse : avant, elle restait figee jusqu'au message suivant */
        if(Number.isFinite(item.vx)&&Number.isFinite(item.vy)){q._vx=item.vx;q._vy=item.vy;}
        else if(prior&&bon){q._vx=(item.x-prior.x)/ecoule;q._vy=(item.y-prior.y)/ecoule;if(Math.hypot(q._vx,q._vy)>900)q._vx=q._vy=0;}
        else{q._vx=prior&&before?before._vx||0:0;q._vy=prior&&before?before._vy||0:0;}
        return q;
      };
      for(const key of ['p','pet'])this.view[key]=copy(game[key],old?.[key],previous?.[key]);
      const bySlot=list=>new Map((list||[]).map(q=>[q.slot,q]));
      const beforeA=bySlot(old?.allies),priorA=bySlot(previous?.allies);
      this.view.allies=(game.allies||[]).map(q=>copy(q,beforeA.get(q.slot),priorA.get(q.slot)));
      for(const key of ['zombies','bullets','ebullets']){
        const before=new Map((old?.[key]||[]).map(q=>[q.netId,q]));
        const prior=new Map((previous?.[key]||[]).map(q=>[q.netId,q]));
        this.view[key]=game[key].map(q=>copy(q,before.get(q.netId),prior.get(q.netId)));
      }
      this.comparer(now);
      return this.view;
    }
    step(dt,input,now=performance.now(),playing=true){
      if(!this.target)return this.view;
      const k=this.sens,r=this.allure,age=Math.max(0,(now-this.at)/1000),lead=playing?Math.max(-.12*k,Math.min(.3*k,now/1000*k-age*k*(1-r)+this.off-this.target.t)):0,av=playing&&age<this.attente?dt*k*r:0;
      const smooth=(q,target,local=false)=>{
        if(!q||!target)return;
        if(local&&playing&&this.suivi&&now-this.at<1000){
          /* 9.37 (D553) : a l'arret, un petit ecart ne se rattrape pas sous ses yeux (le heros glissait apres le lacher) : il attend le prochain pas ; un grand ecart se corrige toujours */
          const e=Math.hypot(this.ex,this.ey);if(!input.mx&&!input.my&&e<26)return;
          const fort=e>70?18:6,part=1-Math.exp(-dt*fort),dx=this.ex*part,dy=this.ey*part;
          q.x+=input.mx*target.speed*r*dt+dx;q.y+=input.my*target.speed*r*dt+dy;this.ex-=dx;this.ey-=dy;this.cx+=dx;this.cy+=dy;return;
        }
        let x=target.x+(q._vx||0)*lead,y=target.y+(q._vy||0)*lead;
        if(local&&playing&&age<.25){
          // React immediately to the local stick; gently reconcile with the host.
          q.x+=input.mx*target.speed*r*dt;q.y+=input.my*target.speed*r*dt;
          x=target.x+input.mx*target.speed*lead/k;y=target.y+input.my*target.speed*lead/k;
        }else{q.x+=(q._vx||0)*av;q.y+=(q._vy||0)*av;}
        /* il avance a sa vitesse, et on le ramene doucement vers le vrai ; loin du vrai (roulade), plus vite */
        const alpha=1-Math.exp(-dt*(Math.hypot(x-q.x,y-q.y)>70?24:local?9:12));
        q.x+=(x-q.x)*alpha;q.y+=(y-q.y)*alpha;
      };
      smooth(this.view.p,this.target.p);smooth(this.view.pet,this.target.pet);
      const targets=new Map((this.target.allies||[]).map(q=>[q.slot,q]));
      for(const q of this.view.allies||[]){const t=targets.get(q.slot);smooth(q,t,q.slot===this.slot);if(q.pet&&t)smooth(q.pet,t.pet);}
      for(const key of ['zombies','bullets','ebullets'])this.view[key].forEach((q,i)=>smooth(q,this.target[key][i]));
      const moi=(this.view.allies||[]).find(q=>q.slot===this.slot);
      if(moi){this.pas.push([now,moi.x,moi.y,this.cx,this.cy]);if(this.pas.length>150)this.pas.shift();}
      this.view.t=this.target.t+lead;
      return this.view;
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports=CoopMotion;else root.CoopMotion=CoopMotion;
})(globalThis);
