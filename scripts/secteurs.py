"""Vrais secteurs, ligne de départ et sens de course de chaque circuit → data/secteurs.json (versionné).

Usage : python scripts/secteurs.py   (après fetch_openf1.py ; à relancer pour un nouveau circuit ou un tracé modifié)
Principe : on prend la position GPS d'une voiture sur un tour rapide et le temps de chaque secteur. On en tire la
distance où finit chaque secteur, puis on superpose ce tour au tracé GeoJSON pour y trouver le départ et le sens.
GPS : OpenF1 depuis 2023, archive TracingInsights (GitHub, licence MIT) pour les saisons d'avant.
Un tracé d'époque différent d'aujourd'hui (circuits_meta.json → variantes) est dessiné avec le GPS lui-même.
Un circuit déjà mesuré n'est pas refait.
"""
import datetime as dt
from urllib.parse import quote

import numpy as np

from commun import CACHE_API, CACHE_OPENF1, CONFIG, DATA, SAISONS, ecrire_json, http_json, lire_json
from geo import plan
from resultats import resultats

FICHIER = DATA / "secteurs.json"
POINTS = 400              # finesse de la superposition (≈ 13 m sur un circuit de 5 km)
RESSEMBLANCE_MIN = 0.999  # en dessous, le relevé GPS est incomplet : on essaie une autre course
RESSEMBLANCE_VARIANTE = 0.97   # tracé d'époque : seulement pour l'orienter comme la carte


def distances(pts):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]


def boucle(pts):
    """Tracé fermé rééchantillonné à pas constant et centré, en nombres complexes (une rotation = un produit)."""
    pts = np.array([*pts, pts[0]], float)
    d = distances(pts)
    pas = np.linspace(0, d[-1], POINTS, endpoint=False)
    z = np.interp(pas, d, pts[:, 0]) + 1j * np.interp(pas, d, pts[:, 1])
    return z - z.mean()


def tour_openf1(annee, course):
    """(instants, positions, [durée S1, S2, S3]) du meilleur tour de la course, ou None."""
    cles = ("duration_sector_1", "duration_sector_2", "duration_sector_3")
    jour = dt.date.fromisoformat(course["date"])
    for s in lire_json(CACHE_OPENF1 / f"sessions_{annee}.json", []):
        if not s.get("date_start") or abs((dt.date.fromisoformat(s["date_start"][:10]) - jour).days) > 1:
            continue
        tours = [t for t in lire_json(CACHE_OPENF1 / f"{s['session_key']}_laps.json") or []
                 if t.get("date_start") and t.get("lap_duration") and all(t.get(c) for c in cles) and not t["is_pit_out_lap"]]
        if not tours:
            continue
        tour = min(tours, key=lambda t: t["lap_duration"])
        debut = dt.datetime.fromisoformat(tour["date_start"])
        bornes = [(debut + dt.timedelta(seconds=x)).strftime("%Y-%m-%dT%H:%M:%S") for x in (-1, tour["lap_duration"] + 2)]
        gps = sorted(http_json(f"{CONFIG['api']['openf1']}/location?session_key={s['session_key']}&driver_number={tour['driver_number']}"
                               f"&date>{bornes[0]}&date<{bornes[1]}", CONFIG["api"]["pauseOpenf1"]), key=lambda p: p["date"])
        if len(gps) > 100:
            instants = [(dt.datetime.fromisoformat(p["date"]) - debut).total_seconds() for p in gps]
            return instants, [(p["x"], p["y"]) for p in gps], [tour[c] for c in cles]
    return None


def tour_archive(annee, course):
    """Même chose pour une saison d'avant OpenF1 : meilleur tour du vainqueur."""
    pilote = resultats(annee)[int(course["round"])][0]["code"]
    dossier = f"{CONFIG['api']['archiveGps']}/{annee}/main/{quote(course['raceName'])}/Race/{pilote}"
    t = http_json(f"{dossier}/laptimes.json", 0)
    mesures = [x for x in zip(t["time"], t["lap"], t["s1"], t["s2"], t["s3"], strict=True) if "None" not in x]
    _, numero, *durees = min(mesures)
    tel = http_json(f"{dossier}/{int(numero)}_tel.json", 0)["tel"]
    return tel["time"], list(zip(tel["x"], tel["y"], strict=True)), durees


def lire_tour(annee, course):
    lu = (tour_openf1 if annee >= CONFIG["openf1Depuis"] else tour_archive)(annee, course)
    if not lu:
        return None
    t, xy, durees = lu
    instants = np.linspace(0, sum(durees), 5 * POINTS)
    pts = np.c_[np.interp(instants, t, [p[0] for p in xy]), np.interp(instants, t, [p[1] for p in xy])]
    d = distances(pts)
    return pts, [round(float(np.interp(fin, instants, d) / d[-1]), 3) for fin in np.cumsum(durees[:2])]


def superposer(pts, trace):
    """(ressemblance, sens, départ, rotation) de la meilleure superposition du tour GPS sur le tracé de la carte."""
    voiture, meilleur = boucle(pts), (0, 1, 0, 1)
    for sens in (1, -1):
        carte = boucle(trace[::sens])
        for i in range(POINTS):
            produit = np.vdot(voiture, np.roll(carte, -i))
            ressemblance = float(abs(produit) / (np.linalg.norm(voiture) * np.linalg.norm(carte)))
            if ressemblance > meilleur[0]:
                meilleur = ressemblance, sens, i / POINTS, produit / abs(produit)
    return meilleur


def mesurer(annee, course, trace):
    lu = lire_tour(annee, course)
    if not lu:
        return None
    ressemblance, sens, depart, _ = superposer(lu[0], trace)
    return {"secteurs": lu[1], "depart": depart, "sens": sens} if ressemblance >= RESSEMBLANCE_MIN else None


def mesurer_variante(annee, course, trace, repere):
    """Tracé d'époque dessiné par le GPS. `repere` : une course sur le tracé actuel, si l'autre est trop différent."""
    pts, secteurs = lire_tour(annee, course)
    ressemblance, _, _, rotation = superposer(lire_tour(annee, repere)[0] if repere else pts, trace)
    if ressemblance < RESSEMBLANCE_VARIANTE:
        raise SystemExit(f"{annee} {course['raceName']} : tracé d'époque impossible à orienter ({ressemblance:.3f})")
    z = boucle(pts) * rotation
    return {"secteurs": secteurs, "points": [[round(float(p.real)), round(float(p.imag))] for p in z]}


def main():
    mesures, meta = lire_json(FICHIER, {}), lire_json(DATA / "circuits_meta.json")
    traces = {f["properties"]["id"]: f["geometry"]["coordinates"] for f in lire_json(DATA / "f1-circuits.geojson")["features"]}
    for annee in reversed(SAISONS):
        courues = resultats(annee)
        calendrier = lire_json(CACHE_API / f"calendrier_{annee}.json") or {"RaceTable": {"Races": []}}
        courses = {r["round"]: r for r in calendrier["RaceTable"]["Races"]}
        for manche, course in courses.items():
            cid = course["Circuit"]["circuitId"]
            variante = next((v for v in meta[cid].get("variantes", []) if f"{annee}-{manche}" in v["courses"]), None)
            cle = f"{cid}@{variante['courses'][-1]}" if variante else cid
            if cle in mesures or int(manche) not in courues:
                continue
            trace = plan(traces[meta[cid]["geo"]])
            m = (mesurer_variante(annee, course, trace, courses.get(variante.get("repere"))) if variante else mesurer(annee, course, trace))
            if m:
                mesures[cle] = m
                print(annee, cle, m["secteurs"])
    ecrire_json(FICHIER, dict(sorted(mesures.items())), compact=False)
    print("ok :", len(mesures), "tracés mesurés")


if __name__ == "__main__":
    main()
