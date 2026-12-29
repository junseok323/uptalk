-- 026: 직원이 비밀번호를 직접 바꾼다. 025 다음에 실행. 여러 번 실행해도 안전하다.
--   관리자가 초기화한 임시 비밀번호로 로그인하면 앱이 새 비밀번호를 정하게 한다 (my_password_is_temp)
--   평소에도 지금 비밀번호를 확인하고 바꿀 수 있다 (change_my_password)

-- 1) 임시 비밀번호 표시와 틀린 횟수. 아래 함수로만 읽고 쓴다 (직원·관리자 모두 직접 못 읽는다)
create table if not exists public.password_state (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  temp_set_at timestamptz,
  fails int not null default 0,
  fail_at timestamptz
);
alter table public.password_state enable row level security;
revoke all on public.password_state from anon, authenticated;

-- 2) 지금 로그인이 임시 비밀번호로 한 것인지. 초기화하기 전부터 로그인돼 있던 기기는 막지 않는다
create or replace function public.my_password_is_temp()
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from public.password_state p join auth.sessions s on s.user_id = p.user_id
     where p.user_id = auth.uid() and s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.created_at >= p.temp_set_at)
$$;
revoke all on function public.my_password_is_temp() from public, anon;
grant execute on function public.my_password_is_temp() to authenticated;

-- 3) 내 비밀번호 바꾸기. 결과: ok | wrong(지금 비밀번호 틀림) | many(10분에 5번 틀림) | short | long | same
--    오류로 끝내면 틀린 횟수가 저장되지 않아서 글자로 돌려준다
create or replace function public.change_my_password(p_current text, p_new text)
returns text language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_uid uuid := auth.uid(); v_hash text; st public.password_state;
begin
  if v_uid is null then raise exception '로그인이 필요해요'; end if;
  if p_new is null or char_length(p_new) < 6 then return 'short'; end if;
  if octet_length(p_new) > 72 then return 'long'; end if; -- 로그인 서버(bcrypt)가 72바이트까지만 받는다
  insert into password_state (user_id) values (v_uid) on conflict do nothing;
  select * into st from password_state where user_id = v_uid for update; -- 동시에 여러 번 찔러 보지 못하게
  if st.fail_at < now() - interval '10 minutes' then st.fails := 0; end if;
  if st.fails >= 5 then return 'many'; end if;
  select encrypted_password into v_hash from auth.users where id = v_uid;
  if coalesce(v_hash, '') = '' or p_current is null or crypt(p_current, v_hash) is distinct from v_hash then
    update password_state set fails = st.fails + 1, fail_at = now() where user_id = v_uid;
    return 'wrong';
  end if;
  if p_new = p_current then return 'same'; end if;
  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf', 10)), updated_at = now() where id = v_uid;
  update password_state set temp_set_at = null, fails = 0, fail_at = null where user_id = v_uid;
  update password_requests set done_at = now(), done_by = v_uid where user_id = v_uid and done_at is null;
  return 'ok';
end $$;
revoke all on function public.change_my_password(text, text) from public, anon;
grant execute on function public.change_my_password(text, text) to authenticated;

-- 4) 관리자 초기화 (025 와 같고, 임시 비밀번호로 표시하는 줄만 더했다. 관리자가 자기 것을 바꾸면 임시가 아니다)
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
end $$;

notify pgrst, 'reload schema';
select 'ok' as change_password;
