-- Preserve unchanged historical projectless assignments without authorizing new external account grants.
-- External contacts use externalContactId and the separate project-contact validation trigger.
create or replace function rameng_private.validate_project_workflows()
returns trigger language plpgsql security definer set search_path = '' as $$
declare p jsonb; t jsonb; r jsonb; v text; ids text[];
begin
  -- JSON references are validated where the existing application stores entities.
  -- No business records or personal Google data are copied to a second model.
  if jsonb_typeof(coalesce(new.data->'categories','[]')) <> 'array' or jsonb_typeof(coalesce(new.data->'meetingSummaries','[]')) <> 'array' then raise exception 'Invalid workflow sections'; end if;
  select array_agg(c->>'id') into ids from jsonb_array_elements(coalesce(new.data->'categories','[]')) c;
  if exists(select 1 from jsonb_array_elements(coalesce(new.data->'categories','[]')) c where coalesce(c->>'id','')='' or btrim(coalesce(c->>'name',''))='') or (select count(*) from unnest(ids)) <> (select count(distinct id) from unnest(ids) id) then raise exception 'Invalid categories'; end if;
  for p in select value from jsonb_array_elements(coalesce(new.data->'projects','[]')) loop
    for v in select jsonb_array_elements_text(coalesce(p->'categoryIds','[]')) loop
      if not v=any(coalesce(ids,array[]::text[])) then raise exception 'Unknown project category'; end if;
    end loop;
    for v in select jsonb_array_elements_text(coalesce(p->'contactIds','[]')) loop
      if not exists(select 1 from jsonb_array_elements(coalesce(new.data->'contacts','[]')) c where c->>'id'=v) then raise exception 'Unknown project contact'; end if;
    end loop;
  end loop;
  for t in select value from jsonb_array_elements(coalesce(new.data->'tasks','[]')) union all select value from jsonb_array_elements(coalesce(new.data->'files','[]')) loop
    for v in select jsonb_array_elements_text(coalesce(t->'categoryIds','[]')) loop
      if not v=any(coalesce(ids,array[]::text[])) then raise exception 'Unknown category'; end if;
      if coalesce(t->>'projectId','')<>'' and not exists(select 1 from jsonb_array_elements(coalesce(new.data->'projects','[]')) p_entry where p_entry->>'id'=t->>'projectId' and p_entry->'categoryIds' ? v) then raise exception 'Category is outside project scope'; end if;
    end loop;
    if exists(select 1 from public.memberships m where m.org_id=new.org_id and m.user_id::text=t->>'assigneeId' and m.role='external') and not exists(select 1 from public.project_collaborators c where c.org_id=new.org_id and c.user_id::text=t->>'assigneeId' and c.project_id=t->>'projectId') then
      -- A revoked assignment is retained as history, but new/reassigned tasks require a grant.
      if not exists(select 1 from jsonb_array_elements(coalesce(old.data->'tasks','[]')) old_task where old_task->>'id'=t->>'id' and old_task->>'assigneeId'=t->>'assigneeId' and coalesce(old_task->>'projectId','')=coalesce(t->>'projectId','')) then raise exception 'External assignee requires project access'; end if;
    end if;
  end loop;
  for r in select value from jsonb_array_elements(coalesce(new.data->'meetingSummaries','[]')) loop
    if coalesce(r->>'projectId','')<>'' and not exists(select 1 from jsonb_array_elements(coalesce(new.data->'projects','[]')) p_entry where p_entry->>'id'=r->>'projectId') then raise exception 'Unknown meeting project'; end if;
    for v in select jsonb_array_elements_text(coalesce(r->'taskIds','[]')) loop
      if exists(select 1 from jsonb_array_elements(coalesce(new.data->'tasks','[]')) t_entry where t_entry->>'id'=v and coalesce(t_entry->>'projectId','')<>coalesce(r->>'projectId','')) and not exists(select 1 from jsonb_array_elements(coalesce(old.data->'meetingSummaries','[]')) old_summary where old_summary->>'id'=r->>'id' and old_summary->'taskIds' ? v) then raise exception 'Meeting task is outside project'; end if;
      if not exists(select 1 from jsonb_array_elements(coalesce(new.data->'tasks','[]')) t_entry where t_entry->>'id'=v) and not exists(select 1 from jsonb_array_elements(coalesce(old.data->'meetingSummaries','[]')) old_summary where old_summary->>'id'=r->>'id' and old_summary->'taskIds' ? v) then raise exception 'Unknown meeting task'; end if;
    end loop;
  end loop;
  return new;
end; $$;
revoke all on function rameng_private.validate_project_workflows() from public,anon,authenticated;
