// 2026-12-31 재고·선매출 업무 담당([재고/선매출 올리기] 체크 = 사용자팀마스터 M열) → 메뉴 NEW를 임원처럼. index.js whoamiTest를 그대로 실행 + feed.html 실제 함수. 네트워크 0건, 가짜 이름만
// 실행: (cloud-run/mro-functions 폴더에서) node tests/whoami_stock_tests.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..'); let pass = 0, fail = 0; const J = JSON.stringify;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' -> ' + J(x))); };
const cur = {}, galId = require.resolve('google-auth-library', { paths: [dir] });
require.cache[galId] = { id: 'g', filename: 'g', loaded: true, exports: { GoogleAuth: class { async getClient() { return cur.client; } } } };
const row = (e, n, r, tm, st, m, ex) => [e, n, r, tm, st, '', '', '', '', '', '', ex || '', m];
const HEAD = ['이메일', '이름', '역할', '소속팀', '상태', '', '', '', '', '사무소', '최종접속', '겸임팀', '재고선매출올리기'];
const USERS = [row('a@x.com', '가가가', '담당', '동부', '활성', ''), row('up@x.com', '나나나', '팀장', '소싱', '활성', 'TRUE'), row('off@x.com', '다다다', '팀장', '소싱', '비활성', 'TRUE'), row('no@x.com', '라라라', '팀장', '중부', '활성', 'FALSE', '영업지원')];
async function run(email, head) {
  const reqs = [], sess = [];
  cur.client = { request: async o => { reqs.push([o.method || 'GET', decodeURIComponent(o.url).split('/values/')[1], o.data && o.data.values]); return { data: o.method && o.method !== 'GET' ? {} : { values: [head || HEAD].concat(USERS) } }; } };
  const ref = { get: async () => ({ exists: true, ref, data: () => ({ email, expiresAt: new Date(Date.now() + 36e5) }) }), update: async d => { sess.push(d); }, set: async () => {} };
  const stubs = { '@google-cloud/firestore': { Firestore: class { constructor() { return { collection: () => ({ doc: () => ref }) }; } }, FieldValue: { serverTimestamp: () => 'T' } } }, mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), { require: n => stubs[n] || require(n.startsWith('.') ? path.join(dir, n) : n), module: mod, exports: mod.exports, console: { log() {}, error(s) { sess.push('ERR ' + s); } }, process: { env: {} }, Buffer, setTimeout, clearTimeout, Date, URL, TextEncoder, AbortController });
  const out = {}; await mod.exports.whoamiTest({ method: 'POST', headers: {}, body: { sessionToken: 's' } }, { set() {}, status: c => ({ json: x => Object.assign(out, x, { http: c }), send() {} }) });
  return { out, reqs, sess };
}
(async () => {
  let r = await run('up@x.com');
  t('S1 체크된 활성 사용자 → stockUpload true, 이름·역할·팀은 자기 줄 그대로', r.out.ok && r.out.stockUpload === true && r.out.name === '나나나' && r.out.role === '팀장' && r.out.team === '소싱', r.out);
  t('S2 시트 읽기는 1번(A1:M), 최종 접속은 자기 줄(3행) K열에 씀', r.reqs.filter(x => x[0] === 'GET').length === 1 && r.reqs[0][1] === '사용자팀마스터!A1:M' && r.reqs.slice(1).length === 1 && /!K3(\?|:|$)/.test(r.reqs[1][1]), r.reqs);
  r = await run('a@x.com'); t('S3 체크 없음 → false · 첫 사용자는 2행', r.out.stockUpload === false && r.out.name === '가가가' && /!K2(\?|:|$)/.test(r.reqs[1][1]), [r.out, r.reqs]);
  r = await run('off@x.com'); t('S4 비활성 사용자는 체크돼 있어도 false', r.out.ok && r.out.stockUpload === false, r.out);
  r = await run('no@x.com'); t('S5 FALSE → false · 겸임팀은 그대로', r.out.stockUpload === false && r.out.teams.join() === '중부,영업지원', r.out);
  r = await run('up@x.com', HEAD.slice(0, 12).concat(['다른 칸'])); t('S6 M1 머리글이 다르면 권한으로 읽지 않음', r.out.stockUpload === false, r.out);
  r = await run('이메일'); t('S7 머리글 줄은 사용자로 찾지 않음', r.out.ok === false && r.out.error === 'USER_NOT_FOUND', r.out);

  const H = fs.readFileSync(path.join(dir, '..', '..', 'feed.html'), 'utf8'), line = n => { const i = H.indexOf('function ' + n + '('); return H.slice(i, H.indexOf('\n', i)); };
  const news = (s) => { const box = {}, ctx = vm.createContext({ session: s, wkStockFinals_: [{ team: '서부', ym: '2026-11', key: 'k1' }], SP_SEEN_KEY_: 'x', localStorage: { getItem: k => box[k] || null, setItem: (k, v) => { box[k] = v; } }, salesNewPaint_() {} });
    vm.runInContext(['spSeenFinals_', 'spAllViewer_', 'spExecNew_', 'spMarkFinalsSeen_'].map(line).join('\n'), ctx); const a = ctx.spExecNew_().length; ctx.spMarkFinalsSeen_(); return a + '>' + ctx.spExecNew_().length; };
  t('F1 NEW: 임원·체크된 사람은 켜지고 재고·선매출을 열면 꺼짐', news({ role: '임원' }) === '1>0' && news({ role: '팀장', stockUpload: true }) === '1>0', [news({ role: '임원' }), news({ role: '팀장', stockUpload: true })]);
  t('F2 체크 없는 팀장·담당은 지금처럼 안 켜짐', news({ role: '팀장' }) === '0>0' && news({ role: '담당', stockUpload: false }) === '0>0');
  const a = H.indexOf('async function refreshSessionViaWhoami_()'), body = H.slice(a, H.indexOf('\n}\n', a) + 3);
  const sync = async (before, resp) => { let paint = 0, saved = null; const ctx = vm.createContext({ session: Object.assign({ sessionToken: 's', role: '팀장', team: '소싱' }, before), lastWhoamiAt_: 0, Date, JSON, AbortController, setTimeout, clearTimeout, CLOUD_RUN_WHOAMI_URL: 'u', fetch: async () => ({ json: async () => Object.assign({ ok: true }, resp) }), localStorage: { setItem: (k, v) => { saved = JSON.parse(v); } }, document: { getElementById: () => null }, meLabel_: () => '', salesNewPaint_: () => { paint++; } }); vm.runInContext(body, ctx); await ctx.refreshSessionViaWhoami_(); return [saved.stockUpload, paint]; };
  t('F3 체크가 새로 켜지거나 꺼지면 메뉴를 다시 그림, 그대로면 안 그림', J(await sync({}, { stockUpload: true })) === '[true,1]' && J(await sync({ stockUpload: true }, { stockUpload: false })) === '[false,1]' && J(await sync({ stockUpload: true }, { stockUpload: true })) === '[true,0]');
  t('F4 서버가 아직 예전이어도(값 없음) 문제없음', J(await sync({}, {})) === '[null,0]');
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
