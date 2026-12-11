// Synthetic name/ownership records; no private save bytes.
function fixture(version = 'v9.0.5 Build 51143.4399233', mode = 'resolved', traitKeys = ['wh2_main_skill_innate_all_cunning', 'wh2_main_skill_innate_all_strong']) {
  const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const variable = n => { const a = [n % 128]; while (n = Math.floor(n / 128)) a.unshift(128 | n % 128); return Buffer.from(a); };
  const names = [], strings = [];
  const str = s => { if (!strings.includes(s)) strings.push(s); return Buffer.concat([Buffer.from([15]), u32(strings.indexOf(s))]); };
  const num = n => Buffer.concat([Buffer.from([8]), u32(n)]);
  const rec = (name, fields) => { if (!names.includes(name)) names.push(name); const body = Buffer.concat(fields); return Buffer.concat([Buffer.from([0xa0]), u16(names.indexOf(name)), Buffer.from([0]), variable(body.length), body]); };
  const faction = 'wh3_dlc29_nag_host_of_nagash';
  const header = Array.from({ length: 15 }, () => num(0)); header[14] = str(version);
  const detail = id => {
    const f = Array.from({ length: 31 }, () => num(0));
    const part = (key, role) => rec('CHARACTER_NAME_ELEMENT', [rec('CAMPAIGN_LOCALISATION', [str(key), str('')]), str(role)]);
    if (mode !== 'absent') f[0] = rec('CHARACTER_NAME', [part(mode === 'unknown' ? 'names_name_999999999999' : 'names_name_2051207878', 'forename'), part('names_name_817148109', 'surname')]);
    f[3] = str('previous_faction'); f[4] = num(id + 100); f[12] = str(id === 3 ? 'general' : 'dignitary'); f[13] = str(id === 3 ? 'wh_main_vmp_master_necromancer' : 'wh3_dlc29_vmp_lahmian_vampire'); f[22] = num(id);
    return rec('CHARACTER_DETAILS', [...f, str(traitKeys[id === 1 ? 0 : 1])]);
  };
  const roster = [1, 2].map(id => rec('CHARACTER', [num(0), num(id + 100), str('dignitary'), num(id)]));
  const item = rec('ANCILLARY', [num(1), str('wh_main_anc_talisman_talisman_of_preservation'), rec('DATE', [num(87), num(2), num(0), num(0)]), num(0), num(4)]);
  const mount = rec('ANCILLARY', [num(2), str('wh2_dlc09_anc_mount_tmb_tomb_prince_skeletal_steed'), rec('DATE', [num(87), num(2), num(0), num(0)]), num(0), num(4)]);
  const root = rec('ROOT', [rec('SAVE_GAME_HEADER', header), rec('CAMPAIGN_SETUP_LOCAL', [str(faction)]), rec('FACTION', [num(0), str(faction), ...roster, rec('ANCILLARY_POOL', [item, mount])]), detail(1), detail(2), detail(3)]);
  const footer = Buffer.concat([u16(names.length), ...names.flatMap(n => [u16(n.length), Buffer.from(n)]), u32(0), u32(strings.length), ...strings.flatMap((s, i) => [u32(s.length), Buffer.from(s), u32(i)])]);
  return Buffer.concat([u32(0xabcb), u32(0), u32(0), u32(16 + root.length), root, footer]);
}
module.exports = { fixture };
