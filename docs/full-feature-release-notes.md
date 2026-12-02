# RAMENG full feature audit and release — 1–2 December 2026

## Release state

**Verified repairs have been released; the entire acceptance definition is not complete.** The final deployment ledger below identifies the exact source, Worker versions, checks and remaining dependencies. Source baseline: `097a05ddbfa8` on `main`. The earlier user instruction remains authoritative: email refresh is automatic every two hours while the application is open, or immediate on an explicit refresh action.

The complete requirement matrix is generated from the supplied request and a conservative evidence ledger. It distinguishes code availability, local end-to-end fixtures, real disposable PostgreSQL checks, authenticated staging checks, production reads and client/provider acceptance. A feature with a button but no complete verified workflow remains unverified. No global “all done” result is inferred from the test count.

The 632 indexed obligations finish with 286 verified, 287 implemented but unverified, 29 partially implemented and 30 blocked by external dependencies. These include operational directives as well as features. The unverified rows retain the specific provider, device or end-to-end acceptance limit; they are not silently promoted by a passing build.

## Architecture and inspected sources

The frontend is React 19/TypeScript/Vite, with Hebrew RTL UI, versioned organization workspaces, per-account display preferences and one Supabase authentication client. The Cloudflare Worker authorizes API access through current Supabase users/memberships and owns Google OAuth, Gmail/Calendar/Drive operations, delivery queues and integration/error diagnostics. Existing Cloudflare CONFIG KV stores configuration, tokens, provider metadata and legacy drafts. Supabase/PostgreSQL holds organizations, memberships, workspace documents, business vocabularies, comments, notification/delivery records, communication journals and immutable report snapshots. Storage objects and signed links preserve document access controls.

Inspected: source components and libraries; Worker routers, provider helpers, queues and cron routing; setup and all migrations; role/RLS/projection functions; existing tests, workflows and deployment commands; recent authentication/draft/profession fixes; prior release records; the original contact spreadsheet and current persisted mapping. The checkout was already current after `git pull --ff-only origin main`.

CodeCrafterCRM was fetched without altering its divergent local worktree. The authoritative reference was `origin/main` at `4fb645870eb4ae20bd6eff3e9cf70babaf88c28b`. Its `TasksPage`, task card/drawer/form, project workspace and `crmUsability.css`/`mobileDataDensity.css` patterns were inspected. RAMENG retains its own theme, construction data, RTL behavior, authentication and database model. The adaptation makes table controls reachable from the task page, keeps title-first defaults for unsaved system layouts, packs action buttons and gives draft lists bounded desktop scrolling with normal mobile document scrolling.

## Existing behavior retained and newly repaired

The earlier implementation already provides substantial task CRUD, nested tasks, completion/reopening/archive views, deadline date/time controls, professions, project filters, project contacts, comments, files/revisions, email-to-task review/linking, correspondence, external contact association, reviewed/scheduled deliveries, Calendar task synchronization, Drive folders/permissions, report templates/history/photos/PDF and meeting notes/task/photo summaries. Working implementations were reused. In particular, inline deadline time editing was found in the existing date cell and retained rather than duplicated.

The audit adds or repairs:

- **Drafts folder:** paged Gmail drafts plus locally retained drafts, search, resume, explicit discard from the list or composer, and bounded migration of legacy KV drafts. Each request scans at most three legacy keys and imports at most two records; an unfinished page resumes without skipping records. One failed provider draft no longer discards other successful rows, and disappeared drafts are skipped. Provider failures leave local drafts available. Missing Gmail drafts are retired rather than recreated automatically.
- **Draft concurrency:** owner-scoped PostgreSQL records, atomic revision/lease claims, persistent deletion tombstones and an immutable provider-to-context map. The map is retained after deletion or replacement; older Gmail list entries resolve to the canonical context, and migration cannot recreate a retired alias. Independent Gmail/local/legacy pagination preserves loaded pages without duplicate provider rows. Another tab's stale autosave or send cannot pass the current revision. The composer preserves its text on conflict and offers an explicit reload; queued autosaves finish before discard. Failed deletion retains recoverable contents, including an unopened provider draft.
- **Ambiguous send protection:** stable request keys, content hashes and owner-scoped receipts serialize competing sends. A confirmed response can be replayed without sending again. An interrupted/uncertain send is held for Sent-folder reconciliation. Only definite rejections can retry the same operation. A failed durable draft save blocks sending. Sending and reference/cache cleanup remain separate so a post-send cleanup failure does not invite another send. Already-open older clients must reload to adopt the protocol; legacy writes/sends for a migrated draft are rejected.
- **Inline internal staff:** task creation/details/table cells, email-to-task, project managers and client task workflows can add a persistent staff-only record under existing admin/manager team authorization. This does not create an Auth identity, membership, password, invitation or permission grant. Users shows these records separately and retains them while refreshing actual memberships. Explicit user invitation remains its own operation.
- **Named custom colors:** native color selection/preview, validated names/hex, duplicate checks, organization-level `business_options` storage, task/client/detail reuse and task color filtering. Built-in and assigned color IDs remain unchanged; choices survive after their last task disappears.
- **Task table access/usability:** an **התאמת טבלת משימות** dialog directly reuses existing shared width/visibility/custom-column controls and personal grouping/density controls. Explicit saved layout preferences are preserved.
- **Calendar time changes:** synchronization dependencies now include due time, canonical deadline, deadline timezone and the organization timezone. Calendar completion, event creation/linking and daily Drive refreshes use scoped events so they cannot force a Gmail refresh outside the two-hour/manual cadence.
- **Google refresh request lifetime:** pending OAuth requests are not shared across Worker invocations. Other requests can observe completed results while using their own bounded waits. An abandoned owner cannot leave later requests attached to its I/O. Existing refresh-storm and error classification tests remain in force.

The release introduces no new hosting service, OAuth scope, authentication provider or AI provider. It uses the existing Worker and Supabase project. Live probes confirmed that mail rewriting is disabled and the existing OpenAI connection is not configured; no client text was submitted to an AI provider.

## Authentication findings and verified evidence

The November 30 investigation is retained in [the authentication incident report](authentication-incident-2026-11-30.md). It reproduced a Worker public-configuration failure followed by silent frontend fallback to the dead `qvunspguudkhwgbjvvuf.supabase.co` project. The browser received DNS failure, not a Supabase invalid-password response. Reloading against the active `evnlggpetexwpnjxtxya` project restored Udi's session without changing a password. A real workerd regression also reproduced pending configuration I/O crossing request lifetimes. Current code keeps configuration reads request-local and fails closed rather than sending credentials to a fallback project.

For this audit, **17/17 authentication browser scenarios** and **16/16 live disposable QA authentication checks** passed before implementation. Coverage includes unchanged passwords across repeated login/logout, wrong-password rejection, process restart, concurrent tabs/sign-ins, token expiry/rotation, temporary failures, protected routes, membership resolution, developer-only admin denial and cross-organization denial. Existing human identity/profile fingerprints remained unchanged after QA cleanup. No human password was retrieved or reset.

`/api/admin/config` remains developer-only; normal frontend capability discovery uses `/api/auth/context`. Google failures stay separate from the CRM session. The earlier Gmail 409 corresponded to reconnect-required provider state; it is not proof of excessive polling. At a later read-only baseline in this audit, Udi's connection was working: Inbox and Sent each loaded 20 rows and the unread badge showed 26 with no mailbox error. Historical `MaxListenersExceededWarning`/ObjectMultiplex evidence in the incident report points to a Chrome extension content script, not RAMENG code. This is not a claim that every historical password report had one cause.

## Gmail, KV and Google integration findings

Minute mailbox/unread/conversation polling was already changed in `097a05d`; that setting is preserved. Visibility/online/focus handling does not bypass the due time. Draft autosave is separate from mailbox refresh and remains tied to actual editing, with bounded retries. New draft bodies and send receipts use the existing database rather than repeatedly rewriting a large KV key. Unchanged legacy draft writes, independent cron schedules, request coalescing, error-report deduplication and bounded provider retries remain covered.

A sanitized production baseline tail captured a successful request using **2 KV reads and zero writes/list operations**. The final release tail captured `/api/public-config` returning 200 in 113 ms on the deployed Worker, with one configuration read and zero KV writes/lists/deletes; no unexpected errors appeared in that observed window. Draft listing legitimately performs a bounded legacy KV list. Offline daily load tests model an empty-queue synthetic workload: **744 reads, 108 lists and zero writes/deletes**, not total customer traffic or a guarantee about the provider's daily allowance. Pending provider coordination never reuses another invocation's network promise; a short owner lease can permit recovery with another refresh, and waiting is bounded.

Current Drive UI reports that a linked folder is deleted or unavailable to the signed-in account. Existing-folder read-only/protected settings and actual Google capability checks also legitimately restrict write/sharing actions. The audit does not replace a client's folder mapping, grant permissions or bypass those safeguards. A client/owner must restore/share the intended folder or explicitly select its replacement. Folder association, nested navigation, revisions, queue retries and sharing controls have automated coverage; their real provider writes require dedicated QA access.

The browser PDF workflow explicitly downloads a PDF for opening in Foxit. The separate desktop bridge is used only when actually exposed by the desktop application; this Chrome audit does not claim to launch a locally installed Foxit. ZIP and Office files use supported download/external-viewer behavior. Upload validation and existing error handling preserve references when a source is missing.

## Original contact data and integrity

The original spreadsheet was available. A read-only run of `scripts/import-original-contacts.mjs` reconciled **217 source rows** against **259 existing contacts**, at workspace version **38**: **217 matched; zero added, updated, new projects or new associations; no ambiguity issues**. Contacts without an original project reference remain unassigned. No associations were invented and no client data was reimported or overwritten.

The migrations are additive: they extend the business-option family mapping with `task_color`, validate its serialization, and add private draft/send/provider-identity tables with service-only invoker functions. RLS is enabled and grants are revoked from anonymous/authenticated clients. The provider-identity backfill captured 13 existing provider references without changing their draft contents. Worker authentication and area authorization precede every access; grants do not substitute for caller checks. Existing users, memberships, workspaces, storage objects, statuses, professions, templates, folder associations and preferences are not reset. The existing version-38 workspace was also checked for protected-setting hydration mismatches; none were present.

Before the additive migration, an encrypted DPAPI backup captured all four existing identities and 13 application tables outside Git. Repeated post-migration/post-QA comparisons confirmed unchanged existing identity/profile fingerprints and unchanged contents of all 13 tables. Storage bucket metadata was captured; existing storage object bytes were not modified by these migrations. Private artifacts and credentials remain outside Git. Cleanup removed only random, explicitly named QA identities/organizations and their dependent records.

## Security audit and permission boundaries

Udi's Supabase dashboard confirmed the correct `ramcrm` project as healthy. Health Advisor showed zero errors and zero warnings; Security Advisor showed zero errors and 18 warnings about authenticated-callable `SECURITY DEFINER` functions. These are deliberate exposed RPC surfaces that require per-function authorization review, not a reason to remove authentication or apply blanket grants. Their membership/role/organization/project checks and denial paths are covered by the existing RLS and workflow suites. No new definer function is introduced; new mailbox claim/list functions are service-only `SECURITY INVOKER`.

The connected Supabase MCP account and CLI profile cannot access this project (403). Live migrations were applied through Udi's already authorized dashboard; encrypted operator credentials supported dedicated QA/Auth/REST checks. No connector permissions were expanded to work around this mismatch. SQL readback confirmed RLS enabled, anonymous/authenticated mailbox access denied, service-only claim access and all three migration history entries. New mailbox functions remain `SECURITY INVOKER`.

Tooling security checks found recently published issues in `cross-spawn`, `tar` and `ws`. The lockfiles now use patched `cross-spawn` 7.1.2, `tar` 8.0.5 and Worker tooling `ws` 8.23.1. Archive create/extract/list with a Hebrew filename, Capacitor startup, Electron Builder startup, real workerd regression and deployments passed. All three audits pass the high-severity gate: root has two moderate tooling advisories, desktop has six moderate tooling advisories, and Worker has zero vulnerabilities. Those remaining glob/minimatch advisories require separately tested major tooling changes; they are not reported as resolved. See [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [tar advisory](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m) and [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).

After the final push, [GitHub Dependabot](https://github.com/lionsgrandson/RAMeng/security/dependabot) still listed 11 open alerts: two critical, two high, five medium and two low. Eight refer to vulnerable ranges excluded by the committed `cross-spawn` 7.1.2, `tar` 8.0.5 and desktop `fast-uri` 3.1.9 versions. The three other open alerts concern glob/minimatch. No alert was dismissed to hide the discrepancy; the report distinguishes open GitHub alert state from the current lockfile audit results.

## Verification ledger

The final machine-readable ledger is [full-feature-verification.json](full-feature-verification.json). Local browser counts below describe isolated fixtures unless explicitly identified as live; WebKit emulation is not a physical iPhone.

| Layer | Observed result | Scope and limits |
| --- | --- | --- |
| Node unit/endpoint/integration tests | 296/296 passed | Includes 24 new mail/concurrency/request-lifetime/budget/alias cases and all prior tests. |
| Broad UI workflows | 93/93 passed | Tasks, projects, contacts, documents, reports, permissions, RTL/mobile and existing workflows. |
| Inline choices | 87/87 passed | Desktop Chromium, mobile Chromium and mobile WebKit; persistence, nested dialogs, failed acknowledgement and read-only denial. |
| New UI workflows | 9/9 Chromium; 9/9 installed Edge | Staff persistence/no access, custom colors/filter/deadlines, draft discard, stale tab, failed-save send denial, migrated-alias pagination and direct table preferences. |
| Calendar/Drive cadence | 2/2 passed | Time/zone-only synchronization and daily Drive/Calendar notifications do not force extra Gmail reads. Clock-controlled real frontend modules. |
| Two-hour/mail refresh | 3/3 passed | Inbox, task correspondence and unread count; visibility, manual refresh/reconnect and cleanup. |
| Authentication browser | 17/17 passed | Actual Supabase SDK against controlled responses, including process restart and concurrent tabs. |
| Authentication live | 16/16 baseline; 16/16 staging; 16/16 production | Dedicated users/organizations in the existing backend; human identity/profile integrity checked. |
| Status / incidents / client feedback / project communication | 4/4; 9/9; 8/8; 9/9 | Includes failed chunks, bounded retry, Hebrew rewrite review/apply/reject fixtures, calendar links and correspondence. |
| Database | Passed | Setup/all migrations, business options, RLS, report/feedback workflows, draft tombstones/claims/provider identity/send keys and concurrency. Disposable PostgreSQL. |
| Original spreadsheet reconciliation | Passed, zero writes | 217 source contacts matched current persisted data. |
| Build / Worker / dependencies | Passed | TypeScript, production/preview builds, dry bundle, real workerd, archive-tool compatibility and high-severity audits. Existing large-chunk build warnings remain. |
| Live staged/production workflows | Recorded per environment in release ledger | Real deployed UI, Supabase Auth, Worker and persistence: staff/color cancellation, task/time editing, local draft restore/discard, retired provider identity/stale alias rejection and permission denial; QA cleanup verified. |
| Public deployment smoke | Recorded per environment in release ledger | Exact HTML/static bytes, active backend configuration, new anonymous route denials, cache headers and retained assets. |

Initial concurrent local browser runs had cold-navigation timeouts; one registry assertion also ran before asynchronous options arrived. The final serial reruns passed. Navigation preparation may take up to 60 seconds; normal interaction deadlines were retained. Live QA first used an incomplete workspace whose hydration changed protected company settings; using the canonical seed fixed the fixture without weakening permissions. The actual send endpoint, stale claim, tombstone, batch continuation and partial-provider paths have dedicated behavioral tests.

The first live stale-write probe returned 503 after a prolonged database request. The follow-up migration uses explicit `PT409` conflicts rather than retryable transaction error codes, and server database fetches have a 20-second deadline. Subsequent live stale-write probes returned 409 and retained the deletion tombstone. Udi's real mailbox additionally exposed excessive legacy scanning and all-or-nothing provider listing; the final batch limits and per-item outcomes address those paths. The exact upstream retry cause of the earlier delayed response was not established from the available logs.

## Explicit remaining dependencies

1. **Execution tracking:** existing plan opening, file versions and report controls exist, but no separate tracking-record fields/transitions/plan-revision contract exists in the supplied specification or repository. The client was asked for those details. A separate module is not marked complete or replaced by a misleading plan label.
2. **Meeting recordings, transcription and extracted tasks:** current meeting notes, selected tasks, photos, history and reports are supported. An agreed recording/transcription/extraction workflow and approved provider were not supplied; clarification was requested. No undefined template or unapproved paid AI service was invented.
3. **Hebrew email rewrite provider:** the UI, review/apply/reject, limits and provider error paths are implemented and tested. Staging/production return explicit HTTP 409 because the mail provider is disabled, and integration status reports no configured existing OpenAI connection. An approved provider/key/model and usage configuration are required for real suggestions. Do not send API keys in the QA checklist or commit them to Git.
4. **Provider mutation acceptance:** actual send/reply/forward/trash/Gmail draft deletion, external notification delivery, Calendar event mutations and Drive writes/sharing need disposable Google QA data/accounts. Read-only Udi mailbox checks and real local-only draft deletion do not prove these operations. Unknown initial Gmail draft-creation outcomes may require manual provider reconciliation; the new send receipt protocol does not make all Gmail mutations exactly-once. No messages were sent to real client contacts.
5. **Unavailable Drive folder:** the intended owner's folder/access needs restoration or an explicit replacement choice; existing mappings remain intact.
6. **Physical-device/client acceptance:** WebKit emulation is separate from a physical iPhone Safari test; actual Foxit desktop-bridge launch and visual/recipient RTL acceptance remain manual.

## Deployment and rollback

The established workflows are `npm run deploy:staging` (Worker version preview) and `npm run deploy:cloudflare` (lint/tests, retained public assets, production build, locked Worker dependencies and `--profile rameng --keep-vars`). Staging shares the existing backend, so writable checks use an isolated QA organization rather than real client tasks.

The migrations are `20261201170236_mail_integrity_and_custom_colors.sql`, `20261202183421_mail_draft_conflict_response.sql` and `20261202191636_preserve_mail_draft_provider_identity.sql`, applied after the encrypted backup through Udi Chrome. New tables/functions were verified with disposable PostgreSQL and hosted Auth/REST checks. Production logs are sanitized metadata only; expected anonymous 401, read-only 403, stale-draft 409 and disconnected-QA Google responses are separate from unexpected errors. The deployment ledger identifies the final preview/production versions. Pre-audit production was frontend `097a05ddbfa8`, Worker `1336571d-52c3-4600-8413-6259e11f1ea3`.

For an emergency code rollback, use the last compatible production Worker `afa1028e-338f-473b-bf1c-d5839d2a388e` with the established `rameng` profile. The inspected command is `npx --prefix worker wrangler rollback afa1028e-338f-473b-bf1c-d5839d2a388e --config worker/wrangler.toml --profile rameng`; only execute it for an actual rollback decision. It retains the draft protocol/current authentication but reintroduces the earlier legacy-list budget/partial-result limitation and may reject old aliases. Prefer a forward fix. A rollback to pre-audit `1336571d` can expose old KV drafts because it cannot interpret database tombstones, so it is not a safe default once the new store is in use. Do not restore old CONFIG, the dead Supabase URL, historical credentials or an old whole-workspace snapshot. Leave all three additive tables and their data intact; never drop mailbox tables as a rollback step.

Reload previously open CRM tabs once to use the new draft protocol and controls. All unresolved items retain their real status in the matrix and the 48-case [manual checklist](manual-qa-checklist.md). The audit indexes 632 source obligations, including operational/reporting directives, rather than claiming 632 independently verified shipped features.

## Primary references

- [Gmail draft listing](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/list), [draft retrieval](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/get), [permanent draft deletion](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/delete).
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [per-function advisor guidance](https://supabase.com/docs/guides/observability/advisors).
- [Cloudflare Worker request/connection limits](https://developers.cloudflare.com/workers/platform/limits/) underpin the conservative legacy migration batch and provider-response cleanup.
- [CodeCrafterCRM reference commit](https://github.com/lionsgrandson/CodeCrafterCRM/tree/4fb645870eb4ae20bd6eff3e9cf70babaf88c28b).

## Final deployment ledger

Application source pushed to main: `84b37f85b0a57cc730484331365db2a86b91d247`. A subsequent documentation/checklist/evidence commit contains no application, Worker or schema changes. The complete source CI run [passed](https://github.com/lionsgrandson/RAMeng/actions/runs/46952394656).

| Environment | URL | Frontend | Worker version | Public smoke | Live workflows | Live auth |
| --- | --- | --- | --- | --- | --- | --- |
| Staging | [Open staging](https://staging-rameng-crm.rameng-crm-worker.workers.dev) | 84b37f85b0a5 | 1dcaf880-3cab-439c-8607-f44d687235ef | 37/37 | 11/11 | 16/16 |
| Production | [Open production](https://rameng-crm.rameng-crm-worker.workers.dev) | 84b37f85b0a5 | 3cbdc524-e203-4b10-9d6b-7b3338cf3a66 | 37/37 | 11/11 | 16/16 |

The final release used the existing scripts/profile with retained public assets and unchanged cron schedules. No new hosting or paid provider was provisioned. The final sanitized production tail confirmed a successful public-configuration request on the intended Worker; customer payloads and credentials are excluded. Live QA separately verified the expected authorization/conflict denials and disconnected-QA Google responses. Existing identities and all 13 original application tables match the protected pre-migration snapshot after QA cleanup. The new mailbox state is also backed up in encrypted storage outside Git.

The final read-only Udi Chrome check loaded 20 Inbox rows and 20 Sent rows. Drafts paged from 20 to 40 to 60 rows without error banners; loading the legacy continuation preserved the 40 already loaded rows and the Gmail next-page cursor. No draft was opened, edited, sent or deleted. The complete remaining provider mutation/device acceptance is still unverified; the manual checklist is an instruction set, not a claim of client sign-off.

## Modified files

- [.github/workflows/ci.yml](../.github/workflows/ci.yml)
- [desktop/package-lock.json](../desktop/package-lock.json)
- [desktop/package.json](../desktop/package.json)
- [docs/full-feature-audit-and-release.md](../docs/full-feature-audit-and-release.md)
- [docs/full-feature-dropdown-inventory.json](../docs/full-feature-dropdown-inventory.json)
- [docs/full-feature-dropdown-inventory.md](../docs/full-feature-dropdown-inventory.md)
- [docs/full-feature-evidence.json](../docs/full-feature-evidence.json)
- [docs/full-feature-release-notes.md](../docs/full-feature-release-notes.md)
- [docs/full-feature-request.md](../docs/full-feature-request.md)
- [docs/full-feature-requirements.json](../docs/full-feature-requirements.json)
- [docs/full-feature-verification.json](../docs/full-feature-verification.json)
- [docs/manual-qa-cases.json](../docs/manual-qa-cases.json)
- [docs/manual-qa-checklist.md](../docs/manual-qa-checklist.md)
- [package-lock.json](../package-lock.json)
- [package.json](../package.json)
- [scripts/check-full-feature-live.mjs](../scripts/check-full-feature-live.mjs)
- [scripts/generate-full-audit.mjs](../scripts/generate-full-audit.mjs)
- [scripts/generate-manual-qa.mjs](../scripts/generate-manual-qa.mjs)
- [shared/mailDraftRows.d.ts](../shared/mailDraftRows.d.ts)
- [shared/mailDraftRows.js](../shared/mailDraftRows.js)
- [src/App.tsx](../src/App.tsx)
- [src/auditImprovements.css](../src/auditImprovements.css)
- [src/components/BusinessSelect.tsx](../src/components/BusinessSelect.tsx)
- [src/components/CalendarFiles.tsx](../src/components/CalendarFiles.tsx)
- [src/components/ClientCenter.tsx](../src/components/ClientCenter.tsx)
- [src/components/CreatableSelect.tsx](../src/components/CreatableSelect.tsx)
- [src/components/DriveAutoSync.tsx](../src/components/DriveAutoSync.tsx)
- [src/components/DriveConnection.tsx](../src/components/DriveConnection.tsx)
- [src/components/GoogleCommunication.tsx](../src/components/GoogleCommunication.tsx)
- [src/components/InternalAssigneeSelect.tsx](../src/components/InternalAssigneeSelect.tsx)
- [src/components/MailDraftFolder.tsx](../src/components/MailDraftFolder.tsx)
- [src/components/ProjectMail.tsx](../src/components/ProjectMail.tsx)
- [src/components/ProjectWorkspace.tsx](../src/components/ProjectWorkspace.tsx)
- [src/components/Settings.tsx](../src/components/Settings.tsx)
- [src/components/TaskBoard.tsx](../src/components/TaskBoard.tsx)
- [src/components/TaskCalendarSync.tsx](../src/components/TaskCalendarSync.tsx)
- [src/components/TaskColorSelect.tsx](../src/components/TaskColorSelect.tsx)
- [src/components/TaskDetails.tsx](../src/components/TaskDetails.tsx)
- [src/components/UserManagement.tsx](../src/components/UserManagement.tsx)
- [src/lib/api.ts](../src/lib/api.ts)
- [src/lib/businessOptions.ts](../src/lib/businessOptions.ts)
- [src/lib/taskColors.ts](../src/lib/taskColors.ts)
- [src/lib/taskColumns.ts](../src/lib/taskColumns.ts)
- [src/main.tsx](../src/main.tsx)
- [src/types.ts](../src/types.ts)
- [supabase/migrations/20261201170236_mail_integrity_and_custom_colors.sql](../supabase/migrations/20261201170236_mail_integrity_and_custom_colors.sql)
- [supabase/migrations/20261202183421_mail_draft_conflict_response.sql](../supabase/migrations/20261202183421_mail_draft_conflict_response.sql)
- [supabase/migrations/20261202191636_preserve_mail_draft_provider_identity.sql](../supabase/migrations/20261202191636_preserve_mail_draft_provider_identity.sql)
- [tests/browser.mjs](../tests/browser.mjs)
- [tests/calendar-refresh-browser.mjs](../tests/calendar-refresh-browser.mjs)
- [tests/dropdown-inventory.mjs](../tests/dropdown-inventory.mjs)
- [tests/fixtures/api.ts](../tests/fixtures/api.ts)
- [tests/fixtures/mail-refresh.tsx](../tests/fixtures/mail-refresh.tsx)
- [tests/full-feature-browser.mjs](../tests/full-feature-browser.mjs)
- [tests/full-feature-live-ui.mjs](../tests/full-feature-live-ui.mjs)
- [tests/full-feature.test.mjs](../tests/full-feature.test.mjs)
- [tests/inline-choices-browser.mjs](../tests/inline-choices-browser.mjs)
- [tests/mail-integrity.sql](../tests/mail-integrity.sql)
- [tests/production-smoke.mjs](../tests/production-smoke.mjs)
- [tests/project-communication-browser.mjs](../tests/project-communication-browser.mjs)
- [tests/rpc-concurrency.mjs](../tests/rpc-concurrency.mjs)
- [tests/run-database.mjs](../tests/run-database.mjs)
- [tests/tooling-compat.mjs](../tests/tooling-compat.mjs)
- [worker/package-lock.json](../worker/package-lock.json)
- [worker/package.json](../worker/package.json)
- [worker/src/index.js](../worker/src/index.js)
- [worker/src/mailDrafts.js](../worker/src/mailDrafts.js)
- [worker/src/mailStore.js](../worker/src/mailStore.js)
