-- ============================================================
-- 0002 · ตารางหลักของเกม (แทน 001/003/004/022 บน Supabase)
-- เวลาเก็บเป็น epoch ms (integer) · JSON เก็บเป็น text
-- รอบนี้พอร์ตเฉพาะตัวหลัก: รุ่น บ้าน โปรไฟล์ งานที่ส่ง เป้า เชียร์
-- ดวล / บอส / guild war / wrapped พอร์ตรอบถัดไป
-- ============================================================
create table if not exists cohort_settings (
  id           integer primary key check (id = 1),
  name         text not null default 'OPB รุ่น 5',
  start_date   text,                                   -- YYYY-MM-DD เวลาไทย · ว่าง = ยังไม่เปิดรุ่น
  cutoff_hour  integer not null default 4,
  total_days   integer not null default 84,
  max_per_day  integer
);
insert or ignore into cohort_settings (id) values (1);

create table if not exists houses (
  id    integer primary key,
  name  text not null,
  color text not null default '#888888'
);

create table if not exists profiles (
  id         text primary key,                         -- = user.id ของ Better Auth
  name       text not null check (length(name) between 1 and 10),
  handle     text not null check (handle glob '@[A-Za-z0-9._-]*' and length(handle) between 3 and 31),
  color      text not null default '#ff4d6d',
  role       text not null default 'student' check (role in ('student','coach')),
  house_id   integer references houses(id),
  avatar     text not null default '{}',
  created_at integer not null
);
create unique index if not exists profiles_name_key   on profiles (upper(name));
create unique index if not exists profiles_handle_key on profiles (lower(handle));
create index if not exists profiles_house_idx on profiles (house_id);

create table if not exists submissions (
  id          integer primary key autoincrement,
  profile_id  text not null references profiles(id) on delete cascade,
  url         text not null,
  url_key     text not null unique,                    -- กันส่งลิงก์ซ้ำทั้งรุ่น
  platform    text not null,
  day_index   integer not null,
  week_no     integer not null,
  status      text not null default 'approved' check (status in ('pending','approved','rejected')),
  created_at  integer not null
);
create index if not exists submissions_profile_idx on submissions (profile_id, day_index);

create table if not exists pledges (
  profile_id text not null references profiles(id) on delete cascade,
  week_no    integer not null,
  target     integer not null check (target between 1 and 50),
  primary key (profile_id, week_no)
);

create table if not exists cheers (
  from_id    text not null references profiles(id) on delete cascade,
  to_id      text not null references profiles(id) on delete cascade,
  day_index  integer not null,
  emoji      text not null,
  created_at integer not null,
  primary key (from_id, to_id, day_index),
  check (from_id <> to_id)
);
