import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '@gabriel/ui-kit';
import { ProfileEditor } from '../../components/production/day/pay/ProfileEditor';
import { starterPayProfiles } from '../payProfiles';
import type { PayProfile, PaySettings } from '../payTypes';

function renderEditor(profile: PayProfile, settings: PaySettings = { profiles: starterPayProfiles() }) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, {
    mode: 'light',
    children: React.createElement(ProfileEditor, {
      profile,
      settings,
      locked: false,
      onChange: () => {},
      onRetire: () => {},
      onRestore: () => {},
    }),
  }));
}

describe('ProfileEditor — optional turnaround minimum rest', () => {
  it('shows an optional minimum rest input with no statutory default', () => {
    const crew = starterPayProfiles()[0];
    const html = renderEditor(crew);
    expect(html).toContain('data-pay-profile-rest-hint');
    expect(html).toContain('Minimum rest hours');
    expect(html).toContain('placeholder="No minimum"');
    expect(html).toContain('no statutory rest rule is applied');
    expect(html).not.toContain('value="11"');
  });

  it('displays a saved minimum rest in decimal hours and respects read-only', () => {
    const crew = { ...starterPayProfiles()[0], minimumRestMinutes: 660 };
    const editable = renderEditor(crew);
    expect(editable).toContain('value="11"');
    const locked = renderToStaticMarkup(React.createElement(ThemeProvider, {
      mode: 'light',
      children: React.createElement(ProfileEditor, {
        profile: crew,
        settings: { profiles: [crew, starterPayProfiles()[1]] },
        locked: true,
        onChange: () => {},
        onRetire: () => {},
        onRestore: () => {},
      }),
    }));
    expect(locked).toContain('Minimum rest hours');
  });
});
