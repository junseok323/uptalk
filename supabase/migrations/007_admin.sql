-- 007: 관리자(어드민)와 가입자 관리. 여러 번 실행해도 안전하다.
-- 관리자는 가입자 목록을 보고 부서·표시 이름 변경, 비밀번호 초기화, 사용 정지, 삭제, 관리자 지정을 할 수 있다.
-- 관리자는 경영지원부 권한(공지방 글쓰기, 공지·전체방 관리)도 같이 가진다.

-- 1) 관리자 명단. 직원은 읽기만 (이름 옆 '관리자' 표시용), 바꾸는 건 아래 함수로만.
create table if not exists public.admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
drop policy if exists "read admins" on public.admins;
create policy "read admins" on public.admins for select to authenticated using (true);
grant select on public.admins to authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;

-- 관리자도 경영지원부와 같은 권한
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and color = '#141414') -- 경영지원부
      or exists (select 1 from admins where user_id = auth.uid())
$$;

-- 2) 가입자 목록 (가입일, 마지막 로그인, 정지 여부 포함)
create or replace function public.admin_users()
returns table (id uuid, name text, color text, avatar_url text, created_at timestamptz,
               last_sign_in_at timestamptz, banned boolean, is_admin boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 볼 수 있어요'; end if;
  return query
    select p.id, p.name, p.color, p.avatar_url, coalesce(u.created_at, p.created_at),
           u.last_sign_in_at, coalesce(u.banned_until > now(), false),
           exists (select 1 from public.admins a where a.user_id = p.id)
    from public.profiles p left join auth.users u on u.id = p.id
    order by coalesce(u.created_at, p.created_at) desc;
end $$;

-- 3) 부서·표시 이름 바꾸기 (로그인 이름은 그대로)
create or replace function public.admin_set_profile(uid uuid, new_name text, new_color text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if new_name is not null and char_length(trim(new_name)) not between 1 and 20 then
    raise exception '이름은 1~20자로 해 주세요';
  end if;
  update public.profiles
     set name = coalesce(nullif(trim(new_name), ''), name),
         color = coalesce(new_color, color)
   where id = uid;
end $$;
-- 부서 잠금(004)이 관리자 변경을 되돌리지 않도록 is_manager() 가 관리자를 포함한다 (위에서 처리)

-- 4) 비밀번호 초기화
create or replace function public.admin_reset_password(uid uuid, new_password text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if char_length(new_password) < 6 then raise exception '비밀번호는 6자 이상으로 해 주세요'; end if;
  update auth.users set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where id = uid;
end $$;

-- 5) 사용 정지 / 해제 (정지하면 로그인과 자동 로그인 연장이 막힌다. 대화는 남는다)
create or replace function public.admin_set_banned(uid uuid, ban boolean)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if uid = auth.uid() then raise exception '나 자신은 정지할 수 없어요'; end if;
  update auth.users set banned_until = case when ban then 'infinity'::timestamptz else null end, updated_at = now()
   where id = uid;
  if ban then delete from auth.refresh_tokens where user_id = uid::text; end if;
end $$;

-- 6) 관리자 지정 / 해제 (마지막 관리자는 해제 불가)
create or replace function public.admin_set_admin(uid uuid, make boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if make then
    insert into public.admins (user_id) values (uid) on conflict do nothing;
  else
    if (select count(*) from public.admins where user_id <> uid) = 0 then
      raise exception '관리자가 한 명은 있어야 해요';
    end if;
    delete from public.admins where user_id = uid;
  end if;
end $$;

-- 7) 계정 삭제 (그 사람이 쓴 메시지도 같이 지워진다. 보통은 정지를 쓰세요)
create or replace function public.admin_delete_user(uid uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if uid = auth.uid() then raise exception '나 자신은 지울 수 없어요'; end if;
  delete from auth.users where id = uid;
end $$;

revoke all on function public.admin_users(), public.admin_set_profile(uuid, text, text),
  public.admin_reset_password(uuid, text), public.admin_set_banned(uuid, boolean),
  public.admin_set_admin(uuid, boolean), public.admin_delete_user(uuid) from public, anon;
grant execute on function public.is_admin(), public.admin_users(), public.admin_set_profile(uuid, text, text),
  public.admin_reset_password(uuid, text), public.admin_set_banned(uuid, boolean),
  public.admin_set_admin(uuid, boolean), public.admin_delete_user(uuid) to authenticated;

-- 실시간: 관리자 지정이 바로 보이게
do $$ begin
  alter publication supabase_realtime add table public.admins;
exception when duplicate_object then null; end $$;

-- 8) 첫 관리자: 김준석
insert into public.admins (user_id)
select id from public.profiles where name = '김준석'
on conflict do nothing;

select p.name, '관리자' as 권한 from public.admins a join public.profiles p on p.id = a.user_id;
