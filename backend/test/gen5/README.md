# เทส gen5 progression (085)

ฐานทดสอบ = [PGlite](https://pglite.dev) — Postgres ตัวจริงคอมไพล์เป็น WASM รันในหน่วยความจำของเครื่อง
ไม่ต่อเน็ต ไม่มี URL/คีย์ Supabase ไม่แตะฐานรุ่น 4 · ปิดเทสแล้วข้อมูลหายหมด

```bash
cd backend/test/gen5
npm install      # ครั้งแรกครั้งเดียว (@electric-sql/pglite)
npm test
```

เทสสร้างโครง Supabase ขั้นต่ำเอง (role anon/authenticated, auth.uid(), profiles, is_head_coach/is_ta/my_house, current_week)
แล้วรัน `085_gen5_progression.sql` สองรอบ (เช็กว่ารันซ้ำได้) และเทียบผลกับโหมด DEMO ใน `progression.js`
