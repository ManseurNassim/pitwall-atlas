// Point d'entrée : charge les styles et les modules (chacun s'abonne à l'état), puis démarre.
import "./styles/polices.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/intro.css";
import "./styles/entete.css";
import "./styles/panneau.css";
import "./styles/globe.css";
import "./styles/fiche.css";
import "./styles/replay.css";

import { traduirePage } from "./lib/i18n.js";
import { etat, chargerAdresse, choisirContinent, montrerAdresse } from "./etat.js";
import { SAISON_EN_COURS } from "./donnees.js";
import { placerDepart, volArrivee } from "./globe/scene.js";
import { poserPays } from "./globe/pays.js";
import "./globe/marqueurs.js";
import { feuxDeDepart, sansIntro } from "./ui/decor.js";
import "./ui/entete.js";
import "./ui/panneau.js";
import "./ui/fiche.js";
import "./ui/replay.js";
import "./lib/analytics.js";

traduirePage();   // textes fixes du HTML (data-t)
const cible = await chargerAdresse({ premiere: true });
placerDepart();
setTimeout(poserPays, 60);   // laisse la page s'afficher avant le calcul des hexagones

// L'intro ne joue que sur l'adresse de base ; un lien vers une course, un replay ou une autre saison s'affiche tout de suite
if (cible.manche || cible.replay) {
  sansIntro();
  montrerAdresse(cible);
} else if (etat.saison.annee !== SAISON_EN_COURS) {
  sansIntro();
  volArrivee();
} else feuxDeDepart(volArrivee);

// Échap sans fiche ouverte : retire le filtre de continent
addEventListener("keydown", e => { if (e.key === "Escape" && !e.defaultPrevented && etat.continentFiltre) choisirContinent(etat.continentFiltre); });
