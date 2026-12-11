const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), assert = require('node:assert/strict');
const { fixture } = require('./fixtures/names.cjs');
const ctx = vm.createContext({ TextDecoder }); ctx.window = ctx;
for (const f of ['game-data', 'localisation', 'esf', 'inventory', 'savefile']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx);
const { TwSave: S, TwInventory: I, TwLabels: L, TwEsf: E, TwGameData: D } = ctx, tick = async () => {};
(async () => {
  for (const version of ['v9.0.5 Build 51143.4399233', 'v9.0.6 Build 999']) {
    const m = await S.load(fixture(version), tick), hero = m.playerCharacters[0], other = m.characters.find(c => !m.playerCharacters.includes(c));
    const heroFields = S.detectFields(m.playerCharacters); assert.equal(heroFields.typeOrdinal, 12); assert.equal(heroFields.subtypeOrdinal, 13);
    // A valid donor does not authorize changing a non-player character.
    await assert.rejects(() => S.build(m, new Map([[other, other.innateKey]]), tick), /player faction/);
    const edits = new Map([[hero, m.playerCharacters[1].innateKey]]);
    const originalFaction = hero.faction; hero.faction = 'wh_main_vmp_vampire_counts';
    await assert.rejects(() => S.build(m, edits, tick), /player faction/); hero.faction = originalFaction;
    const raw = Buffer.from(m.root.buf), output = await S.build(m, edits, tick);
    assert.equal((await S.verify(output, m, edits, tick)).length, 0); assert(Buffer.from(m.root.buf).equals(raw));
    // Supply a foreign-subculture trait as a same-subtype donor: the database must still reject it.
    const forbidden = 'wh2_dlc09_skill_innate_tmb_wise';
    hero.segment.asciiIndex.set(forbidden, 0);
    const options = S.optionsFor(hero, new Map([[hero.direct.get(13), new Map([[forbidden, 1]])]]), 13);
    assert(!options.some(o => o.key === forbidden));
  }
  const m = await S.load(fixture('v9.0.6 Build 999'), tick), ch = m.playerCharacters[0];
  ch.direct.set(13, 'wh3_dlc29_tmb_tomb_herald'); ch.direct.set(12, 'engineer');
  const wise = 'wh2_dlc09_skill_innate_tmb_wise', weapon = 'wh2_main_skill_innate_all_weapon_master';
  const candidates = [wise, weapon, weapon + '_melee_only']; candidates.forEach(k => ch.segment.asciiIndex.set(k, 0));
  const pools = new Map([[ch.direct.get(13), new Map(candidates.map(k => [k, 1]))]]);
  assert.deepEqual(Array.from(S.optionsFor(ch, pools, 13), o => o.key).filter(k => candidates.includes(k)), [weapon + '_melee_only']);
  ch.gamePatch = '9.0.5'; assert.deepEqual(new Set(Array.from(S.optionsFor(ch, pools, 13), o => o.key).filter(k => candidates.includes(k))), new Set([wise, weapon]));
  // Every offered item satisfies the current faction set; unknown/prototype keys fail closed.
  for (const faction of ['wh3_dlc29_nag_host_of_nagash', 'wh2_dlc09_tmb_khemri', 'wh_main_dwf_dwarfs']) {
    const items = I.allowedItems({ gameVersion: 'v9.0.6 Build 999', playerFaction: faction });
    assert(items.length > 0); for (const key of items) assert(I.inFactionSet(D, D.items[key].pool, faction));
  }
  for (const faction of ['unrecognised_mod_faction', '__proto__', 'constructor']) assert.equal(I.allowedItems({ gameVersion: 'v9.0.6 Build 999', playerFaction: faction }).length, 0);
  assert(!D.items.wh2_dlc09_anc_talisman_collar_of_shakkara.pool);
  assert(!D.items.wh3_main_anc_nagash_endgame_reward.pool);
  const rules = {sets:{test:[['','','',false],['','','excluded',true]]},factions:{included:'s',excluded:'s'},cultures:{s:'c'}};
  assert(I.inFactionSet(rules,'test','included')); assert(!I.inFactionSet(rules,'test','excluded'));
  // Duplicate indices cannot silently replace strings in the ESF lookup table.
  const malformed = fixture(), parsed = E.parseContainer(malformed); let pos = parsed.asciiCountPos + 4;
  const firstLength = malformed.readUInt32LE(pos); pos += 4 + firstLength; const firstId = malformed.readUInt32LE(pos); pos += 4;
  const secondLength = malformed.readUInt32LE(pos); pos += 4 + secondLength; malformed.writeUInt32LE(firstId, pos);
  assert.throws(() => E.parseContainer(malformed), /Duplicate ASCII string index/);
  const clean = fixture(), unicodeStart = E.parseContainer(clean).asciiCountPos - 4;
  const duplicateUnicode = Buffer.from('020000000100000041000000000001000000420000000000', 'hex');
  assert.throws(() => E.parseContainer(Buffer.concat([clean.subarray(0,unicodeStart),duplicateUnicode,clean.subarray(unicodeStart+4)])), /Duplicate Unicode string index/);

  const aliases = new Map([['loop','{{tr:loop}}'],['huge','x'.repeat(8193)]]);
  assert.equal(L.resolve(aliases,'loop'),''); assert.equal(L.resolve(aliases,'huge'),'');
  for (let i = 0; i < 10; i++) aliases.set('bomb'+i, i === 9 ? 'value' : ('{{tr:bomb'+(i+1)+'}}').repeat(100));
  assert.equal(L.resolve(aliases,'bomb0'),'');
  const saved = ctx.TwGameData; ctx.TwGameData = undefined;
  assert((await S.load(fixture(), tick)).editBlockers.some(s => s.includes('catalog'))); ctx.TwGameData = saved;
  console.log('PASS: export ownership; version-matched trait restrictions; faction item sets; foreign/unique/unknown denial; duplicate strings; bounded localisation aliases');
})().catch(e => { console.error(e); process.exitCode = 1; });
