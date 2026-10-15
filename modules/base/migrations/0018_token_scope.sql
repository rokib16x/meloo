-- An API token is read-only unless it was made with write access.
ALTER TABLE api_token ADD COLUMN scope text NOT NULL DEFAULT 'read' CHECK (scope IN ('read', 'write'));
