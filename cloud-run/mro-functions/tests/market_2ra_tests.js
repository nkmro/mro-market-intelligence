// cloud-run/mro-functions/tests/market_2ra_tests.js
// 시황 리포트 2-라 가짜 데이터 시험. 2026-12-22
// 실제 시트·SunSirs·AI는 쓰지 않는다(네트워크 호출 0건).
//   R그룹: Code.gs mpAddSources2ra — 「시황-출처」 39줄 추가(연결 줄·사용 Y/N·다시 실행해도 중복 없음)
//   C그룹: Code.gs collectMarketPrices — 같은 항목번호를 두 원자재명 줄이 쓰면 둘 다 저장, 같은 날 다시 돌려도 중복 없음
//   P그룹: 원자재 추천 프롬프트의 「시황-출처」 이름 목록(Cloud Run buildPrompt·suggestForItemName)
// 실행: (cloud-run/mro-functions 폴더에서) node tests/market_2ra_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const dir = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(dir, '..', '..', 'apps-script', 'Code.gs'), 'utf8');
const ms = require(path.join(dir, 'lib', 'materialSuggest.js'));

let failures = 0, passes = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 700)));
  if (cond) passes++; else failures++;
}
const J = s => JSON.stringify(s);
function extractFn(name) {
  const start = code.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('Code.gs에서 못 찾음: ' + name);
  const rest = code.slice(start + 1);
  const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|const [A-Z_0-9]+ =)/);
  return m < 0 ? rest : rest.slice(0, m + 1);
}
function extractConst(name) {
  const i = code.indexOf('\nconst ' + name + ' = ');
  if (i < 0) throw new Error('Code.gs 상수 못 찾음: ' + name);
  const rest = code.slice(i + 1);
  const end = rest.startsWith('const ' + name + ' = [') && !/^const [^\n]*\];/.test(rest) ? rest.indexOf('\n];') + 3 : rest.indexOf('\n') ;
  return rest.slice(0, end) + '\n';
}
// Utilities.formatDate 흉내(Asia/Seoul)
function fmt(d, tz, f) {
  const k = new Date(d.getTime() + 9 * 3600000), p = n => String(n).padStart(2, '0');
  return f.replace('yyyy', k.getUTCFullYear()).replace('MM', p(k.getUTCMonth() + 1)).replace('dd', p(k.getUTCDate()))
    .replace('HH', p(k.getUTCHours())).replace('mm', p(k.getUTCMinutes())).replace(/^M$/, String(k.getUTCMonth() + 1)).replace(/^H$/, String(k.getUTCHours()));
}

// 지금 「시황-출처」(1단계 MP_SEED_ 78줄 + 머리글, P~U열 출처 목록) 흉내
const SEED = vm.runInNewContext(extractConst('MP_SEED_') + 'MP_SEED_;');
const HEAD = vm.runInNewContext(extractConst('MP_SRC_HEAD_') + 'MP_SRC_HEAD_;');
function makeSrcSheet(opts) {
  opts = opts || {};
  const rows = [HEAD.concat(['', '출처명', '구분', '주기', '받는 방법', '이용 조건', '마지막 수집'])];
  SEED.filter(r => !(opts.drop || []).includes(r[0])).forEach(r => rows.push([r[0], '', 'SunSirs(생의사)', r[1], r[2], r[3], r[4], '', '', '', '', '', r[5], r[6]]));
  for (let i = 1; i < 120; i++) { while (rows.length <= i) rows.push(new Array(14).fill('')); while (rows[i].length < 21) rows[i].push(''); }
  rows[1][15] = 'SunSirs(생의사)'; rows[2][15] = '환율';
  const st = { rows, writes: [] };
  st.sheet = {
    getLastRow: () => { let l = 0; rows.forEach((r, i) => { if (r.some(v => v !== '')) l = i + 1; }); return l; },
    getRange: (r, c, nr, nc) => ({
      getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = rows[r - 1 + i] || []; out.push(Array.from({ length: nc || 1 }, (_, k) => row[c - 1 + k] === undefined ? '' : row[c - 1 + k])); } return out; },
      setValues: v => { st.writes.push([r, c, v.length]); v.forEach((row, i) => { while (rows.length < r + i) rows.push([]); row.forEach((x, k) => { rows[r - 1 + i][c - 1 + k] = x; }); }); },
      setValue: x => { rows[r - 1][c - 1] = x; },
      setNumberFormat: () => ({})
    })
  };
  return st;
}

(async () => {
  // ═════════════════════════ R그룹 ═════════════════════════
  console.log('── R그룹: mpAddSources2ra ──');
  const ROWS = vm.runInNewContext(extractConst('MP_2RA_ROWS_') + 'MP_2RA_ROWS_;');
  const kinds = ROWS.reduce((a, r) => (a[r[1]] = (a[r[1]] || 0) + 1, a), {});
  check('R1 39줄 = 주원자재 31(새로 받기 28 + 이름 연결 3) + 기초 원료 8', ROWS.length === 39 && kinds['주원자재'] === 31 && kinds['기초 원료'] === 8 && ROWS.filter(r => r[6]).length === 3, kinds);
  const ID_1222 = [89, 602, 1767, 1769, 733, 1239, 965, 427, 758, 737, 226, 1317, 1471, 1481, 1302, 1476, 1521, 1497, 741, 1582, 1547, 1504, 1585, 1726, 1466, 1776, 1615, 1283, 856, 438, 1209, 1625, 1540, 648, 1618, 231, 1287, 464, 778, 1249, 1324, 723, 1505];
  const ids = ROWS.flatMap(r => [r[2] && r[2][0], r[3] && r[3][0]]).filter(Boolean);
  check('R2 항목번호 43개 = 12/22 SunSirs 목록 페이지에서 실제 수집 정규식으로 찾은 번호와 같음(빠짐·추가 없음)', J([...ids].sort((a, b) => a - b)) === J([...ID_1222].sort((a, b) => a - b)), ids);
  const seedIds = new Set(SEED.map(r => r[1])), seedNames = new Set(SEED.map(r => r[0]));
  check('R3 새 항목번호는 지금 78줄과 겹치지 않음, 새 원자재명도 지금 A열 이름과 겹치지 않음', ids.every(i => !seedIds.has(i)) && ROWS.every(r => !seedNames.has(r[0])));
  const use = ROWS.reduce((a, r) => (a[r[4]] = (a[r[4]] || []).concat(r[0]), a), {});
  check('R4 사용=N은 전분·소석회·규산나트륨 3줄뿐(12/22 재홍님 결정), 나머지 36줄 Y', J(use.N) === J(['전분', '소석회', '규산나트륨']) && use.Y.length === 36, use.N);

  function runAdd(st) {
    const logs = [];
    const ctx = { String, Logger: { log: s => logs.push(String(s)) }, getSS_: () => ({ getSheetByName: n => n === '시황-출처' ? st.sheet : null }) };
    vm.runInNewContext(['MP_SRC_SHEET_', 'MP_SRC_HEAD_', 'MP_2RA_ROWS_'].map(extractConst).join('') + extractFn('mp2raRow_') + '\n' + extractFn('mpAddSources2ra') + '\nthis.__r = mpAddSources2ra();', ctx);
    return { r: ctx.__r, logs };
  }
  let st = makeSrcSheet();
  let out = runAdd(st);
  const added = st.rows.slice(79, 118);
  check('R5 78줄 바로 아래(80행)부터 39줄 추가 — 1~79행·P~U열(출처 목록)은 그대로', out.r.added === 39 && st.rows[79][0] === '요소' && st.rows[117][0] === 'MMA' && st.rows[78][0] === SEED[77][0] && st.rows[1][15] === 'SunSirs(생의사)' && st.rows[80][15] === '', out);
  const row = n => st.rows.find(r => r[0] === n);
  check('R6 일반 줄: 요소 = SunSirs(생의사)·89·Urea·농업용 고급·위안/톤, 2순위 빈칸, 사용 Y, 종류 주원자재', J(row('요소').slice(0, 14)) === J(['요소', '주원자재', 'SunSirs(생의사)', 89, 'Urea', '농업용 고급', '위안/톤', '', '', '', '', '', 'Y', '']));
  check('R7 2순위 줄: 리튬 = 733 탄산리튬 → 1239 수산화리튬 / 소다애시 = 737 중질 → 226 경질', row('리튬')[3] === 733 && row('리튬')[8] === 1239 && row('소다애시')[3] === 737 && row('소다애시')[8] === 226 && row('소다애시')[11] === '위안/톤');
  check('R8 연결 줄: 나일론 = 지금 PA6(102)·PA66(1224) 줄의 1순위 칸 그대로 / 아크릴 수지 = PMMA(1328) / 폴리우레탄 = MDI(975)·TDI(1095)',
    J(row('나일론').slice(2, 12)) === J(row('PA6').slice(2, 7).concat(row('PA66').slice(2, 7))) && row('나일론')[3] === 102 && row('나일론')[8] === 1224
    && row('아크릴 수지')[3] === 1328 && row('아크릴 수지')[7] === '' && row('폴리우레탄')[3] === 975 && row('폴리우레탄')[8] === 1095);
  check('R9 기초 원료 줄: 종류 "기초 원료"(형석 231·R22 1287·페놀 464·포름알데히드 778·CPL 1249·아크릴로니트릴 1324·질산 723·MMA 1505)',
    added.filter(r => r[1] === '기초 원료').map(r => r[0] + r[3]).join(',') === '형석231,R221287,페놀464,포름알데히드778,CPL1249,아크릴로니트릴1324,질산723,MMA1505');
  check('R10 실행 기록: 추가 39줄(80행부터, Y 36 · N 3)', out.logs.some(l => l.includes('추가 39줄(80행부터, 사용=Y 36 · N 3)')), out.logs);
  out = runAdd(st);
  check('R11 다시 실행 → 추가 0줄, 39줄 모두 "이미 있어 건너뜀"(중복 없음)', out.r.added === 0 && out.r.skipped.length === 39 && st.rows[118][0] === '', out.r);
  st = makeSrcSheet({ drop: ['PMMA'] });
  out = runAdd(st);
  check('R12 연결할 줄(PMMA)이 없으면 그 줄만 못 만들고(기록 남김) 나머지 38줄은 추가', out.r.added === 38 && J(out.r.broken) === J(['아크릴 수지(연결할 PMMA 줄이 없음)']), out.r);

  // ═════════════════════════ C그룹: 시세 수집 ═════════════════════════
  console.log('── C그룹: collectMarketPrices(같은 항목번호를 두 이름이 씀) ──');
  const now = new Date();
  const mmdd = t => fmt(new Date(t), '', 'MM-dd');
  const D1 = mmdd(now.getTime() - 86400000 * 2), D2 = mmdd(now.getTime() - 86400000);
  const listHtml = items => '<ul><li><p>Commodity</p><p>Sectors</p><p>' + D1 + '</p><p>' + D2 + '</p></li>'
    + items.map(([id, v1, v2]) => '<li data_id="' + id + '"><a href="x"><p>N</p><p>S</p><p>' + v1 + '</p><p>' + v2 + '</p></a></li>').join('') + '</ul>';
  function runCollect(srcRows, priceRows, pageItems) {
    const props = {}, mails = [], logs = [];
    const pr = { rows: [['날짜', '원자재명', '출처', '항목번호']].concat(priceRows) };
    const prSheet = {
      getLastRow: () => pr.rows.length,
      getRange: (r, c, nr, nc) => ({
        getValues: () => pr.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)),
        setValues: v => { v.forEach((x, i) => { pr.rows[r - 1 + i] = x; }); },
        setNumberFormat: () => ({})
      })
    };
    const ctx = {
      JSON, String, Number, Object, Array, Math, Date,
      Logger: { log: s => logs.push(String(s)) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
      Utilities: { formatDate: fmt },
      UrlFetchApp: { fetchAll: reqs => reqs.map((q, i) => ({ getResponseCode: () => 200, getContentText: () => listHtml(i === 0 ? pageItems : []) })) },
      ScriptApp: { newTrigger: () => ({ timeBased: () => ({ after: () => ({ create: () => ({ getUniqueId: () => 'T' }) }) }) }) },
      MailApp: { sendEmail: (to, subj, body) => mails.push(subj + ' / ' + body) },
      getSS_: () => ({ getSheetByName: n => n === '시황-출처' ? srcRows.sheet : n === '시황-시세' ? prSheet : null }),
      mpFx_: () => 7.1, mpKecoCollect_: () => [] /* 7-가: keco_price_tests.js에서 시험 */, mpIsBotPage_: () => false, mpCollectLists_: () => {} /* 7-가-2: sunsirs_lists_tests.js에서 시험 */, mpClearRetry_: () => {}, mpAiFailDigest_: () => {},
      mpEnsureSettings_: () => [], mpHours_: () => ({ price: 2, report: 6, note: '' }), installPriceCollectionTrigger: () => { props.MP_PRICE_TRIGGER_HOUR = '2'; } // 2026-12-23 4-나
    };
    vm.runInNewContext(['ADMIN_EMAIL', 'MP_SRC_SHEET_', 'MP_PRICE_SHEET_', 'MP_SECTORS_', 'MP_LIST_URL_', 'MP_SRC_HEAD_', 'MP_PRICE_HEAD_', 'MP_RETRY_PROP_', 'MP_LAST_PROP_', 'MP_RUNNING_PROP_', 'MP_PRICE_HOUR_DEFAULT_', 'MP_REPORT_HOUR_DEFAULT_', 'MP_TRIGGER_HOUR_PROP_'] /* 2026-12-23 4-나: 고정 5시 → 설정 시각 */.map(extractConst).join('')
      + ['mpNum_', 'mpDate_', 'mpParseList_', 'collectMarketPrices'].map(extractFn).join('\n') + '\nthis.__c = collectMarketPrices;', ctx);
    ctx.__c();
    return { pr: pr.rows, mails, logs, props };
  }
  // 「시황-출처」: PA6(102) + 나일론(102·1224 연결) + PA66(1224) + 요소(89) + 소석회(1625, 사용 N)
  const mini = makeSrcSheet();
  mini.rows.splice(1, mini.rows.length - 1);
  [['PA6', '', 'SunSirs(생의사)', 102, 'PA6', '', '위안/톤', '', '', '', '', '', 'Y', ''],
    ['PA66', '', 'SunSirs(생의사)', 1224, 'PA66', '', '위안/톤', '', '', '', '', '', 'Y', ''],
    ['나일론', '주원자재', 'SunSirs(생의사)', 102, 'PA6', '', '위안/톤', 'SunSirs(생의사)', 1224, 'PA66', '', '위안/톤', 'Y', ''],
    ['요소', '주원자재', 'SunSirs(생의사)', 89, 'Urea', '', '위안/톤', '', '', '', '', '', 'Y', ''],
    ['소석회', '주원자재', 'SunSirs(생의사)', 1625, 'Calcium oxide (quicklime)', '', '위안/톤', '', '', '', '', '', 'N', '']].forEach(r => mini.rows.push(r.concat(new Array(7).fill(''))));
  const PAGE = [[102, '13,283.33', '13,300.00'], [1224, '17,933.33', '17,900.00'], [89, '1,767.50', '1,770.00'], [1625, '690.00', '690.00']];
  let c = runCollect(mini, [], PAGE);
  const got = c.pr.slice(1).map(r => r[1] + ':' + r[3] + ':' + r[0].slice(5));
  check('C1 같은 항목번호(102·1224)를 쓰는 PA6·PA66·나일론이 각자 이름으로 날짜 2개씩 저장 — 나일론 4줄(102·1224 × 2일)',
    got.filter(x => x.startsWith('나일론:')).length === 4 && got.filter(x => x.startsWith('PA6:102')).length === 2 && got.filter(x => x.startsWith('PA66:')).length === 2, got);
  check('C2 사용=N(소석회)은 받지 않음, 요소(89)는 받음 → 전체 10줄', !got.some(x => x.startsWith('소석회')) && got.filter(x => x.startsWith('요소:89')).length === 2 && got.length === 10, got);
  const again = runCollect(mini, c.pr.slice(1), PAGE);
  check('C3 같은 날 다시 돌려도 새로 쓰는 줄 0(이름+항목번호+날짜로 중복 확인)', again.pr.length === c.pr.length && /저장 0줄/.test(again.props.MP_LAST_RESULT || again.logs.join(' ')), { n: again.pr.length, last: again.props.MP_LAST_RESULT });
  const old = c.pr.slice(1).filter(r => r[1] === 'PA6' || r[1] === 'PA66' || r[1] === '요소');
  const mix = runCollect(mini, old, PAGE);
  check('C4 [기존 데이터] 어제까지 PA6·PA66·요소만 쌓여 있던 상태 → 오늘은 나일론 4줄만 새로(기존 줄은 그대로 중복 없음)',
    mix.pr.length - 1 === old.length + 4 && mix.pr.slice(old.length + 1).every(r => r[1] === '나일론'), mix.pr.slice(old.length + 1).map(r => r[1]));
  const miss = runCollect(mini, [], PAGE.filter(p => p[0] !== 89));
  check('C5 목록에서 항목(요소 89)이 빠지면 → 나머지는 저장, "목록에서 못 찾은 항목 1개: 요소(89)" 문제로 기록(5시 이후면 관리자 메일)',
    /목록에서 못 찾은 항목 1개: 요소\(89\)/.test(miss.props.MP_LAST_RESULT || '') && miss.pr.length - 1 === 8, miss.props.MP_LAST_RESULT);

  // ═════════════════════════ P그룹: 추천 프롬프트 ═════════════════════════
  console.log('── P그룹: 원자재 추천 프롬프트의 「시황-출처」 이름 목록 ──');
  const p1 = ms.buildPrompt([['RM001', '고무', '고무', '활성']], '테스트 품목', ['요소', '코발트']);
  check('P1 프롬프트에 [시세를 받을 수 있는 원자재 이름] 칸 = "요소, 코발트" + 8번 규칙', p1.includes('[시세를 받을 수 있는 원자재 이름]\n요소, 코발트\n') && p1.includes('8. 새 원자재(isNew: true)를 제안할 때'));
  check('P2 이름 목록이 없으면 "(없음)"', ms.buildPrompt([['RM001', '고무']], 'x').includes('[시세를 받을 수 있는 원자재 이름]\n(없음)\n'));
  function deps(readSourceNames) {
    const seen = [];
    let t = 1000;
    return { seen, d: { now: () => t, io: { readRawRows: async () => [['RM001', '고무', '고무', '활성', 1]], readSourceNames }, ai: async (prompt) => { seen.push(prompt); t += 10; return { text: null, ms: 10, error: 'X' }; }, lock: {} } };
  }
  let dd = deps(async () => ['요소', '리튬']);
  let log = {};
  await ms.suggestForItemName(dd.d, '테스트 품목', { aiAttempts: 1, aiTimeoutSec: 40, deadlineMs: 60000 }, log);
  check('P3 Cloud Run 추천: 「시황-출처」 이름을 읽어 프롬프트에 넣음(로그 srcNames=2)', dd.seen[0].includes('\n요소, 리튬\n') && log.srcNames === 2, log);
  dd = deps(async () => { throw new Error('시트 읽기 실패'); });
  log = {};
  await ms.suggestForItemName(dd.d, '테스트 품목', { aiAttempts: 1, aiTimeoutSec: 40, deadlineMs: 60000 }, log);
  check('P4 「시황-출처」를 못 읽어도 추천은 그대로 진행("(없음)", 로그 srcNamesError)', dd.seen.length === 1 && dd.seen[0].includes('\n(없음)\n') && /시트 읽기 실패/.test(log.srcNamesError), log);
  const io = ms.makeSheetsIO({ request: async ({ url }) => { if (!decodeURIComponent(url).includes('/values/시황-출처!A2:M')) throw new Error('범위 이상 ' + url); return { data: { values: [['요소', '', 'S', 89, '', '', '', '', '', '', '', '', 'Y'], ['소석회', '', 'S', 1625, '', '', '', '', '', '', '', '', 'N'], [' 요소 ', '', '', '', '', '', '', '', '', '', '', '', 'Y']] } }; } }, 'SID');
  check('P5 makeSheetsIO.readSourceNames: 「시황-출처」 A2:M → 사용=Y 이름만, 같은 이름 1번(기초 원료 후보와 같은 규칙)', J(await io.readSourceNames()) === '["요소"]');

  console.log('\n결과: PASS ' + passes + ' / FAIL ' + failures);
  process.exitCode = failures ? 1 : 0;
})().catch(err => { console.error('시험 실행 오류:', err); process.exitCode = 1; });
