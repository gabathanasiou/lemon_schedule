import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';

describe('Violet default-answer variations', () => {
  it('rotates acknowledgements instead of repeating the same line for every “cool”', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const replies = ['cool', 'cool', 'cool'].map(text => h.session.send(text));
    expect(replies.every(reply => reply.kind === 'answer')).toBe(true);
    expect(replies[0].text.toLowerCase()).toContain('welcome');
    expect(new Set(replies.map(reply => reply.text)).size).toBe(3);
  });

  it('varies greetings, identity and no-match replies within one conversation', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const greetings = [h.session.send('Hi Violet'), h.session.send('Hello')];
    expect(new Set(greetings.map(reply => reply.text)).size).toBe(2);
    expect(greetings.every(reply => reply.kind === 'answer')).toBe(true);

    const h2 = createCorpusHarness(makeCorpusProject());
    const ids = [h2.session.send('are you AI?'), h2.session.send('are you AI?')];
    expect(new Set(ids.map(reply => reply.text)).size).toBe(2);
    expect(ids.every(reply => reply.text.toLowerCase().includes('violet'))).toBe(true);
    expect(ids[0].text).toContain('not an AI model');

    const h3 = createCorpusHarness(makeCorpusProject());
    const misses = [h3.session.send('zzzz qqqq'), h3.session.send('zzzz qqqq')];
    expect(misses.every(reply => reply.kind === 'unavailable')).toBe(true);
    expect(new Set(misses.map(reply => reply.text)).size).toBe(2);
  });

  it('varies unknown Help answers and cancellation confirmations while keeping meaning', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const unknown = [h.session.send('what is a qwerty widget?'), h.session.send('what is a qwerty widget?')];
    expect(unknown.every(reply => reply.kind === 'unavailable')).toBe(true);
    expect(new Set(unknown.map(reply => reply.text)).size).toBe(2);
    expect(unknown.every(reply => reply.text.includes('qwerty widget'))).toBe(true);

    const h2 = createCorpusHarness(makeCorpusProject());
    const cancels: string[] = [];
    for (let i = 0; i < 2; i++) {
      const preview = h2.session.send("Set tomorrow's day call to 07:00");
      expect(preview.kind).toBe('preview');
      const cancelled = h2.session.send('no');
      expect(cancelled.kind).toBe('outcome');
      expect(cancelled.text).toContain('Cancelled');
      cancels.push(cancelled.text);
    }
    expect(new Set(cancels).size).toBe(2);
    expect(h2.dispatchCount).toBe(0);
  });
});
