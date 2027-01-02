-- =============================================================
-- Goonj Pass - Read-Only Database Security & Storage Verification
-- Paste into Supabase SQL Editor after running migrations (001 through 009).
-- Every query below is strictly read-only (SELECT only).
-- =============================================================

-- 1. Application functions in public (excludes Supabase-managed rls_auto_enable):
--    anon_can_execute and authenticated_can_execute MUST ALL BE FALSE,
--    service_role_can_execute MUST ALL BE TRUE, security_definer MUST ALL BE TRUE,
--    and function_settings MUST show search_path on all 21 functions.
select
  p.oid::regprocedure::text                                    as function_signature,
  p.prosecdef                                                  as security_definer,
  has_function_privilege('anon',          p.oid, 'EXECUTE')    as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE')    as authenticated_can_execute,
  has_function_privilege('service_role',  p.oid, 'EXECUTE')    as service_role_can_execute,
  p.proconfig                                                  as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
  and p.proname <> 'rls_auto_enable'
order by 1;

-- 2. Public tables RLS (all 15 tables after 001-009):
--    rls_enabled MUST BE TRUE on every table, and policy_count MUST BE 0.
select
  t.tablename                                                  as table_name,
  t.rowsecurity                                                as rls_enabled,
  count(pol.policyname)                                        as policy_count
from pg_tables t
left join pg_policies pol
  on pol.schemaname = t.schemaname
 and pol.tablename  = t.tablename
where t.schemaname = 'public'
group by t.tablename, t.rowsecurity
order by t.tablename;

-- 3. Public table privileges (004-009), checked ONE PRIVILEGE AT A TIME (never comma lists):
--    service_role_has_crud MUST ALL BE TRUE, and
--    anon_has_any_privilege / authenticated_has_any_privilege MUST ALL BE FALSE.
select
  c.relname                                                    as table_name,
  (
    has_table_privilege('service_role', c.oid, 'SELECT') and
    has_table_privilege('service_role', c.oid, 'INSERT') and
    has_table_privilege('service_role', c.oid, 'UPDATE') and
    has_table_privilege('service_role', c.oid, 'DELETE')
  )                                                            as service_role_has_crud,
  (
    has_table_privilege('anon', c.oid, 'SELECT') or
    has_table_privilege('anon', c.oid, 'INSERT') or
    has_table_privilege('anon', c.oid, 'UPDATE') or
    has_table_privilege('anon', c.oid, 'DELETE') or
    has_table_privilege('anon', c.oid, 'TRUNCATE') or
    has_table_privilege('anon', c.oid, 'REFERENCES') or
    has_table_privilege('anon', c.oid, 'TRIGGER')
  )                                                            as anon_has_any_privilege,
  (
    has_table_privilege('authenticated', c.oid, 'SELECT') or
    has_table_privilege('authenticated', c.oid, 'INSERT') or
    has_table_privilege('authenticated', c.oid, 'UPDATE') or
    has_table_privilege('authenticated', c.oid, 'DELETE') or
    has_table_privilege('authenticated', c.oid, 'TRUNCATE') or
    has_table_privilege('authenticated', c.oid, 'REFERENCES') or
    has_table_privilege('authenticated', c.oid, 'TRIGGER')
  )                                                            as authenticated_has_any_privilege
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;

-- 4. Storage buckets (`gallery` and `frames`):
--    gallery: public = true, file_size_limit = 262144, {image/webp,image/jpeg,image/png}
--    frames : public = true, file_size_limit = 524288, {image/webp,image/png}
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
from storage.buckets
where id in ('gallery', 'frames')
order by id;

-- 5. Storage write policies check: MUST return 0 rows on storage.objects.
select
  policyname,
  roles,
  cmd
from pg_policies
where schemaname = 'storage'
  and tablename  = 'objects'
  and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL');

-- 6. Built-in schema_status() and prod_readiness_audit() verification (009):
--    schema_ok MUST BE TRUE and missing MUST BE [] across migrations 001-009.
select public.schema_status();
select public.prod_readiness_audit();
