-- Speeds up automation stats: index the per-automation lookups and count in SQL.
create index if not exists automation_events_automation_type_idx
  on automation_events(automation_id, event_type, status);

create index if not exists automation_interactions_automation_follow_idx
  on automation_interactions(automation_id, follow_status);

create or replace function automation_stats(automation_ids uuid[])
returns table (
  automation_id uuid,
  messages_sent bigint,
  total_clicks bigint,
  followers_gained bigint
)
language sql
stable
as $$
  select
    a.id,
    (select count(*) from automation_events e
      where e.automation_id = a.id and e.status = 'sent'
        and e.event_type in ('opening_dm_sent', 'follow_prompt_sent', 'resource_sent')),
    (select count(*) from automation_events e
      where e.automation_id = a.id and e.event_type = 'button_clicked'),
    (select count(*) from automation_interactions i
      where i.automation_id = a.id and i.follow_status = 'following')
  from unnest(automation_ids) as a(id);
$$;

revoke all on function automation_stats(uuid[]) from public, anon, authenticated;
grant execute on function automation_stats(uuid[]) to service_role;
