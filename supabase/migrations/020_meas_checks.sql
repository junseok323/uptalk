-- 020: 계측 점검 바로 하기. 휴대폰 업무 탭·PC 업무 화면의 [계측 데이터 보기]를 누르면 여기 한 줄(pending)이 생기고,
-- '계측 점검 PC'로 켠 큐엠톡 PC 앱이 맡아서(running) 계측 사이트를 한 번 훑은 뒤 결과(done)를 적고 전체채팅방에 올린다.
-- 여러 번 실행해도 안전하다.
create table if not exists public.meas_checks (
  id bigint generated always as identity primary key,
  requested_by uuid references public.profiles (id) on delete set null default auth.uid(),
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  worker uuid references public.profiles (id) on delete set null,
  progress text check (char_length(progress) <= 200),
  started_at timestamptz,
  finished_at timestamptz,
  result jsonb,
  body text check (char_length(body) <= 20000),
  error text check (char_length(error) <= 500)
);
create index if not exists meas_checks_recent on public.meas_checks (requested_at desc);
alter table public.meas_checks enable row level security;
drop policy if exists "read meas" on public.meas_checks;
create policy "read meas" on public.meas_checks for select to authenticated using (true);
drop policy if exists "ask meas" on public.meas_checks;
create policy "ask meas" on public.meas_checks for insert to authenticated with check (requested_by = auth.uid() and status = 'pending');
drop policy if exists "work meas" on public.meas_checks;
create policy "work meas" on public.meas_checks for update to authenticated using (true) with check (true);
drop policy if exists "del meas" on public.meas_checks;
create policy "del meas" on public.meas_checks for delete to authenticated using (public.is_manager() or public.is_admin());
grant select, insert, update, delete on public.meas_checks to authenticated;
do $$ begin alter publication supabase_realtime add table public.meas_checks; exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';
select 'ok' as meas_checks;
