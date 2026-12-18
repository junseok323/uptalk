-- 012: 업체 (공용) + 큐엠 발주 현황. 여러 번 실행해도 안전하다.
-- 업체는 일정·업무·발주 어디서나 고를 수 있는 공용 표다 (다른 기능도 vendor_id 로 이어 붙이면 된다).
create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 40),
  phone text,
  memo text,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists vendors_name on public.vendors (lower(trim(name)));
alter table public.vendors enable row level security;
drop policy if exists "read vendors" on public.vendors;
create policy "read vendors" on public.vendors for select to authenticated using (true);
drop policy if exists "add vendor" on public.vendors;
create policy "add vendor" on public.vendors for insert to authenticated with check (true);
drop policy if exists "edit vendor" on public.vendors;
create policy "edit vendor" on public.vendors for update to authenticated using (true) with check (true);
drop policy if exists "del vendor" on public.vendors;
create policy "del vendor" on public.vendors for delete to authenticated using (created_by = auth.uid() or public.is_manager());
grant select, insert, update, delete on public.vendors to authenticated;

-- 일정·업무에 업체 (업체를 지우면 비워진다)
alter table public.events add column if not exists vendor_id uuid references public.vendors (id) on delete set null;
alter table public.tasks add column if not exists vendor_id uuid references public.vendors (id) on delete set null;

-- 큐엠 발주 현황: 업체 - 현장 - 발주내용, 담당자·납품날짜. 담당자가 준비되면 [완료]
create table if not exists public.orders (
  id bigint generated always as identity primary key,
  vendor_id uuid references public.vendors (id) on delete set null,
  site text not null check (char_length(trim(site)) between 1 and 60),
  content text not null check (char_length(trim(content)) between 1 and 500),
  assignee uuid references public.profiles (id) on delete set null,
  due date,
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists orders_open on public.orders (done_at, due);
alter table public.orders enable row level security;
drop policy if exists "read orders" on public.orders;
create policy "read orders" on public.orders for select to authenticated using (true);
drop policy if exists "add order" on public.orders;
create policy "add order" on public.orders for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "edit order" on public.orders;
create policy "edit order" on public.orders for update to authenticated
  using (created_by = auth.uid() or assignee = auth.uid() or public.is_manager())
  with check (created_by = auth.uid() or assignee = auth.uid() or public.is_manager());
drop policy if exists "del order" on public.orders;
create policy "del order" on public.orders for delete to authenticated using (created_by = auth.uid() or public.is_manager());
grant select, insert, update, delete on public.orders to authenticated;

do $$ begin alter publication supabase_realtime add table public.vendors; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.orders; exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
select 'ok' as vendors_orders;
