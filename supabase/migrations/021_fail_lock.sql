-- 021: 실패 기록 박제. 017~019 다음에 실행. 여러 번 실행해도 안전하다.
-- 실패 처리(z=시각)된 업무는 관리자(admins)만 지우거나, 실패 표시를 없애거나(실패 취소), 담당자를 바꿀 수 있다.
-- 직원·지시자는 앱에서도 서버에서도 못 한다. 예약 실행(pg_cron)과 SQL Editor 는 그대로 된다.

create or replace function public._is_failed(p_title text) returns boolean
language sql immutable as $$ select coalesce(p_title ~ E'\\n⁂([^\\n]*,)?z=[1-9a-z]', false) $$;

create or replace function public.task_fail_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare boss boolean := auth.uid() is null or public.is_admin();
begin
  if boss or not public._is_failed(old.title) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception '실패한 업무는 관리자만 지울 수 있어요';
  end if;
  if substring(new.title from E'\\n⁂(?:[^\\n]*,)?z=([^,\\n]+)') is distinct from substring(old.title from E'\\n⁂(?:[^\\n]*,)?z=([^,\\n]+)') then
    raise exception '실패 표시는 관리자만 바꿀 수 있어요';
  end if;
  if new.assignee is distinct from old.assignee then
    raise exception '실패한 업무는 관리자만 다른 사람에게 넘길 수 있어요';
  end if;
  return new;
end $$;
drop trigger if exists task_fail_lock on public.tasks;
create trigger task_fail_lock before update or delete on public.tasks
  for each row execute function public.task_fail_lock();

-- 실패 취소는 관리자만 (실패 처리는 지시자·관리자·경영지원부 그대로)
create or replace function public.fail_task(p_id uuid, p_fail boolean default true) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from tasks where id = p_id
      and (created_by = auth.uid() or public.is_manager() or public.is_admin())) then
    raise exception '지시한 사람이나 관리자만 실패 처리할 수 있어요';
  end if;
  if not p_fail and not public.is_admin() then
    raise exception '실패 취소는 관리자만 할 수 있어요';
  end if;
  return public._task_fail(p_id, p_fail, auth.uid(), false);
end $$;
revoke all on function public.fail_task(uuid, boolean) from public, anon;
grant execute on function public.fail_task(uuid, boolean) to authenticated;

-- 팀 업무(019): 한 명이 맡을 때 다른 팀원 몫을 지우는데, 이미 실패한 몫은 남긴다 (실패 기록 유지)
create or replace function public.team_task_claim() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  g := substring(new.title from E'\\n⁂(?:[^\\n]*,)?g=([^,\\n]+)');
  if g is null or g !~ '^[a-z0-9]{4,16}$' then return new; end if;
  if new.title !~ E'\\n⁂([^\\n]*,)?a=' or old.title ~ E'\\n⁂([^\\n]*,)?a=' then return new; end if;
  delete from tasks k
   where k.id <> new.id
     and k.created_by is not distinct from new.created_by
     and k.title ~ (E'\\n⁂([^\\n]*,)?g=' || g || '(,|$)')
     and k.title !~ E'\\n⁂([^\\n]*,)?a='
     and not public._is_failed(k.title)
     and not k.done;
  return new;
end $$;

notify pgrst, 'reload schema';
select 'ok' as fail_lock;
