-- Which story replies a comment automation answers when story replies are on:
-- 'any' (the recommended default) or only replies matching its 'keywords'.
-- Additive and safe to run while the app is live.
alter table public.automations
  add column if not exists story_reply_match text not null default 'any'
  check (story_reply_match in ('any', 'keywords'));
