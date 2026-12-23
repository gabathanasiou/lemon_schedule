/** Simple soft ticks for Glide cell change flashes (stereo-panned by cell position). Synthesized locally
 *  (no assets/network), unlocked on the first user gesture, persistent mute. */
const STORAGE_KEY = 'lemon-glide-sound';
let ctx: AudioContext | undefined;
let master: GainNode | undefined;
let enabled = true;
try { enabled = localStorage.getItem(STORAGE_KEY) !== '0'; } catch { /* ignore */ }
let lastAt = 0;

function ensureContext(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 1.6;
      master.connect(ctx.destination);
    }
    return ctx;
  } catch { return null; }
}

function unlock(): void {
  if (typeof window === 'undefined') return;
  window.removeEventListener('pointerdown', unlock);
  window.removeEventListener('keydown', unlock);
  ensureContext();
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, peak: number, pan = 0) {
  const ac = ensureContext();
  if (!ac || !master) return;
  const start = ac.currentTime + at;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  if (typeof ac.createStereoPanner === 'function') {
    const panner = ac.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), start);
    osc.connect(gain).connect(panner).connect(master);
  } else {
    osc.connect(gain).connect(master);
  }
  osc.start(start);
  osc.stop(start + dur + 0.05);
}

export function isGlideSoundOn(): boolean { return enabled; }

export function toggleGlideSound(): boolean {
  enabled = !enabled;
  try { localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch { /* ignore */ }
  if (enabled) playFlashTick();
  return enabled;
}

/** One short mechanical tap when a Violet reply arrives. */
export function playVioletMessage(): void {
  if (!enabled) return;
  tone(420, 0, 0.04, 'triangle', 0.08);
  tone(210, 0, 0.03, 'square', 0.02);
}

/** A lighter, crisper single tick when a reply card lands. */
export function playVioletCard(): void {
  if (!enabled) return;
  tone(960, 0, 0.025, 'triangle', 0.05);
  tone(480, 0, 0.02, 'square', 0.014);
}

/** One soft warm note per flash wave, throttled so fast ripples form a gentle roll. */
export function playFlashTick(pan = 0): void {
  if (!enabled) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastAt < 32) return;
  lastAt = now;
  // Simple soft tick: no melody — a short rounded tap with a subtle body.
  const clampedPan = Math.max(-0.85, Math.min(0.85, pan));
  const edgeGain = 1 - Math.abs(clampedPan) * 0.12;
  tone(760, 0, 0.045, 'sine', 0.08 * edgeGain, clampedPan);
  tone(190, 0, 0.05, 'triangle', 0.022 * edgeGain, clampedPan);
}
