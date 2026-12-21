/** Everyday conversational entry detection for Violet (RM-516). */
import { normalizeVioletInput, stripDirectAddress } from './normalize';

export type SocialKind = 'greeting' | 'thanks' | 'identity' | 'capabilities' | 'frustration';

const GREETING_RE = /^(?:hi|hiya|hello|hey|heya|greetings|good\s+(?:morning|afternoon|evening))(?:[\s,]+(?:violet|there))?[.!)?]*$/i;
const THANKS_RE = /^(?:(?:ok|okay|great|cool|perfect|nice|awesome|excellent)[\s,]+)?(?:thanks|thank\s+you|thx|cheers|appreciate\s+it|much\s+appreciated)(?:[\s,]+(?:violet|again|so\s+much|a\s+lot))?[.!)]*$/i;
const IDENTITY_RE = /^(?:who\s+are\s+you|what\s+are\s+you|what(?:'s|\s+is)\s+your\s+name|introduce\s+yourself)[.!?]*$/i;
const CAPABILITIES_RE = /^(?:what\s+can\s+(?:you\s+do|i\s+ask(?:\s+you)?|you\s+help\s+with)|what\s+do\s+you\s+do|how\s+(?:can\s+you\s+help(?:\s+me)?|does\s+this\s+work)|commands|help(?:\s+me)?|what\s+do\s+you\s+know|what\s+is\s+this(?:\s+(?:app|screen|page))?|where\s+am\s+i|what\s+is\s+lemon(?:\s+schedule)?)[.!?]*$/i;
const FRUSTRATION_RE = /^(?:(?:this|that|you(?:'re|\s+are))\s+(?:is\s+|are\s+)?(?:useless|not\s+helping|broken|wrong|terrible|rubbish|no\s+help)|ugh+|come\s+on|seriously|why\s+can'?t\s+you\s+do\s+(?:that|this)|you\s+don'?t\s+understand|never\s*mind\s+then)[.!?]*$/i;

/**
 * Detect a small-talk/orientation message. Only whole short messages match so
 * ordinary project questions containing “hi” or “thanks” are never captured.
 */
export function detectSocial(raw: string): SocialKind | null {
  const text = stripDirectAddress(normalizeVioletInput(raw)).replace(/[’]/g, "'");
  if (!text) return null;
  if (GREETING_RE.test(text)) return 'greeting';
  if (THANKS_RE.test(text)) return 'thanks';
  if (IDENTITY_RE.test(text)) return 'identity';
  if (CAPABILITIES_RE.test(text)) return 'capabilities';
  if (FRUSTRATION_RE.test(text)) return 'frustration';
  return null;
}
