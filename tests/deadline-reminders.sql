-- Isolated fixture: changes roll back.
begin;
insert into auth.users(id,email) values
('33000000-0000-0000-0000-000000000001','reminder-owner@example.test'),
('33000000-0000-0000-0000-000000000002','reminder-external@example.test'),
('33000000-0000-0000-0000-000000000003','reminder-denied@example.test');
insert into public.organizations(id) values ('44000000-0000-0000-0000-000000000001');
insert into public.memberships(org_id,user_id,role,permissions) values
('44000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000001','admin',null),
('44000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000002','external',null),
('44000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000003','viewer','{"tasks":{"view":false}}');
insert into public.workspace_state(org_id,data) values ('44000000-0000-0000-0000-000000000001', $json$
{"taskStatuses":["טרם התחיל","בתהליך","בוצע"],"settings":{"timeZone":"Asia/Jerusalem","deadlineReminders":{"enabled":true,"days":[-1,0,1],"enabledAt":"2026-03-20T00:00:00Z"}},
 "tasks":[
 {"id":"timed","title":"משימה א","assigneeId":"33000000-0000-0000-0000-000000000001","dueDate":"2026-03-27","dueAt":"2026-03-27T06:00:00Z"},
 {"id":"all-day","assigneeId":"33000000-0000-0000-0000-000000000001","dueDate":"2026-03-27","deadlineReminders":{"mode":"custom","days":[0],"customAt":"2026-03-27T08:00","enabledAt":"2026-03-20T00:00:00Z"}},
 {"id":"off","assigneeId":"33000000-0000-0000-0000-000000000001","dueDate":"2026-03-27","deadlineReminders":{"mode":"off"}},
 {"id":"completed","assigneeId":"33000000-0000-0000-0000-000000000001","dueDate":"2026-03-27","status":"בוצע"},
 {"id":"external","assigneeId":"33000000-0000-0000-0000-000000000002","dueDate":"2026-03-27"},
 {"id":"denied","assigneeId":"33000000-0000-0000-0000-000000000003","dueDate":"2026-03-27"},
 {"id":"invalid","assigneeId":"33000000-0000-0000-0000-000000000001","dueDate":"2026-02-31"}
 ]}
$json$);
do $$begin
 if has_function_privilege('authenticated','public.deliver_task_deadline_reminders(timestamptz)','EXECUTE') or has_function_privilege('anon','public.deliver_task_deadline_reminders(timestamptz)','EXECUTE') then
   raise exception 'Reminder job is not service-only';
 end if;
end$$;
set local role service_role;
do $$begin
 if public.deliver_task_deadline_reminders('2026-03-26 06:59:59Z')<>0 then raise exception 'DST: fired an hour early'; end if;
 if public.deliver_task_deadline_reminders('2026-03-26 07:00:00Z')<>1 then raise exception 'DST: day-before reminder wrong'; end if;
 if public.deliver_task_deadline_reminders('2026-03-27 05:00:00Z')<>1 then raise exception 'Custom reminder missing'; end if;
 if public.deliver_task_deadline_reminders('2026-03-27 06:00:00Z')<>2 then raise exception 'Timed and all-day reminders missing'; end if;
 if public.deliver_task_deadline_reminders('2026-03-27 06:05:00Z')<>0 then raise exception 'Duplicate delivered'; end if;
 if exists(select 1 from public.task_notifications where deadline_reminder_key is not null and (background_ready or assigned_by is not null or state <> 'sent')) then raise exception 'In-app reminder entered email outbox'; end if;
end$$;
reset role;
update public.workspace_state set data=jsonb_set(data,'{tasks,0,dueAt}','"2026-04-04T06:00:00Z"')
where org_id='44000000-0000-0000-0000-000000000001';
set local role service_role;
do $$begin
 if public.deliver_task_deadline_reminders('2026-03-28 06:00:00Z')<>0 then raise exception 'Moved deadline still fired'; end if;
 if public.deliver_task_deadline_reminders('2026-04-03 06:00:00Z')<>1 then raise exception 'Moved deadline not recalculated'; end if;
end$$;
reset role;
grant select on public.memberships to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','33000000-0000-0000-0000-000000000001',true);
select public.read_task_notification((select id from public.task_notifications where deadline_reminder_key is not null and task_id='timed' order by created_at limit 1));
do $$begin
 if (select count(*) from public.task_notifications where deadline_reminder_key is not null and read_at is not null)<>1 then raise exception 'Reminder read state did not persist'; end if;
end$$;
rollback;
