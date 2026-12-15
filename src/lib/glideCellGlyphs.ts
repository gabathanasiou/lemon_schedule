import type { MultiActionFieldTone, MultiActionGlyphIcon, SourceStatusIcon } from './glideCells';

/**
 * Canvas glyph painter for the app's multi-action editable field cell
 * (roadmap 421). Kept apart from `glideCells.ts` like the kit's paint helper
 * so the cell factory/geometry stays small; supports the kit glyph icons plus
 * the app's link / pin / formula / open-schedule marks and source-status icons.
 */

/** Lucide-style stroke paths in a 24×24 viewBox for the source/status marks. */
export type StatusPathCommand =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['O', number, number, number]
  | readonly ['Z'];

export const STATUS_PATHS: Record<SourceStatusIcon, readonly StatusPathCommand[]> = {
  // Calendar days (schedule/plan — never a pin).
  plan: [
    ['M', 4, 5], ['L', 20, 5], ['L', 20, 21], ['L', 4, 21], ['Z'],
    ['M', 4, 10], ['L', 20, 10],
    ['M', 8, 3], ['L', 8, 7],
    ['M', 16, 3], ['L', 16, 7],
    ['O', 8, 14, 0.7], ['O', 12, 14, 0.7], ['O', 16, 14, 0.7],
    ['O', 8, 18, 0.7], ['O', 12, 18, 0.7],
  ],
  // Arrow up (department).
  department: [
    ['M', 5, 12], ['L', 12, 5], ['L', 19, 12],
    ['M', 12, 19], ['L', 12, 5],
  ],
  // Sun (day).
  day: [
    ['O', 12, 12, 4],
    ['M', 12, 2], ['L', 12, 4],
    ['M', 12, 20], ['L', 12, 22],
    ['M', 2, 12], ['L', 4, 12],
    ['M', 20, 12], ['L', 22, 12],
    ['M', 4.93, 4.93], ['L', 6.34, 6.34],
    ['M', 17.66, 17.66], ['L', 19.07, 19.07],
    ['M', 6.34, 17.66], ['L', 4.93, 19.07],
    ['M', 19.07, 4.93], ['L', 17.66, 6.34],
  ],
  // Pencil with baseline (custom value — never a pin).
  custom: [
    ['M', 3.5, 20.5], ['L', 4.8, 15.8], ['L', 16.6, 4], ['L', 20, 7.4],
    ['L', 8.2, 19.2], ['Z'],
    ['M', 14.5, 6.1], ['L', 17.9, 9.5],
    ['M', 13, 21], ['L', 21, 21],
  ],
  // Right arrow (calculated from the next stage in the chain).
  calculated: [
    ['M', 5, 12], ['L', 19, 12],
    ['M', 12, 5], ['L', 19, 12], ['L', 12, 19],
  ],
};

/** Cell theme override for source/status marks. Only `custom` (edited
 *  override) gets a subtle violet wash; plan/department/day/calculated keep
 *  the normal cell background. Returns undefined when no tint applies. */
export interface SourceStatusTheme {
  bgCell?: string;
  bgCellMedium?: string;
  textDark?: string;
}

export function sourceStatusTheme(kind: SourceStatusIcon, dark: boolean): SourceStatusTheme | undefined {
  if (kind !== 'custom') return undefined;
  return dark
    ? { bgCell: '#231d33', bgCellMedium: '#2a2340', textDark: '#f5f3ff' }
    : { bgCell: '#f5f3ff', bgCellMedium: '#ede9fe', textDark: '#18181b' };
}

export function isSourceStatusIcon(icon: MultiActionGlyphIcon): icon is SourceStatusIcon {
  return Object.prototype.hasOwnProperty.call(STATUS_PATHS, icon);
}

function traceStatusPath(ctx: CanvasRenderingContext2D, commands: readonly StatusPathCommand[], x: number, y: number, size: number) {
  const scale = size / 24;
  const px = (v: number) => x + v * scale;
  const py = (v: number) => y + v * scale;
  for (const cmd of commands) {
    if (cmd[0] === 'M') ctx.moveTo(px(cmd[1]), py(cmd[2]));
    else if (cmd[0] === 'L') ctx.lineTo(px(cmd[1]), py(cmd[2]));
    else if (cmd[0] === 'O') {
      ctx.moveTo(px(cmd[1] + cmd[3]), py(cmd[2]));
      ctx.arc(px(cmd[1]), py(cmd[2]), cmd[3] * scale, 0, Math.PI * 2);
    } else ctx.closePath();
  }
}

export function multiIsDark(theme: { bgCell?: string; textDark?: string }): boolean {
  const hex = (theme.bgCell || '').replace('#', '');
  if (hex.length !== 6) return theme.textDark === '#ffffff';
  const value = parseInt(hex, 16);
  const luminance = (0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255;
  return luminance < 0.5;
}

export function multiToneWash(tone: MultiActionFieldTone | undefined, theme: any, dark: boolean): string {
  if (tone === 'danger') return dark ? 'rgba(248,113,113,0.24)' : 'rgba(220,38,38,0.14)';
  if (tone === 'accent') {
    const accent = String(theme.accentColor || '#2563eb');
    return /^#[0-9a-f]{6}$/i.test(accent) ? `${accent}24` : accent;
  }
  if (tone === 'blue') return dark ? 'rgba(96,165,250,0.20)' : 'rgba(37,99,235,0.12)';
  if (tone === 'amber') return dark ? 'rgba(251,191,36,0.20)' : 'rgba(217,119,6,0.14)';
  if (tone === 'violet') return dark ? 'rgba(167,139,250,0.20)' : 'rgba(124,58,237,0.12)';
  return dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.055)';
}

export function multiToneColor(tone: MultiActionFieldTone | undefined, theme: any, dark: boolean, emphasized: boolean): string {
  if (tone === 'danger') return dark ? (emphasized ? '#fca5a5' : '#f87171') : (emphasized ? '#b91c1c' : '#dc2626');
  if (tone === 'accent') return theme.accentColor;
  if (tone === 'blue') return dark ? (emphasized ? '#bfdbfe' : '#60a5fa') : (emphasized ? '#1e40af' : '#2563eb');
  if (tone === 'amber') return dark ? (emphasized ? '#fde68a' : '#fbbf24') : (emphasized ? '#92400e' : '#b45309');
  if (tone === 'violet') return dark ? (emphasized ? '#ddd6fe' : '#a78bfa') : (emphasized ? '#6d28d9' : '#7c3aed');
  if (emphasized) return theme.textDark;
  return theme.textMedium;
}

export function multiGlyphPath(ctx: CanvasRenderingContext2D, icon: MultiActionGlyphIcon, x: number, y: number, size: number, color: string) {
  const c = size / 2;
  const cx = x + c;
  const cy = y + c;
  const light = Math.max(1.25, size / 10);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = light;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (isSourceStatusIcon(icon)) {
    traceStatusPath(ctx, STATUS_PATHS[icon], x, y, size);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (icon === 'formula') {
    ctx.restore();
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `italic 600 ${Math.round(size * 1.2)}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ƒ', cx, cy + 0.5);
    ctx.restore();
    return;
  }
  if (icon === 'link') {
    // Two interlocking chain links (rotated capsules) — distinct from the pin.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 4);
    const capsule = (ox: number) => {
      const rx = Math.max(1, size * 0.12);
      const w = size * 0.42;
      const h = size * 0.46;
      ctx.beginPath();
      ctx.moveTo(ox - w / 2 + rx, -h / 2);
      ctx.lineTo(ox + w / 2 - rx, -h / 2);
      ctx.quadraticCurveTo(ox + w / 2, -h / 2, ox + w / 2, -h / 2 + rx);
      ctx.lineTo(ox + w / 2, h / 2 - rx);
      ctx.quadraticCurveTo(ox + w / 2, h / 2, ox + w / 2 - rx, h / 2);
      ctx.lineTo(ox - w / 2 + rx, h / 2);
      ctx.quadraticCurveTo(ox - w / 2, h / 2, ox - w / 2, h / 2 - rx);
      ctx.lineTo(ox - w / 2, -h / 2 + rx);
      ctx.quadraticCurveTo(ox - w / 2, -h / 2, ox - w / 2 + rx, -h / 2);
      ctx.stroke();
    };
    capsule(-size * 0.16);
    capsule(size * 0.16);
    ctx.beginPath();
    ctx.moveTo(-size * 0.05, 0);
    ctx.lineTo(size * 0.05, 0);
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    return;
  }
  if (icon === 'pin') {
    // Pushpin: top bar, body, needle — reads as "pinned" at 10px.
    ctx.moveTo(cx - size * 0.32, cy - size * 0.22);
    ctx.lineTo(cx + size * 0.32, cy - size * 0.22);
    ctx.lineTo(cx + size * 0.18, cy + size * 0.02);
    ctx.lineTo(cx + size * 0.18, cy + size * 0.18);
    ctx.lineTo(cx - size * 0.18, cy + size * 0.18);
    ctx.lineTo(cx - size * 0.18, cy + size * 0.02);
    ctx.closePath();
    ctx.moveTo(cx, cy + size * 0.18);
    ctx.lineTo(cx, cy + size * 0.42);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (icon === 'open') {
    // Right arrow — "open Schedule" (never a disclosure chevron).
    ctx.moveTo(cx - size * 0.34, cy);
    ctx.lineTo(cx + size * 0.32, cy);
    ctx.moveTo(cx + size * 0.06, cy - size * 0.26);
    ctx.lineTo(cx + size * 0.32, cy);
    ctx.lineTo(cx + size * 0.06, cy + size * 0.26);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (icon === 'plus') {
    ctx.moveTo(cx - size * 0.35, cy);
    ctx.lineTo(cx + size * 0.35, cy);
    ctx.moveTo(cx, cy - size * 0.35);
    ctx.lineTo(cx, cy + size * 0.35);
  } else if (icon === 'trash') {
    const top = y + size * 0.28;
    ctx.moveTo(x + size * 0.16, top);
    ctx.lineTo(x + size * 0.84, top);
    ctx.moveTo(x + size * 0.3, top);
    ctx.lineTo(x + size * 0.34, y + size * 0.14);
    ctx.lineTo(x + size * 0.66, y + size * 0.14);
    ctx.lineTo(x + size * 0.7, top);
    ctx.moveTo(x + size * 0.26, top);
    ctx.lineTo(x + size * 0.32, y + size * 0.86);
    ctx.lineTo(x + size * 0.68, y + size * 0.86);
    ctx.lineTo(x + size * 0.74, top);
  } else if (icon === 'chevron') {
    ctx.moveTo(x + size * 0.35, y + size * 0.24);
    ctx.lineTo(x + size * 0.62, cy);
    ctx.lineTo(x + size * 0.35, y + size * 0.76);
  } else if (icon === 'info') {
    const r = size * 0.42;
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.moveTo(cx, cy - r * 0.12);
    ctx.lineTo(cx, cy + r * 0.55);
    ctx.moveTo(cx, cy - r * 0.52);
    ctx.lineTo(cx, cy - r * 0.46);
  } else if (icon === 'lock' || icon === 'unlock') {
    const bodyY = y + size * 0.48;
    ctx.strokeRect(x + size * 0.22, bodyY, size * 0.56, size * 0.36);
    ctx.beginPath();
    const shackleY = y + size * 0.34;
    const r = size * 0.16;
    if (icon === 'lock') {
      ctx.moveTo(cx - r, bodyY);
      ctx.lineTo(cx - r, shackleY);
      ctx.arc(cx, shackleY, r, Math.PI, 0, false);
      ctx.lineTo(cx + r, bodyY);
    } else {
      ctx.moveTo(cx - r, bodyY);
      ctx.lineTo(cx - r, shackleY);
      ctx.arc(cx, shackleY, r, Math.PI, 0, false);
      ctx.lineTo(cx + r, shackleY + size * 0.08);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, bodyY + size * 0.11);
    ctx.lineTo(cx, bodyY + size * 0.25);
  } else {
    ctx.moveTo(x + size * 0.18, cy);
    ctx.lineTo(x + size * 0.42, y + size * 0.74);
    ctx.lineTo(x + size * 0.84, y + size * 0.28);
  }
  ctx.stroke();
  ctx.restore();
}
