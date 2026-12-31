-- 034: 관리자가 비밀번호를 초기화하면 그 사람이 로그인해 둔 모든 기기가 바로 로그아웃된다. 033 다음에 실행. 여러 번 실행해도 안전하다.
--   로그인 기록(auth.sessions)을 지우면 다시 연장할 수 없다. 그래도 이미 받은 로그인 표는 최대 1시간 살아 있어서,
--   요청이 올 때마다(check_request) 그리고 표·실시간·파일 정책(is_approved)에서 로그인 기록이 남아 있는지 함께 본다.

begin;

-- 1) 지금 요청의 로그인이 아직 살아 있는지. 로그인 번호가 없는 요청(로그인 전, 서버)은 여기서 막지 않는다
create or replace function public.session_alive() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select nullif(auth.jwt() ->> 'session_id', '') is null
      or exists (select 1 from auth.sessions s where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid())
$$;
revoke all on function public.session_alive() from public;
grant execute on function public.session_alive() to anon, authenticated, service_role;

-- 2) 030 과 같고 로그인 확인만 더했다. 실시간 전송과 파일 올리기도 이 함수를 쓰는 정책을 따른다
create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from approvals where user_id = auth.uid() and approved_at is not null) and public.session_alive()
$$;

-- 3) 030 과 같고 맨 앞에 로그인 확인을 더했다. PT401 이면 앱(src/supabase.js)이 로그인 화면으로 간다. 옛 앱에서는 이 글이 화면에 뜬다
create or replace function public.check_request() returns void
language plpgsql stable set search_path = public as $$
begin
  if current_user <> 'authenticated' then return; end if;
  if not public.session_alive() then raise exception '로그아웃됐어요. 다시 로그인해 주세요' using errcode = 'PT401'; end if;
  if public.is_approved() then return; end if;
  if coalesce(current_setting('request.path', true), '') ~
     '(^|/)(profiles|rpc/(my_approval|my_password_is_temp|change_my_password|request_password_reset))/?$' then return; end if;
  raise exception '관리자가 가입을 승인하면 쓸 수 있어요' using errcode = '42501';
end $$;

-- 4) 관리자 초기화 (026 과 같고 로그아웃을 더했다)
create or replace function public.admin_reset_password(uid uuid, new_password text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if char_length(new_password) < 6 then raise exception '비밀번호는 6자 이상으로 해 주세요'; end if;
  update auth.users set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where id = uid;
  update public.password_requests set done_at = now(), done_by = auth.uid() where user_id = uid and done_at is null;
  insert into public.password_state (user_id, temp_set_at)
  select p.id, case when p.id = auth.uid() then null else now() end from public.profiles p where p.id = uid
  on conflict (user_id) do update set temp_set_at = excluded.temp_set_at, fails = 0, fail_at = null;
  -- 모든 기기 로그아웃. 관리자가 자기 것을 바꾸면 지금 쓰는 기기만 남긴다
  delete from auth.sessions s where s.user_id = uid
     and (uid is distinct from auth.uid() or s.id is distinct from nullif(auth.jwt() ->> 'session_id', '')::uuid);
  -- 로그아웃된 휴대폰으로 메시지 알림이 계속 가지 않게. 다시 로그인하면 앱이 새로 올린다
  delete from public.push_tokens where user_id = uid;
  -- 값은 그대로지만, 켜져 있는 그 사람의 앱이 실시간으로 알아채고 바로 로그인 화면으로 가게 한다
  update public.profiles set name = name where id = uid;
end $$;

commit;

notify pgrst, 'reload schema';
select 'ok' as reset_logout;

-- 되돌리기 (급할 때): 030 의 is_approved()·check_request() 와 026 의 admin_reset_password() 부분을 다시 실행
