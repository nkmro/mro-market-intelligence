// node tests/push_register_diag_tests.js — 2026-11-30 푸시 기기 등록 진단·자동 재등록 시험(네트워크·Firestore 없음, 가짜 객체만).
//  서버: index.js registerPushSubscriptionTest + pushRegLog_ — 성공·실패마다 [registerPush] 한 줄(토큰 값은 남기지 않음)
//  앱: feed.html syncPushTokenIfNeeded — 토큰이 같아도 하루 1번 다시 등록, 실패 이유를 서버로(reportPushRegError_)
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const cutFn = (src, head) => { const a = src.indexOf(head); if (a < 0) throw new Error('없음: ' + head); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
const cutExport = (src, name) => { const a = src.indexOf('exports.' + name + ' = async (req, res) => {'); return src.slice(a, src.indexOf('\n};\n', a) + 4); };

// ---- 서버
function makeServer(st) {
  const firestore = {
    collection: (c) => ({ doc: (id) => ({ async get() { return { exists: !!(st.db[c] || {})[id], data: () => (st.db[c] || {})[id] }; } }) }),
    batch: () => { const ops = []; return { set(ref, v) { ops.push(v); }, async commit() { st.commits++; } }; }
  };
  const authenticateSession = async (fs_, tok) => tok === 'good' ? { ok: true, email: 'kim@nkmro.com', timings: {} } : { ok: false, status: 200, error: tok ? 'SESSION_NOT_FOUND' : 'MISSING_SESSION_TOKEN', timings: {} };
  const consoleFake = { log: (s) => st.logs.push(String(s)), error: (s) => st.logs.push(String(s)) };
  const code = cutFn(SRC, 'function authFailureResponseBody_(') + cutFn(SRC, 'async function registerPushSubscriptionAction_(') + cutFn(SRC, 'function pushRegLog_(') +
    cutExport(SRC, 'registerPushSubscriptionTest').replace('exports.registerPushSubscriptionTest =', 'const handler =') + '\nreturn handler;';
  return new Function('setCors', 'authenticateSession', 'firestore', 'FieldValue', 'console', 'exports', code)(() => {}, authenticateSession, firestore, { serverTimestamp: () => 'TS', delete: () => 'DEL' }, consoleFake, {});
}
async function call(st, body) {
  const h = makeServer(st); let out = { code: 0, body: null };
  await h({ method: 'POST', body }, { status(c) { out.code = c; return { json(o) { out.body = o; }, send() {} }; }, set() {} });
  return out;
}
(async function () {
  let st = { db: {}, logs: [], commits: 0 };
  let r = await call(st, { sessionToken: 'good', fcmToken: 'TOKEN-SECRET-123', deviceId: 'abcdef12-3456', reason: 'daily' });
  const line = st.logs.find((l) => l.indexOf('[registerPush] ') === 0) || '';
  t('S1 성공 → 200 ok, 등록 1번, 로그 한 줄(이메일·기기 앞 8자리·이유)', r.code === 200 && r.body.ok && st.commits === 1 && line === '[registerPush] {"ok":true,"email":"kim@nkmro.com","device":"abcdef12","reason":"daily"}', { r, logs: st.logs });
  t('S2 로그에 토큰 값은 없음', st.logs.join('').indexOf('TOKEN-SECRET') < 0);
  st = { db: {}, logs: [], commits: 0 };
  r = await call(st, { sessionToken: 'old', fcmToken: 'T', deviceId: 'abcdef12-3456' });
  t('S3 로그인 확인 실패 → 예전처럼 200 ok:false SESSION_NOT_FOUND(응답 그대로) + 로그에 이유', r.code === 200 && r.body.ok === false && r.body.error === 'SESSION_NOT_FOUND' && st.commits === 0
    && st.logs[0] === '[registerPush] {"ok":false,"device":"abcdef12","error":"SESSION_NOT_FOUND"}', { r, logs: st.logs });
  st = { db: {}, logs: [], commits: 0 };
  r = await call(st, { sessionToken: 'good', deviceId: 'abcdef12-3456', clientError: 'getToken: AbortError: Registration failed - push service error' });
  t('S4 앱이 보낸 실패 이유(토큰 없음) → 400(예전 MISSING_FCM_TOKEN 그대로) + 로그 CLIENT_ERROR·이유', r.code === 400 && r.body.error === 'MISSING_FCM_TOKEN' && st.commits === 0
    && st.logs[0] === '[registerPush] {"ok":false,"email":"kim@nkmro.com","device":"abcdef12","error":"CLIENT_ERROR","clientError":"getToken: AbortError: Registration failed - push service error"}', st.logs);
  st = { db: {}, logs: [], commits: 0 };
  r = await call(st, { sessionToken: 'good', fcmToken: 'T' });
  t('S5 기기 ID 없음 → 400 MISSING_DEVICE_ID(예전 그대로) + 로그', r.code === 400 && r.body.error === 'MISSING_DEVICE_ID' && /MISSING_DEVICE_ID/.test(st.logs[0]));
  const s2 = { db: {}, logs: [], commits: 0 }; await call(s2, { sessionToken: 'good', deviceId: 'd', clientError: 'x'.repeat(500) });
  t('S6 clientError 200자에서 자름', JSON.parse(s2.logs[0].slice('[registerPush] '.length)).clientError.length === 200, s2.logs);

  // ---- 앱(feed.html)
  const appCode = HTML.slice(HTML.indexOf('const PUSH_RESYNC_MS'), HTML.indexOf('\n}\n', HTML.indexOf('function reportPushRegError_(')) + 3);
  function makeApp(env) {
    const ls = env.ls;
    const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
    const fetch = async (url, o) => { const b = JSON.parse(o.body); env.calls.push(b); return { json: async () => (env.serverOk === false ? { ok: false, error: 'SESSION_NOT_FOUND' } : { ok: true }) }; };
    const firebase = { messaging: () => ({ getToken: async () => { if (env.tokenErr) throw new Error(env.tokenErr); return env.token; } }) };
    const g = { Notification: { permission: env.perm || 'granted' }, navigator: { serviceWorker: { ready: Promise.resolve({}) } }, firebase, localStorage, fetch,
      session: { sessionToken: 'good' }, getOrCreateDeviceId: () => 'dev-1', pushSupported_: () => true, CLOUD_RUN_REGISTER_PUSH_SUBSCRIPTION_URL: 'https://x/registerPushSubscriptionTest',
      FCM_VAPID_PUBLIC_KEY: 'k', AbortController, setTimeout, clearTimeout, console: { error() {}, log() {} }, Date: env.Date || Date };
    const names = Object.keys(g);
    return new Function(...names, appCode + '\nreturn syncPushTokenIfNeeded;')(...names.map((k) => g[k]));
  }
  const NOW = Date.now();
  let env = { ls: { mro_device_id: 'dev-1', mro_fcm_token: 'T1' }, calls: [], token: 'T1' };
  await makeApp(env)();
  t('A1 토큰이 같아도 등록 시각 기록이 없으면(지금 기기들) 한 번 다시 등록 → 이유 daily, 시각 저장', env.calls.length === 1 && env.calls[0].fcmToken === 'T1' && env.calls[0].reason === 'daily' && Number(env.ls.mro_fcm_token_at) > 0, env);
  await makeApp(env)();
  t('A2 하루 안에 다시 열면 등록 요청 안 함(예전처럼)', env.calls.length === 1);
  env.ls.mro_fcm_token_at = String(NOW - 25 * 3600 * 1000); await makeApp(env)();
  t('A3 25시간 지나면 다시 등록', env.calls.length === 2 && env.calls[1].reason === 'daily');
  env = { ls: { mro_device_id: 'dev-1', mro_fcm_token: 'T1', mro_fcm_token_at: String(NOW) }, calls: [], token: 'T2' }; await makeApp(env)();
  t('A4 토큰이 바뀌면 바로 등록(이유 changed), 로그아웃 뒤 첫 등록은 new', env.calls[0].reason === 'changed' && env.ls.mro_fcm_token === 'T2' && (await (async () => { const e2 = { ls: { mro_device_id: 'dev-1' }, calls: [], token: 'T3' }; await makeApp(e2)(); return e2.calls[0].reason === 'new'; })()));
  env = { ls: { mro_device_id: 'dev-1' }, calls: [], token: 'T1', serverOk: false }; await makeApp(env)();
  t('A5 서버가 ok:false → 토큰·시각 저장 안 함(다음에 다시 시도)', env.calls.length === 1 && !env.ls.mro_fcm_token && !env.ls.mro_fcm_token_at);
  env = { ls: { mro_device_id: 'dev-1' }, calls: [], tokenErr: 'Registration failed - push service error' }; await makeApp(env)(); await new Promise((r2) => setTimeout(r2, 10));
  t('A6 토큰 받기 실패 → 서버로 이유만(fcmToken 없음, 단계 getToken)', env.calls.length === 1 && !env.calls[0].fcmToken && env.calls[0].clientError === 'getToken: Registration failed - push service error' && env.calls[0].deviceId === 'dev-1', env.calls);
  env = { ls: { mro_device_id: 'dev-1' }, calls: [], token: 'T1', perm: 'denied' }; await makeApp(env)();
  t('A7 알림 권한 차단이면 예전처럼 아무것도 안 함', env.calls.length === 0);
  t('A8 로그아웃 때 등록 시각도 지움', /localStorage\.removeItem\('mro_fcm_token'\);\n  localStorage\.removeItem\('mro_fcm_token_at'\);/.test(HTML));
  console.log('push_register_diag_tests: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
