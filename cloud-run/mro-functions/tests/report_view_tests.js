// 2026-12-28 시황 리포트 5-가-2b — getReportsTest(관리자만)·리포트 화면 응답·기초 원료 띠·원가 사슬·이슈 메일 원자재마스터 연결
// 실행: node tests/report_view_tests.js   (가짜 값만 — 시트·네트워크 안 씀)
const fs = require('fs'), path = require('path'), vm = require('vm');
const V = require('../lib/reportView'), F = require('../lib/feedEngine'), P = require('../lib/reportPost');
let pass = 0, fail = 0;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); };
const SER = (d, h) => Date.parse(d + 'T00:00:00Z') / 86400000 + 25569 + (h || 6) / 24; // 시트 시리얼(서울 시각)
const NOW = Date.parse('2026-12-29T14:00:00+09:00'); // 화요일

const raw = [ // 원자재마스터 A~I
  ['RM1', '폴리에틸렌', '', '활성', '', '나프타, 에틸렌', '수지', 'AI제안', 'LLDPE'],
  ['RM2', 'PP', '', '활성', '', '프로필렌', '수지', 'AI제안', 'PP(섬유용)'],
  ['RM3', '테프론', '', '활성', '', 'R22, 형석', '수지', 'AI제안', '없음'],
  ['RM4', '나일론', '', '활성', '', '벤젠, 암모니아', '수지', 'AI제안', '없음'],
  ['RM5', '황산', '', '활성', '', '황', '기초 화학품', 'AI제안', '황산'],
  ['RM6', '고무', '', '활성', '', '부타디엔', '수지', 'AI제안', '없음']];
const PR = (d, n, id, item, v, fx, vat) => [d, n, 'SunSirs', id, item, v, 'CNY', '위안/톤', vat === undefined ? 'Y' : vat, fx === undefined ? 7 : fx, ''];
const price = [
  PR('2026-06-20', 'LLDPE', '435', 'LLDPE', 8000), PR('2026-12-18', 'LLDPE', '435', 'LLDPE', 9000), PR('2026-12-25', 'LLDPE', '435', 'LLDPE', 9040), PR('2026-12-28', 'LLDPE', '435', 'LLDPE', 9999),
  PR('2026-12-18', '나프타', '500', 'Naphtha', 7000), PR('2026-12-25', '나프타', '500', 'Naphtha', 6930),
  PR('2026-12-25', '프로필렌', '501', 'Propylene', 6000), PR('2026-12-25', 'PP(섬유용)', '502', 'PP', 7910, ''),
  PR('2026-12-25', 'R22', '503', 'R22', 30000), PR('2026-12-25', '형석', '504', 'Fluorite', 3000), PR('2026-12-25', '벤젠', '505', 'Benzene', 5000),
  PR('2026-12-25', '황', '506', 'Sulfur', 900), PR('2026-12-25', '부타디엔', '507', 'Butadiene', 8000)]; // 에틸렌·암모니아는 시세 없음
const src = [['LLDPE'], ['나프타'], ['프로필렌'], ['R22'], ['벤젠'], ['황'], ['부타디엔']].map(r => { const x = r.concat(Array(11).fill('')); x[12] = r[0] === '부타디엔' ? 'N' : 'Y'; return x; });
const IT = (id, mgr, mat, team, st) => ({ itemId: id, customer: 'C' + id, itemName: '품목' + id, manager: mgr, team: team || '동부', materials: mat, status: st || '활성', registeredAtRaw: SER('2026-01-01'), materialsUpdatedAtRaw: '' });
const items = [IT('9', '박도윤', '폴리에틸렌'), IT('12', '박도윤', '폴리에틸렌'), IT('13', '김하늘', '폴리에틸렌'), IT('20', '김하늘', 'PP'), IT('21', '김하늘', 'PP'), IT('31', '김하늘', '테프론'), IT('40', '이남부', '나일론', '남부'),
  IT('50', '박도윤', '황산'), IT('60', '박도윤', '고무'), IT('61', '박도윤', '고무'), IT('62', '박도윤', '고무'), IT('63', '박도윤', '고무'), IT('70', '박도윤', '폴리에틸렌', '동부', '비활성')];
const POST = (id, name, day, pub, k, open, kind) => [id, 'M', name, name + ' 제목', '요약', 'https://www.sunsirs.com/x-1.html', pub, SER(day), kind === undefined ? '리포트' : kind, open || '준비', k];
const REF = JSON.stringify([{ t: 'icis.com', u: 'https://www.icis.com/a' }, { t: '나쁜 주소', u: 'javascript:alert(1)' }]);
const postRows = [POST('OLD', '폴리에틸렌', '2026-12-21', '2026-12-18', '[]'), POST('N1', '폴리에틸렌', '2026-12-28', 'x', '', '', ''),
  POST('R1', '폴리에틸렌', '2026-12-28', '2026-12-25', REF), POST('R2', 'PP', '2026-12-28', SER('2026-12-25', 0), '숫자만·재시도1'), POST('R3', 'R22', '2026-12-28', '2026-12-25', '깨진값'),
  POST('R4', '벤젠', '2026-12-29', '2026-12-25', '[]', '공개')];
const users = [{ name: '관리자', email: 'admin@x', role: '팀장', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }, { name: '박도윤', email: 'park@x', role: '담당', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }];
const C = (id, post, item, name, email) => ({ commentId: id, postId: post, itemId: item, authorEmail: email, authorName: name, authorRole: '담당', parentCommentId: '', content: '확인', createdAtRaw: SER('2026-12-28', 9) });
const comments = [C('c1', 'R1', '9', '박도윤', 'park@x'), C('c2', 'R1', '13', '관리자', 'admin@x')];
const base = { viewer: users[0], postRows, items, comments, users, leadScope: '자기팀', rawRows: raw, priceRows: price, sourceRows: src, nowMs: NOW };
const r = V.buildReportsResponse(base), by = id => r.posts.find(x => x.id === id);

// 1) 주차·요일
t('V1 이번 주 = 12/28(월)~1/1(금), 지난주 있음·다음 주 없음', r.week.start === '2026-12-28' && r.week.end === '2027-01-01' && r.week.isCurrent && r.week.prev === '2026-12-21' && r.week.next === null, r.week);
t('V2 이번 주 리포트만(뉴스 N1·지난주 OLD 제외), 준비·공개 모두, 순서 = 날짜 → 시트 줄', r.posts.map(x => x.id).join() === 'R1,R2,R3,R4' && by('R1').ready === true && by('R4').ready === false, r.posts.map(x => x.id));
t('V3 요일 탭 5개: 월 수지 3건 · 화 용제·화학 1건(오늘) · 수~금은 앞으로', r.days.map(d => d.posts).join() === '3,1,0,0,0' && r.days[0].series === '수지' && r.days[1].isToday && !r.days[1].future && r.days[2].future, r.days);
const old = V.buildReportsResponse(Object.assign({}, base, { week: '2026-12-23' }));
t('V4 지난주 고르기(그 주 아무 날) → OLD만 · 다음 주 = 이번 주', old.week.start === '2026-12-21' && !old.week.isCurrent && old.posts.map(x => x.id).join() === 'OLD' && old.week.next === '2026-12-28', old.week);
t('V5 잘못된 week 값은 이번 주로', ['abc', '2026-99-99', null, 5].every(w => V.buildReportsResponse(Object.assign({}, base, { week: w })).week.start === '2026-12-28'));

// 2) 시세
const p1 = by('R1').prices[0];
t('P1 시세는 게시물 기준일(12/25)까지 — 12/28 값 9,999가 섞이지 않음, 1주 +0.4%', p1.value === 9040 && p1.date === '2026-12-25' && p1.w1 === 0.4, p1);
t('P2 부가세 제외 달러 = 9040÷1.13÷7 = 1142.86 · 환율 함께', p1.usd === 1142.86 && p1.fx === 7, p1);
t('P3 6개월은 자료 있음(+13%), 1개월·3개월은 6/20 값과 비교, 1년은 자료 없음 → null', p1.m6 === 13 && p1.y1 === null, p1);
t('P4 작은 차트 = 최근 90일 점(6/20 제외, 12/18·12/25)', JSON.stringify(p1.spark) === '[["2026-12-18",9000],["2026-12-25",9040]]', p1.spark);
t('P5 환율이 빈칸이면 달러 null(원래 값만)', by('R2').prices[0].usd === null && by('R2').prices[0].value === 7910, by('R2').prices);
t('P6 G열이 시트 날짜 숫자여도 기준일로 읽음', by('R2').pubDate === '2026-12-25', by('R2').pubDate);
const many = []; for (let i = 0; i < 80; i++) many.push(PR(P.addDays('2026-10-07', i), 'LLDPE', '435', 'LLDPE', 9000 + i));
const sp = V.buildReportsResponse(Object.assign({}, base, { priceRows: many })).posts.find(x => x.id === 'R1').prices[0].spark;
t('P7 차트 점은 최대 30개, 처음과 끝 값은 그대로', sp.length === 30 && sp[0][0] === '2026-10-07' && sp[29][0] === '2026-12-25', sp.length);

// 3) 원가 사슬
t('H1 주원자재 카드: 폴리에틸렌 → 1순위 나프타(−1%), 시세 없는 2순위 에틸렌은 빠짐', by('R1').chain.kind === 'main' && by('R1').chain.raws.length === 1 && by('R1').chain.raws[0].name === '나프타' && by('R1').chain.raws[0].rank === 1 && by('R1').chain.raws[0].price.w1 === -1, by('R1').chain);
t('H2 기초 원료 카드(R22): 연결된 테프론의 2순위 형석', by('R3').chain.kind === 'base' && by('R3').chain.raws.length === 1 && by('R3').chain.raws[0].name === '형석' && by('R3').chain.raws[0].rank === 2, by('R3').chain);
t('H3 2순위 시세가 없으면(벤젠 ← 나일론 2순위 암모니아) 빈 목록 → 화면이 띠를 안 그림', by('R4').chain.raws.length === 0, by('R4').chain);

// 4) 근거
t('K1 근거 칩: http(s) 주소만', by('R1').refs.length === 1 && by('R1').refs[0].t === 'icis.com' && by('R1').numbersOnly === false, by('R1').refs);
t('K2 숫자만(재시도 표시 포함) → numbersOnly · 근거 없음', by('R2').numbersOnly === true && by('R2').refs.length === 0);
t('K3 K열이 깨졌거나 [] → 빈 근거(오류 없음)', by('R3').refs.length === 0 && by('R4').refs.length === 0 && by('R3').numbersOnly === false);

// 5) 담당 묶음·✓
t('G1 폴리에틸렌: 담당 2묶음, 담당 본인 댓글만 ✓ → 1/2(관리자 댓글로는 김하늘 ✓ 아님)', by('R1').groupCount === 2 && by('R1').confirmedGroups === 1 && by('R1').items.filter(x => x.manager === '김하늘').every(x => !x.confirmed && x.commentCount === 1), by('R1').items.map(x => [x.itemId, x.confirmed]));
t('G2 기초 원료 카드(R22)에 테프론 품목 연결(원자재마스터 rawMap)', by('R3').items.map(x => x.itemId).join() === '31');
t('G3 볼 수 있는 품목이 없는 카드(벤젠 — 남부 품목)도 카드는 나옴, 품목 0건', by('R4') && by('R4').items.length === 0 && by('R4').groupCount === 0);
t('G4 요일 탭 담당 확인 수 합계(월: 묶음 4 · 확인 1)', r.days[0].groups === 4 && r.days[0].confirmedGroups === 1, r.days[0]);

// 6) 기초 원료 띠
t('S1 순서 = 활성 품목 수(나프타 3 · 프로필렌 2 · 이름 순 R22·벤젠·황 1), 비활성 품목은 안 셈', r.strip.map(x => x.name + x.items).join() === '나프타3,프로필렌2,R221,벤젠1,황1', r.strip);
t('S2 사용=N(부타디엔 — 품목 4개)은 빠짐', !r.strip.some(x => x.name === '부타디엔'));
const rawM = [], itM = [], prM = [], srcM = []; for (let i = 0; i < 9; i++) { rawM.push(['X' + i, '원자재' + i, '', '활성', '', '원료' + i, '수지', '', '없음']); itM.push(IT('1' + i, '박도윤', '원자재' + i)); prM.push(PR('2026-12-25', '원료' + i, '9' + i, 'x', 100)); const s = Array(13).fill(''); s[0] = '원료' + i; s[12] = 'Y'; srcM.push(s); }
t('S3 최대 6칸', V.buildReportsResponse(Object.assign({}, base, { rawRows: rawM, items: itM, priceRows: prM, sourceRows: srcM })).strip.length === 6);
t('S4 지난주를 보면 띠도 그 주까지 값(나프타 12/25)', old.strip[0].name === '나프타' && old.strip[0].date === '2026-12-25' && V.buildReportsResponse(Object.assign({}, base, { week: '2026-12-14' })).strip[0].date === '2026-12-18');
t('S5 빈 시트여도 오류 없이 빈 화면', (() => { const e = V.buildReportsResponse({ viewer: users[0], postRows: [], items: [], comments: [], users, rawRows: [], priceRows: [], sourceRows: [], nowMs: NOW }); return e.ok && e.posts.length === 0 && e.strip.length === 0 && e.days.length === 5; })());

(async () => {
  // 7) getReportsTest — 관리자만, 시트 읽기 전에 막음, 쓰기 없음
  const IDX = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const i0 = IDX.indexOf('exports.getReportsTest = '), body = IDX.slice(i0, IDX.indexOf('\n};\n', i0) + 4);
  const run = async (email, authOk) => {
    const log = { reads: 0, ranges: [] }; let out = null;
    const S = require('../lib/sheetsClient');
    const ctx = { exports: {}, Object, Date, String, encodeURIComponent, setCors() {}, gzipJson_() {}, firestore: {}, SPREADSHEET_ID: 'x', SHEET_POST_NAME: '시황게시물', POLL_USER_RANGE: 'U', POLL_ITEM_RANGE: 'I', POLL_COMMENT_RANGE: 'C', POLL_SETTINGS_RANGE: 'S', RAW_LINK_RANGE: 'R',
      isAdminViewer_: v => v.email === 'admin@x', authenticateSession: async () => authOk === false ? { ok: false, status: 401, error: 'SESSION_NOT_FOUND' } : { ok: true, email, timings: {} }, authFailureResponseBody_: (ms, a) => ({ ok: false, error: a.error }),
      getSheetsClient: async () => ({}), batchGetValues: async (c, id, rg) => { log.reads++; log.ranges = rg; return rg.map((x, i) => ({ values: [[['관리자', 'admin@x', '팀장', '동부', '', '', '활성']], postRows, [], [], [], raw, price, src][i] })); },
      rowsToUsers: () => users, rowsToItems: S.rowsToItems, rowsToComments: S.rowsToComments, parseSettings: S.parseSettings, feedEngine: F, reportView: V };
    vm.createContext(ctx); vm.runInContext(body, ctx);
    const res = { status(s) { this.s = s; return this; }, json(o) { out = { s: this.s, o }; }, send() {} };
    await ctx.exports.getReportsTest({ method: 'POST', body: { sessionToken: 't' } }, res);
    return { out, log };
  };
  let a = await run('park@x');
  t('A1 관리자가 아니면 FORBIDDEN · 시트를 읽지 않음', a.out.o.ok === false && a.out.o.error === 'FORBIDDEN' && a.log.reads === 0, a.out);
  a = await run('admin@x', false);
  t('A2 세션이 없으면 401 · 시트를 읽지 않음', a.out.s === 401 && a.log.reads === 0);
  a = await run('admin@x');
  t('A3 관리자는 OK · 시트 읽기 1번(범위 8개, 시황게시물은 K열까지)', a.out.o.ok === true && a.log.reads === 1 && a.log.ranges.length === 8 && decodeURIComponent(a.log.ranges[1]) === '시황게시물!A2:K', a.log);
  t('A4 응답에 날짜·주차·띠·게시물이 모두 있음', a.out.o.week && a.out.o.days.length === 5 && Array.isArray(a.out.o.strip) && Array.isArray(a.out.o.posts));
  t('A5 쓰기 코드 없음(update·append·create·set 호출 없음)', !/\.(update|append|create|set|add|delete)\(|withIdempotency|getCommentWriteClient_/.test(body));

  // 8) 이슈 메일: 리포트 고정 댓글이 있을 때만 시세 + 원자재마스터를 한 번에 읽어 rawMap을 넘김
  const j = IDX.indexOf("let priceRows = null, rawMap = null;"), mail = IDX.slice(j, IDX.indexOf('const summary', j));
  t('M1 읽기는 "리포트 고정 댓글이 있을 때" 안에서만, 시세·원자재마스터 1번에', /if \(pins\.some\([\s\S]*?=== '리포트'; \}\)\) \{\s*const pv = await batchGetValues\(client, SPREADSHEET_ID, \[encodeURIComponent\('시황-시세!A2:K'\), RAW_LINK_RANGE\]/.test(mail) && (mail.match(/batchGetValues/g) || []).length === 1);
  t('M2 planIssueMail에 rawMap을 넘김', /planIssueMail\(\{[^}]*priceRows, rawMap \}\)/.test(mail));
  const M = require('../lib/issueMail');
  const plan = M.planIssueMail({ nowMs: NOW, pins: [{ commentId: 'c1', postId: 'R1', itemId: '9', pinnedByEmail: 'admin@x', pinnedByName: '관리자', pinnedAtMs: NOW - 1000 }], allUsers: users, allComments: comments, allItems: items,
    allPosts: [{ id: 'R1', materialName: '폴리에틸렌', title: 't', summary: 's', link: '', kind: '리포트', createdAtRaw: SER('2026-12-28') }], priceRows: price, rawMap: F.rawMaterialLinkMap(raw) });
  t('M3 품목 줄 = "품목9 외 1건(박도윤 담당)"(같은 담당 활성 품목 2건)', plan.recipients[0].entries[0].groupText === ' 외 1건(박도윤 담당)', plan.recipients[0] && plan.recipients[0].entries[0].groupText);
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
