/* Player-faction UI. Save bytes and optional language files remain local. */
(function () {
  'use strict';
  const Save = window.TwSave, Labels = window.TwLabels;
  const EDITOR_BUILD = '1.2.0';
  const el = id => document.getElementById(id);
  const state = { model: null, fileName: '', fields: null, subtypeOrdinal: null, pools: new Map(), labels: new Map(), edits: new Map(), additions: new Map(), busy: false, exporting: false, downloadUrl: null };
  let history = [], future = [], activeJob = null;
  const requested = new URLSearchParams(location.search).get('lang');
  let locale = ['ko','en'].includes(requested) ? requested : (/^ko(-|$)/i.test(navigator.language) ? 'ko' : 'en');
  const t = (en, ko) => locale === 'ko' ? ko : en;
  const translations = [];
  for (const [attribute, target] of [['data-ko', null], ['data-ko-aria', 'aria-label'], ['data-ko-placeholder', 'placeholder']]) {
    for (const node of document.querySelectorAll('[' + attribute + ']')) {
      const english = target ? node.getAttribute(target) : node.textContent;
      translations.push(() => {
        const value = t(english, node.getAttribute(attribute));
        if (target) node.setAttribute(target, value);
        else node.textContent = value;
      });
    }
  }
  const categoryNames = {
    arcane_item:'비전 아이템', armour:'갑옷', enchanted_item:'마법 부여 아이템', follower:'추종자',
    banner:'군기', talisman:'부적', weapon:'무기', general:'일반', poison:'독', mark:'표식',
    engineering_rune:'공학 룬', character_rune:'캐릭터 룬', banner_rune:'군기 룬', spell_fragment:'주문 조각', gift:'선물'
  };
  function category(key, language = locale) {
    const value = window.TwGameData?.items?.[key]?.category || '';
    return language === 'ko' ? categoryNames[value] || '기타' : value.replace(/_/g, ' ') || 'Unknown';
  }
  function character(ch) {
    const name = Labels.character(state.labels, ch);
    if (locale !== 'ko' || !Labels.needsNameData(state.labels, ch)) return name;
    return name.replace('Name unavailable', '이름 미상').replace('(partial name)', '(일부만 표시)');
  }
  function trait(key, language = locale) {
    const name = Labels.trait(state.labels, key);
    if (language !== 'ko' || state.labels.has('character_skills_localised_name_' + key)) return name;
    return Object.hasOwn(window.TwKoreanTraits || {}, name) ? window.TwKoreanTraits[name] : name;
  }
  function applyLanguage() {
    document.documentElement.lang = locale;
    el('ui-language').value = locale;
    translations.forEach(update => update());
    el('version').textContent = t('Editor ', '편집기 ') + EDITOR_BUILD;
    catalogStatus();
    for (const [id, msg] of notices) showNotice(id, msg);
    if (state.model) refresh();
  }
  el('ui-language').addEventListener('change', event => {
    locale = event.target.value;
    applyLanguage();
    if (/^https?:$/.test(location.protocol)) {
      const url = new URL(location.href);
      url.searchParams.set('lang', locale);
      window.history.replaceState(null, '', url);
    }
  });
  const snapshot = () => ({ edits: new Map(state.edits), additions: new Map(state.additions) });
  function remember() { history.push(snapshot()); if (history.length > 100) history.shift(); future = []; }
  function restore(from, to) {
    if (state.busy || !from.length) return;
    to.push(snapshot()); const next = from.pop(); state.edits = next.edits; state.additions = next.additions;
    clearDownload(); status('export-status', ''); status('item-status', ''); renderTable(); renderInventory(); renderPending();
  }
  function changes() {
    return [...state.edits].map(([ch,key]) => ({character: Labels.character(state.labels,ch), id:ch.detailsId, from:ch.innateKey, to:key}))
      .concat([...state.additions].map(([key,quantity]) => ({item:key, quantity})));
  }
  function runJob(action, payload) {
    return new Promise((resolve,reject) => {
      const worker = new Worker('js/worker.js?v=112');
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
  function reportError(id, error) {
    const message = String(error.message || error);
    if (message.startsWith('Cancelled')) return status(id, 'Cancelled.', 'note', '취소했습니다.');
    if (message.includes('64 MiB')) return status(id, 'Choose a save under 64 MiB.', 'error', '64 MiB 이하의 저장 파일을 선택하세요.');
    // Keep the underlying error available for support without expanding routine notices.
    const details = document.createElement('details'), summary = document.createElement('summary');
    details.id = id + '-details';
    details.append(summary, document.createElement('pre'));
    details.lastChild.textContent = message;
    el(id + '-details')?.remove();
    el(id).after(details);
    if (id === 'language-status') return status(id, 'Cannot read this translation. Try a .loc or .tsv file.', 'error', '번역 파일을 읽을 수 없습니다. .loc 또는 .tsv 파일을 선택하세요.');
    if (id === 'export-status') return status(id, 'Export failed. No file created. Review your changes and retry.', 'error', '사본을 만들지 못했습니다. 변경 사항을 확인하고 다시 시도하세요.');
    if (id === 'item-status') return status(id, 'Cannot add this item. Check the quantity and try again.', 'error', '아이템을 추가할 수 없습니다. 수량을 확인하고 다시 시도하세요.');
    status(id, 'Cannot open this file. Try another .save file.', 'error', '파일을 열 수 없습니다. 다른 .save 파일을 선택하세요.');
  }
  const hasChanges = () => state.edits.size > 0 || state.additions.size > 0;
  const additionCount = () => [...state.additions.values()].reduce((sum, n) => sum + n, 0);
  const type = ch => ch.direct.get(state.fields.typeOrdinal) || '';
  const subtype = ch => ch.direct.get(state.subtypeOrdinal) || '';
  const options = ch => Save.optionsFor(ch, state.pools, state.subtypeOrdinal);
  // Keep transient feedback in both languages so a switch never repeats an action.
  const notices = new Map();
  function showNotice(id, {en, ko, kind}) {
    el(id).textContent = t(en, ko);
    el(id).className = kind;
    const details = el(id + '-details');
    if (details) {
      if (kind === 'error') details.firstChild.textContent = t('Error details', '오류 세부 정보');
      else details.remove();
    }
  }
  function status(id, en, kind = '', ko = en) {
    const msg = {en, ko, kind};
    notices.set(id, msg);
    showNotice(id, msg);
  }
  function catalogStatus() {
    if (Labels.catalogInfo().available) status('catalog-status', '');
    else status('catalog-status', 'Game data failed to load. Reload the page.', 'error', '게임 데이터를 불러오지 못했습니다. 페이지를 새로 고치세요.');
  }
  async function ensureCatalog() {
    if (Labels.catalogInfo().available) return;
    await new Promise(resolve => {
      const script = document.createElement('script');
      const finish = () => { clearTimeout(timer); script.onload = script.onerror = null; script.remove(); resolve(); };
      const timer = setTimeout(finish, 10000);
      script.onload = script.onerror = finish;
      script.src = `js/game-data.js?v=112&retry=${Date.now()}`;
      document.head.appendChild(script);
    });
    catalogStatus();
  }
  function clearDownload() {
    if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = null;
    el('restore').hidden = true;
    el('download-again').hidden = true;
    el('download-again').removeAttribute('href');
  }
  function progress(label, fraction) {
    const exporting = state.exporting;
    el(exporting ? 'export-progress' : 'progress').hidden = false;
    el(exporting ? 'export-meter' : 'load-meter').value = fraction || 0;
    let stage = t('Reading save', '저장 파일 읽는 중');
    if (label.startsWith('Decompressing')) stage = t('Decompressing', '압축 푸는 중');
    else if (label.startsWith('Compressing')) stage = t('Compressing', '압축 중');
    else if (/^(Verifying|Checking)/.test(label)) stage = t('Verifying', '검증 중');
    else if (label.startsWith('Preparing')) stage = t('Preparing copy', '사본 준비 중');
    else if (label === 'translations') stage = t('Reading translations', '번역 읽는 중');
    el(exporting ? 'export-progress-label' : 'progress-label').textContent = stage + ' ' + Math.round((fraction || 0) * 100) + '%';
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
    for (const id of ['file', 'language', 'ui-language', 'role', 'search', 'inactive', 'reset', 'inventory-search', 'item-search', 'item-type', 'item-choice', 'item-quantity']) el(id).disabled = value;
    for (const button of el('item-pending').querySelectorAll('button')) button.disabled = value;
    for (const select of el('rows').querySelectorAll('select')) select.disabled = value;
    el('build').disabled = value || !hasChanges() || Boolean(state.model?.editBlockers.length);
    el('add-item').disabled = value || Boolean(state.model?.editBlockers.length) || Boolean(state.model?.inventory.blockers.length) || !el('item-choice').value;
    if (!value) el('progress').hidden = true;
  }
  async function openFile(file) {
    if (state.busy || !file) return;
    if (hasChanges() && !window.confirm(t('Discard changes and open another save?', '변경 사항을 버리고 다른 저장 파일을 여시겠습니까?'))) return;
    clearDownload();
    document.body.classList.remove('loaded');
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
      document.body.classList.add('loaded');
      el('inactive').checked = false; el('search').value = ''; el('role').value = 'all';
      el('inventory-search').value = ''; el('item-search').value = ''; el('item-quantity').removeAttribute('aria-invalid'); el('item-type').value = 'all'; el('item-quantity').value = '1'; status('item-status', '');
      refresh();
      el('summary-section').hidden = false; el('technical-section').hidden = false;
      const available = Boolean(state.model.playerFaction);
      el('edit-section').hidden = !available;
      el('export-section').hidden = !available || Boolean(state.model.editBlockers.length);
      el('inventory-section').hidden = !available;
      status('status', 'Loaded ' + file.name + '.', '', file.name + ' 불러옴');
    } catch (err) { reportError('status', err); }
    finally { setBusy(false); }
  }
  function refresh() {
    const model = state.model;
    state.pools = Save.buildPools(model.characters, state.subtypeOrdinal);
    el('faction-name').textContent = Labels.resolve(state.labels, 'factions_screen_name_' + model.playerFaction)
      || model.playerFactionLabel || model.playerFaction?.replace(/^wh[23]?_(?:main|dlc\d+|pro\d+|twa\d+)_[a-z]{3}_/, '')
        .replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/ Of /g, ' of ') || t('Unknown faction', '세력 미상');
    el('faction-name').title = model.playerFaction || '';
    const active = model.playerCharacters.filter(c => c.active).length;
    const reserve = model.playerCharacters.length - active;
    const turn = model.inventory.date?.turn;
    const info = [model.gamePatch && 'v' + model.gamePatch, turn && t('Turn ' + turn, turn + '턴')];
    if (!model.problems.length) {
      info.push(t(active + ' active', '활동 중 ' + active + '명'));
      if (reserve) info.push(t(reserve + ' in reserve', '예비 ' + reserve + '명'));
    }
    el('summary').textContent = info.filter(Boolean).join(' · ');
    const blocked = model.editBlockers.length > 0 || !model.playerFaction;
    let warning = '';
    if (blocked) {
      const reason = model.editBlockers.join(' ');
      if (/catalog|database/.test(reason)) warning = t('Reload the game data.', '게임 데이터를 다시 불러오세요.');
      else if (model.problems.length || /fully read/.test(reason)) warning = t('Incomplete save data. See Technical details.', '일부 데이터를 읽을 수 없습니다. 기술 정보를 확인하세요.');
      else if (!model.playerFaction || /faction/.test(reason)) warning = t('Could not confirm your faction.', '플레이어 세력을 확인할 수 없습니다.');
      else if (/disagree/.test(reason)) warning = t('Conflicting game versions.', '게임 버전 정보가 일치하지 않습니다.');
      else warning = t('Unsupported game version.', '지원하지 않는 게임 버전입니다.');
      warning = t('Read-only · ', '읽기 전용 · ') + warning;
    }
    el('compatibility').textContent = warning;
    el('compatibility').className = blocked ? 'error' : '';
    el('diagnostics').textContent = [
      model.playerFaction, 'WH3 ' + model.gameVersion, 'Editor ' + EDITOR_BUILD + ' · DB ' + Labels.catalogInfo().version,
      ...model.segments.map(s => s.label + ' 0x' + s.signature.toString(16) + ' · ' + t(
        s.scanStats.records + ' records, ' + s.scanStats.malformedRecords + ' malformed, ' + s.scanStats.partialRecords + ' skipped',
        '레코드 ' + s.scanStats.records + '개, 오류 ' + s.scanStats.malformedRecords + '개, 건너뜀 ' + s.scanStats.partialRecords + '개')),
      ...model.problems, ...model.editBlockers, ...model.inventory.blockers
    ].join('\n');
    renderTable(); renderInventory(); renderPending();
  }
  function visibleCharacters(includeInactive = el('inactive').checked) {
    const role = el('role').value, query = el('search').value.trim().toLowerCase();
    return state.model.playerCharacters.filter(ch => {
      if (!includeInactive && !ch.active) return false;
      if (role === 'lords' && type(ch) !== Save.LORD_AGENT_TYPE) return false;
      if (role === 'heroes' && type(ch) === Save.LORD_AGENT_TYPE) return false;
      return !query || [ch.detailsId, Labels.character(state.labels, ch), Labels.subtype(state.labels, subtype(ch)), subtype(ch), ...ch.innateKeys, ...ch.innateKeys.map(key => trait(key, 'ko')), ...ch.innateKeys.map(key => Labels.trait(state.labels, key))].join(' ').toLowerCase().includes(query);
    });
  }
  function cell(row, text, detail) {
    const td = document.createElement('td'); td.textContent = text;
    if (detail) { const small = document.createElement('small'); small.textContent = detail; td.appendChild(small); }
    row.appendChild(td); return td;
  }
  // Use the translated column headings as compact captions on narrow screens.
  function replaceRows(id, rows) {
    const body = el(id);
    const headers = body.closest('table').tHead.rows[0].cells;
    for (const row of rows) {
      for (const td of row.cells) td.dataset.caption = headers[td.cellIndex].textContent;
    }
    body.replaceChildren(...rows);
  }
  function buildRow(ch) {
    const row = document.createElement('tr'); row.classList.toggle('changed', state.edits.has(ch));
    const missing = (ch.nameParts || []).filter(p => p.key && !p.text && !Labels.resolve(state.labels, p.key));
    const detail = [!ch.active && t('Reserve', '예비'), ...missing.map(p => p.key)].filter(Boolean).join(' · ');
    const name = cell(row, character(ch), detail);
    name.title = 'ID ' + (ch.detailsId ?? ch.id);
    cell(row, Labels.subtype(state.labels, subtype(ch)), type(ch) === 'general' ? t('Lord', '군주') : t('Hero', '영웅')).title = subtype(ch);
    const currentLabel = ch.innateKey ? trait(ch.innateKey) : ch.innateKeys.length ? t('Multiple traits', '특성 여러 개') : t('No trait found', '특성 없음');
    cell(row, currentLabel, ch.innateKey && !Labels.hasTraitLabel(state.labels, ch.innateKey) ? t('Mod / unknown · ', '모드 / 미확인 · ') + ch.innateKey : '').title = ch.innateKeys.join(', ');
    const td = cell(row, ''), opts = options(ch);
    if (state.model.editBlockers.length) td.textContent = t('Read-only', '읽기 전용');
    else if (ch.unclassified) td.textContent = t('Unknown type', '유형 미확인');
    else if (!ch.innateKey) td.textContent = t('Read-only', '읽기 전용');
    else if (!opts.some(o => o.key !== ch.innateKey)) td.textContent = t('No alternatives', '변경 불가');
    else {
      const select = document.createElement('select');
      select.setAttribute('aria-label', t('New trait for ' + character(ch), character(ch) + ' 특성 변경'));
      if (!opts.some(o => o.key === ch.innateKey)) {
        const current = document.createElement('option'); current.value = ch.innateKey;
        current.textContent = currentLabel + t(' (keep)', ' (유지)'); select.appendChild(current);
      }
      for (const { key } of opts) {
        const option = document.createElement('option'); option.value = key;
        option.textContent = trait(key) + (Labels.hasTraitLabel(state.labels, key) ? '' : ' ≈') + (key === ch.innateKey ? t(' (current)', ' (현재)') : ''); option.title = key;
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
    el('name-coverage').textContent = missing ? t(missing + ' unresolved names', '이름 미확인 ' + missing + '명') : '';
    el('language-link').hidden = !missing || missing === report.withoutNameFields;
    el('name-diagnostics').textContent = JSON.stringify({ editorBuild: EDITOR_BUILD, saveVersion: state.model.gameVersion, ...Labels.nameDiagnostics(state.labels, state.model.playerCharacters) }, null, 2);
    el('name-diagnostics-panel').hidden = !state.model.playerCharacters.some(ch => Labels.needsNameData(state.labels, ch));
    replaceRows('rows', visible.slice(0, 1000).map(buildRow));
    el('table-note').textContent = visible.length > 1000 ? t('Showing 1,000. Narrow your search.', '최대 1,000명까지 표시됩니다. 검색 범위를 좁혀 주세요.')
      : visible.length || state.model.editBlockers.length ? '' : t('No matches. Check filters or include reserves.', '결과가 없습니다. 필터 또는 예비 캐릭터 표시를 확인하세요.');
  }
  function renderPending() {
    el('undo').disabled = state.busy || !history.length; el('redo').disabled = state.busy || !future.length;
    const lines = [...state.edits].map(([ch,key]) => character(ch) + ' · ' + trait(ch.innateKey) + ' → ' + trait(key));
    for (const [key, count] of state.additions) lines.push(Labels.item(state.labels, key) + ' × ' + count);
    el('change-log').replaceChildren(...lines.map(line => {
      const li = document.createElement('li'); li.textContent = line; return li;
    }));
    el('review').hidden = !hasChanges();
    el('export-log').disabled = !hasChanges();
    const n = state.edits.size, count = additionCount();
    const totals = [n && t(n + (n === 1 ? ' trait change' : ' trait changes'), '특성 변경 ' + n + '건'),
      count && t(count + (count === 1 ? ' item addition' : ' item additions'), '아이템 추가 ' + count + '개')];
    el('pending').textContent = totals.filter(Boolean).join(' · ') || t('No changes', '변경 사항 없음');
    el('build').disabled = state.busy || !hasChanges() || Boolean(state.model?.editBlockers.length);
  }
  function renderCatalog() {
    const selected = el('item-choice').value, category = el('item-type').value, query = el('item-search').value.trim().toLowerCase();
    const keys = state.model.inventory.allowed.filter(key => (category === 'all' || window.TwGameData.items[key].category === category) && (!query || (Labels.item(state.labels,key) + ' ' + key).toLowerCase().includes(query)))
      .sort((a, b) => Labels.item(state.labels, a).localeCompare(Labels.item(state.labels, b)));
    el('item-choice').replaceChildren(...keys.map(key => { const option = document.createElement('option'); option.value = key; option.textContent = Labels.item(state.labels, key); return option; }));
    if (!keys.length) {
      const option = document.createElement('option');
      option.value = ''; option.textContent = t('No matching items', '검색 결과 없음');
      el('item-choice').appendChild(option);
    }
    if (keys.includes(selected)) el('item-choice').value = selected;
    el('add-item').disabled = state.busy || Boolean(state.model.editBlockers.length) || Boolean(state.model.inventory.blockers.length) || !keys.length;
  }
  function renderInventory() {
    const inv = state.model.inventory, groups = new Map(), query = el('inventory-search').value.trim().toLowerCase();
    const visibleItems = inv.owned.filter(item => !window.TwInventory.isMount(item.key));
    for (const item of visibleItems) {
      if (!groups.has(item.key)) groups.set(item.key, { unequipped: 0, equipped: 0, owners: [] });
      const group = groups.get(item.key);
      if (item.owner) { group.equipped++; group.owners.push(character(item.owner)); } else group.unequipped++;
    }
    for (const key of state.additions.keys()) if (!groups.has(key)) groups.set(key, { unequipped: 0, equipped: 0, owners: [] });
    const rows = [...groups].sort(([a], [b]) => Labels.item(state.labels, a).localeCompare(Labels.item(state.labels, b))).filter(([key]) => [Labels.item(state.labels, key), key, category(key, 'ko'), category(key, 'en'), window.TwGameData?.items?.[key]?.category].join(' ').toLowerCase().includes(query)).map(([key, group]) => {
      const row = document.createElement('tr'); row.classList.toggle('changed', state.additions.has(key));
      cell(row, Labels.item(state.labels, key), window.TwGameData?.items?.[key] ? '' : t('Mod / unknown · ', '모드 / 미확인 · ') + key).title = key;
      cell(row, category(key));
      cell(row, group.unequipped); cell(row, group.equipped, group.owners.join(', ')); cell(row, state.additions.get(key) || 0); return row;
    });
    replaceRows('inventory-rows', rows);
    const unequipped = visibleItems.filter(i => !i.owner).length;
    const equipped = visibleItems.length - unequipped;
    el('inventory-summary').textContent = state.model.problems.length ? '' : t(
      unequipped + ' unequipped · ' + equipped + ' equipped', '미장착 ' + unequipped + '개 · 장착 중 ' + equipped + '개');
    el('add-controls').hidden = Boolean(state.model.editBlockers.length || inv.blockers.length);
    el('inventory-compatibility').textContent = inv.blockers.length && !state.model.editBlockers.length
      ? t('Items cannot be added to this save. See Technical details.', '이 저장 파일에는 아이템을 추가할 수 없습니다. 기술 정보를 확인하세요.') : '';
    el('item-pending').replaceChildren(...[...state.additions].map(([key, count]) => {
      const li = document.createElement('li'); li.textContent = `${Labels.item(state.labels, key)} × ${count}`;
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = t('Remove', '삭제'); remove.disabled = state.busy;
      remove.setAttribute('aria-label', t('Remove ' + Labels.item(state.labels, key), Labels.item(state.labels, key) + ' 추가 취소'));
      remove.addEventListener('click', () => { if (state.busy) return; remember(); state.additions.delete(key); clearDownload(); status('export-status', ''); status('item-status', ''); renderInventory(); renderPending(); });
      li.appendChild(remove); return li;
    }));
    renderCatalog();
  }
  function addItem() {
    if (state.busy) return;
    const key = el('item-choice').value, count = Number(el('item-quantity').value);
    if (!key || !Number.isInteger(count) || count < 1 || count > 100 || additionCount() + count > 100) {
      el('item-quantity').setAttribute('aria-invalid', 'true'); status('item-status', 'Use whole numbers from 1 to 100. Add 100 or fewer in total.', 'error', '1~100 사이의 정수를 입력하세요. 총 100개까지 추가할 수 있습니다.'); el('item-quantity').focus(); return;
    }
    const next = new Map(state.additions); next.set(key, (next.get(key) || 0) + count);
    try { window.TwInventory.plan(state.model, next); }
    catch (err) { reportError('item-status', err); return; }
    remember(); el('item-quantity').removeAttribute('aria-invalid'); state.additions = next; clearDownload(); status('export-status', '');
    status('item-status', ''); renderInventory(); renderPending();
  }
  async function loadLanguage(files) {
    if (state.busy || !files.length) return;
    setBusy(true);
    try {
      const next = new Map(state.labels);
      for (const file of files) {
        await progress('translations', 0);
        for (const [key, value] of await Labels.readFile(file)) next.set(key, value);
      }
      state.labels = next;
      status('language-status', 'Translations loaded.', 'ok', '번역을 불러왔습니다.');
      refresh();
    } catch (err) { reportError('language-status', err); }
    finally { setBusy(false); }
  }
  async function buildAndDownload() {
    if (state.busy || !hasChanges()) return;
    state.exporting = true; clearDownload();
    setBusy(true); status('export-status', ''); el('build').textContent = t('Preparing…', '준비 중…');
    try {
      await progress('Preparing your edited copy…', 0);
      // Let the browser paint the busy state before the first CPU-heavy phase.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (const [ch, key] of state.edits) {
        if (!state.model.playerCharacters.includes(ch) || !options(ch).some(o => o.key === key)) throw new Error('A selected change is not valid for your faction.');
      }
      el('build').textContent = t('Saving…', '저장 중…');
      const out = typeof Worker !== 'undefined' ? await runJob('export', {bytes:state.model.root.buf, edits:[...state.edits].map(([ch,key]) => [ch.id,key]), additions:[...state.additions]}) : await (async () => { const bytes = await Save.build(state.model,state.edits,progress,state.additions); const problems = await Save.verify(bytes,state.model,state.edits,progress,state.additions); if (problems.length) throw new Error(problems.join('; ')); return bytes; })();
      const name = state.fileName.replace(/\.save$/i, '') + '_edited.save';
      await progress('Preparing download…', 1);
      const url = state.downloadUrl = URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' }));
      const a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      const retry = el('download-again'); retry.href = url; retry.download = name; retry.hidden = false;
      el('restore').hidden = false;
      status('export-status', 'Download requested · ' + name, 'ok', '다운로드 요청 완료 · ' + name);
    } catch (err) { reportError('export-status', err); }
    finally {
      state.exporting = false; el('export-progress').hidden = true;
      el('build').textContent = t('Verify & download copy', '검증 후 사본 다운로드'); setBusy(false);
    }
  }
  window.addEventListener('beforeunload', event => {
    if (hasChanges() || state.busy) { event.preventDefault(); event.returnValue = ''; }
  });
  el('file').addEventListener('change', e => {
    const file = e.target.files[0];
    e.target.value = ''; // Allow retrying the same file after cancellation or a failed read.
    openFile(file);
  });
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
  el('build').addEventListener('click', buildAndDownload);
  el('reset').addEventListener('click', () => { if (state.busy || !hasChanges()) return; remember(); state.edits.clear(); state.additions.clear(); clearDownload(); status('export-status', ''); status('item-status', ''); renderTable(); renderInventory(); renderPending(); });
  el('download-name-diagnostics').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([el('name-diagnostics').textContent], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'wh3-name-diagnostics.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  applyLanguage();
})();
