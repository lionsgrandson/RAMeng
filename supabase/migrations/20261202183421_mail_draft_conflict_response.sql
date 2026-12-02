-- A stale editor is an expected HTTP conflict, not a retryable transaction error.
begin;
create or replace function public.claim_mail_draft(target_user uuid,target_key text,target_context text,expected_revision bigint)
returns public.mail_draft_records language plpgsql security invoker set search_path='' as $$
declare current public.mail_draft_records;
begin
 insert into public.mail_draft_records(user_id,key,context) values(target_user,target_key,target_context) on conflict do nothing;
 select * into current from public.mail_draft_records where user_id=target_user and key=target_key for update;
 if current.revision <> coalesce(expected_revision,0) then
  raise exception 'DRAFT_VERSION_CONFLICT' using errcode='PT409';
 end if;
 if current.busy_until > now() then raise exception 'DRAFT_BUSY' using errcode='PT409'; end if;
 update public.mail_draft_records set revision=revision+1,busy_until=now()+interval '90 seconds',updated_at=now()
 where user_id=target_user and key=target_key returning * into current;
 return current;
end $$;
notify pgrst, 'reload schema';
commit;
