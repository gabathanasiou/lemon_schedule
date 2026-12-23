import type { Interpretation, VioletIntent } from './types';
import {
  VIOLET_MAX_INPUT, expandContractions, expandReadNumbers, normalizeVioletInput, readerText, stripDirectAddress,
} from './language/normalize';
import { looksLikeWriteRequest, parseConversationControl, type ControlKind } from './language/controls';
import { detectSocial } from './language/social';
import { interpretEllipticalRead, parseSceneFilters } from './language/ellipticalReads';
import { sceneTypeCatalog, type SceneTypeCatalog } from './sceneTypes';
import { resolveCategoryWord } from './references';
import type { Project } from '../../types';
import { LINK_QTY_SYMBOL, SYSTEM_GLOBAL_KEYS } from '../budget/formula';
import { DEFAULT_CREW_ROLES } from '../crewCatalog';

export { VIOLET_MAX_INPUT, normalizeVioletInput, stripDirectAddress };

/**
 * Authored date phrases only. Restricting the slot stops “move scene 12 to
 * Friday and email everyone” from becoming a valid edit with a weird date.
 */
const DATE_PATTERN = '(?:\\d{4}-\\d{2}-\\d{2}|today|tomorrow|yesterday|(?:the\\s+)?day\\s+(?:after\\s+tomorrow|before\\s+yesterday)|(?:next|last|this)\\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)|day\\s+\\d{1,3}|(?:that|this|the selected) day|\\d{1,2}[\\/-]\\d{1,2})';
const TIME_PATTERN = '(?:noon|midnight|(?:half|quarter)\\s+(?:past|to)\\s+\\d{1,2}(?:\\s*(?:a\\.?m\\.?|p\\.?m\\.?))?|\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?(?:\\s+in\\s+the\\s+(?:morning|afternoon|evening)|\\s+at\\s+night)?)';
const CATEGORY_WORD_PATTERN = '(?:cast|props?|sets?|vehicles?|wardrobe|makeup(?:\\s*(?:&|and)\\s*hair)?|hair|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\\s+dept|art\\s+department|background\\s+actors?|extras?|animals?|wranglers?|custom)';

/** Standard-time sums such as “1.5 hours plus 30 minutes”. */
export const TIME_CALC_RE = /^\s*[+-]?\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b(?:\s*(?:plus|minus|\+|-)\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b)*\s*$/i;

/** Mixed production rate such as “3 days at 8 hours × £45/hour”. */
export const RATE_CALC_RE = /^\s*(\d[\d,]*(?:\.\d+)?)\s+([A-Za-z]+)\s+at\s+(\d[\d,]*(?:\.\d+)?)\s+([A-Za-z]+)\s*[×x*✕]\s*(?:([£$€¥])\s*)?(\d[\d,]*(?:\.\d+)?)\s*([A-Za-z]{3})?\s*\/\s*([A-Za-z]+)\s*$/i;

function isDateLike(text: string): boolean {
  return /\b\d{4}-\d{1,2}-\d{1,2}\b/.test(text)
    || /^\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?$/.test(text);
}

/**
 * True only for a fully arithmetic phrase, an explicit percent/time form or a
 * supported function call. Ordinary sentences containing dates (2026-12-21,
 * 12/21) or prose are never treated as calculations.
 */
export function looksLikeCalculation(text: string): boolean {
  let t = text.trim().replace(/^=\s*/, '');
  if (!t) return false;
  if (TIME_CALC_RE.test(t) || RATE_CALC_RE.test(t)) return true;
  t = t
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\btimes\b/gi, '*')
    .replace(/\b(?:divided\s+by|over)\b/gi, '/');
  if (isDateLike(t)) return false;
  if (/^(?:round|min|max|abs|ceil|clamp|hours|convert)\s*\(/i.test(t)) return true;
  if (!/\d/.test(t)) return false;
  const stripped = t.replace(/[£$€¥]/g, '').trim();
  if (isDateLike(stripped)) return false;
  const candidate = stripped
    .replace(/\b(?:with|plus)\b/gi, ' ')
    .replace(/\bminus\b/gi, ' ')
    .replace(/\b(?:contingency|of)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/[a-z]/i.test(candidate)) return false;
  return /[+\-*/×÷^()]|(?:\d\s*%)/.test(candidate);
}

/** Explicit formula text (project globals, line refs, functions) with operators. */
export function looksLikeFormulaExpression(text: string, project?: Project | null): boolean {
  const t = text.trim().replace(/^=\s*/, '').trim();
  if (!t) return false;
  if (looksLikeCalculation(t)) return true;
  if (/^\d+(?:\.\d+)?%\s+of\s+(?:our|the|my)\s+(?:(?:total|net|gross|grand)\s+)?budget$/i.test(t)) return true;
  // Optional budget-line context suffix, e.g. “LINK_QTY * 2 for Camera”.
  const lineContext = /^(.+?)\s+(?:for|on)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9 &'/-]*?)(?:\s+line)?$/i.exec(t);
  if (lineContext && !/[+\-*/×÷^()]/.test(lineContext[2])) {
    if (lineContext[1].trim().toUpperCase() === LINK_QTY_SYMBOL.toUpperCase()) return true;
    return looksLikeFormulaExpression(lineContext[1].trim(), project);
  }
  if (/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2})$/.test(t)) return false;
  if (/^(?:round|min|max|abs|ceil|clamp|hours|convert)\s*\(/i.test(t)) return true;
  // Single project/system global: project globals take precedence over Help.
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) {
    const upper = t.toUpperCase();
    if (upper === LINK_QTY_SYMBOL.toUpperCase()) return false;
    if (SYSTEM_GLOBAL_KEYS.includes(upper)) return true;
    return !!project?.budget?.globals?.some(global => !global.system && String(global.symbol || '').toUpperCase() === upper);
  }
  // Single formula line reference (canonical id or friendly label) evaluates directly.
  if (/^@(?:[A-Za-z0-9_-]+|[^@\n]+?)\.(?:Qty|Rate|Mult|Total)$/i.test(t)) return true;
  const hasWordOperator = /\b(?:times|plus|minus|divided\s+by|over)\b/i.test(t);
  if (!/[+\-*/×÷^(]/.test(t) && !hasWordOperator) return false;
  if (hasWordOperator && !/[+\-*/×÷^(]/.test(t)) {
    const knownGlobal = SYSTEM_GLOBAL_KEYS.some(key => new RegExp(`\\b${key}\\b`, 'i').test(t))
      || !!project?.budget?.globals?.some(global => !global.system && new RegExp(`\\b${String(global.symbol || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t));
    if (!/[\d@]/.test(t) && !knownGlobal) return false;
  }
  if (!/^[\w\s.+\-*/×÷^(),@]+$/.test(t)) return false;
  return !/\b(?:the|for|on|call|happening|our|budget|of|who|working)\b/i.test(t);
}

function hasUnsafeEditWording(text: string): boolean {
  return /\b(?:don't|do not|never|if|unless|should|could|would|maybe|might|possibly|perhaps|when|whenever|once|provided|providing|assuming|in\s+case|not\s+yet)\b/i.test(text)
    || /["“”]/.test(text)
    || /(?:^|[\s(,:=])['‘]/.test(text)
    || /;\s*\S/.test(text)
    || /,\s*(?:then\s+)?(?:move|set|change|update|prepare|draft|rename|mark|swap|copy|shift|duplicate|apply|confirm|send|post|publish|export|delete|remove|add|create|assign|link|email|notify)\b/i.test(text)
    || /\b(?:and|then)\s+(?:also\s+)?(?:email|e-?mail|notify|send|post|delete|remove|cancel|share|upload|publish|export|print|text|message|call|invite|assign|create|add|move|set|change|update|prepare|draft|rename|mark|swap|copy|shift|duplicate|apply|confirm)\b/i.test(text);
}

/** Normalize non-literal write candidates: trailing punctuation, trailing
 * politeness and context-specific number words (e.g. “day two”). Literal
 * payloads are matched on the untouched lightly-normalized text instead. */
function writeCandidate(text: string): string {
  let out = text.trim().replace(/[.!?]+$/g, '').replace(/[\s,]+(?:please|pls|kindly|thanks|thank\s+you)[.!?]*$/i, '').trim();
  out = expandReadNumbers(out);
  return out;
}

/**
 * Structured scene/day assignment phrasing (“add a cast member MARA to the
 * scene two”, “put props GUN on the set of scene 2”). This must be recognized
 * before free-form cast creation so field values never become cast names.
 */
function parseStructuredSceneAssignment(text: string): Record<string, string> | null {
  const candidate = writeCandidate(text);
  const category = '(cast(?:\\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup(?:\\s*(?:&|and)\\s*hair)?|hair|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\\s+dept|art\\s+department|background\\s+actors?|extras?|animals?|wranglers?|custom)';
  const re = new RegExp(`^(?:add|put|assign|create)\\s+(?:a\\s+|the\\s+)?${category}\\s+(.+?)\\s+(?:to|on|into|in)\\s+(?:the\\s+)?(?:(?:set\\s+of)\\s+)?(scene|day)\\s+#?([A-Za-z0-9.-]+)$`, 'i');
  const match = re.exec(candidate);
  if (!match) return null;
  const rawCategory = match[1].replace(/\s+/g, ' ').trim();
  const normalizedCategory = /^cast(?:\s+members?)?$/i.test(rawCategory) ? 'cast' : rawCategory;
  return {
    category: normalizedCategory,
    value: match[2].trim(),
    number: match[4].trim(),
    ...(match[3].toLowerCase() === 'day' ? { kind: 'day' } : {}),
  };
}

interface Rule {
  intent: VioletIntent;
  re: RegExp;
  // Capture group names in pattern order; missing optional groups are absent.
  slots?: string[];
  edit?: boolean;
  /** Write-capable draft/workflow grammar: guarded by unsafe-wording checks. */
  write?: boolean;
  /** Literal payload slot that must never be case/word-normalized. */
  literal?: boolean;
}

const RULES: Rule[] = [
  // Conversation controls.
  { intent: 'cancel', re: /^(?:cancel|never ?mind|forget it|stop)\b[.!?]*$/i },
  { intent: 'deny', re: /^(?:no(?:\s*,?\s*(?:thanks|thank you))?|nope|don't|do not|not now|keep it)[.!?]*$/i },
  // Typed paging / day / scene stepping (read-only; explicit nouns only so
  // “next Monday” still resolves as a date).
  { intent: 'paging.next', re: /^(?:next|show(?:\s+me)?\s+next|more)(?:\s+(page|day|scene|cast|item|items|entry))?\??$/i, slots: ['target'] },
  { intent: 'paging.previous', re: /^(?:prev(?:ious)?|show(?:\s+me)?\s+prev(?:ious)?)(?:\s+(page|day|scene|cast|item|items|entry))?\??$/i, slots: ['target'] },
  { intent: 'paging.previous', re: /^(?:back(?:\s+(?:(?:a|the)\s+)?(page|day|scene|cast|item|items|entry))?)\??$/i, slots: ['target'] },

  // Project-specific explanation phrasings take priority over Help fallback.
  { intent: 'explain.elementCall', re: new RegExp(`^explain\\s+(?:the\\s+)?call\\s+chain\\s+(?:for\\s+)?(.+?)(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'date'] },
  { intent: 'budget.dependencies', re: /^explain\s+(?:the\s+)?(?:formula|dependencies)\s+(?:for|of)\s+(.+?)\??$/i, slots: ['line'] },

  // Help phrasings take priority over edit lookalikes.
  { intent: 'help.search', re: /^how\s+(?:do|can|would|should)\s+(?:i|you)\s+(.+?)\??$/i, slots: ['query'] },
  { intent: 'help.search', re: /^how\s+to\s+(.+?)\??$/i, slots: ['query'] },
  { intent: 'help.search', re: /^where\s+(?:do|can)\s+i\s+(.+?)\??$/i, slots: ['query'] },
  { intent: 'help.search', re: /^what\s+does\s+(.+?)\s+mean\??$/i, slots: ['query'] },
  { intent: 'help.search', re: /^(?:explain|define|tell me about)\s+(.+?)\??$/i, slots: ['query'] },
  { intent: 'capabilities', re: /^(?:what\s+can\s+(?:you\s+do|i\s+ask(?:\s+you)?|you\s+help\s+with)|what\s+do\s+you\s+(?:do|know)|how\s+can\s+you\s+help(?:\s+me)?|commands|help)\??$/i },

  // Edits: anchored, date/time slots restricted, unsafe wording refused before matching.
  { intent: 'day.setCall', re: new RegExp(`^(?:set|change|update)\\s+(?:the\\s+)?(${DATE_PATTERN})(?:'s)?\\s+(?:day\\s+)?call(?:\\s+time)?\\s+to\\s+(${TIME_PATTERN})\\??$`, 'i'), slots: ['date', 'time'], edit: true },
  { intent: 'day.setCall', re: new RegExp(`^(?:set|change|update)\\s+(?:the\\s+)?(?:day\\s+)?call(?:\\s+time)?\\s+(?:for|on)\\s+(${DATE_PATTERN})\\s+to\\s+(${TIME_PATTERN})\\??$`, 'i'), slots: ['date', 'time'], edit: true },
  { intent: 'day.setCall', re: new RegExp(`^(?:set|change|update)\\s+(?:the\\s+)?(${DATE_PATTERN})(?:'s)?\\s+(?:day\\s+)?call(?:\\s+time)?\\??$`, 'i'), slots: ['date'], edit: true },
  { intent: 'day.setCall', re: new RegExp(`^(?:set|change|update)\\s+(?:the\\s+)?(?:day\\s+)?call(?:\\s+time)?\\s+(?:for|on)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'], edit: true },
  { intent: 'scene.move', re: new RegExp(`^(?:move|reschedule|put|schedule)\\s+scene\\s+#?([A-Za-z0-9.-]+)(?:\\s+(?:to|on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['number', 'date'], edit: true },
  { intent: 'scene.moveSelected', re: new RegExp(`^(?:move|reschedule|put|schedule)\\s+(?:the\\s+)?((?:selected|those|these|them)(?:\\s+(?:scenes?|strips?))?)\\s+(?:to|on|for)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['ref', 'date'], edit: true },
  { intent: 'day.addNote', re: new RegExp(`^(?:add|put|write)\\s+(?:a\\s+)?note\\s+(?:to|on|for)\\s+(${DATE_PATTERN})(?:\\s*[:\\-]\\s*|\\s+(?:saying|that\\s+says)\\s+|\\s+)(.+)$`, 'i'), slots: ['date', 'text'], edit: true, literal: true },
  { intent: 'day.addBreak', re: new RegExp(`^add\\s+(?:a\\s+)?(\\d{1,3})\\s*-?\\s*(?:min(?:ute)?s?|m)\\s+(\\d{1,3})\\s*-?\\s*(?:min(?:ute)?s?|m)\\s+break\\s+(?:to|on|for)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['minutes', 'minutes2', 'date'], edit: true },
  { intent: 'day.addBreak', re: new RegExp(`^add\\s+(?:a\\s+)?(?:(\\d{1,3})\\s*-?\\s*(?:min(?:ute)?s?|m)\\s+)?(?:(lunch|meal)\\s+)?break(?:\\s+(?:of|for))?\\s*(?:(\\d{1,3})\\s*-?\\s*(?:min(?:ute)?s?|m))?\\s+(?:to|on|for)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['minutes', 'label', 'minutes2', 'date'], edit: true },
  { intent: 'scene.setDuration', re: /^(?:set|change|update)\s+scene\s+#?([A-Za-z0-9.-]+)\s+(?:duration|length)\s+to\s+(\d{1,4})\s*(?:min(?:ute)?s?|m)\??$/i, slots: ['number', 'minutes'], edit: true },
  { intent: 'handoff.editor', re: new RegExp(`^swap\\s+(${DATE_PATTERN})\\s+(?:and|with)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['a', 'b'] },
  { intent: 'handoff.editor', re: new RegExp(`^(?:mark|set)\\s+(${DATE_PATTERN})\\s+(?:as\\s+)?(hold|travel|holiday|day\\s*off)\\??$`, 'i'), slots: ['date', 'type'] },
  { intent: 'handoff.editor', re: new RegExp(`^copy\\s+(?:the\\s+)?crew\\s+from\\s+(${DATE_PATTERN})\\s+(?:to|onto)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['a', 'b'] },
  { intent: 'handoff.editor', re: new RegExp(`^shift\\s+(${DATE_PATTERN})\\s+to\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['a', 'b'] },

  // Calculations (explicit request prefix; generic “what's …” runs after date queries).
  { intent: 'budget.percent', re: /^(?:what(?:'s| is)|how much is|calculate)?\s*(\d+(?:\.\d+)?)%\s+of\s+(?:our|the|my)\s+(?:(total|net|gross|grand)\s+)?budget\??$/i, slots: ['percent', 'basis'] },
  { intent: 'calculate', re: /^(?:calculate|calc|compute|evaluate|work out)\s+(.+?)\??$/i, slots: ['expression'] },
  { intent: 'convert', re: /^(?:convert|change)\s+(.+?)\s+(?:to|into|in)\s+(.+?)\??$/i, slots: ['from', 'to'] },
  { intent: 'convert', re: /^(?:what(?:'s| is)|how much is)\s+((?:[£$€¥]\s*\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s+[A-Za-z]{3}))\s+(?:in|to|into)\s+([A-Za-z]{3})\??$/i, slots: ['from', 'to'] },

  // Project questions.
  { intent: 'budget.left', re: /^(?:how much (?:is|do we have)?\s*(?:left|remaining)|what(?:'s| is)\s+(?:left|remaining|the (?:remaining\s+)?balance))\s+(?:on|in|for)\s+(.+?)\??$/i, slots: ['target'] },
  { intent: 'budget.total', re: /^(?:what(?:'s| is|s)?|show(?: me)?|how much is)\s+(?:our|the|my)?\s*(?:(total|net|gross|grand)\s+)?budget(?:\s+total)?\??$/i, slots: ['basis'] },
  { intent: 'budget.total', re: /^(?:what(?:'s| is|s)?|show(?: me)?)\s+our\s+((?:grand\s+|gross\s+)?(?:total|net|gross))\??$/i, slots: ['basis'] },
  { intent: 'schedule.shootDays', re: /^how many\s+(?:shoot|shooting|production|filming)\s+days(?:\s+(?:do|are)\s+(?:we|there)(?:\s+have)?)?\??$/i },
  { intent: 'day.call', re: new RegExp(`^(?:what(?:'s| is| are|s)?\\s+)?(?:the\\s+)?(?:day\\s+)?call(?:\\s*times?)?\\s+(?:for\\s+|on\\s+)?(${DATE_PATTERN})(?:\\s+is)?\\??$`, 'i'), slots: ['date'] },
  { intent: 'day.call', re: new RegExp(`^(?:what(?:'s| is| are|s)?\\s+)?(?:the\\s+)?(${DATE_PATTERN})(?:'s)?\\s+(?:day\\s+)?call(?:\\s*times?)?(?:\\s+is)?\\??$`, 'i'), slots: ['date'] },
  { intent: 'day.crew', re: new RegExp(`^who(?:'s| is| are| was| were|s| does| do)?\\s+(?:working|works?|scheduled|assigned|on)\\s+(?:on|for|in|to)?\\s*(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'day.crew', re: new RegExp(`^which\\s+(?:cast(?:\\s+members?)?|crew(?:\\s+members?)?|people|staff)\\s+(?:are\\s+|is\\s+)?(?:working|works?|scheduled|assigned|on)\\s+(?:on|for|to)?\\s*(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'day.crew', re: new RegExp(`^who(?:'s| is| are)?\\s+on\\s+(?:the\\s+)?set(?:\\s+(?:on|for))?\\s*(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'day.crew', re: new RegExp(`^who(?:'s| is| are)?\\s+(?:the\\s+)?(?:crew|cast|people|staff)(?:\\s+members?)?\\s+(?:on|for|working)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },

  // Briefings.
  { intent: 'brief.conflicts', re: new RegExp(`^(?:(?:any|what are the|show|list)(?:\\s+)?)?conflicts?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN})|\\s+(this week))?\\??$`, 'i'), slots: ['date', 'range'] },
  { intent: 'brief.day', re: new RegExp(`^(?:brief me(?:\\s+(?:on|for|about))?|what(?:'s| is) happening(?:\\s+(?:on|for))?)\\s*(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'brief.day', re: /^brief me\??$/i },
  { intent: 'query.dayScenes', re: new RegExp(`^(?:what(?:'s| is)?|show(?: me)?|list)\\s+(?:the\\s+)?scenes?(?:\\s+(?:are|is))?(?:\\s+(?:on|for|in))?\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'query.dayScenes', re: new RegExp(`^(?:what(?:'s| is)?\\s+)?(?:on|happening on)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },

  // Colors-tab scene type vocabulary and options.
  { intent: 'query.sceneTypes', re: /^(?:(?:which|what|show(?:\s+me)?|list)(?:\s+are|\s+is)?(?:\s+the)?\s+scene\s+types?|scene\s+types?)(?:\s+(?:are\s+there|are\s+available|do\s+we\s+have|exist|in\s+(?:this\s+)?project))?\??$/i },
  // Common terse follow-ups keep the current subject: “which scenes/days”.
  { intent: 'query.followup', re: /^(?:which|what|show(?:\s+me)?|list)\s+(scenes?|days?)\??$/i, slots: ['group'] },
  // “Day 1” → “which props / which crew / which cast?” keeps the day subject.
  { intent: 'query.followup', re: /^(?:which|what|show(?:\s+me)?|list)\s+((?:cast(?:\s+members?)?|crew(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup(?:\s*(?:&|and)\s*hair)?|hair|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|art\s+department|background\s+actors?|extras?|animals?(?:\s*(?:&|and)\s*wranglers?)?|wranglers?|elements?))\??$/i, slots: ['subject'] },
  // Typed queries and canonical Board-ID/day-number references (RM-497–499/510).
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?:\s+me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:at|in|on|with\s+(?:the\s+)?location|for\s+(?:the\s+)?location)\s+(.+?)\??$/i, slots: ['intExt', 'dayNight', 'location'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:that\s+)?(?:(?:have|has|with)\s+)?no\s+(location|set)\s+and\s+(?:also\s+)?(?:no|without(?:\s+a|\s+any)?)\s+(location|set)\??$/i, slots: ['intExt', 'dayNight', 'missing', 'missing2'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:that\s+)?(?:do not|don['’]?t|does not|doesn['’]?t|lack|lacks)\s+(?:have\s+)?(?:a\s+|any\s+)?(location|set)\s+(?:and|or)\s+(?:do not|don['’]?t|does not|doesn['’]?t|lack|lacks)?\s*(?:have\s+)?(?:a\s+|any\s+)?(location|set)\??$/i, slots: ['intExt', 'dayNight', 'missing', 'missing2'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:that\s+)?(?:are\s+)?(?:without|no)\s+(?:a\s+|any\s+)?(location|set)\s+(?:or|and)\s+(?:without\s+|no\s+)?(?:a\s+|any\s+)?(location|set)\??$/i, slots: ['intExt', 'dayNight', 'missing', 'missing2'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:(?:with|that\s+have)\s+(.+?)\s+)?(?:(?:that|which)\s+)?(?:are\s+)?(?:without|excluding|exclude|but not)\s+(.+?)(?:\s+and\s+(?:with\s+)?no\s+(location|set))?\??$/i, slots: ['intExt', 'dayNight', 'element', 'exclude', 'missing'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?(?:(?:\s+with\s+(.+?))?\s+(?:that\s+)?(?:have|has|with)\s+no\s+(location|set)|\s+with\s+(.+?)(?:\s+and\s+(?:have\s+)?no\s+(location|set))?|\s+(?:without(?:\s+a|\s+any)?|no)\s+(location|set))?\??$/i, slots: ['intExt', 'dayNight', 'element', 'missing', 'elementOnly', 'missingAnd', 'missingOnly'] },
  { intent: 'query.scenes', re: /^(?:(?:which|what|show(?: me)?|list)\s+)?(?:(interior|int|exterior|ext)\s+)?(?:(day|night|morning|evening)\s+)?scenes?\s+(?:that\s+)?(?:do not|don['’]?t|does not|doesn['’]?t|lack|lacks)\s+(?:have\s+)?(?:a\s+|any\s+)?(location|set)\??$/i, slots: ['intExt', 'dayNight', 'missing'] },
  { intent: 'query.entityScenes', re: /^(?:what|which)\s+scenes?\s+(?:is|are|does|do)\s+(.+?)\s+(?:in|appear in|appear|work in|work on)\??$/i, slots: ['element'] },
  { intent: 'query.entityScenes', re: /^(?:what|which)\s+scenes?\s+(?:feature|features|include|includes|have|has|star|stars)\s+(?!the\s+(?:most|fewest|least)\b)(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.entityScenes', re: /^where\s+(?:is|are|does|do)\s+(?!(?:the|our|my|a|an|this|that)\b)(?!.*\bboth\b)(.+?)(?:\s+appear|\s+work)?\??$/i, slots: ['element'] },
  { intent: 'query.entityDays', re: /^(?:(?:which|what)\s+)?days?\s+(?:at|in|on|with\s+(?:the\s+)?location|for\s+(?:the\s+)?location)\s+(.+?)\??$/i, slots: ['location'] },
  { intent: 'query.entityDays', re: /^(?:which|what)\s+days?\s+(?:is|are|does|do)\s+(.+?)\s+(?:working|work|scheduled|appearing|appear)(?:\s+on)?\??$/i, slots: ['element'] },
  { intent: 'query.entityDays', re: /^when\s+(?:is|are|does|do)\s+(.+?)\s+(?:working|work|scheduled|appearing|appear)\??$/i, slots: ['element'] },
  { intent: 'query.entityDays', re: /^(?:(?:which|what)\s+)?days?\s+(?:with|for|of|featuring|including|that\s+have|having)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.entityDayCount', re: /^how many\s+(?:shoot\s+|production\s+)?days?\s+(?:is|are|does|do)\s+(.+?)\s+(?:working|work|scheduled|appearing|appear|in|on)(?:\s+(?:on|in))?\??$/i, slots: ['element'] },
  { intent: 'query.compareScenes', re: /^who\s+has\s+more\s+scenes?,?\s+((?:cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|art\s+department|background\s+actors?|extras?|animals?|wranglers?)\s+.+?)\s+or\s+(.+?)\??$/i, slots: ['a', 'b'] },
  { intent: 'query.compareScenes', re: /^compare\s+((?:cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|art\s+department|background\s+actors?|extras?|animals?|wranglers?)\s+.+?)\s+and\s+(.+?)(?:\s+scene\s+counts?)?\??$/i, slots: ['a', 'b'] },
  { intent: 'query.daySceneCounts', re: /^(?:which|what)\s+(?:shoot\s+|production\s+)?day\s+has\s+the\s+(most|fewest|least)\s+scenes\??$/i, slots: ['order'] },
  { intent: 'query.daySceneCounts', re: /^how many\s+scenes?\s+(?:are\s+)?(?:on\s+)?(?:each|per|every)\s+(?:shoot\s+|production\s+)?day\??$/i },
  { intent: 'query.daySceneCounts', re: /^how many\s+scenes?\s+(?:does|do)\s+(?:each|every|the)\s+(?:shoot\s+|production\s+)?days?\s+(?:have|contain)\??$/i },
  { intent: 'query.daySceneCounts', re: /^(?:scenes?\s+(?:per|by|for\s+each)\s+(?:shoot\s+|production\s+)?day|(?:shoot\s+)?days?\s+by\s+scenes?)\??$/i },
  { intent: 'query.daySceneCounts', re: /^count\s+scenes?\s+(?:per|by|for\s+each|on\s+each)\s+(?:shoot\s+|production\s+)?day\??$/i },
  { intent: 'query.sceneCount', re: /^how many\s+scenes?\s+(?:is|are|does|do)\s+(.+?)\s+(?:in|appear in|appear|work in|work on)\??$/i, slots: ['element'] },
  { intent: 'query.sceneCount', re: /^how many\s+scenes?\s+(?:does|do)\s+(.+?)\s+have\??$/i, slots: ['element'] },
  { intent: 'query.sceneCount', re: /^how many\s+scenes?\s+(?:feature|include|with)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.rankElements', re: /^who(?:'s| is| are)?\s+(?:in\s+)?the\s+(most|fewest|least)\s+scenes\??$/i, slots: ['order'] },
  { intent: 'query.rankElements', re: /^who\s+(?:has|have|appears?\s+in)\s+the\s+(most|fewest|least)\s+scenes\??$/i, slots: ['order'] },
  { intent: 'query.rankElements', re: /^which\s+cast(?:\s+members?)?\s+(?:(?:is|are|appear|appears)\s+)?(?:in\s+)?the\s+(most|fewest|least)\s+scenes\??$/i, slots: ['order'] },
  { intent: 'query.rankElements', re: /^which\s+(.+?)\s+(?:(?:is|are|appear|appears|has|have)\s+)?(?:in\s+)?the\s+(most|fewest|least)\s+scenes\??$/i, slots: ['category', 'order'] },
  { intent: 'query.sceneCast', re: /^(?:who(?:'s| is| are| was| were|s)?\s+(?:in|on|cast in|appearing in|appears in|appear in|featured in|features in|features|stars in|starring in|acting in|acts in|act in)|which\s+(?:cast(?:\s+members?)?|characters?|actors?|people)\s+(?:are|is|appear|appears|featured)?\s*(?:in|on|cast in))\s+scene\s+#?([A-Za-z0-9.-]+)\??$/i, slots: ['number'] },
  { intent: 'query.sceneCast', re: /^(?:cast|who(?:'s| is)?)\s+(?:for|of)\s+scene\s+#?([A-Za-z0-9.-]+)\??$/i, slots: ['number'] },
  { intent: 'query.sceneCast', re: /^(?:what|which)\s+cast(?:\s+members?)?\s+(?:is|are)\s+(?:in|on|cast in)\s+scene\s+#?([A-Za-z0-9.-]+)\??$/i, slots: ['number'] },
  { intent: 'query.links', re: /^(?:what(?:'s| is| are)?\s+)?(?:is\s+)?linked\s+to\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.links', re: /^(?:what|which)\s+(?:is|are)\s+(.+?)\s+linked\s+to\??$/i, slots: ['element'] },
  { intent: 'query.links', re: /^(?:what|which)\s+links?\s+(?:does|do|has|have)\s+(.+?)(?:\s+have)?\??$/i, slots: ['element'] },
  { intent: 'query.links', re: /^(?:show|list)\s+(?:the\s+)?links?\s+(?:for|of)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.links', re: /^why\s+is\s+(.+?)\s+here\??$/i, slots: ['element'] },
  { intent: 'query.removalImpact', re: /^(?:what\s+(?:happens|would\s+happen)\s+if\s+(?:i\s+|we\s+)?(?:remove|delete|removed|deleted)|what\s+is\s+the\s+(?:removal|deletion)\s+impact(?:\s+of)?|impact\s+of\s+(?:removing|deleting)|what\s+breaks\s+if\s+(?:i\s+|we\s+)?(?:remove|delete|removed|deleted))\s+(?:(?:removing|deleting)\s+)?(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.removalImpact', re: /^(?:what\s+(?:happens|would\s+happen)\s+if|what\s+breaks\s+if|what\s+if)\s+(.+?)\s+(?:is|are|was|were|gets?)\s+(?:removed|deleted)\??$/i, slots: ['element'] },
  { intent: 'query.removalImpact', re: /^(?:delete|remove)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.sharedScenes', re: /^(?:what|which)\s+scenes?\s+(?:do|does)\s+(.+?)\s+and\s+(.+?)\s+(?:share|both appear in|have in common)\??$/i, slots: ['a', 'b'] },
  { intent: 'query.sharedScenes', re: /^where\s+do\s+(.+?)\s+and\s+(.+?)\s+both\s+appear\??$/i, slots: ['a', 'b'] },
  { intent: 'query.selected', re: /^(?:what|which)\s+scenes?\s+(?:are|is)\s+selected\??$/i },
  { intent: 'query.selected', re: /^(?:show(?:\s+me)?|list)\s+(?:the\s+)?selected(?:\s+scenes?)?\??$/i },
  // Workspace view operations (RM-503): temporary selection, filter and clear.
  { intent: 'workspace.selectScenes', re: /^(?:select|highlight|choose)\s+(?:(?:all\s+(?:of\s+)?)?(?:those|these|the|the\s+matching|matching)\s+)?(?:scenes?|strips?|them|results?)\??$/i },
  { intent: 'workspace.filterScenes', re: /^(?:filter|narrow|show\s+only)\s+(?:the\s+)?(?:schedule|stripboard|view)?\s*(?:to|by|for)?\s*(those|these|the\s+selected|selected|the\s+matching|matching)\s+(?:scenes?|results?|matches?)(?:\s+only)?\??$/i, slots: ['ref'] },
  { intent: 'workspace.clear', re: /^clear(?:\s+(?:the\s+)?(selection|filter|schedule\s+filter|workspace|all))?\??$/i, slots: ['target'] },
  { intent: 'workspace.openDay', re: new RegExp(`^open\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  // Drafts, handoffs and cleanup checks (RM-505).
  { intent: 'draft.sceneElements', re: new RegExp(`^(?:add|put|assign)\\s+(${CATEGORY_WORD_PATTERN})\\s+(.+?)\\s+(?:to|on|into|in)\\s+scene\\s+#?([A-Za-z0-9.-]+)\\??$`, 'i'), slots: ['category', 'value', 'number'], write: true },
  { intent: 'draft.crewRole', re: /^(?:create|add|prepare|draft)\s+(?:a\s+)?(?:new\s+)?crew\s+role\s+(?:called\s+|named\s+|for\s+)?(.+?)(?:\s+(?:in|under)\s+(.+?))?\??$/i, slots: ['name', 'department'], write: true },
  { intent: 'draft.linkReview', re: /^(?:review|check)\s+(?:the\s+)?links?\s+(?:for|of)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'draft.link', re: /^(?:prepare|draft|add)\s+(?:a\s+)?link\s+(?:from\s+)?(.+?)\s+(?:to|→|->)\s+(.+?)\??$/i, slots: ['a', 'b'], write: true },
  { intent: 'draft.link', re: /^link\s+(.+?)\s+(?:to|with)\s+(.+?)\??$/i, slots: ['a', 'b'], write: true },
  { intent: 'draft.booking', re: /^(?:prepare|draft)\s+booking\s+terms\s+for\s+(.+?)(?:\s+(?:at|with)\s+(.+?))?\??$/i, slots: ['element', 'terms'], write: true },
  { intent: 'draft.rule', re: /^(?:prepare|draft|add)\s+(?:an?\s+)?availability\s+rule\s+for\s+(.+?)(?:\s+(?:on|for)\s+(.+?))?\??$/i, slots: ['element', 'date'], write: true },
  { intent: 'draft.dayLocation', re: new RegExp(`^(?:prepare|draft)\\s+(?:a\\s+)?(?:day\\s+)?location(?:\\s+draft)?\\s+for\\s+(${DATE_PATTERN})(?:\\s*[:\\-]\\s*|\\s+(?:saying\\s+)?)(.+)$`, 'i'), slots: ['date', 'text'], write: true, literal: true },
  { intent: 'draft.announcement', re: new RegExp(`^(?:prepare|draft)\\s+(?:an?\\s+)?announcement(?:\\s+draft)?\\s+for\\s+(${DATE_PATTERN})(?:\\s*[:\\-]\\s*|\\s+(?:saying\\s+)?)(.+)$`, 'i'), slots: ['date', 'text'], write: true, literal: true },
  { intent: 'draft.cast', re: /^(?:create|add|prepare|draft)\s+(?:a\s+)?(?:new\s+)?cast(?:\s+(?:member|draft))?\s+(?:called\s+|named\s+|for\s+)?(.+?)(?:\s+(?:at|with)\s+(.+?))?\??$/i, slots: ['name', 'terms'], write: true },
  { intent: 'draft.crewAssignment', re: /^(?:assign|move)\s+(?:crew\s+)?(.+?)\s+(?:to|as)\s+(?:the\s+)?role\s+(.+?)\??$/i, slots: ['person', 'role'], write: true },
  { intent: 'draft.crewAssignment', re: /^(?:prepare|draft)\s+(?:a\s+)?role\s+assignment\s+for\s+(.+?)\s+(?:to|as)\s+(.+?)\??$/i, slots: ['person', 'role'], write: true },
  { intent: 'draft.crewAssignment', re: /^(?:assign|move)\s+(?:crew\s+)?(.+?)\s+(?:to|as)\s+(?:the\s+)?(.+?)\??$/i, slots: ['person', 'role'], write: true },
  { intent: 'draft.sceneElements', re: /^(?:prepare|draft)\s+scene\s+#?([A-Za-z0-9.-]+)\s+([A-Za-z][A-Za-z &/-]*?)\s*(?:draft\s*)?[:=]\s*(.*?)\??$/i, slots: ['number', 'category', 'value'], write: true },
  // RM-506 budget formulas, call sheets and report drafts.
  { intent: 'budget.draft', re: /^(?:prepare|draft|create)\s+(?:a\s+)?budget\s+(?:line\s+)?draft(?:\s+for)?\s+(.+?)\s+at\s+(.+?)\??$/i, slots: ['quantity', 'rate'], write: true },
  { intent: 'budget.draft', re: /^(?:prepare|draft|create)\s+(?:a\s+)?budget\s+line(?:\s+draft)?(?:\s+for)?\s+(.+?)\s+at\s+(.+?)\??$/i, slots: ['quantity', 'rate'], write: true },
  { intent: 'budget.draft', re: /^what\s+would\s+(.+?)\s+at\s+(.+?)\s+cost\??$/i, slots: ['quantity', 'rate'] },
  { intent: 'report.callSheetChecklist', re: new RegExp(`^(?:prepare|draft|check|review|run)\\s+(?:the\\s+|a\\s+)?(?:day\\s+)?call\\s*sheet\\s+checklist(?:\\s+for)?(?:\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'report.callSheetChecklist', re: new RegExp(`^(?:check|review)\\s+(?:the\\s+)?(?:day\\s+)?call\\s*sheet(?:\\s+for)?(?:\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'report.callSheetChecklist', re: new RegExp(`^(?:prep|prepare|plan)(?:\\s+(?:for|the))?\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'report.callSheetChecklist', re: new RegExp(`^(${DATE_PATTERN})\\s+(?:prep|checklist)\\??$`, 'i'), slots: ['date'] },
  { intent: 'report.departmentDraft', re: /^(?:prepare|draft|create)\s+(?:a\s+)?(?:department\s+)?report\s+draft(?:\s+for)?\s+(.+?)\??$/i, slots: ['department'] },
  { intent: 'report.departmentDraft', re: /^(?:prepare|draft|create)\s+(?:a\s+)?department\s+report(?:\s+draft)?(?:\s+for)?\s+(.+?)\??$/i, slots: ['department'] },
  // RM-507 isolated what-if scenarios (read-only).
  { intent: 'simulate.moveScene', re: new RegExp(`^what\\s+if\\s+(?:we\\s+|i\\s+)?(?:move|moved|moves|moving|reschedule|put|schedule)\\s+scene\\s+#?([A-Za-z0-9.-]+)(?:\\s+(?:to|on|for))\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['number', 'date'] },
  { intent: 'simulate.moveSelected', re: new RegExp(`^what\\s+if\\s+(?:we\\s+|i\\s+)?(?:move|moved|moves|moving|reschedule|put|schedule)\\s+(?:the\\s+)?((?:selected|those|these|them)(?:\\s+(?:scenes?|strips?))?)\\s+(?:to|on|for)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['ref', 'date'] },
  { intent: 'simulate.setCall', re: new RegExp(`^what\\s+if\\s+(?:we\\s+|i\\s+)?(?:set|change|start)\\s+(?:the\\s+)?(${DATE_PATTERN})(?:'s)?\\s+(?:day\\s+)?(?:call|start)(?:\\s+time)?\\s+(?:to|at)\\s+(${TIME_PATTERN})\\??$`, 'i'), slots: ['date', 'time'] },
  { intent: 'simulate.setCall', re: new RegExp(`^what\\s+if\\s+(?:the\\s+)?(${DATE_PATTERN})\\s+(?:day\\s+)?call\\s+(?:is|was|were|starts?|started)\\s+(?:at\\s+)?(${TIME_PATTERN})\\??$`, 'i'), slots: ['date', 'time'] },
  { intent: 'simulate.setCall', re: new RegExp(`^what\\s+if\\s+(?:the\\s+)?(${DATE_PATTERN})\\s+(?:started|starts|began|begins)\\s+(?:at\\s+)?(${TIME_PATTERN})\\??$`, 'i'), slots: ['date', 'time'] },
  { intent: 'simulate.budgetGlobal', re: /^what\s+if\s+(?:we\s+|i\s+)?(?:change|changed|set|make|made)\s+(?:the\s+)?([A-Za-z_][A-Za-z0-9_]*)\s+(?:budget\s+)?global\s+(?:to\s+)?(-?\d+(?:\.\d+)?%?)\??$/i, slots: ['symbol', 'value'] },
  { intent: 'simulate.budgetGlobal', re: /^what\s+if\s+(?:the\s+)?(?:budget\s+)?global\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:is|was|were|to|=)\s+(-?\d+(?:\.\d+)?%?)\??$/i, slots: ['symbol', 'value'] },
  { intent: 'simulate.budgetGlobal', re: /^what\s+if\s+(?:the\s+)?([A-Za-z_][A-Za-z0-9_]*)\s+(?:budget\s+)?global\s+(?:is|was|were|to)\s+(-?\d+(?:\.\d+)?%?)\??$/i, slots: ['symbol', 'value'] },
  // RM-508 bounded duplicate-schedule workflow.
  { intent: 'duplicate.schedule', re: new RegExp(`^duplicate\\s+(?:the\\s+)?schedule\\s+(?:and\\s+|then\\s+)?move\\s+(.+?)\\s+(?:to|on|onto)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['scenes', 'date'], write: true },
  { intent: 'duplicate.schedule', re: new RegExp(`^duplicate\\s+(?:the\\s+)?schedule\\s*,?\\s*moving\\s+(.+?)\\s+(?:to|on|onto)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['scenes', 'date'], write: true },
  { intent: 'query.cleanup', re: /^(?:(?:find|check|show|list)\s+(?:duplicate\s+(?:element\s+)?(?:identities|names|elements?|cast)|duplicate\s+identities)|(?:find|check|show|list)\s+(?:unused\s+(?:breakdown\s+)?elements?)|(?:cleanup|clean-up)\s+(?:check|elements?))\??$/i },
  { intent: 'query.locationRevisits', re: /^(?:(?:which|what)\s+locations?\s+(?:are\s+)?(?:used|appear|revisited|recur)(?:\s+(?:on|across|in)\s+(?:more than one|multiple|several|two or more)\s+(?:shoot\s+)?days?)?|(?:location\s+revisits?|revisited\s+locations?))\??$/i },
  { intent: 'query.departmentCrew', re: new RegExp(`^(?:who(?:'s| is| are)?\\s+(?:working\\s+)?in|who\\s+works\\s+in|which\\s+crew\\s+(?:are|is)?\\s*(?:in|working\\s+in))\\s+(?:the\\s+)?(.+?)(?:\\s+(?:department|dept))?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN})|\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['department', 'date', 'date2'] },
  // RM-500/501/502 explanations, rates, comparisons and health.
  { intent: 'explain.earliestCall', re: new RegExp(`^(?:what(?:'s| is)|who\\s+has)\\s+the\\s+(?:earliest|first)\\s+call(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^why\\s+is\\s+(.+?)(?:'s|’s)?\\s+call(?:\\s+at)?(?:\\s+(\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?))?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'time', 'date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^why\\s+does\\s+(.+?)\\s+have\\s+(?:a\\s+)?call(?:\\s+at)?(?:\\s+(\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?))?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'time', 'date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^why\\s+does\\s+(.+?)\\s+have\\s+(?:a\\s+)?(\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?)\\s+call(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'time', 'date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^what(?:'s| is)\\s+(.+?)(?:'s|’s)?\\s+call(?:\\s+time)?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^when\\s+does\\s+(.+?)\\s+start(?:\\s+(?:work|shooting))?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'date'] },
  { intent: 'explain.elementCall', re: new RegExp(`^explain\\s+(?:the\\s+)?call\\s+chain\\s+(?:for\\s+)?(.+?)(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['element', 'date'] },
  { intent: 'explain.dayTiming', re: new RegExp(`^how\\s+long\\s+is\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.dayTiming', re: new RegExp(`^when\\s+does\\s+(${DATE_PATTERN})\\s+(?:wrap|finish|end)\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.dayTiming', re: new RegExp(`^what(?:'s| is)\\s+(?:the\\s+)?(?:scheduled\\s+)?(?:duration|span|wrap(?:\\s+time)?|call\\s+and\\s+wrap)\\s+(?:for|on|of)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.longestDays', re: /^(?:(?:which|what)\s+(?:shoot\s+|production\s+)?days?\s+(?:is|are)\s+(?:the\s+)?longest|(?:which|what)(?:'s|\s+is)?\s+(?:the\s+)?longest\s+(?:shoot\s+|production\s+)?days?|longest\s+(?:shoot\s+|production\s+)?days?)\??$/i },
  { intent: 'explain.precalls', re: new RegExp(`^(?:what\\s+are\\s+|show\\s+(?:me\\s+)?|list\\s+(?:me\\s+)?)?(?:the\\s+)?(?:department\\s+)?pre-?calls?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.overrides', re: new RegExp(`^(?:what\\s+are\\s+|show\\s+(?:me\\s+)?|list\\s+(?:me\\s+)?)?(?:the\\s+)?(?:call\\s+)?overrides?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'explain.turnaround', re: new RegExp(`^(?:(?:what(?:'s| is)\\s+)?(?:the\\s+)?(?:turnaround|rest)\\s+(?:between|from)\\s+(${DATE_PATTERN})\\s+(?:and|to)\\s+(${DATE_PATTERN})|how\\s+much\\s+(?:turnaround|rest)\\s+(?:is\\s+there\\s+)?(?:between|from)\\s+(${DATE_PATTERN})\\s+(?:and|to)\\s+(${DATE_PATTERN}))\\??$`, 'i'), slots: ['a', 'b', 'c', 'd'] },
  { intent: 'explain.turnaround', re: new RegExp(`^(?:what(?:'s| is)\\s+)?(?:the\\s+)?(?:turnaround|rest)\\s+(?:after|following)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['a'] },
  { intent: 'explain.companyMove', re: new RegExp(`^(?:(?:is\\s+there|do\\s+we\\s+have)\\s+a\\s+company\\s+move(?:\\s+(?:between|from)\\s+(${DATE_PATTERN})\\s+(?:and|to)\\s+(${DATE_PATTERN}))?|company\\s+moves?)\\??$`, 'i'), slots: ['a', 'b'] },
  { intent: 'explain.crewCalls', re: new RegExp(`^(?:(?:what\\s+are\\s+|show\\s+(?:me\\s+)?|list\\s+(?:me\\s+)?)?(?:the\\s+)?crew\\s+calls?(?:\\s+(?:on|for)\\s+(${DATE_PATTERN}))?|who(?:'s| is| are)?\\s+(?:called|on\\s+call)(?:\\s+(?:on|for))?\\s+(${DATE_PATTERN}))\\??$`, 'i'), slots: ['date', 'date2'] },
  { intent: 'explain.crewWorkload', re: /^(?:(?:which\s+crew(?:\s+members?)?|who\s+of\s+the\s+crew|who)\s+(?:works?|work|are\s+on)\s+the\s+most\s+(?:shoot\s+)?days?|crew\s+workload)\??$/i },
  { intent: 'explain.emptyDays', re: /^(?:which|what)\s+(?:shoot\s+|production\s+)?days?\s+(?:are\s+empty|have\s+no\s+scenes?)\??$/i },
  { intent: 'rates.above', re: new RegExp(`^who(?:'s| is| are)?\\s+(?:(?:works?|working)\\s+)?(?:on\\s+)?(${DATE_PATTERN})\\s+(?:earns?|makes?|is|are|gets?|paid)?\\s*(above|over|more\\s+than|at\\s+least)\\s+((?:[A-Za-z]{3}\\s+)?[£$€¥]?\\s*\\d[\\d,]*(?:\\.\\d+)?(?:\\s+[A-Za-z]{3})?)\\s*(?:a|per|\\/)?\\s*(day|hour|flat|week)\\??$`, 'i'), slots: ['date', 'comparison', 'threshold', 'unit'] },
  { intent: 'rates.above', re: /^(?:who|which\s+cast(?:\s+members?)?)\s+(?:earns?|makes?|is\s+paid|are\s+paid|gets?)\s+(above|over|more\s+than|at\s+least)\s+((?:[A-Za-z]{3}\s+)?[£$€¥]?\s*\d[\d,]*(?:\.\d+)?(?:\s+[A-Za-z]{3})?)\s*(?:a|per|\/)?\s*(day|hour|flat|week)\??$/i, slots: ['comparison', 'threshold', 'unit'] },
  { intent: 'rates.rank', re: /^(?:(?:show|list)(?:\s+me)?|rank|compare|what\s+are)\s+(?:the\s+)?(?:cast\s+)?(?:booking\s+)?rates?(?:\s+(?:in|for)\s+([A-Za-z]{3}|[£$€¥]))?(?:\s+(?:by|per)\s+(day|hour|flat|week))?(?:\s+in\s+([A-Za-z]{3}|[£$€¥]))?\??$/i, slots: ['currency', 'unit', 'currency2'] },
  { intent: 'rates.rank', re: /^who\s+has\s+the\s+(highest|lowest|most\s+expensive|cheapest)\s+(?:cast\s+)?rate(?:\s+(?:per|a)\s+(day|hour|flat|week))?(?:\s+in\s+([A-Za-z]{3}|[£$€¥]))?\??$/i, slots: ['direction', 'unit', 'currency'] },
  { intent: 'rates.missing', re: /^(?:(?:which\s+cast(?:\s+members?)?|who)\s+(?:have|has|is|are)\s+(?:no|missing|without)\s+(?:a\s+)?rate|(?:show|list)\s+(?:cast\s+)?missing\s+rates?)\??$/i },
  { intent: 'budget.dependencies', re: /^(?:what\s+does\s+(.+?)\s+depend\s+on|what\s+depends\s+on\s+(.+?)|(?:explain|show)\s+(?:the\s+)?(?:formula|dependencies)(?:\s+for)?\s+(.+?)|why\s+is\s+(.+?)\s+(?:wrong|broken|failing|not\s+working)|what(?:'s| is)\s+the\s+formula\s+(?:for|on)\s+(.+?))\??$/i, slots: ['line', 'line2', 'line3', 'line4', 'line5'] },
  { intent: 'budget.formulaIssues', re: /^(?:which|what)\s+(?:budget\s+)?(globals?|lines?)\s+(?:have|has)\s+(?:formula\s+)?(?:errors?|issues?|problems?)\??$/i, slots: ['scope'] },
  { intent: 'budget.formulaIssues', re: /^(?:which|what)\s+(?:budget\s+)?(globals?|lines?)\s+(?:are|is)\s+(?:broken|invalid|failing)\??$/i, slots: ['scope'] },
  { intent: 'budget.formulaIssues', re: /^(?:(?:show|list|what\s+are)\s+(?:the\s+)?(?:budget\s+)?formula\s+(?:errors|issues|problems)|are\s+(?:the\s+)?budget\s+formulas?\s+(?:broken|ok|valid))\??$/i },
  { intent: 'budget.staleQuantities', re: /^(?:(?:which|what)\s+(?:budget\s+)?lines?\s+(?:have\s+)?stale\s+quantit(?:y|ies)|(?:show|list|what\s+are)\s+(?:the\s+)?stale\s+(?:schedule\s+)?quantit(?:y|ies)|which\s+schedule\s+quantit(?:y|ies)\s+are\s+stale|are\s+(?:the\s+)?budget\s+quantit(?:y|ies)\s+(?:stale|up\s+to\s+date|fresh))\??$/i },
  { intent: 'query.brokenLinks', re: /^(?:(?:which|what)\s+links?\s+are\s+(?:broken|dangling)|(?:show|list|find)\s+(?:the\s+)?(?:broken|dangling)\s+links?|any\s+(?:broken|dangling)\s+links?)\??$/i },
  { intent: 'compare.days', re: new RegExp(`^(?:compare\\s+(${DATE_PATTERN})\\s+(?:and|with|to|vs\\.?)\\s+(${DATE_PATTERN})|how\\s+does\\s+(${DATE_PATTERN})\\s+compare\\s+(?:to|with)\\s+(${DATE_PATTERN}))\\??$`, 'i'), slots: ['a', 'b', 'c', 'd'] },
  { intent: 'compare.scheduleVersions', re: /^(?:compare\s+(?:the\s+)?schedule\s+versions?\s+(.+?)\s+(?:and|with|to)\s+(.+?)|compare\s+(?:the\s+)?versions?\s+(.+?)\s+(?:and|with|to)\s+(.+?)|compare\s+(.+?)\s+(?:and|with|to)\s+(.+?)\s+schedule\s+versions?)\??$/i, slots: ['a', 'b', 'c', 'd', 'e', 'f'] },
  { intent: 'compare.scheduleVersions', re: /^compare\s+(?:the\s+)?schedule\s+versions?\??$/i },
  { intent: 'compare.budgetVersions', re: /^(?:compare\s+(?:the\s+)?budget\s+versions?\s+(.+?)\s+(?:and|with|to)\s+(.+?)|compare\s+(?:the\s+)?budget\s+version\s+(.+?)\s+(?:and|with|to)\s+(.+?)|compare\s+(.+?)\s+(?:and|with|to)\s+(.+?)\s+budget\s+versions?)\??$/i, slots: ['a', 'b', 'c', 'd', 'e', 'f'] },
  { intent: 'compare.budgetVersions', re: /^compare\s+(?:the\s+)?budget\s+versions?\??$/i },
  { intent: 'compare.budgetVersions', re: /^compare\s+budget\s+(.+?)\s+(?:and|with|to)\s+(.+?)\??$/i, slots: ['a', 'b'] },
  { intent: 'health.check', re: new RegExp(`^(?:(?:run\\s+)?(?:the\\s+)?(?:production\\s+)?health\\s+check(?:list)?|(?:run\\s+)?(?:the\\s+)?(?:production\\s+)?checklist|production\\s+health|are\\s+(?:we|everything)\\s+ready|is\\s+(?:everything|it)\\s+ready|check)(?:\\s+(?:for|on)?\\s*(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['date'] },
  { intent: 'query.entityInfo', re: /^(?:who|what)\s+is\s+((?:cast(?:\s+members?)?|props?|sets?|background\s+actors?|extras?|stunts?|vehicles?|wardrobe|makeup(?:\s*(?:&|and)\s*hair)?|hair|sfx|vfx|sound|music|animals?(?:\s*(?:&|and)\s*wranglers?)?|wranglers?|weapons?|greenery|art\s+dept|art\s+department|stunts?\s*(?:&|and)\s*(?:special\s+)?effects?|custom)\s+.+?)\??$/i, slots: ['element'] },
  { intent: 'query.entityInfo', re: /^(?:show|find|look up)\s+((?:cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|custom)\s+.+?)\??$/i, slots: ['element'] },
  { intent: 'query.entityInfo', re: /^(?:who|what)\s+is\s+(?!day\s+\d)(?!.*\b(?:day|scene)\s+\d)([A-Za-z][A-Za-z&/' ]*\s+\d{1,4})\??$/i, slots: ['element'] },
  { intent: 'query.castPerformer', re: /^who(?:'s| is| are)?\s+(?:plays|playing|performs|performing|voices|voicing)\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.castPerformer', re: /^who\s+is\s+(.+?)\s+played\s+by\??$/i, slots: ['element'] },
  { intent: 'query.castPerformer', re: /^who\s+is\s+played\s+by\s+(.+?)\??$/i, slots: ['element'] },
  { intent: 'query.crewRole', re: new RegExp(`^who(?:'s| is| are)?\\s+(?:the\\s+)?(.+?)(?:\\s+(?:on|for)\\s+(${DATE_PATTERN})|\\s+(${DATE_PATTERN}))?\\??$`, 'i'), slots: ['role', 'date', 'date2'] },
  { intent: 'query.followup', re: new RegExp(`^(?:which|who)\\s+of\\s+(?:those|them|these)\\s+(?:work|works|are working|is working|are on)\\s+(${DATE_PATTERN})\\??$`, 'i'), slots: ['date'] },
  { intent: 'query.followup', re: /^(?:show|list|what are)\s+(?:their|those cast(?:'s)?|those cast members'?)\s+scenes\??$/i },
  { intent: 'query.followup', re: /^what about\s+(.+?)\??$/i, slots: ['subject'] },
  { intent: 'query.followup', re: /^(?:and|also)\s+(.+?)\??$/i, slots: ['subject'] },
  { intent: 'query.followup', re: /^just\s+(cast|crew)\??$/i, slots: ['group'] },
  { intent: 'query.followup', re: /^(?:which|what|show(?:\s+me)?|list)\s+(.+?)\??$/i, slots: ['subject'] },

  // RM-520: approved financial aliases and workflow near-miss recovery.
  { intent: 'budget.total', re: /^(?:(?:what(?:'s| is|s)?|show(?: me)?|how much is)\s+(?:our|the|my)?\s*(bottom\s+line|net|gross|grand\s+total|total|overall)(?:\s+(?:budget|total|estimate))?|(?:bottom\s+line|net|gross|grand\s+total)(?:\s+(?:budget|total|estimate))?)\??$/i, slots: ['basis'] },
  { intent: 'workflow.recovery', re: /^(?:and\s+)?(?:without|excluding|except|but\s+not|not)\s+(.+?)\??$/i, slots: ['exclude'] },
  { intent: 'workflow.recovery', re: /^(?:move|reschedule|put|schedule)\s+scene\s+#?([A-Za-z0-9.-]+)\s+(?:to|on|for)\s*\??$/i, slots: ['scene'] },
  { intent: 'workflow.recovery', re: /^(?:move|reschedule|put|schedule)\s+scenes(?:\s+.*?)?\s+(?:to|on|onto)\s+.+$/i },
  { intent: 'workflow.recovery', re: /^what\s+if\s+(.+?)\??$/i, slots: ['attempt'] },
  { intent: 'workflow.recovery', re: /^(?:briefing|brief)\s+(cast|crew)\??$/i, slots: ['group'] },

  // Generic calculations come after date/project queries so ISO dates and
  // numeric dates are never mistaken for subtraction/division. The final
  // catch-all is filtered through the strict arithmetic classifier below.
  { intent: 'calculate', re: /^(?:what(?:'s| is| are)|how much is)\s+(.+?)\??$/i, slots: ['expression'] },
  { intent: 'calculate', re: /^(.+?)\s*\??$/ },

  // Navigation (the resolver validates the target allow-list).
  { intent: 'navigate', re: /^(?:open|go to|take me to|show me)\s+(.+?)\??$/i, slots: ['target'] },
];

const HELP_FALLBACK = /^(?:what(?:'s| is| are|s)?|tell me)\s+(.+?)\??$/i;

export interface InterpretOptions {
  /** Optional strictness; edits are skipped when unsafe wording is present. */
  allowEdits?: boolean;
  /** Live project for role-shorthand validation (never used for writes). */
  project?: Project | null;
}

const ELLIPTICAL_PREFERRED_INTENTS = new Set([
  'query.entityInfo',
  'query.entityScenes',
  'query.sceneCount',
  'query.compareScenes',
  'query.rankElements',
  'query.scenes',
  'query.crewRole',
]);

function controlResult(kind: ControlKind): Interpretation {
  if (kind === 'question') return { intent: 'unsupported', slots: {}, reason: 'control_question' };
  if (kind === 'confirm') return { intent: 'confirm', slots: {} };
  if (kind === 'deny') return { intent: 'deny', slots: {} };
  if (kind === 'cancel') return { intent: 'cancel', slots: {} };
  return { intent: 'hesitate', slots: {} };
}

/** Deterministic, side-effect-free interpretation of one user turn. */
/** Dynamic "which <scene type> scenes" fallback for Colors-tab values that
 *  the fixed everyday rules cannot know about (custom I/E or D/N options). */
function interpretSceneTypeListing(
  readText: string,
  project: Project | null,
  sceneTypes: SceneTypeCatalog | undefined,
): Interpretation | null {
  if (!project || !sceneTypes) return null;
  const text = readText.trim();
  if (!text || !/\bscenes?\b/i.test(text)) return null;
  let filter: ReturnType<typeof parseSceneFilters> = null;
  const leading = /^(?:which|what|show(?:\s+me)?|list)\s+(.+?)\s+scenes?(?:\s+(.+?))?\??$/i.exec(text);
  if (leading && !/^scenes?$/i.test(leading[1].trim())) {
    filter = parseSceneFilters([leading[1].trim(), (leading[2] || '').trim()].filter(Boolean).join(' '), sceneTypes);
  }
  if (!filter) {
    const reversed = /^(?:which|what|show(?:\s+me)?|list)\s+scenes?\s+(?:that\s+)?(?:are|is|have|with)?\s*(.+?)\??$/i.exec(text);
    if (reversed) filter = parseSceneFilters(reversed[1].trim(), sceneTypes);
  }
  if (!filter) {
    const terse = /^(.+?)\s+scenes?\??$/i.exec(text);
    if (terse) filter = parseSceneFilters(terse[1].trim(), sceneTypes);
  }
  if (!filter || (!filter.intExt && !filter.dayNight)) return null;
  const slots: Record<string, string> = {};
  if (filter.intExt) slots.intExt = filter.intExt;
  if (filter.dayNight) slots.dayNight = filter.dayNight;
  if (filter.element) slots.element = filter.element;
  if (filter.excludeElement) slots.exclude = filter.excludeElement;
  const missing: string[] = [];
  if (filter.missingLocation) missing.push('location');
  if (filter.missingSet) missing.push('set');
  if (missing[0]) slots.missing = missing[0];
  if (missing[1]) slots.missing2 = missing[1];
  if (filter.dayRef) slots.dayRef = filter.dayRef;
  if (filter.scheduled) slots.scheduled = 'true';
  if (filter.unplaced) slots.unplaced = 'true';
  return { intent: 'query.scenes', slots };
}

export function interpretViolet(raw: string, options: InterpretOptions = {}): Interpretation {
  const normalized = normalizeVioletInput(raw);
  if (!normalized) return { intent: 'unsupported', slots: {}, reason: 'empty' };
  if (raw.length > VIOLET_MAX_INPUT) return { intent: 'unsupported', slots: {}, reason: 'too_long' };
  const baseText = stripDirectAddress(normalized);
  if (!baseText) return { intent: 'unsupported', slots: {}, reason: 'empty' };

  // Controls are parsed before any politeness stripping: “can you confirm?”
  // must never become the bare “confirm” imperative.
  const earlyControl = parseConversationControl(baseText);
  if (earlyControl) return controlResult(earlyControl);

  let text = baseText;
  for (let i = 0; i < 2; i += 1) {
    const polite = text
      .replace(/^(?:(?:please|pls|kindly)\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)/i, '')
      .trim();
    if (polite === text) break;
    text = polite;
  }
  if (!text) return { intent: 'unsupported', slots: {}, reason: 'empty' };
  const afterPoliteControl = parseConversationControl(text);
  if (afterPoliteControl) return controlResult(afterPoliteControl);

  const social = detectSocial(text);
  if (social === 'capabilities') return { intent: 'capabilities', slots: {} };
  if (social === 'greeting') return { intent: 'social.greeting', slots: {} };
  if (social === 'thanks') return { intent: 'social.thanks', slots: {} };
  if (social === 'identity') return { intent: 'social.identity', slots: {} };
  if (social === 'frustration') return { intent: 'social.frustration', slots: {} };
  if (social === 'out_of_scope') return { intent: 'unsupported', slots: {}, reason: 'out_of_scope' };

  const readText = readerText(text);
  const writeText = writeCandidate(text);
  const expanded = expandContractions(text);
  // The bounded duplicate-schedule grammar legitimately says “…and move”.
  const safeCheckText = /^duplicate\s+(?:the\s+)?schedule\s+(?:and\s+|then\s+|,?\s*moving\s+)/i.test(expanded)
    ? expanded.replace(/^(duplicate\s+(?:the\s+)?schedule)\s+(?:and|then)\s+/i, '$1 ')
    : expanded;
  const unsafeEdit = hasUnsafeEditWording(safeCheckText);
  const allowEdits = options.allowEdits !== false && !unsafeEdit;

  // Structured assignment beats free-form cast creation (but unsafe clauses
  // still fall through to the conditional/compound refusal).
  if (allowEdits) {
    const assignment = parseStructuredSceneAssignment(text);
    if (assignment) return { intent: 'draft.sceneElements', slots: assignment };
  }

  const roleLabels = options.project
    ? [...new Set([...(options.project.crewRoles || []).flatMap(role => [role.label, role.key])])]
    : undefined;
  const customCategories = options.project
    ? [...new Set((options.project.customCategories || []).flatMap(category => [category.label, category.key, category.key]))]
    : [];
  const readOptions = {
    ...(roleLabels?.length ? { roles: roleLabels } : roleLabels ? { roles: [''] } : {}),
    ...(customCategories.length ? { categories: customCategories } : {}),
    ...(options.project?.customCategories?.length
      ? { customCategories: options.project.customCategories.map(item => ({ key: item.key, label: item.label })) }
      : {}),
    ...(options.project ? { sceneTypes: sceneTypeCatalog(options.project) } : {}),
  };
  const ellipticalCandidate = interpretEllipticalRead(readText, readOptions);
  if (!unsafeEdit) {
    const dynamicSceneQuery = interpretSceneTypeListing(readText, options.project ?? null, readOptions.sceneTypes);
    if (dynamicSceneQuery) return dynamicSceneQuery;
  }

  for (const rule of RULES) {
    const isWrite = !!rule.edit || !!rule.write;
    if (isWrite && options.allowEdits === false) continue;
    if (isWrite && !rule.literal && !allowEdits) continue;
    // Literal payload rules use untouched text; other writes use the normalized
    // write candidate, reads try the full read candidate then a no-show/tell-me
    // candidate so “show me day 2 call” is still a read, not navigation.
    const candidates = isWrite
      ? [rule.literal ? text : writeText]
      : [readText, readText.replace(/^(?:show|tell)\s+me\s+/i, '')];
    for (const candidate of candidates) {
      const match = rule.re.exec(candidate);
      if (!match) continue;
      if (ellipticalCandidate && !isWrite) {
        if (ELLIPTICAL_PREFERRED_INTENTS.has(rule.intent)) continue;
        if (rule.intent === 'help.search' && /^tell\s+me\s+about\b/i.test(candidate)) continue;
        if (rule.intent === 'navigate' && /^show\s+me\b/i.test(candidate)) continue;
      }
      if (rule.intent === 'calculate' && !rule.slots && !looksLikeCalculation(match[1] || match[0])) continue;
      if (rule.intent === 'calculate' && rule.slots?.[0] === 'expression' && !looksLikeFormulaExpression(match[1] || '', options.project)) continue;
      const slots: Record<string, string> = {};
      (rule.slots || []).forEach((name, i) => {
        const value = match[i + 1];
        if (value !== undefined) slots[name] = value.trim();
      });
      if (rule.intent === 'query.sceneCount' && (ellipticalCandidate || /\b(?:have|has|with|without|missing|no\s+(?:location|set)|on\s+day|in\s+day)\b/i.test(slots.element || ''))) continue;
      if (rule.intent === 'query.followup' && /^(?:and|also|what\s+about)\b/i.test(match[0]) && /^(?:move|reschedule|put|schedule|set|change|update|add|delete|remove|create|prepare|draft|link|assign|what|why|how|when|where|who|weather|the\s+weather|it\b|if\b|and\b|or\b|also\b)/i.test(slots.subject || '')) continue;
      if (rule.intent === 'query.followup' && /^(?:which|what|show|list)\b/i.test(match[0]) && !/^(?:and|also|what\s+about)\b/i.test(match[0]) && rule.slots?.length === 1 && rule.slots[0] === 'subject') {
        const subject = (slots.subject || '').trim();
        const groupWord = /^(?:cast|crew|scenes?|days?|elements?)$/i.test(subject);
        const categoryWord = options.project ? !!resolveCategoryWord(options.project, subject) : false;
        if (!groupWord && !categoryWord) continue;
      }
      if (rule.intent === 'workflow.recovery' && rule.slots?.[0] === 'exclude' && /^(?:not\s+(?:sure|certain|really|now|today|quite)|no\s+idea)\b/i.test(text.trim())) continue;
      if (rule.intent === 'budget.total' && options.project) {
        const core = readText.replace(/^(?:what(?:'s| is| are|s)?|how\s+much\s+is|show(?:\s+me)?)\s+/i, '').replace(/[?.!]+$/g, '').trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(core)) {
          const upper = core.toUpperCase();
          const isGlobal = SYSTEM_GLOBAL_KEYS.includes(upper)
            || !!options.project.budget?.globals?.some(global => !global.system && String(global.symbol || '').toUpperCase() === upper);
          if (isGlobal) continue;
        }
      }
      if (rule.intent === 'draft.cast') {
        const name = slots.name || '';
        if (/\b(?:to|on|in|into|for)\s+(?:the\s+)?(?:set\s+of\s+)?(?:scene|day)\b/i.test(name)) continue;
      }
      if (rule.intent === 'draft.crewAssignment' && /^(?:scene|scenes|day|days)\b/i.test(slots.person || '')) continue;
      if (rule.intent === 'query.crewRole') {
        const role = (slots.role || '').trim();
        if (!role
          || /^(?:day|days|today|tomorrow|yesterday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|of\s+(?:those|them|these)|those|them|these|crew|cast|people|staff|working|works?|scheduled|assigned|on|in|at|won|lost|playing|played|plays|acting|acts?)\b/i.test(role)
          || /\b(?:won|lost)\b/i.test(role)
          || role.split(/\s+/).length > 4) continue;
      }
      // The bare-expression rule has no named slots; its whole match is the expression.
      if (rule.intent === 'calculate' && !rule.slots) slots.expression = match[1]?.trim() || match[0].trim();
      return { intent: rule.intent, slots };
    }
  }

  if (unsafeEdit && looksLikeWriteRequest(expandContractions(text))) {
    return { intent: 'unsupported', slots: {}, reason: 'conditional_or_quoted' };
  }

  const elliptical = ellipticalCandidate ?? interpretEllipticalRead(readText, readOptions);
  if (elliptical) return { intent: 'query.read', slots: {}, readQuery: elliptical };

  const fallback = HELP_FALLBACK.exec(readText);
  if (fallback) return { intent: 'help.search', slots: { query: fallback[1].trim() }, reason: 'help_fallback' };

  if (!unsafeEdit && !knownCrewBareWord(baseText) && looksLikeKnowledgeQuestion(baseText)) {
    return { intent: 'help.search', slots: { query: baseText.trim() }, reason: 'help_fallback' };
  }
  return { intent: 'unsupported', slots: {}, reason: 'no_match' };
}

/** Bare crew-role words without a matching role stay unsupported (no invented lookup). */
function knownCrewBareWord(text: string): boolean {
  const word = text.trim().toLowerCase();
  if (!word || word.includes(' ')) return false;
  return DEFAULT_CREW_ROLES.some(role => role.label.toLowerCase() === word || role.key.toLowerCase() === word);
}

/** Generic knowledge-question gate — no per-phrasing rules; the one scorer
 *  decides whether a confident Lemon Help/wiki answer actually exists. */
const KNOWLEDGE_START = /^(?:what|how|why|where|who|when|which|can|could|should|would|do|does|is|are|tell\s+me|explain|define|i\s+want|i\s+need|i(?:'|’)?d\s+like|i\s+would\s+like|help\s+me|please|invite|share|start|stop|restore|undo|redo|add|remove|delete|create|link|unlink|edit|change|set|use|open|print|export|import|save|copy|find|show|reset)\b/i;
const NON_TOPIC = /^(?:h?mm+|huh+|um+|uh+|eh+|meh|ok|okay|yes|no|please|thanks|thank\s+you|never\s?mind|cancel|stop)$/i;

function looksLikeKnowledgeQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (/[{}]/.test(trimmed)) return false;
  if (/^where\s+(?:is|are|am)\b/i.test(trimmed)) return false;
  if (/\?\s*$/.test(trimmed)) return true;
  if (KNOWLEDGE_START.test(trimmed)) return true;
  if (NON_TOPIC.test(trimmed)) return false;
  if (trimmed.split(/\s+/).filter(Boolean).length <= 3) return /^[a-z0-9][a-z0-9 _-]*$/i.test(trimmed);
  return false;
}
