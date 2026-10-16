-- Signing: a request pins one version of a document's file, sends a private link to each signer, and records who signed it, when, from where, and a fingerprint of the file.
CREATE TABLE sign_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  document_id uuid NOT NULL,
  file_id uuid NOT NULL,
  -- SHA-256 of the file as it was when the request was made: proof of exactly what was signed.
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  message text CHECK (message IS NULL OR length(message) <= 2000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, document_id) REFERENCES doc_document (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE sign_signer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND length(email) <= 200),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'signed', 'declined')),
  signed_at timestamptz,
  signed_name text CHECK (signed_name IS NULL OR length(signed_name) <= 120),
  -- A PNG drawn on the signing page, as a data URL. Optional: typing one's name also counts.
  signature_png text CHECK (signature_png IS NULL OR (signature_png LIKE 'data:image/png;base64,%' AND length(signature_png) <= 200000)),
  signed_from text CHECK (signed_from IS NULL OR length(signed_from) <= 80),
  decline_reason text CHECK (decline_reason IS NULL OR length(decline_reason) <= 500),
  UNIQUE (tenant_id, id),
  UNIQUE (request_id, email),
  CHECK ((status = 'pending') = (signed_at IS NULL)),
  FOREIGN KEY (tenant_id, request_id) REFERENCES sign_request (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sign_request', 'sign_signer'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
