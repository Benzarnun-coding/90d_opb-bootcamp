# OPB รุ่น 5 · Cloudflare Worker + D1

รุ่น 4 อยู่บน Supabase ต่อจนถึง 31 ธ.ค. · รุ่น 5 ย้ายมาที่นี่ทั้งหมด (Pages + Worker + D1)
**ตอนนี้ทดสอบ local เท่านั้น** — `wrangler.toml` ใช้ database_id ปลอม ยังไม่มีฐาน D1 จริง ห้าม deploy / `d1 create` / `--remote` จนกว่าเบ๊นสั่ง

```bash
cd cf
npm install
npm test        # bundle ด้วย wrangler --dry-run (ไม่อัปโหลด) แล้วรันเทสบน Miniflare + D1 ในหน่วยความจำ
```

## โครง

| ไฟล์ | หน้าที่ |
|---|---|
| `src/index.js` | router · `/api/version` · `/api/leaderboard` · `/api/profile` · `scheduled()` (Cron) |
| `src/auth.js` | **โมดูล login แยกจากเกม** — Better Auth + emailOTP บน D1 (OTP 6 หลัก, hash, 10 นาที, ผิดได้ 5 ครั้ง, ขอได้ 3 ครั้ง/นาที) |
| `src/mailer.js` | ผู้ส่ง OTP · `MAIL_MODE=outbox` = เก็บลงตาราง `dev_outbox` ไม่ส่งจริง ใช้ได้เฉพาะ localhost · ทางส่งจริงยังไม่เปิด |
| `src/gen5.js` | กติกาเลื่อนขั้น gen5 ทั้งหมด |
| `migrations/0001_auth.sql` | ตาราง Better Auth + `dev_outbox` |
| `migrations/0002_core.sql` | ตารางหลักของเกม: รุ่น บ้าน โปรไฟล์ งานที่ส่ง เป้า เชียร์ (ดวล/บอส/guild war พอร์ตรอบถัดไป) |
| `migrations/0003_gen5.sql` | บทเรียน ความคืบหน้า การบ้าน ledger XP ขั้น ค่าตั้ง |
| `migrations/0004_leaderboard.sql` | `leaderboard_cache` (แทน mv_leaderboard) · `change_seq` (แทน realtime) |
| `../progression.js` | ตารางขั้น + โหมด DEMO ฝั่งหน้าเว็บ (กติกาเดียวกัน เทสเทียบผลให้) |

## กติกา gen5

- เปิดบท / กดลิงก์คอนเทนต์ = **0 XP**
- จบบท = เปิดมาแล้ว ≥ `min_seconds` (ขั้นต่ำ 60) + บทปลดล็อกตามสัปดาห์ของ**รุ่น 5** (`gen5_settings.start_date` ว่าง = ล็อกทุกบท)
- ผ่านบท `lesson_clear` (+`xp_clear`) = จบบท + การบ้านที่นับได้ + ไม่ถูกตีกลับ
  - `gen5_settings.hw_counts_when = 'submitted'` (ค่าเริ่มต้น, DIABLO 01:41) ส่งแล้วนับเลย · `'approved'` รอโค้ชอนุมัติ · สลับแล้วกระทบยอดทั้งรุ่นทันที
- โบนัส `homework_approved` (+`xp_approved`) = โค้ชอนุมัติ **และ** ผ่านบทแล้ว
- บทไม่มีการบ้าน = 0 XP (constraint)
- ตีกลับ → XP บทนั้นถูกถอน · ส่งใหม่ → แถวเดิมกลับมา (xp เดิม)

**กันนับซ้ำ / race**: ทุกการเขียนตามด้วยการกระทบยอด 3 คำสั่ง (ถอนที่ไม่จริง → ให้ผ่านบท → ให้โบนัส) ที่เช็กเงื่อนไขกับเขียนในคำสั่งเดียว
และอยู่ใน `db.batch()` เดียวกับการเขียนต้นเหตุ (D1 batch = transaction) · ledger unique (profile, lesson, kind) = 1 แถวต่อคนต่อบทต่อชนิด

## แทนของเดิมบน Supabase

| Supabase (รุ่น 4) | D1 (รุ่น 5) |
|---|---|
| RLS + RPC security definer | Worker เป็นทางเดียวเข้า D1 · เช็กสิทธิ์ใน `gen5.js` (หัวหน้าโค้ช = coach ไม่มีบ้าน · TA = coach มีบ้าน) |
| `mv_leaderboard` + `lb_refresh` (080) | `leaderboard_cache` เขียนใหม่ใน batch เดียวกับทุกการเขียน + Cron ทุกนาทีเป็นตัวสำรอง |
| realtime channel | `GET /api/version` (แคช 2 วิ) หน้าเว็บ poll เลขเปลี่ยนค่อยโหลดใหม่ · ไม่ใช้ Durable Objects |
| pg_cron / keepalive (038) | Workers Cron Triggers · ไม่ต้อง keepalive |
| Supabase Auth (รหัส) | Better Auth emailOTP ไม่มีรหัสผ่าน |

## ด่านหน้า login (justice รอบ 2)

- ขอ OTP: จำกัด 3 ครั้ง/นาที/IP โดยใช้ `cf-connecting-ip` (Cloudflare ใส่ให้ ปลอมไม่ได้ · ไม่เชื่อ `x-forwarded-for`) + 3 ครั้ง/10 นาที/อีเมล (`auth_otp_sends`)
- รายชื่อที่เข้าได้ `auth_allowlist` (0005): อีเมลนอกรายชื่อได้ 200 เหมือนกันแต่ไม่มี OTP และสร้างบัญชีไม่ได้ · ปิดด้วย `AUTH_ALLOWLIST=off`
- outbox ต้อง localhost ทั้ง `BETTER_AUTH_URL` และ host ของคำขอจริง · `MAIL_MODE=outbox` อยู่ใน `[env.dev]` เท่านั้น (`npx wrangler dev --env dev`)
- โค้ชตรวจการบ้านต้องส่ง `submitted_at` ของฉบับที่เปิดดู · นักเรียนแก้หลังจากนั้น = 409 ต้องโหลดใหม่
- ทุกการเขียนของเกมต้องเป็น JSON และ Origin (ถ้ามี) ต้องอยู่ใน `TRUSTED_ORIGINS` / `BETTER_AUTH_URL`
- วันเริ่มรุ่นต้องเป็นวันที่มีจริง · ค่าเพี้ยน = ล็อกทุกบท · บทที่ยังล็อกไม่ส่ง `content_url`

ที่รู้แล้วและยอมรับไว้ (ย้อนกลับได้): บทไม่มีการบ้านนับใน `lessons_cleared` แต่ 0 XP · แก้ XP บทหลังมีคนได้ไปแล้ว คนเก่าได้ค่าเดิม · TA สองคนบ้านเดียวกันตรวจให้กันได้
- เส้น `/api/auth/*` เปิดแค่ 4 เส้น (ขอ OTP · เข้าด้วย OTP · get-session · sign-out) ที่เหลือ 404 · โควตาต่ออีเมลนับเฉพาะครั้งที่ส่งจริง (justice รอบ 3)

## ก่อนขึ้นจริง (ต้องให้เบ๊นสั่ง)
1. สร้าง D1 จริง แล้วใส่ database_id · รัน migrations
2. ตั้ง vars `BETTER_AUTH_URL` + `TRUSTED_ORIGINS` เป็นโดเมนรุ่น 5 (ไม่ตั้ง = ทุกการเขียนจากเบราว์เซอร์ได้ 403) · ตั้ง secret `BETTER_AUTH_SECRET`
3. เลือกผู้ส่งอีเมลจริง (ตอนนี้ยังไม่มี) · ใส่รายชื่อนักเรียนลง `auth_allowlist`
