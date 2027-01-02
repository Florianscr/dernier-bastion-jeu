// Dernier Bastion : le site garde le jeu dans le navigateur (9.07).
// - Deuxième visite : les modèles et les images sont relus sur l'appareil, sans repasser par Internet.
// - Sans Internet : ce qui a déjà été téléchargé continue de marcher.
// Chaque fichier est rangé avec son empreinte (manifest.json, refait à chaque version) : un fichier changé est retéléchargé, un
// fichier resté pareil est gardé. La page du jeu vient toujours d'Internet quand il y en a : une nouvelle version n'est jamais bloquée.
// Pour tout arrêter un jour : publier à la place un sw.js qui vide les caches et fait self.registration.unregister().
const JEU = 'bastion-jeu-1', INFOS = 'bastion-infos-1';
const RACINE = new URL('./', self.location.href);
const cleInfo = n => new Request(new URL('__infos/' + n, RACINE));
let carte = null, enCours = null;
const changes = new Set();   // fichiers changés depuis la dernière visite : redemandés au site, jamais au cache du navigateur (10 min)

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const delai = (p, ms) => Promise.race([p, new Promise((_, non) => setTimeout(() => non(new Error('trop long')), ms))]);
async function carteGardee() {
  try { const r = await (await caches.open(INFOS)).match(cleInfo('manifeste')); return r ? (await r.json()).files : null; } catch (e) { return null; }
}
// à chaque ouverture de la page : la liste des fichiers du jour, puis le ménage des fichiers changés
async function carteDuJour() {
  try {
    const r = await delai(fetch(new URL('manifest.json', RACINE), { cache: 'no-cache' }), 5000);
    if (!r.ok) throw new Error('manifeste ' + r.status);
    const t = await r.text(), m = JSON.parse(t); if (!m || !m.files) throw new Error('manifeste vide');
    carte = m.files;
    await (await caches.open(INFOS)).put(cleInfo('manifeste'), new Response(t, { headers: { 'content-type': 'application/json' } }));
    const c = await caches.open(JEU), bons = new Set(Object.keys(carte).map(p => cle(p).url));
    for (const k of await c.keys()) if (!bons.has(k.url)) { changes.add(decodeURIComponent(new URL(k.url).pathname.slice(RACINE.pathname.length))); await c.delete(k); }
  } catch (e) { carte = carte || await carteGardee(); }
  return carte;
}
// toute première visite : la liste arrive pendant que le jeu se charge déjà ; on ne fait attendre aucun fichier pour elle
let premiere = null, essai = 0;
function premiereCarte() {
  if (!premiere || (!carte && Date.now() - essai > 60000)) { essai = Date.now(); premiere = carteDuJour(); }
  return premiere;
}
async function laCarte() {
  if (enCours) await enCours;
  return carte || (carte = await carteGardee());
}
const cle = p => new Request(new URL(encodeURI(p) + '?h=' + carte[p].slice(0, 20), RACINE));
async function empreinte(buf) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join(''); }
// rangé seulement si le contenu est bien celui de la version du jour (jamais un vieux fichier sous un nouveau nom)
async function ranger(p, r) {
  const buf = await r.arrayBuffer();
  if (!carte || await empreinte(buf) !== carte[p]) return false;
  changes.delete(p);
  await (await caches.open(JEU)).put(cle(p), new Response(buf, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'content-length': String(buf.byteLength) } }));
  return true;
}
const SANS = /^(cine720|music)\//;   // films et musiques : lus par morceaux, laissés au navigateur

self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== RACINE.origin || !u.pathname.startsWith(RACINE.pathname) || q.headers.has('range')) return;
  const p = decodeURIComponent(u.pathname.slice(RACINE.pathname.length));
  if (q.mode === 'navigate') {
    if (p && p !== 'index.html') return;
    enCours = carteDuJour().finally(() => { enCours = null; });
    e.waitUntil(enCours);
    e.respondWith(page(q)); return;
  }
  if (!p || p === 'manifest.json' || p === 'sw.js' || SANS.test(p)) return;
  e.respondWith(fichier(e, q, p));
});
async function page(q) {
  const c = await caches.open(INFOS);
  try {
    const r = await delai(fetch(q, { cache: 'no-cache' }), 12000);
    if (r.ok) c.put(cleInfo('page'), r.clone()).catch(() => {});
    if (r.status < 500) return r;
  } catch (e) {}
  return (await c.match(cleInfo('page'))) || fetch(q);
}
async function fichier(e, q, p) {
  try {
    const m = await laCarte();
    if (m && m[p]) {
      const r = await (await caches.open(JEU)).match(cle(p)); if (r) return r;
      const n = await fetch(q, changes.has(p) ? { cache: 'reload' } : undefined);
      if (n.status === 200) { const copie = n.clone(); e.waitUntil(ranger(p, copie).catch(() => {})); }
      return n;
    }
    if (!m) {   // rangé dès son arrivée, pour ne pas le redemander à la fin
      const n = await fetch(q);
      if (n.status === 200) { const copie = n.clone(); e.waitUntil(premiereCarte().then(() => ranger(p, copie)).catch(() => {})); }
      return n;
    }
  } catch (x) {}
  return fetch(q);
}
// le jeu demande de compléter ce qui manque, par petits paquets, une fois que tout le reste est chargé
self.addEventListener('message', e => {
  const d = e.data || {}; if (d.t !== 'completer' || !e.ports[0]) return;
  e.waitUntil(completer(new Set(d.modeles || []), d.adresses || []).then(r => e.ports[0].postMessage(r), x => e.ports[0].postMessage({ reste: 0, erreur: String(x) })));
});
async function completer(modeles, adresses) {
  const connues = new Map(adresses.map(a => [decodeURIComponent(new URL(a).pathname.slice(RACINE.pathname.length)), a]));   // « main.js?v=… » : la même adresse que la page, déjà dans le navigateur
  if (!await laCarte()) await carteDuJour();
  if (!carte) return { reste: 0, erreur: 'pas de manifeste' };
  const c = await caches.open(JEU), infos = await caches.open(INFOS), fin = Date.now() + 15000, deja = new Set((await c.keys()).map(k => k.url));
  if (!await infos.match(cleInfo('page'))) { const r = await fetch(RACINE); if (r.ok) await infos.put(cleInfo('page'), r); }
  const L = Object.keys(carte).filter(p => (/^(art|textures|fonts|vendor)\//.test(p) || /^[^/]+\.(js|css|png|ico|webmanifest)$/.test(p) || modeles.has(p)) && p !== 'sw.js' && !deja.has(cle(p).url));
  let rates = 0;
  const ouvrier = async () => {
    while (L.length && Date.now() < fin && rates < 6) {
      const p = L.shift(), u = connues.get(p) || new URL(encodeURI(p), RACINE);
      try { if (!await ranger(p, await fetch(u, { cache: 'force-cache' })) && !await ranger(p, await fetch(u, { cache: 'reload' }))) rates++; } catch (x) { rates++; }
    }
  };
  await Promise.all([ouvrier(), ouvrier()]);
  return { reste: L.length, rates };
}
