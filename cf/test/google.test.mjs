// Login with Google (ทางหลัก) + OTP (ทางสำรอง) + session 90 วัน — Google ปลอมทั้งหมด (test/google-mock.mjs)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, BASE } from "./harness.mjs";
import { createGoogleMock, TEST_GOOGLE } from "./google-mock.mjs";

let h, g, ipN = 0;
const ip = () => `10.77.${Math.floor(++ipN / 250)}.${(ipN % 250) + 1}`;
before(async () => {
  g = await createGoogleMock();
  h = await start({ ...TEST_GOOGLE }, { outbound: g.outbound });
});
after(async () => { await h.dispose(); });

const cookiesOf = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]);
const merge = (...lists) => { const m = new Map(); for (const l of lists) for (const c of l) { const i = c.indexOf("="); m.set(c.slice(0, i), c); } return [...m.values()].join("; "); };

/* กด "เข้าสู่ระบบด้วย Google" → เลือกบัญชีที่หน้า Google (ปลอม) → กลับมาที่ callback ของ Worker */
async function googleLogin(who, { callbackURL = "/?gen5=live", errorCallbackURL = "/?gen5=live&login=fail", tamper } = {}) {
  const addr = ip();
  const s = await h.call("POST", "/api/auth/sign-in/social", { body: { provider: "google", callbackURL, errorCallbackURL }, headers: { "cf-connecting-ip": addr } });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const pre = cookiesOf(s.res);
  const { callbackUrl, params } = g.consent(s.data.url, who);
  const cb = new URL(callbackUrl);
  if (tamper) tamper(cb);
  const r = await h.mf.dispatchFetch(cb.href, { headers: { cookie: merge(pre), "cf-connecting-ip": addr }, redirect: "manual" });
  await r.text();
  const cookie = merge(pre, cookiesOf(r));
  return { status: r.status, location: r.headers.get("location"), cookie, params, setCookie: r.headers.getSetCookie() };
}
const me = (cookie) => h.call("GET", "/api/gen5/me", { cookie });
const userByEmail = (e) => h.db.prepare(`select id from "user" where email = ?1`).bind(e).first();

test("หน้าเว็บรู้ว่าเปิด Google: /api/login-options = { google: true, otp: true }", async () => {
  const r = await h.call("GET", "/api/login-options");
  assert.deepEqual(r.data, { google: true, otp: true });
});

test("Google: คนในรายชื่อ → กลับหน้าเกมพร้อม session ใช้ API ได้ · ไม่ใช้อีเมล/ไม่กินโควตา OTP", async () => {
  await h.allow("gstu@example.test");
  const out = await googleLogin({ email: "gstu@example.test", name: "G Stu" });
  assert.equal(out.params.redirect_uri, BASE + "/api/auth/callback/google");
  assert.equal(out.status, 302);
  assert.equal(new URL(out.location, BASE).pathname + new URL(out.location, BASE).search, "/?gen5=live");
  assert.match(out.cookie, /session_token=/);
  const m = await me(out.cookie);
  assert.equal(m.status, 200);
  assert.equal(m.data.xp, 0);
  const sends = (await h.db.prepare("select count(*) n from auth_otp_sends").first()).n;
  const mails = (await h.db.prepare("select count(*) n from dev_outbox").first()).n;
  assert.equal(sends, 0); assert.equal(mails, 0);
  assert.ok(g.log.token.at(-1).ok, "แลก code ผ่าน (client secret + PKCE ถูก)");
});

test("session อายุ 90 วัน ทั้งทาง Google (cookie Max-Age + แถวในฐาน)", async () => {
  await h.allow("g90@example.test");
  const out = await googleLogin({ email: "g90@example.test" });
  const sc = out.setCookie.find((c) => /session_token=/.test(c));
  assert.match(sc, /Max-Age=7776000/i);
  const u = await userByEmail("g90@example.test");
  const row = await h.db.prepare("select expiresAt, createdAt from session where userId = ?1").bind(u.id).first();
  const days = (new Date(row.expiresAt) - new Date(row.createdAt)) / 86400e3;
  assert.ok(Math.abs(days - 90) < 0.01, "อายุ session = " + days + " วัน");
});

test("session อายุ 90 วัน ทางสำรอง OTP ด้วย (Google เปิดอยู่ OTP ก็ยังใช้ได้)", async () => {
  const u = await h.login("otp90@example.test");
  const m = await me(u.cookie);
  assert.equal(m.status, 200);
  const row = await h.db.prepare("select expiresAt, createdAt from session where userId = ?1").bind(u.id).first();
  assert.ok(Math.abs((new Date(row.expiresAt) - new Date(row.createdAt)) / 86400e3 - 90) < 0.01);
});

test("Google: อีเมลนอกรายชื่อ → กลับหน้า error ไม่มี session ไม่มีบัญชี", async () => {
  const out = await googleLogin({ email: "outsider@example.test" });
  assert.equal(out.status, 302);
  const loc = new URL(out.location, BASE);
  assert.equal(loc.searchParams.get("login"), "fail");
  assert.ok(loc.searchParams.get("error"), "มีรหัส error ให้หน้าเว็บแสดงข้อความ");
  assert.doesNotMatch(out.cookie, /session_token=/);
  assert.ok(!(await userByEmail("outsider@example.test")));
});

test("Google: อีเมลในรายชื่อแต่ Google บอก email_verified=false → ไม่ให้เข้า", async () => {
  await h.allow("unverified@example.test");
  const out = await googleLogin({ email: "unverified@example.test", email_verified: false });
  assert.equal(new URL(out.location, BASE).searchParams.get("login"), "fail");
  assert.doesNotMatch(out.cookie, /session_token=/);
  assert.ok(!(await userByEmail("unverified@example.test")));
});

test("Google: ตัวพิมพ์ใหญ่ในอีเมล Google ก็ตรงรายชื่อ (เทียบแบบตัวเล็ก)", async () => {
  await h.allow("mixcase@example.test");
  const out = await googleLogin({ email: "MixCase@Example.Test" });
  assert.equal((await me(out.cookie)).status, 200);
  assert.ok(await userByEmail("mixcase@example.test"));
});

test("เคยเข้าด้วย OTP แล้วมาใช้ Google อีเมลเดียวกัน = ตัวละครเดิม (user id เดิม ไม่สร้างซ้ำ)", async () => {
  const u = await h.player("both@example.test", "BOTH");
  const out = await googleLogin({ email: "both@example.test" });
  const m = await h.call("GET", "/api/gen5/me", { cookie: out.cookie });
  assert.equal(m.status, 200);
  const sess = await h.call("GET", "/api/auth/get-session", { cookie: out.cookie });
  assert.equal(sess.data.user.id, u.id);
  assert.equal((await h.db.prepare(`select count(*) n from "user" where email = 'both@example.test'`).first()).n, 1);
});

test("ถอดชื่อออกจากรายชื่อแล้ว: Google เข้าไม่ได้ และ OTP ก็ไม่ได้ (ด่าน session ของทั้งสองทาง)", async () => {
  await h.allow("leaver@example.test");
  assert.match((await googleLogin({ email: "leaver@example.test" })).cookie, /session_token=/);
  // ขอ OTP ไว้ก่อนถอดชื่อ → ถอดชื่อ → เอา OTP มากรอกก็ไม่ได้ session
  const addr = ip();
  assert.equal((await h.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "leaver@example.test", type: "sign-in" }, headers: { "cf-connecting-ip": addr } })).status, 200);
  const otp = await h.lastOtp("leaver@example.test");
  await h.db.prepare("delete from auth_allowlist where email = 'leaver@example.test'").run();
  const again = await googleLogin({ email: "leaver@example.test" });
  assert.equal(new URL(again.location, BASE).searchParams.get("login"), "fail");
  assert.doesNotMatch(again.cookie, /session_token=/);
  const s = await h.call("POST", "/api/auth/sign-in/email-otp", { body: { email: "leaver@example.test", otp }, headers: { "cf-connecting-ip": addr } });
  assert.notEqual(s.status, 200);
  assert.ok(!cookiesOf(s.res).some((c) => /session_token=./.test(c)));
});

test("callback ปลอม state / code ซ้ำ → ไม่ได้ session", async () => {
  await h.allow("state@example.test");
  const bad = await googleLogin({ email: "state@example.test" }, { tamper: (u) => u.searchParams.set("state", "forged-state") });
  assert.doesNotMatch(bad.cookie, /session_token=/);
  // ใช้ code เดิมซ้ำ (replay) ไม่ได้: Google ปลอมปฏิเสธ code ที่ใช้แล้ว และ state ถูกใช้ไปแล้ว
  const ok = await googleLogin({ email: "state@example.test" });
  assert.match(ok.cookie, /session_token=/);
});

test("เริ่ม Google: รับเฉพาะ provider google + callback ต้องเป็น path ในเว็บเดียวกัน (กัน open redirect / idToken ตรง)", async () => {
  const post = (body) => h.call("POST", "/api/auth/sign-in/social", { body, headers: { "cf-connecting-ip": ip() } });
  for (const body of [
    { provider: "github", callbackURL: "/" },
    { provider: "google", callbackURL: "https://evil.example/steal" },
    { provider: "google", callbackURL: "//evil.example/steal" },
    { provider: "google", callbackURL: "/\\evil.example" },
    { provider: "google", callbackURL: "/", errorCallbackURL: "https://evil.example/" },
    { provider: "google", callbackURL: "/", newUserCallbackURL: "//evil.example" },
    { provider: "google", idToken: { token: "x" } }
  ]) assert.equal((await post(body)).status, 400, JSON.stringify(body));
  const get = await h.call("GET", "/api/auth/sign-in/social");
  assert.equal(get.status, 404);
  const other = await h.call("POST", "/api/auth/link-social", { body: { provider: "google" } });
  assert.equal(other.status, 404, "เส้นทาง Better Auth อื่นยังปิด");
});

test("Worker ไม่ออกเน็ตไปที่อื่นนอกจาก token/certs ของ Google (ปลอม)", async () => {
  assert.deepEqual(g.log.blocked, []);
});

test("ไม่ตั้ง GOOGLE_CLIENT_ID/SECRET = ปิด Google: login-options บอก false · เส้นทาง Google = 404 · OTP ยังใช้ได้", async () => {
  const h2 = await start();
  try {
    assert.deepEqual((await h2.call("GET", "/api/login-options")).data, { google: false, otp: true });
    assert.equal((await h2.call("POST", "/api/auth/sign-in/social", { body: { provider: "google", callbackURL: "/" } })).status, 404);
    assert.equal((await h2.call("GET", "/api/auth/callback/google?code=x&state=y")).status, 404);
    const u = await h2.login("otponly@example.test");
    assert.equal((await h2.call("GET", "/api/gen5/me", { cookie: u.cookie })).status, 200);
  } finally { await h2.dispose(); }
});
