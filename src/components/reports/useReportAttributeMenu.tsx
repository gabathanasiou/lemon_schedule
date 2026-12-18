import React from 'react';
import { SearchMenu, type SearchMenuHandle, type TokenItem, type TokenPartActivation } from '@gabriel/ui-kit';
import { getReportTokenEditor } from './reportTokenEditor';
import { areReportTokensLinked } from '../../lib/reportTokenLinks';

interface AttributeTarget {
  pos: number;
  key: string;
  parent: string;
  query: string;
}

/** Keep focus and selection in TipTap. An abandoned picker never rewrites the document.
 *  The kit's compound-token commands own activation/cancellation/replacement — this
 *  hook only owns the report attribute vocabulary and picker UI. */
export function useReportAttributeMenu(
  wrapper: React.RefObject<HTMLDivElement | null>,
  choices: (parent: string, query: string) => TokenItem[],
) {
  const [target, setTarget] = React.useState<AttributeTarget | null>(null);
  const anchor = React.useRef<HTMLElement | null>(null);
  const menu = React.useRef<SearchMenuHandle>(null);

  const editorNow = () => {
    const root = wrapper.current;
    return root ? getReportTokenEditor(root) : undefined;
  };

  const onTokenPartActivate = React.useCallback((part: TokenPartActivation) => {
    if (!areReportTokensLinked(part.parentKey, part.key)) return;
    const editor = editorNow();
    if (!editor?.isEditable) return;
    anchor.current = part.anchor;
    setTarget({ pos: part.pos, key: part.key, parent: part.parentKey, query: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrapper]);

  const onTokenPartCancel = React.useCallback(() => setTarget(null), []);
  const dismiss = () => setTarget(null);

  const cancel = () => {
    const editor = editorNow();
    if (editor?.isEditable) editor.commands.cancelTokenActivation();
    setTarget(null);
  };

  const items = target ? choices(target.parent, '').map(({ key, label }) => ({ id: key, label })) : [];
  const select = (id: string) => {
    const current = target;
    setTarget(null);
    const editor = editorNow();
    if (!current || !editor?.isEditable) return;
    const { doc } = editor.state;
    if (current.pos >= doc.content.size || doc.nodeAt(current.pos)?.attrs.field !== current.key) return;
    if (editor.commands.replaceTokenPart(id, current.pos)) editor.commands.focus(current.pos + 1);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!target) return;
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      dismiss();
      return;
    }
    const key = event.key;
    if (key === 'Escape') cancel();
    else if (key === 'ArrowUp' || key === 'ArrowDown') menu.current?.moveHighlight(key === 'ArrowUp' ? -1 : 1);
    else if (key === 'Enter') {
      // Controlled SearchMenu leaves an exact typed match unhighlighted.
      if (!menu.current?.activateHighlighted()) {
        const exact = items.filter(item => item.label.toLowerCase() === target.query.trim().toLowerCase());
        if (exact.length === 1) select(exact[0].id);
      }
    }
    else if (key === 'Backspace') setTarget({ ...target, query: target.query.slice(0, -1) });
    else if (key.length === 1) setTarget({ ...target, query: target.query + key });
    else {
      dismiss();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const panel = target && (
    <SearchMenu ref={menu} mode="inline" hideTrigger open browseAll highlightOnOpen
      anchorRef={anchor} panelWidth={240} maxMenuHeight={280}
      placeholder="Change attribute" selectedId={target.query ? undefined : target.key} query={target.query}
      items={items}
      onOpenChange={open => { if (!open) dismiss(); }}
      emptyTitle={target.query ? `No attributes matching “${target.query}”` : 'No attributes available'}
      onSelect={({ id }) => select(id)}
    />
  );
  return { panel, onKeyDown, onTokenPartActivate, onTokenPartCancel };
}
