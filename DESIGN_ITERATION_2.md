# Design review — iteration 2

Branch: `codex/engineering-design-review`; isolated worktree `C:/Users/moshe/Documents/websites/RAMeng-design-review`. This iteration builds on `0a0fe08`. It changes frontend presentation and test fixtures only. Original checkout, production, database, auth, integration code, notifications and approved report output remain untouched.

Preview: http://127.0.0.1:4225/?qaDesign=1#app?page=overview

The new opt-in fixture scenario contains 30 synthetic projects, 120 tasks with varied existing statuses/dates and five upcoming local events. It uses existing data types only, never provider writes. Ordinary fixture scenarios are unchanged unless `qaDesign` is explicitly requested. The preview displays the isolation banner.

## Concrete changes

- Mobile project detail: project name/address/manager/status now precede actions. Secondary project actions, including delete with its original confirmation and permission condition, are disclosed under **פעולות פרויקט**. Full desktop tabs remain; mobile uses a labeled native selector with every permitted destination. Open tasks and their board action precede the compact 2×2 metrics grid. The next-task button is checked to appear above 850px at 360/390/430px widths; screenshot evidence shows the actionable task itself.
- Project list: search/status remain visible. Other existing filters are grouped under **מסננים נוספים**, with an active count. Values remain mounted and persist when collapsed; clear is accessible outside the disclosure. Browser QA exercises keyboard opening, filtering, collapse/value retention and clearing.
- Task filters: native disclosure preserves all existing controls and values; starts collapsed on phones and expanded on larger viewports. A selected task has a compact mobile title/project/due/status panel using the existing status handler and permission. The project-summary task action scrolls to it on phones. Assignment and notification behavior is unchanged.
- Dashboard: one dominant new-task action, alternatives under **פעולות נוספות**. Compact neutral metrics retain existing destinations/counts. Action rows include actual project/owner/status/date. A local-events agenda uses existing data and explicitly says when no local events exist, linking to the connected calendar rather than claiming Google has no events. Projects/agenda occupy the secondary desktop column; long project lists have their own bounded scroll area.
- Visual hierarchy: installed OS Segoe UI/Tahoma/Arial sans fallback, neutral logo surround, navy selection and blue focus states. Legacy gallery styles no longer override project rows. Print/export CSS is unchanged.
- Mail: the six short/landscape reply scenarios caught an obscured Send target after control sizing changed. The short-phone composer now keeps its three existing actions compact and visible. No mail handling logic changed.

## Verification

- All 338 unit/regression tests passed after adding a server-render-safe default for the new filter disclosure.
- Production TypeScript/Vite build passed; existing chunk-size advisory remains.
- 35 responsive route checks, plus project detail checks, at 360/390/430/768/1440px. Each includes screenshot, page runtime error collection and document-overflow check. Mobile project next-task visibility, secondary delete access, project section switching and opening the selected-task panel/changing status are exercised.
- Keyboard: advanced-filter summary opens with Enter. Existing full-suite modal/focus tests also remain applicable. Native selects/details retain browser semantics.
- Six targeted reply tests passed at 320×568, 390×664, 390×360, 768×600, 1366×650 and 1920×600, verifying Send remains in the viewport and is the hit-tested element before/after long content.
- The customer-search browser test now explicitly opens the new filter disclosure before using the original field. Its existing filtering/clear assertions are retained.
- All 93 existing browser scenarios passed in the final full rerun: `design-browser-iteration2.log`.
- Logs: `design-unit-iteration2.log`, `design-build-iteration2.log`, `design-mail-targeted.log`. Images and responsive results: `artifacts/design-review/`.

## Review evidence

Core desktop: `overview-1440.png`, `projects-1440.png`, `project-detail-1440.png`, `tasks-1440.png`.

Core mobile: `project-detail-390.png`, `task-action-390.png`, `projects-390.png`, `tasks-390.png`. Equivalent 360/430px and tablet screenshots are included. Mail/files/calendar/reports screenshots are also captured at all five widths. These are synthetic examples, not customer data.

## Limits and decisions

- Automated axe WCAG 2 A/AA and 2.1 AA checks cover overview, projects, project detail and tasks at 390/1440px. Legacy contrast failures in notification counts, task/project tabs and secondary project text were corrected. Full screen-reader and physical-device certification are not claimed. The detailed scan evidence is `artifacts/design-review/axe-results.json`. To reproduce, install `axe-core` in the ignored `artifacts/design-a11y` directory and run `tests/design-a11y.mjs` while the isolated preview runs on port 4225.
- Dashboard KPIs deliberately retain supported existing filters. It does not label an unrelated urgent filter as an exact overdue/today/waiting filter or invent project health scores.
- Agenda is based on actual local workspace events, with an explicit calendar link for the existing connected provider view. No new background synchronization was added.
- Files, reports and calendar retain their existing layouts/operations with shared responsive styling. This iteration does not pretend those modules received entirely new editors or provider capabilities. Mail gets the actual short-viewport interaction correction described above.
- Palette, discipline-column priority and default landing behavior still need Udi's visual review. No new bottom navigation, new mail architecture or future business feature was introduced.
- AI/automatic meeting processing remains excluded. This change does not expand the agreed seven-section business scope or certify older audit gap lists against the newer checkout.

This document supersedes the initial-review layout limitations in `DESIGN_REVIEW.md` where the second iteration resolves them (mobile navigation/filter density, action placement, dashboard agenda and project actions).
