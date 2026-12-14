// cloud-run/mro-functions/lib/salesTodo.js
// 2026-11-30 재홍님: 실적 관리 '팀장 할 일' NEW. 순수 함수 — 시트·Firestore 접근 없음(index.js가 입출력).
// - 주간 실적: 3단계 팀의 담당이 모두 [입력 완료](대신 완료 포함)했는데 아직 [팀 확정] 전 → 그 팀 팀장에게 NEW (지금 주차만)
// - 확정 실적: 그 달 그 팀 담당이 모두 [확정]했는데 아직 [최종 확정] 전 → 그 팀 팀장에게 NEW
// - 확정 실적 담당(2026-12-14): 3단계 팀 · 그 달 고객사가 있는데 아직 [확정] 전 → 그 담당에게 NEW(confirmedInput)
// - 누가 보나: 그 팀을 맡은 활성 팀장(소속·겸임). 팀장이 없으면 관리자(팀 확정 요청 메일과 같은 사람)
// - 언제 꺼지나: 팀 확정·최종 확정(또는 담당 완료 취소·확정 취소·다시 올리기로 조건이 깨짐) — 그 쓰기 직후 index.js가 Firestore 문서를 지움
// - 저장: Firestore salesTodo/{id} 1개 = 할 일 1건. 메뉴 배지는 이 컬렉션만 읽음(시트 안 읽음)
const ws = require('./weeklySales');
const cs = require('./confirmedSales');

const COLL = 'salesTodo';
const WEEKLY_MAX_AGE_MS = 8 * 86400000; // 주간 할 일은 8일 지나면 안 보여 줌(지난 주차는 팀장이 확정할 수 없음 — 관리자만)

function weeklyId(team) { return 'weekly_' + team; }
// 2026-12-07 재고·선매출 3단계: 담당 입력할 것(stockInput, 받는 사람 = 아직 입력 완료 전인 답변자) · 팀장 최종 확정 대기(stockFinal, 받는 사람 = 팀장)
function stockInputId(team, ym) { return 'stockInput_' + team + '_' + ym; }
function stockFinalId(team, ym) { return 'stockFinal_' + team + '_' + ym; }
function confirmedId(team, year, month) { return 'confirmed_' + team + '_' + year + '_' + month; }
// 2026-12-14 재홍님: 확정 실적 담당 NEW(confirmedInput) — 3단계 팀, 그 달 고객사가 있는데 아직 [확정] 전인 담당(최종 확정 전까지)
function confirmedInputId(team, year, month) { return 'confirmedInput_' + team + '_' + year + '_' + month; }

// 그 팀 할 일을 볼 사람(이메일, 소문자). 활성 팀장(맡은 팀) → 없으면 관리자
function recipients(userRows, team, adminEmail) {
  const t = ws.normTeam(team);
  const out = ws.usersOf(userRows).filter(function (u) { return u.active && u.role === '팀장' && (u.teams && u.teams.length ? u.teams : [ws.normTeam(u.team)]).indexOf(t) >= 0; }).map(function (u) { return u.email; });
  return out.length ? out : [String(adminEmail || '').trim().toLowerCase()].filter(Boolean);
}

// 주간: 3단계 · 지금 주차 · 팀 확정 전 · 고객사가 있는 담당이 1명 이상이고 모두 완료
function weeklyOn(p) {
  if (!p.three || !p.isCurrent || p.teamDone) return false;
  const names = Object.keys(p.counts || {}).filter(function (n) { return p.counts[n]; });
  return names.length > 0 && names.every(function (n) { return !!(p.mdone || {})[n]; });
}

// 쓰기 계획을 읽은 줄(2행부터)에 미리 반영한 사본. range = 'A12:G12' · 'J5' 처럼 한 줄(열은 A~Z 한 글자)
function applyWrites(rows, writes) {
  const out = (rows || []).map(function (r) { return (r || []).slice(); });
  (writes || []).forEach(function (w) {
    const m = /^([A-Z])(\d+)/.exec(String(w.range)); if (!m) return;
    const i = Number(m[2]) - 2; while (out.length <= i) out.push([]);
    const r = out[i]; let c = m[1].charCodeAt(0) - 65;
    (w.values || []).forEach(function (v) { r[c++] = v; });
  });
  return out;
}

// 확정: 그 달 그 팀 줄이 있고, 담당이 모두 확정, 최종 확정 전
function confirmedOn(confRows, progRows, year, month, team, twoStep) {
  const rows = cs.confRowsOf(confRows, year, month, team), mgrs = cs.managersIn(rows);
  if (twoStep) return rows.length > 0 && !cs.stateOf(progRows, year, month, team).final; // 2026-12-01 2단계 팀: 올린 뒤 최종 확정 전 = 팀장 할 일
  if (!rows.length || !mgrs.length) return false;
  const st = cs.stateOf(progRows, year, month, team);
  return !st.final && mgrs.every(function (m) { return !!st.confirmed[m]; });
}

// 2026-12-14 확정 실적 담당 NEW 받는 사람(이메일, 소문자): 3단계 팀 · 최종 확정 전 · 고객사가 있는데 아직 [확정] 안 한 담당.
//   담당 이름 → 사용자(활성, 같은 이름이 여럿이면 그 팀 사람 먼저 — confirmedMail.personByName_과 같은 규칙)
function confirmedInputRecipients(confRows, progRows, year, month, team, twoStep, userRows) {
  if (twoStep) return [];
  const rows = cs.confRowsOf(confRows, year, month, team), st = cs.stateOf(progRows, year, month, team);
  if (!rows.length || st.final) return [];
  const people = ws.usersOf(userRows), t = ws.normTeam(team), out = [];
  cs.managersIn(rows).filter(function (m) { return !st.confirmed[m]; }).forEach(function (m) {
    const hits = people.filter(function (u) { return u.active && u.name === m; });
    const u = hits.find(function (x) { return (x.teams && x.teams.length ? x.teams : [ws.normTeam(x.team)]).indexOf(t) >= 0; }) || hits[0];
    const e = u ? String(u.email || '').trim().toLowerCase() : '';
    if (e && out.indexOf(e) < 0) out.push(e);
  });
  return out;
}

// 메뉴 배지용: Firestore 문서들 → 화면에 보낼 목록(지난 주간 할 일은 뺌). docs = [{ id, data }]
function forBadge(docs, nowMs) {
  return (docs || []).map(function (d) { return Object.assign({ id: d.id }, d.data); }).filter(function (x) {
    if (x.kind === 'weekly') return nowMs - Number(x.markedAt || 0) < WEEKLY_MAX_AGE_MS;
    return x.kind === 'confirmed' || x.kind === 'confirmedInput' || x.kind === 'stockInput' || x.kind === 'stockFinal';
  }).map(function (x) {
    if (x.kind === 'stockInput' || x.kind === 'stockFinal') return { kind: x.kind, team: x.team, ym: x.ym };
    if (x.kind === 'confirmedInput') return { kind: 'confirmedInput', team: x.team, year: x.year, month: x.month };
    return x.kind === 'weekly' ? { kind: 'weekly', team: x.team, year: x.year, month: x.month, label: x.label || '' } : { kind: 'confirmed', team: x.team, year: x.year, month: x.month };
  });
}

module.exports = { COLL, WEEKLY_MAX_AGE_MS, weeklyId, confirmedId, confirmedInputId, confirmedInputRecipients, stockInputId, stockFinalId, recipients, weeklyOn, applyWrites, confirmedOn, forBadge };
