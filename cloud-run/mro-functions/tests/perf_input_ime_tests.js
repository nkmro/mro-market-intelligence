// node tests/perf_input_ime_tests.js — 2026-12-24 성과평가 실적 입력: 한글 조합 중엔 표를 다시 그리지 않음(비고 "ㄱㅣㅁ" 끊김 수정). 가짜 값만.
const path = require('path'), fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const grab = (name) => { const i = H.indexOf('function ' + name + '('); const j = H.indexOf('\n}\n', i); return H.slice(i, j + 2); };
let renders = 0; const timers = [];
const ctx = { perfIn_: { vals: { '양산': { note: '', sales: '' } }, pasted: { '양산|note': true }, msg: { text: 'x' }, leaveOk: true, leaveMonthOk: true },
  setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: (id) => { if (id) timers[id - 1] = () => {}; }, document: { body: { contains: () => true } } };
vm.createContext(ctx);
['perfInSet_', 'perfInEdit_', 'perfInCompEnd_'].forEach((f) => vm.runInContext(grab(f), ctx));
ctx.perfInRefreshButtons_ = () => { renders++; };
const flush = () => { const fs2 = timers.splice(0); fs2.forEach((f) => f()); }; // 브라우저: 한 키 처리가 끝난 뒤 실행
const note = { dataset: { k: '양산', f: 'note' }, value: '', classList: { remove() {} } };
const start = () => { vm.runInContext('perfIn_.composing = true', ctx); }; // 칸의 oncompositionstart와 같은 코드
const type = (v) => { note.value = v; ctx.perfInEdit_(note, { isComposing: true }); };
const end = () => ctx.perfInCompEnd_(note);
// "김도윤": 김 조합 → (끝·다음 시작이 한 키 안에서) 도 → 윤 → 끝
start(); type('ㄱ'); type('기'); type('김');
t('M1 조합 중(isComposing)엔 표를 다시 그리지 않음', renders === 0, renders);
t('M2 조합 중에도 값은 기억(저장 버튼이 쓸 값)', ctx.perfIn_.vals['양산'].note === '김');
note.value = '김'; ctx.perfInEdit_(note, { isComposing: false });
t('M2b 조합 시작~끝 사이 입력은 isComposing 값이 없어도(브라우저마다 다름) 다시 그리지 않음', renders === 0, renders);
end(); start(); type('김ㄷ'); flush();
t('M3 한 글자 끝나고 바로 다음 글자 조합이 시작되면 다시 그리지 않음(김→도 사이 끊김 방지)', renders === 0, renders);
type('김도'); end(); start(); flush(); type('김도ㅇ'); type('김도윤'); end(); flush();
t('M4 더 칠 글자가 없으면(마지막 조합 끝) 딱 1번 다시 그림', renders === 1, renders);
t('M5 값 = "김도윤" · 붙여넣기 표시·안내 지움(예전 규칙)', ctx.perfIn_.vals['양산'].note === '김도윤' && !ctx.perfIn_.pasted['양산|note'] && ctx.perfIn_.msg === null && ctx.perfIn_.leaveOk === false, ctx.perfIn_.vals['양산'].note);
const num = { dataset: { k: '양산', f: 'sales' }, value: ' 120 ', classList: { remove() {} } };
ctx.perfInEdit_(num, { isComposing: false });
t('M6 숫자 입력(조합 아님)은 예전처럼 바로 다시 그림 · 앞뒤 공백 정리', renders === 2 && ctx.perfIn_.vals['양산'].sales === '120', [renders, ctx.perfIn_.vals['양산'].sales]);
note.value = ' a b '; ctx.perfInEdit_(note, { isComposing: false });
t('M7 영어 비고·띄어쓰기는 입력 중 그대로(저장 때 정리 — 기존 규칙)', renders === 3 && ctx.perfIn_.vals['양산'].note === ' a b ');
const before = renders; end(); end(); flush();
t('M7b 조합 끝 이벤트가 겹쳐 와도 다시 그리기는 1번', renders === before + 1, renders - before);
ctx.document.body.contains = () => false; start(); type('가'); end(); flush();
t('M8 조합이 끝나기 전에 칸이 사라졌으면(달 바꿈 등) 다시 그리지 않음', renders === 4, renders);
const inputs = (H.match(/<input class="pf-in[^`]*?>`/g) || []).filter((x) => x.indexOf('perfInEdit_') > 0); // 실적 입력 칸만(주간 실적 등 다른 pf-in 칸 제외)
t('M9 실적 입력 칸 2종(숫자·비고) 모두 oninput에 event + compositionstart·end', inputs.length === 2 && inputs.every((x) => x.indexOf('oninput="perfInEdit_(this, event)"') > 0 && x.indexOf('oncompositionstart="perfIn_.composing = true"') > 0 && x.indexOf('oncompositionend="perfInCompEnd_(this)"') > 0), inputs.length);
t('M10 다른 곳에 옛 호출 oninput="perfInEdit_(this)" 없음', !/oninput="perfInEdit_\(this\)"/.test(H));
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
