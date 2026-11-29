// ============================================================
// เทส 085_gen5_progression.sql + progression.js
// ฐานทดสอบ = PGlite (Postgres 17 คอมไพล์เป็น WASM) รันในหน่วยความจำของเครื่องนี้เท่านั้น
//   ไม่ต่อเน็ต · ไม่มี URL/คีย์ Supabase ใด ๆ · ไม่แตะฐานจริงของรุ่น 4
// วิธีรัน:  cd backend/test/gen5 && npm install && npm test
// ============================================================
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const MIGRATION = readFileSync(join(repo, "backend", "migrations", "085_gen5_progression.sql"), "utf8");
const Gen5 = createRequire(import.meta.url)(join(repo, "progression.js"));

// ---- โครง Supabase ขั้นต่ำที่ 085 ต้องใช้ (คัดจาก 001/003/026 ตัวจริง) ----
const STUBS = `
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table public.profiles (id uuid primary key, name text not null,
  role text not null default 'student', house_id smallint);
alter table public.profiles enable row level security;
create policy profiles_read on public.profiles for select to authenticated using (true);
grant select on public.profiles to authenticated;

create function public.is_coach() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach') $$;
create function public.is_head_coach() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach' and house_id is null) $$;
create function public.is_ta() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach' and house_id is not null) $$;
create function public.my_house() returns smallint language sql stable security definer set search_path = public as $$
  select house_id from public.profiles where id = auth.uid() $$;
grant execute on function public.is_coach(), public.is_head_coach(), public.is_ta(), public.my_house() to authenticated;

-- นาฬิกาสัปดาห์ของเทส (ตัวจริงคือ week_of_ts(now()) จาก 028)
create table public._test_week (w int not null); insert into public._test_week values (2);
create function public.current_week() returns int language sql stable as $$ select w from public._test_week $$;
grant execute on function public.current_week() to authenticated;
`;

const U = {
  ann:  "00000000-0000-0000-0000-00000000000a",   // นักเรียน บ้าน 1
  bob:  "00000000-0000-0000-0000-00000000000b",   // นักเรียน บ้าน 1
  cat:  "00000000-0000-0000-0000-00000000000c",   // นักเรียน บ้าน 2
  ta1:  "00000000-0000-0000-0000-0000000000a1",   // TA บ้าน 1
  ta2:  "00000000-0000-0000-0000-0000000000a2",   // TA บ้าน 2
  head: "00000000-0000-0000-0000-0000000000ff"    // หัวหน้าโค้ช
};
const LESSONS = [
  { id: "w1-hook",   week_no: 1, ord: 1, title: "Hook 101",    min_seconds: 300, needs_homework: true,  xp_clear: 100, xp_approved: 20 },
  { id: "w1-intro",  week_no: 1, ord: 2, title: "ปฐมนิเทศ",     min_seconds: 60,  needs_homework: false, xp_clear: 50,  xp_approved: 0  },
  { id: "w2-offer",  week_no: 2, ord: 1, title: "Offer",       min_seconds: 300, needs_homework: true,  xp_clear: 100, xp_approved: 20 },
  { id: "w9-future", week_no: 9, ord: 1, title: "ยังไม่ปลดล็อก", min_seconds: 0,   needs_homework: true,  xp_clear: 100, xp_approved: 20 }
];

let db;

async function fresh() {
  const d = new PGlite();
  await d.exec(STUBS);
  await d.exec(MIGRATION);
  await d.exec(MIGRATION);              // รันซ้ำต้องไม่พัง
  await d.query(`insert into public.profiles (id, name, role, house_id) values
    ($1,'ANN','student',1), ($2,'BOB','student',1), ($3,'CAT','student',2),
    ($4,'TA1','coach',1),   ($5,'TA2','coach',2),   ($6,'HEAD','coach',null)`,
    [U.ann, U.bob, U.cat, U.ta1, U.ta2, U.head]);
  for (const l of LESSONS)
    await d.query(`insert into public.gen5_lessons (id, week_no, ord, title, min_seconds, needs_homework, xp_clear, xp_approved)
                   values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [l.id, l.week_no, l.ord, l.title, l.min_seconds, l.needs_homework, l.xp_clear, l.xp_approved]);
  return d;
}

// เรียกในนามผู้ใช้ (role authenticated + jwt sub) แล้วคืนเป็น superuser
async function as(uid, sql, params = []) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || ""]);
  await db.exec(uid === "anon" ? "set role anon" : "set role authenticated");
  try { return await db.query(sql, params); }
  finally { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
}
const rpc = async (uid, fn, ...args) => {
  const ph = args.map((_, i) => "$" + (i + 1)).join(",");
  const r = await as(uid, `select public.${fn}(${ph}) as r`, args);
  return r.rows[0].r;
};
const xpOf = async (uid) => (await db.query("select * from public.gen5_progress where profile_id = $1", [uid])).rows[0];
const ageOpen = (uid, lid, secs) =>
  db.query(`update public.gen5_lesson_progress set opened_at = opened_at - make_interval(secs => $3)
            where profile_id = $1 and lesson_id = $2`, [uid, lid, secs]);
const evCount = async (uid) => +(await db.query("select count(*)::int n from public.gen5_xp_events where profile_id=$1", [uid])).rows[0].n;
const hwId = async (uid, lid) => (await db.query("select id from public.gen5_homework where profile_id=$1 and lesson_id=$2", [uid, lid])).rows[0].id;

before(async () => { db = await fresh(); });

// ------------------------------------------------------------
test("เปิดบทเรียน / กดลิงก์คอนเทนต์ = 0 XP และเปิดซ้ำไม่รีเซ็ตเวลา", async () => {
  const r1 = await rpc(U.ann, "gen5_open_lesson", "w1-hook");
  assert.equal(r1.ok, true); assert.equal(r1.xp, 0);
  const r2 = await rpc(U.ann, "gen5_open_lesson", "w1-hook");
  assert.equal(r2.opened_at, r1.opened_at);
  const p = await xpOf(U.ann);
  assert.equal(p.xp, 0); assert.equal(p.stage, 1); assert.equal(p.stage_title, "เด็กฝึก");
});

test("จบบทเร็วกว่า min_seconds ไม่ได้", async () => {
  const r = await rpc(U.ann, "gen5_complete_lesson", "w1-hook");
  assert.equal(r.ok, false); assert.equal(r.reason, "too_soon");
  assert.ok(r.wait_seconds > 290 && r.wait_seconds <= 300);
  const row = (await db.query("select completed_at from public.gen5_lesson_progress where profile_id=$1 and lesson_id='w1-hook'", [U.ann])).rows[0];
  assert.equal(row.completed_at, null);
});

test("จบบทแล้วแต่ยังไม่ส่งการบ้าน = ยังไม่ได้ XP (ไม่เลื่อนขั้น)", async () => {
  await ageOpen(U.ann, "w1-hook", 301);
  const r = await rpc(U.ann, "gen5_complete_lesson", "w1-hook");
  assert.equal(r.ok, true); assert.equal(r.cleared_now, false); assert.equal(r.needs_homework, true);
  assert.equal((await xpOf(U.ann)).xp, 0);
});

test("จบบท + ส่งการบ้าน = ผ่านบท +100 เลื่อนเป็นขั้น 2", async () => {
  const r = await rpc(U.ann, "gen5_submit_homework", "w1-hook", "https://example.com/ann-hw1", null);
  assert.equal(r.cleared_now, true); assert.equal(r.lesson_done, true);
  const p = await xpOf(U.ann);
  assert.equal(p.xp, 100); assert.equal(p.lessons_cleared, 1); assert.equal(p.stage, 2); assert.equal(p.stage_title, "นักเรียน");
  assert.equal(p.next_stage_xp, 300);
});

test("กดจบซ้ำ / ส่งการบ้านซ้ำ = ไม่นับซ้ำ (unique ledger)", async () => {
  for (let i = 0; i < 3; i++) {
    const c = await rpc(U.ann, "gen5_complete_lesson", "w1-hook"); assert.equal(c.cleared_now, false);
    const s = await rpc(U.ann, "gen5_submit_homework", "w1-hook", null, "แก้คำตอบรอบ " + i); assert.equal(s.cleared_now, false);
  }
  assert.equal((await xpOf(U.ann)).xp, 100);
  assert.equal(await evCount(U.ann), 1);
  assert.equal(+(await db.query("select count(*)::int n from public.gen5_homework where profile_id=$1", [U.ann])).rows[0].n, 1);
});

test("ส่งการบ้านก่อนจบบท: ยังไม่ได้ XP จนกว่าจะจบบท", async () => {
  await rpc(U.bob, "gen5_open_lesson", "w1-hook");
  const s = await rpc(U.bob, "gen5_submit_homework", "w1-hook", null, "คำตอบบ๊อบ");
  assert.equal(s.cleared_now, false); assert.equal(s.lesson_done, false);
  assert.equal((await xpOf(U.bob)).xp, 0);
  await ageOpen(U.bob, "w1-hook", 600);
  const c = await rpc(U.bob, "gen5_complete_lesson", "w1-hook");
  assert.equal(c.cleared_now, true); assert.equal(c.needs_homework, false);
  assert.equal((await xpOf(U.bob)).xp, 100);
});

test("บทที่ไม่มีการบ้าน: จบบทก็ผ่านเลย · ส่งการบ้านไม่ได้", async () => {
  await rpc(U.cat, "gen5_open_lesson", "w1-intro");
  await ageOpen(U.cat, "w1-intro", 61);
  const c = await rpc(U.cat, "gen5_complete_lesson", "w1-intro");
  assert.equal(c.cleared_now, true);
  assert.equal((await xpOf(U.cat)).xp, 50);
  await assert.rejects(rpc(U.cat, "gen5_submit_homework", "w1-intro", null, "x"), /ไม่มีการบ้าน/);
});

test("บทที่ยังไม่ปลดล็อก / ไม่มีอยู่ / ไม่ได้เปิดก่อน / การบ้านว่าง = ถูกปฏิเสธ", async () => {
  await assert.rejects(rpc(U.ann, "gen5_open_lesson", "w9-future"), /ยังไม่ปลดล็อก/);
  await assert.rejects(rpc(U.ann, "gen5_complete_lesson", "w9-future"), /ยังไม่ปลดล็อก/);
  await assert.rejects(rpc(U.ann, "gen5_submit_homework", "w9-future", null, "x"), /ยังไม่ปลดล็อก/);
  await assert.rejects(rpc(U.ann, "gen5_open_lesson", "nope"), /ไม่พบบทเรียน/);
  await assert.rejects(rpc(U.ann, "gen5_complete_lesson", "w2-offer"), /ต้องเปิดบทเรียนก่อน/);
  await assert.rejects(rpc(U.ann, "gen5_submit_homework", "w2-offer", "  ", " "), /ใส่ลิงก์หรือคำตอบ/);
  await assert.rejects(rpc(U.ann, "gen5_submit_homework", "w2-offer", "javascript:alert(1)", null), /gen5_hw_url/);
  await assert.rejects(rpc(null, "gen5_open_lesson", "w1-hook"), /ต้องล็อกอิน/);
});

test("นักเรียนเขียนตาราง XP / ความคืบหน้า / การบ้านตรง ๆ ไม่ได้", async () => {
  await assert.rejects(as(U.ann, "insert into public.gen5_xp_events (profile_id, lesson_id, kind, xp) values ($1,'w2-offer','lesson_clear',9999)", [U.ann]), /permission denied/);
  await assert.rejects(as(U.ann, "update public.gen5_xp_events set revoked_at = null"), /permission denied/);
  await assert.rejects(as(U.ann, "update public.gen5_lesson_progress set opened_at = now() - interval '1 day'"), /permission denied/);
  await assert.rejects(as(U.ann, "update public.gen5_homework set status = 'approved'"), /permission denied/);
  await assert.rejects(as(U.ann, "select public._gen5_try_clear($1, 'w1-hook')", [U.ann]), /permission denied/);
  await assert.rejects(as("anon", "select public.gen5_open_lesson('w1-hook')"), /permission denied/);
  await assert.rejects(as("anon", "select * from public.gen5_progress"), /permission denied/);
});

test("อ่านการบ้าน: เจ้าของ + TA บ้านเดียวกัน + หัวหน้าโค้ช เท่านั้น", async () => {
  const n = async (uid) => (await as(uid, "select count(*)::int n from public.gen5_homework where profile_id = $1", [U.ann])).rows[0].n;
  assert.equal(await n(U.ann), 1);
  assert.equal(await n(U.ta1), 1);
  assert.equal(await n(U.head), 1);
  assert.equal(await n(U.bob), 0);
  assert.equal(await n(U.ta2), 0);
});

test("ตรวจการบ้าน: นักเรียน / TA ต่างบ้าน ตรวจไม่ได้ · TA บ้านเดียวกันอนุมัติ +20 ครั้งเดียว", async () => {
  const id = await hwId(U.ann, "w1-hook");
  await assert.rejects(rpc(U.bob, "gen5_review_homework", id, "approved", null), /เฉพาะโค้ช/);
  await assert.rejects(rpc(U.ta2, "gen5_review_homework", id, "approved", null), /เฉพาะโค้ช/);
  await assert.rejects(rpc(U.ta1, "gen5_review_homework", id, "maybe", null), /approved หรือ rejected/);
  await rpc(U.ta1, "gen5_review_homework", id, "approved", "ดีมาก");
  await rpc(U.ta1, "gen5_review_homework", id, "approved", "ซ้ำ");
  assert.equal((await xpOf(U.ann)).xp, 120);
  assert.equal(await evCount(U.ann), 2);
  await assert.rejects(rpc(U.ann, "gen5_submit_homework", "w1-hook", null, "แก้หลังอนุมัติ"), /อนุมัติแล้ว/);
});

test("ตีกลับ → XP บทนั้นหาย · ส่งใหม่ → กลับมาโดยไม่มีแถวใหม่ · อนุมัติอีกครั้ง → ครบ", async () => {
  const id = await hwId(U.ann, "w1-hook");
  await rpc(U.head, "gen5_review_homework", id, "rejected", "ลิงก์เสีย");
  let p = await xpOf(U.ann); assert.equal(p.xp, 0); assert.equal(p.lessons_cleared, 0); assert.equal(p.stage, 1);
  const s = await rpc(U.ann, "gen5_submit_homework", "w1-hook", "https://example.com/ann-hw1-v2", null);
  assert.equal(s.cleared_now, true);
  assert.equal((await xpOf(U.ann)).xp, 100);                 // โบนัสอนุมัติยังไม่กลับ จนกว่าโค้ชอนุมัติใหม่
  await rpc(U.head, "gen5_review_homework", id, "approved", null);
  assert.equal((await xpOf(U.ann)).xp, 120);
  assert.equal(await evCount(U.ann), 2);
});

test("โค้ชตรวจการบ้านตัวเองไม่ได้", async () => {
  await rpc(U.ta1, "gen5_open_lesson", "w1-hook");
  await rpc(U.ta1, "gen5_submit_homework", "w1-hook", null, "TA ทำเอง");
  await assert.rejects(rpc(U.ta1, "gen5_review_homework", await hwId(U.ta1, "w1-hook"), "approved", null), /ตัวเอง/);
});

test("XP ของบทผูกกับค่าตอนได้รับ: แก้ xp_clear ทีหลังไม่ทำให้ XP เดิมเปลี่ยนหรือได้ซ้ำ", async () => {
  await db.query("update public.gen5_lessons set xp_clear = 500 where id = 'w1-hook'");
  await rpc(U.bob, "gen5_complete_lesson", "w1-hook");
  assert.equal((await xpOf(U.bob)).xp, 100);
  await db.query("update public.gen5_lessons set xp_clear = 100 where id = 'w1-hook'");
});

test("ทุกโปรไฟล์อยู่ใน gen5_progress (คนยังไม่เริ่ม = ขั้น 1, 0 XP)", async () => {
  const r = await db.query("select count(*)::int n, min(stage) s from public.gen5_progress where xp = 0");
  assert.ok(r.rows[0].n >= 2); assert.equal(r.rows[0].s, 1);
});

// ------------------------------------------------------------
test("ตารางขั้นใน SQL ตรงกับ progression.js ทุกแถว และ stageOf ตรงกันทุกค่า", async () => {
  const rows = (await db.query("select stage, min_xp, title from public.gen5_stages order by stage")).rows;
  assert.deepEqual(rows, Gen5.STAGES.map((s) => ({ ...s })));
  for (const x of [-5, 0, 1, 99, 100, 101, 299, 300, 599, 600, 999, 1000, 1499, 1500, 2099, 2100, 2799, 2800, 99999]) {
    const sql = (await db.query("select public.gen5_stage_of($1) s", [x])).rows[0].s;
    assert.equal(Gen5.stageOf(x), sql, "xp=" + x);
  }
  assert.deepEqual(Gen5.stageInfo(150), { xp: 150, stage: 2, title: "นักเรียน", next_stage_xp: 300, pct: 25 });
  assert.equal(Gen5.stageInfo(5000).next_stage_xp, null);
  assert.equal(Gen5.stageInfo(5000).pct, 100);
});

test("โหมด DEMO (progression.js) ได้ผลเท่า SQL ในฉากเดียวกัน", async () => {
  db = await fresh();                                     // ฐานใหม่ ไม่ปนกับเทสด้านบน
  let t = 1_000_000_000_000;
  const demo = Gen5.createDemoStore(LESSONS, { now: () => t, currentWeek: () => 2 });
  const steps = [
    ["open",     U.ann, "w1-hook"],
    ["complete", U.ann, "w1-hook"],                       // เร็วไป
    ["wait",     U.ann, "w1-hook", 301],
    ["complete", U.ann, "w1-hook"],
    ["submit",   U.ann, "w1-hook", null, "คำตอบ"],
    ["submit",   U.ann, "w1-hook", null, "คำตอบซ้ำ"],
    ["open",     U.ann, "w1-intro"], ["wait", U.ann, "w1-intro", 61], ["complete", U.ann, "w1-intro"], ["complete", U.ann, "w1-intro"],
    ["review",   U.head, U.ann, "w1-hook", "approved"],
    ["review",   U.head, U.ann, "w1-hook", "approved"],
    ["review",   U.ta1,  U.ann, "w1-hook", "rejected"],
    ["submit",   U.ann, "w1-hook", "https://example.com/v2", null],
    ["open",     U.ann, "w2-offer"], ["submit", U.ann, "w2-offer", null, "ก่อนจบ"], ["wait", U.ann, "w2-offer", 400], ["complete", U.ann, "w2-offer"],
    ["review",   U.ta1, U.ann, "w2-offer", "approved"]
  ];
  for (const [op, a, b, c, d] of steps) {
    let sqlR, demoR;
    if (op === "wait") { await ageOpen(a, b, c); t += c * 1000; continue; }
    if (op === "open")     { sqlR = await rpc(a, "gen5_open_lesson", b);                 demoR = demo.openLesson(a, b); }
    if (op === "complete") { sqlR = await rpc(a, "gen5_complete_lesson", b);             demoR = demo.completeLesson(a, b); }
    if (op === "submit")   { sqlR = await rpc(a, "gen5_submit_homework", b, c, d);       demoR = demo.submitHomework(a, b, c, d); }
    if (op === "review")   { sqlR = await rpc(a, "gen5_review_homework", await hwId(b, c), d, null); demoR = demo.reviewHomework(a, b, c, d); }
    for (const k of ["ok", "cleared_now", "needs_homework", "lesson_done", "reason", "status"])
      if (k in demoR || k in sqlR) assert.equal(demoR[k], sqlR[k], `${op} ${b}/${c}: ${k}`);
    const s = await xpOf(U.ann), m = demo.progressOf(U.ann);
    assert.equal(m.xp, s.xp, `${op}: xp`); assert.equal(m.stage, s.stage); assert.equal(m.lessons_cleared, s.lessons_cleared);
  }
  const final = await xpOf(U.ann);
  assert.equal(final.xp, 100 + 50 + 100 + 20);           // hook (อนุมัติถูกถอนแล้วยังไม่อนุมัติใหม่) + intro + offer + โบนัส offer
  assert.equal(final.stage, 2);
});
