-- 028: 출퇴근 기록 (GPS). 007 다음에 실행. 여러 번 실행해도 안전하다.
-- 직원이 [출근]/[퇴근]을 누를 때 한 번만 위치를 받아, 등록한 장소의 반경 안인지 서버가 계산한다.
-- 받은 좌표는 저장하지 않는다. 남는 것은 시각과 장소 이름뿐이다.

-- 1) 회사·현장. 직원은 읽기만, 추가·삭제는 관리자·경영지원부
create table if not exists public.work_places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 40),
  address text check (char_length(address) <= 200),
  lat double precision not null check (lat between 32 and 40),   -- 우리나라 안. 위도·경도를 바꿔 넣는 실수도 막는다
  lng double precision not null check (lng between 123 and 133),
  radius int not null default 200 check (radius between 50 and 2000), -- m
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.work_places enable row level security;
drop policy if exists "read places" on public.work_places;
create policy "read places" on public.work_places for select to authenticated using (true);
drop policy if exists "add places" on public.work_places;
create policy "add places" on public.work_places for insert to authenticated with check (public.is_manager());
drop policy if exists "del places" on public.work_places;
create policy "del places" on public.work_places for delete to authenticated using (public.is_manager());
revoke all on public.work_places from anon, authenticated;
grant select, insert, delete on public.work_places to authenticated;

-- 2) 출퇴근 기록: 한 사람 하루 한 줄. 장소를 지워도 기록이 남게 이름을 그대로 적어 둔다
create table if not exists public.commutes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  work_date date not null,          -- 출근한 날 (한국 시간). 밤샘 근무는 다음 날 퇴근해도 출근한 날의 줄에 남는다
  in_at timestamptz, in_place text,
  out_at timestamptz, out_place text,
  unique (user_id, work_date)
);
create index if not exists commutes_date on public.commutes (work_date);
alter table public.commutes enable row level security;
drop policy if exists "read commutes" on public.commutes;
create policy "read commutes" on public.commutes for select to authenticated using (user_id = auth.uid() or public.is_manager());
revoke all on public.commutes from anon, authenticated; -- 쓰기는 아래 함수로만
grant select on public.commutes to authenticated;

-- 두 좌표 사이 거리 (m)
create or replace function public._dist_m(a_lat float8, a_lng float8, b_lat float8, b_lng float8) returns float8
language sql immutable as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    sin(radians(b_lat - a_lat) / 2) ^ 2 + cos(radians(a_lat)) * cos(radians(b_lat)) * sin(radians(b_lng - a_lng) / 2) ^ 2)))
$$;

-- 3) 출근/퇴근 누르기. p_acc = 휴대폰이 알려 준 위치 오차(m)
-- 결과 { ok, reason, place, dist, radius }. reason: noplace 등록한 장소 없음 / blurry 위치가 부정확 / far 반경 밖 / already 이미 출근
create or replace function public.commute_punch(p_kind text, p_lat float8, p_lng float8, p_acc float8)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d date := (now() at time zone 'Asia/Seoul')::date;
  pl record; r public.commutes; info jsonb;
begin
  if me is null then raise exception '로그인이 필요해요'; end if;
  if p_kind is null or p_kind not in ('in', 'out') then raise exception '출근 또는 퇴근만 할 수 있어요'; end if;
  if p_lat is null or p_lng is null or p_acc is null then raise exception '위치를 받지 못했어요'; end if;
  perform pg_advisory_xact_lock(hashtext('commute' || me::text)); -- 두 번 눌러도 한 번만

  -- 반경 안인 곳 먼저, 그중 가까운 곳
  select w.name, w.radius, public._dist_m(p_lat, p_lng, w.lat, w.lng) as dist into pl
    from work_places w order by (public._dist_m(p_lat, p_lng, w.lat, w.lng) <= w.radius) desc, 3 limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'noplace'); end if;
  info := jsonb_build_object('place', pl.name, 'dist', round(pl.dist), 'radius', pl.radius);
  if not (p_acc between 0 and 200) then return info || jsonb_build_object('ok', false, 'reason', 'blurry'); end if;
  if not (pl.dist <= pl.radius) then return info || jsonb_build_object('ok', false, 'reason', 'far'); end if;

  if p_kind = 'in' then
    select * into r from commutes where user_id = me and work_date = d;
    if r.in_at is not null or r.out_at is not null then return info || jsonb_build_object('ok', false, 'reason', 'already'); end if;
    insert into commutes (user_id, work_date, in_at, in_place) values (me, d, now(), pl.name);
  else
    -- 가장 최근 출근(20시간 안)에 퇴근을 붙인다. 이미 퇴근했으면 4시간 안에 다시 누른 것만 고친다
    select * into r from commutes where user_id = me and (work_date = d or (in_at > now() - interval '20 hours'
      and (out_at is null or out_at > now() - interval '4 hours'))) order by work_date desc limit 1;
    if r.id is not null then
      update commutes set out_at = now(), out_place = pl.name where id = r.id;
    else -- 출근을 안 누른 날
      insert into commutes (user_id, work_date, out_at, out_place) values (me, d, now(), pl.name);
    end if;
  end if;
  return info || jsonb_build_object('ok', true);
end $$;
revoke all on function public.commute_punch(text, float8, float8, float8) from public, anon;
grant execute on function public.commute_punch(text, float8, float8, float8) to authenticated;

-- 4) 주소 → 좌표 (카카오). 키는 이 표에만 있고 앱에서는 아무도 읽을 수 없다
create extension if not exists http with schema extensions;
create table if not exists public.server_keys (name text primary key, value text not null);
alter table public.server_keys enable row level security;
revoke all on public.server_keys from anon, authenticated;

create or replace function public.set_kakao_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있어요'; end if;
  if coalesce(trim(p_key), '') !~ '^[0-9A-Za-z]{20,64}$' then raise exception '키 모양이 달라요. REST API 키를 그대로 붙여넣어 주세요'; end if;
  insert into server_keys values ('kakao_rest', trim(p_key)) on conflict (name) do update set value = excluded.value;
end $$;
revoke all on function public.set_kakao_key(text) from public, anon;
grant execute on function public.set_kakao_key(text) to authenticated;

-- 결과 { ok, list: [{ address, lat, lng }] }. ok 가 거짓이면 reason: nokey / key / limit / fail
create or replace function public.find_address(p_query text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k text; r extensions.http_response;
begin
  if not public.is_manager() then raise exception '관리자·경영지원부만 할 수 있어요'; end if;
  if char_length(coalesce(trim(p_query), '')) not between 2 and 100 then return '{"ok":true,"list":[]}'; end if;
  select value into k from server_keys where name = 'kakao_rest';
  if k is null then return '{"ok":false,"reason":"nokey"}'; end if;
  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '10');
    r := extensions.http(('GET', 'https://dapi.kakao.com/v2/local/search/address.json?size=5&query=' || extensions.urlencode(trim(p_query)),
      array[extensions.http_header('Authorization', 'KakaoAK ' || k)], null, null)::extensions.http_request);
  exception when others then return '{"ok":false,"reason":"fail"}';
  end;
  if r.status in (401, 403) then return '{"ok":false,"reason":"key"}'; end if;
  if r.status = 429 or (r.status = 400 and r.content::text ~ '"code"\s*:\s*-10\M') then return '{"ok":false,"reason":"limit"}'; end if;
  if r.status <> 200 then return '{"ok":false,"reason":"fail"}'; end if;
  return jsonb_build_object('ok', true, 'list', coalesce((
    select jsonb_agg(jsonb_build_object('address', x ->> 'address_name', 'lat', (x ->> 'y')::float8, 'lng', (x ->> 'x')::float8))
      from jsonb_array_elements(r.content::jsonb -> 'documents') x), '[]'::jsonb));
end $$;
revoke all on function public.find_address(text) from public, anon;
grant execute on function public.find_address(text) to authenticated;

notify pgrst, 'reload schema';
select 'ok' as commute;
