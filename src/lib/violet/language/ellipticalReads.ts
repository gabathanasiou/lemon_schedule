/** Production shorthand / elliptical read grammar (RM-517–519).
 *
 * Returns typed, read-only VioletReadQuery values only. It can never build an
 * edit request, authorize a workflow or act as a confirmation. */
import type { CastAttr, DayAttr, ReadFilter, SceneAttr, VioletReadQuery } from '../query/types';

const DATE_REF = '(?:day\\s+\\d{1,3}|today|tomorrow|yesterday|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\/-]\\d{1,2})';
const DATE_REF_RE = new RegExp(DATE_REF, 'i');

const ORDINAL_WORDS: Record<string, 'first' | 'last' | number> = {
  first: 'first', '1st': 'first', second: 2, '2nd': 2, third: 3, '3rd': 3,
  fourth: 4, '4th': 4, fifth: 5, '5th': 5, sixth: 6, '6th': 6, seventh: 7, '7th': 7,
  eighth: 8, '8th': 8, ninth: 9, '9th': 9, tenth: 10, '10th': 10, last: 'last',
};

function attrDay(word: string): DayAttr | null {
  const w = word.toLowerCase().replace(/[?.!]+$/g, '').trim();
  if (/^call(?:\s+time)?$/.test(w)) return 'call';
  if (/^(?:scenes?)$/.test(w)) return 'scenes';
  if (/^(?:crew|crew members?)$/.test(w)) return 'crew';
  if (/^cast(?: members?)?$/.test(w)) return 'cast';
  if (/^(?:location|locations)$/.test(w)) return 'location';
  if (/^wrap(?:\s+time)?$/.test(w)) return 'wrap';
  if (/^hours?$|^span$|^duration$/.test(w)) return 'hours';
  if (/^conflicts?|warnings?$/.test(w)) return 'conflicts';
  if (/^budget$/.test(w)) return 'budget';
  return null;
}

function attrScene(word: string): SceneAttr | null {
  const w = word.toLowerCase().replace(/[?.!]+$/g, '').trim();
  if (/^location$/.test(w)) return 'location';
  if (/^set$/.test(w)) return 'set';
  if (/^(?:pages?|page\s+count)$/.test(w)) return 'pages';
  if (/^cast(?: members?)?$/.test(w)) return 'cast';
  if (/^props?$/.test(w)) return 'props';
  if (/^description$/.test(w)) return 'description';
  if (/^day$/.test(w)) return 'day';
  if (/^date$/.test(w)) return 'date';
  if (/^call(?:\s+time)?$/.test(w)) return 'call';
  if (/^(?:duration|length)$/.test(w)) return 'duration';
  return null;
}

function catSceneAttr(word: string): SceneAttr | null {
  const mapped = attrScene(word);
  if (mapped) return mapped;
  if (/^props?$/i.test(word)) return 'props';
  return 'location';
}

function stripReadQuestion(text: string): string {
  return text
    .replace(/^(?:what(?:'s| is| are)|which(?:\s+is)?|show\s+(?:me\s+)?|list\s+(?:me\s+)?|tell\s+me(?:\s+about)?|give\s+me(?:\s+the)?)\s+/i, '')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CATEGORY_TOKEN = '(?:cast(?:\\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup(?:\\s*(?:&|and)\\s*hair)?|hair|sfx|vfx|sound|music|stunts?(?:\\s*(?:&|and)\\s*(?:special\\s+)?effects?)?|weapons?(?:\\s*(?:&|and)\\s*armou?ry)?|greenery|background\\s+actors?|extras?|animals?(?:\\s*(?:&|and)\\s*wranglers?)?|wranglers?|art\\s+dept|art\\s+department|custom)';

function parseSceneFilters(textTail: string): ReadFilter | null {
  const tail = textTail.trim();
  if (!tail) return {};
  const filter: ReadFilter = {};
  let remainder = tail;
  const day = /\b(?:on|for|in)\s+(day\s+\d{1,3}|today|tomorrow|yesterday|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2})\b/i.exec(remainder);
  if (day) { filter.dayRef = day[1]; remainder = `${remainder.slice(0, day.index)} ${remainder.slice(day.index + day[0].length)}`; }
  if (/\b(?:unplaced|unscheduled|boneyard|not on the stripboard)\b/i.test(remainder)) {
    filter.unplaced = true;
    remainder = remainder.replace(/\b(?:unplaced|unscheduled|boneyard|not on the stripboard)\b/gi, ' ');
  }
  if (/\b(?:scheduled|on the stripboard)\b/i.test(remainder)) {
    filter.scheduled = true;
    remainder = remainder.replace(/\b(?:scheduled|on the stripboard)\b/gi, ' ');
  }
  const intExt = /\b(interior|int|exterior|ext)\b/i.exec(remainder);
  if (intExt) {
    filter.intExt = /^ext/i.test(intExt[1]) ? 'EXT' : 'INT';
    remainder = remainder.replace(intExt[0], ' ');
  }
  const dayNight = /\b(day|night|morning|evening)\b/i.exec(remainder);
  if (dayNight && !/^day$/.test(remainder.trim().toLowerCase())) {
    // Only consume day/night when an INT/EXT context or explicit scene filter is present.
    if (filter.intExt || /\b(?:shoot|scenes?|set|night|morning|evening)\b/i.test(remainder)) {
      filter.dayNight = dayNight[1].toLowerCase();
      remainder = remainder.replace(new RegExp(`\\b${dayNight[1]}\\b`, 'i'), ' ');
    }
  }
  if (/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?location\b/i.test(remainder)) {
    filter.missingLocation = true;
    remainder = remainder.replace(/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?location\b/gi, ' ');
  }
  if (/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?set\b/i.test(remainder)) {
    filter.missingSet = true;
    remainder = remainder.replace(/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?set\b/gi, ' ');
  }
  const exclusion = /\b(?:without|excluding|exclude|not|but not)\s+((?:cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|custom)\s+[A-Za-z0-9.'\" -]+?)(?=\s+(?:and|or|with|without|on|in|for|have|has|no|missing|not)\b|$)/i.exec(remainder);
  if (exclusion) {
    filter.excludeElement = exclusion[1].trim();
    remainder = remainder.replace(exclusion[0], ' ');
  }
  const inclusion = /\b(?:with|featuring|including|have|has|that have)\s+((?:cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|custom)\s+[A-Za-z0-9.'\" -]+?)(?=\s+(?:and|or|without|with|on|in|for|have|has|no|missing|not)\b|$)/i.exec(remainder);
  if (inclusion) {
    filter.element = inclusion[1].trim();
    remainder = remainder.replace(inclusion[0], ' ');
  }
  // Also support the compact “with cast 1 and no location” / “scenes with cast 1” forms.
  const andMissing = /\b(?:and|but)\s+(?:no|without|missing)\s+(location|set)\b/i.exec(tail);
  if (andMissing) {
    if (andMissing[1].toLowerCase() === 'location') filter.missingLocation = true;
    else filter.missingSet = true;
  }
  const cleanRemainder = remainder.replace(/\b(?:and|or|that|which|are|is|have|has|with|on|in|for|the|a|an)\b/gi, '').trim();
  if (cleanRemainder) return null;
  return filter;
}

/**
 * Deterministic parser for terse and elliptical reads. Returns null when the
 * text is not a recognized read shorthand so existing workflows/Help run.
 */
/** Expand typed mention tokens to their plain-text equivalents (read-only). */
function expandMentionTokens(raw: string): string {
  return raw
    .replace(/@day:(\d{1,3})/gi, 'day $1')
    .replace(/@scene:([A-Za-z0-9.-]+)/gi, 'scene $1')
    .replace(/@cast:([A-Za-z0-9.-]+)/gi, 'cast $1')
    .replace(/@prop:([^\s,]+)/gi, 'prop $1')
    .replace(/@set:([^\s,]+)/gi, 'set $1')
    .replace(/@role:([^,]+?)(?=\s+(?:on|for)\b|$)/gi, '$1')
    .replace(/@dept:([^,]+?)(?=\s+(?:on|for)\b|$)/gi, '$1 dept');
}

export function interpretEllipticalRead(input: string): VioletReadQuery | null {
  const text = expandMentionTokens(input).trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const lower = text.toLowerCase();

  // ---- Read-only shorthand safety clarifications ----
  if (/^move\s+(?:day|days|date)\b/i.test(text) || /^reschedule\s+day\b/i.test(text)) {
    return { kind: 'recovery', message: 'I can’t move a day directly. I can move a scene to an existing shoot day with a preview — say “Move scene 12 to Day 2”. Nothing was changed.' };
  }
  if (new RegExp(`^scene\\s+#?[A-Za-z0-9.-]+\\s+(?:to\\s+|on\\s+|for\\s+)?${DATE_REF}$`, 'i').test(text)) {
    return { kind: 'clarify', message: 'Do you want that scene’s scheduled day, or do you mean moving it? I won’t move a scene without a “Move scene N to Day N” preview. Nothing was changed.' };
  }
  if (new RegExp(`^${DATE_REF}\\s+\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)$`, 'i').test(text)) {
    return { kind: 'clarify', message: 'Does that time mean the day call, a break, or a wrap time? I won’t guess; say “Day 2 call” or “Day 2 wrap”. Nothing was changed.' };
  }
  if (/^(?:cast|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|custom)\s+#?[A-Za-z0-9.-]+\s+.*(?:[£$€¥]|\b(?:USD|GBP|EUR|JPY|CAD|AUD|CHF|ZAR)\b)/i.test(text)) {
    return { kind: 'clarify', message: 'I can show a recorded rate, but shorthand never updates booking terms. Use “Prepare booking terms for cast N …” and review the preview. Nothing was changed.' };
  }
  if (new RegExp(`^${DATE_REF}\\s+(?:#?\\d{1,4})$`, 'i').test(text)) {
    const match = new RegExp(`^(${DATE_REF})\\s+#?(\\d{1,4})$`, 'i').exec(text)!;
    return { kind: 'clarify', message: `Did you mean ${match[1]}’s scene ${match[2]}, or element Board ID ${match[2]} on ${match[1]}? I won’t guess.` };
  }
  if (/^#?\d{1,4}$/.test(text)) {
    return { kind: 'clarify', message: `Did you mean Day ${text.replace('#', '')}, Scene ${text.replace('#', '')}, or Board ID ${text.replace('#', '')}? Say “day ${text.replace('#', '')}”, “scene ${text.replace('#', '')}” or “cast ${text.replace('#', '')}”.` };
  }

  // ---- Turnaround (endpoints may be day numbers) ----
  {
    const m = new RegExp(`^(?:what(?:'s| is)\\s+)?(?:the\\s+)?turnaround(?:\\s+(?:after|from))?\\s+(?:day\\s+)?(\\d{1,3})(?:\\s+(?:to|and)\\s+(?:day\\s+)?(\\d{1,3}))?$`, 'i').exec(text);
    if (m) return { kind: 'turnaround', fromRef: `day ${m[1]}`, ...(m[2] ? { toRef: `day ${m[2]}` } : {}) };
  }

  // ---- Compare (bare second endpoint inherits the first type) ----
  {
    const m = /^compare\s+(?:day\s+)?(\d{1,3})\s+(?:and|with|to|vs\.?)\s+(?:day\s+)?(\d{1,3})$/i.exec(text);
    if (m) return { kind: 'compareDays', aRef: `day ${m[1]}`, bRef: `day ${m[2]}` };
    const entity = new RegExp(`^compare\\s+(${CATEGORY_TOKEN}\\s+.+?)\\s+(?:and|with|to)\\s+(.+?)$`, 'i').exec(text);
    if (entity) {
      const first = entity[1].trim();
      let second = entity[2].trim();
      const category = new RegExp(`^(${CATEGORY_TOKEN})\\s+`, 'i').exec(first)?.[1];
      if (category && !new RegExp(`^${CATEGORY_TOKEN}\\b`, 'i').test(second)) second = `${category} ${second}`;
      return { kind: 'compareEntities', a: first, b: second };
    }
  }

  const core = stripReadQuestion(text);

  // ---- Broad everyday read phrasing around terse forms ----
  // "when does Day 2 wrap" / "what is the call for day 2"
  // (Existing rules already handle most; these cover the elliptical tails.)

  // ---- Aggregates / counts ----
  {
    const perDay = /^how many scenes does (.+?) have (?:per|by|for each|each) day$/i.exec(core);
    if (perDay) return { kind: 'groupCount', subject: 'scenes', element: perDay[1].trim(), groupBy: 'day' };
    const countScenesDay = new RegExp(`^how many scenes (?:are )?(?:scheduled )?(?:in|on|for) (${DATE_REF})$|^how many scenes does (${DATE_REF}) have$`, 'i').exec(core);
    if (countScenesDay) return { kind: 'count', subject: 'scenes', filter: { dayRef: countScenesDay[1] || countScenesDay[2] } };
    const countScenesTail = /^how many (?:scenes?)(?:\s+(.*))?$/i.exec(core);
    if (countScenesTail) {
      const tail = (countScenesTail[1] || '').trim();
      if (!tail || /^(?:are there|do we have|total|in (?:the )?project|in total|altogether|on the stripboard|in the schedule)$/i.test(tail)) {
        return { kind: 'count', subject: 'scenes' };
      }
      const filter = parseSceneFilters(tail);
      if (filter) return { kind: 'count', subject: 'scenes', filter };
      return null;
    }
    const countPagesDay = new RegExp(`^how many pages (?:are )?(?:scheduled )?(?:in|on|for) (${DATE_REF})$|^how many pages does (${DATE_REF}) have$`, 'i').exec(core);
    if (countPagesDay) return { kind: 'aggregate', subject: 'scenes', op: 'sum', field: 'pages', filter: { dayRef: countPagesDay[1] || countPagesDay[2] } };
    const countCast = /^how many (cast(?: members?)?|actors?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|custom|crew(?: members?)?|elements?|links?|locations?)(?: (?:are there|do we have|in total|in the project|on the roster|are on the roster))?$/i.exec(core);
    if (countCast) {
      const word = countCast[1].toLowerCase();
      if (/^cast/.test(word) || /^actor/.test(word)) return { kind: 'count', subject: 'cast' };
      if (/^crew/.test(word)) return { kind: 'count', subject: 'crew' };
      if (/^element/.test(word)) return { kind: 'count', subject: 'elements', category: 'element' };
      if (/^link/.test(word)) return { kind: 'count', subject: 'links' };
      if (/^location/.test(word)) return { kind: 'count', subject: 'locations' };
      return { kind: 'count', subject: word };
    }
    const totalAttr = /^(?:what(?:'s| is) the )?(total|sum|average|avg|mean|minimum|min|maximum|max) (pages?|cast(?: count)?|scenes?|hours?|duration) (?:across|for|of|in|on) (.+)$/i.exec(core);
    if (totalAttr) {
      const op = /^(?:average|avg|mean)$/i.test(totalAttr[1]) ? 'avg' : /^(?:minimum|min)$/i.test(totalAttr[1]) ? 'min' : /^(?:maximum|max)$/i.test(totalAttr[1]) ? 'max' : 'sum';
      const field = /page/i.test(totalAttr[2]) ? 'pages' : /cast/i.test(totalAttr[2]) ? 'cast count' : /hour|duration/i.test(totalAttr[2]) ? 'shootTime' : 'scenes';
      const scopeTail = totalAttr[3].trim();
      const dayMatch = new RegExp(`^(?:the\\s+)?(${DATE_REF})$`, 'i').exec(scopeTail);
      if (dayMatch) return { kind: 'aggregate', subject: 'scenes', op: op as any, field, filter: { dayRef: dayMatch[1] } };
      return { kind: 'aggregate', subject: 'scenes', op: op as any, field, filter: parseSceneFilters(scopeTail) || undefined };
    }
    const ordinal = /^(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last|\d{1,3}(?:st|nd|rd|th)?)\s+scene$/i.exec(core);
    if (ordinal) {
      const raw = ordinal[1].toLowerCase();
      const which = ORDINAL_WORDS[raw] ?? Number(raw.replace(/(?:st|nd|rd|th)$/, ''));
      if (typeof which === 'string' || (Number.isInteger(which) && (which as number) > 0)) {
        return { kind: 'ordinal', subject: 'scene', which: which as 'first' | 'last' | number };
      }
    }
    const sceneOrdinal = /^(?:which\s+)?(?:scene\s+is|is\s+the)\s+(first|last|the first|the last)$/i.exec(core);
    if (sceneOrdinal) return { kind: 'ordinal', subject: 'scene', which: /first/i.test(sceneOrdinal[1]) ? 'first' : 'last' };
    const most = /^(?:(?:which|what)\s+)?(scene|day|cast(?: member)?|prop|set|element) has the (most|fewest|least) (pages?|cast(?: count)?|duration|scenes?|shoot days?)$/i.exec(core);
    if (most) {
      const subject = /^scene$/i.test(most[1]) ? 'scenes' : /^day$/i.test(most[1]) ? 'days' : /^(?:cast|prop|set|element)/i.test(most[1]) ? (most[1] as string) : 'scenes';
      const field = /page/i.test(most[3]) ? 'pages' : /cast/i.test(most[3]) ? 'cast count' : /duration/i.test(most[3]) ? 'shootTime' : /scenes/i.test(most[3]) ? 'sceneCount' : 'totalWorkDays';
      return { kind: 'most', subject, field, order: /few|least/i.test(most[2]) ? 'fewest' : 'most' };
    }
  }

  // ---- Day elements (“which props are on Day 2?”) ----
  {
    const m = new RegExp(`^(?:(?:which|what)\\s+)?(${CATEGORY_TOKEN}|elements?)\\s+(?:are\\s+|is\\s+)?(?:used\\s+)?(?:on|for|in)\\s+(${DATE_REF})$`, 'i').exec(core);
    if (m) {
      const cat = /^cast/i.test(m[1]) ? null : m[1];
      if (cat) return { kind: 'dayElements', dateRef: m[2], category: cat };
      return { kind: 'dayAttr', dateRef: m[2], attr: 'cast' };
    }
    const sceneCat = new RegExp(`^(?:(?:which|what)\\s+)?(${CATEGORY_TOKEN})\\s+(?:are\\s+|is\\s+)?(?:used\\s+)?(?:in|on)\\s+scene\\s+#?([A-Za-z0-9.-]+)$`, 'i').exec(core);
    if (sceneCat && !/^cast/i.test(sceneCat[1])) {
      return { kind: 'sceneRecord', number: sceneCat[2], attr: catSceneAttr(sceneCat[1]) };
    }
  }

  // ---- Day summary / attributes ----
  {
    const reversed = new RegExp(`^(call(?:\\s+time)?|scenes?|crew|cast|location|wrap(?:\\s+time)?|hours?|conflicts?|budget)\\s+(?:for\\s+|on\\s+)?(${DATE_REF})$`, 'i').exec(core);
    if (reversed) {
      const attr = attrDay(reversed[1]);
      if (attr) return { kind: 'dayAttr', dateRef: reversed[2], attr };
    }
    const direct = new RegExp(`^(${DATE_REF})(?:'s)?\\s+(call(?:\\s+time)?|scenes?|crew|cast|location|wrap(?:\\s+time)?|hours?|conflicts?|budget|roster)$`, 'i').exec(core);
    if (direct) {
      const attr = attrDay(direct[2]) || (/^roster$/i.test(direct[2]) ? 'roster' : null);
      if (attr) return { kind: 'dayAttr', dateRef: direct[1], attr };
    }
    const whoDay = new RegExp(`^who\\s+(${DATE_REF})$`, 'i').exec(core);
    if (whoDay) return { kind: 'dayAttr', dateRef: whoDay[1], attr: 'roster' };
    const dayOnly = new RegExp(`^(${DATE_REF})$`, 'i').exec(core);
    if (dayOnly) return { kind: 'daySummary', dateRef: dayOnly[1] };
  }

  // ---- Scene record / attributes ----
  {
    const poss = /^scene\s+#?([A-Za-z0-9.-]+)'s\s+(.+)$/i.exec(core);
    if (poss) {
      const attr = attrScene(poss[2]);
      if (attr) return { kind: 'sceneRecord', number: poss[1], attr };
    }
    const ofPhrase = /^(?:the\s+)?(.+?)\s+of\s+scene\s+#?([A-Za-z0-9.-]+)$/i.exec(core);
    if (ofPhrase) {
      const attr = attrScene(ofPhrase[1]);
      if (attr) return { kind: 'sceneRecord', number: ofPhrase[2], attr };
    }
    const m = /^scene\s+#?([A-Za-z0-9.-]+)(?:\s+(location|set|pages?|page\s+count|cast|props?|description|day|date|call(?: time)?|duration|length))?$/i.exec(core);
    if (m) {
      const attr = m[2] ? attrScene(m[2]) : undefined;
      return { kind: 'sceneRecord', number: m[1], ...(attr ? { attr } : {}) };
    }
  }

  // ---- Cast record / attributes ----
  {
    const poss = new RegExp(`^cast\\s+#?(\\d{1,4})'s\\s+(scenes?|days?|rate|performer|call(?:\\s+(?:on\\s+|for\\s+)?(${DATE_REF}))?)$`, 'i').exec(core);
    if (poss) {
      const attr: CastAttr = /^scene/.test(poss[2]) ? 'scenes' : /^day/.test(poss[2]) ? 'days' : /^rate/.test(poss[2]) ? 'rate' : /^performer/.test(poss[2]) ? 'performer' : 'call';
      return { kind: 'castRecord', id: poss[1], attr, ...(attr === 'call' && poss[3] ? { dateRef: poss[3] } : {}) };
    }
    const m = new RegExp(`^cast\\s+#?(\\d{1,4})(?:\\s+(scenes?|days?|rate|performer|call(?:\\s+(?:on\\s+|for\\s+)?(${DATE_REF}))?))?$`, 'i').exec(core);
    if (m) {
      const attrRaw = m[2]?.toLowerCase() || '';
      const attr: CastAttr | undefined = !attrRaw ? undefined
        : /^scene/.test(attrRaw) ? 'scenes'
          : /^day/.test(attrRaw) ? 'days'
            : /^rate/.test(attrRaw) ? 'rate'
              : /^performer/.test(attrRaw) ? 'performer'
                : /^call/.test(attrRaw) ? 'call' : undefined;
      return { kind: 'castRecord', id: m[1], ...(attr ? { attr } : {}), ...(attr === 'call' && m[3] ? { dateRef: m[3] } : {}) };
    }
  }

  // ---- Generic element record (prop 7, props GUN, …) ----
  {
    const m = new RegExp(`^(${CATEGORY_TOKEN})\\s+(.+?)(?:\\s+(scenes?|days?|links?|info))?$`, 'i').exec(core);
    if (m) {
      const rawAttr = m[3]?.toLowerCase() || '';
      const attr = !rawAttr ? undefined
        : /^scene/.test(rawAttr) ? 'scenes'
          : /^day/.test(rawAttr) ? 'days'
            : /^link/.test(rawAttr) ? 'links' : 'info';
      return { kind: 'elementRecord', category: m[1], token: m[2].trim(), ...(attr ? { attr } : {}) };
    }
  }

  // ---- Budget summary ----
  if (/^budget(?:\s+(?:summary|total|overview|status))?$/i.test(core)) return { kind: 'budgetSummary' };
  {
    const m = new RegExp(`^(?:the\\s+)?budget\\s+(?:for|on)\\s+(${DATE_REF})$`, 'i').exec(core);
    if (m) return { kind: 'dayAttr', dateRef: m[1], attr: 'budget' };
  }
  // “location of Day 2” / “call of Day 2”
  {
    const m = new RegExp(`^(?:the\\s+)?(call(?:\\s+time)?|scenes?|crew|cast|location|wrap(?:\\s+time)?|hours?|conflicts?|budget)\\s+of\\s+(${DATE_REF})$`, 'i').exec(core);
    if (m) {
      const attr = attrDay(m[1]);
      if (attr) return { kind: 'dayAttr', dateRef: m[2], attr };
    }
  }
  // “where is scene 1?” / “which day is scene 1 on?” / “when is scene 1?”
  {
    const where = /^scene\s+#?([A-Za-z0-9.-]+)\s+(location|day|date)$/i.exec(core);
    if (where) return { kind: 'sceneRecord', number: where[1], attr: attrScene(where[2]) || undefined };
    const whichDay = /^(?:(?:which\s+)?day|what\s+day|when)\s+is\s+scene\s+#?([A-Za-z0-9.-]+)(?:\s+on)?$/i.exec(core);
    if (whichDay) return { kind: 'sceneRecord', number: whichDay[1], attr: 'day' };
    const whereIs = /^where\s+is\s+scene\s+#?([A-Za-z0-9.-]+)$/i.exec(core);
    if (whereIs) return { kind: 'sceneRecord', number: whereIs[1], attr: 'day' };
  }

  // ---- Department roster ----
  {
    const m = new RegExp(`^(?:the\\s+)?(.+?)\\s+(?:department|dept)(?:\\s+(?:on|for)?\\s*(${DATE_REF}))?$`, 'i').exec(core);
    if (m) return { kind: 'departmentRoster', department: m[1].trim(), ...(m[2] ? { dateRef: m[2] } : {}) };
  }

  // ---- Bare role lookup (e.g. “director”, “camera operator”) ----
  if (!/^(?:what|which|how|when|where|who|tell|show|list|is|are|do|does)\b/i.test(text) && /^[A-Za-z][A-Za-z&/' -]{1,48}$/.test(core)) {
    const words = core.split(/\s+/);
    const excluded = /^(?:budget|scenes?|days?|call|wrap|hours?|conflicts?|location|weather|fringes?|banner|break|wrap|hello|hi|thanks|yes|no|cancel|help|daybreak|hmm+|hm+|um+|uh+|erm+|ok(?:ay)?|sure|fine|alright|nice|cool|great|what|why|how|when|where|who|is|are|do|does|can|could|would|shall|should)$/i;
    if (words.length <= 4 && !excluded.test(core.trim())) {
      const dateMatch = new RegExp(`^(.*?)\\s+(?:on|for)\\s+(${DATE_REF})$`, 'i').exec(core);
      if (dateMatch) {
        const role = dateMatch[1].trim().replace(/^the\s+/i, '');
        if (role && !excluded.test(role)) return { kind: 'roleLookup', role, dateRef: dateMatch[2] };
      }
      return { kind: 'roleLookup', role: core.trim().replace(/^the\s+/i, '') };
    }
  }

  return null;
}
