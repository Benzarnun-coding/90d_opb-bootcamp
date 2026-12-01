// ส่งงาน · ดวล · บอส · GUILD WAR บน Worker + D1 (Miniflare local) — พอร์ตกติกาจาก Supabase 022/048/050–083
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, bkkDay } from "./harness.mjs";
import { weekAt } from "../src/week.js";
/* สัปดาห์ปัจจุบันของรุ่นตามกติกาจริง (ตัดพุธ 20:30) · วันที่ 10 อาจเป็นสัปดาห์ 1 หรือ 2 แล้วแต่วันนี้เป็นวันอะไร */
const weekNow = async () => weekAt((await h.db.prepare("select start_date from cohort_settings where id = 1").first()).start_date, Date.now());

let h, U = {}, n = 0;
const post = (who, path, body = {}) => h.call("POST", path, { cookie: U[who].cookie, body });
const get = (path, who) => h.call("GET", path, who ? { cookie: U[who].cookie } : {});
const submit = (who, url) => post(who, "/api/submissions", { url: url || `https://www.tiktok.com/@x/video/${++n}` });
const setCohort = (sql, ...args) => h.db.prepare(`update cohort_settings set ${sql} where id = 1`).bind(...args).run();
const lb = async (who) => (await get("/api/leaderboard")).data.rows.find((x) => x.id === U[who].id);

before(async () => {
  h = await start();
  await h.db.prepare("insert into houses (id, name) values (1, 'A'), (2, 'B')").run();
  U.head = await h.player("head@example.test", "HEAD", { role: "coach" });
  U.ta1 = await h.player("ta1@example.test", "TA1", { role: "coach", house: 1 });
  U.ta2 = await h.player("ta2@example.test", "TA2", { role: "coach", house: 2 });
  U.ann = await h.player("ann@example.test", "ANN", { house: 1 });
  U.bob = await h.player("bob@example.test", "BOB", { house: 1 });
  U.cat = await h.player("cat@example.test", "CAT", { house: 2 });
  U.dan = await h.player("dan@example.test", "DAN", { house: 2 });
});
after(async () => { await h.dispose(); });

// ================= ส่งงาน =================
test("ส่งงาน: รุ่นยังไม่เริ่มส่งไม่ได้ · เริ่มแล้วได้ day/week/platform จากเซิร์ฟเวอร์ · ลิงก์ซ้ำทั้งรุ่น = 409", async () => {
  assert.equal((await submit("ann")).status, 403);
  await setCohort("start_date = ?1", bkkDay(1));          // พรุ่งนี้ = ยังไม่เริ่ม
  assert.equal((await submit("ann")).status, 403);
  await setCohort("start_date = ?1", bkkDay(-1));         // เมื่อวาน = วันที่ 1 (ก่อนตี 4) หรือ 2 (หลังตี 4)
  const r = await submit("ann", "https://www.TikTok.com/@ann/video/1?utm_source=x");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.platform, "TikTok"); assert.equal(r.data.week_no, 1);
  assert.ok(r.data.day_index === 1 || r.data.day_index === 2, String(r.data.day_index));
  assert.equal((await submit("bob", "https://tiktok.com/@ann/video/1")).status, 409);   // ลิงก์เดียวกันหลัง normalize
  assert.equal((await submit("ann", "javascript:alert(1)")).status, 400);
  assert.equal((await submit("ann", "https://facebook.com/photo/?fbid=1&set=a")).data.platform, "Facebook");
  assert.equal((await submit("ann", "https://facebook.com/photo/?fbid=2&set=a")).status, 200);   // query ที่เป็น id ไม่ถูกตัด
  assert.equal((await h.call("POST", "/api/submissions", { body: { url: "https://x.com/a/1" } })).status, 401);
});

test("เพดานต่อวัน: ส่งเกินได้แต่ไม่นับ (กระดานนับแค่ max_per_day)", async () => {
  await setCohort("max_per_day = 2");
  for (let i = 0; i < 3; i++) assert.equal((await submit("cat")).status, 200);
  assert.equal((await lb("cat")).contents, 2);
  await setCohort("max_per_day = null");
  await h.call("GET", "/api/version");
  await h.mf.getWorker().then((w) => w.scheduled({ cron: "* * * * *" }));
  assert.equal((await lb("cat")).contents, 3);
});

// ================= ดวล =================
let duelId;
test("ดวล: ท้าได้ · ห้ามท้าตัวเอง · ค้างได้คนละ 1 ดวล (ทั้งสองฝั่ง)", async () => {
  assert.equal((await post("ann", "/api/duels", { opponent: U.ann.id })).status, 400);
  const r = await post("ann", "/api/duels", { opponent: U.bob.id });
  assert.equal(r.status, 200); duelId = r.data.id;
  assert.equal((await post("ann", "/api/duels", { opponent: U.cat.id })).status, 409);
  assert.equal((await post("cat", "/api/duels", { opponent: U.bob.id })).status, 409);
  assert.equal((await post("cat", "/api/duels", { opponent: U.dan.id })).status, 200);
});

test("ดวล: คนท้ารับเองไม่ได้ · คนถูกท้ารับ → เริ่มนับวันนี้ 7 วัน · ปิดก่อนครบไม่ได้", async () => {
  assert.equal((await post("ann", `/api/duels/${duelId}/accept`)).status, 409);
  const r = await post("bob", `/api/duels/${duelId}/accept`);
  assert.equal(r.status, 200);
  const d = (await get("/api/duels")).data.duels.find((x) => x.id === duelId);
  assert.equal(d.status, "active"); assert.equal(d.end_day - d.start_day, 6);
  assert.equal((await post("bob", `/api/duels/${duelId}/accept`)).status, 409);       // รับซ้ำไม่ได้
  assert.equal((await post("ann", `/api/duels/${duelId}/close`)).status, 409);
});

test("ดวล: คะแนนสด = ชิ้นที่นับได้ในช่วงดวล · ครบ 7 วันปิดได้ ผู้ชนะถูกต้อง · ผู้ชนะเลือกหมวกได้ครั้งเดียว", async () => {
  await submit("bob"); await submit("bob"); await submit("ann");
  let d = (await get("/api/duels")).data.duels.find((x) => x.id === duelId);
  assert.equal(d.challenger_score, 1 + 3); // ann ส่งไปแล้ว 3 ชิ้นวันนี้ก่อนดวล (นับเพราะวันเดียวกัน) + 1
  assert.equal(d.opponent_score, 2);
  await setCohort("start_date = ?1", bkkDay(-9));         // เลื่อนรุ่นไป 9 วัน = เลยวันสุดท้ายของดวล
  assert.equal((await post("cat", `/api/duels/${duelId}/close`)).status, 200);
  d = (await get("/api/duels")).data.duels.find((x) => x.id === duelId);
  assert.equal(d.status, "done"); assert.equal(d.winner, U.ann.id);
  assert.equal((await post("bob", `/api/duels/${duelId}/hat`, { hat: 3 })).status, 409);
  assert.equal((await post("ann", `/api/duels/${duelId}/hat`, { hat: 3 })).status, 200);
  assert.equal((await post("ann", `/api/duels/${duelId}/hat`, { hat: 4 })).status, 409);
  assert.equal((await post("ann", "/api/duels", { opponent: U.bob.id })).status, 200);  // ดวลจบแล้ว ท้าใหม่ได้
});

test("ดวล: Cron ปิดดวลที่ครบเอง + คำท้าค้างเกิน 7 วันหมดอายุ (แทน duel_housekeeping)", async () => {
  const dc = (await get("/api/duels")).data.duels.find((x) => x.challenger === U.cat.id && x.status === "pending");
  await post("dan", `/api/duels/${dc.id}/accept`);
  const fresh = (await get("/api/duels")).data.duels.find((x) => x.challenger === U.ann.id && x.status === "pending");
  await h.db.prepare("update duels set created_at = created_at - 8 * 86400000 where id = ?1").bind(fresh.id).run();
  await h.db.prepare("update duels set start_day = start_day - 8, end_day = end_day - 8 where id = ?1").bind(dc.id).run();
  await h.mf.getWorker().then((w) => w.scheduled({ cron: "* * * * *" }));
  const all = (await get("/api/duels")).data.duels;
  assert.equal(all.find((x) => x.id === dc.id).status, "done");
  assert.equal(all.find((x) => x.id === fresh.id), undefined);      // expired ไม่อยู่ในรายการ
  assert.equal((await h.db.prepare("select status from duels where id = ?1").bind(fresh.id).first()).status, "expired");
});

// ================= บอส =================
let bossAll, bossH1;
test("บอส: เฉพาะหัวหน้าโค้ชตั้งได้ · ข้อมูลผิดกติกา = 400", async () => {
  /* เดิมฝัง "วันที่ 10 = สัปดาห์ 2" (กติกา 7 วันเก่า) → ตัดพุธ 20:30 แล้ววันอังคารยังเป็นสัปดาห์ 1 = เทสพังตามวัน
     ตั้งวันเริ่มรุ่น (≥ 9 วันก่อน เลยช่วงดวลเหมือนเดิม) ให้วันนี้เป็นสัปดาห์ 2 พอดี · งานที่ส่งก่อนหน้า = สัปดาห์ 1 ไม่นับบอส */
  for (let k = 9; k < 30; k++) if (weekAt(bkkDay(-k), Date.now()) === 2) { await setCohort("start_date = ?1", bkkDay(-k)); break; }
  const w = await weekNow();
  assert.equal(w, 2);
  assert.equal((await post("ta1", "/api/bosses", { week_no: w, name: "X", hp: 10 })).status, 403);
  assert.equal((await post("head", "/api/bosses", { week_no: w, name: "", hp: 10 })).status, 400);
  assert.equal((await post("head", "/api/bosses", { week_no: w, name: "X", hp: 0 })).status, 400);
  let r = await post("head", "/api/bosses", { week_no: w, name: "มังกร", hp: 5, emoji: "🐉" });
  assert.equal(r.status, 200); bossAll = r.data.id;
  r = await post("head", "/api/bosses", { week_no: w, house_id: 1, name: "สิงโต", hp: 100 });
  bossH1 = r.data.id;
});

test("บอส: คริสุ่มตอนส่งเมื่อมีบอส · ผลจำต่อ (คน + ลิงก์) ลบแล้วส่งซ้ำได้ค่าเดิม · หัวหน้าโค้ชไม่ติดคริ", async () => {
  await setCohort("crit3 = 1.0, crit5 = 0, crit10 = 0");     // คริ x3 ทุกชิ้น
  const r = await submit("ann", "https://www.tiktok.com/@ann/video/boss1");
  assert.equal(r.data.crit, 3);
  await h.db.prepare("delete from submissions where id = ?1").bind(r.data.id).run();
  await setCohort("crit3 = 0, crit5 = 0, crit10 = 0");
  assert.equal((await submit("ann", "https://www.tiktok.com/@ann/video/boss1")).data.crit, 3);
  assert.equal((await submit("ann", "https://www.tiktok.com/@ann/video/boss2")).data.crit, 1);
  await setCohort("crit3 = 1.0");
  assert.equal((await submit("head", "https://www.tiktok.com/@head/video/1")).data.crit, 1);
  await setCohort("crit3 = 0");
});

test("บอส: ดาเมจ = ผลรวม crit ของชิ้นที่นับได้ · บอสบ้านนับเฉพาะคนบ้านนั้น · ล้มแล้ว dead + first blood / last hit", async () => {
  await submit("cat");                                     // บ้าน 2 → ตีบอสทั้งรุ่น ไม่ตีบอสบ้าน 1
  const b = (await get("/api/bosses")).data.bosses;
  const all = b.find((x) => x.id === bossAll), h1 = b.find((x) => x.id === bossH1);
  assert.equal(all.damage, 3 + 1 + 1 + 1); assert.equal(all.dead, true); assert.equal(all.crits, 1); assert.equal(all.fighters, 3);
  assert.equal(h1.damage, 3 + 1); assert.equal(h1.dead, false); assert.equal(h1.fighters, 1);
  const hits = (await get(`/api/bosses/${bossAll}/hits`)).data;
  assert.equal(hits.damage, all.damage); assert.equal(hits.dead, true);
  const ann = hits.hits.find((x) => x.profile_id === U.ann.id);
  assert.equal(ann.hits, 4); assert.equal(ann.first_blood, true); assert.equal(ann.best_crit, 3);
  assert.equal(hits.hits.filter((x) => x.last_hit).length, 1);
  assert.ok(hits.hits.every((x) => x.killer));
});

test("บอส: ตั้งช่วงเวลาเอง (start_at) นับเฉพาะงานหลัง start_at · ลบบอสได้เฉพาะหัวหน้าโค้ช", async () => {
  const w = await weekNow();
  const r = await post("head", "/api/bosses", { week_no: w, name: "ร่างสุดท้าย", hp: 50, start_at: Date.now() });
  assert.equal(r.status, 200);
  assert.equal((await get("/api/bosses")).data.bosses.find((x) => x.id === r.data.id).damage, 0);
  await submit("bob");
  assert.equal((await get("/api/bosses")).data.bosses.find((x) => x.id === r.data.id).damage, 1);
  assert.equal((await h.call("DELETE", `/api/bosses/${r.data.id}`, { cookie: U.ta1.cookie, body: {} })).status, 403);
  assert.equal((await h.call("DELETE", `/api/bosses/${r.data.id}`, { cookie: U.head.cookie, body: {} })).status, 200);
});

// ================= GUILD WAR =================
let sAnn, sAnnBlog, sTa, sHead;
test("GUILD WAR: ยังไม่เปิด = ส่งประกวดไม่ได้ · เฉพาะหัวหน้าโค้ชตั้งช่วงเวลา", async () => {
  const s = await submit("ann", "https://www.threads.net/@ann/post/gw1");
  sAnn = s.data.id;
  assert.equal((await post("ann", `/api/guildwar/${sAnn}/toggle`)).status, 403);
  assert.equal((await post("ta1", "/api/guildwar/settings", { sub_from: 1 })).status, 403);
  assert.equal((await post("head", "/api/guildwar/settings", { sub_from: Date.now() + 10, sub_to: Date.now() - 10 })).status, 400);
  const t = Date.now();
  assert.equal((await post("head", "/api/guildwar/settings", { sub_from: t - 3600e3, sub_to: t + 3600e3 })).status, 200);
});

test("GUILD WAR: เลือกงานของตัวเองในช่วงแข่ง · แพลตฟอร์มที่นับเท่านั้น · คนละ ≤ 3 · กดซ้ำ = ถอน", async () => {
  assert.deepEqual((await post("ann", `/api/guildwar/${sAnn}/toggle`)).data, { on: true, n: 1 });
  assert.equal((await post("bob", `/api/guildwar/${sAnn}/toggle`)).status, 404);           // ไม่ใช่งานของตัวเอง
  sAnnBlog = (await submit("ann", "https://myblog.example.com/post-1")).data.id;
  assert.equal((await post("ann", `/api/guildwar/${sAnnBlog}/toggle`)).status, 400);
  const extra = [];
  for (let i = 0; i < 3; i++) extra.push((await submit("ann", `https://www.facebook.com/ann/posts/${i}`)).data.id);
  assert.equal((await post("ann", `/api/guildwar/${extra[0]}/toggle`)).data.n, 2);
  assert.equal((await post("ann", `/api/guildwar/${extra[1]}/toggle`)).data.n, 3);
  assert.equal((await post("ann", `/api/guildwar/${extra[2]}/toggle`)).status, 409);
  assert.deepEqual((await post("ann", `/api/guildwar/${extra[1]}/toggle`)).data, { on: false, n: 2 });
  const old = (await h.db.prepare("select id from submissions where profile_id = ?1 order by id limit 1").bind(U.cat.id).first()).id;
  await h.db.prepare("update submissions set created_at = created_at - 2 * 3600000, platform = 'Threads' where id = ?1").bind(old).run();
  assert.equal((await post("cat", `/api/guildwar/${old}/toggle`)).status, 400);            // ส่งก่อนเปิดศึก
});

test("GUILD WAR: กรอกยอด แต้ม = ไลก์ + คอมเมนต์×3 + แชร์×5 (เพดาน 1,000) · ทีม TA / นักเรียน · หัวหน้าโค้ชลงโชว์ไม่นับ", async () => {
  assert.equal((await post("ann", `/api/guildwar/${sAnn}/score`, { likes: 10, comments: 2, shares: 1 })).data.pts, 21);
  assert.equal((await post("ann", `/api/guildwar/${sAnn}/score`, { likes: -1, comments: 0, shares: 0 })).status, 400);
  assert.equal((await post("bob", `/api/guildwar/${sAnn}/score`, { likes: 1, comments: 0, shares: 0 })).status, 404);
  sTa = (await submit("ta1", "https://www.tiktok.com/@ta1/video/gw")).data.id;
  await post("ta1", `/api/guildwar/${sTa}/toggle`);
  assert.equal((await post("ta1", `/api/guildwar/${sTa}/score`, { likes: 0, comments: 0, shares: 300 })).data.pts, 1000);
  sHead = (await submit("head", "https://www.tiktok.com/@head/video/gw")).data.id;
  await post("head", `/api/guildwar/${sHead}/toggle`);
  await post("head", `/api/guildwar/${sHead}/score`, { likes: 500, comments: 0, shares: 0 });
  const b = (await get("/api/guildwar")).data;
  assert.equal(b.totals.ta, 1000); assert.equal(b.totals.st, 21);
  assert.equal(b.totals.ta_in, 1); assert.equal(b.totals.ta_all, 2); assert.equal(b.totals.st_in, 1);
  assert.equal(b.entries.find((x) => x.sub_id === sHead).team, "HEAD");
  assert.equal(b.entries.reduce((a, x) => a + x.pts, 0), 1000 + 21 + 500);
});

test("GUILD WAR: หัวหน้าโค้ชวางยอดจริง = ✔ · รอบสุดท้ายอ้างเกินจริง > 10% และ > 3 แต้ม = ตัดสิทธิ์ (0 แต้ม)", async () => {
  assert.equal((await post("ta1", "/api/guildwar/set", { rows: [] })).status, 403);
  let r = await post("head", "/api/guildwar/set", { rows: [{ sub_id: sAnn, likes: 10, comments: 2, shares: 1 }] });
  assert.deepEqual(r.data, { n: 1, dq: 0 });
  assert.equal((await get("/api/guildwar")).data.entries.find((x) => x.sub_id === sAnn).verified, true);
  await post("ann", `/api/guildwar/${sAnn}/score`, { likes: 100, comments: 0, shares: 0 });     // อ้าง 100
  await post("ta1", `/api/guildwar/${sTa}/score`, { likes: 20, comments: 0, shares: 0 });       // อ้าง 20
  await h.db.prepare("update guild_war_settings set sub_to = ?1 where id = 1").bind(Date.now() - 1).run();   // ปิดศึก
  assert.equal((await post("ann", `/api/guildwar/${sAnn}/score`, { likes: 1, comments: 0, shares: 0 })).status, 403);
  assert.equal((await post("ann", `/api/guildwar/${sAnnBlog}/toggle`)).status, 403);
  r = await post("head", "/api/guildwar/set", { final: true, rows: [
    { sub_id: sAnn, likes: 50, comments: 0, shares: 0 },     // อ้าง 100 จริง 50 → dq
    { sub_id: sTa, likes: 19, comments: 0, shares: 0 }       // อ้าง 20 จริง 19 → ต่างไม่ถึง 3 แต้ม → ไม่ dq
  ] });
  assert.deepEqual(r.data, { n: 2, dq: 1 });
  const b = (await get("/api/guildwar")).data;
  const a = b.entries.find((x) => x.sub_id === sAnn), t = b.entries.find((x) => x.sub_id === sTa);
  assert.equal(a.dq, true); assert.equal(a.pts, 0);
  assert.equal(t.dq, false); assert.equal(t.pts, 19);
  assert.equal(b.totals.st, 0 + (b.entries.filter((x) => x.team === "student" && x.sub_id !== sAnn).reduce((s, x) => s + x.pts, 0)));
});

test("อ่านสาธารณะ (ไม่ล็อกอิน) ได้: ดวล / บอส / guild war · เขียนต้องล็อกอิน", async () => {
  for (const p of ["/api/duels", "/api/bosses", "/api/guildwar"]) assert.equal((await get(p)).status, 200, p);
  assert.equal((await h.call("POST", "/api/duels", { body: { opponent: U.bob.id } })).status, 401);
  assert.equal((await h.call("POST", `/api/guildwar/${sAnn}/toggle`, { body: {} })).status, 401);
});

// ================= justice รอบ 4 =================
test("[j4-1] รายการดวลคิดคะแนนในคำสั่งเดียว: ดวลเยอะก็ยังตอบได้และคะแนนตรง", async () => {
  for (let i = 0; i < 30; i++)
    await h.db.prepare("insert into duels (challenger, opponent, status, start_day, end_day, winner, created_at) values (?1, ?2, 'done', 1, 7, ?1, ?3)")
      .bind(U.cat.id, U.dan.id, Date.now()).run();
  const r = await get("/api/duels");
  assert.equal(r.status, 200);
  assert.ok(r.data.duels.length >= 30);
  const d = r.data.duels.find((x) => x.challenger === U.cat.id && x.start_day === 1 && x.end_day === 7);
  const expect = (await h.db.prepare("select count(*) n from submissions where profile_id = ?1 and status = 'approved' and day_index between 1 and 7").bind(U.cat.id).first()).n;
  assert.equal(d.challenger_score, expect);
});

test("[j4-2] ชนิดข้อมูลผิดถูกปฏิเสธ: เวลา guild war แบบข้อความ / cap ไม่ใช่ตัวเลข / บอส start_at ข้อความ / emoji ยาว / body null", async () => {
  for (const bad of [{ sub_from: "2030-01-01", sub_to: "2030-02-01" }, { max_per: 2.5 }, { cap: "abc" }, { platforms: "Facebook" }, { platforms: [1, 2] }])
    assert.equal((await post("head", "/api/guildwar/settings", bad)).status, 400, JSON.stringify(bad));
  for (const bad of [{ week_no: 2, name: "x", hp: 5, start_at: "2026-12-01" }, { week_no: 2, name: "x", hp: 5, emoji: "👹".repeat(9) }, { week_no: 2, name: "x", hp: 5, skin: 5 }])
    assert.equal((await post("head", "/api/bosses", bad)).status, 400, JSON.stringify(bad));
  const nul = await h.call("POST", "/api/bosses", { cookie: U.head.cookie, headers: { "content-type": "application/json" } });
  assert.equal(nul.status, 400);
  assert.equal((await post("ann", "/api/duels", { opponent: { id: 1 } })).status, 400);
  assert.equal((await h.call("DELETE", "/api/bosses/99999", { cookie: U.head.cookie, body: {} })).status, 404);
});

test("[j4-4] ยกเลิกงาน: หัวหน้าโค้ช / TA บ้านเดียวกันเท่านั้น · ไม่นับบนกระดาน + ถอนจาก guild war · เจ้าของลบงานตัวเองได้ คนอื่นลบไม่ได้", async () => {
  const before = (await lb("bob")).contents;
  const s1 = (await submit("bob", "https://www.tiktok.com/@bob/video/void1")).data.id;
  assert.equal((await lb("bob")).contents, before + 1);
  assert.equal((await post("ta2", `/api/submissions/${s1}/void`)).status, 403);
  assert.equal((await post("ann", `/api/submissions/${s1}/void`)).status, 403);
  assert.equal((await post("ta1", `/api/submissions/${s1}/void`)).status, 200);
  assert.equal((await lb("bob")).contents, before);
  const s2 = (await submit("bob", "https://www.tiktok.com/@bob/video/del1")).data.id;
  assert.equal((await h.call("DELETE", `/api/submissions/${s2}`, { cookie: U.ann.cookie, body: {} })).status, 404);
  assert.equal((await h.call("DELETE", `/api/submissions/${s2}`, { cookie: U.bob.cookie, body: {} })).status, 200);
  assert.equal((await lb("bob")).contents, before);
});

test("[j4 nit] crit_rolls จำผลเฉพาะตอนมีบอส (เหมือน 059b)", async () => {
  await h.db.prepare("delete from bosses").run();
  const r = await submit("dan", "https://www.tiktok.com/@dan/video/noboss");
  assert.equal(r.data.crit, 1);
  const row = await h.db.prepare("select 1 from crit_rolls where profile_id = ?1 and url_key like '%noboss%'").bind(U.dan.id).first();
  assert.ok(!row);
});

test("[j5 blocker] void ล้างด้วยลบ+ส่งใหม่ไม่ได้ · เจ้าของลบ = soft delete ลิงก์ยังจอง ส่งซ้ำไม่ได้ (กันย้ายงานเก่ามาวันนี้)", async () => {
  const url = "https://www.tiktok.com/@ann/video/void-loop";
  const s = (await submit("ann", url)).data.id;
  assert.equal((await post("ta1", `/api/submissions/${s}/void`)).status, 200);
  assert.equal((await h.call("DELETE", `/api/submissions/${s}`, { cookie: U.ann.cookie, body: {} })).status, 404);
  assert.equal((await submit("ann", url)).status, 409);
  assert.equal((await h.db.prepare("select status from submissions where id = ?1").bind(s).first()).status, "rejected");
  const url2 = "https://www.tiktok.com/@ann/video/del-loop";
  const s2 = (await submit("ann", url2)).data.id;
  await h.db.prepare("update submissions set day_index = 1, created_at = created_at - 9 * 86400000 where id = ?1").bind(s2).run();   // งานเก่า
  assert.equal((await h.call("DELETE", `/api/submissions/${s2}`, { cookie: U.ann.cookie, body: {} })).status, 200);
  assert.equal((await submit("ann", url2)).status, 409);                                           // ย้ายมาเป็นวันนี้ไม่ได้
  assert.equal((await h.db.prepare("select count(*) n from submissions where url_key like '%del-loop%'").first()).n, 1);
});

test("[j5] งานที่ส่งประกวด guild war อยู่ เจ้าของลบไม่ได้ (กันลบหลังปิดศึกเพื่อล้างผล/DQ)", async () => {
  const t = Date.now();
  await post("head", "/api/guildwar/settings", { sub_from: t - 3600e3, sub_to: t + 3600e3 });
  const s = (await submit("dan", "https://www.threads.net/@dan/post/gwdel")).data.id;
  assert.equal((await post("dan", `/api/guildwar/${s}/toggle`)).data.on, true);
  const d = await h.call("DELETE", `/api/submissions/${s}`, { cookie: U.dan.cookie, body: {} });
  assert.equal(d.status, 409);
  await h.db.prepare("update guild_war_settings set sub_to = ?1 where id = 1").bind(Date.now() - 1).run();
  assert.equal((await post("dan", `/api/guildwar/${s}/toggle`)).status, 403);                     // ปิดศึกแล้วถอนไม่ได้
  assert.equal((await h.call("DELETE", `/api/submissions/${s}`, { cookie: U.dan.cookie, body: {} })).status, 409);
  assert.ok((await get("/api/guildwar")).data.entries.some((x) => x.sub_id === s));
  assert.equal((await post("head", "/api/bosses", { week_no: 2, name: { toString: 1 }, hp: 5 })).status, 400);
});
