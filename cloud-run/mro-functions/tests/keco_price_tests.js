// cloud-run/mro-functions/tests/keco_price_tests.js
// 시황 리포트 7-가 시험: Code.gs의 국내 시세(한국환경공단 OpenAPI) 수집·준비 함수. 2026-12-30
// 실제 시트·OpenAPI는 부르지 않는다(네트워크 0건). 가격은 공개 통계 값, 아이디·키는 지어낸 값.
// 실행: (cloud-run/mro-functions 폴더에서) node tests/keco_price_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const code = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
let pass = 0, fail = 0;
function t(n, ok, x) { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  -> ' + JSON.stringify(x).slice(0, 700))); }
const J = JSON.stringify;
const p2 = n => String(n).padStart(2, '0');
function fmt(d, tz, f) { const k = new Date(d.getTime() + 9 * 3600000); return f.replace('yyyy', k.getUTCFullYear()).replace('MM', p2(k.getUTCMonth() + 1)).replace('dd', p2(k.getUTCDate())).replace('HH', p2(k.getUTCHours())).replace('mm', p2(k.getUTCMinutes())).replace(/^H$/, String(k.getUTCHours())).replace(/^M$/, String(k.getUTCMonth() + 1)); }
const cst = n => { const i = code.indexOf('\nconst ' + n + ' = '); if (i < 0) throw new Error(n); const r = code.slice(i + 1); return (r.startsWith('const ' + n + ' = [\n') ? r.slice(0, r.indexOf('\n];') + 3) : r.slice(0, r.indexOf('\n'))) + '\n'; };
const BLOCK = code.slice(code.indexOf('const MP_KECO_URL_'), code.indexOf('// ===================== 시황 리포트 7-가-2')) + '\nfunction mpCollectLists_() { listCalls.n++; }\nfunction mpIsBotPage_(h) { return /HW_CHECK/.test(h); }\n';
const fn = n => { const i = code.indexOf('\nfunction ' + n + '('); const r = code.slice(i + 1); return r.slice(0, r.indexOf('\n}\n') + 3); };
const USER = 'sampleuser', KEY = 'SAMPLE-KEY-0123456789-SECRET';

// 월별 값: 2025.12~2026.12 (전국 평균)
const V = { '폐지 (골판지)': [81.7, 81.6, 82.5, 81.5, 81.1, 81.2, 81.5, 83.8, 91.2, 92.9, 93.5, 93.9, 94.2], '폐지 (신문지)': [126.3, 125.9, 125, 124.7, 123.6, 125, 123.9, 124.5, 125.9, 125.7, 125.8, 126.6, 127.1],
  '플레이크 (PE)': [584, 585.6, 585.3, 586.6, 615.8, 643.5, 661, 660, 655, 652.9, 647.1, 646.6, 646.3], '폐금속류 (철스크랩)': [296.5, 308.1, 328.5, 334.6, 341.6, 361.3, 370, 365, 360, 358.9, 346.1, 328.6, 318] };
const YM = ['2025.12'].concat(Array.from({ length: 12 }, (_, i) => '2026.' + p2(i + 1)));
function api(year, last) {
  const data = [];
  YM.forEach((ym, i) => { if (ym.slice(0, 4) === String(year) && ym <= (last || '2026.12')) Object.keys(V).forEach(n => data.push({ INPUT_YYMM: ym, MATERIAL_NAME: n, SD_PRICE: '1', ALL_AVG: i % 2 ? V[n][i] : String(V[n][i]) })); });
  data.push({ INPUT_YYMM: year + '.01', MATERIAL_NAME: '플레이크 (ABS)', ALL_AVG: '-' });
  if (year === 2025) data.unshift({ INPUT_YYMM: '2025.11', MATERIAL_NAME: '폐지 (골판지)', ALL_AVG: 80 }); // 13개월보다 앞 — 준비 함수는 넣지 않아야 함
  return { result: [{ ERR_CODE: 'E000' }], dataHeader: [{}], data };
}
const HEAD = Array(14).fill('h');
function sheet(rows) {
  const st = { rows, writes: 0 };
  st.s = { getLastRow: () => rows.length, getRange: (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, k) => { const x = (rows[r - 1 + i] || [])[c - 1 + k]; return x === undefined ? '' : x; })),
    setValues: v => { st.writes++; v.forEach((row, i) => { while (rows.length < r + i) rows.push([]); row.forEach((x, k) => { rows[r - 1 + i][c - 1 + k] = x; }); }); },
    setValue: x => { st.writes++; rows[r - 1][c - 1] = x; }, setNumberFormat: () => ({}) }) };
  return st;
}
const SUN = ['폐지', '주원자재', 'SunSirs(생의사)', 1254, 'Wastepaper', '', '위안/톤', '', '', '', '', '', 'Y', ''];
function env(o) {
  const logs = [], mails = [], calls = [], props = o.noKey ? {} : { KECO_API_USER: ' ' + USER + ' ', KECO_API_KEY: KEY + '\n' };
  const src = sheet([HEAD.concat(['', '출처명', '구분', '주기', '받는 방법', '이용 조건', '마지막 수집'])].concat((o.src || [SUN]).map((r, i) => r.concat([''], i === 0 ? ['한국환경공단', '국내', '매월', '공공데이터포털 CSV', '1유형', ''] : Array(6).fill('')))));
  const pr = sheet([Array(11).fill('h')].concat(o.price || []));
  const NOW = new Date(o.now || '2026-12-30T02:10:00+09:00');
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(NOW.getTime()); } static now() { return NOW.getTime(); } }
  const listCalls = { n: 0 };
  const ctx = { listCalls, JSON, String, Number, Object, Array, Math, Date: D, isNaN, ADMIN_EMAIL: 'a@b', Logger: { log: s => logs.push(String(s)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    Utilities: { formatDate: fmt }, ScriptApp: { newTrigger: () => { props.RETRY = '1'; return { timeBased: () => ({ after: () => ({ create: () => ({ getUniqueId: () => 'T' }) }) }) }; } },
    MailApp: { sendEmail: (a, s, b) => mails.push(s + ' / ' + b) }, getSS_: () => ({ getSheetByName: n => n === '시황-출처' ? src.s : n === '시황-시세' ? pr.s : null }),
    mpFx_: () => 7.1, mpClearRetry_: () => {}, mpAiFailDigest_: () => {}, mpEnsureSettings_: () => [], mpHours_: () => ({ price: 2, report: 6, note: '' }), installPriceCollectionTrigger: () => {},
    mpParseList_: () => o.priceHtml ? null : ({ dates: ['2026-12-28', '2026-12-29'], rows: { 1254: [1582, 1572] } }),
    UrlFetchApp: { fetchAll: r => { if (o.priceThrow) throw new Error('네트워크'); return r.map(() => ({ getResponseCode: () => o.priceHttp || 200, getContentText: () => o.priceHtml || '' })); },
      fetch: (u, q) => { calls.push({ u, q }); if (o.throws) throw new Error('Request failed: ' + u + ' KEY=' + KEY); const y = Number(q.payload.YEAR); const b = o.body ? o.body(y) : api(y, o.last); return { getResponseCode: () => o.http || 200, getContentText: () => typeof b === 'string' ? b : J(b) }; } } };
  vm.createContext(ctx);
  vm.runInContext(['MP_SRC_SHEET_', 'MP_PRICE_SHEET_', 'MP_SECTORS_', 'MP_LIST_URL_', 'MP_SRC_HEAD_', 'MP_PRICE_HEAD_', 'MP_RETRY_PROP_', 'MP_LAST_PROP_', 'MP_RUNNING_PROP_', 'MP_PRICE_HOUR_DEFAULT_', 'MP_REPORT_HOUR_DEFAULT_', 'MP_TRIGGER_HOUR_PROP_'].map(cst).join('') + fn('mpNum_') + fn('collectMarketPrices') + BLOCK
    + '\nthis.setup = mpSetupKeco; this.col = collectMarketPrices; this.ROWS = MP_KECO_ROWS_; this.ITEMS = MP_KECO_ITEMS_;', ctx);
  return { listCalls, ctx, src, pr, logs, mails, calls, props, keco: () => pr.rows.slice(1).filter(r => r[2] === '한국환경공단'), all: () => J([logs, mails, props.MP_LAST_RESULT, pr.rows, src.rows]) };
}
const err = c => () => ({ result: [{ ERR_CODE: c, RESULT: 'x' }], data: null });

// ── S: 준비 함수
let e = env({}); e.ctx.setup();
t('S1 출처 3줄 추가(폐지·폐PE·고철 국내), 기존 줄 그대로', e.src.rows.length === 5 && e.src.rows.slice(2).map(r => r[0]).join() === '폐지(국내),폐PE(국내),고철(국내)' && e.src.rows[1][0] === '폐지' && e.src.rows[1][3] === 1254, e.src.rows);
t('S2 최근 13개월 × 4품목 = 52줄, 2025-12-10 ~ 2026-12-10', e.keco().length === 52 && e.keco()[0][0] === '2025-12-10' && e.keco()[51][0] === '2026-12-10', e.keco().length);
t('S3 한 줄 모양(KRW·원/kg·부가세 Y·환율 빈칸)', J(e.keco().find(r => r[0] === '2026-12-10' && r[3] === 'K010201')) === J(['2026-12-10', '폐지(국내)', '한국환경공단', 'K010201', '골판지', 94.2, 'KRW', '원/kg', 'Y', '', '2026-12-30 02:10']), e.keco()[48]);
t('S4 출처 목록의 환경공단 줄 글 고침(출처명·구분은 그대로)', e.src.rows[1].slice(15).join('|') === '한국환경공단|국내|매월(10일 기준·25일쯤 공개)|자원순환마루 OpenAPI(MART01)|이용허락범위 제한 없음(출처 표시함)|2026-12-30 02:10', e.src.rows[1].slice(15));
t('S5 값 확인용 기록 4줄', e.logs.some(l => /폐지\(골판지\) 2026-12 = 94.2원\/kg/.test(l)) && e.logs.length === 5, e.logs);
const n0 = e.pr.rows.length; e.ctx.setup();
t('S6 다시 실행해도 중복 없음', e.pr.rows.length === n0 && e.src.rows.length === 5);
[['키 없음', { noKey: true }], ['E003', { body: err('E003') }], ['접속 오류', { throws: true }], ['HTTP 500', { http: 500 }], ['깨진 답', { body: () => '<html>' }], ['칸 이름 바뀜', { body: () => ({ result: [{ ERR_CODE: 'E000' }], data: [{ A: 1 }] }) }],
  ['품목 이름 바뀜', { body: y => { const a = api(y); a.data.forEach(d => { d.MATERIAL_NAME = d.MATERIAL_NAME.replace('골판지', '박스'); }); return a; } }]].forEach(([n, o]) => { const x = env(o); x.ctx.setup(); t('S7 ' + n + ' → 멈춤, 시트에 쓰지 않음', x.src.writes === 0 && x.pr.writes === 0 && /^멈춤/.test(x.logs[0]), x.logs); });
e = env({ now: '2027-01-05T10:00:00+09:00', body: y => y === 2027 ? err('E099')() : api(y) }); e.ctx.setup();
t('S8 1월(올해 자료 없음 E099)에도 됨 — 작년 1년치', e.keco().length === 48 && e.keco()[47][0] === '2026-12-10', [e.keco().length, e.logs]);

// ── L: 시세가 실패한 날에도 SunSirs 목록 수집(7-가-2)은 돈다(중간에 끝나는 길이 없음)
[['HTTP 500', { priceHttp: 500 }], ['로봇 확인 페이지', { priceHtml: 'HW_CHECK' }], ['접속 오류', { priceThrow: true }]].forEach(([n, o]) => ['2026-12-30T02:10:00+09:00', '2026-12-30T05:10:00+09:00'].forEach(now => {
  const x = env(Object.assign({ now }, o)); x.ctx.col(); const late = /T05/.test(now);
  t('L1 시세 ' + n + (late ? ' · 마지막 시도(메일)' : ' · 다시 시도 예약') + ' → 목록 수집 1번 부름', x.listCalls.n === 1 && (late ? x.mails.length === 1 : x.props.RETRY === '1') && x.pr.rows.length === 1, [x.listCalls.n, x.mails, x.props, x.pr.rows.length]); }));

// ── C: 매일 수집
const ROWS = Array.from(e.ctx.ROWS).map(r => Array.from(r)), SRC = [SUN].concat(ROWS);
e = env({ src: SRC }); e.ctx.col();
t('C1 SunSirs 2줄 + 국내 12월까지, 마지막 수집 칸 갱신', e.pr.rows.filter(r => r[2] === 'SunSirs').length === 2 && e.keco().length === 48 && e.src.rows[1][20] === '2026-12-30 02:10' && e.calls.length === 1, [e.keco().length, e.logs]);
const full = e.pr.rows.slice(1); let x = env({ src: SRC, price: full }); x.ctx.col();
t('C2 이번 달 자료가 있으면 부르지 않음', x.calls.length === 0 && x.keco().length === 48);
const nov = full.filter(r => !(r[2] === '한국환경공단' && r[0] === '2026-12-10'));
x = env({ src: SRC, price: nov, now: '2026-12-24T02:10:00+09:00' }); x.ctx.col(); t('C3 24일까지는 지난달 자료가 있으면 부르지 않음', x.calls.length === 0);
x = env({ src: SRC, price: nov, now: '2026-12-25T02:10:00+09:00', last: '2026.11' }); x.ctx.col(); t('C4 25일부터 부름 · 아직 공개 전이면 조용히 넘어감', x.calls.length === 1 && x.mails.length === 0 && x.keco().length === 44, x.mails);
x = env({ src: SRC, price: nov, now: '2027-01-03T02:10:00+09:00' }); x.ctx.col(); t('C5 해가 바뀌어도 작년 12월분을 받음', x.calls[0].q.payload.YEAR === '2026' && x.keco().length === 48, x.calls);
x = env({ src: SRC, price: nov, now: '2027-01-10T02:10:00+09:00', last: '2026.11' }); x.ctx.col(); t('C6 다음 달 10일까지 없으면 메일', x.mails.length === 1 && /12월 자료가 아직/.test(x.mails[0]), x.mails);
x = env({ src: SRC, price: nov, body: err('E002') }); x.ctx.col();
t('C7 키 기한 지남 → 기간 연장 메일, SunSirs는 저장, 1시간 뒤 다시 하기는 안 걸림', /기간 연장/.test(x.mails.join()) && !x.props.RETRY && x.pr.rows.filter(r => r[2] === 'SunSirs').length === 2, [x.mails, x.props]);
x = env({ src: SRC, throws: true }); x.ctx.col(); t('C8 접속 오류여도 SunSirs는 저장', x.pr.rows.filter(r => r[2] === 'SunSirs').length === 2 && x.keco().length === 0 && !x.props.RETRY);
x = env({}); x.ctx.col(); t('C9 국내 줄이 없으면(준비 전) 부르지 않음', x.calls.length === 0 && x.mails.length === 0);
x = env({ src: [SUN].concat(ROWS.map(r => { const c = r.slice(); c[12] = 'N'; return c; })) }); x.ctx.col(); t('C10 사용=N이면 받지 않음', x.calls.length === 0);

// 2027-01-01 7-다: 일부 품목만 빠진 달도 10일에 알림
const part = y => { const a = api(y); a.data = a.data.filter(d => !(/신문지|철스크랩/.test(d.MATERIAL_NAME) && /^2026\D?12$/.test(d.INPUT_YYMM))); return a; };
x = env({ src: SRC, price: nov, body: part, now: '2027-01-10T02:10:00+09:00' }); x.ctx.col();
t('C11 12월에 신문지·고철만 빠짐 → 받은 2개는 저장, 메일 1통에 빠진 이름만', x.keco().filter(r => r[0] === '2026-12-10').map(r => r[3]).sort().join() === 'K010201,K020101' && x.mails.length === 1 && /12월 자료에 일부 품목이 없음 — 폐지\(국내\) 신문지, 고철\(국내\) 철스크랩\(/.test(x.mails[0]) && !/골판지|공개되지/.test(x.mails[0]), x.mails);
t('C12 일부 문제로 보냄(다시 시도 예약 없음)', /일부 문제/.test(J(x.mails)) && !x.props.RETRY, [x.mails, x.props]);
['2027-01-09', '2027-01-11', '2026-12-26'].forEach(d => { x = env({ src: SRC, price: nov, body: part, now: d + 'T02:10:00+09:00' }); x.ctx.col(); t('C13 10일이 아니면 조용함(' + d + ')', x.mails.length === 0 && x.calls.length === 1, x.mails); });
x = env({ src: SRC, price: nov, now: '2027-01-10T02:10:00+09:00' }); x.ctx.col(); t('C14 10일에 네 품목을 다 받으면 메일 없음', x.mails.length === 0 && x.keco().filter(r => r[0] === '2026-12-10').length === 4, x.mails);

// ── K: 키 보호
const leak = [env({ throws: true, src: SRC }), env({ body: err('E003'), src: SRC }), env({ http: 500, src: SRC }), env({ src: SRC })]; leak.forEach(z => { z.ctx.col(); z.ctx.setup(); });
t('K1 기록·메일·시트 어디에도 키·아이디가 없음', leak.every(z => !z.all().includes(KEY) && !z.all().includes(USER)));
t('K2 키는 본문으로만 보냄(주소에는 없음), 앞뒤 빈칸은 뗌', leak.every(z => z.calls.every(c => c.u === 'https://www.recycling-info.or.kr/sds/JsonApi.do' && c.q.method === 'post' && c.q.payload.KEY === KEY && c.q.payload.USRID === USER)));
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
