// node tests/push_foreground_tests.js — 2026-11-30 PC 앱 창이 화면에 보이는(다른 창 뒤에 일부 보임) 상태에서 온 푸시를 알림으로 띄우기(feed.html pushForegroundSetup_). 가짜 객체만.
const path = require('path');
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const H = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'feed.html'), 'utf8');
const a = H.indexOf('function pushForegroundSetup_('), b = H.indexOf('\n}\n', a) + 3;
const CODE = H.slice(a, b);
function run(focused, payload, broken) {
  const shown = []; let handler = null;
  const firebase = { messaging: () => { if (broken) throw new Error('unsupported'); return { onMessage: (fn) => { handler = fn; } }; } };
  const errs = [];
  new Function('firebase', 'document', 'showLocalNotification', 'console', CODE + '\npushForegroundSetup_();')(
    firebase, { hasFocus: () => focused }, (ti, bo) => shown.push([ti, bo]), { error: (m) => errs.push(m) });
  if (handler) handler(payload);
  return { shown, handler: !!handler, errs };
}
let r = run(false, { data: { title: 'MRO 워크허브', body: '댓글 필요 1건' } });
t('F1 창이 보이지만 다른 창을 쓰는 중(선택 안 됨) → 알림 1번(서버가 보낸 제목·내용 그대로)', r.shown.length === 1 && r.shown[0][0] === 'MRO 워크허브' && r.shown[0][1] === '댓글 필요 1건', r);
r = run(true, { data: { title: 'MRO 워크허브', body: 'x' } });
t('F2 이 창을 보고 있음(선택됨) → 알림 안 띄움', r.shown.length === 0 && r.handler);
r = run(false, {});
t('F3 내용 없는 푸시 → 기본 제목으로', r.shown.length === 1 && r.shown[0][0] === 'MRO 워크허브');
r = run(false, null, true);
t('F4 푸시 미지원 브라우저(firebase.messaging 오류) → 조용히 넘어감(앱 동작 영향 없음)', !r.handler && r.errs.length === 1);
t('H1 firebase 시작 직후 한 번만 연결', (H.match(/\n  pushForegroundSetup_\(\);\n/g) || []).length === 1 && H.indexOf('pushForegroundSetup_();') > H.indexOf('firebase.initializeApp(FCM_FIREBASE_CONFIG)'));
t('H2 sw.js 백그라운드 처리(onBackgroundMessage)는 그대로', fs.readFileSync(path.join(__dirname, '..', '..', '..', 'sw.js'), 'utf8').indexOf('messaging.onBackgroundMessage(function (payload) {') > 0);
console.log('push_foreground_tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
