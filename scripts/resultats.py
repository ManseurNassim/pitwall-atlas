"""Résultats officiels d'une saison (Jolpica) : SEULE source du podium, du résultat complet, de l'arrivée des graphiques
et des points du replay. Une pénalité tombée après coup corrige donc tout d'un coup, sans rien à rattraper."""
from collections import Counter, defaultdict

from commun import CACHE_API, lire_json


def code_pilote(d):
    return d.get("code") or d["familyName"][:3].upper()


def alleger(courses, cle):
    """{manche: [lignes]} : seulement les champs utilisés, une ligne par pilote, dans l'ordre officiel."""
    sortie = {}   # une course à cheval sur deux pages de l'API revient en deux morceaux
    for r in courses:
        sortie.setdefault(r["round"], []).extend({
            "id": x["Driver"]["driverId"], "code": code_pilote(x["Driver"]),
            "nom": x["Driver"]["familyName"], "prenom": x["Driver"]["givenName"],
            "equipe": x["Constructor"]["name"], "eqId": x["Constructor"]["constructorId"],
            "place": int(x["position"]), "classe": x["positionText"], "grille": int(x["grid"]), "tours": int(x["laps"]),
            "statut": x["status"], "temps": x.get("Time", {}).get("time") or "", "points": float(x["points"]),
        } for x in r[cle])
    return {r: sorted(lignes, key=lambda x: x["place"]) for r, lignes in sortie.items()}


def resultats(annee, quoi="resultats"):
    """{numéro de manche: [lignes]} ; `quoi` : « resultats » (course) ou « sprints »."""
    return {int(r): lignes for r, lignes in (lire_json(CACHE_API / f"{quoi}_{annee}.json") or {}).items()}


def disqualifie(ligne):
    return ligne["classe"] == "D" or ligne["statut"] == "Disqualified"   # l'API écrit l'un ou l'autre selon les courses


def classe(ligne):
    """Classé à l'arrivée (une place, pas un abandon, un forfait ou une disqualification)."""
    return ligne["classe"].isdigit() and not disqualifie(ligne)


def issue(ligne):
    """Pourquoi un pilote n'a pas de place (clé de texte « resultats.<issue> »), vide s'il est classé."""
    return "" if classe(ligne) else "disqualifie" if disqualifie(ligne) else "forfait" if ligne["classe"] == "W" else "abandon"


def classement_court(lignes):
    """[[place ou issue, code, nom, eqId, écart, points], …] pour l'affichage.
    Écart : temps, ou nombre de tours de retard (l'API donne parfois un temps trompeur à un pilote doublé)."""
    total = lignes[0]["tours"]
    return [[issue(x) or x["place"], x["code"], x["nom"], x["eqId"],
             (total - x["tours"] or x["temps"]) if classe(x) else 0, x["points"]] for x in lignes]


def progression(annee, jusqu_a):
    """[{round, pilotes: [[code, points, eqId], …]}] : championnat après chaque manche, calculé depuis les résultats.
    Égalité de points : le plus de victoires, puis de 2es places, etc. (règlement F1, sprints non comptés)."""
    sprints, points, places, equipe, etapes = resultats(annee, "sprints"), defaultdict(float), defaultdict(Counter), {}, []
    for manche, lignes in sorted(resultats(annee).items()):
        if manche > jusqu_a:
            break
        for x in sprints.get(manche, []) + lignes:
            points[x["code"]] += x["points"]
            equipe[x["code"]] = x["eqId"]
        for x in lignes:
            places[x["code"]][x["place"]] += classe(x)
        ordre = sorted(points, key=lambda c: (-points[c], [-places[c][p] for p in range(1, 25)]))
        etapes.append({"round": manche, "pilotes": [[c, points[c], equipe[c]] for c in ordre]})
    return etapes
