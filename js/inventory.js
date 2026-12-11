/* Faction inventory, conservative vanilla drop pools, and explicit byte insertions.
 * Layout evidence and limits: docs/inventory-format.md. No character equipment is rewritten. */
(function (global) {
  'use strict';
  const Esf = global.TwEsf;
  const MAX_ADDITIONS = 100;
  const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0; for (const p of parts) { out.set(p, offset); offset += p.length; } return out; };
  function uint(value) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new Error('Inventory integer is out of range.');
    if (value < 2) return Uint8Array.of(0x14 + value);
    const size = value <= 255 ? 1 : value <= 65535 ? 2 : value <= 0xffffff ? 3 : 4;
    const out = new Uint8Array(1 + size); out[0] = size === 4 ? 8 : 0x15 + size;
    for (let i = 0; i < size; i++) out[i + 1] = Math.floor(value / (256 ** i)) % 256;
    return out;
  }
  function u32(value) { const out = new Uint8Array(4); new DataView(out.buffer).setUint32(0, value, true); return out; }
  function variable(value) { if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid inventory record length.'); const out = [value % 128]; while ((value = Math.floor(value / 128))) out.unshift((value % 128) | 128); return Uint8Array.from(out); }
  function inFactionSet(data, set, faction) {
    const rules = data.sets[set], subculture = data.factions[faction], culture = data.cultures[subculture];
    if (!rules?.length || !subculture || !culture) return false;
    const matches = ([c, s, f]) => (!c || c === culture) && (!s || s === subculture) && (!f || f === faction);
    const includes = rules.filter(r => !r[3]), excludes = rules.filter(r => r[3]);
    return (!includes.length || includes.some(matches)) && !excludes.some(matches);
  }
  function isMount(key) { return global.TwGameData?.items?.[key]?.category === 'mount' || /_anc_mount_/.test(key); }
  function allowedItems(model) {
    const data = global.TwGameData;
    if (!data || data.version !== '9.0.6') return [];
    const legacy = /^v9\.0\.5\s+Build 51143\.4399233(?:\s|$)/.test(model.gameVersion);
    if (!legacy && !/^v9\.0\.6(?:\s|$)/.test(model.gameVersion)) return [];
    return Object.keys(data.items).filter(key => {
      // Generated addability facts are unchanged between the two pinned builds.
      const item = data.items[key];
      return !isMount(key) && item.pool && inFactionSet(data, item.pool, model.playerFaction);
    });
  }
  function read(model) {
    const pools = model.segments.flatMap(s => s.inventory.pools).filter(p => p.faction === model.playerFaction);
    const pool = pools.length === 1 ? pools[0] : null, blockers = [];
    const owned = pool ? pool.items.map(item => ({ ...item, owner: null })) : [];
    for (const ch of model.factionCharacters) for (const item of ch.items || []) owned.push({ ...item, owner: ch });
    if (!pool) blockers.push('A single inventory pool for your faction could not be identified.');
    let counter, date, template;
    if (pool) {
      const info = pool.segment.inventory, a = pool.arrays[0];
      if (pool.arrays.length !== 1 || a.start !== pool.entry.dataStart || a.end !== pool.entry.dataStart + pool.entry.dataLen || a.count !== pool.items.length) blockers.push('The inventory array layout is not supported.');
      if (info.counters.length !== 1) blockers.push('The next item ID could not be identified.');
      else counter = info.counters[0];
      const ids = info.items.map(i => i.id);
      if (ids.some(id => !Number.isInteger(id) || id < 1) || new Set(ids).size !== ids.length || !counter || !Number.isInteger(counter.value) || ids.some(id => id >= counter.value)) blockers.push('Item IDs are missing, duplicated, or inconsistent with their counter.');
      if (info.dates.length !== 1 || !Number.isInteger(info.dates[0].turn) || info.dates[0].turn < 0) blockers.push('The campaign date could not be identified.');
      else date = info.dates[0];
      template = info.items.find(i => i.pool && i.attachedTo === 0 && i.fieldCount === 5);
      if (!template || info.items.some(i => i.fieldCount !== 5 || typeof i.key !== 'string' || !Number.isInteger(i.attachedTo) || !Number.isInteger(i.turn))) blockers.push('An item uses an unsupported record layout.');
      if (pool.segment.signature !== 0xabcb || pool.segment.ascii.size !== pool.segment.asciiCount) blockers.push('Inventory additions require an unambiguous ABCB string table.');
      if (pool.segment.children.length) blockers.push('Inventory additions inside this nested container layout are not supported.');
    }
    return { pool, counter, date, template, owned, blockers, allowed: allowedItems(model) };
  }
  function plan(model, additions) {
    if (!additions.size) return null;
    if (model.editBlockers.length) throw new Error(model.editBlockers.join(' '));
    const inv = model.inventory;
    if (!inv || inv.blockers.length) throw new Error(inv?.blockers.join(' ') || 'Inventory is unavailable.');
    const allowed = new Set(allowedItems(model)); let total = 0;
    for (const [key, count] of additions) {
      if (!allowed.has(key)) throw new Error('This item is not in your faction’s supported drop pool.');
      if (!Number.isInteger(count) || count < 1 || count > MAX_ADDITIONS) throw new Error('Item quantities must be whole numbers from 1 to 100.');
      total += count;
    }
    if (total > MAX_ADDITIONS || inv.counter.value + total > 0xffffffff) throw new Error('Add at most 100 items per export; item IDs must remain in range.');
    const segment = inv.pool.segment, indices = new Map(segment.asciiIndex), strings = [], inserted = [];
    let nextString = 0, nextId = inv.counter.value;
    for (const index of segment.ascii.keys()) nextString = Math.max(nextString, index + 1);
    for (const [key, count] of additions) {
      if (!indices.has(key)) { if (!/^[a-z0-9_]+$/.test(key) || nextString > 0xffffffff) throw new Error('Unsupported item key.'); indices.set(key, nextString++); strings.push({ key, index: indices.get(key) }); }
      for (let i = 0; i < count; i++) {
        const body = concat([uint(nextId++), Uint8Array.of(15), u32(indices.get(key)), inv.date.bytes, uint(0), uint(inv.date.turn)]);
        const record = concat([inv.template.prefix, variable(body.length), body]);
        inserted.push(concat([variable(record.length), record]));
      }
    }
    const a = inv.pool.arrays[0], count = variable(a.count + total);
    const content = concat([segment.buf.subarray(a.contentStart, a.end), ...inserted]);
    const body = concat([a.prefix, variable(content.length + (a.includesCount ? count.length : 0)), count, content]);
    return { segment, strings, total, startId: inv.counter.value, replacements: [
      { entry: inv.pool.entry, bytes: body }, { entry: inv.counter.entry, bytes: uint(nextId) },
    ] };
  }
  function appendStrings(buf, plan) {
    if (!plan?.strings.length) return buf;
    const seg = plan.segment, shift = buf.length - seg.buf.length, end = seg.asciiEnd + shift;
    const extra = plan.strings.map(({key, index}) => concat([u32(key.length), Uint8Array.from(key, c => c.charCodeAt(0)), u32(index)]));
    const out = concat([buf.subarray(0, end), ...extra, buf.subarray(end)]);
    new DataView(out.buffer).setUint32(seg.asciiCountPos + shift, seg.asciiCount + extra.length, true);
    return out;
  }
  function verify(before, after, additions, plan) {
    if (!plan) return [];
    const errors = [], inv = after.inventory;
    if (!inv || inv.blockers.length || inv.pool?.faction !== before.playerFaction) return ['The edited inventory cannot be read safely.'];
    if (inv.counter.value !== plan.startId + plan.total) errors.push('The item ID counter changed unexpectedly.');
    const original = before.inventory.pool.items, actual = inv.pool.items;
    if (actual.length !== original.length + plan.total) errors.push('Inventory item count does not match the selected additions.');
    for (let i = 0; i < original.length; i++) if (actual[i]?.id !== original[i].id || actual[i]?.key !== original[i].key) errors.push('An existing inventory item changed.');
    let offset = original.length, id = plan.startId;
    for (const [key, count] of additions) for (let n = 0; n < count; n++) {
      const item = actual[offset++];
      if (!item || item.key !== key || item.id !== id++ || item.attachedTo !== 0 || item.turn !== before.inventory.date.turn) errors.push('An added item differs from the selected item or quantity.');
    }
    return errors;
  }
  global.TwInventory = { MAX_ADDITIONS, isMount, read, allowedItems, inFactionSet, plan, appendStrings, verify, uint };
})(window);
