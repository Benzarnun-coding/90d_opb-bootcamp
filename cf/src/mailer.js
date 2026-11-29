/* ============================================================
   ผู้ส่งอีเมล OTP — เลือกด้วย env.MAIL_MODE
   outbox : เก็บ OTP ลงตาราง dev_outbox ใน D1 ไม่ส่งอีเมลจริง (ใช้ได้เฉพาะ BETTER_AUTH_URL ที่เป็น localhost)
   อื่น ๆ : ยังไม่เปิด — ทางส่งจริง (Cloudflare Email / ผู้ให้บริการอื่น) รอเบ๊นเลือก เพราะต้องสมัคร/อาจมีค่าใช้จ่าย
   ============================================================ */
const isLocal = (url) => {
  try { const h = new URL(url).hostname; return h === "localhost" || h === "127.0.0.1"; } catch { return false; }
};

export function createMailer(env) {
  const mode = env.MAIL_MODE || "";
  if (mode === "outbox") {
    return {
      mode,
      async sendOtp({ email, otp, type }) {
        if (!isLocal(env.BETTER_AUTH_URL)) throw new Error("MAIL_MODE=outbox ใช้ได้เฉพาะเครื่อง local");
        await env.DB.prepare("insert into dev_outbox (to_email, kind, otp, created_at) values (?1, ?2, ?3, ?4)")
          .bind(email, type, otp, Date.now()).run();
      }
    };
  }
  return {
    mode,
    async sendOtp() { throw new Error("ยังไม่ได้ตั้งผู้ส่งอีเมล (MAIL_MODE)"); }
  };
}
