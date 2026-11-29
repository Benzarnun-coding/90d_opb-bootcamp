-- ============================================================
-- 0003 · GEN5 PROGRESSION — ตัวละครเลื่อนขั้นจาก "จบบทเรียน + ส่งการบ้าน"
-- กติกาอยู่ใน src/gen5.js (D1 ไม่มี stored procedure) · ตารางนี้บังคับรูปแบบข้อมูล + กันนับซ้ำ
--   เปิดบท / กดลิงก์คอนเทนต์ = 0 XP
--   จบบท = เปิดมาแล้ว >= min_seconds (ขั้นต่ำ 60 วิ) และบทปลดล็อกตามสัปดาห์ของรุ่น 5
--   ผ่านบท (lesson_clear) = จบบท + การบ้านที่นับได้ (ดู gen5_settings.hw_counts_when) และไม่ถูกตีกลับ
--   โบนัสอนุมัติ (homework_approved) = โค้ชอนุมัติ + ผ่านบทแล้ว
--   บทไม่มีการบ้าน = 0 XP เสมอ (constraint)
-- กันนับซ้ำ: unique (profile_id, lesson_id, kind) · ถอน = revoked_at ไม่ลบแถว · คืน = แถวเดิม xp เดิม
-- ============================================================
create table if not exists gen5_settings (
  id              integer primary key check (id = 1),
  start_date      text,                                -- YYYY-MM-DD เวลาไทย · ว่าง = ทุกบทล็อก
  hw_counts_when  text not null default 'submitted' check (hw_counts_when in ('submitted','approved'))
                                                       -- submitted = ส่งแล้วนับเลย (DIABLO 01:41) · approved = รอโค้ช
);
insert or ignore into gen5_settings (id) values (1);

create table if not exists gen5_lessons (
  id             text primary key check (length(id) between 2 and 40 and id not glob '*[^a-z0-9-]*'),
  week_no        integer not null check (week_no between 1 and 13),
  ord            integer not null default 1,
  title          text not null check (length(title) between 1 and 120),
  content_url    text check (content_url is null or content_url glob 'http://*' or content_url glob 'https://*'),
  min_seconds    integer not null default 300 check (min_seconds between 60 and 7200),
  needs_homework integer not null default 1 check (needs_homework in (0,1)),
  xp_clear       integer not null default 100 check (xp_clear between 0 and 1000),
  xp_approved    integer not null default 20  check (xp_approved between 0 and 1000),
  active         integer not null default 1 check (active in (0,1)),
  check (needs_homework = 1 or (xp_clear = 0 and xp_approved = 0))
);

create table if not exists gen5_lesson_progress (
  profile_id   text not null references profiles(id) on delete cascade,
  lesson_id    text not null references gen5_lessons(id) on delete cascade,
  opened_at    integer not null,
  completed_at integer,
  primary key (profile_id, lesson_id)
);

create table if not exists gen5_homework (
  id           integer primary key autoincrement,
  profile_id   text not null references profiles(id) on delete cascade,
  lesson_id    text not null references gen5_lessons(id) on delete cascade,
  answer_url   text check (answer_url is null or ((answer_url glob 'http://*' or answer_url glob 'https://*') and length(answer_url) <= 500)),
  answer_text  text check (answer_text is null or length(answer_text) <= 4000),
  status       text not null default 'submitted' check (status in ('submitted','approved','rejected')),
  submitted_at integer not null,
  reviewed_by  text references profiles(id) on delete set null,
  reviewed_at  integer,
  note         text check (note is null or length(note) <= 500),
  unique (profile_id, lesson_id),
  check (coalesce(answer_url,'') <> '' or coalesce(answer_text,'') <> '')
);
create index if not exists gen5_hw_pending_idx on gen5_homework (status, submitted_at);

create table if not exists gen5_xp_events (
  id          integer primary key autoincrement,
  profile_id  text not null references profiles(id) on delete cascade,
  lesson_id   text not null references gen5_lessons(id) on delete cascade,
  kind        text not null check (kind in ('lesson_clear','homework_approved')),
  xp          integer not null check (xp >= 0),
  created_at  integer not null,
  revoked_at  integer,
  unique (profile_id, lesson_id, kind)
);
create index if not exists gen5_xp_profile_idx on gen5_xp_events (profile_id, revoked_at);

-- ขั้นตัวละคร: แหล่งความจริงเดียว · progression.js ต้องตรงกัน (เทสเช็ก)
create table if not exists gen5_stages (
  stage  integer primary key check (stage >= 1),
  min_xp integer not null unique check (min_xp >= 0),
  title  text not null
);
insert into gen5_stages (stage, min_xp, title) values
  (1,    0, 'เด็กฝึก'),
  (2,  100, 'นักเรียน'),
  (3,  300, 'นักลงมือ'),
  (4,  600, 'นักปล่อย'),
  (5, 1000, 'ครีเอเตอร์'),
  (6, 1500, 'มือโปร'),
  (7, 2100, 'เจ้าสำนัก'),
  (8, 2800, 'ตำนาน')
on conflict (stage) do update set min_xp = excluded.min_xp, title = excluded.title;
