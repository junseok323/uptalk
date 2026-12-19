-- 017: 업무 실패 처리와 "지시받고 안 한 업무" 주간 알림. 여러 번 실행해도 안전하다.
--
-- [실패]
--   다른 사람이 지시한 업무가 기한을 하루(24시간) 넘기도록 완료되지 않으면 자동으로 '실패'가 된다 (30분마다 확인).
--   지시한 사람이나 관리자·경영지원부는 앱의 [실패] 버튼으로 바로 실패 처리할 수 있고, [실패 취소]로 되돌릴 수 있다.
--   실패하면 담당자에게 지시자와의 1:1 대화방으로 메시지가 가고 (휴대폰 푸시도 같이), 업무 제목 마지막 줄 상태에 z=<시각> 이 붙는다.
--   z=0 은 "실패 취소됨" (다시 자동 실패되지 않음).
--
-- [주간 알림]
--   매주 월요일 오전 9시(한국)에, 지시받은 업무를 안 한 직원마다 관리자와의 1:1 대화방으로 목록을 보낸다.
--   관리자·경영지원부는 앱의 주간 리포트에서 [직원에게 개별 알림 보내기]로 바로 보낼 수도 있다 (한 주에 한 사람 한 번).
--   "안 한 업무" = 다른 사람이 지시한 업무 중 완료·취소·거절되지 않았고
--     (1) 기한이 지났거나  (2) 기한이 없는데 지시받은 지 7일이 넘도록 수락도 안 한 것.
--   앱의 Weekly.jsx undoneTasks() 와 같은 기준이다.

-- 0) 공용 도우미
-- 두 사람의 1:1 방 (없으면 만든다)
create or replace function public._dm_room(p_a uuid, p_b uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select m1.room_id into v from room_members m1
    join room_members m2 on m2.room_id = m1.room_id and m2.user_id = p_b
    join rooms ro on ro.id = m1.room_id and ro.type = 'dm'
    where m1.user_id = p_a
    order by ro.created_at limit 1;
  if v is null then
    insert into rooms (type, name, created_by) values ('dm', '1:1', p_a) returning id into v;
    insert into room_members (room_id, user_id, role) values (v, p_a, 'owner'), (v, p_b, 'owner');
  end if;
  return v;
end $$;
revoke all on function public._dm_room(uuid, uuid) from public, anon, authenticated;

-- 상태 줄(⁂k=v,...)에서 키 하나 바꾸기 (taskmeta.js withState 와 같은 모양). p_val null = 지우기
create or replace function public._task_set_state(p_title text, p_key text, p_val text) returns text
language plpgsql immutable set search_path = public as $$
declare st text := substring(p_title from E'\n⁂([^\n]*)$'); base text := p_title; kv text; parts text[] := '{}';
begin
  if st is not null then
    base := left(p_title, length(p_title) - length(st) - 2);
    foreach kv in array string_to_array(st, ',') loop
      if kv <> '' and split_part(kv, '=', 1) <> p_key then parts := parts || kv; end if;
    end loop;
  end if;
  if p_val is not null then parts := parts || (p_key || '=' || p_val); end if;
  if cardinality(parts) = 0 then return base; end if;
  return base || E'\n⁂' || array_to_string(parts, ',');
end $$;

-- 초 단위 36진수 (taskmeta.js enc 와 같다)
create or replace function public._b36(p_t timestamptz) returns text
language plpgsql immutable as $$
declare n bigint := floor(extract(epoch from p_t)); s text := ''; d text := '0123456789abcdefghijklmnopqrstuvwxyz';
begin
  if n <= 0 then return '0'; end if;
  while n > 0 loop s := substr(d, (n % 36)::int + 1, 1) || s; n := n / 36; end loop;
  return s;
end $$;
-- 1) 보낸 기록 (주 = 그 주 월요일, 한국 날짜)
create table if not exists public.weekly_undone_log (
  week date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  sent_by uuid references public.profiles (id) on delete set null,
  task_count int not null default 0,
  message_id bigint references public.messages (id) on delete set null,
  sent_at timestamptz not null default now(),
  primary key (week, user_id)
);
alter table public.weekly_undone_log enable row level security;
drop policy if exists "read weekly log" on public.weekly_undone_log;
create policy "read weekly log" on public.weekly_undone_log for select to authenticated
  using (user_id = auth.uid() or public.is_manager() or public.is_admin());
grant select on public.weekly_undone_log to authenticated;

-- 2) 업무 마감 시각 (taskmeta.js 와 같은 규칙: 제목의 ⏱ISO 시각, 없으면 due 날짜 오후 6시)
create or replace function public._task_due_at(p_title text, p_due date) returns timestamptz
language plpgsql immutable set search_path = public as $$
declare iso text;
begin
  iso := substring(p_title from E'⏱(\\S+?)!?(?:\\n⁂[^\\n]*)?$');
  if iso is not null then
    begin return iso::timestamptz; exception when others then null; end;
  end if;
  if p_due is null then return null; end if;
  return (p_due + time '18:00') at time zone 'Asia/Seoul';
end $$;

-- 3) 업무 실패 처리
--    p_fail = true: 실패, false: 실패 취소. p_auto = 자동 실패(예약 실행)일 때 true.
--    앱에서는 지시한 사람이나 관리자·경영지원부만 부를 수 있다. 실패하면 담당자에게 1:1 메시지를 보낸다.
create or replace function public._task_fail(p_id uuid, p_fail boolean, p_by uuid, p_auto boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare t tasks; v_due timestamptz; v_room uuid; v_title text; v_body text;
begin
  select * into t from tasks where id = p_id for update;
  if not found then return false; end if;
  if p_fail then
    if t.done or t.title ~ E'\\n⁂([^\\n]*,)?z=[1-9a-z]' then return false; end if;  -- 이미 끝났거나 이미 실패
    update tasks set title = public._task_set_state(t.title, 'z', public._b36(now())) where id = p_id;
    if p_by is not null and p_by <> t.assignee then
      v_room := public._dm_room(p_by, t.assignee);
      v_title := split_part(t.title, E'\n', 1);
      v_due := public._task_due_at(t.title, t.due);
      v_body := format(E'[업무 실패] %s\n', left(v_title, 120))
        || case when p_auto
             then format('기한(%s)이 하루 넘게 지나도록 완료되지 않아 실패 처리됐어요.', to_char(v_due at time zone 'Asia/Seoul', 'MM/DD HH24:MI'))
             else format('%s님이 실패 처리했어요.', coalesce((select name from profiles where id = p_by), '관리자')) end
        || E'\n늦더라도 끝내면 업무 화면에서 [완료]를 눌러 주세요. 사정이 있으면 [상황 기록]에 남겨 주세요.';
      insert into messages (room_id, user_id, body) values (v_room, p_by, v_body);
    end if;
  else
    update tasks set title = public._task_set_state(t.title, 'z', '0') where id = p_id;
  end if;
  return true;
end $$;
revoke all on function public._task_fail(uuid, boolean, uuid, boolean) from public, anon, authenticated;

-- 앱의 [실패] / [실패 취소] 버튼
create or replace function public.fail_task(p_id uuid, p_fail boolean default true) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from tasks where id = p_id
      and (created_by = auth.uid() or public.is_manager() or public.is_admin())) then
    raise exception '지시한 사람이나 관리자만 실패 처리할 수 있어요';
  end if;
  return public._task_fail(p_id, p_fail, auth.uid(), false);
end $$;
revoke all on function public.fail_task(uuid, boolean) from public, anon;
grant execute on function public.fail_task(uuid, boolean) to authenticated;

-- 자동 실패: 지시받은 업무가 기한 + 24시간이 지나도 안 끝났으면. 반환값 = 실패 처리한 수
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

-- 4) 지시받고 안 한 업무 목록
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
         floor(extract(epoch from (p_now - coalesce(t.d, t.created_at))) / 86400)::int
  from t
  where t.st !~ '(^|,)x=1(,|$)'                                    -- 지시자가 취소
    and not (t.st ~ '(^|,)r=' and t.st !~ '(^|,)a=')               -- 거절
    and ((t.d is not null and t.d < p_now)
      or (t.d is null and t.st !~ '(^|,)a=' and t.created_at < p_now - interval '7 days'))
$$;
revoke all on function public.undone_tasks(timestamptz) from public, anon;
grant execute on function public.undone_tasks(timestamptz) to authenticated;

-- 5) 주간 알림 보내기. 반환값 = 이번에 보낸 사람 수
--    앱에서 부르면 부른 관리자 이름으로, 예약 실행(pg_cron)이면 app_settings 의 weekly_undone_sender
--    (없으면 가장 먼저 지정된 관리자) 이름으로 보낸다.
create or replace function public.weekly_undone_send() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_sender uuid := auth.uid();
  v_week date := date_trunc('week', now() at time zone 'Asia/Seoul')::date;
  v_room uuid; v_msg bigint; v_body text; v_sent int := 0; r record; x record; i int;
begin
  if v_sender is not null and not (public.is_manager() or public.is_admin()) then
    raise exception '관리자만 보낼 수 있어요';
  end if;
  if v_sender is null then
    select s.value::uuid into v_sender from app_settings s
      where s.key = 'weekly_undone_sender' and s.value ~ '^[0-9a-f-]{36}$';
    if v_sender is null then select a.user_id into v_sender from admins a order by a.created_at limit 1; end if;
  end if;
  if v_sender is null then return 0; end if;

  for r in
    select u.assignee, count(*) as n, count(*) filter (where u.failed) as nf from public.undone_tasks() u
    join profiles p on p.id = u.assignee
    where u.assignee <> v_sender
      and not exists (select 1 from weekly_undone_log l where l.week = v_week and l.user_id = u.assignee)
    group by u.assignee
  loop
    v_room := public._dm_room(v_sender, r.assignee);
    v_body := format(E'[주간 업무 알림] 지시받은 업무 중 아직 안 한 업무가 %s건 있어요%s.\n', r.n,
      case when r.nf > 0 then format(' (그중 실패 %s건)', r.nf) else '' end);
    i := 0;
    for x in
      select u.*, coalesce(p.name, '알 수 없음') as boss from public.undone_tasks() u
      left join profiles p on p.id = u.created_by
      where u.assignee = r.assignee
      order by u.failed desc, u.overdue desc, u.days desc
      limit 15
    loop
      i := i + 1;
      v_body := v_body || format(E'\n%s. %s%s\n   지시: %s · %s', i, case when x.failed then '[실패] ' else '' end, left(x.title, 80), x.boss,
        case when x.overdue
          then format('기한 %s · %s일 지남', to_char(x.due_at at time zone 'Asia/Seoul', 'MM/DD'), greatest(x.days, 0))
          else format('%s일째 수락 안 함', x.days) end);
    end loop;
    if r.n > 15 then v_body := v_body || format(E'\n… 외 %s건', r.n - 15); end if;
    v_body := v_body || E'\n\n업무 화면에서 처리하거나, 못 하는 업무는 [상황 기록]에 사유를 남겨 주세요.';

    insert into messages (room_id, user_id, body) values (v_room, v_sender, left(v_body, 4000)) returning id into v_msg;
    insert into weekly_undone_log (week, user_id, sent_by, task_count, message_id)
      values (v_week, r.assignee, v_sender, r.n, v_msg);
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;
revoke all on function public.weekly_undone_send() from public, anon;
grant execute on function public.weekly_undone_send() to authenticated;

-- 6) 예약 실행 (pg_cron)
--    자동 실패: 30분마다.  주간 알림: 매주 월요일 오전 9시(한국) = 월요일 0시(UTC).
--    pg_cron 이 꺼져 있으면 Supabase 대시보드 > Database > Extensions 에서 pg_cron 을 켜고 이 파일을 다시 실행하세요.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('fail-overdue-tasks', '*/30 * * * *', 'select public.fail_overdue_tasks()');
  perform cron.schedule('weekly-undone-tasks', '0 0 * * 1', 'select public.weekly_undone_send()');
exception when others then
  raise notice 'pg_cron 예약 실패: % (앱의 [실패] 버튼과 [직원에게 개별 알림 보내기]는 그대로 쓸 수 있어요)', sqlerrm;
end $$;

notify pgrst, 'reload schema';
select 'ok' as task_fail_weekly;
