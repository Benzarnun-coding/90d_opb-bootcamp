-- ============================================================
-- 0006 · ส่งงาน + ดวล + บอส + GUILD WAR (พอร์ตจาก Supabase 022/048/050–077/078–083)
-- กติกาอยู่ใน src/social.js · ตารางนี้บังคับรูปแบบข้อมูล
-- ไม่พอร์ตรอบนี้: หนังสือรางวัล crit×10 (068–075 เก็บชื่อ/เบอร์/ที่อยู่) · แจ้ง Discord · Web Push
-- เวลา = epoch ms · วัน = day_index ของรุ่น (เวลาไทย ตัดรอบ cutoff_hour) · สัปดาห์ = (day_index-1)/7 + 1
-- ** ต่างจากรุ่น 4 โดยตั้งใจ (ย้อนกลับได้): รุ่น 4 ตัดสัปดาห์ที่ "พุธ 20:30" (028/045/073 week_cut_time)
--    รุ่น 5 ตัดสัปดาห์ทุก 7 วันนับจากวันเริ่มรุ่น ที่ตี 4 เหมือนตัดวัน (ปฏิทินรุ่น 5 ยังไม่กำหนดวันตัด)
--    ถ้ารุ่น 5 จะตัดพุธ 20:30 แบบเดิม: เปลี่ยน weekOfDay/weekEndMs ใน src/social.js ที่เดียว
-- ** บอสตั้งช่วงเวลาเอง (start_at/end_at): คริสุ่มตามช่วงนั้นด้วย (รุ่น 4 059b ดูแค่ week_no)
-- ============================================================

-- โอกาสคริต่อ 1 ชิ้น (ค่าเดิมของ 059a · 064 เคยเพิ่มชั่วคราวช่วงบอสยักษ์)
alter table cohort_settings add column crit3  real not null default 0.02;
alter table cohort_settings add column crit5  real not null default 0.005;
alter table cohort_settings add column crit10 real not null default 0.001;

-- ตัวคูณดาเมจของชิ้นนี้ (1 = ปกติ · 3/5/10 = คริ) สุ่มตอนส่งเมื่อมีบอสในสัปดาห์นั้น
alter table submissions add column crit integer not null default 1 check (crit in (1,3,5,10));

-- จำผลสุ่มต่อ (คนส่ง + ลิงก์): ลบแล้วส่งลิงก์เดิมซ้ำได้ผลเดิม ไม่ได้สุ่มใหม่ (059b)
create table if not exists crit_rolls (
  profile_id text not null,
  url_key    text not null,
  crit       integer not null,
  primary key (profile_id, url_key)
);

-- ---------- ดวล ----------
create table if not exists duels (
  id          integer primary key autoincrement,
  challenger  text not null references profiles(id) on delete cascade,
  opponent    text not null references profiles(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending','active','declined','done','expired')),
  start_day   integer,
  end_day     integer,
  winner      text references profiles(id) on delete set null,
  prize_hat   integer,
  created_at  integer not null,
  check (challenger <> opponent)
);
create index if not exists duels_people_idx on duels (challenger, opponent);
create index if not exists duels_open_idx on duels (status) where status in ('pending','active');

-- ---------- บอส ----------
create table if not exists bosses (
  id         integer primary key autoincrement,
  week_no    integer not null check (week_no between 1 and 13),
  house_id   integer references houses(id),           -- null = บอสทั้งรุ่น
  name       text not null check (length(name) between 1 and 40),
  emoji      text not null default '👹',
  hp         integer not null check (hp > 0 and hp <= 100000),
  reward     text check (reward is null or length(reward) <= 200),
  skin       text,
  start_at   integer,                                  -- ตั้ง = นับเฉพาะงานตั้งแต่ start_at ถึง end_at (ว่าง = สิ้นสัปดาห์)
  end_at     integer,
  created_at integer not null,
  check (end_at is null or start_at is null or end_at > start_at)
);

-- ---------- GUILD WAR ----------
create table if not exists guild_war_settings (
  id        integer primary key check (id = 1),
  sub_from  integer,                                   -- ว่าง = ยังไม่เปิดศึก
  sub_to    integer,
  max_per   integer not null default 3 check (max_per between 1 and 10),
  cap       integer not null default 1000 check (cap > 0),
  platforms text not null default '["Facebook","Threads","TikTok"]',
  check (sub_to is null or sub_from is null or sub_to > sub_from)
);
insert or ignore into guild_war_settings (id) values (1);

create table if not exists guild_war (
  sub_id      integer primary key references submissions(id) on delete cascade,
  profile_id  text not null references profiles(id) on delete cascade,
  created_at  integer not null,
  likes       integer not null default 0 check (likes >= 0),
  comments    integer not null default 0 check (comments >= 0),
  shares      integer not null default 0 check (shares >= 0),
  score_at    integer,
  verified    integer not null default 0 check (verified in (0,1)),   -- ยอดปัจจุบันมาจากโค้ช = ✔
  claim_pts   integer,                                 -- แต้มจากยอดที่เจ้าของกรอกครั้งล่าสุด (ใช้ตรวจรอบสุดท้าย)
  claim_at    integer,
  dq          integer not null default 0 check (dq in (0,1))
);
create index if not exists guild_war_profile on guild_war (profile_id);
