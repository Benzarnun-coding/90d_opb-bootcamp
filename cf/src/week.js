/* ============================================================
   สัปดาห์ของรุ่น 5 — ตัดรอบทุกวันพุธ 20:30 เวลาไทย (Asia/Bangkok ไม่มีเวลาออมแสง = UTC+7 ตลอด)
   (เบ๊นสั่ง 30 พ.ย. 2026 11:18: เหมือนกติการุ่น 4 ไม่ใช่นับ 7 วันจากวันเปิดตอน 04:00)

   สัปดาห์ 1  = ตั้งแต่ 00:00 ของวันเปิดรุ่น ถึงพุธ 20:30 ที่ใกล้ "วันเปิด + 7 วัน" ที่สุด
                (เปิดวันพุธ = จบพุธหน้า 20:30 ตรงกับรุ่น 4 week_end_at(1) = start_date + 7 วัน 20:30)
   สัปดาห์ n  = จบพุธ 20:30 ถัดไปทีละ 7 วัน · 20:29:59 ยังเป็นสัปดาห์เดิม · 20:30:00 พอดี = สัปดาห์ใหม่
   ก่อนวันเปิด = 0 (ยังไม่เริ่ม) · วันเริ่มรุ่นเพี้ยน/ว่าง = 0
   ตัดรอบ "วัน" (day_index, cutoff_hour 04:00) ยังแยกต่างหาก ใช้กับเพดานส่งงานต่อวัน
   ============================================================ */
export const CUT_DOW = 3;               // 0 = อาทิตย์ … 3 = พุธ
export const CUT_HOUR = 20, CUT_MIN = 30;
const BKK = 7 * 3600e3, DAY = 86400e3, WEEK = 7 * DAY;

function startMsOf(startDate) {
  if (typeof startDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return NaN;
  const t = Date.parse(startDate + "T00:00:00+07:00");
  return Number.isFinite(t) && new Date(t + BKK).toISOString().slice(0, 10) === startDate ? t : NaN;   // 2026-02-30 ไม่ผ่าน
}

/* เวลาจบสัปดาห์ 1 (epoch ms) */
export function firstCutMs(startDate) {
  const s = startMsOf(startDate);
  if (!Number.isFinite(s)) return NaN;
  const target = s + 7 * DAY;                                      // 00:00 ไทย ของวันเปิด + 7 วัน
  const dow = new Date(target + BKK).getUTCDay();                  // วันในสัปดาห์ตามเวลาไทย
  let d = (CUT_DOW - dow + 7) % 7;                                 // 0..6 วันถึงพุธถัดไป
  if (d > 3) d -= 7;                                               // เลือกพุธที่ใกล้ที่สุด (ถอยได้ไม่เกิน 3 วัน)
  return target + d * DAY + (CUT_HOUR * 60 + CUT_MIN) * 60e3;
}

/* สัปดาห์ที่ของเวลา nowMs · 0 = ยังไม่เริ่ม / วันเริ่มรุ่นเพี้ยน */
export function weekAt(startDate, nowMs) {
  const s = startMsOf(startDate), end1 = firstCutMs(startDate);
  if (!Number.isFinite(s) || !Number.isFinite(nowMs) || nowMs < s) return 0;
  return nowMs < end1 ? 1 : 2 + Math.floor((nowMs - end1) / WEEK);
}

/* เวลาจบสัปดาห์ w (epoch ms) = พุธ 20:30 ของสัปดาห์นั้น */
export function weekEndAt(startDate, w) {
  const end1 = firstCutMs(startDate);
  return Number.isFinite(end1) ? end1 + (w - 1) * WEEK : NaN;
}
