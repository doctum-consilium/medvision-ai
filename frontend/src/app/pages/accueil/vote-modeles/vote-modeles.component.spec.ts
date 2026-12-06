/**
 * Tests du vote des modèles sur l'accueil.
 *
 * Ce qui compte ici : les modèles répondent bien UN PAR UN, le garde-fou est
 * collé au résultat (dans le même bloc, pas dans le pied de page), le curseur
 * déplace réellement la couche, et rien dans la page n'appelle un tiers.
 */
import { fakeAsync, tick, TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import type { ExempleVote } from '../../../core/api/api.types';
import { ExempleService, URL_EXEMPLE } from '../../../core/api/exemple.service';
import { FR } from '../../../core/i18n/libelles.fr';
import { PAUSE_ENTRE_REPONSES_MS, VoteModelesComponent } from './vote-modeles.component';

/** PNG 1×1 : assez pour que le navigateur décode quelque chose. */
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function lecture(nom: string, classe: string, confiance: number) {
  return { nom, classe, confiance, probabilites: { NORMAL: 0.5, PNEUMONIA: 0.5 } };
}

const EXEMPLE: ExempleVote = {
  genere_le: '2026-12-05T13:18:05+00:00',
  version_registre: 'abc123',
  source: {
    nom: 'Jeu public',
    auteurs: 'Auteurs',
    reference: 'Revue 1(1)',
    donnees: 'Dépôt de données',
    licence: 'CC BY 4.0',
    url_licence: 'https://creativecommons.org/licenses/by/4.0/',
  },
  etiquette_jeu: 'NORMAL',
  image_png: PNG_1X1,
  masque_png: PNG_1X1,
  seuil: 0.5,
  part_poumon: 0.09,
  modele_segmentation: 'unet',
  modeles: [
    lecture('baseline', 'NORMAL', 0.71),
    lecture('optimized', 'PNEUMONIA', 0.53),
    lecture('densenet121', 'NORMAL', 0.95),
  ],
};

function monter(reduit: boolean): ComponentFixture<VoteModelesComponent> {
  spyOn(window, 'matchMedia').and.callFake(
    (requete: string) => ({ matches: reduit && requete.includes('reduce') }) as MediaQueryList,
  );
  const fixture = TestBed.createComponent(VoteModelesComponent);
  return fixture;
}

describe('VoteModelesComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [VoteModelesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ExempleService, useValue: { lire: () => Promise.resolve(EXEMPLE) } },
      ],
    });
  });

  function texte(fixture: ComponentFixture<unknown>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function noeudsVisibles(fixture: ComponentFixture<unknown>): number {
    return (fixture.nativeElement as HTMLElement).querySelectorAll('.noeud-visible').length;
  }

  it('fait répondre les modèles un par un', fakeAsync(() => {
    const fixture = monter(false);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(0);

    tick(PAUSE_ENTRE_REPONSES_MS);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(1);

    tick(PAUSE_ENTRE_REPONSES_MS);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(2);

    tick(PAUSE_ENTRE_REPONSES_MS);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(3);
    expect(fixture.componentInstance.termine()).toBeTrue();
  }));

  it('montre tout d’emblée à qui préfère les mouvements réduits', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(3);
  }));

  it('colle le garde-fou au résultat, dans le même bloc', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const resultat = (fixture.nativeElement as HTMLElement).querySelector('.resultat');
    expect(resultat).not.toBeNull();
    // Dans le bloc du résultat — et non dans le seul pied de page de l'appli.
    expect(resultat?.querySelector('.garde')?.textContent).toContain(
      'jamais pour diagnostiquer',
    );
    expect(resultat?.textContent).toContain(FR.vote.garde);
  }));

  it('dit que les modèles ne sont pas d’accord, avec les vrais décomptes', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const t = texte(fixture);
    expect(t).toContain('2 modèles sur 3 lisent « Normal », 1 lit « Pneumonie ».');
    expect(t).toContain(FR.vote.bilanDesaccord);
    expect(t).toContain('étiquetée « Normal »');
  }));

  it('dit que le résultat est pré-calculé et cite la licence', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const t = texte(fixture);
    expect(t).toContain('pré-calculé');
    expect(t).toContain('05/12/2026');
    expect(t).toContain('CC BY 4.0');
  }));

  it('déplace la couche quand on bouge le curseur', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const racine = fixture.nativeElement as HTMLElement;
    const curseur = racine.querySelector<HTMLInputElement>('input[type="range"]');
    expect(curseur).not.toBeNull();
    curseur!.value = '20';
    curseur!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(racine.querySelector<HTMLElement>('.couche')?.style.clipPath).toContain('80%');
    expect(curseur!.getAttribute('aria-valuetext')).toBe('20 % de l’image recouverte');
  }));

  it('bascule entre la carte de chaleur et la segmentation', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(fixture.componentInstance.vue()).toBe('probabilite');
    fixture.componentInstance.choisirCouche('zone');
    expect(fixture.componentInstance.vue()).toBe('superposition');
  }));

  it('rend chaque modèle atteignable au clavier, et lit son détail', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const boutons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      '.noeud-bouton',
    );
    expect(boutons.length).toBe(3);
    boutons[2].click();
    fixture.detectChanges();
    expect(texte(fixture)).toContain('DenseNet121 — Probabilités');
    expect(boutons[2].getAttribute('aria-pressed')).toBe('true');
  }));

  it('ne charge rien hors de la page : ni image distante, ni adresse tierce', fakeAsync(() => {
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    const racine = fixture.nativeElement as HTMLElement;
    const sources = [...racine.querySelectorAll('[src]')].map((e) => e.getAttribute('src') ?? '');
    for (const src of sources) {
      expect(src.startsWith('data:image/png;base64,')).toBeTrue();
    }
    expect(URL_EXEMPLE.startsWith('/')).toBeTrue();
    // Le seul lien sortant est la licence, qu'on ne suit qu'en cliquant.
    const liens = [...racine.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(liens).toEqual([EXEMPLE.source.url_licence]);
  }));

  it('rejoue la séquence depuis le début', fakeAsync(() => {
    const fixture = monter(false);
    fixture.detectChanges();
    tick(0);
    tick(PAUSE_ENTRE_REPONSES_MS * 3);
    fixture.detectChanges();
    expect(fixture.componentInstance.termine()).toBeTrue();
    fixture.componentInstance.rejouer();
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(0);
    tick(PAUSE_ENTRE_REPONSES_MS * 3);
    fixture.detectChanges();
    expect(noeudsVisibles(fixture)).toBe(3);
  }));

  it('annonce une erreur sobre si l’exemple est introuvable', fakeAsync(() => {
    TestBed.overrideProvider(ExempleService, {
      useValue: { lire: () => Promise.reject(new Error('404')) },
    });
    const fixture = monter(true);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(texte(fixture)).toContain(FR.vote.erreur);
  }));
});
