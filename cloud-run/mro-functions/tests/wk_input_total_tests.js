// node tests/wk_input_total_tests.js — 2026-11-30 주간 실적 › 우리 팀 입력 표 합계 줄(feed.html wkRenderInput_ + wkInTotals_) 시험. 가짜 화면 객체만.
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const cut = (head) => { const a = HTML.indexOf(head); return HTML.slice(a, HTML.indexOf('\n}\n', a) + 3); };
const fmtLine = HTML.slice(HTML.indexOf('function wkFmtIn_('), HTML.indexOf('\n', HTML.indexOf('function wkFmtIn_(')) + 1); // 한 줄 함수
const code = fmtLine + cut('function wkInTotals_(');
function run(rows, vals) {
  const els = {};
  vals.forEach(function (v, i) { els['wi-s-' + i] = { value: v[0] }; els['wi-p-' + i] = { value: v[1] }; });
  ['wi-tot-s', 'wi-tot-p', 'wi-tot-r'].forEach(function (k) { els[k] = { textContent: '' }; });
  const document = { getElementById: (id) => els[id] || null };
  new Function('document', 'wkIn_', code + '\nwkInTotals_();')(document, { rows: rows });
  return { s: els['wi-tot-s'].textContent, p: els['wi-tot-p'].textContent, r: els['wi-tot-r'].textContent };
}
const R3 = [{}, {}, {}];
let o = run(R3, [['96,300', '7,020'], ['171,500', '10,260'], ['', '']]);
t('T1 쉼표 있는 값 더하기, 빈칸은 빼고 합', o.s === '267,800' && o.p === '17,280', o);
t('T2 이익률 = 이익 합 ÷ 매출 합(소수 1자리)', o.r === '이익률 6.5%', o);
o = run(R3, [['', ''], ['', ''], ['', '']]);
t('T3 숫자가 하나도 없으면 — , 이익률 빈칸', o.s === '—' && o.p === '—' && o.r === '', o);
o = run(R3, [['100', '-20'], ['abc', '5'], ['0', '']]);
t('T4 숫자 아닌 칸은 빼고, 음수·0도 더함', o.s === '100' && o.p === '-15' && o.r === '이익률 -15.0%', o);
o = run([{}], [['0', '0']]);
t('T5 매출 합 0이면 이익률 안 보임(0으로 나누지 않음)', o.s === '0' && o.r === '', o);
const r = HTML.slice(HTML.indexOf('function wkRenderInput_('), HTML.indexOf('function wkTeamBarHtml_('));
t('T6 표 맨 아래 합계 줄: 팀장 "팀 합계" / 담당 "내 담당 합계", 곳 수, 칸 id', /asMgr \? '내 담당 합계' : '팀 합계'/.test(r) && r.indexOf('id="wi-tot-s"') > 0 && r.indexOf('id="wi-tot-p"') > 0 && r.indexOf('id="wi-tot-r"') > 0 && r.indexOf('${d.rows.length}곳') > 0);
t('T7 그린 뒤 합계 계산 + 매출·이익 칸 입력 때마다 다시 계산', r.indexOf("wkInTotals_(); box.oninput = function (ev) { if (ev.target && /^wi-[sp]-\\d+$/.test(ev.target.id || '')) wkInTotals_(); };") > 0);
t('T8 지난 주차 합: 값 없는 줄은 0으로, 전부 없으면 —', r.indexOf("anyPrev ? wkFmtIn_(ps) : '—'") > 0);
console.log('wk_input_total_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
