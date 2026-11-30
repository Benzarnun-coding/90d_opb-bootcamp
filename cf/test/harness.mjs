// ============================================================
// ชุดทดสอบ local: Miniflare รัน Worker ที่ bundle แล้ว (dist/index.js) + D1 ในหน่วยความจำ
// ไม่ต่อ Cloudflare · ไม่มีฐาน D1 จริง · ไม่ส่งอีเมลจริง (MAIL_MODE=outbox)
// ============================================================
import { Miniflare } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const BASE = "http://localhost:8787";
// ค่าทดสอบเท่านั้น ไม่ใช่ secret จริง
const TEST_SECRET = "test-only-secret-not-real-0123456789abcdef";

function statements(sql) {
  return sql.split("\n").map((l) => l.replace(/--.*$/, "")).join("\n")
    .split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);
}

/* opts.outbound(request) = ตัวรับ fetch ขาออกของ Worker (เช่น Google ปลอมใน google-mock.mjs) · ไม่ใส่ = ห้ามออกเน็ต */
export async function start(bindings = {}, opts = {}) {
  const mf = new Miniflare({
    outboundService: opts.outbound || ((req) => new Response("outbound blocked in tests: " + new URL(req.url).host, { status: 599 })),
    modules: [{ type: "ESModule", path: join(root, "dist", "index.js") }],
    compatibilityDate: "2026-07-30",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: { DB: "gen5-test" },
    bindings: { MAIL_MODE: "outbox", BETTER_AUTH_URL: BASE, BETTER_AUTH_SECRET: TEST_SECRET, ...bindings }
  });
  const db = await mf.getD1Database("DB");
  const dir = join(root, "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8");
    /* รันซ้ำ 2 รอบ: migration ต้องรันซ้ำได้ · ยกเว้น ALTER ADD COLUMN ที่ซ้ำไม่ได้ใน SQLite
       (D1 จริงจำว่ารันไฟล์ไหนไปแล้ว จึงไม่รันซ้ำอยู่แล้ว) — รอบสองยอมเฉพาะ error "duplicate column" */
    for (let pass = 0; pass < 2; pass++)
      for (const s of statements(sql)) {
        try { await db.prepare(s).run(); }
        catch (e) { if (!(pass === 1 && /duplicate column/i.test(String(e.message)))) throw e; }
      }
  }

  async function call(method, path, { body, cookie, headers = {} } = {}) {
    const h = { origin: BASE, ...headers };
    if (cookie) h.cookie = cookie;
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await mf.dispatchFetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, res };
  }

  async function lastOtp(email) {
    const r = await db.prepare("select otp from dev_outbox where to_email = ?1 order by id desc limit 1").bind(email).first();
    return r && r.otp;
  }

  /* IP ไม่ซ้ำกันทุกครั้งที่ล็อกอิน (เดิมสุ่ม → ชนกันบางทีแล้วโดนจำกัด 3 ครั้ง/นาที/IP = เทสสะดุด) */
  let ipN = 0;
  const nextIp = () => { ipN++; return `10.250.${Math.floor(ipN / 250)}.${(ipN % 250) + 1}`; };

  /* ใส่อีเมลในรายชื่อที่เข้าได้ (0005 auth_allowlist) */
  const allow = (email) => db.prepare("insert or ignore into auth_allowlist (email, added_at) values (?1, ?2)").bind(email.toLowerCase(), Date.now()).run();

  /* ล็อกอินด้วย OTP จริงทั้งวงจร → คืน cookie + user id
     cf-connecting-ip = IP จริงที่ Cloudflare ใส่ให้ (client ปลอมไม่ได้) */
  async function login(email, ip = nextIp()) {
    await allow(email);
    const headers = { "cf-connecting-ip": ip };
    const s = await call("POST", "/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" }, headers });
    if (s.status !== 200) throw new Error("send otp " + s.status + " " + JSON.stringify(s.data));
    const otp = await lastOtp(email);
    const r = await call("POST", "/api/auth/sign-in/email-otp", { body: { email, otp }, headers });
    if (r.status !== 200) throw new Error("sign-in " + r.status + " " + JSON.stringify(r.data));
    const cookie = r.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    return { cookie, id: r.data.user.id };
  }

  /* นักเรียน/โค้ชพร้อมตัวละคร · role/house ตั้งตรงที่ฐาน (เหมือนหัวหน้าโค้ชจัดบ้าน) */
  async function player(email, name, { role = "student", house = null } = {}) {
    const u = await login(email);
    const p = await call("POST", "/api/profile", { cookie: u.cookie, body: { name, handle: "@" + name.toLowerCase() + "_x" } });
    if (p.status !== 200) throw new Error("profile " + p.status + " " + JSON.stringify(p.data));
    await db.prepare("update profiles set role = ?2, house_id = ?3 where id = ?1").bind(u.id, role, house).run();
    return u;
  }

  /* เลื่อนเวลาเปิดบทย้อนหลัง (แทนการรอจริง) */
  const ageOpen = (uid, lesson, secs) =>
    db.prepare("update gen5_lesson_progress set opened_at = opened_at - ?3 where profile_id = ?1 and lesson_id = ?2").bind(uid, lesson, secs * 1000).run();

  return { mf, db, call, allow, login,player, lastOtp, ageOpen, dispose: () => mf.dispose() };
}

/* วันนี้ตามเวลาไทย ± n วัน */
export const bkkDay = (deltaDays = 0) => new Date(Date.now() + 7 * 3600e3 + deltaDays * 86400e3).toISOString().slice(0, 10);
