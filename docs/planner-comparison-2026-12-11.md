# Planner comparison and full trait pools — 2026-12-11

Compared [Total Warhammer Planner's vanilla-3 lists](https://totalwarhammerplanner.com/) (labelled December 8, 2026 / 9.0.6) with the pinned [9.0.6 game database](https://github.com/Shazbot/WH3-Dump/tree/ca81f8b34baa6d0ae277197497ec29162ac58b41). The user's example is the [Undead Legions Tomb King](https://totalwarhammerplanner.com/planner/vanilla3/nag_undead_legions/wh2_dlc09_skill_node_set_tmb_tomb_king). No planner descriptions, artwork or runtime dependency were added to the editor.

## Complete list comparison

Fetched all **356 regular-character planner entries with known database set/subtype mappings**, covering **25 faction groups**, with zero failed requests. Legendary/unique characters remain outside editable scope. Checked each tree's default `backgroundSkills` list against the corresponding node-set memberships, skills and nodes in the pinned database. Alternative faction-node variants and destination restrictions are governed by the database; a planner's generic view does not establish eligibility for a particular player faction.

| Result | Entries across the 356 lists |
| --- | ---: |
| Database-eligible background entries present in Planner | 5,410 |
| Fixed/non-background or nonzero-starting-point entries excluded | 553 |
| Zero-weight entries excluded | 28 |
| Sex-restricted entries omitted because the editor cannot verify sex eligibility | 12 |
| Total displayed background entries checked | 6,003 |
| Expected database-eligible entries missing from Planner | 0 |

Counts include repetitions across character types/factions; they are not unique trait counts. See the [machine-readable result and every checked node set](planner-comparison-2026-12-11.json). Generator rules still exclude unsupported campaign restrictions and require matching set/node faction and subculture constraints. The comparison does not certify mod overrides or dynamic script conditions.

## Confirmed causes of missing choices

1. The editor used an observed same-subtype donor pool, then filtered it through the database. A valid trait disappeared if no donor in the save had rolled it.
2. It required the key to already exist in the character's container string table, even when the database established validity.
3. Parsing relied on `_skill_innate_` in IDs. Legitimate background keys such as Empire Engineer and Liche High Priest traits use other naming patterns.

The editor now enumerates all matching database rules directly ([js/savefile.js:203](../js/savefile.js#L203)), using version-specific 9.0.5/9.0.6 tables and current ownership. Known background-skill IDs supplement name-pattern recognition ([js/esf.js:175](../js/esf.js#L175)). This also adds 47 previously omitted labels: the catalog now has 12,148 name/label entries. Unknown/mod-only IDs do not gain edit permission merely by matching a name pattern.

For Nagash Tomb Kings, **Herald of Dust**, **Flesh Crafter**, and **Herald-Haunted** are valid database choices and no longer require donors. **Scavenger** and **Master of Ceremony** remain restricted to Tomb Kings subculture, despite appearing in the planner's generic list. **The Endless Herald** has zero background weighting in the pinned database; it remains visible when already present but is excluded from the random-background replacement pool. Its appearance in Planner does not make it an unrestricted rollable option.

## Writing previously absent keys

For unambiguous ABCB string tables, missing trait keys are appended using a deterministic per-container plan ([js/savefile.js:216](../js/savefile.js#L216)). Existing item-key allocations are retained, new trait keys follow them, and repeated requests for a key share one string index. Trait records still change only their existing reference fields; no additional character traits or learned skills are inserted.

String counts and, where necessary, compressed-container size fields are updated. Verification reconstructs the expected changes and compares all other bytes, including decompressed child containers. No-edit exports stay byte-identical. ABCA retains existing-key-only support. Invalid or ambiguous layouts and exhausted indices are refused. This extends the structurally tested writer; it is not a new in-game validation claim.

## Mount removal

Mounts are filtered out of the owned-item table and displayed counts ([js/app.js:191](../js/app.js#L191)) and explicitly rejected by the add list ([js/inventory.js:25](../js/inventory.js#L25)). Recognition uses the catalog category and conventional `_anc_mount_` keys. Their original save records remain parsed for ID validation and preservation; opening/exporting does not delete mounts or unequip characters. Existing mount records are included in the browser test fixture, which confirms that only the ordinary item appears.

## Validation

All ten suites passed. New coverage checks **896 version/subtype/faction contexts** with empty donor pools and empty string tables; the three Nagash examples; nonstandard background IDs; mounts hidden but retained; raw/compressed missing-key exports; two characters sharing one new trait key; distinct new traits combined with a new inventory key; no-edit identity after export; and corruption rejection. The browser test chooses a trait absent from the input and completes a verified download. Existing foreign-faction, legendary, unknown-type, malformed-input and security tests remain in place.

No current private save or merged mod database was supplied. The complete pools refer to the supported, conservatively filtered vanilla background rules. Learned skills, fixed/scripted traits, unverified conditional choices, legendary/unique characters and mounts remain outside the editing scope.
