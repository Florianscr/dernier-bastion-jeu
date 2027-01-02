/* =====================================================================
   Dernier Bastion : en-ligne.js  (hôtel de vente, classement, guildes, colisée en ligne)
   Écrit par Fable le 26/12/2026. Aucune dépendance. À charger après compte.js, avant main.js :
       <script src="en-ligne.js?v=9xx"></script>
   Il parle au serveur par les fonctions des fichiers 01 à 04 (dossier en-ligne). Aucune clé secrète ici :
   seulement l'adresse et la clé publique déjà présentes dans compte.js.

   RÈGLE N°1 : RIEN NE BLOQUE JAMAIS. Toutes les fonctions rendent une promesse qui ne « casse » jamais.
   Elle donne toujours un objet { ok: true, ... } ou { ok: false, pourquoi, message }.
   Sans Internet : pourquoi = 'horsligne', message = une phrase claire en français, et le jeu continue.

   COMMENT LE BRANCHER (à faire par Opus, dans le jeu) : une seule fois, au démarrage,
       EnLigne.brancher({ jeu: { ... } })
   avec les fonctions du jeu décrites plus bas à « L'ADAPTATEUR DU JEU ». Le module ne touche jamais à `save` lui-même.

   UNE LIGNE À AJOUTER DANS compte.js (par Opus) : dans window.Compte, ajouter   rpc: rpc,
   compte.js sait renouveler le jeton de connexion ; ce module ne le sait pas. Sans cette ligne, le module
   marche tant que le jeton en mémoire est encore bon (environ une heure), puis répond 'non_connecte'.
   ===================================================================== */
(function (racine) {
  'use strict';

  var URL_SB = 'https://twmyfeesfntqpmuqfxol.supabase.co';
  var CLE = 'sb_publishable_i6CdDbij2iq7Rx8FT1HR3A_Tideo4d0';   /* clé PUBLIQUE, la même que dans compte.js */
  var REESSAI = 1500;           /* la sauvegarde en ligne était occupée : on réessaie après 1,5 seconde */
  var DELAI = 15000;            /* une demande sans réponse est abandonnée au bout de 15 secondes */
  var BATTEMENT = 30000;        /* l'hôte d'une salle du colisée dit « je suis là » toutes les 30 secondes */

  /* ---------- les phrases montrées au joueur ---------- */
  var PHRASES = {
    horsligne: 'Pas de connexion internet : réessaie quand elle revient. Le reste du jeu marche sans.',
    non_connecte: 'Il faut un compte pour ça : connecte-toi dans les Paramètres.',
    suspendu: 'Le jeu à plusieurs t’est fermé pour le moment, après des signalements.',
    recent: 'C’est ouvert 24 h après la création du compte : encore {heures} h.',
    limite: 'Beaucoup de demandes en une heure : attends un peu.',
    serveur: 'Le serveur n’a pas répondu comme prévu. Réessaie dans un moment.',
    /* hôtel de vente */
    inconnu: 'Cet objet ne peut pas aller à l’hôtel de vente.',
    interdit: 'Cet objet ne se vend pas : il fait partie de ton histoire.',
    qualite: 'La qualité de cet objet n’est pas reconnue.',
    quantite: 'Cette quantité n’est pas possible.',
    prix: 'Le prix doit être entre {min} et {max} florins.',
    trop_annonces: 'Tu as déjà le nombre maximum d’annonces. Retires-en une d’abord.',
    partie: 'Trop tard : cette annonce vient de partir.',
    a_toi: 'C’est ta propre annonce.',
    pas_assez: 'Tu n’as pas assez de florins.',
    pas_dans_le_sac: 'Cet objet n’est plus dans ton sac.',
    en_attente: 'Une mise en vente attend encore la réponse du serveur. Réessaie dans un moment.',
    cle: 'Demande mal formée. Réessaie.',
    perso: 'Choisis d’abord un personnage.',
    assistant: 'Avec l’assistant, ce personnage joue à part : il ne vend pas et n’achète pas à l’hôtel de vente.',
    /* classement */
    score: 'Ce score n’a pas été accepté.',
    trop_vite: 'Ce score n’a pas été accepté (partie trop courte).',
    hors_classement: 'Les parties avec l’assistant ou à plusieurs ne comptent pas au classement.',
    /* guildes */
    deja: 'Tu es déjà dans une guilde.',
    nom: 'Le nom doit faire 3 à 20 caractères : lettres, chiffres, espaces.',
    nom_refuse: 'Ce nom n’est pas accepté. Choisis-en un autre.',
    pris: 'Ce nom de guilde est déjà pris.',
    deja: 'Tu as déjà cet objet : on n’en garde qu’un.',
    change: 'Tu as changé de personnage : ce qui était en route attend l’autre.',
    introuvable: 'Introuvable : la guilde ou le membre n’existe plus.',
    fermee: 'Cette guilde n’accepte plus de nouveaux membres.',
    pleine: 'Cette guilde est pleine.',
    aucune: 'Tu n’as pas de guilde.',
    droit: 'Ton rôle dans la guilde ne te permet pas de faire ça.',
    role: 'Ce rôle n’existe pas.',
    exclu: 'Tu as été exclu de cette guilde : tu ne peux pas y revenir tout de suite.',
    signale: 'Signalement impossible pour le moment. Réessaie plus tard.',
    /* colisée */
    code: 'Impossible d’ouvrir la salle. Réessaie.',
    ferme: 'Le colisée en ligne n’est pas encore ouvert. Tu peux déjà y jouer avec tes amis.'
  };
  /** La phrase à montrer pour une réponse { ok: false, pourquoi, ... }. */
  function message(r) {
    var p = (r && r.pourquoi) || 'serveur', t = PHRASES[p] || PHRASES.serveur;
    return t.replace(/\{(\w+)\}/g, function (m, k) { return r && r[k] != null ? String(r[k]) : '…'; });
  }
  function non(pourquoi, plus) { var r = { ok: false, pourquoi: pourquoi }; if (plus) for (var k in plus) r[k] = plus[k]; r.message = message(r); return r; }
  function oui(plus) { var r = { ok: true }; if (plus) for (var k in plus) r[k] = plus[k]; return r; }

  /* ---------- L'ADAPTATEUR DU JEU : ce que le jeu doit fournir à EnLigne.brancher({ jeu }) ----------
     connecte()            -> vrai si le joueur a un compte et y est connecté (Compte.info().connecte)
     perso()               -> l'identifiant STABLE du personnage en cours : 1 à 40 lettres, chiffres ou tirets. Il ne doit pas changer
                              quand on renomme le héros. Conseil : un numéro tiré au hasard à la création, gardé dans la sauvegarde
                              sous le nom « pid » (le serveur le cherche là). À défaut : 'p1', 'p2', 'p3' selon l'emplacement.
     persos()              -> la liste des identifiants de TOUS les personnages qui existent sur ce compte (sert quand un personnage
                              a été supprimé : ce qui l'attendait passe au personnage en cours)
     avecAssistant()       -> vrai si ce personnage joue avec l'assistant (save.assistantSolo). RÈGLE : il ne vend pas, n'achète pas,
                              et ses parties ne comptent pas au classement
     hardcoreOuvert()      -> vrai si le joueur a ouvert le Hardcore (le tableau Hardcore reste caché sinon)
     signaler(o)           -> le signalement du jeu (par défaut Compte.signaler) ; sert à signaler une guilde
     pseudo()              -> le nom du héros
     florins()             -> les florins du joueur (save.coins)
     payer(n) / gagner(n)  -> retire / ajoute n florins
     possede(lot)          -> vrai si le joueur a ce lot dans son sac, hors objet porté
     retirer(lot)          -> retire le lot du sac ; rend vrai si c'est fait
     ajouter(lot)          -> ajoute le lot au sac (ou au coffre si le sac est plein)
     etat()                -> un objet gardé DANS LA SAUVEGARDE du personnage (save.enligne = save.enligne || {}), le même à chaque appel
     enregistrer()         -> enregistre la partie sur l'appareil ET en ligne ; promesse : « faux » si ce n'est pas vraiment écrit en ligne
     noter()               -> enregistre seulement sur l'appareil, tout de suite
     texteInterdit(t)      -> vrai si le filtre de mots du jeu refuse ce texte (window.nomInterdit)
     Un « lot » : { objet: 'capeT', categorie: 'obj' | 'res' | 'pot', qualite: 87 ou null, origine: 'f' | 'a' ou null, quantite: 1 }
     Tout est facultatif pour lire (chercher, classement, liste des guildes) ; vendre et acheter ont besoin de tout. */
  var jeu = {};
  var transport = null;   /* remplace l'appel au serveur (pour les essais) : function (fonction, corps) -> promesse */
  var horloge = { maintenant: function () { return Date.now(); } };

  /** Brancher le module sur le jeu. options.jeu = l'adaptateur ci-dessus ; options.rpc = un autre moyen d'appeler le serveur (essais). */
  function brancher(options) {
    options = options || {};
    if (options.jeu) jeu = options.jeu;
    if (options.rpc) transport = options.rpc;
    if (options.fetch) aller = options.fetch;
    if (options.delai) DELAI = options.delai;            /* pour les essais */
    if (options.reessai != null) REESSAI = options.reessai;
    if (options.battement) BATTEMENT = options.battement;
    return API;
  }
  function fn(nom, defaut) { return typeof jeu[nom] === 'function' ? jeu[nom] : defaut; }
  function connecte() { try { return !!fn('connecte', function () { var C = racine.Compte; return !!(C && C.info && C.info().connecte); })(); } catch (e) { return false; } }
  function perso() { try { var v = fn('perso', function () { return null; })(); return typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null; } catch (e) { return null; } }
  function avecAssistant() { try { return !!fn('avecAssistant', function () { return false; })(); } catch (e) { return false; } }
  function pseudo() { try { return String(fn('pseudo', function () { return ''; })() || '').slice(0, 24); } catch (e) { return ''; } }
  function etat() { try { var e = fn('etat', null); var o = e ? e() : null; if (o && typeof o === 'object') return o; } catch (e2) {} return (etat.secours = etat.secours || {}); }
  /* vrai SEULEMENT si la partie est vraiment écrite, sur l'appareil et en ligne. Un envoi déjà en route rend « faux » : on réessaie 3 fois.
     Rien n'est jamais confirmé au serveur sans ce « vrai » (se déconnecter pendant une livraison perdait l'objet). */
  function enregistrer(garde, essai) {
    var f = fn('enregistrer', null), p; try { p = Promise.resolve(f ? f() : false); } catch (e) { p = Promise.resolve(false); }
    return p.then(function (v) { return v !== false; }, function () { return false; }).then(function (v) {
      if (v || (essai || 0) >= 3) return v;
      return new Promise(function (ok) { setTimeout(ok, REESSAI); }).then(function () { return garde && !garde.meme() ? false : enregistrer(garde, (essai || 0) + 1); });
    });
  }
  /* seulement sur l'appareil, tout de suite */
  function noter() { try { var f = fn('noter', null); if (f) f(); } catch (e) {} }
  /* LE personnage, LA sauvegarde et LE compte au départ d'une action : après chaque réponse, si l'un des trois a changé, on ne touche à rien.
     Le serveur redonnera tout au bon personnage à sa prochaine ouverture (avant : l'achat allait à l'autre personnage, et c'est lui qui payait). */
  function garder() { var moi = perso(), e = etat(); return { moi: moi, e: e, meme: function () { return connecte() && perso() === moi && etat() === e; } }; }
  function change() { return non('change'); }
  function refuse(t) { try { return !!fn('texteInterdit', function (x) { return !!(racine.nomInterdit && racine.nomInterdit(x)); })(t); } catch (e) { return false; } }

  /* ---------- l'appel au serveur : ne « casse » jamais ---------- */
  var aller = function () { return racine.fetch.apply(racine, arguments); };
  function sessionLocale() {
    var t = null;
    try { t = racine.localStorage.getItem('bastion-compte-session') || racine.sessionStorage.getItem('bastion-compte-session'); } catch (e) {}
    try { var s = JSON.parse(t); return s && s.access && s.exp - horloge.maintenant() > 30000 ? s : null; } catch (e2) { return null; }
  }
  function estHorsLigne(e) { return !!e && !e.status && (e.name === 'AbortError' || /Failed to fetch|NetworkError|Load failed|network|delai|timeout/i.test(e.message || '')); }
  /* appel direct, quand Compte.rpc n'existe pas */
  function rpcDirect(f, corps, sansCompte) {
    var s = sessionLocale();
    if (!s && !sansCompte) return Promise.reject({ status: 401, message: 'pas connecté' });
    var stop = racine.AbortController ? new racine.AbortController() : null, minuterie = null;
    if (stop) minuterie = setTimeout(function () { stop.abort(); }, DELAI);
    var h = { apikey: CLE, 'Content-Type': 'application/json' };
    if (s) h.Authorization = 'Bearer ' + s.access;
    return aller(URL_SB + '/rest/v1/rpc/' + f, { method: 'POST', headers: h, body: JSON.stringify(corps || {}), signal: stop ? stop.signal : undefined })
      .then(function (r) {
        return r.text().then(function (t) {
          var d; try { d = JSON.parse(t); } catch (e) { d = t; }
          if (!r.ok) { var er = new Error((d && (d.message || d.msg)) || ('Erreur ' + r.status)); er.status = r.status; throw er; }
          return d;
        });
      })
      .then(function (v) { clearTimeout(minuterie); return v; }, function (e) { clearTimeout(minuterie); throw e; });
  }
  /* avec un délai, même quand c'est compte.js qui appelle (son délai à lui est d'une minute) */
  function avecDelai(p) {
    return new Promise(function (res, rej) {
      var fini = false, m = setTimeout(function () { if (!fini) { fini = true; rej({ name: 'AbortError', message: 'delai' }); } }, DELAI);
      Promise.resolve(p).then(function (v) { if (!fini) { fini = true; clearTimeout(m); res(v); } }, function (e) { if (!fini) { fini = true; clearTimeout(m); rej(e); } });
    });
  }
  /** Appelle une fonction du serveur. Rend TOUJOURS { ok: true, valeur } ou { ok: false, pourquoi, message }. */
  function appeler(f, corps, sansCompte) {
    if (!sansCompte && !connecte() && !transport) return Promise.resolve(non('non_connecte'));
    var p;
    try {
      if (transport) p = transport(f, corps || {});
      else if (racine.Compte && typeof racine.Compte.rpc === 'function') p = racine.Compte.rpc(f, corps || {});
      else p = rpcDirect(f, corps, sansCompte);
    } catch (e) { p = Promise.reject(e); }
    return avecDelai(p).then(function (v) { return { ok: true, valeur: v === 'null' ? null : v };   /* compte.js rend le texte « null » quand le serveur répond null (pas de guilde) */ }, function (e) {
      if (estHorsLigne(e)) return non('horsligne');
      if (e && (e.status === 401 || e.status === 403)) return non('non_connecte');
      return non('serveur', { detail: String((e && e.message) || e || '') });
    });
  }
  /* une fonction du serveur qui rend elle-même { ok, pourquoi } */
  function demander(f, corps, sansCompte) {
    return appeler(f, corps, sansCompte).then(function (r) {
      if (!r.ok) return r;
      var v = r.valeur;
      if (v && typeof v === 'object' && !Array.isArray(v) && v.ok === false) { v.message = message(v); return v; }
      if (v && typeof v === 'object' && !Array.isArray(v) && v.ok === true) return v;
      return oui({ valeur: v });
    });
  }
  function entier(v, min, max) { v = Math.floor(+v); return isFinite(v) && v >= min && v <= max ? v : null; }
  function cleHasard() { var c = '', a = 'abcdefghijklmnopqrstuvwxyz0123456789'; for (var i = 0; i < 20; i++) c += a.charAt(Math.floor(Math.random() * a.length)); return c; }

  /* =====================================================================
     1. L'HÔTEL DE VENTE
     Chaque joueur met le prix qu'il veut, selon la qualité (en %) de son objet. Les annonces d'un même objet sont côte à côte.
     ===================================================================== */
  var catalogueCache = null;
  var hdv = {
    /** Le catalogue : { capeT: { categorie, a_qualite, prix_ref, prix_min, prix_max, echangeable }, ... }. Gardé en mémoire. */
    catalogue: function () {
      if (catalogueCache) return Promise.resolve(oui({ catalogue: catalogueCache }));
      var p;
      try {
        p = transport ? transport('hdv_catalogue', {}) :
          aller(URL_SB + '/rest/v1/hdv_catalogue?select=*', { headers: { apikey: CLE } }).then(function (r) { if (!r.ok) { var e = new Error('Erreur ' + r.status); e.status = r.status; throw e; } return r.json(); });
      } catch (e) { p = Promise.reject(e); }
      return avecDelai(p).then(function (L) {
        var c = {}; (Array.isArray(L) ? L : []).forEach(function (x) { if (x && x.objet) c[x.objet] = x; });
        catalogueCache = c; return oui({ catalogue: c });
      }, function (e) { return estHorsLigne(e) ? non('horsligne') : non('serveur'); });
    },
    /** Vrai si cet objet peut aller à l'hôtel de vente (d'après le catalogue déjà lu). */
    vendable: function (objet) { var c = catalogueCache && catalogueCache[objet]; return !!c && c.echangeable !== false && objet !== 'marteauMaitre' && objet !== 'piocheGaston'; },
    /** Le prix conseillé (le vendeur reste libre) : prix de boutique × qualité, × quantité. Rend 0 si l'objet n'a pas de prix de boutique. */
    prixConseille: function (objet, qualite, quantite) {
      var c = catalogueCache && catalogueCache[objet]; if (!c) return 0;
      var q = c.a_qualite ? (entier(qualite, 80, 100) || 90) : 100, n = c.a_qualite ? 1 : (entier(quantite, 1, 999) || 1);
      return Math.max(c.prix_ref ? c.prix_min : 0, Math.round(c.prix_ref * q / 100)) * n;
    },
    /** Les bornes de prix d'une annonce : { min, max } pour cette quantité (null si l'objet est inconnu). */
    bornes: function (objet, quantite) {
      var c = catalogueCache && catalogueCache[objet]; if (!c) return null;
      var n = c.a_qualite ? 1 : (entier(quantite, 1, 999) || 1);
      return { min: c.prix_min * n, max: c.prix_max * n };
    },
    /** Chercher des annonces. o = { categorie: 'obj'|'res'|'pot', objet, tri: 'prix'|'qualite', page, emplacement: 'hat'|'cape'|'boots'|'bijou'... }. Réponse : { ok, annonces: [...] }
        Une annonce : { id, objet, categorie, qualite, origine, quantite, prix, vendeur (pseudo), a_moi, expire } */
    chercher: function (o) {
      o = o || {};
      return appeler('hdv_chercher', { p_categorie: o.categorie || null, p_objet: o.objet || null, p_tri: o.tri === 'qualite' ? 'qualite' : 'prix', p_page: entier(o.page, 0, 9999) || 0, p_emplacement: o.emplacement ? String(o.emplacement).slice(0, 20) : null })
        .then(function (r) { return r.ok ? oui({ annonces: Array.isArray(r.valeur) ? r.valeur : [] }) : r; });
    },
    /** Mes annonces en cours. Réponse : { ok, annonces } */
    mesAnnonces: function () {
      var moi = perso(); if (!moi) return Promise.resolve(non('perso'));
      return appeler('hdv_mes_annonces', { p_perso: moi }).then(function (r) { return r.ok ? oui({ annonces: Array.isArray(r.valeur) ? r.valeur : [] }) : r; });
    },
    /** Mettre un lot en vente à ce prix (prix TOTAL de l'annonce).
        Déroulé sûr : 1) l'objet quitte le sac et la demande est notée dans la sauvegarde ; 2) le serveur répond ;
        3) accepté : c'est fini ; refusé : l'objet revient dans le sac ; pas de réponse : l'objet reste « en attente »
        et hdv.synchroniser() tranchera au prochain essai (même numéro de demande : jamais deux annonces).
        Réponse : { ok: true, id } ou { ok: false, pourquoi, message } ; pourquoi = 'horsligne' veut dire « en attente », l'objet n'est pas perdu. */
    vendre: function (lot, prix) {
      lot = lotPropre(lot); prix = entier(prix, 1, 2000000000);
      if (!lot) return Promise.resolve(non('inconnu'));
      if (!prix) return Promise.resolve(non('prix', { min: '…', max: '…' }));
      if (!connecte()) return Promise.resolve(non('non_connecte'));
      if (avecAssistant()) return Promise.resolve(non('assistant'));
      var moi = perso(); if (!moi) return Promise.resolve(non('perso'));
      if (lot.objet === 'marteauMaitre' || lot.objet === 'piocheGaston') return Promise.resolve(non('interdit'));
      var e = etat();
      if (e.vente) return Promise.resolve(non('en_attente'));
      var b = hdv.bornes(lot.objet, lot.quantite);
      if (b && (prix < b.min || prix > b.max)) return Promise.resolve(non('prix', b));
      var a = fn('possede', null), ret = fn('retirer', null);
      if (!ret) return Promise.resolve(non('serveur', { detail: 'jeu non branché' }));
      try { if (a && !a(lot)) return Promise.resolve(non('pas_dans_le_sac')); if (!ret(lot)) return Promise.resolve(non('pas_dans_le_sac')); } catch (er) { return Promise.resolve(non('pas_dans_le_sac')); }
      e.vente = { lot: lot, prix: prix, cle: cleHasard(), perso: moi };
      noter();
      return envoyerVente();
    },
    /** Acheter une annonce (l'objet reçu par hdv.chercher). Le jeu vérifie les florins AVANT ; l'objet et le paiement
        sont appliqués par la même porte que tout le reste (hdv.synchroniser), donc jamais deux fois.
        RÈGLE DES FLORINS : le prix est mis de côté au clic (etat().achats[id]). À la réception, l'objet est ajouté et le numéro
        de l'achat est noté DANS LE MÊME ENREGISTREMENT ; hdv_confirmer ne part qu'après. Achat refusé ou inconnu du serveur : le prix revient. Si le jeu se ferme
        n'importe où entre les deux, le serveur redonne l'achat : le joueur n'a jamais l'objet sans payer, ni payé sans l'objet.
        Réponse : { ok: true, recu: {...} } ou { ok: false, pourquoi, message }. */
    acheter: function (annonce) {
      var id = annonce && entier(annonce.id, 1, 9007199254740991), prix = annonce && entier(annonce.prix, 1, 2000000000);
      if (!id || !prix) return Promise.resolve(non('partie'));
      if (!connecte()) return Promise.resolve(non('non_connecte'));
      if (avecAssistant()) return Promise.resolve(non('assistant'));
      var moi = perso(); if (!moi) return Promise.resolve(non('perso'));
      var f = fn('florins', null);
      try { if (f && f() < prix) return Promise.resolve(non('pas_assez')); } catch (e) {}
      try { if (fn('peutRecevoir', function () { return true; })(lotPropre(annonce)) === false) return Promise.resolve(non('deja')); } catch (e2) {}
      /* le prix est mis de côté tout de suite et noté dans la sauvegarde : une coupure ne permet plus de dépenser ces florins ailleurs */
      var g = garder(), pay = fn('payer', null), gag = fn('gagner', null), mis = g.e.achats = g.e.achats || {};
      if (!pay || !gag) return Promise.resolve(non('serveur', { detail: 'jeu non branché' }));
      if (mis[id] != null) return Promise.resolve(non('en_attente'));
      try { pay(prix); } catch (er) { return Promise.resolve(non('serveur')); }
      mis[id] = prix; enVol[id] = 1; noter();
      return demander('hdv_acheter', { p_id: id, p_perso: moi }).then(function (r) {
        delete enVol[id];
        if (!g.meme()) return change();
        if (!r.ok) {
          /* pas de réponse sûre : le prix reste de côté ; synchroniser() dira si l'achat est passé, sinon il le rend */
          if (incertain(r)) return r;
          rendrePrix(g.e, id); noter(); return enregistrer(g).then(function () { return r; });
        }
        return hdv.synchroniser().then(function (s) { return s && s.pourquoi === 'change' ? s : oui({ recu: r, synchro: s }); });
      });
    },
    /** Retirer une de mes annonces : l'objet revient dans le sac. Réponse : { ok } ou { ok: false, pourquoi, message }. */
    retirer: function (id) {
      id = entier(id, 1, 9007199254740991); if (!id) return Promise.resolve(non('partie'));
      return demander('hdv_retirer', { p_id: id }).then(function (r) { return r.ok ? hdv.synchroniser().then(function () { return oui(); }) : r; });
    },
    /** À appeler au lancement du jeu (une fois connecté) et à l'ouverture de l'hôtel de vente.
        1) termine une mise en vente restée en attente ; 2) demande ce que le joueur doit recevoir (achats, florins des ventes,
        objets rendus) ; 3) l'ajoute UNE fois (numéros gardés dans la sauvegarde) ; 4) enregistre ; 5) confirme au serveur.
        Tout est PAR PERSONNAGE : ce que vend ou achète un personnage n'arrive jamais chez un autre.
        « autres » = ce qui attend d'autres personnages du compte : [{ perso, nombre }] (à dire au joueur : « 2 objets attendent Untel »).
        Réponse : { ok: true, achats: [...], ventes: [...], retours: [...], florins: total gagné, autres } (listes de ce qui vient d'être ajouté)
        ou { ok: false, pourquoi, message } : rien n'a été changé, on réessaiera plus tard. */
    synchroniser: function () {
      if (!connecte()) return Promise.resolve(non('non_connecte'));
      if (avecAssistant()) return Promise.resolve(oui({ achats: [], ventes: [], retours: [], florins: 0, autres: [] }));
      var moi = perso(); if (!moi) return Promise.resolve(non('perso'));
      var g = garder();
      if (synchroEnCours) return synchroDe === g.e ? synchroEnCours : synchroEnCours.then(function () { return hdv.synchroniser(); });
      synchroDe = g.e;
      synchroEnCours = envoyerVente(true).then(function () { return g.meme() ? appeler('hdv_a_recevoir', { p_perso: moi }) : change(); }).then(function (r) {
        if (!r.ok) return r;
        if (!g.meme()) return change();
        /* un personnage supprimé avait des choses en attente : elles passent au personnage en cours, puis on redemande */
        var vivants = null; try { var fp = fn('persos', null); vivants = fp ? fp() : null; } catch (er0) {}
        var orphelins = Array.isArray(vivants) ? ((r.valeur || {}).autres || []).filter(function (a) { return vivants.indexOf(a.perso) < 0; }) : [];
        if (!orphelins.length) return r;
        return orphelins.reduce(function (pr, a) { return pr.then(function () { return appeler('hdv_reprendre', { p_perso: moi, p_ancien: a.perso }); }); }, Promise.resolve())
          .then(function () { return g.meme() ? appeler('hdv_a_recevoir', { p_perso: moi }) : change(); });
      }).then(function (r) {
        if (!r.ok) return r;
        if (!g.meme()) return change();
        var v = r.valeur || {}, e = g.e, mis = e.achats = e.achats || {}, vu = e.vu = e.vu || {}, fait = { achats: [], ventes: [], retours: [] }, florins = 0;
        var aj = fn('ajouter', null), pay = fn('payer', null), gag = fn('gagner', null);
        if (!aj || !pay || !gag) return non('serveur', { detail: 'jeu non branché' });
        (v.achats || []).forEach(function (a) { if (vu['a' + a.id]) return; try { if (aj(lotPropre(a) || a) === false) return; if (mis[a.id] == null) pay(a.prix); } catch (er) { return; } delete mis[a.id]; vu['a' + a.id] = 1; compter(e, 'a', a.id); fait.achats.push(a); });
        (v.ventes || []).forEach(function (a) { if (vu['v' + a.id]) return; try { gag(a.prix); } catch (er) { return; } vu['v' + a.id] = 1; compter(e, 'v', a.id); florins += a.prix; fait.ventes.push(a); });
        (v.retours || []).forEach(function (a) { if (vu['r' + a.id]) return; try { if (aj(lotPropre(a) || a) === false) return; } catch (er) { return; } vu['r' + a.id] = 1; compter(e, 'r', a.id); fait.retours.push(a); });
        /* un prix mis de côté pour un achat que le serveur ne connaît pas : l'achat n'est pas passé, les florins reviennent */
        var rendus = 0; for (var k in mis) if (!enVol[k] && !(v.achats || []).some(function (a) { return String(a.id) === k; })) { rendrePrix(e, k); rendus++; }
        var ids = function (L, lettre) { return (L || []).filter(function (a) { return vu[lettre + a.id]; }).map(function (a) { return a.id; }); };
        var A = ids(v.achats, 'a'), V = ids(v.ventes, 'v'), R = ids(v.retours, 'r');
        if (!A.length && !V.length && !R.length) { if (rendus) enregistrer(g); return oui({ achats: [], ventes: [], retours: [], florins: 0, autres: v.autres || [] }); }
        /* on enregistre AVANT de confirmer : si le jeu se ferme ici, le serveur redonnera la liste et « vu » empêchera le doublon */
        noter();
        return enregistrer(g).then(function (sur) {
          if (!g.meme()) return change();
          if (!sur) return oui({ achats: fait.achats, ventes: fait.ventes, retours: fait.retours, florins: florins, confirme: false, autres: v.autres || [] });   /* pas encore en ligne : le serveur redemandera, « vu » empêche le doublon */
          return appeler('hdv_confirmer', { p_perso: moi, p_achats: A, p_ventes: V, p_retours: R }).then(function (c) {
            if (c.ok && g.meme()) { A.forEach(function (i) { delete vu['a' + i]; }); V.forEach(function (i) { delete vu['v' + i]; }); R.forEach(function (i) { delete vu['r' + i]; }); }
            return oui({ achats: fait.achats, ventes: fait.ventes, retours: fait.retours, florins: florins, confirme: !!c.ok, autres: v.autres || [] });
          });
        });
      }).then(function (x) { return x && x.ok && g.meme() ? carnet(g).then(function (c) { if (c) x.repare = c; return x; }, function () { return x; }) : x; })
      .then(function (x) { synchroEnCours = null; return x; }, function () { synchroEnCours = null; return non('serveur'); });
      return synchroEnCours;
    },
    /** La mise en vente restée en attente, s'il y en a une : { lot, prix } ou null (pour l'afficher au joueur). */
    enAttente: function () { var v = etat().vente; return v ? { lot: v.lot, prix: v.prix } : null; }
  };
  var synchroEnCours = null, synchroDe = null, enVol = {};
  /* ---------- 9.15 : une vieille partie remise en place (restée sur un autre appareil) ne fait plus revenir un objet vendu ----------
     Le serveur tient le carnet du personnage ; la partie garde les numéros déjà comptés (etat().comptes) : s = objet sorti du sac, v = florins
     touchés, a = achat reçu, r = objet rendu. Ce qu'elle ne connaît pas est refait UNE fois. Première fois : tout est noté, rien n'est touché.
     Une fois par partie chargée. Si le serveur n'a pas encore la fonction hdv_carnet : rien ne se passe. */
  var CARNET_VUS = typeof WeakSet === 'function' ? new WeakSet() : null;
  function compter(e, l, id) { if (e.comptes) e.comptes[l + id] = 1; }
  function carnet(g) {
    var e = g.e, moi = g.moi;
    if (!CARNET_VUS || CARNET_VUS.has(e) || e.vente) return Promise.resolve(null);   /* une vente sans réponse : plus tard */
    return appeler('hdv_carnet', { p_perso: moi }).then(function (r) {
      if (!r.ok) { if (r.pourquoi === 'serveur') CARNET_VUS.add(e); return null; }
      if (!g.meme() || e.vente) return null;
      CARNET_VUS.add(e);
      var v = r.valeur || {}, C = e.comptes, neuf = {}, fait = { retires: [], florins: 0, recus: [], introuvables: 0 }, bouge = false;
      var lettres = { s: v.sorties || [], v: v.ventes || [], r: v.retours || [], a: v.achats || [] };
      for (var l in lettres) lettres[l].forEach(function (a) { neuf[l + a.id] = 1; });
      if (!C) for (var u in (e.vu || {})) neuf[u] = 1;   /* reçu ici, confirmation perdue */
      if (C) {
        var aj = fn('ajouter', null), pay = fn('payer', null), gag = fn('gagner', null), sor = fn('retirerVieux', null) || fn('retirer', null);
        if (!aj || !pay || !gag || !sor) return null;
        var rendu = {}, vendu = {}, solde = 0; lettres.r.forEach(function (a) { rendu[a.id] = 1; }); lettres.v.forEach(function (a) { vendu[a.id] = 1; });
        var donner = function (l, a) { var ok = false; try { ok = aj(lotPropre(a)) !== false; } catch (er) {} if (!ok) { delete neuf[l + a.id]; return false; } fait.recus.push(a); bouge = true; return true; };
        /* les achats d'abord : un objet acheté puis revendu doit d'abord exister */
        lettres.a.forEach(function (a) {
          if (C['a' + a.id] || !donner('a', a)) return;
          if ((e.achats || {})[a.id] != null) delete e.achats[a.id]; else solde -= a.prix;
        });
        lettres.s.forEach(function (a) {
          if (C['s' + a.id]) {   /* la partie connaît la vente, pas la suite */
            if (vendu[a.id] && !C['v' + a.id]) solde += a.prix; else if (rendu[a.id] && !C['r' + a.id]) donner('r', a);
            return;
          }
          if (rendu[a.id]) return;   /* sorti puis rendu : la vieille partie l'a toujours, c'est juste */
          var ok = false; try { ok = !!sor(lotPropre(a)); } catch (er) {}
          if (!ok) { fait.introuvables++; return; }   /* plus dans le sac (vendu au marchand…) : on ne prend rien d'autre, et on ne paie pas deux fois */
          fait.retires.push(a); bouge = true; if (vendu[a.id]) solde += a.prix;
        });
        fait.florins = solde; if (solde > 0) gag(solde); else if (solde < 0) pay(-solde); if (solde) bouge = true;
        /* compté depuis la lecture du carnet, ou pas encore dedans (confirmation perdue) : on le garde */
        for (var k in C) if (!neuf[k] && Object.keys(C).length < 600) neuf[k] = 1;
      }
      e.comptes = neuf; noter();
      return enregistrer(g).then(function () { return bouge ? fait : null; });
    });
  }
  function incertain(r) { return r.pourquoi === 'horsligne' || r.pourquoi === 'serveur' || r.pourquoi === 'non_connecte'; }
  function rendrePrix(e, id) { var n = (e.achats || {})[id]; if (n == null) return; delete e.achats[id]; try { fn('gagner', function () {})(n); } catch (er) {} }
  function lotPropre(l) {
    if (!l || typeof l.objet !== 'string' || !l.objet || l.objet.length > 60) return null;
    var cat = l.categorie === 'res' || l.categorie === 'pot' ? l.categorie : 'obj';
    var q = l.qualite == null ? null : entier(l.qualite, 80, 100);
    return { objet: l.objet, categorie: cat, qualite: q, origine: q == null ? null : (l.origine === 'f' ? 'f' : 'a'), quantite: q != null ? 1 : (entier(l.quantite, 1, 999) || 1) };
  }
  /* envoie (ou renvoie) la mise en vente notée dans la sauvegarde ; silencieux = pendant synchroniser() */
  function envoyerVente(silencieux) {
    var g = garder(), e = g.e, v = e.vente;
    if (!v) return Promise.resolve(oui());
    /* la partie en ligne doit d'abord dire que l'objet a quitté le sac : sinon, reprise sur un autre appareil, elle le ferait exister deux fois */
    return enregistrer(g).then(function (sur) {
    if (!g.meme()) return change();
    if (!sur) return silencieux ? oui() : non('horsligne');
    return demander('hdv_mettre_en_vente', { p_perso: v.perso || perso(), p_objet: v.lot.objet, p_qualite: v.lot.qualite, p_origine: v.lot.origine, p_quantite: v.lot.quantite, p_prix: v.prix, p_pseudo: pseudo(), p_cle: v.cle })
      .then(function (r) {
        /* changé de personnage pendant la réponse : la demande reste notée chez l'autre, qui la finira (même numéro : jamais deux annonces, jamais deux objets) */
        if (!g.meme()) return change();
        if (r.ok) { delete e.vente; if (r.id) compter(e, 's', r.id); noter(); return enregistrer(g).then(function () { return oui({ id: r.id, expire: r.expire }); }); }
        /* pas de réponse sûre : on garde la demande, l'objet reste hors du sac, on réessaiera avec le même numéro */
        if (incertain(r)) return silencieux ? oui() : r;
        /* refus net du serveur : l'objet revient dans le sac */
        try { fn('ajouter', function () {})(v.lot); } catch (er) {}
        delete e.vente; noter();
        return enregistrer(g).then(function () { return r; });
      });
    });
  }

  /* =====================================================================
     2. LE CLASSEMENT
     ===================================================================== */
  var DIFFS = ['easy', 'normal', 'difficile', 'hard'], NOMS_DIFF = { easy: 'Facile', normal: 'Moyen', difficile: 'Difficile', hard: 'Hardcore' };
  function garderScore(t, s, d) { var e = etat(), at = e.scores = e.scores || {}; if (!at[t] || at[t].s < s) at[t] = { s: s, d: d }; noter(); }
  var classement = {
    /** Le nom du tableau pour une arme ('arme' ou 'epee') et une difficulté du jeu ('easy', 'normal', 'difficile', 'hard').
        Un tableau par difficulté et par arme : la vague 30 en Facile ne passe pas devant la vague 25 en Hardcore. */
    tableau: function (arme, difficulte) { return 'bastion_' + (arme === 'epee' ? 'epee' : 'arme') + '_' + (DIFFS.indexOf(difficulte) >= 0 ? difficulte : 'normal'); },
    /** Les tableaux à montrer : [{ tableau, arme, difficulte, titre }]. Le Hardcore n'y est que si le joueur l'a ouvert (jeu.hardcoreOuvert()). */
    tableaux: function () {
      var hc = false; try { hc = !!fn('hardcoreOuvert', function () { return false; })(); } catch (e) {}
      var L = [];
      ['arme', 'epee'].forEach(function (a) { DIFFS.forEach(function (d) { if (d !== 'hard' || hc) L.push({ tableau: classement.tableau(a, d), arme: a, difficulte: d, titre: (a === 'epee' ? 'Corps à corps' : 'À l’arme') + ', ' + NOMS_DIFF[d] }); }); });
      return L;
    },
    /** Envoyer un score (la vague atteinte). tableau : donné par classement.tableau(arme, difficulte) ; duree = durée de la partie en secondes.
        options.aPlusieurs = vrai si la partie s'est jouée à plusieurs. NE COMPTENT PAS : une partie à plusieurs, une partie avec l'assistant
        (réponse 'hors_classement', rien n'est envoyé).
        Sans Internet, le meilleur score attend dans la sauvegarde et part au prochain classement.renvoyer().
        Réponse : { ok: true, record: vrai/faux, score, rang } ou { ok: false, pourquoi, message }. */
    envoyer: function (tableau, score, duree, options) {
      if ((options && options.aPlusieurs) || avecAssistant()) return Promise.resolve(non('hors_classement'));
      score = entier(score, 1, 100000); duree = entier(duree, 0, 864000) || 0;
      if (!tableau || !score) return Promise.resolve(non('score'));
      /* 9.15 (audit 131) : pas encore connecté, ou compte de moins de 24 h : le meilleur score attend dans la sauvegarde du personnage */
      if (!connecte()) { garderScore(tableau, score, duree); return Promise.resolve(non('non_connecte')); }
      return demander('clas_envoyer', { p_tableau: String(tableau), p_score: score, p_duree: duree, p_pseudo: pseudo() }).then(function (r) {
        var e = etat(), at = e.scores = e.scores || {};
        if (r.ok || (r.pourquoi !== 'horsligne' && r.pourquoi !== 'serveur' && r.pourquoi !== 'recent')) { if (at[tableau] && at[tableau].s <= score) delete at[tableau]; }
        else if (!at[tableau] || at[tableau].s < score) at[tableau] = { s: score, d: duree };
        return r;
      });
    },
    /** Renvoyer les scores restés en attente (à appeler au lancement). Réponse : { ok: true, envoyes: n }. */
    renvoyer: function () {
      var at = etat().scores || {}, L = Object.keys(at), n = 0;
      if (!L.length || !connecte()) return Promise.resolve(oui({ envoyes: 0 }));
      return L.reduce(function (p, t) { return p.then(function () { return classement.envoyer(t, at[t].s, at[t].d).then(function (r) { if (r.ok) n++; }); }); }, Promise.resolve())
        .then(function () { return oui({ envoyes: n }); });
    },
    /** Lire un tableau (50 par page). Marche sans compte. Réponse : { ok, tableau, total, haut: [{ rang, pseudo, score, a_moi }], moi: { rang, score } ou null }. */
    lire: function (tableau, page) {
      return appeler('clas_lire', { p_tableau: String(tableau || ''), p_page: entier(page, 0, 9999) || 0 }, true).then(function (r) {
        if (!r.ok) return r; var v = r.valeur || {};
        return oui({ tableau: v.tableau, total: v.total || 0, haut: v.haut || [], moi: v.moi || null });
      });
    }
  };

  /* =====================================================================
     3. LES GUILDES
     ===================================================================== */
  var guildes = {
    /** Créer une guilde. Le nom passe d'abord par le filtre de mots du jeu. Réponse : { ok: true, id } ou { ok: false, pourquoi, message }. */
    creer: function (nom) {
      nom = String(nom || '').replace(/\s+/g, ' ').trim();
      if (nom.length < 3 || nom.length > 20) return Promise.resolve(non('nom'));
      if (refuse(nom)) return Promise.resolve(non('nom_refuse'));
      return demander('guilde_creer', { p_nom: nom, p_pseudo: pseudo() });
    },
    /** Lister les guildes (30 par page), avec une recherche. Réponse : { ok, guildes: [{ id, nom, ouverte, annonce, membres, places }] }. */
    lister: function (recherche, page) {
      return appeler('guilde_lister', { p_recherche: recherche ? String(recherche).slice(0, 20) : null, p_page: entier(page, 0, 9999) || 0 })
        .then(function (r) { return r.ok ? oui({ guildes: (Array.isArray(r.valeur) ? r.valeur : []).map(guildePropre) }) : r; });
    },
    /** Signaler une guilde (nom ou mot d'accueil déplacé), avec le signalement déjà dans le jeu (Compte.signaler).
        guilde = l'objet reçu par lister() ou maGuilde() ; raison = une des raisons du jeu ; texte = précision du joueur (facultatif). */
    signaler: function (guilde, raison, texte) {
      if (!guilde || !guilde.id) return Promise.resolve(non('introuvable'));
      var f = fn('signaler', racine.Compte && racine.Compte.signaler ? function (o) { return racine.Compte.signaler(o); } : null);
      if (!f) return Promise.resolve(non('signale'));
      var dit = 'Guilde n° ' + guilde.id + ' « ' + (guilde.nom_vrai || guilde.nom || '') + ' ». Mot d’accueil : « ' + (guilde.annonce_vraie || guilde.annonce || '') + ' ». ' + (texte || '');
      try {
        return avecDelai(Promise.resolve(f({ vise: '—', id: 'guilde:' + guilde.id, raison: raison, texte: dit.slice(0, 500), messages: null, moi: pseudo() })))
          .then(function () { return oui(); }, function (e) { return estHorsLigne(e) ? non('horsligne') : non('signale'); });
      } catch (e) { return Promise.resolve(non('signale')); }
    },
    /** Rejoindre une guilde ouverte. */
    rejoindre: function (id) { return demander('guilde_rejoindre', { p_id: entier(id, 1, 9007199254740991) || 0, p_pseudo: pseudo() }); },
    /** Quitter sa guilde. Réponse : { ok: true, dissoute: vrai/faux }. */
    quitter: function () { return demander('guilde_quitter', {}); },
    /** Ma guilde. Réponse : { ok: true, guilde: null } ou { ok: true, guilde: { id, nom, ouverte, annonce, places, mon_role, membres: [{ membre, pseudo, role, depuis, a_moi }] } }. */
    maGuilde: function () { return appeler('guilde_ma_guilde', {}).then(function (r) { return r.ok ? oui({ guilde: r.valeur && typeof r.valeur === 'object' ? guildePropre(r.valeur) : null }) : r; }); },
    /** Chef seulement : changer le rôle d'un membre. role = 'officier', 'membre' ou 'chef' (donner la guilde). */
    changerRole: function (membre, role) { return demander('guilde_changer_role', { p_membre: entier(membre, 1, 9007199254740991) || 0, p_role: String(role || '') }); },
    /** Exclure un membre (le chef : tout le monde ; un officier : un simple membre). */
    exclure: function (membre) { return demander('guilde_exclure', { p_membre: entier(membre, 1, 9007199254740991) || 0 }); },
    /** Chef seulement : ouvrir ou fermer la guilde, changer le mot d'accueil (200 caractères ; filtre de mots du jeu). */
    regler: function (ouverte, annonce) {
      if (annonce != null && refuse(annonce)) return Promise.resolve(non('nom_refuse'));
      return demander('guilde_regler', { p_ouverte: ouverte == null ? null : !!ouverte, p_annonce: annonce == null ? null : String(annonce).slice(0, 200) });
    }
  };

  /* Le nom et le mot d'accueil d'une guilde sont lus par des inconnus, donc aussi par des enfants : le filtre de mots du jeu
     passe à l'écriture (creer, regler) ET ICI, à l'affichage. Un texte refusé est remplacé ; le vrai texte reste dans
     nom_vrai / annonce_vraie, seulement pour le signalement. « masque » dit au jeu qu'un texte a été caché. */
  function guildePropre(g) {
    if (!g || typeof g !== 'object') return g;
    if (g.nom && refuse(g.nom)) { g.nom_vrai = g.nom; g.nom = 'Guilde n° ' + g.id; g.masque = true; }
    if (g.annonce && refuse(g.annonce)) { g.annonce_vraie = g.annonce; g.annonce = ''; g.masque = true; }
    if (Array.isArray(g.membres)) g.membres.forEach(function (m) { if (m && m.pseudo && refuse(m.pseudo)) m.pseudo = 'Voyageur'; });
    return g;
  }

  /* =====================================================================
     4. LE COLISÉE EN LIGNE : trouver une salle de 10 à 20 joueurs
     Le serveur garde seulement la liste des salles. Les positions, le chat et les émotes passent par PeerJS
     (le même chemin que le jeu à deux), avec le filtre de mots, « Signaler » et « Bloquer » déjà dans le jeu.
     ===================================================================== */
  var salle = null;   /* { id, role, code, minuterie, compter } */
  var colisee = {
    /** Combien de monde en ce moment, et si le colisée est ouvert aux inconnus. Marche sans compte. Réponse : { ok, ouvert, salles, joueurs }.
        ouvert = faux tant que l'équipe n'a pas réglé la question des adresses Internet des joueurs : entrer() répond alors 'ferme'. */
    etat: function () { return appeler('colisee_etat', {}, true).then(function (r) { return r.ok ? oui({ ouvert: !!(r.valeur || {}).ouvert, salles: (r.valeur || {}).salles || 0, joueurs: (r.valeur || {}).joueurs || 0 }) : r; }); },
    /** Entrer au colisée. monCode = mon code PeerJS (au cas où j'ouvre la salle). options.sauf = salles à éviter (hôte bloqué ou qui a refusé).
        options.compter = fonction qui rend le nombre de joueurs dans MA salle (appelée toutes les 30 s quand je suis l'hôte).
        Réponse : { ok: true, role: 'invite', salle, code }  -> se brancher sur ce code PeerJS
               ou { ok: true, role: 'hote', salle }          -> attendre les autres
               ou { ok: false, pourquoi, message } ; pourquoi = 'ferme' : pas encore ouvert aux inconnus (le jeu entre amis reste possible). */
    entrer: function (monCode, options) {
      options = options || {};
      return demander('colisee_trouver', { p_code: String(monCode || ''), p_sauf: (options.sauf || []).map(function (x) { return entier(x, 1, 9007199254740991); }).filter(Boolean) }).then(function (r) {
        if (!r.ok) return r;
        arreterBattement();
        salle = { id: r.salle, role: r.role, code: r.code || String(monCode), compter: options.compter || function () { return 1; }, minuterie: null };
        if (r.role === 'hote') salle.minuterie = setInterval(battre, BATTEMENT);
        return r;
      });
    },
    /** La salle où je suis : { id, role, code } ou null. */
    salle: function () { return salle ? { id: salle.id, role: salle.role, code: salle.code } : null; },
    /** Quitter le colisée. L'hôte ferme sa salle ; un invité part simplement (l'hôte recompte au prochain battement). */
    quitter: function () {
      var s = salle; arreterBattement(); salle = null;
      if (!s || s.role !== 'hote') return Promise.resolve(oui());
      return appeler('colisee_fermer', {}).then(function () { return oui(); });
    },
    /** Pour les essais : envoyer un battement tout de suite. Réponse : { ok, vivante }. */
    battre: function () { return battre(); }
  };
  function arreterBattement() { if (salle && salle.minuterie) { clearInterval(salle.minuterie); salle.minuterie = null; } }
  function battre() {
    var s = salle; if (!s || s.role !== 'hote') return Promise.resolve(oui({ vivante: false }));
    var n = 1; try { n = entier(s.compter(), 1, 50) || 1; } catch (e) {}
    return appeler('colisee_battement', { p_salle: s.id, p_joueurs: n }).then(function (r) {
      /* la salle a été oubliée (coupure de plus de 90 s) : le jeu doit rappeler colisee.entrer() ; on le lui dit par un évènement */
      if (r.ok && r.valeur === false && salle === s) {
        arreterBattement(); salle = null;
        try { racine.dispatchEvent(new racine.CustomEvent('colisee-salle-perdue')); } catch (e) {}
        return oui({ vivante: false });
      }
      return oui({ vivante: !!r.ok });
    });
  }

  /* =====================================================================
     5. OUTILS POUR L'ÉQUIPE (jamais appelés pendant une partie)
     ===================================================================== */
  var outils = {
    /** Fabrique le texte de 01b-catalogue.sql à partir des listes du jeu. À lancer UNE fois par Opus (console du jeu ou script),
        puis à relancer quand des objets sont ajoutés. Rien n'est envoyé : la fonction rend seulement un texte.
        ITEMS, RES, POTIONS = les listes du jeu.
        options.aQualite(id, D)  -> vrai si l'objet a une qualité (dans le jeu : exOn(id)) ; par défaut chapeaux, capes, bottes, anneaux, amulettes
        options.prixRes(id, D)   -> prix de référence d'une ressource ; par défaut selon son rang (tier) : 5, 20, 60, 150, 400, 1000
        options.prixPot(id, D)   -> prix de référence d'une potion ; par défaut 1,5 fois la somme de ses ingrédients
        options.emplacement(id, D) -> l'emplacement écrit au catalogue ; par défaut D.slot, et 'bijou' pour un anneau ou une amulette
        options.mini / options.maxi -> bornes : par défaut de 10 % à 20 fois le prix de référence
        options.maxiSansPrix     -> prix le plus haut d'un objet sans prix de boutique ; par défaut 1 000 000 */
    catalogueSQL: function (ITEMS, RES, POTIONS, options) {
      options = options || {};
      var mini = options.mini || 0.1, maxi = options.maxi || 20, sansPrix = options.maxiSansPrix || 1000000, PAR_RANG = [5, 20, 60, 150, 400, 1000];
      var aQ = options.aQualite || function (id, D) { return /^(hat|cape|boots|ring|amulet|anneau|amulette)$/.test(D.slot || '') && D.set !== 'aventurier' && !D.retire; };
      var pRes = options.prixRes || function (id, D) { return PAR_RANG[Math.max(0, Math.min(PAR_RANG.length - 1, D.tier | 0))]; };
      var pPot = options.prixPot || function (id, D) { var s = 0; for (var k in (D.need || {})) s += (RES && RES[k] ? pRes(k, RES[k]) : 20) * D.need[k]; return Math.max(10, Math.round(s * 1.5)); };
      var emp = options.emplacement || function (id, D) { return /^(ring|amulet|anneau|amulette|collier|bijou)/.test(D.slot || '') ? 'bijou' : (D.slot || null); };
      var L = [], t = function (s) { return s == null ? 'null' : "'" + String(s).replace(/'/g, "''") + "'"; };
      var ligne = function (id, cat, q, ref, ech, ou) {
        ref = Math.max(0, Math.round(+ref || 0));
        var mn = ref ? Math.max(1, Math.round(ref * mini)) : 1, mx = ref ? Math.max(mn, Math.round(ref * maxi)) : sansPrix;
        L.push('  (' + [t(id), t(cat), q ? 'true' : 'false', ref, mn, mx, ech ? 'true' : 'false', t(ou)].join(', ') + ')');
      };
      Object.keys(ITEMS || {}).forEach(function (id) { var D = ITEMS[id]; if (!D || D.retire) return; ligne(id, 'obj', aQ(id, D), D.price || D.ref, !D.quete && !D.craft && (D.price > 0 || D.ref > 0) && id !== 'marteauMaitre' && id !== 'piocheGaston', emp(id, D)); });   /* ni histoire, ni objets donnés à chaque nouveau personnage */
      Object.keys(RES || {}).forEach(function (id) { ligne(id, 'res', false, pRes(id, RES[id]), true); });
      Object.keys(POTIONS || {}).forEach(function (id) { if ((RES || {})[id] || (ITEMS || {})[id]) return;   /* la potion de pierre a le même nom que la ressource : une seule ligne par nom, la ressource */ ligne(id, 'pot', false, pPot(id, POTIONS[id]), true); });
      return '-- 01b-catalogue.sql : fabriqué par EnLigne.outils.catalogueSQL (' + L.length + ' objets). À passer après 01-hotel-de-vente.sql.\n' +
        'insert into public.hdv_catalogue (objet, categorie, a_qualite, prix_ref, prix_min, prix_max, echangeable, emplacement) values\n' + L.join(',\n') +
        '\non conflict (objet) do update set categorie = excluded.categorie, a_qualite = excluded.a_qualite, prix_ref = excluded.prix_ref,\n' +
        '  prix_min = excluded.prix_min, prix_max = excluded.prix_max, echangeable = excluded.echangeable, emplacement = excluded.emplacement;\n';
    },
    /** Oublie le catalogue gardé en mémoire (après une mise à jour du catalogue). */
    oublierCatalogue: function () { catalogueCache = null; },
    /** Pour les essais seulement. */
    _horloge: horloge
  };

  /** À appeler une fois au lancement, quand le joueur est connecté : reprend tout ce qui attendait (ventes, achats, scores).
      Ne bloque rien et ne « casse » jamais. Réponse : { ok: true, hdv: {...}, scores: {...} }. */
  function demarrer() {
    if (!connecte()) return Promise.resolve(non('non_connecte'));
    return hdv.synchroniser().then(function (h) { return classement.renvoyer().then(function (s) { return oui({ hdv: h, scores: s }); }); });
  }

  var API = { brancher: brancher, demarrer: demarrer, message: message, hdv: hdv, classement: classement, guildes: guildes, colisee: colisee, outils: outils, version: 2 };
  racine.EnLigne = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
