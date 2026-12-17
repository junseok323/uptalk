-- 008: 직원 전화번호 (휴대폰 앱에서 프로필을 길게 누르면 전화 걸기)
-- 본인은 profiles 자기 줄을 바꿀 수 있으니(기존 정책) 따로 권한은 필요 없다.
alter table public.profiles add column if not exists phone text;

-- 관리자가 다른 사람 번호를 넣는 함수 (007_admin 의 admins 표를 쓴다)
create or replace function public.admin_set_phone(uid uuid, new_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception '관리자만 바꿀 수 있어요';
  end if;
  update public.profiles set phone = nullif(trim(new_phone), '') where id = uid;
end $$;
grant execute on function public.admin_set_phone(uuid, text) to authenticated;
