-- 025: 비밀번호를 잊은 직원이 로그인 화면에서 관리자에게 초기화를 요청한다. 007 다음에 실행. 여러 번 실행해도 안전하다.
-- 로그인하지 않은 사람이 부르는 함수라서:
--   그 이름이 가입돼 있는지 알려 주지 않는다 (있든 없든 돌려주는 값이 없다)
--   한 사람에게 처리 안 된 요청은 하나만, 처리한 뒤 10분 동안은 새로 안 받는다, 회사 전체로 1시간에 20개까지만 받는다
-- 요청이 와도 비밀번호는 바뀌지 않는다. 관리자가 본인인지 확인하고 [가입자 관리]에서 바꾼다.

create table if not exists public.password_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists password_requests_open_idx on public.password_requests (user_id) where done_at is null;
alter table public.password_requests enable row level security;
drop policy if exists "admins read password requests" on public.password_requests;
create policy "admins read password requests" on public.password_requests for select to authenticated using (public.is_admin());
revoke all on public.password_requests from anon, authenticated;
grant select on public.password_requests to authenticated, service_role;
grant select on public.admins to service_role; -- 푸시 함수가 관리자를 찾을 때 읽는다

-- 1) 요청 보내기 (로그인 화면). 로그인 이름 → 내부 주소는 config.js nameToEmail 과 같은 규칙
create or replace function public.request_password_reset(p_name text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid;
begin
  if p_name is null or char_length(p_name) > 40 then return; end if;
  perform pg_advisory_xact_lock(hashtext('password_requests')); -- 동시에 여러 개 보내 개수 제한을 넘지 못하게
  select p.id into v_uid from auth.users u join public.profiles p on p.id = u.id
   where u.email = 'u' || encode(convert_to(normalize(trim(p_name), NFC), 'UTF8'), 'hex') || '@qm.local'
     and coalesce(u.banned_until <= now(), true); -- 정지한 계정은 받지 않는다
  if v_uid is null then return; end if;
  if exists (select 1 from password_requests where user_id = v_uid and (done_at is null or done_at > now() - interval '10 minutes')) then return; end if;
  if (select count(*) from password_requests where created_at > now() - interval '1 hour') >= 20 then return; end if;
  insert into password_requests (user_id) values (v_uid);
end $$;
revoke all on function public.request_password_reset(text) from public;
grant execute on function public.request_password_reset(text) to anon, authenticated;

-- 2) 요청 지우기 (본인이 아니거나 기억해 냈을 때)
create or replace function public.admin_dismiss_password_request(rid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  update password_requests set done_at = now(), done_by = auth.uid() where id = rid and done_at is null;
end $$;
revoke all on function public.admin_dismiss_password_request(uuid) from public, anon;
grant execute on function public.admin_dismiss_password_request(uuid) to authenticated;

-- 3) 비밀번호 초기화 (007 과 같고, 그 사람의 요청을 처리한 것으로 표시하는 줄만 더했다)
create or replace function public.admin_reset_password(uid uuid, new_password text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if char_length(new_password) < 6 then raise exception '비밀번호는 6자 이상으로 해 주세요'; end if;
  update auth.users set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where id = uid;
  update public.password_requests set done_at = now(), done_by = auth.uid() where user_id = uid and done_at is null;
end $$;

-- 4) 관리자 휴대폰 푸시 (앱을 꺼 두어도). Edge Function 'push' 가 { pwreq } 를 알아야 간다. 푸시가 안 돼도 요청은 남는다
create or replace function public.push_on_password_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform net.http_post(
      url := 'https://tscojyhbyrzmnyvbpmyi.supabase.co/functions/v1/push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('pwreq', new.id)
    );
  exception when others then null;
  end;
  return new;
end $$;
revoke all on function public.push_on_password_request() from public, anon, authenticated;
drop trigger if exists push_on_password_request on public.password_requests;
create trigger push_on_password_request after insert on public.password_requests
  for each row execute function public.push_on_password_request();

-- 5) 실시간: 켜져 있는 관리자 PC·앱에 바로 뜨게 (읽기 권한이 관리자뿐이라 다른 직원에게는 가지 않는다)
do $$ begin
  alter publication supabase_realtime add table public.password_requests;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
select 'ok' as password_requests;
