/* ============================================================
   โมดูล login (แยกจากกติกาเกม) — Better Auth + emailOTP บน D1
   ทางหลัก: Login with Google (OAuth code + PKCE, Better Auth socialProviders.google)
     เปิดเมื่อตั้ง GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET เท่านั้น · ไม่ตั้ง = ปิด เหลือ OTP อย่างเดียว
     อีเมลบัญชี Google ต้อง email_verified และอยู่ใน allowlist (ไม่ใช้อีเมลส่ง → ไม่กินโควตา Resend)
   ทางสำรอง: นักเรียนกรอกอีเมล → ได้ OTP 6 หลักทางอีเมล → กรอก OTP → ได้ session cookie
   ไม่มีรหัสผ่าน · OTP เก็บแบบ hash · หมดอายุ 10 นาที · ผิดได้ 5 ครั้ง
   session อายุ 90 วัน (ต่ออายุเองเมื่อใช้งาน วันละครั้ง)
   จำกัดขอ OTP: 3 ครั้ง/นาที/IP (cf-connecting-ip ของ Cloudflare ปลอมไม่ได้) + 3 ครั้ง/10 นาที/อีเมล
   รายชื่อที่เข้าได้: ตาราง auth_allowlist (ปิดได้ด้วย AUTH_ALLOWLIST=off) · คนนอกรายชื่อไม่ได้ OTP และสร้างบัญชีไม่ได้
   เกมรู้จักผู้ใช้แค่ user.id จาก getUserId() เท่านั้น
   ============================================================ */
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { APIError } from "better-auth/api";
import { decodeJwt } from "jose";
import { createMailer } from "./mailer.js";

const allowlistOn = (env) => env.AUTH_ALLOWLIST !== "off";
const normEmail = (e) => String(e || "").trim().toLowerCase();

async function allowed(env, email) {
  if (!allowlistOn(env)) return true;
  return !!(await env.DB.prepare("select 1 from auth_allowlist where email = ?1").bind(normEmail(email)).first());
}

export const googleOn = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const SESSION_DAYS = 90;

/* โปรไฟล์จาก id_token ที่ได้ตรงจาก token endpoint ของ Google (TLS, แลกด้วย code + PKCE + client secret)
   ไม่รับบัญชีที่อีเมลยังไม่ยืนยัน (email_verified ต้องเป็น true) */
function googleUserInfo(token) {
  if (!token || !token.idToken) return null;
  let c; try { c = decodeJwt(token.idToken); } catch { return null; }
  if (!c || c.email_verified !== true || typeof c.email !== "string" || !c.sub) return null;
  return { user: { id: String(c.sub), name: typeof c.name === "string" ? c.name : "", email: normEmail(c.email),
                   image: typeof c.picture === "string" ? c.picture : undefined, emailVerified: true }, data: c };
}

export function createAuth(env, request) {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("BETTER_AUTH_SECRET ยังไม่ได้ตั้ง (อย่างน้อย 32 ตัวอักษร)");
  const mailer = createMailer(env, request);
  return betterAuth({
    database: env.DB,
    secret,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: (env.TRUSTED_ORIGINS || env.BETTER_AUTH_URL || "").split(",").map((s) => s.trim()).filter(Boolean),
    emailAndPassword: { enabled: false },
    session: { expiresIn: 60 * 60 * 24 * SESSION_DAYS, updateAge: 60 * 60 * 24 },
    socialProviders: googleOn(env) ? {
      google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, prompt: "select_account", getUserInfo: googleUserInfo }
    } : {},
    /* บัญชี OTP เดิมกับ Google อีเมลเดียวกัน = คนเดียวกัน (Google ยืนยันอีเมลแล้ว) · อีเมลต่างกันไม่เชื่อม */
    /* เก็บ token ของ Google แบบเข้ารหัส (แอปไม่ได้ใช้ token เลย แต่ไม่เก็บตัวจริงไว้ในฐาน) */
    account: { encryptOAuthTokens: true, accountLinking: { enabled: true, trustedProviders: ["google"], allowDifferentEmails: false } },
    /* error ของ OAuth ที่ไม่มีหน้า error ของคำขอ (state หาย/หมดอายุ/ปลอม, กด Back กลับมาที่ callback) → กลับหน้าเกมพร้อม ?login=fail&error=
       (เดิมไป /api/auth/error ซึ่งปิดไว้ = หน้า JSON 404) */
    onAPIError: { errorURL: env.LOGIN_ERROR_PATH || "/?gen5&login=fail" },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/email-otp/send-verification-otp": { window: 60, max: 3 },
        "/sign-in/email-otp": { window: 60, max: 30 },
        /* ทั้งห้องใช้ Wi-Fi เดียวกัน (IP เดียว) กด Google พร้อมกันได้ · ด่านจริงคือ Google + PKCE + state */
        "/sign-in/social": { window: 60, max: 300 },
        "/callback/google": { window: 60, max: 300 }
      }
    },
    databaseHooks: {
      user: {
        create: {
          async before(user) {
            if (!(await allowed(env, user.email))) throw notListed();
            return { data: user };
          }
        }
      },
      /* ด่านสุดท้ายของทุกทาง (Google + OTP): ออก session เฉพาะอีเมลที่ยังอยู่ใน allowlist
         → เอาชื่อออกจากรายชื่อแล้ว ล็อกอินใหม่ไม่ได้ทั้งสองทาง (session เดิมยังอยู่จนหมดอายุ/โค้ชลบ) */
      session: {
        create: {
          async before(session) {
            const u = await env.DB.prepare('select email from "user" where id = ?1').bind(session.userId).first();
            if (!u || !(await allowed(env, u.email))) throw notListed();
            return { data: session };
          }
        }
      }
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 5,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          await mailer.sendOtp({ email, otp, type });
        }
      })
    ]
  });
}

const notListed = () => new APIError("FORBIDDEN", { code: "NOT_ON_ALLOWLIST", message: "อีเมลนี้ไม่อยู่ในรายชื่อนักเรียนรุ่น 5" });

/* เส้นทาง Better Auth ที่แอปนี้ใช้จริง · ที่เหลือ (reset password, verify-email, change-email ฯลฯ) = 404
   กันช่องส่ง OTP ทางอื่นที่ข้ามด่านต่ออีเมล และกันสร้างรหัสผ่านลับ ๆ ไว้ใช้วันหลัง */
const AUTH_PATHS = new Set([
  "/api/auth/email-otp/send-verification-otp",
  "/api/auth/sign-in/email-otp",
  "/api/auth/get-session",
  "/api/auth/sign-out"
]);
const GOOGLE_PATHS = new Set(["/api/auth/sign-in/social", "/api/auth/callback/google"]);
export const authPathAllowed = (path, env) => AUTH_PATHS.has(path) || (GOOGLE_PATHS.has(path) && googleOn(env));

/* เริ่ม Login with Google: รับเฉพาะ provider "google" และ callback/errorCallback ต้องเป็น path ในเว็บเดียวกัน */
export async function handleSocialStart(request, handler) {
  let b;
  try { b = await request.clone().json(); } catch { return jsonRes({ message: "ต้องส่งเป็น JSON" }, 400); }
  const samePath = (u) => u === undefined || (typeof u === "string" && /^\/(?!\/)[^\\\s]*$/.test(u));
  const KEYS = ["provider", "callbackURL", "errorCallbackURL", "newUserCallbackURL"];   // ฟิลด์อื่น (scopes, loginHint, idToken ฯลฯ) = ไม่รับ
  if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some((k) => !KEYS.includes(k)) || b.provider !== "google"
      || !samePath(b.callbackURL) || !samePath(b.errorCallbackURL) || !samePath(b.newUserCallbackURL))
    return jsonRes({ message: "ข้อมูลไม่ถูกต้อง" }, 400);
  const clean = {}; for (const k of KEYS) if (b[k] !== undefined) clean[k] = b[k];
  const hd = new Headers(request.headers); hd.delete("content-length");
  return handler(new Request(request.url, { method: "POST", headers: hd, body: JSON.stringify(clean) }));
}

const jsonRes = (data, status) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const OTP_WINDOW = 10 * 60 * 1000, OTP_MAX = 3;

/* ขอ OTP: เช็กรายชื่อ + จำกัดต่ออีเมล แล้วค่อยส่งต่อให้ Better Auth
   - ใช้ได้แค่ type "sign-in"
   - คนนอกรายชื่อได้ 200 เหมือนกัน (ไม่บอกว่าอีเมลไหนอยู่ในรายชื่อ) แต่ไม่มี OTP ถูกสร้าง/ส่ง
   - นับโควตาเฉพาะครั้งที่ Better Auth ตอบ 200 (ส่งจริง) → คำขอมั่ว / โดน 429 จาก IP ไม่กินโควตาของเจ้าของอีเมล */
export async function handleOtpSend(env, request, handler) {
  let b;
  try { b = await request.clone().json(); } catch { return jsonRes({ message: "ต้องส่งเป็น JSON" }, 400); }
  const email = normEmail(b && b.email);
  if (!email || (b.type !== "sign-in")) return jsonRes({ message: "ข้อมูลไม่ถูกต้อง" }, 400);
  if (!(await allowed(env, email))) return jsonRes({ success: true }, 200);
  const t = Date.now();
  const [, cnt, day] = await env.DB.batch([
    env.DB.prepare("delete from auth_otp_sends where sent_at < ?1").bind(t - 86400e3),          // เก็บ 24 ชม. ไว้นับเพดานรายวัน
    env.DB.prepare("select count(*) as n from auth_otp_sends where email = ?1 and sent_at >= ?2").bind(email, t - OTP_WINDOW),
    env.DB.prepare("select count(*) as n from auth_otp_sends")
  ]);
  if (cnt.results[0].n >= OTP_MAX) return jsonRes({ message: "ขอรหัสบ่อยเกินไป รอ 10 นาทีแล้วลองใหม่" }, 429);
  /* เพดานส่งรวมทั้งระบบใน 24 ชม. (OTP_DAILY_CAP เช่น 95 สำหรับ Resend ฟรี 100/วัน) · ว่าง/0 = ไม่จำกัด
     หยุดเองก่อนชนโควตาผู้ส่ง (กันคนยิงอีเมลในรายชื่อจนโควตาหมดทั้งวัน) */
  const cap = Number(env.OTP_DAILY_CAP || 0);
  if (cap > 0 && day.results[0].n >= cap)
    return jsonRes({ message: "ระบบส่งรหัสครบโควตา 24 ชั่วโมงแล้ว ลองใหม่อีกครั้งภายหลัง หรือแจ้งโค้ช" }, 503);
  const res = await handler(request);
  if (res.status === 200)
    await env.DB.prepare("insert into auth_otp_sends (email, sent_at) values (?1, ?2)").bind(email, t).run();
  return res;
}

/* คืน user.id ของคนที่ล็อกอิน หรือ null
   เช็ก allowlist ทุกคำขอด้วย (justice รอบ 7): ถอดชื่อออก = session เดิมใช้ไม่ได้ทันที ไม่ต้องรอ 90 วัน */
export async function getUserId(auth, request, env) {
  const s = await auth.api.getSession({ headers: request.headers });
  if (!s || !s.user) return null;
  if (env && !(await allowed(env, s.user.email))) return null;
  return s.user.id;
}
