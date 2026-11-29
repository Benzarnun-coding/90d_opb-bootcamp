-- ============================================================
-- 0005 · ด่านหน้า login (justice รอบ 2)
--   auth_allowlist  = อีเมลที่ขอ OTP / สร้างบัญชีได้ (รายชื่อนักเรียน+โค้ชรุ่น 5 · ตัวเล็กทั้งหมด)
--                     ปิดการเช็กได้ด้วย env AUTH_ALLOWLIST=off
--   auth_otp_sends  = จำกัดขอ OTP 3 ครั้ง / 10 นาที / อีเมล (กันยิงอีเมลใส่คนอื่นรัว ๆ)
-- ============================================================
create table if not exists auth_allowlist (
  email    text primary key check (email = lower(email) and email like '%_@_%'),
  added_at integer not null
);
create table if not exists auth_otp_sends (
  email   text not null,
  sent_at integer not null
);
create index if not exists auth_otp_sends_idx on auth_otp_sends (email, sent_at);
