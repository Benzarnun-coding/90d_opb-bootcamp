// โมดูล login: Better Auth + emailOTP บน D1 (local เท่านั้น ไม่ส่งอีเมลจริง)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "./harness.mjs";

let h;
before(async () => {
  h = await start();
  for (const e of ["ann", "hash", "bob", "spam1", "spam2", "spam3", "spam4", "spam5", "victim", "deployed"]) await h.allow(e + "@example.test");
});
after(async () => { await h.dispose(); });

const send = (email, ip, extra = {}) =>
  h.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" }, headers: { "cf-connecting-ip": ip, ...extra } });
const signIn = (email, otp, ip) =>
  h.call("POST", "/api/auth/sign-in/email-otp", { body: { email, otp }, headers: { "cf-connecting-ip": ip } });
const outboxCount = async (email) => (await h.db.prepare("select count(*) n from dev_outbox where to_email = ?1").bind(email).first()).n;

test("กรอกอีเมล → ได้ OTP 6 หลัก (ลง outbox ไม่ส่งจริง) → กรอก OTP → ได้ session ใช้กับ API เกมได้", async () => {
  const r = await send("ann@example.test", "10.1.1.1");
  assert.equal(r.status, 200);
  const otp = await h.lastOtp("ann@example.test");
  assert.match(otp, /^\d{6}$/);
  const s = await signIn("ann@example.test", otp, "10.1.1.1");
  assert.equal(s.status, 200);
  assert.equal(s.data.user.email, "ann@example.test");
  const cookie = s.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.match(cookie, /session_token=/);
  const me = await h.call("GET", "/api/gen5/me", { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.xp, 0);
  assert.equal((await h.call("GET", "/api/gen5/me")).status, 401);
});

test("OTP ไม่เก็บเป็นตัวเลขตรง ๆ ในฐาน (storeOTP: hashed)", async () => {
  await send("hash@example.test", "10.1.1.2");
  const otp = await h.lastOtp("hash@example.test");
  const rows = (await h.db.prepare("select value from verification where identifier like ?1").bind("%hash@example.test%").all()).results;
  assert.ok(rows.length >= 1);
  for (const r of rows) assert.ok(!String(r.value).includes(otp), "OTP โผล่ในตาราง verification");
});

test("OTP ผิดเข้าไม่ได้ · ผิดครบ 5 ครั้ง OTP นั้นใช้ไม่ได้อีกแม้กรอกถูก", async () => {
  const email = "bob@example.test", ip = "10.1.1.3";
  await send(email, ip);
  const otp = await h.lastOtp(email);
  const wrong = otp === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.notEqual((await signIn(email, wrong, ip)).status, 200);
  assert.notEqual((await signIn(email, otp, ip)).status, 200);
});

test("[justice2 1] ขอ OTP เกิน 3 ครั้ง/นาที จาก IP จริงเดียวกัน = 429 · ปลอม x-forwarded-for หมุนไปก็ไม่หลุด", async () => {
  const codes = [];
  for (let i = 1; i <= 5; i++) codes.push((await send(`spam${i}@example.test`, "10.9.9.9", { "x-forwarded-for": "6.6.6." + i })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  assert.equal((await send("spam4@example.test", "10.9.9.10")).status, 200);   // IP อื่นไม่โดนลากไปด้วย
});

test("[justice2 1] ขอ OTP ให้อีเมลเดียวเกิน 3 ครั้ง/10 นาที = 429 แม้เปลี่ยน IP ทุกครั้ง (กันยิงอีเมลใส่คนอื่น)", async () => {
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await send("victim@example.test", "10.8.0." + i)).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  assert.equal(await outboxCount("victim@example.test"), 3);
});

test("[justice3 S1] เส้นทาง Better Auth ที่ไม่ได้ใช้ (reset password / verify-email / change-email ฯลฯ) = 404 ไม่ส่ง OTP", async () => {
  await h.allow("vic2@example.test");
  const before = await outboxCount("vic2@example.test");
  for (const p of ["/api/auth/email-otp/request-password-reset", "/api/auth/forget-password/email-otp", "/api/auth/email-otp/reset-password",
                   "/api/auth/email-otp/verify-email", "/api/auth/email-otp/request-email-change", "/api/auth/sign-up/email", "/api/auth/sign-in/email"]) {
    const r = await h.call("POST", p, { body: { email: "vic2@example.test", type: "forget-password" }, headers: { "cf-connecting-ip": "10.6.0.1" } });
    assert.equal(r.status, 404, p);
  }
  assert.equal(await outboxCount("vic2@example.test"), before);
  const sess = await h.call("GET", "/api/auth/get-session");
  assert.equal(sess.status, 200);                          // เส้นที่ใช้จริงยังทำงาน
});

test("[justice3 S2] คำขอมั่ว (type ผิด) / คำขอที่โดน 429 จาก IP ไม่กินโควตาต่ออีเมลของเจ้าของ", async () => {
  await h.allow("vic3@example.test");
  for (let i = 0; i < 3; i++) {
    const r = await send("vic3@example.test", "10.3.3.3");
    const bogus = await h.call("POST", "/api/auth/email-otp/send-verification-otp",
      { body: { email: " VIC3@example.test ", type: "bogus" }, headers: { "cf-connecting-ip": "10.3.3.4" } });
    assert.equal(bogus.status, 400);
    assert.equal(r.status, 200);
  }
  // IP 10.3.3.3 ใช้ไป 3 ครั้ง (ส่งจริง 3) → ครั้งที่ 4 จาก IP เดิมโดน 429 จาก IP และไม่ถูกนับ
  assert.equal((await send("vic3@example.test", "10.3.3.3")).status, 429);
  const n = (await h.db.prepare("select count(*) n from auth_otp_sends where email = 'vic3@example.test'").first()).n;
  assert.equal(n, 3);
  // อีเมลใหม่ที่โดนแค่คำขอมั่ว ยังขอได้ปกติ
  await h.allow("vic4@example.test");
  for (let i = 0; i < 5; i++)
    await h.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "vic4@example.test", type: "bogus" }, headers: { "cf-connecting-ip": "10.3.4." + i } });
  assert.equal((await send("vic4@example.test", "10.3.5.1")).status, 200);
});

test("[justice2 6] อีเมลนอกรายชื่อ: ได้ 200 เหมือนกัน (ไม่บอกว่ามีในรายชื่อไหม) แต่ไม่มี OTP และสร้างบัญชีไม่ได้", async () => {
  const r = await send("stranger@example.test", "10.7.7.7");
  assert.equal(r.status, 200);
  assert.ok(!(await h.lastOtp("stranger@example.test")));
  assert.notEqual((await signIn("stranger@example.test", "123456", "10.7.7.7")).status, 200);
  assert.ok(!(await h.db.prepare(`select 1 from "user" where email = 'stranger@example.test'`).first()));
});

test("[justice2 3] outbox: host จริงของคำขอไม่ใช่ localhost = ไม่เก็บ OTP แม้ค่าตั้งยังเป็น localhost", async () => {
  const r = await h.mf.dispatchFetch("https://opb-gen5.someone.workers.dev/api/auth/email-otp/send-verification-otp", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:8787", "cf-connecting-ip": "10.5.5.5" },
    body: JSON.stringify({ email: "deployed@example.test", type: "sign-in" })
  });
  await r.text();
  assert.equal(await outboxCount("deployed@example.test"), 0);
});

test("outbox: ตั้ง BETTER_AUTH_URL เป็นโดเมนจริง = ไม่เก็บ OTP ลงฐาน", async () => {
  const h2 = await start({ BETTER_AUTH_URL: "https://90opb.benzarnun.com" });
  try {
    await h2.allow("prod@example.test");
    const r = await h2.call("POST", "/api/auth/email-otp/send-verification-otp", {
      body: { email: "prod@example.test", type: "sign-in" }, headers: { origin: "https://90opb.benzarnun.com", "cf-connecting-ip": "10.4.4.4" }
    });
    assert.notEqual(r.status, 403, "Origin 90opb ผ่านด่าน (ไปถึงขั้นเลือกวิธีส่งเมลจริง)");
    assert.ok(!(await h2.lastOtp("prod@example.test")));
  } finally { await h2.dispose(); }
});

test("ไม่มี BETTER_AUTH_SECRET = API ไม่ทำงาน (ไม่เปิดแบบไม่มีกุญแจ)", async () => {
  const h3 = await start({ BETTER_AUTH_SECRET: "" });
  try {
    const r = await h3.call("GET", "/api/gen5/me");
    assert.equal(r.status, 500);
  } finally { await h3.dispose(); }
});

test("OTP_DAILY_CAP: ส่งรวมทั้งระบบครบเพดานใน 24 ชม. = หยุดส่ง (503) ก่อนชนโควตาผู้ส่ง", async () => {
  const h4 = await start({ OTP_DAILY_CAP: "2" });
  try {
    for (const e of ["c1", "c2", "c3"]) await h4.allow(e + "@example.test");
    const s = (e, ip) => h4.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: e, type: "sign-in" }, headers: { "cf-connecting-ip": ip } });
    assert.equal((await s("c1@example.test", "10.2.0.1")).status, 200);
    assert.equal((await s("c2@example.test", "10.2.0.2")).status, 200);
    const third = await s("c3@example.test", "10.2.0.3");
    assert.equal(third.status, 503);
    assert.ok(!(await h4.lastOtp("c3@example.test")));
  } finally { await h4.dispose(); }
});
