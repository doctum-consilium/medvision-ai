"""Tests du pré-calcul de l'exemple de l'accueil (assemblage pur, sans réseau)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from scripts import precalculer_exemple_accueil as module  # noqa: E402
from scripts.precalculer_exemple_accueil import SOURCE_JEU, assembler_exemple  # noqa: E402

ECHANTILLON = {"sample_id": "sample-x", "label": "NORMAL"}


def _lecture(nom: str, classe: str, confiance: float) -> dict:
    autre = 1.0 - confiance
    return {
        "model_name": nom,
        "predicted_class": classe,
        "confidence": confiance,
        "probabilities": {classe: confiance, "AUTRE": autre},
    }


def _segmentation() -> dict:
    return {
        "results": [
            {
                "model_name": "unet_multitask",
                "segmentation": {
                    "preprocessed_png": "aW1hZ2U=",
                    "mask_prob_png": "bWFzcXVl",
                    "threshold": 0.5,
                    "mask_foreground_ratio": 0.08736,
                },
            }
        ]
    }


def _assembler(classification: dict, segmentation: dict) -> dict:
    return assembler_exemple(
        sample=ECHANTILLON,
        classification=classification,
        segmentation=segmentation,
        version_registre="v1",
        api="https://exemple/api",
        genere_le="2026-12-05T00:00:00+00:00",
    )


def test_un_modele_en_erreur_est_ecarte_sans_inventer_de_resultat():
    classification = {
        "results": [
            _lecture("a", "NORMAL", 0.9),
            {"model_name": "b", "error": "Modèle indisponible"},
        ]
    }
    exemple = _assembler(classification, _segmentation())
    assert [m["nom"] for m in exemple["modeles"]] == ["a"]


def test_aucun_modele_qui_repond_refuse_de_produire_un_exemple():
    classification = {"results": [{"model_name": "a", "error": "x"}]}
    with pytest.raises(ValueError, match="aucun modèle"):
        _assembler(classification, _segmentation())


def test_segmentation_absente_refuse_de_produire_un_exemple():
    segmentation = {"results": [{"model_name": "unet_multitask", "error": "boom"}]}
    with pytest.raises(ValueError, match="segmentation indisponible"):
        _assembler({"results": [_lecture("a", "NORMAL", 0.9)]}, segmentation)


def test_le_document_cite_la_source_et_arrondit_les_mesures():
    exemple = _assembler({"results": [_lecture("a", "NORMAL", 0.912345)]}, _segmentation())
    assert exemple["source"] == SOURCE_JEU
    assert exemple["source"]["licence"] == "CC BY 4.0"
    assert exemple["modeles"][0]["confiance"] == 0.9123
    assert exemple["part_poumon"] == 0.0874
    assert exemple["etiquette_jeu"] == "NORMAL"
    json.dumps(exemple)  # sérialisable tel quel


def test_requete_refuse_un_schema_autre_que_http() -> None:
    """Une adresse file:// ne doit jamais être ouverte par le script."""
    import urllib.request

    with pytest.raises(ValueError, match="schéma"):
        module._requete(urllib.request.Request("file:///etc/passwd"))
