# Changelog

## 1.2.0 — 2026-12-18

- Simplify the save picker, status messages and change review. Keep help and technical details collapsed.
- Add English and Korean interface switching, Korean starting trait labels and localized search. Imported game text takes priority.
- Show the trait selector and inventory counts without horizontal scrolling on phones.
- Test Korean browser defaults, translation overrides, mobile layout and undo history across language changes.

## 1.1.2 — 2026-12-11

- Fix campaigns incorrectly opening read-only with zero characters after exceeding the newly introduced 16-million-node cap. Parser work is now bounded by actual encoded data size and the existing expansion ceiling.
- Add a compressed campaign regression with over 16 million compact nodes, including no-edit byte identity and verified trait export through browser workers.
- Refresh both worker and page asset versions together; retain incomplete-parse, byte-size, depth, faction and export verification safeguards.

## 1.1.1 — 2026-12-11

- Fix narrow-screen overflow of save paths and form controls found by GitHub CI.

## 1.1.0 — 2026-12-11

- Run save parsing and verified exports in disposable background workers with cancellation.
- Add 100-step undo/redo, pending change review and JSON edit-log downloads.
- Add item search, explicit restore instructions, readable links/control borders and SEGA attribution.
- Validate string-table lengths before decoding and cap parser node work.
- Preserve existing 9.0.5/9.0.6 writing and faction eligibility rules; no in-game compatibility certification is claimed.
- Add regression CI. Hosting-only headers, a real-save corpus and manual game/browser/accessibility validation remain outstanding.

Earlier releases used calendar build identifiers; 2026.12.11 corresponds to commit 611bfaa.
