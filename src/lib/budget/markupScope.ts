import type { BudgetMarkup } from '../../types';

/** Package E (RM-334): markup scope/treatment helpers shared by the engine and
 *  the markup editor preview. A missing scope means legacy whole-budget;
 *  an explicit scope object with a restriction key (even an empty array) is
 *  scoped and never silently falls back to the whole budget. */
export function isWholeBudgetMarkup(markup: Pick<BudgetMarkup, 'appliesTo'>): boolean {
  const scope = markup.appliesTo;
  if (!scope) return true;
  if (scope.all === true) return true;
  if (scope.all === undefined && !('categories' in scope) && !('accounts' in scope) && !('groups' in scope)) return true;
  return false;
}

/** True for a credit explicitly marked as an estimated incentive (shown below
 *  gross, compared against gross). Ordinary credits keep legacy treatment. */
export function isEstimatedIncentiveMarkup(markup: Pick<BudgetMarkup, 'kind' | 'estimatedIncentive'>): boolean {
  return markup.kind === 'credit' && markup.estimatedIncentive === true;
}

/** Custom group ids selected on a scoped markup (built-in section kinds may
 *  also be stored in legacy data and are matched by the engine). */
export function markupSelectedGroupIds(markup: Pick<BudgetMarkup, 'appliesTo'>): string[] {
  return [...(markup.appliesTo?.groups || [])];
}

export function markupMarksUpLabel(markup: Pick<BudgetMarkup, 'marksUp'>): string {
  switch (markup.marksUp || 'both') {
    case 'base': return 'Base cost only';
    case 'fringes': return 'Fringes only';
    default: return 'Base + fringes';
  }
}
