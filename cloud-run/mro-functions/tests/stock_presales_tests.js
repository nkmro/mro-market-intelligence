// node tests/stock_presales_tests.js — 2026-12-05 재고·선매출 1단계(lib/stockPresales.js + index.js view=stock·stockUpload·사용자 M열 + feed.html 화면 연결).
// 시트·Firestore·네트워크 없음. 회사·품목·금액은 모두 가짜(실제 회계 숫자 아님 — 저장소에 실제 숫자를 넣지 않는 규칙).
// A그룹: 순수 함수. B그룹: index.js를 가짜 시트(메모리)로 호출 — 탭이 없을 때 자동 생성 · 다시 올리기 답변 이어 붙이기 · 권한. F그룹: feed.html 연결.
const path = require('path');
const fs = require('fs');
const sp = require('../lib/stockPresales');
let pass = 0, fail = 0;
function t(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra).slice(0, 600))); } }

// 가짜 원본 한 줄(29칸). o = { key, dept, sheet, gubun, buyer, mgr, buy, sell }
function row(o) {
  const v = sp.ORIG_COLS.map(function () { return ''; });
  const set = function (c, x) { v[sp.ORIG_COLS.indexOf(c)] = x; };
  set('아이템키', o.key); set('실적부서', o.dept || '동부지역'); set('시트구분', o.sheet === undefined ? '재고' : o.sheet); set('구분', o.gubun || '매출없는매입');
  set('고객사', (o.buyer || '가산정밀(주)') + ' 1공장'); set('구매사-통합', o.buyer || '가산정밀(주)'); set('구매사담당', o.mgr || '박도윤'); set('주문품명', '베어링'); set('규격', '6205ZZ');
  set('매입금액', o.buy === undefined ? 1000 : o.buy); set('매출금액', o.sell === undefined ? 1100 : o.sell); set('매입수량', 10); set('매출수량', 10); set('이익금', 100);
  return v;
}
const ST = function (key, buyer, buy, dept) { return { k: '재고', v: row({ key: key, buyer: buyer, buy: buy, dept: dept }) }; };
const PRE = function (key, buyer, sell, dept) { return { k: '선매출', v: row({ key: key, buyer: buyer, sell: sell, sheet: '당월매출', gubun: '매입없는매출', dept: dept }) }; };

// ── A: 순수 함수
t('A1 팀 이름 맞추기: 동부지역→동부 · 서부지역팀→서부 · 영업지원→영업지원 · 본사→본사', sp.normTeam('동부지역') === '동부' && sp.normTeam('서부지역팀') === '서부' && sp.normTeam('영업지원') === '영업지원' && sp.normTeam(' 중부지역 ') === '중부' && sp.normTeam('본사') === '본사');
t('A2 고르는 규칙: 재고 = 시트구분 재고 + 구분 매출없는매입 / 선매출 = 구분 매입없는매출 / 그 밖 = 빈칸 / 4팀 밖 실적부서 = 빈칸',
  sp.classify(row({ key: '1' })) === '재고' && sp.classify(row({ key: '1', sheet: '당월매출', gubun: '매입없는매출' })) === '선매출'
  && sp.classify(row({ key: '1', sheet: '재고', gubun: '매입없는매출' })) === '선매출' && sp.classify(row({ key: '1', sheet: '당월매출', gubun: '매출없는매입' })) === ''
  && sp.classify(row({ key: '1', gubun: '정상' })) === '' && sp.classify(row({ key: '1', dept: '본사' })) === '');
t('A3 금액: 재고 = 매입금액, 선매출 = 매출금액(쉼표 글자도 숫자로)', sp.amountOf('재고', row({ key: '1', buy: '1,234' })) === 1234 && sp.amountOf('선매출', row({ key: '1', sell: 5600 })) === 5600);
t('A4 탭 머리글: 재고선매출 39칸(A:AM, 원본 29칸 + 답변 7칸) · 요약 8칸 · 진행 5칸', sp.HEADERS[sp.TAB_ITEMS].length === 39 && sp.LAST_COL[sp.TAB_ITEMS] === 'AM' && sp.HEADERS[sp.TAB_SUM].length === 8 && sp.HEADERS[sp.TAB_PROG].length === 5
  && sp.HEADERS[sp.TAB_ITEMS][2] === '분류' && sp.HEADERS[sp.TAB_ITEMS][3] === '아이템키' && sp.HEADERS[sp.TAB_ITEMS][32] === '답변자');
t('A5 머리줄 확인: 그대로면 ok, 칸 하나 다르면 아님', sp.checkHeaders(sp.TAB_PROG, ['연월', '팀', '단계', '사람', '시각', '']).ok && !sp.checkHeaders(sp.TAB_PROG, ['연월', '팀', '단계', '사람']).ok);
t('A6 연월: 2026-11 ok · 2026-13·2026-1 아님 · 이전 달(1월 → 지난해 12월) · 2611 꼴', sp.isYm('2026-11') && !sp.isYm('2026-13') && !sp.isYm('2026-1') && sp.prevYm('2027-01') === '2026-12' && sp.prevYm('2026-11') === '2026-10' && sp.yymm('2026-11') === '2611');
t('A7 올리기 권한 M열: TRUE·true(체크칸)·"TRUE" = 있음, 빈칸·FALSE = 없음', sp.canUploadOf(['a', '', '', '', '', '', '', '', '', '', '', '', 'TRUE']) && sp.canUploadOf(['a', '', '', '', '', '', '', '', '', '', '', '', true])
  && !sp.canUploadOf(['a', '', '', '', '', '', '', '', '', '', '', '', false]) && !sp.canUploadOf(['a']) && sp.UPLOAD_COL === 12);
let c = sp.checkUpload({ ym: '2026-11', items: [ST('5601123', '가산정밀(주)', 4000), PRE('5602290', '마루베스틸(주)', 7000, '서부지역')], sums: [{ team: '동부지역', kind: '재고', buyer: '가산정밀(주)', prev: 5000, settle: 2000, add: 1000, cur: 4000 }] });
t('A8 올리기 검사 통과: 팀 = 파일에 든 팀(동부·서부 순서), 숫자 칸은 숫자', c.ok && c.teams.join() === '동부,서부' && c.items[0].v[sp.ORIG_COLS.indexOf('매입금액')] === 4000 && c.sums[0].team === '동부', c);
t('A9 올리기 검사 실패: 연월·빈 목록·29칸 아님·분류가 서버 규칙과 다름·아이템키 없음·요약 팀이 4팀 밖',
  sp.checkUpload({ ym: '2026-1', items: [ST('1')] }).error === 'BAD_MONTH' && sp.checkUpload({ ym: '2026-11', items: [] }).error === 'NO_ROWS'
  && sp.checkUpload({ ym: '2026-11', items: [{ k: '재고', v: [1, 2] }] }).error === 'BAD_ROW'
  && sp.checkUpload({ ym: '2026-11', items: [{ k: '선매출', v: row({ key: '1' }) }] }).error === 'BAD_ROW'
  && sp.checkUpload({ ym: '2026-11', items: [{ k: '재고', v: row({ key: '' }) }] }).error === 'NO_KEY'
  && sp.checkUpload({ ym: '2026-11', items: [ST('1')], sums: [{ team: '본사', kind: '재고', buyer: 'x' }] }).error === 'BAD_SUM');
t('A10 줄 묶기: 연속 줄은 범위 하나(5~7), 떨어진 줄은 따로, 모자란 칸은 빈칸으로 채움', JSON.stringify(sp.blocks({ 7: [1], 5: [1], 6: [1], 9: [2, 3] }, 'C', 3)) === JSON.stringify([{ range: 'A5:C7', values: [[1, '', ''], [1, '', ''], [1, '', '']] }, { range: 'A9:C9', values: [[2, 3, '']] }]));

// 처음 올리기(빈 탭)
const NOWS = '2026-12-02 09:10';
c = sp.checkUpload({ ym: '2026-11', items: [ST('5601123', '가산정밀(주)', 4000), ST('5590871', '가산정밀(주)', 2000), PRE('5602290', '마루베스틸(주)', 7000), ST('7000001', '서해산업(주)', 900, '서부지역')],
  sums: [{ team: '동부', kind: '재고', buyer: '가산정밀(주)', prev: 5000, settle: 2000, add: 3000, cur: 6000 }] });
let pl = sp.planUpload(Object.assign({}, c, { itemRows: [], sumRows: [], progRows: [], who: 'Lead@nkmro.com', stamp: NOWS }));
t('A11 처음 올림: 품목 4줄을 2~5행(동부 재고 2 → 동부 선매출 1 → 서부 재고 1 순서), 요약 1줄, 진행 2줄(동부·서부 올림)',
  pl.ok && pl.itemWrites.length === 1 && pl.itemWrites[0].range === 'A2:AM5' && pl.itemWrites[0].values.map(function (r) { return r[1] + r[2] + r[3]; }).join() === '동부재고5601123,동부재고5590871,동부선매출5602290,서부재고7000001'
  && pl.sumWrites[0].range === 'A2:H2' && pl.progWrites[0].range === 'A2:E3' && pl.progWrites[0].values[0].join('|') === '2026-11|동부|올림|lead@nkmro.com|' + NOWS, pl);
t('A12 팀별 요약: 동부 재고 2건 6,000원 · 선매출 1건 7,000원, 서부 재고 1건, 처음', pl.teams[0].team === '동부' && pl.teams[0].stock.n === 2 && pl.teams[0].stock.amount === 6000 && pl.teams[0].pre.amount === 7000 && pl.teams[0].first && pl.teams[1].stock.n === 1, pl.teams);
t('A13 줄 끝 = 쓴 마지막 줄(탭 줄 수 늘리기 계산용)', pl.lastRows.items === 5 && pl.lastRows.sum === 2 && pl.lastRows.prog === 3, pl.lastRows);

// 다시 올리기: 답변 이어 붙이기 · 빠진 품목 지우기 · 다른 달·다른 팀 그대로
const itemRows = pl.itemWrites[0].values.map(function (r) { return r.slice(); });
itemRows[0][33] = '26년12월'; itemRows[0][34] = '마감 예정'; itemRows[0][32] = '박도윤'; // 5601123 답변(2단계에서 생길 값)
itemRows.push(['2026-10', '동부', '재고'].concat(row({ key: '5500001' }), ['', '', '', '', '', '', ''])); // 지난달 줄(그대로 있어야 함)
const progRows = pl.progWrites[0].values.slice();
c = sp.checkUpload({ ym: '2026-11', items: [ST('5601123', '가산정밀(주)', 4100), PRE('5602290', '마루베스틸(주)', 7000)], sums: [] });
pl = sp.planUpload(Object.assign({}, c, { itemRows: itemRows, sumRows: [['2026-11', '동부', '재고', '가산정밀(주)', 5000, 2000, 3000, 6000]], progRows: progRows, who: 'jhjoo@nkmro.com', stamp: NOWS }));
const w = {}; pl.itemWrites.forEach(function (b) { const m = /^A(\d+):AM(\d+)$/.exec(b.range); b.values.forEach(function (r, i) { w[Number(m[1]) + i] = r; }); });
t('A14 다시 올림(동부만 든 파일): 동부 11월 줄 자리 2·3행에 새 2줄, 남는 4행은 빈칸, 서부 줄(5행)·10월 줄(6행)은 안 건드림',
  w[2][3] === '5601123' && w[3][3] === '5602290' && w[4].every(function (x) { return x === ''; }) && !w[5] && !w[6] && w[2].length === 39, w);
t('A15 답변은 분류+아이템키로 이어 붙임(5601123: 26년12월·마감 예정), 새 금액(4,100)은 새 파일 값', w[2][33] === '26년12월' && w[2][34] === '마감 예정' && w[2][32] === '박도윤' && w[2][3 + sp.ORIG_COLS.indexOf('매입금액')] === 4100);
t('A16 동부: 다시 올림 · 이어 붙인 답변 1 · 빠진 품목 1(5590871) · 진행 탭 다음 줄(4행)에 다시 올림, 요약 2행은 빈칸으로',
  pl.teams.length === 1 && !pl.teams[0].first && pl.teams[0].kept === 1 && pl.teams[0].removed === 1 && pl.progWrites[0].range === 'A4:E4' && pl.progWrites[0].values[0][2] === '다시 올림'
  && pl.sumWrites.length === 1 && pl.sumWrites[0].range === 'A2:H2' && pl.sumWrites[0].values[0].every(function (x) { return x === ''; }), pl);
t('A17 쓴 칸 세기(빈칸 제외)', sp.cellsOf([{ values: [[1, '', 'a'], ['', '']] }]) === 2);

// 보기
const vItems = [['2026-11', '동부', '재고'].concat(row({ key: 'K1', buyer: '가산정밀(주)', buy: 3000 }), ['박', '26년12월', '마감 예정', '', '', '', 's']),
  ['2026-11', '동부', '재고'].concat(row({ key: 'K2', buyer: '가산정밀(주)', buy: 1000 }), ['', '', '', '', '', '', '']),
  ['2026-11', '동부', '재고'].concat(row({ key: 'K3', buyer: '나래스틸계열', buy: 500 }), ['', '27년01월', '반품', '', '', '', '']),
  ['2026-11', '동부', '선매출'].concat(row({ key: 'K4', buyer: '나래스틸계열', sell: 800, sheet: '당월매출', gubun: '매입없는매출' }), ['', '', '', '', '', '', '']),
  ['2026-11', '서부', '재고'].concat(row({ key: 'K5', dept: '서부지역' }), ['', '', '', '', '', '', '']),
  ['2026-10', '동부', '재고'].concat(row({ key: 'K6' }), ['', '', '', '', '', '', ''])];
const vSums = [['2026-11', '동부', '재고', '가산정밀(주)', 9000, 6000, 1000, 4000], ['2026-11', '동부', '재고', '다온시스텍(주)', 100, 100, 0, 0], ['2026-11', '동부', '선매출', '나래스틸계열', 0, 0, 800, 800]];
const V = sp.buildView({ ym: '2026-11', team: '동부', itemRows: vItems, sumRows: vSums });
const R = V.reports['재고'];
t('A18 보기: 그 팀·그 달 품목만(동부 11월 4건), 답변 칸 이름으로', V.items.length === 4 && V.items[0].ans['처리 예정월'] === '26년12월' && V.items[0].v[0] === 'K1', V.items.length);
t('A19 재고 보고서: 줄 = 요약 탭 구매사(가산·다온 — 전월 재고를 모두 정산해 당월 0이어도 보임) + 품목에만 있는 구매사(나래) · 가산 당월재고 = 요약 값 4,000',
  R.rows.map(function (x) { return x.buyer; }).join() === '가산정밀(주),다온시스텍(주),나래스틸계열' && R.rows[0].cur === 4000 && R.rows[0].prev === 9000 && R.rows[1].cur === 0 && R.rows[2].prev === null && R.rows[2].cur === 500, R.rows);
t('A19b 요약에도 0원·품목도 없는 구매사는 빠짐', sp.buildView({ ym: '2026-11', team: '동부', itemRows: [], sumRows: [['2026-11', '동부', '재고', '빈회사', 0, 0, 0, 0]] }).reports['재고'].rows.length === 0);
t('A20 처리 예정월 칸: 답변 달별 금액(26년12월 3,000 · 27년01월 500), 빈칸 = 미입력 1,000(1건), 달 순서', R.months.join() === '26년12월,27년01월' && R.rows[0].byMonth['26년12월'] === 3000 && R.rows[0].blank === 1000 && R.rows[0].blankN === 1 && R.rows[2].byMonth['27년01월'] === 500, R);
t('A21 합계·한눈에: 재고 3건 당월 4,500(요약 4,000 + 나래 품목 500) · 전월 9,100 / 선매출 1건 800 · 처리 예정월 빈칸 2건',
  R.total.cur === 4500 && R.total.prev === 9100 && V.summary.stock.n === 3 && V.summary.stock.cur === 4500 && V.summary.pre.n === 1 && V.summary.pre.cur === 800 && V.summary.blankN === 2, V.summary);
t('A22 요약 탭이 없으면 전월 = null(화면에 —), 당월 = 품목 합', (function () { const v = sp.buildView({ ym: '2026-11', team: '동부', itemRows: vItems, sumRows: [] }); return v.summary.stock.prev === null && v.summary.stock.cur === 4500; })());
t('A23 올린 달 목록·팀 카드', sp.monthsOf([['2026-10', '동부', '올림'], ['2026-11', '서부', '올림'], ['2026-11', '동부', '다시 올림'], ['2026-12', '동부', '메일']]).join() === '2026-10,2026-11'
  && (function () { const cs = sp.teamCards(vItems, [['2026-11', '동부', '올림', 'a@x', '2026-12-02 09:10']], '2026-11'); return cs.length === 4 && cs[0].uploaded && cs[0].stock === 3 && cs[0].pre === 1 && cs[0].at === '2026-12-02 09:10' && !cs[1].uploaded && cs[1].stock === 1; })());
t('A24 처리 예정월 순서: 26년12월 < 27년01월 < 27년3월, 못 읽는 글자는 뒤', ['기타', '27년3월', '26년12월', '27년01월'].sort(sp.monthCmp).join() === '26년12월,27년01월,27년3월,기타');

// ── B: index.js 경로 — 가짜 시트(메모리)
const ADMIN = 'jhjoo@nkmro.com';
let me = null;
const U = function (email, name, role, team, status, m) { const r = [email, name, role, team, status || '활성', '', '', '', '', '', '', '', m === undefined ? '' : m]; return r; };
const SHEET = {
  users: [U(ADMIN, '주재홍', '팀장', '동부'), U('lead.w@nkmro.com', '김서준', '팀장', '서부', '활성', true), U('lead.c@nkmro.com', '정병민', '팀장', '중부'), U('mgr@nkmro.com', '박도윤', '담당', '동부'),
    U('acct@nkmro.com', '회계', '일반', '본사', '활성', 'TRUE'), U('old@nkmro.com', '퇴사', '팀장', '서부', '비활성', true), U('ex@nkmro.com', '임원', '임원', '본사')],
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

const FILE_ITEMS = [ST('5601123', '가산정밀(주)', 4000), ST('5590871', '나래스틸계열', 2000), PRE('5602290', '마루베스틸(주)', 7000), ST('7000001', '서해산업(주)', 900, '서부지역'), PRE('8000001', '동해산업(주)', 300, '영업지원')];
const FILE_SUMS = [{ team: '동부', kind: '재고', buyer: '가산정밀(주)', prev: 5000, settle: 2000, add: 1000, cur: 4000 }];
(async function () {
  let r = await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock' });
  t('B1 담당 view=stock → ok · 내 품목 화면(2026-12-07 2단계: 4팀 활성 회원 모두) · 4팀 밖 사람(임원 말고, 올리기 권한 없음) → FORBIDDEN', r.ok && r.leadView === false && r.team === '동부' && r.cards.length === 0, r);
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B2 관리자, 탭이 아직 없음 → ok · 올린 달 없음 · 탭 4개 없음 표시(2026-12-07 답변자지정 탭 추가) · 올리기 가능 · 팀 4개 고르기', r.ok && r.ym === null && r.months.length === 0 && r.missingTabs.length === 4 && r.canUpload && r.team === '동부' && r.teams.join() === '동부,서부,중부,영업지원' && r.data === null, r);
  r = await up('mgr@nkmro.com', { mode: 'preview', ym: '2026-11', items: FILE_ITEMS, sums: FILE_SUMS });
  t('B3 담당 올리기 → FORBIDDEN, 비활성 퇴사자(M=TRUE) → FORBIDDEN', r.error === 'FORBIDDEN' && (await up('old@nkmro.com', { mode: 'preview', ym: '2026-11', items: FILE_ITEMS })).error === 'FORBIDDEN');
  r = await up('lead.w@nkmro.com', { mode: 'preview', ym: '2026-11', items: FILE_ITEMS, sums: FILE_SUMS });
  t('B4 서부 팀장(M=TRUE) 미리보기: 쓰기 없음 · 팀 3개(동부·서부·영업지원) 건수·금액 · 탭 없음 알림', r.ok && r.preview && writes.length === 0 && batchReqs.length === 0 && r.teams.map(function (x) { return x.team + x.stock.n + '/' + x.pre.n; }).join() === '동부2/1,서부1/0,영업지원0/1' && r.missingTabs.length === 4, r);
  r = await up('lead.w@nkmro.com', { mode: 'save', ym: '2026-11', items: FILE_ITEMS, sums: FILE_SUMS });
  t('B5 저장: 탭 4개(2026-12-07 답변자지정 탭 포함)를 요청 1번으로 만듦(머리글 줄 고정·칸 수 = 머리글 수·줄 1,000), 머리글 + 품목 5줄 + 요약 1줄 + 진행 3줄을 쓰기 1번',
    r.ok && r.createdTabs.length === 4 && batchReqs.length === 4 && batchReqs.every(function (q) { return q.addSheet && q.addSheet.properties.gridProperties.frozenRowCount === 1 && q.addSheet.properties.gridProperties.rowCount === 1000; })
    && batchReqs[0].addSheet.properties.gridProperties.columnCount === 39 && SHEET.files.F26['재고선매출'].length === 6 && SHEET.files.F26['재고선매출'][0][38] === '저장 시각'
    && SHEET.files.F26['재고선매출-답변자지정'].length === 1 && SHEET.files.F26['재고선매출-답변자지정'][0].join() === '팀,구매사담당,답변자,지정자,시각' && SHEET.files.F26['재고선매출-진행'].length === 4 && SHEET.files.F26['재고선매출-진행'][1].join('|') === '2026-11|동부|올림|lead.w@nkmro.com|2026-12-02 09:10', { r: r, n: batchReqs.length });
  t('B6 저장 파일 = 연월의 해(2026 파일), 2027 파일은 그대로', !SHEET.files.F27['재고선매출'] && writes.every(function (x) { return x.file === 'F26'; }));
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B7 관리자 보기: 11월 · 동부 · 팀 카드 4개(중부 안 올림) · 보고서·품목 · 마지막 올림 = 김서준', r.ok && r.ym === '2026-11' && r.months.join() === '2026-11' && r.cards.map(function (x) { return x.team + (x.uploaded ? 'Y' : 'N'); }).join() === '동부Y,서부Y,중부N,영업지원Y'
    && r.data.items.length === 3 && r.data.reports['재고'].rows.length === 2 && r.lastUpload.name === '김서준' && r.missingTabs.length === 0, r);
  r = await call('getWeeklySalesTest', 'lead.c@nkmro.com', { view: 'stock', team: '동부' });
  t('B8 중부 팀장이 동부 → FORBIDDEN_TEAM, 자기 팀(중부)은 ok(품목 0건)', r.error === 'FORBIDDEN_TEAM' && (await call('getWeeklySalesTest', 'lead.c@nkmro.com', { view: 'stock' })).data.items.length === 0);
  r = await call('getWeeklySalesTest', 'acct@nkmro.com', { view: 'stock' });
  const exSame = async function (email, team) { // 임원이 보는 것과 보기 자료가 한 글자도 안 다른지
    const pick = function (x) { return JSON.stringify([x.ok, x.team, x.teams, x.ym, x.months, x.cards, x.data, x.status, x.overdue, x.final, x.lastUpload, x.leadView, x.viewOnly, x.allView, x.canFinal, x.canMode, x.assign]); };
    return pick(await call('getWeeklySalesTest', email, { view: 'stock', team: team })) === pick(await call('getWeeklySalesTest', 'ex@nkmro.com', { view: 'stock', team: team }));
  };
  t('B9 올리기 권한만 있는 4팀 밖 사람(본사·일반) = 임원과 같은 보기: 팀 4개 · 처음엔 동부 · 모든 팀 자료가 같음 · 올리기 가능(2026-12-31 재홍님)', r.ok && r.team === '동부' && r.teams.join() === '동부,서부,중부,영업지원' && r.data.items.length === 3 && r.canUpload === true && r.allView === true
    && await exSame('acct@nkmro.com', '동부') && await exSame('acct@nkmro.com', '서부') && await exSame('acct@nkmro.com', '중부') && await exSame('acct@nkmro.com', '영업지원'), r);
  r = await call('getWeeklySalesTest', 'lead.w@nkmro.com', { view: 'stock' });
  t('B9-1 올리기 권한 있는 서부 팀장: 처음엔 자기 팀 · 팀 4개 · 자기 팀은 최종 확정·답변 방식 그대로', r.team === '서부' && r.teams.length === 4 && r.canFinal && r.canMode && !!r.assign, r);
  r = await call('getWeeklySalesTest', 'lead.w@nkmro.com', { view: 'stock', team: '동부' });
  t('B9-2 같은 팀장이 동부를 보면 보기만(최종 확정·답변 방식·넘기기 없음), 임원과 같은 자료', r.ok && !r.canFinal && !r.canMode && r.assign === null && await exSame('lead.w@nkmro.com', '동부'), r);
  const sw = async function (b) { return (await call('saveWeeklySalesTest', 'lead.w@nkmro.com', Object.assign({ idempotencyKey: 'k' + (++kseq), team: '동부', ym: '2026-11' }, b))).error; };
  writes = []; t('B9-3 다른 팀 쓰기는 서버가 그대로 막음(최종 확정·답변 방식·넘기기·답변·입력 완료)', (await Promise.all([sw({ action: 'stockFinal', done: true }), sw({ action: 'stockMode', mode: '고객사담당' }), sw({ action: 'stockAssign', buyer: 'x', to: 'y' }), sw({ action: 'stockAnswer', items: [] }), sw({ action: 'stockDone' })])).every(function (e) { return e === 'FORBIDDEN_TEAM'; }) && !writes.length);
  t('B9-4 체크 없는 담당·팀장은 지금 그대로(자기 팀만)', (await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock', team: '서부' })).error === 'FORBIDDEN_TEAM' && (await call('getWeeklySalesTest', 'mgr@nkmro.com', { view: 'stock' })).allView === false && (await call('getWeeklySalesTest', 'old@nkmro.com', { view: 'stock' })).error === 'FORBIDDEN');
  r = await call('getWeeklySalesTest', 'ex@nkmro.com', { view: 'stock', team: '서부' });
  t('B10 임원: 아무 팀이나 보기, 올리기는 없음', r.ok && r.team === '서부' && r.canUpload === false && r.data.items.length === 1);
  // 다시 올리기: 시트에서 5601123에 답변이 생겼다고 가정(2단계 입력 자리)
  const sh = SHEET.files.F26['재고선매출']; sh[1][33] = '26년12월'; sh[1][34] = '마감 예정';
  writes = []; batchReqs = [];
  r = await up(ADMIN, { mode: 'save', ym: '2026-11', items: [ST('5601123', '가산정밀(주)', 4000), PRE('5602290', '마루베스틸(주)', 7000)], sums: [] });
  t('B11 동부만 다시 올림: 탭 만들기 없음 · 동부 답변 1건 이어 붙임 · 빠진 1건 · 다시 올림 기록', r.ok && batchReqs.length === 0 && r.teams.length === 1 && r.teams[0].kept === 1 && r.teams[0].removed === 1 && !r.teams[0].first
    && SHEET.files.F26['재고선매출-진행'][4][2] === '다시 올림', r);
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B12 다시 읽으면: 동부 2건(답변 그대로) · 서부·영업지원 줄 그대로', r.data.items.length === 2 && r.data.items[0].ans['처리 예정월'] === '26년12월' && r.cards[1].stock === 1 && r.cards[3].pre === 1, r.data.items.length);
  // 줄 수가 모자라면 늘림
  SHEET.grid['F26/재고선매출-진행'] = { rowCount: 3, columnCount: 5 }; batchReqs = [];
  r = await up(ADMIN, { mode: 'save', ym: '2026-11', items: [ST('5601123', '가산정밀(주)', 4000)], sums: [] });
  t('B13 탭 줄 수(3)보다 길게 써야 하면 먼저 appendDimension(ROWS, 모자란 만큼 + 500)', r.ok && batchReqs.length === 1 && batchReqs[0].appendDimension.dimension === 'ROWS' && batchReqs[0].appendDimension.length === 503, batchReqs);
  // 머리줄이 다르면 쓰지 않음
  SHEET.files.F26['재고선매출-요약'][0][0] = '연 월'; writes = [];
  r = await up(ADMIN, { mode: 'save', ym: '2026-11', items: [ST('5601123')], sums: [] });
  t('B14 탭 머리줄이 바뀌어 있으면 STOCK_HEADER, 쓰기 없음 / 보기도 같은 오류', r.error === 'STOCK_HEADER' && r.tabs.join() === '재고선매출-요약' && writes.length === 0 && (await call('getWeeklySalesTest', ADMIN, { view: 'stock' })).error === 'STOCK_HEADER');
  SHEET.files.F26['재고선매출-요약'][0][0] = '연월';
  r = await up(ADMIN, { mode: 'save', ym: '2026-11', items: [{ k: '재고', v: row({ key: 'X', gubun: '정상' }) }] });
  t('B15 서버 규칙에 안 맞는 줄 → BAD_ROW(1번째), 모르는 mode → BAD_MODE', r.error === 'BAD_ROW' && r.field === '1' && (await up(ADMIN, { mode: 'x', ym: '2026-11', items: [ST('1')] })).error === 'BAD_MODE');
  r = await up(ADMIN, { mode: 'save', ym: '2028-01', items: [ST('1')] });
  t('B16 그해 실적관리 파일이 없는 해 → SALES_FILE_MISSING', r.error === 'SALES_FILE_MISSING' && r.year === 2028);
  // 사용자 현황: M열 읽기·쓰기
  r = await call('getUsersTest', ADMIN, {});
  t('B17 사용자 현황: stockUpload = M열(김서준 true · 정병민 false · 회계 "TRUE" → true)', r.ok && r.users.find(function (u) { return u.email === 'lead.w@nkmro.com'; }).stockUpload === true && r.users.find(function (u) { return u.email === 'lead.c@nkmro.com'; }).stockUpload === false && r.users.find(function (u) { return u.email === 'acct@nkmro.com'; }).stockUpload === true, r);
  writes = [];
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u1', row: 4, stockUpload: true });
  t('B18 관리자가 정병민(4행) 체크 → M4 = true(체크칸 값) 한 칸만', r.ok && writes.length === 1 && writes[0].range === '사용자팀마스터!M4' && writes[0].value === true && SHEET.users[2][12] === true, writes);
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u2', row: 4, stockUpload: 'yes' });
  t('B19 참/거짓이 아니면 INVALID_STOCK_UPLOAD · 팀장이 저장 → FORBIDDEN', r.error === 'INVALID_STOCK_UPLOAD' && (await call('updateUserTest', 'lead.w@nkmro.com', { idempotencyKey: 'u3', row: 4, stockUpload: false })).error === 'FORBIDDEN');
  r = await up('lead.c@nkmro.com', { mode: 'preview', ym: '2026-11', items: [ST('5601123')] });
  t('B20 체크한 뒤 정병민 미리보기 가능(시트 먼저 — M열을 요청마다 다시 읽음)', r.ok && r.preview);
  writes = [];
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u4', row: 4, name: '정병민' });
  t('B21 stockUpload를 안 보내면 M열은 안 씀(예전 저장과 같음)', r.ok && writes.every(function (x) { return x.range.indexOf('!M') < 0; }));

  // 확인 4: 체크 해제 → 서버 차단(요청마다 M열을 다시 읽음) · 팀장은 권한을 못 바꿈
  writes = [];
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u5', row: 3, stockUpload: false });
  t('B22 관리자가 김서준(3행) 체크 해제 → M3 = false 한 칸', r.ok && writes.length === 1 && writes[0].range === '사용자팀마스터!M3' && writes[0].value === false, writes);
  r = await up('lead.w@nkmro.com', { mode: 'preview', ym: '2026-11', items: [ST('5601123')] });
  t('B23 해제 직후 김서준 올리기 → FORBIDDEN(미리보기·저장 모두), 보기는 서부 팀장이라 ok · canUpload false',
    r.error === 'FORBIDDEN' && (await up('lead.w@nkmro.com', { mode: 'save', ym: '2026-11', items: [ST('5601123')] })).error === 'FORBIDDEN'
    && (function (v) { return v.ok && v.team === '서부' && v.canUpload === false; })(await call('getWeeklySalesTest', 'lead.w@nkmro.com', { view: 'stock' })));
  writes = [];
  r = await call('updateUserTest', 'lead.w@nkmro.com', { idempotencyKey: 'u6', row: 3, stockUpload: true });
  t('B24 팀장이 자기 권한을 켜려 해도 FORBIDDEN · 시트 쓰기 0칸', r.error === 'FORBIDDEN' && writes.length === 0 && SHEET.users[1][12] === false);
  r = await call('updateUserTest', 'lead.c@nkmro.com', { idempotencyKey: 'u7', row: 3, stockUpload: true });
  t('B25 다른 팀 팀장이 남의 권한을 켜려 해도 FORBIDDEN', r.error === 'FORBIDDEN' && writes.length === 0);
  // 확인 2: M1 머리글이 '재고선매출올리기'가 아닐 때
  SHEET.mHead = '비고'; writes = [];
  r = await call('getUsersTest', ADMIN, {});
  t('B26 M1이 다르면 사용자 현황: stockUpload를 안 보냄(체크칸 숨김) · stockUploadHeaderOk false', r.ok && r.stockUploadHeaderOk === false && r.users.every(function (u) { return u.stockUpload === undefined; }), r.users);
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u8', row: 4, name: '정병민2', stockUpload: true });
  t('B27 M1이 다르면 체크 저장 → USER_M_HEADER, 이름 칸도 포함해 아무것도 안 씀', r.error === 'USER_M_HEADER' && writes.length === 0, writes);
  r = await up('lead.c@nkmro.com', { mode: 'preview', ym: '2026-11', items: [ST('5601123')] });
  t('B28 M1이 다르면 M=TRUE인 정병민도 올리기 FORBIDDEN · 본사 회계(M=TRUE)는 보기도 FORBIDDEN', r.error === 'FORBIDDEN' && (await call('getWeeklySalesTest', 'acct@nkmro.com', { view: 'stock' })).error === 'FORBIDDEN');
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B29 관리자는 그대로 올리기 가능 · 화면에 M1 안내용 uploadHeaderOk false', r.ok && r.canUpload === true && r.uploadHeaderOk === false && (await up(ADMIN, { mode: 'preview', ym: '2026-11', items: [ST('5601123')] })).ok);
  r = await call('updateUserTest', ADMIN, { idempotencyKey: 'u9', row: 4, name: '정병민' });
  t('B30 M1이 달라도 체크칸을 안 보내는 저장(이름 등)은 예전처럼 됨', r.ok);
  SHEET.mHead = undefined;
  r = await call('getWeeklySalesTest', ADMIN, { view: 'stock' });
  t('B31 M1을 고치면 바로 돌아옴(uploadHeaderOk true)', r.ok && r.uploadHeaderOk === true);

  // ── F: feed.html 연결
  const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
  t('F1 메뉴: 확정 실적 아래 재고·선매출(관리자·임원·팀장), 화면 칸·전환', H.indexOf('id="nav-stock" data-view="stock"') > H.indexOf('id="nav-confirmed"') && H.indexOf('<div id="stock-view" style="display:none;"></div>') > 0
    && H.indexOf("if (view === 'stock') {") > 0 && H.indexOf("document.getElementById('nav-stock').style.display = 'flex';") > 0);
  t('F2 보기·올리기 요청 이름', H.indexOf("wkFetch_({ view: 'stock'") > 0 && H.indexOf("action: 'stockUpload', mode: 'preview'") > 0 && H.indexOf("action: 'stockUpload', mode: 'save'") > 0);
  t('F3 브라우저 고르기 규칙이 서버와 같음(시트구분 재고 + 매출없는매입 / 매입없는매출)', H.indexOf("sheet === '재고' && gubun === '매출없는매입'") > 0 && H.indexOf("gubun === '매입없는매출'") > 0);
  t('F4 원본 칸 이름 목록이 서버와 같음', H.indexOf("const SP_COLS_ = " + JSON.stringify(sp.ORIG_COLS).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']") + ';') > 0);
  t('F5 탭 3개(재고 보고서·선매출 보고서·품목 목록) · 넓게 보기 · 펼침 · 사용자 현황 체크칸', H.indexOf('재고 보고서') > 0 && H.indexOf('선매출 보고서') > 0 && H.indexOf('품목 목록') > 0 && H.indexOf("document.body.classList.toggle('sp-wide'") > 0
    && H.indexOf('function spExpand_(') > 0 && H.indexOf('id="stockup-${rk}"') > 0 && H.indexOf('stockUpload') > 0);
  t('F7 실제 회계 파일 꼴(2026-09 대조): 빈 칸 구멍 채움(Array.from) · 두 자리 달 칸 · 총 계·팀 계 줄 빼기 · 0원 칸막이 줄 빼기', H.indexOf('const hd = Array.from(S[h] || []') > 0 && H.indexOf("P.cols2[yy.slice(2) + w]") > 0
    && H.indexOf("/^총\\s*계$|\\s계$|^계$|합계|소계/.test(buyer)") > 0 && H.indexOf("return x !== '' && Number(x) !== 0;") > 0);
  t('F8 화면 이름: [재고/선매출 올리기](전사 파일 올리기 글자 없음)', H.indexOf('📤 재고/선매출 올리기') > 0 && H.indexOf('전사 파일') < 0);
  t('F6 M1 안내: 재고·선매출(관리자) · 사용자 현황(관리자) · 체크칸은 stockUpload가 올 때만', H.indexOf("r.isAdmin && r.uploadHeaderOk === false") > 0 && H.indexOf("usersState.stockHeaderOk === false && session.email === ADMIN_EMAIL") > 0 && H.indexOf("${u.stockUpload === undefined ? '' :") > 0);
  Date.now = realNow;
  console.log('stock_presales_tests: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
