// สัปดาห์รุ่น 5 ตัดรอบทุกวันพุธ 20:30 เวลาไทย (src/week.js) — ขอบเขตนาที 20:29 / 20:30 · ข้ามวัน · ข้ามเดือน/ปี · วันเปิดทุกวันในสัปดาห์
import { test } from "node:test";
import assert from "node:assert/strict";
import { weekAt, weekEndAt, firstCutMs } from "../src/week.js";
import { gen5Week } from "../src/gen5.js";

const bkk = (s) => Date.parse(s + "+07:00");                 // "2026-12-09T20:30:00" เวลาไทย → epoch ms
const MIN = 60e3, SEC = 1e3;
const bkkParts = (ms) => { const d = new Date(ms + 7 * 3600e3); return { dow: d.getUTCDay(), hm: d.toISOString().slice(11, 16), date: d.toISOString().slice(0, 10) }; };

test("เปิดวันพุธ 2026-12-02: สัปดาห์ 1 จบพุธหน้า 20:30 (ตรงรุ่น 4 week_end_at(1) = start + 7 วัน 20:30)", () => {
  const S = "2026-12-02";
  assert.equal(firstCutMs(S), bkk("2026-12-09T20:30:00"));
  assert.equal(weekAt(S, bkk("2026-12-01T23:59:59")), 0, "ก่อนวันเปิด = ยังไม่เริ่ม");
  assert.equal(weekAt(S, bkk("2026-12-02T00:00:00")), 1);
  assert.equal(weekAt(S, bkk("2026-12-02T20:30:00")), 1, "พุธวันเปิดเอง 20:30 ยังไม่ตัด (สัปดาห์ 1 ไม่สั้นแค่ไม่กี่ชั่วโมง)");
  assert.equal(weekAt(S, bkk("2026-12-09T20:29:00")), 1, "พุธ 20:29 = สัปดาห์เดิม");
  assert.equal(weekAt(S, bkk("2026-12-09T20:29:59.999")), 1);
  assert.equal(weekAt(S, bkk("2026-12-09T20:30:00")), 2, "พุธ 20:30 พอดี = สัปดาห์ใหม่");
  assert.equal(weekAt(S, bkk("2026-12-16T20:29:00")), 2);
  assert.equal(weekAt(S, bkk("2026-12-16T20:30:00")), 3);
});

test("ข้ามวัน: อังคาร 23:59 → พุธ 00:00 ไม่เปลี่ยนสัปดาห์ · พุธ 23:59 → พฤหัส 00:00 ไม่เปลี่ยน · เปลี่ยนที่ 20:30 เท่านั้น", () => {
  const S = "2026-12-02";
  assert.equal(weekAt(S, bkk("2026-12-15T23:59:59")), 2);
  assert.equal(weekAt(S, bkk("2026-12-16T00:00:00")), 2);
  assert.equal(weekAt(S, bkk("2026-12-16T20:29:59")), 2);
  assert.equal(weekAt(S, bkk("2026-12-16T20:30:00")), 3);
  assert.equal(weekAt(S, bkk("2026-12-16T23:59:59")), 3);
  assert.equal(weekAt(S, bkk("2026-12-17T00:00:00")), 3);
  // 20:30 ไทย = 13:30 UTC — ไม่ใช่เที่ยงคืน UTC
  assert.equal(weekAt(S, Date.parse("2026-12-16T13:29:59Z")), 2);
  assert.equal(weekAt(S, Date.parse("2026-12-16T13:30:00Z")), 3);
});

test("ข้ามเดือน + ข้ามปี: ตัดพุธ 2026-12-30 20:30 แล้วพุธ 2027-01-06 20:30", () => {
  const S = "2026-12-02";                                    // 30 ธ.ค. = จบสัปดาห์ 4 · 6 ม.ค. = จบสัปดาห์ 5
  assert.equal(weekEndAt(S, 4), bkk("2026-12-30T20:30:00"));
  assert.equal(weekEndAt(S, 5), bkk("2027-01-06T20:30:00"));
  assert.equal(weekAt(S, bkk("2026-12-30T20:29:00")), 4);
  assert.equal(weekAt(S, bkk("2026-12-30T20:30:00")), 5);
  assert.equal(weekAt(S, bkk("2026-12-31T23:59:59")), 5);
  assert.equal(weekAt(S, bkk("2027-01-01T00:00:00")), 5, "ขึ้นปีใหม่ไม่เปลี่ยนสัปดาห์");
  assert.equal(weekAt(S, bkk("2027-01-06T20:29:00")), 5);
  assert.equal(weekAt(S, bkk("2027-01-06T20:30:00")), 6);
});

test("ข้ามเดือนกุมภา ปีอธิกสุรทิน: พุธ 2028-02-23 → พุธ 2028-03-01", () => {
  const S = "2028-02-02";
  assert.equal(weekEndAt(S, 3), bkk("2028-02-23T20:30:00"));
  assert.equal(weekEndAt(S, 4), bkk("2028-03-01T20:30:00"));
  assert.equal(weekAt(S, bkk("2028-02-29T12:00:00")), 4);
  assert.equal(weekAt(S, bkk("2028-03-01T20:29:00")), 4);
  assert.equal(weekAt(S, bkk("2028-03-01T20:30:00")), 5);
});

test("วันเปิดวันไหนก็ได้ (อาทิตย์–เสาร์): ทุกเส้นตัดเป็นพุธ 20:30 · สัปดาห์ 1 ยาว 4–11 วัน · 20:29 เดิม / 20:30 ใหม่ ทุกสัปดาห์ 1–13", () => {
  for (const S of ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) {
    const start = bkk(S + "T00:00:00"), len1 = (firstCutMs(S) - start) / 86400e3;
    assert.ok(len1 > 4 && len1 < 11, S + " สัปดาห์ 1 ยาว " + len1 + " วัน");
    for (let w = 1; w <= 13; w++) {
      const end = weekEndAt(S, w), p = bkkParts(end);
      assert.equal(p.dow, 3, S + " w" + w + " ต้องตัดวันพุธ (" + p.date + ")");
      assert.equal(p.hm, "20:30");
      assert.equal(weekAt(S, end - MIN), w, S + " w" + w + " 20:29");
      assert.equal(weekAt(S, end - SEC), w);
      assert.equal(weekAt(S, end), w + 1, S + " w" + w + " 20:30");
    }
  }
});

test("วันเริ่มรุ่นว่าง/เพี้ยน = 0 (ล็อกทุกบท) · gen5Week (ปลดล็อกบทเรียน) ใช้กติกาเดียวกัน", () => {
  for (const S of [null, "", "2026-02-30", "2026-13-01", "abc", undefined]) assert.equal(weekAt(S, bkk("2026-12-09T20:30:00")), 0, String(S));
  assert.ok(Number.isNaN(weekEndAt("2026-02-30", 1)));
  assert.equal(gen5Week("2026-12-02", bkk("2026-12-09T20:29:00")), 1);
  assert.equal(gen5Week("2026-12-02", bkk("2026-12-09T20:30:00")), 2);
  assert.equal(gen5Week("2026-02-30", bkk("2026-12-09T20:30:00")), 0);
});

// ---------- API: ส่งงาน / บอส ใช้สัปดาห์ตัดพุธ 20:30 ----------
import { start, bkkDay } from "./harness.mjs";
test("API: ส่งงานได้ week_no ตามตัดพุธ 20:30 · บอสที่ตั้ง start_at ได้ end_at = พุธ 20:30 ของสัปดาห์นั้น", async () => {
  const h = await start();
  try {
    const head = await h.player("wk-head@example.test", "WHEAD", { role: "coach" });
    const stu = await h.player("wk-stu@example.test", "WSTU");
    const S = bkkDay(-20);
    await h.db.prepare("update cohort_settings set start_date = ?1 where id = 1").bind(S).run();
    const r = await h.call("POST", "/api/submissions", { cookie: stu.cookie, body: { url: "https://www.tiktok.com/@w/video/77" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.week_no, weekAt(S, Date.now()));
    const b = await h.call("POST", "/api/bosses", { cookie: head.cookie, body: { week_no: weekAt(S, Date.now()), name: "ยักษ์", hp: 5, start_at: Date.now() - 1000 } });
    assert.equal(b.status, 200, JSON.stringify(b.data));
    const row = await h.db.prepare("select end_at from bosses where name = 'ยักษ์'").first();
    assert.equal(row.end_at, weekEndAt(S, weekAt(S, Date.now())));
    assert.ok(row.end_at > Date.now() && row.end_at - Date.now() <= 7 * 86400e3, "จบที่พุธ 20:30 ถัดไป");
    assert.deepEqual([bkkParts(row.end_at).dow, bkkParts(row.end_at).hm], [3, "20:30"]);
  } finally { await h.dispose(); }
});

test("[justice10 N3] วันเริ่มรุ่นเพี้ยน: ทั้งวันของรุ่น (dayIndexOf) และสัปดาห์ = ยังไม่เริ่ม (ไม่ใช่สัปดาห์ 1 ตลอดไป)", async () => {
  const { dayIndexOf } = await import("../src/social.js");
  assert.equal(dayIndexOf(Date.now(), "2026-02-30"), 0);
  assert.equal(dayIndexOf(Date.now(), ""), 0);
  assert.ok(dayIndexOf(Date.now(), "2026-01-01") > 1);
});
