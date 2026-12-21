import type { SceneColorPalette } from '../types';

/** Scene strip type option defaults (the Colors tab's I/E and D/N axes). Keep
 *  this module pure so Violet's read-only engine can consume the same source
 *  of truth without importing React. */
export const INT_EXT_OPTIONS: string[] = ['INT', 'EXT', 'INT/EXT'];
export const DAY_NIGHT_OPTIONS: string[] = ['DAY', 'NIGHT', 'MORNING', 'EVENING'];

export function getIntExtOptions(palette?: SceneColorPalette): string[] {
  return palette?.intExtOptions || INT_EXT_OPTIONS;
}

export function getDayNightOptions(palette?: SceneColorPalette): string[] {
  return palette?.dayNightOptions || DAY_NIGHT_OPTIONS;
}
