-- Messages and pictures the customer screen cycles through while no sale is being rung up (offers, opening hours, a thank-you).
CREATE TABLE pos_slide (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  image_url text,
  position int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (image_url IS NULL OR image_url ~ '^https://')
);
ALTER TABLE pos_slide ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_slide FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_slide USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
