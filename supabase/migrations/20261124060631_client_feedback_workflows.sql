begin;

-- Assignment produces an in-app notification only. Sending is always a separate,
-- reviewed operation. Stop legacy automatic mail already waiting in the queue.
update public.task_notifications set state='cancelled',background_ready=false,error='שמירה פנימית בלבד — שליחה דורשת אישור מפורש' where state in ('pending','failed');
create or replace function rameng_private.notify_task_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
declare t jsonb; recipient uuid; address text;
begin
  for t in select value from jsonb_array_elements(coalesce(new.data->'tasks','[]')) loop
    if coalesce(t->>'assigneeId','')='' or exists(select 1 from jsonb_array_elements(coalesce(old.data->'tasks','[]')) previous where previous->>'id'=t->>'id' and previous->>'assigneeId'=t->>'assigneeId' and nullif(previous->>'projectId','') is not distinct from nullif(t->>'projectId','')) then continue; end if;
    select m.user_id,u.email into recipient,address from public.memberships m join auth.users u on u.id=m.user_id where m.org_id=new.org_id and m.user_id::text=t->>'assigneeId';
    if recipient is not null and address is not null then
      insert into public.task_notifications(org_id,task_id,project_id,user_id,assigned_by,title,email,background_ready,state)
      values(new.org_id,t->>'id',nullif(t->>'projectId',''),recipient,auth.uid(),t->>'title',address,false,'cancelled');
    end if;
  end loop;
  return new;
end; $$;
revoke all on function rameng_private.notify_task_assignment() from public,anon,authenticated;

create table public.task_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,
  contact_id text not null,
  request_key uuid not null,
  recipient text not null,
  subject text not null check(length(subject) between 1 and 250),
  body text not null check(length(body) between 1 and 10000),
  scheduled_at timestamptz not null,
  next_attempt_at timestamptz not null default now(),
  state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain','cancelled')),
  attempts integer not null default 0,
  delivery_started_at timestamptz,
  sent_at timestamptz,
  gmail_message_id text,
  gmail_thread_id text,
  error text,
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  unique(org_id,sender_id,request_key)
);
create index task_deliveries_due_idx on public.task_deliveries(scheduled_at,next_attempt_at) where state='pending';
create index task_deliveries_task_idx on public.task_deliveries(org_id,sender_id,task_id,created_at desc);
alter table public.task_deliveries enable row level security;
revoke all on public.task_deliveries from public,anon,authenticated;
grant select on public.task_deliveries to authenticated;
grant all on public.task_deliveries to service_role;
create policy task_deliveries_sender on public.task_deliveries for select to authenticated
using(sender_id=(select auth.uid()) and public.can_org_action(org_id,'tasks','view') and public.can_org_action(org_id,'communication','view'));

-- Whitelist externally visible task fields. Email-derived descriptions and
-- future internal fields must never become public merely by being added to JSON.
create function rameng_private.feedback_external_task(t jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',t->'id','projectId',t->'projectId','assigneeId',t->'assigneeId','title',t->'title','description',t->'externalDescription','status',t->'status','priority',t->'priority','startDate',t->'startDate','dueDate',t->'dueDate','dueTime',t->'dueTime','dueAt',t->'dueAt','dueTimeZone',t->'dueTimeZone','scheduledTime',t->'scheduledTime','followUpDate',t->'followUpDate','createdAt',t->'createdAt','completedAt',t->'completedAt','completedBy',t->'completedBy','order',t->'order','parentId',t->'parentId','categoryIds',t->'categoryIds','professionId',t->'professionId','colorTag',t->'colorTag'));
$$;
revoke all on function rameng_private.feedback_external_task(jsonb) from public,anon,authenticated;
do $$
declare definition text; updated text;
begin
  definition:=pg_get_functiondef('public.get_workspace_state(uuid)'::regprocedure);
  updated:=replace(definition,'jsonb_agg(t - ''emailTo'' - ''gmailThreadId'' - ''custom'' - ''sourceEmail'')','jsonb_agg(rameng_private.feedback_external_task(t))');
  if updated=definition then raise exception 'External projection definition changed; migration requires review'; end if;
  execute updated;
  definition:=pg_get_functiondef('public.save_workspace_state(uuid,jsonb,bigint)'::regprocedure);
  -- Compatibility clients can submit their filtered view, but the existing
  -- status-only merge below this comparison never accepts their descriptions.
  updated:=replace(definition,'- ''sourceEmail'' - ''completedAt''','- ''sourceEmail'' - ''externalContactId'' - ''externalDescription'' - ''description'' - ''completedAt''');
  if updated=definition then raise exception 'External save definition changed; migration requires review'; end if;
  execute updated;
end; $$;

-- Validate new fields without changing legacy date-only or source records.
create or replace function rameng_private.validate_feedback_fields()
returns trigger language plpgsql set search_path='' as $$
declare t jsonb; old_t jsonb; expected timestamptz;
begin
  if new.data->'categories' is distinct from old.data->'categories' and exists(select 1 from jsonb_array_elements(coalesce(new.data->'categories','[]')) c group by lower(regexp_replace(btrim(c->>'name'),'\s+',' ','g')) having count(*)>1) then raise exception 'duplicate profession name' using errcode='23505'; end if;
  for t in select value from jsonb_array_elements(coalesce(new.data->'tasks','[]')) loop
    select value into old_t from jsonb_array_elements(coalesce(old.data->'tasks','[]')) p where p->>'id'=t->>'id';
    if t is not distinct from old_t then continue; end if;
    if nullif(t->>'externalContactId','') is not null and not exists(select 1 from jsonb_array_elements(coalesce(new.data->'contacts','[]')) c where c->>'id'=t->>'externalContactId') then raise exception 'external contact does not exist' using errcode='23503'; end if;
    if nullif(t->>'dueTime','') is not null then
      if coalesce(t->>'dueDate','') !~ '^\d{4}-\d{2}-\d{2}$' or t->>'dueTime' !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'invalid task deadline' using errcode='22007'; end if;
      expected := ((t->>'dueDate')::date + (t->>'dueTime')::time) at time zone coalesce(nullif(t->>'dueTimeZone',''),'Asia/Jerusalem');
      if nullif(t->>'dueAt','') is null or (t->>'dueAt')::timestamptz <> expected then raise exception 'inconsistent task deadline' using errcode='22007'; end if;
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(coalesce(new.data->'tasks','[]')) email_task where email_task#>>'{sourceEmail,messageId}' is not null group by email_task#>>'{sourceEmail,mailboxUserId}',email_task#>>'{sourceEmail,messageId}' having count(*)>1) then raise exception 'duplicate email task' using errcode='23505'; end if;
  return new;
end; $$;
revoke all on function rameng_private.validate_feedback_fields() from public,anon,authenticated;
create trigger validate_feedback_fields before update on public.workspace_state for each row execute function rameng_private.validate_feedback_fields();

create table public.mail_rewrite_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null default current_date,
  requests integer not null check(requests>0),
  primary key(user_id,usage_day)
);
alter table public.mail_rewrite_usage enable row level security;
revoke all on public.mail_rewrite_usage from public,anon,authenticated;
grant all on public.mail_rewrite_usage to service_role;
create function public.reserve_mail_rewrite(target_user uuid,max_requests integer)
returns boolean language sql security invoker set search_path='' as $$
  with reserved as (
    insert into public.mail_rewrite_usage(user_id,usage_day,requests) values(target_user,(now() at time zone 'UTC')::date,1)
    on conflict(user_id,usage_day) do update set requests=public.mail_rewrite_usage.requests+1
    where public.mail_rewrite_usage.requests<least(greatest(max_requests,1),100)
    returning 1
  ) select exists(select 1 from reserved);
$$;
revoke all on function public.reserve_mail_rewrite(uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_mail_rewrite(uuid,integer) to service_role;
commit;
