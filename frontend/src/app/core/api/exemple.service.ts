/**
 * Exemple pré-calculé de l'accueil (`/exemple/vote-radiographie.json`).
 *
 * POURQUOI un fichier statique et pas un appel à `/api/predict` : l'accueil est
 * la première chose que voit un visiteur. Cinq inférences sur un pod CPU
 * feraient attendre chaque visite, et une rafale de visiteurs saturerait
 * l'API. Les chiffres affichés restent de vrais résultats, calculés une fois
 * par le script de pré-calcul, et l'interface le dit.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import type { ExempleVote } from './api.types';

/** Même origine que la page : aucune requête vers un tiers. */
export const URL_EXEMPLE = '/exemple/vote-radiographie.json';

@Injectable({ providedIn: 'root' })
export class ExempleService {
  private readonly http = inject(HttpClient);

  /**
   * Lit l'exemple pré-calculé.
   *
   * @returns Le document de l'exemple.
   * @throws HttpErrorResponse Fichier absent ou illisible.
   */
  lire(): Promise<ExempleVote> {
    return firstValueFrom(this.http.get<ExempleVote>(URL_EXEMPLE));
  }
}
