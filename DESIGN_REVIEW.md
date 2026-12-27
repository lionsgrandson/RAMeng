# Engineering control center — implementation review

Review branch: `codex/engineering-design-review`, based on main `39269f8` (inbox loading and Drive recovery). Isolated checkout: `C:/Users/moshe/Documents/websites/RAMeng-design-review`. Original checkout was clean and remains unchanged. No production deployment, client communication, external provider write, schema, authentication, permission, data model or integration change was made.

## Running preview

Local synthetic preview: http://127.0.0.1:4225/?qaTasks=12#app?page=overview

The existing `tests/qa.config.mjs` replaces backend/runtime/API modules with isolated fixtures. The visible QA banner identifies synthetic data. No new product capabilities or fake production counts were added. To restart: `node node_modules/vite/bin/vite.js --config tests/qa.config.mjs --port 4225` from this worktree. Production `vite.config.ts` is unchanged.

## Inventory and design changes

Existing routes include overview, projects/project workspace, tasks/subtasks, inbox/project mail, calendar, files/Drive, reports/meeting summaries, contacts, settings and user management. Current main includes later task-calendar synchronization and direct task access work; older audit gap lists must not be used as current feature inventories.

- Shared screen-only design layer: navy sidebar at 224px, blue actions, quieter surfaces, subtle borders, focus indicators, clearer headings, status colors and more readable filters. Existing logo retained; no external font fetch added.
- Projects: compact aligned desktop rows with name/address, actual status, actual manager, open-task count and actual target date; missing manager/date states are explicit. On narrow screens the same keyboard-accessible project buttons become stacked cards with field labels. Existing search, all filters, clear action, create form and row navigation remain.
- Overview: existing real metrics/actions retained. Attention list appears first; project rows fit the available column. The decorative progress track is omitted from dashboard project rows; stored project progress remains editable in project detail.
- Project detail: existing summary default and tabs retained, with shared header/surface/form styling. Task editing, save feedback and context remain the existing flows.
- Tasks: dynamic columns, existing table controls, task/subtask editing and permissions retained. Denser desktop styling and larger mobile form controls/focus targets apply without changing status behavior or notification triggers.
- Mail/documents/calendar/reports: shared visual styling and explicit error/success colors apply to existing layouts. No new mail automation, three-pane routing, calendar mode, document state or provider capability was invented.
- Report printing: all new CSS is inside `@media screen`. Approved report/PDF print styling and exported summary HTML were not changed.

## Verification

- Production TypeScript/Vite build passed (existing large-chunk advisory remains).
- All 338 unit/regression tests passed. Initial attempt lacked Worker dependency resolution in the new checkout; resolved using the existing local Worker dependency directory and reran successfully.
- All 93 existing isolated Chromium browser scenarios passed, including existing navigation/search/filter workflows, task editing, save failures, permissions, inbox threads, file replacements, report columns/photos/PDF, project search and task-calendar synchronization. These use fixture provider responses and are not real Google writes.
- 35 additional screen/overflow checks passed across overview, projects, tasks, mail, calendar, files and reports at 360/390/430/768/1440px. Project-detail screenshots/overflow checks were also taken after opening a project at each width. No document-level horizontal overflow or page runtime errors in these checks.
- Screenshots visually inspected for desktop project list, overview and mobile task/project-detail layouts. A desktop dashboard overflow and a legacy `!important` gallery rule were found and corrected during this review.
- Full screenshots: `artifacts/design-review/`; scenario evidence: `artifacts/design-review/results.json`; existing browser results: `design-browser-results.log`; unit results: `design-test-results.log`.
- Tests do not establish exhaustive screen-reader behavior, every color-pair contrast measurement, all keyboard flows, physical one-handed device usability or client format approval. Existing browser keyboard/modal scenarios passed; touch sizes were improved but not exhaustively certified.

## Review choices and remaining design work

- The palette is proposed, not approved brand identity. Existing locally available Arial/Hebrew fallback is used rather than installing/fetching a new font; a licensed local Heebo/Assistant asset can be considered after review.
- Existing navigation and landing behavior remain. Confirm last-project versus overview landing and whether discipline is always required in task lists.
- Mobile retains all existing filters. This is functionally safe but still vertically dense; a dedicated filter disclosure is a next design iteration, not a removed capability. No unsupported bottom navigation was introduced.
- The desktop project list is a visual column layout composed of existing accessible row buttons, rather than a new sortable table widget. No unsupported sorting or fake updated timestamp was added.
- The dashboard retains existing action/urgent semantics and factual data, rather than adding invented KPI filters or changing what the backend classifies as urgent. A more extensive agenda/action layout requires a further UI review.
- Existing mail/editor layouts remain; shared styling is not a new three-pane mail architecture. Likewise existing calendar modes remain.
- This is a working initial design review, not a claim that every proposed brief detail is finished. Further layout work above should follow Moshe/Udi's review of the four core screen screenshots.
- AI/automatic meeting analysis remains excluded. No business-scope expansion is part of this branch. Genuine business scope gaps must be assessed against current main and the agreed seven-section scope, not the broader May proposal.

## Screenshots to review first

- `artifacts/design-review/overview-1440.png`
- `artifacts/design-review/projects-1440.png`
- `artifacts/design-review/project-detail-1440.png`
- `artifacts/design-review/tasks-1440.png`
- `artifacts/design-review/projects-390.png`
- `artifacts/design-review/project-detail-390.png`
- `artifacts/design-review/tasks-390.png`
