/* Adresse de la page : ce qui est affiché ↔ ce qui est écrit dans la barre du navigateur.
   - /                       saison en cours
   - /2024/                  une saison
   - /circuits/spa/#2026-10  une course : le circuit, puis la saison et la manche (le lien désigne toujours la même course)
   - /2024/#replay-5-12      replay des manches 5 à 12 (#replay : toute la saison)
   En anglais, tout est précédé de /en (voir langue.js).
   Restent lus : /circuits/monaco/ seul (dernière saison du circuit), #2026-10-spa et les anciens liens
   (#2024, #monaco, #2024-monaco, #2024-replay-5-12).
   Les pages elles-mêmes (titre, texte, aperçu de partage) sont écrites au build par scripts/pages.mjs. */
import { circuits, SAISON_EN_COURS } from "../donnees.js";
import { t } from "./i18n.js";
import { ARTIFACT, AUTRE_LANGUE, LANGUE, racine } from "./langue.js";

const lienLangue = document.getElementById("langue");
lienLangue.hidden = ARTIFACT;

export function lireAdresse() {
  const page = "/" + location.pathname.slice(racine(LANGUE).length);
  const [, anneeChemin] = page.match(/^\/(\d{4})\/?$/) || [];
  const [, circuitChemin] = page.match(/^\/circuits\/([a-z-]+)\/?$/) || [];
  const [, anneeDiese, replay, de, a, round, circuitDiese] = location.hash
    .match(/^#(?:(\d{4})-?)?(?:(replay)(?:-(\d+)-(\d+))?|(?:(\d{1,2})(?:-|$))?([a-z][a-z_-]*)?)?$/) || [];
  const circuit = (circuitDiese || circuitChemin)?.replaceAll("-", "_");
  return {
    annee: anneeDiese || anneeChemin || circuits[circuit]?.derniere,
    circuit, round: Number(round) || null,
    replay: replay && { de: Number(de), a: Number(a) },
  };
}

/** `manche` : course affichée ; `replay` : { de, a } en numéros de manche, `{}` pour toute la saison, null hors replay.
    `pendantReplay` : gardé dans l'historique, pour que Retour referme la fiche sans relancer le replay.
    `remplacer` : ne crée pas d'étape pour le bouton Retour du navigateur. */
export function ecrireAdresse({ annee, manche, replay, pendantReplay, remplacer }) {
  let chemin = annee === SAISON_EN_COURS ? "/" : `/${annee}/`, titre = annee === SAISON_EN_COURS ? t("pages.accueil.titre") : t("pages.saison.titre", { annee });
  if (replay) {   // année toujours écrite : le lien reste juste la saison suivante
    chemin = `/${annee}/#replay` + (replay.de ? `-${replay.de}-${replay.a}` : "");
    titre = t("pages.saison.titre", { annee });
  } else if (manche) {
    chemin = `/circuits/${manche.id.replaceAll("_", "-")}/#${annee}-${manche.round}`;
    titre = t("pages.circuit.titre", { nom: manche.nom, gp: manche.gp });
  }
  // t() échappe ses paramètres pour le HTML ; un titre de page est du texte simple
  const texte = document.createElement("textarea");
  texte.innerHTML = titre;
  document.title = texte.value;
  if (ARTIFACT) return;
  const [avant, diese = ""] = chemin.split("#");
  const adresse = langue => racine(langue) + avant.slice(1) + location.search + (diese && "#" + diese);
  const inchangee = adresse(LANGUE) === location.pathname + location.search + location.hash;
  history[remplacer || inchangee ? "replaceState" : "pushState"]({ replay: pendantReplay }, "", adresse(LANGUE));
  lienLangue.href = adresse(AUTRE_LANGUE);   // même écran dans l'autre langue
}
