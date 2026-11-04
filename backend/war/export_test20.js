/* Guild War — สร้างรายการลิงก์ทดสอบ 20 ลิงก์ (TA 10 + นักเรียน 10) สำหรับให้บอท/คนเปิดดูยอดเอง
   ผลลัพธ์อยู่ใน backend/war/out/ (ไม่ถูก commit): tasks.csv (id,url) ให้บอท · key.csv (id,team) ไว้ให้ score.js
   ใช้: node backend/war/export_test20.js */
const fs = require("fs"), path = require("path");
const cfg = fs.readFileSync(path.join(__dirname, "../../config.js"), "utf8");
const SB = (cfg.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1] + "/rest/v1", KEY = (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1];
const H = { apikey: KEY, Authorization: "Bearer " + KEY };
(async () => {
  const lb = await fetch(SB + "/v_leaderboard?select=id,role,house_id&limit=1000", { headers: H }).then(r => r.json());
  const team = {}; lb.forEach(p => team[p.id] = p.role === "student" ? "student" : (p.house_id ? "TA" : "head"));
  const subs = await fetch(SB + "/submissions?select=profile_id,url,platform,created_at&platform=eq.Facebook&created_at=gte.2026-10-28T13:30:00Z&created_at=lt.2026-11-04T13:30:00Z&limit=2000", { headers: H }).then(r => r.json());
  const pick = (who, n) => { const seen = new Set(), out = []; for (const s of subs) if (team[s.profile_id] === who && !seen.has(s.url)) { seen.add(s.url); out.push(s); if (out.length >= n) break; } return out; };
  const sample = [...pick("TA", 10), ...pick("student", 10)];
  fs.mkdirSync(path.join(__dirname, "out"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "out", "tasks.csv"), "id,url\n" + sample.map((s, i) => "L" + String(i + 1).padStart(2, "0") + "," + s.url).join("\n") + "\n");
  fs.writeFileSync(path.join(__dirname, "out", "key.csv"), "id,team\n" + sample.map((s, i) => "L" + String(i + 1).padStart(2, "0") + "," + team[s.profile_id]).join("\n") + "\n");
  console.log("เขียน backend/war/out/tasks.csv และ key.csv แล้ว:", sample.length, "ลิงก์");
})();
