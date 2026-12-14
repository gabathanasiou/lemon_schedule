/**
 * Stable DOM anchors for agents (Playwright MCP / e2e / playwright-cli).
 * One source of truth — never scatter testid literals through components.
 * Prefer role/label/text queries first (Testing Library guidance); these are
 * for nodes that are otherwise hard to target: daybreak rows, palette items.
 */
export const TEST_IDS = {
  /** Root of a stripboard day (drop context for drag debugging). */
  stripboardDay: 'stripboard-day',
  /** Sortable daybreak row (both footer and next-day header). */
  daybreakRow: 'daybreak-row',
  /** "End of Day #N" footer row of a section. */
  sectionFooter: 'section-footer',
  /** "START OF DAY N" header row (contains the base call-time input). */
  nextDayHeader: 'next-day-header',
  /** Ribbon palette drag source button (sets dataTransfer 'text/field'). */
  paletteItem: 'palette-item',
  /** New-cast naming modal body (name each newly added cast member). */
  newCastNameModal: 'new-cast-name-modal',
  /** One pending cast entry inside the naming modal. */
  newCastNameRow: 'new-cast-name-row',
  /** Name input of a pending cast entry. */
  newCastNameInput: 'new-cast-name-input',
  /** Per-entry undo (remove) button of a pending cast entry. */
  newCastNameUndo: 'new-cast-name-undo',
  /** Board-ID guidance notice shown when a typed NAME created cast (roadmap 228). */
  newCastNameNotice: 'new-cast-name-notice',
  /** Reports-designer canvas scroll container (block tree drop surface). */
  reportCanvas: 'report-canvas',
  /** The white report page inside the designer canvas. */
  reportPage: 'report-page',
  /** Script sub-tab root (roadmap 123 Phase 1). */
  scriptView: 'script-view',
  /** One scene section inside the Script sub-tab / preview pane. */
  scriptScene: 'script-scene',
  /** Portable scene script pane (roadmap 132 Part A). */
  scriptPane: 'script-pane',
  /** Hover badge over a script tag span (roadmap 136). */
  scriptTagBadge: 'script-tag-badge',
  /** Scene cut modal body (roadmap 132 Part C). */
  sceneCutModal: 'scene-cut-modal',
  /** Shared scene duplicate modal body (roadmap 132 Part D). */
  sceneDuplicateModal: 'scene-duplicate-modal',
  /** Split Manager modal body (roadmap 132 Part E). */
  splitManagerModal: 'split-manager-modal',
  /** Move-break modal body (roadmap 132 Part E). */
  splitBreakModal: 'split-break-modal',
  /** Script-map integrity audit modal body (roadmap 135). */
  scriptIntegrityModal: 'script-integrity-modal',
  /** Toolbar razor (cut) tool toggle in the Breakdown toolbar. */
  scriptMenuTrigger: 'script-menu-trigger',
  scriptCutToggle: 'script-cut-toggle',
  /** Desktop razor bar following the pointer over the script. */
  scriptCutLine: 'script-cut-line',
  /** Touch razor bar (draggable) + its Cut button. */
  scriptCutBar: 'script-cut-bar',
  scriptCutButton: 'script-cut-button',
  /** Hoverable junction between two split scenes (reveals Merge). */
  scriptCutHandle: 'script-cut-handle',
  /** Persistent shared-save conflict banner + recovery actions (roadmap 383). */
  onlineConflictBanner: 'online-conflict-banner',
  onlineConflictExportLocal: 'online-conflict-export-local',
  onlineConflictExportServer: 'online-conflict-export-server',
  onlineConflictRefresh: 'online-conflict-refresh',
  onlineConflictLoadLatest: 'online-conflict-load-latest',
} as const;