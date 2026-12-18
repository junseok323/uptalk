-- 013: 현장 사진 바로 보내기. 휴대폰 업무 탭 [재하시험 사진]·[계측기기 사진]으로 찍은 사진을 files 버킷에 올리고 여기 한 줄.
-- '사진 받는 PC'로 켠 큐엠톡 PC 앱이 받아서 Synology Drive 폴더(날짜별)에 넣고 saved_at 을 적는다. 여러 번 실행해도 안전하다.
create table if not exists public.site_photos (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('load', 'gear')),  -- load: 재하시험, gear: 계측기기(현장사진)
  url text not null,                                     -- files 버킷 공개 주소
  file_name text not null,                               -- PC 폴더에 저장할 이름
  shot_at timestamptz not null default now(),
  taken_by uuid references public.profiles (id) on delete set null default auth.uid(),
  saved_at timestamptz,
  saved_path text,
  error text
);
create index if not exists site_photos_wait on public.site_photos (saved_at, shot_at);
alter table public.site_photos enable row level security;
drop policy if exists "read photos" on public.site_photos;
create policy "read photos" on public.site_photos for select to authenticated using (true);
drop policy if exists "add photo" on public.site_photos;
create policy "add photo" on public.site_photos for insert to authenticated with check (taken_by = auth.uid());
drop policy if exists "edit photo" on public.site_photos;
create policy "edit photo" on public.site_photos for update to authenticated using (true) with check (true);
drop policy if exists "del photo" on public.site_photos;
create policy "del photo" on public.site_photos for delete to authenticated using (taken_by = auth.uid() or public.is_manager());
grant select, insert, update, delete on public.site_photos to authenticated;
do $$ begin alter publication supabase_realtime add table public.site_photos; exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';
select 'ok' as site_photos;
