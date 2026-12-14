-- Roles get a colour (an index into the shared palette, as leave types do) so the schedule can colour shifts by role.
ALTER TABLE plan_role ADD COLUMN color smallint CHECK (color IS NULL OR color BETWEEN 0 AND 11);
-- Shifts made together by "repeat" share a series id, so a planner can remove one shift or that one and the rest of the series.
ALTER TABLE plan_slot ADD COLUMN series_id uuid;
CREATE INDEX plan_slot_series ON plan_slot (tenant_id, series_id, starts_at) WHERE series_id IS NOT NULL;
-- A planner can let the person on a shift give it back (it becomes an open shift again) until it starts.
ALTER TABLE plan_slot ADD COLUMN allow_release boolean NOT NULL DEFAULT false;
