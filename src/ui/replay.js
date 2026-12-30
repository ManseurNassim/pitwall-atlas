/* Replay de saison : bouton ▶, annonce plein écran à chaque manche, classement animé des pilotes
   (barres qui montent, dépassements ▲▼, nouveau leader), carte du vainqueur, frise des manches (on s'y
   déplace en cliquant ou en glissant) et choix de la période à rejouer.
   La caméra et l'onde sur le circuit sont gérées par globe/scene.js et globe/marqueurs.js. */
import { etat, ecouter, mancheReplay, ouvrirCircuit, lancerReplay, pauseReplay, arreterReplay, allerEtape, choisirPeriode, survolerManches } from "../etat.js";
import { mancheDeRound } from "../donnees.js";
import { couleurEq, reduit, reglages } from "../lib/constantes.js";
import { esc, pad, rejouer } from "../lib/format.js";
import { t, nombre } from "../lib/i18n.js";
import { annoncer } from "./decor.js";
import { htmlPiste, animerPiste, arreterPiste } from "./piste.js";

const R = reglages.replay;
let nbLignes = R.lignesMax;
/** Nombre de lignes qui tiennent dans la place restante (recalculé à chaque manche : la carte du podium change de taille). */
const ajusterLignes = () => { nbLignes = Math.max(R.lignesMin, Math.min(R.lignesMax, Math.floor(barres.clientHeight / R.hauteurLigne))); };
const bouton = document.getElementById("bouton-replay");
const panneau = document.getElementById("replay");
const carte = document.getElementById("replay-carte");
const barres = panneau.querySelector(".replay-barres"), frise = panneau.querySelector(".replay-frise");
const boitePiste = panneau.querySelector(".replay-piste");
const boutonPause = panneau.querySelector(".pause"), curseur = panneau.querySelector(".replay-curseur input");
const choixDe = panneau.querySelector("select.de"), choixA = panneau.querySelector("select.a");
const lignes = new Map();   // code pilote → { el, pts }

bouton.onclick = () => lancerReplay();
panneau.querySelector(".precedent").onclick = () => allerEtape(etat.replay.index - 1);
panneau.querySelector(".suivant").onclick = () => allerEtape(etat.replay.index + 1);
curseur.oninput = () => allerEtape(Number(curseur.value));
// Début après la fin (ou l'inverse) : l'autre borne revient au bout de la saison
choixDe.onchange = () => { const de = Number(choixDe.value), a = etat.replay.a; choisirPeriode(de, de > a ? etat.saison.progression.length - 1 : a); };
choixA.onchange = () => { const a = Number(choixA.value), de = etat.replay.de; choisirPeriode(de > a ? 0 : de, a); };
boutonPause.onclick = pauseReplay;
panneau.querySelector(".quitter").onclick = arreterReplay;
// Fiche complète de la course affichée, sans quitter le replay : bouton « Détails » ou clic sur le tracé
panneau.addEventListener("click", e => { if (e.target.closest(".details, .replay-piste")) ouvrirCircuit(mancheReplay()); });
addEventListener("keydown", e => {
  if (!etat.replay || e.defaultPrevented) return;   // déjà traité par la fiche ouverte
  if (e.key === "Escape") { e.preventDefault(); arreterReplay(); }
  if (e.target.closest?.("select, button")) return;   // touches déjà utilisées par l'élément choisi
  if (e.key === " ") { e.preventDefault(); pauseReplay(); }
  if (e.target !== curseur && (e.key === "ArrowRight" || e.key === "ArrowLeft")) allerEtape(etat.replay.index + (e.key === "ArrowRight" ? 1 : -1));
});

const mancheDe = etape => mancheDeRound(etat.saison, etape.round);

/** Fait défiler un nombre de son ancienne à sa nouvelle valeur (compteur de points). */
function compter(el, de, a) {
  if (reduit || de === a) { el.textContent = nombre(a); return; }
  const t0 = performance.now(), duree = R.dureeCompteur;
  (function image(maintenant) {
    const k = Math.min(1, (maintenant - t0) / duree), v = de + (a - de) * (1 - (1 - k) ** 3);
    el.textContent = k < 1 ? Math.round(v) : nombre(a);
    if (k < 1) requestAnimationFrame(image);
  })(t0);
}

function preparer() {
  const P = etat.saison.progression, codes = new Map();
  P.forEach(e => e.pilotes.forEach(([code, , eq]) => codes.set(code, eq)));
  barres.innerHTML = ""; lignes.clear();
  for (const [code, eq] of codes) {
    const el = document.createElement("div");
    el.className = "ligne-replay";
    el.style.setProperty("--eq", couleurEq(eq));
    el.innerHTML = `<span class="pos"></span><span class="code" data-win="${t("replay.win")}">${esc(code)}<i class="delta"></i></span><span class="rail"><i></i></span><b class="pts mono">0</b>`;
    barres.append(el);
    lignes.set(code, { el, pts: 0 });
  }
  frise.innerHTML = P.map(() => "<i></i>").join("");
  curseur.max = P.length - 1;
  choixDe.innerHTML = choixA.innerHTML = P.map((e, i) => `<option value="${i}">R${pad(e.round)} ${esc(mancheDe(e).gpCourt)}</option>`).join("");
  afficherPeriode();
  panneau.querySelector(".annee").textContent = etat.saison.annee;
}

function afficherPeriode() {
  choixDe.value = etat.replay.de; choixA.value = etat.replay.a;
}

function afficherPause() {
  const { pause, fini } = etat.replay;
  boutonPause.textContent = fini ? "↻" : pause ? "▶" : "❚❚";
}

/** Pose chaque pilote à son rang ; ceux qui ne tiennent pas dans la hauteur disponible sont cachés. */
function placerLignes() {
  const rang = new Map(etat.saison.progression[etat.replay.index].pilotes.map(([code], i) => [code, i]));
  ajusterLignes();
  for (const [code, { el }] of lignes) {
    const i = rang.get(code) ?? 99;
    el.style.transform = `translateY(${Math.min(i, nbLignes) * R.hauteurLigne}px)`;
    el.classList.toggle("hors", i >= nbLignes);
  }
}

function tracer(m) {
  boitePiste.innerHTML = htmlPiste(m);
  animerPiste(boitePiste.querySelector(".piste"));
}

function etape() {
  const { index, de, a } = etat.replay, e = etat.saison.progression[index], m = mancheDe(e);
  // Comparaison avec la manche d'avant dans le calendrier, pas avec la dernière affichée : on peut arriver ici par la frise
  const avant = etat.saison.progression[index - 1]?.pilotes, rangAvant = new Map(avant?.map(([code], i) => [code, i]));
  const max = e.pilotes[0][1] || 1;
  const rang = new Map(e.pilotes.map(([code], i) => [code, i]));
  placerLignes();
  if (!etat.circuitActif) annoncer(esc(m.gpCourt), t("replay.annonce", { round: pad(m.round), total: etat.saison.manches.length }));
  for (const [code, l] of lignes) {
    const i = rang.get(code) ?? 99, ligne = e.pilotes[i];
    const pts = ligne ? ligne[1] : l.pts;
    // Flèche de dépassement : places gagnées (▲) ou perdues (▼) depuis la manche précédente, dans le top 10
    const delta = i < nbLignes && rangAvant.has(code) ? rangAvant.get(code) - i : 0;
    const badge = l.el.querySelector(".delta");
    badge.className = "delta" + (delta > 0 ? " gain" : delta < 0 ? " perte" : "");
    badge.textContent = delta ? (delta > 0 ? "▲" : "▼") + Math.abs(delta) : "";
    l.el.classList.toggle("tete", i === 0);
    // Le vainqueur de la manche s'allume tout de suite, sans attendre que les barres aient fini de bouger
    l.el.classList.toggle("vainqueur", code === m.vainqueur.code);
    l.el.querySelector(".pos").textContent = i < 99 ? pad(i + 1) : "";
    l.el.querySelector(".rail i").style.width = `${Math.max(1.5, pts / max * 100)}%`;
    if (ligne) l.el.style.setProperty("--eq", couleurEq(ligne[2]));   // transferts en cours de saison
    compter(l.el.querySelector(".pts"), l.pts, pts);
    l.pts = pts;
  }
  frise.querySelectorAll("i").forEach((p, i) => { p.className = i === index ? "ici" : i < de || i > a ? "hors" : i < index ? "fait" : ""; });
  curseur.value = index;
  curseur.setAttribute("aria-valuetext", m.gp);
  carte.classList.remove("finale");
  afficherPause();
  panneau.querySelector(".manche").innerHTML = `<span class="rd">R${pad(m.round)}</span> ${esc(m.gpCourt)}`;

  const v = m.vainqueur, enTete = e.pilotes[0][0];
  const nouveauLeader = avant && enTete !== avant[0][0];
  carte.style.setProperty("--eq", couleurEq(v.eqId));
  // Podium complet : P1 en grand (prénom + nom + écurie), P2 et P3 en dessous, chacun à sa couleur d'écurie
  const [, ...suivants] = v.podium;
  // Tracé du circuit en grand (même composant que la fiche : dessin puis secteurs S1/S2/S3)
  if (!etat.circuitActif) tracer(m);
  carte.innerHTML = `<span class="fond">${esc(v.code)}</span>
    <small>R${pad(m.round)} · ${esc(m.ville)}</small><button class="details">${t("replay.details")}</button><span class="lbl">${t("replay.vainqueur")}</span>
    <b>${esc(v.prenom)} ${esc(v.nom)}</b><em>${esc(v.equipe)}</em>
    <ol class="podium-replay">${suivants.map((p, i) => `<li style="--eq:${couleurEq(p.eqId)}"><i>P${i + 2}</i>${esc(p.nom)}</li>`).join("")}</ol>
    ${m.sprint?.podium.length ? `<span class="sprint-replay" style="--eq:${couleurEq(m.sprint.podium[0].eqId)}">${t("replay.sprint", { nom: esc(m.sprint.podium[0].nom) })}</span>` : ""}
    ${nouveauLeader ? `<span class="nouveau-leader">${t("replay.nouveauLeader", { code: enTete })}</span>` : ""}`;
  rejouer(carte, "entre");
  survolerManches(etat.saison.manches, false);
  survolerManches([m], true);
}

/** Fin d'une période choisie : le pilote qui y a marqué le plus de points. */
function finPeriode() {
  const P = etat.saison.progression, { de, a } = etat.replay;
  const depart = new Map(P[de - 1]?.pilotes.map(([code, pts]) => [code, pts]));
  const [code, gagnes, eq] = P[a].pilotes.map(([c, pts, e]) => [c, pts - (depart.get(c) || 0), e]).sort((x, y) => y[1] - x[1])[0];
  const p = etat.saison.pilotes.find(x => x.code === code);
  carte.style.setProperty("--eq", couleurEq(eq));
  carte.innerHTML = `<small>${t("replay.periode", { de: esc(mancheDe(P[de]).gpCourt), a: esc(mancheDe(P[a]).gpCourt) })}</small>
    <span class="lbl">${t("replay.plusDePoints")}</span>
    <b>${esc(p ? p.prenom + " " + p.nom : code)}</b><em>${t("replay.gagnes", { pts: nombre(gagnes) })}</em>`;
}

function finSaison() {
  const S = etat.saison, e = S.progression[S.progression.length - 1], [code, pts, eq] = e.pilotes[0];
  const p = S.pilotes.find(x => x.code === code);
  const termine = !S.prochain;
  carte.style.setProperty("--eq", couleurEq(eq));
  carte.innerHTML = `<small>${termine ? t("replay.saison", { annee: S.annee }) : t("replay.apres", { n: e.round })}</small>
    <span class="lbl">${t(termine ? "replay.champion" : "replay.leader")}</span>
    <b>${esc(p ? p.prenom + " " + p.nom : code)}</b><em>${t("replay.points", { pts: nombre(pts) })}</em>`;
}

function fin() {
  arreterPiste(boitePiste);
  const { de, a } = etat.replay;
  de === 0 && a === etat.saison.progression.length - 1 ? finSaison() : finPeriode();
  carte.classList.add("finale");
  rejouer(carte, "entre");
  afficherPause();
}

ecouter("replay", quoi => {
  if (quoi === "debut") {
    // Panneau affiché AVANT preparer() : le nombre de lignes du classement dépend de la place restante
    document.body.classList.add("en-replay");
    panneau.hidden = false;
    carte.classList.remove("finale"); carte.innerHTML = ""; boitePiste.innerHTML = "";
    preparer();
  }
  if (quoi === "etape") etape();
  if (quoi === "fin") fin();
  if (quoi === "pause") afficherPause();
  if (quoi === "periode") afficherPeriode();
  if (quoi === "arret") {
    arreterPiste(boitePiste);
    document.body.classList.remove("en-replay");
    panneau.hidden = true;
    survolerManches(etat.saison.manches, false);
  }
});

// Détails refermés : le résumé, caché pendant ce temps, est remis à jour (tracé de la course, lignes du classement)
ecouter("circuit", c => {
  if (!etat.replay || c) return;
  tracer(mancheReplay());
  placerLignes();
});
addEventListener("resize", () => { if (etat.replay) placerLignes(); });

ecouter("saison", () => {
  bouton.hidden = !etat.saison.progression?.length;
  bouton.querySelector(".annee").textContent = etat.saison.annee;
});
