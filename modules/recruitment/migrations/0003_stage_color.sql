-- An optional colour for the pipeline stage's board column (empty means the default by position).
ALTER TABLE rec_stage ADD COLUMN color text CHECK (color IS NULL OR color IN ('primary','info','ok','warn','bad','accent','neutral'));
