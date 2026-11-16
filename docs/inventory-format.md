# Inventory format and verification

## Inputs and remaining limits

Game: Total War: WARHAMMER III, `v9.0.5 Build 51143.4399233`. Two supplied saves report this build and are modded. The larger sample is 13,703,155 bytes with a 97,497,824-byte decompressed campaign. Source/build: this repository, static JavaScript/HTML/CSS, GitHub Pages, no build-time or runtime dependency added for inventory editing. The [pinned 9.0.5 database extract](game-data.md) supplies English names, unique-character classification and conservative drop eligibility.

Still missing: the full mod/DLC list and mod databases; an in-game load/re-save test of the new inventory output. Structural compatibility and byte checks do not establish game acceptance or correct gameplay effects. Unknown game builds remain read-only. Private saves and extracted binaries are not committed.

## Observed layout

**Confirmed from both supplied saves:** the faction owns an `ANCILLARY_POOL` containing a record array named `ANCILLARIES`. Each array element contains one `ANCILLARY`. Equipped items appear under `CHARACTER_DETAILS/ANCILLARY_MANAGER`. The player faction is identified using the existing local-player metadata and live character ownership links.

An observed `ANCILLARY` has five direct children:

| Ordinal | Stored value | Interpretation |
| --- | --- | --- |
| 0 | Unsigned integer | Unique item instance ID, inferred from uniqueness across all item records |
| 1 | ASCII string-table reference | Ancillary database key, confirmed against the DB |
| 2 | `DATE` record | Item date; the exact gameplay semantics are inferred |
| 3 | Unsigned integer | Attachment reference; unassigned inventory templates contain zero, nonzero banner references are preserved |
| 4 | Unsigned integer | Acquisition-turn-like value, inferred; new copies use the current campaign turn |

The counter at `CAMPAIGN_MODEL/CAMPAIGN_COMMAND_QUEUE_INDEX_TABLES`, ordinal 26, equals max observed item ID + 1 in both saves: 55 after ID 54, and 4530 after ID 4529. These values are **confirmed observations**; its role as the game's next item-ID counter is **inferred** from those relationships. New IDs start at this counter and advance it by the exact quantity added. Duplicated, missing or out-of-range IDs disable additions. The original counter is never decreased or reconstructed from a smaller surviving-item maximum.

New items use the existing ANCILLARY record prefix/version, their requested database key, a copy of the current campaign `DATE`, zero attachment, and the current campaign turn. The existing inventory array's length convention is retained. Existing item records are copied verbatim. Additions require one identifiable faction pool, one counter, one campaign date, a supported five-child item layout and an unambiguous ABCB string table. Unknown layouts disable inventory writing while leaving readable data available.

## Byte preservation

Trait-only changes keep the prior fixed-width patch behavior. Inventory additions necessarily change record lengths and can introduce new strings:

1. Append new `ANCILLARIES` entries; increment its count and enclosing lengths.
2. Advance the item-ID counter, including its encoded width when necessary.
3. Append missing ASCII keys with unused IDs; update only the table count and new entries. Preserve existing IDs, UTF-16 data, padding and trailing bytes.
4. Update the enclosing footer offset, compressed stream and its declared uncompressed size.

Code evidence: [js/inventory.js:30](../js/inventory.js#L30) checks inventory structure and IDs; [js/inventory.js:53](../js/inventory.js#L53) validates the pool and constructs additions; [js/inventory.js:83](../js/inventory.js#L83) appends new strings; [js/esf.js:221](../js/esf.js#L221) tracks enclosing lengths; [js/savefile.js:250](../js/savefile.js#L250) re-reads and byte-compares the result. Verification re-reads the entire output, validates new IDs, keys, quantities, pool ownership and counter value, then compares every container byte against the original plus these explicit edits. Unchanged equipment and other factions' data must match. A mismatch prevents download. A no-edit export must remain byte-identical.

## Before and after on the larger supplied save

| Behavior | Previous release | This release |
| --- | --- | --- |
| Names without an imported language file | 50 unresolved active names | All 50 resolved from bundled English data |
| Active trait rows | 50, including nine unique/legendary characters | 41 regular characters; unique/legendary edits rejected |
| Inventory | Not shown | 143 unequipped and 77 equipped items |
| Addable types for this faction | None | 126 conservative faction/universal random-drop types |
| Inventory additions | Unsupported | Queued additions, quantity validation, per-item removal, verified export |

The actual-save combined test adds five copies across four item keys (one key absent from the original string table) and changes one regular Lahmian vampire's trait. The output re-parses successfully, the pool grows from 143 to 148, new IDs are 4530–4534 and the counter becomes 4535. Existing inventory/equipment records remain unchanged. Full byte verification passes. The output is 15,736,507 bytes; recompression can increase file size. These outputs are private test artifacts, not in-game-validated saves.

## Tests and performance

Run the five existing Node suites plus `node tests/inventory.cjs`. New tests cover:

- Automatic English and translation overrides; legendary and unclassified-character edit refusal.
- Both array-length conventions, array count crossing 127, and item IDs crossing 255, 65,535 and 16,777,215, plus the u32 limit.
- New string keys, combined trait/item edits, compressed uncompressed-size updates, untouched foreign pools, opaque u64/float data, BOM/newlines/trailing bytes.
- Invalid/fractional/string quantities, more than 100 additions, wrong-faction items, legendary items, mounts, invalid IDs and unknown versions.
- Rejection of an unrelated byte mutation after insertion.

Optional browser test, requiring Playwright and Chromium only in the test environment:

```sh
TEST_SAVE=/path/to/private/sample.save node tests/browser-editor.cjs
```

The browser check validates automatic names, hidden legendary rows, inventory queue/removal, integer errors, optional translation/XSS handling, 320 CSS-pixel reflow, keyboard focus, visible export progress, download and reload. Saves remain local; no browser storage or external requests occurred. The local static server serves application files only.

The final headless Chromium run on the larger sample loaded in 5.977 seconds and exported four queued items with verification in 13.552 seconds. These are single-run observations, not a speedup claim or hard guarantee. The extra catalog is about 1.04 MB. File limits remain 64 MiB input / 256 MiB expanded / eight containers, with a new limit of 100 additions per export. Main-thread pauses remain possible; the earlier [performance report](before-after.md) describes the codec's limitations.
