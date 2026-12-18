import type { Editor } from '@tiptap/react';
import { areReportTokensLinked } from '../../lib/reportTokenLinks';

export function getReportTokenEditor(root: HTMLElement): Editor | undefined {
  return root.querySelector<HTMLElement & { editor?: Editor }>('.tiptap')?.editor;
}

/** Read adjacency from the document: PM may insert a separator image, and
 * CSS sibling selectors also skip real text (including a single space). */
export function markReportTokenLinks(root: HTMLElement) {
  const editor = getReportTokenEditor(root);
  if (!editor || editor.isDestroyed) return;
  const { doc } = editor.state;
  doc.descendants((node, pos, parent, index) => {
    if (node.type.name !== 'token' || !parent) return;
    const dom = editor.view.nodeDOM(pos);
    if (dom?.nodeType !== 1) return;
    const chip = (dom as HTMLElement).querySelector<HTMLElement>('.rt-token');
    if (!chip) return;
    const prev = parent.maybeChild(index - 1);
    const next = parent.maybeChild(index + 1);
    const linkedPrev = prev?.type === node.type && areReportTokensLinked(prev.attrs.field, node.attrs.field);
    const linkedNext = next?.type === node.type && areReportTokensLinked(node.attrs.field, next.attrs.field);
    if (linkedPrev) chip.dataset.linkedPrev = 'true';
    else delete chip.dataset.linkedPrev;
    if (linkedNext) chip.dataset.linkedNext = 'true';
    else delete chip.dataset.linkedNext;
  });
}
