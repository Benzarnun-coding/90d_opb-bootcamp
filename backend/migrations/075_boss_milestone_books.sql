-- 075: บอสที่แจกหนังสือ "ทุก N ดาเมจ" (Benz 11 พ.ย.: Final Boss ทุก 200 จับสลาก 1 เล่ม รวม 5 เล่ม)
--   ตั้งที่บอส: bosses.book_every = 200, bosses.book_max = 5 (ว่าง = บอสปกติ ใช้กติกา 069/074 เดิม)
--   ด่านที่ k (k = 1..book_max) เปิดเมื่อดาเมจรวม >= k * book_every → จับสลาก 1 คน ถ่วงน้ำหนักตามดาเมจที่ตีบอสตัวนั้นถึงตอนจับ
--   ผู้เข้าสลากใช้เกณฑ์เดียวกับ 074 (นักเรียนที่ยังไม่เคยได้หนังสือ) · บอสแบบนี้ไม่ใช้สลากตอนล้ม/จบสัปดาห์ของ 069 (กันเกินจำนวนเล่ม)
--   รับรางวัลผ่านป๊อปอัป/กระดิ่งเดิม: sub_id = -(boss_id*100 + ด่าน) · url_key = 'mdraw:<boss>:<ด่าน>'
-- cron 'boss-milestone-draw' ทุก 5 นาที (ไม่มีบอสแบบนี้ในสัปดาห์ปัจจุบัน = จบทันที) · ย้อนกลับ: select cron.unschedule('boss-milestone-draw');
alter table public.bosses add column if not exists book_every int, add column if not exists book_max int;

create table if not exists public.boss_milestone_draws (
  boss_id    bigint not null references public.bosses(id) on delete cascade,
  step       int not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  drawn_at   timestamptz not null default now(),
  pool       int not null default 0,
  primary key (boss_id, step)
);
alter table public.boss_milestone_draws enable row level security;
revoke all on public.boss_milestone_draws from public, anon, authenticated;

create or replace function public.boss_milestone_draw() returns int
language plpgsql security definer set search_path = public as $fn$
declare b record; w record; k int; dmg int; total int; pick numeric; acc int; win uuid; who text; n int := 0;
begin
  for b in select bs.* from public.bosses bs
           where bs.book_every > 0 and bs.book_max > 0 and bs.week_no >= public.current_week() - 1 loop   -- รวมสัปดาห์ที่เพิ่งจบ: ด่านที่ถึงช่วง 5 นาทีสุดท้ายก่อนตัดรอบยังได้จับ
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
      perform public.discord_send('🐉 **' || b.name || '** โดนตีไปแล้ว ' || (k * b.book_every) || ' ดาเมจ! 🎲 จับสลากหนังสือเล่มที่ ' || k || '/' || b.book_max
        || E'\n🎊 ผู้โชคดีคือ **' || who || '** ได้เลือกหนังสือ 1 เล่ม 📖 (เข้าเว็บไปเลือกหนังสือ + กรอกที่อยู่ได้เลย)');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $fn$;
revoke execute on function public.boss_milestone_draw() from public, anon, authenticated;

-- รายการรอรับ: คริ ×10 + สลากบอส + สลากด่าน (ฉบับนี้รวมการแก้ของ 074 ไว้แล้ว)
create or replace function public.crit10_pending() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(t.x order by t.at) from (
    select s.created_at as at, jsonb_build_object('sub_id', s.id, 'kind', 'crit10', 'at', s.created_at, 'week', v.week_no,
             'boss', (select b.name from public.bosses b where b.week_no = v.week_no and (b.house_id is null or b.house_id = (select p0.house_id from public.profiles p0 where p0.id = s.profile_id)) order by (b.house_id is null), b.id limit 1)) as x
    from public.submissions s join public.v_counted v on v.id = s.id
    where s.profile_id = auth.uid() and s.crit = 10
      and not exists (select 1 from public.crit_claims c where c.profile_id = s.profile_id and c.url_key = s.url_key)
    union all
    select d.drawn_at, jsonb_build_object('sub_id', -d.boss_id, 'kind', 'draw', 'at', d.drawn_at, 'week', b.week_no, 'boss', b.name)
    from public.boss_draws d join public.bosses b on b.id = d.boss_id
    where d.profile_id = auth.uid()
      and not exists (select 1 from public.crit_claims c where c.profile_id = d.profile_id and c.url_key = 'draw:' || d.boss_id)
    union all
    select m.drawn_at, jsonb_build_object('sub_id', -(m.boss_id * 100 + m.step), 'kind', 'draw', 'at', m.drawn_at, 'week', b.week_no,
             'boss', b.name || ' · ด่าน ' || (m.step * b.book_every))
    from public.boss_milestone_draws m join public.bosses b on b.id = m.boss_id
    where m.profile_id = auth.uid()
      and not exists (select 1 from public.crit_claims c where c.profile_id = m.profile_id and c.url_key = 'mdraw:' || m.boss_id || ':' || m.step)
  ) t), '[]'::jsonb);
end $fn$;

create or replace function public.crit10_claim(p_sub bigint, p_book text, p_name text, p_phone text, p_address text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare title text := public.crit_book_title(p_book); who text; ukey text; sid bigint; draw boolean := p_sub < 0; mb bigint; ms int;
        nm text := btrim(coalesce(p_name, '')); ph text := btrim(coalesce(p_phone, '')); ad text := btrim(coalesce(p_address, ''));
begin
  if auth.uid() is null then raise exception 'ต้องล็อกอินก่อน'; end if;
  if title is null then raise exception 'เลือกหนังสือก่อน'; end if;
  if char_length(nm) < 2 or char_length(nm) > 80 then raise exception 'กรอกชื่อผู้รับ'; end if;
  if ph !~ '^[0-9+() -]{8,20}$' then raise exception 'เบอร์โทรไม่ถูกต้อง'; end if;
  if char_length(ad) < 10 or char_length(ad) > 400 then raise exception 'กรอกที่อยู่ให้ครบ (บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)'; end if;
  if draw and -p_sub >= 100 then
    mb := (-p_sub) / 100; ms := ((-p_sub) % 100)::int;
    if not exists (select 1 from public.boss_milestone_draws m where m.boss_id = mb and m.step = ms and m.profile_id = auth.uid()) then
      raise exception 'ไม่พบรางวัลของคุณ'; end if;
    ukey := 'mdraw:' || mb || ':' || ms; sid := p_sub;
  elsif draw then
    sid := (select d.boss_id from public.boss_draws d where d.boss_id = -p_sub and d.profile_id = auth.uid());
    if sid is null then raise exception 'ไม่พบรางวัลของคุณ'; end if;
    ukey := 'draw:' || sid; sid := p_sub;
  else
    sid := (select x.id from public.submissions x join public.v_counted v on v.id = x.id where x.id = p_sub and x.profile_id = auth.uid() and x.crit = 10);
    if sid is null then raise exception 'ไม่พบรางวัล ×10 ของคุณ'; end if;
    ukey := (select x.url_key from public.submissions x where x.id = sid);
  end if;
  begin
    insert into public.crit_claims (profile_id, url_key, sub_id, book_key, book, recipient, phone, address)
    values (auth.uid(), ukey, sid, p_book, title, nm, ph, ad);
  exception when unique_violation then raise exception 'รางวัลนี้รับไปแล้ว';
  end;
  who := (select name from public.profiles where id = auth.uid());
  perform public.discord_send('📦 **' || who || '** เลือกหนังสือรางวัล' || case when draw then 'จากสลากบอส' else 'คริ ×10' end || ' แล้ว: ' || title || E'\nขอให้ถึงมือไวๆ นะ 🎁');
  return jsonb_build_object('ok', true, 'book', title);
end $fn$;

-- สลากตอนล้ม/จบสัปดาห์ (069/074) ไม่ใช้กับบอสแบบแจกตามด่าน · ผู้ชนะสลากด่านนับเป็น "ได้หนังสือแล้ว" ทั้งในสลากและในคริ ×10
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.boss_book_draw()'::regprocedure);
  if position('book_every' in src) = 0 then
    src := replace(src, 'bs.id >= 4', 'bs.id >= 4 and bs.book_every is null');
    src := replace(src, 'and not exists (select 1 from public.crit_claims c2 where c2.profile_id = p.id)',
      'and not exists (select 1 from public.boss_milestone_draws m2 where m2.profile_id = p.id) and not exists (select 1 from public.crit_claims c2 where c2.profile_id = p.id)');
    execute src;
  end if;
  src := pg_get_functiondef('public.roll_crit()'::regprocedure);
  if position('boss_milestone_draws' in src) = 0 then
    src := replace(src, 'or exists (select 1 from public.crit_claims c2 where c2.profile_id = new.profile_id)',
      'or exists (select 1 from public.boss_milestone_draws m2 where m2.profile_id = new.profile_id) or exists (select 1 from public.crit_claims c2 where c2.profile_id = new.profile_id)');
    execute src;
  end if;
end $do$;

select cron.unschedule(jobid) from cron.job where jobname = 'boss-milestone-draw';
select cron.schedule('boss-milestone-draw', '*/5 * * * *', $c$ select public.boss_milestone_draw(); $c$);
notify pgrst, 'reload schema';

-- ตรวจ: ต้องเป็น true ทั้งหมด
select position('book_every is null' in pg_get_functiondef('public.boss_book_draw()'::regprocedure)) > 0 as normal_draw_skips_milestone_boss,
       position('boss_milestone_draws' in pg_get_functiondef('public.boss_book_draw()'::regprocedure)) > 0 as normal_draw_excludes_winners,
       position('boss_milestone_draws' in pg_get_functiondef('public.roll_crit()'::regprocedure)) > 0 as x10_excludes_winners,
       position('mdraw:' in pg_get_functiondef('public.crit10_claim(bigint,text,text,text,text)'::regprocedure)) > 0 as claim_handles_milestone,
       exists (select 1 from cron.job where jobname = 'boss-milestone-draw') as cron_on;
