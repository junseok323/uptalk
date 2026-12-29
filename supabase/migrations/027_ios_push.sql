-- 027: 아이폰 푸시 알림. 005 다음에 실행. 여러 번 실행해도 안전하다.
-- platform: 'fcm'(안드로이드) | 'ios'(APNs). 예전 앱은 이 열을 안 보내므로 기본값이 안드로이드다
-- muted: 이 휴대폰에서 알림을 끈 방 id 들. 아이폰은 앱이 꺼져 있으면 스스로 거를 수 없어서 서버가 보고 안 보낸다
alter table public.push_tokens add column if not exists platform text not null default 'fcm';
alter table public.push_tokens add column if not exists muted text[] not null default '{}';

-- 앱 아이콘 숫자: 그 직원들의 안 읽은 메시지 수 (002 의 unread_counts 와 같은 기준). 푸시 함수(service_role)만 부른다
create or replace function public.push_badges(p_users uuid[])
returns table (user_id uuid, n bigint)
language sql stable security definer set search_path = public as $$
  select rm.user_id, count(*)
  from room_members rm
  join messages m on m.room_id = rm.room_id and m.created_at > rm.last_read_at and m.user_id <> rm.user_id
  where rm.user_id = any (p_users)
  group by rm.user_id
$$;
revoke all on function public.push_badges(uuid[]) from public, anon, authenticated;
grant execute on function public.push_badges(uuid[]) to service_role;
notify pgrst, 'reload schema';
