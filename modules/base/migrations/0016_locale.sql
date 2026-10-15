-- Each person's language. Empty means "follow the browser".
ALTER TABLE app_user ADD COLUMN locale text CHECK (locale IN ('en', 'bn'));
