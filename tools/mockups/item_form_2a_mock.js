// 2-가 시안(가짜 데이터) — 실제 feed.html 품목 수정 창. market_report_mock.js의 open()·band() 틀을 그대로 쓰고, 마지막 실행부만 품목 수정 창 3장으로 바꿈
// 실행: cd cloud-run/mro-functions && NODE_PATH=$(npm root -g):$(pwd)/node_modules node ../../tools/mockups/item_form_2a_mock.js <저장소> <출력 폴더> x
// 시황 리포트 시안 (가짜 데이터) — 실제 feed.html 화면 틀 위에 market_report_view.js를 그려 PNG로 저장
// 실행: cd cloud-run/mro-functions && NODE_PATH=$(npm root -g):$(pwd)/node_modules node ../../tools/mockups/market_report_mock.js <저장소 경로> <출력 폴더> x
// (playwright 필요. JOBS 환경변수로 화면 지정 가능: JOBS='[{"name":"a","w":1280,"s":"rpost4"}]')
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
  users: [U(ADMIN, '한지훈', '팀장', '동부', '', true, '본사'), U('sj.kim@example.com', '김서준', '팀장', '서부', '', true, '본사'), U('bm.jung@example.com', '정병민', '팀장', '중부', '영업지원', false, '본사'),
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
  const b = await chromium.launch();
  const A = { email: ADMIN, name: '한지훈', role: '팀장', team: '동부' };
  const ITEMS = [
    { itemId: 'A1000213457', customer: '한빛정밀', itemName: '방청 청비닐 봉투', manager: '박도윤', team: '동부', materials: '폴리에틸렌, VCI 방청제', status: '활성' },
    { itemId: 'A1000198821', customer: '대성기공', itemName: 'PVC 호스 25A', manager: '곽민수', team: '동부', materials: 'PVC', status: '활성' }];
  const USERS = [{ name: '박도윤' }, { name: '곽민수' }, { name: '김하늘' }];
  const jobs = [
    { name: 'i2a_old2_pc', w: 1280, id: 'A1000213457', band: '팀장(한지훈) 화면 — 품목 관리 › 기존 품목 수정(예전에 원자재 2개로 들어간 품목)' },
    { name: 'i2a_old2_m', w: 390, id: 'A1000213457', band: '팀장 화면(모바일) — 기존 품목 수정(원자재 2개)' },
    { name: 'i2a_new1_pc', w: 1280, id: '', ai: ['나일론'], band: '팀장(한지훈) 화면 — 품목 관리 › 새 품목 등록 후 AI 추천(1개만)' }];
  for (const j of jobs) {
    const p = await open(b, A, j.w);
    await p.evaluate(function () { switchView('items'); }); await p.waitForTimeout(800);
    await band(p, j.band);
    await p.evaluate(function (o) {
      itemsState.items = o.items; itemsState.teamUsers = o.users; itemsState.customers = [{ name: '한빛정밀' }, { name: '대성기공' }];
      openItemForm(o.id || null);
      if (!o.id) { document.getElementById('item-name-input').value = '나일론 슬링벨트 1t'; document.getElementById('item-customer-input').value = '대성기공'; showItemCodeField(true); document.getElementById('item-material-code-input').value = 'A1000187310'; itemsState.selectedMaterials = o.ai; renderMaterialTags(); }
      const ov = document.getElementById('item-form-overlay'); const bn = document.createElement('div'); bn.textContent = document.getElementById('shot-band').textContent; bn.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;z-index:99999;background:#2b2340;color:#fff;font-weight:700;padding:8px 14px;border-radius:8px;font-size:14px'; ov.appendChild(bn); document.getElementById('shot-band').remove();
    }, { items: ITEMS, users: USERS, id: j.id, ai: j.ai });
    await p.waitForTimeout(500);
    await p.setViewportSize({ width: j.w, height: j.w < 500 ? 900 : 860 }); await p.waitForTimeout(300);
    await p.screenshot({ path: require('path').join(OUT, j.name + '.png') });
    console.log('shot', j.name);
    await p.close();
  }
  await b.close();
})();
