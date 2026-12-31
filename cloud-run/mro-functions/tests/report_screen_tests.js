// 2026-12-29 시황 리포트 5-나 — 「시황 리포트 [준비]」 화면(feed.html). 실제 서버 계산(lib/reportView.js) 응답을 실제 화면 함수로 그려 글자를 확인
// 실행: node tests/report_screen_tests.js   (가짜 값만 — 시트·네트워크·브라우저 안 씀)
const fs = require('fs'), path = require('path'), vm = require('vm');
const V = require('../lib/reportView'), F = require('../lib/feedEngine');
let pass = 0, fail = 0;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8').replace(/\r\n/g, '\n');
const fn = (name) => { const m = new RegExp('\\n(async )?function ' + name + '\\(').exec(H); if (!m) throw new Error('못 찾음 ' + name); const r = H.slice(m.index + 1), f = r.slice(0, r.indexOf('\n')); return /\}\s*(\/\/.*)?$/.test(f) && (f.match(/\{/g) || []).length === (f.match(/\}/g) || []).length ? f + '\n' : r.slice(0, r.search(/\n\s{0,2}\}\n/) + 1) + '}\n'; };
const block = H.slice(H.indexOf('// ==== 시황 리포트 [준비]'), H.indexOf('// ==== 사용자 현황 (관리자 전용) ===='));
const view = { innerHTML: '', on: {}, addEventListener(k, f) { this.on[k] = f; }, querySelector: () => null };
const ctx = { console, Date, Math, JSON, Object, String, Number, Array, Set, setTimeout, clearTimeout, AbortController, isNaN, document: { getElementById: (id) => (id === 'reports-view' ? view : null), activeElement: null },
  session: { sessionToken: 'x', email: 'admin@x', name: '관리자', role: '팀장' }, ADMIN_EMAIL: 'admin@x', currentView: 'reports', confirm: () => true, alert: (m) => { ctx.alerted = m; },
  generatingReportPromptFor_: new Set(), reportPromptCache_: {}, restoreOpenReportPrompts_: () => {}, generateReportPrompt: async () => {}, compErrorText_: (r) => '실패 ' + ((r && r.error) || ''),
  threadSeenMap: {}, threadSeenMapLoaded: true, notifNewPostsCache: { items: [] }, feedState: { posts: [] }, updateNotifBadge: () => {}, markThreadSeenRemote_: async (p, i) => { ctx.seen = [p, i]; } };
vm.createContext(ctx);
['escapeHtml', 'fmtTime', 'initials', 'roleClass', 'canReply', 'notifPairKey_', 'notifUnitId_', 'notifUnits_', 'notifMore_', 'hasUnreadReply', 'hasAwaitingReply', 'markThreadSeenLocal', 'computeNotifPairsForTab_'].forEach((n) => vm.runInContext(fn(n), ctx));
vm.runInContext(block + '\nthis.rpt = () => rpt_;', ctx);

const SER = (d, h) => Date.parse(d + 'T00:00:00Z') / 86400000 + 25569 + (h || 6) / 24;
const raw = [['RM1', '폴리에틸렌', '', '활성', '', '나프타, 에틸렌', '수지', '', 'LLDPE, LDPE'], ['RM2', 'PP', '', '활성', '', '프로필렌', '수지', '', 'PP'], ['RM3', '불화소다', '', '활성', '', '형석, 소다애시', '수지', '', '없음'], ['RM4', '전분', '', '활성', '', '', '수지', '', '전분']];
const PR = (d, n, id, item, v) => [d, n, 'SunSirs', id, item, v, 'CNY', '위안/톤', 'Y', 7, ''];
const price = [PR('2026-06-20', 'LLDPE', '1', 'LLDPE', 8000), PR('2026-12-18', 'LLDPE', '1', 'LLDPE', 9000), PR('2026-12-25', 'LLDPE', '1', 'LLDPE', 9040), PR('2026-12-25', 'LDPE', '2', 'LDPE', 10000), PR('2026-12-25', 'PP', '3', 'PP', 7910), PR('2026-12-18', '나프타', '4', 'Naphtha', 7000), PR('2026-12-25', '나프타', '4', 'Naphtha', 6930),
  PR('2026-12-25', '에틸렌', '5', 'Ethylene', 6000), PR('2026-12-25', '형석', '6', 'Fluorite', 3000), PR('2026-12-25', '소다애시', '7', 'Soda ash', 1200), PR('2026-12-25', '전분', '8', 'Starch', 2800)];
const src = ['나프타'].map((n) => { const x = [n].concat(Array(11).fill('')); x[12] = 'Y'; return x; });
const IT = (id, mgr, mat, nm) => ({ itemId: id, customer: 'C' + id, itemName: nm || '품목' + id, manager: mgr, team: '동부', materials: mat, status: '활성', registeredAtRaw: SER('2026-01-01'), materialsUpdatedAtRaw: '' });
const items = [IT('9', '박도윤', '폴리에틸렌', '<b>비닐</b>'), IT('12', '박도윤', '폴리에틸렌'), IT('13', '김하늘', '폴리에틸렌'), IT('20', '김하늘', 'PP'), IT('31', '김하늘', '불화소다'), IT('41', '관리자', '전분')];
const POST = (id, name, k) => [id, 'M', name, name + ' 제목', name + ' 요약', 'https://www.sunsirs.com/x-' + { '폴리에틸렌': 1, PP: 3, '형석': 6, '전분': 8 }[name] + '.html', '2026-12-25', SER('2026-12-28'), '리포트', '준비', k];
const LONG = 'L'.repeat(120);
const postRows = [POST('R1', '폴리에틸렌', JSON.stringify([{ t: LONG, u: 'https://www.icis.com/a' }, { t: 'www.sunsirs.com', u: 'https://www.sunsirs.com/b"x' }])), POST('R2', 'PP', '[]'), POST('R3', '형석', '숫자만·재시도1'), POST('R4', '전분', '[]')];
const users = [{ name: '관리자', email: 'admin@x', role: '팀장', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }, { name: '박도윤', email: 'park@x', role: '담당', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }];
const C = (id, post, item, who, email, parent) => ({ commentId: id, postId: post, itemId: item, authorEmail: email, authorName: who, authorRole: '담당', parentCommentId: parent || '', content: id + ' 내용', createdAtRaw: SER('2026-12-28', 9) });
const build = (comments) => JSON.parse(JSON.stringify(V.buildReportsResponse({ viewer: users[0], postRows, items, comments, users, leadScope: '자기팀', rawRows: raw, priceRows: price, sourceRows: src, nowMs: Date.parse('2026-12-29T08:00:00+09:00') })));
const draw = (comments) => { const s = ctx.rpt(); s.data = build(comments || []); s.day = 1; s.loading = false; ctx.renderReports_(); return view.innerHTML; };
const card = (h, id) => { const i = h.indexOf('id="post-' + id + '"'); const j = h.indexOf('<div class="post-card"', i); return h.slice(i, j < 0 ? undefined : j); };
const plain = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

let h = draw(), r1 = card(h, 'R1'), r2 = card(h, 'R2'), r3 = card(h, 'R3'), r4 = card(h, 'R4');
// 5-1-2 여섯 항목
t('U1 K열 []인 카드(PP)는 근거 줄 자체가 없음 · 있는 카드는 있음', !/요약 근거/.test(r2) && /요약 근거/.test(r1));
t('U2 근거 제목 120자: 글자는 그대로 두고 한 줄 자르기 모양(ellipsis)', r1.indexOf('<i>' + LONG + '</i>') > 0 && /#reports-view \.ai4-src a i \{[^}]*text-overflow: ellipsis; white-space: nowrap/.test(H));
t('U3 숫자만 카드 「AI 요약 준비 중」 · 다른 카드엔 없음', /AI 요약 준비 중/.test(r3) && !/AI 요약 준비 중/.test(r1));
t('U4 근거 주소의 따옴표를 막고 새 창·noopener · 사이트 이름 앞 www. 뺌', r1.indexOf('b&quot;x') > 0 && r1.indexOf('b"x') < 0 && (r1.match(/target="_blank" rel="noopener"/g) || []).length === 3 && /<i>sunsirs\.com<\/i>/.test(r1));
// 확정 시안
t('U5 시세 2개: 첫째 크게(t4)·둘째 아래 한 줄(t2)', (r1.match(/class="t2"/g) || []).length === 1 && /주원자재 · LLDPE/.test(r1) && /<span class="n">LDPE<\/span>/.test(r1) && !/class="t2"/.test(r2));
t('U6 사슬 「폴리에틸렌의 기초 원료 [1순위 나프타][2순위 에틸렌]」', /폴리에틸렌 의 기초 원료 1순위 나프타 ▼1\.0% 2순위 에틸렌/.test(plain(r1)), plain(r1).slice(0, 700));
t('U7 기초 원료 카드 「형석과 함께 쓰는 원료 [소다애시]」(순위 글자 없음) · 와/과 구분', /형석 과 함께 쓰는 원료 소다애시/.test(plain(r3)) && ctx.rptWa_('가성소다') === '와' && ctx.rptWa_('PP') === '와' && ctx.rptWa_('PVDF') === '와' && ctx.rptWa_('MIBK') === '와' && ctx.rptWa_('PAM') === '과');
t('U8 시세 있는 기초 원료가 없으면 띠 없음(전분)', !/기초 원료<\/span><\/span>/.test(r4) && !/class="f1"/.test(r4));
t('U9 남의 담당 묶음 = 시험 댓글 쓰기 + ✓ 안 됨 안내 · 내가 담당인 묶음 = 첫 댓글 남기기', /시험 댓글 쓰기/.test(r1) && /박도윤 담당 댓글만/.test(r1) && /첫 댓글 남기기/.test(r4) && /품목 1건 모두 확인/.test(r4) && !/시험 댓글/.test(r4));
t('U10 품목 이름의 태그는 글자로만', r1.indexOf('<b>비닐</b>') < 0 && r1.indexOf('&lt;b&gt;비닐') > 0);
t('U11 주차 = 목요일 기준: 12/28→12월 5주차, 11/30→12월 1주차, 1/4→1월 1주차', /12월 5주차 \(12\/28~1\/1\)/.test(ctx.rptWeekLabel_('2026-12-28', '2027-01-01')) && /2026년 12월 1주차/.test(ctx.rptWeekLabel_('2026-11-30', '2026-12-04')) && /2027년 1월 1주차/.test(ctx.rptWeekLabel_('2027-01-04', '2027-01-08')));
t('U12 6개월 자료가 있으면 3개월 칸이 펼침 단추', /it more/.test(r1) && !/it more/.test(r2));
// ✓ 규칙
h = draw([C('a1', 'R1', '12', '관리자', 'admin@x')]); r1 = card(h, 'R1');
t('U13 관리자 댓글만 있으면 ✓ 안 됨 · 댓글은 보임 · 담당 댓글 전 안내', /확인 0\/2/.test(r1) && /a1 내용/.test(r1) && /박도윤 담당 댓글 전이에요/.test(r1));
h = draw([C('a1', 'R1', '12', '박도윤', 'park@x')]); r1 = card(h, 'R1');
t('U14 담당 본인 댓글이면 묶음 전체 ✓(품목 2건) · 요일 탭 숫자 1', /확인 1\/2/.test(r1) && (r1.match(/<span class="ok">✓<\/span>/g) || []).length === 2 && /담당 확인 <b>1\//.test(h));
t('U15 수정·삭제는 내 댓글에만', !/comment-delete-btn/.test(r1) && /comment-reply-btn/.test(r1));
// 쓰기
(async () => {
  let sent = null, next = null, loads = 0;
  ctx.postCommentRemote_ = async (p, i, c, par) => { sent = [p, i, c, par]; return next; }; ctx.updateCommentRemote_ = async () => ({ ok: true, updatedPost: null }); ctx.deleteCommentRemote_ = async () => ({ ok: true, updatedPost: null }); ctx.callApi = async () => { throw new Error('부르면 안 됨'); };
  ctx.fetch = async (u, o) => { loads++; ctx.url = u; ctx.body = JSON.parse(o.body); return { json: async () => build([C('z9', 'R1', '9', '관리자', 'admin@x')]) }; };
  draw(); ctx.rptCmpOpen_('R1', '9', ''); ctx.rpt().cmp.text = '  글  ';
  next = { ok: false, error: 'ITEM_NOT_LINKED' }; await ctx.rptSend_();
  t('U16 대표 품목ID(묶음에서 가장 작은 9)로 보냄 · 앞뒤 공백 뺌', JSON.stringify(sent) === '["R1","9","글",null]', sent);
  t('U17 ITEM_NOT_LINKED 안내 + [새로고침] · 쓰던 글 유지', /연결이 바뀌어 댓글을 남길 수 없습니다/.test(view.innerHTML) && /rptRefresh_/.test(view.innerHTML) && ctx.rpt().cmp.text === '  글  ' && !ctx.rpt().cmp.busy);
  const wr = build([C('n1', 'R1', '9', '박도윤', 'park@x')]).posts.find((p) => p.id === 'R1'); next = { ok: true, updatedPost: wr }; loads = 0; await ctx.rptSend_();
  t('U18 성공 + updatedPost 있음 → 바로 반영·다시 안 읽음·댓글 창 닫힘', loads === 0 && /n1 내용/.test(view.innerHTML) && ctx.rpt().cmp === null && ctx.rpt().data.days[0].confirmedGroups === 1);
  draw([C('m1', 'R1', '9', '관리자', 'admin@x')]); ctx.rptEdit_('R1', 'm1'); ctx.rpt().edit.text = '고침'; loads = 0; await ctx.rptEditSave_();
  t('U19 준비 리포트 수정(updatedPost null) → getReportsTest 다시 읽음', loads === 1 && /getReportsTest$/.test(ctx.url) && /z9 내용/.test(view.innerHTML) && ctx.body.week === undefined);
  loads = 0; await ctx.rptDel_('R1', 'z9'); t('U20 삭제(updatedPost null)도 다시 읽음', loads === 1 && ctx.rpt().delId === '');
  // 품목별 답변 안내(12/30 재홍님): 댓글이 달린 뒤가 아니라 쓰기 전 글칸에
  const form = (h) => { const i = h.indexOf('class="rv-cmp"'); return i < 0 ? '' : h.slice(i, h.indexOf('</div></div>', i)); };
  ctx.rpt().cmp = null; draw(); ctx.rptCmpOpen_('R1', '9', ''); let f = form(view.innerHTML);
  t('G1 품목 2건 이상 첫 댓글: 글칸 위에 안내 + 품목 이름이 흐린 글로(태그는 글자로만)', /품목별 답변 권장/.test(f) && f.indexOf('placeholder="&lt;b&gt;비닐&lt;/b&gt; : &#10;품목12 : "') > 0 && f.indexOf('<b>비닐') < 0 && /min-height:62px/.test(f), f);
  t('G2 흐린 글은 보내지 않음(글은 빈칸)', ctx.rpt().cmp.text === '' && /><\/textarea>/.test(f));
  ctx.rptCmpClose_(); ctx.rptCmpOpen_('R2', '20', ''); f = form(view.innerHTML);
  t('G3 품목 1건이면 안내 없음', !/품목별 답변|min-height/.test(f) && /확인 내용을 입력하세요/.test(f), f);
  ctx.rptCmpClose_(); draw([C('q1', 'R1', '9', '박도윤', 'park@x')]); ctx.rptCmpOpen_('R1', '9', 'q1'); f = form(view.innerHTML);
  t('G4 답장에는 안내 없음', !/품목별 답변/.test(f) && /답장을 입력하세요/.test(f), f);
  t('G5 달린 댓글 머리는 「이 담당의 댓글」만', /content: '💬 이 담당의 댓글';/.test(H) && !H.includes('담당의 댓글 (품목별 답변 권장)'));
  ctx.rptCmpClose_();
  // 한글 조합
  ctx.rptCmpOpen_('R1', '9', 'z9'); const before = view.innerHTML; view.on.compositionstart(); ctx.rpt().cmp.text = 'ㄱ'; ctx.renderReports_();
  const same = view.innerHTML === before; ctx.rpt().cmp.text = '김'; view.on.compositionend(); await new Promise((r) => setTimeout(r, 5));
  t('U21 한글 조합 중 다시 그리지 않음 → 끝나면 그림', same && /김<\/textarea>/.test(view.innerHTML));
  t('U21b 새 화면에 oncompositionstart="…" 방식 없음(브라우저에서 동작 안 함)', !/<textarea[^>]*oncomposition/.test(block));
  // 늦게 온 응답
  let rel; const slow = new Promise((r) => { rel = r; }); ctx.fetch = async () => { await slow; return { json: async () => ({ ok: false, error: '늦음' }) }; }; const a = ctx.loadReportsPage({ week: '2026-12-21' });
  ctx.fetch = async () => ({ json: async () => build([]) }); await ctx.loadReportsPage(); rel(); await a; t('U22 늦게 온 옛 응답은 버림', ctx.rpt().err === '' && ctx.rpt().loading === false);
  // 알림 숫자·읽음 키 (4-7)
  const cm = [{ authorEmail: 'park@x', createdAt: '2026-12-28T01:00:00Z' }], rep = { id: 'P1', items: [{ itemId: '12', repItemId: '9', groupSize: 2, comments: cm }, { itemId: '9', repItemId: '9', groupSize: 2, comments: cm }] }, news = { id: 'P2', items: [{ itemId: '12', comments: cm }, { itemId: '9', comments: cm }] };
  t('U23 알림 단위: 리포트 묶음 1건 · 뉴스는 품목마다(예전 그대로)', ctx.notifUnits_(rep.items).length === 1 && ctx.notifUnits_(news.items).length === 2 && ctx.notifMore_(rep.items[0]) === ' 외 1건' && ctx.notifMore_(news.items[0]) === '');
  ctx.notifNewPostsCache = { items: [rep, news] }; const pr = ctx.computeNotifPairsForTab_('댓글 필요').map((x) => x.postId + '-' + x.itemId).join();
  t('U24 「댓글 필요」 목록: 리포트는 대표 품목ID 1건 + 뉴스 2건', pr === 'P1-9,P2-12,P2-9', pr);
  ctx.markThreadSeenLocal('P1', '12'); const s1 = ctx.seen.join(); const un = ctx.hasUnreadReply('P1', rep.items[0]); ctx.markThreadSeenLocal('P2', '12');
  t('U25 읽음 기록: 리포트는 대표(9)로 보내고 묶음 모두 읽음 · 뉴스는 그 품목(12)', s1 === 'P1,9' && un === false && ctx.seen.join() === 'P2,12' && ctx.hasUnreadReply('P2', news.items[1]) === true);
  const srv = F.countNotificationsForViewer({ email: 'admin@x', role: '팀장' }, [], {}, 'admin@x'); t('U26 서버도 같은 이름의 세는 함수를 씀(countUnitKey)', srv && /countUnitKey\(entry\.post\.id, it\)/.test(fs.readFileSync(path.join(__dirname, '..', 'lib', 'feedEngine.js'), 'utf8')));
  // 메뉴·연결
  t('U27 메뉴는 관리자에게만 켬(기본 숨김) · 화면 칸·새로고침 연결', /id="nav-reports"[^>]*style="display:none;"/.test(H) && (H.match(/getElementById\('nav-reports'\)/g) || []).length === 1 && /if \(session\.email === ADMIN_EMAIL\) \{\ndocument\.getElementById\('nav-settings'\)[^\n]*\ndocument\.getElementById\('nav-reports'\)/.test(H) && /<div id="reports-view" style="display:none;"><\/div>/.test(H) && /if \(view === 'reports'\) \{\nloadReportsPage/.test(H));
  t('U28 새 모양(CSS)은 모두 #reports-view 안(다른 화면에 영향 없음)', (() => { const c = H.slice(H.indexOf('/* 시황 리포트 [준비]'), H.indexOf('</style>', H.indexOf('/* 시황 리포트 [준비]'))).replace(/\/\*[\s\S]*?\*\//g, ''); return (c.match(/[^{}]+(?=\{)/g) || []).map((x) => x.trim()).filter((x) => x && !/^@media/.test(x)).every((x) => x.split(',').every((q) => /^\s*(#reports-view|\.rv-tag)/.test(q))); })());
  // v1.19
  t('U29 답장하려던 댓글이 지워졌는지: 답장이고 그 댓글이 묶음에 없을 때만', (() => { const f = ctx.rptParentGone_, g = { comments: [{ commentId: 'c1' }] }; return f({ parentId: 'c2' }, g) && !f({ parentId: 'c1' }, g) && !f({ parentId: '' }, { comments: [] }); })());
  t('U30 첫 댓글: 준비=관리자·담당 본인, 공개=담당 본인만(5-1-3)', (() => { const i = H.indexOf('function rptCanStart_('), src = H.slice(i, H.indexOf('\n', i)); const c = { ADMIN_EMAIL: 'admin@x', session: null }; vm.createContext(c); vm.runInContext(src, c); const can = (em, nm, role, ready) => { c.session = { email: em, name: nm, role: role }; return !!c.rptCanStart_({ ready: ready }, { manager: '박도윤' }); };
    return can('admin@x', '한지훈', '팀장', true) && !can('admin@x', '한지훈', '팀장', false) && can('p@x', '박도윤', '담당', false) && can('p@x', '박도윤', '담당', true) && !can('k@x', '김하늘', '담당', false) && !can('t@x', '이팀장', '팀장', true); })());
  // v1.21 바로 뜨게
  { const cut = (n) => { const i = H.indexOf('\nfunction ' + n + '(') + 1; for (let k = i; ;) { k = H.indexOf('\n}\n', k) + 2; const c2 = H.slice(i, k); try { new vm.Script(c2); return c2; } catch (e) { if (k < i + 2) throw e; } } };
    const store = {}; let calls = 0;
    const c = { RPT_KEEP_KEY_: 'mro_reports_week', RPT_KEEP_VER_: 1, rpt_: { weeks: {}, data: null, pre: null }, session: { email: 'a@x' }, currentView: 'feed', wkTodayIso_: () => '2026-12-29', localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } }, rptFetch_: () => { calls++; return Promise.resolve({ ok: true, today: '2026-12-29', week: { start: '2026-12-28', isCurrent: true } }); } };
    vm.createContext(c); ['rptKeep_', 'rptKept_', 'rptPreload_'].forEach((n) => vm.runInContext(cut(n), c));
    const W = (start, cur, today) => ({ today: today || '2026-12-29', week: { start: start, isCurrent: cur } });
    c.rptKeep_(W('2026-12-28', true)); c.rptKeep_(W('2026-12-21', false));
    t('U31 이번 주만 기기에 저장, 지난주는 메모리에만', JSON.parse(store.mro_reports_week).data.week.start === '2026-12-28' && !!c.rptKept_('2026-12-21') && !!c.rptKept_('2026-12-28') && !!c.rptKept_(null));
    c.rpt_.weeks = {}; t('U32 기기 저장분: 같은 사람·같은 날만', !!c.rptKept_(null) && (c.session.email = 'b@x', !c.rptKept_(null)) && (c.session.email = 'a@x', c.wkTodayIso_ = () => '2026-12-30', !c.rptKept_(null)));
    c.wkTodayIso_ = () => '2026-12-29'; c.RPT_KEEP_VER_ = 2; t('U36 모양 번호가 다르거나 없는 저장분은 쓰지 않음', !c.rptKept_(null) && (c.RPT_KEEP_VER_ = 1, !!c.rptKept_(null)) && (store.mro_reports_week = store.mro_reports_week.replace('"v":1,', ''), !c.rptKept_(null)));
    store.mro_reports_week = '{깨진'; t('U33 저장분이 깨져 있어도 안전', c.rptKept_(null) === null);
    c.rptPreload_(); c.rptPreload_(); t('U34 미리 읽기는 겹쳐 부르지 않음', calls === 1); }
  // 저장분을 그리다 오류가 나면 버리고 새로 읽음(화면이 멈추지 않게) — loadReportsPage 실제 실행
  { const i = H.indexOf('\nasync function loadReportsPage(') + 1; let src = ''; for (let k = i; ;) { k = H.indexOf('\n}\n', k) + 2; src = H.slice(i, k); try { new vm.Script(src); break; } catch (e) { if (k < i + 2) throw e; } }
    let fetched = 0, removed = '', drawn = null; const good = { ok: true, n: 'good', week: { isCurrent: true }, today: 'x' };
    const c = { rpt_: { req: 0, data: null, week: null, day: 0, weeks: { now: 1 }, pre: null }, RPT_KEEP_KEY_: 'mro_reports_week', localStorage: { removeItem: (k) => { removed = k; } }, rptKept_: () => ({ n: 'old', week: { isCurrent: true } }), rptPickDay_: (d) => { if (d.n === 'old') throw new Error('예전 모양'); return 2; }, rptFetch_: () => { fetched++; return Promise.resolve(good); }, rptKeep_() {}, rptPreloadPrev_() {}, compErrorText_: () => 'e', renderReports_: () => { drawn = c.rpt_.data; } };
    vm.createContext(c); vm.runInContext(src, c); let threw = ''; try { await c.loadReportsPage(); } catch (e) { threw = e.message; }
    t('U37 저장분을 못 그리면 버리고 새로 읽어 보임', !threw && fetched === 1 && removed === 'mro_reports_week' && drawn === good && c.rpt_.day === 2 && !c.rpt_.loading, [threw, fetched, removed]);
    let kept = 0; fetched = 0; c.rptKeep_ = () => { kept++; }; c.rptKept_ = () => null; c.console = { error() {} }; c.rptPickDay_ = () => { throw new Error('새 자료도 이상함'); }; c.rpt_.data = null; c.rpt_.week = null; threw = '';
    try { await c.loadReportsPage(); } catch (e) { threw = e.message; }
    t('U38 새 자료도 못 그리면 안내를 보이고 끝(다시 부르지 않음·저장 안 함)', !threw && fetched === 1 && kept === 0 && /그리지 못했어요/.test(c.rpt_.err) && c.rpt_.data === null && drawn === null, [threw, fetched, kept, c.rpt_.err]); }
  { const X = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'index.html'), 'utf8'), n = (z) => (z.match(/removeItem\('mro_session'\)/g) || []).length, m = (z) => (z.match(/removeItem\('mro_session'\); localStorage\.removeItem\('mro_reports_week'\)/g) || []).length;
    t('U35 로그아웃하는 곳(feed 2·index 3) 모두 기기 저장분을 지움 · 미리 읽기는 관리자만', n(H) === 2 && m(H) === 2 && n(X) === 3 && m(X) === 3 && /if \(session\.email === ADMIN_EMAIL\) \{[\s\S]{0,260}setTimeout\(rptPreload_, 1500\)/.test(H)); }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
