// Classement complet d'une course : replié derrière un petit bouton de la fiche, chargé seulement si on l'ouvre.
import { classementCourse } from "../donnees.js";
import { couleurEq } from "../lib/constantes.js";
import { esc } from "../lib/format.js";
import { t, nombre } from "../lib/i18n.js";

export const htmlBoutonClassement = () => `<button class="voir-classement" aria-expanded="false">${t("classement.voir")}</button>`;

/** Lignes [place ou issue, code, nom, eqId, écart (temps, ou nombre de tours de retard), points], voir scripts/resultats.py. */
const htmlLignes = lignes => `<ol class="classement-course">${lignes.map(([place, , nom, eq, ecart, pts]) => {
  const classe = typeof place === "number";
  const texte = !classe ? t("classement." + place) : typeof ecart === "number" ? t("classement.tours", { n: ecart }) : esc(ecart);
  return `<li class="${classe ? "" : "non-classe"}" style="--eq:${couleurEq(eq)}"><span class="pos">${classe ? place : "–"}</span>
    <b>${esc(nom)}</b><span class="ecart">${texte}</span><span class="pts">${pts ? `+${nombre(pts)}` : ""}</span></li>`;
}).join("")}</ol>`;

export function brancherClassement(fiche, saison, manche) {
  const bouton = fiche.querySelector(".voir-classement");
  bouton?.addEventListener("click", async () => {
    let liste = fiche.querySelector(".classement-course");
    if (!liste) {
      const lignes = await classementCourse(saison, manche);
      if (!bouton.isConnected || fiche.querySelector(".classement-course")) return;   // autre fiche ouverte entre-temps, ou double clic
      bouton.closest(".resultat-saison").insertAdjacentHTML("afterend", htmlLignes(lignes));
      liste = fiche.querySelector(".classement-course");
      liste.hidden = true;
    }
    liste.hidden = !liste.hidden;
    bouton.setAttribute("aria-expanded", !liste.hidden);
    bouton.textContent = t(liste.hidden ? "classement.voir" : "classement.masquer");
  });
}
