/** Violet scene-type bridge (RM-527): reads the Colors tab's palette axes
 * (intExtOptions/dayNightOptions), any values used by scenes or color-rule
 * matrices, and resolves natural phrases onto those live values. Pure and
 * read-only — one source of truth shared by filters, counts and the dynamic
 * query parser. */
import type { Project } from '../../types';
import { DAY_NIGHT_OPTIONS, INT_EXT_OPTIONS, getDayNightOptions, getIntExtOptions } from '../sceneTypeOptions';

export type SceneTypeKind = 'intExt' | 'dayNight';

export interface SceneTypeCatalog {
  intExt: string[];
  dayNight: string[];
}

/** Case/punctuation-insensitive key; interior/exterior alias INT/EXT. */
export function normalizeSceneTypeKey(value: string, kind?: SceneTypeKind): string {
  let text = String(value ?? '').trim().toLowerCase();
  if (kind === 'intExt') {
    text = text.replace(/\binterior\b/g, 'int').replace(/\bexterior\b/g, 'ext');
  }
  return text.replace(/[^a-z0-9]+/g, ' ').trim();
}

function uniqueOptions(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    const key = normalizeSceneTypeKey(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** Live scene-type values: the Colors tab options first, then any values still
 *  present on scenes or color-rule matrices (removed/renamed options can leave
 *  scene values behind; they must stay queryable). */
export function sceneTypeCatalog(project: Pick<Project, 'colorPalette' | 'scenes'>): SceneTypeCatalog {
  const palette = project.colorPalette;
  const ruleIntExt: string[] = [];
  const ruleDayNight: string[] = [];
  for (const rule of palette?.colorRules || []) {
    if (rule.override?.type !== 'matrix') continue;
    for (const entry of rule.override.sceneColors || []) {
      if (entry?.intExt) ruleIntExt.push(entry.intExt);
      if (entry?.dayNight) ruleDayNight.push(entry.dayNight);
    }
  }
  const scenes = project.scenes || [];
  return {
    intExt: uniqueOptions([
      ...getIntExtOptions(palette),
      ...scenes.map(scene => scene.intExt || ''),
      ...ruleIntExt,
    ]),
    dayNight: uniqueOptions([
      ...getDayNightOptions(palette),
      ...scenes.map(scene => scene.dayNight || ''),
      ...ruleDayNight,
    ]),
  };
}

/** Resolve a user phrase (interior, ext, dusk, int/ext, …) to the live option
 *  spelling, or null when it is not a project scene type. */
export function resolveSceneTypeOption(
  project: Pick<Project, 'colorPalette' | 'scenes'>,
  phrase: string,
  kind: SceneTypeKind,
): string | null {
  const key = normalizeSceneTypeKey(phrase, kind);
  if (!key) return null;
  const catalog = sceneTypeCatalog(project);
  return catalog[kind].find(option => normalizeSceneTypeKey(option, kind) === key) ?? null;
}

export function sceneTypeEquals(actual: string | undefined, expected: string | undefined, kind?: SceneTypeKind): boolean {
  if (!expected) return true;
  return normalizeSceneTypeKey(actual || '', undefined) === normalizeSceneTypeKey(expected, kind);
}

/** User-facing lowercase label (preserves long-standing interior/exterior copy). */
export function sceneTypeDisplay(value: string | undefined, kind: SceneTypeKind): string {
  if (!value) return '';
  const key = normalizeSceneTypeKey(value, kind);
  if (kind === 'intExt') {
    if (key === 'int') return 'interior';
    if (key === 'ext') return 'exterior';
  }
  return String(value).trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface SceneTypeCandidate {
  kind: SceneTypeKind;
  value: string;
  pattern: RegExp;
  weight: number;
}

function buildCandidates(catalog: SceneTypeCatalog, kind: SceneTypeKind): SceneTypeCandidate[] {
  const out: SceneTypeCandidate[] = [];
  const add = (value: string, phrase: string) => {
    const tokens = phrase.split(/[^A-Za-z0-9]+/).filter(Boolean);
    if (!tokens.length) return;
    const body = tokens.map(escapeRegExp).join('[\\s/._-]*');
    const pattern = new RegExp(`(?<![A-Za-z0-9])(${body})(?![A-Za-z0-9])`, 'i');
    out.push({ kind, value, pattern, weight: normalizeSceneTypeKey(phrase, kind).length });
  };
  for (const option of catalog[kind]) {
    add(option, option);
    const key = normalizeSceneTypeKey(option, kind);
    if (kind === 'intExt' && key === 'int') add(option, 'interior');
    if (kind === 'intExt' && key === 'ext') add(option, 'exterior');
  }
  return out.sort((a, b) => b.weight - a.weight);
}

function matchKind(text: string, catalog: SceneTypeCatalog, kind: SceneTypeKind): { value: string; index: number; length: number } | null {
  for (const candidate of buildCandidates(catalog, kind)) {
    const match = candidate.pattern.exec(text);
    if (match && match.index !== undefined) {
      return { value: candidate.value, index: match.index, length: match[0].length };
    }
  }
  return null;
}

/** Extract the first intExt and dayNight option from a phrase and return the
 *  remainder. Longest/most specific option wins (INT/EXT before INT). */
export function extractSceneTypeWords(
  text: string,
  catalog: SceneTypeCatalog | undefined,
): { intExt?: string; dayNight?: string; remainder: string } {
  const effective: SceneTypeCatalog = catalog ?? { intExt: INT_EXT_OPTIONS, dayNight: DAY_NIGHT_OPTIONS };
  let remainder = text;
  let intExt: string | undefined;
  let dayNight: string | undefined;
  const intMatch = matchKind(remainder, effective, 'intExt');
  if (intMatch) {
    intExt = intMatch.value;
    remainder = `${remainder.slice(0, intMatch.index)} ${remainder.slice(intMatch.index + intMatch.length)}`;
  }
  const dayMatch = matchKind(remainder, effective, 'dayNight');
  if (dayMatch) {
    dayNight = dayMatch.value;
    remainder = `${remainder.slice(0, dayMatch.index)} ${remainder.slice(dayMatch.index + dayMatch.length)}`;
  }
  return { ...(intExt ? { intExt } : {}), ...(dayNight ? { dayNight } : {}), remainder };
}
