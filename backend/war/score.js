/* Guild War — คิดคะแนนจากผลที่บอท/คนอ่านมา (results.csv: id,likes,comments,shares,note)
   ใช้: node backend/war/score.js [backend/war/out/results.csv]   (ใช้คู่กับ key.csv จาก export_test20.js)
   กติกา: คะแนนโพสต์ = ไลก์ + คอมเมนต์ + แชร์ (ช่องว่าง = ดึงไม่ได้ ไม่เดา) · ตัดโพสต์ที่เกิน OUTLIER (ค่าเริ่มต้น 5000) ไว้ให้คนตรวจ */
const fs = require("fs"), path = require("path");
const OUTLIER = +process.env.OUTLIER || 5000;
const num = v => { if (v == null) return null; let t = String(v).trim().toLowerCase().replace(/,/g, ""); if (!t || /^(-|n\/a|null|none|hidden|blocked)$/.test(t)) return null;
  const m = t.match(/^([\d.]+)\s*(k|m|พัน|หมื่น|แสน|ล้าน)?/); if (!m) return null; let x = parseFloat(m[1]); if (isNaN(x)) return null;
  const mult = { k: 1e3, m: 1e6, "พัน": 1e3, "หมื่น": 1e4, "แสน": 1e5, "ล้าน": 1e6 }[m[2]] || 1; return Math.round(x * mult); };
const csv = f => fs.readFileSync(f, "utf8").trim().split(/\r?\n/).map(l => l.split(",").map(s => s.trim()));
const dir = path.join(__dirname, "out"), resFile = process.argv[2] || path.join(dir, "results.csv");
const key = {}; csv(path.join(dir, "key.csv")).slice(1).forEach(r => key[r[0]] = r[1]);
const res = csv(resFile); const hdr = res[0].map(s => s.toLowerCase()); const ix = n => hdr.indexOf(n);
const by = { TA: { posts: 0, got: 0, withShares: 0, score: 0, outliers: [] }, student: { posts: 0, got: 0, withShares: 0, score: 0, outliers: [] } };
res.slice(1).forEach(r => { const id = r[ix("id")], t = key[id]; if (!by[t]) return; const b = by[t]; b.posts++;
  const l = num(r[ix("likes")]), c = num(r[ix("comments")]), s = num(r[ix("shares")]);
  if (l === null && c === null && s === null) return; b.got++; if (s !== null) b.withShares++;
  const pts = (l || 0) + (c || 0) + (s || 0); if (pts > OUTLIER) { b.outliers.push(id + ":" + pts); return; } b.score += pts; });
for (const t of ["TA", "student"]) { const b = by[t]; console.log(`${t}: ลิงก์ ${b.posts} · อ่านได้ ${b.got} (${b.posts ? Math.round(b.got / b.posts * 100) : 0}%) · มียอดแชร์ ${b.withShares} · คะแนนรวม ${b.score}` + (b.outliers.length ? ` · ตัดออก (เกิน ${OUTLIER}) ให้คนตรวจ: ${b.outliers.join(", ")}` : "")); }
