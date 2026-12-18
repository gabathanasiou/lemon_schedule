import { describe, it, expect } from 'vitest';
import { areReportTokensLinked } from '../reportTokenLinks';
import { composeLookupKey, composeLookupPathKey } from '../reportLookup';
import { composeCellRefKey, composeRelativeCellRefKey } from '../reportTokens';
import type { LookupPath } from '../reportLookup';

const crewRef = composeLookupKey('crew', 'crewName', 'p-test');
const crewPhone = composeLookupKey('crew', 'phone', 'p-test');
const crewEmail = composeLookupKey('crew', 'email', 'p-test');
const otherCrewRef = composeLookupKey('crew', 'crewName', 'p-other');

const dayRoot = { collection: 'days', itemKey: '0' };
const scenePath: LookupPath = { v: 1, root: dayRoot, hops: [{ collection: 'scenes', pick: 'first' }] };
const deeperPath: LookupPath = { v: 1, root: dayRoot, hops: [{ collection: 'scenes', pick: 'first' }, { collection: 'elements', pick: 'first' }] };

describe('areReportTokensLinked', () => {
  it('links a lookup identity to an attached attribute of the same item', () => {
    expect(areReportTokensLinked(crewRef, crewPhone)).toBe(true);
    expect(areReportTokensLinked(crewRef, crewEmail)).toBe(true);
  });

  it('does not combine reversed, duplicate or unrelated lookup chips', () => {
    expect(areReportTokensLinked(crewPhone, crewRef)).toBe(false);
    expect(areReportTokensLinked(crewPhone, crewEmail)).toBe(false);
    expect(areReportTokensLinked(crewRef, crewRef)).toBe(false);
    expect(areReportTokensLinked(crewRef, otherCrewRef)).toBe(false);
    expect(areReportTokensLinked(crewPhone, otherCrewRef)).toBe(false);
  });

  it('links chained lookup references one hop apart', () => {
    const root = composeLookupKey('days', 'dayLabel', '0');
    const sceneChain = composeLookupPathKey('scenes', 'sceneLabel', scenePath);
    const scenesPath: LookupPath = { ...scenePath, hops: [{ collection: 'scenes', key: 'scene-1' }] };
    const differentSceneChain = composeLookupPathKey('scenes', 'sceneLabel', scenesPath);
    const elementChain = composeLookupPathKey('elements', 'elementName', deeperPath);
    const sceneAttr = composeLookupPathKey('scenes', 'intExt', scenePath);

    expect(areReportTokensLinked(root, sceneChain)).toBe(true);
    expect(areReportTokensLinked(sceneChain, elementChain)).toBe(true);
    expect(areReportTokensLinked(sceneChain, sceneAttr)).toBe(true);
    expect(areReportTokensLinked(sceneChain, differentSceneChain)).toBe(false);
    expect(areReportTokensLinked(root, elementChain)).toBe(false);
    // Reversed chain links never attach.
    expect(areReportTokensLinked(elementChain, sceneChain)).toBe(false);
    expect(areReportTokensLinked(sceneChain, root)).toBe(false);
    expect(areReportTokensLinked(sceneAttr, sceneChain)).toBe(false);
  });

  it('does not attach an attribute chip to a following navigation', () => {
    const crewNavPath: LookupPath = {
      v: 1,
      root: { collection: 'crew', itemKey: 'p-test' },
      hops: [{ collection: 'categories', pick: 'first' }],
    };
    const crewNavChain = composeLookupPathKey('categories', 'categoryLabel', crewNavPath);
    const sceneAttr = composeLookupPathKey('scenes', 'intExt', scenePath);
    const elementChain = composeLookupPathKey('elements', 'elementName', deeperPath);

    expect(areReportTokensLinked(crewPhone, crewNavChain)).toBe(false);
    expect(areReportTokensLinked(crewRef, crewNavChain)).toBe(true);
    expect(areReportTokensLinked(sceneAttr, elementChain)).toBe(false);
  });

  it('links cellref reference + pinned attribute pairs for the same target', () => {
    expect(areReportTokensLinked(composeCellRefKey('r1', 'c2'), composeCellRefKey('r1', 'c2', 'phone'))).toBe(true);
    expect(areReportTokensLinked(composeRelativeCellRefKey(-1, 0), composeRelativeCellRefKey(-1, 0, 'phone'))).toBe(true);
    expect(areReportTokensLinked(composeCellRefKey('r1', 'c2'), composeCellRefKey('r1', 'c3', 'phone'))).toBe(false);
    expect(areReportTokensLinked(composeRelativeCellRefKey(-1, 0), composeRelativeCellRefKey(0, -1, 'phone'))).toBe(false);
    expect(areReportTokensLinked(composeCellRefKey('r1', 'c2', 'email'), composeCellRefKey('r1', 'c2', 'phone'))).toBe(false);
    expect(areReportTokensLinked(composeCellRefKey('r1', 'c2', 'phone'), composeCellRefKey('r1', 'c2'))).toBe(false);
    expect(areReportTokensLinked(
      composeCellRefKey('r1', 'c2'),
      composeRelativeCellRefKey(0, -1, 'phone'),
    )).toBe(false);
  });

  it('never links across token kinds or malformed/empty contents', () => {
    expect(areReportTokensLinked(crewRef, 'set')).toBe(false);
    expect(areReportTokensLinked('set', crewPhone)).toBe(false);
    expect(areReportTokensLinked(crewRef, composeCellRefKey('r1', 'c2', 'phone'))).toBe(false);
    expect(areReportTokensLinked(composeCellRefKey('r1', 'c2'), crewPhone)).toBe(false);
    expect(areReportTokensLinked('set', 'props')).toBe(false);
    expect(areReportTokensLinked('', '')).toBe(false);
    expect(areReportTokensLinked('lookup.crew.crewName', 'lookup.crew.phone.p-test')).toBe(false);
    expect(areReportTokensLinked('cellref.r1', 'cellref.r1.phone')).toBe(false);
  });
});
