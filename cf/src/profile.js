/* ============================================================
   ตัวละครรุ่น 5 (ตาราง profiles บน D1)
   GET  /api/profile  → { profile: {...} | null }   ของคนที่ล็อกอิน (null = ยังไม่สร้าง → หน้าเว็บพาไปหน้าสร้างตัวละคร)
   POST /api/profile  → สร้างครั้งเดียว: ชื่อ + สีชุด + หน้าตา (avatar) · handle ไม่ใส่ = ระบบตั้งให้
   ตัวเลือกหน้าตา = ชุดเดียวกับห้องแต่งตัวรุ่น 4 (app.js AV / DEF_AV) เก็บเป็นเลข index
   ============================================================ */
import { HttpError, lbRefreshStmt, bumpStmt } from "./gen5.js";

/* จำนวนตัวเลือกของแต่ละหมวด (ต้องตรงกับ AV ใน app.js — test/profile.test.mjs เทียบให้) */
export const AV_COUNT = { g: 2, sk: 6, hr: 9, hc: 8, gl: 7, top: 14, pt: 3, pc: 7, hat: 22, mo: 6, no: 3 };
export const DEF_AV = { g: 0, sk: 1, hr: 0, hc: 1, gl: 0, top: 0, pt: 0, pc: 0, hat: 0, mo: 0, no: 1 };
/* หมวกที่เลือกเองไม่ได้: มงกุฎ (King of the Week) และหมวกดวล */
export const NO_PICK_HATS = new Set([3, 14, 15, 17, 18, 19, 20, 21]);
/* ของที่ต้องปลดล็อกด้วยผลงาน (UNLOCKS ใน app.js) — ตัวละครใหม่ยังไม่มีผลงาน จึงเลือกตอนสร้างไม่ได้ */
export const LOCKED_AT_START = new Set(["gl:3", "hat:6", "hat:5", "top:5", "hr:8", "hat:7", "hat:8", "hat:9", "hat:10", "gl:5", "top:7", "top:8",
  "hat:11", "hat:12", "hat:13", "gl:6", "top:9", "top:10", "hat:16", "top:11", "top:12", "top:13"]);
export const COLORS = ["#ff4d6d", "#4ee1ff", "#5ef08c", "#ffcc4d", "#ff9f43", "#ff7bc6", "#b06bff", "#3ddbb8"];

const chars = (s) => [...s].length;
const NAME_BAD = /[<>"'`]/;
/* อักขระที่มองไม่เห็น/ช่องว่างปลอม (ชื่อว่างเปล่าบนกระดาน): control, format (ZWSP, RLO, soft hyphen, word joiner, tag ฯลฯ),
   private use, ยังไม่กำหนด, ตัวเติมฮันกึล/อักษรเบรลล์ว่าง, variation selector (เขียนเป็นเลข code point เพื่อไม่ให้มีอักขระล่องหนในซอร์ส) */
const FILLERS = new Set([0x115f, 0x1160, 0x3164, 0xffa0, 0x2800, 0x034f, 0x180e, 0x2061, 0x2062, 0x2063, 0x2064]);
const invisibleChar = (ch) => {
  const cp = ch.codePointAt(0);
  return /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u.test(ch) || FILLERS.has(cp) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0000 && cp <= 0xe0fff);
};
const VS_EMOJI = new Set([0xfe0e, 0xfe0f]);
const PICTO = /\p{Extended_Pictographic}/u;
/* ZWJ (200D) ยอมเฉพาะระหว่างอีโมจิสองตัว (👨‍👩‍👧, 👩‍💻 · รวมกรณีมีสีผิวคั่น) · ที่อื่น = อักขระล่องหน */
function badChars(name) {
  const a = [...name];
  return a.some((ch, i) => {
    if (ch.codePointAt(0) === 0x200d) {
      const prev = a[i - 1], prev2 = a[i - 2], next = a[i + 1];
      const prevOk = prev && (PICTO.test(prev) || (/\p{Emoji_Modifier}/u.test(prev) && prev2 && PICTO.test(prev2)));
      return !(prevOk && next && PICTO.test(next));
    }
    return invisibleChar(ch);
  });
}

/* ตรวจข้อมูลตอนสร้างตัวละคร → คืนค่าที่สะอาดแล้ว หรือโยน HttpError 400 พร้อมข้อความไทย */
export function validateProfileInput(b, uid) {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "ข้อมูลไม่ถูกต้อง");
  if (b.name !== undefined && typeof b.name !== "string") throw new HttpError(400, "ชื่อต้องเป็นข้อความ", "BAD_NAME");
  /* ตัด variation selector ของอีโมจิ (FE0E/FE0F ที่คีย์บอร์ดมือถือแปะให้ เช่น ❤️) ทิ้งก่อน แทนที่จะปฏิเสธ */
  const name = [...String(b.name || "").normalize("NFC")].filter((c) => !VS_EMOJI.has(c.codePointAt(0))).join("").trim().replace(/\s+/g, " ");
  if (!name) throw new HttpError(400, "ใส่ชื่อตัวละครก่อน", "NAME_EMPTY");
  if (chars(name) > 10) throw new HttpError(400, "ชื่อยาวได้ไม่เกิน 10 ตัวอักษร", "BAD_NAME");
  if (NAME_BAD.test(name) || badChars(name))
    throw new HttpError(400, "ชื่อห้ามมี < > ' \" ` หรืออักขระพิเศษที่มองไม่เห็น", "BAD_NAME");
  if (!/[\p{L}\p{N}\p{So}\p{Extended_Pictographic}]/u.test(name)) throw new HttpError(400, "ชื่อต้องมีตัวอักษรหรือตัวเลขอย่างน้อย 1 ตัว", "BAD_NAME");

  let handle;
  if (b.handle === undefined || b.handle === null || b.handle === "") {
    const id = String(uid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toLowerCase();
    handle = "@p" + (id.length >= 2 ? id : (id + "user").slice(0, 4));      // ระบบตั้งให้ (ไม่ซ้ำเพราะมาจาก user id)
  } else {
    handle = typeof b.handle === "string" ? b.handle.trim() : "";
    if (!/^@[A-Za-z0-9._-]{2,30}$/.test(handle)) throw new HttpError(400, "handle ต้องเป็น @ชื่อ 2–30 ตัว (A-Z 0-9 . _ -)", "BAD_HANDLE");
  }

  const color = b.color === undefined ? COLORS[0] : b.color;
  if (typeof color !== "string" || !COLORS.includes(color.toLowerCase())) throw new HttpError(400, "สีชุดต้องเลือกจากสีในเกม", "BAD_COLOR");

  const av = { ...DEF_AV };
  if (b.avatar !== undefined) {
    if (!b.avatar || typeof b.avatar !== "object" || Array.isArray(b.avatar)) throw new HttpError(400, "หน้าตาตัวละครไม่ถูกต้อง", "BAD_AVATAR");
    for (const [k, v] of Object.entries(b.avatar)) {
      if (!Object.hasOwn(AV_COUNT, k)) throw new HttpError(400, "หน้าตาตัวละครไม่ถูกต้อง (" + k + ")", "BAD_AVATAR");
      if (!Number.isInteger(v) || v < 0 || v >= AV_COUNT[k]) throw new HttpError(400, "หน้าตาตัวละครไม่ถูกต้อง (" + k + ")", "BAD_AVATAR");
      if (k === "hat" && NO_PICK_HATS.has(v)) throw new HttpError(400, "หมวกนี้ได้จาก King of the Week หรือการดวลเท่านั้น", "BAD_AVATAR");
      if (LOCKED_AT_START.has(k + ":" + v)) throw new HttpError(400, "ชิ้นนี้ต้องปลดล็อกด้วยผลงานก่อน", "BAD_AVATAR");
      av[k] = v;
    }
  }
  return { name, handle, color: color.toLowerCase(), avatar: av };
}

const pub = (r) => r && { id: r.id, name: r.name, handle: r.handle, color: r.color, role: r.role, house_id: r.house_id,
                          avatar: (() => { try { return JSON.parse(r.avatar || "{}"); } catch { return {}; } })(), created_at: r.created_at };

export async function getProfile(env, uid) {
  if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
  const r = await env.DB.prepare("select id, name, handle, color, role, house_id, avatar, created_at from profiles where id = ?1").bind(uid).first();
  return { profile: pub(r) || null };
}

export async function createProfile(env, uid, b) {
  if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
  const v = validateProfileInput(b, uid);
  const t = Date.now();
  /* insert แบบมีเงื่อนไข: มีตัวละครอยู่แล้ว = ไม่เขียน (กดซ้ำ / สองแท็บพร้อมกัน ได้ตัวละครเดียว)
     ชนชื่อ/handle = ไม่เขียน (on conflict do nothing) · กระดาน + เลขรุ่นข้อมูล ทำเฉพาะเมื่อสร้างจริง
     (ไม่งั้นคำขอที่ถูกปฏิเสธจะ bump ให้ทุกเครื่องโหลดใหม่ · ถ้าขั้นสองพลาด cron คำนวณกระดานให้ทุกนาที) */
  const ins = await env.DB.prepare(`insert into profiles (id, name, handle, color, avatar, created_at)
                    select ?1, ?2, ?3, ?4, ?5, ?6 where not exists (select 1 from profiles where id = ?1)
                    on conflict do nothing`).bind(uid, v.name, v.handle, v.color, JSON.stringify(v.avatar), t).run();
  if (ins.meta.changes === 1) {
    /* ตัวละครถูกบันทึกแล้ว · ขั้นนี้พลาดก็ยังตอบสำเร็จ (cron คำนวณกระดานให้ทุกนาที) */
    try { await env.DB.batch([lbRefreshStmt(env.DB, uid, t), bumpStmt(env.DB)]); } catch (e) { console.error("profile lb/bump", e); }
    return { ok: true, profile: (await getProfile(env, uid)).profile };
  }
  const [mine, sameName] = await Promise.all([
    env.DB.prepare("select 1 from profiles where id = ?1").bind(uid).first(),
    env.DB.prepare("select 1 from profiles where upper(name) = upper(?1)").bind(v.name).first()
  ]);
  if (mine) throw new HttpError(409, "คุณสร้างตัวละครไปแล้ว", "ALREADY_CREATED");
  if (sameName) throw new HttpError(409, "ชื่อนี้มีคนใช้แล้ว ลองชื่ออื่น", "NAME_TAKEN");
  throw new HttpError(409, "handle นี้มีคนใช้แล้ว", "HANDLE_TAKEN");
}
