import { lookupIdentityField, parseLookupKey } from './reportLookup';
import { parseCellRefKey, pathExtends, sameCellRefTarget } from './reportTokens';

/**
 * Whether two adjacent raw `{{key}}` token contents are one attached report
 * reference: a lookup identity chip followed by one of its attribute chips, a
 * chained reference extending the previous reference by one navigation hop, or
 * a cellref reference chip followed by its pinned attribute chip.
 *
 * This mirrors the token pair rules in `reportTokens.ts` (`suppressLookupPairs`
 * / `pathExtends` and `suppressCellRefPairs`) without combining unrelated
 * adjacent chips.
 */
export function areReportTokensLinked(left: string, right: string): boolean {
  if (!left || !right) return false;

  const leftLookup = parseLookupKey(left);
  const rightLookup = parseLookupKey(right);
  if (leftLookup || rightLookup) {
    if (!leftLookup || !rightLookup) return false;
    const identity = lookupIdentityField(leftLookup.collection);
    // Only a reference chip (never an attribute chip) can anchor a chain.
    if (!identity || leftLookup.field !== identity) return false;
    if (pathExtends(leftLookup, rightLookup)) return true;
    return leftLookup.collection === rightLookup.collection
      && leftLookup.itemKey === rightLookup.itemKey
      && rightLookup.field !== identity;
  }

  const leftCellRef = parseCellRefKey(left);
  const rightCellRef = parseCellRefKey(right);
  if (!leftCellRef || !rightCellRef) return false;
  if (leftCellRef.field || !rightCellRef.field) return false;
  return sameCellRefTarget(leftCellRef, rightCellRef);
}
