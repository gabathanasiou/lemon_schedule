import React, { useMemo } from 'react';
import type { FixtureContext, SurfaceRender } from '../types';
import { meta } from '../surfaces/budget';
import { BudgetGlobalModal } from '../../../components/budget/BudgetGlobalModal';
import { BudgetGroupModal } from '../../../components/budget/BudgetGroupModal';
import { BudgetMarkupModal } from '../../../components/budget/BudgetMarkupModal';
import { FixedFeeConversionModal } from '../../../components/budget/FixedFeeConversionModal';
import { BudgetInspector } from '../../../components/budget/BudgetInspector';
import { planFixedFeeConversion } from '../../../lib/budget/fixedFee';
import { BudgetLineModal } from '../../../components/budget/BudgetLineModal';
import { BudgetNodeModal } from '../../../components/budget/BudgetNodeModal';
import { BudgetTrashModal } from '../../../components/budget/BudgetTrashModal';
import { ExpenseModal } from '../../../components/budget/ExpenseModal';
import { FormulaBookModal } from '../../../components/budget/FormulaBookModal';
import StarterGlobalsModal from '../../../components/budget/StarterGlobalsModal';
import { BudgetHelpModal } from '../../../components/budget/BudgetHelpModal';
import { PayProfilesModal } from '../../../components/production/day/pay/PayProfilesModal';
import { starterPayProfiles } from '../../../lib/payProfiles';
import { ScheduleReviewModal } from '../../../components/budget/ScheduleReviewModal';
import { activeBudgetVersion, makeBlankBudget, makeBudgetFringe, makeBudgetGroup, makeBudgetLine, makeBudgetMarkup, makeExpense } from '../../../lib/budget/model';
import { computeBudget } from '../../../lib/budget/calc';
import { computeScheduleBudgetDiff } from '../../../lib/budget/diff';
import { buildFormulaBook } from '../../../lib/budget/formulaBook';
import type { Budget, BudgetAccount, BudgetCategory, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetLine, Project } from '../../../types';

/**
 * Budget group (roadmap 374). The budget editors take a chart/model object, so
 * the fixtures build a LOCAL demo model when the open project has no usable
 * budget (a category, an account and one shoot-days-linked line) and pass a
 * cloned project to the modal. Nothing is written to the store by the fixture
 * itself; edits made inside the real modal use the real callbacks (the line/
 * node tests pass no-ops, as those editors receive their data by props).
 */

type Id = (typeof meta)[number]['id'];

interface BudgetDemo {
  project: Project;
  budget: Budget;
  model: NonNullable<ReturnType<typeof computeBudget>>;
  line: BudgetLine;
  category: BudgetCategory;
  account: BudgetAccount;
}

const DEMO_CATEGORY: BudgetCategory = {
  id: 'studio-category',
  number: '1000',
  name: 'Production',
  group: 'atl',
  sort: 0,
};

const DEMO_ACCOUNT: BudgetAccount = {
  id: 'studio-account',
  categoryId: DEMO_CATEGORY.id,
  number: '1100',
  name: 'Cast',
  sort: 0,
};

function useBudgetDemo(ctx: FixtureContext): BudgetDemo {
  return useMemo(() => {
    const source = ctx.project!;
    const real = source.budget;
    const realVersion = real ? activeBudgetVersion(real) : undefined;
    const realLine = realVersion?.lines[0];
    if (real && realVersion && realLine) {
      const model = computeBudget(source);
      const account = real.accounts.find(a => a.id === realLine.accountId);
      const category = account ? real.categories.find(c => c.id === account.categoryId) : undefined;
      if (model && account && category) {
        return { project: source, budget: real, model, line: realLine, category, account };
      }
    }

    const line = makeBudgetLine({
      accountId: DEMO_ACCOUNT.id,
      description: 'Lead cast — shoot days',
      qty: 1,
      unit: 'unit-each',
      rateCents: 250000,
      source: { kind: 'shootDays' },
    });
    const budget = makeBlankBudget('Studio demo', {
      categories: [DEMO_CATEGORY],
      accounts: [DEMO_ACCOUNT],
      globals: [
        { id: 'studio-global', symbol: 'CONT', description: 'Contingency', formula: '10' },
      ],
    });
    budget.versions[0].lines = [line];
    const demoProject: Project = { ...source, budget };
    const model = computeBudget(demoProject)!;
    return {
      project: demoProject,
      budget,
      model,
      line,
      category: DEMO_CATEGORY,
      account: DEMO_ACCOUNT,
    };
  }, [ctx.project]);
}

/** Deterministic three-shoot-day schedule for the roadmap 408 line scenarios,
 *  so live counts always resolve regardless of the open project's slate. */
function withDemoShootDays(source: Project): Project {
  const version = source.versions.find(v => v.id === source.activeVersionId) ?? source.versions[0];
  if (!version) return source;
  const rows = [
    { id: 'studio-pinned-daybreak', type: 'DAYBREAK' as const, containerId: 1, order: 0, daybreakCallTime: '08:00', pinned: true },
    ...Array.from({ length: 3 }, (_, index) => ({
      id: `studio-shoot-day-${index + 1}`,
      type: 'DAYBREAK' as const,
      containerId: 1,
      order: index + 1,
      daybreakCallTime: '08:00',
    })),
  ];
  return {
    ...source,
    versions: source.versions.map(v => (v.id === version.id ? { ...v, rows } : v)),
  };
}

interface LineScenarioOptions {
  locked?: boolean;
  fringes?: BudgetFringe[];
  groups?: BudgetGroup[];
}

function buildLineScenario(
  source: Project,
  partial: Partial<BudgetLine>,
  options: LineScenarioOptions = {},
): BudgetDemo {
  const base = withDemoShootDays(source);
  const line = makeBudgetLine({
    accountId: DEMO_ACCOUNT.id,
    description: 'Lead cast — shoot days',
    qty: 1,
    unit: 'unit-flat',
    rateCents: 250000,
    ...partial,
    id: 'studio-line',
    sort: 0,
  });
  const budget = makeBlankBudget('Studio line scenario', {
    categories: [DEMO_CATEGORY],
    accounts: [DEMO_ACCOUNT],
    fringes: options.fringes,
    groups: options.groups,
    globals: [{ id: 'studio-global', symbol: 'CONT', description: 'Contingency', formula: '10' }],
  });
  budget.versions[0].lines = [line];
  if (options.locked) {
    budget.versions[0].locked = true;
    budget.versions[0].lockedAt = Date.now();
  }
  const project: Project = { ...base, budget };
  const model = computeBudget(project)!;
  return { project, budget, model, line, category: DEMO_CATEGORY, account: DEMO_ACCOUNT };
}

function useLineScenario(ctx: FixtureContext, partial: Partial<BudgetLine>, options: LineScenarioOptions = {}): BudgetDemo {
  return useMemo(() => buildLineScenario(ctx.project!, partial, options), [ctx.project]);
}

function LineModalPreview({ ctx, demo, readOnly = false }: { ctx: FixtureContext; demo: BudgetDemo; readOnly?: boolean }) {
  return (
    <BudgetLineModal
      open
      onClose={ctx.close}
      line={demo.line}
      model={demo.model}
      project={demo.project}
      readOnly={readOnly}
      onUpdate={() => {}}
      onDelete={() => {}}
      onDuplicate={() => {}}
      onLink={() => {}}
      onUnlink={() => {}}
      onPin={() => {}}
      onUnpin={() => {}}
    />
  );
}

function BudgetLineFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLineUnlinkedFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(ctx, {
    description: 'Camera package',
    qty: 5,
    unit: 'unit-day',
    rateCents: 120000,
  });
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLinePinnedFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(ctx, {
    description: 'Set operations — pinned',
    source: { kind: 'shootDays' },
    qtyOverride: 12,
    unit: 'unit-day',
    rateCents: 50000,
  });
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLineFormulaFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(ctx, {
    description: 'Lead cast — formula driven',
    source: { kind: 'shootDays' },
    qtyFormula: 'SHOOT_DAYS * 2',
    rateFormula: 'CONT * 10000',
    unit: 'unit-day',
    rateCents: 50000,
  });
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLineFormulaErrorFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(ctx, {
    description: 'Grip kit — formula error',
    source: { kind: 'shootDays' },
    qtyFormula: 'NOPE * 2',
    unit: 'unit-day',
    rateCents: 25000,
  });
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLineFringesFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(
    ctx,
    {
      description: 'Lead cast — fringe example',
      source: { kind: 'shootDays' },
      unit: 'unit-day',
      rateCents: 50000,
      fringes: ['studio-fringe-payroll', 'studio-fringe-per-diem'],
      groups: ['studio-group-atl'],
    },
    {
      groups: [
        makeBudgetGroup({ id: 'studio-group-atl', name: 'ATL' }),
        makeBudgetGroup({ id: 'studio-group-btl', name: 'BTL' }),
      ],
      fringes: [
        makeBudgetFringe({ id: 'studio-fringe-payroll', name: 'Payroll tax', calc: 'percent', percent: 15 }),
        makeBudgetFringe({ id: 'studio-fringe-per-diem', name: 'Per diem', calc: 'fixedPerUnit', amountCents: 5000 }),
        makeBudgetFringe({ id: 'studio-fringe-insurance', name: 'Insurance (ATL)', calc: 'percent', percent: 5, groups: ['studio-group-atl'] }),
      ],
    },
  );
  return <LineModalPreview ctx={ctx} demo={demo} />;
}

function BudgetLineLockedFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useLineScenario(
    ctx,
    {
      description: 'Set operations — locked version',
      source: { kind: 'shootDays' },
      qtyOverride: 3,
      unit: 'unit-day',
      rateCents: 50000,
    },
    { locked: true },
  );
  return <LineModalPreview ctx={ctx} demo={demo} readOnly />;
}

function BudgetNodeFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  return (
    <BudgetNodeModal
      open
      kind="category"
      category={demo.category}
      account={demo.account}
      readOnly={false}
      onClose={ctx.close}
      onUpdateCategory={() => {}}
      onUpdateAccount={() => {}}
      onDelete={() => {}}
      onAdd={() => {}}
      rollup={{ budgetCents: demo.model.totals.baseCents }}
      settings={demo.model.settings}
    />
  );
}

function BudgetGroupFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  return (
    <BudgetGroupModal
      open
      group={demo.budget.groups[0]}
      readOnly={false}
      onClose={ctx.close}
      onUpdate={() => {}}
      onDelete={() => {}}
    />
  );
}

function BudgetGlobalFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const global: BudgetGlobal = demo.budget.globals[0] ?? {
    id: 'studio-global',
    symbol: 'CONT',
    description: 'Contingency',
    formula: '10',
  };
  return (
    <BudgetGlobalModal
      open
      global={global}
      globals={demo.budget.globals.length ? demo.budget.globals : [global]}
      systemValues={{}}
      readOnly={false}
      onClose={ctx.close}
      onUpdate={() => {}}
      onDelete={() => {}}
    />
  );
}

function BudgetMarkupFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const markup = demo.budget.markups?.[0] ?? makeBudgetMarkup({
    id: 'studio-markup',
    name: 'Contingency',
    kind: 'markup',
    calc: 'percent',
    percent: 10,
    appliesTo: { all: true },
    sort: 0,
  });
  return (
    <BudgetMarkupModal
      open
      markup={markup}
      settings={demo.model.settings}
      model={demo.model}
      readOnly={false}
      onClose={ctx.close}
      onUpdate={() => {}}
      onDelete={() => {}}
    />
  );
}

function ExpenseFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const expense = ctx.project!.expenses?.[0] ?? makeExpense({
    description: 'Catering — Day 1',
    vendor: 'Craft Services',
    amountCents: 125000,
    accountId: demo.account.id,
    lineId: demo.line.id,
    dayDate: ctx.picks.dayDate,
    dayNumber: 1,
    notes: 'Breakfast + lunch for the unit.',
  });
  const expenses = ctx.project!.expenses?.length ? ctx.project!.expenses : [expense];
  return (
    <ExpenseModal
      expenseId={expense.id}
      project={{ ...ctx.project!, expenses }}
      dispatch={ctx.dispatch}
      onClose={ctx.close}
    />
  );
}

function ScheduleReviewFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const diff = computeScheduleBudgetDiff(demo.project, demo.model.version.id, { model: demo.model });
  if (!diff) {
    return <p className="p-6 text-xs text-[color:var(--ui-text-muted)]">This project has no budget model to review.</p>;
  }
  return (
    <ScheduleReviewModal
      open
      onClose={ctx.close}
      project={demo.project}
      diff={diff}
      settings={demo.model.settings}
      readOnly={false}
      onApply={() => ctx.close()}
    />
  );
}

function BudgetTrashFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const trash = demo.budget.versionTrash?.length
    ? demo.budget.versionTrash
    : [{
        version: { ...demo.budget.versions[0], id: 'studio-trash', name: 'v00 — pre-shoot' },
        deletedAt: Date.now() - 86400000,
      }];
  return (
    <BudgetTrashModal
      open
      onClose={ctx.close}
      trash={trash}
      onRestore={() => ctx.close()}
    />
  );
}

function FormulaBookFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const entries = buildFormulaBook({}, demo.budget.globals);
  return (
    <FormulaBookModal
      open
      onClose={ctx.close}
      entries={entries}
      onInsert={() => ctx.close()}
    />
  );
}

function StarterGlobalsFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const existing: BudgetGlobal[] = [
    ...(demo.budget.globals || []),
    { id: 'studio-crew', symbol: 'CREW', description: 'Existing crew assumption', value: 35 },
  ];
  return (
    <StarterGlobalsModal
      existing={existing}
      onClose={ctx.close}
      onAdd={(additions) => {
        if (ctx.project?.budget) {
          ctx.dispatch({
            type: 'SET_BUDGET_LIBRARY',
            payload: {
              key: 'globals',
              value: [...(ctx.project.budget.globals || []), ...additions],
            },
          });
        }
        ctx.close();
      }}
    />
  );
}

function PayProfilesFixture({ ctx }: { ctx: FixtureContext }) {
  const stored = ctx.project!.productionInfo?.paySettings;
  const settings = useMemo(
    () => stored ?? { profiles: starterPayProfiles() },
    [stored],
  );
  return (
    <PayProfilesModal
      settings={settings}
      locked={false}
      onChange={next => ctx.dispatch({ type: 'SET_PAY_SETTINGS', payload: next })}
      onClose={ctx.close}
    />
  );
}

function FixedFeeConversionFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  const plan = planFixedFeeConversion(demo.project, demo.line.id, 'unit-flat');
  if (!plan) return <p className="p-6 text-xs text-[color:var(--ui-text-muted)]">This line is already a fixed-fee deal.</p>;
  return (
    <FixedFeeConversionModal
      open
      plan={plan}
      settings={demo.model.settings}
      onCancel={ctx.close}
      onConfirm={ctx.close}
    />
  );
}

function BudgetInspectorFixture({ ctx }: { ctx: FixtureContext }) {
  const demo = useBudgetDemo(ctx);
  return (
    <BudgetInspector
      open
      narrow
      project={demo.project}
      model={demo.model}
      readOnly={false}
      selectedLine={demo.model.categories[0]?.accounts[0]?.lines[0] ?? null}
      onClose={ctx.close}
      onOpenLibrary={() => ctx.close()}
      onSetGroupExcluded={() => {}}
      onSetLibraryGroups={() => {}}
      onSetLibraryFringes={() => {}}
      onAssignLineGroups={() => {}}
      onAssignLineFringes={() => {}}
      onCreateGlobal={() => {}}
      onCommitGlobalEdit={() => null}
      onDeleteGlobal={() => {}}
    />
  );
}

export const render: Record<Id, SurfaceRender> = {
  'budget-inspector': ctx => <BudgetInspectorFixture ctx={ctx} />,
  'budget-fixed-fee': ctx => <FixedFeeConversionFixture ctx={ctx} />,
  'budget-line': ctx => <BudgetLineFixture ctx={ctx} />,
  'budget-line-unlinked': ctx => <BudgetLineUnlinkedFixture ctx={ctx} />,
  'budget-line-pinned': ctx => <BudgetLinePinnedFixture ctx={ctx} />,
  'budget-line-formula': ctx => <BudgetLineFormulaFixture ctx={ctx} />,
  'budget-line-formula-error': ctx => <BudgetLineFormulaErrorFixture ctx={ctx} />,
  'budget-line-fringes': ctx => <BudgetLineFringesFixture ctx={ctx} />,
  'budget-line-locked': ctx => <BudgetLineLockedFixture ctx={ctx} />,
  'budget-node': ctx => <BudgetNodeFixture ctx={ctx} />,
  'budget-group': ctx => <BudgetGroupFixture ctx={ctx} />,
  'budget-global': ctx => <BudgetGlobalFixture ctx={ctx} />,
  'starter-globals': ctx => <StarterGlobalsFixture ctx={ctx} />,
  'budget-markup': ctx => <BudgetMarkupFixture ctx={ctx} />,
  expense: ctx => <ExpenseFixture ctx={ctx} />,
  'overtime-policy': ctx => <PayProfilesFixture ctx={ctx} />,
  'schedule-review': ctx => <ScheduleReviewFixture ctx={ctx} />,
  'budget-trash': ctx => <BudgetTrashFixture ctx={ctx} />,
  'formula-book': ctx => <FormulaBookFixture ctx={ctx} />,
  'budget-help': ctx => <BudgetHelpModal open onClose={ctx.close} />,
};
