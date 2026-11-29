# Contact links, Drive recovery and dropdown production release — 29 November 2026

This release reconciles the actual November 24 production source (`21ba1ca`, including build `58e07609e082`) with the November 27 dropdown work on main (`811a3e7`). It retains the production task delivery, threaded correspondence, recipient controls, deadline handling and removal of automatic assignment mail. The earlier dropdown audit's source-reconciliation blocker is resolved by merge `3854a7a`.

## Behavior

- Business dropdowns use the shared, permission-checked option registry or the versioned workspace. Priority/status creation is available in task filters, task tables and forms, including the production task details and email task forms. Profession, project and contact creation retains parent drafts and waits for save acknowledgement. Creation of project/contact records retains distinct identities when names coincide.
- A confirmed missing Storage object (`NoSuchKey` / object-not-found or a missing photo HTTP 404) produces an explicit missing-photo note in automatically synced report HTML. Other photos, text and captions remain present, and original photo references remain intact. Authorization, network and provider failures continue to surface. Manual report export remains strict about missing photos. Missing originals have not been reconstructed.
- Contact normalization now retains an explicit company type even when it resembles the person's role. The source spreadsheet's `שם`, `תפקיד`, `סוג חברה` and additional fields remain represented independently.

## Original client list

Source: the user's Downloads copy of `רשימת אנשי קשר כללי.xlsx`; 217 source rows. Every row already matched an existing contact. Matching disambiguates professional capacities and shared office mailboxes, preserves existing IDs and nonempty details, and never merges or deletes contacts. Project matching handles the source's Tel Aviv abbreviations, the Varmiza spelling, existing abbreviated site names, and the existing dual-address Dvora Hanevia/Yaakov Hazan site.

The authorized import created **zero contacts**, **eight missing projects** and **309 new contact/project associations**, and filled four blank company types. The eight contacts without project references received no new project links, as requested. Seven remain unlinked; one already had a project relationship, which was preserved. The original seven projects and all unrelated workspace collections were retained. A version-checked authenticated save committed the plan at workspace version 31; subsequent live edits are preserved rather than replaced by the initial snapshot.

`scripts/import-original-contacts.mjs` defaults to a read-only plan. `--apply` uses an authenticated version-checked save and verifies the saved document. The source hash, detailed plan, pre-import workspace and result are encrypted with Windows DPAPI under the user's private Codex backups directory, outside Git. Repeated plans create zero new contacts, projects or associations. The workbook is untouched.

The two historical QA reports were absent from the live workspace by version 35. This import did not remove them, and verification does not recreate records removed by another live edit. The live missing-photo check instead uses an existing report with its original photo references.

## Verification

- Type check and production build passed; the existing bundle-size advisory remains.
- 235 unit/regression tests passed, including missing-photo fallback boundaries, source preservation, contact identity matching, idempotent project linking and company-type preservation.
- Disposable PostgreSQL exercised all migrations, business-option permissions, production feedback workflows, RLS and three concurrency scenarios.
- General browser suite: 93/93. Production feedback browser suite: 8/8.
- Dropdown browser suite: **87/87** in the independent GitHub run, covering desktop Chromium, mobile Chromium and mobile WebKit. The missing-photo scenarios verify one report upload, an explicit note and preservation of the original photo reference.
- Offline KV load regression passed.
- Preview `contact-drive-rameng-crm.rameng-crm-worker.workers.dev`: 34/34 deployed-byte/public/security smoke checks passed. Authenticated integration status, inbox, sent mail and delivery queue reads passed; the actual missing-photo report rendered with a note; task filter creation controls/dialog were inspected without creating production test options. The UI inspection intercepted API mutations; it is not a live outgoing-mail or provider-upload test.

No new database migration is required for this release. The November 27 option migrations were already applied to the shared database. Production continues to use `evnlggpetexwpnjxtxya`, the existing Worker, CONFIG namespace, secrets and schedules. Previous public assets are retained for open browser tabs. Do not roll back to the former dead database or restore an old whole-workspace snapshot over current edits.

## Production verification

Source build `48af2166c040` was deployed to production as Worker version `74f1c05c-17d2-4a37-8e3a-b674684d2118`. Production passed the 34 deployed-byte/public/security checks and the authenticated Google status, inbox, sent mail, delivery queue and dropdown-dialog inspection. The actual report with missing originals renders with explicit missing-photo notes. The browser UI showed no Drive alert or JavaScript error. No mail was sent and no new provider upload/sharing permission was granted.

An existing Chrome tab was still on the old **staging** UI. Its automatic normalization immediately removed the four restored company types again when it received Realtime updates. Its idle save state and absence of an open composer/dialog were checked, then the same tab was moved onto the production inbox. After that, a fresh version-checked save at workspace version **38** restored the four company types. The next independent import plan matched all 217 rows with **zero** added contacts, changed fields, created projects or new associations. Original import proof and each repair snapshot/result remain separately encrypted; the operator script now uses version-specific artifact names to retain earlier runs.

GitHub verification for the deployed source completed successfully: [run 46233548786](https://github.com/lionsgrandson/RAMeng/actions/runs/46233548786). It passed all 235 regression tests, 93 general browser scenarios, 87 dropdown/mobile scenarios, eight production feedback scenarios, integration-resilience checks, database/RLS/concurrency checks and the dependency audit gate. The final follow-up changes only this release record and version-specific names for already-tested private operator artifacts; application build and deployed bytes remain `48af2166c040`.
