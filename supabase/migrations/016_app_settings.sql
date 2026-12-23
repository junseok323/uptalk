-- 016: 앱 공용 설정 (번역 API 키 등). 읽기는 로그인한 직원 모두, 쓰기는 관리자·경영지원부만
create table if not exists public.app_settings (
  key text primary key check (char_length(key) between 1 and 60),
  value text check (char_length(value) <= 2000),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "read settings" on public.app_settings;
create policy "read settings" on public.app_settings for select to authenticated using (true);
drop policy if exists "write settings" on public.app_settings;
create policy "write settings" on public.app_settings for all to authenticated
  using (public.is_admin() or public.is_manager()) with check (public.is_admin() or public.is_manager());
grant select, insert, update, delete on public.app_settings to authenticated;

notify pgrst, 'reload schema';
select 'ok' as app_settings;
