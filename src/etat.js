/* État central de l'application. SEUL ce fichier modifie l'état ; les composants le lisent
   (`etat.xxx`), s'abonnent aux événements (`ecouter`) et agissent via les actions exportées.

   Événements :
   - "saison"   ({ premiere, rouvre })     nouvelle saison chargée
   - "circuit"  (manche | null, { revenir }) fiche ouverte / fermée
   - "continent" ()                         filtre de continent changé
   - "survol"   ({ continentChange })       pays survolé sur le globe
   - "survolManches" (manches[], oui, { defiler }) mise en évidence de manches (liste + marqueurs)
   - "vueGlobale" ()                        retour à la vue d'ensemble
   - "replay"   ("debut" | "periode" | "etape" | "pause" | "fin" | "arret")  replay de saison (étape courante : etat.replay.index) */
import { ANNEES, SAISON_EN_COURS, chargerSaison, mancheDeRound, mancheDuCircuit } from "./donnees.js";
import { ecrireAdresse, lireAdresse } from "./lib/adresse.js";
import { CONTINENTS, reglages } from "./lib/constantes.js";

export const etat = {
  saison: null,           // objet renvoyé par chargerSaison()
  continentFiltre: null,
  continentSurvole: null,
  paysSurvole: null,      // feature GeoJSON
  circuitActif: null,     // manche affichée dans la fiche
  // Pendant un replay : { index, de, a, pause, fini, reprendre } (de, a : première et dernière étape de la période ;
  // reprendre : mis en pause par l'ouverture d'une fiche, repart à sa fermeture)
  replay: null,
};

const abonnes = new Map();
export function ecouter(evenement, fn) {
  if (!abonnes.has(evenement)) abonnes.set(evenement, []);
  abonnes.get(evenement).push(fn);
}
const emettre = (evenement, ...args) => (abonnes.get(evenement) || []).forEach(fn => fn(...args));

/* ---------- Actions ---------- */

let demande = 0;

/** `garderCircuit` : si la fiche d'un circuit est ouverte et qu'il existe aussi dans la nouvelle saison, on y reste. */
export async function changerSaison(annee, { premiere = false, garderCircuit = true } = {}) {
  const numero = ++demande, S = await chargerSaison(annee);
  if (numero !== demande) return;   // une autre saison a été demandée pendant le téléchargement
  arreterReplay();
  const ouvert = garderCircuit && etat.circuitActif;
  fermerCircuit({ revenir: false });
  Object.assign(etat, { saison: S, continentFiltre: null, continentSurvole: null, paysSurvole: null });
  const meme = ouvert && mancheDuCircuit(S, ouvert.id);
  emettre("saison", { premiere, rouvre: !!meme });
  majAdresse({ delai: meme ? 400 : 0 });   // une seule étape dans l'historique : la fiche rouverte
  if (meme) setTimeout(() => ouvrirCircuit(meme), 350);
}

/** Charge la saison demandée par l'adresse ; renvoie ce qu'il reste à montrer (voir `montrerAdresse`). */
export async function chargerAdresse({ premiere = false } = {}) {
  const { annee, circuit, round, replay } = lireAdresse(), voulue = ANNEES.includes(annee) ? annee : SAISON_EN_COURS;
  depuisAdresse = true;
  if (etat.saison?.annee !== voulue) await changerSaison(voulue, { premiere, garderCircuit: false });
  const S = etat.saison;
  if (S.annee !== voulue) return null;   // dépassé par une demande plus récente
  const visee = round && mancheDeRound(S, round);
  // La manche n'est suivie que si elle est bien sur ce circuit : un calendrier peut être renuméroté après une annulation
  return { replay, manche: visee && (!circuit || visee.id === circuit) ? visee : mancheDuCircuit(S, circuit) };
}

/** Affiche la course ou le replay désigné par l'adresse ; sinon la saison seule. */
export function montrerAdresse({ manche, replay }) {
  depuisAdresse = true;
  // Étape écrite pendant ce replay (fiche ouverte ou refermée) : il reste là où il en était
  const memeReplay = etat.replay && history.state?.replay;
  if (!memeReplay) arreterReplay();
  if (replay) memeReplay ? fermerCircuit() : lancerReplay(replay);
  else if (manche) ouvrirCircuit(manche);
  else fermerCircuit();
  majAdresse();
}

// Boutons Retour / Suivant du navigateur, ou autre lien collé dans le même onglet
addEventListener("popstate", async () => {
  const cible = await chargerAdresse();
  if (cible) montrerAdresse(cible);
});

/** Pendant un replay, la fiche s'ouvre dans son panneau : il se met en pause et va à cette course. */
export function ouvrirCircuit(manche, { remplacer = false } = {}) {
  // Déjà ouverte : ne rien relancer (deux vols de caméra simultanés se contrarient → saut visible)
  if (!manche || etat.circuitActif?.cle === manche.cle) return;
  if (etat.continentFiltre && manche.continent !== etat.continentFiltre) {
    etat.continentFiltre = null;
    emettre("continent");
  }
  etat.circuitActif = manche;
  if (etat.replay && !remplacer) suspendreReplay(manche);
  emettre("circuit", manche, {});
  majAdresse({ remplacer });
}

export function fermerCircuit({ revenir = true } = {}) {
  if (!etat.circuitActif) return;
  etat.circuitActif = null;
  emettre("circuit", null, { revenir });
  if (etat.replay?.reprendre) reprendreReplay();
  majAdresse();
}

/** Manche précédente / suivante du calendrier (flèches du clavier). */
export function circuitVoisin(delta) {
  const m = etat.saison.manches;
  const suivant = m[m.indexOf(etat.circuitActif) + delta];
  if (suivant) ouvrirCircuit(suivant);
}

export function choisirContinent(cont) {
  if (!CONTINENTS[cont]) return;
  etat.continentFiltre = etat.continentFiltre === cont ? null : cont;
  fermerCircuit({ revenir: false });
  emettre("continent");
}

export function vueGlobale() {
  etat.continentFiltre = null;
  fermerCircuit({ revenir: false });
  emettre("continent");
  emettre("vueGlobale");
}

/** Survol d'un pays du globe (null = rien). Les continents sans course cette saison sont ignorés. */
export function survolerPays(f) {
  if (f && !etat.saison.continents.includes(f.properties.c)) f = null;
  if (f === etat.paysSurvole) return;
  const avant = etat.continentSurvole;
  etat.paysSurvole = f;
  etat.continentSurvole = f ? f.properties.c : null;
  emettre("survol", { continentChange: avant !== etat.continentSurvole });
  emettre("survolManches", etat.saison.manches, false, {});
  if (f) emettre("survolManches", etat.saison.manches.filter(c => c.paysNE === f.properties.n), true, {});
}

export const survolerManches = (manches, oui, options = {}) => emettre("survolManches", manches, oui, options);

/* ---------- Replay de saison ----------
   Une étape par manche courue (classement après la course, voir progression dans donnees.js). */
let minuterieReplay;

/** `periode` : numéros de manche { de, a } (lien direct) ; toute la saison par défaut. */
export function lancerReplay(periode = {}) {
  const P = etat.saison.progression;
  if (!P?.length) return;
  const etapeDe = (round, defaut) => { const i = P.findIndex(e => e.round === round); return i < 0 ? defaut : i; };
  const de = etapeDe(periode.de, 0), a = etapeDe(periode.a, P.length - 1);
  fermerCircuit({ revenir: false });
  etat.continentFiltre = null;
  emettre("continent");
  etat.replay = { index: Math.min(de, a) - 1, de: Math.min(de, a), a: Math.max(de, a), pause: false, fini: false };
  emettre("replay", "debut");
  majAdresse();
  avancerReplay();
}

/** Course de l'étape affichée, null hors replay. */
export const mancheReplay = () => (etat.replay ? mancheDeRound(etat.saison, etat.saison.progression[etat.replay.index]?.round) : null);

function suspendreReplay(manche) {
  const r = etat.replay;
  if (!r.pause && !r.fini) {
    clearTimeout(minuterieReplay);
    Object.assign(r, { pause: true, reprendre: true });
    emettre("replay", "pause");
  }
  const etape = etat.saison.progression.findIndex(e => e.round === manche.round);
  if (etape >= 0) allerEtape(etape);   // course pas encore courue : le replay attend où il est
}

function reprendreReplay() {
  Object.assign(etat.replay, { pause: false, reprendre: false });
  emettre("replay", "pause");
  minuterieReplay = setTimeout(avancerReplay, reglages.replay.dureeReprise);
}

/** Va directement à une étape (frise, flèches) ; la lecture continue de là, sauf si elle est en pause. */
export function allerEtape(index) {
  const r = etat.replay, i = Math.max(0, Math.min(etat.saison.progression.length - 1, index));
  if (!r || i === r.index) return;
  // Hors de la période choisie : on l'agrandit au lieu de refuser
  if (i < r.de || i > r.a) {
    Object.assign(r, { de: Math.min(r.de, i), a: Math.max(r.a, i) });
    emettre("replay", "periode");
    majAdresse({ remplacer: true });
  }
  r.fini = false;
  r.index = i - 1;
  poserEtape();
}

/** Choisit la période à rejouer (indices d'étapes) et la lance depuis le début. */
export function choisirPeriode(de, a) {
  const r = etat.replay;
  if (!r) return;
  Object.assign(r, { de, a, index: de - 1, pause: false, fini: false });
  emettre("replay", "periode");
  majAdresse({ remplacer: true });
  avancerReplay();
}

/** Affiche l'étape suivante, puis programme la prochaine si la lecture est en cours. */
function poserEtape() {
  clearTimeout(minuterieReplay);
  etat.replay.index++;
  emettre("replay", "etape");
  if (etat.circuitActif) ouvrirCircuit(mancheReplay(), { remplacer: true });   // détails ouverts : ils suivent
  if (!etat.replay.pause) minuterieReplay = setTimeout(avancerReplay, reglages.replay.dureeEtape);
}

function avancerReplay() {
  clearTimeout(minuterieReplay);
  const r = etat.replay;
  if (!r || r.pause) return;
  if (r.index >= r.a) {
    r.fini = true;
    return emettre("replay", "fin");
  }
  poserEtape();
}

/** Pause / reprise ; une fois la période finie, la rejoue. */
export function pauseReplay() {
  const r = etat.replay;
  if (!r) return;
  if (r.fini) return choisirPeriode(r.de, r.a);
  Object.assign(r, { pause: !r.pause, reprendre: false });
  emettre("replay", "pause");
  if (!r.pause) avancerReplay();
}

export function arreterReplay() {
  if (!etat.replay) return;
  clearTimeout(minuterieReplay);
  etat.replay = null;
  emettre("replay", "arret");
  majAdresse();
}

/* Barre d'adresse et titre de la page (formats : lib/adresse.js). Une action en enchaîne souvent d'autres (ouvrir une
   fiche arrête le replay) : l'adresse n'est écrite qu'à la fin, pour ne créer qu'une étape dans l'historique. */
let minuterieAdresse, depuisAdresse = false;   // depuisAdresse : on suit l'historique, il ne faut rien y ajouter

function majAdresse({ remplacer = false, delai = 0 } = {}) {
  clearTimeout(minuterieAdresse);
  minuterieAdresse = setTimeout(() => {
    const r = etat.replay, P = etat.saison.progression;
    ecrireAdresse({
      annee: etat.saison.annee, manche: etat.circuitActif, remplacer: remplacer || depuisAdresse,
      pendantReplay: !!r, replay: r && !etat.circuitActif && (r.de > 0 || r.a < P.length - 1 ? { de: P[r.de].round, a: P[r.a].round } : {}),
    });
    depuisAdresse = false;
  }, delai);
}
