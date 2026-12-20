-- 020: 계측봇. 회사 밖에서 도는 계측 점검 작업이 전체채팅방에 결과를 올린다. 여러 번 실행해도 안전하다.
-- 계측봇은 비밀번호가 없는 계정이라 로그인할 수 없다. 글은 rpc('bot_post', { p_key, p_body }) 로만 올린다.
-- 열쇠(p_key)는 DB 에 해시로만 저장한다. 열쇠 등록은 저장소 밖에서 따로:
--   insert into public.bot_keys (name, key_hash, user_id)
--   select '계측봇', '<열쇠의 sha256 16진수>', id from public.profiles where name = '계측봇'
--   on conflict (name) do update set key_hash = excluded.key_hash;

-- 1) 계측봇 계정 (부서 색이 없어서 직원 목록에는 안 나온다)
do $$
declare u uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.profiles where name = '계측봇') then
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated',
            'bot-measure@qm.local', '', '{"provider":"email","providers":["email"]}', '{"name":"계측봇"}', now(), now());
    update public.profiles set color = '#0f9d76' where id = u;
  end if;
end $$;

-- 2) 봇 열쇠 (아무도 직접 읽지 못한다)
create table if not exists public.bot_keys (
  name text primary key,
  key_hash text not null,
  user_id uuid not null references public.profiles(id) on delete cascade
);
alter table public.bot_keys enable row level security;
revoke all on public.bot_keys from anon, authenticated;

-- 3) 글 올리기: 열쇠가 맞으면 '전체채팅방'에 봇 이름으로 올린다
create or replace function public.bot_post(p_key text, p_body text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare b public.bot_keys; r uuid; mid bigint;
begin
  select * into b from public.bot_keys where key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
  if b.user_id is null then raise exception 'bad key'; end if;
  if p_body is null or char_length(p_body) not between 1 and 4000 then raise exception 'bad body'; end if;
  select id into r from public.rooms where type = 'open' and name = '전체채팅방' order by created_at limit 1;
  if r is null then raise exception 'no room'; end if;
  insert into public.messages (room_id, user_id, body) values (r, b.user_id, p_body) returning id into mid;
  return mid;
end $$;
revoke all on function public.bot_post(text, text) from public;
grant execute on function public.bot_post(text, text) to anon, authenticated;
