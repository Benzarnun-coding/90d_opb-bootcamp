-- 072: แจ้งเตือน Discord แยกห้องตามบ้าน (Benz 4 พ.ย.: มี webhook ห้องละบ้าน)
--   · ห้องของแต่ละบ้านได้ "ข่าวบอสประจำบ้านของตัวเอง" ทุกวัน 20:02 (เลือดบอส / นักสู้ครบเงื่อนไขหรือยัง / เหลือกี่วัน / ชวนอาสา Hot Seat)
--   · ห้องรวม (digest_text เดิม) แสดงเฉพาะบอสรวม (house_id is null) — บอสบ้านไม่ไปโผล่ให้บ้านอื่นเห็น
-- URL ของ webhook เป็นรหัสลับ ไม่เก็บไว้ในไฟล์นี้ — Benz รันเองในหน้า SQL editor (แทน <URL> ด้วยลิงก์ของห้องนั้น):
--   insert into public.private_config (key, value) values ('discord_webhook_house_1', '<URL ห้อง WISDOM>')     on conflict (key) do update set value = excluded.value;
--   insert into public.private_config (key, value) values ('discord_webhook_house_2', '<URL ห้อง JUSTICE>')    on conflict (key) do update set value = excluded.value;
--   insert into public.private_config (key, value) values ('discord_webhook_house_3', '<URL ห้อง COURAGE>')    on conflict (key) do update set value = excluded.value;
--   insert into public.private_config (key, value) values ('discord_webhook_house_4', '<URL ห้อง DISCIPLINE>') on conflict (key) do update set value = excluded.value;
-- บ้านไหนยังไม่ตั้ง webhook = ข้ามเงียบ ๆ · ไม่ให้ข้อความปิงใคร (allowed_mentions ว่าง)
-- ย้อนกลับ: select cron.unschedule('discord-house');  (ส่วนแก้ digest_text ย้อนด้วยการรัน 067 ซ้ำ)

create or replace function public.house_discord_send(hid int, msg text) returns void
language plpgsql security definer set search_path = public as $fn$
declare url text; body text := msg;
begin
  select value into url from public.private_config where key = 'discord_webhook_house_' || hid;
  if url is null or url = '' then return; end if;
  if length(body) > 1900 then body := regexp_replace(left(body, 1900), E'\n[^\n]*$', '') || E'\n…'; end if;
  perform net.http_post(url := url,
    body := jsonb_build_object('content', body, 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
    headers := '{"Content-Type":"application/json"}'::jsonb);
exception when others then null;
end $fn$;
revoke execute on function public.house_discord_send(int, text) from public, anon, authenticated;

create or replace function public.house_boss_text(hid int) returns text
language plpgsql security definer set search_path = public as $fn$
declare
  cw int := public.current_week(); b record; hname text; need int; filled int; days_left int; t text;
  site text := 'https://opb-bootcamp.netlify.app';
begin
  if not public.has_started() then return null; end if;
  select * into b from public.v_boss_progress where week_no = cw and house_id = hid order by id desc limit 1;
  if b.id is null then return null; end if;
  select name into hname from public.houses where id = hid;
  need := coalesce(substring(b.reward from 'อย่างน้อย ([0-9]+) คน')::int, 0);
  days_left := greatest(0, ceil(extract(epoch from (public.week_end_at(b.week_no) - now())) / 86400))::int;
  t := b.emoji || ' **' || b.name || '** · บอสประจำบ้าน ' || hname || E'\n';
  if b.damage >= b.hp then
    t := t || '💀 ล้มแล้ว! ' || b.damage || '/' || b.hp || ' ดาเมจ' || E'\n';
    if need > 0 and b.fighters < need then
      t := t || '⚠️ แต่รางวัลยังไม่ปลดล็อก — ต้องมีผู้ร่วมตีครบ **' || need || ' คน** ก่อนปิดสัปดาห์ (ตอนนี้ ' || b.fighters || ') ชวนเพื่อนในบ้านมาส่งชิ้นแรกกัน' || E'\n';
    else
      t := t || '🎉 ผ่านเงื่อนไขครบ — HOT SEAT SESSION ของบ้าน ' || hname || ' ปลดล็อกแล้ว! ใครอยากนั่ง Hot Seat เตรียมโจทย์ของตัวเองส่งมาได้เลย' || E'\n';
    end if;
  else
    filled := least(10, greatest(0, round(b.damage::numeric / b.hp * 10)::int));
    t := t || repeat('🟥', filled) || repeat('⬛', 10 - filled) || E'\n'
      || 'เลือดเหลือ **' || (b.hp - b.damage) || '/' || b.hp || '**'
      || case when need > 0 then ' · ผู้ร่วมตี **' || b.fighters || '/' || need || ' คน**' else ' · นักสู้ ' || b.fighters || ' คน' end
      || case when b.crits > 0 then ' · คริติคอล ' || b.crits || ' ครั้ง 💥' else '' end || E'\n'
      || '⏳ เหลือเวลา ' || days_left || ' วัน · ส่งงาน 1 ชิ้น = ตีบอส 1 ครั้ง — ต้องล้มบอส **และ** มีคนมาตีให้ครบ ทั้งบ้านต้องช่วยกัน' || E'\n';
  end if;
  t := t || '🔥 รางวัล: Group Consult กับ อจบ. ทาง Google Meet เฉพาะบ้านนี้ · ใครอยากนั่ง Hot Seat อาสามาได้เลย' || E'\n' || site;
  return t;
end $fn$;
revoke execute on function public.house_boss_text(int) from public, anon, authenticated;

create or replace function public.send_house_digests() returns int
language plpgsql security definer set search_path = public as $fn$
declare h record; txt text; n int := 0;
begin
  for h in select id from public.houses order by id loop
    txt := public.house_boss_text(h.id);
    if txt is not null then perform public.house_discord_send(h.id, txt); n := n + 1; end if;
  end loop;
  return n;
end $fn$;
revoke execute on function public.send_house_digests() from public, anon, authenticated;

-- ห้องรวมเอาเฉพาะบอสรวม (บอสบ้านไปอยู่ห้องบ้าน) — แก้ digest_text ตรงบรรทัดวนบอส
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.digest_text()'::regprocedure);
  if position('where week_no = cw and house_id is null order by id' in src) > 0 then return; end if;
  src := replace(src, 'where week_no = cw order by id loop', 'where week_no = cw and house_id is null order by id loop');
  if position('house_id is null order by id loop' in src) = 0 then raise exception 'ไม่พบบรรทัดที่ต้องแก้ใน digest_text'; end if;
  execute src;
end $do$;

-- 20:02 ไทย (13:02 UTC) ทุกวัน · เว้นห่างจาก discord-daily 13:00 กับ boss-status 13:03 ที่มีอยู่
select cron.unschedule('discord-house') where exists (select 1 from cron.job where jobname = 'discord-house');
select cron.schedule('discord-house', '2 13 * * *', $c$ select public.send_house_digests(); $c$);

select '072 ok' as ok,
  (select count(*) from public.private_config where key like 'discord_webhook_house_%') as house_webhooks_set,
  public.house_boss_text(1) as preview_wisdom;
