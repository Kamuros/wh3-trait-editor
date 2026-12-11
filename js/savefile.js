/*
 * Save model: loads a save (including compressed sections), derives trait pools
 * from the characters present in the save, and builds/verifies an edited copy.
 */
(function (global) {
  'use strict';

  const Esf = global.TwEsf, Lzma = global.TwLzma;
  const LORD_AGENT_TYPE = 'general';
  const ASCII_NODE = 0x0f;

  const MAX_INPUT_BYTES = 64 * 1024 * 1024;
  const MAX_EXPANDED_BYTES = 256 * 1024 * 1024;
  async function loadSegment(model, buf, parentLink, label, progress) {
    model.expandedBytes += buf.length;
    if (model.expandedBytes > MAX_EXPANDED_BYTES || model.segments.length >= 8) throw new Error('Save exceeds the 256 MiB expanded / 8-container limit.');
    const seg = Esf.parseContainer(buf);
    const result = Esf.scan(seg);
    seg.label = label;
    seg.parentLink = parentLink;
    seg.children = [];
    seg.scanStats = result.stats;
    seg.metadata = result.metadata;
    seg.inventory = result.inventory;
    model.segments.push(seg);

    for (const ch of result.characters) {
      ch.id = model.characters.length;
      ch.innateKey = ch.innateKeys.length === 1 ? ch.innateKeys[0] : null; // null = absent or ambiguous, never edited
      model.characters.push(ch);
    }

    for (const entry of result.compressed) {
      const child = { entry, segment: null };
      seg.children.push(child);
      try {
        if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0 ||
            model.expandedBytes + entry.uncompressedSize > MAX_EXPANDED_BYTES) throw new Error('Expanded save exceeds the 256 MiB limit.');
        const packed = buf.subarray(entry.dataStart, entry.dataStart + entry.dataLen);
        const raw = await Lzma.decode(packed, entry.props, entry.uncompressedSize,
          (f) => progress(`Decompressing ${entry.path}…`, f));
        await progress(`Reading ${entry.path}…`, 1);
        child.segment = await loadSegment(model, raw, { parent: seg, entry }, entry.path, progress);
      } catch (err) {
        model.problems.push(`Compressed block at ${entry.path} could not be read: ${err.message}`);
      }
    }
    return seg;
  }

  async function load(bytes, progress) {
    if (bytes.length > MAX_INPUT_BYTES) throw new Error('Save exceeds the 64 MiB input limit.');
    const model = { expandedBytes: 0, segments: [], characters: [], problems: [], root: null };
    model.root = await loadSegment(model, bytes, null, 'save file', progress);
    const meta = model.segments.map((s) => s.metadata);
    model.playerFaction = meta.find((m) => m.localFaction)?.localFaction || meta.find((m) => m.headerFaction)?.headerFaction || '';
    model.playerFactionLabel = meta.find((m) => m.headerFaction === model.playerFaction && m.factionLabel)?.factionLabel || '';
    for (const seg of model.segments) {
      const roster = new Map();
      for (const entry of seg.metadata.roster) {
        // Duplicate links are ambiguous; never use them to infer ownership.
        roster.set(entry.detailsId, roster.has(entry.detailsId) ? null : entry);
      }
      for (const ch of model.characters.filter((c) => c.segment === seg)) {
        const live = roster.get(ch.detailsId);
        ch.active = Boolean(live && live.characterId === ch.characterId);
        ch.faction = ch.active ? live.faction : (ch.characterId === 0 ? ch.direct.get(3) || '' : '');
        ch.internalCommander = ch.direct.get(12) === 'colonel';
      }
    }
    const protectedTypes = new Set(global.TwGameData?.protectedSubtypes || []);
    const regularTypes = new Set(global.TwGameData?.regularSubtypes || []);
    for (const m of meta) for (const subtype of m.uniqueSubtypes) protectedTypes.add(subtype);
    for (const ch of model.characters) {
      ch.protected = protectedTypes.has(ch.direct.get(13));
      ch.unclassified = Boolean(global.TwGameData && !ch.protected && !regularTypes.has(ch.direct.get(13)));
    }
    model.factionCharacters = model.playerFaction ? model.characters.filter((c) => c.faction === model.playerFaction && !c.internalCommander) : [];
    model.protectedCharacters = model.factionCharacters.filter(c => c.protected);
    model.playerCharacters = model.factionCharacters.filter(c => !c.protected);
    model.gameVersion = meta.find(m => m.gameVersion)?.gameVersion || '';
    model.gamePatch = /^v(\d+\.\d+\.\d+)(?:\s|$)/.exec(model.gameVersion)?.[1] || '';
    for (const ch of model.characters) ch.gamePatch = model.gamePatch;
    model.compatibilityNotes = [];
    model.editBlockers = [];
    if (!global.TwGameData?.labels || !global.TwGameData?.regularSubtypes?.length ||
        !(model.gamePatch === '9.0.5' ? global.TwGameData?.traitRules905 : global.TwGameData?.traitRules)) {
      model.editBlockers.push('Read-only: the bundled English / eligibility catalog did not load. Reload the editor and open the save again.');
    }
    if (new Set(meta.map(m => m.localFaction).filter(Boolean)).size > 1) model.editBlockers.push('Read-only: local player faction records disagree.');
    if (meta.some(m => m.gameVersion && m.gameVersion !== model.gameVersion)) model.editBlockers.push('Read-only: container version labels disagree.');
    if (/^v9\.0\.6\s+Build \d+(?:\.\d+)*(?:\s|$)/.test(model.gameVersion)) {
      if (global.TwGameData?.version !== '9.0.6' || !global.TwGameData?.traitRules) model.editBlockers.push('Read-only: the 9.0.6 eligibility database is unavailable. Reload the editor.');
      model.compatibilityNotes.push('9.0.6 writing is enabled with structural checks and byte verification. This build has not been tested in game.');
      model.compatibilityNotes.push('9.0.6 changes Wise eligibility for Nagash heroes and the Weapon Master variant for Tomb Heralds. The bundled 9.0.6 database now supplies English labels and trait eligibility restrictions.');
    } else if (!/^v9\.0\.5\s+Build 51143\.4399233(?:\s|$)/.test(model.gameVersion)) {
      model.editBlockers.push(`Read-only: ${model.gameVersion || 'unknown game version'}. Editing supports v9.0.5 Build 51143.4399233 and v9.0.6 with a numeric Build identifier.`);
    }
    if (model.gamePatch === '9.0.5') model.compatibilityNotes.push('This save is from 9.0.5. If you now play 9.0.6, load and save it in the game first; the newer patch changes trait eligibility.');
    if (model.problems.length || model.segments.some(s => s.scanStats.partialRecords || s.scanStats.malformedRecords || s.scanStats.incompleteCompressed)) {
      model.editBlockers.push('Read-only: some save records could not be fully read. Use a supported save and report Technical details.');
    }
    if (global.TwInventory) model.inventory = global.TwInventory.read(model);
    return model;
  }

  function determines(characters, fromOrdinal, toOrdinal) {
    const seen = new Map();
    for (const ch of characters) {
      const from = ch.direct.get(fromOrdinal), to = ch.direct.get(toOrdinal);
      if (from === undefined || to === undefined) continue;
      if (seen.has(from) && seen.get(from) !== to) return false;
      seen.set(from, to);
    }
    return true;
  }

  /*
   * Finds which string fields of the character record hold the agent type and
   * the agent subtype, from the data itself:
   *  - agent type: the field where the value "general" occurs most often;
   *  - subtype: the coarsest always-filled field whose value implies the agent type.
   * The result is shown to the user, who can override the subtype field.
   */
  function detectFields(characters) {
    const stats = new Map();
    for (const ch of characters) {
      for (const [ordinal, value] of ch.direct) {
        let s = stats.get(ordinal);
        if (!s) stats.set(ordinal, s = { ordinal, count: 0, values: new Map() });
        s.count++;
        s.values.set(value, (s.values.get(value) || 0) + 1);
      }
    }

    let typeOrdinal = null, most = 0;
    for (const s of stats.values()) {
      const n = s.values.get(LORD_AGENT_TYPE) || 0;
      if (n > most) { most = n; typeOrdinal = s.ordinal; }
    }

    // Hero-only rosters have no "general" value. Confirm the known layout using
    // catalog subtype/agent pairs rather than requiring a lord as a heuristic.
    if (typeOrdinal === null && characters.length && characters.every(ch => {
      const subtype = ch.direct.get(13), agent = ch.direct.get(12), data = global.TwGameData;
      return [...(data?.traitRules?.[subtype] || []), ...(data?.traitRules905?.[subtype] || [])].some(rule => rule[1] === agent);
    })) typeOrdinal = 12;

    const candidates = [...stats.values()]
      .filter((s) => s.ordinal !== typeOrdinal && ![...s.values.keys()].some((v) => Esf.CONFIG.innatePattern.test(v)))
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((s) => ({
        ordinal: s.ordinal,
        distinct: s.values.size,
        complete: s.count === characters.length && !s.values.has(''),
        samples: [...s.values.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0] || '(empty)'),
      }));

    let subtype = null;
    if (typeOrdinal !== null) {
      for (const cand of candidates) {
        if (!cand.complete || cand.distinct < 2) continue;
        if (!determines(characters, cand.ordinal, typeOrdinal)) continue;
        if (!subtype || cand.distinct < subtype.distinct) subtype = cand;
      }
    }
    // In the observed WH3 CHARACTER_DETAILS layout, subtype follows agent type.
    // The same subtype can occur with different agent types, so the generic
    // functional-dependency heuristic can wrongly select an art-set field.
    const adjacent = candidates.find((c) => c.ordinal === typeOrdinal + 1);
    if (typeOrdinal === 12 && adjacent && adjacent.complete &&
        characters.every((ch) => /^wh\d?_/.test(ch.direct.get(adjacent.ordinal)) &&
          !ch.direct.get(adjacent.ordinal).includes('_art_set_'))) subtype = adjacent;
    return { typeOrdinal, subtypeOrdinal: subtype ? subtype.ordinal : null, candidates };
  }

  /** subtype → Map(innate key → number of characters seen with it). */
  function buildPools(characters, subtypeOrdinal) {
    const pools = new Map();
    if (subtypeOrdinal === null) return pools;
    for (const ch of characters) {
      const subtype = ch.direct.get(subtypeOrdinal);
      if (!subtype || !ch.innateKey || ch.protected || ch.unclassified) continue;
      let pool = pools.get(subtype);
      if (!pool) pools.set(subtype, pool = new Map());
      pool.set(ch.innateKey, (pool.get(ch.innateKey) || 0) + 1);
    }
    return pools;
  }

  /** Version-matched database rules for the destination character. */
  function patchAllowsTrait(ch, key) {
    if (!['9.0.5', '9.0.6'].includes(ch.gamePatch)) return false;
    const data = global.TwGameData, subculture = data?.factions?.[ch.faction];
    if (data?.version !== '9.0.6' || !subculture) return false;
    const rules = ch.gamePatch === '9.0.5' ? data.traitRules905 : data.traitRules;
    return (rules?.[ch.direct.get(13)] || []).some(([skill, agent, faction, culture, nodeFaction, nodeCulture]) =>
      skill === key && (!agent || agent === ch.direct.get(12)) &&
      (!faction || faction === ch.faction) && (!culture || culture === subculture) &&
      (!nodeFaction || nodeFaction === ch.faction) && (!nodeCulture || nodeCulture === subculture));
  }

  function optionsFor(ch, pools, subtypeOrdinal) {
    // Supported layouts use subtype field 13; alternative grouping cannot permit edits.
    if (!ch.innateKey || ch.protected || ch.unclassified || subtypeOrdinal !== 13) return [];
    const data = global.TwGameData, rules = ch.gamePatch === '9.0.5' ? data?.traitRules905 : data?.traitRules;
    const keys = new Set((rules?.[ch.direct.get(13)] || []).map(rule => rule[0]));
    const canAppend = Boolean(global.TwInventory && ch.segment.signature === 0xabcb && ch.segment.ascii.size === ch.segment.asciiCount);
    return [...keys].filter(key => patchAllowsTrait(ch, key) && (canAppend || ch.segment.asciiIndex.has(key)))
      .map(key => ({ key, count: pools.get(ch.direct.get(13))?.get(key) || 0 }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  // Item keys retain their allocated IDs; missing trait keys follow them. The
  // same deterministic plan is used for writing and full-byte verification.
  function planStrings(model, edits, inventoryPlan) {
    const plans = new Map();
    if (inventoryPlan?.strings.length) plans.set(inventoryPlan.segment, { segment: inventoryPlan.segment, strings: inventoryPlan.strings.slice() });
    for (const [ch, key] of edits) {
      const segment = ch.segment;
      if (segment.asciiIndex.has(key)) continue;
      if (!global.TwInventory || segment.signature !== 0xabcb || segment.ascii.size !== segment.asciiCount) throw new Error('Cannot append trait keys to this string-table layout.');
      if (!plans.has(segment)) plans.set(segment, { segment, strings: [] });
      const plan = plans.get(segment);
      if (plan.strings.some(s => s.key === key)) continue;
      let index = 0;
      for (const id of segment.ascii.keys()) index = Math.max(index, id + 1);
      for (const item of plan.strings) index = Math.max(index, item.index + 1);
      if (!/^[a-z0-9_]+$/.test(key) || index > 0xffffffff || segment.asciiCount + plan.strings.length >= 0xffffffff) throw new Error('Trait string index exceeds the supported range.');
      plan.strings.push({ key, index });
    }
    return plans;
  }
  function stringIndex(segment, key, plans) {
    return segment.asciiIndex.get(key) ?? plans.get(segment)?.strings.find(s => s.key === key)?.index;
  }

  function bytesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  async function buildSegment(seg, editsBySegment, dirty, progress, inventoryPlan, stringPlans) {
    const replacements = [];
    for (const child of seg.children) {
      if (!child.segment || !dirty.has(child.segment)) continue;
      const raw = await buildSegment(child.segment, editsBySegment, dirty, progress, inventoryPlan, stringPlans);
      if (raw.length !== child.entry.uncompressedSize) {
        if (!child.entry.sizeField) throw new Error('This compressed size change is not supported.');
        replacements.push({ entry: child.entry.sizeField, bytes: global.TwInventory.uint(raw.length) });
      }
      const packed = await Lzma.encode(raw, child.entry.props, (f) => progress('Compressing edited data…', f));
      // verify() re-reads the final file and compares every decompressed byte
      // against the original plus requested edits. Do that authoritative check
      // once, after all containers have been rebuilt, rather than decoding twice.
      replacements.push({ entry: child.entry, bytes: packed });
    }

    const own = editsBySegment.get(seg) || [];
    if (inventoryPlan?.segment === seg) replacements.push(...inventoryPlan.replacements);
    if (!own.length && !replacements.length) return seg.buf;

    let buf = seg.buf;
    if (own.length) {
      buf = new Uint8Array(seg.buf);
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      for (const { ch, key } of own) {
        const newIndex = stringIndex(seg, key, stringPlans);
        if (newIndex === undefined) throw new Error(`"${key}" is not in this character's string table`);
        ch.offsets.forEach((offset, i) => {
          if (buf[offset - 1] !== ASCII_NODE || dv.getUint32(offset, true) !== ch.indices[i]) {
            throw new Error(`unexpected data at offset ${offset}; refusing to patch`);
          }
          dv.setUint32(offset, newIndex, true);
        });
      }
    }
    let result = replacements.length ? Esf.applyReplacements(buf, replacements) : buf;
    if (stringPlans.has(seg)) result = global.TwInventory.appendStrings(result, stringPlans.get(seg));
    if (result.length > MAX_EXPANDED_BYTES) throw new Error('Expanded save exceeds the 256 MiB limit.');
    return result;
  }

  /** Construct edited bytes. Callers must await verify() before exporting them. */
  async function build(model, edits, progress, additions = new Map()) {
    if ((edits.size || additions.size) && model.editBlockers.length) throw new Error(model.editBlockers.join(' '));
    const inventoryPlan = additions.size ? global.TwInventory.plan(model, additions) : null;
    const editsBySegment = new Map(), dirty = new Set();
    if (inventoryPlan) for (let s = inventoryPlan.segment; s; s = s.parentLink ? s.parentLink.parent : null) dirty.add(s);
    const allowedPools = buildPools(model.characters, 13);
    for (const [ch, key] of edits) {
      if (!model.characters.includes(ch) || !ch.innateKey) throw new Error('Unknown or ambiguous character.');
      if (ch.protected) throw new Error('Legendary and unique characters cannot be edited.');
      if (ch.unclassified) throw new Error('This character type is unverified and cannot be edited.');
      if (!model.playerFaction || ch.faction !== model.playerFaction || ch.internalCommander || !model.playerCharacters.includes(ch)) throw new Error('Character is not an editable member of the player faction.');
      if (!optionsFor(ch, allowedPools, 13).some(option => option.key === key)) throw new Error('Trait is not eligible for this character subtype and faction.');
      if (!editsBySegment.has(ch.segment)) editsBySegment.set(ch.segment, []);
      editsBySegment.get(ch.segment).push({ ch, key });
      for (let s = ch.segment; s; s = s.parentLink ? s.parentLink.parent : null) dirty.add(s);
    }
    return buildSegment(model.root, editsBySegment, dirty, progress, inventoryPlan, planStrings(model, edits, inventoryPlan));
  }

  /** Re-reads the produced file from scratch and compares every character. Returns a list of problems. */
  async function verify(outputBytes, model, edits, progress, additions = new Map()) {
    const inventoryPlan = additions.size ? global.TwInventory.plan(model, additions) : null;
    const stringPlans = planStrings(model, edits, inventoryPlan);
    const check = await load(outputBytes, (label, f) => progress(`Verifying: ${label}`, f));
    const problems = check.problems.slice();
    if (!edits.size && !additions.size && !bytesEqual(outputBytes, model.root.buf)) problems.push('No-edit export is not byte-identical.');
    if (check.segments.length !== model.segments.length) return [...problems, 'Container count changed.'];
    // Compare every byte. Compressed streams and their enclosing lengths may change;
    // reconstruct only those regions from the output, then compare everything else.
    for (let i = 0; i < model.segments.length; i++) {
      const before = model.segments[i], after = check.segments[i];
      if (before.children.length !== after.children.length) { problems.push('Compressed-block count changed.'); continue; }
      let expectedBytes = new Uint8Array(before.buf);
      const dv = new DataView(expectedBytes.buffer);
      for (const [ch, key] of edits) if (ch.segment === before) {
        const index = stringIndex(before, key, stringPlans);
        if (index === undefined) { problems.push('Edited key missing from the string allocation plan.'); continue; }
        for (const offset of ch.offsets) dv.setUint32(offset, index, true);
      }
      const replacements = before.children.flatMap((child, j) => {
        const entry = after.children[j].entry;
        const patches = [{ entry: child.entry, bytes: after.buf.subarray(entry.dataStart, entry.dataStart + entry.dataLen) }];
        if (entry.uncompressedSize !== child.entry.uncompressedSize) {
          if (!child.entry.sizeField) problems.push('Unexpected compressed size change.');
          else patches.push({ entry: child.entry.sizeField, bytes: global.TwInventory.uint(entry.uncompressedSize) });
        }
        return patches;
      });
      if (inventoryPlan?.segment === before) replacements.push(...inventoryPlan.replacements);
      if (replacements.length && !bytesEqual(before.buf, after.buf)) expectedBytes = Esf.applyReplacements(expectedBytes, replacements);
      if (stringPlans.has(before)) expectedBytes = global.TwInventory.appendStrings(expectedBytes, stringPlans.get(before));
      if (!bytesEqual(expectedBytes, after.buf)) problems.push(`Unexpected byte changes in ${before.label}.`);
      if (after.scanStats.malformedRecords || after.scanStats.partialRecords) problems.push('Output contains unread records.');
      await progress('Checking unchanged save data…', (i + 1) / model.segments.length);
    }
    if (check.characters.length !== model.characters.length) {
      problems.push(`character count changed (${model.characters.length} → ${check.characters.length})`);
      return problems;
    }
    model.characters.forEach((orig, i) => {
      const got = check.characters[i];
      const expected = edits.has(orig) ? edits.get(orig) : orig.innateKeys.join('|');
      if (got.innateKeys.join('|') !== expected || got.path !== orig.path) {
        problems.push(`character #${i} reads back as "${got.innateKeys.join('|')}", expected "${expected}"`);
      }
    });
    if (inventoryPlan) problems.push(...global.TwInventory.verify(model, check, additions, inventoryPlan));
    return problems;
  }

  global.TwSave = { MAX_INPUT_BYTES, LORD_AGENT_TYPE, load, detectFields, buildPools, optionsFor, build, verify };
})(window);
