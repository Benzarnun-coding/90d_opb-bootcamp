-- 079: FINAL — ส่งงานต่อได้หลังวันที่ 90 ถึง 31 ธ.ค. + ใบประกาศออกเมื่อหัวหน้าโค้ชอนุมัติ (Benz 16 พ.ย.)
--   ใบประกาศ = ครบ 4 ข้อภายใน 5 ธ.ค.: คอนเทนต์ 90 ชิ้น + มังกรร่างสุดท้าย (boss id 10) ล้ม + สอบ FINAL ≥ 85/100 + การบ้านครบ 29 ข้อ
--   ข้อ 1–2 เว็บเช็กเอง · ข้อ 3–4 อยู่ใน Google Form → หัวหน้าโค้ชวางรายชื่ออีเมลคนที่ผ่านในหน้า admin (cert_set_emails)
--   หน้าเว็บโชว์ใบประกาศเฉพาะคนที่อยู่ใน cert_ok (เดิมโชว์ทุกคนหลังวันที่ 90)
-- ย้อนกลับ: drop function public.final_me(), public.cert_me(), public.cert_set(uuid,boolean), public.cert_set_emails(text[]), public.cert_list();
--           drop table public.cert_ok;  (ส่วนส่งงานหลังวันที่ 90: รัน 008 ซ้ำ)

-- 1) ส่งงานได้ถึง 31 ธ.ค. 2026 (เวลาไทย) — แก้เฉพาะบรรทัดที่ปิดรับหลังวันที่ 90 ในฟังก์ชันตัวจริงที่รันอยู่
do $do$
declare d text := pg_get_functiondef('public.on_submission_insert()'::regprocedure); d2 text;
begin
  d2 := replace(d, 'if new.day_index > c.total_days then', 'if now() >= ''2027-01-01 00:00:00+07''::timestamptz then');
  d2 := replace(d2, 'raise exception ''จบหลักสูตรแล้ว (ครบ % วัน)'', c.total_days;', 'raise exception ''ปิดรับงานแล้ว (รับถึง 31 ธ.ค. 2026)'';');
  if d2 = d or position('2027-01-01' in d2) = 0 then raise exception 'ไม่พบบรรทัดที่ต้องแก้ใน on_submission_insert — หยุดไว้ก่อน'; end if;
  execute d2;
end $do$;

-- 2) รายชื่อคนที่ได้ใบประกาศ
create table if not exists public.cert_ok (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  approved_at timestamptz not null default now()
);
alter table public.cert_ok enable row level security;
revoke all on public.cert_ok from anon, authenticated;

-- ฉันได้ใบประกาศหรือยัง
create or replace function public.cert_me() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cert_ok where profile_id = auth.uid())
$$;
revoke execute on function public.cert_me() from public, anon;
grant execute on function public.cert_me() to authenticated;

-- การ์ด FINAL: อีเมล + ชื่อ-นามสกุลตามที่สมัคร (ไว้เติมฟอร์มให้อัตโนมัติ ให้ตรงกับฐานข้อมูล) + ได้ใบประกาศหรือยัง
create or replace function public.final_me() returns jsonb
language sql stable security definer set search_path = public, auth as $$
  with r as (select r.email, r.full_name from public.roster r, auth.users u
             where u.id = auth.uid() and (r.claimed_by = u.id or lower(r.email) = lower(u.email))
             order by (r.claimed_by = u.id) desc limit 1)
  select jsonb_build_object('email', coalesce((select email from r), u.email),   -- อีเมลที่สมัครเรียน (roster) ก่อน ไม่มีค่อยใช้อีเมลล็อกอิน
           'full_name', (select full_name from r),
           'cert', exists (select 1 from public.cert_ok c where c.profile_id = u.id))
  from auth.users u where u.id = auth.uid()
$$;
revoke execute on function public.final_me() from public, anon;
grant execute on function public.final_me() to authenticated;

-- หัวหน้าโค้ช: อนุมัติ/ถอน ทีละคน
create or replace function public.cert_set(p_profile uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  if p_ok then insert into public.cert_ok (profile_id) values (p_profile) on conflict do nothing;
  else delete from public.cert_ok where profile_id = p_profile; end if;
end $fn$;
revoke execute on function public.cert_set(uuid, boolean) from public, anon;
grant execute on function public.cert_set(uuid, boolean) to authenticated;

-- หัวหน้าโค้ช: อนุมัติจากรายชื่ออีเมล (คนที่สอบผ่าน + ส่งการบ้านครบ จาก Google Sheet) → {ok, missing}
--   หน้า admin กรองคนที่ยังไม่ครบ 90 ชิ้น / มังกรยังไม่ล้ม ออกก่อนส่งมา
create or replace function public.cert_set_emails(p_emails text[]) returns jsonb
language plpgsql security definer set search_path = public, auth as $fn$
declare n int;
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  insert into public.cert_ok (profile_id)
    select p.id from public.profiles p join auth.users u on u.id = p.id
    where lower(u.email) = any (select lower(trim(e)) from unnest(p_emails) e)
       or exists (select 1 from public.roster r where r.claimed_by = p.id
                  and lower(r.email) = any (select lower(trim(e)) from unnest(p_emails) e))
  on conflict do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n, 'missing',
    coalesce((select jsonb_agg(e) from unnest(p_emails) e
              where not exists (select 1 from auth.users u where lower(u.email) = lower(trim(e)))
                and not exists (select 1 from public.roster r where r.claimed_by is not null and lower(r.email) = lower(trim(e)))), '[]'::jsonb));
end $fn$;
revoke execute on function public.cert_set_emails(text[]) from public, anon;
grant execute on function public.cert_set_emails(text[]) to authenticated;

-- หัวหน้าโค้ช: รายชื่อนักเรียน + อีเมล + ได้ใบประกาศหรือยัง (จำนวนชิ้นหน้า admin ดึงจาก v_leaderboard)
create or replace function public.cert_list()
returns table (id uuid, name text, email text, cert boolean, approved_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $fn$
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  return query
    select p.id, p.name,
           coalesce((select r.email from public.roster r where r.claimed_by = p.id limit 1), u.email)::text,
           (c.profile_id is not null), c.approved_at
    from public.profiles p join auth.users u on u.id = p.id
    left join public.cert_ok c on c.profile_id = p.id
    where p.role = 'student' order by p.name;
end $fn$;
revoke execute on function public.cert_list() from public, anon;
grant execute on function public.cert_list() to authenticated;
notify pgrst, 'reload schema';

-- ตรวจ
select position('2027-01-01' in pg_get_functiondef('public.on_submission_insert()'::regprocedure)) > 0 as late_submit_ok,   -- ต้อง true
       has_function_privilege('anon', 'public.cert_set(uuid,boolean)', 'execute') as anon_can_set,                         -- ต้อง false
       has_function_privilege('anon', 'public.cert_list()', 'execute') as anon_can_list,                                   -- ต้อง false
       (select count(*) from public.cert_ok) as certs;
