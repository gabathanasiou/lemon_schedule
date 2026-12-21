import type { Project } from '../../types';
import type { DateResolution } from './dates';
import type { CardAction } from './cards';
import type { ElementReference } from './references';
import type { VioletReply, VioletScope } from './types';

/** Host boundary used by the extracted explanation answer builders. */
export interface VioletExplainHost {
  currentScope(): { scope: VioletScope; key: string; project: Project | null };
  answer(text: string, extra?: Partial<VioletReply>): VioletReply;
  unavailable(text: string, extra?: Partial<VioletReply>): VioletReply;
  invalid(text: string, extra?: Partial<VioletReply>): VioletReply;
  resolveDateRef(raw: string, options?: { remember?: boolean; thatDay?: string }): DateResolution;
  getLastDayDate?(): string | undefined;
  rememberDay?(date: string): void;
  explainDate(raw?: string): { date: string } | { reply: VioletReply };
  answerNoDay(project: Project, date: string): VioletReply;
  dayActions(date: string): CardAction[];
  reviewAction(label: string, place: string): CardAction;
  resolveQueryElement(phrase: string): ElementReference | VioletReply;
  isVioletReply(value: ElementReference | VioletReply): value is VioletReply;
}
