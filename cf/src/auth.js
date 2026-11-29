/* ============================================================
   โมดูล login (แยกจากกติกาเกม) — Better Auth + emailOTP บน D1
   นักเรียนกรอกอีเมล → ได้ OTP 6 หลักทางอีเมล → กรอก OTP → ได้ session cookie
   ไม่มีรหัสผ่าน · OTP เก็บแบบ hash · หมดอายุ 10 นาที · ผิดได้ 5 ครั้ง
   เกมรู้จักผู้ใช้แค่ user.id จาก getUserId() เท่านั้น
   ============================================================ */
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { createMailer } from "./mailer.js";

export function createAuth(env) {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("BETTER_AUTH_SECRET ยังไม่ได้ตั้ง (อย่างน้อย 32 ตัวอักษร)");
  const mailer = createMailer(env);
  return betterAuth({
    database: env.DB,
    secret,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: (env.TRUSTED_ORIGINS || env.BETTER_AUTH_URL || "").split(",").map((s) => s.trim()).filter(Boolean),
    emailAndPassword: { enabled: false },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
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

/* คืน user.id ของคนที่ล็อกอิน หรือ null */
export async function getUserId(auth, request) {
  const s = await auth.api.getSession({ headers: request.headers });
  return s && s.user ? s.user.id : null;
}
