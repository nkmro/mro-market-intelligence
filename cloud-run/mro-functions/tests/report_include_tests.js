// 2026-12-24 리포트 AI 호출: include(web_search_call.action.sources) + 400이면 include 없이 1번 더 (가짜 fetch)
const fs = require('fs'), path = require('path'), vm = require('vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
let pass = 0, fail = 0; const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); };
function fn(name) { const i = code.indexOf('\nasync function ' + name + '('); if (i < 0) throw new Error(name); const rest = code.slice(i + 1); const j = rest.slice(1).search(/\n(async function |function |\/\/ 게시물 1건)/); return rest.slice(0, j + 1); }
function run(responses) {
  const calls = [];
  const ctx = { process: { env: { OPENAI_API_KEY: 'x' } }, Date, JSON, Math, Object, String, setTimeout, clearTimeout, AbortController,
    reportPost: { REPORT_URL_DEFAULT: 'https://example.invalid/openai/v1/responses', REPORT_MODEL_DEFAULT: 'm' },
    fetch: async (url, o) => { const body = JSON.parse(o.body); calls.push(body); const r = responses[calls.length - 1]; return { status: r.status, json: async () => r.json || {} }; } };
  vm.runInNewContext(fn('callReportAi_') + '\n' + fn('callReportAiOnce_') + '\nthis.__c = callReportAi_;', ctx);
  return { call: ctx.__c, calls };
}
(async () => {
  {
    const h = run([{ status: 200, json: { output: [] } }]);
    const r = await h.call('p', 5000);
    t('I1 첫 요청에 include: ["web_search_call.action.sources"] (나머지 칸은 예전 그대로)', h.calls.length === 1 && JSON.stringify(h.calls[0].include) === '["web_search_call.action.sources"]'
      && h.calls[0].store === false && h.calls[0].tools[0].external_web_access === false && r.httpStatus === 200 && !r.includeFallback, h.calls);
  }
  {
    const h = run([{ status: 400 }, { status: 200, json: { output: [] } }]);
    const r = await h.call('p', 5000);
    t('I2 400이면 include 없이 같은 요청 1번 더 → 성공, includeFallback 표시', h.calls.length === 2 && !('include' in h.calls[1]) && h.calls[1].input === 'p' && r.httpStatus === 200 && r.includeFallback === true, [h.calls.map(c => Object.keys(c)), r]);
  }
  {
    const h = run([{ status: 429 }]);
    const r = await h.call('p', 5000);
    t('I3 400이 아닌 오류(429 등)는 여기서 다시 안 보냄(기존 재시도 규칙 makeText가 처리)', h.calls.length === 1 && r.httpStatus === 429);
  }
  {
    const h = run([{ status: 400 }, { status: 400 }]);
    const r = await h.call('p', 5000);
    t('I4 include 없이도 400이면 그대로 400(→ 숫자만, 예전과 같음) · 2번만 보냄', h.calls.length === 2 && r.httpStatus === 400);
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
