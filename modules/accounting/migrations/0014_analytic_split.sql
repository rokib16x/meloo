-- Splitting a line across tags: rent shared 60/40 between two business lines, a mechanic's wage across three vehicles.
-- A line can now carry several values of one category, each with its share in percent; the shares of one category on one
-- line add up to 100, checked when the transaction commits (so the rows can be written one by one). Reports weight the
-- line's amount by the share. Existing tags are whole (100%).
ALTER TABLE move_line_tag ADD COLUMN share numeric(5, 2) NOT NULL DEFAULT 100 CHECK (share > 0 AND share <= 100);
ALTER TABLE move_line_tag DROP CONSTRAINT move_line_tag_pkey;
ALTER TABLE move_line_tag ADD PRIMARY KEY (line_id, dimension_id, value_id);

CREATE FUNCTION move_tag_share_check() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE total numeric;
BEGIN
  SELECT sum(share) INTO total FROM move_line_tag WHERE line_id = NEW.line_id AND dimension_id = NEW.dimension_id;
  IF total IS NOT NULL AND total <> 100 THEN
    RAISE EXCEPTION 'the shares of one tag category on a line must add up to 100' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER move_line_tag_share AFTER INSERT OR UPDATE ON move_line_tag
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION move_tag_share_check();
