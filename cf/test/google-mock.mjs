// ============================================================
// Google ปลอม (ใช้ทั้งเทสและ Chrome E2E) — ไม่ต่อ Google จริง ไม่มี OAuth client จริง
//   consent(authUrl, who) = หน้า "เลือกบัญชี Google" : ตรวจพารามิเตอร์ที่ Worker ส่งมา แล้วคืน URL callback พร้อม code
//   outbound(request)     = รับ fetch ขาออกของ Worker:
//        POST https://oauth2.googleapis.com/token        → แลก code (ตรวจ client secret + PKCE S256 + redirect_uri)
//        GET  https://www.googleapis.com/oauth2/v3/certs → กุญแจสาธารณะของ id_token ปลอม
//   ที่อยู่อื่นทั้งหมด = 599 (ห้ามออกเน็ต)
// ============================================================
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createHash, randomBytes } from "node:crypto";

export const TEST_GOOGLE = { GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.example", GOOGLE_CLIENT_SECRET: "test-only-google-secret-not-real" };

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function createGoogleMock({ clientId = TEST_GOOGLE.GOOGLE_CLIENT_ID, clientSecret = TEST_GOOGLE.GOOGLE_CLIENT_SECRET } = {}) {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "mock-kid-1", alg: "RS256", use: "sig" };
  const codes = new Map();
  const log = { token: [], certs: 0, blocked: [] };

  /* ผู้ใช้กด "เลือกบัญชีนี้" ในหน้า Google */
  function consent(authUrl, who) {
    const u = new URL(authUrl);
    if (u.origin + u.pathname !== "https://accounts.google.com/o/oauth2/v2/auth") throw new Error("ไม่ใช่หน้า Google: " + u.href);
    const p = Object.fromEntries(u.searchParams);
    if (p.client_id !== clientId) throw new Error("client_id ผิด");
    if (p.response_type !== "code") throw new Error("response_type ต้องเป็น code");
    if (p.code_challenge_method !== "S256" || !p.code_challenge) throw new Error("ต้องใช้ PKCE S256");
    if (!/\bopenid\b/.test(p.scope) || !/\bemail\b/.test(p.scope)) throw new Error("scope ต้องมี openid + email");
    if (!p.state) throw new Error("ไม่มี state");
    const code = "mockcode-" + randomBytes(8).toString("hex");
    codes.set(code, { who, challenge: p.code_challenge, redirect_uri: p.redirect_uri, nonce: p.nonce, used: false });
    const cb = new URL(p.redirect_uri);
    cb.searchParams.set("code", code);
    cb.searchParams.set("state", p.state);
    return { callbackUrl: cb.href, params: p };
  }

  async function idToken(who, nonce) {
    const claims = { email: who.email, email_verified: who.email_verified !== false, name: who.name || "Test User", sub: who.sub || "mock-sub-" + who.email };
    if (nonce) claims.nonce = nonce;
    return new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setIssuer("https://accounts.google.com")
      .setAudience(clientId).setIssuedAt().setExpirationTime("1h").sign(privateKey);
  }

  async function outbound(request) {
    const url = new URL(request.url);
    if (url.href === "https://www.googleapis.com/oauth2/v3/certs") { log.certs++; return Response.json({ keys: [jwk] }); }
    if (url.href === "https://oauth2.googleapis.com/token" && request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      let id = form.get("client_id"), secret = form.get("client_secret");
      const basic = (request.headers.get("authorization") || "").match(/^Basic (.+)$/);
      if (basic) [id, secret] = Buffer.from(basic[1], "base64").toString().split(":").map(decodeURIComponent);
      const c = codes.get(form.get("code"));
      const bad = (why) => { log.token.push({ ok: false, why }); return Response.json({ error: "invalid_grant", error_description: why }, { status: 400 }); };
      if (id !== clientId || secret !== clientSecret) return bad("client");
      if (form.get("grant_type") !== "authorization_code") return bad("grant_type");
      if (!c || c.used) return bad("code");
      if (form.get("redirect_uri") !== c.redirect_uri) return bad("redirect_uri");
      if (b64url(createHash("sha256").update(form.get("code_verifier") || "").digest()) !== c.challenge) return bad("pkce");
      c.used = true;
      log.token.push({ ok: true, email: c.who.email });
      return Response.json({ access_token: "mock-access-" + randomBytes(6).toString("hex"), token_type: "Bearer", expires_in: 3599,
                             scope: "openid email profile", id_token: await idToken(c.who, c.nonce) });
    }
    log.blocked.push(url.host);
    return new Response("blocked: " + url.host, { status: 599 });
  }

  return { consent, outbound, log, clientId };
}
