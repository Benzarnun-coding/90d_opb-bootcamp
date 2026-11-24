-- 074: บอสประจำบ้านทั้ง 4 ตัว "ทุกตัวมีคนได้หนังสือ 1 เล่ม" (Benz 5 พ.ย.: ให้สุ่ม 1 เล่ม — ติดคริ ×10 หรือถ้าบอสไม่ตายก็แจกหนังสือแทน)
-- 069 จับสลากหนังสือเฉพาะบอสรวม (house_id is null) · ไฟล์นี้ใช้กติกาเดียวกันกับบอสบ้านทุกตัว:
--   · ใครติดคริ ×10 ใส่บอสตัวนั้น = ได้หนังสือเลย (ระบบคริเดิม) → ไม่จับสลากซ้ำ
--   · ถ้าไม่มีใครติด ×10: จับสลาก 1 คน "ทันทีที่บอสล้ม" หรือ "เมื่อสัปดาห์ของบอสจบ (พุธ 20:30) แม้บอสไม่ตาย" แล้วแต่อย่างไหนมาก่อน
--   · ผู้เข้าสลาก = นักเรียนในบ้านนั้นที่ตีบอสตัวนั้น (v_boss_hits กรองบ้านให้แล้ว) น้ำหนักตามดาเมจ · ไม่รวม TA/หัวหน้าโค้ช (Benz 5 พ.ย.)
--   · คนละ 1 เล่มตลอดรุ่น: ใครเคยได้หนังสือ (สลาก/คริ ×10) แล้ว ไม่เข้าสลากอีก และถ้าสุ่มได้ ×10 อีกจะนับเป็น ×5 · TA สุ่มได้ ×10 ก็นับเป็น ×5 เช่นกัน
--   · 1 บอส = 1 เล่ม → 4 บ้านสูงสุด 4 เล่ม/สัปดาห์ · บอสที่ไม่มีใครตีเลยจะไม่จับ (ไม่มีผู้เข้าสลาก)
--   · ชื่อบอสในป๊อปอัปคริ ×10 เปลี่ยนให้ชี้บอสบ้านของคนติดก่อน (เดิมชี้บอสรวมซึ่งสัปดาห์นี้ไม่มี)
-- แก้ด้วยการแทนที่ข้อความใน pg_get_functiondef (แบบเดียวกับ 061c/073) · รันซ้ำได้ · ไม่แตะ cron เดิม boss-book-draw (ทุก 10 นาที)
-- ย้อนกลับ: รัน 069 ซ้ำ (ช่วงฟังก์ชัน boss_book_draw และ crit10_pending)
do $do$
declare src text;
begin
  -- 1) boss_book_draw: เอาเงื่อนไข "เฉพาะบอสรวม" ออก
  src := pg_get_functiondef('public.boss_book_draw()'::regprocedure);
  if position('bs.id >= 4 and bs.house_id is null' in src) > 0 then
    src := replace(src, 'bs.id >= 4 and bs.house_id is null', 'bs.id >= 4');
    if position('bs.house_id is null' in src) > 0 then raise exception 'ยังมีเงื่อนไข house_id is null ค้างใน boss_book_draw'; end if;
    execute src;
  end if;

  -- 1b) สิทธิ์รับหนังสือ: เฉพาะนักเรียน · คนละ 1 เล่มตลอดรุ่น (ใครเคยได้จากสลากหรือคริ ×10 แล้วไม่เข้าสลากอีก) — แทนที่เงื่อนไขเดิมที่ตัดแค่หัวหน้าโค้ช
  src := pg_get_functiondef('public.boss_book_draw()'::regprocedure);
  if position('p.role = ''student''' in src) = 0 then
    src := replace(src, 'not (p.role = ''coach'' and p.house_id is null)',
      'p.role = ''student'' and not exists (select 1 from public.boss_draws d2 where d2.profile_id = p.id) and not exists (select 1 from public.crit_claims c2 where c2.profile_id = p.id) and not exists (select 1 from public.crit_rolls r2 where r2.profile_id = p.id and r2.crit = 10)');
    if position('p.role = ''student''' in src) = 0 then raise exception 'ไม่พบเงื่อนไขหัวหน้าโค้ชใน boss_book_draw'; end if;
    execute src;
  end if;

  -- 1c) roll_crit: คนที่ไม่มีสิทธิ์รับหนังสือ (TA / เคยได้หนังสือแล้ว) ถ้าสุ่มได้ ×10 ให้นับเป็น ×5 แทน — ×10 จึงเกิดเฉพาะกับคนที่มีสิทธิ์
  --     (ประกาศ Discord, ป๊อปอัป, ใบรับรางวัล, สรุปรายวัน อ้างจาก ×10 ทั้งหมด จึงไม่ต้องแก้ทีละจุด)
  src := pg_get_functiondef('public.roll_crit()'::regprocedure);
  if position('r2.crit = 10' in src) = 0 then
    src := replace(src, E'        insert into public.crit_rolls (profile_id, url_key, crit) values',
      E'        if new.crit = 10 and (prole <> ''student'' or exists (select 1 from public.boss_draws d2 where d2.profile_id = new.profile_id) or exists (select 1 from public.crit_claims c2 where c2.profile_id = new.profile_id) or exists (select 1 from public.crit_rolls r2 where r2.profile_id = new.profile_id and r2.crit = 10)) then new.crit := 5; end if;\n        insert into public.crit_rolls (profile_id, url_key, crit) values');
    if position('r2.crit = 10' in src) = 0 then raise exception 'ไม่พบจุดแทรกใน roll_crit'; end if;
    execute src;
  end if;

  -- 2) crit10_pending: ชื่อบอสของคริ ×10 ให้ชี้บอสบ้านของคนติดก่อน
  src := pg_get_functiondef('public.crit10_pending()'::regprocedure);
  if position('b.week_no = v.week_no and b.house_id is null order by b.id limit 1' in src) > 0 then
    src := replace(src,
      'b.week_no = v.week_no and b.house_id is null order by b.id limit 1',
      'b.week_no = v.week_no and (b.house_id is null or b.house_id = (select p0.house_id from public.profiles p0 where p0.id = s.profile_id)) order by (b.house_id is null), b.id limit 1');
    execute src;
  end if;
end $do$;

-- ตรวจ: ทั้งสี่ต้องเป็น true
select position('bs.house_id is null' in pg_get_functiondef('public.boss_book_draw()'::regprocedure)) = 0 as draw_covers_house_bosses,
       position('p.role = ''student''' in pg_get_functiondef('public.boss_book_draw()'::regprocedure)) > 0 as draw_students_only,
       position('r2.crit = 10' in pg_get_functiondef('public.roll_crit()'::regprocedure)) > 0 as x10_only_for_eligible,
       position('p0.house_id' in pg_get_functiondef('public.crit10_pending()'::regprocedure)) > 0 as pending_prefers_house_boss;
