-- 019: 팀 업무. 여러 번 실행해도 안전하다.
-- 팀에 지시하면 앱이 팀원마다 같은 업무를 한 건씩 만들고, 상태 줄에 g=<묶음 id>, tm=<팀 이름> 을 붙인다.
-- 팀원 중 한 명이 [수락](또는 바로 [완료])하면 그 사람이 맡은 것이 되고, 아직 수락 안 한 다른 팀원 몫은 지워진다.
-- 아무도 수락하지 않은 채 기한이 하루 지나면 팀원 모두의 몫이 실패한다 (017 자동 실패 그대로).

create or replace function public.team_task_claim() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  g := substring(new.title from E'\\n⁂(?:[^\\n]*,)?g=([^,\\n]+)');
  if g is null or g !~ '^[a-z0-9]{4,16}$' then return new; end if;  -- 앱이 만든 묶음 id 만
  -- 이번에 수락(a)이 새로 붙었을 때만
  if new.title !~ E'\\n⁂([^\\n]*,)?a=' or old.title ~ E'\\n⁂([^\\n]*,)?a=' then return new; end if;
  delete from tasks k
   where k.id <> new.id
     and k.created_by is not distinct from new.created_by
     and k.title ~ (E'\\n⁂([^\\n]*,)?g=' || g || '(,|$)')
     and k.title !~ E'\\n⁂([^\\n]*,)?a='
     and not k.done;
  return new;
end $$;
drop trigger if exists team_task_claim on public.tasks;
create trigger team_task_claim after update of title on public.tasks
  for each row execute function public.team_task_claim();

notify pgrst, 'reload schema';
select 'ok' as team_tasks;
