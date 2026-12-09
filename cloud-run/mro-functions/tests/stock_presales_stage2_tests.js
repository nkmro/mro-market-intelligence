// node tests/stock_presales_stage2_tests.js — 2026-12-07 재고·선매출 2단계(답변할 사람 배정 · 담당 입력 · 입력 완료 · 답변 방식 [바꾸기]).
// 시트·Firestore·네트워크 없음. 회사·품목·금액·사람은 모두 가짜.
// A그룹: lib/stockPresales.js 순수 함수. B그룹: index.js를 가짜 시트(메모리)로 호출. F그룹: feed.html 연결.
const path = require('path');
const fs = require('fs');
const sp = require('../lib/stockPresales');
const cs = require('../lib/confirmedSales');
let pass = 0, fail = 0;
function t(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra).slice(0, 600))); } }
function row(o) {
  const v = sp.ORIG_COLS.map(function () { return ''; });
  const set = function (c, x) { v[sp.ORIG_COLS.indexOf(c)] = x; };
  set('아이템키', o.key); set('실적부서', o.dept || '동부지역'); set('시트구분', o.sheet === undefined ? '재고' : o.sheet); set('구분', o.gubun || '매출없는매입');
  set('고객사', (o.buyer || '가산정밀(주)') + ' 1공장'); set('구매사-통합', o.buyer || '가산정밀(주)'); set('구매사담당', o.mgr === undefined ? '박도윤' : o.mgr); set('주문품명', '베어링'); set('규격', '6205ZZ');
  set('매입금액', o.buy === undefined ? 1000 : o.buy); set('매출금액', o.sell === undefined ? 1100 : o.sell); set('매입수량', 10); set('매출수량', 10); set('이익금', 100);
  return v;
}
const ST = function (key, mgr, dept) { return { k: '재고', v: row({ key: key, mgr: mgr, dept: dept }) }; };
const PRE = function (key, mgr, dept) { return { k: '선매출', v: row({ key: key, mgr: mgr, dept: dept, sheet: '당월매출', gubun: '매입없는매출' }) }; };

// ── A: 순수 함수
const P = cs.peopleOf([
  ['a@x', '주재홍', '팀장', '동부', '활성', '', '', '', '', '본사'], ['m1@x', '박도윤', '담당', '동부', '활성', '', '', '', '', '대구'], ['s1@x', '김하늘', '일반', '동부', '활성', '', '', '', '', '대구'],
  ['m2@x', '곽민수', '담당', '동부', '활성', '', '', '', '', '포항'], ['m3@x', '나포항', '담당', '동부', '활성', '', '', '', '', '포항'], ['s2@x', '이포항', '일반', '동부', '활성', '', '', '', '', '포항'],
  ['s3@x', '이지훈', '일반', '동부', '활성', '', '', '', '', '울산'], ['s4@x', '정무소', '일반', '동부', '활성', '', '', '', '', ''], ['x@x', '퇴사자', '일반', '동부', '비활성', '', '', '', '', '대구'],
  ['w@x', '최유나', '일반', '서부', '활성', '', '', '', '', '군산']]);
const O = sp.MODE_OFFICE, B = sp.MODE_BUYER;
t('A1 사무소 소장 방식: 일반(김하늘·대구) → 대구 담당 박도윤 / 담당 본인(박도윤) → 본인 / 팀장 본인 → 본인',
  sp.answererOf(P, '동부', O, '주재홍', '김하늘') === '박도윤' && sp.answererOf(P, '동부', O, '주재홍', '박도윤') === '박도윤' && sp.answererOf(P, '동부', O, '주재홍', '주재홍') === '주재홍');
t('A2 사무소 소장 방식: 사무소 담당 2명(포항) · 0명(울산) · 사무소 빈칸 · 앱 미가입 · 비활성 · 다른 팀 사람 → 팀장',
  ['이포항', '이지훈', '정무소', '없는사람', '퇴사자', '최유나', ''].every(function (n) { return sp.answererOf(P, '동부', O, '주재홍', n) === '주재홍'; }));
t('A3 고객사 담당 방식: 그 팀 활성 회원이면 직급과 상관없이 본인(일반 김하늘도 본인) · 미가입·다른 팀 → 팀장 · 팀장 없으면 빈칸',
  sp.answererOf(P, '동부', B, '주재홍', '김하늘') === '김하늘' && sp.answererOf(P, '동부', B, '주재홍', '없는사람') === '주재홍' && sp.answererOf(P, '동부', B, '주재홍', '최유나') === '주재홍'
  && sp.answererOf(P, '서부', B, '', '최유나') === '최유나' && sp.answererOf(P, '서부', B, '', '박도윤') === '');
const S0 = sp.readStockSettings([['재고선매출답변방식_동부', '사무소소장', ''], ['재고선매출답변방식_서부', '고객사 담당', ''], ['재고선매출답변방식_중부', '이상한값'], ['재고선매출답변기한일', '7']]);
t('A4 설정 읽기: 동부 사무소소장 · 서부 고객사담당(띄어쓰기 무시) · 틀린 값·없는 팀 = 고객사담당 · 기한 7일 / 없으면 5일',
  S0.modes['동부'] === O && S0.modes['서부'] === B && S0.modes['중부'] === B && S0.modes['영업지원'] === B && S0.due === 7 && sp.readStockSettings([]).due === 5 && sp.readStockSettings([['재고선매출답변기한일', '0']]).due === 5);
const setRows = [['입력방식_동부', '3단계', ''], ['재고선매출답변방식_동부', '사무소소장', '설명']];
let pm = sp.planStockMode(setRows, '동부', B);
t('A5 방식 바꾸기: 있는 줄(3행) B칸만 · 같은 값이면 NO_CHANGES · 없는 팀 줄은 다음 빈 줄에 키·값·설명 · 틀린 방식 BAD_MODE',
  pm.ok && pm.from === O && pm.to === B && pm.write.range === 'B3' && pm.write.values[0] === B && sp.planStockMode(setRows, '동부', O).error === 'NO_CHANGES'
  && (function () { const x = sp.planStockMode(setRows, '서부', O); return x.ok && x.write.range === 'A4:C4' && x.write.values[0] === '재고선매출답변방식_서부' && x.write.values[1] === O; })()
  && sp.planStockMode(setRows, '동부', '아무거나').error === 'BAD_MODE' && sp.planStockMode(setRows, '본사', O).error === 'BAD_TEAM', pm);
t('A6 처리 예정월 맞추기(11월 자료): 26년12월·2612·26.12·2026-12·12월 → 26년12월 / 1월 → 27년01월 / 11월 이전·36개월 넘게 뒤·글자 → 틀림 / 빈칸 = 빈칸',
  ['26년12월', '26년 12월', '2612', '26.12', '2026-12', '12월'].every(function (x) { const r = sp.normMonth(x, '2026-11'); return r.ok && r.value === '26년12월'; })
  && sp.normMonth('1월', '2026-11').value === '27년01월' && !sp.normMonth('26년11월', '2026-11').ok && !sp.normMonth('2610', '2026-11').ok && !sp.normMonth('30년01월', '2026-11').ok
  && !sp.normMonth('다음달', '2026-11').ok && !sp.normMonth('26년13월', '2026-11').ok && sp.normMonth('', '2026-11').ok && sp.normMonth(' ', '2026-11').value === '');
t('A7 처리 방법: 목록 값만(기타 포함 6개) · 목록에 없는 글 → 틀림 · 기타면 미처리 원인까지 있어야 다 찬 줄(2026-12-07 재홍님)',
  sp.normMethod('보관 중').value === '보관 중' && sp.normMethod('잡손실').ok && sp.normMethod('기타').value === '기타' && !sp.normMethod('부분납품').ok
  && sp.METHODS.join() === '보관 중,마감 예정,반품,잡손실,상계,기타' && !sp.answered({ '처리 예정월': '26년12월', '처리 방법': '기타', '미처리 원인': '' }, '2026-11') && sp.answered({ '처리 예정월': '26년12월', '처리 방법': '기타', '미처리 원인': '부분 입고 대기' }, '2026-11'));
t('A7c 2026-12-08 이름 바꿈: 예전 납품 대기·입고 예정 → 보관 중·마감 예정으로 읽음 · 보관 중이면 미처리 원인(어디에) 필수',
  sp.normMethod('납품 대기', '재고').value === '보관 중' && sp.normMethod('입고 예정', '선매출').value === '마감 예정'
  && !sp.answered({ '처리 예정월': '26년12월', '처리 방법': '보관 중', '미처리 원인': '' }, '2026-11', '재고') && sp.answered({ '처리 예정월': '26년12월', '처리 방법': '보관 중', '미처리 원인': '대구 창고' }, '2026-11', '재고')
  && !sp.answered({ '처리 예정월': '26년12월', '처리 방법': '납품 대기', '미처리 원인': '' }, '2026-11', '재고') && sp.answered({ '처리 예정월': '26년12월', '처리 방법': '입고 예정' }, '2026-11', '재고')
  && sp.buildView({ ym: '2026-11', team: '동부', itemRows: [['2026-11', '동부', '재고'].concat(new Array(29).fill(''), ['박도윤', '26년12월', '입고 예정', '', '', '', ''])].map(function (r) { r[3] = 'K9'; r[4] = '동부지역'; return r; }), sumRows: [] }).items.map(function (x) { return x.ans['처리 방법']; }).join() === '마감 예정');
t('A7b 처리 방법은 종류별: 재고 = 잡손실 · 선매출 = 잡이익(서로 바꿔 쓰면 틀림, 2026-12-07 재홍님)',
  sp.normMethod('잡손실', '재고').ok && !sp.normMethod('잡이익', '재고').ok && sp.normMethod('잡이익', '선매출').ok && !sp.normMethod('잡손실', '선매출').ok
  && sp.methodsOf('선매출').join() === '보관 중,마감 예정,반품,잡이익,상계,기타' && sp.methodsOf('재고').join() === sp.METHODS.join()
  && sp.answered({ '처리 예정월': '26년12월', '처리 방법': '잡이익' }, '2026-11', '선매출') && !sp.answered({ '처리 예정월': '26년12월', '처리 방법': '잡손실' }, '2026-11', '선매출')
  && !sp.answered({ '처리 예정월': '26년12월', '처리 방법': '잡이익' }, '2026-11', '재고'));
// 시트 줄 (연월·팀·분류 + 원본 29 + 답변 7)
const R = function (ym, team, kind, key, mgr, ans) { return [ym, team, kind].concat(row({ key: key, mgr: mgr }), ans || ['', '', '', '', '', '', '']); };
const items = [R('2026-11', '동부', '재고', 'K1', '김하늘', ['박도윤', '', '', '', '', '', '']), R('2026-11', '동부', '재고', 'K2', '박도윤'), R('2026-11', '동부', '선매출', 'K3', '이지훈'),
  R('2026-11', '서부', '재고', 'K4', '최유나'), R('2026-10', '동부', '재고', 'K1', '김하늘')];
const ansr = function (team, v) { return sp.answererOf(P, team, O, team === '동부' ? '주재홍' : '', v[sp.ORIG_COLS.indexOf('구매사담당')]); };
let pa = sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K1', month: '2612', method: '마감 예정', reason: '' }, { kind: '재고', key: 'K2', month: '27년01월', method: '기타', reason: '부분 납품' }],
  itemRows: items, answerer: ansr, me: '박도윤', isAdmin: false, stamp: 'S' });
t('A8 저장: 내 줄 2개(K1 = 답변자 박도윤 · K2 = 빈칸 → 계산하면 박도윤) → 2·3행 AG:AM(답변자·26년12월·마감 예정·원인·지난 약속·밀린 횟수·저장 시각)',
  pa.ok && pa.writes.length === 2 && pa.writes[0].range === 'AG2:AM2' && pa.writes[0].values.join('|') === '박도윤|26년12월|마감 예정||||S' && pa.writes[1].range === 'AG3:AM3' && pa.writes[1].values[2] === '기타' && pa.writes[1].values[3] === '부분 납품', pa);
t('A9 남의 줄(K3 = 이지훈 → 사무소 0명 → 팀장) → NOT_MINE · 관리자는 아무 줄 · 틀린 달 BAD_MONTH · 틀린 방법 BAD_METHOD · 없는 줄 NO_ROW',
  sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '선매출', key: 'K3', month: '2612', method: '반품' }], itemRows: items, answerer: ansr, me: '박도윤' }).error === 'NOT_MINE'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '선매출', key: 'K3', month: '2612', method: '잡손실' }], itemRows: items, answerer: ansr, me: '아무개', isAdmin: true, stamp: 'S' }).error === 'BAD_METHOD'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '선매출', key: 'K3', month: '2612', method: '잡이익' }], itemRows: items, answerer: ansr, me: '아무개', isAdmin: true, stamp: 'S' }).writes[0].values[2] === '잡이익'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '선매출', key: 'K3', month: '2612', method: '반품' }], itemRows: items, answerer: ansr, me: '아무개', isAdmin: true, stamp: 'S' }).writes[0].values[0] === '주재홍'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K2', month: '2611', method: '반품' }], itemRows: items, answerer: ansr, me: '박도윤' }).error === 'BAD_MONTH'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K2', month: '2612', method: '부분납품' }], itemRows: items, answerer: ansr, me: '박도윤' }).error === 'BAD_METHOD'
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K9', month: '2612', method: '반품' }], itemRows: items, answerer: ansr, me: '박도윤' }).error === 'NO_ROW');
t('A10 같은 값이면 쓰지 않음(빈 저장) · 원인 100자 넘으면 REASON_LONG',
  (function () { const it2 = items.map(function (r) { return r.slice(); }); it2[0][33] = '26년12월'; it2[0][34] = '반품'; return sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K1', month: '26년12월', method: '반품' }], itemRows: it2, answerer: ansr, me: '박도윤', stamp: 'S' }).writes.length === 0; })()
  && sp.planAnswers({ ym: '2026-11', team: '동부', answers: [{ kind: '재고', key: 'K1', month: '2612', method: '반품', reason: 'ㄱ'.repeat(101) }], itemRows: items, answerer: ansr, me: '박도윤' }).error === 'REASON_LONG');
const V = sp.buildView({ ym: '2026-11', team: '동부', itemRows: items, sumRows: [], answerer: ansr });
t('A11 보기: 답변자 칸이 비어도 계산해서 who(K2 → 박도윤, K3 → 주재홍)', V.items.map(function (it) { return it.who; }).join() === '박도윤,박도윤,주재홍', V.items.map(function (it) { return it.who; }));
const prog = [['2026-11', '동부', '올림', 'u@x', 's']];
t('A12 입력 완료: 다 안 채움 → NOT_FILLED(2) · 내 품목 없음 → NO_ITEMS · 완료 전 취소 → NOT_DONE',
  sp.planDone({ ym: '2026-11', team: '동부', items: V.items, progRows: prog, me: '박도윤', email: 'm1@x', done: true }).error === 'NOT_FILLED' && sp.planDone({ ym: '2026-11', team: '동부', items: V.items, progRows: prog, me: '박도윤', email: 'm1@x', done: true }).field === '2'
  && sp.planDone({ ym: '2026-11', team: '동부', items: V.items, progRows: prog, me: '김하늘', email: 's1@x', done: true }).error === 'NO_ITEMS'
  && sp.planDone({ ym: '2026-11', team: '동부', items: V.items, progRows: prog, me: '박도윤', email: 'm1@x', done: false }).error === 'NOT_DONE');
const filled = V.items.map(function (it) { return Object.assign({}, it, { ans: Object.assign({}, it.ans, { '처리 예정월': '26년12월', '처리 방법': '반품' }) }); });
let pd = sp.planDone({ ym: '2026-11', team: '동부', items: filled, progRows: prog, me: '박도윤', email: 'M1@X', done: true, stamp: 'S2' });
t('A13 다 채우면 진행 탭 다음 줄(3행)에 입력 완료(이메일 소문자) · 이미 완료면 MY_DONE · 완료 뒤 취소 = 완료 취소 줄',
  pd.ok && pd.write.row === 3 && pd.write.values.join('|') === '2026-11|동부|입력 완료|m1@x|S2'
  && sp.planDone({ ym: '2026-11', team: '동부', items: filled, progRows: prog.concat([pd.write.values]), me: '박도윤', email: 'm1@x', done: true }).error === 'MY_DONE'
  && sp.planDone({ ym: '2026-11', team: '동부', items: filled, progRows: prog.concat([pd.write.values]), me: '박도윤', email: 'm1@x', done: false, stamp: 'S3' }).write.values[2] === '완료 취소');
const stt = sp.answerStatus(filled, prog.concat([pd.write.values]), '2026-11', '동부', P);
t('A14 담당 답변 현황: 답변자별 품목·채운 수·입력 완료', stt.length === 2 && stt[0].name === '박도윤' && stt[0].n === 2 && stt[0].filled === 2 && stt[0].done && stt[1].name === '주재홍' && !stt[1].done, stt);
t('A16 넘김 기억(재고선매출-답변자지정): 아래 줄이 이김 · 답변자 빈칸 = 지움 · 지정이 그 팀 활성 담당이면 먼저(사무소 0명 이지훈 → 곽민수), 일반·다른 팀 사람이면 무시',
  JSON.stringify(sp.assignMap([['동부', '이지훈', '곽민수'], ['동부', '정무소', '박도윤'], ['동부', '정무소', ''], ['본사', 'x', 'y']])) === JSON.stringify({ 동부: { 이지훈: '곽민수' } })
  && sp.answererOf(P, '동부', O, '주재홍', '이지훈', '곽민수') === '곽민수' && sp.answererOf(P, '동부', O, '주재홍', '이지훈', '김하늘') === '주재홍' && sp.answererOf(P, '동부', O, '주재홍', '이지훈', '최유나') === '주재홍'
  && sp.teamHeads(P, '동부').join() === '박도윤,곽민수,나포항');
const pas = sp.planAssign({ ym: '2026-11', team: '동부', buyer: '이지훈', to: '곽민수', itemRows: items, assignRows: [], people: P, lead: '주재홍', answerer: ansr, who: 'A@X', stamp: 'S' });
t('A17 넘기기: 지정 줄 2행 새로(팀·이름·담당·지정자·시각) + 이번 달 이지훈 품목 중 팀장 몫(K3, 4행) AG칸 · 담당 아닌 사람 NOT_HEAD · 같은 지정 NO_CHANGES · 지우기는 지정 줄만',
  pas.ok && pas.mapWrite.range === 'A2:E2' && pas.mapWrite.values.join('|') === '동부|이지훈|곽민수|a@x|S' && pas.moved === 1 && pas.itemWrites[0].range === 'AG4' && pas.itemWrites[0].values[0] === '곽민수'
  && sp.planAssign({ ym: '2026-11', team: '동부', buyer: '이지훈', to: '김하늘', people: P }).error === 'NOT_HEAD'
  && sp.planAssign({ ym: '2026-11', team: '동부', buyer: '이지훈', to: '곽민수', assignRows: [['동부', '이지훈', '곽민수']], people: P }).error === 'NO_CHANGES'
  && (function () { const x = sp.planAssign({ ym: '2026-11', team: '동부', buyer: '이지훈', to: '', itemRows: items, assignRows: [['동부', '이지훈', '곽민수']], people: P, lead: '주재홍', answerer: ansr, who: 'a@x', stamp: 'S' }); return x.ok && x.mapWrite.range === 'A2:E2' && x.mapWrite.values[2] === '' && x.itemWrites.length === 0; })(), pas);
t('A18 팀장 몫 이름별 건수', JSON.stringify(sp.leadBuyers(V.items, '주재홍')) === JSON.stringify([{ buyer: '이지훈', n: 1 }]));
t('A15 칸 글자: 32 = AG(답변자), 38 = AM(저장 시각)', sp.colName(32) === 'AG' && sp.colName(38) === 'AM' && sp.colName(0) === 'A' && sp.colName(25) === 'Z' && sp.colName(26) === 'AA');

// ── B: index.js 경로
const ADMIN = 'jhjoo@nkmro.com';
let me = null;
const U = function (email, name, role, team, office, m, status) { return [email, name, role, team, status || '활성', '', '', '', '', office || '', '', '', m === undefined ? '' : m]; };
const SHEET = {
  users: [U(ADMIN, '주재홍', '팀장', '동부', '본사'), U('mgr@nkmro.com', '박도윤', '담당', '동부', '대구'), U('staff@nkmro.com', '김하늘', '일반', '동부', '대구'),
    U('mgr2@nkmro.com', '곽민수', '담당', '동부', '포항'), U('staff2@nkmro.com', '이지훈', '일반', '동부', '울산'),
    U('lead.w@nkmro.com', '김서준', '팀장', '서부', '본사'), U('w1@nkmro.com', '최유나', '일반', '서부', '군산'), U('hq@nkmro.com', '본사직원', '일반', '본사', '')],
  settings: [['실적관리파일_2026', 'F26'], ['실적관리파일_2027', 'F27']],
  files: { F26: { '실적-설정': [['키', '값', '설명']] }, F27: { '실적-설정': [['키', '값', '설명']] } },
  grid: {}
};
function colN(s) { let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return n - 1; }
function parse(r) { const m = /^'?(.+?)'?!([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(r); return { tab: m[1], c0: colN(m[2]), r0: Number(m[3]), c1: m[4] ? colN(m[4]) : colN(m[2]), r1: m[5] ? Number(m[5]) : null }; }
function readRange(file, r) { const p = parse(r); const all = file[p.tab] || []; return all.slice(p.r0 - 1, p.r1 || undefined).map(function (x) { return x.slice(p.c0, p.c1 + 1); }); }
let writes = [], batchReqs = [], metaCalls = 0;
function stub(rel, exp) { const f = require.resolve(path.join(__dirname, '..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp }; }
stub('lib/auth.js', { authenticateSession: async function () { return { ok: true, email: me, timings: {} }; } });
stub('lib/writeLock.js', { acquireLock: async function () { return true; }, releaseLock: async function () {} });
const idem = {};
stub('lib/writeIdempotency.js', { IDEMPOTENCY_COLLECTION: 'x', withIdempotency: async function (f, key, action, fn) { if (idem[key]) return idem[key]; idem[key] = await fn(); return idem[key]; } });
const metaOf = function (id) { return { data: { sheets: Object.keys(SHEET.files[id]).map(function (title, i) { return { properties: { sheetId: i + 1, title: title, gridProperties: SHEET.grid[id + '/' + title] || { rowCount: 1000, columnCount: 26 } } }; }) } }; };
const real = require('../lib/sheetsClient');
stub('lib/sheetsClient.js', Object.assign({}, real, {
  getSheetsClient: async function () { return { request: async function (o) { metaCalls++; const id = /spreadsheets\/([^?/]+)\?/.exec(o.url)[1]; return metaOf(id); } }; },
  batchGetValues: async function (cl, id, ranges) {
    return ranges.map(decodeURIComponent).map(function (r) {
      if (!SHEET.files[id] && /!M1$/.test(r)) return { values: [[SHEET.mHead === undefined ? '재고선매출올리기' : SHEET.mHead]] }; if (!SHEET.files[id]) return { values: r.indexOf('사용자팀마스터') >= 0 ? SHEET.users.map(function (x) { return x.slice(0, r.indexOf('!A2:M') > 0 ? 13 : 12); }) : SHEET.settings };
      if (!SHEET.files[id][parse(r).tab]) { const e = new Error('Unable to parse range'); e.response = { status: 400 }; throw e; }
      return { values: readRange(SHEET.files[id], r) };
    });
  }
}));
const gal = require.resolve('google-auth-library', { paths: [path.join(__dirname, '..')] });
const realGal = require(gal);
require.cache[gal] = { id: gal, filename: gal, loaded: true, exports: Object.assign({}, realGal, { GoogleAuth: function () { this.getClient = async function () { return { request: async function (o) {
  const id = /spreadsheets\/([^/:]+)/.exec(o.url)[1];
  if (/spreadsheets\/[^/]+:batchUpdate$/.test(o.url)) { // 탭 만들기·줄 늘리기
    o.data.requests.forEach(function (q) {
      batchReqs.push(q);
      if (q.addSheet) { SHEET.files[id][q.addSheet.properties.title] = []; SHEET.grid[id + '/' + q.addSheet.properties.title] = q.addSheet.properties.gridProperties; }
    });
    return { data: {} };
  }
  let n = 0;
  if (id === 'MRO' || !SHEET.files[id]) { // 사용자팀마스터 한 칸 쓰기(updateUserCell_ — PUT values/{range})
    const r = decodeURIComponent(/values\/([^?]+)/.exec(o.url)[1]), p = parse(r); writes.push({ file: 'MRO', range: r, value: o.data.values[0][0] });
    const u = SHEET.users[p.r0 - 2]; while (u.length < 13) u.push(''); u[p.c0] = o.data.values[0][0]; return { data: {} };
  }
  o.data.data.forEach(function (d) {
    writes.push({ file: id, range: d.range, rows: d.values.length });
    const p = parse(d.range), arr = SHEET.files[id][p.tab];
    d.values.forEach(function (vals, i) { const ri = p.r0 - 1 + i; while (arr.length <= ri) arr.push([]); vals.forEach(function (v, j) { arr[ri][p.c0 + j] = v; if (v !== '') n++; }); });
  });
  return { data: { totalUpdatedCells: n } }; } }; }; } }) };
const idx = require('../index.js');
let kseq = 0;
async function call(fn, email, body) {
  me = email; let out = null;
  const res = { set: function () { return res; }, setHeader: function () {}, status: function () { return res; }, json: function (o) { out = o; }, send: function () {} };
  await idx[fn]({ method: 'POST', body: Object.assign({ sessionToken: 't' }, body), headers: {} }, res);
  return out;
}
const up = function (email, body) { return call('saveWeeklySalesTest', email, Object.assign({ idempotencyKey: 'k' + (++kseq), action: 'stockUpload' }, body)); };
const realNow = Date.now; Date.now = function () { return Date.UTC(2026, 11, 2, 0, 10); }; // 서울 2026-12-02 09:10
SHEET.files.F26['실적-설정'] = [['키', '값', '설명'], ['재고선매출답변방식_동부', '사무소소장', ''], ['재고선매출답변방식_서부', '고객사담당', ''], ['재고선매출답변기한일', '5', '']];
SHEET.files.F27['실적-설정'] = [['키', '값', '설명'], ['재고선매출답변방식_동부', '사무소소장', '']];
const act = function (email, body) { return call('saveWeeklySalesTest', email, Object.assign({ idempotencyKey: 'k' + (++kseq) }, body)); };
const FILE = [ST('5601123', '김하늘'), ST('5590871', '박도윤'), PRE('5602290', '이지훈'), ST('5584410', '없는사람'), ST('7000001', '최유나', '서부지역')];
(async function () {
  let r = await up(ADMIN, { mode: 'save', ym: '2026-11', items: FILE, sums: [] });
  const sh = SHEET.files.F26['재고선매출'];
  t('B1 올릴 때 답변자 칸(AG): 동부 사무소소장 — 김하늘 → 박도윤 · 박도윤 → 본인 · 이지훈(울산 담당 없음) → 팀장 · 미가입 → 팀장 / 서부 고객사담당 — 최유나 → 본인',
    r.ok && sh.slice(1).map(function (x) { return x[3] + ':' + x[32]; }).join() === '5601123:박도윤,5590871:박도윤,5584410:주재홍,5602290:주재홍,7000001:최유나', sh.slice(1).map(function (x) { return x[3] + ':' + x[32]; }));
  r = await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock' });
  t('B2 담당 박도윤 보기: 내 품목 2건만 · 보고서·팀 카드·현황 안 보냄 · 방식 바꾸기 없음 · 기한 5일',
    r.ok && !r.leadView && r.data.items.length === 2 && r.data.items.every(function (it) { return it.who === '박도윤'; }) && r.data.reports === null && r.cards.length === 0 && r.status === null
    && r.mine.n === 2 && r.mine.filled === 0 && !r.mine.done && r.canMode === false && r.mode === '사무소소장' && r.due === 5, r);
  r = await call('getWeeklySalesTest', 'staff@nkmro.com', { view: 'stock' });
  t('B3 일반 김하늘(사무소소장 방식이라 맡은 품목 없음) → ok · 답할 품목 0건 · 2026-12-09 읽기 전용(viewOnly)으로 내가 구매사담당인 줄만 / 본사 일반(4팀 밖) → FORBIDDEN', r.ok && r.mine.n === 0 && r.viewOnly === true && r.leadView === false && r.data.reports === null && r.data.items.every(function (it) { return String(it.v[8]).trim() === '김하늘' && it.who !== '김하늘'; }) && (await call('getWeeklySalesTest', 'hq@nkmro.com', { view: 'stock' })).error === 'FORBIDDEN');
  r = await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock', team: '서부' });
  t('B4 담당이 다른 팀 → FORBIDDEN_TEAM', r.error === 'FORBIDDEN_TEAM', r);
  writes = [];
  r = await act('mgr@nkmro.com', { action: 'stockAnswer', ym: '2026-11', answers: [{ kind: '재고', key: '5601123', month: '2612', method: '마감 예정' }, { kind: '재고', key: '5590871', month: '1월', method: '기타', reason: '부분 마감 예정' }] });
  t('B5 담당 저장: 2줄 AG:AM 쓰기 1번 · 26년12월 / 27년01월 · 기타 + 미처리 원인 · 저장 시각', r.ok && r.updatedRows === 2 && writes.length === 2 && writes.every(function (w) { return /^'?재고선매출'?!AG\d+:AM\d+$/.test(w.range); })
    && sh[1][33] === '26년12월' && sh[1][34] === '마감 예정' && sh[2][33] === '27년01월' && sh[2][34] === '기타' && sh[2][35] === '부분 마감 예정' && sh[1][38] === '2026-12-02 09:10', { r: r, w: writes });
  r = await act('mgr@nkmro.com', { action: 'stockAnswer', ym: '2026-11', answers: [{ kind: '재고', key: '5584410', month: '2612', method: '반품' }] });
  t('B6 남의 줄(팀장 몫) → NOT_MINE, 시트 그대로', r.error === 'NOT_MINE' && sh[3][33] === '', r);
  r = await act('mgr@nkmro.com', { action: 'stockDone', ym: '2026-11' });
  const pg = SHEET.files.F26['재고선매출-진행'];
  t('B7 입력 완료 → 진행 탭에 입력 완료(mgr@) · 다시 읽으면 mine.done', r.ok && pg[pg.length - 1].join('|') === '2026-11|동부|입력 완료|mgr@nkmro.com|2026-12-02 09:10' && (await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock' })).mine.done === true, r);
  r = await act('mgr@nkmro.com', { action: 'stockAnswer', ym: '2026-11', answers: [{ kind: '재고', key: '5601123', month: '2701', method: '반품' }] });
  t('B8 완료 뒤 저장 → MY_DONE · [완료 취소] 뒤에는 저장 가능', r.error === 'MY_DONE' && (await act('mgr@nkmro.com', { action: 'stockDone', ym: '2026-11', done: false })).ok
    && (await act('mgr@nkmro.com', { action: 'stockAnswer', ym: '2026-11', answers: [{ kind: '재고', key: '5601123', month: '2701', method: '반품' }] })).ok && sh[1][33] === '27년01월');
  r = await act(ADMIN, { action: 'stockDone', ym: '2026-11' });
  t('B9 팀장(관리자) 자기 몫 안 채우고 완료 → NOT_FILLED(2)', r.error === 'NOT_FILLED' && r.field === '2', r);
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B10 팀장 보기: 보고서 + 담당 답변 현황(박도윤 2/2, 주재홍 0/2) · 방식 바꾸기 가능 · 품목마다 who',
    r.ok && r.leadView && r.data.reports && r.status.map(function (s) { return s.name + s.filled + '/' + s.n; }).join() === '박도윤2/2,주재홍0/2' && r.canMode && r.data.items[0].who === '박도윤', r.status);
  writes = [];
  r = await act('mgr@nkmro.com', { action: 'stockMode', team: '동부', mode: '고객사담당' });
  t('B11 담당이 방식 바꾸기 → FORBIDDEN', r.error === 'FORBIDDEN' && writes.length === 0, r);
  r = await act('lead.w@nkmro.com', { action: 'stockMode', team: '동부', mode: '고객사담당' });
  t('B12 서부 팀장이 동부 방식 → FORBIDDEN_TEAM', r.error === 'FORBIDDEN_TEAM', r);
  r = await act(ADMIN, { action: 'stockMode', team: '동부', mode: '고객사담당', year: 2026 });
  t('B13 동부 팀장 바꾸기: 2026 실적-설정 2행 B칸 + 2027 파일도 같은 값', r.ok && r.from === '사무소소장' && r.to === '고객사담당' && SHEET.files.F26['실적-설정'][1][1] === '고객사담당' && SHEET.files.F27['실적-설정'][1][1] === '고객사담당' && r.nextYear === true, r);
  r = await act('lead.w@nkmro.com', { action: 'stockMode', team: '서부', mode: '고객사담당', year: 2026 });
  t('B14 같은 값 → NO_CHANGES', r.error === 'NO_CHANGES', r);
  r = await call('getWeeklySalesTest', 'staff@nkmro.com', { view: 'stock' });
  t('B15 방식을 바꿔도 이미 올린 달 답변자는 그대로(김하늘이 답할 품목 0건 — 다음 달 자료부터 · 화면은 읽기 전용)', r.ok && r.mine.n === 0 && r.viewOnly === true, r.mine && r.mine.n);
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B16 팀장 보기 assign: 팀장 몫 이름(시트 줄 순서: 없는사람 1·이지훈 1) · 넘길 담당(박도윤·곽민수) · 지정 없음', r.assign && r.assign.buyers.map(function (x) { return x.buyer + x.n; }).join() === '없는사람1,이지훈1' && r.assign.heads.join() === '박도윤,곽민수' && Object.keys(r.assign.map).length === 0, r.assign);
  writes = [];
  r = await act('mgr@nkmro.com', { action: 'stockAssign', ym: '2026-11', buyer: '이지훈', to: '곽민수' });
  t('B17 담당이 넘기기 → FORBIDDEN', r.error === 'FORBIDDEN' && writes.length === 0, r);
  r = await act(ADMIN, { action: 'stockAssign', ym: '2026-11', buyer: '이지훈', to: '곽민수' });
  const asg = SHEET.files.F26['재고선매출-답변자지정'];
  t('B18 팀장 넘기기: 지정 탭 2행 · 이번 달 5602290(이지훈) 답변자 곽민수 · 곽민수 보기에 1건', r.ok && r.moved === 1 && asg[1].slice(0, 3).join() === '동부,이지훈,곽민수' && sh[4][32] === '곽민수'
    && (await call('getWeeklySalesTest', 'mgr2@nkmro.com', { view: 'stock' })).data.items.map(function (it) { return it.v[0]; }).join() === '5602290', { r: r, asg: asg });
  r = await up(ADMIN, { mode: 'save', ym: '2026-12', items: [PRE('5609999', '이지훈'), ST('5609998', '이지훈')], sums: [] });
  t('B19 다음 달(12월) 올리면 이지훈 품목은 처음부터 곽민수', r.ok && SHEET.files.F26['재고선매출'].filter(function (x) { return x[0] === '2026-12'; }).every(function (x) { return x[32] === '곽민수'; }));
  r = await act(ADMIN, { action: 'stockAssign', ym: '2026-11', buyer: '이지훈', to: '박서방' });
  t('B20 담당이 아닌 이름 → NOT_HEAD', r.error === 'NOT_HEAD', r);
  // ── F: feed.html 연결
  const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
  t('F1 메뉴: 4팀 회원 모두(일반·담당 포함)', H.indexOf("['일반', '담당', '팀장', '임원'].indexOf(session.role) >= 0) document.getElementById('nav-stock').style.display = 'flex';") > 0);
  t('F2 요청 이름: stockAnswer · stockDone · stockMode', H.indexOf("action: 'stockAnswer'") > 0 && H.indexOf("action: 'stockDone'") > 0 && H.indexOf("action: 'stockMode'") > 0);
  const q_ = function (a) { return JSON.stringify(a).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']"); };
  t('F3 처리 방법 목록이 서버와 같음(종류별 · 재고 잡손실 · 선매출 잡이익)', H.indexOf("const SP_METHODS_ = { 재고: " + q_(sp.METHODS_BY_KIND['재고']) + ", 선매출: " + q_(sp.METHODS_BY_KIND['선매출']) + " };") > 0);
  t('F5 넘기기: stockAssign · 넘기기 표', H.indexOf("action: 'stockAssign'") > 0 && H.indexOf('function spAssignHtml_(') > 0 && H.indexOf('팀장에게 온 품목 넘기기') > 0);
  t('F4 붙여넣기 · 입력 완료 · 완료 취소 · 답변 방식 바꾸기 화면', H.indexOf('function spPaste_(') > 0 && H.indexOf('function spDone_(') > 0 && H.indexOf('완료 취소') > 0 && H.indexOf('function spModeSet_(') > 0);
  Date.now = realNow;
  console.log('stock_presales_stage2_tests: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
