/** Default-deny disclosure allowlist for schema reads (RM-515/517). */
import type { ReportFieldDef } from '../../reportFields';

const CONTACT_OR_PRIVATE_RE = /(?:phone|email|address|postcode|city|country|place|contact|agent|notes?$|maplink|receipt|printdate|counter|pagenumber|pagesize)/i;
const PAY_RE = /(?:castRateCents|castRateUnit|castGuaranteeHours|crewRate|crewRateUnit|crewOtCost|crewDayCost|castRate$|castPer$|rate$|salary|wage|pay)/i;

/** Scopes whose fields are approved for ordinary schema reads. */
const DISCLOSED_SCOPES = new Set([
  'scenes', 'days', 'elements', 'cast', 'categories', 'crew', 'departments',
  'locations', 'production', 'project', 'budget', 'smart', 'violationTypes',
]);

/**
 * Default-deny policy: ordinary schema reads expose public production fields
 * only. Contact details, addresses, private notes, document counters, URLs and
 * personal pay fields are excluded; dedicated Violet answers (cast rate
 * queries, redacted booking drafts) keep their own financial rules.
 */
export function isFieldDisclosed(field: Pick<ReportFieldDef, 'key' | 'scope' | 'link'>): boolean {
  if (!DISCLOSED_SCOPES.has(field.scope)) return false;
  if (field.link) return false;
  if (field.scope === 'document') return false;
  if (CONTACT_OR_PRIVATE_RE.test(field.key)) return false;
  if (field.scope !== 'budget' && PAY_RE.test(field.key)) return false;
  return true;
}

/** True for fields safe to offer in the `@` field picker on a subject. */
export function isFieldAllowedForQuery(field: ReportFieldDef): boolean {
  return isFieldDisclosed(field);
}
