const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!/^[\w.-]+\.(html|js|css|png|webp|webmanifest)$/.test(file) || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  if (file === 'accounts.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    res.end(`
      import { driverNavigation } from '/navigation.js';
      import { mountAppSettings } from '/app-settings.js';
      const $ = id => document.getElementById(id);
      $('boot').hidden = true;
      $('sessionUI').hidden = false;
      $('driverChat').hidden = false;
      $('driverChat').textContent = 'Chat with Admin';
      window.changes = [];
      const nav = driverNavigation($('driverWorkspace'), (page, prior) => changes.push([page, prior]));
      const banner=$('tripOfferBanner');
      document.body.append(banner);
      banner.onclick=()=>{banner.hidden=true;nav.select('ride');};
      window.requests = [];
      window.settings = mountAppSettings({
        app:'driver',hasLocation:true,onOpenRide:()=>nav.select('ride'),
        requestLocation:async()=>{requests.push('location');return true;},
        requestNotifications:async()=>{requests.push('notification');return true;},
      });
      window.mode = value => {
        settings.setAccess(value === 'approved');
        $('calculator').hidden = value !== 'approved';
        nav.show(value);
      };
      mode('approved');
    `);
    return;
  }
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', webmanifest: 'application/manifest+json' };
  res.setHeader('Content-Type', types[file.split('.').at(-1)]);
  res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let b;
  try {
    b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
    const page = await b.newPage();
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    for (const [width, height] of [[320, 568], [390, 844], [360, 800], [844, 390], [768, 1024], [1024, 768], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForSelector('#driverTabs');
      assert.deepEqual(await page.getByRole('tab').allTextContents().then((x) => x.map((v) => v.trim())), ['Profile', 'Calculator', 'Chat', 'Ride']);
      assert.equal(await page.isVisible('#panel-finance'), true);
      // Fixed banner must be clickable over the calculator even at small viewport sizes.
      await page.evaluate(()=>document.getElementById('tripOfferBanner').hidden=false);
      await page.locator('#tripOfferBanner').click({timeout:4000});
      assert.equal(await page.isVisible('#panel-ride'),true);
      assert.equal(await page.isVisible('#tripOfferBanner'),false);
      await page.click('#tab-finance');
      for (const name of ['profile', 'chat', 'ride', 'finance']) {
        await page.click('#tab-' + name);
        assert.equal(await page.getByRole('tabpanel').count(), 1);
        assert.equal(await page.getByRole('tabpanel').getAttribute('id'), 'panel-' + name);
        assert.equal(await page.locator('#calculator').evaluate((el) => el.hidden), false, 'approval survives tab changes');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'no horizontal overflow');
        const button = await page.locator('#tab-' + name).boundingBox();
        assert.ok(button.height >= 44 && button.y + button.height <= height);
      }
    }
    await page.focus('#tab-finance');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-chat');
    assert.equal(await page.isVisible('#panel-finance'), true, 'arrow moves focus, not selection');
    await page.keyboard.press('Enter');
    assert.equal(await page.isVisible('#panel-chat'), true);
    await page.click('#tab-ride');
    assert.deepEqual(await page.evaluate(() => changes.at(-1)), ['ride', 'chat']);
    await page.setViewportSize({width:390,height:844});
    assert.deepEqual(await page.evaluate(() => requests), []);
    await page.evaluate(() => settings.showPermissions('driver'));
    const intro = page.locator('.cd-settings-intro');
    await intro.getByRole('button',{name:'Allow location permission'}).click();
    await intro.getByText('Location permission granted. Your position was not saved or shared.').waitFor();
    await intro.getByRole('button',{name:'Enable device alerts'}).click();
    await intro.getByText('Device alerts enabled while the app is running.').waitFor();
    assert.deepEqual(await page.evaluate(() => requests), ['location','notification']);
    await intro.getByRole('button',{name:'Open settings'}).click();
    const settingsPage = page.locator('#appSettings');
    await settingsPage.waitFor();
    assert.equal((await settingsPage.boundingBox()).width,390);
    assert.equal(await settingsPage.getByRole('switch',{name:'Night mode'}).getAttribute('aria-checked'),'true');
    await settingsPage.getByText('Notification settings guide').click();
    await settingsPage.getByLabel('Device',{exact:true}).selectOption('apple');
    await settingsPage.getByText(/Add to Home Screen/).waitFor();
    assert.deepEqual(await page.evaluate(() => requests), ['location','notification']);
    await settingsPage.getByRole('button',{name:'Open Ride'}).click();
    assert.equal(await settingsPage.isVisible(),false);
    assert.equal(await page.isVisible('#panel-ride'),true);
    await page.evaluate(() => settings.showPermissions('driver'));
    assert.equal(await intro.isVisible(),false);
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await settingsPage.getByRole('button',{name:'Done'}).click();
    assert.equal(await settingsPage.isVisible(),false);
    await page.evaluate(() => mode('pending'));
    assert.equal(await page.isVisible('#driverTabs'), false);
    assert.equal(await page.isVisible('#panel-profile'), true);
    assert.equal(await page.isVisible('#dutyToggle'), false);
    assert.equal(await page.isVisible('#driverChat'), false);
    assert.equal(await page.isVisible('#calculator'), false);
    assert.equal(await page.locator('#sessionUI').evaluate((el) => el.parentElement.id), 'profileSession');
    await page.evaluate(() => mode('off'));
    assert.equal(await page.isVisible('#driverWorkspace'), false);
    assert.equal(await page.locator('#sessionUI').evaluate((el) => el.parentElement.id), 'account');
    const authUI = page.locator('#authUI');
    const computed = prop => authUI.evaluate((el, key) => getComputedStyle(el)[key], prop);
    await authUI.evaluate((el) => { el.hidden = false; el.dataset.authMode = 'signup'; });
    assert.equal(await computed('backgroundColor'), 'rgb(18, 19, 22)');
    assert.equal(await computed('borderRadius'), '24px');
    assert.ok((await authUI.boundingBox()).width < 390);
    assert.deepEqual(issues, []);
    console.log('Driver navigation: seven viewports, keyboard, Settings setup, and pending/off gates passed.');
  } finally {
    await b?.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
