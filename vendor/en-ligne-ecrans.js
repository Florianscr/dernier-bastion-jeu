/* Dernier Bastion : les écrans en ligne. Hôtel de vente (acheter, mettre en vente, mes annonces, à recevoir), classement, guilde.
   Ce fichier ne touche ni au serveur ni à la sauvegarde : il passe toujours par window.EnLigne (en-ligne.js).
   Il ne connaît pas le jeu non plus : le jeu lui donne ses « aides » (nom et image d'un objet, contenu du sac, florins...)
   par EcransEnLigne.brancher({...}). Les aides écrites avec les vraies fonctions du jeu sont dans adaptateur-jeu.js.

   Pour le jeu :
     EcransEnLigne.ouvrir('comptoir')      l'hôtel de vente (2e argument facultatif : 'acheter', 'vendre', 'annonces', 'recevoir')
     EcransEnLigne.ouvrir('classement')    le classement du Bastion
     EcransEnLigne.ouvrir('guilde')        la guilde
     EcransEnLigne.fermer() / EcransEnLigne.ouvert()

   Règles suivies : fenêtre opaque en bois et parchemin ; un vrai <button> pour chaque geste (doigt, souris, manette) ;
   la croix porte .so-x[data-close] (fermée par Rond, Échap et Retour Android comme les autres fenêtres du jeu) ;
   les onglets sont dans .so-tabs avec la classe .on (L1 / R1) ; aucun état ne se lit par la couleur seule.
   Aucun bouton anodin ne contient « vendre », « quitter » ou « retirer de la » (la manette demande un appui long sur ces mots). */
(function (racine) {
  'use strict';
  var aides = {}, M = null, jeton = 0;
  var S = { ecran: 'comptoir', onglet: 'acheter', question: null, msg: '',
    c: { cat: 'obj', emp: '', tri: 'prix', page: 0, annonces: null, lot: null, qte: 1, prix: 0, mes: null, recu: null, attente: 0 },
    k: { arme: 'arme', diff: 'normal', page: 0, data: null, cat: 'vagues', onglet: 'classement' },
    g: { ma: undefined, liste: null, rech: '', page: 0 } };
  var TITRES = { comptoir: 'Hôtel de vente', classement: 'Classement', guilde: 'Guilde' };
  /* 9.28 (D393) : les 8 trophées du grand hall. Seule la meilleure vague a son tableau sur le serveur ; les autres attendent l'accord du créateur (PLAN-CLASSEMENT.md) */
  var TROPHEES = [['vagues', 'Meilleure vague', 'peint/chateau'], ['monstres', 'Monstres vaincus', 'ico/crane'], ['boss', 'Boss battus', 'ico/monstre'], ['donjons', 'Donjons finis', 'peint/porte'], ['or', 'Or récolté', 'peint/florins'], ['recoltes', 'Récoltes', 'ico/panier'], ['duels', 'Duels gagnés', 'ico/epees'], ['guilde', 'Meilleure guilde', 'ico/drapeau']];
  var ONGLETS_K = [['classement', 'Classement'], ['lots', 'Récompenses']];
  /* 9.29 : les lots choisis par le créateur le 30/12, chaque mois et par trophée. Pas encore distribués : la partie serveur n'est pas installée (en-ligne/11-classement-saisons.sql) */
  var LOTS = [['1er', '300 gemmes', 'Un titre pendant un mois, et ton nom sur le socle du trophée, dans le grand hall.'], ['2e', '150 gemmes', ''], ['3e', '75 gemmes', ''], ['Tous', '1 coffre renforcé par mois', 'Pour chaque joueur classé, les trois premiers aussi. Un seul par mois, même avec plusieurs trophées.']];
  var ONGLETS = [['acheter', 'Acheter'], ['vendre', 'Mettre en vente'], ['annonces', 'Mes annonces'], ['recevoir', 'À recevoir']];
  var CATS = [['obj', 'Équipements'], ['res', 'Ressources'], ['pot', 'Potions']];
  var EMPS = [['', 'Tout'], ['hat', 'Chapeaux'], ['cape', 'Capes'], ['boots', 'Bottes'], ['bijou', 'Bijoux']];
  var DIFFS = [['easy', 'Facile'], ['normal', 'Moyen'], ['difficile', 'Difficile'], ['hard', 'Hardcore']];
  var ROLES = { chef: 'Chef', officier: 'Officier', membre: 'Membre' };

  function EL() { return racine.EnLigne; }
  function aide(nom, defaut) { var f = aides[nom]; if (typeof f !== 'function') return defaut; try { var v = f.apply(null, Array.prototype.slice.call(arguments, 2)); return v == null ? defaut : v; } catch (e) { return defaut; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nb(n) { return String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); }
  function flo(n) { return nb(n) + '\u00a0florin' + (Math.round(+n || 0) > 1 ? 's' : ''); }
  function nom(lot) { return aide('nom', lot.objet, lot); }
  function ico(lot) { return aide('icone', '<svg viewBox="0 0 10 10"><rect x="2" y="2" width="6" height="6" fill="#b98a3c"/></svg>', lot); }
  function detail(lot) { return lot.qualite != null ? 'Qualité ' + lot.qualite + '\u00a0%' + (lot.origine === 'f' ? ' · fabriqué' : '') : 'Quantité : ' + nb(lot.quantite || 1); }
  function nomLong(lot) { return nom(lot) + (lot.qualite != null ? ' (' + lot.qualite + '\u00a0%)' : (lot.quantite > 1 ? ' ×' + nb(lot.quantite) : '')); }
  function florins() { return aide('florins', 0); }
  function connecte() { return !!aide('connecte', false); }
  function assistant() { return !!aide('avecAssistant', false); }
  function phrase(r) { return (r && r.message) || (EL() && EL().message ? EL().message(r) : '') || 'Ça n’a pas marché. Réessaie dans un moment.'; }
  function dire(t) { S.msg = t || ''; var m = M && M.querySelector('.en-msg'); if (m) m.textContent = S.msg; }
  function reste(expire) {
    var h = Math.round((new Date(expire).getTime() - Date.now()) / 3600000);
    return !isFinite(h) ? '' : h <= 0 ? 'se termine bientôt' : h < 48 ? 'encore ' + h + '\u00a0h' : 'encore ' + Math.round(h / 24) + '\u00a0jours';
  }
  function bt(texte, attrs, classe) { return '<button type="button" class="en-bt' + (classe ? ' ' + classe : '') + '" ' + (attrs || '') + '>' + texte + '</button>'; }

  /* ---------- la fenêtre ---------- */
  function fenetre() {
    if (M) return M;
    M = document.createElement('div'); M.className = 'modal'; M.id = 'enlM'; M.hidden = true;
    M.innerHTML = '<div class="en" role="dialog" aria-modal="true" aria-labelledby="enlTitre">' +
      '<div class="en-bar"><b class="en-or"></b><span id="enlTitre"></span><button type="button" class="so-x" data-close aria-label="Fermer">&#10005;</button></div>' +
      '<div class="so-tabs" role="tablist"></div><div class="en-corps"></div><div class="en-msg" role="status" aria-live="polite"></div>' +
      '<div class="en-voile" hidden><div class="en-question"></div></div></div>';
    M.addEventListener('click', clic);
    M.addEventListener('input', function (e) {
      var t = e.target;
      if (t.matches('[data-prix]')) { S.c.prix = Math.max(0, Math.floor(+t.value || 0)); majVente(); }
      if (t.matches('[data-rech]')) S.g.rech = t.value;
    });
    M.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('[data-rech]')) { e.preventDefault(); guildeListe(0); } });
    document.body.appendChild(M);
    return M;
  }
  function ouvrir(ecran, onglet) {
    fenetre();
    S.ecran = TITRES[ecran] ? ecran : 'comptoir'; S.question = null; S.msg = '';
    if (S.ecran === 'comptoir') { S.onglet = ONGLETS.some(function (o) { return o[0] === onglet; }) ? onglet : 'acheter'; S.c.recu = null; S.c.attente = 0; }
    if (S.ecran === 'classement') { var d = aide('difficulte', 'normal'); S.k.diff = DIFFS.some(function (x) { return x[0] === d; }) ? d : 'normal'; if (S.k.diff === 'hard' && !aide('hardcoreOuvert', false)) S.k.diff = 'normal'; S.k.page = 0; }
    aide('avantOuvrir', null);
    M.hidden = false;
    charger(); rendu();
    if (S.ecran === 'comptoir' && connecte() && !assistant()) synchro(true);
  }
  function fermer() { if (M) M.hidden = true; jeton++; }
  function ouvert() { return !!M && !M.hidden; }

  /* ---------- ce que chaque écran va chercher ---------- */
  function charger() {
    if (S.ecran === 'classement') return classementLire();
    if (!connecte() || assistant()) return;
    if (S.ecran === 'guilde') return guildeLire();
    if (S.onglet === 'acheter') return chercher();
    if (S.onglet === 'annonces') return mesAnnonces();
    if (S.onglet === 'vendre') return EL().hdv.catalogue().then(function () { if (S.onglet === 'vendre') rendu(); });
    /* ce qui vient d'arriver (à l'ouverture, ou après un achat) reste affiché : on ne redemande que s'il n'y a rien à montrer */
    if (S.onglet === 'recevoir') return S.c.recu && S.c.recu.ok !== false ? null : synchro(false);
  }
  function chercher() {
    var j = ++jeton; S.c.annonces = null; rendu();
    return EL().hdv.chercher({ categorie: S.c.cat, tri: S.c.tri, page: S.c.page, emplacement: S.c.cat === 'obj' ? S.c.emp : '' }).then(function (r) {
      if (j !== jeton) return;
      S.c.annonces = r.ok ? r.annonces : []; if (!r.ok) dire(phrase(r)); rendu();
    });
  }
  function mesAnnonces() {
    var j = ++jeton; S.c.mes = null; rendu();
    return EL().hdv.mesAnnonces().then(function (r) { if (j !== jeton) return; S.c.mes = r.ok ? r.annonces : []; if (!r.ok) dire(phrase(r)); rendu(); });
  }
  function synchro(discret) {
    if (!discret) { S.c.recu = null; rendu(); }
    return EL().hdv.synchroniser().then(function (r) {
      if (!ouvert() || S.ecran !== 'comptoir') return;
      if (r.ok) {
        var n = r.achats.length + r.ventes.length + r.retours.length;
        if (!discret || n || (r.autres || []).length) { S.c.recu = r; S.c.attente = discret ? n : 0; }
        if (n) aide('apresChangement', null);
      } else if (!discret) { S.c.recu = { ok: false, message: phrase(r) }; }
      rendu();
    });
  }
  function classementLire() {
    var j = ++jeton; S.k.data = null; rendu();
    return EL().classement.lire(EL().classement.tableau(S.k.arme, S.k.diff), S.k.page).then(function (r) {
      if (j !== jeton) return; S.k.data = r.ok ? r : { haut: [], total: 0, moi: null, erreur: phrase(r) }; rendu();
    });
  }
  function guildeLire() {
    var j = ++jeton; S.g.ma = undefined; rendu();
    return EL().guildes.maGuilde().then(function (r) {
      if (j !== jeton) return;
      if (!r.ok) { S.g.ma = null; S.g.liste = []; dire(phrase(r)); rendu(); return; }
      S.g.ma = r.guilde; rendu();
      if (!r.guilde) return guildeListe(0);
    });
  }
  function guildeListe(page) {
    var j = ++jeton; S.g.page = page || 0; S.g.liste = null; rendu();
    return EL().guildes.lister(S.g.rech, S.g.page).then(function (r) { if (j !== jeton) return; S.g.liste = r.ok ? r.guildes : []; if (!r.ok) dire(phrase(r)); rendu(); });
  }

  /* ---------- le dessin ---------- */
  function rendu() {
    if (!M) return;
    M.querySelector('#enlTitre').textContent = TITRES[S.ecran];
    M.querySelector('.en-or').textContent = S.ecran === 'comptoir' ? 'Tu as ' + flo(florins()) : '';
    var tabs = M.querySelector('.so-tabs'), corps = M.querySelector('.en-corps'), voile = M.querySelector('.en-voile'), q = !!S.question;
    var porte = S.ecran !== 'classement' ? barriere() : '';
    var clas = S.ecran === 'classement'; tabs.hidden = q || (S.ecran !== 'comptoir' && !clas) || !!porte;
    tabs.innerHTML = (clas ? ONGLETS_K : ONGLETS).map(function (o) {
      var on = o[0] === (clas ? S.k.onglet : S.onglet), plus = o[0] === 'recevoir' && S.c.attente ? '<small>' + S.c.attente + '</small>' : '';
      return '<button type="button" role="tab" class="so-tab' + (on ? ' on' : '') + '" aria-selected="' + on + '" data-onglet="' + o[0] + '">' + o[1] + plus + '</button>';
    }).join('');
    corps.hidden = q; voile.hidden = !q;
    M.querySelector('.en-msg').hidden = q; M.querySelector('.en-msg').textContent = S.msg;
    if (q) { voile.querySelector('.en-question').innerHTML = S.question.html + '<div class="en-rang">' + S.question.boutons.map(function (b, i) { return bt(esc(b.t), 'data-q="' + i + '"', b.alt ? 'alt' : ''); }).join('') + '</div>'; aide('apresRendu', null, voile); return; }
    corps.innerHTML = porte || (S.ecran === 'classement' ? htmlClassement() : S.ecran === 'guilde' ? htmlGuilde() :
      S.onglet === 'acheter' ? htmlAcheter() : S.onglet === 'vendre' ? htmlVendre() : S.onglet === 'annonces' ? htmlAnnonces() : htmlRecevoir());
    aide('apresRendu', null, corps);
    /* retour d'une fiche ou d'une question : la liste revient au même endroit */
    if (S.defile) { Array.prototype.forEach.call(corps.querySelectorAll('.en-defile'), function (z, i) { if (S.defile[i]) z.scrollTop = S.defile[i]; }); }
  }
  /* sans compte, ou avec l'assistant : une explication à la place de l'écran */
  function barriere() {
    if (!connecte()) return '<div class="en-col"><div class="en-vide">' + esc(phrase({ pourquoi: 'non_connecte' })) + '</div><div class="en-rang">' + (aides.seConnecter ? bt('Me connecter', 'data-connexion') : '') + bt('Fermer', 'data-close', 'alt') + '</div></div>';
    if (assistant()) return '<div class="en-col"><div class="en-vide">' + esc(S.ecran === 'guilde' ? 'Avec l’assistant, ce personnage joue à part : il n’a pas de guilde.' : phrase({ pourquoi: 'assistant' })) + '</div><div class="en-rang">' + bt('Fermer', 'data-close', 'alt') + '</div></div>';
    return '';
  }
  function ligneAnnonce(a, droite, voir) {
    var u = a.quantite > 1 && a.qualite == null ? '<small>' + flo(Math.ceil(a.prix / a.quantite)) + ' pièce</small>' : '';
    var d1 = voir == null ? '' : '<button type="button" class="en-voir" data-fiche="' + voir + '" aria-label="Voir ce que fait ' + esc(nomLong(a)) + '">', d2 = voir == null ? '' : '</button>';
    return '<div class="en-ligne' + (a.a_moi ? ' moi' : '') + '">' + d1 + '<div class="en-ico">' + ico(a) + '</div><div class="en-txt"><b>' + esc(nom(a)) + (a.quantite > 1 && a.qualite == null ? ' ×' + nb(a.quantite) : '') + '</b><small>' +
      esc((a.qualite != null ? 'Qualité ' + a.qualite + '\u00a0%' + (a.origine === 'f' ? ' · fabriqué' : '') : 'Lot de ' + nb(a.quantite || 1)) + (a.vendeur ? ' · vendu par ' + a.vendeur : '') + (a.expire && !a.vendeur ? ' · ' + reste(a.expire) : '')) +
      '</small></div>' + d2 + '<div class="en-prix">' + flo(a.prix) + u + '</div>' + droite + '</div>';
  }
  function choix(liste, actuel, attr) { return liste.map(function (o) { return bt(esc(o[1]), attr + '="' + o[0] + '" aria-pressed="' + (o[0] === actuel) + '"', o[0] === actuel ? 'on' : 'alt'); }).join(''); }

  function htmlAcheter() {
    var L = S.c.annonces, d;
    if (L == null) d = '<div class="en-vide">Je regarde les annonces…</div>';
    else if (!L.length) d = '<div class="en-vide">' + (S.c.page ? 'Plus d’annonces.' : 'Aucune annonce ici pour le moment.') + '</div>';
    else d = L.map(function (a, i) { return ligneAnnonce(a, a.a_moi ? '<b class="en-petit">Ton annonce</b>' : bt('Acheter', 'data-acheter="' + i + '"'), i); }).join('');
    var sous = S.c.cat === 'obj' ? '<div class="en-rang en-sous">' + choix(EMPS, S.c.emp, 'data-emp') + '</div>' : '';
    var pages = (S.c.page || (L && L.length >= 50)) ? '<div class="en-rang">' + (S.c.page ? bt('Page d’avant', 'data-page="-1"', 'alt') : '') + (L && L.length >= 50 ? bt('Page suivante', 'data-page="1"', 'alt') : '') + '</div>' : '';
    return '<div class="en-col etroit"><div class="en-defile"><p class="en-titre">Je cherche</p><div class="en-rang">' + choix(CATS, S.c.cat, 'data-cat') + '</div>' +
      '<div class="en-rang" style="margin-top:8px">' + bt(S.c.tri === 'qualite' ? 'Classé par qualité' : 'Classé par prix', 'data-tri="' + (S.c.tri === 'qualite' ? 'prix' : 'qualite') + '" aria-label="' + (S.c.tri === 'qualite' ? 'Classé par qualité. Toucher pour classer par prix' : 'Classé par prix. Toucher pour classer par qualité') + '"', 'alt') + '</div></div></div>' +
      '<div class="en-col">' + sous + '<div class="en-defile">' + d + '</div>' + pages + '</div>';
  }

  function sac() { var L = aide('sac', []); return (Array.isArray(L) ? L : []).filter(function (l) { return l && EL().hdv.vendable(l.objet); }); }
  function memeLot(a, b) { return !!a && !!b && a.objet === b.objet && a.categorie === b.categorie && a.qualite === b.qualite && a.origine === b.origine; }
  function htmlVendre() {
    var L = sac(), at = EL().hdv.enAttente(), lot = S.c.lot && L.filter(function (l) { return memeLot(l, S.c.lot); })[0];
    if (S.c.lot && !lot) S.c.lot = null;
    var g = L.length ? '<div class="en-grille">' + L.map(function (l, i) {
      var on = memeLot(l, lot);
      return '<button type="button" class="en-case' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-lot="' + i + '" aria-label="' + esc(nomLong(l)) + (on ? ', choisi' : '') + '">' + ico(l) + '<em>' + (l.qualite != null ? l.qualite + '\u00a0%' : '×' + nb(l.quantite)) + '</em></button>';
    }).join('') + '</div>' : '<div class="en-vide">Rien à vendre dans ton sac. Ce que tu portes ne se vend pas.</div>';
    var f, pied = '';
    if (at) f = '<div class="en-info"><b>' + esc(nomLong(at.lot)) + '</b> attend la réponse du serveur (' + flo(at.prix) + '). Ton objet n’est pas perdu.</div><div class="en-rang">' + bt('Réessayer maintenant', 'data-resync') + '</div>';
    else if (!lot) f = '<div class="en-info">Touche un objet de ton sac. Tu choisis ton prix : je te donne seulement un prix conseillé.</div>';
    else {
      var pile = lot.qualite == null, qte = pile ? Math.max(1, Math.min(S.c.qte, lot.quantite, 999)) : 1; S.c.qte = qte;
      var cons = EL().hdv.prixConseille(lot.objet, lot.qualite, qte), b = EL().hdv.bornes(lot.objet, qte) || { min: 1, max: 2000000000 };
      if (!S.c.prix) S.c.prix = cons || b.min;
      f = '<div class="en-fiche"><div class="en-tete"><div class="en-ico">' + ico(lot) + '</div><div><b>' + esc(nom(lot)) + '</b><div class="en-petit">' + esc(lot.qualite != null ? detail(lot) : 'Tu en as ' + nb(lot.quantite)) + '</div></div></div>' +
        (pile && lot.quantite > 1 ? '<div class="en-prixrang"><span class="en-petit en-lib">Combien ?</span>' + bt('−', 'data-qte="-1" aria-label="Un de moins"', 'alt') + '<b class="en-champ" style="display:flex;align-items:center;justify-content:center">' + nb(qte) + '</b>' + bt('+', 'data-qte="1" aria-label="Un de plus"', 'alt') + bt('Tout', 'data-qte="tout"', 'alt') + '</div>' : '') +
        '<div class="en-prixrang"><span class="en-petit en-lib">Ton prix' + (qte > 1 ? '<br>pour les ' + nb(qte) : '<br>en florins') + '</span>' + bt('−10\u00a0%', 'data-pas="-1" aria-label="Baisser le prix de dix pour cent"', 'alt') +
        '<input class="en-champ" data-prix type="number" inputmode="numeric" min="' + b.min + '" max="' + b.max + '" value="' + S.c.prix + '" aria-label="Ton prix en florins">' + bt('+10\u00a0%', 'data-pas="1" aria-label="Monter le prix de dix pour cent"', 'alt') + '</div>' +
        '<div class="en-petit" data-conseil></div>' +
        (cons ? '<div class="en-rang">' + bt('Prix conseillé : ' + flo(cons), 'data-conseille aria-label="Mettre le prix conseillé : ' + flo(cons) + '"', 'alt') + '</div>' : '') + '</div>';
      pied = '<div class="en-rang">' + bt('Mettre en vente', 'data-envente') + '</div>';
    }
    return '<div class="en-col"><p class="en-titre">Ton sac</p><div class="en-defile">' + g + '</div></div><div class="en-col"><div class="en-defile">' + f + '</div>' + pied + '</div>';
  }
  /* sous le prix : le prix conseillé, les limites, et ce qui ne va pas, sans redessiner le champ (le joueur est en train d'écrire) */
  function majVente() {
    var z = M && M.querySelector('[data-conseil]'), lot = S.c.lot; if (!z || !lot) return;
    var b = EL().hdv.bornes(lot.objet, S.c.qte) || { min: 1, max: 2000000000 };
    var bon = S.c.prix >= b.min && S.c.prix <= b.max, b2 = M.querySelector('[data-envente]');
    z.textContent = bon ? '' : 'Attention : le prix doit être entre ' + nb(b.min) + ' et ' + flo(b.max) + '.';
    if (b2) { b2.disabled = !bon; b2.textContent = bon ? 'Mettre en vente pour ' + flo(S.c.prix) : 'Prix à corriger'; }
  }
  function htmlAnnonces() {
    var L = S.c.mes, at = EL().hdv.enAttente();
    var d = L == null ? '<div class="en-vide">Je regarde tes annonces…</div>' :
      (at ? '<div class="en-info"><b>' + esc(nomLong(at.lot)) + '</b> attend la réponse du serveur.</div>' : '') +
      (L.length ? L.map(function (a, i) { return ligneAnnonce(a, bt('Reprendre', 'data-reprendre="' + i + '" aria-label="Reprendre ' + esc(nomLong(a)) + '"', 'alt')); }).join('') : (at ? '' : '<div class="en-vide">Tu n’as rien en vente.</div>'));
    return '<div class="en-col"><div class="en-defile">' + d + '</div><div class="en-info">Une annonce qui ne trouve pas d’acheteur te rend ton objet à la fin. Rien n’est perdu.</div></div>';
  }
  function htmlRecevoir() {
    var r = S.c.recu, d;
    if (r == null) d = '<div class="en-vide">Je regarde ce qui t’attend…</div>';
    else if (r.ok === false) d = '<div class="en-vide">' + esc(r.message) + '</div>';
    else {
      var L = [];
      r.achats.forEach(function (a) { L.push(ligneRecu(a, 'Acheté : dans ton sac', '−' + flo(a.prix))); });
      r.ventes.forEach(function (a) { L.push(ligneRecu(a, 'Vendu', '+' + flo(a.prix))); });
      r.retours.forEach(function (a) { L.push(ligneRecu(a, 'Pas vendu : rendu dans ton sac', '')); });
      (r.autres || []).forEach(function (a) { L.push('<div class="en-info">' + nb(a.nombre) + ' chose' + (a.nombre > 1 ? 's attendent' : ' attend') + ' ' + esc(aide('nomPerso', 'un autre de tes personnages', a.perso)) + '. Ouvre l’hôtel de vente avec ce personnage pour ' + (a.nombre > 1 ? 'les' : 'la') + ' recevoir.</div>'); });
      d = L.length ? '<p class="en-titre">Tu viens de recevoir</p>' + L.join('') : '<div class="en-vide">Rien à recevoir pour le moment.</div>';
    }
    return '<div class="en-col"><div class="en-defile">' + d + '</div><div class="en-rang">' + bt('Regarder encore', 'data-resync', 'alt') + '</div></div>';
  }
  function ligneRecu(a, quoi, prix) {
    return '<div class="en-ligne"><div class="en-ico">' + ico(a) + '</div><div class="en-txt"><b>' + esc(nomLong(a)) + '</b><small>' + esc(quoi) + '</small></div><div class="en-prix">' + prix + '</div></div>';
  }

  function podium(L) {
    return '<div class="en-podium">' + [1, 0, 2].map(function (i) { var x = L[i]; return '<div class="en-marche m' + (i + 1) + (x && x.a_moi ? ' moi' : '') + '"><b>' + (i ? (i + 1) + 'e' : '1er') + '</b><span>' + (x ? esc(x.pseudo || 'Voyageur') + (x.a_moi ? ' (toi)' : '') : 'Place libre') + '</span><small>' + (x ? 'Vague ' + nb(x.score) : 'À prendre !') + '</small></div>'; }).join('') + '</div>';
  }
  function htmlClassement() {
    if (S.k.onglet === 'lots') return '<div class="en-col"><div class="en-defile"><div class="en-bientot"><b>Bientôt</b><span>Ces lots ne sont pas encore distribués. La date de la première saison sera annoncée ici.</span></div>' +
      LOTS.map(function (l) { return '<div class="en-ligne en-lot"><div class="en-rg">' + l[0] + '</div><div class="en-ico"><img src="art/ui/' + (l[0] === 'Tous' ? 'peint/coffre' : 'ico_gemme') + '.webp" alt=""></div><div class="en-txt"><b>' + l[1] + '</b>' + (l[2] ? '<small>' + l[2] + '</small>' : '') + '</div></div>'; }).join('') +
      '<div class="en-info">Une saison durera un mois. Les gemmes et le titre se gagnent pour chaque trophée ouvert. Les parties avec l’assistant ou à plusieurs ne compteront pas.</div></div></div>';
    var cote = '<div class="en-col etroit"><div class="en-defile en-cats">' + TROPHEES.map(function (t) { var on = t[0] === S.k.cat; return '<button type="button" class="en-cat' + (on ? ' on' : '') + '" data-kcat="' + t[0] + '" aria-pressed="' + on + '"><img src="art/ui/' + t[2] + '.webp" alt=""><span>' + t[1] + '</span></button>'; }).join('') + '</div></div>';
    if (S.k.cat !== 'vagues') return cote + '<div class="en-col"><div class="en-vide">Bientôt : ce trophée attend son premier nom.</div></div>';
    var D = S.k.data, hc = !!aide('hardcoreOuvert', false), diffs = DIFFS.filter(function (d) { return d[0] !== 'hard' || hc; }), d;
    if (D == null) d = '<div class="en-vide">Je lis le classement…</div>';
    else if (D.erreur) d = '<div class="en-vide">' + esc(D.erreur) + '</div>';
    else if (!D.haut.length) d = '<div class="en-vide">' + (S.k.page ? 'Fin du classement.' : 'Personne ici pour le moment. La première place est à prendre !') + '</div>';
    else d = (S.k.page ? '' : podium(D.haut)) + D.haut.slice(S.k.page ? 0 : 3).map(function (x) {
      return '<div class="en-ligne' + (x.a_moi ? ' moi' : '') + '"><div class="en-rg">' + nb(x.rang) + '</div><div class="en-txt"><b>' + esc(x.pseudo || 'Voyageur') + (x.a_moi ? ' (toi)' : '') + '</b></div><div class="en-prix">Vague ' + nb(x.score) + '</div></div>';
    }).join('');
    var moi = D && !D.erreur ? (D.moi ? 'Ta place : ' + nb(D.moi.rang) + (D.moi.rang === 1 ? 're' : 'e') + ' sur ' + nb(D.total) + ', vague ' + nb(D.moi.score) + '.' : 'Tu n’as pas encore de score dans ce tableau.') : '';
    var pages = D && (S.k.page || D.haut.length >= 50) ? '<div class="en-rang">' + (S.k.page ? bt('Page d’avant', 'data-kpage="-1"', 'alt') : '') + (D.haut.length >= 50 ? bt('Page suivante', 'data-kpage="1"', 'alt') : '') + '</div>' : '';
    return cote + '<div class="en-col"><div class="en-rang en-choix">' + choix([['arme', 'À l’arme'], ['epee', 'Corps à corps']], S.k.arme, 'data-karme') + '<i></i>' + choix(diffs, S.k.diff, 'data-kdiff') + '</div>' + (moi ? '<div class="en-info">' + esc(moi) + ' Seul et sans assistant : les autres parties ne comptent pas.</div>' : '') + '<div class="en-defile">' + d + '</div>' + pages + '</div>';
  }

  function htmlGuilde() {
    var g = S.g.ma;
    if (g === undefined) return '<div class="en-col"><div class="en-vide">Je regarde ta guilde…</div></div>';
    if (!g) {
      var L = S.g.liste, d = L == null ? '<div class="en-vide">Je cherche les guildes…</div>' : !L.length ? '<div class="en-vide">' + (S.g.rech || S.g.page ? 'Aucune guilde trouvée.' : 'Aucune guilde pour le moment. Crée la première !') + '</div>' :
        L.map(function (x, i) {
          var plein = x.membres >= x.places, peut = x.ouverte && !plein;
          return '<div class="en-ligne"><div class="en-txt"><b>' + esc(x.nom) + '</b><small>' + nb(x.membres) + ' / ' + nb(x.places) + ' membres · ' + (plein ? 'Pleine' : x.ouverte ? 'Ouverte' : 'Fermée') + (x.annonce ? ' · ' + esc(x.annonce) : '') + '</small></div>' +
            (peut ? bt('Rejoindre', 'data-grej="' + i + '"') : '') + bt('Signaler', 'data-gsig="' + i + '" aria-label="Signaler la guilde ' + esc(x.nom) + '"', 'alt') + '</div>';
        }).join('');
      var pages = L && (S.g.page || L.length >= 30) ? '<div class="en-rang">' + (S.g.page ? bt('Page d’avant', 'data-gpage="-1"', 'alt') : '') + (L.length >= 30 ? bt('Page suivante', 'data-gpage="1"', 'alt') : '') + '</div>' : '';
      return '<div class="en-col etroit"><div class="en-defile"><p class="en-titre">Trouver</p><input class="en-champ" data-rech maxlength="20" placeholder="Nom de guilde" aria-label="Nom de la guilde cherchée" value="' + esc(S.g.rech) + '">' +
        '<div class="en-rang" style="margin-top:6px">' + bt('Chercher', 'data-gcherche', 'alt') + '</div><p class="en-titre" style="margin-top:10px">Ou bien</p><div class="en-rang">' + bt('Créer ma guilde', 'data-gcreer') + '</div></div></div>' +
        '<div class="en-col"><div class="en-defile">' + d + '</div>' + pages + '</div>';
    }
    var chef = g.mon_role === 'chef', n = (g.membres || []).length;
    var m = (g.membres || []).map(function (x, i) {
      var gerable = !x.a_moi && (chef || (g.mon_role === 'officier' && x.role === 'membre'));
      return '<div class="en-ligne' + (x.a_moi ? ' moi' : '') + '"><div class="en-txt"><b>' + esc(x.pseudo || 'Voyageur') + (x.a_moi ? ' (toi)' : '') + '</b><small>' + (ROLES[x.role] || 'Membre') + '</small></div>' + (gerable ? bt('Gérer', 'data-gmembre="' + i + '" aria-label="Gérer ' + esc(x.pseudo) + '"', 'alt') : '') + '</div>';
    }).join('');
    return '<div class="en-col etroit"><div class="en-defile"><p class="en-titre">' + esc(g.nom) + '</p><p class="en-petit">Ton rôle : ' + (ROLES[g.mon_role] || 'Membre') + '<br>' + nb(n) + ' / ' + nb(g.places) + ' membres<br>' + (g.ouverte ? 'Ouverte aux nouveaux' : 'Fermée aux nouveaux') + '</p>' +
      '<div class="en-info">' + (g.annonce ? esc(g.annonce) : 'Pas de mot d’accueil.') + '</div><div class="en-rang" style="margin-top:6px">' +
      bt('Gérer la guilde', 'data-gmenu', 'alt') + '</div></div></div>' +
      '<div class="en-col"><p class="en-titre">Les membres</p><div class="en-defile">' + m + '</div></div>';
  }

  /* ---------- les questions (toujours un « oui » clair et un « non ») ---------- */
  function question(html, boutons) {
    if (!S.question && M) S.defile = Array.prototype.map.call(M.querySelectorAll('.en-corps .en-defile'), function (z) { return z.scrollTop; });
    S.question = { html: html, boutons: boutons }; rendu(); var b = M.querySelector('.en-question .en-bt'); aide('apresQuestion', null, b); }
  function finQuestion() { S.question = null; rendu(); }
  function reponse(p, bien, suite) {
    return p.then(function (r) { S.question = null; if (r.ok) { dire(bien); aide('apresChangement', null); } else dire(phrase(r)); if (suite) suite(r); else rendu(); return r; });
  }
  function occupe(texte) { S.question = { html: '<p>' + esc(texte) + '</p>', boutons: [] }; rendu(); }

  function demanderAchat(a) {
    var f = florins(), tete = '<div class="en-tete" style="display:flex;gap:10px;align-items:center"><div class="en-ico" style="width:56px;height:56px;flex:none;background:#1b1410;border-radius:8px;overflow:hidden">' + ico(a) + '</div><p><b>' + esc(nomLong(a)) + '</b><br>' + esc(detail(a)) + '</p></div>';
    if (f < a.prix) return question(tete + '<p>Prix : <b>' + flo(a.prix) + '</b>. Tu as ' + flo(f) + ' : il t’en manque ' + nb(a.prix - f) + '.</p>', [{ t: 'Fermer', alt: 1, f: finQuestion }]);
    question(tete + '<p>Prix : <b>' + flo(a.prix) + '</b>.<br>Tu as ' + flo(f) + ' : il t’en restera ' + nb(f - a.prix) + '.</p>', [
      { t: 'Acheter', f: function () { occupe('Achat en cours…'); reponse(EL().hdv.acheter(a), nomLong(a) + ' est dans ton sac.', function (r) { if (r.ok && r.synchro && r.synchro.ok) S.c.recu = r.synchro; chercher(); }); } },
      { t: 'Annuler', alt: 1, f: finQuestion }]);
  }
  /* la fiche d'une annonce : ce que fait l'objet à cette qualité (le jeu donne le texte), puis retour à la liste au même endroit */
  function fiche(a) {
    var corpsF = aide('fiche', '', a), B = [];
    if (!a.a_moi) B.push({ t: 'Acheter : ' + flo(a.prix), f: function () { S.question = null; demanderAchat(a); } });
    B.push({ t: 'Retour à la liste', alt: 1, f: finQuestion });
    question('<div style="display:flex;gap:10px;align-items:flex-start"><div class="en-ico" style="width:56px;height:56px;flex:none;background:#1b1410;border-radius:8px;overflow:hidden">' + ico(a) + '</div><div style="min-width:0"><p><b>' + esc(nom(a)) + '</b></p>' +
      '<p class="en-petit">' + esc(detail(a)) + (a.vendeur ? ' · vendu par ' + esc(a.vendeur) : '') + '</p></div></div><div class="en-fichetxt">' + (corpsF || '<p class="en-petit">Pas d’autre détail pour cet objet.</p>') + '</div>', B);
  }
  function mettreEnVente() {
    var lot = S.c.lot; if (!lot) return;
    var envoi = { objet: lot.objet, categorie: lot.categorie, qualite: lot.qualite, origine: lot.origine, quantite: lot.qualite != null ? 1 : S.c.qte }, prix = S.c.prix;
    question('<p>Mettre en vente <b>' + esc(nomLong(envoi)) + '</b> pour <b>' + flo(prix) + '</b> ?</p><p class="en-petit">L’objet quitte ton sac. S’il ne trouve pas d’acheteur, il te revient.</p>', [
      { t: 'Oui, en vente', f: function () {
        occupe('Envoi de l’annonce…');
        reponse(EL().hdv.vendre(envoi, prix), 'C’est en vente : ' + nomLong(envoi) + ' pour ' + flo(prix) + '.', function (r) {
          if (r.ok || r.pourquoi === 'horsligne') { S.c.lot = null; S.c.prix = 0; S.c.qte = 1; }
          rendu(); majVente();
        });
      } },
      { t: 'Annuler', alt: 1, f: function () { finQuestion(); majVente(); } }]);
  }
  function reprendre(a) {
    question('<p>Reprendre <b>' + esc(nomLong(a)) + '</b> ? L’annonce s’arrête et l’objet revient dans ton sac.</p>', [
      { t: 'Oui, reprendre', f: function () { occupe('Un instant…'); reponse(EL().hdv.retirer(a.id), nomLong(a) + ' est revenu dans ton sac.', function () { mesAnnonces(); }); } },
      { t: 'Annuler', alt: 1, f: finQuestion }]);
  }
  function creerGuilde() {
    question('<p><b>Créer ma guilde</b></p><input class="en-champ" data-gnom maxlength="20" placeholder="Nom : 3 à 20 lettres" aria-label="Nom de la guilde"><p class="en-petit">Le nom est vu par tous les joueurs : il doit rester correct.</p>', [
      { t: 'Créer', f: function () { var v = (M.querySelector('[data-gnom]') || {}).value || ''; occupe('Création…'); reponse(EL().guildes.creer(v), 'Ta guilde est créée.', function () { guildeLire(); }); } },
      { t: 'Annuler', alt: 1, f: finQuestion }]);
  }
  function signalerGuilde(g) {
    var R = aide('raisons', [['pseudo', 'Nom choquant'], ['insultes', 'Insultes ou harcèlement'], ['autre', 'Autre chose']]);
    question('<p>Signaler la guilde <b>' + esc(g.nom) + '</b> : pourquoi ?</p>', R.map(function (x) {
      return { t: x[1], alt: 1, f: function () { occupe('Envoi…'); reponse(EL().guildes.signaler(g, x[0], ''), 'Merci : le signalement est parti. Il sera relu par l’équipe.'); } };
    }).concat([{ t: 'Annuler', alt: 1, f: finQuestion }]));
  }
  function gererMembre(x) {
    var chef = S.g.ma.mon_role === 'chef', B = [];
    function act(t, p, bien) { return { t: t, alt: 1, f: function () { occupe('Un instant…'); reponse(p(), bien, function () { guildeLire(); }); } }; }
    if (chef && x.role === 'membre') B.push(act('Nommer officier', function () { return EL().guildes.changerRole(x.membre, 'officier'); }, x.pseudo + ' est officier.'));
    if (chef && x.role === 'officier') B.push(act('Remettre simple membre', function () { return EL().guildes.changerRole(x.membre, 'membre'); }, x.pseudo + ' est de nouveau simple membre.'));
    if (chef) B.push({ t: 'Lui donner la guilde', alt: 1, f: function () {
      question('<p>Donner la guilde à <b>' + esc(x.pseudo) + '</b> ? Il devient chef, tu deviens officier.</p>', [act('Oui, la donner', function () { return EL().guildes.changerRole(x.membre, 'chef'); }, x.pseudo + ' est le nouveau chef.'), { t: 'Annuler', alt: 1, f: finQuestion }]);
    } });
    B.push({ t: 'Exclure', alt: 1, f: function () {
      question('<p>Exclure <b>' + esc(x.pseudo) + '</b> de la guilde ? Il ne pourra pas revenir tout de suite.</p>', [act('Oui, exclure', function () { return EL().guildes.exclure(x.membre); }, x.pseudo + ' n’est plus dans la guilde.'), { t: 'Annuler', alt: 1, f: finQuestion }]);
    } });
    B.push({ t: 'Annuler', alt: 1, f: finQuestion });
    question('<p><b>' + esc(x.pseudo) + '</b> · ' + (ROLES[x.role] || 'Membre') + '</p>', B);
  }

  /* ---------- les gestes ---------- */
  function clic(e) {
    var t = e.target.closest('button,[data-close]'); if (!t || !M.contains(t)) { return; }
    function a(n) { return t.getAttribute(n); }
    function a_(n) { return t.hasAttribute(n); }
    /* la croix : une question ouverte se referme d'abord (Rond, Échap, Retour Android passent aussi par ici) */
    if (a_('data-close')) { e.stopPropagation(); if (S.question && S.question.boutons.length) { finQuestion(); majVente(); } else if (!S.question) fermer(); return; }
    if (a_('data-q')) { var b = S.question && S.question.boutons[+a('data-q')]; if (b) b.f(); return; }
    if (a_('data-connexion')) { fermer(); aide('seConnecter', null); return; }
    if (a_('data-fiche')) { var af = (S.c.annonces || [])[+a('data-fiche')]; if (af) fiche(af); return; }
    dire(''); S.defile = null;
    if (a_('data-emp')) { S.c.emp = a('data-emp'); S.c.page = 0; chercher(); return; }
    if (a_('data-kcat')) { S.k.cat = a('data-kcat'); S.k.page = 0; if (S.k.cat === 'vagues') classementLire(); else rendu(); return; }
    if (a_('data-onglet') && S.ecran === 'classement') { S.k.onglet = a('data-onglet'); rendu(); return; }
    if (a_('data-onglet')) { S.onglet = a('data-onglet'); if (S.onglet === 'recevoir') S.c.attente = 0; charger(); rendu(); majVente(); return; }
    if (a_('data-cat')) { S.c.cat = a('data-cat'); S.c.emp = ''; S.c.page = 0; chercher(); return; }
    if (a_('data-tri')) { S.c.tri = a('data-tri'); S.c.page = 0; chercher(); return; }
    if (a_('data-page')) { S.c.page = Math.max(0, S.c.page + (+a('data-page'))); chercher(); return; }
    if (a_('data-acheter')) { var an = (S.c.annonces || [])[+a('data-acheter')]; if (an) demanderAchat(an); return; }
    if (a_('data-lot')) { var l = sac()[+a('data-lot')]; if (l) { S.c.lot = l; S.c.qte = 1; S.c.prix = 0; rendu(); majVente(); } return; }
    if (a_('data-qte')) { var q = a('data-qte'), max = Math.min(999, (S.c.lot || {}).quantite || 1); S.c.qte = q === 'tout' ? max : Math.max(1, Math.min(max, S.c.qte + (+q))); S.c.prix = 0; rendu(); majVente(); return; }
    if (a_('data-pas')) { var p = S.c.prix || 1, d = Math.max(1, Math.round(p * 0.1)); S.c.prix = Math.max(1, p + (+a('data-pas')) * d); var ch = M.querySelector('[data-prix]'); if (ch) ch.value = S.c.prix; majVente(); return; }
    if (a_('data-conseille')) { S.c.prix = EL().hdv.prixConseille(S.c.lot.objet, S.c.lot.qualite, S.c.qte); var c2 = M.querySelector('[data-prix]'); if (c2) c2.value = S.c.prix; majVente(); return; }
    if (a_('data-envente')) { mettreEnVente(); return; }
    if (a_('data-reprendre')) { var m = (S.c.mes || [])[+a('data-reprendre')]; if (m) reprendre(m); return; }
    if (a_('data-resync')) { synchro(false); return; }
    if (a_('data-karme')) { S.k.arme = a('data-karme'); S.k.page = 0; classementLire(); return; }
    if (a_('data-kdiff')) { S.k.diff = a('data-kdiff'); S.k.page = 0; classementLire(); return; }
    if (a_('data-kpage')) { S.k.page = Math.max(0, S.k.page + (+a('data-kpage'))); classementLire(); return; }
    if (a_('data-gcherche')) { guildeListe(0); return; }
    if (a_('data-gpage')) { guildeListe(Math.max(0, S.g.page + (+a('data-gpage')))); return; }
    if (a_('data-gcreer')) { creerGuilde(); return; }
    if (a_('data-grej')) { var g = (S.g.liste || [])[+a('data-grej')]; if (g) question('<p>Rejoindre la guilde <b>' + esc(g.nom) + '</b> ?</p>', [{ t: 'Rejoindre', f: function () { occupe('Un instant…'); reponse(EL().guildes.rejoindre(g.id), 'Bienvenue dans ' + g.nom + ' !', function () { guildeLire(); }); } }, { t: 'Annuler', alt: 1, f: finQuestion }]); return; }
    if (a_('data-gsig')) { var gs = (S.g.liste || [])[+a('data-gsig')]; if (gs) signalerGuilde(gs); return; }
    if (a_('data-gsigma')) { signalerGuilde(S.g.ma); return; }
    if (a_('data-gmembre')) { var x = (S.g.ma.membres || [])[+a('data-gmembre')]; if (x) gererMembre(x); return; }
    if (a_('data-gmenu')) {
      var ch = S.g.ma.mon_role === 'chef', Bm = [];
      function vers(attr) { return function () { finQuestion(); var b2 = document.createElement('button'); b2.setAttribute(attr, ''); M.querySelector('.en-corps').appendChild(b2); b2.click(); b2.remove(); }; }
      if (ch) { Bm.push({ t: 'Changer le mot d’accueil', alt: 1, f: vers('data-gmot') }); Bm.push({ t: S.g.ma.ouverte ? 'Fermer aux nouveaux' : 'Ouvrir aux nouveaux', alt: 1, f: vers('data-gouvre') }); }
      Bm.push({ t: 'Signaler la guilde', alt: 1, f: vers('data-gsigma') }); Bm.push({ t: 'Quitter la guilde', alt: 1, f: vers('data-gquitter') }); Bm.push({ t: 'Annuler', alt: 1, f: finQuestion });
      question('<p><b>' + esc(S.g.ma.nom) + '</b> · ton rôle : ' + (ROLES[S.g.ma.mon_role] || 'Membre') + '</p>', Bm);
      return;
    }
    if (a_('data-gouvre')) { var o = !S.g.ma.ouverte; occupe('Un instant…'); reponse(EL().guildes.regler(o, null), o ? 'La guilde est ouverte aux nouveaux.' : 'La guilde est fermée aux nouveaux.', function () { guildeLire(); }); return; }
    if (a_('data-gmot')) {
      question('<p><b>Le mot d’accueil</b> (200 lettres au plus, vu par tous)</p><textarea class="en-champ" data-gtexte maxlength="200" rows="3" aria-label="Mot d’accueil">' + esc(S.g.ma.annonce_vraie || S.g.ma.annonce || '') + '</textarea>', [
        { t: 'Enregistrer', f: function () { var v = (M.querySelector('[data-gtexte]') || {}).value || ''; occupe('Un instant…'); reponse(EL().guildes.regler(null, v), 'Le mot d’accueil est changé.', function () { guildeLire(); }); } },
        { t: 'Annuler', alt: 1, f: finQuestion }]);
      return;
    }
    if (a_('data-gquitter')) {
      var seul = (S.g.ma.membres || []).length <= 1;
      question('<p>Quitter la guilde <b>' + esc(S.g.ma.nom) + '</b> ?</p><p class="en-petit">' + (seul ? 'Tu es le dernier membre : la guilde disparaîtra.' : S.g.ma.mon_role === 'chef' ? 'Tu es le chef : le plus ancien officier, ou sinon le plus ancien membre, prendra ta place.' : 'Tu pourras en rejoindre une autre.') + '</p>', [
        { t: 'Oui, quitter la guilde', alt: 1, f: function () { occupe('Un instant…'); reponse(EL().guildes.quitter(), 'Tu as quitté la guilde.', function () { guildeLire(); }); } },
        { t: 'Rester', f: finQuestion }]);
      return;
    }
  }

  racine.EcransEnLigne = {
    brancher: function (a) { aides = a || {}; return racine.EcransEnLigne; },
    ouvrir: ouvrir, fermer: fermer, ouvert: ouvert, ecran: function () { return ouvert() ? S.ecran : ''; },
    /* pour le jeu : une question est-elle ouverte ? (pour ne pas poser un message par-dessus) */
    enQuestion: function () { return !!S.question; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
