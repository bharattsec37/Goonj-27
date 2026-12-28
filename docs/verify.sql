-- =============================================================
-- Goonj Pass — Read-Only Database Security & Storage Verification
-- Paste into Supabase SQL Editor after running migrations (001, 002, 003).
-- Every query below is strictly read-only (SELECT only).
-- =============================================================

-- 1. Application functions in public (excludes Supabase-managed rls_auto_enable):
--    anon_can_execute and authenticated_can_execute MUST ALL BE FALSE,
--    and service_role_can_execute MUST ALL BE TRUE.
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

-- 2. Public tables: rls_enabled MUST BE TRUE on every table, and policy_count MUST BE 0.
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

-- 3. Gallery storage bucket: public = true, file_size_limit = 262144,
--    allowed_mime_types = {image/webp,image/jpeg,image/png}.
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
from storage.buckets
where id = 'gallery';
