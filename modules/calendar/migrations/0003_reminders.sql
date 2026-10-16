-- Reminders: a meeting can mail its people a while before it starts (once).
ALTER TABLE cal_event ADD COLUMN reminder_minutes integer CHECK (reminder_minutes IS NULL OR reminder_minutes BETWEEN 5 AND 10080);
ALTER TABLE cal_event ADD COLUMN reminded_at timestamptz;
CREATE INDEX cal_event_reminder ON cal_event (tenant_id, starts_at) WHERE reminder_minutes IS NOT NULL AND reminded_at IS NULL;
