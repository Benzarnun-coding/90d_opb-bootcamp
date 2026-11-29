/* ============================================================
   โมดูล login (แยกจากกติกาเกม) — Better Auth + emailOTP บน D1
   นักเรียนกรอกอีเมล → ได้ OTP 6 หลักทางอีเมล → กรอก OTP → ได้ session cookie
   ไม่มีรหัสผ่าน · OTP เก็บแบบ hash · หมดอายุ 10 นาที · ผิดได้ 5 ครั้ง
   จำกัดขอ OTP: 3 ครั้ง/นาที/IP (cf-connecting-ip ของ Cloudflare ปลอมไม่ได้) + 3 ครั้ง/10 นาที/อีเมล
   รายชื่อที่เข้าได้: ตาราง auth_allowlist (ปิดได้ด้วย AUTH_ALLOWLIST=off) · คนนอกรายชื่อไม่ได้ OTP และสร้างบัญชีไม่ได้
   เกมรู้จักผู้ใช้แค่ user.id จาก getUserId() เท่านั้น
   ============================================================ */
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { createMailer } from "./mailer.js";

const allowlistOn = (env) => env.AUTH_ALLOWLIST !== "off";
const normEmail = (e) => String(e || "").trim().toLowerCase();

async function allowed(env, email) {
  if (!allowlistOn(env)) return true;
  return !!(await env.DB.prepare("select 1 from auth_allowlist where email = ?1").bind(normEmail(email)).first());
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
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/email-otp/send-verification-otp": { window: 60, max: 3 },
        "/sign-in/email-otp": { window: 60, max: 10 }
      }
    },
    databaseHooks: {
      user: {
        create: {
          async before(user) {
            if (!(await allowed(env, user.email))) throw new Error("อีเมลนี้ไม่อยู่ในรายชื่อนักเรียนรุ่น 5");
            return { data: user };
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

/* ก่อนส่งต่อคำขอ OTP ให้ Better Auth: เช็กรายชื่อ + จำกัดต่ออีเมล
   คืน Response เมื่อต้องหยุด · null = ไปต่อ
   คนนอกรายชื่อได้ 200 เหมือนกัน (ไม่บอกว่าอีเมลไหนอยู่ในรายชื่อ) แต่ไม่มี OTP ถูกสร้าง/ส่ง */
export async function guardOtpSend(env, request) {
  let email = "";
  try { email = normEmail((await request.clone().json()).email); } catch { return null; }
  if (!email) return null;
  const ok200 = () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { "content-type": "application/json" } });
  if (!(await allowed(env, email))) return ok200();
  const t = Date.now(), win = 10 * 60 * 1000;
  const [, cnt] = await env.DB.batch([
    env.DB.prepare("delete from auth_otp_sends where sent_at < ?1").bind(t - win),
    env.DB.prepare("select count(*) as n from auth_otp_sends where email = ?1").bind(email)
  ]);
  if (cnt.results[0].n >= 3)
    return new Response(JSON.stringify({ message: "ขอรหัสบ่อยเกินไป รอ 10 นาทีแล้วลองใหม่" }), { status: 429, headers: { "content-type": "application/json" } });
  await env.DB.prepare("insert into auth_otp_sends (email, sent_at) values (?1, ?2)").bind(email, t).run();
  return null;
}

/* คืน user.id ของคนที่ล็อกอิน หรือ null */
export async function getUserId(auth, request) {
  const s = await auth.api.getSession({ headers: request.headers });
  return s && s.user ? s.user.id : null;
}
