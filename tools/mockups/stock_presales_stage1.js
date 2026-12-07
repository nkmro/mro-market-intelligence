// 재고·선매출 1단계 화면 확인 (2026-12-05) — 실제 feed.html + 실제 index.js(가짜 시트·가짜 로그인)로 끝까지 돌려 보고 화면을 찍음
// 실행: node stock_presales_stage1.js <저장소 폴더> <출력 폴더> <가짜 회계 파일.xlsx>
//   (가짜 회계 파일은 make_fake_accounting_xlsx.py로 만듦 — 회사·품목·금액 모두 가짜)
// 화면이 부르는 getWeeklySalesTest·saveWeeklySalesTest·getUsersTest·updateUserTest 요청을 이 스크립트 안의 index.js로 넘김(인터넷·운영 시트 없음)
const path = require('path');
const REPO = process.argv[2], OUT = process.argv[3], XLSX = process.argv[4];
const FN = path.join(REPO, 'cloud-run', 'mro-functions');
const ADMIN = 'jhjoo@nkmro.com';
let me = null;
const U = function (email, name, role, team, extra, m) { return [email, name, role, team, '활성', '', '', '', '', '', Date.UTC(2026, 11, 4) / 86400000 + 25569, extra || '', m]; };
const SHEET = {
  users: [U(ADMIN, '주재홍', '팀장', '동부', '', true), U('sj.kim@example.com', '김서준', '팀장', '서부', '', true), U('bm.jung@example.com', '정병민', '팀장', '중부', '영업지원', false), U('dy.park@example.com', '박도윤', '담당', '동부', '', false)],
  settings: [['실적관리파일_2026', 'F26']],
  files: { F26: { '실적-설정': [['키', '값', '설명']] } }, grid: {}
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
    if (fn) { const out = await callIdx(fn, who.email, JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }); }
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
(async function () {
  const b = await chromium.launch();
  // ⓪ 서부 팀장(올리기 권한) — 파일 고른 뒤 확인 단계
  const W = { email: 'sj.kim@example.com', name: '김서준', role: '팀장', team: '서부' };
  let p = await open(b, W);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-upbtn');
  await p.setInputFiles('#stock-view .iv-upbtn input[type=file]', { name: '실적자료_회계_202611.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: require('fs').readFileSync(XLSX) }); // 화면에는 실제 받는 파일 이름으로
  try { await p.waitForSelector('#stock-view table.iv-mgr', { timeout: 20000 }); } catch (e) { console.log('VIEW ' + (await p.textContent('#stock-view')).slice(0, 800)); throw e; }
  await band(p, '김서준(서부 팀장 · 재고/선매출 올리기 권한) 화면 — [📤 재고/선매출 올리기]로 회계 파일을 고른 뒤 확인 단계');
  await shot(p, '0_upload_uploader.png', '#stock-view');
  await p.click('#stock-view button.pri:has-text("목록 만들기")');
  await p.waitForSelector('#stock-view .cy-band.pf-green', { timeout: 20000 });
  console.log('MSG ' + await p.textContent('#stock-view .cy-band.pf-green'));
  await p.close();
  // ① 관리자 — 재고 보고서, 나래스틸계열 '미입력' 금액을 눌러 펼침
  const A = { email: ADMIN, name: '주재홍', role: '팀장', team: '동부' };
  p = await open(b, A);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-t');
  await p.evaluate(function () { const tr = [...document.querySelectorAll('#stock-view .iv-t tr')].find(function (x) { return /나래스틸계열/.test(x.textContent); }); tr.querySelectorAll('td.cl')[1].click(); });
  await p.waitForSelector('#stock-view .iv-sub');
  await band(p, '주재홍(관리자 · 동부 팀장) 화면 — 재고 보고서, 금액을 누르면 그 구매사 품목이 아래로 펼쳐짐(원본 정보 먼저, 가로 스크롤)');
  await shot(p, '1_admin_report.png', '#stock-view');
  // ③ 넓게 보기 + 품목 목록
  await p.setViewportSize({ width: 1900, height: 900 });
  await p.evaluate(function () { spWide_(); spTab_('목록'); });
  await band(p, '주재홍(관리자) 화면 — [⤢ 넓게 보기]를 누른 뒤 [품목 목록]: 왼쪽 메뉴가 접히고, 아이템키 → 답변 4칸 → 원본 칸 이름 그대로');
  await shot(p, '3_admin_wide_list.png', '#stock-view');
  await p.close();
  // ② 겸임 팀장 — 선매출 보고서(중부)
  const C = { email: 'bm.jung@example.com', name: '정병민', role: '팀장', team: '중부' };
  p = await open(b, C);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-t');
  await p.evaluate(function () { spTab_('선매출'); });
  await band(p, '정병민(중부·영업지원 겸임 팀장) 화면 — 선매출 보고서, 팀 고르기로 맡은 두 팀을 오감');
  await shot(p, '2_lead_presales.png', '#stock-view');
  await p.close();
  // ⑥ 사용자 현황
  p = await open(b, A);
  await p.evaluate(function () { switchView('users'); }); await p.waitForSelector('#users-view .user-chk');
  await band(p, '주재홍(관리자) 화면 — 관리 › 사용자 현황: [재고/선매출 올리기] = 시트 사용자팀마스터 M열 값을 그대로 보여 주고 저장');
  await shot(p, '6_users_permission.png', '#users-view');
  await p.close();
  await b.close();
  // 시트에 쓴 결과(탭·줄 수) 요약
  const F = SHEET.files.F26;
  console.log('TABS ' + Object.keys(F).join(',') + ' | 품목 ' + (F['재고선매출'].length - 1) + '줄 · 요약 ' + (F['재고선매출-요약'].length - 1) + '줄 · 진행 ' + (F['재고선매출-진행'].length - 1) + '줄');
})().catch(function (e) { console.error(e); process.exit(1); });
