/* Guild War — คิดคะแนนบ้านด้วยกติกาที่เสนอ (ใช้ซ้อม/ใช้จริง)
   - คะแนนต่อโพสต์ = ไลก์ + คอมเมนต์ + แชร์ (ช่องว่างที่อ่านได้ = 0, ลิงก์ blocked/redirected/captcha = ไม่นับและแจ้งอัตราอ่านไม่ได้)
   - คะแนนต่อคน = ผลรวมของไม่เกิน 5 โพสต์ที่ส่งประกวด
   - สนาม TA = ผลรวมคะแนน TA ในบ้าน ÷ จำนวน TA ทั้งบ้าน · สนามนักเรียน = ผลรวมคะแนนนักเรียน ÷ จำนวนนักเรียนทั้งบ้าน (คนที่ไม่ส่งนับเป็น 0)
   - แต้มตามอันดับในแต่ละสนาม 4-3-2-1 รวมสองสนาม เสมอกันดูเฉลี่ยรวมต่อหัว
   - โพสต์ที่คะแนนเกิน OUTLIER (ค่าเริ่มต้น 5000) ไม่นับ และพิมพ์ id ให้คนตรวจ
   ใช้: node backend/war/score_house.js [results.csv] [key.csv]   (ค่าเริ่มต้น out/results_rehearsal.csv และ out/key_rehearsal.csv) */
const fs = require("fs"), path = require("path");
const OUTLIER = +process.env.OUTLIER || 5000, dir = path.join(__dirname, "out");
const resFile = process.argv[2] || path.join(dir, "results_rehearsal.csv"), keyFile = process.argv[3] || path.join(dir, "key_rehearsal.csv");
const num = v => { if (v == null) return null; let t = String(v).trim().toLowerCase().replace(/,/g, ""); if (!t) return null; const m = t.match(/^([\d.]+)\s*(k|m|พัน|หมื่น|แสน|ล้าน)?/); if (!m) return null; const x = parseFloat(m[1]); if (isNaN(x)) return null; return Math.round(x * ({ k: 1e3, m: 1e6, "พัน": 1e3, "หมื่น": 1e4, "แสน": 1e5, "ล้าน": 1e6 }[m[2]] || 1)); };
const csv = f => fs.readFileSync(f, "utf8").trim().split(/\r?\n/).map(l => l.split(",").map(s => s.trim()));
const cfg = fs.readFileSync(path.join(__dirname, "../../config.js"), "utf8");
const SB = (cfg.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1] + "/rest/v1", KEY = (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1], H = { apikey: KEY, Authorization: "Bearer " + KEY };
(async () => {
  const lb = await fetch(SB + "/v_leaderboard?select=id,role,house_id&limit=1000", { headers: H }).then(r => r.json());
  const houses = await fetch(SB + "/houses?select=id,name&order=id", { headers: H }).then(r => r.json()); const hname = {}; houses.forEach(h => hname[h.id] = h.name);
  const members = {}; lb.forEach(p => { if (!p.house_id) return; const m = members[p.house_id] = members[p.house_id] || { TA: 0, student: 0 }; if (p.role === "student") m.student++; else m.TA++; });
  const key = {}; csv(keyFile).slice(1).forEach(r => key[r[0]] = { person: r[1], team: r[2], house: +r[3] });
  const res = csv(resFile), hdr = res[0].map(s => s.toLowerCase()), ix = n => hdr.indexOf(n);
  const person = {}, unread = {}, outl = []; let read = 0, total = 0;
  res.slice(1).forEach(r => { const k = key[r[ix("id")]]; if (!k) return; total++; const note = (r[ix("note")] || "").toLowerCase(); const u = unread[k.house + "/" + k.team] = unread[k.house + "/" + k.team] || { n: 0, bad: 0 }; u.n++;
    if (/blocked|redirect|captcha/.test(note)) { u.bad++; return; } read++; const pts = (num(r[ix("likes")]) || 0) + (num(r[ix("comments")]) || 0) + (num(r[ix("shares")]) || 0);
    if (pts > OUTLIER) { outl.push(r[ix("id")] + ":" + pts); return; } const p = person[k.person] = person[k.person] || { team: k.team, house: k.house, pts: 0 }; p.pts += pts; });
  const field = {}; Object.values(person).forEach(p => { const f = field[p.house + "/" + p.team] = field[p.house + "/" + p.team] || { sum: 0, people: 0 }; f.sum += p.pts; f.people++; });
  const rows = Object.keys(members).map(h => { const m = members[h]; const ta = field[h + "/TA"] || { sum: 0, people: 0 }, st = field[h + "/student"] || { sum: 0, people: 0 };
    return { h: +h, name: hname[h], taAvg: m.TA ? ta.sum / m.TA : 0, stAvg: m.student ? st.sum / m.student : 0, taPeople: ta.people, stPeople: st.people, taN: m.TA, stN: m.student, taSum: ta.sum, stSum: st.sum }; });
  const rank = key2 => { const s = rows.slice().sort((a, b) => b[key2] - a[key2]); s.forEach((r, i) => r["pt_" + key2] = 4 - i); };
  rank("taAvg"); rank("stAvg"); rows.forEach(r => { r.total = r.pt_taAvg + r.pt_stAvg; r.perHead = (r.taSum + r.stSum) / (r.taN + r.stN); });
  rows.sort((a, b) => b.total - a.total || b.perHead - a.perHead);
  console.log(`อ่านแล้ว ${read}/${total} ลิงก์ · ตัดออก (เกิน ${OUTLIER}): ${outl.length ? outl.join(", ") : "ไม่มี"}`);
  console.log("บ้าน        | สนาม TA: เฉลี่ย/TA (ผู้ส่ง/ทั้งหมด) แต้ม | สนามนักเรียน: เฉลี่ย/คน (ผู้ส่ง/ทั้งหมด) แต้ม | รวมแต้ม");
  rows.forEach(r => console.log(`${(r.name || "").padEnd(11)} | ${r.taAvg.toFixed(1).padStart(7)} (${r.taPeople}/${r.taN}) ${r.pt_taAvg}แต้ม | ${r.stAvg.toFixed(2).padStart(6)} (${r.stPeople}/${r.stN}) ${r.pt_stAvg}แต้ม | ${r.total}`));
  console.log("อ่านไม่ได้ (blocked/redirected/captcha) แยกบ้าน/ทีม:", JSON.stringify(Object.fromEntries(Object.entries(unread).map(([k, u]) => [k, u.bad + "/" + u.n]))));
})().catch(e => console.error("ผิดพลาด:", e.message));
