# Authentication incident investigation and repair — 30 November 2026

## Verified failure and evidence

Investigation used Udi's Chrome profile, identified in the native window as `אודי (r-eng.co.il)`. The existing login screen displayed a generic Hebrew login failure. Submitting the already-populated form produced OPTIONS/POST requests to `qvunspguudkhwgbjvvuf.supabase.co/auth/v1/token` and Chrome `net::ERR_NAME_NOT_RESOLVED`. There was **no HTTP response and no Supabase invalid-credentials code**. Independent DNS lookup returned NXDOMAIN for that host. The active project `evnlggpetexwpnjxtxya.supabase.co` resolved normally.

At investigation time, production `/api/public-config` returned HTTP 200, `Cache-Control: no-store` and the active `evnlggpetexwpnjxtxya` project. Request ID: `14a8f88a-e95d-4235-a20e-0872c46ab5ea`; Worker version: `79a966bc-f220-45c1-a797-9d63730295ee`; frontend version: `1e0260167622`. Udi's Supabase dashboard independently showed the `ramcrm` project with the active project ID.

Reloading the affected Chrome tab restored Udi's existing session **without changing a password**. Observed responses included active-project `/auth/v1/user` 200, memberships 200, `get_workspace_state` 200 and Worker integration status 200. The dashboard showed 15 projects and 11 tasks. This establishes a stale/wrong-project client failure, rather than a verified password change.

The source of a repeatable recurrence is `src/lib/runtime.ts`: every public-configuration failure silently returned build-time Supabase credentials. This checkout's ignored `.env.local` still contained the old project. Older deployed builds could therefore switch to the dead project after a network, KV, HTTP or JSON failure. A client retains that selected project until reload. Controlled regressions now reproduce those failure classes and verify that credentials are never sent to the fallback project.

The complete sequence was subsequently reproduced live in a fresh Udi-profile tab on the old production version: `/api/public-config` returned **HTTP 500**, request `f4f73548-0955-4445-89bb-7f37eff26026`, followed by repeated requests to the dead project's token endpoint and a stuck authentication startup. Another correlated request, `0fc55a72-e73b-41a7-9902-132680161bee`, returned `internal_error` and `dependency: worker`. A sanitized Wrangler tail reported **zero KV operations** for that failed invocation. This was not a KV quota rejection.

The Worker also kept pending read promises in a module-level map keyed by the long-lived environment. An abandoned invocation could leave later invocations attached to its unfinished I/O. A real **workerd/Miniflare** regression reproduces a stuck later request with the prior committed source; with request-scoped coalescing, the next invocation independently returns the current configuration. Node regressions separately verify that a hung invocation cannot block its successor. Cloudflare documents the request ownership of I/O and the hazards of canceled promises in its [Workers error reference](https://developers.cloudflare.com/workers/observability/errors/). The production zero-read failure is consistent with this pending-read path; the old Worker's sanitized logs do not retain the original exception message, so that exact runtime message is not claimed as captured.

The two repaired defects form the observed failure chain: failed Worker configuration loading, then silent selection of a dead authentication project. We have no evidence that passwords spontaneously changed or that every historical report had this one cause.

## Scope and historical findings

- The runtime choice is shared by every account using the same frontend; it can therefore affect multiple users independently of their password.
- A recovery link/reload can initialize the client against the current project and make a password reset appear to fix the incident. The observed recovery needed only reload. The reason for each previously reported temporary reset success is not established.
- Historical recovery tooling and release records show a controlled move from the dead project to the active project. Recovery records explicitly state that password hashes were unavailable. This investigation did not rerun recovery, recreate existing identities, restore old workspace snapshots or change existing users' passwords.
- The reported `/api/admin/config` 403 was reproduced with a valid CRM session. It was an expected developer-only denial used unnecessarily as a frontend capability probe. The new `/api/auth/context` returns only verified developer status and does not retrieve admin settings.
- Gmail `/changes` 409 was reproduced while Supabase `/user` and CRM workspace access succeeded. Google reconnection is independent of CRM authentication; no Google reconnection was performed in this incident.
- `MaxListenersExceededWarning` and ObjectMultiplex warnings had `chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/contentscript.js` as their source. They were not application code.
- Worker KV reads now coalesce **within an invocation**, retaining no cross-invocation configuration I/O or cached authorization decisions. Public config and HTML/version responses bypass browser caches. KV exhaustion could also trigger the unsafe frontend fallback; it now produces a retryable configuration failure. No authentication bypass or stale authorization cache was added.
- Repository search found password changes only in the explicit frontend password-setting operation. Worker profile updates send `user_metadata` only; existing-user invitation, membership, permissions, scheduled Google jobs and database migrations do not set passwords. Restore tooling creates only missing identities, requires an empty target workspace, and is not called by deployment or cron.

## Implemented repair

| Area | Result |
| --- | --- |
| `src/lib/runtime.ts` | Deployed builds exclude build-time Supabase credentials and require current, valid public configuration. Requests use no-store and a 10-second deadline. Local fallback requires explicit development-only opt-in. |
| `shared/authConfiguration.js` and declaration | Reject server-secret keys, legacy service-role keys, malformed legacy keys and legacy public keys for another project before public exposure. |
| `src/lib/backend.ts` | Login/reset preflight current configuration and stop before submitting credentials if the project/key changed. Reuse one auth client, stop old refresh timers on replacement, retain stored sessions on temporary validation errors, and leave RLS/Worker validation in force. |
| `src/App.tsx` | Show a retryable startup error, prevent an older startup result from overriding a later auth event, and use verified capability status. |
| `src/components/AuthSetup.tsx` | Use the successful sign-in result directly, removing the redundant post-login user request. |
| `src/lib/authErrors.ts` | Distinguish credentials, unconfirmed email, expiry, rate limiting, network, service outage and configuration errors. Emit sanitized correlation IDs, timestamp, app version and category; never provider messages or credentials. |
| `worker/src/index.js` | Add authenticated minimal auth context. Refuse project switches through stale admin forms. Validate changed public keys against the current project's Auth service. Preserve developer authorization. |
| `worker/src/kvDiagnostics.js` | Keep pending reads within one invocation, so abandoned request I/O cannot poison later configuration reads. Classify known expired request-context errors without logging raw exception messages. |
| Tests, package scripts and CI | Add authentication unit and real-SDK browser lifecycle suites. Live checker uses disposable QA accounts and isolated organizations, verifies existing identity/profile integrity and cleans up only its own records. |

No database migration, production credential change, Supabase Auth configuration change, RLS relaxation or organization-isolation change is required. Deployment preserves existing Worker variables and secrets.

## Local release verification

- TypeScript/lint and frontend build passed. The existing bundle-size advisory remains.
- Complete Node suite passed: **272/272**, including **25 authentication tests**. The additional real-workerd regression demonstrates the prior failure and repaired behavior.
- Authentication browser suite passed: **17/17**, using production auth modules and the actual Supabase SDK against intercepted synthetic provider responses. Covers admin/viewer/external login, wrong passwords, repeated unchanged passwords, logout, reload, a real persistent Chromium process close/reopen, concurrent tabs and sign-ins, simulated expiration, refresh rotation, expired cached-token recovery, temporary refresh/service/Worker failures, stale config and organization errors.
- General browser suite: **93/93**. Dropdown/mobile suite: **87/87** across desktop Chromium, mobile Chromium and WebKit. Project communication suite: **9/9**. Production feedback suite: **8/8**.
- Integration-status and new-incident browser resilience suites passed. Offline KV consumption regression passed. Independent Worker status bursts correctly count their own KV reads (500 versus the 500-read older baseline); the former cross-request promise shortcut is intentionally removed. Browser coalescing still sends one request for 25 concurrent status consumers. Cron write/list savings and unchanged-draft write suppression remain verified.
- Disposable PostgreSQL applied setup and all migrations, exercised organization/RLS and permission policies, 50 business-option assertions, feedback workflows and three concurrency scenarios. Passed.
- Worker bundle/dry run passed. Dependency audit results are recorded in the final release verification below.

Recent commits `bf1d422`, `1d37abf`, `2929d60`, `304fb3f` and `1e02601` were inspected. They add project profession filtering, authenticated owner-scoped draft deletion and Gmail polling shutdown on reconnect-required errors. They do not modify Supabase passwords or session storage and remain in this release. General correspondence/calendar and project workflows were exercised; no working feature was reverted.

## Rollback

The pre-incident deployment is Worker version `79a966bc-f220-45c1-a797-9d63730295ee`, frontend `1e0260167622`. Roll back code only with the repository's `rameng` Wrangler profile (inspect `wrangler rollback --help` before execution). **Do not restore old CONFIG, the dead Supabase URL, historical users or a historical whole-workspace snapshot.** Code rollback reintroduces the unsafe fallback, so prefer a forward repair. Preserve current Supabase URL, public key, server secret, memberships and workspace data. No schema rollback is necessary.

If a code rollback is required, the verified command shape is:

```powershell
node worker/node_modules/wrangler/bin/wrangler.js rollback 79a966bc-f220-45c1-a797-9d63730295ee --config worker/wrangler.toml --profile rameng --message "Authentication incident code rollback"
```

This command was inspected, not executed.

## Exact manual QA

1. Use Udi's Chrome profile. Save/close any unsaved composer or form before reloading the production page.
2. Confirm `/app-version.json` matches the application commit listed in the final verification. Confirm `/api/public-config` names the active project; do not copy keys or tokens into reports.
3. Confirm the existing session loads the dashboard and a project. Use dedicated QA accounts for logout/login checks; repeat the same unchanged password and verify an incorrect password is rejected.
4. Reload, open a second tab, close/reopen the QA browser, and confirm session persistence. For expiration checks, run `npm run test:auth-browser`, which advances the test clock instead of waiting overnight.
5. In isolated QA data, update a name, permissions and membership, then repeat login with the unchanged password. Invite an existing QA identity and confirm its password still works.
6. Confirm ordinary users receive 403 for admin settings while remaining signed in, and that an unconnected Google account produces a reconnection message without logging out of CRM.
7. Disconnect the test browser network, attempt login/config initialization and confirm actionable network/configuration errors. Restore connectivity and retry. Do not clear browser storage or reset a password to resolve a transport failure.

## Remaining limits and prevention

No overnight-duration test is claimed. Time-dependent failures are simulated locally and refresh rotation is additionally checked against the live provider. No real user's plaintext password was requested or retrieved, so unchanged-password tests for existing human users require their own manual entry; Udi's existing session was verified directly before deployment. Provider audit history and external jobs outside this repository are not fully audited. The initial pre-investigation event was not retained; a later full HTTP-500-to-dead-project reproduction was captured during this investigation.

The post-deployment desktop check in Udi's profile was stopped by the user with Escape, and no further Computer Use was performed. A separate disposable QA production-UI attempt timed out waiting for the logged-in screen. Its QA organization had no initialized workspace, while production RLS deliberately forbids direct authenticated workspace inserts. The operator checker now initializes its isolated workspace through the server credential, and authenticated workspace reads pass for all roles. The UI attempt is **not counted as passed** and a final interactive production UI retry remains unverified. Local/CI browser tests passed, and live provider/Worker authentication checks passed independently. Actual new-invitation email delivery and real-user password-reset emails were not sent; the recovery test used a generated recovery link for a disposable QA identity.

Staging uses the established Worker version-preview workflow and shares existing bindings; disposable organizations isolate QA writes. It is not a separate production-data clone. Browser sessions loaded before this repair need one saved-work reload to acquire the new code. Server-side session validation and database RLS remain authoritative throughout.

Prevent recurrence by keeping credentials out of deployed fallback bundles, retaining these authentication suites in CI, using a controlled backed-up workflow for project cutovers, treating configuration/network failures separately from bad credentials, and verifying the expected active project during every staging/production smoke check.

## Final deployment verification

- **Application commit:** `900ef392e4f9669bbd2d2e2577a55fa5f3d7466b`, following `073bb148c4c93f028952d2b755ee44047e2181d0`. Both were pushed to `main`. A subsequent report/operator-fixture-only commit does not change deployed application bytes.
- **GitHub CI:** [run 46516483211](https://github.com/lionsgrandson/RAMeng/actions/runs/46516483211) completed successfully. Every step passed: TypeScript, 272 Node tests, KV workload, Worker syntax, production build, real-workerd regression, dependency audit gate, disposable PostgreSQL workflows, general browser tests, status resilience, authentication lifecycle, new-incident resilience, dropdown/mobile workflows, mail/task compatibility and project correspondence/calendar tests.
- **Staging:** `https://staging-rameng-crm.rameng-crm-worker.workers.dev`, Worker version `d236f9a8-78e7-4382-87ed-abf54761d5ef`, frontend `900ef392e4f9`. Established `npm run deploy:staging` workflow completed. **33/33** final deployed-byte/public/security smoke checks, **16/16** live authentication checks and **10/10** bounded concurrent/warm public-configuration requests passed. The earlier first-fix preview also passed its 34 smoke checks and 16 live checks before the request-lifetime fix was added.
- **Production:** `https://rameng-crm.rameng-crm-worker.workers.dev`, Worker version `c4182c30-6eb7-45c6-9214-c4bca1599e2c`, frontend `900ef392e4f9`. Established `npm run deploy:cloudflare` workflow passed lint, all 272 Node tests, retained prior public assets, built the frontend, installed locked Worker dependencies and deployed with `--profile rameng --keep-vars`. Existing bindings, secrets and all three schedules were retained. **33/33** final deployed-byte/public/security smoke checks and **10/10** bounded concurrent/warm configuration requests passed.
- **Production live authentication:** **16/16** provider/Worker checks passed with disposable admin, viewer and external identities. Includes repeated unchanged-password login, wrong-password rejection, logout/login, refresh rotation and concurrent refresh, protected endpoints, developer-settings denial, cross-organization denial, authenticated workspace reads, existing-user invitation without credential changes, QA recovery callback/password update, profile changes and membership-permission updates. The recovery test changed only a newly created disposable QA password. No human user's credentials were reset.
- **Deployment continuity:** A disposable QA identity authenticated before the production rollout. After rollout, sequential assertions verified its original token with Supabase and the new Worker's auth-context endpoint, and successfully refreshed its session without a password change. The subsequent UI attempt failed as described above, so the combined API/UI operator run is not reported as a wholly passing run. All records from that run were removed.
- **Existing users:** Before/after fingerprints of IDs, creation times, emails, confirmation times, user metadata and app metadata matched for all **four** original identities. Each live checker removed its three QA identities and both isolated organizations; the continuity run removed its own additional QA identity and organization. No original user was deleted, recreated, renamed or re-permissioned by this work. Password hashes were neither read nor exported.
- **Database/infrastructure:** No migration or production Auth-setting/credential change was made. Worker public configuration continues to use the active Supabase project; the successful live existing-user invitation also verifies that the server's administrative credential works against that project.
- **Dependency risks:** The high/critical audit gates passed. Local audit still reports two moderate frontend findings and seven moderate desktop-tooling findings; Worker audit reports zero vulnerabilities. No unrelated dependency upgrade was bundled into this authentication repair.

Sanitized machine-readable evidence is retained locally under ignored `artifacts/audit`: `authentication-browser.json`, `authentication-live-staging.json`, `authentication-live-production.json`, `authentication-staging-warm-requests.json`, `authentication-production-warm-requests.json`, and the dated `auth-staging-final`/`auth-production-final` smoke files. No passwords, bearer tokens, refresh tokens or server keys are included in these evidence files.
