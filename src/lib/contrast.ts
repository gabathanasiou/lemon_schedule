/**
 * WCAG relative-luminance contrast helpers. Used by Budget formula highlight
 * colours. Kept pure and hex/rgb based. Strip/card renderers must never
 * override the user's chosen palette/colour-rule text colour with these —
 * Schedule, Calendar, print and reports all render resolved colours verbatim.
 */

export function parseColor(color: string | undefined | null): [number, number, number] | null {
  if (!color) return null;
  const value = color.trim().toLowerCase();
  const hex = value.startsWith('#') ? value.slice(1) : value;
  if (/^[0-9a-f]{3}$/.test(hex)) {
    return [0, 1, 2].map(i => parseInt(hex[i] + hex[i], 16)) as [number, number, number];
  }
  if (/^[0-9a-f]{6}$/.test(hex)) {
    return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = value.match(/^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map(v => Math.max(0, Math.min(255, v))) as [number, number, number];
  }
  return null;
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number | null {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return null;
  const lf = luminance(fg);
  const lb = luminance(bg);
  return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
}

/**
 * Returns `preferred` when it meets `minRatio` against `background`; otherwise
 * picks black or white, whichever contrasts more. Unparseable colours are
 * returned untouched so custom/named colours never regress.
 */
export function ensureReadableText(background: string | undefined | null, preferred: string | undefined | null, minRatio = 4.5): string {
  const pref = preferred || '#000000';
  if (!background) return pref;
  const current = contrastRatio(pref, background);
  if (current === null) return pref;
  if (current >= minRatio) return pref;
  const black = contrastRatio('#000000', background) ?? 0;
  const white = contrastRatio('#ffffff', background) ?? 0;
  return white > black ? '#ffffff' : '#000000';
}

