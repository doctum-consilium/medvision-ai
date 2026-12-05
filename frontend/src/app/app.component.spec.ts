/**
 * Tests de la coquille applicative.
 *
 * On vérifie ce qui est structurel et non négociable : l'avertissement
 * médical est toujours affiché, et la pastille de connexion reflète bien
 * l'état réel du flux (un flux coupé ne doit JAMAIS être présenté comme
 * connecté — c'est ce qui ferait croire à un écran à jour alors qu'il ne
 * l'est plus).
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';

import { AppComponent } from './app.component';
import { FR } from './core/i18n/libelles.fr';
import { SseService, type EtatFlux } from './core/realtime/sse.service';

/** Double du flux temps réel : aucun EventSource réel n'est ouvert en test. */
class SseFactice {
  readonly etatInterne = signal<EtatFlux>('connexion');
  readonly etat = this.etatInterne.asReadonly();
  readonly dernierEvenement = signal(null).asReadonly();
  demarrer(): void {
    /* rien : le test pilote l'état à la main */
  }
  arreter(): void {
    /* rien */
  }
}

describe('AppComponent', () => {
  let sse: SseFactice;

  beforeEach(async () => {
    sse = new SseFactice();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SseService, useValue: sse },
      ],
    }).compileComponents();
  });

  it('affiche en permanence l’avertissement médical', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const texte = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texte).toContain(FR.app.disclaimer);
  });

  it('annonce « connexion » au premier chargement, pas « reconnexion »', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    // Une page qui vient de s'ouvrir n'a rien perdu : parler de reconnexion
    // ferait croire à un incident dès le premier coup d'œil.
    expect(fixture.componentInstance.libelleFlux()).toBe(FR.app.connexion);
  });

  it('ne montre pas la pastille tant que la première connexion est en cours', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    // Une pastille grise « connexion… » au premier rendu ressemble à un incident.
    const pastille = (fixture.nativeElement as HTMLElement).querySelector('.etat-flux');
    expect(pastille?.classList).toContain('etat-flux-attente');
  });

  it('montre la pastille dès que le flux est connecté ou coupé', () => {
    const fixture = TestBed.createComponent(AppComponent);
    for (const etat of ['connecte', 'reconnexion'] as const) {
      sse.etatInterne.set(etat);
      fixture.detectChanges();
      const pastille = (fixture.nativeElement as HTMLElement).querySelector('.etat-flux');
      expect(pastille?.classList).not.toContain('etat-flux-attente');
    }
  });

  it('annonce « reconnexion » après une coupure du flux', () => {
    const fixture = TestBed.createComponent(AppComponent);
    sse.etatInterne.set('reconnexion');
    fixture.detectChanges();
    expect(fixture.componentInstance.libelleFlux()).toBe(FR.app.reconnexion);
  });

  it('annonce « connecté » dès que le flux est ouvert', () => {
    const fixture = TestBed.createComponent(AppComponent);
    sse.etatInterne.set('connecte');
    fixture.detectChanges();
    expect(fixture.componentInstance.libelleFlux()).toBe(FR.app.connecte);
  });
});
