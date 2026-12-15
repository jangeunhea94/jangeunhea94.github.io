-- Supabase SQL Editor에서 먼저 실행하는 읽기 전용 확인입니다.
select table_name, column_name, data_type, udt_name, is_nullable,
       column_default, is_identity, identity_generation
from information_schema.columns
where table_schema = 'public' and table_name in ('books', 'orders')
order by table_name, ordinal_position;

select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.books'::regclass, 'public.orders'::regclass);

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public' and tablename in ('books', 'orders');

select c.relname, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('books', 'orders');
