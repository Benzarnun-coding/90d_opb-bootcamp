/* ============================================================
   GEN5 CLIENT — หน้าเกมคุยกับบทเรียน/การบ้าน gen5
   โหมด demo : ใช้ Gen5.createDemoStore (progression.js) เก็บใน localStorage ไม่ต่อเน็ต
   โหมด live : เรียก Worker รุ่น 5 (cf/src/index.js) ที่ /api/gen5/* · cookie session ของ Better Auth
   สองโหมดมีเมธอดชื่อเดียวกันเสมอ (กติกาเดียวกับ DemoDB / LiveDB ใน app.js):
     lessons() → {week, hw_counts_when, lessons:[…]}   me() → {xp, stage, stage_title, next_stage_xp, lessons_cleared}
     open(id)  complete(id)  homework(id, url, text)
   โหมด live มีเพิ่ม (เข้าสู่ระบบรุ่น 5): loginOptions()  googleStart(callbackURL, errorCallbackURL)  otpSend(email)  otpVerify(email, otp)
     ตัวละครรุ่น 5 (live): profile() → {profile|null}  createProfile({name, color, avatar})
   และ cardHTML(data, me) = HTML ของการ์ด · loginHTML(state) = การ์ดเข้าสู่ระบบ (Google เป็นปุ่มหลัก · OTP ทางสำรอง)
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
        const err = new Error((data && (data.error || data.message)) || ("โหลดไม่ได้ (" + res.status + ")")); err.status = res.ok ? 502 : res.status;
        err.code = data && data.code; throw err;
      }
      return data;
    }
    return {
      mode: "live",
      lessons: () => call("GET", "/api/gen5/lessons"),
      me: () => call("GET", "/api/gen5/me"),
      open: (id) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/open`, {}),
      complete: (id) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/complete`, {}),
      homework: (id, url, text) => call("POST", `/api/gen5/lessons/${encodeURIComponent(id)}/homework`, { url: url || null, text: text || null }),
      loginOptions: () => call("GET", "/api/login-options"),
      /* ตัวละครรุ่น 5: { profile } (null = ยังไม่สร้าง) · สร้างครั้งเดียว { name, color, avatar } */
      profile: () => call("GET", "/api/profile"),
      createProfile: (p) => call("POST", "/api/profile", { name: p && p.name, color: p && p.color, avatar: p && p.avatar }),
      /* คืน URL หน้า Google · รับเฉพาะ https://accounts.google.com/ (กันถูกพาไปที่อื่น) */
      async googleStart(callbackURL, errorCallbackURL) {
        const r = await call("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL, errorCallbackURL });
        if (!r || typeof r.url !== "string" || !/^https:\/\/accounts\.google\.com\//.test(r.url)) { const e = new Error("เปิดหน้า Google ไม่ได้"); e.status = 502; throw e; }
        return r.url;
      },
      otpSend: (email) => call("POST", "/api/auth/email-otp/send-verification-otp", { email: String(email || "").trim(), type: "sign-in" }),
      otpVerify: (email, otp) => call("POST", "/api/auth/sign-in/email-otp", { email: String(email || "").trim(), otp: String(otp || "").replace(/\s+/g, "") })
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

  /* heroHTML = ตัวละครของผู้เล่น (หน้าเกมวาด sprite แล้วส่งมา · escape ชื่อมาแล้ว) */
  function cardHTML(data, me, heroHTML) {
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
      <div class="body g5Body">${heroHTML || ""}
        <div class="g5Stage"><span class="lvTag">ขั้น ${info.stage}</span><span class="lvTitle">${esc(info.title)}</span>
          <span class="lvBar"><i style="width:${info.pct}%"></i></span><span class="lvXp">${info.xp} XP · ${esc(next)} · ผ่าน ${me ? me.lessons_cleared : 0} บท</span></div>
        ${rows || '<p class="dimTxt">ยังไม่มีบทเรียน</p>'}
        <div class="g5Form" hidden><input id="g5Url" type="url" maxlength="500" placeholder="ลิงก์การบ้าน (https://…)"><textarea id="g5Text" maxlength="4000" rows="3" placeholder="หรือพิมพ์คำตอบ"></textarea>
          <div><button class="btn xs gold" data-g5="hwSend">ส่งการบ้าน</button> <button class="btn xs" data-g5="hwCancel">ยกเลิก</button></div></div>
      </div>`;
  }

  /* ---------- การ์ดเข้าสู่ระบบรุ่น 5 ----------
     state = { google: true|false|null(ยังไม่รู้), step: "choose"|"email"|"code", email, msg, busy }
     ปุ่มหลัก = Google (ไม่ใช้อีเมล → ไม่กินโควตาผู้ส่ง) · OTP = ลิงก์รองข้างล่าง · ไม่เปิด Google = เข้าขั้นอีเมลเลย */
  const LOGIN_ERRORS = {
    NOT_ON_ALLOWLIST: "บัญชีนี้ไม่อยู่ในรายชื่อนักเรียนรุ่น 5 ใช้อีเมลเดียวกับที่สมัครเรียน หรือแจ้งโค้ช",
    unable_to_create_user: "บัญชีนี้ไม่อยู่ในรายชื่อนักเรียนรุ่น 5 ใช้อีเมลเดียวกับที่สมัครเรียน หรือแจ้งโค้ช",
    unable_to_get_user_info: "Google ไม่ได้ยืนยันอีเมลของบัญชีนี้ ลองบัญชีอื่น หรือรับรหัสทางอีเมลแทน",
    access_denied: "ยกเลิกการเข้าด้วย Google แล้ว",
    state_mismatch: "หน้าเข้าสู่ระบบหมดอายุ ลองกดใหม่อีกครั้ง",
    please_restart_the_process: "หน้าเข้าสู่ระบบหมดอายุ ลองกดใหม่อีกครั้ง"
  };
  const loginErrorText = (code) => LOGIN_ERRORS[code] || "เข้าด้วย Google ไม่สำเร็จ ลองใหม่ หรือรับรหัสทางอีเมลแทน";

  function loginHTML(st) {
    st = st || {};
    const step = st.google === false && (!st.step || st.step === "choose") ? "email" : (st.step || "choose");
    const dis = st.busy ? " disabled" : "";
    const msg = st.msg ? `<p class="g5Msg" role="status">${esc(st.msg)}</p>` : "";
    let body;
    if (step === "choose") {
      body = st.google == null ? '<p class="dimTxt">กำลังโหลด…</p>'
        : `<button class="btn gold g5Google" data-g5="google"${dis}><span class="g5G" aria-hidden="true">G</span> เข้าสู่ระบบด้วย Google</button>
           <small class="dimTxt">ใช้บัญชี Google ของอีเมลที่สมัครเรียน · กดครั้งเดียว อยู่ในระบบได้ 90 วัน</small>
           <button class="g5Link" data-g5="otpShow"${dis}>ไม่มี Google หรือเข้าไม่ได้? รับรหัสทางอีเมลแทน</button>`;
    } else if (step === "email") {
      body = `<label class="g5Lbl" for="g5Email">อีเมลที่สมัครเรียน</label>
           <input id="g5Email" type="email" autocomplete="email" inputmode="email" maxlength="200" value="${esc(st.email || "")}" placeholder="you@example.com">
           <button class="btn gold" data-g5="otpSend"${dis}>ส่งรหัส 6 หลักไปที่อีเมล</button>
           ${st.google ? `<button class="g5Link" data-g5="loginBack"${dis}>← กลับไปเข้าด้วย Google</button>` : ""}`;
    } else {
      body = `<p>ส่งรหัสไปที่ <b>${esc(st.email || "")}</b> แล้ว (ดูในกล่องจดหมาย/สแปม รหัสใช้ได้ 10 นาที · ไม่ได้รับใน 2–3 นาที = อีเมลอาจไม่อยู่ในรายชื่อ แจ้งโค้ช)</p>
           <label class="g5Lbl" for="g5Otp">รหัส 6 หลัก</label>
           <input id="g5Otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${esc(st.otp || "")}" placeholder="123456">
           <button class="btn gold" data-g5="otpVerify"${dis}>เข้าสู่ระบบ</button>
           <button class="g5Link" data-g5="otpShow"${dis}>เปลี่ยนอีเมล / ขอรหัสใหม่</button>`;
    }
    return `<div class="titlebar"><h2>📚 บทเรียนรุ่น 5 · เข้าสู่ระบบ</h2><span>เข้าครั้งเดียว อยู่ได้ 90 วัน</span></div>
      <div class="body g5Body g5Login" data-step="${step}">${msg}${body}</div>`;
  }

  const Gen5Client = { demo, live, cardHTML, loginHTML, loginErrorText, lessonState, esc, DEMO_LESSONS };
  if (typeof module === "object" && module.exports) module.exports = Gen5Client;
  else root.Gen5Client = Gen5Client;
})(typeof window !== "undefined" ? window : globalThis);
