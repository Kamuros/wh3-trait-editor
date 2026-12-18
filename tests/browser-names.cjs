// Self-contained browser regression; Playwright is a test-only dependency.
const { chromium } = require('playwright'), fs = require('node:fs'), http = require('node:http'), path = require('node:path'), assert = require('node:assert/strict');
const { fixture } = require('./fixtures/names.cjs');
const root = path.resolve(__dirname, '..');
(async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost'), file = path.resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(root + '/')) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, data) => { res.writeHead(error ? 404 : 200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' }); res.end(error ? 'Not found' : data); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    for (const scenario of ['normal', 'retry', 'failed', 'absent', 'unknown', '9.0.6', 'ko']) {
      const korean = scenario === 'ko';
      const page = await browser.newPage({locale: korean ? 'ko-KR' : 'en-US'}), errors = [], requests = [];
      page.on('pageerror', e => errors.push(e.message)); page.on('request', r => requests.push(r.url()));
      let catalogRequests = 0;
      await page.route('**/js/game-data.js?*', route => {
        catalogRequests++;
        return scenario === 'failed' || (scenario === 'retry' && catalogRequests === 1) ? route.abort() : route.continue();
      });
      await page.goto(base);
      if (['retry', 'failed'].includes(scenario)) assert.match(await page.locator('#catalog-status').innerText(), /failed to load/);
      await page.locator('#file').setInputFiles({ name: 'synthetic.save', mimeType: 'application/octet-stream', buffer: fixture(korean || scenario === '9.0.6' ? 'v9.0.6 Build 999' : undefined, scenario) });
      await page.waitForSelector('#rows tr');
      if (korean) {
        assert.equal(await page.locator('html').getAttribute('lang'), 'ko');
        assert.match(await page.locator('#rows').innerText(), /교활함/);
        await page.locator('#search').fill('교활함');
        assert.equal(await page.locator('#rows tr').count(), 1);
        await page.locator('#ui-language').selectOption('en');
        assert.equal(await page.locator('#rows tr').count(), 1);
        await page.locator('#ui-language').selectOption('ko');
        await page.locator('#search').fill('');
        await page.locator('#language-panel summary').click();
        const text = [
          'names_name_2051207878\t로데리카',
          'character_skills_localised_name_wh2_main_skill_innate_all_cunning\t게임 번역',
          'ancillaries_onscreen_name_wh_main_anc_talisman_talisman_of_preservation\t보존의 부적'
        ].join('\n');
        await page.locator('#language').setInputFiles({name:'ko.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from(text)});
        await page.waitForSelector('#language-status.ok');
        assert.match(await page.locator('#rows').innerText(), /로데리카/);
        assert.match(await page.locator('#rows').innerText(), /게임 번역/);
        assert.match(await page.locator('#inventory-rows').innerText(), /보존의 부적/);
        await page.setViewportSize({width:320, height:800});
        assert(await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].every(e => e.scrollWidth <= e.clientWidth)));
        await page.locator('#ui-language').selectOption('en');
        assert.match(page.url(), /lang=en/);
      }
      assert.match(await page.locator('#status').innerText(), /^Loaded/);
      assert.equal(await page.locator('#rows tr').count(), 2);
      assert.equal(await page.locator('#inventory-rows tr').count(), 1);
      assert(!/mount|skeletal steed/i.test(await page.locator('#inventory-rows').innerText()));
      assert.match(await page.locator('#inventory-summary').innerText(), /1 unequipped/);
      if (korean) {
        assert.match(await page.locator('#rows').innerText(), /로데리카/);
      } else if (['normal', 'retry', '9.0.6'].includes(scenario)) {
        assert.match(await page.locator('#rows tr').first().innerText(), /Roderika Barrichmere/);
        assert(await page.locator('#name-diagnostics-panel').isHidden());
      } else {
        assert(await page.locator('#name-diagnostics-panel').isVisible());
        await page.locator('#name-diagnostics-panel summary').click();
        const download = page.waitForEvent('download'); await page.locator('#download-name-diagnostics').click();
        const report = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
        assert.equal(report.unresolved, 2); assert.equal(report.withoutNameFields, scenario === 'absent' ? 2 : 0);
        assert.equal(report.catalog.available, scenario !== 'failed');
        assert(!JSON.stringify(report).includes('synthetic.save'));
      }
      if (scenario === 'retry' || scenario === 'failed') assert.equal(catalogRequests, scenario === 'retry' ? 3 : 2);
      if (scenario === 'failed') {
        assert.match(await page.locator('#compatibility').innerText(), /Read-only/);
        assert(await page.locator('#build').isDisabled()); assert(await page.locator('#add-item').isDisabled());
        for (const select of await page.locator('#rows select').all()) assert(await select.isDisabled());
      }
      if (scenario === 'normal') {
        await page.locator('#language-panel summary').click();
        await page.locator('#language').setInputFiles({name:'untrusted.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from('names_name_2051207878\t<img src=x onerror="window.injected=true">\n')});
        await page.waitForFunction(() => document.getElementById('language-status').className === 'ok');
        assert.match(await page.locator('#rows').innerText(), /<img src=x/);
        assert.equal(await page.locator('#rows img').count(), 0); assert.equal(await page.evaluate(() => window.injected), undefined);
      }
      if (scenario === '9.0.6') {
        assert.equal(await page.locator('#compatibility').innerText(), '');
        assert.equal(await page.locator('#rows select:enabled').count(), 2);
        await page.locator('#rows select').first().selectOption('wh2_main_skill_innate_all_disciplined');
        assert(!(await page.locator('#build').isDisabled()));
        const pending = page.waitForEvent('download'); await page.locator('#build').click();
        const result = await pending; assert(fs.statSync(await result.path()).size > 0);
        assert.match(await page.locator('#export-status').innerText(), /Download requested/);
        assert(await page.locator('#download-again').isVisible());
      }
      if (scenario === 'absent') assert(await page.locator('#language-link').isHidden());
      await page.setViewportSize({ width: 320, height: 800 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      assert(requests.every(url => url.startsWith(base))); assert.deepEqual(errors, []);
      if (korean) {
        await page.goto(base + '?lang=ko');
        await page.locator('#file').setInputFiles({name:'new.save', mimeType:'application/octet-stream', buffer:fixture('v10.0.0 Build 1')});
        await page.waitForSelector('#compatibility.error');
        assert.match(await page.locator('#compatibility').innerText(), /읽기 전용/);
        assert(await page.locator('#build').isHidden());
      }
      await page.close();
    }
    console.log('PASS: Korean detection, search and game overrides, browser names, catalog retry/failure, inventory fallback, missing fields vs translations, diagnostic download, 9.0.6 verified download, mobile reflow, no storage or external requests');
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
