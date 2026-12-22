-- Supabase serves the public schema over its web API (PostgREST) as `anon`/`authenticated`, and
-- grants them every table by default. The app never reads tables that way (Prisma only; Realtime
-- uses Broadcast plus auth.uid()), so take the rights away, including for tables made later.
-- The role check is for plain Postgres (CI, local tests), where these roles may not exist.
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
  END LOOP;
END $$;
