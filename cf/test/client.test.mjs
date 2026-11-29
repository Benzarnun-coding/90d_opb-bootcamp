// gen5-client.js (หน้าเกม) — โหมด DEMO + โหมดจริงยิง Worker (Miniflare) + HTML การ์ด
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { start, bkkDay, BASE } from "./harness.mjs";

const req = createRequire(import.meta.url);
const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
globalThis.Gen5 = req(join(repo, "progression.js"));
const C = req(join(repo, "gen5-client.js"));

const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m }; };

test("DEMO: เปิด = 0 XP · เรียนไม่ครบเวลาจบไม่ได้ · จบ + การบ้าน = ผ่านบท ขั้น 2 · เก็บลง storage แล้วโหลดกลับได้", async () => {
  let t = 1_000_000;
  const storage = memStorage();
  const g = C.demo({ storage, now: () => t, currentWeek: () => 1 });
  let d = await g.lessons();
  assert.deepEqual(d.lessons.map((l) => [l.id, l.unlocked]), [["demo-w1-hook", true], ["demo-w1-intro", true], ["demo-w2-offer", false]]);
  assert.equal(d.lessons[2].content_url, null);
  assert.equal((await g.open("demo-w1-hook")).xp, 0);
  assert.equal((await g.complete("demo-w1-hook")).reason, "too_soon");
  t += 61_000;
  assert.equal((await g.complete("demo-w1-hook")).needs_homework, true);
  assert.equal((await g.me()).xp, 0);
  assert.equal((await g.homework("demo-w1-hook", null, "คำตอบ")).cleared_now, true);
  assert.deepEqual(await g.me(), { xp: 100, stage: 2, stage_title: "นักเรียน", next_stage_xp: 300, lessons_cleared: 1 });
  const g2 = C.demo({ storage, now: () => t, currentWeek: () => 1 });           // รีเฟรชหน้า
  assert.equal((await g2.me()).xp, 100);
  assert.equal((await g2.lessons()).lessons[0].cleared, true);
  await assert.rejects(g2.open("demo-w2-offer"), /ยังไม่ปลดล็อก/);
});

test("การ์ด: escape ชื่อบท/ลิงก์ · ลิงก์ที่ไม่ใช่ http ไม่มีปุ่มเปิด · ปุ่มตามสถานะ", () => {
  const me = { xp: 150, lessons_cleared: 1 };
  const html = C.cardHTML({ lessons: [
    { id: "a1", week_no: 1, title: '<img src=x onerror="alert(1)">', content_url: "javascript:alert(1)", unlocked: true, needs_homework: true, opened_at: null, completed_at: null, hw_status: null, cleared: false },
    { id: "a2", week_no: 1, title: "ปกติ", content_url: 'https://example.com/a"b', unlocked: true, needs_homework: true, opened_at: 1, completed_at: null, hw_status: null, cleared: false },
    { id: "a3", week_no: 1, title: "ผ่านแล้ว", content_url: "https://example.com/c", unlocked: true, needs_homework: true, opened_at: 1, completed_at: 2, hw_status: "approved", cleared: true },
    { id: "a4", week_no: 3, title: "ล็อก", content_url: null, unlocked: false, needs_homework: true, cleared: false }
  ] }, me);
  assert.ok(!html.includes("<img"), "ชื่อบทต้องถูก escape");
  assert.ok(!html.includes("javascript:"), "ลิงก์ javascript: ต้องไม่โผล่");
  assert.ok(html.includes('data-url="https://example.com/a&quot;b"'));
  assert.ok(!/data-id="a1"[^>]*data-g5="open"|data-g5="open" data-id="a1"/.test(html));
  assert.ok(html.includes('data-g5="complete" data-id="a2"'));
  assert.ok(!html.includes('data-id="a3"'), "บทที่ผ่านแล้วไม่มีปุ่ม");
  assert.ok(html.includes("🔒 ปลดล็อกสัปดาห์ 3"));
  assert.ok(html.includes("ขั้น 2") && html.includes("width:25%"));
  assert.equal(C.lessonState({ unlocked: true, cleared: false, hw_status: "rejected" }).k, "rej");
  assert.equal(C.lessonState({ unlocked: true, cleared: false, completed_at: 5, needs_homework: true, hw_status: "submitted" }).k, "wait");
});

// ---------- โหมดจริง: client → Worker (Miniflare) ----------
let h, stu, head;
before(async () => {
  h = await start();
  head = await h.player("head@example.test", "HEAD", { role: "coach" });
  stu = await h.player("stu@example.test", "STU");
  await h.call("PUT", "/api/gen5/lessons/w1-a", { cookie: head.cookie, body: { week_no: 1, title: "บท A", min_seconds: 60, content_url: "https://example.com/a" } });
  await h.call("PUT", "/api/gen5/lessons/w2-b", { cookie: head.cookie, body: { week_no: 2, title: "บท B", content_url: "https://example.com/b" } });
  await h.call("POST", "/api/gen5/settings", { cookie: head.cookie, body: { start_date: bkkDay(0) } });
});
after(async () => { await h.dispose(); });

/* fetch ของเบราว์เซอร์จำลอง: ส่ง cookie + Origin ของหน้าเว็บ */
const browserFetch = (cookie) => (url, opts) => h.mf.dispatchFetch(url, { ...opts, headers: { ...(opts.headers || {}), origin: BASE, ...(cookie ? { cookie } : {}) } });

test("LIVE: client ใช้ API ของ Worker ได้ครบวงจร และได้รูปข้อมูลเดียวกับโหมด DEMO", async () => {
  const g = C.live({ base: BASE, fetchImpl: browserFetch(stu.cookie) });
  let d = await g.lessons();
  assert.equal(d.week, 1);
  assert.deepEqual(d.lessons.map((l) => [l.id, l.unlocked, l.content_url]), [["w1-a", true, "https://example.com/a"], ["w2-b", false, null]]);
  const demoKeys = Object.keys((await C.demo({ storage: memStorage() }).lessons()).lessons[0]).sort();
  for (const k of ["id", "week_no", "title", "content_url", "unlocked", "needs_homework", "opened_at", "completed_at", "hw_status", "cleared"])
    assert.ok(demoKeys.includes(k) && k in d.lessons[0], k);
  assert.equal((await g.open("w1-a")).xp, 0);
  assert.equal((await g.complete("w1-a")).reason, "too_soon");
  await h.ageOpen(stu.id, "w1-a", 61);
  await g.complete("w1-a");
  const r = await g.homework("w1-a", "https://example.com/hw", null);
  assert.equal(r.cleared_now, true);
  assert.equal((await g.me()).stage, 2);
  const html = C.cardHTML(await g.lessons(), await g.me());
  assert.ok(html.includes("ขั้น 2 นักเรียน"));
});

test("LIVE: ไม่ล็อกอิน = error 401 ที่หน้าเว็บแปลงเป็นข้อความได้ · บทล็อก = 403 พร้อมข้อความ", async () => {
  const anon = C.live({ base: BASE, fetchImpl: browserFetch(null) });
  await assert.rejects(anon.lessons(), (e) => e.status === 401);
  const g = C.live({ base: BASE, fetchImpl: browserFetch(stu.cookie) });
  await assert.rejects(g.open("w2-b"), (e) => e.status === 403 && /สัปดาห์ 2/.test(e.message));
});

test("[j4-5] LIVE: ได้ 200 แต่ไม่ใช่ JSON (เช่นหน้าเว็บ 404 ของ Netlify) = error ไม่ค้าง 'กำลังโหลด'", async () => {
  const g = C.live({ base: "", fetchImpl: async () => new Response("<html>not found</html>", { status: 200, headers: { "content-type": "text/html" } }) });
  await assert.rejects(g.lessons(), (e) => e.status === 502);
});
