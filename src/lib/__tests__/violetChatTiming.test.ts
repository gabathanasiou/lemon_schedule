import { describe, expect, it } from 'vitest';
import { typingDelay, wordRevealDelay } from '../../components/violet/chatTiming';
import type { VioletReply } from '../violet';

function reply(text: string, card = false): VioletReply {
  return {
    kind: 'answer',
    text,
    ...(card ? { card: { kind: 'value', title: 'Calculation', display: text } } : {}),
  };
}

describe('Violet chat timing', () => {
  it('keeps the typing pause tiny, monotonic and capped', () => {
    expect(typingDelay(reply('Ok'))).toBe(342);
    expect(typingDelay(reply('x'.repeat(100)))).toBe(440);
    expect(typingDelay(reply('x'.repeat(1000), true))).toBe(650);
    expect(typingDelay(reply('x'.repeat(1000)))).toBe(500);
  });

  it('compresses the word stagger for longer answers', () => {
    expect(wordRevealDelay(0, 20)).toBe(0);
    expect(wordRevealDelay(19, 20)).toBeCloseTo(304);
    expect(wordRevealDelay(1, 20)).toBeLessThan(wordRevealDelay(1, 2));
    expect(wordRevealDelay(99, 1)).toBe(360);
    expect(wordRevealDelay(0, 0)).toBe(0);
  });
});
