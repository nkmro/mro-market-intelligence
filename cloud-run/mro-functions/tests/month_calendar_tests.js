// node tests/month_calendar_tests.js — 2026-12-15 재홍님: 주간 실적·확정 실적·재고·선매출 달 고르기 통일(📅 버튼 → 연도 ‹ › + 1~12월 달력). 가짜 값만.
const path = require('path'), fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const grab = (name) => { const i = H.indexOf('function ' + name + '('); const e = H.indexOf('\n', i), line = H.slice(i, e).replace(/\/\/[^'`"]*$/, ''); const bal = (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length; if (bal) return line; const j = H.indexOf('\n}\n', i); return H.slice(i, j + 2); }; // 한 줄짜리 함수는 그 줄만
const calls = [];
const ctx = {
  mcal_: null, CF_FIRST_YEAR_: 2026, wkSel_: { week: 3 },
  escapeHtml: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  spMon_: (ym) => ym ? Number(String(ym).slice(5, 7)) : null, spYmLabel_: (ym) => ym ? ym.slice(0, 4) + '년 ' + Number(ym.slice(5, 7)) + '월' : '',
  cfPick_: (o) => calls.push(['cf', o]), spPick_: (o) => calls.push(['sp', o]), wkPick_: (o) => calls.push(['wk', o]),
  cfRender_: () => calls.push(['cfR']), spRender_: () => calls.push(['spR']), wkRender_: () => calls.push(['wkR']),
  cf_: { res: { year: 2026, month: 11, months: [7, 8, 9, 10, 11] }, loading: false },
  sp_: { res: { year: 2026, ym: '2026-09', months: ['2026-08', '2026-09'], years: [2026], leadView: true }, loading: false },
  wkRes_: { year: 2026, month: 12, maxMonth: 12, years: [2026] },
  Date: Date, document: { addEventListener: function () {}, querySelectorAll: function () { return []; } }
};
vm.createContext(ctx);
['mcalBtn_', 'mcalRender_', 'mcalToggle_', 'mcalBox_', 'mcalPick_', 'mcalYear_'].forEach((f) => vm.runInContext(grab(f), ctx));
const btns = (h) => (h.match(/<button type="button"[^>]*>\d+월<\/button>/g) || []);
const on = (h) => btns(h).filter((b) => /disabled/.test(b) === false).map((b) => Number(/>(\d+)월</.exec(b)[1]));
const sel = (h) => btns(h).filter((b) => /class="on"/.test(b)).map((b) => Number(/>(\d+)월</.exec(b)[1]));

let h = vm.runInContext("mcalBtn_('cf', '2026년 11월', false)", ctx);
t('M1 닫혀 있으면 버튼만(📅 2026년 11월 ▾), 달력 없음', /📅 2026년 11월/.test(h) && !/mcal-box/.test(h));
ctx.mcal_ = 'cf'; h = ctx.mcalBtn_('cf', '2026년 11월', false);
t('M2 확정 실적: 자료 있는 달(7~11월)만 누를 수 있음 · 지금 달 11월 보라', JSON.stringify(on(h)) === '[7,8,9,10,11]' && JSON.stringify(sel(h)) === '[11]', [on(h), sel(h)]);
t('M3 연도 ‹ ›: 2026년이 처음 해 → 이전 해 못 누름', /disabled onclick="mcalYear_\('cf',2025\)"/.test(h) || /<button type="button" disabled[^>]*mcalYear_\('cf',2025\)/.test(h), h.slice(0, 300));
ctx.cf_.loading = true; h = ctx.mcalBtn_('cf', '2026년 11월', false); ctx.cf_.loading = false;
t('M4 불러오는 중에는 달·연도 모두 못 누름', on(h).length === 0 && /mro-spinner/.test(h));
ctx.mcal_ = 'sp'; h = ctx.mcalBtn_('sp', '2026년 9월', false);
t('M5 재고·선매출: 8·9월만 · 지금 9월 보라', JSON.stringify(on(h)) === '[8,9]' && JSON.stringify(sel(h)) === '[9]', [on(h), sel(h)]);
ctx.mcal_ = 'wk'; h = ctx.mcalBtn_('wk', '2026년 12월', false);
t('M6 주간 실적: 1~12월(열린 달까지) · 지금 12월 보라', on(h).length === 12 && JSON.stringify(sel(h)) === '[12]');
ctx.wkRes_.maxMonth = 3; ctx.wkRes_.month = 3; h = ctx.mcalBtn_('wk', '2026년 3월', false); ctx.wkRes_.maxMonth = 12; ctx.wkRes_.month = 12;
t('M7 주간 실적: 아직 안 온 달(4월~)은 흐림', JSON.stringify(on(h)) === '[1,2,3]');
calls.length = 0; ctx.mcal_ = 'cf'; ctx.mcalPick_('cf', '9');
t('M8 달 고르기 = 기존 cfPick_({month}) 그대로 + 달력 닫힘', JSON.stringify(calls) === '[["cf",{"month":9}]]' && ctx.mcal_ === null, calls);
calls.length = 0; ctx.mcalPick_('sp', '2026-08'); ctx.mcalPick_('wk', '5');
t('M9 재고·선매출 spPick_({ym}) · 주간 실적 wkPick_({year,month,week:""})', JSON.stringify(calls) === '[["sp",{"ym":"2026-08"}],["wk",{"year":2026,"month":5,"week":""}]]', calls);
calls.length = 0; ctx.mcalYear_('wk', 2025);
t('M10 연도 바꾸기: 달력은 열어 둔 채 그 해 불러오기(주간은 wkSel_ 비우고)', ctx.mcal_ === 'wk' && JSON.stringify(ctx.wkSel_) === '{}' && JSON.stringify(calls) === '[["wk",{"year":2025}]]', [ctx.mcal_, ctx.wkSel_, calls]);
t('M11 세 메뉴 머리줄 모두 달력 버튼(옛 연도·월 목록 없음)', H.indexOf("mcalBtn_('wk'") > 0 && H.indexOf("mcalBtn_('cf'") > 0 && (H.match(/mcalBtn_\('sp'/g) || []).length === 2 && !/onchange="cfPick_\(\{ (year|month)/.test(H) && !/onchange="spPick_\(\{ (year|ym)/.test(H) && !/aria-label="월" onchange="wkPick_/.test(H));
t('M12 밖을 누르면 닫힘(다시 그리지 않음) · Esc 닫힘', /if \(mcal_ && !e\.target\.closest\('\.mcal-wrap'\)\)/.test(H) && /mcal_ && e\.key === 'Escape'/.test(H));
console.log('pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
