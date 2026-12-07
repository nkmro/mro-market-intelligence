// node tests/stock_presales_stage3_tests.js — 2026-12-07 재고·선매출 3단계(팀장 최종 확정 · 메뉴 NEW 받는 사람 · 알림 메일 판단·글자).
// 시트·Firestore·네트워크 없음. 회사·품목·금액·사람은 모두 가짜.
const sp = require('../lib/stockPresales');
const sm = require('../lib/stockMail');
const st = require('../lib/salesTodo');
const cs = require('../lib/confirmedSales');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
function t(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra).slice(0, 600))); } }

const P = cs.peopleOf([
  ['lead@nkmro.com', '주재홍', '팀장', '동부', '활성', '', '', '', '', '본사'], ['m1@nkmro.com', '박도윤', '담당', '동부', '활성', '', '', '', '', '대구'],
  ['m2@nkmro.com', '곽민수', '담당', '동부', '활성', '', '', '', '', '포항'], ['gm@gmail.com', '외부메일', '담당', '동부', '활성', '', '', '', '', '울산'],
  ['jl@nkmro.com', '정병민', '팀장', '중부', '활성', '', '', '', '', '본사'], ['adm@nkmro.com', '관리자', '팀장', '서부', '활성', '', '', '', '', '본사']]);
const prog = [['2026-10', '동부', '올림', 'adm@nkmro.com', '2026-12-07 13:39'], ['2026-10', '동부', '입력 완료', 'm1@nkmro.com', '2026-12-08 10:00']];
const S1 = [{ name: '박도윤', n: 5, filled: 5, done: true }, { name: '곽민수', n: 3, filled: 1, done: false }, { name: '주재홍', n: 2, filled: 0, done: false }];
const S2 = S1.map(function (m) { return Object.assign({}, m, { done: true }); });

// ── A: 최종 확정
t('A1 최종 확정 상태: 없음 → 확정 → 취소 → 다시 확정 → 다시 올림이면 풀림',
  sp.finalState(prog, '2026-10', '동부') === null
  && sp.finalState(prog.concat([['2026-10', '동부', '최종 확정', 'lead@nkmro.com', '2026-12-10 09:00']]), '2026-10', '동부').at === '2026-12-10 09:00'
  && sp.finalState(prog.concat([['2026-10', '동부', '최종 확정', 'lead@nkmro.com', 'a'], ['2026-10', '동부', '최종 확정 취소', 'adm@nkmro.com', 'b']]), '2026-10', '동부') === null
  && sp.finalState(prog.concat([['2026-10', '동부', '최종 확정', 'lead@nkmro.com', 'a'], ['2026-10', '동부', '다시 올림', 'adm@nkmro.com', 'b']]), '2026-10', '동부') === null
  && sp.finalState(prog.concat([['2026-10', '서부', '최종 확정', 'x', 'a']]), '2026-10', '동부') === null);
t('A2 모두 완료: 답변자 1명 이상 · 모두 완료일 때만', !sp.allDone(S1) && sp.allDone(S2) && !sp.allDone([]) && !sp.allDone(null));
const pf = function (o) { return sp.planFinal(Object.assign({ ym: '2026-10', team: '동부', progRows: prog, status: S2, email: 'Lead@nkmro.com', stamp: 'S', done: true, isAdmin: false }, o)); };
t('A3 최종 확정 계획: 모두 완료 뒤만 · 이미 확정이면 안 됨 · 진행 탭 다음 빈 줄에 [연월, 팀, 최종 확정, 이메일(소문자), 시각]',
  pf({ status: S1 }).error === 'NOT_ALL_DONE' && pf({}).ok && pf({}).write.row === 4 && pf({}).write.values.join('|') === '2026-10|동부|최종 확정|lead@nkmro.com|S'
  && pf({ progRows: prog.concat([['2026-10', '동부', '최종 확정', 'x', 'a']]) }).error === 'ALREADY_FINAL');
t('A4 최종 확정 취소: 관리자만 · 확정된 달만',
  pf({ done: false }).error === 'FORBIDDEN' && pf({ done: false, isAdmin: true }).error === 'NOT_FINAL'
  && pf({ done: false, isAdmin: true, progRows: prog.concat([['2026-10', '동부', '최종 확정', 'x', 'a']]) }).write.values[2] === '최종 확정 취소');
t('A5 진행 줄 미리 붙이기(withProg)로 완료 뒤 상태 계산', sp.doneMap(sp.withProg(prog, ['2026-10', '동부', '입력 완료', 'm2@nkmro.com', 'T']), '2026-10', '동부')['m2@nkmro.com'].done === true && prog.length === 2);

// ── B: 메뉴 NEW 받는 사람
t('B1 담당 NEW = 품목 있고 아직 완료 전인 답변자 이메일(이름 → 그 팀 활성 회원)', sp.pendingEmails(S1, P, '동부').join() === 'm2@nkmro.com,lead@nkmro.com'
  && sp.pendingEmails(S2, P, '동부').length === 0 && sp.pendingEmails([{ name: '(정해지지 않음)', n: 2, done: false }], P, '동부').length === 0);
t('B2 팀장 NEW 받는 사람 = 그 팀 활성 팀장 · 없으면 관리자', sp.leadEmails(P, '동부', 'adm@nkmro.com').join() === 'lead@nkmro.com' && sp.leadEmails(P, '영업지원', 'Adm@nkmro.com').join() === 'adm@nkmro.com');
t('B3 salesTodo 배지: stockInput·stockFinal은 팀·연월만 내보냄', JSON.stringify(st.forBadge([{ id: 'a', data: { kind: 'stockInput', team: '동부', ym: '2026-10', recipients: ['x'] } }, { id: 'b', data: { kind: 'stockFinal', team: '동부', ym: '2026-10' } }], Date.now()))
  === '[{"kind":"stockInput","team":"동부","ym":"2026-10"},{"kind":"stockFinal","team":"동부","ym":"2026-10"}]' && st.stockInputId('동부', '2026-10') === 'stockInput_동부_2026-10');

// ── C: 메일 판단
const items = [{ who: '박도윤', kind: '재고', ans: { '처리 예정월': '26년11월', '처리 방법': '반품' } }, { who: '곽민수', kind: '재고', ans: {} }, { who: '곽민수', kind: '선매출', ans: {} }, { who: '주재홍', kind: '재고', ans: {} }];
const job = function (kind, o) { return sm.buildJob(Object.assign({ doc: { kind: kind, ym: '2026-10', year: 2026, team: '동부', first: true }, items: items, status: S1, final: false, people: P, adminEmail: 'adm@nkmro.com', dueYmd: '2026-12-12' }, o || {})); };
const J = job(sm.KIND_UPLOAD);
t('C1 올림 메일: 품목 있는 담당 + 팀장(팀장 몫 포함 한 통) · 회사 메일(@nkmro.com)만',
  J.recipients.map(function (r) { return r.name + ':' + r.kind; }).join() === '박도윤:mgr,곽민수:mgr,주재홍:lead' && J.recipients[1].mine.stock === 1 && J.recipients[1].mine.pre === 1 && J.recipients[2].mine.stock === 1);
t('C2 최종 확정된 달·품목 없는 달은 안 보냄', job(sm.KIND_UPLOAD, { final: true }).skip === 'ALREADY_FINAL' && job(sm.KIND_UPLOAD, { items: [] }).skip === 'NO_DATA');
t('C3 모두 완료 메일: 모두 완료일 때 팀장에게만 · 팀장 없는 팀은 관리자', job(sm.KIND_DONE).skip === 'NOT_ALL_DONE' && job(sm.KIND_DONE, { status: S2 }).recipients.map(function (r) { return r.email; }).join() === 'lead@nkmro.com'
  && sm.buildJob({ doc: { kind: sm.KIND_DONE, ym: '2026-10', year: 2026, team: '영업지원' }, items: items, status: S2, people: P, adminEmail: 'adm@nkmro.com' }).recipients[0].kind === 'admin');
t('C4 독촉 메일: 아직 완료 전인 답변자만(팀장 몫이면 팀장도) · 모두 완료면 안 보냄',
  job(sm.KIND_REMIND, { remind: { day: '2026-12-11', when: '내일' } }).recipients.map(function (r) { return r.name; }).join() === '곽민수,주재홍' && job(sm.KIND_REMIND, { status: S2 }).skip === 'ALL_DONE');
t('C5 기한·독촉 날짜(주말 뺌): 올린 날 다음 평일부터 셈 · 직전 평일(내일)·당일(오늘)만 · 9시 전·이미 보낸 날은 안 · 기한 지나면 닫음',
  sm.dueDate('2026-12-07 23:05', 2) === '2026-12-09' && sm.dueLabel('2026-12-09') === '12/09(수)'
  && JSON.stringify(sm.remindToday({}, Date.parse('2026-12-08T01:00:00Z'), '2026-12-09')) === '{"day":"2026-12-08","when":"내일"}'
  && sm.remindToday({}, Date.parse('2026-12-07T05:00:00Z'), '2026-12-09') === null && sm.remindToday({}, Date.parse('2026-12-09T01:00:00Z'), '2026-12-09').when === '오늘'
  && sm.remindToday({}, Date.parse('2026-12-08T23:00:00Z'), '2026-12-09') === null
  && sm.remindToday({ sentDays: ['2026-12-08'] }, Date.parse('2026-12-08T01:00:00Z'), '2026-12-09') === null && sm.remindToday({}, Date.parse('2026-12-10T01:00:00Z'), '2026-12-09').close === true);
t('C5b 주말 빼기: 월 올림+5일=다음 월 · 금 올림+2일=화 · 토 올림+1일=월 · 기한 월요일이면 금요일에 \'다음 주\' 독촉 · 토·일엔 안 보냄',
  sm.dueDate('2026-12-07 13:39', 5) === '2026-12-14' && sm.dueDate('2026-12-11 10:00', 2) === '2026-12-15' && sm.dueDate('2026-12-12 10:00', 1) === '2026-12-14'
  && sm.dueDate('2026-12-31 09:00', 2) === '2027-01-04' && sm.prevBizDay('2026-12-14') === '2026-12-11' && sm.prevBizDay('2026-12-09') === '2026-12-08'
  && sm.remindToday({}, Date.parse('2026-12-11T01:00:00Z'), '2026-12-14').when === '다음 주'
  && sm.remindToday({}, Date.parse('2026-12-12T01:00:00Z'), '2026-12-14') === null && sm.remindToday({}, Date.parse('2026-12-13T01:00:00Z'), '2026-12-14') === null
  && sm.remindToday({}, Date.parse('2026-12-14T01:00:00Z'), '2026-12-14').when === '오늘');
t('C5c 공휴일(실적-설정 재고선매출쉬는날): 여러 형식·여러 줄 읽기 · 틀린 날짜 버림 · 없으면 빈 목록',
  JSON.stringify(sp.readStockSettings([['재고선매출쉬는날', '2026-12-25, 2027.01.01\n2027. 2. 16 2027-02-30'], ['재고선매출쉬는날', '2027/02/17']]).holidays) === '["2026-12-25","2027-01-01","2027-02-16","2027-02-17"]'
  && JSON.stringify(sp.readStockSettings([]).holidays) === '[]');
const HOL = ['2026-12-23', '2026-12-25', '2027-01-01'];
t('C5d 공휴일 빼고 셈: 성탄·신정 건너뜀 · 공휴일 앞 근무일에 재촉 · 중간에 공휴일 끼면 날짜만 · 설정 없으면 평일처럼',
  sm.dueDate('2026-12-24 10:00', 2, HOL) === '2026-12-29' && sm.dueDate('2026-12-31 10:00', 2, HOL) === '2027-01-05' && sm.dueDate('2026-12-31 10:00', 2, []) === '2027-01-04'
  && sm.prevBizDay('2026-12-28', HOL) === '2026-12-24' && sm.remindToday({}, Date.parse('2026-12-24T01:00:00Z'), '2026-12-28', HOL).when === '다음 주'
  && sm.remindToday({}, Date.parse('2026-12-25T01:00:00Z'), '2026-12-28', HOL) === null
  && sm.remindToday({}, Date.parse('2026-12-22T01:00:00Z'), '2026-12-24', HOL).when === '' && sm.remindToday({}, Date.parse('2026-12-23T01:00:00Z'), '2026-12-24', []).when === '내일');
const rpH = sm.mailParts(job(sm.KIND_REMIND, { dueYmd: '2026-12-24', remind: { day: '2026-12-22', when: '' } }).info, { email: 'm2@nkmro.com', name: '곽민수', kind: 'mgr', mine: { stock: 1, pre: 1, left: 2 } }, 'https://app');
t('C5e 공휴일이 끼어 when이 비면 메일 글자에 빈칸 두 개가 안 생김', rpH.lines[0].indexOf('답변 기한이 12/24(목)이에요') >= 0 && rpH.subject.indexOf('답변 기한 12/24(목) —') >= 0, rpH);
t('C6 올림 기록: 안 보낸 메일이 있으면 처음 올림을 이어 받음', sm.uploadRecord({ status: 'pending', first: true }, '2026-10', '동부', 2026, false, 5).first === true && sm.uploadRecord({ status: 'done', first: true }, '2026-10', '동부', 2026, false, 5).first === false);
const parts = sm.mailParts(J.info, J.recipients[1], 'https://app');
const lp = sm.mailParts(J.info, J.recipients[2], 'https://app');
t('C7 메일 글자: 금액 없음 · 내 품목 건수 · 기한 · 앱 링크(view=stock·팀·연월)',
  /10월 재고·선매출 답변 요청 — 12\/12\(토\)까지 \(동부팀\)/.test(parts.subject) && parts.period.lines[0] === '· 내 품목: 재고 1건 · 선매출 1건' && parts.link === 'https://app?view=stock&team=%EB%8F%99%EB%B6%80&ym=2026-10'
  && /팀장님 몫: 1건/.test(lp.period.lines.join('\n')) && lp.hello === '주재홍 팀장님,' && !/[0-9]{1,3}(,[0-9]{3})+원/.test(JSON.stringify([parts, lp])), [parts.subject, parts.period.lines]);
const dp = sm.mailParts(job(sm.KIND_DONE, { status: S2.map(function (m) { return Object.assign({ at: '2026-12-10 14:20' }, m); }) }).info, { email: 'lead@nkmro.com', name: '주재홍', kind: 'lead' }, 'https://app');
const rp = sm.mailParts(job(sm.KIND_REMIND, { remind: { day: '2026-12-12', when: '오늘' } }).info, { email: 'm2@nkmro.com', name: '곽민수', kind: 'mgr', mine: { stock: 1, pre: 1, left: 2 } }, 'https://app');
t('C8 모두 완료·독촉 메일 제목', /담당 모두 입력 완료 — 최종 확정해 주세요 \(동부팀\)/.test(dp.subject) && dp.period.lines[0] === '· ✓ 박도윤 · 12/10 14:20 완료'
  && /답변 기한 오늘 12\/12\(토\) — 아직 \[입력 완료\] 전이에요/.test(rp.subject) && rp.period.lines[1] === '· 아직 빈 줄: 2건', [dp.period.lines[0], rp.subject]);

// ── D: index.js·feed.html 연결(글자 확인)
const IDX = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8'), H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
t('D1 서버: stockFinal 액션 · 최종 확정 뒤 답변 막기 · 메일 배치에 재고·선매출', /'stockAssign', 'stockFinal'\]/.test(IDX) && /error: 'FINAL' \}/.test(IDX) && /runStockMail_\(nowMs\)/.test(IDX));
t('D2 화면: [최종 확정] · 메뉴 NEW(nav-stock-new) · 메일 링크 view=stock', /spFinal_\(true\)/.test(H) && /id="nav-stock-new"/.test(H) && /'stock'\]\.indexOf\(new URLSearchParams\(location\.search\)\.get\('view'\)\)/.test(H));

console.log('stock_presales_stage3_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
