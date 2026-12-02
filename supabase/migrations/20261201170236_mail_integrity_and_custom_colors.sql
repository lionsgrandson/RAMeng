begin;
create or replace function rameng_private.business_option_area(family text)
returns text language sql immutable set search_path='' as $$
 select case family when 'project_status' then 'projects' when 'contact_status' then 'contacts'
 when 'priority' then 'tasks' when 'task_color' then 'tasks' when 'report_status' then 'reports'
 when 'plan_status' then 'files' when 'quote_status' then 'finance'
 when 'contact_role' then 'contacts' when 'company_type' then 'contacts' when 'contact_tag' then 'contacts' else null end
$$;
alter table public.business_options add constraint task_color_format check
 (family <> 'task_color' or value ~ '^.+ · #[0-9a-f]{6}$');

-- Private mailbox state. Clients cannot read these tables or invoke the claim.
-- The Worker authenticates and authorizes the owner before using its service key.
create table public.mail_draft_records (
 user_id uuid not null references auth.users(id) on delete cascade,
 key text not null check(length(key) between 1 and 1200),
 context text not null check(length(context) between 1 and 1000),
 data jsonb,
 provider_id text generated always as (data->>'draftId') stored,
 revision bigint not null default 0 check(revision >= 0),
 busy_until timestamptz,
 updated_at timestamptz not null default now(),
 primary key(user_id,key)
);
create index mail_draft_records_recent on public.mail_draft_records(user_id,updated_at desc) where data is not null;
create unique index mail_draft_provider_identity on public.mail_draft_records(user_id,provider_id) where provider_id is not null and provider_id <> '';
alter table public.mail_draft_records enable row level security;
revoke all on public.mail_draft_records from public,anon,authenticated;
grant select,insert,update,delete on public.mail_draft_records to service_role;

create or replace function public.claim_mail_draft(target_user uuid,target_key text,target_context text,expected_revision bigint)
returns public.mail_draft_records language plpgsql security invoker set search_path='' as $$
declare current public.mail_draft_records;
begin
 insert into public.mail_draft_records(user_id,key,context) values(target_user,target_key,target_context) on conflict do nothing;
 select * into current from public.mail_draft_records where user_id=target_user and key=target_key for update;
 if current.revision <> coalesce(expected_revision,0) then
  raise exception 'DRAFT_VERSION_CONFLICT' using errcode='40001';
 end if;
 if current.busy_until > now() then raise exception 'DRAFT_BUSY' using errcode='55P03'; end if;
 update public.mail_draft_records set revision=revision+1,busy_until=now()+interval '90 seconds',updated_at=now()
 where user_id=target_user and key=target_key returning * into current;
 return current;
end $$;
revoke all on function public.claim_mail_draft(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.claim_mail_draft(uuid,text,text,bigint) to service_role;

create function public.list_mail_draft_summaries(target_user uuid,search_term text,offset_rows integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(summary),'[]'::jsonb) from (
  select key,context,revision,updated_at,data->>'draftId' as "draftId",data->>'subject' as subject,data->>'to' as "to",data->>'synced' as synced
  from public.mail_draft_records where user_id=target_user and data is not null
   and (coalesce(search_term,'')='' or data->>'subject' ilike '%'||search_term||'%' or data->>'to' ilike '%'||search_term||'%')
  order by updated_at desc,key offset greatest(0,least(offset_rows,100000)) limit 101
 ) summary
$$;
revoke all on function public.list_mail_draft_summaries(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.list_mail_draft_summaries(uuid,text,integer) to service_role;

create table public.mail_send_operations (
 user_id uuid not null references auth.users(id) on delete cascade,
 request_key uuid not null,
 request_hash text not null,
 state text not null check(state in ('sending','sent','failed','uncertain')),
 result jsonb,
 created_at timestamptz not null default now(),
 primary key(user_id,request_key)
);
alter table public.mail_send_operations enable row level security;
revoke all on public.mail_send_operations from public,anon,authenticated;
grant select,insert,update,delete on public.mail_send_operations to service_role;
commit;
