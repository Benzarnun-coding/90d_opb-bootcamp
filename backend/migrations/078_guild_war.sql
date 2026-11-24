-- 078: GUILD WAR · TA vs นักเรียน — แบบผสม (Benz 16 พ.ย.)
--   ช่วงแข่ง พุธ 18 พ.ย. 18:30 → พุธ 25 พ.ย. 18:30 (เวลาไทย) · ส่งประกวด/ถอน/กรอกยอด ได้ถึง 18:30 วันปิด
--   เลือกจากงานที่ส่งเข้าแอปในช่วงแข่งเท่านั้น (กดปุ่ม ไม่ต้องวางลิงก์) · คนละ ≤3 โพสต์ · TA (coach มีบ้าน) + นักเรียน · หัวหน้าโค้ชไม่ร่วม
--   1) เจ้าของโพสต์กรอกยอด ไลก์/คอมเมนต์/แชร์ เองได้ตลอด → สกอร์บอร์ดขยับทันที (guild_war_score)
--   2) หัวหน้าโค้ชดึงยอดจริงด้วย Grok วันละครั้ง วางผลในหน้า admin → แทนที่ยอดที่กรอก + ขึ้น ✔ (guild_war_set)
--   3) รอบสุดท้ายหลังปิด: โค้ชดึงยอดจริงทุกโพสต์ (p_final) → ยอดที่กรอกครั้งล่าสุดเกินของจริงเกิน 10% (และเกิน 3 แต้ม) = โพสต์นั้น 0 (dq)
--   แต้ม = ไลก์ + คอมเมนต์ + แชร์×3 (เพดาน 1,000) · ทีม: แต่ละคนรวมแต้มทุกโพสต์ที่ส่ง (≤3) · TA รวมทุกคน (ไม่ลง = 0) vs นักเรียนรวมทุกคนที่ลง
--   Discord (ห้องหลัก ผ่าน discord_send): ทีมแซงกัน · สรุปทุกวัน 20:01 · โค้ชอัปเดตยอดจริง · ปิดศึก — cron guild-war-tick ทุก 10 นาที
-- ย้อนกลับ: select cron.unschedule('guild-war-tick'); drop view public.v_guild_war;
--           drop function public.guild_war_toggle(bigint), public.guild_war_score(bigint,int,int,int), public.guild_war_set(jsonb,boolean),
--             public.guild_war_totals(), public.guild_war_tick(), public.guild_war_cfg();
--           drop table public.guild_war_state; drop table public.guild_war;

create table if not exists public.guild_war (
  sub_id      bigint primary key references public.submissions(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  likes       int not null default 0,
  comments    int not null default 0,
  shares      int not null default 0,
  score_at    timestamptz,                 -- อัปเดตยอดล่าสุด (เจ้าของหรือโค้ช)
  verified    boolean not null default false,   -- ยอดปัจจุบันมาจากโค้ช (ของจริง) = ✔
  claim_pts   int,                         -- แต้มจากยอดที่เจ้าของกรอกครั้งล่าสุด (ใช้เทียบตอนตรวจรอบสุดท้าย)
  claim_at    timestamptz,
  dq          boolean not null default false
);
create index if not exists guild_war_profile on public.guild_war(profile_id);
alter table public.guild_war enable row level security;          -- ไม่มี policy = เขียนตรงไม่ได้ ต้องผ่าน RPC
revoke all on public.guild_war from anon, authenticated;

-- สถานะสำหรับแจ้ง Discord (แถวเดียว)
create table if not exists public.guild_war_state (
  id          int primary key default 1 check (id = 1),
  leader      text,                        -- 'TA' / 'ST' ล่าสุดที่นำห่างอย่างน้อย 10 แต้ม
  flip_at     timestamptz,
  daily_on    date,                        -- วันที่ (เวลาไทย) ที่โพสต์สรุปประจำวันไปแล้ว
  closed_sent boolean not null default false
);
insert into public.guild_war_state (id) values (1) on conflict do nothing;
alter table public.guild_war_state enable row level security;
revoke all on public.guild_war_state from anon, authenticated;

-- เวลาของศึก (แก้ที่เดียว)
create or replace function public.guild_war_cfg()
returns table (sub_from timestamptz, sub_to timestamptz, max_per int, cap int, platforms text[])
language sql stable as $$
  select '2026-11-18 18:30:00+07'::timestamptz, '2026-11-25 18:30:00+07'::timestamptz, 3, 1000, array['Facebook','Threads','TikTok']
$$;
grant execute on function public.guild_war_cfg() to anon, authenticated;

-- กดส่งประกวด / ถอน (กดซ้ำ = ถอน) → {on, n}
create or replace function public.guild_war_toggle(p_sub bigint) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c_from timestamptz := (select sub_from from public.guild_war_cfg());
  c_to   timestamptz := (select sub_to from public.guild_war_cfg());
  c_max  int := (select max_per from public.guild_war_cfg());
  c_plat text[] := (select platforms from public.guild_war_cfg());
  v_role text := (select p.role from public.profiles p where p.id = auth.uid());
  v_house boolean := (select p.house_id is not null from public.profiles p where p.id = auth.uid());
  s_at timestamptz; s_status text; s_plat text; n int;
begin
  if auth.uid() is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  if now() < c_from then raise exception 'GUILD WAR ยังไม่เปิด'; end if;
  if now() >= c_to then raise exception 'ปิดรอบ GUILD WAR แล้ว'; end if;
  if v_role is distinct from 'student' and not (v_role = 'coach' and coalesce(v_house, false)) then
    raise exception 'GUILD WAR สำหรับนักเรียนและ TA'; end if;
  if exists (select 1 from public.guild_war g where g.sub_id = p_sub and g.profile_id = auth.uid()) then
    delete from public.guild_war where sub_id = p_sub and profile_id = auth.uid();
    return jsonb_build_object('on', false, 'n', (select count(*) from public.guild_war where profile_id = auth.uid()));
  end if;
  s_at     := (select x.created_at from public.submissions x where x.id = p_sub and x.profile_id = auth.uid());
  s_status := (select x.status from public.submissions x where x.id = p_sub and x.profile_id = auth.uid());
  s_plat   := (select x.platform from public.submissions x where x.id = p_sub and x.profile_id = auth.uid());
  if s_at is null then raise exception 'ไม่พบงานชิ้นนี้ของคุณ'; end if;
  if s_status = 'rejected' then raise exception 'งานชิ้นนี้ไม่ผ่านการตรวจ'; end if;
  if s_at < c_from or s_at >= c_to then raise exception 'งานชิ้นนี้ไม่ได้ส่งในช่วงแข่ง'; end if;
  if not (s_plat = any (c_plat)) then raise exception 'แพลตฟอร์ม % ไม่นับใน GUILD WAR', s_plat; end if;
  perform pg_advisory_xact_lock(hashtext('guild_war:' || auth.uid()));
  n := (select count(*) from public.guild_war where profile_id = auth.uid());
  if n >= c_max then raise exception 'ส่งประกวดได้ไม่เกิน % โพสต์ — ถอนโพสต์เดิมก่อน', c_max; end if;
  insert into public.guild_war (sub_id, profile_id) values (p_sub, auth.uid()) on conflict do nothing;
  return jsonb_build_object('on', true, 'n', n + 1);
end $fn$;
revoke execute on function public.guild_war_toggle(bigint) from public, anon;
grant execute on function public.guild_war_toggle(bigint) to authenticated;

-- เจ้าของกรอกยอดเอง (ถึงเวลาปิด) → {pts} · ทับยอดของโค้ชได้ (โพสต์โตขึ้น) แต่จะไม่มี ✔ จนโค้ชอัปเดตรอบถัดไป
create or replace function public.guild_war_score(p_sub bigint, p_likes int, p_comments int, p_shares int) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare c_to timestamptz := (select sub_to from public.guild_war_cfg()); c_cap int := (select cap from public.guild_war_cfg()); v int;
begin
  if auth.uid() is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  if now() >= c_to then raise exception 'ปิดรอบแล้ว กรอกยอดไม่ได้'; end if;
  if coalesce(p_likes, -1) < 0 or coalesce(p_comments, -1) < 0 or coalesce(p_shares, -1) < 0
     or p_likes > 1000000 or p_comments > 1000000 or p_shares > 1000000 then raise exception 'ตัวเลขไม่ถูกต้อง'; end if;
  v := least(p_likes + p_comments + 3 * p_shares, c_cap);
  update public.guild_war set likes = p_likes, comments = p_comments, shares = p_shares, score_at = now(),
         verified = false, claim_pts = v, claim_at = now()
   where sub_id = p_sub and profile_id = auth.uid();
  if not found then raise exception 'โพสต์นี้ยังไม่ได้ส่งประกวด'; end if;
  return jsonb_build_object('pts', v);
end $fn$;
revoke execute on function public.guild_war_score(bigint, int, int, int) from public, anon;
grant execute on function public.guild_war_score(bigint, int, int, int) to authenticated;

-- แต้มสองทีมตอนนี้ (แต่ละคนรวมทุกโพสต์ที่ส่งประกวด ≤3) — ใช้ใน Discord
create or replace function public.guild_war_totals()
returns table (ta int, st int, ta_in int, ta_all int, st_in int)
language sql stable security definer set search_path = public as $$
  with b as (
    select g.profile_id, bool_or(p.role = 'student') as is_st,
           sum(case when g.dq then 0 else least(g.likes + g.comments + 3 * g.shares, (select cap from public.guild_war_cfg())) end) as pts
    from public.guild_war g join public.profiles p on p.id = g.profile_id
    group by g.profile_id)
  select coalesce(sum(pts) filter (where not is_st), 0)::int, coalesce(sum(pts) filter (where is_st), 0)::int,
         (count(*) filter (where not is_st))::int,
         (select count(*) from public.profiles where role = 'coach' and house_id is not null)::int,
         (count(*) filter (where is_st))::int
  from b
$$;
revoke execute on function public.guild_war_totals() from public, anon, authenticated;

-- หัวหน้าโค้ชวางยอดจริงจาก Grok (หลายโพสต์ต่อครั้ง) → {n, dq}
--   p_rows = [{"sub_id":123,"likes":10,"comments":2,"shares":1}, {"sub_id":124,"dq":true}, ...] · ช่องที่ไม่ใส่ = คงค่าเดิม
--   p_final = รอบสุดท้ายหลังปิด: ยอดที่เจ้าของกรอกครั้งล่าสุดเกินของจริงเกิน 10% (และเกิน 3 แต้ม) → dq
create or replace function public.guild_war_set(p_rows jsonb, p_final boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare n int; d int; c_cap int := (select cap from public.guild_war_cfg()); t_ta int; t_st int;
begin
  if not coalesce(public.is_head_coach(), false) then raise exception 'เฉพาะหัวหน้าโค้ช'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'ต้องเป็นรายการ (array)'; end if;
  d := (select count(*) from public.guild_war where dq);
  with r as (
    select x.sub_id, greatest(0, least(x.likes, 1000000)) as l, greatest(0, least(x.comments, 1000000)) as c,
           greatest(0, least(x.shares, 1000000)) as s, x.dq
    from jsonb_to_recordset(p_rows) as x(sub_id bigint, likes int, comments int, shares int, dq boolean))
  update public.guild_war g set
      likes    = coalesce(r.l, g.likes),
      comments = coalesce(r.c, g.comments),
      shares   = coalesce(r.s, g.shares),
      verified = case when coalesce(r.l, r.c, r.s) is not null then true else g.verified end,
      score_at = case when coalesce(r.l, r.c, r.s) is not null then now() else g.score_at end,
      dq = case
             when r.dq is not null then r.dq
             when p_final and coalesce(r.l, r.c, r.s) is not null and g.claim_pts is not null
                  and g.claim_pts > 1.10 * least(coalesce(r.l, g.likes) + coalesce(r.c, g.comments) + 3 * coalesce(r.s, g.shares), c_cap)
                  and g.claim_pts - least(coalesce(r.l, g.likes) + coalesce(r.c, g.comments) + 3 * coalesce(r.s, g.shares), c_cap) > 3
               then true
             else g.dq end
    from r where g.sub_id = r.sub_id;
  get diagnostics n = row_count;
  d := (select count(*) from public.guild_war where dq) - d;
  -- แจ้งห้องหลักว่าโค้ชอัปเดตยอดจริงแล้ว (ยกเว้นรอบสุดท้าย — ประกาศผลในไลฟ์)
  if n >= 5 and not p_final then
    t_ta := (select ta from public.guild_war_totals()); t_st := (select st from public.guild_war_totals());
    perform public.discord_send('📡 **GUILD WAR · โค้ชอัปเดตยอดจริงแล้ว** ✔' || E'\n'
      || '🛡️ TA **' || to_char(t_ta, 'FM999,999') || '** vs ⚔️ นักเรียน **' || to_char(t_st, 'FM999,999') || '**'
      || case when t_ta = t_st then ' · สูสี!' when t_st > t_ta then ' · นักเรียนนำ ' || to_char(t_st - t_ta, 'FM999,999') || ' แต้ม'
              else ' · TA นำ ' || to_char(t_ta - t_st, 'FM999,999') || ' แต้ม' end || E'\n'
      || 'ไปดูสกอร์บอร์ดในเว็บ → https://opb-bootcamp.netlify.app');
  end if;
  return jsonb_build_object('n', n, 'dq', greatest(d, 0));
end $fn$;
revoke execute on function public.guild_war_set(jsonb, boolean) from public, anon;
grant execute on function public.guild_war_set(jsonb, boolean) to authenticated;

-- ทุก 10 นาที: ทีมแซงกัน · สรุป 20:00 ทุกวัน · ปิดศึก
create or replace function public.guild_war_tick() returns text
language plpgsql security definer set search_path = public as $fn$
declare
  c_from timestamptz := (select sub_from from public.guild_war_cfg());
  c_to   timestamptz := (select sub_to from public.guild_war_cfg());
  t_ta int; t_st int; t_tain int; t_taall int; t_stin int; now_lead text; prev text; prev_flip timestamptz;
  day_th date := (now() at time zone 'Asia/Bangkok')::date; hr_th int := extract(hour from now() at time zone 'Asia/Bangkok')::int;
  day_n int; left_d int; out text := 'idle';
begin
  if now() < c_from then return 'not open'; end if;
  t_ta := (select ta from public.guild_war_totals()); t_st := (select st from public.guild_war_totals());
  t_tain := (select ta_in from public.guild_war_totals()); t_taall := (select ta_all from public.guild_war_totals());
  t_stin := (select st_in from public.guild_war_totals());
  prev := (select leader from public.guild_war_state where id = 1);
  prev_flip := (select flip_at from public.guild_war_state where id = 1);

  if now() >= c_to then
    if not (select closed_sent from public.guild_war_state where id = 1) then
      update public.guild_war_state set closed_sent = true where id = 1;
      perform public.discord_send('⏰ **GUILD WAR ปิดศึกแล้ว!**' || E'\n'
        || 'ยอดล่าสุดบนสกอร์บอร์ด: 🛡️ TA **' || to_char(t_ta, 'FM999,999') || '** vs ⚔️ นักเรียน **' || to_char(t_st, 'FM999,999') || '**' || E'\n'
        || 'ตอนนี้โค้ชกำลังเช็กยอดจริงทุกโพสต์ · ผลจริงประกาศในไลฟ์คืนนี้ 20:30 🏆');
      return 'closed';
    end if;
    return 'after close';
  end if;

  -- ทีมแซง: นำห่างอย่างน้อย 10 แต้มถึงนับว่าเปลี่ยนผู้นำ · แจ้งห่างกันอย่างน้อย 30 นาที
  now_lead := case when t_ta - t_st >= 10 then 'TA' when t_st - t_ta >= 10 then 'ST' else null end;
  if now_lead is not null and now_lead is distinct from prev then
    update public.guild_war_state set leader = now_lead, flip_at = now() where id = 1;
    if prev is not null and (prev_flip is null or now() - prev_flip > interval '30 minutes') then
      perform public.discord_send(case when now_lead = 'ST'
          then '🔥 **นักเรียนแซง TA แล้ว!** ⚔️ นักเรียน **' || to_char(t_st, 'FM999,999') || '** vs 🛡️ TA **' || to_char(t_ta, 'FM999,999') || '**' || E'\n' || 'TA จะยอมไหม? ส่งประกวด กรอกยอด ดันโพสต์เพื่อน → https://opb-bootcamp.netlify.app'
          else '🛡️ **TA ทวงคืนตำแหน่งผู้นำ!** TA **' || to_char(t_ta, 'FM999,999') || '** vs ⚔️ นักเรียน **' || to_char(t_st, 'FM999,999') || '**' || E'\n' || 'นักเรียนรวมพลังดันกลับมาได้! → https://opb-bootcamp.netlify.app' end);
      out := 'flip';
    end if;
  end if;

  -- สรุปประจำวัน 20:00 (ไทย) วันละครั้ง
  if hr_th = 20 and (select daily_on from public.guild_war_state where id = 1) is distinct from day_th then
    update public.guild_war_state set daily_on = day_th where id = 1;
    day_n := (day_th - (c_from at time zone 'Asia/Bangkok')::date) + 1;
    left_d := ((c_to at time zone 'Asia/Bangkok')::date - day_th);
    perform public.discord_send('📊 **GUILD WAR วันที่ ' || day_n || '** · ' || case when left_d <= 1 then 'ปิดศึกพรุ่งนี้ 18:30!' else 'เหลือ ' || left_d || ' วัน' end || E'\n'
      || '🛡️ TA **' || to_char(t_ta, 'FM999,999') || '** (ลงสนาม ' || t_tain || '/' || t_taall || ')  vs  ⚔️ นักเรียน **' || to_char(t_st, 'FM999,999') || '** (ลงสนาม ' || t_stin || ' คน)' || E'\n'
      || case when t_ta = t_st then 'สูสีสุด ๆ!' when t_st > t_ta then 'นักเรียนนำอยู่ ' || to_char(t_st - t_ta, 'FM999,999') || ' แต้ม' else 'TA นำอยู่ ' || to_char(t_ta - t_st, 'FM999,999') || ' แต้ม' end
      || ' · ลงสนามเพิ่ม กรอกยอด แชร์โพสต์เพื่อน (แชร์ = 3 แต้ม) → https://opb-bootcamp.netlify.app');
    out := out || '+daily';
  end if;
  return out;
end $fn$;
revoke execute on function public.guild_war_tick() from public, anon, authenticated;

-- รายการโพสต์ประกวด + แต้ม (สกอร์บอร์ด/ห้องรวมพล/หน้า admin)
create or replace view public.v_guild_war as
select g.sub_id, g.profile_id, p.name,
       case when p.role = 'student' then 'student' else 'TA' end as team,
       p.house_id, s.url, s.platform, s.created_at as posted_at, g.created_at as entered_at,
       g.likes, g.comments, g.shares, g.score_at, g.verified, g.claim_pts, g.dq,
       case when g.dq then 0 else least(g.likes + g.comments + 3 * g.shares, (select cap from public.guild_war_cfg())) end as pts
from public.guild_war g
join public.submissions s on s.id = g.sub_id
join public.profiles p on p.id = g.profile_id;
grant select on public.v_guild_war to anon, authenticated;

-- cron: ทุก 10 นาที (ก่อนเปิดศึก/หลังปิดจะไม่ทำอะไร · ลบ job ได้หลังจบศึก)
select cron.unschedule('guild-war-tick') where exists (select 1 from cron.job where jobname = 'guild-war-tick');
select cron.schedule('guild-war-tick', '*/10 * * * *', 'select public.guild_war_tick()');
notify pgrst, 'reload schema';

-- ตรวจ
select (select count(*) from public.guild_war) as entries,
       (select sub_from from public.guild_war_cfg()) as opens,
       (select sub_to from public.guild_war_cfg()) as closes,
       public.guild_war_tick() as tick_now,                                                              -- ต้อง 'not open'
       (select count(*) from cron.job where jobname = 'guild-war-tick') as cron_jobs,                    -- ต้อง 1
       has_function_privilege('anon', 'public.guild_war_toggle(bigint)', 'execute') as anon_can_toggle,   -- ต้อง false
       has_function_privilege('anon', 'public.guild_war_score(bigint,int,int,int)', 'execute') as anon_can_score,  -- ต้อง false
       has_function_privilege('anon', 'public.guild_war_set(jsonb,boolean)', 'execute') as anon_can_set;          -- ต้อง false
