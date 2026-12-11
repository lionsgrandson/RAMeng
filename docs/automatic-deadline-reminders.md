# Automatic task deadline reminders (internal notifications)

## Supported in this change

- Organization opt-in; default off for existing organizations.
- Per-task inherit, customize, or disable; configurable before/on/overdue calendar-day offsets and a custom local date/time.
- The recipient is the current internal assignee with task (and, where needed, project) read access. No notification is delivered to external assignees or tasks marked completed/deleted.
- Date-only tasks use 09:00 in the workspace time zone. Timed tasks preserve the stored instant, and day offsets preserve local wall-clock time across DST.
- The five-minute Worker scheduler creates existing in-app notification records. The database enforces one delivery per task, recipient, deadline and reminder instant. It catches up within 48 hours but never backfills reminders before enrollment.
- No Gmail send, digest, external reminder, or new task-access link is enabled by this change.

## Release order

1. Verify the migration on disposable Postgres, then apply it to the intended Supabase project through the approved deployment path. Staging and production currently share a database.
2. Deploy the Worker with `TASK_DEADLINE_IN_APP=true` and confirm the recurring job is running on the production deployment. If the flag is absent, no task deadline notifications are generated.
3. Verify with an isolated QA task and an internal test member. Keep organization enrollment off until the reviewer deliberately enables it. Reverting or disabling the Worker flag stops scheduled notifications without removing existing records.
4. Test email and digest delivery as a separate gated release. Keep private external assignment off by default and confirm physical iPhone behavior separately from WebKit emulation.

## Email digest preparation (not delivered)

The internal digest formatter is tested separately from the scheduler. It composes a Hebrew RTL/plain-text preview grouped by project, using only readable, open tasks assigned to the opted-in internal member. It does not read Gmail, create an outbox entry, grant access, or send a message. Production delivery still needs explicit preference persistence, a dedicated deduplicated outbox, recipient and task revalidation at delivery, and controlled delivery QA. External reminder email must remain off without an explicit task-specific opt-in.
