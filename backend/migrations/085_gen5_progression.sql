-- ============================================================
-- 085 · GEN5 PROGRESSION — ตัวละครเลื่อนขั้นจาก "เรียนจบบทเรียน + ส่งการบ้าน"
--
-- กติกา (ฐานข้อมูลบังคับเองทั้งหมด หน้าเว็บแค่แสดงผล):
--   1) เปิดบทเรียน / กดลิงก์คอนเทนต์  = 0 XP (แค่จดเวลาเปิดครั้งแรก)
--   2) จบบทเรียน                     = ต้องเปิดมาแล้วอย่างน้อย min_seconds ของบทนั้น และบทต้องปลดล็อกแล้ว (week_no <= สัปดาห์ปัจจุบัน)
--   3) "ผ่านบท" (lesson_clear)       = จบบทเรียน + มีการบ้านที่ยังไม่ถูกตีกลับ → +xp_clear ครั้งเดียวต่อคนต่อบท
--   4) โค้ชอนุมัติการบ้าน (homework_approved) → โบนัส +xp_approved ครั้งเดียวต่อคนต่อบท
--   5) โค้ชตีกลับการบ้าน → XP ของบทนั้นถูก revoke (ไม่ลบแถว) · ส่งใหม่ → แถวเดิมกลับมานับ ไม่เกิดแถวใหม่
--
-- กันนับซ้ำ: gen5_xp_events มี unique (profile_id, lesson_id, kind) → ทุกการให้ XP เป็น upsert แถวเดียว
--   กดซ้ำ / ส่งซ้ำ / เน็ตกระตุกยิง 2 ครั้ง / อนุมัติซ้ำ = ได้ XP เท่าเดิม
-- XP ก้อนนี้แยกจาก XP ส่งลิงก์คอนเทนต์ของเดิม (xpOf ใน app.js) — ส่งลิงก์ไม่ทำให้ขั้น gen5 ขึ้น
-- ขั้น (stage) อ่านจากตาราง gen5_stages ที่เดียว · progression.js ฝั่งหน้าเว็บต้องตรงกับตารางนี้ (เทสเช็กให้)
--
-- รันซ้ำได้ · ไม่แตะตารางเดิม · ไม่มี cron / net / webhook
-- ============================================================

-- ------------------------------------------------------------
-- 1. ตาราง
-- ------------------------------------------------------------
create table if not exists public.gen5_lessons (
  id            text primary key,
  week_no       int  not null,
  ord           int  not null default 1,
  title         text not null,
  content_url   text,
  min_seconds   int  not null default 300,
  needs_homework boolean not null default true,
  xp_clear      int  not null default 100,
  xp_approved   int  not null default 20,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint gen5_lesson_id_fmt  check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  constraint gen5_lesson_week    check (week_no between 1 and 13),
  constraint gen5_lesson_title   check (char_length(title) between 1 and 120),
  constraint gen5_lesson_url     check (content_url is null or content_url ~ '^https?://'),
  constraint gen5_lesson_minsec  check (min_seconds between 0 and 7200),
  constraint gen5_lesson_xp      check (xp_clear between 0 and 1000 and xp_approved between 0 and 1000)
);

create table if not exists public.gen5_lesson_progress (
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  lesson_id    text not null references public.gen5_lessons(id) on delete cascade,
  opened_at    timestamptz not null default now(),
  completed_at timestamptz,
  primary key (profile_id, lesson_id)
);

create table if not exists public.gen5_homework (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  lesson_id    text not null references public.gen5_lessons(id) on delete cascade,
  answer_url   text,
  answer_text  text,
  status       text not null default 'submitted',
  submitted_at timestamptz not null default now(),
  reviewed_by  uuid references public.profiles(id) on delete set null,
  reviewed_at  timestamptz,
  note         text,
  constraint gen5_hw_one_per_lesson unique (profile_id, lesson_id),
  constraint gen5_hw_status  check (status in ('submitted','approved','rejected')),
  constraint gen5_hw_has_answer check (coalesce(answer_url,'') <> '' or coalesce(answer_text,'') <> ''),
  constraint gen5_hw_url     check (answer_url is null or (answer_url ~ '^https?://' and char_length(answer_url) <= 500)),
  constraint gen5_hw_text    check (answer_text is null or char_length(answer_text) <= 4000),
  constraint gen5_hw_note    check (note is null or char_length(note) <= 500)
);
create index if not exists gen5_hw_pending_idx on public.gen5_homework (submitted_at) where status = 'submitted';

create table if not exists public.gen5_xp_events (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  lesson_id   text not null references public.gen5_lessons(id) on delete cascade,
  kind        text not null,
  xp          int  not null,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  constraint gen5_xp_once  unique (profile_id, lesson_id, kind),
  constraint gen5_xp_kind  check (kind in ('lesson_clear','homework_approved')),
  constraint gen5_xp_pos   check (xp >= 0)
);
create index if not exists gen5_xp_profile_idx on public.gen5_xp_events (profile_id) where revoked_at is null;

-- ขั้นของตัวละคร: แหล่งความจริงเดียว
create table if not exists public.gen5_stages (
  stage   int primary key,
  min_xp  int not null unique,
  title   text not null,
  constraint gen5_stage_pos check (stage >= 1 and min_xp >= 0)
);
insert into public.gen5_stages (stage, min_xp, title) values
  (1,    0, 'เด็กฝึก'),
  (2,  100, 'นักเรียน'),
  (3,  300, 'นักลงมือ'),
  (4,  600, 'นักปล่อย'),
  (5, 1000, 'ครีเอเตอร์'),
  (6, 1500, 'มือโปร'),
  (7, 2100, 'เจ้าสำนัก'),
  (8, 2800, 'ตำนาน')
on conflict (stage) do update set min_xp = excluded.min_xp, title = excluded.title;

-- ------------------------------------------------------------
-- 2. RLS: อ่านได้ตามสิทธิ์ · เขียนตรงไม่ได้เลย (ต้องผ่าน RPC ด้านล่าง)
-- ------------------------------------------------------------
alter table public.gen5_lessons         enable row level security;
alter table public.gen5_lesson_progress enable row level security;
alter table public.gen5_homework        enable row level security;
alter table public.gen5_xp_events       enable row level security;
alter table public.gen5_stages          enable row level security;

revoke all on public.gen5_lessons, public.gen5_lesson_progress, public.gen5_homework,
              public.gen5_xp_events, public.gen5_stages from anon, authenticated;
grant select on public.gen5_lessons, public.gen5_lesson_progress, public.gen5_homework,
                public.gen5_xp_events, public.gen5_stages to authenticated;

drop policy if exists gen5_lessons_read on public.gen5_lessons;
create policy gen5_lessons_read on public.gen5_lessons for select to authenticated
  using (active or public.is_head_coach());

drop policy if exists gen5_stages_read on public.gen5_stages;
create policy gen5_stages_read on public.gen5_stages for select to authenticated using (true);

-- ความคืบหน้า/การบ้าน: เจ้าของ · หัวหน้าโค้ช · โค้ชบ้านเดียวกัน
drop policy if exists gen5_progress_read on public.gen5_lesson_progress;
create policy gen5_progress_read on public.gen5_lesson_progress for select to authenticated
  using (profile_id = auth.uid() or public.is_head_coach()
         or (public.is_ta()
             and public.my_house() = (select p.house_id from public.profiles p where p.id = profile_id)));

drop policy if exists gen5_hw_read on public.gen5_homework;
create policy gen5_hw_read on public.gen5_homework for select to authenticated
  using (profile_id = auth.uid() or public.is_head_coach()
         or (public.is_ta()
             and public.my_house() = (select p.house_id from public.profiles p where p.id = profile_id)));

-- XP เป็นข้อมูลเกม ทุกคนเห็นได้ (ไม่มีข้อความการบ้านอยู่ในตารางนี้)
drop policy if exists gen5_xp_read on public.gen5_xp_events;
create policy gen5_xp_read on public.gen5_xp_events for select to authenticated using (true);

-- ------------------------------------------------------------
-- 3. ภายใน: ให้ / ถอน XP (ไม่เปิดให้ client เรียก)
-- ------------------------------------------------------------
-- ให้ "ผ่านบท" ถ้าครบเงื่อนไข · คืน true เมื่อ XP เพิ่งเริ่มนับ (ใหม่ หรือกลับมาจาก revoke)
create or replace function public._gen5_try_clear(p_uid uuid, p_lesson text)
returns boolean language plpgsql security definer set search_path = public as $fn$
declare
  l public.gen5_lessons%rowtype;
  done boolean; hw_ok boolean; n int;
begin
  select * into l from public.gen5_lessons where id = p_lesson;
  if not found then return false; end if;

  select (completed_at is not null) into done
    from public.gen5_lesson_progress where profile_id = p_uid and lesson_id = p_lesson;
  if not coalesce(done, false) then return false; end if;

  if l.needs_homework then
    select exists (select 1 from public.gen5_homework
                   where profile_id = p_uid and lesson_id = p_lesson and status in ('submitted','approved'))
      into hw_ok;
    if not hw_ok then return false; end if;
  end if;

  insert into public.gen5_xp_events (profile_id, lesson_id, kind, xp)
  values (p_uid, p_lesson, 'lesson_clear', l.xp_clear)
  on conflict (profile_id, lesson_id, kind) do update
     set revoked_at = null
     where public.gen5_xp_events.revoked_at is not null;   -- แถวที่นับอยู่แล้ว = ไม่แตะ (xp เดิมคงที่)
  get diagnostics n = row_count;
  return n > 0;
end $fn$;

revoke execute on function public._gen5_try_clear(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 4. RPC ของนักเรียน
-- ------------------------------------------------------------
-- เปิดบทเรียน (กดลิงก์คอนเทนต์) → 0 XP · จดเวลาเปิดครั้งแรกเท่านั้น (เปิดซ้ำไม่รีเซ็ตเวลา)
create or replace function public.gen5_open_lesson(p_lesson text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); l public.gen5_lessons%rowtype; t timestamptz;
begin
  if uid is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  select * into l from public.gen5_lessons where id = p_lesson and active;
  if not found then raise exception 'ไม่พบบทเรียนนี้'; end if;
  if l.week_no > public.current_week() then raise exception 'บทนี้ยังไม่ปลดล็อก (สัปดาห์ %)', l.week_no; end if;

  insert into public.gen5_lesson_progress (profile_id, lesson_id) values (uid, p_lesson)
  on conflict (profile_id, lesson_id) do nothing;
  select opened_at into t from public.gen5_lesson_progress where profile_id = uid and lesson_id = p_lesson;
  return jsonb_build_object('ok', true, 'opened_at', t, 'min_seconds', l.min_seconds, 'xp', 0);
end $fn$;

-- จบบทเรียน → ต้องเปิดมาแล้ว >= min_seconds · ถ้ามีการบ้านแล้วจะ "ผ่านบท" ทันที
create or replace function public.gen5_complete_lesson(p_lesson text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); l public.gen5_lessons%rowtype; pr public.gen5_lesson_progress%rowtype;
        wait_s int; cleared boolean;
begin
  if uid is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  select * into l from public.gen5_lessons where id = p_lesson and active;
  if not found then raise exception 'ไม่พบบทเรียนนี้'; end if;
  if l.week_no > public.current_week() then raise exception 'บทนี้ยังไม่ปลดล็อก (สัปดาห์ %)', l.week_no; end if;

  select * into pr from public.gen5_lesson_progress where profile_id = uid and lesson_id = p_lesson for update;
  if not found then raise exception 'ต้องเปิดบทเรียนก่อน'; end if;

  if pr.completed_at is null then
    wait_s := l.min_seconds - floor(extract(epoch from (now() - pr.opened_at)))::int;
    if wait_s > 0 then
      return jsonb_build_object('ok', false, 'reason', 'too_soon', 'wait_seconds', wait_s);
    end if;
    update public.gen5_lesson_progress set completed_at = now()
     where profile_id = uid and lesson_id = p_lesson;
  end if;

  cleared := public._gen5_try_clear(uid, p_lesson);
  return jsonb_build_object('ok', true, 'cleared_now', cleared,
                            'needs_homework', l.needs_homework and not exists (
                              select 1 from public.gen5_homework
                               where profile_id = uid and lesson_id = p_lesson and status in ('submitted','approved')));
end $fn$;

-- ส่งการบ้าน (ส่งก่อนหรือหลังจบบทก็ได้) · 1 คน 1 บท 1 แถว · ส่งซ้ำ = แก้คำตอบเดิม
-- การบ้านที่อนุมัติแล้วแก้ไม่ได้ · ที่ถูกตีกลับ ส่งใหม่ได้ → กลับเป็น submitted
create or replace function public.gen5_submit_homework(p_lesson text, p_url text default null, p_text text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); l public.gen5_lessons%rowtype; st text; u text; tx text; cleared boolean;
begin
  if uid is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  select * into l from public.gen5_lessons where id = p_lesson and active;
  if not found then raise exception 'ไม่พบบทเรียนนี้'; end if;
  if not l.needs_homework then raise exception 'บทนี้ไม่มีการบ้าน'; end if;
  if l.week_no > public.current_week() then raise exception 'บทนี้ยังไม่ปลดล็อก (สัปดาห์ %)', l.week_no; end if;

  u  := nullif(trim(coalesce(p_url, '')), '');
  tx := nullif(trim(coalesce(p_text, '')), '');
  if u is null and tx is null then raise exception 'ใส่ลิงก์หรือคำตอบการบ้านก่อน'; end if;

  select status into st from public.gen5_homework where profile_id = uid and lesson_id = p_lesson for update;
  if st = 'approved' then raise exception 'การบ้านบทนี้โค้ชอนุมัติแล้ว แก้ไม่ได้'; end if;

  insert into public.gen5_homework (profile_id, lesson_id, answer_url, answer_text)
  values (uid, p_lesson, u, tx)
  on conflict (profile_id, lesson_id) do update
     set answer_url = excluded.answer_url, answer_text = excluded.answer_text,
         status = 'submitted', submitted_at = now(), reviewed_by = null, reviewed_at = null, note = null
     where public.gen5_homework.status <> 'approved';

  cleared := public._gen5_try_clear(uid, p_lesson);
  return jsonb_build_object('ok', true, 'cleared_now', cleared,
                            'lesson_done', exists (select 1 from public.gen5_lesson_progress
                                                   where profile_id = uid and lesson_id = p_lesson and completed_at is not null));
end $fn$;

-- ------------------------------------------------------------
-- 5. RPC ของโค้ช: ตรวจการบ้าน
-- ------------------------------------------------------------
create or replace function public.gen5_review_homework(p_id bigint, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); h public.gen5_homework%rowtype; l public.gen5_lessons%rowtype; stu_house smallint;
begin
  if uid is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  if p_status not in ('approved','rejected') then raise exception 'สถานะต้องเป็น approved หรือ rejected'; end if;

  select * into h from public.gen5_homework where id = p_id for update;
  if not found then raise exception 'ไม่พบการบ้านนี้'; end if;
  select house_id into stu_house from public.profiles where id = h.profile_id;

  if not (public.is_head_coach()
          or (public.is_ta() and public.my_house() = stu_house)) then
    raise exception 'เฉพาะโค้ชบ้านนี้หรือหัวหน้าโค้ช';
  end if;
  if h.profile_id = uid then raise exception 'ตรวจการบ้านตัวเองไม่ได้'; end if;

  update public.gen5_homework
     set status = p_status, reviewed_by = uid, reviewed_at = now(), note = nullif(trim(coalesce(p_note,'')), '')
   where id = p_id;

  select * into l from public.gen5_lessons where id = h.lesson_id;

  if p_status = 'rejected' then
    update public.gen5_xp_events set revoked_at = now()
     where profile_id = h.profile_id and lesson_id = h.lesson_id and revoked_at is null;
  else
    perform public._gen5_try_clear(h.profile_id, h.lesson_id);
    insert into public.gen5_xp_events (profile_id, lesson_id, kind, xp)
    values (h.profile_id, h.lesson_id, 'homework_approved', l.xp_approved)
    on conflict (profile_id, lesson_id, kind) do update
       set revoked_at = null where public.gen5_xp_events.revoked_at is not null;
  end if;

  return jsonb_build_object('ok', true, 'status', p_status);
end $fn$;

-- ------------------------------------------------------------
-- 6. สรุปต่อคน: XP · จำนวนบทที่ผ่าน · ขั้น · XP ถึงขั้นถัดไป
-- ------------------------------------------------------------
create or replace function public.gen5_stage_of(p_xp int)
returns int language sql stable set search_path = public as $fn$
  select coalesce(max(stage), 1) from public.gen5_stages where min_xp <= greatest(coalesce(p_xp, 0), 0);
$fn$;

create or replace view public.gen5_progress as
with x as (
  select profile_id,
         sum(xp)::int as xp,
         count(*) filter (where kind = 'lesson_clear')::int as lessons_cleared
    from public.gen5_xp_events
   where revoked_at is null
   group by profile_id
)
select p.id as profile_id,
       coalesce(x.xp, 0) as xp,
       coalesce(x.lessons_cleared, 0) as lessons_cleared,
       public.gen5_stage_of(coalesce(x.xp, 0)) as stage,
       (select s.title from public.gen5_stages s where s.stage = public.gen5_stage_of(coalesce(x.xp, 0))) as stage_title,
       (select min(s.min_xp) from public.gen5_stages s where s.min_xp > coalesce(x.xp, 0)) as next_stage_xp
  from public.profiles p
  left join x on x.profile_id = p.id;

revoke all on public.gen5_progress from anon;
grant select on public.gen5_progress to authenticated;

-- ------------------------------------------------------------
-- 7. สิทธิ์เรียก RPC
-- ------------------------------------------------------------
revoke execute on function public.gen5_open_lesson(text) from public, anon;
revoke execute on function public.gen5_complete_lesson(text) from public, anon;
revoke execute on function public.gen5_submit_homework(text, text, text) from public, anon;
revoke execute on function public.gen5_review_homework(bigint, text, text) from public, anon;
grant execute on function public.gen5_open_lesson(text) to authenticated;
grant execute on function public.gen5_complete_lesson(text) to authenticated;
grant execute on function public.gen5_submit_homework(text, text, text) to authenticated;
grant execute on function public.gen5_review_homework(bigint, text, text) to authenticated;
grant execute on function public.gen5_stage_of(int) to authenticated;
