/**
 * « Une radiographie, plusieurs lectures » : la promesse de l'accueil rendue visible.
 *
 * Au centre, une radiographie d'exemple d'un jeu de données public. Autour,
 * les modèles répondent un par un, chacun avec sa certitude. Puis un curseur
 * fait glisser la carte de chaleur ou la segmentation du poumon par-dessus
 * l'image.
 *
 * LES RÉSULTATS SONT RÉELS, PAS CALCULÉS ICI : ils viennent d'un fichier
 * pré-calculé avec l'API MedVision (voir `scripts/precalculer_exemple_accueil.py`).
 * La page le dit en toutes lettres — une démonstration qui laisserait croire à
 * un calcul en direct serait malhonnête, surtout sur un sujet médical.
 *
 * Le garde-fou « pour apprendre et comparer, jamais pour diagnostiquer » est
 * collé au résultat, pas seulement dans le pied de page.
 */
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { KeyValuePipe } from '@angular/common';

import type { ExempleVote, LectureModele } from '../../../core/api/api.types';
import { ExempleService } from '../../../core/api/exemple.service';
import { FR, nomClasse, nomModele } from '../../../core/i18n/libelles.fr';
import { RegistreStore } from '../../../core/state/registre.store';
import {
  SuperpositionSegmentationComponent,
  type VueSegmentation,
} from '../../../shared/superposition-segmentation.component';
import {
  enPourcent,
  phraseBilan,
  positionsEnCercle,
  repartition,
  sontUnanimes,
} from './vote-modeles.logic';

/** Délai entre deux réponses de modèles (millisecondes). */
export const PAUSE_ENTRE_REPONSES_MS = 650;

/** Rayon du cercle des modèles, en pourcentage de la scène. */
const RAYON_CERCLE = 39;

/** Part de l'image recouverte au départ, une fois tous les modèles répondus. */
const CURSEUR_INITIAL = 55;

/** Couche glissée par-dessus l'image. */
export type Couche = 'chaleur' | 'zone';

const PREFIXE_PNG = 'data:image/png;base64,';

@Component({
  selector: 'app-vote-modeles',
  standalone: true,
  imports: [SuperpositionSegmentationComponent, KeyValuePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vote-modeles.component.html',
  styleUrl: './vote-modeles.component.css',
})
export class VoteModelesComponent {
  readonly fr = FR.vote;
  readonly nomModele = nomModele;
  readonly nomClasse = nomClasse;
  readonly enPourcent = enPourcent;

  private readonly service = inject(ExempleService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly store = inject(RegistreStore);

  readonly exemple = signal<ExempleVote | null>(null);
  readonly echec = signal(false);

  /** Combien de modèles ont déjà répondu. */
  readonly reponses = signal(0);

  /** Modèle dont on lit le détail (clavier et toucher, pas seulement le survol). */
  readonly choisi = signal<string | null>(null);

  readonly couche = signal<Couche>('chaleur');
  readonly curseur = signal(0);

  /** Vrai pendant le balayage automatique, pour animer le déplacement du bord. */
  readonly balayage = signal(false);

  private minuteur: ReturnType<typeof setInterval> | null = null;

  readonly positions = computed(() =>
    positionsEnCercle(this.exemple()?.modeles.length ?? 0, RAYON_CERCLE),
  );

  readonly termine = computed(() => {
    const exemple = this.exemple();
    return exemple !== null && this.reponses() >= exemple.modeles.length;
  });

  /** Lectures déjà rendues, dans l'ordre d'arrivée. */
  readonly lectures = computed<LectureModele[]>(
    () => this.exemple()?.modeles.slice(0, this.reponses()) ?? [],
  );

  readonly bilan = computed(() => phraseBilan(repartition(this.lectures()), nomClasse));
  readonly desaccord = computed(() => this.termine() && !sontUnanimes(this.lectures()));

  readonly detail = computed(() => {
    const nom = this.choisi();
    return this.lectures().find((lecture) => lecture.nom === nom) ?? null;
  });

  readonly imageSrc = computed(() => PREFIXE_PNG + (this.exemple()?.image_png ?? ''));

  /** Vue du composant de superposition correspondant à la couche choisie. */
  readonly vue = computed<VueSegmentation>(() =>
    this.couche() === 'chaleur' ? 'probabilite' : 'superposition',
  );

  /** Bord de la couche : elle recouvre la gauche de l'image jusqu'à ce pourcentage. */
  readonly rognage = computed(() => `inset(0 ${100 - this.curseur()}% 0 0)`);

  readonly descriptionCurseur = computed(() =>
    this.fr.curseurValeur.replace('{pct}', String(this.curseur())),
  );

  readonly aideCouche = computed(() => {
    const exemple = this.exemple();
    if (!exemple) {
      return '';
    }
    return this.fr.coucheAide
      .replace('{seuil}', String(exemple.seuil))
      .replace('{part}', String(Math.round(exemple.part_poumon * 100)));
  });

  readonly source = computed(() => {
    const s = this.exemple()?.source;
    if (!s) {
      return '';
    }
    return this.fr.source
      .replace('{nom}', s.nom)
      .replace('{auteurs}', s.auteurs)
      .replace('{reference}', s.reference)
      .replace('{donnees}', s.donnees)
      .replace('{licence}', s.licence);
  });

  readonly intro = computed(() => {
    const lecteurs = String(this.exemple()?.modeles.length ?? 0);
    const total = this.store.totalDisponibles();
    // Tant que le registre n'est pas chargé, on n'annonce pas « 0 modèles ».
    if (total === 0) {
      return this.fr.introSansTotal.replace('{lecteurs}', lecteurs);
    }
    return this.fr.intro.replace('{total}', String(total)).replace('{lecteurs}', lecteurs);
  });

  readonly verite = computed(() => {
    const classe = this.exemple()?.etiquette_jeu;
    return classe ? this.fr.verite.replace('{classe}', nomClasse(classe)) : '';
  });

  readonly preCalcule = computed(() => {
    const exemple = this.exemple();
    if (!exemple) {
      return '';
    }
    const date = exemple.genere_le.slice(0, 10).split('-').reverse().join('/');
    return this.fr.preCalcule.replace('{date}', date).replace('{version}', exemple.version_registre);
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.arreter());
    void this.charger();
  }

  /** Relance la séquence : les modèles répondent de nouveau un par un. */
  rejouer(): void {
    this.arreter();
    this.reponses.set(0);
    this.choisi.set(null);
    this.curseur.set(0);
    this.balayage.set(false);
    this.demarrer();
  }

  /** Sélectionne (ou désélectionne) un modèle pour lire son détail. */
  choisir(nom: string): void {
    this.choisi.update((courant) => (courant === nom ? null : nom));
  }

  choisirCouche(couche: Couche): void {
    this.couche.set(couche);
  }

  /** Déplace le bord de la couche, à la souris, au toucher ou au clavier. */
  deplacerCurseur(valeur: string): void {
    this.balayage.set(false);
    this.curseur.set(Number(valeur));
  }

  private async charger(): Promise<void> {
    try {
      this.exemple.set(await this.service.lire());
    } catch {
      this.echec.set(true);
      return;
    }
    this.demarrer();
  }

  private demarrer(): void {
    const exemple = this.exemple();
    if (!exemple) {
      return;
    }
    if (this.mouvementReduit()) {
      // Pas d'animation pour qui n'en veut pas : tout est là d'emblée.
      this.reponses.set(exemple.modeles.length);
      this.curseur.set(CURSEUR_INITIAL);
      return;
    }
    this.minuteur = setInterval(() => {
      this.reponses.update((n) => n + 1);
      if (this.reponses() >= exemple.modeles.length) {
        this.arreter();
        this.balayage.set(true);
        this.curseur.set(CURSEUR_INITIAL);
      }
    }, PAUSE_ENTRE_REPONSES_MS);
  }

  private arreter(): void {
    if (this.minuteur !== null) {
      clearInterval(this.minuteur);
      this.minuteur = null;
    }
  }

  private mouvementReduit(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
