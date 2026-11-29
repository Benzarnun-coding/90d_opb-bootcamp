/* ============================================================
   CREATOR BOOTCAMP — ตั้งค่าโปรเจกต์
   แก้ไฟล์นี้ไฟล์เดียว ไม่ต้องแตะไฟล์อื่น
   ขั้นตอนทั้งหมดอยู่ใน SETUP.md
   ============================================================ */
window.CFG = {

  /* ---- 1. เชื่อม Supabase ----------------------------------
     เอามาจาก Supabase Dashboard > Project Settings > Data API
     ถ้าเว้นว่างไว้ เว็บจะรันเป็นโหมด DEMO (ข้อมูลปลอมในเครื่อง)
     ใช้โชว์ได้ แต่ไม่ได้แชร์กันจริง                              */
  SUPABASE_URL: "https://vbbaefceiswuidylwzmp.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_8di4nOxPz_176zIy9s44Dg_spESMEqa",

  /* เปิดปุ่ม "เข้าด้วย Google" (ต้องตั้งค่า Google provider ใน Supabase ก่อน)
     แนะนำให้เปิด ถ้ารุ่นมีคนเยอะ เพราะไม่ต้องพึ่งอีเมลซึ่งมีลิมิตการส่ง       */
  GOOGLE_AUTH: false,

  /* ---- 2. ชื่อ bootcamp ที่โชว์บนหัวเว็บ -------------------- */
  TITLE: "90 DAY ONE PERSON BUSINESS BOOTCAMP",
  /* แฮชแท็กท้ายข้อความแชร์ + บนการ์ด และเครดิตลายน้ำมุมจอ/มุมการ์ด */
  HASHTAG: "#90DayOnePersonBusinessBootcamp",
  CREDIT:  "By Benz Arnun",
  VAPID_PUBLIC: "BOGYxcFIBTjbaF1rkgO02ZQsZ7XlRCtpE7q-gREPkDcVJso52wuyyGRwOrrtclvZvWS_nUQ6eSnqthoXJxrkapA",   // กุญแจสาธารณะสำหรับ Web Push (ว่าง = ซ่อนปุ่มเตือน)

  /* ---- 3. โครงสร้างรุ่น -------------------------------------
     ต้องตรงกับค่าในตาราง cohort ใน schema.sql
     ถ้าจะเปลี่ยน ให้แก้ทั้งสองที่                                */
  SPRINT_DAYS: 14,      // 1 สปรินต์ = กี่วัน
  CUTOFF_HOUR: 4,       // ตัดรอบวันตอนกี่โมง (เวลาไทย) — 4 = ตี 4
  WEEK_CUTOFF_DOW: 3,   // ตัดรับงานประจำสัปดาห์: วันในสัปดาห์ (0 อาทิตย์ … 3 พุธ)
  WEEK_CUTOFF_TIME: "20:30",   // เวลาไทย (ค่าจริงอยู่ที่ cohort.week_cut_time ในฐานข้อมูล — อันนี้ใช้เฉพาะตอนต่อเซิร์ฟเวอร์ไม่ได้)
  WEEK_CUTOFF_LABEL: "ตัดรับงานสัปดาห์นี้",

  /* ---- 4. หัวข้อแต่ละสปรินต์ --------------------------------
     แก้ชื่อกับโจทย์ให้ตรงหลักสูตรจริงของคุณได้เลย
     จำนวนสปรินต์ = ความยาวของ array นี้                         */
  SPRINTS: [
    { n:"FOUNDATION", th:"วางรากฐาน หาแนวของตัวเองให้ชัด",        e:"🧱" },
    { n:"ATTENTION",  th:"ดึงสายตาคนให้หยุดดูให้ได้",            e:"👁️" },
    { n:"FUNNEL",     th:"พาคนดูจากคอนเทนต์ไปสู่การติดตาม",      e:"🌀" },
    { n:"OFFER",      th:"สร้างข้อเสนอที่คนอยากจ่าย",             e:"🎁" },
    { n:"SYSTEM",     th:"วางระบบให้ทำซ้ำได้ทุกวัน",              e:"⚙️" },
    { n:"SCALE",      th:"ขยายให้ไปถึงคนมากขึ้น",                  e:"🚀" }
  ],

  /* ---- 5. เป้ารวมทั้งรุ่น ------------------------------------
     เส้นชัยของสนามแข่ง = ปล่อยคอนเทนต์ให้ครบกี่ชิ้นใน 12 สัปดาห์
     ส่งเกินได้ ไม่มีเพดาน คนที่ถึงก่อนจะขึ้นสถานะ FINISHED       */
  /* ความยาวรุ่นทั้งหมด (วัน) — 6 สปรินต์ x 14 วัน = 84 วันมีโครงสร้าง
     แล้วต่อเวลาอีก 6 วันให้ครบ 90 ตามชื่อคลาส ช่วงต่อเวลาส่งงานได้แต่ไม่มีเป้ารายสัปดาห์
     ต้องตรงกับ cohort.total_days ในฐานข้อมูล                                        */
  COHORT_DAYS: 90,


  GOAL_TOTAL: 90,

  /* ---- 6. คำสัญญารายสัปดาห์ ----------------------------------
     ทุกต้นสัปดาห์นักเรียนเลือกเองว่าสัปดาห์นี้จะปล่อยกี่ชิ้น
     unlockWeek = เปิดให้เลือกตั้งแต่สัปดาห์ที่เท่าไหร่
     style      = หน้าตาตัวละครในสัปดาห์นั้น (normal / boost / red / flame / green = ไฟเขียวเล็ก ๆ ทำไว้แล้วแต่ยังไม่เปิดใช้ — เปลี่ยน style ของเป้า 4 เป็น "green" เพื่อเปิด)
     ถ้าแก้ตรงนี้ ต้องแก้ตาราง pledge_options ในฐานข้อมูลให้ตรงกันด้วย   */
  /* true  = ซ่อนตัวเลือกที่ยังไม่ปลดล็อกไปเลย นักเรียนจะไม่รู้ว่ามีอะไรรออยู่ (เซอร์ไพรส์)
     false = โชว์ไว้แต่กดไม่ได้ พร้อมป้ายบอกว่าปลดล็อกสัปดาห์ไหน                      */
  HIDE_LOCKED_PLEDGES: true,

  /* รับเป้าตั้งแต่กี่ชิ้นขึ้นไปถือว่า "หนัก" — ทำไม่ถึงแล้วสัปดาห์ถัดไปกลายเป็นร่างกระโหลก
     และเลือกได้แค่ต่ำกว่าเลขนี้ ต้องตรงกับ cohort.heavy_target ในฐานข้อมูล */
  HEAVY_TARGET: 10,

  PLEDGES: [
    { target: 4,  key:"compromise",  name:"COMPROMISE",
      th:"สัปดาห์นี้งานยุ่ง เอาแค่ไม่หลุด",   unlockWeek:1, style:"normal" },
    { target: 7,  key:"recommended", name:"RECOMMENDED",
      th:"วันละชิ้น จังหวะที่โตได้จริง",       unlockWeek:1, style:"boost" },
    { target:10,  key:"laser",       name:"LASER FOCUS",
      th:"เร่งเครื่องสัปดาห์นี้",              unlockWeek:1, style:"red" },
    { target:14,  key:"promax",      name:"LASER FOCUS PRO MAX",
      th:"วันละสองชิ้น ไม่ใช่เล่น ๆ",          unlockWeek:7, style:"flame" }
  ],

  /* นับได้สูงสุดกี่ชิ้นต่อวัน กันคนดัมป์ 14 คลิปรวดเดียววันอาทิตย์ */
  MAX_PER_DAY: 4,

  /* ---- 7. แพลตฟอร์มที่ให้ส่งได้ ------------------------------ */
  PLATFORMS: ["TikTok","YouTube","Instagram","Threads","Facebook","X","Blog"],

  /* ---- 7a. รุ่น 5: การ์ดบทเรียน + เลื่อนขั้นตัวละคร (Worker + D1 ใน cf/) ----
     false = ปิด หน้าเว็บเหมือนรุ่น 4 ทุกอย่าง (ทดลองได้ด้วย ?gen5 ต่อท้ายลิงก์)
     GEN5_API = ว่างไว้ (โดเมนเดียวกับหน้าเว็บ /api/...) · Worker ยังไม่รองรับ CORS ข้ามโดเมน
                (cookie login ของ Better Auth ต้องอยู่โดเมนเดียวกัน) → ตอนขึ้นจริงให้ผูก Worker กับ /api/* ของโดเมนหน้าเว็บ */
  GEN5_ENABLED: false,
  GEN5_API: "",

  /* ---- 7b. เพลงประกอบ (ไฟล์ bgm.mp3 ที่รากเว็บ · เปิด/ปิดได้จากปุ่มลำโพงบน HUD) ---- */
  BGM_URL:    "bgm.mp3",                       // เพลงปกติ เล่นวนทั้งวัน
  BGM_TITLE:  "Chillhop Jazz Sunny Cafe · alex-morgan",
  BGM_BATTLE_URL:   "bgm-battle.mp3",          // เพลงดวล: เล่นให้คนที่กำลังดวลอยู่
  BGM_BATTLE_TITLE: "Friendly Town · Cyberwave-Orchestra",
  BGM_BOSS_URL:     "bgm-boss.mp3",            // เพลงบอส: ทุกคนได้ยิน เมื่อบอสสัปดาห์นี้เหลือเลือดต่ำกว่า BGM_BOSS_HP (ยังไม่มีไฟล์ = ใช้เพลงดวลแทน)
  BGM_BOSS_TITLE:   "RPG Battle · NickPanek",
  BGM_BOSS_HP: 200,
  /* เพลย์ลิสต์เพลงชิลเพิ่มเติม (นอกเหนือจาก bgm.mp3) — เล่นสุ่มลำดับ จบเพลงแล้วต่อเพลงถัดไปเอง
     รูปแบบ: { url:"ลิงก์หรือชื่อไฟล์", title:"ชื่อเพลง", credit:"ลิขสิทธิ์/ที่มา", gain:1 }  · ไฟล์ไหนเปิดไม่ได้จะถูกข้ามอัตโนมัติ */
  BGM_PLAYLIST: [
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/lofi-jazz-hip-hop.mp3", title:"Lofi Jazz Hip-Hop", credit:"BerryDeep · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/easy-days.mp3", title:"Easy Days", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/jazz-aesthetic.mp3", title:"Jazz Aesthetic", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/cozy-routine.mp3", title:"Cozy Routine", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/city-breeze.mp3", title:"City Breeze", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/warm-moments.mp3", title:"Warm Moments", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/cappuccino-blues.mp3", title:"Cappuccino Blues", credit:"Lafrey_Music · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/hypnotized.mp3", title:"Lofi Jazzhop Chillhop (Hypnotized)", credit:"Back_Drop · Pixabay" },
    { url:"https://cdn.jsdelivr.net/gh/Benzarnun-coding/90d_opb-bootcamp@cafb4a1b69bf9094c8804b0aff7a41fad1e0756d/music/cozy-cafe-moments.mp3", title:"Cozy Cafe Moments", credit:"DesiFreeMusic · Pixabay" },
  ],
  /* 🎁 Wrapped (สรุป 90 วัน): ปิดไว้ · นักเรียนจะเห็นแบนเนอร์ก็ต่อเมื่อตั้งเป็น true (ต้อง deploy) และหัวหน้าโค้ชเปิดสวิตช์ในหน้า admin ด้วย */
  WRAPPED_ENABLED: true,   // 16 พ.ย.: เปิดฝั่งเว็บไว้ (Benz ตกลง) · นักเรียนยังไม่เห็นจนกว่าหัวหน้าโค้ชกด "เปิดให้นักเรียนดู" ในหน้า admin + คำนวณสถิติแล้ว
  /* เพลงตอนดู Wrapped (ซึ้ง ๆ เล่นวน เบาลงตอนปิด) · ใส่ชื่อไฟล์ mp3 ที่รากเว็บ เช่น "wrapped-bgm.mp3" แล้วเพิ่มไฟล์ใน zip · ว่างไว้ = ไม่มีเพลง */
  WRAPPED_BGM_URL: "music/wrapped-nostalgic.mp3",
  WRAPPED_BGM_TITLE: "Nostalgic · NastelBom (Pixabay Content License)",
  WRAPPED_BGM_VOLUME: 0.18,                     // เบามาก ฟังเป็นฉากหลัง · สไลด์จดหมาย/สรุปดังขึ้นอีกเล็กน้อย (x1.5)
  BGM_VOLUME: 0.2,                              // ความดังเริ่มต้น (0–1) เบา ๆ ไม่หนวกหู · เพลงดวล/บอสถูกลดลงอีก 40% ให้เท่ากับเพลงชิล
  BGM_CREDIT: "Pixabay Content License",

  /* ---- 8. โหมดแสดงผลเริ่มต้น --------------------------------
     "near" = เห็นเฉพาะคนที่อันดับใกล้ตัว (แนะนำ — คนท้ายแถวไม่ถูกประจาน)
     "all"  = เห็นทั้งรุ่นตั้งแต่แรก                               */
  DEFAULT_SCOPE: "near",
  NEAR_RANGE: 3
};
