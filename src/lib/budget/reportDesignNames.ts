/**
 * Pure naming helpers for saving the built-in Budget/Cost Report templates as
 * report designs (roadmap 406).
 *
 * Repeated saves must never create indistinguishable same-name designs, and an
 * existing design is only ever replaced after an explicit target choice.
 */

/** Trim and collapse whitespace in a report design name. */
export function normalizeReportDesignName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Concise menu label for a built-in template (drops the "Budget — " prefix
 *  and shortens the Cost Report template name). The stored design keeps the
 *  full name. */
export function reportDesignMenuLabel(name: string): string {
  const normalized = normalizeReportDesignName(name);
  const concise = normalized.replace(/^Budget\s+[—–-]\s+/i, '');
  if (/^Cost Report\s+[—–-]\s+/i.test(concise)) return 'Cost Report';
  return concise || normalized;
}

/** Deterministic unique name against existing design names (case-insensitive):
 *  the base name when free, otherwise "base (2)", "base (3)", … */
export function uniqueReportDesignName(baseName: string, existingNames: readonly string[]): string {
  const base = normalizeReportDesignName(baseName) || 'Report';
  const taken = new Set(
    existingNames
      .map(normalizeReportDesignName)
      .filter(Boolean)
      .map(name => name.toLowerCase()),
  );
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`.toLowerCase())) n++;
  return `${base} (${n})`;
}

/** Find an existing design by name (case-insensitive, trimmed) for the
 *  explicit replace-target offer. */
export function findReportDesignByName<T extends { name: string }>(designs: readonly T[], name: string): T | undefined {
  const target = normalizeReportDesignName(name).toLowerCase();
  if (!target) return undefined;
  return designs.find(design => normalizeReportDesignName(design.name).toLowerCase() === target);
}
