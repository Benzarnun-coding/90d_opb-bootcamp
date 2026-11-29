// โมดูล login: Better Auth + emailOTP บน D1 (local เท่านั้น ไม่ส่งอีเมลจริง)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "./harness.mjs";

let h;
before(async () => { h = await start(); });
after(async () => { await h.dispose(); });

const send = (email, ip = "10.1.1.1") =>
  h.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" }, headers: { "x-forwarded-for": ip } });
const signIn = (email, otp, ip = "10.1.1.1") =>
  h.call("POST", "/api/auth/sign-in/email-otp", { body: { email, otp }, headers: { "x-forwarded-for": ip } });

test("กรอกอีเมล → ได้ OTP 6 หลัก (ลง outbox ไม่ส่งจริง) → กรอก OTP → ได้ session ใช้กับ API เกมได้", async () => {
  const r = await send("ann@example.test");
  assert.equal(r.status, 200);
  const otp = await h.lastOtp("ann@example.test");
  assert.match(otp, /^\d{6}$/);
  const s = await signIn("ann@example.test", otp);
  assert.equal(s.status, 200);
  assert.equal(s.data.user.email, "ann@example.test");
  const cookie = s.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.match(cookie, /session_token=/);
  const me = await h.call("GET", "/api/gen5/me", { cookie });
  assert.equal(me.status, 200);                           // ล็อกอินแล้ว (ยังไม่มีตัวละครก็ดูยอด 0 ได้)
  assert.equal(me.data.xp, 0);
  const noCookie = await h.call("GET", "/api/gen5/me");
  assert.equal(noCookie.status, 401);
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
  for (let i = 0; i < 5; i++) {
    const r = await signIn(email, wrong, ip);
    assert.notEqual(r.status, 200);
  }
  const late = await signIn(email, otp, ip);
  assert.notEqual(late.status, 200);
});

test("ขอ OTP รัวเกิน 3 ครั้ง/นาที จาก IP เดียวกัน = โดนจำกัด", async () => {
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await send("spam@example.test", "10.9.9.9")).status);
  assert.deepEqual(codes.slice(0, 3), [200, 200, 200]);
  assert.ok(codes.slice(3).every((c) => c === 429), "ได้ " + codes.join(","));
});

test("outbox ใช้ได้เฉพาะ localhost: ตั้ง URL จริงแล้วไม่เก็บ OTP ลงฐาน", async () => {
  const h2 = await start({ BETTER_AUTH_URL: "https://opb-gen5.example.com" });
  try {
    await h2.call("POST", "/api/auth/email-otp/send-verification-otp", {
      body: { email: "prod@example.test", type: "sign-in" }, headers: { origin: "https://opb-gen5.example.com" }
    });
    assert.ok(!(await h2.lastOtp("prod@example.test")));
  } finally { await h2.dispose(); }
});

test("ไม่มี BETTER_AUTH_SECRET = API ไม่ทำงาน (ไม่เปิดแบบไม่มีกุญแจ)", async () => {
  const h3 = await start({ BETTER_AUTH_SECRET: "" });
  try {
    const r = await h3.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "x@example.test", type: "sign-in" } });
    assert.equal(r.status, 500);
  } finally { await h3.dispose(); }
});
