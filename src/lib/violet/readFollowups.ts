/** Pure continuation helpers for Violet reads (RM-520). Keeps follow-up
 * grammar out of the session monolith and validates subjects strictly. */
import type { Project } from '../../types';
import type { VioletReadQuery } from './query/types';
import { resolveCategoryWord } from './references';
import { resolveDepartmentName } from './queries';

const WEEKDAY = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)';
const DATE_SUBJECT_RE = new RegExp(
  `^(?:day\\s+\\d{1,3}|(?:the\\s+)?day\\s+(?:after\\s+tomorrow|before\\s+yesterday)|(?:next|last|this)\\s+${WEEKDAY}|today|tomorrow|yesterday|${WEEKDAY}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\/-]\\d{1,2})$`,
  'i',
);

export function isDateSubject(subject: string): boolean {
  return DATE_SUBJECT_RE.test(subject.trim().replace(/[?!.]+$/g, ''));
}

export function lastReadDateRef(query: VioletReadQuery | undefined): string | undefined {
  if (!query) return undefined;
  if ('dateRef' in query && query.dateRef) return query.dateRef;
  if ('filter' in query && query.filter?.dayDate) return query.filter.dayDate;
  if ('filter' in query && query.filter?.dayRef) return query.filter.dayRef;
  return undefined;
}

function roleMatches(project: Project, subject: string): boolean {
  const phrase = subject.trim().toLowerCase();
  const compact = phrase.replace(/[^a-z0-9]/g, '');
  return (project.crewRoles || []).some(role =>
    role.label.trim().toLowerCase() === phrase || role.key.toLowerCase() === phrase || role.key.toLowerCase() === compact);
}

/** Continue the same day/attribute query when the subject is a date or subject group. */
export function continueDaySubject(dateRef: string, rawSubject: string, project: Project): VioletReadQuery | null {
  const subject = rawSubject.trim().replace(/[?!.]+$/g, '').replace(/^the\s+/i, '').trim();
  if (!subject) return null;
  const lower = subject.toLowerCase();
  if (/^(?:cast|crew|scenes)$/.test(lower)) {
    return { kind: 'dayAttr', dateRef, attr: lower as 'cast' | 'crew' | 'scenes' };
  }
  const category = resolveCategoryWord(project, subject);
  if (category || /^elements?$/i.test(subject)) {
    return { kind: 'dayElements', dateRef, category: category || 'element' };
  }
  if (roleMatches(project, subject)) return { kind: 'roleLookup', role: subject, dateRef };
  return null;
}

/** Validate a follow-up subject against the last structured read query. */
export function continueReadQuery(last: VioletReadQuery, rawSubject: string, project: Project): VioletReadQuery | null {
  const subject = rawSubject.trim().replace(/[?!.]+$/g, '').replace(/^the\s+/i, '').trim();
  if (!subject) return null;
  const dateLike = isDateSubject(subject);
  const dateRef = lastReadDateRef(last);

  if (last.kind === 'daySummary' || last.kind === 'dayAttr') {
    if (dateLike) return { ...last, dateRef: subject };
    if (dateRef) return continueDaySubject(dateRef, subject, project);
    return null;
  }
  if (last.kind === 'dayElements') {
    if (dateLike) return { ...last, dateRef: subject };
    if (dateRef && /^(?:cast|crew|scenes)$/i.test(subject)) {
      return { kind: 'dayAttr', dateRef, attr: subject.toLowerCase() as 'cast' | 'crew' | 'scenes' };
    }
    const category = resolveCategoryWord(project, subject);
    if (category || /^elements?$/i.test(subject)) return { ...last, category: category || 'element' };
    if (dateRef && roleMatches(project, subject)) return { kind: 'roleLookup', role: subject, dateRef };
    return null;
  }
  if (last.kind === 'sceneRecord') {
    const sceneMatch = /^scene\s+#?([A-Za-z0-9.~-]+)$/i.exec(subject);
    if (sceneMatch) return { ...last, number: sceneMatch[1] };
    return null;
  }
  if (last.kind === 'castRecord') {
    const castMatch = /^cast\s+#?(\d{1,4})$/i.exec(subject);
    if (castMatch) return { ...last, id: castMatch[1] };
    if (roleMatches(project, subject)) return { kind: 'roleLookup', role: subject, ...(dateRef ? { dateRef } : {}) };
    return null;
  }
  if (last.kind === 'elementRecord') {
    const elementMatch = /^(cast(?:\s+members?)?|props?|sets?|vehicles?|wardrobe|makeup(?:\\s*(?:&|and)\\s*hair)?|hair|sfx|vfx|sound|music|stunts?|weapons?|greenery|art\s+dept|art\s+department|background\s+actors?|extras?|animals?(?:\s*(?:&|and)\\s*wranglers?)?|wranglers?|custom)\s+(.+)$/i.exec(subject);
    if (elementMatch) return { ...last, category: elementMatch[1], token: elementMatch[2] };
    return null;
  }
  if (last.kind === 'roleLookup') {
    if (roleMatches(project, subject)) return { kind: 'roleLookup', role: subject, ...(last.dateRef ? { dateRef: last.dateRef } : {}) };
    if (dateRef) {
      const daySubject = continueDaySubject(dateRef, subject, project);
      if (daySubject) return daySubject;
    }
    return null;
  }
  if (last.kind === 'departmentRoster') {
    const cleaned = subject.replace(/\s+(?:department|dept)$/i, '').trim();
    const resolution = resolveDepartmentName(project, cleaned);
    if (resolution.kind !== 'not_found') return { kind: 'departmentRoster', department: cleaned, ...(last.dateRef ? { dateRef: last.dateRef } : {}) };
    if (dateRef) {
      const daySubject = continueDaySubject(dateRef, subject, project);
      if (daySubject) return daySubject;
    }
    return null;
  }
  if (last.kind === 'count' || last.kind === 'aggregate' || last.kind === 'ordinal' || last.kind === 'most') {
    if (dateLike) {
      const existing = 'filter' in last ? last.filter : undefined;
      return { ...last, filter: { ...(existing || {}), dayRef: subject } } as VioletReadQuery;
    }
    return null;
  }
  return null;
}
