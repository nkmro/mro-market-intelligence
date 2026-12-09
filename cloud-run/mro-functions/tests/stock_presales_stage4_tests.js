// node tests/stock_presales_stage4_tests.js — 2026-12-09 재고·선매출 4단계(지난 약속 🔒 · 미리 채우기 · [예정월 지남]). 시트·네트워크 없음. 품목·금액·사람은 모두 가짜.
const sp = require('../lib/stockPresales');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
function t(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra).slice(0, 700))); } }
const AX = {}; sp.ANS_COLS.forEach(function (c, i) { AX[c] = 3 + sp.ORIG_COLS.length + i; });
// 시트 줄 하나: [연월, 팀, 분류, 원본 29칸(아이템키·매입금액·매출금액만), 답변 7칸]
function row(ym, kind, key, ans, amt) {
  const v = sp.ORIG_COLS.map(function () { return ''; }); v[0] = key; v[1] = '동부지역'; v[sp.ORIG_COLS.indexOf('매입금액')] = amt || 1000; v[sp.ORIG_COLS.indexOf('매출금액')] = amt || 1000;
  const a = sp.ANS_COLS.map(function (c) { return (ans || {})[c] === undefined ? '' : ans[c]; });
  return [ym, '동부', kind].concat(v, a);
}
const A = function (m, me, rs, who, L, N) { return { '답변자': who || '박도윤', '처리 예정월': m, '처리 방법': me, '미처리 원인': rs || '', '지난 약속 예정월': L || '', '밀린 횟수': N || '' }; };
const prev = [row('2026-10', '재고', 'K1', A('26년11월', '마감 예정')), row('2026-10', '재고', 'K2', A('26년12월', '보관 중', '대구 창고')), row('2026-10', '재고', 'K3', A('26년11월', '반품', '', '곽민수', '26년10월', 1)),
  row('2026-10', '선매출', 'K1', A('27년01월', '마감 예정')), row('2026-10', '재고', 'K5', A('26년10월', '마감 예정'))];
const cur = [row('2026-11', '재고', 'K1'), row('2026-11', '재고', 'K2'), row('2026-11', '재고', 'K3', { '답변자': '곽민수' }), row('2026-11', '선매출', 'K1'), row('2026-11', '재고', 'K4'),
  row('2026-11', '재고', 'K9', A('26년12월', '반품', '', '박도윤', '26년10월', 1))];
const pc = function (o) { return sp.planCarry(Object.assign({ ym: '2026-11', team: '동부', itemRows: cur, prevRows: prev, prevFinal: true }, o)); };
const P = pc({}), W = {}; P.writes.forEach(function (w) { W[w.range] = w.values; });
const L = sp.colName(AX['지난 약속 예정월']), N = sp.colName(AX['밀린 횟수']), Y = sp.colName(AX['처리 예정월']);
t('C1 지난달 최종 확정 전이면 아무것도 안 씀', pc({ prevFinal: false }).writes.length === 0);
t('C2 약속한 달(11월) ≤ 이번 달(11월)인데 또 있음 → 🔒 1번째(지난 약속 = 26년11월, 밀린 횟수 1) · 답 칸은 안 건드림', JSON.stringify(W[L + '2:' + N + '2']) === '["26년11월",1]', W);
t('C3 이미 🔒였던 줄이 또 못 지킴 → 2번째, 글 = 앞 약속 → 지난 약속', JSON.stringify(W[L + '4:' + N + '4']) === '["26년10월 → 26년11월",2]', W);
t('C4 아직 약속한 달 전(12월·1월) → 지난달 예정월·방법·원인 미리 채움 · 재고/선매출은 따로(같은 아이템키여도 분류로 구분)',
  JSON.stringify(W[Y + '3:' + N + '3']) === '["26년12월","보관 중","대구 창고","",""]' && JSON.stringify(W[Y + '5:' + N + '5']) === '["27년01월","마감 예정","","",""]', W);
t('C5 지난달에 없던 품목은 그대로 · 지난달엔 있었지만 이번 달에 없는 품목(K5)은 상관없음', !Object.keys(W).some(function (k) { return /6$/.test(k); }) && P.locked === 2 && P.filled === 2);
t('C6 다시 계산해 보니 🔒가 아닌데 칸이 남아 있으면 지움(K9 — 지난달에 없음)', JSON.stringify(W[L + '7:' + N + '7']) === '["",""]' && P.cleared === 1, W);
const cur2 = cur.slice(); cur2[0] = row('2026-11', '재고', 'K1', A('', '', '', '박도윤', '26년11월', 1));
t('C7 같은 값이면 다시 안 씀(올릴 때마다 불러도 됨) · 이미 답이 있으면 미리 채우기 안 함', !pc({ itemRows: cur2 }).writes.some(function (w) { return w.range === L + '2:' + N + '2'; })
  && !pc({ itemRows: [row('2026-11', '재고', 'K2', A('27년02월', '반품'))] }).writes.length);
t('C8 1월: 지난해 12월 줄과 비교(prevRows에 다른 파일 줄)', JSON.stringify(sp.planCarry({ ym: '2027-01', team: '동부', itemRows: [row('2027-01', '재고', 'K1')], prevRows: [row('2026-12', '재고', 'K1', A('27년01월', '마감 예정'))], prevFinal: true }).writes[0].values) === '["27년01월",1]');
t('C9 🔒 줄은 미처리 원인이 있어야 다 참(answered) · 없는 줄은 예전 규칙 그대로',
  !sp.answered(A('26년12월', '마감 예정', '', '', '26년11월', 1), '2026-11', '재고') && sp.answered(A('26년12월', '마감 예정', '검수 지연', '', '26년11월', 1), '2026-11', '재고') && sp.answered(A('26년12월', '마감 예정'), '2026-11', '재고'));
t('C10 저장(planAnswers)은 지난 약속·밀린 횟수 칸을 그대로 둠(담당이 못 고침)', (function () {
  const p = sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K9', month: '2701', method: '반품', reason: '사유' }], itemRows: cur, me: '박도윤', stamp: 'S' });
  return p.ok && p.writes[0].values[4] === '26년10월' && p.writes[0].values[5] === 1; })());
const all = cur.concat([row('2026-11', '재고', 'K3b', A('', '', '', '곽민수', '26년10월 → 26년11월', 2), 5000), row('2026-11', '재고', 'K1b', A('', '', '', '박도윤', '26년11월', 1), 2000),
  row('2026-10', '재고', 'X1', A('', '', '', '박도윤', '26년10월', 1)), row('2026-09', '재고', 'X2', A('', '', '', '이지훈', '26년09월', 1)), row('2026-08', '재고', 'X3', A('', '', '', '이지훈', '26년08월', 1))]);
const O = sp.overdueView({ itemRows: all, ym: '2026-11', team: '동부' });
t('O1 [예정월 지남]: 최근 3개월(11·10·9월) 담당별 🔒 건수 · 2번 이상 · 이번 달 🔒 금액(재고 = 매입금액) · 8월은 빠짐 · 이번 달 많은 순',
  O.months.join() === '2026-11,2026-10,2026-09' && O.total === 3 && O.people.map(function (x) { return x.name; }).join() === '박도윤,곽민수,이지훈'
  && O.people[0].counts['2026-11'] === 2 && O.people[0].counts['2026-10'] === 1 && O.people[0].remain === 3000 && O.people[1].twice === 1 && O.people[1].remain === 5000
  && O.people[2].counts['2026-09'] === 1 && O.people[2].counts['2026-11'] === 0, O);
t('O2 다른 팀 줄은 셈하지 않음', sp.overdueView({ itemRows: [row('2026-11', '재고', 'Z', A('', '', '', 'x', '26년11월', 1))].map(function (r) { r[1] = '서부'; return r; }), ym: '2026-11', team: '동부' }).total === 0);
t('O3 다음 달 · 날짜 숫자', sp.nextYm('2026-12') === '2027-01' && sp.nextYm('2026-09') === '2026-10' && sp.monNum('26년11월') === 2026 * 12 + 11 && sp.lockCount({ '밀린 횟수': '2' }) === 2 && sp.lockCount({}) === 0);
// 화면(feed.html) 글자
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const grab = function (name) { const i = H.indexOf('function ' + name + '('); return i < 0 ? '' : H.slice(i, H.indexOf('\n}', i) + 2); };
const lockFn = new Function('spCell_', 'escapeHtml', 'cfAttr_', grab('spLockN_') + grab('spLockHtml_') + '; return spLockHtml_;')(function (v) { return String(v === undefined || v === null ? '' : v).trim(); }, function (s) { return String(s); }, function (s) { return String(s); });
const L1 = lockFn({ '지난 약속 예정월': '26년11월', '밀린 횟수': 1 }), L2 = lockFn({ '지난 약속 예정월': '26년10월 → 26년11월', '밀린 횟수': 2 }), L3 = lockFn({ '지난 약속 예정월': '26년10월 → 26년11월', '밀린 횟수': 3 });
t('F1 지난 약속 A안(2026-12-09 재홍님): 1번째 = 줄 그은 11월 · 2번째 = 흐린 10월 + 빨간 바탕 11월 · 3번째부터 ×n · 열쇠·"예정" 글 없음 · 마우스 올리면 전체 글 · 없으면 –',
  L1.indexOf('<s class="">11월</s>') >= 0 && L1.indexOf('title="11월 처리 약속을 못 지킴"') >= 0 && L2.indexOf('<s class="o">10월</s><s class="x2">11월</s>') >= 0 && L2.indexOf('<i>×') < 0
  && L3.indexOf('<i>×3</i>') >= 0 && L2.indexOf('2번째 밀림') > 0 && L1.indexOf('🔒') < 0 && L2.indexOf('예정</') < 0 && lockFn({}).indexOf('–') >= 0, [L1, L2, L3]);
t('F2 🔒 줄 미처리 원인 빨간 칸(spBad_) · 입력 표 지난 약속 칸 · 팀장 [예정월 지남] 탭', grab('spBad_').indexOf("(!!SP_NEED_REASON_[v.method] || !!v.lock) && !spCell_(v.reason)") >= 0
  && H.indexOf('<td class="l iv-ans">${spLockHtml_(it.ans)}</td>') >= 0 && H.indexOf("['지남', '예정월 지남', String(r.overdue ? r.overdue.total : 0)]") >= 0 && H.indexOf("sp_.tab === '지남' ? spOverdue_(r, d)") >= 0);
t('C11 상계면 미처리 원인(상계 아이템키) 필수 — 서버·화면 같은 규칙(2026-12-09 재홍님)', !sp.answered(A('26년12월', '상계'), '2026-11', '선매출') && sp.answered(A('26년12월', '상계', '5561133'), '2026-11', '선매출')
  && H.indexOf("'상계': '상계 아이템키(필수)'") > 0);
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
t('S1 서버: 올릴 때(지난달 확정돼 있으면) · 최종 확정할 때(다음 달이 있으면) 지난 약속 · 화면에 overdue', IX.indexOf("after['carry_' + tp.team] = await stockCarry_(mro.fileId, f2, pf, chk.ym, tp.team)") > 0
  && IX.indexOf('carry = await stockCarry_(nid, nf, pf, nym, team);') > 0 && IX.indexOf('allDone(status), overdue: overdue,') > 0);
console.log('stock_presales_stage4_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
