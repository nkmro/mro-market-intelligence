// 2026-12-23 시황 리포트 4-다 시험 — 담당당 댓글 1번(설계서 v1.15 §4-7) + 보기 전용(§4-5), Cloud Run feedEngine
// 실행: node tests/report_group_tests.js   (가짜 값만)
const F = require('../lib/feedEngine');

let pass = 0, fail = 0;
function t(name, ok, extra) { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 400) : '')); } }
const SER = d => Date.parse(d + 'T00:00:00Z') / 86400000 + 25569; // 시트 시리얼(대략)

// 품목: 동부 박도윤 4건(그중 1건은 다른 원자재) · 동부 김하늘 1건 · 서부 이서준 1건
const IT = (id, mgr, team, mat) => ({ itemId: id, customer: 'C' + id, itemName: '품목' + id, manager: mgr, team: team, materials: mat, status: '활성', registeredAtRaw: SER('2026-01-01'), materialsUpdatedAtRaw: '' });
const items = [IT('12', '박도윤', '동부', '폴리에틸렌'), IT('9', '박도윤', '동부', '폴리에틸렌'), IT('30', '박도윤', '동부', '폴리에틸렌, 나프타'), IT('40', '박도윤', '동부', 'PP'),
  IT('15', '김하늘', '동부', '폴리에틸렌'), IT('50', '이서준', '서부', '폴리에틸렌')];
const rawMap = F.rawMaterialLinkMap([['RM008', '폴리에틸렌', '', '활성', '', '나프타', '수지', 'AI제안', 'LLDPE'], ['RM005', 'PP', '', '활성', '', '프로필렌', '수지', 'AI제안', 'PP(섬유용)']]);
const rep = { id: 'R1', materialName: '폴리에틸렌', kind: '리포트', createdAtRaw: SER('2026-12-28') };
const news = { id: 'N1', materialName: '폴리에틸렌', kind: '', createdAtRaw: SER('2026-12-28') };
const NAME = { 'park@x': '박도윤', 'kim@x': '김하늘', 'lead@x': '한지훈', 'admin@x': '관리자' }; // 2026-12-24 5-가-2: 리포트 ✓는 작성자 이름 = 묶음 담당일 때만 → 댓글에 이름(실제 댓글 시트 E열과 같음)
const C = (id, post, item, email, ts, parent) => ({ commentId: id, postId: post, itemId: item, authorEmail: email, authorName: NAME[email], authorRole: email.indexOf('lead') === 0 ? '팀장' : '담당', parentCommentId: parent || '', createdAtRaw: SER('2026-12-28') + ts / 24 });
const V = (name, email, role, team, last) => ({ name: name, email: email, role: role, team: team, lastCheckedAtRaw: last || 0 });
const park = V('박도윤', 'park@x', '담당', '동부'), kim = V('김하늘', 'kim@x', '담당', '동부'), lead = V('한지훈', 'lead@x', '팀장', '동부');
const tbe = { 'park@x': '동부', 'kim@x': '동부', 'lead@x': '동부' };

// 1) 묶음
{
  const g = F.managerGroups(items.filter(x => x.materials.indexOf('폴리에틸렌') >= 0));
  t('G1 담당 이름으로 묶고 품목ID는 숫자 순(9 < 12 < 30) — 대표 = 9', JSON.stringify(g['박도윤']) === JSON.stringify(['9', '12', '30']) && g['김하늘'].join() === '15', g);
  t('G2 이름 앞뒤 공백은 같은 담당', F.managerGroups([{ itemId: '1', manager: ' 박도윤 ' }, { itemId: '2', manager: '박도윤' }])['박도윤'].length === 2);
}

// 2) 리포트: 담당 댓글 1번 → 묶음 전체 ✓
{
  const cm = { R1: [C('c1', 'R1', '9', 'park@x', 10)] };
  const e = F.buildFeedEntry(lead, rep, items, cm, '팀', tbe, rawMap);
  const parks = e.items.filter(x => x.manager === '박도윤'), kimI = e.items.find(x => x.manager === '김하늘');
  t('R1 박도윤 품목 3건(폴리에틸렌만, PP 품목 제외) 모두 ✓ · 대표 9 · 묶음 3', parks.length === 3 && parks.every(x => x.confirmed && x.repItemId === '9' && x.groupSize === 3), parks);
  t('R2 김하늘은 ✓ 아님(다른 묶음)', kimI && !kimI.confirmed && kimI.repItemId === '15');
  t('R3 서부 품목은 동부 팀장(팀 범위)에게 안 보임', !e.items.some(x => x.team === '서부'));
  const cm2 = { R1: [C('c2', 'R1', '30', 'park@x', 10)] };
  const e2 = F.buildFeedEntry(lead, rep, items, cm2, '팀', tbe, rawMap);
  t('R4 대표가 아닌 품목ID(30)로 달린 옛 댓글도 묶음 댓글로 봄', e2.items.filter(x => x.manager === '박도윤').every(x => x.confirmed && x.comments.length === 1));
  const cm3 = { R1: [C('c1', 'R1', '9', 'park@x', 10), C('c3', 'R1', '9', 'lead@x', 11, 'c1')] };
  const e3 = F.buildFeedEntry(lead, rep, items, cm3, '팀', tbe, rawMap);
  t('R5 팀장 답장도 같은 묶음 스레드(마지막 댓글 = 팀장)', e3.items.filter(x => x.manager === '박도윤').every(x => x.comments.length === 2 && x.lastCommentAuthorEmail === 'lead@x'));
  t('R6 rawMap 없으면(지금 운영 — 5단계에서 연결) 리포트 연결 품목 0 → 동부 팀장은 카드 없음', F.buildFeedEntry(lead, rep, items, cm, '팀', tbe) === null);
}

// 2-1) 2026-12-24 5-가-2: 리포트 ✓는 묶음 담당 본인 댓글만
{
  const cmA = { R1: [C('a1', 'R1', '9', 'admin@x', 10)] };
  const eA = F.buildFeedEntry(lead, rep, items, cmA, '팀', tbe, rawMap);
  const parksA = eA.items.filter(x => x.manager === '박도윤');
  t('M1 관리자(시험) 댓글만 있으면 박도윤 묶음 ✓ 아님 · 댓글은 보임(1개)', parksA.every(x => !x.confirmed && x.commentCount === 1), parksA.map(x => [x.itemId, x.confirmed, x.commentCount]));
  t('M2 그래서 팀장 화면 확인 수 0/4 · 확인 필요', eA.confirmedCount === 0 && eA.needsAttention === true, [eA.confirmedCount, eA.needsAttention]);
  const cmB = { R1: [C('a1', 'R1', '9', 'admin@x', 10), C('p1', 'R1', '12', 'park@x', 11)] };
  const eB = F.buildFeedEntry(lead, rep, items, cmB, '팀', tbe, rawMap);
  t('M3 담당 본인이 댓글을 달면(묶음 안 다른 품목ID여도) 묶음 ✓', eB.items.filter(x => x.manager === '박도윤').every(x => x.confirmed));
  const cmK = { R1: [C('k1', 'R1', '9', 'kim@x', 10)] };
  t('M4 다른 담당(김하늘)이 박도윤 묶음에 단 댓글로는 박도윤 ✓ 아님', F.buildFeedEntry(lead, rep, items, cmK, '팀', tbe, rawMap).items.filter(x => x.manager === '박도윤').every(x => !x.confirmed));
  const cmN = { N1: [C('a2', 'N1', '9', 'admin@x', 10)] };
  t('M5 뉴스는 예전 그대로(누구 댓글이든 1개 이상이면 ✓)', F.buildFeedEntry(lead, news, items, cmN, '팀', tbe, rawMap).items.find(x => x.itemId === '9').confirmed === true);
  const cmS = { R1: [Object.assign(C('p2', 'R1', '9', 'park@x', 10), { authorName: ' 박도윤 ' })] };
  t('M6 이름 앞뒤 공백은 같은 사람', F.buildFeedEntry(lead, rep, items, cmS, '팀', tbe, rawMap).items.filter(x => x.manager === '박도윤').every(x => x.confirmed));
}

// 3) 뉴스는 그대로(품목당 댓글 1번)
{
  const cm = { N1: [C('n1', 'N1', '9', 'park@x', 10)] };
  const e = F.buildFeedEntry(lead, news, items, cm, '팀', tbe, rawMap);
  const parks = e.items.filter(x => x.manager === '박도윤');
  t('N1 뉴스: 댓글 단 품목(9)만 ✓, 같은 담당 다른 품목(12·30)은 ✓ 아님 · repItemId 없음', parks.find(x => x.itemId === '9').confirmed && !parks.find(x => x.itemId === '12').confirmed && parks.every(x => x.repItemId === undefined), parks.map(x => [x.itemId, x.confirmed]));
}

// 4) 알림 건수·리마인더: 리포트 묶음은 1건, 뉴스는 품목마다
{
  const ents = [F.buildFeedEntry(park, rep, items, {}, '팀', tbe, rawMap), F.buildFeedEntry(park, news, items, {}, '팀', tbe, rawMap)];
  const n = F.countNotificationsForViewer(park, ents, {}, 'admin@x');
  // 리포트: 박도윤 묶음 1 + 김하늘 묶음 1 = 2 (담당 화면에도 같은 팀 품목은 보임) / 뉴스: 동부 품목 4건(9·12·30·15)
  t('A1 새 글 건수 = 리포트 묶음 2 + 뉴스 품목 4 = 6', n.newPosts === 6, n);
  const rem = F.computeReminderItemsForManager(park, [rep, news], items, [], '팀', tbe, rawMap);
  t('A2 리마인더(박도윤): 리포트 1건(대표 9) + 뉴스 3건(9·12·30) = 4', rem.length === 4 && rem.filter(x => x.postId === 'R1').length === 1 && rem.find(x => x.postId === 'R1').itemId === '9', rem);
}
{
  const r = F.computeReminderItemsForManager(park, [rep], items, [], '팀', tbe);
  t('A3 rawMap 없이 부르면(지금 운영 경로) 리포트는 리마인더에 안 잡힘', r.length === 0);
}

// 5) 읽음 기록 키: 리포트 = 게시물ID-대표ID, 뉴스 = 게시물ID-품목ID
{
  const cm = { R1: [C('c1', 'R1', '9', 'park@x', 10), C('c3', 'R1', '9', 'lead@x', 11, 'c1')] };
  const e = F.buildFeedEntry(park, rep, items, cm, '팀', tbe, rawMap);
  const it12 = e.items.find(x => x.itemId === '12');
  const seenNow = {}; seenNow['R1-9'] = new Date(Date.parse('2026-12-28T12:00:00Z') + 3600e3 * 24).toISOString();
  t('K1 팀장 답장 → 박도윤 안 읽음(묶음의 어느 품목 줄에서 봐도 같음)', F.hasUnreadReply(park, 'R1', it12, {}, 'admin@x') === true);
  t('K2 대표 키 R1-9로 읽음 기록이 있으면 품목 12 줄도 읽음', F.hasUnreadReply(park, 'R1', it12, seenNow, 'admin@x') === false);
  const n = F.countNotificationsForViewer(park, [e], {}, 'admin@x');
  t('K3 안 읽은 답장 건수 = 묶음 1건(품목 3건이 아니라)', n.needsReply === 1, n);
  t('K4 뉴스 키는 품목ID 그대로', F.countUnitKey('N1', { itemId: '12' }) === 'N1-12' && F.countUnitKey('R1', { itemId: '12', repItemId: '9' }) === 'R1-9');
}

// 6) 보기 전용: 우리 팀 활성 품목 0개 → 리포트만 카드(품목·댓글 없음), 알림 0
{
  const south = V('최남부', 'south@x', '담당', '남부');
  const e = F.buildFeedEntry(south, rep, items, { R1: [C('c1', 'R1', '9', 'park@x', 10)] }, '팀', tbe, rawMap);
  t('V1 남부(품목 0개) → 리포트 보기 전용 카드 · 품목·댓글 없음 · 확인 필요 아님', e && e.viewOnly === true && e.items.length === 0 && e.needsAttention === false, e);
  t('V2 뉴스는 보기 전용 없음(지금처럼 안 보임)', F.buildFeedEntry(south, news, items, {}, '팀', tbe, rawMap) === null);
  t('V3 보기 전용은 알림 0건', JSON.stringify(F.countNotificationsForViewer(south, [e], {}, 'admin@x')) === JSON.stringify({ newPosts: 0, needsReply: 0, awaitingReply: 0 }));
  const westLead = V('김서준', 'west@x', '팀장', '서부');
  const ew = F.buildFeedEntry(westLead, { id: 'R2', materialName: 'PP', kind: '리포트', createdAtRaw: SER('2026-12-28') }, items, {}, '팀', tbe, rawMap);
  t('V4 품목이 있는 팀(서부)은 자기 품목이 안 붙은 리포트를 보기 전용으로도 안 봄', ew === null);
  t('V5 임원은 보기 전용 판단 안 함', F.isViewOnlyViewer(V('최임원', 'ex@x', '임원', '본사'), items, '팀') === false);
  const inactive = items.map(x => Object.assign({}, x, { status: x.team === '서부' ? '비활성' : x.status }));
  t('V6 비활성 품목만 있는 팀은 품목 0개로 봄', F.isViewOnlyViewer(V('이서준', 'lee@x', '담당', '서부'), inactive, '팀') === true);
}

// 7) 알림 응답(getNotificationsTest)에서 보기 전용 제외
{
  const R = require('../lib/feedResponses');
  const south = V('최남부', 'south@x', '담당', '남부');
  const e = F.buildFeedEntry(south, rep, items, {}, '팀', tbe, rawMap);
  const out = R.buildGetNotificationsResponse([e], south, []);
  t('V7 알림 응답 목록에 보기 전용 리포트 없음', JSON.stringify(out).indexOf('"R1"') < 0, out);
}

// 8) 응답 모양: 리포트만 repItemId·viewOnly, 뉴스는 예전과 같은 필드
{
  const R = require('../lib/feedResponses');
  const eR = F.buildFeedEntry(lead, rep, items, {}, '팀', tbe, rawMap), eN = F.buildFeedEntry(lead, news, items, {}, '팀', tbe, rawMap);
  const jR = JSON.parse(JSON.stringify(R.shapeEntryAsPost(eR))), jN = JSON.parse(JSON.stringify(R.shapeEntryAsPost(eN)));
  t('S1 리포트 품목에 repItemId·groupSize', jR.items[0].repItemId && jR.items[0].groupSize >= 1);
  t('S2 뉴스 응답엔 repItemId·groupSize·viewOnly 없음(모양 그대로)', !('repItemId' in jN.items[0]) && !('groupSize' in jN.items[0]) && !('viewOnly' in jN));
  const eV = F.buildFeedEntry(V('최남부', 'south@x', '담당', '남부'), rep, items, {}, '팀', tbe, rawMap);
  t('S3 보기 전용은 viewOnly:true, items []', JSON.parse(JSON.stringify(R.shapeEntryAsPost(eV))).viewOnly === true);
}

// 9) Firestore 규칙: 응답 안에 undefined 값이 하나도 없어야 함(댓글 쓰기·수정·삭제 응답은 writeIdempotency가 Firestore에 저장 — 12/23 13:47 500 재발 방지)
{
  const R = require('../lib/feedResponses');
  const undefPaths = (o, p, out) => { out = out || []; if (o === undefined) { out.push(p); return out; } if (o && typeof o === 'object') Object.keys(o).forEach(k => undefPaths(o[k], p + '.' + k, out)); if (Array.isArray(o)) o.forEach((v, i) => undefPaths(v, p + '[' + i + ']', out)); return out; };
  // 시트에서 읽은 것과 같은 칸을 모두 채운 가짜 값(빈 칸은 시트처럼 '')
  const full = p => Object.assign({ materialCode: 'RM008', title: '제목', summary: '요약', link: '', pubDate: '' }, p);
  const fc = c => Object.assign({ authorName: '박도윤', content: '내용' }, c);
  const nF = full(news), rF = full(rep);
  const cm = { R1: [fc(C('c1', 'R1', '9', 'park@x', 10))], N1: [fc(C('n1', 'N1', '9', 'park@x', 10))] };
  const eN = F.buildFeedEntry(lead, nF, items, cm, '팀', tbe, rawMap), eR = F.buildFeedEntry(lead, rF, items, cm, '팀', tbe, rawMap);
  const eV = F.buildFeedEntry(V('최남부', 'south@x', '담당', '남부'), rF, items, {}, '팀', tbe, rawMap);
  const eN0 = F.buildFeedEntry(lead, nF, items, cm, '팀', tbe); // 지금 운영 호출(rawMap 없음)
  const bad = [['뉴스', R.shapeEntryAsPost(eN)], ['리포트', R.shapeEntryAsPost(eR)], ['보기 전용', R.shapeEntryAsPost(eV)], ['뉴스(rawMap 없음)', R.shapeEntryAsPost(eN0)],
    ['알림', R.buildGetNotificationsResponse([eN, eR, eV], lead, [])]].map(x => [x[0], undefPaths(x[1], '')]).filter(x => x[1].length);
  t('F1 응답(뉴스·리포트·보기 전용·알림) 어디에도 undefined 값 없음 — Firestore 저장 가능', bad.length === 0, bad);
  const jN = R.shapeEntryAsPost(eN0);
  t('F2 뉴스 응답 칸 이름이 4-다 전과 같음(repItemId·groupSize·viewOnly 칸 자체가 없음)', !('viewOnly' in jN) && jN.items.every(i => !('repItemId' in i) && !('groupSize' in i)));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
