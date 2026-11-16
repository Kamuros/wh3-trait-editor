// Optional end-to-end check with a private local save. Requires Playwright/Chromium
// in the test environment, not in the deployed app. Never sends the save over HTTP.
const {chromium}=require('playwright'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const sample=process.env.TEST_SAVE;if(!sample)throw new Error('Set TEST_SAVE to a local supported save.');
const root=path.resolve(__dirname,'..');
(async()=>{
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));if(!file.startsWith(root+'/')){res.writeHead(403);res.end();return;}fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(error?'Not found':data);});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/`,browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.goto(base);
 await page.evaluate(()=>{const load=TwSave.load;TwSave.load=async(...args)=>{const m=await load(...args);window.testModel??=m;return m;};});
 const start=Date.now();await page.locator('#file').setInputFiles(sample);await page.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Loaded'),{},{timeout:90000});
 const loadMs=Date.now()-start,counts=await page.evaluate(()=>({regular:testModel.playerCharacters.filter(c=>c.active).length,protected:testModel.protectedCharacters.filter(c=>c.active).length,unresolved:testModel.playerCharacters.filter(c=>c.active&&TwLabels.needsNameData(new Map(),c)).length,items:testModel.inventory.owned.length,allowed:testModel.inventory.allowed.length}));
 assert.equal(await page.locator('#rows tr').count(),counts.regular);assert.equal(counts.unresolved,0);assert(counts.protected>0);assert(counts.items>0);assert(counts.allowed>0);assert(await page.locator('#language-link').isHidden());
 assert.equal(await page.locator('#language-panel').evaluate(e=>e.open),false);
 const firstName=await page.locator('#rows tr td:first-child').first().innerText();assert(!firstName.includes('Name unavailable'));
 await page.locator('#item-type').selectOption('talisman');await page.locator('#item-choice').selectOption('wh_main_anc_talisman_talisman_of_preservation');
 await page.locator('#item-quantity').fill('1.5');await page.locator('#add-item').click();assert.equal(await page.locator('#item-quantity').getAttribute('aria-invalid'),'true');assert(await page.locator('#build').isDisabled());
 await page.locator('#item-quantity').fill('2');await page.locator('#add-item').click();assert.match(await page.locator('#pending').innerText(),/2 item addition/);assert(!(await page.locator('#build').isDisabled()));
 await page.locator('#item-pending button').click();assert(await page.locator('#build').isDisabled());
 await page.locator('#add-item').click();
 await page.locator('#item-type').selectOption('banner');await page.locator('#item-choice').selectOption('wh_main_anc_magic_standard_banner_of_swiftness');await page.locator('#item-quantity').fill('1');await page.locator('#add-item').click();assert.match(await page.locator('#pending').innerText(),/3 item addition/);
 await page.locator('#item-quantity').fill('100');await page.locator('#add-item').click();assert.match(await page.locator('#item-status').innerText(),/100 or fewer/);assert.match(await page.locator('#pending').innerText(),/3 item addition/);
 await page.locator('#item-quantity').fill('1');await page.locator('#item-type').selectOption('follower');assert((await page.locator('#item-choice option').count())>0);
 await page.locator('#add-item').click();assert.match(await page.locator('#pending').innerText(),/4 item addition/);
 // Partial translations override built-in English, while remaining names stay resolved.
 const nameKey=await page.evaluate(()=>testModel.playerCharacters.find(c=>c.active).nameParts.find(p=>p.key).key);
 await page.locator('#language-panel summary').click();await page.locator('#language').setInputFiles({name:'test-labels.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from(nameKey+'\t<img src=x onerror="window.injected=true">\n')});await page.waitForFunction(()=>document.getElementById('language-status').className==='ok');assert.equal(await page.locator('#rows img').count(),0);assert.equal(await page.evaluate(()=>window.injected),undefined);assert(await page.locator('#language-link').isHidden());assert.match(await page.locator('#pending').innerText(),/4 item addition/);
 // Keyboard and mobile page reflow; the data tables have their own scroll region.
 await page.setViewportSize({width:320,height:800});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.locator('#item-quantity').focus();assert(await page.locator('#item-quantity').evaluate(e=>e===document.activeElement));await page.setViewportSize({width:1280,height:900});
 const pending=page.waitForEvent('download',{timeout:180000}),exportStart=Date.now();await page.locator('#build').click();assert(await page.locator('#build').isDisabled());assert(await page.locator('#export-progress').isVisible());const download=await pending;const exportMs=Date.now()-exportStart;assert(fs.statSync(await download.path()).size>0);assert(await page.locator('#download-again').isVisible());assert.match(await page.locator('#export-status').innerText(),/Download requested/);
 // Loading the result starts a fresh session: additions exist, no pending changes.
 page.on('dialog',d=>d.accept());await page.locator('#file').setInputFiles(await download.path());await page.waitForFunction(()=>!document.getElementById('file').disabled,{},{timeout:90000});assert(await page.locator('#build').isDisabled());assert.match(await page.locator('#pending').innerText(),/No changes/);assert.equal(await page.locator('#item-pending li').count(),0);
 assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert(requests.every(url=>url.startsWith(base)));assert.deepEqual(errors,[]);
 console.log(JSON.stringify({loadMs,exportMs,...counts}));console.log('PASS: automatic English names, legendary exclusion, inventory queue/undo/validation, optional translations, XSS, mobile reflow, keyboard focus, verified download/reload, no storage or external requests');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
