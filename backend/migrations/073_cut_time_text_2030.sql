-- 073: แก้ข้อความ Discord ที่ยังเขียนเวลาตัดรอบเดิม "พุธ 19:30" ทั้งที่ย้ายเป็น 20:30 แล้ว (045 ย้ายแค่เวลา ไม่ได้แก้ข้อความ)
--   · send_week_start()      "ส่งงานสัปดาห์นี้ให้ทันก่อนไลฟ์ พุธ 19:30" และ "เจอกันสัปดาห์หน้า พุธ 19:30"  → 20:30
--   · weekly_awards_text(int) "(ยอด ณ 19:15 · ปิดรับงาน 19:30)" และ "เจอกันในไลฟ์ 19:30"               → 20:15 / 20:30
-- แก้ด้วยการแทนที่ข้อความใน pg_get_functiondef (แบบเดียวกับ 061c) · รันซ้ำได้ ไม่มีผลถ้าแก้ไปแล้ว · ไม่แตะลอจิกเกม
-- ย้อนกลับ: รันไฟล์ 028 / 035 ช่วงฟังก์ชันนั้นซ้ำ
do $do$
declare src text; fn text;
begin
  foreach fn in array array['public.send_week_start()', 'public.weekly_awards_text(integer)'] loop
    src := pg_get_functiondef(fn::regprocedure);
    src := replace(src, 'ยอด ณ 19:15 · ปิดรับงาน 19:30', 'ยอด ณ 20:15 · ปิดรับงาน 20:30');
    src := replace(src, 'ไลฟ์ 19:30', 'ไลฟ์ 20:30');
    src := replace(src, 'พุธ 19:30', 'พุธ 20:30');
    execute src;
  end loop;
end $do$;

-- ตรวจ: ต้องไม่เหลือ 19:30 / 19:15 ในฟังก์ชันที่ส่งข้อความ (คาดว่า 0 แถว)
select p.proname, position('19:30' in pg_get_functiondef(p.oid)) > 0 as still_1930, position('19:15' in pg_get_functiondef(p.oid)) > 0 as still_1915
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('send_week_start', 'weekly_awards_text', 'digest_text', 'send_weekly_awards', 'send_daily_digest')
order by 1;
