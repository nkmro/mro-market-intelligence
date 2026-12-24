// 2026-12-24 5-가-2 — 리포트 댓글 규칙: 첫 댓글 담당 확인 완전 일치(4-7) · 관리자 준비 리포트 시험 댓글(✓ 없음) · Code.gs 같은 판단 · AI 프롬프트 관리자 리포트
// 실행: node tests/report_comment_tests.js   (가짜 값만 — 시트·네트워크 안 씀)
const fs = require('fs'), path = require('path'), vm = require('vm');
const F = require('../lib/feedEngine'), R = require('../lib/feedResponses'), teamsLib = require('../lib/teams');
const { storableResponse_ } = require('../lib/writeIdempotency');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } }

// ── Cloud Run index.js에서 함수만 꺼내 가짜 환경에서 돌림(시트 쓰기는 가짜 함수)
const IDX = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
function grab(src, name, isAsync) {
  const key = '\n' + (isAsync ? 'async ' : '') + 'function ' + name + '(';
  const i = src.indexOf(key); if (i < 0) throw new Error('못 찾음 ' + name);
  const rest = src.slice(i + 1); const first = rest.slice(0, rest.indexOf('\n'));
  if (/\}\s*$/.test(first) && (first.match(/\{/g) || []).length === (first.match(/\}/g) || []).length) return first + '\n'; // 한 줄 함수
  const j = rest.indexOf('\n}\n'); return rest.slice(0, j + 3);
}
const writes = [];
const ctx = { feedEngine: F, feedResponses: R, teamsLib: teamsLib, crypto: { randomUUID: () => 'NEW' }, Date, String, Object, JSON,
  ADMIN_EMAIL: 'admin@x', sheetsReportKind_: '리포트', appendCommentRow_: async (row) => { writes.push(row); }, msToSheetSerial_: () => 46385 };
vm.createContext(ctx);
['isManagerForItem_', 'isLinkedReportItem_', 'isAdminViewer_'].forEach(n => vm.runInContext(grab(IDX, n), ctx));
vm.runInContext(grab(IDX, 'postCommentAction_', true), ctx);

const SER = d => Date.parse(d + 'T00:00:00Z') / 86400000 + 25569;
const IT = (id, mgr, mat) => ({ itemId: id, customer: 'C' + id, itemName: '품목' + id, manager: mgr, team: '동부', materials: mat, status: '활성', registeredAtRaw: SER('2026-01-01'), materialsUpdatedAtRaw: '' });
const items = [IT('9', '박도윤', '폴리에틸렌'), IT('12', '박도윤', '폴리에틸렌'), IT('20', '박도윤', '재생 폴리에틸렌'), IT('31', '김하늘', '테프론'), IT('40', '박도윤', '폴리에틸렌, 나프타')];
// 원자재마스터(B 이름, F 기초 원료, I 시세): 테프론은 시세 없음 → 기초 원료 1순위 R22 리포트에 연결
const rawMap = F.rawMaterialLinkMap([['RM1', '폴리에틸렌', '', '활성', '', '나프타', '수지', 'AI제안', 'LLDPE'], ['RM2', '테프론', '', '활성', '', 'R22, 형석', '기초 화학품', 'AI제안', '없음'],
  ['RM3', '재생 폴리에틸렌', '', '활성', '', '폴리에틸렌', '수지', 'AI제안', '재생 LDPE']]); // 재생 PE는 자기 시세가 있어 자기 리포트로(폴리에틸렌 리포트엔 안 붙음)
const P = (id, name, kind, ready) => ({ id: id, materialCode: 'M', materialName: name, title: '제목', summary: '요약', link: 'https://x', pubDate: '2026-12-27', kind: kind, ready: ready, createdAtRaw: SER('2026-12-28') });
const rPE = P('R1', '폴리에틸렌', '리포트', false), rR22 = P('R2', 'R22', '리포트', false), nPE = P('N1', '폴리에틸렌', '', false), rReady = P('R3', '폴리에틸렌', '리포트', true);
const posts = [rPE, rR22, nPE, rReady];
const U = (name, email, role) => ({ name: name, email: email, role: role, team: '동부', teams: ['동부'], lastCheckedAtRaw: 0 });
const park = U('박도윤', 'park@x', '담당'), kim = U('김하늘', 'kim@x', '담당'), admin = U('관리자', 'admin@x', '팀장'), lead = U('한지훈', 'lead@x', '팀장');
const users = [park, kim, admin, lead].map(u => Object.assign({ status: '활성' }, u));
const settings = { '팀장_열람범위': '팀' };
const post = (v, body, opts) => ctx.postCommentAction_(v, users, posts, items, [], settings, Object.assign({ content: '확인' }, body), opts);

(async () => {
  // 1) 첫 댓글 담당 확인 — 리포트는 완전 일치(연결 규칙)
  let r = await post(kim, { postId: 'R2', itemId: '31' }, { rawMap });
  t('C1 기초 원료 리포트(R22) ↔ 테프론 품목: 담당 김하늘 첫 댓글 OK (예전 부분 일치로는 NOT_ASSIGNED_MANAGER)', r.ok === true, r);
  r = await post(park, { postId: 'R1', itemId: '20' }, { rawMap });
  t('C2 "재생 폴리에틸렌" 품목은 폴리에틸렌 리포트에 안 붙음(완전 일치) → NOT_ASSIGNED_MANAGER', r.ok === false && r.error === 'NOT_ASSIGNED_MANAGER', r);
  r = await post(park, { postId: 'R1', itemId: '9' }, { rawMap });
  t('C3 폴리에틸렌 리포트 ↔ 폴리에틸렌 품목 담당 박도윤 OK · 응답 updatedPost에 묶음 ✓(대표 9)', r.ok && r.updatedPost && r.updatedPost.items.filter(i => i.repItemId === '9').every(i => i.confirmed), r.updatedPost && r.updatedPost.items.map(i => [i.itemId, i.confirmed]));
  r = await post(park, { postId: 'R1', itemId: '40' }, { rawMap });
  t('C4 F열에 2개인 품목("폴리에틸렌, 나프타")은 첫 이름 = 주원자재로 연결 → OK', r.ok === true, r);
  r = await post(park, { postId: 'R1', itemId: '9' }, {});
  t('C5 rawMap 없이 리포트 → 연결 없음 → NOT_ASSIGNED_MANAGER(안전한 쪽)', r.ok === false && r.error === 'NOT_ASSIGNED_MANAGER', r);
  r = await post(park, { postId: 'N1', itemId: '20' }, {});
  t('C6 뉴스는 예전 부분 일치 그대로("재생 폴리에틸렌"도 OK)', r.ok === true, r);
  r = await post(kim, { postId: 'R1', itemId: '9' }, { rawMap });
  t('C7 남의 품목(박도윤 9)에 김하늘 첫 댓글 → NOT_ASSIGNED_MANAGER', r.ok === false && r.error === 'NOT_ASSIGNED_MANAGER');

  // 2) 준비 리포트 — 관리자만, ✓ 없음
  r = await post(park, { postId: 'R3', itemId: '9' }, { rawMap, isAdmin: false });
  t('C8 관리자가 아니면 준비 리포트는 없는 게시물(POST_NOT_FOUND)', r.ok === false && r.error === 'POST_NOT_FOUND', r);
  writes.length = 0;
  r = await post(admin, { postId: 'R3', itemId: '9' }, { rawMap, isAdmin: true });
  t('C9 관리자(팀장 역할) 준비 리포트 첫 댓글 OK — 담당·역할 확인 건너뜀 · 시트에 1줄', r.ok === true && writes.length === 1 && writes[0][1] === 'R3' && writes[0][2] === '9', r);
  t('C10 관리자 댓글로는 ✓ 안 생김(박도윤 묶음 confirmed=false, 댓글 수 1)', r.updatedPost && r.updatedPost.items.filter(i => i.repItemId === '9').every(i => !i.confirmed && i.commentCount === 1), r.updatedPost && r.updatedPost.items.map(i => [i.itemId, i.confirmed, i.commentCount]));
  r = await post(admin, { postId: 'R3', itemId: '20' }, { rawMap, isAdmin: true });
  t('C11 관리자라도 그 리포트에 연결 안 된 품목(재생 폴리에틸렌)은 ITEM_NOT_LINKED', r.ok === false && r.error === 'ITEM_NOT_LINKED', r);
  r = await post(admin, { postId: 'R1', itemId: '9' }, { rawMap, isAdmin: true });
  t('C12 공개 리포트에서는 관리자도 보통 규칙(팀장 역할 → FIRST_COMMENT_MANAGER_ONLY)', r.ok === false && r.error === 'FIRST_COMMENT_MANAGER_ONLY', r);
  r = await post(lead, { postId: 'R3', itemId: '9' }, { rawMap, isAdmin: false });
  t('C13 다른 팀장은 준비 리포트 못 씀(POST_NOT_FOUND)', r.ok === false && r.error === 'POST_NOT_FOUND');

  // 3) F1(12/23 규칙): 쓰기 응답이 Firestore 저장 조건(undefined 없음)을 지킴 — 리포트·관리자·뉴스 응답 모두
  const all = [];
  for (const [v, b, o] of [[park, { postId: 'R1', itemId: '9' }, { rawMap }], [admin, { postId: 'R3', itemId: '9' }, { rawMap, isAdmin: true }], [park, { postId: 'N1', itemId: '9' }, {}], [kim, { postId: 'R2', itemId: '31' }, { rawMap }]]) all.push(await post(v, b, o));
  const bad = [];
  (function walk(x, p) { if (x === undefined) bad.push(p); else if (x && typeof x === 'object') Object.keys(x).forEach(k => walk(x[k], p + '.' + k)); })(all, 'r');
  t('F1 postComment 응답 4종 어디에도 undefined 없음(Firestore 저장 가능)', bad.length === 0, bad);
  t('F2 storableResponse_ 거친 값 = 원래 값(잃는 칸 없음)', JSON.stringify(storableResponse_(all)) === JSON.stringify(all));
  t('F3 뉴스 응답 모양 그대로(repItemId·groupSize 없음)', all[2].updatedPost.items.every(i => !('repItemId' in i) && !('groupSize' in i)));

  // 4) index.js 글자 확인: postCommentTest가 관리자에게만 rowsToPostsAll, 리포트일 때만 원자재마스터 읽기
  t('W1 postCommentTest: 관리자만 준비 포함 목록(rowsToPostsAll), 나머지는 rowsToPosts 그대로', /const postsForAction = isAdmin \? rowsToPostsAll\(/.test(IDX));
  t('W2 원자재마스터는 대상이 리포트일 때만 읽음(뉴스 댓글은 예전 읽기 그대로)', /if \(target && target\.kind === sheetsReportKind_\) \{\s*const r0/.test(IDX));

  // ── Code.gs: 같은 판단(첫 댓글 완전 일치 · 관리자 준비 · AI 프롬프트)
  const GS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'apps-script', 'Code.gs'), 'utf8');
  // Code.gs는 들여쓰기가 없어 '}' 줄로 끝을 못 찾음 → 다음 함수·구분 주석 앞까지(report_group_gs_tests의 extractFn과 같은 방식)
  const gsFn = (src, name) => { const st = src.indexOf('\nfunction ' + name + '('); if (st < 0) throw new Error('Code.gs 못 찾음 ' + name);
    const rest = src.slice(st + 1); const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|\/\/ ─────|\/\*\*|const [A-Z_]+ =)/); return m < 0 ? rest : rest.slice(0, m + 1); };
  const gx = { String, Date, Object, Array, JSON, Math, ADMIN_EMAIL: 'admin@x', console: { error() {} } };
  const asItems = items.map(i => ({ itemId: i.itemId, customer: i.customer, itemName: i.itemName, manager: i.manager, team: i.team, materials: i.materials, status: i.status, registeredAt: '2026-01-01T00:00:00Z', materialsUpdatedAt: '' }));
  const rawRows = [['원자재코드', '원자재명'], ['RM1', '폴리에틸렌', '', '활성', '', '나프타', '수지', 'AI제안', 'LLDPE'], ['RM2', '테프론', '', '활성', '', 'R22, 형석', '기초 화학품', 'AI제안', '없음'], ['RM3', '재생 폴리에틸렌', '', '활성', '', '폴리에틸렌', '수지', 'AI제안', '재생 LDPE']];
  const postRows = [['ID'], ['R1', 'M', '폴리에틸렌', 't', 's', 'l', 'g', '2026-12-28T00:00:00Z', '리포트', '공개'], ['R2', 'M', 'R22', 't', 's', 'l', 'g', '2026-12-28T00:00:00Z', '리포트', '공개'],
    ['R3', 'M', '폴리에틸렌', 't', 's', 'https://sunsirs/x', 'g', '2026-12-28T00:00:00Z', '리포트', '준비'], ['N1', 'M', '폴리에틸렌', 't', 's', 'l', 'g', '2026-12-28T00:00:00Z', '', '']];
  Object.assign(gx, { SHEET_POST: '시황게시물', getSheetValues_: n => (n === '원자재마스터' ? rawRows : postRows), getAllItems_: () => asItems,
    getItemById_: id => asItems.find(i => i.itemId === String(id)) || null });
  vm.createContext(gx);
  ['isHiddenReportRow_', 'rawMaterialLinkMap_', 'reportRelatedItems_', 'findPost_', 'isAdminUser_', 'getRawLinkMap_', 'isLinkedReportItem_', 'isManagerForItem_'].forEach(n => vm.runInContext(gsFn(GS, n), gx));
  const gPark = { name: '박도윤', email: 'park@x', role: '담당' }, gKim = { name: '김하늘', email: 'kim@x', role: '담당' };
  t('G1 Code.gs findPost_: 준비 리포트는 기본으로 없음, includeReady면 찾음(ready·kind 함께)', gx.findPost_('R3') === null && gx.findPost_('R3', true).ready === true && gx.findPost_('R3', true).kind === '리포트' && gx.findPost_('N1').kind === '');
  t('G2 Code.gs 첫 댓글: R22 리포트 ↔ 테프론(김하늘) OK = Cloud Run C1', gx.isManagerForItem_(gKim, '31', gx.findPost_('R2')) === true);
  t('G3 Code.gs: 재생 폴리에틸렌은 폴리에틸렌 리포트에 안 붙음 = Cloud Run C2', gx.isManagerForItem_(gPark, '20', gx.findPost_('R1')) === false);
  t('G4 Code.gs 뉴스는 부분 일치 그대로 = Cloud Run C6', gx.isManagerForItem_(gPark, '20', gx.findPost_('N1')) === true);
  t('G5 Code.gs 관리자 판단 = 이메일(대소문자·공백 무시)', gx.isAdminUser_({ email: ' Admin@X ' }) === true && gx.isAdminUser_(gPark) === false);
  t('G6 Code.gs handlePostComment_: 관리자만 준비 포함으로 찾고, 연결 안 된 품목은 ITEM_NOT_LINKED, 새로 계산할 때 rawMap 넘김(글자 확인)',
    /const post = findPost_\(postId, isAdmin\);/.test(GS) && /error: 'ITEM_NOT_LINKED'/.test(GS) && /buildFeedEntry_\(user, post, allItems, commentsByPost, teamByEmailLocal, rawMap\)/.test(GS));
  // AI 프롬프트: 관리자 + 리포트(준비 포함)는 피드 확인 없이 생성, 나머지는 예전 경로
  let aiIn = null; const calls = [];
  Object.assign(gx, { jsonResponse_: x => x, getSetting_: () => '원자재 {원자재명} / {제목} / {AI요약} / {링크}', callAI_: p => { aiIn = p; return ' 프롬프트 '; },
    getAllPosts_: () => { calls.push('getAllPosts_'); return []; } });
  ['reportPromptFor_', 'handleGenerateReportPrompt_'].forEach(n => vm.runInContext(gsFn(GS, n), gx));
  let a = gx.handleGenerateReportPrompt_({ email: 'admin@x', role: '팀장' }, { postId: 'R3' });
  t('A1 관리자 + 준비 리포트 → 바로 생성(OK, 템플릿에 리포트 값) · 피드 목록 안 읽음', a.ok === true && a.prompt === '프롬프트' && aiIn === '원자재 폴리에틸렌 / t / s / https://sunsirs/x' && calls.length === 0, [a, aiIn, calls]);
  a = gx.handleGenerateReportPrompt_({ email: 'park@x', role: '담당' }, { postId: 'R3' });
  t('A2 관리자가 아니면 예전 경로(준비 리포트는 피드에 없음 → NOT_FOUND)', a.ok === false && a.error === 'NOT_FOUND' && calls.length === 1, a);
  calls.length = 0; a = gx.handleGenerateReportPrompt_({ email: 'admin@x', role: '팀장' }, { postId: 'N1' });
  t('A3 관리자라도 뉴스는 예전 경로(피드 확인)', calls.length === 1 && a.ok === false);
  Object.assign(gx, { getSetting_: () => '' }); a = gx.handleGenerateReportPrompt_({ email: 'admin@x', role: '팀장' }, { postId: 'R3' });
  t('A4 템플릿 없으면 TEMPLATE_NOT_CONFIGURED(예전과 같은 오류)', a.ok === false && a.error === 'TEMPLATE_NOT_CONFIGURED');

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
