-- 014: 업무 진행 기록. 수락한 뒤 문제가 생기면 담당자(또는 지시한 사람)가 태그와 메모를 남긴다.
-- 기록은 쌓여서 업무가 끝날 때까지 이력으로 남는다. 태그 종류는 표(task_tags)에서 추가·수정·삭제한다. 여러 번 실행해도 안전하다.
create table if not exists public.task_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 20),
  color text not null default '#e5534b',
  sort int not null default 100,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists task_tags_name on public.task_tags (lower(trim(name)));
alter table public.task_tags enable row level security;
drop policy if exists "read task tags" on public.task_tags;
create policy "read task tags" on public.task_tags for select to authenticated using (true);
drop policy if exists "add task tag" on public.task_tags;
create policy "add task tag" on public.task_tags for insert to authenticated with check (true);
drop policy if exists "edit task tag" on public.task_tags;
create policy "edit task tag" on public.task_tags for update to authenticated using (true) with check (true);
drop policy if exists "del task tag" on public.task_tags;
create policy "del task tag" on public.task_tags for delete to authenticated using (true);
grant select, insert, update, delete on public.task_tags to authenticated;
insert into public.task_tags (name, color, sort, created_by) values
  ('문제 발생', '#e5534b', 1, null), ('자재 대기', '#d9822b', 2, null), ('확인 필요', '#3b82f6', 3, null), ('보류', '#8b8b8b', 4, null)
on conflict do nothing;

-- 기록 한 줄: 태그(그때의 이름·색을 같이 적어 둔다, 태그를 지워도 이력은 남는다) + 메모. resolved = 문제 해결(태그 풀기)
create table if not exists public.task_logs (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null default auth.uid(),
  tag text check (tag is null or char_length(tag) <= 20),
  color text,
  note text check (note is null or char_length(note) <= 500),
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
-- 업무 흐름: kind = note(기록) | decline(못 함) | extend(기한 연장 요청) | extend_ok | extend_no | question | answer | reassign | cancel | rework(보완 요청 이유)
alter table public.task_logs add column if not exists kind text not null default 'note';
alter table public.task_logs add column if not exists meta jsonb;
create index if not exists task_logs_task on public.task_logs (task_id, created_at);
alter table public.task_logs enable row level security;
drop policy if exists "read task logs" on public.task_logs;
create policy "read task logs" on public.task_logs for select to authenticated using (true);
drop policy if exists "add task log" on public.task_logs;
create policy "add task log" on public.task_logs for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id and (t.assignee = auth.uid() or t.created_by = auth.uid())));
drop policy if exists "del task log" on public.task_logs;
create policy "del task log" on public.task_logs for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.task_logs to authenticated;
grant usage, select on all sequences in schema public to authenticated;
do $$ begin alter publication supabase_realtime add table public.task_logs; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_tags; exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';
select 'ok' as task_logs;
