/** Rates, budget, comparison and health answer builders for Violet (RM-501–502).
 * Pure reply shaping driven by a host adapter; canonical models only. */
import type { Project } from '../../types';
import type { VioletReply } from './types';
import type { CardAction } from './cards';
import { formatDateKey } from './dates';
import { dayHeading, findDay, snapshotSchedule } from './project';
import {
  aboveThreshold, appearancesWithRates, castRateClassifications, currencyTokenCode, formatRateValue,
  normalizeRateUnit, parseRateThreshold, projectBaseCurrency, rateBasisLabel, rateCompareLabel,
  type RateClassification, type RateUnit,
} from './castRates';
import {
  budgetFormulaIssues, compareBudgetVersions, explainLineDependencies, staleQuantityReport,
} from './budgetExplain';
import { compareDaysData, compareScheduleVersions } from './comparisons';
import { productionHealthCheck, type HealthStatus } from './health';
import { brokenLinks } from './queries';
import { formatMoneyExact, formatNumber } from './calculate';
import type { VioletExplainHost } from './answerHost';

export function answerRatesAbove(host: VioletExplainHost, slots: Record<string, string>): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare cast rates.');
    const snap = snapshotSchedule(project);
    let date: string | undefined;
    let day: ReturnType<typeof findDay>;
    if (slots.date) {
      const res = host.resolveDateRef(slots.date);
      if (res.kind !== 'resolved') return host.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?');
      date = res.date;
      day = findDay(snap, date);
      if (!day) return host.answerNoDay(project, date);
    }
    const threshold = parseRateThreshold(slots.threshold || '', slots.unit || '', project);
    if ('error' in threshold) return host.invalid(threshold.error);
    const inclusive = /least/i.test(slots.comparison || '');
    const comparatorLabel = inclusive ? 'at least' : 'above';
    const rows = appearancesWithRates(project, snap, date);
    const scopeText = day ? `working ${dayHeading(day)}` : 'across dated appearances';
    if (!rows.length) return host.answer(date && day ? `No cast are scheduled on ${dayHeading(day)}.` : 'No cast appearances are scheduled in the active schedule.', { source: `Cast bookings / Schedule › ${snap.versionName}` });
    const result = aboveThreshold(rows, threshold, inclusive);
    const target = `${threshold.currency} ${formatRateValue(threshold.amount)} ${rateBasisLabel(threshold.unit)}`;
    const excludedNotes = result.excluded.length
      ? [`Excluded (${result.excluded.length}): ${result.excluded.slice(0, 4).map(item => `${item.row.name} — ${item.reason}`).join('; ')}${result.excluded.length > 4 ? `; …and ${result.excluded.length - 4} more` : ''}.`]
      : [];
    const assumed = result.matching.filter(item => item.classification.state === 'known' && item.classification.term.assumedProjectCurrency).length;
    return host.answer(
      `${result.matching.length} of ${rows.length} cast ${scopeText} are ${comparatorLabel} ${target}. ${result.excluded.length} excluded; ${result.below.length} ${inclusive ? 'below' : 'at or below'}.`,
      {
        source: `Cast bookings / Schedule › ${snap.versionName}`,
        card: {
          kind: 'collection',
          title: `Cast ${comparatorLabel} ${target}`,
          table: {
            columns: [
              { key: 'cast', label: 'Cast', width: 150 },
              { key: 'boardId', label: 'Board ID', width: 70, align: 'center' },
              { key: 'rate', label: 'Rate', width: 190 },
              { key: 'basis', label: 'Basis', width: 95 },
              { key: 'appearances', label: 'Scenes', width: 65, align: 'right' },
            ],
            rows: result.matching.map(item => {
              const classification = item.classification;
              if (classification.state !== 'known') {
                return { id: item.memberId, cells: { cast: item.name, boardId: item.boardId, rate: '—', basis: '—', appearances: String(item.appearances) } };
              }
              const term = classification.term;
              return {
                id: item.memberId,
                cells: {
                  cast: item.name,
                  boardId: item.boardId,
                  rate: rateCompareLabel(term),
                  basis: term.source === 'structured' ? 'Structured' : 'Booking',
                  appearances: String(item.appearances),
                },
              };
            }),
            total: result.matching.length, offset: 0, empty: `No cast are ${comparatorLabel} ${target}.`,
          },
          notes: [
            `Compared only ${target} rates (${threshold.currency}); mixed currencies and periods are excluded, not converted.`,
            ...(assumed ? [`${assumed} booking rate${assumed === 1 ? '' : 's'} had no currency marker and use the project base currency.`] : []),
            ...excludedNotes,
            'Read-only comparison; no pay is posted and unknown/redacted rates are never guessed.',
          ],
        },
      },
    );
  }

export function answerRatesRank(host: VioletExplainHost, slots: Record<string, string>): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare cast rates.');
    const classifications = castRateClassifications(project);
    if (!classifications.length) return host.unavailable('No cast members are defined in this project.');
    const unit = slots.unit ? normalizeRateUnit(slots.unit) : 'unknown';
    const direction = (slots.direction || '').toLowerCase();
    const known = classifications.filter((item): item is Extract<RateClassification, { state: 'known' }> => item.state === 'known');
    if (unit === 'unknown') {
      if (direction) return host.invalid('Say which rate basis to rank — per day, per hour, flat or per week.');
      const text = `${known.length} of ${classifications.length} cast have a known rate; ${classifications.length - known.length} are excluded as missing, redacted or unusable. No ranking is shown across mixed periods or currencies.`;
      return host.answer(text, {
        source: `Cast bookings › ${project.title || 'project'}`,
        card: {
          kind: 'collection',
          title: 'Cast booking rates',
          table: {
            columns: [
              { key: 'cast', label: 'Cast', width: 140 },
              { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
              { key: 'rate', label: 'Recorded rate', width: 160 },
              { key: 'per', label: 'Per', width: 80 },
              { key: 'status', label: 'Status', width: 180 },
            ],
            rows: classifications.map(item => ({
              id: item.memberId,
              cells: {
                cast: item.name,
                boardId: item.boardId,
                rate: item.state === 'known' ? `${item.term.currency} ${formatRateValue(item.term.value)} ${rateBasisLabel(item.term.unit)}` : '—',
                per: item.rawPer || '—',
                status: item.state === 'known' ? `Known (${item.term.source})` : item.reason,
              },
            })),
            total: classifications.length, offset: 0, empty: 'No cast rates recorded.',
          },
          notes: ['Add a basis (per day, per hour, flat or per week) to rank comparable rates within one currency.'],
        },
      });
    }
    if (direction && !slots.unit) return host.invalid('Say which rate basis to rank — per day, per hour, flat or per week.');
    const requestedCurrency = currencyTokenCode(slots.currency || slots.currency2);
    const baseCurrency = projectBaseCurrency(project);
    const knownForUnit = known.filter(item => item.term.unit === unit);
    const availableCurrencies = [...new Set(knownForUnit.map(item => item.term.currency))].sort();
    let currencyCode = requestedCurrency;
    if (!currencyCode) {
      if (baseCurrency && availableCurrencies.includes(baseCurrency.code)) currencyCode = baseCurrency.code;
      else if (availableCurrencies.length === 1) currencyCode = availableCurrencies[0];
      else if (availableCurrencies.length > 1) {
        return host.invalid(`Say which currency to rank — available: ${availableCurrencies.join(', ')}.`, {
          details: availableCurrencies.map(code => `Try “Rank cast rates in ${code} ${rateBasisLabel(unit)}”.`),
        });
      } else if (baseCurrency) currencyCode = baseCurrency.code;
    }
    if (!currencyCode) {
      return host.unavailable('No project budget currency or cast rates are available to compare on a matching currency.');
    }
    const currency = { code: currencyCode };
    const matching = known.filter(item => item.term.currency === currency.code && item.term.unit === unit);
    const excluded = classifications.filter(item => !(item.state === 'known' && item.term.currency === currency.code && item.term.unit === unit));
    const lowest = /lowest|cheapest/.test(direction);
    const sorted = matching.slice().sort((a, b) =>
      (lowest ? a.term.value - b.term.value : b.term.value - a.term.value) || a.name.localeCompare(b.name));
    const basis = rateBasisLabel(unit);
    const top = sorted[0];
    const tiedTop = top ? sorted.filter(item => item.term.value === top.term.value) : [];
    const text = !top
      ? `No cast rates are recorded in ${currency.code} ${basis}.${availableCurrencies.length ? ` Available: ${availableCurrencies.join(', ')}.` : ''}`
      : `${lowest ? 'Lowest' : 'Highest'} ${currency.code} rate ${basis}: ${formatRateValue(top.term.value)} — ${tiedTop.map(item => item.name).join(', ')}. ${matching.length} comparable; ${excluded.length} excluded.`;
    return host.answer(text, {
      source: `Cast bookings › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: `Cast rates · ${currency.code} ${basis}`,
        table: {
          columns: [
            { key: 'cast', label: 'Cast', width: 145 },
            { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
            { key: 'rate', label: 'Rate', width: 160 },
            { key: 'basis', label: 'Basis', width: 90 },
            { key: 'source', label: 'Source', width: 170 },
          ],
          rows: sorted.map(item => ({
            id: item.memberId,
            cells: {
              cast: item.name,
              boardId: item.boardId,
              rate: `${item.term.currency} ${formatRateValue(item.term.value)}`,
              basis,
              source: `${item.term.source === 'structured' ? 'Structured' : 'Booking'}${item.term.assumedProjectCurrency ? ' (project base)' : ''}`,
            },
          })),
          total: sorted.length, offset: 0, empty: `No cast rates in ${currency.code} ${basis}.`,
        },
        notes: [
          `Ranked only known ${currency.code} ${basis} rates; mixed currencies, mixed periods and unknown/redacted values are excluded.`,
          ...(excluded.length ? [`Excluded (${excluded.length}): ${excluded.slice(0, 4).map(item => `${item.name} — ${item.state === 'known' ? `${item.term.currency} ${rateBasisLabel(item.term.unit)}` : item.reason}`).join('; ')}${excluded.length > 4 ? `; …and ${excluded.length - 4} more` : ''}.`] : []),
          'Read-only comparison; no pay is posted.',
        ],
      },
    });
  }

export function answerMissingRates(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check cast rates.');
    const classifications = castRateClassifications(project);
    if (!classifications.length) return host.unavailable('No cast members are defined in this project.');
    const missing = classifications.filter((item): item is Exclude<RateClassification, { state: 'known' }> => item.state !== 'known');
    const text = missing.length
      ? `${missing.length} of ${classifications.length} cast have no usable rate.`
      : `All ${classifications.length} cast member${classifications.length === 1 ? ' has' : 's have'} a usable rate.`;
    return host.answer(text, {
      source: `Cast bookings › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: 'Missing or unusable cast rates',
        table: {
          columns: [
            { key: 'cast', label: 'Cast', width: 150 },
            { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
            { key: 'rate', label: 'Recorded rate', width: 130 },
            { key: 'per', label: 'Per', width: 80 },
            { key: 'reason', label: 'Reason', width: 200 },
          ],
          rows: missing.map(item => ({
            id: item.memberId,
            cells: {
              cast: item.name,
              boardId: item.boardId,
              rate: item.rawRate || '—',
              per: item.rawPer || '—',
              reason: item.reason,
            },
          })),
          total: missing.length, offset: 0, empty: 'Every cast member has a usable rate.',
        },
        notes: ['Missing, redacted, mixed-basis and unparseable rates are excluded from comparisons; nothing is posted.'],
      },
    });
  }

export function answerBrokenLinks(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check links.');
    const rows = brokenLinks(project);
    if (!rows.length) {
      return host.answer(`No broken links — all ${(project.links || []).length} link${(project.links || []).length === 1 ? '' : 's'} resolve.`, {
        source: `Links › ${project.title || 'project'}`,
      });
    }
    return host.answer(`${rows.length} dangling link side${rows.length === 1 ? '' : 's'} found.`, {
      source: `Links › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: 'Broken links',
        table: {
          columns: [
            { key: 'side', label: 'Side', width: 80 },
            { key: 'kind', label: 'Kind', width: 100 },
            { key: 'target', label: 'Missing target', width: 260 },
          ],
          rows: rows.map((row, index) => ({
            id: `${row.id}:${row.side}:${index}`,
            cells: { side: row.side === 'anchor' ? 'Anchor' : 'Linked', kind: row.kind, target: row.target },
          })),
          total: rows.length, offset: 0, empty: 'No broken links.',
        },
        notes: ['Read-only check; edit links in the Link Manager or Element View.'],
      },
    });
  }

export function answerBudgetDependencies(host: VioletExplainHost, rawLine: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to explain budget dependencies.');
    const result = explainLineDependencies(project, rawLine);
    if ('message' in result) return host.unavailable(result.message, result.details ? { details: result.details } : {});
    const formulaText = result.formulas.length
      ? result.formulas.map(formula => `${formula.property}: ${formula.expr}`).join('; ')
      : 'No formulas';
    const refsText = result.refs.length
      ? result.refs.map(ref => `${ref.label} (${ref.property}${ref.missing ? ', missing' : ''})`).join('; ')
      : 'None';
    const dependentsText = result.dependents.length
      ? result.dependents.map(dep => `${dep.label} (${dep.property})`).join('; ')
      : 'None';
    const warnings: string[] = [];
    if (result.errors.length) warnings.push(...result.errors);
    if (result.excludedDependencies.length) warnings.push(`Reads excluded line(s): ${result.excludedDependencies.join(', ')}.`);
    if (result.computed.drift) warnings.push(`Quantity drift: budget ${formatNumber(result.computed.qty)} vs schedule ${formatNumber(result.computed.scheduleQty ?? 0)}.`);
    if (result.scheduleState) warnings.push(`Schedule review: ${result.scheduleState.state} (budget ${result.scheduleState.currentQty}, schedule ${result.scheduleState.scheduleQty})${result.scheduleState.message ? ` — ${result.scheduleState.message}` : ''}.`);
    const total = formatMoneyExact(result.computed.totalCents, { currency: result.computed.currency, currencySymbol: result.computed.currencySymbol, decimals: 2 as const });
    return host.answer(
      `The ${result.label} line in ${result.versionName} uses ${result.formulas.length} formula${result.formulas.length === 1 ? '' : 's'}, references ${result.refs.length} other line${result.refs.length === 1 ? '' : 's'} and feeds ${result.dependents.length} dependent formula${result.dependents.length === 1 ? '' : 's'}.`,
      {
        source: `Budget › ${result.versionName}${result.accountName ? ` › ${result.accountName}` : ''}`,
        card: {
          kind: 'record',
          title: `${result.label} · Formula dependencies`,
          facts: [
            { id: 'version', label: 'Version', value: result.versionName },
            { id: 'formulas', label: 'Formulas', value: formulaText },
            { id: 'references', label: 'References', value: refsText },
            { id: 'dependents', label: 'Feeds', value: dependentsText },
            { id: 'qty', label: 'Qty', value: formatNumber(result.computed.qty) },
            { id: 'rate', label: 'Rate', value: formatMoneyExact(result.computed.rateCents, { currency: result.computed.currency, currencySymbol: result.computed.currencySymbol, decimals: 2 as const }) },
            { id: 'mult', label: 'Multiplier', value: formatNumber(result.computed.multiplier) },
            { id: 'total', label: 'Line total', value: total },
            { id: 'status', label: 'Status', value: `${result.computed.included ? 'Included' : 'Excluded'}${result.computed.linked ? ' · schedule-linked' : ''}${result.computed.pinned ? ' · pinned' : ''}` },
          ],
          notes: ['Read-only dependency trace from the active budget version; no line, formula or quantity is changed.'],
          ...(warnings.length ? { warnings } : {}),
        },
      },
    );
  }

export function answerBudgetFormulaIssues(host: VioletExplainHost, scope?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check budget formulas.');
    const report = budgetFormulaIssues(project, scope);
    if ('message' in report) return host.unavailable(report.message);
    const scopedLabel = scope === 'globals' || /global/i.test(String(scope || '')) ? 'budget global' : scope === 'lines' || /line/i.test(String(scope || '')) ? 'budget line' : 'budget';
    const text = report.rows.length
      ? `${report.rows.length} ${scopedLabel} issue${report.rows.length === 1 ? '' : 's'} in ${report.versionName}${report.totalsIncomplete ? '; totals are incomplete' : ''}.`
      : scope === 'globals' || /global/i.test(String(scope || ''))
        ? `No budget global formula issues were found in ${report.versionName}.`
        : scope === 'lines' || /line/i.test(String(scope || ''))
          ? `No budget line formula issues were found in ${report.versionName}.`
          : `No budget formula issues were found in ${report.versionName}.`;
    const shown = report.rows.slice(0, 40);
    return host.answer(text, {
      source: `Budget › ${report.versionName}`,
      card: {
        kind: 'collection',
        title: `Budget formula issues · ${report.versionName}`,
        table: {
          columns: [
            { key: 'kind', label: 'Kind', width: 125 },
            { key: 'label', label: 'Line / global', width: 190 },
            { key: 'detail', label: 'Detail', width: 280 },
          ],
          rows: shown.map(row => ({ id: row.id, cells: { kind: row.kind, label: row.label, detail: row.detail } })),
          total: report.rows.length, offset: 0, empty: 'No budget formula issues.',
        },
        notes: [
          ...report.notes,
          ...(report.rows.length > shown.length ? [`Showing ${shown.length} of ${report.rows.length} issues.`] : []),
          'Formula errors and unknown prices are not reported as zero; totals stay incomplete when errors exist.',
        ],
        ...(report.totalsIncomplete
          ? { warnings: [`Totals are incomplete because ${report.formulaErrorCount} line${report.formulaErrorCount === 1 ? '' : 's'} carry formula errors.`] }
          : {}),
      },
    });
  }

export function answerStaleQuantities(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check schedule quantities.');
    const report = staleQuantityReport(project);
    if ('message' in report) return host.unavailable(report.message);
    const existingText = `Existing linked lines need review against the active schedule in ${report.versionName}: ${report.existingCount}.`;
    const potentialText = report.potentialCount
      ? ` Potential new schedule lines not in the budget yet: ${report.potentialCount}.`
      : '';
    const text = report.rows.length
      ? `${existingText}${potentialText}`
      : `Budget quantities are up to date in ${report.versionName}.`;
    return host.answer(text, {
      source: `Budget › ${report.versionName}`,
      details: [
        ...(report.pricingLabel ? [`Pricing review: ${report.pricingLabel}`] : []),
        `Existing linked lines needing review: ${report.existingCount}`,
        `Potential new schedule lines not in the budget: ${report.potentialCount}`,
      ],
      card: {
        kind: 'collection',
        title: `Stale quantities · ${report.versionName}`,
        table: {
          columns: [
            { key: 'kind', label: 'Accounting', width: 95 },
            { key: 'state', label: 'State', width: 85 },
            { key: 'line', label: 'Line', width: 200 },
            { key: 'current', label: 'Budget qty', width: 90, align: 'right' },
            { key: 'schedule', label: 'Schedule qty', width: 95, align: 'right' },
            { key: 'delta', label: 'Change', width: 75, align: 'right' },
            { key: 'note', label: 'Note', width: 150 },
          ],
          rows: report.rows.map(row => ({
            id: row.id,
            cells: {
              kind: row.kind,
              state: row.state,
              line: row.label,
              current: formatNumber(row.currentQty),
              schedule: formatNumber(row.scheduleQty),
              delta: row.deltaLabel,
              note: row.message || '—',
            },
          })),
          total: report.rows.length, offset: 0, empty: 'No stale quantities.',
        },
        notes: [
          report.note,
          `Existing lines needing review: ${report.existingCount}; potential new lines not yet in the budget: ${report.potentialCount}.`,
          'Read-only review from the active budget version and schedule; nothing is synced automatically.',
        ],
      },
    });
  }

export function answerCompareDays(host: VioletExplainHost, rawA: string, rawB: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare days.');
    // Resolve both endpoints against the context as it was before this turn so
    // “compare Day 1 and that day” keeps “that day” pointing at the prior day.
    const thatDay = host.getLastDayDate?.();
    const ra = host.resolveDateRef(rawA, { remember: false, ...(thatDay ? { thatDay } : {}) });
    if (ra.kind !== 'resolved') return host.invalid(ra.kind === 'invalid' ? ra.message : 'Which day do you mean?');
    const rb = host.resolveDateRef(rawB, { remember: false, ...(thatDay ? { thatDay } : {}) });
    if (rb.kind !== 'resolved') return host.invalid(rb.kind === 'invalid' ? rb.message : 'Which day do you mean?');
    host.rememberDay?.(rb.date);
    if (ra.date === rb.date) return host.unavailable('Choose two different shoot days to compare.');
    const snap = snapshotSchedule(project);
    const a = findDay(snap, ra.date);
    if (!a) return host.answerNoDay(project, ra.date);
    const b = findDay(snap, rb.date);
    if (!b) return host.answerNoDay(project, rb.date);
    const rows = compareDaysData(project, a, b);
    return host.answer(`Compared ${dayHeading(a)} and ${dayHeading(b)} on the active calendar (${snap.calendarVersionName}).`, {
      source: `Day Manager › ${dayHeading(a)} / ${dayHeading(b)}`,
      card: {
        kind: 'collection',
        title: `${dayHeading(a)} vs ${dayHeading(b)}`,
        table: {
          columns: [
            { key: 'metric', label: 'Metric', width: 120 },
            { key: 'a', label: dayHeading(a), width: 190 },
            { key: 'b', label: dayHeading(b), width: 190 },
            { key: 'change', label: 'Change', width: 150 },
          ],
          rows: rows.map((row, index) => ({
            id: String(index),
            cells: { metric: row.metric, a: row.a, b: row.b, change: row.change },
          })),
          total: rows.length, offset: 0, empty: 'No comparison rows.',
        },
        notes: [
          `Basis: active schedule version ${snap.versionName} and calendar ${snap.calendarVersionName}; day headings are stable day/date keys.`,
          'Scheduled values are compared unless a Daily Report captured actual exists (shown separately as captured actual).',
        ],
      },
    });
  }

export function answerCompareScheduleVersions(host: VioletExplainHost, rawA: string, rawB: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare schedule versions.');
    if (!rawA || !rawB) {
      return host.unavailable('Name two schedule versions to compare.', { details: [`Available: ${project.versions.map(version => version.name).join('; ')}`] });
    }
    const result = compareScheduleVersions(project, rawA, rawB);
    if ('message' in result) return host.unavailable(result.message, result.details ? { details: result.details } : {});
    return host.answer(`${result.a.name} vs ${result.b.name}: ${result.note}`, {
      source: `Schedule versions › ${result.a.name} / ${result.b.name}`,
      card: {
        kind: 'collection',
        title: `Schedule versions · ${result.a.name} vs ${result.b.name}`,
        table: {
          columns: [
            { key: 'day', label: 'Day', width: 190 },
            { key: 'state', label: 'State', width: 80 },
            { key: 'aScenes', label: `${result.a.name} scenes`, width: 75, align: 'right' },
            { key: 'bScenes', label: `${result.b.name} scenes`, width: 75, align: 'right' },
            { key: 'change', label: 'Change', width: 230 },
          ],
          rows: result.rows.map(row => ({
            id: row.dateKey,
            cells: {
              day: row.dayLabel,
              state: row.state,
              aScenes: row.aScenes == null ? '—' : String(row.aScenes),
              bScenes: row.bScenes == null ? '—' : String(row.bScenes),
              change: row.change,
            },
          })),
          total: result.rows.length, offset: 0, empty: 'No days to compare.',
        },
        notes: [
          result.note,
          'Unmatched dates (only in one version) are listed explicitly; both versions use the active calendar.',
        ],
      },
    });
  }

export function answerCompareBudgetVersions(host: VioletExplainHost, rawA: string, rawB: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare budget versions.');
    if (!rawA || !rawB) {
      const names = project.budget?.versions.map(version => version.name).join('; ') || 'none';
      return host.unavailable('Name two budget versions to compare.', { details: [`Available: ${names}`] });
    }
    const result = compareBudgetVersions(project, rawA, rawB);
    if ('message' in result) return host.unavailable(result.message, result.details ? { details: result.details } : {});
    const fmt = (cents: number, version: typeof result.a) => formatMoneyExact(cents, {
      currency: version.currency, currencySymbol: version.currencySymbol || undefined, decimals: 2 as const,
    });
    const aNet = fmt(result.a.netCents, result.a);
    const bNet = fmt(result.b.netCents, result.b);
    const aGross = fmt(result.a.grossCents, result.a);
    const bGross = fmt(result.b.grossCents, result.b);
    const warnings: string[] = [];
    if (!result.sameCurrency) warnings.push(`Versions use different currencies (${result.a.currency} vs ${result.b.currency}); amounts are shown in each version's own currency.`);
    if (result.a.incomplete) warnings.push(`${result.a.name} totals are incomplete (formula errors exist).`);
    if (result.b.incomplete) warnings.push(`${result.b.name} totals are incomplete (formula errors exist).`);
    return host.answer(
      `${result.a.name} net ${aNet} vs ${result.b.name} net ${bNet}; ${result.rows.length} changed/unmatched line${result.rows.length === 1 ? '' : 's'}, ${result.unchanged} unchanged.`,
      {
        source: `Budget versions › ${result.a.name} / ${result.b.name}`,
        details: [
          `${result.a.name}: net ${aNet}, gross ${aGross}, ${result.a.lineCount} lines${result.a.incomplete ? ' (totals incomplete)' : ''}.`,
          `${result.b.name}: net ${bNet}, gross ${bGross}, ${result.b.lineCount} lines${result.b.incomplete ? ' (totals incomplete)' : ''}.`,
        ],
        card: {
          kind: 'collection',
          title: `Budget versions · ${result.a.name} vs ${result.b.name}`,
          table: {
            columns: [
              { key: 'line', label: 'Line', width: 170 },
              { key: 'state', label: 'State', width: 80 },
              { key: 'a', label: result.a.name, width: 110, align: 'right' },
              { key: 'b', label: result.b.name, width: 110, align: 'right' },
              { key: 'delta', label: 'Change', width: 100, align: 'right' },
            ],
            rows: result.rows.map(row => ({
              id: row.lineId,
              cells: { line: row.label, state: row.state, a: row.aDisplay, b: row.bDisplay, delta: row.deltaDisplay },
            })),
            total: result.rows.length, offset: 0, empty: 'No changed or unmatched lines.',
          },
          notes: [result.note, `${result.unchanged} line${result.unchanged === 1 ? '' : 's'} unchanged.`, 'Read-only comparison; no budget, version or quantity is changed.'],
          ...(warnings.length ? { warnings } : {}),
        },
      },
    );
  }

export function answerHealthCheck(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to run a health check.');
    const snap = snapshotSchedule(project);
    let date: string | undefined;
    let day: ReturnType<typeof findDay>;
    if (rawDate) {
      const res = host.resolveDateRef(rawDate);
      if (res.kind !== 'resolved') return host.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?');
      date = res.date;
      day = findDay(snap, date);
    }
    const report = productionHealthCheck(project, snap, day, date);
    const statusLabel: Record<HealthStatus, string> = { pass: 'Checked', issue: 'Issue', missing: 'Missing', skipped: 'Skipped' };
    const scopeLabel = day ? dayHeading(day) : date ? formatDateKey(date) : `active schedule ${snap.versionName}`;
    const failed = new Set(report.checks.filter(check => check.status !== 'pass').map(check => check.id));
    const reviewActions: CardAction[] = [];
    if (failed.size) {
      if (failed.has('day') || failed.has('schedule') || failed.has('conflicts')) reviewActions.push(host.reviewAction('Review schedule', 'schedule'));
      if (failed.has('breakdown')) reviewActions.push(host.reviewAction('Review breakdown', 'breakdown'));
      if (failed.has('crewCalls')) reviewActions.push(host.reviewAction('Review crew', 'crew'));
      if (failed.has('links')) reviewActions.push(host.reviewAction('Review elements', 'element manager'));
      if (failed.has('budget')) reviewActions.push(host.reviewAction('Review budget', 'budget'));
    }
    const actions = [...(day ? host.dayActions(day.date) : []), ...reviewActions];
    const text = report.ready
      ? `Ready — all ${report.checks.length} checks passed for ${scopeLabel}.`
      : `Not ready for ${scopeLabel} — ${report.issues} issue${report.issues === 1 ? '' : 's'}, ${report.missing} missing, ${report.skipped} skipped; ${report.passed} of ${report.checks.length} checks passed.`;
    return host.answer(text, {
      source: `Production health › ${snap.versionName} · ${snap.calendarVersionName}`,
      card: {
        kind: 'checklist',
        title: `Health check · ${scopeLabel}`,
        ...(actions.length ? { actions } : {}),
        items: report.checks.map(check => ({
          id: check.id,
          label: check.label,
          detail: `${statusLabel[check.status]} — ${check.detail}`,
          ok: check.status === 'pass',
        })),
        notes: [
          `Checked: ${report.passed} · Issues: ${report.issues} · Missing: ${report.missing} · Skipped: ${report.skipped}.`,
          'Evidence comes from active schedule/calendar, links, crew call chains and the active budget; read-only, zero writes.',
        ],
        ...(!report.ready ? { warnings: ['Checks marked Missing or Skipped leave evidence incomplete; ready is never claimed on partial checks.'] } : {}),
      },
    });
  }

