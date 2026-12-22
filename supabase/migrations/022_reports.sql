-- 022: 주간·월간 리포트 저장, 공지 확인 안 한 직원. 017~021 다음에 실행. 여러 번 실행해도 안전하다.
-- 리포트는 그 기간(한국 날짜 [시작, 끝))의 숫자를 jsonb 로 만들어 reports 표에 저장한다. 관리자·경영지원부만 본다.
--   주간: 매주 월요일 오전 9시 5분(한국)에 지난주(월~일). 월간: 매달 1일 오전 9시 10분에 지난달.
--   앱에서 관리자가 리포트를 열면 지난주 것이 없을 때 바로 만들어 저장한다.
-- 직원 = 부서 색이 있는 사람 이름 계정 (config.js DEPTS 와 같은 색). 부서를 바꾸면 아래 _staff() 색도 같이 바꿀 것.

create table if not exists public.reports (
  kind text not null check (kind in ('week', 'month')),
  period_start date not null,
  period_end date not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (kind, period_start)
);
alter table public.reports enable row level security;
drop policy if exists "read reports" on public.reports;
create policy "read reports" on public.reports for select to authenticated using (public.is_manager() or public.is_admin());
grant select on public.reports to authenticated;

create or replace function public._staff() returns table (id uuid, name text, color text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.color, p.created_at from profiles p
  where p.color in ('#141414', '#ffc000', '#5c5c5c', '#b5b5b5') and p.name ~ '[가-힣一-鿿]'
$$;

-- 36진수 → 시각 (taskmeta.js dec 와 같다)
create or replace function public._b36_at(p text) returns timestamptz
language plpgsql immutable as $$
declare n bigint := 0; c text;
begin
  if p is null or p !~ '^[0-9a-z]+$' or p = '0' or p = '1' then return null; end if;
  foreach c in array regexp_split_to_array(p, '') loop n := n * 36 + strpos('0123456789abcdefghijklmnopqrstuvwxyz', c) - 1; end loop;
  return to_timestamp(n);
end $$;
create or replace function public._task_st(p_title text, p_key text) returns text
language sql immutable as $$ select substring(p_title from E'\\n⁂(?:[^\\n]*,)?' || p_key || E'=([^,\\n]+)') $$;

-- 기간 안의 공지 회차와 [읽음] 안 누른 직원 (Notice.jsx currentOcc 와 같은 규칙: 반복 공지 ⟳d / ⟳wN ~끝날)
create or replace function public.notice_misses(p_start date, p_end date)
returns table (message_id bigint, title text, occ text, occ_day date, missing uuid[])
language sql stable security definer set search_path = public as $$
  with n as (
    select m.id, m.user_id, m.created_at, (m.created_at at time zone 'Asia/Seoul')::date as made,
           regexp_replace(split_part(coalesce(m.body, ''), E'\n', 1), '^\[중요\] ', '') as title,
           substring(m.body from E'⟳(d|w[0-6])(?: ~\\d{4}-\\d{2}-\\d{2})?$') as rep,
           substring(m.body from E'⟳(?:d|w[0-6]) ~(\\d{4}-\\d{2}-\\d{2})$')::date as until
    from messages m join rooms r on r.id = m.room_id and r.type = 'notice'
    where m.created_at >= '2026-12-16T08:00:00Z' and (m.created_at at time zone 'Asia/Seoul')::date < p_end
  ), o as (
    select n.id, n.user_id, n.title, ''::text as occ, n.made as day from n where n.rep is null and n.made >= p_start
    union all
    select n.id, n.user_id, n.title, to_char(d, 'YYYY-MM-DD'), d::date
    from n, generate_series(greatest(p_start, n.made), least(p_end - 1, coalesce(n.until, p_end - 1)), interval '1 day') d
    where n.rep is not null
      and (n.rep = 'd' or extract(dow from d) = substr(n.rep, 2)::int or d::date = n.made)
  )
  select o.id, coalesce(nullif(o.title, ''), '공지'), o.occ, o.day,
         coalesce((select array_agg(s.id order by s.name) from public._staff() s
                    where s.id <> o.user_id and s.created_at < (o.day + 1)::timestamp at time zone 'Asia/Seoul'
                      and not exists (select 1 from message_reactions x where x.message_id = o.id and x.user_id = s.id and x.emoji = '✔' || o.occ)), '{}')
  from o
  order by o.day, o.id
$$;
revoke all on function public.notice_misses(date, date) from public, anon, authenticated;

-- 리포트 만들기 (p_save = true 면 저장). 관리자·경영지원부, 예약 실행만
create or replace function public.make_report(p_kind text, p_start date, p_save boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_end date := case when p_kind = 'month' then (p_start + interval '1 month')::date else p_start + 7 end;
  t0 timestamptz := p_start::timestamp at time zone 'Asia/Seoul';
  t1 timestamptz := v_end::timestamp at time zone 'Asia/Seoul';
  v jsonb;
begin
  if auth.uid() is not null and not (public.is_manager() or public.is_admin()) then raise exception '관리자만 볼 수 있어요'; end if;
  if p_kind not in ('week', 'month') then raise exception 'kind'; end if;
  with nm as (select * from public.notice_misses(p_start, v_end)),
  tk as (
    select k.assignee, k.done, public._task_due_at(k.title, k.due) as due_at,
           coalesce(public._b36_at(public._task_st(k.title, 'c')), case when k.done then k.created_at end) as done_at,
           public._b36_at(public._task_st(k.title, 'z')) as failed_at,
           k.title ~ E'\\n⁂([^\\n]*,)?x=1(,|$)' as cancelled
    from tasks k
  ),
  ppl as (
    select s.id, s.name, s.color,
      (select count(*) from tk where tk.assignee = s.id and not tk.cancelled and tk.due_at >= t0 and tk.due_at < t1) as due,
      (select count(*) from tk where tk.assignee = s.id and not tk.cancelled and tk.due_at >= t0 and tk.due_at < t1 and tk.done) as due_done,
      (select count(*) from tk where tk.assignee = s.id and tk.done and tk.done_at >= t0 and tk.done_at < t1) as done,
      (select count(*) from public.undone_tasks(t1) u where u.assignee = s.id) as undone,
      (select count(*) from tk where tk.assignee = s.id and tk.failed_at >= t0 and tk.failed_at < t1) as failed,
      (select count(*) from tk where tk.assignee = s.id and tk.failed_at is not null and tk.failed_at < t1) as fail_points,
      (select count(*) from nm where s.id = any(nm.missing)) as notice_missed,
      coalesce((select jsonb_agg(jsonb_build_object('title', nm.title, 'day', nm.occ_day) order by nm.occ_day) from nm where s.id = any(nm.missing)), '[]') as notices
    from public._staff() s
  )
  select jsonb_build_object(
    'kind', p_kind, 'start', p_start, 'end', v_end, 'made_at', now(),
    'people', coalesce((select jsonb_agg(to_jsonb(ppl) order by ppl.failed desc, ppl.notice_missed desc, ppl.undone desc, ppl.name) from ppl), '[]'),
    'notices', coalesce((select jsonb_agg(jsonb_build_object('id', nm.message_id, 'title', nm.title, 'day', nm.occ_day,
                 'missing', (select coalesce(jsonb_agg(s.name order by s.name), '[]') from public._staff() s where s.id = any(nm.missing))) order by nm.occ_day) from nm), '[]')
  ) into v;
  if p_save then
    insert into reports (kind, period_start, period_end, data) values (p_kind, p_start, v_end, v)
    on conflict (kind, period_start) do update set data = excluded.data, period_end = excluded.period_end, created_at = now();
  end if;
  return v;
end $$;
revoke all on function public.make_report(text, date, boolean) from public, anon;
grant execute on function public.make_report(text, date, boolean) to authenticated;

-- 예약: 주간(월 00:05 UTC = 09:05 한국), 월간(1일 00:10 UTC)
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('report-week', '5 0 * * 1',
    $c$select public.make_report('week', (date_trunc('week', now() at time zone 'Asia/Seoul')::date - 7))$c$);
  perform cron.schedule('report-month', '10 0 1 * *',
    $c$select public.make_report('month', (date_trunc('month', now() at time zone 'Asia/Seoul') - interval '1 month')::date)$c$);
exception when others then
  raise notice 'pg_cron 예약 실패: % (앱에서 관리자가 리포트를 열면 저장돼요)', sqlerrm;
end $$;

notify pgrst, 'reload schema';
select 'ok' as reports;
