-- Repeating meetings. Each repeat is a real meeting of its own (so lists, busy checks and invitations need no special case);
-- the ones made together share a series, so a change or a removal can reach "this and the following".
ALTER TABLE cal_event ADD COLUMN series_id uuid;
ALTER TABLE cal_event ADD COLUMN repeat text CHECK (repeat IS NULL OR repeat IN ('daily', 'weekly', 'biweekly', 'monthly'));
ALTER TABLE cal_event ADD CONSTRAINT cal_event_series_repeat CHECK ((series_id IS NULL) = (repeat IS NULL));
CREATE INDEX cal_event_series ON cal_event (tenant_id, series_id, starts_at) WHERE series_id IS NOT NULL;
