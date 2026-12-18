import React from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { isImeConfirm } from '../../lib/keys';
import { areReportTokensLinked } from '../../lib/reportTokenLinks';
import { getReportTokenEditor } from './reportTokenEditor';

/**
 * Linked report tokens (`[George · Phone]`) are separate TipTap atoms that
 * paint as one compound reference. This hook keeps the native caret out of the
 * internal seams while leaving the atoms and their storage untouched:
 *
 * - Left/Right crosses a whole linked chain from outside it.
 * - Shift+Left/Right selects a whole chain in one step.
 * - A selected part (NodeSelection) steps through its parts with Left/Right;
 *   Shift extends to the chain edge; Enter edits an attached attribute.
 * - Pointer clicks on the seam collapse to the nearest chain edge instead of
 *   landing between linked atoms. Clicking a part still selects that part.
 * - Backspace/Delete stay on TipTap's native history path, so Backspace after
 *   a chain peels the last atom as a normal undoable edit.
 *
 * `preventDefault`/`stopPropagation` are issued only for keys this hook acts on
 * and only while the ProseMirror editable itself is the event target, so IME
 * composition, menus/pickers and unrelated tokens keep their native handling.
 */

interface TokenChain {
  /** Document position before the first linked atom. */
  start: number;
  /** Document position after the last linked atom. */
  end: number;
  /** Document position of each atom in the chain (start first). */
  positions: number[];
}

interface SelectedToken {
  pos: number;
  node: PMNode;
}

function isToken(node: PMNode | null | undefined): node is PMNode {
  return !!node && node.type?.name === 'token';
}

function isLinked(left: PMNode, right: PMNode): boolean {
  return areReportTokensLinked(left.attrs.field, right.attrs.field);
}

/** Index of the token beginning exactly at `pos`, within its parent block. */
function tokenIndexAt(doc: Editor['state']['doc'], pos: number): { parent: PMNode; index: number } | null {
  const $pos = doc.resolve(pos);
  if (!isToken($pos.nodeAfter)) return null;
  const parent = $pos.parent;
  let offset = $pos.parentOffset;
  let index = 0;
  while (index < parent.childCount) {
    if (offset === 0) break;
    const child = parent.child(index);
    if (offset < child.nodeSize) return null;
    offset -= child.nodeSize;
    index++;
  }
  if (offset !== 0 || !isToken(parent.maybeChild(index))) return null;
  return { parent, index };
}

/** The maximal linked sibling chain containing the token at `tokenPos`. */
function chainOfToken(doc: Editor['state']['doc'], tokenPos: number): TokenChain | null {
  const found = tokenIndexAt(doc, tokenPos);
  if (!found) return null;
  const { parent, index } = found;
  let first = index;
  let last = index;
  while (first > 0) {
    const left = parent.maybeChild(first - 1);
    const right = parent.maybeChild(first);
    if (!isToken(left) || !isToken(right) || !isLinked(left, right)) break;
    first--;
  }
  while (last + 1 < parent.childCount) {
    const left = parent.maybeChild(last);
    const right = parent.maybeChild(last + 1);
    if (!isToken(left) || !isToken(right) || !isLinked(left, right)) break;
    last++;
  }
  let start = tokenPos;
  for (let i = index - 1; i >= first; i--) start -= parent.child(i).nodeSize;
  let end = tokenPos + parent.child(index).nodeSize;
  for (let i = index + 1; i <= last; i++) end += parent.child(i).nodeSize;
  const positions: number[] = [];
  let cursor = start;
  for (let i = first; i <= last; i++) {
    positions.push(cursor);
    cursor += parent.child(i).nodeSize;
  }
  return { start, end, positions };
}

/** A caret position directly between two linked atoms. */
function isInternalBoundary(doc: Editor['state']['doc'], pos: number): boolean {
  const $pos = doc.resolve(pos);
  if ($pos.parentOffset <= 0 || $pos.parentOffset >= $pos.parent.content.size) return false;
  return isToken($pos.nodeBefore) && isToken($pos.nodeAfter) && isLinked($pos.nodeBefore, $pos.nodeAfter);
}

/** Chain touching a boundary position (internal seam or immediately beside one). */
function chainAtBoundary(doc: Editor['state']['doc'], pos: number): TokenChain | null {
  const $pos = doc.resolve(pos);
  const before = $pos.nodeBefore;
  const after = $pos.nodeAfter;
  if (isToken(before) && isToken(after) && isLinked(before, after)) {
    return chainOfToken(doc, pos - before.nodeSize);
  }
  if (isToken(after)) return chainOfToken(doc, pos);
  if (isToken(before)) return chainOfToken(doc, pos - before.nodeSize);
  return null;
}

function tokenNodeSelection(selection: Editor['state']['selection']): SelectedToken | null {
  const node = (selection as unknown as { node?: PMNode }).node;
  if (!isToken(node) || selection.from + node.nodeSize !== selection.to) return null;
  return { pos: selection.from, node };
}

function hasLinkedPrev(doc: Editor['state']['doc'], pos: number, node: PMNode): boolean {
  const before = doc.resolve(pos).nodeBefore;
  return isToken(before) && isLinked(before, node);
}

function selectText(editor: Editor, anchor: number, head: number): void {
  const { doc } = editor.state;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, anchor, head)));
}

function selectNode(editor: Editor, pos: number): boolean {
  const { doc } = editor.state;
  const node = doc.nodeAt(pos);
  if (!isToken(node) || !NodeSelection.isSelectable(node)) return false;
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(doc, pos)));
  return true;
}

/** Nearest outer edge of a chain to a pointer x (or its start when unknown). */
function boundaryNear(editor: Editor, chain: TokenChain, clientX: number | null): number {
  if (clientX == null) return chain.start;
  const first = editor.view.nodeDOM(chain.positions[0]);
  const last = editor.view.nodeDOM(chain.positions[chain.positions.length - 1]);
  const rectOf = (dom: Node | null): DOMRect | null => {
    const el = dom as HTMLElement | null;
    return el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  };
  const firstRect = rectOf(first);
  const lastRect = rectOf(last);
  if (!firstRect || !lastRect || (firstRect.width === 0 && lastRect.width === 0)) return chain.start;
  const left = Math.min(firstRect.left, lastRect.left);
  const right = Math.max(firstRect.right, lastRect.right);
  return clientX < (left + right) / 2 ? chain.start : chain.end;
}

function handleArrow(editor: Editor, key: 'ArrowLeft' | 'ArrowRight', shift: boolean): boolean {
  const { state } = editor;
  const { doc, selection } = state;
  const selected = tokenNodeSelection(selection);

  if (selected) {
    const chain = chainOfToken(doc, selected.pos);
    if (!chain || chain.positions.length <= 1) return false;
    const index = chain.positions.indexOf(selected.pos);
    if (index < 0) return false;

    if (!shift) {
      if (key === 'ArrowLeft') {
        if (index > 0) return selectNode(editor, chain.positions[index - 1]);
        selectText(editor, chain.start, chain.start);
        return true;
      }
      if (index < chain.positions.length - 1) return selectNode(editor, chain.positions[index + 1]);
      selectText(editor, chain.end, chain.end);
      return true;
    }

    // Extend from the selected atom to the chain edge (never an internal seam).
    if (key === 'ArrowLeft') {
      selectText(editor, selected.pos + selected.node.nodeSize, chain.start);
      return true;
    }
    selectText(editor, selected.pos, chain.end);
    return true;
  }

  if (!(selection instanceof TextSelection)) return false;
  const anchor = selection.anchor;
  const head = selection.head;

  if (!shift) {
    if (!selection.empty) return false;
    const pos = selection.from;
    let target: number | null = null;
    if (key === 'ArrowLeft') {
      if (isInternalBoundary(doc, pos)) {
        target = chainAtBoundary(doc, pos)?.start ?? null;
      } else {
        const before = doc.resolve(pos).nodeBefore;
        if (isToken(before)) {
          const chain = chainOfToken(doc, pos - before.nodeSize);
          if (chain && chain.positions.length > 1 && chain.end === pos) target = chain.start;
        }
      }
    } else if (isInternalBoundary(doc, pos)) {
      target = chainAtBoundary(doc, pos)?.end ?? null;
    } else {
      const after = doc.resolve(pos).nodeAfter;
      if (isToken(after)) {
        const chain = chainOfToken(doc, pos);
        if (chain && chain.positions.length > 1 && chain.start === pos) target = chain.end;
      }
    }
    if (target == null) return false;
    selectText(editor, target, target);
    return true;
  }

  // Shift+Arrow: move the selection head across a chain in one step; leave
  // ordinary character extension to ProseMirror when no chain is crossed.
  let newHead: number | null = null;
  if (key === 'ArrowLeft') {
    if (isInternalBoundary(doc, head)) {
      newHead = chainAtBoundary(doc, head)?.start ?? null;
    } else {
      const before = doc.resolve(head).nodeBefore;
      if (isToken(before)) {
        const chain = chainOfToken(doc, head - before.nodeSize);
        if (chain && chain.positions.length > 1 && chain.end === head) newHead = chain.start;
      }
    }
  } else if (isInternalBoundary(doc, head)) {
    newHead = chainAtBoundary(doc, head)?.end ?? null;
  } else {
    const after = doc.resolve(head).nodeAfter;
    if (isToken(after)) {
      const chain = chainOfToken(doc, head);
      if (chain && chain.positions.length > 1 && chain.start === head) newHead = chain.end;
    }
  }
  if (newHead == null || newHead === head) return false;
  selectText(editor, anchor, newHead);
  return true;
}

/** The attribute node position Enter should edit, or null for ordinary prose. */
function enterTarget(editor: Editor): number | null {
  const { doc, selection } = editor.state;
  const selected = tokenNodeSelection(selection);
  if (selected) return hasLinkedPrev(doc, selected.pos, selected.node) ? selected.pos : null;

  if (selection.empty) return null;
  const from = selection.from;
  const to = selection.to;
  if (from >= to) return null;
  const node = doc.nodeAt(from);
  if (!isToken(node)) return null;

  // One token selected as text: edit it when it is an attached attribute.
  if (from + node.nodeSize === to) {
    return hasLinkedPrev(doc, from, node) ? from : null;
  }
  // An entire compound reference selected: edit its trailing attribute.
  const chain = chainOfToken(doc, from);
  if (chain && chain.start === from && chain.end === to && chain.positions.length > 1) {
    return chain.positions[chain.positions.length - 1];
  }
  return null;
}

function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Wires compound-token keyboard and pointer behaviour onto a reports
 * RichTextEditor wrapper. Pair with the editor's `edit-report-attribute`
 * listener (which opens the attribute picker for the event's node position).
 */
export function useCompoundTokenNavigation(
  wrapperRef: React.RefObject<HTMLDivElement | null>,
): void {
  React.useEffect(() => {
    const root = wrapperRef.current;
    if (!root) return;

    let editor: Editor | null = null;
    let disposed = false;
    let normalizing = false;
    let lastPointer: { x: number; at: number } | null = null;

    const currentEditor = (): Editor | null => {
      const next = getReportTokenEditor(root);
      return next && !next.isDestroyed ? next : null;
    };

    const recentPointerX = (): number | null => {
      if (!lastPointer) return null;
      return Date.now() - lastPointer.at < 1200 ? lastPointer.x : null;
    };

    const normalizeSelection = (): void => {
      if (normalizing || disposed) return;
      const ed = currentEditor();
      if (!ed || !ed.isEditable || ed.view.composing) return;
      const { selection, doc } = ed.state;
      if (!selection.empty || !(selection instanceof TextSelection)) return;
      if (!isInternalBoundary(doc, selection.from)) return;
      const chain = chainAtBoundary(doc, selection.from);
      if (!chain) return;
      const target = boundaryNear(ed, chain, recentPointerX());
      normalizing = true;
      try {
        selectText(ed, target, target);
      } finally {
        normalizing = false;
      }
    };

    const bindEditorSelection = (): void => {
      const ed = currentEditor();
      if (ed === editor) return;
      if (editor) editor.off('selectionUpdate', normalizeSelection);
      editor = ed;
      if (editor) editor.on('selectionUpdate', normalizeSelection);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isImeConfirm(event)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const editable = root.querySelector<HTMLElement>('.tiptap');
      if (!editable || !(target instanceof Node) || !editable.contains(target)) return;
      const ed = currentEditor();
      if (!ed || !ed.isEditable || ed.view.composing) return;

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (handleArrow(ed, event.key, event.shiftKey)) consume(event);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        const pos = enterTarget(ed);
        if (pos == null) return;
        consume(event);
        root.dispatchEvent(new CustomEvent<number>('edit-report-attribute', { detail: pos, bubbles: true }));
      }
    };

    const onPointerDown = (event: PointerEvent): void => {
      lastPointer = { x: event.clientX, at: Date.now() };
    };

    const onMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const editable = root.querySelector<HTMLElement>('.tiptap');
      if (!editable || !editable.contains(target)) return;
      const ed = currentEditor();
      if (!ed || !ed.isEditable) return;
      lastPointer = { x: event.clientX, at: Date.now() };

      const chip = target.closest('.rt-token');
      if (chip) {
        // The kit NodeView still selects the individual clicked part. A second
        // tap on an already-selected attribute opens its picker.
        const selected = tokenNodeSelection(ed.state.selection);
        if (selected && hasLinkedPrev(ed.state.doc, selected.pos, selected.node)) {
          const dom = ed.view.nodeDOM(selected.pos) as Element | null;
          const selectedChip = dom && dom.classList?.contains('rt-token')
            ? dom
            : dom?.querySelector?.('.rt-token');
          if (selectedChip === chip) {
            root.dispatchEvent(new CustomEvent<number>('edit-report-attribute', { detail: selected.pos, bubbles: true }));
          }
        }
        return;
      }

      // A click in the painted gap / separator between linked parts must not
      // produce a caret at the internal seam.
      const hit = ed.view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (!hit || !isInternalBoundary(ed.state.doc, hit.pos)) return;
      const chain = chainAtBoundary(ed.state.doc, hit.pos);
      if (!chain) return;
      event.preventDefault();
      event.stopPropagation();
      const targetPos = boundaryNear(ed, chain, event.clientX);
      ed.view.focus();
      selectText(ed, targetPos, targetPos);
    };

    root.addEventListener('keydown', onKeyDown, true);
    root.addEventListener('pointerdown', onPointerDown, true);
    root.addEventListener('mousedown', onMouseDown, true);

    const observer = new MutationObserver(bindEditorSelection);
    observer.observe(root, { childList: true, subtree: true });
    bindEditorSelection();

    return () => {
      disposed = true;
      observer.disconnect();
      root.removeEventListener('keydown', onKeyDown, true);
      root.removeEventListener('pointerdown', onPointerDown, true);
      root.removeEventListener('mousedown', onMouseDown, true);
      if (editor) editor.off('selectionUpdate', normalizeSelection);
    };
  }, [wrapperRef]);
}

export default useCompoundTokenNavigation;
