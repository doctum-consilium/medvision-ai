/**
 * Calculs purs du « vote » des modèles, séparés du composant pour être testés
 * sans navigateur.
 */
import type { LectureModele } from '../../../core/api/api.types';

/** Position d'un modèle sur le cercle, en pourcentage de la scène. */
export interface PositionCercle {
  /** Distance au bord gauche (centre du modèle). */
  x: number;
  /** Distance au bord haut (centre du modèle). */
  y: number;
}

/** Nombre de modèles ayant rendu une même lecture. */
export interface Camp {
  classe: string;
  modeles: number;
}

/**
 * Répartit `n` modèles à égale distance sur un cercle, le premier en haut.
 *
 * @param n Nombre de modèles.
 * @param rayon Rayon du cercle en pourcentage de la scène (le centre est à 50 %).
 * @returns Une position par modèle, dans le sens des aiguilles d'une montre.
 * @example positionsEnCercle(4, 40)[0] // { x: 50, y: 10 }
 */
export function positionsEnCercle(n: number, rayon: number): PositionCercle[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2;
    return {
      x: round(50 + rayon * Math.cos(angle)),
      y: round(50 + rayon * Math.sin(angle)),
    };
  });
}

/**
 * Compte les modèles par lecture, du camp le plus nombreux au moins nombreux.
 *
 * @param lectures Les lectures déjà rendues.
 * @returns Un camp par classe lue ; à égalité, l'ordre d'apparition est gardé.
 */
export function repartition(lectures: readonly LectureModele[]): Camp[] {
  const camps = new Map<string, number>();
  for (const lecture of lectures) {
    camps.set(lecture.classe, (camps.get(lecture.classe) ?? 0) + 1);
  }
  return [...camps.entries()]
    .map(([classe, modeles]) => ({ classe, modeles }))
    .sort((a, b) => b.modeles - a.modeles);
}

/**
 * Dit si tous les modèles ont rendu la même lecture.
 *
 * @param lectures Les lectures.
 * @returns Vrai s'il n'y a qu'un camp (ou aucune lecture).
 */
export function sontUnanimes(lectures: readonly LectureModele[]): boolean {
  return repartition(lectures).length <= 1;
}

/**
 * Certitude en pourcentage entier, pour l'affichage.
 *
 * @param confiance Valeur de 0 à 1.
 * @returns Un entier de 0 à 100.
 */
export function enPourcent(confiance: number): number {
  return Math.round(Math.min(1, Math.max(0, confiance)) * 100);
}

function round(valeur: number): number {
  return Math.round(valeur * 100) / 100;
}

/**
 * Phrase qui résume le vote, par exemple « 3 modèles sur 5 lisent « Normal »,
 * 2 lisent « Pneumonie ». ».
 *
 * @param camps Le résultat de {@link repartition}.
 * @param nomAffiche Traduit une classe en libellé lisible.
 * @returns La phrase, ou une chaîne vide s'il n'y a aucune lecture.
 */
export function phraseBilan(camps: readonly Camp[], nomAffiche: (classe: string) => string): string {
  const total = camps.reduce((somme, camp) => somme + camp.modeles, 0);
  if (total === 0) {
    return '';
  }
  if (camps.length === 1) {
    return `Les ${total} modèles lisent « ${nomAffiche(camps[0].classe)} ».`;
  }
  const [premier, ...autres] = camps;
  const reste = autres.map((camp) => `${camp.modeles} ${camp.modeles > 1 ? 'lisent' : 'lit'} « ${nomAffiche(camp.classe)} »`);
  return `${premier.modeles} modèles sur ${total} lisent « ${nomAffiche(premier.classe)} », ${reste.join(', ')}.`;
}
