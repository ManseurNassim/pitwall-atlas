"""Télécharge OpenF1 (api.openf1.org) : tours, positions, arrêts et pilotes de chaque course, dans data/openf1/.

Usage : python scripts/fetch_openf1.py
OpenF1 ne couvre que les saisons depuis data/config.json → openf1Depuis. Une course en cache n'est jamais
retéléchargée. Limite gratuite ~30 requêtes/minute : pause réglée par config → api.pauseOpenf1.
Jamais bloquant : OpenF1 peut refuser les requêtes (séance en direct, limite) ; une course manquée
(graphique tour par tour seulement) est simplement reprise au passage suivant.
"""
import datetime as dt

from commun import ANNEE_COURANTE, CACHE_API, CACHE_OPENF1, CONFIG, ecrire_json, http_json, lire_json
from courses import incomplete, session_de
from fetch_api import get
from resultats import resultats

API, PAUSE = CONFIG["api"]["openf1"], CONFIG["api"]["pauseOpenf1"]
TYPES = ("laps", "position", "pit", "drivers")


def completer():
    """Course où OpenF1 a perdu des tours : places officielles à chaque tour, prises chez Jolpica (une quinzaine d'appels)."""
    for annee in range(CONFIG["openf1Depuis"], ANNEE_COURANTE + 1):
        officiels = resultats(annee)
        for r in (lire_json(CACHE_API / f"calendrier_{annee}.json") or {"RaceTable": {"Races": []}})["RaceTable"]["Races"]:
            manche, fichier = int(r["round"]), CACHE_API / f"tours_{annee}_{r['round']}.json"
            cle = manche in officiels and not fichier.exists() and session_de(annee, r)
            if not cle or not incomplete(cle, officiels[manche]):
                continue
            tours = get(f"{annee}/{manche}/laps.json")["RaceTable"]["Races"]
            code, places = {x["id"]: x["code"] for x in officiels[manche]}, {}
            for tour in (t for morceau in tours for t in morceau["Laps"]):
                for x in tour["Timings"]:
                    places.setdefault(code[x["driverId"]], {})[tour["number"]] = int(x["position"])
            if places:
                print(f"{annee} {r['raceName']} : tours complétés par Jolpica")
                ecrire_json(fichier, places)


def main():
    maintenant = dt.datetime.now(dt.timezone.utc).isoformat()
    abandon = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=14)).isoformat()
    try:
        for annee in range(CONFIG["openf1Depuis"], ANNEE_COURANTE + 1):
            sessions = http_json(f"{API}/sessions?year={annee}&session_name=Race", PAUSE)
            ecrire_json(CACHE_OPENF1 / f"sessions_{annee}.json", sessions)
            for s in sessions:
                cle = s["session_key"]
                if (s.get("date_end") or "9") > maintenant or all((CACHE_OPENF1 / f"{cle}_{t}.json").exists() for t in TYPES):
                    continue
                print(f"{annee} {s['location']} ({cle})")
                for t in TYPES:
                    if not (CACHE_OPENF1 / f"{cle}_{t}.json").exists():
                        donnees = http_json(f"{API}/{t}?session_key={cle}", PAUSE)
                        # Réponse vide juste après la course : pas encore publiée, on redemandera (vide pour de bon = course annulée)
                        if donnees or s["date_end"] < abandon:
                            ecrire_json(CACHE_OPENF1 / f"{cle}_{t}.json", donnees)
    except RuntimeError as e:
        print(f"⚠ OpenF1 indisponible pour l'instant ({e}) : repris au prochain passage")
        return
    completer()
    print("ok")


if __name__ == "__main__":
    main()
