/* ============================================================
   ส่งงาน · ดวล · บอส · GUILD WAR บน D1 (พอร์ตจาก Supabase 022/048/050–077/078–083)
   ตาราง: migrations/0006_social.sql

   หลักเดียวกับ gen5.js: ทุกเงื่อนไขที่กันโกง/กันซ้ำอยู่ใน "คำสั่ง SQL เดียวที่เช็กแล้วเขียน"
   (INSERT…SELECT…WHERE / UPDATE…WHERE) แล้วดู meta.changes · ไม่มีช่องว่างระหว่างอ่านกับเขียน
   ============================================================ */
import { HttpError, lbRefreshStmt, bumpStmt, bkkDate } from "./gen5.js";

const chars = (s) => [...s].length;
const optInt = (x) => x == null || Number.isInteger(x);                 // ว่าง หรือจำนวนเต็ม

/* ---------- ลิงก์ (พอร์ต norm_url ของ 020) ---------- */
export function normUrl(u) {
  let x = String(u || "").trim().replace(/#.*$/, "").replace(/^https?:\/\//i, "").replace(/^(www|m|mobile|web)\./i, "");
  const host = x.split("/")[0].split("?")[0].toLowerCase();
  if (/(^|\.)(tiktok\.com|instagram\.com|youtu\.be|threads\.net|threads\.com|x\.com|twitter\.com)$/.test(host)) {
    x = x.replace(/\?.*$/, "");
  } else {
    x = x.replace(/([?&])(utm_[a-z]+|fbclid|igsh|igshid|si|feature|ref|mibextid|rdid|share_url|_t|_r)=[^&]*/gi, "$1")
         .replace(/&&+/g, "&").replace(/\?&/, "?").replace(/[?&]+$/, "");
  }
  return x.replace(/\/+(\?|$)/, "$1").toLowerCase();
}
export function platformOf(u) {
  const h = normUrl(u).split("/")[0];
  const is = (re) => re.test(h);
  if (is(/(^|\.)tiktok\.com$/)) return "TikTok";
  if (is(/(^|\.)(youtube\.com|youtu\.be)$/)) return "YouTube";
  if (is(/(^|\.)instagram\.com$/)) return "Instagram";
  if (is(/(^|\.)threads\.(net|com)$/)) return "Threads";
  if (is(/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/)) return "Facebook";
  if (is(/(^|\.)(x\.com|twitter\.com)$/)) return "X";
  return "Blog";
}

/* ---------- วัน/สัปดาห์ของรุ่น (เวลาไทย ตัดรอบ cutoff_hour) ---------- */
export function dayIndexOf(nowMs, startDate, cutoffHour = 4) {
  if (!startDate) return 0;
  const d = (Date.parse(bkkDate(nowMs - cutoffHour * 3600e3)) - Date.parse(startDate)) / 86400e3;
  return Number.isFinite(d) ? d + 1 : 0;
}
export const weekOfDay = (day) => (day >= 1 ? Math.floor((day - 1) / 7) + 1 : 0);
/* เวลาจบสัปดาห์ w (ms) = เวลาตัดรอบของวันแรกของสัปดาห์ถัดไป */
export function weekEndMs(startDate, w, cutoffHour = 4) {
  return Date.parse(startDate + "T00:00:00+07:00") + (w * 7) * 86400e3 + cutoffHour * 3600e3;
}

/* ชิ้นที่ "นับได้" = approved และไม่เกินเพดานต่อวัน (max_per_day ว่าง/0 = ไม่จำกัด) — แทน v_counted */
const COUNTED = `(select s.*, row_number() over (partition by s.profile_id, s.day_index order by s.created_at, s.id) as rn
                    from submissions s where s.status = 'approved')`;
const COUNTED_OK = `(coalesce((select max_per_day from cohort_settings where id = 1), 0) = 0
                     or c.rn <= (select max_per_day from cohort_settings where id = 1))`;
/* งานชิ้นนี้อยู่ในช่วงของบอส b ไหม */
const IN_BOSS = `(case when b.start_at is null then c.week_no = b.week_no
                      else c.created_at >= b.start_at and c.created_at < b.end_at end)`;
const BOSS_FIGHTER = `p.role in ('student','coach') and (b.house_id is null or p.house_id = b.house_id)`;

const GW_PTS = (l, c, s) => `min(${l} + 3 * ${c} + 5 * ${s}, (select cap from guild_war_settings where id = 1))`;
export const guildWarPts = (l, c, s, cap = 1000) => Math.min((l || 0) + 3 * (c || 0) + 5 * (s || 0), cap);

export function createSocial(db, now = () => Date.now()) {
  const cohort = () => db.prepare("select * from cohort_settings where id = 1").first();
  const profile = (uid) => db.prepare("select id, name, role, house_id from profiles where id = ?1").bind(uid).first();
  async function needProfile(uid) {
    if (!uid) throw new HttpError(401, "ต้องล็อกอินก่อน");
    const p = await profile(uid);
    if (!p) throw new HttpError(403, "ยังไม่ได้สร้างตัวละคร");
    return p;
  }
  const isHead = (p) => p.role === "coach" && p.house_id == null;
  const isTa = (p) => p.role === "coach" && p.house_id != null;
  async function today() {
    const c = await cohort();
    const d = dayIndexOf(now(), c && c.start_date, c ? c.cutoff_hour : 4);
    return { c, day: d, started: d >= 1, ended: c && d > c.total_days };
  }
  function rollCrit(c) {
    const r = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const p10 = c.crit10, p5 = c.crit5, p3 = c.crit3;
    return r < p10 ? 10 : r < p10 + p5 ? 5 : r < p10 + p5 + p3 ? 3 : 1;
  }

  return {
    /* ================= ส่งงาน ================= */
    async submit(uid, url) {
      const me = await needProfile(uid);
      const u = String(url || "").trim();
      if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u) || chars(u) > 500) throw new HttpError(400, "ลิงก์ต้องขึ้นต้นด้วย http(s):// และยาวไม่เกิน 500 ตัวอักษร");
      const { c, day, started, ended } = await today();
      if (!started) throw new HttpError(403, "รุ่นยังไม่เริ่ม");
      if (ended) throw new HttpError(403, "จบรุ่นแล้ว");
      const key = normUrl(u), plat = platformOf(u), week = weekOfDay(day), t = now();
      /* คริ: สุ่มเมื่อมีบอสในสัปดาห์นี้ (ทั้งรุ่น หรือบ้านตัวเอง) และเป็นนักเรียน/TA · จำผลต่อ (คน + ลิงก์) */
      let crit = 1, rolled = false;
      if (me.role === "student" || isTa(me)) {
        const boss = await db.prepare(`select 1 from bosses b where (b.house_id is null or b.house_id = ?2)
            and (case when b.start_at is null then b.week_no = ?1 else ?3 >= b.start_at and ?3 < b.end_at end) limit 1`)
          .bind(week, me.house_id, t).first();
        if (boss) {
          const prev = await db.prepare("select crit from crit_rolls where profile_id = ?1 and url_key = ?2").bind(uid, key).first();
          crit = prev ? prev.crit : rollCrit(c);
          rolled = true;
        }
      }
      try {
        const res = await db.batch([
          db.prepare(`insert into submissions (profile_id, url, url_key, platform, day_index, week_no, status, crit, created_at)
                      values (?1, ?2, ?3, ?4, ?5, ?6, 'approved', ?7, ?8)`).bind(uid, u, key, plat, day, week, crit, t),
          db.prepare("insert or ignore into crit_rolls (profile_id, url_key, crit) select ?1, ?2, ?3 where ?4").bind(uid, key, crit, rolled ? 1 : 0),
          lbRefreshStmt(db, uid, t),
          bumpStmt(db)
        ]);
        return { ok: true, id: res[0].meta.last_row_id, platform: plat, day_index: day, week_no: week, crit };
      } catch (e) {
        if (/UNIQUE/i.test(String(e.message))) throw new HttpError(409, "ลิงก์นี้ถูกส่งไปแล้ว");
        throw e;
      }
    },

    /* ยกเลิกงาน: หัวหน้าโค้ช หรือ TA บ้านเดียวกับเจ้าของงาน → status = rejected (ไม่นับทุกที่ ถอนจาก guild war) */
    async voidSubmission(uid, id) {
      const me = await needProfile(uid);
      const s = await db.prepare("select s.id, s.profile_id, p.house_id from submissions s join profiles p on p.id = s.profile_id where s.id = ?1").bind(id).first();
      if (!s) throw new HttpError(404, "ไม่พบงานชิ้นนี้");
      if (!(isHead(me) || (isTa(me) && me.house_id === s.house_id))) throw new HttpError(403, "เฉพาะหัวหน้าโค้ชหรือ TA บ้านนี้");
      const t = now();
      await db.batch([
        db.prepare("update submissions set status = 'rejected' where id = ?1").bind(id),
        db.prepare("delete from guild_war where sub_id = ?1").bind(id),
        lbRefreshStmt(db, s.profile_id, t), bumpStmt(db)
      ]);
      return { ok: true };
    },
    /* เจ้าของ "ลบ" งานตัวเอง = soft delete (status = rejected) ไม่ลบแถวจริง
       → ลิงก์ (url_key) ยังจองไว้ ส่งซ้ำไม่ได้: กันลบแล้วส่งใหม่เพื่อ ล้างการ void ของโค้ช / ย้ายงานเก่ามาเป็นวันนี้
         (ดวล บอส คริ ช่วง guild war) · งานที่ถูก void แล้วลบไม่ได้ (ไม่ใช่ approved)
       งานที่ส่งประกวด guild war อยู่ลบไม่ได้ → ถอนด้วยปุ่มประกวดก่อน (ซึ่งปิดตามเวลาศึก) */
    async deleteSubmission(uid, id) {
      await needProfile(uid);
      const t = now();
      const r = await db.batch([
        db.prepare(`update submissions set status = 'rejected'
                     where id = ?1 and profile_id = ?2 and status = 'approved'
                       and not exists (select 1 from guild_war g where g.sub_id = ?1)`).bind(id, uid),
        lbRefreshStmt(db, uid, t), bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) {
        const s = await db.prepare("select status, (select 1 from guild_war g where g.sub_id = s.id) as gw from submissions s where id = ?1 and profile_id = ?2").bind(id, uid).first();
        if (!s || s.status !== "approved") throw new HttpError(404, "ไม่พบงานชิ้นนี้ของคุณ (หรือถูกยกเลิกไปแล้ว)");
        if (s.gw) throw new HttpError(409, "งานนี้ส่งประกวด GUILD WAR อยู่ ถอนจากการประกวดก่อน");
        throw new HttpError(409, "ลบไม่ได้");
      }
      return { ok: true };
    },

    /* ================= ดวล ================= */
    async duelCreate(uid, opponent) {
      await needProfile(uid);
      if (typeof opponent !== "string" || !opponent || opponent === uid) throw new HttpError(400, "เลือกคู่ดวลที่ไม่ใช่ตัวเอง");
      if (!(await profile(opponent))) throw new HttpError(404, "ไม่พบคู่ดวล");
      if (!(await today()).started) throw new HttpError(403, "รุ่นยังไม่เริ่ม");
      /* ค้างได้คนละ 1 ดวล (pending/active) ทั้งฝั่งคนท้าและคนถูกท้า — เช็กกับเขียนในคำสั่งเดียว */
      const r = await db.batch([
        db.prepare(`insert into duels (challenger, opponent, status, created_at)
                    select ?1, ?2, 'pending', ?3
                     where not exists (select 1 from duels d where d.status in ('pending','active')
                                         and (d.challenger in (?1, ?2) or d.opponent in (?1, ?2)))`).bind(uid, opponent, now()),
        bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) throw new HttpError(409, "มีดวลค้างอยู่แล้ว รอให้จบก่อน");
      return { ok: true, id: r[0].meta.last_row_id };
    },
    /* คนถูกท้าเท่านั้นที่รับ/ปฏิเสธได้ · รับ = เริ่มนับวันนี้ 7 วัน */
    async duelRespond(uid, id, accept) {
      await needProfile(uid);
      const { day } = await today();
      const r = await db.batch([
        accept
          ? db.prepare("update duels set status = 'active', start_day = ?3, end_day = ?3 + 6 where id = ?1 and status = 'pending' and opponent = ?2").bind(id, uid, day)
          : db.prepare("update duels set status = 'declined' where id = ?1 and status = 'pending' and opponent = ?2").bind(id, uid),
        bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) throw new HttpError(409, "รับ/ปฏิเสธไม่ได้ (เฉพาะคนถูกท้า และคำท้าต้องยังรออยู่)");
      return { ok: true, status: accept ? "active" : "declined" };
    },
    /* ปิดดวลที่เลยวันสุดท้ายแล้ว ใครก็กดได้ · ผู้ชนะ = ชิ้นที่นับได้ในช่วงดวลมากกว่า (เท่ากัน = เสมอ) */
    async duelClose(id) {
      const { day } = await today();
      const r = await db.batch([this._closeStmt(day, id), bumpStmt(db)]);
      if (r[0].meta.changes === 0) throw new HttpError(409, "ดวลยังไม่จบ หรือปิดไปแล้ว");
      return { ok: true };
    },
    _closeStmt(day, id) {
      const sc = (who) => `(select count(*) from ${COUNTED} c where c.profile_id = duels.${who}
                              and c.day_index between duels.start_day and duels.end_day and ${COUNTED_OK})`;
      return db.prepare(`update duels set status = 'done', prize_hat = null,
                           winner = case when ${sc("challenger")} > ${sc("opponent")} then challenger
                                         when ${sc("opponent")} > ${sc("challenger")} then opponent else null end
                          where status = 'active' and end_day is not null and ?1 > end_day and (?2 is null or id = ?2)`).bind(day, id ?? null);
    },
    /* ผู้ชนะเลือกหมวกให้ผู้แพ้ใส่ ได้ครั้งเดียว */
    async duelHat(uid, id, hat) {
      await needProfile(uid);
      if (!Number.isInteger(hat) || hat < 0 || hat > 50) throw new HttpError(400, "หมวกไม่ถูกต้อง");
      const r = await db.batch([
        db.prepare("update duels set prize_hat = ?3 where id = ?1 and status = 'done' and winner = ?2 and prize_hat is null").bind(id, uid, hat),
        bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) throw new HttpError(409, "ผู้ชนะเท่านั้นที่เลือกหมวกได้ และเลือกได้ครั้งเดียว");
      return { ok: true };
    },
    /* คะแนนดวลคิดในคำสั่งเดียว (ไม่ยิงทีละดวล — เส้นนี้เปิดสาธารณะ) */
    async duelList() {
      const { day } = await today();
      const sc = (who) => `(case when d.start_day is null then 0 else
          (select count(*) from ${COUNTED} c where c.profile_id = d.${who}
             and c.day_index between d.start_day and d.end_day and ${COUNTED_OK}) end)`;
      const r = await db.prepare(`select d.*, pc.name as challenger_name, po.name as opponent_name,
               ${sc("challenger")} as challenger_score, ${sc("opponent")} as opponent_score
          from duels d join profiles pc on pc.id = d.challenger join profiles po on po.id = d.opponent
         where d.status in ('pending','active') or d.id in (select id from duels where status = 'done' order by id desc limit 50)
         order by d.id desc`).all();
      return { today: day, duels: r.results };
    },
    /* Cron (แทน duel_housekeeping 048): คำท้าค้าง 7 วันหมดอายุ · ดวลที่ครบแล้วปิดผลให้ */
    async duelHousekeeping() {
      const { day } = await today();
      const r = await db.batch([
        db.prepare("update duels set status = 'expired' where status = 'pending' and created_at < ?1").bind(now() - 7 * 86400e3),
        this._closeStmt(day, null)
      ]);
      const changed = r[0].meta.changes + r[1].meta.changes;
      if (changed) await bumpStmt(db).run();
      return { expired: r[0].meta.changes, closed: r[1].meta.changes };
    },

    /* ================= บอส ================= */
    async bossUpsert(uid, b) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      const { c } = await today();
      if (!b || typeof b !== "object") throw new HttpError(400, "ข้อมูลบอสไม่ถูกต้อง");
      const v = { id: b.id ?? null, week_no: b.week_no, house_id: b.house_id ?? null, name: typeof b.name === "string" ? b.name.trim() : "", emoji: b.emoji || "👹",
                  hp: b.hp, reward: b.reward ?? null, skin: b.skin ?? null, start_at: b.start_at ?? null, end_at: b.end_at ?? null };
      if (!Number.isInteger(v.week_no) || !Number.isInteger(v.hp)) throw new HttpError(400, "week_no และ hp ต้องเป็นจำนวนเต็ม");
      if (!optInt(v.id) || !optInt(v.house_id) || !optInt(v.start_at) || !optInt(v.end_at)) throw new HttpError(400, "id / house_id / start_at / end_at ต้องเป็นจำนวนเต็ม (เวลา = epoch ms)");
      if (typeof v.emoji !== "string" || chars(v.emoji) > 8) throw new HttpError(400, "emoji ยาวเกิน 8 ตัว");
      if (v.skin != null && (typeof v.skin !== "string" || chars(v.skin) > 40)) throw new HttpError(400, "skin ยาวเกิน 40 ตัว");
      if (v.reward != null && typeof v.reward !== "string") throw new HttpError(400, "reward ต้องเป็นข้อความ");
      if (v.start_at != null && v.end_at == null) {
        if (!c || !c.start_date) throw new HttpError(400, "ตั้งวันเริ่มรุ่นก่อน (ใช้คำนวณเวลาจบสัปดาห์)");
        v.end_at = weekEndMs(c.start_date, v.week_no, c.cutoff_hour);
      }
      try {
        const sql = v.id == null
          ? db.prepare(`insert into bosses (week_no, house_id, name, emoji, hp, reward, skin, start_at, end_at, created_at)
                        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`).bind(v.week_no, v.house_id, v.name, v.emoji, v.hp, v.reward, v.skin, v.start_at, v.end_at, now())
          : db.prepare(`update bosses set week_no = ?2, house_id = ?3, name = ?4, emoji = ?5, hp = ?6, reward = ?7, skin = ?8, start_at = ?9, end_at = ?10
                        where id = ?1`).bind(v.id, v.week_no, v.house_id, v.name, v.emoji, v.hp, v.reward, v.skin, v.start_at, v.end_at);
        const r = await db.batch([sql, bumpStmt(db)]);
        if (v.id != null && r[0].meta.changes === 0) throw new HttpError(404, "ไม่พบบอสนี้");
        return { ok: true, id: v.id ?? r[0].meta.last_row_id };
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (/constraint/i.test(String(e.message))) throw new HttpError(400, "ข้อมูลบอสไม่ผ่านกติกา: " + e.message);
        throw e;
      }
    },
    async bossDelete(uid, id) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      const r = await db.batch([db.prepare("delete from bosses where id = ?1").bind(id), bumpStmt(db)]);
      if (r[0].meta.changes === 0) throw new HttpError(404, "ไม่พบบอสนี้");
      return { ok: true };
    },
    /* ดาเมจ = ผลรวม crit ของชิ้นที่นับได้ในช่วงบอส จากคนในบ้านนั้น (หรือทั้งรุ่น) · แทน v_boss_progress (077) */
    async bossProgress(week) {
      const r = await db.prepare(`select b.id, b.week_no, b.house_id, b.name, b.emoji, b.hp, b.reward, b.skin, b.start_at, b.end_at,
               coalesce(sum(c.crit), 0) as damage, count(distinct c.profile_id) as fighters,
               coalesce(sum(case when c.crit > 1 then 1 else 0 end), 0) as crits
          from bosses b
          left join (select c.*, p.house_id as p_house, p.role as p_role from ${COUNTED} c join profiles p on p.id = c.profile_id
                      where ${COUNTED_OK}) c
            on ${IN_BOSS} and c.p_role in ('student','coach') and (b.house_id is null or c.p_house = b.house_id)
         where (?1 is null or b.week_no = ?1)
         group by b.id order by b.week_no, b.id`).bind(week ?? null).all();
      return { bosses: r.results.map((x) => ({ ...x, dead: x.damage >= x.hp })) };
    },
    /* ต่อคน: ดาเมจ ชิ้น first blood last hit คริ · แทน v_boss_hits · บอสตายแล้ว killer = ทุกคนที่ลงดาเมจ (v_boss_kills) */
    async bossHits(id) {
      const b = await db.prepare("select id, hp from bosses where id = ?1").bind(id).first();
      if (!b) throw new HttpError(404, "ไม่พบบอสนี้");
      const r = await db.prepare(`with h as (
            select c.profile_id, c.crit, c.created_at, c.id,
                   sum(c.crit) over (order by c.created_at, c.id) as cum,
                   row_number() over (order by c.created_at, c.id) as n
              from bosses b join ${COUNTED} c on ${IN_BOSS}
              join profiles p on p.id = c.profile_id
             where b.id = ?1 and ${COUNTED_OK} and ${BOSS_FIGHTER})
          select h.profile_id, pr.name, sum(h.crit) as hits, count(*) as posts,
                 max(case when h.n = 1 then 1 else 0 end) as first_blood,
                 max(case when h.cum - h.crit < ?2 and h.cum >= ?2 then 1 else 0 end) as last_hit,
                 sum(case when h.crit > 1 then 1 else 0 end) as crits, max(h.crit) as best_crit
            from h join profiles pr on pr.id = h.profile_id
           group by h.profile_id order by hits desc, pr.name`).bind(id, b.hp).all();
      const total = r.results.reduce((a, x) => a + x.hits, 0);
      return { boss_id: id, hp: b.hp, damage: total, dead: total >= b.hp,
               hits: r.results.map((x) => ({ ...x, first_blood: !!x.first_blood, last_hit: !!x.last_hit, killer: total >= b.hp })) };
    },

    /* ================= GUILD WAR ================= */
    async gwSettings(uid, s = {}) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      if (!s || typeof s !== "object") throw new HttpError(400, "ค่าตั้ง GUILD WAR ไม่ถูกต้อง");
      const cur = await db.prepare("select * from guild_war_settings where id = 1").first();
      const v = { ...cur, ...s };
      if (!optInt(v.sub_from) || !optInt(v.sub_to)) throw new HttpError(400, "sub_from / sub_to ต้องเป็นเวลาแบบ epoch ms (จำนวนเต็ม)");
      if (!Number.isInteger(v.max_per) || !Number.isInteger(v.cap)) throw new HttpError(400, "max_per และ cap ต้องเป็นจำนวนเต็ม");
      if (v.platforms && typeof v.platforms !== "string") v.platforms = JSON.stringify(v.platforms);
      let pl; try { pl = JSON.parse(v.platforms); } catch { pl = null; }
      if (!Array.isArray(pl) || !pl.every((x) => typeof x === "string")) throw new HttpError(400, "platforms ต้องเป็นรายการชื่อแพลตฟอร์ม");
      try {
        await db.batch([db.prepare("update guild_war_settings set sub_from = ?1, sub_to = ?2, max_per = ?3, cap = ?4, platforms = ?5 where id = 1")
          .bind(v.sub_from ?? null, v.sub_to ?? null, v.max_per, v.cap, v.platforms), bumpStmt(db)]);
      } catch (e) {
        if (/constraint/i.test(String(e.message))) throw new HttpError(400, "ค่าตั้ง GUILD WAR ไม่ถูกต้อง");
        throw e;
      }
      return { ok: true };
    },
    /* กดส่งประกวด / ถอน (กดซ้ำ = ถอน) · เลือกจากงานของตัวเองที่ส่งในช่วงแข่ง · คนละ ≤ max_per */
    async gwToggle(uid, subId) {
      const me = await needProfile(uid);
      const g = await db.prepare("select * from guild_war_settings where id = 1").first();
      const t = now();
      if (g.sub_from == null || g.sub_to == null || t < g.sub_from) throw new HttpError(403, "GUILD WAR ยังไม่เปิด");
      if (t >= g.sub_to) throw new HttpError(403, "ปิดรอบ GUILD WAR แล้ว");
      if (me.role !== "student" && me.role !== "coach") throw new HttpError(403, "GUILD WAR สำหรับนักเรียน TA และหัวหน้าโค้ช");
      const del = await db.batch([db.prepare("delete from guild_war where sub_id = ?1 and profile_id = ?2").bind(subId, uid)]);
      if (del[0].meta.changes > 0) {
        await bumpStmt(db).run();
        const n = await db.prepare("select count(*) n from guild_war where profile_id = ?1").bind(uid).first();
        return { on: false, n: n.n };
      }
      const s = await db.prepare("select created_at, status, platform from submissions where id = ?1 and profile_id = ?2").bind(subId, uid).first();
      if (!s) throw new HttpError(404, "ไม่พบงานชิ้นนี้ของคุณ");
      if (s.status === "rejected") throw new HttpError(400, "งานชิ้นนี้ไม่ผ่านการตรวจ");
      if (s.created_at < g.sub_from || s.created_at >= g.sub_to) throw new HttpError(400, "งานชิ้นนี้ไม่ได้ส่งในช่วงแข่ง");
      if (!JSON.parse(g.platforms).includes(s.platform)) throw new HttpError(400, `แพลตฟอร์ม ${s.platform} ไม่นับใน GUILD WAR`);
      const r = await db.batch([
        db.prepare(`insert or ignore into guild_war (sub_id, profile_id, created_at)
                    select ?1, ?2, ?3 where (select count(*) from guild_war where profile_id = ?2) < (select max_per from guild_war_settings where id = 1)
                      and exists (select 1 from submissions x where x.id = ?1 and x.profile_id = ?2 and x.status = 'approved')`)
          .bind(subId, uid, t),
        bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) throw new HttpError(409, `ส่งประกวดได้ไม่เกิน ${g.max_per} โพสต์ — ถอนโพสต์เดิมก่อน`);
      const n = await db.prepare("select count(*) n from guild_war where profile_id = ?1").bind(uid).first();
      return { on: true, n: n.n };
    },
    /* เจ้าของกรอกยอดเอง (ถึงเวลาปิด) · ทับยอดโค้ชได้แต่ไม่มี ✔ · จำแต้มที่อ้างไว้ตรวจรอบสุดท้าย */
    async gwScore(uid, subId, likes, comments, shares) {
      await needProfile(uid);
      const g = await db.prepare("select sub_to from guild_war_settings where id = 1").first();
      if (g.sub_to == null || now() >= g.sub_to) throw new HttpError(403, "ปิดรอบแล้ว กรอกยอดไม่ได้");
      for (const n of [likes, comments, shares]) if (!Number.isInteger(n) || n < 0 || n > 1e6) throw new HttpError(400, "ตัวเลขไม่ถูกต้อง");
      const t = now();
      const r = await db.batch([
        db.prepare(`update guild_war set likes = ?3, comments = ?4, shares = ?5, score_at = ?6, verified = 0,
                           claim_pts = ${GW_PTS("?3", "?4", "?5")}, claim_at = ?6
                     where sub_id = ?1 and profile_id = ?2`).bind(subId, uid, likes, comments, shares, t),
        bumpStmt(db)
      ]);
      if (r[0].meta.changes === 0) throw new HttpError(404, "โพสต์นี้ยังไม่ได้ส่งประกวด");
      const cap = (await db.prepare("select cap from guild_war_settings where id = 1").first()).cap;
      return { pts: guildWarPts(likes, comments, shares, cap) };
    },
    /* หัวหน้าโค้ชวางยอดจริง (หลายโพสต์ต่อครั้ง) · final = รอบสุดท้าย: อ้างเกินของจริง > 10% และ > 3 แต้ม → dq */
    async gwSet(uid, rows, final = false) {
      const me = await needProfile(uid);
      if (!isHead(me)) throw new HttpError(403, "เฉพาะหัวหน้าโค้ช");
      if (!Array.isArray(rows)) throw new HttpError(400, "ต้องเป็นรายการ (array)");
      const clamp = (n) => (n == null ? null : Math.max(0, Math.min(1e6, Math.trunc(Number(n)) || 0)));
      const t = now(), before = (await db.prepare("select count(*) n from guild_war where dq = 1").first()).n;
      const stmts = rows.map((x) => {
        const l = clamp(x.likes), c = clamp(x.comments), s = clamp(x.shares), any = l != null || c != null || s != null;
        const dq = x.dq == null ? null : x.dq ? 1 : 0;
        const L = "coalesce(?2, likes)", C = "coalesce(?3, comments)", S = "coalesce(?4, shares)";
        return db.prepare(`update guild_war set
               likes = ${L}, comments = ${C}, shares = ${S},
               verified = case when ?5 then 1 else verified end,
               score_at = case when ?5 then ?7 else score_at end,
               dq = case when ?6 is not null then ?6
                         when ?8 and ?5 and claim_pts is not null
                              and claim_pts > 1.10 * ${GW_PTS(L, C, S)} and claim_pts - ${GW_PTS(L, C, S)} > 3 then 1
                         else dq end
             where sub_id = ?1`).bind(Number(x.sub_id), l, c, s, any ? 1 : 0, dq, t, final ? 1 : 0);
      });
      const res = stmts.length ? await db.batch([...stmts, bumpStmt(db)]) : [];
      const n = res.slice(0, stmts.length).reduce((a, r) => a + r.meta.changes, 0);
      const after = (await db.prepare("select count(*) n from guild_war where dq = 1").first()).n;
      return { n, dq: Math.max(0, after - before) };
    },
    /* สกอร์บอร์ด (เปิดดูได้ไม่ต้องล็อกอิน เหมือน v_guild_war) · หัวหน้าโค้ชลงโชว์ ไม่นับเข้าทีม */
    async gwBoard() {
      const g = await db.prepare("select * from guild_war_settings where id = 1").first();
      const r = await db.prepare(`select g.sub_id, g.profile_id, p.name, p.house_id,
               case when p.role = 'student' then 'student' when p.house_id is null then 'HEAD' else 'TA' end as team,
               s.url, s.platform, s.created_at as posted_at, g.created_at as entered_at,
               g.likes, g.comments, g.shares, g.score_at, g.verified, g.dq,
               case when g.dq = 1 then 0 else ${GW_PTS("g.likes", "g.comments", "g.shares")} end as pts
          from guild_war g join submissions s on s.id = g.sub_id join profiles p on p.id = g.profile_id
         where s.status = 'approved'
         order by pts desc, g.created_at`).all();
      const rows = r.results.map((x) => ({ ...x, verified: !!x.verified, dq: !!x.dq }));
      const sum = (team) => rows.filter((x) => x.team === team).reduce((a, x) => a + x.pts, 0);
      const people = (team) => new Set(rows.filter((x) => x.team === team).map((x) => x.profile_id)).size;
      const taAll = (await db.prepare("select count(*) n from profiles where role = 'coach' and house_id is not null").first()).n;
      return {
        settings: { sub_from: g.sub_from, sub_to: g.sub_to, max_per: g.max_per, cap: g.cap, platforms: JSON.parse(g.platforms) },
        totals: { ta: sum("TA"), st: sum("student"), ta_in: people("TA"), ta_all: taAll, st_in: people("student") },
        entries: rows
      };
    }
  };
}
