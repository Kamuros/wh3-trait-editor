/* Local-only language data. Supports WH3 PFH5 language packs, LOC and RPFM TSV. */
(function (global) {
  'use strict';
  const utf16 = new TextDecoder('utf-16le'), utf8 = new TextDecoder();
  const MAX_BYTES = 128 * 1024 * 1024;
  // Check every frame before the decoder allocates its history window. An entry's
  // declared output length alone does not bound Zstandard's window allocation.
  function checkZstdFrames(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 0, frames = 0;
    const need = n => { if (p + n > bytes.length) throw new Error('Truncated Zstandard frame.'); };
    while (p < bytes.length) {
      need(5);
      if (dv.getUint32(p, true) !== 0xfd2fb528) throw new Error('Unsupported language compression frame.');
      p += 4; const descriptor = bytes[p++], single = Boolean(descriptor & 32);
      if (descriptor & 8) throw new Error('Invalid Zstandard frame descriptor.');
      let windowSize = 0;
      if (!single) {
        need(1); const w = bytes[p++], base = 2 ** (10 + (w >> 3));
        windowSize = base + base / 8 * (w & 7);
      }
      const dict = [0, 1, 2, 4][descriptor & 3], sizeFlag = descriptor >> 6;
      const sizeBytes = sizeFlag ? 2 ** sizeFlag : (single ? 1 : 0);
      need(dict + sizeBytes); p += dict;
      let contentSize = 0;
      for (let i = 0; i < sizeBytes; i++) contentSize += bytes[p++] * 256 ** i;
      if (sizeFlag === 1) contentSize += 256;
      if (single) windowSize = contentSize;
      if (windowSize > MAX_BYTES || contentSize > MAX_BYTES) throw new Error('Zstandard window or content exceeds the 128 MB import limit.');
      let last = false;
      do {
        need(3); const block = bytes[p] | bytes[p + 1] << 8 | bytes[p + 2] << 16; p += 3;
        last = Boolean(block & 1); const type = (block >> 1) & 3, size = block >>> 3;
        if (type === 3 || size > 131072) throw new Error('Invalid Zstandard block.');
        const payload = type === 1 ? 1 : size; need(payload); p += payload;
      } while (!last);
      if (descriptor & 4) { need(4); p += 4; }
      frames++;
    }
    if (!frames) throw new Error('Missing Zstandard frame.');
  }
  function parseLoc(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 14 || dv.getUint16(0, true) !== 0xfeff || utf8.decode(bytes.subarray(2, 5)) !== 'LOC' || bytes[5] !== 0 || dv.getUint32(6, true) !== 1) throw new Error('Unsupported language-table header.');
    let p = 14;
    const string = () => {
      if (p + 2 > bytes.length) throw new Error('Language table is truncated.');
      const length = dv.getUint16(p, true) * 2; p += 2;
      if (p + length > bytes.length) throw new Error('Language table is truncated.');
      const value = utf16.decode(bytes.subarray(p, p + length)); p += length; return value;
    };
    const count = dv.getUint32(10, true), table = new Map();
    if (count > bytes.length / 5) throw new Error('Invalid language-table row count.');
    for (let i = 0; i < count; i++) {
      const key = string(), value = string();
      if (p >= bytes.length) throw new Error('Language table is truncated.');
      p++; table.set(key, value);
    }
    return table;
  }
  async function readFile(file) {
    const table = new Map();
    let expandedTotal = 0;
    const merge = rows => { for (const [key, value] of rows) table.set(key, value); };
    if (/\.pack$/i.test(file.name)) {
      const head = new Uint8Array(await file.slice(0, 28).arrayBuffer());
      if (head.length !== 28 || utf8.decode(head.subarray(0, 4)) !== 'PFH5') throw new Error('This importer supports PFH5 language packs. You can also load exported .loc or .tsv files.');
      const h = new DataView(head.buffer), flags = h.getUint32(4, true);
      if (flags & (0x80 | 0x10 | 0x100)) throw new Error('Encrypted or extended pack headers are not supported; export its language tables as .loc or .tsv.');
      const start = 28 + h.getUint32(12, true), size = h.getUint32(20, true), count = h.getUint32(16, true);
      if (size > MAX_BYTES || start + size > file.size || count > size / 6) throw new Error('Invalid pack index.');
      const index = new Uint8Array(await file.slice(start, start + size).arrayBuffer());
      const dv = new DataView(index.buffer); let p = 0, dataPos = start + size;
      for (let i = 0; i < count; i++) {
        const entrySize = 5 + ((flags & 0x40) ? 4 : 0);
        if (p + entrySize > size) throw new Error('Truncated pack index.');
        const length = dv.getUint32(p, true); p += 4;
        if (flags & 0x40) p += 4;
        const compressed = index[p++];
        const end = index.indexOf(0, p);
        if (end < 0 || compressed > 1 || dataPos + length > file.size) throw new Error('Invalid pack entry.');
        const name = utf8.decode(index.subarray(p, end)); p = end + 1;
        if (/\.loc$/i.test(name)) {
          if (length > MAX_BYTES) throw new Error('Language table exceeds the 128 MB import limit.');
          let bytes = new Uint8Array(await file.slice(dataPos, dataPos + length).arrayBuffer());
          const expanded = compressed && bytes.length >= 4 ? new DataView(bytes.buffer).getUint32(0, true) : bytes.length;
          expandedTotal += expanded;
          if (expandedTotal > MAX_BYTES) throw new Error('Combined language tables exceed the 128 MB import limit.');
          if (compressed) {
            if (bytes.length < 8) throw new Error('Truncated compressed language table.');
            const expected = new DataView(bytes.buffer).getUint32(0, true);
            if (expected > MAX_BYTES) throw new Error('Expanded language table exceeds the 128 MB import limit.');
            checkZstdFrames(bytes.subarray(4));
            // WH3 pack entries store u32 output length followed by a Zstandard frame.
            const parts = []; let total = 0;
            const decoder = new global.fzstd.Decompress((chunk) => {
              total += chunk.length;
              if (total > expected) throw new Error('Expanded language table exceeds its declared length.');
              parts.push(chunk.slice());
            });
            decoder.push(bytes.subarray(4), true);
            if (total !== expected) throw new Error('Language-table decompression length mismatch.');
            bytes = new Uint8Array(total); let offset = 0;
            for (const part of parts) { bytes.set(part, offset); offset += part.length; }
          }
          merge(parseLoc(bytes));
        }
        dataPos += length;
      }
    } else {
      if (file.size > MAX_BYTES) throw new Error('Language file exceeds the 128 MB import limit.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (/\.loc$/i.test(file.name)) merge(parseLoc(bytes));
      else {
        const text = bytes[0] === 255 && bytes[1] === 254 ? utf16.decode(bytes) : utf8.decode(bytes);
        for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
          if (!line || line.startsWith('#')) continue;
          const [key, value] = line.split('\t');
          if (key && value !== undefined && key !== 'key') table.set(key, value);
        }
      }
    }
    if (!table.size) throw new Error('No language entries found. Select a local_*.pack, .loc, or exported localisation .tsv file.');
    return table;
  }
  function resolve(table, key, seen = new Set(), budget = { remaining: 128 }) {
    if (--budget.remaining < 0) return '';
    const value = table.get(key) || global.TwGameData?.labels[key];
    if (!key || typeof value !== 'string' || !value || value.length > 8192 || seen.has(key) || seen.size > 8) return '';
    seen.add(key);
    const result = value.replace(/\{\{tr:([^}]+)\}\}/g, (_, target) => resolve(table, target, new Set(seen), budget))
      .replace(/\[\[.*?\]\]/g, '').trim();
    return budget.remaining >= 0 && result.length <= 8192 ? result : '';
  }
  function title(text) { return text.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()); }
  // Exact key/English label reported by the user; imported localisation wins.
  const knownTraits = new Map([
    ['wh3_main_skill_innate_nag_herald', 'Endless Herald'],
  ]);
  function hasTraitLabel(table, key) {
    return Boolean(resolve(table, 'character_skills_localised_name_' + key) || knownTraits.has(key));
  }
  function trait(table, key) {
    const found = resolve(table, 'character_skills_localised_name_' + key);
    if (found) return found;
    if (knownTraits.has(key)) return knownTraits.get(key);
    return title((key.split('_skill_innate_')[1] || key).replace(/^(?:all|tmb|vmp|vco|cst|nag|emp|dwf|brt|hef|def|wef|lzd|skv|grn|bst|chs|nor|ogr|ksl|cth)_/, ''));
  }
  function subtype(table, key) {
    return resolve(table, 'agent_subtypes_onscreen_name_override_' + key) || title(key.replace(/^wh\d?_(?:main|dlc\d+|pro\d+|twa\d+)_/, '').replace(/^[a-z]{3}_/, ''));
  }
  function character(table, ch) {
    const parts = (ch.nameParts || []).filter(p => p.key || p.text);
    const translated = parts.map(p => p.text || resolve(table, p.key));
    if (translated.some(Boolean)) return translated.filter(Boolean).join(' ') + (translated.some(v => !v) ? ' (partial name)' : '');
    return `Name unavailable · #${ch.detailsId ?? ch.id}`;
  }
  function needsNameData(table, ch) {
    const parts = (ch.nameParts || []).filter(p => p.key || p.text);
    return !parts.length || parts.some(p => !p.text && !resolve(table, p.key));
  }
  let catalogReference, catalogSummary;
  function catalogInfo() {
    const data = global.TwGameData;
    if (catalogSummary && catalogReference === data) return catalogSummary;
    const keys = Object.keys(data?.labels || {}), names = keys.filter(key => /^names_name_\d+$/.test(key)).length;
    catalogReference = data;
    return catalogSummary = { available: names > 0, version: data?.version || 'unavailable', labels: keys.length, names };
  }
  function nameProblem(table, ch) {
    if (!needsNameData(table, ch)) return '';
    if (!(ch.nameParts || []).some(p => p.key || p.text)) return 'No readable name fields in this record';
    return catalogInfo().available ? 'Name keys missing from the English catalog / imported translations' : 'English name catalog did not load';
  }
  function nameDiagnostics(table, characters) {
    const missing = characters.filter(ch => needsNameData(table, ch));
    return { catalog: catalogInfo(), characters: characters.length, unresolved: missing.length,
      withoutNameFields: missing.filter(ch => !(ch.nameParts || []).some(p => p.key || p.text)).length,
      examples: missing.slice(0, 10).map(ch => ({ id: ch.detailsId ?? ch.id, problem: nameProblem(table, ch),
        keys: (ch.nameParts || []).map(p => p.key).filter(k => typeof k === 'string' && k).slice(0, 8) })) };
  }
  function item(table, key) { return resolve(table, 'ancillaries_onscreen_name_' + key) || title(key); }
  global.TwLabels = { parseLoc, readFile, resolve, trait, hasTraitLabel, subtype, character, needsNameData, catalogInfo, nameProblem, nameDiagnostics, item };
})(window);
