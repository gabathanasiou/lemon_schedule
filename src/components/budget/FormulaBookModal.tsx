import React, { useMemo } from 'react';
import { BookOpen } from 'lucide-react';
import { FormulaBrowserDialog, ThemeProvider } from '@gabriel/ui-kit';
import type { FormulaCatalogEntry } from '@gabriel/ui-kit';
import { clipboardWrite } from '../../lib/utils';
import { getModalThemeOverride } from '../../lib/modalDevTheme';
import { useLocalOverlaySignal } from '../../lib/localOverlaySignal';
import { projectModalThemeOf } from '../../lib/projectTheme';
import { useProjectTheme } from '../../store';
import type { FormulaBookEntry } from '../../lib/budget/formulaBook';
import {
  FORMULA_BOOK_ALL_LABEL,
  FORMULA_BOOK_CATEGORY_LABELS,
  FORMULA_BOOK_CATEGORY_ORDER,
  buildFormulaBookCatalog,
  formulaBookEntryAction,
} from './formulaBookCatalog';

/* Mirrors `src/components/Modal.tsx`'s dev-only `?modalTheme=light|dark`
   harness. Follow-up: export that resolver from the Modal shim (or accept
   theme props on the kit dialog) so this copy can be deleted. */
function modalThemeHarness(): 'light' | 'dark' | undefined {
  if (typeof window === 'undefined') return undefined;
  if (!import.meta.env.DEV && localStorage.getItem('LEMON_AGENT') !== '1') return undefined;
  const [value] = (new URLSearchParams(window.location.search).get('modalTheme') || '').split(',');
  return value === 'light' || value === 'dark' ? value : undefined;
}

/**
 * The searchable formula reference (roadmap 346/440, kit adoption 469) — ONE
 * modal shared by every `FormulaField` and Library reference mode; the field
 * keeps its caret/insert logic and supplies the registry entries. Budget's
 * guide/error rows and value summaries map onto the shared kit
 * `FormulaBrowserDialog` (`variant="book"`), which owns the chrome, category
 * rail/select with counts, rows, keyboard navigation, search and details pane.
 * Extracted so the Modals Studio can preview it without opening a budget
 * sheet. */
export function FormulaBookModal({
  open, onClose, entries, readOnly, onInsert, showInsert = true, onReferenceLine, initialQuery = '',
}: {
  open: boolean;
  onClose: () => void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  /** Return `false` to keep the book open when insertion was not possible. */
  onInsert: (entry: FormulaBookEntry) => boolean | void;
  /** Reference-only hosts (Library → Globals) swap Insert for Copy syntax. */
  showInsert?: boolean;
  /** Line fields only: insert `@` at the caret and open the line picker. */
  onReferenceLine?: () => void;
  /** Reference-only hosts (global Help search): prefill the search field. */
  initialQuery?: string;
}) {
  const modalTheme = projectModalThemeOf(useProjectTheme());
  /* The shared kit dialog renders the kit Modal directly, so mirror the app
     Modal shim's overlay ladder (project accent/surface, dev theme override +
     `?modalTheme=` harness), default dark, and its presence signal here. */
  const mode = getModalThemeOverride() ?? modalThemeHarness() ?? 'dark';
  useLocalOverlaySignal('modal', open);

  const hasReferenceLine = Boolean(onReferenceLine);
  const canReferenceLine = showInsert && hasReferenceLine;
  const catalog = useMemo(
    () => buildFormulaBookCatalog(entries, { hasReferenceLine }),
    [entries, hasReferenceLine],
  );

  // The shared kit browser owns its internal query state; Help-search entry
  // seeds it through the real input so filtering/keyboard state stays native.
  React.useEffect(() => {
    if (!open || !initialQuery) return;
    let tries = 0;
    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      const input = document.querySelector<HTMLInputElement>(
        '[data-formula-browser-variant="book"] [data-formula-browser-search], [data-formula-browser] [data-formula-browser-search]',
      );
      if (!input) {
        if (tries++ < 30) requestAnimationFrame(apply);
        return;
      }
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(input, initialQuery);
      else input.value = initialQuery;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const frame = requestAnimationFrame(apply);
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [open, initialQuery]);

  const insertEntry = (entry: FormulaCatalogEntry): boolean | void => {
    const source = catalog.sourceByKey.get(entry.key);
    if (!source) return false;
    return onInsert(source);
  };

  return (
    <ThemeProvider mode={mode} accent={modalTheme.accent} surface={modalTheme.surface}>
      <FormulaBrowserDialog
        open={open}
        onClose={onClose}
        entries={catalog.entries}
        onInsert={insertEntry}
        variant="book"
        title="Formula book"
        icon={<BookOpen className="w-3.5 h-3.5" />}
        width="max-w-[860px]"
        searchPlaceholder="Search functions, symbols and references…"
        emptyLabel="No entries in this category."
        allCategoryLabel={FORMULA_BOOK_ALL_LABEL}
        categoryLabels={FORMULA_BOOK_CATEGORY_LABELS}
        categoryOrder={FORMULA_BOOK_CATEGORY_ORDER}
        showInsert={showInsert}
        onReferenceLine={onReferenceLine}
        onCopy={text => { void clipboardWrite(text); }}
        entryAction={entry => formulaBookEntryAction(entry, { showInsert, canReferenceLine })}
        readOnly={readOnly}
      />
    </ThemeProvider>
  );
}
