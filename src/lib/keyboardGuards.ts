/**
 * Shared keyboard focus guards for Schedule/Calendar global shortcut hooks.
 * Controls, menus, dialogs and modals own their own Tab/Enter/Alt+Arrow
 * behaviour — global row/day shortcuts must stay out of them.
 */
const CONTROL_SELECTOR = [
  'input', 'textarea', 'select', 'button', 'a[href]', 'dialog',
  '[contenteditable=""]', '[contenteditable="true"]',
  '[role="button"]', '[role="menuitem"]', '[role="menu"]', '[role="dialog"]',
  '[role="combobox"]', '[role="listbox"]', '[role="textbox"]', '[role="option"]',
  '[role="tab"]', '.ui-modal', '[data-ui-fixed]', '[data-modal-stack]',
].join(', ');

export function isControlOrModalTarget(el: EventTarget | null): boolean {
  const target = el as HTMLElement | null;
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest(CONTROL_SELECTOR);
}

/** True for editable text fields (native inputs/textareas/contenteditable). */
export function isEditableTextTarget(el: EventTarget | null): boolean {
  const target = el as HTMLElement | null;
  if (!target) return false;
  const tag = target.tagName;
  const editable = tag === 'INPUT' || tag === 'TEXTAREA' || !!target.isContentEditable;
  if (!editable) return false;
  return !(target as HTMLInputElement).readOnly;
}

/** Controls that own Tab — never intercept Tab there. */
export function isTabBlockedTarget(el: EventTarget | null): boolean {
  return isControlOrModalTarget(el);
}

/** Controls/editable fields that own Enter/Alt+Arrow/Delete shortcuts. */
export function isShortcutBlockedTarget(el: EventTarget | null): boolean {
  return isEditableTextTarget(el) || isControlOrModalTarget(el);
}

const MODAL_OR_MENU_SELECTOR = [
  'dialog', '[role="dialog"]', '[role="menu"]', '[role="menuitem"]',
  '[role="combobox"]', '[role="listbox"]', '[role="textbox"]', '[role="option"]',
  '.ui-modal', '[data-ui-fixed]', '[data-modal-stack]',
].join(', ');

/** Dialogs/menus/modals that own arrow/Enter/Escape behaviour. */
export function isModalOrMenuTarget(el: EventTarget | null): boolean {
  const target = el as HTMLElement | null;
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest(MODAL_OR_MENU_SELECTOR);
}

/** Plain selection arrows/Enter: stay out of editable fields and modal/menu surfaces,
 *  but remain usable while focus rests on an ordinary toolbar/tab button. */
export function isNavigationBlockedTarget(el: EventTarget | null): boolean {
  return isEditableTextTarget(el) || isModalOrMenuTarget(el);
}
