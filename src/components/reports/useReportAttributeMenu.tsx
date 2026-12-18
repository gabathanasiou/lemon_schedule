import React from 'react';
import { SearchMenu, type SearchMenuHandle, type TokenItem } from '@gabriel/ui-kit';
import { getReportTokenEditor } from './reportTokenEditor';
import { areReportTokensLinked } from '../../lib/reportTokenLinks';

interface AttributeTarget {
  pos: number;
  key: string;
  parent: string;
  query: string;
}

/** Keep focus and selection in TipTap. An abandoned picker never rewrites the document. */
export function useReportAttributeMenu(
  wrapper: React.RefObject<HTMLDivElement | null>,
  choices: (parent: string, query: string) => TokenItem[],
) {
  const [target, setTarget] = React.useState<AttributeTarget | null>(null);
  const anchor = React.useRef<HTMLElement | null>(null);
  const menu = React.useRef<SearchMenuHandle>(null);
  React.useEffect(() => {
    const root = wrapper.current;
    if (!root) return;
    const open = (event: Event) => {
      const editor = getReportTokenEditor(root);
      if (!editor?.isEditable) return;
      const pos = (event as CustomEvent<number>).detail;
      const { nodeBefore, nodeAfter } = editor.state.doc.resolve(pos);
      const key = nodeAfter?.attrs.field;
      const parent = nodeBefore?.attrs.field;
      if (!parent || !key || !areReportTokensLinked(parent, key)) return;
      const dom = editor.view.nodeDOM(pos);
      if (dom?.nodeType !== 1) return;
      anchor.current = dom as HTMLElement;
      setTarget({ pos, key, parent, query: '' });
    };
    root.addEventListener('edit-report-attribute', open);
    return () => root.removeEventListener('edit-report-attribute', open);
  }, [wrapper]);

  const close = () => setTarget(null);
  const items = target ? choices(target.parent, '').map(({ key, label }) => ({ id: key, label })) : [];
  const select = (id: string) => {
    close();
    const editor = wrapper.current && getReportTokenEditor(wrapper.current);
    if (!target || !editor?.isEditable) return;
    const { pos, key } = target;
    const { doc, tr } = editor.state;
    if (pos >= doc.content.size || doc.nodeAt(pos)?.attrs.field !== key ||
        doc.resolve(pos).nodeBefore?.attrs.field !== target.parent) return;
    if (id !== key) editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { field: id }));
    editor.commands.focus(pos + 1);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!target) return;
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      close();
      return;
    }
    const key = event.key;
    if (key === 'Escape') close();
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
      close();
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
      onOpenChange={open => { if (!open) close(); }}
      emptyTitle={target.query ? `No attributes matching “${target.query}”` : 'No attributes available'}
      onSelect={({ id }) => select(id)}
    />
  );
  return { panel, onKeyDown };
}
