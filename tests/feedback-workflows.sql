begin;
create function pg_temp.feedback_assert(ok boolean,message text) returns void language plpgsql as $$begin if ok is not true then raise exception 'feedback: %',message; end if; end$$;
insert into auth.users(id,email) values('50000000-0000-0000-0000-000000000001','manager@example.test'),('50000000-0000-0000-0000-000000000002','outsider@example.test'),('50000000-0000-0000-0000-000000000003','external@example.test');
insert into public.organizations(id,name) values('60000000-0000-0000-0000-000000000001','Feedback QA'),('60000000-0000-0000-0000-000000000002','Other tenant');
insert into public.memberships(org_id,user_id,role) values('60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','admin'),('60000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002','admin'),('60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000003','external');
insert into public.workspace_state(org_id,data) values('60000000-0000-0000-0000-000000000001','{"projects":[{"id":"p","name":"Project","clientIds":["c"],"categoryIds":[]}],"contacts":[{"id":"c","name":"Architect","email":"architect@example.test"}],"tasks":[{"id":"t","projectId":"p","title":"Task","description":"PRIVATE EMAIL BODY","status":"בטיפול","custom":{},"dueDate":"2026-11-25"}],"categories":[],"taskStatuses":["בטיפול","בוצע"]}');
set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000001',true);
select public.set_project_collaborator('60000000-0000-0000-0000-000000000001','p','50000000-0000-0000-0000-000000000003',true);
reset role;
update public.workspace_state set data=jsonb_set(data,'{tasks,0,assigneeId}','"50000000-0000-0000-0000-000000000003"') where org_id='60000000-0000-0000-0000-000000000001';
select pg_temp.feedback_assert((select bool_and(state='cancelled' and not background_ready) from public.task_notifications where org_id='60000000-0000-0000-0000-000000000001'),'assignment never queues external mail');
update public.workspace_state set data=jsonb_set(jsonb_set(jsonb_set(jsonb_set(data,'{tasks,0,dueTime}','"14:30"'),'{tasks,0,dueAt}','"2026-11-25T12:30:00Z"'),'{tasks,0,dueTimeZone}','"Asia/Jerusalem"'),'{tasks,0,externalContactId}','"c"') where org_id='60000000-0000-0000-0000-000000000001';
do $$begin
  begin update public.workspace_state set data=jsonb_set(data,'{tasks,0,dueAt}','"2026-11-25T14:30:00Z"') where org_id='60000000-0000-0000-0000-000000000001';raise exception 'accepted inconsistent deadline';exception when datetime_field_overflow or invalid_datetime_format then null;end;
  begin update public.workspace_state set data=jsonb_set(data,'{tasks,0,externalContactId}','"unknown"') where org_id='60000000-0000-0000-0000-000000000001';raise exception 'accepted unknown contact';exception when foreign_key_violation then null;end;
  begin update public.workspace_state set data=jsonb_set(data,'{categories}','[{"id":"a","name":"חשמל"},{"id":"b","name":" חשמל "}]') where org_id='60000000-0000-0000-0000-000000000001';raise exception 'accepted duplicate profession';exception when unique_violation then null;end;
end$$;
insert into public.task_deliveries(org_id,sender_id,task_id,contact_id,request_key,recipient,subject,body,scheduled_at) values('60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','t','c','70000000-0000-0000-0000-000000000001','architect@example.test','Shared subject','Reviewed content','2027-01-01T12:00:00Z');
set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000001',true);
select pg_temp.feedback_assert((select count(*)=1 from public.task_deliveries),'sender can inspect delivery');
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000002',true);
select pg_temp.feedback_assert((select count(*)=0 from public.task_deliveries),'other tenant cannot inspect delivery');
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000003',true);
select pg_temp.feedback_assert((select count(*)=0 from public.task_deliveries),'external contact cannot inspect internal outbox');
select pg_temp.feedback_assert((select data#>>'{tasks,0,description}' is null and data#>>'{tasks,0,externalContactId}' is null and data#>>'{tasks,0,dueTime}'='14:30' from public.get_workspace_state('60000000-0000-0000-0000-000000000001')),'external task projection hides internal email and contact while preserving deadline');
reset role;
select pg_temp.feedback_assert(not has_table_privilege('authenticated','public.task_deliveries','INSERT,UPDATE,DELETE') and not has_table_privilege('anon','public.task_deliveries','SELECT'),'outbox mutations are service-only');
select pg_temp.feedback_assert(not has_function_privilege('authenticated','public.reserve_mail_rewrite(uuid,integer)','EXECUTE'),'rewrite reservations are service-only');
set local role service_role;
select pg_temp.feedback_assert(public.reserve_mail_rewrite('50000000-0000-0000-0000-000000000001',2),'first rewrite reservation');
select pg_temp.feedback_assert(public.reserve_mail_rewrite('50000000-0000-0000-0000-000000000001',2),'second rewrite reservation');
select pg_temp.feedback_assert(not public.reserve_mail_rewrite('50000000-0000-0000-0000-000000000001',2),'rewrite cap enforced atomically');
reset role;
select pg_temp.feedback_assert((select bool_and(relrowsecurity) from pg_class where oid in ('public.task_deliveries'::regclass,'public.mail_rewrite_usage'::regclass)),'new tables enforce RLS');
-- Project assignment rules are enforced for service writes too.
do $$begin
 begin update public.workspace_state set data=jsonb_set(data,'{tasks,0,externalContactId}','"unknown"') where org_id='60000000-0000-0000-0000-000000000001';raise exception 'accepted unrelated assignment';exception when foreign_key_violation then null;end;
 begin update public.workspace_state set data=jsonb_set(data,'{tasks,0,projectId}','"unrelated"') where org_id='60000000-0000-0000-0000-000000000001';raise exception 'accepted changed project';exception when check_violation then null;end;
end$$;
update public.task_deliveries set state='sent',access_hash=repeat('a',64),access_expires_at=now()+interval '1 day' where org_id='60000000-0000-0000-0000-000000000001';
set local role service_role;
select public.respond_task_access(repeat('a',64),'71000000-0000-0000-0000-000000000001','Controlled external response','בוצע');
select public.respond_task_access(repeat('a',64),'71000000-0000-0000-0000-000000000001','Controlled external response','בוצע');
reset role;
select pg_temp.feedback_assert((select count(*)=1 from public.task_access_responses),'response replay is idempotent');
select pg_temp.feedback_assert((select data#>>'{tasks,0,status}'='בוצע' and data#>>'{tasks,0,externalResponse}'='Controlled external response' from public.workspace_state where org_id='60000000-0000-0000-0000-000000000001'),'external response updates the scoped task');
select pg_temp.feedback_assert((select count(*)=1 from public.task_notifications where title like 'תגובה מאחראי חיצוני:%' and state='cancelled' and not background_ready),'one internal notification with no automatic email');
select pg_temp.feedback_assert(not has_table_privilege('authenticated','public.task_access_responses','SELECT,INSERT,UPDATE,DELETE') and not has_function_privilege('authenticated','public.respond_task_access(text,uuid,text,text)','EXECUTE'),'external response access is service-only');
update public.task_deliveries set access_revoked_at=now() where org_id='60000000-0000-0000-0000-000000000001';
do $$begin
 begin perform public.respond_task_access(repeat('a',64),'71000000-0000-0000-0000-000000000002','Must fail',null);raise exception 'accepted revoked grant';exception when insufficient_privilege then null;end;
end$$;
-- Historical projectless external account assignments predate the UPDATE trigger.
insert into public.memberships(org_id,user_id,role) values('60000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000003','external');
insert into public.workspace_state(org_id,data) values('60000000-0000-0000-0000-000000000002','{"projects":[],"contacts":[{"id":"c","name":"Architect","email":"architect@example.test"}],"tasks":[{"id":"legacy","title":"Legacy","status":"בטיפול","assigneeId":"50000000-0000-0000-0000-000000000003"},{"id":"other","title":"Other","status":"בטיפול"}],"taskStatuses":["בטיפול","בוצע"],"categories":[],"meetingSummaries":[]}');
update public.workspace_state set data=jsonb_set(data,'{tasks,1,title}','"Changed"') where org_id='60000000-0000-0000-0000-000000000002';
select pg_temp.feedback_assert((select data#>>'{tasks,1,title}'='Changed' from public.workspace_state where org_id='60000000-0000-0000-0000-000000000002'),'historical projectless account does not block unrelated save');
do $$begin
 begin
  update public.workspace_state set data=jsonb_set(data,'{tasks,1,assigneeId}','"50000000-0000-0000-0000-000000000003"') where org_id='60000000-0000-0000-0000-000000000002';
  raise exception 'unexpected assignment accepted';
 exception when raise_exception then
  if sqlerrm <> 'External assignee requires project access' then raise; end if;
 end;
end$$;
update public.workspace_state set data=jsonb_set(data,'{tasks,1,externalContactId}','"c"') where org_id='60000000-0000-0000-0000-000000000002';
select pg_temp.feedback_assert((select data#>>'{tasks,1,externalContactId}'='c' from public.workspace_state where org_id='60000000-0000-0000-0000-000000000002'),'projectless contact assignment needs no project access');
rollback;
