-- 082: Wrapped — สไลด์วิดีโอจากเบ๊น (ต่อจากจดหมาย) · เบ๊น 17 พ.ย.
--   หัวหน้าโค้ชวางลิงก์ YouTube ในหน้า admin (แผง 🎁 Wrapped) → เก็บเฉพาะรหัสวิดีโอ 11 ตัว
--   นักเรียนอ่านรหัสได้ก็ต่อเมื่อ Wrapped เปิดแล้ว (cohort.wrapped_open) · หัวหน้าโค้ชอ่านได้เสมอ (ไว้พรีวิว)
--   เก็บแยกตาราง ไม่ใส่ใน cohort เพราะ cohort อ่านได้โดยไม่ต้องล็อกอิน (คลิปต้องเป็นความลับจนถึงวันเปิด)
--   ไม่มีคลิป (ค่าว่าง) = ไม่มีสไลด์วิดีโอ Wrapped จบที่จดหมายกับรูปหมู่ตามเดิม
-- ย้อนกลับ: drop function public.wrapped_video(), public.wrapped_set_video(text); drop table public.wrapped_cfg;

create table if not exists public.wrapped_cfg (
  id         int primary key default 1 check (id = 1),
  video_id   text,
  updated_at timestamptz
);
insert into public.wrapped_cfg (id) values (1) on conflict do nothing;
alter table public.wrapped_cfg enable row level security;          -- ไม่มี policy = อ่าน/เขียนตรงไม่ได้ ต้องผ่าน RPC
revoke all on public.wrapped_cfg from anon, authenticated;

-- หัวหน้าโค้ช: ตั้ง/ล้างรหัสวิดีโอ (ส่งค่าว่าง = เอาคลิปออก)
create or replace function public.wrapped_set_video(p_id text) returns text
language plpgsql security definer set search_path = public as $fn$
declare v text := nullif(trim(coalesce(p_id, '')), '');
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  if v is not null and v !~ '^[A-Za-z0-9_-]{11}$' then raise exception 'รหัสวิดีโอ YouTube ไม่ถูกต้อง'; end if;
  update public.wrapped_cfg set video_id = v, updated_at = now() where id = 1;
  return v;
end $fn$;

-- อ่านรหัสวิดีโอ: ได้เมื่อ Wrapped เปิดแล้ว หรือเป็นหัวหน้าโค้ช · นอกนั้นได้ค่าว่าง
create or replace function public.wrapped_video() returns text
language sql stable security definer set search_path = public as $$
  select case when coalesce((select wrapped_open from public.cohort where id = 1), false) or coalesce(public.is_head_coach(), false)
              then (select video_id from public.wrapped_cfg where id = 1) end
$$;

revoke execute on function public.wrapped_set_video(text), public.wrapped_video() from public, anon;
grant execute on function public.wrapped_set_video(text), public.wrapped_video() to authenticated;
notify pgrst, 'reload schema';

-- ตรวจ
select (select count(*) from public.wrapped_cfg) as cfg_rows,                                               -- ต้อง 1
       public.wrapped_video() is null as hidden_when_not_logged_in,                                        -- ต้อง true
       has_function_privilege('anon', 'public.wrapped_set_video(text)', 'execute') as anon_can_set,        -- ต้อง false
       has_function_privilege('anon', 'public.wrapped_video()', 'execute') as anon_can_read;               -- ต้อง false
