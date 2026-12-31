// 7-가-2: index.js reportBatchTest를 그대로 실행(가짜 시트·AI) — 「시황-기사」 표가 실제로 근거 확인까지 전달되는지. 네트워크 0건
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..'); let pass = 0, fail = 0; const J = JSON.stringify;
const t = (n, ok, x) => { if (ok) pass++; else { fail++; console.log('FAIL ' + n + ' -> ' + J(x)); } };
const cur = {}, galId = require.resolve('google-auth-library', { paths: [dir] });
require.cache[galId] = { id: 'g', filename: 'g', loaded: true, exports: { GoogleAuth: class { async getClient() { return cur.client; } } } };
async function run(newsRows, body, now) {
  const urls = [], logs = [], sets = [], posts = []; const NOW = Date.parse(now || '2027-01-01T06:02:00+09:00');
  const T = { '원자재마스터!A2:I': [['RM1', '펄프', '', '활성', '', '', '목재·천연물', '해당 없음', '펄프(침엽수)']], '품목마스터!A2:I': [['I1', '고객', '화장지', '담당', '동부', '펄프', '활성', '', '']],
    '시황-시세!A2:K': [['2026-12-24', '펄프(침엽수)', 'SunSirs', 1053, 'Wood pulp', 5000, 'CNY', '위안/톤', 'Y', 6.7, ''], ['2026-12-31', '펄프(침엽수)', 'SunSirs', 1053, 'Wood pulp', 5100, 'CNY', '위안/톤', 'Y', 6.7, '']], '시황게시물!A2:K': [] };
  cur.client = { request: async ({ url, method, data }) => {
    const u = decodeURIComponent(url);
    if (u.includes('values:batchGet')) return { data: { valueRanges: u.split('?')[1].split('&').filter(p => p.startsWith('ranges=')).map(p => p.slice(7)).map(r => {
      if (r === '시황-기사!A2:C') { if (!newsRows) { const e = new Error('Unable to parse range: 시황-기사!A2:C'); e.code = 400; throw e; } return { values: newsRows }; }
      if (r.startsWith('설정!')) return { values: [] };
      return { values: T[r] || [] }; }) } };
    if (method === 'POST' && u.includes(':append')) { posts.push(...data.values); return { data: { updates: { updatedRange: '시황게시물!A2:K2' } } }; }
    if (method === 'POST') return { data: {} };
    return { data: { sheets: [{ properties: { sheetId: 1, title: '시황게시물' } }] } }; } };
  const ref = { get: async () => ({ exists: false }), set: async d => { sets.push(d); }, create: async () => {} };
  const stubs = { '@google-cloud/firestore': { Firestore: class { constructor() { return { collection: () => ({ doc: () => ref }) }; } }, FieldValue: { serverTimestamp: () => 'T' } }, './lib/mailer': { sendMessages: async () => ({ ok: true }) } };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } }
  const ans = { output: [{ type: 'web_search_call', status: 'completed', action: { type: 'search', sources: ['37875', '38155'].map(i => ({ type: 'url', url: 'https://sunsirs.com/jp/detail_news-' + i + '.html' })) } },
    { type: 'message', content: [{ type: 'output_text', text: '{"title":"펄프 상승","summary":"펄프가 올랐습니다."}', annotations: [] }] }], usage: { total_tokens: 5 } };
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), { require: n => stubs[n] || require(n.startsWith('.') ? path.join(dir, n) : n), module: mod, exports: mod.exports, console: { log: s => logs.push(String(s)), error: s => logs.push('ERR ' + s) },
    process: { env: { AI_OPENAI_API_KEY: 'k', OPENAI_API_KEY: 'k', REPORT_AI_KEY: 'k', BEDROCK_API_KEY: 'k', AI_API_KEY: 'k' } }, Buffer, setTimeout, clearTimeout, Date: D, URL, TextEncoder, AbortController,
    fetch: async u => { urls.push(String(u)); return { status: 200, ok: true, text: async () => J(ans), json: async () => ans, headers: { get: () => null } }; } });
  const out = {}; await mod.exports.reportBatchTest({ method: 'POST', headers: {}, body: body || {} }, { set() {}, status: c => ({ json: x => Object.assign(out, x, { http: c }) }) });
  return { out, urls, logs, sets, posts };
}
(async () => {
  const NEWS = [[37875, '2026-11-23', 'SunSirs: China Wood Pulp Prices Remain Weak'], [38155, '2026-12-03', 'SunSirs: Sharp Drop in Middle East Official Prices']];
  let r = await run(NEWS);
  t('R1 실제 실행: 표에서 확인한 기사가 K열 근거로 저장', r.out.http === 200 && r.posts.length === 1 && J(JSON.parse(r.posts[0][10]).map(x => x.u)) === '["https://www.sunsirs.com/uk/detail_news-37875.html"]', [r.out, r.posts, r.logs]);
  t('R2 기록에 표의 기사 수·번호별 결과', r.out.newsBook === 2 && r.logs.some(l => /\[report-rows\].*37875:ok.*38155:name/.test(l)), r.logs);
  t('R3 서버가 SunSirs를 열지 않음', !r.urls.some(u => /sunsirs/.test(u)), r.urls);
  r = await run(null);
  t('R4 시트가 아직 없어도(400) 리포트는 정상, 근거만 빠짐', r.out.http === 200 && r.posts.length === 1 && r.posts[0][10] === '[]' && r.out.newsBook === 0 && r.logs.some(l => /시황-기사 읽기 실패/.test(l)), [r.out, r.logs]);
  r = await run(NEWS, { dryRun: true, aiSample: 1 });
  t('R5 시험 호출에도 같은 표', r.out.sample && r.out.sample.result.kCount === 1 && !r.posts.length, r.out);
  r = await run(NEWS, {}, '2027-01-01T03:02:00+09:00'); t('R6 시각 전에는 표를 읽지 않음', r.out.skipped === true && r.out.newsBook === undefined, r.out);
  console.log(`report_batch_news_tests: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})();
