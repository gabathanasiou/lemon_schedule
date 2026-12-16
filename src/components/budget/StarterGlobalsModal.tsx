import React from 'react';
import { Sparkles } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { BudgetGlobal } from '../../types';
import {
  buildStarterGlobalAdditions,
  parseStarterGlobalValue,
  planStarterGlobals,
  STARTER_GLOBALS,
  type StarterGlobalGroup,
} from '../../lib/budget/starterGlobals';
import { generateUUID } from '../../lib/utils';
import Checkbox from '../Checkbox';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import { BudgetInput } from './fields';

const GROUPS: readonly StarterGlobalGroup[] = ['People per day', 'Meals & overtime'];
const STATUS_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-card-border)] bg-[var(--ui-input-bg)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';

export interface StarterGlobalsModalProps {
  existing: readonly BudgetGlobal[];
  readOnly?: boolean;
  /** The active version's lock — may change while the chooser is open. */
  locked?: boolean;
  onClose: () => void;
  /** Receives all new entries together; the host dispatches one undo entry. */
  onAdd: (additions: BudgetGlobal[]) => void;
}

/**
 * Budget V1 package B — choose optional producer assumptions, edit their
 * starting values, and add them together. Existing symbols preview as skipped
 * and can never be overwritten. Nothing is written until Add selected.
 */
export default function StarterGlobalsModal({
  existing,
  readOnly = false,
  locked = false,
  onClose,
  onAdd,
}: StarterGlobalsModalProps) {
  const effectiveReadOnly = readOnly || locked;
  const plan = React.useMemo(() => planStarterGlobals(existing), [existing]);
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(
    plan.filter(item => !item.exists).map(item => item.definition.key),
  ));
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries(
    STARTER_GLOBALS.map(definition => [definition.key, String(definition.defaultValue)]),
  ));
  const [error, setError] = React.useState<string | null>(null);

  const available = plan.filter(item => !item.exists);
  const chosen = available.filter(item => selected.has(item.definition.key));
  const parsedErrors = React.useMemo(() => {
    const errors: Record<string, string> = {};
    for (const item of available) {
      if (!selected.has(item.definition.key)) continue;
      const parsed = parseStarterGlobalValue(values[item.definition.key] ?? '0');
      if (parsed.ok === false) errors[item.definition.key] = parsed.error;
    }
    return errors;
  }, [available, selected, values]);
  const hasErrors = Object.keys(parsedErrors).length > 0;
  const canAdd = !effectiveReadOnly && chosen.length > 0 && !hasErrors;

  const toggle = (key: string, checked: boolean) => {
    setError(null);
    setSelected(prev => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleAdd = () => {
    if (!canAdd) return;
    const selections: { key: string; value: number }[] = [];
    for (const item of chosen) {
      const parsed = parseStarterGlobalValue(values[item.definition.key] ?? '0');
      if (parsed.ok === false) {
        setError(parsed.error);
        return;
      }
      selections.push({ key: item.definition.key, value: parsed.value });
    }
    const result = buildStarterGlobalAdditions(existing, selections, generateUUID);
    if (result.ok === false) {
      setError(result.error);
      return;
    }
    if (result.value.additions.length === 0) {
      setError('All selected starters already exist — nothing was added.');
      return;
    }
    onAdd(result.value.additions);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add starter globals"
      icon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
      width="max-w-xl"
      footer={(
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton onClick={handleAdd} disabled={!canAdd} data-starter-globals-submit>
            Add selected{chosen.length > 0 ? ` (${chosen.length})` : ''}
          </ModalFooterButton>
        </ModalFooter>
      )}
    >
      <div className="space-y-3 px-5 py-4" data-starter-globals-modal>
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Optional estimating assumptions shared by every budget version. Pick the entries to add and edit their
          starting values — values such as 0 are your placeholders, not recommended rates. Existing symbols are skipped, never overwritten.
        </p>
        {error && (
          <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-400">
            {error}
          </p>
        )}
        {effectiveReadOnly && (
          <p
            role="status"
            className="rounded-md border border-[color:var(--ui-card-border)] bg-[var(--ui-card-bg)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]"
            data-starter-globals-readonly
          >
            {locked
              ? 'The active budget version is locked — unlock it before adding shared globals.'
              : 'View only — additions are disabled.'}
          </p>
        )}
        {GROUPS.map(group => {
          const items = plan.filter(item => item.definition.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group} className="rounded-lg border border-[color:var(--ui-card-border)] bg-[var(--ui-card-bg)]" aria-label={group}>
              <h3 className="border-b border-[color:var(--ui-card-border)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-muted)]">
                {group}
              </h3>
              <div className="divide-y divide-[color:var(--ui-card-border)]">
                {items.map(item => {
                  const definition = item.definition;
                  const isSelected = !item.exists && selected.has(definition.key);
                  const rowError = isSelected ? parsedErrors[definition.key] : undefined;
                  const checkboxId = `starter-global-check-${definition.key}`;
                  const descriptionId = `starter-global-desc-${definition.key}`;
                  const errorId = `starter-global-error-${definition.key}`;
                  const describedBy = [descriptionId, rowError ? errorId : ''].filter(Boolean).join(' ');
                  return (
                    <div
                      key={definition.key}
                      className="flex min-h-[44px] items-center gap-2.5 px-3 py-2 pointer-coarse:min-h-[52px]"
                      data-starter-global-row={definition.symbol}
                      data-starter-global-exists={item.exists ? 'true' : undefined}
                      data-starter-global-selected={isSelected ? 'true' : 'false'}
                    >
                      <Checkbox
                        id={checkboxId}
                        variant="plain"
                        checked={isSelected}
                        onChange={checked => toggle(definition.key, checked)}
                        disabled={effectiveReadOnly || item.exists}
                        className="shrink-0 p-2 -m-2 pointer-coarse:p-3 pointer-coarse:-m-3"
                      />
                      <label
                        htmlFor={checkboxId}
                        className={`min-w-0 flex-1 ${item.exists || effectiveReadOnly ? 'cursor-default' : 'cursor-pointer'}`}
                      >
                        <span className="flex flex-wrap items-center gap-1.5">
                          <code className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{definition.symbol}</code>
                          {item.exists && (
                            <span className={STATUS_PILL} data-starter-global-collision>
                              Already exists — skipped
                            </span>
                          )}
                        </span>
                        <span id={descriptionId} className="block text-[11px] leading-snug text-[color:var(--ui-text-muted)]">
                          {definition.description}
                        </span>
                        {rowError && (
                          <span id={errorId} role="alert" className="mt-0.5 block text-[10px] text-[color:var(--ui-danger-text)]">
                            {rowError}
                          </span>
                        )}
                      </label>
                      {!item.exists && (
                        <div className="w-24 shrink-0">
                          <BudgetInput
                            value={values[definition.key] ?? '0'}
                            readOnly={effectiveReadOnly || !isSelected}
                            placeholder="0"
                            ariaLabel={`Value for ${definition.symbol}`}
                            ariaInvalid={!!rowError}
                            ariaDescribedBy={describedBy}
                            inputMode="decimal"
                            className={`${inputCls('md')} w-full text-right tabular-nums disabled:cursor-not-allowed disabled:opacity-50`}
                            onCommit={raw => {
                              setError(null);
                              setValues(prev => ({ ...prev, [definition.key]: raw }));
                            }}
                          />
                        </div>
                      )}
                      {item.exists && (
                        <span
                          className="w-24 shrink-0 truncate text-right text-[10px] tabular-nums text-[color:var(--ui-text-muted)]"
                          data-starter-global-existing
                          aria-label={`Current value for ${definition.symbol}`}
                          title={item.existing?.formula ? `=${item.existing.formula}` : String(item.existing?.value ?? 0)}
                        >
                          {item.existing?.formula ? `=${item.existing.formula}` : String(item.existing?.value ?? 0)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        {available.length === 0 && (
          <p className="text-xs text-[color:var(--ui-text-faint)]" data-starter-globals-all-exist>
            All starter globals already exist — nothing to add.
          </p>
        )}
      </div>
    </Modal>
  );
}
