import React, { useState } from 'react';
import { RICH_TEXT_STATE_IDLE } from '@gabriel/ui-kit';
import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart } from 'lucide-react';
import { Project, ReportTextStyle } from '../../types';
import { RichTextEditorHandle, RichTextState } from './RichTextEditor';
import { ContentRow, EditorSection } from './reportEditorLayout';
import { InspectorSubGroup, InspectorToggle } from '../inspector';
import { TextStyleMenu, TextStylesModal } from './TextStyleMenu';
import RichTextFormatBar from './RichTextFormatBar';
import ReportSummaryPicker from './ReportSummaryPicker';
import { useReportCtx } from '../../lib/useReportCtx';
import { useActiveDesignId, REPORT_ACTIVE_DESIGN_KEY } from '../../lib/persist';
import { composeSummaryToken } from '../../lib/reportSummary';

// ONE shared rich-text control body for every report surface that edits rich
// text in place (roadmap 191): the Format row (the shared `RichTextFormatBar`)
// + the Style row (named `TextStyleMenu` + paragraph alignment — horizontal
// for both consumers, vertical only for free-table cells). Consumed by the
// designer canvas's inline text blocks (through `BlockEditorContent`) and the
// free-table cell chrome/dock (`CustomCellControls`). The block/cell DATA
// models stay separate — only this control body is shared. A named-style pick
// that carries `onPickStyle` targets object-level `block.textStyle`; without it
// the pick patches the object style directly (cells).

export interface RichTextObjectStyle {
  fontFamily?: string;
  fontSize?: number;
  textStyle?: string;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
}

export type RichTextObjectPatch = RichTextObjectStyle;

export function AlignmentButtons({ value, onChange, disabled }: {
  value: RichTextObjectStyle['align'];
  onChange: (value: NonNullable<RichTextObjectStyle['align']>) => void;
  disabled?: boolean;
}) {
  return (
    <InspectorSubGroup>
      {(['left', 'center', 'right'] as const).map(a => {
        const Icon = a === 'left' ? AlignLeft : a === 'center' ? AlignCenter : AlignRight;
        return <InspectorToggle key={a} label={`Align ${a}`} pressed={(value ?? 'left') === a}
          onChange={() => onChange(a)} icon={<Icon className="size-3" />} disabled={disabled} />;
      })}
    </InspectorSubGroup>
  );
}

interface RichTextControlsProps {
  project: Project;
  /** The live editor instance the controls exec against (the canvas block's
   *  inline editor, or the focused free-table cell's editor). */
  editorRef: React.RefObject<RichTextEditorHandle | null>;
  /** Formatting state at the caret — lights the toggles. */
  active?: RichTextState;
  disabled?: boolean;
  /** Object-level style shown by the pickers when the caret is collapsed. */
  value?: RichTextObjectStyle;
  /** Axes pinned by a named style (text blocks) — passed to the format bar. */
  lockedFormatting?: { bold?: string; italic?: string };
  /** Multi-cell selection with differing object overrides. */
  objectMixed?: { fontFamily?: boolean; fontSize?: boolean };
  /** Format-bar object default patch (block props or cell style). */
  onDefaults: (patch: RichTextObjectPatch) => void;
  /** Style-row object patch: alignment. */
  onStyle: (patch: RichTextObjectPatch) => void;
  /** When set, the named-style pick calls this instead of `onStyle` (text
   *  blocks clear their direct typography on a style pick). */
  onPickStyle?: (id: string) => void;
  /** "Update from selection" (text blocks with direct formatting). */
  onUpdateFromSelection?: () => void;
  /** Show the vertical-align segment (free-table cells). */
  verticalAlign?: boolean;
  /** Persist named-style edits from the styles modal. */
  onSaveTextStyles?: (styles: ReportTextStyle[]) => void;
}

export const RichTextControls: React.FC<RichTextControlsProps> = ({
  project, editorRef, active, disabled, value, lockedFormatting, objectMixed,
  onDefaults, onStyle, onPickStyle, onUpdateFromSelection, verticalAlign, onSaveTextStyles,
}) => {
  const [stylesOpen, setStylesOpen] = useState(false);
  const [editingDesignId] = useActiveDesignId(
    REPORT_ACTIVE_DESIGN_KEY, project.reportDesigns || [], project.activeReportId,
  );
  const activeDesign = project.reportDesigns?.find(d => d.id === editingDesignId) || project.reportDesigns?.[0];
  const reportCtx = useReportCtx(undefined, activeDesign?.reportedScope);
  const rt = active ?? RICH_TEXT_STATE_IDLE;
  const hasSelection = rt.hasSelection;
  const align = value?.align ?? 'left';
  const vAlign = value?.verticalAlign ?? 'top';

  return (
    <>
      <EditorSection label="Format">
        <RichTextFormatBar
          editorRef={editorRef}
          active={rt}
          disabled={disabled}
          defaults={{ fontFamily: value?.fontFamily, fontSize: value?.fontSize }}
          lockedFormatting={lockedFormatting}
          objectMixed={objectMixed}
          onDefaults={onDefaults}
        />
      </EditorSection>
      {reportCtx && editorRef && (
        <EditorSection label="Summary">
          <ReportSummaryPicker
            ctx={reportCtx}
            disabled={!!disabled}
            onSelect={spec => {
              try {
                editorRef.current?.insertToken(composeSummaryToken(spec));
              } catch {
                // invalid descriptor never reaches the editor
              }
            }}
          />
        </EditorSection>
      )}
      <EditorSection label="Paragraph">
          <ContentRow label="Style">
            <TextStyleMenu
              value={hasSelection ? (rt.textStyle || '') : (value?.textStyle || '')}
              project={project}
              disabled={!!disabled}
              editorRef={editorRef}
              hasSelection={hasSelection}
              mixed={hasSelection && !!rt.textStyleMixed}
              onChange={onPickStyle ?? (id => onStyle({ textStyle: id || undefined }))}
              onEdit={() => setStylesOpen(true)}
              onUpdateFromSelection={onUpdateFromSelection}
            />
          </ContentRow>
          <ContentRow label="Align">
            <AlignmentButtons value={align} onChange={a => onStyle({ align: a })} disabled={disabled} />
          {verticalAlign && (
              <InspectorSubGroup>
                {(['top', 'middle', 'bottom'] as const).map(a => {
                  const Icon = a === 'top' ? AlignVerticalJustifyStart : a === 'middle' ? AlignVerticalJustifyCenter : AlignVerticalJustifyEnd;
                  return (
                    <InspectorToggle
                      key={a}
                      label={`Vertical align ${a}`}
                      pressed={vAlign === a}
                      onChange={() => onStyle({ verticalAlign: a })}
                      icon={<Icon className="w-3 h-3" />}
                      disabled={disabled}
                    />
                  );
                })}
              </InspectorSubGroup>
          )}
          </ContentRow>
      </EditorSection>
      <TextStylesModal
        open={stylesOpen}
        project={project}
        onClose={() => setStylesOpen(false)}
        onSave={styles => onSaveTextStyles?.(styles)}
      />
    </>
  );
};

export default RichTextControls;
