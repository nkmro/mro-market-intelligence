// cloud-run/mro-functions/lib/stockPresales.js
// 실적 관리 › 재고·선매출 (2026-12-05 재홍님 · 설계서 STOCK_PRESALES_DESIGN_v1.md v1.1, 1단계). 순수 함수 — 시트 접근 없음.
// - 올리는 파일: 본사 회계 파일 실적자료_회계_YYYYMM.xlsx. 브라우저가 파일을 읽어 4팀 재고·선매출 줄(원본 29칸)과
//   팀별 요약(재고·선매출 시트의 전월 재고·전월 정산·당월 신규·당월 잔액)만 보냄. 원본 파일은 저장하지 않음.
// - 고르는 규칙(설계서 1절, 서버가 다시 확인): 재고 = 실적부서가 팀 · 시트구분 '재고' · 구분 '매출없는매입' / 선매출 = 실적부서가 팀 · 구분 '매입없는매출'
// - 금액: 재고 = 매입금액(V), 선매출 = 매출금액(X). 보고서 묶음 = 구매사-통합(H)
// - 저장: 그해 실적관리 파일(연월의 해)에 탭 3개 — 재고선매출(품목 한 줄) · 재고선매출-요약(구매사-통합 한 줄) · 재고선매출-진행(기록 한 줄).
//   탭이 없으면 서버가 처음 올릴 때 머리글과 함께 만듦(index.js — spreadsheets.batchUpdate addSheet)
// - 다시 올리기(설계서 2절): 같은 연월·같은 팀 줄을 새 파일 줄로 바꿈. 답변 칸(답변자~저장 시각)은 분류+아이템키로 이어 붙임. 새 파일에 없는 품목은 지움
// - 1단계 = 올리기·보기(읽기)만. 답변할 사람 배정·답변 입력은 2단계, 메일·최종 확정은 3단계, 지난 약속은 4단계

const TAB_ITEMS = '재고선매출';
const TAB_SUM = '재고선매출-요약';
const TAB_PROG = '재고선매출-진행';
const TABS = [TAB_ITEMS, TAB_SUM, TAB_PROG];

// 원본 실적 시트 A~AC 29칸(2026-12-05 시안 기준 칸 이름 — 1단계 실제 파일 확인 때 다시 맞춰 봄)
const ORIG_COLS = ['아이템키', '실적부서', '시트구분', '구분', '고객사', '매출월', '매입월', '구매사-통합', '구매사담당', '품목담당', 'PO_NO', 'mp자재코드',
  '구매사발주번호', '주문품명', '규격', '공급사', '매입단위', '매입수량', '매출단위', '매출수량', '매입단가', '매입금액', '매출단가', '매출금액', '소분류', '담당자',
  '이익금', '이익율', '재고소진 아이템키'];
const NUM_COLS = ['매입수량', '매출수량', '매입단가', '매입금액', '매출단가', '매출금액', '이익금'];
const ANS_COLS = ['답변자', '처리 예정월', '처리 방법', '미처리 원인', '지난 약속 예정월', '밀린 횟수', '저장 시각'];
const HEADERS = {};
HEADERS[TAB_ITEMS] = ['연월', '팀', '분류'].concat(ORIG_COLS, ANS_COLS); // 39칸 A:AM ('분류' = 재고/선매출 — 원본 '구분' 칸과 이름이 겹치지 않게)
HEADERS[TAB_SUM] = ['연월', '팀', '분류', '구매사-통합', '전월재고', '전월정산', '당월신규', '당월재고']; // 8칸 A:H
HEADERS[TAB_PROG] = ['연월', '팀', '단계', '사람', '시각']; // 5칸 A:E
const LAST_COL = {}; LAST_COL[TAB_ITEMS] = 'AM'; LAST_COL[TAB_SUM] = 'H'; LAST_COL[TAB_PROG] = 'E';
const N_PRE = 3; // 연월·팀·분류
const IX = {}; ORIG_COLS.forEach(function (c, i) { IX[c] = i; }); // 원본 칸 → 0부터 셈(원본 안)
const A_IX = {}; ANS_COLS.forEach(function (c, i) { A_IX[c] = N_PRE + ORIG_COLS.length + i; }); // 답변 칸 → 시트 줄 안 위치

const TEAMS = ['동부', '서부', '중부', '영업지원'];
const KIND_STOCK = '재고', KIND_PRE = '선매출', KINDS = [KIND_STOCK, KIND_PRE];
const ST_UPLOAD = '올림', ST_REUPLOAD = '다시 올림';
const ITEMS_MAX = 5000, SUMS_MAX = 3000, CELL_MAX = 300;

function cell(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function lcs(v) { return cell(v).toLowerCase(); }
// 실적부서 '동부지역'·'서부지역팀'·'영업지원' → 앱 팀 '동부'·'서부'·'영업지원' (확정 실적 cfTeam과 같은 결과)
function normTeam(v) { return cell(v).replace(/(지역팀|팀)$/, '').replace(/지역$/, ''); }
function num(v) { const s = cell(v).replace(/,/g, ''); if (s === '') return 0; const n = Number(s); return isFinite(n) ? n : 0; }
function isYm(s) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(cell(s)); }
function ymParts(ym) { return { year: Number(String(ym).slice(0, 4)), month: Number(String(ym).slice(5, 7)) }; }
function ymOf(year, month) { return year + '-' + String(month).padStart(2, '0'); }
function prevYm(ym) { const p = ymParts(ym); return p.month === 1 ? ymOf(p.year - 1, 12) : ymOf(p.year, p.month - 1); }
function yymm(ym) { return String(ym).slice(2, 4) + String(ym).slice(5, 7); } // '2026-11' → '2611' (원본 칸 이름 '2611월 재고'와 같은 꼴)
function indexRows(values) { return (values || []).map(function (r, i) { return { row: i + 2, v: r || [] }; }); }
function nextFreeRow(indexed) { let last = 1; indexed.forEach(function (x) { if (x.v.some(function (c) { return cell(c) !== ''; })) last = x.row; }); return last + 1; }

// 탭 머리줄 확인(시트 우선 — 줄이 다르면 쓰지 않음, 확정 실적 checkHeaders와 같은 판단)
function checkHeaders(tab, row) {
  const want = HEADERS[tab], got = (row || []).map(cell);
  while (got.length && got[got.length - 1] === '') got.pop();
  return { tab: tab, ok: got.length === want.length && want.every(function (h, i) { return got[i] === h; }), header: got };
}

// 원본 한 줄(29칸) → '재고' | '선매출' | '' (설계서 1절 규칙)
function classify(v) {
  const team = normTeam(v[IX['실적부서']]);
  if (TEAMS.indexOf(team) < 0) return '';
  const gubun = cell(v[IX['구분']]);
  if (cell(v[IX['시트구분']]) === '재고' && gubun === '매출없는매입') return KIND_STOCK;
  if (gubun === '매입없는매출') return KIND_PRE;
  return '';
}
function amountOf(kind, v) { return num(v[IX[kind === KIND_STOCK ? '매입금액' : '매출금액']]); }

// 올리기 요청 검사 → { ok, ym, items:[{ team, kind, key, v }], sums:[{ team, kind, buyer, prev, settle, add, cur }], teams } 또는 { ok:false, error }
// p = { ym, items:[{ k, v:[29] }], sums:[{ team, kind, buyer, prev, settle, add, cur }] }
function checkUpload(p) {
  if (!isYm(p && p.ym)) return { ok: false, error: 'BAD_MONTH' };
  const items = Array.isArray(p.items) ? p.items : null, sums = Array.isArray(p.sums) ? p.sums : [];
  if (!items || !items.length) return { ok: false, error: 'NO_ROWS' };
  if (items.length > ITEMS_MAX) return { ok: false, error: 'TOO_MANY', field: String(items.length) };
  if (sums.length > SUMS_MAX) return { ok: false, error: 'TOO_MANY', field: String(sums.length) };
  const out = [], teams = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {}, v = Array.isArray(it.v) ? it.v : null;
    if (!v || v.length !== ORIG_COLS.length) return { ok: false, error: 'BAD_ROW', field: String(i + 1) };
    const clean = v.map(function (c, j) { return NUM_COLS.indexOf(ORIG_COLS[j]) >= 0 ? num(c) : cell(c).slice(0, CELL_MAX); });
    const kind = classify(clean);
    if (!kind || kind !== cell(it.k)) return { ok: false, error: 'BAD_ROW', field: String(i + 1) }; // 브라우저가 고른 것과 서버 규칙이 다르면 쓰지 않음
    const key = cell(clean[IX['아이템키']]);
    if (!key) return { ok: false, error: 'NO_KEY', field: String(i + 1) };
    const team = normTeam(clean[IX['실적부서']]);
    teams[team] = true;
    out.push({ team: team, kind: kind, key: key, v: clean });
  }
  const sOut = [];
  for (let i = 0; i < sums.length; i++) {
    const s = sums[i] || {}, team = normTeam(s.team), kind = cell(s.kind), buyer = cell(s.buyer).slice(0, CELL_MAX);
    if (TEAMS.indexOf(team) < 0 || KINDS.indexOf(kind) < 0 || !buyer) return { ok: false, error: 'BAD_SUM', field: String(i + 1) };
    teams[team] = true;
    sOut.push({ team: team, kind: kind, buyer: buyer, prev: num(s.prev), settle: num(s.settle), add: num(s.add), cur: num(s.cur) });
  }
  return { ok: true, ym: cell(p.ym), items: out, sums: sOut, teams: TEAMS.filter(function (t) { return teams[t]; }) };
}

// 연속된 줄 번호끼리 묶어 쓰기 범위로(쓰기 요청 수를 줄임). rows = { 줄번호: 값배열 } → [{ range:'A5:AM9', values:[...] }]
function blocks(rows, lastCol, width) {
  const nums = Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }), out = [];
  let i = 0;
  while (i < nums.length) {
    let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    const vals = []; for (let k = i; k <= j; k++) { const r = rows[nums[k]].slice(0, width); while (r.length < width) r.push(''); vals.push(r); }
    out.push({ range: 'A' + nums[i] + ':' + lastCol + nums[j], values: vals });
    i = j + 1;
  }
  return out;
}
// 같은 (연월·팀∈바꾸는 팀) 줄 자리를 새 줄로 다시 쓰고, 남는 새 줄은 맨 아래에 붙이고, 남는 옛 자리는 빈칸으로 비움
function replaceRows(existing, isOld, newRows, width) {
  const ix = indexRows(existing), oldPos = ix.filter(function (x) { return isOld(x.v); }).map(function (x) { return x.row; });
  let next = nextFreeRow(ix);
  const rows = {};
  newRows.forEach(function (r, i) { if (i < oldPos.length) rows[oldPos[i]] = r; else rows[next++] = r; });
  for (let i = newRows.length; i < oldPos.length; i++) { const blank = []; for (let k = 0; k < width; k++) blank.push(''); rows[oldPos[i]] = blank; }
  const lastRow = Math.max(next - 1, oldPos.length ? oldPos[oldPos.length - 1] : 1);
  return { rows: rows, lastRow: lastRow };
}

// 올리기 계획. p = { ym, items, sums, teams(checkUpload 결과), itemRows(재고선매출 A2:AM), sumRows(요약 A2:H), progRows(진행 A2:E), who, nowMs, stamp }
// → { ok, ym, teams:[{ team, first, stock:{ n, amount }, pre:{ n, amount }, kept, removed, sums }], itemWrites, sumWrites, progWrites, lastRows }
function planUpload(p) {
  const ym = p.ym, upTeams = p.teams || [];
  const inUp = function (r) { return cell(r[0]) === ym && upTeams.indexOf(normTeam(r[1])) >= 0; };
  // 옛 답변 이어 붙이기(같은 연월·팀·분류·아이템키) — 답변 칸이 하나라도 있는 줄만
  const oldAns = {}, oldKeys = {};
  (p.itemRows || []).forEach(function (r) {
    if (!r || !inUp(r)) return;
    const k = normTeam(r[1]) + '|' + cell(r[2]) + '|' + cell(r[N_PRE + IX['아이템키']]);
    oldKeys[k] = true;
    const ans = ANS_COLS.map(function (c) { return r[A_IX[c]] === undefined ? '' : r[A_IX[c]]; });
    if (ans.some(function (a) { return cell(a) !== ''; }) && !oldAns[k]) oldAns[k] = ans;
  });
  const per = {}; upTeams.forEach(function (t) { per[t] = { team: t, first: true, stock: { n: 0, amount: 0 }, pre: { n: 0, amount: 0 }, kept: 0, removed: 0, sums: 0 }; });
  (p.progRows || []).forEach(function (r) { if (r && cell(r[0]) === ym && per[normTeam(r[1])] && [ST_UPLOAD, ST_REUPLOAD].indexOf(cell(r[2])) >= 0) per[normTeam(r[1])].first = false; });
  // 팀 순서(동부·서부·중부·영업지원) → 분류(재고 먼저) → 파일 순서로 줄을 씀
  const sorted = p.items.slice().sort(function (a, b) { return TEAMS.indexOf(a.team) - TEAMS.indexOf(b.team) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind); });
  const newKeys = {};
  const newItemRows = sorted.map(function (it) {
    const k = it.team + '|' + it.kind + '|' + it.key, pt = per[it.team], bag = it.kind === KIND_STOCK ? pt.stock : pt.pre;
    bag.n++; bag.amount += amountOf(it.kind, it.v);
    newKeys[k] = true;
    const ans = oldAns[k];
    if (ans) pt.kept++;
    return [ym, it.team, it.kind].concat(it.v, ans || ANS_COLS.map(function () { return ''; }));
  });
  Object.keys(oldKeys).forEach(function (k) { if (!newKeys[k]) per[k.split('|')[0]].removed++; });
  const newSumRows = p.sums.slice().sort(function (a, b) { return TEAMS.indexOf(a.team) - TEAMS.indexOf(b.team) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind); })
    .map(function (s) { per[s.team].sums++; return [ym, s.team, s.kind, s.buyer, s.prev, s.settle, s.add, s.cur]; });
  const wItems = HEADERS[TAB_ITEMS].length, wSum = HEADERS[TAB_SUM].length;
  const ri = replaceRows(p.itemRows, inUp, newItemRows, wItems);
  const rs = replaceRows(p.sumRows, inUp, newSumRows, wSum);
  let pNext = nextFreeRow(indexRows(p.progRows));
  const progRows = {};
  upTeams.forEach(function (t) { progRows[pNext++] = [ym, t, per[t].first ? ST_UPLOAD : ST_REUPLOAD, lcs(p.who), p.stamp]; });
  return {
    ok: true, ym: ym,
    teams: upTeams.map(function (t) { const x = per[t]; x.stock.amount = Math.round(x.stock.amount); x.pre.amount = Math.round(x.pre.amount); return x; }),
    itemWrites: blocks(ri.rows, LAST_COL[TAB_ITEMS], wItems), sumWrites: blocks(rs.rows, LAST_COL[TAB_SUM], wSum), progWrites: blocks(progRows, LAST_COL[TAB_PROG], HEADERS[TAB_PROG].length),
    lastRows: { items: ri.lastRow, sum: rs.lastRow, prog: pNext - 1 }
  };
}
function cellsOf(writes) { return (writes || []).reduce(function (a, w) { return a + w.values.reduce(function (b, r) { return b + r.filter(function (v) { return cell(v) !== ''; }).length; }, 0); }, 0); }

// 올린 연월 목록(진행 탭 '올림'·'다시 올림' 기록이 있는 달, 오름차순). teams가 있으면 그 팀 기록만
function monthsOf(progRows, teams) {
  const seen = {};
  (progRows || []).forEach(function (r) {
    if (!r || [ST_UPLOAD, ST_REUPLOAD].indexOf(cell(r[2])) < 0 || !isYm(r[0])) return;
    if (teams && teams.indexOf(normTeam(r[1])) < 0) return;
    seen[cell(r[0])] = true;
  });
  return Object.keys(seen).sort();
}
// 그 달 팀별 진행 카드: 마지막 올림 시각·품목 수
function teamCards(itemRows, progRows, ym) {
  return TEAMS.map(function (t) {
    let last = null;
    (progRows || []).forEach(function (r) { if (r && cell(r[0]) === ym && normTeam(r[1]) === t && [ST_UPLOAD, ST_REUPLOAD].indexOf(cell(r[2])) >= 0) last = { at: cell(r[4]), by: lcs(r[3]), stage: cell(r[2]) }; });
    let stock = 0, pre = 0;
    (itemRows || []).forEach(function (r) { if (r && cell(r[0]) === ym && normTeam(r[1]) === t) { if (cell(r[2]) === KIND_STOCK) stock++; else if (cell(r[2]) === KIND_PRE) pre++; } });
    return { team: t, uploaded: !!last, at: last ? last.at : null, stage: last ? last.stage : null, stock: stock, pre: pre };
  });
}

// 한 팀·한 달 화면 자료. p = { ym, team, itemRows, sumRows }
// → { items:[{ kind, v, ans }], reports:{ 재고:{ rows, months, total }, 선매출:{...} }, summary }
// - 보고서 줄 = 구매사-통합. 전월재고·전월정산·당월신규·당월재고는 요약 탭(원본 재고·선매출 시트), 없으면 당월재고 = 품목 금액 합
// - 처리 예정월 칸 = 답변의 처리 예정월별 품목 금액 합(1단계에는 답변이 없어 모두 '미입력')
function buildView(p) {
  const ym = p.ym, team = p.team;
  const items = [];
  (p.itemRows || []).forEach(function (r) {
    if (!r || cell(r[0]) !== ym || normTeam(r[1]) !== team || KINDS.indexOf(cell(r[2])) < 0) return;
    const v = ORIG_COLS.map(function (c, j) { const x = r[N_PRE + j]; return x === undefined || x === null ? '' : x; });
    const ans = {}; ANS_COLS.forEach(function (c) { const x = r[A_IX[c]]; ans[c] = x === undefined || x === null ? '' : x; });
    items.push({ kind: cell(r[2]), v: v, ans: ans });
  });
  const reports = {};
  KINDS.forEach(function (kind) {
    const byBuyer = {}, order = [];
    const get = function (b) { if (!byBuyer[b]) { byBuyer[b] = { buyer: b, prev: null, settle: null, add: null, cur: null, itemSum: 0, n: 0, byMonth: {}, blank: 0, blankN: 0 }; order.push(b); } return byBuyer[b]; };
    (p.sumRows || []).forEach(function (r) {
      if (!r || cell(r[0]) !== ym || normTeam(r[1]) !== team || cell(r[2]) !== kind || !cell(r[3])) return;
      const x = get(cell(r[3])); x.prev = num(r[4]); x.settle = num(r[5]); x.add = num(r[6]); x.cur = num(r[7]);
    });
    const months = {};
    items.forEach(function (it) {
      if (it.kind !== kind) return;
      const x = get(cell(it.v[IX['구매사-통합']]) || '(구매사 없음)'), amt = amountOf(kind, it.v), m = cell(it.ans['처리 예정월']);
      x.itemSum += amt; x.n++;
      if (m) { x.byMonth[m] = (x.byMonth[m] || 0) + amt; months[m] = true; } else { x.blank += amt; x.blankN++; }
    });
    const rows = order.map(function (b) { const x = byBuyer[b]; if (x.cur === null) x.cur = x.itemSum; return x; })
      .filter(function (x) { return x.n > 0 || x.cur || x.prev || x.add || x.settle; });
    const total = { prev: 0, settle: 0, add: 0, cur: 0, itemSum: 0, n: 0, byMonth: {}, blank: 0, blankN: 0, hasSum: rows.some(function (x) { return x.prev !== null; }) };
    rows.forEach(function (x) {
      total.prev += x.prev || 0; total.settle += x.settle || 0; total.add += x.add || 0; total.cur += x.cur || 0; total.itemSum += x.itemSum; total.n += x.n; total.blank += x.blank; total.blankN += x.blankN;
      Object.keys(x.byMonth).forEach(function (m) { total.byMonth[m] = (total.byMonth[m] || 0) + x.byMonth[m]; });
    });
    reports[kind] = { rows: rows, months: Object.keys(months).sort(monthCmp), total: total };
  });
  const s = reports[KIND_STOCK].total, pr = reports[KIND_PRE].total;
  return {
    ym: ym, team: team, items: items, reports: reports, cols: ORIG_COLS,
    summary: { stock: { n: s.n, cur: s.cur, prev: s.hasSum ? s.prev : null }, pre: { n: pr.n, cur: pr.cur, prev: pr.hasSum ? pr.prev : null }, blankN: s.blankN + pr.blankN }
  };
}
// 처리 예정월 '26년12월' 순서(2단계에서 형식을 맞춤 — 지금은 글자 그대로, 숫자를 뽑아 비교)
function monthCmp(a, b) {
  const f = function (s) { const m = /(\d{2})년\s*(\d{1,2})월/.exec(s); return m ? Number(m[1]) * 100 + Number(m[2]) : 99999; };
  return f(a) - f(b) || (a < b ? -1 : a > b ? 1 : 0);
}

// 사용자팀마스터 M열 '재고선매출올리기'(TRUE/FALSE) — 2026-12-05 0단계에서 재홍님이 머리글을 넣음. 빈칸 = FALSE
const UPLOAD_COL = 12; // M열(0부터 셈)
const UPLOAD_HEADER = '재고선매출올리기'; // M1 머리글 — 다르면 M열을 권한으로 읽지도 쓰지도 않음(다른 용도 칸을 잘못 읽거나 덮어쓰지 않게)
function canUploadOf(row) { return !!row && cell(row[UPLOAD_COL]).toUpperCase() === 'TRUE'; }
function uploadHeaderOk(vr) { return cell(vr && vr.values && vr.values[0] && vr.values[0][0]) === UPLOAD_HEADER; } // vr = batchGet 결과 한 칸(사용자팀마스터!M1)

module.exports = {
  TAB_ITEMS, TAB_SUM, TAB_PROG, TABS, HEADERS, LAST_COL, ORIG_COLS, NUM_COLS, ANS_COLS, TEAMS, KIND_STOCK, KIND_PRE, KINDS, ST_UPLOAD, ST_REUPLOAD,
  ITEMS_MAX, UPLOAD_COL, UPLOAD_HEADER, uploadHeaderOk,
  normTeam, isYm, ymOf, ymParts, prevYm, yymm, checkHeaders, classify, amountOf, checkUpload, blocks, planUpload, cellsOf, monthsOf, teamCards, buildView, monthCmp, canUploadOf
};
