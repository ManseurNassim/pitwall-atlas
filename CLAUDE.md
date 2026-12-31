# F1 Atlas — globe F1 interactif

Projet perso, amateur (pas un produit) : globe 3D des circuits de F1 (saisons 2020 → en cours) : clic continent → zoom, clic circuit → fiche (tracé animé, résultat, graphique tour par tour, records, palmarès), replay animé de chaque saison. Vite + JavaScript (modules ES), sans framework. Données F1 récupérées au build (API Jolpica, OpenF1), jamais dans le navigateur.

Artifact : https://claude.ai/artifact/LrynXR8VouL1eJFWRg9Cjg — republier `dist-artifact/f1-atlas.html` sur CETTE url (paramètre `url`).

## Commandes

- `npm run dev` → http://localhost:5173 (rechargement à chaud). Aperçu : navigateur intégré sur cette adresse.
- `npm run donnees` → rafraîchit les API (Jolpica puis OpenF1 ; ~15 min la 1re fois, quelques secondes ensuite) et régénère `src/donnees/` (après chaque GP). Python : `python -m pip install -r requirements.txt`.
- `npm run lint` → ESLint (JS) + Ruff (Python). `npm run verifier` → cohérence textes/données (lancé automatiquement par les builds).
- `npm run build` → site statique `dist/`. `npm run build:artifact` → fichier unique pour l'Artifact.
- Mise à jour automatique : `.github/workflows/mise-a-jour.yml` (GitHub Actions, toutes les 3 h, et toutes les heures quand une course attend son résultat, voir `scripts/attente.py` : GitHub décale les tâches planifiées de plusieurs heures ; commit vide après 30 jours calmes, sinon GitHub coupe le robot à 60 jours) → données, lint, build ; commit seulement si les données ont changé. OpenF1 n'est jamais bloquant (refus pendant une séance en direct → repris au passage suivant) ; les résultats sont relus à chaque passage et tout en découle (`scripts/resultats.py`), donc une pénalité tardive corrige podium, classement complet, graphique et replay d'un coup ; une saison finie reste suivie 60 jours. Hébergement : Vercel branché sur le dépôt (`vercel.json`), qui republie à chaque commit, sur le nom de domaine de l'utilisateur. L'Artifact claude.ai n'est pas mis à jour par ce circuit : le republier à la main.

## Architecture (où mettre quoi)

```
data/config.json         réglages des scripts (saisons, tolérances géo, URLs et pauses des API…)
data/i18n/<langue>.json  traductions des DONNÉES (noms de GP, préfixes des noms courts, champ du nom des pays)
data/circuits_meta.json  fiche de chaque circuit (noms, km, tours, virages, anecdote, tracé, code pays)
scripts/commun.py        chemins, config, lire/écrire JSON, http_json (réessais, 404 = vide) — partagé par tous les scripts
scripts/fetch_api.py     Jolpica → data/api/ · scripts/fetch_openf1.py OpenF1 → data/openf1/ (non versionné)
scripts/geo.py           Shapely : pays allégés, pays d'un circuit, résolution h3, tracé → SVG
scripts/courses.py       progression du championnat (replay) + positions tour par tour
scripts/resultats.py     résultats officiels : seule source du podium, des points du replay et de l'arrivée des graphiques
scripts/secteurs.py      vrais secteurs, ligne de départ et sens de course (GPS) → data/secteurs.json
scripts/attente.py       une course attend-elle un résultat ? (passages horaires du robot)
scripts/donnees.py       orchestre tout → src/donnees/ (index, circuits, pays, saisons/, courses/)
scripts/pages.mjs        après le build du site : une page par saison et par circuit (titre, texte, aperçu de partage), sitemap, robots
scripts/images.mjs       images de partage 1200 × 630 (SVG → PNG)
scripts/verifier.mjs     contrôles de cohérence · scripts/artifact.mjs adapte le build au format Artifact

src/config/textes.<langue>.json  TOUS les textes de l'interface (t("cle"), data-t="cle" dans le HTML)
src/config/reglages.json         langue, durées, altitudes, couleurs du globe, cadrage des continents, dimensions
src/config/equipes.json          couleur de chaque écurie (clé = constructorId)
src/main.js            démarrage uniquement
src/etat.js            état + événements + actions. SEUL endroit qui modifie l'état
src/donnees.js         lecture des JSON + sélecteurs (mancheDuCircuit, mancheDeRound, manchesDuPays…)
src/globe/             scene.js (globe, caméra, vol()) · pays.js (hexagones, survol) · marqueurs.js (marqueurs, étiquettes, arcs)
src/ui/                entete · panneau · fiche · piste (tracé animé) · graphique-course · replay · decor (ciel, intro, annoncer())
src/lib/               i18n.js (t, traduirePage, dateCourte, nombre via Intl) · format.js (esc, pad, decompte, rejouer)
                       adresse.js (barre d'adresse et titre de la page ↔ écran affiché)
                       analytics.js (Vercel Analytics, sans cookie ni bandeau, site publié seulement ; replay compté comme une page /2024/replay/)
                       constantes.js (couleurEq, CONTINENTS, reglages, reduit, mobile, chaqueSeconde)
src/styles/            tokens.css (couleurs, polices de l'interface) + un .css par zone
```

Événements de `etat.js` : `saison`, `circuit`, `continent`, `survol`, `survolManches`, `vueGlobale`, `replay` (détail en tête du fichier).

## Règles de code (à chaque modification)

1. **Rien en dur** : texte affiché → `src/config/textes.<langue>.json` + `t()` ou `data-t` ; nombre de réglage, durée, couleur → `reglages.json` / `equipes.json` / `tokens.css` ; donnée F1 → `data/` puis build. Dates et nombres → `dateCourte()` / `nombre()` (Intl), jamais formatés à la main.
2. Flux à sens unique : un composant lit `etat`, s'abonne avec `ecouter()`, agit via une action de `etat.js`. Jamais un module qui touche le DOM d'un autre.
3. Pas de doublon : chercher d'abord dans `src/lib/`, `donnees.js` et `scripts/commun.py`. Ce qui sert deux fois y va.
4. Réutiliser l'existant : API du navigateur (Intl, IntersectionObserver…), bibliothèques de référence (Shapely, globe.gl) avant d'écrire du code maison.
5. Calculs lourds au build (`scripts/`), pas dans le navigateur.
6. Un fichier = une responsabilité, ~250 lignes max. Noms en français. Commentaires = le *pourquoi*.
7. Avant de livrer : `npm run lint` et `npm run build:artifact` (qui lance `verifier`) sans erreur.
8. Nouvelle dépendance : seulement si elle remplace du code maison ou est un standard (justifiée ici). Actuelles : globe.gl (3D), vite + vite-plugin-singlefile (build), eslint (contrôle JS), shapely (géométrie Python), ruff (contrôle Python), @resvg/resvg-js + police Titillium Web en paquet npm (images de partage, au build seulement), @fontsource (polices servies par le site, sans appel à Google).

## Ajouter une langue

Le site est en français (`/`) et en anglais (`/en/`) ; la langue vient de l'adresse (`src/lib/langue.js`). Les données restent en français, les autres langues remplacent les noms à l'affichage (`src/donnees/noms.<xx>.json`, généré).

Pour une langue de plus : `src/config/textes.<xx>.json` + import dans `src/lib/i18n.js` (`TEXTES`) ; `data/i18n/<xx>.json` (modèle : `en.json`) puis `python scripts/donnees.py` + import dans `src/donnees.js` ; `reglages.json → langues` ; `public/partage/<xx>/accueil.jpg`. Le bouton de l'en-tête est prévu pour deux langues. `npm run verifier` signale toute clé manquante.

Texte modifié en français → modifier aussi l'anglais. Nouveau circuit → ajouter aussi sa traduction dans `data/i18n/en.json`.

## Performance (budget à tenir)

- Poids : page initiale ≤ 750 Ko de code+données (hors librairie 3D, ~1,9 Mo en cache à part) ; Artifact ≤ 4 Mo. Vérifier après chaque build.
- Données : uniquement les champs affichés ; contours simplifiés au build ; saisons et courses chargées à la demande.
- Rendu : pas de `backdrop-filter` ni de filtre SVG animé ; résolution 3D plafonnée ; pause onglet caché ; surfaces invisibles en `visible: false`.
- Animations : CSS `transform`/`opacity` ; une boucle `requestAnimationFrame` par animation, arrêtée à la fermeture.

## Pièges connus (ne pas les redécouvrir)

- globe.gl : changer un accesseur (`hexPolygonColor`…) recalcule TOUTE la géométrie (≈ 2 s figé). Accesseurs posés une fois ; ensuite modifier directement les matériaux (`f.__threeObjHexPolygon.material`).
- Couche de survol : matériaux `depthWrite: false`, posée une seule fois sur les continents de toutes les saisons.
- Vols de caméra : toujours `vol()`, jamais `globe.pointOfView(pov, durée)` : globe.gl n'annule pas un vol en cours (saut visible).
- Clic sur un marqueur : le globe dessous reçoit aussi le clic ; `clicMarqueurRecent()` l'empêche de le traiter deux fois.
- Grand tour de saison : auto-rotation accélérée puis freinée (`tourDeGlobe`), la caméra prenant toujours le chemin le plus court.
- Artifact (fichier unique) : chargement à la demande impossible → alias `@chargement` ; noms de variables non minifiés (sinon faux positif « artifact-pr-review » du validateur) ; aucun appel réseau à l'exécution.
- `[hidden] { display: none !important }` dans base.css : sinon un composant `display: flex` reste visible malgré `hidden`.
- Hexagones : résolution 3, ou 4 pour un petit pays hôte (config) ; jamais plus fin.
- Le calendrier vient de l'API, jamais de la mémoire. Nouveau circuit → `data/circuits_meta.json`, puis `python scripts/secteurs.py` après sa première course ; nouveau nom de GP → `data/i18n/fr.json` (le build liste les noms non traduits).
- Sprints (2021+) : `sprint` = `{podium}` sur la manche (vide tant que le sprint n'est pas couru), `null` hors week-end sprint. Les points des sprints sont déjà dans les classements Jolpica.
- Tracé GeoJSON : son premier point n'est pas la ligne de départ, et le sens peut être inversé (Singapour) ; `data/secteurs.json` corrige. GPS : OpenF1 depuis 2023, archive TracingInsights avant. Circuit non mesuré = pas de secteurs affichés, jamais de limites inventées.
- Tracé d'époque différent (Sakhir 2020, Barcelone 2020-2022, Abou Dabi 2020, Singapour 2022) : `variantes` dans `data/circuits_meta.json`, puis `python scripts/secteurs.py`.
- OpenF1 perd ou date mal des tours sur certaines courses : `fetch_openf1.py` prend alors les places officielles de Jolpica (`data/api/tours_*`). Places écrites en une chaîne, un caractère par tour (`courses.py` → `compacter`).
- `verifier.mjs` bloque la publication si un graphique publié disparaît, si deux pilotes ont la même place au même tour, ou si podium, classement et replay se contredisent.
- Graphique tour par tour : le dernier point est la place officielle (OpenF1 ignore pénalités et disqualifications).
- Graphique tour par tour : 2023+ (OpenF1). OpenF1 garde des courses annulées sans données ; 404 = « aucune donnée ».
- Un circuit peut accueillir deux manches dans une saison (2020) : `cle` = `annee-round`. Adresses : `/2024/`, `/circuits/monaco/#2024-8` (année et manche toujours écrites), `/2024/#replay-5-12` (formats et anciens liens `#…` : `src/lib/adresse.js`).
- Étiquettes : seulement face caméra (`majEtiquettes`, minuterie, car les vols ne passent pas par les contrôles).
- Replay : on peut arriver à n'importe quelle étape (frise, flèches, lien) ; tout calcul de `etape()` part donc de `progression[index - 1]`, jamais de la dernière étape affichée.
- Nouvelle saison : ignorée tant que l'API n'a aucune course (début janvier), sinon le site se bloque sur l'intro.
- Replay + fiche : ouvrir un circuit pendant le replay ne l'arrête pas (pause, puis reprise à la fermeture ; `suspendreReplay` dans `etat.js`). La fiche et l'étape affichée restent toujours sur la même course. Un seul panneau : `#fiche` est déplacée dans `#replay-fiche` pendant le replay, jamais un second panneau à côté.
- Replay : le vainqueur s'allume immédiatement dans le classement (classe `vainqueur`), les barres suivent en 0,6 s ; ne pas rallonger ces transitions au-delà de la montée de caméra.
- Tests navigateur : ne pas importer les modules depuis la console après un rechargement à chaud (doublons) ; recharger avec `?r=N`.

## Charte graphique

Carbone `#101016`, rouge `#e10600`, blanc ; secteurs S1 rouge / S2 bleu / S3 jaune. Titillium Web (900 italique majuscule pour les titres), Roboto Mono pour les chiffres. Thème sombre unique. Ease `cubic-bezier(.2,.8,.2,1)`, respecter `prefers-reduced-motion`. Utilisable à 400 px. S'inspirer des habillages TV F1 et des cartes connues (Google/Apple Plans) pour les interactions.

## Économie de tokens (pour Claude)

- Ne lire que le fichier concerné (le tableau ci-dessus dit lequel) ; jamais `src/donnees/` ni `data/` en entier — échantillonner.
- Modifier avec Edit ; pour un script de modification long, l'écrire dans un fichier (les heredocs complexes cassent le shell).
- Vérification : une capture + la console ; le panneau navigateur caché fige les animations : vérifier l'état par le DOM (classes, textes) plutôt qu'à l'œil.
- Une fonctionnalité = un commit (message en français), puis cocher `ROADMAP.md`. Toutes les 2-3 fonctionnalités : `/revue-archi`.
