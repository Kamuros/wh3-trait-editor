# WH3 Trait Editor

A browser-based innate trait and inventory editor focused on your player faction in Total War: WARHAMMER III. Files are processed locally; no save or language file is uploaded.

**Parsing, faction selection, browser interaction and an edit/rebuild round trip have been checked with two real WH3 saves. In-game loading remains unverified. Keep backups and use copies.**

## Use the editor

Open `index.html` locally, or visit the repository’s GitHub Pages site:

https://kamuros.github.io/wh3-trait-editor/

1. Choose a `.save` file. The editor reads the local player faction from the save and shows its regular active heroes and lords. Legendary and unique characters are excluded from trait editing. Characters without a recognised innate trait remain visible and read-only.
2. Choose **English** or **한국어** in the header. The editor uses your browser language by default.
3. Choose new traits and/or queue inventory additions from the eligible faction drop list. Then **Verify & download copy**.
4. Load the edited copy in game and check the trait and its effects. Save and reload before relying on it.

Windows saves are normally under `%APPDATA%\The Creative Assembly\Warhammer3\save_games`.

The default view excludes other factions, internal colonel records, and reserve/inactive records. Use **Include reserves and inactive characters** to see additional records assigned to your faction. These may include recruitment candidates; their exact status is not inferred.

Trait choices use the full version-matched vanilla database, filtered by the destination character's subtype, agent type, faction and subculture. They no longer need a donor character or an existing string-table key in an ABCB save. Missing keys are appended and verified during export. Scripted/zero-weight, fixed and unverified campaign/sex-restricted choices remain excluded. Both the interface and export API restrict edits to your faction.

## 한국어

[한국어 편집기 열기](https://kamuros.github.io/wh3-trait-editor/?lang=ko) · [English](https://kamuros.github.io/wh3-trait-editor/?lang=en)

화면 상단에서 언어를 바꿔도 변경 사항과 실행 취소 기록은 유지됩니다. 특성 이름은 편집기에서 자체 번역한 것으로 게임 내 표현과 다를 수 있습니다. 캐릭터와 아이템 이름을 한국어로 표시하려면 저장 파일을 연 뒤 **게임 및 모드 번역 불러오기**에서 게임의 `data` 폴더에 있는 한국어 `local_*.pack`을 선택하세요.

Switching languages preserves edits and undo history. The site keeps the selected language in the page URL. Korean starting trait labels are editor translations. Character, subtype and item names default to English until you import matching game text.

## Actual in-game names

Saves store `names_name_...` references rather than displayed names. The editor now includes English name mappings and short labels from a pinned 9.0.6 game-data extract. Standard names resolve automatically; all 50 active names in the larger supplied sample resolve without selecting a language file. See [data sources and eligibility rules](docs/game-data.md).

For another language or mod names, expand **Import game or mod translations** and select your `local_*.pack` from `Steam/steamapps/common/Total War WARHAMMER III/data`, or exported localisation files. Imported entries override the built-in labels in either language. Custom names explicitly stored in the save take priority.

Supported inputs:

- Ordinary, unencrypted PFH5 language packs, including Zstandard-compressed `.loc` entries.
- Exported `.loc` language tables (version 1).
- RPFM localisation TSV exports with key and text in the first two columns.

You can select multiple files. Later imported entries override earlier ones, allowing mod translations. The importer reads pack indexes and language entries rather than loading unrelated pack contents. Language tables and the combined expanded language content of each pack are limited to 128 MiB. Zstandard windows are checked before allocation. Encrypted or extended pack headers are rejected with an explanation; export their localisation tables instead.

Load the base game language pack first, then relevant mod language files so mod entries take priority. The editor reports how many listed names still need matching data. A successful file import does not mean it contains every name.

Language data stays in memory for the current page session. Explicit custom-name text in the save is used directly. Missing translations retain clearly identified fallbacks. Internal keys are available on hover and in Technical details.

## Inventory

The inventory view lists unequipped copies and equipment held by your faction's characters, including legendary characters. Mounts are hidden and cannot be added; their existing records remain unchanged. Choose an eligible item and quantity, then **Add**. Remove an individual queued item or use **Clear** to undo selections before exporting.

The add list uses vanilla 9.0.6 random-drop flags (generated addability is unchanged from 9.0.5) and faction/culture restrictions, including universal drops. It excludes unique/legendary, quest-only, mount, restricted-ownership and unsupported items. Not every follower is a random drop, so this is intentionally a subset. Mods may change eligibility. New copies go into the unequipped inventory; existing equipment is untouched. Add at most 100 items per export.

Inventory additions update instance IDs, counts, lengths and, when needed, the string table. Every export is re-read and byte-verified before download. In-game loading of newly added items remains unverified. See [format evidence, tests and limits](docs/inventory-format.md).

## Compatibility and export feedback

Writing is enabled for `v9.0.5 Build 51143.4399233` and `v9.0.6 Build <numeric identifier>`. The 9.0.6 path is tested with synthetic raw/compressed saves, including combined trait and inventory exports; it has not been tested with a real 9.0.6 save or in game. The page states this limitation. Unknown patches, missing eligibility data and partially parsed saves remain read-only.

**9.0.6 database installed:** pinned to `ca81f8b34baa6d0ae277197497ec29162ac58b41`. Trait choices now apply database node-set and node restrictions: Tomb King Wise is restricted to Tomb Kings, and Tomb Heralds use the melee-only Weapon Master variant. The temporary blanket exclusion is removed. 9.0.6 writing is enabled with database eligibility, structural checks and mandatory export verification. See the [database diff and remaining validation](docs/patch-9.0.6.md#verified-906-database-installed).

If the game catalog fails to load, the editor shows an error and retries once when you open a save. Editing stays disabled if eligibility data is unavailable. If names remain unresolved, expand **Name diagnostics**: it distinguishes missing readable name fields from untranslated keys and offers a local JSON report. A translation file cannot fix an unread name record. Reports are not sent automatically.

Export shows progress beside the button and keeps a **Download again** link until you change selections. Success confirms the file was prepared and download requested, not that the browser saved it to disk. Close the game before copying an edited save, keep backups, and consider cloud-sync conflicts. Selections exist only in the current tab.

Limits: 64 MiB input, 256 MiB total expanded bytes, eight containers. Larger accepted files may take longer and use considerably more memory. See the [review, findings and performance targets](docs/review-2026-11-12.md) and the [measured before/after comparison](docs/before-after.md).

## Development and validation

Plain HTML, CSS and JavaScript; no build step or package installation is needed. For a local HTTP preview:

```sh
python -m http.server 8000
```

Then open `http://localhost:8000`. In VS Code, a local static preview extension also works.

Regression tests require Node.js 18 or newer:

```sh
node tests/esf-format.cjs
node tests/player-faction.cjs
node tests/localisation.cjs
node tests/roundtrip.cjs
node tests/compressed-roundtrip.cjs
node tests/inventory.cjs
node tests/name-status.cjs
node tests/eligibility-security.cjs
node tests/full-pools.cjs
```

With Playwright and Chromium already installed in a test environment, `node tests/browser-names.cjs` checks automatic English names, Korean search and translation overrides, catalog failure/retry, missing-name diagnostics and 9.0.6 verified trait download using synthetic saves. No browser dependency is shipped with the editor.

Tests use synthetic fixtures, including compressed/uncompressed language packs, Unicode, name translation, current faction ownership, transferred characters, reserves and malformed data. The supplied real saves were additionally checked locally. The larger sample passes a combined trait/inventory export with a new string key and full byte verification. See the [inventory investigation and before/after comparison](docs/inventory-format.md). No user save or imported language file is included in the repository; bundled English labels come from the documented public source.

See [observed save structure](docs/save-format.md) for format details and remaining limits. The original Python prototype remains in Git history.

## GitHub Pages

In **Settings → Pages**, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**. Future pushes to `main` update the site after deployment.

## License

MIT; see [LICENSE](LICENSE). The bundled Zstandard decoder has its own [MIT notice](js/vendor/fzstd-LICENSE.txt); see [third-party dependencies](THIRD_PARTY.md).

Unofficial fan tool, unaffiliated with Creative Assembly or Games Workshop.

The [2026-12-10 code, security and eligibility audit](docs/audit-2026-12-10.md) records fixed issues, source evidence and remaining limits.

See the [planner comparison and full trait-pool update](docs/planner-comparison-2026-12-11.md): 356 regular-character lists checked across 25 faction groups.
