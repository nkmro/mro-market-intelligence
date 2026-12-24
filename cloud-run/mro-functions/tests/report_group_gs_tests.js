// 2026-12-23 시황 리포트 4-다 — Apps Script(Code.gs) 쪽 담당 묶음·보기 전용이 Cloud Run(feedEngine.js)과 같은지 (가짜 값만)
const fs = require('fs'), path = require('path'), vm = require('vm');
const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
const F = require('../lib/feedEngine');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } }
function extractFn(name) {
  const start = code.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('Code.gs에서 못 찾음: ' + name);
  const rest = code.slice(start + 1);
  const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|\/\/ ─────|const [A-Z_]+ =)/);
  return m < 0 ? rest : rest.slice(0, m + 1);
}
const SER = d => Date.UTC(2026, 11, d) / 86400000 + 25569 - 9 / 24;
const DAYISO = s => new Date(Math.round((s - 25569 + 9 / 24) * 86400000)).toISOString();
const RAW = [['RM008', '폴리에틸렌', 'PE', '활성', 1, '나프타', '수지', 'AI제안', 'LLDPE']];
const IT = (id, mgr, team, mat, st) => [id, mgr, team, mat, st || '활성'];
const ROWS = [IT('12', '박도윤', '동부', '폴리에틸렌'), IT('9', '박도윤', '동부', '폴리에틸렌'), IT('30', ' 박도윤', '동부', '폴리에틸렌'),
  IT('15', '김하늘', '동부', '폴리에틸렌'), IT('50', '이서준', '서부', '폴리에틸렌'), IT('60', '최남부', '남부', '폴리에틸렌', '비활성')];
const crItems = ROWS.map(r => ({ itemId: r[0], customer: 'C', itemName: '품목' + r[0], manager: r[1], team: r[2], materials: r[3], status: r[4], registeredAtRaw: SER(1), materialsUpdatedAtRaw: '' }));
const asItems = ROWS.map(r => ({ itemId: r[0], customer: 'C', itemName: '품목' + r[0], manager: r[1], team: r[2], materials: r[3], status: r[4], registeredAt: DAYISO(SER(1)), materialsUpdatedAt: '' }));
const ctx = { String, Date, Object, Array, JSON, Math, _materialItemsCache_: {},
  canViewComment_: (u, team) => u.role === '임원' || String(u.team) === String(team) }; // 팀 범위 규칙(가짜) — Cloud Run 쪽 '팀' 범위와 같은 결과
vm.runInNewContext(['rawMaterialLinkMap_', 'reportRelatedItems_', 'getRelatedItems_', 'compareItemIdNum_', 'reportManagerGroups_', 'isViewOnlyUser_', 'buildFeedEntry_'].map(extractFn).join('\n')
  + '\nthis.__b = buildFeedEntry_; this.__map = rawMaterialLinkMap_;', ctx);
const asMap = ctx.__map(RAW), crMap = F.rawMaterialLinkMap(RAW);
const repCR = { id: 'R1', materialName: '폴리에틸렌', kind: '리포트', createdAtRaw: SER(21) }, repAS = { id: 'R1', materialName: '폴리에틸렌', kind: '리포트', createdAt: DAYISO(SER(21)) };
const newsCR = Object.assign({}, repCR, { id: 'N1', kind: '' }), newsAS = Object.assign({}, repAS, { id: 'N1', kind: '' });
const NM = { 'park@x': '박도윤', 'kim@x': '김하늘', 'admin@x': '관리자' }; // 5-가-2: 리포트 ✓ = 묶음 담당 본인 댓글(작성자 이름)
const cAS = (id, item, email, h) => ({ commentId: id, postId: 'R1', itemId: item, authorEmail: email, authorName: NM[email], authorRole: '담당', createdAt: new Date(Date.UTC(2026, 11, 21, h)).toISOString() });
const cCR = (id, item, email, h) => ({ commentId: id, postId: 'R1', itemId: item, authorEmail: email, authorName: NM[email], authorRole: '담당', parentCommentId: '', createdAtRaw: Date.UTC(2026, 11, 21, h) / 86400000 + 25569 });
const lead = { name: '한지훈', email: 'lead@x', role: '팀장', team: '동부', lastCheckedAt: 0, lastCheckedAtRaw: 0 };
const pick = e => e === null ? null : { viewOnly: !!e.viewOnly, items: e.items.map(i => [i.itemId, i.confirmed, i.repItemId || null, i.groupSize || null, i.commentCount]) };

const asE = ctx.__b(lead, repAS, asItems, { R1: [cAS('c1', '30', 'park@x', 3)] }, { 'park@x': '동부' }, asMap);
const crE = F.buildFeedEntry(lead, repCR, crItems, { R1: [cCR('c1', '30', 'park@x', 3)] }, '팀', { 'park@x': '동부' }, crMap);
t('P1 리포트 담당 묶음: Code.gs = feedEngine (박도윤 9·12·30 모두 ✓ 대표 9, 김하늘 ✗)', JSON.stringify(pick(asE)) === JSON.stringify(pick(crE)), [pick(asE), pick(crE)]);
t('P2 Code.gs: 이름 앞 공백(" 박도윤")도 같은 묶음, 대표 = 9(숫자 순)', asE.items.filter(i => i.repItemId === '9').length === 3);
const asN = ctx.__b(lead, newsAS, asItems, { N1: [Object.assign(cAS('n1', '30', 'park@x', 3), { postId: 'N1' })] }, {}, asMap);
t('P3 Code.gs 뉴스: 댓글 단 30만 ✓, repItemId 없음(응답 모양 그대로)', asN.items.filter(i => i.confirmed).map(i => i.itemId).join() === '30' && asN.items.every(i => i.repItemId === undefined));
const south = { name: '최남부', email: 's@x', role: '담당', team: '남부', lastCheckedAt: 0, lastCheckedAtRaw: 0 };
const asV = ctx.__b(south, repAS, asItems, {}, {}, asMap), crV = F.buildFeedEntry(south, repCR, crItems, {}, '팀', {}, crMap);
t('P4 보기 전용(남부: 비활성 품목만): Code.gs = feedEngine = viewOnly 카드', asV && asV.viewOnly === true && asV.items.length === 0 && asV.needsAttention === false && JSON.stringify(pick(asV)) === JSON.stringify(pick(crV)));
t('P5 Code.gs 뉴스는 보기 전용 없음(null)', ctx.__b(south, newsAS, asItems, {}, {}, asMap) === null);
t('P6 Code.gs rawMap 없이(지금 운영 호출) 리포트 → 동부 팀장 null', ctx.__b(lead, repAS, asItems, {}, {}) === null);
t('P7 Code.gs 알림(handleGetNotifications_)은 보기 전용을 뺌 — 글자 확인', /if \(entry && !entry\.viewOnly\) entries\.push\(entry\); \/\/ 4-5/.test(code));
t('P8 Code.gs 피드 응답에 viewOnly 칸', /viewOnly: e\.viewOnly, \/\/ 4-5/.test(code));
// 2026-12-24 5-가-2: 리포트 ✓ = 묶음 담당 본인 댓글만 — Code.gs = feedEngine
{
  const asA = ctx.__b(lead, repAS, asItems, { R1: [cAS('a1', '9', 'admin@x', 3)] }, { 'admin@x': '동부' }, asMap);
  const crA = F.buildFeedEntry(lead, repCR, crItems, { R1: [cCR('a1', '9', 'admin@x', 3)] }, '팀', { 'admin@x': '동부' }, crMap);
  t('P9 관리자 댓글만: Code.gs = feedEngine (박도윤 묶음 ✓ 아님, 댓글 수 1)', JSON.stringify(pick(asA)) === JSON.stringify(pick(crA)) && asA.items.filter(i => i.repItemId === '9').every(i => !i.confirmed && i.commentCount === 1), [pick(asA), pick(crA)]);
  const asN2 = ctx.__b(lead, newsAS, asItems, { N1: [Object.assign(cAS('a2', '30', 'admin@x', 3), { postId: 'N1' })] }, {}, asMap);
  t('P10 Code.gs 뉴스는 누구 댓글이든 ✓(그대로)', asN2.items.find(i => i.itemId === '30').confirmed === true);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
