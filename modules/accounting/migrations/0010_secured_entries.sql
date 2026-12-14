-- Secured entries: every posted entry gets a fingerprint (SHA-256) of its number, date, journal and lines, chained to the
-- previous posted entry of the same journal. Changing or removing a posted entry behind the application's back breaks the
-- chain from that entry on, and the integrity check (accounting.integrity) shows where.
-- The fingerprint is written at commit (a deferred trigger), when the entry's lines are all there, by a function that runs
-- with the owner's rights; the app role can only read the table.
CREATE TABLE move_hash (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  move_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  seq bigint NOT NULL CHECK (seq > 0),
  prev_hash text,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, move_id),
  UNIQUE (tenant_id, journal_id, seq),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id)
);

-- What the fingerprint covers. Amounts are written with their two decimals, so 10 and 10.00 can't differ.
CREATE FUNCTION move_digest(p_move uuid) RETURNS text LANGUAGE sql STABLE SET search_path = public AS
$$
  SELECT m.number || '|' || m.move_date::text || '|' || m.journal_id::text || '|' ||
         COALESCE(string_agg(l.seq::text || ':' || l.account_id::text || ':' || l.debit::text || ':' || l.credit::text || ':' || COALESCE(l.party_id::text, ''), ';' ORDER BY l.seq), '')
    FROM move m LEFT JOIN move_line l ON l.move_id = m.id
   WHERE m.id = p_move
   GROUP BY m.id, m.number, m.move_date, m.journal_id
$$;

CREATE FUNCTION move_hash_append(p_tenant uuid, p_move uuid, p_journal uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE prev record;
BEGIN
  IF EXISTS (SELECT 1 FROM move_hash WHERE tenant_id = p_tenant AND move_id = p_move) THEN RETURN; END IF;
  -- One writer per journal at a time, so the chain never forks.
  PERFORM pg_advisory_xact_lock(hashtextextended('move_hash:' || p_tenant::text || ':' || p_journal::text, 0));
  SELECT seq, hash INTO prev FROM move_hash WHERE tenant_id = p_tenant AND journal_id = p_journal ORDER BY seq DESC LIMIT 1;
  INSERT INTO move_hash (tenant_id, move_id, journal_id, seq, prev_hash, hash)
  VALUES (p_tenant, p_move, p_journal, COALESCE(prev.seq, 0) + 1, prev.hash,
          encode(sha256(convert_to(COALESCE(prev.hash, '') || '|' || move_digest(p_move), 'UTF8')), 'hex'));
END
$$;

CREATE FUNCTION move_hash_on_post() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
BEGIN
  IF NEW.status = 'posted' THEN PERFORM move_hash_append(NEW.tenant_id, NEW.id, NEW.journal_id); END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER move_hash_on_post AFTER INSERT OR UPDATE ON move DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION move_hash_on_post();

ALTER TABLE move_hash ENABLE ROW LEVEL SECURITY;
ALTER TABLE move_hash FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON move_hash USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON move_hash FROM meloo_app;
  END IF;
END $$;

-- Entries posted before this: chained in the order they were posted.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tenant_id, id, journal_id FROM move WHERE status = 'posted' ORDER BY tenant_id, journal_id, posted_at, created_at, number LOOP
    PERFORM move_hash_append(r.tenant_id, r.id, r.journal_id);
  END LOOP;
END $$;
