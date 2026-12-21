import React from 'react';
import { Copy, MoreHorizontal, Trash2 } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../types';
import { excludedDependencyLineNames, flatBudgetLines, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import { formatMoney } from '../../lib/budget/format';
import { budgetQtyState } from '../../lib/budget/lineQty';
import {
  deriveLineDialogBadges, deriveLineDialogErrors,
  type LineDialogTab, type LineFieldError, type LineFieldKey,
} from '../../lib/budget/lineDialog';
import { LineContextHeader } from './lineModal/LineContextHeader';
import { LineEditor } from './lineModal/LineEditor';

/** The per-line editor (`docs/BUDGETING-SURFACES.md` §2; roadmap 408 tabs).
 *  All writes commit on blur/pick; no Save button, no per-keystroke
 *  persistence. The context header (account, active overrides, errors), total,
 *  secondary actions menu and Done stay persistent across tabs. */
export function BudgetLinePanel({
  adjustments, onClose, line, model, project, readOnly, initialTab = 'general',
  onUpdate, onDelete, onDuplicate, onLink, onUnlink, onPin, onUnpin,
}: {
  adjustments: React.ReactNode;
  onClose: () => void;
  line: BudgetLine;
  model: BudgetModel;
  project: Project;
  readOnly: boolean;
  /** Link/pin → Schedule, Σ → Formulas, info → General. */
  initialTab?: LineDialogTab;
  onUpdate: (updates: Partial<BudgetLine>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}) {
  const computed: ComputedBudgetLine | undefined = flatBudgetLines(model).find(item => item.line.id === line.id);
  const fallbackAccount = model.budget.accounts?.find(account => account.id === line.accountId);
  const category = computed?.category ?? model.budget.categories?.find(cat => cat.id === fallbackAccount?.categoryId);
  const account = computed?.account ?? fallbackAccount;
  const qtyState = computed ? budgetQtyState(line, computed) : null;
  const errors = computed?.errors ?? [];
  const editable = !readOnly && !model.version.locked;
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<LineFieldError[]>([]);

  React.useEffect(() => {
    setMoreOpen(false);
  }, [line.id]);

  React.useEffect(() => {
    setFieldErrors([]);
  }, [line.id]);

  const setFieldValidation = React.useCallback((field: LineFieldKey, error: string | null) => {
    setFieldErrors(prev => {
      const exists = prev.some(item => item.field === field);
      if (!error) return exists ? prev.filter(item => item.field !== field) : prev;
      const rest = prev.filter(item => item.field !== field);
      return [...rest, { field, message: error }];
    });
  }, []);

  const badgeInput = { line, errors, qtyState, fieldErrors };
  // All line fields live on General now: form/schedule errors roll up there.
  // Informational pills (Rate override, Linked/Pinned, Formula wins) duplicate
  // values already shown in the fields; keep only error badges and the active
  // adjustment count.
  const derivedBadges = deriveLineDialogBadges(badgeInput);
  const generalErrorCount = [
    ...derivedBadges.general,
    ...derivedBadges.schedule,
    ...derivedBadges.formulas,
  ].filter(badge => badge.tone === 'error').reduce((sum, badge) => sum + (badge.count ?? 0), 0);
  const keepAdjustmentBadge = (badge: { tone: string; count?: number }) => badge.tone === 'error' || badge.count != null;
  const badges: Record<LineDialogTab, typeof derivedBadges.general> = {
    general: generalErrorCount > 0
      ? [{ tone: 'error', count: generalErrorCount, label: generalErrorCount === 1 ? 'error' : 'errors' }]
      : [],
    schedule: [],
    adjustments: derivedBadges.adjustments.filter(keepAdjustmentBadge),
    formulas: [],
  };
  const displayErrors = deriveLineDialogErrors(badgeInput);
  const dependencyNames = computed ? excludedDependencyLineNames(model, computed) : [];
  const excludedNote = computed && !computed.included
    ? `${formatMoney(computed.localTotalCents, { ...model.settings, currencySymbol: computed.currencySymbol })} estimate · ${formatMoney(0, { ...model.settings, currencySymbol: computed.currencySymbol })} included${computed.exclusionReasons.length ? ` — ${computed.exclusionReasons.join(' · ')}` : ''}${computed.excludedWithSpend ? ` · ${formatMoney(computed.recordedSpendCents, model.settings)} recorded spend` : ''}`
    : '';

  return (
    <section data-budget-line-panel className="flex min-h-0 flex-1 flex-col" onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node)) return;
      // FormulaField prevents the native Escape default after reverting. Open suggestions stop propagation.
      if (!event.defaultPrevented || (event.target as Element).closest('[data-formula-field]')) onClose();
    }}>
      <h2 className="shrink-0 truncate px-4 pt-3 text-sm font-semibold text-[color:var(--ui-text-strong)]">Line — {line.description || 'Untitled'}</h2>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-custom">
        <LineContextHeader category={category} account={account} errors={displayErrors} />
        {excludedNote && (
          <div className="mx-5 mt-2 rounded border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-2.5 py-1.5 text-[11px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-line-excluded>
            {excludedNote}
          </div>
        )}
        {dependencyNames.length > 0 && (
          <div className="mx-5 mt-2 rounded border border-[color:var(--ui-warning-border)] bg-[var(--ui-warning-bg)] px-2.5 py-1.5 text-[11px] leading-snug text-[color:var(--ui-warning-text)]" data-budget-line-dependency>
            Uses excluded totals from {dependencyNames.join(', ')}. Those values stay effective while the referenced line is excluded.
          </div>
        )}
        <LineEditor
          adjustments={adjustments}
          key={`${line.id}:${initialTab}`}
          line={line}
          computed={computed}
          model={model}
          project={project}
          editable={editable}
          qtyState={qtyState}
          badges={badges}
          initialTab={initialTab}
          fieldErrors={fieldErrors}
          onFieldValidationChange={setFieldValidation}
          onUpdate={onUpdate}
          onLink={onLink}
          onUnlink={onUnlink}
          onPin={onPin}
          onUnpin={onUnpin}
        />
      </div>
      <div className="flex shrink-0 items-center gap-3 border-t border-[var(--ui-border)] px-3 py-2">
          <div className="mr-auto">
            <DropdownMenu
              open={moreOpen}
              onOpenChange={setMoreOpen}
              width="w-44"
              theme="light"
              trigger={
                <Button
                  variant="subtle"
                  disabled={!editable}
                  aria-haspopup="menu"
                  aria-label="More line actions"
                  title="More actions"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" /> More
                </Button>
              }
            >
              <DropdownItem onClick={() => { setMoreOpen(false); onDuplicate(); }}>
                <span className="inline-flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5" /> Duplicate
                </span>
              </DropdownItem>
              <DropdownItem onClick={() => { setMoreOpen(false); onDelete(); }}>
                <span className="inline-flex items-center gap-2 text-red-600">
                  <Trash2 className="w-3.5 h-3.5" /> Delete line
                </span>
              </DropdownItem>
            </DropdownMenu>
          </div>
          <div className="text-xs font-semibold text-[color:var(--ui-text-strong)]" data-budget-line-total>
            {computed ? formatMoney(computed.localTotalCents, { ...model.settings, currencySymbol: computed.currencySymbol }) : ''}
          </div>
          <Button variant="outline" onClick={onClose}>Done</Button>
      </div>
    </section>
  );
}
