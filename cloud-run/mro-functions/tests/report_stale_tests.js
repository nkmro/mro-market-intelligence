// cloud-run/mro-functions/tests/report_stale_tests.js
// 시황 리포트 10일 규칙 시험(2026-12-31): 오래된 시세는 게시물에 안 쓰고 관리자 메일 하루 1통. index.js reportBatchTest를 그대로 실행(가짜 시트·AI·메일). 네트워크 0건
// 실행: (cloud-run/mro-functions 폴더에서) node tests/report_stale_tests.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..'), R = require('../lib/reportPost'); let pass = 0, fail = 0; const J = JSON.stringify;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' -> ' + J(x))); };
const cur = {}, galId = require.resolve('google-auth-library', { paths: [dir] });
require.cache[galId] = { id: 'g', filename: 'g', loaded: true, exports: { GoogleAuth: class { async getClient() { return cur.client; } } } };
const V = require('../lib/reportView');
const TODAY = '2027-01-07'; // 목요일 = 기초 화학품
const P = (n, d, v, src) => [d, n, src || 'SunSirs', 1, n + '항목', v, 'CNY', '위안/톤', 'Y', 6.7, ''];
const raw = (id, n, f, i) => [id, n, '', '활성', '', f || '', '기초 화학품', '', i || ''], item = (id, m) => [id, '고객', '품목' + id, '담당', '동부', m, '활성', '', ''];
const RAW = [raw('R1', '생석회', '', '생석회'), raw('R2', '구연산', '', '구연산'), raw('R3', '황산', '', '황산'), raw('R4', '유산반토', '황산', '없음'), raw('R5', '혼합제', '', '옛시세, 새시세'), raw('R6', '국내품', '', '국내'), raw('R7', '시세없음', '', '없음'), raw('R8', '가성소다', '생석회', '가성소다')];
const ITEMS = ['생석회', '구연산', '유산반토', '황산', '혼합제', '국내품', '시세없음', '가성소다'].map((m, i) => item('I' + i, m));
const PRICES = [P('생석회', '2026-12-20', 1), P('생석회', '2026-12-28', 700), P('구연산', '2026-12-27', 5000), P('황산', '2026-12-20', 900), P('옛시세', '2026-12-01', 1), P('새시세', '2027-01-06', 2), P('국내', '2026-11-10', 90, '한국환경공단'), P('가성소다', '2026-12-01', 800)];
const pk = R.pickTargets(RAW, ITEMS, PRICES, '기초 화학품', TODAY), names = pk.targets.map(x => x.postName).join();
t('S1 딱 10일 전(12/28)은 만들고 11일 전(12/27)은 안 만듦', /생석회/.test(names) && !/구연산/.test(names) && J(pk.skipped.find(x => x.material === '구연산')) === '{"code":"R2","material":"구연산","why":"STALE"}', pk);
t('S2 여러 날이 있으면 가장 최근 날로 판단(순서와 무관)', J(R.pickTargets(RAW, ITEMS, PRICES.slice().reverse(), '기초 화학품', TODAY).targets.map(x => x.postName).sort()) === J(pk.targets.map(x => x.postName).sort()));
t('S3 이름 2개 중 1개만 오래되면 그 이름만 빼고 만듦', J(pk.targets.find(x => x.postName === '혼합제').priceNames) === '["새시세"]' && pk.stale.find(x => x.name === '옛시세').skipped === false, pk);
t('S4 월 1회 국내 자료는 58일 전이어도 만듦', /국내품/.test(names) && !pk.stale.some(x => x.name === '국내'), pk);
t('S5 같은 기초 원료(황산)를 쓰는 둘은 모두 빠지고 알림은 한 줄', pk.skipped.filter(x => x.why === 'STALE' && /황산|유산반토/.test(x.material)).length === 2 && pk.stale.filter(x => x.name === '황산').length === 1, pk);
t('S6 주원자재 시세가 오래됐다고 기초 원료 글로 바꾸지 않음(가성소다)', pk.skipped.some(x => x.material === '가성소다' && x.why === 'STALE'), pk);

// 카드(getReportsTest 응답): 제목·요약에 쓴 시세와 카드 큰 값이 같은지. 게시일은 2027-01-06(수)
const card = (steel, plate, o) => {
  const pr = [P('선재', steel, 3500), P('열연강판', plate, 3300, o && o.src)], rr = [['RM009', '철', '', '활성', '', '', '금속', '', '선재, 열연강판']], u = [{ name: 'a', email: 'a@x', role: '관리자', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }];
  const k = R.pickTargets(rr, [item('1', '철')], pr, '금속', '2027-01-06'), ai = k.targets.length ? k.targets[0].priceNames : ['선재', '열연강판'], pub = R.pubDateOf(R.priceStats(k.pidx, ai));
  const res = V.buildReportsResponse({ viewer: u[0], postRows: [['1', 'RM009', '철', 't', 's', '', pub, R.msToSerial(Date.parse('2027-01-06T06:03:00+09:00')), '리포트', '준비', '[]']], items: [], comments: [], users: u, leadScope: '전체', rawRows: rr, priceRows: pr, sourceRows: [], nowMs: Date.parse((o && o.now || '2027-01-06') + 'T08:00:00+09:00') });
  return { ai: ai.join(), card: res.posts[0].prices.map(x => x.name).join() };
};
let c = card('2026-12-20', '2027-01-05'); t('V1 1순위(선재)가 오래되면 카드 큰 값도 열연강판, 선재는 카드에서 빠짐', c.ai === '열연강판' && c.card === '열연강판', c);
c = card('2027-01-05', '2026-12-20'); t('V2 2순위(열연강판)가 오래되면 선재만', c.ai === '선재' && c.card === '선재', c);
c = card('2027-01-05', '2026-12-27'); t('V3 둘 다 10일 안이면 지금처럼 둘 다, 순서 그대로', c.ai === '선재,열연강판' && c.card === '선재,열연강판', c);
c = card('2027-01-05', '2026-12-27', { now: '2027-01-10' }); t('V4 며칠 뒤에 열어도 게시한 날 기준이라 카드가 바뀌지 않음', c.card === '선재,열연강판', c);
c = card('2026-12-20', '2026-12-10'); t('V5 모두 오래된 예전 게시물은 카드를 비우지 않고 그대로', c.card === '선재,열연강판', c);
c = card('2026-12-20', '2026-12-10', { src: '한국환경공단' }); t('V6 월 1회 국내 자료는 카드에서도 빠지지 않음', c.card === '열연강판', c);
c = card('2026-12-28', '2026-12-26'); t('V7 시세 날짜가 아니라 게시한 날과 비교(11일 전은 빠짐)', c.ai === '선재' && c.card === '선재', c);

// 게시한 뒤 원자재마스터 I열을 바꿔도 글(F열 링크 번호)과 카드 큰 값이 같은지
const PR2 = [['2026-12-31', '선재', 'SunSirs', '740', 'Wire Rod', 3400, 'CNY', '위안/톤', 'Y', 6.7, ''], ['2026-12-31', '열연강판', 'SunSirs', '195', 'HR', 3300, 'CNY', '위안/톤', 'Y', 6.7, ''], ['2026-12-31', '폐지', 'SunSirs', '1254', 'Wastepaper', 1570, 'CNY', '위안/톤', 'Y', 6.7, ''],
  ['2026-12-10', '폐지(국내)', '한국환경공단', 'K010201', '골판지', 94.2, 'KRW', '원/kg', 'Y', '', ''], ['2026-12-31', '나일론', 'SunSirs', '102', 'PA6', 1, 'CNY', '위안/톤', 'Y', 6.7, ''], ['2026-12-31', 'PA6', 'SunSirs', '102', 'PA6', 1, 'CNY', '위안/톤', 'Y', 6.7, '']];
PR2.push(['2026-12-31', '번호없음', 'SunSirs', '', 'X', 1, 'CNY', '위안/톤', 'Y', 6.7, '']);
const linkOf = n => R.sunsirsLink(R.priceStats(R.priceIndex(PR2), [n]));
const after = (name, I, link) => { const u = [{ name: 'a', email: 'a@x', role: '관리자', team: '동부', teams: ['동부'], status: '활성', lastCheckedAtRaw: 0 }];
  return V.buildReportsResponse({ viewer: u[0], postRows: [['1', 'X', name, 't', 's', link, '2026-12-31', R.msToSerial(Date.parse('2027-01-01T06:03:00+09:00')), '리포트', '준비', '[]']], items: [], comments: [], users: u, leadScope: '전체', rawRows: [['X', name, '', '활성', '', '', '금속', '', I]], priceRows: PR2, sourceRows: [], nowMs: Date.parse('2027-01-02T08:00:00+09:00') }).posts[0].prices.map(x => x.name).join(); };
t('W1 7-다처럼 앞에 국내를 넣어도 중국 폐지로 쓴 글의 큰 값은 중국 폐지', after('재활용 폐지', '폐지(국내), 폐지', linkOf('폐지')) === '폐지,폐지(국내)', after('재활용 폐지', '폐지(국내), 폐지', linkOf('폐지')));
t('W2 국내로 쓴 새 글은 국내가 큰 값', after('재활용 폐지', '폐지(국내), 폐지', linkOf('폐지(국내)')) === '폐지(국내),폐지');
t('W3 이름을 다른 것으로 바꾸면 글을 쓸 때 시세만', after('철', '열연강판', linkOf('선재')) === '선재', after('철', '열연강판', linkOf('선재')));
t('W4 시세를 없음으로 바꿔도 카드가 비지 않음', after('철', '없음', linkOf('선재')) === '선재', after('철', '없음', linkOf('선재')));
t('W5 같은 번호를 쓰는 이름이 둘이면 지금 연결된 이름', after('나일론', '나일론', linkOf('PA6')) === '나일론' && after('PA6', 'PA6', linkOf('PA6')) === 'PA6');
t('W6 링크가 없거나 번호가 표에 없으면 지금 이름 그대로', after('철', '선재, 열연강판', '') === '선재,열연강판' && after('철', '열연강판', 'https://www.sunsirs.com/x-99999.html') === '열연강판');

const alerts = {};
async function run(o) {
  const logs = [], sets = [], posts = [], mails = [], prompts = [], up = []; const NOW = Date.parse(TODAY + 'T06:02:00+09:00');
  const T = { '원자재마스터!A2:I': RAW, '품목마스터!A2:I': ITEMS, '시황-시세!A2:K': o.prices || PRICES, '시황게시물!A2:K': o.posts || [] };
  cur.client = { request: async ({ url, method, data }) => {
    const u = decodeURIComponent(url);
    if (u.includes('values:batchGet')) return { data: { valueRanges: u.split('?')[1].split('&').filter(p => p.startsWith('ranges=')).map(p => ({ values: T[p.slice(7)] || [] })) } };
    if (method === 'POST' && u.includes(':append')) { posts.push(...data.values); return { data: { updates: { updatedRange: '시황게시물!A2:K9' } } }; }
    if (method === 'POST') { up.push(data); return { data: {} }; }
    return { data: { sheets: [{ properties: { sheetId: 1, title: '시황게시물' } }] } }; } };
  const doc = (c, id) => ({ get: async () => ({ exists: false }), set: async d => { sets.push(d); }, create: async d => { const k = c + '/' + id; if (o.dbFail) throw Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }); if (alerts[k]) throw Object.assign(new Error('6 ALREADY_EXISTS'), { code: 6 }); alerts[k] = d; sets.push(d); } });
  const stubs = { '@google-cloud/firestore': { Firestore: class { constructor() { return { collection: c => ({ doc: id => doc(c, id) }) }; } }, FieldValue: { serverTimestamp: () => 'T' } },
    './lib/mailer': { sendMessages: async m => { if (o.mailFail) throw new Error('SMTP'); mails.push(...m); return { ok: true }; } } };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } }
  const ans = { output: [{ type: 'message', content: [{ type: 'output_text', text: '{"title":"제목","summary":"요약입니다."}', annotations: [] }] }], usage: { total_tokens: 5 } };
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), { require: n => stubs[n] || require(n.startsWith('.') ? path.join(dir, n) : n), module: mod, exports: mod.exports, console: { log: s => logs.push(String(s)), error: s => logs.push('ERR ' + s) },
    process: { env: { AI_OPENAI_API_KEY: 'k', OPENAI_API_KEY: 'k', REPORT_AI_KEY: 'k', BEDROCK_API_KEY: 'k', AI_API_KEY: 'k' } }, Buffer, setTimeout, clearTimeout, Date: D, URL, TextEncoder, AbortController,
    fetch: async (u, q) => { prompts.push(String(q && q.body)); return { status: 200, ok: true, text: async () => J(ans), json: async () => ans, headers: { get: () => null } }; } });
  const out = {}; await mod.exports.reportBatchTest({ method: 'POST', headers: {}, body: o.body || {} }, { set() {}, status: c => ({ json: x => Object.assign(out, x, { http: c }) }) });
  return { out, logs, sets, posts, mails, prompts, up };
}
const noUndef = o => o === undefined ? false : o && typeof o === 'object' ? Object.values(o).every(noUndef) : true;
(async () => {
  let r = await run({ body: { dryRun: true } });
  t('S7 시험 호출: 목록만 보이고 메일·저장 없음', r.out.http === 200 && r.out.stale.length === 4 && r.out.skippedNoPrice === 1 && r.out.skipped.filter(x => x.why === 'STALE').length === 4 && !r.mails.length && !r.posts.length && !Object.keys(alerts).length, [r.out, r.mails]);
  r = await run({});
  t('S8 실제 실행: 3건만 저장(생석회·혼합제·국내품)', r.out.http === 200 && r.posts.map(x => x[2]).sort().join() === '국내품,생석회,혼합제', [r.out, r.posts]);
  t('S9 혼합제 AI 글에 오래된 시세가 안 들어감', r.prompts.some(p => /새시세항목/.test(p)) && !r.prompts.some(p => /옛시세항목/.test(p)), r.prompts);
  t('S10 관리자 메일 1통 — 원자재·마지막 날짜·처리', r.mails.length === 1 && r.mails[0].to === 'jhjoo@nkmro.com' && /구연산: 시세 「구연산」 마지막 날짜 2026-12-27 → 게시물을 만들지 않음/.test(r.mails[0].text) && /혼합제: 시세 「옛시세」 마지막 날짜 2026-12-01 → 이 시세만 빼고/.test(r.mails[0].text) && !/생석회|국내품/.test(r.mails[0].text), r.mails);
  t('S11 Firestore에 넣는 값에 undefined 없음(F1) · 오늘 끝 표시', r.sets.length === 2 && r.sets.every(noUndef) && r.sets.some(s => s.done === true && s.lastRun.stale.length === 4), r.sets);
  r = await run({}); t('S12 같은 날 다시 돌아도 메일은 1통', r.out.staleMail === false && !r.mails.length, r.out);
  Object.keys(alerts).forEach(k => delete alerts[k]);
  r = await run({ mailFail: true }); t('S13 메일이 실패해도 리포트는 저장', r.out.http === 200 && r.posts.length === 3 && r.logs.some(l => /오래된 시세 메일 실패/.test(l)), [r.out, r.logs]);
  Object.keys(alerts).forEach(k => delete alerts[k]);
  r = await run({ prices: PRICES.map(x => x[2] === 'SunSirs' ? [TODAY].concat(x.slice(1)) : x) });
  t('S14 모두 최신이면 메일도 기록도 없음', !r.mails.length && !Object.keys(alerts).length && r.out.stale.length === 0 && r.out.staleMail === undefined && r.posts.length === 6, [r.out, r.posts.length]);
  const po = ['구연산', '혼합제'].map((n, i) => ['p' + i, 'R', n, '제목', '요약', '', '2026-12-28', R.msToSerial(Date.parse('2027-01-06T06:03:00+09:00')), '리포트', '준비', R.nextNumbersK('')]);
  r = await run({ posts: po });
  t('S15 다시 채우기: 섞이면 최신 이름만, 모두 오래됐으면 원래대로', r.out.refills === 2 && r.prompts.some(p => /구연산항목/.test(p)) && !r.prompts.some(p => /옛시세항목/.test(p)), [r.out.refills, r.prompts.length]);
  Object.keys(alerts).forEach(k => delete alerts[k]);
  r = await run({ dbFail: true }); t('S16 Firestore 기록이 실패해도 메일은 감 · 기록에 남음', r.mails.length === 1 && r.out.staleMail === true && r.logs.some(l => /메일 기록 실패/.test(l)), [r.out, r.logs]);
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
