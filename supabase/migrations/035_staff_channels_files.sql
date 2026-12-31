-- 035: 직원 전용 실시간 채널(부르기, 접속 중 표시)과 채팅 파일을 여는 권한. 034 다음에 실행. 여러 번 실행해도 안전하다.
-- 더하기만 하므로 0.9.29 까지의 앱은 이 파일을 실행해도 전과 똑같이 된다. 0.9.30 앱을 올리기 전에 실행한다.
begin;

-- 1) staff-calls, staff-online 채널은 승인된 직원만 듣고 보낸다 (앱은 private 채널로 들어간다. src/staffch.js)
drop policy if exists "staff listen" on realtime.messages;
create policy "staff listen" on realtime.messages for select to authenticated
  using ((select realtime.topic()) in ('staff-calls', 'staff-online') and extension in ('broadcast', 'presence') and (select public.is_approved()));
drop policy if exists "staff send" on realtime.messages;
create policy "staff send" on realtime.messages for insert to authenticated
  with check ((select realtime.topic()) in ('staff-calls', 'staff-online') and extension in ('broadcast', 'presence') and (select public.is_approved()));

-- 2) 가입하기 전에 올라온 파일이라도, 지금 내가 볼 수 있는 글(공지, 전달받은 글)이나 업무·현장 사진에 붙어 있으면 열 수 있다.
--    p_name: files 버킷 안의 경로. 미리보기(<id>/t/<이름>.jpg)는 원본(<id>/p/<이름>)으로 찾는다
create or replace function public.file_shown_to_me(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  k text := '/files/' || replace(regexp_replace(p_name, '^([^/]+)/t/(.+)\.jpg$', '\1/p/\2'), ' ', '%20');
begin
  if not public.is_approved() then return false; end if;
  return exists (select 1 from messages m join rooms r on r.id = m.room_id
                  where m.file_url is not null and right(m.file_url, length(k)) = k
                    and (r.type = 'notice' or m.created_at >= public.my_history_from()) and public.can_see_room(m.room_id))
      or exists (select 1 from tasks t where t.files is not null and position(k || '"' in t.files::text) > 0)
      or exists (select 1 from task_logs l where l.meta is not null and position(k || '"' in l.meta::text) > 0)
      or exists (select 1 from site_photos s where right(s.url, length(k)) = k);
end $$;
revoke all on function public.file_shown_to_me(text) from public, anon;
grant execute on function public.file_shown_to_me(text) to authenticated;

drop policy if exists "since approval" on storage.objects;
create policy "since approval" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'files' or created_at >= (select public.my_history_from()) or public.file_shown_to_me(name));

commit;
select 'ok' as staff_channels_files;
