// node tests/sales_todo_tests.js — 2026-11-30 실적 관리 팀장 할 일 NEW(lib/salesTodo.js + index.js 연결 + feed.html 메뉴). 가짜 값만, 네트워크·Firestore 없음.
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const st = require(path.join(__dirname, '..', 'lib', 'salesTodo.js'));
const teamsLib = require(path.join(__dirname, '..', 'lib', 'teams.js'));
// 사용자팀마스터 줄(A 이메일, B 이름, C 역할, D 팀, E 상태 … L 겸임)
const U = (email, name, role, team, active, extra) => { const r = [email, name, role, team, active ? '활성' : '비활성']; while (r.length < teamsLib.EXTRA_COL) r.push(''); r[teamsLib.EXTRA_COL] = extra || ''; return r; };
const users = [U('lead@nkmro.com', '김팀장', '팀장', '가산', true), U('m1@nkmro.com', '나주', '담당', '가산', true), U('lead2@nkmro.com', '이팀장', '팀장', '다대', true, '마루'), U('old@nkmro.com', '박팀장', '팀장', '라온', false)];
t('R1 받는 사람 = 그 팀 활성 팀장', JSON.stringify(st.recipients(users, '가산', 'admin@nkmro.com')) === '["lead@nkmro.com"]');
t('R2 겸임 팀도 받음 / 팀장 없는(비활성) 팀은 관리자', JSON.stringify(st.recipients(users, '마루', 'admin@nkmro.com')) === '["lead2@nkmro.com"]' && JSON.stringify(st.recipients(users, '라온', 'Admin@nkmro.com')) === '["admin@nkmro.com"]');
const W = (o) => st.weeklyOn(Object.assign({ three: true, isCurrent: true, teamDone: false, counts: { 가산: 3, 나주: 2 }, mdone: { 가산: {}, 나주: {} } }, o));
t('W1 3단계·지금 주차·담당 모두 완료·팀 확정 전 → 켬', W({}) === true);
t('W2 한 명이라도 미완료 / 팀 확정됨 / 2단계 / 지난 주차 → 끔', W({ mdone: { 가산: {} } }) === false && W({ teamDone: true }) === false && W({ three: false }) === false && W({ isCurrent: false }) === false);
t('W3 고객사 없는 담당(counts 0)은 조건에서 빠짐 / 담당이 아무도 없으면 끔', W({ counts: { 가산: 3, 다대: 0 }, mdone: { 가산: {} } }) === true && W({ counts: {}, mdone: {} }) === false);
t('A1 쓰기 계획을 읽은 줄에 반영(2행부터, 열 A~Z)', JSON.stringify(st.applyWrites([['a', 'b'], ['c']], [{ range: 'B3', values: ['X'] }, { range: 'A5:C5', values: [1, 2, 3] }])) === JSON.stringify([['a', 'b'], ['c', 'X'], [], [1, 2, 3]]));
// 확정 실적: 실적-확정 줄(A 연 B 월 C 팀 D 시스템구매사명 … G 담당) · 실적-확정진행 줄(A 연 B 월 C 팀 D 단계 E 담당 F 누가 G 언제)
const cs = require(path.join(__dirname, '..', 'lib', 'confirmedSales.js'));
const conf = (name, mgr) => { const r = new Array(cs.CONF_COLS).fill(''); r[0] = 2026; r[1] = 11; r[2] = '가산'; r[3] = name; r[6] = mgr; r[7] = 100; r[8] = 10; return r; };
const confRows = [conf('가산정밀', '가산'), conf('나주금속', '나주')];
const P = (stage, who) => [2026, 11, '가산', stage, who || '', 'x@nkmro.com', '2026-11-30 10:00'];
const up = P(cs.ST_UPLOAD);
t('C1 담당 둘 다 확정·최종 확정 전 → 켬', st.confirmedOn(confRows, [up, P(cs.ST_CONFIRM, '가산'), P(cs.ST_CONFIRM, '나주')], 2026, 11, '가산') === true);
t('C2 한 명 미확정 / 확정 취소 / 최종 확정 → 끔', st.confirmedOn(confRows, [up, P(cs.ST_CONFIRM, '가산')], 2026, 11, '가산') === false
  && st.confirmedOn(confRows, [up, P(cs.ST_CONFIRM, '가산'), P(cs.ST_CONFIRM, '나주'), P(cs.ST_CANCEL, '나주')], 2026, 11, '가산') === false
  && st.confirmedOn(confRows, [up, P(cs.ST_CONFIRM, '가산'), P(cs.ST_CONFIRM, '나주'), P(cs.ST_FINAL)], 2026, 11, '가산') === false);
t('C3 그 달 줄이 없으면 끔', st.confirmedOn([], [up], 2026, 11, '가산') === false);
// 2026-12-14 확정 실적 담당 NEW(confirmedInput): 3단계 · 최종 확정 전 · 아직 [확정] 안 한 담당(이메일)
const users2 = users.concat([U('ga@nkmro.com', '가산', '담당', '가산', true), U('ga2@nkmro.com', '가산', '담당', '다대', true), U('gone@nkmro.com', '나주', '담당', '가산', false)]);
const CI = (prog, two, rows) => st.confirmedInputRecipients(rows || confRows, prog, 2026, 11, '가산', !!two, users2);
t('D1 올린 직후 = 고객사 있는 담당 둘 다(같은 이름이면 그 팀 사람, 비활성 제외)', JSON.stringify(CI([up])) === '["ga@nkmro.com","m1@nkmro.com"]', CI([up]));
t('D2 [확정]한 담당은 빠짐 · 확정 취소하면 다시 들어옴', JSON.stringify(CI([up, P(cs.ST_CONFIRM, '가산')])) === '["m1@nkmro.com"]' && JSON.stringify(CI([up, P(cs.ST_CONFIRM, '가산'), P(cs.ST_CANCEL, '가산')])) === '["ga@nkmro.com","m1@nkmro.com"]');
t('D3 모두 확정 / 최종 확정 / 2단계 팀 / 그 달 줄 없음 → 아무도 없음(끔)', CI([up, P(cs.ST_CONFIRM, '가산'), P(cs.ST_CONFIRM, '나주')]).length === 0 && CI([up, P(cs.ST_FINAL)]).length === 0 && CI([up], true).length === 0 && CI([up], false, []).length === 0);
t('D4 id = confirmedInput_팀_연_월', st.confirmedInputId('가산', 2026, 11) === 'confirmedInput_가산_2026_11');
const bi = st.forBadge([{ id: 'confirmedInput_가산_2026_11', data: { kind: 'confirmedInput', team: '가산', year: 2026, month: 11, markedAt: Date.UTC(2026, 10, 10), recipients: ['m1@nkmro.com'] } }], Date.UTC(2026, 10, 30));
t('D5 배지 목록: 담당 NEW는 최종 확정까지 유지 · 받는 사람 목록은 화면으로 안 보냄', bi.length === 1 && bi[0].kind === 'confirmedInput' && bi[0].month === 11 && !('recipients' in bi[0]), bi);
const NOW = Date.UTC(2026, 10, 30);
const b = st.forBadge([{ id: 'weekly_가산', data: { kind: 'weekly', team: '가산', year: 2026, month: 11, label: '4주차', markedAt: NOW - 86400000, recipients: ['x'] } },
  { id: 'weekly_다대', data: { kind: 'weekly', team: '다대', year: 2026, month: 11, label: '2주차', markedAt: NOW - 9 * 86400000 } },
  { id: 'confirmed_가산_2026_10', data: { kind: 'confirmed', team: '가산', year: 2026, month: 10, markedAt: NOW - 30 * 86400000 } }], NOW);
t('B1 배지 목록: 주간 8일 지난 것 뺌, 확정은 최종 확정까지 유지, 받는 사람 목록은 화면으로 안 보냄', b.length === 2 && b[0].kind === 'weekly' && b[0].label === '4주차' && b[1].kind === 'confirmed' && b[1].month === 10 && !('recipients' in b[0]));
// index.js 연결 위치
const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
t('I1 담당 완료·완료 취소(대신 포함) 뒤 / 팀 확정·완료 취소 뒤 주간 할 일 갱신(지금 주차만)', (SRC.match(/salesTodoSync_\(salesTodo\.weeklyId\(lead\.team\)/g) || []).length === 2 && SRC.indexOf('if (en.isCurrent) {\n            const mdAfter') > 0 && SRC.indexOf('if (three && en.isCurrent) {\n          todo = await salesTodoSync_') > 0);
t('I2 확정 실적: 다시 올리기·담당 정하기·확정·확정 취소·최종 확정 뒤 갱신', (SRC.match(/await cfTodo\(/g) || []).length === 3 && SRC.indexOf("if (r.ok) r.todo = await cfTodo([Number(b.month)], [], [plan.write]);") > 0);
t('I3 확정 실적 담당 NEW: 팀장 NEW와 같은 자리(cfTodo)에서 같이 켜고 끔', SRC.indexOf("salesTodoSync_(salesTodo.confirmedInputId(lead.team, y, m), inp.length > 0, { kind: 'confirmedInput'") > 0 && SRC.indexOf('const inp = salesTodo.confirmedInputRecipients(confAfter, progAfter, y, m, lead.team, twoStep, mro.userRows);') > 0);
t('I3 배지 = salesTodo에서 나를 받는 사람으로 적은 문서만(시트 안 읽음)', SRC.indexOf(".where('recipients', 'array-contains', String(auth.email || '').trim().toLowerCase())") > 0);
// index.js salesTodoSync_를 그대로 꺼내 가짜 Firestore로 실행
const s0 = SRC.indexOf('async function salesTodoSync_('), s1 = SRC.indexOf('\n}\n', s0) + 3;
async function sync(db, id, on, data, broken) {
  const logs = [];
  const firestore = { collection: (c) => ({ doc: (d) => ({
    async set(v) { if (broken) throw new Error('down'); db[c + '/' + d] = v; },
    async get() { return { exists: (c + '/' + d) in db }; },
    async delete() { delete db[c + '/' + d]; } }) }) };
  const fn = new Function('firestore', 'salesTodo', 'FieldValue', 'console', SRC.slice(s0, s1) + '\nreturn salesTodoSync_;')(firestore, st, { serverTimestamp: () => 'TS' }, { error: (m) => logs.push(m) });
  return { r: await fn(id, on, data), logs };
}
// feed.html 메뉴 그리기(코드를 그대로 꺼내 실행)
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const a = H.indexOf('function salesNewPaint_('), e = H.indexOf('\n}\n', a) + 3;
function paint(key, seen, todos) {
  const els = {}; ['nav-weekly-new', 'nav-confirmed-new', 'nav-group-sales-new', 'nav-stock-new'].forEach((id) => { els[id] = { style: {}, title: '' }; });
  new Function('document', 'localStorage', 'WK_SEEN_KEY_', 'wkBadgeKey_', 'wkTodos_', 'session', 'wkMgrOnly_', 'spExecNew_', 'spMon_', H.slice(a, e) + '\nsalesNewPaint_();')(
    { getElementById: (id) => els[id] }, { getItem: () => seen }, 'k', key, todos, { role: '팀장' }, () => false, () => (paint.exec || []), (ym) => Number(String(ym).slice(5, 7)));
  const on = (id) => els[id].style.display === 'inline-block';
  return { w: on('nav-weekly-new'), c: on('nav-confirmed-new'), g: on('nav-group-sales-new'), s: on('nav-stock-new'), wt: els['nav-weekly-new'].title, st: els['nav-stock-new'].title, ct: els['nav-confirmed-new'].title };
}
let r = paint(null, null, [{ kind: 'weekly', team: '가산', year: 2026, month: 11, label: '4주차' }]);
t('F1 주간 할 일 → 묶음 + 주간 실적 NEW(마우스 올리면 설명), 확정 실적은 없음', r.g && r.w && !r.c && r.wt === '가산팀 11월 4주차 — 담당 모두 입력 완료, 팀 확정 대기', r);
r = paint(null, null, [{ kind: 'confirmed', team: '가산', year: 2026, month: 10 }]);
t('F2 확정 할 일 → 묶음 + 확정 실적 NEW', r.g && r.c && !r.w, r);
r = paint('2026-11-4', '2026-11-4', []);
t('F3 할 일 없고 4팀 완료 주차도 이미 봄 → 전부 끔', !r.g && !r.w && !r.c, r);
r = paint('2026-11-4', null, []);
t('F4 4팀 완료 주차 안 봄(예전 NEW) → 묶음 + 주간 실적', r.g && r.w && !r.c, r);
t('F5 메뉴에 NEW 자리 3개(2026-12-07 재고·선매출 추가) · 저장 뒤 할 일이 바뀌면 바로 다시 그림 · 앱 복귀 때 다시 읽음', H.indexOf('id="nav-weekly-new"') > 0 && H.indexOf('id="nav-confirmed-new"') > 0 && H.indexOf('id="nav-stock-new"') > 0
  && H.indexOf("if (res && res.ok && res.todo) loadWeeklyBadge_();") > 0 && H.indexOf("if (document.getElementById('nav-group-sales').style.display !== 'none') loadWeeklyBadge_(); // 2026-11-30 팀장 할 일 NEW — 앱으로 돌아올 때") > 0);
r = paint('2026-11-4', '2026-11-4', [{ kind: 'stockInput', team: '동부', ym: '2026-10' }]);
t('F6 재고·선매출 입력할 것 → 묶음 + 재고·선매출 NEW(주간·확정은 없음)', r.g && r.s && !r.w && !r.c && r.st === '10월 재고·선매출 — 내 품목 답변 후 [입력 완료]', r);
r = paint('2026-11-4', '2026-11-4', [{ kind: 'stockFinal', team: '동부', ym: '2026-10' }]);
t('F7 팀장: 담당 모두 입력 완료 → 재고·선매출 NEW', r.g && r.s && r.st === '동부팀 10월 — 담당 모두 입력 완료, 최종 확정 대기', r);
paint.exec = [{ team: '서부', ym: '2026-10', key: 'k1' }]; r = paint('2026-11-4', '2026-11-4', []); paint.exec = null;
t('F8 임원: 새로 최종 확정된 팀 → 재고·선매출 NEW', r.g && r.s && r.st === '서부팀 10월 재고·선매출 최종 확정', r);
r = paint('2026-11-4', '2026-11-4', [{ kind: 'confirmedInput', team: '동부', year: 2026, month: 11 }]);
t('F9 담당: 확정 실적 [확정] 전 → 묶음 + 확정 실적 NEW(마우스 올리면 설명), 주간·재고는 없음', r.g && r.c && !r.w && !r.s && r.ct === '11월 확정 실적 — 내 고객사 확인 후 [확정]', r);
(async function () {
  const db = {};
  let x = await sync(db, 'weekly_가산', true, { kind: 'weekly', team: '가산' });
  t('S1 켜기 → salesTodo 문서 씀', x.r === 'ON' && db['salesTodo/weekly_가산'].kind === 'weekly' && db['salesTodo/weekly_가산'].updatedAt === 'TS');
  x = await sync(db, 'weekly_가산', false);
  t('S2 끄기 → 문서 지움', x.r === 'OFF' && !('salesTodo/weekly_가산' in db));
  x = await sync(db, 'weekly_가산', false);
  t('S3 없는데 끄기 → 아무것도 안 씀', x.r === 'NONE');
  x = await sync(db, 'weekly_가산', true, {}, true);
  t('S4 Firestore 오류 → FAILED + 로그만(저장은 성공 처리)', x.r === 'FAILED' && x.logs.length === 1);
  console.log('sales_todo_tests: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
