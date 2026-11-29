-- ============================================================
-- 0001 · ตารางของ Better Auth (login ด้วย OTP ทางอีเมล)
-- โมดูล login แยกจากเกม: ตารางเกมไม่ FK มาที่นี่ ผูกกันแค่ profiles.id = user.id
-- สร้างจาก better-auth 1.7.29 getMigrations() (sqlite) + rateLimit แบบเก็บในฐาน
-- ============================================================
create table if not exists "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
create table if not exists "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
create table if not exists "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
create table if not exists "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
create table if not exists "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
create index if not exists "session_userId_idx" on "session" ("userId");
create index if not exists "account_userId_idx" on "account" ("userId");
create index if not exists "verification_identifier_idx" on "verification" ("identifier");

-- กล่องจดหมายทดสอบ: MAIL_MODE=outbox เท่านั้น (ไม่มี HTTP endpoint อ่านตารางนี้)
create table if not exists dev_outbox (
  id         integer primary key autoincrement,
  to_email   text not null,
  kind       text not null,
  otp        text not null,
  created_at integer not null
);
