const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({TextDecoder});ctx.window=ctx;
for(const f of ['game-data','localisation','lzma','esf','inventory','savefile'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),ctx);
const {TwSave:Save,TwInventory:Inv,TwLabels:Labels,TwLzma:Lzma,TwGameData:Data}=ctx;
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const varint=n=>{const a=[n%128];while(n=Math.floor(n/128))a.unshift(128|n%128);return Buffer.from(a)};
const faction='wh3_dlc29_nag_host_of_nagash',existing='wh_main_anc_talisman_talisman_of_preservation',newKey='wh_main_anc_magic_standard_banner_of_swiftness';
function fixture(next=255,count=1,includesCount=false,version='v9.0.5 Build 51143.4399233',regularType='wh_main_vmp_master_necromancer'){
 const names=[],strings=[];
 const name=s=>{if(!names.includes(s))names.push(s);return names.indexOf(s)};
 const str=s=>{if(!strings.includes(s))strings.push(s);return Buffer.concat([Buffer.from([15]),u32(strings.indexOf(s))])};
 const num=n=>Buffer.from(Inv.uint(n));
 const rec=(n,parts)=>{const body=Buffer.concat(parts);return Buffer.concat([Buffer.from([0xa0]),u16(name(n)),Buffer.from([0]),varint(body.length),body])};
 const arr=(n,parts)=>{const body=Buffer.concat(parts.map(b=>Buffer.concat([varint(b.length),b]))),c=varint(parts.length);return Buffer.concat([Buffer.from([0xe0]),u16(name(n)),Buffer.from([0]),varint(body.length+(includesCount?c.length:0)),c,body])};
 const date=()=>rec('DATE',[num(87),num(2),num(0),num(0)]);
 const item=(id,key)=>rec('ANCILLARY',[num(id),str(key),date(),num(0),num(4)]);
 const detail=(id,type,trait)=>{const f=Array.from({length:31},()=>num(0));f[3]=str(faction);f[4]=num(100+id);f[12]=str('general');f[13]=str(type);f[22]=num(id);return rec('CHARACTER_DETAILS',[...f,str(trait)])};
 const header=Array.from({length:15},()=>num(0));header[14]=str(version);
 const counters=Array.from({length:27},()=>num(0));counters[26]=num(next);
 const roster=[1,2,3].map(id=>rec('CHARACTER',[num(0),num(100+id),str('general'),num(id)]));
 const body=rec('ROOT',[rec('SAVE_GAME_HEADER',header),rec('CAMPAIGN_SETUP_LOCAL',[str(faction)]),rec('CAMPAIGN_COMMAND_QUEUE_INDEX_TABLES',counters),rec('CAMPAIGN_CALENDAR',[date()]),rec('WORLD',[
  rec('FACTION',[num(0),str(faction),rec('ANCILLARY_POOL',[arr('ANCILLARIES',Array.from({length:count},(_,i)=>item(next-1-i,existing)))]),...roster]),
  rec('FACTION',[num(0),str('wh3_main_ksl_the_ice_court'),rec('ANCILLARY_POOL',[arr('ANCILLARIES',[item(1,existing)])])]),
  detail(1,'wh3_dlc29_nag_nagash','wh3_skill_innate_test_unique'),detail(2,regularType,version.startsWith('v9.0.6 ')?'wh2_main_skill_innate_all_cunning':'wh2_main_skill_innate_all_cunning'),detail(3,regularType,version.startsWith('v9.0.6 ')?'wh2_main_skill_innate_all_intelligent':'wh2_main_skill_innate_all_intelligent'),
  rec('OPAQUE',[Buffer.from('09ffffffffffffffff0affffffff','hex')])])]);
 const footer=Buffer.concat([u16(names.length),...names.flatMap(n=>[u16(n.length),Buffer.from(n)]),u32(0),u32(strings.length),...strings.flatMap((s,i)=>[u32(s.length),Buffer.from(s),u32(i)])]);
 return Buffer.concat([u32(0xabcb),u32(0),u32(0),u32(16+body.length),body,footer,Buffer.from([0xef,0xbb,0xbf,13,10,0,255])]);
}
async function wrap(raw){
 const packed=await Lzma.encode(raw,Uint8Array.from([93,0,0,4,0])),names=['ROOT','COMPRESSED_DATA','COMPRESSED_DATA_INFO'];
 const rec=(id,parts)=>{const b=Buffer.concat(parts);return Buffer.concat([Buffer.from([0xa0]),u16(id),Buffer.from([0]),varint(b.length),b])};
 const arr=b=>Buffer.concat([Buffer.from([0x46]),varint(b.length),b]);
 const body=rec(0,[rec(1,[arr(packed),rec(2,[Buffer.concat([Buffer.from([8]),u32(raw.length)]),arr(Buffer.from([93,0,0,4,0]))])])]);
 return Buffer.concat([u32(0xabcb),u32(0),u32(0),u32(16+body.length),body,u16(names.length),...names.flatMap(n=>[u16(n.length),Buffer.from(n)]),u32(0),u32(0)]);
}
(async()=>{
 const additions=new Map([[existing,2],[newKey,3]]);
 // Exercise count/record-length growth, both observed array-length conventions,
 // and item counter encoding across byte boundaries, including the u32 maximum.
 for(const next of [255,65535,16777215,0xffffffff-5])for(const includesCount of [false,true]){
  const bytes=fixture(next,127,includesCount),m=await Save.load(bytes,async()=>{});
  assert.equal(m.inventory.blockers.length,0);assert.equal(m.playerCharacters.length,2);assert.equal(m.protectedCharacters.length,1);
  assert.equal(Labels.character(new Map(),{nameParts:[{key:'names_name_430348402'}]}),'Nagash');
  assert.equal(Save.optionsFor(m.protectedCharacters[0],Save.buildPools(m.characters,13),13).length,0);
  await assert.rejects(()=>Save.build(m,new Map([[m.protectedCharacters[0],'wh3_skill_innate_test_unique']]),async()=>{}),/Legendary/);
  assert(Buffer.from(await Save.build(m,new Map(),async()=>{})).equals(bytes));
  const edits=new Map([[m.playerCharacters[0],'wh2_main_skill_innate_all_intelligent']]);
  const output=await Save.build(m,edits,async()=>{},additions);assert.equal((await Save.verify(output,m,edits,async()=>{},additions)).length,0);
  const reread=await Save.load(output,async()=>{});assert.equal(reread.inventory.pool.items.length,132);assert.equal(reread.inventory.counter.value,next+5);
  assert.equal(reread.inventory.pool.segment.ascii.size,m.inventory.pool.segment.ascii.size+1);
  assert(Buffer.from(output.slice(-7)).equals(bytes.slice(-7)));assert(Buffer.from(output).includes(Buffer.from('09ffffffffffffffff0affffffff','hex')));
  const foreign=reread.segments[0].inventory.pools.find(p=>p.faction!==faction);assert.equal(foreign.items.length,1);assert.equal(foreign.items[0].id,1);
  // Corruption outside the selected fields must be rejected, even after insertions.
  const damaged=output.slice();damaged[4]^=1;assert((await Save.verify(damaged,m,edits,async()=>{},additions)).some(e=>e.includes('Unexpected byte')));
 }
 const bytes=await wrap(fixture()),m=await Save.load(bytes,async()=>{}),output=await Save.build(m,new Map(),async()=>{},additions);
 assert.equal((await Save.verify(output,m,new Map(),async()=>{},additions)).length,0);const after=await Save.load(output,async()=>{});
 assert.equal(after.root.children[0].entry.uncompressedSize,after.segments[1].buf.length);assert(after.segments[1].buf.length>m.segments[1].buf.length);
 for(const qty of [0,-1,1.5,NaN,Infinity,101,'2'])await assert.rejects(()=>Save.build(m,new Map(),async()=>{},new Map([[existing,qty]])),/quantities/);
 await assert.rejects(()=>Save.build(m,new Map(),async()=>{},new Map([[existing,100],[newKey,1]])),/100/);
 const invalid=['made_up_item','wh3_dlc29_anc_armour_morikhane_the_black_armour','wh2_dlc09_anc_mount_tmb_tomb_prince_skeletal_steed'];
 const wrongFaction=Object.keys(Data.items).find(k=>Data.items[k].pool==='anc_set_exclusive_high_elves');assert(wrongFaction);invalid.push(wrongFaction);
 for(const key of invalid)await assert.rejects(()=>Save.build(m,new Map(),async()=>{},new Map([[key,1]])),/drop pool/);
 const modded=await Save.load(fixture(255,1,false,'v9.0.5 Build 51143.4399233','unknown_mod_character'),async()=>{});
 assert(modded.playerCharacters.every(c=>c.unclassified));await assert.rejects(()=>Save.build(modded,new Map([[modded.playerCharacters[0],'wh2_main_skill_innate_all_intelligent']]),async()=>{}),/unverified/);
 const unknown=await Save.load(fixture(255,1,false,'v9.0.7 Build 999'),async()=>{});await assert.rejects(()=>Save.build(unknown,new Map(),async()=>{},additions),/Read-only/);
 // 9.0.6 inventory writes, both raw and compressed; counter, counts and unrelated bytes verified.
 for(const compressed of [false,true]){
  const raw=fixture(255,1,false,'v9.0.6 Build 999'),source=compressed?await wrap(raw):raw;
  const current=await Save.load(source,async()=>{});assert.equal(current.editBlockers.length,0);
  assert(Buffer.from(await Save.build(current,new Map(),async()=>{})).equals(source));
  const selected=new Map([[current.playerCharacters[0],'wh2_main_skill_innate_all_intelligent']]);
  const result=await Save.build(current,selected,async()=>{},additions);
  assert.equal((await Save.verify(result,current,selected,async()=>{},additions)).length,0);
  assert(Buffer.from(await Save.build(current,new Map(),async()=>{})).equals(source));
  const loaded=await Save.load(result,async()=>{});assert.equal(loaded.inventory.pool.items.length,6);assert.equal(loaded.inventory.counter.value,260);
 }
 // Full database choices: no donor, no pre-existing key, two characters sharing
 // one newly appended trait, optionally combined with new item strings.
 for (const compressed of [false,true]) for (const withItems of [false,true]) {
  const raw=fixture(255,1,false,'v9.0.6 Build 999','wh2_dlc09_tmb_tomb_king'),source=compressed?await wrap(raw):raw;
  const model=await Save.load(source,async()=>{}), key='wh3_dlc29_skill_innate_nag_herald_of_undeath';
  const character=model.playerCharacters[0], segment=character.segment;
  assert(!segment.asciiIndex.has(key));
  assert(Save.optionsFor(character,new Map(),13).some(o=>o.key===key));
  const second=withItems?'wh3_dlc29_skill_innate_nag_flesh_crafter':key;
  const edits=new Map(model.playerCharacters.map((c,i)=>[c,i?second:key])),items=withItems?additions:new Map();
  const result=await Save.build(model,edits,async()=>{},items);
  assert.equal((await Save.verify(result,model,edits,async()=>{},items)).length,0);
  const after=await Save.load(result,async()=>{});
  assert.equal(after.playerCharacters[0].innateKey,key);assert.equal(after.playerCharacters[1].innateKey,second);
  assert.equal(after.playerCharacters[0].segment.ascii.size,segment.ascii.size+(withItems?3:1));
  assert(Buffer.from(await Save.build(model,new Map(),async()=>{})).equals(source));
  const damaged=result.slice();damaged[4]^=1;assert((await Save.verify(damaged,model,edits,async()=>{},items)).length>0);
  if(compressed)assert.equal(after.root.children[0].entry.uncompressedSize,after.segments[1].buf.length);
  await assert.rejects(()=>Save.build(model,new Map([[character,'wh2_dlc09_skill_innate_tmb_scavenger']]),async()=>{}),/not eligible/);
 }
 const bad=await Save.load(fixture(),async()=>{});bad.inventory.counter.value=1;bad.inventory=Inv.read(bad);assert(bad.inventory.blockers.length);assert.throws(()=>Inv.plan(bad,additions),/IDs/);
 const full=await Save.load(fixture(0xfffffffe),async()=>{});assert.throws(()=>Inv.plan(full,additions),/range/);
 assert(Inv.inFactionSet(Data,'all',faction));assert(Inv.inFactionSet(Data,'anc_set_exclusive_nagash',faction));assert(!Inv.inFactionSet(Data,'anc_set_exclusive_high_elves',faction));assert(!Inv.inFactionSet(Data,'all','unknown_mod_faction'));
 assert.equal(Labels.trait(new Map(),'wh3_main_skill_innate_nag_herald'),'The Endless Herald');
 assert.equal(Labels.character(new Map([['names_name_430348402','Custom translation']]),{nameParts:[{key:'names_name_430348402'}]}),'Custom translation');
 assert.equal(Labels.resolve(new Map(),'__proto__'),'');assert.equal(Labels.resolve(new Map(),'constructor'),'');
 assert(!Inv.inFactionSet(Data,'all_except_khorne_dwarfs','wh_main_dwf_dwarfs'));
 assert(Inv.inFactionSet(Data,'all_except_khorne_dwarfs',faction));
 console.log('PASS: offline names; legendary edit refusal; inventory count/ID growth; new strings; combined edits; full byte verification; trailing/u64/float preservation; compressed size updates; invalid, foreign, unique, mount, quantity and version rejection');
})().catch(e=>{console.error(e);process.exitCode=1});
