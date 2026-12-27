# Task and creation workflow redesign

This iteration replaces the task-page interaction layout rather than only recoloring it. It stays in the isolated `codex/engineering-design-review` worktree. No Worker/backend/schema/auth/permission/integration code changed and no deployment was performed in this iteration.

## Actual staging finding — deployment blocked

The genuine existing staging URL is https://staging-rameng-crm.rameng-crm-worker.workers.dev . It is a `staging` version alias on the production `rameng-crm` Worker, as confirmed by the package staging command and Cloudflare version metadata. Latest annotated staging version inspected: `1d42fb7a-1566-43f3-afcf-5c7861375939`; its public application version is `65fbab6a2fae`. The production public application version read during this review is `f65e48f5fc12`.

Both public config endpoints return `https://evnlggpetexwpnjxtxya.supabase.co`. The staging version also binds the same CONFIG KV namespace `7676674ec22a440d8d946a8fe393775b`, and contains the privileged Supabase secret binding. No secret values were read or printed. Thus this is a code preview of the live backend, not isolated staging data/providers.

Moshe explicitly required isolation before deploying the real application, and instructed us not to substitute the synthetic preview. The redesigned real application has therefore **not** been uploaded to this alias, production, or the rejected audit-preview host. Existing staging remains unchanged. Safely finishing deployment requires separately isolated staging Supabase/config KV/provider credentials or an approved equivalent staging setup; changing these resources/access/billing is outside this UI-only task. No production sign-in or business-data mutation was used to test the design.

Read-only evidence is retained in ignored `artifacts/design-staging/real-staging-versions.json` and `staging-version-metadata.json`. These metadata files are not included in the application build.

## Substantive UX changes

- Task desktop: focused/default columns, with an explicit full-column mode retaining all dynamic columns, ordering, resize and inline edits. Title cells and headings are anchored inside the bounded, keyboard-focusable scroll container. Horizontal controls sit with the table; extra columns scroll inside it. Per-row secondary actions use a disclosure instead of a wall of buttons.
- Task mobile: a separate structured card/list presentation with title, project/parent context, task selection, status, assignee, deadline/follow-up and actions. It uses existing update handlers and permissions. Opening a task retains the existing complete detail/mail flow. Full advanced table editing remains available in a disclosure, so custom fields and ordering are not removed.
- New task/subtask: visible short core form, explicit parent identity, advanced dates/external assignee/custom columns behind disclosure, existing validation, clear cancel/create actions and sticky footer. No automatic external notification is enabled. Opening a fresh form clears stale error/external-contact/profession UI state left by a cancelled form.
- New project: required name/site first, existing client/status/owner/date fields, optional templates/report types/summary columns in a named advanced section, explicit cancel and sticky actions. Existing project model/default inheritance is preserved.
- Filters and utility sections: filters show active count; field values remain mounted while collapsed. Meetings, professions and display tools remain available but daily task work appears first. Desktop/mobile initial filter disclosure is compact; full-column regressions explicitly choose the full table.
- Existing delete confirmation is reused in mobile cards and desktop rows. Existing comments, external assignment and mail actions remain available.
- Fixed a genuine lazy-comment interaction regression exposed by bounded table scrolling: the preview now observes the visible title block rather than an empty placeholder below the clipped viewport. The existing external-comment test verifies loading, author/text and opening its conversation.

## Executed tests and evidence

Baseline: all 338 unit tests passed before changes. The final functional suite passes **338/338 unit tests and 93/93 browser scenarios**. Production build passes with the existing bundle-size advisory. Results are in `task-ux-unit.log`, `task-ux-build.log` and `task-ux-browser-final.log`. Final density styling is additionally checked through the six-width workflow and accessibility runs.

New `tests/ux-workflows.mjs` executes real browser UI actions against isolated fixtures at **320/360/390/430/768/1440px**:

- Empty required project/task validation; cancel without creation; clean reopen.
- Create project with site address; open its task board.
- Reject task time without a date through the existing validation/error path, then correct it.
- Create task and nested subtask; verify parent context, status change and reload persistence.
- Cancel and confirm subtask deletion through the existing confirmation; retain the parent.
- Exercise full extra-column table scrolling and verify the task title stays within its container.
- Assert no page horizontal overflow/runtime errors, with all off-origin traffic blocked.

The opt-in synthetic design workspace has 30 projects/120 varied tasks. No real emails, invitations, calendar writes, Drive writes or other provider actions were made. Existing full-suite scenarios cover filters, search, roles, custom columns, report/PDF/photo behavior, mail/Drive/calendar success/failure simulations and save errors. Provider fixtures are not proof of real integration behavior.

Automated axe WCAG A/AA checks run on overview/projects/project detail/tasks at phone and desktop sizes. These supplement keyboard/focus/RTL/responsive tests; they do not certify every state or physical-device/screen-reader usability.

Screenshots: `artifacts/task-ux/new-project-{width}.png`, `new-task-{width}.png`, `new-subtask-{width}.png`, `board-{width}.png`, `all-tasks-{width}.png`; desktop extra-column evidence: `extra-columns-768.png`, `extra-columns-1440.png`. Workflow assertions are saved in `artifacts/task-ux/workflows.json`; accessibility scan evidence is in `artifacts/design-review/axe-results.json`.

## Remaining review boundaries

The current pass addresses task layout, nested creation, project creation and shared form ergonomics. Mail/documents/calendar/reports/settings/contacts retain their existing business flows and are regression-tested; this report does not claim a complete new editor or every-dialog redesign for each module. No approved PDF/print output format was changed. Udi/Moshe should review the new task cards, focused table and creation screenshots next. The genuine staging isolation issue must be resolved before this application can be published there under the supplied constraints.
