/* Images de partage (1200 × 630, affichées par WhatsApp, Discord, X…) : dessinées en SVG, converties en PNG au build.
   Même charte que le site (src/styles/tokens.css) ; police Titillium Web fournie par un paquet npm. */
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const POLICES = ["700Bold/TitilliumWeb_700Bold", "700Bold_Italic/TitilliumWeb_700Bold_Italic", "400Regular/TitilliumWeb_400Regular"]
  .map(f => `node_modules/@expo-google-fonts/titillium-web/${f}.ttf`);
const equipes = JSON.parse(readFileSync("src/config/equipes.json", "utf8"));
const jetons = readFileSync("src/styles/tokens.css", "utf8");
const couleur = nom => jetons.match(new RegExp(`--${nom}:\\s*(#\\w+)`))[1];
const [FOND, FOND_2, TEXTE, TEXTE_2, ROUGE] = ["carbone", "carbone-3", "texte", "texte-2", "rouge"].map(couleur);

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const png = (svg, largeur) => new Resvg(svg, { fitTo: { mode: "width", value: largeur }, font: { fontFiles: POLICES, loadSystemFonts: false, defaultFontFamily: "Titillium Web" } }).render().asPng();
/** Texte réduit s'il dépasse la largeur disponible (≈ 0,56 × taille par lettre en capitales grasses). */
const texte = (x, y, taille, contenu, { fill = TEXTE, largeur = 1080, attributs = 'font-weight="700"', ancre = "start" } = {}) =>
  `<text x="${x}" y="${y}" font-size="${Math.min(taille, largeur / (contenu.length * .56))}" fill="${fill}" text-anchor="${ancre}" ${attributs}>${esc(contenu)}</text>`;
const TITRE = 'font-weight="700" font-style="italic"';

const cadre = contenu => png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" font-family="Titillium Web">
  <defs><radialGradient id="lueur" cx="85%" cy="10%" r="80%"><stop offset="0" stop-color="${ROUGE}" stop-opacity=".28"/><stop offset="1" stop-color="${ROUGE}" stop-opacity="0"/></radialGradient></defs>
  <rect width="1200" height="630" fill="${FOND}"/><rect width="1200" height="630" fill="url(#lueur)"/><rect width="12" height="630" fill="${ROUGE}"/>
  <g fill="${ROUGE}" transform="translate(74 48) skewX(-18)"><rect width="50" height="8" rx="2"/><rect x="8" y="13" width="38" height="8" rx="2"/><rect x="18" y="26" width="24" height="8" rx="2"/></g>
  <text x="136" y="80" font-size="36" fill="${TEXTE}" ${TITRE}>F1 <tspan fill="${ROUGE}">ATLAS</tspan></text>
  ${contenu}</svg>`, 1200);

export const imageSaison = ({ titre, sousTitre, pilotes }) => {
  const max = pilotes[0]?.pts || 1;
  return cadre(texte(60, 190, 92, titre.toUpperCase(), { attributs: TITRE }) + texte(62, 242, 32, sousTitre, { fill: TEXTE_2 })
    + pilotes.map((p, i) => {
      const y = 288 + i * 62, eq = equipes[p.eqId] || equipes._defaut;
      return texte(62, y + 33, 30, String(i + 1), { fill: TEXTE_2 }) + texte(104, y + 33, 32, p.nom.toUpperCase(), { largeur: 260 })
        + `<rect x="390" y="${y + 6}" width="620" height="34" rx="4" fill="${FOND_2}"/><rect x="390" y="${y + 6}" width="${620 * p.pts / max}" height="34" rx="4" fill="${eq}"/>`
        + texte(1140, y + 35, 34, String(p.pts).replace(".", ","), { ancre: "end" });
    }).join(""));
};

/** Nom long : coupé à l'espace ou au tiret qui équilibre le mieux les deux lignes. */
function deuxLignes(nom) {
  if (nom.length <= 14) return [nom];
  const coupes = [...nom.matchAll(/[ -]/g)].map(m => m.index + 1);
  if (!coupes.length) return [nom];
  const milieu = coupes.sort((a, b) => Math.abs(a - nom.length / 2) - Math.abs(b - nom.length / 2))[0];
  return [nom.slice(0, milieu).trim(), nom.slice(milieu)];
}

export const imageCircuit = ({ titre, sousTitre, svg, details }) => cadre(
  `<g transform="translate(590 145) scale(.56)" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <path d="${svg}" stroke="${FOND_2}" stroke-width="30"/><path d="${svg}" stroke="${ROUGE}" stroke-width="11"/></g>`
  + deuxLignes(titre.toUpperCase()).map((l, i, t) => texte(60, 330 - (t.length - 1 - i) * 66, 66, l, { attributs: TITRE, largeur: 520 })).join("") + texte(62, 382, 32, sousTitre, { fill: TEXTE_2, largeur: 520 })
  + details.map((d, i) => texte(62, 500 + i * 46, 32, d, { largeur: 520 })).join(""));

export const icone = svg => png(svg, 180);
