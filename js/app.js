/* Player-faction UI. Save bytes and optional language files remain local. */
(function () {
  'use strict';
  const Save = window.TwSave, Labels = window.TwLabels;
  const EDITOR_BUILD = '1.1.1';
  const el = id => document.getElementById(id);
  const state = { model: null, fileName: '', fields: null, subtypeOrdinal: null, pools: new Map(), labels: new Map(), edits: new Map(), additions: new Map(), busy: false, exporting: false, downloadUrl: null, progressStage: '' };
  let history = [], future = [], activeJob = null;
  const snapshot = () => ({ edits: new Map(state.edits), additions: new Map(state.additions) });
  function remember() { history.push(snapshot()); if (history.length > 100) history.shift(); future = []; }
  function restore(from, to) {
    if (state.busy || !from.length) return;
    to.push(snapshot()); const next = from.pop(); state.edits = next.edits; state.additions = next.additions;
    clearDownload(); status('export-status', ''); renderTable(); renderInventory(); renderPending();
  }
  function changes() {
    return [...state.edits].map(([ch,key]) => ({character: Labels.character(state.labels,ch), id:ch.detailsId, from:ch.innateKey, to:key}))
      .concat([...state.additions].map(([key,quantity]) => ({item:key, quantity})));
  }
  function runJob(action, payload) {
    return new Promise((resolve,reject) => {
      const worker = new Worker('js/worker.js?v=110');
      const finish = () => { worker.terminate(); activeJob = null; el('cancel-job').hidden = true; };
      activeJob = { cancel: () => { finish(); reject(new Error(action === 'load' ? 'Cancelled opening this save. Your original file is unchanged.' : 'Cancelled. Your original save and pending edits are unchanged.')); } };
      el('cancel-job').hidden = false;
      worker.onmessage = ({data}) => {
        if (data.progress) { progress(...data.progress); return; }
        finish(); if (data.error) reject(new Error(data.error)); else resolve(data.result);
      };
      worker.onerror = () => { finish(); reject(new Error('The background task failed. Reload the editor and retry with the original save.')); };
      worker.postMessage({action,...payload});
    });
  }
  function friendlyError(error) {
    return String(error.message || error).replace(/(?:at )?offset \d+/gi, 'in the save data').replace(/0x[0-9a-f]+/gi,'unrecognised format');
  }
  const hasChanges = () => state.edits.size > 0 || state.additions.size > 0;
  const additionCount = () => [...state.additions.values()].reduce((sum, n) => sum + n, 0);
  const type = ch => ch.direct.get(state.fields.typeOrdinal) || '';
  const subtype = ch => ch.direct.get(state.subtypeOrdinal) || '';
  const options = ch => Save.optionsFor(ch, state.pools, state.subtypeOrdinal);
  const trait = key => Labels.trait(state.labels, key);
  function status(id, message, kind = '') { el(id).textContent = message; el(id).className = kind; }
  function catalogStatus() {
    const info = Labels.catalogInfo();
    status('catalog-status', info.available ? `Editor ${EDITOR_BUILD} · English catalog ${info.version}: ${info.names.toLocaleString()} name entries loaded.` : `Editor ${EDITOR_BUILD} · English name catalog failed to load. It will be retried when you open a save.`, info.available ? 'note' : 'error');
    if (!info.available) status('language-status', 'The bundled name data is unavailable. Reload the page or select optional language files; names may be unresolved.', 'error');
  }
  async function ensureCatalog() {
    if (Labels.catalogInfo().available) return;
    await new Promise(resolve => {
      const script = document.createElement('script');
      const finish = () => { clearTimeout(timer); script.onload = script.onerror = null; script.remove(); resolve(); };
      const timer = setTimeout(finish, 10000);
      script.onload = script.onerror = finish;
      script.src = `js/game-data.js?v=110&retry=${Date.now()}`;
      document.head.appendChild(script);
    });
    catalogStatus();
    if (Labels.catalogInfo().available) status('language-status', 'Built-in English name data loaded successfully. Optional language files override it.', 'ok');
  }
  function clearDownload() {
    if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = null;
    el('download-again').hidden = true;
    el('download-again').removeAttribute('href');
  }
  function progress(label, fraction) {
    const exporting = state.exporting;
    el(exporting ? 'export-progress' : 'progress').hidden = false;
    el(exporting ? 'export-meter' : 'load-meter').value = fraction || 0;
    el(exporting ? 'export-progress-label' : 'progress-label').textContent = `${label} ${Math.round((fraction || 0) * 100)}%`;
    if (exporting && label !== state.progressStage) {
      state.progressStage = label;
      status('export-status', label);
    }
    // Yield to rendering/input without the nested setTimeout minimum delay.
    if (window.scheduler && typeof window.scheduler.yield === 'function') return window.scheduler.yield();
    return new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
      channel.port2.postMessage(null);
    });
  }
  function setBusy(value) {
    state.busy = value; el('undo').disabled = value || !history.length; el('redo').disabled = value || !future.length;
    for (const id of ['file', 'language', 'subtype-field', 'role', 'search', 'inactive', 'reset', 'inventory-search', 'item-search', 'item-type', 'item-choice', 'item-quantity']) el(id).disabled = value;
    for (const button of el('item-pending').querySelectorAll('button')) button.disabled = value;
    for (const select of el('rows').querySelectorAll('select')) select.disabled = value;
    el('build').disabled = value || !hasChanges() || Boolean(state.model?.editBlockers.length);
    el('add-item').disabled = value || Boolean(state.model?.editBlockers.length) || Boolean(state.model?.inventory.blockers.length) || !el('item-choice').value;
    if (!value) el('progress').hidden = true;
  }
  async function openFile(file) {
    if (state.busy || !file) return;
    if (hasChanges() && !window.confirm('Opening another save clears your selected changes. Continue?')) return;
    clearDownload();
    setBusy(true); state.model = null; state.edits.clear(); state.additions.clear(); history = []; future = [];
    status('status', ''); status('export-status', '');
    for (const id of ['summary-section', 'edit-section', 'export-section', 'technical-section', 'inventory-section']) el(id).hidden = true;
    try {
      if (file.size > Save.MAX_INPUT_BYTES) throw new Error('Save exceeds the 64 MiB input limit. Use a smaller save.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      await progress('Reading your save…', 0);
      await ensureCatalog();
      state.model = Labels.catalogInfo().available && typeof Worker !== 'undefined' ? await runJob('load', {bytes}) : await Save.load(bytes, progress);
      state.fileName = file.name;
      state.fields = Save.detectFields(state.model.characters);
      state.subtypeOrdinal = state.fields.subtypeOrdinal;
      el('subtype-field').replaceChildren();
      for (const candidate of [{ ordinal: '', samples: ['Not detected — editing disabled'] }, ...state.fields.candidates]) {
        const option = document.createElement('option');
        option.value = candidate.ordinal;
        option.disabled = candidate.ordinal !== 13;
        option.textContent = candidate.ordinal === '' ? candidate.samples[0] : `Field ${candidate.ordinal}: ${candidate.samples.join(', ')}`;
        el('subtype-field').appendChild(option);
      }
      el('subtype-field').value = state.subtypeOrdinal === null ? '' : String(state.subtypeOrdinal);
      el('inactive').checked = false; el('search').value = ''; el('role').value = 'all';
      el('inventory-search').value = ''; el('item-search').value = ''; el('item-type').value = 'all'; el('item-quantity').value = '1'; status('item-status', '');
      refresh();
      el('summary-section').hidden = false; el('technical-section').hidden = false;
      const available = Boolean(state.model.playerFaction);
      status('compatibility', [...(state.model.editBlockers.length ? state.model.editBlockers : [`${state.model.gameVersion}. Structural tests cover supplied samples only; DLC/mod eligibility and in-game results are not guaranteed.`]), ...state.model.compatibilityNotes].join(' '), state.model.editBlockers.length ? 'error' : 'note');
      el('edit-section').hidden = !available; el('export-section').hidden = !available;
      el('inventory-section').hidden = !available;
      status('status', available ? `Loaded ${file.name}.` : 'The player faction could not be identified. Editing is disabled; see Technical details.', available ? 'ok' : 'error');
    } catch (err) { console.error(err); status('status', `Could not read this file: ${friendlyError(err)} Select a supported .save file; keep the original unchanged.`, 'error'); }
    finally { setBusy(false); }
  }
  function refresh() {
    const model = state.model;
    state.pools = Save.buildPools(model.characters, state.subtypeOrdinal);
    el('faction-name').textContent = Labels.resolve(state.labels, 'factions_screen_name_' + model.playerFaction) || model.playerFactionLabel || model.playerFaction || 'Player faction not identified';
    const active = model.playerCharacters.filter(c => c.active).length;
    const withoutTrait = model.playerCharacters.filter(c => c.active && !c.innateKeys.length).length;
    el('summary').textContent = `${active} regular active character(s). ${model.protectedCharacters.filter(c => c.active).length} legendary / unique characters excluded. ${withoutTrait} without a recognised innate trait (read-only). ${model.playerCharacters.length - active} additional regular records are hidden unless you include reserve / inactive records.`;
    el('diagnostics').textContent = [
      `Player faction: ${model.playerFaction || 'unknown'}`,
      `Editor build: ${EDITOR_BUILD}; save version: ${model.gameVersion || 'unknown'}; catalog: ${Labels.catalogInfo().version}`,
      `Local faction comes from CAMPAIGN_SETUP_LOCAL, with SAVE_GAME_HEADER as fallback.`,
      `Active ownership: FACTION/CHARACTER links to CHARACTER_DETAILS; internal colonel records excluded.`,
      ...model.segments.map(s => `${s.label}: 0x${s.signature.toString(16)}, ${s.scanStats.records} records; ${s.scanStats.malformedRecords} malformed; ${s.scanStats.partialRecords} partially skipped`),
      ...model.problems,
    ].join('\n');
    renderTable(); renderInventory(); renderPending();
  }
  function visibleCharacters(includeInactive = el('inactive').checked) {
    const role = el('role').value, query = el('search').value.trim().toLowerCase();
    return state.model.playerCharacters.filter(ch => {
      if (!includeInactive && !ch.active) return false;
      if (role === 'lords' && type(ch) !== Save.LORD_AGENT_TYPE) return false;
      if (role === 'heroes' && type(ch) === Save.LORD_AGENT_TYPE) return false;
      return !query || [ch.detailsId, Labels.character(state.labels, ch), Labels.subtype(state.labels, subtype(ch)), subtype(ch), ...ch.innateKeys, ...ch.innateKeys.map(trait)].join(' ').toLowerCase().includes(query);
    });
  }
  function cell(row, text, detail) {
    const td = document.createElement('td'); td.textContent = text;
    if (detail) { const small = document.createElement('small'); small.textContent = detail; td.appendChild(small); }
    row.appendChild(td); return td;
  }
  function buildRow(ch) {
    const row = document.createElement('tr'); row.classList.toggle('changed', state.edits.has(ch));
    const name = cell(row, Labels.character(state.labels, ch), [Labels.nameProblem(state.labels, ch) || `ID ${ch.detailsId ?? ch.id}`, ch.active ? '' : 'Reserve / inactive record', ...(ch.nameParts || []).filter(p => p.key && !p.text && !Labels.resolve(state.labels,p.key)).map(p => 'Unresolved name key: ' + p.key)].filter(Boolean).join(' · '));
    name.title = (ch.nameParts || []).map(p => p.key || p.text).filter(Boolean).join(' · ');
    cell(row, Labels.subtype(state.labels, subtype(ch)), type(ch) === 'general' ? 'Lord' : 'Hero').title = subtype(ch);
    cell(row, ch.innateKey ? trait(ch.innateKey) : ch.innateKeys.length ? 'Multiple innate traits' : 'No recognised innate trait', ch.innateKey && !Labels.hasTraitLabel(state.labels, ch.innateKey) ? 'Untranslated / mod content: ' + ch.innateKey : '').title = ch.innateKeys.join(', ');
    const td = cell(row, ''), opts = options(ch);
    if (state.model.editBlockers.length) td.textContent = 'Read-only — see version notice';
    else if (ch.unclassified) td.textContent = 'Read-only — character type not verified';
    else if (!ch.innateKey) td.textContent = 'Read-only — no single innate trait to replace';
    else if (!opts.some(o => o.key !== ch.innateKey)) td.textContent = 'No eligible alternative available';
    else {
      const select = document.createElement('select'); select.setAttribute('aria-label', `New trait for ${Labels.character(state.labels, ch)}`);
      if (!opts.some(o => o.key === ch.innateKey)) {
        const current = document.createElement('option'); current.value = ch.innateKey; current.textContent = trait(ch.innateKey) + ' (current; keep unchanged)'; select.appendChild(current);
      }
      for (const { key } of opts) {
        const option = document.createElement('option'); option.value = key;
        option.textContent = trait(key) + (Labels.hasTraitLabel(state.labels, key) ? '' : ' [approx.]') + (key === ch.innateKey ? ' (current)' : ''); option.title = key;
        select.appendChild(option);
      }
      select.value = state.edits.get(ch) || ch.innateKey;
      select.addEventListener('change', () => {
        if (state.busy) return;
        remember(); clearDownload(); status('export-status', '');
        if (select.value === ch.innateKey) state.edits.delete(ch); else state.edits.set(ch, select.value);
        row.classList.toggle('changed', state.edits.has(ch)); renderPending();
      }); td.appendChild(select);
    }
    return row;
  }
  function renderTable() {
    const visible = visibleCharacters();
    const missing = visible.filter(ch => Labels.needsNameData(state.labels, ch)).length;
    const report = Labels.nameDiagnostics(state.labels, visible);
    el('name-coverage').textContent = missing ? `${missing} of ${visible.length} names are unresolved. ${report.withoutNameFields} have no readable name fields; the others need matching language entries${report.catalog.available ? '' : ' (English catalog unavailable)'}. See Name diagnostics below.` : `${visible.length} listed character name(s) resolved automatically or from your optional translations.`;
    el('language-link').hidden = !missing || missing === report.withoutNameFields;
    el('name-diagnostics').textContent = JSON.stringify({ editorBuild: EDITOR_BUILD, saveVersion: state.model.gameVersion, ...Labels.nameDiagnostics(state.labels, state.model.playerCharacters) }, null, 2);
    el('name-diagnostics-panel').hidden = !state.model.playerCharacters.some(ch => Labels.needsNameData(state.labels, ch));
    el('rows').replaceChildren(...visible.slice(0, 1000).map(buildRow));
    el('table-note').textContent = visible.length ? `${visible.length} character(s)${visible.length > 1000 ? ' — showing the first 1,000; narrow your search' : ''}.` : 'No characters match. Try another filter or include reserve / inactive records.';
    const hidden = el('inactive').checked ? 0 : visibleCharacters(true).length - visible.length;
    if (hidden) el('table-note').textContent += ` ${hidden} matching reserve / inactive record(s) are hidden. Select “Include reserve / inactive records” to see them.`;
  }
  function renderPending() {
    el('undo').disabled = state.busy || !history.length; el('redo').disabled = state.busy || !future.length;
    el('change-log').textContent = JSON.stringify(changes(), null, 2);
    el('export-log').disabled = !hasChanges();
    el('pending').textContent = hasChanges() ? `${state.edits.size} trait change(s) and ${additionCount()} item addition(s) selected, including any hidden by your current filters.` : 'No changes selected.';
    el('build').disabled = state.busy || !hasChanges() || Boolean(state.model?.editBlockers.length);
  }
  function renderCatalog() {
    const selected = el('item-choice').value, category = el('item-type').value, query = el('item-search').value.trim().toLowerCase();
    const keys = state.model.inventory.allowed.filter(key => (category === 'all' || window.TwGameData.items[key].category === category) && (!query || (Labels.item(state.labels,key) + ' ' + key).toLowerCase().includes(query)))
      .sort((a, b) => Labels.item(state.labels, a).localeCompare(Labels.item(state.labels, b)));
    el('item-choice').replaceChildren(...keys.map(key => { const option = document.createElement('option'); option.value = key; option.textContent = Labels.item(state.labels, key); return option; }));
    if (keys.includes(selected)) el('item-choice').value = selected;
    el('add-item').disabled = state.busy || Boolean(state.model.editBlockers.length) || Boolean(state.model.inventory.blockers.length) || !keys.length;
  }
  function renderInventory() {
    const inv = state.model.inventory, groups = new Map(), query = el('inventory-search').value.trim().toLowerCase();
    const visibleItems = inv.owned.filter(item => !window.TwInventory.isMount(item.key));
    for (const item of visibleItems) {
      if (!groups.has(item.key)) groups.set(item.key, { unequipped: 0, equipped: 0, owners: [] });
      const group = groups.get(item.key);
      if (item.owner) { group.equipped++; group.owners.push(Labels.character(state.labels, item.owner)); } else group.unequipped++;
    }
    for (const key of state.additions.keys()) if (!groups.has(key)) groups.set(key, { unequipped: 0, equipped: 0, owners: [] });
    const rows = [...groups].sort(([a], [b]) => Labels.item(state.labels, a).localeCompare(Labels.item(state.labels, b))).filter(([key]) => [Labels.item(state.labels, key), key, window.TwGameData?.items?.[key]?.category].join(' ').toLowerCase().includes(query)).map(([key, group]) => {
      const row = document.createElement('tr'); row.classList.toggle('changed', state.additions.has(key));
      cell(row, Labels.item(state.labels, key), window.TwGameData?.items?.[key] ? '' : 'Mod / unknown content: ' + key).title = key;
      cell(row, (window.TwGameData?.items?.[key]?.category || 'Unknown').replace(/_/g, ' '));
      cell(row, group.unequipped); cell(row, group.equipped, group.owners.join(', ')); cell(row, state.additions.get(key) || 0); return row;
    });
    el('inventory-rows').replaceChildren(...rows);
    const unequipped = visibleItems.filter(i => !i.owner).length;
    el('inventory-summary').textContent = `${unequipped} unequipped item(s), ${visibleItems.length - unequipped} equipped. ${state.model.editBlockers.length ? 'Adding items is disabled; see the compatibility notice.' : `${inv.allowed.length} eligible drop types available to add.`}`;
    status('inventory-compatibility', [...state.model.editBlockers, ...inv.blockers].join(' '), inv.blockers.length ? 'error' : 'note');
    el('item-pending').replaceChildren(...[...state.additions].map(([key, count]) => {
      const li = document.createElement('li'); li.textContent = `${Labels.item(state.labels, key)} × ${count}`;
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remove'; remove.disabled = state.busy;
      remove.setAttribute('aria-label', `Remove pending ${Labels.item(state.labels, key)}`);
      remove.addEventListener('click', () => { if (state.busy) return; remember(); state.additions.delete(key); clearDownload(); status('export-status', ''); status('item-status', 'Pending item addition removed.'); renderInventory(); renderPending(); });
      li.appendChild(remove); return li;
    }));
    renderCatalog();
  }
  function addItem() {
    if (state.busy) return;
    const key = el('item-choice').value, count = Number(el('item-quantity').value);
    if (!key || !Number.isInteger(count) || count < 1 || count > 100 || additionCount() + count > 100) {
      el('item-quantity').setAttribute('aria-invalid', 'true'); status('item-status', 'Enter a whole number from 1 to 100. Pending additions must total 100 or fewer.', 'error'); el('item-quantity').focus(); return;
    }
    const next = new Map(state.additions); next.set(key, (next.get(key) || 0) + count);
    try { window.TwInventory.plan(state.model, next); }
    catch (err) { status('item-status', err.message, 'error'); return; }
    remember(); el('item-quantity').removeAttribute('aria-invalid'); state.additions = next; clearDownload(); status('export-status', '');
    status('item-status', `${count} × ${Labels.item(state.labels, key)} queued. Download the edited save to apply changes.`, 'ok'); renderInventory(); renderPending();
  }
  async function loadLanguage(files) {
    if (state.busy || !files.length) return;
    setBusy(true);
    try {
      const next = new Map(state.labels);
      for (const file of files) {
        await progress(`Reading ${file.name}…`, 0);
        for (const [key, value] of await Labels.readFile(file)) next.set(key, value);
      }
      state.labels = next;
      status('language-status', `${next.size.toLocaleString()} language entries loaded locally for this tab. See the name count below to check coverage. If names remain unresolved, add the matching DLC / mod language files.`, 'ok');
      refresh();
    } catch (err) { status('language-status', `Could not load language files: ${friendlyError(err)}`, 'error'); }
    finally { setBusy(false); }
  }
  async function buildAndDownload() {
    if (state.busy || !hasChanges()) return;
    state.exporting = true; state.progressStage = ''; clearDownload();
    setBusy(true); el('build').textContent = 'Preparing your save…';
    try {
      await progress('Preparing your edited copy…', 0);
      // Let the browser paint the busy state before the first CPU-heavy phase.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (const [ch, key] of state.edits) {
        if (!state.model.playerCharacters.includes(ch) || !options(ch).some(o => o.key === key)) throw new Error('A selected change is not valid for your faction.');
      }
      el('build').textContent = 'Building and verifying…';
      const out = typeof Worker !== 'undefined' ? await runJob('export', {bytes:state.model.root.buf, edits:[...state.edits].map(([ch,key]) => [ch.id,key]), additions:[...state.additions]}) : await (async () => { const bytes = await Save.build(state.model,state.edits,progress,state.additions); const problems = await Save.verify(bytes,state.model,state.edits,progress,state.additions); if (problems.length) throw new Error(problems.join('; ')); return bytes; })();
      const name = state.fileName.replace(/\.save$/i, '') + '_edited.save';
      await progress('Preparing download…', 1);
      const url = state.downloadUrl = URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' }));
      const a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      const retry = el('download-again'); retry.href = url; retry.download = name; retry.hidden = false;
      status('export-status', `${name} is ready. Download requested—check your browser’s downloads. If it did not start, use “Download again”. Close the game, copy this edited file into %APPDATA%\\The Creative Assembly\\Warhammer3\\save_games, then start the game and load the edited filename. Keep the original backup and check Steam Cloud does not replace it.`, 'ok');
    } catch (err) { console.error(err); status('export-status', `No file was produced: ${friendlyError(err)}`, 'error'); }
    finally {
      state.exporting = false; el('export-progress').hidden = true;
      el('build').textContent = 'Verify and download edited save'; setBusy(false);
    }
  }
  window.addEventListener('beforeunload', event => {
    if (hasChanges() || state.busy) { event.preventDefault(); event.returnValue = ''; }
  });
  el('file').addEventListener('change', e => openFile(e.target.files[0]));
  el('language').addEventListener('change', e => loadLanguage([...e.target.files]));
  el('language-link').addEventListener('click', event => { event.preventDefault(); el('language-panel').open = true; el('language').focus(); });
  const drop = el('drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); openFile(e.dataTransfer.files[0]); });
  for (const id of ['role', 'inactive']) el(id).addEventListener('change', renderTable);
  el('search').addEventListener('input', renderTable);
  el('inventory-search').addEventListener('input', renderInventory);
  el('item-search').addEventListener('input', renderCatalog);
  el('undo').addEventListener('click', () => restore(history,future));
  el('redo').addEventListener('click', () => restore(future,history));
  el('cancel-job').addEventListener('click', () => activeJob?.cancel());
  el('export-log').addEventListener('click', () => { const url=URL.createObjectURL(new Blob([JSON.stringify(changes(),null,2)],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download='wh3-edit-log.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); });
  document.addEventListener('keydown', e => { if (!e.ctrlKey && !e.metaKey) return; if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.key.toLowerCase()==='z') { e.preventDefault(); restore(e.shiftKey?future:history,e.shiftKey?history:future); } });
  el('item-type').addEventListener('change', renderCatalog);
  el('add-item').addEventListener('click', addItem);
  el('subtype-field').addEventListener('change', e => { state.subtypeOrdinal = e.target.value === '' ? null : Number(e.target.value); state.edits.clear(); clearDownload(); refresh(); });
  el('build').addEventListener('click', buildAndDownload);
  el('reset').addEventListener('click', () => { if (state.busy || !hasChanges()) return; remember(); state.edits.clear(); state.additions.clear(); clearDownload(); status('export-status', ''); status('item-status', ''); renderTable(); renderInventory(); renderPending(); });
  el('download-name-diagnostics').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([el('name-diagnostics').textContent], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'wh3-name-diagnostics.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  catalogStatus();
})();
