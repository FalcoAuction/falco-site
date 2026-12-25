-- Weekly database backup, database half. Called by the bots repo
-- (src/bots/db_backup.py) through PostgREST as service_role.
--
-- The project has no automatic backups and no database password is held
-- anywhere a job can use, so the backup reads every table through the REST
-- API. To do that it has to know what exists: backup_manifest() lists every
-- ordinary table in public with its columns, its keys, a row estimate and its
-- size, and carries a snapshot of everything a table export cannot hold
-- (views, functions, indexes, constraints, triggers, enums, row security).
--
-- It reads the system catalogs only. No table is scanned: the row figure is
-- the planner's estimate (-1 when a table has never been analyzed).
-- SECURITY DEFINER with a fixed search_path, because the caller must see
-- definitions and sizes of objects it may hold no rights on. Because public
-- is not on that path, every definition comes back schema-qualified.
--
-- Left out on purpose: partitioned parents (their rows live in the
-- partitions, which are listed; the parent's key is under "partitioned"),
-- and anything an extension owns.
--
-- Additive and re-runnable. Rollback:
--   drop function if exists public.backup_manifest();

create or replace function public.backup_manifest() returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with ns as (
    select n.oid from pg_namespace n where n.nspname = 'public'
  ), rels as (
    select c.oid, c.relname, c.relkind, c.reltuples, c.relrowsecurity, c.relforcerowsecurity, c.relispartition, c.relacl, c.reloptions
    from pg_class c
    where c.relnamespace = (select oid from ns)
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  ), key_cols as (
    -- Key columns of every valid, whole-table, plain-column unique index.
    select i.indrelid, i.indexrelid, i.indisprimary, k.ord, a.attname, a.attnotnull
    from pg_index i
    cross join lateral unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
    where i.indisunique and i.indisvalid and i.indpred is null and i.indexprs is null and k.ord <= i.indnkeyatts
  ), keys as (
    select kc.indrelid, kc.indexrelid, kc.indisprimary, count(*) as width,
      jsonb_agg(kc.attname order by kc.ord) as cols, bool_and(kc.attnotnull) as all_not_null
    from key_cols kc group by kc.indrelid, kc.indexrelid, kc.indisprimary
  )
  select jsonb_build_object(
    'version', 1,
    'generated_at', now(),
    'settings', jsonb_build_object(
      'server_version', current_setting('server_version'),
      'server_encoding', current_setting('server_encoding'),
      -- Timestamps in the export carry this session's offset.
      'timezone', current_setting('TimeZone')),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', t.relname,
        'is_partition', t.relispartition,
        'estimated_rows', t.reltuples::bigint,
        'total_bytes', pg_total_relation_size(t.oid),
        'columns', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', a.attname,
            'type', format_type(a.atttypid, a.atttypmod),
            -- b base, e enum, d domain, c composite, r range; of the element for an array.
            'type_kind', coalesce(el.typtype, ty.typtype)::text,
            'type_schema', tn.nspname,
            'not_null', a.attnotnull,
            'default', pg_get_expr(ad.adbin, ad.adrelid),
            'generated', a.attgenerated = 's',
            'identity', a.attidentity in ('a', 'd')) order by a.attnum)
          from pg_attribute a
          join pg_type ty on ty.oid = a.atttypid
          left join pg_type el on el.oid = ty.typelem and ty.typcategory = 'A'
          join pg_namespace tn on tn.oid = coalesce(el.typnamespace, ty.typnamespace)
          left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
          where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped), '[]'::jsonb),
        'primary_key', coalesce((select k.cols from keys k where k.indrelid = t.oid and k.indisprimary), '[]'::jsonb),
        -- Other keys that can order an export: unique, and no column may be null.
        'unique_keys', coalesce((
          select jsonb_agg(k.cols order by k.width, ic.relname)
          from keys k join pg_class ic on ic.oid = k.indexrelid
          where k.indrelid = t.oid and not k.indisprimary and k.all_not_null), '[]'::jsonb),
        'rls', t.relrowsecurity,
        'rls_forced', t.relforcerowsecurity,
        'policies', coalesce((
          select jsonb_agg(jsonb_build_object('name', p.policyname, 'permissive', p.permissive, 'roles', to_jsonb(p.roles),
            'command', p.cmd, 'using', p.qual, 'check', p.with_check) order by p.policyname)
          from pg_policies p where p.schemaname = 'public' and p.tablename = t.relname), '[]'::jsonb),
        'acl', coalesce(to_jsonb(t.relacl::text[]), '[]'::jsonb)) order by t.relname)
      from rels t where t.relkind = 'r'), '[]'::jsonb),
    'schema', jsonb_build_object(
      'views', coalesce((
        select jsonb_agg(jsonb_build_object('name', v.relname, 'materialized', v.relkind = 'm',
          'definition', pg_get_viewdef(v.oid), 'options', coalesce(to_jsonb(v.reloptions), '[]'::jsonb),
          'acl', coalesce(to_jsonb(v.relacl::text[]), '[]'::jsonb)) order by v.relname)
        from rels v where v.relkind in ('v', 'm')), '[]'::jsonb),
      'functions', coalesce((
        -- Aggregates and window functions have no single definition to print.
        select jsonb_agg(jsonb_build_object('name', f.proname, 'arguments', pg_get_function_identity_arguments(f.oid),
          'definition', pg_get_functiondef(f.oid), 'acl', coalesce(to_jsonb(f.proacl::text[]), '[]'::jsonb))
          order by f.proname, pg_get_function_identity_arguments(f.oid))
        from pg_proc f
        where f.pronamespace = (select oid from ns) and f.prokind in ('f', 'p')
          and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = f.oid and d.deptype = 'e')), '[]'::jsonb),
      'indexes', coalesce((
        select jsonb_agg(jsonb_build_object('table', x.tablename, 'name', x.indexname, 'definition', x.indexdef) order by x.tablename, x.indexname)
        from pg_indexes x where x.schemaname = 'public'), '[]'::jsonb),
      'constraints', coalesce((
        select jsonb_agg(jsonb_build_object('table', r.relname, 'name', con.conname, 'type', con.contype::text,
          'definition', pg_get_constraintdef(con.oid)) order by r.relname, con.conname)
        from pg_constraint con join rels r on r.oid = con.conrelid), '[]'::jsonb),
      'triggers', coalesce((
        select jsonb_agg(jsonb_build_object('table', r.relname, 'name', tg.tgname, 'enabled', tg.tgenabled::text,
          'definition', pg_get_triggerdef(tg.oid)) order by r.relname, tg.tgname)
        from pg_trigger tg join rels r on r.oid = tg.tgrelid where not tg.tgisinternal), '[]'::jsonb),
      'enums', coalesce((
        select jsonb_agg(jsonb_build_object('name', ty.typname,
          'labels', (select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = ty.oid)) order by ty.typname)
        from pg_type ty where ty.typnamespace = (select oid from ns) and ty.typtype = 'e'), '[]'::jsonb),
      'partitioned', coalesce((
        select jsonb_agg(jsonb_build_object('name', p.relname, 'key', pg_get_partkeydef(p.oid)) order by p.relname)
        from rels p where p.relkind = 'p'), '[]'::jsonb),
      -- A restore has to put serial counters back past the rows it loads.
      'sequences', coalesce((
        select jsonb_agg(jsonb_build_object('name', s.sequencename, 'last_value', s.last_value, 'increment', s.increment_by) order by s.sequencename)
        from pg_sequences s where s.schemaname = 'public'), '[]'::jsonb),
      'extensions', coalesce((
        select jsonb_agg(jsonb_build_object('name', e.extname, 'version', e.extversion, 'schema', en.nspname) order by e.extname)
        from pg_extension e join pg_namespace en on en.oid = e.extnamespace), '[]'::jsonb)))
$$;

revoke all on function public.backup_manifest() from public, anon, authenticated;
grant execute on function public.backup_manifest() to service_role;
notify pgrst, 'reload schema';
