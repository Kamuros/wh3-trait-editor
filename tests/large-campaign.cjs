// Valid compact nodes can exceed an arbitrary visit count in a modest-sized save.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),http=require('node:http');
const {fixture}=require('./fixtures/synthetic.cjs'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),ctx=vm.createContext({TextDecoder});ctx.window=ctx;
for(const name of ['game-data','lzma','esf','inventory','savefile'])vm.runInContext(fs.readFileSync(path.join(root,'js',name+'.js'),'utf8'),ctx);
const {TwSave:Save,TwLzma:Lzma}=ctx;
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const variable=n=>{const a=[n%128];while(n=Math.floor(n/128))a.unshift(128|n%128);return Buffer.from(a)};
const record=(id,parts)=>{const b=Buffer.concat(parts);return Buffer.concat([Buffer.from([0xa0]),u16(id),Buffer.from([0]),variable(b.length),b])};
const array=b=>Buffer.concat([Buffer.from([0x46]),variable(b.length),b]);
(async()=>{
 const raw=fixture(1,0xabcb,'v9.0.6  Build 52024.4447449 (modded)',16000001),props=Uint8Array.from([93,0,0,4,0]);
 const packed=await Lzma.encode(raw,props),body=record(0,[record(1,[array(packed),record(2,[Buffer.concat([Buffer.from([8]),u32(raw.length)]),array(props)])])]);
 const names=['ROOT','COMPRESSED_DATA','COMPRESSED_DATA_INFO'];
 const bytes=Buffer.concat([u32(0xabcb),u32(0),u32(0),u32(16+body.length),body,u16(names.length),...names.flatMap(n=>[u16(n.length),Buffer.from(n)]),u32(0),u32(0)]);
 const model=await Save.load(bytes,async()=>{});
 assert.deepEqual(Array.from(model.problems),[],'A valid large campaign must not lose its compressed section');
 assert.equal(model.editBlockers.length,0);assert.equal(model.playerCharacters.length,2);
 assert(Buffer.from(await Save.build(model,new Map(),async()=>{})).equals(bytes));
 const edits=new Map([[model.playerCharacters[0],'wh2_main_skill_innate_all_intelligent']]);
 const output=await Save.build(model,edits,async()=>{});assert.equal((await Save.verify(output,model,edits,async()=>{})).length,0);
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));if(!f.startsWith(root+'/')){res.writeHead(403);res.end();return;}fs.readFile(f,(e,b)=>{res.writeHead(e?404:200,{'Content-Type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});res.end(e?'Not found':b);});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
 try {
  const page=await browser.newPage();page.setDefaultTimeout(60000);
  await page.goto(process.env.TEST_EDITOR_URL||`http://127.0.0.1:${server.address().port}/`);
  await page.locator('#file').setInputFiles({name:'large-campaign.save',mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Loaded'));
  assert(!(await page.locator('#compatibility').innerText()).includes('Read-only'));
  await page.locator('#inactive').check();assert.equal(await page.locator('#rows tr').count(),2);
  await page.locator('#rows select').first().selectOption('wh2_main_skill_innate_all_intelligent');
  const done=page.waitForEvent('download');await page.locator('#build').click();const downloaded=fs.readFileSync(await (await done).path());
  assert.equal((await Save.verify(downloaded,model,edits,async()=>{})).length,0);
  console.log('PASS: >16 million valid nodes in compressed campaign; character recovery, no-edit identity, byte-verified edit and browser-worker load/export; reported modded 9.0.6 header accepted');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
