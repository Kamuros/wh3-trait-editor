# Patch 9.0.6 review — 2026-12-09

Later update: [2026-12-11 full-pool comparison](planner-comparison-2026-12-11.md) supersedes the donor/string-presence restriction described in this historical report. Faction and version checks remain enforced.


**Current status:** 9.0.6 writing is now enabled; see [write support](#906-write-support). The 9.0.6 extract subsequently became available and is now installed. See [verified database update](#verified-906-database-installed). Earlier sections below record the investigation before that release; their missing-database and temporary-exclusion statements are superseded.

## Inputs and limits

Reviewed Total War: WARHAMMER III 9.0.6 notes supplied by the user and the matching [official Steam announcement](https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/1851095567590825), published December 8, 2026. Source: `Kamuros/wh3-trait-editor`, plain HTML/CSS/JavaScript, no build step, GitHub Pages from `main`.

Missing: a freshly saved 9.0.6 file, its exact build string, current mod list and load order, matching 9.0.6 database/localisation extract, and an in-game round trip. The earlier private saves cannot be retrieved in this workspace; previous real-save measurements are historical evidence, not a fresh test. There is no official binary format specification in these notes. The existing parser's supported record layout was inferred from earlier samples; unchanged 9.0.6 layout is **not confirmed**.

The [pinned English/game-data source](https://github.com/Shazbot/WH3-Dump/tree/773b6d85b429c2b4b48e235ec8c3d33b273af5cf) and its current main commit were still labelled **9.0.5 hotfix** when checked. It has not been relabelled as 9.0.6.

## Patch impact

All game changes below are **confirmed by the official announcement**. Editor implications are analysis, not claims about an undocumented binary layout.

| Patch change | Website implication / action |
| --- | --- |
| Nagash heroes lose access to the Tomb King Wise trait | Before enabling 9.0.6 edits, validate exact faction/subtype eligibility against updated data. The existing same-subtype donor pool can contain old or foreign-faction entries; observing a trait is not proof it remains valid. Do not blacklist every label named Wise: multiple distinct keys exist. |
| Tomb Heralds receive the correct Weapon Master version | Validate the exact allowed variant. Both `wh2_main_skill_innate_all_weapon_master` and `wh2_main_skill_innate_all_weapon_master_melee_only` have the same English label in the old catalog. Patch prose alone cannot identify the intended mapping. |
| Morikhane, The Black Armour changes from weapon slot to armour slot | The website's existing catalog already classifies `wh3_dlc29_anc_armour_morikhane_the_black_armour` as armour and excludes it from additions. No website slot rewrite is needed; the game controls equipment slots. Recheck updated source data when available. |
| Scavenger loses a redundant magic-item-drop bonus; Drowned Sailor and Flail of a Thousand Coughs effects fixed | The editor displays names/categories, not effect values or battle calculations. No effect formula needs updating here. |
| Lexicon of Unlearning no longer deletes background traits | Keep characters with missing innate traits visible and read-only. Do not fabricate a replacement for a previously deleted trait. The notes do not establish whether existing affected saves are repaired. |
| Various localised strings updated | Refresh bundled labels from a verified 9.0.6 source when available. Current English mappings remain an explicitly labelled 9.0.5 fallback. |
| Confederation, immortality, named-character, battle, UI and achievement fixes | No documented change to the save ownership join or name layout. Continue excluding unique characters from trait editing. Do not change parsing offsets based on patch wording alone. |

Trait donors are collected by subtype at [js/savefile.js:167](../js/savefile.js#L167); the export guard checks the same observed pool at [js/savefile.js:245](../js/savefile.js#L245). Inventory additions independently require the known 9.0.5 build at [js/inventory.js:25](../js/inventory.js#L25). Updated pool rules, exact build identification, byte verification and in-game validation remain prerequisites for adding 9.0.6 editing support.

## Findings and changes

**High — missing catalog could remove legendary-type protection.** Trigger: the `game-data.js` request fails while the remaining application scripts load. Previously the known protected-type set could become empty and regular classification checks were skipped, leaving unique characters without save-provided unique markers exposed to edits. Evidence: catalog-derived classification at [js/savefile.js:70](../js/savefile.js#L70) and export protection at [js/savefile.js:248](../js/savefile.js#L248). An unintended unique-trait change could look valid to the user; save corruption was not demonstrated. The model now blocks all edits when the bundled eligibility catalog is absent ([js/savefile.js:85](../js/savefile.js#L85)). Browser and model tests simulate failure and confirm editing is refused. No dependency was added.

**High risk if 9.0.6 were enabled using old eligibility.** Wise and Weapon Master changes mean a structurally valid edit could assign a trait the updated game should not offer. This is a compatibility risk, not a demonstrated bypass: the previous version guard already rejected 9.0.6 edits. The guard remains in place with a specific explanation and explicit old-data warning ([js/savefile.js:89](../js/savefile.js#L89)). A 9.0.5 save also gets a migration notice if the user now plays 9.0.6. No unknown build is silently enabled.

**Medium — misleading name fallback and catalog failure handling.** Previously the page asserted that English names were ready regardless of load success, all unresolved names were attributed to translations, and inventory category access could throw when the catalog was absent. The header now checks actual catalog availability, opening a save retries a failed script load once, and inventory display tolerates unavailable labels ([js/app.js:15](../js/app.js#L15), [js/app.js:194](../js/app.js#L194)). Name reports distinguish absent readable fields from missing translations ([js/localisation.js:120](../js/localisation.js#L120), [js/app.js:161](../js/app.js#L161)). The retry only requests the site's own static catalog; it never transmits save contents.

**Reported all-character name failure remains unresolved for the user's current save.** On the deployed site before these changes, the full 12,101-label catalog loaded and the two name keys `names_name_2051207878` / `names_name_817148109` resolved to “Roderika Barrichmere.” The new synthetic save tests also exercise the parser-to-display path with these keys and transferred faction ownership. This does not reproduce or explain the user's particular save. A fresh affected save, or the new diagnostic report as a first step, is needed to distinguish record parsing from new/modded names. No speculative parser offsets or guessed character names were introduced. The structured extraction remains at [js/esf.js:328](../js/esf.js#L328).

## Before / after validation

| Scenario | Before | After |
| --- | --- | --- |
| Known English name references | Resolve when catalog loads | Same names; actual load status displayed |
| Catalog request fails once | Misleading ready status; unresolved names | One automatic retry on opening a save restores names |
| Catalog remains unavailable | Eligibility protection incomplete; inventory render could throw | Explicit read-only state; inventory still displays; no uncaught browser error in regression |
| Record has no readable name fields | Suggested importing language data | Explicit record-reading diagnosis; translation link hidden when it cannot help |
| Unknown name key | Generic language-data message | Missing-key diagnosis with bounded downloadable examples |
| 9.0.6 save | Generic unsupported-build warning | Still read-only, with patch-specific reasons and data-version warning |
| Asset caching | Previous release query tags | New release query tags on first reload |

Passed all six existing Node suites plus `tests/name-status.cjs` and `tests/browser-names.cjs`. These include 128 seeded binary-diff cases, two synthetic golden fixtures, no-edit byte identity, edited-field verification, compressed round trips, inventory insertion verification, and u64/float32/BOM/newline/trailing-byte preservation. The new browser suite covers healthy, transient-failure, permanent-failure, missing-record, unknown-key and 9.0.6 cases; diagnostic download; disabled editing; 320px page reflow; no browser storage or external requests. It is not a complete WCAG audit or an in-game test.

No save writer, compression algorithm, data format or dependency changed. No speed improvement is claimed. Catalog counts are cached per catalog object; healthy loads make no extra catalog request. A failed load retries once with a ten-second timeout. Real-save performance was not remeasured in this workspace. The existing file/memory limits remain unchanged.

## Database/schema follow-up — pool exclusions

Reviewed [RPFM WH3 schema at ddf1dfa](https://github.com/Frodo45127/rpfm-schemas/blob/ddf1dfa043be55aaafecfe7425bf9d0952c531a6/schema_wh3.ron) and these tables in the pinned [9.0.5 dump](https://github.com/Shazbot/WH3-Dump/tree/773b6d85b429c2b4b48e235ec8c3d33b273af5cf/db):

- `character_skill_node_sets_tables`: selects sets by agent subtype, agent type, faction, subculture and campaign.
- `character_skill_node_set_items_tables`: links sets to nodes, with `mod_disabled`.
- `character_skill_nodes_tables`: links nodes to skills and adds campaign/faction/subculture restrictions. RPFM documents zero `points_on_creation` as required for background skills to count as innate traits.
- `character_skills_tables`: identifies background skills, sex restrictions, weighting and influence cost.
- `character_skill_level_details_tables`: rank and faction/campaign/subculture details.

**Confirmed old database relationships:** subtype `wh3_dlc29_tmb_tomb_herald` has separate sets `wh3_dlc29_skill_node_set_nag_tomb_herald` (Nagash subculture, engineer) and `wh3_dlc29_skill_node_set_tmb_tomb_herald` (Tomb Kings subculture, dignitary). Both old sets contain node `wh2_dlc09_skill_node_set_tmb_tomb_herald_innate_11`, pointing to `wh2_dlc09_skill_innate_tmb_wise`; both also contain the non-melee-only Weapon Master node. These facts demonstrate why subtype alone cannot establish eligibility. A schema describes columns and relationships; it is not the updated game database.

**Implemented conservative 9.0.6 pool update:** `patchAllowsTrait` in `js/savefile.js` filters destination-character choices using the current owning faction's catalog subculture. It excludes the exact Tomb King Wise key for Nagash heroes, not lords or other factions. For Tomb Heralds it excludes both Weapon Master variants pending verified replacement data. The filter is shared by UI options and export validation. Existing traits remain displayed and are never automatically rewritten. Rules apply only to 9.0.6; historical 9.0.5 eligibility is unchanged. Mod-defined factions absent from the vanilla catalog cannot be classified by this rule; the global 9.0.6 read-only guard remains essential.

The Wise exclusion is **confirmed by patch notes**, scoped using **confirmed 9.0.5 database keys**. It is not presented as an observed 9.0.6 table diff. Excluding both Weapon Master variants is an intentional temporary restriction, not a claim that the game removed both. No unverified replacement key is inserted.

Tests cover Nagash heroes, Tomb Kings ownership, lords, older saves and both Weapon Master variants. Name/browser, inventory and binary-diff suites pass. To finish the database update, obtain the current 9.0.6 versions of the five tables above (RPFM TSV exports, including any mod overrides), plus a fresh 9.0.6 save for layout/build validation. Compare set membership, restrictions and node-to-skill links before enabling editing. No full 9.0.6 database or mod compatibility is claimed.

## Verified 9.0.6 database installed

Source: [WH3-Dump ca81f8b — 9.0.6 hotfix](https://github.com/Shazbot/WH3-Dump/tree/ca81f8b34baa6d0ae277197497ec29162ac58b41), compared against `773b6d85` (9.0.5). Both source revisions were fetched and compared by table/row/column. The following are **confirmed database changes**, replacing the earlier inferences:

| Table | Confirmed change | Editor result |
| --- | --- | --- |
| `character_skill_nodes_tables` | The Wise nodes for Tomb Prince, Necrotect, Tomb Herald and Liche Priest (Undeath) gain `subculture = wh2_dlc09_sc_tmb_tomb_kings` | Destination subculture is checked; these Wise choices cannot leak into Nagash's pool |
| `character_skill_node_set_items_tables` | Both `wh3_dlc29_skill_node_set_nag_tomb_herald` and `wh3_dlc29_skill_node_set_tmb_tomb_herald` replace `wh2_main_skill_innate_all_weapon_master` with `wh2_main_skill_innate_all_weapon_master_melee_only` | The correct variant passes the database filter; the former blanket exclusion is removed |
| `ancillaries_tables` | `wh2_dlc09_anc_talisman_collar_of_shakkara` changes faction set from `all` to `anc_set_exclusive_tomb_kings` | This item was already excluded from our conservative add list by other restrictions; it remains excluded |
| `ancillaries_tables` | `wh3_main_anc_nagash_endgame_reward` changes category from weapon to armour | Updated inventory category. This is distinct from `wh3_dlc29_anc_armour_morikhane_the_black_armour`, which was already armour |

The generated catalog contains 12,101 labels, 2,874 item definitions, 356 protected subtypes, and new background-skill rules for 376 subtypes. All selected English labels are identical across these extracts: updating the database alone cannot explain or fix the reported missing character names. The catalog grows from about 1.04 MB to 1.46 MB because the new rules are bundled locally. No external lookup or runtime dependency is added.

Generated addability facts, faction sets, faction/culture mappings, and regular/protected subtype classifications are unchanged between these two source revisions. Therefore the supported 9.0.5 build can retain its existing add-item list. Category display uses current data. The 9.0.6 rules constrain same-subtype donor options; they do not add arbitrary strings to saves. Missing donor/string-table entries can still prevent the corrected Weapon Master variant from appearing.

Code: generator `tools/build-game-data.py`, destination-rule enforcement `patchAllowsTrait` in `js/savefile.js`, version-gated item lists in `js/inventory.js`. UI/export use the same options function. Unknown factions fail closed; unverified campaign/sex-specific options are omitted. This is not a full mod-aware recruitment simulator.

Validation: `tests/name-status.cjs` checks Nagash vs Tomb Kings, the exact Weapon Master replacement, preserved 9.0.5 behavior, unknown factions, automatic names and blocked 9.0.6 writes. All existing parser, localisation, round-trip, inventory and browser-name regression suites pass. No-edit identity and full edited-byte verification remain covered. No new real 9.0.6 save was supplied: **database support is updated, but 9.0.6 save writing remains disabled** pending format/build and in-game validation.

## 9.0.6 write support

Enabled at the user's explicit request for 9.0.6 headers with numeric build identifiers. The UI warns that these builds have not been tested in game; no real 9.0.6 sample is claimed. This supersedes earlier read-only status in this investigation log. Other patches, malformed/missing build identifiers, mismatched container versions, missing database rules and incomplete parsing still block edits.

Regression coverage includes synthetic 9.0.6 trait replacement, raw and compressed combined trait/inventory writes, re-reading and full binary verification, no-edit identity (including after an edit), and browser download feedback. Existing unknown-version tests now use 9.0.7. The Node tests exposed `Buffer.slice()` sharing memory where a typed-array copy was intended; build and verification now explicitly copy bytes with `new Uint8Array(...)`, keeping original buffers unchanged in both Node and browsers.

The trait dropdown now permits replacing an obsolete current trait even if only one eligible alternative exists. Keeping the current value is a no-op, not permission to assign it elsewhere. Database restrictions, legendary/unique protection, string-table availability, inventory counts/IDs, decompression limits and mandatory byte verification remain enforced. Structural and synthetic validation does not establish in-game compatibility.
