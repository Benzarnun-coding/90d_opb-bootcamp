/* ============================================================
   GEN5 PROGRESSION บน D1 — กติกาทั้งหมดอยู่ที่นี่ (ตารางอยู่ใน migrations/0003_gen5.sql)

   หลักกันนับซ้ำ / กัน race:
   - XP ไม่ได้ "บวกเพิ่ม" ตามเหตุการณ์ แต่ "กระทบยอด" (reconcile) จากข้อเท็จจริงปัจจุบันทุกครั้งที่มีการเขียน
       revokeStale → ถอนแถวที่เงื่อนไขไม่จริงแล้ว
       grantClear  → ให้/คืน lesson_clear ที่เงื่อนไขจริง
       grantBonus  → ให้/คืน homework_approved (ต้องอนุมัติ + ผ่านบท)
   - ทั้งสามเป็นคำสั่ง SQL เดียวที่เช็กเงื่อนไขกับเขียนพร้อมกัน และรันใน db.batch() เดียวกับการเขียนต้นเหตุ
     (D1 batch = transaction เดียว เขียนทีละ batch) → ไม่มีช่องว่างระหว่าง "อ่าน" กับ "เขียน"
   - 1 คน 1 บท 1 kind = 1 แถว (unique) · ถอน = revoked_at · คืน = แถวเดิม xp เดิม
   ============================================================ */

/* ---------- เงื่อนไขกลาง (p = gen5_lesson_progress, l = gen5_lessons) ---------- */
const HW_COUNTS = `(h.status = 'approved' or (h.status = 'submitted'
                    and (select hw_counts_when from gen5_settings where id = 1) = 'submitted'))`;
const CLEAR_OK = `p.completed_at is not null
  and not exists (select 1 from gen5_homework h where h.profile_id = p.profile_id and h.lesson_id = l.id and h.status = 'rejected')
  and (l.needs_homework = 0 or exists (select 1 from gen5_homework h
        where h.profile_id = p.profile_id and h.lesson_id = l.id and ${HW_COUNTS}))`;
const HW_APPROVED = `exists (select 1 from gen5_homework h where h.profile_id = p.profile_id and h.lesson_id = l.id and h.status = 'approved')`;
const SCOPE = `(?1 is null or p.profile_id = ?1) and (?2 is null or l.id = ?2)`;

const SQL_REVOKE_STALE = `
update gen5_xp_events set revoked_at = ?3
 where revoked_at is null
   and (?1 is null or profile_id = ?1) and (?2 is null or lesson_id = ?2)
   and not exists (
     select 1 from gen5_lesson_progress p join gen5_lessons l on l.id = p.lesson_id
      where p.profile_id = gen5_xp_events.profile_id and p.lesson_id = gen5_xp_events.lesson_id
        and ${CLEAR_OK}
        and (gen5_xp_events.kind = 'lesson_clear' or ${HW_APPROVED}))`;

const grantSql = (kind, xpCol, extra) => `
insert into gen5_xp_events (profile_id, lesson_id, kind, xp, created_at)
select p.profile_id, l.id, '${kind}', l.${xpCol}, ?3
  from gen5_lesson_progress p join gen5_lessons l on l.id = p.lesson_id
 where ${SCOPE} and ${CLEAR_OK} ${extra}
on conflict (profile_id, lesson_id, kind) do update set revoked_at = null
 where gen5_xp_events.revoked_at is not null`;
const SQL_GRANT_CLEAR = grantSql("lesson_clear", "xp_clear", "");
const SQL_GRANT_BONUS = grantSql("homework_approved", "xp_approved", `and ${HW_APPROVED}`);

/* ---------- กระดานคะแนน + เลขรุ่นข้อมูล (แทน mv_leaderboard / realtime) ---------- */
const SQL_LB_REFRESH = `
insert or replace into leaderboard_cache
  (profile_id, name, handle, color, avatar, role, house_id, contents, gen5_xp, lessons_cleared, stage, stage_title, updated_at)
select pr.id, pr.name, pr.handle, pr.color, pr.avatar, pr.role, pr.house_id,
       (select count(*) from (select row_number() over (partition by s.day_index order by s.created_at, s.id) as rn
                                from submissions s where s.profile_id = pr.id and s.status = 'approved') q
         where coalesce((select max_per_day from cohort_settings where id = 1), 0) = 0
            or q.rn <= (select max_per_day from cohort_settings where id = 1)),     -- ชิ้นที่นับได้ (แทน v_counted)
       x.xp, x.cleared,
       (select max(stage) from gen5_stages where min_xp <= x.xp),
       (select title from gen5_stages where stage = (select max(stage) from gen5_stages where min_xp <= x.xp)),
       ?2
  from profiles pr
  join (select p2.id as pid,
               coalesce((select sum(e.xp) from gen5_xp_events e where e.profile_id = p2.id and e.revoked_at is null), 0) as xp,
               (select count(*) from gen5_xp_events e where e.profile_id = p2.id and e.revoked_at is null and e.kind = 'lesson_clear') as cleared
          from profiles p2) x on x.pid = pr.id
 where (?1 is null or pr.id = ?1)`;
const SQL_BUMP = `update change_seq set seq = seq + 1 where id = 1`;

/* ให้ index.js ใส่การคำนวณกระดานของคนเดียวลงใน batch เดียวกับการสร้างตัวละคร */
export const lbRefreshStmt = (db, uid, t) => db.prepare(SQL_LB_REFRESH).bind(uid, t);
export const bumpStmt = (db) => db.prepare(SQL_BUMP);

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; if (code) this.code = code; }
}

const chars = (s) => [...s].length;                       // นับแบบ code point ให้ตรงกับ length() ของ SQLite
const isHttpUrl = (u) => /^https?:\/\//i.test(u);

/* วันที่วันนี้ตามเวลาไทย (YYYY-MM-DD) และสัปดาห์ของรุ่น 5 · 0 = ยังไม่เริ่ม */
export function bkkDate(nowMs) { return new Date(nowMs + 7 * 3600e3).toISOString().slice(0, 10); }
export function gen5Week(startDate, nowMs) {
  if (!validDate(startDate)) return 0;                    // ว่าง / วันที่เพี้ยน = ล็อกทุกบท (ไม่ใช่ NaN ที่ปลดล็อกหมด)
  const d = (Date.parse(bkkDate(nowMs)) - Date.parse(startDate)) / 86400e3;
  return !(d >= 0) ? 0 : Math.floor(d / 7) + 1;
}
/* YYYY-MM-DD ที่มีอยู่จริง (2026-02-30 / 2026-99-99 ไม่ผ่าน) */
export function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export function createGen5(db, now = () => Date.now()) {
  /* คำสั่งกระทบยอด + กระดาน + เลขรุ่น ต่อท้าย batch ของการเขียนทุกครั้ง */
  const tail = (uid, lessonId, t) => [
    db.prepare(SQL_REVOKE_STALE).bind(uid, lessonId, t),
    db.prepare(SQL_GRANT_CLEAR).bind(uid, lessonId, t),
    db.prepare(SQL_GRANT_BONUS).bind(uid, lessonId, t),
    db.prepare(SQL_LB_REFRESH).bind(uid, t),
    db.prepare(SQL_BUMP)
  ];
  /* รัน write + tail ใน batch เดียว · คืนผลของ write และจำนวนแถวที่ grantClear ให้/คืน */
  async function writeAndReconcile(writes, uid, lessonId) {
    const t = now();
    const stmts = writes.map((w) => (typeof w === "function" ? w(t) : w));
    const res = await db.batch([...stmts, ...tail(uid, lessonId, t)]);
    const n = stmts.length;
    return { writes: res.slice(0, n), clearedNow: res[n + 1].meta.changes > 0 };
  }

  const settings = () => db.prepare("select start_date, hw_counts_when from gen5_settings where id = 1").first();
  const profile = (uid) => db.prepare("select id, role, house_id from profiles where id = ?1").bind(uid).first();

  async function needProfile(uid) {
    if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
    const p = await profile(uid);
    if (!p) throw new HttpError(403, "ยังไม่ได้สร้างตัวละคร");
    return p;
  }
  /* บทที่เปิดใช้ + ปลดล็อกแล้วตามสัปดาห์ของรุ่น 5 */
  async function unlockedLesson(lessonId) {
    const [l, s] = await Promise.all([
      db.prepare("select * from gen5_lessons where id = ?1 and active = 1").bind(lessonId).first(),
      settings()
    ]);
    if (!l) throw new HttpError(404, "ไม่พบบทเรียนนี้");
    const w = gen5Week(s && s.start_date, now());
    if (l.week_no > w) throw new HttpError(403, w === 0 ? "รุ่น 5 ยังไม่เริ่ม" : `บทนี้ยังไม่ปลดล็อก (สัปดาห์ ${l.week_no})`);
    return l;
  }
  const isHead = (p) => p.role === "coach" && p.house_id == null;
  const isTa = (p) => p.role === "coach" && p.house_id != null;

  async function hasClear(uid, lessonId) {
    return !!(await db.prepare("select 1 from gen5_xp_events where profile_id = ?1 and lesson_id = ?2 and kind = 'lesson_clear' and revoked_at is null")
      .bind(uid, lessonId).first());
  }
  async function hwRow(uid, lessonId) {
    return db.prepare("select id, status from gen5_homework where profile_id = ?1 and lesson_id = ?2").bind(uid, lessonId).first();
  }
  async function summary(uid) {
    const r = await db.prepare(`select coalesce(sum(xp), 0) as xp,
             sum(case when kind = 'lesson_clear' then 1 else 0 end) as cleared
        from gen5_xp_events where profile_id = ?1 and revoked_at is null`).bind(uid).first();
    const xp = r ? Number(r.xp) : 0;
    const st = await db.prepare(`select stage, title from gen5_stages where min_xp <= ?1 order by stage desc limit 1`).bind(xp).first();
    const nx = await db.prepare(`select min(min_xp) as m from gen5_stages where min_xp > ?1`).bind(xp).first();
    return { xp, lessons_cleared: Number((r && r.cleared) || 0), stage: st.stage, stage_title: st.title, next_stage_xp: nx && nx.m != null ? nx.m : null };
  }

  return {
    summary,

    /* เปิดบท / กดลิงก์คอนเทนต์ → 0 XP · จดเวลาเปิดครั้งแรกเท่านั้น */
    async openLesson(uid, lessonId) {
      await needProfile(uid);
      const l = await unlockedLesson(lessonId);
      await db.prepare("insert into gen5_lesson_progress (profile_id, lesson_id, opened_at) values (?1, ?2, ?3) on conflict do nothing")
        .bind(uid, lessonId, now()).run();
      const p = await db.prepare("select opened_at from gen5_lesson_progress where profile_id = ?1 and lesson_id = ?2").bind(uid, lessonId).first();
      return { ok: true, opened_at: p.opened_at, min_seconds: l.min_seconds, xp: 0 };
    },

    /* จบบท → ต้องเปิดมาแล้ว >= min_seconds (เช็กในคำสั่ง update เดียว) */
    async completeLesson(uid, lessonId) {
      await needProfile(uid);
      const l = await unlockedLesson(lessonId);
      const p = await db.prepare("select opened_at, completed_at from gen5_lesson_progress where profile_id = ?1 and lesson_id = ?2").bind(uid, lessonId).first();
      if (!p) throw new HttpError(409, "ต้องเปิดบทเรียนก่อน");
      if (p.completed_at == null) {
        const wait = l.min_seconds - Math.floor((now() - p.opened_at) / 1000);
        if (wait > 0) return { ok: false, reason: "too_soon", wait_seconds: wait };
      }
      const { clearedNow } = await writeAndReconcile([
        (t) => db.prepare(`update gen5_lesson_progress set completed_at = ?3
                            where profile_id = ?1 and lesson_id = ?2 and completed_at is null
                              and opened_at <= ?3 - (select min_seconds from gen5_lessons where id = ?2) * 1000`).bind(uid, lessonId, t)
      ], uid, lessonId);
      const cleared = await hasClear(uid, lessonId);
      return { ok: true, cleared_now: clearedNow, cleared, needs_homework: !cleared && !!l.needs_homework };
    },

    /* ส่งการบ้าน (ก่อนหรือหลังจบบทก็ได้) · 1 คน 1 บท 1 แถว · อนุมัติแล้วแก้ไม่ได้ · ถูกตีกลับส่งใหม่ได้ */
    async submitHomework(uid, lessonId, url, text) {
      await needProfile(uid);
      const l = await unlockedLesson(lessonId);
      if (!l.needs_homework) throw new HttpError(400, "บทนี้ไม่มีการบ้าน");
      const u = String(url || "").trim() || null, tx = String(text || "").trim() || null;
      if (!u && !tx) throw new HttpError(400, "ใส่ลิงก์หรือคำตอบการบ้านก่อน");
      if (u && (!isHttpUrl(u) || chars(u) > 500)) throw new HttpError(400, "ลิงก์การบ้านต้องขึ้นต้นด้วย http(s):// และยาวไม่เกิน 500 ตัวอักษร");
      if (tx && chars(tx) > 4000) throw new HttpError(400, "คำตอบยาวเกิน 4000 ตัวอักษร");
      const { writes, clearedNow } = await writeAndReconcile([
        (t) => db.prepare(`insert into gen5_homework (profile_id, lesson_id, answer_url, answer_text, status, submitted_at)
                           values (?1, ?2, ?3, ?4, 'submitted', ?5)
                           on conflict (profile_id, lesson_id) do update
                              set answer_url = excluded.answer_url, answer_text = excluded.answer_text, status = 'submitted',
                                  submitted_at = excluded.submitted_at, reviewed_by = null, reviewed_at = null, note = null
                            where gen5_homework.status <> 'approved'`).bind(uid, lessonId, u, tx, t)
      ], uid, lessonId);
      if (writes[0].meta.changes === 0) throw new HttpError(409, "การบ้านบทนี้โค้ชอนุมัติแล้ว แก้ไม่ได้");
      const p = await db.prepare("select completed_at from gen5_lesson_progress where profile_id = ?1 and lesson_id = ?2").bind(uid, lessonId).first();
      return { ok: true, cleared_now: clearedNow, cleared: await hasClear(uid, lessonId), lesson_done: !!(p && p.completed_at != null) };
    },

    /* โค้ชตรวจการบ้าน: หัวหน้าโค้ช หรือ TA บ้านเดียวกัน · ตรวจของตัวเองไม่ได้
       seenSubmittedAt = submitted_at ของฉบับที่โค้ชเปิดดู · นักเรียนแก้หลังจากนั้น = ตรวจไม่ผ่าน ต้องเปิดดูใหม่ */
    async reviewHomework(uid, hwId, status, note, seenSubmittedAt) {
      const me = await needProfile(uid);
      if (status !== "approved" && status !== "rejected") throw new HttpError(400, "สถานะต้องเป็น approved หรือ rejected");
      if (!Number.isInteger(seenSubmittedAt)) throw new HttpError(400, "ต้องส่ง submitted_at ของฉบับที่ตรวจ");
      const nt = String(note || "").trim() || null;
      if (nt && chars(nt) > 500) throw new HttpError(400, "โน้ตยาวเกิน 500 ตัวอักษร");
      const h = await db.prepare(`select h.id, h.profile_id, h.lesson_id, pr.house_id
                                    from gen5_homework h join profiles pr on pr.id = h.profile_id where h.id = ?1`).bind(hwId).first();
      if (!h) throw new HttpError(404, "ไม่พบการบ้านนี้");
      if (!(isHead(me) || (isTa(me) && me.house_id === h.house_id))) throw new HttpError(403, "เฉพาะโค้ชบ้านนี้หรือหัวหน้าโค้ช");
      if (h.profile_id === uid) throw new HttpError(403, "ตรวจการบ้านตัวเองไม่ได้");
      const { writes } = await writeAndReconcile([
        (t) => db.prepare("update gen5_homework set status = ?2, reviewed_by = ?3, reviewed_at = ?4, note = ?5 where id = ?1 and submitted_at = ?6")
          .bind(hwId, status, uid, t, nt, seenSubmittedAt)
      ], h.profile_id, h.lesson_id);
      if (writes[0].meta.changes === 0) throw new HttpError(409, "นักเรียนแก้การบ้านหลังจากที่คุณเปิดดู โหลดใหม่แล้วตรวจอีกครั้ง");
      return { ok: true, status };
    },

    /* หัวหน้าโค้ช: ตั้งวันเริ่มรุ่น 5 / โหมดนับการบ้าน · สลับโหมดแล้วกระทบยอด XP ทั้งรุ่นทันที */
    async setSettings(uid, { start_date, hw_counts_when } = {}) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      if (start_date !== undefined && start_date !== null && !validDate(start_date)) throw new HttpError(400, "start_date ต้องเป็นวันที่จริงแบบ YYYY-MM-DD");
      if (hw_counts_when !== undefined && !["submitted", "approved"].includes(hw_counts_when)) throw new HttpError(400, "hw_counts_when ต้องเป็น submitted หรือ approved");
      const w = [];
      if (start_date !== undefined) w.push(db.prepare("update gen5_settings set start_date = ?1 where id = 1").bind(start_date));
      if (hw_counts_when !== undefined) w.push(db.prepare("update gen5_settings set hw_counts_when = ?1 where id = 1").bind(hw_counts_when));
      await writeAndReconcile(w, null, null);
      return { ok: true, ...(await settings()) };
    },

    /* หัวหน้าโค้ช: เพิ่ม/แก้บทเรียน · แก้แล้วกระทบยอดบทนั้นทั้งรุ่น (xp ของแถวที่ได้ไปแล้วคงค่าเดิม) */
    async upsertLesson(uid, l) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      if (!l || typeof l.id !== "string") throw new HttpError(400, "ต้องมี id บทเรียน");
      const v = {
        id: l.id, week_no: l.week_no, ord: l.ord ?? 1, title: l.title, content_url: l.content_url ?? null,
        min_seconds: l.min_seconds ?? 300, needs_homework: l.needs_homework === false ? 0 : 1,
        xp_clear: l.xp_clear ?? (l.needs_homework === false ? 0 : 100), xp_approved: l.xp_approved ?? (l.needs_homework === false ? 0 : 20),
        active: l.active === false ? 0 : 1
      };
      try {
        await writeAndReconcile([
          db.prepare(`insert into gen5_lessons (id, week_no, ord, title, content_url, min_seconds, needs_homework, xp_clear, xp_approved, active)
                      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                      on conflict (id) do update set week_no = excluded.week_no, ord = excluded.ord, title = excluded.title,
                         content_url = excluded.content_url, min_seconds = excluded.min_seconds, needs_homework = excluded.needs_homework,
                         xp_clear = excluded.xp_clear, xp_approved = excluded.xp_approved, active = excluded.active`)
            .bind(v.id, v.week_no, v.ord, v.title, v.content_url, v.min_seconds, v.needs_homework, v.xp_clear, v.xp_approved, v.active)
        ], null, v.id);
      } catch (e) {
        if (/constraint/i.test(String(e.message))) throw new HttpError(400, "ข้อมูลบทเรียนไม่ผ่านกติกา: " + e.message);
        throw e;
      }
      return { ok: true, id: v.id };
    },

    /* รายการบทของฉัน: ปลดล็อกหรือยัง + สถานะของฉัน (ไม่ส่งของคนอื่น) */
    async myLessons(uid) {
      await needProfile(uid);
      const s = await settings();
      const w = gen5Week(s && s.start_date, now());
      const r = await db.prepare(`select l.id, l.week_no, l.ord, l.title, l.content_url, l.min_seconds, l.needs_homework, l.xp_clear, l.xp_approved,
               p.opened_at, p.completed_at, h.status as hw_status, h.note as hw_note,
               (select count(*) from gen5_xp_events e where e.profile_id = ?1 and e.lesson_id = l.id and e.kind = 'lesson_clear' and e.revoked_at is null) as cleared
          from gen5_lessons l
          left join gen5_lesson_progress p on p.lesson_id = l.id and p.profile_id = ?1
          left join gen5_homework h on h.lesson_id = l.id and h.profile_id = ?1
         where l.active = 1 order by l.week_no, l.ord`).bind(uid).all();
      return { week: w, hw_counts_when: s.hw_counts_when,
               lessons: r.results.map((x) => {
                 const unlocked = x.week_no <= w;              // บทที่ยังล็อก: ไม่ส่งลิงก์คอนเทนต์ออกไป
                 return { ...x, content_url: unlocked ? x.content_url : null, needs_homework: !!x.needs_homework, cleared: !!x.cleared, unlocked };
               }) };
    },

    /* การบ้านรอตรวจ: หัวหน้าโค้ช = ทั้งรุ่น · TA = บ้านตัวเอง */
    async pendingHomework(uid) {
      const me = await needProfile(uid);
      if (!(isHead(me) || isTa(me))) throw new HttpError(403, "เฉพาะโค้ช");
      const r = await db.prepare(`select h.id, h.profile_id, pr.name, pr.house_id, h.lesson_id, h.answer_url, h.answer_text, h.submitted_at
          from gen5_homework h join profiles pr on pr.id = h.profile_id
         where h.status = 'submitted' and (?1 is null or pr.house_id = ?1) and h.profile_id <> ?2
         order by h.submitted_at`).bind(isHead(me) ? null : me.house_id, uid).all();
      return { homework: r.results };
    },

    async refreshLeaderboard() {
      const t = now();
      await db.prepare(SQL_LB_REFRESH).bind(null, t).run();   // สำรองเฉย ๆ ไม่ bump เลขรุ่น (ไม่ให้ทุกเครื่องโหลดใหม่ทุกนาที)
    },
    _hwRow: hwRow
  };
}
