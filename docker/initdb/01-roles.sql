-- Dev-only bootstrap. `meloo` (superuser from POSTGRES_USER) owns the schema and runs migrations.
-- `meloo_app` is what the running app uses: it is NOT a superuser and does NOT bypass row-level security.
-- Change both passwords in any real deployment.
CREATE ROLE meloo_app LOGIN PASSWORD 'meloo_app_dev' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

GRANT CONNECT ON DATABASE meloo TO meloo_app;
GRANT USAGE ON SCHEMA public TO meloo_app;

ALTER DEFAULT PRIVILEGES FOR ROLE meloo IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO meloo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE meloo IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO meloo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE meloo IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO meloo_app;
