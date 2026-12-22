// cloud-run/mro-functions/tests/report_link_tests.js
// 시황 리포트 4-가(설계서 v1.12 §4-1·4-2) 가짜 데이터 시험. 2026-12-22. 네트워크·실제 시트 없음.
//   H그룹: 준비 중 리포트 숨김 — Cloud Run rowsToPosts(lib/sheetsClient.js) · Apps Script getAllPosts_·findPost_(Code.gs)
//   L그룹: 연결 규칙 — 뉴스는 부분 일치 그대로, 리포트는 완전 일치(주원자재 시세 있으면 주원자재, 없으면 기초 원료 1순위)
//   P그룹: Cloud Run(feedEngine.js)과 Apps Script(Code.gs) 결과가 같은지
//   N그룹: 뉴스 수집 중복·유사 비교에서 리포트 줄 제외(Code.gs 글자 확인)
// 실행: (cloud-run/mro-functions 폴더에서) node tests/report_link_tests.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const dir = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(dir, '..', '..', 'apps-script', 'Code.gs'), 'utf8');
const sc = require(path.join(dir, 'lib', 'sheetsClient.js'));
const fe = require(path.join(dir, 'lib', 'feedEngine.js'));

let failures = 0, passes = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 500)));
  if (cond) passes++; else failures++;
}
const J = s => JSON.stringify(s);
function extractFn(name) {
  const start = code.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('Code.gs에서 못 찾음: ' + name);
  const rest = code.slice(start + 1);
  const m = rest.slice(1).search(/\n(function [\w$]+\s*\(|\/\/ =====|\/\/ ─────|const [A-Z_]+ =)/);
  return m < 0 ? rest : rest.slice(0, m + 1);
}

// 날짜: 시트 시리얼(Cloud Run) ↔ Date 문자열(Apps Script) 둘 다 만들기
const SER = d => Date.UTC(2026, 11, d) / 86400000 + 25569 - 9 / 24; // 서울 0시
const ISO = d => new Date(Date.UTC(2026, 11, d) - 9 * 3600000).toISOString();

// 시황게시물 A~J (H=작성일)
const POST_ROWS = [
  ['N1', 'RM008', '폴리에틸렌', '뉴스 제목', '요약', 'http://x', '', SER(20)],                       // 뉴스(8칸 — 예전 모양)
  ['N2', 'RM002', 'PVC', '뉴스2', '요약', 'http://y', '', SER(20), '', ''],                          // 뉴스(I·J 빈칸)
  ['R1', 'RM002', 'PVC', '리포트 PVC', '요약', '', '', SER(21), '리포트', '준비'],                  // 준비 중 리포트 → 숨김
  ['R2', 'RM002', 'PVC', '리포트 PVC 공개', '요약', '', '', SER(21), '리포트', '공개'],             // 공개 리포트 → 보임
  ['R3', '', 'R22', '리포트 R22', '요약', '', '', SER(21), ' 리포트 ', ''],                          // 준비(J 빈칸) → 숨김
];
// 원자재마스터 A~I
const RAW = [
  ['RM002', 'PVC', 'PVC', '활성', 1, '카바이드', '수지', 'AI제안', 'PVC'],
  ['RM008', '폴리에틸렌', 'PE', '활성', 1, '나프타', '수지', 'AI제안', 'LLDPE, LDPE'],
  ['RM012', '테프론', '테프론', '활성', 1, 'R22, 형석', '수지', 'AI제안', '없음'],
  ['RM026', 'VCI 방청제', 'VCI', '활성', 1, '아질산나트륨', '기초 화학품', 'AI제안', ''],        // 시세 칸 아직 빈칸 → 기초 원료로
  ['RM099', '재생 폴리에틸렌', '재생PE', '활성', 1, '', '수지', '해당 없음', 'AI 실패'],
];
// 품목마스터 (Cloud Run 모양 / Apps Script 모양)
const ITEMS = [
  ['I1', 'PVC', '활성', SER(1), null],
  ['I2', 'PVC, 카바이드', '활성', SER(1), null],        // 8단계 정리 전 2개 → 첫 번째(PVC)가 주원자재
  ['I3', '폴리에틸렌', '활성', SER(1), null],
  ['I4', '재생 폴리에틸렌', '활성', SER(1), null],
  ['I5', '테프론', '활성', SER(1), null],
  ['I6', 'PVC', '비활성', SER(1), null],
  ['I7', 'PVC', '활성', SER(1), SER(22)],               // 원자재수정일이 게시물보다 늦음 → cutoff로 제외
  ['I8', 'VCI 방청제', '활성', SER(1), null],
  ['I9', '카바이드, PVC', '활성', SER(1), null],        // 주원자재 = 카바이드(원자재마스터에 없음) → 연결 없음
];
const crItems = ITEMS.map(r => ({ itemId: r[0], materials: r[1], status: r[2], registeredAtRaw: r[3], materialsUpdatedAtRaw: r[4] }));
const DAY = s => Math.round((s - 25569 + 9 / 24) * 86400000);
const asItems = ITEMS.map(r => ({ itemId: r[0], materials: r[1], status: r[2], registeredAt: new Date(DAY(r[3])).toISOString(), materialsUpdatedAt: r[4] ? new Date(DAY(r[4])).toISOString() : '' }));

// ═══ H그룹 ═══
console.log('── H그룹: 준비 중 리포트 숨김 ──');
const posts = sc.rowsToPosts(POST_ROWS);
check('H1 Cloud Run rowsToPosts: 준비 중 리포트(R1·R3 — J 빈칸 포함, I 앞뒤 공백 무시)는 빠지고 뉴스 2개 + 공개 리포트 1개만', J(posts.map(p => p.id)) === '["N1","N2","R2"]', posts.map(p => p.id));
check('H2 kind: 뉴스 = "" (8칸짜리 예전 줄도), 공개 리포트 = "리포트"', posts[0].kind === '' && posts[1].kind === '' && posts[2].kind === '리포트');
check('H3 뉴스 줄의 다른 칸은 예전과 같음(id·원자재·제목·작성일)', posts[0].materialName === '폴리에틸렌' && posts[0].title === '뉴스 제목' && posts[0].createdAtRaw === SER(20));

const header = ['게시물ID', '원자재코드', '원자재명', '제목', '요약', '링크', '발행일', '작성일', '구분', '공개'];
const asRows = [header].concat(POST_ROWS.map(r => r.map((v, i) => i === 7 ? new Date(DAY(v)).toISOString() : v)));
const ctx = { String, Date, Object, Array, JSON, SHEET_POST: '시황게시물', _materialItemsCache_: {}, getSheetValues_: () => asRows.map(r => r.slice()) };
vm.runInNewContext(['isHiddenReportRow_', 'getAllPosts_', 'findPost_', 'rawMaterialLinkMap_', 'reportRelatedItems_', 'getRelatedItems_'].map(extractFn).join('\n')
  + '\nthis.__all = getAllPosts_; this.__find = findPost_; this.__map = rawMaterialLinkMap_; this.__rel = getRelatedItems_;', ctx);
const asPosts = ctx.__all();
check('H4 Apps Script getAllPosts_: 같은 3개(N1·N2·R2), kind 같음', J(asPosts.map(p => [p.id, p.kind])) === J(posts.map(p => [p.id, p.kind])), asPosts.map(p => [p.id, p.kind]));
check('H5 Apps Script findPost_: 준비 중 리포트 ID(R1)는 없는 게시물(null) — 댓글·조회 막힘, 공개 리포트·뉴스는 찾음', ctx.__find('R1') === null && ctx.__find('R3') === null && ctx.__find('R2') && ctx.__find('N1') && ctx.__find('N1').title === '뉴스 제목');

// ═══ L그룹 ═══
console.log('── L그룹: 연결 규칙 ──');
const rawMap = fe.rawMaterialLinkMap(RAW);
const rel = (post) => fe.relatedActiveItems(post, crItems, rawMap).map(i => i.itemId);
const NEWS_PE = { materialName: '폴리에틸렌', createdAtRaw: SER(21), kind: '' };
check('L1 뉴스(I열 빈칸)는 예전 그대로 부분 일치 — "폴리에틸렌" 뉴스가 재생 폴리에틸렌 품목(I4)에도 붙음', J(rel(NEWS_PE)) === '["I3","I4"]', rel(NEWS_PE));
check('L2 뉴스는 rawMap을 줘도 안 줘도 결과 같음(새 규칙을 안 탐)', J(fe.relatedActiveItems(NEWS_PE, crItems).map(i => i.itemId)) === J(rel(NEWS_PE)));
const REP = (name, d) => ({ materialName: name, createdAtRaw: SER(d || 21), kind: '리포트' });
check('L3 리포트 PVC(시세 칸 PVC): 주원자재가 PVC인 활성 품목만 — I1·I2(2개 중 첫 번째) / 비활성 I6·cutoff I7·주원자재가 카바이드인 I9 제외', J(rel(REP('PVC'))) === '["I1","I2"]', rel(REP('PVC')));
check('L4 리포트 폴리에틸렌: 완전 일치라 재생 폴리에틸렌(I4)은 안 붙음', J(rel(REP('폴리에틸렌'))) === '["I3"]', rel(REP('폴리에틸렌')));
check('L5 기초 원료 게시물: 테프론(시세 칸 "없음")은 기초 원료 1순위 R22 게시물에 붙고, 2순위 형석에는 안 붙음', J(rel(REP('R22'))) === '["I5"]' && J(rel(REP('형석'))) === '[]');
check('L6 시세 칸이 아직 빈칸(VCI)도 기초 원료 1순위(아질산나트륨) 게시물로', J(rel(REP('아질산나트륨'))) === '["I8"]');
check('L7 주원자재 시세가 있으면 그 기초 원료 게시물에는 안 붙음 — 나프타 게시물에 폴리에틸렌 품목(I3) 없음, 카바이드 게시물에 PVC 품목 없음', J(rel(REP('나프타'))) === '[]' && J(rel(REP('카바이드'))) === '[]');
check('L8 시세 칸 "AI 실패"(재생 PE)는 기초 원료 쪽으로 보지만 F가 빈칸이라 연결 없음', J(rel(REP('재생 폴리에틸렌'))) === '[]');
check('L9 rawMap이 없으면 리포트는 연결 없음([]) — 뉴스 경로에 리포트가 들어와도 품목이 안 붙음', J(fe.relatedActiveItems(REP('PVC'), crItems).map(i => i.itemId)) === '[]');
check('L10 cutoff: 원자재수정일(12/22) 뒤 게시물이면 I7도 붙음', J(rel(REP('PVC', 23))) === '["I1","I2","I7"]', rel(REP('PVC', 23)));
check('L11 주원자재 = F열 첫 번째(쉼표 앞, 공백 제거)', fe.mainMaterial(' PVC , 카바이드') === 'PVC' && fe.mainMaterial('') === '' && fe.mainMaterial(undefined) === '');

// ═══ P그룹 ═══
console.log('── P그룹: Cloud Run ↔ Apps Script 같은 결과 ──');
const asMap = ctx.__map(RAW);
check('P1 rawMaterialLinkMap 같음', J(asMap) === J(rawMap), asMap);
const cases = [NEWS_PE, REP('PVC'), REP('폴리에틸렌'), REP('R22'), REP('형석'), REP('아질산나트륨'), REP('나프타'), REP('PVC', 23)];
const asRel = p => ctx.__rel(Object.assign({}, p, { createdAt: new Date(DAY(p.createdAtRaw)).toISOString() }), asItems, asMap).map(i => i.itemId);
check('P2 8가지 게시물 × 9개 품목: getRelatedItems_(Code.gs)와 relatedActiveItems(feedEngine.js) 결과가 모두 같음', cases.every(p => J(asRel(p)) === J(rel(p))), cases.map(p => [p.materialName, asRel(p), rel(p)]));

// ═══ N그룹 ═══
console.log('── N그룹: 뉴스 수집 비교에서 리포트 제외 ──');
check('N1 Code.gs 뉴스 중복 비교(recentPostedTitles)·유사 비교(recentPostsForSimilarityCheck) 두 곳 모두 I열 "리포트" 줄을 뺌',
  (code.match(/String\(r\[8\] \|\| ''\)\.trim\(\) !== '리포트'/g) || []).length === 2);

console.log('\n결과: PASS ' + passes + ' / FAIL ' + failures);
process.exitCode = failures ? 1 : 0;
