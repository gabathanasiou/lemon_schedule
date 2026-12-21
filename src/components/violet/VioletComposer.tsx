/** Violet composer: controlled input with inline @ mentions, `.` attribute
 * completion and formula mode (RM-522/523). Reuses the kit SearchMenu,
 * report/formula registries and the session as the only write boundary. */
import { useRef, type RefObject } from 'react';
import { inputCls } from '@gabriel/ui-kit';
import Button from '../Button';
import type { Project } from '../../types';
import VioletMentionMenu from './VioletMentionMenu';
import { useVioletMentions } from './useVioletMentions';

export interface VioletComposerProps {
  project: Project;
  scopeKey: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  hint: string;
  disabled?: boolean;
}

export default function VioletComposer({
  project, scopeKey, value, onChange, onSubmit, inputRef, hint, disabled,
}: VioletComposerProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const composer = useVioletMentions({ project, scopeKey, value, onChange, onSubmit, inputRef, disabled });
  const {
    menuRef, menuOpen, menuView, selectMenuItem, closeMenu, handleKeyDown, handleChange, handlePaste,
    error, status, submit, formulaContext,
  } = composer;

  const hintText = error
    || (formulaContext
      ? 'Formula expression — @ references lines, globals and functions; line . offers Qty/Rate/Mult/Total.'
      : hint);

  return (
    <form
      className="border-t border-[color:var(--ui-border)] px-5 py-3 space-y-2"
      onSubmit={event => { event.preventDefault(); submit(); }}
    >
      <label htmlFor="violet-input" className="sr-only">Ask Violet</label>
      <div ref={anchorRef} className="relative flex items-center gap-2">
        <input
          ref={inputRef}
          id="violet-input"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          maxLength={500}
          className={`${inputCls('md')} min-w-0 flex-1`}
          placeholder={formulaContext ? 'e.g. = @Camera days.Qty * 2' : 'Ask Violet…'}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? 'violet-mention-menu' : undefined}
          aria-describedby="violet-input-hint"
        />
        <Button type="submit" variant="primary" disabled={disabled || !value.trim()}>Send</Button>
        <div id="violet-mention-menu" className="contents">
          <VioletMentionMenu
            open={menuOpen}
            view={menuView}
            anchorRef={anchorRef}
            menuRef={menuRef}
            onSelect={selectMenuItem}
            onClose={closeMenu}
          />
        </div>
      </div>
      <div id="violet-input-hint" className={`text-[11px] ${error ? 'text-red-600' : 'text-[color:var(--ui-text-faint)]'}`}>
        {hintText}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </div>
    </form>
  );
}
