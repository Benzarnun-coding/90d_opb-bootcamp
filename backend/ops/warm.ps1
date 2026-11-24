# =====================================================================
#  OPB Bootcamp - อุ่นฐานข้อมูล Supabase ไม่ให้ "เย็น"
#
#  ทำไมต้องมี: โปรเจกต์ Supabase แผนฟรีจะทิ้งแคชเมื่อไม่มีใครแตะสักพัก
#  พอมีคนเปิดเว็บครั้งแรก view หนัก ๆ ต้องไปอ่านดิสก์ใหม่ทั้งหมด
#  วัดจริง 2026-09-09: v_feed ใช้ 22.7 วินาที ส่วน v_leaderboard หมดเวลาจนคืน error 500
#  แต่พออุ่นแล้ว view เดียวกันเหลือ 88-334 มิลลิวินาที
#  สคริปต์นี้แตะเบา ๆ ทุก 2 นาที คนแรกที่เปิดเว็บจึงไม่ต้องเจอรอบเย็นอีก
#
#  ยิงทีละตัวเรียงกัน ห้ามยิงพร้อมกัน เพราะ connection pool ของแผนฟรีมีจำกัด
#  ยิงพรวดเดียวจะทำให้ทุก query เข้าคิวรอกันเองจนหมดเวลาทั้งชุด (วัดมาแล้ว)
#
#  ใช้แค่ anon key ที่เปิดเผยอยู่แล้วใน config.js ของเว็บ อ่านอย่างเดียว ไม่เขียนอะไรลงฐานข้อมูล
#  นี่เป็นแค่ตัวสำรองที่ทำงานเฉพาะตอนเครื่องเปิดอยู่
#  ตัวจริงคือ pg_cron ใน backend/migrations/038_keepalive.sql ซึ่งทำงานบนเซิร์ฟเวอร์ตลอดเวลา
#  ถ้ารัน 038 แล้ว ลบ task นี้ทิ้งได้เลย:  Unregister-ScheduledTask -TaskName "OPB-WarmSupabase"
# =====================================================================
$ErrorActionPreference = 'SilentlyContinue'

$base = 'https://vbbaefceiswuidylwzmp.supabase.co/rest/v1/'
$key  = 'sb_publishable_8di4nOxPz_176zIy9s44Dg_spESMEqa'
$h    = @{ apikey = $key; Authorization = "Bearer $key" }

# v_leaderboard ต้องขอ select=* เท่านั้น
# ถ้าขอแค่บางคอลัมน์ Postgres จะตัด lateral streak_of() ทิ้งเพราะไม่มีใครใช้ค่านั้น
# แล้วส่วนที่แพงที่สุด ซึ่งเป็นตัวที่ทำให้ช้า จะไม่ถูกอุ่นเลย
$views = @(
  'v_leaderboard?select=*',
  'v_feed?select=*&limit=50',
  'v_house_cup?select=*',
  'v_boss_progress?select=*',
  'v_reach?select=profile_id,total_views,total_likes,best_views,pieces',
  'v_burnout?select=profile_id',
  'v_weak?select=profile_id',
  'v_week_kings?select=*',
  'cohort?select=*&id=eq.1'
)

$lines = @()
foreach ($v in $views) {
  $name = ($v -split '\?')[0]
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $null = Invoke-WebRequest -Uri ($base + $v) -Headers $h -UseBasicParsing -TimeoutSec 60
    $sw.Stop()
    $lines += ('{0,7} ms  {1}' -f $sw.ElapsedMilliseconds, $name)
  } catch {
    $sw.Stop()
    $lines += ('{0,7} ms  FAIL {1}' -f $sw.ElapsedMilliseconds, $name)
  }
}

# เก็บบันทึกไว้ย้อนดูได้ว่าช่วงไหนช้า เก็บเฉพาะรอบล่าสุด ๆ ไม่ให้ไฟล์โตเรื่อย ๆ
$log   = Join-Path $PSScriptRoot 'warm.log'
$entry = "=== " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + " ===`r`n" + ($lines -join "`r`n")
$old   = ''
if (Test-Path $log) { $old = Get-Content $log -Raw }
$all = $entry + "`r`n`r`n" + $old
if ($all.Length -gt 60000) { $all = $all.Substring(0, 60000) }
Set-Content -Path $log -Value $all -Encoding utf8
