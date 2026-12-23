import { glideMetrics, glideRowCenter } from './glideGeometry';
import { test, expect } from '@playwright/test';
import { openSeededProject, nameCell, openLocationsGlide, openGlideCellEditor, glideCellId, reloadProject, bridgeProject, clickSubmenuItem } from './helpers';

type AnyPage = any;

const locationState = (page: AnyPage) =>
  page.evaluate(() => {
    try {
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
      if (!key) return null;
      const p = (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!);
      return {
        locations: p.locations || [],
        types: (p.locationTypes || []).map((t: any) => t.key),
      };
    } catch { return null; }
  });

const expectNoCustomLocationPopovers = async (page: AnyPage) => {
  await expect(page.locator('[data-location-type-menu]')).toHaveCount(0);
  await expect(page.locator('[data-location-address-suggestions]')).toHaveCount(0);
  await expect(page.getByText('Address suggestions', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Location type', { exact: true })).toHaveCount(0);
};

test.describe('Locations', () => {
  test('manager buffers add/save/merge across types; glide adds, creates types, sorts, go-to-manager, CSV', async ({ page }) => {
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Production', exact: true }).click();
        await page.getByRole('button', { name: 'Locations', exact: true }).click();

    // Types sidebar with seeded types
    await expect(page.getByText('Types', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Type' })).toBeVisible();

    // Add opens the shared Location Picker (naming mode); Save creates one record.
    const addViaPicker = async (name: string) => {
      await page.getByRole('button', { name: 'Add Location', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Location name')).toBeVisible();
      await dialog.getByLabel('Location name').fill(name);
      await dialog.getByRole('button', { name: 'Save location' }).click();
      await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    };

    await addViaPicker('Studio One');
    await expect(nameCell(page, 'Studio One')).toBeVisible();
    await expect.poll(async () => (await locationState(page))!.locations.length, { timeout: 8000 }).toBe(1);

    // Cancel creates no record at all (even after typing a name).
    await page.getByRole('button', { name: 'Add Location', exact: true }).click();
    const cancelDialog = page.getByRole('dialog');
    await expect(cancelDialog).toBeVisible();
    await cancelDialog.getByLabel('Location name').fill('Should Not Save');
    await cancelDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    expect((await locationState(page))!.locations.some((l: any) => l.name === 'Should Not Save')).toBe(false);

    // A second, different-named location saves cleanly (no merge dialog)
    await addViaPicker('Studio Two');
    await expect.poll(async () => (await locationState(page))!.locations.length, { timeout: 8000 }).toBe(2);

    // A same-name duplicate in the same type saves as its OWN row — locations
    // never merge on save (identical names are distinct locations).
    await addViaPicker('Studio One');
    await expect(page.getByText('Merge Locations', { exact: true })).not.toBeVisible({ timeout: 3000 });
    await expect.poll(async () => (await locationState(page))!.locations.length, { timeout: 8000 }).toBe(3);

    // Switch to another type: Add opens the picker with that active type
    // preselected and the saved record inherits it.
    await page.locator('button', { hasText: 'Unit Base' }).first().click();
    await addViaPicker('River Lot');
    await expect.poll(async () => {
      const s = await locationState(page);
      return { count: s!.locations.length, type: s!.locations.find((l: any) => l.name === 'River Lot')?.type };
    }, { timeout: 8000 }).toEqual({ count: 4, type: 'unitBase' });

    // ---- Glide ----
    await openLocationsGlide(page);
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Location', exact: true })).toBeVisible();
    // Keep the sidebar's active type filter on Unit Base in the Glide view.
    await page.locator('[data-sidebar-row="unitBase"]').click();
    const gridEl = page.locator('[data-presence-grid="locations-glide"]');
    await expect.poll(async () => Number(await gridEl.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(1);

    const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    const gridGeo = async () => {
      const scroller = page.locator('.dvn-scroller');
      const sr = await scroller.boundingBox();
      const coarse = await isCoarse();
      const fs = await page.evaluate(() => {
        const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
        return Number.isFinite(v) ? v : null;
      });
      const size = fs ?? (coarse ? 12.5 : 11);
      const { headerH, rowH } = glideMetrics(size / 11);
      const markerW = coarse ? 72 : 50;
      const actionsW = Math.round(((coarse ? 48 : 36) * size) / 11);
      const widths = [actionsW, 200, 140, 220, 140, 120, 200].map(w => Math.round((w * size) / 11));
      const colX = (i: number) => markerW + widths.slice(0, i).reduce((a, b) => a + b, 0) + widths[i] / 2;
      return { x: sr!.x, y: sr!.y, headerH, rowH, colX };
    };
    const tapAt = async (x: number, y: number, button: 'left' | 'right' = 'left') => {
      if (await isCoarse()) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y, { button });
    };
    const editCell = async (row: number, colIndex: number, text: string, opts: { selectAll?: boolean } = {}) => {
      const g = await gridGeo();
      const x = g.x + g.colX(colIndex);
      const y = g.y + g.headerH + row * g.rowH + g.rowH / 2;
      const visibleRows = Number(await gridEl.getAttribute('data-glide-visible-rows'));
      if (row >= visibleRows) {
        // Trailing add row: the FIRST click/tap appends the row and opens the
        // clicked cell — never double-click (it would toggle the editor).
        if (await isCoarse()) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        const editor = page.locator('#portal textarea, #portal input').first();
        await expect(editor).toBeAttached({ timeout: 5000 });
        await editor.focus();
      } else if (await isCoarse()) {
        // iPad: two taps open the editor; the mount settle keeps the first
        // keystroke off the canvas.
        await page.touchscreen.tap(x, y);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(350);
      } else {
        // Desktop: the §E select-first open (openGlideCellEditor) — this spec
        // flaked at the second canvas edit when the synthetic dblclick raced
        // the previous commit (docs/KNOWN-TEST-FAILURES.md §H).
        await openGlideCellEditor(page, { x, y }, glideCellId(colIndex + 1, row));
      }
      if (opts.selectAll) await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(text, { delay: 30 });
      await page.keyboard.press('Enter');
    };

    // Add a location via the add-row Name cell (inherits the active type).
    // The Glide sidebar filter is Unit Base, so the trailing add row sits at
    // the end of the visible (filtered) rows.
    const visibleBase = Number(await page.locator('[data-presence-grid="locations-glide"]').getAttribute('data-glide-visible-rows'));
    const totalBeforeAdd = (await locationState(page))!.locations.length;
    await editCell(visibleBase, 1, 'Backlot B');
    await expect.poll(async () => {
      const s = await locationState(page);
      return { count: s!.locations.length, type: s!.locations.find((l: any) => l.name === 'Backlot B')?.type };
    }, { timeout: 8000 }).toEqual({ count: totalBeforeAdd + 1, type: 'unitBase' });

    // Let the appended row render before targeting the next trailing add row.
    await expect.poll(async () => Number(await gridEl.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(visibleBase + 1);
    // Create a brand-new type from the add-row Type cell (select the inherited
    // multi-word label first so typing replaces it).
    await editCell(visibleBase + 1, 2, 'Studio', { selectAll: true });
    await expect.poll(async () => (await locationState(page))!.types.includes('studio'), { timeout: 8000 }).toBe(true);
    await expect.poll(async () => (await locationState(page))!.locations.length, { timeout: 8000 }).toBe(totalBeforeAdd + 2);

    // Header right-click sort: Name A to Z
    {
      const g = await gridGeo();
      await tapAt(g.x + g.colX(1), g.y + g.headerH / 2, 'right');
            await page.getByText('Sort A to Z', { exact: true }).click();
      // the context menu dismissed — the next tap targets row 2's fresh spot
      await expect(page.getByText('Sort A to Z', { exact: true })).not.toBeVisible({ timeout: 5000 });
    }

    // Right-click a row -> Go to Locations Manager → type
    {
      const g = await gridGeo();
      await tapAt(g.x + g.colX(1), g.y + g.headerH + g.rowH + g.rowH / 2, 'right');
      const item = page.getByText('Go to Locations Manager', { exact: false }).first();
      await expect(item).toBeVisible();
      await item.click();
    }
    await expect(page.getByText('Types', { exact: true })).toBeVisible();
    // The jump opened the record's type in the classic table with that row selected.
    await expect(page.locator('table.manager-table tr[data-selected="true"]')).toHaveCount(1);
    await expect(page.locator('table.manager-table tr[data-selected="true"]')).toBeVisible();

    // ---- CSV export from the glide ----
    await openLocationsGlide(page);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await clickSubmenuItem(
      page,
      page.getByRole('menuitem', { name: 'Import / Export' }),
      page.getByRole('menuitem', { name: 'Export Locations to CSV' }),
    );
    const download = await downloadPromise;
    const csvText = (await import('node:fs')).readFileSync((await download.path())!, 'utf8');
    expect(csvText.split('\n')[0]).toBe('Name,Type,Address,Contact,Phone,Email');
    expect(csvText).toContain('Studio One');

    // ---- CSV import: new type + locations merge ----
    const importCsv = [
      'Name,Type,Address,Contact,Phone,Email',
      'Green Field,Set,12 Meadow Ln,,555-0001,',
      'Green Field,Set,99 New Rd,,,field@test.com',
      'Studio One,Unit Base,Old St,,,',
    ].join('\n');
    await page.setInputFiles('input[type="file"][accept=".csv"]', {
      name: 'locations-import.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(importCsv, 'utf8'),
    });
    await expect(page.getByText('Import Locations CSV')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('3 locations')).toBeVisible();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect.poll(async () => {
      const s = await locationState(page);
      const setLoc = s!.locations.filter((l: any) => l.name === 'Green Field');
      return setLoc.map((l: any) => l.type);
    }, { timeout: 8000 }).toEqual(['set']);
    // Merge: the second Green Field row updates (address/email filled, phone kept)
    await expect.poll(async () => {
      const s = await locationState(page);
      return s!.locations.find((l: any) => l.name === 'Green Field');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ phone: '555-0001', email: 'field@test.com' }));
  });

  test('save keeps modified blank-name locations at the same address (no merge-delete)', async ({ page }) => {
    await openSeededProject(page);

    // Two blank-name locations sharing one address (auto-resolved identity) —
    // the regression case: saving must never merge/delete either of them.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const type = b.getProject().locationTypes[0].key;
      const add = (id: string) => b.dispatch({ type: 'ADD_LOCATION', payload: { location: { id, name: '', type, address: '10 First St', lat: 51.5, lng: -0.12, nearby: {} } } });
      add('loc-same-a');
      add('loc-same-b');
    });

    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();

    // Edit the second duplicate row's phone and save — no merge dialog, no deletion.
    await page.getByRole('textbox', { name: 'Phone' }).nth(1).fill('555-1234');
    await page.getByRole('textbox', { name: 'Phone' }).nth(1).press('Enter');
    await expect(page.getByText('Merge Locations', { exact: true })).not.toBeVisible({ timeout: 3000 });
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).filter((l: any) => l.id === 'loc-same-a' || l.id === 'loc-same-b').length;
    }, { timeout: 8000 }).toBe(2);
    // The edited row survives with its change and its resolved name persisted;
    // the sibling keeps a blank identity (no duplicate stored names).
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).find((l: any) => l.id === 'loc-same-b');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ name: '10 First St', phone: '555-1234' }));
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).find((l: any) => l.id === 'loc-same-a');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ name: '' }));

    // A second save on the sibling must stay merge-free too.
    await page.getByRole('textbox', { name: 'Phone' }).nth(0).fill('111-2222');
    await page.getByRole('textbox', { name: 'Phone' }).nth(0).press('Enter');
    await expect(page.getByText('Merge Locations', { exact: true })).not.toBeVisible({ timeout: 3000 });
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).filter((l: any) => l.id === 'loc-same-a' || l.id === 'loc-same-b').length;
    }, { timeout: 8000 }).toBe(2);
  });

  test('address picker re-edit starts at the pin; blank names fall back to the address; nearest-facility pickers use the kit dropdown', async ({ page }) => {
    await openSeededProject(page);
    await page.route('**://tile.openstreetmap.org/**', route => route.abort());

    // Seed typed locations + facilities through the bridge, incl. a blank-name
    // entry (name must resolve from the address) and a thinly-mapped address
    // ("Mikras Asias 92" survives via the editable street-number input).
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const project = b.getProject();
      const types = project.locationTypes || [];
      const ensure = (key: string, label: string) => {
        if (!types.some((t: any) => t.key === key)) b.dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: { key, label } } });
      };
      ensure('hospital', 'Hospital');
      ensure('policeStation', 'Police Station');
      const add = (location: any) => b.dispatch({ type: 'ADD_LOCATION', payload: { location } });
      add({ id: 'loc-pin', name: '', type: 'unitBase', address: '99 New Rd', place: '99 New Rd, London', lat: 51.5, lng: -0.12 });
      add({ id: 'loc-h1', name: 'St Mary', type: 'hospital', address: '1 Hospital Way' });
      add({ id: 'loc-h2', name: 'City Gen', type: 'hospital', address: '2 Gen Rd' });
      add({ id: 'loc-p1', name: 'Xanthi Precinct', type: 'policeStation', address: '3 Precinct St' });
      add({ id: 'loc-p2', name: '', type: 'policeStation', address: 'Mikras Asias 92, Xanthi' });
      // Pin-less row: opens with its text, and a save must not invent a pin.
      add({ id: 'loc-nopin', name: 'No Pin Place', type: 'policeStation', address: '12 Somewhere Road' });
    });

    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();
    await page.locator('button', { hasText: 'Unit Base' }).first().click();

    // ---- blank name resolves from the address in the manager ----
    await expect(nameCell(page, '99 New Rd')).toBeVisible();

    // ---- address picker re-edit starts at the current pin + address ----
    await page.locator('tr', { has: nameCell(page, '99 New Rd') }).getByTitle('Set address').click();
    const picker = page.getByRole('dialog');
    await expect(picker.getByText('51.5000, -0.1200')).toBeVisible();
    await expect(picker.locator('[data-picker-field] input').last()).toHaveValue('99 New Rd');
    await picker.getByRole('button', { name: 'Cancel' }).click();

    // ---- saving an untouched blank-name row persists the resolved name ----
    await page.getByPlaceholder('Phone').last().fill('555-1234');
    await page.getByPlaceholder('Phone').last().press('Enter');
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).find((l: any) => l.id === 'loc-pin');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ name: '99 New Rd', phone: '555-1234' }));

    // ---- nearest-facility pickers are kit dropdowns (self-row excluded) ----
    await page.locator('button', { hasText: 'Hospital' }).first().click();
    await page.locator('tr', { has: nameCell(page, 'St Mary') }).getByTitle('Set nearest hospital').click();
    await page.getByRole('menuitem', { name: 'City Gen' }).click();
    await expect(page.locator('tr', { has: nameCell(page, 'St Mary') }).getByTitle('Set nearest hospital')).toContainText('City Gen');
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return (p.locations || []).find((l: any) => l.id === 'loc-h1');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ nearby: { hospitalId: 'loc-h2' } }));

    // ---- blank-name police station resolves too; its dropdown lists peers ----
    await page.locator('button', { hasText: 'Police Station' }).first().click();
    await expect(nameCell(page, 'Mikras Asias 92, Xanthi')).toBeVisible();

    // ---- pin-less row: the picker opens with the address written (no blank
    // London map) and Save keeps it pin-less — the default center is not a pin ----
    await page.locator('tr', { has: nameCell(page, 'No Pin Place') }).getByTitle('Set address').click();
    const pinless = page.getByRole('dialog');
    await expect(pinless.getByText('Edit location')).toBeVisible();
    await expect(pinless.locator('[data-picker-field] input').last()).toHaveValue('12 Somewhere Road');
    await pinless.getByRole('button', { name: 'Save location' }).click();
    // The manager commits the buffered row on the next field blur.
    await page.getByPlaceholder('Phone').last().fill('777');
    await page.getByPlaceholder('Phone').last().press('Enter');
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      const l = (p.locations || []).find((x: any) => x.id === 'loc-nopin');
      return l ? { address: l.address, lat: l.lat ?? null, lng: l.lng ?? null } : null;
    }, { timeout: 8000 }).toEqual({ address: '12 Somewhere Road', lat: null, lng: null });

    await page.locator('tr', { has: nameCell(page, 'Mikras Asias 92, Xanthi') }).getByTitle('Set nearest police station').click();
    await expect(page.getByRole('menuitem', { name: 'Xanthi Precinct' })).toBeVisible();
  });
});


test.describe('Locations Glide picker integration (RM-434)', () => {
  test('address cell pin opens the shared picker and inline edits work without any address suggestions popover', async ({ page }) => {
    await page.route('**://tile.openstreetmap.org/**', route => route.abort());
    await page.route('**://nominatim.openstreetmap.org/**', route => route.abort());
    await openSeededProject(page, project => {
      project.locationTypes = [...(project.locationTypes || []), { key: 'zzz433', label: 'ZZZ 433 Type' }];
      project.locations = [
        ...(project.locations || []),
        { id: 'loc-433-a', type: 'zzz433', name: 'Bailey House', address: '12 Main Street', place: '12 Main Street, London', lat: 51.5, lng: -0.12, notes: 'Gate code 221' },
        { id: 'loc-433-b', type: 'zzz433', name: 'Riverside Ward', address: '2 River Rd', place: '2 River Rd, London', lat: 51.51, lng: -0.11 },
        { id: 'loc-433-auto', type: 'zzz433', name: '7 Auto Way', address: '7 Auto Way', place: '', lat: 48.85, lng: 2.35 },
      ];
    });

    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz433"]').click();
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(page).toHaveURL(/#\/production\/locations\/glide$/);
    const grid = page.locator('[data-presence-grid="locations-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });

    const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    const gridGeo = async () => {
      const sr = await page.locator('.dvn-scroller').boundingBox();
      const coarse = await isCoarse();
      const fs = await page.evaluate(() => {
        const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
        return Number.isFinite(v) ? v : null;
      });
      const size = fs ?? (coarse ? 12.5 : 11);
      const { headerH, rowH } = glideMetrics(size / 11);
      const markerW = coarse ? 72 : 50;
      const actionsW = Math.round(((coarse ? 48 : 36) * size) / 11);
      const widths = [actionsW, 200, 140, 220, 140, 120, 200, 200].map(w => Math.round((w * size) / 11));
      const left = (i: number) => markerW + widths.slice(0, i).reduce((a, b) => a + b, 0);
      const colX = (i: number) => left(i) + widths[i] / 2;
      return { x: sr!.x, y: sr!.y, headerH, rowH, widths, left, colX };
    };
    const rowY = (g: Awaited<ReturnType<typeof gridGeo>>, row: number) => g.y + g.headerH + row * g.rowH + g.rowH / 2;
    const clickAddressPin = async (row: number) => {
      const g = await gridGeo();
      // Address column (app index 3): ONE trailing 24px map-pin lane.
      const x = g.x + g.left(3) + g.widths[3] - 12;
      const y = rowY(g, row);
      if (await isCoarse()) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const clickTypeLane = async (row: number) => {
      const g = await gridGeo();
      // Type column (app index 2): trailing 24px kit picker chevron lane.
      const x = g.x + g.left(2) + g.widths[2] - 12;
      const y = rowY(g, row);
      if (await isCoarse()) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const storedA = async () => (await bridgeProject(page)).locations.find((l: any) => l.id === 'loc-433-a');
    const locationCount = async () => ((await bridgeProject(page)).locations || []).length;

    // ---- Address cell pin opens the shared picker seeded with name, address and pin ----
    await clickAddressPin(0);
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expectNoCustomLocationPopovers(page);
    await expect(dialog.getByText('Edit location')).toBeVisible();
    await expect(dialog.getByLabel('Location name')).toHaveValue('Bailey House');
    await expect(dialog.locator('[data-picker-field] input').last()).toHaveValue('12 Main Street');
    await expect(dialog.getByText('51.5000, -0.1200')).toBeVisible();
    await dialog.getByLabel('Location name').fill('Bailey House Annex');
    await dialog.getByRole('button', { name: 'Save location' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    await expect.poll(async () => {
      const l = await storedA();
      return l ? { name: l.name, address: l.address, lat: l.lat, lng: l.lng } : null;
    }, { timeout: 8000 }).toEqual({ name: 'Bailey House Annex', address: '12 Main Street', lat: 51.5, lng: -0.12 });
    expect(await locationCount()).toBe(3);

    // ---- Cancel changes that same record nothing ----
    await clickAddressPin(0);
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByLabel('Location name').fill('Discard Me');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    await expect.poll(async () => (await storedA())?.name, { timeout: 5000 }).toBe('Bailey House Annex');
    expect(await locationCount()).toBe(3);

    // ---- Automatic names seed the picker as a blank suggestion, not a typed name ----
    await clickAddressPin(2);
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog.getByLabel('Location name')).toHaveValue('');
    await expect(dialog.getByLabel('Location name')).toHaveAttribute('placeholder', '7 Auto Way');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });

    // ---- Inline Name remains editable; clearing it reverts to the suggestion ----
    const activeCellEditor = () => page.locator('#portal .gdg-input').first();
    {
      const g = await gridGeo();
      await openGlideCellEditor(page, { x: g.x + g.colX(1), y: rowY(g, 0) }, glideCellId(2, 0));
      const editor = activeCellEditor();
      await editor.fill('Bailey House Final');
      await editor.press('Enter');
    }
    await expect.poll(async () => (await storedA())?.name, { timeout: 8000 }).toBe('Bailey House Final');
    // Let the committed editor unmount before reopening the same cell.
    await expect(activeCellEditor()).toHaveCount(0);
    // Clearing Name (empty Enter, then empty blur) reverts to the suggestion
    // and never deletes the location.
    {
      const g = await gridGeo();
      await openGlideCellEditor(page, { x: g.x + g.colX(1), y: rowY(g, 0) }, glideCellId(2, 0));
      const editor = activeCellEditor();
      await editor.fill('');
      await expect(editor).toHaveValue('');
      await editor.press('Enter');
    }
    await expect(activeCellEditor()).toHaveCount(0);
    await expect.poll(async () => (await storedA())?.name, { timeout: 8000 }).toBe('12 Main Street');
    expect(await locationCount()).toBe(3);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_LOCATION', payload: { id: 'loc-433-a', updates: { name: 'Blur Clear' } } });
    });
    {
      const g = await gridGeo();
      await openGlideCellEditor(page, { x: g.x + g.colX(1), y: rowY(g, 0) }, glideCellId(2, 0));
      const editor = activeCellEditor();
      await editor.fill('');
      await expect(editor).toHaveValue('');
      // Click another cell to commit via blur (no Enter).
      await page.mouse.click(g.x + g.colX(1), rowY(g, 1));
    }
    await expect.poll(async () => (await storedA())?.name, { timeout: 8000 }).toBe('12 Main Street');
    expect(await locationCount()).toBe(3);

    // ---- Inline address edit: the automatic name follows it and the stale pin clears ----
    {
      const g = await gridGeo();
      await openGlideCellEditor(page, { x: g.x + g.colX(3), y: rowY(g, 0) }, glideCellId(4, 0));
      const editor = activeCellEditor();
      await editor.fill('20 New Street');
      await editor.press('Enter');
    }
    await expect.poll(async () => {
      const l = await storedA();
      return l ? { name: l.name, address: l.address, place: l.place ?? null, lat: l.lat ?? null, lng: l.lng ?? null } : null;
    }, { timeout: 8000 }).toEqual({ name: '20 New Street', address: '20 New Street', place: null, lat: null, lng: null });
    await expectNoCustomLocationPopovers(page);

  });
});

test.describe('Locations Glide Type picker (RM-434)', () => {
  const openTypeLaneGrid = async (page: AnyPage) => {
    await openSeededProject(page, project => {
      project.locationTypes = [...(project.locationTypes || []), { key: 'zzz433', label: 'ZZZ 433 Type' }];
      project.locations = [
        ...(project.locations || []),
        { id: 'loc-433-a', type: 'zzz433', name: 'Bailey House', address: '12 Main Street', place: '12 Main Street, London', lat: 51.5, lng: -0.12 },
        { id: 'loc-433-b', type: 'zzz433', name: 'Riverside Ward', address: '2 River Rd', place: '2 River Rd, London', lat: 51.51, lng: -0.11 },
      ];
    });
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz433"]').click();
    await page.getByRole('button', { name: 'Glide view' }).click();
    const grid = page.locator('[data-presence-grid="locations-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(2);
    await expect.poll(async () => (await page.locator('.dvn-scroller').boundingBox())?.width ?? 0, { timeout: 5000 }).toBeGreaterThan(300);
    const sr = await page.locator('.dvn-scroller').boundingBox();
    // Type column (app index 2): trailing 24px shared kitPickerCell lane on row 1.
    const x = sr!.x + 50 + 36 + 200 + 140 - 12;
    const y = sr!.y + glideRowCenter(1);
    await page.mouse.click(x, y);
  };

  test('Type opens the standard single dropdown and commits an existing type', async ({ page }) => {
    await openTypeLaneGrid(page);
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible({ timeout: 5000 });
    await expectNoCustomLocationPopovers(page);
    await panel.getByRole('option', { name: 'Hospital', exact: true }).click();
    await expect(panel).not.toBeVisible({ timeout: 5000 });
    await expect.poll(async () => (await bridgeProject(page)).locations.find((l: any) => l.id === 'loc-433-b')?.type,
      { timeout: 8000 }).toBe('hospital');
  });

  test('Type accepts a newly typed value through the same standard single dropdown', async ({ page }) => {
    await openTypeLaneGrid(page);
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible({ timeout: 5000 });
    await expectNoCustomLocationPopovers(page);
    const input = page.locator('#portal input, #portal textarea').first();
    await expect(input).toBeVisible();
    await input.fill('ZZZ 434 New');
    await input.press('Enter');
    await expect(panel).not.toBeVisible({ timeout: 5000 });
    await expect.poll(async () => {
      const p = await bridgeProject(page);
      return {
        type: (p.locations || []).find((l: any) => l.id === 'loc-433-b')?.type,
        created: (p.locationTypes || []).some((t: any) => t.key === 'zzz434new' && t.label === 'ZZZ 434 New'),
      };
    }, { timeout: 8000 }).toEqual({ type: 'zzz434new', created: true });
  });
});

test.describe('Locations unified workspace (roadmap 405)', () => {
  function seedWorkspaceLocations(project: any) {
    project.locationTypes = [...(project.locationTypes || []), { key: 'zzz405', label: 'ZZZ 405 Type' }, { key: 'zzz406', label: 'ZZZ 406 Type' }];
    project.locations = [
      ...(project.locations || []),
      { id: 'loc-405-a', type: 'zzz405', name: 'ZZZ Alpha Lot', address: '1 Alpha St', phone: '555-0400', contactName: 'Alpha Contact' },
      { id: 'loc-405-b', type: 'zzz405', name: 'ZZZ Beta Lot', address: '2 Beta St', phone: '555-0401', contactName: 'Beta Contact' },
      { id: 'loc-406-a', type: 'zzz406', name: 'ZZZ Gamma Lot', address: '3 Gamma St', phone: '555-0402' },
    ];
  }

  test('pending edit commits on view switch, selection/search/pref/history work across both views', async ({ page, context }) => {
    await openSeededProject(page, seedWorkspaceLocations);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz405"]').click();

    const rowA = page.locator('[data-manager-row="loc-405-a"]');
    await expect(rowA).toBeVisible();
    const phone = rowA.getByPlaceholder('Phone');
    await phone.click();
    await phone.fill('555-4444');
    await expect(rowA).toHaveAttribute('data-selected', 'true');

    // Switch to Glide: the focused phone field commits via blur/flush.
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(page).toHaveURL(/#\/production\/locations\/glide$/);
    const grid = page.locator('[data-presence-grid="locations-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => {
      const p = await bridgeProject(page);
      return (p.locations || []).find((l: any) => l.id === 'loc-405-a')?.phone;
    }, { timeout: 5000 }).toBe('555-4444');

    // Selection follows the record identity into the Glide grid.
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ Alpha Lot');

    // Shared sidebar search selects the matching location in Glide.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('ZZZ Beta');
    await page.locator('[data-search-item="zzz405::loc-405-b"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ Beta Lot');

    // Sidebar type jump in Glide lands on the type's first location.
    await page.locator('[data-sidebar-row="zzz406"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ Gamma Lot');

    // Local per-user × project × area view pref.
    const pref = await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_manager_view_v1:locations:')) ?? null);
    expect(pref?.[1]).toBe('glide');
    // Locations pref is independent from Crew's pref.
    const crewPref = await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_manager_view_v1:crew:')) ?? null);
    expect(crewPref).toBeNull();

    // Back/forward replay the view place; the selected location returns to classic.
    await page.goBack();
    await expect(page).toHaveURL(/#\/production\/locations$/);
    await expect(page.locator('table.manager-table')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-manager-row="loc-406-a"]')).toHaveAttribute('data-selected', 'true');
    await page.goForward();
    await expect(page).toHaveURL(/#\/production\/locations\/glide$/);
    await expect(grid).toBeVisible({ timeout: 5000 });

    // Reload keeps the route; Classic switches back and updates the pref.
    await reloadProject(page);
    await expect(grid).toBeVisible({ timeout: 8000 });
    await page.getByRole('button', { name: 'Classic view' }).click();
    await expect(page.getByText('Types', { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-presence-grid="locations-glide"]')).toHaveCount(0);
    await page.locator('[data-sidebar-row="zzz405"]').click();
    await expect(page.locator('table.manager-table')).toBeVisible({ timeout: 5000 });
    await expect.poll(async () => (await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_manager_view_v1:locations:')) ?? null))?.[1]).toBe('classic');

    // Switching to Glide again and leaving/returning via the top tab restores
    // the remembered view for Locations.
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(grid).toBeVisible({ timeout: 8000 });
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await expect(page).toHaveURL(/#\/production\/locations\/glide$/);
    await expect(grid).toBeVisible({ timeout: 8000 });
    // The shared manager toolbar commands stay available beside the switcher.
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();

    // Pop-out: shift-click the Locations sub-tab opens the same unified
    // workspace; switching beside the main window keeps both views intact.
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('[data-presence-anchor="nav:subtab:locations"]').click({ modifiers: ['Shift'] }),
    ]);
    await expect(popup.locator('[data-presence-grid="locations-glide"]')).toBeVisible({ timeout: 8000 });
    await popup.getByRole('button', { name: 'Classic view' }).click();
    await expect(popup.getByText('Types', { exact: true })).toBeVisible({ timeout: 8000 });
    await popup.locator('[data-sidebar-row="zzz405"]').click();
    await expect(popup.locator('table.manager-table')).toBeVisible({ timeout: 8000 });
    await popup.close();
  });
});

test.describe('Locations picker pin choice (RM-434)', () => {
  test('one click on Save after a manual address replacement closes the picker and clears the stale pin', async ({ page }) => {
    await page.route('**://tile.openstreetmap.org/**', route => route.abort());
    await page.route('**://nominatim.openstreetmap.org/**', route => route.abort());
    await openSeededProject(page, project => {
      project.locationTypes = [...(project.locationTypes || []), { key: 'zzzpin', label: 'ZZZ Pin Type' }];
      project.locations = [
        ...(project.locations || []),
        { id: 'loc-pin-click', type: 'zzzpin', name: 'Bailey House', address: '12 Main St', place: '12 Main St, London', lat: 51.5, lng: -0.12 },
      ];
    });

    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Locations', exact: true }).click();
    await page.locator('[data-sidebar-row="zzzpin"]').click();
    await page.locator('tr', { has: nameCell(page, 'Bailey House') }).getByTitle('Set address').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const address = dialog.locator('[data-picker-field] input').last();
    await expect(address).toHaveValue('12 Main St');

    // Typing leaves the search panel open (no matches); the blur commit on the
    // first Save click must only reveal the reserved pin-choice block without
    // moving the footer, so the same click completes the save.
    await address.fill('99 Oak Ave');
    await dialog.getByRole('button', { name: 'Save location' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    await expect.poll(async () => {
      const p = await bridgeProject(page);
      const l = (p.locations || []).find((x: any) => x.id === 'loc-pin-click');
      return l ? { name: l.name, address: l.address, place: l.place ?? null, lat: l.lat ?? null, lng: l.lng ?? null } : null;
    }, { timeout: 8000 }).toEqual({ name: 'Bailey House', address: '99 Oak Ave', place: null, lat: null, lng: null });
  });
});
