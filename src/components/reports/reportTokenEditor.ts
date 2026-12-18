import type { Editor } from '@tiptap/react';

/** Resolve the TipTap editor mounted inside a reports rich-text wrapper. */
export function getReportTokenEditor(root: HTMLElement): Editor | undefined {
  return root.querySelector<HTMLElement & { editor?: Editor }>('.tiptap')?.editor;
}
