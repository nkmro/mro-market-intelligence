// 재고·선매출 3단계 화면 확인 (2026-12-07 — 2단계 스크립트 바탕 + 메모리 Firestore: 메뉴 NEW · 팀장 최종 확정 · 메일 글자) — 실제 feed.html + 실제 index.js(가짜 시트·가짜 로그인)로 끝까지 돌려 보고 화면을 찍음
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


function todosOf(email) { return Object.keys(MEM).filter(function (k) { return k.indexOf('salesTodo/stock') === 0 && (MEM[k].recipients || []).indexOf(email) >= 0; }).map(function (k) { return k.slice(10); }); }
(async function () {
  const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const W = { email: 'sj.kim@example.com', name: '김서준', role: '팀장', team: '서부' };
  let p = await open(b, W);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .sp-upbtn');
  await p.setInputFiles('#stock-view .sp-upbtn input[type=file]', { name: '실적자료_회계_202611.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: require('fs').readFileSync(XLSX) });
  await p.waitForSelector('#stock-view table.iv-mgr', { timeout: 20000 });
  await p.click('#stock-view button.pri:has-text("목록 만들기")');
  await p.waitForSelector('#stock-view .cy-band.pf-green', { timeout: 20000 });
  await p.close();
  console.log('AFTER UPLOAD mails ' + Object.keys(MEM).filter(function (k) { return k.indexOf('stockPresalesMails/') === 0; }).join(','));
  console.log('NEW 박도윤 ' + todosOf('dy.park@example.com') + ' | 곽민수 ' + todosOf('ms.kwak@example.com') + ' | 주재홍 ' + todosOf(ADMIN));
  // 담당 메뉴 NEW 화면
  const D = { email: 'dy.park@example.com', name: '박도윤', role: '담당', team: '동부' };
  p = await open(b, D); await p.evaluate(function () { return loadWeeklyBadge_(); }); await p.waitForTimeout(400);
  console.log('MEMBER NEW ' + JSON.stringify(await p.evaluate(function () { return [getComputedStyle(document.getElementById('nav-stock-new')).display, document.getElementById('nav-stock-new').title, getComputedStyle(document.getElementById('nav-weekly-new')).display]; })));
  await p.screenshot({ path: OUT + '/s3_1_member_new.png', clip: { x: 0, y: 0, width: 360, height: 640 } });
  await p.close();
  // 동부 답변자 모두: 답 채우고 입력 완료(서버 직접)
  const ems = { '박도윤': 'dy.park@example.com', '곽민수': 'ms.kwak@example.com', '주재홍': ADMIN };
  for (const nm of Object.keys(ems)) {
    const v = await callIdx('getWeeklySalesTest', ems[nm], { sessionToken: 'x', view: 'stock', team: '동부' });
    const mine = (v.data ? v.data.items : []).filter(function (it) { return it.who === nm; });
    if (!mine.length) continue;
    const ans = mine.map(function (it) { return { kind: it.kind, key: String(it.v[0]), month: '2612', method: it.kind === '재고' ? '반품' : '잡이익', reason: '' }; });
    const r1 = await callIdx('saveWeeklySalesTest', ems[nm], { sessionToken: 'x', idempotencyKey: 'k' + Math.random(), action: 'stockAnswer', ym: v.ym, team: '동부', answers: ans });
    const r2 = await callIdx('saveWeeklySalesTest', ems[nm], { sessionToken: 'x', idempotencyKey: 'k' + Math.random(), action: 'stockDone', ym: v.ym, team: '동부', done: true });
    console.log('DONE ' + nm + ' ' + JSON.stringify([r1.ok, r2.ok, r2.todo, r2.mail, r2.error]));
  }
  console.log('NEW after all done: 주재홍 ' + todosOf(ADMIN) + ' | 박도윤 ' + todosOf('dy.park@example.com') + ' | mails ' + Object.keys(MEM).filter(function (k) { return k.indexOf('stockPresalesMails/alldone') === 0; }));
  // 팀장 화면: 최종 확정 준비 → 누르기
  const L = { email: ADMIN, name: '주재홍', role: '팀장', team: '동부' };
  p = await open(b, L); await p.evaluate(function () { loadWeeklyBadge_(); switchView('stock'); }); await p.waitForSelector('#stock-view .sp-final');
  console.log('LEAD NEW ' + await p.evaluate(function () { return getComputedStyle(document.getElementById('nav-stock-new')).display + ' ' + document.getElementById('nav-stock-new').title; }));
  console.log('FOLD ' + await p.evaluate(function () { const t = document.querySelector('#stock-view .cf-mgrs'); return [t && t.style.display, !!document.querySelector('#stock-view .wk-fold')]; }));
  await band(p, '주재홍(동부 팀장) — 담당 모두 [입력 완료] → 담당 현황은 접히고 [최종 확정] 준비 · 메뉴 재고·선매출 NEW');
  await shot(p, 's3_2_lead_ready.png', '#stock-view');
  await p.click('#stock-view .wk-fold'); console.log('UNFOLD ' + await p.evaluate(function () { return document.querySelector('#stock-view .cf-mgrs').style.display; }));
  await p.click('#stock-view .sp-final button.btn-primary'); await p.waitForSelector('#stock-view .sp-final.ok', { timeout: 15000 });
  console.log('FINAL ' + await p.textContent('#stock-view .sp-final.ok') + ' | NEW ' + todosOf(ADMIN) + ' | state ' + JSON.stringify(MEM['stockPresalesState/finals']));
  await band(p, '주재홍 — [최종 확정] 뒤: ③ 팀장 최종 확정 · 배지 ✓ 최종 확정 · 관리자는 [최종 확정 취소]');
  await shot(p, 's3_3_lead_final.png', '#stock-view');
  await p.close();
  // 담당: 잠김
  p = await open(b, D); await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  console.log('MEMBER LOCK ' + JSON.stringify(await p.evaluate(function () { return [document.querySelectorAll('#stock-view .iv-input input:not([disabled])').length, document.getElementById('sp-bar').textContent]; })));
  const rr = await callIdx('saveWeeklySalesTest', 'dy.park@example.com', { sessionToken: 'x', idempotencyKey: 'k' + Math.random(), action: 'stockDone', ym: '2026-11', team: '동부', done: false }); console.log('UNDO after final ' + rr.error);
  await band(p, '박도윤 화면 — 팀장 최종 확정 뒤: 읽기만(🔒)');
  await shot(p, 's3_4_member_locked.png', '#stock-view'); await p.close();
  // 임원: NEW → 열면 꺼짐
  const X = { email: 'ex.choi@example.com', name: '최임원', role: '임원', team: '본사' };
  p = await open(b, X); await p.evaluate(function () { return loadWeeklyBadge_(); }); await p.waitForTimeout(300);
  const x1 = await p.evaluate(function () { return [getComputedStyle(document.getElementById('nav-stock-new')).display, document.getElementById('nav-stock-new').title]; });
  await p.screenshot({ path: OUT + '/s3_5_exec_new.png', clip: { x: 0, y: 0, width: 360, height: 640 } });
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .wk-top'); await p.waitForTimeout(500);
  console.log('EXEC NEW ' + JSON.stringify(x1) + ' → after open ' + await p.evaluate(function () { return getComputedStyle(document.getElementById('nav-stock-new')).display; }));
  await p.close();
  // 관리자 취소
  const un = await callIdx('saveWeeklySalesTest', ADMIN, { sessionToken: 'x', idempotencyKey: 'k' + Math.random(), action: 'stockFinal', ym: '2026-11', team: '동부', done: false });
  console.log('UNFINAL ' + JSON.stringify([un.ok, un.todo]) + ' state ' + JSON.stringify(MEM['stockPresalesState/finals']) + ' NEW ' + todosOf(ADMIN));
  // 메일 글자(올림 · 독촉 · 모두 완료) 미리보기
  const sm = require(path.join(FN, 'lib', 'stockMail.js')), pc = require(path.join(FN, 'lib', 'perfCloseMail.js'));
  const info = { ym: '2026-11', year: 2026, month: 11, team: '동부', kind: 'upload', first: true, due: '12/12(토)', when: '', total: { stock: 24, pre: 7, left: 31 }, people: 3, done: [] };
  const pages = [sm.mailParts(info, { email: 'a@nkmro.com', name: '박도윤', kind: 'mgr', mine: { stock: 12, pre: 2, left: 14 } }, pc.APP_URL),
    sm.mailParts(Object.assign({}, info, { kind: 'remind', when: '내일' }), { email: 'a@nkmro.com', name: '곽민수', kind: 'mgr', mine: { stock: 7, pre: 2, left: 9 } }, pc.APP_URL),
    sm.mailParts(Object.assign({}, info, { kind: 'alldone', done: [{ name: '곽민수', at: '2026-12-10 14:20' }, { name: '박도윤', at: '2026-12-08 10:05' }, { name: '주재홍', at: '2026-12-10 16:40' }] }), { email: 'a@nkmro.com', name: '주재홍', kind: 'lead' }, pc.APP_URL)];
  p = await b.newPage({ viewport: { width: 1900, height: 900 }, deviceScaleFactor: 1 });
  await p.setContent('<div style="display:flex;gap:16px;align-items:flex-start;background:#eee;padding:16px">' + pages.map(function (x) { return '<div style="width:600px"><div style="font:600 13px sans-serif;margin:0 0 6px">제목: ' + x.subject.replace(/</g, '&lt;') + '</div>' + pc.buildHtml(x).replace(/^[\s\S]*<body[^>]*>/, '').replace(/<\/body>[\s\S]*$/, '') + '</div>'; }).join('') + '</div>');
  await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/s3_6_mails.png', fullPage: true }); console.log('shot s3_6_mails.png');
  await p.close(); await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
