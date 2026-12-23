/** Quiet semantic links inside Violet cards. Every link keeps its original
 *  label and sends one canonical, read-only follow-up prompt as user text. */
export type VioletLinkKind =
  | 'day' | 'dayAttr' | 'scene' | 'date' | 'cast' | 'crewRole' | 'category' | 'element' | 'department';

export interface VioletLinkTarget {
  kind: VioletLinkKind;
  category?: string;
  day?: string;
  attr?: 'scenes' | 'call' | 'cast' | 'crew';
}

const SCENE_TOKEN = /^Scene\s+#?([0-9]+(?:\.[0-9]+)?[A-Za-z]?|[A-Za-z0-9-]+)/i;
const DAY_TOKEN = /^Day\s+(\d+)\b/i;
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const GENERIC_COLUMN_LABELS = new Set([
  'name', 'element', 'value', 'title', 'label', 'description', 'note', 'role', 'roles',
  'crew', 'crew person', 'performer', 'cast', 'cast name', 'scene', 'day', 'date', 'location', 'set',
]);

export function dayNumberFrom(value: string): string | null {
  const match = DAY_TOKEN.exec(value.trim());
  return match ? match[1] : null;
}

function scenePrompt(value: string, loose = false): string | null {
  const trimmed = value.trim();
  const match = SCENE_TOKEN.exec(trimmed);
  if (match) return `Scene ${match[1]}`;
  return loose && /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(trimmed) && !/^\d+$/.test(trimmed)
    ? `Scene ${trimmed}`
    : null;
}

/** Violet's brief grammar expects ISO dates; cards show friendly long dates. */
function datePrompt(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '—' || /^day\b/i.test(trimmed)) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `Brief me on ${trimmed}`;
  const match = /^(?:[A-Za-z]+day,?\s+)?([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  const month = match ? MONTHS[match[1].toLowerCase()] : undefined;
  if (!match || !month) return null;
  return `Brief me on ${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

function castPrompt(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /^none\b/i.test(trimmed) || /^\d+$/.test(trimmed)) return null;
  const name = trimmed.replace(/^\d+\.\s*/, '');
  return name ? `Who is cast ${name}?` : null;
}

function rolePrompt(value: string): string | null {
  const trimmed = value.trim();
  return trimmed && !/^none\b/i.test(trimmed) ? `Who is the ${trimmed}?` : null;
}

function categoryPrompt(value: string): string | null {
  const trimmed = value.trim();
  return trimmed && trimmed !== '—' && !/^none\b/i.test(trimmed) && !/^\d+$/.test(trimmed) ? trimmed : null;
}

function elementPrompt(category: string | undefined, value: string): string | null {
  const cat = category?.trim();
  const trimmed = value.trim();
  if (!cat || !trimmed || /^none\b/i.test(trimmed) || trimmed === '—') return null;
  if (/^cast$/i.test(cat)) return `Who is cast ${trimmed.replace(/^\d+\.\s*/, '')}?`;
  const clean = trimmed.replace(/^\d+\.\s*/, '');
  return clean ? `What is ${cat} ${clean}?` : null;
}

function departmentPrompt(value: string): string | null {
  const trimmed = value.trim().replace(/\s+(?:dept|department)\.?$/i, '');
  if (!trimmed || /^none\b/i.test(trimmed) || /^\d+$/.test(trimmed) || trimmed.includes(',')) return null;
  return `Who is in the ${trimmed} department?`;
}

export function violetPromptFor(kind: VioletLinkKind, value: string, target?: Omit<VioletLinkTarget, 'kind'>): string | null {
  switch (kind) {
    case 'day': return DAY_TOKEN.exec(value.trim())?.[0].replace(/^day/i, 'Day') ?? null;
    case 'dayAttr': return target?.day && target.attr ? `day ${target.day} ${target.attr}` : null;
    case 'scene': return scenePrompt(value, true);
    case 'date': return datePrompt(value);
    case 'cast': return castPrompt(value);
    case 'crewRole': return rolePrompt(value);
    case 'category': return categoryPrompt(value);
    case 'element': return elementPrompt(target?.category, value);
    case 'department': return departmentPrompt(value);
  }
}

/** Resolve one table cell to a link target. Rows with a Day cell make their
 *  numeric Cast/Scenes/Crew counts and Call value contextual day queries. */
export function columnLinkTarget(
  column: { key: string; label: string },
  value: string,
  context: { rowCategory?: string; row?: Record<string, string>; columns?: { key: string; label: string }[] } = {},
): VioletLinkTarget | null {
  const key = column.key.toLowerCase();
  const label = column.label.toLowerCase();
  const trimmed = value.trim();
  const { row, columns } = context;
  if (row && columns) {
    const dayCol = columns.find(c => {
      const k = c.key.toLowerCase(); const l = c.label.toLowerCase();
      return k === 'day' || k === 'shootday' || l === 'shoot day' || l === 'day';
    });
    const day = dayCol ? dayNumberFrom(row[dayCol.key] || '') : null;
    if (day) {
      if (label === 'scenes' && key === 'scenes' && /^\d+$/.test(trimmed)) return { kind: 'dayAttr', day, attr: 'scenes' };
      if ((label === 'cast' || label === 'cast members') && /^\d+$/.test(trimmed)) return { kind: 'dayAttr', day, attr: 'cast' };
      if (label === 'crew' && /^\d+$/.test(trimmed)) return { kind: 'dayAttr', day, attr: 'crew' };
      if ((label === 'call' || label === 'call time' || label === 'day call') && trimmed) return { kind: 'dayAttr', day, attr: 'call' };
    }
  }
  if (key === 'date' || label === 'date') return { kind: 'date' };
  if (key === 'day' || key === 'shootday' || label === 'day' || label === 'shoot day') return { kind: 'day' };
  if (key === 'scene' || key === 'scenenumber' || label === 'scene') return { kind: 'scene' };
  if (key === 'cast' || (key === 'name' && (label === 'cast' || label === 'cast name'))) return { kind: 'cast' };
  if (key === 'role' && label === 'role') return { kind: 'crewRole' };
  if (label === 'department' || label === 'dept' || key === 'department' || key === 'dept') return { kind: 'department' };
  if (label === 'category' && (key === 'category' || key === 'name')) return { kind: 'category' };
  if (key === 'id' || key === 'boardid' || label === 'board id') {
    return context.rowCategory ? { kind: 'element', category: context.rowCategory } : null;
  }
  if (key === 'name' || key === 'element') {
    if (context.rowCategory && (key === 'element' || !GENERIC_COLUMN_LABELS.has(label) || label === 'name')) {
      return { kind: 'element', category: context.rowCategory };
    }
  }
  return null;
}

/** Column labels like "Props" / "Drones" name the element category for sibling
 *  Board ID and Name cells; generic labels fall back to a Category column. */
export function tableCategoryHint(columns: { key: string; label: string }[]): string | undefined {
  if (columns.some(column => column.key.toLowerCase() === 'category' || column.label.toLowerCase() === 'category')) return undefined;
  const named = columns.find(column => column.key.toLowerCase() === 'name' || column.key.toLowerCase() === 'element');
  if (!named) return undefined;
  const label = named.label.trim();
  const lower = label.toLowerCase();
  if (!label || (GENERIC_COLUMN_LABELS.has(lower) && lower !== 'cast' && lower !== 'cast name')) return undefined;
  return label;
}

export function factLinkTarget(
  fact: { id: string; label: string; value: string },
  context: { category?: string; day?: string } = {},
): VioletLinkTarget | null {
  const id = fact.id.toLowerCase();
  const label = fact.label.toLowerCase();
  const v = fact.value.trim();
  const { category, day } = context;
  if (label === 'date' || id === 'date' || id === 'daydate') return { kind: 'date' };
  if (id === 'day' || id === 'shootday' || label === 'day' || label === 'shoot day') return { kind: 'day' };
  if (id === 'scene' || label === 'scene') return { kind: 'scene' };
  if (id === 'category' || label === 'category') return { kind: 'category' };
  if (id === 'department' || id === 'dept' || label === 'department' || label === 'dept') return { kind: 'department' };
  if (id === 'role' || label === 'role') return { kind: 'crewRole' };
  if (category && (id === 'name' || label === 'name' || id === 'element' || label === 'element')) {
    return { kind: 'element', category };
  }
  if (category && (id === 'id' || id === 'boardid' || label === 'board id')) {
    return { kind: 'element', category };
  }
  if (id === 'cast' || label === 'cast') {
    return day && /^\d+$/.test(v) ? { kind: 'dayAttr', day, attr: 'cast' } : { kind: 'cast' };
  }
  if (day && ((id === 'scenes' || label === 'scenes') && /^\d+$/.test(v))) return { kind: 'dayAttr', day, attr: 'scenes' };
  if (day && ((id === 'crew' || label === 'crew') && /^\d+$/.test(v))) return { kind: 'dayAttr', day, attr: 'crew' };
  if (day && (id === 'call' || id === 'daycall' || label === 'call' || label === 'day call') && v && v !== '—') {
    return { kind: 'dayAttr', day, attr: 'call' };
  }
  return null;
}

/** First segment of a card title ("Day 3", "Scene 37A. BALCONY", "3. CARAMORE"). */
export function titleLinkTarget(part: string, icon?: string, category?: string): VioletLinkTarget | null {
  const trimmed = part.trim();
  if (DAY_TOKEN.test(trimmed)) return { kind: 'day' };
  if (SCENE_TOKEN.test(trimmed)) return { kind: 'scene' };
  if ((icon === 'cast' || (category && /^cast$/i.test(category))) && trimmed) return { kind: 'cast' };
  if (category && trimmed) return { kind: 'element', category };
  return null;
}

function splitList(value: string): string[] {
  return value.split(/(,\s*)/);
}

export function VioletLinkValue({ value, kind, link, send }: {
  value: string; kind: VioletLinkKind | null; link?: Omit<VioletLinkTarget, 'kind'>; send: (text: string) => void;
}) {
  if (!kind) return <>{value}</>;
  if (kind === 'cast' && value.includes(',')) {
    const parts = splitList(value);
    if (parts.some((part, i) => i % 2 === 0 && violetPromptFor('cast', part))) {
      return <>{parts.map((part, i) => i % 2 === 1
        ? part
        : <VioletLinkValue key={i} value={part} kind="cast" send={send} />)}</>;
    }
  }
  const prompt = violetPromptFor(kind, value, link);
  if (!prompt) return <>{value}</>;
  return <button type="button" className="violet-link" onClick={() => send(prompt)}>{value}</button>;
}

export function VioletLinkedNote({ text, send }: { text: string; send: (text: string) => void }) {
  const match = /^(Cast|Scenes):\s*(.*)$/i.exec(text);
  if (!match) return <>{text}</>;
  const kind: VioletLinkKind = match[1].toLowerCase() === 'cast' ? 'cast' : 'scene';
  return <>{match[1]}: {splitList(match[2]).map((part, i) => i % 2 === 1
    ? part
    : <VioletLinkValue key={i} value={part} kind={kind} send={send} />)}</>;
}
