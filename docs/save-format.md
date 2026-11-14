# Observed WH3 save format

The original observations below come from the first supplied WH3 save. A [second-sample investigation](roster-and-labels.md) confirms the same layout and documents roster and label fixes. They establish structural compatibility with that sample, not all game versions or in-game acceptance. The save and derived binary files are not included in this repository.

## Container layout

The original file is 10,133,100 bytes. Its first four bytes are `CB AB 00 00`, the little-endian integer `0xABCB` (called CBAB by RPFM). Both the outer container and its decompressed campaign use this signature.

| Offset | Meaning in this sample |
| --- | --- |
| 0 | Four-byte signature |
| 4 | Unknown u32, zero |
| 8 | Creation timestamp u32 |
| 12 | String-table offset u32: 10,131,976 in the outer file |
| 16 | Root record begins |

The footer contains record names, UTF-16 strings and ASCII/UTF-8 key strings with explicit u32 indices. Record-name count and name lengths are u16. Value-string counts are u32. **Value-string lengths are u32 in ABCB, versus u16 in ABCA.** UTF-16 lengths count code units; key-string lengths count bytes. Both tables end exactly at the end of each observed container.

This width difference explains the original load failure. Accepting the new signature alone would still misread the tables.

Reference: [RPFM CBAB implementation](https://github.com/Frodo45127/rpfm/blob/576f3973422daad445c9fd28201552f5a002def1/rpfm_lib/src/files/esf/cbab.rs).

## Compression

The outer `CAMPAIGN_SAVE_GAME/COMPRESSED_DATA` record contains an 8,331,574-byte raw LZMA1 stream at offset 1,800,387. Its info record gives an uncompressed length of 82,514,992 bytes and properties `5d 00 00 04 00` (lc=3, lp=0, pb=2, dictionary=262,144 bytes).

Decompression produces a complete second ESF container, including its own header and tables. Its footer starts at 80,908,161. Python's standard-library LZMA decoder independently produced exactly the same bytes as the JavaScript decoder.

| Observation | Outer | Campaign |
| --- | ---: | ---: |
| Record names | 10 | 1,298 |
| Key strings | 27 | 29,664 |
| UTF-16 strings | 3 | 390 |
| Scanner record visits | 20 | 2,629,220 |
| Unknown / malformed / partially skipped records | 0 | 0 |

## Characters and traits

The original scanner found 16,134 records containing innate-like keys under:

`CAMPAIGN_SAVE_GAME/CAMPAIGN_ENV/CAMPAIGN_MODEL/WORLD/FAMILY_TREE/FAMILY_MEMBER/CHARACTER_DETAILS`

The scanner now also retains characters without recognised innate keys so they can be shown read-only. This is a family-tree collection, not a verified list of active heroes. There are 732 distinct innate-like keys in the campaign's string table.

Observed direct child field ordinals (zero-based node positions, not byte offsets):

- 12: agent type.
- 13: agent subtype; 422 distinct values in the captured records.
- 28: appearance/art-set key, not agent subtype.
- 3 and 29: faction-like keys; their precise meanings remain unverified.

The previous dependency heuristic selected field 28 because some subtypes occur with multiple agent types. Detection now prefers the observed adjacent subtype field when its position and key shape match. Other layouts still use the heuristic and can be overridden in the UI.

The UI now links these family-tree details to live `FACTION/CHARACTER_ARRAY/CHARACTER` records. In the observed layout, CHARACTER ordinal 3 references CHARACTER_DETAILS ordinal 22, while their character IDs (ordinals 1 and 4 respectively) also match. The containing FACTION supplies current ownership; a birthplace or previous-faction field is not used to override a live link. Details without a live link are considered reserve/inactive only when their character ID is zero, using details ordinal 3 for faction association. Nonzero unresolved links are excluded from the player list.

`CAMPAIGN_SETUP_LOCAL` ordinal 0 identifies the local player faction, with `SAVE_GAME_HEADER` ordinal 0 as fallback. Header ordinal 7 contains a display label. In the sample, the result is Host of Nagash, with two active characters containing innate traits (Nagash and a Tomb Herald), plus 70 reserve/inactive records. Internal `colonel` records are excluded.

Names are stored in `CHARACTER_NAME/CHARACTER_NAME_ELEMENT/CAMPAIGN_LOCALISATION`. Each element has a role (forename, family_name, etc.), a localisation key and sometimes explicit UTF-16 text. Resolve keys using the selected game language files; never infer a person's name from a numeric ID. The sample Tomb Herald name is a key-only reference, so its displayed name cannot be established from this save alone.

A sampled character has two references to the same innate key. The editor updates both existing u32 indices; it does not add strings or rewrite the campaign's other fields.

## Validation performed

- Both containers parsed with no reported malformed records, unknown types, or leftover table bytes.
- A no-change build returned byte-identical original bytes.
- One synthetic trait substitution on the real save rebuilt, decompressed and re-parsed successfully.
- The decompressed output differed only within the selected character's two four-byte references (four actual byte values changed).
- Character verification and scanner statistics matched expectations after editing.
- The resulting test output was 10,625,729 bytes; the custom encoder produces different compressed bytes and may increase size.
- Synthetic tests cover ABCA/ABCB string widths, Unicode, strings over 65,535 bytes, truncation, unsupported signatures, and subtype selection.

These checks do not establish whether the game accepts the output or recalculates trait effects. Browser checks are recorded in the README as they are completed; language-pack decoding uses synthetic fixtures because no real game language pack was supplied. Test an edited copy in game before relying on it.
