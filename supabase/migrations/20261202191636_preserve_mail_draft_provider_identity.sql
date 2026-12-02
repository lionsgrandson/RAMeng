-- Keep the canonical owner/context even after a draft is deleted or replaced.
begin;
create table public.mail_draft_provider_owners (
 user_id uuid not null,
 provider_id text not null check(provider_id<>''),
 draft_key text not null,
 primary key(user_id,provider_id),
 foreign key(user_id,draft_key) references public.mail_draft_records(user_id,key) on delete cascade
);
alter table public.mail_draft_provider_owners enable row level security;
revoke all on public.mail_draft_provider_owners from public,anon,authenticated;
grant select,insert on public.mail_draft_provider_owners to service_role;
insert into public.mail_draft_provider_owners(user_id,provider_id,draft_key)
 select user_id,provider_id,key from public.mail_draft_records where provider_id is not null and provider_id<>'';
create function rameng_private.remember_mail_draft_provider()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.provider_id is not null and new.provider_id<>'' then
  insert into public.mail_draft_provider_owners(user_id,provider_id,draft_key)
   values(new.user_id,new.provider_id,new.key) on conflict do nothing;
  if not exists(select 1 from public.mail_draft_provider_owners
   where user_id=new.user_id and provider_id=new.provider_id and draft_key=new.key) then
   raise exception 'DRAFT_PROVIDER_CONTEXT_CONFLICT' using errcode='23505';
  end if;
 end if;
 return new;
end $$;
revoke all on function rameng_private.remember_mail_draft_provider() from public,anon,authenticated;
grant execute on function rameng_private.remember_mail_draft_provider() to service_role;
create trigger remember_mail_draft_provider after insert or update of data on public.mail_draft_records
 for each row execute function rameng_private.remember_mail_draft_provider();
notify pgrst, 'reload schema';
commit;
