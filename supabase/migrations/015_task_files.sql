-- 015: 업무에 사진·캡처·파일 첨부. files = [{url, name, type, size}] (files 버킷 공개 주소). 여러 번 실행해도 안전하다.
alter table public.tasks add column if not exists files jsonb;
notify pgrst, 'reload schema';
select 'ok' as task_files;
