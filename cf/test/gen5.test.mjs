// GEN5 progression บน Worker + D1 (Miniflare local) · ยิง HTTP จริงทุกข้อ
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { start, bkkDay } from "./harness.mjs";

const Gen5 = createRequire(import.meta.url)(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "progression.js"));

let h, U = {};
const LESSONS = [
  { id: "w1-hook",  week_no: 1, title: "Hook 101", min_seconds: 300, content_url: "https://example.com/lesson/hook" },
  { id: "w1-intro", week_no: 1, title: "ปฐมนิเทศ", min_seconds: 60, needs_homework: false },
  { id: "w1-offer", week_no: 1, title: "Offer",    min_seconds: 300 },
  { id: "w2-story", week_no: 2, title: "Story",    min_seconds: 300, content_url: "https://example.com/lesson/story-secret" }
];
const post = (who, path, body = {}) => h.call("POST", path, { cookie: U[who].cookie, body });
const get = (who, path) => h.call("GET", path, { cookie: U[who].cookie });
const open = (who, l) => post(who, `/api/gen5/lessons/${l}/open`);
const complete = (who, l) => post(who, `/api/gen5/lessons/${l}/complete`);
const hw = (who, l, url, text) => post(who, `/api/gen5/lessons/${l}/homework`, { url, text });
const me = async (who) => (await get(who, "/api/gen5/me")).data;
const hwId = async (who, l) => (await h.db.prepare("select id from gen5_homework where profile_id = ?1 and lesson_id = ?2").bind(U[who].id, l).first()).id;
const seenAt = async (id) => (await h.db.prepare("select submitted_at from gen5_homework where id = ?1").bind(id).first()).submitted_at;
const review = async (who, id, status, note, submitted_at) =>
  post(who, `/api/gen5/homework/${id}/review`, { status, note, submitted_at: submitted_at ?? await seenAt(id) });
const evCount = async (who) => (await h.db.prepare("select count(*) n from gen5_xp_events where profile_id = ?1").bind(U[who].id).first()).n;
const seq = async () => (await h.call("GET", "/api/version")).data.seq;

before(async () => {
  h = await start();
  await h.db.prepare("insert into houses (id, name) values (1, 'A'), (2, 'B')").run();
  U.head = await h.player("head@example.test", "HEAD", { role: "coach" });
  U.ta1 = await h.player("ta1@example.test", "TA1", { role: "coach", house: 1 });
  U.ta2 = await h.player("ta2@example.test", "TA2", { role: "coach", house: 2 });
  U.ann = await h.player("ann@example.test", "ANN", { house: 1 });
  U.bob = await h.player("bob@example.test", "BOB", { house: 1 });
  U.cat = await h.player("cat@example.test", "CAT", { house: 2 });
  for (const l of LESSONS) {
    const r = await h.call("PUT", `/api/gen5/lessons/${l.id}`, { cookie: U.head.cookie, body: l });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
});
after(async () => { await h.dispose(); });

// ------------------------------------------------------------
test("รุ่น 5 ยังไม่ตั้งวันเริ่ม = ทุกบทล็อก (ไม่ใช้นาฬิการุ่น 4)", async () => {
  const r = await open("ann", "w1-hook");
  assert.equal(r.status, 403); assert.match(r.data.error, /ยังไม่เริ่ม/);
});

test("ตั้งวันเริ่ม = วันนี้ → สัปดาห์ 1 เปิด สัปดาห์ 2 ยังล็อก · นักเรียนตั้งเองไม่ได้", async () => {
  assert.equal((await post("ann", "/api/gen5/settings", { start_date: bkkDay(0) })).status, 403);
  assert.equal((await post("ta1", "/api/gen5/settings", { start_date: bkkDay(0) })).status, 403);
  for (const bad of ["2026-99-99", "2026-02-30", "30/11/2026", 20261130])            // [justice2 2]
    assert.equal((await post("head", "/api/gen5/settings", { start_date: bad })).status, 400, String(bad));
  await h.db.prepare("update gen5_settings set start_date = '2026-99-99' where id = 1").run();   // ค่าเพี้ยนหลุดเข้าฐานได้ก็ยังล็อก
  assert.equal((await open("ann", "w2-story")).status, 403);
  const s = await post("head", "/api/gen5/settings", { start_date: bkkDay(0) });
  assert.equal(s.status, 200); assert.equal(s.data.hw_counts_when, "submitted");
  const l = (await get("ann", "/api/gen5/lessons")).data;
  assert.equal(l.week, 1);
  assert.deepEqual(l.lessons.map((x) => [x.id, x.unlocked]), [["w1-hook", true], ["w1-intro", true], ["w1-offer", true], ["w2-story", false]]);
  assert.equal(l.lessons.find((x) => x.id === "w2-story").content_url, null);           // [justice2 5] บทล็อกไม่ส่งลิงก์
  assert.equal(l.lessons.find((x) => x.id === "w1-hook").content_url, "https://example.com/lesson/hook");
  const r = await open("ann", "w2-story");
  assert.equal(r.status, 403); assert.match(r.data.error, /สัปดาห์ 2/);
});

test("เปิดบท / กดลิงก์คอนเทนต์ = 0 XP · เปิดซ้ำไม่รีเซ็ตเวลา", async () => {
  const a = await open("ann", "w1-hook"), b = await open("ann", "w1-hook");
  assert.equal(a.data.xp, 0); assert.equal(b.data.opened_at, a.data.opened_at);
  assert.equal((await me("ann")).xp, 0);
});

test("จบบทเร็วกว่า min_seconds ไม่ได้", async () => {
  const r = await complete("ann", "w1-hook");
  assert.equal(r.data.ok, false); assert.equal(r.data.reason, "too_soon");
  assert.ok(r.data.wait_seconds > 290);
});

test("จบบทแต่ยังไม่ส่งการบ้าน = ยังไม่ได้ XP", async () => {
  await h.ageOpen(U.ann.id, "w1-hook", 301);
  const r = await complete("ann", "w1-hook");
  assert.equal(r.data.ok, true); assert.equal(r.data.cleared, false); assert.equal(r.data.needs_homework, true);
  assert.equal((await me("ann")).xp, 0);
});

test("จบบท + ส่งการบ้าน = ผ่านบท +100 ขั้น 2 · กระดาน + เลขรุ่นอัปเดตทันที", async () => {
  const s0 = await seq();
  const r = await hw("ann", "w1-hook", "https://example.com/ann1", null);
  assert.equal(r.status, 200); assert.equal(r.data.cleared_now, true);
  const m = await me("ann");
  assert.deepEqual(m, { xp: 100, lessons_cleared: 1, stage: 2, stage_title: "นักเรียน", next_stage_xp: 300 });
  assert.ok((await seq()) > s0);
  const lb = (await h.call("GET", "/api/leaderboard")).data.rows.find((x) => x.id === U.ann.id);
  assert.equal(lb.gen5_xp, 100); assert.equal(lb.stage, 2);
});

test("กดจบซ้ำ / ส่งการบ้านซ้ำ / ยิงพร้อมกัน = ไม่นับซ้ำ", async () => {
  for (let i = 0; i < 3; i++) {
    assert.equal((await complete("ann", "w1-hook")).data.cleared_now, false);
    assert.equal((await hw("ann", "w1-hook", null, "แก้รอบ " + i)).data.cleared_now, false);
  }
  await Promise.all([1, 2, 3, 4].map(() => complete("ann", "w1-hook")));
  await Promise.all([1, 2, 3, 4].map((i) => hw("ann", "w1-hook", null, "พร้อมกัน " + i)));
  assert.equal((await me("ann")).xp, 100);
  assert.equal(await evCount("ann"), 1);
});

test("[justice 1] โค้ชอนุมัติก่อนนักเรียนจบบท = ยังไม่ได้โบนัส · จบบทแล้วได้ครบ 120", async () => {
  await open("bob", "w1-hook");
  await hw("bob", "w1-hook", null, "ส่งก่อนเรียนจบ");
  assert.equal((await me("bob")).xp, 0);
  assert.equal((await review("ta1", await hwId("bob", "w1-hook"), "approved")).status, 200);
  assert.equal((await me("bob")).xp, 0);                // ไม่ได้โบนัสถ้ายังไม่จบบท
  await h.ageOpen(U.bob.id, "w1-hook", 301);
  const c = await complete("bob", "w1-hook");
  assert.equal(c.data.cleared_now, true);
  assert.equal((await me("bob")).xp, 120);
});

test("[justice 2] บทไม่มีการบ้าน = 0 XP · ตั้ง XP ให้บทไม่มีการบ้าน หรือ min_seconds < 60 ไม่ได้", async () => {
  await open("cat", "w1-intro"); await h.ageOpen(U.cat.id, "w1-intro", 61);
  const c = await complete("cat", "w1-intro");
  assert.equal(c.data.cleared, true);
  const m = await me("cat"); assert.equal(m.xp, 0); assert.equal(m.lessons_cleared, 1);
  const bad1 = await h.call("PUT", "/api/gen5/lessons/w1-bad", { cookie: U.head.cookie, body: { week_no: 1, title: "x", needs_homework: false, xp_clear: 100 } });
  assert.equal(bad1.status, 400);
  const bad2 = await h.call("PUT", "/api/gen5/lessons/w1-bad", { cookie: U.head.cookie, body: { week_no: 1, title: "x", min_seconds: 0 } });
  assert.equal(bad2.status, 400);
  assert.equal((await hw("cat", "w1-intro", null, "x")).status, 400);
});

test("ไม่เปิดบทก่อน / บทไม่มี / การบ้านว่าง / ลิงก์ไม่ใช่ http / ไม่ล็อกอิน / ไม่มีตัวละคร = ถูกปฏิเสธ", async () => {
  assert.equal((await complete("ann", "w1-offer")).status, 409);
  assert.equal((await open("ann", "nope-lesson")).status, 404);
  assert.equal((await hw("ann", "w1-offer", " ", " ")).status, 400);
  assert.equal((await hw("ann", "w1-offer", "javascript:alert(1)", null)).status, 400);
  assert.equal((await h.call("POST", "/api/gen5/lessons/w1-hook/open", { body: {} })).status, 401);
  const ghost = await h.login("ghost@example.test");
  assert.equal((await h.call("POST", "/api/gen5/lessons/w1-hook/open", { cookie: ghost.cookie, body: {} })).status, 403);
  for (const act of ["open", "complete", "homework"]) {
    const form = await h.call("POST", `/api/gen5/lessons/w1-hook/${act}`, { cookie: U.ann.cookie, headers: { "content-type": "text/plain" } });
    assert.equal(form.status, 415, act);
    const evil = await h.call("POST", `/api/gen5/lessons/w1-hook/${act}`, { cookie: U.ann.cookie, body: {}, headers: { origin: "https://evil.example" } });
    assert.equal(evil.status, 403, act);
  }
});

test("ตรวจการบ้าน: นักเรียน / TA ต่างบ้าน / ตรวจของตัวเอง ไม่ได้ · TA บ้านเดียวกันอนุมัติ +20 ครั้งเดียว", async () => {
  const id = await hwId("ann", "w1-hook");
  assert.equal((await review("bob", id, "approved")).status, 403);
  assert.equal((await review("ta2", id, "approved")).status, 403);
  assert.equal((await review("ta1", id, "maybe")).status, 400);
  assert.equal((await post("ta1", `/api/gen5/homework/${id}/review`, { status: "approved" })).status, 400);   // ไม่บอกฉบับที่ดู
  /* [justice2 4] โค้ชเปิดดูฉบับหนึ่ง แล้วนักเรียนแก้ก่อนกดอนุมัติ → อนุมัติไม่ผ่าน */
  const seen = await seenAt(id);
  await new Promise((r) => setTimeout(r, 5));
  await hw("ann", "w1-hook", null, "สลับเป็นของมั่ว");
  assert.equal((await review("ta1", id, "approved", null, seen)).status, 409);
  assert.equal((await me("ann")).xp, 100);
  assert.equal((await review("ta1", id, "approved", "ดี")).status, 200);
  assert.equal((await review("ta1", id, "approved", "ซ้ำ")).status, 200);
  assert.equal((await me("ann")).xp, 120);
  assert.equal(await evCount("ann"), 2);
  assert.equal((await hw("ann", "w1-hook", null, "แก้หลังอนุมัติ")).status, 409);
  await open("ta1", "w1-hook"); await hw("ta1", "w1-hook", null, "TA ทำเอง");
  assert.equal((await review("ta1", await hwId("ta1", "w1-hook"), "approved")).status, 403);
});

test("[justice 3] ตีกลับ → XP บทนั้นหายทั้งหมด · จบบทซ้ำไม่คืน · ส่งใหม่คืนแถวเดิม · อนุมัติใหม่ครบ", async () => {
  const id = await hwId("ann", "w1-hook");
  await review("head", id, "rejected", "ลิงก์เสีย");
  assert.deepEqual(await me("ann"), { xp: 0, lessons_cleared: 0, stage: 1, stage_title: "เด็กฝึก", next_stage_xp: 100 });
  assert.equal((await complete("ann", "w1-hook")).data.cleared, false);
  assert.equal((await me("ann")).xp, 0);
  const s = await hw("ann", "w1-hook", "https://example.com/ann1-v2", null);
  assert.equal(s.data.cleared_now, true);
  assert.equal((await me("ann")).xp, 100);
  await review("head", id, "approved");
  assert.equal((await me("ann")).xp, 120);
  assert.equal(await evCount("ann"), 2);
});

test("[justice 5] คนอื่นเห็นแค่ยอดรวม · รายการรอตรวจของ TA เห็นเฉพาะบ้านตัวเอง", async () => {
  await open("cat", "w1-hook"); await hw("cat", "w1-hook", null, "ของแคท");
  await open("bob", "w1-offer"); await hw("bob", "w1-offer", null, "ของบ๊อบ");
  const ta1 = (await get("ta1", "/api/gen5/homework")).data.homework.map((x) => x.name);
  const ta2 = (await get("ta2", "/api/gen5/homework")).data.homework.map((x) => x.name);
  const head = (await get("head", "/api/gen5/homework")).data.homework.map((x) => x.name);
  assert.deepEqual(ta1, ["BOB"]); assert.deepEqual(ta2, ["CAT"]);
  assert.ok(head.includes("BOB") && head.includes("CAT") && head.includes("TA1"));
  assert.equal((await get("ann", "/api/gen5/homework")).status, 403);
  const lb = await h.call("GET", "/api/leaderboard");
  const keys = Object.keys(lb.data.rows[0]).sort();
  assert.ok(!keys.some((k) => /email|revoked|answer|note|hw/.test(k)), keys.join(","));
});

test("[DIABLO 01:41] โหมดรอโค้ชอนุมัติ: ที่ส่งแต่ยังไม่ตรวจถูกถอนทั้งรุ่น · อนุมัติแล้วได้ · สลับกลับคืนให้", async () => {
  await h.ageOpen(U.cat.id, "w1-hook", 301); await complete("cat", "w1-hook");
  assert.equal((await me("cat")).xp, 100);              // โหมดเริ่มต้น: ส่งแล้วนับเลย
  const r = await post("head", "/api/gen5/settings", { hw_counts_when: "approved" });
  assert.equal(r.data.hw_counts_when, "approved");
  assert.equal((await me("cat")).xp, 0);                 // ยังไม่ตรวจ → ถอน
  assert.equal((await me("ann")).xp, 120);               // อนุมัติแล้ว → คงอยู่
  await review("ta2", await hwId("cat", "w1-hook"), "approved");
  assert.equal((await me("cat")).xp, 120);
  await h.ageOpen(U.bob.id, "w1-offer", 301); await complete("bob", "w1-offer");
  assert.equal((await me("bob")).xp, 120);               // w1-offer ยังไม่ตรวจ → ยังไม่นับ
  await post("head", "/api/gen5/settings", { hw_counts_when: "submitted" });
  assert.equal((await me("bob")).xp, 220);
  assert.equal((await post("head", "/api/gen5/settings", { hw_counts_when: "maybe" })).status, 400);
});

test("แก้บทเรียนทีหลัง: xp ของแถวที่ได้ไปแล้วคงเดิม · บทถูกแก้เป็นไม่มีการบ้านหลังตีกลับ ก็ไม่คืน XP", async () => {
  await h.call("PUT", "/api/gen5/lessons/w1-hook", { cookie: U.head.cookie, body: { week_no: 1, title: "Hook 101", xp_clear: 500 } });
  assert.equal((await me("ann")).xp, 120);
  const id = await hwId("bob", "w1-offer");
  await review("ta1", id, "rejected");
  assert.equal((await me("bob")).xp, 120);
  await h.call("PUT", "/api/gen5/lessons/w1-offer", { cookie: U.head.cookie, body: { week_no: 1, title: "Offer", needs_homework: false } });
  await complete("bob", "w1-offer");
  assert.equal((await me("bob")).xp, 120);
});

test("Cron Trigger คำนวณกระดานใหม่ได้ และไม่ bump เลขรุ่น", async () => {
  await h.db.prepare("update leaderboard_cache set gen5_xp = 9999").run();
  const s0 = await seq();
  const res = await h.mf.getWorker().then((w) => w.scheduled({ cron: "* * * * *" }));
  assert.equal(res.outcome, "ok");
  const row = (await h.call("GET", "/api/leaderboard")).data.rows.find((x) => x.id === U.ann.id);
  assert.equal(row.gen5_xp, 120);
  assert.equal(await seq(), s0);
});

// ------------------------------------------------------------
test("ตารางขั้นใน D1 ตรงกับ progression.js", async () => {
  const rows = (await h.db.prepare("select stage, min_xp, title from gen5_stages order by stage").all()).results;
  assert.deepEqual(rows, Gen5.STAGES.map((s) => ({ ...s })));
  assert.deepEqual(Gen5.stageInfo(150), { xp: 150, stage: 2, title: "นักเรียน", next_stage_xp: 300, pct: 25 });
});

test("โหมด DEMO (progression.js) ได้ผลเท่า Worker ในฉากเดียวกัน", async () => {
  const h2 = await start();
  try {
    await h2.db.prepare("insert into houses (id, name) values (1, 'A')").run();
    const head = await h2.player("h@example.test", "HD", { role: "coach" });
    const ta = await h2.player("t@example.test", "TT", { role: "coach", house: 1 });
    const s = await h2.player("s@example.test", "SS", { house: 1 });
    for (const l of LESSONS) await h2.call("PUT", `/api/gen5/lessons/${l.id}`, { cookie: head.cookie, body: l });
    await h2.call("POST", "/api/gen5/settings", { cookie: head.cookie, body: { start_date: bkkDay(0) } });
    let t = Date.now();
    const demo = Gen5.createDemoStore(LESSONS, { now: () => t, currentWeek: () => 1 });
    const who = { [head.id]: head, [ta.id]: ta, [s.id]: s };
    const W = async (u, method, path, body) => (await h2.call(method, path, { cookie: who[u].cookie, body })).data;
    const hid = async (l) => (await h2.db.prepare("select id from gen5_homework where profile_id=?1 and lesson_id=?2").bind(s.id, l).first()).id;
    const steps = [
      ["open", "w1-hook"], ["complete", "w1-hook"], ["wait", "w1-hook", 301], ["complete", "w1-hook"],
      ["review?", "w1-hook"],                            // ยังไม่มีการบ้าน → ข้าม
      ["hw", "w1-hook", null, "คำตอบ"], ["hw", "w1-hook", null, "ซ้ำ"],
      ["open", "w1-intro"], ["wait", "w1-intro", 61], ["complete", "w1-intro"],
      ["open", "w1-offer"], ["hw", "w1-offer", null, "ก่อนจบ"], ["review", "w1-offer", "approved"],
      ["mode", "approved"], ["review", "w1-hook", "rejected"], ["hw", "w1-hook", "https://example.com/v2", null],
      ["wait", "w1-offer", 400], ["complete", "w1-offer"], ["mode", "submitted"], ["review", "w1-hook", "approved"]
    ];
    for (const [op, l, a, b] of steps) {
      let w, d;
      if (op === "wait") { await h2.ageOpen(s.id, l, a); t += a * 1000; continue; }
      if (op === "review?") continue;
      if (op === "open") { w = await W(s.id, "POST", `/api/gen5/lessons/${l}/open`, {}); d = demo.openLesson(s.id, l); }
      if (op === "complete") { w = await W(s.id, "POST", `/api/gen5/lessons/${l}/complete`, {}); d = demo.completeLesson(s.id, l); }
      if (op === "hw") { w = await W(s.id, "POST", `/api/gen5/lessons/${l}/homework`, { url: a, text: b }); d = demo.submitHomework(s.id, l, a, b); }
      if (op === "review") {
        const id = await hid(l), sa = (await h2.db.prepare("select submitted_at from gen5_homework where id = ?1").bind(id).first()).submitted_at;
        w = await W(ta.id, "POST", `/api/gen5/homework/${id}/review`, { status: a, submitted_at: sa }); d = demo.reviewHomework(ta.id, s.id, l, a);
      }
      if (op === "mode") { await W(head.id, "POST", "/api/gen5/settings", { hw_counts_when: l }); d = demo.setHwCountsWhen(l); w = d; }
      for (const k of ["ok", "cleared_now", "cleared", "needs_homework", "lesson_done", "reason", "status"])
        if (k in d || k in w) assert.equal(d[k], w[k], `${op} ${l}: ${k}`);
      const sv = await W(s.id, "GET", "/api/gen5/me"), dm = demo.progressOf(s.id);
      assert.equal(dm.xp, sv.xp, `${op} ${l}: xp`); assert.equal(dm.stage, sv.stage); assert.equal(dm.lessons_cleared, sv.lessons_cleared);
    }
    assert.equal(demo.progressOf(s.id).xp, 100 + 20 + 0 + 100 + 20);
  } finally { await h2.dispose(); }
});
