import type { MoneyCents } from '../../types';

/**
 * Category/account dialog rollups (roadmap 408). Unavailable metrics are
 * omitted; real zeros stay (a computed £0 actual is information, not absence).
 */
export interface BudgetNodeRollup {
  budgetCents: MoneyCents;
  actualCents?: MoneyCents;
  committedCents?: MoneyCents;
  efcCents?: MoneyCents;
}

export type NodeRollupMetricKey = 'budget' | 'actual' | 'committed' | 'efc';

export interface NodeRollupMetric {
  key: NodeRollupMetricKey;
  label: string;
  cents: MoneyCents;
}

const METRICS: readonly { key: NodeRollupMetricKey; label: string }[] = [
  { key: 'budget', label: 'Budget' },
  { key: 'actual', label: 'Actual' },
  { key: 'committed', label: 'Committed' },
  { key: 'efc', label: 'EFC' },
];

export function nodeRollupMetrics(rollup?: BudgetNodeRollup | null): NodeRollupMetric[] {
  if (!rollup) return [];
  return METRICS.flatMap(({ key, label }) => {
    const cents = key === 'budget'
      ? rollup.budgetCents
      : key === 'actual'
        ? rollup.actualCents
        : key === 'committed'
          ? rollup.committedCents
          : rollup.efcCents;
    return cents == null ? [] : [{ key, label, cents }];
  });
}
