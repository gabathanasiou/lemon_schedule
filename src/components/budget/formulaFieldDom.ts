/** Small DOM lookups shared by `FormulaField` and its inline-overlay hook. */

export function findFormulaFieldInput(
  wrapper: HTMLElement | null,
): HTMLInputElement | HTMLTextAreaElement | null {
  return wrapper?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ?? null;
}

export function ownerDocActiveElement(el: HTMLElement): Element | null {
  return el.ownerDocument?.activeElement ?? null;
}
