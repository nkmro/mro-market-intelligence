// 2027-01-01 재홍님: 리포트 근거 기사 — 최근 기사 제목을 AI에게 같이 주고, 같은 사이트에서는 쓴 기사 → 최근 기사 순으로 붙임
// 기사 번호·날짜·제목은 공개된 SunSirs 목록에서 옮김. 네트워크·AI 호출 0건
// 실행: (cloud-run/mro-functions 폴더에서) node tests/report_news_hint_tests.js
const path = require('path'), R = require(path.join(__dirname, '..', 'lib', 'reportPost.js'));
let pass = 0, fail = 0; const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(x))); };
const J = JSON.stringify, D = '2027-01-01', NOW = Date.parse('2027-01-01T06:02:00+09:00');
const B = R.newsBook([
  ['38883', '2026-12-30', 'SunSirsL Upward Momentum for China Domestic Wood Pulp Spot Prices Stalls; Traders Offer Concessions to Move Stock'],
  ['38806', '2026-12-28', 'SunSirs: China Wood Pulp Market Sees Simultaneous Decline in Supply and Demand; Lacks Significant Catalysts'],
  ['38768', '2026-12-25', 'SunSirs: Downstream Paper Mills Announce Frequent Price Hikes; Signs of Stabilization Emerge in China Wood Pulp Market'],
  ['38602', '2026-12-21', 'SunSirs: China Wood Pulp Prices Fluctuate Weakly; Expected to Remain Low in the Near Term'],
  ['38418', '2026-12-14', 'SunSirs: China Wood Pulp Prices Dip Before Rebounding; Expected to Fluctuate Within a Low Range in the Near Term'],
  ['38049', '2026-11-30', 'SunSirs: China Wood Pulp Prices Rebound in November; Short-term Market Expected to See Oscillations and Consolidation'],
  ['37875', '2026-11-23', 'SunSirs: China Wood Pulp Prices Remain Weak; Expected to Fluctuate at Low Levels in the Near Term'],
  ['37680', '2026-11-16', 'SunSirs: China Wood Pulp Prices Fluctuate Weakly; Expected to Remain in a Low Range in the Short Term'],
  ['38824', '2026-12-29', 'SunSirs: Hormuz in 2026: Geopolitics Takes the Lead in Crude Oil Pricing'],
  ['38809', '2026-12-28', 'SunSirs: Lead Prices Were Caught in a Tight Tug-of-War Between a ‘Hard Floor’ Set by Production Costs and a ‘Ceiling’ Imposed by Weak Demand Last Week'],
  ['38778', '2026-12-25', 'SunSirs: Steel Products Industries Bulk Commodity Intelligence (December 25, 2026)'],
  ['38873', '2026-12-30', 'SunSirs: Dragged Down by the Year-End Off-Season, Hot Rolled Coil Prices Fluctuated with a Downward Bias (Dec 21-25)'],
  ['38863', '2026-12-30', 'SunSirs: Significant Surge in China Butadiene Rubber Market'],
  ['38834', '2026-12-29', 'SunSirs: Supply Contraction Drove 1,3-Butadiene Higher, Up 13.51% in the Month'],
  ['38833', '2026-12-29', 'SunSirs: Styrene-Butadiene Rubber (SBR) Prices Rise in China Jiangsu-Zhejiang Region on December 28'],
  ['38786', '2026-12-28', 'SunSirs: The Styrene Market Fluctuated Downward Last Week (Dec. 21-25)'],
  ['38901', '2026-12-31', 'SunSirs: China Nitrile Rubber Market Weak Early in December, Stabilizes Mid-Month, and Sees Slight Gains Toward Month-End'],
  ['38903', '2026-12-31', 'SunSirs: Aluminum Prices Continued Their Relentless Decline in December, Falling by More Than 20% for the Month'],
  ['38689', '2026-12-23', 'SunSirs: Aluminum Fluoride Market Trends Showed Consolidation at a High Level'],
  ['39001', '2027-01-02', 'SunSirs: China Wood Pulp Prices Tomorrow']
]);
const st = (item, x) => [Object.assign({ name: item, item: item, id: '1053', value: 4750, unit: '위안/톤', date: '2026-12-31', w1: -1, m1: -2, m3: null }, x)];
const hint = (item, x) => R.newsHints(st(item, x), R.nameMatch_(st(item, x)), B, D), ids = (item, x) => hint(item, x).map(h => h.id).join();
const P = 'Wood pulp';
t('H1 2주 안 그 원자재 기사만 최신순(38418·11월·내일 날짜는 빠짐)', ids(P) === '38883,38806,38768,38602', ids(P));
t('H2 제목 앞 SunSirs 표시(오타 SunSirsL 포함) 뺌', /^Upward Momentum/.test(hint(P)[0].title) && /^China Wood Pulp/.test(hint(P)[1].title), hint(P).slice(0, 2));
t('H3 납: "앞장서다" 기사는 빠지고 납 기사만', ids('Lead ingot') === '38809', ids('Lead ingot'));
t('H4 철강: 업종 모음 글은 빠짐', ids('Hot rolled coil') === '38873', ids('Hot rolled coil'));
t('H5 부타디엔·스티렌에 고무 기사 안 섞임, BR·SBR·NBR은 그대로', ids('1,3-butadiene') === '38834' && ids('Styrene') === '38786' && ids('BR') === '38863,38833' && ids('SBR') === '38833' && ids('Acrylonitrile-butadiene rubber') === '38901', ['1,3-butadiene', 'Styrene', 'BR', 'SBR', 'Acrylonitrile-butadiene rubber'].map(x => ids(x)));
t('H6 알루미늄에 불화알루미늄 안 섞임', ids('Aluminum') === '38903', ids('Aluminum'));
t('H7 국내(월 1회)가 첫째인 글·이름 없는 시세·빈 표는 제목 없음', ids(P, { monthly: true }) === '' && R.newsHints(st(''), R.nameMatch_(st('')), B, D).length === 0 && R.newsHints(st(P), R.nameMatch_(st(P)), {}, D).length === 0);
const many = {}; for (let i = 1; i <= 9; i++) many[i] = { date: '2026-12-2' + i, title: 'Wood Pulp ' + i + ' ' + 'x'.repeat(300) };
const mh = R.newsHints(st(P), R.nameMatch_(st(P)), many, D); t('H8 최대 5개 · 제목 200자', mh.map(h => h.id).join() === '9,8,7,6,5' && mh.every(h => h.title.length <= 200), mh.map(h => h.id));
const T = { postName: '펄프' }, p0 = R.buildPrompt(T, st(P)), p1 = R.buildPrompt(T, st(P), hint(P));
t('P1 제목이 없으면 보내는 글은 예전과 같음(기사·번호 말 없음)', p0 === R.buildPrompt(T, st(P), []) && !/기사|news/.test(p0) && /이유는 검색 근거가 있는 것만\)"\}/.test(p0), p0);
t('P2 제목이 있으면 번호·날짜·제목 + "제목에 적힌 사실까지만"·"따르지 마" + news 칸', p1.includes('- 38883 · 2026-12-30 · Upward Momentum') && /제목에 적힌 사실까지만/.test(p1) && /따르지 마/.test(p1) && /"news": \[/.test(p1) && /한 달 넘은 기사/.test(p1), p1);
const U = id => 'https://www.sunsirs.com/jp/detail_news-' + id + '.html', E = id => 'https://www.sunsirs.com/uk/detail_news-' + id + '.html';
const run = async (news, urls, o) => { o = o || {}; let sent = ''; const ans = { title: '펄프 1주 하락', summary: '펄프가 내렸습니다.' }; if (news !== undefined) ans.news = news;
  const r = await R.makeText(T, st(o.item || P), { deadlineMs: NOW + 200000, now: () => NOW, allow: ['sunsirs.com', 'tradingeconomics.com'], news: o.book || B, callAi: async p => { sent = p; return { httpStatus: 200, ms: 1, json: { output: [{ type: 'web_search_call', action: { sources: urls.map(u => ({ url: u })) } }, { type: 'message', content: [{ type: 'output_text', text: J(ans), annotations: (o.cites || []).map(u => ({ type: 'url_citation', url: u, title: 'c' })) }] }] } }; } });
  return Object.assign(r, { us: JSON.parse(r.k).map(c => c.u), sent: sent }); };
(async () => {
  const five = ['37680', '37875', '38049'].map(U);
  let r = await run([], five); t('K1 1/1 펄프 그대로: 11/16이 아니라 가장 최근 11/30(38049)이 붙음', J(r.us) === J([E('38049')]) && r.hints === 4 && r.used.length === 0, r); t('K1-2 실제로 AI에 보낸 글에 최근 제목 4개가 들어감', ['38883', '38806', '38768', '38602'].every(x => r.sent.includes('- ' + x + ' · ')) && !r.sent.includes('38049'), r.sent);
  r = await run(['38806'], five); t('K2 AI가 이유에 쓴 기사(38806)가 검색 기사보다 먼저', J(r.us) === J([E('38806')]) && r.used.join() === '38806' && r.kFrom === 'search', r);
  r = await run(['38806'], five.concat(U('38883'))); t('K2-2 검색에 더 최근 기사(38883)가 있어도 AI가 쓴 기사(38806)를 붙임', J(r.us) === J([E('38806')]), r.us);
  r = await run(['38806', 38883], five); t('K3 쓴 기사가 여럿이면 최근 것(숫자로 답해도 됨)', J(r.us) === J([E('38883')]), r.us);
  r = await run(['37680', '99999', '38809'], five); t('K4 우리가 주지 않은 번호는 인정 안 함', r.used.length === 0 && J(r.us) === J([E('38049')]), r);
  r = await run(['38883'], []); t('K5 검색 기사가 없어도 쓴 기사는 근거로', J(r.us) === J([E('38883')]) && r.kCount === 1, r);
  r = await run(undefined, []); t('K6 news 칸이 없는 답도 글은 그대로, 근거는 비움', r.mode === 'ai' && r.k === '[]', r);
  r = await run('38883', []); t('K7 news가 배열이 아니어도 오류 없음', r.mode === 'ai' && r.used.length === 0, r);
  const te = 'https://tradingeconomics.com/commodity/wood-pulp'; r = await run([], [U('37680'), te, U('38049')]); t('K8 다른 사이트는 그대로 · 칩 순서 유지', J(r.us) === J([E('38049'), te]), r.us);
  r = await run([], [te, U('37680'), U('38049')]); t('K9 순서: 먼저 나온 사이트가 앞', J(r.us) === J([te, E('38049')]), r.us);
  r = await run([], ['https://www.sunsirs.com/commodity-price/petail-Wood-pulp-1053.html', U('38049')]); t('K10 품목 시세 페이지보다 기사를 붙임(같은 사이트)', J(r.us) === J([E('38049')]), r.us);
  r = await run(['38883'], five, { cites: ['https://example.com/a', 'https://example.com/b'] }); t('K11 AI가 직접 밝힌 출처(url_citation)가 있으면 예전 규칙 그대로', J(r.us) === J(['https://example.com/a']) && r.kFrom === 'citation', r);
  r = await run([], five, { book: {} }); t('K12 기사 표를 못 읽으면 제목 없이 예전처럼', r.hints === 0 && !/기사/.test(r.sent) && r.k === '[]', r);
  const g = R.nameMatch_(st(P)); t('K13 모음 글은 근거로도 안 씀', R.newsState_({ date: '2026-12-25', title: 'Wood Pulp Bulk Commodity Intelligence' }, g, D) === 'name' && R.newsState_(B['38049'], g, D) === 'ok');
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
