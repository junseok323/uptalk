-- 032: 직원 모두 주소 → 좌표 검색 (대화 속 주소 [안내하기])
-- 028 의 find_address 는 관리자·경영지원부만 쓸 수 있었다. 좌표가 있어야 T맵·카카오맵·네이버지도가 바로 길안내를 시작한다.
-- 승인받지 않은 사람은 check_request (030) 가 먼저 막고, 여기서도 한 번 더 본다. 카카오 키는 전처럼 아무도 읽을 수 없다.
-- 이 SQL 을 실행하지 않아도 앱은 된다 (일반 직원은 내비의 검색 화면이 열린다). 여러 번 실행해도 안전하다.
create or replace function public.find_address(p_query text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k text; r extensions.http_response;
begin
  if not public.is_approved() then raise exception '승인받은 직원만 할 수 있어요'; end if;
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
select 'ok' as find_address;

-- 되돌리기: 028_commute.sql 의 find_address 부분을 다시 실행
