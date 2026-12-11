-- Internal deadline notifications only. Does not turn on Gmail or external delivery.
alter table public.task_notifications add column deadline_reminder_key text;
create unique index task_notifications_deadline_key
  on public.task_notifications(org_id,task_id,user_id,deadline_reminder_key)
  where deadline_reminder_key is not null;

create function rameng_private.deadline_reminder_instant(raw text, zone_name text)
returns timestamptz language plpgsql stable set search_path='' as $$
begin
  if raw ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)$' then
    return raw::timestamptz;
  elsif raw ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' then
    return raw::timestamp at time zone zone_name;
  end if;
  return null;
exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
  return null;
end $$;
revoke all on function rameng_private.deadline_reminder_instant(text,text) from public, anon, authenticated;
grant usage on schema rameng_private to service_role;
grant execute on function public.workspace_permission_allowed(text,jsonb,text,text) to service_role;
grant execute on function rameng_private.deadline_reminder_instant(text,text) to service_role;

create function public.deliver_task_deadline_reminders(run_at timestamptz default now())
returns integer language sql security invoker set search_path='' as $$
  with enabled as materialized (
    select w.org_id, t.value task, m.user_id, ''::text email,
      case when t.value#>>'{deadlineReminders,mode}'='custom'
         then t.value->'deadlineReminders' else w.data#>'{settings,deadlineReminders}' end settings,
      z.name zone_name
    from public.workspace_state w
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(w.data->'tasks')='array' then w.data->'tasks' else '[]'::jsonb end
    ) t(value)
    join public.memberships m on m.org_id=w.org_id and m.user_id::text=t.value->>'assigneeId'
    join lateral (
      select coalesce((select name from pg_timezone_names where name=coalesce(
        nullif(t.value->>'dueTimeZone',''),w.data#>>'{settings,timeZone}')), 'Asia/Jerusalem') as name
    ) z on true
    where m.role<>'external'
      and public.workspace_permission_allowed(m.role,m.permissions,'tasks','view')
      and (nullif(t.value->>'projectId','') is null
           or public.workspace_permission_allowed(m.role,m.permissions,'projects','view'))
      and nullif(t.value->>'id','') is not null
      and nullif(t.value->>'dueDate','') is not null
      and coalesce(t.value->>'status','') not in ('בוצע','סגור')
      and nullif(t.value->>'completedAt','') is null
      and coalesce(t.value#>>'{deadlineReminders,mode}','inherit') <> 'off'
      and (t.value#>>'{deadlineReminders,mode}'='custom' or w.data#>>'{settings,deadlineReminders,enabled}'='true')
  ), clocks as materialized (
    select *, coalesce(
      rameng_private.deadline_reminder_instant(task->>'dueAt',zone_name),
      rameng_private.deadline_reminder_instant((task->>'dueDate')||'T'||coalesce(nullif(task->>'dueTime',''),'09:00'),zone_name)
    ) deadline,
    rameng_private.deadline_reminder_instant(settings->>'enabledAt','UTC') activated
    from enabled
  ), moments as (
    select c.*, r.fire_at, r.kind from clocks c
    cross join lateral (
      select ((c.deadline at time zone c.zone_name) + make_interval(days => (item.value::text)::integer)) at time zone c.zone_name as fire_at,
        case when item.value::text='0' then 'due' when left(item.value::text,1)='-' then 'before' else 'overdue' end as kind
      from jsonb_array_elements(case when jsonb_typeof(c.settings->'days')='array'
        then c.settings->'days' else '[]'::jsonb end) item(value)
      where item.value::text ~ '^-?([0-9]|[12][0-9]|30)$'
      union all
      select rameng_private.deadline_reminder_instant(c.settings->>'customAt',c.zone_name), 'custom'
      where c.task#>>'{deadlineReminders,mode}'='custom'
    ) r
    where c.deadline is not null and c.activated is not null
  ), candidates as (
    select distinct on (org_id,task->>'id',user_id,fire_at)
      org_id, task, user_id, email, kind, fire_at,
      extract(epoch from deadline)::text || ':' || extract(epoch from fire_at)::text as reminder_key
    from moments
    where fire_at <= run_at and fire_at >= greatest(activated,run_at-interval '48 hours')
    order by org_id, task->>'id', user_id, fire_at, kind
  ), added as (
    insert into public.task_notifications
      (org_id,task_id,project_id,user_id,title,email,state,background_ready,deadline_reminder_key,created_at)
    select c.org_id,c.task->>'id',nullif(c.task->>'projectId',''),c.user_id,
      (case c.kind when 'before' then 'מועד המשימה מתקרב: ' when 'due' then 'מועד המשימה הגיע: '
        when 'overdue' then 'משימה באיחור: ' else 'תזכורת למשימה: ' end)||left(coalesce(c.task->>'title',''),250),
      c.email,'sent',false,c.reminder_key,run_at
    from candidates c
    where not exists (
      select 1 from public.task_notifications n where n.org_id=c.org_id and n.task_id=c.task->>'id'
        and n.user_id=c.user_id and n.deadline_reminder_key=c.reminder_key
    )
    order by c.fire_at, c.org_id, c.task->>'id', c.user_id
    limit 100
    on conflict (org_id,task_id,user_id,deadline_reminder_key) where deadline_reminder_key is not null do nothing
    returning 1
  )
  select count(*)::integer from added
$$;
revoke all on function public.deliver_task_deadline_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.deliver_task_deadline_reminders(timestamptz) to service_role;
