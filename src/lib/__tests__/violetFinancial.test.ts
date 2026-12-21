import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { calculateConversion } from '../violet/rates';
import { calculateExpression } from '../violet/calculate';
import { classifyCastRate, parseRateThreshold } from '../violet/castRates';
import { parseRateText, validateRateFields } from '../violet/money';
import { createCorpusHarness, lastReplyOf, makeCorpusProject } from './violetCorpus';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — strict financial parsing, units and redaction (RM-515)', () => {
  it('rejects malformed grouping, conflicting symbols/codes and contradictory cast rate periods', () => {
    const project = makeCorpusProject();
    const classify = (member: { id: string; name: string; rate?: string; per?: string }) => classifyCastRate(project, member as never);
    expect(classify({ id: 'x1', name: 'BADGROUP', rate: '£12,50/day', per: 'Day' }).state).toBe('unparseable');
    const conflict = classify({ id: 'x2', name: 'CONFLICT', rate: '£45 USD/hour', per: 'Hour' });
    expect(conflict.state).toBe('unparseable');
    if (conflict.state === 'unparseable') expect(conflict.reason).toContain('conflicting currency code');
    const contradictory = classify({ id: 'x3', name: 'CONTRADICT', rate: '£500/hour', per: 'Day' });
    expect(contradictory.state).toBe('unparseable');
    if (contradictory.state === 'unparseable') expect(contradictory.reason).toContain('conflicts with Per Day');
    const range = classify({ id: 'x4', name: 'RANGE', rate: '£500–600/day', per: 'Day' });
    expect(range.state).toBe('unparseable');
    if (range.state === 'unparseable') expect(range.reason.toLowerCase()).toContain('range');

    expect(parseRateText('£12,50/day', 'Day')).toMatchObject({ ok: false, reason: 'grouping' });
    expect(parseRateText('£45 USD/hour', 'Hour')).toMatchObject({ ok: false, reason: 'conflict' });
    expect(parseRateText('£500/hour', 'Day')).toMatchObject({ ok: false, reason: 'contradictory-unit' });
    expect(validateRateFields('£500', 'Hour')).toEqual({ ok: true });
    expect(validateRateFields('£500/hour', 'Day')).toMatchObject({ ok: false });
  });

  it('never treats an unknown explicit currency as project base, and excludes ZAR from USD rankings', () => {
    const project = makeCorpusProject();
    project.budget!.currencies = (project.budget!.currencies || []).filter(currency => !['ZAR', 'GBP'].includes(currency.code));
    project.budget!.settings.currency = 'USD';
    project.budget!.settings.currencySymbol = '$';
    const unknown = classifyCastRate(project, { id: '9', name: 'ZED', rate: 'ZAR 8000/day', per: 'Day' } as never);
    expect(unknown.state).toBe('unknown-currency');
    if (unknown.state === 'unknown-currency') expect(unknown.reason).toContain('ZAR');

    const withZar = makeCorpusProject();
    withZar.castMembers = [
      { id: '1', name: 'MARA', rate: '£600/day', per: 'Day' },
      { id: '2', name: 'ZED', rate: 'ZAR 8000/day', per: 'Day' },
      { id: '3', name: 'USD ONE', rate: '$400/day', per: 'Day' },
    ];
    const h = createCorpusHarness(withZar);
    const ranked = h.session.send('Rank cast rates in USD per day');
    expect(ranked.kind).toBe('answer');
    if (ranked.card?.kind === 'collection') {
      expect(ranked.card.table.rows.map(row => row.cells.cast)).toEqual(['USD ONE']);
    }
    expect(ranked.text).not.toContain('8000');
    const gbp = h.session.send('Rank cast rates in GBP per day');
    expect(gbp.kind).toBe('answer');
    if (gbp.card?.kind === 'collection') expect(gbp.card.table.rows.map(row => row.cells.cast)).toEqual(['MARA']);
  });

  it('redacts both raw rate fields on redacted records in every missing-rates answer', () => {
    const project = makeCorpusProject();
    project.castMembers.push({ id: '7', name: 'SECRET', rate: '£870', per: '[redacted]' });
    const h = createCorpusHarness(project);
    const reply = h.session.send('Who is missing a rate?');
    expect(reply.kind).toBe('answer');
    expect(JSON.stringify(reply)).not.toContain('870');
    if (reply.card?.kind === 'collection') {
      const row = reply.card.table.rows.find(candidate => candidate.cells.cast === 'SECRET');
      expect(row?.cells.rate).toBe('—');
      expect(row?.cells.per).toBe('—');
    }
    expect(h.dispatchCount).toBe(0);
  });

  it('rejects malformed and conflicting money in conversions, mixed-rate arithmetic and thresholds', () => {
    const project = makeCorpusProject();
    const usd = project.budget!.currencies.find(currency => currency.code === 'USD')!;
    usd.rateToBase = 1;
    const gbp = project.budget!.currencies.find(currency => currency.code === 'GBP')!;
    gbp.rateToBase = 0.8;
    const malformed = calculateConversion('1,2 GBP', 'USD', project);
    expect(malformed.ok).toBe(false);
    if ('message' in malformed) expect(malformed.message).toContain('commas only for thousands');
    const conflicting = calculateConversion('£45 USD', 'GBP', project);
    expect(conflicting.ok).toBe(false);
    project.budget!.currencies = (project.budget!.currencies || []).filter(currency => currency.code !== 'ZAR');
    const unknown = calculateConversion('ZAR 5', 'USD', project);
    expect(unknown.ok).toBe(false);
    if ('message' in unknown) expect(unknown.message).toContain('Unknown currency ZAR');

    const thresholdBad = parseRateThreshold('£12,50', 'day', project);
    expect('error' in thresholdBad).toBe(true);
    const thresholdConflict = parseRateThreshold('£45 USD', 'hour', project);
    expect('error' in thresholdConflict).toBe(true);

    const h = createCorpusHarness(makeCorpusProject());
    const badConvert = h.session.send("What's 1,2 GBP in USD?");
    expect(badConvert.kind).toBe('unavailable');
    expect(badConvert.text).toContain('commas only for thousands');
    const conflictRate = h.session.send("What's 3 days at 8 hours × £45 USD/hour?");
    expect(conflictRate.kind).toBe('unavailable');
    expect(conflictRate.text).toContain('conflicting currency symbol');
    const goodRate = h.session.send("What's 3 days at 8 hours × £40/hour?");
    expect(goodRate.kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);

    const expression = calculateExpression('£45 USD/hour');
    expect(expression.ok).toBe(false);
  });

  it('preserves quantity dimensions in budget drafts and refuses ambiguous mixed dimensions', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const dayAtHour = h.session.send('Prepare a budget draft for SHOOT_DAYS at £50/hour');
    expect(dayAtHour.kind).toBe('answer');
    if (dayAtHour.card?.kind === 'record') {
      const facts = Object.fromEntries(dayAtHour.card.facts.map(fact => [fact.id, fact.value]));
      // SHOOT_DAYS = 2 days; one Day = 10 Hours in the default Library.
      expect(facts.quantity).toBe('30 Hours');
      expect(facts.total).toBe('£1,500.00');
    }
    const details = dayAtHour.details?.join('\n') || '';
    expect(details).toContain('Converted: 3 Days = 30 Hours');
    expect(details).not.toContain('3 Hours');

    const converted = h.session.send('Prepare a budget draft for CONVERT(2,day,hour) at £500/day');
    expect(converted.kind).toBe('answer');
    if (converted.card?.kind === 'record') {
      const facts = Object.fromEntries(converted.card.facts.map(fact => [fact.id, fact.value]));
      expect(facts.quantity).toBe('2 Days');
      expect(facts.total).toBe('£1,000.00');
    }

    const explicit = h.session.send('Prepare a budget draft for SHOOT_DAYS + 2 weeks at £50/hour');
    expect(explicit.kind).toBe('answer');
    if (explicit.card?.kind === 'record') {
      const facts = Object.fromEntries(explicit.card.facts.map(fact => [fact.id, fact.value]));
      expect(facts.quantity).toBe('250 Hours');
    }

    const mixedProject = makeCorpusProject();
    mixedProject.calendarVersions[0].prepStart = '2026-12-14';
    mixedProject.calendarVersions[0].productionStart = '2026-12-21';
    const mixed = createCorpusHarness(mixedProject).session.send('Prepare a budget draft for SHOOT_DAYS + PREP_WEEKS at £50/day');
    expect(mixed.kind).toBe('unavailable');
    expect(mixed.text).toContain('mixes day-based and week-based');
    expect(h.dispatchCount).toBe(0);
  });

  it('keeps displayed working consistent with integer-cent computation', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const reply = h.session.send('Prepare a budget draft for 2 at £12.345/day');
    expect(reply.kind).toBe('answer');
    if (reply.card?.kind === 'record') {
      const facts = Object.fromEntries(reply.card.facts.map(fact => [fact.id, fact.value]));
      // The rate rounds once to integer cents: 1,235 cents = £12.35; 2 × £12.35 = £24.70.
      expect(facts.rate).toBe('£12.35 per Day');
      expect(facts.total).toBe('£24.70');
    }
    const details = reply.details?.join('\n') || '';
    expect(details).toContain('2 Days × £12.35 = £24.70');
    expect(details).not.toContain('£12.345');
  });

  it('validates rates in cast and booking drafts before Review', () => {
    const malformed = createCorpusHarness(makeCorpusProject());
    const badCreate = malformed.session.send('Create cast member RUTH at £12,50/day');
    expect(badCreate.kind).toBe('unavailable');
    expect(badCreate.text).toContain('commas only for thousands');
    expect(malformed.dispatchCount).toBe(0);

    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Prepare booking terms for cast 1 at £500/day').kind).toBe('preview');
    const messageId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(messageId, [{ rowId: 'form', key: 'rate', value: '£12,50' }])).toBe(true);
    const edited = lastReplyOf(h);
    expect(edited.card?.kind === 'review' && edited.card.table?.rows[0].errors?.rate).toContain('commas only for thousands');
    expect(edited.card?.kind === 'review' && edited.card.actions?.find(action => action.label === 'Review change')?.disabledReason).toBeTruthy();
    expect(h.dispatchCount).toBe(0);
  });
});
