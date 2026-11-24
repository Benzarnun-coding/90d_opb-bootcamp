-- 081: GUILD WAR เลื่อนเวลาเปิดศึกเป็น พุธ 18 พ.ย. 21:00 (เดิม 18:30) — Benz 17 พ.ย. · เวลาปิดคงเดิม พุธ 25 พ.ย. 18:30
--   มีผล: ปุ่มส่งประกวดเปิด 21:00 · นับเฉพาะงานที่ส่งเข้าแอปตั้งแต่ 21:00 · บอท Discord เริ่มทำงานหลัง 21:00
--   (การ์ดในหน้าเว็บโผล่ 21:00 เหมือนกัน — แก้ใน app.js WAR.from)
-- ย้อนกลับ: รันบล็อก guild_war_cfg ใน 078 ซ้ำ

create or replace function public.guild_war_cfg()
returns table (sub_from timestamptz, sub_to timestamptz, max_per int, cap int, platforms text[])
language sql stable as $$
  select '2026-11-18 21:00:00+07'::timestamptz, '2026-11-25 18:30:00+07'::timestamptz, 3, 1000, array['Facebook','Threads','TikTok']
$$;
grant execute on function public.guild_war_cfg() to anon, authenticated;
notify pgrst, 'reload schema';

-- ตรวจ
select to_char((select sub_from from public.guild_war_cfg()) at time zone 'Asia/Bangkok', 'DD Mon HH24:MI') as opens_th,    -- ต้อง 18 Nov 21:00
       to_char((select sub_to from public.guild_war_cfg()) at time zone 'Asia/Bangkok', 'DD Mon HH24:MI') as closes_th,    -- ต้อง 25 Nov 18:30
       public.guild_war_tick() as tick_now,                                                                              -- ต้อง 'not open'
       (select count(*) from public.guild_war) as entries;
