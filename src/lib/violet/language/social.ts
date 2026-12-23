/** Everyday conversational entry detection for Violet (RM-516). */
import { normalizeVioletInput, stripDirectAddress } from './normalize';

export type SocialKind = 'greeting' | 'thanks' | 'identity' | 'capabilities' | 'frustration' | 'out_of_scope';

const GREETING_RE = /^(?:hi|hiya|hello|hey|heya|greetings|good\s+(?:morning|afternoon|evening))(?:[\s,]+(?:violet|there))?[.!)?]*$/i;
const THANKS_RE = /^(?:(?:ok|okay|great|cool|perfect|nice|awesome|excellent)[\s,]+)?(?:thanks|thank\s+you|thx|cheers|appreciate\s+it|much\s+appreciated)(?:[\s,]+(?:violet|again|so\s+much|a\s+lot))?[.!)]*$/i;
const ACK_RE = /^(?:(?:ok|okay)[\s,]+)?(?:cool|great|perfect|nice|awesome|excellent|got\s+it|makes\s+sense|sounds\s+good|alright|fair\s+enough)(?:[\s,]+(?:thanks|thank\s+you))?[.!)]*$/i;
const IDENTITY_RE = /^(?:who\s+are\s+you|what\s+are\s+you|what(?:'s|\s+is)\s+your\s+name|introduce\s+yourself|are\s+you\s+(?:an?\s+)?(?:ai|a\.?i\.?|robot|bot|human|real|chatgpt)|is\s+(?:this|violet|it)\s+(?:an?\s+)?(?:ai|robot|bot)|do\s+you\s+use\s+(?:ai|chatgpt|llm))[.!?]*$/i;
const CAPABILITIES_RE = /^(?:what\s+can\s+(?:you\s+do|i\s+ask(?:\s+you)?|you\s+help\s+with)|what\s+do\s+you\s+do|how\s+(?:can\s+you\s+help(?:\s+me)?|does\s+this\s+work)|commands|help(?:\s+me)?|what\s+do\s+you\s+know|what\s+is\s+this(?:\s+(?:app|screen|page))?|where\s+am\s+i|what\s+is\s+lemon(?:\s+schedule)?)[.!?]*$/i;
const FRUSTRATION_RE = /^(?:(?:this|that|it)(?:'s|\s+is|\s+are)\s+(?:useless|not\s+helping|broken|wrong|terrible|rubbish|no\s+help|not\s+right)|(?:this|that|it)\s+doesn'?t\s+(?:work|help)|you(?:'re|\s+are)\s+(?:useless|not\s+helping|broken|wrong|no\s+help)|i(?:'m|\s+am)\s+frustrated|i\s+don'?t\s+understand|ugh+|come\s+on|seriously|why\s+can'?t\s+you\s+do\s+(?:that|this)|you\s+don'?t\s+understand)[.!?]*$/i;

/**
 * Detect a small-talk/orientation message. Only whole short messages match so
 * ordinary project questions containing “hi” or “thanks” are never captured.
 */
export function detectSocial(raw: string): SocialKind | null {
  const text = stripDirectAddress(normalizeVioletInput(raw)).replace(/[’]/g, "'");
  if (!text) return null;
  if (GREETING_RE.test(text)) return 'greeting';
  if (THANKS_RE.test(text) || ACK_RE.test(text)) return 'thanks';
  if (IDENTITY_RE.test(text)) return 'identity';
  if (CAPABILITIES_RE.test(text)) return 'capabilities';
  if (/^(?:what\s+time\s+is\s+it|what(?:'s|\s+is)\s+the\s+weather(?:\s+like)?|capital\s+of\s+.+|what(?:'s|\s+is)\s+the\s+meaning\s+of\s+life|what(?:'s|\s+is)\s+the\s+best\s+cryptocurrency|who\s+won\s+.+)[.!?]*$/i.test(text)) return 'out_of_scope';
  if (FRUSTRATION_RE.test(text)) return 'frustration';
  return null;
}
