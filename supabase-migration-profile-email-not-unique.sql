-- ============================================================================
-- The same contact email may be used on more than one spellcaster profile.
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'sc_profiles'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) ILIKE '%email%'
  LOOP
    EXECUTE format('ALTER TABLE sc_profiles DROP CONSTRAINT %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT i.indexrelid::regclass AS idx
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace nsp ON nsp.oid = c.relnamespace
    WHERE nsp.nspname = 'public'
      AND c.relname = 'sc_profiles'
      AND i.indisunique
      AND pg_get_indexdef(i.indexrelid) ILIKE '%(email)%'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS %s', r.idx);
  END LOOP;
END $$;
