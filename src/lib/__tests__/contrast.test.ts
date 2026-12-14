import { describe, it, expect } from 'vitest';
import { contrastRatio, ensureReadableText } from '../contrast';

describe('contrast helpers', () => {
  it('computes WCAG contrast for hex and rgb colours', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('rgb(255, 255, 255)', '#000')).toBeCloseTo(21, 1);
    expect(contrastRatio('rgb(113, 113, 122)', '#ffffff')).toBeCloseTo(4.83, 1);
  });

  it('keeps a preferred colour that already meets the ratio', () => {
    expect(ensureReadableText('#ffffff', '#000000')).toBe('#000000');
    expect(ensureReadableText('#0b3d91', '#ffffff')).toBe('#ffffff');
  });

  it('switches low-contrast text to the readable black/white choice', () => {
    // Seed palette INT NIGHT strip: white on #80cd80 is ~1.92:1.
    expect(ensureReadableText('#80cd80', '#ffffff')).toBe('#000000');
    // Dark backgrounds pick white when black is unreadable.
    expect(ensureReadableText('#4949bb', '#000000')).toBe('#ffffff');
  });

  it('returns unparseable colours untouched', () => {
    expect(ensureReadableText('not-a-colour', '#123456')).toBe('#123456');
    expect(ensureReadableText(undefined, '#123456')).toBe('#123456');
  });
});
