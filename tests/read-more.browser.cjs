const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('request', request => requests.push(request.url()));
    const copy = 'This is a supplementary description to help drivers and administrators understand how the app works. It explains optional information rather than hiding a status or a calculation. A hidden detail should be visible again after expanding.';
    await page.setContent(`
      <!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
      <main><section id="admin"><p id="description" data-read-more>${copy} <a href="#help">Details link</a></p></section>
        <section id="driver" role="tabpanel"></section>
        <section id="offline"><p data-read-more>${copy}</p></section>
        <section id="intact"><p data-read-more>Short text.</p><p role="alert" data-read-more>${copy}</p><p>${copy}</p>
          <form><p data-read-more>${copy}</p></form></section>
      </main></html>`);
    await page.addStyleTag({ content: readFileSync('read-more.css', 'utf8') });
    await page.context().setOffline(true);
    await page.addScriptTag({ content: readFileSync('read-more.js', 'utf8') });
    const adminButton = page.locator('#admin .cd-description-toggle');
    const driver = page.locator('#driver');
    const offlineButton = page.locator('#offline .cd-description-toggle');
    const description = page.locator('#description');
    await adminButton.waitFor();
    assert.equal(await adminButton.getAttribute('aria-controls'), 'description');
    assert.equal(await page.locator('#intact .cd-description-toggle').count(), 0);
    assert.equal(await description.isVisible(), false);
    assert.match(await page.locator('#admin .cd-description-preview').innerText(), /…$/u);
    for (const width of [320, 390, 1100]) {
      await page.setViewportSize({ width, height: 730 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await adminButton.focus();
      await page.keyboard.press('Enter');
      assert.equal(await adminButton.getAttribute('aria-expanded'), 'true');
      assert.equal(await adminButton.textContent(), 'Show less');
      assert.equal(await page.getByRole('link', {name:'Details link'}).isVisible(), true);
      assert.equal(await offlineButton.getAttribute('aria-expanded'), 'false');
      await page.keyboard.press('Space');
      assert.equal(await adminButton.getAttribute('aria-expanded'), 'false');
      assert.equal(await adminButton.textContent(), 'Show full');
    }
    await driver.evaluate((container, copy) => {
      const p = document.createElement('p');
      p.dataset.readMore = '';
      p.textContent = 'Trip notes: ' + copy;
      container.append(p);
    }, copy);
    const driverButton = driver.getByRole('button', { name: 'Show full' });
    await driverButton.click();
    assert.equal(await driver.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded'), 'true');
    await driver.locator('p[data-read-more]').evaluate(el => { el.textContent = 'Short update.'; });
    await driver.locator('.cd-description-toggle').waitFor({state:'detached'});
    assert.equal(await driver.getByText('Short update.').isVisible(), true);
    await driver.locator('p[data-read-more]').evaluate((el, copy) => { el.textContent = copy; }, copy);
    await driverButton.waitFor();
    assert.equal(await driver.locator('.cd-description-toggle').count(), 1);
    await driver.locator('p[data-read-more]').evaluate(el => { el.remove(); });
    await driver.locator('.cd-description-toggle').waitFor({state:'detached'});
    const replaceDriverNote = key => driver.evaluate((el, {key, copy}) => {
      const p = document.createElement('p');
      p.dataset.readMore = '';
      p.dataset.readMoreKey = key;
      p.textContent = copy;
      el.replaceChildren(p);
    }, {key, copy});
    await replaceDriverNote('trip-1:notes');
    await driverButton.click();
    await replaceDriverNote('trip-1:notes');
    await driver.getByRole('button', { name: 'Show less' }).waitFor();
    await replaceDriverNote('trip-2:notes');
    await driverButton.waitFor();
    await replaceDriverNote('trip-1:notes');
    await driver.getByRole('button', { name: 'Show less' }).click();
    await replaceDriverNote('trip-1:notes');
    await driverButton.waitFor();
    await offlineButton.click();
    assert.equal(await offlineButton.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log('Disclosure passed: 320 / 390 / 1100 px, keyboard, links, independent states, mutation lifecycle and offline.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
