import { getDefaultTheme, type GridCell, type Theme } from '@glideapps/glide-data-grid';
import {
  DEFAULT_GLIDE_HOVER_MODE,
  normalizeGlideHoverMode,
  withGlideHoverMode,
  withGlideRoleSurface,
  type GlideCellRole,
  type GlideHoverMode,
} from '@gabriel/ui-kit/glide-controls';

export { DEFAULT_GLIDE_HOVER_MODE };
export type { GlideHoverMode };

/** Apply a grid's hover policy to its canvas theme (the vendored fork reads
 *  `glideHoverMode` to suppress decorative hover when `none`). */
export function applyGlideHoverMode(theme: Theme, hoverMode?: GlideHoverMode | null, glideCorners?: { left: number; right: number }): Theme {
  const hovered = withGlideHoverMode(theme, normalizeGlideHoverMode(hoverMode));
  return (glideCorners ? { ...hovered, glideCorners } : hovered) as Theme;
}

type Mode = 'light' | 'dark';
export const GLIDE_SELECTION_BG = '#f0f2f6';
export const WORKSPACE_SELECTION_BG = '#e1edff';

const surfaces = {
  light: {
    editable: ['#ffffff', '#fafafa'],
    'read-only': ['#f4f4f5', '#e4e4e7'],
    calculated: ['#eef3f8', '#e3ebf3'],
    structural: ['#f4f4f5', '#f4f4f5'],
  },
  dark: {
    editable: ['#18181b', '#1f1f22'],
    'read-only': ['#1c1c1f', '#27272a'],
    calculated: ['#1f2a36', '#283646'],
    structural: ['#27272a', '#27272a'],
  },
} as const;

/** Leave deliberate tints unmarked so Glide blends selection over them. */
export function paintGlideRole(cell: GridCell, role: GlideCellRole, hovered: boolean, mode: Mode = 'light'): GridCell {
  if (role === 'action' || (role === 'editable' && !hovered) || cell.themeOverride?.bgCell) return cell;
  return withGlideRoleSurface(cell, surfaces[mode][role][hovered ? 1 : 0]) as GridCell;
}

export function createGlideTheme(fontSize: number, mode: Mode = 'light', surface: 'inline' | 'workspace' = 'inline'): Theme {
  const base = getDefaultTheme();
  return {
    ...base,
    accentColor: '#18181b',
    accentFg: '#ffffff',
    accentLight: GLIDE_SELECTION_BG,
    textDark: '#18181b',
    textMedium: '#71717a',
    textLight: '#a1a1aa',
    textBubble: '#18181b',
    bgIconHeader: '#71717a',
    fgIconHeader: '#ffffff',
    textHeader: '#71717a',
    textHeaderSelected: '#ffffff',
    bgCell: surfaces[mode].editable[0],
    bgCellMedium: '#fafafa',
    bgHeader: '#fafafa',
    bgHeaderHasFocus: '#d4d7df',
    bgHeaderHovered: '#f4f4f5',
    bgBubble: '#f4f4f5',
    bgBubbleSelected: '#e4e4e7',
    bgSearchResult: '#fef08a',
    borderColor: '#dfe1e6',
    headerBottomBorderColor: '#d4d4d8',
    drilldownBorder: '#e4e4e7',
    linkColor: '#18181b',
    cellHorizontalPadding: 8,
    cellVerticalPadding: 2,
    headerFontStyle: `600 ${Math.max(10, fontSize - 1)}px`,
    baseFontStyle: `${fontSize}px`,
    markerFontStyle: `500 ${fontSize}px`,
    fontFamily: 'Inter, Roboto, -apple-system, BlinkMacSystemFont, avenir next, avenir, segoe ui, helvetica neue, helvetica, Ubuntu, noto, arial, sans-serif',
    editorFontSize: `${fontSize}px`,
    lineHeight: 1.4,
    ...(mode === 'dark' && {
      accentColor: '#a1a1aa',
      accentFg: '#18181b',
      accentLight: '#303038',
      textDark: '#ffffff',
      textMedium: '#a1a1aa',
      textLight: '#71717a',
      textBubble: '#ffffff',
      textHeader: '#a1a1aa',
      bgIconHeader: '#a1a1aa',
      fgIconHeader: '#27272a',
      bgCellMedium: '#1c1c1f',
      bgHeader: '#27272a',
      bgHeaderHasFocus: '#52525b',
      bgHeaderHovered: '#3f3f46',
      bgBubble: '#27272a',
      bgBubbleSelected: '#3f3f46',
      bgSearchResult: '#422006',
      borderColor: '#424249',
      headerBottomBorderColor: '#52525b',
      drilldownBorder: '#3f3f46',
      linkColor: '#e4e4e7',
    }),
    ...(surface === 'workspace' && (mode === 'dark'
      ? { accentColor: '#83b7ff', accentLight: '#203857', bgHeaderHasFocus: '#274a78', textHeaderSelected: '#101827' }
      : { accentColor: '#2563d9', accentLight: WORKSPACE_SELECTION_BG, bgHeaderHasFocus: '#cde1ff' })),
  };
}

export function dayTimesCellColors(mode: Mode) {
  return mode === 'dark'
    ? { muted: '#a1a1aa', faint: '#71717a', override: '#fbbf24' }
    : { muted: '#52525b', faint: '#71717a', override: '#b45309' };
}
