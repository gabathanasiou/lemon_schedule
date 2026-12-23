import { describe, expect, it } from 'vitest';
import { GLOSSARY, type GlossaryGroupKey } from '../../../components/help/dictionaryData';

const NEW_GROUPS: GlossaryGroupKey[] = ['production', 'breakdown', 'design', 'collab'];

describe('shared glossary', () => {
  it('keeps term names unique across every group', () => {
    const seen = new Map<string, string>();
    for (const [groupKey, group] of Object.entries(GLOSSARY) as [GlossaryGroupKey, typeof GLOSSARY[GlossaryGroupKey]][]) {
      for (const item of group.terms) {
        const key = item.term.trim().toLowerCase();
        expect(seen.has(key), `duplicate glossary term "${item.term}" in ${groupKey} and ${seen.get(key)}`).toBe(false);
        seen.set(key, groupKey);
      }
    }
  });

  it('defines every term in one short sentence with no trailing full stop', () => {
    for (const [groupKey, group] of Object.entries(GLOSSARY) as [GlossaryGroupKey, typeof GLOSSARY[GlossaryGroupKey]][]) {
      for (const item of group.terms) {
        expect(item.term.trim(), `${groupKey}: empty term`).not.toBe('');
        expect(item.def.trim().endsWith('.'), `${groupKey}/${item.term}: drop the trailing full stop`).toBe(false);
        if (NEW_GROUPS.includes(groupKey)) {
          expect(item.def.length, `${groupKey}/${item.term}: ${item.def.length} chars (max 110)`).toBeLessThanOrEqual(110);
        }
      }
    }
  });
});
