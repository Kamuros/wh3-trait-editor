/*
 * Reader for the "ABCA" and "ABCB" ESF containers used by Total War save files.
 *
 * It does not build a node tree. It walks the structure once, collects only what
 * the editor needs, and remembers where the size fields are so that a compressed
 * block can later be swapped without re-serialising anything else.
 *
 * ABCB string widths were checked against RPFM and a real WH3 save.
 * See docs/save-format.md for observations and remaining limits. Unexpected
 * nodes are contained per record and reported in the scan statistics.
 */
(function (global) {
  'use strict';

  const CONFIG = Object.freeze({
    anchorRecord: 'CHARACTER_DETAILS',      // record that represents one character
    contextRecord: 'FACTION',               // nearest ancestor used as a display hint
    compressedRecord: 'COMPRESSED_DATA',
    compressedInfoRecord: 'COMPRESSED_DATA_INFO',
    innatePattern: /_skill_innate_/,        // innate traits are background skills
  });

  const SIGNATURE_ABCA = 0xABCA, SIGNATURE_ABCB = 0xABCB;
  const HEADER_SIZE = 16;
  const FOOTER_OFFSET_POS = 12;
  const MAX_DEPTH = 512;
  const MAX_DIRECT_STRINGS = 200;
  const MAX_TEXT_HINTS = 6;

  const T_UTF16 = 0x0e, T_ASCII = 0x0f, T_U8_ARRAY = 0x46;
  const KIND_NONE = 0, KIND_COMPRESSED = 1, KIND_COMPRESSED_INFO = 2, KIND_ANCHOR = 3, KIND_CONTEXT = 4;

  // Payload size per node type: >= 0 fixed, -2 length-prefixed array, -1 unknown.
  const PRIM_SIZE = new Int8Array(256).fill(-1);
  (function () {
    const fixed = {
      0x01: 1, 0x02: 1, 0x03: 2, 0x04: 4, 0x05: 8, 0x06: 1, 0x07: 2, 0x08: 4, 0x09: 8,
      0x0a: 4, 0x0b: 8, 0x0c: 8, 0x0d: 12, 0x0e: 4, 0x0f: 4, 0x10: 2,
      0x12: 0, 0x13: 0, 0x14: 0, 0x15: 0, 0x16: 1, 0x17: 2, 0x18: 3,
      0x19: 0, 0x1a: 1, 0x1b: 2, 0x1c: 3, 0x1d: 0,
      0x21: 4, 0x23: 1, 0x24: 2, 0x25: 4,
    };
    for (const key in fixed) PRIM_SIZE[Number(key)] = fixed[key];
    for (let t = 0x40; t <= 0x5d; t++) if (t !== 0x51) PRIM_SIZE[t] = -2;
  })();

  const latin1 = new TextDecoder('latin1');
  const utf16le = new TextDecoder('utf-16le');

  function nameKind(name) {
    if (name === CONFIG.anchorRecord) return KIND_ANCHOR;
    if (name === CONFIG.contextRecord) return KIND_CONTEXT;
    if (name === CONFIG.compressedRecord) return KIND_COMPRESSED;
    if (name === CONFIG.compressedInfoRecord) return KIND_COMPRESSED_INFO;
    return KIND_NONE;
  }

  /** Reads the header, the record-name table and both string tables. */
  function parseContainer(buf) {
    if (buf.length < HEADER_SIZE + 8) throw new Error('file is too small to be an ESF container');
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const signature = dv.getUint32(0, true);
    if (signature !== SIGNATURE_ABCA && signature !== SIGNATURE_ABCB) {
      throw new Error(`unsupported container signature 0x${signature.toString(16).toUpperCase()} (expected 0xABCA or 0xABCB)`);
    }
    const footerOffset = dv.getUint32(FOOTER_OFFSET_POS, true);
    if (footerOffset < HEADER_SIZE + 4 || footerOffset >= buf.length) {
      throw new Error('record-name table offset is out of range');
    }

    // Record-name lengths remain u16 in both formats; value strings use u32 in ABCB.
    const stringLengthBytes = signature === SIGNATURE_ABCB ? 4 : 2;
    const readStringLength = (pos) => { need(pos, stringLengthBytes); return stringLengthBytes === 4 ? dv.getUint32(pos, true) : dv.getUint16(pos, true); };
    const names = [], utf16 = new Map(), ascii = new Map(), asciiIndex = new Map();
    const need = (pos,n) => { if (!Number.isSafeInteger(n) || n < 0 || pos < 0 || n > buf.length - pos) throw new Error('string tables are truncated or oversized'); };
    let p = footerOffset, asciiCountPos = 0, asciiCount = 0;
    try {
      need(p,2); const nameCount = dv.getUint16(p, true); p += 2; need(p,nameCount*2);
      for (let i = 0; i < nameCount; i++) {
        need(p,2); const len = dv.getUint16(p, true); p += 2; need(p,len);
        names.push(latin1.decode(buf.subarray(p, p + len))); p += len;
      }
      need(p,4); const utf16Count = dv.getUint32(p, true); p += 4; need(p,utf16Count*(stringLengthBytes+4));
      for (let i = 0; i < utf16Count; i++) {
        const len = readStringLength(p) * 2; p += stringLengthBytes; need(p,len+4);
        const text = utf16le.decode(buf.subarray(p, p + len)); p += len;
        const index = dv.getUint32(p, true); p += 4;
        if (utf16.has(index)) throw new Error('Duplicate Unicode string index.');
        utf16.set(index, text);
      }
      need(p,4); asciiCountPos = p; asciiCount = dv.getUint32(p, true); p += 4; need(p,asciiCount*(stringLengthBytes+4));
      for (let i = 0; i < asciiCount; i++) {
        const len = readStringLength(p); p += stringLengthBytes; need(p,len+4);
        const text = latin1.decode(buf.subarray(p, p + len)); p += len;
        const index = dv.getUint32(p, true); p += 4;
        if (ascii.has(index)) throw new Error('Duplicate ASCII string index.');
        ascii.set(index, text);
        if (!asciiIndex.has(text)) asciiIndex.set(text, index);
      }
    } catch (err) {
      if (err instanceof RangeError) throw new Error('string tables are truncated or not in the expected layout');
      throw err;
    }
    return { buf, dv, signature, footerOffset, names, utf16, ascii, asciiIndex, asciiCountPos, asciiCount, asciiEnd: p, trailingBytes: buf.length - p };
  }

  function readVarAt(buf, pos) {
    let value = 0, len = 0;
    while (true) {
      if (pos + len >= buf.length || len >= 8) throw new Error('Truncated or oversized record length');
      const byte = buf[pos + len++];
      value = value * 128 + (byte & 0x7f);
      if (!Number.isSafeInteger(value)) throw new Error('Record length exceeds exact integer range');
      if (!(byte & 0x80)) return { value, len };
    }
  }

  function encodeVar(value) {
    const bytes = [value % 128];
    value = Math.floor(value / 128);
    while (value > 0) {
      bytes.unshift((value % 128) | 0x80);
      value = Math.floor(value / 128);
    }
    return Uint8Array.from(bytes);
  }

  /*
   * The root record header is the one place where the references disagree, so
   * every known layout is tried and accepted only if it ends exactly at the footer.
   */
  function parseRootHeader(seg) {
    const { buf, dv, footerOffset, names } = seg;
    const type = buf[HEADER_SIZE];
    if ((type & 0xC0) !== 0x80) throw new Error(`root node is not a record (type 0x${type.toString(16)})`);

    const tryVar = (nameIdx, sizePos) => {
      if (nameIdx >= names.length) return null;
      const size = readVarAt(buf, sizePos);
      if (sizePos + size.len + size.value !== footerOffset) return null;
      return { nameIdx, sizePos, sizeLen: size.len, sizeVal: size.value, kind: 'var', bodyStart: sizePos + size.len };
    };
    const shortIdx = ((type & 1) << 8) | buf[HEADER_SIZE + 1];
    const longIdx = dv.getUint16(HEADER_SIZE + 1, true);

    let root = null;
    if (!(type & 0x20)) root = tryVar(shortIdx, HEADER_SIZE + 2);
    if (!root) root = tryVar(longIdx, HEADER_SIZE + 4);
    if (!root && longIdx < names.length && dv.getUint32(HEADER_SIZE + 4, true) === footerOffset) {
      root = { nameIdx: longIdx, sizePos: HEADER_SIZE + 4, sizeLen: 4, sizeVal: footerOffset, kind: 'abs32', bodyStart: HEADER_SIZE + 8 };
    }
    if (!root) throw new Error('root record header is not in a recognised layout');
    return root;
  }

  function readUInt(seg, type, pos) {
    switch (type) {
      case 0x04: case 0x08: return seg.dv.getUint32(pos, true);
      case 0x14: case 0x19: return 0;
      case 0x15: return 1;
      case 0x16: case 0x1a: return seg.buf[pos];
      case 0x17: case 0x1b: return seg.buf[pos] | (seg.buf[pos + 1] << 8);
      case 0x18: case 0x1c: return seg.buf[pos] | (seg.buf[pos + 1] << 8) | (seg.buf[pos + 2] << 16);
      default: return null;
    }
  }

  /**
   * Walks one container. Returns the characters (anchor records holding an innate
   * key), the compressed blocks, and statistics about anything not understood.
   */
  function scan(seg) {
    const { buf, dv, names, ascii, utf16 } = seg;
    // Every visited node consumes at least one distinct byte in the record body.
    // Compact primitives can legitimately exceed 16 million nodes in a campaign.
    // Bound work by encoded bytes and the existing 256 MiB expansion ceiling.
    const nodeBudget = Math.min(seg.footerOffset - HEADER_SIZE, 256 * 1024 * 1024);
    let nodeCount = 0;
    const kindOfName = names.map(nameKind);
    const innate = new Set();
    const background = new Set(global.TwGameData?.backgroundSkills || []);
    for (const [index, text] of ascii) if (background.has(text) || CONFIG.innatePattern.test(text)) innate.add(index);

    const stats = {
      records: 0, partialRecords: 0, malformedRecords: 0, incompleteCompressed: 0,
      unknownTypes: new Map(), strayInnate: new Map(), innateStrings: innate.size,
    };
    const characters = [], compressed = [];
    const inventory = { pools: [], items: [], counters: [], dates: [] };
    const metadata = { headerFaction: '', factionLabel: '', localFaction: '', gameVersion: '', players: [], roster: [] };
    const metadataNames = new Set(['SAVE_GAME_HEADER', 'CAMPAIGN_SETUP_LOCAL', 'CAMPAIGN_PLAYER_SETUP',
      'CHARACTER', 'CHARACTER_NAME_ELEMENT', 'CAMPAIGN_LOCALISATION', 'ANCILLARY', 'UNIQUE_AGENT_DETAILS', 'DATE']);
    metadata.uniqueSubtypes = new Set();
    const sMeta = new Array(MAX_DEPTH).fill(null);
    const sStart = new Float64Array(MAX_DEPTH), sPool = new Array(MAX_DEPTH).fill(null);
    const fieldMap = new Map();
    const headerField = { pos: FOOTER_OFFSET_POS, len: 4, value: seg.footerOffset, kind: 'abs32', parent: null };

    // Record stack, kept in parallel arrays to avoid allocating per record.
    const sName = new Int32Array(MAX_DEPTH), sKind = new Uint8Array(MAX_DEPTH), sFirstAscii = new Int32Array(MAX_DEPTH);
    const sSizePos = new Float64Array(MAX_DEPTH), sSizeLen = new Uint8Array(MAX_DEPTH), sSizeVal = new Float64Array(MAX_DEPTH);
    const sBlkPos = new Float64Array(MAX_DEPTH), sBlkLen = new Uint8Array(MAX_DEPTH), sBlkVal = new Float64Array(MAX_DEPTH);
    const sCap = new Array(MAX_DEPTH).fill(null);
    let depth = -1, anchorDepth = -1, anchorCap = null, rootKind = 'var', vp = 0;

    function readVar(pos) {
      // Hot path: retain exact-integer/bounds checks without allocating a result
      // object for every record and array in a large campaign.
      let value = 0, length = 0;
      while (true) {
        if (pos >= buf.length || length++ >= 8) throw new Error('Truncated or oversized record length');
        const byte = buf[pos++];
        value = value * 128 + (byte & 0x7f);
        if (!Number.isSafeInteger(value)) throw new Error('Record length exceeds exact integer range');
        if (!(byte & 0x80)) { vp = pos; return value; }
      }
    }

    function pathString(upTo) {
      const parts = [];
      for (let k = 0; k <= upTo; k++) parts.push(names[sName[k]]);
      return parts.join('/');
    }

    function getField(pos, len, value, kind) {
      let field = fieldMap.get(pos);
      if (!field) fieldMap.set(pos, field = { pos, len, value, kind, parent: null });
      return field;
    }

    function rangeEntry(dataStart, dataLen) {
      const chain = [];
      for (let k = depth; k >= 0; k--) {
        chain.push(getField(sSizePos[k], sSizeLen[k], sSizeVal[k], k === 0 ? rootKind : 'var'));
        if (sBlkPos[k] >= 0) chain.push(getField(sBlkPos[k], sBlkLen[k], sBlkVal[k], 'var'));
      }
      chain.push(headerField);
      for (let i = 0; i < chain.length - 1; i++) chain[i].parent = chain[i + 1];
      return { dataStart, dataLen, lenField: chain[0] };
    }

    function finishCharacter() {
      const cap = anchorCap;
      // Keep characters without recognised innate keys visible as read-only rows.
      // An absent trait must not silently remove a lord or hero from the roster.
      const offsets = [], indices = [], keys = new Set();
      for (let i = 0; i < cap.occ.length; i += 2) {
        offsets.push(cap.occ[i]);
        indices.push(cap.occ[i + 1]);
        keys.add(ascii.get(cap.occ[i + 1]));
      }
      const direct = new Map();
      for (let i = 0; i < cap.direct.length; i += 2) direct.set(cap.direct[i], ascii.get(cap.direct[i + 1]) || '');
      let context = '';
      for (let k = depth - 1; k >= 0; k--) {
        if (sKind[k] === KIND_CONTEXT) {
          if (sFirstAscii[k] >= 0) context = ascii.get(sFirstAscii[k]) || '';
          break;
        }
      }
      characters.push({ segment: seg, offsets, indices, innateKeys: [...keys], direct, texts: cap.texts, nameParts: cap.nameParts, items: cap.items, detailsId: cap.detailsId, characterId: cap.characterId, path: pathString(depth), context });
    }

    function finishCompressed(cap) {
      if (!cap.arr || !cap.info || cap.info.size === null || !cap.info.props) {
        stats.incompleteCompressed++;
        return;
      }
      const chain = [getField(cap.arr.lenPos, cap.arr.lenLen, cap.arr.len, 'var')];
      for (let k = depth; k >= 0; k--) {
        chain.push(getField(sSizePos[k], sSizeLen[k], sSizeVal[k], k === 0 ? rootKind : 'var'));
        if (sBlkPos[k] >= 0) chain.push(getField(sBlkPos[k], sBlkLen[k], sBlkVal[k], 'var'));
      }
      chain.push(headerField);
      for (let i = 0; i < chain.length - 1; i++) chain[i].parent = chain[i + 1];
      compressed.push({
        dataStart: cap.arr.dataStart, dataLen: cap.arr.len, lenField: chain[0],
        props: cap.info.props, uncompressedSize: cap.info.size, sizeField: cap.info.sizeField, path: pathString(depth),
      });
    }

    function push(nameIdx, sizePos, sizeLen, sizeVal, blkPos, blkLen, blkVal, start = HEADER_SIZE) {
      depth++;
      sName[depth] = nameIdx; sFirstAscii[depth] = -1;
      sSizePos[depth] = sizePos; sSizeLen[depth] = sizeLen; sSizeVal[depth] = sizeVal;
      sBlkPos[depth] = blkPos; sBlkLen[depth] = blkLen; sBlkVal[depth] = blkVal;
      const kind = kindOfName[nameIdx];
      sKind[depth] = kind;
      sStart[depth] = start; sPool[depth] = null;
      stats.records++;
      sMeta[depth] = metadataNames.has(names[nameIdx]) ? new Map() : null;
      if (kind === KIND_ANCHOR) {
        if (anchorCap === null) {
          anchorCap = { direct: [], occ: [], texts: [], nameParts: [], items: [], detailsId: null, characterId: null };
          anchorDepth = depth;
        }
      } else if (kind === KIND_COMPRESSED) {
        sCap[depth] = { arr: null, info: null };
      } else if (kind === KIND_COMPRESSED_INFO) {
        sCap[depth] = { size: null, props: null };
      }
      if (names[nameIdx] === 'ANCILLARY_POOL') {
        let faction = '';
        for (let k = depth - 1; k >= 0; k--) if (sKind[k] === KIND_CONTEXT) { faction = ascii.get(sFirstAscii[k]) || ''; break; }
        sPool[depth] = { segment: seg, faction, items: [], entry: rangeEntry(sizePos + sizeLen, sizeVal), arrays: [] };
      }
      if (names[nameIdx] === 'UNIQUE_AGENT_DETAILS::UNIQUE_AGENT_COMPONENT::INDIVIDUALLY_UNIQUE') {
        for (let k = depth - 1; k >= 0; k--) if (names[sName[k]] === 'UNIQUE_AGENT_DETAILS') { sMeta[k].set('unique', true); break; }
      }
    }

    function pop() {
      const recordName = names[sName[depth]], fields = sMeta[depth];
      if (sPool[depth]) inventory.pools.push(sPool[depth]);
      if (recordName === 'DATE' && depth > 0 && names[sName[depth - 1]] === 'CAMPAIGN_CALENDAR') {
        inventory.dates.push({ bytes: buf.slice(sStart[depth], sSizePos[depth] + sSizeLen[depth] + sSizeVal[depth]), turn: fields.get(0) });
      }
      if (fields) {
        if (recordName === 'ANCILLARY') {
          const item = { id: fields.get(0), key: fields.get(1), attachedTo: fields.get(3), turn: fields.get(4), fieldCount: fields.get('nodeCount'),
            segment: seg, prefix: buf.slice(sStart[depth], sSizePos[depth]), pool: null };
          for (let k = depth - 1; k >= 0; k--) if (sPool[k]) { item.pool = sPool[k]; item.pool.items.push(item); break; }
          if (!item.pool && anchorCap) anchorCap.items.push(item);
          inventory.items.push(item);
        } else if (recordName === 'UNIQUE_AGENT_DETAILS' && fields.get('unique')) metadata.uniqueSubtypes.add(fields.get(0));
        else if (recordName === 'SAVE_GAME_HEADER') {
          metadata.headerFaction = fields.get(0) || '';
          metadata.factionLabel = fields.get(7) || '';
          metadata.gameVersion = fields.get(14) || '';
        } else if (recordName === 'CAMPAIGN_SETUP_LOCAL') metadata.localFaction = fields.get(0) || '';
        else if (recordName === 'CAMPAIGN_PLAYER_SETUP' && fields.get(6) === 'FULL_HUMAN') metadata.players.push(fields.get(1));
        else if (recordName === 'CHARACTER') {
          let faction = '';
          for (let k = depth - 1; k >= 0; k--) if (sKind[k] === KIND_CONTEXT) {
            faction = ascii.get(sFirstAscii[k]) || ''; break;
          }
          if (faction && Number.isInteger(fields.get(3))) metadata.roster.push({ faction, detailsId: fields.get(3), characterId: fields.get(1), type: fields.get(2) });
        } else if (recordName === 'CAMPAIGN_LOCALISATION' && anchorCap && depth > 0 && names[sName[depth - 1]] === 'CHARACTER_NAME_ELEMENT') {
          sMeta[depth - 1].set('localisation', { key: fields.get(0) || '', text: fields.get(1) || '' });
        } else if (recordName === 'CHARACTER_NAME_ELEMENT' && anchorCap) {
          const value = fields.get('localisation');
          if (value) anchorCap.nameParts.push({ role: fields.get(1), ...value });
        }
      }
      sMeta[depth] = null;
      const kind = sKind[depth];
      if (depth === anchorDepth) {
        finishCharacter();
        anchorCap = null;
        anchorDepth = -1;
      } else if (kind === KIND_COMPRESSED_INFO) {
        if (depth > 0 && sKind[depth - 1] === KIND_COMPRESSED && !sCap[depth - 1].info) sCap[depth - 1].info = sCap[depth];
        sCap[depth] = null;
      } else if (kind === KIND_COMPRESSED) {
        finishCompressed(sCap[depth]);
        sCap[depth] = null;
      }
      depth--;
    }

    function onAscii(valuePos, ordinal) {
      const index = dv.getUint32(valuePos, true);
      if (sMeta[depth]) sMeta[depth].set(ordinal, ascii.get(index));
      if (sFirstAscii[depth] < 0) sFirstAscii[depth] = index;
      if (anchorCap !== null) {
        if (depth === anchorDepth && anchorCap.direct.length < MAX_DIRECT_STRINGS * 2) anchorCap.direct.push(ordinal, index);
        if (innate.has(index)) anchorCap.occ.push(valuePos, index);
      } else if (innate.has(index)) {
        const path = pathString(depth);
        stats.strayInnate.set(path, (stats.strayInnate.get(path) || 0) + 1);
      }
    }

    function onUtf16(valuePos, ordinal) {
      if (sMeta[depth]) sMeta[depth].set(ordinal, utf16.get(dv.getUint32(valuePos, true)));
      if (anchorCap === null || anchorCap.texts.length >= MAX_TEXT_HINTS) return;
      const text = utf16.get(dv.getUint32(valuePos, true));
      if (text && !anchorCap.texts.includes(text)) anchorCap.texts.push(text);
    }

    function onByteArray(lenPos, lenLen, len, dataStart) {
      const kind = sKind[depth], cap = sCap[depth];
      if (kind === KIND_COMPRESSED && !cap.arr) cap.arr = { lenPos, lenLen, len, dataStart };
      else if (kind === KIND_COMPRESSED_INFO && !cap.props) cap.props = buf.slice(dataStart, dataStart + len);
    }

    /*
     * Walks the children of one record. Every record is length-delimited, so on
     * anything unexpected the rest of that record is abandoned and the caller
     * resumes at the record's declared end.
     */
    function walkBody(start, end) {
      let pos = start, ordinal = 0;
      while (pos < end) {
        if (++nodeCount > nodeBudget) throw new Error('Save parsing exceeded its encoded-data budget.');
        const recordStart = pos;
        const type = buf[pos++];
        if (type & 0x80) {
          let nameIdx;
          if (type & 0x20) { nameIdx = buf[pos] | (buf[pos + 1] << 8); pos += 3; }
          else { nameIdx = ((type & 1) << 8) | buf[pos]; pos += 1; }
          if (pos >= end || nameIdx >= names.length || depth + 1 >= MAX_DEPTH) { stats.malformedRecords++; return; }

          if (type & 0x40) {
            const blkPos = pos;
            const blkVal = readVar(pos);
            const blkLen = vp - pos;
            pos = vp;
            const afterSize = pos;
            const count = readVar(pos);
            pos = vp;
            const afterCount = pos;
            const pool = sPool[depth];
            const poolArray = pool && names[nameIdx] === 'ANCILLARIES' ? { start: recordStart, prefix: buf.slice(recordStart, blkPos), count, contentStart: afterCount, end: null, includesCount: false } : null;
            for (let i = 0; i < count; i++) {
              const sizePos = pos;
              const sizeVal = readVar(pos);
              const sizeLen = vp - pos;
              pos = vp;
              const bodyEnd = pos + sizeVal;
              if (bodyEnd > end) { stats.malformedRecords++; return; }
              push(nameIdx, sizePos, sizeLen, sizeVal, blkPos, blkLen, blkVal, recordStart);
              walkBody(pos, bodyEnd);
              pop();
              pos = bodyEnd;
            }
            // The block size is accepted with or without the count field included.
            if (pos > end || (afterCount + blkVal !== pos && afterSize + blkVal !== pos)) { stats.malformedRecords++; return; }
            if (poolArray) { poolArray.end = pos; poolArray.includesCount = afterSize + blkVal === pos; pool.arrays.push(poolArray); }
          } else {
            const sizePos = pos;
            const sizeVal = readVar(pos);
            const sizeLen = vp - pos;
            pos = vp;
            const bodyEnd = pos + sizeVal;
            if (bodyEnd > end) { stats.malformedRecords++; return; }
            push(nameIdx, sizePos, sizeLen, sizeVal, -1, 0, 0, recordStart);
            walkBody(pos, bodyEnd);
            pop();
            pos = bodyEnd;
          }
        } else {
          const size = PRIM_SIZE[type];
          if (size >= 0) {
            if (pos + size > end) { stats.malformedRecords++; return; }
            if (type !== T_ASCII && type !== T_UTF16) {
              const number = readUInt(seg, type, pos);
              if (number !== null && sMeta[depth]) sMeta[depth].set(ordinal, number);
              if (names[sName[depth]] === 'CAMPAIGN_COMMAND_QUEUE_INDEX_TABLES' && ordinal === 26) {
                inventory.counters.push({ value: number, entry: rangeEntry(pos - 1, size + 1) });
              }
              if (anchorCap && depth === anchorDepth) {
                if (ordinal === 22) anchorCap.detailsId = number;
                if (ordinal === 4) anchorCap.characterId = number;
              }
            }
            if (type === T_ASCII) onAscii(pos, ordinal);
            else if (type === T_UTF16) onUtf16(pos, ordinal);
            else if (sKind[depth] === KIND_COMPRESSED_INFO && sCap[depth].size === null) {
              sCap[depth].size = readUInt(seg, type, pos);
              sCap[depth].sizeField = rangeEntry(pos - 1, size + 1);
            }
            pos += size;
          } else if (size === -2) {
            const lenPos = pos;
            const len = readVar(pos);
            const lenLen = vp - pos;
            pos = vp;
            if (pos + len > end) { stats.malformedRecords++; return; }
            if (type === T_U8_ARRAY) onByteArray(lenPos, lenLen, len, pos);
            pos += len;
          } else {
            stats.unknownTypes.set(type, (stats.unknownTypes.get(type) || 0) + 1);
            stats.partialRecords++;
            return;
          }
        }
        ordinal++;
      }
      if (names[sName[depth]] === 'ANCILLARY') sMeta[depth].set('nodeCount', ordinal);
    }

    const root = parseRootHeader(seg);
    rootKind = root.kind;
    push(root.nameIdx, root.sizePos, root.sizeLen, root.sizeVal, -1, 0, 0);
    walkBody(root.bodyStart, seg.footerOffset);
    pop();
    return { characters, compressed, stats, metadata, inventory };
  }

  /**
   * Returns a copy of `buf` in which each compressed block is replaced by new
   * bytes and every enclosing size field (and the footer offset) is adjusted.
   * `replacements` is [{ entry, bytes }], with entries from scan() of this buffer.
   */
  function applyReplacements(buf, replacements) {
    const delta = new Map();
    const edits = [];
    for (const { entry, bytes } of replacements) {
      edits.push({ pos: entry.dataStart, oldLen: entry.dataLen, bytes });
      delta.set(entry.lenField, (delta.get(entry.lenField) || 0) + bytes.length - entry.dataLen);
      for (let f = entry.lenField.parent; f; f = f.parent) if (!delta.has(f)) delta.set(f, 0);
    }
    // Size fields always precede their content, so descending position = innermost first.
    const fields = [...delta.keys()].sort((a, b) => b.pos - a.pos);
    for (const field of fields) {
      const change = delta.get(field);
      if (change === 0) continue;
      const value = field.value + change;
      let bytes;
      if (field.kind === 'var') {
        bytes = encodeVar(value);
      } else {
        bytes = new Uint8Array(4);
        new DataView(bytes.buffer).setUint32(0, value, true);
      }
      edits.push({ pos: field.pos, oldLen: field.len, bytes });
      if (field.parent) delta.set(field.parent, delta.get(field.parent) + change + bytes.length - field.len);
    }

    edits.sort((a, b) => a.pos - b.pos);
    let total = buf.length;
    for (const e of edits) total += e.bytes.length - e.oldLen;
    const out = new Uint8Array(total);
    let src = 0, dst = 0;
    for (const e of edits) {
      out.set(buf.subarray(src, e.pos), dst);
      dst += e.pos - src;
      out.set(e.bytes, dst);
      dst += e.bytes.length;
      src = e.pos + e.oldLen;
    }
    out.set(buf.subarray(src), dst);
    return out;
  }

  global.TwEsf = { CONFIG, parseContainer, scan, applyReplacements };
})(window);
