-- 077: (1) v_boss_progress เร็วขึ้น  (2) บอสเริ่ม/จบตามเวลาที่ตั้งได้ (ไม่ผูกกับสัปดาห์)  (3) ปล่อยมังกรร่างสุดท้ายทันที
-- (1) 15 พ.ย.: โหลดไม่ผ่าน "canceling statement due to statement timeout" → บอสหายจากหน้าเว็บจนกว่าจะรีเฟรช
--     เดิม subquery 3 ตัวต่อบอส แต่ละตัวคำนวณ v_counted ใหม่ทั้งก้อน (บอส 10 ตัว = 30 รอบ) → ใหม่คำนวณรอบเดียวแล้ว join
-- (2) bosses.start_at / end_at: ถ้าตั้ง start_at = นับเฉพาะงานที่ส่งตั้งแต่ start_at ถึง end_at (ว่าง = สิ้นสัปดาห์ของบอส)
--     ไม่ตั้ง = นับตามสัปดาห์เหมือนเดิม · ใช้ใน v_boss_progress / v_boss_hits / v_boss_kills และเวลาจับสลากหนังสือ (069)
-- (3) Benz 16 พ.ย.: ร่างแรกล้มแล้ว (1,016/1,000) → ปล่อยร่างสุดท้าย (id 10) ตอนนี้ นับดาเมจตั้งแต่ตอนนี้ถึงพุธ 25 พ.ย. 20:30
--     ตอนนี้ตั้ง week_no = 11 ให้แอปโชว์ (แอปโชว์เฉพาะบอสสัปดาห์ปัจจุบัน) แล้ว cron เปลี่ยนเป็น 12 ตอนตัดรอบพุธ 18 พ.ย. 20:30
-- คอลัมน์/ลำดับคอลัมน์ของ view ทั้ง 3 เหมือนเดิม (066) · ย้อนกลับ: รัน 066 ซ้ำ
alter table public.bosses add column if not exists start_at timestamptz, add column if not exists end_at timestamptz;

create or replace view public.v_boss_progress as
with c as (
  select v.week_no, v.created_at, v.profile_id, p.house_id, s.crit
  from public.v_counted v
  join public.submissions s on s.id = v.id
  join public.profiles p on p.id = v.profile_id
  where p.role in ('student','coach')
)
select b.id, b.week_no, b.house_id, b.name, b.emoji, b.hp, b.reward, b.created_at, b.skin,
  coalesce(sum(c.crit), 0)::bigint as damage,
  count(distinct c.profile_id) as fighters,
  (count(*) filter (where c.crit > 1))::int as crits
from public.bosses b
left join c on (case when b.start_at is null then c.week_no = b.week_no
                     else c.created_at >= b.start_at and c.created_at < coalesce(b.end_at, public.week_end_at(b.week_no)) end)
           and (b.house_id is null or c.house_id = b.house_id)
group by b.id;
grant select on public.v_boss_progress to anon, authenticated;

create or replace view public.v_boss_kills as
select bp.id as boss_id, bp.week_no, bp.name, v.profile_id
from public.v_boss_progress bp
join public.bosses b on b.id = bp.id
join public.v_counted v on (case when b.start_at is null then v.week_no = bp.week_no
                                 else v.created_at >= b.start_at and v.created_at < coalesce(b.end_at, public.week_end_at(b.week_no)) end)
join public.profiles p on p.id = v.profile_id
where bp.damage >= bp.hp and p.role in ('student','coach') and (bp.house_id is null or p.house_id = bp.house_id)
group by bp.id, bp.week_no, bp.name, v.profile_id;
grant select on public.v_boss_kills to anon, authenticated;

create or replace view public.v_boss_hits as
with h as (
  select b.id as boss_id, b.hp, v.profile_id, v.day_index, v.created_at, s.crit,
         sum(s.crit) over (partition by b.id order by v.created_at, v.id) as cum,
         row_number() over (partition by b.id order by v.created_at, v.id) as n
  from public.bosses b
  join public.v_counted v on (case when b.start_at is null then v.week_no = b.week_no
                                   else v.created_at >= b.start_at and v.created_at < coalesce(b.end_at, public.week_end_at(b.week_no)) end)
  join public.submissions s on s.id = v.id
  join public.profiles p on p.id = v.profile_id
  where p.role in ('student','coach') and (b.house_id is null or p.house_id = b.house_id)
), d as (
  select boss_id, profile_id, day_index, count(*)::int as c from h group by boss_id, profile_id, day_index
)
select h.boss_id, h.profile_id,
       sum(h.crit)::int as hits,
       count(*)::int as posts,
       (select count(*)::int from d where d.boss_id = h.boss_id and d.profile_id = h.profile_id) as days,
       (select max(c) from d where d.boss_id = h.boss_id and d.profile_id = h.profile_id) as best_day,
       bool_or(h.n = 1) as first_blood,
       bool_or(h.cum - h.crit < h.hp and h.cum >= h.hp) as last_hit,
       (count(*) filter (where h.crit > 1))::int as crits,
       max(h.crit)::int as best_crit,
       max(h.created_at) as last_at
from h group by h.boss_id, h.profile_id;
grant select on public.v_boss_hits to anon, authenticated;

-- สลากหนังสือตอนจบรอบ (069): ใช้ end_at ถ้าตั้งไว้ แทนสิ้นสัปดาห์
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.boss_book_draw()'::regprocedure);
  if position('bs.end_at' in src) = 0 then
    if position('public.week_end_at(bs.week_no) <= now()' in src) = 0 then raise exception 'ไม่พบเงื่อนไขจบสัปดาห์ใน boss_book_draw'; end if;
    src := replace(src, 'public.week_end_at(bs.week_no) <= now()', 'coalesce(bs.end_at, public.week_end_at(bs.week_no)) <= now()');
    execute src;
  end if;
end $do$;

-- ปล่อยมังกรร่างสุดท้าย
update public.bosses set week_no = 11, start_at = now(), end_at = '2026-11-25 20:30:00+07' where id = 10;
select cron.unschedule(jobid) from cron.job where jobname = 'boss10-week12';
select cron.schedule('boss10-week12', '30 13 18 11 *', $c$ update public.bosses set week_no = 12 where id = 10 and week_no = 11 $c$);
notify pgrst, 'reload schema';

-- ตรวจ: diff = 0 ทุกแถว · id 10 ดาเมจเริ่มที่ 0
select bp.id, bp.name, bp.week_no, bp.hp, bp.damage, bp.fighters,
       bp.damage - coalesce((select sum(hits) from public.v_boss_hits x where x.boss_id = bp.id), 0) as diff
from public.v_boss_progress bp order by bp.id;
