/* ============================================================
   GEN5 PROGRESSION — กติกาเลื่อนขั้นตัวละคร (ฝั่งหน้าเว็บ)
   ความจริงอยู่ที่ Worker + D1: cf/src/gen5.js + cf/migrations/0003_gen5.sql
   ไฟล์นี้มีไว้ 2 อย่าง:
     1) แสดงขั้น/แถบ XP จากตัวเลขที่โหลดมา (stageOf, stageInfo)
     2) โหมด DEMO (ไม่ต่อเน็ต) — createDemoStore() ทำกติกาเดียวกับ cf/src/gen5.js
   STAGES ต้องตรงกับตาราง gen5_stages ใน 0003 เสมอ (cf/test เช็กให้)

   กติกา:
     เปิดบท / กดลิงก์คอนเทนต์ = 0 XP
     จบบท = เปิดมาแล้ว >= min_seconds (ขั้นต่ำ 60) และบทปลดล็อกตามสัปดาห์ของรุ่น 5
     ผ่านบท (lesson_clear) = จบบท + การบ้านที่นับได้ + ไม่ถูกตีกลับ
        การบ้านที่นับได้: hw_counts_when = "submitted" (ค่าเริ่มต้น) → ส่งแล้วนับเลย · "approved" → รอโค้ชอนุมัติ
     โบนัสอนุมัติ (homework_approved) = โค้ชอนุมัติ + ผ่านบทแล้ว
     บทไม่มีการบ้าน = 0 XP
     ทุกการเขียน → กระทบยอด: ถอนแถวที่ไม่จริงแล้ว · ให้/คืนแถวที่จริง · 1 คน 1 บท 1 kind = 1 แถว
   ============================================================ */
(function (root) {
  "use strict";

  const STAGES = Object.freeze([
    { stage: 1, min_xp: 0,    title: "เด็กฝึก" },
    { stage: 2, min_xp: 100,  title: "นักเรียน" },
    { stage: 3, min_xp: 300,  title: "นักลงมือ" },
    { stage: 4, min_xp: 600,  title: "นักปล่อย" },
    { stage: 5, min_xp: 1000, title: "ครีเอเตอร์" },
    { stage: 6, min_xp: 1500, title: "มือโปร" },
    { stage: 7, min_xp: 2100, title: "เจ้าสำนัก" },
    { stage: 8, min_xp: 2800, title: "ตำนาน" }
  ].map(Object.freeze));

  function stageOf(xp) {
    const x = Math.max(0, Number(xp) || 0);
    let s = 1;
    for (const st of STAGES) if (st.min_xp <= x) s = st.stage;
    return s;
  }

  /* ข้อมูลสำหรับวาดแถบ: ขั้นปัจจุบัน ชื่อขั้น XP ขั้นถัดไป และ % ในขั้นนี้ */
  function stageInfo(xp) {
    const x = Math.max(0, Number(xp) || 0);
    const s = stageOf(x);
    const cur = STAGES[s - 1], next = STAGES[s] || null;
    const pct = next ? Math.floor(((x - cur.min_xp) / (next.min_xp - cur.min_xp)) * 100) : 100;
    return { xp: x, stage: s, title: cur.title, next_stage_xp: next ? next.min_xp : null, pct };
  }

  /* รวม XP จาก ledger (แถวที่ยังไม่ถูก revoke เท่านั้น) */
  function summarize(events) {
    let xp = 0, cleared = 0;
    for (const e of events || []) {
      if (e.revoked_at) continue;
      xp += e.xp;
      if (e.kind === "lesson_clear") cleared++;
    }
    return Object.assign(stageInfo(xp), { lessons_cleared: cleared });
  }

  const chars = (s) => [...s].length;                     // นับ code point ให้ตรงกับ SQLite length()

  /* ---- โหมด DEMO: กติกาเดียวกับ cf/src/gen5.js ----
     opts.now()         → ms (ให้เทสเลื่อนเวลาได้)
     opts.currentWeek() → สัปดาห์ของรุ่น 5
     lessons            → [{id, week_no, min_seconds, needs_homework, xp_clear, xp_approved, active}]
     state              → ก้อนที่เก็บลง localStorage ได้ */
  function createDemoStore(lessons, opts, state) {
    const now = (opts && opts.now) || (() => Date.now());
    const currentWeek = (opts && opts.currentWeek) || (() => 13);
    const st = state || { progress: {}, homework: {}, events: [], hw_counts_when: "submitted" };
    if (!st.hw_counts_when) st.hw_counts_when = "submitted";
    const key = (uid, lid) => uid + "|" + lid;
    /* บทไม่มีการบ้าน = 0 XP เสมอ (ตรงกับ constraint ใน 0003) */
    const norm = (l) => {
      const x = Object.assign({ min_seconds: 300, needs_homework: true, xp_clear: 100, xp_approved: 20, active: true }, l);
      if (x.needs_homework === false) { x.xp_clear = 0; x.xp_approved = 0; }
      return x;
    };
    const find = (lid) => { const l = (lessons || []).find((x) => x.id === lid); return l ? norm(l) : null; };
    const lesson = (lid) => {
      const l = find(lid);
      if (!l || l.active === false) throw new Error("ไม่พบบทเรียนนี้");
      const w = currentWeek();
      if (l.week_no > w) throw new Error(w === 0 ? "รุ่น 5 ยังไม่เริ่ม" : "บทนี้ยังไม่ปลดล็อก (สัปดาห์ " + l.week_no + ")");
      return l;
    };

    /* เงื่อนไขเดียวกับ CLEAR_OK / HW_APPROVED ใน gen5.js */
    const clearOk = (uid, lid) => {
      const l = find(lid), p = st.progress[key(uid, lid)], h = st.homework[key(uid, lid)];
      if (!l || !p || p.completed_at == null) return false;
      if (h && h.status === "rejected") return false;
      if (!l.needs_homework) return true;
      return !!h && (h.status === "approved" || (h.status === "submitted" && st.hw_counts_when === "submitted"));
    };
    const approved = (uid, lid) => { const h = st.homework[key(uid, lid)]; return !!h && h.status === "approved"; };
    const ev = (uid, lid, kind) => st.events.find((e) => e.profile_id === uid && e.lesson_id === lid && e.kind === kind);
    const grant = (uid, lid, kind, xp) => {
      const e = ev(uid, lid, kind);
      if (!e) { st.events.push({ profile_id: uid, lesson_id: lid, kind, xp, created_at: now(), revoked_at: null }); return true; }
      if (e.revoked_at) { e.revoked_at = null; return true; }
      return false;
    };
    /* กระทบยอด (uid / lid = null คือทั้งหมด) · คืนจำนวน lesson_clear ที่ให้/คืน */
    const reconcile = (uid, lid) => {
      const inScope = (u, l) => (uid == null || u === uid) && (lid == null || l === lid);
      st.events.forEach((e) => {
        if (e.revoked_at || !inScope(e.profile_id, e.lesson_id)) return;
        const ok = clearOk(e.profile_id, e.lesson_id) && (e.kind === "lesson_clear" || approved(e.profile_id, e.lesson_id));
        if (!ok) e.revoked_at = now();
      });
      let n = 0;
      Object.keys(st.progress).forEach((k) => {
        const [u, l] = k.split("|");
        if (!inScope(u, l) || !clearOk(u, l)) return;
        const L = find(l);
        if (grant(u, l, "lesson_clear", L.xp_clear)) n++;
      });
      Object.keys(st.progress).forEach((k) => {
        const [u, l] = k.split("|");
        if (inScope(u, l) && clearOk(u, l) && approved(u, l)) grant(u, l, "homework_approved", find(l).xp_approved);
      });
      return n;
    };
    const hasClear = (uid, lid) => { const e = ev(uid, lid, "lesson_clear"); return !!e && !e.revoked_at; };

    return {
      state: st,
      openLesson(uid, lid) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid), k = key(uid, lid);
        if (!st.progress[k]) st.progress[k] = { opened_at: now(), completed_at: null };
        return { ok: true, opened_at: st.progress[k].opened_at, min_seconds: l.min_seconds, xp: 0 };
      },
      completeLesson(uid, lid) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid), p = st.progress[key(uid, lid)];
        if (!p) throw new Error("ต้องเปิดบทเรียนก่อน");
        if (p.completed_at == null) {
          const wait = l.min_seconds - Math.floor((now() - p.opened_at) / 1000);
          if (wait > 0) return { ok: false, reason: "too_soon", wait_seconds: wait };
          p.completed_at = now();
        }
        const n = reconcile(uid, lid), c = hasClear(uid, lid);
        return { ok: true, cleared_now: n > 0, cleared: c, needs_homework: !c && !!l.needs_homework };
      },
      submitHomework(uid, lid, url, text) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid);
        if (!l.needs_homework) throw new Error("บทนี้ไม่มีการบ้าน");
        const u = String(url || "").trim() || null, t = String(text || "").trim() || null;
        if (!u && !t) throw new Error("ใส่ลิงก์หรือคำตอบการบ้านก่อน");
        if (u && (!/^https?:\/\//i.test(u) || chars(u) > 500)) throw new Error("ลิงก์การบ้านต้องขึ้นต้นด้วย http(s):// และยาวไม่เกิน 500 ตัวอักษร");
        if (t && chars(t) > 4000) throw new Error("คำตอบยาวเกิน 4000 ตัวอักษร");
        const k = key(uid, lid), h = st.homework[k];
        if (h && h.status === "approved") throw new Error("การบ้านบทนี้โค้ชอนุมัติแล้ว แก้ไม่ได้");
        st.homework[k] = { profile_id: uid, lesson_id: lid, answer_url: u, answer_text: t, status: "submitted", submitted_at: now() };
        const n = reconcile(uid, lid), p = st.progress[k];
        return { ok: true, cleared_now: n > 0, cleared: hasClear(uid, lid), lesson_done: !!(p && p.completed_at != null) };
      },
      /* โหมด DEMO ไม่มีระบบสิทธิ์จริง → ผู้เรียกต้องเป็นโค้ชเอง · กันแค่ตรวจของตัวเอง */
      reviewHomework(reviewerId, uid, lid, status) {
        if (status !== "approved" && status !== "rejected") throw new Error("สถานะต้องเป็น approved หรือ rejected");
        const h = st.homework[key(uid, lid)];
        if (!h) throw new Error("ไม่พบการบ้านนี้");
        if (reviewerId === uid) throw new Error("ตรวจการบ้านตัวเองไม่ได้");
        h.status = status; h.reviewed_by = reviewerId; h.reviewed_at = now();
        reconcile(uid, lid);
        return { ok: true, status };
      },
      setHwCountsWhen(mode) {
        if (mode !== "submitted" && mode !== "approved") throw new Error("hw_counts_when ต้องเป็น submitted หรือ approved");
        st.hw_counts_when = mode; reconcile(null, null);
        return { ok: true, hw_counts_when: mode };
      },
      progressOf(uid) { return summarize(st.events.filter((e) => e.profile_id === uid)); }
    };
  }

  const Gen5 = { STAGES, stageOf, stageInfo, summarize, createDemoStore };
  if (typeof module === "object" && module.exports) module.exports = Gen5;
  else root.Gen5 = Gen5;
})(typeof window !== "undefined" ? window : globalThis);
