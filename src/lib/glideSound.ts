/** Tiny warm scale ticks for Glide cell change flashes. Synthesized locally
 *  (no assets/network), unlocked on the first user gesture, persistent mute. */
const STORAGE_KEY = 'lemon-glide-sound';
let ctx: AudioContext | undefined;
let master: GainNode | undefined;
let enabled = true;
try { enabled = localStorage.getItem(STORAGE_KEY) !== '0'; } catch { /* ignore */ }
const ROOT = 261.63;
// Gentle I–IV–V walking tones, an octave rise then gentle return — warm, never shrill.
const STEPS: Array<{ root: number; tones: number[] }> = [
  { root: 0, tones: [0, 4, 7] }, { root: 5, tones: [0, 4, 7] }, { root: 7, tones: [0, 4, 7] },
  { root: 12, tones: [0, 4, 7] }, { root: 17, tones: [0, 4, 7] }, { root: 12, tones: [7, 4, 0] },
];
let step = 0;
let voicing = 0;
let lastAt = 0;

function ensureContext(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 0.9;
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

function tone(freq: number, at: number, dur: number, type: OscillatorType, peak: number) {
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
  osc.connect(gain).connect(master);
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

/** One soft warm note per flash wave, throttled so fast ripples form a gentle roll. */
export function playFlashTick(): void {
  if (!enabled) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastAt < 38) return;
  lastAt = now;
  const chord = STEPS[step % STEPS.length];
  const interval = chord.tones[voicing % chord.tones.length];
  voicing = (voicing + 1) % 3;
  if (voicing === 0) step = (step + 1) % STEPS.length;
  const freq = ROOT * Math.pow(2, (chord.root + interval) / 12);
  tone(freq, 0, 0.085, 'sine', 0.032);
  // Soft harmonic body makes the tick feel rounded ("thick") rather than clicky.
  tone(freq * 0.5, 0, 0.07, 'triangle', 0.011);
}
