"""Dit si une course récente attend encore quelque chose (résultat, classement, sprint, tour par tour).

Usage : python scripts/attente.py   → affiche « oui » ou « non » (et l'écrit pour GitHub Actions).
Sert aux passages rapprochés du robot : sans course en attente, ils s'arrêtent là, sans solliciter les API.
"""
import datetime as dt
import os

from commun import CONFIG, SORTIE, lire_json

HEURE = dt.timedelta(hours=1)
FIN_COURSE = 1.5 * HEURE      # avant, inutile de demander un résultat
ABANDON = 72 * HEURE          # au-delà (course annulée, donnée jamais publiée), les passages normaux suffisent


def manque(saison, course, maintenant):
    """Ce qui manque encore pour cette course, ou None."""
    depart = dt.datetime.fromisoformat(f"{course['date']}T{course['heure'] or '14:00:00Z'}".replace("Z", "+00:00"))
    # Sprint : couru la veille de la course
    if course["sprint"] and not course["sprint"]["podium"] and depart - 24 * HEURE < maintenant < depart + ABANDON:
        return "sprint"
    if not depart + FIN_COURSE < maintenant < depart + ABANDON:
        return None
    if not course["vainqueur"]:
        return "résultat"
    if course["round"] not in [e["round"] for e in saison["progression"]]:
        return "classement"
    if depart.year >= CONFIG["openf1Depuis"] and course["round"] not in saison["detailsDispo"]:
        return "tour par tour"
    return None


def main():
    saison = lire_json(SORTIE / "saisons" / f"{lire_json(SORTIE / 'index.json')['enCours']}.json")
    maintenant = dt.datetime.now(dt.timezone.utc)
    attentes = [f"{c['gpCourt']} ({m})" for c in saison["courses"] if (m := manque(saison, c, maintenant))]
    print("oui : " + ", ".join(attentes) if attentes else "non")
    if sortie := os.environ.get("GITHUB_OUTPUT"):
        with open(sortie, "a", encoding="utf-8") as f:
            f.write(f"continuer={'oui' if attentes else 'non'}\n")


if __name__ == "__main__":
    main()
