-- One lock per company instead of one per journal while fingerprints are written at commit. A transaction can post to
-- several journals (an invoice books sales and stock valuation), in either order, so per-journal locks could deadlock
-- two commits; a single lock can't. It is held only for the moment the fingerprints are written.
CREATE OR REPLACE FUNCTION move_hash_append(p_tenant uuid, p_move uuid, p_journal uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE prev record;
BEGIN
  IF EXISTS (SELECT 1 FROM move_hash WHERE tenant_id = p_tenant AND move_id = p_move) THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('move_hash:' || p_tenant::text, 0));
  SELECT seq, hash INTO prev FROM move_hash WHERE tenant_id = p_tenant AND journal_id = p_journal ORDER BY seq DESC LIMIT 1;
  INSERT INTO move_hash (tenant_id, move_id, journal_id, seq, prev_hash, hash)
  VALUES (p_tenant, p_move, p_journal, COALESCE(prev.seq, 0) + 1, prev.hash,
          encode(sha256(convert_to(COALESCE(prev.hash, '') || '|' || move_digest(p_move), 'UTF8')), 'hex'));
END
$$;
