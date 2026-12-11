const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), ctx=vm.createContext({TextDecoder});ctx.window=ctx;
for(const name of ['game-data','lzma','esf','inventory','savefile'])vm.runInContext(fs.readFileSync(path.join(root,'js',name+'.js'),'utf8'),ctx);
const r={seed:20261211,cases:0,rejected:0,readOnly:0,readable:0,maxMs:0,errorExamples:[],deep:null,bomb:null};
let seed=r.seed;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed};
async function check(bytes){
 const start=performance.now();r.cases++;
 try{const m=await ctx.TwSave.load(bytes,async()=>{});if(m.editBlockers.length)r.readOnly++;else r.readable++;}
 catch(e){r.rejected++;if(r.errorExamples.length<12&&!r.errorExamples.includes(e.message))r.errorExamples.push(e.message);}
 r.maxMs=Math.max(r.maxMs,performance.now()-start);
}
(async()=>{
 for(const name of ['abca.esf','abcb.esf']){
  const original=fs.readFileSync(path.join(root,'tests/fixtures',name));
  for(let end=0;end<original.length;end++)await check(original.subarray(0,end));
  for(let i=0;i<750;i++){const b=Buffer.from(original);for(let j=0,n=1+rand()%4;j<n;j++)b[rand()%b.length]=rand()%256;await check(b);}
  for(const pos of [0,12,original.readUInt32LE(12),original.length-8]){const b=Buffer.from(original);b.fill(255,pos,Math.min(b.length,pos+4));await check(b);}
 }
 const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
 const variable=n=>{const a=[n%128];while(n=Math.floor(n/128))a.unshift(128|n%128);return Buffer.from(a)};
 const rec=b=>Buffer.concat([Buffer.from([0xa0,0,0,0]),variable(b.length),b]);
 const container=b=>Buffer.concat([u32(0xabcb),u32(0),u32(0),u32(16+b.length),b,u16(1),u16(4),Buffer.from('ROOT'),u32(0),u32(0)]);
 let b=rec(Buffer.alloc(0));for(let i=0;i<520;i++)b=rec(b);
 const deep=await ctx.TwSave.load(container(b),async()=>{});r.deep={bytes:16+b.length+18,malformed:deep.root.scanStats.malformedRecords,blockers:deep.editBlockers};assert(deep.editBlockers.some(s=>s.includes('fully read')));
 try{await ctx.TwLzma.decode(Uint8Array.of(0,0,0,0,0),Uint8Array.of(93,0,0,4,0),256*1024*1024+1);throw Error('Accepted oversized output');}catch(e){assert.match(e.message,/256 MiB limit/);r.bomb=e.message;}
 r.maxMs=Math.round(r.maxMs*100)/100;r.peakRssBytes=process.resourceUsage().maxRSS*1024;
 console.log(JSON.stringify(r,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
