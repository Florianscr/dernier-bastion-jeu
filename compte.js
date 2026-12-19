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
    'dernier-bastion-coffre-commun', 'dernier-bastion-gemmes-communes', 'dernier-bastion-achats', 'dernier-bastion-notes',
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
  function vide(o) { return !o || !o['dernier-bastion-v1'] && !o['dernier-bastion-v1-s2'] && !o['dernier-bastion-v1-s3']; }
  function appliquer(o) {
    /* le jeu ne doit plus réécrire l'ancienne partie par-dessus (il enregistre toutes les 2 s et en quittant) */
    window.__compteBloque = true;
    CLES_FIXES.forEach(function (k) { lsDel(k); lsDel(k + '-secours'); });
    for (var k in o) if (CLES_FIXES.indexOf(k) >= 0 && typeof o[k] === 'string') lsSet(k, o[k]);
  }
  /* petit résumé lisible d'une sauvegarde : noms des personnages */
  function resume(o) {
    var n = [];
    ['dernier-bastion-v1', 'dernier-bastion-v1-s2', 'dernier-bastion-v1-s3'].forEach(function (k) {
      if (!o || !o[k]) return; var s = lireJSON(o[k], null); if (!s) return;
      var nom = s.name || s.pseudo || 'Personnage', niv = s.level || s.lvl || s.niveau;
      n.push(nom + (niv ? ' (niv. ' + niv + ')' : ''));
    });
    return n.length ? n.join(', ') : 'aucun personnage';
  }
  function dateFr(t) { try { return new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  /* --- appels au serveur (sans bibliothèque) --- */
  function appel(chemin, opt) {
    opt = opt || {};
    var h = { apikey: CLE, 'Content-Type': 'application/json' };
    if (opt.jeton) h.Authorization = 'Bearer ' + opt.jeton;
    if (opt.prefer) h.Prefer = opt.prefer;
    return fetch(URL_SB + chemin, { method: opt.methode || 'GET', headers: h, body: opt.corps ? JSON.stringify(opt.corps) : undefined, keepalive: !!opt.keepalive })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = lireJSON(t, t);
          if (!r.ok) { var err = new Error((d && (d.msg || d.message || d.error_description || d.error)) || ('Erreur ' + r.status)); err.code = d && (d.error_code || d.code); err.status = r.status; throw err; }
          return d;
        });
      });
  }
  function messageErreur(e) {
    var c = (e && (e.code || '')) + ' ' + (e && e.message || '');
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(c)) return 'Pas de connexion internet. Tu peux jouer en invité et te connecter plus tard.';
    if (/invalid_credentials|Invalid login/i.test(c)) return 'E-mail ou mot de passe incorrect.';
    if (/user_already_exists|already registered/i.test(c)) return 'Un compte existe déjà avec cet e-mail : connecte-toi.';
    if (/weak_password|at least 6|Password should/i.test(c)) return 'Mot de passe trop court : 6 caractères minimum.';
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
    return jeton().then(function (j) {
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
    return jeton().then(function (j) { return appel('/rest/v1/sauvegardes?select=donnees,maj&user_id=eq.' + s.uid, { jeton: j }); })
      .then(function (l) { return l && l[0] ? l[0] : null; });
  }
  var envoiEnCours = false, ejecte = false;
  function envoyer(force, keepalive) {
    var s = session(); if (!s || ejecte || envoiEnCours) return Promise.resolve(false);
    var o = instantane(), sig = signature(o), e = etat();
    if (!force && sig === e.envoye) return Promise.resolve(false);
    if (vide(o) && !force) return Promise.resolve(false);
    envoiEnCours = true;
    var jeu = 0; try { jeu = +(document.querySelector('script[src*="main.js"]').src.match(/v=(\d+)/) || [])[1] || 0; } catch (er) {}
    return jeton().then(function (j) {
      return appel('/rest/v1/sauvegardes?on_conflict=user_id', { methode: 'POST', jeton: j, keepalive: keepalive && JSON.stringify(o).length < 60000, prefer: 'resolution=merge-duplicates,return=representation',
        corps: { user_id: s.uid, donnees: o, jeu: jeu, appareil: appareil() } });
    }).then(function (l) {
      envoiEnCours = false;
      majEtat({ envoye: sig, majServeur: l && l[0] ? l[0].maj : new Date().toISOString(), proprio: s.uid, dernierEnvoi: Date.now() });
      return true;
    }, function (er) {
      envoiEnCours = false;
      /* refusé par le serveur = un autre appareil a pris la place */
      if (er.status === 401 || er.status === 403 || /row-level security/i.test(er.message)) verifierPlace();
      return false;
    });
  }
  function verifierPlace() {
    if (!session() || ejecte) return;
    appareilActif().then(function (a) { if (a && a !== appareil()) montrerEjecte(); }, function () {});
  }

  /* au démarrage, connecté : on compare avec la sauvegarde en ligne */
  function synchroDemarrage() {
    var s = session(); if (!s) return Promise.resolve();
    return lireEnLigne().then(function (r) {
      var loc = instantane(), e = etat(), sigLoc = signature(loc);
      var proprioOk = e.proprio === s.uid;
      if (!r) { return prendrePlace().then(function () { return envoyer(true); }); }
      var sigLigne = signature(r.donnees || {});
      if (sigLigne === sigLoc) { majEtat({ envoye: sigLoc, majServeur: r.maj, proprio: s.uid }); return prendrePlace(); }
      var ligneAChange = r.maj !== e.majServeur, localAChange = sigLoc !== e.envoye;
      if (vide(loc) || (proprioOk && ligneAChange && !localAChange) || (e.proprio && !proprioOk && e.proprio !== 'invite')) {
        return prendrePlace().then(function () { reprendre(r); });
      }
      if (proprioOk && !ligneAChange) return prendrePlace().then(function () { return envoyer(true); });
      /* les deux ont changé (ou partie invité + compte déjà rempli) : le joueur choisit */
      return choisirPartie(loc, r);
    });
  }
  function reprendre(r) {
    appliquer(r.donnees || {});
    majEtat({ envoye: signature(instantane()), majServeur: r.maj, proprio: session().uid });
    sessionStorage.setItem('bastion-compte-recharge', '1');
    location.reload();
  }

  /* --- interface --- */
  var CSS = '' +
    '#compteE{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px;overflow-y:auto;' +
    'background:#1a0f08 url(art/menu/fond_selection.webp) center/cover no-repeat;font-family:Nunito,system-ui,sans-serif;color:#4a2e1a}' +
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
    '#compteE .choix{display:flex;flex-direction:column;gap:8px}#compteE .choix .b{font-size:1rem;text-align:left;line-height:1.25}#compteE .choix small{display:block;font:700 .82rem Nunito,sans-serif}' +
    '#compteE .petit{font-size:.8rem;color:#6a4a30}' +
    '#compteE .pied a{color:#5a3a22;font-weight:800}#compteE .pied .mail{user-select:all;-webkit-user-select:all;font-weight:800}' +
    '#compteE .champ-suppr{font:800 1rem Nunito,sans-serif;padding:.5em;border:3px solid #7a4a26;border-radius:10px;text-align:center;text-transform:uppercase}' +
    '@media (max-height:520px){#compteE .cc{padding:8px 14px 10px;gap:6px;border-width:10px}#compteE h1{font-size:1.5rem}#compteE p{font-size:.85rem}' +
    '#compteE input[type=email],#compteE input[type=password]{padding:.4em .6em}#compteE .b{font-size:1.02rem;padding:.4em .7em}#compteE .logo{display:none}#compteE [data-invite]{margin-bottom:6px}}' +
    '@media (max-height:520px) and (min-width:700px){#compteE .cc{width:min(720px,100%);display:grid;grid-template-columns:1fr 1fr;column-gap:16px;align-items:start;text-align:left}' +
    '#compteE .cc>.tout{grid-column:1/-1;text-align:center}#compteE .cc>.gauche{grid-column:1;display:flex;flex-direction:column;gap:6px}#compteE .cc>.droite{grid-column:2;display:flex;flex-direction:column;gap:6px;justify-content:center;height:100%}}';

  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function echap(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var ecran = null;
  function ouvrirEcran(html) {
    if (!document.getElementById('compteCss')) { var st = document.createElement('style'); st.id = 'compteCss'; st.textContent = CSS; document.head.appendChild(st); }
    if (!ecran) { ecran = document.createElement('div'); ecran.id = 'compteE'; ecran.setAttribute('role', 'dialog'); ecran.setAttribute('aria-modal', 'true'); document.body.appendChild(ecran); }
    ecran.innerHTML = '<div class="cc">' + html + '</div>';
    ecran.hidden = false;
    /* le jeu ne doit pas recevoir les touches tapées dans les champs */
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { ecran.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
    return ecran;
  }
  function fermerEcran() { if (ecran) { ecran.remove(); ecran = null; } }

  var onglet = 'connexion', saisieEmail = '';
  function ecranConnexion(msg, okMsg) {
    var cree = onglet === 'creer';
    var e = ouvrirEcran(
      '<div class="tout"><h1>Dernier Bastion</h1>' +
      '<p class="logo">' + (cree ? 'Crée ton compte pour retrouver ta partie sur ton PC, ton téléphone ou ta tablette.' : 'Connecte-toi pour retrouver ta partie sur tous tes appareils.') + '</p></div>' +
      '<div class="gauche">' +
      '<div class="onglets" role="group" aria-label="Choix"><button type="button" data-o="connexion" aria-pressed="' + !cree + '">Se connecter</button><button type="button" data-o="creer" aria-pressed="' + cree + '">Créer un compte</button></div>' +
      '<form novalidate style="display:flex;flex-direction:column;gap:7px">' +
      '<label class="ch">Adresse e-mail<input type="email" name="email" autocomplete="email" inputmode="email" required value="' + echap(saisieEmail || etat().email || '') + '"></label>' +
      '<label class="ch">Mot de passe' + (cree ? ' (6 caractères minimum)' : '') + '<span class="mdp"><input type="password" name="mdp" aria-label="Mot de passe" autocomplete="' + (cree ? 'new-password' : 'current-password') + '" required minlength="6"><button type="button" data-voir>Afficher</button></span></label>' +
      '<label class="case"><input type="checkbox" name="rester" checked> Rester connecté sur cet appareil</label>' +
      (msg ? '<div class="err" role="alert">' + echap(msg) + '</div>' : '') + (okMsg ? '<div class="ok" role="status">' + echap(okMsg) + '</div>' : '') +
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
    e.querySelector('[data-voir]').onclick = function () { var i = f.mdp; i.type = i.type === 'password' ? 'text' : 'password'; this.textContent = i.type === 'password' ? 'Afficher' : 'Cacher'; };
    e.querySelector('[data-invite]').onclick = jouerInvite;
    var ob = e.querySelector('[data-oubli]'); if (ob) ob.onclick = function () { ecranOubli(f.email.value); };
    f.onsubmit = function (ev) {
      ev.preventDefault();
      var email = f.email.value.trim(), mdp = f.mdp.value, rester = f.rester.checked; saisieEmail = email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ecranConnexion('Écris une adresse e-mail valide.');
      if (mdp.length < 6) return ecranConnexion('Mot de passe trop court : 6 caractères minimum.');
      var bt = f.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Un instant…';
      var p = cree
        ? appel('/auth/v1/signup?redirect_to=' + encodeURIComponent(adresseRetour()), { methode: 'POST', corps: { email: email, password: mdp } })
        : appel('/auth/v1/token?grant_type=password', { methode: 'POST', corps: { email: email, password: mdp } });
      p.then(function (d) {
        majEtat({ email: email });
        if (!d.access_token) { onglet = 'connexion'; return ecranConnexion(null, 'Compte créé ! Ouvre le lien reçu par e-mail pour le confirmer, puis connecte-toi ici.'); }
        connecte(sessionDepuis(d, rester));
      }, function (er) { ecranConnexion(messageErreur(er)); });
    };
    setTimeout(function () { var i = f.email.value ? f.mdp : f.email; try { i.focus({ preventScroll: true }); } catch (er) {} }, 50);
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
  function ecranNouveauMdp(d, msg) {
    var e = ouvrirEcran('<div class="tout"><h2>Nouveau mot de passe</h2></div><form novalidate class="gauche" style="display:flex;flex-direction:column;gap:7px">' +
      '<label class="ch">Nouveau mot de passe (6 caractères minimum)<input type="password" name="mdp" autocomplete="new-password"></label>' +
      (msg ? '<div class="err" role="alert">' + echap(msg) + '</div>' : '') + '<button class="b" type="submit">Enregistrer</button></form>');
    var f = e.querySelector('form');
    f.onsubmit = function (ev) {
      ev.preventDefault(); if (f.mdp.value.length < 6) return ecranNouveauMdp(d, 'Mot de passe trop court : 6 caractères minimum.');
      appel('/auth/v1/user', { methode: 'PUT', jeton: d.access_token, corps: { password: f.mdp.value } })
        .then(function () { connecte(sessionDepuis(d, true)); }, function (er) { ecranNouveauMdp(d, messageErreur(er)); });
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
    if (e.proprio && e.proprio !== 'invite' && e.proprio !== s.uid) { appliquer({}); majEtat({ envoye: null, majServeur: null, proprio: s.uid }); }
    majEtat({ mode: 'compte', email: s.email });
    ouvrirEcran('<div class="tout"><h2>Connexion…</h2><p>Je récupère ta partie.</p></div>');
    synchroDemarrage().then(function () {
      if (!document.getElementById('compteE') || !ecran || ecran.dataset.choix) return;
      fermerEcran(); demarrerSuivi(); rattacherPseudos();
      /* le jeu avait déjà lu la partie de l'appareil : on recharge si elle vient d'être remplacée */
    }, function (er) { garderSession(null); majEtat({ mode: null }); ecranConnexion(messageErreur(er)); });
  }

  function choisirPartie(loc, r) {
    var e = ouvrirEcran('<div class="tout"><h2>Quelle partie garder ?</h2><p>Cet appareil et ton compte n’ont pas la même partie.</p></div>' +
      '<div class="choix tout">' +
      '<button class="b" type="button" data-ligne>Ma partie en ligne<small>' + echap(resume(r.donnees)) + ' · enregistrée le ' + echap(dateFr(r.maj)) + '</small></button>' +
      '<button class="b alt" type="button" data-local>La partie de cet appareil<small>' + echap(resume(loc)) + ' · elle remplacera celle en ligne</small></button></div>');
    e.dataset.choix = '1';
    return new Promise(function (ok) {
      e.querySelector('[data-ligne]').onclick = function () { prendrePlace().then(function () { reprendre(r); }); };
      e.querySelector('[data-local]').onclick = function () {
        prendrePlace().then(function () { return envoyer(true); }).then(function () { fermerEcran(); demarrerSuivi(); ok(); });
      };
    });
  }

  function montrerEjecte() {
    if (ejecte) return; ejecte = true;
    var e = ouvrirEcran('<div class="tout"><h2>Connecté ailleurs</h2>' +
      '<p>Ton compte vient d’être ouvert sur un autre appareil. Ici, le jeu est mis en pause et n’enregistre plus en ligne, pour ne pas écraser ta partie.</p></div>' +
      '<div class="choix tout"><button class="b" type="button" data-ici>Jouer ici<small>L’autre appareil sera déconnecté à son tour.</small></button>' +
      '<button class="b alt" type="button" data-quitter>Me déconnecter de cet appareil</button></div>');
    e.querySelector('[data-ici]').onclick = function () {
      /* on reprend la partie en ligne (la plus récente), puis on prend la place */
      ejecte = false; var r0;
      lireEnLigne().then(function (r) { r0 = r; return prendrePlace(); }).then(function () { if (r0) reprendre(r0); else { fermerEcran(); } }, function (er) { ejecte = true; alert(messageErreur(er)); });
    };
    e.querySelector('[data-quitter]').onclick = function () { deconnecter(true); };
  }

  function deconnecter(sansEnvoi) {
    var fin = function () {
      var s = session();
      if (s) appel('/auth/v1/logout', { methode: 'POST', jeton: s.access }).catch(function () {});
      garderSession(null);
      /* la partie du compte ne reste pas sur l'appareil (PC partagé, téléphone prêté) */
      appliquer({}); majEtat({ mode: null, envoye: null, majServeur: null, proprio: null });
      sessionStorage.setItem('bastion-compte-recharge', '1'); location.reload();
    };
    if (sansEnvoi || ejecte) fin(); else envoyer(true).then(fin, fin);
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
          garderSession(null);
          appliquer({}); majEtat({ mode: null, envoye: null, majServeur: null, proprio: null, email: null });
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
    setInterval(function () { if (etat().mode === 'compte' && session()) envoyer(false); }, 15000);
    setInterval(function () { if (etat().mode === 'compte' && session()) verifierPlace(); }, 30000);
    document.addEventListener('visibilitychange', function () {
      if (!session() || etat().mode !== 'compte') return;
      if (document.visibilityState === 'hidden') envoyer(false, true); else verifierPlace();
    });
    addEventListener('pagehide', function () { if (session() && etat().mode === 'compte') envoyer(false, true); });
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
  var pseudo = {
    libre: function (nom) {
      return rpc('pseudo_libre', { p: nom, p_appareil: appareil() }).then(function (v) { return v === true ? 'ok' : 'pris'; }, function () { return 'horsligne'; });
    },
    reserver: function (nom, ancien) {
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
      if (n && !vus[n.toLowerCase()]) { vus[n.toLowerCase()] = 1; pseudo.reserver(n); }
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
    pseudo: pseudo,
    pseudoActif: pseudoActif,
    /* 8.92 : « Proposer une amélioration » : réponses 'ok', 'limite', 'vide', 'trop', 'horsligne' */
    idee: function (texte, nom, version) {
      return rpc('envoyer_idee', { p_texte: texte, p_pseudo: nom || null, p_version: version || null, p_appareil: appareil() })
        .then(function (v) { return typeof v === 'string' ? v : 'horsligne'; }, function () { return 'horsligne'; });
    },
    supprimer: function () { supprimerCompte(); },
    installe: installe,
    installer: installer,
    info: function () { var e = etat(), s = session(); return { connecte: e.mode === 'compte' && !!s, email: s ? s.email : '', cree: s ? s.cree || 0 : 0, invite: e.mode === 'invite', dernierEnvoi: e.dernierEnvoi || 0 }; },
    seConnecter: function () { onglet = 'connexion'; ecranConnexion(); },
    creerCompte: function () { onglet = 'creer'; ecranConnexion(); },
    deconnecter: function () { deconnecter(false); },
    enregistrer: function () { return envoyer(true); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();
})();
