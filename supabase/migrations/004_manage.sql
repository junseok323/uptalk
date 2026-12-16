-- 004: 경영지원부·방장이 공지/메시지를 지울 수 있게, 부서(권한) 바꿔치기 막기. 여러 번 실행해도 안전하다.
drop policy if exists "delete own messages" on public.messages;
create policy "delete own messages" on public.messages for delete to authenticated
  using (user_id = auth.uid() or public.is_manager() or public.is_room_owner(room_id));

create or replace function public.lock_dept() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.color in ('#141414','#ffc000','#5c5c5c','#b5b5b5') and new.color is distinct from old.color
     and not public.is_manager() then
    new.color := old.color;
  end if;
  return new;
end $$;
drop trigger if exists lock_dept on public.profiles;
create trigger lock_dept before update on public.profiles for each row execute function public.lock_dept();
