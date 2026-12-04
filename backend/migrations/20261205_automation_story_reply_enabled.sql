-- Lets one comment automation also answer replies to the creator's stories.
-- Additive and safe to run while the app is live: existing automations get
-- false, so they behave exactly as before.
alter table public.automations
  add column if not exists story_reply_enabled boolean not null default false;
