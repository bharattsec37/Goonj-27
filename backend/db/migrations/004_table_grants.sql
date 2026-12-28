-- =============================================================
-- Goonj Pass — Migration 004: Explicit Table & Sequence Grants for service_role
-- Run in Supabase SQL Editor AFTER 001_init.sql, 002_security_and_storage.sql,
-- and 003_hardening_and_features.sql.
--
-- Why this exists:
--   Supabase projects can leave newly created public tables without
--   SELECT/INSERT/UPDATE/DELETE grants for service_role (causing
--   "permission denied for table settings") while leaving TRUNCATE/REFERENCES/TRIGGER
--   on anon and authenticated. This migration locks table & sequence privileges
--   exclusively to service_role and sets matching default privileges.
--
-- Idempotent and non-destructive: safe to re-run at any time.
-- =============================================================

-- 1. Schema usage for service_role
grant usage on schema public to service_role;

-- 2. Strip ALL table and sequence privileges (including TRUNCATE, REFERENCES, TRIGGER)
--    from PUBLIC, anon, and authenticated on every existing object in public
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

-- 3. Grant data CRUD on tables and USAGE/SELECT on identity sequences strictly to service_role
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- 4. Matching default privileges so future tables and sequences in public inherit the same lockdown
alter default privileges in schema public
  revoke all on tables from public, anon, authenticated;

alter default privileges in schema public
  revoke all on sequences from public, anon, authenticated;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

alter default privileges in schema public
  grant usage, select on sequences to service_role;
