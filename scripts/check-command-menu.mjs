import assert from 'node:assert/strict';

export async function checkCommandMenu(browser, url) {
  const page = await browser.newPage({ viewport: { width: 820, height: 560 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { localStorage.setItem('markit.locale', 'en'); localStorage.setItem('markit.theme', 'dark'); });
  const activeCommand = () => page.evaluate(() => document.activeElement?.getAttribute('data-command'));
  const command = id => page.locator(`[data-command="${id}"]`);
  const trigger = page.locator('.menu-trigger');
  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await activeCommand(), 'new');
    for (const id of ['save', 'save-as', 'image', 'export', 'print']) assert.equal(await command(id).isDisabled(), true, `${id} needs a document`);
    assert.equal(await page.getByRole('menuitem', { name: 'English', exact: true }).count(), 0);
    const root = page.locator('#command-menu');
    const bounds = await root.boundingBox();
    const anchor = await trigger.boundingBox();
    assert.ok(bounds.y >= anchor.y + anchor.height && bounds.y + bounds.height < 560);
    assert.ok(bounds.width <= 290 && bounds.height < 480);
    const scrim = await page.locator('.menu-scrim').evaluate(element => getComputedStyle(element).backgroundColor);
    assert.equal(scrim, 'rgba(0, 0, 0, 0)');

    for (const id of ['open', 'project', 'view']) { await page.keyboard.press('ArrowDown'); assert.equal(await activeCommand(), id); }
    await page.keyboard.press('ArrowRight');
    assert.equal(await activeCommand(), 'sidebar');
    assert.equal(await command('sidebar').getAttribute('aria-checked'), 'true');
    assert.equal(await command('focus').getAttribute('aria-checked'), 'false');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('.focus-mode').waitFor();
    assert.equal(await page.getByRole('menu').count(), 0);

    await trigger.click();
    await command('view').hover();
    await command('focus').waitFor();
    assert.equal(await command('focus').getAttribute('aria-checked'), 'true');
    await command('focus').click();
    await page.locator('.focus-mode').waitFor({ state: 'hidden' });
    await trigger.click();
    await command('view').click();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await activeCommand(), 'view');
    await page.keyboard.press('Escape');
    assert.equal(await trigger.evaluate(element => element === document.activeElement), true);

    await trigger.click();
    await command('view').click();
    await command('sidebar').click();
    await page.locator('.sidebar-collapsed').waitFor();
    await page.keyboard.press('Control+j');
    await trigger.click();
    await command('view').click();
    await command('sidebar').click();
    assert.equal(await page.locator('.focus-mode, .sidebar-collapsed').count(), 0);

    await page.keyboard.press('Control+n');
    await page.locator('.cm-content').waitFor();
    await trigger.click();
    for (const id of ['save', 'save-as', 'image', 'export', 'print']) assert.equal(await command(id).isEnabled(), true);
    assert.equal(await command('open').locator('kbd').innerText(), 'Ctrl+O');
    await command('export').hover();
    const submenu = page.getByRole('menu', { name: 'Export', exact: true });
    await submenu.waitFor();
    assert.deepEqual(await submenu.getByRole('menuitem').allTextContents(), ['HTML page…', 'PNG image…', 'Markdown and images (ZIP)…']);
    const subBounds = await submenu.boundingBox();
    assert.ok(subBounds.x + subBounds.width <= 820 && subBounds.y + subBounds.height <= 560);
    await page.screenshot({ path: '/tmp/markit-menu-after.png', clip: { x: 0, y: 0, width: 600, height: 500 } });
    await command('html').focus();
    await page.keyboard.press('Escape');
    assert.equal(await activeCommand(), 'export');
    assert.equal(await submenu.count(), 0);
    await page.keyboard.press('Escape');
    await trigger.click();
    await page.mouse.click(750, 520);
    assert.equal(await page.getByRole('menu').count(), 0);

    // The titlebar menu remains usable when a webview is shorter than the desktop minimum.
    await page.setViewportSize({ width: 480, height: 300 });
    await trigger.click();
    await page.keyboard.press('End');
    assert.equal(await activeCommand(), 'about');
    const shortBounds = await root.boundingBox();
    assert.ok(shortBounds.y + shortBounds.height <= 292);
    assert.equal(await root.evaluate(element => element.scrollHeight > element.clientHeight && element.scrollTop > 0), true);
    await command('export').scrollIntoViewIfNeeded();
    await command('export').click();
    const smallSubBounds = await page.locator('#command-submenu').boundingBox();
    assert.ok(smallSubBounds.x >= 0 && smallSubBounds.x + smallSubBounds.width <= 480 && smallSubBounds.y + smallSubBounds.height <= 300);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('menu').count(), 0);
    await page.setViewportSize({ width: 820, height: 560 });
    await trigger.click();
    await command('settings').click();
    await page.locator('.settings-row').first().getByRole('button', { name: 'English', exact: true }).click();
    await page.locator('.settings-modal').getByRole('button', { name: 'Close', exact: true }).click();
    await trigger.click();
    await page.getByRole('menuitem', { name: '导出', exact: true }).hover();
    await page.getByRole('menuitem', { name: 'Markdown 与图片（ZIP）…', exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/markit-menu-after.png', clip: { x: 0, y: 0, width: 600, height: 500 } });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}
