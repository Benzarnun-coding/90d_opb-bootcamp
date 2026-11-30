/* ============================================================
   OPB รุ่น 5 · Worker หลัก (Cloudflare Workers + D1)
   /api/auth/*        → โมดูล login (Better Auth: Google เป็นทางหลัก + emailOTP สำรอง) · src/auth.js
   /api/login-options → หน้าเว็บถามว่าเปิด Google ไหม (ไม่ตั้ง client = OTP อย่างเดียว)
   /api/version       → เลขรุ่นข้อมูล (แทน Supabase realtime: หน้าเว็บ poll แล้วโหลดใหม่เมื่อเลขเปลี่ยน)
   /api/leaderboard   → กระดานที่คำนวณไว้แล้ว (แทน mv_leaderboard)
   /api/profile       → สร้างตัวละครของคนที่ล็อกอิน
   /api/gen5/*        → บทเรียน / การบ้าน / ขั้นตัวละคร · src/gen5.js
   scheduled()        → Cron Trigger คำนวณกระดานใหม่ (แทน pg_cron)
   ============================================================ */
import { createAuth, getUserId, handleOtpSend, handleSocialStart, authPathAllowed, googleOn } from "./auth.js";
import { createGen5, HttpError, lbRefreshStmt, bumpStmt } from "./gen5.js";
import { createSocial } from "./social.js";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

async function body(request) {
  /* POST ต้องเป็น JSON เสมอ → ข้ามโดเมนต้อง preflight (กัน CSRF แบบ form) */
  if (!/^application\/json\b/i.test(request.headers.get("content-type") || "")) throw new HttpError(415, "ต้องส่งเป็น JSON");
  let b; try { b = await request.json(); } catch { throw new HttpError(400, "JSON ไม่ถูกต้อง"); }
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "ข้อมูลต้องเป็น JSON object");
  return b;
}

const chars = (s) => [...s].length;
const NAME_BAD = /[<>"'`]/;

async function createProfile(env, uid, b) {
  if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
  const name = String(b.name || "").trim(), handle = String(b.handle || "").trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(b.color || "") ? b.color : "#ff4d6d";
  if (!name || chars(name) > 10 || NAME_BAD.test(name)) throw new HttpError(400, "ชื่อ 1–10 ตัวอักษร ห้ามมี < > ' \" `");
  if (!/^@[A-Za-z0-9._-]{2,30}$/.test(handle)) throw new HttpError(400, "handle ต้องเป็น @ชื่อ 2–30 ตัว (A-Z 0-9 . _ -)");
  const t = Date.now();
  try {
    await env.DB.batch([                                    // สร้างตัวละคร + ขึ้นกระดาน + bump เลขรุ่น ใน batch เดียว
      env.DB.prepare("insert into profiles (id, name, handle, color, created_at) values (?1, ?2, ?3, ?4, ?5)").bind(uid, name, handle, color, t),
      lbRefreshStmt(env.DB, uid, t),
      bumpStmt(env.DB)
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) throw new HttpError(409, "ชื่อหรือ handle นี้มีคนใช้แล้ว หรือสร้างตัวละครไปแล้ว");
    throw e;
  }
  return { ok: true };
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname, method = request.method;

  if (path.startsWith("/api/auth/")) {
    if (!authPathAllowed(path, env)) return json({ error: "ไม่พบเส้นทางนี้" }, 404);   // ใช้แค่ Google + OTP เท่านั้น
    const auth = createAuth(env, request);
    if (path === "/api/auth/email-otp/send-verification-otp" && method === "POST")
      return handleOtpSend(env, request, (r) => auth.handler(r));
    if (path === "/api/auth/sign-in/social") {
      if (method !== "POST") return json({ error: "ไม่พบเส้นทางนี้" }, 404);
      return handleSocialStart(request, (r) => auth.handler(r));
    }
    return auth.handler(request);
  }

  if (path === "/api/login-options" && method === "GET")
    return json({ google: googleOn(env), otp: true }, 200, { "cache-control": "no-store" });

  if (path === "/api/version" && method === "GET") {
    const r = await env.DB.prepare("select seq from change_seq where id = 1").first();
    return json({ seq: r ? r.seq : 0 }, 200, { "cache-control": "public, max-age=2" });
  }
  if (path === "/api/leaderboard" && method === "GET") {
    const r = await env.DB.prepare(`select profile_id as id, name, handle, color, avatar, role, house_id, contents,
                                           gen5_xp, lessons_cleared, stage, stage_title
                                      from leaderboard_cache order by contents desc, gen5_xp desc, name`).all();
    return json({ rows: r.results.map((x) => ({ ...x, avatar: JSON.parse(x.avatar || "{}") })) });
  }

  /* อ่านได้โดยไม่ต้องล็อกอิน (โหมดคนดู #watch เหมือนรุ่น 4) */
  const pub = createSocial(env.DB);
  let pm;
  if (path === "/api/duels" && method === "GET") return json(await pub.duelList());
  if (path === "/api/bosses" && method === "GET") {
    const w = url.searchParams.get("week");
    return json(await pub.bossProgress(w == null || w === "" ? null : Number(w)));
  }
  if ((pm = path.match(/^\/api\/bosses\/(\d+)\/hits$/)) && method === "GET") return json(await pub.bossHits(Number(pm[1])));
  if (path === "/api/guildwar" && method === "GET") return json(await pub.gwBoard());

  if (!path.startsWith("/api/")) return new Response("not found", { status: 404 });

  /* ทุกการเขียนของเกม: ต้องเป็น JSON (บังคับ preflight ข้ามโดเมน) + Origin (ถ้ามี) ต้องอยู่ในรายชื่อที่เชื่อถือ */
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    const trusted = (env.TRUSTED_ORIGINS || env.BETTER_AUTH_URL || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (origin && !trusted.includes(origin)) throw new HttpError(403, "Origin ไม่ได้รับอนุญาต");
    if (!/^application\/json\b/i.test(request.headers.get("content-type") || "")) throw new HttpError(415, "ต้องส่งเป็น JSON");
  }
  const auth = createAuth(env, request);
  const uid = await getUserId(auth, request, env);
  const g = createGen5(env.DB);
  let m;

  if (path === "/api/profile" && method === "POST") return json(await createProfile(env, uid, await body(request)));
  if (path === "/api/gen5/me" && method === "GET") {
    if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
    return json(await g.summary(uid));
  }
  if (path === "/api/gen5/lessons" && method === "GET") return json(await g.myLessons(uid));
  if ((m = path.match(/^\/api\/gen5\/lessons\/([a-z0-9-]{2,40})\/(open|complete|homework)$/)) && method === "POST") {
    const [, id, act] = m;
    if (act === "open") return json(await g.openLesson(uid, id));
    if (act === "complete") return json(await g.completeLesson(uid, id));
    const b = await body(request);
    return json(await g.submitHomework(uid, id, b.url, b.text));
  }
  if ((m = path.match(/^\/api\/gen5\/lessons\/([a-z0-9-]{2,40})$/)) && method === "PUT") {
    const b = await body(request);
    return json(await g.upsertLesson(uid, { ...b, id: m[1] }));
  }
  if (path === "/api/gen5/homework" && method === "GET") return json(await g.pendingHomework(uid));
  if ((m = path.match(/^\/api\/gen5\/homework\/(\d+)\/review$/)) && method === "POST") {
    const b = await body(request);
    return json(await g.reviewHomework(uid, Number(m[1]), b.status, b.note, b.submitted_at));
  }
  if (path === "/api/gen5/settings" && method === "POST") return json(await g.setSettings(uid, await body(request)));

  /* ---- ส่งงาน · ดวล · บอส · GUILD WAR (src/social.js) ---- */
  const s = createSocial(env.DB);
  if (path === "/api/submissions" && method === "POST") return json(await s.submit(uid, (await body(request)).url));
  if ((m = path.match(/^\/api\/submissions\/(\d+)\/void$/)) && method === "POST") { await body(request); return json(await s.voidSubmission(uid, Number(m[1]))); }
  if ((m = path.match(/^\/api\/submissions\/(\d+)$/)) && method === "DELETE") return json(await s.deleteSubmission(uid, Number(m[1])));
  if (path === "/api/duels" && method === "POST") return json(await s.duelCreate(uid, (await body(request)).opponent));
  if ((m = path.match(/^\/api\/duels\/(\d+)\/(accept|decline|close|hat)$/)) && method === "POST") {
    const id = Number(m[1]), b = await body(request);
    if (m[2] === "accept") return json(await s.duelRespond(uid, id, true));
    if (m[2] === "decline") return json(await s.duelRespond(uid, id, false));
    if (m[2] === "close") { if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน"); return json(await s.duelClose(id)); }
    return json(await s.duelHat(uid, id, b.hat));
  }
  if (path === "/api/bosses" && method === "POST") return json(await s.bossUpsert(uid, await body(request)));
  if ((m = path.match(/^\/api\/bosses\/(\d+)$/)) && method === "DELETE") return json(await s.bossDelete(uid, Number(m[1])));
  if ((m = path.match(/^\/api\/guildwar\/(\d+)\/(toggle|score)$/)) && method === "POST") {
    const id = Number(m[1]), b = await body(request);
    if (m[2] === "toggle") return json(await s.gwToggle(uid, id));
    return json(await s.gwScore(uid, id, b.likes, b.comments, b.shares));
  }
  if (path === "/api/guildwar/set" && method === "POST") { const b = await body(request); return json(await s.gwSet(uid, b.rows, !!b.final)); }
  if (path === "/api/guildwar/settings" && method === "POST") return json(await s.gwSettings(uid, await body(request)));

  return json({ error: "ไม่พบเส้นทางนี้" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "เซิร์ฟเวอร์ผิดพลาด" }, 500);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(Promise.all([
      createGen5(env.DB).refreshLeaderboard(),
      createSocial(env.DB).duelHousekeeping()            // แทน cron duel-housekeeping (048)
    ]));
  }
};
