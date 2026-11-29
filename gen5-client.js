/* ============================================================
   GEN5 CLIENT — หน้าเกมคุยกับบทเรียน/การบ้าน gen5
   โหมด demo : ใช้ Gen5.createDemoStore (progression.js) เก็บใน localStorage ไม่ต่อเน็ต
   โหมด live : เรียก Worker รุ่น 5 (cf/src/index.js) ที่ /api/gen5/* · cookie session ของ Better Auth
   สองโหมดมีเมธอดชื่อเดียวกันเสมอ (กติกาเดียวกับ DemoDB / LiveDB ใน app.js):
     lessons() → {week, hw_counts_when, lessons:[…]}   me() → {xp, stage, stage_title, next_stage_xp, lessons_cleared}
     open(id)  complete(id)  homework(id, url, text)
   และ cardHTML(data, me) = HTML ของการ์ด (ใช้ทั้งหน้าเว็บและเทส)
   ============================================================ */
(function (root) {
  "use strict";
  const G = root.Gen5 || (typeof require === "function" ? require("./progression.js") : null);

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : null);

  /* บทเรียนตัวอย่างของโหมด DEMO (ไม่ใช่เนื้อหาจริง) */
  const DEMO_LESSONS = [
    { id: "demo-w1-hook",  week_no: 1, ord: 1, title: "Hook 3 วินาทีแรก", min_seconds: 60, content_url: "https://example.com/opb/demo/hook" },
    { id: "demo-w1-intro", week_no: 1, ord: 2, title: "ปฐมนิเทศ", min_seconds: 60, needs_homework: false, content_url: "https://example.com/opb/demo/intro" },
    { id: "demo-w2-offer", week_no: 2, ord: 1, title: "ข้อเสนอที่ขายได้", min_seconds: 60, content_url: "https://example.com/opb/demo/offer" }
  ];

  function demo({ storage, key = "opb.gen5.demo.v1", uid = "me", now, currentWeek = () => 1, lessons = DEMO_LESSONS } = {}) {
    let state = null;
    try { state = JSON.parse((storage && storage.getItem(key)) || "null"); } catch (e) { state = null; }
    const store = G.createDemoStore(lessons, { now, currentWeek }, state || undefined);
    const save = () => { try { storage && storage.setItem(key, JSON.stringify(store.state)); } catch (e) {} };
    const wrap = (fn) => async (...a) => { const r = fn(...a); save(); return r; };
    return {
      mode: "demo",
      async lessons() {
        const w = currentWeek(), st = store.state, ev = st.events;
        return { week: w, hw_counts_when: st.hw_counts_when, lessons: lessons.filter((l) => l.active !== false).map((l) => {
          const k = uid + "|" + l.id, p = st.progress[k], h = st.homework[k], unlocked = l.week_no <= w;
          return { id: l.id, week_no: l.week_no, ord: l.ord || 1, title: l.title, content_url: unlocked ? l.content_url || null : null,
                   min_seconds: l.min_seconds || 300, needs_homework: l.needs_homework !== false,
                   opened_at: p ? p.opened_at : null, completed_at: p ? p.completed_at : null,
                   hw_status: h ? h.status : null, hw_note: null, unlocked,
                   cleared: ev.some((e) => e.profile_id === uid && e.lesson_id === l.id && e.kind === "lesson_clear" && !e.revoked_at) };
        }).sort((a, b) => a.week_no - b.week_no || a.ord - b.ord) };
      },
      async me() { const s = store.progressOf(uid); return { xp: s.xp, stage: s.stage, stage_title: s.title, next_stage_xp: s.next_stage_xp, lessons_cleared: s.lessons_cleared }; },
      open: wrap((id) => store.openLesson(uid, id)),
      complete: wrap((id) => store.completeLesson(uid, id)),
      homework: wrap((id, url, text) => store.submitHomework(uid, id, url, text)),
      _store: store
    };
  }

  function live({ base = "", fetchImpl } = {}) {
    const f = fetchImpl || ((u, o) => root.fetch(u, o));
    async function call(method, path, body) {
      const res = await f(base + path, {
        method, credentials: "include",
        headers: body === undefined ? {} : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      let data = null; try { data = await res.json(); } catch (e) {}
      if (!res.ok || data == null || typeof data !== "object") {          // 200 ที่ไม่ใช่ JSON (เช่นหน้า 404 ของเว็บ) = ล้มเหลว
        const err = new Error((data && data.error) || ("โหลดไม่ได้ (" + res.status + ")")); err.status = res.ok ? 502 : res.status; throw err;
      }
      return data;
    }
    return {
      mode: "live",
      lessons: () => call("GET", "/api/gen5/lessons"),
      me: () => call("GET", "/api/gen5/me"),
      open: (id) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/open`, {}),
      complete: (id) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/complete`, {}),
      homework: (id, url, text) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/homework`, { url: url || null, text: text || null })
    };
  }

  /* ---------- การ์ด "บทเรียนรุ่น 5" ---------- */
  function lessonState(l) {
    if (!l.unlocked) return { k: "lock", t: `🔒 ปลดล็อกสัปดาห์ ${l.week_no}` };
    if (l.cleared) return { k: "clear", t: l.hw_status === "approved" ? "✅ ผ่านบท · โค้ชอนุมัติแล้ว" : "✅ ผ่านบท" };
    if (l.hw_status === "rejected") return { k: "rej", t: "↩️ โค้ชตีกลับการบ้าน ส่งใหม่ได้" };
    if (l.completed_at == null) return { k: l.opened_at ? "learn" : "new", t: l.opened_at ? "📖 กำลังเรียน" : "▶ ยังไม่เริ่ม" };
    if (l.needs_homework && !l.hw_status) return { k: "hw", t: "📝 เรียนจบแล้ว · เหลือส่งการบ้าน" };
    if (l.hw_status === "submitted") return { k: "wait", t: "⏳ ส่งการบ้านแล้ว · รอโค้ชตรวจ" };
    return { k: "learn", t: "📖 กำลังเรียน" };
  }

  function cardHTML(data, me) {
    const info = G.stageInfo(me ? me.xp : 0);
    const ls = (data && data.lessons) || [];
    const rows = ls.map((l) => {
      const st = lessonState(l), id = esc(l.id), url = safeUrl(l.content_url);
      const btns = [];
      if (l.unlocked && !l.cleared) {
        if (url) btns.push(`<button class="btn xs" data-g5="open" data-id="${id}" data-url="${esc(url)}">${l.opened_at ? "เปิดบทเรียน" : "เริ่มเรียน"}</button>`);
        if (l.opened_at && l.completed_at == null) btns.push(`<button class="btn xs gold" data-g5="complete" data-id="${id}">เรียนจบแล้ว</button>`);
        if (l.needs_homework && l.hw_status !== "approved") btns.push(`<button class="btn xs" data-g5="hw" data-id="${id}">${l.hw_status ? "แก้การบ้าน" : "ส่งการบ้าน"}</button>`);
      }
      return `<div class="g5Row g5-${st.k}"><div class="g5T"><b>${esc(l.title)}</b><small>สัปดาห์ ${esc(l.week_no)} · ${esc(st.t)}</small></div><div class="g5B">${btns.join("")}</div></div>`;
    }).join("");
    const next = info.next_stage_xp == null ? "ขั้นสูงสุดแล้ว" : `อีก ${info.next_stage_xp - info.xp} XP ถึงขั้น ${info.stage + 1}`;
    return `<div class="titlebar"><h2>📚 บทเรียนรุ่น 5 · ขั้น ${info.stage} ${esc(info.title)}</h2><span>เรียนจบ + ส่งการบ้าน = เลื่อนขั้น</span></div>
      <div class="body g5Body">
        <div class="g5Stage"><span class="lvTag">ขั้น ${info.stage}</span><span class="lvTitle">${esc(info.title)}</span>
          <span class="lvBar"><i style="width:${info.pct}%"></i></span><span class="lvXp">${info.xp} XP · ${esc(next)} · ผ่าน ${me ? me.lessons_cleared : 0} บท</span></div>
        ${rows || '<p class="dimTxt">ยังไม่มีบทเรียน</p>'}
        <div class="g5Form" hidden><input id="g5Url" type="url" maxlength="500" placeholder="ลิงก์การบ้าน (https://…)"><textarea id="g5Text" maxlength="4000" rows="3" placeholder="หรือพิมพ์คำตอบ"></textarea>
          <div><button class="btn xs gold" data-g5="hwSend">ส่งการบ้าน</button> <button class="btn xs" data-g5="hwCancel">ยกเลิก</button></div></div>
      </div>`;
  }

  const Gen5Client = { demo, live, cardHTML, lessonState, esc, DEMO_LESSONS };
  if (typeof module === "object" && module.exports) module.exports = Gen5Client;
  else root.Gen5Client = Gen5Client;
})(typeof window !== "undefined" ? window : globalThis);
