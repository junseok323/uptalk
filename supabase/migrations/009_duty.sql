-- 009: 당번 (아침 커피, 재활용 등). 여러 번 실행해도 안전하다.
-- 당번 종류마다 순번 명단(members, 순서대로)을 두고, 평일(주말·공휴일 제외)마다 또는 주마다 다음 사람으로 넘어간다.
-- 오늘 당번은 앱이 start_date·start_index 와 날짜로 계산한다 (src/duty.js). "오늘 당번 바꾸기"는 시작점을 오늘로 옮긴다.
-- 직원은 보기만, 경영지원부·관리자(is_manager)가 종류와 명단을 바꾼다.
create table if not exists public.duty_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 20),
  emoji text not null default '🧹',
  members uuid[] not null default '{}',               -- 순번 (profiles.id)
  times text[] not null default '{09:00,13:00,17:00}', -- 알림 시각
  cycle text not null default 'day' check (cycle in ('day', 'week')),
  start_date date not null default current_date,       -- 이 날의 당번이 members[start_index]
  start_index int not null default 0,
  sort int not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.duty_types enable row level security;
drop policy if exists "read duty" on public.duty_types;
create policy "read duty" on public.duty_types for select to authenticated using (true);
drop policy if exists "add duty" on public.duty_types;
create policy "add duty" on public.duty_types for insert to authenticated with check (public.is_manager());
drop policy if exists "edit duty" on public.duty_types;
create policy "edit duty" on public.duty_types for update to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists "delete duty" on public.duty_types;
create policy "delete duty" on public.duty_types for delete to authenticated using (public.is_manager());
grant select, insert, update, delete on public.duty_types to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.duty_types;
exception when duplicate_object then null; end $$;

-- 처음 두 가지 (명단은 앱에서 넣는다)
insert into public.duty_types (name, emoji, sort, created_by)
select x.name, x.emoji, x.sort, null from (values ('아침 커피', '☕', 0), ('재활용', '♻️', 1)) as x(name, emoji, sort)
where not exists (select 1 from public.duty_types);

select name, emoji, times, cycle from public.duty_types order by sort;
