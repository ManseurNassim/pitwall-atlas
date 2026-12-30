"""Prépare les données du site dans src/donnees/ (importées par le code, embarquées au build Vite).

Sources (rien n'est écrit en dur ici) :
- data/config.json          réglages (saisons, tolérances, tailles…)
- data/i18n/<langue>.json   langue de base : noms de GP traduits, champ du nom des pays ; autres langues : noms → noms.<langue>.json
- data/circuits_meta.json   fiche de chaque circuit (noms, km, tours, virages, anecdote, tracé, code pays)
- data/api/, data/openf1/   caches des API (scripts/fetch_api.py, scripts/fetch_openf1.py)
- data/f1-circuits.geojson  tracés réels · data/ne50.geojson pays Natural Earth

Usage : python scripts/donnees.py   (ou npm run donnees, qui télécharge d'abord)
"""
from collections import Counter

from commun import CONFIG, DATA, SAISONS, SORTIE, TRADUCTIONS, ecrire_json, lire_json
from courses import compacter, deplier, finir, lire, tour_par_tour
from geo import cadrer, charger_pays, features_globe, pays_du_point, trace_svg
from resultats import classement_court, code_pilote, progression, resultats

META = {k: v for k, v in lire_json(DATA / "circuits_meta.json").items() if not k.startswith("_")}
TRACES = {f["properties"]["id"]: f["geometry"]["coordinates"] for f in lire_json(DATA / "f1-circuits.geojson")["features"]}
SECTEURS = lire_json(DATA / "secteurs.json", {})   # mesurés par secteurs.py
GP = TRADUCTIONS["gp"]
non_traduits = set()
gp_api = {}   # nom affiché → nom de l'API (sert aux autres langues)


def nom_gp(nom_api, defaut):
    """« Italian Grand Prix » → « Grand Prix d'Italie » (data/i18n). Nom inconnu : signalé, valeur de la fiche."""
    cle = nom_api if nom_api in GP else nom_api.replace(" Grand Prix", "")
    if cle not in GP:
        non_traduits.add(nom_api)
    return GP.get(cle, defaut)


def nom_court(gp):
    """« Grand Prix d'Italie » → « Italie » (préfixes listés dans data/i18n)."""
    return next((gp[len(p):] for p in TRADUCTIONS["prefixesCourts"] if gp.startswith(p)), gp)


def pilote(d):
    return {"nom": d["familyName"], "prenom": d["givenName"], "code": code_pilote(d)}


def podium_court(lignes):
    """Les 3 premiers d'une course : code, nom, écurie."""
    return [{k: x[k] for k in ("code", "nom", "eqId")} for x in lignes[:3]]


def vainqueur(lignes):
    return {**{k: lignes[0][k] for k in ("nom", "prenom", "code", "equipe", "eqId", "grille")}, "podium": podium_court(lignes)}


def dernier_classement(nom, cle):
    listes = (lire(nom) or {}).get("StandingsTable", {}).get("StandingsLists", [])
    return listes[-1][cle] if listes else []


def saison(annee, lieux):
    """Calendrier, résultats et classements d'une saison. `lieux` reçoit la position de chaque circuit couru."""
    cal = lire(f"calendrier_{annee}")
    if not cal:
        return None
    officiels, sprints = resultats(annee), resultats(annee, "sprints")
    courses = []
    for r in cal["RaceTable"]["Races"]:
        cid = r["Circuit"]["circuitId"]
        lieux[cid] = r["Circuit"]["Location"]
        gp = nom_gp(r["raceName"], META[cid]["gp"])
        gp_api[gp] = r["raceName"]
        manche = int(r["round"])
        arrivee = officiels.get(manche)
        courses.append({"round": manche, "id": cid, "date": r["date"], "heure": r.get("time"),
                        "gp": gp, "gpCourt": nom_court(gp), "vainqueur": vainqueur(arrivee) if arrivee else None,
                        # Ce qui était différent ce jour-là remplace la fiche du circuit : tracé d'époque, tours vraiment courus
                        **variante(annee, manche, cid), **({"tours": arrivee[0]["tours"]} if arrivee else {}),
                        # week-end sprint (annoncé par le calendrier) : podium du sprint, vide tant qu'il n'est pas couru
                        "sprint": {"podium": podium_court(sprints.get(manche, []))}
                        if "Sprint" in r or manche in sprints else None})
    pilotes = [{"pos": int(x["position"]), **pilote(x["Driver"]), "pts": float(x["points"]), "v": int(x["wins"]),
                "equipe": x["Constructors"][-1]["name"], "eqId": x["Constructors"][-1]["constructorId"]}
               for x in dernier_classement(f"pilotes_{annee}", "DriverStandings")]
    constructeurs = [{"pos": int(x["position"]), "nom": x["Constructor"]["name"], "id": x["Constructor"]["constructorId"],
                      "pts": float(x["points"]), "v": int(x["wins"])}
                     for x in dernier_classement(f"constructeurs_{annee}", "ConstructorStandings")]
    # Le classement général est publié un peu après le résultat : le replay attend la même manche que lui
    publie = (lire(f"pilotes_{annee}") or {}).get("StandingsTable", {}).get("StandingsLists") or [{"round": 0}]
    return {"courses": courses, "pilotes": pilotes, "constructeurs": constructeurs,
            "progression": progression(annee, int(publie[-1]["round"]))}


def variante(annee, manche, cid):
    """Fiche d'une course courue sur un tracé différent de l'actuel ({} le plus souvent)."""
    v = next((v for v in META[cid].get("variantes", []) if f"{annee}-{manche}" in v["courses"]), None)
    mesure = v and SECTEURS.get(f"{cid}@{v['courses'][-1]}")
    if not mesure:
        return {}
    return {"km": v["km"], "virages": v["virages"], "svg": cadrer(mesure["points"][::3]), "secteurs": mesure["secteurs"]}


def circuit(cid, loc):
    """Fiche d'un circuit : métadonnées, tracé SVG, palmarès (champs affichés seulement) et statistiques."""
    hist = sorted(({"annee": int(r["season"]), "prenom": r["Results"][0]["Driver"]["givenName"],
                    "nom": r["Results"][0]["Driver"]["familyName"], "equipe": r["Results"][0]["Constructor"]["name"],
                    "eqId": r["Results"][0]["Constructor"]["constructorId"], "grille": int(r["Results"][0]["grid"])}
                   for r in lire(f"vainqueurs_{cid}")["RaceTable"]["Races"]), key=lambda h: h["annee"], reverse=True)
    pilotes = Counter(f"{h['prenom']} {h['nom']}" for h in hist)
    equipes = Counter(h["equipe"] for h in hist)
    id_equipe = {h["equipe"]: h["eqId"] for h in hist}
    return {"id": cid, **{k: v for k, v in META[cid].items() if k != "variantes"}, "lat": float(loc["lat"]), "lng": float(loc["long"]),
            "svg": trace_svg(TRACES[META[cid]["geo"]], SECTEURS.get(cid)),
            "secteurs": SECTEURS.get(cid, {}).get("secteurs"), "historique": hist,
            "stats": {"editions": len(hist), "premiere": min((h["annee"] for h in hist), default=None),
                      "topPilotes": [{"nom": n, "v": v} for n, v in pilotes.most_common(CONFIG["stats"]["topPilotes"])],
                      "topEquipes": [{"nom": n, "id": id_equipe[n], "v": v} for n, v in equipes.most_common(CONFIG["stats"]["topEquipes"])],
                      "poleVictoire": round(100 * sum(h["grille"] == 1 for h in hist) / len(hist)) if hist else None,
                      "remontee": max(hist, key=lambda h: (h["grille"] == 0, h["grille"])) if hist else None}}


def noms_langue(trad):
    """Noms d'une autre langue : { gp: { nom de base: [nom complet, nom court] }, circuits: { id: champs remplacés } }."""
    def court(api):
        cle = api if api in trad["courts"] else api.replace(" Grand Prix", "")
        return trad["courts"].get(cle, cle)
    return {"gp": {gp: [api, court(api)] for gp, api in gp_api.items()}, "circuits": trad["circuits"]}


def details_courses(annee, courses):
    """Graphiques tour par tour. Une course déjà publiée le reste, même si le cache OpenF1 (non versionné) est perdu."""
    officiels = resultats(annee)
    details = tour_par_tour(annee, courses, officiels)
    for c in courses:
        publie = c["vainqueur"] and c["round"] not in details and lire_json(SORTIE / "courses" / f"{annee}-{c['round']}.json")
        if publie:
            details[c["round"]] = deplier(publie)
    return {r: finir(d, officiels[r]) for r, d in details.items()}


def main():
    saisons, lieux, details = {}, {}, {}
    for annee in SAISONS:
        s = saison(annee, lieux)
        if s and s["courses"]:   # calendrier pas encore publié (début janvier) : la saison attend, le site reste sur la précédente
            saisons[str(annee)] = s
            details[str(annee)] = details_courses(annee, s["courses"])

    circuits = {cid: circuit(cid, loc) for cid, loc in lieux.items()}
    pays = charger_pays()
    for c in circuits.values():
        p = pays_du_point(pays, c["lat"], c["lng"])
        c["continent"], c["paysNE"] = p["continent"], p["nom"]
        # Dernière saison où il est au calendrier : celle qu'ouvre son adresse /circuits/<nom>/
        c["derniere"] = max(a for a, s in saisons.items() if any(r["id"] == c["id"] for r in s["courses"]))
    for f in sorted((DATA / "i18n").glob("*.json")):
        if f.stem != CONFIG["langue"]:
            ecrire_json(SORTIE / f"noms.{f.stem}.json", noms_langue(lire_json(f)))
    hotes = {c["paysNE"] for c in circuits.values()}

    ecrire_json(SORTIE / "circuits.json", circuits)
    ecrire_json(SORTIE / "pays.json", {"type": "FeatureCollection", "features": features_globe(pays, hotes)})
    en_cours = next((a for a in sorted(saisons) if any(not c["vainqueur"] for c in saisons[a]["courses"])), max(saisons))
    # « maj » = date du dernier GP couru : elle ne change qu'avec une nouvelle course, donc la mise à jour
    # automatique quotidienne ne produit un changement (commit + republication) que lorsqu'il y a du nouveau.
    dernier_gp = max(c["date"] for s in saisons.values() for c in s["courses"] if c["vainqueur"])
    ecrire_json(SORTIE / "index.json", {"maj": dernier_gp, "saisons": sorted(saisons), "enCours": en_cours,
                                         "hotes": sorted(hotes), "continents": sorted({c["continent"] for c in circuits.values()})})
    for annee, contenu in saisons.items():
        ecrire_json(SORTIE / "resultats" / f"{annee}.json", {r: classement_court(x) for r, x in resultats(annee).items()})
        contenu["detailsDispo"] = sorted(details[annee])   # manches qui ont un graphique tour par tour
        ecrire_json(SORTIE / "saisons" / f"{annee}.json", contenu)
        for rnd, det in details[annee].items():
            ecrire_json(SORTIE / "courses" / f"{annee}-{rnd}.json", compacter(det))

    if non_traduits:
        print("⚠ noms de GP à traduire dans data/i18n :", sorted(non_traduits))
    taille = sum(f.stat().st_size for f in SORTIE.rglob("*.json")) / 1024
    print(f"src/donnees : {taille:.0f} Ko · saisons {', '.join(saisons)} · {len(circuits)} circuits · "
          f"{len(hotes)} pays hôtes · {sum(len(d) for d in details.values())} graphiques tour par tour")


if __name__ == "__main__":
    main()
