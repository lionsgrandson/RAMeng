begin;
insert into auth.users(id,email) values('fa000000-0000-0000-0000-000000000001','mail-a@example.test'),('fa000000-0000-0000-0000-000000000002','mail-b@example.test');
insert into public.organizations(id,name) values('fb000000-0000-0000-0000-000000000001','Mail QA');
insert into public.memberships(org_id,user_id,role) values('fb000000-0000-0000-0000-000000000001','fa000000-0000-0000-0000-000000000001','admin');
set local role service_role;
select public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',0);
do $$begin
 begin perform public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',0);raise exception 'Stale save succeeded';exception when sqlstate 'PT409' then null;end;
 begin perform public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',1);raise exception 'Concurrent save succeeded';exception when sqlstate 'PT409' then null;end;
end$$;
update public.mail_draft_records set busy_until=null,data='{"subject":"keep","draftId":"one"}' where key='draft';
select public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',1);
update public.mail_draft_records set data=null,busy_until=null where key='draft';
do $$begin
 begin perform public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',1);raise exception 'Deleted draft recreated';exception when sqlstate 'PT409' then null;end;
 if (select revision from public.mail_draft_records where key='draft')<>2 then raise exception 'Tombstone lost';end if;
 if not exists(select 1 from public.mail_draft_provider_owners where provider_id='one' and draft_key='draft') then raise exception 'Deleted provider identity lost';end if;
end$$;
-- A newly loaded editor can intentionally start fresh after observing deletion.
select public.claim_mail_draft('fa000000-0000-0000-0000-000000000001','draft','compose:qa',2);
update public.mail_draft_records set data='{"subject":"searchable subject","to":"target@example.test","draftId":"same-provider-id"}' where key='draft';
do $$begin
 begin insert into public.mail_draft_records(user_id,key,context,data) values('fa000000-0000-0000-0000-000000000001','other-context','other','{"draftId":"same-provider-id"}');raise exception 'Provider draft alias bypassed revision protection';exception when unique_violation then null;end;
 begin insert into public.mail_draft_records(user_id,key,context,data) values('fa000000-0000-0000-0000-000000000001','retired-alias','other','{"draftId":"one"}');raise exception 'Retired provider identity reassigned';exception when unique_violation then null;end;
 if jsonb_array_length(public.list_mail_draft_summaries('fa000000-0000-0000-0000-000000000001','target@example.test',0))<>1 then raise exception 'Recipient search failed';end if;
 if jsonb_array_length(public.list_mail_draft_summaries('fa000000-0000-0000-0000-000000000002','searchable',0))<>0 then raise exception 'Other mailbox leaked';end if;
end$$;
insert into public.mail_send_operations(user_id,request_key,request_hash,state) values('fa000000-0000-0000-0000-000000000001','fc000000-0000-0000-0000-000000000001','hash','sending');
do $$begin
 begin insert into public.mail_send_operations(user_id,request_key,request_hash,state) values('fa000000-0000-0000-0000-000000000001','fc000000-0000-0000-0000-000000000001','hash','sending');raise exception 'Duplicate send accepted';exception when unique_violation then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','fa000000-0000-0000-0000-000000000001',true);
do $$begin
 if has_table_privilege('authenticated','public.mail_draft_records','select') or has_table_privilege('anon','public.mail_send_operations','insert') or has_function_privilege('authenticated','public.claim_mail_draft(uuid,text,text,bigint)','execute') then raise exception 'Private mailbox access leaked';end if;
 if has_table_privilege('authenticated','public.mail_draft_provider_owners','select') then raise exception 'Private provider identity access leaked';end if;
end$$;
select public.create_business_option('fb000000-0000-0000-0000-000000000001','task_color','כחול מיוחד · #123abc');
do $$begin
 if not exists(select 1 from public.business_options where family='task_color' and value='כחול מיוחד · #123abc') then raise exception 'Custom color not persisted';end if;
 begin perform public.create_business_option('fb000000-0000-0000-0000-000000000001','task_color','invalid');raise exception 'Invalid color accepted';exception when check_violation then null;end;
end$$;
reset role;
update public.memberships set role='viewer' where user_id='fa000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$begin
 begin perform public.create_business_option('fb000000-0000-0000-0000-000000000001','task_color','אסור · #123456');raise exception 'Viewer created color';exception when insufficient_privilege then null;end;
end$$;
rollback;
select 'mail-integrity' as suite,'passed' as result;
