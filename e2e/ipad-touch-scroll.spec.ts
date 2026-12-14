import { test, expect, type Page } from '@playwright/test';
import { openSeededProject, seedDayDates } from './helpers';

// Roadmap 69-71: iPad WebKit touch/viewport bugs. Run under
// `playwright.ipad.config.ts` (webkit, `devices['iPad Pro 11']`, hasTouch).
// These reproduce real iPad-Safari failures that desktop Chromium can't:
//  - react-remove-scroll (Radix Dialog → kit Modal) cancels touch scroll on
//    portaled dropdown panels inside modals (item 69).
//  - modals + dropdowns position against the LAYOUT viewport (innerHeight),
//    not the visual viewport the software keyboard/chrome live in (item 70).
//  - the stacked day modal can come back invisible-but-clickable after the
//    Add Events modal is cancelled (item 71).
test.skip(({ browserName, isMobile }) => !(browserName === 'webkit' && isMobile), 'iPad WebKit only');

/** Replace window.visualViewport with a controllable mock so tests can drive
 *  the iOS software keyboard: shrink `height` (keyboard slides up from the
 *  bottom) and fire `resize`/`scroll` on the mock exactly like the real
 *  VisualViewport does. The real `visualViewport` is where Safari fires the
 *  keyboard's resize — NOT `window` — which is the crux of item 70. */
async function installKeyboardMock(page: Page) {
  await page.addInitScript(() => {
    const origHeight = window.innerHeight;
    const listeners: Record<string, ((e: unknown) => void)[]> = {};
    const vv = {
      height: origHeight,
      width: window.innerWidth,
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      pageTop: 0,
      pageLeft: 0,
      addEventListener(t: string, fn: (e: unknown) => void) { (listeners[t] ||= []).push(fn); },
      removeEventListener(t: string, fn: (e: unknown) => void) { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
      fire(t: string) { (listeners[t] || []).slice().forEach((fn) => fn({ type: t })); },
      setHeight(h: number) { this.height = h; this.fire('resize'); },
      _origHeight: origHeight,
      _fire: (t: string) => vv.fire(t),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    (window as unknown as { __mockVV: typeof vv }).__mockVV = vv;
  });
}

async function openDayModalWithAdder(page: Page) {
  await page.getByRole('button', { name: 'Calendar' }).click();
  const days = await seedDayDates(page);
  expect(days.length).toBeGreaterThan(0);
  const dayCell = page.locator(`[data-date-key="${days[0]}"]`);
  await expect(dayCell).toBeVisible();
  const header = dayCell.locator('[data-day-header]').first();
  // Single click/tap selects the day header; Enter opens the Day Events modal.
  await header.click();
  await expect(header).toHaveAttribute('data-day-header-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Day Events —', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Add Event' }).click();
  const adder = page.getByRole('dialog').last();
  await expect(adder.getByRole('heading', { name: 'Add Events' })).toBeVisible();
  return { dayCell, header, adder };
}

/** Opens the adder's cast-row entity dropdown (dark chip panel). The chip
 *  input never carries a placeholder attribute (the placeholder renders in a
 *  pointer-transparent overlay span), so locate it by its chip-input class. */
async function openAdderEntityDropdown(page: Page, adder: ReturnType<typeof page.getByRole>) {
  const input = adder.locator('input.cursor-pointer').first();
  await input.click();
  const panel = page.locator('.click-outside-ignore').last();
  await expect(panel).toBeVisible();
  return panel;
}

test('entity dropdown inside a modal is touch-scrollable (react-remove-scroll does not cancel it)', async ({ page }) => {
  await installKeyboardMock(page);
  await openSeededProject(page);
  const { adder } = await openDayModalWithAdder(page);
  await openAdderEntityDropdown(page, adder);

  // A finger drag over the panel dispatches touchmove events. If
  // react-remove-scroll (Radix Dialog's scroll lock) preventDefaults them,
  // native touch scrolling never happens and the list feels dead. The panel
  // portals OUTSIDE the dialog content, so the lock considers it "outside" and
  // cancels every touchmove — the exact failure from roadmap item 69.
  const cancelled = await page.evaluate(() => {
    const nodes = document.querySelectorAll('.click-outside-ignore');
    const panel = nodes[nodes.length - 1] as HTMLElement;
    const ev = new Event('touchmove', { bubbles: true, cancelable: true });
    return !panel.dispatchEvent(ev);
  });
  expect(cancelled, 'touchmove inside a modal dropdown must not be defaultPrevented').toBe(false);
});

test('dropdown inside a modal re-clamps when the iPad keyboard opens', async ({ page }) => {
  await installKeyboardMock(page);
  await openSeededProject(page);
  const { adder } = await openDayModalWithAdder(page);
  const panel = await openAdderEntityDropdown(page, adder);

  const boxBefore = await panel.boundingBox();
  expect(boxBefore).toBeTruthy();

  // The keyboard slides up from the bottom: Safari fires resize on
  // window.visualViewport (never on window). A keyboard-aware panel must
  // re-measure and stay inside the visible area.
  await page.evaluate(() => {
    const vv = (window as unknown as { __mockVV: { setHeight: (h: number) => void; _origHeight: number } }).__mockVV;
    vv.setHeight(Math.round(vv._origHeight * 0.55));
  });
  const visibleBottom = await page.evaluate(() =>
    (window as unknown as { __mockVV: { height: number } }).__mockVV.height,
  );

  // The panel re-measures on a rAF after the visualViewport resize — poll
  // (web-first) instead of reading the box immediately.
  const panelBottom = async () => (await panel.boundingBox())!.y + (await panel.boundingBox())!.height;
  await expect.poll(panelBottom, { timeout: 3000 }).toBeLessThanOrEqual(visibleBottom + 1);
});

test('Project Manager stays CSS-centred while the mocked iPad keyboard is up (coarse: no JS re-centre)', async ({ page }) => {
  await installKeyboardMock(page);
  // Boot with NO seeded project → the Project Manager is locked open at start.
  await page.goto('/lemon_schedule/');
  const pm = page.getByText('Project Manager', { exact: true });
  await expect(pm).toBeVisible();

  const modal = page.locator('[data-modal-stack]').last();
  await expect(modal).toBeVisible();
  const before = await modal.boundingBox();
  expect(before).toBeTruthy();

  // Safari chrome + keyboard leave a visible area that is NOT the full layout
  // viewport: mock the visual viewport as a 500px-tall strip starting at y=50.
  // Coarse devices keep the un-dragged modal CSS-centred in the LAYOUT
  // viewport (kit Modal: the keyboard re-centre branch is fine-pointer-only) —
  // the exact fix for item 80's "pushed down" bug. It must NOT jump when the
  // keyboard opens.
  await page.evaluate(() => {
    const vv = (window as unknown as { __mockVV: { offsetTop: number; setHeight: (h: number) => void } }).__mockVV;
    vv.offsetTop = 50;
    vv.setHeight(500);
  });
  // Two frames is enough for the kit's rAF-coalesced visualViewport handler.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const after = await modal.boundingBox();
  expect(after).toBeTruthy();
  expect(Math.abs(after!.y - before!.y), 'modal must not jump while the keyboard is up').toBeLessThan(2);
  expect(Math.abs(after!.x - before!.x), 'modal must not jump while the keyboard is up').toBeLessThan(2);
});

test('Cancel on the Add Events modal returns to a visible, interactive day modal', async ({ page }) => {
  await installKeyboardMock(page);
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  const days = await seedDayDates(page);
  expect(days.length).toBeGreaterThan(0);
  const dayCell = page.locator(`[data-date-key="${days[0]}"]`);
  await expect(dayCell).toBeVisible();
  const header = dayCell.locator('[data-day-header]').first();
  await header.click();
  await expect(header).toHaveAttribute('data-day-header-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Day Events —', { exact: false })).toBeVisible();

  // The reported freeze: Add Event → Cancel → Add Event again, WITHOUT closing
  // the day modal — the day modal must come back visible + interactive every
  // time (roadmap item 71). Cancel/Done are TOUCH taps: the freeze is a touch
  // path (react-dismissable-layer's deferred touch dismissal left the stacked
  // dialog's body locked at pointer-events:none on iPad — fixed by the Radix
  // bump to dismissable-layer ≥1.1.19); Playwright mouse clicks never hit it.
  const tap = async (locator: ReturnType<typeof page.getByRole>) => {
    const b = await locator.boundingBox();
    expect(b).toBeTruthy();
    await page.touchscreen.tap(b!.x + b!.width / 2, b!.y + b!.height / 2);
  };
  const vh = page.viewportSize()!.height;
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Add Event' }).click();
    const adder = page.getByRole('dialog').last();
    await expect(adder.getByRole('heading', { name: 'Add Events' })).toBeVisible();

    // The adder's search input holds focus → the software keyboard is up.
    // Cancel blurs it → the keyboard retracts right around the modal swap.
    await page.evaluate(() => {
      const vv = (window as unknown as { __mockVV: { setHeight: (h: number) => void; height: number } }).__mockVV;
      vv.setHeight(Math.round(vv.height * 0.55));
    });
    await tap(adder.getByRole('button', { name: 'Cancel', exact: true }));
    await page.evaluate(() => {
      const vv = (window as unknown as { __mockVV: { setHeight: (h: number) => void; _origHeight: number } }).__mockVV;
      vv.setHeight(vv._origHeight);
    });

    // The day modal must come back VISIBLE (opacity 1) and on-screen, AND its
    // content must be interactive — the freeze left it faded (the `:has()` stack
    // fade) and/or locked (body pointer-events: none swallowing every tap).
    const dayHeading = page.getByText('Day Events —', { exact: false });
    await expect(dayHeading).toBeVisible();
    const dayModal = page.locator('[data-modal-stack]').last();
    await expect.poll(
      async () => dayModal.evaluate((el) => getComputedStyle(el).opacity),
      { timeout: 1500 },
    ).toBe('1');
    await expect.poll(
      async () => dayModal.evaluate((el) => getComputedStyle(el).pointerEvents),
      { timeout: 1500 },
    ).toBe('auto');
    const box = await dayModal.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.y + box!.height, 'day modal must sit inside the viewport').toBeLessThanOrEqual(vh + 1);
  }

  // And it stays interactive: a touch-tap on Done closes it.
  await tap(page.locator('[data-modal-stack]').last().getByRole('button', { name: 'Done' }));
  await expect(page.getByText('Day Events —', { exact: false })).toBeHidden();
});

// Roadmap 206: the EntityDropdown panel is portaled to <body>, so a finger
// scroll inside it starts a touch on a surface that does NOT contain the
// focused editor input. useKeyboardDismissOnScroll (the `.onDrag` keyboard
// dismissal) blurred the input → EntityDropdown's commit-on-blur closed the
// panel mid-scroll. Editor-attached panels (`.click-outside-ignore`) are now
// exempt; a genuine outside drag must still dismiss.
test('finger-scrolling an open EntityDropdown panel keeps it open and scrolled (roadmap 206)', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Sheet', exact: true }).click();
  const cell = page.locator('[data-scene-field="cast"]');
  await expect(cell).toBeVisible();
  await cell.locator('textarea').click();
  const panel = page.locator('.click-outside-ignore').last();
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName), 'the cast editor owns the panel').toBe('TEXTAREA');

  const listBox = await panel.evaluate((el) => {
    const scroller = el.querySelector('.overflow-y-auto') as HTMLElement;
    return { scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight };
  });
  expect(listBox.scrollHeight, 'the seed cast list must be scrollable').toBeGreaterThan(listBox.clientHeight);

  // Finger drag over a row (touchstart + touchmove >12px). The native scroll
  // moves the list in the same gesture; the app must neither blur the editor
  // nor snap the scroll position back.
  await page.evaluate(() => {
    const panels = document.querySelectorAll('.click-outside-ignore');
    const p = panels[panels.length - 1] as HTMLElement;
    const scroller = p.querySelector('.overflow-y-auto') as HTMLElement;
    scroller.scrollTop = 40;
    const mk = (type: string, y: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', { value: [{ clientY: y }] });
      return ev;
    };
    const row = p.querySelector('button') as HTMLElement;
    row.dispatchEvent(mk('touchstart', 100));
    row.dispatchEvent(mk('touchmove', 160));
    row.dispatchEvent(mk('touchend', 160));
  });

  await expect(panel, 'panel must survive the finger scroll').toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName), 'editor must keep focus').toBe('TEXTAREA');
  expect(
    await panel.evaluate((el) => (el.querySelector('.overflow-y-auto') as HTMLElement).scrollTop),
    'the scrolled position must survive (no snap)',
  ).toBe(40);

  // A genuine outside tap still dismisses the panel (the fix exempts only the
  // panel's own surface).
  const tab = page.getByRole('button', { name: 'Breakdown', exact: true });
  const b = (await tab.boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('.click-outside-ignore')).toHaveCount(0);

  // The exemption is narrow: a finger drag on an UNRELATED surface still
  // dismisses the focused editor (the `.onDrag` behavior itself is preserved).
  await cell.locator('textarea').click();
  await expect(page.locator('.click-outside-ignore').last()).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA');
  await page.evaluate(() => {
    const header = document.querySelector('header') as HTMLElement;
    const mk = (type: string, y: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', { value: [{ clientY: y }] });
      return ev;
    };
    header.dispatchEvent(mk('touchstart', 100));
    header.dispatchEvent(mk('touchmove', 160));
    header.dispatchEvent(mk('touchend', 160));
  });
  await expect(page.locator('.click-outside-ignore')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.tagName), 'editor must blur').not.toBe('TEXTAREA');
});
