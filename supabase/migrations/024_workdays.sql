-- 024: 업무 기간에서 쉬는 날(토·일·공휴일) 빼기. 017~022 다음에 실행. 여러 번 실행해도 안전하다.
-- 자동 실패는 기한 뒤 "쉬는 날을 뺀 24시간"이 지나야 되고, 주간 알림의 "N일 지남"도 쉬는 날을 빼고 센다.
-- 공휴일은 앱의 src/holidays.js 와 같은 목록이다. 해가 바뀌면 두 곳에 같이 추가한다.

create table if not exists public.holidays (day date primary key, name text not null);
alter table public.holidays enable row level security;
drop policy if exists "read holidays" on public.holidays;
create policy "read holidays" on public.holidays for select to authenticated using (true);
grant select on public.holidays to authenticated;
insert into public.holidays (day, name) values
  ('2026-01-01', '신정'), ('2026-02-16', '설날 연휴'), ('2026-02-17', '설날'), ('2026-02-18', '설날 연휴'),
  ('2026-03-01', '삼일절'), ('2026-03-02', '대체공휴일'), ('2026-05-01', '노동절'), ('2026-05-05', '어린이날'),
  ('2026-05-24', '부처님오신날'), ('2026-05-25', '대체공휴일'), ('2026-06-03', '지방선거일'), ('2026-06-06', '현충일'),
  ('2026-07-17', '제헌절'), ('2026-08-15', '광복절'), ('2026-08-17', '대체공휴일'), ('2026-09-24', '추석 연휴'),
  ('2026-09-25', '추석'), ('2026-09-26', '추석 연휴'), ('2026-10-03', '개천절'), ('2026-10-05', '대체공휴일'),
  ('2026-10-09', '한글날'), ('2026-12-25', '성탄절'), ('2027-01-01', '신정'), ('2027-02-06', '설날 연휴'),
  ('2027-02-07', '설날'), ('2027-02-08', '설날 연휴'), ('2027-02-09', '대체공휴일'), ('2027-03-01', '삼일절'),
  ('2027-05-01', '노동절'), ('2027-05-03', '대체공휴일'), ('2027-05-05', '어린이날'), ('2027-05-13', '부처님오신날'),
  ('2027-06-06', '현충일'), ('2027-07-17', '제헌절'), ('2027-07-19', '대체공휴일'), ('2027-08-15', '광복절'),
  ('2027-08-16', '대체공휴일'), ('2027-09-14', '추석 연휴'), ('2027-09-15', '추석'), ('2027-09-16', '추석 연휴'),
  ('2027-10-03', '개천절'), ('2027-10-04', '대체공휴일'), ('2027-10-09', '한글날'), ('2027-10-11', '대체공휴일'),
  ('2027-12-25', '성탄절'), ('2027-12-27', '대체공휴일')
on conflict (day) do update set name = excluded.name;

-- p_from 부터 p_to 까지 쉬는 날을 뺀 시간 (한국 날짜 기준, holidays.js workMs 와 같다)
create or replace function public._work_between(p_from timestamptz, p_to timestamptz) returns interval
language sql stable security definer set search_path = public as $$
  select make_interval(secs => coalesce(sum(extract(epoch from
           least(p_to, (d + interval '1 day') at time zone 'Asia/Seoul') - greatest(p_from, d at time zone 'Asia/Seoul'))), 0)::float8)
  from generate_series(date_trunc('day', p_from at time zone 'Asia/Seoul'), p_to at time zone 'Asia/Seoul', interval '1 day') d
  where p_to > p_from and extract(isodow from d) < 6
    and not exists (select 1 from holidays h where h.day = d::date)
$$;
revoke all on function public._work_between(timestamptz, timestamptz) from public, anon, authenticated;

-- 자동 실패 (017 과 같고, 쉬는 날을 빼는 줄만 더했다)
create or replace function public.fail_overdue_tasks() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select k.id, k.created_by from tasks k
    where not k.done and k.created_by is not null and k.created_by <> k.assignee
      and k.title !~ E'\\n⁂([^\\n]*,)?(z|x)='                                          -- 이미 실패·실패 취소·취소
      and not (k.title ~ E'\\n⁂([^\\n]*,)?r=' and k.title !~ E'\\n⁂([^\\n]*,)?a=')       -- 거절
      and public._task_due_at(k.title, k.due) < now() - interval '24 hours'
      and public._work_between(public._task_due_at(k.title, k.due), now()) > interval '24 hours'  -- 쉬는 날 빼고 하루
      and public._task_due_at(k.title, k.due) > now() - interval '30 days'               -- 아주 오래된 건 조용히 넘어간다
  loop
    begin
      if public._task_fail(r.id, true, r.created_by, true) then n := n + 1; end if;
    exception when others then
      raise warning '업무 % 자동 실패 처리 못 함: %', r.id, sqlerrm;  -- 한 건이 막혀도 나머지는 계속
    end;
  end loop;
  return n;
end $$;
revoke all on function public.fail_overdue_tasks() from public, anon, authenticated;

-- 지시받고 안 한 업무 목록 (017 과 같고, 기한 지난 날수만 쉬는 날을 뺀다)
create or replace function public.undone_tasks(p_now timestamptz default now())
returns table (id uuid, assignee uuid, created_by uuid, title text, due_at timestamptz, overdue boolean, failed boolean, days int)
language sql stable security definer set search_path = public as $$
  with t as (
    select k.*, public._task_due_at(k.title, k.due) as d,
           coalesce(substring(k.title from E'\\n⁂([^\\n]*)$'), '') as st
    from tasks k
    where not k.done and k.created_by is not null and k.created_by <> k.assignee
  )
  select t.id, t.assignee, t.created_by, split_part(t.title, E'\n', 1), t.d,
         t.d is not null, t.st ~ '(^|,)z=[1-9a-z]',
         floor(extract(epoch from case when t.d is not null then public._work_between(t.d, p_now) else p_now - t.created_at end) / 86400)::int
  from t
  where t.st !~ '(^|,)x=1(,|$)'                                    -- 지시자가 취소
    and not (t.st ~ '(^|,)r=' and t.st !~ '(^|,)a=')               -- 거절
    and ((t.d is not null and t.d < p_now)
      or (t.d is null and t.st !~ '(^|,)a=' and t.created_at < p_now - interval '7 days'))
$$;
revoke all on function public.undone_tasks(timestamptz) from public, anon;
grant execute on function public.undone_tasks(timestamptz) to authenticated;

notify pgrst, 'reload schema';
select 'ok' as workdays;
