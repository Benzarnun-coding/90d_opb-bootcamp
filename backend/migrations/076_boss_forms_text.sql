-- 076: บอสหลายร่าง (Benz 11 พ.ย.: นักเรียนเห็นแค่ HP 250 แล้วเปลี่ยนร่างไปเรื่อย ๆ ไม่รู้ว่ามีกี่ร่าง)
--   บอสที่ตั้ง bosses.book_every (075) = 1 ร่างต่อ book_every ดาเมจ · ข้อความ Discord/ป๊อปอัปไม่บอกเลือดรวมและจำนวนร่าง
--   · boss_milestone_draw: ประกาศ "ล้มร่างที่ k ได้แล้ว! แต่มันลุกขึ้นมาอีกร่าง" (ร่างสุดท้ายไม่มีท่อน "ลุกขึ้นมา")
--   · crit10_pending: ชื่อรางวัล "ชื่อบอส · ร่างที่ k" (แอปแปลงเป็นข้อความในป๊อปอัป)
--   · digest_text (สรุป 20:00) + send_boss_status (แจ้งเตือน 20:03): โชว์ HP ของร่างปัจจุบัน และชื่อ "· ร่างที่ k"
-- แก้ด้วยการแทนที่ข้อความใน pg_get_functiondef (รันซ้ำได้) · ย้อนกลับ: รัน 075 ซ้ำ (draw/pending) และ 067/052 (digest/push)
create or replace function public.boss_milestone_draw() returns int
language plpgsql security definer set search_path = public as $fn$
declare b record; w record; k int; dmg int; total int; pick numeric; acc int; win uuid; who text; n int := 0;
begin
  for b in select bs.* from public.bosses bs
           where bs.book_every > 0 and bs.book_max > 0 and bs.week_no >= public.current_week() - 1 loop
    dmg := coalesce((select bp.damage from public.v_boss_progress bp where bp.id = b.id), 0);
    for k in 1 .. least(b.book_max, dmg / b.book_every) loop
      continue when exists (select 1 from public.boss_milestone_draws m where m.boss_id = b.id and m.step = k);
      total := coalesce((select sum(h.hits) from public.v_boss_hits h join public.profiles p on p.id = h.profile_id
        where h.boss_id = b.id and p.role = 'student'
          and not exists (select 1 from public.boss_draws d2 where d2.profile_id = p.id)
          and not exists (select 1 from public.boss_milestone_draws m2 where m2.profile_id = p.id)
          and not exists (select 1 from public.crit_claims c2 where c2.profile_id = p.id)
          and not exists (select 1 from public.crit_rolls r2 where r2.profile_id = p.id and r2.crit = 10)), 0);
      exit when total <= 0;
      pick := random() * total; acc := 0; win := null;
      for w in select h.profile_id, h.hits from public.v_boss_hits h join public.profiles p on p.id = h.profile_id
        where h.boss_id = b.id and p.role = 'student'
          and not exists (select 1 from public.boss_draws d2 where d2.profile_id = p.id)
          and not exists (select 1 from public.boss_milestone_draws m2 where m2.profile_id = p.id)
          and not exists (select 1 from public.crit_claims c2 where c2.profile_id = p.id)
          and not exists (select 1 from public.crit_rolls r2 where r2.profile_id = p.id and r2.crit = 10)
        order by h.profile_id loop
        win := w.profile_id; acc := acc + w.hits;
        exit when acc >= pick;
      end loop;
      insert into public.boss_milestone_draws (boss_id, step, profile_id, pool) values (b.id, k, win, total) on conflict do nothing;
      who := (select name from public.profiles where id = win);
      perform public.discord_send('💀 ล้ม **' || b.name || '** ร่างที่ ' || k || ' ได้แล้ว!'
        || case when k < b.book_max then ' …แต่มันลุกขึ้นมาอีกร่าง 🐉' else '' end
        || E'\n🎲 จับสลากหนังสือ 1 เล่ม · ผู้โชคดีคือ **' || who || '** 📖 (เข้าเว็บไปเลือกหนังสือ + กรอกที่อยู่ได้เลย)');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $fn$;
revoke execute on function public.boss_milestone_draw() from public, anon, authenticated;

do $do$
declare src text; blk text;
begin
  -- ป๊อปอัปรับหนังสือ: "· ด่าน 250" → "· ร่างที่ 1"
  src := pg_get_functiondef('public.crit10_pending()'::regprocedure);
  if position('ร่างที่' in src) = 0 then
    src := replace(src, 'b.name || '' · ด่าน '' || (m.step * b.book_every)', 'b.name || '' · ร่างที่ '' || m.step');
    if position('ร่างที่' in src) = 0 then raise exception 'ไม่พบชื่อด่านใน crit10_pending'; end if;
    execute src;
  end if;

  -- บล็อกแปลง HP รวม → HP ร่างปัจจุบัน (ใช้ทั้งสรุปรายวันและแจ้งเตือน)
  blk := E'\n    if coalesce((select z.book_every from public.bosses z where z.id = b.id), 0) > 0 and b.damage < b.hp then'
      || E'\n      b.name := b.name || '' · ร่างที่ '' || (b.damage / (select z.book_every from public.bosses z where z.id = b.id) + 1);'
      || E'\n      b.hp := (select z.book_every from public.bosses z where z.id = b.id);'
      || E'\n      b.damage := b.damage % b.hp;'
      || E'\n    end if;';

  src := pg_get_functiondef('public.digest_text()'::regprocedure);
  if position('ร่างที่' in src) = 0 then
    if position('for b in select * from public.v_boss_progress where week_no = cw order by id loop' in src) = 0 then
      raise exception 'ไม่พบลูปบอสใน digest_text'; end if;
    src := replace(src, 'for b in select * from public.v_boss_progress where week_no = cw order by id loop',
                        'for b in select * from public.v_boss_progress where week_no = cw order by id loop' || blk);
    execute src;
  end if;

  src := pg_get_functiondef('public.send_boss_status()'::regprocedure);
  if position('ร่างที่' in src) = 0 then
    if position('for b in select * from public.v_boss_progress where week_no = public.current_week() and damage < hp loop' in src) = 0 then
      raise exception 'ไม่พบลูปบอสใน send_boss_status'; end if;
    src := replace(src, 'for b in select * from public.v_boss_progress where week_no = public.current_week() and damage < hp loop',
                        'for b in select * from public.v_boss_progress where week_no = public.current_week() and damage < hp loop' || blk);
    execute src;
  end if;
end $do$;

-- ตรวจ: ต้องเป็น true ทั้งหมด
select position('ลุกขึ้นมาอีกร่าง' in pg_get_functiondef('public.boss_milestone_draw()'::regprocedure)) > 0 as draw_text,
       position('ร่างที่' in pg_get_functiondef('public.crit10_pending()'::regprocedure)) > 0 as pending_label,
       position('ร่างที่' in pg_get_functiondef('public.digest_text()'::regprocedure)) > 0 as digest_forms,
       position('ร่างที่' in pg_get_functiondef('public.send_boss_status()'::regprocedure)) > 0 as push_forms;
