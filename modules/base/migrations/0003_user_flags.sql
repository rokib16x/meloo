-- Admin-created users and admin password resets must pick their own password at first sign-in.
ALTER TABLE app_user ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
