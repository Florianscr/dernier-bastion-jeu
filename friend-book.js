/* Local social data. Public accounts and cross-device friendships need a backend. */
(function(root){
  'use strict';
  const NUMERO=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /* 9.46 (D572) : l'identifiant d'un ami est « appareil + emplacement ». Deux comptes sur la meme tablette ont donc le meme : le 2e ami est range avec « ~ » et le debut de son numero */
  const base=id=>String(id||'').split('~')[0];
  /* le meme joueur ? Quand les deux numeros sont connus, eux seuls comptent */
  const meme=(a,b)=>!!a&&!!b&&(NUMERO.test(a.num||'')&&NUMERO.test(b.num||'')?a.num===b.num:!!a.id&&base(a.id)===base(b.id));
  class FriendBook {
    constructor(storage,key){this.storage=storage;this.key=key;}
    read(){try{const value=JSON.parse(this.storage.getItem(this.key)||'[]');return Array.isArray(value)?value.slice(0,100):[];}catch(e){return [];}}
    write(value){try{this.storage.setItem(this.key,JSON.stringify(value));}catch(e){}}
    add(profile){
      if(!profile||typeof profile.id!=='string'||typeof profile.code!=='string'||!/^#[A-Z0-9_-]{3,24}$/.test(profile.code))return false;
      /* 9.45 (D545) : num = le numero donne par le serveur. Deux amis du meme nom ont deux numeros : on garde les deux */
      const num=NUMERO.test(profile.num||'')?profile.num:'';
      const nom=String(profile.name||'Ami').slice(0,24);
      /* meme appareil, autre numero, autre nom : un autre joueur, on le garde. Meme nom : il a refait son personnage, on le remplace */
      const list=this.read().filter(p=>!(num&&p.num===num)&&(base(p.id)!==profile.id||!!(num&&p.num&&p.name!==nom))&&(p.code!==profile.code||!!(num&&p.num)));
      let id=profile.id.slice(0,80);if(list.some(p=>p.id===id))id=id.slice(0,70)+'~'+num.slice(0,8);
      const ami={id,name:nom,code:profile.code};if(num)ami.num=num;list.push(ami);this.write(list.slice(-100));return true;
    }
    /* un ami croise dans une partie : son numero, et son nom s'il en a change. Rend vrai si la liste a change */
    voir(profile){
      if(!profile||!NUMERO.test(profile.num||'')||typeof profile.id!=='string')return false;
      const list=this.read(),p=list.find(q=>q.num===profile.num)||list.find(q=>q.id===profile.id&&!q.num);if(!p)return false;
      const avant=JSON.stringify(p);p.num=profile.num;
      if(!list.some(q=>q!==p&&q.id===profile.id))p.id=profile.id.slice(0,80);
      if(profile.name)p.name=String(profile.name).slice(0,24);if(/^#[A-Z0-9_-]{3,24}$/.test(profile.code||''))p.code=profile.code;
      if(JSON.stringify(p)===avant)return false;this.write(list);return true;
    }
    /* un ami d'avant la mise a jour, retrouve par le serveur */
    numero(id,name,num){
      if(!NUMERO.test(num||''))return false;const list=this.read();if(list.some(q=>q.num===num))return false;
      const p=list.find(q=>q.id===id&&q.name===name&&!q.num);if(!p)return false;p.num=num;this.write(list);return true;
    }
    remove(id){this.write(this.read().filter(p=>p.id!==id));}
    /* bloquer quelqu'un : lui seul quitte la liste */
    retirer(profile){this.write(this.read().filter(p=>!meme(p,profile)));}
  }
  FriendBook.meme=meme;FriendBook.base=base;
  class JoinLimits {
    constructor(storage,key,now=Date.now){this.storage=storage;this.key=key;this.now=now;}
    take(id){
      let entries={};try{entries=JSON.parse(this.storage.getItem(this.key)||'{}');}catch(e){}
      if(!entries||typeof entries!=='object'||Array.isArray(entries))entries={};
      const now=this.now(),clean={};
      for(const [key,value] of Object.entries(entries).slice(-200))if(Array.isArray(value)){const times=value.filter(t=>Number.isFinite(t)&&now-t<600000&&t<=now);if(times.length)clean[key]=times;}
      const times=Object.hasOwn(clean,id)?clean[id]:[];
      if(times.length>=3)return {ok:false,remaining:0,wait:Math.ceil((600000-(now-times[0]))/1000)};
      if(times.length&&now-times[times.length-1]<10000)return {ok:false,remaining:3-times.length,wait:Math.ceil((10000-now+times[times.length-1])/1000)};
      Object.defineProperty(clean,id,{value:[...times,now],enumerable:true,configurable:true,writable:true});
      try{this.storage.setItem(this.key,JSON.stringify(clean));}catch(e){}
      return {ok:true,remaining:2-times.length};
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={FriendBook,JoinLimits};else{root.FriendBook=FriendBook;root.JoinLimits=JoinLimits;}
})(globalThis);
