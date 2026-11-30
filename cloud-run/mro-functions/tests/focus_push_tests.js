// node tests/focus_push_tests.js — 2026-11-30 A안: 창이 다른 창 뒤·최소화면 "앱 보는 중"으로 치지 않기(가짜 객체만, 네트워크·Firestore 없음)
//  lib/auth.js focusUpdate·authenticateSession(opts.focused) / lib/pushSender.js getSessionActivity_ / feed.html pollFocused_·evaluateLocalNotification_
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const auth = require(path.join(__dirname, '..', 'lib', 'auth.js'));
const TTL = auth.SESSION_TTL_MS, NOW = Date.now();

// ---- auth.focusUpdate
t('F1 맨 앞 + focusAt 없음 → 지금 시각 적기', auth.focusUpdate({}, true, NOW).focusAt.getTime() === NOW);
t('F2 맨 앞 + 30초 전에 적음 → 다시 안 씀 / 60초 전 → 다시 씀', auth.focusUpdate({ focusAt: new Date(NOW - 30000) }, true, NOW) === null && !!auth.focusUpdate({ focusAt: new Date(NOW - 60000) }, true, NOW));
t('F3 맨 앞 아님 + focusAt 없음 → 1번만 0(새 앱 표시) / 이미 있으면 안 씀', auth.focusUpdate({}, false, NOW).focusAt.getTime() === 0 && auth.focusUpdate({ focusAt: new Date(NOW - 999999) }, false, NOW) === null);
t('F4 focused 값이 없으면(예전 앱) 아무것도 안 씀', auth.focusUpdate({}, undefined, NOW) === null);

function fakeFs(sess) {
  const st = { updates: [] };
  const ref = { async update(v) { st.updates.push(v); } };
  return { st, collection: () => ({ doc: () => ({ async get() { return { exists: true, ref, data: () => sess }; } }) }) };
}
(async function () {
  let f = fakeFs({ email: 'a@x.com', expiresAt: new Date(NOW + TTL - 120000) });
  let r = await auth.authenticateSession(f, 'tok', { focused: true });
  t('A1 맨 앞 + 연장 필요 → 쓰기 1번에 expiresAt·focusAt 같이', r.ok && f.st.updates.length === 1 && !!f.st.updates[0].expiresAt && !!f.st.updates[0].focusAt, f.st.updates);
  f = fakeFs({ email: 'a@x.com', expiresAt: new Date(NOW + TTL - 5000), focusAt: new Date(NOW - 120000) });
  r = await auth.authenticateSession(f, 'tok', { focused: true });
  t('A2 연장은 필요 없고 앱 본 시각만 오래됨 → focusAt만 1번', r.ok && f.st.updates.length === 1 && !f.st.updates[0].expiresAt && !!f.st.updates[0].focusAt, f.st.updates);
  f = fakeFs({ email: 'a@x.com', expiresAt: new Date(NOW + TTL - 120000), focusAt: new Date(0) });
  r = await auth.authenticateSession(f, 'tok', { focused: false });
  t('A3 맨 앞 아님(이미 표시 있음) → 예전처럼 연장만(focusAt 안 바뀜)', r.ok && f.st.updates.length === 1 && !!f.st.updates[0].expiresAt && f.st.updates[0].focusAt === undefined, f.st.updates);
  f = fakeFs({ email: 'a@x.com', expiresAt: new Date(NOW + TTL - 120000) });
  r = await auth.authenticateSession(f, 'tok');
  t('A4 opts 없음(다른 함수들) → 예전과 똑같이 연장만', r.ok && f.st.updates.length === 1 && Object.keys(f.st.updates[0]).join() === 'expiresAt', f.st.updates);
  f = fakeFs({ email: 'a@x.com', expiresAt: new Date(NOW - 1000) });
  r = await auth.authenticateSession(f, 'tok', { focused: true });
  t('A5 만료 세션 → SESSION_EXPIRED, 쓰기 없음(예전과 같음)', !r.ok && r.error === 'SESSION_EXPIRED' && f.st.updates.length === 0);

  // ---- pushSender getSessionActivity_ (코드를 그대로 꺼내 실행)
  const PS = fs.readFileSync(path.join(__dirname, '..', 'lib', 'pushSender.js'), 'utf8');
  const a0 = PS.indexOf('async function getSessionActivity_('), a1 = PS.indexOf('\n}\n', a0) + 3;
  const act = new Function('SESSION_TTL_MS', 'SESSION_ACTIVE_WINDOW_MS', PS.slice(a0, a1) + '\nreturn getSessionActivity_;')(TTL, 2 * 60 * 1000);
  const fsOf = (docs) => ({ collection: () => ({ where: () => ({ async get() { return { forEach: (cb) => docs.forEach((d) => cb({ data: () => d })) }; } }) }) });
  const live = (touchAgoMs, extra) => Object.assign({ email: 'a@x.com', deviceId: 'd1', expiresAt: new Date(Date.now() + TTL - touchAgoMs) }, extra || {});
  let a = await act(fsOf([live(30000)]), 'a@x.com');
  t('P1 예전 앱(focusAt 없음): 30초 전 활동 → 앱 열림(예전과 같음)', a.recentlyActive === true && a.anyLive === true);
  a = await act(fsOf([live(30000, { focusAt: new Date(Date.now() - 5 * 60000) })]), 'a@x.com');
  t('P2 새 앱: 30초 전 활동이지만 앱 본 시각 5분 전(다른 창 뒤) → 앱 열림 아님 = 푸시 감', a.recentlyActive === false && a.anyLive === true, a);
  a = await act(fsOf([live(30000, { focusAt: new Date(Date.now() - 60000) })]), 'a@x.com');
  t('P3 새 앱: 앱 본 시각 1분 전(보고 있음) → 앱 열림 = 푸시 건너뜀', a.recentlyActive === true);
  a = await act(fsOf([live(30000, { focusAt: new Date(0) })]), 'a@x.com');
  t('P4 새 앱 표시만 있고 한 번도 앞에 안 옴 → 앱 열림 아님', a.recentlyActive === false);
  a = await act(fsOf([live(30000, { focusAt: new Date(0) }), live(20000, { deviceId: 'd2', focusAt: new Date(Date.now() - 30000) })]), 'a@x.com');
  t('P5 PC는 뒤, 폰은 보는 중 → 앱 열림(어느 기기든 보고 있으면 건너뜀, 예전 규칙과 같은 단위)', a.recentlyActive === true);

  // ---- feed.html
  const HTML = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
  t('H1 pollSignal 요청에 focused: pollFocused_()', HTML.indexOf("body: JSON.stringify({ sessionToken: session ? session.sessionToken : null, focused: pollFocused_() })") > 0);
  const pf = HTML.slice(HTML.indexOf('function pollFocused_('), HTML.indexOf('\n', HTML.indexOf('function pollFocused_(')));
  const focusedOf = (vis, has) => new Function('document', pf + '\nreturn pollFocused_();')({ visibilityState: vis, hasFocus: () => has });
  t('H2 보이고+선택됨만 true(다른 창 뒤·최소화·다른 탭은 false)', focusedOf('visible', true) === true && focusedOf('visible', false) === false && focusedOf('hidden', false) === false);
  const ev = HTML.slice(HTML.indexOf('function evaluateLocalNotification_('), HTML.indexOf('\n}\n', HTML.indexOf('function evaluateLocalNotification_(')) + 3);
  function local(token, last, count) {
    const shown = []; let lastSet = null;
    const ls = { getItem: (k) => (k === 'mro_fcm_token' ? token : null) };
    new Function('appActivating', 'lastNotifCount', 'Notification', 'localStorage', 'showLocalNotification', 'setLastNotifCount_', ev + '\nevaluateLocalNotification_(' + count + ');')(
      false, last, { permission: 'granted' }, ls, (a2, b2) => shown.push(b2), (c) => { lastSet = c; });
    return { shown, lastSet };
  }
  let o = local('TOKEN', 2, 5);
  t('H3 푸시 등록된 기기 → 화면 알림 안 띄움, 개수 기록은 그대로', o.shown.length === 0 && o.lastSet === 5, o);
  o = local(null, 2, 5);
  t('H4 푸시 등록 안 된 기기 → 예전처럼 화면 알림(3건)', o.shown.length === 1 && o.shown[0] === '새 알림이 3건 있어요.', o);
  console.log('focus_push_tests: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
