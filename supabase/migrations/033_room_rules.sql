-- 033: 방 권한 규칙. 032 다음에 실행. 여러 번 실행해도 안전하다. 표의 내용(방, 대화, 멤버)은 바꾸지 않는다.
-- 준석이 정한 규칙 (2026-12-31):
--   일반 직원은 현장방·팀방의 방장이 될 수 있다 (방을 만든 사람). 공지방·전체방의 방장은 될 수 없다
--   현장방·팀방의 방장은 자기 방을 지울 수 있다. 공지방·전체방은 관리자만 지운다
--   일반 직원은 방장이어도 남의 글을 하나씩 지울 수 없다
-- 여기서 관리자는 is_manager() = 관리자 + 경영지원부 (007 과 같다)
--
-- 고치는 구멍: 전에는 서버에 직접 요청하면 내 멤버 줄의 방 번호를 바꿔 초대받지 않은 방에 들어가거나,
-- 스스로 방장이 되거나, 내 글을 공지방으로 옮길 수 있었다.
-- 앱이 실제로 고치는 열만 고칠 수 있게 해서 막는다. 새로 고칠 열이 생기면 아래 grant update(...) 에 더할 것.
-- (schema.sql, setup2.sql, grants.sql, 002 를 다시 실행하면 이 제한이 풀린다. 그때는 이 파일도 다시 실행할 것)
begin;

-- 1) 방장인지. 공지방·전체방은 관리자뿐이고, 현장방·팀방은 방을 만든 사람과 방장으로 적힌 멤버
--    1:1 방은 두 사람 모두 (상단 고정에 쓴다. 지우는 권한은 아래 정책이 따로 정한다)
create or replace function public.is_room_owner(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms o where o.id = r and case
    when o.type in ('notice', 'open') then public.is_manager()
    else o.created_by = auth.uid()
      or exists (select 1 from room_members m where m.room_id = r and m.user_id = auth.uid() and m.role = 'owner') end)
$$;

-- 공지방 글쓰기도 관리자만 (전에는 방을 만든 사람도 됐다)
create or replace function public.can_post(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = r and (
       type = 'open'
    or (type = 'notice' and public.is_manager())
    or (type in ('project','dm') and (public.is_room_member(r) or created_by = auth.uid()))
  ))
$$;

-- 2) 방: 이름·설명·상단 고정만 고친다. 종류와 만든 사람은 바꿀 수 없다. 지우기는 현장방·팀방의 방장과 관리자 (1:1 방은 아무도 못 지운다)
drop policy if exists "update rooms" on public.rooms;
create policy "update rooms" on public.rooms for update to authenticated
  using (public.is_room_owner(id)) with check (public.is_room_owner(id));
drop policy if exists "delete own rooms" on public.rooms;
drop policy if exists "delete rooms" on public.rooms;
create policy "delete rooms" on public.rooms for delete to authenticated
  using (type <> 'dm' and public.can_see_room(id) and (public.is_room_owner(id) or public.is_manager()));
revoke update on public.rooms from authenticated;
grant update (name, description, pinned_message_id) on public.rooms to authenticated;

-- 3) 멤버: 고칠 수 있는 것은 내가 읽은 시각뿐. 방 번호와 방장 여부는 앱에서도 서버에서도 못 바꾼다
drop policy if exists "update members" on public.room_members;
create policy "update members" on public.room_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.room_members from authenticated;
grant update (last_read_at) on public.room_members to authenticated;

-- 초대: 현장방·팀방은 방장과 멤버가, 1:1 방은 만든 사람이 만들 때만, 공지방·전체방은 스스로 들어가거나 관리자가
drop policy if exists "add members" on public.room_members;
create policy "add members" on public.room_members for insert to authenticated
  with check (exists (select 1 from public.rooms r where r.id = room_id and case
    when r.type = 'project' then public.is_room_owner(r.id) or public.is_room_member(r.id)
    when r.type = 'dm' then r.created_by = auth.uid()
    else user_id = auth.uid() or public.is_manager() end));
-- 나가기는 본인, 내보내기는 현장방·팀방의 방장
drop policy if exists "remove members" on public.room_members;
create policy "remove members" on public.room_members for delete to authenticated
  using (user_id = auth.uid() or (public.is_room_owner(room_id)
    and exists (select 1 from public.rooms r where r.id = room_id and r.type = 'project')));

-- 방장 여부는 앱이 보낸 값을 믿지 않고 서버가 정한다. 거절하지 않고 고쳐 넣어서 지금 쓰는 앱도 그대로 된다
create or replace function public.room_member_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.rooms;
begin
  if auth.uid() is null then return new; end if; -- 예약 실행, SQL Editor
  select * into o from rooms where id = new.room_id;
  if o.type = 'dm' then
    -- 이미 있는 1:1 방에 다른 사람을 넣으면 두 사람의 지난 대화를 보게 된다
    perform pg_advisory_xact_lock(hashtext('dm' || new.room_id::text));
    if (select count(*) from room_members where room_id = new.room_id) >= 2
       or exists (select 1 from messages where room_id = new.room_id) then
      raise exception '1:1 대화방에는 다른 사람을 넣을 수 없어요' using errcode = '42501';
    end if;
    new.role := 'owner';
  elsif o.type = 'project' and o.created_by = new.user_id then new.role := 'owner';
  else new.role := 'member';
  end if;
  return new;
end $$;
revoke all on function public.room_member_guard() from public, anon, authenticated;
drop trigger if exists room_member_guard on public.room_members;
create trigger room_member_guard before insert on public.room_members
  for each row execute function public.room_member_guard();

-- 4) 글: 내 글의 내용만 고친다 (다른 방으로 옮기거나 시각을 바꿀 수 없다). 지우기는 내 글과, 관리자가 볼 수 있는 방의 글
revoke update on public.messages from authenticated;
grant update (body, edited_at) on public.messages to authenticated;
drop policy if exists "delete own messages" on public.messages;
create policy "delete own messages" on public.messages for delete to authenticated
  using (user_id = auth.uid() or (public.is_manager() and public.can_see_room(room_id)));

commit;

notify pgrst, 'reload schema';
select 'ok' as room_rules;

-- 되돌리기 (급할 때): grant update on public.rooms, public.room_members, public.messages to authenticated;
--   drop trigger room_member_guard on public.room_members; 그리고 002_rooms.sql 의 함수·정책 부분과 004 의 "delete own messages" 를 다시 실행하고, 030 의 3)번 블록은 그대로 둔다
--   주의: 002 의 can_post 와 is_room_owner 를 되돌리면 이 구멍도 다시 열린다
