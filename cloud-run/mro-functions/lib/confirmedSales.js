// cloud-run/mro-functions/lib/confirmedSales.js
// 실적 관리 › 확정 실적 (2026-11-23 재홍님 승인 · 시안 6장 2026-11-24 승인). 순수 함수 — 시트 접근 없음.
// - 파일: 그해 실적관리 파일(주간 실적과 같은 파일). 탭 3개: 실적-고객사연결 · 실적-확정 · 실적-확정진행 (재홍님이 만들고 머리줄을 붙임)
// - 달 = 매출마감일(BR)의 달. 숫자는 모두 천원 정수(주간 실적과 같음 — 화면이 원 단위 합계를 천원으로 반올림해서 보냄)
// - 올리기 = 관리자만, 팀 단위(파일 안 실적부서명으로 나눔 — 동부만 올리면 동부만 바뀜). 원본 줄은 저장하지 않고 시스템 구매사명별 합계만
// - 고객사: 시스템 구매사명 → 주간 고객사(실적-고객사연결 탭, 없으면 같은 이름이면 자동). 못 잇는 곳은 올릴 때 화면에서 골라 연결 탭에 저장
//   2026-11-25 재홍님: 못 이은 곳이 있어도 올라감(주간고객사명 빈칸 = '연결 안 된 고객사' 묶음). 연결은 그 팀 팀장·관리자가 화면에서(planLink),
//   연결 탭에 남아 다음 달부터 자동. 연결 안 된 곳이 남으면 [최종 확정] 막힘(UNLINKED_LEFT)
// - 담당(배정·수정 권한에만 씀, 화면·출력에는 안 나옴): 구매담당(K) → 사용자팀마스터 J열 사무소(줄 수가 가장 많은 사무소) → 그 사무소의 활성 '담당'
//   (계정 없는 구매담당은 건너뜀 = 같은 고객사 다른 구매담당을 따름) · 사무소를 못 찾거나 그 사무소 담당이 0명·2명 이상이면 팀장
// - 매출은 고칠 수 없음(계산서 기준). 이익만 고침 + 비고(확정 전 확정비고최소글자 이상, 실적-설정)
//   2026-11-25 재홍님: 비고는 주간 고객사 묶음(취합 고객사)마다 1칸 → 탭 '실적-확정비고'(연도·월·팀·주간고객사명마다 1줄, 아래 줄이 이김).
//   쓰는 사람 = 그 묶음에 고객사가 있는 담당·그 팀 팀장·관리자. 연결 안 된 고객사는 비고 없음. 실적-확정 K칸(고객사별 비고)은 더 쓰지 않음
// - 다시 올리기(2026-11-23 재홍님): 시스템 구매사명별로 비교 — 그대로면 고친 이익·비고·확정 유지 / 매출·시스템 이익이 바뀌면 고친 이익 지우고
//   비고는 남기고 '다시확인' 표시, 그 담당 확정만 다시 열림 / 새로 생기면 추가 / 빠지면 지움(경고). 바뀐 곳이 있으면 최종 확정이 풀림

const ws = require('./weeklySales');
const teamsLib = require('./teams');

const TAB_LINK = '실적-고객사연결';
const TAB_CONF = '실적-확정';
const TAB_CPROG = '실적-확정진행';
const TAB_NOTE = '실적-확정비고'; // 2026-11-25 재홍님: 묶음(취합 고객사)마다 비고 1줄
const TAB_MGR = '실적-담당지정'; // 2026-11-25 재홍님: 사무소 담당이 2명 이상일 때 팀장이 고른 담당(기억 → 다음 달부터 자동)
const CF_TABS = [TAB_LINK, TAB_CONF, TAB_CPROG, TAB_MGR, TAB_NOTE];
const CF_HEADERS = {};
CF_HEADERS[TAB_LINK] = ['시스템구매사명', '팀', '주간고객사명', '등록자', '등록일시'];
CF_HEADERS[TAB_CONF] = ['연도', '월', '팀', '시스템구매사명', '주간고객사명', '사무소', '담당', '시스템매출', '시스템이익', '이익(수정)', '비고', '매입미마감줄수', '수정자', '수정일시', '다시확인'];
CF_HEADERS[TAB_CPROG] = ['연도', '월', '팀', '단계', '담당', '처리자', '일시'];
CF_HEADERS[TAB_MGR] = ['시스템구매사명', '팀', '담당', '등록자', '등록일시'];
CF_HEADERS[TAB_NOTE] = ['연도', '월', '팀', '주간고객사명', '비고', '수정자', '수정일시'];
const CONF_COLS = 15, LINK_COLS = 5, CPROG_COLS = 7; // A:O · A:E · A:G

const ST_UPLOAD = '올림', ST_REUPLOAD = '다시 올림', ST_CONFIRM = '담당 확정', ST_CANCEL = '확정 취소', ST_REOPEN = '확정 다시 열림',
  ST_FINAL = '최종 확정', ST_UNFINAL = '최종 확정 풀림';
const NOTE_MAX = 200, NAME_MAX = 100, ITEMS_MAX = 2000;

function cell(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function lcs(v) { return cell(v).toLowerCase(); }
// 실적부서명 '동부지역' → '동부' (주간 실적 팀 이름과 같게)
function cfTeam(v) { return ws.normTeam(v).replace(/지역$/, ''); }
function indexRows(values) { return (values || []).map(function (r, i) { return { row: i + 2, v: r || [] }; }); }
function nextFreeRow(indexed) { let last = 1; indexed.forEach(function (x) { if (x.v.some(function (c) { return cell(c) !== ''; })) last = x.row; }); return last + 1; }
function isInt(n) { return typeof n === 'number' && Number.isInteger(n) && Math.abs(n) < 1e12; }
function noteLen(s) { return Array.from(cell(s)).length; }

// 탭 머리줄 확인(시트 우선 — 줄이 다르면 쓰지 않음)
function checkHeaders(tab, row) {
  const want = CF_HEADERS[tab], got = (row || []).map(cell);
  while (got.length && got[got.length - 1] === '') got.pop();
  return { tab: tab, ok: got.length === want.length && want.every(function (h, i) { return got[i] === h; }), header: got };
}

// 사용자팀마스터(A2:L) → 사람 목록 + J열 사무소
function peopleOf(userRows) {
  return (userRows || []).filter(function (r) { return r && cell(r[0]); }).map(function (r) {
    return { email: lcs(r[0]), name: cell(r[1]), role: cell(r[2]), team: ws.normTeam(r[3]), active: cell(r[4]) === '활성', office: cell(r[9]),
      teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]).map(ws.normTeam) };
  });
}
// 그 팀 팀장(활성, 소속 또는 겸임). 없으면 null
function leadOf(people, team) {
  return people.find(function (u) { return u.active && u.role === '팀장' && (u.teams.length ? u.teams : [u.team]).indexOf(team) >= 0 && u.name; }) || null;
}

// 담당 배정. buyers = { 구매담당 이름: 줄 수 }. 반환 { office, manager, why }
// why: OK · NO_OFFICE(구매담당 계정·사무소를 못 찾음) · OFFICE_NONE(그 사무소 담당 0명) · OFFICE_MANY(2명 이상) — OK 말고는 팀장
//      NO_LEAD = 팀장도 없음 → 담당 빈칸(관리자만 고칠 수 있음)
// 2026-11-25 재홍님 결정 순서: ① 팀장이 고른 담당(실적-담당지정, 그 팀 활성 담당일 때) → ② 구매담당 본인이 그 팀 활성 '담당'이면 본인(여럿이면 줄 수 많은 사람)
//   → ③ 사무소 담당이 1명이면 그 사람 → 그 밖(사무소 담당 0명·2명 이상·사무소 모름)은 팀장이 임시로 맡음. 2명 이상이면 candidates = 그 사무소 담당(팀장이 화면에서 고름)
function teamManagers(people, team) { return people.filter(function (u) { return u.active && u.role === '담당' && u.team === team && u.name; }); }
function assign(people, team, buyers, fixed) {
  const lead = leadOf(people, team), leadName = lead ? lead.name : '', tm = teamManagers(people, team);
  if (fixed && tm.some(function (u) { return u.name === fixed; })) return { office: (tm.find(function (u) { return u.name === fixed; }) || {}).office || '', manager: fixed, why: 'FIXED' };
  const offices = {}, order = [], self = {};
  Object.keys(buyers || {}).forEach(function (b) {
    const name = cell(b), n = Number(buyers[b]) || 0; if (!name || n <= 0) return;
    if (tm.some(function (u) { return u.name === name; })) self[name] = (self[name] || 0) + n;
    const hits = people.filter(function (u) { return u.name === name && u.office; });
    const u = hits.find(function (x) { return x.team === team; }) || hits[0]; // 같은 이름이면 그 팀 사람 먼저
    if (!u) return; // 계정 없음 → 건너뜀(같은 고객사 다른 구매담당을 따름)
    if (!(u.office in offices)) { offices[u.office] = 0; order.push(u.office); }
    offices[u.office] += n;
  });
  let office = '';
  order.forEach(function (o) { if (!office || offices[o] > offices[office]) office = o; }); // 같으면 먼저 나온 사무소
  const selfNames = Object.keys(self);
  if (selfNames.length) { let best = selfNames[0]; selfNames.forEach(function (n) { if (self[n] > self[best]) best = n; }); return { office: (tm.find(function (u) { return u.name === best; }) || {}).office || office, manager: best, why: 'SELF' }; }
  if (!office) return { office: '', manager: leadName, why: lead ? 'NO_OFFICE' : 'NO_LEAD' };
  const mgrs = tm.filter(function (u) { return u.office === office; });
  if (mgrs.length === 1) return { office: office, manager: mgrs[0].name, why: 'OK' };
  return { office: office, manager: leadName, why: lead ? (mgrs.length ? 'OFFICE_MANY' : 'OFFICE_NONE') : 'NO_LEAD', candidates: mgrs.map(function (u) { return u.name; }) };
}
// 실적-담당지정 → { 시스템구매사명: 담당 } (그 팀, 아래 줄이 이김)
function mgrMap(mgrRows, team) {
  const m = {};
  (mgrRows || []).forEach(function (r) { if (cell(r && r[0]) && cfTeam(r[1]) === team && cell(r[2])) m[cell(r[0])] = cell(r[2]); });
  return m;
}

// 그 달 그 팀 주간 고객사(실적-고객사, 그 달 적용 줄) — 순서 칸 → 시트 줄 순서. active = 사용 끔이 아님
function weeklyCustomers(customers, team, month) {
  const out = [];
  ws.customersAt(customers, month).forEach(function (r, i) {
    const name = cell(r && r[2]); if (!name || ws.normTeam(r[0]) !== team) return;
    const ord = ws.num(r[7]);
    out.push({ name: name, active: cell(r[6]).toUpperCase() !== 'FALSE', ord: ord === null ? 1e9 : ord, i: i });
  });
  return out.sort(function (a, b) { return a.ord - b.ord || a.i - b.i; });
}
// 연결 탭 → { 시스템구매사명: 주간고객사명 } (그 팀, 아래 줄이 이김)
function linkMap(linkRows, team) {
  const m = {};
  (linkRows || []).forEach(function (r) { if (cell(r && r[0]) && cfTeam(r[1]) === team && cell(r[2])) m[cell(r[0])] = cell(r[2]); });
  return m;
}

// 진행 상태(줄 순서 = 시간 순서). { uploaded, confirmed:{ 담당: {by, at} }, final:{by, at}|null, lastUpload }
function stateOf(progRows, year, month, team) {
  const st = { uploaded: false, confirmed: {}, final: null, lastUpload: null };
  (progRows || []).forEach(function (r) {
    if (ws.num(r && r[0]) !== year || ws.num(r[1]) !== month || cfTeam(r[2]) !== team) return;
    const stage = cell(r[3]), who = cell(r[4]), info = { by: lcs(r[5]), at: cell(r[6]) };
    if (stage === ST_UPLOAD || stage === ST_REUPLOAD) { st.uploaded = true; st.lastUpload = info; }
    else if (stage === ST_CONFIRM && who) st.confirmed[who] = info;
    else if ((stage === ST_CANCEL || stage === ST_REOPEN) && who) delete st.confirmed[who];
    else if (stage === ST_FINAL) st.final = info;
    else if (stage === ST_UNFINAL) st.final = null;
  });
  return st;
}

// 실적-확정 줄 → 그 연·월·팀 줄 목록 { row, name, weekly, office, manager, sales, sysProfit, profit(고친 값|null), note, unclosed, by, at, recheck }
function confRowsOf(confRows, year, month, team) {
  const out = [];
  indexRows(confRows).forEach(function (x) {
    const r = x.v;
    if (ws.num(r[0]) !== year || ws.num(r[1]) !== month || cfTeam(r[2]) !== team || !cell(r[3])) return;
    out.push({ row: x.row, name: cell(r[3]), weekly: cell(r[4]), office: cell(r[5]), manager: cell(r[6]), sales: ws.num(r[7]) || 0, sysProfit: ws.num(r[8]) || 0,
      profit: ws.num(r[9]), note: cell(r[10]), unclosed: ws.num(r[11]) || 0, by: lcs(r[12]), at: cell(r[13]), recheck: cell(r[14]) });
  });
  return out;
}
// 그 팀 그 달 담당 목록(줄 순서, 빈 이름 제외)
// 실적-확정비고 → { 주간고객사명: { row, note } } (그 연·월·팀, 아래 줄이 이김)
function noteMap(noteRows, year, month, team) {
  const m = {};
  indexRows(noteRows).forEach(function (x) { const r = x.v; if (ws.num(r[0]) === year && ws.num(r[1]) === month && cfTeam(r[2]) === team && cell(r[3])) m[cell(r[3])] = { row: x.row, note: cell(r[4]) }; });
  return m;
}
function managersIn(rows) { const out = []; rows.forEach(function (r) { if (r.manager && out.indexOf(r.manager) < 0) out.push(r.manager); }); return out; }
function confRowValues(year, month, team, it, a, profit, note, who, at, recheck) {
  return [year, month, team, it.name, it.weekly, a.office, a.manager, it.sales, it.profit, profit === null ? '' : profit, note, it.unclosed, who, at, recheck];
}

// 올리기 검사·계획(미리보기와 적용이 같은 함수). p = { year, month, team, items:[{ name, sales, profit, unclosed, buyers }], links:{ 시스템: 주간 },
//   customers, linkRows, confRows, progRows, userRows, who, nowMs }
// 반환 { ok, error?, unlinked:[{name,sales}], weeklyNames, diff:{same,changed,added,removed}, reopen:[담당], finalUndone, first, warnings:[], writes, linkWrites, progWrites }
function planUpload(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12) return { ok: false, error: 'BAD_MONTH' };
  const items = Array.isArray(p.items) ? p.items : null;
  if (!items || !items.length) return { ok: false, error: 'NO_ROWS' };
  if (items.length > ITEMS_MAX) return { ok: false, error: 'TOO_MANY' };
  const seen = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {}, name = cell(it.name);
    if (!name || name.length > NAME_MAX) return { ok: false, error: 'BAD_NAME', field: name.slice(0, 30) };
    if (seen[name]) return { ok: false, error: 'DUPLICATE_CUSTOMER', field: name };
    seen[name] = true;
    if (!isInt(it.sales) || !isInt(it.profit) || !(Number.isInteger(it.unclosed) && it.unclosed >= 0)) return { ok: false, error: 'BAD_NUMBER', field: name };
    if (it.buyers !== undefined && (typeof it.buyers !== 'object' || it.buyers === null || Array.isArray(it.buyers))) return { ok: false, error: 'BAD_FIELD', field: name };
  }
  const wc = weeklyCustomers(p.customers, team, month), weeklyNames = wc.map(function (c) { return c.name; });
  if (!wc.length) return { ok: false, error: 'NO_TEAM', field: team };
  const lm = linkMap(p.linkRows, team), chosen = p.links || {}, people = peopleOf(p.userRows), fm = mgrMap(p.mgrRows, team);
  const unlinked = [], linkNew = [];
  const list = items.map(function (it) {
    const name = cell(it.name);
    let weekly = lm[name] || (weeklyNames.indexOf(name) >= 0 ? name : '');
    if (!weekly && cell(chosen[name])) {
      const w = cell(chosen[name]);
      if (w !== name && weeklyNames.indexOf(w) < 0) return { bad: name };
      weekly = w; linkNew.push([name, team, w]); // w === name = (새 고객사로 따로)
    }
    if (!weekly) unlinked.push({ name: name, sales: it.sales });
    return { name: name, weekly: weekly, sales: it.sales, profit: it.profit, unclosed: it.unclosed, buyers: it.buyers || {} };
  });
  const bad = list.find(function (x) { return x.bad; });
  if (bad) return { ok: false, error: 'BAD_LINK', field: bad.bad };
  const old = confRowsOf(p.confRows, year, month, team), oldBy = {};
  old.forEach(function (r) { oldBy[r.name] = r; });
  const st = stateOf(p.progRows, year, month, team);
  const who = lcs(p.who), at = ws.seoulStamp(p.nowMs);
  const diff = { same: [], changed: [], added: [], removed: [] }, reopenSet = {}, warnings = [], writes = [];
  const confIdx = indexRows(p.confRows);
  let next = nextFreeRow(confIdx);
  list.forEach(function (it) {
    const o = oldBy[it.name];
    if (o && o.sales === it.sales && o.sysProfit === it.profit) {
      diff.same.push(it.name);
      if (o.unclosed !== it.unclosed) writes.push({ range: 'L' + o.row, values: [it.unclosed] }); // 매입 미마감 줄 수만 새 값
      return;
    }
    const a = assign(people, team, it.buyers, fm[it.name]);
    if (['OK', 'FIXED', 'SELF'].indexOf(a.why) < 0) warnings.push({ name: it.name, why: a.why, office: a.office, manager: a.manager, candidates: a.candidates || [] });
    if (o) {
      const re = (o.sales !== it.sales ? '매출 ' + o.sales + '→' + it.sales : '') + (o.sysProfit !== it.profit ? (o.sales !== it.sales ? ' · ' : '') + '이익 ' + o.sysProfit + '→' + it.profit : '');
      diff.changed.push({ name: it.name, from: { sales: o.sales, profit: o.sysProfit }, to: { sales: it.sales, profit: it.profit }, manager: a.manager });
      writes.push({ range: 'A' + o.row + ':O' + o.row, values: confRowValues(year, month, team, it, a, null, o.note, who, at, re) }); // 고친 이익 지움, 비고 남김
      if (o.manager) reopenSet[o.manager] = true;
      if (a.manager) reopenSet[a.manager] = true;
    } else {
      diff.added.push({ name: it.name, sales: it.sales, profit: it.profit, manager: a.manager });
      writes.push({ range: 'A' + next + ':O' + next, values: confRowValues(year, month, team, it, a, null, '', who, at, '') });
      next++;
      if (a.manager) reopenSet[a.manager] = true;
    }
  });
  old.forEach(function (o) {
    if (seen[o.name]) return;
    diff.removed.push({ name: o.name, sales: o.sales, manager: o.manager });
    writes.push({ range: 'A' + o.row + ':O' + o.row, values: new Array(CONF_COLS).fill('') }); // 줄 비움(줄 삭제 API 없이)
    if (o.manager) reopenSet[o.manager] = true;
  });
  const first = !st.uploaded && !old.length;
  const changedAny = diff.changed.length + diff.added.length + diff.removed.length > 0;
  const reopen = Object.keys(reopenSet).filter(function (m) { return !!st.confirmed[m]; }); // 확정했던 담당만 다시 열림
  const finalUndone = !first && !!st.final && changedAny;
  const progIdx = indexRows(p.progRows);
  let pn = nextFreeRow(progIdx);
  const progWrites = [];
  const prog = function (stage, mgr) { progWrites.push({ range: 'A' + pn + ':G' + pn, values: [year, month, team, stage, mgr || '', who, at] }); pn++; };
  if (first || changedAny) prog(first ? ST_UPLOAD : ST_REUPLOAD, '');
  reopen.forEach(function (m) { prog(ST_REOPEN, m); });
  if (finalUndone) prog(ST_UNFINAL, '');
  const linkIdx = indexRows(p.linkRows);
  let ln = nextFreeRow(linkIdx);
  const linkWrites = linkNew.map(function (l) { const w = { range: 'A' + ln + ':E' + ln, values: [l[0], l[1], l[2], who, at] }; ln++; return w; });
  const base = { year: year, month: month, team: team, unlinked: unlinked, weeklyNames: weeklyNames, diff: diff, reopen: reopen, finalUndone: finalUndone, first: first,
    changedAny: changedAny, warnings: warnings, unclosedTotal: items.reduce(function (s, it) { return s + it.unclosed; }, 0) };
  return Object.assign({ ok: true, writes: writes, linkWrites: linkWrites, progWrites: progWrites }, base);
}

// 화면 자료. p = { year, month, team, customers, planRows, confRows, progRows, minNote, me(이름), scope:'all'|'mine' }
// 묶음 = 주간 고객사 순서(사용 끔이어도 실적이 있으면 보임) + 주간 고객사에 없는 묶음(새 고객사로 따로)은 뒤. 담당·사무소는 돌려주지 않음(mine 표시만)
function buildView(p) {
  const year = p.year, month = p.month, team = p.team;
  const rows = confRowsOf(p.confRows, year, month, team), st = stateOf(p.progRows, year, month, team), nm = noteMap(p.noteRows, year, month, team);
  const plan = {};
  (p.planRows || []).forEach(function (r) {
    if (ws.num(r && r[0]) !== year || ws.normTeam(r[1]) !== team) return;
    plan[cell(r[2])] = { sales: ws.num(r[3 + (month - 1) * 3]), profit: ws.num(r[4 + (month - 1) * 3]) };
  });
  const groups = [], byName = {};
  function group(name, active) {
    if (byName[name]) return byName[name];
    const pl = plan[name] || { sales: null, profit: null };
    const g = { name: name, planSales: pl.sales, planProfit: pl.profit, sales: 0, profit: 0, subs: [], active: active, note: nm[name] ? nm[name].note : '' }; // 묶음 비고
    byName[name] = g; groups.push(g); return g;
  }
  const wc = weeklyCustomers(p.customers, team, month);
  wc.forEach(function (c) { group(c.name, c.active); });
  const me = cell(p.me), loose = { name: UNLINKED_GROUP, planSales: null, planProfit: null, sales: 0, profit: 0, subs: [], active: true, unlinked: true }; // 연결 안 된 고객사 = 맨 아래 묶음
  rows.forEach(function (r) {
    const g = r.weekly ? group(r.weekly, true) : loose;
    const profit = r.profit === null ? r.sysProfit : r.profit;
    g.subs.push({ name: r.name, office: r.office, sales: r.sales, sysProfit: r.sysProfit, profit: profit, edited: r.profit !== null && r.profit !== r.sysProfit,
      unclosed: r.unclosed, recheck: r.recheck, reason: r.profit !== null && r.profit !== r.sysProfit ? r.note : '', memo: r.profit !== null && r.profit !== r.sysProfit ? '' : r.note, /* memo = 이익 안 고친 줄의 비고(2026-12-15) */ mine: !!me && r.manager === me, done: !p.twoStep && !!st.confirmed[r.manager], manager: p.withNames ? r.manager : undefined }); // 담당 이름은 팀장·관리자 화면(담당 정하기)에만
    g.sales += r.sales; g.profit += profit;
  });
  if (loose.subs.length) groups.push(loose);
  let out = groups.filter(function (g) { return g.subs.length || g.active; });
  if (p.scope === 'mine') out = out.filter(function (g) { return g.subs.some(function (s) { return s.mine; }); }).map(function (g) {
    const subs = g.subs.filter(function (s) { return s.mine; });
    return Object.assign({}, g, { subs: subs, sales: subs.reduce(function (a, s) { return a + s.sales; }, 0), profit: subs.reduce(function (a, s) { return a + s.profit; }, 0) });
  });
  out.forEach(function (g) { delete g.active; });
  const total = { planSales: 0, planProfit: 0, sales: 0, profit: 0 };
  out.forEach(function (g) { total.planSales += g.planSales || 0; total.planProfit += g.planProfit || 0; total.sales += g.sales; total.profit += g.profit; });
  const managers = p.twoStep ? [] : managersIn(rows).map(function (m) { const c = st.confirmed[m]; return { name: m, done: !!c, at: c ? c.at : '' }; }); // 2026-12-01 2단계 팀 = 담당 확정 없음
  return { year: year, month: month, team: team, uploaded: st.uploaded || rows.length > 0, final: st.final ? { at: st.final.at, by: st.final.by } : null, // by = 최종 확정한 사람 메일(index.js가 이름으로 바꿔 보냄)
    lastUpload: st.lastUpload ? { at: st.lastUpload.at } : null, groups: out, total: total, managers: managers, minNote: p.minNote,
    twoStep: !!p.twoStep, myDone: !p.twoStep && !!me && !!st.confirmed[me], unclosedTotal: rows.reduce(function (a, r) { return a + r.unclosed; }, 0),
    unlinked: rows.filter(function (r) { return !r.weekly; }).map(function (r) { return { name: r.name, sales: r.sales }; }),
    weeklyNames: p.withNames ? wc.map(function (c) { return c.name; }) : undefined, // 연결 고르기 목록(팀장·관리자 화면만)
    mgrChoices: p.withNames ? mgrChoices_(p, rows, team) : undefined, teamManagers: p.withNames ? teamMgrNames_(p, team) : undefined };
}
// 담당 정하기(팀장·관리자 화면): 사무소 담당이 2명 이상인데 아직 고르지 않은 고객사 — 후보 = 그 사무소 담당
function mgrChoices_(p, rows, team) {
  const people = peopleOf(p.userRows), tm = teamManagers(people, team), fm = mgrMap(p.mgrRows, team), out = [];
  rows.forEach(function (r) {
    if (fm[r.name]) return;
    const c = tm.filter(function (u) { return r.office && u.office === r.office; }).map(function (u) { return u.name; });
    if (c.length >= 2 && c.indexOf(r.manager) < 0) out.push({ name: r.name, office: r.office, manager: r.manager, candidates: c });
  });
  return out;
}
function teamMgrNames_(p, team) { const people = peopleOf(p.userRows), lead = leadOf(people, team), out = teamManagers(people, team).map(function (u) { return u.name; }); if (lead && out.indexOf(lead.name) < 0) out.push(lead.name); return out; }
// 그 연도·팀에 올린 달 목록(작은 달부터)
function monthsOf(confRows, year, team) {
  const out = [];
  (confRows || []).forEach(function (r) { const m = ws.num(r && r[1]); if (ws.num(r && r[0]) === year && cfTeam(r && r[2]) === team && cell(r[3]) && m >= 1 && m <= 12 && out.indexOf(m) < 0) out.push(m); });
  return out.sort(function (a, b) { return a - b; });
}

// 담당 [저장]: 이익(수정)·묶음 비고. p = { year, month, team, edits:[{ name, profit }], notes:[{ group, note }], confRows, progRows, noteRows, me, isAdmin, isLead, who, nowMs }
// profit: 빈칸 = 시스템 값으로 되돌림(고친 값 지움), 시스템 값과 같아도 지움. 매출 칸을 보내면 거절(SALES_LOCKED)
// 비고(2026-11-25 재홍님 — 묶음마다 1줄, 탭 실적-확정비고): 그 묶음에 고객사가 있는 담당·그 팀 팀장(isLead)·관리자.
//   그 묶음 담당 중 [확정]한 사람이 있으면 거절(GROUP_DONE). 있던 줄은 고치고 없으면 새 줄.
// 2026-12-14 재홍님: 고객사별 edits[].note = 'MP 불일치 사유'(실적-확정 K열) — 2026-12-15부터 이익 안 고친 줄도 '비고'로 받음
//   이익을 시스템 값으로 되돌려도 K칸 글은 지우지 않음(11/25 전 옛 고객사별 비고 보호 — 화면·출력엔 고친 줄일 때만 보임). 글자 수(minNote 이상)는 [확정]·[최종 확정]에서 봄(REASON_SHORT)
function planEdit(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  const rows = confRowsOf(p.confRows, year, month, team), st = stateOf(p.progRows, year, month, team);
  if (!rows.length) return { ok: false, error: 'NO_DATA' };
  if (st.final) return { ok: false, error: 'FINAL_DONE' };
  const edits = Array.isArray(p.edits) ? p.edits : [], notes = Array.isArray(p.notes) ? p.notes : [];
  if (!edits.length && !notes.length) return { ok: false, error: 'NO_CHANGES' };
  const by = {}; rows.forEach(function (r) { by[r.name] = r; });
  const me = cell(p.me), seen = {}, gseen = {}, who = lcs(p.who), at = ws.seoulStamp(p.nowMs), writes = [], noteWrites = [], clear = {};
  const minNote = Number(p.minNote) || 0, shortWhy = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i] || {}, name = cell(e.name), r = by[name];
    if (!r) return { ok: false, error: 'UNKNOWN_CUSTOMER', field: name };
    if (seen[name]) return { ok: false, error: 'DUPLICATE_CUSTOMER', field: name };
    seen[name] = true;
    if ('sales' in e) return { ok: false, error: 'SALES_LOCKED', field: name };
    if (p.twoStep) { if (!p.isAdmin && !p.isLead) return { ok: false, error: 'MODE_2STEP', field: name }; } // 2026-12-01 2단계 팀: 팀장·관리자만, 담당 확정 없음
    else {
      // 2026-12-15 재홍님: 담당이 [확정]한 줄은 최종 확정 전이면 그 팀 팀장·관리자가 고칠 수 있음(화면 [수정] 버튼, 담당 확정은 그대로).
      //   팀장이 남의 줄을 고칠 수 있는 건 그 담당이 확정한 뒤만(확정 전 줄은 예전처럼 담당·관리자만)
      if (!p.isAdmin && r.manager !== me && !(p.isLead && st.confirmed[r.manager])) return { ok: false, error: 'NOT_MY_CUSTOMER', field: name };
      if (st.confirmed[r.manager] && !p.isAdmin && !p.isLead) return { ok: false, error: 'MY_DONE', field: name };
    }
    let profit = r.profit;
    if ('profit' in e) {
      const n = ws.checkNum(e.profit);
      if (Number.isNaN(n)) return { ok: false, error: 'BAD_NUMBER', field: name };
      profit = n === null || n === r.sysProfit ? null : n;
    }
    let note = r.note;
    if ('note' in e) {
      note = cell(e.note);
      if (note.length > NOTE_MAX) return { ok: false, error: 'NOTE_TOO_LONG', field: name };
      // 2026-12-15 재홍님: 이익을 안 고친 줄도 비고를 쓸 수 있음(팀장·관리자 [입력]) — 이익을 고친 줄이면 그 글이 'MP 불일치 사유'(10자 이상), 아니면 그냥 '비고'(글자 수 제한 없음)
    }
    if (profit === r.profit && note === r.note && !r.recheck) continue;
    if (profit !== null && noteLen(note) < minNote) { shortWhy.push(name); continue; } // 2026-12-14 재홍님: 이익을 고쳐 저장하는 줄은 MP 불일치 사유 minNote자 이상이어야 저장(확정 전에만 막던 것을 저장부터)
    writes.push({ range: 'J' + r.row + ':K' + r.row, values: [profit === null ? '' : profit, note] }, { range: 'M' + r.row + ':O' + r.row, values: [who, at, ''] }); clear[r.row] = true; // 저장하면 '다시확인' 표시 지움
  }
  if (shortWhy.length) return { ok: false, error: 'REASON_SHORT', min: minNote, names: shortWhy };
  const nm = noteMap(p.noteRows, year, month, team);
  let nn = nextFreeRow(indexRows(p.noteRows));
  for (let i = 0; i < notes.length; i++) {
    const e = notes[i] || {}, g = cell(e.group), gr = g ? rows.filter(function (r) { return r.weekly === g; }) : [];
    if (!gr.length) return { ok: false, error: 'UNKNOWN_GROUP', field: g };
    if (gseen[g]) return { ok: false, error: 'DUPLICATE_CUSTOMER', field: g };
    gseen[g] = true;
    if (p.twoStep && !p.isAdmin && !p.isLead) return { ok: false, error: 'MODE_2STEP', field: g };
    if (!p.isAdmin && !p.isLead && !gr.some(function (r) { return r.manager === me; })) return { ok: false, error: 'NOT_MY_CUSTOMER', field: g };
    if (!p.twoStep && !p.isAdmin && !p.isLead && gr.some(function (r) { return st.confirmed[r.manager]; })) return { ok: false, error: 'GROUP_DONE', field: g }; // 2026-12-15 팀장·관리자는 담당 확정 뒤에도
    const note = cell(e.note);
    if (note.length > NOTE_MAX) return { ok: false, error: 'NOTE_TOO_LONG', field: g };
    const old = nm[g];
    if (!(old ? old.note === note : note === '')) {
      const row = old ? old.row : nn++;
      noteWrites.push({ range: 'A' + row + ':G' + row, values: [year, month, team, g, note, who, at] });
    }
    gr.forEach(function (r) { if (r.recheck && !clear[r.row]) { writes.push({ range: 'O' + r.row, values: [''] }); clear[r.row] = true; } }); // 묶음 비고 저장 = 확인함 → '다시확인' 표시 지움
  }
  return { ok: true, writes: writes, noteWrites: noteWrites, rows: Object.keys(clear).length, notes: noteWrites.length };
}

// [확정] / [확정 취소] / [최종 확정]. p = { year, month, team, confRows, progRows, manager(누구의 확정인지), minNote, isAdmin, who, nowMs }
function progRow_(p, team, stage, mgr) {
  const row = nextFreeRow(indexRows(p.progRows));
  return { range: 'A' + row + ':G' + row, values: [Number(p.year), Number(p.month), team, stage, mgr || '', lcs(p.who), ws.seoulStamp(p.nowMs)] };
}
// 2026-12-14: 이익을 고친 줄 중 시스템 불일치 사유(K열)가 minNote자 미만인 고객사 이름
function shortReasons_(rows, min) { return rows.filter(function (r) { return r.profit !== null && r.profit !== r.sysProfit && noteLen(r.note) < min; }).map(function (r) { return r.name; }); }
function planConfirm(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team), mgr = cell(p.manager);
  const rows = confRowsOf(p.confRows, year, month, team), st = stateOf(p.progRows, year, month, team);
  if (!rows.length) return { ok: false, error: 'NO_DATA' };
  if (st.final) return { ok: false, error: 'FINAL_DONE' };
  if (p.twoStep) return { ok: false, error: 'MODE_2STEP' };
  const mine = rows.filter(function (r) { return r.manager === mgr; });
  if (!mgr || !mine.length) return { ok: false, error: 'NO_ROWS' };
  if (st.confirmed[mgr]) return { ok: false, error: 'ALREADY_DONE' };
  const min = Number(p.minNote) || 0, nm = noteMap(p.noteRows, year, month, team), gs = []; // 2026-11-25: 내 고객사가 들어 있는 묶음의 비고만 봄(연결 안 된 고객사는 비고 없음)
  mine.forEach(function (r) { if (r.weekly && gs.indexOf(r.weekly) < 0) gs.push(r.weekly); });
  const short = gs.filter(function (g) { return noteLen(nm[g] ? nm[g].note : '') < min; });
  if (short.length) return { ok: false, error: 'NOTE_SHORT', min: min, names: short };
  const why = shortReasons_(mine, min);
  if (why.length) return { ok: false, error: 'REASON_SHORT', min: min, names: why };
  return { ok: true, write: progRow_(p, team, ST_CONFIRM, mgr) };
}
function planCancel(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team), mgr = cell(p.manager);
  const st = stateOf(p.progRows, year, month, team);
  if (st.final) return { ok: false, error: 'FINAL_DONE' };
  if (!mgr || !st.confirmed[mgr]) return { ok: false, error: 'NOT_DONE' };
  return { ok: true, write: progRow_(p, team, ST_CANCEL, mgr) };
}
function planFinal(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  const rows = confRowsOf(p.confRows, year, month, team), st = stateOf(p.progRows, year, month, team);
  if (!rows.length) return { ok: false, error: 'NO_DATA' };
  if (st.final) return { ok: false, error: 'FINAL_DONE' };
  const left = p.twoStep ? [] : managersIn(rows).filter(function (m) { return !st.confirmed[m]; });
  if (left.length) return { ok: false, error: 'MANAGERS_NOT_DONE', names: left };
  const loose = rows.filter(function (r) { return !r.weekly; }).map(function (r) { return r.name; });
  if (loose.length) return { ok: false, error: 'UNLINKED_LEFT', names: loose };
  if (p.twoStep) { // 2026-12-01 2단계 팀: 담당 [확정]이 보던 묶음 비고 글자 수를 최종 확정에서 봄 · 담당 없음 검사 안 함
    const min = Number(p.minNote) || 0, nm = noteMap(p.noteRows, year, month, team), gs = [];
    rows.forEach(function (r) { if (r.weekly && gs.indexOf(r.weekly) < 0) gs.push(r.weekly); });
    const short = gs.filter(function (g) { return noteLen(nm[g] ? nm[g].note : '') < min; });
    if (short.length) return { ok: false, error: 'NOTE_SHORT', min: min, names: short };
    const why = shortReasons_(rows, min);
    if (why.length) return { ok: false, error: 'REASON_SHORT', min: min, names: why };
    return { ok: true, write: progRow_(p, team, ST_FINAL, '') };
  }
  const why3 = shortReasons_(rows, Number(p.minNote) || 0); // 2026-12-14: 3단계도 최종 확정 때 한 번 더(관리자가 담당 확정 뒤 이익을 고친 경우)
  if (why3.length) return { ok: false, error: 'REASON_SHORT', min: Number(p.minNote) || 0, names: why3 };
  if (rows.some(function (r) { return !r.manager; })) return { ok: false, error: 'NO_MANAGER', names: rows.filter(function (r) { return !r.manager; }).map(function (r) { return r.name; }) };
  return { ok: true, write: progRow_(p, team, ST_FINAL, '') };
}
// 2026-11-30 재홍님: [최종 확정 취소] — 그 팀 팀장·관리자(index.js 권한은 cfFinal과 같음). 진행 탭에 '최종 확정 풀림' 한 줄만(담당 확정은 그대로)
function planUnfinal(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  const rows = confRowsOf(p.confRows, year, month, team), st = stateOf(p.progRows, year, month, team);
  if (!rows.length) return { ok: false, error: 'NO_DATA' };
  if (!st.final) return { ok: false, error: 'NOT_FINAL' };
  return { ok: true, write: progRow_(p, team, ST_UNFINAL, '') };
}

// 고객사 연결·연결 고치기(그 팀 팀장·관리자, 2026-11-25 재홍님). p = { year, month(보고 있는 달), team, links:{ 시스템구매사명: 주간고객사명 }, confRows, linkRows, progRows, customers, who, nowMs }
// - 주간고객사명 = 보고 있는 달의 주간 고객사 이름, 또는 시스템 이름 그대로(새 고객사로 따로)
// - 적용: 연결 탭 새 줄(아래 줄이 이김 → 다음 달부터 자동) + 같은 해·같은 팀에서 **최종 확정 전인 모든 달**의 그 고객사 줄 E칸
//   (최종 확정된 달은 확정된 그대로 둠 — 2026-11-25 재홍님 "확정된 달은 일단 그대로")
function planLink(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  if (!confRowsOf(p.confRows, year, month, team).length) return { ok: false, error: 'NO_DATA' };
  const names = weeklyCustomers(p.customers, team, month).map(function (c) { return c.name; });
  const keys = Object.keys(p.links || {});
  if (!keys.length) return { ok: false, error: 'NO_CHANGES' };
  const lm = linkMap(p.linkRows, team), months = monthsOf(p.confRows, year, team);
  const open = months.filter(function (m) { return !stateOf(p.progRows, year, m, team).final; }), kept = months.filter(function (m) { return open.indexOf(m) < 0; });
  const rowsByMonth = {}; open.forEach(function (m) { rowsByMonth[m] = confRowsOf(p.confRows, year, m, team); });
  const who = lcs(p.who), at = ws.seoulStamp(p.nowMs), writes = [], linkWrites = [], touched = {};
  let ln = nextFreeRow(indexRows(p.linkRows));
  for (let i = 0; i < keys.length; i++) {
    const sys = cell(keys[i]), w = cell(p.links[keys[i]]);
    if (!sys) return { ok: false, error: 'UNKNOWN_CUSTOMER', field: sys };
    if (!w || (w !== sys && names.indexOf(w) < 0)) return { ok: false, error: 'BAD_LINK', field: sys };
    if (!months.some(function (m) { return confRowsOf(p.confRows, year, m, team).some(function (r) { return r.name === sys; }); })) return { ok: false, error: 'UNKNOWN_CUSTOMER', field: sys };
    if (lm[sys] !== w) { linkWrites.push({ range: 'A' + ln + ':E' + ln, values: [sys, team, w, who, at] }); ln++; }
    open.forEach(function (m) {
      const r = rowsByMonth[m].find(function (x) { return x.name === sys; });
      if (r && r.weekly !== w) { writes.push({ range: 'E' + r.row, values: [w] }); touched[m] = (touched[m] || 0) + 1; }
    });
  }
  return { ok: true, writes: writes, linkWrites: linkWrites, months: Object.keys(touched).map(Number).sort(function (a, b) { return a - b; }), kept: kept };
}
// 담당 정하기·고치기(그 팀 팀장·관리자, 2026-11-25). p = { year, month, team, picks:{ 시스템구매사명: 담당 }, confRows, progRows, mgrRows, userRows, who, nowMs }
// 담당 = 그 팀 활성 '담당' 또는 그 팀 팀장. 적용: 실적-담당지정 새 줄(다음 달부터 자동) + 같은 해에서 최종 확정 전인 모든 달의 그 고객사 줄 G칸
// 새 담당이 그 달에 이미 [확정]했으면 그 담당 확정을 다시 엶(실적-확정진행 '확정 다시 열림') — 새로 받은 고객사를 보고 다시 확정하도록
function planAssign(p) {
  const year = Number(p.year), month = Number(p.month), team = cfTeam(p.team);
  if (!confRowsOf(p.confRows, year, month, team).length) return { ok: false, error: 'NO_DATA' };
  const keys = Object.keys(p.picks || {});
  if (!keys.length) return { ok: false, error: 'NO_CHANGES' };
  const ok = teamMgrNames_(p, team), fm = mgrMap(p.mgrRows, team), months = monthsOf(p.confRows, year, team);
  const open = months.filter(function (m) { return !stateOf(p.progRows, year, m, team).final; }), kept = months.filter(function (m) { return open.indexOf(m) < 0; });
  const who = lcs(p.who), at = ws.seoulStamp(p.nowMs), writes = [], mgrWrites = [], progWrites = [], touched = {}, reopened = {};
  let mn = nextFreeRow(indexRows(p.mgrRows)), pn = nextFreeRow(indexRows(p.progRows));
  for (let i = 0; i < keys.length; i++) {
    const sys = cell(keys[i]), m = cell(p.picks[keys[i]]);
    if (!m || ok.indexOf(m) < 0) return { ok: false, error: 'BAD_MANAGER', field: sys };
    if (!months.some(function (mm) { return confRowsOf(p.confRows, year, mm, team).some(function (r) { return r.name === sys; }); })) return { ok: false, error: 'UNKNOWN_CUSTOMER', field: sys };
    if (fm[sys] !== m) { mgrWrites.push({ range: 'A' + mn + ':E' + mn, values: [sys, team, m, who, at] }); mn++; }
    open.forEach(function (mm) {
      const r = confRowsOf(p.confRows, year, mm, team).find(function (x) { return x.name === sys; });
      if (!r || r.manager === m) return;
      writes.push({ range: 'G' + r.row, values: [m] }); touched[mm] = true;
      const key = mm + '/' + m;
      if (stateOf(p.progRows, year, mm, team).confirmed[m] && !reopened[key]) { reopened[key] = true; progWrites.push({ range: 'A' + pn + ':G' + pn, values: [year, mm, team, ST_REOPEN, m, who, at] }); pn++; }
    });
  }
  return { ok: true, writes: writes, mgrWrites: mgrWrites, progWrites: progWrites, months: Object.keys(touched).map(Number).sort(function (a, b) { return a - b; }), kept: kept,
    reopened: Object.keys(reopened) };
}
const UNLINKED_GROUP = '연결 안 된 고객사';

module.exports = {
  TAB_LINK, TAB_CONF, TAB_CPROG, CF_TABS, CF_HEADERS, CONF_COLS, LINK_COLS, CPROG_COLS,
  ST_UPLOAD, ST_REUPLOAD, ST_CONFIRM, ST_CANCEL, ST_REOPEN, ST_FINAL, ST_UNFINAL,
  TAB_MGR, mgrMap, planAssign, teamManagers, TAB_NOTE, noteMap,
  cfTeam, checkHeaders, peopleOf, leadOf, assign, weeklyCustomers, linkMap, stateOf, confRowsOf, managersIn,
  planUpload, buildView, monthsOf, planEdit, planConfirm, planCancel, planFinal, planUnfinal, noteLen, planLink, UNLINKED_GROUP
};
