import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModalTabPanel, ModalTabs, type ModalTabOption } from '../../components/ModalTabs';

const options: ModalTabOption<'general' | 'schedule'>[] = [
  { id: 'general', label: 'General' },
  { id: 'schedule', label: 'Schedule' },
];

function render(active: 'general' | 'schedule', mountedPanels?: Array<'general' | 'schedule'>) {
  return renderToStaticMarkup(React.createElement(React.Fragment, null,
    React.createElement(ModalTabs, {
      value: active,
      onChange: () => {},
      options,
      ariaLabel: 'Sections',
      idBase: 'test-tabs',
      mountedPanels,
    }),
    React.createElement(ModalTabPanel, { idBase: 'test-tabs', tab: active, children: 'body' }),
  ));
}

describe('ModalTabs accessibility wiring', () => {
  it('only advertises aria-controls for panels that are mounted', () => {
    const markup = render('general', ['general']);
    expect(markup).toContain('id="test-tabs-tab-general"');
    expect(markup).toContain('aria-controls="test-tabs-panel-general"');
    expect(markup).toContain('id="test-tabs-panel-general"');
    expect(markup).toContain('aria-labelledby="test-tabs-tab-general"');
    // The inactive tab has no mounted panel, so it must not point at a missing id.
    expect(markup).not.toContain('aria-controls="test-tabs-panel-schedule"');
    expect(markup).toContain('id="test-tabs-tab-schedule"');
  });

  it('emits no aria-controls by default (callers must declare mounted panels)', () => {
    const markup = render('schedule');
    expect(markup).not.toContain('aria-controls=');
    expect(markup).toContain('aria-selected="true"');
  });

  it('keeps exactly one tab in the roving tab order', () => {
    const markup = render('schedule', ['schedule']);
    expect(markup).toMatch(/id="test-tabs-tab-general"[^>]*aria-selected="false"[^>]*tabindex="-1"|id="test-tabs-tab-general"[^>]*tabindex="-1"[^>]*aria-selected="false"/);
    expect(markup).toMatch(/id="test-tabs-tab-schedule"[^>]*aria-selected="true"[^>]*tabindex="0"|id="test-tabs-tab-schedule"[^>]*tabindex="0"[^>]*aria-selected="true"/);
  });
});
