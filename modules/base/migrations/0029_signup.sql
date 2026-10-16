-- Self-service sign-up: a request waits here until the person types the code sent to their email.
-- Not tenant data (the company does not exist yet), like rate_limit. Only a hash of the code is kept, and the password as a
-- slow hash inside `details`; both are removed when the company is created or the request expires.
CREATE TABLE pending_signup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  details jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pending_signup_email_idx ON pending_signup (email);
CREATE INDEX pending_signup_expiry_idx ON pending_signup (expires_at);
