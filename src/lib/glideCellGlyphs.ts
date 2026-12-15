import type { KitGlyphTone } from '@gabriel/ui-kit/glide-controls';
import type { MultiActionGlyphIcon } from './glideCells';

/**
 * Canvas glyph painter for the app's multi-action editable field cell
 * (roadmap 421). Kept apart from `glideCells.ts` like the kit's paint helper
 * so the cell factory/geometry stays small; supports the kit glyph icons plus
 * the app's link / pin / formula / open-schedule marks.
 */

export function multiIsDark(theme: { bgCell?: string; textDark?: string }): boolean {
  const hex = (theme.bgCell || '').replace('#', '');
  if (hex.length !== 6) return theme.textDark === '#ffffff';
  const value = parseInt(hex, 16);
  const luminance = (0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255;
  return luminance < 0.5;
}

export function multiToneWash(tone: KitGlyphTone | undefined, theme: any, dark: boolean): string {
  if (tone === 'danger') return dark ? 'rgba(248,113,113,0.24)' : 'rgba(220,38,38,0.14)';
  if (tone === 'accent') {
    const accent = String(theme.accentColor || '#2563eb');
    return /^#[0-9a-f]{6}$/i.test(accent) ? `${accent}24` : accent;
  }
  return dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.055)';
}

export function multiToneColor(tone: KitGlyphTone | undefined, theme: any, dark: boolean, emphasized: boolean): string {
  if (tone === 'danger') return dark ? (emphasized ? '#fca5a5' : '#f87171') : (emphasized ? '#b91c1c' : '#dc2626');
  if (tone === 'accent') return theme.accentColor;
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
