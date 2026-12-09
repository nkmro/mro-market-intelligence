// 재고·선매출 4단계(지난 약속 🔒·미리 채우기·[예정월 지남]) 화면 확인 (2026-12-09 — 3단계 스크립트 바탕). 9·10·11월 세 달을 올리고 답·입력 완료·최종 확정을 차례로 → 11월 화면
// (원래 3단계 설명) (2026-12-07 — 2단계 스크립트 바탕 + 메모리 Firestore: 메뉴 NEW · 팀장 최종 확정 · 메일 글자) — 실제 feed.html + 실제 index.js(가짜 시트·가짜 로그인)로 끝까지 돌려 보고 화면을 찍음
// 실행: node stock_presales_stage1.js <저장소 폴더> <출력 폴더> <가짜 회계 파일.xlsx>
//   (가짜 회계 파일은 make_fake_accounting_xlsx.py로 만듦 — 회사·품목·금액 모두 가짜)
// 화면이 부르는 getWeeklySalesTest·saveWeeklySalesTest·getUsersTest·updateUserTest 요청을 이 스크립트 안의 index.js로 넘김(인터넷·운영 시트 없음)
const path = require('path');
const REPO = process.argv[2], OUT = process.argv[3], XLSX = process.argv[4];
const FN = path.join(REPO, 'cloud-run', 'mro-functions');
const ADMIN = 'jhjoo@nkmro.com';
let me = null;
const U = function (email, name, role, team, extra, m, office) { return [email, name, role, team, '활성', '', '', '', '', office || '', Date.UTC(2026, 11, 4) / 86400000 + 25569, extra || '', m]; };
const SHEET = {
  users: [U(ADMIN, '주재홍', '팀장', '동부', '', true, '본사'), U('sj.kim@example.com', '김서준', '팀장', '서부', '', true, '본사'), U('bm.jung@example.com', '정병민', '팀장', '중부', '영업지원', false, '본사'),
    U('dy.park@example.com', '박도윤', '담당', '동부', '', false, '대구'), U('hn.kim@example.com', '김하늘', '일반', '동부', '', false, '대구'), U('ms.kwak@example.com', '곽민수', '담당', '동부', '', false, '포항'), U('jh.lee@example.com', '이지훈', '일반', '동부', '', false, '울산'), U('ex.choi@example.com', '최임원', '임원', '본사', '', false, '본사')],
  settings: [['실적관리파일_2026', 'F26']],
  files: { F26: { '실적-설정': [['키', '값', '설명'], ['재고선매출답변방식_동부', '사무소소장', ''], ['재고선매출답변방식_서부', '고객사담당', ''], ['재고선매출답변방식_중부', '고객사담당', ''], ['재고선매출답변방식_영업지원', '고객사담당', ''], ['재고선매출답변기한일', '5', '']] } }, grid: {}
};
function colN(s) { let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return n - 1; }
function parse(r) { const m = /^'?(.+?)'?!([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(r); return { tab: m[1], c0: colN(m[2]), r0: Number(m[3]), c1: m[4] ? colN(m[4]) : colN(m[2]), r1: m[5] ? Number(m[5]) : null }; }
function readRange(file, r) { const p = parse(r); return (file[p.tab] || []).slice(p.r0 - 1, p.r1 || undefined).map(function (x) { return x.slice(p.c0, p.c1 + 1); }); }
function stub(rel, exp) { const f = require.resolve(path.join(FN, rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp }; }
stub('lib/auth.js', { authenticateSession: async function () { return { ok: true, email: me, timings: {} }; } });
stub('lib/writeLock.js', { acquireLock: async function () { return true; }, releaseLock: async function () {} });
stub('lib/writeIdempotency.js', { IDEMPOTENCY_COLLECTION: 'x', withIdempotency: async function (f, k, a, fn) { return fn(); } });
const real = require(path.join(FN, 'lib', 'sheetsClient.js'));
stub('lib/sheetsClient.js', Object.assign({}, real, {
  getSheetsClient: async function () { return { request: async function (o) { const id = /spreadsheets\/([^?/]+)\?/.exec(o.url)[1]; return { data: { sheets: Object.keys(SHEET.files[id]).map(function (t, i) { return { properties: { sheetId: i + 1, title: t, gridProperties: SHEET.grid[id + '/' + t] || { rowCount: 1000, columnCount: 26 } } }; }) } }; } }; },
  batchGetValues: async function (c, id, ranges) { return ranges.map(decodeURIComponent).map(function (r) { if (!SHEET.files[id] && /!M1$/.test(r)) return { values: [[SHEET.mHead === undefined ? '재고선매출올리기' : SHEET.mHead]] }; if (!SHEET.files[id]) return { values: r.indexOf('사용자팀마스터') >= 0 ? SHEET.users.map(function (x) { return x.slice(0, r.indexOf('!A2:M') > 0 ? 13 : 12); }) : SHEET.settings }; return { values: readRange(SHEET.files[id], r) }; }); }
}));
const gal = require.resolve('google-auth-library', { paths: [FN] }), realGal = require(gal);
require.cache[gal] = { id: gal, filename: gal, loaded: true, exports: Object.assign({}, realGal, { GoogleAuth: function () { this.getClient = async function () { return { request: async function (o) {
  const id = /spreadsheets\/([^/:]+)/.exec(o.url)[1];
  if (/spreadsheets\/[^/]+:batchUpdate$/.test(o.url)) { o.data.requests.forEach(function (q) { if (q.addSheet) { SHEET.files[id][q.addSheet.properties.title] = []; SHEET.grid[id + '/' + q.addSheet.properties.title] = q.addSheet.properties.gridProperties; } }); return { data: {} }; }
  if (!SHEET.files[id]) { const p = parse(decodeURIComponent(/values\/([^?]+)/.exec(o.url)[1])); const u = SHEET.users[p.r0 - 2]; while (u.length < 13) u.push(''); u[p.c0] = o.data.values[0][0]; return { data: {} }; }
  let n = 0; o.data.data.forEach(function (d) { const p = parse(d.range), arr = SHEET.files[id][p.tab]; d.values.forEach(function (vals, i) { const ri = p.r0 - 1 + i; while (arr.length <= ri) arr.push([]); vals.forEach(function (v, j) { arr[ri][p.c0 + j] = v; if (v !== '') n++; }); }); });
  return { data: { totalUpdatedCells: n } }; } }; }; } }) };

// 메모리 Firestore(3단계: salesTodo · stockPresalesMails · stockPresalesState) — index.js를 부르기 전에 바꿔 끼움
const MEM = {};
function fsDoc(c, id) { return { id: id, get ref() { return fsDoc(c, id); },
  async get() { const k = c + '/' + id; return { exists: k in MEM, data: function () { return MEM[k] ? JSON.parse(JSON.stringify(MEM[k])) : undefined; } }; },
  async set(v, o) { const k = c + '/' + id, cur = (o && o.merge && MEM[k]) || {}; const nv = Object.assign({}, o && o.merge ? cur : {}); Object.keys(v).forEach(function (f) { if (v[f] && v[f].__del) delete nv[f]; else if (v[f] && v[f].__ts) nv[f] = 'TS'; else nv[f] = v[f]; }); MEM[k] = nv; },
  async delete() { delete MEM[c + '/' + id]; } }; }
function fsQuery(c, conds) { return { where: function (f, op, v) { return fsQuery(c, conds.concat([[f, op, v]])); }, async get() {
  const docs = Object.keys(MEM).filter(function (k) { return k.indexOf(c + '/') === 0; }).map(function (k) { return { id: k.slice(c.length + 1), data: MEM[k] }; })
    .filter(function (d) { return conds.every(function (q) { const x = d.data[q[0]]; return q[1] === '==' ? x === q[2] : q[1] === 'array-contains' ? (x || []).indexOf(q[2]) >= 0 : q[1] === 'in' ? q[2].indexOf(x) >= 0 : true; }); })
    .map(function (d) { const doc = fsDoc(c, d.id); return { id: d.id, ref: doc, data: function () { return JSON.parse(JSON.stringify(MEM[c + '/' + d.id])); } }; });
  return { empty: !docs.length, docs: docs }; } }; }
const fsMod = require.resolve('@google-cloud/firestore', { paths: [FN] });
require.cache[fsMod] = { id: fsMod, filename: fsMod, loaded: true, exports: { Firestore: function () { this.collection = function (c) { const q = fsQuery(c, []); q.doc = function (id) { return fsDoc(c, id); }; return q; }; },
  FieldValue: { serverTimestamp: function () { return { __ts: true }; }, delete: function () { return { __del: true }; }, increment: function (n) { return n; }, arrayUnion: function () { return []; } }, Timestamp: { now: function () { return { toMillis: function () { return Date.now(); } }; } } } };
const idx = require(path.join(FN, 'index.js'));
async function callIdx(fn, email, body) { me = email; let out = null; const res = { set: function () { return res; }, setHeader: function () {}, status: function () { return res; }, json: function (o) { out = o; }, send: function () {} }; await idx[fn]({ method: 'POST', body: body, headers: {} }, res); return out; }
const { chromium } = require('playwright');
const FNS = ['getWeeklySalesTest', 'saveWeeklySalesTest', 'getUsersTest', 'updateUserTest'];
async function open(b, who, width) {
  const p = await b.newPage({ viewport: { width: width || 1280, height: 900 }, deviceScaleFactor: 1.5 });
  p.on('pageerror', function (e) { console.log('PAGEERROR ' + who.email + ': ' + e.message); });
  await p.route('**/*', async function (r) {
    const url = r.request().url();
    if (url.startsWith('file:') || /fonts\.g/.test(url)) return r.continue();
    const fn = FNS.find(function (f) { return url.endsWith('/' + f); });
    if (fn) { const body = JSON.parse(r.request().postData() || '{}'); if (body.action === 'stockUpload') CAP.body = body; const out = await callIdx(fn, who.email, body); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }); }
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false}' });
  });
  await p.addInitScript(function (w) { localStorage.setItem('mro_session', JSON.stringify({ sessionToken: 'x', email: w.email, name: w.name, role: w.role, team: w.team, expiresAt: Date.now() + 3600e3 })); }, who);
  await p.goto('file://' + path.join(REPO, 'feed.html'), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
  await p.evaluate(function () {
    ['generic-loading-overlay', 'auth-loading-overlay'].forEach(function (i) { const e = document.getElementById(i); if (e) e.style.display = 'none'; });
    document.getElementById('nav-group-sales').style.display = ''; ['nav-weekly', 'nav-confirmed', 'nav-stock'].forEach(function (i) { document.getElementById(i).style.display = 'flex'; });
    if (session.email === ADMIN_EMAIL) { document.getElementById('nav-sales-settings').style.display = 'flex'; const nu = document.getElementById('nav-users'); if (nu) { nu.style.display = 'flex'; const g = nu.closest('.nav-group'); if (g) { g.style.display = ''; g.classList.remove('collapsed'); } } }
  });
  return p;
}
async function band(p, text) { await p.evaluate(function (t) { const old = document.getElementById('shot-band'); if (old) old.remove(); const d = document.createElement('div'); d.id = 'shot-band'; d.textContent = '👁 ' + t; d.style.cssText = 'background:#2b2340;color:#fff;font-weight:700;padding:8px 14px;border-radius:8px;margin:10px 0 0;font-size:14px'; const m = document.querySelector('.main'); m.insertBefore(d, m.firstChild); }, text); }
async function shot(p, name, sel) {
  await p.waitForTimeout(300);
  const H = await p.evaluate(function (s) { const e = document.querySelector(s); return Math.ceil(e.getBoundingClientRect().bottom + window.scrollY + 24); }, sel || '.main');
  const vp = p.viewportSize(); await p.setViewportSize({ width: vp.width, height: Math.max(700, H) }); await p.waitForTimeout(250);
  await p.screenshot({ path: path.join(OUT, name) }); console.log('shot ' + name);
}



const CAP = {};
const NAMES = {}; SHEET.users.forEach(function (u) { NAMES[u[1]] = u[0]; });
async function save(email, b) { return await callIdx('saveWeeklySalesTest', email, Object.assign({ sessionToken: 'x', idempotencyKey: 'k' + Math.random() }, b)); }
async function view(email, ym) { return await callIdx('getWeeklySalesTest', email, { sessionToken: 'x', view: 'stock', team: '동부', ym: ym }); }
async function upload(ym) { const r = await save(ADMIN, Object.assign({}, CAP.body, { mode: 'save', ym: ym })); console.log('UPLOAD ' + ym + ' ' + JSON.stringify([r.ok, r.error, r.todo && Object.keys(r.todo).filter(function (k) { return /^carry/.test(k); }).map(function (k) { return k + ':' + JSON.stringify(r.todo[k]); })])); }
// 줄 번호(동부 품목 순서)별 답: fn(i, it) → { month, method, reason } 또는 null(그대로)
async function answerAll(ym, fn) {
  const v = await view(ADMIN, ym), items = v.data.items, ans = [];
  items.forEach(function (it, i) { const a = fn(i, it); if (a) ans.push({ kind: it.kind, key: String(it.v[0]), month: a.month, method: a.method, reason: a.reason || '' }); });
  const r = await save(ADMIN, { action: 'stockAnswer', ym: ym, team: '동부', answers: ans });
  const who = {}; items.forEach(function (it) { who[it.who] = true; });
  const done = [];
  for (const nm of Object.keys(who)) { const d = await save(NAMES[nm], { action: 'stockDone', ym: ym, team: '동부', done: true }); done.push(nm + ':' + (d.ok || d.error)); }
  const f = await save(ADMIN, { action: 'stockFinal', ym: ym, team: '동부', done: true });
  console.log('ANSWER ' + ym + ' saved ' + JSON.stringify([r.ok, r.error, r.updatedRows]) + ' done ' + done.join(',') + ' final ' + JSON.stringify([f.ok, f.error, f.carry]));
}
(async function () {
  const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  // ① 화면에서 파일을 한 번 골라(미리 보기) 올릴 자료를 잡아 둠 → 같은 자료를 9·10·11월로 올림(가짜 — 같은 품목이 석 달 남아 있는 셈)
  const A = { email: ADMIN, name: '주재홍', role: '팀장', team: '동부' };
  let p = await open(b, A);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .sp-upbtn');
  await p.setInputFiles('#stock-view .sp-upbtn input[type=file]', { name: '실적자료_회계_202611.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: require('fs').readFileSync(XLSX) });
  await p.waitForSelector('#stock-view table.iv-mgr', { timeout: 20000 }); await p.close();
  // ② 9월: 5줄마다 1줄은 '10월 처리', 나머지 12월 · 최종 확정
  await upload('2026-09');
  await answerAll('2026-09', function (i, it) { return i % 5 === 0 ? { month: '2610', method: '마감 예정' } : { month: '2612', method: it.kind === '재고' ? '보관 중' : '마감 예정', reason: it.kind === '재고' ? '대구 사무소 창고' : '' }; });
  // ③ 10월 올림 → 9월에 10월 처리라던 줄이 🔒(1번째) · 나머지는 9월 답 미리 채움
  await upload('2026-10');
  const v10 = await view(ADMIN, '2026-10');
  console.log('OCT locks ' + v10.data.items.filter(function (it) { return Number(it.ans['밀린 횟수']) > 0; }).length + ' prefilled ' + v10.data.items.filter(function (it) { return it.ans['처리 예정월'] && !(Number(it.ans['밀린 횟수']) > 0); }).length + ' / ' + v10.data.items.length);
  // 10월 답: 🔒 줄 절반은 또 11월(→ 11월에 2번째 밀림), 절반은 1월 · 5줄마다 1줄(i%5==1)은 11월로 당김(→ 11월에 1번째)
  await answerAll('2026-10', function (i, it) {
    if (i % 10 === 0) return { month: '2611', method: '마감 예정', reason: '고객사 검수 지연(11/20 예정)' };
    if (i % 10 === 5) return { month: '2701', method: '보관 중', reason: '울산 사무소 창고 · 설비 교체 일정 변경' };
    if (i % 5 === 1) return { month: '2611', method: '마감 예정', reason: '' };
    return null;
  });
  // ④ 11월 올림
  await upload('2026-11');
  const v11 = await view(ADMIN, '2026-11');
  console.log('NOV overdue ' + JSON.stringify(v11.overdue));
  // ⑤ 화면: 박도윤(담당) 11월 입력 · 팀장 [예정월 지남] 탭 · 품목 목록
  const D = { email: 'dy.park@example.com', name: '박도윤', role: '담당', team: '동부' };
  p = await open(b, D); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  await band(p, '박도윤(동부 대구 담당) 11월 — 지난달 약속을 못 지킨 줄은 🔒(못 고침) + 못 지킨 이유 필수 · 나머지는 지난달 답이 미리 채워져 있음');
  await shot(p, 's4_1_member_input.png', '#stock-view');
  // 2026-12-09 한 번에 넣기: 🔒 줄 앞 칸을 고르고 → 처리 예정월·방법·미처리 원인 → [넣기]
  const ks = await p.$$eval('#stock-view tr.iv-lockrow .iv-chk', function (els) { return els.length; });
  for (let i = 0; i < ks; i++) await p.click('#stock-view tr.iv-lockrow >> nth=' + i + ' >> .iv-chk');
  await p.click('#sp-bk-mon'); await p.waitForSelector('.iv-mpick'); await p.click('.iv-mpick button[data-y="1"]'); await p.waitForTimeout(150);
  await band(p, '박도윤 — 한 번에 넣기 처리 예정월 칸을 누르면 줄 칸과 같은 달 고르기'); await shot(p, 's4_1a_bulk_pick.png', '#stock-view');
  await p.click('.iv-mpick button[data-v="27년01월"]'); await p.selectOption('#sp-bk-met', '마감 예정'); await p.fill('#sp-bk-rsn', '고객사 라인 정지(11/20~)로 입고 보류');
  await band(p, '박도윤 — 줄 앞 칸으로 ' + ks + '줄 고르고 처리 예정월·처리 방법·미처리 원인 적은 모습([넣기] 누르기 전)');
  await shot(p, 's4_1b_bulk_before.png', '#stock-view');
  await p.click('#sp-bk-go'); await p.waitForTimeout(300);
  await band(p, '박도윤 — [넣기] 뒤: 고른 줄에 한 번에 들어감(빨간 칸 사라짐) · [저장]을 눌러야 저장');
  await shot(p, 's4_1c_bulk_after.png', '#stock-view');
  await p.evaluate(function () { sp_.myTab = '선매출'; spRender_(); }); await p.waitForTimeout(300);
  console.log('PRE TAB ' + await p.evaluate(function () { return [!!document.querySelector('.sp-bulk'), document.querySelectorAll('#stock-view .iv-input .iv-chk').length, [...document.querySelectorAll('#sp-bk-met option')].map(function (o) { return o.textContent; }).join('/')]; }));
  await band(p, '박도윤 — 선매출 탭에도 같은 선택 칸·한 번에 넣기(처리 방법 목록은 잡이익)'); await shot(p, 's4_1d_bulk_pre.png', '#stock-view'); await p.close();
  // 2026-12-09 휴대폰(390px) 한 번에 넣기 줄
  p = await open(b, D, 390); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  await p.click('#stock-view tr.iv-lockrow >> nth=0 >> .iv-chk'); await p.click('#stock-view tr.iv-lockrow >> nth=1 >> .iv-chk');
  await p.evaluate(function () { sp_.sel = {}; spSelAll_(false); const k = spBulkRows_().filter(function (it) { return spVal_(it).lock; }).slice(0, 2); k.forEach(function (it) { sp_.sel[spKey_(it)] = true; }); spRender_(); document.querySelectorAll('.header-stack').forEach(function (h) { h.style.position = 'static'; }); });
  const bb = await p.$eval('.iv-panel', function (e) { e.scrollIntoView(); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y + window.scrollY }; });
  await p.screenshot({ path: path.join(OUT, 's4_5_mobile_bulk.png'), fullPage: true, clip: { x: 0, y: Math.max(0, bb.y - 70), width: 390, height: 420 } }); console.log('shot s4_5_mobile_bulk.png'); await p.close();
  p = await open(b, A); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .notif-tabs');
  await p.evaluate(function () { spTab_('지남'); }); await p.waitForTimeout(400);
  await band(p, '주재홍(동부 팀장) 11월 — [예정월 지남] 탭: 담당별 "약속 못 지킨" 기록(최근 3개월) + 🔒 품목 목록');
  await shot(p, 's4_2_lead_overdue.png', '#stock-view');
  await p.evaluate(function () { spTab_('목록'); }); await p.waitForTimeout(400);
  await band(p, '주재홍 11월 — [품목 목록]: 🔒 줄은 분홍 바탕 · 지난 약속 칸');
  await shot(p, 's4_3_lead_list.png', '#stock-view'); await p.close();
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
