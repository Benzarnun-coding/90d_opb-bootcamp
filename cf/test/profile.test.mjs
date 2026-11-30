// สร้างตัวละครรุ่น 5: ตรวจข้อมูล (หน่วย) + API /api/profile บน Worker (Miniflare + D1 ในหน่วยความจำ)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { validateProfileInput, AV_COUNT, DEF_AV, NO_PICK_HATS, LOCKED_AT_START, COLORS } from "../src/profile.js";
import { start } from "./harness.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const code = (fn) => { try { fn(); } catch (e) { return [e.status, e.code]; } return "ok"; };

// ---------- หน่วย: validateProfileInput ----------
test("ชื่อว่าง / มีแต่ช่องว่าง / ไม่ส่งชื่อ = 400 NAME_EMPTY", () => {
  for (const name of ["", "   ", "\t \n", undefined]) assert.deepEqual(code(() => validateProfileInput({ name }, "u1")), [400, "NAME_EMPTY"], JSON.stringify(name));
});

test("ชื่อเกิน 10 ตัว / มี < > ' \" ` / อักขระมองไม่เห็น / ไม่ใช่ข้อความ = 400 BAD_NAME · นับอีโมจิเป็น 1 ตัว", () => {
  for (const name of ["12345678901", "<b>", "a'b", 'a"b', "a`b", "ab​cd", "a‮b", 123, ["x"]])
    assert.deepEqual(code(() => validateProfileInput({ name }, "u1")), [400, "BAD_NAME"], String(name));
  assert.equal(validateProfileInput({ name: "เบ๊น😀😀😀😀😀😀" }, "u1").name.length > 0, true);
  assert.equal(validateProfileInput({ name: "  ไข่   ต้ม " }, "u1").name, "ไข่ ต้ม");
});

test("[justice8 S1] ชื่อล่องหน/ช่องว่างปลอม (ตัวเติมฮันกึล, เบรลล์ว่าง, word joiner, soft hyphen, tag, VS16 เดี่ยว, สระลอยล้วน) = 400 BAD_NAME", () => {
  const cp = (...a) => String.fromCodePoint(...a);
  const bad = [cp(0x3164), cp(0x115f), cp(0xffa0), cp(0x2800), "a" + cp(0x2060) + "b", cp(0x2061), "ab" + cp(0xad), cp(0x180e), cp(0xe0041), "a" + cp(0x200d) + "b", cp(0x200d, 0x1f600),
               cp(0x0e31, 0x0e31), cp(0x3164, 0x3164), "x" + cp(0xe000)];
  for (const name of bad) assert.deepEqual(code(() => validateProfileInput({ name }, "u1")), [400, "BAD_NAME"], [...name].map((c) => c.codePointAt(0).toString(16)).join(" "));
  for (const name of ["ไข่ต้ม", "Mango", "A1", "😀", "นัท"]) assert.equal(code(() => validateProfileInput({ name }, "u1")), "ok", name);
  // [justice9 S1] อีโมจิจากคีย์บอร์ดมือถือ (มี FE0F / ZWJ) ต้องผ่าน · FE0F ถูกตัดทิ้ง
  for (const name of ["มะม่วง" + cp(0x2764, 0xfe0f), cp(0x263a, 0xfe0f), cp(0x203c, 0xfe0f), cp(0x31, 0xfe0f, 0x20e3), cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467), cp(0x1f469, 0x1f3fd, 0x200d, 0x1f4bb)])
    assert.equal(code(() => validateProfileInput({ name }, "u1")), "ok", [...name].map((c) => c.codePointAt(0).toString(16)).join(" "));
  assert.equal(validateProfileInput({ name: "A" + cp(0x2764, 0xfe0f) }, "u1").name, "A" + cp(0x2764));
  assert.deepEqual(code(() => validateProfileInput({ name: cp(0xfe0f) }, "u1")), [400, "NAME_EMPTY"]);
});

test("[justice8 N4/N6] avatar รับเฉพาะหมวดของตัวเอง (ไม่รับ constructor/hasOwnProperty) · user id สั้นมาก handle ยังถูกรูป", () => {
  for (const j of ['{"hasOwnProperty":1}', '{"constructor":0}', '{"toString":1}', '{"__proto__":1}', '{"valueOf":0}'])
    assert.deepEqual(code(() => validateProfileInput({ name: "A", avatar: JSON.parse(j) }, "u")), [400, "BAD_AVATAR"], j);
  for (const uid of ["", "x", "-", "ab"]) assert.match(validateProfileInput({ name: "A" }, uid).handle, /^@[A-Za-z0-9._-]{2,30}$/, uid);
});

test("handle ไม่ใส่ = ระบบตั้งจาก user id · ใส่ผิดรูป = 400", () => {
  assert.equal(validateProfileInput({ name: "A" }, "Ab-Cd_123xyz9999").handle, "@pabcd123xyz99");
  assert.equal(validateProfileInput({ name: "A", handle: "@me.ok" }, "u").handle, "@me.ok");
  assert.deepEqual(code(() => validateProfileInput({ name: "A", handle: "me" }, "u")), [400, "BAD_HANDLE"]);
});

test("สีชุดต้องเป็นสีในเกม · หน้าตาต้องเป็นตัวเลือกที่มีจริง ไม่ใช่ของล็อก/มงกุฎ/หมวกดวล", () => {
  assert.equal(validateProfileInput({ name: "A", color: "#4EE1FF" }, "u").color, "#4ee1ff");
  assert.deepEqual(code(() => validateProfileInput({ name: "A", color: "#123456" }, "u")), [400, "BAD_COLOR"]);
  const ok = validateProfileInput({ name: "A", avatar: { g: 1, hr: 2, top: 4, hat: 2 } }, "u").avatar;
  assert.deepEqual(ok, { ...DEF_AV, g: 1, hr: 2, top: 4, hat: 2 });
  for (const avatar of [{ g: 2 }, { sk: -1 }, { hr: 1.5 }, { top: "1" }, { wings: 1 }, { hat: 3 }, { hat: 15 }, { hat: 19 }, { top: 11 }, { gl: 3 }, [], "x", null])
    assert.deepEqual(code(() => validateProfileInput({ name: "A", avatar }, "u")), [400, "BAD_AVATAR"], JSON.stringify(avatar));
});

test("ตัวเลือกฝั่ง Worker ตรงกับห้องแต่งตัวรุ่น 4 ใน app.js (AV, DEF_AV, UNLOCKS, มงกุฎ/หมวกดวล, สีชุด)", () => {
  const src = readFileSync(join(repo, "app.js"), "utf8");
  const grab = (re) => { const m = src.match(re); assert.ok(m, "หาไม่เจอใน app.js: " + re); return JSON.parse(JSON.stringify(vm.runInNewContext("(" + m[1] + ")"))); };
  const AV = grab(/const AV = (\{[\s\S]*?\n\});/);
  const map = { g: "gender", sk: "skin", hr: "hair", hc: "hairColor", gl: "glasses", top: "top", pt: "pants", pc: "pantsColor", hat: "hat", mo: "mouth", no: "nose" };
  for (const [k, name] of Object.entries(map)) assert.equal(AV_COUNT[k], AV[name].length, k);
  assert.deepEqual(DEF_AV, grab(/const DEF_AV=(\{[^}]*\});/));
  assert.deepEqual(COLORS, grab(/const COLORS\s*=\s*(\[[^\]]*\]);/));
  const crowns = grab(/const CROWN_HATS = new Set\((\[[^\]]*\])\)/), pick = grab(/const PRIZE_PICK = (\[[^\]]*\]);/), win = grab(/const WINNER_HAT = (\d+);/);
  assert.deepEqual([...NO_PICK_HATS].sort((a, b) => a - b), [...new Set([...crowns, ...pick, win])].sort((a, b) => a - b));
  const unlockKeys = [...src.match(/const UNLOCKS = \{([\s\S]*?)\n\};/)[1].matchAll(/"([a-z]+:\d+)":/g)].map((m) => m[1]);
  assert.deepEqual([...LOCKED_AT_START].sort(), unlockKeys.sort());
});

// ---------- API ----------
let h;
before(async () => { h = await start(); });
after(async () => { await h.dispose(); });

test("API: ยังไม่สร้าง = GET ได้ profile null · สร้างแล้ว GET ได้ชื่อ/สี/หน้าตาเดิม · ไม่ล็อกอิน = 401", async () => {
  assert.equal((await h.call("GET", "/api/profile")).status, 401);
  assert.equal((await h.call("POST", "/api/profile", { body: { name: "X" } })).status, 401);
  const u = await h.login("mk1@example.test");
  assert.deepEqual((await h.call("GET", "/api/profile", { cookie: u.cookie })).data, { profile: null });
  const c = await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: " มะม่วง ", color: "#b06bff", avatar: { g: 1, hr: 5, hc: 4, top: 4, pt: 2 } } });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const g = (await h.call("GET", "/api/profile", { cookie: u.cookie })).data.profile;
  assert.equal(g.name, "มะม่วง"); assert.equal(g.color, "#b06bff");
  assert.deepEqual(g.avatar, { ...DEF_AV, g: 1, hr: 5, hc: 4, top: 4, pt: 2 });
  assert.match(g.handle, /^@p[a-z0-9]+$/);
  assert.equal(g.role, "student");
  assert.equal((await h.call("GET", "/api/gen5/me", { cookie: u.cookie })).status, 200, "สร้างแล้วใช้ API บทเรียนได้");
});

test("API: สร้างซ้ำ = 409 ALREADY_CREATED ของเดิมไม่เปลี่ยน · ชื่อชนคนอื่น (ไม่สนตัวพิมพ์) = 409 NAME_TAKEN", async () => {
  const u = await h.login("mk2@example.test");
  assert.equal((await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Mango" } })).status, 200);
  const again = await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Other", color: "#4ee1ff" } });
  assert.equal(again.status, 409); assert.equal(again.data.code, "ALREADY_CREATED");
  assert.equal((await h.call("GET", "/api/profile", { cookie: u.cookie })).data.profile.name, "Mango");
  const v = await h.login("mk3@example.test");
  const taken = await h.call("POST", "/api/profile", { cookie: v.cookie, body: { name: "MANGO" } });
  assert.equal(taken.status, 409); assert.equal(taken.data.code, "NAME_TAKEN");
  assert.deepEqual((await h.call("GET", "/api/profile", { cookie: v.cookie })).data, { profile: null }, "ชื่อชน = ยังไม่มีตัวละคร สร้างใหม่ได้");
  assert.equal((await h.call("POST", "/api/profile", { cookie: v.cookie, body: { name: "Mango2" } })).status, 200);
});

test("API: ชื่อว่าง = 400 NAME_EMPTY ไม่มีแถวในฐาน · กดสร้างพร้อมกัน 5 ครั้ง = ได้ตัวละครเดียว", async () => {
  const u = await h.login("mk4@example.test");
  const e = await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "   " } });
  assert.equal(e.status, 400); assert.equal(e.data.code, "NAME_EMPTY");
  assert.ok(!(await h.db.prepare("select 1 from profiles where id = ?1").bind(u.id).first()));
  const rs = await Promise.all([1, 2, 3, 4, 5].map((i) => h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Twin" + i } })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join());
  assert.ok(rs.every((r) => r.status === 200 || r.data.code === "ALREADY_CREATED"));
  assert.equal((await h.db.prepare("select count(*) n from profiles where id = ?1").bind(u.id).first()).n, 1);
});

test("[justice8 S3/N5] คำขอที่ถูกปฏิเสธ (ซ้ำ / ชื่อชน) ไม่ bump เลขรุ่นข้อมูล · handle ชน = HANDLE_TAKEN ไม่ใช่ NAME_TAKEN", async () => {
  const seq = async () => (await h.db.prepare("select seq from change_seq where id = 1").first()).seq;
  const u = await h.login("mk6@example.test");
  assert.equal((await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Seq1", handle: "@seq_one" } })).status, 200);
  const s0 = await seq();
  assert.equal((await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Seq2" } })).status, 409);
  const v = await h.login("mk7@example.test");
  assert.equal((await h.call("POST", "/api/profile", { cookie: v.cookie, body: { name: "seq1" } })).data.code, "NAME_TAKEN");
  const hd = await h.call("POST", "/api/profile", { cookie: v.cookie, body: { name: "Seq3", handle: "@SEQ_ONE" } });
  assert.equal(hd.status, 409); assert.equal(hd.data.code, "HANDLE_TAKEN");
  assert.equal(await seq(), s0, "ไม่มีการ bump จากคำขอที่ถูกปฏิเสธ");
  assert.equal((await h.call("POST", "/api/profile", { cookie: v.cookie, body: { name: "Seq3" } })).status, 200);
  assert.equal(await seq(), s0 + 1, "สร้างจริง = bump 1 ครั้ง");
  assert.ok(await h.db.prepare("select 1 from leaderboard_cache where profile_id = ?1").bind(v.id).first(), "สร้างจริงขึ้นกระดาน");
});

test("API: ของล็อก / หมวกดวล ส่งตรงมาก็ไม่รับ (400) · ไม่ต้องแนบ handle ก็สร้างได้", async () => {
  const u = await h.login("mk5@example.test");
  const bad = await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Hack", avatar: { hat: 21 } } });
  assert.equal(bad.status, 400); assert.equal(bad.data.code, "BAD_AVATAR");
  assert.equal((await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Hack", avatar: { top: 13 } } })).status, 400);
  assert.equal((await h.call("POST", "/api/profile", { cookie: u.cookie, body: { name: "Hack" } })).status, 200);
});
