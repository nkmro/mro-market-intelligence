// node tests/cf_print_filter_tests.js — 2026-12-01 확정 실적: '한눈에' 숫자 누르면 그 줄만 + PDF 인쇄 서식(배경 강제 인쇄·요약·쪽 번호). 가짜 값만.
const path = require('path'), fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const grab = (name) => { const i = H.indexOf('function ' + name + '('); const j = H.indexOf('\n}\n', i); return H.slice(i, j + 2); };
// 화면 함수만 떼어 가짜 환경에서 실행
const ctx = { ptOn_: () => false, cf_: { only: '', edits: {}, notes: {}, res: { isAdmin: true } }, session: { role: '팀장' }, escapeHtml: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), teamLabel: (x) => x + '팀', document: { getElementById: () => null } };
vm.createContext(ctx);
['cfN_', 'cfPct_', 'cfRate_', 'cfAttr_', 'cfLen_', 'cfRe_', 'cfCanEdit_', 'cfCanNote_', 'cfNoteVal_', 'cfVal_', 'cfEditedNow_', 'cfReasonVal_', 'cfReasonHtml_', 'cfGroupNote_', 'cfSubPick_', 'cfFact_', 'cfCanFold_', 'cfOpen_', 'cfGroupName_', 'cfTable_', 'cfOutNum_', 'cfOutRate_', 'cfOutPct_', 'cfOutRows_', 'cfOutPrintHtml_'].forEach((f) => vm.runInContext(grab(f), ctx));
const S = (name, profit, sys, un) => ({ name, sales: 100, profit, sysProfit: sys, edited: profit !== sys, unclosed: un || 0 });
const d = { final: null, minNote: 10, groups: [{ name: '가산', planSales: 200, sales: 200, planProfit: 20, profit: 21, subs: [S('가산1', 11, 10, 1), S('가산2', 10, 10)] }, { name: '나주', planSales: 100, sales: 100, planProfit: 10, profit: 10, subs: [S('나주1', 10, 10, 2)] }, { name: '연결 안 된 고객사', unlinked: true, sales: 100, profit: 9, subs: [S('다온', 9, 9)] }], total: { planSales: 300, sales: 400, planProfit: 30, profit: 40 } };
let h = vm.runInContext('cfTable_', ctx)(d, '동부 합계');
t('P1 거르지 않으면 모든 줄 + 합계 줄', /가산1/.test(h) && /가산2/.test(h) && /나주1/.test(h) && /다온/.test(h) && /동부 합계/.test(h));
ctx.cf_.only = 'edited'; h = ctx.cfTable_(d, '동부 합계');
t('P2 이익 고친 곳: 가산1만(묶음 줄 가산 포함), 나머지·합계 줄 없음', /가산1/.test(h) && />가산</.test(h) && !/가산2/.test(h) && !/나주/.test(h) && !/다온/.test(h) && !/동부 합계/.test(h), h.length);
ctx.cf_.only = 'unclosed'; h = ctx.cfTable_(d, '동부 합계');
t('P3 매입 미마감: 가산1·나주1만', /가산1/.test(h) && /나주1/.test(h) && !/가산2/.test(h) && !/다온/.test(h));
ctx.cf_.only = 'loose'; h = ctx.cfTable_(d, '동부 합계');
t('P4 연결 안 된 곳: 그 묶음만', /다온/.test(h) && !/가산/.test(h) && !/나주/.test(h));
ctx.cf_.only = 'edited'; ctx.cf_.edits = { '가산2': { profit: '12' } }; h = ctx.cfTable_(d, '동부 합계');
t('P5 저장 전 고친 줄도 이익 고친 곳에 보임', /가산2/.test(h)); ctx.cf_.edits = {};
ctx.cf_.only = 'edited';
t('P6 버튼: 고른 칸 on · 0이면 누를 수 없음 · 시스템 고객사 = 전체(on 아님)', /class="cf-fact on"/.test(ctx.cfFact_('edited', '이익 고친 곳', '1곳', false, 1)) && /disabled/.test(ctx.cfFact_('unclosed', '매입 미마감', '0줄', false, 0)) && !/ on"/.test(ctx.cfFact_('', '시스템 고객사', '4곳', false)));
// 2026-12-31 재홍님: 최종 확정된 달 = 계열만 보이고 누르면 연결 고객사(PDF '취합 고객사만'처럼) · 확정 전 = 예전 그대로
{
  const fd = Object.assign({}, d, { final: { at: 'x' } }), hid = (x) => (x.match(/style="display:none"/g) || []).length;
  ctx.cf_.only = ''; ctx.cf_.open = null; const f1 = ctx.cfTable_(fd, '동부 합계'), b1 = ctx.cfTable_(d, '동부 합계');
  t('G1 확정된 달: 연결 고객사 3줄이 접힘 · 계열에는 이름만(세모·곳 수·매입 미마감·이익 고침 글자 없음) · 연결 안 된 고객사와 합계는 보임', hid(f1) === 3 && (f1.match(/class="cf-gr shut"/g) || []).length === 2 && /펼쳐지거나 접혀요">가산<\/button><\/td>/.test(f1) && !/이익 고침/.test(f1) && !/class="cf-k/.test(f1.split('cf-gr shut')[1].split('</td>')[0]) && !/display:none"><td class="l sticky sys">다온/.test(f1) && /동부 합계/.test(f1), f1);
  t('G2 확정 전: 접힌 줄도 누르는 단추도 없음', hid(b1) === 0 && !/cf-gr|cf-gbtn|cfToggle_/.test(b1));
  ctx.cf_.only = 'edited'; const f2 = ctx.cfTable_(fd, '동부 합계');
  t('G3 한눈에로 골라 볼 때는 펼쳐서 보임', hid(f2) === 0 && /가산1/.test(f2)); ctx.cf_.only = '';
  // 여닫기: 가짜 줄로 실제 함수 실행
  const cls = (on) => ({ on, toggle(c, v) { this.on = v; } }), tr = (g) => ({ g, style: { display: 'none' } }), heads = [0, 1].map(() => ({ classList: cls(true), querySelector: () => ({ setAttribute() {} }) })), rows = [tr(0), tr(0), tr(1)], btn = {};
  const root = { querySelector: (q) => heads[Number(/"(\d+)"/.exec(q)[1])], querySelectorAll: (q) => rows.filter((x) => x.g === Number(/"(\d+)"/.exec(q)[1])) }, keep = ctx.document;
  ctx.document = { getElementById: (i) => (i === 'cf-openall' ? btn : root) }; ctx.cf_.res = { isAdmin: true, data: fd };
  ['cfToggle_', 'cfAllOpen_', 'cfToggleAll_'].forEach((f) => { const i = H.indexOf('function ' + f + '('), e = H.indexOf('\n', i), one = H.slice(i, e); vm.runInContext(/\}$/.test(one) ? one : grab(f), ctx); });
  const show = () => rows.map((x) => (x.style.display === '' ? 1 : 0)).join('');
  ctx.cfToggle_(0); const s1 = show(); const again = hid(ctx.cfTable_(fd, 'x')); ctx.cfToggle_(0); const s2 = show(); ctx.cfToggle_(1); ctx.cfToggleAll_(); const s3 = show(), b3 = btn.textContent; ctx.cfToggleAll_(); const s4 = show(), b4 = btn.textContent;
  t('G4 누르면 그 계열만 열리고 다시 누르면 닫힘 · 화면을 다시 그려도 유지 · 모두 펼치기/접기', s1 === '110' && again === 1 && s2 === '000' && s3 === '111' && b3 === '모두 접기 ▴' && s4 === '000' && b4 === '모두 펼치기 ▾', [s1, again, s2, s3, b3, s4, b4]);
  ctx.document = keep; ctx.cf_.res = { isAdmin: true }; ctx.cf_.open = null; ctx.cf_.only = 'edited';
  t('G5 달·팀을 바꾸면 처음처럼 접힘', grab('cfPick_').indexOf('cf_.open = null;') > 0);
}
t('P7 달·팀을 바꾸면 거르기 풀림', grab('cfPick_').indexOf("cf_.only = '';") > 0);
// PDF
const rows = ctx.cfOutRows_([{ team: '동부', data: Object.assign({}, d, { groups: d.groups.slice(0, 2), final: { at: '2026-11-30 17:55' } }) }], 'all', false);
const html = ctx.cfOutPrintHtml_({ title: '2026년 10월 확정 실적 (동부팀)', mode: 'all', multi: false, skipped: [], stamp: '2026-12-01 10:30', finals: ['동부팀 11/30 17:55'] }, rows, 'x');
t('Q1 배경 강제 인쇄(브라우저 "배경 그래픽"이 꺼져 있어도)', /print-color-adjust: exact/.test(html) && /-webkit-print-color-adjust: exact/.test(html));
t('Q2 A4 가로 · 쪽 번호 · 머리 띠 · 최종 확정 표시', /size: A4 landscape/.test(html) && /counter\(page\) " \/ " counter\(pages\)/.test(html) && /class="hd"/.test(html) && /✓ 최종 확정<\/b> 동부팀 11\/30 17:55/.test(html));
t('Q3 팀 출력 = 요약 칸 5개(매출·달성률·이익·이익 달성률·이익률)', (html.match(/<div><span>/g) || []).length === 5 && /이익률<\/span><b class="big">10.0%/.test(html));
const rows2 = ctx.cfOutRows_([{ team: '동부', data: Object.assign({}, d, { groups: d.groups.slice(0, 2), final: { at: 'x' } }) }, { team: '중부', data: Object.assign({}, d, { groups: d.groups.slice(1, 2), final: { at: 'y' } }) }], 'groups', true);
const html2 = ctx.cfOutPrintHtml_({ title: '전사', mode: 'groups', multi: true, skipped: ['서부'], stamp: 's', finals: [] }, rows2, 'x');
t('Q4 전사 출력 = 팀별 요약 표(팀 2줄 + 전사 합계) · 빠진 팀 표시', /팀별 요약/.test(html2) && /<tr class="a"><td class="l">전사 합계/.test(html2) && /<tr class=""><td class="l">동부팀<\/td>/.test(html2) && /빠진 팀: 서부/.test(html2));
t('Q5 시스템 고객사 줄 = └ 표시 · 합계 줄 위 보라 선', /tr\.s td\.l::before \{ content: "└ "/.test(html) && /tr\.t td \{[^}]*border-top: 2px solid #4b3a8c/.test(html) && /<tr class="s"><td class="l">가산1<\/td>/.test(html));
t('Q6 취합 고객사만 = 고객사 줄 번갈아 옅은 음영(팀마다 처음부터), 모든 고객사 = 묶음 줄 음영 그대로', /<tr class="z0"><td class="l">가산<\/td>/.test(html2) && /<tr class="z1"><td class="l">나주<\/td>/.test(html2) && /<tr class="z0"><td class="l">나주<\/td>/.test(html2) && /tr\.z1 td \{ background: #f4f1f9; \}/.test(html2) && /<tr class="g"><td class="l">가산<\/td>/.test(html) && !/class="z[01]"/.test(html));
// 범위 고르기(2026-12-01): 관리자·임원 기본 = 지금 보고 있는 팀, [전사]를 고르면 전사. 팀장 = 자기 팀 그대로
['cfOutScope_', 'cfOutEff_'].forEach((f) => vm.runInContext(grab(f), ctx));
const R = { isAdmin: true };
ctx.cf_.out = { range: 'team' }; const e1 = ctx.cfOutEff_(R); ctx.cf_.out = { range: 'all' }; const e2 = ctx.cfOutEff_(R); ctx.cf_.out = {}; const e3 = ctx.cfOutEff_(R);
ctx.session = { role: '팀장' }; ctx.cf_.out = { range: 'all' }; const e4 = ctx.cfOutEff_({ isAdmin: false }); ctx.session = { role: '담당' }; const e5 = ctx.cfOutEff_({ isAdmin: false });
t('R1 관리자: 기본(값 없음)·지금 팀 = team, 전사 = all / 팀장은 전사를 골라도 team / 담당은 출력 없음', e1 === 'team' && e2 === 'all' && e3 === 'team' && e4 === 'team' && e5 === '', [e1, e2, e3, e4, e5]);
t('R2 출력 상자: 처음 열면 range = team, 관리자·임원만 범위 라디오 2개(지금 팀 먼저), 실제 출력은 cfOutEff_', H.indexOf("cf_.out = on ? (cf_.out || { mode: 'groups', range: 'team', busy: false, msg: '' }) : null;") > 0 && H.indexOf("radio('range', 'team', '팀만 (' + escapeHtml(teamLabel(r.team)) + ')') + radio('range', 'all', '전사 (") > 0 && grab('cfOutGo_').indexOf('const scope = cfOutEff_(r); if (!scope) return;') > 0);
t('Q7 구매사별 표에 이익률 칸(달성률 뒤): 머리글 · 묶음 줄 = 이익÷매출 · 시스템 고객사 줄도 · 팀 줄 9칸', /<th rowspan="2">이익률<\/th><th rowspan="2" class="l">비고<\/th>/.test(html) && /<tr class="g"><td class="l">가산<\/td><td class="pl">200<\/td><td>200<\/td><td>100\.0%<\/td><td class="pl">20<\/td><td>21<\/td><td>105\.0%<\/td><td>10\.5%<\/td>/.test(html) && /<tr class="s"><td class="l">가산1<\/td><td><\/td><td>100<\/td><td><\/td><td><\/td><td>11<\/td><td><\/td><td>11\.0%<\/td>/.test(html) && /<tr class="tm"><td colspan="9">/.test(html2));
t('Q8 계획 칸은 옅게(2026-12-02): PDF 묶음 줄 계획 2칸만 pl · 실적·달성률은 그대로 · 옅은 색 규칙', (html.match(/<tr class="g"><td class="l">가산<\/td>(.*?)<\/tr>/) || ['', ''])[1].split('class="pl"').length === 3 && /table tr td\.pl \{ color: #8c8896; font-weight: 400; \}/.test(html));
// 2026-12-14 재홍님: 3단계 팀 [최종 확정]도 화면에서 미리 막음 — 이익 고친 줄 사유 10자 미만이면 버튼 꺼짐(서버 REASON_SHORT와 같은 기준)
['cfReasonMissing_', 'cfMd_', 'cfFinalBox_'].forEach((f) => vm.runInContext(grab(f), ctx));
const D3 = (reason) => ({ final: null, twoStep: false, minNote: 10, unlinked: [], managers: [{ name: '김담당', done: true }], groups: [{ name: '가산', subs: [Object.assign(S('가산1', 11, 10), { reason: reason, done: true }), Object.assign(S('가산2', 10, 10), { done: true })] }] });
ctx.cf_ = { only: '', edits: {}, notes: {}, reasons: {}, res: { isAdmin: true } };
const fb = (dd, nCh) => ctx.cfFinalBox_({ canFinal: true }, dd, nCh || 0);
const off = (h) => /disabled/.test(h) && !/onclick="cfFinal_\(\)"/.test(h);
const h1 = fb(D3('짧음')), h2 = fb(D3('거래처 단가 정정 반영분입니다')), h3 = fb(D3('거래처 단가 정정 반영분입니다'), 1);
ctx.cf_.reasons = { '가산1': '거래처 단가 정정 반영분' }; const h4 = fb(D3('짧음'), 1); ctx.cf_.reasons = {};
t('F5 3단계 [최종 확정]: 사유 10자 미만이면 꺼짐 + 안내 · 10자 이상이면 켜짐 · 저장 안 한 값 있으면 꺼짐 · 화면에 쓴 사유는 사유로 세되 저장 전이면 [저장] 안내', off(h1) && /이익을 고친 1곳의 MP 불일치 사유를 10자 이상 써야 누를 수 있어요/.test(h1) && /onclick="cfFinal_\(\)"/.test(h2) && !/disabled/.test(h2) && off(h3) && /먼저 아래 \[저장\]을 눌러 주세요/.test(h3) && off(h4) && /먼저 아래 \[저장\]을 눌러 주세요/.test(h4) && !/불일치 사유/.test(h4), [h1, h2, h3, h4]);
// 2026-12-14 재홍님: [저장] 누를 때 이익을 고친 줄의 MP 불일치 사유가 짧으면 팝업(버튼은 그대로) — 저장할 줄만 봄
['cfChanges_', 'cfSaveWhy_'].forEach((f) => vm.runInContext(grab(f), ctx));
ctx.cf_ = { only: '', fix: {}, edits: { '가산1': { profit: '11' } }, notes: {}, reasons: {}, res: { isAdmin: false, data: Object.assign(D3(''), { groups: [{ name: '가산', subs: [Object.assign(S('가산1', 10, 10), { mine: true, done: false }), Object.assign(S('가산2', 12, 10), { reason: '', mine: true, done: false })] }] }) } };
const w1 = ctx.cfSaveWhy_().map((x) => x.name).join();
ctx.cf_.reasons = { '가산1': '거래처 단가 정정분 반영' }; const w2 = ctx.cfSaveWhy_().length;
ctx.cf_.edits = {}; ctx.cf_.reasons = {}; const w3 = ctx.cfSaveWhy_().length;
t('F6 [저장] 팝업 대상: 이번에 이익 고친 줄만(사유 없으면 걸림) · 사유 10자 이상이면 통과 · 안 건드린 옛 줄(가산2)은 안 걸림', w1 === '가산1' && w2 === 0 && w3 === 0, [w1, w2, w3]);
// 2026-12-15 재홍님: 3단계 팀장·관리자 화면은 칸이 닫혀 있음. 숫자(이익)는 안 고침 — 비고만: 묶음 비고 [수정]/[입력], MP 불일치 사유가 있는 줄만 [수정](사유 칸만 열림). 최종 확정 뒤엔 버튼 없음
['cfFixer_', 'cfRowFixable_', 'cfReasonEd_', 'cfRowFixBtn_', 'cfFixOn_', 'cfFixBtn_', 'cfFixBar_', 'cfUnfix_', 'cfGroupNote_', 'cfReasonHtml_', 'cfReasonVal_'].forEach((f) => vm.runInContext(grab(f), ctx));
(function () {
  const sd = { name: 'x', mine: true, done: true, edited: true }, sn = { name: 'y', mine: false, done: true, edited: true }, su = { name: 'u', mine: false, done: true, edited: false }, so = { name: 'z', mine: false, done: false, edited: true }, sm = { name: 'w', mine: true, done: false };
  const d3 = { twoStep: false, final: null, minNote: 10 }, df = { twoStep: false, final: { at: '1' }, minNote: 10 };
  const gD = { name: 'gd', note: '원주공장 입찰 감소', subs: [sn] }, gE = { name: 'ge', note: '', subs: [so] }, gM = { name: 'gm', note: '', subs: [sm] };
  const as = (role, admin, fix) => { ctx.session = { role: role }; ctx.cf_ = { res: { isAdmin: admin }, fix: fix || {}, notes: {}, edits: {}, reasons: {} }; };
  as('담당', false); const m = [ctx.cfCanEdit_(sd, d3), ctx.cfCanNote_(gD, d3), ctx.cfCanEdit_(sm, d3), ctx.cfCanNote_(gM, d3), ctx.cfRowFixable_(sn, d3), ctx.cfGroupNote_(gE, 0, d3), ctx.cfReasonEd_(sd, d3)];
  t('F7a 담당 화면: 내 줄·내 묶음(확정 전)은 예전처럼 바로 열림 · 확정하면 잠김 · 버튼 없음', !m[0] && !m[1] && m[2] && m[3] && !m[4] && !/cf-fix/.test(m[5]) && !m[6], m);
  as('팀장', false); const l = [ctx.cfCanEdit_(sn, d3), ctx.cfRowFixable_(sn, d3), ctx.cfRowFixable_(su, d3), ctx.cfRowFixable_(so, d3), ctx.cfCanNote_(gE, d3), ctx.cfGroupNote_(gD, 0, d3), ctx.cfGroupNote_(gE, 1, d3), ctx.cfReasonEd_(sn, d3)];
  t('F7b 팀장 처음 화면: 확정 줄은 비고 칸에 버튼(사유/비고 있으면 [수정], 비면 [입력]) · 확정 전 남의 줄은 버튼 없음 · 묶음 비고 닫힘 · 비고 있으면 글+[수정], 비면 [입력]만',
    !l[0] && l[1] && l[2] && !l[3] && !l[4] && /원주공장[\s\S]*>수정</.test(l[5]) && /^<button[^>]*cf-fix[^>]*>입력<\/button>$/.test(l[6]) && !l[7], l);
  as('팀장', false, { 's:y': true, 'g:ge': true }); const l2 = [ctx.cfCanEdit_(sn, d3), ctx.cfReasonEd_(sn, d3), ctx.cfCanNote_(gE, d3), ctx.cfRowFixBtn_(sn, d3), ctx.cfReasonEd_(sn, df), ctx.cfCanNote_(gE, df), ctx.cfGroupNote_(gE, 1, df), ctx.cfFixBtn_('s:y', df)];
  t('F7c 팀장 [수정]/[입력] 누른 뒤: 이익 칸은 그대로 닫힘, MP 불일치 사유·묶음 비고만 열림 · 최종 확정 뒤엔 잠김·버튼 없음(비고 없으면 —)', !l2[0] && l2[1] && l2[2] && l2[3] === '' && !l2[4] && !l2[5] && !/cf-fix/.test(l2[6]) && /—/.test(l2[6]) && l2[7] === '', l2);
  as('팀장', true); const a = [ctx.cfRowFixable_(so, d3), ctx.cfReasonEd_(so, d3), ctx.cfCanEdit_(so, d3)]; as('팀장', true, { 's:z': true }); a.push(ctx.cfReasonEd_(so, d3), ctx.cfCanEdit_(so, d3));
  as('팀장', false, { 'g:ge': true, 's:y': true }); ctx.cf_.notes = { ge: '팀장 의견 덧붙임' }; ctx.cf_.reasons = { y: '사유 고침' }; let rr = 0; ctx.cfRender_ = () => { rr++; };
  const gh = ctx.cfGroupNote_(gE, 1, d3), fb = ctx.cfFixBar_('g:ge'); ctx.cfUnfix_('g:ge'); ctx.cfUnfix_('s:y');
  t('F7f 연 칸 바로 밑 작은 [저장]·[취소] · [취소] = 그 칸에 쓴 것 버리고 닫기', /cfSave_\(\)[^>]*>저장</.test(gh) && />취소</.test(fb) && !ctx.cf_.fix['g:ge'] && !ctx.cf_.fix['s:y'] && !('ge' in ctx.cf_.notes) && !('y' in ctx.cf_.reasons) && rr === 2, [gh.slice(-200), ctx.cf_]);
  as('팀장', false); const mb = [ctx.cfRowFixBtn_(su, d3), ctx.cfRowFixBtn_(Object.assign({}, su, { memo: '입찰 이월' }), d3), ctx.cfReasonHtml_(Object.assign({}, su, { memo: '입찰 이월', profit: 5, sysProfit: 5 }), d3, false)];
  as('팀장', false, { 's:u': true }); mb.push(ctx.cfReasonHtml_(Object.assign({}, su, { profit: 5, sysProfit: 5 }), d3, true));
  t('F7g 이익 안 고친 줄: 비면 [입력]·있으면 [수정] · 보기 = ※ 비고 - 글 · [입력] 누르면 ※ 비고 칸(글자 수 표시·10자 제한 없음)', />입력</.test(mb[0]) && />수정</.test(mb[1]) && /※ 비고 -<\/span> 입찰 이월/.test(mb[2]) && /※ 비고 -[\s\S]*data-memo="1"/.test(mb[3]) && !/cf-cnt/.test(mb[3]), mb);
  t('F7d 관리자: 확정 전 남의 줄도 사유 있으면 [수정] → 사유만 열림(이익 칸은 안 열림)', a[0] && !a[1] && !a[2] && a[3] && !a[4], a);
})();
console.log('cf_print_filter_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
