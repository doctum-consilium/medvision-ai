"""Pré-calcule l'exemple de l'accueil : une radiographie publique lue par les modèles.

L'accueil montre « plusieurs modèles côte à côte » sur UNE radiographie d'exemple. Les
résultats affichés sont de vrais résultats de l'API MedVision, calculés ici une fois, puis
servis comme fichier statique : le navigateur ne lance aucune inférence et ne parle à
aucun tiers pour afficher la page.

Usage::

    python scripts/precalculer_exemple_accueil.py \\
        --api https://api.medvision.doctumconsilium.com/api \\
        --sample-id sample-3f3b6e67bc

Le fichier produit (``frontend/public/exemple/vote-radiographie.json``) contient l'image
telle que vue par les modèles, la carte de probabilités du poumon, la prédiction de chaque
modèle de classification et la source citée du jeu de données.

POURQUOI une seule requête par appel et pas de boucle sur plusieurs images : l'API tourne
sur un petit pod CPU ; une rafale de prédictions lourdes le fait répondre 503.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

#: Identifiants des deux types d'analyse utilisés par l'exemple.
PROBLEME_CLASSIFICATION = "chest_xray"
PROBLEME_SEGMENTATION = "chest_xray_segmentation"

#: Source du jeu de données, citée telle quelle dans l'interface.
#: Licence relevée sur la page Kaggle du jeu (« License: CC BY 4.0 ») le 2026-12-05.
SOURCE_JEU = {
    "nom": "Chest X-Ray Images (Pneumonia)",
    "auteurs": "Kermany, Goldbaum, Cai et al.",
    "reference": "Cell 172(5):1122-1131, 2018",
    "donnees": "Mendeley Data, DOI 10.17632/rscbjbr9sj.2",
    "licence": "CC BY 4.0",
    "url_licence": "https://creativecommons.org/licenses/by/4.0/",
}

#: Nombre d'essais et pause entre deux essais quand l'API répond 502/503/504.
ESSAIS_MAX = 4
PAUSE_ENTRE_ESSAIS_S = 20
DELAI_REQUETE_S = 240

CHEMIN_SORTIE_DEFAUT = Path("frontend/public/exemple/vote-radiographie.json")


def assembler_exemple(
    *,
    sample: dict[str, str],
    classification: dict[str, Any],
    segmentation: dict[str, Any],
    version_registre: str,
    api: str,
    genere_le: str,
) -> dict[str, Any]:
    """Assemble le document servi à l'accueil à partir des deux réponses de l'API.

    Args:
        sample: ``{"sample_id", "label"}`` de la radiographie choisie.
        classification: Réponse de ``POST /api/predict`` pour la classification.
        segmentation: Réponse de ``POST /api/predict`` pour la segmentation du poumon.
        version_registre: Version du registre au moment du calcul.
        api: Adresse de l'API interrogée, gardée pour la traçabilité.
        genere_le: Horodatage ISO du calcul.

    Returns:
        Le document JSON : ``image_png``, ``masque_png`` (base64), ``modeles`` (un par
        modèle de classification qui a répondu) et ``source``.

    Raises:
        ValueError: Aucun modèle n'a répondu, ou la segmentation est absente — un
            exemple à moitié vide ne doit pas être publié.
    """
    modeles = [
        {
            "nom": resultat["model_name"],
            "classe": resultat["predicted_class"],
            "confiance": round(float(resultat["confidence"]), 4),
            "probabilites": {
                nom: round(float(valeur), 4)
                for nom, valeur in resultat["probabilities"].items()
            },
        }
        for resultat in classification["results"]
        if "error" not in resultat and "predicted_class" in resultat
    ]
    if not modeles:
        raise ValueError("aucun modèle de classification n'a répondu")

    resultat_segmentation = segmentation["results"][0]
    if "error" in resultat_segmentation or "segmentation" not in resultat_segmentation:
        raise ValueError(f"segmentation indisponible : {resultat_segmentation.get('error')}")
    bloc = resultat_segmentation["segmentation"]

    return {
        "genere_le": genere_le,
        "api": api,
        "version_registre": version_registre,
        "source": SOURCE_JEU,
        "etiquette_jeu": sample["label"],
        "image_png": bloc["preprocessed_png"],
        "masque_png": bloc["mask_prob_png"],
        "seuil": bloc["threshold"],
        "part_poumon": round(float(bloc["mask_foreground_ratio"]), 4),
        "modele_segmentation": resultat_segmentation["model_name"],
        "modeles": modeles,
    }


def _requete(requete: urllib.request.Request) -> bytes:
    """Envoie une requête en réessayant si l'API est momentanément indisponible.

    L'adresse vient de ``--api`` (outil lancé à la main par l'opérateur) : seuls
    ``http://`` et ``https://`` sont acceptés, ce qui écarte ``file://`` et autres schémas.
    """
    if not requete.full_url.startswith(("https://", "http://")):
        raise ValueError(f"schéma d'URL refusé : {requete.full_url.split(':', 1)[0]}")
    for essai in range(1, ESSAIS_MAX + 1):
        try:
            # Schéma vérifié ci-dessus ; l'URL est fournie par l'opérateur, pas par un utilisateur.
            with urllib.request.urlopen(requete, timeout=DELAI_REQUETE_S) as reponse:  # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
                return reponse.read()
        except urllib.error.HTTPError as exc:
            if exc.code not in (502, 503, 504) or essai == ESSAIS_MAX:
                raise
        time.sleep(PAUSE_ENTRE_ESSAIS_S)
    raise RuntimeError("inatteignable")  # pragma: no cover


def _formulaire(champs: list[tuple[str, str]], fichier: tuple[str, bytes] | None) -> tuple[bytes, str]:
    """Encode un formulaire multipart/form-data (stdlib seulement)."""
    frontiere = uuid.uuid4().hex
    morceaux: list[bytes] = []
    for nom, valeur in champs:
        morceaux.append(
            f'--{frontiere}\r\nContent-Disposition: form-data; name="{nom}"\r\n\r\n{valeur}\r\n'.encode()
        )
    if fichier is not None:
        nom_fichier, contenu = fichier
        morceaux.append(
            f'--{frontiere}\r\nContent-Disposition: form-data; name="file"; filename="{nom_fichier}"\r\n'
            "Content-Type: image/png\r\n\r\n".encode()
            + contenu
            + b"\r\n"
        )
    morceaux.append(f"--{frontiere}--\r\n".encode())
    return b"".join(morceaux), f"multipart/form-data; boundary={frontiere}"


def _predire(
    api: str,
    probleme: str,
    modeles: list[str],
    *,
    sample_id: str | None = None,
    image: bytes | None = None,
) -> dict[str, Any]:
    """Appelle ``POST /predict`` pour un type d'analyse."""
    champs = [("problem", probleme)] + [("model_names", nom) for nom in modeles]
    if sample_id is not None:
        champs.append(("sample_id", sample_id))
    corps, type_contenu = _formulaire(champs, ("radio.png", image) if image is not None else None)
    requete = urllib.request.Request(
        f"{api}/predict", data=corps, headers={"Content-Type": type_contenu}, method="POST"
    )
    return json.loads(_requete(requete))


def _lire_json(url: str) -> Any:
    return json.loads(_requete(urllib.request.Request(url)))


def main() -> int:
    """Interroge l'API, assemble l'exemple et l'écrit sur disque."""
    parseur = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parseur.add_argument("--api", required=True, help="Base de l'API, par exemple https://hôte/api")
    parseur.add_argument("--sample-id", required=True, help="Identifiant de la radiographie du jeu public")
    parseur.add_argument("--sortie", type=Path, default=CHEMIN_SORTIE_DEFAUT)
    args = parseur.parse_args()
    api = args.api.rstrip("/")

    registre = _lire_json(f"{api}/models")
    modeles_dispo = [
        nom
        for nom, meta in registre["problems"][PROBLEME_CLASSIFICATION]["models"].items()
        if meta["available"]
    ]
    liste = _lire_json(f"{api}/images?problem={PROBLEME_CLASSIFICATION}&page_size=48")
    sample = next((s for s in liste["items"] if s["sample_id"] == args.sample_id), None)
    if sample is None:
        print(f"échantillon introuvable dans les 48 premiers : {args.sample_id}", file=sys.stderr)
        return 1

    image = _requete(
        urllib.request.Request(
            f"{api}/images/{args.sample_id}/file?problem={PROBLEME_CLASSIFICATION}&thumb=false"
        )
    )
    classification = _predire(api, PROBLEME_CLASSIFICATION, modeles_dispo, sample_id=args.sample_id)
    segmentation = _predire(api, PROBLEME_SEGMENTATION, ["unet_multitask"], image=image)

    document = assembler_exemple(
        sample=sample,
        classification=classification,
        segmentation=segmentation,
        version_registre=registre["version"],
        api=api,
        genere_le=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    args.sortie.parent.mkdir(parents=True, exist_ok=True)
    args.sortie.write_text(json.dumps(document, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"écrit : {args.sortie} ({args.sortie.stat().st_size} octets, {len(document['modeles'])} modèles)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
