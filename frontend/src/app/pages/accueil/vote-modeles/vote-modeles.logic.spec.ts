import type { LectureModele } from '../../../core/api/api.types';
import {
  enPourcent,
  phraseBilan,
  positionsEnCercle,
  repartition,
  sontUnanimes,
} from './vote-modeles.logic';

function lecture(nom: string, classe: string): LectureModele {
  return { nom, classe, confiance: 0.6, probabilites: { [classe]: 0.6 } };
}

describe('positionsEnCercle', () => {
  it('place le premier modèle en haut, au-dessus du centre', () => {
    expect(positionsEnCercle(4, 40)[0]).toEqual({ x: 50, y: 10 });
  });

  it('répartit les modèles à égale distance du centre', () => {
    for (const { x, y } of positionsEnCercle(5, 39)) {
      expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(39, 1);
    }
  });

  it('ne renvoie rien sans modèle', () => {
    expect(positionsEnCercle(0, 40)).toEqual([]);
  });
});

describe('repartition et bilan', () => {
  const lectures = [
    lecture('a', 'NORMAL'),
    lecture('b', 'PNEUMONIA'),
    lecture('c', 'NORMAL'),
  ];
  const nom = (c: string) => (c === 'NORMAL' ? 'Normal' : 'Pneumonie');

  it('classe les camps du plus nombreux au moins nombreux', () => {
    expect(repartition(lectures)).toEqual([
      { classe: 'NORMAL', modeles: 2 },
      { classe: 'PNEUMONIA', modeles: 1 },
    ]);
  });

  it('dit « 2 modèles sur 3 » quand ils se partagent', () => {
    expect(phraseBilan(repartition(lectures), nom)).toBe(
      '2 modèles sur 3 lisent « Normal », 1 lit « Pneumonie ».',
    );
  });

  it('dit que tous lisent pareil quand ils sont unanimes', () => {
    const unanimes = [lecture('a', 'NORMAL'), lecture('b', 'NORMAL')];
    expect(sontUnanimes(unanimes)).toBeTrue();
    expect(phraseBilan(repartition(unanimes), nom)).toBe('Les 2 modèles lisent « Normal ».');
  });

  it('ne dit rien sans lecture', () => {
    expect(phraseBilan([], nom)).toBe('');
  });
});

describe('enPourcent', () => {
  it('arrondit et borne entre 0 et 100', () => {
    expect(enPourcent(0.9451)).toBe(95);
    expect(enPourcent(1.4)).toBe(100);
    expect(enPourcent(-0.2)).toBe(0);
  });
});
