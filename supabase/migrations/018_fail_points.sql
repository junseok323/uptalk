-- 018: 실패 알림 문구 강화, 실패 인정(y), 실패 포인트. 017 다음에 실행. 여러 번 실행해도 안전하다.
-- 실패 포인트 = 담당자였던 업무 중 실패 처리(z)된 수 (완료했어도 남는다. 지시자가 [실패 취소]하면 빠진다).
-- 담당자는 앱에 뜨는 경고창에서 [실패 인정]을 직접 눌러야 하고, 누르면 업무 상태 줄에 y=<시각> 이 붙는다.

-- 1) 실패 처리 (017 과 같고 메시지 문구만 바뀜)
create or replace function public._task_fail(p_id uuid, p_fail boolean, p_by uuid, p_auto boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare t tasks; v_due timestamptz; v_room uuid; v_title text; v_body text; v_pts int;
begin
  select * into t from tasks where id = p_id for update;
  if not found then return false; end if;
  if p_fail then
    if t.done or t.title ~ E'\\n⁂([^\\n]*,)?z=[1-9a-z]' then return false; end if;  -- 이미 끝났거나 이미 실패
    update tasks set title = public._task_set_state(public._task_set_state(t.title, 'y', null), 'z', public._b36(now())) where id = p_id;
    if p_by is not null and p_by <> t.assignee then
      v_room := public._dm_room(p_by, t.assignee);
      v_title := split_part(t.title, E'\n', 1);
      v_due := public._task_due_at(t.title, t.due);
      select count(*) into v_pts from tasks k where k.assignee = t.assignee and k.title ~ E'\\n⁂([^\\n]*,)?z=[1-9a-z]';
      v_body := format(E'🚨 [업무 실패] %s\n\n', left(v_title, 120))
        || format(E'당신은 업무를 실패했으며, 이는 실패 포인트에 추가됩니다. (현재 실패 포인트 %s점)\n\n', v_pts)
        || case when p_auto
             then format('사유: 기한(%s)이 하루 넘게 지나도록 완료 보고가 없었습니다.', to_char(v_due at time zone 'Asia/Seoul', 'MM/DD HH24:MI'))
             else format('사유: %s님이 실패 처리했습니다.', coalesce((select name from profiles where id = p_by), '관리자')) end
        || E'\n\n아무리 당신이 업무를 했더라도 보고하지 않은 업무는 실패입니다.'
        || E'\n큐엠톡 업무 화면에 뜨는 경고창에서 [실패 인정]을 직접 눌러 주세요.';
      insert into messages (room_id, user_id, body) values (v_room, p_by, v_body);
    end if;
  else
    update tasks set title = public._task_set_state(public._task_set_state(t.title, 'y', null), 'z', '0') where id = p_id;
  end if;
  return true;
end $$;
revoke all on function public._task_fail(uuid, boolean, uuid, boolean) from public, anon, authenticated;

-- 2) 실패 포인트 (관리자·경영지원부는 전체, 직원은 자기 것만)
create or replace function public.fail_points()
returns table (user_id uuid, points int, unacked int)
language sql stable security definer set search_path = public as $$
  select k.assignee, count(*)::int,
         count(*) filter (where coalesce(substring(k.title from E'\\n⁂([^\\n]*)$'), '') !~ '(^|,)y=')::int
  from tasks k
  where k.title ~ E'\\n⁂([^\\n]*,)?z=[1-9a-z]'
    and (k.assignee = auth.uid() or public.is_manager() or public.is_admin())
  group by k.assignee
$$;
revoke all on function public.fail_points() from public, anon;
grant execute on function public.fail_points() to authenticated;

notify pgrst, 'reload schema';
select 'ok' as fail_points;
