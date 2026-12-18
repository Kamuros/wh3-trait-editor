const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),file=path.join(__dirname,'inventory.cjs'),mod=new Module(file);mod.filename=file;mod.paths=module.paths;
mod._compile(fs.readFileSync(file,'utf8').split('(async()=>{')[0]+'\nmodule.exports={fixture};',file);
(async()=>{
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));if(!f.startsWith(root+'/')){res.writeHead(403);res.end();return;}fs.readFile(f,(e,b)=>{res.writeHead(e?404:200,{'Content-Type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});res.end(e?'Not found':b);});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 await page.locator('#file').setInputFiles({name:'history.save',mimeType:'application/octet-stream',buffer:mod.exports.fixture(255,1,false,'v9.0.6 Build 999')});
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Loaded'));
 const alternatives=await page.locator('#rows select').first().evaluate(e=>[...e.options].map(o=>o.value).filter(v=>v!==e.value));
 for(let i=0;i<10;i++){await page.locator('#rows select').first().selectOption(alternatives[i%2]);await page.locator('#add-item').click();}
 const pending=await page.locator('#pending').innerText();assert.match(pending,/10 item addition/);
 const selected=await page.locator('#rows select').first().inputValue();
 await page.locator('#ui-language').selectOption('ko');
 assert.equal(await page.locator('#rows select').first().inputValue(),selected);
 assert.match(await page.locator('#pending').innerText(),/특성 변경 1건 · 아이템 추가 10개/);
 assert.match(await page.locator('#item-pending').innerText(),/삭제/);
 await page.locator('#ui-language').selectOption('en');
 assert.equal(await page.locator('#pending').innerText(),pending);
 for(let i=0;i<20;i++)await page.locator('#undo').click();assert.match(await page.locator('#pending').innerText(),/No changes/);
 for(let i=0;i<20;i++)await page.locator('#redo').click();assert.equal(await page.locator('#pending').innerText(),pending);
 await page.locator('#reset').click();await page.locator('#undo').click();assert.equal(await page.locator('#pending').innerText(),pending);
 await page.getByText('Review changes',{exact:true}).click();
 const logEvent=page.waitForEvent('download');await page.locator('#export-log').click();const log=JSON.parse(fs.readFileSync(await (await logEvent).path(),'utf8'));assert.equal(log.length,2);
 await page.locator('#item-search').fill('talisman_of_preservation');assert.equal(await page.locator('#item-choice option').count(),1);
 let saveDownloads=0;page.on('download',d=>{if(d.suggestedFilename().endsWith('.save'))saveDownloads++;});
 await page.route('**/js/worker.js?*',async route=>{await new Promise(r=>setTimeout(r,500));await route.continue().catch(()=>{});});
 await page.locator('#build').click();await page.locator('#cancel-job').click();await page.waitForFunction(()=>document.querySelector('#export-status').textContent.includes('Cancelled'));
 assert.equal(saveDownloads,0);assert.equal(await page.locator('#pending').innerText(),pending);await page.unroute('**/js/worker.js?*');
 const downloadEvent=page.waitForEvent('download');await page.locator('#build').click();const download=await downloadEvent;
 assert.equal(download.suggestedFilename(),'history_edited.save');assert(await page.locator('#restore').isVisible());await page.locator('#restore summary').click();assert.match(await page.locator('#restore').innerText(),/save_games/);
 await page.locator('#file').setInputFiles({name:'result.save',mimeType:'application/octet-stream',buffer:fs.readFileSync(await download.path())});
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Loaded result.save.');
 assert.match(await page.locator('#inventory-summary').innerText(),/11 unequipped/);assert.match(await page.locator('#pending').innerText(),/No changes/);assert(await page.locator('#undo').isDisabled());assert.deepEqual(errors,[]);
 console.log('PASS: 20 mixed undo/redo actions, reversible clear, JSON log, item search, worker cancellation without download, verified combined export and reload, fresh-session history reset');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
