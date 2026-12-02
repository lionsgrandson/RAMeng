# RAMENG full feature audit and release — 1 December 2026

## Release state

**Implementation and verification in progress. This checkpoint is not a claim that the full acceptance definition has passed.** Final identities, migrations and staging/production evidence will replace this checkpoint after release. Source baseline: `097a05ddbfa8` on `main`. The earlier user instruction remains authoritative: email refresh is automatic every two hours while the application is open, or immediate on an explicit refresh action.

The complete requirement matrix is generated from the supplied request and a conservative evidence ledger. It distinguishes code availability, local end-to-end fixtures, real disposable PostgreSQL checks, authenticated staging checks, production reads and client/provider acceptance. A feature with a button but no complete verified workflow remains unverified. No global “all done” result is inferred from the test count.

## Architecture and inspected sources

The frontend is React 19/TypeScript/Vite, with Hebrew RTL UI, versioned organization workspaces, per-account display preferences and one Supabase authentication client. The Cloudflare Worker authorizes API access through current Supabase users/memberships and owns Google OAuth, Gmail/Calendar/Drive operations, delivery queues and integration/error diagnostics. Existing Cloudflare CONFIG KV stores configuration, tokens, provider metadata and legacy drafts. Supabase/PostgreSQL holds organizations, memberships, workspace documents, business vocabularies, comments, notification/delivery records, communication journals and immutable report snapshots. Storage objects and signed links preserve document access controls.

Inspected: source components and libraries; Worker routers, provider helpers, queues and cron routing; setup and all migrations; role/RLS/projection functions; existing tests, workflows and deployment commands; recent authentication/draft/profession fixes; prior release records; the original contact spreadsheet and current persisted mapping. The checkout was already current after `git pull --ff-only origin main`.

CodeCrafterCRM was fetched without altering its divergent local worktree. The authoritative reference was `origin/main` at `4fb645870eb4ae20bd6eff3e9cf70babaf88c28b`. Its `TasksPage`, task card/drawer/form, project workspace and `crmUsability.css`/`mobileDataDensity.css` patterns were inspected. RAMENG retains its own theme, construction data, RTL behavior, authentication and database model. The adaptation makes table controls reachable from the task page, keeps title-first defaults for unsaved system layouts, packs action buttons and gives draft lists bounded desktop scrolling with normal mobile document scrolling.

## Existing behavior retained and newly repaired

The earlier implementation already provides substantial task CRUD, nested tasks, completion/reopening/archive views, deadline date/time controls, professions, project filters, project contacts, comments, files/revisions, email-to-task review/linking, correspondence, external contact association, reviewed/scheduled deliveries, Calendar task synchronization, Drive folders/permissions, report templates/history/photos/PDF and meeting notes/task/photo summaries. Working implementations were reused. In particular, inline deadline time editing was found in the existing date cell and retained rather than duplicated.

The audit adds or repairs:

- **Drafts folder:** paged Gmail drafts plus locally retained drafts, search, resume, explicit discard from the list or composer, and bounded migration of legacy KV drafts. Provider read failures leave local drafts available. Missing Gmail drafts are retired rather than recreated automatically.
- **Draft concurrency:** owner-scoped PostgreSQL records, atomic revision/lease claims, persistent deletion tombstones and one canonical provider-draft identity per mailbox. Another tab's stale autosave or send cannot pass the current revision. The composer preserves its text on conflict and offers an explicit reload; queued autosaves finish before discard. Failed deletion retains recoverable contents.
- **Ambiguous send protection:** stable request keys, content hashes and owner-scoped receipts serialize competing sends. A confirmed response can be replayed without sending again. An interrupted/uncertain send is held for Sent-folder reconciliation. Only definite rejections can retry the same operation. Sending and reference/cache cleanup remain separate so a post-send cleanup failure does not invite another send.
- **Inline internal staff:** task creation/details/table cells, email-to-task, project managers and client task workflows can add a persistent staff-only record under existing admin/manager team authorization. This does not create an Auth identity, membership, password, invitation or permission grant. Users shows these records separately and retains them while refreshing actual memberships. Explicit user invitation remains its own operation.
- **Named custom colors:** native color selection/preview, validated names/hex, duplicate checks, organization-level `business_options` storage, task/client/detail reuse and task color filtering. Built-in and assigned color IDs remain unchanged; choices survive after their last task disappears.
- **Task table access/usability:** an **התאמת טבלת משימות** dialog directly reuses existing shared width/visibility/custom-column controls and personal grouping/density controls. Explicit saved layout preferences are preserved.
- **Calendar time changes:** synchronization dependencies now include due time, canonical deadline, deadline timezone and the organization timezone. Calendar completion dispatches a Calendar-only event so it cannot force a Gmail refresh outside the two-hour/manual cadence.
- **Google refresh request lifetime:** pending OAuth requests are not shared across Worker invocations. Other requests can observe completed results while using their own bounded waits. An abandoned owner cannot leave later requests attached to its I/O. Existing refresh-storm and error classification tests remain in force.

The candidate introduces no new hosting service, OAuth scope, authentication provider or AI provider. It uses the existing Worker, Supabase project and approved rewrite infrastructure.

## Authentication findings and verified evidence

The November 30 investigation is retained in [the authentication incident report](authentication-incident-2026-11-30.md). It reproduced a Worker public-configuration failure followed by silent frontend fallback to the dead `qvunspguudkhwgbjvvuf.supabase.co` project. The browser received DNS failure, not a Supabase invalid-password response. Reloading against the active `evnlggpetexwpnjxtxya` project restored Udi's session without changing a password. A real workerd regression also reproduced pending configuration I/O crossing request lifetimes. Current code keeps configuration reads request-local and fails closed rather than sending credentials to a fallback project.

For this audit, **17/17 authentication browser scenarios** and **16/16 live disposable QA authentication checks** passed before implementation. Coverage includes unchanged passwords across repeated login/logout, wrong-password rejection, process restart, concurrent tabs/sign-ins, token expiry/rotation, temporary failures, protected routes, membership resolution, developer-only admin denial and cross-organization denial. Existing human identity/profile fingerprints remained unchanged after QA cleanup. No human password was retrieved or reset.

`/api/admin/config` remains developer-only; normal frontend capability discovery uses `/api/auth/context`. Google failures stay separate from the CRM session. The earlier Gmail 409 corresponded to reconnect-required provider state; it is not proof of excessive polling. At a later read-only baseline in this audit, Udi's connection was working: Inbox and Sent each loaded 20 rows and the unread badge showed 26 with no mailbox error. Historical `MaxListenersExceededWarning`/ObjectMultiplex evidence in the incident report points to a Chrome extension content script, not RAMENG code. This is not a claim that every historical password report had one cause.

## Gmail, KV and Google integration findings

Minute mailbox/unread/conversation polling was already changed in `097a05d`; that setting is preserved. Visibility/online/focus handling does not bypass the due time. Draft autosave is separate from mailbox refresh and remains tied to actual editing, with bounded retries. New draft bodies and send receipts use the existing database rather than repeatedly rewriting a large KV key. Unchanged legacy draft writes, independent cron schedules, request coalescing, error-report deduplication and bounded provider retries remain covered.

A sanitized production baseline tail captured a successful request using **2 KV reads and zero writes/list operations**. Offline daily load tests model an empty-queue synthetic workload, not total customer traffic or a guarantee about the provider's daily allowance. Pending provider coordination never reuses another invocation's network promise; a short owner lease can permit recovery with another refresh, and waiting is bounded.

Current Drive UI reports that a linked folder is deleted or unavailable to the signed-in account. Existing-folder read-only/protected settings and actual Google capability checks also legitimately restrict write/sharing actions. The audit does not replace a client's folder mapping, grant permissions or bypass those safeguards. A client/owner must restore/share the intended folder or explicitly select its replacement. Folder association, nested navigation, revisions, queue retries and sharing controls have automated coverage; their real provider writes require dedicated QA access.

The browser PDF workflow explicitly downloads a PDF for opening in Foxit. The separate desktop bridge is used only when actually exposed by the desktop application; this Chrome audit does not claim to launch a locally installed Foxit. ZIP and Office files use supported download/external-viewer behavior. Upload validation and existing error handling preserve references when a source is missing.

## Original contact data and integrity

The original spreadsheet was available. A read-only run of `scripts/import-original-contacts.mjs` reconciled **217 source rows** against **259 existing contacts**, at workspace version **38**: **217 matched; zero added, updated, new projects or new associations; no ambiguity issues**. Contacts without an original project reference remain unassigned. No associations were invented and no client data was reimported or overwritten.

The migration is additive: it extends the business-option family mapping with `task_color`, validates its serialization, and adds private draft/send tables with service-only invoker functions. RLS is enabled and grants are revoked from anonymous/authenticated clients. Worker authentication and area authorization precede every access; table/function grants do not substitute for caller checks. Existing users, memberships, workspaces, storage objects, statuses, professions, templates, folder associations and preferences are not reset.

Pre-migration encrypted backup and final before/after identity/data verification are still required at this checkpoint. Private artifacts and credentials remain outside Git. Only uniquely identified disposable QA records may be removed.

## Security audit and permission boundaries

Udi's Supabase dashboard confirmed the correct `ramcrm` project as healthy. Health Advisor showed zero errors and zero warnings; Security Advisor showed zero errors and 18 warnings about authenticated-callable `SECURITY DEFINER` functions. These are deliberate exposed RPC surfaces that require per-function authorization review, not a reason to remove authentication or apply blanket grants. Their membership/role/organization/project checks and denial paths are covered by the existing RLS and workflow suites. No new definer function is introduced; new mailbox claim/list functions are service-only `SECURITY INVOKER`.

The connected Supabase MCP account and CLI profile cannot access this project (403). Live database inspection is available through Udi's already authorized dashboard; existing encrypted operator credentials support dedicated QA/Auth/REST checks. No connector permissions were expanded to work around this mismatch. The current SQL editor readback confirms all prior migrations through `20261127130137`.

## Verification ledger

Checkpoint results, to be replaced by the final release ledger:

| Layer | Observed result | Scope and limits |
| --- | --- | --- |
| Node unit/endpoint/integration tests | 285/285 passed | Includes 13 new mail/concurrency/request-lifetime cases and all prior tests. |
| New UI workflows | 7/7 passed | Staff persistence/no access, custom colors/filter/deadlines, mobile/desktop draft discard, stale tab, viewer denial and direct table preferences. Synthetic backend. |
| Calendar-only changes | Passed | Time-only/timezone changes trigger Calendar sync and do not trigger extra Gmail reads. Real frontend modules, intercepted provider responses. |
| Authentication browser | 17/17 passed | Actual Supabase SDK against controlled responses, including process restart and concurrent tabs. |
| Authentication live baseline | 16/16 passed | Dedicated users/organizations in the existing backend; existing human identity/profile integrity checked. |
| Database | Passed | Setup/all migrations, business options, RLS, report/feedback workflows, draft tombstones/claims/provider identity/send keys and concurrency. Disposable PostgreSQL. |
| Original spreadsheet reconciliation | Passed, zero writes | 217 source contacts matched current persisted data. |
| Broad Chromium/WebKit suites | Running/retest required | Initial concurrent run had startup-timeout failures; focused reruns/final serial results must be recorded, not counted as clean full passes. |
| Edge, build, Worker bundle, public smoke | Pending final run | Installed Edge will use isolated test data. |
| Staging / production deployment | Pending | Existing deployment scripts/profile and shared backend; no new environment services. |

## Explicit remaining dependencies

1. **Execution tracking:** existing plan opening, file versions and report controls exist, but no separate tracking-record fields/transitions/plan-revision contract exists in the supplied specification or repository. The client was asked for those details. A separate module is not marked complete or replaced by a misleading plan label.
2. **Meeting recordings, transcription and extracted tasks:** current meeting notes, selected tasks, photos, history and reports are supported. An agreed recording/transcription/extraction workflow and approved provider were not supplied; clarification was requested. No undefined template or unapproved paid AI service was invented.
3. **Provider mutation acceptance:** actual send/reply/forward/trash/draft deletion, external notification delivery, Calendar event mutations and Drive writes/sharing need disposable Google QA data/accounts. Read-only Udi mailbox checks do not prove these operations. The checklist makes each effect explicit; no messages were sent to real client contacts.
4. **Unavailable Drive folder:** the intended owner's folder/access needs restoration or an explicit replacement choice; existing mappings remain intact.
5. **Physical-device/client acceptance:** WebKit emulation is separate from a physical iPhone Safari test; actual Foxit desktop-bridge launch and visual/recipient RTL acceptance remain manual.

## Deployment and rollback

The established workflows are `npm run deploy:staging` (Worker version preview) and `npm run deploy:cloudflare` (lint/tests, retained public assets, production build, locked Worker dependencies and `--profile rameng --keep-vars`). Staging shares the existing backend, so writable checks use an isolated QA organization rather than real client tasks.

Before any migration, back up existing data in DPAPI-protected storage. Apply the tested additive migration and verify grants/readback. Final preview/production must match the intended frontend commit and Worker version, pass deployed-byte/public/auth/security smoke checks, and have sanitized logs reviewed. Current pre-audit production is frontend `097a05ddbfa8`, Worker `1336571d-52c3-4600-8413-6259e11f1ea3`.

For an emergency code rollback, inspect `wrangler rollback --help`, then use the established profile and that pre-audit Worker version. Do not restore old CONFIG, the dead Supabase URL, historical credentials or an old whole-workspace snapshot. Leave the additive tables and their data intact. The old frontend does not expose the new database draft store or custom-color UI; a rollback may temporarily make those features inaccessible, so prefer a forward fix and retain encrypted new-state backups. Do not drop the mailbox tables as a rollback step.

The final report must record the exact application commit, subsequent documentation-only commit if any, migration identity, Worker versions/URLs, CI run, tests, logs, live data checks and QA cleanup. All unresolved items keep their real status in the matrix and [manual checklist](manual-qa-checklist.md).

## Primary references

- [Gmail draft listing](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/list), [draft retrieval](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/get), [permanent draft deletion](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/delete).
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [per-function advisor guidance](https://supabase.com/docs/guides/observability/advisors).
- [CodeCrafterCRM reference commit](https://github.com/lionsgrandson/CodeCrafterCRM/tree/4fb645870eb4ae20bd6eff3e9cf70babaf88c28b).
