# Roster and label follow-up

Historical report for commit 40c2934. The [next release](inventory-format.md) adds automatic English names, excludes legendary characters and supports inventory additions.

## Inputs and missing evidence

- Game: Total War: WARHAMMER III. The second supplied save reports `v9.0.5 Build 51143.4399233 (modded)`. It is 13,703,155 bytes; its expanded campaign is 97,497,824 bytes.
- Source: this repository; plain browser HTML/CSS/JavaScript, no build step, GitHub Pages hosting.
- Samples: two private, modded saves on the same reported build. Earlier format observations and references are in [save-format.md](save-format.md). Neither save nor extracted binaries are published.
- Missing: actual game/mod language files, full mod and DLC list, an in-game identification of any additional missing Lahmian vampire, and confirmation that edited copies load and behave correctly in game. Other game builds remain read-only.

## Before and after

Baseline: [`dd4c21e`](https://github.com/Kamuros/wh3-trait-editor/tree/dd4c21eab4676bdb0e502ddb5296cdb087b26103).

| Check on the second save | Before | After |
| --- | --- | --- |
| Active player lords/heroes displayed | 49 | 50; one without a recognised innate trait is read-only |
| Additional reserve/inactive records | 73 | 79, including six without recognised innate traits |
| Active player Lahmian vampires | 2 | 2, both included; ownership rules retained |
| Searching “Lahmian” with reserves hidden | 2 rows, no matching hidden-record count | 2 rows plus notice of 3 matching reserve/inactive records; checkbox reveals all 5 |
| `wh3_main_skill_innate_nag_herald` | Herald | Endless Herald; imported translation takes priority |
| Other unlocalised trait labels | Looked like definitive names | Explicitly marked approximate in rows and choices |
| Character names without language data | Name unavailable | Still unavailable; count, explanation and direct import link show what is missing |
| Search | Display labels | Display labels, character IDs and internal subtype/trait keys |

## Findings and evidence

**High — guessed trait labels could mislead selection.** The baseline derives text by splitting an internal key and title-casing the suffix ([baseline js/localisation.js:92](https://github.com/Kamuros/wh3-trait-editor/blob/dd4c21eab4676bdb0e502ddb5296cdb087b26103/js/localisation.js#L92)). This turns the reported key into “Herald”, not the user's reported in-game “Endless Herald”. A user could choose a trait believing the fallback was its actual name. The fix is scoped to that exact key, preserves imported translations, and marks all other unverified fallback labels approximate ([js/localisation.js:92](../js/localisation.js#L92), [js/app.js:111](../js/app.js#L111)). Regression tests cover the exact correction, imported-language precedence, and distinct “Accursed Herald” / “Herald of Undeath” keys. The English correction is user-confirmed, not independently checked against a supplied game language pack.

**Medium — characters without recognised innate keys disappeared.** The baseline returns early from `finishCharacter()` when it has collected no matching key ([baseline js/esf.js:220](https://github.com/Kamuros/wh3-trait-editor/blob/dd4c21eab4676bdb0e502ddb5296cdb087b26103/js/esf.js#L220)). In this save that omits one live Liche High Priest of Undeath, plus six additional faction-associated reserve records. The scanner now retains them ([js/esf.js:218](../js/esf.js#L218)); the UI explains that no single recognised innate trait can be replaced ([js/app.js:114](../js/app.js#L114)). They receive no editable trait offsets or choices. Synthetic tests assert both visibility and rejection of an attempted edit. No traits are invented or inserted.

**Names — missing language data confirmed, no name-decoding failure reproduced.** Every one of the 50 active player's character-name records has localisation keys and empty explicit display text. This is confirmed by reading `CHARACTER_NAME_ELEMENT/CAMPAIGN_LOCALISATION` in the supplied file. The names require matching language entries; their actual spelling cannot be inferred from the IDs. Existing extraction and resolution remain in place. Coverage now counts unresolved or partially resolved names, including after an import ([js/localisation.js:114](../js/localisation.js#L114), [js/app.js:133](../js/app.js#L133)). Import success alone is not reported as successful name resolution. A browser test imports deliberately artificial test names to validate the complete pipeline; that does not establish the actual characters' names.

**Lahmian ownership — missing player vampires not reproduced in this file.** The save contains four active records of subtype `wh3_dlc29_vmp_lahmian_vampire`. Two link to the player's Host of Nagash roster; both appear before and after this patch. The other two link to Neferata's roster. This is confirmed from the matching `CHARACTER`/`CHARACTER_DETAILS` IDs and containing `FACTION`, not inferred from the character's original faction fields. The two player records have different origin-related field values, consistent with the reported transfers; the precise meaning of those historical fields remains inferred. No ownership rule was loosened. Synthetic transfer tests additionally ensure that the current roster wins over origin, in either direction. There are also three faction-associated Lahmian details records with character ID zero and no live roster link. They appear when reserve/inactive records are included. Their precise in-game status (for example, wounded versus unrecruited) is not established by this investigation. Search now reports the number of matching records hidden by this filter. An in-game name or ID of an allegedly missing hero is still needed to investigate a different case.

## Validation and limits

- All five Node regression suites pass, including 128 seeded binary-diff cases and two synthetic golden fixtures.
- The second actual save parses without unknown, malformed or partially skipped records. Subtype detection still selects field 13 after retaining records without innate keys.
- No-edit export is byte-identical to the original 13,703,155 bytes.
- A test substitution on one player Lahmian vampire changes only four actual byte values within its two existing four-byte trait-reference fields in the decompressed campaign. Full export read-back verification passes. Recompression changes the compressed stream and enclosing lengths, as expected; raw whole-file differences are not confined to those fields.
- The edited test output is 15,736,451 bytes. Browser and Node output are byte-identical for the same substitution. These are local test artifacts, not published downloads or changes to the user's original save.
- Baseline and updated exporters also produce byte-identical output for that same trait change. The roster/label changes do not change the serialization of an existing editable character.
- Headless Chromium checks on the actual save pass: 50 default rows; two active and five total faction-associated Lahmian records; missing-trait read-only row; exact Herald label; language coverage updating from 50 unresolved to 49 after a synthetic name import; imported labels overriding the English correction; preserved pending edits; export progress and retry link; keyboard focus on the language picker; 320 CSS-pixel page reflow; hostile translation text rendered as text; no browser storage or external requests. No page errors occurred. Table contents still use the existing horizontally scrollable region on narrow screens.

The final single-run browser comparison loaded the baseline in 5.029 seconds and the updated page in 4.605 seconds, including file reading, decompression, scanning and rendering (headless system Chromium, 1280×900, same machine and file). Verified edited download took 11.135 seconds on the updated page. These are sample-specific timings, not evidence of a sustained speedup or a responsiveness guarantee; large files still have main-thread work. This patch's demonstrated improvement is roster completeness and clearer labels, with unchanged bytes for the same edit. Existing size limits and the [previous performance results](before-after.md) remain applicable.

No actual name spellings or full language-pack compatibility were validated without the matching game/mod language files. In-game loading and trait effects remain unverified.
