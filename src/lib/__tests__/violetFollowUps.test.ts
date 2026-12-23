import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';

function ask(phrase: string) {
  const h = createCorpusHarness(makeCorpusProject());
  return { h, reply: h.session.send(phrase) };
}

describe('Violet follow-up action buttons', () => {
  it('offers scene, day and call follow-ups on a cast summary and runs them directly', () => {
    const { h, reply } = ask('cast 1');
    expect(reply.kind).toBe('answer');
    const labels = (reply.actions || []).map(action => action.label);
    expect(labels).toContain('Show 2 scenes');
    expect(labels).toContain('Show 1 shoot day');
    expect(labels).toContain('Call on a day…');

    const scenes = reply.actions!.find(action => action.label === 'Show 2 scenes')!;
    const scenesReply = h.session.act(scenes.id);
    expect(scenesReply.kind).toBe('answer');
    expect(scenesReply.card?.kind).toBe('collection');
    expect(scenesReply.text).toContain('2 scenes');
    // The expanded list offers the complementary follow-up.
    expect((scenesReply.actions || []).map(action => action.label)).toContain('Show 1 shoot day');
    expect(h.dispatchCount).toBe(0);
  });

  it('call follow-up asks which day, then answers the normal cast call', () => {
    const { h, reply } = ask('cast 1');
    const call = reply.actions!.find(action => action.label === 'Call on a day…')!;
    const askDay = h.session.act(call.id);
    expect(askDay.kind).toBe('clarify');
    expect((askDay.choices || []).length).toBeGreaterThan(0);
    const chosen = h.session.choose(askDay.choices![0].id);
    expect(chosen.kind).toBe('answer');
    expect(chosen.text).toContain('starts at');
    expect(h.dispatchCount).toBe(0);
  });

  it('offers follow-ups for other elements too', () => {
    const { h, reply } = ask('prop 7');
    expect(reply.kind).toBe('answer');
    const labels = (reply.actions || []).map(action => action.label);
    expect(labels).toContain('Show 1 scene');
    expect(labels).toContain('Show 1 shoot day');
    const scenes = reply.actions!.find(action => action.label === 'Show 1 scene')!;
    const expanded = h.session.act(scenes.id);
    expect(expanded.kind).toBe('answer');
    expect(expanded.card?.kind).toBe('collection');
    expect(expanded.text).toContain('GUN');
  });

  it('offers expand buttons after a working-day answer', () => {
    const { h, reply } = ask("what is MARA's 1st working day");
    expect(reply.kind).toBe('answer');
    const labels = (reply.actions || []).map(action => action.label);
    expect(labels).toContain('Show 2 scenes');
    expect(labels).toContain('Show 1 shoot day');
    const action = reply.actions!.find(item => item.label === 'Show 2 scenes')!;
    expect(h.session.act(action.id).kind).toBe('answer');
  });

  it('offers no follow-ups on errors and strips old ones from history', () => {
    const { h, reply } = ask('cast 999');
    expect(reply.kind).toBe('unavailable');
    expect(reply.actions).toBeUndefined();

    const h2 = createCorpusHarness(makeCorpusProject());
    const first = h2.session.send('cast 1');
    expect(first.actions?.length).toBeGreaterThan(0);
    h2.session.send('cast 3');
    const history = h2.session.getHistory();
    const oldCast = history.find(message => message.role === 'violet' && message.reply.text.includes('MARA'));
    expect(oldCast?.reply.actions).toBeUndefined();
  });
});
