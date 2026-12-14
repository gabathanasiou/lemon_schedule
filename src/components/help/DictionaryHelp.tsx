/**
 * Dictionary tab content for the Help & Shortcuts modals. Renders the shared
 * glossary groups relevant to the hosting modal (`dictionaryData.ts`).
 */

import React from 'react';
import { HelpCard, HelpRow } from './HelpShell';
import { GLOSSARY, type GlossaryGroupKey } from './dictionaryData';

export function DictionaryHelp({ groups }: { groups: GlossaryGroupKey[] }) {
  return (
    <>
      {groups.map(key => {
        const group = GLOSSARY[key];
        return (
          <HelpCard key={key} title={group.title}>
            {group.terms.map(item => (
              <HelpRow key={item.term} keys={item.term} action={item.def} />
            ))}
          </HelpCard>
        );
      })}
    </>
  );
}
