# RAMENG CRM — Full Feature Audit, Implementation, Regression Testing and Production Deployment

**Repository:** https://github.com/lionsgrandson/RAMENG

**Branch:** main

**Design and usability reference:** https://github.com/lionsgrandson/CodeCrafterCRM

**Production:** https://rameng-crm.rameng-crm-worker.workers.dev

## 1. Objective

Perform a comprehensive audit of the RAMENG CRM against every requirement listed below.

Some features are fully implemented, some are partially implemented, some exist but do not work correctly, and others have not been implemented at all.

Your responsibility is to:

1. Inspect the latest repository.
2. Understand the existing architecture.
3. Audit every requirement individually.
4. Identify missing, incomplete, broken or inaccessible functionality.
5. Implement all missing functionality.
6. Repair existing functionality.
7. Improve usability.
8. Run automated and browser-based tests.
9. Push all changes to main.
10. Deploy to staging and production.
11. Verify the actual live deployment.
12. Produce a detailed implementation report and manual QA checklist.

This is an implementation task, not a research-only or planning task.

Do not stop after generating an audit report.

## 2. Mandatory repository audit before implementation

Pull the latest version of main.

Inspect:

- Frontend components and pages.
- Backend endpoints.
- Cloudflare Worker implementation.
- Cloudflare KV usage.
- Supabase Database and Schema.
- Database migrations.
- Authentication and authorization.
- Existing business logic.
- Google integrations.
- Existing automated tests.
- Deployment scripts.
- Recent commits and previous fixes.
- Existing documentation and feature inventories.

For every requirement in this prompt, assign one of the following statuses:

- IMPLEMENTED_AND_VERIFIED
- IMPLEMENTED_BUT_UNVERIFIED
- PARTIALLY_IMPLEMENTED
- IMPLEMENTED_BUT_BROKEN
- NOT_IMPLEMENTED
- BLOCKED_BY_EXTERNAL_DEPENDENCY

Include relevant file paths, components, endpoints and test references.

A feature is not considered verified merely because a component, button, endpoint or Database field exists.

Verify the complete workflow from user interaction through backend processing, persistence and subsequent retrieval.

Reuse working implementations. Do not duplicate functionality unnecessarily.

## 3. P0 — Authentication reliability

Resolve authentication issues before deploying other changes.

Reported behavior:

- Passwords stopped working across multiple accounts.
- Resetting a password temporarily restored access.
- Authentication subsequently stopped working again.
- The root cause has not been established.

Investigate:

- Supabase authentication configuration.
- Frontend and Worker configuration mismatches.
- Password mutation and user provisioning operations.
- Session persistence.
- Refresh-token rotation.
- Duplicate authentication clients.
- Authentication race conditions.
- Organization membership resolution.
- JWT validation.
- Browser storage.
- Stale deployment assets.
- Cloudflare KV exhaustion.
- Authentication rate limiting.
- Password reset callbacks.
- Scheduled jobs that could unintentionally modify credentials.
- Differences between staging and production.

Determine whether credentials are actually rejected or whether authentication succeeds but the CRM subsequently rejects access.

Inspect the following previously reported errors:

- GET /api/admin/config — 403 Forbidden.
- GET /api/google/gmail/changes?historyId= — 409 Conflict.
- GET /api/google/gmail/inbox — 409 Conflict.
- MaxListenersExceededWarning.
- ObjectMultiplex orphaned data warnings.

Determine which errors are related to CRM authentication, Google OAuth or browser extensions.

Prevent unnecessary administrative configuration requests from unauthorized users without weakening authorization.

Ensure Google OAuth failures cannot invalidate CRM authentication.

Do not reset production passwords as a workaround.

Use dedicated QA accounts for testing.

Verify repeated login, logout, browser restart, multiple tabs, password persistence, session expiration and automatic session refresh.

## 4. Gmail and email functionality

### 4.1 Email folders

Verify and implement:

- Inbox.
- Sent emails — דואר יוצא.
- Drafts — טיוטות.
- Correct folder navigation.
- Gmail synchronization for each supported folder.
- Search and filtering.
- Pagination where applicable.

### 4.2 Draft deletion

Users must be able to delete drafts:

- Directly from the Drafts folder.
- From the email composer.
- Without sending the draft.
- Without deleting unrelated messages or conversations.

Provide a clear delete/discard action with confirmation.

Ensure deletion is reflected in Gmail and CRM storage.

Handle:

- Pending autosave operations.
- Concurrent requests.
- Deleted or missing Gmail draft IDs.
- Local drafts not yet synchronized to Gmail.
- Network failures.
- Multiple browser tabs.
- Refreshing or reopening the composer.

Prevent deleted drafts from being recreated by autosave or stale state.

Verify previously implemented draft deletion code before modifying it.

### 4.3 Gmail synchronization

Verify and repair:

- Incoming messages.
- Sent messages.
- Draft synchronization.
- Read and unread state in both directions.
- Mark as unread.
- Trash actions.
- Manual refresh.
- Automatic synchronization.
- Gmail history cursor management.
- Recovery from expired or invalid history cursors.
- Google OAuth reconnection.

Investigate the actual cause of HTTP 409 responses.

Do not assume that 409 Conflict indicates excessive polling.

Differentiate:

- Reconnection required.
- Invalid OAuth credentials.
- Rate limiting.
- Invalid synchronization state.
- Temporary provider failures.
- Application configuration errors.

### 4.4 API and Cloudflare KV efficiency

The project previously exceeded Cloudflare KV daily operation limits.

Audit:

- Gmail polling frequency.
- Duplicate requests.
- Multiple browser tabs.
- Background jobs.
- Integration status requests.
- Configuration reads.
- Draft autosave.
- Error reporting.
- Retry behavior.
- Cache effectiveness.

Reuse existing safeguards where appropriate.

Implement request deduplication, bounded retries, exponential backoff and appropriate caching.

Pause unnecessary requests when authentication or Google reconnection is required.

Avoid unlimited retries and error-reporting loops.

Do not solve quota issues by disabling required functionality.

### 4.5 Email composition

Verify:

- Multiple recipients.
- CC.
- BCC.
- Contact autocomplete.
- Attachments.
- Existing project files as attachments.
- Reply.
- Reply all.
- Forward.
- Email signatures.
- Hebrew RTL alignment.
- Correct email alignment at the recipient's end.
- Draft persistence.
- Sending from projects and tasks.

Ensure replies remain associated with the correct Gmail conversation.

Prevent duplicate sends following ambiguous network failures.

### 4.6 Email interface

Improve the email interface using Gmail as a usability reference.

Requirements:

- Compact email list.
- Clear sender identity.
- Clear subject.
- Distinct read and unread messages.
- Relevant date and attachment indicators.
- Reduced unnecessary metadata.
- Comfortable scrolling.
- Clear selected-message state.
- Easy return to the email list.
- Accessible reply and task-creation actions.
- Correct RTL behavior.

## 5. Email-to-task workflows

Audit and implement the complete workflow.

### 5.1 Create tasks directly from emails

Users must be able to:

- Open an email.
- Select an existing project.
- Associate the email with an existing task.
- Create a new task directly from the email.
- Edit the task title and description.
- Select a profession.
- Select an internal assignee.
- Select an external contact.
- Select a status.
- Select a priority.
- Set a due date and time.
- Save the task without leaving the email workflow.

Preserve the original email association.

Prevent accidental duplicate task creation.

### 5.2 Original email correspondence

Tasks created from Gmail must display the associated correspondence.

The user must be able to:

- Read the original email.
- View the associated conversation.
- Access available attachments.
- Reply directly from the task.
- Continue the correct Gmail thread.
- Navigate between the email and task.
- Access the associated project.

Do not display only a Gmail source label without access to the correspondence.

Preserve mailbox permissions and privacy. Do not expose private email content to unauthorized users.

### 5.3 External task assignment and notifications

Separate internal categorization from external communication.

The user must be able to:

- Associate a task with an external contact.
- Save the assignment internally.
- Avoid automatically notifying the contact.
- Explicitly send the task notification.
- Schedule notification delivery where supported.
- Cancel or reschedule pending delivery.
- See delivery status.

External contacts must not receive access merely because their contact record was selected.

Verify that authorized external users can:

- Open assigned tasks.
- View permitted task information.
- Respond.
- Update permitted task statuses.
- Mark tasks complete.

Administrators must see the resulting updates.

Preserve organization isolation and external user restrictions.

## 6. Dropdowns and reusable business options

Audit every dropdown across the application.

For organization-configurable business values, provide an inline option:

+ הוספת פריט חדש

The user must be able to add an option without navigating to a separate Settings page.

The option must:

- Be validated.
- Be saved persistently.
- Become immediately selectable.
- Remain available after refreshing.
- Remain available after signing out and signing in.
- Be available in other relevant forms.
- Respect organization boundaries.
- Avoid unnecessary duplicates.
- Respect user permissions.

Audit at minimum:

- Task statuses.
- Project statuses.
- Professions.
- Categories.
- Internal assignees.
- External contacts.
- Clients.
- Project managers.
- Priorities where configurable.
- Colors.
- Custom task fields.
- Report categories.
- Report templates.
- Checklist templates.
- Other applicable business dropdowns.

Do not allow arbitrary creation of security roles, system-defined permissions or invalid system states.

### 6.1 Internal assignee — אחראי פנימי

This dropdown was specifically reported as missing the ability to create a new entry.

Audit every location where internal assignees are selected, including:

- Task creation.
- Task editing.
- Inline task table editing.
- Email-to-task creation.
- Project management.
- Relevant report workflows.

Implement inline creation or invitation through the existing authorized user-management workflow.

Distinguish between:

- Contact records.
- Internal staff records.
- Authenticated system users.
- Organization memberships.
- Permission assignments.

Do not automatically grant administrative or other system access when creating an assignee.

### 6.2 Custom colors

The existing color selector was specifically reported as missing the ability to add colors.

Implement:

- Custom color creation.
- Custom color name.
- Visual color picker.
- Color preview.
- Persistent organization-level storage.
- Reuse across relevant selectors.
- Color-based filtering.
- Existing task color compatibility.

Preserve existing assigned colors.

Verify custom colors remain available even when no task currently uses them.

## 7. Tasks and project management

### 7.1 Task management

Verify and implement:

- Task creation.
- Task editing.
- Task deletion.
- Additional tasks.
- Subtasks where supported.
- Task status updates.
- Task completion.
- Task reopening.
- Task archiving.
- Internal assignees.
- External contacts.
- Priorities.
- Professions.
- Custom colors.
- Custom fields.
- Comments.
- Attachments.
- Due dates.
- Due times.
- Follow-up dates.
- Project associations.
- Bulk actions where supported.
- Hebrew-header CSV task import.

### 7.2 Due date and time

Every task creation or editing workflow must support a due date and time.

Audit:

- Main Tasks page.
- Project task creation.
- Inline task editing.
- Task details.
- Email-to-task creation.
- Calendar-related workflows.

Ensure consistent timezone handling using the organization's configured timezone.

Test date-only tasks, timed tasks and daylight-saving transitions.

### 7.3 Professions

Professions must be reusable business categories, distinct from individual tasks.

Examples:

- אדריכלות
- אינסטלציה
- חשמל
- מיזוג אוויר
- אלומיניום

These are examples, not the complete client-approved list.

Preserve existing professions and import additional client-provided professions if available.

Users must be able to:

- Create professions.
- Associate professions with projects.
- Associate professions with tasks.
- Assign professions during email-to-task creation.
- Filter tasks by profession.
- Filter projects by profession.
- Use professions in applicable project reports.

### 7.4 Project filtering

On the All Projects page — כל הפרויקטים — verify:

- Search by project name.
- Search by client name.
- Search by address.
- Filter by client.
- Filter by profession.
- Filter by status.
- Filter by project manager.
- Filter by relevant dates.
- Combined filters.
- Clear all filters.

Profession filtering was previously requested and partially implemented. Verify the latest code and actual behavior.

Define filtering semantics consistently with the existing project-profession data model.

### 7.5 Project contacts

The client provided an Excel spreadsheet containing contacts associated with individual projects.

Verify the original spreadsheet mapping if the file is available.

Contacts must not be treated exclusively as a generic global contact list.

Verify:

- Each contact is associated with the correct project or projects.
- Projects display their complete contact lists.
- Relevant project contacts appear in task assignment.
- Contacts can be added directly from project workflows.
- Existing associations are preserved.
- Duplicate contact records are avoided.

If the original spreadsheet is unavailable, do not invent associations or overwrite existing production data.

## 8. Task interface redesign — CodeCrafterCRM reference

Inspect the actual CodeCrafterCRM repository:

https://github.com/lionsgrandson/CodeCrafterCRM

Review its:

- Task pages.
- Task cards.
- Tables.
- Filters.
- Search controls.
- Task editing workflows.
- Project workspaces.
- Modal layouts.
- Data density.
- Responsive behavior.
- Navigation.
- Action placement.
- CSS and design patterns.

Use CodeCrafterCRM as a concrete usability reference, not merely a general design suggestion.

Adapt RAMENG's task interface to achieve a similar level of efficiency.

Requirements:

- Compact task tables.
- Reduced wasted whitespace.
- Clear visual hierarchy.
- Important information immediately visible.
- Fewer unnecessary clicks.
- More accessible task actions.
- Clear task status indicators.
- Visible assignees and deadlines.
- Efficient search and filtering.
- Better inline editing.
- Compact task creation forms.
- Compact task details.
- Clear email and task associations.
- Better responsive behavior.
- Consistent Hebrew RTL support.

Preserve RAMENG's branding and construction-specific functionality.

Do not copy CodeCrafterCRM authentication logic, Database assumptions, credentials or unrelated business logic.

### 8.1 Table customization

Verify and improve:

- Drag-and-drop column rearrangement.
- Column resizing.
- Column visibility.
- Custom columns.
- Compact density.
- Horizontal scrolling when necessary.
- Persistent column preferences.
- Correct RTL column behavior.

Users should not need to navigate through multiple Settings screens for basic table adjustments.

### 8.2 Accessibility and responsiveness

Test:

- Desktop.
- Laptop.
- Tablet.
- Mobile.
- iPhone Safari.
- Chrome.
- Edge.

Verify keyboard navigation, modal usability, labels, focus management, contrast and touch controls.

Avoid excessive scrolling and inaccessible controls.

## 9. Google Calendar integration

Verify tasks synchronize with the calendar according to their deadlines.

Test:

- Date-only tasks.
- Tasks with specific times.
- Updated due dates.
- Updated due times.
- Deleted tasks.
- Completed tasks.
- Project associations.
- Duplicate calendar-event prevention.
- Timezone consistency.
- Calendar refresh.
- Google reconnection.

Ensure calendar synchronization does not create duplicate events or silently fail.

## 10. Google Drive integration

### 10.1 Project folder association

Users must be able to associate an existing Google Drive folder with a project.

Verify:

- Folder selection.
- One-time project association.
- Persistent association.
- Files and subfolder visibility.
- Navigation.
- Refreshing.
- Reauthentication.

Do not require the user to select the same folder every time.

### 10.2 File synchronization

Verify:

- Uploading from RAMENG to Drive.
- Files added in Drive becoming visible in RAMENG.
- File downloading.
- Folder creation.
- File renaming.
- File moving.
- File sharing.
- Sharing permissions.
- Revoking sharing.
- Error recovery.

The client previously reported a disabled file addition/sharing action.

Identify and repair its actual cause.

Do not bypass Google or application permissions.

### 10.3 Document handling

Verify:

- PDF viewing.
- PDF downloading.
- ZIP downloading.
- Supported ZIP preview behavior.
- Image viewing.
- Office document handling.
- Large file handling.
- Permission errors.
- Missing or deleted files.

The client uses Foxit PDF Editor for annotations and measurements.

Investigate a practical Foxit-compatible opening or download workflow.

Do not claim a browser can directly launch a locally installed application unless the supported integration has actually been verified.

Do not rebuild Foxit functionality inside RAMENG without a defined requirement.

## 11. Execution tracking — מעקב ביצוע

Audit all execution-tracking workflows.

The client previously reported that selecting a plan or interacting with certain controls did not produce the expected response.

Verify:

- Opening plans.
- Selecting plan revisions.
- Viewing associated documents.
- Adding execution-tracking records.
- Updating records.
- Saving changes.
- Viewing previous records.
- Project associations.
- File associations.
- Permissions.
- Error handling.

Investigate non-responsive buttons and disabled controls.

Every visible actionable control must either perform its intended action or clearly explain why it is unavailable.

## 12. AI-assisted Hebrew email writing

Verify and implement an email rewriting tool that improves Hebrew email phrasing.

Requirements:

- Accessible from the email composer.
- Preserve the original meaning.
- Improve grammar and professional phrasing.
- Support Hebrew RTL.
- Allow reviewing the suggestion.
- Allow applying or rejecting the suggestion.
- Never send the email automatically.
- Preserve the original draft until the user applies a suggestion.

Audit the existing AI implementation before adding another provider.

Use existing approved infrastructure where possible.

Implement appropriate usage limits, error handling and cost controls.

Do not introduce unexpected paid services or transmit client email content to an unapproved provider.

## 13. Meeting summaries and reports

Meeting summaries and reporting were originally deferred until the core CRM fixes were completed.

After stabilizing the core application, audit their current implementation.

Verify all existing agreed functionality involving:

- Meeting recordings.
- Transcription where supported.
- Meeting summaries.
- Hebrew content.
- Meeting notes.
- Project associations.
- Tasks extracted from meetings.
- Meeting history.
- Report creation.
- Report templates.
- Weekly reports.
- Report sections and items.
- Report statuses.
- Photos and attachments.
- Report editing.
- Report history.
- Export and printing.
- PDF output where supported.
- Hebrew RTL presentation.

Implement missing functionality that is supported by the existing project specifications.

Do not invent undefined report templates, transcription requirements or AI functionality.

For requirements that cannot be implemented correctly without missing client specifications, document the exact missing information and complete the remaining work.

## 14. Permissions and security

Audit every modified feature against existing permission requirements.

Verify:

- Developer access.
- Administrator access.
- Manager access.
- Regular users.
- Read-only users.
- External users.
- Organization membership.
- Project-level access.
- Task-level access.
- Row Level Security.
- Backend authorization.
- User permission editing.
- Data isolation.

Previous issues included failures when updating custom user permissions.

Verify that permission changes work, persist and are enforced by the backend.

Do not rely exclusively on hiding frontend buttons.

Verify unauthorized API requests are rejected correctly.

Do not introduce security regressions while simplifying the interface.

## 15. Data integrity and backward compatibility

Preserve all existing production data.

Including:

- Users.
- Credentials.
- Memberships.
- Projects.
- Contacts.
- Tasks.
- Email associations.
- Calendar associations.
- Drive folder associations.
- Files.
- Reports.
- Custom statuses.
- Professions.
- Colors.
- Templates.
- User preferences.

Requirements:

- No destructive Database resets.
- No unnecessary user recreation.
- No automatic password resets.
- No deletion of client records.
- No hardcoded credentials.
- No secrets committed to Git.
- Backward-compatible migrations where possible.
- Explicit rollback strategy.

Test migration behavior against representative existing data.

## 16. Automated testing

Extend existing tests instead of replacing useful coverage.

Run:

- TypeScript checks.
- Lint.
- Unit tests.
- Integration tests.
- Backend endpoint tests.
- Database migration tests.
- Authentication regression tests.
- Authorization tests.
- Browser-based end-to-end tests.
- Build validation.
- Worker validation.

Write tests for every newly implemented or repaired feature.

Test real user workflows, not only static source-code assertions.

Include:

- Successful operations.
- Invalid input.
- Missing data.
- Network failure.
- Provider failure.
- Retry behavior.
- Duplicate requests.
- Concurrent requests.
- Multiple browser tabs.
- Refresh persistence.
- Session expiration.
- Unauthorized users.
- Cross-organization access attempts.
- Empty states.
- Large datasets.
- RTL layouts.
- Responsive layouts.

Use dedicated QA data and accounts.

Do not send test messages to real client contacts or modify live client tasks unnecessarily.

Mock tests are useful but do not substitute for real integration and browser smoke tests.

## 17. Requirements traceability matrix

Maintain a traceability document covering every requirement in this prompt.

For each requirement, include:

- Requirement ID.
- Feature name.
- Initial implementation status.
- Existing code locations.
- Identified issue.
- Changes implemented.
- Modified files.
- Relevant automated tests.
- Test results.
- Staging verification.
- Production verification.
- Final status.
- Remaining limitations.

Suggested location:

docs/full-feature-audit-and-release.md

Do not mark a requirement as complete unless its corresponding behavior has been verified.

If a feature is already correctly implemented, record that evidence and leave the implementation intact.

## 18. Deployment

After implementation and testing:

1. Review all changes.
2. Inspect the Git diff.
3. Confirm no unrelated changes were overwritten.
4. Verify no secrets were committed.
5. Apply required migrations safely.
6. Run the complete test suite.
7. Build the production application.
8. Validate the Cloudflare Worker.
9. Deploy to staging using the established repository workflow.
10. Run staging smoke tests.
11. Commit the changes.
12. Push to main.
13. Deploy the tested version to production.
14. Verify the live application version.
15. Run production smoke tests.
16. Inspect relevant production error logs.

Use the repository's existing deployment scripts and infrastructure.

Do not create unnecessary new hosting services.

Verify that staging and production are running the intended versions with their respective environment configurations.

Do not deploy failing builds or known critical security regressions.

If an individual feature is blocked by an external dependency, complete and safely release the other verified fixes where possible.

## 19. Final manual QA checklist

Create a comprehensive manual QA checklist for the client and developer.

Suggested location:

docs/manual-qa-checklist.md

For every feature, provide:

- Feature name.
- Relevant page.
- Exact navigation path.
- Exact button or field name.
- Required test data.
- Step-by-step test instructions.
- Expected result.
- Failure indicators.
- Required user permissions.
- Whether the test affects production data.

Use Hebrew UI labels where applicable.

The checklist must cover the entire application, including existing features and newly implemented functionality.

Make it practical for someone using the live CRM without inspecting source code.

## 20. Final delivery report

Provide:

- Executive summary.
- Initial audit results.
- Total requirements audited.
- Features already implemented and verified.
- Features newly implemented.
- Features repaired.
- Usability improvements.
- Authentication root cause and supporting evidence.
- Gmail synchronization findings.
- Cloudflare KV findings.
- Security and permission findings.
- Modified files.
- Database migrations.
- Automated test results.
- Browser-based test results.
- Staging deployment status.
- Production deployment status.
- Git commit SHA.
- Live application URLs.
- Remaining issues.
- External dependencies.
- Rollback instructions.
- Manual QA checklist.

Clearly distinguish between:

- Code implementation.
- Automated test verification.
- Staging verification.
- Production verification.
- Functionality requiring manual client acceptance.

## 21. Definition of done

This task is complete only when:

- Every requirement has been audited.
- Existing working functionality has been preserved.
- Missing features have been implemented wherever specifications and dependencies permit.
- Broken or incomplete features have been repaired.
- Authentication has been investigated and stabilized based on verified evidence.
- The task interface has been improved using CodeCrafterCRM as the reference.
- Required tests have passed.
- Changes have been pushed to main.
- Staging and production have been deployed and verified wherever infrastructure access permits.
- A complete requirements traceability matrix exists.
- A complete manual QA checklist exists.
- Remaining blockers are documented with evidence.

Do not stop after identifying problems.

Do not simply tell me what needs to be implemented.

Do not assume that existing code means a feature works.

Inspect, implement, test, repair, retest, commit, push, deploy and verify.

Begin by auditing the latest repository and continue through implementation and deployment.