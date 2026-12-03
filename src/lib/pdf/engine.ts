/**
 * Client-side PDF engine (item 160 follow-on).
 *
 * The patched fulgur WASM build is vendored under `./fulgur/` and loaded
 * lazily: the 7.4 MB wasm + 1.6 MB Liberation faces are only fetched when the
 * user asks for a PDF. Liberation Sans is bundled because the report CSS emits
 * `Helvetica` (proprietary); the engine has no system fonts.
 *
 * The input is a self-contained, already-paginated report HTML (one
 * `.report-page` per PDF page). The engine only lays out the fixed page boxes;
 * Lemon's paginator remains the single source of pagination.
 */
import regularUrl from './fonts/LiberationSans-Regular.ttf?url';
import boldUrl from './fonts/LiberationSans-Bold.ttf?url';
import italicUrl from './fonts/LiberationSans-Italic.ttf?url';
import boldItalicUrl from './fonts/LiberationSans-BoldItalic.ttf?url';

const FONT_URLS = [regularUrl, boldUrl, italicUrl, boldItalicUrl];

type FulgurModule = typeof import('./fulgur/fulgur_wasm');

let modulePromise: Promise<FulgurModule> | null = null;
let fontsPromise: Promise<Uint8Array[]> | null = null;

async function loadModule(): Promise<FulgurModule> {
  modulePromise ??= import('./fulgur/fulgur_wasm').then(async (mod) => {
    await mod.default();
    return mod;
  });
  return modulePromise;
}

async function loadFonts(): Promise<Uint8Array[]> {
  fontsPromise ??= Promise.all(FONT_URLS.map(async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load PDF font (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  }));
  return fontsPromise;
}

/** Render a self-contained report HTML string to PDF bytes. */
export async function renderPdf(html: string): Promise<Uint8Array> {
  const [mod, fonts] = await Promise.all([loadModule(), loadFonts()]);
  const engine = new mod.Engine();
  try {
    for (const bytes of fonts) engine.add_font(bytes);
    return engine.render(html);
  } finally {
    engine.free();
  }
}

/** Test hook: drop the cached module/font promises. */
export function resetPdfEngineForTests(): void {
  modulePromise = null;
  fontsPromise = null;
}
