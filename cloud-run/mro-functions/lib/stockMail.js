// cloud-run/mro-functions/lib/stockMail.js
// 재고·선매출 3단계 알림 메일 (2026-12-07 재홍님 결정). 순수 함수 — 시트·Firestore·메일 서버 접근 없음(index.js runStockMail_가 입출력).
// - 올림 메일: 회계 파일을 올리면 그 팀 답변할 품목이 있는 사람 + 그 팀 팀장(팀장이 없으면 관리자). 다시 올리면 같은 사람에게 '다시 올림'
// - 독촉 메일: 기한(마지막 올린 날 + 실적-설정 재고선매출답변기한일) 전날·당일 아침 9시 이후 첫 매시 실행 — 아직 [입력 완료] 전인 답변자에게만
// - 모두 완료 메일: 그 팀 답변자가 모두 [입력 완료]하면 그 팀 팀장(없으면 관리자)에게 '[최종 확정] 해 주세요'
// - 언제: 올림·모두 완료는 확정 실적 메일처럼 실적-설정 결과메일대기분이 지난 뒤 첫 매시 실행(issueMailBatchTest — 회사 메일 비밀번호가 그 함수에만 연결)
//   보낼 때 시트를 다시 읽어 지금 상태로 판단(최종 확정됐거나 완료가 취소됐으면 안 보냄)
// - 끄기: 실적-설정 메일사용 = FALSE (주간·확정 실적 메일과 같은 스위치)
// - 메일에는 금액을 넣지 않음 — 건수·기한·할 일만, 숫자는 앱에서
const ws = require('./weeklySales');
const sp = require('./stockPresales');

const COLL = 'stockPresalesMails'; // Firestore: {종류}_{연월}_{팀} 문서 1개
const KIND_UPLOAD = 'upload', KIND_DONE = 'alldone', KIND_REMIND = 'remind';
const REMIND_HOUR = 9; // 독촉 메일은 아침 9시 이후 첫 실행
const FOOTER = '이 메일은 MRO 워크허브에서 자동으로 보냈어요.';

function cell(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function docId(kind, ym, team) { return kind + '_' + ym + '_' + team; }
function teamLabel(team) { return team === '본사' ? team : team + '팀'; }
function monthOf(ym) { return Number(String(ym).slice(5, 7)); }

// 올린 뒤 기록. prev = 그 문서(없으면 null). 아직 안 보낸 메일(pending)이 있으면 '처음 올림'을 이어 받고 기다림은 새로 시작
function uploadRecord(prev, ym, team, year, first, nowMs) {
  const pending = !!prev && prev.status === 'pending';
  return { kind: KIND_UPLOAD, ym: ym, team: team, year: year, first: !!first || (pending && !!prev.first), atMs: nowMs, status: 'pending', sentTo: [] };
}
// 독촉 기록: 올릴 때마다 새로(보낸 날 목록 초기화 — 기한이 다시 계산됨)
function remindRecord(ym, team, year, nowMs) { return { kind: KIND_REMIND, ym: ym, team: team, year: year, atMs: nowMs, status: 'active', sentDays: [] }; }
// 모두 완료 기록
function doneRecord(ym, team, year, nowMs) { return { kind: KIND_DONE, ym: ym, team: team, year: year, atMs: nowMs, status: 'pending', sentTo: [] }; }

// 기한 날짜 'YYYY-MM-DD' = 올린 날 + 기한일 (화면 spDueText_와 같은 계산)
// 2026-12-07 재홍님: 기한은 쉬는 날(토·일 + 실적-설정 '재고선매출쉬는날'에 적은 공휴일)을 빼고 셈 — 올린 날은 안 세고, 그다음 근무일부터 1일째
// hol = ['YYYY-MM-DD', …] (설정에 없으면 빈 목록 → 공휴일은 평일처럼 셈)
function addDays(ymd, n) { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function isOff(ymd, hol) { const w = new Date(ymd + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6 || (hol || []).indexOf(ymd) >= 0; }
function addBizDays(ymd, n, hol) { let d = ymd, left = n; while (left > 0) { d = addDays(d, 1); if (!isOff(d, hol)) left--; } return d; }
function prevBizDay(ymd, hol) { let d = addDays(ymd, -1); while (isOff(d, hol)) d = addDays(d, -1); return d; }
function dueDate(upStamp, days, hol) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(cell(upStamp)); if (!m) return '';
  return addBizDays(m[1] + '-' + m[2] + '-' + m[3], Number(days) || sp.DUE_DEFAULT, hol);
}
function dueLabel(ymd) { if (!ymd) return ''; const d = new Date(ymd + 'T00:00:00Z'); return ymd.slice(5, 7) + '/' + ymd.slice(8, 10) + '(' + '일월화수목금토'[d.getUTCDay()] + ')'; }
// 독촉: 오늘이 기한 직전 근무일·당일이고 9시 지났고 오늘 아직 안 보냈으면 { day, when:'내일'|'다음 주'|''|'오늘' }. 기한이 지났으면 { close:true }
// (기한이 월요일이면 직전 근무일 = 금요일 → '다음 주' · 중간에 공휴일이 끼면 '' → "기한이 12/24(목)이에요" · 쉬는 날엔 안 보냄)
function remindToday(doc, nowMs, due, hol) {
  if (!due) return null;
  const today = ws.seoulStamp(nowMs).slice(0, 10);
  if (today > due) return { close: true };
  const pre = prevBizDay(due, hol), when = today === due ? '오늘' : (today === pre ? (addDays(today, 1) === due ? '내일' : (dayNo_(due) <= dayNo_(today) ? '다음 주' : '')) : null);
  if (when === null || ws.seoulHour(nowMs) < REMIND_HOUR || (doc.sentDays || []).indexOf(today) >= 0) return null;
  return { day: today, when: when };
}
function dayNo_(ymd) { const w = new Date(ymd + 'T00:00:00Z').getUTCDay(); return w === 0 ? 7 : w; } // 월=1 … 일=7 (같은 주인지 보려고)
function due(doc, nowMs, settings) { return ws.resultDue(Number(doc.atMs), nowMs, settings); }

function mailable_(u) { return !!u && u.active && /@nkmro\.com$/.test(String(u.email || '')); }
function leadsOf_(people, team) { return (people || []).filter(function (u) { return u.active && u.role === '팀장' && (u.teams && u.teams.length ? u.teams : [u.team]).indexOf(team) >= 0 && mailable_(u); }); }

// 보낼 때의 한 건. p = { doc, items(buildView items — it.who·kind·ans), status(answerStatus), final, people, adminEmail, dueYmd, remind }
// 반환 { skip?: 이유, recipients: [{ email, name, kind:'mgr'|'lead'|'admin', mine?: { stock, pre, left } }], info }
function buildJob(p) {
  const d = p.doc, team = d.team, items = p.items || [], status = p.status || [];
  const count = function (list) { return { stock: list.filter(function (it) { return it.kind === sp.KIND_STOCK; }).length, pre: list.filter(function (it) { return it.kind === sp.KIND_PRE; }).length,
    left: list.filter(function (it) { return !sp.answered(it.ans, d.ym, it.kind); }).length }; };
  const mineOf = function (name) { return count(items.filter(function (it) { return it.who === name; })); };
  const info = { ym: d.ym, year: d.year, month: monthOf(d.ym), team: team, kind: d.kind, first: !!d.first, due: dueLabel(p.dueYmd), when: p.remind ? p.remind.when : '',
    total: count(items), people: status.length, done: status.filter(function (m) { return m.done; }).map(function (m) { return { name: m.name, at: m.at || '' }; }) };
  if (!items.length) return { skip: 'NO_DATA', recipients: [], info: info };
  if (p.final) return { skip: 'ALREADY_FINAL', recipients: [], info: info };
  const out = [], seen = {}, leads = leadsOf_(p.people, team), leadEmails = {};
  leads.forEach(function (u) { leadEmails[u.email] = true; });
  const admin = (p.people || []).find(function (u) { return u.email === cell(p.adminEmail).toLowerCase(); });
  const add = function (u, kind, extra) { if (!mailable_(u) || seen[u.email]) return; seen[u.email] = true; out.push(Object.assign({ email: u.email, name: u.name, kind: kind }, extra || {})); };
  if (d.kind === KIND_DONE) {
    if (!sp.allDone(status)) return { skip: 'NOT_ALL_DONE', recipients: [], info: info };
    leads.forEach(function (u) { add(u, 'lead'); });
    if (!out.length && admin) add(admin, 'admin');
    return { recipients: out, info: info };
  }
  if (d.kind === KIND_REMIND) { // 아직 [입력 완료] 전인 답변자만(팀장 몫이면 팀장도 — 담당과 같은 메일)
    if (sp.allDone(status)) return { skip: 'ALL_DONE', recipients: [], info: info };
    status.filter(function (m) { return !m.done && m.n; }).forEach(function (m) { add(sp.personOf(p.people, m.name, team), 'mgr', { mine: mineOf(m.name) }); });
    if (!out.length) return { skip: 'NO_ONE_LEFT', recipients: [], info: info };
    return { recipients: out, info: info };
  }
  // 올림: 답변할 품목이 있는 사람(팀장이면 팀장용 한 통) → 팀장 → 팀장이 없으면 관리자
  status.filter(function (m) { return m.n; }).forEach(function (m) { const u = sp.personOf(p.people, m.name, team); if (u && !leadEmails[u.email]) add(u, 'mgr', { mine: mineOf(m.name) }); });
  leads.forEach(function (u) { add(u, 'lead', { mine: mineOf(u.name) }); });
  if (!leads.length && admin) add(admin, 'admin');
  return { recipients: out, info: info };
}

// 메일 한 통의 글자(perfCloseMail.buildText·buildHtml 틀). r = buildJob().recipients 한 사람
function mailParts(info, r, appUrl) {
  const label = teamLabel(info.team), title = info.month + '월 재고·선매출';
  const link = appUrl + '?view=stock&team=' + encodeURIComponent(info.team) + '&ym=' + encodeURIComponent(info.ym);
  const hello = r.kind === 'lead' ? (r.name ? r.name + ' 팀장님,' : '팀장님,') : (r.name ? r.name + '님,' : '');
  const proxy = r.kind === 'admin' ? ['(' + label + '은 팀장 계정이 없어 관리자에게 보냈어요.)'] : [];
  const mine = r.mine || { stock: 0, pre: 0, left: 0 };
  const mineLine = '· 내 품목: 재고 ' + mine.stock + '건 · 선매출 ' + mine.pre + '건';
  const base = { to: r.email, button: '재고·선매출 열기', link: link, footer: FOOTER, hello: hello };
  if (info.kind === KIND_DONE) return Object.assign(base, {
    subject: '[MRO 워크허브] ' + title + ' 담당 모두 입력 완료 — 최종 확정해 주세요 (' + label + ')',
    lines: [label + ' 답변자 ' + info.people + '명이 ' + title + ' 답변을 모두 [입력 완료]했어요.'].concat(proxy),
    period: { title: null, lines: info.done.map(function (c) { return '· ✓ ' + c.name + (c.at ? ' · ' + c.at.slice(5, 16).replace('-', '/') + ' 완료' : ''); })
      .concat(['', '품목 목록에서 처리 예정월·처리 방법을 확인하고 [최종 확정]을 눌러 주세요. 최종 확정하면 답변이 잠기고 임원 화면에 알려요.']) } });
  if (info.kind === KIND_REMIND) return Object.assign(base, {
    subject: '[MRO 워크허브] ' + title + ' 답변 기한 ' + [info.when, info.due].filter(Boolean).join(' ') + ' — 아직 [입력 완료] 전이에요 (' + label + ')',
    lines: [title + '(' + label + ') 답변 기한이 ' + [info.when, info.due].filter(Boolean).join(' ') + '이에요. 아직 [입력 완료]를 누르지 않았어요.'],
    period: { title: null, lines: [mineLine, '· 아직 빈 줄: ' + mine.left + '건', '', '빈 줄을 채우고 [입력 완료]를 눌러 주세요. 다 채웠다면 [입력 완료]만 누르면 돼요.'] } });
  const again = !info.first;
  if (r.kind === 'mgr') return Object.assign(base, {
    subject: '[MRO 워크허브] ' + title + (again ? ' 다시 올림 — 새 품목을 확인해 주세요' : ' 답변 요청 — ' + info.due + '까지') + ' (' + label + ')',
    lines: [again ? title + '(' + label + ')을 다시 올렸어요. 이미 적은 답변은 그대로예요.' : title + '(' + label + ') 목록이 올라왔어요. 내 품목의 처리 예정월·처리 방법을 적고 [입력 완료]해 주세요.'],
    period: { title: null, lines: [mineLine].concat(again ? ['· 아직 빈 줄: ' + mine.left + '건'] : [], ['· 기한: ' + info.due, '· 엑셀에서 [처리 예정월 · 처리 방법] 칸을 복사해 붙여넣을 수 있어요.']) } });
  const lines = ['· 팀 전체: 재고 ' + info.total.stock + '건 · 선매출 ' + info.total.pre + '건 · 답변할 사람 ' + info.people + '명'];
  if (mine.stock + mine.pre) lines.push('· 팀장님 몫: ' + (mine.stock + mine.pre) + '건 (구매사담당이 앱에 없으면 팀장님께 와요 — [✎ 내 입력]에서 담당에게 넘길 수 있어요)');
  lines.push('· 기한: ' + info.due, '', '답변자가 모두 [입력 완료]하면 메일로 알려 드려요. 그다음 [최종 확정]을 눌러 주세요.');
  return Object.assign(base, {
    subject: '[MRO 워크허브] ' + title + (again ? ' 다시 올림' : ' 목록이 올라왔어요 — 담당 답변 ' + info.due + '까지') + ' (' + label + ')',
    lines: [again ? title + '(' + label + ')을 다시 올렸어요. 이미 적은 답변은 그대로예요.' : title + '(' + label + ') 목록이 올라왔어요.'].concat(proxy),
    period: { title: null, lines: lines } });
}

module.exports = { COLL, KIND_UPLOAD, KIND_DONE, KIND_REMIND, REMIND_HOUR, docId, uploadRecord, remindRecord, doneRecord, dueDate, addDays, isOff, addBizDays, prevBizDay, dueLabel, remindToday, due, buildJob, mailParts };
