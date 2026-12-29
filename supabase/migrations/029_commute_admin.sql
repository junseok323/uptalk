-- 029: 출퇴근 전체 기록은 관리자만, 회사와 현장을 나누기. 028 다음에 실행. 여러 번 실행해도 안전하다.

-- 1) 남의 출퇴근 기록은 관리자(admins)만 읽는다. 경영지원부도 자기 기록만 본다
drop policy if exists "read commutes" on public.commutes;
create policy "read commutes" on public.commutes for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- 2) 장소 종류: office 회사 / site 현장. 이미 등록한 곳은 이름에 회사·본사·사무실이 있으면 회사로 (열을 처음 만들 때만)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'work_places' and column_name = 'kind') then
    alter table public.work_places add column kind text not null default 'site' check (kind in ('office', 'site'));
    update public.work_places set kind = 'office' where name ~ '회사|본사|사무실';
  end if;
end $$;

notify pgrst, 'reload schema';
select 'ok' as commute_admin;
