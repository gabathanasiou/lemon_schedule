import { describe, expect, it } from 'vitest';
import { elementManagerGlideRoot, focusElementManagerGlideCanvas } from '../elementManagerFocus';

function makeDoc(scope: string, category: string) {
  const canvas = {
    tag: 'canvas',
    focused: false,
    focus(options?: FocusOptions) {
      canvas.focused = true;
      void options;
      doc.activeElement = canvas as any;
    },
  };
  const root = {
    scope,
    getAttribute(name: string) {
      return name === 'data-presence-grid' ? scope : null;
    },
    querySelector(selector: string) {
      return selector.includes('data-grid-canvas') || selector === 'canvas' ? canvas : null;
    },
    contains(node: unknown) {
      return node === canvas || node === root;
    },
  };
  const body = { tag: 'body' };
  const doc: any = {
    activeElement: body,
    body,
    defaultView: null,
    querySelectorAll(selector: string) {
      return selector === '[data-presence-grid]' ? [root] : [];
    },
  };
  return { doc: doc as Document, canvas, root, category };
}

describe('Element Manager Glide focus helpers (per-document / pop-outs)', () => {
  it('finds the grid root and focuses the canvas in the supplied document', () => {
    const { doc, canvas, category } = makeDoc('element-manager:cast', 'cast');
    expect(elementManagerGlideRoot(doc, category)?.getAttribute('data-presence-grid')).toBe('element-manager:cast');
    focusElementManagerGlideCanvas(doc, category, { force: true, frames: 1 });
    expect(canvas.focused).toBe(true);
    expect(doc.activeElement).toBe(canvas);
  });

  it('uses the provided document (never global document) for lookups', () => {
    const { doc, canvas, category } = makeDoc('element-manager:cast', 'cast');
    const other = makeDoc('element-manager:props', 'cast');
    expect(elementManagerGlideRoot(other.doc, category)).toBeNull();
    focusElementManagerGlideCanvas(other.doc, category, { force: true, frames: 1 });
    expect(canvas.focused).toBe(false);
    expect(other.canvas.focused).toBe(false);
  });
});
