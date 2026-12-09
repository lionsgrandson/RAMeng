# RAMENG manual QA checklist — updated 9 December 2026

Use the exact application version and environment recorded in the release report. Each case below is a test instruction, not a claim that it has already passed. Record tester/date/version/result/evidence for every case. The requirement matrix links to these case families. The December 9 additions cover cold inbox entry, stale Drive recovery, PDF revisions and preserved source correspondence. A checklist instruction does not authorize production promotion.

Use Udi’s Chrome profile for authorized live read-only checks. Mutating workflows use a dedicated QA organization, QA accounts, harmless files and a clearly named disposable Google mailbox/recipient. Never substitute an existing client task, contact, draft, shared folder or report. No human password reset is needed for this checklist. Staging shares the existing backend and is not an independent data clone.

If a provider, physical device or agreed specification is unavailable, record BLOCKED with the exact dependency. Do not count a fixture, screenshot, notes editor or visible button as live workflow completion.

## QA-AUTH-01 — Repeated unchanged-password login, logout and wrong-password handling

| Field | Test instructions |
| --- | --- |
| Page/navigation | Login screen → כניסה → יציאה |
| Exact controls | מייל; סיסמה; כניסה; יציאה |
| Permissions | Dedicated QA account only |
| Required data | QA email/password provisioned by the operator; no human password reset |
| Production effect | Creates/ends QA sessions only. |

1. Use the dedicated QA email and its existing password. Sign in, sign out, and repeat three times without changing the password.
2. Try an incorrect QA password once, then the original correct password.
3. Confirm the QA dashboard, organization and user name after each successful login.

**Expected:** Correct credentials continue to work; incorrect credentials show a credential error without modifying the password.

**Failure indicators:** A reset is needed to regain access; wrong organization; a network failure is reported as a wrong password.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-AUTH-02 — Reload, restart and multiple-tab session persistence

| Field | Test instructions |
| --- | --- |
| Page/navigation | Signed-in QA dashboard |
| Exact controls | Browser Reload; new tab; יציאה |
| Permissions | Dedicated QA account |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA session storage only; save any QA draft before closing. |

1. Open a second tab on the same environment and confirm the same QA session.
2. Reload both tabs, close and reopen the QA browser, then revisit the app.
3. Sign out in one tab and check that protected operations in the other tab require a valid session.

**Expected:** A valid saved QA session survives reload/restart; logout is respected without cross-account data.

**Failure indicators:** Unexpected password rejection; stale authenticated access after logout; another user’s data.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-AUTH-03 — Membership, developer-only settings and temporary failures

| Field | Test instructions |
| --- | --- |
| Page/navigation | Dashboard → הגדרות; developer test console |
| Exact controls | Google Workspace; retry controls |
| Permissions | Viewer/admin QA identities; developer for API checks |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | No real account permission or password change. |

1. Use a viewer QA account and confirm normal permitted views work.
2. Have the operator run protected-route and cross-organization checks in the release suite.
3. In a disposable test browser, go offline, attempt a protected read, restore connectivity and retry without changing credentials.

**Expected:** A forbidden administrator action does not invalidate CRM login; temporary network errors remain retryable.

**Failure indicators:** 403 causes logout; a network error sends credentials to another Supabase project; access crosses organizations.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MAIL-FOLDERS-01 — Inbox, Sent, search and pagination

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → דואר נכנס / דואר יוצא |
| Exact controls | דואר נכנס; דואר יוצא; חיפוש מיילים; הודעות נוספות; רענון |
| Permissions | Signed-in user with view permission |
| Required data | Connected QA mailbox containing known incoming and sent QA messages |
| Production effect | Read-only; navigation/search does not change shared client records. |

1. Open Inbox and confirm sender, subject, date, read/unread and attachment indicators.
2. Switch to Sent and confirm the recipient-oriented list and sent heading.
3. Search for a known QA subject, clear the search, and load הודעות נוספות when available.

**Expected:** Correct folder contents load; search and pages do not mix folders or duplicate rows; explicit refresh completes.

**Failure indicators:** Inbox appears under Sent; stale search results replace the active folder; duplicate rows or a silent provider failure.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRAFTS-01 — Local/Gmail draft creation, list and resume

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → מייל חדש → טיוטות |
| Exact controls | מייל חדש; נמען; נושא; תוכן ההודעה; טיוטות; רענון טיוטות |
| Permissions | QA mailbox owner with communication create/view |
| Required data | Disposable QA mailbox and recipient; one small text attachment |
| Production effect | Creates/updates an unsent QA draft in CRM and, when connected, Gmail. |

1. Create an unsent QA message with subject QA-AUDIT-20261201 draft and two Hebrew paragraphs; wait for saved status.
2. Return to the list, open טיוטות, search for that subject and reopen the draft.
3. Reload the page and resume again; verify recipient, CC/BCC, body and attachments.
4. If Google is intentionally unavailable in the QA account, confirm the locally saved draft is still visible and the provider warning is explicit.

**Expected:** Unsent contents survive reopening/reload, and the draft is editable without sending.

**Failure indicators:** Draft missing, wrong thread/recipient, lost attachments, false “saved” status, or an automatic send.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRAFTS-02 — Discard from folder with confirmation

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → טיוטות |
| Exact controls | מחיקת טיוטה <subject>; אישור מחיקה; ביטול |
| Permissions | Owner of disposable QA drafts |
| Required data | Two disposable drafts; no real client draft |
| Production effect | Permanently deletes the one selected QA draft after confirmation; Gmail does not put drafts in Trash. |

1. Create two clearly named QA drafts. Choose deletion for only the first draft.
2. Cancel once and verify both remain. Repeat and confirm deletion.
3. Refresh/reopen Drafts and check Gmail Drafts separately. Verify the second draft and its conversation remain.

**Expected:** Only the confirmed draft disappears in CRM/Gmail. A missing provider draft is treated as already deleted.

**Failure indicators:** A thread or unrelated draft is removed; cancellation deletes; deleted draft reappears.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRAFTS-03 — Composer discard with autosave in progress

| Field | Test instructions |
| --- | --- |
| Page/navigation | טיוטות → open a disposable draft |
| Exact controls | תוכן ההודעה; מחיקת טיוטה; confirmation prompt |
| Permissions | QA draft owner |
| Required data | Disposable drafts only |
| Production effect | Permanently deletes the selected QA draft; sends nothing. |

1. Edit the draft and immediately click מחיקת טיוטה while an autosave may be pending.
2. Confirm the prompt. Wait for completion, then reload/reopen the composer and Drafts.
3. Repeat with a local-only QA draft and with a provider draft removed independently in the QA mailbox.

**Expected:** Pending saves do not recreate the deleted draft; local-only and already-missing drafts discard safely.

**Failure indicators:** Autosave recreates a provider draft; old body is silently restored; another conversation is deleted.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRAFTS-04 — Competing tabs and provider deletion failure

| Field | Test instructions |
| --- | --- |
| Page/navigation | Two QA tabs → same draft |
| Exact controls | נושא; תוכן ההודעה; מחיקת טיוטה; טעינת הטיוטה המעודכנת |
| Permissions | Same QA owner in both tabs |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Only disposable draft data; the failure case must not use real client mail. |

1. Open the same draft in two tabs. Delete it in tab A, then edit the stale copy in tab B.
2. Confirm tab B blocks saving/sending and retains a visible explanation and explicit reload action.
3. Using a controlled QA provider failure, attempt deletion; restore connectivity and reopen the draft before retrying.

**Expected:** A stale editor cannot recreate/send the deleted version. A failed deletion retains recoverable contents.

**Failure indicators:** A second tab silently overwrites/recreates; contents vanish after provider rejection; retries loop forever.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRAFTS-05 — Provider/local pages and legacy recovery

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → טיוטות |
| Exact controls | טיוטות נוספות; טיוטות שמורות נוספות; טעינת טיוטות ישנות נוספות |
| Permissions | QA draft owner |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Read/migration of owner-only saved drafts; opening may refresh CRM cache metadata without sending. |

1. Use a QA mailbox with more than one page and legacy unsent CRM drafts if available.
2. Load each available next-page action; search by known subject/recipient and reopen an older draft.
3. Verify that a provider draft has one canonical CRM entry and its most recent provider edits are loaded before editing.

**Expected:** Pages append without duplicates; old/local drafts remain recoverable; provider identity cannot bypass revision protection.

**Failure indicators:** A draft is silently lost at the page boundary; old Gmail text overwrites a newer provider edit.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MAIL-SYNC-01 — Manual and two-hour automatic refresh

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס; task → התכתבות במייל |
| Exact controls | רענון; רענון התכתבות; רענון טיוטות |
| Permissions | Signed-in user with view permission |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Provider reads only. The accelerated-clock check uses isolated fixtures. |

1. Confirm the two-hour timing label. Click Refresh and confirm immediate progress/result.
2. Focus another tab and return before two hours; it should not trigger an extra mailbox sync.
3. Use the developer’s accelerated-clock regression for the two-hour boundary, hidden/offline pause and retry/reconnect cases.

**Expected:** Manual refresh is immediate; automatic reads follow the two-hour cadence and do not run every minute.

**Failure indicators:** Focus causes repeated Gmail calls; refresh button is inert; automatic refresh never resumes.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MAIL-SYNC-02 — Read/unread, history reset and Trash

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA Inbox → open a disposable QA thread |
| Exact controls | סימון כלא נקרא; סימון כנקרא; העברה לאשפה ב-Gmail |
| Permissions | Connected QA owner with communication editing/deletion |
| Required data | Disposable incoming QA thread |
| Production effect | Changes read state and moves one QA thread to Gmail Trash; no real client conversation. |

1. Open the QA thread, mark it unread, reload and verify its state in CRM and Gmail.
2. Mark it read again, then confirm Trash for that QA thread only and verify Gmail Trash.
3. Have the developer exercise an expired history cursor and reconnect/rate-limit/provider failure cases using the integration suite.

**Expected:** Both directions persist, unread badge changes consistently, expired cursors cause a bounded reload, and errors retain their category.

**Failure indicators:** Wrong thread changes; 409 logs the user out of CRM; unread count is invented as zero; unbounded retry.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-QUOTA-01 — Request and retry efficiency

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA browser plus developer test runner |
| Exact controls | Network panel; integration error/status banners |
| Permissions | Developer/operator with QA access |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Synthetic load tests are offline; do not generate a quota load against production. |

1. Run the KV workload and request-deduplication suites.
2. In QA, induce a provider failure and verify bounded retries and a stable visible error rather than an error-report loop.
3. Check that task Calendar completion does not cause an immediate Gmail refresh. Record sanitized counts and environment/version.

**Expected:** Requests coalesce where supported, back off and stop appropriately; configuration/auth failures do not cause a storm.

**Failure indicators:** Repeated writes of unchanged drafts, unlimited retries, duplicate sends or credentials/tokens in logs.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-COMPOSE-01 — Recipients, autocomplete, CC/BCC, files and RTL

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → מייל חדש |
| Exact controls | נמען; עותק / עותק מוסתר; עותק (CC); עותק מוסתר (BCC); צירוף קבצים למייל; קובץ מהמערכת |
| Permissions | Connected QA owner with communication create; file view |
| Required data | Dedicated QA recipients and small harmless files |
| Production effect | Sends one QA email only after explicit send. Never use real client contacts. |

1. Use dedicated QA recipients. Add multiple addresses through contact autocomplete, then a duplicate and an invalid address.
2. Add CC/BCC, a local text file and an existing QA project file. Write Hebrew paragraphs with a number, punctuation and an English link.
3. Save/reopen before sending. Send only to QA recipients and inspect the received message, attachment names and RTL alignment.

**Expected:** Recipients are validated/deduplicated, copies/attachments persist, and received Hebrew alignment is usable.

**Failure indicators:** Invalid/injected headers accepted; duplicate addresses; lost file; BCC exposed as a normal visible copy; broken received RTL.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-COMPOSE-02 — Reply, reply all, forward and signature

| Field | Test instructions |
| --- | --- |
| Page/navigation | Open an existing QA conversation |
| Exact controls | תשובה להתכתבות; השב לכולם; העברה; שליחה באותה התכתבות |
| Permissions | QA mailbox owner with communication create |
| Required data | Known QA thread and configured QA signature |
| Production effect | Sends QA messages only; signature changes only the QA account. |

1. Reply to a QA incoming message and verify Gmail keeps the conversation.
2. Use Reply all and verify own/duplicate addresses are excluded appropriately. Forward to a separate QA recipient and verify its destination.
3. Configure a QA signature through the existing settings workflow; reopen a new draft and verify it.

**Expected:** Replies preserve the correct thread/headers; forwarding does not accidentally reply to the original recipients; signature remains editable.

**Failure indicators:** Wrong conversation or recipient; duplicate send; signature/body lost.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-COMPOSE-03 — Ambiguous network response and duplicate send prevention

| Field | Test instructions |
| --- | --- |
| Page/navigation | Open a saved disposable QA draft |
| Exact controls | שליחת מייל; error banner; דואר יוצא |
| Permissions | Developer plus connected QA mailbox owner |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Can deliver one QA message; requires a disposable recipient and controlled failure setup. |

1. Have the developer interrupt the response to a QA send without assuming provider rejection.
2. Try the same operation again and inspect the ledger/result plus Sent.
3. Verify that a completed receipt is reused and an uncertain operation cannot silently send again.

**Expected:** Exactly one claimed send per request key; uncertain status instructs Sent reconciliation; no automatic resend.

**Failure indicators:** Two delivered messages; an edited body reuses a receipt silently; a cleanup error is presented as safe to resend.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MAIL-UI-01 — Compact list, thread return and visible actions

| Field | Test instructions |
| --- | --- |
| Page/navigation | תיבת דואר נכנס → open a QA thread |
| Exact controls | חזרה לרשימת המיילים; reply actions; יצירת משימה מהמייל |
| Permissions | Signed-in user with view permission |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | UI navigation only unless the tester explicitly sends or changes a QA message. |

1. At laptop and mobile widths, inspect read/unread, sender, subject, date, attachment indicator and selection.
2. Open a long QA conversation, return to the list, then open a reply and confirm Send and error feedback remain reachable.
3. Use keyboard Tab/Shift+Tab/Escape and return focus to the opener.

**Expected:** Clear list/thread state, comfortable scrolling, preserved RTL and reachable actions without document overflow.

**Failure indicators:** Send trapped below the viewport, page scroll remains locked, inaccessible modal or unread selection confusion.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EMAIL-TASK-01 — Reviewed email-to-task creation and duplicate prevention

| Field | Test instructions |
| --- | --- |
| Page/navigation | Open a QA email → יצירת משימה מהמייל |
| Exact controls | בדיקה ואישור משימה מהמייל; פרויקט למשימה; כותרת המשימה; תיאור המשימה; מקצוע; אחראי פנימי; איש קשר חיצוני; סטטוס; עדיפות למשימה; תאריך יעד; שעת יעד; אישור ויצירת משימה |
| Permissions | Communication view/edit, task create/edit, project view; extra create permissions for new records |
| Required data | Disposable QA email/project/contact; review any text shared into the task |
| Production effect | Creates a shared QA task; does not notify the external contact or send a reply automatically. |

1. Select a QA project and review the email text before copying it into the shared task description.
2. Choose/create a profession, select a staff assignee and external contact, set status/priority/deadline and confirm.
3. Save the workspace, reload and retry task creation from the same email.
4. Open the created task, its correspondence tab, attachments and project link; verify authorized reply uses the original thread.

**Expected:** One persisted task with the original mailbox/message/thread identity; link is acknowledged after save; duplicate creation is prevented.

**Failure indicators:** Only a source label with no correspondence access; duplicate tasks; another mailbox’s content visible; contact receives an automatic email.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EXTERNAL-01 — Internal contact association without access or notice

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task → הקצאה לאיש קשר / פרטי משימה ומייל |
| Exact controls | איש קשר להקצאת משימה; שמירה פנימית; איש קשר חיצוני |
| Permissions | Task edit; contact view/create as applicable |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Internal QA task association only. |

1. Associate a QA contact and save. Reload and inspect the task and contact/project views.
2. Confirm that no membership, invitation, sent email or delivery item was created by association alone.

**Expected:** The internal contact link persists without granting login/project access or notifying the contact.

**Failure indicators:** Contact is invited, granted access or emailed simply because it was selected.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EXTERNAL-02 — Explicit delivery, schedule, cancellation and status

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task → פרטי משימה ומייל → delivery controls |
| Exact controls | Notification review; אישור ושליחה עכשיו; אישור תזמון שליחה; ביטול שליחה מתוזמנת; עדכון מועד שליחה |
| Permissions | Task edit/create plus communication create; dedicated QA mailbox |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Scheduling or explicit send may notify the dedicated QA recipient. Never point this test at a client contact. |

1. Review the exact QA recipient, subject and body. Ensure internal notes are excluded.
2. Schedule a QA notification, save, reload and verify its delivery state. Reschedule and cancel it.
3. For a separate dedicated QA notification, explicitly confirm immediate delivery and verify recipient receipt/status.

**Expected:** Assignment and delivery remain separate; schedule/revision/cancel persists; a claimed or uncertain send is not duplicated.

**Failure indicators:** Cancelled item sends; wrong recipient; internal notes leaked; repeated provider retry duplicates mail.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EXTERNAL-03 — Authorized external response and admin visibility

| Field | Test instructions |
| --- | --- |
| Page/navigation | External QA account → המשימות שהוקצו לי |
| Exact controls | Assigned task; status; comments; completion |
| Permissions | Preauthorized external QA membership and assignment; QA admin |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Changes only assigned QA task/comments. Creating real access grants is an explicit administrator operation, not contact creation. |

1. Provision an authorized external QA membership/project grant through the existing management workflow.
2. Sign in as that QA user and open only its assigned task. Add a QA response, change an allowed status and complete it.
3. Return as the QA admin, refresh and verify the response/completion. Attempt another project/task through the permission suite.

**Expected:** External user sees permitted fields/attachments only; admin sees the update; unrelated/private information stays inaccessible.

**Failure indicators:** Cross-project data, private email/internal notes, forged assignment or silent failure to persist.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-CHOICES-01 — Reusable business options and custom fields

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task/project/contact/report creation and editing; relevant filters |
| Exact controls | + הוספת פריט חדש; הוספה ובחירה; ביטול |
| Permissions | Relevant area view/create/edit; restricted user for denial checks |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Adds persistent QA business vocabularies and QA records; use the isolated QA organization. |

1. For each business family in the matrix, create a uniquely named QA option inline and select it.
2. Cancel the parent form, reload, reopen another relevant form and confirm the option remains selectable.
3. Create/save a QA record using it; sign out/in and verify reuse, canonical duplicates and permission denial for a viewer.
4. Include task/project/contact/report statuses, priorities, contact roles/company types/tags, professions, custom dropdown columns, report/checklist templates.

**Expected:** Validated organization options persist independently of the parent record and remain available across forms/session changes.

**Failure indicators:** Choice disappears after last record/cancel/reload; duplicates proliferate; another organization sees it; forbidden creation available.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-STAFF-01 — Inline staff record, reuse and separate user invitation

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task creation/details/table; email-to-task; project manager; client task forms → משתמשים |
| Exact controls | אחראי פנימי; + הוספת פריט חדש; שם אחראי פנימי; הוספה ובחירה; אחראים פנימיים ללא חשבון משתמש |
| Permissions | QA administrator/manager for staff management; task/project edit as relevant |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Creates/edits a QA staff record only. An explicit invitation is a separate optional operation. |

1. Add a QA staff name and optional QA email inline, then cancel the parent task.
2. Reload, reopen task/project/email-to-task forms and select the same staff record.
3. Open Users and refresh. Verify the record remains in the staff-only section; edit its name/active flag, save and reload.
4. Verify no Auth account, membership or invitation was created. If login access is needed, test the separate הוספת משתמש workflow with an explicitly authorized QA identity.

**Expected:** Staff-only persistence and assignment work across surfaces without granting access; real membership management remains distinct.

**Failure indicators:** Staff disappears on user-list refresh; duplicate identity; automatic invitation/password/admin rights; ordinary users can manage team records.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-COLORS-01 — Named custom color picker, persistence and filters

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task create/table/details; client task forms |
| Exact controls | צבע; + הוספת פריט חדש; שם צבע; בחירת צבע ותצוגה מקדימה; סינון לפי צבע |
| Permissions | Task view/create/edit |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Adds one persistent QA color and affects only the disposable QA task. |

1. Create QA midnight with hex #123abc using the native picker/preview.
2. Cancel the parent task, reload and confirm the named color exists before any task uses it.
3. Create a QA task with the color, save/reopen from task and client/detail views, then filter by that color.
4. Check existing built-in task colors. Remove only the disposable test task and confirm the custom option still exists.

**Expected:** Name/hex and organization registry persist; color is reusable/filterable and legacy assigned IDs stay intact.

**Failure indicators:** Color exists only while referenced; wrong hex/label after reload; client/global selectors diverge; existing task color changes.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TASKS-01 — Create, edit, comments, files and project association

| Field | Test instructions |
| --- | --- |
| Page/navigation | משימות → משימה חדשה → פרטי משימה ומייל |
| Exact controls | שם המשימה; פרויקט; staff/status/priority/profession/color/deadline fields; שמירה; תגובות |
| Permissions | Task create/edit, relevant project/contact/file permissions |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA task/comment/file records only. |

1. Create a fully populated QA task, save, reload and verify every edited field.
2. Edit its title/description/assignee/project, add a QA internal comment and a harmless attachment through the supported file workflow.
3. Reopen from the project and client workspace and verify the same task/association.

**Expected:** One shared task round-trips through backend persistence and relevant views; comments/files remain associated.

**Failure indicators:** Changes vanish, duplicate task, wrong project/client, private comment appears in outgoing mail.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TASKS-02 — Subtasks, completion, reopen, archive and deletion

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA task row → תת-משימה / בוצע / משימות שהושלמו |
| Exact controls | תת-משימה; בוצע; משימות פעילות; משימות שהושלמו; מחיקה; אישור מחיקה |
| Permissions | Task create/edit/status/delete as relevant |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Updates/deletes disposable QA tasks only; confirmation is required for deletion. |

1. Add a QA subtask and verify its parent/project and tree ordering after save/reload.
2. Complete the QA task, find it in completed/archive, reopen it and verify the active view.
3. Cancel deletion once, then confirm deletion of a disposable task/subtree and verify unrelated tasks/files remain.

**Expected:** Hierarchy/completion/reopening/archive and confirmation behave consistently with persisted state.

**Failure indicators:** Wrong subtree deleted; reopened task remains hidden; attachment/source records unexpectedly deleted.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TASKS-03 — Hebrew CSV import and supported bulk/report selection

| Field | Test instructions |
| --- | --- |
| Page/navigation | ייבוא / authorized import workflow; project task selection |
| Exact controls | CSV upload; preview; import confirmation; selected-task report action |
| Permissions | Authorized import operator and task/report create/edit |
| Required data | Small disposable Hebrew CSV; QA project and assignee IDs |
| Production effect | Adds only reviewed QA task rows; do not import the original client sheet again. |

1. Use the provided sample format with Hebrew task headers and unique QA titles; include one invalid/missing required value.
2. Review the import preview and confirm only valid intended QA rows. Reload and inspect associations/fields.
3. Exercise supported checklist, selection and selected-task report actions without invoking an undefined bulk send.

**Expected:** Hebrew mapping and validation are explicit; duplicate/import issues are visible; supported bulk/report behavior persists.

**Failure indicators:** Corrupted Hebrew, invented project link, invalid row imported silently, unintended notifications.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DEADLINES-01 — Date-only, timed and inline updates

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task create/edit; project task; client task; email-to-task; table date cell |
| Exact controls | תאריך יעד / תאריך סיום; שעת יעד; שמירה |
| Permissions | Task create/edit and Calendar permissions for sync |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA task deadline/event only. |

1. Create one date-only QA task and one with date 2026-12-10 and time 15:30 in Asia/Jerusalem.
2. Save/reload each creation/edit surface and verify date/time are preserved.
3. Change only the inline deadline time to 16:45, save and verify its canonical deadline and Calendar sync.
4. Clear the date and verify a time-only invalid deadline is not retained silently.

**Expected:** Consistent configured-zone deadlines; date-only tasks stay date-only; time-only edits trigger synchronization.

**Failure indicators:** Time converted as UTC incorrectly; one form omits the field; orphan time; Calendar keeps the old time.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DEADLINES-02 — Daylight-saving validation

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA task deadline editor |
| Exact controls | תאריך יעד; שעת יעד; error message |
| Permissions | Task edit; QA organization timezone known |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA task data only; do not change the real organization timezone for this test. |

1. With the QA organization set to Asia/Jerusalem, try 2026-03-27 at 02:30 (nonexistent wall time).
2. Try 2026-10-25 at 01:30 (ambiguous wall time), then choose an unambiguous time.
3. Use the developer suite for the additional configured-zone comparisons.

**Expected:** Invalid/ambiguous wall times are rejected visibly; a valid time saves without changing other task fields.

**Failure indicators:** Silent one-hour shift, invalid date accepted, or unrelated task data overwritten.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-PROFESSIONS-01 — Reusable professions across projects, tasks, filters and reports

| Field | Test instructions |
| --- | --- |
| Page/navigation | Project → ניהול תחומי עבודה (מקצועות); task/email/report profession selectors |
| Exact controls | מקצוע; + הוספת פריט חדש; profession filters |
| Permissions | Relevant project/task/report create/edit |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA profession/project/task/report links only; do not replace the client’s existing discipline list. |

1. Confirm the preserved existing disciplines. Add one unique QA profession inline.
2. Associate it with a QA project and task, save/reload, and reuse it in email-to-task/report workflows where applicable.
3. Filter projects/tasks by the saved category ID and test rename/reuse through the supported manager.

**Expected:** A profession is a reusable category distinct from a task; project/task/filter/report references remain consistent.

**Failure indicators:** Duplicate task created instead of profession; names/IDs drift; filters use unrelated categories.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-PROJECT-FILTERS-01 — Combined search/client/profession/status/manager/date filters

| Field | Test instructions |
| --- | --- |
| Page/navigation | פרויקטים → all projects |
| Exact controls | חיפוש; כתובת; לקוח; מקצוע; סטטוס; מנהל פרויקט; תאריך לפי; מתאריך; עד תאריך; ניקוי סינון |
| Permissions | Signed-in user with view permission |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Read-only; navigation/search does not change shared client records. |

1. Prepare QA projects differing in client, profession, status, manager, address and start/target dates.
2. Search by project and client name/address; combine at least three filters and choose each date basis.
3. Verify result counts and projects with no manager/client; clear all filters.

**Expected:** Results follow consistent saved project/category relationships and clear returns the full permitted set.

**Failure indicators:** Incorrect AND/OR behavior; client text ignored; date boundary wrong; hidden organization records exposed.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-CONTACTS-01 — Project-specific contacts, assignment relevance and original import

| Field | Test instructions |
| --- | --- |
| Page/navigation | Project → אנשי קשר; task external-contact selector; contact card |
| Exact controls | Project contact list; איש קשר חיצוני; inline contact creation |
| Permissions | Contact/project/task view; create/edit for the QA addition |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA additions only; original spreadsheet audit is read-only and currently requires zero changes. |

1. Verify QA client and consultant contacts appear on each intended project and in relevant task assignment.
2. Add a QA contact from a project workflow, save/reload and verify its project relationship and deduplication by email where supported.
3. For original data, use the read-only reconciliation report; investigate source rows with no project reference rather than inventing links.

**Expected:** Contacts can belong to multiple projects; existing mappings persist and original source matches without duplicate import.

**Failure indicators:** All contacts treated as exclusively global; accidental email-based merge across different intended identities; invented association.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TABLES-01 — Direct width, visibility, custom columns and density

| Field | Test instructions |
| --- | --- |
| Page/navigation | משימות → התאמת טבלת משימות |
| Exact controls | התאמת טבלת משימות; צפיפות טבלת משימות; רוחב עמודה; הצגת עמודה; custom-column controls; שמירה |
| Permissions | Task view for personal display; task edit/create/delete for shared column changes |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Shared column changes affect only the isolated QA organization; personal preferences affect the QA account/browser. |

1. Open the dialog directly from Tasks. Change density, a QA column width and visibility; save and reload.
2. Add a disposable custom text/dropdown column and option using the existing controls; reuse it in a task.
3. Verify horizontal scrolling and title/assignee/deadline accessibility at laptop width.

**Expected:** Controls are reachable without navigating Settings; preferences/columns persist at their documented personal/shared scope.

**Failure indicators:** Width totals break; wrong RTL order; saved preference lost; basic adjustment requires multiple screens.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TABLES-02 — Drag/keyboard order and personal column preferences

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task table headers → העמודות שלי |
| Exact controls | Header drag handle; arrow keys; הצגת עמודה אישית; שחזור תצוגת הארגון |
| Permissions | Signed-in QA task viewer; shared edits require task edit |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Personal display preferences, plus explicit QA shared edits only. |

1. Move a visible column by drag, then by keyboard controls; verify right-to-left order.
2. Hide/re-show a personal column, reload, sign out/in and reopen the same QA browser.
3. Reset to the organization view and confirm shared column definitions were not deleted.

**Expected:** Saved order/visibility and usable horizontal scroll; personal changes remain separate from shared widths.

**Failure indicators:** Order reverses unexpectedly, keyboard cannot move, all columns become irrecoverably hidden.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-RESPONSIVE-01 — Desktop/laptop/tablet/mobile and browser matrix

| Field | Test instructions |
| --- | --- |
| Page/navigation | Tasks, project, mailbox/composer, permissions and reports |
| Exact controls | Navigation, modal close, table scroll and primary actions |
| Permissions | QA roles appropriate to each view |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Use QA data only. Emulation is not recorded as a physical device pass. |

1. Use desktop/laptop widths and 320/360/390/768 px layouts; include a long Hebrew/English title and a long conversation.
2. Repeat core new workflows in Chrome, installed Edge and mobile WebKit emulation.
3. On a physical iPhone Safari and tablet when available, verify touch scrolling, modal close and keyboard actions. Record physical tests separately.

**Expected:** No unintended page overflow; important actions and feedback remain reachable; data density is usable and RTL is consistent.

**Failure indicators:** Clipped Send/Save, trapped scrolling/focus, tiny unreachable controls, unexpected browser-specific behavior.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-RESPONSIVE-02 — Keyboard, focus, labels and visual acceptance

| Field | Test instructions |
| --- | --- |
| Page/navigation | Task/email/create/settings dialogs and lists |
| Exact controls | Tab; Shift+Tab; Escape; focused buttons/fields |
| Permissions | Signed-in user with view permission |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | UI navigation only; do not activate a real destructive/send action. |

1. Open each dialog from a known opener and navigate using the keyboard.
2. Confirm focus stays inside the active modal and returns to the opener on close.
3. Review labels, selected state, contrast, Hebrew alignment and touch target size with a client representative.

**Expected:** Predictable focus/labels and readable selected/error states; client signs off on the resulting density.

**Failure indicators:** Focus behind modal, unlabeled control, inaccessible error or unusable contrast.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-CALENDAR-01 — Date/time/create/update/delete/completion and project links

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA project/task → Calendar and Google Calendar |
| Exact controls | תאריך יעד; שעת יעד; שמירה; Calendar refresh/retry |
| Permissions | Task editing and required Calendar create/edit/delete; connected QA Google account |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Creates/updates/deletes QA calendar events only. |

1. Use dedicated QA Google access. Create date-only and timed QA tasks, save, and verify one appropriate event per supported deadline.
2. Change only the time, then the date and project/title; verify the intended event updates without duplicates.
3. Clear/delete/complete and reopen according to existing behavior; refresh after reconnect.
4. Verify no unrelated Gmail refresh is triggered by Calendar completion.

**Expected:** Correct owner/project/timezone and stable event identity; deletion/clear/completion semantics match the implementation and visible feedback.

**Failure indicators:** Duplicate events, stale time, wrong day/zone, unauthorized calendar write or silent provider failure.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRIVE-01 — One-time existing folder association, navigation and access errors

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA project → Drive/files |
| Exact controls | Folder selection; connection/save; folder breadcrumbs; refresh |
| Permissions | Project/files view and explicit integration permissions; connected QA Google account |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Saves a QA folder association. Never replace an existing client folder merely to make a test pass. |

1. Select an existing disposable QA Drive folder and save the project association.
2. Reload/reopen the project, navigate into subfolders and refresh without selecting the root again.
3. Using a separate QA mapping, test a missing/unshared folder and read-only/protected settings.

**Expected:** Association persists; owned files/subfolders load; unavailable/read-only states explain why actions are limited.

**Failure indicators:** Repeated root selection, wrong folder, disabled control without explanation, or permission bypass.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRIVE-02 — Upload, externally added file, rename, move and sharing lifecycle

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA project → linked writable QA Drive folder |
| Exact controls | Upload; folder creation; rename; move; sharing and revoke controls |
| Permissions | Explicit file create/edit/share authorization and connected QA account |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Writes/moves QA provider files. Sharing changes access and must be explicitly approved for the named QA recipient. |

1. Upload a harmless QA file from CRM; add another directly in the QA Drive folder and refresh CRM.
2. Create a QA subfolder, rename and move the QA file; verify both CRM and Drive.
3. Explicitly share only with a dedicated QA recipient, verify permitted access, then revoke it.
4. Exercise a denied/read-only destination and a temporary provider failure.

**Expected:** Changes persist in the intended owner/project folder; sharing/revocation and failures respect provider/application permissions.

**Failure indicators:** Wrong destination, silent failed upload, accidental broad sharing, revoked access still works or retry duplicates files.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DOCUMENTS-01 — PDF/ZIP/image/Office/large/missing file behavior and Foxit workflow

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA project → קבצים |
| Exact controls | פתיחת הקובץ; הורדת PDF ל-Foxit Reader; העלאת גרסה חדשה; גרסאות קודמות |
| Permissions | File view; create/edit for QA uploads |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Downloads are read-only; replacement uploads affect only QA files. |

1. Open/download representative harmless PDF, ZIP, image and Office files; verify exact filenames and usable contents.
2. Download a PDF using the Foxit-labeled browser action, then open it manually in Foxit. Exercise the desktop bridge only if using the actual desktop app.
3. Upload a QA replacement version with revision notes and verify old version/history remain accessible.
4. Try empty, missing, denied and over-50-MB test files; check clear feedback and preserved references.

**Expected:** Supported viewers/downloads and revisions work; browser download is not falsely presented as launching Foxit; failures preserve data.

**Failure indicators:** HTML saved as a PDF, lost previous version, broken Hebrew name, missing-source crash or unsupported archive preview claimed.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EXECUTION-01 — Execution tracking and recording/transcription specification gate

| Field | Test instructions |
| --- | --- |
| Page/navigation | No separate implemented execution-record/transcription workflow is currently available |
| Exact controls | Existing plan/version/report controls only; no invented new button |
| Permissions | Client/product owner and developer; view permission for existing plans |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Specification/review only. No live data or provider transmission. |

1. Record the intended tracking fields, statuses, plan revision relationship and permissions with the client.
2. Record the agreed meeting recording source, transcription provider/approval, language and task-extraction review process.
3. Until those specifications are approved, test existing plan opening/version/report and meeting notes/photo/task selection separately.

**Expected:** The exact missing contract is documented and the unsupported capability is not marked complete.

**Failure indicators:** A notes editor is claimed as transcription; undefined templates/AI/provider introduced; placeholders pretend to save execution records.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-REWRITE-01 — Hebrew suggestion review/apply/reject and provider failures

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA email composer → סיוע בניסוח (אופציונלי) |
| Exact controls | שיפור ניסוח; תיקון שגיאות; ניסוח מקצועי; אישור והחלפת הטקסט; דחיית ההצעה |
| Permissions | Communication create/edit and existing approved rewrite configuration |
| Required data | Synthetic Hebrew text, not client correspondence |
| Production effect | Transmits only the synthetic QA text to the already configured provider; can use its normal small API allowance. |

1. Use harmless synthetic Hebrew text and the existing approved configured provider only. Request a suggestion.
2. Compare original/proposed meaning; reject once and confirm the draft is unchanged. Request again and explicitly apply.
3. Change the original while a proposal is visible and verify stale application is blocked. Test disabled/missing-key and controlled provider failure.

**Expected:** Original is preserved until apply; meaning/RTL are usable; nothing sends automatically; usage/errors are bounded and explicit.

**Failure indicators:** Draft overwritten before approval, invented facts, unapproved provider, automatic send or unlimited calls.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MEETINGS-01 — Meeting notes, selected tasks, project history and photos

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA project → סיכומי פגישה / project task selection |
| Exact controls | סיכום פגישה; כותרת; תאריך; filters; בחירת כל המשימות המסוננות; הוספת תמונה; רענון פרטי משימות |
| Permissions | Report/meeting edit and file create for photo upload |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA summary/photo only; no recording or transcription provider is introduced. |

1. Create a QA summary with selected tasks, notes, task-specific notes and a photo/caption.
2. Filter by staff/profession without dropping already selected tasks; save/reload and reopen history.
3. Edit a linked task, refresh summary details, and verify original manual notes remain separate.
4. Test a failed/missing photo source without deleting its reference.

**Expected:** Summary/project/task/photo relationships and Hebrew notes persist; refreshed task fields do not overwrite manual notes.

**Failure indicators:** Lost selected tasks or notes, duplicated upload, missing photo crashes the whole summary, unsupported transcription claim.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-REPORTS-01 — Templates, weekly periods, sections/items/status/photos and persistence

| Field | Test instructions |
| --- | --- |
| Page/navigation | דוחות → דוח חדש; QA project → דוחות |
| Exact controls | פרויקט; כותרת; תאריך; template; report section/item/status/photo controls; שמירה |
| Permissions | Report create/edit and relevant file permissions |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | QA report/file records only. |

1. Create a QA report from an existing approved template and a second from selected QA project tasks.
2. Edit sections/items, statuses, notes and photos/attachments; set a weekly period using the supported action.
3. Save/reload and verify the project association, selected task identities and all entered values.

**Expected:** Reports use the intended template/project, preserve task traceability and persist each supported field.

**Failure indicators:** Undefined template silently invented, wrong week/project, missing photos/items/status or overwritten task data.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-REPORTS-02 — Immutable history, export, print/PDF and RTL layout

| Field | Test instructions |
| --- | --- |
| Page/navigation | QA report / meeting summary → history or export |
| Exact controls | היסטוריית גרסאות הדוח; רענון ההיסטוריה; template/column controls; תצוגה מקדימה / ייצוא PDF |
| Permissions | Report view; edit/capture where authorized |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Reads snapshots/downloads; captures/edits only QA reports. |

1. Capture/open a QA report snapshot, edit the current report and verify the prior snapshot remains unchanged.
2. Adjust supported document columns/order/layout and reopen after save.
3. Export/print to PDF and inspect Hebrew text, long cells, photos, pagination and source identity.

**Expected:** History is immutable; current layout preferences persist; output is readable and only contains permitted QA data.

**Failure indicators:** Historical report changes with current edits, broken RTL, blank/photo-truncated PDF, unsafe CSV formula or forbidden fields.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-PERMISSIONS-01 — Role matrix, custom permissions and organization isolation

| Field | Test instructions |
| --- | --- |
| Page/navigation | משתמשים → QA user → התאמה |
| Exact controls | התאמה; permission checkboxes; שמירת הרשאות; role/project assignment controls |
| Permissions | Authorized QA user manager; separate restricted QA identities |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Changes only dedicated QA permissions/memberships. Do not grant new real-user access as part of this checklist. |

1. Use dedicated developer/admin/manager/regular/viewer/external QA identities with the existing authorized presets.
2. As the QA admin, change one QA user’s allowed task status/edit permission through התאמה, save, reload and sign in as that user.
3. Exercise both the visible UI and protected API denial checks, including another organization/project/task and the private mail tables/functions.
4. Restore the QA user’s intended preset and confirm passwords/memberships are not recreated.

**Expected:** Permission changes persist and the backend enforces them; external views exclude private email/internal fields; private tables remain inaccessible to client keys.

**Failure indicators:** Only UI hiding enforces access, stale custom permissions, cross-organization result, arbitrary security role creation or raw service secret exposure.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-INTEGRITY-01 — Before/after data and backward compatibility

| Field | Test instructions |
| --- | --- |
| Page/navigation | Operator release evidence; read-only client/project/task/report views |
| Exact controls | Record counts/IDs; saved preferences; original import report |
| Permissions | Authorized operator for private evidence; client view for visual spot checks |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Read-only checks and encrypted backups; cleanup is limited to the newly created isolated QA dataset. |

1. Record protected pre-release snapshots/hashes and counts without exporting secrets to Git.
2. After release, compare existing identity/profile and workspace fingerprints; inspect representative older tasks, files, reports and email/folder links.
3. Verify custom statuses/professions/colors/templates/preferences remain available and the original contact reconciliation still requires no changes.

**Expected:** All existing records/credentials remain; migration is additive; only clearly identified QA records are cleaned up.

**Failure indicators:** Destructive reset, recreated human user, changed password, missing association, overwritten snapshot or deleted client data.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-TESTS-01 — Developer automated verification ledger

| Field | Test instructions |
| --- | --- |
| Page/navigation | Developer terminal / CI run |
| Exact controls | npm run lint; npm test; database/auth/browser/KV suites; build; Worker validation |
| Permissions | Developer/operator |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Automated mutation suites use isolated fixtures/disposable PostgreSQL or named QA organizations. |

1. Run the required suites recorded in the release report, including the new mail/Calendar tests and original regressions.
2. Record actual pass/fail counts and artifacts; rerun affected checks after a fix. Separate cold navigation preparation from normal interaction deadlines.
3. Review unauthorized/cross-org, concurrency, network/provider failures, RTL/mobile/large-data cases and migration readback.

**Expected:** Every claimed check has actual evidence for the tested version; failing or skipped cases are explicit.

**Failure indicators:** Static source assertions used as workflow proof, ignored failures, mock coverage described as live provider acceptance.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-RELEASE-01 — Staging, production, logs and rollback identity

| Field | Test instructions |
| --- | --- |
| Page/navigation | Staging/production app and release report |
| Exact controls | app-version.json; established deployment scripts; public/security smoke; sanitized logs |
| Permissions | Authorized release operator; Udi Chrome for live visual reads |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Deploys application code and additive schema. Shared-backend mutations are confined to isolated QA data. |

1. Verify the applied migration and private grants after the encrypted backup. Deploy the candidate through the established staging workflow.
2. Run dedicated QA persistence and public/deployed-byte/auth/security checks on staging. Inspect the concrete diff and confirm no secrets/unrelated edits.
3. Commit/push the tested source on its review branch. Promote production only when explicitly authorized for this run; otherwise keep its identity unchanged and return a draft PR.
4. Check production UI/read-only smoke and sanitized logs; record QA cleanup and client acceptance limits. Review the documented code-only rollback without dropping new data tables.

**Expected:** Both environments run the identities intended for the authorized release scope; no critical regression; exact versions/tests/limitations/rollback are recorded.

**Failure indicators:** Version mismatch, fixtures in production, failed build deployed, wrong backend, raw logs/credentials published, or rollback resets client data.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-MAIL-COLD-01 — Cold inbox entry, account isolation and read efficiency

| Field | Test instructions |
| --- | --- |
| Page/navigation | Authenticated startup → Inbox → Tasks → Inbox |
| Exact controls | רענון; תיקיות דואר; loading/error/count labels |
| Permissions | Signed-in user with view permission |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Reads the connected mailbox. Mutations are restricted to the specifically approved disposable draft; no human mailbox is emptied. |

1. Start a fresh QA browser session on Overview and record inbox/status/link API calls before entering Inbox. Enter during loading and after completion.
2. Navigate away and back, reload with a summary snapshot, and manually refresh. Confirm rows stay visible during background refresh.
3. Use isolated provider fixtures for successful empty results, loading failures, mailbox switches and late old responses. Confirm logout removes snapshots.
4. Discard only an approved disposable draft and refresh. Record startup, navigation, manual-refresh and hidden-idle call counts; distinguish synthetic KV measurements from live API counts.

**Expected:** Cached rows appear immediately; a missing snapshot shows loading until success; genuine empty and errors are distinct. Reads coalesce and stale-account results cannot replace current rows.

**Failure indicators:** False zero/empty during first load, duplicate reads, blanked refresh, cross-account summaries or hidden periodic Gmail polling.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-DRIVE-RECOVERY-01 — Diagnose and recover a stale folder association

| Field | Test instructions |
| --- | --- |
| Page/navigation | Disposable project → דרייב |
| Exact controls | ניסיון נוסף; ביטול הקישור הקודם; יצירת תיקייה חדשה; בחירת תיקייה קיימת |
| Permissions | QA administrator with the relevant view/create/edit permissions |
| Required data | A clearly labeled disposable project/folder and controlled recipient; staging shares live Drive |
| Production effect | Only the designated QA association, folder/files and controlled file grant are changed. Do not broaden OAuth scopes to obtain a pass. |

1. Record the linked folder ID, connected account and actual Google folder type/Trash state. Distinguish 401/403/404/non-folder/Trash/rate-limit/provider failures with isolated fixtures.
2. Explicitly unlink only the QA association, preserving Google files; create a fresh QA folder and verify automatic linking after reload.
3. Select that authorized existing folder, inspect files/subfolders and refresh. Record the destination parent and provider/persistence results.
4. Share only a synthetic file to the controlled recipient. Verify successful closure, actionable failure without closure, alias-resolution tracking, and revocation. Leave preexisting/inherited permissions untouched.

**Expected:** Stale links have precise actionable errors. Explicit unlink resets only that creation intent; valid folders persist and controlled sharing can be revoked.

**Failure indicators:** Automatic destructive recovery, forced scope expansion, reused trashed reservation, lost project link, changed real sharing or an unrevokable resolved test recipient.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-PDF-VERSION-01 — Preserve file identity and permissions through an annotated PDF revision

| Field | Test instructions |
| --- | --- |
| Page/navigation | Disposable project → דרייב → synthetic PDF |
| Exact controls | הורדת PDF לעריכה; העלאת גרסת PDF; פתיחת PDF ב-Drive |
| Permissions | QA administrator with the relevant view/create/edit permissions |
| Required data | Synthetic original and annotated PDF; controlled folder/recipient; Foxit if already available |
| Production effect | Updates only the disposable file. No real plan or shared folder is altered. |

1. Upload and open a synthetic PDF; record its file ID, project folder and existing permission list. Download and compare its hash.
2. If Foxit is available and permitted, annotate/measure and save there. Otherwise record that step BLOCKED and use an explicitly labeled annotated fixture for the independent version-upload test.
3. Upload the revised PDF through the existing file row. Verify unchanged file ID/name/project/permissions, one row after reload, and matching downloaded revision bytes.
4. Inspect revision history if available, revoke only the controlled test share and move QA files to recoverable Trash. Never bypass a browser security block.

**Expected:** A revision replaces the intended Drive file without duplicating it or changing access. Editing evidence identifies the actual editor used.

**Failure indicators:** Duplicate file, changed permissions/project association, stale version overwriting a concurrent edit, or a fixture mislabeled as a Foxit execution.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________

## QA-EMAIL-ORIGIN-01 — Retain source correspondence after task notifications

| Field | Test instructions |
| --- | --- |
| Page/navigation | Email → projectless QA task → task correspondence |
| Exact controls | יצירת משימה מהמייל; התכתבות המשימה; המייל המקורי |
| Permissions | QA administrator with the relevant view/create/edit permissions |
| Required data | A dedicated QA organization and records named QA-AUDIT-20261201 |
| Production effect | Creates one labeled QA task and explicitly authorized notice to the controlled recipient only. |

1. Create a projectless task from controlled correspondence and confirm external notifications default off. Save before delivery.
2. Send only an authorized controlled task notice, which creates a distinct current task thread.
3. Open task correspondence and switch between the current thread and המייל המקורי. Confirm original incoming mail and reply remain readable inside the task.
4. Use isolated fixtures to reject stale thread responses and preserve the source reference while switching. Revoke test capability links after acceptance.

**Expected:** The original source remains available even after a new task-delivery thread becomes current; replies target the displayed thread.

**Failure indicators:** A task notice hides/replaces the source reference, account-private correspondence leaks, or a reply targets a stale thread.

**Result:** ☐ PASS ☐ FAIL ☐ BLOCKED ☐ NOT RUN — tester/date/version/evidence: __________
