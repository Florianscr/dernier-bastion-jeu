/* Dernier Bastion : comptes joueurs (Supabase) et sauvegarde en ligne.
   - Écran de connexion avant le jeu : se connecter, créer un compte, ou jouer en invité.
   - « Rester connecté » : la session est gardée sur l'appareil (sinon elle s'arrête à la fermeture).
   - Un seul appareil connecté à la fois : le dernier qui se connecte prend la place, l'autre est prévenu
     et ne peut plus rien écrire en ligne (refusé aussi par le serveur).
   - La sauvegarde du jeu reste dans le navigateur (localStorage) ; ce fichier la recopie en ligne
     toutes les 15 s quand elle change, et la reprend en ligne au démarrage sur un autre appareil.
   Aucune clé secrète ici : la clé « publishable » est faite pour être dans le jeu, la sécurité est
   assurée par les règles du serveur (chaque joueur ne lit et n'écrit que sa propre sauvegarde). */
(function () {
  'use strict';
  var URL_SB = 'https://twmyfeesfntqpmuqfxol.supabase.co';
  var CLE = 'sb_publishable_i6CdDbij2iq7Rx8FT1HR3A_Tideo4d0';
  var K_ETAT = 'bastion-compte';
  var K_SESSION = 'bastion-compte-session';
  var K_APPAREIL = 'bastion-compte-appareil';

  /* --- ce qui part en ligne : les 3 personnages et ce qui est commun au compte --- */
  var CLES_FIXES = ['dernier-bastion-v1', 'dernier-bastion-v1-s2', 'dernier-bastion-v1-s3', 'dernier-bastion-slot',
    'dernier-bastion-coffre-commun', 'dernier-bastion-gemmes-communes', 'dernier-bastion-gemmes-achetees', 'dernier-bastion-coffre-partage', 'dernier-bastion-histoires', 'dernier-bastion-coffre-avant', 'dernier-bastion-achats', 'dernier-bastion-notes',
    'bastion-coffre-commun', 'bastion-bloques', 'bastion-raccourcis', 'bastion-friends-1', 'bastion-friends-2', 'bastion-friends-3'];

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lireJSON(t, d) { try { var v = JSON.parse(t); return v == null ? d : v; } catch (e) { return d; } }

  function etat() { return lireJSON(lsGet(K_ETAT), {}); }
  function majEtat(o) { var e = etat(); for (var k in o) e[k] = o[k]; lsSet(K_ETAT, JSON.stringify(e)); return e; }

  /* session : dans localStorage si « Rester connecté », sinon seulement pour cette ouverture du jeu */
  function session() { var s = lireJSON(lsGet(K_SESSION), null); if (s) return s; try { return lireJSON(sessionStorage.getItem(K_SESSION), null); } catch (e) { return null; } }
  function garderSession(s, rester) {
    lsDel(K_SESSION); try { sessionStorage.removeItem(K_SESSION); } catch (e) {}
    if (!s) return;
    var t = JSON.stringify(s);
    if (rester) lsSet(K_SESSION, t); else try { sessionStorage.setItem(K_SESSION, t); } catch (e) {}
  }
  function appareil() {
    var a = lsGet(K_APPAREIL);
    if (!a || a.length < 8) { a = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(); lsSet(K_APPAREIL, a); }
    return a;
  }

  function instantane() {
    var o = {};
    CLES_FIXES.forEach(function (k) { var v = lsGet(k); if (v !== null) o[k] = v; });
    return o;
  }
  function signature(o) {
    var t = JSON.stringify(o), h = 2166136261;
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + '-' + t.length;
  }
  /* 8.94 : un vrai personnage = une race, un nom ou un progrès (même règle que slotSave, src/11) : le jeu écrit aussi une partie
     « neuve » sans personnage au lancement, elle ne compte pas. Une partie illisible compte : on ne l'efface pas sans demander. */
  function aPerso(t) {
    if (!t) return false;
    var s; try { s = JSON.parse(t); } catch (e) { return true; }
    return !!s && !!(s.tribe || s.name || s.best > 0 || s.totalKills > 0 || s.xp > 0);
  }
  function vide(o) { return !o || !aPerso(o['dernier-bastion-v1']) && !aPerso(o['dernier-bastion-v1-s2']) && !aPerso(o['dernier-bastion-v1-s3']); }
  /* --- 8.95 : la partie suit toute seule d'un appareil à l'autre ---
     Avant : la question « Quelle partie garder ? » revenait presque à chaque fois, parce que le jeu réécrit tout seul des heures et des
     durées, et parce que l'appareil ne savait pas si son dernier envoi (fait en fermant) était bien arrivé.
     progres() : empreinte de ce que le joueur a vraiment gagné ou changé, sans ce que le jeu écrit tout seul. */
  var K_LIGNEE = 'bastion-lignee', K_SECOURS = 'bastion-compte-secours';
  /* 9.46 : notés tout seuls par le jeu (src/42b3 et 42b4) : jamais une raison de demander quelle partie garder */
  var K_HIST = 'dernier-bastion-histoires', K_AVANT = 'dernier-bastion-coffre-avant', K_PARTAGE = 'dernier-bastion-coffre-partage';
  /* heures, durées, endroit ; et les réglages d'affichage et de son (le jeu passe seul en « Graphismes : fluide » quand l'appareil rame) */
  /* points = points restants, recalculés par le jeu (niveau moins points dépensés) : les points dépensés, eux, comptent */
  var TOUT_SEUL = { points: 1, hsVu: 1, hsVrai: 1, mineH: 1, mesureOr: 1, tempsChap: 1, lieu: 1, gfx: 1, gfxManual: 1, bzoom: 1, camMode: 1, bview: 1, sound: 1, music: 1 };
  var PERSOS = ['dernier-bastion-v1', 'dernier-bastion-v1-s2', 'dernier-bastion-v1-s3'];
  /* compte créateur : le jeu remet lui-même ses florins ET ses gemmes à ces valeurs exactes à chaque enregistrement (topUp, src/01).
     Les deux à la fois, au chiffre près : un joueur normal très riche n'est jamais pris pour lui, tout son progrès compte. */
  function estCreateur(s) { return s.coins === 999999 && s.gems === 99999; }
  function ranger(v) {   /* clés triées, valeurs vides retirées : le serveur rend les clés dans un autre ordre */
    if (v === null || v === undefined || v === false || v === 0 || v === '') return undefined;
    if (Array.isArray(v)) { var l = v.map(function (x) { var y = ranger(x); return y === undefined ? null : y; }); return l.some(function (x) { return x !== null; }) ? l : undefined; }
    if (typeof v === 'object') { var o = {}, n = 0; Object.keys(v).sort().forEach(function (k) { var y = ranger(v[k]); if (y !== undefined) { o[k] = y; n++; } }); return n ? o : undefined; }
    return v;
  }
  /* compte créateur : le jeu remet chaque ressource à 100 ; seules ces 100 ne comptent pas, le reste est un vrai progrès */
  function sansPlein(b) { if (!b || typeof b !== 'object') return b; var o = {}; for (var k in b) if (b[k] !== 100) o[k] = b[k]; return o; }
  function progres(o) {
    var riche = false, r = {};
    PERSOS.forEach(function (k) {
      if (!o || !aPerso(o[k])) return;
      var s = lireJSON(o[k], null); if (!s || typeof s !== 'object') { r[k] = o[k]; return; }
      for (var t in TOUT_SEUL) delete s[t];
      if (estCreateur(s)) {
        /* créateur : niveau, bâtiments et points mis au maximum par le jeu, avec les succès de niveau qui vont avec */
        riche = true; ['coins', 'gems', 'xp', 'b'].forEach(function (x) { delete s[x]; });
        if (s.succes) for (var n in s.succes) if (/^niv\d/.test(n)) delete s.succes[n];
        s.res = sansPlein(s.res); s.bag = sansPlein(s.bag); }
      r[k] = s;
    });
    CLES_FIXES.forEach(function (k) {
      if (PERSOS.indexOf(k) >= 0 || k === 'dernier-bastion-slot' || k === 'dernier-bastion-notes' || k === K_HIST || k === K_AVANT || !o || typeof o[k] !== 'string') return;
      if (riche && (k === 'dernier-bastion-gemmes-communes' || k === 'dernier-bastion-gemmes-achetees')) return;   /* 8.98 : le pot des gemmes achetées */
      r[k] = lireJSON(o[k], o[k]); if (riche && k === 'dernier-bastion-coffre-commun') r[k] = sansPlein(r[k]);
    });
    return signature(ranger(r) || {});
  }
  /* la « lignée » : pour chaque appareil, le numéro de son dernier envoi contenu dans cette partie. Elle voyage avec la partie en ligne. */
  function lignee(o) { var l = o && lireJSON(o[K_LIGNEE], null); return l && typeof l === 'object' ? l : null; }
  function fusion(a, b) { var o = {}, k; for (k in a || {}) o[k] = a[k]; for (k in b || {}) o[k] = Math.max(o[k] || 0, +b[k] || 0); return o; }
  function contenue(a, b) { for (var k in a) if ((+a[k] || 0) > ((b || {})[k] || 0)) return false; return true; }
  /* copies de secours sur l'appareil avant tout remplacement. 9.25 (D360) : les parties écartées (le joueur a choisi l'autre, ou en a repris une) : les 3
     dernières, qu'il peut reprendre dans les Paramètres ; et une seule pour les reprises ordinaires, dont tout le progrès est déjà en ligne.
     Rend « faux » si la copie n'a pas pu être écrite : dans ce cas, rien ne doit être remplacé. */
  function copies() { var l = lireJSON(lsGet(K_SECOURS), []); return Array.isArray(l) ? l.filter(function (x) { return x && x.donnees; }) : []; }
  function copier(o, d) {
    if (vide(o)) return true;
    var p = progres(o), c = { le: Date.now(), proprio: d.proprio, lieu: d.lieu || 'ici', ecartee: !!d.ecartee, joue: d.joue || 0, lignee: d.lignee || null, p: p, donnees: {} }, l = copies(), a, b;
    CLES_FIXES.forEach(function (k) { if (typeof o[k] === 'string') c.donnees[k] = o[k]; });
    l = l.filter(function (x) { return !(x.p === p && x.proprio === c.proprio); });
    a = l.filter(function (x) { return x.ecartee; }); b = l.filter(function (x) { return !x.ecartee; });
    if (c.ecartee) a.unshift(c); else b.unshift(c);
    a = a.slice(0, 3); b = b.slice(0, 1);
    /* mémoire de l'appareil pleine : on retire les plus vieilles copies, jamais la nouvelle */
    for (;;) {
      try { var t = JSON.stringify(a.concat(b)); localStorage.setItem(K_SECOURS, t); return localStorage.getItem(K_SECOURS) === t; }
      catch (e) { if (c.ecartee ? b.length : b.length > 1) b.pop(); else if (a.length > (c.ecartee ? 1 : 0)) a.pop(); else return false; }
    }
  }
  function copieSecours(ecartee) { var e = etat(); return copier(instantane(), { proprio: e.proprio || null, ecartee: ecartee, joue: e.progLe || 0, lignee: e.lignee }); }
  function oublierSecours(uid) {
    var l = lireJSON(lsGet(K_SECOURS), []); if (!Array.isArray(l)) l = [];
    l = l.filter(function (x) { return x && x.proprio !== uid; }); if (l.length) lsSet(K_SECOURS, JSON.stringify(l)); else lsDel(K_SECOURS);
  }
  /* --- 9.25 (D360) : la date du dernier vrai progrès ---
     hsVu ne la donne pas : le jeu y écrit l'heure dès qu'il s'ouvre, une vieille partie jamais jouée passait donc pour la plus récente.
     On suit ce qui ne bouge qu'en jouant ; la date voyage avec la partie en ligne. */
  var K_PROGRES = 'bastion-progres';
  function nb(o) { var n = 0; for (var k in o || {}) if (o[k]) n++; return n; }
  function somme(o) { var n = 0; for (var k in o || {}) n += +o[k] || 0; return n; }
  function mesure(s) { var q = s.quetes || {}; return { xp: +s.xp || 0, quetes: Array.isArray(q.fait) ? q.fait.length : 0, tues: +s.totalKills || 0, best: +s.best || 0, montures: nb(s.mounts), objets: nb(s.items) }; }
  function marque(o) {
    return signature(PERSOS.map(function (k) { var s = o && aPerso(o[k]) ? lireJSON(o[k], null) : null; if (!s) return null; var m = mesure(s), q = s.quetes || {}; return [s.name, m, estCreateur(s) ? 0 : [+s.coins || 0, +s.gems || 0, somme(s.b), somme(s.res)], q.i || 0, q.e || 0, q.n || 0]; }));
  }
  var ouvertAvant = joueeLe(instantane());   /* la dernière heure notée par le jeu AVANT cette ouverture (ce fichier est lu avant le jeu) */
  function noterProgres() {
    if (window.__compteBloque) return;
    var o = instantane(); if (vide(o)) return;
    var m = marque(o), e = etat(); if (e.prog === m) return;
    /* première mesure sur cet appareil : on ne connaît que la dernière ouverture (progSur : faux) */
    majEtat(e.prog ? { prog: m, progLe: premierNote ? ouvertAvant || Date.now() : Date.now(), progSur: true } : { prog: m, progLe: ouvertAvant, progSur: false });
  }
  var premierNote = true;
  function dateProgres(o) { var p = o && lireJSON(o[K_PROGRES], null); return p && +p.le ? { le: +p.le, sur: !!p.sur } : { le: joueeLe(o), sur: false }; }
  /* --- 9.25 (D361) : ce qui se compte par jour suit le compte, pas la partie : en changeant de partie, on garde le plus récent des deux
     (coffre du jour et sa série, quêtes du jour, gains réduits des donjons et du colisée, sacs d'or, commandes, repas des familiers). --- */
  var K_COFFRE = 'bastion-coffre-commun';
  function jourOk(j) { return typeof j === 'string' && j <= new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); }   /* une date trop loin : horloge déréglée, elle ne gagne pas */
  function plusRecent(a, b, cle, egal) {
    if (!b || typeof b !== 'object' || !b[cle] || !jourOk(b[cle])) return a;
    if (!a || typeof a !== 'object' || !a[cle] || !jourOk(a[cle]) || b[cle] > a[cle]) return b;
    return b[cle] === a[cle] ? egal(a, b) : a;
  }
  function maxi(a, b) { var o = {}, k; for (k in a || {}) o[k] = a[k]; for (k in b || {}) o[k] = Math.max(+o[k] || 0, +b[k] || 0); return o; }
  function faites(q) { var n = 0; ((q && (q.l || q.liste)) || []).forEach(function (x) { if (x && x.fait) n++; }); return n; }
  function serie(a, b) { return (+b.streak || 0) > (+a.streak || 0) ? b : a; }
  /* 9.46 : la note du coffre commun (src/42b4) quand la partie o vient d'un appareil pas encore à jour : il ne la connaît pas, elle manque. On la refait avec celle d'ici.
     Ce qui a été déposé ICI depuis la mise à jour reste à part ; le reste du coffre de o se reprend (l'autre appareil ne prévenait pas). Aucun personnage en commun : ce n'est
     pas la même partie, on ne mélange rien, le jeu fera sa propre note. */
  function avantSuivre(o, ici) {
    var a = lireJSON(ici[K_AVANT], null), c = lireJSON(o[K_PARTAGE], null) || {}, d = lireJSON(ici[K_PARTAGE], null) || {}, r = { p: {}, res: {}, obj: {}, ex: {}, pot: {} }, commun = false;
    if (!a || !a.p) return null;
    PERSOS.forEach(function (k, i) {
      var x = aPerso(o[k]) && lireJSON(o[k], null), y = aPerso(ici[k]) && lireJSON(ici[k], null); if (!x || !x.tribe) return;
      var meme = !!y && y.tribe === x.tribe && y.name === x.name; if (meme) commun = true;
      if (!meme || a.p[i + 1]) r.p[i + 1] = [x.tribe, +x.xp || 0];
    });
    if (!commun) return null;
    ['res', 'obj', 'pot'].forEach(function (k) {
      var A = a[k] || {}, C = c[k] || {}, D = d[k] || {};
      for (var id in C) { var n = +C[id] || 0, neuf = Math.max(0, (+D[id] || 0) - (+A[id] || 0)), v = Math.min(n, Math.max(+A[id] || 0, n - neuf)); if (v > 0) r[k][id] = v; }
    });
    /* les exemplaires avec une qualité : tous ceux du coffre, moins ceux déposés ici depuis */
    for (var id in c.ex || {}) {
      if (!Array.isArray(c.ex[id]) || !r.obj[id]) continue; var L = c.ex[id].slice(), N = ((d.ex || {})[id] || []).slice(), V = (a.ex || {})[id] || [], sans = function (T, x) { for (var i = 0; i < T.length; i++) if (T[i].q === x.q && T[i].o === x.o) { T.splice(i, 1); return; } };
      V.forEach(function (x) { sans(N, x); }); N.forEach(function (x) { sans(L, x); }); if (L.length) { r.ex[id] = L; r.obj[id] = L.length; } else delete r.obj[id];
    }
    return JSON.stringify(r);
  }
  /* même progrès des deux côtés : on garde la partie d'ici, et ce que l'autre appareil savait de plus : une histoire finie, une note du coffre plus juste (la plus petite) */
  function noterDe(o) {
    if (!o || window.__compteBloque) return; var h1 = lireJSON(lsGet(K_HIST), null), h3 = maxi(h1, lireJSON(o[K_HIST], null)), a = lireJSON(lsGet(K_AVANT), null), b = lireJSON(o[K_AVANT], null);
    if (JSON.stringify(h3) !== JSON.stringify(h1 || {})) lsSet(K_HIST, JSON.stringify(h3));
    if (a && a.p && b && b.p) { var t = function (x) { var n = 0; ['res', 'obj', 'pot'].forEach(function (k) { n += somme(x[k]); }); return n; }; if (t(b) < t(a) || nb(b.p) < nb(a.p)) lsSet(K_AVANT, JSON.stringify(b)); }
  }
  function avecJour(o, autre) {
    var r = {}, k; for (k in o) r[k] = o[k]; if (!autre) return r;
    var c = plusRecent(lireJSON(r[K_COFFRE], null), lireJSON(autre[K_COFFRE], null), 'last', serie); if (c) r[K_COFFRE] = JSON.stringify(c);
    /* 9.46 : une histoire finie le reste, quelle que soit la partie gardée */
    var h1 = lireJSON(r[K_HIST], null), h2 = lireJSON(autre[K_HIST], null); if (h2 && typeof h2 === 'object') { var h3 = maxi(h1, h2); if (JSON.stringify(h3) !== JSON.stringify(h1)) r[K_HIST] = JSON.stringify(h3); }
    if (!r[K_AVANT] && autre[K_AVANT]) { var av = avantSuivre(r, autre); if (av) r[K_AVANT] = av; }
    PERSOS.forEach(function (p) {
      if (!aPerso(r[p]) || !aPerso(autre[p])) return;
      var a = lireJSON(r[p], null), b = lireJSON(autre[p], null); if (!a || !b) return; var avant = r[p], ch = false;
      var met = function (nom, v) { if (v && v !== a[nom]) { a[nom] = v; ch = true; } };
      met('daily', plusRecent(a.daily, b.daily, 'last', serie));
      met('qj', plusRecent(a.qj, b.qj, 'j', function (x, y) { return faites(y) > faites(x) ? y : x; }));
      met('djJour', plusRecent(a.djJour, b.djJour, 'j', function (x, y) { return { j: x.j, f: maxi(x.f, y.f), n: maxi(x.n, y.n) }; }));
      met('orJour', plusRecent(a.orJour, b.orJour, 'j', function (x, y) { return (+y.n || 0) > (+x.n || 0) ? y : x; }));
      met('petRepas', plusRecent(a.petRepas, b.petRepas, 'j', function (x, y) { return { j: x.j, n: maxi(x.n, y.n) }; }));
      met('cmd', plusRecent(a.cmd, b.cmd, 'jour', function (x, y) { return faites(y) > faites(x) ? y : x; }));
      r[p] = ch ? JSON.stringify(a) : avant;
    });
    return r;
  }
  function appliquer(o) {
    /* le jeu ne doit plus réécrire l'ancienne partie par-dessus (il enregistre toutes les 2 s et en quittant) */
    window.__compteBloque = true;
    CLES_FIXES.forEach(function (k) { lsDel(k + '-secours'); lsDel(k); });   /* 9.25 : la copie d'abord : une coupure au milieu ne la laisse jamais seule */
    for (var k in o) if (CLES_FIXES.indexOf(k) >= 0 && typeof o[k] === 'string') lsSet(k, o[k]);
  }
  /* 8.95 : la sauvegarde ne contient que l'XP : même calcul du niveau que le jeu (xpSeuilNiv, src/20b) */
  function niveau(xp) { var n = 1; for (var i = 2; i <= 50; i++) if ((+xp || 0) >= Math.round(2100000 * Math.pow((i - 1) / 49, 2.4))) n = i; return n; }
  /* dernière fois où cette partie a été jouée (heure sûre notée par le jeu) */
  function joueeLe(o) { var t = 0; PERSOS.forEach(function (k) { var s = o && lireJSON(o[k], null); if (s && +s.hsVu > t) t = +s.hsVu; }); return t; }
  /* petit résumé lisible d'une sauvegarde : noms des personnages. 9.25 : ce qui aide à reconnaître sa partie (quêtes finies, montures, équipements) */
  function resume(o) {
    var n = [], pl = function (x, m) { return x + ' ' + m + (x > 1 ? 's' : ''); };
    PERSOS.forEach(function (k) {
      if (!o || !aPerso(o[k])) return; var s = lireJSON(o[k], null); if (!s) { n.push('une partie illisible'); return; }   /* 8.94 : avant, « aucun personnage » */
      var nom = s.name || s.pseudo || 'Personnage', niv = niveau(s.xp), m = mesure(s);
      n.push(nom + ' (' + [niv ? 'niv. ' + niv : '', m.quetes > 1 ? m.quetes + ' quêtes finies' : m.quetes ? '1 quête finie' : '', m.montures ? pl(m.montures, 'monture') : '', m.objets ? pl(m.objets, 'équipement') : '', m.best > 0 ? 'record vague ' + m.best : '', (+s.coins || 0).toLocaleString('fr-FR') + ' florins'].filter(Boolean).join(', ') + ')');
    });
    return n.length ? n.join(' ; ') : 'aucun personnage';
  }
  /* la partie nettement plus avancée des deux ('a', 'b' ou ''). 9.25 (D364) : au moins un niveau, une quête, une monture ou deux équipements de plus, et rien de
     nettement plus petit en face, florins compris ; sinon, rien n'est écrit (un seul monstre tué de plus suffisait, même avec dix fois moins de florins) */
  function plusAvancee(a, b) {
    var t = function (o) { var r = { niv: 0, quetes: 0, montures: 0, objets: 0, or: 0 }; PERSOS.forEach(function (k) { var s = o && aPerso(o[k]) ? lireJSON(o[k], null) : null; if (!s) return; var m = mesure(s); r.niv += niveau(m.xp); r.quetes += m.quetes; r.montures += m.montures; r.objets += m.objets; r.or += +s.coins || 0; }); return r; };
    var net = function (x, y) { return x.niv > y.niv || x.quetes > y.quetes || x.montures > y.montures || x.objets > y.objets + 1; }, riche = function (x, y) { return x.or - y.or > 500 && x.or > y.or * 1.2; };
    var A = t(a), B = t(b); return net(A, B) && !net(B, A) && !riche(B, A) ? 'a' : net(B, A) && !net(A, B) && !riche(A, B) ? 'b' : '';
  }
  function dateFr(t) { try { return new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  /* --- appels au serveur (sans bibliothèque) --- */
  function appel(chemin, opt) {
    opt = opt || {};
    var h = { apikey: CLE, 'Content-Type': 'application/json' };
    if (opt.jeton) h.Authorization = 'Bearer ' + opt.jeton;
    if (opt.prefer) h.Prefer = opt.prefer;
    /* 8.94 : une demande sans réponse est abandonnée au bout d'une minute (sinon plus rien ne partait ensuite) */
    var stop = window.AbortController && !opt.keepalive ? new AbortController() : null;
    if (stop) setTimeout(function () { stop.abort(); }, 60000);
    return fetch(URL_SB + chemin, { signal: stop ? stop.signal : undefined, method: opt.methode || 'GET', headers: h, body: opt.corps ? JSON.stringify(opt.corps) : undefined, keepalive: !!opt.keepalive })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = lireJSON(t, t);
          if (!r.ok) { var err = new Error((d && (d.msg || d.message || d.error_description || d.error)) || ('Erreur ' + r.status)); err.code = d && (d.error_code || d.code); err.status = r.status; throw err; }
          return d;
        });
      });
  }
  function horsLigne(e) { return !!e && !e.status && (e.name === 'AbortError' || /Failed to fetch|NetworkError|Load failed|network|delai/i.test(e.message || '')); }
  function messageErreur(e) {
    var c = (e && (e.code || '')) + ' ' + (e && e.message || '');
    if (horsLigne(e)) return 'Pas de connexion internet. Tu peux jouer en invité et te connecter plus tard.';
    if (/invalid_credentials|Invalid login/i.test(c)) return 'E-mail ou mot de passe incorrect.';
    if (/user_already_exists|already registered/i.test(c)) return 'Un compte existe déjà avec cet e-mail : connecte-toi.';
    if (/weak_password|at least 6|Password should/i.test(c)) return 'Mot de passe trop court ou trop simple : 8 caractères minimum.';
    if (/email_not_confirmed|not confirmed/i.test(c)) return 'Confirme d’abord ton adresse : clique sur le lien reçu par e-mail.';
    if (/email_address_invalid|invalid format|validate email/i.test(c)) return 'Cette adresse e-mail n’est pas valide.';
    if (/rate|too many|security purposes/i.test(c)) return 'Trop d’essais d’un coup : réessaie dans une minute.';
    if (/same_password|different from the old/i.test(c)) return 'Choisis un mot de passe différent de l’ancien.';
    return 'Un souci est survenu (' + ((e && e.message) || 'inconnu') + '). Réessaie.';
  }

  function decoderJWT(j) { try { return JSON.parse(atob(j.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } }
  function sessionDepuis(d, rester) {
    var p = decoderJWT(d.access_token);
    return { access: d.access_token, refresh: d.refresh_token, exp: (p.exp || 0) * 1000, uid: p.sub || (d.user && d.user.id), email: (d.user && d.user.email) || p.email || '', cree: (d.user && d.user.created_at && Date.parse(d.user.created_at)) || 0, rester: !!rester };
  }
  /* jeton toujours valide : on le renouvelle s'il expire dans moins de 2 minutes */
  var renouv = null;
  function jeton() {
    var s = session(); if (!s) return Promise.reject(new Error('pas connecté'));
    if (s.exp - Date.now() > 120000) return Promise.resolve(s.access);
    if (renouv) return renouv;
    renouv = appel('/auth/v1/token?grant_type=refresh_token', { methode: 'POST', corps: { refresh_token: s.refresh } })
      .then(function (d) { var n = sessionDepuis(d, s.rester); garderSession(n, s.rester); renouv = null; return n.access; },
        function (e) { renouv = null; if (e.status === 400 || e.status === 401) { garderSession(null); majEtat({ mode: null }); } throw e; });
    return renouv;
  }

  /* --- un seul appareil à la fois --- */
  function prendrePlace() {
    var s = session();
    /* 9.25 : un envoi encore en route arriverait juste après avoir pris la place : on attend sa réponse */
    return (envoiEnCours && envoiP ? envoiP : Promise.resolve()).then(jeton).then(function (j) {
      return appel('/rest/v1/appareil_actif?on_conflict=user_id', { methode: 'POST', jeton: j, prefer: 'resolution=merge-duplicates,return=minimal', corps: { user_id: s.uid, appareil: appareil() } });
    });
  }
  function appareilActif() {
    var s = session();
    return jeton().then(function (j) { return appel('/rest/v1/appareil_actif?select=appareil&user_id=eq.' + s.uid, { jeton: j }); })
      .then(function (l) { return l && l[0] ? l[0].appareil : null; });
  }

  /* --- sauvegarde en ligne --- */
  function lireEnLigne() {
    var s = session();
    return jeton().then(function (j) { return appel('/rest/v1/sauvegardes?select=donnees,maj,appareil&user_id=eq.' + s.uid, { jeton: j }); })
      .then(function (l) { return l && l[0] ? l[0] : null; });
  }
  var sigEnCours = null;
  var envoiEnCours = false, ejecte = false, envoiP = null, envoiErreur = null;   /* 8.94 : l'envoi en cours, et pourquoi le dernier a échoué */
  function envoyer(force, keepalive) {
    var s = session(); if (!s || ejecte) return Promise.resolve(false);
    var o = instantane(), sig = signature(o), e = etat();
    /* 8.95 : en quittant, on envoie même si un envoi plus ancien est encore en route (avant : les dernières secondes ne partaient pas) */
    if (envoiEnCours && !(keepalive && sig !== sigEnCours)) return Promise.resolve(false);
    if (!force && sig === e.envoye) return Promise.resolve(false);
    /* 8.94 : l'envoi automatique ne part jamais avant que le joueur ait choisi sa partie, ni avec la partie d'un invité ou d'un autre compte
       (un invité qui se connectait voyait sa partie en ligne remplacée au bout de quelques secondes, pendant qu'il choisissait) */
    if (!force && (enSynchro || (ecran && ecran.dataset.choix) || e.proprio !== s.uid)) return Promise.resolve(false);
    if (vide(o)) return Promise.resolve(false);   /* 8.94 : jamais de sauvegarde en ligne sans aucun personnage (elle pouvait ensuite effacer une vraie partie) */
    envoiEnCours = true; envoiErreur = null; sigEnCours = sig;
    /* 8.95 : l'envoi est noté AVANT de partir : si le jeu se ferme avant la réponse, on saura au retour s'il est arrivé */
    var moi = appareil(), lig = fusion(e.lignee), colis = {}, prog = progres(o); lig[moi] = (lig[moi] || 0) + 1;
    for (var c in o) colis[c] = o[c]; colis[K_LIGNEE] = JSON.stringify(lig); noterProgres(); colis[K_PROGRES] = JSON.stringify({ le: etat().progLe || 0, sur: !!etat().progSur });
    var env = e.envois || [];   /* même progrès que l'envoi d'avant : on garde le premier numéro (sinon, un appareil laissé ouvert hors ligne chassait les vrais envois de la liste) */
    if (!env.length || env[0].p !== prog) env = [{ n: lig[moi], p: prog }].concat(env).slice(0, 8);
    majEtat({ lignee: lig, envois: env });
    var jeu = 0; try { jeu = +(document.querySelector('script[src*="main.js"]').src.match(/v=(\d+)/) || [])[1] || 0; } catch (er) {}
    envoiP = jeton().then(function (j) {
      return appel('/rest/v1/sauvegardes?on_conflict=user_id', { methode: 'POST', jeton: j, keepalive: keepalive && JSON.stringify(colis).length < 60000, prefer: 'resolution=merge-duplicates,return=representation',
        corps: { user_id: s.uid, donnees: colis, jeu: jeu, appareil: moi } });
    }).then(function (l) {
      envoiEnCours = false;
      majEtat({ confirme: Math.max(lig[moi], etat().confirme || 0), envoye: sig, majServeur: l && l[0] ? l[0].maj : new Date().toISOString(), proprio: s.uid, dernierEnvoi: Date.now() });
      return true;
    }, function (er) {
      envoiEnCours = false; envoiErreur = er;
      /* refusé par le serveur = un autre appareil a pris la place */
      if (er.status === 401 || er.status === 403 || /row-level security/i.test(er.message)) verifierPlace();
      return false;
    });
    return envoiP;
  }
  function enChoix() { return !!enSynchro || !!(ecran && ecran.dataset.choix); }
  function verifierPlace() {
    /* 9.25 (D360) : jamais pendant la question « Quelle partie garder ? » ni pendant la comparaison : l'autre appareil est encore l'appareil actif, « Connecté ailleurs » recouvrait la question */
    if (!session() || ejecte || enChoix()) return;
    appareilActif().then(function (a) { if (a && a !== appareil() && !enChoix()) montrerEjecte(); }, function () {});
  }

  /* au démarrage, connecté : on compare avec la sauvegarde en ligne */
  var enSynchro = 0;
  function synchroDemarrage() {
    enSynchro++;
    return synchroComparer().then(function (x) { enSynchro--; return x; }, function (er) { enSynchro--; throw er; });
  }
  function synchroComparer() {
    var s = session(); if (!s) return Promise.resolve();
    return lireEnLigne().then(function (r) {
      var loc = instantane(), e = etat(), sigLoc = signature(loc);
      var proprioOk = e.proprio === s.uid;
      if (!r) { return prendrePlace().then(function () { if (vide(loc)) { majEtat({ envoye: null, majServeur: null, proprio: s.uid }); return false; } return envoyer(true); }); }
      /* 8.94 : rien d'utile en ligne (aucun personnage) et une partie ici : on garde celle d'ici, sans poser de question ; sauf si elle est à un autre compte */
      if (vide(r.donnees) && !vide(loc) && (!e.proprio || proprioOk || e.proprio === 'invite')) return prendrePlace().then(function () { return envoyer(true); });
      var aMoi = proprioOk || !e.proprio || e.proprio === 'invite';   /* la partie d'un autre compte ne se mélange pas à celle-ci */
      var enLigne = function () { return prendrePlace().then(function () { reprendre(r, false, aMoi); }); };
      /* 9.25 (D360) : si la partie en ligne est le dernier envoi d'ici, sa lignée est déjà la nôtre : on n'y remet pas les envois d'une partie écartée */
      var dIci = function () { return prendrePlace().then(function () { majEtat({ lignee: r.maj === e.majServeur ? e.lignee : fusion(etat().lignee, lignee(r.donnees)), proprio: s.uid }); return envoyer(true); }); };
      if (vide(loc) || (e.proprio && !proprioOk && e.proprio !== 'invite')) return enLigne();
      var pLoc = progres(loc), moi = appareil(), lr = lignee(r.donnees);
      if (pLoc === progres(r.donnees)) { if (aMoi) noterDe(r.donnees); return dIci(); }   /* même progrès des deux côtés : rien à demander, rien à recharger */
      if (proprioOk) {
        /* la partie en ligne vient d'ici, ou ne contient rien que cet appareil n'ait déjà : on continue avec celle d'ici */
        if (r.maj === e.majServeur || (lr ? contenue(lr, e.lignee) : r.appareil === moi)) return dIci();
        /* un autre appareil a joué depuis. Le progrès d'ici est déjà dans la partie en ligne (reçu d'elle, ou envoi bien arrivé) : on prend celle en ligne */
        var arrive = lr ? (+lr[moi] || 0) : (e.confirme || 0);   /* pas de lignée : l'autre appareil n'est pas encore à jour, on se fie aux envois dont la réponse est arrivée */
        if (pLoc === e.recu || (sigLoc === e.envoye && (!lr || (e.confirme || 0) <= arrive)) || (e.envois || []).some(function (x) { return x.n <= arrive && x.p === pLoc; })) return enLigne();
      }
      /* vrai progrès des deux côtés (ou partie d'invité et compte déjà rempli) : le joueur choisit */
      return choisirPartie(loc, r);
    });
  }
  /* ecartee : le joueur a choisi celle en ligne, celle d'ici est gardée parmi les parties à reprendre */
  function reprendre(r, ecartee, aMoi) {
    if (!copieSecours(ecartee) && ecartee) throw new Error('memoire');
    var ancien = etat(), d = r.donnees || {}, dp = dateProgres(d); appliquer(aMoi === false ? d : avecJour(d, instantane()));
    var o = instantane();
    majEtat({ envoye: signature(o), majServeur: r.maj, proprio: session().uid, recu: progres(o), envois: [], lignee: fusion(ancien.lignee, lignee(d)), prog: marque(o), progLe: dp.le, progSur: dp.sur });
    sessionStorage.setItem('bastion-compte-recharge', '1');
    location.reload();
  }
  /* le joueur a choisi une partie (o) contre celle en ligne : celle en ligne est d'abord copiée ici, puis remplacée.
     lig : les envois que cette partie contient vraiment. Ceux de la partie écartée n'y sont pas : l'appareil qui l'avait posera la question au lieu de la perdre. */
  function imposer(o, lig, prog, force) {
    var moi = appareil(), uid = session().uid;
    return prendrePlace().then(lireEnLigne).then(function (r) {
      if (r && !vide(r.donnees) && progres(r.donnees) !== progres(o) && !copier(r.donnees, { proprio: uid, lieu: 'ligne', ecartee: true, joue: dateProgres(r.donnees).le, lignee: lignee(r.donnees) })) throw new Error('memoire');
      var n = avecJour(avecJour(o, r && r.donnees), instantane()), ici = instantane(), change = force || PERSOS.some(function (k) { return n[k] !== ici[k]; }), e = etat(), l2 = fusion(lig), avant = ici;
      l2[moi] = Math.max(l2[moi] || 0, (e.lignee || {})[moi] || 0, ((r && lignee(r.donnees)) || {})[moi] || 0);
      /* le jeu tourne derrière : s'il faut changer une partie, il ne doit plus réécrire la sienne par-dessus */
      if (change) appliquer(n); else { if (n[K_COFFRE]) lsSet(K_COFFRE, n[K_COFFRE]); if (n[K_HIST]) lsSet(K_HIST, n[K_HIST]); }
      majEtat({ lignee: l2, envois: [], recu: null, prog: marque(instantane()), progLe: prog.le, progSur: prog.sur });
      return envoyer(true).then(function (ok) {
        if (ok) return change;
        if (change) { appliquer(avant); window.__compteBloque = false; }
        majEtat({ lignee: e.lignee, envois: e.envois || [], recu: e.recu || null, prog: e.prog, progLe: e.progLe, progSur: e.progSur });
        throw envoiErreur || new Error('Failed to fetch');
      });
    });
  }
  function recharger() { sessionStorage.setItem('bastion-compte-recharge', '1'); location.reload(); }

  /* --- interface --- */
  var CSS = '' +
    '#compteE{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px;overflow-y:auto;' +
    'background:#1a0f08 url(art/menu/fond_selection_v2.webp) center/cover no-repeat;font-family:Nunito,system-ui,sans-serif;color:#4a2e1a}' +
    '#compteE::before{content:"";position:fixed;inset:0;background:rgba(20,10,4,.45);backdrop-filter:blur(3px)}' +
    '#compteE .cc{position:relative;width:min(430px,100%);margin:auto;border:14px solid transparent;border-radius:24px;' +
    'background:linear-gradient(#f1dfb8,#f1dfb8) padding-box,linear-gradient(#7a4a26,#7a4a26) border-box;box-shadow:0 0 0 3px #2a160c,0 12px 0 3px rgba(0,0,0,.4),inset 0 0 40px rgba(120,70,20,.3);' +
    'padding:14px 18px 16px;display:flex;flex-direction:column;gap:9px;text-align:center}' +
    '#compteE h1{font-family:"Lilita One",Nunito,sans-serif;font-weight:400;font-size:2rem;margin:0;color:#3a2214;letter-spacing:.5px}' +
    '#compteE h2{font-family:"Lilita One",Nunito,sans-serif;font-weight:400;font-size:1.25rem;margin:0;color:#3a2214}' +
    '#compteE p{margin:0;font-size:.92rem;line-height:1.35}' +
    '#compteE .onglets{display:flex;gap:6px}' +
    '#compteE .onglets button{flex:1;font:800 .95rem Nunito,sans-serif;padding:.5em;border:3px solid #6a4428;border-radius:12px;background:#e6cf9f;color:#5a3a22;cursor:pointer}' +
    '#compteE .onglets button[aria-pressed=true]{background:#fff6dc;color:#2a160c;text-decoration:underline;text-underline-offset:4px}' +
    '#compteE label.ch{display:flex;flex-direction:column;align-items:stretch;gap:3px;text-align:left;font-weight:800;font-size:.9rem}' +
    '#compteE input[type=email],#compteE input[type=password],#compteE input[type=text]{font:700 1rem Nunito,sans-serif;padding:.55em .7em;border:3px solid #6a4428;border-radius:10px;background:#fffaf0;color:#2a160c;width:100%;box-sizing:border-box}' +
    '#compteE input:focus{outline:3px solid #2a160c;outline-offset:1px}' +
    '#compteE .mdp{position:relative}#compteE .mdp input{padding-right:4.6em}' +
    '#compteE .mdp button{position:absolute;right:6px;top:50%;transform:translateY(-50%);font:800 .8rem Nunito,sans-serif;border:0;background:none;color:#5a3a22;text-decoration:underline;cursor:pointer;padding:6px}' +
    '#compteE label.case{display:flex;align-items:center;gap:8px;font-weight:800;font-size:.92rem;cursor:pointer;justify-content:flex-start}' +
    '#compteE label.case input{width:22px;height:22px;accent-color:#7a4a26;margin:0}' +
    '#compteE .b{font-family:"Lilita One",Nunito,sans-serif;font-size:1.15rem;padding:.5em .8em;border:3px solid #2a160c;border-radius:14px;background:#ffc23a;color:#2a160c;box-shadow:0 4px 0 #2a160c;cursor:pointer}' +
    '#compteE .b:active{transform:translateY(3px);box-shadow:0 1px 0 #2a160c}' +
    '#compteE .b.alt{background:#fff6dc}' +
    /* 8.92 : l'ombre du bouton ne touche plus la ligne de texte du dessous */
    '#compteE [data-invite]{margin-bottom:14px}' +
    '#compteE .b[disabled]{opacity:.6;cursor:wait}' +
    '#compteE .lien{border:0;background:none;font:800 .88rem Nunito,sans-serif;color:#5a3a22;text-decoration:underline;cursor:pointer;padding:2px}' +
    '#compteE .sep{display:flex;align-items:center;gap:8px;font-weight:800;font-size:.85rem;color:#7a5a3a}#compteE .sep::before,#compteE .sep::after{content:"";flex:1;border-top:2px solid #b08a5a}' +
    '#compteE .err{background:#fff;border:3px solid #2a160c;border-radius:10px;padding:.45em .6em;font-weight:800;font-size:.9rem;text-align:left}' +
    '#compteE .err::before{content:"⚠ ";}' +
    '#compteE .ok{background:#fffaf0;border:3px dashed #6a4428;border-radius:10px;padding:.45em .6em;font-weight:800;font-size:.9rem}' +
    '#compteE .adr{overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}#compteE .aide{display:block;margin-top:.3em}#compteE .deux{display:flex;flex-wrap:wrap;gap:8px;margin-top:.5em}#compteE .deux .b{flex:1 1 9em;font-size:1rem;min-height:44px}' +
    '#compteE .choix{display:flex;flex-direction:column;gap:8px}#compteE .choix .b{font-size:1rem;text-align:left;line-height:1.25}#compteE .choix small{display:block;font:700 .82rem Nunito,sans-serif}' +
    '#compteE .petit{font-size:.8rem;color:#6a4a30}' +
    '#compteE .pied a{color:#5a3a22;font-weight:800}#compteE .pied .mail{user-select:all;-webkit-user-select:all;font-weight:800}' +
    '#compteE .champ-suppr{font:800 1rem Nunito,sans-serif;padding:.5em;border:3px solid #7a4a26;border-radius:10px;text-align:center;text-transform:uppercase}' +
    '@media (max-height:520px){#compteE .cc{padding:8px 14px 10px;gap:6px;border-width:10px}#compteE h1{font-size:1.5rem}#compteE p{font-size:.85rem}' +
    '#compteE input[type=email],#compteE input[type=password]{padding:.4em .6em}#compteE .b{font-size:1.02rem;padding:.4em .7em}#compteE .logo{display:none}#compteE [data-invite]{margin-bottom:6px}' +
    /* 9.48 (D675) : la création a un champ de plus : sans le titre et plus serrée, son bouton se voit dès l'ouverture sur un téléphone couché */
    '#compteE .tout.creer{display:none}#compteE form.creer{gap:4px!important}#compteE form.creer label.ch{gap:1px}#compteE form.creer .ch input{padding:.3em .6em}#compteE form.creer .mdp input{padding-right:4.6em}#compteE form.creer .deux{flex-wrap:nowrap}#compteE form.creer .deux .b{flex:1 1 0;min-width:0;padding:.3em .2em;font-size:.95rem;line-height:1.1}}' +
    '@media (max-height:520px) and (min-width:700px){#compteE .cc{width:min(720px,100%);display:grid;grid-template-columns:1fr 1fr;column-gap:16px;align-items:start;text-align:left}' +
    '#compteE .cc>.tout{grid-column:1/-1;text-align:center}#compteE .cc>.gauche{grid-column:1;display:flex;flex-direction:column;gap:6px}#compteE .cc>.droite{grid-column:2;display:flex;flex-direction:column;gap:6px;justify-content:center;height:100%}#compteE .cc>.gauche.seul{grid-column:1/-1}}';

  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function echap(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var ecran = null;
  function ouvrirEcran(html) {
    if (!document.getElementById('compteCss')) { var st = document.createElement('style'); st.id = 'compteCss'; st.textContent = CSS; document.head.appendChild(st); }
    if (!ecran) { ecran = document.createElement('div'); ecran.id = 'compteE'; ecran.setAttribute('role', 'dialog'); ecran.setAttribute('aria-modal', 'true'); document.body.appendChild(ecran); }
    ecran.innerHTML = '<div class="cc">' + html + '</div>';
    ecran.hidden = false; delete ecran.dataset.choix;   /* 9.25 : remis par la question elle-même */
    /* le jeu ne doit pas recevoir les touches tapées dans les champs */
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { ecran.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
    return ecran;
  }
  function fermerEcran() { if (ecran) { ecran.remove(); ecran = null; } }

  /* 9.27 (D380) : une faute dans la fin de l'adresse (gmaio.com) : le mail de confirmation partait dans le vide. Rend l'adresse corrigée, ou null si rien n'est à demander.
     Seulement une question : l'adresse tapée peut toujours être gardée. Calcul fait ici, sans rien envoyer. */
  function adresseProche(email) {
    var at = email.lastIndexOf('@'), dom = email.slice(at + 1).toLowerCase(), pt = dom.indexOf('.'), nom = dom.slice(0, pt), fin = dom.slice(pt + 1); if (at < 1 || pt < 1 || !fin) return null;
    var CONNUS = { gmail: ['com'], hotmail: ['fr', 'com'], outlook: ['fr', 'com'], yahoo: ['fr', 'com'], icloud: ['com'], orange: ['fr'], free: ['fr'], sfr: ['fr'], laposte: ['net'], wanadoo: ['fr'], live: ['fr'] };
    /* de vrais services qui ressemblent aux nôtres : jamais de question */
    if (/^(g?mx|mail|email|ymail|rocketmail|googlemail|msn|me|mac|aol|neuf|bbox|cloud|wahoo|mailo|proton|protonmail|numericable)$/.test(nom)) return null;
    var FIN = { com: /^(con|cm|cim|co|om|cmo|ocm|vom|xom|comm|coom|cok|cpm|c)$/, fr: /^(fe|ft|rf|frr|ffr|f|fr\.fr|fr\.com)$/, net: /^(ne|nt|nte|ner|nett|met|bet|ent)$/ };
    var juste = function (n) { var L = CONNUS[n]; if (L.indexOf(fin) >= 0) return fin; for (var i = 0; i < L.length; i++) if (FIN[L[i]].test(fin)) return L[i]; return null; };
    var rendre = function (n, f) { return email.slice(0, at + 1) + n + '.' + f; };
    if (Object.prototype.hasOwnProperty.call(CONNUS, nom)) {   /* le bon nom : la fin seule peut être fausse ; hotmail.be ou orange.com existent */
      if (CONNUS[nom].indexOf(fin) >= 0) return null; var j = nom === 'gmail' || nom === 'icloud' ? 'com' : juste(nom); return j ? rendre(nom, j) : null;
    }
    /* nombre de lettres à changer, deux lettres inversées comptant pour une */
    var ecart = function (a, b) {
      var D = [], i, k; for (i = 0; i <= a.length; i++) { D[i] = [i]; for (k = 1; k <= b.length; k++) D[i][k] = i ? Math.min(D[i - 1][k] + 1, D[i][k - 1] + 1, D[i - 1][k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1), i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1] ? D[i - 2][k - 2] + 1 : 99) : k; } return D[a.length][b.length];
    };
    var trie = function (s) { return s.split('').sort().join(''); }, mieux = null, mn = 9;
    Object.keys(CONNUS).forEach(function (n) {
      var e = ecart(nom, n); if (e >= mn || e > (n.length >= 7 ? 2 : 1)) return;
      if (n.length <= 4) { if (trie(nom) !== trie(n) && nom.replace(/(.)\1+/g, '$1') !== n.replace(/(.)\1+/g, '$1')) return; }   /* noms courts : lettres inversées ou doublées seulement (life.fr, tree.fr existent) */
      else if (nom[0] !== n[0] && nom !== n.slice(1) && nom.slice(0, 2) !== n[1] + n[0]) return;   /* grange.fr n'est pas orange.fr */
      var f = juste(n); if (!f && (n === 'gmail' || n === 'icloud')) f = 'com'; if (!f && /^(hotmail|outlook|yahoo|live)$/.test(n) && /^[a-z]{2}(\.[a-z]{2})?$/.test(fin)) f = fin; if (!f) return; mn = e; mieux = rendre(n, f);
    });
    return mieux;
  }
  /* 9.27 (D380) : un message qui montre l'adresse entière ; rien d'arrivé ? quoi regarder */
  function messageAdresse(debut, email, suite) { return { html: echap(debut) + ' <b class="adr">' + echap(email) + '</b>. ' + (suite ? echap(suite) + ' ' : '') + '<span class="aide">Rien au bout de 5 minutes ? Regarde dans les indésirables, ou vérifie ton adresse.</span>' }; }
  function texteOuAdresse(m) { return m && m.html ? m.html : echap(m); }

  /* 9.48 (D675) : le bouton « Afficher » agit sur les deux champs, quand il y en a deux */
  function brancherVoir(f) { f.querySelector('[data-voir]').onclick = function () { var i = f.mdp; i.type = i.type === 'password' ? 'text' : 'password'; if (f.mdp2) f.mdp2.type = i.type; this.textContent = i.type === 'password' ? 'Afficher' : 'Cacher'; }; }
  /* 9.48 (D675) : l'erreur s'écrit sur place, au-dessus du bouton : ce qui est tapé reste dans les champs (jamais gardé ailleurs) */
  function retirerMessage(f) { f.querySelectorAll('.err:not(.quest),.ok').forEach(function (x) { x.remove(); }); }
  function erreurSurPlace(f, m, champ, texteBouton) {
    retirerMessage(f); var bt = f.querySelector('[type=submit]'), x = el('<div class="err" role="alert">' + texteOuAdresse(m) + '</div>');
    bt.disabled = false; bt.textContent = texteBouton; f.insertBefore(x, bt);
    try { if (champ && matchMedia('(pointer: fine)').matches) champ.focus({ preventScroll: true }); else document.activeElement.blur(); } catch (er) {}   /* au doigt : le clavier se ferme, le message reste visible */
    montrer(x);
  }
  function montrer(x) {
    var voir = function () { try { if (x.isConnected) x.scrollIntoView({ block: 'center' }); } catch (er) {} }; voir();
    /* 9.48 : l'écriture des boutons arrive parfois après et agrandit le cadre : on le remet au milieu, sinon son dernier bouton sortait de l'écran */
    setTimeout(voir, 120); setTimeout(voir, 400);
  }

  var onglet = 'connexion', saisieEmail = '', adresseGardee = '';
  function ecranConnexion(msg, okMsg) {
    var cree = onglet === 'creer';
    var e = ouvrirEcran(
      '<div class="tout' + (cree ? ' creer' : '') + '"><h1>Dernier Bastion</h1>' +
      '<p class="logo">' + (cree ? 'Crée ton compte pour retrouver ta partie sur ton PC, ton téléphone ou ta tablette.' : 'Connecte-toi pour retrouver ta partie sur tous tes appareils.') + '</p></div>' +
      '<div class="gauche">' +
      '<div class="onglets" role="group" aria-label="Choix"><button type="button" data-o="connexion" aria-pressed="' + !cree + '">Se connecter</button><button type="button" data-o="creer" aria-pressed="' + cree + '">Créer un compte</button></div>' +
      '<form novalidate' + (cree ? ' class="creer"' : '') + ' style="display:flex;flex-direction:column;gap:7px">' +
      '<label class="ch">Adresse e-mail<input type="email" name="email" autocomplete="email" inputmode="email" required value="' + echap(saisieEmail || etat().email || '') + '"></label>' +
      '<label class="ch">Mot de passe' + (cree ? ' (8 caractères minimum)' : '') + '<span class="mdp"><input type="password" name="mdp" aria-label="Mot de passe" autocomplete="' + (cree ? 'new-password' : 'current-password') + '" required minlength="6"><button type="button" data-voir>Afficher</button></span></label>' +
      /* 9.48 (D675) : à la création seulement, le mot de passe se tape deux fois */
      (cree ? '<label class="ch">Confirme ton mot de passe<input type="password" name="mdp2" autocomplete="new-password" required></label>' : '') +
      '<label class="case"><input type="checkbox" name="rester" checked> Rester connecté sur cet appareil</label>' +
      (msg ? '<div class="err" role="alert">' + texteOuAdresse(msg) + '</div>' : '') + (okMsg ? '<div class="ok" role="status">' + texteOuAdresse(okMsg) + '</div>' : '') +
      '<button class="b" type="submit">' + (cree ? 'Créer mon compte' : 'Se connecter') + '</button>' +
      (cree ? '' : '<button class="lien" type="button" data-oubli>Mot de passe oublié ?</button>') +
      '</form></div>' +
      '<div class="droite"><div class="sep">ou</div>' +
      '<button class="b alt" type="button" data-invite>Jouer en invité</button>' +
      '<p class="petit">Pour essayer tout de suite : tout le jeu en solo et avec l’assistant. Ta partie reste sur cet appareil ; tu pourras créer un compte plus tard sans la perdre.</p>' +
      '<p class="petit">Jouer avec d’autres joueurs demande un compte.</p>' +
      '<p class="petit">Un compte ne peut être connecté que sur un appareil à la fois.</p>' +
      '<p class="petit pied"><a href="confidentialite.html">Confidentialité</a> · Contact : <span class="mail">contact@ledernierbastion.fr</span></p></div>');
    var f = e.querySelector('form');
    e.querySelectorAll('[data-o]').forEach(function (b) { b.onclick = function () { onglet = b.dataset.o; ecranConnexion(); }; });
    brancherVoir(f);
    e.querySelector('[data-invite]').onclick = jouerInvite;
    var ob = e.querySelector('[data-oubli]'); if (ob) ob.onclick = function () { ecranOubli(f.email.value); };
    /* 9.27 (D380) : la question prend la place du bouton ; rien n'est redessiné, le mot de passe tapé reste */
    function demanderAdresse(email, propose) {
      retirerQuestion(); retirerMessage(f); var bt = f.querySelector('[type=submit]'); bt.hidden = true;
      var q = el('<div class="err quest" role="alert">Tu voulais dire <b class="adr">' + echap(propose) + '</b> ?<span class="deux"><button type="button" class="b" data-corriger>Oui, corriger</button><button type="button" class="b alt" data-garder>Non, garder mon adresse</button></span></div>');
      q.querySelector('[data-corriger]').onclick = function () { f.email.value = saisieEmail = propose; retirerQuestion(); envoyer(); };
      q.querySelector('[data-garder]').onclick = function () { adresseGardee = email; retirerQuestion(); envoyer(); };
      try { document.activeElement.blur(); } catch (er) {}   /* le clavier du téléphone se ferme : la question reste visible */
      f.insertBefore(q, bt); montrer(q);
    }
    function retirerQuestion() { var q = f.querySelector('.quest'); if (q) q.remove(); f.querySelector('[type=submit]').hidden = false; }
    /* 9.48 (D675) : à la création, l'erreur s'écrit sur place. « Se connecter » redessine, comme avant */
    function erreur(m, champ) {
      if (!cree || !f.isConnected) return ecranConnexion(m);
      retirerQuestion(); erreurSurPlace(f, m, champ, 'Créer mon compte');
    }
    f.email.addEventListener('input', retirerQuestion);
    f.onsubmit = function (ev) { ev.preventDefault(); if (!f.querySelector('.quest')) envoyer(); };
    function envoyer() {
      var email = f.email.value.trim(), mdp = f.mdp.value, rester = f.rester.checked; saisieEmail = email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erreur('Écris une adresse e-mail valide.', f.email);
      if (cree ? mdp.length < 8 : !mdp) return erreur(cree ? 'Mot de passe trop court : 8 caractères minimum.' : 'Écris ton mot de passe.', f.mdp);   /* 9.08 : les comptes d’avant gardent leur mot de passe */
      if (cree && mdp !== f.mdp2.value) return erreur('Les deux mots de passe ne sont pas pareils.', f.mdp2);
      if (cree && email !== adresseGardee) { var propose = adresseProche(email); if (propose) return demanderAdresse(email, propose); }
      if (cree) retirerMessage(f);
      var bt = f.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Un instant…';
      var p = cree
        ? appel('/auth/v1/signup?redirect_to=' + encodeURIComponent(adresseRetour()), { methode: 'POST', corps: { email: email, password: mdp } })
        : appel('/auth/v1/token?grant_type=password', { methode: 'POST', corps: { email: email, password: mdp } });
      p.then(function (d) {
        majEtat({ email: email });
        if (!d.access_token) {
          onglet = 'connexion';
          /* 8.94 : adresse déjà inscrite : le serveur répond « ok » sans rien créer (liste identities vide). Avant : « Compte créé ! », et le joueur restait bloqué avec un mot de passe jamais enregistré */
          var u = d.user || d, ids = d.identities || u.identities;
          if (ids && !ids.length) return ecranConnexion('Un compte existe déjà avec cet e-mail : connecte-toi avec ton premier mot de passe, ou touche « Mot de passe oublié ? ».');
          /* inscrite plus tôt mais jamais confirmée : le lien est renvoyé, le premier mot de passe reste le bon */
          if (u.created_at && u.confirmation_sent_at && Date.parse(u.confirmation_sent_at) - Date.parse(u.created_at) > 30000) return ecranConnexion(null, messageAdresse('Tu avais déjà commencé à créer ce compte. Lien renvoyé à', email, 'Ouvre-le, puis connecte-toi avec ton premier mot de passe (ou touche « Mot de passe oublié ? »).'));
          return ecranConnexion(null, messageAdresse('Compte créé ! Mail envoyé à', email, 'Ouvre le lien qu’il contient, puis connecte-toi ici.'));
        }
        connecte(sessionDepuis(d, rester));
      }, function (er) { var m = messageErreur(er); erreur(/^Confirme d’abord/.test(m) ? messageAdresse('Confirme d’abord ton adresse : clique sur le lien envoyé à', email) : m); });
    }
    { var info = f.querySelector('.err,.ok'); if (info) montrer(info); }
    if (!(msg && msg.html) && !(okMsg && okMsg.html)) setTimeout(function () { var i = f.email.value ? f.mdp : f.email; try { i.focus({ preventScroll: true }); } catch (er) {} }, 50);
  }
  function adresseRetour() { return location.protocol === 'https:' && !/appassets/.test(location.host) ? location.origin + location.pathname : 'https://ledernierbastion.fr/'; }

  function ecranOubli(email, msg, okMsg) {
    var e = ouvrirEcran('<div class="tout"><h2>Mot de passe oublié</h2><p>On t’envoie un e-mail avec un lien pour en choisir un nouveau.</p></div>' +
      '<form novalidate class="gauche" style="display:flex;flex-direction:column;gap:7px"><label class="ch">Adresse e-mail<input type="email" name="email" autocomplete="email" value="' + echap(email || '') + '"></label>' +
      (msg ? '<div class="err" role="alert">' + echap(msg) + '</div>' : '') + (okMsg ? '<div class="ok" role="status">' + echap(okMsg) + '</div>' : '') +
      '<button class="b" type="submit">Envoyer le lien</button></form><div class="droite"><button class="b alt" type="button" data-retour>Retour</button></div>');
    e.querySelector('[data-retour]').onclick = function () { ecranConnexion(); };
    var f = e.querySelector('form');
    f.onsubmit = function (ev) {
      ev.preventDefault(); var m = f.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) return ecranOubli(m, 'Écris une adresse e-mail valide.');
      appel('/auth/v1/recover?redirect_to=' + encodeURIComponent(adresseRetour()), { methode: 'POST', corps: { email: m } })
        .then(function () { ecranOubli(m, null, 'C’est envoyé ! Regarde tes e-mails (et les indésirables).'); }, function (er) { ecranOubli(m, messageErreur(er)); });
    };
  }
  function ecranNouveauMdp(d) {
    var e = ouvrirEcran('<div class="tout"><h2>Nouveau mot de passe</h2></div><form novalidate class="gauche seul" style="display:flex;flex-direction:column;gap:7px">' +
      '<label class="ch">Nouveau mot de passe (8 caractères minimum)<span class="mdp"><input type="password" name="mdp" aria-label="Nouveau mot de passe" autocomplete="new-password" required><button type="button" data-voir>Afficher</button></span></label>' +
      '<label class="ch">Confirme ton mot de passe<input type="password" name="mdp2" autocomplete="new-password" required></label>' +
      '<button class="b" type="submit">Enregistrer</button></form>');
    var f = e.querySelector('form');
    brancherVoir(f);
    /* 9.48 (D675) : deux fois, comme à la création ; rien ne part s'ils sont différents */
    var refus = function (m, champ) { erreurSurPlace(f, m, champ, 'Enregistrer'); };
    f.onsubmit = function (ev) {
      ev.preventDefault(); if (f.mdp.value.length < 8) return refus('Mot de passe trop court : 8 caractères minimum.', f.mdp);
      if (f.mdp.value !== f.mdp2.value) return refus('Les deux mots de passe ne sont pas pareils.', f.mdp2);
      retirerMessage(f); var bt = f.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Un instant…';
      appel('/auth/v1/user', { methode: 'PUT', jeton: d.access_token, corps: { password: f.mdp.value } })
        .then(function () { connecte(sessionDepuis(d, true)); }, function (er) { refus(messageErreur(er)); });
    };
  }

  function jouerInvite() {
    var e = etat();
    majEtat({ mode: 'invite', proprio: e.proprio && e.proprio !== 'invite' && !vide(instantane()) ? e.proprio : (e.proprio || 'invite') });
    fermerEcran(); demarrerSuivi();
  }
  function connecte(s) {
    garderSession(s, s.rester);
    var e = etat();
    /* un autre compte jouait sur cet appareil : sa partie ne doit pas passer sur ce compte */
    if (e.proprio && e.proprio !== 'invite' && e.proprio !== s.uid) { copieSecours(); appliquer({}); majEtat({ envoye: null, majServeur: null, recu: null, envois: [], proprio: s.uid, prog: null, progLe: 0, progSur: false }); ouvertAvant = 0; }
    majEtat({ mode: 'compte', email: s.email });
    ouvrirEcran('<div class="tout"><h2>Connexion…</h2><p>Je récupère ta partie.</p></div>');
    synchroDemarrage().then(function () {
      if (!document.getElementById('compteE') || !ecran || ecran.dataset.choix) return;
      fermerEcran(); demarrerSuivi(); rattacherPseudos();
      /* le jeu avait déjà lu la partie de l'appareil : on recharge si elle vient d'être remplacée */
    }, function (er) { garderSession(null); majEtat({ mode: null }); ecranConnexion(messageErreur(er)); });
  }

  function choisirPartie(loc, r) {
    noterProgres(); premierNote = false;
    var et = etat(), dL = dateProgres(r.donnees), dI = { le: et.progLe || 0, sur: !!et.progSur };
    /* simple conseil : c'est le joueur qui décide. « La plus récente » seulement si les deux dates sont celles d'un vrai progrès */
    var plus = dL.sur && dI.sur && dL.le && dI.le && Math.abs(dL.le - dI.le) > 60000 ? (dL.le > dI.le ? 'ligne' : 'ici') : '', av = plusAvancee(r.donnees, loc);
    var rec = function (x) { return (plus === x ? ' · la plus récente' : '') + (av === (x === 'ligne' ? 'a' : 'b') ? ' · la plus avancée' : ''); };
    var quand = function (d) { return d.le ? ' · ' + (d.sur ? 'dernier progrès le ' : 'dernière ouverture connue le ') + dateFr(d.le) : ''; };
    var e = ouvrirEcran('<div class="tout"><h2>Quelle partie garder ?</h2><p>Cet appareil et ton compte n’ont pas la même partie. Celle que tu ne prends pas est gardée sur cet appareil\u00a0: Paramètres, « Parties gardées ».</p></div>' +
      '<div class="choix tout">' +
      '<button class="b" type="button" data-ligne>Ma partie en ligne' + rec('ligne') + '<small>' + echap(resume(r.donnees) + (dL.sur ? quand(dL) : ' · enregistrée le ' + dateFr(r.maj))) + '</small></button>' +
      '<button class="b alt" type="button" data-local>La partie de cet appareil' + rec('ici') + '<small>' + echap(resume(loc) + quand(dI)) + '</small></button></div>');
    e.dataset.choix = '1';
    return new Promise(function (ok) {
      /* 8.94 : on demande confirmation avant de remplacer une partie */
      e.querySelector('[data-ligne]').onclick = function () { confirmer('Prendre ma partie en ligne', 'La partie de cet appareil sera remplacée', loc, function () {
        /* l'autre appareil a pu continuer pendant la question : on relit la partie en ligne au dernier moment */
        prendrePlace().then(lireEnLigne).then(function (n) { reprendre(n && !vide(n.donnees) ? n : r, true); }).catch(rate); }); };
      e.querySelector('[data-local]').onclick = function () {
        confirmer('Garder la partie de cet appareil', 'Ta partie en ligne sera remplacée', r.donnees, function () {
          imposer(instantane(), etat().lignee, { le: etat().progLe || 0, sur: !!etat().progSur }).then(function (change) {
            if (change) return recharger();
            fermerEcran(); demarrerSuivi(); rattacherPseudos(); ok();   /* 8.94 : ses pseudos d'invité passent tout de suite sur le compte */
          }).catch(rate);
        });
      };
      function rate(er) { alert(messageRate(er)); choisirPartie(loc, r).then(ok); }
      function confirmer(oui1, titre, perdue, oui) {
        var c = ouvrirEcran('<div class="tout"><h2>' + echap(titre) + '</h2><p><b>' + echap(resume(perdue)) + '</b></p><p>Une copie reste sur cet appareil : tu pourras la reprendre dans les Paramètres, « Parties gardées ».</p></div>' +
          '<div class="choix tout"><button class="b" type="button" data-retour>Revenir au choix</button><button class="b alt" type="button" data-oui>' + echap(oui1) + '</button></div>');
        c.dataset.choix = '1';
        c.querySelector('[data-retour]').onclick = function () { choisirPartie(loc, r).then(ok); };
        c.querySelector('[data-oui]').onclick = function () { this.disabled = true; this.textContent = 'Un instant…'; oui(); };
      }
    });
  }
  function messageRate(er) {
    if (er && er.message === 'memoire') return 'La mémoire de cet appareil est pleine : impossible de garder une copie de l’autre partie. Rien n’a été changé. Libère un peu de place, puis réessaie.';
    return horsLigne(er) ? 'Pas de connexion internet : rien n’a été changé. Réessaie quand elle revient.' : messageErreur(er) + ' Rien n’a été changé.';
  }

  /* --- 9.25 (D360) : les parties gardées : revoir celles qui ont été remplacées sur cet appareil, et en reprendre une --- */
  function mesCopies() { var u = etat().mode === 'compte' && session() ? session().uid : 'invite'; return copies().filter(function (x) { return x.proprio === u || (u === 'invite' && !x.proprio); }); }
  function partiesGardees() {
    var l = mesCopies(), e = ouvrirEcran('<div class="tout"><h2>Parties gardées</h2><p>' + (l.length ? 'Les parties remplacées sur cet appareil. Si tu en reprends une, celle d’aujourd’hui est gardée ici à son tour. Se déconnecter de cet appareil les efface.' : 'Aucune partie n’a été remplacée sur cet appareil.') + '</p></div>' +
      '<div class="choix tout">' + l.map(function (x, i) { return '<button class="b alt" type="button" data-copie="' + i + '">' + (x.lieu === 'ligne' ? 'Partie qui était en ligne' : 'Partie qui était sur cet appareil') + '<small>' + echap(resume(x.donnees) + (x.joue ? ' · jouée le ' + dateFr(x.joue) : '') + ' · remplacée le ' + dateFr(x.le)) + '</small></button>'; }).join('') +
      '<button class="b" type="button" data-fermer>Fermer</button></div>');
    e.querySelector('[data-fermer]').onclick = fermerEcran;
    e.querySelectorAll('[data-copie]').forEach(function (b) { b.onclick = function () { confirmerCopie(l[+b.dataset.copie]); }; });
  }
  function confirmerCopie(x) {
    var c = ouvrirEcran('<div class="tout"><h2>Reprendre cette partie ?</h2><p><b>' + echap(resume(x.donnees)) + '</b></p><p>Elle remplacera ta partie d’aujourd’hui : ' + echap(resume(instantane())) + '. Celle-ci sera gardée dans « Parties gardées ».</p></div>' +
      '<div class="choix tout"><button class="b" type="button" data-retour>Retour</button><button class="b alt" type="button" data-oui>Reprendre cette partie</button></div>');
    c.querySelector('[data-retour]').onclick = partiesGardees;
    c.querySelector('[data-oui]').onclick = function () {
      this.disabled = true; this.textContent = 'Un instant…'; c.dataset.choix = '1';   /* ni envoi ni « Connecté ailleurs » pendant l'échange */
      var p = { le: x.joue || 0, sur: false };
      if (!copieSecours(true)) return fini(new Error('memoire'));
      if (!(etat().mode === 'compte' && session())) { appliquer(avecJour(x.donnees, instantane())); majEtat({ prog: marque(instantane()), progLe: p.le, progSur: false }); return recharger(); }
      imposer(x.donnees, x.lignee, p, true).then(recharger).catch(fini);
    };
    function fini(er) { alert(messageRate(er)); partiesGardees(); }
  }

  function montrerEjecte() {
    if (ejecte || enChoix()) return; ejecte = true;
    var e = ouvrirEcran('<div class="tout"><h2>Connecté ailleurs</h2>' +
      '<p>Ton compte vient d’être ouvert sur un autre appareil. Ici, le jeu est mis en pause et n’enregistre plus en ligne, pour ne pas écraser ta partie.</p></div>' +
      '<div class="choix tout"><button class="b" type="button" data-ici>Jouer ici<small>L’autre appareil sera déconnecté à son tour.</small></button>' +
      '<button class="b alt" type="button" data-quitter>Me déconnecter de cet appareil</button></div>');
    e.querySelector('[data-ici]').onclick = function () {
      /* on reprend la partie en ligne, puis on prend la place. 8.95 : si cet appareil a un progrès jamais envoyé (il jouait hors ligne), on demande au lieu de l'effacer */
      ejecte = false;
      synchroDemarrage().then(function () { if (!window.__compteBloque && !(ecran && ecran.dataset.choix)) fermerEcran(); }, function (er) { ejecte = true; alert(messageErreur(er)); });
    };
    e.querySelector('[data-quitter]').onclick = function () { deconnecter(true); };
  }

  var deconnexion = false;
  function deconnecter(sansEnvoi) {
    var fin = function () {
      var s = session();
      if (s) appel('/auth/v1/logout', { methode: 'POST', jeton: s.access }).catch(function () {});
      garderSession(null);
      /* la partie du compte ne reste pas sur l'appareil (PC partagé, téléphone prêté) */
      if (s) oublierSecours(s.uid);
      appliquer({}); majEtat({ mode: null, envoye: null, majServeur: null, recu: null, envois: [], proprio: null, prog: null, progLe: 0, progSur: false });
      sessionStorage.setItem('bastion-compte-recharge', '1'); location.reload();
    };
    if (sansEnvoi || ejecte || !session()) return fin();
    /* 8.94 : avant, l'appareil était vidé même quand le dernier envoi avait échoué (progrès perdu). Maintenant, on n'efface qu'après un envoi réussi */
    if (deconnexion) return; deconnexion = true;
    var attente = envoiEnCours && envoiP ? envoiP : Promise.resolve();   /* un envoi est déjà parti : on l'attend, puis on renvoie le plus récent */
    Promise.race([
      attente.then(function () { return ejecte ? 'ailleurs' : vide(instantane()) ? true : envoyer(true); }),   /* aucun personnage : rien à perdre */
      new Promise(function (ok) { setTimeout(function () { envoiErreur = new Error('delai'); ok(false); }, 20000); })
    ]).then(function (r) {
      deconnexion = false;
      if (r === 'ailleurs' || ejecte) return;
      if (r === true) return fin();
      var er = envoiErreur;
      if (!session()) { alert('Ta session a expiré : reconnecte-toi. Ta partie est toujours sur cet appareil.'); location.reload(); return; }
      if (er && (er.status === 401 || er.status === 403)) {   /* un autre appareil a peut-être pris la place : son écran suffit */
        return appareilActif().then(function (a) { if (a && a !== appareil()) montrerEjecte(); else resterConnecte(er); }, function () { resterConnecte(er); });
      }
      resterConnecte(er);
    });
  }
  function resterConnecte(er) {
    if (ejecte) return;
    var e = ouvrirEcran('<div class="tout"><h2>Tu restes connecté</h2><p>' + (horsLigne(er) ? 'Pas de connexion : reconnecte-toi à internet pour ne rien perdre.'
      : 'Ta dernière partie n’a pas pu être enregistrée en ligne. Rien n’est effacé : réessaie dans un moment.') + '</p></div><div class="choix tout"><button class="b" type="button" data-ok>D’accord</button></div>');
    e.querySelector('[data-ok]').onclick = fermerEcran;
  }

  /* --- 18/12 : supprimer son compte (droit à l’effacement) : on demande de taper SUPPRIMER --- */
  function supprimerCompte(msg) {
    var s = session(); if (!s) return;
    var e = ouvrirEcran('<div class="tout"><h2>Supprimer ton compte ?</h2>' +
      '<p>Ton compte <b>' + echap(s.email) + '</b>, ta partie en ligne et tes pseudos seront effacés pour toujours. On ne pourra pas les récupérer.</p>' +
      '<p>Pour confirmer, tape <b>SUPPRIMER</b> :</p>' +
      '<input class="champ-suppr" aria-label="Tape SUPPRIMER pour confirmer" autocomplete="off">' +
      (msg ? '<div class="err" role="alert">' + echap(msg) + '</div>' : '') +
      '<button class="b" type="button" data-oui disabled>Supprimer mon compte</button>' +
      '<button class="b alt" type="button" data-non>Annuler</button></div>');
    var champ = e.querySelector('.champ-suppr'), oui = e.querySelector('[data-oui]');
    champ.oninput = function () { oui.disabled = champ.value.trim().toUpperCase() !== 'SUPPRIMER'; };
    e.querySelector('[data-non]').onclick = function () { fermerEcran(); };
    oui.onclick = function () {
      oui.disabled = true; oui.textContent = 'Suppression…';
      window.__compteBloque = true;
      jeton().then(function (j) { return appel('/rest/v1/rpc/supprimer_mon_compte', { methode: 'POST', jeton: j, corps: {} }); })
        .then(function (r) {
          if (r !== 'ok') throw new Error('refus');
          garderSession(null); oublierSecours(s.uid);
          appliquer({}); majEtat({ mode: null, recu: null, envois: [], lignee: null, envoye: null, majServeur: null, proprio: null, email: null, prog: null, progLe: 0, progSur: false });
          ouvrirEcran('<div class="tout"><h2>Compte supprimé</h2><p>Ton compte et tes données en ligne sont effacés. À bientôt, guerrier !</p></div>');
          setTimeout(function () { sessionStorage.setItem('bastion-compte-recharge', '1'); location.reload(); }, 2500);
        })
        .catch(function (er) { window.__compteBloque = false; supprimerCompte(er && er.message === 'refus' ? 'La suppression a échoué. Réessaie, ou écris à contact@ledernierbastion.fr.' : messageErreur(er)); });
    };
    setTimeout(function () { champ.focus(); }, 50);
  }

  /* --- 18/12 : installer le jeu sur l’écran d’accueil (navigateur seulement) --- */
  var invitationInstall = null;
  addEventListener('beforeinstallprompt', function (ev) { ev.preventDefault(); invitationInstall = ev; });
  addEventListener('appinstalled', function () { invitationInstall = null; });
  function installe() {
    return !!window.BastionAndroid || (window.matchMedia && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches)) || navigator.standalone === true;
  }
  function installer() {
    if (invitationInstall) { var p = invitationInstall; invitationInstall = null; p.prompt(); return Promise.resolve('fenetre'); }
    return Promise.resolve(/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? 'ios' : 'menu');
  }

  /* --- suivi : envoi régulier + vérification de la place --- */
  var suiviLance = false;
  function demarrerSuivi() {
    if (suiviLance) return; suiviLance = true;
    noterProgres(); premierNote = false;
    setInterval(function () { noterProgres(); if (etat().mode === 'compte' && session()) envoyer(false); }, 15000);
    setInterval(function () { if (etat().mode === 'compte' && session()) verifierPlace(); }, 30000);
    /* 8.95 : branché une fois tout le jeu chargé : en quittant, le jeu enregistre d'abord, puis on envoie */
    if (document.readyState === 'complete') suiviFermeture(); else addEventListener('load', suiviFermeture);
  }
  function suiviFermeture() {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') noterProgres();
      if (!session() || etat().mode !== 'compte') return;
      if (document.visibilityState === 'hidden') envoyer(false, true); else verifierPlace();
    });
    addEventListener('pagehide', function () { noterProgres(); if (session() && etat().mode === 'compte') envoyer(false, true); });
  }

  /* retour d'un lien reçu par e-mail (confirmation du compte ou nouveau mot de passe) */
  function lienEmail() {
    if (!/access_token=|error_description=/.test(location.hash)) return false;
    var p = {}; location.hash.slice(1).split('&').forEach(function (x) { var i = x.indexOf('='); if (i > 0) p[decodeURIComponent(x.slice(0, i))] = decodeURIComponent(x.slice(i + 1).replace(/\+/g, ' ')); });
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    if (p.error_description) { ecranConnexion('Ce lien n’est plus valable (' + p.error_description + '). Recommence.'); return true; }
    if (p.type === 'recovery') { ecranNouveauMdp(p); return true; }
    connecte(sessionDepuis(p, true));
    return true;
  }

  function demarrer() {
    /* tests automatiques (Playwright) : pas d'écran de connexion, sauf si un test le demande */
    if (navigator.webdriver && !lsGet('bastion-compte-test')) return;
    if (lienEmail()) return;
    var e = etat(), s = session();
    if (sessionStorage.getItem('bastion-compte-recharge')) sessionStorage.removeItem('bastion-compte-recharge');
    if (e.mode === 'compte' && s) {
      /* déjà connecté : pas d'écran ; on vérifie la partie en ligne sans bloquer le jeu */
      demarrerSuivi();
      /* 8.92 : date de création du compte (pour les échanges), si la session date d'avant */
      if (!s.cree) jeton().then(function (j) { return appel('/auth/v1/user', { jeton: j }); }).then(function (u) {
        var s2 = session(); if (s2 && u && u.created_at) { s2.cree = Date.parse(u.created_at) || 0; garderSession(s2, s2.rester); }
      }).catch(function () {});
      synchroDemarrage().catch(function (er) {
        /* hors ligne : on joue quand même, l'envoi reprendra plus tard */
        if (!session()) ecranConnexion('Ta session a expiré : reconnecte-toi.');
      });
      return;
    }
    if (e.mode === 'invite') { demarrerSuivi(); return; }
    ecranConnexion();
  }

  /* --- 18/12 : pseudos uniques (liste en ligne ; majuscules, accents et espaces ne comptent pas) ---
     Réponses : 'ok', 'pris', 'invalide', 'trop' ; 'horsligne' quand le serveur ne répond pas (on laisse jouer). */
  function rpc(f, corps) {
    var connecteIci = etat().mode === 'compte' && session();
    return (connecteIci ? jeton().catch(function () { return null; }) : Promise.resolve(null))
      .then(function (j) { return appel('/rest/v1/rpc/' + f, { methode: 'POST', jeton: j || undefined, corps: corps }); });
  }
  function pseudoActif() { return !(navigator.webdriver && !lsGet('bastion-compte-test')); }
  /* 9.08 : filtre de mots du jeu (src/45wi2) ; le serveur refuse aussi les pseudos retirés par l’équipe */
  function nomRefuse(nom) { try { return !!(window.nomInterdit && window.nomInterdit(nom)); } catch (e) { return false; } }
  var pseudo = {
    libre: function (nom) {
      if (nomRefuse(nom)) return Promise.resolve('interdit');
      return rpc('pseudo_libre', { p: nom, p_appareil: appareil() }).then(function (v) { return v === true ? 'ok' : 'pris'; }, function () { return 'horsligne'; });
    },
    reserver: function (nom, ancien, dejaPorte) {
      if (!dejaPorte && nomRefuse(nom)) return Promise.resolve('interdit');
      return rpc('reserver_pseudo', { p: nom, p_appareil: appareil(), p_ancien: ancien || null })
        .then(function (v) { return typeof v === 'string' ? v : 'horsligne'; }, function () { return 'horsligne'; });
    },
    liberer: function (nom) { return rpc('liberer_pseudo', { p: nom, p_appareil: appareil() }).catch(function () {}); }
  };
  /* les personnages déjà créés sur cet appareil gardent leur nom : on le note en ligne s'il est encore libre */
  function noterPseudosExistants() {
    var vus = {};
    ['dernier-bastion-v1', 'dernier-bastion-v1-s2', 'dernier-bastion-v1-s3'].forEach(function (k) {
      var s = lireJSON(lsGet(k), null), n = s && s.tribe && s.name;
      if (n && !vus[n.toLowerCase()]) { vus[n.toLowerCase()] = 1; pseudo.reserver(n, null, true).then(function (r) { if (r === 'interdit') window.dispatchEvent(new CustomEvent('pseudo-interdit', { detail: n })); }); }
    });
  }
  function rattacherPseudos() {
    return jeton().then(function (j) { return appel('/rest/v1/rpc/rattacher_pseudos', { methode: 'POST', jeton: j, corps: { p_appareil: appareil() } }); }).catch(function () {});
  }
  if (pseudoActif()) setTimeout(function () {
    var p = etat().mode === 'compte' && session() ? rattacherPseudos() : Promise.resolve();
    p.then(noterPseudosExistants);
  }, 6000);

  /* pour les Paramètres du jeu */
  window.Compte = {
    /* 9.45 (D545) : cet appareil, et s'il est mis de côté (« Connecté ailleurs ») ou en train de comparer les deux parties : il ne parle plus pour le joueur */
    appareil: appareil,
    decote: function () { return ejecte || enChoix(); },
    rpc: rpc,   /* 9.14 : la partie en ligne (vendor/en-ligne.js) passe par le même chemin, avec le jeton renouvelé */
    pseudo: pseudo,
    pseudoActif: pseudoActif,
    /* 8.92 : « Proposer une amélioration » : réponses 'ok', 'limite', 'vide', 'trop', 'horsligne' */
    idee: function (texte, nom, version) {
      return rpc('envoyer_idee', { p_texte: texte, p_pseudo: nom || null, p_version: version || null, p_appareil: appareil() })
        .then(function (v) { return typeof v === 'string' ? v : 'horsligne'; }, function () { return 'horsligne'; });
    },
    /* 9.08 : signaler ('ok', 'limite', 'trop', 'invalide', 'non_connecte', 'horsligne'), droit de jouer à plusieurs (null = serveur muet),
       billet d'échange ({ ok, code } ou { ok: false, pourquoi, heures }) et contrôle du billet de l'autre joueur (true, false, null = serveur muet) */
    signaler: function (o) {
      return rpc('signaler', { p_vise: o.vise, p_vise_id: o.id || null, p_raison: o.raison, p_texte: o.texte || null, p_messages: o.messages || null, p_pseudo: o.moi || null, p_version: o.version || null })
        .then(function (v) { return typeof v === 'string' ? v : 'horsligne'; }, function (e) { return horsLigne(e) ? 'horsligne' : 'refus'; });
    },
    acces: function () { return session() ? rpc('mon_acces', {}).then(function (v) { return v && typeof v === 'object' ? v : null; }, function () { return null; }) : Promise.resolve(null); },
    billet: function () { return rpc('billet_echange', {}).then(function (v) { return v && typeof v === 'object' ? v : null; }, function () { return null; }); },
    billetValide: function (code) { return rpc('billet_valide', { p_code: String(code || '').slice(0, 64) }).then(function (v) { return v === true; }, function () { return null; }); },
    /* 8.94 : les cadeaux adressés à ce joueur (src/45zz-recevoir-cadeau.js) ; rien si le serveur ne répond pas */
    cadeaux: function (nom) { return pseudoActif() ? rpc('mes_cadeaux', { p: nom, p_appareil: appareil() }) : Promise.resolve([]); },
    /* qui joue ici : son compte, ou « invite » */
    qui: function () { var s = session(); return etat().mode === 'compte' && s ? s.uid : 'invite'; },
    cadeauRecu: function (id, nom) { return rpc('cadeau_recu', { p_id: id, p_appareil: appareil(), p: nom || null }).catch(function () {}); },
    supprimer: function () { supprimerCompte(); },
    gardees: function () { return mesCopies().length; },
    voirGardees: function () { partiesGardees(); },
    installe: installe,
    installer: installer,
    info: function () { var e = etat(), s = session(); return { connecte: e.mode === 'compte' && !!s, email: s ? s.email : '', cree: s ? s.cree || 0 : 0, invite: e.mode === 'invite', dernierEnvoi: e.dernierEnvoi || 0 }; },
    seConnecter: function () { onglet = 'connexion'; ecranConnexion(); },
    creerCompte: function () { onglet = 'creer'; ecranConnexion(); },
    deconnecter: function () { deconnecter(false); },
    /* 9.25 (D360) : demandé par le jeu (hôtel de vente au retour au village, bouton des Paramètres). Jamais pendant « Quelle partie garder ? » ni la comparaison :
       la vieille partie partait de force dès que l'appareil prenait la place, et remplaçait la bonne en ligne, quel que soit le choix du joueur */
    enregistrer: function () { var s = session(); return enChoix() || ejecte || !s || etat().proprio !== s.uid ? Promise.resolve(false) : envoyer(true); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();
})();
