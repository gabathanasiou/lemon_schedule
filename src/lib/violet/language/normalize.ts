/** Deterministic input normalization for Violet (RM-511/516).
 *
 * Normalization for understanding never changes stored project data. Write
 * rules are matched against the lightly normalized text only; read rules may
 * additionally use contraction, wrapper and context-specific number-word
 * expansion. Literal payloads (notes, announcements) are extracted from the
 * lightly normalized original so punctuation and wording survive. */

export const VIOLET_MAX_INPUT = 500;

/** Whitespace/apostrophe normalisation that preserves symbol case and offsets. */
export function normalizeVioletInput(raw: string): string {
  return String(raw ?? '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove direct address (“Violet, …”) without touching a cast name. */
export function stripDirectAddress(text: string): string {
  return text.replace(/^violet\s*[,:]\s*/i, '').trim();
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bwhats\b/gi, "what's"],
  [/\bwhos\b/gi, "who's"],
  [/\bwheres\b/gi, "where's"],
  [/\bwhens\b/gi, "when's"],
  [/\bthats\b/gi, "that's"],
  [/\bheres\b/gi, "here's"],
  [/\btheres\b/gi, "there's"],
  [/\bdont\b/gi, "don't"],
  [/\bdoesnt\b/gi, "doesn't"],
  [/\bdidnt\b/gi, "didn't"],
  [/\bcant\b/gi, "can't"],
  [/\bwont\b/gi, "won't"],
  [/\bisnt\b/gi, "isn't"],
  [/\barent\b/gi, "aren't"],
  [/\bwasnt\b/gi, "wasn't"],
  [/\bwerent\b/gi, "weren't"],
  [/\bshouldnt\b/gi, "shouldn't"],
  [/\bcouldnt\b/gi, "couldn't"],
  [/\bwouldnt\b/gi, "wouldn't"],
  [/\bhavent\b/gi, "haven't"],
  [/\bhasnt\b/gi, "hasn't"],
];

export function expandContractions(text: string): string {
  let out = text;
  for (const [re, replacement] of CONTRACTIONS) out = out.replace(re, replacement);
  return out;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90, hundred: 100,
};

const ORDINAL_DAY: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4,
  fifth: 5, '5th': 5, sixth: 6, '6th': 6, seventh: 7, '7th': 7, eighth: 8, '8th': 8,
  ninth: 9, '9th': 9, tenth: 10, '10th': 10, eleventh: 11, '11th': 11, twelfth: 12, '12th': 12,
};

function numberWordValue(raw: string): number | null {
  const words = raw.trim().toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return null;
  let total = 0;
  let current = 0;
  for (const word of words) {
    const value = NUMBER_WORDS[word];
    if (value === undefined) return null;
    if (value === 100) current = (current || 1) * 100;
    else current += value;
  }
  total += current;
  return total;
}

const NUMBER_WORD_PATTERN = '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)';
/** Context-specific number and ordinal words for read requests only. */
export function expandReadNumbers(text: string): string {
  let out = text;
  // “day two”, “scene twelve”, “cast five”, “prop seven”, “day twenty one”.
  const nounRe = new RegExp(`\\b(day|days|scene|scenes|cast|prop|props|set|sets|vehicle|vehicles|wardrobe)(\\s+)(${NUMBER_WORD_PATTERN}(?:[\\s-]${NUMBER_WORD_PATTERN})?)\\b`, 'gi');
  out = out.replace(nounRe, (match, noun: string, space: string, phrase: string) => {
    const value = numberWordValue(phrase);
    return value != null ? `${noun}${space}${value}` : match;
  });
  // “2nd day”, “first day”, “the second day” — but not “first day for cast 1”.
  out = out.replace(/(?<![\w-])(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|eleventh|11th|twelfth|12th)\s+day\b(?!\s+(?:for|of)\s+(?:cast|crew|prop|props|set|sets|vehicle|vehicles|wardrobe|element|elements)\b)/gi, (match, ordinal: string) => {
    const value = ORDINAL_DAY[ordinal.toLowerCase()];
    return value != null ? `day ${value}` : match;
  });
  out = out.replace(/\bday\s+#?(\d{1,3})(?:st|nd|rd|th)?\b/gi, (_match, n: string) => `day ${Number(n)}`);
  return out;
}

/** Remove safe conversational read wrappers while keeping explicit commands. */
export function unwrapReadWrappers(text: string): string {
  let out = text.trim();
  // Trailing politeness is request framing, not part of the question.
  out = out.replace(/[\s,]+(?:please|pls|kindly|thanks|thank\s+you)[.!?]*$/i, '').trim();
  // Greeting / thanks conversation openers: “Hi, who is working…”, “Thanks, …”.
  for (let i = 0; i < 2; i += 1) {
    const next = out.replace(
      /^(?:(?:hi|hello|hey|hiya|greetings|good\s+(?:morning|afternoon|evening))(?:\s+violet)?|(?:thanks|thank\s+you|cheers)(?:\s+violet)?)[\s,!]+/i,
      '',
    ).trim();
    if (next === out) break;
    out = next;
  }
  // “I want to know …” / “I'd like to know …”
  out = out.replace(/^(?:i\s+(?:want|would\s+like|'?d\s+like)\s+to\s+know|i\s+was\s+wondering|i'm\s+wondering)\s+/i, '').trim();
  // “tell me …” when followed by an interrogative/command (not “tell me about X”).
  out = out.replace(/^tell\s+me\s+(?=(?:who|what|which|when|where|how|is|are|was|were|do|does|did|can|could|show|list|rank|compare|give)\b)/i, '').trim();
  // “show me who/what/which/when/where/how …” (keep “show me cast rates” intact).
  out = out.replace(/^show\s+me\s+(?=(?:who|what|which|when|where|how)\b)/i, '').trim();
  return out;
}

/** Read-only text candidate: contractions, wrappers, number words, sentence punctuation. */
export function readerText(text: string): string {
  let out = expandContractions(stripDirectAddress(text));
  out = unwrapReadWrappers(out);
  out = expandReadNumbers(out);
  // Common closed compounds and missing-apostrophe possessives in read asks.
  out = out.replace(/\bdaybreak\b/gi, 'day break');
  out = out.replace(/\bday\s+(\d{1,3})s\b/gi, (_match, n: string) => `day ${n}'s`);
  // Allow trailing full stops / exclamation marks; keep a question mark.
  out = out.replace(/[.!;,]+$/g, '').replace(/\?+$/g, '?').trim();
  return out;
}
