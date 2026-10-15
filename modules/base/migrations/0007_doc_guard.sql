-- Guards shared by business documents (orders, invoices...): once a document leaves draft, its lines are frozen
-- except for progress counters (quantities received, delivered, billed), and only drafts can be deleted.
-- Usage: CREATE TRIGGER ... EXECUTE FUNCTION doc_lines_guard('parent_table', 'fk_column', 'progress_col', ...).

CREATE FUNCTION doc_lines_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE
  parent_table text := TG_ARGV[0];
  fk text := TG_ARGV[1];
  progress text[] := TG_ARGV[2:];
  parent_id uuid;
  st text;
BEGIN
  parent_id := (to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END) ->> fk)::uuid;
  EXECUTE format('SELECT status FROM %I WHERE id = $1', parent_table) INTO st USING parent_id;
  IF st IS NULL OR st = 'draft' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;   -- parent gone (cascade) or still a draft
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - progress) IS NOT DISTINCT FROM (to_jsonb(OLD) - progress) THEN
    RETURN NEW;                                                  -- only progress counters changed
  END IF;
  RAISE EXCEPTION 'document is not a draft; its lines cannot be changed' USING ERRCODE = '23514';
END
$$;

CREATE FUNCTION doc_delete_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'only drafts can be deleted' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END
$$;
