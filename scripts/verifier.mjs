// Contrôle de cohérence, lancé avant chaque build (npm run verifier) :
// - toute clé de texte utilisée (t("…"), data-t*) existe dans les textes de chaque langue ;
// - les données générées ne référencent rien d'inconnu (circuit, écurie sans couleur, continent sans cadrage ni nom).
// Code de sortie 1 s'il y a une erreur ; les avertissements n'arrêtent pas le build.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const lire = f => JSON.parse(readFileSync(f, "utf8"));
const fichiers = (dossier, ext) => readdirSync(dossier, { recursive: true }).filter(f => f.endsWith(ext)).map(f => join(dossier, f));
const erreurs = [], avertissements = [];

/* ---------- Textes ---------- */
const langues = readdirSync("src/config").filter(f => /^textes\.\w+\.json$/.test(f));
const existe = (textes, cle) => cle.split(".").reduce((o, k) => o?.[k], textes) != null;
const sources = [...fichiers("src", ".js").map(f => readFileSync(f, "utf8")), readFileSync("index.html", "utf8")].join("\n");
const cles = new Set([
  ...[...sources.matchAll(/\bt\(\s*"([\w.]+)"/g)].map(m => m[1]),
  ...[...sources.matchAll(/data-t(?:-aria|-titre)?="([\w.]+)"/g)].map(m => m[1]),
].filter(cle => !cle.endsWith(".")));   // « "fiche." + nom » est construite à l'exécution : ignorée
/** Toutes les clés d'un fichier de textes (un pluriel ou une liste compte pour une clé). */
const toutes = (o, p = "") => Object.entries(o).flatMap(([k, v]) => typeof v === "string" || Array.isArray(v) || v.other ? [p + k] : toutes(v, p + k + "."));
const reference = new Set(langues.flatMap(f => toutes(lire(join("src/config", f)))));
for (const f of langues) {
  const textes = lire(join("src/config", f));
  for (const cle of reference) if (!existe(textes, cle) && !cles.has(cle)) erreurs.push(`${f} : clé présente dans une autre langue seulement « ${cle} »`);
  for (const cle of cles) if (!existe(textes, cle)) erreurs.push(`${f} : clé de texte manquante « ${cle} »`);
}

/* ---------- Données générées ---------- */
const equipes = lire("src/config/equipes.json"), reglages = lire("src/config/reglages.json");
const textesBase = lire(`src/config/textes.${reglages.langue}.json`);
const circuits = lire("src/donnees/circuits.json");
const equipesVues = new Set();
/** Même fichier dans la dernière version enregistrée (git), ou null : c'est ce qui est publié quand le robot tourne. */
const publie = f => {
  try { return JSON.parse(execFileSync("git", ["show", `HEAD:${f.replaceAll("\\", "/")}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; }
};
for (const f of fichiers("src/donnees/saisons", ".json")) {
  const s = lire(f);
  if (!s.courses.length) erreurs.push(`${f} : saison sans aucune course (le site ne pourrait pas s'ouvrir dessus)`);
  // Ce qui est affiché à deux endroits doit être identique : replay et classement, graphique et podium
  const etape = s.progression.at(-1), pts = Object.fromEntries(etape?.pilotes ?? []);
  if (etape && etape.round === s.courses.filter(c => c.vainqueur).at(-1).round)
    for (const p of s.pilotes) if (pts[p.code] !== p.pts) erreurs.push(`${f} : ${p.code} a ${pts[p.code]} points à la fin du replay, ${p.pts} au classement`);
  const perdus = publie(f)?.detailsDispo.filter(r => !s.detailsDispo.includes(r)) ?? [];
  if (perdus.length) erreurs.push(`${f} : graphique(s) déjà publié(s) qui disparaîtraient, manche(s) ${perdus.join(", ")}`);
  const complets = lire(f.replace("saisons", "resultats"));
  for (const c of s.courses.filter(c => c.vainqueur)) {
    const trois = complets[c.round]?.slice(0, 3).map(l => l[1]).join(), podium = c.vainqueur.podium.map(p => p.code).join();
    if (trois !== podium) erreurs.push(`${f}, manche ${c.round} : classement complet ${trois}, podium ${podium}`);
  }
  for (const round of s.detailsDispo) {
    const podium = s.courses.find(c => c.round === round).vainqueur.podium.map(p => p.code).join();
    const { pilotes } = lire(f.replace("saisons", "courses").replace(".json", `-${round}.json`));
    const graphique = pilotes.slice(0, 3).map(p => p.code).join();
    for (let tour = 1; pilotes.some(p => p.pos.length > tour); tour++) {
      // Dernier point d'un pilote exclu : c'est sa place officielle (pénalité, tours de retard), pas son rang en piste
      const places = pilotes.filter(p => p.pos.length - 1 > tour).map(p => p.pos[tour]).filter(v => v !== "-");
      if (new Set(places).size !== places.length) { erreurs.push(`${f}, manche ${round} : deux pilotes à la même place au tour ${tour}`); break; }
    }
    if (graphique !== podium) erreurs.push(`${f}, manche ${round} : le graphique finit sur ${graphique}, le podium est ${podium}`);
  }
  for (const c of s.courses) {
    if (!circuits[c.id]) erreurs.push(`${f} : circuit inconnu « ${c.id} » (ajouter sa fiche dans data/circuits_meta.json)`);
    c.vainqueur?.podium.forEach(p => equipesVues.add(p.eqId));
  }
  s.pilotes.forEach(p => equipesVues.add(p.eqId));
  s.constructeurs.forEach(e => equipesVues.add(e.id));
}
for (const id of equipesVues) if (!equipes[id]) avertissements.push(`écurie sans couleur dans src/config/equipes.json : « ${id} » (couleur par défaut utilisée)`);
for (const c of Object.values(circuits)) {
  if (!reglages.continents[c.continent]) erreurs.push(`continent sans cadrage dans reglages.json : « ${c.continent} »`);
  if (!textesBase.continents?.[c.continent]) erreurs.push(`continent sans nom dans les textes : « ${c.continent} »`);
}

for (const f of readdirSync("src/donnees").filter(f => f.startsWith("noms."))) {
  const { circuits: noms } = lire(join("src/donnees", f));
  for (const id of Object.keys(circuits)) if (!noms[id]) avertissements.push(`${f} : circuit sans traduction « ${id} » (affiché en français ; compléter data/i18n)`);
}

/* ---------- Bilan ---------- */
avertissements.forEach(a => console.warn("⚠", a));
erreurs.forEach(e => console.error("✗", e));
console.log(`vérification : ${cles.size} clés de texte, ${langues.length} langue(s), ${Object.keys(circuits).length} circuits, `
  + `${equipesVues.size} écuries — ${erreurs.length} erreur(s), ${avertissements.length} avertissement(s)`);
process.exit(erreurs.length ? 1 : 0);
