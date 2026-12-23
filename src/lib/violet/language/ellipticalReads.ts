/** Production shorthand / elliptical read grammar (RM-517–519).
 *
 * Returns typed, read-only VioletReadQuery values only. It can never build an
 * edit request, authorize a workflow or act as a confirmation. */
import type { CastAttr, DayAttr, ReadFilter, SceneAttr, VioletReadQuery } from '../query/types';
import { fieldPhraseForToken } from '../mentions/fieldPhrases';
import { extractSceneTypeWords, type SceneTypeCatalog } from '../sceneTypes';
import { roleMatchKey } from '../crewInfo';

const DATE_REF = '(?:day\\s+\\d{1,3}|(?:the\\s+)?day\\s+(?:after\\s+tomorrow|before\\s+yesterday)|(?:next|last|this)\\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|today|tomorrow|yesterday|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\/-]\\d{1,2})';
const CATEGORY_TOKEN = '(?:cast(?:\\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup(?:\\s*(?:&|and)\\s*hair)?|hair|sfx|vfx|sound|music|stunts?(?:\\s*(?:&|and)\\s*(?:special\\s+)?effects?)?|weapons?(?:\\s*(?:&|and)\\s*armou?ry)?|greenery|background\\s+actors?|extras?|animals?(?:\\s*(?:&|and)\\s*wranglers?)?|wranglers?|art\\s+dept|art\\s+department|custom)';
const CATEGORY_PREFIX_RE = new RegExp(`^(${CATEGORY_TOKEN})\\s+`, 'i');

const DAY_ATTR_TOKEN = '(?:call(?:\\s+time)?|scenes?|crew(?:\\s+members?)?|cast(?:\\s+members?)?|locations?|wrap(?:\\s+time)?|hours?|span|duration|conflicts?|warnings?|budget|roster|pages?|page\\s+count|date)';
const SCENE_ATTR_TOKEN = '(?:int\\s*/?\\s*ext|i\\s*/\\s*e|ie|day\\s*/?\\s*night|d\\s*/\\s*n|dn|scene\\s+type|type|location|set|pages?|page\\s+count|cast(?:\\s+members?)?|props?|description|day|date|call(?:\\s+time)?|duration|length)';

const ORDINAL_WORDS: Record<string, 'first' | 'last' | number> = {
  first: 'first', '1st': 'first', second: 2, '2nd': 2, third: 3, '3rd': 3,
  fourth: 4, '4th': 4, fifth: 5, '5th': 5, sixth: 6, '6th': 6, seventh: 7, '7th': 7,
  eighth: 8, '8th': 8, ninth: 9, '9th': 9, tenth: 10, '10th': 10, last: 'last',
};

function attrDay(word: string): DayAttr | null {
  const w = word.toLowerCase().replace(/[?.!]+$/g, '').replace(/\s+list$/g, '').trim();
  if (/^call(?:\s+time)?$/.test(w)) return 'call';
  if (/^scenes?$/.test(w)) return 'scenes';
  if (/^(?:crew|crew members?)$/.test(w)) return 'crew';
  if (/^cast(?: members?)?$/.test(w)) return 'cast';
  if (/^locations?$/.test(w)) return 'location';
  if (/^wrap(?:\s+time)?$/.test(w)) return 'wrap';
  if (/^hours?$|^span$|^duration$/.test(w)) return 'hours';
  if (/^(?:conflicts?|warnings?)$/.test(w)) return 'conflicts';
  if (/^budget$/.test(w)) return 'budget';
  if (/^roster$/.test(w)) return 'roster';
  if (/^(?:pages?|page\s+count)$/.test(w)) return 'pages';
  if (/^date$/.test(w)) return 'date';
  return null;
}

function attrScene(word: string): SceneAttr | null {
  const w = word.toLowerCase().replace(/[?.!]+$/g, '').trim();
  if (/^(?:int\s*\/?\s*ext|i\s*\/\s*e|ie)$/.test(w)) return 'intExt';
  if (/^(?:day\s*\/?\s*night|d\s*\/\s*n|dn)$/.test(w)) return 'dayNight';
  if (/^(?:scene\s+)?type$/.test(w)) return 'type';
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
  return attrScene(word);
}

function stripReadQuestion(text: string): string {
  let out = text.trim();
  out = out.replace(/^(?:what(?:'s| is| are)\s+(?:the\s+)?|what\s+time\s+(?:is|does)\s+(?:the\s+)?|which(?:'s|\s+is)?\s+(?:the\s+)?|show\s+(?:me\s+)?(?:the\s+)?|list\s+(?:me\s+)?(?:the\s+)?|tell\s+me\s+(?:about\s+)?(?:the\s+)?|give\s+me\s+(?:the\s+)?)/i, '');
  out = out.replace(/^the\s+/i, '');
  return out.replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim();
}

export function parseSceneFilters(textTail: string, sceneTypes?: SceneTypeCatalog): ReadFilter | null {
  const tail = textTail.trim();
  if (!tail) return {};
  const filter: ReadFilter = {};
  let remainder = tail;
  const day = new RegExp(`\\b(?:on|for|in)\\s+(${DATE_REF})\\b`, 'i').exec(remainder);
  if (day) {
    filter.dayRef = day[1];
    remainder = `${remainder.slice(0, day.index)} ${remainder.slice(day.index + day[0].length)}`;
  }
  if (/\b(?:unplaced|unscheduled|boneyard|not on the stripboard)\b/i.test(remainder)) {
    filter.unplaced = true;
    remainder = remainder.replace(/\b(?:unplaced|unscheduled|boneyard|not on the stripboard)\b/gi, ' ');
  }
  if (/\b(?:scheduled|on the stripboard)\b/i.test(remainder)) {
    filter.scheduled = true;
    remainder = remainder.replace(/\b(?:scheduled|on the stripboard)\b/gi, ' ');
  }
  const types = extractSceneTypeWords(remainder, sceneTypes);
  if (types.intExt) filter.intExt = types.intExt;
  if (types.dayNight) filter.dayNight = types.dayNight;
  remainder = types.remainder;
  if (/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?location\b/i.test(remainder)) {
    filter.missingLocation = true;
    remainder = remainder.replace(/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?location\b/gi, ' ');
  }
  if (/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?set\b/i.test(remainder)) {
    filter.missingSet = true;
    remainder = remainder.replace(/\b(?:no|without|missing|lacking)\s+(?:a\s+|any\s+)?set\b/gi, ' ');
  }
  const exclusion = new RegExp(`\\b(?:without|excluding|exclude|not|but not)\\s+((?:${CATEGORY_TOKEN})\\s+[A-Za-z0-9.'" -]+?)(?=\\s+(?:and|or|with|without|on|in|for|have|has|no|missing|not)\\b|$)`, 'i').exec(remainder);
  if (exclusion) {
    filter.excludeElement = exclusion[1].trim();
    remainder = remainder.replace(exclusion[0], ' ');
  }
  const inclusion = new RegExp(`\\b(?:with|featuring|including|have|has|that have)\\s+((?:${CATEGORY_TOKEN})\\s+[A-Za-z0-9.'" -]+?)(?=\\s+(?:and|or|without|with|on|in|for|have|has|no|missing|not)\\b|$)`, 'i').exec(remainder);
  if (inclusion) {
    filter.element = inclusion[1].trim();
    remainder = remainder.replace(inclusion[0], ' ');
  }
  const andMissing = /\b(?:and|but)\s+(?:no|without|missing)\s+(location|set)\b/i.exec(tail);
  if (andMissing) {
    if (andMissing[1].toLowerCase() === 'location') filter.missingLocation = true;
    else filter.missingSet = true;
  }
  const cleanRemainder = remainder.replace(/\b(?:and|or|that|which|are|is|have|has|with|on|in|for|the|a|an)\b/gi, '').trim();
  if (cleanRemainder) return null;
  return filter;
}

function expandSubjectToken(full: string, namespace: string, lead: string, id: string, key: string | undefined): string {
  if (!key) return `${lead} ${id}`;
  const phrase = fieldPhraseForToken(namespace, key);
  if (!phrase) return full;
  return `${lead} ${id} ${phrase}`;
}

const ELEMENT_CATEGORY_PHRASES: Record<string, { phrase: string; namespace: string; lead: string }> = {
  cast: { phrase: 'cast', namespace: 'cast', lead: 'cast' },
  props: { phrase: 'prop', namespace: 'prop', lead: 'prop' },
  set: { phrase: 'set', namespace: 'set', lead: 'set' },
  vehicles: { phrase: 'vehicles', namespace: 'element', lead: 'vehicles' },
  wardrobe: { phrase: 'wardrobe', namespace: 'element', lead: 'wardrobe' },
  makeup: { phrase: 'makeup', namespace: 'element', lead: 'makeup' },
  sfx: { phrase: 'sfx', namespace: 'element', lead: 'sfx' },
  vfx: { phrase: 'vfx', namespace: 'element', lead: 'vfx' },
  sound: { phrase: 'sound', namespace: 'element', lead: 'sound' },
  music: { phrase: 'music', namespace: 'element', lead: 'music' },
  stunts: { phrase: 'stunts', namespace: 'element', lead: 'stunts' },
  weapons: { phrase: 'weapons', namespace: 'element', lead: 'weapons' },
  greenery: { phrase: 'greenery', namespace: 'element', lead: 'greenery' },
  artDept: { phrase: 'art dept', namespace: 'element', lead: 'art dept' },
  backgroundActors: { phrase: 'background actors', namespace: 'element', lead: 'background actors' },
  animalsAndWranglers: { phrase: 'animals & wranglers', namespace: 'element', lead: 'animals & wranglers' },
};

/** Expand typed mention tokens to their plain-text read equivalents. Read-only. */
function expandMentionTokens(raw: string): string {
  return raw
    .replace(/@day:(\d{1,3})(?:\.([A-Za-z][A-Za-z0-9_]*))?/gi,
      (full, id, key) => expandSubjectToken(full, 'day', 'day', id, key))
    .replace(/@scene:([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, id, key) => expandSubjectToken(full, 'scene', 'scene', id, key))
    .replace(/@cast:([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, id, key) => expandSubjectToken(full, 'cast', 'cast', id, key))
    .replace(/@prop:([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, id, key) => expandSubjectToken(full, 'prop', 'prop', id, key))
    .replace(/@set:([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, id, key) => expandSubjectToken(full, 'set', 'set', id, key))
    .replace(/@element:([A-Za-z0-9_-]+):([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, category, id, key) => {
        const known = ELEMENT_CATEGORY_PHRASES[category] || ELEMENT_CATEGORY_PHRASES[
          Object.keys(ELEMENT_CATEGORY_PHRASES).find(item => item.toLowerCase() === category.toLowerCase()) || ''
        ];
        if (known) return expandSubjectToken(full, known.namespace, known.lead, id, key);
        return expandSubjectToken(full, 'element', category, id, key);
      })
    .replace(/@element:([^\s,]+?)(?:\.([A-Za-z][A-Za-z0-9_]*))?(?=$|[\s?!,)])/gi,
      (full, id, key) => expandSubjectToken(full, 'element', 'element', id, key))
    .replace(/@crew:(.+?)(?=$|,\s*@)/gi, 'crew $1')
    .replace(/@location:(.+?)(?=$|,\s*@)/gi, 'location $1')
    .replace(/@line:(.+?)(?=$|,\s*@)/gi, 'budget line $1')
    .replace(/@account:(.+?)(?=$|,\s*@)/gi, 'budget account $1')
    .replace(/@global:([A-Za-z_][A-Za-z0-9_]*)/gi, 'budget global $1')
    .replace(/@field:([A-Za-z]+[.:][^\s,]+)/gi, 'field $1')
    .replace(/@role:([^,]+?)(?=\s+(?:on|for)\b|$)/gi, '$1')
    .replace(/@dept:([^,]+?)(?=\s+(?:on|for)\b|$)/gi, '$1 dept');
}

export interface EllipticalReadOptions {
  /** Known role labels/keys for bare-role shorthand validation. */
  roles?: string[];
  /** Project custom category labels/keys for bare category reads. */
  categories?: string[];
  /** Project custom category definitions for category-qualified mentions. */
  customCategories?: { key: string; label: string }[];
  /** Live Colors-tab scene-type options (intExt/dayNight) for filters/counts. */
  sceneTypes?: SceneTypeCatalog;
}

const BUILTIN_CATEGORY_WORDS: Record<string, string> = {
  cast: 'cast', casts: 'cast', actor: 'cast', actors: 'cast',
  prop: 'props', props: 'props',
  set: 'set', sets: 'set',
  vehicle: 'vehicles', vehicles: 'vehicles',
  wardrobe: 'wardrobe',
  makeup: 'makeup', hair: 'makeup', 'makeup & hair': 'makeup', 'makeup and hair': 'makeup',
  sfx: 'sfx', vfx: 'vfx', sound: 'sound',
  music: 'music', playback: 'music', 'music / playback': 'music', 'music/playback': 'music',
  stunt: 'stunts', stunts: 'stunts',
  weapon: 'weapons', weapons: 'weapons', armoury: 'weapons', armory: 'weapons', 'weapons / armoury': 'weapons',
  greenery: 'greenery',
  'art dept': 'artDept', 'art department': 'artDept',
  'background actors': 'backgroundActors', extras: 'backgroundActors', extra: 'backgroundActors',
  animal: 'animalsAndWranglers', animals: 'animalsAndWranglers', wrangler: 'animalsAndWranglers', wranglers: 'animalsAndWranglers',
  'animals & wranglers': 'animalsAndWranglers', 'animals and wranglers': 'animalsAndWranglers',
};

function bareCategoryAt(core: string, options: EllipticalReadOptions): string | null {
  const cleaned = core.trim().toLowerCase().replace(/^the\s+/, '');
  if (BUILTIN_CATEGORY_WORDS[cleaned]) return BUILTIN_CATEGORY_WORDS[cleaned];
  if (options.categories) {
    const normalized = cleaned.replace(/\s+/g, ' ');
    const match = options.categories.find(label => label.trim().toLowerCase().replace(/\s+/g, ' ') === normalized);
    if (match) return match;
  }
  return null;
}

const COMMON_ROLE_WORDS = new Set([
  'director', 'producer', 'gaffer', 'cameraoperator', 'dop', 'cinematographer',
  'firstad', '1stad', 'productionmanager', 'locationmanager', 'scriptsupervisor',
  'costumedesigner', 'makeupartist', 'soundmixer', 'editor', 'productiondesigner',
]);

function compactWord(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function knownRoleName(name: string, options: EllipticalReadOptions): boolean {
  if (options.roles && options.roles.length) {
    const wanted = roleMatchKey(name);
    return !!wanted && options.roles.some(role => roleMatchKey(role) === wanted);
  }
  return COMMON_ROLE_WORDS.has(compactWord(name));
}

function fieldHint(word: string): string {
  if (/page/i.test(word)) return 'pages';
  if (/cast/i.test(word)) return 'cast count';
  if (/hour|duration/i.test(word)) return 'shootTime';
  return 'scenes';
}

function aggregateScope(scopeTail: string, sceneTypes?: SceneTypeCatalog): { subject: string; filter?: ReadFilter } | 'ambiguous' | 'reject' {
  const tail = scopeTail.trim().replace(/[?!.]+$/g, '');
  if (!tail) return 'reject';
  const dayOnly = new RegExp(`^(?:the\\s+)?(${DATE_REF})$`, 'i').exec(tail);
  if (dayOnly) return { subject: 'scenes', filter: { dayRef: dayOnly[1] } };
  if (/^(?:the\s+)?(?:all\s+)?(?:shoot\s+)?days?$/i.test(tail)) return { subject: 'days' };
  if (/^(?:the\s+)?(?:all\s+)?(?:scenes?|stripboard|schedule|project|everything)$/i.test(tail)) return { subject: 'scenes' };
  if (/^(?:the\s+)?crew$/i.test(tail)) return { subject: 'crew' };
  if (/^(?:the\s+)?cast$/i.test(tail)) return 'ambiguous';
  const sceneTail = /^(?:the\s+)?(?:scenes?|stripboard|schedule)\s+(.+)$/i.exec(tail);
  if (sceneTail) {
    const filter = parseSceneFilters(sceneTail[1], sceneTypes);
    if (filter && Object.keys(filter).length > 0) return { subject: 'scenes', filter };
    return 'reject';
  }
  const trailingScenes = /^(.+?)\s+scenes?$/i.exec(tail);
  if (trailingScenes) {
    const filter = parseSceneFilters(trailingScenes[1], sceneTypes);
    if (filter && Object.keys(filter).length > 0) return { subject: 'scenes', filter };
  }
  const elementPhrase = new RegExp(`^(${CATEGORY_TOKEN})\\s+(.+)$`, 'i').exec(tail);
  if (elementPhrase) {
    return { subject: 'scenes', filter: { element: `${elementPhrase[1]} ${elementPhrase[2]}`.trim() } };
  }
  const filter = parseSceneFilters(tail, sceneTypes);
  if (filter && Object.keys(filter).length > 0) return { subject: 'scenes', filter };
  return 'reject';
}

export function interpretEllipticalRead(input: string, options: EllipticalReadOptions = {}): VioletReadQuery | null {
  const text = expandMentionTokens(input).trim().replace(/\s+/g, ' ');
  if (!text) return null;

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
  if (new RegExp(`^(?:${CATEGORY_TOKEN})\\s+#?[A-Za-z0-9.-]+\\s+.*(?:[£$€¥]|\\b(?:USD|GBP|EUR|JPY|CAD|AUD|CHF|ZAR)\\b)`, 'i').test(text)) {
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
      const category = CATEGORY_PREFIX_RE.exec(first)?.[1];
      if (category && !new RegExp(`^${CATEGORY_TOKEN}\\b`, 'i').test(second)) second = `${category} ${second}`;
      return { kind: 'compareEntities', a: first, b: second };
    }
  }

  const core = stripReadQuestion(text);

  // ---- First / last day for an element (“first day for cast 1”) ----
  {
    const m = /^(?:the\s+)?(first|1st|last)\s+(?:shoot\s+)?day\s+(?:for|of)\s+(.+)$/i.exec(core);
    if (m) {
      return { kind: 'elementDayOrdinal', element: m[2].trim(), which: m[1].toLowerCase() === 'last' ? 'last' : 'first' };
    }
  }

  // ---- Nth working day for a cast member (“CARLY’s 3rd working day”) ----
  {
    const ORD = '(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last|\\d{1,2}(?:st|nd|rd|th)?)';
    const ordValue = (raw: string): 'first' | 'last' | number | null => {
      const key = raw.toLowerCase();
      const value = ORDINAL_WORDS[key] ?? Number(key.replace(/(?:st|nd|rd|th)$/, ''));
      if (value === 'first' || value === 'last') return value;
      return Number.isInteger(value) && value > 0 ? value : null;
    };
    const possessive = new RegExp(`^(?:(?:what|which)\\s+day\\s+is\\s+|day\\s+is\\s+)?(.+?)['’]s\\s+${ORD}\\s+(?:working|work|shoot)\\s+day$`, 'i').exec(core);
    if (possessive) {
      const which = ordValue(possessive[2]);
      if (which != null) return { kind: 'elementDayOrdinal', element: possessive[1].trim(), which };
    }
    const ordinalOf = new RegExp(`^(?:the\\s+)?${ORD}\\s+(?:working|work|shoot)\\s+day\\s+(?:for|of)\\s+(.+)$`, 'i').exec(core);
    if (ordinalOf) {
      const which = ordValue(ordinalOf[1]);
      if (which != null) return { kind: 'elementDayOrdinal', element: ordinalOf[2].trim(), which };
    }
    // Other elements: “day 2 of prop 7” = prop 7’s 2nd working day (cast keeps the call/day form).
    const dayOfElement = new RegExp(`^(${DATE_REF})\\s+(?:for|of)\\s+((?:${CATEGORY_TOKEN})\\s+.+)$`, 'i').exec(core);
    if (dayOfElement) {
      const dayNum = /^day\s+(\d{1,3})$/i.exec(dayOfElement[1]);
      if (dayNum && !/^cast\b/i.test(dayOfElement[2].trim())) {
        return { kind: 'elementDayOrdinal', element: dayOfElement[2].trim(), which: Number(dayNum[1]) };
      }
    }
  }

  // ---- Aggregates / counts ----
  {
    const perDay = /^how many scenes does (.+?) have (?:per|by|for each|each) day$/i.exec(core);
    if (perDay) return { kind: 'groupCount', subject: 'scenes', element: perDay[1].trim(), groupBy: 'day' };

    const countScenesDay = new RegExp(`^how many scenes (?:are )?(?:scheduled )?(?:in|on|for) (${DATE_REF})$|^how many scenes does (${DATE_REF}) have$`, 'i').exec(core);
    if (countScenesDay) return { kind: 'count', subject: 'scenes', filter: { dayRef: countScenesDay[1] || countScenesDay[2] } };

    const countScenesElementDay = new RegExp(`^how many scenes (?:does|do) (.+?) have(?:\\s+(?:on|in|for)\\s+(${DATE_REF}))?$`, 'i').exec(core);
    if (countScenesElementDay) {
      return {
        kind: 'count', subject: 'scenes',
        filter: { element: countScenesElementDay[1].trim(), ...(countScenesElementDay[2] ? { dayRef: countScenesElementDay[2] } : {}) },
      };
    }

    const countTypedScenes = /^how many\s+(.+?)\s+scenes?(?:\s+(.*))?$/i.exec(core);
    if (countTypedScenes) {
      const filter = parseSceneFilters([countTypedScenes[1].trim(), (countTypedScenes[2] || '').trim()].filter(Boolean).join(' '), options.sceneTypes);
      if (filter && (filter.intExt || filter.dayNight)) return { kind: 'count', subject: 'scenes', filter };
    }

    const countScenesTail = /^how many (?:scenes?)(?:\s+(.*))?$/i.exec(core);
    if (countScenesTail) {
      const rawTail = (countScenesTail[1] || '').trim();
      if (!rawTail || /^(?:are there|do we have|total|in (?:the )?project|in total|altogether|on the stripboard|in the schedule)$/i.test(rawTail)) {
        return { kind: 'count', subject: 'scenes' };
      }
      const tail = rawTail.replace(/\b(?:are there|do we have|in total|altogether|in (?:the )?project)\b/gi, '').replace(/\s+/g, ' ').trim();
      if (!tail) return { kind: 'count', subject: 'scenes' };
      const filter = parseSceneFilters(tail, options.sceneTypes);
      if (filter) return { kind: 'count', subject: 'scenes', filter };
      return null;
    }

    const countPagesDay = new RegExp(`^how many pages (?:are )?(?:scheduled )?(?:in|on|for) (${DATE_REF})$|^how many pages does (${DATE_REF}) have$`, 'i').exec(core);
    if (countPagesDay) return { kind: 'aggregate', subject: 'scenes', op: 'sum', field: 'pages', filter: { dayRef: countPagesDay[1] || countPagesDay[2] } };

    if (/^how many (?:shoot\s+|production\s+)?days?(?: (?:are there|do we have|in total|in the project|in the schedule|on the calendar))?$/i.test(core)) {
      return { kind: 'count', subject: 'days' };
    }

    const countElementsDay = new RegExp(`^how many (${CATEGORY_TOKEN}|elements?) (?:are |is )?(?:(?:scheduled|used) )?(?:on|for|in) (${DATE_REF})$`, 'i').exec(core);
    if (countElementsDay) {
      if (/^cast/i.test(countElementsDay[1])) return { kind: 'count', subject: 'cast', filter: { dayRef: countElementsDay[2] } };
      return { kind: 'count', subject: countElementsDay[1], filter: { dayRef: countElementsDay[2] } };
    }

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
      const field = fieldHint(totalAttr[2]);
      const scope = aggregateScope(totalAttr[3], options.sceneTypes);
      if (scope === 'reject' || scope === 'ambiguous') {
        return { kind: 'clarify', message: `I can’t compute that ${totalAttr[1].toLowerCase()} ${totalAttr[2].toLowerCase()} across “${totalAttr[3].trim()}”. Name a shoot day, scenes filter, or existing element (for example “total pages on Day 1”). Nothing was changed.` };
      }
      return { kind: 'aggregate', subject: scope.subject, op: op as any, field, ...(scope.filter ? { filter: scope.filter } : {}) };
    }

    const ordinalElement = new RegExp(`^(?:the\\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last|\\d{1,3}(?:st|nd|rd|th)?)\\s+scene\\s+(?:for|of|with|featuring|including)\\s+((?:${CATEGORY_TOKEN})\\s+.+)$`, 'i').exec(core);
    if (ordinalElement) {
      const raw = ordinalElement[1].toLowerCase();
      const which = ORDINAL_WORDS[raw] ?? Number(raw.replace(/(?:st|nd|rd|th)$/, ''));
      if (typeof which === 'string' || (Number.isInteger(which) && (which as number) > 0)) {
        return {
          kind: 'ordinal', subject: 'scene', which: which as 'first' | 'last' | number,
          filter: { element: ordinalElement[2].trim() },
        };
      }
    }
    const ordinal = new RegExp(`^(?:the\\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last|\\d{1,3}(?:st|nd|rd|th)?)\\s+scene(?:\\s+(?:on|for|in)\\s+(${DATE_REF}))?$`, 'i').exec(core);
    if (ordinal) {
      const raw = ordinal[1].toLowerCase();
      const which = ORDINAL_WORDS[raw] ?? Number(raw.replace(/(?:st|nd|rd|th)$/, ''));
      if (typeof which === 'string' || (Number.isInteger(which) && (which as number) > 0)) {
        return {
          kind: 'ordinal', subject: 'scene', which: which as 'first' | 'last' | number,
          ...(ordinal[2] ? { filter: { dayRef: ordinal[2] } } : {}),
        };
      }
    }
    const sceneOrdinal = /^(?:which\s+)?(?:scene\s+is|is\s+the)\s+(?:the\s+)?(first|last|second|2nd|third|3rd|1st)$/i.exec(core);
    if (sceneOrdinal) {
      const raw = sceneOrdinal[1].toLowerCase();
      const which = raw === 'first' || raw === '1st' ? 'first' : raw === 'last' ? 'last' : ORDINAL_WORDS[raw];
      if (which) return { kind: 'ordinal', subject: 'scene', which: which as 'first' | 'last' | number };
    }

    const most = /^(?:(?:which|what)\s+)?(scenes?|days?|cast(?:\s+members?)?|props?|sets?|elements?)\s+(?:has|have|is|are)?\s*(?:the\s+)?(most|fewest|least)\s+(pages?|cast(?:\s+count)?|duration|scenes?|shoot\s*days?|hours?)$/i.exec(core);
    if (most) {
      const word = most[1].toLowerCase();
      const subject = /^scene/.test(word) ? 'scenes'
        : /^day/.test(word) ? 'days'
          : /^cast/.test(word) ? 'cast'
            : /^prop/.test(word) ? 'props'
              : /^set/.test(word) ? 'set' : 'element';
      const metric = most[3].toLowerCase();
      const field = /page/.test(metric) ? 'pages'
        : /cast/.test(metric) ? 'cast count'
          : /duration|hour/.test(metric) ? 'duration'
            : /shoot\s*day/.test(metric) ? 'shoot days' : 'scenes';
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
      const attr = catSceneAttr(sceneCat[1]);
      if (attr) return { kind: 'sceneRecord', number: sceneCat[2], attr };
      return null;
    }
  }

  // ---- Day summary / attributes ----
  {
    const reversed = new RegExp(`^(?:the\\s+)?(${DAY_ATTR_TOKEN})(?:\\s+list)?\\s+(?:for\\s+|on\\s+|of\\s+)?(${DATE_REF})$`, 'i').exec(core);
    if (reversed) {
      const attr = attrDay(reversed[1]);
      if (attr) return { kind: 'dayAttr', dateRef: reversed[2], attr };
    }
    const direct = new RegExp(`^(${DATE_REF})(?:'s)?\\s+(${DAY_ATTR_TOKEN})(?:\\s+list)?$`, 'i').exec(core);
    if (direct) {
      const attr = attrDay(direct[2]);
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
    const ofPhrase = new RegExp(`^(?:the\\s+)?(${SCENE_ATTR_TOKEN})\\s+of\\s+scene\\s+#?([A-Za-z0-9.-]+)$`, 'i').exec(core);
    if (ofPhrase) {
      const attr = attrScene(ofPhrase[1]);
      if (attr) return { kind: 'sceneRecord', number: ofPhrase[2], attr };
    }
    const m = new RegExp(`^scene\\s+#?([A-Za-z0-9.-]+)(?:\\s+(${SCENE_ATTR_TOKEN}))?$`, 'i').exec(core);
    if (m) {
      const attr = m[2] ? attrScene(m[2]) : undefined;
      return { kind: 'sceneRecord', number: m[1], ...(attr ? { attr } : {}) };
    }
  }

  // ---- Cast record / attributes ----
  {
    const dayForCast = new RegExp(`^(${DATE_REF})\\s+(?:(?:for|of)\\s+)?cast\\s+#?(.+)$`, 'i').exec(core);
    if (dayForCast) return { kind: 'castRecord', id: dayForCast[2].trim(), attr: 'call', dateRef: dayForCast[1] };
    const dayForNamed = new RegExp(`^(${DATE_REF})\\s+(?:for|of)\\s+(?!(?:the|a|an|week|shoot|schedule|production|calendar|budget|month|year)\\b)([A-Za-z][A-Za-z .'-]*)$`, 'i').exec(core);
    if (dayForNamed) return { kind: 'castRecord', id: dayForNamed[2].trim(), attr: 'call', dateRef: dayForNamed[1] };
    const castOnDay = new RegExp(`^cast\\s+#?(.+?)\\s+(?:working\\s+)?(?:on|for)\\s+(${DATE_REF})$`, 'i').exec(core);
    if (castOnDay) return { kind: 'castRecord', id: castOnDay[1].trim(), attr: 'call', dateRef: castOnDay[2] };
    const castIdOnDay = new RegExp(`^cast\\s+#?(\\d{1,4})\\s+(${DATE_REF})$`, 'i').exec(core);
    if (castIdOnDay) return { kind: 'castRecord', id: castIdOnDay[1], attr: 'call', dateRef: castIdOnDay[2] };
    const isCastWorking = new RegExp(`^is\\s+cast\\s+#?(.+?)\\s+working\\s+(?:on\\s+)?(${DATE_REF})$`, 'i').exec(core);
    if (isCastWorking) return { kind: 'castRecord', id: isCastWorking[1].trim(), attr: 'call', dateRef: isCastWorking[2] };
    const castOf = new RegExp(`^(?:the\\s+)?(scenes?|days?|rate|performer|call(?:\\s+(?:on\\s+|for\\s+)?(${DATE_REF}))?)\\s+of\\s+cast\\s+#?(\\d{1,4})$`, 'i').exec(core);
    if (castOf) {
      const attr: CastAttr = /^scene/.test(castOf[1]) ? 'scenes' : /^day/.test(castOf[1]) ? 'days' : /^rate/.test(castOf[1]) ? 'rate' : /^performer/.test(castOf[1]) ? 'performer' : 'call';
      return { kind: 'castRecord', id: castOf[3], attr, ...(attr === 'call' && castOf[2] ? { dateRef: castOf[2] } : {}) };
    }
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
    const elementOf = /^(?:the\s+)?(scenes?|days?|links?|info)\s+of\s+(.+)$/i.exec(core);
    if (elementOf && CATEGORY_PREFIX_RE.test(elementOf[2])) {
      const attrRaw = elementOf[1].toLowerCase();
      const attr = /^scene/.test(attrRaw) ? 'scenes' : /^day/.test(attrRaw) ? 'days' : /^link/.test(attrRaw) ? 'links' : 'info';
      return { kind: 'elementRecord', category: CATEGORY_PREFIX_RE.exec(elementOf[2])![1], token: elementOf[2].replace(CATEGORY_PREFIX_RE, '').trim(), attr };
    }
  }

  // ---- Generic element record (prop 7, props GUN, …) ----
  if (!/\b(?:most|fewest|least)\b/i.test(core)) {
    const customList = (options.customCategories || []).filter(item => item.key && item.label);
    if (customList.length) {
      const alternatives = [...customList]
        .flatMap(item => [item.label, item.key])
        .filter(Boolean)
        .sort((a, b) => b.length - a.length)
        .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const customMatch = new RegExp(`^(${alternatives.join('|')})\\s+(.+?)(?:\\s+(scenes?|days?|links?|info))?$`, 'i').exec(core);
      if (customMatch) {
        const found = customList.find(item =>
          item.label.toLowerCase() === customMatch[1].toLowerCase()
          || item.key.toLowerCase() === customMatch[1].toLowerCase());
        if (found) {
          const rawAttr = customMatch[3]?.toLowerCase() || '';
          const attr = !rawAttr ? undefined : /^scene/.test(rawAttr) ? 'scenes' : /^day/.test(rawAttr) ? 'days' : /^link/.test(rawAttr) ? 'links' : 'info';
          return { kind: 'elementRecord', category: found.key, token: customMatch[2].trim(), ...(attr ? { attr } : {}) };
        }
      }
    }
    const named = /^elements?\s+(.+?)(?:\s+(scenes?|days?|links?|info))?$/i.exec(core);
    if (named) {
      const rawAttr = named[2]?.toLowerCase() || '';
      const attr = !rawAttr ? undefined : /^scene/.test(rawAttr) ? 'scenes' : /^day/.test(rawAttr) ? 'days' : /^link/.test(rawAttr) ? 'links' : 'info';
      return { kind: 'elementRecord', category: 'element', token: named[1].trim(), ...(attr ? { attr } : {}) };
    }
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

  // ---- Budget summary / day budget ----
  if (/^budget(?:\s+(?:summary|total|overview|status))?$/i.test(core)) return { kind: 'budgetSummary' };
  {
    const m = new RegExp(`^(?:the\\s+)?budget\\s+(?:for|on)\\s+(${DATE_REF})$`, 'i').exec(core);
    if (m) return { kind: 'dayAttr', dateRef: m[1], attr: 'budget' };
  }
  {
    const m = new RegExp(`^(?:the\\s+)?(${DAY_ATTR_TOKEN})\\s+of\\s+(${DATE_REF})$`, 'i').exec(core);
    if (m) {
      const attr = attrDay(m[1]);
      if (attr) return { kind: 'dayAttr', dateRef: m[2], attr };
    }
  }

  // ---- Where is scene N? / which day is scene N on? ----
  {
    const where = /^scene\s+#?([A-Za-z0-9.-]+)\s+(location|day|date)$/i.exec(core);
    if (where) return { kind: 'sceneRecord', number: where[1], attr: attrScene(where[2]) || undefined };
    const whichDay = /^(?:(?:which\s+)?day|what\s+day|when)\s+is\s+scene\s+#?([A-Za-z0-9.-]+)(?:\s+on)?$/i.exec(core);
    if (whichDay) return { kind: 'sceneRecord', number: whichDay[1], attr: 'day' };
    const whereIs = /^where(?:'s|\s+is)\s+scene\s+#?([A-Za-z0-9.-]+)$/i.exec(core);
    if (whereIs) return { kind: 'sceneRecord', number: whereIs[1], attr: 'day' };
  }

  // ---- Department roster ----
  {
    const m = new RegExp(`^(?:the\\s+)?(.+?)\\s+(?:department|dept)(?:\\s+(?:on|for)?\\s*(${DATE_REF}))?$`, 'i').exec(core);
    if (m) return { kind: 'departmentRoster', department: m[1].trim(), ...(m[2] ? { dateRef: m[2] } : {}) };
  }

  // ---- Budget/crew/location/field record reads (typed mentions) ----
  {
    const line = /^budget\s+line\s+(.+)$/i.exec(core);
    if (line) return { kind: 'budgetLineRecord', token: line[1].trim() };
    const account = /^budget\s+account\s+(.+)$/i.exec(core);
    if (account) return { kind: 'budgetAccountRecord', token: account[1].trim() };
    const global = /^budget\s+global\s+([A-Za-z_][A-Za-z0-9_]*)$/i.exec(core);
    if (global) return { kind: 'budgetGlobalRecord', symbol: global[1] };
  }
  {
    const location = /^location\s+(.+)$/i.exec(core);
    if (location) return { kind: 'locationRecord', token: location[1].trim() };
    const crew = /^crew\s+(?:member\s+)?(.+)$/i.exec(core);
    if (crew) return { kind: 'crewRecord', token: crew[1].trim() };
    const field = /^field\s+([A-Za-z]+[.:][^\s]+)$/i.exec(core);
    if (field) return { kind: 'fieldRecord', scopedId: field[1].replace('.', ':') };
  }

  // ---- Bare category summary (custom categories use their configured label/icon) ----
  {
    const category = bareCategoryAt(core, options);
    if (category) return { kind: 'categorySummary', category };
  }

  // ---- Bare role lookup (known roles only; optional date suffix) ----
  if (!/^(?:what|which|how|when|where|who|tell|show|list|is|are|do|does)\b/i.test(text)) {
    const dateMatch = new RegExp(`^(.*?)\\s+(?:on|for)\\s+(${DATE_REF})$`, 'i').exec(core);
    const rawRole = (dateMatch ? dateMatch[1] : core).trim().replace(/^the\s+/i, '');
    if (rawRole && knownRoleName(rawRole, options)) {
      const dateRef = dateMatch?.[2];
      return { kind: 'roleLookup', role: rawRole, ...(dateRef ? { dateRef } : {}) };
    }
  }

  return null;
}
