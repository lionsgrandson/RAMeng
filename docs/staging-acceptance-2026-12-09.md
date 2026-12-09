# RAMENG staging acceptance — 9 December 2026

The two reproduced defects are fixed and retested in Udi’s signed-in Chrome profile. Two additional defects found during controlled acceptance were also fixed: resolved Gmail-alias grants lost their revoke action, and task notices hid the original correspondence. **This is a staging acceptance report, not a production promotion.**

## Build and baseline

| Environment | Frontend marker | Worker version | Evidence |
| --- | --- | --- | --- |
| Production before/after | f11afff888e4 | a6cff9da-5057-483f-bb40-5ba02707fa96 (#109) | Public version and authenticated-service 401/header identity; unchanged |
| Staging baseline | outstanding-20261203-final | 4f16a9b4-210b-4fb1-a288-35f82a5cf67f (#106) | Wrangler metadata: uploaded Dec 3, 19:18:24 UTC, staging alias |
| First candidate | 07ebe9ba928a | cb37721e-c03a-46e9-83c1-50e710d26f51 (#110) | Uploaded Dec 9, 08:15:27 UTC; live core acceptance |
| Follow-up candidate | 8182751f348b | 503699e6-6193-48a1-ad98-e8b1101dd0b8 (#111) | Uploaded Dec 9, 08:38:21 UTC; controlled provider flows retested |
| Permission preflight guard | fbc040d00dcf | 3339027c-650f-4e4f-8ca9-cf715dc2fb64 (#112) | Incomplete lists fail closed before sharing |
| Final candidate | 9eab327ae527 | 424e8d86-c927-4437-a033-e50be6530d45 (#113) | Patched sanitizer; final cold/warm/refresh, folder creation/reload and source-email rendering checked in Udi Chrome |

Runtime source commit: **9eab327ae527627c3a08debd0fd993465272bb9f**. Base/origin main: **f11afff888e4d72135e9a9874f06d30e4b00800d**. Branch: **codex/staging-mailbox-drive-acceptance**. Later checklist/test-ledger commits do not change the deployed runtime.

The initial checkout was clean and origin/main matched its HEAD. No unrelated local edits were displaced. The staging marker was resolved against Worker metadata and 94 mapped frontend sources: production matched f11afff; old staging differed from main in src/lib/api.ts, DriveConnection.tsx and MeetingSummaries.tsx. Old staging matched c62089d except src/lib/api.ts. Metadata did not contain an old Worker source commit, so that exact historical Worker commit remains unknown. The marker alone was not treated as proof of parity.

Delivery uses the existing versions-upload staging alias and shared bindings. Its CI workflow verifies PRs and does not deploy; this run neither pushed main nor invoked production deployment or trigger changes. No migration or OAuth scope change was needed. Final public source-map comparison found zero mismatches across 94 frontend sources against each environment’s stated commit.

## What changed

- Inbox mounts after authenticated startup with a verified user/mailbox key. Bounded summary snapshots are reused, pending reads coalesce, account/logout invalidation rejects stale results, and loading/error/confirmed-empty states are distinct. Refresh keeps existing rows. A hidden prefetched view does not poll periodically.
- Drive folder reads classify unavailable/forbidden/trashed/non-folder/rate-limit/provider failures separately. Explicit unlink clears only the user/project association and reserved creation intent. Files remain untouched; an invalid link never silently creates another folder.
- Gmail alias share reconciliation records recipient ownership after checking that access did not already exist; incomplete permission lists fail closed. The new recipient fallback validates the live direct reader/commenter permission, project and role. Owner/inherited grants are not offered as revoke actions; the exact-ID path retains its existing behavior. A duplicate share fails with an actionable Hebrew message and leaves the dialog open.
- Task correspondence retains a separate original-email control when a later task-delivery thread is linked. Pending old loads cannot replace the selected thread; reply actions wait for the displayed thread.

## Live acceptance evidence

| Check | Result | Observed evidence |
| --- | --- | --- |
| Cold entry / warm return | Pass | Final build: 20 summary rows immediately on entering Inbox; no false zero/empty. One startup inbox call, zero additional entry/warm calls. |
| Manual refresh | Pass | One additional inbox request; all 20 rows remain visible while aria-busy is true. |
| Genuine empty / first error / account switch | Pass | Isolated delayed/empty/error/mailbox-switch fixtures; not achieved by emptying Udi’s mailbox. |
| Real stale Drive diagnosis | Pass | Known QA association points to an actual Google folder in Trash under Udi; HTTP 409 category drive_folder_trashed. |
| Fresh create / auto-link / existing-folder selection | Pass | Explicit QA unlink followed by new folder; same link after reload; selected again through authorized-folder search. Google Picker not run. |
| Files / subfolders / refresh | Pass | Created QA child, opened its empty listing, returned to parent, uploaded a synthetic PDF and refreshed it. |
| Share dialog success / failure | Pass | Real controlled share closes on success. Duplicate grant returns actionable Hebrew error without closing or modifying existing access. |
| Resolved recipient revoke | Pass | Google returned different invitation/resolved IDs; final build exposed revoke, removed the controlled reader, and left owner only. |
| PDF revision identity | Pass | One PDF row, same file ID/name/project folder before/after; reader permission retained through revision. Download hashes match original/revised fixtures. |
| Foxit editing | Blocked | Not installed in standard directories or installed-app registry. No download, security bypass or substitute-editor claim. Version test used a previously Acrobat-annotated synthetic PDF. |
| Gmail bidirectional read/Trash | Pass | CRM unread appeared in Gmail; explicit Gmail read changed CRM row to read and unread counter 62→61. Controlled thread moved to Trash across both UIs and removed from Inbox on refresh. |
| Controlled CRM reply / Sent | Pass | Recipient received synthetic reply; Sent showed the controlled recipient. No client mail sent. |
| Projectless private email task | Pass | Actual QA task created; project empty; internal/external choices usable; notification default off. Final original-email control rendered both source messages after notices. |
| Immediate / scheduled delivery | Pass | Controlled recipient received immediate notice at 10:31; scheduled 10:35 notice received at 10:35:29 Israel time. Real receipt is distinct from isolated simulated-delivery tests. |
| External access / response / completion | Pass | Moshe recipient profile used staging capability: only shared fields, response accepted, task completed, Udi saw response. Both links revoked and recipient view denied access. |
| Google Calendar | Pass | Search in Udi Calendar showed QA deadline Dec 10 11:00–12:00, then 12:00–13:00 after time-only edit. Clearing deadline removed the event from search. |
| Disposable account sessions | Pass | Three same-password logins, wrong-password rejection and recovery. Global logout invalidated the earlier QA session; harness reauthenticated before further checks. |

Original PDF SHA-256: **15fad5d29dddffaa381fd77dc703e870a4f6d18d35e739a12d0274622068a0ee**. Revised download/fixture SHA-256: **7fbc6e5a72eed6f285b7fabadcc3c9c19bddb61620d11a75bb455d4c0b95335d**. Revised bytes: **10805**; Drive version at update: **7**. This run verified bytes and one row, not a separate live revision-history dialog.

The final candidate repeated cold/warm/manual refresh and created another empty controlled Drive folder, verified its persisted link, then unlinked it and moved it to recoverable Trash. The real source correspondence also rendered correctly with the updated sanitizer. Full controlled file/share/Calendar/recipient workflows were performed on the earlier candidates; their relevant paths were unchanged apart from the later fail-closed sharing guard and sanitizer update.

## Requests and KV

| Workload | Before | After | Evidence scope |
| --- | --- | --- | --- |
| First Inbox entry | 1 Inbox API call after entry; false zero/empty first | 1 call prefetched at startup; 0 extra on entry | Udi browser network events |
| Warm return | 0 extra Inbox calls | 0 extra Inbox calls | Live browser |
| Explicit refresh | 1 Inbox call | 1 Inbox call, rows retained | Live browser |
| Hidden prefetched Inbox for four virtual hours | Not applicable | 0 periodic Gmail reads after initial prefetch | Isolated browser clock |
| One 20-message summary | 23 Gmail calls, 5 KV reads | 23 Gmail calls, 5 KV reads | Synthetic provider/KV replay against f11afff and current Worker |
| Summary + manual refresh | 46 Gmail calls, 10 KV reads | 46 Gmail calls, 10 KV reads | Same replay; 0 KV writes/deletes/lists |

Prefetch moves one read to startup, including sessions that never open Inbox. Fresh same-tab snapshots avoid another read; hidden views do not acquire periodic summary polling. These measurements do not estimate total customer billing or all background services. Gmail provider-call and KV figures above are isolated measurements, not live provider telemetry.

**Blocked:** Live per-request KV totals. A version-filtered tail connected but received no Version-URL execution events. Cloudflare documents that [Version URLs do not expose Workers Logs, Wrangler tail or Logpush](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/#limitations). Owner: engineering/operator; next step: an observability-capable staging deployment arrangement before requiring live KV totals. No infrastructure/security changes were made just to obtain a pass.

## Automated verification

- **338/338 unit tests** pass, including folder error preservation/unlink boundaries and Gmail-alias grant isolation.
- **256 browser scenarios** pass: general 93, inline choices 87, auth 17, full-feature 9, project communication 9, client-feedback 8, new incidents 9, status 4, mail cadence 4, calendar cadence 2, focused outstanding workflows 14. The focused suite includes original/current thread switching and three RTL sizes; relevant mail suites were repeated after the follow-up edits.
- **15/15 deployed isolated checks** pass on frontend 9eab327ae527, including real QA auth/database/Worker/browser behavior and cleanup. Its capability test simulates a provider receipt on an isolated record; the real controlled delivery/recipient evidence is recorded separately above.
- Disposable PostgreSQL migration/workflow suite, concurrent update/draft claims, workerd request-lifetime regression, KV replay, TypeScript/lint, build and whitespace checks pass. SQL includes 32 final-QA assertions/20 expected denials and 50 business-option assertions; these are not added to the unit count.

Local detailed evidence is under ignored **artifacts/acceptance-20261209/**: baseline/source comparisons, version metadata, deploy logs, final unit/browser/live reports, browser evidence, PDF hashes and KV replay. Browser evidence includes DOM/network observations and a live task-panel screenshot in the chat transcript. It contains no copied auth token. Do not publish private raw evidence or capability links.

Dependency audit at the required high-severity threshold passes for frontend, Worker and desktop. The existing DOMPurify pin was updated from 3.4.17 to 3.5.1 after the [reviewed template-mode advisory](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) failed the release audit. RAMENG does not enable that template mode. Two moderate findings remain in the existing @capacitor/cli → rimraf → glob/minimatch development-tool chain; they were not bundled into this scoped dependency update.

## Updated manual-checklist ledger

The checklist now contains 52 cases. Each Pass below applies to the evidence scope listed; isolated/provider-mocked results are labeled and do not assert unperformed live steps. Blocked/Not run items remain open.

| Case | Result | Evidence / limit |
| --- | --- | --- |
| QA-AUTH-01 | Pass | Real disposable Supabase account: three unchanged-password sign-ins, one wrong password, recovery and old-session revocation; 17 isolated browser scenarios. |
| QA-AUTH-02 | Not run | Reload/new-tab behavior and global revocation exercised; a full physical Chrome shutdown/restart was not performed. |
| QA-AUTH-03 | Pass | 15 deployed isolated checks cover private-table denial and viewer roles; status/browser fixtures cover temporary failures. |
| QA-MAIL-FOLDERS-01 | Pass | Udi: 20-row Inbox, controlled search and recipient-oriented Sent row. Pagination regression uses isolated fixtures. |
| QA-DRAFTS-01 | Pass | New synthetic draft visibly saved in CRM and Gmail and found by subject; isolated deployed local-draft persistence also passed. |
| QA-DRAFTS-02 | Blocked | New unsent QA Acceptance 20261209 disposable draft is awaiting explicit permanent-deletion approval. The previously approved Dec 4 subject was absent. |
| QA-DRAFTS-03 | Pass | Isolated autosave/discard race and deletion-tombstone regressions; real connected-draft deletion remains gated above. |
| QA-DRAFTS-04 | Pass | Isolated competing revision/provider-failure cases; live disposable database ownership and stale revision checks. |
| QA-DRAFTS-05 | Pass | Isolated legacy/provider pagination tests and deployed retired-provider identity checks. |
| QA-MAIL-SYNC-01 | Pass | Live explicit refresh; four virtual-clock cadence scenarios include hidden prefetch without polling and overdue entry. |
| QA-MAIL-SYNC-02 | Pass | Controlled live CRM unread appeared in Gmail; explicit Gmail read changed CRM counter 62 to 61. Trash/removal and restoration observed across both interfaces. |
| QA-QUOTA-01 | Blocked | Live browser request counts and isolated per-fetch KV/provider costs recorded. Cloudflare Version URLs do not expose live execution logs/KV totals. |
| QA-COMPOSE-01 | Pass | Controlled real recipient and plain synthetic body; CC/BCC/files/RTL variations use isolated browser/unit cases. |
| QA-COMPOSE-02 | Pass | Real CRM reply arrived in the controlled recipient mailbox; reply-all/forward/signature behavior uses isolated cases. |
| QA-COMPOSE-03 | Pass | Isolated ambiguous-send/duplicate-key tests and real private-table/RPC denial; no live outage was induced. |
| QA-MAIL-UI-01 | Pass | Live cold/warm entry and nonblank refresh; compact reading/reply and RTL assertions in browser suites. |
| QA-EMAIL-TASK-01 | Pass | Udi created a projectless QA task with both assignment choices and notifications off; original thread remained accessible after separate notices. |
| QA-EXTERNAL-01 | Pass | Real QA assignment defaulted off before explicit review/send; isolated suites verify no implicit delivery. |
| QA-EXTERNAL-02 | Pass | Real immediate notice at 10:31 and scheduled notice at 10:35:29 Israel time reached the controlled recipient; cancel/reschedule races use isolated tests. |
| QA-EXTERNAL-03 | Pass | Moshe recipient profile opened staging capability, saw limited shared fields, responded/completed the QA task; Udi saw the response; both links revoked and access denied. |
| QA-CHOICES-01 | Pass | 87 isolated inline-choice browser scenarios plus live disposable color/staff persistence and SQL permissions. |
| QA-STAFF-01 | Pass | Live disposable staff-only record creates no auth identity/membership; isolated invitation/role regressions. |
| QA-COLORS-01 | Pass | Live disposable custom color and deployed browser reuse; isolated color filter/persistence coverage. |
| QA-TASKS-01 | Pass | Real synthetic task creation/save/source association; wider comments/files/project flows use browser/database fixtures. |
| QA-TASKS-02 | Pass | Real controlled external completion; subtasks/archive/delete/reopen use isolated browser/database tests. Completed live QA task retained for review. |
| QA-TASKS-03 | Pass | Isolated Hebrew import/bulk/export workflow assertions; no real client import performed. |
| QA-DEADLINES-01 | Pass | Real Google Calendar showed Dec 10 at 11:00, then 12:00 after a time-only edit; clearing the QA deadline removed its event. |
| QA-DEADLINES-02 | Pass | Isolated timezone/DST validation, calendar plan and database cases; no real clock setting changed. |
| QA-PROFESSIONS-01 | Pass | Isolated profession reuse/filter/import cases; real intended business mapping is excluded pending Udi inputs. |
| QA-PROJECT-FILTERS-01 | Pass | Isolated combined filters, customer-name search and reset; prior observed client/profession behavior regressed by suite. |
| QA-CONTACTS-01 | Blocked | Controlled general-contact/project filtering passed; authoritative Udi project/contact mapping and expected corrections were not supplied. |
| QA-TABLES-01 | Pass | Direct widths/visibility/density and save/reload in full-feature and focused browser suites. |
| QA-TABLES-02 | Pass | Isolated keyboard/drag/personal-preference persistence; scoped RTL resizing at 390/768/1440px. |
| QA-RESPONSIVE-01 | Not run | Chromium/WebKit emulation and live Udi desktop checks passed; physical-device/full installed-browser matrix was not executed. |
| QA-RESPONSIVE-02 | Blocked | Keyboard/focus/labels and RTL browser assertions pass; Udi final visual acceptance is outstanding. |
| QA-CALENDAR-01 | Pass | Live controlled deadline creation/time-only change/removal in Google UI; full event/project-link operations covered in nine isolated project-communication cases. |
| QA-DRIVE-01 | Pass | Live create/auto-link, existing authorized-folder search selection, reload and subfolder navigation. Google Picker itself was not exercised. |
| QA-DRIVE-02 | Pass | Live synthetic file/subfolder listing/upload, sharing success/actionable duplicate failure/revoke. Rename/move/provider failures use isolated cases. |
| QA-DOCUMENTS-01 | Blocked | Live PDF open/download/revision/hash/ID/permissions checks pass. Foxit absent from standard paths and installed-app registry; its edit/measurement workflow was not run. |
| QA-EXECUTION-01 | Not run | Requested recording/dictation/transcription work remains deferred. |
| QA-REWRITE-01 | Not run | Requested AI work remains deferred; no provider generation invoked in this run. |
| QA-MEETINGS-01 | Pass | Existing meeting/task/photo/history behavior regressed with isolated suites; no real meeting content changed. |
| QA-REPORTS-01 | Not run | Requested report-generation additions remain deferred; existing generic report behavior has isolated regression coverage. Udi final templates remain missing. |
| QA-REPORTS-02 | Not run | New report-generation/physical print acceptance deferred; existing snapshot/PDF/RTL preservation covered by isolated SQL/browser cases. |
| QA-PERMISSIONS-01 | Pass | Real disposable viewer/private-table checks, controlled external projection/revocation, SQL role/organization isolation and expected denials. |
| QA-INTEGRITY-01 | Not run | Scoped QA actions and disposable-org cleanup verified. No full before/after tenant comparison was taken during this run; do not infer global immutability. |
| QA-TESTS-01 | Pass | 338 unit tests, 256 browser scenarios, 15 deployed isolated checks, disposable PostgreSQL/workerd/KV suites. |
| QA-RELEASE-01 | Pass | Final staging frontend/Worker identities verified; production read-only identity unchanged. Review branch only; no main push, merge or promotion. |
| QA-MAIL-COLD-01 | Blocked | Core cold/warm/cache/error/empty/dedup checks pass (live plus isolated); real post-draft-discard refresh awaits the separate draft approval. |
| QA-DRIVE-RECOVERY-01 | Pass | Actual trashed fixture diagnosed in Google; explicit unlink resets reserved creation ID; live fresh folder and resolved-alias grant/revocation retested. |
| QA-PDF-VERSION-01 | Blocked | Independent revision pipeline passed with a previously Acrobat-annotated synthetic fixture; a new Foxit editing session could not be run. |
| QA-EMAIL-ORIGIN-01 | Pass | Final build lets Udi switch from task notice to the original incoming/reply thread; source reference preserved. |

## Cleanup, withheld actions and remaining inputs

- Removed all random QA users, memberships, mailbox records and workspaces created by the 15-check deployed suite; its cleanup asserts the QA organization no longer exists. The earlier failed harness run also completed its cleanup before the corrected rerun.
- Revoked both actual controlled task capabilities; recipient access was denied afterward. Retained **QA Acceptance 20261209 private email task** completed for review, with deadline cleared and no live external links. No permanent task deletion was performed.
- Revoked the controlled PDF reader; left owner only. Cleared the test project association/reservation. Moved the new QA Drive folder, child and PDF into recoverable Trash; Google breadcrumb confirmed Trash. Older QA project/contact/task fixtures were retained.
- Moved the four specifically identified sender/recipient QA messages and Udi’s controlled thread to recoverable Gmail Trash. No Trash was emptied.
- **Pending approval:** the new unsent **QA Acceptance 20261209 disposable draft** remains saved in CRM/Gmail, addressed only to the controlled alias, containing synthetic text. The previously approved Dec 4 draft was absent. Permanent deletion and its final live post-discard refresh are not claimed complete.
- No client sends, real-task edits, real-draft deletion, human password resets, OAuth scope expansion, live client sharing changes, production promotion or production UI mutations were performed. Existing normal background jobs share live bindings; isolated test evidence does not prove global tenant data remained unchanged during concurrent use.
- **Udi:** provide the authoritative expected project/contact mappings, final task/report templates/layout examples and visual sign-off. Fixtures prove filtering/persistence, not that real imported business associations are correct.
- **Operator/Udi:** provide an available permitted Foxit installation for its outstanding editor-specific workflow. Physical-device/full-browser restart acceptance and live revision-history UI remain Not run.
- **Engineering/operator:** resolve Version-URL observability if live KV totals are required. Production promotion remains Not run under this staging-only authorization; review the draft PR before a separately authorized release.
- Requested AI, dictation, transcription and additional report generation remain deferred.
