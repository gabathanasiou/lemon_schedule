/** Headless typed-mention model (RM-517/522). Suggestions carry canonical
 * identities; readable `@namespace:token` text is only a discovery aid. */
import type { VioletSubjectRef } from '../bindings';

export type MentionNamespace =
  | 'day' | 'scene' | 'cast' | 'prop' | 'set' | 'element' | 'crew'
  | 'role' | 'dept' | 'location' | 'line' | 'account' | 'global' | 'field';

export interface MentionSuggestion {
  namespace: MentionNamespace;
  kind: VioletSubjectRef['kind'];
  /** Canonical target identity in that kind's namespace. */
  id: string;
  label: string;
  /** Compact typed token shown after `@` for explicit entry. */
  token: string;
  group: string;
  detail?: string;
  category?: string;
  extra?: Record<string, string>;
}

export interface MentionFieldSuggestion {
  scope: string;
  key: string;
  label: string;
  group: string;
  scopedId: string;
}
