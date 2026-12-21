/**
 * Violet budget account/line reads (RM-509) and line lookup for formula
 * context. Uses computeBudget + computeCostReport — never re-derives cost
 * totals or line values.
 */
import type { BudgetAccount, BudgetCategory, BudgetLine, Project } from '../../types';
import { computeBudget, type BudgetModel } from '../budget/calc';
import { computeCostReport, type CostAccountNode, type CostRow, type CostReportModel } from '../budget/costReport';
import { activeBudgetVersion } from '../budget/model';
import { formatMoneyExact } from './calculate';
import type { VioletResult } from './types';

export type BudgetQueryOutcome =
  | {
      ok: true;
      text: string;
      result: VioletResult;
      details: string[];
      source: string;
    }
  | { ok: false; message: string; details?: string[] };

export interface ResolvedBudgetLine {
  line: BudgetLine;
  account?: BudgetAccount;
  category?: BudgetCategory;
  label: string;
}

export type BudgetLineLookup =
  | { ok: true; resolved: ResolvedBudgetLine }
  | { ok: false; message: string; details?: string[] };

function normalize(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
}

function includesQuery(haystack: string, query: string): boolean {
  const words = query.split(' ').filter(Boolean);
  return words.length > 0 && words.every(word => haystack.includes(word));
}

function matchCandidates<T>(
  items: readonly T[],
  query: string,
  fieldsOf: (item: T) => { name?: string; number?: string; aliases?: string[] },
  labelOf: (item: T) => string,
): { exact: T[]; partial: T[]; labels: string[] } {
  const q = normalize(query);
  if (!q) return { exact: [], partial: [], labels: [] };
  const exact: T[] = [];
  const partial: T[] = [];
  for (const item of items) {
    const fields = fieldsOf(item);
    const values = [fields.name, fields.number, ...(fields.aliases || [])]
      .map(value => normalize(value || ''))
      .filter(Boolean);
    if (values.some(value => value === q)) exact.push(item);
    else if (values.some(value => includesQuery(value, q))) partial.push(item);
  }
  const labels = [...exact, ...partial].map(labelOf);
  return { exact, partial, labels };
}

function queryDetails(labels: string[]): string[] {
  const unique = [...new Set(labels)].slice(0, 5);
  if (unique.length === 0) return [];
  return [`Available: ${unique.join('; ')}${labels.length > 5 ? '; …' : ''}`];
}

interface LeftTarget {
  query: string;
  kind: 'any' | 'account' | 'line';
}

function parseLeftTarget(raw: string): LeftTarget {
  let query = String(raw || '').trim().replace(/\?+$/g, '').replace(/^(?:the|our|my)\s+/i, '').trim();
  let kind: LeftTarget['kind'] = 'any';
  if (/\s+account$/i.test(query)) {
    kind = 'account';
    query = query.replace(/\s+account$/i, '').trim();
  } else if (/\s+(?:budget\s+)?line$/i.test(query)) {
    kind = 'line';
    query = query.replace(/\s+(?:budget\s+)?line$/i, '').trim();
  } else if (/^account\s+/i.test(query)) {
    kind = 'account';
    query = query.replace(/^account\s+/i, '').trim();
  } else if (/^line\s+/i.test(query)) {
    kind = 'line';
    query = query.replace(/^line\s+/i, '').trim();
  }
  return { query, kind };
}

type CostAccountEntry = CostAccountNode & { categoryId: string; categoryName: string };
type CostLineEntry = { account: CostAccountEntry; row: CostRow };

function costEntries(report: CostReportModel): { accounts: CostAccountEntry[]; lines: CostLineEntry[] } {
  const accounts: CostAccountEntry[] = [];
  const lines: CostLineEntry[] = [];
  for (const category of report.categories) {
    for (const account of category.accounts) {
      const entry = { ...account, categoryId: category.categoryId, categoryName: category.name };
      accounts.push(entry);
      for (const row of account.lines) lines.push({ account: entry, row });
    }
  }
  return { accounts, lines };
}

function chooseMatch<T>(
  matches: { exact: T[]; partial: T[]; labels: string[] },
  labelOf: (item: T) => string,
  noun: string,
): { ok: true; item: T } | { ok: false; message: string; details?: string[] } {
  const pool = matches.exact.length > 0 ? matches.exact : matches.partial;
  if (pool.length === 1) return { ok: true, item: pool[0] };
  if (pool.length > 1) {
    return {
      ok: false,
      message: `More than one budget ${noun} matches that name — use the full name.`,
      details: queryDetails(pool.map(labelOf)),
    };
  }
  return { ok: false, message: `No budget ${noun} matches that name.`, details: queryDetails(matches.labels) };
}

/**
 * Resolve “How much is left on the Location account?” or “… on the Camera
 * line?” against the active version's canonical Cost Report nodes.
 */
export function calculateBudgetLeft(
  rawTarget: string,
  project: Project | null,
  options: { asOf?: string } = {},
): BudgetQueryOutcome {
  if (!project) return { ok: false, message: 'Open a project to check its budget.' };
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const budgetModel: BudgetModel | null = computeBudget(project);
  if (!budgetModel) return { ok: false, message: 'This project has no budget version to read.' };
  const report = computeCostReport(project, { budget: budgetModel, ...(options.asOf ? { asOf: options.asOf } : {}) });
  if (!report) return { ok: false, message: 'This project has no cost report to read.' };

  const target = parseLeftTarget(rawTarget);
  const entries = costEntries(report);
  const accountMatches = matchCandidates(
    entries.accounts,
    target.query,
    account => ({
      name: account.name,
      number: account.number,
      aliases: [account.categoryName],
    }),
    account => `${account.name}${account.number ? ` (${account.number})` : ''}`,
  );
  const lineMatches = matchCandidates(
    entries.lines,
    target.query,
    item => ({
      name: item.row.name,
      aliases: [item.account.name, item.account.name ? `${item.account.name} ${item.row.name}` : ''],
    }),
    item => `${item.row.name}${item.account.name ? ` (${item.account.name})` : ''}`,
  );

  let account: CostAccountEntry | undefined;
  let line: CostLineEntry | undefined;
  const accountPool = accountMatches.exact.length > 0 ? accountMatches.exact : accountMatches.partial;
  const linePool = lineMatches.exact.length > 0 ? lineMatches.exact : lineMatches.partial;

  if (target.kind === 'account') {
    const chosen = chooseMatch(accountMatches, item => `${item.name}${item.number ? ` (${item.number})` : ''}`, 'account');
    if ('message' in chosen) return { ok: false, message: chosen.message, ...(chosen.details ? { details: chosen.details } : {}) };
    account = chosen.item;
  } else if (target.kind === 'line') {
    const chosen = chooseMatch(lineMatches, item => `${item.row.name}${item.account.name ? ` (${item.account.name})` : ''}`, 'line');
    if ('message' in chosen) return { ok: false, message: chosen.message, ...(chosen.details ? { details: chosen.details } : {}) };
    line = chosen.item;
    account = chosen.item.account;
  } else {
    if (accountPool.length === 1 && linePool.length === 0) account = accountPool[0];
    else if (linePool.length === 1 && accountPool.length === 0) {
      line = linePool[0];
      account = line.account;
    } else if (accountPool.length === 1 && linePool.length === 1) {
      // Prefer an exact account name over a partial line match (and vice versa).
      if (accountMatches.exact.length === 1 && lineMatches.exact.length === 0) account = accountPool[0];
      else if (lineMatches.exact.length === 1 && accountMatches.exact.length === 0) {
        line = linePool[0];
        account = line.account;
      } else {
        return {
          ok: false,
          message: 'That name matches both an account and a line — say “account” or “line” to choose.',
          details: queryDetails([
            ...accountPool.map(a => `${a.name} (account)`),
            ...linePool.map(l => `${l.row.name} (line)`),
          ]),
        };
      }
    } else if (accountPool.length > 1 || linePool.length > 1) {
      return {
        ok: false,
        message: 'More than one budget account or line matches that name — use the full name.',
        details: queryDetails([
          ...accountPool.map(a => `${a.name} (account)`),
          ...linePool.map(l => `${l.row.name} (line)`),
        ]),
      };
    } else {
      return {
        ok: false,
        message: 'No budget account or line matches that name.',
        details: queryDetails([...accountMatches.labels, ...lineMatches.labels]),
      };
    }
  }

  if (!account) return { ok: false, message: 'No budget account matches that name.' };
  const row: CostRow = line?.row || account.row;
  const label = line
    ? `The ${line.row.name} line in ${account.name}`
    : `The ${account.name} account`;
  const budgetCents = row.budgetCents + row.approvedOverageCents;
  const remainingCents = budgetCents - row.actualAsOfCents - row.committedCents;
  const money = (cents: number) => formatMoneyExact(cents, report.settings);
  const over = remainingCents < 0;
  const headline = over
    ? `${label} is ${money(-remainingCents)} over its ${money(budgetCents)} budget after actual and committed costs.`
    : `${label} has ${money(remainingCents)} left from its ${money(budgetCents)} budget after actual and committed costs.`;
  const details: string[] = [
    `Budget: ${money(row.budgetCents)}`,
    ...(row.approvedOverageCents !== 0 ? [`Approved overage: ${money(row.approvedOverageCents)}`] : []),
    `Actual (as of ${report.asOf}): ${money(row.actualAsOfCents)}`,
    `Committed: ${money(row.committedCents)}`,
    `Remaining before ETC: ${money(remainingCents)}`,
    `Estimate to Complete: ${money(row.etcCents)}${row.etcOverride ? ' (manual override)' : ''}`,
    `Estimated Final Cost (EFC): ${money(row.efcCents)}`,
    `Variance: ${money(row.varianceCents)}`,
  ];
  if (account.unallocated && !line) {
    details.push(`Includes account-level unallocated spend: ${money(account.unallocated.actualAsOfCents + account.unallocated.committedCents)}`);
  }
  const excludedLines = account.lines.filter(l => l.excluded);
  if (excludedLines.length > 0) {
    details.push(`${excludedLines.length} excluded line${excludedLines.length === 1 ? '' : 's'} keep recorded spend visible but contribute no budget.`);
  }
  if (budgetModel.totalsIncomplete) details.push('Budget totals are incomplete because some formula cells have errors.');

  return {
    ok: true,
    text: headline,
    result: { value: remainingCents, display: money(remainingCents) },
    details,
    source: `Budget › ${budgetModel.version.name} · Cost Report › ${label.replace(/^The /, '')} · as of ${report.asOf}`,
  };
}

/** Rewrite human-readable `@Camera.Qty` refs to canonical `@lineId.Qty`. */
export function isCanonicalBudgetLineId(name: string): boolean {
  return /^line(?:[-_\d].*)?$/i.test(name) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(name);
}

export function resolveFriendlyLineRefs(
  expression: string,
  project: Project | null,
): { ok: true; expression: string } | { ok: false; message: string; details?: string[] } {
  const version = project?.budget ? activeBudgetVersion(project.budget) : undefined;
  const lines = version?.lines || [];
  let failure: { message: string; details?: string[] } | null = null;
  const rewritten = expression.replace(/@([^@\n]+?)\.(qty|rate|mult|total)\b/gi, (full, rawName: string, property: string) => {
    if (failure) return full;
    const name = rawName.trim();
    if (lines.some(line => line.id === name)) return full;
    // A canonical/id-shaped reference must never fall back to a same-named
    // description: deleted IDs stay unresolved.
    if (isCanonicalBudgetLineId(name)) {
      failure = { message: `No budget line with id “${name}” in the active budget version.` };
      return full;
    }
    const lookup = resolveBudgetLine(project, name);
    if ('message' in lookup) {
      failure = { message: lookup.message, ...(lookup.details ? { details: lookup.details } : {}) };
      return full;
    }
    return `@${lookup.resolved.line.id}.${property}`;
  });
  if (failure) return { ok: false, ...(failure as { message: string; details?: string[] }) };
  return { ok: true, expression: rewritten };
}

/** Resolve one budget line by exact id, description or unique partial name. */
export function resolveBudgetLine(project: Project | null, rawTarget: string): BudgetLineLookup {
  if (!project) return { ok: false, message: 'Open a project to use its budget lines.' };
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const version = activeBudgetVersion(project.budget);
  if (!version) return { ok: false, message: 'This project has no budget version to read.' };
  const query = normalize(String(rawTarget || '').replace(/\?+$/g, '').replace(/^(?:the|our|my)\s+/i, ''));
  if (!query) return { ok: false, message: 'Name a budget line for the formula context.' };
  const accountById = new Map(project.budget.accounts.map(account => [account.id, account]));
  const lines = version.lines || [];
  const byId = lines.find(line => normalize(line.id) === query);
  const build = (line: BudgetLine): ResolvedBudgetLine => {
    const account = accountById.get(line.accountId);
    const category = account ? project.budget!.categories.find(cat => cat.id === account.categoryId) : undefined;
    const label = `${line.description || 'Untitled line'}${account ? ` (${account.name})` : ''}`;
    return { line, account, category, label };
  };
  if (byId) return { ok: true, resolved: build(byId) };
  const matches = matchCandidates(
    lines,
    query,
    line => ({ name: line.description, aliases: [accountById.get(line.accountId)?.name || ''] }),
    line => build(line).label,
  );
  const pool = matches.exact.length > 0 ? matches.exact : matches.partial;
  if (pool.length === 1) return { ok: true, resolved: build(pool[0]) };
  if (pool.length > 1) {
    return {
      ok: false,
      message: `More than one budget line matches “${rawTarget.trim()}” — use the full line description.`,
      details: queryDetails(pool.map(line => build(line).label)),
    };
  }
  return {
    ok: false,
    message: `No budget line matches “${rawTarget.trim()}”.`,
    details: queryDetails(lines.map(line => build(line).label)),
  };
}
