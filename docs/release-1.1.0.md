# Release 1.1.0 — audit remediation

The working 9.0.5/9.0.6 write paths and vanilla faction eligibility rules remain enabled. This release addresses the audit's user recovery, responsiveness, parser-boundary and release-automation findings without changing the binary write algorithms or database pools.

Before: parsing/writing blocked the main thread; edits only had reset/removal; no exportable log or searchable add-item list. After: disposable workers handle parsing and verified export, Cancel terminates a job before any download, 100-step undo/redo includes inventory and Clear, and pending changes can be reviewed/exported. Worker exports re-read the original and repeat ownership/eligibility checks and full binary verification. Browsers without Workers retain the existing processing path.

String tables now validate declared lengths/counts before decoding; parsing has a 16-million-node cap as well as existing input/expanded-size/depth limits. Controls and unresolved-name links have improved contrast; unresolved keys are visible. Restore instructions include the Windows directory and cloud warning. The footer includes SEGA.

Validation on 2026-12-11: all 12 npm test suites pass, including 128 seeded binary-diff properties, two synthetic golden fixtures, 2,442 malformed-input mutations/truncations, eligibility rejection tests, automatic names/catalog failures, worker cancellation, 20 mixed undo/redo actions, JSON logs, combined export/reload and mobile reflow. npm audit reports zero known vulnerabilities. CI now runs these checks. Repository administrators still need to make the CI check mandatory for merge protection.

Not certified: real 9.0.6/in-game three-turn compatibility; multiplayer/campaign/mod corpus; target-laptop large-file timing/memory; full browser and screen-reader matrices. No large-save speedup is claimed. The earlier affected private save is unavailable, so its name-reading issue cannot be certified fixed. Github Pages does not allow the missing HTTP security headers to be configured in these static files; changing hosting needs separate implementation. A strict tested-build-only restriction was not imposed, to preserve the user's explicitly requested 9.0.6 write functionality. This is not a claim that every audit standard now passes.

Rollback: redeploy commit 611bfaa9eee54baeb35cf53a8394dfdd96bfcc46. No live rollback drill was performed.
