/* Après le build du site : une page par saison et par circuit, dans chaque langue (/ et /en/), à partir de dist/index.html.
   Le site reste le même partout ; seuls changent l'adresse, le titre, l'aperçu de partage et un texte pour les
   moteurs de recherche et les lecteurs d'écran (les mêmes informations que celles affichées par le globe).
   Écrit aussi les images de partage (scripts/images.mjs), sitemap.xml et robots.txt.
   Adresses lues côté navigateur par src/lib/adresse.js. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { imageCircuit, imageSaison, icone } from "./images.mjs";

const DIST = "dist";
const lire = f => JSON.parse(readFileSync(f, "utf8"));
const reglages = lire("src/config/reglages.json");
const circuitsBruts = lire("src/donnees/circuits.json"), index = lire("src/donnees/index.json");
const saisons = Object.fromEntries(index.saisons.map(a => [a, lire(`src/donnees/saisons/${a}.json`)]));
const SITE = reglages.site.adresse, modele = readFileSync(join(DIST, "index.html"), "utf8");

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const remplir = (texte, params) => texte.replace(/\{(\w+)\}/g, (_, k) => params[k]);
const ecrire = (chemin, contenu) => { const f = join(DIST, chemin); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, contenu); };
const LANGUES = Object.keys(reglages.langues), racine = l => (l === reglages.langue ? "" : `/${l}`);
const LANGUE_PAR_DEFAUT = "en";   // hreflang x-default : proposée à qui ne parle aucune des langues du site

const adresses = [];
function pagesDe(langue) {
  const { locale } = reglages.langues[langue], textes = lire(`src/config/textes.${langue}.json`).pages;
  const noms = langue === reglages.langue ? null : lire(`src/donnees/noms.${langue}.json`);
  const circuits = Object.fromEntries(Object.entries(circuitsBruts).map(([id, c]) => [id, { ...c, ...noms?.circuits[id] }]));
  const nomGP = gp => noms?.gp[gp]?.[0] ?? gp;
  const BASE = racine(langue), IMAGES = `partage${BASE}`;
  const nombre = x => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(x);

  const cheminCircuit = id => `/circuits/${id.replaceAll("_", "-")}/`;
  // Liens hors du parcours clavier : ce texte n'est pas visible quand le globe est là
  const lien = (chemin, texte) => `<a href="${BASE}${chemin}" tabindex="-1">${esc(texte)}</a>`;
  const liste = (elements, balise = "ul") => `<${balise}>${elements.map(e => `<li>${e}</li>`).join("")}</${balise}>`;
  const navigation = `<nav><h2>${textes.saisons}</h2>${liste(index.saisons.map(a => lien(`/${a}/`, remplir(textes.saison.h1, { annee: a }))))}
  <h2>${textes.circuits}</h2>${liste(Object.values(circuits).map(c => lien(cheminCircuit(c.id), c.nom)))}</nav>`;

  function page({ chemin, titre, description, h1, contenu = "", image }) {
    const url = SITE + BASE + chemin, img = `${SITE}/${IMAGES}/${image}`;
    const meta = (cle, valeur, attribut = "property") => `<meta ${attribut}="${cle}" content="${esc(valeur)}">`;
    const tete = [
      `<link rel="canonical" href="${url}">`,
      ...LANGUES.map(l => `<link rel="alternate" hreflang="${l}" href="${SITE}${racine(l)}${chemin}">`),
      `<link rel="alternate" hreflang="x-default" href="${SITE}${racine(LANGUE_PAR_DEFAUT)}${chemin}">`,
      `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`, `<link rel="apple-touch-icon" href="/icone.png">`,
      meta("og:type", "website"), meta("og:site_name", textes.nomSite), meta("og:locale", locale.replace("-", "_")), meta("og:url", url),
      meta("og:title", titre), meta("og:description", description), meta("og:image", img),
      meta("og:image:width", 1200), meta("og:image:height", 630), meta("og:image:alt", h1), meta("twitter:card", "summary_large_image", "name"),
      chemin === "/" ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: textes.nomSite, url })}</script>` : "",
      `<noscript><style>body{overflow:auto}body>:not(main){display:none!important}.texte-page{position:static;width:auto;height:auto;clip-path:none;padding:24px}</style></noscript>`,
    ].join("\n  ");
    const html = modele
      .replace(/<html lang="\w+">/, `<html lang="${langue}">`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(titre)}</title>`)
      .replace(/<meta name="description"[^>]*>/, () => meta("description", description, "name"))
      .replace("</head>", () => `  ${tete}\n</head>`)
      .replace("<body>", () => `<body${chemin === "/" ? "" : ' class="lien-direct"'}>\n  <main class="texte-page"><h1>${esc(h1)}</h1><p>${esc(description)}</p>${contenu}${navigation}</main>`);
    ecrire(join(BASE, chemin, "index.html"), html);
    adresses.push(url);
  }

  /* ---------- Accueil ---------- */
  page({ chemin: "/", ...textes.accueil, image: "accueil.jpg" });

  /* ---------- Saisons ---------- */
  for (const [annee, s] of Object.entries(saisons)) {
    const T = textes.saison, premier = s.pilotes[0], finie = s.courses.every(c => c.vainqueur);
    const tete = premier ? remplir(finie ? T.champion : T.leader, { nom: `${premier.prenom} ${premier.nom}`, pts: nombre(premier.pts) }) : T.aVenir;
    const classement = (lignes, nom) => liste(lignes.map(x => esc(remplir(T.classe, { nom: nom(x), pts: nombre(x.pts) }))), "ol");
    page({
      chemin: `/${annee}/`, titre: remplir(T.titre, { annee }), h1: remplir(T.h1, { annee }),
      description: remplir(T.description, { annee, tete, n: s.courses.length }), image: `${annee}.png`,
      contenu: (premier ? `<h2>${T.pilotes}</h2>${classement(s.pilotes, x => `${x.prenom} ${x.nom} (${x.equipe})`)}<h2>${T.equipes}</h2>${classement(s.constructeurs, x => x.nom)}` : "")
        + `<h2>${T.calendrier}</h2>${liste(s.courses.map(c => lien(cheminCircuit(c.id), nomGP(c.gp))
          + (c.vainqueur ? `, ${esc(remplir(T.vainqueur, { nom: `${c.vainqueur.prenom} ${c.vainqueur.nom}` }))}` : "")), "ol")}`,
    });
    ecrire(`${IMAGES}/${annee}.png`, imageSaison({ nombre, titre: remplir(T.image, { annee }), sousTitre: tete, pilotes: s.pilotes.slice(0, 5) }));
  }

  /* ---------- Circuits ---------- */
  for (const c of Object.values(circuits)) {
    const T = textes.circuit, roi = c.stats.topPilotes[0], palmares = c.historique.length > 0;
    const params = { ...c, km: nombre(c.km), premiere: c.stats.premiere };
    const nomFichier = c.id.replaceAll("_", "-");
    page({
      chemin: cheminCircuit(c.id), titre: remplir(T.titre, params), h1: remplir(T.h1, params),
      description: remplir(palmares ? T.description : T.descriptionNouveau, params), image: `${nomFichier}.png`,
      contenu: `<p>${esc(remplir(T.fiche, params))}</p><p>${esc(c.fait)}</p>`
        + (palmares ? `<h2>${T.palmares}</h2>${liste(c.historique.map(h => esc(remplir(T.gagnant, { ...h, nom: `${h.prenom} ${h.nom}` }))))}` : ""),
    });
    ecrire(`${IMAGES}/${nomFichier}.png`, imageCircuit({
      titre: c.nom, sousTitre: c.gp, svg: c.svg,
      details: [remplir(T.mesures, params), roi && roi.v > 1 ? remplir(T.roi, roi) : ""].filter(Boolean),
    }));
  }

}
LANGUES.forEach(pagesDe);

/* ---------- Moteurs de recherche ---------- */
ecrire("icone.png", icone(readFileSync("public/favicon.svg", "utf8")));
ecrire("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${adresses.map(u => `  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);
ecrire("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`pages : ${adresses.length} adresses et leurs images de partage`);
