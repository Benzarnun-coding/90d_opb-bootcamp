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
| `src/auth.js` | **โมดูล login แยกจากเกม** — Better Auth บน D1 · ทางหลัก Login with Google (PKCE) · ทางสำรอง emailOTP (6 หลัก, hash, 10 นาที, ผิดได้ 5 ครั้ง, ขอได้ 3 ครั้ง/นาที) · session 90 วัน |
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
2. vars `BETTER_AUTH_URL` + `TRUSTED_ORIGINS` = `https://90opb.benzarnun.com` (ตั้งใน wrangler.toml แล้ว · โดเมนเกมรุ่น 5 ตามที่เบ๊นสั่ง 1 ธ.ค. 2026 · ผูกโดเมน/DNS ยังไม่ทำ) · ไม่ตรง = ทุกการเขียนจากเบราว์เซอร์ได้ 403 · ตั้ง secret `BETTER_AUTH_SECRET`
3. เลือกผู้ส่งอีเมลจริง (ตอนนี้ยังไม่มี) · ใส่รายชื่อนักเรียนลง `auth_allowlist`
4. Google OAuth client จริง (ดูหัวข้อ Login with Google ข้างล่าง)
5. ลำดับ: ผูกโดเมน 90opb.benzarnun.com ให้ใช้ได้ก่อน แล้วค่อยเอาหน้าเว็บสาขานี้ขึ้น · ห้ามเอา `sw.js` / `install.html` / `index.html` ของสาขานี้ไปขึ้นเว็บรุ่น 4 (opb-bootcamp.netlify.app) เพราะลิงก์ในหน้า install และแจ้งเตือน push ชี้ 90opb แล้ว

## ส่งงาน · ดวล · บอส · GUILD WAR (0006 · src/social.js)

| เส้น | ใคร | กติกา (พอร์ตจากรุ่น 4) |
|---|---|---|
| `POST /api/submissions {url}` | มีตัวละคร | ลิงก์ normalize (020) กันซ้ำทั้งรุ่น · แพลตฟอร์มจากโดเมน · วัน/สัปดาห์ตามเวลาไทยตัดตี 4 · เกิน `max_per_day` ส่งได้แต่ไม่นับ · มีบอสสัปดาห์นั้น → สุ่มคริ ×3/×5/×10 (นักเรียน + TA) จำผลต่อ (คน + ลิงก์) |
| `GET /api/duels` · `POST /api/duels {opponent}` · `/api/duels/:id/accept|decline|close|hat` | อ่าน = ทุกคน | ค้างได้คนละ 1 ดวล · คนถูกท้ารับ/ปฏิเสธ · 7 วันนับจากวันรับ · เลยวันสุดท้ายใครก็ปิดได้ ผู้ชนะ = ชิ้นที่นับได้มากกว่า · ผู้ชนะเลือกหมวกครั้งเดียว · Cron: คำท้าค้าง 7 วันหมดอายุ + ปิดดวลที่ครบ |
| `GET /api/bosses?week=` · `GET /api/bosses/:id/hits` · `POST /api/bosses` · `DELETE /api/bosses/:id` | เขียน = หัวหน้าโค้ช | ดาเมจ = ผลรวมคริของชิ้นที่นับได้ในช่วงบอส (สัปดาห์ หรือ start_at–end_at) ของคนบ้านนั้น/ทั้งรุ่น · first blood · last hit · ล้มแล้วทุกคนที่ลงดาเมจได้ kill |
| `GET /api/guildwar` · `POST /api/guildwar/:sub/toggle|score` · `POST /api/guildwar/set|settings` | อ่าน = ทุกคน · set/settings = หัวหน้าโค้ช | งานของตัวเองที่ส่งในช่วงแข่ง แพลตฟอร์มที่กำหนด คนละ ≤ 3 · แต้ม = ไลก์ + คอมเมนต์×3 + แชร์×5 (เพดาน 1,000) · โค้ชวางยอดจริง = ✔ · รอบสุดท้ายอ้างเกินจริง > 10% และ > 3 แต้ม = 0 · ทีม TA vs นักเรียน (หัวหน้าโค้ชลงโชว์ไม่นับ) |

ไม่พอร์ต: หนังสือรางวัลคริ ×10 (เก็บชื่อ/เบอร์/ที่อยู่) · ข้อความ Discord · Web Push

## หน้าเกม (รากรีโป)
- `gen5-client.js` = ตัวคุยกับ `/api/gen5/*` (โหมดจริง) หรือ `progression.js` (โหมด DEMO) เมธอดชื่อเดียวกัน + `cardHTML()`
- `app.js` `renderGen5()` = การ์ด "บทเรียนรุ่น 5" ในหน้าสนามแข่ง: เริ่มเรียน → เรียนจบแล้ว → ส่งการบ้าน → ป๊อปอัปเลื่อนขั้น
- เปิดด้วย `config.js` `GEN5_ENABLED: true` หรือ `?gen5` · ค่าเริ่มต้นปิด = หน้ารุ่น 4 ไม่เปลี่ยน · `sw.js` ไม่แคช `/api/` (cache v38)

### เพิ่มหลัง justice รอบ 4
- `POST /api/submissions/:id/void` (หัวหน้าโค้ช / TA บ้านเดียวกัน → rejected ไม่นับทุกที่ ถอนจาก guild war) · `DELETE /api/submissions/:id` (เจ้าของลบเอง)
- `OTP_DAILY_CAP` (wrangler.toml `[vars]` = 95): ส่ง OTP รวมทั้งระบบครบใน 24 ชม. = หยุดส่ง (503) ก่อนชนโควตาผู้ส่ง
- สัปดาห์รุ่น 5 = **ตัดทุกวันพุธ 20:30 เวลาไทย** (เบ๊นสั่ง 30 พ.ย. 11:18 · เหมือนรุ่น 4) ที่เดียวใน `src/week.js` ใช้ทั้งปลดล็อกบทเรียน (`gen5Week`) week_no ของงาน และเวลาจบบอส
  - สัปดาห์ 1 = วันเปิด 00:00 ถึงพุธ 20:30 ที่ใกล้ "วันเปิด + 7 วัน" ที่สุด (เปิดวันพุธ = จบพุธหน้า 20:30 ตรงกับรุ่น 4) · ต่อจากนั้นทุกพุธ 20:30 · 20:29 = สัปดาห์เดิม · 20:30 พอดี = สัปดาห์ใหม่
  - เปิดรุ่นวันอื่นที่ไม่ใช่พุธ: สัปดาห์ 1 ยาว 4–11 วัน (จบพุธที่ใกล้ครบ 7 วันที่สุด) — ถ้าอยากได้กติกาอื่นแก้ที่ `firstCutMs`
  - วันเปิด: บทเรียนสัปดาห์ 1 ปลดล็อก 00:00 แต่ส่งงานเปิดตี 4 (ตัดรอบวัน)
  - ตัดรอบ "วัน" (เพดานงานต่อวัน, `cutoff_hour` ตี 4) แยกจากสัปดาห์เหมือนเดิม · เทส `test/week.test.mjs` (ขอบนาที ข้ามวัน ข้ามเดือน/ปี กุมภาอธิกสุรทิน วันเปิดทุกวันในสัปดาห์)
- หน้าเว็บกับ Worker ต้องอยู่โดเมนเดียวกัน (`/api/*`) — Worker ยังไม่รองรับ CORS · cookie login ใช้ข้ามโดเมนไม่ได้
- ยังไม่ได้ใส่ `progression.js` / `gen5-client.js` ใน `_headers` (no-cache) — `_headers` เป็นไฟล์ที่ห้ามแตะในงานนี้ ให้เบ๊นเพิ่มตอนขึ้นจริง
- **justice รอบ 5:** เจ้าของ "ลบ" งาน = soft delete (status rejected) ลิงก์ยังจอง ส่งซ้ำไม่ได้ → ล้างการ void ของโค้ช / ย้ายงานเก่ามาเป็นวันนี้ (ดวล บอส คริ guild war) ไม่ได้ · งานที่ส่งประกวด guild war อยู่ลบไม่ได้ (ถอนด้วยปุ่มประกวดซึ่งปิดตามเวลาศึก) · ยังไม่มีปุ่ม "ยกเลิกการ void" (แก้ที่ฐานโดยหัวหน้าโค้ช)
- **ความเสี่ยงที่รู้ไว้:** คนที่รู้อีเมลในรายชื่อ ~32 อีเมลและมีหลาย IP ยิงขอรหัสจนครบ `OTP_DAILY_CAP` ได้ใน ~10 นาที → ทุกคนล็อกอินใหม่ไม่ได้ ~24 ชม. (คนที่ล็อกอินอยู่แล้วไม่กระทบ · session 90 วัน · ทางหลัก Google ไม่ใช้อีเมลจึงไม่โดน) — เป็นข้อจำกัดของโควตาผู้ส่ง ถ้าเกิดจริงให้ปรับเพดาน/ผู้ส่ง

## Login with Google (ทางหลัก) + OTP (ทางสำรอง) · session 90 วัน
เป้า: วันเปิดตัวนักเรียนเข้าด้วย Google แทบทั้งหมด → ไม่ใช้อีเมล → อยู่ในโควตา Resend ฟรี 100/วัน โดยไม่ต้องจัดคิว · `OTP_DAILY_CAP=95` ยังกันไว้เหมือนเดิม
- หน้าเกม: การ์ด "บทเรียนรุ่น 5 · เข้าสู่ระบบ" ปุ่มใหญ่ **เข้าสู่ระบบด้วย Google** · ลิงก์เล็กข้างล่าง "ไม่มี Google หรือเข้าไม่ได้? รับรหัสทางอีเมลแทน"
- Worker เปิด Google เมื่อมีทั้ง `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` เท่านั้น · ไม่ตั้ง = `/api/login-options` ตอบ `google:false` หน้าเว็บเข้าขั้นอีเมลเลย และเส้น Google = 404
- เส้นที่เพิ่ม: `POST /api/auth/sign-in/social` (รับเฉพาะ provider google · callbackURL/errorCallbackURL ต้องเป็น path ในเว็บเดียวกัน · ไม่รับ idToken ตรง) และ `GET /api/auth/callback/google`
- ด่าน: อีเมล Google ต้อง `email_verified=true` · ต้องอยู่ใน `auth_allowlist` (ตอนสร้างบัญชี และ **ทุกครั้งที่ออก session** ทั้ง Google และ OTP → ถอดชื่อแล้วเข้าใหม่ไม่ได้ทั้งสองทาง) · บัญชี OTP เดิมกับ Google อีเมลเดียวกัน = ตัวละครเดิม
- เทส: `test/google.test.mjs`, `test/login-ui.test.mjs` ใช้ Google ปลอม `test/google-mock.mjs` (token endpoint ตรวจ client secret + PKCE S256 + redirect_uri · id_token เซ็น RS256 ด้วยกุญแจทดสอบ) · Worker ออกเน็ตไม่ได้นอกจาก Google ปลอม
- Chrome E2E: `npm run e2e` (Chrome ตำแหน่งปกติ + โปรไฟล์ชั่วคราว · หรือ `node e2e/login.e2e.mjs <chrome> [โปรไฟล์] [โฟลเดอร์ภาพ]`) ตรวจ 22 ข้อ ไม่ผ่าน = exit 1 · กดด้วยเมาส์/คีย์บอร์ดจริง → หน้าเกมจริงที่ http://localhost:8787/?demo&gen5=live · หน้า Google ปลอมด้วย CDP · ทาง A Google · ทาง B OTP (รหัสจาก dev_outbox) · ทาง C บัญชีนอกรายชื่อ
- `?gen5=live` = การ์ดรุ่น 5 ใช้ Worker จริงแม้หน้ารุ่น 4 เป็นโหมด DEMO (ไว้ทดสอบ)

### สิ่งที่เบ๊นต้องทำเอง (เมื่อจะขึ้นจริง · ฟรี 0 บาท)
1. Google Cloud Console → APIs & Services → **OAuth consent screen**: User type **External** · scopes แค่ `openid`, `email`, `profile` (ไม่ต้องขอ verification) · กด **Publish app** ให้เป็น In production (ไม่งั้นเข้าได้เฉพาะ test users ≤100 คน)
2. **Credentials → Create credentials → OAuth client ID** → Application type **Web application**
   - Authorized redirect URI: `https://90opb.benzarnun.com/api/auth/callback/google` (โดเมนเดียวกับหน้าเกม และตรงกับ `BETTER_AUTH_URL`)
   - Authorized JavaScript origin: `https://90opb.benzarnun.com`
   - ถ้าจะลองบนเครื่องกับ Google จริง: เพิ่ม `http://localhost:8787/api/auth/callback/google`
3. ใส่ค่าเอง (ห้ามส่งค่าในแชต/แท็บ): `GOOGLE_CLIENT_ID` (vars หรือ secret) · `GOOGLE_CLIENT_SECRET` (secret: เบ๊นรัน `npx wrangler secret put GOOGLE_CLIENT_SECRET` เอง)

### justice รอบ 7 (แก้แล้ว)
- ถอดชื่อออกจาก `auth_allowlist` = **session เดิมใช้ไม่ได้ทันที** (getUserId เช็กรายชื่อทุกคำขอ) ไม่ต้องรอ 90 วัน
- error ของ OAuth ที่ไม่มีหน้า error (state ปลอม/หมดอายุ, กด Back มาที่ callback) → กลับหน้าเกม `LOGIN_ERROR_PATH` (ค่าเริ่มต้น `/?gen5&login=fail`) พร้อม `error=` แทนหน้า JSON 404
- จำกัดต่อ IP: เริ่ม Google / callback 300 ครั้ง/นาที (ทั้งห้องใช้ Wi-Fi เดียวกันได้) · กรอก OTP 30 ครั้ง/นาที (ด่านจริงคือผิดได้ 5 ครั้งต่อรหัส)
- body ของ `sign-in/social` รับแค่ provider / callbackURL / errorCallbackURL / newUserCallbackURL (กันขอ scope เพิ่ม) · token ของ Google ในฐานเข้ารหัส (`encryptOAuthTokens`)
- หน้าเว็บ: กด Back จาก Google แล้วปุ่มไม่ค้าง · ล็อกอินอยู่แล้วแต่กลับมาด้วย `?login=fail` = ยังเห็นบทเรียน · ข้อความ 429/503/ไม่อยู่ในรายชื่อ แยกให้ถูกทาง
- ที่ทดสอบในเครื่องไม่ได้ (ต้องมี OAuth client จริง): redirect URI ที่ลงทะเบียน · วิธียืนยัน client ที่ token endpoint จริงรับ · cookie state รอดรอบไป Google บน https · email_verified ของบัญชีที่ไม่ใช่ Gmail · สถานะ consent screen ต้อง Publish

## หน้าสร้างตัวละครรุ่น 5 (`#scG5Create` · src/profile.js)
- ล็อกอินรุ่น 5 แล้ว (Google หรือ OTP) แต่ยังไม่มีแถวใน `profiles` → หน้าเกมพาไปหน้า "สร้างตัวละครรุ่น 5" เอง · มีตัวละครแล้ว = ข้ามไปหน้าเกมเลย
- หน้าเดียว ปุ่มหลักเดียว "▶ สร้างตัวละคร" · ชื่อ (≤10 ตัว) · สีชุด 8 สี · ห้องแต่งตัวเดิมของรุ่น 4 (`openDress("g5")`) · ลิงก์เล็ก "ไว้ทีหลัง" (การ์ดบทเรียนจะมีปุ่มพากลับมา)
- `GET /api/profile` → `{ profile | null }` · `POST /api/profile` (API เดิม ต่อเพิ่ม): รับ `avatar` + ตรวจกับตัวเลือกรุ่น 4 · `handle` ไม่ใส่ = ระบบตั้งจาก user id · สีชุดต้องเป็นสีในเกม · ของที่ต้องปลดล็อก/มงกุฎ/หมวกดวล = 400
- สร้างครั้งเดียว: insert แบบมีเงื่อนไข → กดซ้ำ/สองแท็บ = 409 `ALREADY_CREATED` ตัวละครเดียว · ชื่อชน (ไม่สนตัวพิมพ์) = 409 `NAME_TAKEN` · ชื่อว่าง = 400 `NAME_EMPTY`
- error ของ API มี `code` ให้หน้าเว็บแยกข้อความได้
- การ์ดบทเรียนโชว์ตัวละคร (ตัว + ชื่อ) ด้านบน
- เทส `test/profile.test.mjs` (เทียบตัวเลือกกับ app.js ด้วย ถ้าแก้ห้องแต่งตัวรุ่น 4 แล้วลืมแก้ Worker เทสจะล้ม) · E2E สร้างผ่านหน้าจริงทั้งทาง Google และ OTP + รีโหลด
- ข้อจำกัดตอนนี้: การ์ดรุ่น 5 ยังอยู่ในหน้าเกมรุ่น 4 (ต้องมีผู้เล่นรุ่น 4 ก่อนการ์ดถึงโผล่ · E2E ใช้โหมด DEMO) · ยังไม่มีปุ่มแก้ชื่อ/ชุดของตัวละครรุ่น 5 หลังสร้าง
