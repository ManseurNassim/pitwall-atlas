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
import { chargerSaison, mancheDuCircuit } from "./donnees.js";
import { ecrireAdresse } from "./lib/adresse.js";
import { CONTINENTS, reglages } from "./lib/constantes.js";

export const etat = {
  saison: null,           // objet renvoyé par chargerSaison()
  continentFiltre: null,
  continentSurvole: null,
  paysSurvole: null,      // feature GeoJSON
  circuitActif: null,     // manche affichée dans la fiche
  replay: null,           // { index, de, a, pause, fini } pendant un replay (de, a : première et dernière étape de la période)
};

const abonnes = new Map();
export function ecouter(evenement, fn) {
  if (!abonnes.has(evenement)) abonnes.set(evenement, []);
  abonnes.get(evenement).push(fn);
}
const emettre = (evenement, ...args) => (abonnes.get(evenement) || []).forEach(fn => fn(...args));

/* ---------- Actions ---------- */

export async function changerSaison(annee, { premiere = false } = {}) {
  arreterReplay();
  const ouvert = etat.circuitActif;
  const S = await chargerSaison(annee);
  fermerCircuit({ revenir: false });
  Object.assign(etat, { saison: S, continentFiltre: null, continentSurvole: null, paysSurvole: null });
  // Si la fiche d'un circuit était ouverte et que ce circuit existe aussi cette saison, on y reste
  const meme = ouvert && mancheDuCircuit(S, ouvert.id);
  emettre("saison", { premiere, rouvre: !!meme });
  majAdresse();
  if (meme) setTimeout(() => ouvrirCircuit(meme), 350);
}

export function ouvrirCircuit(manche) {
  // Déjà ouverte : ne rien relancer (deux vols de caméra simultanés se contrarient → saut visible)
  if (!manche || etat.circuitActif?.cle === manche.cle) return;
  arreterReplay();
  if (etat.continentFiltre && manche.continent !== etat.continentFiltre) {
    etat.continentFiltre = null;
    emettre("continent");
  }
  etat.circuitActif = manche;
  emettre("circuit", manche, {});
  majAdresse();
}

export function fermerCircuit({ revenir = true } = {}) {
  if (!etat.circuitActif) return;
  etat.circuitActif = null;
  emettre("circuit", null, { revenir });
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

/** Va directement à une étape (frise, flèches) ; la lecture continue de là, sauf si elle est en pause. */
export function allerEtape(index) {
  const r = etat.replay, i = Math.max(0, Math.min(etat.saison.progression.length - 1, index));
  if (!r || i === r.index) return;
  // Hors de la période choisie : on l'agrandit au lieu de refuser
  if (i < r.de || i > r.a) {
    Object.assign(r, { de: Math.min(r.de, i), a: Math.max(r.a, i) });
    emettre("replay", "periode");
    majAdresse();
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
  majAdresse();
  avancerReplay();
}

/** Affiche l'étape suivante, puis programme la prochaine si la lecture est en cours. */
function poserEtape() {
  clearTimeout(minuterieReplay);
  etat.replay.index++;
  emettre("replay", "etape");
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
  r.pause = !r.pause;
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

/** Barre d'adresse et titre de la page (formats : lib/adresse.js). */
function majAdresse() {
  const r = etat.replay, P = etat.saison.progression;
  ecrireAdresse({
    annee: etat.saison.annee, circuit: etat.circuitActif?.id,
    replay: r && (r.de > 0 || r.a < P.length - 1 ? { de: P[r.de].round, a: P[r.a].round } : {}),
  });
}
