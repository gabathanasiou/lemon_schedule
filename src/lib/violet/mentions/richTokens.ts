/** Helpers for the kit-token composer (RM-522): the RichTextEditor stores
 * `{{key}}` placeholders for token chips; Violet submits plain text tokens. */
import type { Project } from '../../../types';
import type { MentionSuggestion } from './types';

export const FIELD_CHIP_SEP = '\u0001';

export function fieldChipKey(baseToken: string, fieldKey: string): string {
  return `${baseToken}${FIELD_CHIP_SEP}${fieldKey}`;
}

export function splitFieldChipKey(key: string): { base: string; fieldKey: string } | null {
  const idx = key.indexOf(FIELD_CHIP_SEP);
  if (idx <= 0) return null;
  const base = key.slice(0, idx);
  const fieldKey = key.slice(idx + FIELD_CHIP_SEP.length);
  return fieldKey ? { base, fieldKey } : null;
}

/** Plain-text contribution of one stored chip key (the field attribute chip
 *  attaches as `.field` after its base chip). */
export function chipKeyPlainText(key: string): string {
  const field = splitFieldChipKey(key);
  return field ? `.${field.fieldKey}` : key;
}

export function plainTextToChipKeys(
  text: string,
  isTokenKey: (key: string) => boolean = key => key.startsWith('@'),
): { plain: string; keys: string[] } {
  const keys: string[] = [];
  let plain = '';
  const source = String(text ?? '');
  for (let i = 0; i < source.length;) {
    if (source.startsWith('{{', i)) {
      const end = source.indexOf('}}', i + 2);
      if (end > i + 2) {
        const key = source.slice(i + 2, end);
        if (isTokenKey(key)) {
          keys.push(key);
          plain += chipKeyPlainText(key);
          i = end + 2;
          continue;
        }
        // Unknown `{{...}}` is literal user text, never a chip placeholder
        // (prevents `{{yes}}`/`{{apply}}` turning into a confirmation command).
        plain += '{{';
        i += 2;
        continue;
      }
    }
    plain += source[i];
    i += 1;
  }
  return { plain, keys };
}

/** Decode the editor's stored HTML (or plain text) into Violet's flat text. */
export function editorHtmlToPlain(
  html: string,
  isTokenKey?: (key: string) => boolean,
): { plain: string; keys: string[] } {
  const source = String(html ?? '');
  if (!source) return { plain: '', keys: [] };
  if (!source.includes('<')) return plainTextToChipKeys(source, isTokenKey);
  const div = document.createElement('div');
  div.innerHTML = source;
  const text = (div.textContent || '').replace(/\u00a0/g, ' ');
  return plainTextToChipKeys(text, isTokenKey);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Plain text → stored value the kit editor accepts. */
export function plainToEditorHtml(plain: string): string {
  const source = String(plain ?? '');
  if (!source) return '';
  return `<p>${escapeHtml(source).replace(/\n/g, '<br>')}</p>`;
}

const PALETTE: Record<string, string> = {
  day: '#d97706',
  scene: '#2563eb',
  cast: '#7c3aed',
  prop: '#dc2626',
  props: '#dc2626',
  set: '#0f766e',
  element: '#475569',
  crew: '#0891b2',
  role: '#65a30d',
  dept: '#0891b2',
  location: '#15803d',
  line: '#b45309',
  account: '#b45309',
  global: '#b45309',
  field: '#6b7280',
};

export function mentionTokenColor(item: Pick<MentionSuggestion, 'namespace' | 'category'>): { text: string; bg: string } {
  const key = item.category || item.namespace;
  const text = PALETTE[item.namespace] || PALETTE[key] || '#7c3aed';
  return { text, bg: `${text}1f` };
}

export function projectMentionColor(category?: string): { text: string; bg: string } {
  if (category && PALETTE[category]) return { text: PALETTE[category], bg: `${PALETTE[category]}1f` };
  const hash = [...String(category || 'element')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const colors = ['#7c3aed', '#2563eb', '#0f766e', '#b45309', '#be185d', '#15803d', '#475569'];
  const text = colors[hash % colors.length];
  return { text, bg: `${text}1f` };
}

/** Caret offset inside the plain text extracted from the kit editor DOM. The
 *  chips are atoms: map each `.rt-token` to its stored key in document order. */
export function editorSelectionPlainOffsets(root: HTMLElement | null, keys: string[]): { start: number; end: number } | null {
  if (!root) return null;
  const selection = window.getSelection();
  if (!selection || !selection.anchorNode || !selection.focusNode) return null;
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
  const offsetAt = (targetNode: Node, targetOffset: number): number | null => {
    let total = 0;
    let tokenIndex = 0;
    let result: number | null = null;
    const walk = (node: Node, limitChildren?: number): void => {
      if (result != null) return;
      if (node.nodeType === 3) {
        const text = node.textContent || '';
        if (node === targetNode) {
          result = total + Math.max(0, Math.min(targetOffset, text.length));
          return;
        }
        total += text.length;
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as HTMLElement;
      if (el.classList.contains('rt-token')) {
        const key = keys[tokenIndex] || '';
        tokenIndex += 1;
        const len = chipKeyPlainText(key).length;
        if (node === targetNode) {
          result = total + (targetOffset > 0 ? len : 0);
          return;
        }
        total += len;
        return;
      }
      if (el.tagName === 'BR') return;
      const children = Array.from(node.childNodes);
      const stop = node === targetNode ? Math.min(limitChildren ?? children.length, children.length) : children.length;
      for (let i = 0; i < stop; i += 1) {
        walk(children[i], undefined);
        if (result != null) return;
      }
      if (node === targetNode) result = total;
    };
    walk(root, targetOffset);
    return result;
  };
  const anchor = offsetAt(selection.anchorNode, selection.anchorOffset);
  const focus = offsetAt(selection.focusNode, selection.focusOffset);
  if (anchor == null || focus == null) return null;
  return { start: Math.min(anchor, focus), end: Math.max(anchor, focus) };
}

/** Current plain text + caret from the live editor DOM (tokens resolved by
 *  their stored key order from the last onChange value). */
export function editorCurrentPlain(root: HTMLElement | null, keys: string[]): { plain: string; caret: number } | null {
  if (!root) return null;
  let plain = '';
  let tokenIndex = 0;
  const walk = (node: Node): void => {
    if (node.nodeType === 3) { plain += node.textContent || ''; return; }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.classList.contains('rt-token')) {
      const key = keys[tokenIndex] || '';
      tokenIndex += 1;
      plain += chipKeyPlainText(key);
      return;
    }
    if (el.tagName === 'BR') return;
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  walk(root);
  plain = plain.replace(/\u00a0/g, ' ');
  const offsets = editorSelectionPlainOffsets(root, keys);
  return { plain, caret: offsets?.end ?? plain.length };
}

export function editorProjectColor(project: Project, category: string | undefined): { text: string; bg: string } {
  if (category) {
    const custom = (project.customCategories || []).some(item => item.key === category);
    if (!custom && PALETTE[category]) return { text: PALETTE[category], bg: `${PALETTE[category]}1f` };
  }
  return projectMentionColor(category);
}

/** Map plain-text [start,end) offsets in the editor DOM to a DOM Range. Token
 *  chips count as their plain key length; ranges never need to split a token. */
export function domRangeForPlainOffsets(root: HTMLElement | null, keys: string[], start: number, end: number): Range | null {
  if (!root) return null;
  type Point = { node: Node; offset: number };
  // Prefer a point inside a text node: WebKit widens a range that starts at a
  // contenteditable=false token wrapper to include the whole chip (so typing
  // "." after a mention replaced the mention with the attribute chip).
  const textPoint = (target: number): Point | null => {
    let total = 0;
    let tokenIndex = 0;
    let result: Point | null = null;
    const walk = (node: Node): void => {
      if (result) return;
      if (node.nodeType === 3) {
        const text = node.textContent || '';
        if (text.length > 0 && target >= total && target <= total + text.length) {
          result = { node, offset: target - total };
          return;
        }
        total += text.length;
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as HTMLElement;
      if (el.classList.contains('rt-token')) {
        const key = keys[tokenIndex] || '';
        tokenIndex += 1;
        total += chipKeyPlainText(key).length;
        return;
      }
      if (el.tagName === 'BR') return;
      for (const child of Array.from(node.childNodes)) walk(child);
    };
    walk(root);
    return result;
  };
  const locate = (target: number): Point | null => {
    const inText = textPoint(target);
    if (inText) return inText;
    let total = 0;
    let tokenIndex = 0;
    let result: Point | null = null;
    const walk = (node: Node): void => {
      if (result) return;
      if (node.nodeType === 3) {
        const text = node.textContent || '';
        const len = text.length;
        if (target >= total && target <= total + len) {
          result = { node, offset: target - total };
          return;
        }
        total += len;
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as HTMLElement;
      if (el.classList.contains('rt-token')) {
        const key = keys[tokenIndex] || '';
        tokenIndex += 1;
        const len = chipKeyPlainText(key).length;
        if (target >= total && target <= total + len) {
          const parent = el.parentNode;
          if (parent) {
            const index = Array.prototype.indexOf.call(parent.childNodes, el);
            result = target === total + len
              ? { node: parent, offset: index + 1 }
              : { node: parent, offset: index };
          }
          return;
        }
        total += len;
        return;
      }
      if (el.tagName === 'BR') return;
      for (const child of Array.from(node.childNodes)) walk(child);
    };
    walk(root);
    return result;
  };
  const from = locate(start);
  const to = locate(end);
  if (!from || !to) return null;
  const range = document.createRange();
  try {
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
  } catch {
    return null;
  }
  return range;
}
