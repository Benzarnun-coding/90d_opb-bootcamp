/* Guild War — ซ้อมก่อนจริง: สร้างรายการลิงก์ Facebook ให้บอทอ่าน
   ทุกคนที่ส่งลิงก์ในสัปดาห์ที่แล้ว ใช้ "ไม่เกิน 5 ลิงก์ล่าสุด" เป็นโพสต์ที่ส่งประกวดจำลอง
   ผล: backend/war/out/tasks_rehearsal.csv (id,url — ให้บอท, สลับลำดับแล้ว ไม่มีชื่อ/ทีม)
        backend/war/out/key_rehearsal.csv (id,person,team,house — ให้ score_house.js)   ทั้งสองไฟล์ไม่ถูก commit
   ใช้: node backend/war/export_rehearsal.js */
const fs = require("fs"), path = require("path");
const cfg = fs.readFileSync(path.join(__dirname, "../../config.js"), "utf8");
const SB = (cfg.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1] + "/rest/v1", KEY = (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1];
const H = { apikey: KEY, Authorization: "Bearer " + KEY };
const PER_PERSON = +process.env.PER_PERSON || 5;
(async () => {
  const lb = await fetch(SB + "/v_leaderboard?select=id,role,house_id&limit=1000", { headers: H }).then(r => r.json());
  const who = {}; lb.forEach(p => who[p.id] = { team: p.role === "student" ? "student" : (p.house_id ? "TA" : "head"), house: p.house_id || 0 });
  const subs = await fetch(SB + "/submissions?select=profile_id,url,created_at&platform=eq.Facebook&created_at=gte.2026-10-28T13:30:00Z&created_at=lt.2026-11-04T13:30:00Z&order=created_at.desc&limit=3000", { headers: H }).then(r => r.json());
  const per = {}, rows = [];
  subs.forEach(s => { const w = who[s.profile_id]; if (!w || w.team === "head" || !w.house) return; per[s.profile_id] = per[s.profile_id] || new Set(); if (per[s.profile_id].size >= PER_PERSON || per[s.profile_id].has(s.url)) return; per[s.profile_id].add(s.url); rows.push({ pid: s.profile_id, url: s.url, team: w.team, house: w.house }); });
  const pidx = {}; let pn = 0; Object.keys(per).forEach(p => pidx[p] = "p" + String(++pn).padStart(3, "0"));
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  const out = path.join(__dirname, "out"); fs.mkdirSync(out, { recursive: true });
  const ids = rows.map((r, i) => "R" + String(i + 1).padStart(3, "0"));
  fs.writeFileSync(path.join(out, "tasks_rehearsal.csv"), "id,url\n" + rows.map((r, i) => ids[i] + "," + r.url).join("\n") + "\n");
  fs.writeFileSync(path.join(out, "key_rehearsal.csv"), "id,person,team,house\n" + rows.map((r, i) => [ids[i], pidx[r.pid], r.team, r.house].join(",")).join("\n") + "\n");
  const byTeam = {}; rows.forEach(r => { const k = r.team + "/house" + r.house; byTeam[k] = (byTeam[k] || 0) + 1; });
  console.log("ลิงก์ซ้อม:", rows.length, "จาก", pn, "คน (สูงสุด", PER_PERSON, "ต่อคน)"); console.log(JSON.stringify(byTeam));
})();
