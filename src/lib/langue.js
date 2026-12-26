/* Langue de la page, donnée par son adresse : / = langue de base (réglages → langue), /en/ = anglais.
   Aucune redirection automatique : le visiteur choisit avec le bouton de l'en-tête. */
import reglages from "../config/reglages.json";

export const ARTIFACT = import.meta.env.MODE === "artifact";   // fichier unique dans un bac à sable : une seule langue, adresse intouchable
const codes = Object.keys(reglages.langues);
const prefixe = location.pathname.match(/^\/([a-z]{2})(?=\/|$)/)?.[1];

export const LANGUE = !ARTIFACT && codes.includes(prefixe) ? prefixe : reglages.langue;
export const LOCALE = reglages.langues[LANGUE].locale;
export const AUTRE_LANGUE = codes.find(c => c !== LANGUE);

/** Début des adresses d'une langue : « / » ou « /en/ ». */
export const racine = langue => (langue === reglages.langue ? "/" : `/${langue}/`);
