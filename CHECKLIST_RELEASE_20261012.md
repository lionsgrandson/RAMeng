# Checklist release — 12 October 2026

Production: https://rameng-crm.rameng-crm-worker.workers.dev

## Changes

- Inbox rows distinguish read and unread mail with background, weight and unread indicator; add read-state filtering, compact Gmail-style rows and independent list/thread scrolling. Sender, recipient, subject and preview are searchable.
- Opening email from a project task or the global task table resolves its mailbox-private project association or legacy Gmail task link and loads the full thread. All messages start expanded. A task without an associated thread offers a new composer with an explanatory notice.
- Email-to-task creation associates the conversation automatically after the workspace confirms a successful save, retaining manual retry. The association captures the original task/project/categories to prevent changing controls during save from linking a different task. Linked mail exposes an open-task button.
- Profession/category descriptions explain their role in grouping tasks, email and files. Clearing task/file filters now also clears profession filters (and task grouping).
- Global month and day calendars use the same task-date filter. Start, due and follow-up dates appear in both; project calendars also show all three date types. Dates are calendar days and are not shifted through UTC.
- Project contacts appear in a table with name, role, company, email, phone and relationship. The contact picker has appropriate contact labels.
- Files have plan status, update date and editable version fields. Uploading a replacement increments the version and preserves downloadable previous versions. Long filenames wrap and retain their complete title.
- Browser PDF action downloads a verified PDF for opening in Foxit. The updated Windows client opens private signed PDFs directly in an installed Foxit Reader. Its bridge validates the calling CRM origin, configured storage origin, signed bucket path, PDF signature and a 100 MB limit; it launches a fixed installed executable without a shell.
- Workspace mutation actions now run once outside React's replayable state updater, preventing duplicate revision/audit side effects from interfering with save confirmation.

## Existing capabilities retained

Self-managed categories, external participant invitations and project grants, assignment notifications and background email delivery, restricted external status updates and workspace polling, task assignee/profession filters, configurable task-column order, profession Drive folders and external sharing, direct uploads, project contact links, and project search/client filtering were already implemented. No new database migration or changes to external access rules were needed.

Google Calendar event creation remains an explicit action. The task-date display fixes apply to the CRM calendar; this release does not introduce automatic writes of every task date into Google Calendar.

## Verification

- Production build and 92 regression tests passed. Worker/desktop syntax and diff whitespace checks passed.
- Browser fixtures verified email-to-task automatic association, opening the linked task, reopening its thread from the task table, project contacts table, plan status controls, and a synthetic contractor-account task appearing on 13 October (due date) and 14 October (follow-up).
- Screenshot: `artifacts/checklist-20261012/mail-thread.png` uses synthetic data.
- Replacement-upload browser testing was blocked by the Chrome extension's file-URL permission. No extension settings were changed. Actual Foxit launch and external recipient invitation/status/sharing round trips were not performed on a recipient's machine/account.
- A Windows NSIS installer was built and its packaged archive verified to contain the new PDF bridge. Installer: `desktop/release-foxit-20261012/RAMeng-CRM-Setup.exe`.
- The named business task in the Deborah project was not inspected or modified; its calendar scenario was reproduced with synthetic data.

## Deployment

Frontend and Worker were deployed together through the existing authenticated Cloudflare profile. Final Worker version: `1c38a6a5-6945-4d24-b04e-edea559af0c2`. Production returned HTTP 200; its HTML and all initial JavaScript/CSS assets matched the local production build byte for byte. The existing five-minute background schedule was retained.

## Follow-up: complete task-column layout and centralized display settings

The later release `469a8f86-a04a-4873-922b-c849499dfded` replaces the version above. Every task-table column now uses the same persisted layout, including profession/category selection, completion, color, project, actions, and project meeting-selection checkboxes. Context-specific columns keep their existing scope: project selection is shown in global tables, and meeting selection in project tables. They can all be moved in the layout editor. Header and body rendering use the same ordered list, including grouped and empty-state spans.

All task display configuration is under **Settings → Display (הגדרות → תצוגה)**: column order, visibility, labels, widths, custom columns, grouping and density. The old task-board display panel and grouping selector were removed. The task-status configuration previously in that panel is also available in Settings. Column configuration remains shared across the organization; grouping and density are scoped to the signed-in user and browser. Task category management and business filters remain with the task workflow.

No database migration was required: special columns use the existing task-column JSON layout and existing task permissions. Defaults are derived without writing on load, preserving existing custom columns and data; a settings edit saves the complete layout.

Verification: 94 regression tests and production build passed. Tests cover movement of every special column, immutable/default normalization, persistence of layout metadata, and matching headers/row controls in global/project contexts. Browser QA ran in Udi's `r-eng.co.il` Chrome profile with synthetic fixtures, verifying all special-column controls, reload persistence, compact/grouped display, removal of inline settings, and meeting selection after reordering. On the live Udi account, a category-column move was saved and displayed in the task table; the original visible order was restored afterward. The live Settings → Display page was inspected and left open. Production HTML/initial JS/CSS matched the local build byte for byte; no business tasks were edited during this verification.

### Percentage column widths follow-up
- Replaced pixel width controls in Settings → Display with percentage controls. Resizing redistributes the other columns proportionally to maintain 100%; each table allocates that total among its visible columns.
- Preserved legacy pixel proportions without writing data on load; edited widths persist in `widthPercent`. Task tables use percentage colgroups and fixed layout.
- Build and 95 regression tests passed. Verified resizing in the fixture using Udi Chrome. Production assets match the local build (HTTP 200).
- Deployed Worker version: `1fe97240-b02d-4e13-96e8-1493e8c08e66`.
