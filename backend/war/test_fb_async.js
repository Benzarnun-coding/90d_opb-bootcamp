/* Guild War — ทดสอบ Apify แบบ async กับลิงก์ Facebook ชุดที่ 2 (ไม่ซ้ำชุดแรก) แล้วสรุปแยกทีม
   ใช้: OFFSET=10 N_EACH=10 node backend/war/test_fb_async.js [actorId]
   key จาก backend/war/.env · ตั้งเพดานค่าใช้จ่ายต่อรอบ MAX_USD (ค่าเริ่มต้น 0.3) · ไม่พิมพ์ URL/ชื่อ · ผลดิบอยู่ใน backend/war/out/ */
const fs = require("fs"), path = require("path");
try { fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; else if (/^\s*apify_api_\S+\s*$/.test(l) && !process.env.APIFY_TOKEN) process.env.APIFY_TOKEN = l.trim(); }); } catch (e) {}
const TOKEN = process.env.APIFY_TOKEN; if (!TOKEN) { console.error("ไม่มี APIFY_TOKEN"); process.exit(1); }
const ACTOR = (process.argv[2] || "qaseemiqbal/facebook-public-posts-scraper-ultra-premium").replace("/", "~");
const OFFSET = +process.env.OFFSET || 10, N_EACH = +process.env.N_EACH || 10, MAX_USD = process.env.MAX_USD || "0.3";
const cfg = fs.readFileSync(path.join(__dirname, "../../config.js"), "utf8");
const SB = (cfg.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1] + "/rest/v1", KEY = (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1];
const H = { apikey: KEY, Authorization: "Bearer " + KEY };
const API = "https://api.apify.com/v2", mask = s => String(s).replace(/apify_api_\S+/g, "<token>").replace(/https?:\/\/\S+/g, "<url>");
const DONE = ["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"];
(async () => {
  const lb = await fetch(SB + "/v_leaderboard?select=id,role,house_id&limit=1000", { headers: H }).then(r => r.json());
  const team = {}; lb.forEach(p => team[p.id] = p.role === "student" ? "student" : (p.house_id ? "TA" : "head"));
  const subs = await fetch(SB + "/submissions?select=profile_id,url&platform=eq.Facebook&created_at=gte.2026-10-28T13:30:00Z&created_at=lt.2026-11-04T13:30:00Z&limit=2000", { headers: H }).then(r => r.json());
  const pick = (who, skip, n) => { const seen = new Set(), out = []; let i = 0; for (const s of subs) if (team[s.profile_id] === who && !seen.has(s.url)) { seen.add(s.url); if (i++ >= skip) out.push(s); if (out.length >= n) break; } return out; };
  const sample = [...pick("TA", OFFSET, N_EACH), ...pick("student", OFFSET, N_EACH)];
  console.log(`ชุดที่ 2: ${sample.length} ลิงก์ (TA ${sample.filter(s => team[s.profile_id] === "TA").length}, นักเรียน ${sample.filter(s => team[s.profile_id] === "student").length}) · เพดานค่าใช้จ่าย $${MAX_USD}`);
  const start = await fetch(`${API}/acts/${ACTOR}/runs?token=${TOKEN}&maxTotalChargeUsd=${MAX_USD}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ startUrls: sample.map(s => ({ url: s.url })) }) }).then(r => r.json());
  const run = start.data; if (!run) { console.log("เริ่มไม่สำเร็จ:", mask(JSON.stringify(start)).slice(0, 200)); return; }
  const t0 = Date.now(); let st = run;
  while (!DONE.includes(st.status) && Date.now() - t0 < 9 * 60 * 1000) { await new Promise(r => setTimeout(r, 10000)); st = (await fetch(`${API}/actor-runs/${run.id}?token=${TOKEN}`).then(r => r.json())).data; }
  if (!DONE.includes(st.status)) { await fetch(`${API}/actor-runs/${run.id}/abort?token=${TOKEN}`, { method: "POST" }); st = (await fetch(`${API}/actor-runs/${run.id}?token=${TOKEN}`).then(r => r.json())).data; console.log("หมดเวลารอ จึงสั่งหยุด"); }
  console.log("สถานะ", st.status, "· ใช้เวลา", Math.round((Date.now() - t0) / 1000), "วินาที · ค่าใช้จ่าย $" + (st.usageTotalUsd || 0).toFixed(3));
  const items = await fetch(`${API}/datasets/${st.defaultDatasetId}/items?token=${TOKEN}`).then(r => r.json());
  fs.mkdirSync(path.join(__dirname, "out"), { recursive: true }); fs.writeFileSync(path.join(__dirname, "out", "fb_test2_raw.json"), JSON.stringify(items, null, 1));
  const byIn = {}; items.forEach(x => { byIn[x.inputUrl || x.sourceUrl] = x; });
  const out = { TA: { n: 0, got: 0, likes: 0, comments: 0, shares: 0, v: [] }, student: { n: 0, got: 0, likes: 0, comments: 0, shares: 0, v: [] } }; const odd = [];
  sample.forEach(s => { const t = team[s.profile_id], o = out[t]; o.n++; const it = byIn[s.url]; if (!it) return; o.got++; const e = it.engagement || {}; if (e.likes != null) o.likes++; if (e.comments != null) o.comments++; if (e.shares != null) o.shares++; const v = (e.likes || 0) + (e.comments || 0) + (e.shares || 0); if (e.likes != null || e.comments != null) { if (v > 5000) odd.push(t + " " + v + (it.canonicalUrl && it.canonicalUrl !== s.url ? " (ลิงก์ปลายทางต่างจากที่ส่ง)" : "")); else o.v.push(v); } });
  const med = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
  for (const t of ["TA", "student"]) { const o = out[t]; console.log(`${t}: ส่ง ${o.n} · ได้รายการ ${o.got} · มีไลก์ ${o.likes} · คอมเมนต์ ${o.comments} · แชร์ ${o.shares} · ค่ากลางไลก์+คอมเมนต์+แชร์ต่อโพสต์ ${med(o.v)} (จาก ${o.v.length} โพสต์)`); }
  if (odd.length) console.log("ตัวเลขสูงผิดปกติ (ตัดออก ให้คนตรวจ):", odd.join("; "));
})().catch(e => console.error("ผิดพลาด:", mask(e.message)));
