// การ์ดเข้าสู่ระบบรุ่น 5 (gen5-client.js): Google ปุ่มหลัก · OTP ทางสำรอง · โหมดจริงยิง Worker (Miniflare + Google ปลอม)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { start, BASE } from "./harness.mjs";
import { createGoogleMock, TEST_GOOGLE } from "./google-mock.mjs";

const req = createRequire(import.meta.url);
const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
globalThis.Gen5 = req(join(repo, "progression.js"));
const C = req(join(repo, "gen5-client.js"));

test("การ์ด: เปิด Google = ปุ่ม Google มาก่อน และ OTP เป็นลิงก์รอง", () => {
  const html = C.loginHTML({ google: true, step: "choose" });
  const gi = html.indexOf('data-g5="google"'), oi = html.indexOf('data-g5="otpShow"');
  assert.ok(gi > 0 && oi > gi, "Google ก่อน OTP");
  assert.match(html, /class="btn gold g5Google"/);
  assert.match(html, /class="g5Link" data-g5="otpShow"/);
  assert.ok(!html.includes('id="g5Email"'), "ยังไม่โชว์ช่องอีเมลจนกว่าจะกดทางสำรอง");
});

test("การ์ด: ไม่เปิด Google = เข้าขั้นอีเมลเลย ไม่มีปุ่ม Google · ยังไม่รู้ = กำลังโหลด", () => {
  const off = C.loginHTML({ google: false, step: "choose" });
  assert.ok(!off.includes('data-g5="google"') && off.includes('id="g5Email"') && !off.includes("loginBack"));
  assert.match(C.loginHTML({ google: null }), /กำลังโหลด/);
});

test("การ์ด: escape อีเมล/ข้อความ · ขั้นรหัสมีช่อง one-time-code", () => {
  const html = C.loginHTML({ google: true, step: "code", email: '"><img src=x onerror=alert(1)>@x.y', msg: "<b>x</b>" });
  assert.ok(!html.includes("<img") && !html.includes("<b>x</b>"));
  assert.match(html, /autocomplete="one-time-code"/);
  const em = C.loginHTML({ google: true, step: "email", email: 'a"b@x.y' });
  assert.ok(em.includes('value="a&quot;b@x.y"') && em.includes('data-g5="loginBack"'));
});

test("ข้อความ error จาก Google เป็นภาษาไทยที่บอกทางออก · รหัสแปลก ๆ ได้ข้อความกลาง", () => {
  assert.match(C.loginErrorText("unable_to_create_user"), /ไม่อยู่ในรายชื่อ/);
  assert.match(C.loginErrorText("NOT_ON_ALLOWLIST"), /ไม่อยู่ในรายชื่อ/);
  assert.match(C.loginErrorText("<script>"), /รับรหัสทางอีเมลแทน/);
});

let h, g;
before(async () => { g = await createGoogleMock(); h = await start({ ...TEST_GOOGLE }, { outbound: g.outbound }); });
after(async () => { await h.dispose(); });

/* fetch ของเบราว์เซอร์จำลอง: เก็บ cookie ไว้เหมือนเบราว์เซอร์จริง */
function browser(ip) {
  const jar = new Map();
  const fetchImpl = async (url, opts = {}) => {
    const cookie = [...jar.values()].join("; ");
    const res = await h.mf.dispatchFetch(url, { ...opts, redirect: "manual", headers: { ...(opts.headers || {}), origin: BASE, "cf-connecting-ip": ip, ...(cookie ? { cookie } : {}) } });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(";")[0]; jar.set(kv.slice(0, kv.indexOf("=")), kv); }
    return res;
  };
  return { fetchImpl, jar };
}

test("LIVE ทางสำรอง: otpSend → otpVerify → me ได้ (cookie session)", async () => {
  await h.allow("ui-otp@example.test");
  const b = browser("10.66.0.1");
  const cl = C.live({ base: BASE, fetchImpl: b.fetchImpl });
  await assert.rejects(cl.me(), (e) => e.status === 401);
  assert.deepEqual(await cl.loginOptions(), { google: true, otp: true });
  await cl.otpSend(" ui-otp@example.test ");
  const otp = await h.lastOtp("ui-otp@example.test");
  await assert.rejects(cl.otpVerify("ui-otp@example.test", otp === "000000" ? "111111" : "000000"), (e) => e.status >= 400);
  await cl.otpVerify("ui-otp@example.test", otp.slice(0, 3) + " " + otp.slice(3));
  assert.equal((await cl.me()).xp, 0);
});

test("LIVE ทางหลัก: googleStart คืน URL ของ accounts.google.com · Google ปลอมพากลับ callback แล้วได้ session", async () => {
  await h.allow("ui-g@example.test");
  const b = browser("10.66.0.2");
  const cl = C.live({ base: BASE, fetchImpl: b.fetchImpl });
  const url = await cl.googleStart("/?gen5=live", "/?gen5=live&login=fail");
  assert.match(url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  const { callbackUrl } = g.consent(url, { email: "ui-g@example.test" });
  const r = await b.fetchImpl(callbackUrl, {});
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/?gen5=live");
  assert.equal((await cl.me()).stage, 1);
});

test("LIVE: googleStart ไม่ยอมไป URL ที่ไม่ใช่ Google (กัน Worker/proxy ถูกแก้แล้วพาไปหน้าปลอม)", async () => {
  const cl = C.live({ base: "", fetchImpl: async () => Response.json({ url: "https://accounts.google.com.evil.example/o/oauth2", redirect: true }) });
  await assert.rejects(cl.googleStart("/", "/"), (e) => e.status === 502);
});
