// node tests/cf_twostep_tests.js — 2026-12-01 확정 실적: 입력방식 2단계 팀 = 담당 확정 없이 팀장이 고치고 바로 [최종 확정] + 화면 정리(주간 실적 느낌). 가짜 값만.
const path = require('path');
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const cs = require(path.join(__dirname, '..', 'lib', 'confirmedSales.js'));
const st = require(path.join(__dirname, '..', 'lib', 'salesTodo.js'));
// 줄: 연도·월·팀·시스템구매사명·주간고객사명·사무소·담당·매출·이익
const conf = (name, weekly, mgr) => { const r = new Array(cs.CONF_COLS).fill(''); r[0] = 2026; r[1] = 10; r[2] = '가산'; r[3] = name; r[4] = weekly; r[6] = mgr; r[7] = 100; r[8] = 10; return r; };
const confRows = [conf('가산정밀', '가산정밀', '한팀장'), conf('나주금속', '나주금속', '한팀장')];
const P = (stage, who) => [2026, 10, '가산', stage, who || '', 'x@nkmro.com', '2026-11-30 10:00'];
const N = (g, note) => [2026, 10, '가산', g, note, 'x@nkmro.com', '2026-11-30 10:00'];
const longNote = '계획 대비 차이 설명 열 글자 이상';
const base = { year: 2026, month: 10, team: '가산', confRows: confRows, progRows: [P(cs.ST_UPLOAD)], who: 'Lead@nkmro.com', nowMs: Date.UTC(2026, 10, 30, 3), minNote: 10 };

// ── 최종 확정 ──
let r = cs.planFinal(Object.assign({}, base, { twoStep: true, noteRows: [N('가산정밀', longNote), N('나주금속', longNote)] }));
t('T1 2단계: 담당 [확정] 없이도 [최종 확정] 됨(비고 10자 이상·연결 끝)', r.ok && r.write.values[3] === cs.ST_FINAL, r);
r = cs.planFinal(Object.assign({}, base, { twoStep: true, noteRows: [N('가산정밀', longNote), N('나주금속', '짧음')] }));
t('T2 2단계: 비고가 짧은 묶음 → NOTE_SHORT(그 묶음 이름)', !r.ok && r.error === 'NOTE_SHORT' && r.min === 10 && r.names.join() === '나주금속', r);
r = cs.planFinal(Object.assign({}, base, { twoStep: true, confRows: confRows.concat([conf('연결안됨', '', '한팀장')]), noteRows: [N('가산정밀', longNote), N('나주금속', longNote)] }));
t('T3 2단계: 연결 안 된 고객사가 있으면 → UNLINKED_LEFT(비고보다 먼저)', !r.ok && r.error === 'UNLINKED_LEFT', r);
r = cs.planFinal(Object.assign({}, base, { twoStep: true, confRows: [conf('가산정밀', '가산정밀', '')], noteRows: [N('가산정밀', longNote)] }));
t('T4 2단계: 담당 칸이 비어도 [최종 확정] 됨(담당 없음 검사 안 함)', r.ok, r);
r = cs.planFinal(Object.assign({}, base, { noteRows: [] }));
t('T5 3단계(그대로): 담당 확정 전이면 MANAGERS_NOT_DONE', !r.ok && r.error === 'MANAGERS_NOT_DONE', r);
r = cs.planFinal(Object.assign({}, base, { twoStep: true, progRows: [P(cs.ST_UPLOAD), P(cs.ST_FINAL)], noteRows: [] }));
t('T6 2단계: 이미 최종 확정 → FINAL_DONE', !r.ok && r.error === 'FINAL_DONE', r);

// ── 담당 확정 ──
r = cs.planConfirm(Object.assign({}, base, { twoStep: true, manager: '한팀장', noteRows: [] }));
t('C1 2단계: 담당 [확정] → MODE_2STEP(쓰기 없음)', !r.ok && r.error === 'MODE_2STEP' && !r.write, r);
r = cs.planConfirm(Object.assign({}, base, { manager: '한팀장', noteRows: [N('가산정밀', longNote), N('나주금속', longNote)] }));
t('C2 3단계(그대로): 담당 [확정] 됨', r.ok && r.write.values[3] === cs.ST_CONFIRM, r);

// ── 고치기(이익·비고) ──
const E = (o) => cs.planEdit(Object.assign({}, base, { twoStep: true, noteRows: [], edits: [{ name: '가산정밀', profit: 12 }], notes: [] }, o));
r = E({ me: '박담당', isAdmin: false, isLead: false });
t('E1 2단계: 담당 역할 계정은 보기만 → MODE_2STEP', !r.ok && r.error === 'MODE_2STEP', r);
r = E({ me: '다른팀장', isAdmin: false, isLead: true, confRows: [conf('가산정밀', '가산정밀', '누군가')], edits: [{ name: '가산정밀', profit: 12, note: '매입 단가 정정분 반영' }] }); // 2026-12-14 이익 고쳐 저장 = MP 불일치 사유 필수
const r2 = E({ me: '다른팀장', isAdmin: false, isLead: true, confRows: [conf('가산정밀', '가산정밀', '누군가')] });
t('E2 2단계: 팀장은 담당 칸이 다른 사람이어도 팀 전체 이익을 고침(사유 10자 이상 — 없으면 REASON_SHORT)', r.ok && r.writes.length === 2 && r2.error === 'REASON_SHORT', [r, r2]);
r = E({ me: '박담당', isAdmin: false, isLead: false, edits: [], notes: [{ group: '가산정밀', note: longNote }] });
t('E3 2단계: 담당 역할 계정은 비고도 못 고침 → MODE_2STEP', !r.ok && r.error === 'MODE_2STEP', r);
r = E({ me: '한팀장', isAdmin: false, isLead: true, progRows: [P(cs.ST_UPLOAD), P(cs.ST_CONFIRM, '한팀장')], edits: [], notes: [{ group: '가산정밀', note: longNote }] });
t('E4 2단계: 예전에 남은 담당 확정 줄이 있어도 팀장 비고 저장 막지 않음', r.ok && r.noteWrites.length === 1, r);
r = cs.planEdit(Object.assign({}, base, { noteRows: [], me: '박담당', isAdmin: false, isLead: false, edits: [{ name: '가산정밀', profit: 12 }], notes: [] }));
t('E5 3단계(그대로): 남의 고객사 → NOT_MY_CUSTOMER', !r.ok && r.error === 'NOT_MY_CUSTOMER', r);

// ── 화면 자료 ──
const view = (two) => cs.buildView({ year: 2026, month: 10, team: '가산', customers: [], planRows: [], confRows: confRows, progRows: [P(cs.ST_UPLOAD), P(cs.ST_CONFIRM, '한팀장')], noteRows: [], minNote: 10, twoStep: two, me: '한팀장', scope: 'all', withNames: false });
const v2 = view(true), v3 = view(false);
t('V1 2단계: twoStep 표시 · 담당 목록 비움 · 담당 확정 표시 없음(done·myDone false)', v2.twoStep === true && v2.managers.length === 0 && v2.myDone === false && v2.groups.every(function (g) { return g.subs.every(function (s) { return s.done === false; }); }), v2);
t('V2 3단계(그대로): 담당 목록·확정 표시 그대로', v3.twoStep === false && v3.managers.length === 1 && v3.managers[0].done === true && v3.myDone === true, v3);

// ── 팀장 할 일 NEW ──
t('N1 2단계: 올린 뒤 최종 확정 전이면 팀장 할 일 켜짐', st.confirmedOn(confRows, [P(cs.ST_UPLOAD)], 2026, 10, '가산', true) === true);
t('N2 2단계: 최종 확정하면 꺼짐 / 3단계는 담당 모두 확정 전이면 꺼짐(그대로)', st.confirmedOn(confRows, [P(cs.ST_UPLOAD), P(cs.ST_FINAL)], 2026, 10, '가산', true) === false && st.confirmedOn(confRows, [P(cs.ST_UPLOAD)], 2026, 10, '가산') === false);

// ── index.js 연결 ──
const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
t('I1 입력방식: 설정값 3단계만 3단계, 없으면 2단계(주간 실적과 같음)', SRC.indexOf("function cfTwoStep_(settings, team) { return ((settings && settings.modes && settings.modes[team]) || '2단계') !== '3단계'; }") > 0);
const fnSrc = SRC.match(/function cfTwoStep_[^\n]+/)[0], cfTwoStep_ = vm.runInNewContext('(' + fnSrc.replace('function cfTwoStep_', 'function') + ')');
t('I2 cfTwoStep_: 동부 3단계 → false, 중부 2단계·설정 없음 → true', cfTwoStep_({ modes: { 동부: '3단계', 중부: '2단계' } }, '동부') === false && cfTwoStep_({ modes: { 동부: '3단계', 중부: '2단계' } }, '중부') === true && cfTwoStep_({ modes: {} }, '서부') === true);
t('I3 화면·고치기·확정·최종 확정·할 일에 twoStep 전달', SRC.indexOf('twoStep: twoStep, me: me ? me.name') > 0 && SRC.indexOf("isLead: !isAdmin && me.role === '팀장', twoStep: twoStep") > 0
  && SRC.indexOf('noteRows: f.noteRows, twoStep: twoStep }))') > 0 && SRC.indexOf('confirmedSales.planFinal(Object.assign({}, common, { twoStep: twoStep, minNote: f.settings.확정비고최소글자, noteRows: f.noteRows }))') > 0
  && SRC.indexOf('salesTodo.confirmedOn(confAfter, progAfter, y, m, lead.team, twoStep)') > 0);

// ── feed.html ──
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
t('F1 2단계 단계 막대 2칸(① 엑셀 올리기 → ② 팀장 수정·최종 확정)', H.indexOf('<b>② 팀장 수정·최종 확정</b>') > 0 && H.indexOf("if (d && d.twoStep) {") > 0);
t('F2 2단계: 담당 확정 현황·담당 고치기·담당 [확정] 없음', H.indexOf("if (!r.canLink || d.final || d.twoStep || !d.teamManagers) return '';") > 0 && H.indexOf("!d.final && !d.twoStep && d.teamManagers && !cf_.remgr") > 0 && H.indexOf('if (mine.length && !d.final && !d.twoStep) {') > 0);
t('F3 2단계: 팀장·관리자만 이익·비고 고침(담당 역할은 보기만)', H.indexOf("if (d.twoStep) return !d.final && (cf_.res.isAdmin || (session && session.role === '팀장'));") > 0 && H.indexOf("if (d.twoStep) return !d.final && !g.unlinked && (cf_.res.isAdmin || (session && session.role === '팀장'));") > 0);
t('F4 2단계 [최종 확정]: 연결·묶음 비고·저장 안 한 변경을 보고 버튼을 켬', H.indexOf("if (d.twoStep) { // 2026-12-01 2단계 팀") > 0 && H.indexOf("why = loose ? '연결 안 된 고객사 ' + loose + '곳을 연결해야 누를 수 있어요' : nw ?") > 0 && H.indexOf("MP 불일치 사유를 ' + d.minNote + '자 이상 써야 누를 수 있어요' : sh ?") > 0 && H.indexOf("nCh ? '먼저 아래 [저장]을 눌러 주세요'") > 0 && H.indexOf("fe.innerHTML = cfFinalBox_(r, d, ch.length)") > 0);
t('F5 화면 정리: 상태 배지·담당 카드·요약 카드·관리 줄·짧은 규칙 칩', ['function cfBadge_(d)', 'function cfMgrCards_(d, r)', 'function cfSummary_(d, totLabel)', 'function cfTools_(d, r)', 'class="cf-rules"', '.cf-panel {'].every(function (k) { return H.indexOf(k) > 0; }));
t('F6 요약 카드 비율 = 표 합계 줄과 같은 계산(cfPct_)', H.indexOf('sr = cfPct_(t.sales, t.planSales); // 표 합계 줄과 같은 계산') > 0 && H.indexOf('달성률 ${cfPct_(t.profit, t.planProfit)}') > 0);
t('F7 예전 긴 안내·최종 확정 초록 띠·담당 칩 상자 없앰(화면 중복)', H.indexOf('<b>매출은 계산서 기준이라 고칠 수 없어요</b>') < 0 && H.indexOf('<div class="cy-band pf-green">✓ 최종 확정됨 · ') < 0 && H.indexOf('<div class="wi-mgr"><b>담당 확정 현황') < 0);
// ── 2단계 팀 담당 보기 설정(2026-12-01 재홍님: 설정으로, 기본은 안 보임) ──
const ws = require(path.join(__dirname, '..', 'lib', 'weeklySales.js'));
const S0 = ws.readSettings([]), S1 = ws.readSettings([['확정2단계담당보기', 'TRUE', '']]), SB = ws.readSettings([['확정2단계담당보기', '네', '']]);
t('H1 설정 없음 → 안 보임(false) / TRUE → 보임 / 잘못된 값 → 안 보임 + 잘못된 값 목록', S0.확정2단계담당보기 === false && S1.확정2단계담당보기 === true && SB.확정2단계담당보기 === false && SB.bad.some(function (b) { return b.key === '확정2단계담당보기'; }));
const ps = ws.planSaveSettings({ settingRows: [['입력요일', '월', '']], changes: [{ key: '확정2단계담당보기', value: 'TRUE' }] });
t('H2 [실적 설정] 저장: 줄이 없으면 새 줄(키·TRUE·설명)', ps.ok && ps.writes.length === 1 && ps.writes[0].values[0] === '확정2단계담당보기' && ps.writes[0].values[1] === true && /기본 FALSE/.test(ps.writes[0].values[2]), ps);
t('H3 서버: 2단계 팀 담당 역할만, 설정이 켜지지 않으면 달 목록 비우고 hidden2step', SRC.indexOf("const hidden2 = !isAdmin && me.role === '담당' && twoStep && f.settings.확정2단계담당보기 !== true;") > 0 && SRC.indexOf('let months = hidden2 ? [] : confirmedSales.monthsOf(') > 0 && SRC.indexOf('hidden2step: hidden2 || undefined') > 0);
t('H4 화면: 안내 문구 · [실적 설정] 확정 실적 구역에 켜짐/꺼짐(기본 꺼짐)', H.indexOf("r.hidden2step ? '우리 팀은 2단계(팀장이 직접 입력) 팀이라 확정 실적은 팀장이 관리해요.'") > 0 && H.indexOf("key: '확정2단계담당보기', label: '2단계 팀 담당에게 보이기', bool: true") > 0 && H.indexOf('확정2단계담당보기: false };') > 0);
// ── 확정 실적 메일(2단계 팀은 팀장에게만) ──
const cm = require(path.join(__dirname, '..', 'lib', 'confirmedMail.js'));
const U = (email, name, role, team) => [email, name, role, team, '활성', '', '', '', '', '본사', '', ''];
const users = [U('lead@nkmro.com', '한팀장', '팀장', '가산'), U('mgr@nkmro.com', '박담당', '담당', '가산')];
const mrows = [conf('가산정밀', '가산정밀', '박담당'), conf('나주금속', '', '한팀장')];
const J = (two, first, extra) => cm.buildJob(Object.assign({ doc: { year: 2026, month: 10, team: '가산', kind: cm.KIND_UPLOAD, first: first }, confRows: mrows, progRows: [P(cs.ST_UPLOAD)], userRows: users, mgrRows: [], customers: [], adminEmail: 'admin@nkmro.com', minNote: 10, twoStep: two }, extra || {}));
let j = J(true, true);
t('M1 2단계 처음 올림: 팀장에게만(담당 메일 없음)', !j.skip && j.recipients.length === 1 && j.recipients[0].email === 'lead@nkmro.com' && j.recipients[0].kind === 'lead', j.recipients);
const mp = cm.mailParts(j.info, j.recipients[0], 'https://app');
t('M2 2단계 팀장 메일: [최종 확정] 안내 · 고객사 2곳 · 연결 안 된 1곳', /\[최종 확정\]해 주세요/.test(mp.subject) && mp.period.lines.indexOf('· 고객사: 2곳') >= 0 && mp.period.lines.some(function (l) { return /연결 안 된 고객사: 1곳/.test(l); }) && !mp.period.lines.some(function (l) { return /담당이 모두/.test(l); }), mp);
j = J(true, false);
t('M3 2단계 다시 올림: 다시 확인할 곳·최종 확정 풀림 없으면 안 보냄', j.skip === 'NOTHING_REOPENED', j);
j = J(false, true);
t('M4 3단계(그대로): 처음 올림 = 담당 + 팀장', !j.skip && j.recipients.map(function (r) { return r.kind; }).join() === 'mgr,lead', j.recipients);
t('M5 index.js 메일 작업에 twoStep 전달', SRC.indexOf("twoStep: cfTwoStep_(f.settings, confirmedSales.cfTeam(d.team)) }); // 2026-12-01 2단계 팀은 팀장에게만") > 0);
console.log('cf_twostep_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
