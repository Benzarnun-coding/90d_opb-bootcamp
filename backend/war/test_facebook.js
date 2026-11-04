/* Guild War — ทดสอบว่า Apify ดึงยอดแชร์ของโพสต์ Facebook ที่นักเรียน/TA ส่งมาได้ไหม
   ใช้: node backend/war/test_facebook.js [actorId]        (ค่าเริ่มต้น morph_coder/facebook-scraper)
   key อ่านจากตัวแปร APIFY_TOKEN หรือไฟล์ backend/war/.env (บรรทัดเดียว: APIFY_TOKEN=...) · ไฟล์นี้ไม่ถูก commit
   ไม่พิมพ์ URL หรือชื่อใครออกหน้าจอ · ผลดิบเก็บใน backend/war/out/ (ไม่ถูก commit) */
const fs = require("fs"), path = require("path");
try { fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; else if (/^\s*apify_api_\S+\s*$/.test(l) && !process.env.APIFY_TOKEN) process.env.APIFY_TOKEN = l.trim(); }); } catch (e) {}  /* รับทั้ง APIFY_TOKEN=... และไฟล์ที่มีแต่รหัสล้วน */
const TOKEN = process.env.APIFY_TOKEN;
if (!TOKEN) { console.error("ยังไม่มี APIFY_TOKEN — สร้างไฟล์ backend/war/.env ที่มีบรรทัด APIFY_TOKEN=... ก่อน"); process.exit(1); }
const ACTOR = (process.argv[2] || "morph_coder/facebook-scraper").replace("/", "~");
const cfg = fs.readFileSync(path.join(__dirname, "../../config.js"), "utf8");
const SBURL = (cfg.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1] + "/rest/v1", KEY = (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1];
const H = { apikey: KEY, Authorization: "Bearer " + KEY };
const N_EACH = +process.env.N_EACH || 10;
(async () => {
  const lb = await fetch(SBURL + "/v_leaderboard?select=id,role,house_id&limit=1000", { headers: H }).then(r => r.json());
  const team = {}; lb.forEach(p => team[p.id] = p.role === "student" ? "student" : (p.house_id ? "TA" : "head"));
  const subs = await fetch(SBURL + "/submissions?select=profile_id,url,platform,created_at&platform=eq.Facebook&created_at=gte.2026-10-28T13:30:00Z&created_at=lt.2026-11-04T13:30:00Z&limit=2000", { headers: H }).then(r => r.json());
  const pick = (who, n) => { const seen = new Set(), out = []; for (const s of subs) if (team[s.profile_id] === who && !seen.has(s.url)) { seen.add(s.url); out.push(s); if (out.length >= n) break; } return out; };
  const sample = [...pick("TA", N_EACH), ...pick("student", N_EACH)];
  console.log(`ส่ง ${sample.length} ลิงก์ Facebook ไปให้ ${ACTOR} (TA ${sample.filter(s => team[s.profile_id] === "TA").length}, นักเรียน ${sample.filter(s => team[s.profile_id] === "student").length})…`);
  const t0 = Date.now();
  const r = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${TOKEN}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ startUrls: sample.map(s => ({ url: s.url })) }) });
  const txt = await r.text(); let items; try { items = JSON.parse(txt); } catch (e) { items = null; }
  console.log("HTTP", r.status, "·", Math.round((Date.now() - t0) / 1000) + " วินาที");
  if (!Array.isArray(items)) { console.log("ผลไม่ใช่รายการ:", txt.slice(0, 300).replace(/https?:\/\/\S+/g, "<url>")); return; }
  fs.mkdirSync(path.join(__dirname, "out"), { recursive: true }); fs.writeFileSync(path.join(__dirname, "out", "fb_test_raw.json"), JSON.stringify(items, null, 1));
  console.log("ได้กลับมา", items.length, "รายการ จาก", sample.length, "ลิงก์");
  if (items[0]) console.log("ชื่อฟิลด์ของรายการแรก:", Object.keys(items[0]).join(", "));
  const shareOf = it => { for (const k of Object.keys(it)) if (/share/i.test(k) && typeof it[k] === "number") return it[k]; if (it.stats) for (const k of Object.keys(it.stats)) if (/share/i.test(k)) return +it.stats[k]; return null; };
  const vals = items.map(shareOf); const ok = vals.filter(v => v !== null);
  console.log("มียอดแชร์ (เป็นตัวเลข):", ok.length, "/", items.length, "· ค่ามัธยฐาน:", ok.length ? ok.slice().sort((a, b) => a - b)[Math.floor(ok.length / 2)] : "-", "· ค่าสูงสุด:", ok.length ? Math.max(...ok) : "-");
  console.log("ผลดิบอยู่ที่ backend/war/out/fb_test_raw.json (ไม่ถูก commit)");
})().catch(e => { console.error("ผิดพลาด:", String(e.message).replace(/token=\S+/g, "token=***")); process.exit(1); });
