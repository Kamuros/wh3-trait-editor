const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {fixture}=require('./fixtures/names.cjs');const ctx=vm.createContext({TextDecoder});ctx.window=ctx;
for(const f of ['game-data','traits-ko','localisation','esf','inventory','savefile'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),ctx);
const {TwSave:S,TwGameData:D,TwInventory:I,TwLabels:L}=ctx;
(async()=>{
 const regular=new Set(D.regularSubtypes),owners=Object.entries(D.factions);let contexts=0;
 for(const patch of ['9.0.5','9.0.6']){
  const all=patch==='9.0.5'?D.traitRules905:D.traitRules;
  for(const [subtype,rules] of Object.entries(all)){
   for(const [key] of rules) {
    const label=L.trait(new Map(),key);
    assert.match(ctx.TwKoreanTraits[label],/[가-힣]/,label);
   }
   if(!regular.has(subtype))continue;
   const seen=new Set();
   for(const [key,agent,faction,culture,nodeFaction,nodeCulture] of rules){
    const owner=owners.find(([f,c])=>(!faction||faction===f)&&(!nodeFaction||nodeFaction===f)&&(!culture||culture===c)&&(!nodeCulture||nodeCulture===c));
    if(!owner)continue;
    const tag=agent+'|'+owner[0];if(seen.has(tag))continue;seen.add(tag);contexts++;
    const ch={innateKey:key,gamePatch:patch,faction:owner[0],direct:new Map([[12,agent],[13,subtype]]),segment:{signature:0xabcb,ascii:new Map(),asciiIndex:new Map(),asciiCount:0}};
    const actual=S.optionsFor(ch,new Map(),13).map(o=>o.key);
    const expected=new Set(rules.filter(([k,a,f,c,nf,nc])=>(!a||a===agent)&&(!f||f===owner[0])&&(!c||c===owner[1])&&(!nf||nf===owner[0])&&(!nc||nc===owner[1])).map(r=>r[0]));
    assert.deepEqual(new Set(actual),expected); // Empty donor pool AND string table.
    assert(actual.every(k=>D.backgroundSkills.includes(k)));
   }
  }
 }
 const ch={innateKey:'wh2_main_skill_innate_all_cunning',gamePatch:'9.0.6',faction:'wh3_dlc29_nag_host_of_nagash',direct:new Map([[12,'general'],[13,'wh2_dlc09_tmb_tomb_king']]),segment:{signature:0xabcb,ascii:new Map(),asciiIndex:new Map(),asciiCount:0}};
 const choices=S.optionsFor(ch,new Map(),13).map(o=>o.key);
 for(const key of ['wh3_dlc29_skill_innate_nag_herald_of_undeath','wh3_dlc29_skill_innate_nag_flesh_crafter','wh3_dlc29_skill_innate_nag_accursed_herald'])assert(choices.includes(key));
 assert(!choices.includes('wh2_dlc09_skill_innate_tmb_scavenger'));
 assert(!choices.includes('wh3_main_skill_innate_nag_herald')); // zero weighting; scripted, not randomly obtainable
 const nonstandard='wh3_dlc25_skill_emp_innate_inventor';
 const m=await S.load(fixture('v9.0.6 Build 999','resolved',[nonstandard,'wh2_main_skill_innate_all_strong']),async()=>{});
 assert.equal(m.playerCharacters[0].innateKey,nonstandard);assert(L.hasTraitLabel(new Map(),nonstandard));
 assert(I.isMount('wh2_dlc09_anc_mount_tmb_tomb_prince_skeletal_steed'));assert(I.isMount('mod_anc_mount_example'));assert(!I.isMount('wh_main_anc_talisman_talisman_of_preservation'));
 assert(m.inventory.owned.some(item=>I.isMount(item.key))); // Hidden, preserved and still included in ID validation.
 console.log(`PASS: ${contexts} version/subtype/faction contexts offer complete eligible pools without donors; Nagash planner examples; nonstandard trait IDs; preserved mounts`);
})().catch(e=>{console.error(e);process.exitCode=1});
