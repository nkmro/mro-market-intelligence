// 재고·선매출 2단계 화면 확인 (2026-12-07 — 1단계 스크립트를 바탕으로, 담당 입력·팀장 현황·답변 방식) — 실제 feed.html + 실제 index.js(가짜 시트·가짜 로그인)로 끝까지 돌려 보고 화면을 찍음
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
    U('dy.park@example.com', '박도윤', '담당', '동부', '', false, '대구'), U('hn.kim@example.com', '김하늘', '일반', '동부', '', false, '대구'), U('ms.kwak@example.com', '곽민수', '담당', '동부', '', false, '포항'), U('jh.lee@example.com', '이지훈', '일반', '동부', '', false, '울산')],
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
  const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const W = { email: 'sj.kim@example.com', name: '김서준', role: '팀장', team: '서부' };
  let p = await open(b, W);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .sp-upbtn');
  await p.setInputFiles('#stock-view .sp-upbtn input[type=file]', { name: '실적자료_회계_202611.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: require('fs').readFileSync(XLSX) });
  await p.waitForSelector('#stock-view table.iv-mgr', { timeout: 20000 });
  await p.click('#stock-view button.pri:has-text("목록 만들기")');
  await p.waitForSelector('#stock-view .cy-band.pf-green', { timeout: 20000 });
  await p.close();
  const F = SHEET.files.F26['재고선매출'], who = {}; F.slice(1).forEach(function (r) { if (r[1] === '동부') who[r[32]] = (who[r[32]] || 0) + 1; }); console.log('ANSWERERS 동부 ' + JSON.stringify(who));
  // ② 담당 박도윤: 몇 줄 채우고, 한 줄은 붙여넣기, 한 줄은 틀린 달
  const D = { email: 'dy.park@example.com', name: '박도윤', role: '담당', team: '동부' };
  p = await open(b, D);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-input');
  const info = await p.evaluate(function () { return { rows: document.querySelectorAll('#stock-view tr[data-k]').length, mine: sp_.res.mine, nav: getComputedStyle(document.getElementById('nav-stock')).display }; }); console.log('MEMBER ' + JSON.stringify(info));
  const ins = await p.$$('#stock-view .iv-mon');
  await ins[0].fill('2701'); await ins[0].evaluate(function (e) { e.blur(); });
  await p.selectOption('#stock-view tr[data-k] >> nth=0 >> select', '보관 중'); // 2026-12-08 보관 중 = 어디에 보관 중인지(미처리 원인) 필수 → 빨간 칸
  // 붙여넣기(2·3번째 줄): 처리 예정월 · 처리 방법
  await p.evaluate(function () { const el = document.querySelectorAll('#stock-view .iv-mon')[1]; const dt = new DataTransfer(); dt.setData('text', '26년12월\t입고 예정\n2612\t부분납품\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForTimeout(300);
  await p.selectOption('#stock-view tr[data-k] >> nth=4 >> select', '기타'); console.log('OTHER focus ' + await p.evaluate(function () { return document.activeElement && document.activeElement.className; }));
  await p.click('#stock-view tr[data-k] >> nth=5 >> .iv-mon'); await p.waitForSelector('.iv-mpick');
  console.log('PICK ' + await p.evaluate(function () { return document.querySelector('.iv-mpick button[data-y="-1"]').disabled + ' ' + [...document.querySelectorAll('.iv-mpick .iv-mpg button')].map(function (b) { return b.textContent + (b.disabled ? '×' : ''); }).join(' ') + ' | ' + document.querySelector('.iv-mpick b').textContent; }));
  await band(p, '박도윤 화면 — 처리 예정월 칸을 누르면 달 고르기(11월 자료 → 12월부터 고를 수 있음)');
  await p.screenshot({ path: OUT + '/s2_5_monthpick.png', clip: await p.evaluate(function () { const r = document.querySelector('.iv-mpick').getBoundingClientRect(), t = document.querySelector('#stock-view .iv-input').getBoundingClientRect(); return { x: t.left, y: Math.max(0, r.top - 300), width: Math.min(900, t.width), height: 300 + r.height + 30 }; }) });
  await p.click('.iv-mpick .iv-mpg button:has-text("3월") >> nth=0').catch(function () {});
  await p.click('.iv-mpick button[data-y="1"]'); await p.click('.iv-mpick .iv-mpg button >> nth=2');
  console.log('PICKED ' + await p.evaluate(function () { return document.querySelectorAll('#stock-view .iv-mon')[5].value + ' open=' + !!document.querySelector('.iv-mpick'); }));
  const ins2 = await p.$$('#stock-view .iv-mon'); if (ins2[3]) { await ins2[3].fill('2610'); await ins2[3].evaluate(function (e) { e.blur(); }); }
  await band(p, '박도윤(동부 대구 사무소 담당) 화면 — 내 품목만 · 처리 예정월·처리 방법·미처리 원인 입력 · 엑셀 붙여넣기 · 빨간 칸 = 아직 안 채움/틀림');
  await shot(p, 's2_1_member_input.png', '#stock-view');
  // 2026-12-07 틀 고정: 표를 오른쪽 끝까지 밀어도 아이템키~미처리 원인 5칸은 그대로 · 좁은 화면(1100px)에서도
  await p.keyboard.press('Escape');
  for (const vw of [1280, 1100]) {
    await p.setViewportSize({ width: vw, height: 900 }); await p.evaluate(function () { spRender_(); }); await p.waitForTimeout(300);
    const fz = await p.evaluate(function () { const w = document.querySelector('#stock-view table.iv-input').closest('.pf-tablewrap'); w.scrollLeft = w.scrollWidth; const c = document.querySelectorAll('#stock-view table.iv-input tr')[1].cells; return [document.querySelectorAll('#stock-view .sp-frz').length, Math.round(c[4].getBoundingClientRect().left - w.getBoundingClientRect().left), w.clientWidth]; });
    console.log('FREEZE ' + vw + ' ' + JSON.stringify(fz)); await shot(p, 's2_1b_freeze_' + vw + '.png', '#stock-view');
  }
  await p.setViewportSize({ width: 1280, height: 900 }); await p.evaluate(function () { spRender_(); });
  // 2026-12-07 넓게 보기 중 Esc = 원래 크기 · 달력이 열려 있으면 Esc는 달력만 닫음
  await p.evaluate(function () { spWide_(); }); const w1 = await p.evaluate(function () { return document.body.classList.contains('sp-wide'); });
  await p.click('#stock-view input[data-f="month"]'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  const w2 = await p.evaluate(function () { return [document.body.classList.contains('sp-wide'), !!document.querySelector('.sp-mp, [class*="mpick"]')]; });
  await p.keyboard.press('Escape'); await p.waitForTimeout(150); const w3 = await p.evaluate(function () { return document.body.classList.contains('sp-wide'); });
  console.log('ESC wide ' + JSON.stringify([w1, w2, w3]));
  await p.click('#sp-bar button:has-text("저장")'); await p.waitForSelector('#stock-view .cy-band', { timeout: 20000 });
  console.log('SAVE ' + await p.textContent('#stock-view .cy-band'));
  // 나머지 다 채우고 입력 완료
  await p.evaluate(function () { const r = sp_.res; r.data.items.forEach(function (it) { const v = spVal_(it); if (spBad_(v, r.ym).month) spEdit_(spKey_(it), 'month', '27년02월'); if (spBad_(v, r.ym).method) { spEdit_(spKey_(it), 'method', '반품'); } if (spBad_(spVal_(it), r.ym).reason) spEdit_(spKey_(it), 'reason', '부분 입고 대기'); }); sp_.myTab = '선매출'; spRender_(); sp_.myTab = '재고'; spRender_(); });
  await p.click('#sp-bar button:has-text("입력 완료")'); await p.waitForTimeout(1500);
  console.log('DONE ' + await p.textContent('#stock-view .cy-band') + ' | bar ' + await p.textContent('#sp-bar'));
  await band(p, '박도윤 화면 — [입력 완료] 뒤: 칸이 잠기고 [완료 취소]로만 다시 고칠 수 있음');
  await shot(p, 's2_2_member_done.png', '#stock-view');
  await p.close();
  // ③ 팀장(관리자) — 담당 답변 현황 · 답변 받는 사람 [바꾸기] 펼침 · 품목 목록 답변자 칸 · 내 입력 탭
  const A = { email: ADMIN, name: '주재홍', role: '팀장', team: '동부' };
  p = await open(b, A);
  await p.evaluate(function () { switchView('stock'); }); await p.waitForSelector('#stock-view .iv-t');
  await shot(p, 's2_3c_lead_tools.png', '#stock-view'); // 2026-12-07 관리 줄: [재고/선매출 올리기] [👥 답변 받는 방식 바꾸기] + 작은 설명
  await p.click('#stock-view button:has-text("답변 받는 방식 바꾸기")'); console.log('MODEBTN open ' + await p.evaluate(function () { return sp_.modeOpen && !!document.querySelector('#stock-view .iv-mode.open'); }));
  await band(p, '주재홍(동부 팀장) 화면 — 답변 받는 사람 [바꾸기](다음 달 자료부터) · 담당 답변 현황 · 탭 [✎ 내 입력] = 팀장이 직접 답할 품목');
  await shot(p, 's2_3_lead_status.png', '#stock-view');
  // 2026-12-07 좁은 화면(휴대폰): 올리기 버튼·기한 배지가 줄바꿈돼도 붙지 않게
  await p.setViewportSize({ width: 440, height: 900 }); await p.evaluate(function () { spRender_(); }); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(OUT, 's2_3b_lead_mobile.png'), clip: { x: 0, y: 0, width: 440, height: 520 } });
  await p.setViewportSize({ width: 1280, height: 900 }); await p.evaluate(function () { spRender_(); });
  await p.evaluate(function () { sp_.modeOpen = false; spTab_('내입력'); });
  console.log('ASSIGN ' + JSON.stringify(await p.evaluate(function () { return sp_.res.assign; })));
  await band(p, '주재홍(동부 팀장) 화면 — [✎ 내 입력]: 팀장에게 온 품목을 구매사담당 이름별로 담당(소장)에게 [넘기기](다음 달부터 자동) · 남은 것은 팀장이 직접 입력');
  await shot(p, 's2_4_lead_myinput.png', '#stock-view');
  await p.selectOption('#sp-asg-0', '곽민수'); await p.click('.iv-asg button >> nth=0'); await p.waitForTimeout(1500);
  console.log('ASSIGNED ' + await p.textContent('#stock-view .cy-band') + ' | now ' + JSON.stringify(await p.evaluate(function () { return sp_.res.assign; })));
  await band(p, '주재홍 화면 — [넘기기] 뒤: 그 이름 품목이 곽민수에게 넘어가고, 아래에 "지금 넘겨 둔 것" 표시');
  await shot(p, 's2_6_lead_assigned.png', '#stock-view');
  await p.evaluate(function () { spTab_('목록'); });
  console.log('LIST answerer col ' + await p.evaluate(function () { return [...document.querySelectorAll('#stock-view .iv-t tr.wk-h1 th')].map(function (t) { return t.textContent; }).slice(0, 7).join('|'); }));
  // 2026-12-07 팀장 품목 목록 틀 고정(~답변자 6칸) · 보고서 펼친 세부 표 위 가로 막대
  const lf = await p.evaluate(function () { const w = document.querySelector('#stock-view table[data-frz="6"]').closest('.pf-tablewrap'); w.scrollLeft = w.scrollWidth; return document.querySelectorAll('#stock-view table[data-frz="6"] .sp-frz-end').length; });
  console.log('LIST FREEZE end-cells ' + lf);
  // 2026-12-07 긴 미처리 원인(100자)도 칸이 220px 안팎에서 멈추고(… · 마우스 올리면 전체) 틀 고정이 유지되는지 · 넓게 보기 Esc 안내
  const lr = await p.evaluate(function () { const it = sp_.res.data.items[0]; it.ans['미처리 원인'] = '가'.repeat(100); spWide_(); spTab_('목록'); const c = document.querySelector('#stock-view table[data-frz="6"] .sp-rsn'); const r = [Math.round(c.closest('td').getBoundingClientRect().width), document.querySelectorAll('#stock-view table[data-frz="6"] .sp-frz-end').length, (document.querySelector('#stock-view .sp-widebox small') || {}).textContent]; it.ans['미처리 원인'] = ''; return r; });
  console.log('LONG reason ' + JSON.stringify(lr)); await shot(p, 's2_7b_wide_hint.png', '#stock-view'); await p.evaluate(function () { spWide_(); }); await shot(p, 's2_7_lead_list_freeze.png', '#stock-view');
  const dd = await p.evaluate(function () { spTab_('재고'); const b = document.querySelector('#stock-view [onclick^="spExpand_"]'); if (!b) return 'no expand'; b.click(); const ls = document.querySelector('#stock-view .iv-listscroll'); const bar = ls && ls.previousElementSibling; ls.scrollLeft = ls.scrollWidth; return [!!ls, bar && bar.className, bar && bar.style.display, ls && ls.scrollWidth > ls.clientWidth, [...ls.querySelectorAll('tr')[0].cells].slice(0, 7).map(function (c) { return c.textContent; }).join('|'), ls.querySelectorAll('.sp-frz-end').length]; });
  console.log('DRILL topbar ' + JSON.stringify(dd));
  await p.evaluate(function () { if (!document.body.classList.contains('sp-wide')) spWide_(); }); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  const e1 = await p.evaluate(function () { return [!!sp_.open, document.body.classList.contains('sp-wide')]; });
  await p.keyboard.press('Escape'); await p.waitForTimeout(150); const e2 = await p.evaluate(function () { return document.body.classList.contains('sp-wide'); });
  console.log('ESC drill ' + JSON.stringify([e1, e2])); const dd2 = await p.evaluate(function () { const b = document.querySelector('#stock-view [onclick^="spExpand_"]'); b.click(); return !!sp_.open; }); await shot(p, 's2_8_report_drill.png', '#stock-view');
  // 방식 바꾸기
  await p.evaluate(function () { sp_.modeOpen = true; spRender_(); });
  await p.click('#stock-view .iv-mopt:has-text("고객사 담당 방식") input'); await p.waitForTimeout(1500);
  console.log('MODE ' + await p.textContent('#stock-view .cy-band') + ' | sheet ' + JSON.stringify(SHEET.files.F26['실적-설정'][1]));
  await p.close(); await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
