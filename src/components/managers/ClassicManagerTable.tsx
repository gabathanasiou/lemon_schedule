import React, { useEffect } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { CrewRole, Project } from '../../types';
import type { ManagerFieldDef, ManagerRow, ManagerShellConfig } from '../../lib/managerShell';
import { MT_INPUT, MT_HEADER, MT_CELL, MT_ADD, useManagerTableSizes } from '../../lib/managerTable';

export interface ClassicManagerTableProps {
  config: ManagerShellConfig;
  project: Project;
  category: CrewRole | undefined;
  rows: ManagerRow[];
  locked: boolean;
  flashKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onSelectRow: (key: string) => void;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  tableScrolled: boolean;
  updateRow: (key: string, field: string, value: string) => void;
  commitEdit: () => void;
  registerInput: (key: string, field: string, el: HTMLInputElement | HTMLTextAreaElement | null) => void;
  noteFocus: (key: string, field: string) => void;
  focusNext: (key: string, field: string) => boolean;
  deleteRow: (key: string) => void;
  addNew: () => void;
}

/**
 * Classic editable manager table (roadmap 405 extracted from
 * DatabaseManagerView). Structurally unchanged: the same commit-on-blur
 * inputs, custom field renderers (locations address / nearby pickers),
 * wrapping identity, delete action and footer Add. It shares the workspace's
 * row buffer and selected-record identity across views.
 */
export default function ClassicManagerTable({
  config,
  project,
  category,
  rows,
  locked,
  flashKeys,
  selectedKey,
  onSelectRow,
  scrollRef,
  tableScrolled,
  updateRow,
  commitEdit,
  registerInput,
  noteFocus,
  focusNext,
  deleteRow,
  addNew,
}: ClassicManagerTableProps) {
  const sizes = useManagerTableSizes();

  // Restore the shared selected record by identity when returning from Glide.
  // Mount-only: later row clicks own their own focus/scroll.
  useEffect(() => {
    if (!selectedKey || !scrollRef.current) return;
    const els = Array.from(scrollRef.current.querySelectorAll<HTMLElement>('[data-manager-row]'));
    const target = els.find(el => el.dataset.managerRow === selectedKey);
    target?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderInput = (key: string, field: string, val: string, onChange: (v: string) => void, placeholder?: string, wrap = false, uppercase = false) => {
    const handleKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
      // Tab moves to the next field/cell (committing this one on the blur);
      // with nowhere to go it falls through to the browser's Tab — focus
      // leaves the table and the field still commits.
      if (e.key === 'Tab' && focusNext(key, field)) e.preventDefault();
    };
    // The identity/name field wraps to a second line on long names (auto-sized
    // textarea, same `field-sizing: content` pattern as the day-modal notes).
    if (wrap) {
      return (
        <textarea
          ref={el => registerInput(key, field, el)}
          rows={1}
          data-manager-name=""
          value={val}
          placeholder={placeholder}
          readOnly={locked}
          onChange={e => { const v = e.target.value.replace(/\n/g, ' '); onChange(uppercase ? v.toUpperCase() : v); }}
          onKeyDown={handleKey}
          onFocus={() => noteFocus(key, field)}
          onBlur={commitEdit}
          style={sizes.input}
          className={`${MT_INPUT} [field-sizing:content] resize-none overflow-hidden leading-snug align-middle`}
        />
      );
    }
    return (
      <input
        ref={el => registerInput(key, field, el)}
        type="text"
        value={val}
        placeholder={placeholder}
        readOnly={locked}
        onChange={e => onChange(uppercase ? e.target.value.toUpperCase() : e.target.value)}
        onKeyDown={handleKey}
        onFocus={() => noteFocus(key, field)}
        onBlur={commitEdit}
        style={sizes.input}
        className={MT_INPUT}
      />
    );
  };

  const renderField = (field: ManagerFieldDef, r: ManagerRow, fi: number) => (
    field.render
      ? field.render(r, (f, val) => updateRow(r.key, f, val), locked, { project })
      : renderInput(r.key, field.key, r[field.key] || '', v => updateRow(r.key, field.key, v), field.label, fi === 0, !!field.uppercase)
  );

  return (
    <div ref={scrollRef} className="h-full overflow-auto tab-scroll pb-10">
      {category && rows.length === 0 && (
        <div className="text-xs text-[color:var(--ui-text-faint)] py-8 text-center">
          No {config.nounPlural} in this {config.categorySingular} yet.
        </div>
      )}
      {rows.length > 0 && (
        <table className="w-full manager-table">
          <thead>
            <tr className="bg-[var(--ui-card-bg)]">
              {config.fields.map((f, fi) => (
                <th key={f.key} style={sizes.header} className={`sticky top-0 ${fi === 0 ? `left-0 z-30 ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}` : 'z-10'} bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left ${f.width || ''}`}>{f.label}</th>
              ))}
              <th style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] ${MT_HEADER} text-center w-12`} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr
                key={r.key}
                data-manager-row={r.key}
                data-selected={selectedKey === r.key ? 'true' : undefined}
                style={flashKeys.has(r.key) ? { backgroundColor: '#fee2e2' } : undefined}
                onMouseDownCapture={() => onSelectRow(r.key)}
                onFocusCapture={() => onSelectRow(r.key)}
                className={`group transition-colors ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} hover:bg-[var(--ui-card-hover)] data-[selected=true]:bg-[var(--ui-card-hover)]`}
              >
                {config.fields.map((f, fi) => (
                  <td key={f.key} style={sizes.cell} className={`${fi === 0 ? `sticky left-0 z-10 ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} group-hover:bg-[var(--ui-card-hover)] ${tableScrolled ? 'shadow-[6px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}` : ''} ${MT_CELL}`}>
                    {renderField(f, r, fi)}
                  </td>
                ))}
                <td style={sizes.cell} className={`${MT_CELL} text-center`}>
                  <button title={`Delete ${config.nounSingular}`} onClick={() => deleteRow(r.key)} disabled={locked} className="p-1 rounded-md hover:bg-red-50 transition-colors opacity-40 hover:opacity-100 disabled:opacity-20 disabled:cursor-not-allowed">
                    <Trash2 style={{ width: sizes.icon, height: sizes.icon }} className="text-red-400" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button
        onClick={addNew}
        disabled={!category || locked}
        style={sizes.add}
        className={MT_ADD}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{category ? `Add ${category.label}` : `Add ${config.addNoun}`}</span>
      </button>
    </div>
  );
}
