/** Conversation controls parsed before broad prefix stripping (RM-512).
 *
 * An interrogative such as “can you confirm?” or “ok?” is a question, never
 * authorization. Denials, cancels and hesitation disarm pending proposals. */
import { stripDirectAddress } from './normalize';

export type ControlKind = 'confirm' | 'deny' | 'cancel' | 'hesitate' | 'question';

const QUESTION_PATTERNS: RegExp[] = [
  /^(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:confirm|apply|do\s+(?:it|that)|go\s+ahead|proceed|make\s+(?:the|that)\s+change)\b/i,
  /^(?:should|shall|do)\s+(?:i|we|you)\s+(?:confirm|apply|do\s+(?:it|that)|go\s+ahead|proceed|want\s+me\s+to\s+(?:confirm|apply|do\s+(?:it|that)))\b/i,
  /^(?:is|are)\s+(?:that|this|it)\s+(?:ok|okay|right|fine|confirmed|applied)\b/i,
  /^(?:ok|okay|yes|yeah|yep|yup|sure|confirm|confirmed|right|really)\s*\?+$/i,
  /^(?:confirm|apply|go\s+ahead|do\s+it|cancel|stop|wait)\s*\?+$/i,
  /^(?:are\s+you\s+sure|do\s+you\s+mean|what\s+do\s+you\s+think)\b.*\?*$/i,
];

const CONFIRM_RE = /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed)(?:[\s,]*(?:please|go\s+ahead|do\s+it|apply(?:\s+it)?|proceed|confirm))?|do\s+it|go\s+ahead|apply(?:\s+it)?|proceed)(?:[\s,]*(?:please|thanks|thank\s+you))?[.!]*$/i;

const DENY_RE = /^(?:please\s+)?(?:(?:no|nope|nah)(?:[\s,]*(?:thanks|thank\s+you|please|thanks\s+anyway|cancel|stop|don'?t|do\s+not(?:\s+do\s+(?:it|that))?|wait))*|(?:don'?t|do\s+not)(?:\s+(?:do\s+(?:it|that)|apply(?:\s+it)?|go\s+ahead|proceed|change\s+(?:it|that)))?|(?:i\s+)?(?:don'?t|do\s+not)\s+want\s+to|not\s+now|not\s+yet|keep\s+it|wait[\s,]+no|no[\s,]+wait|(?:actually\s*,?\s*)?no\b(?:[\s,].*)?)[.!]*$/i;

const CANCEL_RE = /^(?:please\s+)?(?:(?:cancel|stop|abort|discard|scrap|scratch)(?:\s+(?:it|that|please|now|this))*|never\s*[- ]?mind(?:\s+then)?|forget\s+(?:it|that)|leave\s+it|no\s+cancel|cancel\s+please)[.!]*$/i;

const HESITATE_RE = /^(?:please\s+)?(?:wait(?:\s+(?:a\s+)?(?:minute|second|sec|moment))?(?:[\s,]+please)?|hold\s+on(?:\s+(?:a\s+)?(?:minute|second|sec|moment))?(?:[\s,]+please)?|one\s+moment|(?:give\s+me\s+)?(?:a\s+)?(?:second|sec|moment)|let\s+me\s+think|wait\s+please)[.!?]*$/i;

/** Parse a whole-message conversational control, or null when it is a request. */
export function parseConversationControl(raw: string): ControlKind | null {
  const text = stripDirectAddress(String(raw ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim());
  if (!text) return null;
  // Interrogative controls never authorize or cancel a write. A question mark
  // on an otherwise-confirm/deny phrase ('yes please?', 'yes?!') is a question
  // without turning every ordinary question into a control.
  if (QUESTION_PATTERNS.some(re => re.test(text))) return 'question';
  const questionStripped = text.replace(/[.!?]+$/g, '').trim();
  if (text.includes('?') && (
    CONFIRM_RE.test(questionStripped)
    || HESITATE_RE.test(questionStripped)
    || CANCEL_RE.test(questionStripped)
    || DENY_RE.test(questionStripped)
  )) return 'question';
  const bare = text.replace(/[.!]+$/g, '').trim();
  if (CONFIRM_RE.test(bare)) return 'confirm';
  if (HESITATE_RE.test(bare)) return 'hesitate';
  if (CANCEL_RE.test(bare)) return 'cancel';
  if (DENY_RE.test(bare)) return 'deny';
  return null;
}

/** Does a phrase begin like an edit/write request (used for refusal reasons)? */
export function looksLikeWriteRequest(text: string): boolean {
  const stripped = text.trim().replace(/^(?:please\s+|pls\s+)?(?:don'?t\s+|do\s+not\s+|never\s+)?/i, '');
  return /^(?:set|change|update|move|reschedule|put|schedule|add|put|write|create|prepare|draft|link|assign|delete|remove|duplicate|swap|mark|copy|shift|rename|apply|confirm|go ahead)\b/i.test(stripped);
}
