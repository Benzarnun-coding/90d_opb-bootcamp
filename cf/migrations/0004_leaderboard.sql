-- ============================================================
-- 0004 · ตัวแทน mv_leaderboard / lb_refresh (080) และ realtime
--   leaderboard_cache = กระดานที่คำนวณไว้แล้ว · เขียนใหม่ทันทีทุกครั้งที่ข้อมูลของคนนั้นเปลี่ยน
--                       + Cron Trigger ทุกนาทีคำนวณใหม่ทั้งกระดาน (สำรอง)
--   change_seq        = เลขรุ่นข้อมูล ทุกการเขียน +1 · หน้าเว็บ poll /api/version แทน Supabase realtime
-- ============================================================
create table if not exists leaderboard_cache (
  profile_id      text primary key references profiles(id) on delete cascade,
  name            text not null,
  handle          text not null,
  color           text not null,
  avatar          text not null,
  role            text not null,
  house_id        integer,
  contents        integer not null,
  gen5_xp         integer not null,
  lessons_cleared integer not null,
  stage           integer not null,
  stage_title     text not null,
  updated_at      integer not null
);

create table if not exists change_seq (
  id  integer primary key check (id = 1),
  seq integer not null default 0
);
insert or ignore into change_seq (id, seq) values (1, 0);
