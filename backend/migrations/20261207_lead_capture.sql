-- Lead capture: an automation can ask for name, email and phone in the DM
-- before sending its resource. Settings live on the automation; answers live
-- on the person's interaction. Both columns are optional and default to null.
alter table automations add column if not exists lead_capture jsonb;
alter table automation_interactions add column if not exists lead_data jsonb;
