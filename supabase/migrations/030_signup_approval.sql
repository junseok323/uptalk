-- 030: 가입하면 관리자가 승인해야 큐엠톡을 쓸 수 있다. 029 다음에 실행. 여러 번 실행해도 안전하다.
-- 처음 실행할 때 이미 가입돼 있는 사람은 모두 승인된 것으로 넣는다. 그 뒤에 가입한 사람만 승인을 기다린다.
-- 승인 전에는 앱 화면뿐 아니라 서버에서 막는다:
--   표       : 모든 표에 "approved only" 제한 정책 (실시간 전송도 이 정책을 따른다)
--   함수     : 요청이 들어올 때마다 check_request() 가 먼저 본다 (PostgREST db_pre_request). 새로 만드는 함수도 저절로 막힌다
--   파일 목록 : storage.objects 제한 정책 (공개 주소를 이미 아는 파일은 여전히 열린다)
-- 새 표를 만들 때는 맨 아래 3)의 do 블록을 다시 실행해서 제한 정책을 붙일 것.

begin;

-- 다른 db_pre_request 가 이미 있으면 덮어쓰지 않고 멈춘다
do $$
declare v text;
begin
  select substring(c from '^pgrst\.db_pre_request=(.*)$') into v
    from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) c
   where r.rolname = 'authenticator' and c like 'pgrst.db\_pre\_request=%';
  if coalesce(v, '') not in ('', 'public.check_request') then raise exception 'db_pre_request 가 이미 있어요: %', v; end if;
end $$;

-- 1) 승인 표. approved_at 이 비어 있거나 줄이 없으면 승인 전이다
do $$ begin
  if to_regclass('public.approvals') is null then
    create table public.approvals (
      user_id uuid primary key references public.profiles (id) on delete cascade,
      created_at timestamptz not null default now(),
      approved_at timestamptz,
      approved_by uuid references public.profiles (id) on delete set null
    );
    insert into public.approvals (user_id, created_at, approved_at) select id, created_at, now() from public.profiles; -- 지금 직원은 모두 승인
  end if;
end $$;
alter table public.approvals enable row level security;
revoke all on public.approvals from anon, authenticated; -- 쓰기는 아래 함수로만
grant select on public.approvals to authenticated, service_role;
drop policy if exists "read approvals" on public.approvals;
create policy "read approvals" on public.approvals for select to authenticated using (user_id = auth.uid() or public.is_admin());

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from approvals where user_id = auth.uid() and approved_at is not null)
$$;
create or replace function public.is_approved_user(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from approvals where user_id = uid and approved_at is not null)
$$;
revoke all on function public.is_approved(), public.is_approved_user(uuid) from public, anon;
grant execute on function public.is_approved() to anon, authenticated, service_role;
grant execute on function public.is_approved_user(uuid) to authenticated, service_role;

-- 가입할 때 부서를 스스로 고르므로, 승인 전에는 경영지원부를 골라도 권한이 없다 (007 과 같고 승인 확인만 더했다)
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_approved() and (
         exists (select 1 from profiles where id = auth.uid() and color = '#141414') -- 경영지원부
      or exists (select 1 from admins where user_id = auth.uid()))
$$;

-- 리포트의 직원 목록에서 승인 전인 사람을 뺀다 (022 와 같고 승인 확인만 더했다). 로그인 없이도 부를 수 있던 것을 막는다
create or replace function public._staff() returns table (id uuid, name text, color text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.color, p.created_at from profiles p
  where p.color in ('#141414', '#ffc000', '#5c5c5c', '#b5b5b5') and p.name ~ '[가-힣一-鿿]'
    and exists (select 1 from approvals a where a.user_id = p.id and a.approved_at is not null)
$$;
revoke all on function public._staff() from public, anon, authenticated;

-- 2) 가입하면 승인 기다리는 줄이 생긴다
create or replace function public.approval_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into approvals (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function public.approval_on_signup() from public, anon, authenticated;
drop trigger if exists approval_on_signup on public.profiles;
create trigger approval_on_signup after insert on public.profiles
  for each row execute function public.approval_on_signup();

-- 3) 승인 전에는 표를 못 읽고 못 쓴다. restrictive 라서 이미 있는 정책에 '그리고 승인됨' 이 더해진다
do $$
declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and c.relname not in ('profiles', 'approvals') loop
    execute format('drop policy if exists "approved only" on public.%I', t);
    execute format('create policy "approved only" on public.%I as restrictive for all to authenticated
      using ((select public.is_approved())) with check ((select public.is_approved()))', t);
  end loop;
end $$;
-- 직원 정보: 내 줄은 늘 보인다(가입할 때 부서·번호 저장). 남의 줄은 나도 그 사람도 승인됐을 때만
drop policy if exists "approved only" on public.profiles;
create policy "approved only" on public.profiles as restrictive for select to authenticated
  using (id = auth.uid() or ((select public.is_approved()) and public.is_approved_user(id)));
-- 채팅 파일·프로필 사진의 목록 보기와 올리기
drop policy if exists "approved only" on storage.objects;
create policy "approved only" on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id not in ('files', 'avatars') or (select public.is_approved()))
  with check (bucket_id not in ('files', 'avatars') or (select public.is_approved()));

-- 4) 승인 전에는 아래 몇 가지 말고는 어떤 요청도 받지 않는다. 옛 앱에서는 이 글이 화면에 그대로 뜬다
create or replace function public.check_request() returns void
language plpgsql stable set search_path = public as $$
begin
  if current_user <> 'authenticated' then return; end if;
  if public.is_approved() then return; end if;
  if coalesce(current_setting('request.path', true), '') ~
     '(^|/)(profiles|rpc/(my_approval|my_password_is_temp|change_my_password|request_password_reset))/?$' then return; end if;
  raise exception '관리자가 가입을 승인하면 쓸 수 있어요' using errcode = '42501';
end $$;
revoke all on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'public.check_request';

-- 5) 앱이 부르는 함수
-- 내 상태: ok 승인됨 | wait 기다리는 중 | none 계정이 없음 (거절했거나 지움)
create or replace function public.my_approval() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_approved() then 'ok'
              when exists (select 1 from profiles where id = auth.uid()) then 'wait' else 'none' end
$$;
revoke all on function public.my_approval() from public, anon;
grant execute on function public.my_approval() to authenticated;

-- 기다리는 사람들 (관리자)
create or replace function public.pending_signups()
returns table (id uuid, name text, color text, phone text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 볼 수 있어요'; end if;
  return query select p.id, p.name, p.color, p.phone, p.created_at from profiles p
    where not public.is_approved_user(p.id) order by p.created_at;
end $$;
revoke all on function public.pending_signups() from public, anon;
grant execute on function public.pending_signups() to authenticated;

-- 승인. new_color = 관리자가 확인한 부서. profiles 도 고쳐서 켜져 있는 앱들이 새 직원을 바로 불러오게 한다
create or replace function public.admin_approve_signup(uid uuid, new_color text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if not exists (select 1 from profiles where id = uid) then raise exception '이미 거절했거나 지운 계정이에요'; end if;
  insert into approvals (user_id, approved_at, approved_by) values (uid, now(), auth.uid())
    on conflict (user_id) do update set approved_at = now(), approved_by = auth.uid() where approvals.approved_at is null;
  if not found then return; end if; -- 다른 관리자가 먼저 승인했다. 그때 정한 부서를 바꾸지 않는다
  update profiles set color = coalesce(new_color, color) where id = uid;
end $$;

-- 거절: 가입을 지운다 (같은 이름으로 다시 가입할 수 있다). 이미 승인된 사람은 지우지 않는다
create or replace function public.admin_reject_signup(uid uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  perform 1 from approvals where user_id = uid for update; -- 다른 관리자가 동시에 승인하는 중이면 기다린다
  if public.is_approved_user(uid) then raise exception '이미 승인된 직원이에요'; end if;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.admin_approve_signup(uuid, text), public.admin_reject_signup(uuid) from public, anon;
grant execute on function public.admin_approve_signup(uuid, text), public.admin_reject_signup(uuid) to authenticated;

-- 6) 관리자 휴대폰 푸시. Edge Function 'push' 가 { signup } 을 알아야 간다. 장난 가입이 몰려도 1시간에 20번까지만
create or replace function public.push_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from approvals where created_at > now() - interval '1 hour') > 20 then return new; end if;
  begin
    perform net.http_post(
      url := 'https://tscojyhbyrzmnyvbpmyi.supabase.co/functions/v1/push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('signup', new.user_id)
    );
  exception when others then null;
  end;
  return new;
end $$;
revoke all on function public.push_on_signup() from public, anon, authenticated;
drop trigger if exists push_on_signup on public.approvals;
create trigger push_on_signup after insert on public.approvals
  for each row when (new.approved_at is null) execute function public.push_on_signup();

do $$ begin
  alter publication supabase_realtime add table public.approvals;
exception when duplicate_object then null; end $$;

commit;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
select count(*) filter (where approved_at is not null) as 승인됨, count(*) filter (where approved_at is null) as 기다림 from public.approvals;

-- 되돌리기 (급할 때): alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--   그리고 승인 전인 사람을 모두 승인: update public.approvals set approved_at = now() where approved_at is null;
