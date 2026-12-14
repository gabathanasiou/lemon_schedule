import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { missingReportGlyphs } from '../fontCoverage';
import { getDefaultReportDesigns } from '../../reportTemplates';

/** Models a mounted `.report-page`: textContent includes hidden text, innerText does not. */
interface PageStub {
  textContent: string;
  innerText: string;
}

function pageOf(visible: string, hidden = ''): PageStub {
  return { textContent: visible + hidden, innerText: visible };
}

function rootOf(pages: PageStub[]): HTMLElement {
  return {
    querySelectorAll: (selector: string) => (selector === '.report-page' ? pages : []),
  } as unknown as HTMLElement;
}

function hasMissing(...pages: PageStub[]): boolean {
  return missingReportGlyphs(rootOf(pages));
}

const typographySafeRows = [
  "IT'S A WONDERFUL LIFE — Typography QA Report · RKO Productions Inc.",
  'EL | Ελληνικά: Καλημέρα κόσμε — Αθήνα 2026 · άέήίόύώ ΆΈΉΊΌΎΏ ς | END-EL',
  'ACC | Café naïve façade résumé · NFD Cafe\u0301 nai\u0308ve · Tiếng Việt · Łódź | END-ACC',
  'RTL-HE | שלום עולם · תל אביב 2026 | END-HE',
  'FRAC | ¼ ½ ¾ ⅓ ⅔ ⅛ ⅜ ⅝ ⅞ | 5 1/8 pages · 6/8 · 1 2/8 | END-FRAC',
  'SYM | → ← ↑ ↓ © ® ™ § ¶ † ‡ • … — – ± ≤ ≥ ≠ ∞ ° µ Ω £ ¥ € | END-SYM',
  'EUR | €19.99 · €1,250.00 · €0.00 · €1.234,56 · +€12.50 = €1,262.49 | END-EUR',
  'TIME | 07:45 AM · 08:00 – 13:30 · 18:30 · 24:00 · 07:45:12 · +02:00 | END-TIME',
  'NEG | -€1,250.00 · −€42.50 · -$100.00 · (£33.10) · −€0.75 · −$0.01 | END-NEG',
  'AMP | AT&T · B & T · R&D · Q&A · <scene 1> · "quoted" | END-AMP',
  'MAIL | operations.department.for.unscripted.original.series.and.remote.locations.emea@very-long-production-company-domain.example.co.uk | END-MAIL',
  'RICH | bold · italic · underline · bold italic · strike · red bold · larger | END-RICH',
  'ALIGN-L | Left-aligned specimen line · edge marker | END-L',
  'WRAP | This call sheet note runs across several lines so both engines must wrap the same sentence at the same width: bring wet-weather cover, confirm parking for three unit trucks, keep base camp quiet after 22:00, and call the location manager if the bridge closes before the night shoot wraps. | END-WRAP',
  'LINK | Call sheet day 1 — example.com/call-sheet · production@example.com | END-LINK',
];

const typographyMissingRows = [
  'RTL-AR | مرحبا بالعالم · القاهرة ٢٠٢٦ · ١٢٣٤٥ | END-AR',
  'RTL-HE | שלום עולם · תל אביב 2026 · ١٢٣ | END-HE',
  'CJK-ZH | 你好世界 · 北京 2026 · 电影拍摄日程 | END-ZH',
  'CJK-JA | こんにちは世界 · 東京 2026 · 撮影スケジュール | END-JA',
  'CJK-KO | 안녕하세요 세계 · 서울 2026 · 촬영 일정 | END-KO',
  'SYM | ✓ ★ → ← ↑ ↓ © ® ™ § ¶ † ‡ • … — – ± ≤ ≥ ≠ ∞ ° µ Ω £ ¥ € | EMOJI 🎬 🎥 📽️ 🎞️ 🎭 | END-SYM',
  'FRAC | ¼ ½ ¾ ⅓ ⅔ ⅛ ⅜ ⅝ ⅞ ⅕ ⅖ ⅗ ⅘ ⅙ ⅚ | 5 1/8 pages · 6/8 · 1 2/8 | END-FRAC',
];

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      collectStrings(k, out);
      collectStrings(v, out);
    }
  }
  return out;
}

describe('missingReportGlyphs', () => {
  it('accepts covered typography-fixture rows and flags every missing-glyph row', () => {
    for (const row of typographySafeRows) expect(hasMissing(pageOf(row)), row).toBe(false);
    for (const row of typographyMissingRows) expect(hasMissing(pageOf(row)), row).toBe(true);
  });

  it('detects each missing script/symbol class and ignores U+FE0F alone', () => {
    expect(hasMissing(pageOf('مرحبا'))).toBe(true);
    expect(hasMissing(pageOf('١٢٣'))).toBe(true);
    expect(hasMissing(pageOf('שלום עולם'))).toBe(false);
    for (const s of ['你好世界', 'こんにちは', '撮影スケジュール', '안녕하세요']) expect(hasMissing(pageOf(s)), s).toBe(true);
    for (const s of ['✓', '★', '⅕', '⅖', '⅗', '⅘', '⅙', '⅚']) expect(hasMissing(pageOf(s)), s).toBe(true);
    expect(hasMissing(pageOf('¼ ½ ¾ ⅓ ⅔ ⅛ ⅜ ⅝ ⅞'))).toBe(false);
    expect(hasMissing(pageOf('🎬'))).toBe(true);
    expect(hasMissing(pageOf('text\uFE0F'))).toBe(false);
    expect(hasMissing(pageOf('📽\uFE0F'))).toBe(true);
  });

  it('ignores default-ignorable, whitespace and control characters', () => {
    const ignorable = 'A\uFE0F\u200B\u200C\u200D\u200E\u200F\u202A\u202C\u2060\uFEFF\u00AD\u0301\u0000\u0009\u000A\u000D\u3000';
    expect(hasMissing(pageOf(ignorable))).toBe(false);
    expect(hasMissing(pageOf('\u3000'))).toBe(false);
  });

  it('fast-tests textContent first and only reads innerText on candidate pages', () => {
    let innerTextReads = 0;
    const safePages = Array.from({ length: 130 }, (_, i): PageStub => ({
      textContent: `Safe report page ${i} · Call Sheet · ½ · Ελληνικά`,
      get innerText() {
        innerTextReads++;
        return this.textContent;
      },
    }));
    // Hidden missing text: textContent is suspect, innerText (rendered text) is safe.
    const hiddenCandidate: PageStub = {
      textContent: 'Visible safe · ½ اختبار مخفي 你好 🎬',
      get innerText() {
        innerTextReads++;
        return 'Visible safe · ½';
      },
    };
    expect(hasMissing(...safePages, hiddenCandidate)).toBe(false);
    expect(innerTextReads).toBe(1);

    // Visible missing text on the candidate page is caught.
    expect(hasMissing(...safePages, pageOf('Visible ★'))).toBe(true);
  });

  it('has no false positives on seeded data, default templates (Call Sheet/Category/ribbon), or seeded report designs', () => {
    const seedPath = fileURLToPath(new URL('../../../../e2e/fixtures/seed.lemon', import.meta.url));
    const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as Record<string, unknown>;
    const seedStrings = collectStrings(seed);
    expect(seedStrings.length).toBeGreaterThan(100);
    expect(hasMissing(pageOf(seedStrings.join('\n')))).toBe(false);

    const templates = getDefaultReportDesigns();
    expect(templates.map((d) => d.name)).toEqual(expect.arrayContaining(['Call Sheet', 'Category Breakdown', 'One-Liner']));
    expect(hasMissing(pageOf(collectStrings(templates).join('\n')))).toBe(false);
    expect(JSON.stringify(templates.find((d) => d.name === 'Call Sheet'))).toContain('"type":"ribbon"');

    const seededDesigns = (seed.reportDesigns as Array<{ name?: string }> | undefined) ?? [];
    expect(seededDesigns.map((d) => d.name)).toEqual(expect.arrayContaining(['Call Sheet', 'Category Breakdown']));
  });
});
