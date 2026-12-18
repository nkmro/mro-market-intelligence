// cloud-run/mro-functions/tests/tidy_review_tests.js
// 시황 리포트 2-나(2026-12-18): 품목 원자재 정리 검토 시트(mpBuildTidyReview)·[반영](mpApplyTidyReview) 가짜 데이터 시험.
// 실제 시트·AI는 쓰지 않는다. apps-script/Code.gs에서 함수를 그대로 잘라내 가짜 시트·가짜 AI로 실행한다.
// 실행: (cloud-run/mro-functions 폴더에서) node tests/tidy_review_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
let passes = 0, failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 600)));
  if (cond) passes++; else failures++;
}
function extractFn(name) {
  const start = code.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('Code.gs에서 못 찾음: ' + name);
  const rest = code.slice(start + 1);
  const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ \[반영\])/);
  return m < 0 ? rest : rest.slice(0, m + 1);
}
function extractConst(name) {
  const m = new RegExp('\\nconst ' + name + ' = [^\\n]*\\n').exec(code);
  if (!m) throw new Error('상수 못 찾음: ' + name);
  return m[0];
}
const SRC = ['SHEET_ITEM', 'MP_TIDY_SHEET_', 'MP_TIDY_HEAD_'].map(extractConst).join('') +
  ['mpSplitMaterials_', 'mpTidyPrompt_', 'mpTidyParse_', 'mpBuildTidyReview', 'mpApplyTidyReview', 'normalizeMaterialsForCompare_'].map(extractFn).join('\n');

// ───────── 가짜 시트 ─────────
function makeSheet(name, rows) {
  const sh = { name: name, data: rows.map(r => r.slice()), formats: [], frozen: 0, bold: [] };
  const cell = (r, c) => { while (sh.data.length < r) sh.data.push([]); const row = sh.data[r - 1]; while (row.length < c) row.push(''); return row; };
  sh.getLastRow = () => { let n = sh.data.length; while (n > 0 && sh.data[n - 1].every(v => v === '' || v === undefined)) n--; return n; };
  sh.getDataRange = () => sh.getRange(1, 1, sh.getLastRow(), Math.max.apply(null, sh.data.map(r => r.length)));
  sh.setFrozenRows = n => { sh.frozen = n; };
  sh.getRange = (r, c, nr, nc) => {
    nr = nr || 1; nc = nc || 1;
    const rg = {
      getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(cell(r + i, c + j)[c + j - 1]); out.push(row.map(v => v === undefined ? '' : v)); } return out; },
      getValue: () => { const v = cell(r, c)[c - 1]; return v === undefined ? '' : v; },
      setValues: vals => { vals.forEach((row, i) => row.forEach((v, j) => { cell(r + i, c + j)[c + j - 1] = v; })); return rg; },
      setValue: v => { cell(r, c)[c - 1] = v; return rg; },
      setNumberFormat: f => { sh.formats.push([r, c, nr, nc, f]); return rg; },
      setFontWeight: w => { sh.bold.push([r, c, w]); return rg; }
    };
    return rg;
  };
  return sh;
}
function makeEnv(items, opt) {
  opt = opt || {};
  const sheets = { '품목마스터': makeSheet('품목마스터', items) };
  if (opt.tidy) sheets['시황-정리검토'] = makeSheet('시황-정리검토', opt.tidy);
  const env = { sheets: sheets, prompts: [], logs: [], lockOk: opt.lockOk !== false, locked: 0, released: 0 };
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet(n, [])) };
  const answers = opt.ai || (() => null);
  const ctx = {
    getSS_: () => ss,
    callAIBatch_: (prompts, deadline) => { env.prompts.push.apply(env.prompts, prompts); env.deadline = deadline; return { texts: prompts.map(answers), processedCount: prompts.length }; },
    LockService: { getScriptLock: () => ({ tryLock: () => { env.locked++; return env.lockOk; }, releaseLock: () => { env.released++; } }) },
    Logger: { log: m => env.logs.push(String(m)) },
    console: console
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  env.ctx = ctx;
  return env;
}
const HEAD = ['MP자재코드', '고객사', '품목명', '담당소장', '팀/지역', '주요원자재(한글)', '상태', '등록일', '원자재수정일'];
const ITEMS = () => [HEAD,
  ['A100', '한빛정밀', '방청 청비닐 봉투', '박도윤', '동부', '폴리에틸렌, VCI 방청제', '활성', '2026-07-27', ''],
  ['A200', '대성기공', '폴리에스터 슬링벨트 2t', '곽민수', '동부', '나일론, 폴리에스터', '활성', '2026-07-27', ''],
  ['A300', '세화산업', '절삭유 수용성 20L', '곽민수', '동부', '광물유', '활성', '2026-07-27', ''],
  ['A400', '세화산업', '빈칸 품목', '곽민수', '동부', '', '활성', '2026-07-27', ''],
  ['A500', '미래산업', '쉬는 품목', '김하늘', '동부', '펄프, PP', '비활성', '2026-07-27', ''],
  ['1000493286', '가온테크', '칼라박스 중형', '김하늘', '동부', '펄프, 재활용 폐지', '활성', '2026-07-27', '']];
// AI 가짜: 품목명으로 답을 정함
const AI = map => p => { const nm = /품목명: (.*)\n/.exec(p)[1]; return map[nm] === undefined ? null : map[nm]; };
const J = o => JSON.stringify(o);

console.log('── B그룹: 검토 시트 만들기(mpBuildTidyReview) ──');
{
  const e = makeEnv(ITEMS(), { ai: AI({ '방청 청비닐 봉투': '{"first":"폴리에틸렌"}', '폴리에스터 슬링벨트 2t': '```json\n{"first": "폴리에스터"}\n```', '칼라박스 중형': null }) });
  const before = J(e.sheets['품목마스터'].data);
  e.ctx.mpBuildTidyReview();
  const t = e.sheets['시황-정리검토'];
  check('B1 시트를 새로 만들고 머리줄 11칸 + 1행 고정', t && J(t.data[0]) === J(e.ctx.MP_TIDY_HEAD_ || ['품목마스터 행', '자재코드', '고객사', '품목명', '지금 원자재 칸', '제안 주원자재 (첫 번째)', 'AI 판단 1위', '비교', '최종 주원자재 (재홍님 확인)', '반영 상태', '메모']) && t.frozen === 1, t && t.data[0]);
  const rows = t.data.slice(1);
  check('B2 활성 품목만 5줄(비활성 A500 제외)', rows.length === 5 && !rows.some(r => r[1] === 'A500'), rows.map(r => r[1]));
  const by = c => rows.find(r => r[1] === c);
  check('B3 같음: F=첫 번째, G=AI, H=같음, I=F, J=대기', J(by('A100').slice(4, 11)) === J(['폴리에틸렌, VCI 방청제', '폴리에틸렌', '폴리에틸렌', '같음', '폴리에틸렌', '대기', '']), by('A100'));
  check('B4 다름: AI가 두 번째를 고르면 H=다름, I는 여전히 첫 번째(나일론)', by('A200')[6] === '폴리에스터' && by('A200')[7] === '다름' && by('A200')[8] === '나일론', by('A200'));
  check('B5 원자재 1개: AI 안 물음 → G 빈칸, H=비교 안 함, K 이유', by('A300')[6] === '' && by('A300')[7] === '비교 안 함' && by('A300')[10] === '원자재 1개라 AI 안 물음', by('A300'));
  check('B6 원자재 빈칸: H=비교 안 함, K=원자재 칸이 비어 있음', by('A400')[7] === '비교 안 함' && by('A400')[10] === '원자재 칸이 비어 있음', by('A400'));
  check('B7 AI 실패: G 빈칸, H=AI 실패(다름 아님), K 안내', by('1000493286')[6] === '' && by('1000493286')[7] === 'AI 실패' && /다시 실행/.test(by('1000493286')[10]), by('1000493286'));
  check('B8 AI 질문은 원자재 2개 이상인 3건만', e.prompts.length === 3, e.prompts.length);
  check('B9 AI에는 품목명·후보만 — 고객사·담당 이름 없음', e.prompts.every(p => !/한빛정밀|대성기공|가온테크|박도윤|곽민수|김하늘/.test(p)) && /후보: 나일론, 폴리에스터/.test(e.prompts.join('\n')), e.prompts[0]);
  check('B10 품목마스터는 한 칸도 안 바뀜', J(e.sheets['품목마스터'].data) === before);
  check('B11 자재코드 등 새 줄은 텍스트(@) 서식 — 1000493286이 숫자로 안 바뀜', t.formats.some(f => f[4] === '@' && f[0] === 2 && f[2] === 5) && by('1000493286')[1] === '1000493286', t.formats);
  check('B12 A열=품목마스터 행 번호(참고용)', by('A200')[0] === 3 && by('1000493286')[0] === 7, rows.map(r => r[0]));
  check('B13 잠금 안 잡음(품목마스터는 읽기만)', e.locked === 0, e.locked);
  check('B14 실행 기록에 개수 요약', /새 줄 5개\(같음 1 · 다름 1 · 비교 안 함 2 · AI 실패 1\)/.test(e.logs.join('\n')), e.logs);
}
{
  // 후보 밖 이름·깨진 JSON은 실패로
  const e = makeEnv(ITEMS(), { ai: AI({ '방청 청비닐 봉투': '{"first":"알루미늄"}', '폴리에스터 슬링벨트 2t': '모르겠어요', '칼라박스 중형': '{"first":" 재활용  폐지 "}' }) });
  e.ctx.mpBuildTidyReview();
  const rows = e.sheets['시황-정리검토'].data.slice(1), by = c => rows.find(r => r[1] === c);
  check('B15 후보에 없는 이름(알루미늄) → AI 실패', by('A100')[7] === 'AI 실패' && by('A100')[6] === '', by('A100'));
  check('B16 JSON 아님 → AI 실패', by('A200')[7] === 'AI 실패', by('A200'));
  check('B17 띄어쓰기만 다른 이름은 후보 이름 그대로 받아 비교(재활용 폐지 → 다름)', by('1000493286')[6] === '재활용 폐지' && by('1000493286')[7] === '다름', by('1000493286'));
}

console.log('── R그룹: 다시 실행 ──');
{
  const items = ITEMS();
  const e = makeEnv(items, { ai: AI({ '방청 청비닐 봉투': '{"first":"폴리에틸렌"}', '폴리에스터 슬링벨트 2t': '{"first":"폴리에스터"}', '칼라박스 중형': null }) });
  e.ctx.mpBuildTidyReview();
  const t = e.sheets['시황-정리검토'];
  const rowA200 = t.data.findIndex(r => r[1] === 'A200');
  t.data[rowA200][8] = '폴리에스터'; t.data[rowA200][10] = 'AI 판단 채택'; // 재홍님이 고침
  e.sheets['품목마스터'].data.push(['A600', '한빛정밀', 'PE 지퍼백 대형', '박도윤', '동부', 'LDPE, 잉크', '활성', '2026-12-18', '']);
  e.prompts.length = 0;
  vm.runInContext('callAIBatch_ = function (prompts) { env_prompts.push.apply(env_prompts, prompts); return { texts: prompts.map(function (p) { return /칼라박스/.test(p) ? \'{"first":"펄프"}\' : \'{"first":"LDPE"}\'; }), processedCount: prompts.length }; }', Object.assign(e.ctx, { env_prompts: e.prompts }));
  e.ctx.mpBuildTidyReview();
  const rows = t.data.slice(1), by = c => rows.find(r => r[1] === c);
  check('R1 재홍님이 고친 I·K는 그대로(폴리에스터 · AI 판단 채택)', by('A200')[8] === '폴리에스터' && by('A200')[10] === 'AI 판단 채택', by('A200'));
  check('R2 새 품목(A600)만 맨 아래 1줄 덧붙임, 기존 줄 수 그대로', rows.length === 6 && rows[5][1] === 'A600' && rows[5][7] === '같음', rows.map(r => r[1]));
  check('R3 AI 실패 줄만 다시 물어 G·H·K 고침(펄프 → 같음, K 비움), I·J는 그대로', by('1000493286')[6] === '펄프' && by('1000493286')[7] === '같음' && by('1000493286')[10] === '' && by('1000493286')[8] === '펄프' && by('1000493286')[9] === '대기', by('1000493286'));
  check('R4 다시 물은 질문 = 새 품목 1 + AI 실패 1 = 2건(같음·다름 줄은 다시 안 물음)', e.prompts.length === 2, e.prompts.length);
}

console.log('── A그룹: [반영](mpApplyTidyReview) ──');
function tidyRows() {
  return [['품목마스터 행', '자재코드', '고객사', '품목명', '지금 원자재 칸', '제안 주원자재 (첫 번째)', 'AI 판단 1위', '비교', '최종 주원자재 (재홍님 확인)', '반영 상태', '메모'],
    [2, 'A100', '한빛정밀', '방청 청비닐 봉투', '폴리에틸렌, VCI 방청제', '폴리에틸렌', '폴리에틸렌', '같음', '폴리에틸렌', '대기', ''],
    [3, 'A200', '대성기공', '폴리에스터 슬링벨트 2t', '나일론, 폴리에스터', '나일론', '폴리에스터', '다름', '폴리에스터', '대기', 'AI 판단 채택'],
    [4, 'A300', '세화산업', '절삭유 수용성 20L', '광물유', '광물유', '', '비교 안 함', '광물유', '대기', '원자재 1개라 AI 안 물음'],
    [7, '1000493286', '가온테크', '칼라박스 중형', '펄프, 재활용 폐지', '펄프', '재활용 폐지', '다름', '', '대기', ''],
    [9, 'A900', '없는회사', '지워진 품목', '구리, 아연', '구리', '구리', '같음', '구리', '대기', ''],
    [5, 'A400', '세화산업', '빈칸 품목', '', '', '', '비교 안 함', '', '반영됨', '']];
}
{
  const items = ITEMS();
  items[1][5] = '폴리에틸렌, 잉크'; // 검토 뒤 담당이 원자재를 바꿈
  // A200은 행이 밀림(맨 위에 새 줄이 끼어든 것처럼): 자재코드로 찾아야 함
  items.splice(1, 0, ['A050', '새회사', '끼어든 품목', '박도윤', '동부', '구리', '활성', '2026-12-18', '']);
  const e = makeEnv(items, { tidy: tidyRows() });
  e.ctx.mpApplyTidyReview();
  const it = e.sheets['품목마스터'].data, byI = c => it.find(r => r[0] === c);
  const t = e.sheets['시황-정리검토'].data, byT = c => t.find(r => r[1] === c);
  check('A1 정상: A200 F열=폴리에스터, I열=지금 날짜, J=반영됨 (행이 밀려도 자재코드로 찾음)', byI('A200')[5] === '폴리에스터' && Object.prototype.toString.call(byI('A200')[8]) === '[object Date]' && byT('A200')[9] === '반영됨', [byI('A200'), byT('A200')[9]]);
  check('A2 검토 뒤 원자재가 바뀐 A100은 건너뜀(F열 그대로)', byI('A100')[5] === '폴리에틸렌, 잉크' && byT('A100')[9] === '건너뜀(원자재 바뀜)', [byI('A100'), byT('A100')[9]]);
  check('A3 이미 1개로 같은 A300은 쓰지 않고 J=반영됨(이미 같음), I열(원자재수정일) 안 찍음', byI('A300')[5] === '광물유' && byI('A300')[8] === '' && byT('A300')[9] === '반영됨(이미 같음)', [byI('A300'), byT('A300')[9]]);
  check('A4 최종 칸이 빈 줄은 건너뜀(최종 칸 비어 있음)', byI('1000493286')[5] === '펄프, 재활용 폐지' && byT('1000493286')[9] === '건너뜀(최종 칸 비어 있음)', byT('1000493286'));
  check('A5 품목마스터에 없는 자재코드는 건너뜀(품목 없음)', byT('A900')[9] === '건너뜀(품목 없음)', byT('A900'));
  check('A6 대기가 아닌 줄(반영됨)은 손대지 않음', byT('A400')[9] === '반영됨' && byI('A400')[5] === '', byT('A400'));
  check('A7 다른 품목(끼어든 A050·비활성 A500)은 그대로', byI('A050')[5] === '구리' && byI('A500')[5] === '펄프, PP', [byI('A050'), byI('A500')]);
  check('A8 I열 서식 yyyy-mm-dd hh:mm:ss (기존 applyFrozenEdit_와 같은 서식)', e.sheets['품목마스터'].formats.some(f => f[1] === 9 && f[4] === 'yyyy-mm-dd hh:mm:ss'), e.sheets['품목마스터'].formats);
  check('A9 잠금 잡고 풀었음', e.locked === 1 && e.released === 1, [e.locked, e.released]);
  check('A10 실행 기록 요약', /반영됨 1 · 이미 같음 1 · 건너뜀 3/.test(e.logs.join('\n')), e.logs);
  const snap = J(it);
  e.ctx.mpApplyTidyReview();
  check('A11 다시 실행해도 품목마스터 변화 없음(대기 줄이 없음)', J(e.sheets['품목마스터'].data) === snap);
}
{
  const e = makeEnv(ITEMS(), { tidy: tidyRows(), lockOk: false });
  const snap = J(e.sheets['품목마스터'].data), snapT = J(e.sheets['시황-정리검토'].data);
  e.ctx.mpApplyTidyReview();
  check('A12 잠금 못 잡으면 아무것도 안 바꾸고 안내만', J(e.sheets['품목마스터'].data) === snap && J(e.sheets['시황-정리검토'].data) === snapT && /다른 작업이 실행 중/.test(e.logs.join('')), e.logs);
}
{
  const e = makeEnv(ITEMS(), {});
  e.ctx.mpApplyTidyReview();
  check('A13 검토 시트가 없으면 안내만(만들지 않음)', !e.sheets['시황-정리검토'] && /mpBuildTidyReview를 먼저/.test(e.logs.join('')), e.logs);
}
{
  // 순서·공백만 다른 경우는 "바뀜"이 아님(normalizeMaterialsForCompare_)
  const items = ITEMS(); items[1][5] = 'VCI 방청제 ,폴리에틸렌';
  const tidy = tidyRows(); tidy[1][8] = '폴리에틸렌';
  const e = makeEnv(items, { tidy: tidy });
  e.ctx.mpApplyTidyReview();
  const it = e.sheets['품목마스터'].data.find(r => r[0] === 'A100'), t = e.sheets['시황-정리검토'].data.find(r => r[1] === 'A100');
  check('A14 지금 칸이 순서·공백만 다르면(VCI 방청제 ,폴리에틸렌) 건너뛰지 않고 반영', it[5] === '폴리에틸렌' && t[9] === '반영됨', [it, t[9]]);
  const tidy2 = tidyRows(); tidy2[1][8] = ' VCI 방청제 , 폴리에틸렌 ';
  const e2 = makeEnv(ITEMS(), { tidy: tidy2 });
  e2.ctx.mpApplyTidyReview();
  check('A15 최종 칸이 지금 칸과 순서·공백만 다르면 반영됨(이미 같음), 품목마스터 안 씀', e2.sheets['품목마스터'].data.find(r => r[0] === 'A100')[5] === '폴리에틸렌, VCI 방청제' && e2.sheets['시황-정리검토'].data.find(r => r[1] === 'A100')[9] === '반영됨(이미 같음)');
}
{
  // 다시 실행: F칸에 앞뒤 공백이 있어도 같음/다름 판정이 흔들리지 않음
  const tidy = tidyRows().slice(0, 1).concat([[2, 'A100', '한빛정밀', '방청 청비닐 봉투', '폴리에틸렌, VCI 방청제', ' 폴리에틸렌 ', '', 'AI 실패', '폴리에틸렌', '대기', 'AI 응답 실패 — 다시 실행하면 이 줄만 다시 물음']]);
  const e = makeEnv(ITEMS(), { tidy: tidy, ai: AI({ '방청 청비닐 봉투': '{"first":"폴리에틸렌"}' }) });
  e.ctx.mpBuildTidyReview();
  const t = e.sheets['시황-정리검토'].data.find(r => r[1] === 'A100');
  check('R5 다시 물은 줄: F에 앞뒤 공백이 있어도 같음(거짓 "다름" 없음)', t[7] === '같음' && t[6] === '폴리에틸렌', t);
}
console.log('\n결과: PASS ' + passes + ' / FAIL ' + failures);
process.exit(failures ? 1 : 0);
