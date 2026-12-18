-- 011: 출장 일지 (휴대폰 앱 현장가기·복귀하기를 누를 때마다 한 줄)
-- 본인 기록은 본인이, 전체 기록은 관리자·경영지원부(is_manager)가 본다
create table if not exists public.trips (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('site','back')),
  dest text not null,
  stops jsonb,
  riders uuid[],
  from_lat double precision, from_lng double precision,
  created_at timestamptz not null default now()
);
create index if not exists trips_user_time on public.trips (user_id, created_at desc);
alter table public.trips enable row level security;
drop policy if exists "read trips" on public.trips;
create policy "read trips" on public.trips for select to authenticated using (user_id = auth.uid() or public.is_manager());
drop policy if exists "add trip" on public.trips;
create policy "add trip" on public.trips for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "edit trip" on public.trips;
create policy "edit trip" on public.trips for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "del trip" on public.trips;
create policy "del trip" on public.trips for delete to authenticated using (user_id = auth.uid() or public.is_manager());
-- 빠져 있던 권한: 이게 없으면 표가 있어도 앱에서 "permission denied for table trips" 가 난다
grant select, insert, update, delete on public.trips to authenticated;
notify pgrst, 'reload schema';
