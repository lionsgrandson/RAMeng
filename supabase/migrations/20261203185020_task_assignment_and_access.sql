-- Additive: preserve all legacy tasks, contacts and assignments.
create function rameng_private.validate_project_external_assignment()
returns trigger language plpgsql set search_path='' as $$
declare t jsonb; previous jsonb; p jsonb;
begin
  for t in select value from jsonb_array_elements(coalesce(new.data->'tasks','[]')) loop
    select value into previous from jsonb_array_elements(coalesce(old.data->'tasks','[]')) x where x->>'id'=t->>'id';
    if previous is not null and t->>'projectId' is not distinct from previous->>'projectId' and t->>'externalContactId' is not distinct from previous->>'externalContactId' then continue; end if;
    if coalesce(t->>'externalContactId','')='' then continue; end if;
    if not exists(select 1 from jsonb_array_elements(coalesce(new.data->'contacts','[]')) c where c->>'id'=t->>'externalContactId') then raise exception 'האחראי החיצוני אינו קיים' using errcode='23503'; end if;
    if coalesce(t->>'projectId','')='' then continue; end if;
    select value into p from jsonb_array_elements(coalesce(new.data->'projects','[]')) x where x->>'id'=t->>'projectId';
    if p is null or not (coalesce(p->'clientIds','[]') || coalesce(p->'contactIds','[]')) ? (t->>'externalContactId') then
      raise exception 'האחראי החיצוני אינו משויך לפרויקט. בחרו איש קשר מהפרויקט או הסירו את ההקצאה.' using errcode='23514';
    end if;
  end loop;
  return new;
end $$;
revoke all on function rameng_private.validate_project_external_assignment() from public,anon,authenticated;
create trigger validate_project_external_assignment before insert or update on public.workspace_state for each row execute function rameng_private.validate_project_external_assignment();

alter table public.task_deliveries add column access_hash text unique,
  add column access_expires_at timestamptz,
  add column access_revoked_at timestamptz;
create table public.task_access_responses (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.task_deliveries(id) on delete cascade,
  request_key uuid not null,
  body text not null check(length(body) between 1 and 4000),
  status text,
  created_at timestamptz not null default now(),
  unique(delivery_id,request_key)
);
alter table public.task_access_responses enable row level security;
revoke all on public.task_access_responses from public,anon,authenticated;
grant all on public.task_access_responses to service_role;

-- One transaction: validate a live, sent grant, save the response, update the
-- task and notify its internal owner. A repeated request never repeats a response.
create function public.respond_task_access(target_hash text, target_request uuid, response_body text, response_status text default null)
returns void language plpgsql security invoker set search_path='' as $$
declare d public.task_deliveries; w public.workspace_state; t jsonb; p jsonb; c jsonb; recipient uuid; recipient_email text; idx integer;
begin
  select * into d from public.task_deliveries where access_hash=target_hash for update;
  if not found or d.state<>'sent' or d.access_revoked_at is not null or d.access_expires_at<=now() then raise exception 'הקישור אינו זמין' using errcode='42501'; end if;
  select * into w from public.workspace_state where org_id=d.org_id for update;
  select value,ordinality::integer-1 into t,idx from jsonb_array_elements(w.data->'tasks') with ordinality x where value->>'id'=d.task_id;
  select value into c from jsonb_array_elements(w.data->'contacts') x where value->>'id'=d.contact_id;
  select value into p from jsonb_array_elements(w.data->'projects') x where value->>'id'=t->>'projectId';
  if t is null or t->>'externalContactId' is distinct from d.contact_id or lower(btrim(c->>'email')) is distinct from lower(btrim(d.recipient)) or
     (coalesce(t->>'projectId','')<>'' and (p is null or not (coalesce(p->'clientIds','[]') || coalesce(p->'contactIds','[]')) ? d.contact_id)) or
     not exists(select 1 from public.memberships where org_id=d.org_id and user_id=d.sender_id and role<>'external') then raise exception 'הקישור אינו זמין' using errcode='42501'; end if;
  if exists(select 1 from public.task_access_responses where delivery_id=d.id and request_key=target_request) then return; end if;
  if length(btrim(response_body)) not between 1 and 4000 or (response_status is not null and (response_status not in ('בטיפול','בוצע') or not coalesce(w.data->'taskStatuses','[]') ? response_status)) then raise exception 'תגובה או סטטוס אינם תקינים' using errcode='22023'; end if;
  insert into public.task_access_responses(delivery_id,request_key,body,status) values(d.id,target_request,btrim(response_body),response_status);
  t:=t || jsonb_build_object('externalResponseAt',now(),'externalResponse',btrim(response_body));
  if response_status is not null then
    t:=t || jsonb_build_object('status',response_status);
    if response_status='בוצע' then t:=t || jsonb_build_object('completedAt',now()); end if;
  end if;
  update public.workspace_state set data=jsonb_set(w.data,array['tasks',idx::text],t),version=version+1 where org_id=d.org_id;
  select m.user_id,u.email into recipient,recipient_email from public.memberships m join auth.users u on u.id=m.user_id
    where m.org_id=d.org_id and m.role<>'external' and (m.user_id::text=t->>'assigneeId' or m.user_id=d.sender_id)
    order by (m.user_id::text=t->>'assigneeId') desc nulls last limit 1;
  if recipient is not null then
    insert into public.task_notifications(org_id,task_id,project_id,user_id,assigned_by,title,email,state,background_ready)
      values(d.org_id,d.task_id,nullif(t->>'projectId',''),recipient,d.sender_id,'תגובה מאחראי חיצוני: ' || (t->>'title'),recipient_email,'cancelled',false);
  end if;
end $$;
revoke all on function public.respond_task_access(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.respond_task_access(text,uuid,text,text) to service_role;
grant select,update on public.workspace_state to service_role;
grant select on public.memberships,auth.users to service_role;

-- Google-generated file IDs make retried/concurrent folder creation idempotent.
create table public.drive_folder_creations (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  folder_id text not null,
  created_at timestamptz not null default now(),
  primary key(user_id,project_id)
);
alter table public.drive_folder_creations enable row level security;
revoke all on public.drive_folder_creations from public,anon,authenticated;
grant all on public.drive_folder_creations to service_role;
