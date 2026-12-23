-- 023: 활용 포인트와 월간 포상. 009·013·017·022 다음에 실행. 여러 번 실행해도 안전하다.
-- 실패 포인트(018)와는 따로다. 상에서 벌점을 빼지 않는다.
--
-- [점수] 한국 날짜로 매달 1일부터 말일까지
--   업무   : 다른 사람이 지시한, 그달이 기한인 업무를 기한 안에 완료. 건당 3점, 최대 30점.
--            업무가 10건을 넘으면 개수 대신 기한을 지킨 비율 x 30점 (업무가 많은 사람이 손해 보거나 이득 보지 않게)
--   사진   : 재하시험·계측기기 사진. 종류마다 하루 한 번 2점 (site_photos 에 현장 이름이 없어 종류로 나눈다)
--   공지   : 공지가 뜬 당일에 [읽음] 1점
--   당번   : 당번인 날 [당번 완료] 1점
--   고마워요: 동료에게 받으면 2점. 보내는 사람은 한 주(월~일)에 3번까지
-- 순위는 직원 모두가 전체를 본다. 포상 설정은 app_settings 의 points_season (JSON):
--   start 시작 달, months 몇 달, prizes 등수별 상금(원), exclude 순위에서 빼는 사람(상을 주는 사람)

-- 1) 고마워요
create table if not exists public.kudos (
  id bigint generated always as identity primary key,
  from_user uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  to_user uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 1 and 100),
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create index if not exists kudos_time on public.kudos (created_at);
alter table public.kudos enable row level security;
drop policy if exists "read kudos" on public.kudos;
create policy "read kudos" on public.kudos for select to authenticated using (true);
drop policy if exists "send kudos" on public.kudos;
create policy "send kudos" on public.kudos for insert to authenticated with check (from_user = auth.uid());
drop policy if exists "del kudos" on public.kudos;
create policy "del kudos" on public.kudos for delete to authenticated using (public.is_admin());
grant select, insert, delete on public.kudos to authenticated;

create or replace function public.kudos_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  perform pg_advisory_xact_lock(hashtext('kudos' || new.from_user::text)); -- 동시에 눌러도 3번까지만
  if (select count(*) from kudos k where k.from_user = new.from_user
        and k.created_at >= date_trunc('week', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') >= 3 then
    raise exception '고마워요는 일주일에 3번까지 보낼 수 있어요';
  end if;
  return new;
end $$;
drop trigger if exists kudos_limit on public.kudos;
create trigger kudos_limit before insert on public.kudos for each row execute function public.kudos_limit();

-- 2) 당번 완료 (당번마다 하루 한 명). 오늘 당번이 누구인지는 앱(duty.js dutyOn)이 계산하고, 서버는 명단에 있는지만 본다
create table if not exists public.duty_done (
  duty_id uuid not null references public.duty_types (id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Seoul')::date,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (duty_id, day)
);
alter table public.duty_done enable row level security;
drop policy if exists "read duty done" on public.duty_done;
create policy "read duty done" on public.duty_done for select to authenticated using (true);
drop policy if exists "add duty done" on public.duty_done;
create policy "add duty done" on public.duty_done for insert to authenticated with check (
  user_id = auth.uid() and day = (now() at time zone 'Asia/Seoul')::date
  and exists (select 1 from public.duty_types d where d.id = duty_id and auth.uid() = any(d.members)));
drop policy if exists "del duty done" on public.duty_done;
create policy "del duty done" on public.duty_done for delete to authenticated using (public.is_admin());
grant select, insert, delete on public.duty_done to authenticated;

-- 3) 끝난 달의 점수 (매달 1일에 굳힌다. 나중에 업무나 사진을 지워도 포상 결과가 안 바뀐다)
create table if not exists public.points_months (
  month date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  task int not null, photo int not null, notice int not null, duty int not null, kudos int not null,
  due_n int not null, ontime_n int not null,
  created_at timestamptz not null default now(),
  primary key (month, user_id)
);
alter table public.points_months enable row level security; -- 정책 없음: points_rank() 로만 읽는다

-- 4) 한 달 점수 계산
create or replace function public._points_calc(p_month date)
returns table (user_id uuid, task int, photo int, notice int, duty int, kudos int, due_n int, ontime_n int)
language sql stable security definer set search_path = public as $$
  with b as (
    select p_month as d0, (p_month + interval '1 month')::date as d1,
           p_month::timestamp at time zone 'Asia/Seoul' as t0,
           (p_month + interval '1 month') at time zone 'Asia/Seoul' as t1
  ), tk as (
    select k.assignee, k.done, public._task_due_at(k.title, k.due) as due_at,
           public._b36_at(public._task_st(k.title, 'c')) as done_at
    from tasks k
    where k.created_by is not null and k.created_by <> k.assignee
      and public._task_st(k.title, 'x') is distinct from '1'                                               -- 취소
      and not (public._task_st(k.title, 'a') is null and not k.done
               and (public._task_st(k.title, 'r') is not null or public._task_st(k.title, 'g') is not null)) -- 거절, 아무도 안 맡은 팀 업무
  ), t as (
    select tk.assignee as u, count(*)::int as due_n,
           (count(*) filter (where tk.done and tk.done_at <= tk.due_at))::int as ontime_n
    from tk, b where tk.due_at >= b.t0 and tk.due_at < b.t1 and (tk.done or tk.due_at < now())
    group by 1
  ), ph as (
    select s.taken_by as u, count(distinct ((s.shot_at at time zone 'Asia/Seoul')::date, s.kind))::int as n
    from site_photos s, b where s.shot_at >= b.t0 and s.shot_at < b.t1 group by 1
  ), nt as (
    select x.user_id as u, count(*)::int as n
    from b, public.notice_misses(b.d0, b.d1) o
    join message_reactions x on x.message_id = o.message_id and x.emoji = '✔' || o.occ
    join messages m on m.id = o.message_id
    where (x.created_at at time zone 'Asia/Seoul')::date = o.occ_day and x.user_id <> m.user_id
    group by 1
  ), du as (
    select d.user_id as u, count(*)::int as n from duty_done d, b where d.day >= b.d0 and d.day < b.d1 group by 1
  ), ku as (
    select k.to_user as u, count(*)::int as n from kudos k, b where k.created_at >= b.t0 and k.created_at < b.t1 group by 1
  )
  select s.id, coalesce(round(30.0 * t.ontime_n / greatest(t.due_n, 10)), 0)::int,
         coalesce(ph.n, 0) * 2, coalesce(nt.n, 0), coalesce(du.n, 0), coalesce(ku.n, 0) * 2,
         coalesce(t.due_n, 0), coalesce(t.ontime_n, 0)
  from public._staff() s
  left join t on t.u = s.id left join ph on ph.u = s.id left join nt on nt.u = s.id
  left join du on du.u = s.id left join ku on ku.u = s.id
$$;
revoke all on function public._points_calc(date) from public, anon, authenticated;

create or replace function public.points_close(p_month date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if (p_month + interval '1 month') at time zone 'Asia/Seoul' > now() then raise exception '아직 끝나지 않은 달이에요'; end if;
  insert into points_months (month, user_id, task, photo, notice, duty, kudos, due_n, ontime_n)
    select p_month, c.* from public._points_calc(p_month) c on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.points_close(date) from public, anon, authenticated;

-- 5) 순위 (직원 모두 전체를 본다). 동점은 같은 등수
create or replace function public.points_rank(p_month date)
returns table (rank int, user_id uuid, total int, task int, photo int, notice int, duty int, kudos int, due_n int, ontime_n int, closed boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  m date := date_trunc('month', p_month)::date;
  v_closed boolean := exists (select 1 from points_months c where c.month = m);
  v_ex jsonb := coalesce((select s.value::jsonb -> 'exclude' from app_settings s where s.key = 'points_season'), '[]');
begin
  return query
  with p as (
    select c.user_id, c.task, c.photo, c.notice, c.duty, c.kudos, c.due_n, c.ontime_n from points_months c where v_closed and c.month = m
    union all
    select c.user_id, c.task, c.photo, c.notice, c.duty, c.kudos, c.due_n, c.ontime_n from public._points_calc(m) c where not v_closed
  ), s as (
    select p.*, p.task + p.photo + p.notice + p.duty + p.kudos as total from p where not v_ex ? p.user_id::text
  )
  select (rank() over (order by s.total desc))::int, s.user_id, s.total, s.task, s.photo, s.notice, s.duty, s.kudos, s.due_n, s.ontime_n, v_closed
  from s order by s.total desc, s.user_id;
end $$;
revoke all on function public.points_rank(date) from public, anon;
grant execute on function public.points_rank(date) to authenticated;

-- 6) 포상 설정: 2027년 1월부터 석 달, 매달 1등 5만원·2등 3만원. 상을 주는 김준석은 순위에서 뺀다
insert into public.app_settings (key, value, updated_by)
select 'points_season', jsonb_build_object('start', '2027-01-01', 'months', 3, 'prizes', '[50000, 30000]'::jsonb,
  'exclude', coalesce((select jsonb_agg(p.id) from public.profiles p where p.name = '김준석'), '[]'::jsonb))::text, null
on conflict (key) do nothing;

do $$ begin alter publication supabase_realtime add table public.kudos; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.duty_done; exception when duplicate_object then null; end $$;

-- 7) 예약: 매달 1일 09:15(한국)에 지난달 점수를 굳힌다
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('points-close', '15 0 1 * *',
    $c$select public.points_close((date_trunc('month', now() at time zone 'Asia/Seoul') - interval '1 month')::date)$c$);
exception when others then
  raise notice 'pg_cron 예약 실패: % (순위는 그대로 보이고, 지난달 점수가 굳지 않아요)', sqlerrm;
end $$;

notify pgrst, 'reload schema';
select 'ok' as points;
