-- Website: a small public site for the company (pages, a blog, a contact form), served at /w/<company>/.
CREATE TABLE web_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  site_title text NOT NULL DEFAULT 'Our company' CHECK (btrim(site_title) <> '' AND length(site_title) <= 100),
  -- Where contact form messages are emailed. Empty keeps them in the app only.
  contact_email text CHECK (contact_email IS NULL OR length(contact_email) <= 200),
  -- Nothing is shown to visitors until the site is switched on.
  is_live boolean NOT NULL DEFAULT false
);

CREATE TABLE web_page (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 100000),
  is_published boolean NOT NULL DEFAULT false,
  in_menu boolean NOT NULL DEFAULT false,
  seq integer NOT NULL DEFAULT 10,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug)
);

CREATE TABLE web_post (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  summary text CHECK (summary IS NULL OR length(summary) <= 400),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 100000),
  author_id uuid NOT NULL,
  -- Empty while a draft; the day it goes public once set.
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug),
  FOREIGN KEY (tenant_id, author_id) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE web_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  email text NOT NULL CHECK (length(email) <= 200),
  message text NOT NULL CHECK (btrim(message) <> '' AND length(message) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz,
  UNIQUE (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['web_setting', 'web_page', 'web_post', 'web_message'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
