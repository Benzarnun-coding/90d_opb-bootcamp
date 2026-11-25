/* ============================================================================
   🎁 WRAPPED — สรุป 90 วันแบบ Spotify Wrapped (นักเรียนห้ามเห็นจนกว่า Benz สั่งเปิด)
   - ไฟล์นี้โหลดตอนเรียก openWrapped() เท่านั้น (app.js ไม่ได้ <script> มันไว้) · ไม่มีปุ่มไหนในเว็บจริงเรียกมัน
   - ข้อมูลเข้าเป็นก้อน RAW ก้อนเดียว (ตอนนี้มาจากโหมด DEMO · ของจริงจะมาจากตาราง wrapped_stats ที่โค้ชกดสร้าง)
   - build(raw) → W รายคน (สถิติ + ห้องสถิติเด็ด + สไตล์นักสร้าง + ระดับ) → slides(W) → viewer + การ์ดแชร์รูป
   - กติกา: หน้าที่คนนั้นไม่ติดจะไม่ขึ้น (ไม่มีข้อความ "คุณไม่ติด") · อันดับ Top X% โชว์เฉพาะครึ่งบน
   ========================================================================== */
(function(){
"use strict";
const N = v => Number(v)||0;
const sum = a => a.reduce((x,y)=>x+y,0);

const fN = v => (typeof fmtN==="function") ? fmtN(v) : String(v);
const wk = d => (typeof weekOf==="function") ? weekOf(d) : Math.max(1,Math.floor((d-1)/7)+1);

/* ---------------------------------------------------------------- RAW จาก DEMO */
function seeded(seed){ let s=(seed>>>0)||1; return ()=>{ s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; }; }
function rawFromDemo(d){
  const rnd=seeded(20261201), ppl=d.runners.map(r=>({id:r.id, name:r.name, handle:r.handle, role:(typeof roleOf==="function"?roleOf(r):(r.role==="coach"?(r.house?"ta":"head"):"student")), house:r.house, color:r.color, av:r.avatar, pledges:r.pledges||{}}));
  const idOf=n=>{ const p=ppl.find(x=>x.name===n); return p&&p.id; };
  const subs=d.subs.map(s=>({pid:idOf(s.who), day:s.day, ts:s.ts, plat:s.plat, note:s.note||"", crit:s.crit||1})).filter(s=>s.pid);
  const stu=ppl.filter(p=>p.role==="student"), pick=a=>a[Math.floor(rnd()*a.length)];
  const raw={preview:true, synthetic:false, people:ppl, subs, today:d.today, curWeek:wk(d.today), bosses:(d.bosses||[]), bossHits:(d.bossHits||[]), critLog:(d.critLog||[]).map(c=>({pid:c.profile_id, crit:+c.crit, boss:c.boss_id})),
    duels:(d.duels||[]).map(x=>({a:x.challenger,b:x.opponent,status:x.status,winner:x.winner,sa:N(x.challenger_score),sb:N(x.opponent_score)})),
    cheers:(d.cheers||[]).map(c=>({from:c.from_id,to:c.to_id,day:c.day_index})), nudges:(d.nudges||[]).map(n=>({from:n.from_id,to:n.to_id})),
    buddies:(d.buddies||[]).map(b=>({a:b.a,b:b.b,best:N(b.best)})), kings:d.kings||[], cups:d.cups||[], houseWeeks:d.houseWeeks||[], kudos:{}, reach:{}, heartN:{}, vacDays:new Set(), heartsSent:0};
  (d.kudos||[]).forEach(k=>{ raw.kudos[k.profile_id]=N(k.n); }); (d.reach||[]).forEach(r=>{ raw.reach[r.profile_id]=N(r.total_views); });
  for(let x=43;x<=49;x++) raw.vacDays.add(x);
  /* ข้อมูลตัวอย่างสำหรับพรีวิว: ถ้าโหมด demo ยังไม่มีดวล/เชียร์/บัดดี้/คริ ให้เติมแบบคงที่ (เฉพาะพรีวิว) */
  if(stu.length>6){
    if(!raw.duels.length){ for(let i=0;i<34;i++){ const a=pick(stu), b=pick(stu); if(a.id===b.id) continue; const sa=3+Math.floor(rnd()*9), sb=3+Math.floor(rnd()*9); raw.duels.push({a:a.id,b:b.id,status:"done",winner:sa===sb?null:(sa>sb?a.id:b.id),sa,sb}); } raw.synthetic=true; }
    if(!raw.cheers.length){ for(let i=0;i<420;i++){ const a=pick(stu), b=pick(stu); if(a.id!==b.id) raw.cheers.push({from:a.id,to:b.id,day:1+Math.floor(rnd()*d.today)}); } raw.synthetic=true; }
    if(!raw.nudges.length){ for(let i=0;i<90;i++){ const a=pick(stu), b=pick(stu); if(a.id!==b.id) raw.nudges.push({from:a.id,to:b.id}); } raw.synthetic=true; }
    if(!raw.buddies.length){ for(let i=0;i<16;i++){ const a=pick(stu), b=pick(stu); if(a.id!==b.id) raw.buddies.push({a:a.id,b:b.id,best:1+Math.floor(rnd()*14)}); } raw.synthetic=true; }
    if(!raw.critLog.length){ for(let i=0;i<20;i++){ const a=pick(stu); raw.critLog.push({pid:a.id,crit:[3,3,3,5,5,10][Math.floor(rnd()*6)],boss:101}); } raw.synthetic=true; }
    for(let i=0;i<8;i++){ const a=pick(stu); raw.heartN[a.id]=(raw.heartN[a.id]||0)+1; }
    stu.slice(0,12).forEach(p=>{ raw.kudos[p.id]=raw.kudos[p.id]||Math.floor(rnd()*6); });
  }
  return raw;
}

/* ---------------------------------------------------------------- สถิติรายคน */
function metrics(m, raw){
  const subs=m.subs, today=raw.today, cw=raw.curWeek;
  const days={}, weeks={}, hours=Array(24).fill(0), dow=Array(7).fill(0), plats={};
  const c={threeAM:0, midnight:0, lunch:0, pretty:0, sunday:0, monday:0, lastMin:0, early:0, late:0};
  subs.forEach(s=>{
    days[s.day]=(days[s.day]||0)+1; const w=wk(s.day); weeks[w]=(weeks[w]||0)+1;
    const dt=new Date(s.ts+7*3600e3), h=dt.getUTCHours(), mi=dt.getUTCMinutes(), g=dt.getUTCDay();   /* เวลาไทย (UTC+7) เสมอ ไม่ขึ้นกับเครื่องที่กดคำนวณ */
    hours[h]++; dow[g]++; plats[s.plat]=(plats[s.plat]||0)+1;
    if(h===2||h===3) c.threeAM++; if(h===0&&mi<10) c.midnight++; if(h===12) c.lunch++;
    if(mi>0 && (mi%11===0 || h===mi)) c.pretty++; if(g===0) c.sunday++; if(g===1) c.monday++;
    if(g===3&&h===20&&mi>=20&&mi<30) c.lastMin++; if(h>=4&&h<6) c.early++; if(h>=22||h<4) c.late++;
  });
  m.n=subs.length; m.days=days; m.weeksDone=weeks; m.hours=hours; m.dow=dow; m.plats=plats; m.c=c; m.activeDays=Object.keys(days).length;
  const ts=subs.map(s=>s.ts).sort((a,b)=>a-b); m.firstTs=ts[0]||0; m.lastTs=ts[ts.length-1]||0; m.t30=ts[29]||0; m.t60=ts[59]||0; m.t90=ts[89]||0;
  let bd={n:0,d:0}; Object.entries(days).forEach(([d,n])=>{ if(n>bd.n) bd={n,d:+d}; }); m.bestDay=bd;
  let bw={n:0,w:0}; Object.entries(weeks).forEach(([w,n])=>{ if(n>bw.n) bw={n,w:+w}; }); m.bestWeek=bw;
  let run=0, best=0; for(let d=1; d<=today; d++){ if(days[d]){ run++; best=Math.max(best,run); } else if(!raw.vacDays.has(d)) run=0; } m.longestStreak=best;
  m.triples=Object.values(days).filter(n=>n===3).length;
  m.perfectWeeks=0; for(let w=1; w<=cw; w++){ let k=0; for(let d=(w-1)*7+1; d<=w*7; d++) if(days[d]) k++; if(k===7) m.perfectWeeks++; }
  m.topHour=hours.indexOf(Math.max(...hours)); m.topDow=dow.indexOf(Math.max(...dow));
  const pl=Object.entries(plats).sort((a,b)=>b[1]-a[1]); m.topPlat=pl[0]?{k:pl[0][0],n:pl[0][1]}:null; m.platN=pl.length;
  /* เป้ารายสัปดาห์ */
  m.wk=[]; let hitRun=0, maxHitRun=0, burned=false, revived=false, laser=0, promax=0, exact=0, bestRatio=0; const tcount={};
  for(let w=1; w<cw+ (raw.final?1:0); w++){
    const t=N((m.p.pledges||{})[w]); if(!t) continue; const done=weeks[w]||0, hit=done>=t;
    m.wk.push({w,t,done,hit}); tcount[t]=(tcount[t]||0)+1;
    if(hit){ hitRun++; maxHitRun=Math.max(maxHitRun,hitRun); if(burned) revived=true; } else { hitRun=0; if(t>=10) burned=true; }
    if(t>=14) promax++; else if(t>=10) laser++; if(done===t) exact++; bestRatio=Math.max(bestRatio,done/t);
  }
  m.weeksTotal=m.wk.length; m.weeksHit=m.wk.filter(x=>x.hit).length; m.maxHitRun=maxHitRun; m.revived=revived; m.laser=laser; m.promax=promax; m.exact=exact; m.bestRatio=bestRatio;
  const tc=Object.entries(tcount).sort((a,b)=>b[1]-a[1]); m.favTarget=tc[0]?+tc[0][0]:0;
  let swing=0; for(let w=2; w<=cw; w++) swing=Math.max(swing,Math.abs((weeks[w]||0)-(weeks[w-1]||0))); m.swing=swing;
  m.holiday=subs.filter(s=>raw.vacDays.has(s.day)).length;
  m.earlyAny=hours.slice(0,6).some(x=>x>0);
}

/* ---------------------------------------------------------------- ระบบ build ทั้งรุ่น */
function build(raw){
  const P={}; raw.people.forEach(p=>{ P[p.id]={p,subs:[],id:p.id}; });
  raw.subs.forEach(s=>{ if(P[s.pid]) P[s.pid].subs.push(s); });
  const M=Object.values(P); M.forEach(m=>metrics(m,raw));
  const bossDead={}; raw.bosses.forEach(b=>{ bossDead[b.id]=N(b.damage)>=N(b.hp); });
  M.forEach(m=>{ m.damage=0; m.fb=0; m.lh=0; m.slain=0; m.c3=0; m.c5=0; m.c10=0; m.duel={fought:0,won:0,lost:0,draw:0,done:0,challenged:0,margin:0,rivals:{}}; m.given=0; m.recv=0; m.nSent=0; m.nRecv=0; m.buddies=[]; m.buddyBest=0; m.cheerWeek={}; });
  raw.bossHits.forEach(h=>{ const m=P[h.profile_id]; if(!m) return; m.damage+=N(h.hits); if(h.first_blood) m.fb++; if(h.last_hit) m.lh++; if(bossDead[h.boss_id]) m.slain++; });
  raw.critLog.forEach(c=>{ const m=P[c.pid]; if(!m) return; if(c.crit>=10) m.c10++; else if(c.crit>=5) m.c5++; else if(c.crit>=3) m.c3++; });
  raw.duels.forEach(x=>{ [[x.a,x.b,x.sa,x.sb],[x.b,x.a,x.sb,x.sa]].forEach(([me,opp,ms,os],i)=>{ const m=P[me]; if(!m) return; if(x.status==="done"||x.status==="active") m.duel.fought++;
      if(x.status==="done"){ m.duel.done++; if(x.winner===me){ m.duel.won++; m.duel.margin=Math.max(m.duel.margin,ms-os); } else if(x.winner) m.duel.lost++; else m.duel.draw++; }
      if(i===1) m.duel.challenged++; m.duel.rivals[opp]=(m.duel.rivals[opp]||0)+1; }); });
  M.forEach(m=>{ const e=Object.entries(m.duel.rivals).sort((a,b)=>b[1]-a[1])[0]; m.duel.rival=e&&P[e[0]]?{name:P[e[0]].p.name,n:e[1]}:null; });
  raw.cheers.forEach(c=>{ if(P[c.from]) P[c.from].given++; if(P[c.to]){ P[c.to].recv++; const w=wk(c.day||1); P[c.to].cheerWeek[w]=(P[c.to].cheerWeek[w]||0)+1; } });
  raw.nudges.forEach(n=>{ if(P[n.from]) P[n.from].nSent++; if(P[n.to]) P[n.to].nRecv++; });
  raw.buddies.forEach(b=>{ [[b.a,b.b],[b.b,b.a]].forEach(([me,o])=>{ if(!P[me]||!P[o]) return; P[me].buddies.push({id:o,name:P[o].p.name,best:b.best}); P[me].buddyBest=Math.max(P[me].buddyBest,b.best); }); });
  const houseTotal={}; M.forEach(m=>{ if(m.p.role==="student") houseTotal[m.p.house]=(houseTotal[m.p.house]||0)+m.n; });
  const kingW={}; raw.kings.forEach(k=>{ (kingW[k.profile_id]=kingW[k.profile_id]||[]).push(k.week_no); });
  const cupsBy={}; raw.cups.forEach(c=>{ cupsBy[c.house_id]=(cupsBy[c.house_id]||0)+1; });
  M.forEach(m=>{ m.kingWeeks=(kingW[m.id]||[]).sort((a,b)=>a-b); m.houseCups=cupsBy[m.p.house]||0; m.houseShare=houseTotal[m.p.house]?Math.round(m.n/houseTotal[m.p.house]*100):0;
    m.hearts=N(raw.heartN[m.id]); m.kudos=N(raw.kudos[m.id]); m.views=N(raw.reach[m.id]); m.cheerPeak=Math.max(0,...Object.values(m.cheerWeek)); });
  /* ป้าย */
  const stu=M.filter(m=>m.p.role==="student" && m.n>0);
  M.forEach(m=>{ m.badges=earnedKeys(m); });
  const holders={}; stu.forEach(m=>m.badges.forEach(k=>{ holders[k]=(holders[k]||0)+1; }));
  /* เปอร์เซ็นไทล์ + ระดับ + สไตล์ */
  const pr=(f)=>{ const vals=stu.map(f); return m=>{ if(!vals.length) return 0; const v=f(m); return (vals.filter(x=>x<v).length+0.5*vals.filter(x=>x===v).length)/vals.length; }; };
  const pVol=pr(m=>m.n), pCon=pr(m=>m.activeDays), pGoal=pr(m=>m.weeksTotal?m.weeksHit/m.weeksTotal:0), pBoss=pr(m=>m.damage+m.duel.won*3), pSoc=pr(m=>m.given+m.recv);
  M.forEach(m=>{ m.pct={vol:pVol(m),con:pCon(m),goal:pGoal(m),boss:pBoss(m),soc:pSoc(m)};
    m.score=100*(0.40*m.pct.vol+0.25*m.pct.con+0.15*m.pct.goal+0.10*m.pct.boss+0.10*m.pct.soc);
    const rankV=stu.filter(x=>x.n>m.n).length+1; m.rankVol=rankV; m.topPct=stu.length?Math.max(1,Math.ceil(rankV/stu.length*100)):100; });
  /* ห้องสถิติเด็ด */
  const recs=computeRecords(stu); M.forEach(m=>{ m.records=(recs[m.id]||[]); m.style=pickStyle(m,stu.length); m.tier=pickTier(m); });
  raw._holders=holders; raw._students=stu.length;
  /* ภาพรวมรุ่น */
  raw.cohort={students:stu.length, pieces:sum(stu.map(m=>m.n)), slain:raw.bosses.filter(b=>N(b.damage)>=N(b.hp)).length, topHouse:topHouse(raw), crit10:sum(stu.map(m=>m.c10)), duels:raw.duels.length};
  return {M, P, raw};
}
function topHouse(raw){ const t={}; (raw.houseWeeks||[]).filter(w=>w.is_final!==false).forEach(w=>{ t[w.house_id]=(t[w.house_id]||0)+N(w.points); }); const e=Object.entries(t).sort((a,b)=>b[1]-a[1])[0]; return e?{house:+e[0],pts:e[1]}:null; }

function earnedKeys(m){
  const k=[], d=m.duel;
  if(m.n>=1) k.push("first"); if(m.longestStreak>=7) k.push("streak7"); if(m.maxHitRun>=3) k.push("hit3"); if(m.earlyAny) k.push("early");
  if(m.wk.some(x=>x.t>=10&&x.t<14)) k.push("laser"); if(m.wk.some(x=>x.t>=14)) k.push("promax"); if(m.revived) k.push("revive");
  if(m.n>=30) k.push("c30"); if(m.n>=60) k.push("c60"); if(m.n>=(typeof FINISH!=="undefined"?FINISH:90)) k.push("c90");
  if(m.houseCups>0) k.push("cup"); if(m.kingWeeks.length) k.push("king"); if(m.cheerPeak>=10) k.push("popular"); if(d.fought>0) k.push("duelist");
  if(m.hearts>=1) k.push("heart"); if(m.buddyBest>=7) k.push("buddy"); if(d.done>=3) k.push("brave"); if(m.kudos>=3) k.push("quality"); if(m.views>=10000) k.push("reach");
  if(m.holiday>0) k.push("holiday"); if(m.slain>0) k.push("slayer");
  return k;
}

/* ---------------------------------------------------------------- ห้องสถิติเด็ด (ติดเฉพาะคนที่ได้ที่ 1–3 · ที่เหลือข้าม) */
const RECS=[
 /* ⚔️ PVP */
 {k:"duelWins",cat:"pvp",e:"⚔️",t:"นักสู้ผู้ชนะ",g:m=>m.duel.won,min:1,u:"ครั้งที่ชนะดวล",w:9},
 {k:"duelFought",cat:"pvp",e:"🥊",t:"นักดวลตัวยง",g:m=>m.duel.fought,min:2,u:"ครั้งที่ลงดวล",w:7},
 {k:"challenged",cat:"pvp",e:"🎯",t:"เป้าหมายยอดนิยม (ถูกท้าบ่อยสุด)",g:m=>m.duel.challenged,min:2,u:"ครั้งที่ถูกท้า",w:6},
 {k:"margin",cat:"pvp",e:"💥",t:"ชนะขาดลอย",g:m=>m.duel.margin,min:3,u:"ชิ้น คือส่วนต่างที่ชนะ",w:8},
 {k:"rival",cat:"pvp",e:"🦊",t:"คู่ปรับตลอดกาล",g:m=>Math.max(0,...Object.values(m.duel.rivals)),min:2,u:"ครั้งที่ดวลกับคนเดิม",w:6},
 {k:"lostHat",cat:"pvp",e:"🎩",t:"ผู้กล้าใส่หมวกคนแพ้",g:m=>m.duel.lost,min:2,u:"ครั้งที่แพ้ (แต่ไม่เคยหนี)",w:5},
 /* 🕐 จังหวะเวลา */
 {k:"night",cat:"time",e:"🦉",t:"นกฮูกราตรี",g:m=>m.c.late,min:3,u:"ชิ้นที่ส่งช่วง 22:00–04:00",w:6},
 {k:"earlyBird",cat:"time",e:"🌅",t:"นกตื่นเช้าตัวจริง",g:m=>m.c.early,min:2,u:"ชิ้นที่ส่งก่อนหกโมงเช้า",w:7},
 {k:"lastMin",cat:"time",e:"🚨",t:"ตัดหน้าไฟแดง",g:m=>m.c.lastMin,min:2,u:"ชิ้นที่ส่งในสิบนาทีสุดท้ายก่อนตัดรอบ",w:8},
 {k:"bestDay",cat:"time",e:"⚡",t:"วันเดียวแหลก",g:m=>m.bestDay.n,min:4,u:"ชิ้นในวันเดียว",w:7},
 {k:"bestWeek",cat:"time",e:"🚀",t:"สัปดาห์สายฟ้า",g:m=>m.bestWeek.n,min:10,u:"ชิ้นในสัปดาห์เดียว",w:7},
 {k:"firstPost",cat:"time",e:"🥇",t:"คนแรกที่ลงมือ",g:m=>m.firstTs?-m.firstTs:null,min:-Infinity,u:"โพสต์แรกของรุ่น",w:9,fmt:(m,L)=>fd(m.firstTs,L)},
 {k:"first30",cat:"time",e:"🏃",t:"ถึง 30 ชิ้นก่อนใคร",g:m=>m.t30?-m.t30:null,min:-Infinity,u:"ถึง 30 ชิ้น",w:8,fmt:(m,L)=>fd(m.t30,L)},
 {k:"first90",cat:"time",e:"🏁",t:"เส้นชัยคนแรก ๆ",g:m=>m.t90?-m.t90:null,min:-Infinity,u:"ถึงเส้นชัย 90 ชิ้น",w:10,fmt:(m,L)=>fd(m.t90,L)},
 /* 🗡️ บอส/ดวงชะตา */
 {k:"damage",cat:"boss",e:"🗡️",t:"ดาเมจรวมสูงสุด",g:m=>m.damage,min:1,u:"ดาเมจที่ใส่บอส",w:8},
 {k:"critN",cat:"boss",e:"💥",t:"ราชาคริติคอล",g:m=>m.c3+m.c5+m.c10,min:2,u:"ครั้งที่ติดคริ",w:7},
 {k:"x10",cat:"boss",e:"📖",t:"ผู้ติดคริ ×10",g:m=>m.c10,min:1,u:"ครั้งที่ติด ×10 (ได้หนังสือ)",w:12},
 {k:"luck",cat:"boss",e:"🍀",t:"ดวงเทพ",g:m=>(m.c3+m.c5+m.c10)>=2?Math.round((m.c3+m.c5+m.c10)/m.n*1000)/10:0,min:3,u:"% ของชิ้นที่ติดคริ",w:7},
 /* 🤝 สังคม */
 {k:"cheerleader",cat:"social",e:"📣",t:"เชียร์ลีดเดอร์ของรุ่น",g:m=>m.given,min:5,u:"ครั้งที่เชียร์เพื่อน",w:8},
 {k:"darling",cat:"social",e:"💖",t:"ขวัญใจของรุ่น",g:m=>m.recv,min:5,u:"ครั้งที่มีคนเชียร์",w:9},
 {k:"nudger",cat:"social",e:"👉",t:"แม่บ้านสะกิด",g:m=>m.nSent,min:3,u:"ครั้งที่สะกิดเพื่อน",w:6},
 {k:"nudged",cat:"social",e:"🧲",t:"ถูกตามตัวบ่อยสุด",g:m=>m.nRecv,min:3,u:"ครั้งที่ถูกเพื่อนสะกิด",w:5},
 {k:"buddy",cat:"social",e:"🤝",t:"บัดดี้ตัวติด",g:m=>m.buddyBest,min:3,u:"วัน streak คู่ที่ยาวที่สุด",w:8},
 {k:"hearts",cat:"social",e:"💛",t:"ลูกรักอาจารย์",g:m=>m.hearts,min:2,u:"ครั้งที่ได้กำลังใจจากอาจารย์",w:8},
 {k:"polyglot",cat:"social",e:"🧭",t:"นักท่องแพลตฟอร์ม",g:m=>m.platN,min:4,u:"แพลตฟอร์มที่ใช้",w:5},
 /* 💪 ไม่ยอมแพ้ */
 {k:"streak",cat:"grit",e:"🔥",t:"ไฟไม่ดับ",g:m=>m.longestStreak,min:5,u:"วันติดต่อกันที่ยาวที่สุด",w:9},
 {k:"weeksHit",cat:"grit",e:"🎯",t:"แม่นเป้า",g:m=>m.weeksHit,min:3,u:"สัปดาห์ที่ครบเป้า",w:8},
 {k:"holiday",cat:"grit",e:"🏅",t:"ฮีโร่ปิดเทอม",g:m=>m.holiday,min:1,u:"ชิ้นที่ส่งช่วงปิดเทอม",w:7},
 {k:"kudos",cat:"grit",e:"👍",t:"งานดีเป็นที่ยอมรับ",g:m=>m.kudos,min:1,u:"ครั้งที่ TA ให้งานดี",w:7},
 {k:"perfect",cat:"grit",e:"📅",t:"ครบทั้งเจ็ดวัน",g:m=>m.perfectWeeks,min:1,u:"สัปดาห์ที่ส่งครบทุกวัน",w:7},
 /* 🤪 ปั่น ๆ */
 {k:"threeAM",cat:"wacky",e:"🌌",t:"ตีสามยังไม่นอน",g:m=>m.c.threeAM,min:1,u:"ชิ้นที่ส่งช่วงตีสอง–ตีสี่",w:9},
 {k:"midnight",cat:"wacky",e:"🕛",t:"เที่ยงคืนตรงเป๊ะ",g:m=>m.c.midnight,min:2,u:"ชิ้นที่ส่งตอนเที่ยงคืนนิด ๆ",w:8},
 {k:"lunch",cat:"wacky",e:"🍜",t:"สายพักเที่ยง",g:m=>m.c.lunch,min:5,u:"ชิ้นที่ส่งตอนเที่ยง",w:6},
 {k:"pretty",cat:"wacky",e:"🎰",t:"นักล่าเลขสวย (12:12, 21:33, 14:44 ...)",g:m=>m.c.pretty,min:3,u:"ชิ้นที่ส่งตอนเวลาเลขสวย",w:8},
 {k:"sunday",cat:"wacky",e:"😵",t:"ไม่มีวันหยุด (วันอาทิตย์ก็ส่ง)",g:m=>m.c.sunday,min:6,u:"ชิ้นที่ส่งวันอาทิตย์",w:7},
 {k:"monday",cat:"wacky",e:"☕",t:"วันจันทร์ไม่ใช่ปัญหา",g:m=>m.c.monday,min:8,u:"ชิ้นที่ส่งวันจันทร์",w:6},
 {k:"exact",cat:"wacky",e:"🎯",t:"แม่นแบบเป๊ะ ๆ (ได้เป้าพอดีเป๊ะ)",g:m=>m.exact,min:2,u:"สัปดาห์ที่ได้เป้าพอดีไม่ขาดไม่เกิน",w:8},
 {k:"over",cat:"wacky",e:"🚀",t:"เกินเป้าแบบไม่เกรงใจ",g:m=>Math.round(m.bestRatio*100)/100,min:1.5,u:"เท่าของเป้าในสัปดาห์ที่พุ่งสุด",w:7},
 {k:"coaster",cat:"wacky",e:"🎢",t:"รถไฟเหาะ",g:m=>m.swing,min:8,u:"ชิ้นคือส่วนต่างสัปดาห์ต่อสัปดาห์ที่แกว่งสุด",w:7},
 {k:"triple",cat:"wacky",e:"🔱",t:"สามชิ้นพอดี ไม่เอาเกิน",g:m=>m.triples,min:3,u:"วันที่ส่งสามชิ้นพอดี",w:6}
];
function computeRecords(stu){
  const out={};
  RECS.forEach(def=>{
    const vals=stu.map(m=>({m,v:def.g(m)})).filter(x=>x.v!==null && x.v!==undefined && x.v>=def.min && !Number.isNaN(x.v));
    if(!vals.length) return;
    vals.sort((a,b)=>b.v-a.v);
    vals.forEach(x=>{ x.rank=vals.filter(y=>y.v>x.v).length+1; });
    vals.filter(x=>x.rank<=5).forEach(x=>{ const same=vals.filter(y=>y.v===x.v).length;
      (out[x.m.id]=out[x.m.id]||[]).push({def, value:x.v, rank:x.rank, same, cat:def.cat, m:x.m, score:(6-x.rank)*100+def.w*10-Math.min(same,9)}); });
  });
  Object.keys(out).forEach(id=>{ const arr=out[id].sort((a,b)=>b.score-a.score), pick=[], cats={};
    arr.forEach(r=>{ if(pick.length>=3) return; if((cats[r.cat]||0)>=2) return; cats[r.cat]=(cats[r.cat]||0)+1; pick.push(r); }); out[id]=pick; });
  return out;
}

/* ---------------------------------------------------------------- สไตล์นักสร้าง + ระดับ */
const STYLES=[
 {k:"early",e:"🌅",n:"EARLY BIRD",th:"ตื่นมาสร้างตั้งแต่ฟ้าสาง ใครว่าเช้าไม่ดี",s:m=>m.n?(m.hours.slice(4,9).reduce((a,b)=>a+b,0)/m.n)*2:0},
 {k:"night",e:"🌙",n:"NIGHT OWL",th:"ไอเดียมาตอนดึก มือไวตอนคนอื่นหลับ",s:m=>m.n?(m.c.late/m.n)*2:0},
 {k:"sprinter",e:"🏃",n:"SPRINTER",th:"พุ่งเป็นช่วง ๆ แล้วทิ้งห่างทุกคน",s:m=>{ const wks=Object.keys(m.weeksDone).length||1; const avg=m.n/wks; return avg?Math.min(1,(m.bestWeek.n/avg-1.2)/1.6):0; }},
 {k:"marathon",e:"🐢",n:"MARATHONER",th:"ไม่หวือหวา แต่ไม่เคยหายไป",s:m=>{ const span=Math.max(1,m.lastTs&&m.firstTs?Math.round((m.lastTs-m.firstTs)/864e5)+1:1); return Math.min(1,(m.activeDays/span)/0.75); }},
 {k:"boss",e:"⚔️",n:"BOSS HUNTER",th:"เห็นบอสเมื่อไรมือสั่นเมื่อนั้น",s:m=>m.pct.boss*(m.damage>0?1:0)},
 {k:"social",e:"🤝",n:"SOCIAL BUTTERFLY",th:"เป็นคนทำให้รุ่นนี้มีชีวิตชีวา",s:m=>m.pct.soc*((m.given+m.recv)>5?1:0)},
 {k:"crusher",e:"🎯",n:"GOAL CRUSHER",th:"บอกเป้าไว้เท่าไร ทำให้ได้เท่านั้น",s:m=>m.weeksTotal?m.weeksHit/m.weeksTotal:0},
 {k:"comeback",e:"💀",n:"COMEBACK KID",th:"ล้มแล้วลุกได้ นั่นแหละคือตัวจริง",s:m=>m.revived?0.95:0}
];
function pickStyle(m){ if(!m.n) return null; if(m.n<8) return {k:"explorer",e:"🧭",n:"EXPLORER",th:"เพิ่งเริ่มก้าวแรก ทุกชิ้นคือการเรียนรู้ และก้าวต่อไปเป็นของคุณ"}; let best=null; STYLES.forEach(s=>{ const v=Math.max(0,s.s(m)); if(!best||v>best.v) best={s,v}; }); return best&&best.v>=0.3?best.s:{k:"explorer",e:"🧭",n:"EXPLORER",th:"ลองผิดลองถูกในแบบของตัวเอง ทุกชิ้นคือการเรียนรู้"}; }
function pickTier(m){
  if(!m.n) return null; const fin=m.n>=(typeof FINISH!=="undefined"?FINISH:90); let t=m.score>=85?0:m.score>=65?1:m.score>=40?2:m.score>=15?3:4; if(fin) t=Math.min(t,1);
  return [{k:"legend",e:"👑",n:"LEGEND"},{k:"gold",e:"🥇",n:"GOLD"},{k:"silver",e:"🥈",n:"SILVER"},{k:"bronze",e:"🥉",n:"BRONZE"},{k:"starter",e:"🌱",n:"STARTER"}][t];
}

/* ================================================================ ชั้นแสดงผล: 2 ภาษา (ไทย/English) + ดีไซน์สไตล์ Wrapped ================================================================ */
const DOW={th:["อาทิตย์","จันทร์","อังคาร","พุธ","พฤหัสฯ","ศุกร์","เสาร์"], en:["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"]};
function fd(ts,L,long){ if(!ts) return "—"; const d=new Date(ts); return L==="en"?d.toLocaleDateString("en-GB",{timeZone:"Asia/Bangkok",day:"numeric",month:long?"long":"short"}):d.toLocaleDateString("th-TH",{timeZone:"Asia/Bangkok",day:"numeric",month:long?"long":"short"}); }
const RECS_EN={duelWins:["Duel Champion","duels won"],duelFought:["Duel Addict","duels fought"],challenged:["Most Wanted","times you were challenged"],margin:["Landslide Victory","pieces — your biggest winning margin"],rival:["Arch Rival","duels against the same person"],lostHat:["The Brave Loser","losses — and you never ran away"],
 night:["Night Owl","posts between 10 PM and 4 AM"],earlyBird:["Early Bird","posts before 6 AM"],lastMin:["Beat the Buzzer","posts in the last 10 minutes before the weekly cut"],bestDay:["One-Day Wonder","pieces in a single day"],bestWeek:["Lightning Week","pieces in a single week"],firstPost:["First One In","your first post of the cohort"],first30:["First to 30","you reached 30 pieces"],first90:["First to the Finish","you reached 90 pieces"],
 damage:["Top Damage Dealer","damage dealt to bosses"],firstBlood:["First Blood Hunter","bosses you hit first"],lastHit:["The Closer","bosses you finished off"],critN:["Crit King","critical hits"],x10:["×10 Legend","×10 crits (a free book!)"],luck:["Lucky Charm","% of your posts were crits"],
 cheerleader:["Cohort Cheerleader","cheers you sent"],darling:["Cohort Darling","cheers you received"],nudger:["The Nudger","nudges you sent"],nudged:["Most Chased","nudges you received"],buddy:["Buddy for Life","day buddy streak"],hearts:["Teacher's Pet","Coach's Hearts received"],polyglot:["Platform Hopper","platforms used"],
 streak:["Unstoppable","days in a row"],weeksHit:["On Target","weeks you hit your goal"],holiday:["Holiday Hero","pieces posted during the break"],kudos:["Quality Work","times a TA gave you “good work”"],perfect:["Perfect Weeks","weeks with a post every single day"],
 threeAM:["The 3 AM Club","posts between 2 and 4 AM"],midnight:["Midnight Sharp","posts right at midnight"],lunch:["Lunch Break Poster","posts at noon"],pretty:["Lucky Numbers (12:12, 21:33, 14:44…)","posts at a “pretty” time"],sunday:["No Days Off","posts on Sundays"],monday:["Monday? No Problem","posts on Mondays"],exact:["Spot On","weeks you hit your goal exactly"],over:["Overachiever","× your goal in your biggest week"],coaster:["Rollercoaster","pieces — your wildest week-to-week swing"],triple:["Exactly Three","days with exactly 3 posts"]};
RECS.forEach(r=>{ const x=RECS_EN[r.k]; r.te=x?x[0]:r.t; r.ue=x?x[1]:r.u; });
const CATS={pvp:["สายนักสู้","THE FIGHTER"],time:["จังหวะเวลา","TIMING"],boss:["บอส & ดวงชะตา","BOSSES & LUCK"],social:["สายสังคม","SOCIAL"],grit:["ไม่ยอมแพ้","GRIT"],wacky:["หมวดปั่น ๆ","WACKY"]};
const STYLE_EN={early:"You start creating while the rest of us are still asleep.",night:"Your best ideas arrive after dark.",sprinter:"You go in bursts and leave everyone behind.",marathon:"Not flashy — but you never disappeared.",boss:"You can't see a boss without swinging.",social:"You gave this cohort its heartbeat.",crusher:"You set the goal. You hit the goal.",comeback:"You fell. You got back up. That's the real thing.",explorer:"Just getting started — every piece is learning."};
const STYLE_TH={early:"ตื่นมาสร้างตั้งแต่ฟ้าสาง ใครว่าเช้าไม่ดี",night:"ไอเดียมาตอนดึก มือไวตอนคนอื่นหลับ",sprinter:"พุ่งเป็นช่วง ๆ แล้วทิ้งห่างทุกคน",marathon:"ไม่หวือหวา แต่ไม่เคยหายไปไหน",boss:"เห็นบอสเมื่อไร มือก็ไวเมื่อนั้น",social:"คุณคือคนที่ทำให้รุ่นนี้มีชีวิตชีวา",crusher:"บอกเป้าไว้เท่าไร ทำได้เท่านั้น",comeback:"ล้มแล้วลุกได้ นั่นแหละตัวจริง",explorer:"เพิ่งเริ่มก้าวแรก ทุกชิ้นคือการเรียนรู้"};
const PAL={
 intro:{bg:"#121212",fg:"#ffffff",ac:"#1ed760",s1:"#1ed760",s2:"#7b2ff7"},
 vol:{bg:"#1ed760",fg:"#0a0a0a",ac:"#ffffff",s1:"#7af0a0",s2:"#12b455"},
 path:{bg:"#509bf5",fg:"#08142e",ac:"#ffffff",s1:"#a9d0ff",s2:"#7fb3f5"},
 streak:{bg:"#ff6437",fg:"#1a0800",ac:"#ffffff",s1:"#ffcd3c",s2:"#ff8a5e"},
 rhythm:{bg:"#b49bc8",fg:"#1a0f2a",ac:"#ffffff",s1:"#e3d3f0",s2:"#9a7fb3"},
 group:{bg:"#10081f",fg:"#ffffff",ac:"#ffd23f",s1:"#3a1f5c",s2:"#ff8a5e"},
 letter:{bg:"#1a1030",fg:"#fff4e6",ac:"#ffb86b",s1:"#3a1f5c",s2:"#ff8a5e"},
 goal:{bg:"#ffcd3c",fg:"#1a1200",ac:"#ffffff",s1:"#ffe27a",s2:"#ffb400"},
 boss:{bg:"#e8115b",fg:"#ffffff",ac:"#ffcd3c",s1:"#7a0030",s2:"#ff5c93"},
 pvp:{bg:"#121212",fg:"#ffffff",ac:"#ffcd3c",s1:"#e8115b",s2:"#ffcd3c"},
 social:{bg:"#f037a5",fg:"#1a0013",ac:"#ffffff",s1:"#ff8fd0",s2:"#ff6bbd"},
 house:{bg:"#1e3264",fg:"#ffffff",ac:"#4ce1ff",s1:"#509bf5",s2:"#0d1b3d"},
 badge:{bg:"#af2896",fg:"#ffffff",ac:"#ffcd3c",s1:"#6b0f5a",s2:"#ff6bd6"},
 rec:{bg:"#ffcd3c",fg:"#121212",ac:"#ffffff",s1:"#ffa51f",s2:"#fff2b0"},
 style:{bg:"#7b2ff7",fg:"#ffffff",ac:"#ffcd3c",s1:"#f107a3",s2:"#3a0c8f"},
 cohort:{bg:"#1ed760",fg:"#0a0a0a",ac:"#ffffff",s1:"#509bf5",s2:"#7af0a0"},
 final:{bg:"#121212",fg:"#ffffff",ac:"#1ed760",s1:"#7b2ff7",s2:"#f037a5"}
};
/* รูปทรงพื้นหลัง (หน่วย u = 1% ของความกว้าง): [กว้าง, x, y, สี, มุมโค้ง, หมุน] */
const SHAPES=[
 [[92,48,-14,"s1","50%",0],[50,-22,128,"s2","50%",0],[26,70,120,"ac","22%",18]],
 [[70,-24,-10,"s2","50%",0],[100,36,112,"s1","50%",0],[22,76,28,"ac","50%",0]],
 [[58,56,-16,"ac","26%",16],[90,-34,120,"s1","50%",0],[40,60,128,"s2","50%",0]],
 [[84,30,-34,"s1","50%",0],[34,-10,120,"ac","30%",-14],[64,62,118,"s2","50%",0]]
];
const tr=(L,th,en)=>L==="en"?en:th;

/* ---------------------------------------------------------------- สร้างสไลด์ (โครงเดียวกันทั้งหน้าจอและรูปแชร์) */
function badgeMeta(k){ return (typeof BADGES!=="undefined"?BADGES:[]).find(b=>b.k===k)||{e:"🏅",n:k,th:""}; }
const BSn=String.fromCharCode(10);      /* ขึ้นบรรทัดใหม่จริง (เดิมเป็นตัวอักษร backslash+n เลยโผล่เป็นข้อความบนสไลด์คนที่ไม่มีงานส่ง) */
function letterSlides(add,T,lite){
  /* จดหมายจากเบ๊น (ร่างเขียนด้วยภาษาเบ๊น · แก้ถ้อยคำได้ที่ก้อนนี้) */

  const LROWS=[
   [T("วันแรก เบ๊นบอกทุกคนไว้ว่า\nเส้นทางนี้ไม่มีแผนที่\nไม่มีเจ้านาย ไม่มี KPI","On day one I told you all:\nthis path has no map,\nno boss, no KPI."),T("มีเพียงตัวตนกับระบบ\nที่เราสร้างด้วยมือของเราเอง","Only who you are,\nand the system you build with your own hands.")],
   [T("วันนั้น ไม่มีใครบอกได้เลย\nว่าปลายทางของ 90 วันนี้\nจะเป็นอะไร","That day, nobody could say\nwhat the end of these 90 days\nwould be."),T("วันนี้\nคุณเดินมาถึงปลายทางนั้นแล้ว","Today,\nyou've arrived at that end.")],
   [T("99% ของคนในสังคม\nยังตั้งคำถามกับเส้นทางนี้","99% of people\nstill question a path like this."),T("แต่คุณเลือกเดินมัน\nจนครบ 90 วัน","But you chose to walk it\nall 90 days.")],
   [T("ทั้งวันที่มีแรง\nและวันที่แค่อยากนอน\nคุณก็ยังส่งชิ้นต่อไป","On the days with energy,\nand the days you just wanted to sleep,\nyou still shipped the next piece."),T("ไม่มีใครปรบมือให้ทุกชิ้น\nไม่มีใครเห็นทุกครั้งที่คุณเกือบหยุด\nแต่ตัวเลขเห็น และมันไม่เคยโกหก","Nobody clapped for every piece.\nNobody saw every time you almost stopped.\nBut the numbers saw, and they never lie.")],
   [T("เบ๊นเคยบอกว่า\nเบ๊นจะเป็น Friend of the Character\nให้ทุกคน","I once said\nI would be your Friend of the Character,\nfor everyone."),T("เพื่อนที่ไม่ต้องเจอกันทุกวัน\nแต่ทุกครั้งที่ได้คุย\nเรากลับมารู้ว่าเรายังอยู่บนเส้นทางของตัวเอง","A friend you don't have to see every day,\nbut after every talk\nyou remember you're still on your own path.")],
   [T("สำหรับเบ๊น คำว่า LOVE\nสะกดด้วย 4 ตัวอักษร","To me, LOVE is spelled\nwith 4 letters"),T("เวลา 90 วันที่คุณให้กับตัวเอง\nและเส้นทางนี้ทุกวัน\nคือความรักที่ไม่ต้องพูดออกมา","The time you gave yourself\nand this path, every day,\nis a love that needs no words."),"TIME"],
   [T("เบ๊นเคยบอกให้เชื่อใน\nNorth Star ของตัวเอง\nแม้ในวันที่ยังไม่มีหลักฐาน","I asked you to trust\nyour own North Star,\neven on days with no proof."),T("วันนี้คุณมีหลักฐานแล้ว\nทุกชิ้นที่ส่ง คือสัญญาณว่า\nคุณยังอยู่ในเส้นทางของตัวเอง","Today you have proof.\nEvery piece you shipped is a sign\nyou're still on your own path.")],
   [T("ไม่ต้องไปถึงเร็วกว่าใคร\nแค่อย่าลืมว่า\nทำไมคุณถึงเริ่มเดิน","No need to arrive faster than anyone.\nJust never forget\nwhy you started walking."),T("90 วันนี้จบแล้ว\nแต่ North Star ของคุณ\nยังอยู่ตรงนั้น","These 90 days are over,\nbut your North Star is still there.")],
   [T("ขอบคุณนะ\nที่มาเดินด้วยกันตลอด 90 วันนี้\nที่พวกเราลุยกันมา","Thank you\nfor walking with us all 90 days,\nfor everything we pushed through together."),T("ขอบคุณมาก ๆ จริง ๆ\nเป็นช่วงเวลาที่มีความหมายกับผมมากจริง ๆ\n\nผมหวังว่า 90 วันนี้จะช่วยสร้างวันของคุณ 🙂\n— เบ๊น อานันท์ (อจบ)","Thank you, truly.\nThis time has meant so much to me.\n\nI hope these 90 days helped make your day 🙂\n— Benz Arnun")]
  ];
  (lite?[0,1,4,5,7,8].map(i=>LROWS[i]):LROWS).forEach(([h,sub,big],i)=>add("letter"+i,"letter",Object.assign({kick:i===0?T("จดหมายจากเบ๊น","A LETTER FROM BENZ"):"",head:h,lines:[["",sub]]},big?{big}:{})));
}
function slides(W,L){
  if(W.cohortDeck) return cohortSlides(W,L||"th");
  L=L||"th"; const m=W.m, raw=W.raw, role=m.p.role, hs=(typeof houseOf==="function")?houseOf(m.p.house):{name:"",emoji:"",color:"#fff"}, S=[], T=(a,b)=>tr(L,a,b);
  const add=(id,sec,o)=>S.push(Object.assign({id,sec},o));
  const rl=role==="student"?"":(role==="ta"?" · TA":T(" · หัวหน้าโค้ช"," · HEAD COACH"));
  if(!m.n){ add("intro","intro",{kick:"WRAPPED"+rl,head:T("90 วันของ"+BSn+m.p.name,m.p.name+"'s"+BSn+"90 days"),lines:[["💚",T("ขอบคุณที่เดินทางมาด้วยกัน","Thank you for walking together")],["📸",T("ทุกคนมีที่ยืนในรูปหมู่ของรุ่นนี้","Everyone has a place in this class photo")]]}); letterSlides(add,T,true); add("group","group",{kick:T("ทั้งรุ่น","THE WHOLE GANG"),final:true}); return S; }
  add("intro","intro",{kick:"WRAPPED"+rl,head:T(`90 วันของ\n${m.p.name}`,`${m.p.name}'s\n90 days`),unit:T(`บ้าน ${hs.name} ${hs.emoji}`,`House ${hs.name} ${hs.emoji}`),lines:[["👉",T("ไปดูกันว่าคุณสร้างอะไรไว้บ้าง","Let's see what you built.")]],viz:{t:"sprite"}});
  if(m.n>0){
    const lines=[["🗓️",T(`ใน ${m.activeDays} วัน จาก 90 วัน`,`across ${m.activeDays} of 90 days`)]];
    if(role==="student"&&m.topPct<=50) lines.push(["🏆",T(`Top ${m.topPct}% ของรุ่น`,`Top ${m.topPct}% of the cohort`)]);
    if(m.n>=90) lines.push(["🏁",T("ถึงเส้นชัย 90 ชิ้นแล้ว!","You crossed the 90-piece finish line!")]);
    if(m.n<30) lines.push(["🌱",T("ทุกชิ้นคือก้าวที่คนส่วนใหญ่ไม่เคยเริ่ม","Every piece is a step most people never take.")]);
    add("vol","vol",{kick:T("ปริมาณ","YOUR OUTPUT"),head:T("คุณปล่อยคอนเทนต์ไป","You published"),big:m.n,unit:T("ชิ้น","pieces"),lines,sticker:"📤"});
    add("path","path",{kick:T("เส้นทาง","YOUR JOURNEY"),head:T("สัปดาห์ที่แรงที่สุดของคุณ","Your biggest week"),big:m.bestWeek.n,unit:T(`ชิ้น · สัปดาห์ที่ ${m.bestWeek.w}`,`pieces · week ${m.bestWeek.w}`),viz:{t:"strip"},
      lines:[["⚡",T(`วันที่ส่งมากสุด: ${m.bestDay.n} ชิ้น (วันที่ ${m.bestDay.d})`,`Biggest day: ${m.bestDay.n} pieces (day ${m.bestDay.d})`)],["🎬",T(`โพสต์แรกเมื่อ ${fd(m.firstTs,L,true)}`,`First post on ${fd(m.firstTs,L,true)}`)]]});
    if(m.longestStreak>=2||m.weeksTotal>0){
      const l=[]; if(m.weeksTotal) l.push(["🎯",T(`ครบเป้า ${m.weeksHit} จาก ${m.weeksTotal} สัปดาห์`,`Hit your goal in ${m.weeksHit} of ${m.weeksTotal} weeks`)]);
      if(m.maxHitRun>=3) l.push(["🔥",T(`ครบเป้าติดกัน ${m.maxHitRun} สัปดาห์`,`${m.maxHitRun} goal weeks in a row`)]); if(m.perfectWeeks) l.push(["📅",T(`ส่งครบทั้ง 7 วัน ${m.perfectWeeks} สัปดาห์`,`${m.perfectWeeks} perfect weeks (a post every day)`)]);
      add("streak","streak",{kick:T("ความสม่ำเสมอ","CONSISTENCY"),head:T("ส่งติดต่อกันนานที่สุด","Your longest streak"),big:m.longestStreak,unit:T("วันติดต่อกัน","days in a row"),lines:l,sticker:"🔥"});
    }
    const l5=[["📆",T(`วัน${DOW.th[m.topDow]}คือวันของคุณ`,`${DOW.en[m.topDow]} is your day`)]]; if(m.topPlat) l5.push(["📲",T(`แพลตฟอร์มโปรด: ${m.topPlat.k} (${Math.round(m.topPlat.n/m.n*100)}%)`,`Favorite platform: ${m.topPlat.k} (${Math.round(m.topPlat.n/m.n*100)}%)`)]);
    add("rhythm","rhythm",{kick:T("จังหวะ","YOUR RHYTHM"),head:T("คุณส่งงานบ่อยที่สุดตอน","You post most around"),big:String(m.topHour).padStart(2,"0")+":00",unit:"",viz:{t:"hours"},lines:l5});
    if(m.weeksTotal>0){
      const l=[]; if(m.promax) l.push(["💚",T(`รับเป้า PRO MAX 14 ชิ้น ${m.promax} สัปดาห์`,`PRO MAX (14 a week) for ${m.promax} weeks`)]); if(m.laser) l.push(["🔴",T(`รับเป้า LASER FOCUS ${m.laser} สัปดาห์`,`LASER FOCUS for ${m.laser} weeks`)]);
      if(m.revived) l.push(["💀",T("ล้มเป็นกระโหลกแล้วลุกกลับมาทำครบ","Went skull, came back and hit the goal")]); if(!l.length) l.push(["✅",T("เลือกเป้าที่ไหวแล้วทำให้ได้ คือสุดยอดแล้ว","Pick what's doable and do it — that's a win.")]);
      add("goal","goal",{kick:T("เป้าหมาย","YOUR GOALS"),head:T("เป้าที่คุณเลือกบ่อยที่สุด","The goal you picked most"),big:m.favTarget,unit:T("ชิ้นต่อสัปดาห์","pieces a week"),viz:{t:"weeks"},lines:l});
    }
    if(m.damage>0){
      const l=[]; if(m.slain) l.push(["🗡️",T(`ร่วมล้มบอส ${m.slain} ตัว`,`Helped slay ${m.slain} bosses`)]);
      const cr=m.c3+m.c5+m.c10; if(cr) l.push(["🎰",T(`ติดคริติคอล ${cr} ครั้ง (×3: ${m.c3} · ×5: ${m.c5} · ×10: ${m.c10})`,`${cr} critical hits (×3: ${m.c3} · ×5: ${m.c5} · ×10: ${m.c10})`)]);
      add("boss","boss",{kick:T("สนามบอส","BOSS ARENA"),head:T("ดาเมจที่คุณใส่บอส","Damage you dealt"),big:m.damage,unit:T("ดาเมจ","damage"),lines:l,sticker:"🗡️"});
    }
    if(m.duel.fought>0){
      const d=m.duel, rv=d.rival, l=[];
      if(rv&&rv.n>=2) l.push(["🦊",T(`คู่ปรับตลอดกาล: ${rv.name} (${rv.n} ครั้ง)`,`Arch rival: ${rv.name} (${rv.n} duels)`)]); if(d.margin>0) l.push(["💥",T(`ชนะห่างสุด ${d.margin} ชิ้น`,`Biggest win: by ${d.margin} pieces`)]); l.push(["⚔️",T(`ลงดวลทั้งหมด ${d.fought} ครั้ง`,`${d.fought} duels in total`)]);
      add("pvp","pvp",{kick:T("สังเวียนดวล","THE ARENA"),head:T("สถิติดวลของคุณ","Your duel record"),big:`${d.won}-${d.lost}`+(d.draw?`-${d.draw}`:""),unit:T(d.draw?"ชนะ – แพ้ – เสมอ":"ชนะ – แพ้",d.draw?"wins – losses – draws":"wins – losses"),lines:l,sticker:"⚔️"});
    }
    if(m.given+m.recv+m.hearts>0||m.buddies.length){
      const l=[["📣",T(`คุณเชียร์เพื่อน ${m.given} ครั้ง`,`You cheered friends ${m.given} times`)]]; if(m.buddies.length) l.push(["🤝",T(`บัดดี้: ${m.buddies.slice(0,3).map(b=>b.name).join(", ")}`,`Buddies: ${m.buddies.slice(0,3).map(b=>b.name).join(", ")}`)]);
      if(m.hearts) l.push(["💛",T(`ได้กำลังใจจากอาจารย์ ${m.hearts} ครั้ง`,`${m.hearts} Coach's Hearts received`)]); if(m.nSent) l.push(["👉",T(`สะกิดเพื่อนให้ลุก ${m.nSent} ครั้ง`,`You nudged friends ${m.nSent} times`)]);
      add("social","social",{kick:T("เพื่อนร่วมทาง","YOUR PEOPLE"),head:T("มีคนเชียร์คุณ","People cheered for you"),big:m.recv,unit:T("ครั้ง","times"),lines:l,sticker:"💖"});
    }
    if(m.p.house){
      const l=[]; if(m.houseCups) l.push(["🏆",T(`บ้านคุณได้ถ้วย ${m.houseCups} สัปดาห์`,`Your house won the cup ${m.houseCups} times`)]); if(m.kingWeeks.length) l.push(["👑",T(`คุณเป็น King of the Week ${m.kingWeeks.length} สัปดาห์`,`King of the Week × ${m.kingWeeks.length}`)]);
      const th=raw.cohort.topHouse; if(th&&th.house===m.p.house) l.push(["🥇",T("บ้านของคุณคือแชมป์รุ่นนี้","Your house is the cohort champion")]);
      add("house","house",{kick:T(`บ้าน ${hs.name}`,`HOUSE ${hs.name}`),head:role==="student"?T("ส่วนที่คุณมีในบ้าน","Your share of the house"):T("บ้านของคุณ","Your house"),big:role==="student"?`${m.houseShare}%`:hs.emoji,unit:role==="student"?T("ของชิ้นงานทั้งบ้านมาจากคุณ","of the house's output came from you"):hs.name,lines:l,sticker:hs.emoji});
    }
    const bs=m.badges.map(k=>({k,...badgeMeta(k)}));
    if(bs.length>1){
      const rare=bs.map(b=>({b,pct:Math.round((raw._holders[b.k]||0)/Math.max(1,raw._students)*100)})).sort((a,b)=>a.pct-b.pct)[0];
      add("badge","badge",{kick:T("ป้ายรางวัล","YOUR BADGES"),head:T("ป้ายที่คุณปลดล็อก","Badges unlocked"),big:bs.length,unit:T(`จาก ${(typeof BADGES!=="undefined"?BADGES.length:21)} ป้าย`,`of ${(typeof BADGES!=="undefined"?BADGES.length:21)}`),viz:{t:"badges",data:bs},
        lines:rare?[["💎",T(`หายากที่สุดของคุณ: ${rare.b.n}`,`Your rarest: ${rare.b.n}`)],["📊",T(`มีแค่ ${Math.max(1,rare.pct)}% ของรุ่นที่ได้`,`Only ${Math.max(1,rare.pct)}% of the cohort has it`)]]:[]});
    }
    if(role==="student") m.records.forEach(r=>{
      const tie=r.same>1?T(`ร่วมกับอีก ${r.same-1} คน`,`shared with ${r.same-1} other${r.same-1>1?"s":""}`):null, title=L==="en"?r.def.te:r.def.t, val=r.def.fmt?r.def.fmt(r.m,L):fN(Math.abs(r.value)), unit=L==="en"?r.def.ue:r.def.u;
      add("rec_"+r.def.k,"rec",{kick:T(`สถิติเด็ดของรุ่น · ${CATS[r.cat][0]}`,`COHORT RECORD · ${CATS[r.cat][1]}`),head:T("คุณคือ","You are"),big:"#"+r.rank,unit:title,sticker:r.def.e,rec:true,
        lines:[[r.def.e,r.def.fmt?`${unit}: ${val}`:`${val} ${unit}`]].concat(tie?[["🤝",tie]]:[])});
    });
    if(m.style&&role==="student") add("style","style",{kick:T("สไตล์ของคุณ","YOUR STYLE"),head:T("คุณคือสาย","You are a"),big:m.style.e,bigEmoji:true,unit:m.style.n,lines:[["✨",(L==="en"?STYLE_EN:STYLE_TH)[m.style.k]||m.style.th]]});
  }
  const co=raw.cohort, lc=[]; if(co.slain) lc.push(["🗡️",T(`ล้มบอสไปทั้งหมด ${co.slain} ตัว`,`${co.slain} bosses slain`)]); if(co.duels) lc.push(["⚔️",T(`ดวลกัน ${co.duels} ครั้ง`,`${co.duels} duels fought`)]); if(co.crit10) lc.push(["📖",T(`ติดคริ ×10 ไป ${co.crit10} ครั้ง`,`${co.crit10} ×10 crits landed`)]);
  add("cohort","cohort",{kick:T("ทั้งรุ่น","THE COHORT"),head:T("ทั้งรุ่นร่วมกันปล่อย","Together we published"),big:co.pieces,unit:T("ชิ้น","pieces"),lines:lc,sticker:"🌏"});
  add("final","final",{kick:T("สรุป 90 วัน","YOUR 90 DAYS")+rl,head:m.p.name,big:m.tier&&role==="student"?`${m.tier.e} ${m.tier.n}`:"",unit:role==="student"&&m.tier?T("ระดับของคุณ","your tier"):"",lines:[["💚",T("ขอบคุณที่ร่วมเดินทางด้วยกัน 90 วัน","Thanks for the 90 days together.")]],viz:{t:"summary"},final:true});
  letterSlides(add,T,false);
  add("group","group",{kick:T("ทั้งรุ่น","THE WHOLE GANG"),final:true});
  return S;
}

/* ---------------------------------------------------------------- Viewer (สไตล์สตอรี่ เต็มจอแนวตั้ง) */
const CSS=`#wrapOv{position:fixed;inset:0;z-index:400;background:#000;display:flex;align-items:center;justify-content:center}
#wrapOv *{box-sizing:border-box}
.wrapStage{--u:min(1vw,.5625vh);position:relative;width:calc(var(--u)*100);height:calc(var(--u)*177.78);max-width:100vw;max-height:100vh;overflow:hidden;color:#fff;user-select:none;-webkit-user-select:none;touch-action:manipulation;background:#121212;font-weight:500;font-family:"Prompt","IBM Plex Sans Thai",system-ui,sans-serif}
.wrapBars{position:absolute;left:calc(var(--u)*4);right:calc(var(--u)*4);top:calc(var(--u)*3);display:flex;gap:calc(var(--u)*1.1);z-index:8}
.wrapBars i{flex:1;height:calc(var(--u)*1);background:rgba(255,255,255,.35);border-radius:9px;overflow:hidden;position:relative;mix-blend-mode:normal}
.wrapBars i b{position:absolute;inset:0;background:#fff;transform-origin:0 50%;transform:scaleX(0)}
.wrapBars i.done b{transform:scaleX(1)}
.wrapBars i.cur b{animation:wrapFill var(--dur,7s) linear forwards}
.wrapStage.paused .wrapBars i.cur b{animation-play-state:paused}
@keyframes wrapFill{to{transform:scaleX(1)}}
.wCtl{position:absolute;top:calc(var(--u)*6.4);left:calc(var(--u)*4);right:calc(var(--u)*4);display:flex;justify-content:space-between;align-items:center;z-index:9}
.wCtl button,.wLang{border:0;cursor:pointer;color:#fff;background:rgba(0,0,0,.4);backdrop-filter:blur(6px);font-family:inherit;font-weight:700;border-radius:99px;height:calc(var(--u)*8);font-size:calc(var(--u)*3.2);padding:0 calc(var(--u)*3.4)}
.wCtl .x{width:calc(var(--u)*8);padding:0;font-size:calc(var(--u)*3.8)}
.wCtl .r{display:flex;gap:calc(var(--u)*2)}
.wCtl .on{background:#fff;color:#000}
.wrapSlide{position:absolute;inset:0;background:var(--bg);color:var(--fg);overflow:hidden;display:flex;flex-direction:column;justify-content:center;padding:calc(var(--u)*20) calc(var(--u)*8) calc(var(--u)*20);animation:wFade .35s ease both}
@keyframes wFade{from{opacity:0}to{opacity:1}}
.wShapes i{position:absolute;display:block;animation:wDrift 9s ease-in-out infinite alternate}
.wShapes i:nth-child(2){animation-duration:12s;animation-delay:-3s}.wShapes i:nth-child(3){animation-duration:7s;animation-delay:-1s}
@keyframes wDrift{from{transform:translate(0,0) rotate(var(--rot,0deg)) scale(1)}to{transform:translate(calc(var(--u)*-3),calc(var(--u)*4)) rotate(calc(var(--rot,0deg) + 14deg)) scale(1.06)}}
.wRays{position:absolute;left:calc(var(--u)*-30);top:calc(var(--u)*-8);width:calc(var(--u)*160);height:calc(var(--u)*160);border-radius:50%;background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.55) 0 7deg,transparent 7deg 18deg);animation:wSpin 38s linear infinite;opacity:.55;-webkit-mask-image:radial-gradient(circle,#000 0,transparent 62%);mask-image:radial-gradient(circle,#000 0,transparent 62%)}
@keyframes wSpin{to{transform:rotate(360deg)}}
.wSticker{position:absolute;right:calc(var(--u)*6);top:calc(var(--u)*26);font-size:calc(var(--u)*17);transform:rotate(10deg);filter:drop-shadow(0 calc(var(--u)*1) 0 rgba(0,0,0,.25));animation:wPop .8s cubic-bezier(.2,1.5,.4,1) .15s both;z-index:3}
@keyframes wPop{from{transform:scale(.2) rotate(-30deg);opacity:0}to{transform:rotate(10deg)}}
.wInner{position:relative;z-index:4;display:flex;flex-direction:column;gap:calc(var(--u)*3.2);text-align:left}
.wTag{align-self:flex-start;background:var(--fg);color:var(--bg);font-weight:800;font-size:calc(var(--u)*3);letter-spacing:.08em;text-transform:uppercase;padding:calc(var(--u)*1.2) calc(var(--u)*3.2);border-radius:99px;animation:wUp .6s both}
.wHead{margin:0;font-weight:800;font-size:calc(var(--u)*7.6);line-height:1.32;white-space:pre-line;animation:wUp .7s .08s both;word-break:break-word}
.wBigRow{display:flex;flex-direction:column;gap:calc(var(--u)*.6)}
.wBig{font-weight:800;font-size:calc(var(--u)*36);line-height:1.02;letter-spacing:-.02em;animation:wPopBig .8s .18s cubic-bezier(.2,1.4,.4,1) both;word-break:break-word;font-feature-settings:"tnum"}
.wBig.l4{font-size:calc(var(--u)*28)}.wBig.l5{font-size:calc(var(--u)*23)}.wBig.l7{font-size:calc(var(--u)*13.5)}.wBig.emo{font-size:calc(var(--u)*30)}
.wUnit{font-weight:700;font-size:calc(var(--u)*5.6);line-height:1.35;animation:wUp .7s .3s both}
@keyframes wUp{from{opacity:0;transform:translateY(calc(var(--u)*4))}to{opacity:1;transform:none}}
@keyframes wPopBig{from{opacity:0;transform:scale(.6) translateY(calc(var(--u)*3))}to{opacity:1;transform:none}}
.wList{list-style:none;margin:calc(var(--u)*1) 0 0;padding:0;animation:wUp .8s .42s both}
.wList li{display:flex;gap:calc(var(--u)*3);align-items:flex-start;padding:calc(var(--u)*2.1) 0;border-top:calc(var(--u)*.35) solid color-mix(in srgb,var(--fg) 24%,transparent);font-size:calc(var(--u)*4.4);line-height:1.5;font-weight:600}
.wList li b{flex:0 0 calc(var(--u)*6.5);font-weight:400;text-align:center}
.wViz{animation:wUp .8s .3s both}
.wStrip{display:grid;grid-template-columns:repeat(15,1fr);gap:calc(var(--u)*.9);width:100%}
.wStrip i{aspect-ratio:1;border-radius:calc(var(--u)*.7);background:color-mix(in srgb,var(--fg) 16%,transparent)}.wStrip i.on{background:var(--fg);opacity:.55}.wStrip i.on2{background:var(--fg);opacity:.8}.wStrip i.on3{background:var(--fg)}
.wHours{display:flex;align-items:flex-end;gap:calc(var(--u)*.7);height:calc(var(--u)*22);width:100%}.wHours i{flex:1;background:color-mix(in srgb,var(--fg) 32%,transparent);border-radius:calc(var(--u)*.8) calc(var(--u)*.8) 0 0;min-height:calc(var(--u)*.9)}.wHours i.top{background:var(--fg)}
.wWeeks{display:flex;align-items:flex-end;gap:calc(var(--u)*1.8);height:calc(var(--u)*24);width:100%}.wWeeks div{flex:1;display:flex;align-items:flex-end;gap:calc(var(--u)*.5);height:100%}.wWeeks i{flex:1;border-radius:calc(var(--u)*.8) calc(var(--u)*.8) 0 0;background:color-mix(in srgb,var(--fg) 28%,transparent)}.wWeeks i.d{background:var(--fg)}.wWeeks i.d.hit{background:var(--ac);box-shadow:0 0 0 calc(var(--u)*.4) var(--fg)}
.wBadges{display:grid;grid-template-columns:repeat(6,1fr);gap:calc(var(--u)*2);font-size:calc(var(--u)*8);text-align:center}
.wSum{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--u)*2.2)}.wSum div{background:color-mix(in srgb,var(--fg) 12%,transparent);border-radius:calc(var(--u)*3);padding:calc(var(--u)*2.6) calc(var(--u)*3);font-size:calc(var(--u)*3.4);font-weight:600}.wSum b{display:block;font-weight:800;font-size:calc(var(--u)*9);line-height:1.15}
.wSprite{display:flex;justify-content:flex-start;margin:calc(var(--u)*-2) 0}.wSprite .runner{position:relative!important;transform:none!important;width:auto!important}.wSprite svg{width:calc(var(--u)*36)!important;height:auto!important;image-rendering:pixelated;filter:drop-shadow(0 calc(var(--u)*1.4) 0 rgba(0,0,0,.35))}
.wrapStage.wide{width:min(100vw,calc(var(--u)*316.4))}.wrapStage.wide .wBtns{left:auto;right:calc(var(--u)*3);bottom:calc(var(--u)*6);gap:calc(var(--u)*1.4)}.wrapStage.wide .wBtns button{font-size:calc(var(--u)*2.7);height:calc(var(--u)*6.6);padding:0 calc(var(--u)*3)}.wSlide-group::after{content:"";position:absolute;inset:0;background:#fff;opacity:0;animation:wFlash 1.1s ease-out .15s both;pointer-events:none;z-index:3}@keyframes wFlash{0%{opacity:0}12%{opacity:1}100%{opacity:0}}.wPick{position:absolute;inset:0;z-index:20;background:rgba(8,4,24,.93);display:flex;align-items:center;justify-content:center}.wPickIn{width:min(92%,calc(var(--u)*92));display:flex;flex-direction:column;gap:calc(var(--u)*2.4)}.wPickIn h3{margin:0;font-size:calc(var(--u)*4.4);font-weight:800;text-align:center}.wPickRow{display:flex;flex-direction:column;gap:calc(var(--u)*2.4)}.wPickOpt{display:flex;align-items:center;gap:calc(var(--u)*3);padding:calc(var(--u)*2.4);border:calc(var(--u)*.5) solid rgba(255,255,255,.28);border-radius:calc(var(--u)*3);background:rgba(255,255,255,.07);color:#fff;font-family:inherit;text-align:left;cursor:pointer}.wPickOpt:hover{border-color:#ffd23f;background:rgba(255,210,63,.12)}.wPickOpt .th{flex:0 0 auto;width:calc(var(--u)*14);height:calc(var(--u)*24.9);border-radius:calc(var(--u)*1.2);background:#1b0f3d center/cover no-repeat}.wPickOpt .th.w{width:calc(var(--u)*30);height:calc(var(--u)*16.9)}.wPickOpt .tx{display:flex;flex-direction:column;gap:calc(var(--u)*1)}.wPickOpt b{font-size:calc(var(--u)*3.6);font-weight:800}.wPickOpt i{font-style:normal;font-size:calc(var(--u)*3);opacity:.7}.wPickIn .x2{align-self:center;border:0;background:none;color:#fff;opacity:.75;font-family:inherit;font-size:calc(var(--u)*3.4);font-weight:700;padding:calc(var(--u)*1.6) calc(var(--u)*4);cursor:pointer}.wrapStage.letter .wCrowd{object-fit:contain}.wSeg{position:absolute;left:calc(var(--u)*20);top:calc(var(--u)*6.4);z-index:9;display:flex;gap:calc(var(--u)*.8);padding:calc(var(--u)*.9);border-radius:99px;background:rgba(10,4,30,.78);backdrop-filter:blur(6px)}.wSeg button{border:0;background:none;color:#fff;font-family:inherit;font-weight:700;font-size:calc(var(--u)*2.6);padding:calc(var(--u)*1.3) calc(var(--u)*2.8);border-radius:99px;cursor:pointer;opacity:.8}.wSeg button.on{background:#fff;color:#000;opacity:1}.wSlide-group::before{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;background:linear-gradient(180deg,rgba(8,4,24,.6) 0,rgba(8,4,24,0) 15%,rgba(8,4,24,0) 80%,rgba(8,4,24,.8) 100%)}.wrapStage.wide .wSlide-group::before{background:linear-gradient(180deg,rgba(8,4,24,.55) 0,rgba(8,4,24,0) 11%,rgba(8,4,24,0) 90%,rgba(8,4,24,.5) 100%)}
.wSlide-group .wCrowd{animation:wZoom 2.8s cubic-bezier(.16,.8,.2,1) both}@keyframes wZoom{from{transform:scale(1.08)}to{transform:scale(1)}}
.wrapStage.isgroup .wBtns button{white-space:nowrap;font-size:calc(var(--u)*3.3);padding:calc(var(--u)*2.6) calc(var(--u)*1.6);background:rgba(255,255,255,.14);color:#fff;border:calc(var(--u)*.35) solid rgba(255,255,255,.28);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:transform .12s,background .2s;box-shadow:0 calc(var(--u)*.6) calc(var(--u)*2) rgba(0,0,0,.35)}
.wrapStage.isgroup .wBtns button.g{flex:1.35;background:linear-gradient(180deg,#ffe066,#ff9f1c);color:#2a1700;border-color:#fff2b0;box-shadow:0 calc(var(--u)*.8) calc(var(--u)*3) rgba(255,160,20,.5)}
.wrapStage.isgroup .wBtns button:active{transform:scale(.96)}.wrapStage.isgroup .wBtns button:disabled{opacity:.75}
.wrapStage.isgroup .wBtns button.ic2{flex:0 0 auto;width:calc(var(--u)*11);padding:0;font-size:calc(var(--u)*4.4)}
.wrapStage.wide.isgroup .wBtns button.ic2{width:calc(var(--u)*6.6);font-size:calc(var(--u)*3)}
.wSeg .ic{display:inline-block;border:calc(var(--u)*.4) solid currentColor;border-radius:calc(var(--u)*.5);vertical-align:-.28em;margin-right:calc(var(--u)*1.1)}.wSeg .ic.p{width:calc(var(--u)*1.7);height:calc(var(--u)*2.7)}.wSeg .ic.w{width:calc(var(--u)*2.7);height:calc(var(--u)*1.7)}
.wFind{position:absolute;z-index:4;width:calc(var(--u)*13);height:calc(var(--u)*13);transform:translate(-50%,-50%);pointer-events:none}.wFind i{position:absolute;inset:0;border:calc(var(--u)*.7) solid #ffd23f;border-radius:50%;opacity:0;animation:wPulse 1.7s ease-out 1.8s 3 both}.wFind i:nth-child(2){animation-delay:2.3s}
@keyframes wPulse{0%{transform:scale(.35);opacity:.95}100%{transform:scale(1.7);opacity:0}}
.wFindTip{position:absolute;z-index:4;transform:translate(-50%,-135%);background:#ffd23f;color:#2a1700;font-weight:800;font-size:calc(var(--u)*3);padding:calc(var(--u)*1) calc(var(--u)*2.6);border-radius:99px;white-space:nowrap;pointer-events:none;opacity:0;animation:wTip 5.2s ease-out 1.6s both;box-shadow:0 calc(var(--u)*.6) calc(var(--u)*2) rgba(0,0,0,.4)}
@keyframes wTip{0%{opacity:0;transform:translate(-50%,-110%)}12%{opacity:1;transform:translate(-50%,-135%)}80%{opacity:1}100%{opacity:0}}
.wCrowd{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#10081f}.wSlide-group{background:#10081f}.wSlide-letter .wBig{font-size:calc(var(--u)*30);letter-spacing:.12em;color:var(--ac)}.wSlide-letter .wHead{font-size:calc(var(--u)*7.2);line-height:1.4;font-weight:700}.wSlide-letter .wList li b{display:none}.wSlide-letter .wList li span{font-size:calc(var(--u)*5.2);line-height:1.5;font-weight:600;color:var(--ac);white-space:pre-line}.wSlide-final .wHead{font-size:calc(var(--u)*11)}.wSlide-intro .wHead{font-size:calc(var(--u)*12);line-height:1.2}.wSlide-intro .wUnit{font-size:calc(var(--u)*6)}
.wBtns{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*8);bottom:calc(var(--u)*7 + var(--nfy,0px));display:flex;gap:calc(var(--u)*2.4);z-index:9}
.wBtns button{flex:1;font-family:inherit;font-weight:800;font-size:calc(var(--u)*3.8);padding:calc(var(--u)*3) calc(var(--u)*2);border:0;border-radius:99px;cursor:pointer;background:#fff;color:#000}
.wBtns button.g{background:#000;color:#fff}
.wLangScr{position:absolute;inset:0;z-index:10;background:#121212;display:flex;flex-direction:column;justify-content:center;gap:calc(var(--u)*5);padding:0 calc(var(--u)*9);overflow:hidden;animation:wFade .4s both}
.wLangScr .t{font-weight:800;font-size:calc(var(--u)*17);line-height:1.02;letter-spacing:-.03em;background:linear-gradient(90deg,#1ed760,#509bf5 45%,#f037a5);-webkit-background-clip:text;background-clip:text;color:transparent;position:relative;z-index:2}
.wLangScr .s{font-size:calc(var(--u)*4.6);font-weight:600;line-height:1.5;opacity:.9;position:relative;z-index:2}
.wLangScr button{position:relative;z-index:2;font-family:inherit;font-weight:800;font-size:calc(var(--u)*7);padding:calc(var(--u)*5) calc(var(--u)*6);border:0;border-radius:calc(var(--u)*5);cursor:pointer;text-align:left;display:flex;justify-content:space-between;align-items:center;color:#000}
.wLangScr button small{font-size:calc(var(--u)*3.4);font-weight:700;opacity:.7}
.wLangScr .th{background:#1ed760}.wLangScr .en{background:#ffcd3c}
.wLangScr .sh i{position:absolute;display:block;border-radius:50%}
.wPrev{position:absolute;left:calc(var(--u)*2);bottom:calc(var(--u)*-0.5);z-index:11;font-size:calc(var(--u)*2.7);background:rgba(0,0,0,.72);padding:calc(var(--u)*1.2) calc(var(--u)*2.2);border-radius:calc(var(--u)*1.6) calc(var(--u)*1.6) 0 0;display:flex;gap:calc(var(--u)*1.4);align-items:center;max-width:calc(var(--u)*96)}
.wPrev select{font-size:calc(var(--u)*2.7);max-width:calc(var(--u)*50);background:#222;color:#fff;border:1px solid #555;border-radius:6px}
@media (prefers-reduced-motion:reduce){.wrapSlide *,.wShapes i,.wRays,.wSticker{animation:none!important}.wrapBars i.cur b{animation-duration:0s}}`;
let ST=null;
function injectCss(){
  if(!document.getElementById("wrapFont")){ const l=document.createElement("link"); l.id="wrapFont"; l.rel="stylesheet"; l.href="https://fonts.googleapis.com/css2?family=Prompt:wght@400;500;600;700;800&display=swap"; document.head.appendChild(l); }
  if(document.getElementById("wrapCss")) return; const s=document.createElement("style"); s.id="wrapCss"; s.textContent=CSS; document.head.appendChild(s);
}
function esc(t){ return String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }
function bigCls(b){ const n=String(b).length; return n<=3?"":n===4?"l4":n===5?"l5":"l7"; }
function vizHTML(sl,W){
  const m=W.m, v=sl.viz; if(!v) return "";
  if(v.t==="sprite"){ const r=(typeof S!=="undefined"?S.runners:[]).find(x=>x.id===m.id); if(r&&typeof runnerBox==="function") return `<div class="wSprite">${runnerBox(avOf(r),6,"normal")}</div>`; return ""; }
  if(v.t==="strip"){ const t=W.raw.today, cells=[]; for(let d=1; d<=90; d++){ const n=m.days[d]||0; cells.push(`<i class="${d>t?"":n>=3?"on3":n===2?"on2":n?"on":""}"></i>`); } return `<div class="wViz"><div class="wStrip">${cells.join("")}</div></div>`; }
  if(v.t==="hours"){ const mx=Math.max(1,...m.hours); return `<div class="wViz"><div class="wHours">${m.hours.map((h,i)=>`<i class="${i===m.topHour?"top":""}" style="height:${Math.max(4,h/mx*100)}%"></i>`).join("")}</div></div>`; }
  if(v.t==="weeks"){ const mx=Math.max(1,...m.wk.map(x=>Math.max(x.t,x.done))); return `<div class="wViz"><div class="wWeeks">${m.wk.map(x=>`<div><i style="height:${x.t/mx*100}%"></i><i class="d ${x.hit?"hit":""}" style="height:${Math.max(3,x.done/mx*100)}%"></i></div>`).join("")}</div></div>`; }
  if(v.t==="lineup"){ const rs=(typeof S!=="undefined"?S.runners:[]), land=!!(ST&&ST.stage&&ST.stage.classList.contains("land"));
    const u=land?Math.min(innerWidth/316.4,innerHeight/177.78):Math.min(innerWidth/100,innerHeight/177.78), px=Math.max(3,Math.round(u*(land?1.5:0.85)));
    const box=id=>{ const r=rs.find(x=>x.id===id); return (r&&typeof runnerBox==="function")?runnerBox(avOf(r),px,"normal"):`<span style="font-size:${px*16}px;line-height:1">🧍</span>`; };
    return `<div class="wViz wLine"><div class="wLineUp">${v.ids.map((id,i)=>`<div class="sus"><div class="sp">${box(id)}</div><b>${i+1}</b></div>`).join("")}</div>${v.cap?`<div class="wLineCap">${esc(v.cap)}</div>`:""}</div>`; }
  if(v.t==="bars"){ const mx=Math.max(1,...v.data); return `<div class="wViz"><div class="wHours" style="gap:calc(var(--u)*${v.data.length>40?.25:.7})">${v.data.map((h,i)=>`<i class="${i===v.top?"top":""}" style="height:${Math.max(4,h/mx*100)}%"></i>`).join("")}</div></div>`; }
  if(v.t==="badges") return `<div class="wViz"><div class="wBadges">${v.data.slice(0,18).map(b=>`<span>${b.e}</span>`).join("")}</div></div>`;
  if(v.t==="summary"){ const L=W.L, cells=[[tr(L,"ชิ้นรวม","pieces"),m.n],[tr(L,"วันที่ส่ง","active days"),m.activeDays],[tr(L,"streak สูงสุด","best streak"),m.longestStreak],[tr(L,"ครบเป้า","goals hit"),m.weeksTotal?`${m.weeksHit}/${m.weeksTotal}`:"—"]];
    return `<div class="wViz"><div class="wSum">${cells.map(([l,x])=>`<div><b>${x}</b>${l}</div>`).join("")}</div><div class="wBadges" style="grid-template-columns:repeat(8,1fr);font-size:calc(var(--u)*5.6);margin-top:calc(var(--u)*3)">${m.badges.slice(0,16).map(k=>`<span>${badgeMeta(k).e}</span>`).join("")}</div></div>`; }
  return "";
}
function shapesHTML(sl,idx){
  const p=PAL[sl.sec]||PAL.intro, pre=SHAPES[idx%SHAPES.length];
  return (sl.rec?`<div class="wRays"></div>`:"")+`<div class="wShapes">${pre.map(([w,x,y,c,r,rot])=>`<i style="--rot:${rot}deg;width:calc(var(--u)*${w});height:calc(var(--u)*${w});left:calc(var(--u)*${x});top:calc(var(--u)*${y});border-radius:${r};background:${p[c]};opacity:${c==="ac"?.9:1};transform:rotate(${rot}deg)"></i>`).join("")}</div>`;
}
function slideHTML(sl,W,idx){
  if(sl.sec==="group") return `<div class="wrapSlide wSlide-group" style="--bg:#10081f;--fg:#fff;--ac:#ffd23f"><img class="wCrowd" alt=""></div>`;
  const p=PAL[sl.sec]||PAL.intro, vz=vizHTML(sl,W), bigIsSprite=sl.viz&&sl.viz.t==="sprite";
  const big=(sl.big!==undefined&&sl.big!=="")?`<div class="wBig ${sl.bigEmoji?"emo":bigCls(sl.big)}" data-count="${typeof sl.big==="number"?sl.big:""}">${esc(sl.big)}</div>`:"";
  return `<div class="wrapSlide wSlide-${sl.sec}${sl.final?" wSlide-final":""}" style="--bg:${p.bg};--fg:${p.fg};--ac:${p.ac}">
    ${shapesHTML(sl,idx)}${sl.sticker?`<div class="wSticker">${sl.sticker}</div>`:""}
    <div class="wInner">
      <div class="wTag">${esc(sl.kick||"")}</div>
      ${bigIsSprite?vz:""}
      <h2 class="wHead">${esc(sl.head||"")}</h2>
      ${(big||sl.unit)?`<div class="wBigRow">${big}${sl.unit?`<div class="wUnit">${esc(sl.unit)}</div>`:""}</div>`:""}
      ${bigIsSprite?"":vz}
      ${sl.lines&&sl.lines.length?`<ul class="wList">${sl.lines.map(([e,t])=>`<li><b>${e}</b><span>${esc(t)}</span></li>`).join("")}</ul>`:""}
    </div>
  </div>`;
}
function countUp(el){ const to=+el.dataset.count; if(!to||to<10||matchMedia("(prefers-reduced-motion:reduce)").matches) return; const t0=performance.now(), dur=900; const f=t=>{ const k=Math.min(1,(t-t0)/dur), e=1-Math.pow(1-k,3); el.textContent=Math.round(to*e).toLocaleString("en-US"); if(k<1&&ST&&el.isConnected) requestAnimationFrame(f); else el.textContent=to.toLocaleString("en-US"); }; requestAnimationFrame(f); }
function ctlHTML(){ return `<div class="wCtl"><button data-w="prev">‹ ${tr(ST.lang||"th","ย้อน","Back")}</button><div class="r">${musUrl()?`<button class="wl" data-w="mus" aria-label="music">${MUS.on?"🔊":"🔇"}</button>`:""}<button class="wl ${ST.lang==="th"?"on":""}" data-w="lang" data-l="th">TH</button><button class="wl ${ST.lang==="en"?"on":""}" data-w="lang" data-l="en">EN</button><button class="x" data-w="close" aria-label="close">✕</button></div></div>`; }
function langScreen(){
  const dots=[["#1ed760",90,48,-14],["#7b2ff7",52,-22,122],["#f037a5",24,70,112]].map(([c,w,x,y])=>`<i style="background:${c};width:calc(var(--u)*${w});height:calc(var(--u)*${w});left:calc(var(--u)*${x});top:calc(var(--u)*${y});opacity:.95"></i>`).join("");
  return `<div class="wLangScr"><div class="sh">${dots}</div><div class="t">YOUR 90<br>DAYS,<br>WRAPPED.</div><div class="s">เลือกเวอร์ชันที่อยากดู<br>Choose your version</div><button class="th" data-w="pick" data-l="th"><span>ภาษาไทย</span><small>TH</small></button><button class="en" data-w="pick" data-l="en"><span>English</span><small>EN</small></button></div>`;
}
function show(i){
  if(!ST||!ST.lang) return; ST.i=Math.max(0,Math.min(ST.slides.length-1,i)); const stage=ST.stage, sl=ST.slides[ST.i];
  stage.querySelectorAll(".wrapSlide").forEach(e=>e.remove()); stage.insertAdjacentHTML("afterbegin",slideHTML(sl,ST.W,ST.i));
  stage.querySelectorAll(".wBig[data-count]").forEach(countUp);
  const bars=stage.querySelectorAll(".wrapBars i"); bars.forEach((b,k)=>{ b.className=k<ST.i?"done":k===ST.i?"cur":""; const cur=b.querySelector("b"); if(k===ST.i){ cur.style.animation="none"; void cur.offsetWidth; cur.style.animation=""; } });
  musLevel(sl.final||sl.sec==="letter"||sl.sec==="group"); stage.classList.toggle("isgroup",sl.sec==="group"); stage.classList.toggle("wide",sl.sec==="group"&&gWide()&&isWide()); stage.classList.toggle("letter",sl.sec==="group"&&gWide()&&!isWide()); stage.querySelectorAll(".wSeg").forEach(e=>e.remove()); if(sl.sec==="group"){ stage.insertAdjacentHTML("beforeend",'<div class="wSeg"><button data-w="gm" data-m="p" class="'+(!gWide()?"on":"")+'"><i class="ic p"></i>'+tr(ST.lang,"แนวตั้ง","Portrait")+'</button><button data-w="gm" data-m="w" class="'+(gWide()?"on":"")+'"><i class="ic w"></i>'+tr(ST.lang,"แนวนอน","Landscape")+'</button></div>'); const im=stage.querySelector(".wCrowd"), L0=ST.lang; crowdFor(ST.W,L0,gWide()).then(cv=>{ if(ST&&im&&im.isConnected){ im.src=cv.toDataURL("image/jpeg",0.92); } }); } stage.style.setProperty("--dur",(sl.final||ST.W.noAuto?3600:sl.sec==="letter"?10:7)+"s"); clearTimeout(ST.timer); ST.timer=null;
  if(!sl.final && !ST.W.noAuto) ST.timer=setTimeout(()=>{ if(!ST.hold) show(ST.i+1); },sl.sec==="letter"?10000:7000);
  stage.querySelector(".wBtns").innerHTML=sl.sec==="group"?`<button class="g" data-w="shareGroup">${tr(ST.lang,"📸 บันทึก / แชร์","📸 Save / share")}</button><button class="ic2" data-w="copyCap" aria-label="${tr(ST.lang,"คัดลอกแคปชัน","Copy caption")}">📋</button>${ST.slides.some(x=>x.id==="final")?`<button data-w="shareAll">${tr(ST.lang,"💾 การ์ดของฉัน","💾 My card")}</button>`:""}`:sl.final?`<button class="g" data-w="share">${tr(ST.lang,"📸 แชร์สไลด์นี้","📸 Share this slide")}</button><button data-w="shareAll">${tr(ST.lang,"💾 เซฟการ์ดสรุป","💾 Save summary card")}</button>`:`<button class="g" data-w="share">${tr(ST.lang,"📸 แชร์สไลด์นี้","📸 Share this slide")}</button>`;
}
function setLang(L,keep){
  ST.lang=L; ST.W.L=L; ST.slides=slides(ST.W,L); const stage=ST.stage; const ls=stage.querySelector(".wLangScr"); if(ls) ls.remove();
  stage.querySelector(".wCtl").outerHTML=ctlHTML(); stage.querySelector(".wrapBars").innerHTML=ST.slides.map(()=>`<i><b></b></i>`).join(""); stage.querySelector(".wrapBars").style.display="";
  musStart(); show(keep?ST.i:0);
}
/* ---------------------------------------------------------------- ข้อมูลจริง: serialize / อ่านกลับ / ดึงทั้งรุ่น / อัปโหลด */
const KEEP=["id","n","activeDays","days","hours","dow","topHour","topDow","topPlat","platN","bestDay","bestWeek","longestStreak","perfectWeeks","wk","weeksHit","weeksTotal","maxHitRun","revived","laser","promax","favTarget","damage","fb","lh","slain","c3","c5","c10","given","recv","nSent","nRecv","buddies","buddyBest","hearts","houseCups","kingWeeks","houseShare","badges","topPct","firstTs","lastTs","t30","t90","c","score","exact","swing","holiday","views","kudos"];
function serialize(m,all){
  const D={}; KEEP.forEach(k=>{ D[k]=m[k]; });
  D.p={id:m.p.id,name:m.p.name,handle:m.p.handle,role:m.p.role,house:m.p.house,color:m.p.color};
  const d=m.duel; D.duel={fought:d.fought,won:d.won,lost:d.lost,draw:d.draw,done:d.done,challenged:d.challenged,margin:d.margin,rival:d.rival};
  D.style=m.style?{k:m.style.k,e:m.style.e,n:m.style.n,th:m.style.th}:null; D.tier=m.tier;
  D.records=m.records.map(r=>({k:r.def.k,value:r.value,rank:r.rank,same:r.same}));
  D.cohort=all.raw.cohort; D.holders=all.raw._holders; D.students=all.raw._students; D.today=all.raw.today; D.v=1;
  return D;
}
function wFromD(D){
  const m=Object.assign({},D); m.records=(D.records||[]).map(r=>{ const def=RECS.find(x=>x.k===r.k); return def?{def,value:r.value,rank:r.rank,same:r.same,cat:def.cat,m}:null; }).filter(Boolean);
  return {m,P:{},raw:{today:D.today,cohort:D.cohort,_holders:D.holders,_students:D.students},hideNames:false,L:"th"};
}
async function pageAll(make){ let out=[],from=0; for(;;){ const r=await make(from,from+999); if(r.error) throw new Error(r.error.message); const d=r.data||[]; out=out.concat(d); if(d.length<1000) break; from+=1000; } return out; }
async function gatherLive(sb,prog){
  const say=t=>{ if(prog) prog(t); }, tbl=(t,cols,ord)=>pageAll((a,b)=>{ let q=sb.from(t).select(cols); if(ord) q=q.order(ord); return q.range(a,b); });
  say("สถานะรุ่น…"); const cr=await sb.rpc("cohort_status"); if(cr.error) throw new Error(cr.error.message); const cs=Array.isArray(cr.data)?cr.data[0]:cr.data;
  const today=Math.min(90,N(cs.day_index)), vac=new Set(); if(cs.vacation_from_day!=null&&cs.vacation_to_day!=null) for(let d=N(cs.vacation_from_day); d<=N(cs.vacation_to_day); d++) vac.add(d);
  say("รายชื่อ…"); const board=await tbl("v_leaderboard","id,name,handle,color,role,house_id,avatar","id");
  const people=board.map(b=>({id:b.id,name:b.name,handle:b.handle,color:b.color,av:b.avatar||{},house:b.house_id||0,role:b.role==="coach"?(b.house_id?"ta":"head"):"student",pledges:{}})); const byId={}; people.forEach(p=>{ byId[p.id]=p; });
  say("เป้ารายสัปดาห์…"); (await tbl("pledges","profile_id,week_no,target","profile_id")).forEach(x=>{ if(byId[x.profile_id]) byId[x.profile_id].pledges[x.week_no]=x.target; });
  say("งานที่นับ…"); const subs=(await tbl("v_counted","id,profile_id,day_index,created_at,platform","id")).map(x=>({pid:x.profile_id,day:x.day_index,ts:Date.parse(x.created_at),plat:x.platform||"?",note:"",crit:1}));
  say("บอสและคริ…"); const bosses=await tbl("v_boss_progress","*"), bossHits=await tbl("v_boss_hits","*"), crit=(await tbl("v_crit_log","boss_id,profile_id,crit")).map(c=>({pid:c.profile_id,crit:+c.crit,boss:c.boss_id}));
  say("ดวล…"); const duels=(await tbl("v_duels","*")).map(x=>({a:x.challenger,b:x.opponent,status:x.status,winner:x.winner,sa:N(x.challenger_score),sb:N(x.opponent_score)}));
  say("เชียร์/สะกิด…"); const cheers=(await tbl("cheers","from_id,to_id,day_index","id")).map(c=>({from:c.from_id,to:c.to_id,day:c.day_index})), nudges=(await tbl("nudges","from_id,to_id","id")).map(n=>({from:n.from_id,to:n.to_id}));
  say("บัดดี้…"); const bd=await tbl("v_buddies","a,b,best,status"); const buddies=bd.filter(b=>b.status==="active").map(b=>({a:b.a,b:b.b,best:N(b.best)}));
  say("King/ถ้วย…"); const kings=(await tbl("v_week_kings","*")).concat(await tbl("v_week_ta_kings","*")), cups=await tbl("v_house_cup","*"); let houseWeeks=[]; try{ houseWeeks=await tbl("v_house_week","*"); }catch(e){}
  say("กำลังใจ/KUDOS…"); const heartN={}, kudos={}, reach={}; (await tbl("v_coach_heart_counts","profile_id,n")).forEach(x=>{ heartN[x.profile_id]=N(x.n); }); (await tbl("v_kudos","profile_id,n")).forEach(x=>{ kudos[x.profile_id]=N(x.n); }); (await tbl("v_reach","profile_id,total_views")).forEach(x=>{ reach[x.profile_id]=N(x.total_views); });
  return {preview:false,synthetic:false,people,subs,today,curWeek:wk(today),final:today>=90,bosses,bossHits,critLog:crit,duels,cheers,nudges,buddies,kings,cups,houseWeeks,kudos,reach,heartN,vacDays:vac,heartsSent:0};
}
async function buildAndUpload(sb,prog){
  const raw=await gatherLive(sb,prog); if(prog) prog("คำนวณสถิติทั้งรุ่น…"); const all=build(raw);
  const rows=all.M.filter(m=>m.n>0||m.p.role!=="student").map(m=>({pid:m.id,data:serialize(m,all)})); let done=0;
  for(let i=0;i<rows.length;i+=15){ const chunk=rows.slice(i,i+15), r=await sb.rpc("wrapped_put",{rows:chunk}); if(r.error) throw new Error(r.error.message); done+=chunk.length; if(prog) prog("อัปโหลด "+done+"/"+rows.length); }
  return {uploaded:rows.length, people:all.M.length, students:raw.cohort.students, pieces:raw.cohort.pieces, withRecords:all.M.filter(m=>m.records.length).length};
}

/* ---------------------------------------------------------------- เปิดดู */
/* ---------------------------------------------------------------- เพลงประกอบ (ตั้ง WRAPPED_BGM_URL ใน config.js · ว่าง = เงียบ)
   เริ่มตอนนักเรียนกดเลือกภาษา (ต้องมีการแตะก่อนเบราว์เซอร์ถึงจะยอมให้เล่นเสียง) · หยุดเพลงปกติของเว็บระหว่างดู แล้วเปิดกลับตอนปิด · สไลด์สุดท้ายเสียงฟูขึ้นเบา ๆ */
const MUS={a:null,on:true,site:false,_f:null};
const musUrl=()=>String((window.CFG&&window.CFG.WRAPPED_BGM_URL)||"");
function musFade(to,ms,done){ const a=MUS.a; if(!a) return; clearInterval(MUS._f); const from=a.volume, steps=Math.max(1,Math.round((ms||1500)/50)); let i=0;
  MUS._f=setInterval(()=>{ i++; a.volume=Math.max(0,Math.min(1,from+(to-from)*(i/steps))); if(i>=steps){ clearInterval(MUS._f); if(done) done(); } },50); }
const musBase=()=>{ const v=+(window.CFG&&window.CFG.WRAPPED_BGM_VOLUME); return v>0&&v<=1?v:0.2; };
function musLevel(fin){ const a=MUS.a; if(a&&MUS.on&&!a.paused) musFade(Math.min(1,musBase()*(fin?1.5:1)),fin?2600:1200); }
function musBtns(){ if(!ST) return; ST.stage.querySelectorAll('[data-w="mus"]').forEach(b=>{ b.textContent=MUS.on?"🔊":"🔇"; }); }
function musStart(){
  const url=musUrl(); if(!url||MUS.a) return;
  try{ if(typeof BGM!=="undefined"&&BGM.a&&!BGM.a.paused){ MUS.site=true; BGM.a.pause(); } }catch(e){}
  const a=new Audio(url); a.loop=true; a.volume=0; MUS.a=a;
  a.addEventListener("error",()=>{ if(MUS.a===a){ MUS.a=null; MUS.on=false; musBtns(); } });
  if(MUS.on) a.play().then(()=>musLevel(ST&&ST.slides[ST.i]&&ST.slides[ST.i].final)).catch(()=>{});
}
function musToggle(){
  MUS.on=!MUS.on; musBtns();
  if(!MUS.a){ if(MUS.on) musStart(); return; }
  if(MUS.on){ MUS.a.play().then(()=>musLevel(ST&&ST.slides[ST.i]&&ST.slides[ST.i].final)).catch(()=>{}); }
  else musFade(0,500,()=>{ if(MUS.a) MUS.a.pause(); });
}
function musStop(){
  const a=MUS.a; MUS.a=null; clearInterval(MUS._f);
  if(a){ const t0=a.volume; let i=0; const f=setInterval(()=>{ i++; a.volume=Math.max(0,t0*(1-i/12)); if(i>=12){ clearInterval(f); a.pause(); a.src=""; } },50); }
  if(MUS.site){ MUS.site=false; try{ if(BGM.on&&BGM.a) BGM.a.play().catch(()=>{}); }catch(e){} }
}
function open(who){
  injectCss();
  if(typeof DB!=="undefined" && DB.mode==="live") return openLive(who);
  return ensureAll().then(all=>{
    const ppl=all.M.slice().sort((a,b)=>b.n-a.n); let m=all.P[who]||ppl.find(x=>x.p.name===who);
    if(!m){ const me=(typeof meId==="function")?meId():null; m=(me&&all.P[me]&&all.P[me].n>0)?all.P[me]:ppl.find(x=>x.p.role==="student"&&x.records.length>=2)||ppl[0]; }
    const mk=mm=>({m:mm,P:all.P,raw:all.raw,hideNames:false,L:"th"});
    mountW(mk(m),{picker:{cur:m.id,note:"พรีวิว"+(all.raw.synthetic?" (ข้อมูลตัวอย่าง)":""),list:ppl.map(x=>({id:x.id,label:x.p.name+" · "+(x.p.role==="student"?"นักเรียน":x.p.role==="ta"?"TA":"โค้ช")+" · "+x.n+" ชิ้น · สถิติเด็ด "+x.records.length})),load:async id=>mk(all.P[id])}});
  });
}
async function openLive(pid){
  const sb=DB._sb(), head=((await sb.rpc("is_head_coach")).data===true), tst=t=>{ if(typeof toast==="function") toast(t); };
  const getW=async id=>{ const r=(head&&id)?await sb.rpc("wrapped_for",{pid:id}):await sb.rpc("wrapped_me"); if(r.error) throw new Error(r.error.message); const x=r.data||{};
    if(!head&&!x.open) return {closed:true}; if(!x.data) return {empty:true}; return wFromD(x.data); };
  const me=(typeof meId==="function")?meId():null, id0=pid||(head?me:null), W=await getW(id0);
  if(W.closed){ tst("Wrapped ยังไม่เปิด"); return; }
  if(W.empty&&!head){ const r0=(typeof meR==="function")?meR():null, nm=(r0&&r0.name)||"", W0={m:{id:me,n:0,p:{name:nm,role:"student",house:(r0&&r0.house)||0},days:[],hours:[],badges:[],records:[],wk:[]},P:{},raw:{today:(typeof curDay==="function"?curDay():90),cohort:{}},hideNames:false,L:"th"}; mountW(W0,{}); return; }
  const opt={}; if(head){ const rs=(typeof S!=="undefined"?S.runners:[]).slice().sort((a,b)=>N(b.st&&b.st.contents)-N(a.st&&a.st.contents));
    opt.picker={cur:id0,note:"พรีวิวโค้ช",list:rs.map(r=>({id:r.id,label:r.name+" · "+(r.role==="coach"?(r.house?"TA":"โค้ช"):"นักเรียน")+" · "+N(r.st&&r.st.contents)+" ชิ้น"})),
      load:async id=>{ const w=await getW(id); if(w.empty){ tst("คนนี้ไม่มีข้อมูล Wrapped (ไม่เคยส่ง หรือยังไม่ได้กดคำนวณ)"); return null; } return w; }}; }
  if(W.empty) tst("ยังไม่มีข้อมูลของคุณ · เลือกคนอื่นจากรายชื่อ หรือกดคำนวณในหน้า admin ก่อน");
  mountW(W.empty?null:W,opt);
}
/* ---------------------------------------------------------------- 🌏 WRAPPED ของทั้งรุ่น (Benz 25 พ.ย.)
   หัวหน้าโค้ชเปิดโชว์ในไลฟ์: สถิติภาพรวมของทั้งเกม · คิดสดจากฐานข้อมูลตอนกด (ไม่ต้องอัปโหลด) · ไม่เลื่อนเอง กด/ลูกศรเพื่อไปต่อ */
function cohortAgg(all){
  const raw=all.raw, fin=(typeof FINISH!=="undefined"?FINISH:90), stu=all.M.filter(m=>m.p.role==="student"&&m.n>0), A={stu, n:sum(stu.map(m=>m.n))};
  const hours=Array(24).fill(0), dow=Array(7).fill(0), days={}, weeks={}, plats={}, house={};
  stu.forEach(m=>{ (m.hours||[]).forEach((v,i)=>{ hours[i]+=N(v); }); (m.dow||[]).forEach((v,i)=>{ dow[i]+=N(v); });
    Object.entries(m.days||{}).forEach(([d,v])=>{ days[d]=(days[d]||0)+v; }); Object.entries(m.weeksDone||{}).forEach(([w,v])=>{ weeks[w]=(weeks[w]||0)+v; });
    Object.entries(m.plats||{}).forEach(([k,v])=>{ plats[k]=(plats[k]||0)+v; }); house[m.p.house]=(house[m.p.house]||0)+m.n; });
  const top=o=>Object.entries(o).sort((a,b)=>b[1]-a[1])[0]||null, bd=top(days), bw=top(weeks);
  A.hours=hours; A.topHour=hours.indexOf(Math.max(...hours)); A.topDow=dow.indexOf(Math.max(...dow));
  A.plats=Object.entries(plats).sort((a,b)=>b[1]-a[1]); A.house=Object.entries(house).sort((a,b)=>b[1]-a[1]);
  A.bestDay=bd?{d:+bd[0],n:bd[1]}:{d:0,n:0}; A.bestWeek=bw?{w:+bw[0],n:bw[1]}:{w:0,n:0};
  A.lastDay=Math.min(90,Math.max(1,N(raw.today)||90,...Object.keys(days).map(Number).filter(d=>d<=90)));
  A.dayArr=[]; for(let d=1; d<=A.lastDay; d++) A.dayArr.push(days[d]||0);
  const lw=Math.max(1,...Object.keys(weeks).map(Number)); A.weekArr=[]; for(let w=1; w<=lw; w++) A.weekArr.push(weeks[w]||0);
  A.activeDays=A.dayArr.filter(Boolean).length; A.fin=stu.filter(m=>m.n>=fin).length; A.finN=fin;
  A.late=sum(stu.map(m=>N(m.c&&m.c.late))); A.maxStreak=Math.max(0,...stu.map(m=>N(m.longestStreak))); A.streak7=stu.filter(m=>N(m.longestStreak)>=7).length;
  A.perfect=sum(stu.map(m=>N(m.perfectWeeks))); A.weeksHit=sum(stu.map(m=>N(m.weeksHit))); A.promax=stu.filter(m=>N(m.promax)>0).length; A.laser=stu.filter(m=>N(m.laser)>0).length; A.revived=stu.filter(m=>m.revived).length;
  A.damage=sum(all.M.map(m=>N(m.damage))); A.c3=sum(all.M.map(m=>N(m.c3))); A.c5=sum(all.M.map(m=>N(m.c5))); A.c10=sum(all.M.map(m=>N(m.c10)));
  A.bosses=(raw.bosses||[]).length; A.slain=(raw.bosses||[]).filter(b=>N(b.damage)>=N(b.hp)).length;
  A.duels=(raw.duels||[]).length; A.cheers=(raw.cheers||[]).length; A.nudges=(raw.nudges||[]).length; A.buddies=(raw.buddies||[]).length; A.hearts=sum(stu.map(m=>N(m.hearts)));
  return A;
}
function cohortSlides(W,L){
  /* Wrapped ของ อจบ. = ชุดแซว Top ของรุ่น (Benz 25 พ.ย.): หน้าละ 1 ตำแหน่ง โชว์ 3 อันดับแรก · ตำแหน่งที่ไม่มีข้อมูลข้ามเอง */
  const A=W.agg, raw=W.raw, stu=A.stu, S=[], T=(a,b)=>tr(L,a,b), nf=n=>Number(n||0).toLocaleString("en-US"), md=["🥇","🥈","🥉"];
  const add=(id,sec,o)=>S.push(Object.assign({id,sec},o)), hn=id=>{ const h=(typeof houseOf==="function")?houseOf(+id):{name:"",emoji:""}; return (h.emoji?h.emoji+" ":"")+h.name; };
  const rank=(f,k,pool)=>(pool||stu).map(m=>({m,v:N(f(m))})).filter(x=>x.v>0).sort((x,y)=>y.v-x.v||y.m.n-x.m.n).slice(0,k||3);
  /* หน้าตำแหน่ง: ตัวเลขใหญ่ = สถิติของอันดับ 1 · รายชื่อ 3 อันดับ */
  const award=(id,sec,kick,head,unit,list,fmt,sticker)=>{ if(!list.length) return; add(id,sec,{kick,head,big:list[0].v,unit,sticker,lines:list.map((x,i)=>[md[i]||"▫️",`${x.m.p.name} · ${fmt(x)}`])}); };
  if(!stu.length){ add("intro","intro",{kick:"WRAPPED",head:"OPB GANG #4",lines:[["🌱",T("ยังไม่มีสถิติของรุ่นนี้","No cohort stats yet")]]}); add("group","group",{kick:T("ทั้งรุ่น","THE WHOLE GANG"),final:true}); return S; }
  /* 1 หน้าปก: ผู้ต้องสงสัยยืนเรียงแถวเป็นเงาดำ (อันดับ 1 ของแต่ละตำแหน่ง · ยังไม่เฉลยชื่อ) */
  { const chC={}; (raw.duels||[]).forEach(x=>{ chC[x.a]=(chC[x.a]||0)+1; }); const ids=[];
    [m=>chC[m.id], m=>m.c&&m.c.early, m=>m.c&&m.c.late, m=>m.c&&m.c.lastMin, m=>m.damage, m=>m.n, m=>m.longestStreak, m=>m.given].forEach(f=>{ const t=rank(f,3).find(x=>!ids.includes(x.m.id)); if(t&&ids.length<5) ids.push(t.m.id); });
    add("c-intro","intro",{kick:T("WRAPPED · อจบ.","WRAPPED · HEAD COACH"),head:T("90 วันของ\nOPB GANG #4","90 days of\nOPB GANG #4"),unit:T(`ฉบับ อจบ. ขอแซว · ${nf(stu.length)} คนโดนหมด`,`The roast edition · all ${nf(stu.length)} of you`),
      viz:{t:"lineup",ids,cap:T("ผู้ต้องสงสัยชุดแรกของคืนนี้ · ใครเป็นใคร เดี๋ยวรู้กัน","Tonight's first suspects. You'll find out who's who.")}}); }
  /* 2 */ add("c-vol","vol",{kick:T("ทั้งรุ่น","THE COHORT"),head:T("ทั้งรุ่นร่วมกันปล่อยคอนเทนต์","Together we published"),big:A.n,unit:T("ชิ้น","pieces"),sticker:"📤",viz:{t:"bars",data:A.dayArr,top:A.bestDay.d-1},
    lines:[["📅",T(`เฉลี่ยวันละ ${nf(Math.round(A.n/A.lastDay))} ชิ้น · วันที่พีคสุดคือวันที่ ${A.bestDay.d} (${nf(A.bestDay.n)} ชิ้น)`,`${nf(Math.round(A.n/A.lastDay))} a day · peak on day ${A.bestDay.d} (${nf(A.bestDay.n)})`)],
      ["🏁",T(`ถึงเส้นชัย ${A.finN} ชิ้นแล้ว ${nf(A.fin)} คน`,`${nf(A.fin)} people crossed the ${A.finN}-piece line`)],["🗡️",T(`ล้มบอส ${A.slain} จาก ${A.bosses} ตัว`,`${A.slain} of ${A.bosses} bosses slain`)]]});
  /* 3 นักเลงประจำรุ่น: เปิดศึกท้าดวลคนอื่นบ่อยสุด */
  { const ch={}; (raw.duels||[]).forEach(x=>{ ch[x.a]=(ch[x.a]||0)+1; });
    award("c-thug","pvp",T("ชอบชวนคนต่อยตี","ALWAYS PICKING FIGHTS"),T("นักเลงประจำรุ่น","The cohort's brawler"),T("ครั้งที่เปิดศึกท้าดวลคนอื่น","duels started"),rank(m=>ch[m.id],3),
      x=>T(`ท้า ${nf(x.v)} ครั้ง · ชนะ ${nf(x.m.duel.won)}`,`${nf(x.v)} challenges · ${nf(x.m.duel.won)} wins`),"🥊"); }
  /* 4 นกหาเช้ากินข้าว */
  award("c-early","goal",T("ตื่นก่อนไก่","UP BEFORE THE ROOSTER"),T("นกหาเช้ากินข้าว","The early bird"),T("ชิ้นที่ส่งช่วงตีสี่ถึงหกโมงเช้า","pieces shipped 04:00–06:00"),rank(m=>m.c&&m.c.early,3),x=>T(`${nf(x.v)} ชิ้น`,`${nf(x.v)} pieces`),"🌅");
  /* 5 นกตื่นสาย */
  award("c-late","rhythm",T("เช้าไม่ไหว ดึกค่อยว่ากัน","NOT A MORNING PERSON"),T("นกตื่นสาย","The late bird"),T("ชิ้นที่ส่งช่วงสี่ทุ่มถึงตีสี่","pieces shipped 22:00–04:00"),rank(m=>m.c&&m.c.late,3),x=>T(`${nf(x.v)} ชิ้น`,`${nf(x.v)} pieces`),"🦉");
  /* 6 นักเลงแซงทางโค้ง: ส่งใน 10 นาทีสุดท้ายก่อนตัดรอบ (พุธ 20:20–20:30) · ไม่มีใครเลย = ใช้ยอดโค้งสุดท้าย 14 วันแทน */
  { const lm=rank(m=>m.c&&m.c.lastMin,3), from=A.lastDay-13, sprint=m=>{ let k=0; for(let d=Math.max(1,from); d<=A.lastDay; d++) k+=N((m.days||{})[d]); return k; };
    if(lm.length){ const sp=rank(sprint,1)[0];
      award("c-curve","boss",T("ตัดหน้าไฟแดง","CUTTING IT CLOSE"),T("นักเลงแซงทางโค้ง","The last-corner overtaker"),T("ชิ้นที่ส่งใน 10 นาทีสุดท้ายก่อนตัดรอบ","pieces in the last 10 minutes before the cut"),lm,x=>T(`${nf(x.v)} ชิ้น`,`${nf(x.v)} pieces`),"🏎️");
      if(sp) S[S.length-1].lines.push(["🚀",T(`โค้งสุดท้าย 14 วัน ส่งเยอะสุด: ${sp.m.p.name} (${nf(sp.v)} ชิ้น)`,`Most in the final 14 days: ${sp.m.p.name} (${nf(sp.v)})`)]); }
    else award("c-curve","boss",T("เร่งเครื่องตอนจบ","FINAL SPRINT"),T("นักเลงแซงทางโค้ง","The last-corner overtaker"),T("ชิ้นที่ส่งในโค้งสุดท้าย 14 วัน","pieces in the final 14 days"),rank(sprint,3),x=>T(`${nf(x.v)} ชิ้น`,`${nf(x.v)} pieces`),"🏎️"); }
  /* 7–8 จากบันทึกการเข้าใช้ (เปิดแอป + หน้าค้างทุก 5 นาที) · โหลดไม่ได้ = ข้ามสองหน้านี้ */
  if(W.eng&&W.eng.length){ const E={}; W.eng.forEach(u=>{ E[u.id]=u; }); const hrs=v=>v>=120?T(`ราว ${nf(Math.round(v/60))} ชม.`,`~${nf(Math.round(v/60))} h`):T(`${nf(v)} นาที`,`${nf(v)} min`);
    { const l=rank(m=>E[m.id]&&E[m.id].minutes,3); if(l.length) add("c-ghost","social",{kick:T("บ้านอยู่ไหน ทำไมอยู่แต่ในเกม","DO YOU LIVE HERE?"),head:T("สิงอยู่ในเกมนานสุด","Haunting the game the longest"),big:Math.round(l[0].v/60),unit:T("ชั่วโมงที่เปิดเกมค้างไว้ (โดยประมาณ)","hours in the game (approx.)"),sticker:"👻",
        lines:l.map((x,i)=>[md[i],`${x.m.p.name} · ${hrs(x.v)} · ${T("เข้า","opened")} ${nf(E[x.m.id].opens)} ${T("ครั้ง","times")}`])}); }
    { const pool=A.all.filter(m=>m.p.role==="student"&&E[m.id]&&N(E[m.id].opens)>=20), l=pool.map(m=>({m,v:N(E[m.id].opens),r:N(E[m.id].opens)/(m.n+1)})).sort((x,y)=>y.r-x.r).slice(0,3);
      if(l.length) add("c-peek","streak",{kick:T("มาดูเฉย ๆ ไม่ได้มาส่ง","JUST LOOKING, THANKS"),head:T("เข้าเกมเยอะ แต่ส่งงานน้อย","Lots of visits, few pieces"),big:l[0].v,unit:T("ครั้งที่เข้าเกม","visits"),sticker:"👀",
        lines:l.map((x,i)=>[md[i],T(`${x.m.p.name} · เข้า ${nf(x.v)} ครั้ง · ส่ง ${nf(x.m.n)} ชิ้น`,`${x.m.p.name} · ${nf(x.v)} visits · ${nf(x.m.n)} pieces`)])}); } }
  /* 9 นักล่าบอส */
  { const l=rank(m=>m.damage,3,A.all.filter(m=>m.p.role==="student"));
    award("c-boss","boss",T("บอสเห็นแล้วต้องหลบ","BOSSES RUN FROM THEM"),T("นักล่าบอส ตีเยอะสุด","The boss hunter"),T("ดาเมจที่ใส่บอสรวมทุกตัว","total boss damage"),l,x=>{ const cr=N(x.m.c3)+N(x.m.c5)+N(x.m.c10); return T(`${nf(x.v)} ดาเมจ${cr?` · คริ ${nf(cr)} ครั้ง`:""}`,`${nf(x.v)} damage${cr?` · ${nf(cr)} crits`:""}`); },"🗡️"); }
  /* 10 สายแบกของแต่ละบ้าน */
  { const he=id=>{ const h=(typeof houseOf==="function")?houseOf(+id):{emoji:"🏠"}; return h.emoji||"🏠"; };
    const l=A.house.map(([id])=>{ const t=rank(m=>m.n,1,stu.filter(m=>String(m.p.house)===String(id)))[0]; return t?[he(id),T(`${t.m.p.name} · ${nf(t.v)} ชิ้น (${N(t.m.houseShare)}%)`,`${t.m.p.name} · ${nf(t.v)} pieces (${N(t.m.houseShare)}%)`)]:null; }).filter(Boolean);
    if(l.length) add("c-carry","house",{kick:T("ถ้าไม่มีคนนี้ บ้านเหนื่อยแน่","CARRYING THE HOUSE"),head:T("สายแบกของแต่ละบ้าน","The carry of each house"),unit:T("จำนวนชิ้น และ % ของงานทั้งบ้าน","pieces and share of the house's output"),lines:l,sticker:"💪"}); }
  add("group","group",{kick:T("ทั้งรุ่น","THE WHOLE GANG"),final:true});
  return S;
}
let COH=null;
async function openCohort(){
  injectCss(); let all=null, eng=null;
  if(typeof DB!=="undefined" && DB.mode==="live"){
    if(!COH){
      const sb=DB._sb(); if(((await sb.rpc("is_head_coach")).data)!==true){ if(typeof toast==="function") toast("Wrapped ชุดนี้เปิดได้เฉพาะหัวหน้าโค้ช"); return; }
      mountW(null,{}); ST.stage.insertAdjacentHTML("beforeend",'<div class="wLoad" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:#fff;font:600 16px/1.5 sans-serif;text-align:center;padding:24px;pointer-events:none"><div style="font-size:40px">🌏</div><div>กำลังรวมสถิติของทั้งรุ่น…</div><small data-wl style="opacity:.75"></small></div>');
      const lab=ST.stage.querySelector("[data-wl]"), say=t=>{ if(lab&&lab.isConnected) lab.textContent=t; };
      try{ const raw=await gatherLive(sb,say); const built=build(raw);
        say("บันทึกการเข้าเกม…"); try{ const r=await sb.rpc("admin_engagement",{days:120}); if(!r.error&&r.data&&Array.isArray(r.data.users)) built.eng=r.data.users; }catch(e){}
        COH=built; }
      catch(e){ close(); if(typeof toast==="function") toast("รวมสถิติไม่สำเร็จ: "+(e&&e.message||e)); return; }
      if(!document.getElementById("wrapOv")) return;                 // ปิดไปก่อนโหลดเสร็จ (ข้อมูลเก็บไว้แล้ว กดใหม่เปิดได้ทันที)
    }
    all=COH; eng=COH.eng||null;
  } else { all=await ensureAll();
    /* โหมดทดลอง: ไม่มีบันทึกการเข้าใช้จริง → สุ่มแบบคงที่ไว้ดูหน้าตาเท่านั้น */
    eng=all.M.map((m,i)=>({id:m.id,opens:20+((i*37)%190),minutes:60+((i*211)%2400)})); }
  const A=cohortAgg(all); A.all=all.M;
  /* แนวนอนเต็มจอ (Benz 25 พ.ย.: เปิดโชว์จากคอม) — ซ้าย = ตำแหน่ง + ตัวเลขใหญ่ · ขวา = รายชื่อ · จอแนวตั้ง (มือถือ) ใช้แบบเดิม */
  if(!document.getElementById("wrapLandCss")){ const st=document.createElement("style"); st.id="wrapLandCss"; st.textContent=
    ".wrapStage.land{--u:min(.316vw,.5625vh);width:calc(var(--u)*316.4);height:calc(var(--u)*177.78)}"
    +".wLineUp{display:flex;justify-content:center;align-items:flex-end;gap:calc(var(--u)*3);padding:calc(var(--u)*5) calc(var(--u)*3) calc(var(--u)*3);border-radius:calc(var(--u)*2.5);border:calc(var(--u)*.5) solid rgba(255,255,255,.28);background:repeating-linear-gradient(0deg,rgba(255,255,255,.16) 0 calc(var(--u)*.35),transparent calc(var(--u)*.35) calc(var(--u)*5.5)),#1d1d1d}"
    +".wLineUp .sus{display:flex;flex-direction:column;align-items:center;gap:calc(var(--u)*1.6)}"
    +".wLineUp .sp{filter:brightness(0) drop-shadow(0 0 calc(var(--u)*1.2) rgba(30,215,96,.75));line-height:0}"
    +".wLineUp .sus b{min-width:calc(var(--u)*7);text-align:center;font:800 calc(var(--u)*4)/1.5 inherit;background:#fff;color:#111;border-radius:calc(var(--u)*.8)}"
    +".wLineCap{margin-top:calc(var(--u)*3);font-weight:600;font-size:calc(var(--u)*4.2);line-height:1.45;opacity:.9;text-align:center}"
    +".wrapStage.land .wInner>.wViz.wLine{grid-column:2;grid-row:1 / span 6;align-self:center}"
    +".wrapStage.land .wLineUp{gap:calc(var(--u)*5);padding:calc(var(--u)*8) calc(var(--u)*5) calc(var(--u)*5)}"
    +".wrapStage.land .wLineUp .sus b{font-size:calc(var(--u)*5.4);min-width:calc(var(--u)*10)}"
    +".wrapStage.land .wLineCap{font-size:calc(var(--u)*4.6)}"
    +".wrapStage.land .wrapSlide{padding:calc(var(--u)*24) calc(var(--u)*16) calc(var(--u)*22)}"
    +".wrapStage.land .wInner{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);column-gap:calc(var(--u)*12);row-gap:calc(var(--u)*3.4);align-items:center;align-content:center}"
    +".wrapStage.land .wInner>*{grid-column:1}"
    +".wrapStage.land .wInner>.wTag{justify-self:start}"
    +".wrapStage.land .wInner>.wList{grid-column:2;grid-row:1 / span 6;align-self:center;margin:0}"
    +".wrapStage.land .wHead{font-size:calc(var(--u)*10)}"
    +".wrapStage.land .wBig{font-size:calc(var(--u)*44)}"
    +".wrapStage.land .wUnit{font-size:calc(var(--u)*5.2)}"
    +".wrapStage.land .wList li{font-size:calc(var(--u)*6.4);padding:calc(var(--u)*3.4) 0;gap:calc(var(--u)*4)}"
    +".wrapStage.land .wList li b{flex-basis:calc(var(--u)*9)}"
    +".wrapStage.land .wSticker{right:calc(var(--u)*10);top:calc(var(--u)*16);font-size:calc(var(--u)*20)}"
    +".wrapStage.land .wShapes{position:absolute;top:0;bottom:0;left:calc(var(--u)*108);width:calc(var(--u)*100);transform:scale(2.3);transform-origin:50% 50%}"
    +".wrapStage.land .wBtns{left:auto;right:calc(var(--u)*5);bottom:calc(var(--u)*5);gap:calc(var(--u)*1.4)}"
    +".wrapStage.land .wBtns button{font-size:calc(var(--u)*2.7);height:calc(var(--u)*6.6);padding:0 calc(var(--u)*3)}"
    +".wrapStage.land .wCtl{left:calc(var(--u)*6);right:calc(var(--u)*6)} .wrapStage.land .wrapBars{left:calc(var(--u)*6);right:calc(var(--u)*6)}";
    document.head.appendChild(st); }
  const land=isWide()||innerWidth>=600;                             // คอม = แนวนอนเสมอ (หน้าต่างสูงก็ย่อให้พอดี) · มือถือแนวตั้ง = แบบเดิม
  mountW({m:{id:null,n:A.n,p:{name:"OPB GANG #4",role:"head",house:0},hours:A.hours,topHour:A.topHour,days:{},wk:[],badges:[],records:[]},P:all.P,raw:all.raw,agg:A,eng,cohortDeck:true,noAuto:true,hideNames:false,L:"th"},{});
  if(land&&ST&&ST.stage){ ST.stage.classList.add("land"); ST.gm="w"; }
}
let ALL=null;
function ensureAll(){ if(ALL) return Promise.resolve(ALL);
  if(typeof DB==="undefined") return Promise.reject(new Error("no DB"));
  if(DB.mode==="demo") return DB.fetchAll().then(d=>{ ALL=build(rawFromDemo(d)); return ALL; });
  return Promise.reject(new Error("Wrapped ของจริงยังไม่เปิด"));
}
function mountW(W,opt,lang){
  opt=opt||{}; close(); const ov=document.createElement("div"); ov.id="wrapOv";
  ov.innerHTML=`<div class="wrapStage"><div class="wrapBars" style="display:none"></div><div class="wCtl"></div><div class="wBtns"></div></div>`;
  document.body.appendChild(ov);
  ST={W:W||{m:null},slides:[],i:0,lang:null,stage:ov.querySelector(".wrapStage"),timer:null,hold:false,opt};
  if(opt.picker){ const pk=opt.picker, sel=pk.list.map(x=>`<option value="${esc(x.id)}" ${x.id===pk.cur?"selected":""}>${esc(x.label)}</option>`).join("");
    ST.stage.insertAdjacentHTML("beforeend",`<div class="wPrev">👁 ${esc(pk.note||"พรีวิว")} ดูในมุมของ <select data-w="who">${sel}</select></div>`); }
  if(W) ST.stage.insertAdjacentHTML("beforeend",langScreen());
  if(!W) ST.stage.querySelector(".wCtl").innerHTML='<span></span><div class="r"><button class="x" data-w="close" aria-label="close">✕</button></div>';
  ov.addEventListener("pointerdown",e=>{ if(!ST||!ST.lang||e.target.closest("button,select")) return; ST.hold=false; ST.holdT=setTimeout(()=>{ ST.hold=true; ST.stage.classList.add("paused"); },220); });
  ov.addEventListener("pointerup",e=>{ if(!ST||!ST.lang) return; clearTimeout(ST.holdT); const held=ST.hold; ST.hold=false; ST.stage.classList.remove("paused"); if(e.target.closest("button,select")) return; if(held){ show(ST.i); return; }
    const r=ST.stage.getBoundingClientRect(); (e.clientX-r.left)<r.width*0.3 ? show(ST.i-1) : (ST.i<ST.slides.length-1?show(ST.i+1):null); });
  ov.addEventListener("click",e=>{ const b=e.target.closest("[data-w]"); if(!b||!ST) return; const a=b.dataset.w;
    if(a==="mus") musToggle(); else if(a==="next") show(ST.i+1); else if(a==="shareGroup") shareGroup(gWide()); else if(a==="copyCap"){ copyText(groupCaption()); if(typeof toast==="function") toast(tr(ST.lang,"คัดลอกแคปชันแล้ว 📋<br>วางตอนโพสต์ได้เลย","Caption copied 📋<br>Paste it when you post")); } else if(a==="gm"){ ST.gm=b.dataset.m; show(ST.i); } else if(a==="gpick") shareGroup(b.dataset.o==="w"); else if(a==="gcancel"){ const p=ST.stage.querySelector(".wPick"); if(p) p.remove(); } else if(a==="close") close(); else if(a==="prev"){ if(ST.lang) show(ST.i-1); } else if(a==="share") shareSlide(false); else if(a==="shareAll") shareSlide(true); else if(a==="pick") setLang(b.dataset.l,false); else if(a==="lang"){ if(ST.lang!==b.dataset.l) setLang(b.dataset.l,true); } });
  ov.addEventListener("change",async e=>{ if(e.target.dataset&&e.target.dataset.w==="who"){ const id=e.target.value, pk=ST.opt.picker, L=ST.lang; let W2=null; try{ W2=await pk.load(id); }catch(er){ if(typeof toast==="function") toast(er.message); }
    if(!W2){ e.target.value=pk.cur; return; } const o2=Object.assign({},ST.opt,{picker:Object.assign({},pk,{cur:id})}); mountW(W2,o2,L); } });
  document.addEventListener("keydown",keys);
  if(W&&lang) setLang(lang,false);
}
function keys(e){ if(!ST) return; if(e.key==="Escape") close(); else if(ST.lang&&(e.key==="ArrowRight"||e.key===" ")) show(ST.i+1); else if(ST.lang&&e.key==="ArrowLeft") show(ST.i-1); }
function close(){ musStop(); const o=document.getElementById("wrapOv"); if(o) o.remove(); if(ST&&ST.timer) clearTimeout(ST.timer); ST=null; document.removeEventListener("keydown",keys); }

/* ---------------------------------------------------------------- การ์ดแชร์รูป (canvas) — จัดวางแบบเดียวกับหน้าจอ */
const FONT='"Prompt","IBM Plex Sans Thai","Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const SEG=(typeof Intl!=="undefined"&&Intl.Segmenter)?new Intl.Segmenter("th",{granularity:"word"}):null;
function toks(t){ return SEG?[...SEG.segment(t)].map(x=>x.segment):String(t).split(/(\s+)/); }
function wrapLines(ctx,text,maxW){ const out=[]; String(text).split("\n").forEach(par=>{ let line=""; toks(par).forEach(w=>{ const t=line+w; if(ctx.measureText(t).width>maxW&&line.trim()){ out.push(line.trim()); line=w.trimStart(); } else line=t; }); out.push(line.trim()); }); return out; }
function dryCtx(real){ return new Proxy({},{ get:(_,p)=>{ if(p==="measureText") return t=>real.measureText(t); const v=real[p]; return typeof v==="function"?(()=>{}):v; }, set:(_,p,v)=>{ if(p==="font"||p==="textAlign"||p==="textBaseline") real[p]=v; return true; } }); }
function rr(c,x,y,w,h,r){ c.beginPath(); c.moveTo(x+r,y); c.lineTo(x+w-r,y); c.quadraticCurveTo(x+w,y,x+w,y+r); c.lineTo(x+w,y+h-r); c.quadraticCurveTo(x+w,y+h,x+w-r,y+h); c.lineTo(x+r,y+h); c.quadraticCurveTo(x,y+h,x,y+h-r); c.lineTo(x,y+r); c.quadraticCurveTo(x,y,x+r,y); c.closePath(); }
function layoutCard(c,sl,W,L,y0,Wd,u,dry){
  const m=W.m, p=PAL[sl.sec]||PAL.intro, padX=8*u, maxW=Wd-2*padX; let y=y0; c.textAlign="left"; c.textBaseline="alphabetic";
  /* tag */
  c.font=`800 ${3*u}px ${FONT}`; const tag=String(sl.kick||"").toUpperCase(), tw=c.measureText(tag).width+6.4*u; if(!dry){ c.fillStyle=p.fg; rr(c,padX,y,tw,5.6*u,2.8*u); c.fill(); c.fillStyle=p.bg; c.fillText(tag,padX+3.2*u,y+3.95*u); } y+=5.6*u+4*u;
  /* sprite */
  if(sl.viz&&sl.viz.t==="sprite"&&typeof drawSpriteCanvas==="function"){ const r=(typeof S!=="undefined"?S.runners:[]).find(x=>x.id===m.id); if(r){ const px=Math.round(2.2*u); if(!dry) drawSpriteCanvas(c,padX-2*u,y,px,avOf(r),"normal"); y+=px*27+2*u; } }
  /* head */
  const hf=7.6*u; c.font=`800 ${hf}px ${FONT}`; wrapLines(c,sl.head||"",maxW).forEach(l=>{ if(!dry){ c.fillStyle=p.fg; c.fillText(l,padX,y+hf*0.95); } y+=hf*1.32; }); y+=2*u;
  /* big */
  if(sl.big!==undefined&&sl.big!==""){ const b=String(sl.big), n=b.length; let bs=(sl.bigEmoji?30:n<=3?36:n===4?28:n===5?23:17)*u; c.font=`800 ${bs}px ${FONT}`; while(c.measureText(b).width>maxW&&bs>6*u){ bs-=u*0.6; c.font=`800 ${bs}px ${FONT}`; } if(!dry){ c.fillStyle=p.fg; c.fillText(b,padX,y+bs*0.86); } y+=bs*1.02; }
  if(sl.unit){ const uf=5.6*u; c.font=`700 ${uf}px ${FONT}`; wrapLines(c,sl.unit,maxW).forEach(l=>{ if(!dry){ c.fillStyle=p.fg; c.fillText(l,padX,y+uf*1.0); } y+=uf*1.35; }); }
  y+=3*u;
  /* viz */
  const v=sl.viz; if(v&&v.t==="strip"){ const cols=15, gap=0.9*u, cell=(maxW-(cols-1)*gap)/cols; for(let d=1; d<=90; d++){ const n=m.days[d]||0, cx=padX+((d-1)%cols)*(cell+gap), cy=y+Math.floor((d-1)/cols)*(cell+gap); if(!dry){ c.globalAlpha=d>W.raw.today?0.16:n>=3?1:n===2?0.8:n?0.55:0.16; c.fillStyle=p.fg; rr(c,cx,cy,cell,cell,0.7*u); c.fill(); c.globalAlpha=1; } } y+=6*(cell+gap)+3*u; }
  if(v&&v.t==="hours"){ const mx=Math.max(1,...m.hours), gap=0.7*u, bw=(maxW-23*gap)/24, hh=22*u; m.hours.forEach((h,i)=>{ const bh=Math.max(0.9*u,h/mx*hh); if(!dry){ c.globalAlpha=i===m.topHour?1:0.32; c.fillStyle=p.fg; c.fillRect(padX+i*(bw+gap),y+hh-bh,bw,bh); c.globalAlpha=1; } }); y+=hh+3*u; }
  if(v&&v.t==="weeks"){ const mx=Math.max(1,...m.wk.map(x=>Math.max(x.t,x.done))), hh=24*u, gw=maxW/Math.max(1,m.wk.length); m.wk.forEach((x,i)=>{ const bw=(gw-1.8*u)/2, x0=padX+i*gw; if(!dry){ c.globalAlpha=0.28; c.fillStyle=p.fg; c.fillRect(x0,y+hh-x.t/mx*hh,bw,x.t/mx*hh); c.globalAlpha=1; c.fillStyle=x.hit?p.ac:p.fg; c.fillRect(x0+bw+0.5*u,y+hh-Math.max(3,x.done/mx*hh),bw,Math.max(3,x.done/mx*hh)); } }); y+=hh+3*u; }
  if(v&&v.t==="badges"){ const bs=v.data.slice(0,18), cw=maxW/6; c.font=`${7*u}px ${FONT}`; c.textAlign="center"; bs.forEach((b,i)=>{ if(!dry) c.fillText(b.e,padX+cw*(i%6)+cw/2,y+7*u+Math.floor(i/6)*10*u); }); c.textAlign="left"; y+=Math.ceil(bs.length/6)*10*u+3*u; }
  if(v&&v.t==="summary"){ const cells=[[tr(L,"ชิ้นรวม","pieces"),m.n],[tr(L,"วันที่ส่ง","active days"),m.activeDays],[tr(L,"streak สูงสุด","best streak"),m.longestStreak],[tr(L,"ครบเป้า","goals hit"),m.weeksTotal?`${m.weeksHit}/${m.weeksTotal}`:"—"]], cw=(maxW-2.2*u)/2, chh=15*u;
    cells.forEach(([l,x],i)=>{ const cx=padX+(i%2)*(cw+2.2*u), cy=y+Math.floor(i/2)*(chh+2.2*u); if(!dry){ c.globalAlpha=0.14; c.fillStyle=p.fg; rr(c,cx,cy,cw,chh,3*u); c.fill(); c.globalAlpha=1; c.fillStyle=p.fg; c.font=`800 ${8*u}px ${FONT}`; c.fillText(String(x),cx+3*u,cy+8.2*u); c.font=`600 ${3.2*u}px ${FONT}`; c.fillText(l,cx+3*u,cy+12.6*u); } }); y+=2*(chh+2.2*u)+2*u;
    c.font=`${5.2*u}px ${FONT}`; m.badges.slice(0,14).forEach((k,i)=>{ if(!dry) c.fillText(badgeMeta(k).e,padX+i*6.2*u,y+5.2*u); }); y+=9*u; if(m.style){ c.font=`800 ${4.6*u}px ${FONT}`; if(!dry){ c.fillStyle=p.fg; c.fillText(`${m.style.e} ${m.style.n}`,padX,y+4*u); } y+=7*u; } }
  /* list */
  (sl.lines||[]).forEach(([e,t])=>{ const lf=4.4*u; c.font=`600 ${lf}px ${FONT}`; const ls=wrapLines(c,t,maxW-9.5*u); const hgt=ls.length*lf*1.5+4.2*u; if(!dry){ c.globalAlpha=0.24; c.fillStyle=p.fg; c.fillRect(padX,y,maxW,0.35*u); c.globalAlpha=1; c.font=`${lf}px ${FONT}`; c.fillText(e,padX+0.4*u,y+2.1*u+lf*1.05); c.font=`600 ${lf}px ${FONT}`; ls.forEach((l,k)=>c.fillText(l,padX+9.5*u,y+2.1*u+lf*1.05+k*lf*1.5)); } y+=hgt; });
  return y-y0;
}
/* ---------------------------------------------------------------- หน้าจบ: นักเรียนทุกคน (ที่แต่งตัวละครแล้ว) ยืนอยู่บนแผนที่เดียวกัน + ป้ายใหญ่ ใช้แชร์ได้ (1080x1920) */
/* บอสที่เราล้มไปแล้ว: นอนตายกองๆ ตากากบาท แลบลิ้น (ใช้ร่างปกติของแต่ละตัว หมุนให้นอน แล้วแปะตา X + ลิ้นทับ) */
const DEAD_FACE={
  dragon:{face:"B",x:"#0b0316",eyes:[[6,10],[6,14]],tongue:[[11,11],[11,12],[12,11],[12,12],[13,11],[13,12]]},
  ogre:{face:"S",x:"#0b0316",eyes:[[7,4],[7,11]],tongue:[[10,7],[10,8],[11,7],[11,8]]},
  ghost:{face:"G",x:"#0b0316",eyes:[[7,8],[7,16]],tongue:[[12,12],[12,13],[13,12],[13,13]]},
  robot:{face:"m",x:"#ff3b5c",eyes:[[7,9],[7,14]],tongue:[[10,11],[10,12],[11,11],[11,12]]},
  slime:{face:"G",x:"#0b0316",eyes:[[16,7],[16,16]],tongue:[[19,11],[19,12],[20,11],[20,12],[21,11],[21,12]]},
  skull:{face:"K",x:"#ff3b5c",eyes:[[7,8],[7,16]],tongue:[[13,11],[13,12],[14,11],[14,12]]},
  owl:{face:"W",x:"#0b0316",eyes:[[10,8],[10,15]],tongue:[[15,11],[15,12],[16,11],[16,12],[17,11],[17,12]]},
  scales:{face:"W",x:"#0b0316",eyes:[[6,9],[6,14]],tongue:[[10,11],[10,12],[11,11],[11,12],[12,11],[12,12]]},
  lion:{face:"W",x:"#0b0316",eyes:[[11,8],[11,14]],tongue:[[19,11],[19,12],[20,11],[20,12],[21,11],[21,12]]},
  clock:{face:"W",x:"#0b0316",eyes:[[10,9],[10,15]],tongue:[[16,11],[16,12],[17,11],[17,12],[18,11],[18,12]]}
};
DEAD_FACE.dragon2=DEAD_FACE.dragon;
/* ซากบอส 1 ตัว: วาดลงแคนวาสเล็กก่อน (พิกเซลคม ไม่มีรอยต่อ) แล้วค่อยหมุนแปะ · shade = ทำให้มืดลง (ตัวที่อยู่ด้านหลัง) */
const _deadSp={};
function deadSprite(skinK,px,shade){
  const key=skinK+":"+px+":"+(shade||0); if(_deadSp[key]) return _deadSp[key];
  const sk=bossSkin(skinK), f=DEAD_FACE[sk.k]||DEAD_FACE.slime, base=bossGrid(sk,"idle",1), g=base.map(r=>r.split("")), pal=Object.assign({O:"#0b0316",1:f.x,2:"#ff6b9a",3:"#d93a72"},sk.pal,sk.k==="dragon2"?{B:"#2a9a6a",b:"#14604a",H:"#ff5fd2",h:"#a01c8a",Y:"#fff1b0"}:null);
  f.eyes.forEach(([r,cc])=>{ for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const y=r+dy,x=cc+dx; if(g[y]&&g[y][x]!==undefined&&g[y][x]!=="."&&g[y][x]!=="O") g[y][x]=f.face; }
    [[-1,-1],[1,-1],[0,0],[-1,1],[1,1]].forEach(([dx,dy])=>{ const y=r+dy,x=cc+dx; if(g[y]&&g[y][x]!==undefined) g[y][x]="1"; }); });
  f.tongue.forEach(([r,cc],i)=>{ if(g[r]&&g[r][cc]!==undefined) g[r][cc]=i>=f.tongue.length-2?"3":"2"; });
  const cv=document.createElement("canvas"); cv.width=cv.height=24*px; const x=cv.getContext("2d");
  for(let r=0;r<24;r++) for(let cc=0;cc<24;cc++){ const col=pal[g[r][cc]]; if(!col) continue; x.fillStyle=col; x.fillRect(cc*px,r*px,px,px); }
  if(shade){ x.globalCompositeOperation="source-atop"; x.fillStyle="rgba(14,8,40,"+shade+")"; x.fillRect(0,0,cv.width,cv.height); }
  return _deadSp[key]=cv;
}
function drawDeadBoss(c,cx,cy,px,skinK,rot,shade){
  const sp=deadSprite(skinK,px,shade), h=12*px;
  c.fillStyle="rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(cx,cy+10.4*px,11.5*px,2.3*px,0,0,Math.PI*2); c.fill();
  c.save(); c.translate(cx,cy); c.rotate((rot||0)*Math.PI/180); c.imageSmoothingEnabled=true; c.drawImage(sp,-h,-h); c.restore();
}
function deadBosses(){
  const all=(typeof S!=="undefined"&&S.bosses)?S.bosses:[], real=all.filter(b=>b&&Number(b.damage)>=Number(b.hp)&&b.skin).sort((a,b)=>Number(a.id)-Number(b.id)).slice(0,12);
  if(real.length) return real.map(b=>({k:b.skin,hp:Number(b.hp)||1}));
  const demo=(typeof DB!=="undefined"&&DB.mode!=="live");       // พรีวิว/เดโมที่ยังไม่มีบอสล้ม: โชว์ทุกร่างเพื่อให้เห็นหน้าตา
  return demo&&typeof BOSS_SKINS!=="undefined"?BOSS_SKINS.map(k=>k.k).concat(BOSS_SKINS.map(k=>k.k)).slice(0,10).map((k,i)=>({k,hp:150+i*95})):[];
}
/* 23 พ.ย. (Benz): กองซากบอสด้านหน้า ออกแบบให้เป็น "ฉาก" ไม่ใช่ไอคอนเรียงแถว
   - ขนาดตัว = เลือดของบอสตัวนั้น (HP มาก ตัวใหญ่) · บอสตัวสุดท้ายใหญ่สุด นอนหงายอยู่กลางกอง ใต้เท้าอจบ.
   - กองแน่นตรงกลางแล้วเตี้ยลงออกไปด้านข้าง · นอนเกยทับกัน มีตัวหน้า-ตัวหลัง (ตัวหลังมืดกว่า) · ริมกองหลุดขอบภาพได้
   - แนวนอนกองเดียวยาว · แนวตั้งกองสองชั้น (ชั้นหลัง 3 ตัว เว้นมุมซ้ายบนไว้ให้ QR) */
function drawFallen(c,Wd,Hd,wide,top,list,xL){
  const N=list.length; if(!N||typeof bossSkin!=="function"||typeof bossGrid!=="function") return;
  const hpMax=Math.max(...list.map(b=>b.hp))||1, jit=seeded(5), cx=Wd/2, fam=k=>String(k).replace(/\d+$/,"");
  const ord=list.map((b,i)=>({k:b.k,r:Math.sqrt(b.hp/hpMax),i})).sort((p,q)=>q.r-p.r||q.i-p.i);
  if(ord.length>4&&fam(ord[1].k)===fam(ord[0].k)) ord.splice(3,0,ord.splice(1,1)[0]);          // มังกรสองร่างไม่นอนติดกัน
  const nTop=wide?0:(N>=7?3:N>=4?1:0), nRow=wide?N:N-nTop;
  const base=wide?Math.max(5,Math.min(8,Math.floor((Hd-top)/27))):Math.max(6,Math.min(9,Math.round(9*Math.sqrt(6/Math.max(6,nRow)))));
  ord.forEach((o,j)=>{ o.px=Math.max(4,Math.round(base*(0.55+0.8*o.r))+(j===0?(wide?2:1):0)); o.sz=24*o.px; o.rot=j===0?172:[90,-90,-90,90,180][Math.floor(jit()*5)]+(jit()-0.5)*36; });
  const hero=ord[0], out=[];
  /* เรียงจากกลางออกไปซ้ายขวาสลับกัน เกยกัน ov */
  const heap=(items,x0,ov,cyOf,shadeOf)=>{ let oR=0,oL=0,pR=items[0].sz,pL=items[0].sz; const pl=items.map((o,j)=>{ let x=x0; if(j>0){ if(j%2){ oR+=(pR+o.sz)/2*ov; pR=o.sz; x=x0+oR; } else { oL+=(pL+o.sz)/2*ov; pL=o.sz; x=x0-oL; } } return {o,x,j}; });
    return pl.map(p=>Object.assign(p,{y:cyOf(p.o,p.j)+(jit()-0.5)*p.o.px*2,shade:shadeOf(p.j)})); };
  if(wide){
    const back=j=>j>0&&Math.ceil(j/2)%2===1;
    out.push(...heap(ord,cx,0.8,(o,j)=>Math.max(top-26+o.sz/2,back(j)?top+o.sz/2-4:Hd-o.sz*0.42),j=>back(j)?0.3:0));
  } else if(!nTop){
    out.push(...heap(ord,cx,0.8,o=>top+hero.sz*0.5+(hero.sz-o.sz)/2,()=>0));
  } else {
    const flank=nTop>1?ord.slice(N-(nTop-1)):[], row=ord.slice(1,N-(nTop-1));
    out.push(...heap([hero].concat(flank),cx,0.8,(o,j)=>j?top+o.sz/2+10:top+o.sz/2-6,j=>j?0.3:0));
    const rw=heap(row,cx,0.74,o=>top+hero.sz*0.64+o.sz/2,()=>0), lo=Math.min(...rw.map(p=>p.x-p.o.sz/2)), hi=Math.max(...rw.map(p=>p.x+p.o.sz/2)), sh=Wd/2-(lo+hi)/2;
    rw.forEach(p=>{ p.x+=sh; p.front=1; }); out.push(...rw);
  }
  /* ตัวหลัง (มืด) ก่อน แล้วตัวหน้า · ในแต่ละชั้นวาดจากริมเข้ามาหากลาง ตัวกลางเลยอยู่บนสุด */
  out.sort((p,q)=>(p.front||0)-(q.front||0)||(q.shade-p.shade)||(q.j-p.j));
  out.forEach(p=>drawDeadBoss(c,p.x,p.y,p.o.px,p.o.k,p.o.rot,p.shade));
}
function crowdList(){
  const rs=(typeof S!=="undefined"&&S.runners)?S.runners:[];
  return rs.filter(r=>r&&(!r.role||r.role==="student")).sort((a,b)=>String(a.id)<String(b.id)?-1:1);
}
const _crowdCache={};
const isWide=()=>(window.innerWidth||0)>(window.innerHeight||1)*1.2;
const gWide=()=>(ST&&ST.gm)?ST.gm==="w":isWide();
async function crowdFor(W,L,ow){
  try{ await document.fonts.load('800 150px "Prompt"'); await document.fonts.load('700 60px "Prompt"'); }catch(e){}
  const wide=(typeof ow==="boolean")?ow:isWide(), k=L+":"+(wide?"w":"p")+":"+(W.m&&W.m.id); return _crowdCache[k]||(_crowdCache[k]=crowdCanvas(W,L,wide));
}
/* QR ไปหน้า https://benzarnun.com/90day-one-person-business/ (v4, ECC M · สร้างครั้งเดียวฝังเป็นบิต ไม่พึ่งไลบรารี) */
const QR_ROWS=["111111101010110011110111001111111","100000101101010010100011101000001","101110100011000101011000001011101","101110101110001010011010101011101","101110100100111000001010101011101","100000100100101001111110001000001","111111101010101010101010101111111","000000001011101001101000100000000","101101110111001011010101001001011","011011011001000010011101001101101","010100101100101011000101010111011","001111001001111000101001000101010","100100110100000000110011110111000","100110000010000010100110100000010","010100111101011110000100101001000","001110010110101010011100111011100","101100100001001100011110111010100","100100001001010111101001111011001","001110100011110111001000100110110","000100000101100000011010100010011","011011100110110100111111000001101","110101001111101100100101011000101","001010111111011011000011101111111","010010011010110010010001011101010","100010111001101111000010111111000","000000001100111111010101100011000","111111101011000000010101101010010","100000101000101100011111100011110","101110100000011001011001111110111","101110101101100000111111000100001","101110101111010000010011101101000","100000100101101111010000111110001","111111101011111111100111000010100"];
function drawQR(c,x,y,size,F){ const n=QR_ROWS.length, pad=size*0.07, m=(size-pad*2)/n, ph=size*1.17; c.save(); c.globalAlpha=0.94; c.fillStyle="#fff"; rr(c,x,y,size,ph,size*0.08); c.fill(); c.fillStyle="#150f3f"; for(let r=0;r<n;r++) for(let q=0;q<n;q++) if(QR_ROWS[r][q]==="1") c.fillRect(Math.round(x+pad+q*m),Math.round(y+pad+r*m),Math.ceil(m),Math.ceil(m)); c.textAlign="center"; c.fillStyle="#7a74a0"; c.font="700 "+Math.max(10,Math.round(size*0.078))+"px "+F; c.fillText("JOIN BOOTCAMP",x+size/2,y+ph-size*0.05); c.restore(); }
function crowdCanvas(W,L,wide){
  const Wd=wide?1920:1080, Hd=wide?1080:1920, cv=document.createElement("canvas"); cv.width=Wd; cv.height=Hd; const c=cv.getContext("2d"), rnd=seeded(7);
  const hz=wide?460:600;                                                    // เส้นขอบฟ้า (พื้นเริ่มตรงนี้)
  /* ฟ้า + ดาว + พระอาทิตย์ + ภูเขา + พื้น */
  let g=c.createLinearGradient(0,0,0,hz+30); g.addColorStop(0,"#0b0630"); g.addColorStop(0.55,"#3a1a74"); g.addColorStop(1,"#e0567a"); c.fillStyle=g; c.fillRect(0,0,Wd,hz+30);
  c.fillStyle="#fff"; for(let i=0;i<(wide?150:110);i++){ const x=rnd()*Wd, y=rnd()*(hz-120), z=rnd()<0.15?4:2; c.globalAlpha=0.35+rnd()*0.65; c.fillRect(x|0,y|0,z,z); } c.globalAlpha=1;
  const sunR=wide?200:250; c.fillStyle="#ffb347"; c.beginPath(); c.arc(Wd/2,hz-20,sunR,0,Math.PI*2); c.fill(); c.fillStyle="#ff8a5e"; c.beginPath(); c.arc(Wd/2,hz-20,sunR*0.76,0,Math.PI*2); c.fill();
  { /* พลุ 3 ลูก ขนาดไม่เท่ากัน วางไม่สมมาตร (เดิม 5 ลูกซ้ายขวาเท่ากัน) · ลูกใหญ่โผล่หลังป้าย */
    const bursts=wide?[[0.13,0.23,"#ffd23f",1.35],[0.815,0.12,"#1ed760",0.85],[0.94,0.33,"#ff6bbd",0.52]]:[[0.14,0.105,"#ffd23f",1.1],[0.86,0.05,"#1ed760",0.7],[0.94,0.225,"#ff6bbd",0.46]];
    bursts.forEach(([bx,by,col,sc])=>{ const X=bx*Wd, Y=by*Hd, rad=(wide?150:170)*sc; for(let a=0;a<360;a+=20){ const ang=a*Math.PI/180; for(let d=rad*0.3;d<=rad;d+=rad*0.14){ const sz=Math.max(3,Math.round(9-(d/rad)*6)); c.globalAlpha=1-(d/rad)*0.55; c.fillStyle=(Math.round(d/ (rad*0.14))%3===0)?"#fff":col; c.fillRect(Math.round(X+Math.cos(ang)*d)-sz/2,Math.round(Y+Math.sin(ang)*d)-sz/2,sz,sz); } } c.globalAlpha=1; c.fillStyle="#fff"; c.fillRect(X-8,Y-8,16,16); }); }
  const ridge=(base,amp,step,col,sd)=>{ const rr2=seeded(sd); c.fillStyle=col; c.beginPath(); c.moveTo(0,hz+30); let x=0; c.lineTo(0,base-rr2()*amp); while(x<Wd){ x+=step*(0.6+rr2()*0.8); c.lineTo(Math.min(x,Wd),base-rr2()*amp); } c.lineTo(Wd,hz+30); c.closePath(); c.fill(); };
  ridge(hz-60,wide?150:170,wide?110:150,"#2a1458",3); ridge(hz-10,wide?90:100,wide?130:170,"#1b0c3d",9);
  g=c.createLinearGradient(0,hz,0,Hd); g.addColorStop(0,"#171040"); g.addColorStop(0.6,"#1e1550"); g.addColorStop(1,"#0f0a2a"); c.fillStyle=g; c.fillRect(0,hz,Wd,Hd-hz);
  c.fillStyle="rgba(255,255,255,.045)"; for(let x=0;x<Wd;x+=5) c.fillRect(x,hz,2,Hd-hz);
  const laneH=wide?96:110; for(let y=hz,li=0;y<Hd;y+=laneH,li++){ if(li%2){ c.fillStyle="rgba(255,255,255,.032)"; c.fillRect(0,y,Wd,laneH); } c.fillStyle="rgba(255,255,255,.07)"; c.fillRect(0,y+laneH-3,Wd,3); for(let x=0;x<Wd;x+=24){ c.fillStyle="#3a2f7a"; c.fillRect(x,y+laneH-8,12,5); c.fillStyle="#241c56"; c.fillRect(x+12,y+laneH-8,12,5); } }
  /* ป้ายใหญ่ */
  const F='"Prompt","IBM Plex Sans Thai","Segoe UI Emoji",sans-serif';
  const sw=640, sh=200, sx=(Wd-sw)/2, sy=wide?30:160, poleY=sy+sh-10, poleH=hz-poleY+30, poleX=[sx+sw*0.2,sx+sw*0.8];
  c.fillStyle="#5a3a1e"; poleX.forEach(px0=>c.fillRect(px0,poleY,30,poleH)); c.fillStyle="#3b2412"; poleX.forEach(px0=>c.fillRect(px0,poleY,10,poleH));
  c.fillStyle="rgba(0,0,0,.35)"; rr(c,sx+8,sy+11,sw,sh,28); c.fill();
  c.fillStyle="#1b0f3d"; rr(c,sx,sy,sw,sh,28); c.fill(); c.lineWidth=9; c.strokeStyle="#ffd23f"; rr(c,sx,sy,sw,sh,28); c.stroke(); c.lineWidth=2; c.strokeStyle="#1ed760"; rr(c,sx+17,sy+17,sw-34,sh-34,18); c.stroke();
  c.textAlign="center"; c.textBaseline="alphabetic";
  const line=(t,y,px0,col,w)=>{ c.font=(w||800)+" "+px0+"px "+F; c.fillStyle=col; let p=px0; while(c.measureText(t).width>sw-80&&p>16){ p-=4; c.font=(w||800)+" "+p+"px "+F; } c.fillText(t,sx+sw/2,y); };
  line("90 DAY",sy+70,58,"#ffd23f"); line("ONE PERSON BUSINESS",sy+99,29,"#ffffff"); line("BOOTCAMP",sy+143,50,"#ffffff"); line("by BENZ ARNUN",sy+168,24,"#1ed760",700);
  /* ฝูงนักเรียน: ภาพหมู่แบบไปเที่ยวแล้วถ่ายรูปรวม · ทุกคนตัวขนาดเท่ากัน ยืนเบียดกันเป็นกอง · อจบ. (หัวหน้าโค้ช) กลางหน้าสุด · คนที่เปิดดูยืนติดข้างอจบ. */
  const list=crowdList(), n=list.length, me=W.m&&W.m.id;
  const rsAll=(typeof S!=="undefined"&&S.runners)?S.runners:[];
  const boss=rsAll.find(r=>r&&r.role==="coach"&&!r.house)||rsAll.find(r=>r&&r.role==="coach");
  const meR=list.find(r=>r.id===me), others=list;
  const shuf=others.slice(), spots=[]; let meAt=null; const r2=seeded(11); for(let i=shuf.length-1;i>0;i--){ const j=Math.floor(r2()*(i+1)); [shuf[i],shuf[j]]=[shuf[j],shuf[i]]; }
  const feetTop0=wide?hz+46:hz+62, feetBotMax=wide?hz+372:hz+680, bandH=feetBotMax-feetTop0, capTop=sy+sh+18, capBottomY=wide?436:564;
  const wFor=t=>Math.round((0.42+0.58*Math.sqrt(t))*(Wd-(wide?260:120)));
  let px=2, sw1=32, gap=35, hSp=56, R=3, capFor=null;
  for(const cand of (wide?[6,5,4,3,2]:[5,4,3,2])){
    const sw=16*cand, gp=Math.round(sw*1.18), hs=28*cand, cf=t=>Math.max(2,Math.floor(wFor(t)/gp)+1);
    let rr=3; for(;rr<=18;rr++){ let cp=0; for(let r=0;r<rr;r++) cp+=cf(rr>1?r/(rr-1):1); if(cp>=shuf.length) break; }
    px=cand; sw1=sw; gap=gp; hSp=hs; R=Math.min(rr,18); capFor=cf;
    if((R-1)*Math.round(hs*(wide?0.4:0.55))<=bandH) break;
  }
  const feetTop=Math.max(feetTop0,capBottomY+hSp+6), stepY=Math.min(Math.round(hSp*(wide?0.6:0.95)),Math.floor((feetBotMax-feetTop)/Math.max(1,R-1)));
  const caps=[]; for(let r=0;r<R;r++) caps.push(capFor(R>1?r/(R-1):1));
  const capSum=caps.reduce((x,y)=>x+y,0); let left=shuf.length; const cnts=caps.map((cp,i)=>{ const v=i===R-1?left:Math.min(cp,Math.round(shuf.length*cp/capSum)); left-=v; return v; }); if(left>0) cnts[R-1]+=left;
  let chipBot=0, drawChips=null;
  { const fy=feetTop+(R-1)*stepY+12, sq=wide?11:12; chipBot=fy+2*sq+12+(wide?40:46); for(let x=0,i=0;x<Wd;x+=sq,i++){ c.fillStyle=i%2?"#ffffff":"#151030"; c.fillRect(x,fy,sq,sq); c.fillStyle=i%2?"#151030":"#ffffff"; c.fillRect(x,fy+sq,sq,sq); }
    c.fillStyle="rgba(255,255,255,.35)"; c.fillRect(0,fy-3,Wd,3);
    const chip=(t,x,y,al)=>{ c.font="800 "+(wide?26:30)+"px "+F; const w=c.measureText(t).width+34, h=(wide?40:46), x0=al==="r"?x-w:x; const gg=c.createLinearGradient(0,y,0,y+h); gg.addColorStop(0,"#3d3490"); gg.addColorStop(1,"#231c60"); c.fillStyle=gg; c.fillRect(x0,y,w,h); c.lineWidth=4; c.strokeStyle="#a49ce0"; c.beginPath(); c.moveTo(x0,y+h); c.lineTo(x0,y); c.lineTo(x0+w,y); c.stroke(); c.strokeStyle="#150f3f"; c.beginPath(); c.moveTo(x0+w,y); c.lineTo(x0+w,y+h); c.lineTo(x0,y+h); c.stroke(); c.fillStyle="#e8e3ff"; c.textAlign="center"; c.textBaseline="middle"; c.fillText(t,x0+w/2,y+h/2+2); c.textBaseline="alphabetic"; };
    drawChips=()=>{ chip("FINISH",24,fy+2*sq+12,"l"); chip("DAY 90",Wd-24,fy+2*sq+12,"r"); }; }
  const cx=Wd/2; let k=0, frontFeet=feetTop;
  cnts.forEach((cnt,ri)=>{
    const t=R>1?ri/(R-1):1, feet=feetTop+ri*stepY, wid=wFor(t); frontFeet=feet;
    const step=cnt>1?Math.min(gap,wid/(cnt-1)):0, total=step*(cnt-1), x0=cx-total/2+(ri%2?step*0.5:0);
    for(let i=0;i<cnt;i++,k++){
      const r=shuf[k]; if(!r) break; let x=x0+i*step-sw1/2+(rnd()-0.5)*4; x=Math.max(6,Math.min(Wd-sw1-6,x));
      const y=feet-hSp+Math.round((rnd()-0.5)*5); c.fillStyle="rgba(0,0,0,.25)"; c.beginPath(); c.ellipse(x+sw1/2,feet+1,sw1*0.42,px*1.6,0,0,Math.PI*2); c.fill();
      try{ drawSpriteCanvas(c,x,y,px,avOf(r),"normal"); }catch(e){}
      spots.push([x,y]); if(r.id===me) meAt=[x,y];
    }
  });
  /* กองซากบอสด้านหน้า (วาดก่อนอจบ. อจบ.เลยยืนอยู่บนบอสตัวสุดท้าย) แล้วค่อยวาดป้าย FINISH / DAY 90 ทับ */
  drawFallen(c,Wd,Hd,wide,frontFeet+40,deadBosses(),wide?158:172); if(drawChips) drawChips();
  /* อจบ. กลางหน้าสุด ตัวใหญ่กว่าหน่อย + แสงสปอตไลต์ */
  const bpx=px+2, bw=16*bpx, bh=28*bpx, bFeet=frontFeet+Math.round(hSp*0.9), bx=cx-bw/2, by=bFeet-bh;
  const sp=c.createRadialGradient(cx,bFeet,10,cx,bFeet,bw*1.7); sp.addColorStop(0,"rgba(255,210,63,.55)"); sp.addColorStop(1,"rgba(255,210,63,0)"); c.fillStyle=sp; c.fillRect(cx-bw*1.8,bFeet-bw*1.2,bw*3.6,bw*2.4);
  c.fillStyle="rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(cx,bFeet+1,bw*0.45,bpx*1.8,0,0,Math.PI*2); c.fill();
  if(boss){ try{ drawSpriteCanvas(c,bx,by,bpx,avOf(boss),"normal"); }catch(e){} }
  /* อิโมตแบบ Ragnarok ลอยเหนือหัวบางคน (ตำแหน่งสุ่มแบบคงที่ ทุกคนเห็นเหมือนกัน) */
  const emo=["💚","✨","😆","⭐","❗","🎉","❤️","🌟"], er=seeded(23); for(let i=0;i<Math.min(7,spots.length);i++){ const [ex,ey]=spots[Math.floor(er()*spots.length)]; const bx2=ex+sw1/2-24, by2=ey-52; c.fillStyle="#fff"; rr(c,bx2,by2,48,42,10); c.fill(); c.lineWidth=3; c.strokeStyle="#2b1a5e"; rr(c,bx2,by2,48,42,10); c.stroke(); c.font="30px "+F; c.textAlign="center"; c.fillStyle="#000"; c.fillText(emo[i%emo.length],bx2+24,by2+32); }
  /* หน้า Wrap up ของเขาเอง: ยืนตรงที่ตัวเองยืนอยู่ + ไฮไลต์ให้เห็น */
  if(meAt&&meR){ const [mx,my]=meAt, cxm=mx+sw1/2, cym=my+hSp*0.55; const gl=c.createRadialGradient(cxm,cym,4,cxm,cym,sw1*1.4); gl.addColorStop(0,"rgba(255,210,63,.8)"); gl.addColorStop(1,"rgba(255,210,63,0)"); c.fillStyle=gl; c.fillRect(cxm-sw1*1.5,my-hSp*0.4,sw1*3,hSp*1.9);
    try{ const p2=px+1; drawSpriteCanvas(c,cxm-8*p2,my+hSp-28*p2,p2,avOf(meR),"normal"); }catch(e){}
  }
  { const cr=seeded(41), cols=["#ffd23f","#1ed760","#ffffff","#ff6bbd"]; for(let i=0;i<(wide?14:12);i++){ const x=cr()*Wd, y=cr()*(Hd*0.75), w=6+cr()*8, h=10+cr()*10, rot=cr()*Math.PI; if(x>sx-10&&x<sx+sw+10&&y>sy-10&&y<sy+sh+10) continue; c.save(); c.translate(x,y); c.rotate(rot); c.fillStyle=cols[i%cols.length]; c.globalAlpha=0.9; c.fillRect(-w/2,-h/2,w,h); c.restore(); } c.globalAlpha=1; }
  if(boss){ c.textAlign="center"; c.font="800 "+Math.max(28,5*bpx)+"px "+F; c.lineWidth=8; c.strokeStyle="rgba(10,4,30,.9)"; const ly=Math.min(Hd-16,bFeet+Math.max(44,7*bpx)); c.strokeText("BENZ ARNUN",cx,ly); c.fillStyle="#fff"; c.fillText("BENZ ARNUN",cx,ly); }
  { let qs=120, qy=chipBot+(wide?10:12); if(!wide&&qy+qs*1.17>1545) qs=Math.max(96,(1545-qy)/1.17); if(wide&&qy+qs*1.17>Hd-8) qs=Math.max(80,(Hd-8-qy)/1.17); drawQR(c,wide?24:36,qy,qs,F); }
  /* ป้ายชื่อ "คุณอยู่ตรงนี้" ของคนที่เปิดดู: ป้ายเหลืองมีลูกศรชี้ลงที่หัว (ยืนแถวบนสุด = ป้ายอยู่ใต้เท้าแทน จะได้ไม่ทับคำบรรยาย) · วาดหลังสุด ไม่มีอะไรทับ */
  if(meAt&&meR&&meR.name){ const [mx,my]=meAt, nm=String(meR.name).slice(0,16), fs=Math.max(26,7*px), hx=mx+sw1/2; c.font="800 "+fs+"px "+F; const pw=c.measureText(nm).width+fs*1.2, ph=Math.round(fs*1.5), ar=fs*0.42, headY=my+hSp-28*(px+1), up=headY-ar-ph-6>=capBottomY-40, py=up?headY-ar-ph-6:my+hSp+ar+8, x0=Math.max(8,Math.min(Wd-pw-8,hx-pw/2)); c.fillStyle="rgba(8,4,24,.45)"; rr(c,x0+3,py+5,pw,ph,ph/2); c.fill(); c.fillStyle="#ffd23f"; rr(c,x0,py,pw,ph,ph/2); c.fill(); c.beginPath(); if(up){ c.moveTo(hx-ar,py+ph-1); c.lineTo(hx+ar,py+ph-1); c.lineTo(hx,py+ph+ar); } else { c.moveTo(hx-ar,py+1); c.lineTo(hx+ar,py+1); c.lineTo(hx,py-ar); } c.closePath(); c.fill(); c.fillStyle="#1b0f3d"; c.textAlign="center"; c.textBaseline="middle"; c.fillText(nm,x0+pw/2,py+ph/2+1); c.textBaseline="alphabetic"; }
  /* คำบรรยายใต้ป้าย */
  const co=(W.raw&&W.raw.cohort)||{}, slainN=((typeof S!=="undefined"&&S.bosses?S.bosses:[]).filter(b=>b&&Number(b.damage)>=Number(b.hp)).length)||Number(co.slain)||0, piecesN=Number(co.pieces)||rsAll.filter(r=>r&&(!r.role||r.role==="student")&&r.st).reduce((a,r)=>a+Number(r.st.contents||0),0), pieces=piecesN?piecesN.toLocaleString("en-US"):"";
  /* ตัวเลขของทั้งรุ่นเป็นตัวหนังสือที่ใหญ่ที่สุดในภาพ (ใหญ่กว่าโลโก้บนป้าย) · ไม่มีตัวเลข = ใช้ชื่อรุ่นแทน */
  { const en=L==="en", bh=capBottomY-8-capTop, cw=Math.min(Wd-80,wide?800:860), bx0=(Wd-cw)/2, ls=v=>{ try{ c.letterSpacing=v; }catch(e){} };
    c.fillStyle="rgba(10,4,30,.62)"; rr(c,bx0,capTop,cw,bh,22); c.fill(); c.textAlign="center"; c.textBaseline="alphabetic";
    const fit=(t,font,px0,maxW)=>{ let p=px0; c.font=font.replace("#",p); while(c.measureText(t).width>maxW&&p>16){ p-=2; c.font=font.replace("#",p); } return p; };
    const slainT=slainN?(en?slainN+" bosses slain":"ล้มบอส "+slainN+" ตัว"):"";
    if(pieces){
      c.fillStyle="#1ed760"; ls("5px"); fit("OPB GANG #4","800 #px "+F,wide?26:28,cw-60); c.fillText("OPB GANG #4",Wd/2,capTop+34); ls("0px");
      const unit=en?" pieces":" ชิ้น", nf="800 #px "+F, np=wide?100:104, up=Math.round(np*0.38), by0=capTop+bh*0.68;
      c.font=nf.replace("#",np); const nw=c.measureText(pieces).width; c.font=nf.replace("#",up); const uw=c.measureText(unit).width, x0=Wd/2-(nw+uw)/2;
      c.textAlign="left"; c.font=nf.replace("#",np); c.fillStyle="#ffd23f"; c.fillText(pieces,x0,by0); c.font=nf.replace("#",up); c.fillStyle="#fff"; c.fillText(unit,x0+nw,by0); c.textAlign="center";
      const sub=[en?"made by the whole class in 90 days":"ผลงานที่ทั้งรุ่นลงมือทำใน 90 วัน",slainT].filter(Boolean).join(" · ");
      c.fillStyle="rgba(255,255,255,.88)"; fit(sub,"600 #px "+F,wide?26:28,cw-50); c.fillText(sub,Wd/2,capTop+bh-16);
    } else {
      c.fillStyle="#fff"; fit("OPB GANG #4","800 #px "+F,72,cw-60); c.fillText("OPB GANG #4",Wd/2,capTop+bh*0.58);
      if(slainT){ c.fillStyle="rgba(255,255,255,.88)"; fit(slainT,"600 #px "+F,30,cw-50); c.fillText(slainT,Wd/2,capTop+bh-24); }
    }
  }
  cv._me=meAt?{x:(meAt[0]+sw1/2)/Wd,y:(meAt[1]+hSp*0.55)/Hd}:null;
  return cv;
}
function drawCard(sl,W,L,all){
  if(sl.sec==="group") return crowdCanvas(W,L,gWide());
  const Wd=1080, Hd=1920, u=Wd/100, cv=document.createElement("canvas"); cv.width=Wd; cv.height=Hd; const ctx=cv.getContext("2d"), p=PAL[sl.sec]||PAL.intro, idx=W.idx||0;
  ctx.fillStyle=p.bg; ctx.fillRect(0,0,Wd,Hd);
  if(sl.rec){ ctx.save(); ctx.translate(Wd*0.15,Hd*0.12); for(let a=0;a<360;a+=18){ ctx.save(); ctx.rotate(a*Math.PI/180); ctx.globalAlpha=0.28; ctx.fillStyle="#fff"; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Wd*1.3,-Wd*0.07); ctx.lineTo(Wd*1.3,Wd*0.07); ctx.closePath(); ctx.fill(); ctx.restore(); } ctx.restore(); ctx.globalAlpha=1; }
  SHAPES[idx%SHAPES.length].forEach(([w,x,y,c,r,rot])=>{ ctx.save(); ctx.globalAlpha=c==="ac"?0.9:1; ctx.fillStyle=p[c]; const S0=w*u, X=x*u*(Hd/1920>0?1:1), Y=y*u; ctx.translate(X+S0/2,Y+S0/2); ctx.rotate(rot*Math.PI/180); if(r==="50%"){ ctx.beginPath(); ctx.arc(0,0,S0/2,0,Math.PI*2); ctx.fill(); } else rr(ctx,-S0/2,-S0/2,S0,S0,S0*parseFloat(r)/100), ctx.fill(); ctx.restore(); });
  if(sl.sticker){ ctx.save(); ctx.translate(Wd-17*u,26*u+13*u); ctx.rotate(10*Math.PI/180); ctx.font=`${17*u}px ${FONT}`; ctx.textAlign="center"; ctx.fillText(sl.sticker,0,0); ctx.restore(); }
  const dry=dryCtx(ctx); ctx.textBaseline="alphabetic"; const hgt=layoutCard(dry,sl,W,L,0,Wd,u,true); const top=Math.max(9*u,(Hd-hgt)/2-4*u);
  layoutCard(ctx,sl,W,L,top,Wd,u,false);
  ctx.textAlign="left"; ctx.fillStyle=p.fg; ctx.globalAlpha=0.8; ctx.font=`700 ${2.8*u}px ${FONT}`; ctx.fillText("90 DAY ONE PERSON BUSINESS BOOTCAMP · WRAPPED",8*u,Hd-8.4*u); ctx.font=`500 ${2.6*u}px ${FONT}`; ctx.fillText(`${W.m.p.name} · By Benz Arnun`,8*u,Hd-4.8*u); ctx.globalAlpha=1;
  return cv;
}
async function groupPick(){
  if(!ST||!ST.stage) return; const L=ST.lang, old=ST.stage.querySelector(".wPick"); if(old) old.remove();
  const box=document.createElement("div"); box.className="wPick"; box.innerHTML='<div class="wPickIn"><h3>'+tr(L,"เลือกขนาดภาพที่จะบันทึก","Choose picture size")+'</h3><div class="wPickRow"></div><button class="x2" data-w="gcancel">'+tr(L,"ยกเลิก","Cancel")+'</button></div>';
  ST.stage.appendChild(box); const row=box.querySelector(".wPickRow");
  const opts=[[false,"📱",tr(L,"แนวตั้ง · Story / Reels","Portrait · Story / Reels"),"9:16"],[true,"🖥",tr(L,"แนวนอน · โพสต์ Facebook","Landscape · Facebook post"),"16:9"]];
  for(const [w,ic,t,r] of opts){ const b=document.createElement("button"); b.className="wPickOpt"; b.dataset.w="gpick"; b.dataset.o=w?"w":"p"; b.innerHTML='<span class="th'+(w?" w":"")+'"></span><span class="tx"><b>'+ic+" "+t+'</b><i>'+r+'</i></span>'; row.appendChild(b);
    crowdFor(ST.W,L,w).then(cv=>{ const tc=document.createElement("canvas"); tc.width=Math.round(cv.width/(w?5:6)); tc.height=Math.round(cv.height/(w?5:6)); tc.getContext("2d").drawImage(cv,0,0,tc.width,tc.height); const sp=b.querySelector(".th"); if(sp) sp.style.backgroundImage="url("+tc.toDataURL("image/jpeg",0.7)+")"; }); }
}
async function shareGroup(wide){
  if(!ST) return; const L=ST.lang; try{ await document.fonts.load('800 60px "Prompt"'); await document.fonts.load('700 40px "Prompt"'); }catch(e){}
  const btn=ST.stage&&ST.stage.querySelector('[data-w="shareGroup"]'), lbl=btn&&btn.textContent; if(btn){ btn.disabled=true; btn.textContent=tr(L,"กำลังสร้างภาพ…","Rendering…"); }
  const done=()=>{ if(btn&&btn.isConnected){ btn.textContent=tr(L,"✓ เรียบร้อย","✓ Done"); setTimeout(()=>{ if(btn.isConnected){ btn.textContent=lbl; btn.disabled=false; } },1600); } };
  const cv=await crowdFor(ST.W,L,wide), blob=await new Promise(r=>cv.toBlob(r,"image/png")), name="opb-gang-4-"+(wide?"landscape":"portrait")+".png";
  const p=ST.stage&&ST.stage.querySelector(".wPick"); if(p) p.remove();
  try{ const f=new File([blob],name,{type:"image/png"}); if(navigator.canShare&&navigator.canShare({files:[f]})){ await navigator.share({files:[f],text:groupCaption()}); done(); return; } }catch(e){ if(e.name==="AbortError"){ if(btn){ btn.textContent=lbl; btn.disabled=false; } return; } }
  copyText(groupCaption());
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  if(typeof toast==="function") toast(tr(L,"เซฟรูปแล้ว 💾<br>คัดลอกแคปชันให้แล้ว วางโพสต์ได้เลย","Saved 💾<br>Caption copied, just paste")); done();
}
function copyText(t){ try{ const p=navigator.clipboard&&navigator.clipboard.writeText(t); if(p&&p.catch) p.catch(()=>{ try{ const x=document.createElement("textarea"); x.value=t; x.style.cssText="position:fixed;opacity:0"; document.body.appendChild(x); x.select(); document.execCommand("copy"); x.remove(); }catch(e){} }); }catch(e){} }
const GROUP_TAIL="90 DAY ONE PERSON BUSINESS BOOTCAMP by BENZ ARNUN 🟢 #90DayOnePersonBusiness #OPBGang4 #สีเขียวคือสีที่โปรดปราน";
function groupCaption(){ const L=(ST&&ST.lang)||"th", did=!!(ST&&ST.W&&ST.W.m&&ST.W.m.n>0);
  return (L==="en"?(did?"For 90 days I chose to take action. ":"I walked this path with everyone. "):(did?"90 วันที่ผ่านมา ฉันเลือกลงมือทำ ":"ฉันเดินเส้นทางนี้ไปพร้อมกับทุกคน "))+GROUP_TAIL; }
async function shareSlide(all){
  if(!ST) return; try{ await document.fonts.load('800 60px "Prompt"'); await document.fonts.load('600 40px "Prompt"'); await document.fonts.load('700 40px "Prompt"'); }catch(e){}
  const idx=all?Math.max(0,ST.slides.findIndex(x=>x.id==="final")):ST.i, sl=ST.slides[idx], W=Object.assign({},ST.W,{idx}), cv=drawCard(sl,W,ST.lang,all?true:null);
  const blob=await new Promise(r=>cv.toBlob(r,"image/png")), name=`wrapped-${ST.W.m.p.name}-${sl.id}.png`;
  try{ const f=new File([blob],name,{type:"image/png"}); if(navigator.canShare&&navigator.canShare({files:[f]})){ await navigator.share({files:[f],text:sl.sec==="group"?groupCaption():tr(ST.lang,"Wrapped 90 วันของฉัน 🎁","My 90-day Wrapped 🎁")}); return; } }catch(e){ if(e.name==="AbortError") return; }
  if(sl.sec==="group"){ copyText(groupCaption()); } const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  if(typeof toast==="function") toast(sl.sec==="group"?tr(ST.lang,"เซฟรูปแล้ว 💾<br>คัดลอกแคปชันให้แล้ว วางโพสต์ได้เลย","Saved 💾<br>Caption copied, just paste"):tr(ST.lang,"เซฟรูปแล้ว 💾<br>เอาไปโพสต์ได้เลย","Saved 💾<br>Go post it!"));
}

/* ตัวช่วยตรวจ (dev) */
function _sheet(id,L){ L=L||"th"; const all=ALL, m=all.P[id], W={m,P:all.P,raw:all.raw,hideNames:false,L}; return slides(W,L).map((sl,i)=>({id:sl.id,html:slideHTML(sl,W,i)})); }
async function _card(id,idx,L){ L=L||"th"; try{ await document.fonts.load('800 60px "Prompt"'); await document.fonts.load('600 40px "Prompt"'); await document.fonts.load('700 40px "Prompt"'); }catch(e){} const all=ALL, m=all.P[id], W={m,P:all.P,raw:all.raw,hideNames:false,L}, sl=slides(W,L), i=idx<0?sl.length-1:idx; W.idx=i; return drawCard(sl[i],W,L,i===sl.length-1?true:null); }
window.WRAP={open,openCohort,cohortAgg,close,build,slides,rawFromDemo,gatherLive,buildAndUpload,serialize,wFromD,RECS,STYLES,_all:()=>ALL,_sheet,_card};
})();
