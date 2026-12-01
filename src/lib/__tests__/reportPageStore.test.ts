import { describe, expect, it } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import type { State } from '../../store/reducer';
import type { ReportDesign, ReportPageSetup } from '../../types';

const setup = (partial: Partial<ReportPageSetup> = {}): ReportPageSetup => ({
  size: 'A4',
  orientation: 'portrait',
  margins: { top: 14, right: 12, bottom: 14, left: 12 },
  scale: 100,
  ...partial,
});

function init(): State {
  const blank = makeBlankProject('Page setup');
  return reducer({ past: [], present: blank, future: [], _batchDepth: 0 }, { type: 'LOAD', payload: blank });
}

interface AddDesignPayload {
  name: string;
  id: string;
  cloneFromId?: string;
  page?: ReportDesign['page'];
  pageSetup?: ReportPageSetup;
  blocks?: ReportDesign['blocks'];
  header?: ReportDesign['header'];
  footer?: ReportDesign['footer'];
  headerSkipFirst?: boolean;
  footerSkipFirst?: boolean;
}

function addDesign(state: State, payload: AddDesignPayload): State {
  return reducer(state, { type: 'ADD_REPORT_DESIGN', payload });
}

function designOf(state: State, id: string): ReportDesign {
  return state.present.reportDesigns!.find(d => d.id === id)!;
}

describe('UPDATE_REPORT_PAGE_SETUP', () => {
  it('stores the full setup and mirrors the legacy orientation', () => {
    let s = init();
    s = addDesign(s, { id: 'd1', name: 'Test', page: 'portrait' });
    s = reducer(s, {
      type: 'UPDATE_REPORT_PAGE_SETUP',
      payload: {
        id: 'd1',
        pageSetup: setup({
          size: 'A3',
          orientation: 'landscape',
          margins: { top: 20, right: 10, bottom: 30, left: 40 },
          scale: 90,
        }),
      },
    });
    const d = designOf(s, 'd1');
    expect(d.page).toBe('landscape');
    expect(d.pageSetup).toEqual(setup({
      size: 'A3',
      orientation: 'landscape',
      margins: { top: 20, right: 10, bottom: 30, left: 40 },
      scale: 90,
    }));
  });

  it('normalises invalid values before storing', () => {
    let s = init();
    s = addDesign(s, { id: 'd2', name: 'Test' });
    s = reducer(s, {
      type: 'UPDATE_REPORT_PAGE_SETUP',
      payload: {
        id: 'd2',
        pageSetup: {
          size: 'B2',
          orientation: 'sideways',
          margins: { top: -5, right: 100, bottom: Number.NaN, left: 10 },
          scale: 500,
        } as unknown as ReportPageSetup,
      },
    });
    expect(designOf(s, 'd2').pageSetup).toEqual(setup({
      margins: { top: 0, right: 60, bottom: 14, left: 10 },
      scale: 200,
    }));
    expect(designOf(s, 'd2').page).toBe('portrait');
  });
});

describe('UPDATE_REPORT_PAGE compatibility', () => {
  it('writes a full legacy setup when the design had none', () => {
    let s = init();
    s = addDesign(s, { id: 'd3', name: 'Test', page: 'portrait' });
    expect(designOf(s, 'd3').pageSetup).toBeUndefined();
    s = reducer(s, { type: 'UPDATE_REPORT_PAGE', payload: { id: 'd3', page: 'landscape' } });
    expect(designOf(s, 'd3').page).toBe('landscape');
    expect(designOf(s, 'd3').pageSetup).toEqual(setup({ orientation: 'landscape' }));
  });

  it('swaps only the orientation of an existing setup', () => {
    let s = init();
    s = addDesign(s, { id: 'd4', name: 'Test', pageSetup: setup({ size: 'Legal', scale: 110, margins: { top: 20, right: 15, bottom: 25, left: 18 } }) });
    s = reducer(s, { type: 'UPDATE_REPORT_PAGE', payload: { id: 'd4', page: 'landscape' } });
    expect(designOf(s, 'd4').pageSetup).toEqual(setup({
      size: 'Legal',
      orientation: 'landscape',
      scale: 110,
      margins: { top: 20, right: 15, bottom: 25, left: 18 },
    }));
  });
});

describe('ADD_REPORT_DESIGN geometry', () => {
  it('normalises an explicit setup', () => {
    let s = init();
    s = addDesign(s, {
      id: 'd5',
      name: 'Test',
      pageSetup: setup({ size: 'Letter', orientation: 'landscape', scale: 80 }),
      page: 'portrait',
    });
    expect(designOf(s, 'd5').page).toBe('landscape');
    expect(designOf(s, 'd5').pageSetup).toEqual(setup({ size: 'Letter', orientation: 'landscape', scale: 80 }));
  });

  it('clones the source geometry, including a legacy source', () => {
    let s = init();
    s = addDesign(s, { id: 'src', name: 'Source', page: 'landscape' });
    s = addDesign(s, { id: 'copy', name: 'Copy', cloneFromId: 'src' });
    expect(designOf(s, 'copy').page).toBe('landscape');
    expect(designOf(s, 'copy').pageSetup).toEqual(setup({ orientation: 'landscape' }));
  });

  it('leaves a brand-new design legacy until geometry is edited', () => {
    let s = init();
    s = addDesign(s, { id: 'fresh', name: 'Fresh' });
    expect(designOf(s, 'fresh').page).toBe('portrait');
    expect(designOf(s, 'fresh').pageSetup).toBeUndefined();
  });
});

describe('UPDATE_REPORT_DESIGN geometry', () => {
  it('never touches page setup when editing blocks', () => {
    let s = init();
    s = addDesign(s, { id: 'd6', name: 'Test', pageSetup: setup({ size: 'A3', orientation: 'landscape' }) });
    s = reducer(s, { type: 'UPDATE_REPORT_DESIGN', payload: { id: 'd6', blocks: [{ id: 'b', type: 'text', text: 'Hi' }] as any } });
    expect(designOf(s, 'd6').pageSetup).toEqual(setup({ size: 'A3', orientation: 'landscape' }));
  });
});
