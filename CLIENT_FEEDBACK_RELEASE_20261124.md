# RAMENG client feedback release — 24 November 2026

Branch: `codex/client-feedback-20261124`.

Production application: https://rameng-crm.rameng-crm-worker.workers.dev

Database destination: Udi's **rameng / ramcrm**, project `evnlggpetexwpnjxtxya` (Ireland). The connected Supabase plugin belongs to a different account; it was not used to modify that account's projects. Udi's Chrome profile was used for ownership, schema installation and Auth configuration.

## Implemented behavior and repaired bugs

- Inbox and sent tabs read actual Gmail folders, including messages sent outside the CRM. Search runs against Gmail, with pagination and read filters. Compact rows expose sender/recipient, subject, preview, time and attachments. Back, refresh and thread navigation remain available.
- Gmail history IDs drive incremental change checks every 60 seconds in the active application. Opening mail and manual refresh fetch current data. Read/unread actions update Gmail and the displayed count. Changed/deleted threads refresh their project metadata. Expired history cursors reset safely. Hidden/offline tabs pause; temporary failures back off up to 15 minutes. This is foreground polling, **not push or real-time delivery**.
- Every shared composer supports editable To/CC/BCC chips, contact suggestions, manual addresses, removal, validation and duplicate prevention across fields. MIME headers preserve the three recipient groups. Incomplete drafts remain editable.
- Email-to-task review stays inside the mail screen. It supports project/contact creation, profession creation, internal owner, external contact, priority, status and deadline time. Source Gmail message/thread/mailbox IDs persist. Stable task IDs and database validation prevent repeated conversion of the same source message.
- Task details contain the original Gmail thread, attachments, timestamps and subsequent correspondence, with reply, reply-all, forward and new follow-up composition. Private source mail remains restricted to its original mailbox owner. Internal task notes are not copied into mail.
- Searchable profession controls use the existing category model and allow inline creation. Names are normalized for duplicate detection. The supplied 42 disciplines have been imported into the recovered workspace; together with the previous distinct entries there are 45. The list remains extensible.
- Inline contact/project creation is available in principal task, project-client and email workflows. Creation selects the new record and preserves the parent draft. Email task selection offers creation from the current message. Client-card task creation/editing also separates external contact and profession.
- Internal responsible user, external contact association, and actual delivery status are separate. Associating a contact no longer creates an invitation, shares a project or sends email. The legacy automatic assignment-email queue is stopped by migration.
- Reviewed task email can be sent immediately or scheduled. The persistent outbox supports cancellation, rescheduling, UTC instants, revision checks, atomic claims, bounded retries and delivery status. Ambiguous provider/network outcomes become `uncertain` and are not automatically resent. Exactly-once delivery cannot be promised across a provider acknowledgment lost after acceptance.
- Optional deadline times are supported in task forms, inline edits, email conversion, client quick creation and imports. The organization time zone defaults to Asia/Jerusalem and is configurable. Date-only tasks retain their behavior; timed overdue logic uses the actual instant. Deadline time and notification-send time are separate.
- Contact import previews match existing identities conservatively and support multiple project associations. Repeated imports avoid duplicate contacts/links. Unmatched or ambiguous project references are reported, never guessed. Existing associations and contact details are preserved.
- Drive project associations continue to use stable folder IDs. Loading verifies actual provider metadata and upload capability, detecting renamed/moved/trashed/inaccessible folders. Existing navigation, uploads, sharing and explicit permission controls are retained. Protected read-only folders remain protected.
- Authorized Drive downloads pass through the server without exposing Google tokens. Native Google documents can export as PDF. PDF signatures are checked before the Foxit download flow. Browser viewing remains available. In a browser, Foxit uses download and Windows file association; no untested executable-launch claim is made.
- Optional Hebrew rewriting supports spelling, clarity and professional wording. Original/proposed text require explicit acceptance. Only the selected draft text is sent; credentials stay on the Worker. The feature is disabled by default and introduces no mandatory paid API.
- Compact RTL mail layouts, bounded thread scrolling, progressive disclosure of profession classification, tabbed task details and shared business selectors reduce page transitions. Existing table sizing/column controls remain available. Responsive and keyboard workflows were exercised from 320px to 1920px.

## Database changes

Migration: `supabase/migrations/20261124060631_client_feedback_workflows.sql`.

1. Cancels pending legacy automatic assignment emails and changes the assignment trigger to internal-only records.
2. Adds `task_deliveries`, persistent delivery/retry/revision metadata, uniqueness and queue indexes. User reads are limited to the sender; service code performs writes after organization/task/mail authorization checks.
3. Adds an external task projection whitelist. Internal description, Gmail provenance and unrelated fields are excluded. `externalDescription` is the deliberately shareable description.
4. Validates referenced contacts, duplicate profession names, consistent deadline date/time/zone/instant, and repeated email-task sources.
5. Adds service-only daily rewrite reservations and RLS.

The existing workspace JSON model, organization IDs and task/contact/project IDs are retained. All 13 migrations plus the baseline schema were installed in the new empty project. Migration bookkeeping is recorded and protected by RLS/revoked public access. Existing external status-only update isolation was regression-tested.

## Recovery evidence and limits

The previous project `qvunspguudkhwgbjvvuf` did not resolve. A direct current database/Auth/storage export was unavailable. This is a recovery into Udi's account, not a complete provider-to-provider clone.

The newest available source was Udi's CRM browser cache, last audit update **13 November 2026, 09:10:05 UTC**, backed up before modification. Recovered business data:

| Data | Count |
| --- | ---: |
| Contacts | 259 |
| Projects | 7 |
| Tasks | 19 |
| Reports | 7 |
| File records | 1 |
| Team identities | 5 |
| Professions after supplied-list import | 45 |

Live restored JSON was compared for exact equality to the prepared recovery plan. Five Auth identities retain their original UUIDs, preserving task owners and personal Google KV references. Older membership evidence supplies three known roles; two later identities receive least privilege. Older external grants were not resurrected because their current validity could not be established. An administrator must review those two roles and deliberately recreate any required external access.

**Passwords, old sessions, unavailable changes after the cache date and inaccessible storage bytes cannot be recovered from this cache.** Existing users need to set new passwords through the normal recovery flow. Default Supabase email delivery/SMTP should be checked before relying on recovery or invitation mail for all users.

The one file's original bytes were recovered through its exact Drive record association, uploaded to the new private storage path and hash-verified after download. Six report-image storage references remain intact but their original bytes were unavailable. These six photos require originals or a later storage backup; unrelated images were not substituted.

The original project/contact spreadsheet was not found in the available attachments/local sources. Repair preview found no unambiguous new project links and reported 324 unmatched references. No speculative production links were applied. Supply the original spreadsheet to complete that historical data repair.

Private recovery directory, outside Git:
`C:\Users\moshe\.codex-clean-test\backups\rameng-feedback-20261124`.

It contains the Udi cache backup, a verified Windows DPAPI-protected 210-record Cloudflare KV snapshot, source references, restore plan, identity/storage results and cutover records. The KV export is a read-only enumeration, not an atomic provider snapshot. DPAPI decryption requires this Windows user; arrange an independent secure backup for disaster recovery.

## Configuration and infrastructure

- Existing Cloudflare Worker, KV namespace and five-minute cron are reused. Task sends occur at or after the selected time; cron delivery can be about five minutes later. No new scheduler, Pub/Sub subscription or Edge Function is required.
- `SUPABASE_SECRET_KEY` is server-only and must target `ramcrm`. The public Supabase URL/key are stored in existing `rameng:admin-config:v1`. Other config, Google credentials, personal tokens and folder associations are preserved during cutover.
- New optional Worker settings: `MAIL_AI_PROVIDER=disabled|openai|compatible`, `MAIL_AI_MODEL`, `MAIL_AI_API_KEY`, `MAIL_AI_ENDPOINT` for compatible HTTPS providers, `MAIL_AI_DAILY_LIMIT` (default 20, capped at 100). The existing OpenAI key/model may be reused when deliberately enabled. A ChatGPT subscription does not supply API billing. No AI provider was enabled or charged during this work.
- No Google OAuth scope expansion was introduced. Existing Gmail/Drive/Calendar consent is reused. Live Udi Gmail inbox/sent and three saved Drive folder reads succeeded without reconnecting Google.
- Auth Site URL points to the production CRM, with the `/?invite=1` redirect allowed. Public/anonymous signup is disabled; confirmed email remains enabled.
- Node test helpers use a temporary external Playwright/pg installation. No runtime dependency or lockfile change was needed. The existing large application chunk still produces a Vite size advisory.

## Validation

| Check | Result |
| --- | --- |
| `npm test` | 222 passed, 0 failed |
| `npm run lint` (TypeScript) | Passed |
| `npm run build` | Passed; existing chunk-size advisory |
| Existing isolated browser suite | 93/93 passed on final full run |
| New client-feedback browser suite | 8/8 passed |
| Status retry/coalescing browser checks | 4 passed |
| Incident/offline/deployment-recovery browser checks | 9 passed |
| Disposable PostgreSQL: baseline + all migrations + workflow/RLS suites | Passed |
| Database concurrent administrator/contractor saves | Both passed |
| Recovery rehearsal: exact JSON and five identity projections | Passed |
| Live restored workspace/identity equality | Passed |
| Live Udi Gmail inbox and sent folder reads | HTTP 200, 20 messages each, history cursor present |
| Live existing project Drive associations | Three HTTP 200 folder reads |
| Recovered original file upload/download | SHA-256 matched |

Earlier full browser runs each had one harness failure (native print interference, then one page-load timeout). The print test suppresses the OS dialog while still checking generated PDF output. The page-load case passed separately and the final full run passed all 93 scenarios.

Live message sending, read-label mutation, sharing with external recipients, scheduled dispatch and billable AI rewriting were **not** performed on client records. Their authorization, MIME, queue, state transitions and UI are verified with isolated fixtures/mocks, not represented as successful live sends. No test messages or unrequested sharing were sent.

## Requirement acceptance

Status terms: **V** = implemented and verified; **L** = implemented but awaiting live integration verification; **P** = partially implemented; **B** = blocked by missing information; **N** = not implemented.

| Requested section | Status | Evidence / remaining boundary |
| --- | --- | --- |
| 1. Inbox and actual sent mail | V | Live Gmail reads plus browser folder/search/navigation tests |
| 2. Bidirectional/incremental synchronization | L | History/backoff/reset and label APIs tested; live reads passed; two-client read/delete mutation check remains |
| 3. Multiple To/CC/BCC recipients | L | Browser chips and Worker MIME tests pass; no live external send |
| 4. Create/associate task inside email | V | Source preservation, duplicate prevention, inline creation and deadlines tested |
| 5. Disciplines and supplied comprehensive list | V | 42-name import, 45 total preserved distinct categories, searchable creation and duplicate checks |
| 6. Inline business record creation | V | Principal task/email/project/client selectors; unsaved draft preservation tested. System-controlled fields remain controlled |
| 7. Distinct internal/external assignment | V | Shared model, main/project/mail/client forms; internal-only association tested |
| 8. Explicit/scheduled external notification | L | Persistent atomic queue, immediate/scheduled/cancel/reschedule/retries tested. Live email dispatch and external response notification require a deliberate client test. Email association does not automatically grant portal access |
| 9. Optional due time | V | Forms/imports/display, DST/timezone/date-only and database consistency tests |
| 10. Embedded task correspondence | L | Browser original thread and composer tests pass; correct live reply/thread/attachment delivery remains to be exercised |
| 11. Correct historical project/contact associations | B | Idempotent preview/import mechanism is verified; original spreadsheet required to repair historical links |
| 12. Project contacts in assignment | V | Project contacts are prioritized, role labels shown, inline contact selection, separate owner and explicit send |
| 13. Persistent Drive folder association | V | Three live saved folders survived project recovery; stable-ID metadata/error handling tested |
| 14. Drive upload/sharing/control failures | L | Scope, read-only protection, errors and UI tested; one original file recovered through real Drive/storage. Live client-folder upload/share/revoke acceptance remains |
| 15. Foxit workflow | V | Browser-safe PDF download/viewing path tested. Actual installed Foxit launch/annotations depend on Windows file association; no native bridge was added |
| 16. Optional Hebrew AI writing | L | Approval, privacy payload, disabled default and usage limits tested. Client chooses provider/model/budget; live language-quality evaluation remains |
| 17. Compact RTL UX | V | Operational mail/task/contact/Drive controls and 320–1920px regression checks |
| 18. Deferred modules | V | No new meeting/report modules or unrelated prototype features added |
| 19. Integrity/compatibility | V | Non-destructive schema, RLS/concurrency, original business IDs and exact recovered JSON verified; recovery gaps above apply |
| 20. Reliability/errors | V | Offline, authorization, partial failure, retry/uncertainty and stale deployment regressions pass |
| 21. Priority order | V | P0 fixes and dependencies addressed before optional AI activation |
| 22. Testing | V | Automated/live-read boundaries explicitly recorded above and below |
| 23. Delivery documentation | V | This report, scripts, migration, dedicated branch and release commits |

Specific acceptance scenarios from section 22:

| # | Scenario | Status |
| --- | --- | --- |
| 1–2 | Gmail→CRM and CRM→Gmail read changes | L — provider history/label behavior mocked; paired live mutation check pending |
| 3 | Gmail-originated sent message in CRM | V — actual SENT folder read |
| 4–5 | CRM-originated sent message and multi-recipient MIME | L — MIME/UI verified; live send pending |
| 6–7 | Create task in mail and see original correspondence | V — browser regression |
| 8 | Task reply remains in Gmail thread | L — thread payload verified; live reply pending |
| 9–10 | Inline profession and preserved parent form | V — browser regression |
| 11 | External association sends no email | V — UI/trigger/API regression |
| 12 | Deliberate immediate task send | L — outbox test; no client email sent |
| 13 | Schedule/reschedule/cancel | V — persistence/database/browser tests; live cron send pending |
| 14 | Retry duplicate prevention | V — concurrent claim/idempotency/uncertain-state tests, subject to provider acknowledgment limitation |
| 15–16 | Timed and date-only deadlines | V — timezone/form/database tests |
| 17 | Project contacts during assignment | V — shared selector/model |
| 18 | Duplicate-free contact import | V — import regression and preview |
| 19 | Drive association survives reload | V — saved IDs and three live project reads |
| 20 | Authorized upload appears in project Drive folder | L — provider/fixture tests; live client-folder write pending |
| 21 | Drive permission errors are clear | V — protected-folder regression and server provider checks |
| 22 | External PDF opening | V — supported download path; Windows/Foxit association must be set by user |
| 23 | AI meaning/approval | L — approval/payload verified; selected live model's quality not evaluated |
| 24 | External isolation | V — RLS/projection/scoped update/security regressions |
| 25–26 | RTL and unrelated CRM regressions | V — final full browser suite |

## Deployment and rollback runbook

1. Preserve private backups and record the active Cloudflare deployment. Before cutover the active version was `af9ea001-c3d8-417d-bf8e-f320d2499f83` (17 November).
2. On a normal existing database, apply the new migration with Supabase migration tooling after backup. For this recovery, the complete schema and newest recovered workspace were rehearsed in disposable PostgreSQL before installation in the new empty project. Do not run the recovery bundle over an established workspace.
3. Use `scripts/prepare-supabase-recovery.mjs`, `test-supabase-recovery.mjs`, `restore-supabase-identities.mjs`, `verify-supabase-recovery.mjs` and `recover-supabase-storage.mjs` only with explicit private `RAMENG_RECOVERY_*` paths outside Git. Destination IDs are guarded. Identity creation is idempotent; preserve UUIDs. Never rerun a historical workspace restore after users begin editing.
4. After checks pass, run `node scripts/cutover-supabase.mjs --apply` with the private connection directory. It checks exact target data, records prior deployments/config, changes only public Supabase URL/key and Worker `SUPABASE_SECRET_KEY`, and verifies other config was retained. Temporary credential files are removed. This is an operator mutation, not a test.
5. Retain previous public chunks using `node tests/preserve-deployed-assets.mjs`, run `npm run build`, then `node worker/node_modules/wrangler/bin/wrangler.js deploy --config worker/wrangler.toml --profile rameng --keep-vars`. The existing Worker assets, KV and cron configuration are reused. Do not replace the whole KV namespace.
6. Verify public config points to `evnlggpetexwpnjxtxya`; sign in as Udi and inspect recovered counts, sent/inbox, task controls and saved Drive folders. Perform live send/share acceptance only with deliberately selected recipients and permissions. Capture deployment version and release proof without credentials.
7. Keep all secrets/private customer artifacts out of commits and logs. Protect operational credential/session files with DPAPI after verification. Default public signup remains disabled. Existing users reset their passwords; no old password hash was available.

Rollback is additive: preserve the new database and outbox, stop/disable pending explicit jobs before changing code, and deploy a known-good code revision **with the new project bindings**. Reverting to the old dead project is not service recovery. A Cloudflare version rollback also restores that version's bindings, so inspect/restore the new secret and KV config before directing traffic to it. Prior deployment metadata/config are in the private backup directory. Never drop recovered tables or overwrite the workspace to roll back UI code. Do not restore legacy automatic assignment email behavior. If a data correction is required, export the current new-project state first and apply a reviewed forward migration/merge.

## Post-cutover record

Production was switched on 24 November at 17:53 Israel time. Final Worker version: `78faed8a-dfdf-408a-b042-26c58effc953`; frontend version `58e07609e082`. Public config, full workspace equality, authenticated integration status, inbox, sent mail and the empty explicit delivery queue all passed against the deployed URL at 18:00 Israel time.

Udi's Chrome profile was left signed into his restored identity in the new project. The session was installed into the CRM's normal new-project Auth storage for the smoke check; passwords were not entered or changed. The browser displayed seven projects, 19 total tasks (11 open), 45 professions, 20 inbox rows and 20 sent rows. The blank new-task dialog showed separate internal/external controls, deadline time and internal-only save text, then was cancelled without creating a record. Release proof is in `artifacts/feedback/production-task-form.jpg`.

A final review removed the old frontend automatic notification-dispatch call as well as the migration's queue suppression. The new browser regression confirms saving an internal assignee does not invoke it. The eight feedback scenarios passed again; unit tests remained 222/222 and the final type check/build passed. The existing 93-scenario full run passed before this three-line dispatch removal; the focused feedback suite was rerun after it.

The browser also exposed a Drive refresh warning on an old recovered report whose source storage could not be refreshed. This is an outstanding recovery limitation, not a verified successful report sync. Six unavailable original report photos and the missing original contact spreadsheet remain the concrete data dependencies. No external email/share test was performed.

Private JSON/SQL recovery artifacts and credential/session files are protected using `scripts/protect-recovery-artifacts.ps1`, with on-disk DPAPI round-trip verification before removing the task-created plaintext copy. To reuse recovery scripts, decrypt the necessary `.dpapi` artifact under the same Windows account into the same private path first; never decrypt into the checkout. Prior source backups outside this task's recovery directory are untouched.
