/**
 * Exact glyph-coverage guard for the client-side PDF engine.
 *
 * The engine bundles only Liberation Sans (Regular/Bold/Italic/BoldItalic); a
 * character outside its cmap paints a .notdef box in the exported PDF (and may
 * reflow the line). This guard checks ONLY text inside rendered `.report-page`
 * elements against the exact bundled cmap so the export path can fail clearly
 * (UnsupportedReportContentError) instead of emitting blank squares.
 *
 * Reproducible generation of LIBERATION_RANGES (all four bundled faces have the
 * identical 2,327-codepoint Unicode cmap; 125 merged ranges):
 *
 *   python3 - <<'PY'
 *   from fontTools.ttLib import TTFont
 *   p = 'src/lib/pdf/fonts/LiberationSans-Regular.ttf'
 *   f = TTFont(p, lazy=True)
 *   cps = sorted({cp for t in f['cmap'].tables if t.isUnicode() for cp in t.cmap})
 *   runs = []
 *   for cp in cps:
 *       if runs and cp == runs[-1][1] + 1: runs[-1] = (runs[-1][0], cp)
 *       else: runs.append((cp, cp))
 *   esc = lambda cp: f'\\u{cp:04X}' if cp <= 0xFFFF else f'\\u{{{cp:X}}}'
 *   print(''.join(esc(a) if a == b else f'{esc(a)}-{esc(b)}' for a, b in runs))
 *   PY
 *
 * This exact 2,327-codepoint coverage was verified offline with the script
 * above; tests pin representative covered/missing codepoints from the QA
 * typography fixture. Non-painting Default_Ignorable code points (variation
 * selectors, ZWJ/ZWNJ, bidi controls, soft hyphen…), whitespace and control
 * characters are ignored by the regex so they never trigger a false positive
 * (e.g. U+FE0F inside an emoji sequence when the base emoji is the real gap).
 */
const LIBERATION_RANGES = String.raw`\u0020-\u007E\u00A0-\u036F\u0374\u0375\u037A-\u037E\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03CE\u03D0-\u0513\u051A-\u051D\u0591-\u05C7\u05D0-\u05EA\u05F0-\u05F4\u1D00-\u1DCA\u1DFE-\u1E9B\u1E9E\u1EA0-\u1EF9\u1F00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FC4\u1FC6-\u1FD3\u1FD6-\u1FDB\u1FDD-\u1FEF\u1FF2-\u1FF4\u1FF6-\u1FFE\u2000-\u2010\u2012-\u2022\u2026\u202A-\u2030\u2032-\u2034\u2039\u203A\u203C\u203E\u2044\u205E\u206A-\u206F\u2074-\u2079\u207F-\u2089\u2090-\u2094\u20A0-\u20B5\u20BF\u20F0\u2105\u2113\u2116\u2117\u2122\u2126\u212E\u214D\u214E\u2153\u2154\u215B-\u215E\u2184\u2190-\u2195\u21A8\u21D4\u2202\u2206\u220F\u2211\u2212\u2215\u2219\u221A\u221E\u221F\u2229\u222B\u2248\u2260-\u2262\u2264\u2265\u2302\u2310\u2320\u2321\u2500\u2502\u250C\u2510\u2514\u2518\u251C\u2524\u252C\u2534\u253C\u2550-\u256C\u2580\u2584\u2588\u258C\u2590-\u2593\u25A0\u25A1\u25AA-\u25AC\u25B2\u25BA\u25BC\u25C4\u25CA-\u25CC\u25CF-\u25D9\u25E6\u263A-\u263C\u263F-\u2647\u2660\u2663\u2665\u2666\u2669-\u266C\u266F\u2C60-\u2C6D\u2C71-\u2C77\u2E17\uA717-\uA721\uA788-\uA78C\uFB01\uFB02\uFB1D-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFB4F\uFE20-\uFE23\uFFFC`;

/** True when a string has at least one visible character Liberation lacks. */
const MISSING_GLYPH_RE = new RegExp(
  `[^${LIBERATION_RANGES}\\p{Default_Ignorable_Code_Point}\\p{White_Space}\\p{Cc}]`,
  'u',
);

/**
 * True when any rendered `.report-page` text needs a glyph missing from the
 * bundled Liberation Sans faces.
 *
 * Fast path: one regex test over each page's `textContent` (no layout/style
 * reads — a 131-page report pays only this scan). Only a page whose raw text
 * contains a suspect character pays for `innerText`, which returns the
 * actually-rendered text: `display:none`, `visibility:hidden` (including
 * ancestor-hidden text, while allowing a descendant `visibility:visible`
 * override), script/style and other non-rendered text are excluded by the
 * browser's own layout. Call this on the mounted print DOM (the offscreen
 * export mount is fine); `innerText` of a detached node falls back to raw text.
 * Text outside `.report-page` (designer chrome, measure containers) is ignored.
 */
export function missingReportGlyphs(root: HTMLElement): boolean {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.report-page'));
  if (root.matches?.('.report-page') && !pages.includes(root)) pages.unshift(root);
  for (const page of pages) {
    const raw = page.textContent;
    if (!raw || !MISSING_GLYPH_RE.test(raw)) continue;
    if (MISSING_GLYPH_RE.test(page.innerText)) return true;
  }
  return false;
}
