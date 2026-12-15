-- 관리자 SQL Editor에서 01-inspect.sql 결과를 확인한 뒤 적용합니다.
-- 테이블/데이터는 삭제하지 않습니다. 알 수 없는 기존 정책이 있으면 중단합니다.
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='id' and udt_name='int8') then
    raise exception 'orders.id의 실제 자료형이 int8인지 확인해 주세요.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='id' and is_identity='NO' and column_default is null) then
    raise exception 'orders.id에 자동 생성 기본값/identity가 필요합니다. 기존 데이터를 검토한 뒤 관리자 화면에서 설정해 주세요.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='books' and column_name='id' and udt_name='int8')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='book' and udt_name='int8')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='user' and udt_name='uuid')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='quantity' and udt_name='int4')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='unit_price' and udt_name='int4') then
    raise exception 'books/orders의 자료형이 프로젝트 정의와 다릅니다. 01-inspect.sql 결과를 확인해 주세요.';
  end if;
  if exists (select 1 from pg_policies where schemaname='public' and tablename in ('books','orders')
    and policyname not in ('madang_books_read','madang_orders_select_own','madang_orders_insert_own')) then
    raise exception '기존 RLS 정책이 있습니다. 정책이 OR로 합쳐져 접근이 열리지 않도록 먼저 검토해 주세요. 이 스크립트는 기존 정책을 임의 삭제하지 않습니다.';
  end if;
end $$;

alter table public.books enable row level security;
alter table public.orders enable row level security;

revoke all privileges on table public.books from anon, authenticated;
revoke all privileges on table public.orders from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on table public.books to anon, authenticated;
grant select, insert on table public.orders to authenticated;

drop policy if exists madang_books_read on public.books;
create policy madang_books_read on public.books for select to anon, authenticated using (true);

drop policy if exists madang_orders_select_own on public.orders;
create policy madang_orders_select_own on public.orders for select to authenticated
using ((select auth.uid()) = "user");

drop policy if exists madang_orders_insert_own on public.orders;
create policy madang_orders_insert_own on public.orders for insert to authenticated
with check (
  (select auth.uid()) = "user"
  and quantity >= 1 and unit_price >= 0
  and exists (
    select 1 from public.books b
    where b.id = orders.book and b.title = orders.book_title and b.price = orders.unit_price
  )
);

-- 알려진 앱용 제약만 추가합니다. NOT VALID는 기존 잘못된 행의 자동 변경 없이 새 쓰기부터 검사합니다.
do $$
declare sequence_name text;
begin
  if not exists (select 1 from pg_constraint where conrelid='public.orders'::regclass and conname='madang_order_values_valid') then
    alter table public.orders add constraint madang_order_values_valid
      check ("user" is not null and book is not null and book_title is not null
        and length(trim(book_title)) > 0 and quantity is not null and quantity >= 1
        and unit_price is not null and unit_price >= 0) not valid;
  end if;
  sequence_name := pg_get_serial_sequence('public.orders', 'id');
  if sequence_name is not null then
    -- DB가 반환한 sequence 식별자만 사용하며 브라우저 입력은 사용하지 않습니다.
    execute format('grant usage on sequence %s to authenticated', sequence_name);
  end if;
end $$;

create index if not exists madang_orders_user_created_idx on public.orders ("user", created desc, id desc);
commit;

-- UPDATE/DELETE 권한과 정책은 부여하지 않습니다.
-- service_role과 DB 소유자는 RLS를 우회하므로 일반 회원 JWT로 확인하세요.
