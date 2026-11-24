-- 080: กระดานคะแนนแบบคำนวณเก็บไว้ล่วงหน้า (กันเว็บค้างตอนคนเข้าพร้อมกัน) — 16 พ.ย.
--   ปัญหา: v_leaderboard คิด streak ของทุกคนใหม่ทุกครั้งที่มีคนเปิดเว็บ (streak_of วนลูปทุกวันต่อคน)
--          คนเปิดพร้อมกันเยอะ → ฐานข้อมูลช้า/หมดเวลา ("กระดานคะแนน โหลดไม่ได้ — statement timeout")
--   ทางแก้: mv_leaderboard = สำเนาของ v_leaderboard (คอลัมน์เหมือนกันทุกตัว) คำนวณใหม่ทุก 15 วินาที "เฉพาะเมื่อมีอะไรเปลี่ยน"
--          (มีงานส่งใหม่ / เปลี่ยนเป้า / ลงสปรินต์ / เปลี่ยนชื่อ-ชุด-บ้าน / ข้ามวัน) และอย่างน้อยทุก 5 นาที
--          หน้าเว็บอ่านจาก mv_leaderboard (เร็ว) · ถ้ายังไม่มี (ยังไม่ได้รันไฟล์นี้) หน้าเว็บกลับไปอ่าน v_leaderboard เอง
--   คนดูอ่านอย่างเดียว ไม่มีใครเรียกคำนวณใหม่เองได้ (cron เท่านั้น)
-- ย้อนกลับ: select cron.unschedule('lb-refresh'); drop function public.lb_refresh(boolean); drop table public.lb_state;
--           drop materialized view public.mv_leaderboard;   (หน้าเว็บจะกลับไปใช้ v_leaderboard เอง)

create materialized view if not exists public.mv_leaderboard as select * from public.v_leaderboard;
create unique index if not exists mv_leaderboard_id on public.mv_leaderboard (id);   -- ต้องมีถึงจะ refresh แบบไม่บล็อกคนอ่านได้
grant select on public.mv_leaderboard to anon, authenticated;

create table if not exists public.lb_state (
  id  int primary key default 1 check (id = 1),
  sig text,
  at  timestamptz
);
insert into public.lb_state (id, at) values (1, now()) on conflict do nothing;
alter table public.lb_state enable row level security;
revoke all on public.lb_state from anon, authenticated;

-- คำนวณใหม่ถ้ามีอะไรเปลี่ยน (หรือเกิน 5 นาที / p_force) → 'refreshed' | 'skip'
create or replace function public.lb_refresh(p_force boolean default false) returns text
language plpgsql security definer set search_path = public as $fn$
declare s text; old_sig text := (select sig from public.lb_state where id = 1); old_at timestamptz := (select at from public.lb_state where id = 1);
begin
  s := md5(concat_ws('|',
         (select count(*) || ':' || coalesce(max(id), 0) || ':' || count(*) filter (where status <> 'approved') from public.submissions),
         (select count(*) || ':' || coalesce(sum(target), 0) from public.pledges),
         (select count(*) from public.enrollments),
         (select md5(coalesce(string_agg(row(p.id, p.name, p.handle, p.color, p.avatar, p.house_id, p.role)::text, ',' order by p.id), '')) from public.profiles p),
         public.day_of(now())));
  if not p_force and s is not distinct from old_sig and old_at > now() - interval '5 minutes' then return 'skip'; end if;
  refresh materialized view concurrently public.mv_leaderboard;
  update public.lb_state set sig = s, at = now() where id = 1;
  return 'refreshed';
end $fn$;
revoke execute on function public.lb_refresh(boolean) from public, anon, authenticated;

-- cron ทุก 15 วินาที (ถ้า pg_cron รุ่นนี้ไม่รองรับวินาที → ทุก 1 นาที)
do $do$
begin
  perform cron.unschedule('lb-refresh') from cron.job where jobname = 'lb-refresh';
  begin
    perform cron.schedule('lb-refresh', '15 seconds', 'select public.lb_refresh()');
  exception when others then
    perform cron.schedule('lb-refresh', '* * * * *', 'select public.lb_refresh()');
  end;
end $do$;
notify pgrst, 'reload schema';

-- ตรวจ (lb_refresh ต้องเรียกเป็นคำสั่งแยก: ถ้าอยู่ในคำสั่งเดียวกับที่อ่าน mv_leaderboard จะ error 55006)
select public.lb_refresh(true);
select (select sig is not null from public.lb_state where id = 1) as first_refresh_ok,       -- ต้อง true
       (select count(*) from public.mv_leaderboard) as rows_cached,                          -- ต้องเท่ากับ rows_live
       (select count(*) from public.v_leaderboard) as rows_live,
       (select schedule from cron.job where jobname = 'lb-refresh') as schedule,             -- '15 seconds' หรือ '* * * * *'
       has_function_privilege('anon', 'public.lb_refresh(boolean)', 'execute') as anon_can_refresh;   -- ต้อง false
