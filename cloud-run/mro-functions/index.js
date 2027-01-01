// [DELIVERY] cloud-run/mro-functions/index.js 전체 교체용 — GitHub 커밋본이 곧 gcloud 배포 소스(단일본). (2026-10-15 AI 원자재 추천 단계 4: 15분 점검 materialSweepTest 신규(별도 비공개 함수) — suggestMaterialsTest 동작 변경 없음(행 로그의 mode 표기만 ctx에서 받도록))
const {GoogleAuth} = require('google-auth-library');
// 2026-08-21 (postComment 1단계): Code.gs의 Utilities.getUuid()(v4 UUID)에 대응하는
// commentId 생성용. Node 22 표준 모듈, 별도 설치 불필요.
const crypto = require('crypto');

// 2026-08-20 (2단계, getFeed/getNotifications/getPostById 공동 이전 준비): 공통 판정/
// 변환 로직(lib/feedEngine.js), Sheets 읽기 공통화(lib/sheetsClient.js), Firestore 세션
// 인증 공통화(lib/auth.js), 응답 생성(lib/feedResponses.js). FEED_NOTIFICATIONS_POSTBYID_LIB_SPEC.md
// (승인됨)에서 설계한 그대로이며, pollSignalTest 리팩터링과 getFeedTest/getNotificationsTest/
// getPostByIdTest(신규, 아직 Cloud Run에는 미배포) 4개만 이 모듈들을 쓴다. whoamiTest/
// getSettingsTest/getTeamManagersTest/getThreadSeenTest는 이번 범위가 아니라 그대로 두었다.
const { authenticateSession, needsTouch } = require('./lib/auth');
const zlib = require('node:zlib'); // 2026-11-25 요금 절감 A: 큰 JSON 응답 gzip 압축(Node 내장 모듈)
const {
  getSheetsClient,
  batchGetValues,
  rowsToUsers,
  rowsToPosts,
  rowsToPostsAll,
  rowsToItems,
  rowsToComments,
  rowsToCustomers,
  parseSettings
} = require('./lib/sheetsClient');
const feedEngine = require('./lib/feedEngine');
const teamsLib = require('./lib/teams'); // 2026-11-18 팀장 겸임: 사용자팀마스터 L열 겸임팀
const feedResponses = require('./lib/feedResponses');
// 2026-08-20 (markThreadSeen 1단계, 설계 승인 완료 — MARKTHREADSEEN_CLOUDRUN_DESIGN.md):
// Firestore 트랜잭션 기반 쓰기 idempotency 처리 공통화. markThreadSeenTest만 이번에 사용한다.
const { withIdempotency } = require('./lib/writeIdempotency');
// 2026-08-27 (upsertItem/upsertCustomer 1단계, 설계 승인 완료 —
// UPSERTITEM_UPSERTCUSTOMER_CLOUDRUN_DESIGN.md): Firestore 트랜잭션 기반 분산 락 공통화.
// upsertItemTest/upsertCustomerTest만 이번에 사용한다(loginTest의 acquireLoginLock_/
// releaseLoginLock_은 그대로 두고 건드리지 않았다).
const { acquireLock, releaseLock } = require('./lib/writeLock');
// 2026-08-28 (push 6단계, PUSH_NOTIFICATION_STAGE6_DESIGN.md): 5단계에서 만든 통합 푸시
// 발송 공통 모듈. pushBatchTest(이 파일 맨 아래, 신규)만 사용한다.
const pushSender = require('./lib/pushSender');
const lastAccess = require('./lib/lastAccess'); // 사용자 현황 최종 접속(K열)
// 2026-11-04 (요금 절감 1-다): 스케줄러 작업 4개를 5분 1개로 합치는 dispatchBatchTest(이 파일 맨 아래)만 사용한다.
const dispatch = require('./lib/dispatch');

const SPREADSHEET_ID = '1_pvEWU3PRoLM4ZO8aY2v0kEYz--tFNRy2g_fE6MMubU';
// Sheet tab name is written as a JS unicode escape (Korean debug-log tab name).
const SHEET_NAME = '\uB514\uBC84\uADF8\uB85C\uADF8';
const RANGE = encodeURIComponent(SHEET_NAME + '!A1');

function setCors(res) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
}

// [2026-11-25 요금 절감 A, 재홍님 승인] 응답 JSON을 gzip으로 압축해 보낸다(인터넷 전송량 약 80% 감소 — 실측
// pollSignal 47KB→8KB, getNotifications 436KB→93KB, getFeed 78KB→18KB). Cloud Run은 응답을 스스로 압축하지 않아
// 앱이 압축한다. 브라우저가 Accept-Encoding에 gzip을 보낼 때만, 1KB 이상일 때만. 브라우저는 Content-Encoding을
// 보고 저절로 풀기 때문에 feed.html은 그대로. 그 함수의 res.json만 바꿈(res.status(..).json(..)도 같은 res).
const GZIP_MIN_BYTES = 1024;
function gzipJson_(req, res) {
  if (!/\bgzip\b/i.test(String((req.headers && req.headers['accept-encoding']) || ''))) return;
  const plain = res.json.bind(res);
  res.json = function (obj) {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    if (buf.length < GZIP_MIN_BYTES) return plain(obj);
    res.set('Content-Type', 'application/json; charset=utf-8');
    res.set('Content-Encoding', 'gzip');
    res.set('Vary', 'Accept-Encoding');
    return res.send(zlib.gzipSync(buf));
  };
}

// GET /ping : no external calls at all, respond immediately.
exports.pingTest = (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  const serverMs = Date.now() - t0;
  res.status(200).json({ok: true, serverMs, timestamp: Date.now()});
};

// GET /sheetPing : read exactly one cell from the production spreadsheet. No retry/cache/hedge.
exports.sheetPingTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const auth = new GoogleAuth({scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']});
    const client = await auth.getClient();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${RANGE}`;
    const resp = await client.request({url});
    const serverMs = Date.now() - t0;
    const value = (resp.data && resp.data.values && resp.data.values[0] && resp.data.values[0][0]) || null;
    res.status(200).json({ok: true, serverMs, timestamp: Date.now(), value});
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ok: false, serverMs, error: String((err && err.message) || err)});
  }
};

const SHEET_USER_NAME = '\uC0AC\uC6A9\uC790\uD300\uB9C8\uC2A4\uD130';
const TEAM_RANGE = encodeURIComponent(SHEET_USER_NAME + '!D2');

// GET /getTeams : read a data-validation dropdown list from one cell. No retry/cache/hedge.
exports.getTeamsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const auth = new GoogleAuth({scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']});
    const client = await auth.getClient();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?ranges=${TEAM_RANGE}&fields=sheets.data.rowData.values.dataValidation`;
    const resp = await client.request({url});
    const serverMs = Date.now() - t0;
    let teams = [];
    try {
      const dv = resp.data.sheets[0].data[0].rowData[0].values[0].dataValidation;
      teams = (dv && dv.condition && dv.condition.values) ? dv.condition.values.map(v => v.userEnteredValue) : [];
    } catch (e) {}
    res.status(200).json({ok: true, serverMs, timestamp: Date.now(), teams});
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ok: false, serverMs, error: String((err && err.message) || err)});
  }
};

const { Firestore } = require('@google-cloud/firestore');
const firestore = new Firestore();

const SESSION_TTL_MS = 21600 * 1000; // 6시간 — Apps Script CacheService의 세션 TTL과 동일

// 세션 인증을 통과한 요청마다 Firestore 세션의 expiresAt을 지금 시각 + 6시간으로 밀어서,
// Apps Script authenticateRequest_의 슬라이딩 세션 연장과 동일하게 동작하도록 한다
// (2026-08-18, login/whoami 전환 계획 1단계). best-effort: 이 갱신이 실패해도 원래
// 요청의 응답에는 영향을 주지 않는다 — sessionSyncTest(로그인 최초 1회 기록)는 그대로 둔다.
async function touchSession_(ref, expiresAt) {
  if (expiresAt && !needsTouch(expiresAt.getTime(), Date.now())) return; // 2026-11-25 요금 절감 B: 마지막 연장이 50초 안이면 건너뜀(lib/auth.js 설명)
  try {
    await ref.update({ expiresAt: new Date(Date.now() + SESSION_TTL_MS) });
  } catch (e) {
    console.error('touchSession_ 실패(무시): ' + e);
  }
}

// GET /firestoreTest : write one small doc, read it back, delete it. Measures Firestore round-trip only.
exports.firestoreTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  const timings = {};
  try {
    const docId = 'test_' + t0 + '_' + Math.floor(Math.random() * 100000);
    const ref = firestore.collection('sessions_test').doc(docId);

    const w0 = Date.now();
    await ref.set({ email: 'test@nkmro.com', createdAt: Date.now() });
    timings.writeMs = Date.now() - w0;

    const r0 = Date.now();
    const snap = await ref.get();
    timings.readMs = Date.now() - r0;
    const data = snap.exists ? snap.data() : null;

    const d0 = Date.now();
    await ref.delete();
    timings.deleteMs = Date.now() - d0;

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, timestamp: Date.now(), data });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, timings, error: String((err && err.message) || err) });
  }
};



// POST /sessionSyncTest : Code.gs login success (1x) calls this. Single Firestore write, no retry/cache.
exports.sessionSyncTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, email } = req.body || {};
    if (!sessionToken || !email) {
      const serverMs = Date.now() - t0;
      res.status(400).json({ ok: false, serverMs, error: 'MISSING_FIELDS' });
      return;
    }
    const ref = firestore.collection('sessions').doc(sessionToken);
    const now = Date.now();
    await ref.set({
      email: email,
      createdAt: new Date(now),
      expiresAt: new Date(now + 21600 * 1000)
    });
    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// POST /whoamiTest : sessionToken -> Firestore   ->    (   ).
//  Firestore  +  Sheets , / .
const USER_DATA_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A2:L'); // 2026-11-18: L열 겸임팀까지
const WHOAMI_USER_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A1:M'); // 2026-12-31: M열 재고선매출올리기와 그 머리글(M1)까지 — 요청은 그대로 1번
exports.whoamiTest = async (req, res) => {
setCors(res);
if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
const t0 = Date.now();
const timings = {};
try {
const { sessionToken } = req.body || {};
if (!sessionToken) {
const serverMs = Date.now() - t0;
res.status(400).json({ ok: false, serverMs, error: 'MISSING_SESSION_TOKEN' });
return;
}
const s0 = Date.now();
const sessionSnap = await firestore.collection('sessions').doc(sessionToken).get();
timings.sessionMs = Date.now() - s0;
if (!sessionSnap.exists) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_NOT_FOUND' });
return;
}
const session = sessionSnap.data();
const expiresAtRaw = session.expiresAt;
const expiresAt = (expiresAtRaw && expiresAtRaw.toDate) ? expiresAtRaw.toDate() : new Date(expiresAtRaw);
if (!(expiresAt.getTime() > Date.now())) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_EXPIRED' });
return;
}
await touchSession_(sessionSnap.ref, expiresAt); // 슬라이딩 세션 연장 (1단계, 2026-11-25: 50초 안이면 건너뜀)
const email = session.email;
const u0 = Date.now();
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
const client = await auth.getClient();
const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${WHOAMI_USER_RANGE}`;
const resp = await client.request({ url });
timings.sheetMs = Date.now() - u0;
const all = (resp.data && resp.data.values) || [], rows = all.slice(1); // 첫 줄 = 머리글
const rowIdx = rows.findIndex(r => String(r[0] || '').trim().toLowerCase() === String(email).trim().toLowerCase());
const row = rowIdx >= 0 ? rows[rowIdx] : null;
if (!row) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
return;
}
// 최종 접속 기록(K열) — 같은 세션은 1시간에 1번만. 실패해도 whoami 응답은 그대로(best-effort).
if (lastAccess.shouldMark(session.lastAccessMarkedAt, Date.now())) {
try {
const nowMs = Date.now();
await updateUserCell_(await getUserWriteClient_(), rowIdx + 2, lastAccess.LAST_ACCESS_COL, msToSheetSerial_(nowMs));
await sessionSnap.ref.update({ lastAccessMarkedAt: new Date(nowMs) });
timings.lastAccessMarked = true;
} catch (e) {
console.error('[lastAccess] 기록 실패(무시): ' + e);
}
}
const stockUpload = String(row[4] || '').trim() === '활성' && stockPresales.uploadHeaderOk({ values: [[(all[0] || [])[stockPresales.UPLOAD_COL]]] }) && stockPresales.canUploadOf(row); // 2026-12-31 재고·선매출 업무 담당(M열) — 메뉴 NEW를 임원처럼
const serverMs = Date.now() - t0;
res.status(200).json({ ok: true, serverMs, timings, stockUpload: stockUpload, email: row[0], name: row[1], role: row[2], team: row[3], teams: teamsLib.teamsOf(row[3], row[teamsLib.EXTRA_COL]), status: row[4] });
} catch (err) {
const serverMs = Date.now() - t0;
res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
}
};

// GET/POST /getSettingsTest : session-authenticated read of the (settings) sheet. Mirrors handleGetSettings_ in Code.gs. Single sheet read, no retry/cache/hedge.
const SHEET_SETTING_NAME = '설정';
const SETTINGS_RANGE = encodeURIComponent(SHEET_SETTING_NAME + '!A2:C');
// 1단계-다 (설계서 2-1·⑬): getSettingsTest만 D열 '구분'까지 읽는다. 로그인·설정 저장이 쓰는 SETTINGS_RANGE는 그대로.
const SETTINGS_RANGE_WITH_CATEGORY = encodeURIComponent(SHEET_SETTING_NAME + '!A2:D');
exports.getSettingsTest = async (req, res) => {
setCors(res);
if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
const t0 = Date.now();
const timings = {};
try {
const { sessionToken } = req.body || {};
if (!sessionToken) {
const serverMs = Date.now() - t0;
res.status(400).json({ ok: false, serverMs, error: 'MISSING_SESSION_TOKEN' });
return;
}
const s0 = Date.now();
const sessionSnap = await firestore.collection('sessions').doc(sessionToken).get();
timings.sessionMs = Date.now() - s0;
if (!sessionSnap.exists) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_NOT_FOUND' });
return;
}
const session = sessionSnap.data();
const expiresAtRaw = session.expiresAt;
const expiresAt = (expiresAtRaw && expiresAtRaw.toDate) ? expiresAtRaw.toDate() : new Date(expiresAtRaw);
if (!(expiresAt.getTime() > Date.now())) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_EXPIRED' });
return;
}
await touchSession_(sessionSnap.ref, expiresAt); // 슬라이딩 세션 연장 (1단계, 2026-11-25: 50초 안이면 건너뜀)
const u0 = Date.now();
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
const client = await auth.getClient();
const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${SETTINGS_RANGE_WITH_CATEGORY}`;
const resp = await client.request({ url });
timings.sheetMs = Date.now() - u0;
const rows = (resp.data && resp.data.values) || [];
const settings = {};
const descriptions = {};
const categories = {};
rows.forEach(function (row) {
const key = row[0];
if (!key) return;
settings[key] = row[1];
descriptions[key] = row[2] || '';
categories[key] = row[3] || '';
});
const serverMs = Date.now() - t0;
res.status(200).json({ ok: true, serverMs, timings, settings, descriptions, categories });
} catch (err) {
const serverMs = Date.now() - t0;
res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
}
};

// GET/POST /getTeamManagersTest : session-authenticated read of team-manager rows from , restricted to team-lead role. Mirrors handleGetTeamManagers_ in Code.gs. Single sheet read, no retry/cache/hedge.
exports.getTeamManagersTest = async (req, res) => {
setCors(res);
if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
const t0 = Date.now();
const timings = {};
try {
const { sessionToken } = req.body || {};
if (!sessionToken) {
const serverMs = Date.now() - t0;
res.status(400).json({ ok: false, serverMs, error: 'MISSING_SESSION_TOKEN' });
return;
}
const s0 = Date.now();
const sessionSnap = await firestore.collection('sessions').doc(sessionToken).get();
timings.sessionMs = Date.now() - s0;
if (!sessionSnap.exists) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_NOT_FOUND' });
return;
}
const session = sessionSnap.data();
const expiresAtRaw = session.expiresAt;
const expiresAt = (expiresAtRaw && expiresAtRaw.toDate) ? expiresAtRaw.toDate() : new Date(expiresAtRaw);
if (!(expiresAt.getTime() > Date.now())) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_EXPIRED' });
return;
}
await touchSession_(sessionSnap.ref, expiresAt); // 슬라이딩 세션 연장 (1단계, 2026-11-25: 50초 안이면 건너뜀)
const email = session.email;
const u0 = Date.now();
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
const client = await auth.getClient();
const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${USER_DATA_RANGE}`;
const resp = await client.request({ url });
timings.sheetMs = Date.now() - u0;
const rows = (resp.data && resp.data.values) || [];
const me = rows.find(function (row) { return String(row[0] || '').trim().toLowerCase() === String(email).trim().toLowerCase(); });
if (!me) {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
return;
}
if (me[2] !== '팀장') {
const serverMs = Date.now() - t0;
res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN' });
return;
}
const myTeams = teamsLib.teamsOf(me[3], me[teamsLib.EXTRA_COL]); // 겸임 팀장 = 맡은 팀 전부의 담당
const managers = [];
rows.forEach(function (row) {
if (!row[0]) return;
const role = row[2];
const team = row[3];
const status = row[4];
if (role === '담당' && myTeams.indexOf(String(team || '').trim()) >= 0 && status === '활성') {
managers.push({ email: row[0], name: row[1] });
}
});
const serverMs = Date.now() - t0;
res.status(200).json({ ok: true, serverMs, timings, managers });
} catch (err) {
const serverMs = Date.now() - t0;
res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
}
};

// ---------------------------------------------------------------------------
// POST /pollSignalTest (2026-08-18, pollSignal 실제 이전 승인 단계)
//
// Code.gs의 handlePollSignal_/buildFeedEntry_/getRelatedItems_/canViewComment_를 그대로 옮긴
// 것으로, 계산 로직은 cloud-run/mro-functions/tests/pollsignal-parity/에서 12개 시나리오로
// 기존 Apps Script pollSignal과 결과가 100% 동일함을 이미 검증했다
// (POLLSIGNAL_CLOUDRUN_TEST_RESULTS.md 참고).
//
// 기존 Apps Script의 pollSignal(handlePollSignal_)은 이 함수와 완전히 분리되어 있고
// 전혀 수정하지 않았다 — 이 함수는 시황게시물/품목마스터/댓글/설정/사용자팀마스터 5개 시트를
// 전부 읽기 전용(spreadsheets.readonly)으로만 읽고, 쓰기는 어디에서도 하지 않는다.
//
// [날짜값 처리 주의] 시황게시물.createdAt(H열)/품목마스터.registeredAt(H열)/댓글.createdAt(I열)/
// 사용자팀마스터.lastCheckedAt(F열)은 Apps Script에서 실제 Date 객체로 기록된 진짜 날짜 셀이다.
// Sheets API 기본 옵션(FORMATTED_VALUE)으로 읽으면 스프레드시트 표시 형식에 따라 사람이 보는
// 문자열(예: "2026. 8. 15 오전 10:30:00")로 돌아와 파싱이 불안정해질 수 있어(테스트 계획 문서에서
// 이미 지적한 위험), 이 함수만 valueRenderOption=UNFORMATTED_VALUE를 명시해서 날짜 셀을
// "1899-12-30 기준 일수(serial number)"로 받는다. 다른 기존 함수(whoamiTest/getSettingsTest 등)는
// 그대로 FORMATTED_VALUE를 쓰므로 이 변경은 이 함수에만 적용된다.
//
// [2026-08-18 날짜/시간대 버그 수정] 이 serial number는 UTC가 아니라 "스프레드시트에 설정된
// 시간대 기준 벽시계 값"이다(2026-08-18 스프레드시트 파일>설정>시간대에서 "(GMT+09:00) 서울"로
// 직접 확인). 예전 sheetSerialToMs_는 이 값을 그대로 UTC로 취급해서, totalNeedsAttention처럼
// "sheetSerialToMs_로 변환된 두 값끼리"만 비교하는 상대비교 결과는 문제없었지만(서울 오프셋이
// 양쪽에 똑같이 실려서 상쇄됨 — 이미 실사용자 데이터로 검증됨), signatures[].lastCommentAt로
// 그대로 노출되는 절대 시각 자체는 실제(Apps Script 기준)보다 9시간 앞서 있었다(예:
// 2026-07-28T10:52:00.109Z로 노출됐지만 실제는 2026-07-28T01:52:00.109Z). 한국은 DST가 없어
// 이 오프셋은 연중 고정이므로, 스프레드시트 시간대 설정이 서울로 유지되는 한 아래처럼 고정
// 오프셋을 빼주면 된다. 이 시간대가 바뀌면 이 상수도 같이 바꿔야 한다.
const SHEET_POST_NAME = '시황게시물';
const SHEET_ITEM_NAME = '품목마스터';
const SHEET_COMMENT_NAME = '댓글';
const POLL_USER_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A2:L'); // 2026-11-18: L열 겸임팀까지(rowsToUsers teams)
const POLL_POST_RANGE = encodeURIComponent(SHEET_POST_NAME + '!A2:J'); // 2026-12-22 4-가: I열 구분·J열 공개까지(준비 중 리포트를 rowsToPosts가 뺌)
// 2026-09-28: A2:H → A2:I (I열 원자재수정일을 feedEngine.relatedActiveItems cutoff에 쓰기 위함)
const POLL_ITEM_RANGE = encodeURIComponent(SHEET_ITEM_NAME + '!A2:I');
const POLL_COMMENT_RANGE = encodeURIComponent(SHEET_COMMENT_NAME + '!A2:I');
const POLL_SETTINGS_RANGE = encodeURIComponent(SHEET_SETTING_NAME + '!A2:C');

// 5개 시트를 한 번에 읽는 batchGet 범위 배열 + UNFORMATTED_VALUE 옵션.
// getFeedTest/getNotificationsTest/getPostByIdTest(신규)와 pollSignalTest(리팩터링)가
// 전부 이 동일한 5개 범위를 그대로 재사용한다(기존 pollSignalTest가 이미 쓰던 것과 동일,
// 추가 Sheets API 호출 없음).
const FEED_BATCH_RANGES = [POLL_USER_RANGE, POLL_POST_RANGE, POLL_ITEM_RANGE, POLL_COMMENT_RANGE, POLL_SETTINGS_RANGE];

// 세션 인증 실패 시 기존 각 함수의 인라인 분기와 정확히 같은 응답 모양을 만든다.
// (MISSING_SESSION_TOKEN은 원래도 timings 키가 없었으므로, auth.timings가 undefined일 때는
//  timings 키를 넣지 않는다 — lib/auth.js의 authenticateSession 주석 참고.)
function authFailureResponseBody_(serverMs, auth) {
  return auth.timings
    ? { ok: false, serverMs, timings: auth.timings, error: auth.error }
    : { ok: false, serverMs, error: auth.error };
}

// 2026-08-20 (2단계) 리팩터링: 기존 teamScopeAllows_/relatedActiveItems_/
// summarizeItemForPost_/needsAttentionFor_/sheetSerialToMs_ 5개 최상위 함수는
// lib/feedEngine.js로 이동했다(index.js 전체에서 pollSignalTest 밖에는 이 5개를 쓰는
// 곳이 없음을 grep으로 재확인 완료 — 실제 구현 보고서 참고). 인증/시트읽기 블록도
// lib/auth.js·lib/sheetsClient.js로 옮겼다. 아래는 그 공통 모듈을 호출하도록 다시 쓴
// pollSignalTest이며, 응답 모양(ok/serverMs/timings/totalNeedsAttention/signatures)과
// signatures 각 원소의 필드·값 계산 방식은 리팩터링 전과 동일하다(customer/itemName/
// comments 등 lib/feedEngine.js가 추가로 계산하는 필드는 여기서 그냥 버리고 응답에 안 넣음).
exports.pollSignalTest = async (req, res) => {
  setCors(res);
  gzipJson_(req, res); // 2026-11-25 요금 절감 A
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, focused } = req.body || {};
    // 2026-11-30 A안: 앱이 보낸 "창이 맨 앞인지"(true/false)만 넘김 — 없으면(예전 앱) 예전과 똑같이 동작(lib/auth.js)
    const auth = await authenticateSession(firestore, sessionToken, typeof focused === 'boolean' ? { focused: focused } : undefined);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const entries = feedEngine.buildFeedEntries(viewer, allPosts, allItems, allComments, leadScope, teamByEmail);

    let totalNeedsAttention = 0;
    const signatures = [];
    entries.forEach(function (entry) {
      if (entry.needsAttention) totalNeedsAttention += 1;
      entry.items.forEach(function (s) {
        signatures.push({
          postId: entry.post.id,
          itemId: s.itemId,
          commentCount: s.commentCount,
          lastCommentAt: s.lastCommentAtMs !== null ? new Date(s.lastCommentAtMs).toISOString() : null
        });
      });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, totalNeedsAttention, signatures });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getFeedTest, /getNotificationsTest, /getPostByIdTest (2026-08-20, 2단계 — 실제 구현
// 완료, 로컬 parity 검증 대상. 아직 Cloud Run에 배포하지 않았고 프론트엔드도 연결하지 않았다.)
//
// 3개 함수 모두 공통 1~3단계(세션 인증 -> 5개 시트 batchGet -> 뷰어/leadScope/teamByEmail
// 조립 -> feedEngine.buildFeedEntries 또는 buildFeedEntry 호출) 후, 함수별로 다른 4단계
// (feedResponses의 응답 생성 함수)만 다르다. Code.gs의 handleGetFeed_/handleGetNotifications_/
// handleGetPostById_와 같은 값을 내는 것을 목표로 한다(FEED_NOTIFICATIONS_POSTBYID_LIB_SPEC.md
// 5번 섹션 참고. getPostByIdTest는 설계 문서와 달리 buildFeedEntries(전체) 대신
// buildFeedEntry(단일 게시물)를 직접 쓰도록 조정했다 — NOT_FOUND/FORBIDDEN을 구분하려면
// "게시물 자체가 없음"과 "있지만 안 보임"을 나눠야 하는데, buildFeedEntries가 이미 필터링한
// entries만 보면 이 둘을 구분할 수 없기 때문이다).

exports.getFeedTest = async (req, res) => {
  setCors(res);
  gzipJson_(req, res); // 2026-11-25 요금 절감 A
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, cursor, limit } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const entries = feedEngine.buildFeedEntries(viewer, allPosts, allItems, allComments, leadScope, teamByEmail);

    const feedDisplayDays = Number(settings['뉴스피드출력기간']) || 14;
    const result = feedResponses.buildGetFeedResponse(entries, { cursor: cursor, limit: limit, feedDisplayDays: feedDisplayDays });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getReportsTest (2026-12-28 시황 리포트 5-가-2b, 설계서 v1.16 §5-1) — 「시황 리포트 [준비]」 화면 읽기. 관리자(ADMIN_EMAIL)만.
// { sessionToken, week?: 'yyyy-mm-dd'(그 주 아무 날, 없으면 이번 주) } → 그 주 리포트 게시물(준비 포함)·요일 탭·기초 원료 띠.
// 읽기만 한다(시트·Firestore에 쓰지 않음). 관리자가 아니면 시트를 읽기 전에 FORBIDDEN. 계산은 lib/reportView.js.
// ---------------------------------------------------------------------------
const reportView = require('./lib/reportView');
exports.getReportsTest = async (req, res) => {
  setCors(res);
  gzipJson_(req, res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, week } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) { res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth)); return; }
    const timings = Object.assign({}, auth.timings);
    if (!isAdminViewer_({ email: auth.email })) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'FORBIDDEN' }); return; }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const vr = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE, encodeURIComponent(SHEET_POST_NAME + '!A2:K'), POLL_ITEM_RANGE, POLL_COMMENT_RANGE, POLL_SETTINGS_RANGE,
      RAW_LINK_RANGE, encodeURIComponent('시황-시세!A2:K'), encodeURIComponent('시황-출처!A2:M')], { unformatted: true });
    timings.sheetMs = Date.now() - u0;
    const rows = function (i) { return (vr[i] && vr[i].values) || []; };
    const allUsers = rowsToUsers(rows(0));
    const viewer = feedEngine.findViewer(allUsers, auth.email);
    if (!viewer) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'USER_NOT_FOUND', email: auth.email }); return; }
    const result = reportView.buildReportsResponse({ viewer: viewer, postRows: rows(1), items: rowsToItems(rows(2)), comments: rowsToComments(rows(3)), users: allUsers,
      leadScope: parseSettings(rows(4))['팀장_열람범위'] || null, rawRows: rows(5), priceRows: rows(6), sourceRows: rows(7), week: week, nowMs: Date.now() });
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

exports.getNotificationsTest = async (req, res) => {
  setCors(res);
  gzipJson_(req, res); // 2026-11-25 요금 절감 A
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const entries = feedEngine.buildFeedEntries(viewer, allPosts, allItems, allComments, leadScope, teamByEmail);
    const result = feedResponses.buildGetNotificationsResponse(entries, viewer, allUsers);

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

exports.getPostByIdTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, postId } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!postId) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'MISSING_POST_ID' });
      return;
    }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const post = allPosts.find(function (p) { return p.id === postId; });
    if (!post) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'NOT_FOUND' });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const commentsByPost = feedEngine.groupCommentsByPost(allComments);
    const entry = feedEngine.buildFeedEntry(viewer, post, allItems, commentsByPost, leadScope, teamByEmail);
    if (!entry) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN' });
      return;
    }

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, feedResponses.buildPostDetailResponse(entry)));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getCommentsTest (getComments 이전 1단계 — 백엔드 구현/parity만, feed.html 연결은 별도 승인)
//
// Code.gs의 handleGetComments_/getCommentsForPost_를 그대로 옮긴 것. getPostByIdTest와
// 달리 게시물 자체가 존재하는지는 확인하지 않는다 — postId가 있으면(그 값이 실제 존재하는
// 게시물이 아니어도) 그냥 해당 postId로 걸린 댓글이 없다는 뜻이라 ok:true, comments:[]를
// 그대로 반환한다(NOT_FOUND 같은 별도 에러가 없음 — Code.gs와 동일).
exports.getCommentsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, postId } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!postId) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'MISSING_POST_ID' });
      return;
    }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const comments = feedEngine.visibleCommentsForPost(allComments, postId, viewer.role, teamsLib.viewTeams(viewer), leadScope, teamByEmail);

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, feedResponses.buildGetCommentsResponse(comments)));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getThreadSeenTest (2026-08-19, getThreadSeen 단독 이전 1단계 — 분석/설계 승인 완료)
//
// Code.gs의 handleGetThreadSeen_/getThreadSeenMap_을 그대로 옮긴 것. buildFeedEntry_ 등 피드/알림
// 쪽 공용 판정 로직과는 전혀 무관한, 완전히 독립적인 단순 조회다 — '댓글확인이력' 시트(이메일/
// postId/itemId/확인시각)에서 요청자 본인 이메일에 해당하는 행만 걸러 {postId-itemId: 확인시각}
// 맵으로 돌려준다. 쓰기 쪽(markThreadSeen)은 이번 이전 범위가 아니라 계속 Apps Script에 남는다
// (markChecked/updateSettings와 동일한 "읽기만 이전" 패턴).
//
// [parity 주의] 이메일 비교는 Code.gs의 getThreadSeenMap_과 완전히 동일하게 trim() 없이
// toLowerCase()만 적용한다 — 다른 *Test 함수들(whoamiTest 등)은 안전을 위해 trim()을 추가로
// 쓰지만, 여기서는 기존 로직과 "한 글자도 다르지 않게" 맞추는 것을 우선했다
// (cloud-run/mro-functions/tests/threadseen-parity/에서 검증).
const SHEET_THREAD_SEEN_NAME = '댓글확인이력';
const THREAD_SEEN_RANGE = encodeURIComponent(SHEET_THREAD_SEEN_NAME + '!A2:D');
exports.getThreadSeenTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  const timings = {};
  try {
    const { sessionToken } = req.body || {};
    if (!sessionToken) {
      const serverMs = Date.now() - t0;
      res.status(400).json({ ok: false, serverMs, error: 'MISSING_SESSION_TOKEN' });
      return;
    }
    const s0 = Date.now();
    const sessionSnap = await firestore.collection('sessions').doc(sessionToken).get();
    timings.sessionMs = Date.now() - s0;
    if (!sessionSnap.exists) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_NOT_FOUND' });
      return;
    }
    const session = sessionSnap.data();
    const expiresAtRaw = session.expiresAt;
    const expiresAt = (expiresAtRaw && expiresAtRaw.toDate) ? expiresAtRaw.toDate() : new Date(expiresAtRaw);
    if (!(expiresAt.getTime() > Date.now())) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'SESSION_EXPIRED' });
      return;
    }
    await touchSession_(sessionSnap.ref, expiresAt); // 슬라이딩 세션 연장 (기존 Phase 1과 동일, 2026-11-25: 50초 안이면 건너뜀)
    const email = session.email;
    const u0 = Date.now();
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
    const client = await auth.getClient();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${THREAD_SEEN_RANGE}`;
    const resp = await client.request({ url });
    timings.sheetMs = Date.now() - u0;
    const rows = (resp.data && resp.data.values) || [];
    const seenMap = {};
    rows.forEach(function (row) {
      if (String(row[0]).toLowerCase() === String(email).toLowerCase()) {
        seenMap[row[1] + '-' + row[2]] = row[3];
      }
    });
    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, seenMap });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /markThreadSeenTest (markThreadSeen 1단계 — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: WRITE_API_MIGRATION_PREP_REVIEW.md(분석) -> MARKTHREADSEEN_CLOUDRUN_DESIGN.md
// (0단계+1단계 설계 확정 승인) -> 이번 코드 구현 승인. 다음 단계(별도 승인 필요):
// GitHub 커밋 -> Firestore TTL 설정 -> parity 테스트 -> Cloud Run 배포 -> feed.html 연결.
//
// Code.gs의 handleMarkThreadSeen_(3399~3427행)을 그대로 옮긴 것. LockService(스크립트
// 전체 단일 락) 대신 lib/writeIdempotency.js의 Firestore 트랜잭션 기반 idempotencyKey
// dedup을 쓴다 — 설계 문서 2-3의 결론(markThreadSeen은 upsert라 완벽한 분산 락 없이도
// 안전하다)에 따라, "같은 논리적 요청의 재실행 방지"만 Firestore로 재현하고 진짜 동시
// 레이스는 upsert 특성(같은 email+postId+itemId 행을 찾아 갱신/추가)에 맡긴다.
//
// [권한] 이 함수만 쓰기 스코프(spreadsheets, 읽기+쓰기)를 쓴다. 다른 모든 기존 함수는
// 여전히 spreadsheets.readonly만 쓰고, lib/sheetsClient.js(공유 읽기 전용 클라이언트)도
// 이 함수 때문에 건드리지 않았다 — 최소 권한 원칙(설계 문서 1-6/3-3).
//
// [선행 조건, 2026-08-20 확인 완료] Cloud Run 실행 서비스 계정
// (771006650918-compute@developer.gserviceaccount.com)을 대상 스프레드시트에 편집자로
// 공유 완료(재홍님 직접 확인).
exports.markThreadSeenTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, postId, itemId, idempotencyKey } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const result = await withIdempotency(firestore, idempotencyKey, 'markThreadSeen', async function () {
      return markThreadSeenAction_(email, postId, itemId);
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// Code.gs handleMarkThreadSeen_의 upsert 로직(3399~3427행)과 동일한 판단(이메일은
// toLowerCase()만 비교, postId/itemId는 String() 비교) + 동일한 컬럼 배치(A=이메일,
// B=postId, C=itemId, D=확인시각 ISO 문자열). 반환값은 Code.gs와 정확히 같은 모양
// ({ok:true} 또는 {ok:false, error:'MISSING_FIELDS'}) — withIdempotency()가 이 반환값을
// 그대로 Firestore에 캐시하고 재반환하므로, 여기서 serverMs/timings 같은 요청별 필드를
// 넣지 않는다(그건 바깥 exports.markThreadSeenTest가 매 요청마다 새로 붙인다).
async function markThreadSeenAction_(email, postId, itemId) {
  const postIdStr = String(postId || '');
  const itemIdStr = String(itemId || '');
  if (!postIdStr || !itemIdStr) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const client = await auth.getClient();

  const getUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${THREAD_SEEN_RANGE}`;
  const getResp = await client.request({ url: getUrl });
  const rows = (getResp.data && getResp.data.values) || [];

  const nowIso = new Date().toISOString();
  let matchedRowIndex = -1; // rows는 A2:D부터 시작하는 배열 — 인덱스 0 == 시트의 2행
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (String(row[0]).toLowerCase() === String(email).toLowerCase() &&
        String(row[1]) === postIdStr && String(row[2]) === itemIdStr) {
      matchedRowIndex = i; // 2026-08-24 수정: 마지막 일치 행을 계속 갱신 (break 제거)
    }
  }

  if (matchedRowIndex !== -1) {
    const sheetRow = matchedRowIndex + 2;
    const updateRange = encodeURIComponent(SHEET_THREAD_SEEN_NAME + '!D' + sheetRow);
    const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${updateRange}?valueInputOption=RAW`;
    await client.request({ url: updateUrl, method: 'PUT', data: { values: [[nowIso]] } });
  } else {
    const appendRange = encodeURIComponent(SHEET_THREAD_SEEN_NAME + '!A:D');
    const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    await client.request({ url: appendUrl, method: 'POST', data: { values: [[email, postIdStr, itemIdStr, nowIso]] } });
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// POST /postCommentTest (postComment 1단계 — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: WRITE_API_MIGRATION_PREP_REVIEW.md(분석) -> POSTCOMMENT_CLOUDRUN_DESIGN_v2.md
// (설계 확정 승인, 2026-08-21) -> 이번 코드 구현 승인. 다음 단계(별도 승인 필요):
// 로컬 parity 테스트 -> GitHub 커밋 -> Cloud Run 배포 -> feed.html 연결(3단 폴백 정책).
//
// Code.gs의 handlePostComment_(2269~2370행)을 그대로 옮긴 것. 세션 인증(lib/auth.js)·시트
// 읽기(lib/sheetsClient.js)·updatedPost 재계산(lib/feedEngine.js, lib/feedResponses.js)은
// getCommentsTest/getFeedTest/getPostByIdTest와 완전히 동일한 기존 모듈을 그대로 재사용한다
// (설계 문서 2번/9번 결론). 이번에 새로 작성한 것은 (a) 댓글 작성 권한 게이트(findPost_/
// isManagerForItem_ 대응, postCommentAction_ 내부)와 (b) Sheets API append(appendCommentRow_)
// 두 가지뿐이다.
//
// [권한] 이 함수만 쓰기 스코프(spreadsheets, 읽기+쓰기)를 쓴다(markThreadSeenTest와 동일한
// 최소 권한 원칙). 다른 모든 읽기 함수(lib/sheetsClient.js 공유 클라이언트 포함)는 건드리지
// 않았다 — grep으로 재확인: 이 함수 밖에서 'spreadsheets'(쓰기) 스코프를 쓰는 곳은
// markThreadSeenAction_뿐이다.
//
// [폴백 정책, 설계 문서 3번] 이 함수의 응답 자체에는 "사전 실패/애매한 실패" 구분 필드를
// 넣지 않는다 — 클라이언트가 "정상 JSON 응답을 받았는가"만으로 이미 구분할 수 있기 때문
// (설계 문서 3-4 결론). ok:false로 오는 에러 코드는 전부 "시트에 쓰기 전에 걸린" 사전 실패이고,
// 응답 자체를 못 받은 경우(타임아웃/5xx/네트워크 예외)만 클라이언트가 애매한 실패로 판단한다.
//
// [idempotency, 설계 문서 4번] withIdempotency()가 postCommentAction_ 전체(권한 검증 포함)를
// 감싼다 — Code.gs 디스패처가 handlePostComment_ 전체를 withIdempotency_로 감싸는 것과 동일
// (197행). 즉 같은 idempotencyKey로 재요청하면, 최초 실행이 검증 에러(MISSING_FIELDS 등)로
// 끝났어도 재검증 없이 그 에러를 그대로 캐시에서 돌려준다 — Code.gs와 동일한 동작.
exports.postCommentTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, postId, itemId, content, parentCommentId, idempotencyKey } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    // authenticateRequest_의 findUser_ 실패(Code.gs 187~190행, UNAUTHORIZED)에 대응 — 다른
    // *Test 함수들과 동일하게 세션 인증 자체와는 별개로, 세션의 이메일이 실제 사용자팀마스터에
    // 있는지 여기서 확인한다(withIdempotency로 감싸지 않는 부분 — Code.gs도 이 확인은
    // 디스패처의 switch 진입 전에 하고, withIdempotency_는 handlePostComment_ 호출만 감싼다).
    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    // 2026-12-24 5-가-2: 관리자는 준비 중 리포트에도 댓글(시험용 — 리포트 화면). 다른 사람은 지금처럼 준비 리포트 = 없는 게시물.
    // 리포트 게시물이면 원자재마스터를 더 읽어 연결 규칙(완전 일치, 설계서 4-1)으로 첫 댓글 담당·묶음을 판단한다(뉴스면 안 읽음 — 예전 읽기 그대로).
    const isAdmin = isAdminViewer_(viewer);
    const postsForAction = isAdmin ? rowsToPostsAll((valueRanges[1] && valueRanges[1].values) || []) : allPosts;
    const target = postsForAction.find(function (p) { return String(p.id).trim() === String(postId || '').trim(); });
    let rawMap = null;
    if (target && target.kind === sheetsReportKind_) {
      const r0 = Date.now();
      const rv = await batchGetValues(client, SPREADSHEET_ID, [RAW_LINK_RANGE], { unformatted: true });
      rawMap = feedEngine.rawMaterialLinkMap((rv[0] && rv[0].values) || []);
      timings.rawMs = Date.now() - r0;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'postComment', async function () {
      return postCommentAction_(viewer, allUsers, postsForAction, allItems, allComments, settings, {
        postId: postId, itemId: itemId, content: content, parentCommentId: parentCommentId
      }, { rawMap: rawMap, isAdmin: isAdmin });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// Code.gs isManagerForItem_(2228~2234행) 포팅. Code.gs는 getItemById_로 품목마스터를 다시
// 읽지만, 여기서는 postCommentTest가 이미 batchGet으로 받아온 allItems 배열에서 조회한다
// (다른 *Test 함수들이 fresh read 대신 배치 결과를 재사용하는 것과 동일한 패턴). manager 이름
// 비교(trim), post.materialName이 item.materials에 포함되는지(indexOf) — Code.gs와 동일.
// 2026-12-24 5-가-2(설계서 4-7): 리포트 게시물은 ②를 부분 일치 대신 연결 규칙(reportRelatedItems — 완전 일치·기초 원료 1순위)으로.
// 기초 원료 리포트(예: R22 게시물 ↔ 테프론 품목)도 통과하고, "재생 폴리에틸렌" 같은 부분 일치 품목은 막힌다. 뉴스는 예전 그대로.
function isManagerForItem_(viewer, itemId, post, allItems, rawMap) {
  const item = allItems.find(function (it) { return String(it.itemId).trim() === String(itemId).trim(); });
  if (!item) return false;
  if (String(item.manager).trim() !== String(viewer.name).trim()) return false;
  if (post && post.kind === sheetsReportKind_) return isLinkedReportItem_(post, itemId, allItems, rawMap);
  if (post && String(item.materials || '').indexOf(post.materialName) === -1) return false;
  return true;
}
// 리포트 게시물에 연결된 활성 품목인지(완전 일치 규칙). rawMap이 없으면 연결 없음(false).
function isLinkedReportItem_(post, itemId, allItems, rawMap) {
  return feedEngine.reportRelatedItems(post, allItems, rawMap).some(function (it) { return String(it.itemId).trim() === String(itemId).trim(); });
}
function isAdminViewer_(viewer) { return String((viewer && viewer.email) || '').trim().toLowerCase() === ADMIN_EMAIL; }
const sheetsReportKind_ = '리포트';
const RAW_LINK_RANGE = encodeURIComponent('원자재마스터!A2:I'); // 리포트 연결 규칙용(B 원자재명·F 기초 원료·I 시세)

// Code.gs appendComment_(2180~2184행) 대응. Sheets API values:append로 '댓글' 시트에 한 행
// 추가한다. markThreadSeenAction_과 동일한 최소 권한 원칙에 따라, 이 함수 안에서만 쓰기
// 스코프(spreadsheets, 읽기+쓰기)의 GoogleAuth를 새로 만든다 — 다른 모든 함수(lib/sheetsClient.js
// 공유 클라이언트 포함)는 여전히 spreadsheets.readonly만 쓴다.
async function appendCommentRow_(row) {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const client = await auth.getClient();
  const appendRange = encodeURIComponent(SHEET_COMMENT_NAME + '!A:I');
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  await client.request({ url: appendUrl, method: 'POST', data: { values: [row] } });
}

// [2026-08-21 수정] Code.gs의 appendComment_는 실제 Date 객체를 시트에 써서(sheet.appendRow의
// 마지막 인자가 new Date()) 진짜 날짜형 셀이 되는데, 처음 구현에서는 이 함수가 ISO 문자열
// (new Date().toISOString())을 그대로 써서 문자(텍스트)형 셀이 되는 실수가 있었다. 이번에
// lib/feedEngine.js의 sheetSerialToMs(시트 시리얼 -> UTC ms, 25~30행)의 정확한 역함수를 만들어,
// Apps Script가 실제로 만드는 것과 같은 시트 시리얼 "숫자"를 계산해서 쓴다 — 그래야 이 셀이
// 기존 행들과 동일하게 숫자(날짜)형 셀이 되고, 이후 getCommentsTest/getFeedTest/pollSignalTest가
// UNFORMATTED_VALUE로 다시 읽었을 때도 기존 행과 같은 숫자 형태로 돌아온다.
// (feedEngine.js는 이 오프셋 상수를 export하지 않아 값(서울=UTC+9, DST 없음)만 그대로
// 복사해 둔다 — feedEngine.js의 SPREADSHEET_UTC_OFFSET_MS가 바뀌면 이 값도 함께 바꿔야 한다.
// 이 상수/함수는 postCommentAction_ 전용이며 다른 함수에는 쓰지 않는다.)
const POSTCOMMENT_SPREADSHEET_UTC_OFFSET_MS = 9 * 60 * 60 * 1000; // Asia/Seoul, DST 없음
function msToSheetSerial_(ms) {
  return (ms + POSTCOMMENT_SPREADSHEET_UTC_OFFSET_MS) / 86400000 + 25569;
}

// Code.gs handlePostComment_(2269~2370행)의 검증 + 작성 + 응답 재계산 로직 포팅.
// withIdempotency()가 이 함수 전체를 감싸므로(위 exports.postCommentTest 주석 참고), 여기서
// 반환하는 에러 응답도 그대로 idempotency 캐시에 남는다 — Code.gs와 동일한 동작.
//
// [설계 문서 2-2/2-3 결론] 권한 게이트(findPost_/isManagerForItem_ 대응)는 이번에 새로
// 포팅했고, updatedPost 재계산은 lib/feedEngine.js의 buildFeedEntry + lib/feedResponses.js의
// shapeEntryAsPost를 그대로 재사용한다(getFeedTest/getPostByIdTest가 이미 검증한 것과 동일한
// 함수) — 새 계산 로직을 따로 만들지 않았다.
// opts(2026-12-24 5-가-2): rawMap(리포트 연결 규칙), isAdmin(관리자 — 준비 리포트 시험 댓글). 안 주면 예전과 같다.
async function postCommentAction_(viewer, allUsers, allPosts, allItems, allComments, settings, body, opts) {
  opts = opts || {};
  if (viewer.role === '일반') {
    return { ok: false, error: 'FORBIDDEN_VIEWER' };
  }

  const postId = body.postId;
  const content = body.content;
  const itemId = body.itemId || '';
  const parentCommentId = body.parentCommentId || '';

  if (!postId || !content) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const post = allPosts.find(function (p) { return String(p.id).trim() === String(postId).trim(); });
  if (!post) {
    return { ok: false, error: 'POST_NOT_FOUND' };
  }
  // 준비 리포트는 관리자만(allPosts에 준비 줄이 들어오는 건 관리자뿐 — 안전을 위해 한 번 더 막음)
  if (post.ready && !opts.isAdmin) {
    return { ok: false, error: 'POST_NOT_FOUND' };
  }
  const adminReady = !!(opts.isAdmin && post.ready && post.kind === sheetsReportKind_);

  const existingForPost = allComments.filter(function (c) { return String(c.postId).trim() === String(postId).trim(); });

  if (itemId) {
    const existingForItem = existingForPost.filter(function (c) { return String(c.itemId) === String(itemId); });

    if (existingForItem.length === 0) {
      if (adminReady) {
        // 관리자 시험 댓글(준비 리포트): 담당 확인은 건너뛰되, 그 리포트에 연결된 품목에만. 이 댓글로는 ✓가 안 생긴다(feedEngine — 담당 본인 댓글만 ✓)
        if (!isLinkedReportItem_(post, itemId, allItems, opts.rawMap)) {
          return { ok: false, error: 'ITEM_NOT_LINKED' };
        }
      } else {
        if (viewer.role !== '담당') {
          return { ok: false, error: 'FIRST_COMMENT_MANAGER_ONLY' };
        }
        if (!isManagerForItem_(viewer, itemId, post, allItems, opts.rawMap)) {
          return { ok: false, error: 'NOT_ASSIGNED_MANAGER' };
        }
      }
      if (parentCommentId) {
        return { ok: false, error: 'FIRST_COMMENT_CANNOT_HAVE_PARENT' };
      }
    } else if (parentCommentId) {
      const parentExists = existingForPost.some(function (c) { return String(c.commentId) === String(parentCommentId); });
      if (!parentExists) {
        return { ok: false, error: 'PARENT_COMMENT_NOT_FOUND' };
      }
    }
  } else {
    if (existingForPost.length === 0) {
      return { ok: false, error: 'NO_CONFIRMED_ITEM_YET' };
    }
    if (parentCommentId) {
      const parentExists = existingForPost.some(function (c) { return String(c.commentId) === String(parentCommentId); });
      if (!parentExists) {
        return { ok: false, error: 'PARENT_COMMENT_NOT_FOUND' };
      }
    }
  }

  const commentId = crypto.randomUUID();
  // [2026-08-21 수정] ISO 문자열 대신 Apps Script의 new Date()와 동일한 의미를 갖는 시트
  // 시리얼 번호로 써서, 실제 날짜형 셀이 되도록 한다(위 msToSheetSerial_ 주석 참고).
  const createdAtSerial = msToSheetSerial_(Date.now());
  await appendCommentRow_([commentId, postId, itemId, viewer.email, viewer.name, viewer.role, parentCommentId, content, createdAtSerial]);

  // Code.gs 2331~2369행과 동일한 절차: 갱신된 댓글 목록 + 이 게시물의 최신 buildFeedEntry_
  // 결과를 함께 반환. lib/feedEngine.js/lib/feedResponses.js를 그대로 재사용(신규 계산 없음).
  // createdAtRaw도 시트에서 UNFORMATTED_VALUE로 읽었을 때와 같은 "숫자" 형태(createdAtSerial)로
  // 넣는다 — sheetSerialToMs가 다른 기존 댓글(숫자)과 정확히 같은 분기(숫자 처리)를 타게 하기
  // 위함이다(ISO 문자열도 sheetSerialToMs의 문자열 분기에서 결과적으로는 올바른 UTC ms를
  // 계산해내지만, 굳이 다른 분기를 타게 두지 않고 기존 댓글과 완전히 같은 형태로 통일한다).
  const newComment = {
    commentId: commentId, postId: postId, itemId: itemId, authorEmail: viewer.email,
    authorName: viewer.name, authorRole: viewer.role, parentCommentId: parentCommentId,
    content: content, createdAtRaw: createdAtSerial
  };
  const updatedAllComments = allComments.concat([newComment]);

  const leadScope = settings['팀장_열람범위'] || null;
  const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
  const visibleComments = feedEngine.visibleCommentsForPost(updatedAllComments, postId, viewer.role, teamsLib.viewTeams(viewer), leadScope, teamByEmail);
  const commentsResp = feedResponses.buildGetCommentsResponse(visibleComments);

  const commentsByPost = feedEngine.groupCommentsByPost(updatedAllComments);
  const entry = feedEngine.buildFeedEntry(viewer, post, allItems, commentsByPost, leadScope, teamByEmail, opts.rawMap || undefined);
  const updatedPost = entry ? feedResponses.shapeEntryAsPost(entry) : null;

  return { ok: true, commentId: commentId, comments: commentsResp.comments, updatedPost: updatedPost };
}

// ---------------------------------------------------------------------------
// POST /loginTest (login 3단계 — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: LOGIN_WHOAMI_MIGRATION_PLAN.md(1·2단계, 완료) -> NEXT_PHASE_ANALYSIS_2026-08-21.md
// (3단계 재검토) -> LOGIN_CLOUDRUN_DESIGN.md(설계 확정 승인) -> LOGIN_CLOUDRUN_IMPL_PLAN.md
// (파일/함수 단위 계획 승인) -> 이번 코드 구현 승인(2026-08-21). 다음 단계(별도 승인 필요):
// 로컬 parity 테스트 -> GitHub 커밋 -> Cloud Run 배포 -> feed.html/index.html 연결(이번
// 범위 아님 — 로그인 폼 배선은 3단계 설계 문서가 별도로 다룸).
//
// [권한] 이 함수만 쓰기 스코프(spreadsheets, 읽기+쓰기)를 쓴다 — markThreadSeenTest/
// postCommentTest와 동일한 최소 권한 원칙. 정확히는 updateLoginFailCountCell_ 하나만
// 이 스코프를 새로 만들고(사용자팀마스터 H열 한 칸만 쓴다), 사용자/설정 조회는 기존
// getSheetsClient()(읽기 전용, lib/sheetsClient.js — 수정 없이 재사용)를 그대로 쓴다.
//
// [세션] login은 기존 세션을 검증하는 쪽이 아니라 새로 발급하는 쪽이라, authenticateSession
// (lib/auth.js, 수정 없이 재사용 대상이지만 이 함수는 아예 호출하지 않음)을 쓰지 않는다 —
// 다른 모든 세션-소비 함수와 구조적으로 다른 지점.
//
// [Split-brain 방지, LOGIN_CLOUDRUN_DESIGN.md 4번] postComment와 달리 실패 시에도 Apps
// Script로 넘기지 않는다(실패 자체가 failCount 증가라는 부작용을 가지므로, 두 백엔드가
// 각자 처리하면 이중 카운트 위험). idempotencyKey + withIdempotency(lib/writeIdempotency.js,
// 수정 없이 재사용)로 "같은 시도의 재시도" 중복 쓰기를 막는다 — 이 함수 자체는 한 번
// 요청받으면 한 번 처리할 뿐이고, 애매한 실패 시 같은 키로 재시도할지는 호출부(이번 범위
// 아님)가 결정한다.
const LOGIN_LOCK_STALE_MS = 10000; // 10초 — 죽은 락(크래시 등으로 해제 안 됨) 자가 회수 기준
const LOGIN_LOCK_WAIT_MS = 3000;   // 최대 3초 대기
const LOGIN_LOCK_POLL_MS = 200;    // 200ms 간격으로 재확인

// LOGIN_CLOUDRUN_DESIGN.md 7-2/7-3: "이 이메일에 대한 로그인 시도"를 Firestore 문서
// loginLocks/{email}로 표현하는 분산 락. Firestore 트랜잭션은 이 락 문서 자체(Firestore
// 네이티브 데이터)에만 원자성을 보장한다 — failCount의 실제 값은 Sheets 셀에 있어서 이
// 트랜잭션이 "Sheets 읽기 -> 계산 -> 쓰기" 구간까지 원자화하지는 못한다. 대신 이 락이 그
// 구간을 "한 번에 한 요청만" 실행하도록 직렬화해서 같은 효과를 낸다(idempotencyKey/
// withIdempotency와는 다른 메커니즘 — 그건 "같은 시도의 재시도"를, 이건 "다른 시도끼리의
// 동시 실행"을 다룬다).
//
// [알려진 한계, 미리 밝혀둠] 같은 idempotencyKey의 재시도가 원본 요청이 아직 처리 중일 때
// 도착하면, withIdempotency의 IN_PROGRESS 폴링에 도달하기 전에 이 락에서 먼저 대기/실패할
// 수 있다(LOGIN_BUSY_RETRY). login 처리 시간이 보통 1초 안팎이고 클라이언트 재시도는
// 응답 타임아웃(초 단위) 이후에만 발생하므로 실제로는 드문 경합이며, 이 경우에도 이중
// 실행은 발생하지 않는다(실패로 끝날 뿐 — 안전한 방향의 트레이드오프).
async function acquireLoginLock_(email, holderId) {
  const ref = firestore.collection('loginLocks').doc(email);
  const deadline = Date.now() + LOGIN_LOCK_WAIT_MS;
  for (;;) {
    const acquired = await firestore.runTransaction(async function (tx) {
      const snap = await tx.get(ref);
      const now = Date.now();
      if (snap.exists) {
        const lockedAtRaw = snap.data().lockedAt;
        // 실제 Firestore는 Date를 Timestamp로 저장/반환하지만(lib/auth.js의
        // authenticateSession과 동일한 방어), 로컬 parity 테스트의 fake_firestore.js는
        // 그냥 JS Date를 그대로 돌려주므로 두 경우 모두 처리한다.
        const lockedAt = (lockedAtRaw && lockedAtRaw.toMillis) ? lockedAtRaw.toMillis() : new Date(lockedAtRaw).getTime();
        if (now - lockedAt < LOGIN_LOCK_STALE_MS) {
          return false; // 다른 요청이 아직 유효한 락을 쥐고 있음
        }
        // LOGIN_LOCK_STALE_MS보다 오래된 락은 죽은 락으로 간주하고 뺏어옴(자가 복구)
      }
      tx.set(ref, { lockedAt: new Date(now), holderId: holderId });
      return true;
    });
    if (acquired) return true;
    if (Date.now() >= deadline) return false;
    await new Promise(function (resolve) { setTimeout(resolve, LOGIN_LOCK_POLL_MS); });
  }
}

async function releaseLoginLock_(email, holderId) {
  const ref = firestore.collection('loginLocks').doc(email);
  try {
    const snap = await ref.get();
    if (snap.exists && snap.data().holderId === holderId) {
      await ref.delete(); // 내가 잡은 락일 때만 해제(다른 요청의 락을 실수로 지우지 않음)
    }
  } catch (e) {
    console.error('releaseLoginLock_ 실패(무시, ' + LOGIN_LOCK_STALE_MS + 'ms 뒤 자동 회수됨): ' + e);
  }
}

// Code.gs의 hashPassword_(331~335행)를 Node 표준 crypto로 이식. 신규 npm 의존성 없음
// (crypto는 파일 상단에서 이미 require됨 — postComment의 commentId 생성용으로 먼저 추가됨).
function hashPassword_(password, email) {
  const raw = password + ':' + String(email).trim().toLowerCase();
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

// markThreadSeenAction_/appendCommentRow_과 동일한 최소 권한 원칙: 이 함수 안에서만
// 쓰기 스코프(spreadsheets, 읽기+쓰기)의 GoogleAuth를 새로 만든다. 사용자팀마스터 시트의
// H열(로그인실패횟수) 한 칸만 쓴다 — rowIndex는 LOGIN_USER_RANGE(A2:I) 기준 0-indexed
// 행 위치이며, 실제 시트 행 번호는 rowIndex + 2이다.
async function updateLoginFailCountCell_(rowIndex, value) {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const client = await auth.getClient();
  const sheetRow = rowIndex + 2;
  const cellRange = encodeURIComponent(SHEET_USER_NAME + '!H' + sheetRow);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${cellRange}?valueInputOption=RAW`;
  await client.request({ url: url, method: 'PUT', data: { values: [[value]] } });
}

// 사용자팀마스터 !A2:I — 이미 존재하는 USER_DATA_RANGE(whoamiTest 등이 씀)를 그대로 재사용.
// login에는 whoamiTest가 안 쓰는 passwordHash(G)/failCount(H)/passwordChangedAt(I)도 필요해서,
// lib/sheetsClient.js의 rowsToUsers()(6개 필드만 매핑)는 쓰지 않고 이 파일 안에서 직접
// row를 읽는다(아래 loginAction_ 참고) — lib/sheetsClient.js는 수정하지 않는다.
const LOGIN_BATCH_RANGES = [USER_DATA_RANGE, SETTINGS_RANGE];

// Code.gs handleLogin_(231~293행)의 검증 체인 포팅. withIdempotency()가 이 함수 전체를
// 감싸므로(아래 exports.loginTest 참고), 실패 응답(WRONG_PASSWORD 등)도 그대로 idempotency
// 캐시에 남는다 — 같은 idempotencyKey로 재시도하면 failCount를 다시 건드리지 않고 캐시된
// 응답을 그대로 돌려받는다(postComment/markThreadSeen과 동일한 보장).
async function loginAction_(email, password, userRows, settings, deviceId) {
  if (!email || !password) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  let userRowIndex = -1;
  let user = null;
  for (let i = 0; i < userRows.length; i++) {
    const row = userRows[i];
    if (String(row[0] || '').trim().toLowerCase() === normalizedEmail) {
      userRowIndex = i;
      user = {
        email: row[0], name: row[1], role: row[2], team: row[3], teams: teamsLib.teamsOf(row[3], row[teamsLib.EXTRA_COL]), status: row[4],
        passwordHash: row[6] || null, failCount: Number(row[7]) || 0, passwordChangedAtRaw: row[8]
      };
      break;
    }
  }
  if (!user) {
    return { ok: false, error: 'USER_NOT_FOUND' };
  }
  if (user.status !== '활성') {
    return { ok: false, error: 'USER_INACTIVE' };
  }
  if (user.failCount >= 5) {
    return { ok: false, error: 'ACCOUNT_LOCKED' };
  }

  const computedHash = hashPassword_(password, email);
  if (!user.passwordHash || user.passwordHash !== computedHash) {
    await updateLoginFailCountCell_(userRowIndex, user.failCount + 1);
    return { ok: false, error: 'WRONG_PASSWORD' };
  }

  await updateLoginFailCountCell_(userRowIndex, 0);

  const sessionToken = crypto.randomUUID();
  const now = Date.now();
  // sessionSyncTest/Apps Script 로그인이 만드는 것과 동일한 필드 구조(email/createdAt/
  // expiresAt) — 다른 Cloud Run 함수들이 그대로 이 문서를 조회할 수 있어야 한다(2026-08-21
  // 사용자 요청으로 명시 확인됨). sessionSyncTest를 거치는 간접 경로 대신, 이미 Firestore
  // 클라이언트를 갖고 있으므로 직접 쓴다(불필요한 내부 HTTP 호출 한 단계 제거).
  //
  // [2026-09-10 추가, anyLive 이메일 단위 버그 수정] deviceId를 추가 필드로 저장한다(기존
  // email/createdAt/expiresAt 구조는 그대로 유지 — 다른 함수와의 호환성 그대로 보존).
  // pushSender.js가 "이 이메일의 세션이 하나라도 살아있는가"가 아니라 "이 기기(deviceId)의
  // 세션이 살아있는가"를 판단할 수 있어야, 같은 계정의 다른 기기가 살아있다는 이유로 이미
  // 죽은 기기에까지 푸시가 가는 문제(재홍님 실측 확인, 2026-09-09 — Cloud Logging에서 서로
  // 다른 기기가 서로 다른 시각에 각자 무활동 로그아웃을 감지하는 것을 직접 확인)를 막을 수
  // 있다. deviceId가 없는 요청(예: 롤백된 Apps Script 로그인 경로)은 null로 저장 —
  // pushSender.js는 deviceId가 없는/일치하는 세션이 없는 경우 기존 방식(이메일 전체 기준)
  // 으로 안전하게 대체 동작한다(하위 호환 — lib/pushSender.js의 isDeviceSessionAlive_ 참고).
  await firestore.collection('sessions').doc(sessionToken).set({
    email: email,
    createdAt: new Date(now),
    expiresAt: new Date(now + SESSION_TTL_MS),
    deviceId: deviceId || null
  });

  // [날짜 처리 주의] passwordChangedAt(I열)이 실제 날짜형 셀이면 UNFORMATTED_VALUE로 시트
  // 시리얼 넘버가 온다(Apps Script의 new Date(user.passwordChangedAt)은 SpreadsheetApp이
  // 이미 Date 객체로 반환해주므로 이 변환이 필요 없음 — Cloud Run만 필요). postComment 때
  // 발견된 것과 같은 종류의 함정을 피하기 위해, 새로 계산하지 않고 이미 검증된
  // lib/feedEngine.js의 sheetSerialToMs를 그대로 재사용한다(서울 UTC+9 보정 포함).
  const changedAtMs = feedEngine.sheetSerialToMs(user.passwordChangedAtRaw);
  const daysSincePwChange = changedAtMs !== null ? (now - changedAtMs) / 86400000 : Infinity;
  const expireDays = Number(settings['비밀번호만료일수']) || 90;
  const passwordExpired = daysSincePwChange > expireDays;

  return {
    ok: true,
    sessionToken: sessionToken,
    email: email,
    name: user.name,
    role: user.role,
    team: user.team,
    teams: user.teams,
    passwordExpired: passwordExpired
  };
}

exports.loginTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { email, password, idempotencyKey, deviceId } = req.body || {};
    if (!idempotencyKey) {
      const serverMs = Date.now() - t0;
      res.status(400).json({ ok: false, serverMs, error: 'MISSING_IDEMPOTENCY_KEY' });
      return;
    }

    const timings = {};
    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, LOGIN_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;
    const userRows = (valueRanges[0] && valueRanges[0].values) || [];
    const settings = parseSettings((valueRanges[1] && valueRanges[1].values) || []);

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const holderId = crypto.randomUUID();
    let locked = true;
    const l0 = Date.now();
    if (normalizedEmail) {
      locked = await acquireLoginLock_(normalizedEmail, holderId);
    }
    timings.lockMs = Date.now() - l0;
    if (!locked) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'LOGIN_BUSY_RETRY' });
      return;
    }

    try {
      const result = await withIdempotency(firestore, idempotencyKey, 'login', async function () {
        return loginAction_(email, password, userRows, settings, deviceId);
      });
      const serverMs = Date.now() - t0;
      res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
    } finally {
      if (normalizedEmail) {
        await releaseLoginLock_(normalizedEmail, holderId);
      }
    }
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getItemsTest, POST /getCustomersTest (품목 관리 페이지 읽기 1단계 — 코드 구현만,
// 아직 미배포/미연결)
// 승인 경로: 2026-08-25 채팅에서 분석/계획 승인(읽기 2개를 먼저, 댓글 수정/삭제, upsertItem
// 순서로 진행하기로 합의). 다음 단계(별도 승인 필요): parity 테스트 -> GitHub 커밋 ->
// Cloud Run 배포 -> feed.html 연결(getComments/getFeed와 동일한 "1회 시도 실패 시 조용히
// Apps Script로 폴백" 읽기 정책).
//
// [재사용] 세션 인증은 lib/auth.js, 시트 읽기는 lib/sheetsClient.js(rowsToUsers/rowsToItems/
// parseSettings — 전부 기존 함수, 이번에 수정 없음)를 그대로 쓴다. 품목마스터 범위(POLL_ITEM_RANGE)도
// pollSignalTest/postCommentTest가 이미 쓰는 것과 동일한 상수를 그대로 재사용한다. 새로
// 추가한 건 고객사마스터 범위(CUSTOMER_DATA_RANGE)와 그 행 변환 함수(lib/sheetsClient.js의
// rowsToCustomers, 순수 추가) 하나뿐이다.
//
// [권한] 둘 다 읽기 전용(spreadsheets.readonly)만 쓴다 — 쓰기 스코프를 새로 만들지 않았다.
//
// [2026-08-26 버그 수정] 초기 구현에서 getItemsTest 안에서 ADMIN_EMAIL을 참조하면서 정작
// 이 파일에는 그 상수를 선언하지 않아, 실제로 호출하면 매번 "ADMIN_EMAIL is not defined"
// ReferenceError로 500이 나는 상태로 커밋되어 있었다(로컬 스텁 테스트로 재현 확인). parity
// 테스트는 apps_script_ref.js/cloudrun_port.js가 각자 자기 파일에 별도로 ADMIN_EMAIL을
// 선언해 두어서 이 누락을 잡아내지 못했다 — index.js 자체를 실행해보지 않은 것이 원인.
// Code.gs 33행과 값이 완전히 같다.
const ADMIN_EMAIL = 'jhjoo@nkmro.com';
const SHEET_CUSTOMER_NAME = '고객사마스터'; // 고객사마스터
const CUSTOMER_DATA_RANGE = encodeURIComponent(SHEET_CUSTOMER_NAME + '!A2:C');
const ITEMS_BATCH_RANGES = [POLL_USER_RANGE, POLL_ITEM_RANGE, POLL_SETTINGS_RANGE];
const ITEMS_RAW_RANGES = [encodeURIComponent('원자재마스터!A2:I'), encodeURIComponent('시황-출처!A2:M')]; // 6단계: 관리자가 볼 때만 같은 요청에 붙여 읽음

// Code.gs handleGetItems_(3455~3487행) 포팅. [패리티 주의] 첫 번째 필터(!isAdmin일 때 팀
// 불일치 행 제외)와 두 번째 필터(역할별 재필터링 — 담당은 무조건, 팀장은 팀장_열람범위 설정이
// '전체'가 아닐 때만 자기 팀으로 재필터링)가 원본처럼 이중으로 겹쳐 있다 — 겉보기엔 중복 같지만
// isAdmin이면서 role이 '담당'인 경우 등 실제로 결과가 달라지는 조합이 있어(예: isAdmin=true,
// role='담당'이면 첫 필터는 건너뛰지만 두 번째 필터가 다시 자기 팀으로 좁힘), 하나로 합치지
// 않고 원본 두 단계 구조를 그대로 옮겼다. 빈 itemId 행 제외(Code.gs의 `if (!row[0]) continue`)도
// rowsToItems가 String(row[0])으로 항상 문자열을 만들어버리는 것(빈 값도 "undefined"가 될 위험)을
// 피하기 위해, 매핑 전 원본 행 배열에서 먼저 걸러낸다.
// 담당 품목 관리 = 담당 칸이 내 이름인 품목만(앞뒤 빈칸 무시). 이름이 비면 아무것도 안 보임
function itemsOwnOnly_(items, viewer) {
  const me = String((viewer && viewer.name) || '').trim();
  return me ? items.filter(function (it) { return String(it.manager || '').trim() === me; }) : [];
}
exports._itemsOwnOnly = itemsOwnOnly_; // 시험용(tests/items_own_tests.js) — 함수 배포 대상 아님
exports.getItemsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const withRaw = isAdminViewer_({ email: email }); // 6단계: 기초 원료는 8단계 공개 전까지 관리자에게만
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, withRaw ? ITEMS_BATCH_RANGES.concat(ITEMS_RAW_RANGES) : ITEMS_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const rawItemRows = (valueRanges[1] && valueRanges[1].values) || [];
    const allItems = rowsToItems(rawItemRows.filter(function (row) { return !!row[0]; }));
    const settings = parseSettings((valueRanges[2] && valueRanges[2].values) || []);

    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }
    if (viewer.role !== '팀장' && viewer.role !== '담당') {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN' });
      return;
    }

    const isAdmin = String(viewer.email).trim().toLowerCase() === ADMIN_EMAIL;
    const items = [];
    allItems.forEach(function (it) {
      if (!isAdmin && !teamsLib.teamsMatch(viewer.teams || [viewer.team], [it.team])) return; // 겸임이면 맡은 팀 전부
      items.push({
        itemId: it.itemId, customer: it.customer, itemName: it.itemName, manager: it.manager,
        team: it.team, materials: it.materials, status: it.status
      });
    });

    let resultItems = items;
    if (viewer.role === '담당' && !isAdmin) {
      // 2026-12-09 재홍님: 담당은 자기 품목만(담당 칸 = 내 이름) — 전에는 팀 품목 전부가 보였음. 팀장·관리자는 그대로
      resultItems = itemsOwnOnly_(items, viewer);
    } else if (viewer.role === '담당') {
      resultItems = items.filter(function (it) { return teamsLib.teamsMatch(teamsLib.viewTeams(viewer), it.team); });
    } else if (viewer.role === '팀장') {
      const scope = settings['팀장_열람범위']; // 팀장_열람범위
      if (scope !== '전체') { // 전체
        resultItems = items.filter(function (it) { return teamsLib.teamsMatch(teamsLib.viewTeams(viewer), it.team); });
      }
    }

    const serverMs = Date.now() - t0;
    const out = { ok: true, serverMs, timings, items: resultItems };
    if (withRaw) out.rawInfo = baseMaterial.itemRawInfo((valueRanges[3] && valueRanges[3].values) || [], (valueRanges[4] && valueRanges[4].values) || []);
    res.status(200).json(out);
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// Code.gs handleGetCustomers_(3488~3501행) 포팅. [패리티 주의] 빈 행 제외 기준이 getItems와
// 다르다 — Code.gs가 `if (!row[1]) continue`(B열=name 기준, A열=code가 아님)를 쓰므로 여기서도
// 그대로 row[1] 기준으로 원본 행을 먼저 걸러낸다.
exports.getCustomersTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE, CUSTOMER_DATA_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }
    if (viewer.role !== '팀장') {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN' });
      return;
    }

    const rawCustomerRows = (valueRanges[1] && valueRanges[1].values) || [];
    const customers = rowsToCustomers(rawCustomerRows.filter(function (row) { return !!row[1]; }));

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, customers: customers });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /getUsersTest (사용자 현황 페이지 읽기, Track B — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: 2026-08-27 채팅에서 분석/설계 계획 승인 -> 이번 코드 구현 승인. 다음 단계
// (별도 승인 필요): parity 테스트 -> GitHub 커밋 -> Cloud Run 배포 -> feed.html 연결
// (getItems/getCustomers와 동일한 "1회 시도 실패 시 조용히 Apps Script로 폴백" 읽기 정책).
//
// [재사용] 세션 인증은 lib/auth.js, 시트 읽기는 lib/sheetsClient.js(getSheetsClient/
// batchGetValues/rowsToUsers — 전부 기존 함수, 이번에 수정 없음)를 그대로 쓴다. 새 range
// 상수도 필요 없다 — 기존 POLL_USER_RANGE(사용자팀마스터!A2:I) 하나만 읽으면 된다.
//
// [권한] Code.gs handleGetUsers_(3343~3364행) 포팅. isAdmin(ADMIN_EMAIL 본인)이거나
// role이 '담당'/'팀장'이면 호출 자체는 허용(FORBIDDEN 아님). admin이 아니면 결과가 자기
// 팀으로 좁혀진다. role이 '일반'/'임원'이면(admin 아닌 한) FORBIDDEN — settings 의존 없음
// (getItems의 팀장_열람범위 같은 2차 재필터가 원본에 없음, 그대로 옮김).
//
// [권한 범위] 읽기 전용(spreadsheets.readonly)만 쓴다 — 쓰기 스코프를 새로 만들지 않았다.
//
// [row 번호] Code.gs는 헤더 포함 배열을 i=1부터 순회하며 row: i+1을 반환한다. 여기서는
// POLL_USER_RANGE가 A2부터 시작(헤더 제외)하므로, 배열 인덱스 j에 대응하는 실제 시트 행
// 번호는 j+2다(j=0 -> 시트 2행, Code.gs의 i=1 -> row=2와 동일한 결과). rowsToUsers()는
// row 번호를 넣어주지 않으므로, viewer(호출자 본인) 조회에는 rowsToUsers()를 그대로 쓰고,
// 응답에 넣을 사용자 목록은 원본 행 배열(rawUserRows)을 직접 순회해 만든다 — rowsToUsers()
// 자체는 건드리지 않는다(다른 배포된 함수들이 그대로 쓰고 있음).
// 사용자 현황 목록 전용 범위 — K열(최종접속)까지(2026-11-18부터 L열 겸임팀까지). POLL_USER_RANGE도 2026-11-18부터 A2:L(K는 읽기만)
// (COMPETENCY_USER_RANGE처럼 필요한 함수만 넓힌 상수를 따로 두는 기존 방식 — 2026-11-18부터 둘 다 A2:L).
const USERS_LIST_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A2:M'); // 2026-11-18: L열 겸임팀까지 · 2026-12-05: M열 재고선매출올리기까지
const USER_UPLOAD_HEAD_RANGE = encodeURIComponent(SHEET_USER_NAME + '!M1'); // 2026-12-05 M1 머리글 확인용(lib/stockPresales.js uploadHeaderOk — '재고선매출올리기'일 때만 M열을 권한으로 씀)
exports.getUsersTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [USERS_LIST_RANGE, USER_UPLOAD_HEAD_RANGE], { unformatted: true }); // 2026-12-05: M1 머리글도 같은 요청으로
    const stockHeadOk = stockPresales.uploadHeaderOk(valueRanges[1]);
    timings.sheetMs = Date.now() - u0;

    const rawUserRows = (valueRanges[0] && valueRanges[0].values) || [];
    const allUsers = rowsToUsers(rawUserRows);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const isAdmin = String(viewer.email).trim().toLowerCase() === ADMIN_EMAIL;
    const isScopedRole = (viewer.role === '담당' || viewer.role === '팀장');
    if (!isAdmin && !isScopedRole) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN' });
      return;
    }

    const users = [];
    for (let i = 0; i < rawUserRows.length; i++) {
      const row = rawUserRows[i];
      if (!row[0]) continue;
      if (!isAdmin && (viewer.teams || [viewer.team]).indexOf(String(row[3]).trim()) < 0) continue; // 겸임 팀장 = 맡은 팀 전부
      users.push({ row: i + 2, email: row[0], name: row[1], role: row[2], team: row[3], extraTeams: String(row[teamsLib.EXTRA_COL] || '').trim(), status: row[4], lastAccessMs: lastAccess.readFromRow(row, feedEngine.sheetSerialToMs), stockUpload: stockHeadOk ? stockPresales.canUploadOf(row) : undefined }); // stockUpload = M열(2026-12-05 재고·선매출 재고/선매출 올리기 권한) — M1이 다르면 안 보냄(화면 체크칸 숨김)
    }

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, users: users, stockUploadHeaderOk: stockHeadOk });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /updateCommentTest, POST /deleteCommentTest (댓글 수정/삭제 이전 2단계 — 코드 구현만,
// 아직 미배포/미연결)
// 승인 경로: 2026-08-25 채팅에서 분석/계획 승인(1순위 읽기 2개 다음으로 댓글 수정/삭제,
// upsertItem 순서로 진행하기로 합의) -> 2026-08-26 이번 코드 구현 승인. 다음 단계(별도 승인
// 필요): parity 테스트 -> GitHub 커밋 -> Cloud Run 배포 -> feed.html 연결(postComment와
// 동일한 "1회 시도 + 같은 idempotencyKey로 재시도, 그래도 애매하면 폴백 없이 에러" 쓰기 정책).
//
// [재사용] 세션 인증(lib/auth.js), 초기 조회(lib/sheetsClient.js — allUsers/allPosts/allItems/
// settings), updatedPost 재계산(lib/feedEngine.js/lib/feedResponses.js), idempotency
// (lib/writeIdempotency.js)까지 postCommentTest와 완전히 동일한 기존 모듈을 그대로 재사용한다.
//
// [parity 주의 — fresh read, 2026-08-25 채팅에서 결정] Code.gs의 handleUpdateComment_/
// handleDeleteComment_(2446~2510행)는 각자 sheet.getDataRange()/getRange().getValues()로
// "그 요청 시점의" 댓글 시트를 직접 다시 읽어서 대상 행을 찾는다 — 요청 앞부분에서 이미
// 읽어둔 배열을 재사용하지 않는다. 이 파일도 동일하게, 요청 맨 앞 batchGet(allUsers/allPosts/
// allItems/settings)과는 별도로, 댓글 시트만 withIdempotency() 안(실제 쓰기 직전)에서 매번
// 새로 GET한다 — 앞선 배치의 댓글 스냅샷은 두 함수 다 아예 쓰지 않는다.
//
// [락 없음, 2026-08-25 채팅에서 결정] Code.gs 원본에도 이 두 핸들러에는 LockService가 없다
// (upsertItem만 있음) — 패리티 우선으로 이번에도 새 락을 추가하지 않는다.
//
// [권한] 둘 다 쓰기 스코프(spreadsheets, 읽기+쓰기)를 쓴다 — postCommentTest/
// markThreadSeenTest와 동일한 최소 권한 원칙에 따라, 이 두 함수 전용 헬퍼
// (getCommentWriteClient_) 안에서만 새로 만든다. 초기 조회(getSheetsClient, allUsers/
// allPosts/allItems/settings)는 여전히 기존 읽기 전용 공유 클라이언트를 그대로 쓴다.
const UPDATE_DELETE_COMMENT_BATCH_RANGES = [POLL_USER_RANGE, POLL_POST_RANGE, POLL_ITEM_RANGE, POLL_SETTINGS_RANGE];

exports.updateCommentTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, commentId, content, idempotencyKey } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, UPDATE_DELETE_COMMENT_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const settings = parseSettings((valueRanges[3] && valueRanges[3].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'updateComment', async function () {
      return updateCommentAction_(viewer, allUsers, allPosts, allItems, settings, { commentId: commentId, content: content });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

exports.deleteCommentTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, commentId, idempotencyKey } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, UPDATE_DELETE_COMMENT_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const settings = parseSettings((valueRanges[3] && valueRanges[3].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'deleteComment', async function () {
      return deleteCommentAction_(viewer, allUsers, allPosts, allItems, settings, { commentId: commentId });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// updateComment/deleteComment 전용 쓰기 클라이언트. appendCommentRow_/markThreadSeenAction_과
// 동일한 최소 권한 원칙 — 이 함수 안에서만 쓰기 스코프(spreadsheets, 읽기+쓰기)의 GoogleAuth를
// 새로 만든다.
async function getCommentWriteClient_() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth.getClient();
}

// 댓글 시트(POLL_COMMENT_RANGE, 헤더 제외 A2:I)를 지금 이 순간 값으로 다시 읽는다 — Code.gs
// handleUpdateComment_/handleDeleteComment_가 매번 sheet.getDataRange()로 직접 다시 읽는 것과
// 동일한 "fresh read"를 재현하기 위함(요청 맨 앞의 batchGet 스냅샷을 쓰지 않음). UNFORMATTED_VALUE로
// 받아서 날짜(createdAt) 열의 시트 시리얼 숫자를 그대로 보존한다 — FORMATTED_VALUE로 받으면
// 문자열이 되어, deleteComment가 그대로 다시 써넣을 때(재기록) 날짜 셀이 텍스트 셀로 망가진다.
async function getFreshCommentRows_(client) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${POLL_COMMENT_RANGE}?valueRenderOption=UNFORMATTED_VALUE`;
  const resp = await client.request({ url });
  return (resp.data && resp.data.values) || [];
}

// updateComment/deleteComment 둘 다 마지막에 필요한 "갱신된 댓글 목록 + 최신 buildFeedEntry_"
// 응답을 만든다. postCommentAction_이 이미 검증한 lib/feedEngine.js/lib/feedResponses.js
// 조합을 그대로 재사용 — Code.gs의 buildCommentUpdateResponse_(2402~2441행)에 대응(반환 모양도
// {comments, updatedPost}로 동일하고 commentId는 넣지 않는다 — postComment 응답과 다른 점).
function buildCommentUpdateResponse_(viewer, allUsers, allPosts, allItems, settings, updatedAllComments, postId) {
  const post = allPosts.find(function (p) { return String(p.id).trim() === String(postId).trim(); });
  const leadScope = settings['팀장_열람범위'] || null;
  const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
  const visibleComments = feedEngine.visibleCommentsForPost(updatedAllComments, postId, viewer.role, teamsLib.viewTeams(viewer), leadScope, teamByEmail);
  const commentsResp = feedResponses.buildGetCommentsResponse(visibleComments);

  const commentsByPost = feedEngine.groupCommentsByPost(updatedAllComments);
  const entry = post ? feedEngine.buildFeedEntry(viewer, post, allItems, commentsByPost, leadScope, teamByEmail) : null;
  const updatedPost = entry ? feedResponses.shapeEntryAsPost(entry) : null;

  return { comments: commentsResp.comments, updatedPost: updatedPost };
}

// Code.gs handleUpdateComment_(2446~2467행) 포팅. 본인이 작성한 댓글만 수정 가능, 내용(H열)만
// 바꾸고 작성자/시각 등은 그대로 둔다. withIdempotency()가 이 함수 전체를 감싸므로(위
// exports.updateCommentTest 주석 참고), 여기서 반환하는 에러 응답도 그대로 idempotency
// 캐시에 남는다 — Code.gs와 동일한 동작.
async function updateCommentAction_(viewer, allUsers, allPosts, allItems, settings, body) {
  const commentId = body.commentId;
  const content = String(body.content || '').trim();
  if (!commentId || !content) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const client = await getCommentWriteClient_();
  const rows = await getFreshCommentRows_(client); // 헤더 제외, A2:I부터(index 0 == 시트 2행)

  let targetIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(commentId)) { targetIndex = i; break; }
  }
  if (targetIndex === -1) {
    return { ok: false, error: 'COMMENT_NOT_FOUND' };
  }
  if (String(rows[targetIndex][3]).trim().toLowerCase() !== String(viewer.email).trim().toLowerCase()) {
    return { ok: false, error: 'FORBIDDEN_NOT_AUTHOR' };
  }

  const postId = rows[targetIndex][1];
  const sheetRow = targetIndex + 2; // A2:I 기준이라 실제 시트 행 = index + 2
  const updateRange = encodeURIComponent(SHEET_COMMENT_NAME + '!H' + sheetRow);
  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${updateRange}?valueInputOption=RAW`;
  await client.request({ url: updateUrl, method: 'PUT', data: { values: [[content]] } });

  // 방금 성공한 쓰기를 메모리상의 rows에도 그대로 반영해, 재조회 없이 최신 상태로
  // buildCommentUpdateResponse_에 넘긴다 — Code.gs가 invalidateSheetCache_ 후 getAllComments_()로
  // 다시 읽는 것과 최종적으로 같은 값이 된다(같은 요청 안에서 다른 동시 쓰기가 없다고 가정).
  rows[targetIndex][7] = content;

  const updatedAllComments = rowsToComments(rows);
  return Object.assign({ ok: true }, buildCommentUpdateResponse_(viewer, allUsers, allPosts, allItems, settings, updatedAllComments, postId));
}

// Code.gs handleDeleteComment_(2476~2510행) 포팅. 본인이 작성한 댓글만 삭제 가능. 원본과
// 동일하게 대상 행을 뺀 나머지를 위로 당겨 다시 쓰고(kept), 밀려서 남는 마지막 1행(항상
// 정확히 1행 — 한 번에 댓글 1개만 지운다)을 비운다(Code.gs의 setValues + clearContent 2단계에
// 대응 — 여기서는 values PUT + values:clear).
async function deleteCommentAction_(viewer, allUsers, allPosts, allItems, settings, body) {
  const commentId = body.commentId;
  if (!commentId) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const client = await getCommentWriteClient_();
  const rows = await getFreshCommentRows_(client); // 헤더 제외, A2:I부터(index 0 == 시트 2행)
  if (rows.length === 0) {
    return { ok: false, error: 'COMMENT_NOT_FOUND' };
  }

  let targetIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(commentId)) { targetIndex = i; break; }
  }
  if (targetIndex === -1) {
    return { ok: false, error: 'COMMENT_NOT_FOUND' };
  }
  if (String(rows[targetIndex][3]).trim().toLowerCase() !== String(viewer.email).trim().toLowerCase()) {
    return { ok: false, error: 'FORBIDDEN_NOT_AUTHOR' };
  }

  const postId = rows[targetIndex][1];
  const kept = rows.filter(function (_, idx) { return idx !== targetIndex; });

  if (kept.length > 0) {
    const writeRange = encodeURIComponent(SHEET_COMMENT_NAME + '!A2:I' + (kept.length + 1));
    const writeUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${writeRange}?valueInputOption=RAW`;
    await client.request({ url: writeUrl, method: 'PUT', data: { values: kept } });
  }
  const staleRow = rows.length + 1; // A2:I 기준이라 삭제 전 마지막 데이터 행 = rows.length + 1
  const clearRange = encodeURIComponent(SHEET_COMMENT_NAME + '!A' + staleRow + ':I' + staleRow);
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${clearRange}:clear`;
  await client.request({ url: clearUrl, method: 'POST', data: {} });

  const updatedAllComments = rowsToComments(kept);
  return Object.assign({ ok: true }, buildCommentUpdateResponse_(viewer, allUsers, allPosts, allItems, settings, updatedAllComments, postId));
}

// ---------------------------------------------------------------------------
// POST /upsertItemTest, POST /upsertCustomerTest (품목/고객사 등록·수정 이전 1단계 —
// 코드 구현만, 아직 미배포/미연결)
// 승인 경로: 2026-08-27 채팅에서 분석/설계 계획 승인(UPSERTITEM_UPSERTCUSTOMER_CLOUDRUN_DESIGN.md)
// -> 이번 코드 구현 승인. 다음 단계(별도 승인 필요): parity 테스트 -> GitHub 커밋 -> Cloud Run
// 배포 -> feed.html 연결.
//
// [재사용] 세션 인증(lib/auth.js), 초기 조회(lib/sheetsClient.js), idempotency
// (lib/writeIdempotency.js)는 postCommentTest/markThreadSeenTest와 동일한 기존 모듈을 그대로
// 재사용한다. 동시성 제어만 새로 만든 lib/writeLock.js(로그인의 acquireLoginLock_ 패턴을
// 일반화)를 쓴다 — 설계 문서 2-3 참고.
//
// [USER_NOT_FOUND, Code.gs authenticateRequest_ 대응] 세션 인증 자체와는 별개로, 세션의
// 이메일이 실제 사용자팀마스터에 있는지 여기서 확인한다(postCommentTest와 동일 — 이
// 확인은 withIdempotency로 감싸지 않는다. Code.gs도 이 확인은 디스패처의 switch 진입 전에
// 하고, withIdempotency_는 handleUpsertItem_/handleUpsertCustomer_ 호출만 감싼다). 다른
// *Test 함수들과 마찬가지로 viewer.status(활성 여부)는 확인하지 않는다 — 기존 getItemsTest/
// getCustomersTest/getUsersTest/postCommentTest 등도 동일하게 이 확인이 없는 채로 이미
// 배포돼 있어(Code.gs authenticateRequest_와의 알려진 차이), 이번에 새로 생기는 차이가
// 아니라 기존 관례를 그대로 따른 것이다.
//
// [권한] 두 함수 모두 쓰기 스코프(spreadsheets, 읽기+쓰기)를 쓴다 — postCommentTest/
// markThreadSeenTest와 동일한 최소 권한 원칙에 따라, 이 두 함수 전용 헬퍼
// (getItemCustomerWriteClient_) 안에서만 새로 만든다. 초기 조회(getSheetsClient, allUsers/
// allCustomers)는 여전히 기존 읽기 전용 공유 클라이언트를 그대로 쓴다.
//
// [동시성, 설계 문서 2-3] Apps Script는 스크립트 전체가 공유하는 락 하나를 쓰지만, 여기서는
// 실제로 정합성이 걸리는 범위(품목마스터/고객사마스터에 동시에 쓸 수 있는 upsertItem/
// upsertCustomer)로 좁혀 두 함수가 락 이름 하나를 공유한다(2026-08-27 승인).
const UPSERT_LOCK_NAME = 'upsertItemAndCustomer';
const UPSERT_LOCK_WAIT_MS = 10000;  // Apps Script LockService.getScriptLock().tryLock(10000)과 동일
const UPSERT_LOCK_STALE_MS = 15000; // login(10초)보다 여유 있게 — 품목/고객사 쓰기가 조금 더 걸릴 수 있음
const UPSERT_LOCK_POLL_MS = 200;    // login(acquireLoginLock_)과 동일

// markThreadSeenAction_/appendCommentRow_과 동일한 최소 권한 원칙: 이 함수 안에서만 쓰기
// 스코프(spreadsheets, 읽기+쓰기)의 GoogleAuth를 새로 만든다. upsertItemAction_/
// upsertCustomerAction_ 둘 다 이 헬퍼를 공유한다(같은 두 시트에만 쓰기 때문).
async function getItemCustomerWriteClient_() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth.getClient();
}

// 고객사마스터(CUSTOMER_DATA_RANGE, 헤더 제외 A2:C)를 지금 이 순간 값으로 다시 읽는다 —
// updateCommentAction_/deleteCommentAction_의 getFreshCommentRows_와 동일한 "fresh read"
// 원칙(요청 맨 앞의 batchGet 스냅샷을 쓰지 않고, 락을 잡은 뒤 다시 읽어서 경합을 줄인다).
// 고객사마스터에는 날짜형 컬럼이 없어 valueRenderOption을 따로 지정하지 않는다.
async function getFreshCustomerRows_(client) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${CUSTOMER_DATA_RANGE}`;
  const resp = await client.request({ url });
  return (resp.data && resp.data.values) || [];
}

// 품목마스터(POLL_ITEM_RANGE, 헤더 제외 A2:I — 2026-09-28 확장)를 지금 이 순간 값으로 다시 읽는다. H열(등록일)이
// 실제 날짜형 셀이라 UNFORMATTED_VALUE로 받는다(getItemsTest와 동일한 이유) — 이번 두 함수는
// H열 값 자체를 읽어서 쓰지는 않지만(row index 조회용), 다른 함수들과 같은 방식을 유지한다.
async function getFreshItemRows_(client) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${POLL_ITEM_RANGE}?valueRenderOption=UNFORMATTED_VALUE`;
  const resp = await client.request({ url });
  return (resp.data && resp.data.values) || [];
}

// Code.gs findCustomerByName_/findCustomerByCode_(3267~3286행) 대응. rows는 fresh read로
// 받은 원본 행 배열(A2:C 기준, index 0 == 시트 2행)이다.
function findCustomerRowByName_(rows, name) {
  return rows.find(function (row) { return String(row[1] || '').trim() === String(name).trim(); }) || null;
}
function findCustomerRowByCode_(rows, code) {
  return rows.find(function (row) { return String(row[0] || '').trim() === String(code).trim(); }) || null;
}

// Code.gs getItemById_(2229~2247행)이 하는 "자재코드로 품목 찾기"와, itemId 수정 대상 찾기
// 둘 다에 쓰는 공용 조회(품목마스터 A열은 자재코드=itemId이므로 로직이 동일하다). rows는
// fresh read로 받은 원본 행 배열(A2:I 기준 — 2026-09-28 확장, index 0 == 시트 2행). 못 찾으면 -1.
function findItemRowIndexById_(rows, itemId) {
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(itemId).trim()) return i;
  }
  return -1;
}

async function appendCustomerRow_(client, row) {
  const appendRange = encodeURIComponent(SHEET_CUSTOMER_NAME + '!A:C');
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  await client.request({ url: appendUrl, method: 'POST', data: { values: [row] } });
}

async function appendItemRow_(client, row) {
  const appendRange = encodeURIComponent(SHEET_ITEM_NAME + '!A:H');
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  await client.request({ url: appendUrl, method: 'POST', data: { values: [row] } });
}

// Code.gs handleUpsertItem_의 수정 경로(3200행, sheet.getRange(i+2,2,1,6).setValues(...))
// 대응. B~G(6개 컬럼: customer/itemName/manager/team/materials/status)만 갱신 — A열(itemId)/
// H열(등록일)은 건드리지 않는다. sheetRow는 실제 시트 행 번호(품목마스터 기준, 1-indexed).
async function updateItemRow_(client, sheetRow, values6) {
  const updateRange = encodeURIComponent(SHEET_ITEM_NAME + '!B' + sheetRow + ':G' + sheetRow);
  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${updateRange}?valueInputOption=RAW`;
  await client.request({ url: updateUrl, method: 'PUT', data: { values: [values6] } });
}

// [2026-09-28] Code.gs normalizeMaterialsForCompare_(2969행) 그대로 포팅. lib/에는 같은 역할의
// 함수가 없음을 확인(grep)했고, 호출부가 upsertItemAction_ 하나뿐이라 lib/로 빼지 않고 이
// 파일의 upsertItem 헬퍼들 옆에 둔다. trim + 콤마 분리 + 빈 값 제거 + 정렬 후 비교해서
// 공백/순서 차이로 "태그가 바뀌었다"고 오탐하지 않게 한다.
function normalizeMaterialsForCompare_(s) {
  return String(s || '')
    .split(',')
    .map(function (t) { return t.trim(); })
    .filter(function (t) { return t; })
    .sort()
    .join(',');
}

// [2026-09-28] Code.gs handleUpsertItem_ 수정 경로의 I열(원자재수정일) stamping 대응
// (sheet.getRange(i+1, 9).setValue(new Date())). H열 등록일과 동일하게 시트 시리얼 숫자를
// RAW로 쓴다(msToSheetSerialForItem_). I열 한 칸만 쓴다 — A~H는 건드리지 않는다.
// [표시 형식 주의] RAW 숫자는 셀 서식을 바꾸지 않는다. I열이 날짜 서식이 아닌 셀이면 숫자로
// 보이고, Apps Script 폴백 경로(getValues)에서도 Date가 아니라 Number로 읽힌다 — 배포 전
// I열 전체에 날짜·시간 서식(yyyy-mm-dd hh:mm:ss)을 한 번 지정해 둘 것(배포 안내 참고).
async function updateItemMaterialsUpdatedAt_(client, sheetRow, serial) {
  const updateRange = encodeURIComponent(SHEET_ITEM_NAME + '!I' + sheetRow);
  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${updateRange}?valueInputOption=RAW`;
  await client.request({ url: updateUrl, method: 'PUT', data: { values: [[serial]] } });
}

// Code.gs handleUpsertItem_(3213~3217행)이 appendRow에 new Date()를 쓰고 이후
// setNumberFormat('yyyy-mm-dd')로 표시 형식을 지정하는 것에 대응. Sheets API에는 Apps
// Script의 Date 객체 개념이 없어서, postCommentAction_(963~966행)과 동일한 방식으로 시트
// 시리얼 숫자를 직접 계산해서 raw 값으로 쓴다 — 그래야 등록일(H열)이 문자(텍스트)가 아니라
// 기존 행들과 동일한 숫자(날짜)형 셀이 된다. postCommentAction_ 전용 상수/함수
// (POSTCOMMENT_SPREADSHEET_UTC_OFFSET_MS/msToSheetSerial_)는 "다른 함수에는 쓰지 않는다"는
// 주석이 명시돼 있어 재사용하지 않고, 이 함수 전용으로 별도 복사해 둔다(lib/feedEngine.js의
// sheetSerialToMs의 정확한 역함수 — 그 오프셋 상수가 바뀌면 이 값도 함께 바꿔야 한다).
// [확인 필요, 설계 문서 2-7-3] 등록일 컬럼이 실제로 날짜로 인식되는지는 postComment의
// 댓글 작성일(I열)과 동일한 방식이라 동작할 것으로 예상하지만, 컬럼별 사전 서식이 다를 수
// 있어 실제 구현 단계(smoke test)에서 재홍님이 직접 시트를 열어 육안 확인이 필요하다.
const UPSERTITEM_SPREADSHEET_UTC_OFFSET_MS = 9 * 60 * 60 * 1000; // Asia/Seoul, DST 없음
function msToSheetSerialForItem_(ms) {
  return (ms + UPSERTITEM_SPREADSHEET_UTC_OFFSET_MS) / 86400000 + 25569;
}

// Code.gs 롤백(3227~3241행)의 "방금 만든 고객사 행 삭제" 대응. Sheets API에는 Apps Script의
// deleteRow처럼 한 행을 바로 지우는 values API가 없어서, deleteCommentAction_(1739~1754행)이
// 쓰는 것과 동일한 "대상 행을 뺀 나머지를 위로 당겨 다시 쓰고 마지막 1행을 비우는" 방식을
// 그대로 재사용한다(batchUpdate의 deleteDimension 같은, 기존 함수 어디에도 없는 새 API
// 표면을 쓰지 않기 위함 — 설계 문서 2-7-1에서 리스크로 표시했던 부분을, 이미 검증된 기존
// 패턴을 재사용하는 방식으로 해소했다). 이 함수는 항상 upsertItemAction_이 락을 쥐고 있는
// 동안에만 호출되므로(락 해제 전), 다른 upsertItem/upsertCustomer 요청이 같은 시트를 그
// 사이에 건드릴 수 없다 — "나머지 전체를 다시 쓰는" 방식이 안전한 이유다.
async function rollbackCustomerRow_(client, code) {
  const rows = await getFreshCustomerRows_(client); // 헤더 제외, A2:C부터(index 0 == 시트 2행)
  const targetIndex = rows.findIndex(function (row) { return String(row[0]).trim() === String(code).trim(); });
  if (targetIndex === -1) return; // 이미 없으면(예: 예기치 못한 중복 롤백 시도) 조용히 무시

  const kept = rows.filter(function (_, idx) { return idx !== targetIndex; });
  if (kept.length > 0) {
    const writeRange = encodeURIComponent(SHEET_CUSTOMER_NAME + '!A2:C' + (kept.length + 1));
    const writeUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${writeRange}?valueInputOption=RAW`;
    await client.request({ url: writeUrl, method: 'PUT', data: { values: kept } });
  }
  const staleRow = rows.length + 1; // A2:C 기준이라 삭제 전 마지막 데이터 행 = rows.length + 1
  const clearRange = encodeURIComponent(SHEET_CUSTOMER_NAME + '!A' + staleRow + ':C' + staleRow);
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${clearRange}:clear`;
  await client.request({ url: clearUrl, method: 'POST', data: {} });
}

// Code.gs handleUpsertItem_(3123~3247행) 포팅. withIdempotency()가 이 함수 전체를 감싸므로
// (아래 exports.upsertItemTest 참고), 여기서 반환하는 에러 응답(FORBIDDEN 포함)도 그대로
// idempotency 캐시에 남는다 — Code.gs가 handleUpsertItem_ 전체(역할 검증 포함)를
// withIdempotency_로 감싸는 것과 동일한 동작.
//
// allUsers/allCustomers는 요청 맨 앞 batchGet 스냅샷(exports.upsertItemTest에서 넘겨줌) —
// MANAGER_NOT_FOUND/MANAGER_NOT_IN_YOUR_TEAM/CUSTOMER_NOT_FOUND/MISSING_MATERIAL_CODE
// 같은 락 밖 사전 검증에만 쓰고(Code.gs도 이 단계는 락 밖에서 처리), 락을 잡은 뒤 실제
// 쓰기 직전에는 항상 getFreshCustomerRows_/getFreshItemRows_로 다시 읽어 재검증한다
// (Code.gs가 락 안에서 findCustomerByName_/findCustomerByCode_/getItemById_를 다시 호출하는
// 것과 동일한 "락 안 재확인" 원칙).
async function upsertItemAction_(viewer, allUsers, allCustomers, body) {
  if (viewer.role !== '팀장') {
    return { ok: false, error: 'FORBIDDEN' };
  }

  const itemId = body.itemId || ''; // Code.gs와 동일하게 여기서는 trim하지 않음(비교 시점에만 trim)
  const customer = body.customer;
  const itemName = body.itemName;
  const manager = body.manager;
  const materials = Array.isArray(body.materials) ? body.materials.join(', ') : (body.materials || '');
  const status = body.status || '활성';
  const materialCode = String(body.materialCode || '').trim();
  const newCustomerCode = String(body.newCustomerCode || '').trim();

  if (!customer || !itemName || !manager) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const managerUser = allUsers.find(function (u) { return String(u.name || '').trim() === String(manager).trim(); });
  if (!managerUser) {
    return { ok: false, error: 'MANAGER_NOT_FOUND' };
  }
  if ((viewer.teams || [String(viewer.team).trim()]).indexOf(String(managerUser.team).trim()) < 0) { // 겸임 팀장 = 맡은 팀 담당 모두
    return { ok: false, error: 'MANAGER_NOT_IN_YOUR_TEAM' };
  }
  const team = managerUser.team;

  const customerExists = allCustomers.some(function (c) { return String(c.name || '').trim() === String(customer).trim(); });
  if (!customerExists && !newCustomerCode) {
    return { ok: false, error: 'CUSTOMER_NOT_FOUND' };
  }
  if (!itemId && !materialCode) {
    return { ok: false, error: 'MISSING_MATERIAL_CODE' };
  }

  const holderId = crypto.randomUUID();
  const gotLock = await acquireLock(firestore, UPSERT_LOCK_NAME, holderId, {
    waitMs: UPSERT_LOCK_WAIT_MS, staleMs: UPSERT_LOCK_STALE_MS, pollMs: UPSERT_LOCK_POLL_MS
  });
  if (!gotLock) {
    return { ok: false, error: 'LOCK_TIMEOUT' };
  }

  // 2026-08-27: 신규 고객사 등록 + 품목 등록/수정을 하나의 락 구간에서 원자적으로 처리
  // (Code.gs 3169~3176행 주석과 동일한 이유 — 두 요청으로 나누면 앞 요청만 성공하고 뒤
  // 요청이 실패했을 때 고객사만 영구히 남는 불일치가 생길 수 있다). "이번 호출로 새로 만든
  // 고객사"를 createdCustomerCode에 기록해서, 이후 어떤 이유로든 최종 result가 실패이면
  // 그 고객사 행만 정확히 되돌린다(원래부터 있던 고객사는 롤백 대상이 아니다).
  let createdCustomerCode = null;
  let result;
  // client는 아래 두 번째 try 블록 안에서 할당하지만, 예외 발생 시(catch 이후) 실행되는
  // 롤백 검사에서도 같은 client가 필요하므로 이 바깥 스코프에서 선언한다(2026-08-27 수정).
  let client;
  try {
    try {
      client = await getItemCustomerWriteClient_();

      if (!customerExists) {
        const freshCustomerRows = await getFreshCustomerRows_(client);
        if (findCustomerRowByName_(freshCustomerRows, customer)) {
          result = { ok: false, error: 'CUSTOMER_ALREADY_EXISTS' };
        } else if (findCustomerRowByCode_(freshCustomerRows, newCustomerCode)) {
          result = { ok: false, error: 'CUSTOMER_CODE_ALREADY_EXISTS' };
        } else {
          await appendCustomerRow_(client, [newCustomerCode, customer, manager]);
          createdCustomerCode = newCustomerCode;
        }
      }

      if (!result) {
        const freshItemRows = await getFreshItemRows_(client);
        if (itemId) {
          const rowIndex = findItemRowIndexById_(freshItemRows, itemId);
          if (rowIndex === -1) {
            result = { ok: false, error: 'ITEM_NOT_FOUND' };
          } else {
            // [2026-09-28] 쓰기 전에 fresh read 값(F열)과 비교해서 태그가 실제로 바뀐 경우에만
            // I열을 찍는다(Code.gs handleUpsertItem_와 동일 — B~G 갱신 후 I열 갱신 순서).
            const oldMaterials = freshItemRows[rowIndex][5];
            const materialsChanged = normalizeMaterialsForCompare_(oldMaterials) !== normalizeMaterialsForCompare_(materials);
            await updateItemRow_(client, rowIndex + 2, [customer, itemName, manager, team, materials, status]);
            if (materialsChanged) {
              await updateItemMaterialsUpdatedAt_(client, rowIndex + 2, msToSheetSerialForItem_(Date.now()));
            }
            result = { ok: true, itemId: itemId, mode: 'updated' };
          }
        } else if (findItemRowIndexById_(freshItemRows, materialCode) !== -1) {
          result = { ok: false, error: 'MATERIAL_CODE_ALREADY_EXISTS' };
        } else {
          const registeredAtSerial = msToSheetSerialForItem_(Date.now());
          await appendItemRow_(client, [materialCode, customer, itemName, manager, team, materials, status, registeredAtSerial]);
          result = { ok: true, itemId: materialCode, mode: 'created' };
        }
      }
    } catch (err) {
      // 등록/수정 로직 중 예기치 못한 예외가 나도 여기서 삼키고, 아래 롤백 로직(이 catch
      // 블록 바깥, try 블록과 같은 레벨)으로 흘러가게 한다 — Code.gs 3222~3241행과 동일한
      // 제어 흐름. (2026-08-27 수정: 이전에는 롤백 검사가 이 catch보다 앞, 즉 위 try 블록
      // 안에 있어서 예외가 나면 롤백 검사 자체가 실행되지 않는 버그가 있었다 — parity 테스트
      // 시나리오 4b로 발견. 아래로 옮겨 Code.gs와 동일하게 예외 발생 시에도 항상 롤백을
      // 시도하도록 수정했다.)
      result = { ok: false, error: 'SERVER_ERROR', detail: String(err) };
    }

    // Code.gs 3227~3241행과 동일한 위치: 위 try/catch *바깥*에 있다 — catch에서
    // SERVER_ERROR로 바뀐 경우도 포함해서, result가 실패이고 createdCustomerCode가 있으면
    // 항상 롤백을 시도한다.
    if (result && !result.ok && createdCustomerCode) {
      try {
        await rollbackCustomerRow_(client, createdCustomerCode);
      } catch (rollbackErr) {
        // 롤백 자체가 실패해도 원래 오류(result)는 그대로 반환한다(Code.gs 3238~3240행과 동일).
        console.error('upsertItemAction_ 고객사 롤백 실패(무시, 원래 오류를 그대로 반환): ' + rollbackErr);
      }
    }
    return result;
  } finally {
    await releaseLock(firestore, UPSERT_LOCK_NAME, holderId);
  }
}

exports.upsertItemTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, itemId, customer, itemName, manager, materials, status, materialCode, newCustomerCode } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE, CUSTOMER_DATA_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const rawCustomerRows = (valueRanges[1] && valueRanges[1].values) || [];
    const allCustomers = rowsToCustomers(rawCustomerRows.filter(function (row) { return !!row[1]; }));

    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'upsertItem', async function () {
      return upsertItemAction_(viewer, allUsers, allCustomers, {
        itemId: itemId, customer: customer, itemName: itemName, manager: manager,
        materials: materials, status: status, materialCode: materialCode, newCustomerCode: newCustomerCode
      });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// Code.gs handleUpsertCustomer_(3502~3537행) 포팅. withIdempotency()가 이 함수 전체를
// 감싸므로(아래 exports.upsertCustomerTest 참고), FORBIDDEN을 포함한 모든 에러 응답이 그대로
// idempotency 캐시에 남는다 — Code.gs와 동일한 동작. upsertItemAction_과 같은 락
// (UPSERT_LOCK_NAME)을 공유한다(설계 문서 2-3).
//
// [참고, 분석 단계에서 확인됨] 현재 feed.html은 이 액션을 단독으로 호출하지 않는다(2026-08-19
// 리팩터링으로 upsertItem의 newCustomerCode 경로에 흡수됨). API 자체는 Code.gs 디스패처에
// 여전히 살아있으므로 이번 이전에도 그대로 포팅한다.
async function upsertCustomerAction_(viewer, body) {
  if (viewer.role !== '팀장') {
    return { ok: false, error: 'FORBIDDEN' };
  }
  const name = String(body.name || '').trim();
  const code = String(body.code || '').trim();
  const manager = String(body.manager || '').trim();
  if (!name || !code) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const holderId = crypto.randomUUID();
  const gotLock = await acquireLock(firestore, UPSERT_LOCK_NAME, holderId, {
    waitMs: UPSERT_LOCK_WAIT_MS, staleMs: UPSERT_LOCK_STALE_MS, pollMs: UPSERT_LOCK_POLL_MS
  });
  if (!gotLock) {
    return { ok: false, error: 'LOCK_TIMEOUT' };
  }

  try {
    const client = await getItemCustomerWriteClient_();
    // 2026-08-27: 중복확인 + 등록 전체를 락 구간 안에서 처리(Code.gs 3518~3521행 주석과 동일한
    // 이유 — 락 밖에서 중복확인을 하면 동시 요청 두 개가 모두 통과해 같은 이름/코드로 두 번
    // 등록될 수 있는 race condition이 생긴다).
    const freshCustomerRows = await getFreshCustomerRows_(client);
    if (findCustomerRowByName_(freshCustomerRows, name)) {
      return { ok: false, error: 'CUSTOMER_ALREADY_EXISTS' };
    }
    if (findCustomerRowByCode_(freshCustomerRows, code)) {
      return { ok: false, error: 'CUSTOMER_CODE_ALREADY_EXISTS' };
    }
    await appendCustomerRow_(client, [code, name, manager]);
    return { ok: true, code: code, name: name, manager: manager };
  } finally {
    await releaseLock(firestore, UPSERT_LOCK_NAME, holderId);
  }
}

exports.upsertCustomerTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, name, code, manager } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'upsertCustomer', async function () {
      return upsertCustomerAction_(viewer, { name: name, code: code, manager: manager });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /updateUserTest, POST /changePasswordTest, POST /updateSettingsTest
// (사용자 관리 페이지 쓰기 3종 이전 — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: 2026-08-28 채팅에서 분석/설계 계획 승인 -> 이번 코드 구현 승인. 다음 단계
// (별도 승인 필요): parity 테스트 -> GitHub 커밋 -> Cloud Run 배포 -> feed.html 연결
// (upsertItem과 동일한 3단 폴백 쓰기 정책 — 명확한 실패는 그대로, 애매한 실패만 같은
// idempotencyKey로 1회 재시도, 그래도 애매하면 Apps Script로 조용히 넘기지 않음).
//
// [재사용] 세션 인증(lib/auth.js), 사용자 조회(lib/sheetsClient.js의 rowsToUsers + 기존
// POLL_USER_RANGE), 설정 조회(기존 SETTINGS_RANGE/SHEET_SETTING_NAME), 비밀번호 해싱(1145행
// hashPassword_() — loginTest가 이미 검증한 것을 그대로 재사용, 신규 구현 없음),
// idempotency(lib/writeIdempotency.js) — 전부 기존 함수/상수 그대로이며 이번에 수정한 곳
// 없다.
//
// [락, 2026-08-28 분석/설계에서 확정] Code.gs의 handleUpdateUser_(3367~3396행)/
// handleChangePassword_(3586~3618행)/handleUpdateSettings_(3311~3341행) 세 함수 모두
// LockService.getScriptLock()을 쓰지 않는다(코드로 직접 확인됨) — "기존 동작을 바꾸지
// 않는다"는 원칙에 따라 이 세 함수의 Cloud Run 포트에도 새 락을 추가하지 않는다
// (upsertItem/upsertCustomer가 공유하는 UPSERT_LOCK_NAME과는 무관 — 공유하지 않는다).
// changePasswordTest만 currentPassword 검증을 위해 요청마다 사용자팀마스터를 다시
// 읽는데(getFreshUserRows_), 이는 Code.gs의 findUser_(user.email)가 매 요청마다 새로
// 조회하는 것을 그대로 포팅한 것이지 락이 아니다.

// Code.gs 3375~3377행과 값이 완전히 같다.
const VALID_ROLES_ = ['일반', '담당', '팀장', '임원'];
const VALID_TEAMS_ = ['동부', '서부', '중부', '영업지원', '소싱', '본사'];
const VALID_STATUS_ = ['활성', '비활성'];

// updateUserTest/changePasswordTest가 공유한다(둘 다 사용자팀마스터 시트에만 쓴다) —
// getItemCustomerWriteClient_()와 동일한 최소 권한 원칙: 이 두 함수 전용 쓰기 스코프를
// 이 헬퍼 안에서만 새로 만든다.
async function getUserWriteClient_() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth.getClient();
}

// 사용자팀마스터 한 칸 쓰기 공통 헬퍼. rowNum은 실제 시트 행 번호(1-indexed, 헤더=1행),
// colLetter는 'B'~'I' 같은 열 문자. updateLoginFailCountCell_(1154~1161행)과 같은
// values:update PUT 패턴이며, 새 API 표면을 만들지 않는다.
async function updateUserCell_(client, rowNum, colLetter, value) {
  const cellRange = encodeURIComponent(SHEET_USER_NAME + '!' + colLetter + rowNum);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${cellRange}?valueInputOption=RAW`;
  await client.request({ url: url, method: 'PUT', data: { values: [[value]] } });
}

// Code.gs handleUpdateUser_(3367~3396행) 포팅. withIdempotency()가 이 함수 전체를 감싸므로
// (아래 exports.updateUserTest 참고), FORBIDDEN을 포함한 모든 에러 응답이 그대로
// idempotency 캐시에 남는다 — Code.gs와 동일한 동작.
//
// [parity 주의] Code.gs는 body.row가 실제로 존재하는 사용자 행인지 미리 확인하지 않고
// 바로 setValue한다(존재 범위를 벗어난 큰 row 번호를 막는 코드가 없음) — 이 함수도 동일하게
// rowNum이 2 이상이기만 하면(INVALID_ROW 아니면) 존재 여부를 확인하지 않고 그대로 쓴다.
// 이 동작을 이번에 새로 고치지 않는다(parity 테스트에서 별도로 확인만 한다).
async function updateUserAction_(viewer, body) {
  if (String(viewer.email).trim().toLowerCase() !== ADMIN_EMAIL) {
    return { ok: false, error: 'FORBIDDEN' };
  }
  const rowNum = Number(body.row);
  if (!rowNum || rowNum < 2) {
    return { ok: false, error: 'INVALID_ROW' };
  }
  if (body.role !== undefined && VALID_ROLES_.indexOf(body.role) === -1) {
    return { ok: false, error: 'INVALID_ROLE' };
  }
  if (body.team !== undefined && VALID_TEAMS_.indexOf(body.team) === -1) {
    return { ok: false, error: 'INVALID_TEAM' };
  }
  if (body.status !== undefined && VALID_STATUS_.indexOf(body.status) === -1) {
    return { ok: false, error: 'INVALID_STATUS' };
  }
  if (body.stockUpload !== undefined && typeof body.stockUpload !== 'boolean') return { ok: false, error: 'INVALID_STOCK_UPLOAD' }; // 2026-12-05 M열
  if (body.stockUpload !== undefined && !stockPresales.uploadHeaderOk((await batchGetValues(await getSheetsClient(), SPREADSHEET_ID, [USER_UPLOAD_HEAD_RANGE], { unformatted: true }))[0])) {
    return { ok: false, error: 'USER_M_HEADER' }; // M1이 '재고선매출올리기'가 아니면 아무 칸도 쓰지 않음(쓰기 전에 확인)
  }
  // 2026-11-18 팀장 겸임: L열 겸임팀(쉼표로 여러 팀, 빈칸 = 겸임 없음). 팀 이름은 소속팀과 같은 목록에서만
  let extraTeams;
  if (body.extraTeams !== undefined) {
    const list = teamsLib.splitTeams(body.extraTeams);
    if (list.some(function (t) { return VALID_TEAMS_.indexOf(t) === -1; })) return { ok: false, error: 'INVALID_TEAM' };
    extraTeams = list.filter(function (t, i) { return list.indexOf(t) === i && t !== String(body.team === undefined ? '' : body.team); }).join(',');
  }

  const client = await getUserWriteClient_();
  // Code.gs와 동일한 순서(name -> role -> team -> status)로, 전달된 필드만 개별 갱신한다
  // (부분 업데이트 — 나머지 컬럼은 건드리지 않음).
  if (body.name !== undefined && String(body.name).trim() !== '') {
    await updateUserCell_(client, rowNum, 'B', String(body.name).trim());
  }
  if (body.role !== undefined) {
    await updateUserCell_(client, rowNum, 'C', body.role);
  }
  if (body.team !== undefined) {
    await updateUserCell_(client, rowNum, 'D', body.team);
  }
  if (body.status !== undefined) {
    await updateUserCell_(client, rowNum, 'E', body.status);
  }
  if (extraTeams !== undefined) {
    await updateUserCell_(client, rowNum, 'L', extraTeams);
  }
  if (body.stockUpload !== undefined) { // 2026-12-05 재고·선매출 [재고/선매출 올리기] 권한 = M열 '재고선매출올리기'(시트 먼저 — 체크칸처럼 TRUE/FALSE 값)
    await updateUserCell_(client, rowNum, 'M', body.stockUpload === true);
  }
  return { ok: true };
}

exports.updateUserTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, row, name, role, team, status, extraTeams, stockUpload } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'updateUser', async function () {
      return updateUserAction_(viewer, { row: row, name: name, role: role, team: team, status: status, extraTeams: extraTeams, stockUpload: stockUpload });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// 사용자팀마스터(POLL_USER_RANGE, 헤더 제외 A2:I)를 지금 이 순간 값으로 다시 읽는다.
// changePasswordAction_ 전용 — Code.gs handleChangePassword_가 findUser_(user.email)로
// 매 요청마다 시트를 다시 조회하는 것과 동일한 원칙(updateComment/deleteComment/upsertItem의
// "fresh read"와 같은 이유: 요청 맨 앞에서 이미 읽어둔 스냅샷을 쓰지 않고, 실제 비교/쓰기
// 직전에 다시 읽어 경합을 줄인다). H열(로그인실패횟수)이 unformatted 여부와 무관하고
// I열(비밀번호변경일)은 애초에 텍스트라 valueRenderOption을 따로 지정하지 않는다.
async function getFreshUserRows_(client) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${POLL_USER_RANGE}`;
  const resp = await client.request({ url });
  return (resp.data && resp.data.values) || [];
}

// Code.gs handleChangePassword_(3586~3618행) 포팅. withIdempotency()가 이 함수 전체를
// 감싸므로(아래 exports.changePasswordTest 참고), WRONG_PASSWORD를 포함한 모든 에러 응답이
// 그대로 idempotency 캐시에 남는다 — Code.gs와 동일한 동작. 검증 순서(MISSING_FIELDS ->
// PASSWORD_TOO_SHORT -> fresh 사용자 조회/USER_NOT_FOUND -> 해시 비교/WRONG_PASSWORD)를
// Code.gs와 정확히 같게 유지한다.
//
// [비밀번호 해싱] 새로 만들지 않고 1145행의 기존 hashPassword_()를 그대로 재사용한다
// (loginTest가 이미 실사용/검증 완료).
//
// [I열, 중요] Code.gs 3608행은 new Date().toISOString()으로 "실제 Date 셀이 아니라 텍스트
// (ISO 문자열)"를 쓴다 — upsertItem의 등록일(H열)처럼 시트 시리얼 숫자로 변환하지 않는다.
// 여기서도 동일하게 순수 ISO 문자열 그대로 쓴다(msToSheetSerialForItem_ 같은 변환 없음).
async function changePasswordAction_(email, body) {
  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');
  if (!currentPassword || !newPassword) {
    return { ok: false, error: 'MISSING_FIELDS' };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: 'PASSWORD_TOO_SHORT' };
  }

  const client = await getUserWriteClient_();
  const freshRows = await getFreshUserRows_(client);
  const normalizedEmail = String(email).trim().toLowerCase();
  let rowIndex = -1;
  for (let i = 0; i < freshRows.length; i++) {
    if (String(freshRows[i][0] || '').trim().toLowerCase() === normalizedEmail) {
      rowIndex = i;
      break;
    }
  }
  if (rowIndex === -1) {
    return { ok: false, error: 'USER_NOT_FOUND' };
  }
  const currentHash = freshRows[rowIndex][6] || null; // G열(0-indexed 6) = passwordHash
  if (currentHash !== hashPassword_(currentPassword, email)) {
    return { ok: false, error: 'WRONG_PASSWORD' };
  }

  const sheetRow = rowIndex + 2; // POLL_USER_RANGE가 A2부터 시작 -> index 0 == 시트 2행
  await updateUserCell_(client, sheetRow, 'G', hashPassword_(newPassword, email));
  await updateUserCell_(client, sheetRow, 'I', new Date().toISOString());
  return { ok: true };
}

// [설계] Code.gs handleChangePassword_는 이미 세션에서 확정된 user 객체를 받아 곧바로
// findUser_(user.email)로 fresh 조회하므로, updateUserTest/updateSettingsTest처럼 별도의
// 초기 batchGet+viewer 조회 단계가 필요 없다 — 세션 인증(email)만으로 changePasswordAction_에
// 바로 들어간다(그 안에서 fresh 조회 자체가 "사용자 존재 확인"을 겸한다).
exports.changePasswordTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, currentPassword, newPassword } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const result = await withIdempotency(firestore, idempotencyKey, 'changePassword', async function () {
      return changePasswordAction_(email, { currentPassword: currentPassword, newPassword: newPassword });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// updateSettingsTest 전용 쓰기 스코프 클라이언트 — getUserWriteClient_()와 스코프는 같지만
// (spreadsheets, 읽기+쓰기), 실제로 쓰는 시트(설정)가 다르므로 upsertItem/upsertCustomer가
// getItemCustomerWriteClient_()를 공유하는 것과 같은 원칙으로 별도 헬퍼를 둔다 — "이 함수가
// 실제로 손대는 범위"를 코드만 보고 알 수 있게 하기 위함(최소 권한 원칙의 문서화 목적,
// 스코프 문자열 자체가 시트별로 나뉘어 있지는 않다).
async function getSettingsWriteClient_() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth.getClient();
}

// 설정(SETTINGS_RANGE, 헤더 제외 A2:C)을 지금 이 순간 값으로 다시 읽는다. updateSettingsAction_
// 전용 fresh read — getFreshCustomerRows_/getFreshItemRows_와 동일한 이유(요청 맨 앞
// 스냅샷을 쓰지 않고 쓰기 직전에 다시 읽는다). 설정 시트에는 날짜형 컬럼이 없어
// valueRenderOption을 따로 지정하지 않는다(getSettingsTest와 동일).
async function getFreshSettingsRows_(client) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${SETTINGS_RANGE}`;
  const resp = await client.request({ url });
  return (resp.data && resp.data.values) || [];
}

// Code.gs handleUpdateSettings_(3311~3341행) 포팅. withIdempotency()가 이 함수 전체를
// 감싸므로(아래 exports.updateSettingsTest 참고), FORBIDDEN을 포함한 모든 에러 응답이
// 그대로 idempotency 캐시에 남는다 — Code.gs와 동일한 동작.
//
// [parity 주의] Code.gs의 유효성 검사는 `typeof updates !== 'object'`만 확인한다(배열도
// JS에서는 typeof가 'object'라서 그대로 통과됨) — 이 함수도 배열을 별도로 막지 않고 그대로
// 둔다(배열이 오면 Object.keys가 '0','1'... 같은 인덱스 키를 만들고, 그 키들은 설정 시트에
// 없을 테니 전부 unknownKeys로만 빠진다 — 에러 없이 안전하게 무시됨. Code.gs와 동일한
// 동작이므로 이번에 새로 막지 않는다).
async function updateSettingsAction_(viewer, body) {
  if (String(viewer.email).trim().toLowerCase() !== ADMIN_EMAIL) {
    return { ok: false, error: 'FORBIDDEN' };
  }
  const updates = body.settings;
  if (!updates || typeof updates !== 'object') {
    return { ok: false, error: 'MISSING_FIELDS' };
  }

  const client = await getSettingsWriteClient_();
  const freshRows = await getFreshSettingsRows_(client);
  const updatedKeys = [];
  const unknownKeys = [];

  const keys = Object.keys(updates);
  for (let k = 0; k < keys.length; k++) {
    const key = keys[k];
    let found = false;
    for (let i = 0; i < freshRows.length; i++) {
      if (freshRows[i][0] === key) {
        const cellRange = encodeURIComponent(SHEET_SETTING_NAME + '!B' + (i + 2));
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${cellRange}?valueInputOption=RAW`;
        await client.request({ url: url, method: 'PUT', data: { values: [[updates[key]]] } });
        updatedKeys.push(key);
        found = true;
        break;
      }
    }
    if (!found) unknownKeys.push(key);
  }

  return { ok: true, updatedKeys: updatedKeys, unknownKeys: unknownKeys };
}

exports.updateSettingsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, settings } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(email).trim().toLowerCase();
    });
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const result = await withIdempotency(firestore, idempotencyKey, 'updateSettings', async function () {
      return updateSettingsAction_(viewer, { settings: settings });
    });

    const serverMs = Date.now() - t0;
    res.status(200).json(Object.assign({ serverMs: serverMs, timings: timings }, result));
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /registerPushSubscriptionTest (push 4단계 — 코드 구현만, 아직 미배포/미연결)
// 승인 경로: NOTIFICATION_PUSH_REMINDER_ANALYSIS_AND_PLAN.md(분석) ->
// PUSH_NOTIFICATION_STAGE3_DESIGN.md(Firestore 스키마 승인) ->
// PUSH_NOTIFICATION_STAGE4_DESIGN.md(이 함수 설계 승인) -> 이번 코드 구현 승인. 다음 단계
// (별도 승인 필요): sw.js push 리스너 추가 -> feed.html 토큰 발급/갱신 연결 -> GitHub 커밋 ->
// Firestore pushSubscriptions 컬렉션 확인 -> Cloud Run 배포 -> Apps Script 배선.
//
// 세션 인증은 다른 모든 신규 함수와 동일하게 lib/auth.js의 authenticateSession을 그대로
// 재사용한다(설계 문서 2-2절). Firestore pushSubscriptions/{email}_{deviceId} 문서에 완전한
// upsert(merge)로 저장하므로 같은 요청이 여러 번 와도 결과가 같다 — writeIdempotency/
// writeLock 모듈은 쓰지 않는다(설계 문서 2-3절의 결론). 이 파일의 다른 함수는 전혀 건드리지
// 않았다(순수 추가).
const { FieldValue } = require('@google-cloud/firestore');

exports.registerPushSubscriptionTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, fcmToken, deviceId, clientError } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      pushRegLog_({ ok: false, error: auth.error, deviceId: deviceId, clientError: clientError });
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!fcmToken) {
      const serverMs = Date.now() - t0;
      // 2026-11-30: 앱이 토큰 받기 전에 실패하면 fcmToken 없이 clientError만 보낸다(feed.html syncPushTokenIfNeeded) — 이유를 로그로 남김
      pushRegLog_({ ok: false, email: email, error: clientError ? 'CLIENT_ERROR' : 'MISSING_FCM_TOKEN', deviceId: deviceId, clientError: clientError });
      res.status(400).json({ ok: false, serverMs, timings, error: 'MISSING_FCM_TOKEN' });
      return;
    }
    if (!deviceId) {
      const serverMs = Date.now() - t0;
      pushRegLog_({ ok: false, email: email, error: 'MISSING_DEVICE_ID' });
      res.status(400).json({ ok: false, serverMs, timings, error: 'MISSING_DEVICE_ID' });
      return;
    }

    const u0 = Date.now();
    await registerPushSubscriptionAction_(email, fcmToken, deviceId);
    timings.firestoreMs = Date.now() - u0;

    const serverMs = Date.now() - t0;
    pushRegLog_({ ok: true, email: email, deviceId: deviceId, reason: (req.body || {}).reason });
    res.status(200).json({ ok: true, serverMs, timings });
  } catch (err) {
    const serverMs = Date.now() - t0;
    pushRegLog_({ ok: false, error: 'SERVER_ERROR', detail: String((err && err.message) || err) });
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};
// 2026-11-30 재홍님 승인(진단): 푸시 기기 등록 결과를 로그 한 줄로 — 누가·어느 기기(앞 8자리)·성공/실패 이유. 토큰 값은 남기지 않음.
// 로그 탐색기에서 resource.labels.service_name="registerpushsubscriptiontest" textPayload:"[registerPush]"로 본다.
function pushRegLog_(o) {
  const out = { ok: !!o.ok };
  if (o.email) out.email = o.email;
  if (o.deviceId) out.device = String(o.deviceId).slice(0, 8);
  if (o.error) out.error = o.error;
  if (o.reason) out.reason = String(o.reason).slice(0, 20);
  if (o.clientError) out.clientError = String(o.clientError).slice(0, 200);
  if (o.detail) out.detail = String(o.detail).slice(0, 200);
  console.log('[registerPush] ' + JSON.stringify(out));
}

// PUSH_NOTIFICATION_STAGE4_DESIGN.md 2-3절의 upsert 로직 그대로: 문서 ID를
// {email}_{deviceId}로 고정해서, 같은 이메일+기기에서 재등록하면 새 문서가 쌓이지 않고
// 같은 문서가 갱신된다. createdAt은 최초 생성 시에만 채우고(이미 있으면 유지), updatedAt은
// 매번 서버 시각으로 갱신한다.
async function registerPushSubscriptionAction_(email, fcmToken, deviceId) {
  const docId = email + '_' + deviceId;
  const ref = firestore.collection('pushSubscriptions').doc(docId);
  const snap = await ref.get();
  // [2026-11-02 요금 절감 1-가, B-1] 구독 등록과 "로그아웃 처리 끝" 표시(lib/pushSender.js
  // noLiveSig) 지우기를 한 번에(batch) 쓴다 — 둘 다 되거나 둘 다 안 된다. 따로 쓰면 표시
  // 지우기만 실패했을 때 구독은 살아있는데 푸시가 조용히 안 가는 상태가 생길 수 있다.
  // 실패하면 예전처럼 등록 자체가 실패로 응답된다(화면은 다음 로그인 때 다시 등록).
  const batch = firestore.batch();
  batch.set(ref, {
    email: email,
    fcmToken: fcmToken,
    deviceId: deviceId,
    active: true,
    updatedAt: FieldValue.serverTimestamp(),
    createdAt: snap.exists ? snap.data().createdAt : FieldValue.serverTimestamp()
  }, { merge: true });
  batch.set(firestore.collection('pushNotifyState').doc(email), { noLiveSig: FieldValue.delete() }, { merge: true });
  await batch.commit();
}

// ---------------------------------------------------------------------------
// POST /unregisterPushSubscriptionTest (2026-09-07, registerPushSubscriptionTest와 대칭)
//
// 배경: 로그아웃(무활동 로그아웃 포함) 후에도 FCM 푸시가 계속 오는 문제가 있었다 —
// pushSubscriptions 문서가 email_deviceId로만 저장되고 로그인 세션과 무관하게 살아있기
// 때문(재홍님 발견, 2026-09-07). 로그아웃 시 이 기기의 구독만 비활성화해서 해결한다.
//
// 세션 인증은 registerPushSubscriptionTest와 동일하게 authenticateSession을 그대로
// 재사용한다. 세션에서 얻은 email + 요청의 deviceId로 문서 ID를 만들어 active:false로
// 표시한다(완전 삭제하지 않고 registerPushSubscriptionAction_/invalidToken 처리와 동일하게
// merge — 나중에 같은 기기로 재로그인하면 registerPushSubscriptionTest가 다시 active:true로
// 덮어쓴다). 같은 계정의 다른 기기(다른 deviceId) 문서는 전혀 건드리지 않는다.
exports.unregisterPushSubscriptionTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, deviceId } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!deviceId) {
      const serverMs = Date.now() - t0;
      res.status(400).json({ ok: false, serverMs, timings, error: 'MISSING_DEVICE_ID' });
      return;
    }

    const u0 = Date.now();
    await unregisterPushSubscriptionAction_(email, deviceId);
    timings.firestoreMs = Date.now() - u0;

    // [2026-09-11 로그아웃 즉시 세션 무효화, 재홍님 승인 — "PUSH 로컬/기기 알림 근본원인"
    // 논의 3번 결론] 기존에는 로그아웃해도 sessions 문서(auth.ref, 위 authenticateSession이
    // 이미 조회해둔 바로 그 문서)는 그대로 남아 자연 만료(SESSION_TTL_MS, 6시간) 전까지
    // "살아있는" 상태였다 — 그 사이 배치가 돌면 isDeviceSessionAlive_/getSessionActivity_가
    // 이 세션을 여전히 유효하다고 보고 푸시를 계속 보낼 수 있었다(위 구독 비활성화만으로는
    // 막아지지만, 구독 재등록/다른 경로로 이 세션이 다시 쓰이는 걸 막지는 못함). 여기서 그
    // 세션 문서의 expiresAt을 즉시 과거로 되돌려 확정적으로 무효화한다. best-effort —
    // 실패해도 위에서 이미 끝난 푸시 구독 해제(로그아웃의 핵심 흐름)는 막지 않는다.
    await invalidateSessionOnLogout_(auth.ref);

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// 문서가 아예 없어도(등록된 적 없는 기기에서 로그아웃하는 경우 등) 에러 없이 조용히 끝난다 —
// 로그아웃 흐름을 막으면 안 되므로 "지울 게 없으면 그냥 넘어간다"는 방어적 방식을 택했다.
async function unregisterPushSubscriptionAction_(email, deviceId) {
  const docId = email + '_' + deviceId;
  const ref = firestore.collection('pushSubscriptions').doc(docId);
  const snap = await ref.get();
  if (!snap.exists) return;
  await ref.set({
    active: false,
    deactivatedAt: FieldValue.serverTimestamp(),
    deactivatedReason: 'user_logout'
  }, { merge: true });
}

// [2026-09-11 신규] 로그아웃 시 이 기기의 세션 문서를 즉시 만료 처리한다. 문서를 삭제하지
// 않고 expiresAt만 과거(new Date(0))로 되돌리는 이유: isDeviceSessionAlive_/
// getSessionActivity_가 "문서가 아예 없음"과 "문서는 있는데 만료됨"을 다르게 취급한다 —
// 전자는 deviceId 마이그레이션 과도기 안전장치로 "살아있다"로 보수적으로 간주하고, 후자는
// 정확히 "죽었다"로 판정한다(같은 파일 lib/pushSender.js 96~109행 참고). 문서를 지우면
// 오히려 전자 쪽(보수적 fallback)에 걸려 반대 결과가 나올 수 있어, 반드시 expiresAt만
// 과거로 덮어쓴다. best-effort — 실패해도 로그아웃 흐름 자체는 막지 않는다(touchSession_과
// 동일한 방어 패턴, 이 파일 111~117행).
async function invalidateSessionOnLogout_(sessionRef) {
  if (!sessionRef) return;
  try {
    await sessionRef.update({ expiresAt: new Date(0) });
  } catch (e) {
    console.error('invalidateSessionOnLogout_ 실패(무시): ' + e);
  }
}

// ---------------------------------------------------------------------------
// GET/POST /pushBatchTest (push 6단계 — 코드 구현만, 아직 미배포/Cloud Scheduler 미연결)
// 승인 경로: PUSH_NOTIFICATION_STAGE6_DESIGN.md(2절, 재홍님 승인 — 5분 주기). Cloud
// Scheduler가 5분마다 호출하는 배치 전용 함수라 세션 인증이 없다(사람이 직접 호출하는
// API가 아니라 스케줄러 전용 — cloud-run/README.md의 "진단 함수는 공개 API로 취급하지
// 않는다" 원칙과 동일선상). 대상: role !== '일반'인 사용자 전원. 시트는 딱 1번(+댓글확인
// 이력 1번) 읽어서 메모리에서 전원 계산 — 기존 getFeedTest 등과 동일한 "batchGet 1번" 패턴.
//
// 사용자 1명 계산에서 예외가 나도 나머지 사용자 발송이 막히지 않도록 사용자별 try/catch로
// 감쌌다(설계 문서 4절에서 남겨둔 결정 사항 — 코드 구현 시점에 확정).
// [2026-12-15 CPU 줄이기 1단계, 재홍님 승인] 알림 보내기 본체를 함수로 뺌.
//  A : dispatchBatchTest가 이 함수를 HTTP로 부르지 않고 같은 함수 안에서 바로 실행한다(lib/dispatch.js local).
//      예전에는 dispatch가 pushBatchTest를 부르고 끝날 때까지 기다리는 동안 두 함수가 같이 과금됐다.
//      pushBatchTest 주소는 그대로 남겨 둔다(직접 부르기·되돌리기용 — 둘 다 같은 이 함수를 쓴다).
//  B′: 사람별로 차례로(읽기 → 계산 → 보내기) 하던 것을, 계산은 먼저 전원 끝내고 pushNotifyState는
//      getAll로 한꺼번에 읽은 뒤, 보내기는 PUSH_PARALLEL명씩 동시에. 읽기 수·보내는 내용은 같다.
const PUSH_PARALLEL = 4;
async function runPushBatch_() {
  const t0 = Date.now();
  const client = await getSheetsClient();
  const valueRanges = await batchGetValues(client, SPREADSHEET_ID,
    FEED_BATCH_RANGES.concat([THREAD_SEEN_RANGE]), { unformatted: true });

  const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
  const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
  const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
  const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
  const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);
  const threadSeenRows = (valueRanges[5] && valueRanges[5].values) || [];

  const leadScope = settings['팀장_열람범위'] || null;
  const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
  const threadSeenIndex = feedEngine.buildThreadSeenIndex_(threadSeenRows);

  const authClient = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/firebase.messaging'] }).getClient();
  const fcmProjectId = 'mro-market-intelligence';

  const eligibleUsers = allUsers.filter(function (u) { return u.role !== '일반'; });
  let failed = 0;
  // 1) 계산(사람별 건수) — 예전과 같은 함수, 사람별 try/catch도 같다
  const jobs = [];
  for (const userRow of eligibleUsers) {
    try {
      const viewer = feedEngine.findViewer(allUsers, userRow.email);
      if (!viewer) continue;
      const entries = feedEngine.buildFeedEntries(viewer, allPosts, allItems, allComments, leadScope, teamByEmail);
      const threadSeenMap = threadSeenIndex[String(viewer.email).toLowerCase()] || {};
      jobs.push({ email: viewer.email, counts: feedEngine.countNotificationsForViewer(viewer, entries, threadSeenMap, ADMIN_EMAIL) });
    } catch (userErr) {
      failed++;
      console.error('[pushBatchTest] 사용자 처리 실패(무시하고 계속): ' + userRow.email + ' - ' + userErr);
    }
  }
  // 2) pushNotifyState 전원분 한꺼번에 읽기(Firestore getAll — 문서마다 읽기 1번, 예전과 같은 수). 실패하면 사람별로 읽음
  //    공식 문서(Firestore.getAll)에 결과 순서 보장이 적혀 있지 않아, 순서가 아니라 문서 ID(=이메일)로 맞춘다. 못 찾으면 그 사람만 따로 읽는다.
  const snapById = {};
  try {
    if (jobs.length && typeof firestore.getAll === 'function') {
      const got = await firestore.getAll.apply(firestore, jobs.map(function (j) { return firestore.collection('pushNotifyState').doc(j.email); }));
      (got || []).forEach(function (sn) { if (sn && sn.id) snapById[sn.id] = sn; });
    }
  } catch (e) {
    console.error('[pushBatchTest] 상태 한꺼번에 읽기 실패(사람별로 읽음): ' + e);
  }
  // 3) 보내기 — PUSH_PARALLEL명씩 동시에
  let processed = 0, next = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next++, j = jobs[i];
      try {
        await pushSender.sendConsolidatedPushForUser(firestore, authClient, fcmProjectId, j.email, j.counts, undefined, snapById[j.email]);
        processed++;
      } catch (userErr) {
        failed++;
        console.error('[pushBatchTest] 사용자 처리 실패(무시하고 계속): ' + j.email + ' - ' + userErr);
      }
    }
  }
  const ws_ = [];
  for (let k = 0; k < Math.min(PUSH_PARALLEL, jobs.length); k++) ws_.push(worker());
  await Promise.all(ws_);
  return { ok: true, serverMs: Date.now() - t0, processed: processed, failed: failed, totalUsers: allUsers.length, eligibleCount: eligibleUsers.length };
}
exports.pushBatchTest = async (req, res) => {
  const t0 = Date.now();
  try {
    res.status(200).json(await runPushBatch_());
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// GET/POST /reminderBatchTest (push 7~8단계 — 담당자 댓글 리마인더. 코드 구현만, 아직
// 미배포/Cloud Scheduler 미연결 — 수동 호출로만 테스트 가능하다는 게 이번 단계의 의도).
// 승인 경로: NOTIFICATION_PUSH_REMINDER_ANALYSIS_AND_PLAN.md 3.1-5번(계획) -> 재홍님
// 확정 원칙(2026-08-28, "담당자댓글마감시각은 쉼표 구분 복수 시각 지원") -> 이번 코드 구현.
//
// 설정값 담당자댓글리마인더사용이 TRUE일 때만 동작한다(설정 항목 이름/의미는 안 바꿈, 9단계
// 에서 설명 문구만 보완). 담당자댓글마감시각은 feedEngine.parseReminderHours로 쉼표 구분
// 복수 시각을 배열로 파싱한다(예: "13,16" -> [13, 16]).
//
// 하루 중 이미 지난 시각들(dueHours) 중 "가장 늦은 시각"(targetHour) 하나만 이번 실행의
// 기준으로 삼는다 — Firestore reminderDeliveries 문서 ID를 date_hour_email로 시각별로
// 분리해뒀기 때문에, 13시/16시가 각각 지날 때마다 서로 다른 문서로 독립적으로 중복 방지되어
// 두 번 다 정상 발송된다(같은 시각 안에서 이 함수가 여러 번 실행돼도 같은 문서라 한 번만 감).
//
// Cloud Scheduler가 5~10분 간격으로 이 함수를 호출한다고 가정한 설계라, 분 단위 정밀 매칭이
// 필요 없다(시각을 "지났는지"만 보고, 중복 방지는 문서 존재 여부로 함).
exports.reminderBatchTest = async (req, res) => {
  const t0 = Date.now();
  try {
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const reminderEnabled = String(settings['담당자댓글리마인더사용'] || '').trim().toUpperCase() === 'TRUE';
    if (!reminderEnabled) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: true, serverMs, skipped: true, reason: 'REMINDER_DISABLED' });
      return;
    }

    const deadlineHours = feedEngine.parseReminderHours(settings['담당자댓글마감시각']);
    // 시트/스케줄 모두 서울(UTC+9, DST 없음) 벽시계 기준 — sheetSerialToMs와 동일 원칙으로
    // Date.now()에 9시간을 더한 뒤 getUTCHours()로 "서울 기준 시(hour)"를 얻는다.
    const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const currentHour = nowKst.getUTCHours();
    const todayStr = nowKst.toISOString().slice(0, 10);

    const dueHours = deadlineHours.filter(function (h) { return currentHour >= h; });
    if (dueHours.length === 0) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: true, serverMs, skipped: true, reason: 'NO_DUE_HOUR', currentHour, deadlineHours });
      return;
    }
    const targetHour = Math.max.apply(null, dueHours);

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const authClient = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/firebase.messaging'] }).getClient();
    // [주의 — 실제 배포 전 필수 확인] 5/6단계와 동일한 메모 — GCP 콘솔에서 정확한 프로젝트
    // ID를 재확인 후 배포할 것.
    const fcmProjectId = 'mro-market-intelligence';

    const managerUsers = allUsers.filter(function (u) { return u.role === '담당'; });
    let processed = 0;
    let skippedAlready = 0;
    let failed = 0;
    for (const userRow of managerUsers) {
      const deliveryDocId = todayStr + '_' + targetHour + '_' + userRow.email;
      try {
        const deliveryRef = firestore.collection('reminderDeliveries').doc(deliveryDocId);
        const deliverySnap = await deliveryRef.get();
        if (deliverySnap.exists) { skippedAlready++; continue; }

        const viewer = feedEngine.findViewer(allUsers, userRow.email);
        if (!viewer) continue;
        const reminderItems = feedEngine.computeReminderItemsForManager(viewer, allPosts, allItems, allComments, leadScope, teamByEmail);

        if (reminderItems.length === 0) {
          await deliveryRef.set({ sentAt: FieldValue.serverTimestamp(), itemCount: 0, skipped: true });
          continue;
        }

        // 리마인더 문구는 pushSender.buildConsolidatedMessage_(새 게시물/댓글 필요/답변 요청
        // 3종 카운트 전용, 6단계)와 성격이 달라서 여기서 직접 만든다(5단계 title 주입 보완
        // 덕분에 sendReminderPushForUser는 완성된 {title, body}를 그대로 받기만 하면 됨).
        const first = reminderItems[0].itemName || '품목';
        const body = reminderItems.length > 1
          ? first + ' 외 ' + (reminderItems.length - 1) + '건 확인 필요'
          : first + ' 확인 필요';
        const message = { title: '담당 게시글 확인 필요', body: body };

        await pushSender.sendReminderPushForUser(firestore, authClient, fcmProjectId, viewer.email, message);
        await deliveryRef.set({ sentAt: FieldValue.serverTimestamp(), itemCount: reminderItems.length, skipped: false });
        processed++;
      } catch (userErr) {
        failed++;
        console.error('[reminderBatchTest] 사용자 처리 실패(무시하고 계속): ' + userRow.email + ' - ' + userErr);
      }
    }

    const serverMs = Date.now() - t0;
    res.status(200).json({
      ok: true, serverMs, targetHour, deadlineHours,
      processed, skippedAlready, failed, managerCount: managerUsers.length
    });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// 댓글 고정(Pin Comment) 기능 — 2026-09-11, PIN_COMMENT_CLOUDRUN_DESIGN.md 설계 확정 반영.
// 기존 Apps Script 함수를 옮기는 게 아니라 완전 신규 기능이다. 기존 '댓글' 시트/기존
// Firestore 컬렉션(sessions/pushSubscriptions 등)은 전부 읽기만 하고, 이 기능 전용으로
// 새로 만든 Firestore 컬렉션 'pinnedComments'(문서 ID = commentId)에만 쓴다.
//
// [권한] 고정: 팀장/임원만. 해제: 팀장/임원이면 누구나(고정한 사람이 아니어도 됨).
// [한도] 역할 구분 없이 전체 피드 기준 전역 3개(팀장 3 + 임원 3 = 6이 아니다 — 기획 확정).
// [스냅샷] contentSnapshot은 고정 당시 댓글 내용을 그대로 고정 — 이후 원본 댓글이
//         updateComment로 수정돼도 고정 영역 문구는 바뀌지 않는다(기획 확정, "공지" 성격).
// [중복 고정] 이미 고정된 댓글을 다시 고정 요청하면 에러 없이 조용히 성공 처리(멱등, 기획 확정).
// [원본 삭제] 조회 시점에 원본 댓글이 이미 삭제돼 있으면 그 pinnedComments 문서를 자동
//            정리(자가정리)한다(기획 확정).
//
// [롤백] feed.html의 CLOUD_RUN_GET_PINNED_COMMENTS_URL / CLOUD_RUN_PIN_COMMENT_URL /
// CLOUD_RUN_UNPIN_COMMENT_URL을 빈 문자열로 바꾸면 이 3개 함수 전부 즉시 쓰이지 않게 된다
// (기존 CLOUD_RUN_*_URL 롤백 관례 그대로). 이 블록을 통째로 지워도 다른 함수는 전혀 영향받지
// 않는다 — 아래 3개 함수 모두 다른 exports.* 함수를 호출하지 않고, 읽기 전용 공용 모듈
// (lib/auth.js, lib/sheetsClient.js, lib/feedEngine.js)만 기존 함수들과 동일하게 재사용한다.
const PINNED_COMMENTS_COLLECTION = 'pinnedComments';
const PIN_MAX = 3;

// pinnedComments 문서 하나 -> 프론트가 쓰기 좋은 평면 객체 (pinnedAt Timestamp -> ISO 문자열).
// 2026-09-14: 이슈 댓글 목록에서 "어떤 원자재 이슈인지" 바로 보이도록 materialName을 추가했다.
// 원본 게시물이 이미 없거나(자가정리 대상) materialName을 못 찾는 예외적인 경우에도 프론트가
// "(이름 역할) : 내용"으로 자연스럽게 폴백할 수 있도록 null로 내려준다(materialName이 필수는 아님).
function pinnedDocToJson_(doc, materialName) {
  const d = doc.data();
  const pinnedAtRaw = d.pinnedAt;
  const pinnedAt = (pinnedAtRaw && pinnedAtRaw.toDate) ? pinnedAtRaw.toDate().toISOString() : null;
  return {
    commentId: doc.id,
    postId: d.postId,
    itemId: d.itemId || null,
    materialName: materialName || null,
    authorEmail: d.authorEmail,
    authorName: d.authorName,
    authorRole: d.authorRole,
    contentSnapshot: d.contentSnapshot,
    pinnedByEmail: d.pinnedByEmail,
    pinnedByName: d.pinnedByName,
    pinnedAt: pinnedAt
  };
}

// ---------------------------------------------------------------------------
// POST /getPinnedCommentsTest — 로그인한 모든 사용자가 조회 가능. 각 항목을 조회자 본인의
// 팀 스코프(feedEngine.visibleCommentsForPost, 기존 getCommentsTest와 동일 필터)로 다시
// 검증해서, 다른 팀 담당자 댓글이 고정 영역을 통해 새어나가지 않게 한다.
exports.getPinnedCommentsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    const p0 = Date.now();
    const pinnedSnap = await firestore.collection(PINNED_COMMENTS_COLLECTION).get();
    timings.pinnedMs = Date.now() - p0;

    if (pinnedSnap.empty) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: true, serverMs, timings, pinnedComments: [] });
      return;
    }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    // 2026-09-14: 이슈 댓글에 원자재명을 같이 내려주기 위해 게시물 목록도 읽는다(이미 배치 조회에
    // 포함돼 있던 POLL_POST_RANGE를 이제 실제로 사용). 다른 endpoint들과 동일하게 rowsToPosts 재사용.
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);

    const result = [];
    const staleDocIds = []; // 원본 댓글이 이미 삭제된 경우 -> 자가정리 대상
    pinnedSnap.docs
      .sort(function (a, b) {
        const at = a.data().pinnedAt, bt = b.data().pinnedAt;
        const ams = (at && at.toMillis) ? at.toMillis() : 0;
        const bms = (bt && bt.toMillis) ? bt.toMillis() : 0;
        return ams - bms;
      })
      .forEach(function (doc) {
        const d = doc.data();
        const original = allComments.find(function (c) { return c.commentId === doc.id; });
        if (!original) { staleDocIds.push(doc.id); return; }
        const visible = feedEngine.visibleCommentsForPost(allComments, d.postId, viewer.role, teamsLib.viewTeams(viewer), leadScope, teamByEmail);
        const stillVisible = visible.some(function (c) { return c.commentId === doc.id; });
        if (!stillVisible) return; // 이 조회자 팀 스코프에서는 안 보임 -> 이번 응답에서만 제외(문서는 유지)
        // 2026-09-14: 게시물을 못 찾는 예외적인 경우(이론상 자가정리로 걸러지지만 방어적으로)에도
        // materialName만 null로 빠질 뿐 고정 댓글 자체는 그대로 내려준다.
        const post = allPosts.find(function (p) { return p.id === d.postId; });
        result.push(pinnedDocToJson_(doc, post && post.materialName));
      });

    // 자가정리: 원본 댓글이 삭제된 pinnedComments 문서를 지운다. 실패해도 이 요청의 응답
    // 자체에는 영향을 주지 않도록 개별 delete를 catch로 감쌌지만(원칙 3), 응답을 보내기
    // 전에 await로 완료를 기다린다 — Cloud Run/Cloud Functions는 응답 전송 후 컨테이너를
    // 곧바로 얼릴 수 있어(await 없이 res.json()보다 먼저 함수가 끝나버리면) 백그라운드로
    // 남겨둔 정리 작업이 중간에 끊길 수 있기 때문이다(재홍님 코드 리뷰 지적 반영).
    if (staleDocIds.length > 0) {
      await Promise.all(staleDocIds.map(function (id) {
        return firestore.collection(PINNED_COMMENTS_COLLECTION).doc(id).delete().catch(function (e) {
          console.error('[getPinnedCommentsTest] 자가정리 실패(무시): ' + id + ' - ' + e);
        });
      })).catch(function () {});
    }

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, pinnedComments: result });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /pinCommentTest — 팀장/임원만. 이미 고정된 댓글은 에러 없이 조용히 성공(멱등).
// 전체 최대 PIN_MAX(3)개 — Firestore 트랜잭션으로 "현재 개수 확인 + 추가"를 원자적으로 처리해
// 동시에 두 사람이 마지막 슬롯을 두고 경쟁해도 4개가 되는 레이스 컨디션을 막는다.
exports.pinCommentTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, postId, itemId, commentId } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!postId || !commentId) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'MISSING_FIELDS' });
      return;
    }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    timings.sheetMs = Date.now() - u0;

    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }
    if (viewer.role !== '팀장' && viewer.role !== '임원') {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN_NOT_LEAD_OR_EXEC' });
      return;
    }

    const leadScope = settings['팀장_열람범위'] || null;
    const teamByEmail = feedEngine.buildTeamByEmail(allUsers);
    const visible = feedEngine.visibleCommentsForPost(allComments, postId, viewer.role, teamsLib.viewTeams(viewer), leadScope, teamByEmail);
    const target = visible.find(function (c) { return c.commentId === commentId; });
    if (!target) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'COMMENT_NOT_FOUND' });
      return;
    }

    const docRef = firestore.collection(PINNED_COMMENTS_COLLECTION).doc(commentId);
    let limitReached = false;
    let alreadyPinned = false;

    await firestore.runTransaction(async function (tx) {
      // Firestore는 경합(다른 트랜잭션과의 충돌)이 있으면 이 콜백을 처음부터 다시 호출할 수
      // 있다. limitReached/alreadyPinned를 콜백 바깥에서 선언해두고 여기서 리셋하지 않으면,
      // 재시도 전 시도에서 true로 세팅된 값이 이번 시도 결과와 무관하게 그대로 남아 잘못된
      // 응답(예: 실제로는 이번에 정상 고정됐는데도 이전 시도의 limitReached=true가 남아있는
      // 경우)을 낼 수 있어 매 시도 시작 시 반드시 초기화한다(재홍님 코드 리뷰 지적 반영).
      alreadyPinned = false;
      limitReached = false;
      const collRef = firestore.collection(PINNED_COMMENTS_COLLECTION);
      const snap = await tx.get(collRef);
      const existing = snap.docs.find(function (d) { return d.id === commentId; });
      if (existing) { alreadyPinned = true; return; } // 멱등: 조용히 성공(기획 확정)
      if (snap.size >= PIN_MAX) { limitReached = true; return; }
      tx.set(docRef, {
        postId: postId,
        itemId: itemId || null,
        authorEmail: target.authorEmail,
        authorName: target.authorName,
        authorRole: target.authorRole,
        contentSnapshot: target.content, // 스냅샷 방식(기획 확정) — 이후 댓글 수정과 무관하게 유지
        pinnedByEmail: viewer.email,
        pinnedByName: viewer.name,
        pinnedAt: FieldValue.serverTimestamp()
      });
    });

    if (limitReached) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'PIN_LIMIT_REACHED' });
      return;
    }

    let pinned = null;
    if (!alreadyPinned) {
      const freshSnap = await docRef.get();
      pinned = pinnedDocToJson_(freshSnap);
    }

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, alreadyPinned: alreadyPinned, pinned: pinned });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ---------------------------------------------------------------------------
// POST /unpinCommentTest — 팀장/임원 누구나(고정한 사람이 아니어도 된다, 기획 확정). 이미
// 해제됐거나 존재하지 않는 commentId를 다시 해제 요청해도 성공으로 처리(멱등).
exports.unpinCommentTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, commentId } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      const serverMs = Date.now() - t0;
      res.status(auth.status).json(authFailureResponseBody_(serverMs, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    const email = auth.email;

    if (!commentId) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'MISSING_COMMENT_ID' });
      return;
    }

    const u0 = Date.now();
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE], { unformatted: true });
    timings.sheetMs = Date.now() - u0;
    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);

    const viewer = feedEngine.findViewer(allUsers, email);
    if (!viewer) {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'USER_NOT_FOUND', email });
      return;
    }
    if (viewer.role !== '팀장' && viewer.role !== '임원') {
      const serverMs = Date.now() - t0;
      res.status(200).json({ ok: false, serverMs, timings, error: 'FORBIDDEN_NOT_LEAD_OR_EXEC' });
      return;
    }

    await firestore.collection(PINNED_COMMENTS_COLLECTION).doc(commentId).delete();

    const serverMs = Date.now() - t0;
    res.status(200).json({ ok: true, serverMs, timings, commentId: commentId });
  } catch (err) {
    const serverMs = Date.now() - t0;
    res.status(500).json({ ok: false, serverMs, error: String((err && err.message) || err) });
  }
};

// ===== [2026-10-07 신규] 이슈 댓글 메일 (설계서 ISSUE_COMMENT_MAIL_DESIGN.md v4) =====
// Cloud Scheduler가 매시 정각에 호출(비공개 배포 + OIDC 토큰). 설정 '이슈댓글메일발송시각'(기본 17시)이
// 지난 첫 실행에서 하루 한 번, "오늘 고정된 이슈 댓글"을 고정한 사람 기준(팀장→그 팀 담당·일반 + 그 팀장 본인 +
// 임원 전원(2026-10-14 변경), 임원→전사)으로 회사 메일 서버(lib/mailer.js)를 통해 jhjoo@nkmro.com 명의로 발송한다.
// - 기존 함수/시트/컬렉션은 읽기만 한다. 새로 쓰는 곳: Firestore issueMailRuns, issueMailDeliveries.
// - 끄기: 설정 '이슈댓글메일사용' = FALSE (또는 Scheduler 작업 일시중지).
// - 시험: 설정 '이슈댓글메일테스트수신자'에 주소를 넣으면 그 주소 한 곳에만 보낸다.
// - 회사 메일 로그인이 실패하면 아무에게도 보내지 않고 기록만 남긴다(계정 잠김 방지: 로그인은 1회만 시도).
const mailer = require('./lib/mailer');
const issueMail = require('./lib/issueMail');
const ISSUE_MAIL_RUNS = 'issueMailRuns';
const ISSUE_MAIL_DELIVERIES = 'issueMailDeliveries';

// ===== [2026-11-13 신규] 성과평가 월 마감 안내 메일 (설계서 PERFORMANCE_EVAL_DESIGN_v1.md 4-7절, 재홍님 결정 A안) =====
// 이 함수(issueMailBatchTest) 맨 앞에서 자체 try/catch로 먼저 돈다 — 회사 메일 비밀번호(SMTP_PASSWORD)가 이 함수에만 연결돼 있어서.
// 이슈 메일 코드는 그대로이고, 이슈 메일이 꺼져 있거나(DISABLED) 시각 전(NOT_YET)이어도 마감 메일은 따로 판단한다.
// 판단·문구는 lib/perfCloseMail.js(순수 함수). 여기서는 시트 읽기(MRO 본 시트 1번 + 인사평가 파일 1번, 1월엔 작년 파일 1번 더)·
// Firestore perfCloseMails(문서 = 마감 1건, 이미 받은 사람 목록)·회사 메일 발송만 한다. 시트에는 쓰지 않는다.
const perfCloseMail = require('./lib/perfCloseMail');
const reminderMail = require('./lib/reminderMail'); // 2026-11-27 담당자 댓글 리마인더 — 앱 푸시 대신 메일
const PERF_CLOSE_MAILS = 'perfCloseMails';
async function runPerfCloseMail_(nowMs) {
  const client = await getSheetsClient();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  const users = perfUsers_(mro[0] && mro[0].values);
  const settingRows = (mro[1] && mro[1].values) || [];
  const thisYear = competency.seoulYear(nowMs);
  const fileId = competency.findFileId(settingRows, thisYear);
  if (!fileId) return { skipped: true, reason: 'NO_FILE', year: thisYear };
  const readFile = async function (id) {
    const vr = await batchGetValues(client, id, [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C', competency.quoteTab(performance.TAB_CLOSE) + '!A2:F'].map(encodeURIComponent), { unformatted: true });
    return { settings: (vr[0] && vr[0].values) || [], close: (vr[1] && vr[1].values) || [] };
  };
  const cur = await readFile(fileId);
  const ms = perfCloseMail.readMailSettings(cur.settings);
  if (!ms.enabled) return { skipped: true, reason: 'DISABLED' };
  const years = [{ year: thisYear, closeRows: cur.close }];
  // 1월: 작년 12월 마감은 작년 파일에 저장된다(1월 유예) → 작년 파일도 읽는다(같은 파일이면 건너뜀)
  if (Number(competency.seoulIsoDate(nowMs).slice(5, 7)) === 1) {
    const prevId = competency.findFileId(settingRows, thisYear - 1);
    if (prevId && prevId !== fileId) years.push({ year: thisYear - 1, closeRows: (await readFile(prevId)).close });
  }
  const jobs = perfCloseMail.planDue({ nowMs: nowMs, years: years, hour: ms.hour, testRecipient: ms.testRecipient });
  const summary = { hour: ms.hour, testMode: !!ms.testRecipient, due: jobs.length, sent: 0, failed: 0, jobs: [] };
  if (!jobs.length) return summary;
  const publishDays = performance.readPublishDays(cur.settings).days;
  let loggedIn = false;
  for (const job of jobs) {
    const ref = firestore.collection(PERF_CLOSE_MAILS).doc(job.key);
    const snap = await ref.get();
    const prev = snap.exists ? snap.data() : {};
    if (prev.status === 'done') { summary.jobs.push({ key: job.key, skipped: 'ALREADY_DONE' }); continue; }
    const built = perfCloseMail.buildMessages(job, { nowMs: nowMs, publishDays: publishDays, users: users, testRecipient: ms.testRecipient, alreadySent: prev.sentTo || [] });
    const base = { key: job.key, test: job.test, year: job.year, team: job.team, month: job.month, closeDate: job.closeDate, closedAt: job.closedAt,
      recipientCount: built.recipients.members.length + built.recipients.execs.length, excluded: built.recipients.excluded.map(function (x) { return x.reason; }) };
    if (!built.messages.length) {
      await ref.set(Object.assign({ status: 'done', sentTo: prev.sentTo || [], failed: 0, closerSent: prev.closerSent === true, updatedAt: FieldValue.serverTimestamp() }, base));
      let closer = null;
      if (!job.test && prev.closerSent !== true) { // 받는 사람 0명도 발송 확인으로 알림(⑤)
        try { if (!loggedIn) { await mailer.verifyLogin(); loggedIn = true; } closer = await sendPerfCloserCopy_(ref, job, built, prev.sentTo || [], { nowMs: nowMs, publishDays: publishDays, users: users }); }
        catch (cErr) { closer = 'FAILED'; console.error('[perfCloseMail] 발송 확인 실패: ' + cErr); }
      }
      summary.jobs.push({ key: job.key, sent: 0, closer: closer }); continue;
    }
    if (!loggedIn) {
      // 회사 메일 로그인은 실행마다 1회만(이슈 메일과 같은 계정 잠김 방지). 실패하면 아무에게도 안 보내고 다음 정시에 다시.
      try { await mailer.verifyLogin(); loggedIn = true; } catch (loginErr) {
        const e = mailer.describeError(loginErr);
        await ref.set(Object.assign({ status: 'login_failed', error: e, sentTo: prev.sentTo || [], closerSent: prev.closerSent === true, updatedAt: FieldValue.serverTimestamp() }, base));
        summary.loginFailed = e; return summary;
      }
    }
    const sentTo = (prev.sentTo || []).slice(); const failures = [];
    const result = await mailer.sendMessages(built.messages.map(function (m) { return { to: m.to, subject: m.subject, html: m.html, text: m.text }; }));
    if (!result.ok) failures.push({ error: result.error, index: result.index });
    else result.results.forEach(function (r) { if (r.ok) sentTo.push(r.to); else failures.push({ to: r.to, error: r.error }); });
    const nSent = result.ok ? result.sent : 0, nFail = built.messages.length - nSent;
    summary.sent += nSent; summary.failed += nFail;
    // 일부 실패 → 관리자에게 알림 1통(마감 1건에 1번만). 남은 사람은 다음 정시에 다시(정식은 마감 다음 날까지만)
    let notified = prev.failNotified === true;
    if (nFail > 0 && !notified) {
      try {
        const lines = '발송 ' + nSent + '통 성공, ' + nFail + '통 실패. 남은 사람은 다음 정시에 다시 보냅니다.\n' + failures.map(function (f) { return (f.to || '') + ' ' + JSON.stringify(f.error); }).join('\n');
        await mailer.sendMessages([{ to: mailer.FROM_ADDRESS, subject: '[MRO 워크허브] 성과평가 마감 메일 일부 발송 실패 (' + job.closeDate + ' ' + job.team + ' ' + job.month + '월)',
          text: lines, html: '<pre style="font-size:12px;">' + lines.replace(/[<>&]/g, '') + '</pre>' }]);
        notified = true;
      } catch (notifyErr) { console.error('[perfCloseMail] 관리자 알림 실패: ' + notifyErr); }
    }
    await ref.set(Object.assign({ status: nFail > 0 ? 'partial' : 'done', sentTo: sentTo, failed: nFail, failures: failures.slice(0, 50), failNotified: notified,
      closerSent: prev.closerSent === true, lastSentAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, base));
    // ⑤ 2026-11-30 재홍님 승인: 마감한 사람에게 발송 확인 1통(마감 1건에 1번 — 다시 보내는 정시에는 안 감). 실패해도 팀원 발송 기록은 그대로
    let closer = null;
    if (!job.test && prev.closerSent !== true) {
      try { closer = await sendPerfCloserCopy_(ref, job, built, sentTo, { nowMs: nowMs, publishDays: publishDays, users: users }); }
      catch (cErr) { closer = 'FAILED'; console.error('[perfCloseMail] 발송 확인 실패: ' + cErr); }
    }
    summary.jobs.push({ key: job.key, sent: nSent, failed: nFail, closer: closer });
  }
  return summary;
}
// ⑤ 마감한 사람(보통 팀장)에게 '발송 확인' 1통. 보낸 뒤 기록 closerSent = true(다음 정시 재발송 때 다시 안 감). 반환 SENT·FAILED·NO_CLOSER·NOT_COMPANY_MAIL
async function sendPerfCloserCopy_(ref, job, built, sentTo, o) {
  const closer = perfCloseMail.closerOf(job, o.users);
  if (!closer) return 'NO_CLOSER';
  if (!mailer.isAllowedRecipient(closer.email)) return 'NOT_COMPANY_MAIL';
  const parts = perfCloseMail.closerParts(job, closer, { nowMs: o.nowMs, publishDays: o.publishDays, users: o.users, recipients: built.recipients, sentTo: sentTo });
  const r = await mailer.sendMessages([{ to: parts.to, subject: parts.subject, html: perfCloseMail.buildHtml(parts), text: perfCloseMail.buildText(parts) }]);
  const ok = !!(r && r.ok && r.results && r.results[0] && r.results[0].ok);
  if (ok) await ref.set({ closerSent: true, closerSentAt: FieldValue.serverTimestamp() }, { merge: true });
  return ok ? 'SENT' : 'FAILED';
}

// 담당자 댓글 리마인더 메일(2026-11-27 재홍님 결정 — lib/reminderMail.js 머리말). 예전 reminderBatchTest(앱 푸시)와 같은 대상·같은 시각 규칙,
// 같은 발송 기록(reminderDeliveries/{날짜}_{시각}_{이메일}) — 문서가 있으면 그 사람은 건너뜀. 메일 로그인은 보낼 사람이 있을 때 1번만.
// 메일을 못 보낸 사람은 기록하지 않아 다음 정시에 다시(그 사이 더 늦은 리마인더 시각이 지났으면 그 시각으로).
async function runReminderMail_(nowMs, d) {
  const when = reminderMail.due(d.settings, nowMs);
  if (when.skip) return { skipped: true, reason: when.skip };
  const leadScope = d.settings['팀장_열람범위'] || null;
  const teamByEmail = feedEngine.buildTeamByEmail(d.allUsers);
  const list = reminderMail.plan({ users: d.allUsers, posts: d.allPosts, items: d.allItems, comments: d.allComments, leadScope: leadScope, teamByEmail: teamByEmail });
  const summary = { hour: when.targetHour, managers: list.length, already: 0, none: 0, notCompany: 0, sent: 0, failed: 0 };
  const toSend = [];
  for (const m of list) {
    const ref = firestore.collection(reminderMail.COLL).doc(reminderMail.docId(when.today, when.targetHour, m.email));
    if ((await ref.get()).exists) { summary.already++; continue; }
    if (m.count === 0) { await ref.set({ sentAt: FieldValue.serverTimestamp(), itemCount: 0, skipped: true, channel: 'mail' }); summary.none++; continue; }
    if (!mailer.isAllowedRecipient(m.email)) { await ref.set({ sentAt: FieldValue.serverTimestamp(), itemCount: m.count, skipped: true, reason: 'NOT_COMPANY_MAIL', channel: 'mail' }); summary.notCompany++; continue; }
    toSend.push({ m: m, ref: ref });
  }
  if (!toSend.length) return summary;
  try { await mailer.verifyLogin(); } catch (loginErr) { summary.loginFailed = mailer.describeError(loginErr); return summary; } // 다음 정시에 다시
  const msgs = toSend.map(function (x) {
    const parts = reminderMail.mailParts(x.m, x.m.count, when.targetHour, perfCloseMail.APP_URL);
    return { to: parts.to, subject: parts.subject, text: perfCloseMail.buildText(parts), html: perfCloseMail.buildHtml(parts) };
  });
  const result = await mailer.sendMessages(msgs);
  if (!result.ok) { summary.failed = msgs.length; summary.error = result.error; return summary; }
  for (const r of result.results) {
    const x = toSend.find(function (t) { return String(t.m.email).trim().toLowerCase() === r.to; });
    if (r.ok && x) { await x.ref.set({ sentAt: FieldValue.serverTimestamp(), itemCount: x.m.count, skipped: false, channel: 'mail', messageId: r.messageId || null }); summary.sent++; }
    else summary.failed++;
  }
  return summary;
}

exports.issueMailBatchTest = async (req, res) => {
  const t0 = Date.now();
  const nowMs = Date.now();
  const today = issueMail.kstDateStr(nowMs);
  // [2026-11-13] 성과평가 마감 메일 — 자체 try/catch(실패해도 아래 이슈 메일은 그대로 진행). 결과는 로그 한 줄만(이슈 메일 응답은 바꾸지 않음)
  try {
    console.log('[perfCloseMail] ' + JSON.stringify(await runPerfCloseMail_(nowMs)));
  } catch (pcErr) {
    console.error('[perfCloseMail] 오류: ' + String((pcErr && pcErr.message) || pcErr));
  }
  // [2026-11-17] 주간 실적 2단계 — 16시 알림 + 4팀 완료 결과 메일(A안: 매시 2분). 자체 try/catch(실패해도 아래 이슈 메일은 그대로). 결과는 로그 한 줄만
  try {
    console.log('[weeklySalesMail] ' + JSON.stringify(await runWeeklySalesMail_(nowMs)));
  } catch (wsErr) {
    console.error('[weeklySalesMail] 오류: ' + String((wsErr && wsErr.message) || wsErr));
  }
  // [2026-11-25] 확정 실적 알림 메일(올림·담당 모두 확정) — 자체 try/catch(실패해도 아래 이슈 메일은 그대로). 결과는 로그 한 줄만
  try {
    console.log('[confirmedMail] ' + JSON.stringify(await runConfirmedMail_(nowMs)));
  } catch (cmErr) {
    console.error('[confirmedMail] 오류: ' + String((cmErr && cmErr.message) || cmErr));
  }
  // [2026-12-07] 재고·선매출 알림 메일(올림·독촉·모두 완료) — 자체 try/catch(실패해도 아래 이슈 메일은 그대로). 결과는 로그 한 줄만
  try {
    console.log('[stockMail] ' + JSON.stringify(await runStockMail_(nowMs)));
  } catch (smErr) {
    console.error('[stockMail] 오류: ' + String((smErr && smErr.message) || smErr));
  }
  try {
    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, FEED_BATCH_RANGES, { unformatted: true });
    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const allPosts = rowsToPosts((valueRanges[1] && valueRanges[1].values) || []);
    const allItems = rowsToItems((valueRanges[2] && valueRanges[2].values) || []);
    const allComments = rowsToComments((valueRanges[3] && valueRanges[3].values) || []);
    const settings = parseSettings((valueRanges[4] && valueRanges[4].values) || []);

    // [2026-11-27] 담당자 댓글 리마인더 메일 — 위에서 읽은 시트 자료를 그대로 씀(시트 추가 읽기 없음). 자체 try/catch(실패해도 아래 이슈 메일은 그대로). 결과는 로그 한 줄만
    try {
      console.log('[reminderMail] ' + JSON.stringify(await runReminderMail_(nowMs, { allUsers, allPosts, allItems, allComments, settings })));
    } catch (rmErr) {
      console.error('[reminderMail] 오류: ' + String((rmErr && rmErr.message) || rmErr));
    }
    const enabled = String(settings['이슈댓글메일사용'] || '').trim().toUpperCase() === 'TRUE';
    if (!enabled) { res.status(200).json({ ok: true, skipped: true, reason: 'DISABLED', serverMs: Date.now() - t0 }); return; }

    const sendHour = issueMail.parseSendHour(settings['이슈댓글메일발송시각']);
    const currentHour = new Date(nowMs + 9 * 60 * 60 * 1000).getUTCHours();
    if (currentHour < sendHour) { res.status(200).json({ ok: true, skipped: true, reason: 'NOT_YET', currentHour, sendHour, serverMs: Date.now() - t0 }); return; }

    const runRef = firestore.collection(ISSUE_MAIL_RUNS).doc(today);
    const runSnap = await runRef.get();
    if (runSnap.exists && runSnap.data().status === 'done') { res.status(200).json({ ok: true, skipped: true, reason: 'ALREADY_DONE', today, serverMs: Date.now() - t0 }); return; }

    const pinnedSnap = await firestore.collection(PINNED_COMMENTS_COLLECTION).get();
    const pins = pinnedSnap.docs.map(function (doc) {
      const d = doc.data();
      return {
        commentId: doc.id, postId: d.postId, itemId: d.itemId || null, contentSnapshot: d.contentSnapshot,
        pinnedByEmail: d.pinnedByEmail, pinnedByName: d.pinnedByName,
        pinnedAtMs: (d.pinnedAt && d.pinnedAt.toMillis) ? d.pinnedAt.toMillis() : null
      };
    });
    const testRecipient = String(settings['이슈댓글메일테스트수신자'] || '').trim();
    // 2026-12-23 4-다: 오늘 고정된 댓글 중 리포트 게시물이 있을 때만 「시황-시세」를 더 읽는다(이번 주 값 줄). 뉴스뿐이면 읽기 없음 — 지금과 같음
    // 2026-12-28 5-가-2b: 같은 때 원자재마스터도 읽어 품목 줄 「대표 품목명 외 n건(○○ 담당)」(설계서 4-7)
    let priceRows = null, rawMap = null;
    const postKindById = {};
    allPosts.forEach(function (p) { postKindById[String(p.id)] = p.kind; });
    if (pins.some(function (p) { return postKindById[String(p.postId)] === '리포트'; })) {
      const pv = await batchGetValues(client, SPREADSHEET_ID, [encodeURIComponent('시황-시세!A2:K'), RAW_LINK_RANGE], { unformatted: true });
      priceRows = (pv[0] && pv[0].values) || [];
      rawMap = feedEngine.rawMaterialLinkMap((pv[1] && pv[1].values) || []);
    }
    const plan = issueMail.planIssueMail({ nowMs, pins, allUsers, allPosts, allItems, allComments, testRecipient, priceRows, rawMap });

    const summary = { today, sendHour, testMode: !!testRecipient, todayPinCount: plan.todayPinCount, excluded: plan.excluded };
    if (plan.recipients.length === 0) {
      await runRef.set(Object.assign({ status: 'done', sent: 0, failed: 0, finishedAt: FieldValue.serverTimestamp() }, summary));
      res.status(200).json(Object.assign({ ok: true, sent: 0, serverMs: Date.now() - t0 }, summary)); return;
    }

    // 이미 받은 사람 제외(중간 실패 후 재시도 대비)
    const pending = [];
    for (const r of plan.recipients) {
      const dSnap = await firestore.collection(ISSUE_MAIL_DELIVERIES).doc(today + '_' + r.email).get();
      if (!dSnap.exists) pending.push(r);
    }

    // 회사 메일 서버 로그인은 1회만 시도. 실패하면 아무에게도 안 보내고 다음 정각에 다시(계정 잠김 방지).
    try {
      await mailer.verifyLogin();
    } catch (loginErr) {
      const e = mailer.describeError(loginErr);
      console.error('[issueMailBatchTest] 회사 메일 로그인 실패: ' + JSON.stringify(e));
      await runRef.set(Object.assign({ status: 'login_failed', error: e, lastTriedAt: FieldValue.serverTimestamp() }, summary));
      res.status(200).json(Object.assign({ ok: false, error: 'SMTP_LOGIN_FAILED', detail: e, serverMs: Date.now() - t0 }, summary)); return;
    }

    let sent = 0; let failed = 0; const failures = [];
    for (let i = 0; i < pending.length; i += 100) {
      const chunk = pending.slice(i, i + 100);
      const messages = chunk.map(function (r) {
        const subject = (r.testMode ? '[시험] ' : '') + issueMail.buildSubject(nowMs, r.entries.length);
        return {
          to: r.email, subject: subject, withBotIcon: true,
          html: issueMail.buildHtml({ name: r.name, sendHour: sendHour, entries: r.entries, testMode: !!r.testMode, realRecipientCount: r.realRecipientCount }, { nowMs: nowMs }),
          text: issueMail.buildText({ name: r.name, entries: r.entries })
        };
      });
      const result = await mailer.sendMessages(messages);
      if (!result.ok) { failed += chunk.length; failures.push({ error: result.error, index: result.index }); continue; }
      for (const r of result.results) {
        if (r.ok) {
          sent++;
          await firestore.collection(ISSUE_MAIL_DELIVERIES).doc(today + '_' + r.to).set({ sentAt: FieldValue.serverTimestamp(), messageId: r.messageId || null, testMode: !!testRecipient });
        } else {
          failed++; failures.push({ to: r.to, error: r.error });
        }
      }
    }

    // 일부 실패 시 관리자에게 알림 1통(관리자 알림 자체 실패는 기록만)
    if (failed > 0) {
      try {
        await mailer.sendMessages([{
          to: mailer.FROM_ADDRESS,
          subject: '[MRO 워크허브] 이슈 댓글 메일 일부 발송 실패 (' + today + ')',
          text: '발송 ' + sent + '통 성공, ' + failed + '통 실패.\n' + failures.map(function (f) { return (f.to || '') + ' ' + JSON.stringify(f.error); }).join('\n'),
          html: '<pre style="font-size:12px;">' +
            '발송 ' + sent + '통 성공, ' + failed + '통 실패.\n' + failures.map(function (f) { return String(f.to || '').replace(/[<>&]/g, '') + ' ' + JSON.stringify(f.error).replace(/[<>&]/g, ''); }).join('\n') + '</pre>'
        }]);
      } catch (notifyErr) { console.error('[issueMailBatchTest] 관리자 알림 실패: ' + notifyErr); }
    }

    await runRef.set(Object.assign({ status: 'done', sent: sent, failed: failed, failures: failures.slice(0, 50), finishedAt: FieldValue.serverTimestamp() }, summary));
    res.status(200).json(Object.assign({ ok: true, sent, failed, serverMs: Date.now() - t0 }, summary));
  } catch (err) {
    console.error('[issueMailBatchTest] 오류: ' + err);
    res.status(500).json({ ok: false, error: String((err && err.message) || err), serverMs: Date.now() - t0 });
  }
};

// ===== [2026-10-08 신규] 회원가입·비밀번호 찾기 (Apps Script에서 이전, 재홍님 승인) =====
// 로그인 화면(index.html)의 "회원가입"과 "비밀번호 찾기"가 쓰는 4가지 요청을 하나의 함수에서
// body.action으로 나눠 처리한다: requestSignup / verifySignup / requestPasswordReset /
// confirmPasswordReset. 판단 규칙은 lib/authCodes.js(Code.gs와 같은 순서·같은 오류 코드),
// 여기서는 실제 시트·Firestore·회사 메일 서버를 연결해 넘겨준다.
// - 안전장치: 화면은 1단계(인증코드 받기)에서 이 함수가 응답이 없거나 메일 발송에 실패하면
//   기존 Apps Script로 자동 전환한다(index.html callAuthCode_ 참고).
// - 기록: 요청마다 결과를 Cloud Run 로그에 한 줄 남긴다([authCode] ...). 인증코드·비밀번호는 남기지 않는다.
// - 새로 쓰는 Firestore 컬렉션: authCodes(인증코드 10분 보관), authRateLimits(1시간 요청 횟수).
const authCodes = require('./lib/authCodes');
const AUTH_CODES_COLLECTION = 'authCodes';
const AUTH_RATE_COLLECTION = 'authRateLimits';

function authCodeDeps_() {
  let clientPromise = null;
  const sheets = function () { if (!clientPromise) clientPromise = getUserWriteClient_(); return clientPromise; };
  return {
    now: function () { return Date.now(); },
    randomCode: function () { return String(crypto.randomInt(100000, 1000000)); },
    hashPassword: hashPassword_,
    codes: {
      set: function (id, data) { return firestore.collection(AUTH_CODES_COLLECTION).doc(id).set(data); },
      remove: function (id) { return firestore.collection(AUTH_CODES_COLLECTION).doc(id).delete(); },
      // 비교·시도 횟수·삭제를 트랜잭션 하나로 — 같은 코드로 동시에 두 번 눌러도 한 번만 성공
      consume: function (id, code, nowMs) {
        const ref = firestore.collection(AUTH_CODES_COLLECTION).doc(id);
        return firestore.runTransaction(async function (tx) {
          const snap = await tx.get(ref);
          const j = authCodes.judgeCode(snap.exists ? snap.data() : null, code, nowMs);
          if (j.next === 'delete') tx.delete(ref);
          else if (j.next) tx.set(ref, j.next);
          return { status: j.status, remaining: j.remaining, data: j.data };
        });
      }
    },
    rate: {
      tryIncrement: function (id, nowMs) {
        const ref = firestore.collection(AUTH_RATE_COLLECTION).doc(id);
        return firestore.runTransaction(async function (tx) {
          const snap = await tx.get(ref);
          const j = authCodes.judgeRate(snap.exists ? snap.data() : null, nowMs);
          if (j.next) tx.set(ref, j.next);
          return j.allowed;
        });
      }
    },
    users: {
      // 매번 시트 최신값을 읽는다(changePasswordTest의 getFreshUserRows_와 같은 원칙)
      find: async function (email) {
        const rows = await getFreshUserRows_(await sheets());
        const e = String(email).trim().toLowerCase();
        for (let i = 0; i < rows.length; i++) {
          if (String(rows[i][0] || '').trim().toLowerCase() === e) {
            return { rowNum: i + 2, email: rows[i][0], name: rows[i][1], status: rows[i][4] };
          }
        }
        return null;
      },
      append: async function (rowValues) {
        const client = await sheets();
        const appendRange = encodeURIComponent(SHEET_USER_NAME + '!A:I');
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
        await client.request({ url: url, method: 'POST', data: { values: [rowValues] } });
      },
      updateCells: async function (rowNum, cells) {
        const client = await sheets();
        for (const col of Object.keys(cells)) await updateUserCell_(client, rowNum, col, cells[col]);
      }
    },
    sendMail: async function (mail) {
      const r = await mailer.sendMessages([mail]);
      if (!r.ok) return { ok: false, reason: r.error === 'RECIPIENT_NOT_ALLOWED' ? 'INVALID_EMAIL' : 'SEND_FAILED', detail: r };
      const one = r.results[0];
      if (one.ok) return { ok: true };
      const e = one.error || {};
      // 회사 메일 서버가 받는 사람 주소 단계에서 거절(550 등) = 그런 메일함 없음
      const rcptRejected = e.code === 'EENVELOPE' || (e.command === 'RCPT TO' && e.responseCode >= 500);
      return { ok: false, reason: rcptRejected ? 'MAILBOX_NOT_FOUND' : 'SEND_FAILED', detail: e };
    }
  };
}

exports.authCodeTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  const body = req.body || {};
  const action = String(body.action || '');
  const email = String(body.email || '').trim().toLowerCase();
  try {
    const fn = authCodes.ACTIONS[action];
    if (!fn) { res.status(400).json({ ok: false, error: 'UNKNOWN_ACTION', serverMs: Date.now() - t0 }); return; }
    const deps = authCodeDeps_();
    // 화면이 응답을 못 받아 같은 요청을 다시 보내도(같은 idempotencyKey) 메일이 두 번 가지 않게 한다
    const result = await withIdempotency(firestore, body.idempotencyKey ? 'authCode_' + body.idempotencyKey : null, 'authCode_' + action, function () {
      return fn(deps, body);
    });
    console.log('[authCode] ' + JSON.stringify({ action: action, email: email, ok: !!result.ok, error: result.error || null, remainingAttempts: result.remainingAttempts, ms: Date.now() - t0 }));
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0 }, result));
  } catch (err) {
    console.error('[authCode] ' + JSON.stringify({ action: action, email: email, ok: false, error: 'SERVER_ERROR', detail: String((err && err.message) || err).slice(0, 300), ms: Date.now() - t0 }));
    res.status(500).json({ ok: false, error: 'SERVER_ERROR', serverMs: Date.now() - t0 });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 2026-10-12: AI 원자재 추천 Cloud Run 이전 — 단계 1(mode=app)
// (MATERIAL_SUGGEST_CLOUDRUN_DESIGN_v2.md 2-0·2-1·3-1·3-4, 재홍님 승인 설계)
//
// 앱의 "✨ AI 추천 다시 받기"(feed.html suggestMaterialsForForm)가 부르는 함수. Code.gs
// handleSuggestMaterials_(팀장만) + suggestRawMaterials를 포팅했다. 추천 + 원자재마스터 추가만
// 하고 품목마스터 F열은 쓰지 않는다(저장은 기존 upsertItemTest가 하며 그때 I열도 찍힌다).
//   - mode=sheet(시트 편집 프록시)는 단계 3에서 이 함수에 추가했다(아래). 15분 점검은 단계 4에서
//     별도 비공개 함수 materialSweepTest로 만들었다(계획서 결정 1-B, 파일 맨 아래). mode=sweep 등은 UNSUPPORTED_MODE.
//   - AI 키는 Secret ai-deepseek-api-key → 환경변수 DEEPSEEK_API_KEY(배포 시 --set-secrets).
//   - 오류 코드: FORBIDDEN, MISSING_FIELDS, AI_FAILED(쓰기 전 실패), LOCK_TIMEOUT,
//     SERVER_ERROR(500). 화면은 AI_FAILED·LOCK_TIMEOUT·5xx·연결 실패일 때만 Apps Script로 넘긴다.
//   - 로그: 요청마다 [suggest] {JSON} 1줄. AI 키·프롬프트 전문·AI 응답 전문은 남기지 않는다.
// ─────────────────────────────────────────────────────────────────────────────
const materialSuggest = require('./lib/materialSuggest');

// 최소 권한 원칙(다른 쓰기 함수와 동일): 이 함수 안에서만 쓰기 스코프 클라이언트를 만든다.
async function getRawMaterialWriteClient_() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth.getClient();
}

function suggestDeps_(writeClient) {
  const holderId = crypto.randomUUID();
  return {
    io: materialSuggest.makeSheetsIO(writeClient, SPREADSHEET_ID),
    lock: {
      // waitMs: 엔진이 요청 마감에 맞춰 줄인 잠금 대기(최대 10초)
      acquire: function (waitMs) { return acquireLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId, Object.assign({}, materialSuggest.RAW_LOCK_OPTS, { waitMs: waitMs || materialSuggest.RAW_LOCK_OPTS.waitMs })); },
      release: function () { return releaseLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId); }
    },
    ai: materialSuggest.makeAiCaller(process.env.AI_PROVIDER || 'DEEPSEEK', fetch, process.env),
    now: function () { return Date.now(); }
  };
}

// ═════════════ 2026-10-14 단계 3: 시트 편집 경로 mode=sheet (설계 2-2·2-5·2-6, 단계 3 계획서) ═════════════
// 호출자: Apps Script onEditInstallable → dispatchSheetSuggest_ (헤더 X-Suggest-Proxy-Token)
// 요청: { mode:'sheet', rows:[{ itemId(A열, 없으면 ''), rowNumber, itemName(C열), reason:'fill_empty'|'single_edit' }] }
// 응답: { ok:true, results:[{ itemId, rowNumber, status, why?, materials? }] }
//   status: written | stale(재확인에서 쓰지 않음) | busy(다른 처리 중) | ai_failed | lock_timeout(원자재마스터 잠금)
//           | write_lock_timeout(품목 쓰기 잠금) | deferred(행 수·시간 한도 — 15분 점검이 채움) | error
// 행마다 [suggest] 로그 1줄(reqId로 같은 요청끼리 묶임). AI 키·비밀값·프롬프트 전문은 남기지 않는다.
const rowClaim = require('./lib/rowClaim');

// 프록시 비밀값 비교. 길이가 달라도 비교 시간이 같도록 SHA-256끼리 timingSafeEqual.
// 반환: 'ok' | 'not_configured'(이 함수에 Secret이 연결 안 됨) | 'bad'
function checkProxyToken_(req) {
  const expected = String(process.env.SUGGEST_PROXY_TOKEN || '');
  if (!expected) return 'not_configured';
  const got = String((req.headers && req.headers['x-suggest-proxy-token']) || '');
  if (!got) return 'bad';
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b) ? 'ok' : 'bad';
}

async function sheetSuggestAction_(req, res, t0) {
  const reqId = crypto.randomUUID().slice(0, 8);
  const provider = String(process.env.AI_PROVIDER || 'DEEPSEEK').toUpperCase();
  const tok = checkProxyToken_(req);
  if (tok !== 'ok') {
    const code = tok === 'not_configured' ? 503 : 401;
    const error = tok === 'not_configured' ? 'PROXY_NOT_CONFIGURED' : 'UNAUTHORIZED';
    console.log('[suggest] ' + JSON.stringify({ mode: 'sheet', source: 'cloud-run', reqId: reqId, ok: false, error: error, totalMs: Date.now() - t0 }));
    res.status(code).json({ ok: false, error: error, serverMs: Date.now() - t0 });
    return;
  }
  const body = req.body || {};
  const norm = materialSuggest.normalizeSheetRows(body.rows);
  if (norm.rows.length === 0) {
    // 행 없음 = 연결 확인(Apps Script stage3CheckProxy)
    console.log('[suggest] ' + JSON.stringify({ mode: 'sheet', source: 'cloud-run', reqId: reqId, rows: 0, invalid: norm.invalid.length, ok: true, totalMs: Date.now() - t0 }));
    res.status(200).json({ ok: true, results: [], serverMs: Date.now() - t0 });
    return;
  }

  const readClient = await getSheetsClient();
  const vr = await batchGetValues(readClient, SPREADSHEET_ID, [POLL_SETTINGS_RANGE], { unformatted: true });
  const opts = materialSuggest.readOptions(parseSettings((vr[0] && vr[0].values) || []));
  const deadlineMs = t0 + materialSuggest.REQUEST_BUDGET_MS; // 앱과 같은 50초(Apps Script 대기 약 60초 안)
  opts.deadlineMs = deadlineMs;
  const writeClient = await getRawMaterialWriteClient_();
  const ctx = { reqId: reqId, provider: provider, opts: opts, deadlineMs: deadlineMs, writeClient: writeClient,
    itemIO: materialSuggest.makeItemSheetIO(writeClient, SPREADSHEET_ID) };

  const work = norm.rows.slice(0, materialSuggest.SHEET_MAX_ROWS);
  const over = norm.rows.slice(materialSuggest.SHEET_MAX_ROWS);
  // [검증 포인트 2] 행마다 sheetRowProcess_가 따로 돈다: 행 처리권(문서 키 = 그 행), 원자재마스터 잠금 holder
  // (suggestDeps_가 행마다 새 UUID) 모두 행별로 독립. 동시 실행은 최대 SHEET_CONCURRENCY(5)개.
  const results = await materialSuggest.runPool(work, materialSuggest.SHEET_CONCURRENCY, function (row) {
    return sheetRowProcess_(ctx, row).catch(function (err) {
      const r = { itemId: row.itemId, rowNumber: row.rowNumber, status: 'error' };
      console.error('[suggest] ' + JSON.stringify({ mode: 'sheet', source: 'cloud-run', reqId: reqId, itemId: row.itemId, rowNumber: row.rowNumber,
        itemName: row.itemName.slice(0, 100), reason: row.reason, ok: false, error: 'SERVER_ERROR', detail: String((err && err.message) || err).slice(0, 300) }));
      return r;
    });
  });
  over.forEach(function (row) {
    console.log('[suggest] ' + JSON.stringify({ mode: 'sheet', source: 'cloud-run', reqId: reqId, itemId: row.itemId, rowNumber: row.rowNumber,
      itemName: row.itemName.slice(0, 100), reason: row.reason, sheetWrite: 'deferred', why: 'ROW_LIMIT', ok: false }));
    results.push({ itemId: row.itemId, rowNumber: row.rowNumber, status: 'deferred', why: 'ROW_LIMIT' });
  });
  res.status(200).json({ ok: true, results: results, serverMs: Date.now() - t0 });
}

// 행 1개: 처리권 → 추천(AI + 원자재마스터, 단계 1 엔진 그대로) → 쓰기(writeSheetRowResult_) → 처리권 해제
async function sheetRowProcess_(ctx, row) {
  const rowT0 = Date.now();
  // 2026-10-15 단계 4: 15분 점검(materialSweepTest)도 이 함수를 그대로 쓴다. 로그의 mode만 ctx.mode('sweep')로 표기(시트 경로는 그대로 'sheet').
  const log = { mode: ctx.mode || 'sheet', source: 'cloud-run', reqId: ctx.reqId, itemId: row.itemId, rowNumber: row.rowNumber,
    itemName: row.itemName.slice(0, 100), reason: row.reason, provider: ctx.provider };
  const result = { itemId: row.itemId, rowNumber: row.rowNumber };
  function finish(status, why) {
    result.status = status;
    if (why) result.why = why;
    log.sheetWrite = status;
    if (why) log.why = why;
    log.ok = status === 'written';
    log.totalMs = Date.now() - rowT0;
    console.log('[suggest] ' + JSON.stringify(log));
    return result;
  }
  if (Date.now() > ctx.deadlineMs - materialSuggest.SHEET_MIN_START_MS) return finish('deferred', 'TIME_LIMIT');

  const key = rowClaim.claimKey(row);
  const holder = crypto.randomUUID();
  // 사람이 품목명을 직접 고친 행(single_edit)은 처리권을 넘겨받고, 빈 F 채우기(fill_empty)는 비어 있을 때만 잡는다.
  const c = await rowClaim.claim(firestore, key, holder, row.reason === 'single_edit' ? 'take' : 'try', { reason: row.reason, itemName: row.itemName });
  log.claim = c.ok ? (c.tookOver ? 'took_over' : 'acquired') : 'busy';
  if (!c.ok) return finish('busy', 'CLAIMED_BY_OTHER');
  try {
    const opts = Object.assign({}, ctx.opts);
    const r = await materialSuggest.suggestForItemName(suggestDeps_(ctx.writeClient), row.itemName, opts, log);
    if (!r.ok) { log.error = r.error; return finish(r.error === 'LOCK_TIMEOUT' ? 'lock_timeout' : 'ai_failed', r.error); }
    result.materials = r.materials;
    const w = await writeSheetRowResult_(ctx, row, key, holder, r.materials, log);
    return finish(w.status, w.why);
  } finally {
    await rowClaim.release(firestore, key, holder);
  }
}

// [검증 포인트 1] 쓰기 직전 재확인과 쓰기의 순서. 아래 ①~⑤는 품목 쓰기 잠금(앱 품목 저장 upsertItemAction_과
// 같은 UPSERT_LOCK_NAME) 안에서 이 순서로만 일어난다. 다른 시트 경로 요청·앱 저장도 같은 잠금을 잡아야 F를
// 쓸 수 있으므로, ①~⑤ 사이에 다른 쓰기가 끼어들지 못한다.
//   ① 처리권이 아직 내 것인가(rowClaim.isMine) — 사람이 품목명을 다시 고쳐 새 요청이 넘겨받았으면 false → stale(CLAIM_LOST)
//   ② 품목마스터를 지금 다시 읽음
//   ③ 행 찾기(locateItemRow: A 1개 일치 / A 없으면 같은 행 번호의 A가 여전히 빈칸) — 실패 → stale
//   ④ C가 요청 당시 품목명과 같은가, fill_empty면 F가 아직 빈칸인가(decideSheetWrite) — 실패 → stale
//   ⑤ F 쓰기(+ 바뀌었으면 I) — 요청 1번(values:batchUpdate)
// 넘겨받은 새 요청은 AI를 거쳐 나중에 같은 잠금을 잡고 쓰므로, 어떤 순서로 끝나든 마지막에 남는 F는 새 품목명 기준이다.
async function writeSheetRowResult_(ctx, row, key, holder, materials, log) {
  const lockHolder = crypto.randomUUID();
  const waitMs = Math.max(1000, Math.min(UPSERT_LOCK_WAIT_MS, ctx.deadlineMs - Date.now()));
  const w0 = Date.now();
  const got = await acquireLock(firestore, UPSERT_LOCK_NAME, lockHolder, { waitMs: waitMs, staleMs: UPSERT_LOCK_STALE_MS, pollMs: UPSERT_LOCK_POLL_MS });
  log.itemLockMs = Date.now() - w0;
  if (!got) return { status: 'write_lock_timeout' };
  try {
    if (!(await rowClaim.isMine(firestore, key, holder))) return { status: 'stale', why: 'CLAIM_LOST' };          // ①
    const itemRows = await ctx.itemIO.readItemRows();                                                              // ②
    const loc = materialSuggest.locateItemRow(itemRows, row);                                                      // ③
    if (!loc.ok) { if (loc.rows) log.duplicateRows = loc.rows; return { status: 'stale', why: loc.why }; }
    const d = materialSuggest.decideSheetWrite(loc.values, row, materials);                                        // ④
    if (!d.write) return { status: 'stale', why: d.why };
    const iSerial = d.iUpdate ? msToSheetSerialForItem_(Date.now()) : null;
    await ctx.itemIO.writeFI(loc.sheetRow, d.newF, iSerial);                                                       // ⑤
    log.sheetRow = loc.sheetRow;
    log.iUpdated = d.iUpdate;
    if (d.iUpdate) {
      try { await ctx.itemIO.formatICell(loc.sheetRow); } catch (fmtErr) { log.formatError = String((fmtErr && fmtErr.message) || fmtErr).slice(0, 200); }
    }
    return { status: 'written' };
  } finally {
    await releaseLock(firestore, UPSERT_LOCK_NAME, lockHolder);
  }
}

exports.suggestMaterialsTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  const body = req.body || {};
  const mode = String(body.mode || 'app');
  const itemName = body.itemName;
  const log = {
    mode: mode, source: 'cloud-run',
    itemName: String(itemName === undefined || itemName === null ? '' : itemName).slice(0, 100),
    provider: String(process.env.AI_PROVIDER || 'DEEPSEEK').toUpperCase()
  };
  try {
    // 2026-10-14 단계 3: 시트 편집 경로(Apps Script onEditInstallable → 여기). 앱 경로(mode=app) 코드는 아래 그대로.
    if (mode === 'sheet') { await sheetSuggestAction_(req, res, t0); return; }
    if (mode !== 'app') {
      log.error = 'UNSUPPORTED_MODE';
      console.log('[suggest] ' + JSON.stringify(log));
      res.status(400).json({ ok: false, error: 'UNSUPPORTED_MODE', serverMs: Date.now() - t0 });
      return;
    }
    const auth = await authenticateSession(firestore, body.sessionToken);
    if (!auth.ok) {
      log.error = auth.error;
      console.log('[suggest] ' + JSON.stringify(log));
      res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth));
      return;
    }
    log.email = auth.email;

    const client = await getSheetsClient();
    const valueRanges = await batchGetValues(client, SPREADSHEET_ID, [POLL_USER_RANGE, POLL_SETTINGS_RANGE], { unformatted: true });
    const allUsers = rowsToUsers((valueRanges[0] && valueRanges[0].values) || []);
    const settings = parseSettings((valueRanges[1] && valueRanges[1].values) || []);
    const viewer = allUsers.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === String(auth.email).trim().toLowerCase();
    });
    if (!viewer) {
      log.error = 'USER_NOT_FOUND';
      console.log('[suggest] ' + JSON.stringify(log));
      res.status(200).json({ ok: false, error: 'USER_NOT_FOUND', serverMs: Date.now() - t0 });
      return;
    }

    const opts = materialSuggest.readOptions(settings);
    // 2026-10-13: 요청 전체 마감 = 요청 시작 + 50초(앱 60초 대기 안에 응답하기 위함, lib 주석 참고)
    opts.deadlineMs = t0 + materialSuggest.REQUEST_BUDGET_MS;
    log.aiTimeoutSec = opts.aiTimeoutSec;
    log.aiAttempts = opts.aiAttempts;

    // 같은 요청 번호로 다시 와도 AI·원자재마스터 추가를 두 번 하지 않는다(설계 2-1)
    const idemKey = body.idempotencyKey ? 'suggest_' + body.idempotencyKey : null;
    const result = await withIdempotency(firestore, idemKey, 'suggestMaterials', async function () {
      // Code.gs handleSuggestMaterials_와 같은 순서: 역할 → 품목명
      if (viewer.role !== '팀장') return { ok: false, error: 'FORBIDDEN' };
      if (!itemName) return { ok: false, error: 'MISSING_FIELDS' };
      const writeClient = await getRawMaterialWriteClient_();
      return materialSuggest.suggestForItemName(suggestDeps_(writeClient), String(itemName), opts, log);
    });

    log.ok = !!result.ok;
    if (!result.ok) log.error = result.error;
    log.totalMs = Date.now() - t0;
    console.log('[suggest] ' + JSON.stringify(log));
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0 }, result));
  } catch (err) {
    log.ok = false;
    log.error = 'SERVER_ERROR';
    log.detail = String((err && err.message) || err).slice(0, 300);
    log.totalMs = Date.now() - t0;
    console.error('[suggest] ' + JSON.stringify(log));
    res.status(500).json({ ok: false, error: 'SERVER_ERROR', serverMs: Date.now() - t0 });
  }
};

// ═════════════ 2026-10-15 단계 4: 15분 점검 materialSweepTest (설계 2-3·3-2, 단계 4 계획서 결정 1-B) ═════════════
// 호출자: dispatchBatchTest(Cloud Scheduler dispatch-batch-5min, 5분마다)가 lib/dispatch.js planTargets에서 5분 칸 3개에
//   1번(slot 0·3·6·9 = 매시 2·17·32·47분, 서울)만 부른다(2026-11-09부터 — 그 전엔 Cloud Scheduler material-sweep-15m이 직접 불렀음).
//   비공개 함수(--no-allow-unauthenticated)라 호출자 확인은 Google이 한다(issueMailBatchTest와 같은 방식). 함수 안에서 따로 비밀값을 보지 않는다.
// 2026-12-21 시황 리포트 2-다: 품목 쪽이 끝난 뒤 남은 시간 안에서 원자재마스터 H가 빈칸·"AI 실패"인 줄의 기초 원료(F·G·H)를
//   별도로 최대 N줄(같은 설정 '원자재점검1회처리한도') 채운다 — 아래 runBaseSweep_. 실패 횟수는 baseMaterialSweepFails에 따로 센다.
// 2026-12-22 시황 리포트 2-마: 그 다음 남은 시간 안에서 원자재마스터 I열 「시세」(같은 이름은 AI 없이, 나머지는 AI 최대 N줄) — runPriceSweep_.
// 하는 일: 품목마스터에서 "A·B·C가 있고 F가 빈" 행을 골라 F(+I)를 채운다. 행 1개 처리는 단계 3 시트 경로와
//   같은 함수(sheetRowProcess_: 처리권 try → 엔진 → 품목 쓰기 잠금 안에서 재확인·쓰기, fill_empty 규칙)를 그대로 쓴다.
//   → 시트 편집 경로가 같은 행을 처리 중이면 busy로 건너뛰고(부록 E-4 겹침 해소), 그 사이 F가 채워졌으면 stale로 안 쓴다.
// 한도: 1회 최대 N행(설정 '원자재점검1회처리한도', 기본 10) 또는 4분(먼저 닿는 쪽). 남은 행은 다음 회차.
//       같은 행이 하루 N번(설정 '원자재추천일일실패한도', 기본 3) 실패하면 그날(서울 날짜)은 건너뜀(AI 비용 제한, 설계 3-2).
// 기록: Firestore sweepRuns/material = 회차 겹침 방지 표시 + 마지막 회차 요약(lastRun)
//       sweepRuns/material_{서울시각}_{runId} = 처리한 행이 있던 회차만 1건씩
//       materialSweepFails/{날짜}_{행키} = 그날 실패 횟수
//       로그: 행마다 [suggest] mode=sweep 1줄, 회차마다 [sweep] 1줄. AI 키·프롬프트 전문은 남기지 않는다.
// 시험: 요청 본문 { "dryRun": true } → 대상 행 목록만 돌려줌(AI·시트 쓰기·Firestore 기록 없음).
const SWEEP_RUNS = 'sweepRuns';
const SWEEP_RUN_DOC = 'material';
const SWEEP_FAILS = 'materialSweepFails';

// 회차 겹침 방지: 이전 회차가 아직 도는 중(6분 이내)이면 이번 회차는 건너뜀.
async function acquireSweepRun_(runId, nowMs) {
  const ref = firestore.collection(SWEEP_RUNS).doc(SWEEP_RUN_DOC);
  return firestore.runTransaction(async function (tx) {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : {};
    if (d.running && nowMs - Number(d.startedAtMs || 0) < materialSuggest.SWEEP_RUN_STALE_MS) {
      return { ok: false, runningRunId: d.runId || null, runningSinceMs: Number(d.startedAtMs || 0) };
    }
    tx.set(ref, Object.assign({}, d, { running: true, runId: runId, startedAtMs: nowMs }));
    return { ok: true };
  });
}

// 내 회차 표시일 때만 끝 표시 + 마지막 회차 요약 저장(다른 회차가 이미 넘겨받았으면 건드리지 않음).
async function finishSweepRun_(runId, summary) {
  const ref = firestore.collection(SWEEP_RUNS).doc(SWEEP_RUN_DOC);
  await firestore.runTransaction(async function (tx) {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : {};
    if (d.runId !== runId) return;
    tx.set(ref, Object.assign({}, d, { running: false, finishedAtMs: Date.now(), lastRun: summary }));
  });
}

// 오늘 실패 횟수 +1 (행 하나에 한 문서)
async function recordSweepFailure_(dateStr, key, row, status, why) {
  const ref = firestore.collection(SWEEP_FAILS).doc(materialSuggest.sweepFailDocId(dateStr, key));
  await firestore.runTransaction(async function (tx) {
    const snap = await tx.get(ref);
    const prev = snap.exists ? Number(snap.data().count || 0) : 0;
    // 2026-12-21: firstAtMs(그날 첫 실패 시각) 추가 — Apps Script 하루 요약 메일(mpAiFailDigest_)이 "하루 넘게"를 가릴 때 씀
    const firstAtMs = (snap.exists && Number(snap.data().firstAtMs)) || Date.now();
    tx.set(ref, { date: dateStr, key: key, itemId: row.itemId, rowNumber: row.rowNumber, itemName: row.itemName.slice(0, 100),
      count: prev + 1, firstAtMs: firstAtMs, lastStatus: status, lastWhy: why || null, updatedAtMs: Date.now() });
  });
}

function kstStamp_(ms) { return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-'); }

// ───── 2026-12-21 시황 리포트 2-다: 원자재마스터 기초 원료(F·G·H) — 15분 점검의 두 번째 부분 ─────
// 규칙(설계서 v1.9 §6-2): 대상 = 코드 있음·D=활성·H가 빈칸 또는 "AI 실패". 후보 = 「시황-출처」 사용=Y 원자재명.
//   AI 호출 중에는 잠금 없음 → 쓸 때만 원자재마스터 공용 잠금(writeLocks/rawMaterialMaster — 앱·Apps Script와 같은 것) 안에서
//   A1:H를 다시 읽어 같은 코드·같은 이름·H가 여전히 빈칸/AI 실패인 줄에만 F·G·H를 쓴다(그 사이 사람이 고쳤으면 stale).
//   실패(ai_failed·lock_timeout·error)는 baseMaterialSweepFails/{서울날짜}_{원자재코드}에 센다(하루 한도 = '원자재추천일일실패한도').
// 범위 이름은 batchGetValues 규칙대로 미리 encodeURIComponent(POLL_SETTINGS_RANGE와 같음).
const baseMaterial = require('./lib/baseMaterial');
const BASE_RAW_RANGE = encodeURIComponent('원자재마스터!A1:H');
const BASE_SRC_RANGE = encodeURIComponent('시황-출처!A2:M');

// 회차 요약(sum.base)에 넣을 값에서 undefined를 뺀다 — Firestore는 undefined 값을 거부한다(2026-12-21 운영에서 확인:
// finishSweepRun_의 lastRun 저장이 "Cannot use undefined as a Firestore value (lastRun.base.skipped)"로 실패).
function compactBase_(o) {
  const r = {};
  Object.keys(o).forEach(function (k) { if (o[k] !== undefined) r[k] = o[k]; });
  return r;
}

async function readBaseSheets_(client) {
  const vr = await batchGetValues(client, SPREADSHEET_ID, [BASE_RAW_RANGE, BASE_SRC_RANGE], { unformatted: true });
  const raw = (vr[0] && vr[0].values) || [];
  const head = raw[0] || [];
  const headerOk = String(head[5] || '').trim() === baseMaterial.BASE_HEAD[0] && String(head[6] || '').trim() === baseMaterial.BASE_HEAD[1]
    && String(head[7] || '').trim() === baseMaterial.BASE_HEAD[2];
  return { headerOk: headerOk, rows: raw.slice(1), candidates: baseMaterial.baseCandidates((vr[1] && vr[1].values) || []) };
}

// 대상·한도 계산(읽기만). 머리글(F1~H1)이 아직 없으면 = 편집기 도구 mpFillBaseMaterials를 아직 안 돌린 것 → 아무것도 안 함.
async function planBaseSweep_(client, today, sweepOpts) {
  const sh = await readBaseSheets_(client);
  if (!sh.headerOk) return { skipped: 'NO_HEADER' };
  if (!sh.candidates.length) return { skipped: 'NO_CANDIDATES' };
  const targets = baseMaterial.pickBaseTargets(sh.rows);
  const failCounts = {};
  for (const row of targets.slice(0, materialSuggest.SWEEP_FAIL_LOOKUP_MAX)) {
    const snap = await firestore.collection(baseMaterial.BASE_FAIL_COLLECTION).doc(baseMaterial.baseFailDocId(today, row.code)).get();
    if (snap.exists) failCounts[row.code] = Number(snap.data().count || 0);
  }
  const plan = materialSuggest.planSweepBatch(targets, failCounts, sweepOpts, baseMaterial.baseFailKey);
  return { candidates: sh.candidates, targets: targets, plan: plan };
}

async function recordBaseFailure_(dateStr, row, status, why) {
  const ref = firestore.collection(baseMaterial.BASE_FAIL_COLLECTION).doc(baseMaterial.baseFailDocId(dateStr, row.code));
  await firestore.runTransaction(async function (tx) {
    const snap = await tx.get(ref);
    const prev = snap.exists ? Number(snap.data().count || 0) : 0;
    const firstAtMs = (snap.exists && Number(snap.data().firstAtMs)) || Date.now();
    tx.set(ref, { date: dateStr, code: row.code, rowNumber: row.rowNumber, name: String(row.name).slice(0, 100),
      count: prev + 1, firstAtMs: firstAtMs, lastStatus: status, lastWhy: why || null, updatedAtMs: Date.now() });
  });
}

// 반환: 회차 요약에 넣을 { targets, batch, skippedFailLimit, remaining, counts, rows } 또는 { skipped }
async function runBaseSweep_(c) {
  if (Date.now() > c.deadlineMs - baseMaterial.BASE_MIN_START_MS) return { skipped: 'NO_TIME' };
  const pb = await planBaseSweep_(c.readClient, c.today, c.sweepOpts);
  if (pb.skipped) return { skipped: pb.skipped };
  const out = { targets: pb.targets.length, batch: pb.plan.batch.length, skippedFailLimit: pb.plan.skippedFailLimit.length, remaining: pb.plan.remaining };
  if (!pb.plan.batch.length) { out.counts = {}; out.rows = []; return out; }

  // 1) AI (잠금 없음, 동시 3개)
  const answers = await materialSuggest.runPool(pb.plan.batch, materialSuggest.SWEEP_CONCURRENCY, async function (row) {
    const left = c.deadlineMs - Date.now() - baseMaterial.BASE_WRITE_RESERVE_MS;
    if (left < 5000) return { row: row, status: 'deferred' };
    const r = await c.ai(baseMaterial.basePrompt(row.name, pb.candidates), Math.min(c.opts.aiTimeoutSec * 1000, left));
    const parsed = r && r.text ? baseMaterial.parseBaseAnswer(r.text, row.name, pb.candidates) : { ok: false, why: (r && r.error) || 'EMPTY' };
    return { row: row, parsed: parsed, status: parsed.ok ? 'answered' : 'ai_failed', why: parsed.ok ? null : parsed.why };
  });

  // 2) 쓰기: 공용 잠금 안에서 다시 읽고 확인한 줄만
  const toWrite = answers.filter(function (a) { return a.status === 'answered' || a.status === 'ai_failed'; });
  if (toWrite.length) {
    const holderId = crypto.randomUUID();
    const got = await acquireLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId, materialSuggest.RAW_LOCK_OPTS);
    if (!got) {
      toWrite.forEach(function (a) { a.status = 'lock_timeout'; a.why = 'RAW_LOCK'; });
    } else {
      try {
        const now = await readBaseSheets_(c.readClient);
        const data = [];
        toWrite.forEach(function (a) {
          const idx = now.rows.findIndex(function (r) { return String((r || [])[0] || '').trim() === a.row.code; });
          const cur = idx >= 0 ? now.rows[idx] : null;
          if (!cur || String(cur[1] || '').trim() !== a.row.name || String(cur[3] || '').trim() !== '활성' || !baseMaterial.isBaseTargetStatus(cur[7])) {
            a.status = 'stale'; a.why = !cur ? 'ROW_GONE' : 'CHANGED'; return;
          }
          const vals = baseMaterial.baseWriteValues(a.parsed);
          const sheetRow = idx + 2;
          if (a.status === 'ai_failed' && String(cur[7] || '').trim() === baseMaterial.BASE_STATUS.FAILED && !String(cur[5] || '').trim() && !String(cur[6] || '').trim()) {
            return; // 이미 "AI 실패" 그대로 — 쓸 것 없음(실패 횟수만 셈)
          }
          data.push({ range: '원자재마스터!F' + sheetRow + ':H' + sheetRow, values: [vals] });
          if (a.status === 'answered') { a.status = a.parsed.status === baseMaterial.BASE_STATUS.SUGGESTED ? 'written' : 'none'; }
        });
        if (data.length) {
          await c.writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values:batchUpdate',
            method: 'POST', data: { valueInputOption: 'RAW', data: data } });
        }
      } catch (err) {
        // 쓰기 실패: 이번에 쓰려던 줄은 모두 error로 두고 실패 횟수에 센다(하루 한도로 AI 비용이 계속 들지 않게)
        const why = String((err && err.message) || err).slice(0, 200);
        toWrite.forEach(function (a) { if (a.status !== 'stale') { a.status = 'error'; a.why = why; } });
        console.error('[sweep] 기초 원료 쓰기 실패: ' + why);
      } finally {
        try { await releaseLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId); } catch (re) { console.error('[sweep] 원자재마스터 잠금 풀기 실패(30초 뒤 자동 만료): ' + re); }
      }
    }
  }

  // 3) 실패 횟수
  for (const a of answers) {
    if (!materialSuggest.isSweepFailure(a.status)) continue;
    try { await recordBaseFailure_(c.today, a.row, a.status, a.why); }
    catch (fe) { console.error('[sweep] 기초 원료 실패 횟수 기록 실패(무시): ' + fe); }
  }
  out.counts = materialSuggest.summarizeSweep(answers);
  out.rows = answers.map(function (a) { return { code: a.row.code, rowNumber: a.row.rowNumber, status: a.status, why: a.why || null }; });
  return out;
}

// ───── 2026-12-22 시황 리포트 2-마: 원자재마스터 I열 「시세」 — 15분 점검의 세 번째 부분 (lib/priceName.js, 설계서 v1.11 §6-5) ─────
// 대상 = 코드 있음·D=활성·I가 빈칸 또는 "AI 실패". ① 같은 이름이 「시황-출처」에 있으면 AI 없이 그 이름(한 회차에 모두)
//   ② 없으면 AI(최대 N줄 — 같은 설정 '원자재점검1회처리한도', 하루 실패 한도도 같은 설정). 쓰기·잠금·다시 읽기 확인은 기초 원료와 같은 방식,
//   F·G·H는 건드리지 않는다. I1이 빈칸이면 처음 쓸 때 "시세"를 함께 쓰고, I1에 다른 글자가 있으면 아무것도 안 함(NO_HEADER).
//   실패 횟수는 baseMaterialSweepFails/{서울날짜}_{원자재코드}_price (새 컬렉션 없음 — 문서의 code 칸에도 _price가 붙음).
//   (기록 12/22) 회차마다 원자재마스터를 A1:H(기초 원료)·A1:I(시세) 두 번, 시황-출처 A2:M도 두 번 읽는다 — 기능 문제 없음.
//   나중에 readBaseSheets_가 A1:I를 읽어 두 부분이 같이 쓰게 하면 줄일 수 있다(설계서 6-5 메모).
const priceName = require('./lib/priceName');
const PRICE_RAW_RANGE = encodeURIComponent('원자재마스터!A1:I');

async function readPriceSheets_(client) {
  const vr = await batchGetValues(client, SPREADSHEET_ID, [PRICE_RAW_RANGE, BASE_SRC_RANGE], { unformatted: true });
  const raw = (vr[0] && vr[0].values) || [];
  const head = String((raw[0] || [])[8] || '').trim();
  return { head: head, headerOk: head === '' || head === priceName.PRICE_HEAD, rows: raw.slice(1), names: priceName.priceNames((vr[1] && vr[1].values) || []) };
}

async function planPriceSweep_(client, today, sweepOpts) {
  const sh = await readPriceSheets_(client);
  if (!sh.headerOk) return { skipped: 'NO_HEADER' };
  if (!sh.names.candidates.length) return { skipped: 'NO_CANDIDATES' };
  const targets = priceName.pickPriceTargets(sh.rows, sh.names);
  const direct = targets.filter(function (t) { return !!t.direct; });
  const aiTargets = targets.filter(function (t) { return !t.direct; });
  const failCounts = {};
  for (const row of aiTargets.slice(0, materialSuggest.SWEEP_FAIL_LOOKUP_MAX)) {
    const k = priceName.priceFailKey(row);
    const snap = await firestore.collection(baseMaterial.BASE_FAIL_COLLECTION).doc(baseMaterial.baseFailDocId(today, k)).get();
    if (snap.exists) failCounts[k] = Number(snap.data().count || 0);
  }
  const plan = materialSuggest.planSweepBatch(aiTargets, failCounts, sweepOpts, priceName.priceFailKey);
  return { names: sh.names, targets: targets, direct: direct, plan: plan };
}

// 반환: 회차 요약에 넣을 { targets, direct, batch, skippedFailLimit, remaining, counts, rows } 또는 { skipped }
async function runPriceSweep_(c) {
  if (Date.now() > c.deadlineMs - baseMaterial.BASE_MIN_START_MS) return { skipped: 'NO_TIME' };
  const pp = await planPriceSweep_(c.readClient, c.today, c.sweepOpts);
  if (pp.skipped) return { skipped: pp.skipped };
  const out = { targets: pp.targets.length, direct: pp.direct.length, batch: pp.plan.batch.length,
    skippedFailLimit: pp.plan.skippedFailLimit.length, remaining: pp.plan.remaining };
  if (!pp.direct.length && !pp.plan.batch.length) { out.counts = {}; out.rows = []; return out; }

  // 1) AI (잠금 없음, 동시 3개) — 같은 이름이 있는 줄은 묻지 않음
  const answers = await materialSuggest.runPool(pp.plan.batch, materialSuggest.SWEEP_CONCURRENCY, async function (row) {
    const left = c.deadlineMs - Date.now() - baseMaterial.BASE_WRITE_RESERVE_MS;
    if (left < 5000) return { row: row, status: 'deferred' };
    const r = await c.ai(priceName.pricePrompt(row.name, pp.names.candidates), Math.min(c.opts.aiTimeoutSec * 1000, left));
    const parsed = r && r.text ? priceName.parsePriceAnswer(r.text, pp.names.candidates) : { ok: false, why: (r && r.error) || 'EMPTY' };
    return { row: row, parsed: parsed, status: parsed.ok ? 'answered' : 'ai_failed', why: parsed.ok ? null : parsed.why };
  });
  const all = pp.direct.map(function (row) { return { row: row, status: 'direct' }; }).concat(answers);

  // 2) 쓰기: 공용 잠금 안에서 다시 읽고 확인한 줄만(I열 한 칸씩)
  const toWrite = all.filter(function (a) { return a.status === 'direct' || a.status === 'answered' || a.status === 'ai_failed'; });
  if (toWrite.length) {
    const holderId = crypto.randomUUID();
    const got = await acquireLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId, materialSuggest.RAW_LOCK_OPTS);
    if (!got) {
      toWrite.forEach(function (a) { a.status = 'lock_timeout'; a.why = 'RAW_LOCK'; });
    } else {
      try {
        const now = await readPriceSheets_(c.readClient);
        if (!now.headerOk) throw new Error('NO_HEADER');
        const data = [];
        toWrite.forEach(function (a) {
          const idx = now.rows.findIndex(function (r) { return String((r || [])[0] || '').trim() === a.row.code; });
          const cur = idx >= 0 ? now.rows[idx] : null;
          if (!cur || String(cur[1] || '').trim() !== a.row.name || String(cur[3] || '').trim() !== '활성' || !priceName.isPriceTargetValue(cur[8])) {
            a.status = 'stale'; a.why = !cur ? 'ROW_GONE' : 'CHANGED'; return;
          }
          if (a.status === 'ai_failed' && String(cur[8] || '').trim() === priceName.PRICE_FAILED) return; // 이미 "AI 실패" — 실패 횟수만 셈
          const v = a.status === 'direct' ? a.row.direct : priceName.priceWriteValue(a.parsed);
          data.push({ range: '원자재마스터!I' + (idx + 2), values: [[v]] });
          if (a.status === 'answered') a.status = a.parsed.prices.length ? 'written' : 'none';
        });
        if (data.length && now.head === '') data.unshift({ range: '원자재마스터!I1', values: [[priceName.PRICE_HEAD]] });
        if (data.length) {
          await c.writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values:batchUpdate',
            method: 'POST', data: { valueInputOption: 'RAW', data: data } });
        }
      } catch (err) {
        const why = String((err && err.message) || err).slice(0, 200);
        toWrite.forEach(function (a) { if (a.status !== 'stale') { a.status = 'error'; a.why = why; } });
        console.error('[sweep] 시세 칸 쓰기 실패: ' + why);
      } finally {
        try { await releaseLock(firestore, materialSuggest.RAW_LOCK_NAME, holderId); } catch (re) { console.error('[sweep] 원자재마스터 잠금 풀기 실패(30초 뒤 자동 만료): ' + re); }
      }
    }
  }

  // 3) 실패 횟수(AI로 물은 줄만 — 같은 이름 줄은 쓰기 실패여도 다음 회차에 AI 없이 다시 씀)
  for (const a of answers) {
    if (!materialSuggest.isSweepFailure(a.status)) continue;
    try { await recordBaseFailure_(c.today, Object.assign({}, a.row, { code: priceName.priceFailKey(a.row) }), a.status, a.why); }
    catch (fe) { console.error('[sweep] 시세 칸 실패 횟수 기록 실패(무시): ' + fe); }
  }
  out.counts = materialSuggest.summarizeSweep(all);
  out.rows = all.map(function (a) { return { code: a.row.code, rowNumber: a.row.rowNumber, status: a.status, why: a.why || null }; });
  return out;
}

exports.materialSweepTest = async (req, res) => {
  const t0 = Date.now();
  const runId = crypto.randomUUID().slice(0, 8);
  const body = req.body || {};
  const dryRun = body.dryRun === true;
  const provider = String(process.env.AI_PROVIDER || 'DEEPSEEK').toUpperCase();
  const sum = { runId: runId, dryRun: dryRun, startedAt: kstStamp_(t0) };
  let acquired = false;
  try {
    if (!dryRun) {
      const g = await acquireSweepRun_(runId, t0);
      if (!g.ok) {
        Object.assign(sum, { skipped: true, reason: 'ALREADY_RUNNING', runningRunId: g.runningRunId, totalMs: Date.now() - t0 });
        console.log('[sweep] ' + JSON.stringify(sum));
        res.status(200).json(Object.assign({ ok: true }, sum));
        return;
      }
      acquired = true;
    }

    const readClient = await getSheetsClient();
    const vr = await batchGetValues(readClient, SPREADSHEET_ID, [POLL_SETTINGS_RANGE], { unformatted: true });
    const settings = parseSettings((vr[0] && vr[0].values) || []);
    const opts = materialSuggest.readOptions(settings);
    const sweepOpts = materialSuggest.readSweepOptions(settings);
    const deadlineMs = t0 + materialSuggest.SWEEP_BUDGET_MS;
    opts.deadlineMs = deadlineMs;
    const writeClient = await getRawMaterialWriteClient_();
    const itemIO = materialSuggest.makeItemSheetIO(writeClient, SPREADSHEET_ID);

    const targets = materialSuggest.pickSweepTargets(await itemIO.readItemRows());
    const today = materialSuggest.kstDateStr(t0);
    const failCounts = {};
    for (const row of targets.slice(0, materialSuggest.SWEEP_FAIL_LOOKUP_MAX)) {
      const key = rowClaim.claimKey(row);
      const snap = await firestore.collection(SWEEP_FAILS).doc(materialSuggest.sweepFailDocId(today, key)).get();
      if (snap.exists) failCounts[key] = Number(snap.data().count || 0);
    }
    const plan = materialSuggest.planSweepBatch(targets, failCounts, sweepOpts, rowClaim.claimKey);
    Object.assign(sum, { maxRows: sweepOpts.maxRows, dailyFailLimit: sweepOpts.dailyFailLimit, targets: targets.length,
      batch: plan.batch.length, skippedFailLimit: plan.skippedFailLimit.length, remaining: plan.remaining });

    if (dryRun) {
      // 2-다: 원자재마스터 기초 원료 대상도 목록만(읽기만). 실패해도 품목 쪽 시험 결과는 그대로 돌려줌.
      let baseDry;
      try {
        const pb = await planBaseSweep_(readClient, today, sweepOpts);
        baseDry = pb.skipped ? { skipped: pb.skipped } : { targets: pb.targets.length, batch: pb.plan.batch.length, skippedFailLimit: pb.plan.skippedFailLimit.length,
          remaining: pb.plan.remaining, rows: pb.plan.batch.map(function (r) { return { code: r.code, rowNumber: r.rowNumber, name: r.name }; }) };
      } catch (be) { baseDry = { error: String((be && be.message) || be).slice(0, 200) }; }
      sum.base = compactBase_({ skipped: baseDry.skipped, targets: baseDry.targets, batch: baseDry.batch, error: baseDry.error });
      // 2-마: 시세 칸(I열) 대상도 목록만(읽기만)
      let priceDry;
      try {
        const pp = await planPriceSweep_(readClient, today, sweepOpts);
        priceDry = pp.skipped ? { skipped: pp.skipped } : { targets: pp.targets.length, direct: pp.direct.length, batch: pp.plan.batch.length,
          skippedFailLimit: pp.plan.skippedFailLimit.length, remaining: pp.plan.remaining,
          rows: pp.direct.concat(pp.plan.batch).map(function (r) { return { code: r.code, rowNumber: r.rowNumber, name: r.name, direct: r.direct || null }; }) };
      } catch (pe) { priceDry = { error: String((pe && pe.message) || pe).slice(0, 200) }; }
      sum.price = compactBase_({ skipped: priceDry.skipped, targets: priceDry.targets, direct: priceDry.direct, batch: priceDry.batch, error: priceDry.error });
      sum.totalMs = Date.now() - t0;
      console.log('[sweep] ' + JSON.stringify(sum));
      res.status(200).json(Object.assign({ ok: true }, sum, {
        rows: plan.batch.map(function (r) { return { itemId: r.itemId, rowNumber: r.rowNumber, itemName: r.itemName }; }),
        skippedRows: plan.skippedFailLimit.map(function (r) { return { itemId: r.itemId, rowNumber: r.rowNumber, itemName: r.itemName }; }),
        base: baseDry,
        price: priceDry
      }));
      return;
    }

    const ctx = { mode: 'sweep', reqId: runId, provider: provider, opts: opts, deadlineMs: deadlineMs, writeClient: writeClient, itemIO: itemIO };
    const results = await materialSuggest.runPool(plan.batch, materialSuggest.SWEEP_CONCURRENCY, function (row) {
      return sheetRowProcess_(ctx, row).catch(function (err) {
        console.error('[suggest] ' + JSON.stringify({ mode: 'sweep', source: 'cloud-run', reqId: runId, itemId: row.itemId, rowNumber: row.rowNumber,
          itemName: row.itemName.slice(0, 100), reason: row.reason, ok: false, error: 'SERVER_ERROR', detail: String((err && err.message) || err).slice(0, 300) }));
        return { itemId: row.itemId, rowNumber: row.rowNumber, status: 'error' };
      });
    });
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (!materialSuggest.isSweepFailure(r.status)) continue;
      try { await recordSweepFailure_(today, rowClaim.claimKey(plan.batch[i]), plan.batch[i], r.status, r.why); }
      catch (fe) { console.error('[sweep] 실패 횟수 기록 실패(무시): ' + fe); }
    }
    sum.counts = materialSuggest.summarizeSweep(results);
    // 2-다: 품목 쪽이 끝난 뒤 남은 시간 안에서 원자재마스터 기초 원료(별도 최대 N줄). 여기서 오류가 나도 품목 쪽 결과는 그대로 둔다.
    let baseRows = [];
    try {
      const b = await runBaseSweep_({ readClient: readClient, writeClient: writeClient, today: today, sweepOpts: sweepOpts, opts: opts,
        deadlineMs: deadlineMs, ai: materialSuggest.makeAiCaller(provider, fetch, process.env) });
      baseRows = b.rows || [];
      sum.base = compactBase_({ skipped: b.skipped, targets: b.targets, batch: b.batch, skippedFailLimit: b.skippedFailLimit, remaining: b.remaining, counts: b.counts });
    } catch (be) {
      sum.base = { error: String((be && be.message) || be).slice(0, 200) };
      console.error('[sweep] 기초 원료 부분 오류(품목 쪽 결과는 그대로): ' + sum.base.error);
    }
    // 2-마: 그 다음 남은 시간 안에서 원자재마스터 I열 「시세」. 여기서 오류가 나도 앞의 결과는 그대로 둔다.
    let priceRows = [];
    try {
      const pr = await runPriceSweep_({ readClient: readClient, writeClient: writeClient, today: today, sweepOpts: sweepOpts, opts: opts,
        deadlineMs: deadlineMs, ai: materialSuggest.makeAiCaller(provider, fetch, process.env) });
      priceRows = pr.rows || [];
      sum.price = compactBase_({ skipped: pr.skipped, targets: pr.targets, direct: pr.direct, batch: pr.batch, skippedFailLimit: pr.skippedFailLimit, remaining: pr.remaining, counts: pr.counts });
    } catch (pe) {
      sum.price = { error: String((pe && pe.message) || pe).slice(0, 200) };
      console.error('[sweep] 시세 칸 부분 오류(앞의 결과는 그대로): ' + sum.price.error);
    }
    sum.totalMs = Date.now() - t0;
    if (plan.batch.length > 0 || baseRows.length > 0 || priceRows.length > 0) {
      try {
        await firestore.collection(SWEEP_RUNS).doc('material_' + sum.startedAt + '_' + runId).set(Object.assign({}, sum, {
          rows: results.map(function (r) { return { itemId: r.itemId, rowNumber: r.rowNumber, status: r.status, why: r.why || null }; }),
          baseRows: baseRows,
          priceRows: priceRows
        }));
      } catch (he) { console.error('[sweep] 회차 기록 실패(무시): ' + he); }
    }
    console.log('[sweep] ' + JSON.stringify(sum));
    res.status(200).json(Object.assign({ ok: true }, sum, { results: results }));
  } catch (err) {
    sum.ok = false;
    sum.error = 'SERVER_ERROR';
    sum.detail = String((err && err.message) || err).slice(0, 300);
    sum.totalMs = Date.now() - t0;
    console.error('[sweep] ' + JSON.stringify(sum));
    res.status(500).json({ ok: false, error: 'SERVER_ERROR', runId: runId, serverMs: Date.now() - t0 });
  } finally {
    if (acquired) {
      try { await finishSweepRun_(runId, sum); } catch (fe) { console.error('[sweep] 회차 끝 표시 실패(6분 뒤 자동 무시): ' + fe); }
    }
  }
};

// =====================================================================
// 역량평가(인사평가) — 1단계-가: getCompetencyTest (지금은 view=ping 만)
// 설계서 COMPETENCY_EVAL_CLOUDRUN_DESIGN_v1.md v1.5, 5-2·5-3절.
// - 관리자(ADMIN_EMAIL)만 호출 가능. 화면(feed.html)에는 아직 연결하지 않는다.
// - 읽기만 한다(spreadsheets.readonly). 시트에 아무것도 쓰지 않는다.
// - MRO 본 시트 '설정' 탭의 `인사평가파일_{연도}` 로 인사평가 파일을 찾고,
//   그 파일의 인사평가설정 탭 + 기록 탭 5개 머리글 + 기준 탭 제목줄을 한 번에 읽어 점검 결과를 돌려준다.
// - 서비스 계정 공유가 안 돼 있으면 Google이 403을 돌려주므로, 그 상태코드를 그대로 응답에 담는다.
// =====================================================================
const competency = require('./lib/competency');

// 역량평가 diff ②-1 (j) 연도 판단 — 설계서 6-3 "1월 전년도 입력 허용", ㉑ ⑤·v1.31.
// 화면이 보낸 year(없으면 올해). 올해보다 큰 해 = BAD_YEAR(12월에 미리 만든 다음 해 파일은 1월 1일 전까지 안 보이고 못 씀).
// mode: 'current' 올해 / 'grace' 작년 + 오늘이 1월 1일~전년도입력마감일 / 'closed' 그 밖의 지난해(보기만).
// forWrite면 closed를 YEAR_CLOSED로 거절(1월 16일 0시 서울부터 — 날짜는 서버가 판단).
// 전년도입력마감일은 작년 파일(입력받는 쪽) 인사평가설정에서 읽는다 — 1월에 작년을 고른 요청만 1번 더 읽음(못 읽으면 15).
// diff ②-2 B안(2026-11-10 재홍님): 전년도입력마감일 읽기 — 그 파일 인사평가설정 A1:C 1번(못 읽으면 기본 15, 이때는 저장 안 함).
// useCache = true는 보기의 '1월 올해 화면'(파랑 띠)만 — 서버 메모리 10분(competency.GRACE_DAY_TTL_MS, 인스턴스마다 따로).
// 저장 요청과 작년 화면(yearMode 판단)은 useCache = false로 늘 새로 읽는다(마감 판단은 바로 맞아야 함). 새로 읽은 값은 메모리도 갱신.
const competencyGraceCache_ = competency.makeTtlCache(competency.GRACE_DAY_TTL_MS);
async function competencyGraceDay_(client, fileId, useCache) {
  if (useCache) { const hit = competencyGraceCache_.get(fileId); if (hit) return hit; }
  let vr;
  try {
    vr = await batchGetValues(client, fileId, [encodeURIComponent(competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C')]);
  } catch (e) { return competency.graceDayOf([]); }
  const g = competency.graceDayOf((vr[0] && vr[0].values) || []);
  competencyGraceCache_.set(fileId, g);
  return g;
}
async function competencyYear_(client, settingRows, reqYear, nowMs, forWrite) {
  const thisYear = competency.seoulYear(nowMs);
  const y = (reqYear === undefined || reqYear === null || reqYear === '') ? thisYear : Number(reqYear);
  if (!Number.isInteger(y) || y > thisYear) return { ok: false, error: 'BAD_YEAR', year: y };
  const fileId = competency.findFileId(settingRows || [], y);
  if (!fileId) return { ok: false, error: 'COMPETENCY_SETTINGS_MISSING', year: y };
  let graceDay = null;
  if (y === thisYear - 1 && competency.seoulIsoDate(nowMs).slice(5, 7) === '01') {
    graceDay = await competencyGraceDay_(client, fileId, false); // diff ②-2: 함수로 꺼냄 — 저장·작년 화면은 메모리 안 씀(늘 새로 읽음)
  }
  const mode = competency.yearMode(y, nowMs, graceDay);
  if (forWrite && mode === 'closed') return { ok: false, error: 'YEAR_CLOSED', year: y, graceDay: graceDay };
  return { ok: true, year: y, fileId: fileId, mode: mode, graceDay: graceDay };
}

exports.getCompetencyTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, view, year } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    // 1단계-나: 보기 기능은 별도 처리 함수로 (ping 경로는 아래 그대로 유지)
    if (view === 'mine' || view === 'team' || view === 'criteria') {
      await competencyView_(req, res, auth, t0, timings, view, year);
      return;
    }
    if (view !== 'ping') {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', view: view || null });
      return;
    }
    if (String(auth.email || '').trim().toLowerCase() !== ADMIN_EMAIL) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'FORBIDDEN' });
      return;
    }

    // 1) MRO 본 시트: '설정' 탭(A2:C)에서 인사평가 파일 주소
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const targetYear = Number(year) || competency.seoulYear();
    const fileId = competency.findFileId((mro[0] && mro[0].values) || [], targetYear);
    if (!fileId) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'COMPETENCY_SETTINGS_MISSING',
        detail: "'설정' 탭에 " + competency.FILE_KEY_PREFIX + targetYear + ' 키가 없음', year: targetYear });
      return;
    }

    // 2) 인사평가 파일: 시트 정보(탭 자동 인식, v1.11 4-2-1 — ping은 메모리 저장을 쓰지 않음) →
    //    인사평가설정 + 기록 탭 전부 1행 + 기준 탭 (값 읽기 1번)
    const k0 = Date.now();
    let pingSheets;
    try {
      pingSheets = (await competencySheetMeta_(client, fileId, false)).sheets;
    } catch (e) {
      const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED',
        httpStatus: httpStatus, detail: '시트 정보 읽기 실패', year: targetYear, fileId: fileId });
      return;
    }
    timings.tabListMs = Date.now() - k0;
    const recTabs = competency.recordTabsFromSheets(pingSheets);
    const ranges = [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C']
      .concat(recTabs.map(function (t) { return competency.quoteTab(t.title) + '!1:1'; }))
      .concat([competency.quoteTab(competency.CRITERIA_TAB) + '!A1:H60'])
      .map(encodeURIComponent);
    const c0 = Date.now();
    let vr;
    try {
      vr = await batchGetValues(client, fileId, ranges);
    } catch (e) {
      const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
      const msg = String((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || e);
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED',
        httpStatus: httpStatus, detail: msg.slice(0, 300), year: targetYear, fileId: fileId });
      return;
    }
    timings.competencySheetMs = Date.now() - c0;

    const settingsRows = (vr[0] && vr[0].values) || [];
    const criteriaRows = (vr[vr.length - 1] && vr[vr.length - 1].values) || [];
    const criteriaGroups = competency.criteriaGroups(criteriaRows);
    const tabs = recTabs.map(function (t, i) {
      const row = ((vr[i + 1] && vr[i + 1].values) || [])[0] || [];
      // v1.11: 경고(저장은 막지 않음) — 항목 이름 4자 초과, 기준표 연결 1개가 아님
      const warnings = [];
      if (t.label.length > competency.TAB_LABEL_MAX) warnings.push('항목 이름 ' + t.label.length + '자(권장 ' + competency.TAB_LABEL_MAX + '자 이내)');
      const link = competency.linkCriteria(t, criteriaGroups);
      if (link.count !== 1) warnings.push('기준표 연결 ' + link.count + '개');
      // v1.19 (2-가): '팀' 칸은 '기록ID' 바로 왼쪽 — 경고만(ok에는 넣지 않음). 기존 기록 정리(채우기)는 이게 맞아야 진행
      const team = competency.checkTeamColumn(row);
      if (!team.ok) warnings.push(team.warning);
      return Object.assign({ key: t.id, tab: t.title, gid: t.gid, label: t.label }, competency.checkHeaderRow(row), { teamColumnOk: team.ok, warnings: warnings });
    });
    const criteriaTitle = criteriaRows.map(function (r) { return (r || []).join('').trim(); })
      .filter(function (s) { return s.indexOf('■') === 0; })[0] || null;

    res.status(200).json({
      ok: tabs.every(function (t) { return t.ok; }),
      serverMs: Date.now() - t0, timings,
      year: targetYear, fileId: fileId,
      settings: settingsRows,
      tabs: tabs,
      criteriaTitle: criteriaTitle
    });
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// =====================================================================
// 역량평가 1단계-나: getCompetencyTest 보기 기능 (view = mine / team / criteria)
// 설계서 v1.5 2-2(보기 권한)·3장(화면 ①②⑤)·⑫(퇴사자). 읽기만 한다.
//   mine     : 활성 사용자 누구나 — 본인 기록 + 우리 팀 건수표(건수만)
//   team     : 팀장(자기 팀 일반·담당) / 임원(전체 일반·담당). 그 외 FORBIDDEN
//              includeLeft=true면 퇴사(비활성) 포함, 작성자 판정 불가 기록은 임원·관리자에게만
//   criteria : 활성 사용자 누구나 — 평가 기준 탭 값 그대로
//   badge    : 3단계(NEW·확인 대기)에서 만든다 — 지금은 NOT_IMPLEMENTED (위 분기)
// 인코딩 규약: batchGetValues는 받은 문자열을 그대로 URL에 붙인다(lib/sheetsClient.js 23행 주석).
//   MRO 쪽은 이미 인코딩된 상수(POLL_SETTINGS_RANGE, COMPETENCY_USER_RANGE)를 그대로,
//   인사평가 파일 쪽은 날 문자열을 .map(encodeURIComponent)로 한 번만 인코딩한다(ping과 같음).
// A1 규약: 탭 이름은 항상 작은따옴표로 감싼다(competency.quoteTab) — ping에서 실제 동작 확인됨.
// =====================================================================
const COMPETENCY_USER_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A2:L'); // J = 사무소(4-5절), L = 겸임팀(2026-11-18 팀장 겸임 2차)

async function competencyView_(req, res, auth, t0, timings, view, year) {
  const body = req.body || {};
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
    return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
  });
  const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === String(auth.email || '').trim().toLowerCase(); });
  if (!viewer) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'USER_NOT_FOUND' }); return; }
  if (viewer.status !== '활성') { res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'FORBIDDEN' }); return; }
  if (view === 'team' && viewer.role !== '팀장' && viewer.role !== '임원') {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'FORBIDDEN' }); return;
  }
  // diff ②-1: 연도 판단(올해보다 큰 해 거절) + 화면 연도 칸용 years·yearMode·graceDay
  const nowMs = Date.now();
  const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], year, nowMs, false);
  if (!yr.ok) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: yr.error, year: yr.year }); return; }
  const targetYear = yr.year, fileId = yr.fileId;
  // diff ②-2 B안: 1월에 올해 화면(mine·team)이면 작년 마감일도 응답에 담음(화면 파랑 띠). 작년 파일 줄이 없으면 null. 2~12월은 읽지 않음.
  let graceDay = yr.graceDay;
  if (graceDay === null && yr.mode === 'current' && (view === 'mine' || view === 'team') && competency.graceLookupYear(targetYear, nowMs) !== null) {
    const lastId = competency.findFileId((mro[1] && mro[1].values) || [], targetYear - 1);
    if (lastId) graceDay = await competencyGraceDay_(client, lastId, true);
  }
  // v1.11 (설계서 4-2-1): 기록 탭 자동 인식 — 시트 정보(메모리 5분 저장) + 값 읽기 1번.
  let loaded;
  const c0 = Date.now();
  try {
    loaded = await competencyLoadFile_(client, fileId, viewer.team, view, timings);
  } catch (e) {
    const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus, year: targetYear }); return;
  }
  timings.competencySheetMs = Date.now() - c0;
  const base = { ok: true, view: view, year: targetYear,
    years: competency.yearsFromSettings((mro[1] && mro[1].values) || [], competency.seoulYear(nowMs)), yearMode: yr.mode, graceDay: graceDay,
    viewer: { name: viewer.name, role: viewer.role, team: viewer.team, office: viewer.office, teams: viewer.role === '팀장' ? viewer.teams : undefined } }; // 2026-11-18 겸임 팀장 = 맡은 팀 목록(화면 '중부·영업지원' 표시)
  const criteriaRows = competency.criteriaRows(loaded.get('criteria') || []);
  if (view === 'criteria') {
    // 평가 기준 보기 "기록 있음": 기준표에 연결된 세부 항목 이름(시트 정보를 못 읽으면 응답에서 빠지고 화면은 고정 목록)
    const recordItems = loaded.metaOk
      ? competency.describeTabs(loaded.recTabs, {}, [], criteriaRows).map(function (t) { return t.criteriaItem; }).filter(Boolean)
      : null;
    res.status(200).json(Object.assign(base, { serverMs: Date.now() - t0, timings, criteriaTab: loaded.criteriaTab }, recordItems ? { recordItems: recordItems } : {}, { rows: criteriaRows }));
    return;
  }
  const recordsByTab = {}; const headerRowsById = {};
  loaded.recTabs.forEach(function (t) {
    const values = loaded.get('tab:' + t.id) || [];
    headerRowsById[t.id] = values[0] || [];
    recordsByTab[t.id] = competency.parseTab(t.id, values);
  });
  const tabs = competency.describeTabs(loaded.recTabs, headerRowsById, loaded.get('settings') || [], criteriaRows);
  const isAdmin = String(viewer.email || '').trim().toLowerCase() === ADMIN_EMAIL;
  const result = view === 'mine'
    ? competency.buildMine(viewer, users, recordsByTab)
    : competency.buildTeam(viewer, users, recordsByTab, { includeLeft: body.includeLeft === true, isAdmin: isAdmin });
  // 2-다: 팀원 화면(mine)은 기록 추가 달력에 쓸 '기록 가능 기간(일)'(인사평가설정, 없으면 14)과
  // 기록 추가 입력 칸이 있는 탭(createForms: 탭 키 → 입력 칸 규칙 키)을 함께 받는다. 검사는 저장 때 서버가 다시 한다.
  const createForms = {};
  loaded.recTabs.forEach(function (t) { const f = competency.createFormFor(t); if (f) createForms[t.id] = f; });
  const extra = view === 'mine' ? { recordWindowDays: competency.recordWindowDays(loaded.get('settings') || []), monthCloseDay: competency.monthCloseDay(loaded.get('settings') || []), createForms: createForms } : {}; // v1.27 monthCloseDay
  res.status(200).json(Object.assign(base, { serverMs: Date.now() - t0, timings, tabs: tabs }, result, extra));
}

// v1.11 (설계서 4-2-1): 인사평가 파일 시트 정보 — 탭 이름·gid·숨김·순서. useCache면 서버 메모리(5분)에서 먼저 찾는다.
// 기존 요청(spreadsheets.get)의 fields만 넓힌 것. 문서: Sheets API v4 SheetProperties(sheetId·title·hidden·index).
const competencyTabMetaCache_ = competency.makeTtlCache(competency.TAB_META_TTL_MS);
async function competencySheetMeta_(client, fileId, useCache) {
  if (useCache) {
    const hit = competencyTabMetaCache_.get(fileId);
    if (hit) return { sheets: hit, cached: true };
  }
  const meta = await client.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '?fields=' + encodeURIComponent('sheets.properties(sheetId,title,hidden,index)') });
  const sheets = (meta.data && meta.data.sheets) || [];
  competencyTabMetaCache_.set(fileId, sheets);
  return { sheets: sheets, cached: false };
}

// 시트 정보 → 읽을 범위 → 값 읽기 1번(+ 이름 변경 직후 1번 재시도). 실제 순서는 lib/competency.js loadCompetencyFile.
// 인코딩 규약: 인사평가 파일 쪽 범위는 날 문자열 → 여기서 encodeURIComponent 한 번만(ping·기존 보기와 같음).
function competencyLoadFile_(client, fileId, team, view, timings) {
  return competency.loadCompetencyFile({
    meta: function (useCache) { return competencySheetMeta_(client, fileId, useCache); },
    batchGet: function (ranges) { return batchGetValues(client, fileId, ranges.map(encodeURIComponent)); },
    invalidate: function () { competencyTabMetaCache_.del(fileId); },
    log: function (m) { console.error('[getCompetencyTest] ' + m); }
  }, { team: team, view: view, timings: timings });
}

// =====================================================================
// 역량평가 2-가: saveCompetencyTest — 지금은 action=backfill(기존 기록 정리)만. 설계서 v1.19 4-3·5-2.
// - 관리자(ADMIN_EMAIL)만. 그 밖의 action은 NOT_IMPLEMENTED(2-나 이후).
// - mode=preview: 읽기만(시트에 아무것도 안 씀). 채울 칸 수·사람별 표·동명이인·머리글 문제를 돌려준다.
// - mode=apply : 중복 방지(writeIdempotency, idempotencyKey 필수) → 잠금(writeLocks/competencyEval) →
//               잠금 안에서 시트를 다시 읽어 계획을 새로 세움(5-2 쓰기 흐름 3) → 미리보기 때 칸 수(expectCells)와
//               다르면 PLAN_CHANGED로 멈춤 → 빈 칸만 values:batchUpdate 1번으로 씀 → 잠금 풀기.
// 쓰기 API(새로 씀): spreadsheets.values.batchUpdate — POST .../values:batchUpdate, 본문 { valueInputOption, data[] },
//   권한 https://www.googleapis.com/auth/spreadsheets (기존 쓰기 함수들과 같은 범위), 응답 totalUpdatedCells.
//   문서: https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/batchUpdate
// valueInputOption=RAW: 기존 쓰기 함수들과 같음(입력값을 수식·날짜로 바꾸지 않음).
// =====================================================================
const COMPETENCY_LOCK_NAME = 'competencyEval';  // 설계서 4-6 writeLocks/competencyEval
const COMPETENCY_LOCK_WAIT_MS = 10000;
const COMPETENCY_LOCK_STALE_MS = 60000;         // 읽기 3번 + 쓰기 1번이 끝날 시간보다 넉넉히
const COMPETENCY_LOCK_POLL_MS = 200;

// 인사평가 파일 읽기(채우기용): 사용자팀마스터·설정 → 시트 정보(메모리 저장 안 씀) → 기록 탭 전부 A1:Z.
// 반환 { ok:true, users, fileId, year, tabs:[{id,title,values}] } 또는 { ok:false, error, ... }.
async function competencyBackfillRead_(year, timings) {
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
    return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
  });
  const targetYear = Number(year) || competency.seoulYear();
  const fileId = competency.findFileId((mro[1] && mro[1].values) || [], targetYear);
  if (!fileId) return { ok: false, error: 'COMPETENCY_SETTINGS_MISSING', year: targetYear };
  const c0 = Date.now();
  try {
    const sheets = (await competencySheetMeta_(client, fileId, false)).sheets;
    const recTabs = competency.recordTabsFromSheets(sheets);
    const vr = recTabs.length ? await batchGetValues(client, fileId, recTabs.map(function (t) { return encodeURIComponent(competency.quoteTab(t.title) + '!A1:Z'); })) : [];
    timings.competencySheetMs = Date.now() - c0;
    return { ok: true, users: users, fileId: fileId, year: targetYear,
      tabs: recTabs.map(function (t, i) { return { id: t.id, title: t.title, values: (vr[i] && vr[i].values) || [] }; }) };
  } catch (e) {
    const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
    return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus, year: targetYear };
  }
}
// 화면에 보낼 계획(값·기록ID 자체는 보내지 않음 — 칸 수·사람별 줄 수만)
function competencyBackfillPublic_(read, plan) {
  return { year: read.year, canApply: plan.canApply, headerProblems: plan.headerProblems,
    summary: plan.summary, people: plan.people, duplicates: plan.duplicates, cells: plan.writes.length };
}

exports.saveCompetencyTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, idempotencyKey, action, mode, year, expectCells } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    // 2-나: 추가매출 결과 적기(팀원) — 관리자 판정과 무관하므로 backfill 분기보다 먼저
    if (action === 'reply') {
      await competencyReply_(req, res, auth, t0, timings);
      return;
    }
    // 2-다: 새 기록 추가(팀원) — 지금은 대면영업만(lib CREATE_RULES)
    if (action === 'create') {
      await competencyCreate_(req, res, auth, t0, timings);
      return;
    }
    // 2-라: 본인 기록 고치기·지우기(팀원) — 설계서 v1.25 ⑳-7
    if (action === 'replyEdit' || action === 'replyClear') {
      await competencyReplyEdit_(req, res, auth, t0, timings, action);
      return;
    }
    if (action === 'update' || action === 'delete') {
      await competencyEdit_(req, res, auth, t0, timings, action);
      return;
    }
    // 2-마-1: 평가 완료 기록 1회 수정 요청(팀원) · 승인/거절(팀장) — 설계서 v1.26 ⑳-8
    // 3-가: 팀장 평가 입력(review) · 평가 고치기(reviewEdit) — 설계서 v1.30 ⑳-9. 같은 흐름(팀장 판정·같은 팀 판정)을 같이 씀
    if (action === 'editRequest' || action === 'editApprove' || action === 'editReject' || action === 'review' || action === 'reviewEdit') {
      await competencyEditReq_(req, res, auth, t0, timings, action);
      return;
    }
    if (action !== 'backfill') {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', action: action || null });
      return;
    }
    if (String(auth.email || '').trim().toLowerCase() !== ADMIN_EMAIL) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'FORBIDDEN' });
      return;
    }
    if (mode !== 'preview' && mode !== 'apply') {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'BAD_MODE' });
      return;
    }
    if (mode === 'preview') {
      const read = await competencyBackfillRead_(year, timings);
      if (!read.ok) { res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings }, read)); return; }
      const plan = competency.planBackfill(read.tabs, read.users, {});
      res.status(200).json(Object.assign({ ok: true, mode: 'preview', serverMs: Date.now() - t0, timings }, competencyBackfillPublic_(read, plan)));
      return;
    }
    // apply: 중복 방지 키·미리보기 칸 수가 없으면 쓰지 않는다(미리보기 없이 바로 채우기 금지)
    if (!idempotencyKey || typeof expectCells !== 'number') {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
      return;
    }
    const result = await withIdempotency(firestore, idempotencyKey, 'competencyBackfill', async function () {
      const holderId = crypto.randomUUID();
      const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
        waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
      });
      if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
      try {
        const read = await competencyBackfillRead_(year, timings); // 잠금 안에서 다시 읽기(5-2 쓰기 흐름 3)
        if (!read.ok) return read;
        const plan = competency.planBackfill(read.tabs, read.users, {});
        const pub = competencyBackfillPublic_(read, plan);
        if (!plan.canApply) return Object.assign({ ok: false, error: 'HEADER_NOT_READY' }, pub);
        if (plan.writes.length !== expectCells) return Object.assign({ ok: false, error: 'PLAN_CHANGED', expectCells: expectCells }, pub);
        if (!plan.writes.length) return Object.assign({ ok: true, mode: 'apply', updatedCells: 0 }, pub);
        const w0 = Date.now();
        const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
        const wclient = await wauth.getClient();
        const resp = await wclient.request({
          url: 'https://sheets.googleapis.com/v4/spreadsheets/' + read.fileId + '/values:batchUpdate',
          method: 'POST',
          data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
        });
        timings.writeMs = Date.now() - w0;
        const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
        return Object.assign({ ok: updatedCells === plan.writes.length, mode: 'apply', updatedCells: updatedCells },
          updatedCells === plan.writes.length ? {} : { error: 'PARTIAL_WRITE' }, pub);
      } finally {
        await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
      }
    });
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// =====================================================================
// 역량평가 2-나: saveCompetencyTest action=reply — 추가매출 결과 적기. 설계서 v1.20 ⑳·㉓·5-2 쓰기 흐름.
// - 활성 일반·담당만(㉓). 팀장·임원·관리자 역할은 FORBIDDEN(관리자 이메일이어도 역할로 판정).
// - 본인 줄(작성자이메일 = 로그인 이메일)이면서 '계획'(달성 여부 빈칸)인 줄만. 빈 칸만 쓴다(덮어쓰기 없음, 고치기는 2-라).
// - 입력 검사(lib validateReply)는 시트를 읽기 전에 → 중복 방지(idempotencyKey 필수) → 사용자 확인 →
//   잠금(writeLocks/competencyEval, 2-가와 같은 잠금) → 잠금 안에서 그 탭을 다시 읽고 기록ID로 줄을 찾음 →
//   values:batchUpdate 1번(2-가와 같은 API·RAW) → 잠금 풀기. 바뀐 기록을 돌려준다.
// - ㉑ 날짜 검사는 하지 않는다(계획 줄이 이미 있음). 시트 호출: 읽기 3번 + 쓰기 1번.
// =====================================================================
async function competencyReply_(req, res, auth, t0, timings) {
  const b = req.body || {};
  if (!b.idempotencyKey || !b.recordId || !b.tab) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
    return;
  }
  const v = competency.validateReply(b);
  if (!v.ok) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: v.error, field: v.field });
    return;
  }
  const result = await withIdempotency(firestore, b.idempotencyKey, 'competencyReply', async function () {
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === String(auth.email || '').trim().toLowerCase(); });
    if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
    if (viewer.status !== '활성' || competency.MEMBER_ROLES.indexOf(viewer.role) < 0) return { ok: false, error: 'FORBIDDEN' };
    // diff ②-1: 화면이 보낸 year를 검사 없이 쓰던 틈 막기 — 다른 저장과 같은 연도 판단(1/16부터 작년 거절, 다음 해 거절)
    const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], b.year, Date.now(), true);
    if (!yr.ok) return yr; // { ok:false, error: YEAR_CLOSED·BAD_YEAR·COMPETENCY_SETTINGS_MISSING, year, graceDay }
    const targetYear = yr.year, fileId = yr.fileId;
    const holderId = crypto.randomUUID();
    const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
      waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
    });
    if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
    try {
      let tab, values;
      const c0 = Date.now();
      try {
        const sheets = (await competencySheetMeta_(client, fileId, false)).sheets; // 잠금 안: 메모리 저장 안 씀
        tab = competency.recordTabsFromSheets(sheets).find(function (t) { return t.id === String(b.tab); });
        if (!tab) return { ok: false, error: 'TAB_NOT_FOUND' };
        const vr = await batchGetValues(client, fileId, [encodeURIComponent(competency.quoteTab(tab.title) + '!A1:Z')]);
        values = (vr[0] && vr[0].values) || [];
      } catch (e) {
        const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
        return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus };
      }
      timings.competencySheetMs = Date.now() - c0;
      const plan = competency.planReply(tab, values, b.recordId, viewer.email, v);
      if (!plan.ok) return plan;
      const w0 = Date.now();
      const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
      const wclient = await wauth.getClient();
      const resp = await wclient.request({
        url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '/values:batchUpdate',
        method: 'POST',
        data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
      });
      timings.writeMs = Date.now() - w0;
      const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
      if (updatedCells !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: updatedCells };
      return { ok: true, updatedCells: updatedCells, record: Object.assign(plan.record, { authorEmail: String(viewer.email).trim().toLowerCase(), authorStatus: 'active', name: viewer.name }) };
    } finally {
      await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
    }
  });
  res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
}

// =====================================================================
// 역량평가 2-다: saveCompetencyTest action=create — 새 기록 추가. 설계서 v1.21 ⑳-3·㉑·㉓·5-2 쓰기 흐름.
// - 활성 일반·담당만(㉓). 탭마다 내용 칸 규칙이 있는 탭만(lib CREATE_RULES, 지금은 대면영업) — 그 밖은 TAB_NOT_SUPPORTED.
// - 입력 검사는 시트를 읽기 전에 → 중복 방지(idempotencyKey 필수) → 사용자 확인 → 잠금(writeLocks/competencyEval) →
//   잠금 안에서 인사평가설정 + 기록 탭 전부를 다시 읽음(읽기 1번 — 기록ID가 파일 안에서 겹치지 않게, 순번·새 줄 위치) →
//   ㉑ 날짜 검사(오늘 포함 최근 N일 · 미래 불가 · 그 파일 연도) → values:batchUpdate 1번(2-가·2-나와 같은 API·RAW) → 잠금 풀기.
// - 1월 유예(전년도 파일 저장)는 이번 범위 밖 — 올해 파일만(year는 받지 않음). 시트 호출: 읽기 3번 + 쓰기 1번.
// =====================================================================
async function competencyCreate_(req, res, auth, t0, timings) {
  const b = req.body || {};
  if (!b.idempotencyKey || !b.tab || !b.form) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
    return;
  }
  const v = competency.validateCreate(b.form, b);
  if (!v.ok) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: v.error, field: v.field });
    return;
  }
  const result = await withIdempotency(firestore, b.idempotencyKey, 'competencyCreate', async function () {
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === String(auth.email || '').trim().toLowerCase(); });
    if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
    if (viewer.status !== '활성' || competency.MEMBER_ROLES.indexOf(viewer.role) < 0) return { ok: false, error: 'FORBIDDEN' };
    const nowMs = Date.now();
    // diff ②-1: 올해, 또는 1월 유예 기간의 작년 파일(b.year). 그 밖은 YEAR_CLOSED·BAD_YEAR
    const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], b.year, nowMs, true);
    if (!yr.ok) return yr; // { ok:false, error: YEAR_CLOSED·BAD_YEAR·COMPETENCY_SETTINGS_MISSING, year, graceDay }
    const targetYear = yr.year, fileId = yr.fileId;
    const holderId = crypto.randomUUID();
    const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
      waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
    });
    if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
    try {
      let recTabs, vr;
      const c0 = Date.now();
      try {
        const sheets = (await competencySheetMeta_(client, fileId, false)).sheets; // 잠금 안: 메모리 저장 안 씀
        recTabs = competency.recordTabsFromSheets(sheets);
        const target = recTabs.find(function (t) { return t.id === String(b.tab); });
        if (!target) return { ok: false, error: 'TAB_NOT_FOUND' };
        if (competency.createFormFor(target) !== v.form) return { ok: false, error: 'TAB_NOT_SUPPORTED' };
        const hasSettings = sheets.some(function (sh) { return sh && sh.properties && sh.properties.title === competency.SETTINGS_TAB; });
        const ranges = (hasSettings ? [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C'] : [])
          .concat(recTabs.map(function (t) { return competency.quoteTab(t.title) + '!A1:Z'; }));
        vr = await batchGetValues(client, fileId, ranges.map(encodeURIComponent));
        if (!hasSettings) vr = [{ values: [] }].concat(vr);
      } catch (e) {
        const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
        return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus };
      }
      timings.competencySheetMs = Date.now() - c0;
      const windowDays = competency.recordWindowDays((vr[0] && vr[0].values) || []);
      // ㉑ 날짜 검사: 날짜가 있는 칸(대면영업 미팅 일시)은 최근 N일, 달 단위 칸(원가개선·자기개발·직급역량 수행 기간)은 이번 달 + 지난달(월기록마감일까지, v1.27). N 미완료처럼 둘 다 없으면 검사 없음.
      const todayIso = competency.seoulIsoDate(nowMs);
      // diff ②-1 (v1.31): 1월 유예 기간의 작년 파일은 기간 제한 면제 — 그 해 안의 날짜이고 미래가 아니면 저장
      const dateErr = yr.mode === 'grace' ? competency.checkGraceRecord(v, todayIso, targetYear)
        : v.date ? competency.checkRecordDate(v.date, todayIso, windowDays, targetYear)
        : (v.month ? competency.checkRecordMonth(v.month, v.startMonth, todayIso, competency.monthCloseDay((vr[0] && vr[0].values) || []), targetYear) : '');
      if (dateErr) return { ok: false, error: dateErr, field: v.date ? 'meetDate' : 'periodTo', windowDays: windowDays, monthCloseDay: competency.monthCloseDay((vr[0] && vr[0].values) || []) };
      const allIds = new Set();
      recTabs.forEach(function (t, i) {
        competency.parseTab(t.id, (vr[i + 1] && vr[i + 1].values) || []).forEach(function (r) { if (r.recordId.trim()) allIds.add(r.recordId.trim()); });
      });
      const ti = recTabs.findIndex(function (t) { return t.id === String(b.tab); });
      const plan = competency.planCreate(recTabs[ti], (vr[ti + 1] && vr[ti + 1].values) || [], allIds,
        { name: viewer.name, email: viewer.email, office: viewer.office }, v, { team: viewer.team, nowMs: nowMs });
      if (!plan.ok) return plan;
      const w0 = Date.now();
      const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
      const wclient = await wauth.getClient();
      const resp = await wclient.request({
        url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '/values:batchUpdate',
        method: 'POST',
        data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
      });
      timings.writeMs = Date.now() - w0;
      const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
      if (updatedCells !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: updatedCells };
      return { ok: true, updatedCells: updatedCells, record: plan.record };
    } finally {
      await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
    }
  });
  res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
}

// =====================================================================
// 역량평가 2-라: saveCompetencyTest action=update / delete — 팀원 본인 기록 고치기·지우기. 설계서 v1.25 ⑳-7·㉑·㉓·5-2 쓰기 흐름.
// - 활성 일반·담당만(㉓). 입력 칸 규칙이 있는 탭만(추가매출은 NOT_EDITABLE / NOT_DELETABLE).
// - update: 입력 검사(lib validateCreate — 추가와 같은 규칙)는 시트를 읽기 전에 → 중복 방지 → 잠금 → 잠금 안에서 인사평가설정 + 그 탭 다시 읽기
//   → lib planUpdate(바뀐 칸 + 수정일시, 평가 완료 줄은 ALREADY_REVIEWED) → 날짜·기간 칸이 바뀐 때만 ㉑ 검사
//   → values:batchUpdate 1번(RAW).
// - delete: 평가 전 본인 줄만(lib planDelete) → spreadsheets.batchUpdate deleteDimension 1번(그 줄 통째로).
//   문서: https://developers.google.com/workspace/sheets/api/samples/rowcolumn (deleteDimension, sheetId·ROWS·startIndex·endIndex)
// =====================================================================
async function competencyEdit_(req, res, auth, t0, timings, action) {
  const b = req.body || {};
  if (!b.idempotencyKey || !b.tab || !b.recordId || (action === 'update' && !b.form)) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
    return;
  }
  let v = null;
  if (action === 'update') {
    v = competency.validateCreate(b.form, b);
    if (!v.ok) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: v.error, field: v.field }); return; }
  }
  const result = await withIdempotency(firestore, b.idempotencyKey, action === 'update' ? 'competencyUpdate' : 'competencyDelete', async function () {
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === String(auth.email || '').trim().toLowerCase(); });
    if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
    if (viewer.status !== '활성' || competency.MEMBER_ROLES.indexOf(viewer.role) < 0) return { ok: false, error: 'FORBIDDEN' };
    const nowMs = Date.now();
    // diff ②-1: 올해, 또는 1월 유예 기간의 작년 파일(b.year)
    const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], b.year, nowMs, true);
    if (!yr.ok) return yr; // { ok:false, error: YEAR_CLOSED·BAD_YEAR·COMPETENCY_SETTINGS_MISSING, year, graceDay }
    const targetYear = yr.year, fileId = yr.fileId;
    const holderId = crypto.randomUUID();
    const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
      waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
    });
    if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
    try {
      let target, vr;
      const c0 = Date.now();
      try {
        const sheets = (await competencySheetMeta_(client, fileId, false)).sheets; // 잠금 안: 메모리 저장 안 씀
        target = competency.recordTabsFromSheets(sheets).find(function (t) { return t.id === String(b.tab); });
        if (!target) return { ok: false, error: 'TAB_NOT_FOUND' };
        if (action === 'update' && competency.createFormFor(target) !== v.form) return { ok: false, error: 'TAB_NOT_SUPPORTED' };
        const hasSettings = sheets.some(function (sh) { return sh && sh.properties && sh.properties.title === competency.SETTINGS_TAB; });
        const ranges = (hasSettings ? [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C'] : []).concat([competency.quoteTab(target.title) + '!A1:Z']);
        vr = await batchGetValues(client, fileId, ranges.map(encodeURIComponent));
        if (!hasSettings) vr = [{ values: [] }].concat(vr);
      } catch (e) {
        const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
        return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus };
      }
      timings.competencySheetMs = Date.now() - c0;
      const values = (vr[1] && vr[1].values) || [];
      const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
      if (action === 'delete') {
        const pd = competency.planDelete(values, b.recordId, viewer.email);
        if (!pd.ok) return pd;
        const w0 = Date.now();
        const wclient = await wauth.getClient();
        await wclient.request({
          url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + ':batchUpdate',
          method: 'POST',
          data: { requests: [{ deleteDimension: { range: { sheetId: Number(target.gid), dimension: 'ROWS', startIndex: pd.rowIndex, endIndex: pd.rowIndex + 1 } } }] }
        });
        timings.writeMs = Date.now() - w0;
        return { ok: true, deleted: { tab: target.id, recordId: String(b.recordId), row: pd.rowIndex + 1 } };
      }
      const plan = competency.planUpdate(target, values, b.recordId, viewer.email, v, nowMs);
      if (!plan.ok) return plan;
      if (plan.needDateCheck) {
        const windowDays = competency.recordWindowDays((vr[0] && vr[0].values) || []);
        const todayIso = competency.seoulIsoDate(nowMs);
        const dateErr = yr.mode === 'grace' ? competency.checkGraceRecord(v, todayIso, targetYear) // diff ②-1 v1.31
          : v.date ? competency.checkRecordDate(v.date, todayIso, windowDays, targetYear)
          : (v.month ? competency.checkRecordMonth(v.month, v.startMonth, todayIso, competency.monthCloseDay((vr[0] && vr[0].values) || []), targetYear) : '');
        if (dateErr) return { ok: false, error: dateErr, field: v.date ? 'meetDate' : 'periodTo', windowDays: windowDays, monthCloseDay: competency.monthCloseDay((vr[0] && vr[0].values) || []) };
      }
      const w0 = Date.now();
      const wclient = await wauth.getClient();
      const resp = await wclient.request({
        url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '/values:batchUpdate',
        method: 'POST',
        data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
      });
      timings.writeMs = Date.now() - w0;
      const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
      if (updatedCells !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: updatedCells };
      return { ok: true, updatedCells: updatedCells, record: plan.record };
    } finally {
      await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
    }
  });
  res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
}

// 2-라 추가매출: action replyEdit(결과 고치기) / replyClear(결과 지우기 → 다시 계획). 흐름은 2-나 reply와 같고 줄 고르기·쓸 칸은 lib planReplyEdit.
async function competencyReplyEdit_(req, res, auth, t0, timings, action) {
  const b = req.body || {};
  if (!b.idempotencyKey || !b.recordId || !b.tab) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
    return;
  }
  const clear = action === 'replyClear';
  const v = clear ? null : competency.validateReply(b);
  if (v && !v.ok) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: v.error, field: v.field }); return; }
  const result = await withIdempotency(firestore, b.idempotencyKey, clear ? 'competencyReplyClear' : 'competencyReplyEdit', async function () {
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === String(auth.email || '').trim().toLowerCase(); });
    if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
    if (viewer.status !== '활성' || competency.MEMBER_ROLES.indexOf(viewer.role) < 0) return { ok: false, error: 'FORBIDDEN' };
    // diff ②-1: 올해, 또는 1월 유예 기간의 작년 파일(b.year)
    const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], b.year, Date.now(), true);
    if (!yr.ok) return yr; // { ok:false, error: YEAR_CLOSED·BAD_YEAR·COMPETENCY_SETTINGS_MISSING, year, graceDay }
    const targetYear = yr.year, fileId = yr.fileId;
    const holderId = crypto.randomUUID();
    const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
      waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
    });
    if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
    try {
      let tab, values;
      const c0 = Date.now();
      try {
        const sheets = (await competencySheetMeta_(client, fileId, false)).sheets;
        tab = competency.recordTabsFromSheets(sheets).find(function (t) { return t.id === String(b.tab); });
        if (!tab) return { ok: false, error: 'TAB_NOT_FOUND' };
        const vr = await batchGetValues(client, fileId, [encodeURIComponent(competency.quoteTab(tab.title) + '!A1:Z')]);
        values = (vr[0] && vr[0].values) || [];
      } catch (e) {
        const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
        return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus };
      }
      timings.competencySheetMs = Date.now() - c0;
      const plan = competency.planReplyEdit(tab, values, b.recordId, viewer.email, v, undefined, clear);
      if (!plan.ok) return plan;
      const w0 = Date.now();
      const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
      const wclient = await wauth.getClient();
      const resp = await wclient.request({
        url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '/values:batchUpdate',
        method: 'POST',
        data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
      });
      timings.writeMs = Date.now() - w0;
      const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
      if (updatedCells !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: updatedCells };
      return { ok: true, updatedCells: updatedCells, record: Object.assign({ name: viewer.name, authorEmail: String(viewer.email).trim().toLowerCase(), authorStatus: 'active' }, plan.record) };
    } finally {
      await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
    }
  });
  res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
}

// 2-마-1: saveCompetencyTest action editRequest(팀원) / editApprove·editReject(팀장). 설계서 v1.26 ⑳-8.
// - editRequest: 활성 일반·담당, 본인 평가 완료 줄, '수정 요청' 칸이 빈 줄만(1회). 사유 필수(시트를 읽기 전에 검사).
// - editApprove·editReject: 활성 팀장만(임원·관리자 역할은 FORBIDDEN), 그 줄 작성자(작성자이메일)가 같은 팀이어야 함(NOT_YOUR_TEAM), 칸이 '요청'일 때만.
//   승인 = 팀장 의견·팀장한줄의견 비움 + 칸 '승인 …'(이전 평가 남김) → 미평가. 거절 = 칸 '거절 …'(1회 사용).
// - 흐름은 2-라와 같음: 중복 방지 → 사용자 확인 → 잠금 → 잠금 안에서 그 탭 다시 읽기 → values:batchUpdate 1번(RAW).
// 3-가(v1.30): review·reviewEdit도 여기서 — 활성 팀장만, 작성자가 같은 팀 + 재직 중(퇴사자 기록은 보기 전용 ⑫ → MEMBER_LEFT).
//   등급·한 줄 의견·seen(화면이 본 수정일시)은 시트를 읽기 전에 검사(lib validateReview), 줄 판정은 lib planReview.
async function competencyEditReq_(req, res, auth, t0, timings, action) {
  const b = req.body || {};
  if (!b.idempotencyKey || !b.tab || !b.recordId) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' });
    return;
  }
  const isReq = action === 'editRequest';
  const isReview = action === 'review' || action === 'reviewEdit';
  let reason = '';
  if (isReq) {
    const vr0 = competency.validateEditReason(b.reason);
    if (!vr0.ok) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: vr0.error, field: vr0.field }); return; }
    reason = vr0.reason;
  }
  let rv = null;
  if (isReview) {
    rv = competency.validateReview(b);
    if (!rv.ok) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: rv.error, field: rv.field }); return; }
  }
  const result = await withIdempotency(firestore, b.idempotencyKey, 'competency' + action.charAt(0).toUpperCase() + action.slice(1), async function () {
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const norm = function (e) { return String(e || '').trim().toLowerCase(); };
    const viewer = users.find(function (u) { return norm(u.email) === norm(auth.email); });
    if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
    if (viewer.status !== '활성') return { ok: false, error: 'FORBIDDEN' };
    if (isReq ? competency.MEMBER_ROLES.indexOf(viewer.role) < 0 : viewer.role !== '팀장') return { ok: false, error: 'FORBIDDEN' };
    const nowMs = Date.now();
    // diff ②-1: 올해, 또는 1월 유예 기간의 작년 파일(b.year)
    const yr = await competencyYear_(client, (mro[1] && mro[1].values) || [], b.year, nowMs, true);
    if (!yr.ok) return yr; // { ok:false, error: YEAR_CLOSED·BAD_YEAR·COMPETENCY_SETTINGS_MISSING, year, graceDay }
    const targetYear = yr.year, fileId = yr.fileId;
    const holderId = crypto.randomUUID();
    const gotLock = await acquireLock(firestore, COMPETENCY_LOCK_NAME, holderId, {
      waitMs: COMPETENCY_LOCK_WAIT_MS, staleMs: COMPETENCY_LOCK_STALE_MS, pollMs: COMPETENCY_LOCK_POLL_MS
    });
    if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
    try {
      let tab, values;
      const c0 = Date.now();
      try {
        const sheets = (await competencySheetMeta_(client, fileId, false)).sheets;
        tab = competency.recordTabsFromSheets(sheets).find(function (t) { return t.id === String(b.tab); });
        if (!tab) return { ok: false, error: 'TAB_NOT_FOUND' };
        const vr = await batchGetValues(client, fileId, [encodeURIComponent(competency.quoteTab(tab.title) + '!A1:Z')]);
        values = (vr[0] && vr[0].values) || [];
      } catch (e) {
        const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
        return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus };
      }
      timings.competencySheetMs = Date.now() - c0;
      const plan = isReq ? competency.planEditRequest(tab, values, b.recordId, viewer.email, reason, nowMs)
        : isReview ? competency.planReview(tab, values, b.recordId, rv, action === 'reviewEdit', nowMs)
        : competency.planEditDecide(tab, values, b.recordId, action === 'editApprove', nowMs);
      if (!plan.ok) return plan;
      let author = viewer;
      if (!isReq) {
        author = users.find(function (u) { return norm(u.email) === plan.authorEmail; });
        if (!author || (viewer.teams || [String(viewer.team || '').trim()]).indexOf(String(author.team || '').trim()) < 0) return { ok: false, error: 'NOT_YOUR_TEAM' }; // 겸임 팀장 = 맡은 팀 전부
        if (isReview && author.status !== '활성') return { ok: false, error: 'MEMBER_LEFT' };
      }
      const w0 = Date.now();
      const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
      const wclient = await wauth.getClient();
      const resp = await wclient.request({
        url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '/values:batchUpdate',
        method: 'POST',
        data: { valueInputOption: 'RAW', data: plan.writes.map(function (w) { return { range: w.range, values: [[w.value]] }; }) }
      });
      timings.writeMs = Date.now() - w0;
      const updatedCells = Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
      if (updatedCells !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: updatedCells };
      return { ok: true, updatedCells: updatedCells, record: Object.assign({ name: String(plan.record.fields['이름'] || plan.record.fields['담당'] || author.name || ''),
        authorEmail: norm(author.email), authorStatus: author.status === '활성' ? 'active' : 'left' }, plan.record) };
    } finally {
      await releaseLock(firestore, COMPETENCY_LOCK_NAME, holderId);
    }
  });
  res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
}

// ---------------------------------------------------------------------------
// GET/POST /dispatchBatchTest (2026-11-04 요금 절감 1-다 — 스케줄러 작업 합치기)
// Cloud Scheduler 작업 1개(dispatch-batch-5min, '2-59/5 * * * *' Asia/Seoul, OIDC)가 부른다.
// 비공개 배포(--no-allow-unauthenticated). 실제 일은 lib/dispatch.js 설명 참고 — 기존 함수
// 4개(push/sweep/reminder/issueMail)를 기존 주소로 그대로 호출하고, 1시간에 1번 만료 세션을 정리한다.
// 하나라도 실패하면 500으로 답한다(스케줄러 화면의 "마지막 실행 결과"에 실패로 보이게 — 재시도는 없음).
const dispatchIdClients_ = {};
function getDispatchIdClient_(audience) {
  if (!dispatchIdClients_[audience]) {
    // 만든 클라이언트는 인스턴스가 살아있는 동안 재사용(토큰 만료 전까지 캐시). 만들기 실패는 캐시하지 않는다.
    dispatchIdClients_[audience] = new GoogleAuth().getIdTokenClient(audience)
      .catch(function (e) { delete dispatchIdClients_[audience]; throw e; });
  }
  return dispatchIdClients_[audience];
}
exports.dispatchBatchTest = async (req, res) => {
  const t0 = Date.now();
  try {
    const out = await dispatch.runDispatch({ getClient: getDispatchIdClient_, firestore: firestore, local: { push: runPushBatch_ } }, t0); // 2026-12-15 A: push는 HTTP 대신 같은 함수 안에서
    const sum = Object.assign({ totalMs: Date.now() - t0 }, out);
    console.log('[dispatch] ' + JSON.stringify(sum));
    res.status(out.allOk ? 200 : 500).json(Object.assign({ ok: out.allOk }, sum));
  } catch (err) {
    console.error('[dispatch] 실패: ' + err);
    res.status(500).json({ ok: false, totalMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// =====================================================================
// 성과평가(60%) — 1-가: getPerformanceTest view=ping (1-다부터 view=mine/team/criteria — 아래 performanceView_)
// 설계서 PERFORMANCE_EVAL_DESIGN_v1.md v0.7, 5장·6장·7장(1단계).
// - ping은 관리자(ADMIN_EMAIL)만 호출 가능.
// - 읽기만 한다(getSheetsClient = spreadsheets.readonly). 시트에 아무것도 쓰지 않는다.
// - getCompetencyTest ping과 같은 순서: MRO 본 시트(사용자팀마스터 A2:J + '설정') 1번 →
//   '설정'의 인사평가파일_{연도}로 그해 인사평가 파일 → 인사평가설정 + 성과 탭 3개를 값 읽기 1번.
// - 성과 탭 이름은 고정(5-2)이라 시트 정보(탭 목록) 읽기는 하지 않는다. 탭이 없으면 Google이 400을 돌려주므로
//   그 상태코드·메시지를 그대로 응답에 담는다(SHEET_ACCESS_FAILED).
// - 인코딩 규약(3946행 주석과 같음): MRO 쪽은 이미 인코딩된 상수 그대로, 인사평가 파일 쪽은 날 문자열을 한 번만 인코딩.
// =====================================================================
const performance = require('./lib/performance');

exports.getPerformanceTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, view, year } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    // 1-다: 보기 기능은 별도 처리 함수로 (ping 경로는 아래 그대로 유지 — getCompetencyTest와 같은 구조)
    if (view === 'mine' || view === 'team' || view === 'criteria') {
      await performanceView_(req, res, auth, t0, timings, view, year);
      return;
    }
    // 3-가: 팀장 [실적 입력] 탭 — 아래 performanceInput_ (팀장·관리자만)
    if (view === 'input') {
      await performanceInput_(req, res, auth, t0, timings, year);
      return;
    }
    // 4단계: 인사평가 설정 › 성과평가 구역 — 아래 performanceSettings_ (관리자만)
    if (view === 'settings') {
      await performanceSettings_(req, res, auth, t0, timings);
      return;
    }
    if (view !== 'ping') {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', view: view || null });
      return;
    }
    if (String(auth.email || '').trim().toLowerCase() !== ADMIN_EMAIL) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'FORBIDDEN' });
      return;
    }

    // 1) MRO 본 시트: 사용자팀마스터 A2:J(J = 사무소) + '설정' A2:C — 역량평가 보기와 같은 범위
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
      return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
    });
    const settingRows = (mro[1] && mro[1].values) || [];
    const targetYear = Number(year) || competency.seoulYear();
    const fileId = competency.findFileId(settingRows, targetYear);
    if (!fileId) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'PERF_SETTINGS_MISSING',
        detail: "'설정' 탭에 " + competency.FILE_KEY_PREFIX + targetYear + ' 키가 없음', year: targetYear });
      return;
    }
    // 5-1절: 전년은 전년도 파일에서 읽는다. 전년도 파일 설정이 없으면(2026 → 2025 파일 없음) 이 파일의 전년 줄을 읽는다.
    const prevFileId = competency.findFileId(settingRows, targetYear - 1);

    // 2) 그해 인사평가 파일: 인사평가설정 + 성과 탭 3개 (값 읽기 1번, 숫자는 서식 없이)
    const ranges = [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C',
      competency.quoteTab(performance.TAB_MONTHLY) + '!1:1',
      competency.quoteTab(performance.TAB_CLOSE) + '!1:1',
      competency.quoteTab(performance.TAB_CRITERIA) + '!A1:F30'].map(encodeURIComponent);
    const c0 = Date.now();
    let vr;
    try {
      vr = await batchGetValues(client, fileId, ranges, { unformatted: true });
    } catch (e) {
      const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
      const msg = String((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || e);
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED',
        httpStatus: httpStatus, detail: msg.slice(0, 300), year: targetYear, fileId: fileId });
      return;
    }
    timings.perfSheetMs = Date.now() - c0;

    const settingsRows = (vr[0] && vr[0].values) || [];
    const tabs = [performance.TAB_MONTHLY, performance.TAB_CLOSE, performance.TAB_CRITERIA].map(function (tab, i) {
      return performance.checkHeaders(tab, ((vr[i + 1] && vr[i + 1].values) || [])[0]);
    });
    const criteria = performance.parseCriteria((vr[3] && vr[3].values) || []);
    const unit = performance.readUnitModes(settingsRows);
    const publish = performance.readPublishDays(settingsRows);
    const perfSettings = settingsRows.filter(function (r) {
      const k = String((r && r[0]) || '').trim();
      return k.indexOf(performance.UNIT_KEY_PREFIX) === 0 || k === performance.PUBLISH_DAYS_KEY;
    });

    res.status(200).json({
      ok: tabs.every(function (t) { return t.ok; }) && criteria.ok && unit.bad.length === 0 && publish.valid,
      serverMs: Date.now() - t0, timings,
      year: targetYear, fileId: fileId, prevYearFile: prevFileId ? 'found' : 'none (전년 줄은 이 파일에서 읽음)',
      tabs: tabs,
      criteria: { ok: criteria.ok, sum: criteria.sum, maxPoints: criteria.maxPoints, errors: criteria.errors,
        items: criteria.items.map(function (it) { return { key: it.key, name: it.name, group: it.group, groupWeight: it.groupWeight, ratio: it.ratio, grades: it.gradesText }; }) },
      settings: { rows: perfSettings, unitModes: unit.modes, badUnitRows: unit.bad, publishDays: publish.days, publishDaysValid: publish.valid },
      offices: performance.officeSummary(users, unit.modes)
    });
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// =====================================================================
// 성과평가 1-다: getPerformanceTest 보기 (view = mine / team / criteria). 설계서 v0.7 3-2(보기 권한)·4장(화면)·6-2(읽기 흐름).
//   mine     : 일반·담당·팀장(+관리자) — 자기 팀. 숫자(매출·이익·인원·비율·팀 비용)는 팀장·관리자는 항상,
//              일반·담당은 실적 공개 기간(마감한 날 ~ +성과공개일수)에만 응답에 넣는다(lib/performance.js buildView).
//              관리자만 previewRole:'일반'으로 "자기 팀 팀원이 받는 응답"을 미리 볼 수 있다(다른 사람으로 로그인하지 않고 권한 거름 확인용).
//   team     : 임원·관리자 — body.team 한 팀(없거나 모르는 팀이면 첫 팀) + 팀 칩 목록. 숫자 항상. 보기만.
//   criteria : 활성 사용자 누구나 — 성과-평가기준 탭(관리자만 오류 줄 내용).
// 읽기만 한다. 읽기 횟수: MRO 본 시트 1번 + 그해 인사평가 파일 1번(+ 전년도 파일이 '설정'에 있을 때만 1번).
// 인코딩 규약(3945행·4655행 주석과 같음): MRO 쪽은 이미 인코딩된 상수 그대로, 인사평가 파일 쪽은 날 문자열을 한 번만 인코딩.
// =====================================================================
async function performanceView_(req, res, auth, t0, timings, view, year) {
  const body = req.body || {};
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const users = ((mro[0] && mro[0].values) || []).filter(function (r) { return r && r[0]; }).map(function (r) {
    return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
  });
  const me = String(auth.email || '').trim().toLowerCase();
  const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === me; });
  if (!viewer) { fail('USER_NOT_FOUND'); return; }
  if (viewer.status !== '활성') { fail('FORBIDDEN'); return; }
  const isAdmin = me === ADMIN_EMAIL;
  // previewRole은 mine에만 적용. team(임원 화면)에 같이 보내면 미리보기를 쓰지 않고 previewIgnored로 알린다(화면 경고 띠).
  const previewIgnored = isAdmin && body.previewRole === '일반' && view !== 'mine';
  const preview = isAdmin && body.previewRole === '일반' && view === 'mine';
  const role = preview ? '일반' : String(viewer.role || '');
  if (view === 'mine' && ['일반', '담당', '팀장'].indexOf(role) < 0 && !isAdmin) { fail('FORBIDDEN'); return; }
  if (view === 'team' && role !== '임원' && !isAdmin) { fail('FORBIDDEN'); return; }

  // 연도: 화면이 보낸 year(없으면 올해). 올해보다 큰 해 = BAD_YEAR. 보기만이라 지난해 마감 판단(역량 competencyYear_)은 쓰지 않는다.
  const settingRows = (mro[1] && mro[1].values) || [];
  const nowMs = Date.now();
  const thisYear = competency.seoulYear(nowMs);
  const y = (year === undefined || year === null || year === '') ? thisYear : Number(year);
  if (!Number.isInteger(y) || y > thisYear) { fail('BAD_YEAR', { year: y }); return; }
  const fileId = competency.findFileId(settingRows, y);
  if (!fileId) { fail('PERF_SETTINGS_MISSING', { year: y }); return; }
  const prevFileId = view === 'criteria' ? null : competency.findFileId(settingRows, y - 1); // 5-1절: 전년은 전년도 파일(있을 때만)

  const ranges = [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C',
    competency.quoteTab(performance.TAB_MONTHLY) + '!A2:L',
    competency.quoteTab(performance.TAB_CLOSE) + '!A2:F',
    competency.quoteTab(performance.TAB_CRITERIA) + '!A1:F30'].map(encodeURIComponent);
  const c0 = Date.now();
  let vr, prevVr = null;
  try {
    vr = await batchGetValues(client, fileId, ranges, { unformatted: true });
    if (prevFileId) prevVr = await batchGetValues(client, prevFileId, [encodeURIComponent(competency.quoteTab(performance.TAB_MONTHLY) + '!A2:L')], { unformatted: true });
  } catch (e) {
    const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
    fail('SHEET_ACCESS_FAILED', { httpStatus: httpStatus, year: y }); return;
  }
  timings.perfSheetMs = Date.now() - c0;
  const settingsRows = (vr[0] && vr[0].values) || [];
  const criteria = performance.parseCriteria((vr[3] && vr[3].values) || []);
  const base = { ok: true, view: view, year: y, years: competency.yearsFromSettings(settingRows, thisYear),
    viewer: { name: viewer.name, role: role, team: viewer.team, office: viewer.office }, preview: preview, previewIgnored: previewIgnored };
  // 2026-11-18 팀장 겸임 2차: 겸임 팀장(미리보기 아님)은 맡은 팀마다 따로 본다 — body.team이 맡은 팀이면 그 팀, 아니면 소속팀. myTeams = 화면 팀 버튼
  const leadTeams = !preview && role === '팀장' && Array.isArray(viewer.teams) && viewer.teams.length > 1 ? viewer.teams : null;
  if (leadTeams) base.myTeams = leadTeams;

  if (view === 'criteria') {
    res.status(200).json(Object.assign(base, { serverMs: Date.now() - t0, timings,
      criteria: { ok: criteria.ok, sum: criteria.sum, maxPoints: criteria.maxPoints, errors: isAdmin ? criteria.errors : [],
        items: criteria.items.map(function (it) { return { key: it.key, name: it.name, group: it.group, groupWeight: it.groupWeight, ratio: it.ratio, grades: it.gradesText, maxPts: Math.round(it.groupWeight * it.ratio * 1000) / 10 }; }) } }));
    return;
  }

  const modes = performance.readUnitModes(settingsRows).modes;
  const closeRows = (vr[2] && vr[2].values) || [];
  const teams = performance.teamsOf(users);
  let team = String(viewer.team || '').trim();
  if (leadTeams && leadTeams.indexOf(String(body.team || '').trim()) >= 0) team = String(body.team).trim();
  if (view === 'team') team = teams.indexOf(String(body.team || '').trim()) >= 0 ? String(body.team).trim() : (teams[0] || '');
  const mode = performance.unitModeOf(modes, team);
  const out = performance.buildView({
    criteria: criteria, mode: mode, team: team, year: y, users: users, closeRows: closeRows,
    rows: (vr[1] && vr[1].values) || [], prevRows: prevVr ? ((prevVr[0] && prevVr[0].values) || []) : null,
    publishDays: performance.readPublishDays(settingsRows).days, today: competency.seoulIsoDate(nowMs),
    showAll: view === 'team' || (!preview && (role === '팀장' || isAdmin)),
    myKey: view === 'team' ? '' : (mode === '사무소' ? String(viewer.office || '').trim() : me)
  });
  if (out.ok === false && out.error === 'PERF_CRITERIA_INVALID') { fail('PERF_CRITERIA_INVALID', { year: y, errors: isAdmin ? criteria.errors : [] }); return; }
  const extra = view === 'team' ? { teams: teams.map(function (t) { return { team: t, mode: performance.unitModeOf(modes, t), closeMonth: performance.readClose(closeRows, t, y).month }; }) } : {};
  res.status(200).json(Object.assign(base, { serverMs: Date.now() - t0, timings }, out, extra, { ok: out.ok !== false }));
}

// =====================================================================
// 성과평가 3-가: 실적 입력·월 마감·팀 설정. 설계서 v0.7 3-3(쓰기 권한)·4-2·4-3·6-3(쓰기 흐름).
// 2026-11-12 재홍님 결정: ① 마감·풀기는 한 달씩 ② 개인 '근무' 해제 = 칸 비우기 ③ 전년도 파일이 없으면 그해 파일에 전년 실적 입력(마감 없음)
//   ④ 올해는 이번 달까지만 입력. 계산·검사는 lib/performance.js(planMonthWrite·closeMissing·planClose·planOffices).
// 3-다(비고, 2026-11-12 시안 승인): 성과-월실적 L열. 열린 달은 saveMonth에 함께, 마감한 달은 saveNote(J~L 3칸)만. 전년 기준 실적은 비고 없음.
// 쓰기 API: values:batchUpdate(RAW) — 역량평가 2-가부터 쓰는 것과 같음(4051행 주석에 공식 문서 확인). 새 API 없음.
// 잠금 writeLocks/performanceEval(설계서 5-4) + 중복 방지 writeIdempotency. 줄 번호는 화면에서 받지 않고 잠금 안에서 탭을 다시 읽어 찾는다.
// =====================================================================
const PERF_LOCK_NAME = 'performanceEval';
const PERF_LOCK_WAIT_MS = 10000;
const PERF_LOCK_STALE_MS = 60000;
const PERF_LOCK_POLL_MS = 200;

// 쓸 해와 파일. 올해 = 그해 파일(이번 달까지). 작년 = 작년 파일이 있으면 1월 유예 기간만(competencyYear_, 12월까지),
// 작년 파일이 없으면(2026 → 2025) 올해 파일에 연도 작년으로(baseline — 마감 없음, 결정 ③). 그 밖은 YEAR_CLOSED·BAD_YEAR.
async function perfWriteYear_(client, settingRows, reqYear, nowMs) {
  const thisYear = competency.seoulYear(nowMs);
  const y = (reqYear === undefined || reqYear === null || reqYear === '') ? thisYear : Number(reqYear);
  if (!Number.isInteger(y) || y > thisYear) return { ok: false, error: 'BAD_YEAR', year: y };
  if (y === thisYear) {
    const fileId = competency.findFileId(settingRows, y);
    if (!fileId) return { ok: false, error: 'PERF_SETTINGS_MISSING', year: y };
    return { ok: true, year: y, fileId: fileId, kind: 'current', maxMonth: Number(competency.seoulIsoDate(nowMs).slice(5, 7)) };
  }
  if (y === thisYear - 1) {
    if (!competency.findFileId(settingRows, y)) {
      const fileId = competency.findFileId(settingRows, thisYear);
      if (!fileId) return { ok: false, error: 'PERF_SETTINGS_MISSING', year: thisYear };
      return { ok: true, year: y, fileId: fileId, kind: 'baseline', maxMonth: 12 };
    }
    const yr = await competencyYear_(client, settingRows, y, nowMs, true);
    if (!yr.ok) return { ok: false, error: yr.error === 'COMPETENCY_SETTINGS_MISSING' ? 'PERF_SETTINGS_MISSING' : yr.error, year: y };
    return { ok: true, year: y, fileId: yr.fileId, kind: 'grace', maxMonth: 12 };
  }
  return { ok: false, error: 'YEAR_CLOSED', year: y };
}
// 입력 화면 연도 칸: 올해 + (작년 파일이 없으면 작년 baseline, 있으면 1월 유예 중일 때만 작년)
async function perfInputYears_(client, settingRows, nowMs) {
  const thisYear = competency.seoulYear(nowMs);
  const out = [{ year: thisYear, kind: 'current' }];
  const prev = await perfWriteYear_(client, settingRows, thisYear - 1, nowMs);
  if (prev.ok) out.push({ year: thisYear - 1, kind: prev.kind });
  return out;
}
// 팀장 = 자기 팀, 관리자 = body.team(아는 팀이면) 아니면 자기 팀. 그 밖 FORBIDDEN. 팀장이 다른 팀을 보내면 FORBIDDEN_TEAM
function perfLeadTeam_(viewer, users, isAdmin, reqTeam) {
  if (!viewer) return { ok: false, error: 'USER_NOT_FOUND' };
  if (viewer.status !== '활성') return { ok: false, error: 'FORBIDDEN' };
  const own = String(viewer.team || '').trim(), want = String(reqTeam || '').trim();
  if (isAdmin) return { ok: true, team: want && performance.teamsOf(users).indexOf(want) >= 0 ? want : own };
  if (viewer.role !== '팀장') return { ok: false, error: 'FORBIDDEN' };
  const mine = Array.isArray(viewer.teams) && viewer.teams.length ? viewer.teams : [own]; // 2026-11-18 겸임 팀장 = 맡은 팀 전부
  if (want && mine.indexOf(want) < 0) return { ok: false, error: 'FORBIDDEN_TEAM' };
  return { ok: true, team: want || own, myTeams: mine.length > 1 ? mine : undefined };
}
function perfUsers_(values) {
  return (values || []).filter(function (r) { return r && r[0]; }).map(function (r) {
    return { email: r[0], name: r[1], role: r[2], team: r[3], status: r[4], office: r[9] || '', teams: teamsLib.teamsOf(r[3], r[teamsLib.EXTRA_COL]) };
  });
}
// 인사평가 파일: 인사평가설정 + 성과-월실적 A2:L(L = 비고, 3-다) + 성과-마감 A2:F (서식 없이, 1번)
async function perfReadFile_(client, fileId) {
  const vr = await batchGetValues(client, fileId, [competency.quoteTab(competency.SETTINGS_TAB) + '!A1:C',
    competency.quoteTab(performance.TAB_MONTHLY) + '!A2:L',
    competency.quoteTab(performance.TAB_CLOSE) + '!A2:F'].map(encodeURIComponent), { unformatted: true });
  return { settings: (vr[0] && vr[0].values) || [], monthly: (vr[1] && vr[1].values) || [], close: (vr[2] && vr[2].values) || [] };
}
async function perfBatchWrite_(spreadsheetId, data) {
  const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const wclient = await wauth.getClient();
  const resp = await wclient.request({
    url: 'https://sheets.googleapis.com/v4/spreadsheets/' + spreadsheetId + '/values:batchUpdate',
    method: 'POST',
    data: { valueInputOption: 'RAW', data: data }
  });
  return Number(resp && resp.data && resp.data.totalUpdatedCells) || 0;
}

// getPerformanceTest view=input — 팀장 [실적 입력] 탭: 고른 해·달의 표 + 달마다 입력·마감 상태 + 마감 전 빈칸 목록
async function performanceInput_(req, res, auth, t0, timings, year) {
  const body = req.body || {};
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const users = perfUsers_(mro[0] && mro[0].values);
  const me = String(auth.email || '').trim().toLowerCase();
  const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === me; });
  const lead = perfLeadTeam_(viewer, users, me === ADMIN_EMAIL, body.team);
  if (!lead.ok) { fail(lead.error); return; }
  const settingRows = (mro[1] && mro[1].values) || [];
  const nowMs = Date.now();
  const target = await perfWriteYear_(client, settingRows, year, nowMs);
  if (!target.ok) { fail(target.error, { year: target.year }); return; }
  let f;
  const c0 = Date.now();
  try { f = await perfReadFile_(client, target.fileId); } catch (e) {
    fail('SHEET_ACCESS_FAILED', { httpStatus: (e && e.response && e.response.status) || (e && e.code) || null }); return;
  }
  timings.perfSheetMs = Date.now() - c0;
  const mode = performance.unitModeOf(performance.readUnitModes(f.settings).modes, lead.team);
  const close = target.kind === 'baseline' ? { month: null, closedAt: '' } : performance.readClose(f.close, lead.team, target.year);
  const closeMonth = close.month || 0;
  let month = Number(body.month);
  if (!Number.isInteger(month) || month < 1 || month > target.maxMonth) month = target.kind === 'baseline' ? 1 : Math.min(target.maxMonth, closeMonth + 1);
  const view = performance.inputView({ users: users, rows: f.monthly, team: lead.team, mode: mode, year: target.year, month: month });
  const p = { rows: f.monthly, users: users, team: lead.team, mode: mode, year: target.year, month: closeMonth + 1 };
  res.status(200).json(Object.assign({ ok: true, view: 'input', serverMs: Date.now() - t0, timings,
    years: await perfInputYears_(client, settingRows, nowMs), kind: target.kind, maxMonth: target.maxMonth,
    closeMonth: closeMonth, closedAt: close.closedAt,
    nextClose: target.kind === 'baseline' || closeMonth >= target.maxMonth ? null : { month: closeMonth + 1, missing: performance.closeMissing(p) } }, view));
}

// getPerformanceTest view=settings — 관리자 인사평가 설정 화면의 성과평가 구역(설계서 4-6절, 4단계).
// 올해 인사평가 파일의 인사평가설정·성과-월실적을 읽어 팀별 평가 단위·잠금(실적 있음)·공개 일수를 돌려준다. 읽기만.
async function performanceSettings_(req, res, auth, t0, timings) {
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  if (String(auth.email || '').trim().toLowerCase() !== ADMIN_EMAIL) { fail('FORBIDDEN'); return; }
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const users = perfUsers_(mro[0] && mro[0].values);
  const settingRows = (mro[1] && mro[1].values) || [];
  const nowMs = Date.now();
  const target = await perfWriteYear_(client, settingRows, undefined, nowMs); // 올해 파일
  if (!target.ok) { fail(target.error, { year: target.year }); return; }
  let f;
  const c0 = Date.now();
  try { f = await perfReadFile_(client, target.fileId); } catch (e) {
    fail('SHEET_ACCESS_FAILED', { httpStatus: (e && e.response && e.response.status) || (e && e.code) || null }); return;
  }
  timings.perfSheetMs = Date.now() - c0;
  const v = performance.settingsView({ settingsRows: f.settings, users: users, monthlyRows: f.monthly });
  // 마감 메일(2026-11-13): 켜짐·시험 여부(시험 주소는 보내지 않음) + 최근 발송 기록 1건(Firestore perfCloseMails, 읽기 1번)
  const mailSet = perfCloseMail.readMailSettings(f.settings);
  let last = null;
  try {
    const q = await firestore.collection(PERF_CLOSE_MAILS).orderBy('updatedAt', 'desc').limit(1).get();
    if (!q.empty) {
      const d = q.docs[0].data();
      last = { test: d.test === true, year: d.year, team: d.team, month: d.month, closeDate: d.closeDate, status: d.status,
        sent: (d.sentTo || []).length, failed: d.failed || 0, recipientCount: d.recipientCount || 0,
        at: d.updatedAt && d.updatedAt.toMillis ? performance.seoulStamp(d.updatedAt.toMillis()) : '' };
    }
  } catch (e) { last = null; }
  v.closeMail = { enabled: mailSet.enabled, testMode: !!mailSet.testRecipient, last: last };
  res.status(200).json(Object.assign({ ok: true, view: 'settings', serverMs: Date.now() - t0, timings, year: target.year }, v));
}

exports.savePerformanceTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const b = req.body || {};
    const auth = await authenticateSession(firestore, b.sessionToken);
    if (!auth.ok) { res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth)); return; }
    const timings = Object.assign({}, auth.timings);
    if (['saveMonth', 'saveNote', 'close', 'reopen', 'saveOffices', 'saveSettings'].indexOf(b.action) < 0) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', action: b.action || null }); return;
    }
    if (!b.idempotencyKey) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' }); return; }
    const result = await withIdempotency(firestore, b.idempotencyKey, 'performance_' + b.action, async function () {
      const client = await getSheetsClient();
      const m0 = Date.now();
      const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
      timings.mroSheetMs = Date.now() - m0;
      const users = perfUsers_(mro[0] && mro[0].values);
      const me = String(auth.email || '').trim().toLowerCase();
      const viewer = users.find(function (u) { return String(u.email || '').trim().toLowerCase() === me; });
      const lead = perfLeadTeam_(viewer, users, me === ADMIN_EMAIL, b.team);
      if (!lead.ok) return lead;
      if (b.action === 'saveSettings' && me !== ADMIN_EMAIL) return { ok: false, error: 'FORBIDDEN' }; // 4단계: 설정은 관리자만
      const settingRows = (mro[1] && mro[1].values) || [];
      const nowMs = Date.now();
      // saveOffices·saveSettings는 그해(올해) 파일. 나머지는 고른 해의 파일.
      const target = await perfWriteYear_(client, settingRows, b.action === 'saveOffices' || b.action === 'saveSettings' ? undefined : b.year, nowMs);
      if (!target.ok) return target;
      const holderId = crypto.randomUUID();
      const gotLock = await acquireLock(firestore, PERF_LOCK_NAME, holderId, { waitMs: PERF_LOCK_WAIT_MS, staleMs: PERF_LOCK_STALE_MS, pollMs: PERF_LOCK_POLL_MS });
      if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
      try {
        let f;
        const c0 = Date.now();
        try { f = await perfReadFile_(client, target.fileId); } catch (e) {
          return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: (e && e.response && e.response.status) || (e && e.code) || null };
        }
        timings.perfSheetMs = Date.now() - c0;
        // 4단계: 인사평가설정 탭 성과 키 저장 — 같은 잠금(performanceEval) 안에서 다시 읽은 값으로 계획(평가 단위를 읽는 saveMonth와 겹치지 않게)
        if (b.action === 'saveSettings') {
          const plan = performance.planSettingsWrite({ settingsRows: f.settings, users: users, monthlyRows: f.monthly, units: b.units, publishDays: b.publishDays, closeMailHour: b.closeMailHour, closeMailEnabled: b.closeMailEnabled });
          if (!plan.ok) return plan;
          const w0s = Date.now();
          const n = await perfBatchWrite_(target.fileId, plan.writes.map(function (w) {
            const range = w.col === 'B' ? 'B' + w.row : 'A' + w.row + ':C' + w.row;
            return { range: competency.quoteTab(competency.SETTINGS_TAB) + '!' + range, values: [w.values] };
          }));
          timings.writeMs = Date.now() - w0s;
          const want = plan.writes.reduce(function (a, w) { return a + w.values.length; }, 0);
          if (n !== want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, changed: plan.changed };
        }
        const mode = performance.unitModeOf(performance.readUnitModes(f.settings).modes, lead.team);
        const w0 = Date.now();
        if (b.action === 'saveOffices') {
          if (mode !== '사무소') return { ok: false, error: 'NOT_OFFICE_TEAM' };
          // 잠금 안에서 사용자팀마스터를 다시 읽어 이메일로 줄을 찾는다(6-3) — J{줄} 한 칸씩만 쓴다
          const fresh = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE]);
          const plan = performance.planOffices({ userRows: (fresh[0] && fresh[0].values) || [], team: lead.team, changes: b.changes });
          if (!plan.ok) return plan;
          if (!plan.writes.length) return { ok: true, updatedCells: 0, changed: [] };
          const n = await perfBatchWrite_(SPREADSHEET_ID, plan.writes.map(function (w) { return { range: competency.quoteTab(SHEET_USER_NAME) + '!J' + w.row, values: [[w.value]] }; }));
          timings.writeMs = Date.now() - w0;
          if (n !== plan.writes.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, changed: plan.writes.map(function (w) { return { email: w.email, office: w.value }; }) };
        }
        const closeMonth = target.kind === 'baseline' ? 0 : (performance.readClose(f.close, lead.team, target.year).month || 0);
        const month = Number(b.month);
        if (b.action === 'saveMonth') {
          if (!Number.isInteger(month) || month < 1 || month > target.maxMonth) return { ok: false, error: month > target.maxMonth ? 'MONTH_FUTURE' : 'BAD_MONTH' };
          if (month <= closeMonth) return { ok: false, error: 'MONTH_CLOSED', closeMonth: closeMonth };
          const plan = performance.planMonthWrite({ rows: f.monthly, users: users, team: lead.team, mode: mode, year: target.year, month: month,
            entries: b.entries, teamCost: b.teamCost, who: me, nowMs: nowMs, noNote: target.kind === 'baseline' });
          if (!plan.ok) return plan;
          const n = await perfBatchWrite_(target.fileId, plan.writes.map(function (w) {
            return { range: competency.quoteTab(performance.TAB_MONTHLY) + '!A' + w.row + ':L' + w.row, values: [w.values] };
          }));
          timings.writeMs = Date.now() - w0;
          if (n !== plan.writes.length * performance.MONTHLY_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, rows: plan.writes.length };
        }
        // 3-다: 마감한 달 비고만 저장 — 숫자·마감 상태는 건드리지 않고 그 줄 J~L(수정자·수정일시·비고)만 쓴다
        if (b.action === 'saveNote') {
          if (target.kind === 'baseline') return { ok: false, error: 'NO_NOTE_FOR_BASELINE' };
          if (!Number.isInteger(month) || month < 1 || month > target.maxMonth) return { ok: false, error: 'BAD_MONTH' };
          if (month > closeMonth) return { ok: false, error: 'MONTH_NOT_CLOSED', closeMonth: closeMonth };
          const plan = performance.planNoteWrite({ rows: f.monthly, users: users, team: lead.team, mode: mode, year: target.year, month: month,
            entries: b.entries, who: me, nowMs: nowMs });
          if (!plan.ok) return plan;
          const n = await perfBatchWrite_(target.fileId, plan.writes.map(function (w) {
            return { range: competency.quoteTab(performance.TAB_MONTHLY) + '!J' + w.row + ':L' + w.row, values: [w.values] };
          }));
          timings.writeMs = Date.now() - w0;
          if (n !== plan.writes.length * performance.NOTE_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, rows: plan.writes.length };
        }
        // close / reopen (결정 ①: 한 달씩. baseline(전년 기준 실적)은 마감 없음)
        if (target.kind === 'baseline') return { ok: false, error: 'NO_CLOSE_FOR_BASELINE' };
        if (b.action === 'close') {
          const missing = performance.closeMissing({ rows: f.monthly, users: users, team: lead.team, mode: mode, year: target.year, month: month });
          if (month === closeMonth + 1 && missing.length) return { ok: false, error: 'MONTH_INCOMPLETE', missing: missing };
        }
        const plan = performance.planClose({ closeRows: f.close, team: lead.team, year: target.year, action: b.action, month: month, who: me, nowMs: nowMs, maxMonth: target.maxMonth });
        if (!plan.ok) return plan;
        const n = await perfBatchWrite_(target.fileId, [{ range: competency.quoteTab(performance.TAB_CLOSE) + '!A' + plan.write.row + ':F' + plan.write.row, values: [plan.write.values] }]);
        timings.writeMs = Date.now() - w0;
        if (n !== performance.CLOSE_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
        return { ok: true, updatedCells: n, closeMonth: plan.closeMonth };
      } finally {
        await releaseLock(firestore, PERF_LOCK_NAME, holderId);
      }
    });
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// =====================================================================
// 실적 관리 › 주간 실적 1-가 (2026-11-17 재홍님 결정): getWeeklySalesTest — 연결 시험(ping)만. 읽기 전용, 쓰기 없음.
// - MRO 본 시트 '설정'의 실적관리파일_{연도}로 그해 실적 파일을 찾고, 탭 5개 머리글·실적-설정 값·고객사/계획 연결을 점검.
// - 관리자만. 보기(view)·입력은 1-나 이후(getPerformanceTest의 1-가 ping → 1-나 view와 같은 순서).
// =====================================================================
const weeklySales = require('./lib/weeklySales');
const confirmedSales = require('./lib/confirmedSales'); // 2026-11-23 확정 실적
const confirmedMail = require('./lib/confirmedMail'); // 2026-11-25 확정 실적 알림 메일(올림·담당 모두 확정)
const stockMail = require('./lib/stockMail'); // 2026-12-07 재고·선매출 3단계 알림 메일(올림·독촉·모두 완료)
const salesTodo = require('./lib/salesTodo'); // 2026-11-30 실적 관리 팀장 할 일 NEW(주간 팀 확정 대기·확정 최종 확정 대기)
// 할 일 문서 켜기/끄기. 실패해도 저장은 성공(배지만 늦게 맞음) — 로그만 남김. 끌 때는 문서가 있을 때만 지움
async function salesTodoSync_(id, on, data) {
  try {
    const ref = firestore.collection(salesTodo.COLL).doc(id);
    if (on) { await ref.set(Object.assign({}, data, { updatedAt: FieldValue.serverTimestamp() })); return 'ON'; }
    const snap = await ref.get();
    if (!snap.exists) return 'NONE';
    await ref.delete(); return 'OFF';
  } catch (e) { console.error('[salesTodo] ' + id + ' 갱신 실패(무시): ' + e); return 'FAILED'; }
}
// 확정 실적 알림 메일 예약(Firestore confirmedSalesMails). 실제 발송은 issueMailBatchTest의 runConfirmedMail_(회사 메일 비밀번호가 그 함수에만 연결).
// 실패해도 올리기·확정은 그대로 성공(로그만) — 메일은 부가 기능
async function cfMailMark_(kind, year, month, team, make) {
  try {
    const ref = firestore.collection(confirmedMail.COLL).doc(confirmedMail.docId(kind, year, month, team));
    const snap = await ref.get();
    const rec = make(snap.exists ? snap.data() : null);
    if (rec) await ref.set(Object.assign(rec, { updatedAt: FieldValue.serverTimestamp() }));
    return rec ? 'pending' : 'none';
  } catch (e) { console.error('[confirmedMail] 예약 실패(' + kind + ' ' + year + '-' + month + ' ' + team + '): ' + String((e && e.message) || e)); return 'error'; }
}
exports.getWeeklySalesTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const { sessionToken, view, year } = req.body || {};
    const auth = await authenticateSession(firestore, sessionToken);
    if (!auth.ok) {
      res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth));
      return;
    }
    const timings = Object.assign({}, auth.timings);
    // 1-나: 조회 화면(임원·팀장·관리자) — 아래 weeklySalesReport_
    if (view === 'report') {
      await weeklySalesReport_(req, res, auth, t0, timings);
      return;
    }
    // 2단계: [우리 팀 입력] 탭(팀장·관리자) — 아래 weeklySalesInput_
    if (view === 'input') {
      await weeklySalesInput_(req, res, auth, t0, timings);
      return;
    }
    // 2026-11-23 확정 실적: 관리자·임원(최종 확정된 달만)·팀장·담당(자기 고객사) — 아래 confirmedView_
    if (view === 'confirmed') {
      await confirmedView_(req, res, auth, t0, timings);
      return;
    }
    // 2026-12-05 재고·선매출: 관리자·임원·팀장 + 올리기 권한자 — 아래 stockView_
    if (view === 'stock') {
      await stockView_(req, res, auth, t0, timings);
      return;
    }
    // 2단계: 메뉴 NEW — 가장 최근 '4팀 완료' 주차 키만(Firestore 문서 1개, 시트 안 읽음, 숫자 없음)
    if (view === 'badge') {
      const snap = await firestore.collection(WEEKLY_STATE).doc('latest').get();
      const d = snap.exists ? snap.data() : null;
      // 2026-11-30 팀장 할 일(salesTodo, 나를 받는 사람으로 적은 문서만 — 시트 안 읽음)
      let todos = [];
      try {
        const ts = await firestore.collection(salesTodo.COLL).where('recipients', 'array-contains', String(auth.email || '').trim().toLowerCase()).get();
        todos = salesTodo.forBadge(ts.docs.map(function (x) { return { id: x.id, data: x.data() }; }), Date.now());
      } catch (te) { console.error('[salesTodo] 배지 읽기 실패(무시): ' + te); }
      // 2026-12-07 재고·선매출 3단계: 임원 NEW용 팀별 마지막 최종 확정(문서 1개 — 화면이 기기별로 본 것과 비교)
      let stockFinals = [];
      try { const fs = await firestore.collection(STOCK_STATE).doc('finals').get(); const fd = fs.exists ? fs.data() : {}; stockFinals = Object.keys(fd).filter(function (t) { return fd[t] && fd[t].key; }).map(function (t) { return { team: t, ym: fd[t].ym, at: fd[t].at, key: fd[t].key }; }); }
      catch (fe) { console.error('[stockFinal] 배지 읽기 실패(무시): ' + fe); }
      res.status(200).json({ ok: true, serverMs: Date.now() - t0, timings, key: d ? d.key : null, year: d ? d.year : null, month: d ? d.month : null, label: d ? d.label : null, todos: todos, stockFinals: stockFinals });
      return;
    }
    if (view !== 'ping' && view !== 'settings') { // settings: 2026-11-23 실적 관리 › 실적 설정(관리자) — ping과 같은 읽기 + 시트 줄 그대로
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', view: view || null });
      return;
    }
    if (String(auth.email || '').trim().toLowerCase() !== ADMIN_EMAIL) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'FORBIDDEN' });
      return;
    }
    const client = await getSheetsClient();
    const m0 = Date.now();
    const mro = await batchGetValues(client, SPREADSHEET_ID, [POLL_SETTINGS_RANGE]);
    timings.mroSheetMs = Date.now() - m0;
    const targetYear = Number(year) || competency.seoulYear();
    const fileId = weeklySales.findFileId((mro[0] && mro[0].values) || [], targetYear);
    if (!fileId) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SALES_FILE_MISSING',
        detail: "'설정' 탭에 " + weeklySales.FILE_KEY_PREFIX + targetYear + ' 키가 없음', year: targetYear });
      return;
    }
    const q = competency.quoteTab;
    const ranges = weeklySales.TABS.map(function (t) { return q(t) + '!1:1'; })
      .concat([q(weeklySales.TAB_SETTINGS) + '!A2:C', q(weeklySales.TAB_CUSTOMERS) + '!A2:L', q(weeklySales.TAB_PLAN) + '!A2:C'])
      .map(encodeURIComponent);
    const s0 = Date.now();
    let vr;
    try {
      vr = await batchGetValues(client, fileId, ranges, { unformatted: true });
    } catch (e) {
      const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
      const msg = String((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || e);
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED',
        httpStatus: httpStatus, detail: msg.slice(0, 300), year: targetYear, fileId: fileId });
      return;
    }
    timings.salesSheetMs = Date.now() - s0;
    const n = weeklySales.TABS.length;
    const tabs = weeklySales.TABS.map(function (t, i) { return weeklySales.checkHeaders(t, ((vr[i] && vr[i].values) || [])[0]); });
    const settings = weeklySales.readSettings((vr[n] && vr[n].values) || []);
    const link = weeklySales.crossCheck((vr[n + 1] && vr[n + 1].values) || [], (vr[n + 2] && vr[n + 2].values) || [], targetYear);
    const now = weeklySales.currentReport(Date.now(), settings);
    res.status(200).json({
      ok: tabs.every(function (t) { return t.ok; }) && settings.bad.length === 0,
      serverMs: Date.now() - t0, timings, year: targetYear, fileId: fileId,
      tabs: tabs, settings: settings, link: link, now: now,
      settingRows: (vr[n] && vr[n].values) || [], teams: weeklySales.teamsOf((vr[n + 1] && vr[n + 1].values) || []) // 실적 설정 화면: 키·값·설명 그대로(새 줄도 자동으로) · 팀 입력 방식 줄
    });
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// 1-나 (2026-11-17 재홍님 승인): view=report — 주간 실적 조회. 읽기 전용, 쓰기 없음.
// - 볼 수 있는 사람: 관리자 + 활성 임원·팀장 (처음 결정: "팀장 작성 → 임원·팀장(전사) 열람"). 그 밖은 FORBIDDEN.
// - 요청: { year?, month?, week? } — 없으면 서울 오늘 기준 '지금 보고'(currentReport). week = 1.. 또는 '가마감'.
// - 읽기: MRO 본 시트(사용자팀마스터 A2:J + '설정') 1번 + 그해 실적 파일(설정·고객사·계획·주간·진행) 1번.
async function weeklySalesReport_(req, res, auth, t0, timings) {
  const body = req.body || {};
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  timings.mroSheetMs = Date.now() - m0;
  const userRows = (mro[0] && mro[0].values) || [];
  const settingRows = (mro[1] && mro[1].values) || [];
  const email = String(auth.email || '').trim().toLowerCase();
  const isAdmin = email === ADMIN_EMAIL;
  const names = {};
  let me = null;
  userRows.forEach(function (r) {
    const e = String((r && r[0]) || '').trim().toLowerCase();
    if (!e) return;
    names[e] = String(r[1] || '').trim();
    if (e === email) me = { role: String(r[2] || '').trim(), team: String(r[3] || '').trim(), active: String(r[4] || '').trim() === '활성' };
  });
  const canView = isAdmin || (me && me.active && (me.role === '임원' || me.role === '팀장'));
  if (!canView) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'FORBIDDEN' });
    return;
  }
  const nowMs = Date.now();
  const today = weeklySales.seoulToday(nowMs);
  const thisYear = Number(today.slice(0, 4));
  const years = weeklySales.yearsFromSettings(settingRows, thisYear);
  // 연도: 요청 값 → 없으면 오늘 '지금 보고'의 해(기본 규칙으로 먼저 계산, 파일 설정을 읽은 뒤 다시 계산)
  const guess = weeklySales.currentReport(nowMs).current;
  const reqYear = Number(body.year);
  const year = Number.isInteger(reqYear) ? reqYear : (guess ? guess.year : thisYear);
  if (years.indexOf(year) < 0) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SALES_FILE_MISSING', year: year, years: years });
    return;
  }
  const fileId = weeklySales.findFileId(settingRows, year);
  const q = competency.quoteTab;
  const ranges = [q(weeklySales.TAB_SETTINGS) + '!A2:C', q(weeklySales.TAB_CUSTOMERS) + '!A2:L', q(weeklySales.TAB_PLAN) + '!A2:AO',
    q(weeklySales.TAB_WEEKLY) + '!A2:L', q(weeklySales.TAB_PROGRESS) + '!A2:I'].map(encodeURIComponent);
  const s0 = Date.now();
  let vr;
  try {
    vr = await batchGetValues(client, fileId, ranges, { unformatted: true });
  } catch (e) {
    const httpStatus = (e && e.response && e.response.status) || (e && e.code) || null;
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'SHEET_ACCESS_FAILED', httpStatus: httpStatus, year: year });
    return;
  }
  timings.salesSheetMs = Date.now() - s0;
  const settings = weeklySales.readSettings((vr[0] && vr[0].values) || []);
  const nowRep = weeklySales.currentReport(nowMs, settings);
  // 달: 요청 값(1~12) → 없으면 '지금 보고'의 달(그해가 아니면 12월). 그해 올해면 '지금 보고' 달까지만
  const maxMonth = (nowRep.current && nowRep.current.year === year) ? nowRep.current.month : (year < thisYear ? 12 : 0);
  const reqMonth = Number(body.month);
  let month = Number.isInteger(reqMonth) && reqMonth >= 1 && reqMonth <= 12 ? reqMonth : maxMonth;
  if (month < 1 || month > maxMonth) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'NO_REPORT_YET', year: year, years: years });
    return;
  }
  const plan = weeklySales.weekPlan(year, month, settings);
  const opened = plan.filter(function (w) { return w.openDate <= today; }); // 입력이 열린 주차(전주 금요일부터)
  const reqWeek = String(body.week === undefined || body.week === null ? '' : body.week).trim();
  let entry = reqWeek ? opened.find(function (w) { return reqWeek === weeklySales.GAMAGAM ? w.gamagam : (!w.gamagam && String(w.week) === reqWeek); }) : null;
  if (!entry) entry = opened[opened.length - 1] || null;
  if (!entry) {
    res.status(200).json({ ok: false, serverMs: Date.now() - t0, timings, error: 'NO_REPORT_YET', year: year, month: month, years: years });
    return;
  }
  const adminRow = userRows.find(function (r) { return String((r && r[0]) || '').trim().toLowerCase() === ADMIN_EMAIL; });
  const view = weeklySales.buildReportView({
    year: year, month: month, entry: entry, plan: plan, today: today, nowEntry: nowRep.current, settings: settings,
    customers: (vr[1] && vr[1].values) || [], planRows: (vr[2] && vr[2].values) || [],
    weeklyRows: (vr[3] && vr[3].values) || [], progressRows: (vr[4] && vr[4].values) || [],
    names: names, adminEmail: ADMIN_EMAIL, adminTeam: adminRow ? String(adminRow[3] || '').trim() : ''
  });
  res.status(200).json(Object.assign({ ok: true, serverMs: Date.now() - t0, timings, view: 'report', years: years, maxMonth: maxMonth, today: today,
    viewer: { role: isAdmin ? '관리자' : me.role, team: me ? me.team : '', isAdmin: isAdmin, settingsBad: settings.bad.length } }, view));
}

// =====================================================================
// 주간 실적 2단계 (2026-11-17 재홍님 승인): 입력 탭 조회 · saveWeeklySalesTest(save·complete·reopen·addCustomer·updateCustomers) · 16시 알림·결과 메일
// - 잠금: writeLocks/weeklySales (성과평가 performanceEval과 별도, 대기 10초·죽은 잠금 60초)
// - 같은 요청 두 번 처리 방지: withIdempotency (성과평가 savePerformanceTest와 같음)
// - NEW: weeklySalesState/latest = 가장 최근 4팀 완료 주차 키. 메일 1번만: weeklySalesMails/{remind_…|result_…}
// =====================================================================
const WEEKLY_LOCK_NAME = 'weeklySales';
const WEEKLY_LOCK_WAIT_MS = 10000;
const WEEKLY_LOCK_STALE_MS = 60000;
const WEEKLY_LOCK_POLL_MS = 200;
const WEEKLY_STATE = 'weeklySalesState';
const WEEKLY_MAILS = 'weeklySalesMails';

// MRO 본 시트(사용자팀마스터 + '설정') 1번 → 나 · 이름표 · 그해 실적 파일 ID
async function weeklyMro_(client, email, year) {
  const mro = await batchGetValues(client, SPREADSHEET_ID, [COMPETENCY_USER_RANGE, POLL_SETTINGS_RANGE]);
  const userRows = (mro[0] && mro[0].values) || [];
  const users = weeklySales.usersOf(userRows);
  const me = users.find(function (u) { return u.email === email; }) || null;
  const admin = users.find(function (u) { return u.email === ADMIN_EMAIL; }) || null;
  const names = {}; users.forEach(function (u) { names[u.email] = u.name; });
  return { userRows: userRows, me: me, names: names, adminTeam: admin ? admin.team : '', fileId: weeklySales.findFileId((mro[1] && mro[1].values) || [], year) };
}
// 실적 파일 한 번 읽기 (설정·고객사·주간·진행 — 계획은 조회 화면만 쓰므로 여기선 안 읽음)
async function weeklyFile_(client, fileId) {
  const q = competency.quoteTab;
  const vr = await batchGetValues(client, fileId, [q(weeklySales.TAB_SETTINGS) + '!A2:C', q(weeklySales.TAB_CUSTOMERS) + '!A2:L',
    q(weeklySales.TAB_WEEKLY) + '!A2:L', q(weeklySales.TAB_PROGRESS) + '!A2:I'].map(encodeURIComponent), { unformatted: true });
  return { settings: weeklySales.readSettings((vr[0] && vr[0].values) || []), settingRows: (vr[0] && vr[0].values) || [], customers: (vr[1] && vr[1].values) || [],
    weekly: (vr[2] && vr[2].values) || [], progress: (vr[3] && vr[3].values) || [] };
}
// 누가 어느 팀을 입력하나: lib/weeklySales.js leadTeam (확인 3: 관리자가 없는 팀을 보내면 BAD_TEAM)
const weeklyLeadTeam_ = weeklySales.leadTeam;
// 고른 연·월·주차 → 주차 정보. 열린 주차(입력일 ≤ 오늘)만. isCurrent = 오늘 기준 '지금 보고' 주차인지
function weeklyEntry_(year, month, week, settings, nowMs) {
  const today = weeklySales.seoulToday(nowMs);
  const nowRep = weeklySales.currentReport(nowMs, settings).current;
  const y = Number(year) || (nowRep ? nowRep.year : Number(today.slice(0, 4)));
  const m = Number(month) || (nowRep && nowRep.year === y ? nowRep.month : 0);
  if (!Number.isInteger(m) || m < 1 || m > 12) return { ok: false, error: 'NO_REPORT_YET' };
  const plan = weeklySales.weekPlan(y, m, settings);
  const opened = plan.filter(function (w) { return w.openDate <= today; }); // 입력이 열린 주차(전주 금요일부터)
  const wk = String(week === undefined || week === null ? '' : week).trim();
  let entry = wk ? opened.find(function (w) { return wk === weeklySales.GAMAGAM ? w.gamagam : (!w.gamagam && String(w.week) === wk); }) : opened[opened.length - 1];
  if (wk && !entry) return { ok: false, error: plan.some(function (w) { return wk === weeklySales.GAMAGAM ? w.gamagam : String(w.week) === wk; }) ? 'WEEK_NOT_OPEN' : 'BAD_WEEK' };
  if (!entry) return { ok: false, error: 'NO_REPORT_YET' };
  const isCurrent = !!nowRep && nowRep.year === y && nowRep.month === m && nowRep.inputDate === entry.inputDate && nowRep.label === entry.label;
  return { ok: true, year: y, month: m, plan: plan, entry: entry, isCurrent: isCurrent };
}

// getWeeklySalesTest view=input — [우리 팀 입력] 탭. 팀장(자기 팀)·관리자(팀 선택)·담당(3단계 팀의 자기 고객사만, 지금 보고 주차만)
async function weeklySalesInput_(req, res, auth, t0, timings) {
  const b = req.body || {};
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  const email = String(auth.email || '').trim().toLowerCase(), isAdmin = email === ADMIN_EMAIL, nowMs = Date.now();
  const client = await getSheetsClient();
  const guessYear = Number(b.year) || ((weeklySales.currentReport(nowMs).current || {}).year) || competency.seoulYear(nowMs);
  const m0 = Date.now();
  const mro = await weeklyMro_(client, email, guessYear);
  timings.mroSheetMs = Date.now() - m0;
  const asMgr = !isAdmin && !!(mro.me && mro.me.active && mro.me.role === '담당');
  if (!isAdmin && !asMgr && !(mro.me && mro.me.active && mro.me.role === '팀장')) return fail('FORBIDDEN');
  if (!mro.fileId) return fail('SALES_FILE_MISSING', { year: guessYear });
  let f;
  const s0 = Date.now();
  try { f = await weeklyFile_(client, mro.fileId); } catch (e) { return fail('SHEET_ACCESS_FAILED', { httpStatus: (e && e.response && e.response.status) || (e && e.code) || null }); }
  timings.salesSheetMs = Date.now() - s0;
  const en = asMgr ? weeklyEntry_(guessYear, undefined, undefined, f.settings, nowMs) : weeklyEntry_(guessYear, b.month, b.week, f.settings, nowMs); // 담당 = 지금 보고 주차만
  if (!en.ok) return fail(en.error);
  const teams = weeklySales.teamsOf(f.customers);
  const lead = asMgr ? weeklyMgrTeam_(mro.me, teams) : weeklyLeadTeam_(mro.me, isAdmin, b.team, teams);
  if (!lead.ok) return fail(lead.error);
  const mode = weeklySales.modeAt(f.settings, f.progress, lead.team, en.entry); // ⑨ 그 주차에 적용되는 방식
  if (asMgr && mode !== '3단계') {
    // 시트는 이미 3단계인데 이번 주차가 아직 2단계(⑨ 다음 보고 주차부터)면 '언제부터'를 알려 준다 — 2026-11-18 박태영 담당 화면에서 확인된 혼동
    const nx = f.settings.modes[lead.team] === '3단계' ? weeklySales.currentReport(nowMs, f.settings).next : null;
    return fail('MODE_2STEP', { team: lead.team, nextMode: f.settings.modes[lead.team] || '2단계', next: nx ? { year: nx.year, month: nx.month, label: nx.label, openDate: nx.openDate, inputDate: nx.inputDate } : null });
  }
  const view = weeklySales.inputView({ year: en.year, month: en.month, entry: en.entry, plan: en.plan, team: lead.team, customers: f.customers,
    weeklyRows: f.weekly, progressRows: f.progress, names: mro.names, adminEmail: ADMIN_EMAIL, adminTeam: mro.adminTeam, isAdmin: isAdmin, isCurrent: en.isCurrent,
    mode: mode, nextMode: f.settings.modes[lead.team] || '2단계', managerUsers: weeklySales.managerUsersOf(mro.userRows, lead.team), meManager: asMgr ? mro.me.name : '' });
  if (asMgr) {
    res.status(200).json(Object.assign({ ok: true, serverMs: Date.now() - t0, timings, view: 'input', year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry),
      isCurrent: en.isCurrent, deadlineHour: f.settings.담당마감시각, leadHour: f.settings.팀장마감시각 }, view, { teams: [lead.team] }));
    return;
  }
  // 고객사 정보 고치기 창: 그 팀 고객사 전체(사용 끔 포함) + 그 팀 활성 '담당' 이름 목록
  // 고치면 '이번 보고 달'부터 적용 → 창도 이번 보고 달 기준 값으로 보여 줌. 이번 보고 달이 이 파일(연도)에 없으면(지난해 파일) 고치기 없음
  const nowEn = weeklyEntry_(en.year, undefined, undefined, f.settings, nowMs);
  view.edit = nowEn.ok ? { month: nowEn.month, customers: weeklySales.customerEditList(f.customers, lead.team, f.weekly, nowEn.year, nowEn.month), managers: weeklySales.managersOf(mro.userRows, lead.team) } : null;
  res.status(200).json(Object.assign({ ok: true, serverMs: Date.now() - t0, timings, view: 'input', year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry),
    isCurrent: en.isCurrent, deadlineHour: f.settings.담당마감시각, leadHour: f.settings.팀장마감시각 }, view, { myTeams: !isAdmin && lead.myTeams && lead.myTeams.length > 1 ? lead.myTeams : undefined })); // 2026-11-18 겸임 팀장 팀 버튼
}
// 담당이 입력하는 팀 = 자기 팀(실적-고객사에 있는 팀만)
function weeklyMgrTeam_(me, teams) {
  const own = me ? weeklySales.normTeam(me.team) : '';
  return teams.indexOf(own) >= 0 ? { ok: true, team: own } : { ok: false, error: 'NO_TEAM' };
}

// ==== 실적 관리 › 재고·선매출 1단계 (2026-12-05 재홍님 · STOCK_PRESALES_DESIGN_v1.md v1.1) — lib/stockPresales.js ====
// - 보기: getWeeklySalesTest view=stock { year?, ym?, team? } — 관리자·활성 임원·팀장 + 올리기 권한자(사용자팀마스터 M열 TRUE)
// - 올리기: saveWeeklySalesTest action=stockUpload { mode:'preview'|'save', ym, fileName, items, sums } — 관리자 + 올리기 권한자
// - 탭 3개(재고선매출·재고선매출-요약·재고선매출-진행)는 처음 올릴 때 없으면 서버가 만듦: spreadsheets.batchUpdate addSheet
//   (문서: https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets/request — AddSheetRequest { properties: SheetProperties },
//    AppendDimensionRequest { sheetId, dimension, length }). 시트 정보 읽기(spreadsheets.get ?fields=sheets.properties(...))는 4254행과 같은 방식
// - 잠금: writeLocks/stockPresales (주간·확정 실적 잠금과 따로 — 올리는 동안 주간 실적 저장을 막지 않게)
const stockPresales = require('./lib/stockPresales');
const STOCK_USER_RANGE = encodeURIComponent(SHEET_USER_NAME + '!A2:M'); // M = 재고선매출올리기(2026-12-05 0단계 머리글) — 이 메뉴만 넓힌 범위(COMPETENCY_USER_RANGE와 같은 방식)
const STOCK_LOCK_NAME = 'stockPresales';
const STOCK_ACTIONS = ['stockUpload', 'stockAnswer', 'stockDone', 'stockMode', 'stockAssign', 'stockFinal']; // stockFinal 2026-12-07 3단계 팀장 최종 확정(done:false = 관리자 취소)
// // 2026-12-07 2단계: 답변 저장 · 입력 완료/취소 · 답변 방식 바꾸기
// MRO 본 시트(사용자팀마스터 A2:M + '설정') 1번 → 나 · 올리기 권한 · 이름표 · 그해 실적 파일
async function stockMro_(client, email, year) {
  const mro = await batchGetValues(client, SPREADSHEET_ID, [STOCK_USER_RANGE, POLL_SETTINGS_RANGE, USER_UPLOAD_HEAD_RANGE], { unformatted: true });
  const headOk = stockPresales.uploadHeaderOk(mro[2]); // M1이 다르면 관리자 말고는 아무도 올리기 권한 없음
  const userRows = (mro[0] && mro[0].values) || [], settingRows = (mro[1] && mro[1].values) || [];
  const users = weeklySales.usersOf(userRows);
  const me = users.find(function (u) { return u.email === email; }) || null;
  const myRow = userRows.find(function (r) { return String((r && r[0]) || '').trim().toLowerCase() === email; });
  const names = {}; users.forEach(function (u) { names[u.email] = u.name; });
  return { me: me, names: names, settingRows: settingRows, canUpload: email === ADMIN_EMAIL || !!(headOk && me && me.active && stockPresales.canUploadOf(myRow)), headOk: headOk,
    fileId: weeklySales.findFileId(settingRows, year), people: confirmedSales.peopleOf(userRows) }; // people = J열 사무소까지(2단계 답변할 사람 배정)
}
// 실적관리 파일: 시트 정보 1번(탭이 있나·줄 수) + 있는 탭만 값 1번
async function stockFile_(client, fileId) {
  let meta, vr = [];
  try {
    meta = await client.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId + '?fields=' + encodeURIComponent('sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))') });
  } catch (e) { return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: (e && e.response && e.response.status) || (e && e.code) || null }; }
  const props = {};
  ((meta.data && meta.data.sheets) || []).forEach(function (s) { if (s && s.properties) props[s.properties.title] = s.properties; });
  const have = stockPresales.TABS.filter(function (t) { return !!props[t]; });
  const hasSet = !!props[weeklySales.TAB_SETTINGS]; // 2단계: 실적-설정(답변 방식·답변 기한일)도 같은 요청으로
  const q = competency.quoteTab;
  if (have.length || hasSet) {
    try {
      vr = await batchGetValues(client, fileId, have.map(function (t) { return q(t) + '!A1:' + stockPresales.LAST_COL[t]; }).concat(hasSet ? [q(weeklySales.TAB_SETTINGS) + '!A2:C'] : []).map(encodeURIComponent), { unformatted: true });
    } catch (e) { return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: (e && e.response && e.response.status) || (e && e.code) || null }; }
  }
  const settingRows = hasSet ? ((vr[have.length] && vr[have.length].values) || []) : [];
  const out = { ok: true, props: props, missing: stockPresales.TABS.filter(function (t) { return !props[t]; }), rows: {}, badTabs: [], settingRows: settingRows, settings: stockPresales.readStockSettings(settingRows) };
  stockPresales.TABS.forEach(function (t) {
    const i = have.indexOf(t), vals = i >= 0 ? ((vr[i] && vr[i].values) || []) : [];
    if (i >= 0 && !stockPresales.checkHeaders(t, vals[0]).ok) out.badTabs.push(t);
    out.rows[t] = vals.slice(1);
  });
  if (out.badTabs.length) return { ok: false, error: 'STOCK_HEADER', tabs: out.badTabs };
  return out;
}
// 2단계: 답변할 사람 계산 함수(팀별 답변 방식 · 그 팀 팀장) — 올릴 때 답변자 칸에 쓰고, 빈칸인 줄은 볼 때·저장할 때 같은 함수로 계산
// assignRows = 재고선매출-답변자지정(팀장이 구매사담당 이름별로 넘긴 담당 — 먼저 씀)
function stockAnswerer_(people, settings, assignRows) {
  const leads = {}, fixed = stockPresales.assignMap(assignRows), bi = stockPresales.ORIG_COLS.indexOf('구매사담당');
  return function (team, v) {
    if (!(team in leads)) { const l = confirmedSales.leadOf(people, team); leads[team] = l ? l.name : ''; }
    const b = String(v[bi] === undefined || v[bi] === null ? '' : v[bi]).trim();
    return stockPresales.answererOf(people, team, settings.modes[team], leads[team], b, (fixed[team] || {})[b]);
  };
}
// ==== 3단계(2026-12-07 재홍님): 메뉴 NEW · 메일 예약 · 임원 NEW ====
// 메뉴 NEW(담당 = 아직 입력 완료 전인 답변자 · 팀장 = 담당 모두 입력 완료하고 최종 확정 전)를 지금 상태로 맞춤. 실패해도 저장은 성공(배지만 늦게 맞음)
async function stockTodoSync_(team, ym, year, status, people, final, nowMs) {
  const input = final ? [] : stockPresales.pendingEmails(status, people, team);
  const a = await salesTodoSync_(salesTodo.stockInputId(team, ym), input.length > 0, { kind: 'stockInput', team: team, ym: ym, year: year, recipients: input, markedAt: nowMs });
  const c = await salesTodoSync_(salesTodo.stockFinalId(team, ym), !final && stockPresales.allDone(status), { kind: 'stockFinal', team: team, ym: ym, year: year, recipients: stockPresales.leadEmails(people, team, ADMIN_EMAIL), markedAt: nowMs });
  return a + '/' + c;
}
// 새 달을 올리면 그 팀 지난달 재고·선매출 NEW는 지움(메뉴 NEW는 최근 달만 — 지난달 화면은 그대로 볼·고칠 수 있음)
async function stockTodoClearOld_(team, ym) {
  try {
    const snap = await firestore.collection(salesTodo.COLL).where('team', '==', team).get();
    for (const x of snap.docs) { const d = x.data(); if ((d.kind === 'stockInput' || d.kind === 'stockFinal') && d.ym && d.ym < ym) await x.ref.delete(); }
  } catch (e) { console.error('[salesTodo] 지난달 재고·선매출 NEW 지우기 실패(무시): ' + e); }
}
// 메일 예약(Firestore stockPresalesMails). 실제 발송은 issueMailBatchTest의 runStockMail_. 실패해도 저장은 그대로(로그만)
async function stockMailMark_(kind, ym, team, make) {
  try {
    const ref = firestore.collection(stockMail.COLL).doc(stockMail.docId(kind, ym, team));
    const snap = await ref.get();
    const rec = make(snap.exists ? snap.data() : null);
    if (rec) await ref.set(Object.assign(rec, { updatedAt: FieldValue.serverTimestamp() }));
    return rec ? 'pending' : 'none';
  } catch (e) { console.error('[stockMail] 예약 실패(' + kind + ' ' + ym + ' ' + team + '): ' + String((e && e.message) || e)); return 'error'; }
}
// 임원 NEW: 팀별 마지막 최종 확정(Firestore stockPresalesState/finals { 팀: { ym, at, key } }). 취소·다시 올림이면 그 팀 값 지움
const STOCK_STATE = 'stockPresalesState';
async function stockFinalMark_(team, ym, stamp, on) {
  try {
    const v = {}; v[team] = on ? { ym: ym, at: stamp, key: team + '|' + ym + '|' + stamp } : FieldValue.delete();
    await firestore.collection(STOCK_STATE).doc('finals').set(v, { merge: true }); return 'ok';
  } catch (e) { console.error('[stockFinal] 임원 NEW 기록 실패(무시): ' + e); return 'error'; }
}
// 팀장·임원·관리자(올리기 권한자 포함) = 보고서 화면, 그 밖의 4팀 회원(담당·일반) = 내 품목 입력 화면
function stockIsLead_(me, isAdmin, canUpload) { return isAdmin || canUpload || !!(me && me.active && (me.role === '임원' || me.role === '팀장')); }
// getWeeklySalesTest view=stock
// ==== 4단계(2026-12-09): 지난 약속 🔒 · 미리 채우기 (lib planCarry) — 같은 잠금 안에서 부름. 실패해도 본 작업(올리기·최종 확정)은 성공 ====
// cur = 이번 달이 든 파일(stockFile_ 결과) · curId = 그 파일 · prevF = 지난달이 든 파일(같은 파일이면 cur) — 진행 탭에 방금 쓴 줄을 붙인 사본이어도 됨
async function stockCarry_(curId, cur, prevF, ym, team) {
  const pym = stockPresales.prevYm(ym), T = stockPresales.TAB_ITEMS;
  const plan = stockPresales.planCarry({ ym: ym, team: team, itemRows: cur.rows[T], prevRows: prevF.rows[T], prevFinal: !!stockPresales.finalState(prevF.rows[stockPresales.TAB_PROG], pym, team) });
  const out = { locked: plan.locked, filled: plan.filled, cleared: plan.cleared, written: 0 };
  if (!plan.writes.length) return out;
  out.written = await perfBatchWrite_(curId, plan.writes.map(function (w) { return { range: competency.quoteTab(T) + '!' + w.range, values: [w.values] }; }));
  return out;
}
// 1월이면 지난해 파일(12월 자료)을 읽음 · 아니면 같은 파일(f) 그대로
async function stockPrevFile_(client, mro, ym, f) {
  if (stockPresales.ymParts(ym).month !== 1) return f;
  const id = weeklySales.findFileId(mro.settingRows, stockPresales.ymParts(ym).year - 1);
  if (!id) return null;
  const pf = await stockFile_(client, id);
  return pf.ok ? pf : null;
}
async function stockView_(req, res, auth, t0, timings) {
  const b = req.body || {};
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  const email = String(auth.email || '').trim().toLowerCase(), isAdmin = email === ADMIN_EMAIL, nowMs = Date.now();
  const thisYear = competency.seoulYear(nowMs);
  let year = Number(b.year) || (stockPresales.isYm(b.ym) ? stockPresales.ymParts(b.ym).year : thisYear);
  const client = await getSheetsClient();
  const m0 = Date.now();
  let mro = await stockMro_(client, email, year);
  timings.mroSheetMs = Date.now() - m0;
  const me = mro.me;
  const leadView = stockIsLead_(me, isAdmin, mro.canUpload);
  const canView = leadView || !!(me && me.active && (me.teams && me.teams.length ? me.teams : [weeklySales.normTeam(me.team)]).some(function (t) { return stockPresales.TEAMS.indexOf(t) >= 0; })); // 2026-12-07 2단계: 4팀 활성 회원 모두(내 품목만)
  if (!canView) return fail('FORBIDDEN');
  const years = weeklySales.yearsFromSettings(mro.settingRows, thisYear);
  if (!mro.fileId) return fail('SALES_FILE_MISSING', { year: year, years: years, canUpload: mro.canUpload });
  const s0 = Date.now();
  let f = await stockFile_(client, mro.fileId);
  if (f.ok && !b.year && !b.ym && !stockPresales.monthsOf(f.rows[stockPresales.TAB_PROG]).length) { // 1월처럼 올해 파일에 아직 없으면 지난해 파일(12월 자료는 지난해 파일 — 설계서 2-1절)
    const prevId = weeklySales.findFileId(mro.settingRows, year - 1);
    if (prevId) { const pf = await stockFile_(client, prevId); if (pf.ok && stockPresales.monthsOf(pf.rows[stockPresales.TAB_PROG]).length) { f = pf; year = year - 1; } }
  }
  timings.salesSheetMs = Date.now() - s0;
  if (!f.ok) return fail(f.error, { tabs: f.tabs, httpStatus: f.httpStatus });
  const allView = isAdmin || mro.canUpload || !!(me && me.role === '임원'); // 2026-12-31 재홍님: [재고/선매출 올리기] 체크된 사람 = 이 업무 담당 → 보기는 임원과 같게(4팀 모두). 쓰기 권한은 그대로
  const lead = cfTeam_(me, allView, b.team, stockPresales.TEAMS);
  if (!lead.ok) return fail(lead.error, { field: lead.field });
  const months = stockPresales.monthsOf(f.rows[stockPresales.TAB_PROG]);
  const ym = months.indexOf(String(b.ym || '')) >= 0 ? String(b.ym) : (months[months.length - 1] || null);
  const cards = ym ? stockPresales.teamCards(f.rows[stockPresales.TAB_ITEMS], f.rows[stockPresales.TAB_PROG], ym) : [];
  const team = lead.ok ? lead.team : null;
  const answerer = stockAnswerer_(mro.people, f.settings, f.rows[stockPresales.TAB_ASSIGN]);
  const data = ym && team ? stockPresales.buildView({ ym: ym, team: team, itemRows: f.rows[stockPresales.TAB_ITEMS], sumRows: f.rows[stockPresales.TAB_SUM], answerer: answerer }) : null;
  const myName = me ? me.name : '';
  const lastUpload = ym ? stockLastUpload_(f.rows[stockPresales.TAB_PROG], ym, mro.names) : null;
  // 2단계: 내 품목·입력 완료 · 답변 기한(올린 날 + 답변기한일) · 팀장 화면 담당 답변 현황 · 답변 방식(팀장 자기 팀·관리자만 바꿈)
  const mineItems = data ? data.items.filter(function (it) { return myName && it.who === myName; }) : [];
  const myDone = data ? stockPresales.doneMap(f.rows[stockPresales.TAB_PROG], ym, team)[email] || null : null;
  const mine = data ? { n: mineItems.length, filled: mineItems.filter(function (it) { return stockPresales.answered(it.ans, ym, it.kind); }).length, done: !!(myDone && myDone.done), doneAt: myDone && myDone.done ? myDone.at : null } : null;
  // 2026-12-09 재홍님: 답변할 품목이 없는 사람(사무소 소장 방식의 일반 직원 등) = 내가 구매사담당인 줄을 읽기로(답변은 소장이 함) — viewOnly
  const bi = stockPresales.ORIG_COLS.indexOf('구매사담당');
  const viewOnly = !!(data && !leadView && myName && !mineItems.length);
  if (data && !leadView) { data.items = viewOnly ? data.items.filter(function (it) { return String(it.v[bi] === undefined || it.v[bi] === null ? '' : it.v[bi]).trim() === myName; }) : mineItems; data.reports = null; } // 담당·일반 = 내 품목만(보고서·다른 사람 품목은 보내지 않음)
  const isTeamLead = !!(me && me.active && me.role === '팀장' && (me.teams && me.teams.length ? me.teams : [weeklySales.normTeam(me.team)]).indexOf(team) >= 0); // 맡은 팀만(다른 팀은 보기만)
  const status = data && leadView ? stockPresales.answerStatus(data.items, f.rows[stockPresales.TAB_PROG], ym, team, mro.people) : null;
  const fin = ym && team ? stockPresales.finalState(f.rows[stockPresales.TAB_PROG], ym, team) : null; // 3단계 최종 확정
  const overdue = data && leadView ? stockPresales.overdueView({ itemRows: f.rows[stockPresales.TAB_ITEMS], ym: ym, team: team }) : null; // 4단계 [예정월 지남] 탭
  if (overdue) overdue.prevFinal = stockPresales.ymParts(ym).month === 1 ? null : !!stockPresales.finalState(f.rows[stockPresales.TAB_PROG], stockPresales.prevYm(ym), team); // 지난달 최종 확정 전이면 화면에 안내(1월은 지난해 파일이라 모름)
  res.status(200).json({ ok: true, serverMs: Date.now() - t0, timings, view: 'stock', year: year, years: years, ym: ym, months: months, team: team, teams: lead.ok ? lead.choices : [], allView: allView,
    isAdmin: isAdmin, canUpload: mro.canUpload, uploadHeaderOk: mro.headOk, missingTabs: f.missing, cards: leadView ? cards : [], data: data, lastUpload: lastUpload,
    leadView: leadView, viewOnly: viewOnly, myName: myName, mine: mine, mode: team ? f.settings.modes[team] : null, due: f.settings.due, holidays: f.settings.holidays, canMode: !!team && (isAdmin || isTeamLead),
    status: status, allDone: stockPresales.allDone(status), overdue: overdue, final: fin ? { at: fin.at, name: mro.names[fin.by] || fin.by } : null, canFinal: !!team && (isAdmin || isTeamLead),
    // 2026-12-07 팀장 [내 입력]: 팀장 몫 품목의 구매사담당 이름별 건수 · 넘길 수 있는 담당 · 지금 지정(다음 달부터 자동)
    assign: data && (isAdmin || isTeamLead) ? { buyers: stockPresales.leadBuyers(data.items, myName), heads: stockPresales.teamHeads(mro.people, team), map: stockPresales.assignMap(f.rows[stockPresales.TAB_ASSIGN])[team] || {} } : null });
}
// 그 달 마지막 올림(누가·언제) — 진행 탭 D칸 이메일 → 이름
function stockLastUpload_(progRows, ym, names) {
  let last = null;
  (progRows || []).forEach(function (r) { if (r && String(r[0] || '').trim() === ym && [stockPresales.ST_UPLOAD, stockPresales.ST_REUPLOAD].indexOf(String(r[2] || '').trim()) >= 0) last = r; });
  if (!last) return null;
  const e = String(last[3] || '').trim().toLowerCase();
  return { at: String(last[4] || ''), name: names[e] || e };
}
// saveWeeklySalesTest action=stockUpload. preview = 쓰기 없이 팀별 건수·이어 붙일 답변 수. save = 잠금 안에서 다시 읽고 탭 만들기 → 쓰기
async function stockAction_(client, b, email, isAdmin, nowMs, timings) {
  if (b.action !== 'stockUpload') return await stockAnswerAction_(client, b, email, isAdmin, nowMs, timings); // 2026-12-07 2단계
  const chk = stockPresales.checkUpload(b);
  if (!chk.ok) return chk;
  const year = stockPresales.ymParts(chk.ym).year;
  const m0 = Date.now();
  const mro = await stockMro_(client, email, year);
  timings.mroSheetMs = Date.now() - m0;
  if (!mro.canUpload) return { ok: false, error: 'FORBIDDEN' };
  if (!mro.fileId) return { ok: false, error: 'SALES_FILE_MISSING', year: year };
  const plan_ = function (f) {
    return stockPresales.planUpload({ ym: chk.ym, items: chk.items, sums: chk.sums, teams: chk.teams, itemRows: f.rows[stockPresales.TAB_ITEMS], sumRows: f.rows[stockPresales.TAB_SUM],
      progRows: f.rows[stockPresales.TAB_PROG], who: email, nowMs: nowMs, stamp: weeklySales.seoulStamp(nowMs), answerer: stockAnswerer_(mro.people, f.settings, f.rows[stockPresales.TAB_ASSIGN]) }); // 2단계: 답변자 칸
  };
  if (b.mode === 'preview') {
    const s0 = Date.now();
    const f = await stockFile_(client, mro.fileId);
    timings.salesSheetMs = Date.now() - s0;
    if (!f.ok) return f;
    const plan = plan_(f);
    return { ok: true, preview: true, ym: chk.ym, year: year, teams: plan.teams, missingTabs: f.missing };
  }
  if (b.mode !== 'save') return { ok: false, error: 'BAD_MODE' };
  const holderId = crypto.randomUUID();
  const gotLock = await acquireLock(firestore, STOCK_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS });
  if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
  try {
    const s0 = Date.now();
    const f = await stockFile_(client, mro.fileId);
    timings.salesSheetMs = Date.now() - s0;
    if (!f.ok) return f;
    const plan = plan_(f);
    const q = competency.quoteTab, H = stockPresales.HEADERS;
    const need = {}; need[stockPresales.TAB_ITEMS] = plan.lastRows.items; need[stockPresales.TAB_SUM] = plan.lastRows.sum; need[stockPresales.TAB_PROG] = plan.lastRows.prog; need[stockPresales.TAB_ASSIGN] = 1; // 답변자지정 탭은 머리줄만
    // ① 탭 만들기·줄 늘리기(필요할 때만, 요청 1번)
    const reqs = [];
    stockPresales.TABS.forEach(function (t) {
      const p = f.props[t], width = H[t].length;
      if (!p) { reqs.push({ addSheet: { properties: { title: t, gridProperties: { rowCount: Math.max(1000, need[t] + 500), columnCount: width, frozenRowCount: 1 } } } }); return; }
      const g = p.gridProperties || {};
      if ((Number(g.rowCount) || 0) < need[t]) reqs.push({ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: need[t] - (Number(g.rowCount) || 0) + 500 } });
      if ((Number(g.columnCount) || 0) < width) reqs.push({ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: width - (Number(g.columnCount) || 0) } });
    });
    const wauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    const w0 = Date.now();
    if (reqs.length) {
      const wclient = await wauth.getClient();
      await wclient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + mro.fileId + ':batchUpdate', method: 'POST', data: { requests: reqs } });
    }
    timings.tabMs = Date.now() - w0;
    // ② 값 쓰기 1번: 새 탭 머리글 + 품목·요약·진행
    const data = f.missing.map(function (t) { return { range: q(t) + '!A1:' + stockPresales.LAST_COL[t] + '1', values: [H[t]] }; })
      .concat(plan.itemWrites.map(function (w) { return { range: q(stockPresales.TAB_ITEMS) + '!' + w.range, values: w.values }; }))
      .concat(plan.sumWrites.map(function (w) { return { range: q(stockPresales.TAB_SUM) + '!' + w.range, values: w.values }; }))
      .concat(plan.progWrites.map(function (w) { return { range: q(stockPresales.TAB_PROG) + '!' + w.range, values: w.values }; }));
    const want = f.missing.reduce(function (a, t) { return a + H[t].length; }, 0) + stockPresales.cellsOf(plan.itemWrites) + stockPresales.cellsOf(plan.sumWrites) + stockPresales.cellsOf(plan.progWrites);
    const n = await perfBatchWrite_(mro.fileId, data);
    timings.writeMs = Date.now() - w0;
    if (n < want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
    // 3단계: 같은 잠금 안에서 다시 읽어 팀별 메뉴 NEW · 올림/독촉 메일 예약 · (다시 올림이면) 풀린 최종 확정의 임원 NEW 지움. 실패해도 올리기는 성공
    const after = {};
    try {
      const f2 = await stockFile_(client, mro.fileId);
      if (f2.ok) {
        try { // 4단계: 지난달이 최종 확정돼 있으면 🔒·미리 채우기
          const pf = await stockPrevFile_(client, mro, chk.ym, f2);
          if (pf) for (const tp of plan.teams) after['carry_' + tp.team] = await stockCarry_(mro.fileId, f2, pf, chk.ym, tp.team);
        } catch (e) { console.error('[stockUpload] 지난 약속 실패(올리기는 성공): ' + e); }
        const ans2 = stockAnswerer_(mro.people, f2.settings, f2.rows[stockPresales.TAB_ASSIGN]);
        for (const tp of plan.teams) {
          const t = tp.team, v2 = stockPresales.buildView({ ym: chk.ym, team: t, itemRows: f2.rows[stockPresales.TAB_ITEMS], sumRows: [], answerer: ans2 });
          if (!v2.items.length) continue;
          const st2 = stockPresales.answerStatus(v2.items, f2.rows[stockPresales.TAB_PROG], chk.ym, t, mro.people);
          after[t] = await stockTodoSync_(t, chk.ym, year, st2, mro.people, false, nowMs);
          await stockTodoClearOld_(t, chk.ym);
          await stockMailMark_(stockMail.KIND_UPLOAD, chk.ym, t, function (prev) { return stockMail.uploadRecord(prev, chk.ym, t, year, tp.first, nowMs); });
          await stockMailMark_(stockMail.KIND_REMIND, chk.ym, t, function () { return stockMail.remindRecord(chk.ym, t, year, nowMs); });
          if (stockPresales.finalState(f.rows[stockPresales.TAB_PROG], chk.ym, t)) await stockFinalMark_(t, chk.ym, '', false);
        }
      }
    } catch (e) { console.error('[stockUpload] NEW·메일 예약 실패(올리기는 성공): ' + e); }
    return { ok: true, ym: chk.ym, year: year, teams: plan.teams, createdTabs: f.missing, updatedCells: n, todo: after };
  } finally {
    await releaseLock(firestore, STOCK_LOCK_NAME, holderId);
  }
}
// 2026-12-07 2단계: stockAnswer(내 줄 답변 저장) · stockDone(입력 완료 / done:false = 완료 취소) · stockMode(팀장·관리자 — 실적-설정 재고선매출답변방식_{팀})
// 잠금 = 올리기와 같은 이름(올리는 중에 줄 자리가 바뀌지 않게). 쓰기 1번
async function stockAnswerAction_(client, b, email, isAdmin, nowMs, timings) {
  const ym = String(b.ym || '');
  if (b.action !== 'stockMode' && !stockPresales.isYm(ym)) return { ok: false, error: 'BAD_MONTH' };
  const year = b.action === 'stockMode' ? (Number(b.year) || competency.seoulYear(nowMs)) : stockPresales.ymParts(ym).year;
  const m0 = Date.now();
  const mro = await stockMro_(client, email, year);
  timings.mroSheetMs = Date.now() - m0;
  const me = mro.me;
  if (!isAdmin && !(me && me.active)) return { ok: false, error: 'FORBIDDEN' };
  if (!mro.fileId) return { ok: false, error: 'SALES_FILE_MISSING', year: year };
  const lead = cfTeam_(me, isAdmin, b.team, stockPresales.TEAMS);
  if (!lead.ok) return lead;
  const team = lead.team;
  if ((b.action === 'stockMode' || b.action === 'stockAssign' || b.action === 'stockFinal') && !isAdmin && !(me.role === '팀장' && lead.choices.indexOf(team) >= 0)) return { ok: false, error: 'FORBIDDEN' };
  const holderId = crypto.randomUUID();
  const gotLock = await acquireLock(firestore, STOCK_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS });
  if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
  try {
    const s0 = Date.now();
    const f = await stockFile_(client, mro.fileId);
    timings.salesSheetMs = Date.now() - s0;
    if (!f.ok) return f;
    const q = competency.quoteTab, w0 = Date.now(), stamp = weeklySales.seoulStamp(nowMs);
    if (b.action === 'stockMode') {
      if (!f.props[weeklySales.TAB_SETTINGS]) return { ok: false, error: 'SETTINGS_TAB_MISSING' };
      const plan = stockPresales.planStockMode(f.settingRows, team, b.mode);
      if (!plan.ok) return plan;
      const n = await perfBatchWrite_(mro.fileId, [{ range: q(weeklySales.TAB_SETTINGS) + '!' + plan.write.range, values: [plan.write.values] }]);
      timings.writeMs = Date.now() - w0;
      if (n !== plan.write.values.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
      // 다음 해 파일이 이미 있으면(12월에 미리 만들어 둠) 같은 값으로 맞춤 — 실패해도 이번 해 저장은 그대로
      let nextYear = null;
      const nextId = weeklySales.findFileId(mro.settingRows, year + 1);
      if (nextId && nextId !== mro.fileId) {
        try {
          const nf = await stockFile_(client, nextId);
          if (nf.ok && nf.props[weeklySales.TAB_SETTINGS]) {
            const np = stockPresales.planStockMode(nf.settingRows, team, b.mode);
            nextYear = np.ok ? ((await perfBatchWrite_(nextId, [{ range: q(weeklySales.TAB_SETTINGS) + '!' + np.write.range, values: [np.write.values] }])) === np.write.values.length) : np.error === 'NO_CHANGES';
          }
        } catch (e) { console.error('[stockMode] 다음 해 파일 맞추기 실패(무시): ' + e); nextYear = false; }
      }
      return { ok: true, team: team, from: plan.from, to: plan.to, nextYear: nextYear };
    }
    const answerer = stockAnswerer_(mro.people, f.settings, f.rows[stockPresales.TAB_ASSIGN]), myName = me ? me.name : '';
    // 3단계: 최종 확정된 달은 답변·입력 완료·넘기기를 막음(관리자도 먼저 [최종 확정 취소])
    if (['stockAnswer', 'stockDone', 'stockAssign'].indexOf(b.action) >= 0 && stockPresales.finalState(f.rows[stockPresales.TAB_PROG], ym, team)) return { ok: false, error: 'FINAL' };
    if (b.action === 'stockAssign') { // 팀장에게 온 품목을 담당(소장)에게 넘김 — 구매사담당 이름별로 기억, 이번 달 팀장 몫 줄도 바로 넘김
      const l = confirmedSales.leadOf(mro.people, team);
      const plan = stockPresales.planAssign({ ym: ym, team: team, buyer: b.buyer, to: b.to, itemRows: f.rows[stockPresales.TAB_ITEMS], assignRows: f.rows[stockPresales.TAB_ASSIGN], people: mro.people,
        lead: l ? l.name : '', answerer: answerer, who: email, stamp: stamp });
      if (!plan.ok) return plan;
      const data = [];
      if (!f.props[stockPresales.TAB_ASSIGN]) { // 탭이 없으면(1단계에 만든 파일) 머리줄과 함께 만듦 — 올리기와 같은 방식
        const wclient = await (new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] })).getClient();
        await wclient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + mro.fileId + ':batchUpdate', method: 'POST',
          data: { requests: [{ addSheet: { properties: { title: stockPresales.TAB_ASSIGN, gridProperties: { rowCount: 1000, columnCount: stockPresales.HEADERS[stockPresales.TAB_ASSIGN].length, frozenRowCount: 1 } } } }] } });
        data.push({ range: q(stockPresales.TAB_ASSIGN) + '!A1:E1', values: [stockPresales.HEADERS[stockPresales.TAB_ASSIGN]] });
      }
      data.push({ range: q(stockPresales.TAB_ASSIGN) + '!' + plan.mapWrite.range, values: [plan.mapWrite.values] });
      plan.itemWrites.forEach(function (w) { data.push({ range: q(stockPresales.TAB_ITEMS) + '!' + w.range, values: [w.values] }); });
      const want = data.reduce(function (a, d) { return a + d.values[0].filter(function (x) { return String(x) !== ''; }).length; }, 0);
      const n = await perfBatchWrite_(mro.fileId, data);
      timings.writeMs = Date.now() - w0;
      if (n < want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
      let todo = 'SKIPPED'; // 3단계: 답변자가 바뀌었으니 담당 NEW를 다시 맞춤(다시 읽기 — 넘기기는 드물어서)
      try {
        const f2 = await stockFile_(client, mro.fileId);
        if (f2.ok) { const v2 = stockPresales.buildView({ ym: ym, team: team, itemRows: f2.rows[stockPresales.TAB_ITEMS], sumRows: [], answerer: stockAnswerer_(mro.people, f2.settings, f2.rows[stockPresales.TAB_ASSIGN]) });
          todo = await stockTodoSync_(team, ym, year, stockPresales.answerStatus(v2.items, f2.rows[stockPresales.TAB_PROG], ym, team, mro.people), mro.people, false, nowMs); }
      } catch (e) { console.error('[stockAssign] NEW 맞추기 실패(무시): ' + e); }
      return { ok: true, team: team, buyer: plan.buyer, from: plan.from, to: plan.to, moved: plan.moved, todo: todo };
    }
    const itemRows = f.rows[stockPresales.TAB_ITEMS], progRows = f.rows[stockPresales.TAB_PROG];
    const myDone = stockPresales.doneMap(progRows, ym, team)[email];
    if (b.action === 'stockAnswer') {
      if (myDone && myDone.done && !isAdmin) return { ok: false, error: 'MY_DONE' }; // 입력 완료 뒤에는 [완료 취소] 후 고침
      const plan = stockPresales.planAnswers({ ym: ym, team: team, answers: b.answers, itemRows: itemRows, answerer: answerer, me: myName, isAdmin: isAdmin, stamp: stamp });
      if (!plan.ok) return plan;
      if (!plan.writes.length) return { ok: true, updatedRows: 0 };
      const want = stockPresales.cellsOf(plan.writes.map(function (w) { return { values: [w.values] }; }));
      const n = await perfBatchWrite_(mro.fileId, plan.writes.map(function (w) { return { range: q(stockPresales.TAB_ITEMS) + '!' + w.range, values: [w.values] }; }));
      timings.writeMs = Date.now() - w0;
      if (n < want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
      return { ok: true, updatedRows: plan.writes.length };
    }
    if (b.action === 'stockDone') {
      const view = stockPresales.buildView({ ym: ym, team: team, itemRows: itemRows, sumRows: [], answerer: answerer });
      const plan = stockPresales.planDone({ ym: ym, team: team, items: view.items, progRows: progRows, me: myName, email: email, done: b.done !== false, stamp: stamp });
      if (!plan.ok) return plan;
      const n = await perfBatchWrite_(mro.fileId, [{ range: q(stockPresales.TAB_PROG) + '!A' + plan.write.row + ':E' + plan.write.row, values: [plan.write.values] }]);
      timings.writeMs = Date.now() - w0;
      if (n !== plan.write.values.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
      // 3단계: 메뉴 NEW 맞추기 · 마지막 사람이 [입력 완료]하면 팀장에게 '모두 완료' 메일 예약
      const stAfter = stockPresales.answerStatus(view.items, stockPresales.withProg(progRows, plan.write.values), ym, team, mro.people);
      const todo = await stockTodoSync_(team, ym, year, stAfter, mro.people, false, nowMs);
      const mail = b.done !== false && stockPresales.allDone(stAfter) ? await stockMailMark_(stockMail.KIND_DONE, ym, team, function () { return stockMail.doneRecord(ym, team, year, nowMs); }) : 'none';
      return { ok: true, done: b.done !== false, at: stamp, todo: todo, mail: mail };
    }
    if (b.action === 'stockFinal') { // 3단계: 팀장·관리자 [최종 확정](담당 모두 입력 완료 뒤) / done:false = 관리자 [최종 확정 취소]
      const view = stockPresales.buildView({ ym: ym, team: team, itemRows: itemRows, sumRows: [], answerer: answerer });
      const status = stockPresales.answerStatus(view.items, progRows, ym, team, mro.people), on = b.done !== false;
      const plan = stockPresales.planFinal({ ym: ym, team: team, progRows: progRows, status: status, email: email, stamp: stamp, done: on, isAdmin: isAdmin });
      if (!plan.ok) return plan;
      const n = await perfBatchWrite_(mro.fileId, [{ range: q(stockPresales.TAB_PROG) + '!A' + plan.write.row + ':E' + plan.write.row, values: [plan.write.values] }]);
      timings.writeMs = Date.now() - w0;
      if (n !== plan.write.values.length) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
      const todo = await stockTodoSync_(team, ym, year, status, mro.people, on, nowMs);
      const exec = await stockFinalMark_(team, ym, stamp, on);
      let carry = null; // 4단계: 다음 달이 이미 올라와 있으면 그 달에 🔒·미리 채우기(다음 달이 1월이면 다음 해 파일). 취소는 다음 달을 그대로 둠
      if (on) {
        try {
          const nym = stockPresales.nextYm(ym), sameFile = stockPresales.ymParts(nym).year === year;
          const nid = sameFile ? mro.fileId : weeklySales.findFileId(mro.settingRows, year + 1);
          const nf = !nid ? null : sameFile ? f : await stockFile_(client, nid);
          if (nf && nf.ok && (nf.rows[stockPresales.TAB_ITEMS] || []).some(function (r) { return r && String(r[0] || '').trim() === nym && stockPresales.normTeam(r[1]) === team; })) {
            const pf = { rows: Object.assign({}, f.rows) }; pf.rows[stockPresales.TAB_PROG] = stockPresales.withProg(progRows, plan.write.values);
            carry = await stockCarry_(nid, nf, pf, nym, team);
          }
        } catch (e) { console.error('[stockFinal] 다음 달 지난 약속 실패(최종 확정은 성공): ' + e); }
      }
      return { ok: true, final: on, at: stamp, todo: todo, exec: exec, carry: carry };
    }
    return { ok: false, error: 'BAD_ACTION' };
  } finally {
    await releaseLock(firestore, STOCK_LOCK_NAME, holderId);
  }
}

// ==== 실적 관리 › 확정 실적 (2026-11-23 재홍님 승인, 2단계 서버) — lib/confirmedSales.js ====
// 같은 실적관리 파일의 탭 3개(실적-고객사연결·실적-확정·실적-확정진행) + 설정·고객사·연간계획을 한 번에 읽는다. 머리줄이 다르면 쓰지 않음
const CF_ACTIONS = ['cfPreview', 'cfUpload', 'cfSave', 'cfConfirm', 'cfCancel', 'cfFinal', 'cfUnfinal', 'cfLink', 'cfAssign']; // cfUnfinal 2026-11-30 최종 확정 취소
async function cfFile_(client, fileId) {
  const q = competency.quoteTab;
  let vr;
  try {
    vr = await batchGetValues(client, fileId, [q(weeklySales.TAB_SETTINGS) + '!A2:C', q(weeklySales.TAB_CUSTOMERS) + '!A2:L', q(weeklySales.TAB_PLAN) + '!A2:AO',
      q(confirmedSales.TAB_LINK) + '!A2:E', q(confirmedSales.TAB_CONF) + '!A2:O', q(confirmedSales.TAB_CPROG) + '!A2:G', q(confirmedSales.TAB_MGR) + '!A2:E', q(confirmedSales.TAB_NOTE) + '!A2:G']
      .concat(confirmedSales.CF_TABS.map(function (t) { return q(t) + '!1:1'; })).map(encodeURIComponent), { unformatted: true });
  } catch (e) {
    const status = (e && e.response && e.response.status) || (e && e.code) || null;
    const msg = String((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || e);
    return { ok: false, error: status === 400 && /parse range/i.test(msg) ? 'CF_TAB_MISSING' : 'SHEET_ACCESS_FAILED', httpStatus: status, tabs: confirmedSales.CF_TABS };
  }
  const v = function (i) { return (vr[i] && vr[i].values) || []; };
  const heads = confirmedSales.CF_TABS.map(function (t, i) { return confirmedSales.checkHeaders(t, v(8 + i)[0]); });
  const bad = heads.filter(function (h) { return !h.ok; });
  if (bad.length) return { ok: false, error: 'CF_HEADER', tabs: bad.map(function (h) { return h.tab; }) };
  return { ok: true, settings: weeklySales.readSettings(v(0)), customers: v(1), planRows: v(2), linkRows: v(3), confRows: v(4), progRows: v(5), mgrRows: v(6), noteRows: v(7) };
}
// 2026-12-01 재홍님: 입력방식 2단계 팀(팀장이 직접 입력)은 확정 실적도 담당 [확정] 없이 팀장이 고치고 바로 [최종 확정]. 값이 없으면 주간 실적처럼 2단계
function cfTwoStep_(settings, team) { return ((settings && settings.modes && settings.modes[team]) || '2단계') !== '3단계'; }
// 볼 수 있는 팀: 관리자·임원 = 고른 팀(없으면 자기 팀 → 첫 팀), 팀장 = 맡은 팀(겸임 포함), 담당 = 자기 팀
function cfTeam_(me, isAdmin, reqTeam, teams) {
  const want = reqTeam ? weeklySales.normTeam(reqTeam) : '';
  const own = me ? weeklySales.normTeam(me.team) : '';
  if (isAdmin || (me && me.role === '임원')) {
    if (want) return teams.indexOf(want) >= 0 ? { ok: true, team: want, choices: teams } : { ok: false, error: 'BAD_TEAM', field: want };
    const team = teams.indexOf(own) >= 0 ? own : teams[0];
    return team ? { ok: true, team: team, choices: teams } : { ok: false, error: 'NO_TEAM' };
  }
  const mine = me && me.role === '팀장' && me.teams && me.teams.length ? me.teams : [own];
  const choices = mine.filter(function (t) { return teams.indexOf(t) >= 0; });
  if (want && choices.indexOf(want) < 0) return { ok: false, error: 'FORBIDDEN_TEAM' };
  const team = want || choices[0];
  return team ? { ok: true, team: team, choices: choices } : { ok: false, error: 'NO_TEAM' };
}
// getWeeklySalesTest view=confirmed { year?, month?, team? } — 관리자 전체 · 담당 자기 고객사 · 팀장 자기 팀(자기에게 배정된 줄만 고침) · 임원 최종 확정된 달만
async function confirmedView_(req, res, auth, t0, timings) {
  const b = req.body || {};
  const fail = function (error, extra) { res.status(200).json(Object.assign({ ok: false, serverMs: Date.now() - t0, timings, error: error }, extra || {})); };
  const email = String(auth.email || '').trim().toLowerCase(), isAdmin = email === ADMIN_EMAIL, nowMs = Date.now();
  const year = Number(b.year) || competency.seoulYear(nowMs);
  const client = await getSheetsClient();
  const m0 = Date.now();
  const mro = await weeklyMro_(client, email, year);
  timings.mroSheetMs = Date.now() - m0;
  const me = mro.me;
  if (!isAdmin && !(me && me.active && ['임원', '팀장', '담당'].indexOf(me.role) >= 0)) return fail('FORBIDDEN');
  if (!mro.fileId) return fail('SALES_FILE_MISSING', { year: year });
  const s0 = Date.now();
  const f = await cfFile_(client, mro.fileId);
  timings.salesSheetMs = Date.now() - s0;
  if (!f.ok) return fail(f.error, { tabs: f.tabs, httpStatus: f.httpStatus });
  const teams = weeklySales.teamsOf(f.customers);
  const lead = cfTeam_(me, isAdmin, b.team, teams);
  if (!lead.ok) return fail(lead.error, { field: lead.field });
  const exec = !isAdmin && me.role === '임원';
  const twoStep = cfTwoStep_(f.settings, lead.team);
  // 2026-12-01 재홍님: 2단계 팀 담당 역할 계정은 [실적 설정] '2단계 팀 담당에게 보이기'가 켜졌을 때만(기본 안 보임) — 달 목록·숫자 없이 안내만
  const hidden2 = !isAdmin && me.role === '담당' && twoStep && f.settings.확정2단계담당보기 !== true;
  let months = hidden2 ? [] : confirmedSales.monthsOf(f.confRows, year, lead.team);
  if (exec) months = months.filter(function (m) { return !!confirmedSales.stateOf(f.progRows, year, m, lead.team).final; }); // 임원 = 최종 확정된 달만
  const want = Number(b.month);
  const month = months.indexOf(want) >= 0 ? want : months[months.length - 1];
  const base = { ok: true, serverMs: Date.now() - t0, timings, view: 'confirmed', year: year, team: lead.team, teams: lead.choices, months: months,
    isAdmin: isAdmin, canUpload: isAdmin, canFinal: isAdmin || me.role === '팀장', canLink: isAdmin || me.role === '팀장', minNote: f.settings.확정비고최소글자, hidden2step: hidden2 || undefined }; // 2026-11-24 재홍님: 최종 확정 = 그 팀 팀장 + 관리자
  if (!month) { res.status(200).json(Object.assign(base, { month: null, data: null })); return; }
  const data = confirmedSales.buildView({ year: year, month: month, team: lead.team, customers: f.customers, planRows: f.planRows, confRows: f.confRows, progRows: f.progRows,
    minNote: f.settings.확정비고최소글자, twoStep: twoStep, me: me ? me.name : '', scope: !isAdmin && me.role === '담당' ? 'mine' : 'all', withNames: isAdmin || me.role === '팀장', userRows: mro.userRows, mgrRows: f.mgrRows, noteRows: f.noteRows });
  if (data && data.final) { data.final.name = mro.names[data.final.by] || ''; delete data.final.by; } // 2026-12-08 재홍님: 재고·선매출처럼 "날짜 · 이름" (메일은 안 보냄)
  res.status(200).json(Object.assign(base, { month: month, data: data }));
}
// saveWeeklySalesTest 확정 실적 동작. 관리자: cfPreview·cfUpload(+ 모든 줄 저장·아무 담당 확정 취소). 담당·팀장(배정된 줄): cfSave·cfConfirm·cfCancel(자기 확정)
// cfFinal(최종 확정) = 그 팀 팀장(맡은 팀만 — cfTeam_) + 관리자 (2026-11-24 재홍님)
// 잠금(주간 실적과 같은 잠금) 안에서 시트를 다시 읽고, 쓰기 1번(batchUpdate)
async function confirmedAction_(client, b, mro, email, isAdmin, nowMs, timings) {
  const me = mro.me;
  if (!isAdmin && !(me && me.active && ['팀장', '담당'].indexOf(me.role) >= 0)) return { ok: false, error: 'FORBIDDEN' };
  if (['cfPreview', 'cfUpload'].indexOf(b.action) >= 0 && !isAdmin) return { ok: false, error: 'FORBIDDEN' };
  if (['cfFinal', 'cfUnfinal', 'cfLink', 'cfAssign'].indexOf(b.action) >= 0 && !isAdmin && me.role !== '팀장') return { ok: false, error: 'FORBIDDEN' }; // 2026-11-25 고객사 연결·담당 정하기 = 그 팀 팀장 + 관리자(팀은 cfTeam_)
  if (!mro.fileId) return { ok: false, error: 'SALES_FILE_MISSING', year: Number(b.year) || null };
  const holderId = crypto.randomUUID();
  const gotLock = await acquireLock(firestore, WEEKLY_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS });
  if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
  try {
    const s0 = Date.now();
    const f = await cfFile_(client, mro.fileId);
    timings.salesSheetMs = Date.now() - s0;
    if (!f.ok) return f;
    const teams = weeklySales.teamsOf(f.customers);
    const lead = cfTeam_(me, isAdmin, confirmedSales.cfTeam(b.team || ''), teams);
    if (!lead.ok) return lead;
    const q = competency.quoteTab, w0 = Date.now(), myName = me ? me.name : '';
    const twoStep = cfTwoStep_(f.settings, lead.team);
    const common = { year: b.year, month: b.month, team: lead.team, confRows: f.confRows, progRows: f.progRows, who: email, nowMs: nowMs };
    const write = async function (data, want) {
      if (!data.length) return { ok: true, updatedCells: 0 };
      const n = await perfBatchWrite_(mro.fileId, data);
      timings.writeMs = Date.now() - w0;
      return n < want ? { ok: false, error: 'PARTIAL_WRITE', updatedCells: n } : { ok: true, updatedCells: n };
    };
    const cells = function (ws) { return ws.reduce(function (a, w) { return a + w.values.filter(function (v) { return v !== ''; }).length; }, 0); }; // 빈칸 쓰기(줄 비움)는 세지 않음
    // 2026-11-30 팀장 할 일 NEW: 쓰기를 읽은 줄에 반영해 그 달(들)이 '담당 모두 확정 · 최종 확정 전'인지 다시 보고 켜고 끔
    const cfTodo = async function (months, confWrites, progWrites) {
      const confAfter = salesTodo.applyWrites(f.confRows, confWrites), progAfter = salesTodo.applyWrites(f.progRows, progWrites), y = Number(b.year), out = {};
      for (const m of months) {
        out[m] = await salesTodoSync_(salesTodo.confirmedId(lead.team, y, m), salesTodo.confirmedOn(confAfter, progAfter, y, m, lead.team, twoStep),
          { kind: 'confirmed', team: lead.team, year: y, month: m, recipients: salesTodo.recipients(mro.userRows, lead.team, ADMIN_EMAIL), markedAt: nowMs });
        const inp = salesTodo.confirmedInputRecipients(confAfter, progAfter, y, m, lead.team, twoStep, mro.userRows); // 2026-12-14 담당 NEW(아직 [확정] 전인 담당)
        out[m] += '/' + await salesTodoSync_(salesTodo.confirmedInputId(lead.team, y, m), inp.length > 0, { kind: 'confirmedInput', team: lead.team, year: y, month: m, recipients: inp, markedAt: nowMs });
      }
      return out;
    };
    if (b.action === 'cfPreview' || b.action === 'cfUpload') {
      const plan = confirmedSales.planUpload(Object.assign({}, common, { items: b.items, links: b.links, customers: f.customers, linkRows: f.linkRows, userRows: mro.userRows, mgrRows: f.mgrRows }));
      const summary = { team: plan.team, unlinked: plan.unlinked, weeklyNames: plan.weeklyNames, diff: plan.diff, reopen: plan.reopen, finalUndone: plan.finalUndone,
        first: plan.first, changedAny: plan.changedAny, warnings: plan.warnings, unclosedTotal: plan.unclosedTotal };
      if (!plan.ok) return { ok: false, error: plan.error, field: plan.field };
      if (b.action === 'cfPreview') return Object.assign({ ok: true, preview: true }, summary); // 미리보기: 못 이은 고객사가 있어도 목록을 보여 줌(쓰기 없음)
      const data = plan.linkWrites.map(function (w) { return { range: q(confirmedSales.TAB_LINK) + '!' + w.range, values: [w.values] }; })
        .concat(plan.writes.map(function (w) { return { range: q(confirmedSales.TAB_CONF) + '!' + w.range, values: [w.values] }; }))
        .concat(plan.progWrites.map(function (w) { return { range: q(confirmedSales.TAB_CPROG) + '!' + w.range, values: [w.values] }; }));
      const r = await write(data, cells(plan.linkWrites) + cells(plan.writes) + cells(plan.progWrites));
      if (r.ok) summary.mail = await cfMailMark_(confirmedMail.KIND_UPLOAD, plan.year, plan.month, plan.team, function (prev) { return confirmedMail.uploadRecord(prev, plan, nowMs); }); // 2026-11-25 올림 알림 메일
      if (r.ok) summary.todo = await cfTodo([Number(plan.month)], plan.writes, plan.progWrites); // 다시 올려 확정이 다시 열리면 끔
      return Object.assign(r, r.ok ? summary : {});
    }
    if (b.action === 'cfLink') {
      const plan = confirmedSales.planLink(Object.assign({}, common, { links: b.links, linkRows: f.linkRows, customers: f.customers }));
      if (!plan.ok) return plan;
      const data = plan.linkWrites.map(function (w) { return { range: q(confirmedSales.TAB_LINK) + '!' + w.range, values: [w.values] }; })
        .concat(plan.writes.map(function (w) { return { range: q(confirmedSales.TAB_CONF) + '!' + w.range, values: [w.values] }; }));
      const r = await write(data, cells(plan.linkWrites) + cells(plan.writes));
      return Object.assign(r, { linked: Object.keys(b.links || {}).length, months: plan.months, kept: plan.kept }); // months = 바뀐 달(최종 확정 전), kept = 그대로 둔 최종 확정 달
    }
    if (b.action === 'cfAssign') {
      const plan = confirmedSales.planAssign(Object.assign({}, common, { picks: b.picks, mgrRows: f.mgrRows, userRows: mro.userRows }));
      if (!plan.ok) return plan;
      const data = plan.mgrWrites.map(function (w) { return { range: q(confirmedSales.TAB_MGR) + '!' + w.range, values: [w.values] }; })
        .concat(plan.writes.map(function (w) { return { range: q(confirmedSales.TAB_CONF) + '!' + w.range, values: [w.values] }; }))
        .concat(plan.progWrites.map(function (w) { return { range: q(confirmedSales.TAB_CPROG) + '!' + w.range, values: [w.values] }; }));
      const r = await write(data, cells(plan.mgrWrites) + cells(plan.writes) + cells(plan.progWrites));
      if (r.ok) r.todo = await cfTodo((plan.months || []).map(Number), plan.writes, plan.progWrites); // 담당이 바뀌면 '모두 확정'이 바뀔 수 있음
      return Object.assign(r, { assigned: Object.keys(b.picks || {}).length, months: plan.months, kept: plan.kept, reopened: plan.reopened });
    }
    if (b.action === 'cfSave') {
      const plan = confirmedSales.planEdit(Object.assign({}, common, { edits: b.edits, notes: b.notes, noteRows: f.noteRows, minNote: f.settings.확정비고최소글자, me: myName, isAdmin: isAdmin, isLead: !isAdmin && me.role === '팀장', twoStep: twoStep })); // 2026-11-25 비고 = 묶음마다(실적-확정비고 탭, 그 팀 팀장도 씀 — 팀은 cfTeam_)
      if (!plan.ok) return plan;
      const r = await write(plan.writes.map(function (w) { return { range: q(confirmedSales.TAB_CONF) + '!' + w.range, values: [w.values] }; })
        .concat(plan.noteWrites.map(function (w) { return { range: q(confirmedSales.TAB_NOTE) + '!' + w.range, values: [w.values] }; })), cells(plan.writes) + cells(plan.noteWrites));
      return Object.assign(r, { rows: plan.rows, notes: plan.notes });
    }
    // 확정 = 자기 이름. 확정 취소 = 자기 이름(관리자는 고른 담당도). 최종 확정 = 그 팀 팀장·관리자
    const plan = b.action === 'cfConfirm' ? confirmedSales.planConfirm(Object.assign({}, common, { manager: myName, minNote: f.settings.확정비고최소글자, noteRows: f.noteRows, twoStep: twoStep }))
      : b.action === 'cfCancel' ? confirmedSales.planCancel(Object.assign({}, common, { manager: isAdmin && b.manager ? b.manager : myName }))
      : b.action === 'cfUnfinal' ? confirmedSales.planUnfinal(common) // 2026-11-30 최종 확정 취소(그 팀 팀장·관리자 — 팀은 cfTeam_)
      : confirmedSales.planFinal(Object.assign({}, common, { twoStep: twoStep, minNote: f.settings.확정비고최소글자, noteRows: f.noteRows })); // 2026-12-01 2단계 팀은 비고도 여기서
    if (!plan.ok) return plan;
    const r = await write([{ range: q(confirmedSales.TAB_CPROG) + '!' + plan.write.range, values: [plan.write.values] }], cells([plan.write]));
    if (r.ok && b.action === 'cfConfirm') { // 2026-11-25 담당 모두 확정 → 팀장에게 '최종 확정' 알림 메일 예약
      const y = Number(b.year), m = Number(b.month);
      const st = confirmedSales.stateOf(f.progRows.concat([plan.write.values]), y, m, lead.team);
      const rec = confirmedMail.doneRecord(y, m, lead.team, confirmedSales.confRowsOf(f.confRows, y, m, lead.team), st, nowMs);
      if (rec) r.mail = await cfMailMark_(confirmedMail.KIND_DONE, y, m, lead.team, function () { return rec; });
    }
    if (r.ok) r.todo = await cfTodo([Number(b.month)], [], [plan.write]); // 확정·확정 취소·최종 확정
    return Object.assign(r, { stage: plan.write.values[3] });
  } finally {
    await releaseLock(firestore, WEEKLY_LOCK_NAME, holderId);
  }
}

// POST /saveWeeklySalesTest { sessionToken, idempotencyKey, action, year, month, week, team, entries | customer | changes }
exports.saveWeeklySalesTest = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  const t0 = Date.now();
  try {
    const b = req.body || {};
    const auth = await authenticateSession(firestore, b.sessionToken);
    if (!auth.ok) { res.status(auth.status).json(authFailureResponseBody_(Date.now() - t0, auth)); return; }
    const timings = Object.assign({}, auth.timings);
    if (['save', 'complete', 'reopen', 'addCustomer', 'updateCustomers', 'proxyComplete', 'proxyReopen', 'setMode', 'saveSettings'].indexOf(b.action) < 0 && STOCK_ACTIONS.indexOf(b.action) < 0 && CF_ACTIONS.indexOf(b.action) < 0) {
      res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'NOT_IMPLEMENTED', action: b.action || null }); return;
    }
    if (!b.idempotencyKey) { res.status(200).json({ ok: false, serverMs: Date.now() - t0, error: 'MISSING_FIELDS' }); return; }
    const result = await withIdempotency(firestore, b.idempotencyKey, 'weeklySales_' + b.action, async function () {
      const email = String(auth.email || '').trim().toLowerCase(), isAdmin = email === ADMIN_EMAIL, nowMs = Date.now();
      const client = await getSheetsClient();
      if (STOCK_ACTIONS.indexOf(b.action) >= 0) return await stockAction_(client, b, email, isAdmin, nowMs, timings); // 2026-12-05 재고·선매출(사용자팀마스터 M열까지 읽음 — 권한·잠금은 그 안에서)
      const year = Number(b.year) || ((weeklySales.currentReport(nowMs).current || {}).year) || competency.seoulYear(nowMs);
      const m0 = Date.now();
      const mro = await weeklyMro_(client, email, year);
      timings.mroSheetMs = Date.now() - m0;
      if (CF_ACTIONS.indexOf(b.action) >= 0) return await confirmedAction_(client, b, mro, email, isAdmin, nowMs, timings); // 확정 실적(권한·잠금은 그 안에서)
      // 3단계: 담당은 save·complete·reopen만(자기 고객사, 지금 보고 주차). 그 밖은 팀장·관리자
      const asMgr = !isAdmin && !!(mro.me && mro.me.active && mro.me.role === '담당') && ['save', 'complete', 'reopen'].indexOf(b.action) >= 0;
      if (!isAdmin && !asMgr && !(mro.me && mro.me.active && mro.me.role === '팀장')) return { ok: false, error: 'FORBIDDEN' };
      if (b.action === 'saveSettings' && !isAdmin) return { ok: false, error: 'FORBIDDEN' }; // 실적 설정은 관리자만(2026-11-23)
      if (!mro.fileId) return { ok: false, error: 'SALES_FILE_MISSING', year: year };
      const holderId = crypto.randomUUID();
      const gotLock = await acquireLock(firestore, WEEKLY_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS });
      if (!gotLock) return { ok: false, error: 'LOCK_TIMEOUT' };
      try {
        let f;
        const s0 = Date.now();
        try { f = await weeklyFile_(client, mro.fileId); } catch (e) {
          return { ok: false, error: 'SHEET_ACCESS_FAILED', httpStatus: (e && e.response && e.response.status) || (e && e.code) || null };
        }
        timings.salesSheetMs = Date.now() - s0;
        const teams = weeklySales.teamsOf(f.customers);
        const q = competency.quoteTab;
        const w0 = Date.now();
        // 고객사 추가: 주차와 무관. 팀장 자기 팀 / 관리자 아무 팀(실적-고객사에 있는 팀만)
        if (b.action === 'addCustomer') {
          const c = b.customer || {};
          const lead = weeklyLeadTeam_(mro.me, isAdmin, c.team || b.team, teams);
          if (!lead.ok) return lead;
          // 확인 2: 지금 보고 주차를 이미 입력 완료한 팀은 팀장이 추가할 수 없음([완료 취소] 뒤 추가). 관리자는 가능(이미 나간 결과 메일은 다시 안 보냄)
          if (!isAdmin) {
            const cur = weeklyEntry_(year, undefined, undefined, f.settings, nowMs);
            if (cur.ok && weeklySales.teamDoneMap(f.progress, cur.year, cur.month, weeklySales.weekKeyOf(cur.entry))[lead.team]) return { ok: false, error: 'ALREADY_DONE' };
          }
          const nowEn = weeklyEntry_(year, undefined, undefined, f.settings, nowMs);
          if (!nowEn.ok) return nowEn; // 적용월 = 이번 보고 달
          const plan = weeklySales.planAddCustomer({ customers: f.customers, team: lead.team, name: c.name, series: c.series, orderType: c.orderType, office: c.office, note: c.note, who: email, nowMs: nowMs, month: nowEn.month });
          if (!plan.ok) return plan;
          const n = await perfBatchWrite_(mro.fileId, [{ range: q(weeklySales.TAB_CUSTOMERS) + '!A' + plan.row + ':L' + plan.row, values: [plan.values] }]);
          timings.writeMs = Date.now() - w0;
          if (n !== weeklySales.CUSTOMER_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, team: lead.team, name: plan.values[2], row: plan.row };
        }
        // 고객사 정보 고치기: 주차·입력 완료와 무관. 팀장 자기 팀 / 관리자 고른 팀. 적용월 = 이번 보고 달(화면이 보는 달과 무관).
        // 잠금 안에서 방금 읽은 시트로 '팀 + 구매사명' 줄을 찾아, 이번 달 줄이 있으면 그 줄의 바뀐 칸만, 없으면 이번 달 줄을 새로 붙인다(지난달 줄은 그대로)
        if (b.action === 'updateCustomers') {
          const lead = weeklyLeadTeam_(mro.me, isAdmin, b.team, teams);
          if (!lead.ok) return lead;
          const nowEn = weeklyEntry_(year, undefined, undefined, f.settings, nowMs);
          if (!nowEn.ok) return nowEn;
          const plan = weeklySales.planUpdateCustomers({ customers: f.customers, team: lead.team, month: nowEn.month, changes: b.changes, managers: weeklySales.managersOf(mro.userRows, lead.team),
            weeklyRows: f.weekly, year: nowEn.year, who: email, nowMs: nowMs });
          if (!plan.ok) return plan;
          if (!plan.writes.length) return { ok: true, team: lead.team, month: plan.month, updatedCells: 0, rows: 0, warnings: [] };
          const n = await perfBatchWrite_(mro.fileId, plan.writes.map(function (w) { return { range: q(weeklySales.TAB_CUSTOMERS) + '!' + w.range, values: [w.values] }; }));
          timings.writeMs = Date.now() - w0;
          const want = plan.writes.reduce(function (a, w) { return a + w.values.length; }, 0);
          if (n !== want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, team: lead.team, month: plan.month, updatedCells: n, rows: plan.rows, warnings: plan.warnings };
        }
        // 2026-11-23 재홍님 승인: 실적 관리 › 실적 설정 [저장](관리자) — 바꾼 키만. 일반 키는 실적-설정 B칸(없는 알려진 키는 새 줄),
        // 입력방식_{팀}은 아래 setMode와 같은 길(planSetMode + 실적-진행 기록 — ⑨ 다음 보고 주차부터). 쓰기 1번(batchUpdate)
        if (b.action === 'saveSettings') {
          const plan = weeklySales.planSaveSettings({ settingRows: f.settingRows, changes: b.changes });
          if (!plan.ok) return plan;
          const data = plan.writes.map(function (w) { return { range: q(weeklySales.TAB_SETTINGS) + '!' + w.range, values: [w.values] }; });
          let want = plan.writes.reduce(function (a, w) { return a + w.values.length; }, 0);
          const modeDone = [];
          if (plan.modes.length) {
            const nowEn = weeklyEntry_(year, undefined, undefined, f.settings, nowMs);
            if (!nowEn.ok) return nowEn;
            let rows = weeklySales.rowsAfter(f.settingRows, plan.writes), prog = f.progress.slice();
            for (const m of plan.modes) {
              if (teams.indexOf(m.team) < 0) return { ok: false, error: 'BAD_TEAM', field: m.team };
              const sm = weeklySales.planSetMode({ settingRows: rows, settings: weeklySales.readSettings(rows), team: m.team, mode: m.mode });
              if (!sm.ok) { if (sm.error === 'NO_CHANGES') continue; return sm; }
              const pw = weeklySales.planProgress({ progressRows: prog, year: nowEn.year, month: nowEn.month, entry: nowEn.entry, team: m.team, stage: sm.stage, who: email, nowMs: nowMs, mail: '' });
              data.push({ range: q(weeklySales.TAB_SETTINGS) + '!' + sm.write.range, values: [sm.write.values] }, { range: q(weeklySales.TAB_PROGRESS) + '!A' + pw.row + ':I' + pw.row, values: [pw.values] });
              want += sm.write.values.length + weeklySales.PROGRESS_COLS;
              rows = weeklySales.rowsAfter(rows, [sm.write]); // 같은 [저장] 안에서 새 줄이 겹치지 않게
              prog = prog.concat([pw.values]);
              modeDone.push({ team: m.team, from: sm.from, to: sm.to });
            }
          }
          if (!data.length) return { ok: true, updatedCells: 0, keys: [], modes: [] };
          const n = await perfBatchWrite_(mro.fileId, data);
          timings.writeMs = Date.now() - w0;
          if (n !== want) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, keys: plan.keys, modes: modeDone };
        }
        // 3단계 ① 입력 방식 바꾸기(팀장 자기 팀 / 관리자 고른 팀): 실적-설정 '입력방식_{팀}' + 실적-진행 기록 한 줄(⑨ 다음 보고 주차부터 적용의 근거)
        if (b.action === 'setMode') {
          const lead = weeklyLeadTeam_(mro.me, isAdmin, b.team, teams);
          if (!lead.ok) return lead;
          const nowEn = weeklyEntry_(year, undefined, undefined, f.settings, nowMs);
          if (!nowEn.ok) return nowEn;
          const plan = weeklySales.planSetMode({ settingRows: f.settingRows, settings: f.settings, team: lead.team, mode: b.mode });
          if (!plan.ok) return plan;
          const pw = weeklySales.planProgress({ progressRows: f.progress, year: nowEn.year, month: nowEn.month, entry: nowEn.entry, team: lead.team, stage: plan.stage, who: email, nowMs: nowMs, mail: '' });
          const n = await perfBatchWrite_(mro.fileId, [{ range: q(weeklySales.TAB_SETTINGS) + '!' + plan.write.range, values: [plan.write.values] },
            { range: q(weeklySales.TAB_PROGRESS) + '!A' + pw.row + ':I' + pw.row, values: [pw.values] }]);
          timings.writeMs = Date.now() - w0;
          if (n !== plan.write.values.length + weeklySales.PROGRESS_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, team: lead.team, from: plan.from, to: plan.to, updatedCells: n };
        }
        const en = asMgr ? weeklyEntry_(year, undefined, undefined, f.settings, nowMs) : weeklyEntry_(year, b.month, b.week, f.settings, nowMs);
        if (!en.ok) return en;
        if (!en.isCurrent && !isAdmin) return { ok: false, error: 'PAST_WEEK' }; // 확정 ②: 지난 주차는 관리자만
        const lead = asMgr ? weeklyMgrTeam_(mro.me, teams) : weeklyLeadTeam_(mro.me, isAdmin, b.team, teams);
        if (!lead.ok) return lead;
        const mode = weeklySales.modeAt(f.settings, f.progress, lead.team, en.entry);
        const three = mode === '3단계';
        if (asMgr && !three) return { ok: false, error: 'MODE_2STEP' };
        if (b.action === 'proxyComplete' && !three) return { ok: false, error: 'MODE_2STEP' };
        const st = weeklySales.allDoneOf(f.customers, f.progress, en.year, en.month, en.entry);
        const isDone = !!st.done[lead.team];
        const key = weeklySales.reportKey(en.year, en.month, en.entry);
        const mus = three ? weeklySales.managerUsersOf(mro.userRows, lead.team) : [];
        const counts = three ? weeklySales.managerCounts(f.customers, lead.team, en.month, mus.map(function (u) { return u.name; })) : {};
        const mdone = three ? weeklySales.managerDoneMap(f.progress, en.year, en.month, weeklySales.weekKeyOf(en.entry), lead.team) : {};
        const myName = asMgr ? mro.me.name : '';
        if (b.action === 'save') {
          if (isDone) return { ok: false, error: 'ALREADY_DONE' }; // 완료 뒤에는 [완료 취소] 후 고친다
          if (asMgr && mdone[myName]) return { ok: false, error: 'MY_DONE' };
          const memails = {}; mus.forEach(function (u) { memails[u.email] = true; });
          const plan = weeklySales.planWeekWrite({ weeklyRows: f.weekly, customers: f.customers, year: en.year, month: en.month, entry: en.entry, team: lead.team, entries: b.entries, who: email, nowMs: nowMs,
            mode: mode, onlyManager: myName, managerEmails: memails });
          if (!plan.ok) return plan;
          if (!plan.writes.length) return { ok: true, updatedCells: 0, rows: 0 };
          const n = await perfBatchWrite_(mro.fileId, plan.writes.map(function (w) { return { range: q(weeklySales.TAB_WEEKLY) + '!A' + w.row + ':' + (w.values.length === 12 ? 'L' : 'J') + w.row, values: [w.values] }; }));
          timings.writeMs = Date.now() - w0;
          if (n !== plan.writes.reduce(function (a, w) { return a + w.values.length; }, 0)) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          return { ok: true, updatedCells: n, rows: plan.writes.length };
        }
        // 3단계 담당 한 사람 기록: 담당 [입력 완료]·[완료 취소], 팀장 [대신 입력 완료]·[취소](2026-11-20 재홍님 승인: 팀장이 대신 완료한 것만) — 팀 완료·NEW·결과 메일과 무관
        if (asMgr || b.action === 'proxyComplete' || b.action === 'proxyReopen') {
          if (isDone) return { ok: false, error: 'ALREADY_DONE' }; // 팀 확정 뒤에는 담당 기록을 바꾸지 않음(팀장이 팀 [완료 취소] 먼저)
          const who = asMgr ? myName : String(b.manager || '').trim();
          if (!counts[who]) return { ok: false, error: asMgr ? 'NO_ROWS' : 'BAD_MANAGER', field: who };
          const complete = b.action !== 'reopen' && b.action !== 'proxyReopen';
          if (complete && mdone[who]) return { ok: false, error: 'ALREADY_DONE', field: who };
          if (!complete && !mdone[who]) return { ok: false, error: 'NOT_DONE', field: who };
          if (b.action === 'proxyReopen' && mdone[who].by === String((mus.find(function (u) { return u.name === who; }) || {}).email || '').trim().toLowerCase()) return { ok: false, error: 'NOT_PROXY', field: who }; // 담당 본인이 한 완료는 담당이 [완료 취소]
          const stage = complete ? '입력 완료' : weeklySales.STAGE_REOPEN;
          const pw = weeklySales.planProgress({ progressRows: f.progress, year: en.year, month: en.month, entry: en.entry, team: lead.team, stage: stage, manager: who, who: email, nowMs: nowMs, mail: '' });
          const n = await perfBatchWrite_(mro.fileId, [{ range: q(weeklySales.TAB_PROGRESS) + '!A' + pw.row + ':I' + pw.row, values: [pw.values] }]);
          timings.writeMs = Date.now() - w0;
          if (n !== weeklySales.PROGRESS_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
          // 2026-11-27 재홍님 승인: 마지막 담당이 [입력 완료]하면 팀 확정 요청 메일 예약(요일 무관, 다음 정시 2분 issueMailBatchTest가 보냄). 실패해도 저장은 성공 — 입력일에는 예전처럼 stage3Jobs가 보냄
          let mail = null;
          if (complete && Object.keys(counts).filter(function (x) { return counts[x]; }).every(function (x) { return x === who || mdone[x]; })) {
            try { mail = await markConfirmPending_(en, lead.team, nowMs); } catch (mkErr) { console.error('[weeklySales] 팀 확정 요청 예약 실패: ' + mkErr); mail = 'MARK_FAILED'; }
          }
          // 2026-11-30 팀장 할 일 NEW: 담당이 모두 완료 → 켬, 누가 [완료 취소] → 끔(지금 주차만 — 지난 주차는 관리자 일)
          let todo = null;
          if (en.isCurrent) {
            const mdAfter = Object.assign({}, mdone); if (complete) mdAfter[who] = { by: email }; else delete mdAfter[who];
            todo = await salesTodoSync_(salesTodo.weeklyId(lead.team), salesTodo.weeklyOn({ three: three, isCurrent: true, teamDone: false, counts: counts, mdone: mdAfter }),
              { kind: 'weekly', team: lead.team, year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry), label: en.entry.label, key: weeklySales.confirmKey(en.year, en.month, en.entry, lead.team), recipients: salesTodo.recipients(mro.userRows, lead.team, ADMIN_EMAIL), markedAt: nowMs });
          }
          return { ok: true, updatedCells: n, team: lead.team, manager: who, stage: stage, proxy: !asMgr, confirmMail: mail, todo: todo };
        }
        if (b.action === 'complete') {
          if (isDone) return { ok: false, error: 'ALREADY_DONE' };
          if (three) { // ⑥ 담당이 모두 [입력 완료](대신 완료 포함)해야 [팀 확정]
            const left = Object.keys(counts).filter(function (n) { return !mdone[n]; });
            if (left.length) return { ok: false, error: 'MANAGERS_NOT_DONE', field: left.join(', ') };
          }
        } else { // reopen
          if (!isDone) return { ok: false, error: 'NOT_DONE' };
          if (st.all && !isAdmin) return { ok: false, error: 'ALL_DONE_ADMIN_ONLY' }; // 확정 ③: 4팀 완료 뒤에는 관리자만
        }
        const stage = b.action === 'complete' ? (three ? weeklySales.STAGE_CONFIRM : '입력 완료') : weeklySales.STAGE_REOPEN;
        const pw = weeklySales.planProgress({ progressRows: f.progress, year: en.year, month: en.month, entry: en.entry, team: lead.team, stage: stage, who: email, nowMs: nowMs, mail: '' });
        const n = await perfBatchWrite_(mro.fileId, [{ range: q(weeklySales.TAB_PROGRESS) + '!A' + pw.row + ':I' + pw.row, values: [pw.values] }]);
        timings.writeMs = Date.now() - w0;
        if (n !== weeklySales.PROGRESS_COLS) return { ok: false, error: 'PARTIAL_WRITE', updatedCells: n };
        // NEW 상태: 4팀 모두 완료가 되면 latest = 이 주차, 4팀 완료였던 주차를 관리자가 풀면 latest 지움(결과 메일은 다시 안 보냄 — 메일 문서는 그대로)
        const after = weeklySales.allDoneOf(f.customers, f.progress.concat([pw.values]), en.year, en.month, en.entry);
        const ref = firestore.collection(WEEKLY_STATE).doc('latest');
        if (after.all) {
          await ref.set({ key: key, year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry), label: en.entry.label, at: FieldValue.serverTimestamp() });
        } else if (st.all) {
          const cur = await ref.get();
          if (cur.exists && cur.data().key === key) await ref.delete();
        }
        // 2026-11-30 팀장 할 일 NEW: [팀 확정] → 끔, 팀 [완료 취소]인데 담당은 모두 완료 그대로 → 다시 켬(지금 주차만)
        let todo = null;
        if (three && en.isCurrent) {
          todo = await salesTodoSync_(salesTodo.weeklyId(lead.team), salesTodo.weeklyOn({ three: three, isCurrent: true, teamDone: !!after.done[lead.team], counts: counts, mdone: mdone }),
            { kind: 'weekly', team: lead.team, year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry), label: en.entry.label, key: weeklySales.confirmKey(en.year, en.month, en.entry, lead.team), recipients: salesTodo.recipients(mro.userRows, lead.team, ADMIN_EMAIL), markedAt: nowMs });
        }
        return { ok: true, updatedCells: n, team: lead.team, stage: stage, allDone: after.all, mailWaitMin: f.settings.결과메일대기분, todo: todo };
      } finally {
        await releaseLock(firestore, WEEKLY_LOCK_NAME, holderId);
      }
    });
    res.status(200).json(Object.assign({ serverMs: Date.now() - t0, timings: timings }, result));
  } catch (err) {
    res.status(500).json({ ok: false, serverMs: Date.now() - t0, error: String((err && err.message) || err) });
  }
};

// issueMailBatchTest(매시 2분)에서 부름: ① 4팀 완료 결과 메일(latest 문서가 있고 아직 안 보낸 주차) ② 16시 알림(입력일·마감 시각 이후·미완료 팀)
// 메일 1건 = weeklySalesMails 문서 1개(done이면 건너뜀, 일부 실패면 다음 정시에 남은 사람만 — 성과 마감 메일과 같은 방식). 보낸 뒤 실적-진행에 기록 한 줄.
// ===== [2026-11-25] 확정 실적 알림 메일 (lib/confirmedMail.js) =====
// issueMailBatchTest(매시)에서 자체 try/catch로 돈다. Firestore confirmedSalesMails에서 status 'pending'만 읽고(없으면 시트도 안 읽음),
// 결과메일대기분이 지난 건만 그해 실적관리 파일을 다시 읽어 지금 상태로 받는 사람을 정해 보냄. 보낸 뒤 실적-확정진행에 '알림 메일' 줄(사람이 시트에서 보게)
async function runConfirmedMail_(nowMs) {
  const snap = await firestore.collection(confirmedMail.COLL).where('status', '==', 'pending').get();
  if (snap.empty) return { skipped: true, reason: 'NOTHING_PENDING' };
  const client = await getSheetsClient();
  const files = {}, summary = { sent: [], waiting: 0, skipped: [] }, logs = [];
  let loggedIn = false;
  for (const ds of snap.docs) {
    const d = ds.data(), ref = ds.ref, year = Number(d.year);
    if (!files[year]) { const mro = await weeklyMro_(client, '', year); files[year] = { mro: mro, f: mro.fileId ? await cfFile_(client, mro.fileId) : null }; }
    const mro = files[year].mro, f = files[year].f;
    if (!f || !f.ok) { summary.skipped.push(ds.id + ':NO_FILE'); continue; } // 파일·탭을 못 읽으면 기다렸다가 다음 정시에 다시
    if (f.settings.메일사용 === false) { await ref.set({ status: 'off', updatedAt: FieldValue.serverTimestamp() }, { merge: true }); summary.skipped.push(ds.id + ':DISABLED'); continue; }
    if (!confirmedMail.due(d, nowMs, f.settings)) { summary.waiting++; continue; }
    const job = confirmedMail.buildJob({ doc: d, confRows: f.confRows, progRows: f.progRows, userRows: mro.userRows, mgrRows: f.mgrRows, customers: f.customers,
      adminEmail: ADMIN_EMAIL, minNote: f.settings.확정비고최소글자, twoStep: cfTwoStep_(f.settings, confirmedSales.cfTeam(d.team)) }); // 2026-12-01 2단계 팀은 팀장에게만
    if (job.skip) { await ref.set({ status: 'skipped', reason: job.skip, updatedAt: FieldValue.serverTimestamp() }, { merge: true }); summary.skipped.push(ds.id + ':' + job.skip); continue; }
    const before = {}; (d.sentTo || []).forEach(function (e) { before[e] = true; });
    const msgs = job.recipients.filter(function (r) { return !before[r.email]; }).map(function (r) {
      const parts = confirmedMail.mailParts(job.info, r, perfCloseMail.APP_URL);
      return { to: parts.to, subject: parts.subject, text: perfCloseMail.buildText(parts), html: perfCloseMail.buildHtml(parts) };
    });
    if (!msgs.length) { await ref.set({ status: 'done', updatedAt: FieldValue.serverTimestamp() }, { merge: true }); continue; }
    if (!loggedIn) {
      try { await mailer.verifyLogin(); loggedIn = true; } catch (loginErr) { summary.loginFailed = mailer.describeError(loginErr); break; } // 로그인 1번만(계정 잠김 방지), 다음 정시에 다시
    }
    const sent = (d.sentTo || []).slice(); let failed = 0;
    const res = await mailer.sendMessages(msgs);
    if (!res.ok) failed = msgs.length; else res.results.forEach(function (x) { if (x.ok) sent.push(x.to); else failed++; });
    const tries = (Number(d.tries) || 0) + 1;
    const now = (await ref.get()).data() || {};
    if (Number(now.atMs) !== Number(d.atMs)) { summary.skipped.push(ds.id + ':CHANGED'); continue; } // 보내는 사이 다시 올림·다시 확정 → 새 예약을 그대로 둠
    await ref.set({ status: failed && tries < 3 ? 'pending' : (failed ? 'partial' : 'done'), sentTo: sent, failed: failed, tries: tries, updatedAt: FieldValue.serverTimestamp() }, { merge: true }); // 실패한 사람만 다음 정시에 다시(3번까지)
    const n = msgs.length - failed;
    summary.sent.push({ id: ds.id, sent: n, failed: failed });
    if (n > 0) logs.push({ fileId: mro.fileId, year: year, month: Number(d.month), team: confirmedSales.cfTeam(d.team), stage: d.kind === confirmedMail.KIND_DONE ? '알림 메일(모두 확정)' : '알림 메일(올림)', n: n });
  }
  // 실적-확정진행에 기록(stateOf는 모르는 단계를 무시). 잠금 안에서 다시 읽고 이어 쓰기 — 실패해도 메일은 이미 나갔으므로 로그만
  for (const fileId of Object.keys(logs.reduce(function (a, l) { a[l.fileId] = true; return a; }, {}))) {
    const holderId = crypto.randomUUID();
    try {
      if (!(await acquireLock(firestore, WEEKLY_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS }))) continue;
      try {
        const fresh = await cfFile_(client, fileId);
        if (!fresh.ok) continue;
        const q = competency.quoteTab, stamp = weeklySales.seoulStamp(nowMs);
        let row = (function () { let last = 1; (fresh.progRows || []).forEach(function (r, i) { if ((r || []).some(function (c) { return String(c === undefined || c === null ? '' : c).trim() !== ''; })) last = i + 2; }); return last + 1; })(); // 다음 빈 줄(confirmedSales nextFreeRow와 같은 규칙)
        const data = logs.filter(function (l) { return l.fileId === fileId; }).map(function (l) {
          const w = { range: q(confirmedSales.TAB_CPROG) + '!A' + row + ':G' + row, values: [[l.year, l.month, l.team, l.stage, l.n + '통', '자동', stamp]] }; row++; return w;
        });
        await perfBatchWrite_(fileId, data);
      } finally { await releaseLock(firestore, WEEKLY_LOCK_NAME, holderId); }
    } catch (logErr) { console.error('[confirmedMail] 진행 기록 실패(메일은 발송됨): ' + logErr); }
  }
  return summary;
}

// 재고·선매출 알림 메일 보내기(2026-12-07 3단계). 그해 실적관리 파일을 한 번 읽어 지금 상태로 판단 — 최종 확정·모두 완료가 바뀌었으면 안 보냄
// 독촉은 기한을 한 번 알면(dueYmd) 전날·당일이 아닌 날엔 시트를 읽지 않음
async function runStockMail_(nowMs) {
  const snap = await firestore.collection(stockMail.COLL).where('status', 'in', ['pending', 'active']).get();
  if (snap.empty) return { skipped: true, reason: 'NOTHING_PENDING' };
  const client = await getSheetsClient();
  const files = {}, summary = { sent: [], waiting: 0, skipped: [] }, today = weeklySales.seoulStamp(nowMs).slice(0, 10);
  let loggedIn = false;
  for (const ds of snap.docs) {
    const d = ds.data(), ref = ds.ref, year = Number(d.year);
    const setSt = async function (v) { await ref.set(Object.assign(v, { updatedAt: FieldValue.serverTimestamp() }), { merge: true }); };
    if (d.kind === stockMail.KIND_REMIND && d.dueYmd && today < (d.remindFrom || stockMail.prevBizDay(d.dueYmd))) { summary.waiting++; continue; } // 직전 근무일 전이면 기다림(쉬는 날 뺌 · remindFrom = 공휴일까지 따진 날)
    if (!files[year]) { const mro = await stockMro_(client, '', year); files[year] = { mro: mro, f: mro.fileId ? await stockFile_(client, mro.fileId) : null }; }
    const mro = files[year].mro, f = files[year].f;
    if (!f || !f.ok) { summary.skipped.push(ds.id + ':NO_FILE'); continue; }
    const ms = weeklySales.readSettings(f.settingRows);
    if (ms.메일사용 === false) { await setSt({ status: 'off' }); summary.skipped.push(ds.id + ':DISABLED'); continue; }
    const progRows = f.rows[stockPresales.TAB_PROG], up = stockLastUpload_(progRows, d.ym, mro.names);
    const hol = f.settings.holidays, dueYmd = up ? stockMail.dueDate(up.at, f.settings.due, hol) : '';
    let remind = null;
    if (d.kind === stockMail.KIND_REMIND) {
      const remindFrom = dueYmd ? stockMail.prevBizDay(dueYmd, hol) : '';
      if (dueYmd && (d.dueYmd !== dueYmd || d.remindFrom !== remindFrom)) await setSt({ dueYmd: dueYmd, remindFrom: remindFrom });
      remind = stockMail.remindToday(d, nowMs, dueYmd, hol);
      if (remind && remind.close) { await setSt({ status: 'closed', reason: 'PAST_DUE' }); continue; }
      if (!remind) { summary.waiting++; continue; }
    } else if (!stockMail.due(d, nowMs, ms)) { summary.waiting++; continue; }
    const view = stockPresales.buildView({ ym: d.ym, team: d.team, itemRows: f.rows[stockPresales.TAB_ITEMS], sumRows: [], answerer: stockAnswerer_(mro.people, f.settings, f.rows[stockPresales.TAB_ASSIGN]) });
    const status = stockPresales.answerStatus(view.items, progRows, d.ym, d.team, mro.people);
    const job = stockMail.buildJob({ doc: d, items: view.items, status: status, final: !!stockPresales.finalState(progRows, d.ym, d.team), people: mro.people, adminEmail: ADMIN_EMAIL, dueYmd: dueYmd, remind: remind });
    if (job.skip) {
      if (d.kind !== stockMail.KIND_REMIND) await setSt({ status: 'skipped', reason: job.skip });
      else if (job.skip === 'ALREADY_FINAL' || job.skip === 'ALL_DONE' || job.skip === 'NO_DATA') await setSt({ status: 'closed', reason: job.skip });
      else await setSt({ sentDays: (d.sentDays || []).concat([remind.day]) }); // 그날 보낼 사람이 없으면 그날은 끝
      summary.skipped.push(ds.id + ':' + job.skip); continue;
    }
    const before = {}; if (d.kind !== stockMail.KIND_REMIND) (d.sentTo || []).forEach(function (e) { before[e] = true; });
    const msgs = job.recipients.filter(function (r) { return !before[r.email]; }).map(function (r) {
      const parts = stockMail.mailParts(job.info, r, perfCloseMail.APP_URL);
      return { to: parts.to, subject: parts.subject, text: perfCloseMail.buildText(parts), html: perfCloseMail.buildHtml(parts) };
    });
    if (!msgs.length) { await setSt(d.kind === stockMail.KIND_REMIND ? { sentDays: (d.sentDays || []).concat([remind.day]) } : { status: 'done' }); continue; }
    if (!loggedIn) {
      try { await mailer.verifyLogin(); loggedIn = true; } catch (loginErr) { summary.loginFailed = mailer.describeError(loginErr); break; } // 로그인 1번만(계정 잠김 방지), 다음 정시에 다시
    }
    const sent = (d.sentTo || []).slice(); let failed = 0;
    const res = await mailer.sendMessages(msgs);
    if (!res.ok) failed = msgs.length; else res.results.forEach(function (x) { if (x.ok) sent.push(x.to); else failed++; });
    const tries = (Number(d.tries) || 0) + 1;
    const now = (await ref.get()).data() || {};
    if (Number(now.atMs) !== Number(d.atMs)) { summary.skipped.push(ds.id + ':CHANGED'); continue; } // 보내는 사이 다시 올림 → 새 예약을 그대로 둠
    if (d.kind === stockMail.KIND_REMIND) await setSt({ sentDays: failed && tries < 3 ? (d.sentDays || []) : (d.sentDays || []).concat([remind.day]), tries: failed && tries < 3 ? tries : 0 });
    else await setSt({ status: failed && tries < 3 ? 'pending' : (failed ? 'partial' : 'done'), sentTo: sent, failed: failed, tries: tries });
    summary.sent.push({ id: ds.id, sent: msgs.length - failed, failed: failed });
  }
  return summary;
}
// 팀 확정 요청 메일 예약 표시(weeklySalesMails/confirm_{연}_{월}_{주차}_{팀}). 이미 보냈으면(done) 그대로 둠 — 주차마다 1번
async function markConfirmPending_(en, team, nowMs) {
  const key = weeklySales.confirmKey(en.year, en.month, en.entry, team);
  const ref = firestore.collection(WEEKLY_MAILS).doc(key);
  const snap = await ref.get();
  if (snap.exists && snap.data().status === 'done') return 'ALREADY_SENT';
  await ref.set({ status: 'pending', kind: 'confirm', team: team, year: en.year, month: en.month, week: weeklySales.weekKeyOf(en.entry), markedAt: nowMs, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return 'PENDING';
}
async function runWeeklySalesMail_(nowMs) {
  const stateSnap = await firestore.collection(WEEKLY_STATE).doc('latest').get();
  const latest = stateSnap.exists ? stateSnap.data() : null;
  // 시트를 읽기 전에 할 일이 있는지부터: 결과 메일 대기(latest 있고 그 메일 문서가 done 아님) 또는 오늘이 입력일
  let resultPending = false;
  if (latest && latest.key) {
    const rs = await firestore.collection(WEEKLY_MAILS).doc('result_' + latest.key).get();
    resultPending = !(rs.exists && rs.data().status === 'done');
  }
  const guess = weeklySales.currentReport(nowMs).current;
  // 입력일(월요일)에만 시트를 읽는다. 실제 시각 판단(팀장마감시각, 시트 값)은 reminderJobs 안에서
  const maybeRemind = !!guess && guess.inputDate === weeklySales.seoulToday(nowMs);
  // 2026-11-27 팀 확정 요청 예약(saveWeeklySalesTest가 담당 마지막 [입력 완료] 때 남김) — 요일과 상관없이 예약이 있을 때만 시트를 읽는다
  const pendSnap = await firestore.collection(WEEKLY_MAILS).where('status', '==', 'pending').get();
  const pending = pendSnap.docs.map(function (d) { return Object.assign({ key: d.id }, d.data()); }).filter(function (g) { return g.kind === 'confirm'; });
  if (!resultPending && !maybeRemind && !pending.length) return { skipped: true, reason: 'NOTHING_DUE' };
  const client = await getSheetsClient();
  const year = resultPending ? Number(latest.year) : maybeRemind ? guess.year : Number(pending[0].year);
  const mro = await weeklyMro_(client, '', year);
  if (!mro.fileId) {
    // 확인 4: 결과 메일을 보내야 하는데 그해 파일 줄('설정' 실적관리파일_{연도})이 없으면 관리자에게 1번만 알림. 줄을 다시 넣으면 다음 정시에 보냄(문서는 done이 아님)
    if (resultPending) {
      const ref = firestore.collection(WEEKLY_MAILS).doc('result_' + latest.key);
      const prev = (await ref.get()).data() || {};
      if (!prev.noFileNotified) {
        try {
          await mailer.verifyLogin();
          const msg = "'설정' 탭에 " + weeklySales.FILE_KEY_PREFIX + year + ' 줄이 없어 ' + latest.label + '(' + latest.month + '월) 주간 실적 결과 메일을 보내지 못했어요. 줄을 다시 넣으면 다음 정시 2분에 자동으로 보내요.';
          await mailer.sendMessages([{ to: mailer.FROM_ADDRESS, subject: '[MRO 워크허브] 주간 실적 결과 메일 보류 — ' + year + '년 실적관리 파일 없음', text: msg, html: '<p style="font-size:13px;">' + msg.replace(/[<>&]/g, '') + '</p>' }]);
          await ref.set({ status: 'no_file', noFileNotified: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        } catch (nfErr) { console.error('[weeklySalesMail] 파일 없음 알림 실패: ' + nfErr); }
      }
    }
    return { skipped: true, reason: 'NO_FILE', year: year };
  }
  const f = await weeklyFile_(client, mro.fileId);
  if (f.settings.메일사용 === false) return { skipped: true, reason: 'DISABLED' };
  const summary = { result: null, remind: [] };
  const jobs = [];
  if (resultPending) {
    const en = weeklyEntry_(latest.year, latest.month, latest.week, f.settings, nowMs);
    const allDone = en.ok && weeklySales.allDoneOf(f.customers, f.progress, en.year, en.month, en.entry).all;
    const atMs = latest.at && typeof latest.at.toMillis === 'function' ? latest.at.toMillis() : null; // 4팀 완료 시각(다시 완료하면 새 시각)
    if (allDone && !weeklySales.resultDue(atMs, nowMs, f.settings)) {
      summary.result = 'WAITING'; // 2026-11-17 재홍님 요청: 4팀 완료 뒤 결과메일대기분(실적-설정, 기본 60분)이 지나야 보냄
    } else if (allDone) {
      jobs.push({ key: 'result_' + latest.key, kind: 'result', team: '전사', year: en.year, month: en.month, entry: en.entry, recipients: weeklySales.resultRecipients(mro.userRows) });
    } else summary.result = 'NOT_ALL_DONE';
  }
  weeklySales.reminderJobs({ nowMs: nowMs, settings: f.settings, customers: f.customers, progressRows: f.progress, weeklyRows: f.weekly, users: mro.userRows, adminEmail: ADMIN_EMAIL })
    .forEach(function (j) { jobs.push(j); });
  // 3단계(2026-11-17 확정 ⑦): 담당 마감 알림(담당마감시각 이후 미완료 담당 본인) · 팀장 확정 요청(담당 모두 완료, 팀 확정 전)
  weeklySales.stage3Jobs({ nowMs: nowMs, settings: f.settings, customers: f.customers, progressRows: f.progress, weeklyRows: f.weekly, users: mro.userRows, adminEmail: ADMIN_EMAIL })
    .forEach(function (j) { jobs.push(j); });
  // 예약된 팀 확정 요청(이 파일 연도만 — 다른 연도 예약은 그 연도를 읽는 정시에). 입력일에 stage3Jobs와 겹치면 키가 같아 1번만
  const cf = weeklySales.confirmJobsFor({ nowMs: nowMs, settings: f.settings, customers: f.customers, progressRows: f.progress, users: mro.userRows, adminEmail: ADMIN_EMAIL,
    targets: pending.filter(function (g) { return Number(g.year) === year; }) });
  cf.jobs.forEach(function (j) { if (!jobs.some(function (x) { return x.key === j.key; })) jobs.push(j); });
  for (const c of cf.cancel) { // 더 보낼 필요 없는 예약은 닫아서 매시간 시트를 다시 읽지 않게
    await firestore.collection(WEEKLY_MAILS).doc(c.key).set({ status: 'cancelled', reason: c.reason, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  if (cf.cancel.length) summary.cancelled = cf.cancel;
  if (!jobs.length) return Object.assign(summary, { due: 0 });
  let view = null, loggedIn = false;
  const logRows = [];
  for (const job of jobs) {
    const ref = firestore.collection(WEEKLY_MAILS).doc(job.key);
    const snap = await ref.get();
    const prev = snap.exists ? snap.data() : {};
    if (prev.status === 'done') continue;
    const sentBefore = {}; (prev.sentTo || []).forEach(function (e) { sentBefore[e] = true; });
    const todo = job.recipients.filter(function (r) { return !sentBefore[r.email]; });
    if (job.kind === 'result' && !view) {
      const pr = await batchGetValues(client, mro.fileId, [encodeURIComponent(competency.quoteTab(weeklySales.TAB_PLAN) + '!A2:AO')], { unformatted: true });
      view = weeklySales.buildReportView({ year: job.year, month: job.month, entry: job.entry, plan: weeklySales.weekPlan(job.year, job.month, f.settings),
        today: weeklySales.seoulToday(nowMs), nowEntry: null, settings: f.settings, customers: f.customers, planRows: (pr[0] && pr[0].values) || [],
        weeklyRows: f.weekly, progressRows: f.progress, names: mro.names, adminEmail: ADMIN_EMAIL, adminTeam: mro.adminTeam });
    }
    const msgs = todo.map(function (r) {
      const parts = job.kind === 'result' ? weeklySales.resultParts(job, view, r, perfCloseMail.APP_URL)
        : job.kind === 'mremind' ? weeklySales.managerRemindParts(job, r, perfCloseMail.APP_URL)
        : job.kind === 'confirm' ? weeklySales.confirmParts(job, r, perfCloseMail.APP_URL) : weeklySales.reminderParts(job, r, perfCloseMail.APP_URL);
      return { to: parts.to, subject: parts.subject, text: perfCloseMail.buildText(parts), html: perfCloseMail.buildHtml(parts) };
    });
    if (!msgs.length) { await ref.set({ status: 'done', sentTo: prev.sentTo || [], updatedAt: FieldValue.serverTimestamp() }, { merge: true }); continue; }
    if (!loggedIn) {
      try { await mailer.verifyLogin(); loggedIn = true; } catch (loginErr) {
        await ref.set(Object.assign({ status: 'login_failed', error: mailer.describeError(loginErr), updatedAt: FieldValue.serverTimestamp() }, // 팀 확정 요청은 예약을 남겨 다음 정시에 다시
          job.kind === 'confirm' ? { status: 'pending', kind: 'confirm', team: job.team, year: job.year, month: job.month, week: weeklySales.weekKeyOf(job.entry) } : {}), { merge: true });
        summary.loginFailed = true; break;
      }
    }
    const sent = (prev.sentTo || []).slice(); let failed = 0;
    const r = await mailer.sendMessages(msgs);
    if (!r.ok) failed = msgs.length;
    else r.results.forEach(function (x) { if (x.ok) sent.push(x.to); else failed++; });
    await ref.set({ status: failed ? 'partial' : 'done', kind: job.kind, team: job.team, sentTo: sent, failed: failed, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const nSent = msgs.length - failed;
    if (job.kind === 'result') summary.result = { sent: nSent, failed: failed }; else summary.remind.push({ kind: job.kind, team: job.team, sent: nSent, failed: failed, proxy: job.proxy });
    if (nSent > 0) logRows.push({ job: job, mail: nSent + '통' + (failed ? ' (실패 ' + failed + ')' : '') + (job.proxy ? ' · 팀장 없음 → 관리자' : '') });
  }
  // 실적-진행에 기록(사람이 시트에서 볼 수 있게). 잠금 안에서 다시 읽고 이어 쓰기 — 실패해도 메일은 이미 나갔으므로 로그만
  if (logRows.length) {
    const holderId = crypto.randomUUID();
    try {
      if (await acquireLock(firestore, WEEKLY_LOCK_NAME, holderId, { waitMs: WEEKLY_LOCK_WAIT_MS, staleMs: WEEKLY_LOCK_STALE_MS, pollMs: WEEKLY_LOCK_POLL_MS })) {
        try {
          const fresh = await weeklyFile_(client, mro.fileId);
          let rows = fresh.progress.slice();
          const data = logRows.map(function (l) {
            const pw = weeklySales.planProgress({ progressRows: rows, year: l.job.year, month: l.job.month, entry: l.job.entry, team: l.job.team,
              stage: l.job.kind === 'result' ? weeklySales.STAGE_MAIL_RESULT : l.job.kind === 'mremind' ? weeklySales.STAGE_MAIL_MREMIND : l.job.kind === 'confirm' ? weeklySales.STAGE_MAIL_CONFIRM : weeklySales.STAGE_MAIL_REMIND,
              who: '자동', nowMs: nowMs, mail: l.mail, manager: l.job.kind === 'mremind' ? l.job.recipients[0].name : '' });
            rows = rows.concat([pw.values]);
            return { range: competency.quoteTab(weeklySales.TAB_PROGRESS) + '!A' + pw.row + ':I' + pw.row, values: [pw.values] };
          });
          await perfBatchWrite_(mro.fileId, data);
        } finally { await releaseLock(firestore, WEEKLY_LOCK_NAME, holderId); }
      }
    } catch (logErr) { console.error('[weeklySalesMail] 진행 기록 실패(메일은 발송됨): ' + logErr); }
  }
  return summary;
}

// =====================================================================
// 2026-12-23 시황 리포트 4-나 — reportBatchTest (설계서 v1.14 §4, 계산은 lib/reportPost.js)
// 비공개 배포(--no-allow-unauthenticated). dispatchBatchTest가 매시 2분(slot 0)에 부른다.
// - 설정 '리포트게시시각'(기본 6, 없으면 6) 전이면 NOT_YET. 그날 다 끝냈으면 DONE_TODAY(Firestore reportRuns/{서울날짜}).
// - 그날 요일 계열 원자재 → 게시물(시황게시물 A~K 한 줄, I=리포트·J=준비 → 4-가 숨김으로 아무에게도 안 보임).
// - AI = Bedrock Responses API(/openai/v1/responses, us.openai.gpt-6-luna) + web_search(external_web_access:false) + store:false.
//   키는 materialSweepTest와 같은 Secret(OPENAI_API_KEY). 모델·주소는 환경변수 REPORT_MODEL·REPORT_RESPONSES_URL로 바꿀 수 있음.
// - 예외: 검색 0회 → 그대로 게시(K='[]', 출처는 F열 SunSirs) · url_citation 없음 → 검색 결과 주소로 K · 401/403 → 다시 안 함, 숫자만 +
//   관리자 메일 하루 1번 · 시간 초과/네트워크/429/5xx → 1번 더, 그래도 안 되면 숫자만. 숫자만 = K '숫자만' → 다음 날부터 최대 2번 AI로 다시 채움(D·E·K만, ID 그대로).
// - {"dryRun":true} → 쓰지 않고 대상 목록만. {"dryRun":true,"aiSample":1} → 첫 대상 1개만 실제 AI 호출해 결과를 보여 줌(시트에 안 씀).
//   {"series":"수지"} → 요일 대신 그 계열(시험용, dryRun과 함께만).
// =====================================================================
const reportPost = require('./lib/reportPost');
const REPORT_RUNS = 'reportRuns';
const REPORT_ALERTS = 'reportAlerts';
const REPORT_BUDGET_MS = 240000;       // materialSweepTest와 같은 4분 예산(배포 timeout 300초, dispatch 대기 290초)
const REPORT_CONCURRENCY = 6;
const REPORT_CALL_TIMEOUT_MS = 120000; // 한 번 호출 최대 대기(12/22 시험 호출은 150초 제한 안에서 성공 — 걸린 시간은 4-나 dryRun에서 잼)
const REPORT_MIN_START_MS = 45000;     // 남은 시간이 이보다 적으면 새 원자재를 시작하지 않음(다음 시간 호출이 이어서 함)
const REPORT_WRITE_RESERVE_MS = 15000;
const REPORT_READ_RANGES = [POLL_SETTINGS_RANGE, encodeURIComponent('원자재마스터!A2:I'), encodeURIComponent(SHEET_ITEM_NAME + '!A2:I'),
  encodeURIComponent('시황-시세!A2:K'), encodeURIComponent(SHEET_POST_NAME + '!A2:K')];

// 2026-12-24: 검색 결과 주소는 include에 'web_search_call.action.sources'를 넣어야 응답에 실림(OpenAI Responses 문서 — create의 include 값).
// 12/24 기초 화학품 24건: 검색은 1~4번씩 했는데(reportRuns/2026-12-24 rows.searches) url_citation 0개·검색 주소 0개 → K열 23건 빈칸.
// Bedrock이 include를 모르면 400일 수 있어, 400이면 include 없이 같은 요청을 1번 더 보냄(예전과 똑같은 요청).
async function callReportAi_(prompt, timeoutMs) {
  const first = await callReportAiOnce_(prompt, timeoutMs, true);
  if (first.httpStatus !== 400) return first;
  const second = await callReportAiOnce_(prompt, Math.max(20000, timeoutMs - (first.ms || 0)), false);
  return Object.assign(second, { includeFallback: true, ms: (second.ms || 0) + (first.ms || 0) });
}

async function callReportAiOnce_(prompt, timeoutMs, withSources) {
  const t0 = Date.now();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { httpStatus: 0, ms: 0, error: 'NO_API_KEY' };
  const url = String(process.env.REPORT_RESPONSES_URL || '').trim() || reportPost.REPORT_URL_DEFAULT;
  const model = String(process.env.REPORT_MODEL || '').trim() || reportPost.REPORT_MODEL_DEFAULT;
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify(Object.assign({ model: model, input: prompt, tools: [{ type: 'web_search', external_web_access: false }], store: false },
        withSources ? { include: ['web_search_call.action.sources'] } : {})),
      signal: controller.signal
    });
    if (res.status < 200 || res.status >= 300) return { httpStatus: res.status, ms: Date.now() - t0, error: 'HTTP_' + res.status };
    const json = await res.json();
    return { httpStatus: res.status, ms: Date.now() - t0, json: json, tokens: (json && json.usage && json.usage.total_tokens) || 0 };
  } catch (err) {
    const aborted = err && (err.name === 'AbortError' || controller.signal.aborted);
    return { httpStatus: 0, ms: Date.now() - t0, error: aborted ? 'TIMEOUT' : 'NETWORK' };
  } finally {
    clearTimeout(timer);
  }
}

// 「시황-기사」(SunSirs 기사 번호·날짜·제목). 시트가 없거나 못 읽으면 빈 표 — 번호만 있는 기사만 근거에서 빠지고 리포트는 그대로
async function readNewsBook_(client) {
  try { const v = await batchGetValues(client, SPREADSHEET_ID, [encodeURIComponent('시황-기사!A2:C')], { unformatted: true }); return reportPost.newsBook((v[0] && v[0].values) || []); }
  catch (err) { console.error('[report] 시황-기사 읽기 실패(기사 확인 없이 계속): ' + String((err && err.message) || err).slice(0, 200)); return {}; }
}

// 게시물 1건의 제목·요약·근거 — 예외 처리는 lib/reportPost.js makeText(시험 가능하게 AI 호출을 넘겨줌)
function makeReportText_(t, stats, deadlineMs, allow, news) {
  return reportPost.makeText(t, stats, { deadlineMs: deadlineMs, reserveMs: REPORT_WRITE_RESERVE_MS, callTimeoutMs: REPORT_CALL_TIMEOUT_MS, callAi: callReportAi_, allow: allow, news: news });
}

async function sendReportForbiddenMail_(today, detail) {
  const ref = firestore.collection(REPORT_ALERTS).doc(today + '_forbidden');
  try { await ref.create({ date: today, detail: String(detail).slice(0, 200), atMs: Date.now() }); }
  catch (e) { return false; } // 오늘 이미 보냄(문서가 있음)
  const text = '오늘 시황 리포트를 만들 때 Bedrock 웹 검색이 권한 오류(' + detail + ')로 거절됐습니다.\n' +
    '리포트는 AI 요약 없이 숫자만으로 만들었고, 내일부터 AI로 다시 채웁니다(최대 2번).\n' +
    'Bedrock API 키(Secret ai-openai-api-key)의 권한·만료를 확인해 주세요. 이 메일은 하루 1번만 갑니다.';
  const r = await mailer.sendMessages([{ to: ADMIN_EMAIL, subject: '[MRO 워크허브] 시황 리포트 웹 검색 권한 오류', text: text, html: '<pre style="font-family:inherit;white-space:pre-wrap">' + text + '</pre>' }]);
  return !!(r && r.ok);
}

// 10일 규칙(12/31): 오래된 시세로 빠진 원자재를 관리자에게 하루 1통. 문서를 먼저 만들어 두 번 안 가게(위 권한 오류 메일과 같은 방식)
async function sendReportStaleMail_(today, stale) {
  const ref = firestore.collection(REPORT_ALERTS).doc(today + '_stale');
  try { await ref.create({ date: today, stale: stale, atMs: Date.now() }); }
  catch (e) {
    if (e && e.code === 6) return false; // 6 = ALREADY_EXISTS: 오늘 이미 보냄
    console.error('[report] 오래된 시세 메일 기록 실패(메일은 보냄): ' + e);
  }
  const text = '최신 시세가 ' + reportPost.STALE_DAYS + '일보다 오래돼 오늘(' + today + ') 시황 리포트에 쓰지 않은 시세입니다.\n\n' +
    stale.map(function (s) { return '- ' + s.postName + ': 시세 「' + s.name + '」 마지막 날짜 ' + s.last + (s.skipped ? ' → 게시물을 만들지 않음' : ' → 이 시세만 빼고 게시물은 만듦'); }).join('\n') +
    '\n\n「시황-출처」 시트에서 그 이름의 항목번호와 사용(Y)을 확인해 주세요. 새 시세가 들어오면 다음 주 그 요일부터 다시 만듭니다. 이 메일은 하루 1번만 갑니다.';
  const r = await mailer.sendMessages([{ to: ADMIN_EMAIL, subject: '[MRO 워크허브] 시황 리포트에 쓰지 않은 오래된 시세 ' + stale.length + '건', text: text, html: '<pre style="font-family:inherit;white-space:pre-wrap">' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</pre>' }]);
  return !!(r && r.ok);
}

exports.reportBatchTest = async (req, res) => {
  const t0 = Date.now();
  const body = req.body || {};
  const dryRun = body.dryRun === true;
  const deadlineMs = t0 + REPORT_BUDGET_MS;
  const sum = { dryRun: dryRun, startedAt: kstStamp_(t0) };
  try {
    const readClient = await getSheetsClient();
    const vr = await batchGetValues(readClient, SPREADSHEET_ID, REPORT_READ_RANGES, { unformatted: true });
    const settings = parseSettings((vr[0] && vr[0].values) || []);
    const due = reportPost.dueState(t0, settings);
    const allow = reportPost.allowList(settings); // K열 근거 사이트 목록(「설정」 리포트근거사이트, 없으면 기본)
    Object.assign(sum, { date: due.date, reportHour: due.reportHour, series: due.series, allowFrom: allow.from, allowCount: allow.list.length });
    if (dryRun && typeof body.series === 'string' && body.series) sum.series = due.series = body.series;
    if (!dryRun && due.state === 'NOT_YET') {
      sum.totalMs = Date.now() - t0; console.log('[report] ' + JSON.stringify(Object.assign({ skipped: true, reason: 'NOT_YET' }, sum)));
      res.status(200).json(Object.assign({ ok: true, skipped: true, reason: 'NOT_YET' }, sum)); return;
    }
    const runRef = firestore.collection(REPORT_RUNS).doc(due.date);
    if (!dryRun) {
      const rs = await runRef.get();
      if (rs.exists && rs.data().done) {
        sum.totalMs = Date.now() - t0;
        res.status(200).json(Object.assign({ ok: true, skipped: true, reason: 'DONE_TODAY' }, sum)); return;
      }
    }
    const rawRows = (vr[1] && vr[1].values) || [], itemRows = (vr[2] && vr[2].values) || [];
    const priceRows = (vr[3] && vr[3].values) || [], postRows = (vr[4] && vr[4].values) || [];
    const pick = due.series ? reportPost.pickTargets(rawRows, itemRows, priceRows, due.series, due.date) : { targets: [], skipped: [], stale: [], pidx: reportPost.priceIndex(priceRows) };
    const done = reportPost.reportedThisWeek(postRows, due.date);
    const fresh = pick.targets.filter(function (t) { return !done[t.postName]; });
    const refills = reportPost.pickRefills(postRows, due.date);
    Object.assign(sum, { targets: pick.targets.length, already: pick.targets.length - fresh.length, skippedNoPrice: pick.skipped.filter(function (s) { return s.why !== 'STALE'; }).length, stale: pick.stale, refills: refills.length });
    const news = fresh.length || refills.length ? await readNewsBook_(readClient) : {};
    sum.newsBook = Object.keys(news).length; // 확인에 쓸 수 있는 기사 수(0이면 새벽 수집을 확인)

    if (dryRun) {
      const out = { targets: fresh.map(function (t) { return { postName: t.postName, kind: t.kind, from: t.from, priceNames: t.priceNames, items: t.items }; }),
        skipped: pick.skipped, refills: refills.map(function (r) { return { rowNumber: r.rowNumber, postName: r.postName, tries: r.tries }; }) };
      const n = Math.min(Number(body.aiSample) || 0, 1);
      if (n && fresh.length) {
        const t = fresh[0], stats = reportPost.priceStats(pick.pidx, t.priceNames);
        const r = await makeReportText_(t, stats, deadlineMs, allow.list, news);
        out.sample = { postName: t.postName, stats: stats, link: reportPost.sunsirsLink(stats), result: r };
      }
      sum.totalMs = Date.now() - t0;
      console.log('[report] ' + JSON.stringify(Object.assign({ dryRun: true, sample: out.sample ? { mode: out.sample.result.mode, status: out.sample.result.status, ms: out.sample.result.ms, tokens: out.sample.result.tokens, searches: out.sample.result.searches, cites: out.sample.result.cites, sources: out.sample.result.sources, sourcesAllowed: out.sample.result.sourcesAllowed, kFrom: out.sample.result.kFrom, kCount: out.sample.result.kCount } : null }, sum)));
      res.status(200).json(Object.assign({ ok: true }, sum, out)); return;
    }

    // 1) AI — 새 게시물 먼저, 그다음 숫자만 다시 채우기. 시간이 모자라면 'deferred'(다음 시간 호출이 이어서 함)
    const jobs = fresh.map(function (t) { return { type: 'new', t: t }; }).concat(refills.map(function (r) {
      const t = { postName: r.postName, code: r.code, priceNames: [] };
      // 다시 채울 때도 같은 시세 이름: 그 이름으로 시세가 있으면 그대로, 아니면 원자재마스터에서 다시 판단
      const rr = rawRows.find(function (x) { return String((x || [])[1] || '').trim() === r.postName; });
      const d = rr ? reportPost.decideTarget(rr, pick.pidx) : null;
      const fr = d && !d.skip ? reportPost.freshNames(d.priceNames, pick.pidx, due.date) : []; // 10일 규칙. 모두 오래됐으면 이미 있는 게시물이라 원래 이름 그대로
      t.priceNames = d && !d.skip && d.postName === r.postName ? (fr.length ? fr : d.priceNames) : (pick.pidx[r.postName] ? [r.postName] : []);
      return { type: 'refill', t: t, r: r };
    }));
    const results = await materialSuggest.runPool(jobs, REPORT_CONCURRENCY, async function (job) {
      if (deadlineMs - Date.now() < REPORT_MIN_START_MS) return { job: job, status: 'deferred' };
      const stats = reportPost.priceStats(pick.pidx, job.t.priceNames);
      if (!stats.length) return { job: job, status: 'no_price' };
      const r = await makeReportText_(job.t, stats, deadlineMs, allow.list, news);
      return { job: job, stats: stats, r: r, status: r.mode };
    });

    // 2) 쓰기 — 시황게시물을 다시 읽어 이번 주 중복을 한 번 더 막고, 새 줄은 한 번에 추가(I=리포트·J=준비 → 쓰는 순간부터 숨김)
    const writeClient = await getRawMaterialWriteClient_();
    const now2 = await batchGetValues(readClient, SPREADSHEET_ID, [encodeURIComponent(SHEET_POST_NAME + '!A2:K')], { unformatted: true });
    const postNow = (now2[0] && now2[0].values) || [];
    const doneNow = reportPost.reportedThisWeek(postNow, due.date);
    const createdSerial = reportPost.msToSerial(Date.now());
    const newRows = [];
    results.forEach(function (x) {
      if (x.job.type !== 'new' || !x.r) return;
      if (doneNow[x.job.t.postName]) { x.status = 'dup'; return; }
      doneNow[x.job.t.postName] = true;
      newRows.push(reportPost.buildRow({ id: crypto.randomUUID(), code: x.job.t.code, postName: x.job.t.postName, title: x.r.title, summary: x.r.summary,
        link: reportPost.sunsirsLink(x.stats), pubDate: reportPost.pubDateOf(x.stats), createdSerial: createdSerial, k: x.r.k }));
    });
    let appendedAt = null;
    if (newRows.length) {
      const ar = await writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values/' + encodeURIComponent(SHEET_POST_NAME + '!A:K') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
        method: 'POST', data: { values: newRows } });
      const m = /![A-Z]+(\d+)/.exec(String((ar && ar.data && ar.data.updates && ar.data.updates.updatedRange) || ''));
      appendedAt = m ? parseInt(m[1], 10) : null;
      if (appendedAt) {
        try { // H(작성일) 칸을 날짜·시각 서식으로(Apps Script appendRow(new Date())와 같게 — 값만 쓰면 숫자로 보임)
          const meta = await writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '?fields=sheets.properties(sheetId,title)' });
          const s = ((meta.data && meta.data.sheets) || []).find(function (x) { return x.properties && x.properties.title === SHEET_POST_NAME; });
          if (s) await writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + ':batchUpdate', method: 'POST',
            data: { requests: [{ repeatCell: { range: { sheetId: s.properties.sheetId, startRowIndex: appendedAt - 1, endRowIndex: appendedAt - 1 + newRows.length, startColumnIndex: 7, endColumnIndex: 8 },
              cell: { userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: 'yyyy-mm-dd hh:mm:ss' } } }, fields: 'userEnteredFormat.numberFormat' } }] } });
        } catch (fe) { console.error('[report] 작성일 서식 실패(값은 저장됨): ' + fe); }
      }
    }
    // 숫자만 다시 채우기: ID로 줄을 다시 찾아 D·E·K만(성공) 또는 K만(실패 → 재시도 횟수 +1)
    const upd = [];
    results.forEach(function (x) {
      if (x.job.type !== 'refill' || !x.r) return;
      const i = postNow.findIndex(function (p) { return String((p || [])[0] || '').trim() === x.job.r.id; });
      if (i < 0 || reportPost.refillCount((postNow[i] || [])[10]) !== x.job.r.tries) { x.status = 'stale'; return; }
      const row = i + 2;
      if (x.r.mode === 'ai') upd.push({ range: SHEET_POST_NAME + '!D' + row + ':E' + row, values: [[x.r.title, x.r.summary]] }, { range: SHEET_POST_NAME + '!K' + row, values: [[x.r.k]] });
      else upd.push({ range: SHEET_POST_NAME + '!K' + row, values: [[reportPost.nextNumbersK(x.job.r.k)]] });
      x.status = x.r.mode === 'ai' ? 'refilled' : 'refill_failed';
    });
    if (upd.length) await writeClient.request({ url: 'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values:batchUpdate', method: 'POST', data: { valueInputOption: 'RAW', data: upd } });

    // 3) 403이면 관리자 메일(하루 1번)
    const forb = results.find(function (x) { return x.r && x.r.status === 'forbidden'; });
    if (forb) { try { sum.alertMail = await sendReportForbiddenMail_(due.date, forb.r.error); } catch (me) { console.error('[report] 권한 오류 메일 실패: ' + me); } }

    if (pick.stale.length) { try { sum.staleMail = await sendReportStaleMail_(due.date, pick.stale); } catch (me) { console.error('[report] 오래된 시세 메일 실패: ' + me); } }

    // 4) 기록 — 모두 처리했으면 오늘 끝 표시(다음 시간 호출은 DONE_TODAY)
    const counts = {};
    results.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
    const deferred = counts.deferred || 0;
    Object.assign(sum, { written: newRows.length, appendedAt: appendedAt, counts: counts, doneToday: deferred === 0, totalMs: Date.now() - t0,
      rows: results.map(function (x) { return { type: x.job.type, postName: x.job.t.postName, status: x.status, aiStatus: x.r ? x.r.status : null, error: x.r ? (x.r.error || null) : null,
        searches: x.r ? (x.r.searches || 0) : null, cites: x.r ? (x.r.cites || 0) : null, sources: x.r ? (x.r.sources || 0) : null, sourcesAllowed: x.r ? (x.r.sourcesAllowed || 0) : null,
        sourcesHome: x.r ? (x.r.sourcesHome || 0) : null, sourcesUsable: x.r ? (x.r.sourcesUsable || 0) : null, offSites: x.r ? (x.r.offSites || []) : [], nameMiss: x.r ? (x.r.nameMiss || []) : [], news: x.r ? (x.r.news || []) : [], hints: x.r ? (x.r.hints || 0) : null, used: x.r ? (x.r.used || []) : [],
        kFrom: x.r ? (x.r.kFrom || null) : null, kCount: x.r ? (x.r.kCount || 0) : null, ms: x.r ? x.r.ms : null, tokens: x.r ? x.r.tokens : null }; }) });
    try { await runRef.set({ done: deferred === 0, lastRun: sum, updatedAtMs: Date.now() }, { merge: true }); }
    catch (he) { console.error('[report] 회차 기록 실패(무시): ' + he); }
    console.log('[report] ' + JSON.stringify(Object.assign({}, sum, { rows: undefined })));
    // ② 2026-12-24: 게시물마다 [이름, 상태, 검색 수, url_citation 수, 검색 주소 수, 그중 목록 통과 수, 근거 출처, K 개수] — 로그에서 바로 봄(전체는 reportRuns/{날짜}.lastRun.rows)
    console.log('[report-rows] ' + JSON.stringify(sum.rows.map(function (r) { return [r.postName, r.status, r.searches, r.cites, r.sources, r.sourcesAllowed, r.kFrom, r.kCount, r.sourcesHome, r.sourcesUsable, r.offSites, r.nameMiss, r.news, r.hints, r.used]; }))); // 12/30: 뒤에 첫 화면 수·쓸 수 있는 수·목록 밖 사이트·이름에서 빠진 주소·표에서 확인한 기사·AI에게 준 제목 수·AI가 이유에 쓴 기사
    res.status(200).json(Object.assign({ ok: true }, sum));
  } catch (err) {
    sum.totalMs = Date.now() - t0;
    console.error('[report] 실패: ' + String((err && err.message) || err).slice(0, 300) + ' ' + JSON.stringify(sum));
    res.status(500).json({ ok: false, error: 'SERVER_ERROR', serverMs: Date.now() - t0 });
  }
};
