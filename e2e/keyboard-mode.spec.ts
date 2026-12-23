import { glideRowCenter } from './glideGeometry';
import { test, expect, devices, type Page } from '@playwright/test';
import { ensureProject } from './helpers';

const COL_WIDTHS = [60, 80, 80, 80, 180, 180, 90, 300, 120, 200];
const COL_KEYS = ['sceneNumber', 'pageCount', 'scriptDay', 'intExt', 'set', 'location', 'dayNight', 'description', 'cast', 'notes'];

// Coarse-pointer (mobile) media queries with a wide viewport so grid columns
// are visible without scrolling. Keeps desktop mouse semantics for cell clicks.
test.use({ ...devices['Pixel 7'], viewport: { width: 1280, height: 800 } });

async function openGlideWithScene(page: Page) {
  await page.goto('/lemon_schedule/');
  await ensureProject(page);
  const glideBtn = page.getByRole('button', { name: 'Glide Breakdown' });
  await expect(glideBtn).toBeVisible({ timeout: 5000 });
  await glideBtn.click();
    await page.evaluate(() => { const b = (window as any).__lemonSchedule; b.dispatch({ type: 'ADD_SCENE', payload: b.makeBlankScene({ description: 'Keyboard test scene' }) }); });
  await page.waitForTimeout(500);
}

async function cellCenter(page: Page, colKey: string, row = 0): Promise<{ x: number; y: number }> {
  const scale = await page.evaluate(() => {
    const s = parseInt(localStorage.getItem('lemon_schedule_ss_font_size') || '', 10);
    return (s >= 8 && s <= 20 ? s : 12.5) / 11;
  });
  const idx = COL_KEYS.indexOf(colKey);
  const start = COL_WIDTHS.slice(0, idx).reduce((a, b) => a + b, 0);
  const x = (start + COL_WIDTHS[idx] / 2) * scale;
  const y = glideRowCenter(row, scale);
  const canvas = page.locator('.dvn-underlay canvas').first();
  await expect(canvas).toBeAttached({ timeout: 3000 });
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + x, y: box!.y + y };
}

async function editorState(page: Page): Promise<{ hasEditor: boolean; readOnly: boolean | null }> {
  return page.evaluate(() => {
    // A collapsed morph search field keeps its input mounted for the cross-fade
    // under aria-hidden — that is not an open editor (roadmap 172).
    const els = Array.from(document.querySelectorAll('input, textarea')).filter(i =>
      (i as HTMLElement).offsetParent !== null && !i.closest('[aria-hidden="true"]'));
    if (els.length === 0) return { hasEditor: false, readOnly: null };
    return { hasEditor: true, readOnly: els.every(i => (i as HTMLInputElement).readOnly) };
  });
}

test.describe('Keyboard Mode (coarse pointer)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lemon_schedule_keyboard_mode', 'off');
    });
  });

  test('keyboard off: text cells do not open editors, entity cells open readonly pickers', async ({ page }) => {
    await openGlideWithScene(page);

    const toggle = page.getByRole('button', { name: /Keyboard input/ });
    await expect(toggle).toBeVisible();

    // Entity cell opens the picker with a read-only input (no text entry)
    const setPos = await cellCenter(page, 'set');
    await page.mouse.dblclick(setPos.x, setPos.y);
    await page.waitForTimeout(500);

    let state = await editorState(page);
    expect(state.hasEditor).toBe(true);
    expect(state.readOnly).toBe(true);

    // Dismiss picker by clicking outside the grid
    await page.mouse.click(640, 700);
    await page.waitForTimeout(300);

    // Text cell (Description) must NOT open an editor when keyboard is off
    const descPos = await cellCenter(page, 'description');
    await page.mouse.dblclick(descPos.x, descPos.y);
    await page.waitForTimeout(500);
    state = await editorState(page);
    expect(state.hasEditor).toBe(false);
  });

  test('keyboard on: text cells open normal editable editors', async ({ page }) => {
    await openGlideWithScene(page);

    const toggle = page.getByRole('button', { name: /Keyboard input/ });
    await expect(toggle).toBeVisible();
    await toggle.click();
    const descPos = await cellCenter(page, 'description');
    await page.mouse.dblclick(descPos.x, descPos.y);

    await expect.poll(() => editorState(page), { timeout: 5000 }).toMatchObject({ hasEditor: true, readOnly: false });
  });

  test('tap selects a cell; double-tap with a jiggly second press starts editing', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lemon_schedule_keyboard_mode', 'on');
    });
    await openGlideWithScene(page);

    const descPos = await cellCenter(page, 'description');

    // Tap 1: selects the cell
    await page.touchscreen.tap(descPos.x, descPos.y);
    await page.waitForTimeout(120);

    // Tap 2 within the double-click window, but with a >5px jiggle on the
    // press — this used to drop the selection anchor and kill the editor.
    await page.evaluate(({ x, y }) => {
      const canvas = document.querySelector('.dvn-underlay canvas') as HTMLElement;
      const fire = (type: string, cx: number, cy: number) => canvas.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 2,
        pointerType: 'touch',
        isPrimary: true,
        clientX: cx,
        clientY: cy,
      }));
      fire('pointerdown', x, y);
      fire('pointermove', x + 10, y);
      fire('pointerup', x, y);
    }, { x: descPos.x, y: descPos.y });
    await page.waitForTimeout(600);

    const state = await editorState(page);
    expect(state.hasEditor).toBe(true);
    expect(state.readOnly).toBe(false);
  });

  test('Select mode: activating a cell never arms an editor or writable state (416 R3)', async ({ page }) => {
    await openGlideWithScene(page);
    // Keyboard ON first so a text cell would normally open an editor.
    await page.getByRole('button', { name: /Keyboard input/ }).click();
    const descPos = await cellCenter(page, 'description');
    await page.mouse.dblclick(descPos.x, descPos.y);
    await expect.poll(() => editorState(page), { timeout: 5000 }).toMatchObject({ hasEditor: true });
    await page.mouse.click(640, 700);

    await page.getByRole('button', { name: 'Select mode' }).click();
    await expect(page.getByRole('button', { name: 'Exit Select mode' })).toBeVisible();
    await page.mouse.click(descPos.x, descPos.y);
    await page.mouse.dblclick(descPos.x, descPos.y);
    await page.keyboard.press('Enter');
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await editorState(page)).toMatchObject({ hasEditor: false });
  });

  test('coarse pointer: row-marker tap opens the contextual menu and Delete Scene works', async ({ page }) => {
    await openGlideWithScene(page);
    const scroller = page.locator('.dvn-scroller');
    const sr = (await scroller.boundingBox())!;
    const scale = 12.5 / 11;
    // Row markers are a 72px gutter on coarse pointers (not font-scaled) whose
    // cells scale with the font size.
    const markerX = sr.x + 36;
    const rowY = sr.y + glideRowCenter(0, scale);
    const count = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    const before = await count();
    expect(before).toBeGreaterThan(0);
    await page.touchscreen.tap(markerX, rowY);
    const del = page.getByText('Delete Scene', { exact: true }).last();
    await expect(del).toBeVisible({ timeout: 3000 });
    await del.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Delete Scene');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(count).toBe(before - 1);
  });

  test('hardware keyboard detected: toggle shows the amber state but stays tappable', async ({ page }) => {
    await openGlideWithScene(page);

    const toggle = page.getByRole('button', { name: /Keyboard input/ });
    await expect(toggle).toBeVisible();

    // A real keydown (non-229, non-Enter/Backspace) implies a physical keyboard
    await page.keyboard.press('a');
    await page.waitForTimeout(300);

    const hwToggle = page.getByRole('button', { name: 'Hardware keyboard detected' });
    await expect(hwToggle).toBeVisible();
    await expect(toggle).toHaveCount(0);

    // The amber state is still tappable: toggling flips the stored mode
    await hwToggle.click({ force: true });
        await expect(page.evaluate(() => localStorage.getItem('lemon_schedule_keyboard_mode'))).resolves.toBe('on');

    await hwToggle.click({ force: true });
        await expect(page.evaluate(() => localStorage.getItem('lemon_schedule_keyboard_mode'))).resolves.toBe('off');
  });
});
