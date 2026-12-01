// โดเมนเกมรุ่น 5 = https://90opb.benzarnun.com (เบ๊นสั่ง 1 ธ.ค. 2026 16:03) — ค่าใน wrangler.toml ใช้งานได้จริงกับ Google login + ด่าน Origin
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { start } from "./harness.mjs";
import { createGoogleMock, TEST_GOOGLE } from "./google-mock.mjs";

const DOMAIN = "https://90opb.benzarnun.com";
const toml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.toml"), "utf8");
/* อ่านค่า key = "..." ในหัวข้อ [section] (ไม่ต้องใช้ตัวแปลง TOML) */
function tomlVar(section, key) {
  const i = toml.indexOf("\n[" + section + "]");
  if (i < 0) return undefined;
  const body = toml.slice(i + section.length + 3).split(/\n\[/)[0];
  const m = body.match(new RegExp("^" + key + '\\s*=\\s*"([^"]*)"', "m"));
  return m ? m[1] : undefined;
}

test("wrangler.toml: [vars] BETTER_AUTH_URL + TRUSTED_ORIGINS = https://90opb.benzarnun.com · env.dev ยังเป็น localhost", () => {
  assert.equal(tomlVar("vars", "BETTER_AUTH_URL"), DOMAIN);
  assert.equal(tomlVar("vars", "TRUSTED_ORIGINS"), DOMAIN);
  assert.equal(tomlVar("env.dev.vars", "BETTER_AUTH_URL"), "http://localhost:8787");
  assert.doesNotMatch(toml, /90day|opb90|netlify\.app|pages\.dev/i);
});

let h, g;
before(async () => {
  g = await createGoogleMock();
  h = await start({ ...TEST_GOOGLE, BETTER_AUTH_URL: tomlVar("vars", "BETTER_AUTH_URL"), TRUSTED_ORIGINS: tomlVar("vars", "TRUSTED_ORIGINS") }, { outbound: g.outbound });
});
after(async () => { await h.dispose(); });

test("โดเมนจริง: กดเข้าด้วย Google จากหน้า 90opb → redirect_uri = https://90opb.benzarnun.com/api/auth/callback/google · กลับมาได้ session", async () => {
  await h.allow("dom@example.test");
  const s = await h.call("POST", "/api/auth/sign-in/social", { body: { provider: "google", callbackURL: "/?gen5=live" }, headers: { origin: DOMAIN, "cf-connecting-ip": "10.66.0.1" } });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const { callbackUrl, params } = g.consent(s.data.url, { email: "dom@example.test", name: "Dom" });
  assert.equal(params.redirect_uri, DOMAIN + "/api/auth/callback/google");
  assert.equal(new URL(callbackUrl).origin, DOMAIN);
  const pre = s.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const r = await h.mf.dispatchFetch(callbackUrl, { headers: { cookie: pre, "cf-connecting-ip": "10.66.0.1" }, redirect: "manual" });
  await r.text();
  assert.equal(r.status, 302);
  assert.equal(new URL(r.headers.get("location"), DOMAIN).href, DOMAIN + "/?gen5=live");
  const sess = r.headers.getSetCookie().find((c) => /session_token=/.test(c));
  assert.ok(sess, "ได้ cookie session");
  assert.match(sess, /;\s*Secure/i, "https = cookie Secure");
});

test("โดเมนอื่น (เว็บรุ่น 4 / ชื่อที่ไม่ใช่) เขียนเกมไม่ได้ (403) · โดเมน 90opb ผ่านด่าน Origin", async () => {
  for (const bad of ["https://opb-bootcamp.netlify.app", "https://90day.benzarnun.com", "https://opb90.benzarnun.com", "http://90opb.benzarnun.com", "http://localhost:8787"]) {
    const r = await h.call("POST", "/api/profile", { body: { name: "x" }, headers: { origin: bad } });
    assert.equal(r.status, 403, bad);
  }
  const ok = await h.call("POST", "/api/profile", { body: { name: "x" }, headers: { origin: DOMAIN } });
  assert.equal(ok.status, 401, "ผ่านด่าน Origin แล้วติดแค่ยังไม่ล็อกอิน");
  const gbad = await h.call("POST", "/api/auth/sign-in/social", { body: { provider: "google", callbackURL: "/" }, headers: { origin: "https://opb-bootcamp.netlify.app", "cf-connecting-ip": "10.66.0.2" } });
  assert.equal(gbad.status, 403, "เริ่ม Google จากโดเมนอื่นไม่ได้");
  const obad = await h.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "dom@example.test", type: "sign-in" }, headers: { origin: "https://90day.benzarnun.com", "cf-connecting-ip": "10.66.0.3" } });
  assert.equal(obad.status, 403, "ขอ OTP จากโดเมนอื่นไม่ได้");
  const sbad = await h.call("POST", "/api/auth/sign-out", { body: {}, headers: { origin: "https://opb90.benzarnun.com" } });
  assert.equal(sbad.status, 403, "sign-out ข้ามโดเมนไม่ได้");
  const noOrigin = await h.call("GET", "/api/login-options", { headers: { origin: "https://evil.example" } });
  assert.equal(noOrigin.status, 200, "GET อ่านอย่างเดียวไม่ติดด่าน");
});

test("[justice11 N3] ตั้ง BETTER_AUTH_URL มี / ท้าย (ไม่ตั้ง TRUSTED_ORIGINS) → หน้า 90opb ยังล็อกอิน/เขียนได้ · โดเมนอื่นยัง 403", async () => {
  const h2 = await start({ BETTER_AUTH_URL: DOMAIN + "/" });
  try {
    const ok = await h2.call("POST", "/api/profile", { body: { name: "x" }, headers: { origin: DOMAIN } });
    assert.equal(ok.status, 401);
    const otp = await h2.call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "a@example.test", type: "sign-in" }, headers: { origin: DOMAIN, "cf-connecting-ip": "10.66.1.1" } });
    assert.notEqual(otp.status, 403);
    const bad = await h2.call("POST", "/api/profile", { body: { name: "x" }, headers: { origin: "https://90opb.benzarnun.com.evil.example" } });
    assert.equal(bad.status, 403);
  } finally { await h2.dispose(); }
});
