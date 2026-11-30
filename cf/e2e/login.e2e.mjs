// ============================================================
// Chrome E2E: เข้าสู่ระบบรุ่น 5 ทั้งสองทาง บนหน้าเกมจริง (index.html + app.js) — local เท่านั้น
//   ทาง A  Login with Google : กดปุ่ม Google → หน้า Google (ปลอม, ดักด้วย CDP Fetch) → callback ของ Worker → กลับหน้าเกมพร้อม session
//   ทาง B  OTP สำรอง         : กดลิงก์ "รับรหัสทางอีเมล" → กรอกอีเมล → รหัสจาก dev_outbox (ไม่ส่งเมลจริง) → เข้าสู่ระบบ
//   ล็อกอินแล้วยังไม่มีตัวละคร → หน้าสร้างตัวละครรุ่น 5 (กดจริง) → หน้าเกมเห็นตัวละคร → รีโหลดแล้วยังอยู่
//   แล้วเรียนบท + ส่งการบ้าน → เลื่อนขั้น · จอมือถือ 390×844 · ภาพหน้าจอ (ข้อมูลทดสอบเท่านั้น) (Worker จริงใน Miniflare + D1 ในหน่วยความจำ)
// ไม่ต่อ Google / Supabase / Cloudflare จริง: Chrome บล็อก *supabase.co* · Worker ออกเน็ตได้แค่ Google ปลอม
// ใช้: npm run e2e  (หรือ npm run e2e -- "<chrome.exe>" <โฟลเดอร์โปรไฟล์ทิ้งได้> [โฟลเดอร์ภาพ])
//      ไม่ใส่ = Chrome ที่ตำแหน่งปกติของ Windows + โปรไฟล์ชั่วคราวใน temp · ผลไม่ผ่านข้อใด = exit 1
// ============================================================
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, normalize, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { start, BASE, bkkDay } from "../test/harness.mjs";
import { createGoogleMock, TEST_GOOGLE } from "../test/google-mock.mjs";

import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
const DEFAULT_CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = process.argv[2] || DEFAULT_CHROME;
const profile = process.argv[3] || mkdtempSync(join(tmpdir(), "opb-gen5-e2e-"));
const shots = process.argv[4];
if (!existsSync(chrome)) { console.error("ไม่พบ Chrome: " + chrome + " · usage: node e2e/login.e2e.mjs <chrome> [profileDir] [shotDir]"); process.exit(2); }
const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Worker + Google ปลอม + เว็บ (โดเมนเดียวกัน http://localhost:8787) ----------
const g = await createGoogleMock();
const h = await start({ ...TEST_GOOGLE }, { outbound: g.outbound });
const head = await h.player("e2e-head@example.test", "HEAD", { role: "coach" });
await h.call("PUT", "/api/gen5/lessons/w1-a", { cookie: head.cookie, body: { week_no: 1, title: "บท E2E", min_seconds: 60, content_url: "https://example.com/e2e" } });
await h.call("POST", "/api/gen5/settings", { cookie: head.cookie, body: { start_date: bkkDay(0) } });
await h.allow("e2e-google@example.test");
await h.allow("e2e-otp@example.test");

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const apiLog = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE);
    if (url.pathname.startsWith("/api/")) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const headers = { ...req.headers, "cf-connecting-ip": "10.99.0.1" };
      const r = await h.mf.dispatchFetch(BASE + url.pathname + url.search, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: "manual" });
      apiLog.push(req.method + " " + url.pathname + " " + r.status);
      const out = {}; r.headers.forEach((v, k) => { if (k !== "set-cookie" && k !== "content-encoding" && k !== "content-length") out[k] = v; });
      const sc = r.headers.getSetCookie(); if (sc.length) out["set-cookie"] = sc;
      res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([\\/])+/, "");
    if (!p || p.endsWith("/") || p.endsWith("\\")) p += "index.html";
    if (p.split(/[\\/]/).some((s) => s.startsWith(".") || s === "cf" || s === "backend" || s === "node_modules")) { res.writeHead(404); res.end(); return; }
    const body = await readFile(join(repo, p));
    res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", "cache-control": "no-store" }); res.end(body);
  } catch (e) { res.writeHead(404); res.end("not found"); }
});
await new Promise((r) => server.listen(8787, "127.0.0.1", r));

// ---------- Chrome (headless, โปรไฟล์ทิ้งได้) ----------
const port = 9334;
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--host-resolver-rules=MAP localhost 127.0.0.1", "--window-size=430,2400", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pending = new Map(); const logs = []; const nav = [];
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch (e) {}
    await sleep(200);
  }
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === "Runtime.exceptionThrown") logs.push("EXC " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") logs.push("ERR " + d.params.args.map((a) => a.value ?? a.description).join(" "));
    if (d.method === "Page.frameNavigated" && !d.params.frame.parentId) nav.push(d.params.frame.url);
    if (d.method === "Fetch.requestPaused") {                 // หน้า Google ปลอม: "เลือกบัญชี" แล้วพากลับ callback
      const u = d.params.request.url;
      try {
        const { callbackUrl } = g.consent(u, globalThis.__who);
        nav.push("GOOGLE " + new URL(u).origin + new URL(u).pathname);
        await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: callbackUrl }] });
      } catch (e) {
        logs.push("GOOGLE-MOCK " + e.message);
        await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 400, body: Buffer.from("bad").toString("base64") });
      }
    }
  };
}
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error("eval: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result.result.value; };
async function until(expr, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(150); } return false; }
const card = () => ev(`(()=>{ const c=document.getElementById('gen5Card'); return { hidden:c.hidden, h2:(c.querySelector('h2')||{}).textContent||null,
  buttons:[...c.querySelectorAll('button[data-g5]')].map(b=>b.dataset.g5), step:(c.querySelector('.g5Login')||{dataset:{}}).dataset.step||null,
  msg:(c.querySelector('.g5Msg')||{}).textContent||null, rows:[...c.querySelectorAll('.g5Row small')].map(s=>s.textContent) }; })()`);
/* กดแบบคนจริง: เมาส์ลงที่กลางปุ่ม · ถ้ามีอะไรบังปุ่ม (popup ฯลฯ) = ล้ม (ไม่ใช้ element click ที่ทะลุสิ่งที่บัง) */
async function tap(sel, tries = 0) {
  const pt = await ev(`(()=>{ const b=document.querySelector(${JSON.stringify(sel)}); if(!b) return {miss:true}; b.scrollIntoView({block:'center'});
    const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2, t=document.elementFromPoint(x,y);
    return { x, y, hit: !!(t && (t===b || b.contains(t))), top: t && (t.id||String(t.className)||t.tagName) }; })()`);
  if (pt.miss) throw new Error("ไม่พบ " + sel);
  if (!pt.hit && /toast/.test(pt.top || "") && tries < 20) { await sleep(250); return tap(sel, tries + 1); }   // toast ชั่วคราว = รอให้หายเหมือนคน
  if (!pt.hit) throw new Error("ปุ่มถูกบัง " + sel + " โดย " + pt.top);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", { type, x: pt.x, y: pt.y, button: "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}
/* พิมพ์แบบคนจริง: กดที่ช่อง → ลบของเดิม → พิมพ์ (เกิด input event เหมือนพิมพ์เอง) */
async function typeInto(sel, text) {
  await tap(sel);
  await ev(`document.querySelector(${JSON.stringify(sel)}).select()`);
  await send("Input.insertText", { text });
}
/* popup ของรุ่น 4 ที่เด้งตอนเปิดหน้า (สรุปสัปดาห์ / เลือกเป้าสัปดาห์) → ปิดด้วยปุ่มของมันเหมือนผู้ใช้ */
async function closePopups() {
  for (let i = 0; i < 6; i++) {
    const open = await ev("[...document.querySelectorAll('.modal.on')].map(m=>m.id)");
    if (!open.length) return;
    if (open.includes("recapModal")) await tap("#recapClose");                       // สรุปสัปดาห์ → ไปต่อ
    else if (open.includes("pledgeModal")) { await tap("#plPick .optCard:not([disabled])"); await sleep(200); await tap("#plSave"); }   // เป้าสัปดาห์ → เลือกอันแรก → รับเป้า
    else throw new Error("popup ที่ไม่รู้จัก: " + open.join(","));
    await sleep(600);
  }
}
/* ภาพเต็มจอมือถือ (ไม่ตัดเฉพาะการ์ด) */
async function screen(name, scrollSel) {
  if (!shots) return;
  if (scrollSel) await ev(`(()=>{ const e=document.querySelector(${JSON.stringify(scrollSel)}); if(e) e.scrollIntoView({block:'start'}); })()`);
  await sleep(300);
  const r = await send("Page.captureScreenshot", { format: "png" });
  await mkdir(shots, { recursive: true }); await writeFile(join(shots, name + ".png"), Buffer.from(r.result.data, "base64"));
}
async function shot(name) {
  if (!shots) return;
  const clip = await ev(`(()=>{const r=document.getElementById('gen5Card').getBoundingClientRect();return {x:0,y:r.top+scrollY,width:Math.max(r.width,400),height:Math.max(r.height,40),scale:1};})()`);
  const r = await send("Page.captureScreenshot", { format: "png", clip });
  await mkdir(shots, { recursive: true }); await writeFile(join(shots, name + ".png"), Buffer.from(r.result.data, "base64"));
}
/* ผู้เล่นรุ่น 4 โหมด DEMO (ให้การ์ดโผล่) — ใช้เมธอดเดียวกับปุ่มสร้างตัวละครในหน้า */
async function demoPlayer(name) {
  await ev(`(async()=>{ await DB.createProfile({name:${JSON.stringify(name)}, color:COLORS[0], joined:ALL_SPRINTS, avatar:{}}); location.reload(); })()`).catch(() => {});
  await sleep(2500);
  await closePopups();
}
/* เรียนบท → ย้อนเวลา 61 วิ (แทนรอจริง) → เรียนจบ → ส่งการบ้าน (ผ่านปุ่มในการ์ด) */
async function playLesson(uidExpr) {
  await ev("window.open=()=>null"); await tap('#gen5Card [data-g5=open][data-id="w1-a"]');
  await until(`!!document.querySelector('#gen5Card [data-g5=complete][data-id="w1-a"]')`);
  const sess = await ev(`fetch('/api/auth/get-session',{credentials:'include'}).then(r=>r.json())`);
  await h.ageOpen(sess.user.id, "w1-a", 61);
  await tap('#gen5Card [data-g5=complete][data-id="w1-a"]');
  await until(`!!document.querySelector('#gen5Card [data-g5=hw][data-id="w1-a"]') && !document.querySelector('#gen5Card [data-g5=complete]')`);
  await tap('#gen5Card [data-g5=hw][data-id="w1-a"]');
  await typeInto('#g5Text', 'การบ้าน E2E'); await tap('#gen5Card [data-g5=hwSend]');
  await until(`/ขั้น 2/.test((document.querySelector('#gen5Card h2')||{}).textContent||'')`);
  return { user: sess.user.email, after: await card() };
}
/* หน้าสร้างตัวละครรุ่น 5 (กดจริง) · opts.dress = ห้องแต่งตัว: เพศหญิง + ผมหางม้า · opts.color = index สีชุด */
const onScreen = () => ev("[...document.querySelectorAll('.screen.on')].map(s=>s.id).join(',')");
const heroOf = () => ev("(()=>{ const h=document.querySelector('#gen5Card .g5Hero'); return h ? { name:h.querySelector('b').textContent, sprite: h.querySelectorAll('*').length > 3 } : null; })()");
async function createCharacter(name, opts = {}) {
  const r = {};
  r.redirected = await until("document.getElementById('scG5Create').classList.contains('on')", 10000);
  await closePopups();
  r.screen = await onScreen();
  if (opts.shotName) await screen(opts.shotName);
  if (opts.tryLater) {                                  // ไว้ทีหลัง → หน้าเกมมีปุ่มเดียวพากลับมาสร้าง
    await tap("#g5cLater");
    r.laterInArena = await until("document.getElementById('scArena').classList.contains('on') && !!document.querySelector('#gen5Card [data-g5=create]')", 6000);
    await tap("#gen5Card [data-g5=create]");
    r.laterBack = await until("document.getElementById('scG5Create').classList.contains('on')", 6000);
  }
  if (opts.tryEmpty) {
    await tap("#g5cGo"); await until("!document.getElementById('g5cMsg').hidden");
    r.emptyMsg = await ev("document.getElementById('g5cMsg').textContent");
    r.stillOnCreate = await ev("document.getElementById('scG5Create').classList.contains('on')");
  }
  await typeInto("#g5cName", name);
  if (opts.color != null) await tap("#g5cSwatches .sw:nth-child(" + (opts.color + 1) + ")");
  if (opts.dress) {
    await tap("#g5cDress"); await until("document.getElementById('dressModal').classList.contains('on')");
    await tap('#drOpts .drOpt[data-i="1"]');
    await tap('#drTabs .drTab[data-k="hr"]'); await tap('#drOpts .drOpt[data-i="5"]');
    await tap("#drSave"); await until("!document.getElementById('dressModal').classList.contains('on')");
  }
  if (opts.shotFilled) await screen(opts.shotFilled);
  await tap("#g5cGo");
  if (opts.expectTaken) {
    await until("!document.getElementById('g5cMsg').hidden", 8000);
    r.takenMsg = await ev("document.getElementById('g5cMsg').textContent");
    await typeInto("#g5cName", opts.expectTaken); await tap("#g5cGo");
  }
  r.backToGame = await until("document.getElementById('scArena').classList.contains('on') && !!document.querySelector('#gen5Card .g5Hero')", 10000);
  await sleep(400); await closePopups();
  r.hero = await heroOf();
  r.db = await ev("fetch('/api/profile',{credentials:'include'}).then(r=>r.json()).then(j=>j.profile && {name:j.profile.name,color:j.profile.color,g:j.profile.avatar.g,hr:j.profile.avatar.hr})");
  return r;
}

const out = { A_google: {}, B_otp: {}, C_outsider: {} };
try {
  await connect();
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["*supabase.co*"] });
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://accounts.google.com/*", requestStage: "Request" }] });
  const PAGE = BASE + "/?demo&gen5=live";

  // ---------- ทาง A: Google ----------
  await send("Page.navigate", { url: PAGE }); await sleep(2500);
  await demoPlayer("GOOG");
  await until(`document.querySelector('#gen5Card [data-g5=google]')`);
  out.A_google.loginCard = await card();
  await shot("A1-login-card");
  globalThis.__who = { email: "e2e-google@example.test", name: "E2E Google" };
  nav.length = 0;
  await tap('#gen5Card [data-g5=google]');
  await until(`location.href.startsWith(${JSON.stringify(PAGE)}) && !document.querySelector('#gen5Card .g5Login')`, 12000); await sleep(400);
  await closePopups();
  out.A_google.navigations = [...nav];
  out.A_google.landedOn = await ev("location.pathname+location.search");
  out.A_google.afterLogin = await card();
  out.A_google.create = await createCharacter("มะม่วง", { tryEmpty: true, color: 6, dress: true, shotName: "M1-create-empty", shotFilled: "M2-create-filled" });
  await screen("M3-game-after-create", "#gen5Card");
  await send("Page.reload", { ignoreCache: true }); await sleep(2500); await closePopups();
  await until("!!document.querySelector('#gen5Card .g5Hero')", 10000);
  out.A_google.afterReload = { screen: await onScreen(), hero: await heroOf() };
  await screen("M4-game-after-reload", "#gen5Card");
  out.A_google.play = await playLesson();
  await shot("A2-after-lesson");
  out.A_google.cookieMaxAgeDays = await (async () => { const c = (await send("Network.getCookies", { urls: [BASE] })).result.cookies.find((x) => /session_token/.test(x.name));
    return c ? Math.round((c.expires * 1000 - Date.now()) / 86400e3) : null; })();
  out.A_google.httpOnly = (await send("Network.getCookies", { urls: [BASE] })).result.cookies.filter((x) => /session_token/.test(x.name)).every((x) => x.httpOnly);
  // ล็อกอินอยู่แล้ว แต่กลับมาด้วย ?login=fail (ลองบัญชี Google ผิด) → ยังเห็นบทเรียน ไม่ติดการ์ดเข้าสู่ระบบ
  await send("Page.navigate", { url: PAGE + "&login=fail&error=NOT_ON_ALLOWLIST" }); await sleep(2500); await closePopups();
  await until(`!!document.querySelector('#gen5Card .g5Row')`, 8000);
  out.A_google.failReturnWhileLoggedIn = { card: await card(), url: await ev("location.pathname+location.search"), screen: await onScreen() };

  // ---------- ทาง B: OTP สำรอง (โปรไฟล์สะอาด: ล้าง cookie + localStorage) ----------
  await send("Network.clearBrowserCookies");
  await ev("localStorage.clear()");
  await send("Page.navigate", { url: PAGE }); await sleep(2500);
  await demoPlayer("OTPP");
  await until(`document.querySelector('#gen5Card [data-g5=otpShow]')`);
  out.B_otp.loginCard = await card();
  await tap('#gen5Card [data-g5=otpShow]');
  await until(`document.getElementById('g5Email')`);
  out.B_otp.emailStep = await card();
  await typeInto('#g5Email', 'e2e-otp@example.test'); await tap('#gen5Card [data-g5=otpSend]');
  await until(`document.getElementById('g5Otp')`);
  out.B_otp.codeStep = await card();
  await shot("B1-otp-code-step");
  const otp = await h.lastOtp("e2e-otp@example.test");
  out.B_otp.otpFromOutbox = /^\d{6}$/.test(otp || "");
  // รหัสผิดก่อน 1 ครั้ง → ข้อความ แล้วกรอกถูก
  await typeInto('#g5Otp', otp === "000000" ? "111111" : "000000"); await tap('#gen5Card [data-g5=otpVerify]');
  await until(`!!document.querySelector('#gen5Card .g5Msg')`);
  out.B_otp.wrongCodeMsg = (await card()).msg;
  await typeInto('#g5Otp', otp); await tap('#gen5Card [data-g5=otpVerify]');
  await until(`!document.querySelector('#gen5Card .g5Login')`, 10000); await sleep(400);
  out.B_otp.afterLogin = await card();
  out.B_otp.create = await createCharacter("มะม่วง", { expectTaken: "ส้มโอ", tryLater: true });
  out.B_otp.play = await playLesson();
  await shot("B2-after-lesson");

  // ---------- ทาง C: บัญชี Google นอกรายชื่อ → กลับมาพร้อมข้อความ ไม่มี session ----------
  await send("Network.clearBrowserCookies");
  await ev("localStorage.clear()");
  await send("Page.navigate", { url: PAGE }); await sleep(2500);
  await demoPlayer("OUTS");
  await until(`document.querySelector('#gen5Card [data-g5=google]')`);
  globalThis.__who = { email: "e2e-outsider@example.test" };
  await tap('#gen5Card [data-g5=google]');
  await until(`!!document.querySelector('#gen5Card .g5Msg')`, 12000);
  await closePopups();
  out.C_outsider.landedOn = await ev("location.pathname+location.search");
  await until(`!!document.querySelector('#gen5Card [data-g5=google]')`);
  out.C_outsider.card = await card();
  out.C_outsider.sessionCookie = (await send("Network.getCookies", { urls: [BASE] })).result.cookies.some((x) => /session_token/.test(x.name));
  await shot("C1-outsider");
} catch (e) { out.error = String(e.message || e); }
out.pageErrors = logs;
out.workerOutboundBlocked = g.log.blocked;
out.googleTokenExchanges = g.log.token;
out.mailsInOutbox = (await h.db.prepare("select count(*) n from dev_outbox").first()).n;
out.apiCalls = apiLog.length;
// ---------- ตรวจผล ----------
const A = out.A_google, B = out.B_otp, Cx = out.C_outsider;
const checks = {
  "ไม่มี error ระหว่างรัน": !out.error,
  "หน้าเว็บไม่มี exception/console error": out.pageErrors.length === 0,
  "A: การ์ดแรก = ปุ่ม Google ก่อน ลิงก์ OTP": JSON.stringify(A.loginCard?.buttons) === JSON.stringify(["google", "otpShow"]),
  "A: ผ่านหน้า Google แล้วกลับหน้าเกม": A.navigations?.[0] === "GOOGLE https://accounts.google.com/o/oauth2/v2/auth" && A.landedOn === "/?demo&gen5=live",
  "A: เข้าแล้วไม่เห็นการ์ดเข้าสู่ระบบ": A.afterLogin && A.afterLogin.step === null,
  "A: เรียน+การบ้าน → ขั้น 2": /ขั้น 2/.test(A.play?.after?.h2 || ""),
  "A: cookie session 90 วัน httpOnly": A.cookieMaxAgeDays === 90 && A.httpOnly === true,
  "A: กลับมาด้วย login=fail ตอนล็อกอินอยู่ = ยังเห็นบทเรียน และ URL สะอาด": A.failReturnWhileLoggedIn?.card?.step === null && A.failReturnWhileLoggedIn?.card?.rows?.length > 0 && A.failReturnWhileLoggedIn?.url === "/?demo&gen5=live",
  "B: ขั้น choose → email → code": [B.loginCard?.step, B.emailStep?.step, B.codeStep?.step].join() === "choose,email,code",
  "B: รหัสมาจาก outbox (ไม่ส่งเมลจริง)": B.otpFromOutbox === true,
  "B: รหัสผิด = ข้อความบอก": /รหัสไม่ถูก/.test(B.wrongCodeMsg || ""),
  "B: เข้าแล้ว เรียน+การบ้าน → ขั้น 2": B.afterLogin?.step === null && /ขั้น 2/.test(B.play?.after?.h2 || ""),
  "C: นอกรายชื่อ = กลับการ์ดเข้าสู่ระบบพร้อมข้อความ ไม่มี session": /ไม่อยู่ในรายชื่อ/.test(Cx.card?.msg || "") && Cx.sessionCookie === false && Cx.landedOn === "/?demo&gen5=live",
  "Worker ไม่ออกเน็ตที่อื่น": out.workerOutboundBlocked.length === 0,
  "สร้าง1: ล็อกอินแล้วยังไม่มีตัวละคร → ถูกพาไปหน้าสร้างตัวละคร": A.create?.redirected === true && /scG5Create/.test(A.create?.screen || ""),
  "สร้าง2: ชื่อว่าง กดสร้าง = ข้อความ และยังอยู่หน้าสร้าง": /ใส่ชื่อ/.test(A.create?.emptyMsg || "") && A.create?.stillOnCreate === true,
  "สร้าง3: กดสร้าง → กลับหน้าเกม เห็นตัวละคร (ชื่อ + ตัว) ในการ์ด": A.create?.backToGame === true && A.create?.hero?.name === "มะม่วง" && A.create?.hero?.sprite === true,
  "สร้าง4: บันทึกลง D1 ตรงที่เลือก (สีชุด + เพศหญิง + ผมหางม้า)": A.create?.db?.name === "มะม่วง" && A.create?.db?.color === "#b06bff" && A.create?.db?.g === 1 && A.create?.db?.hr === 5,
  "สร้าง5: รีโหลดแล้วตัวละครยังอยู่ ไม่ถูกพากลับหน้าสร้าง": A.afterReload?.hero?.name === "มะม่วง" && !/scG5Create/.test(A.afterReload?.screen || ""),
  "สร้าง6: ทาง OTP ก็ถูกพามาสร้าง · ชื่อซ้ำ = บอกให้เปลี่ยน · เปลี่ยนแล้วสร้างได้": B.create?.redirected === true && /มีคนใช้แล้ว/.test(B.create?.takenMsg || "") && B.create?.hero?.name === "ส้มโอ",
  "สร้าง8: กด ไว้ทีหลัง → หน้าเกมมีปุ่มสร้างตัวละคร → กดแล้วกลับหน้าสร้าง": B.create?.laterInArena === true && B.create?.laterBack === true,
  "สร้าง7: มีตัวละครแล้ว (กลับมาด้วย login=fail) ไม่ถูกพาไปหน้าสร้าง": !/scG5Create/.test(A.failReturnWhileLoggedIn?.screen || "x")
};
out.checks = checks;
const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
out.result = failed.length ? "FAIL: " + failed.join(" | ") : "PASS " + Object.keys(checks).length + "/" + Object.keys(checks).length;
console.log(JSON.stringify(out, null, 2));
try { ws && ws.close(); } catch (e) {}
proc.kill(); server.close(); await h.dispose();
process.exit(failed.length ? 1 : 0);
