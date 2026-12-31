// cloud-run/mro-functions/tests/report_monthly_tests.js
// 시황 리포트 7-나 시험: 월 1회 국내 시세(한국환경공단)와 매일 SunSirs 시세가 서로 다른 규칙으로 계산되는지. 2026-12-30
// 네트워크 0건. 가격은 공개 통계 값. 실행: (cloud-run/mro-functions 폴더에서) node tests/report_monthly_tests.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const R = require('../lib/reportPost'), V = require('../lib/reportView'), M = require('../lib/issueMail');
let pass = 0, fail = 0;
const J = JSON.stringify, t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  -> ' + J(x).slice(0, 900))); };
const MON = ['2025-12'].concat(Array.from({ length: 12 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0')));
const BOX = [81.7, 81.6, 82.5, 81.5, 81.1, 81.2, 81.5, 83.8, 91.2, 92.9, 93.5, 93.9, 94.2], NEWS = [126.3, 125.9, 125, 124.7, 123.6, 125, 123.9, 124.5, 125.9, 125.7, 125.8, 126.6, 127.1];
const PE = [584, 585.6, 585.3, 586.6, 615.8, 643.5, 661, 665.3, 656.2, 652.9, 647.1, 646.6, 646.3], FE = [296.5, 308.1, 328.5, 334.6, 341.6, 361.3, 386.1, 382.3, 376.5, 358.9, 346.1, 328.6, 318];
const kr = (nm, id, it, a) => MON.map((m, i) => [m + '-10', nm, '한국환경공단', id, it, a[i], 'KRW', '원/kg', 'Y', '', '']);
const cn = (nm, id, it, a) => a.map(x => [x[0], nm, 'SunSirs', id, it, x[1], 'CNY', '위안/톤', 'Y', x[2] || 6.7, '']);
const price = [].concat(kr('폐지(국내)', 'K010101', '신문지', NEWS), kr('폐지(국내)', 'K010201', '골판지', BOX), kr('폐PE(국내)', 'K020101', '폐PE 플레이크', PE), kr('고철(국내)', 'K060101', '철스크랩', FE),
  cn('폐지', '1254', 'Wastepaper', [['2026-12-16', 1626], ['2026-12-22', 1630], ['2026-12-28', 1582], ['2026-12-29', 1572, 6.6726]]), cn('철광석', '961', 'Iron ore', [['2026-12-22', 800], ['2026-12-29', 808]]), cn('선재', '740', 'Wire Rod', [['2026-12-22', 3500], ['2026-12-29', 3430]]));
const idx = R.priceIndex(price), S = (...n) => R.priceStats(idx, n);

// ── 등락
let a = S('폐지(국내)', '폐지');
t('A1 순서: 골판지(1순위) → 신문지 → 중국 폐지', a.map(x => x.item).join() === '골판지,신문지,Wastepaper', a);
t('A2 국내: 1주 없음 · 1개월 +0.3 · 3개월 +1.4 · 1년 +15.3', J([a[0].w1, a[0].m1, a[0].m3, a[0].y1, a[0].monthly]) === '[null,0.3,1.4,15.3,true]', a[0]);
t('A3 SunSirs: 1주 -3.6 그대로 · 새 칸 없음', a[2].w1 === -3.6 && !('monthly' in a[2]) && !('y1' in a[2]) && Object.keys(a[2]).length === 9, a[2]);
const upto = d => R.priceStats(R.priceIndex(price.filter(r => r[0] <= d)), ['폐지(국내)'])[0];
t('A4 3월의 1개월은 2월과 비교(-1.2), 5월의 3개월은 2월과 비교(-1.6)', upto('2026-03-20').m1 === -1.2 && upto('2026-05-20').m3 === -1.6, [upto('2026-03-20'), upto('2026-05-20')]);
t('A5 비교할 달이 비어 있으면 다른 달로 때우지 않고 없음', R.priceStats(R.priceIndex(price.filter(r => r[0] !== '2026-11-10')), ['고철(국내)'])[0].m1 === null);
t('A6 구분은 출처 칸: 이름에 (국내)가 있어도 SunSirs면 지금 계산', (() => { const x = R.priceStats(R.priceIndex(cn('폐지(국내)', '1254', 'W', [['2026-12-22', 100], ['2026-12-29', 110]])), ['폐지(국내)'])[0]; return x.w1 === 10 && !x.monthly; })());

// ── AI 글·숫자만 글·링크·기준일
const p1 = R.buildPrompt({ postName: '재활용 폐지' }, a);
t('B1 AI 글: 국내는 한국 전국 평균·월 1회, 중국은 중국 내수로 각각', /골판지, 한국 전국 평균 · 월 1회 조사 · 부가세 포함\): 94.2 원\/kg \(2026-12-10 조사\) \/ 등락 1개월 \+0.3%, 3개월 \+1.4%, 1년 \+15.3%/.test(p1) && /SunSirs 항목 Wastepaper, 중국 내수/.test(p1) && /1개월 방향 포함/.test(p1) && !/1주 방향/.test(p1), p1);
t('B2 숫자만 글', R.numbersOnly({ postName: '재활용 폐지' }, a).title === '재활용 폐지 1개월 +0.3%' && /골판지\) 94.2 원\/kg\(2026-12-10 기준, 1개월 \+0.3%\)/.test(R.numbersOnly({ postName: '재활용 폐지' }, a).summary), R.numbersOnly({ postName: '재활용 폐지' }, a));
const link = R.sunsirsLink(a);
t('B3 출처 링크: 국내면 환경공단 페이지 + #항목번호, 중국이면 그대로', link === 'https://www.recycling-info.or.kr/sds/marketIndex.do?menuNo=M130301#K010201' && R.sunsirsLink([a[2]]) === 'https://www.sunsirs.com/commodity-price/petail-Wastepaper-1254.html', link);
t('B4 기준일: 국내가 첫째면 가장 최근(12/29), SunSirs가 첫째면 지금처럼 첫 시세 날짜', R.pubDateOf(a) === '2026-12-29' && R.pubDateOf([{ date: '2026-12-28' }, { date: '2026-12-29' }]) === '2026-12-28');
const nm = R.nameMatch_(S('폐PE(국내)'));
t('B5 근거 이름 규칙: 한글 항목명도 영어 이름으로(아니면 아무 기사나 통과)', !!nm && R.aboutIt_('https://www.icis.com/recycled-polyethylene-price', nm) && !R.aboutIt_('https://www.icis.com/zinc', nm) && R.aboutIt_('https://www.icis.com/occ-price', R.nameMatch_(a)), nm);

// ── 화면 응답
const SER = d => Date.parse(d + 'T00:00:00Z') / 86400000 + 25569 + 6.03 / 24;
const raw = [['RM017', '재활용 폐지', '', '활성', '', '', '목재·천연물', '', '폐지(국내), 폐지'], ['RM055', '재생 폴리에틸렌', '', '활성', '', '', '수지', '', '폐PE(국내)'], ['RM009', '철', '', '활성', '', '철광석, 고철(국내)', '금속', '', '선재'], ['RM099', '시험강', '', '활성', '', '고철(국내)', '금속', '', '선재']];
const IT = (id, m) => ({ itemId: id, customer: '한빛정밀', itemName: '품목' + id, manager: '박도윤', team: '동부', materials: m, status: '활성', registeredAtRaw: SER('2026-01-01'), materialsUpdatedAtRaw: '' });
const PO = (id, n, d, pub, l) => [id, 'M', n, '제목', '요약', l || '', pub, SER(d), '리포트', '준비', '[]'];
const u = [{ name: '한지훈', email: 'a@x', role: '팀장', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }];
const src = ['철광석', '고철(국내)'].map(x => { const r = [x].concat(Array(11).fill('')); r[12] = 'Y'; return r; });
const res = V.buildReportsResponse({ viewer: u[0], postRows: [PO('1', '재활용 폐지', '2027-01-01', '2026-12-29', link), PO('2', '재생 폴리에틸렌', '2026-12-28', '2026-12-10'), PO('3', '철', '2026-12-30', '2026-12-29')],
  items: [IT('1', '재활용 폐지'), IT('2', '재생 폴리에틸렌'), IT('3', '철'), IT('4', '시험강')], comments: [], users: u, leadScope: '자기팀', rawRows: raw, priceRows: price, sourceRows: src, nowMs: Date.parse('2027-01-01T08:00:00+09:00') });
const P = id => res.posts.find(x => x.id === id), w = P('1').prices;
t('C1 국내 값: 부가세 10% 뺀 85.6(94.2÷1.1), 달러 없음', w[0].net === 85.6 && w[0].usd === null && P('2').prices[0].net === 587.5, w[0]);
t('C2 중국 값: 달러는 지금처럼 ÷1.13 ÷환율(1572 → 208.48), net 칸 없음', w[2].usd === Math.round(1572 / 1.13 / 6.6726 * 100) / 100 && !('net' in w[2]) && w[2].w1 === -3.6, w[2]);
t('C3 국내가 큰 시세여도 중국 12/29 값이 잘리지 않음', w.length === 3 && w[2].date === '2026-12-29');
t('C4 국내 차트는 1년(13점), 중국은 최근 90일', w[0].spark.length === 13 && w[2].spark.length === 4);
t('C5 철의 기초 원료: 철광석 1주 그대로 · 고철(국내)은 1주 없고 1개월 -3.2', P('3').chain.raws[0].price.w1 === 1 && P('3').chain.raws[1].price.w1 === null && P('3').chain.raws[1].price.m1 === -3.2, P('3').chain.raws);
t('C6 「기초 원료 1주」 띠에는 월 1회 자료를 넣지 않음', res.strip.map(x => x.name).join() === '철광석', res.strip);
t('C7 응답에 undefined 없음', (function f(o) { return o === undefined ? false : o && typeof o === 'object' ? Object.values(o).every(f) : true; })(res.posts.map(x => [x.prices, x.chain])));

// ── 이슈 메일
const k = M.reportWeekValue(link, idx), c = M.reportWeekValue('https://www.sunsirs.com/commodity-price/petail-Wastepaper-1254.html', idx);
t('D1 메일 값: 국내는 1개월, 중국은 1주 그대로', M.weekValueText(k) === '국내 골판지 94.2 원/kg (2026-12-10 조사, 1개월 +0.3%)' && M.weekValueText(c) === 'Wastepaper 1,572 위안/톤 (2026-12-29 기준, 1주 -3.6%)', [M.weekValueText(k), M.weekValueText(c)]);
const ent = l => ({ commentId: 'c', postId: 'p', itemId: 'i', materialName: '재활용 폐지', postCreatedMs: 0, postSummary: '요약', postTitle: '제목', link: l, isReport: true, weekValue: M.reportWeekValue(l, idx), customer: '한빛정밀', itemName: '박스', groupText: '', authorName: '박도윤', authorRole: '담당', content: '내용', pinnedByName: '한지훈', pinnedByRole: '팀장', pinnedAtMs: 0 });
const mail = l => { const r = { name: '김', sendHour: 17, entries: [ent(l)] }; return M.buildHtml(r) + M.buildText(r); };
t('D2 메일 출처 이름', /출처 보기 \(한국환경공단\)/.test(mail(link)) && /최근 값/.test(mail(link)) && !/SunSirs/.test(mail(link)) && /출처 보기 \(SunSirs\)/.test(mail('https://www.sunsirs.com/x-1254.html')) && /이번 주 값/.test(mail('https://www.sunsirs.com/x-1254.html')));

// ── 화면 그리기(feed.html의 실제 함수)
const F = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const ctx = { rpt_: { ext: {}, pop: {} }, escapeHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') }; vm.createContext(ctx);
vm.runInContext(F.slice(F.indexOf('function rptMd_('), F.indexOf('// 몇 월 몇 주차')) + F.slice(F.indexOf('function rptNum_('), F.indexOf('// ── 화면')) + F.slice(F.indexOf('// 시세 띠: 첫째'), F.indexOf('function rptCard_(')), ctx);
const txt = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), h1 = txt(ctx.rptTicker_(P('1'))), h3 = txt(ctx.rptChain_(P('3')));
t('E1 카드: 12월 조사 · 85.6 원/kg · 1개월·3개월·1년, 큰 시세에 1주 없음', /12월 조사\(12\/10 기준\) 현재 값 85.6 원\/kg 부가세 제외 · 원래 94.2원\/kg 1개월 ▲0.3% 3개월 ▲1.4% 1년 ▲15.3% 최근 1년/.test(h1), h1);
t('E2 아래 줄: 국내 신문지 115.5 / 중국은 1주 있음', /국내 신문지 115.5 원\/kg 1개월/.test(h1) && /중국 폐지\(Wastepaper\) 208.5 달러\/t 1주 ▼3.6%/.test(h1), h1);
t('E3 사슬 칩: 철광석은 1주 값, 고철(국내)은 「1개월」을 붙임', /철광석 ▲1.0%/.test(h3) && /고철\(국내\) 1개월 ▼3.2%/.test(h3), h3);
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
