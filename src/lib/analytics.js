/* Mesure d'audience Vercel, sans cookie : aucun bandeau à afficher, toutes les visites sont comptées.
   - script : src/config/reglages.json → analytics.script (vide = désactivé), servi par Vercel une fois
     « Analytics » activé dans le projet ; site publié seulement, jamais dans l'Artifact ni en local ;
   - chaque saison et chaque circuit a son adresse : Vercel les compte seul quand l'adresse change ;
   - le replay ne change que la fin de l'adresse (#replay), que Vercel ignore : compté comme une page /2024/replay/
     (l'offre gratuite n'a pas d'événements personnalisés). */
import { ecouter, etat } from "../etat.js";
import { reglages } from "./constantes.js";
import { ARTIFACT, LANGUE, racine } from "./langue.js";

const SCRIPT = reglages.analytics?.script;
export const actif = !!SCRIPT && import.meta.env.PROD && !ARTIFACT;

let derniere;
/** Adresse à compter ; null = déjà comptée (le lancement d'un replay passe par ici deux fois). */
function adresseComptee(evenement) {
  const url = new URL(evenement.url);
  url.hash = "";
  if (etat.replay && !etat.circuitActif) url.pathname = `${racine(LANGUE)}${etat.saison.annee}/replay/`;
  if (url.href === derniere) return null;
  derniere = url.href;
  return { ...evenement, url: url.href };
}

if (actif) {
  // File d'attente officielle : les appels faits avant l'arrivée du script sont rejoués ensuite
  window.va = (...appel) => (window.vaq = window.vaq || []).push(appel);
  window.va("beforeSend", adresseComptee);
  const s = document.createElement("script");
  s.defer = true;
  s.src = SCRIPT;
  document.head.append(s);

  ecouter("replay", quoi => { if (quoi === "debut") window.va("pageview", {}); });
}
