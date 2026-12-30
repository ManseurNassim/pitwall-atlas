"""Graphique « tour par tour » de chaque course (OpenF1, 2023+), appelé par donnees.py.

- Les places à la fin de chaque tour viennent de l'ordre de passage sur la ligne (le flux « position » d'OpenF1 perd des
  changements en route et donne des places en double). S'il manque des tours à OpenF1, places officielles de Jolpica.
- Départ, nombre de tours, abandons et arrivée viennent du résultat officiel (resultats.py) : le graphique ne peut pas
  contredire le résultat affiché juste au-dessus.
"""
import datetime as dt

from commun import CACHE_API, CACHE_OPENF1 as OPENF1, lire_json
from resultats import disqualifie, issue


def lire(nom):
    """Fichier du cache Jolpica (data/api/<nom>.json), None s'il n'existe pas."""
    return lire_json(CACHE_API / f"{nom}.json")


def _lire(cle, t):
    return lire_json(OPENF1 / f"{cle}_{t}.json")


ECART_MAX = 1.5   # secondes : au-delà, l'heure de passage et la durée du tour se contredisent


def _passages(tours):
    """{tour: heure de passage sur la ligne à la fin de ce tour}, en secondes. Heures contradictoires : passage retiré."""
    debut = {t["lap_number"]: dt.datetime.fromisoformat(t["date_start"]).timestamp() for t in tours if t.get("date_start")}
    fin = {t["lap_number"]: debut[t["lap_number"]] + t["lap_duration"] for t in tours
           if t.get("lap_duration") and t["lap_number"] in debut}
    # Le premier tour n'a pas de durée fiable (départ arrêté) : pas comparé
    return {n: debut.get(n + 1, fin.get(n)) for n in {*fin, *(n - 1 for n in debut)}
            if n == 1 or n > 0 and not (n in fin and n + 1 in debut and abs(fin[n] - debut[n + 1]) > ECART_MAX)}


CHIFFRES = "-123456789abcdefghijklmnopqrstuvwxyz"   # une place = un caractère (10 → a, inconnue → -)


def compacter(course):
    """Places écrites en une chaîne par pilote : fichiers deux fois plus légers (dépliés par src/donnees.js)."""
    return course | {"pilotes": [p | {"pos": "".join(CHIFFRES[v or 0] for v in p["pos"])} for p in course["pilotes"]]}


def deplier(course):
    return course | {"pilotes": [p | {"pos": [CHIFFRES.index(v) or None for v in p["pos"]]} for p in course["pilotes"]]}


def tours_courus(x, passages):
    """Tours terminés. L'API note parfois 0 pour un pilote disqualifié après l'arrivée : on compte alors ses passages."""
    return x["tours"] or (max(passages, default=0) if disqualifie(x) else 0)


def session_de(annee, course):
    """Clé OpenF1 de la course, ou None. OpenF1 garde aussi des courses annulées, sans données : la première remplie."""
    jour = dt.date.fromisoformat(course["date"])
    for s in lire_json(OPENF1 / f"sessions_{annee}.json", []):
        # Même jour à ±1 près (Las Vegas : samedi soir local = dimanche UTC)
        if s.get("date_start") and abs((dt.date.fromisoformat(s["date_start"][:10]) - jour).days) <= 1 \
                and _lire(s["session_key"], "laps") and _lire(s["session_key"], "drivers"):
            return s["session_key"]
    return None


def lire_passages(cle, officiels):
    """{code: {tour: heure de passage}} d'après OpenF1."""
    numero, tours = {d["name_acronym"]: d["driver_number"] for d in _lire(cle, "drivers")}, _lire(cle, "laps")
    return {x["code"]: _passages([t for t in tours if t["driver_number"] == numero.get(x["code"])]) for x in officiels}


def incomplete(cle, officiels):
    """OpenF1 a perdu ou mal daté des tours (hors dernier tour, donné par le résultat) : places à prendre ailleurs."""
    passages = lire_passages(cle, officiels)
    return any(n not in passages[x["code"]] for x in officiels for n in range(1, x["tours"]))


def _une_course(annee, manche, cle, officiels):
    arrets, passages = _lire(cle, "pit") or [], lire_passages(cle, officiels)
    numero = {d["name_acronym"]: d["driver_number"] for d in _lire(cle, "drivers")}
    officielles = lire(f"tours_{annee}_{manche}") or {}   # places officielles à chaque tour, seulement si OpenF1 est incomplet
    duree, stands = {x["code"]: tours_courus(x, passages[x["code"]]) for x in officiels}, {}
    for x in officiels:
        num = numero.get(x["code"])
        stands[x["code"]] = sorted({a["lap_number"] for a in arrets if a["driver_number"] == num and a.get("lap_number")})
    places = {x["code"]: [] for x in officiels}
    for n in range(1, officiels[0]["tours"] + 1):
        en_course = [x["code"] for x in officiels if duree[x["code"]] >= n]
        if officielles:
            for c in en_course:
                places[c].append(officielles.get(c, {}).get(str(n)) or (places[c][-1] if places[c] else None))
            continue
        # Heure manquante (rare) : on garde l'ordre du tour précédent en se calant juste derrière la même voiture
        heure, precedente = {}, 0
        for c in sorted(en_course, key=lambda c: places[c][-1] if places[c] else 99):
            heure[c] = precedente = passages[c].get(n) or precedente + 1e-3
        for i, c in enumerate(sorted(en_course, key=heure.get), 1):
            places[c].append(i)
    return {"pilotes": [{"code": x["code"], "pos": [None, *places[x["code"]]], "arrets": stands[x["code"]]} for x in officiels]}


def finir(course, officiels):
    """Pose sur le graphique ce que dit le résultat officiel : départ, tours, abandon, disqualification, arrivée."""
    ligne = {p["code"]: p for p in course["pilotes"]}
    stands = len(officiels) - sum(x["grille"] == 0 for x in officiels)
    pilotes = []
    for x in officiels:
        if x["code"] not in ligne or issue(x) == "forfait":
            continue
        duree = x["tours"] or (len(ligne[x["code"]]["pos"]) - 1 if disqualifie(x) else 0)
        pos = ligne[x["code"]]["pos"][:duree + 1]
        stands += x["grille"] == 0
        pos[0] = x["grille"] or stands      # départ des stands : derrière toute la grille
        abandon = issue(x) == "abandon"
        if not abandon and len(pos) > 1:
            pos[-1] = x["place"]
        pilotes.append({"code": x["code"], "eq": x["eqId"], "pos": pos, "arrets": [a for a in ligne[x["code"]]["arrets"] if a <= duree],
                        "abandon": abandon, **({"disqualifie": True} if disqualifie(x) else {})})
    return {"tours": officiels[0]["tours"], "pilotes": pilotes}


def tour_par_tour(annee, courses, officiels):
    """{round: données du graphique} pour les manches de la saison couvertes par OpenF1."""
    sortie = {}
    for c in courses:
        cle = c["vainqueur"] and session_de(annee, c)
        if cle:
            sortie[c["round"]] = _une_course(annee, c["round"], cle, officiels[c["round"]])
    return sortie
