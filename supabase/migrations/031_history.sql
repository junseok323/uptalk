-- 031: 새로 가입한 사람은 관리자가 승인한 뒤의 대화만 본다. 방 안팎의 지난 대화를 서버에서 찾는다. 030 다음에 실행. 여러 번 실행해도 안전하다.
-- 030 을 실행할 때 있던 직원은 지난 대화를 모두 본다. 그 뒤에 관리자가 승인한 사람만 승인된 시각부터 본다.
-- 승인을 기다리는 동안 오간 대화도 보이지 않는다. 공지방 글은 승인 전 것도 모두 보인다.
begin;

-- 1) 이 사람이 볼 수 있는 대화의 시작 시각. 비어 있으면 처음부터 모두, 승인 전이면 infinity
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'approvals' and column_name = 'history_from') then
    alter table public.approvals add column history_from timestamptz;
    update public.approvals set history_from = coalesce(approved_at, 'infinity')
      where approved_at is null or approved_by is not null; -- 030 이 한꺼번에 승인한 직원은 approved_by 가 비어 있다
  end if;
end $$;
alter table public.approvals alter column history_from set default 'infinity';

-- 승인되는 순간의 시각을 적는다 (어떤 길로 승인하든)
create or replace function public.history_on_approve() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.approved_at is not null and (tg_op = 'INSERT' or old.approved_at is null) then new.history_from := new.approved_at; end if;
  return new;
end $$;
revoke all on function public.history_on_approve() from public, anon, authenticated;
drop trigger if exists history_on_approve on public.approvals;
create trigger history_on_approve before insert or update on public.approvals
  for each row execute function public.history_on_approve();

create or replace function public.my_history_from() returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(history_from, '-infinity') from approvals where user_id = auth.uid()), 'infinity')
$$;
revoke all on function public.my_history_from() from public, anon;
grant execute on function public.my_history_from() to authenticated, service_role;

-- 2) 원래 권한(방에 들어 있는 사람만)에 '그리고 승인된 뒤의 글이거나 공지방 글' 을 더한다.
--    실시간 전송, 이모지 반응(messages 를 거쳐 본다), 안 읽은 수도 이 정책을 따른다
drop policy if exists "since approval" on public.messages;
create policy "since approval" on public.messages as restrictive for select to authenticated
  using (created_at >= (select public.my_history_from()) or room_id in (select r.id from public.rooms r where r.type = 'notice'));
-- 채팅 파일 목록 (파일 주소를 이미 아는 경우는 전처럼 열린다. 공지에 붙은 옛 파일도 그래서 열린다)
drop policy if exists "since approval" on storage.objects;
create policy "since approval" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'files' or created_at >= (select public.my_history_from()));

-- 3) 대화 찾기. p_room 이 비어 있으면 내가 볼 수 있는 모든 방. 새 글부터 p_limit 개, 이어서 볼 때는 마지막으로 받은 id 를 p_before 로 준다.
--    글과 파일 이름에서 찾고, 한 방에서 찾을 때는 보낸 사람 이름도 본다. '나에게서만 삭제'한 글은 뺀다.
--    볼 수 있는 방을 먼저 한 번만 추리려고 security definer 로 둔다. 위 정책과 같은 조건을 여기서도 지킬 것
create or replace function public.search_messages(p_q text, p_room uuid default null, p_before bigint default null, p_limit int default 50)
returns setof public.messages
language plpgsql stable security definer set search_path = public as $$
declare
  k text := lower(btrim(coalesce(p_q, '')));
  v_from timestamptz := public.my_history_from();
  v_rooms uuid[];
  v_notice uuid[];
begin
  if not public.is_approved() then raise exception '관리자가 가입을 승인하면 쓸 수 있어요' using errcode = '42501'; end if;
  if k = '' or char_length(k) > 100 then return; end if;
  select coalesce(array_agg(r.id), '{}'), coalesce(array_agg(r.id) filter (where r.type = 'notice'), '{}') into v_rooms, v_notice
    from rooms r where (p_room is null or r.id = p_room) and public.can_see_room(r.id);
  return query
    select m.* from messages m
    where m.room_id = any (v_rooms)
      and (m.created_at >= v_from or m.room_id = any (v_notice))
      and (p_before is null or m.id < p_before)
      and (position(k in lower(m.body)) > 0 or position(k in lower(m.file_name)) > 0
        or (p_room is not null and m.user_id in (select p.id from profiles p where position(k in lower(p.name)) > 0)))
      and not exists (select 1 from message_reactions x where x.message_id = m.id and x.user_id = auth.uid() and x.emoji = '⌫')
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;
revoke all on function public.search_messages(text, uuid, bigint, int) from public, anon;
grant execute on function public.search_messages(text, uuid, bigint, int) to authenticated;

commit;

notify pgrst, 'reload schema';
select count(*) filter (where history_from is null) as 모두_보는_사람, count(*) filter (where history_from is not null) as 승인_뒤부터_보는_사람 from public.approvals;

-- 한 사람에게 지난 대화를 모두 열어 주려면: update public.approvals set history_from = null where user_id = '<id>';
-- 되돌리기 (급할 때): drop policy "since approval" on public.messages; drop policy "since approval" on storage.objects;
