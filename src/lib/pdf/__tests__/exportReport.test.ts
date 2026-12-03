import { describe, it, expect } from 'vitest';
import type { ReportBlock, ReportDesign } from '../../../types';
import { assertPdfEngineSupported, UnsupportedReportContentError } from '../exportReport';

const design = (...blocks: ReportBlock[]): ReportDesign => ({ blocks } as ReportDesign);

describe('assertPdfEngineSupported', () => {
  it('allows text, tables, ribbons and embedded data-URI images', () => {
    expect(() => assertPdfEngineSupported(design(
      { id: 't', type: 'text', text: 'Hello' },
      { id: 'img', type: 'image', imageDataUrl: 'data:image/png;base64,AAAA' },
    ))).not.toThrow();
  });

  it('rejects live maps', () => {
    expect(() => assertPdfEngineSupported(design({ id: 'm', type: 'map' })))
      .toThrow(UnsupportedReportContentError);
  });

  it('rejects images without an embedded supported data URL', () => {
    expect(() => assertPdfEngineSupported(design({ id: 'i', type: 'image', imageDataUrl: 'https://example.com/a.png' })))
      .toThrow(/image format/);
  });

  it('checks nested repeat and columns children', () => {
    expect(() => assertPdfEngineSupported(design({
      id: 'r', type: 'repeat', children: [{ id: 'm', type: 'map' }],
    }))).toThrow(UnsupportedReportContentError);
  });
});
