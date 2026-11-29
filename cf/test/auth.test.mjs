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
  const h2 = await start({ BETTER_AUTH_URL: "https://opb-gen5.example.com" });
  try {
    await h2.allow("prod@example.test");
    await h2.call("POST", "/api/auth/email-otp/send-verification-otp", {
      body: { email: "prod@example.test", type: "sign-in" }, headers: { origin: "https://opb-gen5.example.com", "cf-connecting-ip": "10.4.4.4" }
    });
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
