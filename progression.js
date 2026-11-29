/* ============================================================
   GEN5 PROGRESSION — กติกาเลื่อนขั้นตัวละคร (ฝั่งหน้าเว็บ)
   ความจริงอยู่ที่ฐานข้อมูล: backend/migrations/085_gen5_progression.sql
   ไฟล์นี้มีไว้ 2 อย่าง:
     1) แสดงขั้น/แถบ XP จากแถว gen5_progress ที่โหลดมา (stageOf, stageInfo)
     2) โหมด DEMO (ไม่ต่อเน็ต) — createDemoStore() ทำกติกาเดียวกับ SQL ทุกข้อ
   STAGES ต้องตรงกับตาราง gen5_stages ใน 085 เสมอ (backend/test/gen5 เช็กให้)

   กติกา:
     เปิดบทเรียน/กดลิงก์คอนเทนต์ = 0 XP
     จบบทเรียน = ต้องเปิดมาแล้ว >= min_seconds และบทปลดล็อกแล้ว
     ผ่านบท (lesson_clear) = จบบท + การบ้านที่ยังไม่ถูกตีกลับ → +xp_clear ครั้งเดียว
     โค้ชอนุมัติการบ้าน (homework_approved) → +xp_approved ครั้งเดียว
     โค้ชตีกลับ → XP บทนั้นถูก revoke · ส่งใหม่ → แถวเดิมกลับมานับ (ไม่มีแถวใหม่)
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

  const KINDS = Object.freeze(["lesson_clear", "homework_approved"]);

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

  /* รวม XP จาก ledger (แถวที่ยังไม่ถูก revoke เท่านั้น) — กติกาเดียวกับ view gen5_progress */
  function summarize(events) {
    let xp = 0, cleared = 0;
    for (const e of events || []) {
      if (e.revoked_at) continue;
      xp += e.xp;
      if (e.kind === "lesson_clear") cleared++;
    }
    return Object.assign(stageInfo(xp), { lessons_cleared: cleared });
  }

  /* ---- โหมด DEMO: กติกาเดียวกับ RPC ใน 085 ----
     opts.now()        → ms (ให้เทสเลื่อนเวลาได้)
     opts.currentWeek()→ สัปดาห์ปัจจุบัน
     lessons           → [{id, week_no, min_seconds, needs_homework, xp_clear, xp_approved, active}]
     state             → ก้อนที่เก็บลง localStorage ได้ (progress / homework / events) */
  function createDemoStore(lessons, opts, state) {
    const now = (opts && opts.now) || (() => Date.now());
    const currentWeek = (opts && opts.currentWeek) || (() => 13);
    const st = state || { progress: {}, homework: {}, events: [] };
    const key = (uid, lid) => uid + "|" + lid;
    const lesson = (lid) => {
      const l = (lessons || []).find((x) => x.id === lid && x.active !== false);
      if (!l) throw new Error("ไม่พบบทเรียนนี้");
      if (l.week_no > currentWeek()) throw new Error("บทนี้ยังไม่ปลดล็อก (สัปดาห์ " + l.week_no + ")");
      return Object.assign({ min_seconds: 300, needs_homework: true, xp_clear: 100, xp_approved: 20 }, l);
    };
    const findEv = (uid, lid, kind) => st.events.find((e) => e.profile_id === uid && e.lesson_id === lid && e.kind === kind);
    const grant = (uid, lid, kind, xp) => {        // = insert ... on conflict do update set revoked_at=null where revoked
      const e = findEv(uid, lid, kind);
      if (!e) { st.events.push({ profile_id: uid, lesson_id: lid, kind, xp, created_at: now(), revoked_at: null }); return true; }
      if (e.revoked_at) { e.revoked_at = null; return true; }
      return false;
    };
    const hwOk = (uid, lid) => { const h = st.homework[key(uid, lid)]; return !!h && (h.status === "submitted" || h.status === "approved"); };
    const tryClear = (uid, lid) => {
      const l = (lessons || []).find((x) => x.id === lid); if (!l) return false;
      const L = Object.assign({ needs_homework: true, xp_clear: 100 }, l);
      const p = st.progress[key(uid, lid)];
      if (!p || p.completed_at == null) return false;
      if (L.needs_homework && !hwOk(uid, lid)) return false;
      return grant(uid, lid, "lesson_clear", L.xp_clear);
    };

    return {
      state: st,
      openLesson(uid, lid) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid);
        const k = key(uid, lid);
        if (!st.progress[k]) st.progress[k] = { opened_at: now(), completed_at: null };
        return { ok: true, opened_at: st.progress[k].opened_at, min_seconds: l.min_seconds, xp: 0 };
      },
      completeLesson(uid, lid) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid);
        const p = st.progress[key(uid, lid)];
        if (!p) throw new Error("ต้องเปิดบทเรียนก่อน");
        if (p.completed_at == null) {
          const wait = l.min_seconds - Math.floor((now() - p.opened_at) / 1000);
          if (wait > 0) return { ok: false, reason: "too_soon", wait_seconds: wait };
          p.completed_at = now();
        }
        const cleared = tryClear(uid, lid);
        return { ok: true, cleared_now: cleared, needs_homework: l.needs_homework && !hwOk(uid, lid) };
      },
      submitHomework(uid, lid, url, text) {
        if (!uid) throw new Error("ต้องล็อกอินก่อน");
        const l = lesson(lid);
        if (!l.needs_homework) throw new Error("บทนี้ไม่มีการบ้าน");
        const u = String(url || "").trim() || null, t = String(text || "").trim() || null;
        if (!u && !t) throw new Error("ใส่ลิงก์หรือคำตอบการบ้านก่อน");
        if (u && (!/^https?:\/\//.test(u) || u.length > 500)) throw new Error("ลิงก์การบ้านไม่ถูกต้อง");
        if (t && t.length > 4000) throw new Error("คำตอบยาวเกิน 4000 ตัวอักษร");
        const k = key(uid, lid), h = st.homework[k];
        if (h && h.status === "approved") throw new Error("การบ้านบทนี้โค้ชอนุมัติแล้ว แก้ไม่ได้");
        st.homework[k] = { profile_id: uid, lesson_id: lid, answer_url: u, answer_text: t, status: "submitted", submitted_at: now() };
        const cleared = tryClear(uid, lid);
        const p = st.progress[k];
        return { ok: true, cleared_now: cleared, lesson_done: !!(p && p.completed_at != null) };
      },
      /* โหมด DEMO ไม่มีระบบบ้าน/สิทธิ์จริง → ผู้เรียกต้องเป็นโค้ชเอง · กันแค่ตรวจของตัวเอง */
      reviewHomework(reviewerId, uid, lid, status) {
        if (status !== "approved" && status !== "rejected") throw new Error("สถานะต้องเป็น approved หรือ rejected");
        const k = key(uid, lid), h = st.homework[k];
        if (!h) throw new Error("ไม่พบการบ้านนี้");
        if (reviewerId === uid) throw new Error("ตรวจการบ้านตัวเองไม่ได้");
        h.status = status; h.reviewed_by = reviewerId; h.reviewed_at = now();
        if (status === "rejected") {
          st.events.forEach((e) => { if (e.profile_id === uid && e.lesson_id === lid && !e.revoked_at) e.revoked_at = now(); });
        } else {
          tryClear(uid, lid);
          const l = (lessons || []).find((x) => x.id === lid) || {};
          grant(uid, lid, "homework_approved", l.xp_approved == null ? 20 : l.xp_approved);
        }
        return { ok: true, status };
      },
      progressOf(uid) { return summarize(st.events.filter((e) => e.profile_id === uid)); }
    };
  }

  const Gen5 = { STAGES, KINDS, stageOf, stageInfo, summarize, createDemoStore };
  if (typeof module === "object" && module.exports) module.exports = Gen5;
  else root.Gen5 = Gen5;
})(typeof window !== "undefined" ? window : globalThis);
