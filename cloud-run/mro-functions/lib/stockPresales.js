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
// - 2단계(2026-12-07 재홍님): 답변할 사람 배정(팀별 답변 방식) · 담당 입력(처리 예정월·처리 방법·미처리 원인) · 입력 완료/완료 취소 · 팀장 화면 안 [바꾸기]로 답변 방식

const TAB_ITEMS = '재고선매출';
const TAB_SUM = '재고선매출-요약';
const TAB_PROG = '재고선매출-진행';
const TAB_ASSIGN = '재고선매출-답변자지정'; // 2026-12-07 2단계: 팀장이 구매사담당 이름별로 넘긴 답변자(기억 → 다음 달부터 자동)
const TABS = [TAB_ITEMS, TAB_SUM, TAB_PROG, TAB_ASSIGN];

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
HEADERS[TAB_ASSIGN] = ['팀', '구매사담당', '답변자', '지정자', '시각']; // 5칸 A:E — 답변자 빈칸 = 지정 지움
const LAST_COL = {}; LAST_COL[TAB_ITEMS] = 'AM'; LAST_COL[TAB_SUM] = 'H'; LAST_COL[TAB_PROG] = 'E'; LAST_COL[TAB_ASSIGN] = 'E';
const N_PRE = 3; // 연월·팀·분류
const IX = {}; ORIG_COLS.forEach(function (c, i) { IX[c] = i; }); // 원본 칸 → 0부터 셈(원본 안)
const A_IX = {}; ANS_COLS.forEach(function (c, i) { A_IX[c] = N_PRE + ORIG_COLS.length + i; }); // 답변 칸 → 시트 줄 안 위치

const TEAMS = ['동부', '서부', '중부', '영업지원'];
const KIND_STOCK = '재고', KIND_PRE = '선매출', KINDS = [KIND_STOCK, KIND_PRE];
const ST_UPLOAD = '올림', ST_REUPLOAD = '다시 올림';
const ST_DONE = '입력 완료', ST_UNDONE = '완료 취소'; // 2단계: 진행 탭 D칸 = 그 사람 이메일
const ST_FINAL = '최종 확정', ST_UNFINAL = '최종 확정 취소'; // 3단계(2026-12-07 재홍님): 팀장(관리자) 최종 확정 · 관리자만 취소
// 2단계 설정(그해 실적관리 파일 실적-설정 — 0단계에서 재홍님이 넣음). 값이 없거나 틀리면 고객사 담당 방식 · 5일
const MODE_KEY_PREFIX = '재고선매출답변방식_', MODE_OFFICE = '사무소소장', MODE_BUYER = '고객사담당', MODES = [MODE_OFFICE, MODE_BUYER];
const MODE_NOTE = '재고·선매출 답변 받는 사람: 사무소소장(구매사담당이 일반이면 그 사무소 담당) / 고객사담당(구매사담당 본인)';
const DUE_KEY = '재고선매출답변기한일', DUE_DEFAULT = 5;
const HOLIDAY_KEY = '재고선매출쉬는날'; // 2026-12-07 재홍님: 기한 셀 때 뺄 공휴일 — B칸에 날짜 여러 개(쉼표·줄바꿈), 줄 여러 개도 됨 · 없으면 공휴일은 평일처럼 셈
// 처리 방법 목록(설계서 10절 3) — 2026-12-07 재홍님: 기타는 '기타' 그대로 남기고 내용은 미처리 원인 칸에(기타면 미처리 원인 필수)
// 2026-12-07 재홍님: 재고(들고 있는데 매출 못 잡음) = 잡손실 · 선매출(매출 잡았는데 매입 안 잡음) = 잡이익
const METHODS_BY_KIND = { 재고: ['보관 중', '마감 예정', '반품', '잡손실', '상계', '기타'], 선매출: ['보관 중', '마감 예정', '반품', '잡이익', '상계', '기타'] }; // 2026-12-08 재홍님: '납품 대기' → '보관 중', '입고 예정' → '마감 예정'
const METHOD_ALIAS = { '납품 대기': '보관 중', '입고 예정': '마감 예정' }; // 예전 이름으로 저장된 값은 읽을 때·검사할 때 새 이름으로 봄(다음 저장 때 새 이름으로 써짐)
const METHODS = METHODS_BY_KIND['재고'], METHOD_OTHER = '기타', METHOD_KEEP = '보관 중', METHOD_OFFSET = '상계', REASON_MAX = 100;
const METHODS_NEED_REASON = [METHOD_OTHER, METHOD_KEEP, METHOD_OFFSET]; // 2026-12-09 재홍님: 상계 = 상계한 아이템키 // 이 방법이면 미처리 원인(=내용·비고) 필수 — 기타 = 무슨 내용인지, 보관 중 = 어디에 보관 중인지(2026-12-08 재홍님)
const ITEMS_MAX = 5000, SUMS_MAX = 3000, CELL_MAX = 300;

// 시트 칸 번호(0부터) → 글자(A, …, AM)
function colName(i) { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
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
    const ans = oldAns[k] ? oldAns[k].slice() : ANS_COLS.map(function () { return ''; });
    if (oldAns[k] && oldAns[k].slice(1, 6).some(function (x) { return cell(x) !== ''; })) pt.kept++; // 이어 붙인 답변 수 = 답변자 말고 실제 답변이 있는 줄
    if (!cell(ans[0]) && p.answerer) ans[0] = p.answerer(it.team, it.v); // 2단계: 답변할 사람(이어 붙인 답변이 있으면 그 사람 그대로)
    return [ym, it.team, it.kind].concat(it.v, ans);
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
    if (METHOD_ALIAS[cell(ans['처리 방법'])]) ans['처리 방법'] = METHOD_ALIAS[cell(ans['처리 방법'])]; // 예전 이름 → 화면엔 새 이름
    const who = cell(ans['답변자']) || (p.answerer ? p.answerer(team, v) : ''); // 1단계에 올린 줄(답변자 빈칸)은 지금 방식으로 계산해서 보여 줌(저장할 때 시트에 씀)
    items.push({ kind: cell(r[2]), v: v, ans: ans, who: who });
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

// ==== 2단계: 답변할 사람 · 입력 · 입력 완료 (2026-12-07) ====
// 실적-설정 → { modes:{ 팀: 방식 }, due: 일수, holidays: ['YYYY-MM-DD', …] }
// 쉬는날 날짜 읽기: 2026-12-25 · 2026.12.25 · 2026/12/25 · 2026. 12. 25(시트 날짜 칸 표시) 모두 됨, 이상한 날짜는 버림
function parseHolidays(v) {
  const out = [], re = /(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/g; let m;
  while ((m = re.exec(cell(v)))) { const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), dt = new Date(Date.UTC(y, mo - 1, d)); if (dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) out.push(dt.toISOString().slice(0, 10)); }
  return out;
}
function readStockSettings(settingRows) {
  const modes = {}, hol = {}; let due = DUE_DEFAULT;
  (settingRows || []).forEach(function (r) {
    const k = cell(r && r[0]);
    if (k.indexOf(MODE_KEY_PREFIX) === 0) { const t = normTeam(k.slice(MODE_KEY_PREFIX.length)), v = cell(r[1]).replace(/\s/g, ''); if (TEAMS.indexOf(t) >= 0 && MODES.indexOf(v) >= 0) modes[t] = v; }
    if (k === DUE_KEY) { const n = Number(cell(r[1])); if (Number.isInteger(n) && n >= 1 && n <= 31) due = n; }
    if (k === HOLIDAY_KEY) parseHolidays(r[1]).forEach(function (x) { hol[x] = true; });
  });
  TEAMS.forEach(function (t) { if (!modes[t]) modes[t] = MODE_BUYER; });
  return { modes: modes, due: due, holidays: Object.keys(hol).sort() };
}
// 답변 방식 바꾸기 → { ok, from, to, write:{ range, values } } (아래 줄이 이김 — 주간 실적 planSetMode와 같은 방식)
function planStockMode(settingRows, team, mode) {
  team = normTeam(team); mode = cell(mode);
  if (TEAMS.indexOf(team) < 0) return { ok: false, error: 'BAD_TEAM', field: team };
  if (MODES.indexOf(mode) < 0) return { ok: false, error: 'BAD_MODE' };
  const key = MODE_KEY_PREFIX + team, ix = indexRows(settingRows);
  const hit = ix.filter(function (x) { return cell(x.v[0]) === key; }).pop();
  const from = readStockSettings(settingRows).modes[team];
  if (from === mode && hit) return { ok: false, error: 'NO_CHANGES' };
  const row = hit ? hit.row : nextFreeRow(ix);
  return { ok: true, from: from, to: mode, write: hit ? { range: 'B' + row, values: [mode] } : { range: 'A' + row + ':C' + row, values: [key, mode, MODE_NOTE] } };
}
// 답변할 사람. people = confirmedSales.peopleOf(사용자팀마스터) · lead = 그 팀 팀장 이름('' = 없음) · buyerMgr = 원본 I열 구매사담당
// 사무소소장: 구매사담당이 그 팀 팀장·담당이면 본인, 일반이면 같은 사무소의 활성 담당(1명일 때) / 고객사담당: 구매사담당이 그 팀 활성 회원이면 본인
// 못 찾으면(앱 미가입·사무소 모름·사무소 담당 0명·2명 이상) 팀장(설계서 10절 4)
// fixed = 팀장이 그 구매사담당 이름을 넘긴 사람(재고선매출-답변자지정) — 그 팀 활성 담당일 때만 먼저 씀
function answererOf(people, team, mode, lead, buyerMgr, fixed) {
  const name = cell(buyerMgr), inTeam = function (u) { return (u.teams && u.teams.length ? u.teams : [u.team]).indexOf(team) >= 0; };
  if (cell(fixed) && (people || []).some(function (x) { return x.active && x.role === '담당' && x.name === cell(fixed) && inTeam(x); })) return cell(fixed);
  const u = name ? (people || []).find(function (x) { return x.active && x.name === name && inTeam(x); }) : null;
  if (!u) return lead || '';
  if (mode !== MODE_OFFICE || u.role === '담당' || u.role === '팀장') return u.name;
  if (!u.office) return lead || '';
  const heads = people.filter(function (x) { return x.active && x.role === '담당' && x.office === u.office && inTeam(x) && x.name; });
  return heads.length === 1 ? heads[0].name : (lead || '');
}
// 처리 예정월 맞추기: '26년12월'·'26년 12월'·'2612'·'26.12'·'2026-12'·'12월'(자료 달 다음부터 가장 가까운 12월) → '26년12월'. 자료 달보다 뒤여야 함
function normMonth(s, ym) {
  const t = cell(s).replace(/\s/g, ''); if (!t) return { ok: true, value: '' };
  let y = null, m = null, x;
  if ((x = /^(\d{2})년(\d{1,2})월?$/.exec(t))) { y = 2000 + Number(x[1]); m = Number(x[2]); }
  else if ((x = /^(\d{4})[.\-/년](\d{1,2})월?$/.exec(t))) { y = Number(x[1]); m = Number(x[2]); }
  else if ((x = /^(\d{2})[.\-/](\d{1,2})$/.exec(t))) { y = 2000 + Number(x[1]); m = Number(x[2]); }
  else if ((x = /^(\d{2})(\d{2})$/.exec(t))) { y = 2000 + Number(x[1]); m = Number(x[2]); }
  else if ((x = /^(\d{1,2})월$/.exec(t)) && isYm(ym)) { const p = ymParts(ym); m = Number(x[1]); y = m > p.month ? p.year : p.year + 1; }
  if (!y || !m || m < 1 || m > 12) return { ok: false };
  const v = String(y).slice(2) + '년' + String(m).padStart(2, '0') + '월';
  if (isYm(ym)) { const p = ymParts(ym), a = y * 12 + m, b = p.year * 12 + p.month; if (a <= b || a > b + 36) return { ok: false, value: v }; }
  return { ok: true, value: v };
}
// 처리 방법: 그 줄 종류(재고·선매출) 목록 값만(기타 포함). 목록에 없는 글은 틀림(화면은 붙여넣을 때 기타 + 그 글을 미처리 원인으로 옮김)
function methodsOf(kind) { return METHODS_BY_KIND[cell(kind)] || METHODS; }
function normMethod(s, kind) {
  const t0 = cell(s), t = METHOD_ALIAS[t0] || t0; if (!t) return { ok: true, value: '' };
  return methodsOf(kind).indexOf(t) >= 0 ? { ok: true, value: t } : { ok: false };
}
// 줄이 다 찼나(입력 완료 조건): 처리 예정월·처리 방법이 맞는 값, 기타면 미처리 원인도
function answered(ans, ym, kind) {
  const nm = normMethod(ans['처리 방법'], kind), m = nm.ok ? nm.value : '';
  return !!cell(ans['처리 예정월']) && normMonth(ans['처리 예정월'], ym).ok && !!m && ((METHODS_NEED_REASON.indexOf(m) < 0 && !lockCount(ans)) || !!cell(ans['미처리 원인'])); // 4단계: 🔒 줄도 미처리 원인 필수
}
// 그 달·그 팀 사람별 입력 완료(진행 탭 마지막 기록) → { 이메일: { done, at } }
function doneMap(progRows, ym, team) {
  const m = {};
  (progRows || []).forEach(function (r) { if (r && cell(r[0]) === ym && normTeam(r[1]) === team && [ST_DONE, ST_UNDONE].indexOf(cell(r[2])) >= 0) m[lcs(r[3])] = { done: cell(r[2]) === ST_DONE, at: cell(r[4]) }; });
  return m;
}
// 저장 계획. p = { ym, team, answers:[{ kind, key, month, method, reason }], itemRows, answerer(team, v), me(이름), isAdmin, stamp }
// 내 줄(답변자 = 나)만 · 관리자는 아무 줄. 쓰는 칸 = 답변자 ~ 저장 시각(AG:AM, 지난 약속 예정월·밀린 횟수는 있던 값 그대로)
function planAnswers(p) {
  const list = Array.isArray(p.answers) ? p.answers : [];
  if (!list.length) return { ok: false, error: 'NO_CHANGES' };
  if (list.length > ITEMS_MAX) return { ok: false, error: 'TOO_MANY' };
  const pos = {};
  (p.itemRows || []).forEach(function (r, i) { if (r && cell(r[0]) === p.ym && normTeam(r[1]) === p.team) pos[cell(r[2]) + '|' + cell(r[N_PRE + IX['아이템키']])] = { row: i + 2, r: r }; });
  const writes = [], seen = {}, bad = [];
  list.forEach(function (a, i) {
    const k = cell(a && a.kind) + '|' + cell(a && a.key), hit = pos[k];
    if (!hit) { bad.push({ i: i, error: 'NO_ROW' }); return; }
    if (seen[k]) { bad.push({ i: i, error: 'DUP' }); return; }
    seen[k] = true;
    const v = ORIG_COLS.map(function (c, j) { return hit.r[N_PRE + j]; });
    const who = cell(hit.r[A_IX['답변자']]) || (p.answerer ? p.answerer(p.team, v) : '');
    if (!p.isAdmin && who !== cell(p.me)) { bad.push({ i: i, error: 'NOT_MINE' }); return; }
    const mo = normMonth(a.month, p.ym), me = normMethod(a.method, hit.r[2]), rs = cell(a.reason);
    if (!mo.ok) { bad.push({ i: i, error: 'BAD_MONTH', field: cell(a.key) }); return; }
    if (!me.ok) { bad.push({ i: i, error: 'BAD_METHOD', field: cell(a.key) }); return; }
    if (rs.length > REASON_MAX) { bad.push({ i: i, error: 'REASON_LONG', field: cell(a.key) }); return; }
    const cur = ANS_COLS.map(function (c) { const x = hit.r[A_IX[c]]; return x === undefined || x === null ? '' : x; });
    const next = [who, mo.value, me.value, rs, cur[4], cur[5], p.stamp];
    if (cell(cur[1]) === next[1] && cell(cur[2]) === next[2] && cell(cur[3]) === next[3] && cell(cur[0]) === who) return; // 바뀐 것 없음
    writes.push({ range: colName(A_IX['답변자']) + hit.row + ':' + colName(A_IX['저장 시각']) + hit.row, values: next });
  });
  if (bad.length) return { ok: false, error: bad[0].error, field: bad[0].field || null, bad: bad.length };
  return { ok: true, writes: writes };
}
// 입력 완료 계획: done=true면 내 줄이 모두 차야 함. → { ok, write:{ row, values } }
function planDone(p) {
  const mine = (p.items || []).filter(function (it) { return it.who === cell(p.me); });
  if (!mine.length) return { ok: false, error: 'NO_ITEMS' };
  const st = doneMap(p.progRows, p.ym, p.team)[lcs(p.email)];
  if (p.done && st && st.done) return { ok: false, error: 'MY_DONE' };
  if (!p.done && !(st && st.done)) return { ok: false, error: 'NOT_DONE' };
  if (p.done) { const left = mine.filter(function (it) { return !answered(it.ans, p.ym, it.kind); }).length; if (left) return { ok: false, error: 'NOT_FILLED', field: String(left) }; }
  const row = nextFreeRow(indexRows(p.progRows));
  return { ok: true, write: { row: row, values: [p.ym, p.team, p.done ? ST_DONE : ST_UNDONE, lcs(p.email), p.stamp] } };
}
// 답변자 지정 → { 팀: { 구매사담당: 답변자 } } (아래 줄이 이김, 답변자 빈칸 = 지움)
function assignMap(assignRows) {
  const m = {};
  (assignRows || []).forEach(function (r) { const t = normTeam(r && r[0]), b = cell(r && r[1]); if (TEAMS.indexOf(t) < 0 || !b) return; if (!m[t]) m[t] = {}; if (cell(r[2])) m[t][b] = cell(r[2]); else delete m[t][b]; });
  return m;
}
// 그 팀 활성 담당(넘길 수 있는 사람 — 2026-12-07 재홍님: 담당(소장)만)
function teamHeads(people, team) { return (people || []).filter(function (x) { return x.active && x.role === '담당' && x.name && (x.teams && x.teams.length ? x.teams : [x.team]).indexOf(team) >= 0; }).map(function (x) { return x.name; }); }
// 팀장에게 온 품목 넘기기. p = { ym, team, buyer(구매사담당 이름), to(담당 이름, '' = 지정 지움), itemRows, assignRows, people, lead(팀장 이름), answerer, who, stamp }
// → 지정 줄(같은 팀·이름 줄이 있으면 고침, 없으면 새 줄) + 이번 달 그 이름 품목 중 답변자가 팀장인 줄의 답변자 칸(AG). 지울 때는 지정 줄만(이번 달 줄은 그대로)
function planAssign(p) {
  const team = normTeam(p.team), buyer = cell(p.buyer), to = cell(p.to);
  if (TEAMS.indexOf(team) < 0) return { ok: false, error: 'BAD_TEAM', field: team };
  if (!buyer) return { ok: false, error: 'NO_BUYER' };
  if (to && teamHeads(p.people, team).indexOf(to) < 0) return { ok: false, error: 'NOT_HEAD', field: to };
  const ix = indexRows(p.assignRows), hit = ix.filter(function (x) { return normTeam(x.v[0]) === team && cell(x.v[1]) === buyer; }).pop();
  const cur = (assignMap(p.assignRows)[team] || {})[buyer] || '';
  if (cur === to) return { ok: false, error: 'NO_CHANGES' };
  const row = hit ? hit.row : nextFreeRow(ix);
  const itemWrites = [];
  if (to) (p.itemRows || []).forEach(function (r, i) {
    if (!r || cell(r[0]) !== p.ym || normTeam(r[1]) !== team || cell(r[N_PRE + IX['구매사담당']]) !== buyer) return;
    const v = ORIG_COLS.map(function (c, j) { return r[N_PRE + j]; }), who = cell(r[A_IX['답변자']]) || (p.answerer ? p.answerer(team, v) : '');
    if (who !== cell(p.lead)) return; // 팀장 몫만 넘김(이미 담당에게 간 줄은 그대로)
    itemWrites.push({ range: colName(A_IX['답변자']) + (i + 2), values: [to] });
  });
  return { ok: true, team: team, buyer: buyer, from: cur, to: to, moved: itemWrites.length, mapWrite: { range: 'A' + row + ':E' + row, values: [team, buyer, to, lcs(p.who), p.stamp] }, itemWrites: itemWrites };
}
// 팀장 [내 입력] 탭: 팀장 몫 품목의 구매사담당 이름별 건수 + 지금 지정
function leadBuyers(items, lead) {
  const by = {}, order = [];
  (items || []).forEach(function (it) { if (it.who !== cell(lead)) return; const b = cell(it.v[IX['구매사담당']]) || '(구매사담당 없음)'; if (!by[b]) { by[b] = 0; order.push(b); } by[b]++; });
  return order.map(function (b) { return { buyer: b, n: by[b] }; });
}
// 팀장 화면 '담당 답변 현황': 답변자별 품목 수·채운 수·입력 완료
function answerStatus(items, progRows, ym, team, people) {
  const by = {}, order = [], dm = doneMap(progRows, ym, team);
  (items || []).forEach(function (it) { const w = it.who || '(정해지지 않음)'; if (!by[w]) { by[w] = { name: w, n: 0, filled: 0 }; order.push(w); } by[w].n++; if (answered(it.ans, ym, it.kind)) by[w].filled++; });
  return order.map(function (w) {
    const u = (people || []).find(function (x) { return x.name === w && x.active; }), st = u ? dm[u.email] : null;
    return { name: w, n: by[w].n, filled: by[w].filled, done: !!(st && st.done), at: st && st.done ? st.at : null };
  });
}

// ==== 3단계 (2026-12-07 재홍님): 팀장 최종 확정 · 메뉴 NEW 받는 사람 ====
// 최종 확정 상태: 그 달 그 팀의 마지막 올림(올림·다시 올림) 뒤에 남은 최종 확정(취소되지 않은 것). 다시 올리면 확정이 풀림 → { at, by } 또는 null
function finalState(progRows, ym, team) {
  let st = null;
  (progRows || []).forEach(function (r) {
    if (!r || cell(r[0]) !== ym || normTeam(r[1]) !== team) return;
    const s = cell(r[2]);
    if (s === ST_UPLOAD || s === ST_REUPLOAD || s === ST_UNFINAL) st = null;
    else if (s === ST_FINAL) st = { at: cell(r[4]), by: lcs(r[3]) };
  });
  return st;
}
// 담당 모두 입력 완료: 답변할 사람이 1명 이상이고 모두 [입력 완료] (answerStatus 결과)
function allDone(status) { return !!(status && status.length) && status.every(function (m) { return m.done; }); }
// 최종 확정(done=true: 팀장·관리자 · 담당 모두 입력 완료 뒤만) / 취소(done=false: 관리자만). → { ok, write:{ row, values } }
function planFinal(p) {
  const st = finalState(p.progRows, p.ym, p.team);
  if (p.done) {
    if (st) return { ok: false, error: 'ALREADY_FINAL' };
    if (!allDone(p.status)) return { ok: false, error: 'NOT_ALL_DONE' };
  } else {
    if (!p.isAdmin) return { ok: false, error: 'FORBIDDEN' };
    if (!st) return { ok: false, error: 'NOT_FINAL' };
  }
  const row = nextFreeRow(indexRows(p.progRows));
  return { ok: true, write: { row: row, values: [p.ym, p.team, p.done ? ST_FINAL : ST_UNFINAL, lcs(p.email), p.stamp] } };
}
// 진행 탭에 쓸 줄을 미리 붙인 사본(쓰기 뒤 상태를 다시 읽지 않고 계산)
function withProg(progRows, values) { const out = (progRows || []).slice(); out.push(values); return out; }
// 이름 → 사람(그 팀 활성 먼저)
function personOf(people, name, team) {
  const hits = (people || []).filter(function (u) { return u.active && u.name === name; });
  return hits.find(function (u) { return (u.teams && u.teams.length ? u.teams : [u.team]).indexOf(team) >= 0; }) || hits[0] || null;
}
// 메뉴 NEW(담당): 품목이 있고 아직 [입력 완료] 전인 답변자 이메일(활성 회원만, 소문자)
function pendingEmails(status, people, team) {
  const out = [];
  (status || []).forEach(function (m) { if (m.done || !m.n) return; const u = personOf(people, m.name, team); if (u && u.email && out.indexOf(lcs(u.email)) < 0) out.push(lcs(u.email)); });
  return out;
}
// 그 팀 팀장 이메일(활성, 맡은 팀) — 없으면 관리자
function leadEmails(people, team, adminEmail) {
  const out = (people || []).filter(function (u) { return u.active && u.role === '팀장' && u.email && (u.teams && u.teams.length ? u.teams : [u.team]).indexOf(team) >= 0; }).map(function (u) { return lcs(u.email); });
  return out.length ? out : [lcs(adminEmail)].filter(Boolean);
}

// ==== 4단계(2026-12-09 · 설계서 4절): 지난 약속 🔒 ====
// - 지난달(같은 팀)이 **최종 확정**됐을 때만 봄. 아이템키(+분류)로 지난달 줄을 찾음
// - 지난달 처리 예정월 ≤ 이번 달인데 이번 달 목록에 또 있음 → 🔒: 지난 약속 예정월 = 지난달 약속(두 번 이상이면 '앞 약속 → 지난 약속'), 밀린 횟수 = 지난달 밀린 횟수 + 1
//   (담당은 못 고침 · 미처리 원인 필수 — answered)
// - 지난달 처리 예정월 > 이번 달(아직 약속한 달이 안 옴) → 이번 달 답변이 비어 있으면 지난달 처리 예정월·처리 방법·미처리 원인을 미리 채움
// - 언제: 이번 달을 올릴 때(지난달이 이미 최종 확정) + 지난달을 최종 확정할 때(이번 달이 이미 올라와 있음) — index.js
function lockCount(ans) { const n = Number(cell(ans && ans['밀린 횟수'])); return isFinite(n) && n > 0 ? Math.floor(n) : 0; }
function nextYm(ym) { const p = ymParts(ym); return p.month === 12 ? ymOf(p.year + 1, 1) : ymOf(p.year, p.month + 1); }
function monNum(v) { const x = /^(\d{2})년(\d{2})월$/.exec(cell(v)); return x ? (2000 + Number(x[1])) * 12 + Number(x[2]) : 0; } // '26년10월' → 비교용 숫자
function ymNum(ym) { const p = ymParts(ym); return p.year * 12 + p.month; }
// 지난 약속 글: '26년10월' 또는 '26년09월 → 26년10월'(마지막 두 약속) → 화면 '🔒 10월 예정분' / '🔒 9월 예정 → 10월 예정 · 2번째 밀림'
function lockChain(prevAns, pm) { const before = lockCount(prevAns) ? cell(prevAns['지난 약속 예정월']).split('→').pop().trim() : ''; return before ? before + ' → ' + pm : pm; }
// p = { ym, team, itemRows(이번 달이 든 파일 줄), prevRows(지난달이 든 파일 줄 — 1월이면 지난해 파일), prevFinal(지난달 최종 확정 여부) }
// → { ok, writes:[{ range, values }](재고선매출 탭 안 칸, values = 한 줄), locked, filled, cleared }
function planCarry(p) {
  const out = { ok: true, writes: [], locked: 0, filled: 0, cleared: 0 };
  if (!p.prevFinal || !isYm(p.ym)) return out;
  const pym = prevYm(p.ym), prev = {};
  (p.prevRows || []).forEach(function (r) {
    if (!r || cell(r[0]) !== pym || normTeam(r[1]) !== p.team) return;
    const ans = {}; ANS_COLS.forEach(function (c) { ans[c] = r[A_IX[c]]; });
    prev[cell(r[2]) + '|' + cell(r[N_PRE + IX['아이템키']])] = ans;
  });
  const cY = colName(A_IX['처리 예정월']), cL = colName(A_IX['지난 약속 예정월']), cN = colName(A_IX['밀린 횟수']);
  (p.itemRows || []).forEach(function (r, i) {
    if (!r || cell(r[0]) !== p.ym || normTeam(r[1]) !== p.team || KINDS.indexOf(cell(r[2])) < 0) return;
    const row = i + 2, kind = cell(r[2]), pa = prev[kind + '|' + cell(r[N_PRE + IX['아이템키']])];
    const curL = cell(r[A_IX['지난 약속 예정월']]), curN = cell(r[A_IX['밀린 횟수']]);
    const pmo = pa ? normMonth(pa['처리 예정월'], null) : null, pm = pmo && pmo.ok ? pmo.value : '';
    if (pm && monNum(pm) <= ymNum(p.ym)) { // 약속한 달이 지났는데 아직 남음 → 🔒
      const chain = lockChain(pa, pm), n = lockCount(pa) + 1;
      if (curL !== chain || curN !== String(n)) out.writes.push({ range: cL + row + ':' + cN + row, values: [chain, n] });
      out.locked++;
      return;
    }
    const emptyAns = !cell(r[A_IX['처리 예정월']]) && !cell(r[A_IX['처리 방법']]);
    if (pm && emptyAns) { // 아직 약속한 달 전 → 지난달 답변 미리 채움
      const me = normMethod(pa['처리 방법'], kind);
      out.writes.push({ range: cY + row + ':' + cN + row, values: [pm, me.ok ? me.value : '', cell(pa['미처리 원인']).slice(0, REASON_MAX), '', ''] });
      out.filled++;
      return;
    }
    if (curL || curN) { out.writes.push({ range: cL + row + ':' + cN + row, values: ['', ''] }); out.cleared++; } // 다시 계산해 보니 🔒가 아님(예: 지난달 답변이 바뀜)
  });
  return out;
}
// [예정월 지남] 탭(팀장·관리자): 최근 3개월 담당별 🔒 건수 · 2번 이상 밀린 품목 · 이번 달 🔒 금액. 같은 파일 줄만(1·2월은 지난해 달이 빠짐)
// → { months:[이번 달, 지난달, 지지난달], people:[{ name, counts:{ ym:n }, twice, remain }], total }
function overdueView(p) {
  const months = [p.ym, prevYm(p.ym), prevYm(prevYm(p.ym))], by = {}, order = [];
  const get = function (name) { if (!by[name]) { by[name] = { name: name, counts: {}, twice: 0, remain: 0 }; months.forEach(function (m) { by[name].counts[m] = 0; }); order.push(name); } return by[name]; };
  (p.itemRows || []).forEach(function (r) {
    if (!r || months.indexOf(cell(r[0])) < 0 || normTeam(r[1]) !== p.team || KINDS.indexOf(cell(r[2])) < 0) return;
    const ans = {}; ANS_COLS.forEach(function (c) { ans[c] = r[A_IX[c]]; });
    const n = lockCount(ans); if (!n) return;
    const x = get(cell(ans['답변자']) || '(답변자 없음)'); x.counts[cell(r[0])]++;
    if (cell(r[0]) === p.ym) { if (n >= 2) x.twice++; x.remain += amountOf(cell(r[2]), r.slice(N_PRE, N_PRE + ORIG_COLS.length)); }
  });
  const people = order.map(function (k) { by[k].remain = Math.round(by[k].remain); return by[k]; })
    .sort(function (a, b) { return b.counts[months[0]] - a.counts[months[0]] || b.twice - a.twice || a.name.localeCompare(b.name, 'ko'); });
  return { months: months, people: people, total: people.reduce(function (a, x) { return a + x.counts[months[0]]; }, 0) };
}

module.exports = {
  lockCount, nextYm, monNum, lockChain, planCarry, overdueView,
  ST_FINAL, ST_UNFINAL, finalState, allDone, planFinal, withProg, personOf, pendingEmails, leadEmails,
  TAB_ASSIGN, assignMap, teamHeads, planAssign, leadBuyers,
  ST_DONE, ST_UNDONE, MODE_KEY_PREFIX, MODE_OFFICE, MODE_BUYER, MODES, DUE_KEY, DUE_DEFAULT, HOLIDAY_KEY, parseHolidays, METHODS, METHODS_BY_KIND, methodsOf, METHOD_OTHER, METHOD_KEEP, METHODS_NEED_REASON, METHOD_ALIAS, REASON_MAX,
  colName, readStockSettings, planStockMode, answererOf, normMonth, normMethod, answered, doneMap, planAnswers, planDone, answerStatus,
  TAB_ITEMS, TAB_SUM, TAB_PROG, TABS, HEADERS, LAST_COL, ORIG_COLS, NUM_COLS, ANS_COLS, TEAMS, KIND_STOCK, KIND_PRE, KINDS, ST_UPLOAD, ST_REUPLOAD,
  ITEMS_MAX, UPLOAD_COL, UPLOAD_HEADER, uploadHeaderOk,
  normTeam, isYm, ymOf, ymParts, prevYm, yymm, checkHeaders, classify, amountOf, checkUpload, blocks, planUpload, cellsOf, monthsOf, teamCards, buildView, monthCmp, canUploadOf
};
