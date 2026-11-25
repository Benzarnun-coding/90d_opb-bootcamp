-- 084: 🏆 WINNER BOARD — กระดานเขียวโชว์ชื่อคนที่สอบ FINAL ผ่าน (Benz 25 พ.ย.)
--   ขึ้นชื่อคนที่สอบผ่าน ≥ 85 + วงเล็บว่ายังขาดอะไร (ยังส่งการบ้านไม่ครบ / ยังไม่ครบ 90 ชิ้น) · คนสอบไม่ผ่านไม่ขึ้นชื่อ
--   คะแนนสอบ + การบ้านอยู่ใน Google Form → หัวหน้าโค้ชวางอีเมลคนสอบผ่านในหน้า admin (exam_pass_set_emails) แล้วติ๊ก "การบ้านครบ" ทีละคน
--   คนที่ได้ใบประกาศแล้ว (cert_ok) ขึ้นกระดานเอง และนับว่าการบ้านครบ · จำนวนชิ้นหน้าเว็บอ่านจากกระดานคะแนนที่โหลดอยู่แล้ว (ไม่คิดซ้ำที่นี่)
--   หน้าเว็บต้องขึ้นคู่กัน: app.js winHTML / admin.js (cache v37) · ยังไม่รันไฟล์นี้ = หน้าเว็บซ่อนกระดานเอง ไม่พัง
-- ย้อนกลับ: drop function public.winner_board(), public.exam_pass_set(uuid,boolean,boolean), public.exam_pass_set_emails(text[]);
--           drop table public.exam_pass;

create table if not exists public.exam_pass (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  hw_ok      boolean not null default false,
  passed_at  timestamptz not null default now()
);
alter table public.exam_pass enable row level security;
revoke all on public.exam_pass from anon, authenticated;

-- กระดาน: เฉพาะคนที่สอบผ่าน (หรือได้ใบประกาศแล้ว) · คนล็อกอินเห็นได้ทุกคน
create or replace function public.winner_board()
returns table (id uuid, name text, house_id int, hw_ok boolean, cert boolean, passed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.name::text, p.house_id::int,
         (coalesce(e.hw_ok, false) or c.profile_id is not null),
         (c.profile_id is not null),
         coalesce(e.passed_at, c.approved_at)
  from public.profiles p
  left join public.exam_pass e on e.profile_id = p.id
  left join public.cert_ok c on c.profile_id = p.id
  where p.role = 'student' and (e.profile_id is not null or c.profile_id is not null)
  order by coalesce(e.passed_at, c.approved_at), p.name
$$;
revoke execute on function public.winner_board() from public, anon;
grant execute on function public.winner_board() to authenticated;

-- หัวหน้าโค้ช: ขึ้น/ถอนกระดานทีละคน + ติ๊กการบ้านครบ (p_hw = null คือคงค่าเดิม)
create or replace function public.exam_pass_set(p_profile uuid, p_pass boolean, p_hw boolean default null) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  if p_pass then
    insert into public.exam_pass as t (profile_id, hw_ok) values (p_profile, coalesce(p_hw, false))
    on conflict (profile_id) do update set hw_ok = coalesce(p_hw, t.hw_ok);
  else
    delete from public.exam_pass where profile_id = p_profile;
  end if;
end $fn$;
revoke execute on function public.exam_pass_set(uuid, boolean, boolean) from public, anon;
grant execute on function public.exam_pass_set(uuid, boolean, boolean) to authenticated;

-- หัวหน้าโค้ช: ขึ้นกระดานจากรายชื่ออีเมลคนที่สอบผ่าน (จาก Google Sheet) → {ok, missing}
create or replace function public.exam_pass_set_emails(p_emails text[]) returns jsonb
language plpgsql security definer set search_path = public, auth as $fn$
declare n int;
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  insert into public.exam_pass (profile_id)
    select p.id from public.profiles p join auth.users u on u.id = p.id
    where p.role = 'student'
      and (lower(u.email) = any (select lower(trim(e)) from unnest(p_emails) e)
       or exists (select 1 from public.roster r where r.claimed_by = p.id
                  and lower(r.email) = any (select lower(trim(e)) from unnest(p_emails) e)))
  on conflict do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n, 'missing',
    coalesce((select jsonb_agg(e) from unnest(p_emails) e
              where not exists (select 1 from auth.users u where lower(u.email) = lower(trim(e)))
                and not exists (select 1 from public.roster r where r.claimed_by is not null and lower(r.email) = lower(trim(e)))), '[]'::jsonb));
end $fn$;
revoke execute on function public.exam_pass_set_emails(text[]) from public, anon;
grant execute on function public.exam_pass_set_emails(text[]) to authenticated;
notify pgrst, 'reload schema';

-- ตรวจ
select has_function_privilege('anon', 'public.winner_board()', 'execute') as anon_can_read,                              -- ต้อง false
       has_function_privilege('authenticated', 'public.winner_board()', 'execute') as auth_can_read,                     -- ต้อง true
       has_function_privilege('anon', 'public.exam_pass_set(uuid,boolean,boolean)', 'execute') as anon_can_set,          -- ต้อง false
       has_function_privilege('anon', 'public.exam_pass_set_emails(text[])', 'execute') as anon_can_set_emails,          -- ต้อง false
       has_table_privilege('authenticated', 'public.exam_pass', 'select') as auth_can_read_table,                        -- ต้อง false
       (select count(*) from public.exam_pass) as on_board;                                                              -- 0 ตอนเริ่ม
