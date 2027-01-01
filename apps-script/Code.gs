// [DELIVERY] 이 파일은 GitHub 미러(apps-script/Code.gs) 전체 교체용입니다 — 미러 안내 배너 포함, 라이브 Apps Script에는 붙여넣지 마세요. (2026-11-25 일일 백업 보강: 실적관리 파일(올해·작년) 사본 추가, Cloud Run 소스는 GitHub 목록에서 lib 전부, Apps Script 소스(GitHub 미러) 글자 파일 추가 / 2026-11-25 자동 연도 전환에 확정 실적 반영: 새해 실적관리 파일의 실적-확정·실적-확정진행·실적-확정비고도 2행 아래 비움, 실적-고객사연결·실적-담당지정은 그대로 / 2026-11-19 자동 연도 전환에 실적관리(주간 실적) 파일 추가: 실적관리파일_{다음 해}도 같은 예약으로 복사·정리·등록(yrSalesPrep_) / 2026-11-13 인사평가 자동 연도 전환에 성과평가 반영: 새해 파일의 성과-월실적·성과-마감 탭도 역량- 탭처럼 2행 아래 내용만 지움(YR_PERF_CLEAR_TABS_), 성과-평가기준·인사평가설정은 그대로)
/**
 * ===== 미러 파일 안내 (2026-08-18 동기화) =====
 * 이 파일은 Apps Script 편집기(스크립트 ID: 1abBaoRibDm8UCe4C_inwRatU7clqoL5_JpV71Rq2D-2cmeprNyn9gvYe)의
 * Code.gs 를 그대로 복사한 미러 사본입니다. 실제로 코드를 수정/배포하는 곳은 여전히 Apps Script 편집기이며,
 * 이 GitHub 파일은 "지금 운영 중인 코드가 무엇인지" 기록/추적하기 위한 용도입니다.
 *
 * [알려진 차이점] 이 사본은 브라우저 자동화로 편집기 내용을 복사해 옮기는 과정에서 원본의 들여쓰기(공백)가
 * 모두 제거되었습니다(줄바꿈과 코드 내용 자체는 100% 동일하며, 문법적으로도 유효한 코드입니다 — node --check로
 * 검증됨). 즉 로직/동작에는 차이가 없지만, 보기 편한 들여쓰기는 원본과 다릅니다. 다음에 Code.gs를 수정해
 * 이 파일을 다시 동기화할 때는, 가능하면 Apps Script 편집기에서 직접 다운로드한 원본 형태로 교체해 주세요.
 */

/**
* MRO 워크허브 - 인증/권한 백엔드
* v23: 이메일+비밀번호 로그인/회원가입으로 전환 (Google OAuth 방식 폐기)
*
* 전제:
* - Script Properties에 SHEET_ID 등록 필요 (파일 > 프로젝트 속성 > 스크립트 속성)
* - 프론트(GitHub Pages)는 로그인 성공 시 받은 sessionToken을 이후 모든 요청에
* body.sessionToken으로 실어 보낸다 (idToken 방식 폐기).
* - 회원가입은 @nkmro.com 이메일만 허용, 인증코드(6자리) 확인 후 즉시 활성화되며
* 기본 역할은 '일반'(뷰어)으로 등록된다. 역할 승격은 재홍님이 시트에서 직접 변경.
*/

const SHEET_ID = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
const SHEET_USER = '사용자팀마스터';
const SHEET_SETTING = '설정';
const SHEET_THREAD_SEEN = '댓글확인이력';
const SHEET_COMMENT = '댓글';
const SHEET_POST = '시황게시물';
const SHEET_ITEM = '품목마스터';
const SIGNUP_DOMAIN = 'nkmro.com';
const ADMIN_EMAIL = 'jhjoo@nkmro.com'; // 설정 페이지 전용 — 역할 시스템과 무관

function buildBrandedEmailHtml_(greetLine, descLine, code, footerLine) {
return '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Malgun Gothic,Arial,sans-serif;max-width:560px;margin:0 auto;">' +
'<div style="background:#1a6b52;color:#fff;padding:18px 24px;border-radius:8px 8px 0 0;font-size:15px;font-weight:700;">MRO 워크허브</div>' +
'<div style="border:1px solid #e2e0da;border-top:none;border-radius:0 0 8px 8px;padding:28px 24px;">' +
'<div style="font-size:14px;color:#1f2320;margin-bottom:8px;line-height:1.6;">' + greetLine + '</div>' +
'<div style="font-size:13px;color:#6b6f6a;line-height:1.6;margin-bottom:22px;">' + descLine + '</div>' +
'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:20px;"><tr><td style="background:#f6f5f2;border:1px dashed #c8c4b8;border-radius:10px;padding:20px;text-align:center;">' +
'<div style="font-size:11px;color:#9a9891;margin-bottom:8px;">인증코드</div>' +
'<div style="font-size:32px;font-weight:800;letter-spacing:6px;color:#1a6b52;">' + code + '</div>' +
'</td></tr></table>' + '<div style="text-align:center;font-size:12px;color:#b3413a;margin-bottom:4px;">이 코드는 10분간만 유효합니다.</div>' +
'<hr style="border:none;border-top:1px solid #e2e0da;margin:22px 0 14px;">' +
'<div style="font-size:11px;color:#9a9891;line-height:1.6;">' + footerLine + '</div>' +
'</div></div>';
}

/**
* ===== 요청 단위 캐시 (v23 성능 최적화) =====
* 한 번의 doPost 실행(=한 번의 HTTP 요청) 안에서 같은 시트를 여러 번 열고
* getDataRange().getValues()를 반복 호출하던 문제를 해결하기 위한 캐시 레이어.
* - _ssCache_: Spreadsheet 객체 자체를 요청당 1회만 오픈.
* - _sheetDataCache_: 시트 이름별 getValues() 결과를 요청당 1회만 읽어 재사용.
* 주의: GAS 웹앱 인스턴스가 여러 요청에 걸쳐 재사용될 수 있으므로,
* 반드시 doPost() 최초 진입 시 resetRequestCache_()를 호출해야 한다.
*/
let _ssCache_ = null;
let _sheetDataCache_ = {};
let _materialItemsCache_ = {};

function resetRequestCache_() {
_ssCache_ = null;
_sheetDataCache_ = {};
_materialItemsCache_ = {};
}

function getSS_() {
if (!_ssCache_) {
_ssCache_ = SpreadsheetApp.openById(SHEET_ID);
}
return _ssCache_;
}

function getSheetObj_(sheetName) {
return getSS_().getSheetByName(sheetName);
}

function getSheetValues_(sheetName) {
if (_sheetDataCache_[sheetName]) return _sheetDataCache_[sheetName];

// 5-1/5-2 성능: 요청 간(여러 doPost 호출에 걸쳐) 유지되는 CacheService 레이어.
// _sheetDataCache_(요청 1회용)와 별개로, 5분간 여러 요청이 이 결과를 재사용한다.
// 주의: JSON 직렬화를 거치므로 Date 셀 값은 문자열로 바뀐다. 이 프로젝트의 다른 코드는
// 전부 new Date(x)로 감싸 비교하므로 안전하나(문자열/Date 객체 둘 다 처리 가능),
// 원본 Date 인스턴스 자체가 필요한 곳(예: purgeSheetOlderThan_)은 이 캐시를 타지 않고
// 시트를 직접 읽으므로 영향받지 않는다.
const cache = CacheService.getScriptCache();
const cacheKey = 'sheetv_' + sheetName;
try {
const cached = cache.get(cacheKey);
if (cached) {
const values = JSON.parse(cached);
_sheetDataCache_[sheetName] = values;
return values;
}
} catch (e) {
// 캐시 파싱 실패 시 그냥 시트에서 새로 읽는다(요청 자체는 정상 진행).
}

const values = getSheetObj_(sheetName).getDataRange().getValues();
_sheetDataCache_[sheetName] = values;
try {
cache.put(cacheKey, JSON.stringify(values), 300); // 5분
} catch (e) {
// 100KB 초과 등으로 캐싱 실패해도 요청 자체는 정상 진행(캐시는 최적화일 뿐).
}
return values;
}

function invalidateSheetCache_(sheetName) {
delete _sheetDataCache_[sheetName];
try {
CacheService.getScriptCache().remove('sheetv_' + sheetName);
} catch (e) {}
}

/**
* 웹앱 진입점. 프론트가 id_token을 담아 POST 요청.
* 요청 body 예: { "idToken": "eyJhbGciOi..." }
*/
function doPost(e) {
const __t0 = Date.now();
try {
resetRequestCache_();
const body = JSON.parse(e.postData.contents);
const action = body.action || 'login';

if (action === 'ping') {
// 예열 핑 실측용: 시트/캐시 접근 전혀 없이 콜드스타트 비용만 순수하게 측정하기 위한 액션.
return ContentService.createTextOutput(JSON.stringify({ ok: true, t: Date.now() })).setMimeType(ContentService.MimeType.JSON);
}
if (action === 'getTeams') {
return handleGetTeams_();
}
if (action === 'login') {
let __loginResult;
try {
__loginResult = withIdempotency_(body.idempotencyKey, function () { return handleLogin_(body); });
} catch (loginErr) {
return jsonResponse_({ ok: false, error: 'SERVER_ERROR', detail: String(loginErr) });
}
return __loginResult;
}

if (action === 'requestSignup') {
return handleRequestSignup_(body);
}
if (action === 'verifySignup') {
return handleVerifySignup_(body);
}
if (action === 'requestPasswordReset') {
return handleRequestPasswordReset_(body);
}
if (action === 'confirmPasswordReset') {
return handleConfirmPasswordReset_(body);
}

const user = authenticateRequest_(body);
if (!user) {
return jsonResponse_({ ok: false, error: 'UNAUTHORIZED' });
}

let __result;
switch (action) {
case 'getFeed': __result = handleGetFeed_(user, body); break;
case 'pollSignal': __result = handlePollSignal_(user, body); break;
case 'getComments': __result = handleGetComments_(user, body); break;
case 'postComment': __result = withIdempotency_(body.idempotencyKey, function () { return handlePostComment_(user, body); }); break;
case 'updateComment': __result = withIdempotency_(body.idempotencyKey, function () { return handleUpdateComment_(user, body); }); break;
case 'deleteComment': __result = withIdempotency_(body.idempotencyKey, function () { return handleDeleteComment_(user, body); }); break;
case 'getNotifications': __result = handleGetNotifications_(user, body); break;
case 'clientDebugLog': __result = handleClientDebugLog_(user, body); break;
case 'getPostById': __result = handleGetPostById_(user, body); break;
case 'generateReportPrompt': __result = handleGenerateReportPrompt_(user, body); break;
case 'markChecked': __result = withIdempotency_(body.idempotencyKey, function () { return handleMarkChecked_(user, body); }); break;
case 'upsertItem': __result = withIdempotency_(body.idempotencyKey, function () { return handleUpsertItem_(user, body); }); break;
case 'suggestMaterials': __result = handleSuggestMaterials_(user, body); break;
case 'getSettings': __result = handleGetSettings_(user, body); break;
case 'updateSettings': __result = withIdempotency_(body.idempotencyKey, function () { return handleUpdateSettings_(user, body); }); break;
case 'getUsers': __result = handleGetUsers_(user, body); break;
case 'updateUser': __result = withIdempotency_(body.idempotencyKey, function () { return handleUpdateUser_(user, body); }); break;
case 'getThreadSeen': __result = handleGetThreadSeen_(user, body); break;
case 'markThreadSeen': __result = withIdempotency_(body.idempotencyKey, function () { return handleMarkThreadSeen_(user, body); }); break;
case 'getItems': __result = handleGetItems_(user, body); break;
case 'getCustomers': __result = handleGetCustomers_(user, body); break;
case 'upsertCustomer': __result = withIdempotency_(body.idempotencyKey, function () { return handleUpsertCustomer_(user, body); }); break;
case 'changePassword': __result = withIdempotency_(body.idempotencyKey, function () { return handleChangePassword_(user, body); }); break;
case 'getAttentionPosts': __result = handleGetAttentionPosts_(user, body); break;
case 'getTeamManagers': __result = handleGetTeamManagers_(user, body); break;
default: __result = jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION' });
}
Logger.log('TIMING ' + action + ': ' + (Date.now() - __t0) + 'ms');
return __result;
} catch (err) {
return jsonResponse_({ ok: false, error: 'SERVER_ERROR', detail: String(err) });
}
}

/**
* action: 'login' — 이메일 + 비밀번호 로그인 (v23, Google OAuth 폐기).
* 성공 시 sessionToken을 발급하며, 이후 모든 요청은 이 토큰을 실어 보낸다.
*/
function handleLogin_(body) {
const email = String(body.email || '').trim().toLowerCase();
const password = String(body.password || '');

if (!email || !password) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

const user = findUser_(email);

if (!user) {
return jsonResponse_({ ok: false, error: 'USER_NOT_FOUND' });
}
if (user.status !== '활성') {
return jsonResponse_({ ok: false, error: 'USER_INACTIVE' });
}
if (user.failCount >= 5) {
return jsonResponse_({ ok: false, error: 'ACCOUNT_LOCKED' });
}
const __computedHash = hashPassword_(password, email);
if (!user.passwordHash || user.passwordHash !== __computedHash) {
incrementLoginFailCount_(email, user.failCount);
return jsonResponse_({ ok: false, error: 'WRONG_PASSWORD' });
}

resetLoginFailCount_(email);

const sessionToken = Utilities.getUuid();
CacheService.getScriptCache().put('session_' + sessionToken, email, 21600); // 6시간(CacheService 최대 TTL)
syncSessionToCloudRun_(sessionToken, email);
// 캐시에 짧게 저장해서 이후 요청(코멘트 조회 등)마다
// 매번 시트를 다시 읽지 않도록 함 (CacheService, 5분)
cacheUser_(email, user);

const expireDays = Number(getSetting_('비밀번호만료일수')) || 90;
const changedAt = user.passwordChangedAt ? new Date(user.passwordChangedAt) : null;
const daysSincePwChange = changedAt ? (Date.now() - changedAt.getTime()) / 86400000 : Infinity;
const passwordExpired = daysSincePwChange > expireDays;

return jsonResponse_({
ok: true,
sessionToken: sessionToken,
email: email,
name: user.name,
role: user.role,
team: user.team,
passwordExpired: passwordExpired
});
}
// 로그인 성공 시 Firestore에 세션을 미러링 (Cloud Run 마이그레이션용, v24). 실패해도 로그인 흐름에는 영향 없음(best-effort).
function syncSessionToCloudRun_(sessionToken, email) {
try {
UrlFetchApp.fetch('https://asia-northeast3-mro-market-intelligence.cloudfunctions.net/sessionSyncTest', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ sessionToken: sessionToken, email: email }), muteHttpExceptions: true });
} catch (e) {
console.error('syncSessionToCloudRun_ 실패(무시): ' + e);
}
}

// 로그인 Cloud Run 재전환 준비(2026-08-28): 세션 저장소 비대칭 해소용 조회 헬퍼.
// 지금까지는 syncSessionToCloudRun_()로 "Apps Script -> Firestore" 방향의 복사만 있고
// 반대 방향(Firestore에만 있는 세션을 Apps Script CacheService가 알아보는 경로)이 없었다.
// login이 Cloud Run(loginTest)으로 전환되면 세션이 Firestore에만 기록되므로, 그 세션으로
// 들어온 요청이 이 함수를 못 만나면 (아직 이 서버로는 옮기지 않은 다른 액션이거나, 다른
// Cloud Run 액션이 실패해 Apps Script로 폴백한 경우) authenticateRequest_가 "모르는 세션"으로
// 판단해 정상 로그인한 사용자를 강제 로그아웃시키는 문제가 생긴다. 이미 배포되어 있는
// whoamiTest(Cloud Run, sessionToken -> Firestore 세션 조회 + 사용자 정보 반환)를 그대로
// 재사용해서 이 문제를 해소한다(새 Cloud Run 함수를 추가하지 않음). 실패(네트워크 오류,
// 세션 없음/만료 등 무엇이든)하면 조용히 null을 반환해 기존과 동일하게 인증 실패로 처리된다
// — 필수 경로가 아니라 best-effort 보완 조회다.
function lookupSessionEmailFromCloudRun_(sessionToken) {
try {
const resp = UrlFetchApp.fetch('https://asia-northeast3-mro-market-intelligence.cloudfunctions.net/whoamiTest', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ sessionToken: sessionToken }), muteHttpExceptions: true });
const json = JSON.parse(resp.getContentText());
if (json && json.ok && json.email) return json.email;
return null;
} catch (e) {
return null;
}
}

/**
* login 이외의 action에서 공통으로 쓰는 인증 헬퍼 (v23, sessionToken 기반).
* 세션 캐시에 있으면 캐시를 우선 사용해 시트 재조회를 줄이고,
* 사용 중인 세션은 요청마다 TTL을 6시간으로 슬라이딩 연장한다.
* (2026-08-28) 캐시에 없으면 Cloud Run(whoamiTest)에도 한 번 물어본다 — login이 Cloud Run에서
* 발급한 세션은 이 캐시에 원래 기록된 적이 없기 때문. lookupSessionEmailFromCloudRun_() 참고.
*/
function authenticateRequest_(body) {
const sessionToken = body.sessionToken;
if (!sessionToken) return null;

const cache = CacheService.getScriptCache();
const cacheKey = 'session_' + sessionToken;
let email = cache.get(cacheKey);
if (!email) {
email = lookupSessionEmailFromCloudRun_(sessionToken);
if (!email) return null;
}

cache.put(cacheKey, email, 21600); // 슬라이딩 세션 연장 (Cloud Run 쪽에서 방금 확인된 세션이면 여기서 처음 기록됨)

let user = getCachedUser_(email);
if (!user) {
user = findUser_(email);
if (user) cacheUser_(email, user);
}
if (!user || user.status !== '활성') return null;
return user;
}

/**
* 비밀번호 해시 (SHA-256 + 이메일 salt). 평문은 절대 저장하지 않는다.
*/
function hashPassword_(password, email) {
const raw = password + ':' + String(email).trim().toLowerCase();
const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
return bytes.map(function (b) { return (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'); }).join('');
}

function updateSheetCacheCell_(sheetName, rowIndex, colIndex, value) {
// 로그인 실패/성공 시 시트에 쓴 값 하나를 캐시에도 즉시 반영한다 (시트 재조회 없이).
// 동시에 같은 시트를 갱신하는 다른 요청과 겹치지 않도록 짧은 락으로 보호한다.
const lock = LockService.getScriptLock();
const gotLock = lock.tryLock(3000);
if (!gotLock) {
invalidateSheetCache_(sheetName); // 락을 못 잡으면 그냥 무효화(다음 요청이 새로 읽음)
return;
}
try {
const cache = CacheService.getScriptCache();
const cacheKey = 'sheetv_' + sheetName;
let data = null;
try {
const cached = cache.get(cacheKey);
data = cached ? JSON.parse(cached) : null;
} catch (e) {
data = null;
}
if (!data) {
delete _sheetDataCache_[sheetName]; // 캐시가 이미 비어있으면 다음 요청이 자연스럽게 새로 읽게 둔다
return;
}
if (data[rowIndex]) data[rowIndex][colIndex] = value;
_sheetDataCache_[sheetName] = data;
cache.put(cacheKey, JSON.stringify(data), 300);
} catch (e) {
invalidateSheetCache_(sheetName);
} finally {
lock.releaseLock();
}
}

function incrementLoginFailCount_(email, currentFailCount) {
const sheet = getSheetObj_(SHEET_USER);
const data = getSheetValues_(SHEET_USER);
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim().toLowerCase() === String(email).trim().toLowerCase()) {
sheet.getRange(i + 1, 8).setValue((currentFailCount || 0) + 1); // H열: 로그인실패횟수
updateSheetCacheCell_(SHEET_USER, i, 7, (currentFailCount || 0) + 1);
break;
}
}
}

function resetLoginFailCount_(email) {
const sheet = getSheetObj_(SHEET_USER);
const data = getSheetValues_(SHEET_USER);
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim().toLowerCase() === String(email).trim().toLowerCase()) {
sheet.getRange(i + 1, 8).setValue(0);
updateSheetCacheCell_(SHEET_USER, i, 7, 0);
break;
}
}
}

/**
* action: 'requestSignup' — 회원가입 1단계. @nkmro.com 이메일만 허용.
* 인증코드(6자리)를 이메일로 발송하고, 비밀번호는 해시만 캐시에 임시 보관한다.
*/
function handleGetTeams_() {
const sheet = getSheetObj_(SHEET_USER);
const rule = sheet.getRange('D2').getDataValidation();
const teams = (rule && rule.getCriteriaValues()[0]) || [];
return jsonResponse_({ ok: true, teams: teams });
}

function checkAndIncrementRequestRate_(prefix, email) {
const cache = CacheService.getScriptCache();
const key = prefix + '_rate_' + Utilities.base64EncodeWebSafe(email);
const current = Number(cache.get(key)) || 0;
if (current >= 5) return false;
cache.put(key, String(current + 1), 3600); // 1시간
return true;
}

function handleRequestSignup_(body) {
const email = String(body.email || '').trim().toLowerCase();
const name = String(body.name || '').trim();
const team = String(body.team || '').trim();
const password = String(body.password || '');

if (!email || !name || !team || !password) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
if (!email.endsWith('@' + SIGNUP_DOMAIN)) {
return jsonResponse_({ ok: false, error: 'INVALID_DOMAIN' });
}
if (password.length < 6) {
return jsonResponse_({ ok: false, error: 'PASSWORD_TOO_SHORT' });
}
if (findUser_(email)) {
return jsonResponse_({ ok: false, error: 'ALREADY_REGISTERED' });
}
if (!checkAndIncrementRequestRate_('signup', email)) {
return jsonResponse_({ ok: false, error: 'TOO_MANY_REQUESTS' });
}

const code = String(Math.floor(100000 + Math.random() * 900000));
const passwordHash = hashPassword_(password, email);
const cache = CacheService.getScriptCache();
cache.put('signup_' + Utilities.base64EncodeWebSafe(email), JSON.stringify({ code: code, name: name, team: team, passwordHash: passwordHash, attempts: 0 }), 600); // 10분

GmailApp.sendEmail(email, '[MRO 워크허브] 회원가입 인증코드', name + '님, 회원가입 인증코드는 [' + code + '] 입니다. 10분 이내에 입력해주세요.', { from: ADMIN_EMAIL, name: 'MRO 워크허브', htmlBody: buildBrandedEmailHtml_(name + '님, 안녕하세요.', '회원가입을 위해 아래 인증코드를 화면에 입력해주세요.', code, '이 메일은 MRO 워크허브에서 자동으로 발송했어요.') });

return jsonResponse_({ ok: true });
}
function handleVerifySignup_(body) {
const email = String(body.email || '').trim().toLowerCase();
const code = String(body.code || '').trim();

const cache = CacheService.getScriptCache();
const cacheKey = 'signup_' + Utilities.base64EncodeWebSafe(email);
const cached = cache.get(cacheKey);
if (!cached) {
return jsonResponse_({ ok: false, error: 'CODE_EXPIRED_OR_NOT_FOUND' });
}
const data = JSON.parse(cached);
if (data.code !== code) {
data.attempts = (data.attempts || 0) + 1;
if (data.attempts >= 5) {
cache.remove(cacheKey);
return jsonResponse_({ ok: false, error: 'TOO_MANY_ATTEMPTS' });
}
cache.put(cacheKey, JSON.stringify(data), 600);
return jsonResponse_({ ok: false, error: 'CODE_MISMATCH', remainingAttempts: 5 - data.attempts });
}
if (findUser_(email)) {
cache.remove(cacheKey);
return jsonResponse_({ ok: false, error: 'ALREADY_REGISTERED' });
}

const sheet = getSheetObj_(SHEET_USER);
sheet.appendRow([email, data.name, '일반', data.team, '활성', '', data.passwordHash, 0, new Date().toISOString()]);
invalidateSheetCache_(SHEET_USER);
cache.remove(cacheKey);

return jsonResponse_({ ok: true });
}
function handleRequestPasswordReset_(body) {
const email = String(body.email || '').trim().toLowerCase();
if (!email) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
const user = findUser_(email);
if (!user) {
return jsonResponse_({ ok: false, error: 'USER_NOT_FOUND' });
}
if (!checkAndIncrementRequestRate_('pwreset', email)) {
return jsonResponse_({ ok: false, error: 'TOO_MANY_REQUESTS' });
}

const code = String(Math.floor(100000 + Math.random() * 900000));
const cache = CacheService.getScriptCache();
cache.put('pwreset_' + Utilities.base64EncodeWebSafe(email), JSON.stringify({ code: code, attempts: 0 }), 600); // 10분

GmailApp.sendEmail(email, '[MRO 워크허브] 비밀번호 재설정 인증코드', user.name + '님, 비밀번호 재설정 인증코드는 [' + code + '] 입니다. 10분 이내에 입력해주세요.', { from: ADMIN_EMAIL, name: 'MRO 워크허브', htmlBody: buildBrandedEmailHtml_(user.name + '님, 안녕하세요.', '비밀번호 재설정을 요청하셨습니다. 아래 인증코드를 화면에 입력해주세요.', code, '본인이 요청하지 않았다면 이 메일은 무시하셔도 됩니다. 비밀번호는 변경되지 않습니다.') });

return jsonResponse_({ ok: true });
}
function handleConfirmPasswordReset_(body) {
const email = String(body.email || '').trim().toLowerCase();
const code = String(body.code || '').trim();
const newPassword = String(body.newPassword || '');

if (!email || !code || !newPassword) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
if (newPassword.length < 6) {
return jsonResponse_({ ok: false, error: 'PASSWORD_TOO_SHORT' });
}

const cache = CacheService.getScriptCache();
const cacheKey = 'pwreset_' + Utilities.base64EncodeWebSafe(email);
const cached = cache.get(cacheKey);
if (!cached) {
return jsonResponse_({ ok: false, error: 'CODE_MISMATCH_OR_EXPIRED' });
}
const data = JSON.parse(cached);
if (data.code !== code) {
data.attempts = (data.attempts || 0) + 1;
if (data.attempts >= 5) {
cache.remove(cacheKey);
return jsonResponse_({ ok: false, error: 'TOO_MANY_ATTEMPTS' });
}
cache.put(cacheKey, JSON.stringify(data), 600);
return jsonResponse_({ ok: false, error: 'CODE_MISMATCH_OR_EXPIRED', remainingAttempts: 5 - data.attempts });
}

const sheet = getSheetObj_(SHEET_USER);
const rows = getSheetValues_(SHEET_USER);
let found = false;
for (let i = 1; i < rows.length; i++) {
if (String(rows[i][0]).trim().toLowerCase() === email) {
sheet.getRange(i + 1, 7).setValue(hashPassword_(newPassword, email)); // G열: 비밀번호해시
sheet.getRange(i + 1, 8).setValue(0); // H열: 로그인실패횟수 초기화(잠금 해제)
invalidateSheetCache_(SHEET_USER);
found = true;
break;
}
}
cache.remove(cacheKey);

if (!found) {
return jsonResponse_({ ok: false, error: 'USER_NOT_FOUND' });
}
return jsonResponse_({ ok: true });
}
function findUser_(email) {
const data = getSheetValues_(SHEET_USER);

for (let i = 1; i < data.length; i++) {
const row = data[i];
if (String(row[0]).trim().toLowerCase() === String(email).trim().toLowerCase()) {
return {
email: row[0],
name: row[1],
role: row[2],
team: row[3],
status: row[4],
lastCheckedAt: row[5] || null,
passwordHash: row[6] || null,
passwordChangedAt: row[8] || null,
failCount: Number(row[7]) || 0
};
}
}
return null;
}

/**
* 설정 시트에서 키로 값 조회 (예: '팀장_열람범위' → '자기팀' 또는 '전체').
*/
function getSetting_(key) {
const data = getSheetValues_(SHEET_SETTING); // [키, 값, 설명]

for (let i = 1; i < data.length; i++) {
if (data[i][0] === key) return data[i][1];
}
return null;
}

/**
* 코멘트 열람 권한 체크. 코멘트 조회 API(3단계 이후)에서 이 함수를 호출해
* 서버에서 필터링한다. 클라이언트 필터 절대 금지 원칙 반영.
*
* [2026-09-15 수정, 재홍님 지적] 임원은 여러 팀을 관리하며 어느 게시물/품목에도
* 자유롭게 댓글을 달 수 있는데, 그 댓글이 임원 본인의 소속 팀(예: 본사) 기준으로만
* 노출되면, 정작 답글을 달아야 할 다른 팀 담당/팀장에게는 안 보이는 모순이 생긴다.
* 그래서 "댓글 작성자가 임원"인 경우는 조회자의 역할/팀과 무관하게 항상 노출한다.
*
* @param {Object} user - { role, team } (findUser_ 반환값)
* @param {string} commentTeam - 조회하려는 코멘트 작성자가 속한 팀
* @param {string} [authorRole] - 코멘트 작성 당시 작성자의 역할 스냅샷(댓글 시트 F열)
* @return {boolean}
*/
function canViewComment_(user, commentTeam, authorRole) {
if (authorRole === '임원') return true; // 임원 댓글은 팀 스코프 무관 전원 열람 가능
switch (user.role) {
case '임원':
return true; // 전 지역
case '팀장': {
const scope = getSetting_('팀장_열람범위'); // '자기팀' | '전체'
return scope === '전체' || user.team === commentTeam;
}
case '담당':
case '일반':
return user.team === commentTeam; // 자기 팀만
default:
return false;
}
}

/**
* 캐시 저장 (5분). 이메일을 키로 하되 그대로 쓰면 콜론 등 특수문자로
* CacheService 키 제한에 걸릴 수 있어 간단히 해시 처리.
*/
function cacheUser_(email, user) {
const cache = CacheService.getScriptCache();
const key = 'user_' + Utilities.base64EncodeWebSafe(email);
cache.put(key, JSON.stringify(user), 300); // 5분
}

function getCachedUser_(email) {
const cache = CacheService.getScriptCache();
const key = 'user_' + Utilities.base64EncodeWebSafe(email);
const cached = cache.get(key);
return cached ? JSON.parse(cached) : null;
}

function jsonResponse_(obj) {
return ContentService.createTextOutput(JSON.stringify(obj))
.setMimeType(ContentService.MimeType.JSON);
}

function withIdempotency_(idempotencyKey, actionFn) {
if (!idempotencyKey) return actionFn();
const cache = CacheService.getScriptCache();
const cacheKey = 'idem_' + idempotencyKey;
const IN_PROGRESS = '__IN_PROGRESS__';
const TTL_SEC = 21600;

const lock = LockService.getScriptLock();
let gotLock = false;
try {
gotLock = lock.tryLock(5000);
} catch (e) {}

if (!gotLock) {
return actionFn();
}

let reservedByMe = false;
try {
const existing = cache.get(cacheKey);
if (existing && existing !== IN_PROGRESS) {
return ContentService.createTextOutput(existing).setMimeType(ContentService.MimeType.JSON);
}
if (!existing) {
cache.put(cacheKey, IN_PROGRESS, TTL_SEC);
reservedByMe = true;
}
} finally {
lock.releaseLock();
}

if (!reservedByMe) {
for (let i = 0; i < 4; i++) {
Utilities.sleep(500);
const polled = cache.get(cacheKey);
if (polled && polled !== IN_PROGRESS) {
return ContentService.createTextOutput(polled).setMimeType(ContentService.MimeType.JSON);
}
}
return jsonResponse_({ ok: false, error: 'DUPLICATE_IN_PROGRESS_RETRY_LATER' });
}

try {
const resultOutput = actionFn();
const resultText = resultOutput.getContent();
cache.put(cacheKey, resultText, TTL_SEC);
return resultOutput;
} catch (err) {
cache.remove(cacheKey);
throw err;
}
}

/**
* 마스터 시트에 새 데이터가 입력되면 등록일 컬럼을 오늘 날짜로 자동 기록.
* 이미 등록일 값이 있으면(수동 입력 포함) 덮어쓰지 않음 - 수동 입력이 항상 우선.
* 단순 트리거(simple trigger)라 별도 설치 없이 이 스프레드시트 편집 시 자동 실행됨.
*
* REG_DATE_CONFIGS: 시트별 등록일 자동화 설정
* - regDateCol : 등록일이 위치한 컬럼 번호
* - triggerCols: 이 컬럼들 중 하나라도 값이 있으면 등록일 자동 기록 대상으로 판단
*/
const REG_DATE_CONFIGS = {
'품목마스터': { regDateCol: 8, triggerCols: [1, 3] }, // H열 / MP자재코드(A), 품목명(C) — G열(영문명) 삭제로 8열로 조정
'원자재마스터': { regDateCol: 5, triggerCols: [1, 2] } // E열 / 원자재코드(A), 원자재명 한글(B) — C열(영문명) 삭제로 5열로 조정
};

function onEdit(e) {
try {
const sheet = e.range.getSheet();
const config = REG_DATE_CONFIGS[sheet.getName()];
if (!config) return;

const row = e.range.getRow();
if (row === 1) return; // 헤더 행 제외

const regDateCell = sheet.getRange(row, config.regDateCol);
if (regDateCell.getValue() !== '') return; // 이미 값이 있으면(수동 입력 포함) 건드리지 않음

const hasTriggerValue = config.triggerCols.some(function (col) {
return sheet.getRange(row, col).getValue() !== '';
});
if (!hasTriggerValue) return;

regDateCell.setValue(new Date());
regDateCell.setNumberFormat('yyyy-mm-dd');
} catch (err) {
// onEdit 트리거 오류가 시트 편집 자체를 막지 않도록 무시
}
}

// ==================== 원자재 자동 추천 (품목명 → 원자재 매핑) ====================

function onEditInstallable(e) {
try {
const sheet = e.range.getSheet();
const sheetName = sheet.getName();
const row = e.range.getRow();
const col = e.range.getColumn();
if (row === 1) return; // 헤더 제외

// 마스터 데이터 변경 시 품목마스터 일괄 동기화 (고객사마스터.소장, 사용자팀마스터.소속팀)
if (sheetName === '고객사마스터' && col === 3) {
const startRow = Math.max(2, row);
const endRow = e.range.getLastRow();
for (let r = startRow; r <= endRow; r++) {
const customer = sheet.getRange(r, 2).getValue();
if (customer) runWithSyncLock_(function () { syncManagersForCustomer_(customer); });
}
return;
}

if (sheetName === SHEET_USER && col === 4) {
const startRowU = Math.max(2, row);
const endRowU = e.range.getLastRow();
for (let ru = startRowU; ru <= endRowU; ru++) {
const managerName = sheet.getRange(ru, 2).getValue();
if (managerName) runWithSyncLock_(function () { syncTeamsForManager_(managerName); });
}
return;
}

if (sheetName !== '품목마스터') return;
// 2026-10-14 (단계 3, 설계 2-2): F(원자재) 추천 방식.
//  - 스위치 켜짐(스크립트 속성 SUGGEST_PROXY_URL·SUGGEST_PROXY_TOKEN 둘 다 있음): F가 필요한 행을 모아 맨 끝에서
//    dispatchSheetSuggest_가 Cloud Run에 "1번" 보낸다. 같은 행이 ②-a(빈 F)와 ②-b(C 직접 수정)에 둘 다 해당하면
//    하나로 합쳐 AI는 1번만 불린다(부록 D-3 문제 해결). F·I 쓰기는 Cloud Run이 한다.
//  - 스위치 꺼짐: 아래 applyFrozenFill_/applyFrozenEdit_가 단계 2와 같은 자리·같은 순서로 동결본을 부른다(동작 동일).
const sgProxy = sheetSuggestProxyConfig_();
const sgFill = [];   // ②-a: A·B·C 있고 F 빈 행
let sgEdit = null;   // ②-b: C열 편집 1건
const startRow2 = Math.max(2, row);
const endRow2 = e.range.getLastRow();
for (let r2 = startRow2; r2 <= endRow2; r2++) {
try {
const a2 = sheet.getRange(r2, 1).getValue();
const b2 = sheet.getRange(r2, 2).getValue();
const c2 = sheet.getRange(r2, 3).getValue();
if (!a2 || !b2 || !c2) continue;
const dCell2 = sheet.getRange(r2, 4);
if (!dCell2.getValue()) autofillManagerFromCustomer_(sheet, r2);
const fCell2 = sheet.getRange(r2, 6);
if (!fCell2.getValue()) {
if (sgProxy) sgFill.push({ itemId: String(a2).trim(), rowNumber: r2, itemName: String(c2).trim() });
else applyFrozenFill_(sheet, r2, c2);
}
const gCell2 = sheet.getRange(r2, 7);
if (!gCell2.getValue()) gCell2.setValue('활성');
const hCell2 = sheet.getRange(r2, 8);
if (!hCell2.getValue()) {
hCell2.setValue(new Date());
hCell2.setNumberFormat('yyyy-mm-dd');
}
} catch (rowErr2) {
console.error('ensureItemRowComplete row ' + r2 + ' error: ' + rowErr2);
}
}

if (col === 2) {
autofillManagerFromCustomer_(sheet, row); // B열(고객사) 선택 시 D/E 연쇄 자동입력 (신규 행용)
} else if (col === 6) {
// 시트에서 F열(주요원자재)을 사람이 직접 타이핑해 수정한 경우도 태그 변경으로 간주해
// I열(원자재수정일)을 갱신한다. 단일 셀 편집이고 이전 값(e.oldValue)을 알 수 있는 경우만
// 처리 - 여러 셀 붙여넣기 등은 대상에서 제외한다 (2026-09-23).
const isSingleCellEditF = e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;
if (isSingleCellEditF && typeof e.oldValue !== 'undefined') {
const newF = e.range.getValue();
if (normalizeMaterialsForCompare_(e.oldValue) !== normalizeMaterialsForCompare_(newF)) {
sheet.getRange(row, 9).setValue(new Date());
sheet.getRange(row, 9).setNumberFormat('yyyy-mm-dd hh:mm:ss');
}
}
} else if (col === 3) { // C열(품목명)
// v19: 단일 셀(1x1) 편집인지 판별 - 붙여넣기(여러 행/열 동시 편집)와 구분해서 처리
const isSingleCellEdit = e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;
const itemName = sheet.getRange(row, 3).getValue();
// F열(주요원자재 한글)에 이미 값이 있으면 건드리지 않음 - 수동 입력 우선 원칙
// 단, 사람이 단일 셀을 직접 수정(확정)한 경우엔 F값 유무와 무관하게 무조건 재추천한다.
// (품목명을 잘못 입력했다가 고친 경우 F가 옛 값으로 남는 문제 방지 - 붙여넣기 경로는 기존대로 F가 비어있을 때만 채움)
const existingF = itemName ? sheet.getRange(row, 6).getValue() : '';
if (itemName && (existingF === '' || isSingleCellEdit)) {
if (sgProxy) sgEdit = { rowNumber: row, itemName: String(itemName).trim(), isSingleCellEdit: isSingleCellEdit };
else applyFrozenEdit_(sheet, row, itemName, existingF);
}
}

if (sgProxy) dispatchSheetSuggest_(sheet, sgProxy, sgFill, sgEdit);
} catch (err) {
// 실패해도 시트 편집 자체는 막지 않음
console.error('onEditInstallable error: ' + err);
}

}
// ===================== 2026-10-14 단계 3: 시트 편집 F 추천 — Cloud Run 프록시 + 동결본 폴백 =====================
// 스위치: 스크립트 속성 SUGGEST_PROXY_URL(Cloud Run 주소)·SUGGEST_PROXY_TOKEN(Secret material-suggest-proxy-token과 같은 값).
// 둘 중 하나라도 비어 있으면 null → onEditInstallable이 단계 2와 똑같이 동결본을 부른다(되돌리기 = URL 값 지우기).
// ※ 이 아래 함수들은 onEditInstallable(시트 편집 트리거)에서만 불린다. 웹앱 doPost는 부르지 않는다.
const SHEET_PROXY_NO_FALLBACK_AFTER_MS = 30000; // 요청 후 30초 넘어 받은 실패는 동결본으로 넘기지 않음(앱 feed.html과 같은 규칙)
const STAGE3_PROXY_CHECK_URL = 'https://asia-northeast3-mro-market-intelligence.cloudfunctions.net/suggestMaterialsTest';
function sheetSuggestProxyConfig_() {
const props = PropertiesService.getScriptProperties();
const url = String(props.getProperty('SUGGEST_PROXY_URL') || '').trim();
const token = String(props.getProperty('SUGGEST_PROXY_TOKEN') || '').trim();
return (url && token) ? { url: url, token: token } : null;
}
// 단계 2의 ②-a F 채우기 코드 그대로(자리만 함수로 옮김)
function applyFrozenFill_(sheet, r2, c2) {
const aiResult2 = suggestRawMaterials(c2, 'sheet_fill');
if (aiResult2 && aiResult2.korean && aiResult2.korean.length) {
sheet.getRange(r2, 6).setValue(aiResult2.korean.join(', '));
// 2026-10-14 (단계 2, 설계 2-5 I열 규칙 v2): 빈 F를 자동으로 채운 것도 "원자재 변경"이므로 I열을 찍는다.
sheet.getRange(r2, 9).setValue(new Date());
sheet.getRange(r2, 9).setNumberFormat('yyyy-mm-dd hh:mm:ss');
}
}
// 단계 2의 ②-b 품목명 수정 재추천 코드 그대로(자리만 함수로 옮김)
function applyFrozenEdit_(sheet, row, itemName, existingF) {
const result = suggestRawMaterials(itemName, 'sheet_edit');
if (!result) return;
const newMaterials2 = result.korean.join(', ');
const materialsChanged2 = normalizeMaterialsForCompare_(existingF) !== normalizeMaterialsForCompare_(newMaterials2);
sheet.getRange(row, 6).setValue(newMaterials2);
if (materialsChanged2) {
sheet.getRange(row, 9).setValue(new Date());
sheet.getRange(row, 9).setNumberFormat('yyyy-mm-dd hh:mm:ss');
}
}
// 모은 행을 하나로 합쳐 Cloud Run에 1번 보낸다. 실패하면(빠른 실패만) 그 행들을 동결본으로 처리.
function dispatchSheetSuggest_(sheet, proxy, sgFill, sgEdit) {
const rows = [];
const byRow = {};
sgFill.forEach(function (f) {
const r = { itemId: f.itemId, rowNumber: f.rowNumber, itemName: f.itemName, reason: 'fill_empty' };
byRow[f.rowNumber] = r;
rows.push(r);
});
if (sgEdit) {
const reason = sgEdit.isSingleCellEdit ? 'single_edit' : 'fill_empty';
const same = byRow[sgEdit.rowNumber];
if (same) { // ②-a와 ②-b가 같은 행 → 1건으로 합침(사람이 직접 고친 것이면 single_edit)
if (reason === 'single_edit') same.reason = 'single_edit';
same.itemName = sgEdit.itemName;
} else {
rows.push({ itemId: String(sheet.getRange(sgEdit.rowNumber, 1).getValue()).trim(), rowNumber: sgEdit.rowNumber, itemName: sgEdit.itemName, reason: reason });
}
}
if (rows.length === 0) return;
const t0 = new Date().getTime();
const pLog = { rows: rows.map(function (r) { return r.rowNumber + ':' + r.reason; }) };
let results = null, failReason = null;
try {
const resp = UrlFetchApp.fetch(proxy.url, {
method: 'post', contentType: 'application/json', muteHttpExceptions: true,
headers: { 'X-Suggest-Proxy-Token': proxy.token },
payload: JSON.stringify({ mode: 'sheet', rows: rows })
});
const code = resp.getResponseCode();
pLog.http = code;
let json = null;
try { json = JSON.parse(resp.getContentText()); } catch (parseErr) { json = null; }
if (code === 200 && json && json.ok === true && Array.isArray(json.results)) results = json.results;
else failReason = 'http=' + code + (json ? (json.error ? ' ' + json.error : '') : ' non-json');
} catch (fetchErr) {
failReason = 'fetch: ' + String(fetchErr).slice(0, 150); // 연결 실패·대기 초과
}
const waited = new Date().getTime() - t0;
pLog.waitedMs = waited;
let fallbackRows = [];
if (failReason) {
pLog.error = failReason;
if (waited < SHEET_PROXY_NO_FALLBACK_AFTER_MS) fallbackRows = rows;
else pLog.noFallback = 'slow'; // Cloud Run이 이미 일부 썼을 수 있음 → F가 비어 있으면 15분 점검이 채움
} else {
pLog.results = results.map(function (r) { return r.rowNumber + ':' + r.status + (r.why ? '(' + r.why + ')' : ''); });
// 행 단위로는 원자재마스터 잠금 대기 초과(lock_timeout)만, 그리고 빨리 끝났을 때만 동결본으로 넘긴다.
if (waited < SHEET_PROXY_NO_FALLBACK_AFTER_MS) {
fallbackRows = rows.filter(function (row) {
return results.some(function (r) { return r.rowNumber === row.rowNumber && r.status === 'lock_timeout'; });
});
}
}
pLog.fallback = fallbackRows.map(function (r) { return r.rowNumber; });
console.log('[suggest-proxy] ' + JSON.stringify(pLog));
fallbackRows.forEach(function (row) {
try {
if (row.reason === 'single_edit') {
applyFrozenEdit_(sheet, row.rowNumber, row.itemName, sheet.getRange(row.rowNumber, 6).getValue());
} else if (!sheet.getRange(row.rowNumber, 6).getValue()) {
applyFrozenFill_(sheet, row.rowNumber, row.itemName);
}
} catch (fbErr) {
console.error('dispatchSheetSuggest_ 폴백 row ' + row.rowNumber + ' error: ' + fbErr);
}
});
}
// 단계 3 연결 확인용(편집기에서 이 함수를 골라 ▶실행): 비밀값이 Cloud Run과 맞는지만 본다(행 0개 요청 → AI·시트 쓰기 없음).
// 기록에 'stage3CheckProxy: 인증 OK (HTTP 200)'가 나오면 정상. 비밀값 자체는 출력하지 않는다(길이만).
function stage3CheckProxy() {
const props = PropertiesService.getScriptProperties();
const switchUrl = String(props.getProperty('SUGGEST_PROXY_URL') || '').trim();
const token = String(props.getProperty('SUGGEST_PROXY_TOKEN') || '').trim();
if (!token) { console.log('stage3CheckProxy: SUGGEST_PROXY_TOKEN 없음'); return 'no_token'; }
const resp = UrlFetchApp.fetch(switchUrl || STAGE3_PROXY_CHECK_URL, {
method: 'post', contentType: 'application/json', muteHttpExceptions: true,
headers: { 'X-Suggest-Proxy-Token': token },
payload: JSON.stringify({ mode: 'sheet', rows: [] })
});
const code = resp.getResponseCode();
let json = null;
try { json = JSON.parse(resp.getContentText()); } catch (parseErr) { json = null; }
const ok = code === 200 && json && json.ok === true;
console.log('stage3CheckProxy: ' + (ok ? '인증 OK' : '실패') + ' (HTTP ' + code + (json && json.error ? ', ' + json.error : '') + ') · 비밀값 길이 ' + token.length + ' · 스위치 SUGGEST_PROXY_URL ' + (switchUrl ? '켜짐' : '꺼짐'));
return ok ? 'ok' : 'fail';
}
// ===================== 담당소장/팀 자동입력 (고객사 → 소장 → 팀 연쇄) =====================

function autofillManagerFromCustomer_(sheet, row) {
const customer = sheet.getRange(row, 2).getValue();
if (!customer) return;

const existingManager = sheet.getRange(row, 4).getValue();
if (existingManager !== '') return; // 수동 입력 우선 원칙

const ss = SpreadsheetApp.openById(SHEET_ID);
const custSheet = ss.getSheetByName('고객사마스터');
const custData = custSheet.getDataRange().getValues();

let manager = '';
for (let i = 1; i < custData.length; i++) {
if (custData[i][1] === customer) { // B열: 고객사명
manager = custData[i][2]; // C열: 소장
break;
}
}
if (!manager) return;

sheet.getRange(row, 4).setValue(manager); // D열: 담당소장
autofillTeamFromManager_(sheet, row);
}

function autofillTeamFromManager_(sheet, row) {
const manager = sheet.getRange(row, 4).getValue();
if (!manager) return;

const ss = SpreadsheetApp.openById(SHEET_ID);
const teamSheet = ss.getSheetByName(SHEET_USER);
const teamData = teamSheet.getDataRange().getValues();

for (let i = 1; i < teamData.length; i++) {
if (teamData[i][1] === manager) { // B열: 이름
const team = teamData[i][3]; // D열: 소속팀
if (team) sheet.getRange(row, 5).setValue(team); // E열: 팀/지역
return;
}
}
}

// ===================== 마스터 데이터 변경 시 품목마스터 일괄 동기화 =====================

// syncManagersForCustomer_/syncTeamsForManager_ 실행 중 발생하는 품목마스터 D/E열 setValues는
// 자체적으로 onEdit을 재발화할 수 있으나, 해당 범위(col=4)는 onEditInstallable에서 반응하지
// 않는 열이라 자연스럽게 무해하다. 그래도 방어적으로 CacheService 락을 추가해 재진입을 차단한다.
function runWithSyncLock_(fn) {
const cache = CacheService.getScriptCache();
if (cache.get('MASTER_SYNC_LOCK') === '1') return; // 이미 동기화 진행 중
cache.put('MASTER_SYNC_LOCK', '1', 30); // 최대 30초 락
try {
fn();
} finally {
cache.remove('MASTER_SYNC_LOCK');
}
}

function syncManagersForCustomer_(customerName) {
const ss = SpreadsheetApp.openById(SHEET_ID);
const custSheet = ss.getSheetByName('고객사마스터');
const custData = custSheet.getDataRange().getValues();

let manager = '';
for (let i = 1; i < custData.length; i++) {
if (custData[i][1] === customerName) { // B열: 고객사명
manager = custData[i][2]; // C열: 소장
break;
}
}

const itemSheet = ss.getSheetByName('품목마스터');
const lastRow = itemSheet.getLastRow();
if (lastRow < 2) return;

const bValues = itemSheet.getRange(2, 2, lastRow - 1, 1).getValues(); // B열(고객사)만 읽기
const deRange = itemSheet.getRange(2, 4, lastRow - 1, 2); // D~E열
const deValues = deRange.getValues();

let changed = false;
for (let i = 0; i < bValues.length; i++) {
if (bValues[i][0] === customerName && deValues[i][0] !== manager) {
deValues[i][0] = manager; // D열: 담당소장
changed = true;
}
}
if (changed) deRange.setValues(deValues);

if (manager) syncTeamsForManager_(manager); // 소장이 바뀌었으니 팀도 재동기화
}

function syncTeamsForManager_(managerName) {
const ss = SpreadsheetApp.openById(SHEET_ID);
const teamSheet = ss.getSheetByName(SHEET_USER);
const teamData = teamSheet.getDataRange().getValues();

let team = '';
for (let i = 1; i < teamData.length; i++) {
if (teamData[i][1] === managerName) { // B열: 이름
team = teamData[i][3]; // D열: 소속팀
break;
}
}

const itemSheet = ss.getSheetByName('품목마스터');
const lastRow = itemSheet.getLastRow();
if (lastRow < 2) return;

const deRange = itemSheet.getRange(2, 4, lastRow - 1, 2); // D~E열
const deValues = deRange.getValues();

let changed = false;
for (let i = 0; i < deValues.length; i++) {
if (deValues[i][0] === managerName && deValues[i][1] !== team) {
deValues[i][1] = team; // E열: 팀/지역
changed = true;
}
}
if (changed) deRange.setValues(deValues);
}

// ┌─────────────────────────────────────────────────────────────────────────────┐
// │ [동결 — 2026-10-14, AI 원자재 추천 Cloud Run 이전 단계 2]                    │
// │ 이 함수의 추천 규칙(프롬프트)은 수정 금지. 규칙 변경은 Cloud Run             │
// │ cloud-run/mro-functions/lib/materialSuggest.js 에서만 한다(프롬프트 유일본). │
// │ 이 함수는 Cloud Run이 안 될 때 쓰는 비상용(폴백)으로 남겨 두며, 단계 3·4 뒤    │
// │ 관찰 기간(2~4주)이 끝나면 삭제한다(설계서 2-4). 폐기 예정일: 단계 4 완료 후 확정. │
// │ 단계 2에서 바뀐 것: ① 원자재마스터 공용 잠금(Firestore writeLocks/           │
// │ rawMaterialMaster — Cloud Run과 같은 잠금) ② RM 번호는 RM숫자 형식만 계산     │
// │ ③ [suggest] 로그 1줄 ④ 호출 경로(caller) 인자. 프롬프트는 한 글자도 안 바뀜.  │
// └─────────────────────────────────────────────────────────────────────────────┘
// caller: 'app'(앱 폴백) | 'sheet_fill'(②-a 빈 F 채우기) | 'sheet_edit'(②-b 품목명 수정) | 'sweep'(15분 점검 — 2026-10-15 단계 4부터 Cloud Run이 맡아 여기서는 더 안 씀)
function suggestRawMaterials(itemName, caller) {
const sgT0 = new Date().getTime();
const sgLog = { mode: caller || 'unknown', source: 'apps-script', itemName: String(itemName || '').slice(0, 100), provider: String(PropertiesService.getScriptProperties().getProperty('AI_PROVIDER') || 'GEMINI').toUpperCase(), attempts: [] };
const sgDone = function (ret, error) {
sgLog.ok = !!ret; if (error) sgLog.error = error;
sgLog.totalMs = new Date().getTime() - sgT0;
console.log('[suggest] ' + JSON.stringify(sgLog));
return ret;
};
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rmSheet = ss.getSheetByName('원자재마스터');
const data = rmSheet.getDataRange().getValues();
const rows = data.slice(1).filter(r => r[0]); // 헤더 제외, 빈 행 제외

const existingList = rows.map(r => ({
code: r[0], korean: r[1], keyword: r[2]
}));

const listText = existingList
.map(m => `- 코드:${m.code}, 한글명:${m.korean}`)
.join('\n');

// 2026-12-22 시황 리포트 2-라: 「시황-출처」 사용=Y 원자재명(시세를 받을 수 있는 이름) — 새 원자재 이름을 이쪽에 맞추게(8번 규칙).
// 시트가 없거나 못 읽으면 '(없음)'으로 두고 추천은 그대로 진행. Cloud Run materialSuggest.js buildPrompt와 같은 규칙.
let srcText = '(없음)';
try {
  const srcSheet = ss.getSheetByName(MP_SRC_SHEET_);
  const srcNames = srcSheet ? mpBaseCandidates_(srcSheet.getRange(2, 1, Math.max(srcSheet.getLastRow() - 1, 1), 13).getValues()) : [];
  if (srcNames.length) srcText = srcNames.join(', ');
} catch (e) { console.log('[suggest] 시황-출처 이름 목록 읽기 실패(목록 없이 진행): ' + e); }

const prompt = `너는 MRO(산업 소모성 자재) 원자재 분류 전문가야.
아래 품목명을 만드는 데 사용되는 주요 원자재를 판단해줘.

[기존 등록된 원자재 목록]
${listText}

[시세를 받을 수 있는 원자재 이름]
${srcText}

[품목명]
${itemName}

규칙:
1. 먼저 이 품목의 원가에 실질적으로 영향을 주는 원자재를 모두 나열해봐. 하나만 있다고 단정하지 말고 여러 개일 가능성을 항상 먼저 검토해 (예: 부직포 필터 → 펄프, PP). 단, 품목명 자체가 이미 시장에서 유통되는 화학제품/원자재명(예: 가성소다, 요소, 황산, 암모니아)이라면 그 상위 원료(예: 소금, 천연가스)로 쪼개지 말고 품목명 자체를 주요원자재로 사용해 - 시황 뉴스는 원료가 아니라 실제 유통되는 화학제품명 기준으로 보도되기 때문이야. 단, 품목명에 쓰인 표현이 업계 관용명/줄임말/오기이고 뉴스·시황 보도에서는 정식 화학명이 훨씬 더 많이 쓰인다면(예: '유산반토'→실제 뉴스는 '황산알루미늄', '차염소산소다'→실제 뉴스는 '차아염소산소다'), 품목명 표현을 그대로 쓰지 말고 뉴스 검색에 실제로 걸리는 정식 명칭을 사용해.
2. 품목명에 괄호 ( )가 있으면 그 안의 내용을 확인해. 괄호 안이 쉼표 등으로 구분된 실제 원자재/화학성분명(예: 벤젠, 구연산, 가성소다)으로 판단되면 그 성분들을 주요 원자재 후보로 우선 사용해. 이때 품목명 자체가 1번 규칙에서 말하는 "이미 시장에서 유통되는 화학제품명"에 해당하더라도, 괄호 안에 성분이 명시되어 있으면 이 2번 규칙을 1번보다 우선 적용해(예: "P.E.G#6000 (에틸렌옥사이드,프로필렌옥사이드)"는 폴리에틸렌글리콜로 뭉치지 말고 에틸렌옥사이드/프로필렌옥사이드로 판단). 단, 괄호 안 내용이 화학성분명이 아니라 제품 유형/용도/등급 설명(예: 무기물세정제, 산업용, KS등급)이면 그 내용은 무시하고 품목명 전체를 기준으로 1번 규칙대로 판단해.
3. 나열한 원자재 각각에 대해 기존 목록을 확인해. 세부 등급 차이 정도면(예: 폴리에틸렌 vs 저밀도폴리에틸렌) 기존 항목명을 재사용해. 하지만 원료 자체가 달라서 시황(가격 흐름)이 별도로 움직이는 경우(예: 버진 펄프 vs 재활용 고지/폐지)는 억지로 기존 항목에 합치지 말고 새 원자재로 제안해(isNew: true).
4. 위 3번에 해당하지 않고 애매하면 가장 가까운 기존 항목을 재사용해 — 원자재 종류가 무한정 늘어나지 않게 신중하게 판단해.
5. 반드시 아래 JSON 형식으로만 응답해. 다른 설명 붙이지 마.
6. keyword(수집키워드)는 원자재명 그대로 써도 되고, 뉴스 검색에 더 적합한 시장 용어로 바꿔도 좋아
(예: '폴리에틸렌' 대신 'PE 필름'). 화학제품의 경우 업계 관용명/줄임말과 정식 화학명이 다를 수 있는데,
반드시 실제 뉴스·시황 기사 검색에 걸리는 쪽을 keyword로 선택해 - 관용명이 뉴스에 거의 안 나온다면
정식 화학명을 keyword로 써(예: '유산반토'가 아니라 '황산알루미늄', '차염소산소다'가 아니라 '차아염소산소다').
korean(한글명) 필드는 관용명을 유지해도 되지만, keyword만큼은 실제 검색 결과가 나오는 표현이어야 해.
단, '가격'/'인상'/'인하'/'단가' 같은 시황 단어는 절대 붙이지 마 —
그건 검색 시점에 별도로 조합돼.
7. 최종적으로 응답에 포함하는 원자재(materials 배열)는 품목의 원가에서 차지하는 비중이 가장 큰 1개(주원자재)만 선정해. 후보가 여러 개 있더라도 원가 비중 1위 1개만 남기고 나머지는 제외해.
8. 새 원자재(isNew: true)를 제안할 때, 같은 물질이 [시세를 받을 수 있는 원자재 이름]에 있으면 korean에 그 이름을 글자 그대로 써. 그 목록에 같은 물질이 없으면 지금처럼 정해 — 비슷하기만 한 다른 물질의 이름에 억지로 맞추지는 마.

{
"materials": [
{ "isNew": false, "korean": "고무", "keyword": "고무" }
]
}`;

let parsed = null;
let lastRawText = '';
for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
const aiT0 = new Date().getTime();
const text = callAI_(prompt);
const sgAttempt = { aiMs: new Date().getTime() - aiT0, parseOk: false, error: text ? null : 'NO_RESPONSE' };
sgLog.attempts.push(sgAttempt);
if (!text) continue;
lastRawText = text;
try {
const cleaned = text.replace(/```json|```/g, '').trim();
const p = JSON.parse(cleaned);
if (p.materials && p.materials.length > 0) { parsed = p; sgAttempt.parseOk = true; } else { sgAttempt.error = 'PARSE'; }
} catch (err) {
sgAttempt.error = 'PARSE';
console.error('suggestRawMaterials JSON parse error (attempt ' + (attempt + 1) + '): ' + err + ' / raw: ' + text);
}
}
if (!parsed) {
console.error('suggestRawMaterials: no valid result after retries for ' + itemName + ' / lastRaw: ' + lastRawText);
return sgDone(null, 'AI_FAILED');
}
// 2026-12-18 (시황 리포트 2-가): 주원자재 1개만 쓴다. AI가 2개를 줘도 첫 번째만(materialSuggest.js와 같은 규칙). 새 원자재 추가도 이 1개만.
parsed.materials = parsed.materials.slice(0, 1);
const koreanNames = [];

// 2026-10-14 (단계 2, 설계 2-7): 원자재마스터 공용 잠금을 먼저 잡는다(Cloud Run과 같은 Firestore 문서).
// 그다음 기존 스크립트 잠금. 스크립트 잠금은 로그인 등과 같이 쓰는 잠금이라 쥐고 있는 시간을 짧게 하려고
// Firestore 잠금을 먼저 잡는다. Firestore에 접속이 안 되면(권한·장애) 기존처럼 스크립트 잠금만으로 진행한다.
const lockT0 = new Date().getTime();
const fsHolder = Utilities.getUuid();
const fsLock = acquireRawMaterialFsLock_(fsHolder, 10000);
sgLog.fsLock = fsLock;
if (fsLock === 'timeout') {
console.error('suggestRawMaterials: 원자재마스터 공용 잠금(Firestore) 대기 초과 for ' + itemName);
sgLog.lockMs = new Date().getTime() - lockT0;
return sgDone(null, 'LOCK_TIMEOUT');
}

const lock = LockService.getScriptLock();
const gotLock = lock.tryLock(10000);
sgLog.lockMs = new Date().getTime() - lockT0;
if (!gotLock) {
console.error('suggestRawMaterials: could not acquire lock for ' + itemName);
if (fsLock === 'acquired') releaseRawMaterialFsLock_(fsHolder);
return sgDone(null, 'LOCK_TIMEOUT');
}

const sgNewRM = [];
try {
// AI 호출 중 다른 실행이 원자재를 추가했을 수 있으므로, 락 안에서 최신 데이터를 다시 읽는다.
const freshData = rmSheet.getDataRange().getValues();
const freshRows = freshData.slice(1).filter(r => r[0]);
const normalize = s => String(s || '').replace(/\s/g, '').toLowerCase();
const freshNames = new Set(freshRows.map(r => normalize(r[1])));
// 2026-10-14 (단계 2, 설계 2-7): Cloud Run과 같은 번호 규칙 — 'RM숫자' 형식만 읽어 최댓값 + 1.
// (예전 parseInt 방식은 형식이 다른 코드가 섞이면 RMNaN을 만들 수 있었다.)
let nextCodeNum = freshRows.reduce(function (mx, r) {
const m = /^RM(\d+)$/.exec(String(r[0] || '').trim());
return m ? Math.max(mx, parseInt(m[1], 10)) : mx;
}, 0) + 1;

const appendedRows = []; // 이번 실행이 실제로 추가한 행 기록 (사후 자가검증용)

parsed.materials.forEach(m => {
const key = normalize(m.korean);
if (m.isNew && !freshNames.has(key)) {
const newCode = 'RM' + String(nextCodeNum).padStart(3, '0');
rmSheet.appendRow([newCode, m.korean, m.keyword, '활성', new Date()]);
const newRow = rmSheet.getLastRow();
rmSheet.getRange(newRow, 5).setNumberFormat('yyyy-mm-dd'); // 등록일은 기존 onEdit 자동화가 채움
const dRange = rmSheet.getRange(2, 4, newRow - 1, 1); const dRule =
rmSheet.getRange('D2').getDataValidation(); if (dRule) dRange.setDataValidation(dRule);
nextCodeNum++;
freshNames.add(key);
appendedRows.push({ row: newRow, key: key });
sgNewRM.push(newCode);
} else if (m.isNew && freshNames.has(key)) {
console.log('suggestRawMaterials: skipped duplicate append for ' + m.korean + ' (already exists)');
}
koreanNames.push(m.korean);
});
SpreadsheetApp.flush(); // 락 해제 전 쓰기 내용을 확실히 커밋해, 다음 실행이 최신 상태를 읭도록 보장 (코드 번호 경합 방지)

// 2026-08-24: 락 안에서 fresh read를 하고도(동시 실행 경합 또는 Sheets 쓰기 전파 지연으로)
// 같은 원자재명이 중복 추가되는 사례가 있어, append 직후 같은 락 안에서 한 번 더 검증한다.
// 항상 "더 먼저 생긴 행(낮은 행 번호)"을 남기고, 이번 실행이 만든 행만 지운다 — row 번호
// 내림차순으로 처리해서, 삭제가 아직 처리하지 않은 다른 항목의 row 번호를 밀어내리지 않게 한다.
if (appendedRows.length > 0) {
const verifyRows = rmSheet.getDataRange().getValues().slice(1)
.map((r, i) => ({ row: i + 2, key: normalize(r[1]) })).filter(r => r.key);
appendedRows.sort((a, b) => b.row - a.row).forEach(added => {
const matches = verifyRows.filter(r => r.key === added.key).map(r => r.row);
if (matches.length > 1 && matches.includes(added.row)) {
const keepRow = Math.min.apply(null, matches);
if (added.row !== keepRow) {
rmSheet.deleteRow(added.row);
console.error('suggestRawMaterials: 사후 검증에서 중복 발견 — 방금 추가한 행(' + added.row
+ ')을 자동 삭제함 (유지: ' + keepRow + ', 원자재: ' + added.key + ')');
}
}
});
SpreadsheetApp.flush();
}
} finally {
lock.releaseLock();
if (fsLock === 'acquired') releaseRawMaterialFsLock_(fsHolder);
}

sgLog.newRM = sgNewRM;
sgLog.materials = koreanNames;
return sgDone({ korean: koreanNames });
}

// ===== 원자재마스터 공용 잠금 (2026-10-14, AI 원자재 추천 이전 단계 2, 설계서 2-7) =====
// Cloud Run lib/writeLock.js(acquireLock/releaseLock)와 같은 Firestore 문서 writeLocks/rawMaterialMaster와
// 같은 규칙을 Firestore REST로 구현한다: 문서가 없으면 만들어서 잡고, 있으면 30초가 지난 "죽은 잠금"만
// 빼앗는다(동시에 빼앗으려 하면 updateTime 조건으로 한쪽만 성공). 놓을 때는 내가 잡은 것만 지운다.
// 반환: 'acquired'(잡음) | 'timeout'(waitMs 안에 못 잡음) | 'error'(Firestore 접속 실패 — 호출부는 기존
// 스크립트 잠금만으로 진행). 문서 필드: lockedAt(timestamp), holderId(string) — Cloud Run과 동일.
function rawMaterialFsLockUrl_() {
return 'https://firestore.googleapis.com/v1/projects/' + GCP_PROJECT_ID + '/databases/(default)/documents/writeLocks/rawMaterialMaster';
}
function acquireRawMaterialFsLock_(holderId, waitMs) {
const STALE_MS = 30000, POLL_MS = 200;
const docUrl = rawMaterialFsLockUrl_();
const collUrl = docUrl.replace(/\/rawMaterialMaster$/, '');
const deadline = new Date().getTime() + waitMs;
try {
for (;;) {
const token = ScriptApp.getOAuthToken();
const headers = { Authorization: 'Bearer ' + token };
const body = JSON.stringify({ fields: { lockedAt: { timestampValue: new Date().toISOString() }, holderId: { stringValue: holderId } } });
// 1) 문서가 없으면 새로 만들어서 잡는다(이미 있으면 409)
const created = UrlFetchApp.fetch(collUrl + '?documentId=rawMaterialMaster', { method: 'post', contentType: 'application/json', headers: headers, payload: body, muteHttpExceptions: true });
const cCode = created.getResponseCode();
if (cCode === 200) return 'acquired';
if (cCode !== 409) { console.error('acquireRawMaterialFsLock_ 생성 실패 HTTP ' + cCode + ': ' + created.getContentText().slice(0, 200)); return 'error'; }
// 2) 이미 있으면 30초 지난 죽은 잠금인지 보고, 그렇다면 updateTime 조건부로 빼앗는다
const got = UrlFetchApp.fetch(docUrl, { headers: headers, muteHttpExceptions: true });
const gCode = got.getResponseCode();
if (gCode === 200) {
const doc = JSON.parse(got.getContentText());
const lockedAtStr = doc.fields && doc.fields.lockedAt && doc.fields.lockedAt.timestampValue;
const lockedAtMs = lockedAtStr ? new Date(lockedAtStr).getTime() : 0;
if (new Date().getTime() - lockedAtMs >= STALE_MS) {
const patchUrl = docUrl + '?currentDocument.updateTime=' + encodeURIComponent(doc.updateTime) + '&updateMask.fieldPaths=lockedAt&updateMask.fieldPaths=holderId';
const patched = UrlFetchApp.fetch(patchUrl, { method: 'patch', contentType: 'application/json', headers: headers, payload: body, muteHttpExceptions: true });
if (patched.getResponseCode() === 200) return 'acquired';
// 다른 쪽이 먼저 빼앗음(조건 불일치) → 아래에서 다시 시도
}
} else if (gCode !== 404) { // 404 = 그 사이 풀림 → 바로 다시 시도
console.error('acquireRawMaterialFsLock_ 조회 실패 HTTP ' + gCode);
return 'error';
}
if (new Date().getTime() >= deadline) return 'timeout';
Utilities.sleep(POLL_MS);
}
} catch (e) {
console.error('acquireRawMaterialFsLock_ 예외: ' + e);
return 'error';
}
}
// 단계 2 배포 직후 1회 확인용(편집기에서 이 함수를 골라 ▶실행): Apps Script 계정으로 공용 잠금을 실제로
// 잡고 놓을 수 있는지 본다. 실행 기록에 'stage2CheckFsLock: acquired → released'가 나오면 정상.
// 'error'가 나오면 Firestore 쓰기 권한이 없는 것이므로, 추천은 예전처럼 스크립트 잠금만으로 동작한다.
function stage2CheckFsLock() {
const holder = 'stage2-check-' + Utilities.getUuid();
const r = acquireRawMaterialFsLock_(holder, 5000);
if (r === 'acquired') releaseRawMaterialFsLock_(holder);
console.log('stage2CheckFsLock: ' + r + (r === 'acquired' ? ' → released' : ''));
return r;
}
function releaseRawMaterialFsLock_(holderId) {
try {
const docUrl = rawMaterialFsLockUrl_();
const headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
const got = UrlFetchApp.fetch(docUrl, { headers: headers, muteHttpExceptions: true });
if (got.getResponseCode() !== 200) return;
const doc = JSON.parse(got.getContentText());
const holder = doc.fields && doc.fields.holderId && doc.fields.holderId.stringValue;
if (holder !== holderId) return; // 이미 다른 쪽이 빼앗은 잠금은 건드리지 않는다
UrlFetchApp.fetch(docUrl + '?currentDocument.updateTime=' + encodeURIComponent(doc.updateTime), { method: 'delete', headers: headers, muteHttpExceptions: true });
} catch (e) {
console.error('releaseRawMaterialFsLock_ 실패(무시, 30초 뒤 죽은 잠금으로 자동 회수): ' + e);
}
}

function installOnEditTrigger() {
// 최초 1회만 실행 — 설치형 트리거 등록
ScriptApp.newTrigger('onEditInstallable')
.forSpreadsheet(PropertiesService.getScriptProperties().getProperty('SHEET_ID'))
.onEdit()
.create();
}

function testSuggestDebug() {
const result = suggestRawMaterials('산업용 실리콘 패킹');
Logger.log('RESULT: ' + JSON.stringify(result));
}

function testSuggestDebug2() {
const props = PropertiesService.getScriptProperties();
const apiKey = props.getProperty('GEMINI_API_KEY');
Logger.log('apiKey exists: ' + (!!apiKey) + ', length: ' + (apiKey ? apiKey.length : 0));

const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=' + apiKey;
const payload = {
contents: [{ parts: [{ text: '테스트: 1+1은?' }] }],
generationConfig: { responseMimeType: 'application/json' }
};
const res = UrlFetchApp.fetch(url, {
method: 'post',
contentType: 'application/json',
payload: JSON.stringify(payload),
muteHttpExceptions: true
});
Logger.log('HTTP status: ' + res.getResponseCode());
Logger.log('RAW BODY: ' + res.getContentText().substring(0, 1500));
}

/**
* '설정' 시트(키/값 구조)에서 가격키워드, 뉴스수집건수를 읽어옴.
* 값이 없으면 기본값(5개 키워드, display=5)으로 폴백.
*/
function getSettings_() {
const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName('설정');
const data = sheet.getDataRange().getValues();
const map = {};
data.slice(1).forEach(row => { if (row[0]) map[row[0]] = row[1]; });
const priceTerms = String(map['가격키워드'] || '가격,단가,인상,인하,반등')
.split(',').map(s => s.trim()).filter(Boolean);
const display = Number(map['뉴스수집건수']) || 5;
const triggerHour = Number(map['트리거시각']) || 1;
const postRetentionDays = Number(map['시황게시물보관기간']) || 60;
const logRetentionDays = Number(map['수집로그보관기간']) || 30;
const maxArticleAgeDays = Number(map['기사최대경과일']) || 7;
// 2026-08-18: 같은 원자재에 대해 AI가 관련 있다고 판단한 뉴스가 하루에 여러 건이어도,
// collectMarketNews() 1회 실행당 원자재(code)별로 "AI가 판단한 시황 중요도(relevanceScore)" 상위
// 이 건수만 시황게시물로 게시한다(점수가 없으면 발행일 최신순으로 폴백). 값이 없거나 0/음수/숫자가
// 아니면 기본값 1(원자재당 대표 1건)로 동작한다.
const maxPostsPerMaterial = Math.max(1, Number(map['원자재별시황게시물출력건수']) || 1);
// 2026-10-19 (재홍님 승인): AI 관련성 점수(1~5)가 이 값 미만이면 게시하지 않고 탈락뉴스('점수미달')에 기록.
// 설정 행이 없거나 숫자가 아니면 기본 3, 범위 밖이면 1~5로 맞춘다. 판정은 splitByMinPostScore_().
const minPostScore = readMinPostScore_(map['시황게시최소점수']);
// 2026-09-01: [2]번 유사 게시물 비게시 기능의 비교 기간. 기사최대경과일(사전 필터, 원문 기사 단위)과는
// 별개의 설정이다 - 이 값은 AI가 최종 선정한 대표 후보를 "실제 게시된" 시황게시물과 다시 한번
// 비교하는 후처리 단계에서만 쓰인다. 설정 시트에 값이 없거나 0/음수/숫자가 아니면 기본값 3(일)로 동작.
// 2026-09-02: 값이 정상인지 여부를 재홍님이 실행 로그에서 바로 확인할 수 있도록, 기본값으로
// 대체되는 경우에만 경고를 남긴다(정상일 때는 로그 없음 - 매 실행마다 조용히 지나감).
// 참고로 기존 "Number(x) || 기본값" 방식은 음수(예: -2)가 JS에서 truthy라 실제로는 걸러지지
// 않는 허점이 있었는데, 이번에 아래 similarPostCompareDaysValid 조건으로 함께 바로잡았다
// (다른 설정값들의 동일한 허점은 이번 변경 범위 밖이라 그대로 두었다).
const similarPostCompareDaysRaw = map['유사게시물비교기간'];
const similarPostCompareDaysParsed = Number(similarPostCompareDaysRaw);
const similarPostCompareDaysValid = similarPostCompareDaysRaw !== undefined && similarPostCompareDaysRaw !== '' &&
!isNaN(similarPostCompareDaysParsed) && similarPostCompareDaysParsed > 0;
if (!similarPostCompareDaysValid) {
Logger.log('getSettings_: 설정 시트의 "유사게시물비교기간" 값이 올바르지 않아(현재 값: ' +
JSON.stringify(similarPostCompareDaysRaw === undefined ? '(행 없음)' : similarPostCompareDaysRaw) +
') 기본값 3일을 사용합니다. 설정 시트에 1 이상의 숫자를 입력해주세요.');
}
const similarPostCompareDays = similarPostCompareDaysValid ? similarPostCompareDaysParsed : 3;
// 2026-09-02: [1]번 탈락뉴스 보관/조회 기능의 보관 기간. 다른 보관기간 설정(postRetentionDays,
// logRetentionDays)과 동일한 패턴(값이 없거나 0/음수/숫자가 아니면 기본값)으로 통일했다 -
// 유사게시물비교기간에 적용한 경고 로그는 이번 변경 범위 밖이라 넣지 않았다.
const rejectedNewsRetentionDays = Number(map['탈락뉴스보관기간']) || 30;
// 2026-09-22: 시황 뉴스 수집 중단 기간(명절/휴무 등, 재홍님 승인). 콤마로 여러 기간 지정 가능
// (예: "261001~261003, 261225~261226"). 2026-10-19부터 요일("토, 일")·8자리 날짜도 가능. 실제 판정은 isInNewsBlackout_()에서 수행.
const newsBlackoutPeriods = String(map['시황수집중단기간'] || '');
return { priceTerms, display, triggerHour, postRetentionDays, logRetentionDays, maxArticleAgeDays, maxPostsPerMaterial, similarPostCompareDays, rejectedNewsRetentionDays, newsBlackoutPeriods, minPostScore };
}

// 2026-10-19: '시황게시최소점수' 값 읽기(순수 함수). 빈 값·숫자 아님 → 3, 소수 → 버림, 1 미만 → 1, 5 초과 → 5.
function readMinPostScore_(raw) {
if (raw === undefined || raw === null || String(raw).trim() === '') return 3;
const n = Math.floor(Number(raw));
if (!isFinite(n)) return 3;
return Math.min(5, Math.max(1, n));
}

// 2026-10-19: 최저 점수 판정(순수 함수). group = [{c, result}] → { pass, below }.
// 점수가 없는(null) 후보는 통과시킨다(AI가 점수를 빠뜨린 경우 — 예전 동작 유지, 재홍님 권장 승인).
function splitByMinPostScore_(group, minScore) {
const pass = [], below = [];
group.forEach(function (g) {
const sc = g.result.relevanceScore;
if (sc !== null && sc !== undefined && sc < minScore) below.push(g); else pass.push(g);
});
return { pass: pass, below: below };
}

/**
 * '설정' 시트의 '시황수집중단기간' 값을 파싱해 오늘(todayYYMMDD, 'yyMMdd' 문자열)이
 * 뉴스 수집 차단 기간에 포함되는지 판정하는 순수 함수.
 *
 * 형식: 콤마(,)로 여러 항목 나열 가능.
 *   - 단일일: "261001" (2026-10-19부터 8자리 "20261001"도 같은 날로 인정)
 *   - 기간(양끝 포함): "261001~261003" (8자리 섞어 써도 됨)
 *   - 요일(2026-10-19 추가, 재홍님 승인): 한글 "월~일" 한 글자 또는 "토요일" / 영어 "SAT", "Saturday"
 *     (대소문자 무관). 해당 요일이면 매주 차단. 요일 범위("토~일")는 받지 않음 → "토, 일"로 쓸 것.
 *   - 복수·혼합: "261001~261003, 261225, 토, 일"
 *
 * todayDow: 오늘 요일(서울 기준, 0=일 1=월 … 6=토). 넘기지 않으면 요일 항목은 무시한다(예전 호출 호환).
 *
 * 잘못된 형식의 항목(자릿수 불일치, 숫자 아님, 범위 미완성, 시작>종료, 모르는 요일 이름 등)은
 * 조용히 무시하고 나머지 유효한 항목만 적용한다. 유효한 항목이 하나도 없으면 안전 원칙에 따라
 * 차단하지 않는다(false 반환).
 */
var NEWS_BLACKOUT_DOW_ = {
'일': 0, '일요일': 0, 'SUN': 0, 'SUNDAY': 0,
'월': 1, '월요일': 1, 'MON': 1, 'MONDAY': 1,
'화': 2, '화요일': 2, 'TUE': 2, 'TUESDAY': 2,
'수': 3, '수요일': 3, 'WED': 3, 'WEDNESDAY': 3,
'목': 4, '목요일': 4, 'THU': 4, 'THURSDAY': 4,
'금': 5, '금요일': 5, 'FRI': 5, 'FRIDAY': 5,
'토': 6, '토요일': 6, 'SAT': 6, 'SATURDAY': 6
};
// 날짜 한 개를 6자리(yyMMdd)로 맞춘다. 6자리는 그대로, 8자리(yyyyMMdd, 20으로 시작)는 앞 두 자리를 뗀다. 그 밖은 null.
function normalizeBlackoutDate_(s) {
if (/^\d{6}$/.test(s)) return s;
if (/^20\d{6}$/.test(s)) return s.slice(2);
return null;
}
function isInNewsBlackout_(todayYYMMDD, settingValue, todayDow) {
var raw = String(settingValue || '');
var entries = raw.split(',');
for (var i = 0; i < entries.length; i++) {
var entry = entries[i].trim();
if (!entry) continue; // 빈 항목 무시 (예: "261001,,261002"의 중간 빈 값)

// 요일 항목(2026-10-19 추가)
var dowKey = entry.toUpperCase();
if (Object.prototype.hasOwnProperty.call(NEWS_BLACKOUT_DOW_, dowKey)) {
if (typeof todayDow === 'number' && NEWS_BLACKOUT_DOW_[dowKey] === todayDow) return true;
continue;
}

var parts = entry.split('~').map(function (s) { return s.trim(); });

if (parts.length === 1) {
var single = normalizeBlackoutDate_(parts[0]);
if (!single) continue; // 형식 불량 무시 (예: "26100", "abc", "토~" 같은 것)
if (todayYYMMDD === single) return true;
} else if (parts.length === 2) {
var start = normalizeBlackoutDate_(parts[0]), end = normalizeBlackoutDate_(parts[1]);
if (!start || !end) continue; // 미완성 범위·요일 범위("토~일") 등 무시
if (start > end) {
Logger.log('[수집중단] 잘못된 범위(시작 > 종료)라 무시합니다: ' + entry);
continue;
}
if (todayYYMMDD >= start && todayYYMMDD <= end) return true;
}
// parts.length가 3 이상이면(예: "a~b~c") 형식 불량으로 간주해 무시
}
return false;
}
// 네이버 뉴스검색 API가 &quot; 등 HTML 엔티티로 이스케이프한 title/description을 원래 문자로 되돌리는 유틸
function decodeHtmlEntities_(str) { return String(str).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
/**
* 3단계: 뉴스 수집 파이프라인
* 원자재마스터(활성 상태)를 순회하며 각 원자재의 수집키워드에
* 가격/인상/인하/단가 등 시황 단어를 조합해 네이버 뉴스 검색 -> AI 판단 -> 시황게시물에 게시.
* 이미 수집로그에 있는 링크는 중복 게시하지 않음.
* 뉴스 수집(네이버 API) 단계는 fetchAll로 전체 원자재를 한 번에 병렬 요청하되,
* 네이버 공식 제한(초당 10건)을 지키기 위해 10건씩 배치로 나눠 호출하고 배치 사이 1.1초 대기함.
*/
/**
* AI 호출 실패 재시도 대기열 시트를 가져오거나 없으면 생성.
* 컬럼: link, code, korean, title, description, pubDate, firstFailedAt
*/
function getAIRetryQueueSheet_(ss) {
let sheet = ss.getSheetByName('AI실패대기');
if (!sheet) {
sheet = ss.insertSheet('AI실패대기');
sheet.appendRow(['link', 'code', 'korean', 'title', 'description', 'pubDate', 'firstFailedAt']);
}
return sheet;
}

/**
* [1]번 탈락뉴스 보관/조회 (2026-09-02): AI가 relevant:true로 판단했지만 실제로는 게시되지 않은
* "그룹B" 후보(같은 원자재 내 순위 경쟁에서 밀렸거나, [2]번 유사 게시물 스킵으로 걸러진 경우)를
* 별도 시트('탈락뉴스')에 보관해, "AI가 관련 있다고 봤는데 왜 안 올라갔지?"를 시트에서 바로 확인할
* 수 있게 한다. 본문 전체가 아니라 AI 요약(summary)만 저장하고, 원문 링크는 아래 상수로 저장 여부를
* 제어한다(그룹B는 실제 게시되는 기사보다 소량이라 기본값 true로 링크까지 저장해도 안전하다고 판단).
* [3]번 관련게시물ID (2026-09-03): 탈락사유별로 "이 뉴스 대신/유사하게 게시된 게시물"의 시황게시물
* ID(A열)를 함께 남겨, 시일이 지난 뒤에도 두 시트를 수동 대조하지 않고 바로 비교할 수 있게 한다.
*/
const REJECTED_NEWS_STORE_LINK = true;

/**
* '탈락뉴스' 시트를 가져오거나 없으면 생성.
* 컬럼: 수집일 / 원자재코드 / 원자재명 / 제목 / AI요약 / relevanceScore / 링크 / 탈락사유 / 관련게시물ID
*/
function getRejectedNewsSheet_(ss) {
let sheet = ss.getSheetByName('탈락뉴스');
if (!sheet) {
sheet = ss.insertSheet('탈락뉴스');
sheet.appendRow(['수집일', '원자재코드', '원자재명', '제목', 'AI요약', 'relevanceScore', '링크', '탈락사유', '관련게시물ID']);
}
return sheet;
}

/**
* 재시도 대기열에서 link로 해당 행을 제거 (해결됨: 성공/실패확정 등)
*/
function removeFromAIRetryQueue_(sheet, link) {
const data = sheet.getDataRange().getValues();
for (let i = data.length - 1; i >= 1; i--) {
if (data[i][0] === link) {
sheet.deleteRow(i + 1);
}
}
}

/**
* 재시도 대기열에 신규 실패 항목 추가 (이미 있으면 건드리지 않음 - 최초 실패시각 보존)
*/
function addToAIRetryQueue_(sheet, entry) {
const data = sheet.getDataRange().getValues();
const exists = data.slice(1).some(function(r){ return r[0] === entry.link; });
if (!exists) {
sheet.appendRow([entry.link, entry.code, entry.korean, entry.title, entry.description, entry.pubDate, new Date()]);
}
}

function collectMarketNews() {
const scriptStartTime_ = new Date().getTime();
const props = PropertiesService.getScriptProperties();
// 2026-11-13: 재발 방지 점검(runNewsWatchdog_)용 시작 시각 — 시작 15분 이내면 "수집 중"으로 보고 다시 시도하지 않는다
props.setProperty(NEWS_WATCHDOG_START_KEY_, String(scriptStartTime_));

// 2026-09-22: 시황 뉴스 수집 중단 기간 체크 (설정 시트 '시황수집중단기간', 재홍님 승인).
// 명절/휴무 등 특정 기간에는 네이버 API 호출·AI 판단·게시를 전부 건너뛴다.
// 판정 로직은 isInNewsBlackout_()로 분리되어 있어 이 블록은 호출만 한다.
const newsBlackoutSetting_ = getSettings_().newsBlackoutPeriods;
const todayYYMMDD_ = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMdd');
// 2026-10-19: 요일 항목(토, 일, SAT 등) 판정용 오늘 요일(서울 기준, 0=일 … 6=토)
const todayDow_ = new Date(new Date().getTime() + 9 * 60 * 60 * 1000).getUTCDay();
if (isInNewsBlackout_(todayYYMMDD_, newsBlackoutSetting_, todayDow_)) {
Logger.log('[수집중단] 블랙아웃 적용: ' + newsBlackoutSetting_ + ' (오늘 ' + todayYYMMDD_ + ', ' + '일월화수목금토'.charAt(todayDow_) + '요일)');
props.setProperty('CMN_LAST_STAGE', '수집중단(블랙아웃:' + newsBlackoutSetting_ + ')@' + new Date().toISOString());
return;
}

const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rmSheet = ss.getSheetByName('원자재마스터');
const postSheet = ss.getSheetByName('시황게시물');
const logSheet = ss.getSheetByName('수집로그');

// AI 호출 실패 재시도 대기열 로드
const retryQueueSheet = getAIRetryQueueSheet_(ss);
const retryQueueData = retryQueueSheet.getDataRange().getValues();
const retryPendingMap = {}; // link -> {code, korean, title, description, pubDate, firstFailedAt}
const RETRY_DELAY_MS = 3 * 60 * 60 * 1000; // 3시간
retryQueueData.slice(1).forEach(function(r){
retryPendingMap[r[0]] = { link: r[0], code: r[1], korean: r[2], title: r[3], description: r[4], pubDate: r[5], firstFailedAt: new Date(r[6]) };
});

const rmData = rmSheet.getDataRange().getValues();
// 품목마스터에서 실제 참조되는 원자재명 모으기 (활성 품목의 F열만)
const itemDataForRef = ss.getSheetByName('품목마스터').getDataRange().getValues();
const referencedNames = new Set();
itemDataForRef.slice(1).forEach(r => {
if (r[0] && r[6] === '활성') { // A열(자재코드) 있고, G열(상태)=활성
String(r[5] || '').split(',').forEach(n => {
const name = n.trim();
if (name) referencedNames.add(name);
});
}
});

const materials = rmData.slice(1).filter(r => r[0] && r[3] === '활성' && referencedNames.has(String(r[1]).trim()));

const logData = logSheet.getDataRange().getValues();
const existingLinks = new Set(logData.slice(1).map(r => r[1]));

const settings = getSettings_();
const priceTerms = settings.priceTerms;
const clientId = props.getProperty('NAVER_CLIENT_ID');
const clientSecret = props.getProperty('NAVER_CLIENT_SECRET');

// 1단계: 전체 원자재 x 키워드 조합 요청을 만들고, 배치로 병렬 수집(네이버 초당 10건 제한 준수)
const requests = [];
const reqMeta = [];
materials.forEach((m, mi) => {
const keyword = m[2] || m[1];
priceTerms.forEach(term => {
const query = encodeURIComponent(keyword + ' ' + term);
const url = 'https://openapi.naver.com/v1/search/news.json?query=' + query + '&display=' + settings.display + '&sort=date';
requests.push({
url: url,
headers: { 'X-Naver-Client-Id': clientId, 'X-Naver-Client-Secret': clientSecret },
muteHttpExceptions: true
});
reqMeta.push(mi);
});
});

const BATCH_SIZE = 10;
const BATCH_DELAY_MS = 1100;
const itemsByMaterial = materials.map(() => []);
// 2026-08-31: 8/25 수집이 네이버 API 호출 중 대역폭 할당량 초과 예외로 collectMarketNews
// 전체가 중단되어 그날 게시물이 0건이 된 사고 재발 방지. fetchAll 한 번이 실패해도 이
// 배치만 건너뛰고 나머지 배치는 계속 수집하며, 실패가 있었으면 아래 안전마진 재시도
// 로직(원래 AI 처리 시간초과용)을 함께 타도록 해 1시간 뒤 collectMarketNews가 재실행된다.
let collectionBatchFailed = false;

for (let i = 0; i < requests.length; i += BATCH_SIZE) {
const batchRequests = requests.slice(i, i + BATCH_SIZE);
const batchMeta = reqMeta.slice(i, i + BATCH_SIZE);
let responses;
try {
responses = UrlFetchApp.fetchAll(batchRequests);
} catch (e) {
console.error('collectMarketNews 뉴스 수집 fetchAll 예외(이 배치 건너뜀): ' + e);
collectionBatchFailed = true;
if (i + BATCH_SIZE < requests.length) {
Utilities.sleep(BATCH_DELAY_MS);
}
continue;
}
responses.forEach((res, j) => {
if (res.getResponseCode() !== 200) return;
try {
const json = JSON.parse(res.getContentText());
if (json.items) itemsByMaterial[batchMeta[j]] = itemsByMaterial[batchMeta[j]].concat(json.items);
} catch (e) {}
});
if (i + BATCH_SIZE < requests.length) {
Utilities.sleep(BATCH_DELAY_MS);
}
}

Logger.log('뉴스 수집 완료: 원자재 ' + materials.length + '개, 요청 ' + requests.length + '건' + (collectionBatchFailed ? ' (일부 배치 실패로 건너뜀 있었음)' : ''));
// 2026-09-02: 재발 방지용 진행 단계 체크포인트. 6분 타임아웃으로 강제 종료되면 이후 코드는 전혀
// 실행되지 않으므로(catch 불가능), 다음 실행 시작 시 "지난번에 어디까지 갔었는지"를 바로 확인할 수
// 있도록 각 단계 완료 시점마다 스크립트 속성에 기록해둔다. (사후 진단용 - 로직에는 영향 없음)
props.setProperty('CMN_LAST_STAGE', '수집완료@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round((new Date().getTime() - scriptStartTime_) / 1000) + '초');

// 2단계: 원자재별 중복 제거 후 AI 판단 대상 후보 생성 (원자재 간 교차 중복도 방지)
const runningLinks = new Set(existingLinks);
const candidates = [];
// 2026-11-11 (재홍님 승인, 시황 뉴스 기준 B단계): 뉴스 모음·브리핑 기사(예: "페로타임즈 손바닥뉴스 11월9일(월)")는
// 원문에 요약할 내용이 따로 없어 AI에 보내지 않는다. 다음 수집 때 다시 가져오지 않도록 수집로그에, 확인용으로
// 탈락뉴스('뉴스모음제목')에 남긴다 — 아래 수집로그·탈락뉴스 배치 기록(setValues 1회)에 합친다.
const digestRows_ = [];
materials.forEach((m, mi) => {
const code = m[0];
const korean = m[1];
const items = itemsByMaterial[mi];

const seen = {};
items.forEach(it => { seen[it.link] = it; });
const uniqueItems = Object.values(seen);

uniqueItems.forEach(it => {
if (runningLinks.has(it.link)) return;
if (retryPendingMap[it.link] && (Date.now() - retryPendingMap[it.link].firstFailedAt.getTime()) < RETRY_DELAY_MS) return; // 재시도 대기 중(3시간 미경과)이면 스킵
runningLinks.add(it.link);
const title = decodeHtmlEntities_(it.title.replace(/<[^>]+>/g, ''));
const description = decodeHtmlEntities_(it.description.replace(/<[^>]+>/g, ''));
if (!/[0-9%]/.test(title + ' ' + description)) return; // 숫자/퍼센트 없는 기사는 AI 호출 없이 사전 배제
const pubDateObj = new Date(it.pubDate);
if (!isNaN(pubDateObj.getTime()) && (Date.now() - pubDateObj.getTime()) > settings.maxArticleAgeDays * 24 * 60 * 60 * 1000) return; // 설정된 경과일보다 오래된 기사는 AI 호출 없이 사전 배제
if (isDigestNewsTitle_(title)) { digestRows_.push({ code: code, korean: korean, title: title, link: it.link }); return; } // 뉴스 모음 제목은 AI 호출 없이 사전 배제(수집로그·탈락뉴스 기록)
candidates.push({
code: code,
korean: korean,
title: title,
description: description,
link: it.link,
pubDate: it.pubDate,
isRetry: false
});
});
});

// 3시간 이상 경과한 재시도 대기 항목을 후보에 직접 추가 (네이버 재검색 없이 저장된 원문 그대로 재판단)
Object.keys(retryPendingMap).forEach(function(link){
if (runningLinks.has(link)) return; // 이번 실행에서 신규로도 이미 잡힌 경우 중복 방지
const p = retryPendingMap[link];
if ((Date.now() - p.firstFailedAt.getTime()) >= RETRY_DELAY_MS) {
runningLinks.add(link);
candidates.push({
code: p.code,
korean: p.korean,
title: p.title,
description: p.description,
link: p.link,
pubDate: p.pubDate,
isRetry: true
});
}
});

// 유사 제목의 중복 기사 제거 (같은 이슈를 여러 언론사가 반복 보도하는 경우 대표 1건만 남김) - AI 호출 전에 걸러 토큰 절약
// v19: 이번 실행의 신규 후보들끼리뿐 아니라, 최근 게시된 기존 시황게시물 제목과도 비교해 재보도 중복을 막는다.
const postDataForDedup = postSheet.getDataRange().getValues();
const recentPostedTitles = postDataForDedup.slice(1)
.filter(r => r[0] && r[7] && String(r[8] || '').trim() !== '리포트' && (scriptStartTime_ - new Date(r[7]).getTime()) <= settings.maxArticleAgeDays * 24 * 60 * 60 * 1000) // 2026-12-22 4-가: 리포트 게시물(I열)은 뉴스 중복 비교에서 뺌
.map(r => ({ code: r[1], title: r[3], summary: r[4] }));
const dedupedCandidates = [...recentPostedTitles];
const newCandidates = [];
// v24: 제목 겹침만으로는 못 잡는 "제목은 다르지만 같은 사건" 케이스 대비 - 확실한 중복(0.5 이상)까지는
// 아니지만 애매하게 겹치는 경우, 후보를 지우지 않고 대신 AI 요약 프롬프트에 "혹시 이 기사와 같은
// 사건이면 알려줘" 참고 정보로 넘겨서 AI가 의미 기반으로 최종 판단하게 한다(관련성 판단과 같은
// 호출에 묻어가므로 API 호출 횟수는 늘지 않음). 애매함의 기준은 일부러 넉넉하게 잡았다 - 여기서
// 걸러도 최종 판단은 AI가 하므로, 놓치는 것보다 한 번 더 확인시키는 쪽이 안전하다.
candidates.forEach(c => {
let isDup = false;
let possibleDupRef = null;
for (const d of dedupedCandidates) {
if (d.code !== c.code) continue;
const tOverlap = titleOverlap_(d.title, c.title);
if (tOverlap >= 0.5) { isDup = true; break; }
const dOverlap = titleOverlap_(d.description, c.description);
if (!possibleDupRef && (tOverlap >= 0.2 || dOverlap >= 0.3)) {
possibleDupRef = { title: d.title, summary: d.summary || d.description || '' };
}
}
if (!isDup) {
if (possibleDupRef) c.possibleDuplicateOf = possibleDupRef;
dedupedCandidates.push(c);
newCandidates.push(c);
}
});
candidates.splice(0, candidates.length, ...newCandidates);

// 3단계: AI 판단 요청을 전부 생성한 뒤 배치로 병렬 호출 (뉴스 수집과 동일한 fetchAll 배치 패턴)
const prompts = candidates.map(c => buildSummarizePrompt_(c.korean, c.title, c.description, c.possibleDuplicateOf));
// 2026-09-02: 기존에는 aiDeadline이 "스크립트 시작 시각 + 고정 4.5분"이라, 네이버 수집(1단계)이
// 예상보다 오래 걸린 날(예: 9/2, 191초)에도 AI 구간에 쓸 수 있는 시간이 그대로였다. 그 결과
// 수집+AI를 마친 뒤 남는 시간(원래 의도한 안전마진 1.5분)이 실제로는 부족해, 뒤쪽 수집로그
// 기록/게시 단계까지 가지 못하고 6분 하드리밋에 걸려 강제 종료된 사고가 있었다(2026-09-02).
// 이제는 "실행 한도(6분) - 후처리 예약시간"을 절대 기준선으로 두고, 그 안에서만 AI 호출을
// 진행하도록 한다 - 수집이 오래 걸린 만큼 AI 구간이 자동으로 줄어들어, 어떤 경우에도 후처리에
// 쓸 최소 시간이 보장된다.
const HARD_TIME_LIMIT_MS = 6 * 60 * 1000; // Apps Script 실행 시간 한도
const POST_AI_RESERVE_MS = 60 * 1000; // 수집로그 배치 기록 + 게시 + 정리에 최소 확보할 시간
const aiDeadline = scriptStartTime_ + HARD_TIME_LIMIT_MS - POST_AI_RESERVE_MS;
const aiResult = callAIBatch_(prompts, aiDeadline);
const aiTexts = aiResult.texts;
const processedCount = aiResult.processedCount;
props.setProperty('CMN_LAST_STAGE', 'AI판단완료@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round((new Date().getTime() - scriptStartTime_) / 1000) + '초/처리' + processedCount + '건');

let posted = 0;
const postedSummariesThisRun_ = []; // {code, summary} - AI 요약본 중복 체크용 (같은 배치 내)
// 2026-08-18: 같은 원자재(code)에 관련 뉴스가 여러 건이어도 대표 N건만 게시하기 위해,
// AI가 relevant:true로 판단한 후보를 여기서는 즉시 게시하지 않고 원자재코드별로 모아둔다.
// relevantByCode[code] = [{c, result}, ...] (이 실행에서 candidates 처리 순서대로 쌓임)
const relevantByCode = {};
// 2026-09-02: 수집로그 기록을 건별 appendRow에서 배치(setValues) 기록으로 전환. 기존에는 이 루프
// 안에서 후보마다 appendRow를 1회씩 호출해, 2026-09-02 사고 당시 120건 처리 중 73초 동안 겨우
// 일부(RM017까지)만 기록하고 6분 하드리밋에 걸려 죽었다(즉 이 루프 안에서 남은 시간이 소진됨).
// 이제는 판단/분류(순수 메모리 연산)만 루프에서 수행하고, 실제 시트 기록은 루프가 끝난 뒤
// 배열을 한 번에 setValues로 기록한다 - 후보 수가 몇 백 건으로 늘어도 API 호출은 1회뿐이다.
const logRowsToAppend_ = [];
// 2026-10-19: 요약 자기모순으로 관련 없음 처리된 후보 — 아래 탈락뉴스 배치 기록에 '자기모순'으로 합친다.
const contradictionRows_ = [];
// 2026-11-11: 사전 배제한 뉴스 모음 기사도 수집로그에 남겨 다음 수집 때 다시 가져오지 않게 한다.
digestRows_.forEach(d => { logRowsToAppend_.push([d.code, d.link, new Date()]); });
candidates.slice(0, processedCount).forEach((c, idx) => {
const result = parseSummarizeResult_(aiTexts[idx], c.title);

if (result.aiFailed) {
if (c.isRetry) {
// 재시도(3시간 후)까지 실패 -> 포기하고 수집로그에 영구 기록, 대기열에서 제거
Logger.log('재시도 후에도 AI 실패, 포기: ' + c.title);
logRowsToAppend_.push([c.code, c.link, new Date()]);
removeFromAIRetryQueue_(retryQueueSheet, c.link);
} else {
// 최초 실패 -> 재시도 대기열에 등록 (수집로그에는 기록하지 않아 3시간 후 재시도됨)
addToAIRetryQueue_(retryQueueSheet, c);
}
return;
}

// AI 호출 성공 (관련 있음/없음 판단 완료)
if (c.isRetry) {
removeFromAIRetryQueue_(retryQueueSheet, c.link); // 재시도가 성공적으로 처리됨
}

if (result.contradiction) {
contradictionRows_.push([c.code, c.korean, c.title, result.summary, result.relevanceScore, c.link]);
}
if (result.relevant) {
const isDupSummary = postedSummariesThisRun_.some(p => p.code === c.code && titleOverlap_(p.summary, result.summary) >= 0.6);
if (!isDupSummary) {
postedSummariesThisRun_.push({ code: c.code, summary: result.summary });
(relevantByCode[c.code] = relevantByCode[c.code] || []).push({ c: c, result: result });
}
}
// 수집로그는 게시 여부(N건 제한 통과 여부)와 무관하게 항상 기록한다 - 기존 중복 방지 로직 그대로 유지.
// (실제 시트 기록은 루프 종료 후 배치로 처리 - 바로 위 주석 참고)
logRowsToAppend_.push([c.code, c.link, new Date()]);
});
// 배치 기록 실행 (건별 appendRow 대신 setValues 1회 호출)
if (logRowsToAppend_.length > 0) {
const logLastRow_ = logSheet.getLastRow();
logSheet.getRange(logLastRow_ + 1, 1, logRowsToAppend_.length, 3).setValues(logRowsToAppend_);
}
props.setProperty('CMN_LAST_STAGE', '수집로그기록완료@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round((new Date().getTime() - scriptStartTime_) / 1000) + '초/기록' + logRowsToAppend_.length + '건');

// 원자재(code)별로 "AI가 판단한 시황 중요도(relevanceScore)" 높은 순으로 정렬 후, 설정 시트의
// '원자재별시황게시물출력건수'(기본 1)만큼만 게시. relevanceScore가 없는 경우(AI가 점수를 주지
// 않았거나 파싱 실패)에만 발행일(pubDate) 최신순으로 폴백한다.
// - 둘 다 점수 있음: 점수 높은 순, 동점이면 pubDate 최신순
// - 한쪽만 점수 있음: 점수 있는 쪽 우선 (pubDate와 무관)
// - 둘 다 점수 없음: pubDate 최신순 (기존 로직과 동일)
const maxPostsPerMaterial = settings.maxPostsPerMaterial;
function compareByRelevanceThenDate_(a, b) {
const aScore = a.result.relevanceScore;
const bScore = b.result.relevanceScore;
if (aScore !== null && bScore !== null) {
if (aScore !== bScore) return bScore - aScore;
return new Date(b.c.pubDate).getTime() - new Date(a.c.pubDate).getTime();
}
if (aScore !== null) return -1;
if (bScore !== null) return 1;
return new Date(b.c.pubDate).getTime() - new Date(a.c.pubDate).getTime();
}
// [2]번 유사 게시물 비게시 (2026-09-01): 위에서 이미 읽어둔 postDataForDedup(시황게시물)을
// 다시 읽지 않고, 비교 기간(설정 시트 '유사게시물비교기간', 기본 3일)만 다르게 적용해 필터링한다.
const similarPostCutoff = scriptStartTime_ - settings.similarPostCompareDays * 24 * 60 * 60 * 1000;
const recentPostsForSimilarityCheck = postDataForDedup.slice(1)
.filter(r => r[0] && r[7] && String(r[8] || '').trim() !== '리포트' && new Date(r[7]).getTime() >= similarPostCutoff) // 2026-12-22 4-가: 리포트 제외
.map(r => ({ id: r[0], code: r[1], title: r[3], summary: r[4] }));

// [1]번 탈락뉴스 보관 (2026-09-02): relevant:true였지만 실제로는 게시되지 않은 후보를 모아뒀다가
// 루프 종료 후 배치(setValues)로 한 번에 기록한다 - 수집로그와 동일하게 건별 appendRow를 피해
// 후보 수가 늘어도 API 호출은 1회뿐이도록 한다. 시각은 이 실행 전체에서 하나로 통일(rejectedAt_).
// [3]번 관련게시물ID (2026-09-03): 순위밀림은 "같은 실행에서 그 원자재로 실제 게시된 게시물"의
// ID가 필요해서, 원래 순위밀림 → 게시 순서였던 것을 게시 → 순위밀림으로 바꿔 게시 처리를 먼저
// 끝낸다(대표 후보마저 유사게시물로 스킵되면 이번 실행엔 게시된 게 없어 공백일 수 있음).
// 유사게시물스킵은 스킵 원인이 된 기존 게시물(similarPost)의 ID를 그대로 쓴다.
const rejectedNewsRows_ = [];
const rejectedAt_ = new Date();
contradictionRows_.forEach(r => {
rejectedNewsRows_.push([rejectedAt_, r[0], r[1], r[2], r[3], r[4], REJECTED_NEWS_STORE_LINK ? r[5] : '', '자기모순', '']);
});
// 2026-11-11: 뉴스 모음 제목으로 사전 배제한 기사 — AI를 거치지 않아 AI요약·relevanceScore는 빈칸.
digestRows_.forEach(d => {
rejectedNewsRows_.push([rejectedAt_, d.code, d.korean, d.title, '', '', REJECTED_NEWS_STORE_LINK ? d.link : '', '뉴스모음제목', '']);
});
Object.keys(relevantByCode).forEach(code => {
const allGroup_ = relevantByCode[code];
allGroup_.sort(compareByRelevanceThenDate_);
// 2026-10-19: 최저 점수(설정 '시황게시최소점수', 기본 3) 미만은 게시 후보에서 빼고 탈락뉴스('점수미달')에 기록.
// 점수가 없는(null) 후보는 통과(splitByMinPostScore_ 참고). 통과한 후보끼리만 순위·출력 건수를 적용한다.
const scoreSplit_ = splitByMinPostScore_(allGroup_, settings.minPostScore);
scoreSplit_.below.forEach(({ c, result }) => {
Logger.log('[점수미달] ' + c.code + ' "' + c.title + '" - 점수 ' + result.relevanceScore + ' < 최소 ' + settings.minPostScore);
rejectedNewsRows_.push([rejectedAt_, c.code, c.korean, c.title, result.summary, result.relevanceScore, REJECTED_NEWS_STORE_LINK ? c.link : '', '점수미달', '']);
});
const group = scoreSplit_.pass;
const toPost = group.slice(0, maxPostsPerMaterial);
const rankedOut = group.slice(maxPostsPerMaterial); // 그룹B: 원자재별 출력 건수 제한에 밀려 게시되지 않음
const postedIdsForCode_ = [];
toPost.forEach(({ c, result }) => {
const similarPost = isSimilarToRecentPost_(recentPostsForSimilarityCheck, c.code, c.title, result.summary);
if (similarPost) {
Logger.log('[유사게시물스킵] ' + c.code + ' "' + c.title + '" - 최근 ' + settings.similarPostCompareDays + '일 내 게시물과 유사해 게시하지 않음 (유사 게시물: "' + similarPost.title + '")');
rejectedNewsRows_.push([rejectedAt_, c.code, c.korean, c.title, result.summary, result.relevanceScore, REJECTED_NEWS_STORE_LINK ? c.link : '', '유사게시물스킵', similarPost.id]);
return;
}
// [4]번 유사 게시물 숫자매칭 드라이런 (2026-09-14, 재홍님 승인): isSimilarToRecentPost_(텍스트 겹침
// 0.5)로는 못 잡는 사례(9/11-9/12 나프타 실사례: 조사/어미만 달라 요약 겹침 0.417로 임계값 미달)를
// 감지만 하고 실제 스킵에는 아직 반영하지 않는다(드라이런 1단계). 여기서 걸려도 게시는 그대로
// 진행된다 - 재홍님이 탈락뉴스 시트의 '숫자매칭감지-드라이런' 행들을 며칠간 검토해 오탐이 없다고
// 확인되면, 다음 단계에서 이 블록을 실제 스킵(return)으로 전환한다.
const numericDryRunMatch = isNumericMatchDryRun_(recentPostsForSimilarityCheck, c.code, c.title, result.summary);
if (numericDryRunMatch) {
Logger.log('[숫자매칭감지-드라이런] ' + c.code + ' "' + c.title + '" - 최근 게시물과 핵심 숫자 겹침 감지(실제로는 그대로 게시함, 비교 대상: "' + numericDryRunMatch.title + '")');
rejectedNewsRows_.push([rejectedAt_, c.code, c.korean, c.title, result.summary, result.relevanceScore, REJECTED_NEWS_STORE_LINK ? c.link : '', '숫자매칭감지-드라이런', numericDryRunMatch.id]);
}
const newPostId_ = Utilities.getUuid();
postSheet.appendRow([newPostId_, c.code, c.korean, c.title, result.summary, c.link, c.pubDate, new Date()]);
postedIdsForCode_.push(newPostId_);
posted++;
});
rankedOut.forEach(({ c, result }) => {
rejectedNewsRows_.push([rejectedAt_, c.code, c.korean, c.title, result.summary, result.relevanceScore, REJECTED_NEWS_STORE_LINK ? c.link : '', '순위밀림', postedIdsForCode_.join(', ')]);
});
});
if (rejectedNewsRows_.length > 0) {
const rejectedSheet_ = getRejectedNewsSheet_(ss);
const rejectedLastRow_ = rejectedSheet_.getLastRow();
rejectedSheet_.getRange(rejectedLastRow_ + 1, 1, rejectedNewsRows_.length, 9).setValues(rejectedNewsRows_);
}
props.setProperty('CMN_LAST_STAGE', '게시완료@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round((new Date().getTime() - scriptStartTime_) / 1000) + '초/게시' + posted + '건/탈락' + rejectedNewsRows_.length + '건');
// 2026-11-13: 오늘 수집(게시 단계) 완료 표시 — 재발 방지 점검이 다시 시도할지 판단한다. 정리(purge)는 건너뛸 수 있어 그 전에 기록.
// 블랙아웃으로 건너뛴 날은 여기까지 오지 않으므로 기록하지 않는다(블랙아웃 판단은 점검 쪽에서 직접).
props.setProperty(NEWS_WATCHDOG_DONE_KEY_, Utilities.formatDate(new Date(scriptStartTime_), 'Asia/Seoul', 'yyyy-MM-dd'));

const skipped = candidates.length - processedCount;
if (skipped > 0) {
Logger.log('시간 제한으로 이번 실행에서 처리하지 못한 후보: ' + skipped + '건 (로그에 남기지 않아 다음 수집 때 재시도됨)');
}
Logger.log('신규 게시된 기사 수: ' + posted + ' / 탈락뉴스 기록: ' + rejectedNewsRows_.length + ' / 뉴스 모음 제목 제외: ' + digestRows_.length);

// 안전마진 도달 시 1시간 뒤 자동 재실행 예약 (상대시간 기반, v14)
const ss_props = PropertiesService.getScriptProperties();
const prevTriggerId = ss_props.getProperty('CATCHUP_TRIGGER_ID');
if (prevTriggerId) {
ScriptApp.getProjectTriggers().forEach(t => {
if (t.getUniqueId() === prevTriggerId) ScriptApp.deleteTrigger(t);
});
ss_props.deleteProperty('CATCHUP_TRIGGER_ID');
ss_props.deleteProperty('CATCHUP_TRIGGER_AT'); // 2026-11-13: 예약 시각도 함께 지움
}
if (skipped > 0 || collectionBatchFailed) {
const newTrigger = ScriptApp.newTrigger('collectMarketNews')
.timeBased()
.after(60 * 60 * 1000)
.create();
ss_props.setProperty('CATCHUP_TRIGGER_ID', newTrigger.getUniqueId());
ss_props.setProperty('CATCHUP_TRIGGER_AT', String(new Date().getTime())); // 2026-11-13: 재발 방지 점검이 "1시간 뒤 재실행 대기 중"을 알 수 있게
Logger.log('안전마진 도달 또는 수집 배치 실패로 1시간 후 재실행 예약됨 (남은 후보 ' + skipped + '건, 수집 배치 실패: ' + collectionBatchFailed + ')');
}
// 2026-09-02: 게시(위)까지는 이미 끝난 뒤이므로, 정리(purge)는 남은 시간이 빠듯하면 이번 실행은
// 건너뛰고 다음 실행에 맡긴다. 정리를 하루 미뤄도 데이터 유실은 없지만(보관기한 기준 배치
// 삭제라 다음 실행에서 마저 처리됨), 게시 직후 시간이 얼마 없는데 정리까지 욕심내다 6분
// 하드리밋에 걸리는 것보다 안전하다.
const elapsedBeforePurge_ = new Date().getTime() - scriptStartTime_;
const PURGE_MIN_REMAINING_MS = 15 * 1000; // 정리 실행에 최소 필요하다고 보는 여유시간
if (HARD_TIME_LIMIT_MS - elapsedBeforePurge_ < PURGE_MIN_REMAINING_MS) {
Logger.log('실행 시간이 얼마 남지 않아 이번 실행에서는 정리(purgeOldRecords_)를 건너뜀 (경과 ' + Math.round(elapsedBeforePurge_ / 1000) + '초)');
props.setProperty('CMN_LAST_STAGE', '정리건너뜀@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round(elapsedBeforePurge_ / 1000) + '초');
return;
}
// ⭐ 오래된 시황게시물/수집로그 자동 정리 (설정 시트 값 기준, 기본 60일/30일)
purgeOldRecords_();
props.setProperty('CMN_LAST_STAGE', '정리완료@' + new Date(scriptStartTime_).toISOString() + '/경과' + Math.round((new Date().getTime() - scriptStartTime_) / 1000) + '초');
}
/**
* 시황게시물/수집로그의 오래된 행을 '설정' 시트 값 기준으로 자동 삭제.
* getSettings_()에서 postRetentionDays(기본 60일), logRetentionDays(기본 30일)를 읽어와 사용.
* 배치 read/write 방식 (건별 삭제 API 호출 없음) — 데이터가 많아져도 빠름.
*/
function purgeOldRecords_() {
const ss = SpreadsheetApp.openById(SHEET_ID);
const settings = getSettings_();

const now = new Date();
const postCutoff = new Date(now.getTime() - settings.postRetentionDays * 24 * 60 * 60 * 1000);
const logCutoff = new Date(now.getTime() - settings.logRetentionDays * 24 * 60 * 60 * 1000);

const postResult = purgeSheetOlderThan_(ss, '시황게시물', 8, postCutoff); // H열=게시일
const logResult = purgeSheetOlderThan_(ss, '수집로그', 3, logCutoff); // C열=수집일시

// [1]번 탈락뉴스 보관 (2026-09-02): 아직 한 번도 기록된 적이 없으면 시트 자체가 없을 수 있으므로
// (getRejectedNewsSheet_는 collectMarketNews에서 기록할 때만 생성) 존재할 때만 정리한다.
// 기존 purgeSheetOlderThan_ 헬퍼를 그대로 재사용(A열=수집일).
let rejectedNewsResult = { count: 0, deletedIds: [] };
if (ss.getSheetByName('탈락뉴스')) {
const rejectedNewsCutoff = new Date(now.getTime() - settings.rejectedNewsRetentionDays * 24 * 60 * 60 * 1000);
rejectedNewsResult = purgeSheetOlderThan_(ss, '탈락뉴스', 1, rejectedNewsCutoff); // A열=수집일
}

// 5-7: 게시물이 삭제되면 연결된 댓글이 고아 데이터로 남으므로 함께 정리
let orphanCommentsDeleted = 0;
if (postResult.deletedIds.length > 0) {
orphanCommentsDeleted = purgeCommentsByPostIds_(ss, postResult.deletedIds);
}

// 5-8 (2026-09-09): 댓글과 동일한 이유로, 확인이력(댓글확인이력)도 게시물과 함께 정리한다.
// 댓글확인이력은 upsert 구조라 같은 스레드를 반복 확인해도 행이 늘진 않지만, 게시물이
// purgeSheetOlderThan_으로 삭제된 뒤에도 그 게시물에 대한 확인이력 행은 별도 정리 로직이
// 없어 계속 남아있었다(시트 데이터 보관 정책 점검, THREADSEEN_LOGINDIAG_CLEANUP_DESIGN.md A안).
let orphanThreadSeenDeleted = 0;
if (postResult.deletedIds.length > 0) {
orphanThreadSeenDeleted = purgeOrphanThreadSeen_(ss, postResult.deletedIds);
}

// 5-7: 삭제 이력을 시트에 남긴다(Logger.log는 시간 지나면 사라져 감사 불가능하므로)
// 탈락뉴스 삭제건수는 이번 변경 범위를 최소화하기 위해 '삭제이력' 시트 컬럼 구조는 그대로 두고
// (기존 열 순서/기존 행과의 호환을 깨지 않기 위함) 아래 Logger.log에만 남긴다.
// 고아 확인이력 삭제건수도 같은 이유(컬럼 구조 호환 유지)로 Logger.log에만 남긴다.
logPurgeHistory_(ss, postResult.count, logResult.count, orphanCommentsDeleted, postResult.deletedIds);

Logger.log('purgeOldRecords_: 시황게시물 ' + postResult.count + '건 삭제(기준 ' + settings.postRetentionDays + '일), 수집로그 ' + logResult.count + '건 삭제(기준 ' + settings.logRetentionDays + '일), 탈락뉴스 ' + rejectedNewsResult.count + '건 삭제(기준 ' + settings.rejectedNewsRetentionDays + '일), 고아댓글 ' + orphanCommentsDeleted + '건 정리');
Logger.log('purgeOldRecords_: 고아 확인이력 ' + orphanThreadSeenDeleted + '건 정리');
}

/**
* 지정 시트에서 dateColIndex(1-based) 열 값이 cutoff보다 오래된 행을 배치로 제거.
* 날짜가 아니거나 비어있는 행은 안전하게 보존(삭제하지 않음).
* 5-7: 삭제된 행 수뿐 아니라, 각 행의 첫 컬럼(ID)도 함께 반환해 고아 데이터 정리/감사에 활용.
*/
function purgeSheetOlderThan_(ss, sheetName, dateColIndex, cutoff) {
const sheet = ss.getSheetByName(sheetName);
const lastRow = sheet.getLastRow();
const lastCol = sheet.getLastColumn();
if (lastRow < 2) return { count: 0, deletedIds: [] }; // 헤더만 있거나 빈 시트

const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
const header = data[0];
const kept = [header];
const deletedIds = [];

for (let i = 1; i < data.length; i++) {
const dateVal = data[i][dateColIndex - 1];
const isOld = (dateVal instanceof Date) && (dateVal.getTime() < cutoff.getTime());
if (isOld) {
deletedIds.push(data[i][0]);
} else {
kept.push(data[i]);
}
}

if (deletedIds.length > 0) {
sheet.getRange(1, 1, kept.length, header.length).setValues(kept);
sheet.getRange(kept.length + 1, 1, lastRow - kept.length, lastCol).clearContent();
}

return { count: deletedIds.length, deletedIds: deletedIds };
}

/**
* 5-7: 삭제된 게시물 ID들과 연결된 댓글을 댓글 시트에서 함께 제거(고아 데이터 방지).
* 댓글 시트 컬럼: commentId, postId, itemId, authorEmail, authorName, authorRole, parentCommentId, content, createdAt
*/
function purgeCommentsByPostIds_(ss, postIds) {
const sheet = ss.getSheetByName(SHEET_COMMENT);
const lastRow = sheet.getLastRow();
const lastCol = sheet.getLastColumn();
if (lastRow < 2) return 0;

const idSet = {};
postIds.forEach(function (id) { idSet[String(id)] = true; });

const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
const header = data[0];
const kept = [header];
let deletedCount = 0;

for (let i = 1; i < data.length; i++) {
const postId = String(data[i][1]);
if (idSet[postId]) {
deletedCount++;
} else {
kept.push(data[i]);
}
}

if (deletedCount > 0) {
sheet.getRange(1, 1, kept.length, header.length).setValues(kept);
sheet.getRange(kept.length + 1, 1, lastRow - kept.length, lastCol).clearContent();
invalidateSheetCache_(SHEET_COMMENT);
}
return deletedCount;
}

/**
* 5-8 (2026-09-09): 삭제된 게시물 ID들과 연결된 확인이력을 댓글확인이력 시트에서 함께
* 제거(고아 데이터 방지) — purgeCommentsByPostIds_와 정확히 같은 패턴. 댓글확인이력 시트
* 컬럼: 이메일, postId, itemId, 확인시각(setupThreadSeenSheet_ 참고).
* 시간 기반 보관기간을 따로 두지 않은 이유: postId 존재 여부만으로 판정하므로 "아직 살아있는
* 게시물의 확인이력"이 실수로 지워질 위험이 구조적으로 없다(댓글과 동일한 안전장치).
*/
function purgeOrphanThreadSeen_(ss, postIds) {
const sheet = ss.getSheetByName(SHEET_THREAD_SEEN);
if (!sheet) return 0; // setupThreadSeenSheet_ 실행 전이면 시트가 없을 수 있음
const lastRow = sheet.getLastRow();
const lastCol = sheet.getLastColumn();
if (lastRow < 2) return 0;

const idSet = {};
postIds.forEach(function (id) { idSet[String(id)] = true; });

const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
const header = data[0];
const kept = [header];
let deletedCount = 0;

for (let i = 1; i < data.length; i++) {
const postId = String(data[i][1]); // B열
if (idSet[postId]) {
deletedCount++;
} else {
kept.push(data[i]);
}
}

if (deletedCount > 0) {
sheet.getRange(1, 1, kept.length, header.length).setValues(kept);
sheet.getRange(kept.length + 1, 1, lastRow - kept.length, lastCol).clearContent();
invalidateSheetCache_(SHEET_THREAD_SEEN); // getThreadSeenMap_이 getSheetValues_(캐시)를 쓰므로 필수
}
return deletedCount;
}

/**
* 5-7: 자동삭제 실행 이력을 '삭제이력' 시트에 기록(없으면 생성). 재홍님이 나중에
* "언제 무슨 게시물이 삭제됐는지" 감사할 수 있도록 영구 보존(Logger.log와 달리 안 사라짐).
*/

function logPurgeHistory_(ss, postCount, logCount, orphanCount, deletedPostIds) {
let sheet = ss.getSheetByName('삭제이력');
if (!sheet) {
sheet = ss.insertSheet('삭제이력');
sheet.appendRow(['삭제일시', '시황게시물삭제건수', '수집로그삭제건수', '고아댓글삭제건수', '삭제된게시물ID목록']);
}
sheet.appendRow([new Date(), postCount, logCount, orphanCount, deletedPostIds.join(', ')]);
}

/**
* AI 공급자 라우터. Script Properties의 AI_PROVIDER 값(DEEPSEEK/GEMINI/OPENAI)에 따라 분기.
* 반환값: 성공 시 AI 응답 텍스트(string), 실패 시 null.
*/
function callAI_(prompt) {
const provider = (PropertiesService.getScriptProperties().getProperty('AI_PROVIDER') || 'GEMINI').toUpperCase();
try {
if (provider === 'DEEPSEEK') return callDeepSeek_(prompt);
if (provider === 'OPENAI') return callOpenAI_(prompt);
if (provider === 'GEMINI') return callGemini_(prompt);
console.error('callAI_: 알 수 없는 AI_PROVIDER(' + provider + ') - Gemini로 폴백');
return callGemini_(prompt);
} catch (err) {
console.error('callAI_ 예외: ' + err);
return null;
}
}

/**
* AI 프롬프트 1건에 대한 요청 객체 생성 (공급자별 분기). callAIBatch_에서 사용.
*/
function buildAIRequest_(prompt, provider, props) {
if (provider === 'OPENAI') {
return {
url: openAIUrl_(props),
method: 'post',
contentType: 'application/json',
headers: { 'Authorization': 'Bearer ' + props.getProperty('OPENAI_API_KEY') },
payload: JSON.stringify(openAIPayload_(prompt, props)),
muteHttpExceptions: true
};
}
if (provider === 'DEEPSEEK') {
const apiKey = props.getProperty('DEEPSEEK_API_KEY');
return {
url: 'https://api.deepseek.com/chat/completions',
method: 'post',
contentType: 'application/json',
headers: { 'Authorization': 'Bearer ' + apiKey },
payload: JSON.stringify({ model: 'deepseek-v4-flash', messages: [{ role: 'user', content: prompt }], reasoning_effort: 'low' }),
muteHttpExceptions: true
};
}
const apiKey = props.getProperty('GEMINI_API_KEY');
return {
url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=' + apiKey,
method: 'post',
contentType: 'application/json',
payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
muteHttpExceptions: true
};
}

/**
* callAIBatch_ 전용 응답 파싱 (공급자별 분기). 실패 시 null 반환.
*/
function parseAIResponse_(res, provider) {
const json = JSON.parse(res.getContentText());
if (provider === 'DEEPSEEK' || provider === 'OPENAI') {
return (json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || null;
}
return (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text) || null;
}

/**
* AI 프롬프트 배열을 fetchAll로 배치 병렬 호출 (뉴스 수집 단계와 동일한 패턴).
* 반환: 각 프롬프트에 대응하는 AI 응답 텍스트 배열(실패 시 해당 인덱스는 null).
*/
function callAIBatch_(prompts, deadlineMs) {
const props = PropertiesService.getScriptProperties();
const provider = (props.getProperty('AI_PROVIDER') || 'GEMINI').toUpperCase();
const AI_BATCH_SIZE = 40;
const AI_BATCH_DELAY_MS = 500;

const requests = prompts.map(p => buildAIRequest_(p, provider, props));
const results = new Array(prompts.length).fill(null);
let processedCount = 0;

for (let i = 0; i < requests.length; i += AI_BATCH_SIZE) {
if (deadlineMs && new Date().getTime() > deadlineMs) {
Logger.log('callAIBatch_: 시간 제한 도달, ' + i + '/' + requests.length + '건만 처리하고 중단');
break;
}
const batchRequests = requests.slice(i, i + AI_BATCH_SIZE);
let responses;
try {
responses = UrlFetchApp.fetchAll(batchRequests);
} catch (e) {
console.error('callAIBatch_ fetchAll 예외: ' + e);
processedCount = i + batchRequests.length;
if (i + AI_BATCH_SIZE < requests.length) Utilities.sleep(AI_BATCH_DELAY_MS);
continue;
}
responses.forEach((res, j) => {
try {
const code = res.getResponseCode();
if (code < 200 || code >= 300) {
console.error('callAIBatch_ HTTP ' + code + ': ' + res.getContentText());
return;
}
results[i + j] = parseAIResponse_(res, provider);
} catch (e) {
console.error('callAIBatch_ 파싱 예외: ' + e);
}
});
processedCount = i + batchRequests.length;
if (i + AI_BATCH_SIZE < requests.length) {
Utilities.sleep(AI_BATCH_DELAY_MS);
}
}
return { texts: results, processedCount: processedCount };
}

/**
* Gemini 2.5 Flash-Lite 호출. 응답 실패 시 null 반환.
*/
function callGemini_(prompt) {
const props = PropertiesService.getScriptProperties();
const apiKey = props.getProperty('GEMINI_API_KEY');
const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=' + apiKey;
const payload = { contents: [{ parts: [{ text: prompt }] }] };
const res = UrlFetchApp.fetch(url, {
method: 'post',
contentType: 'application/json',
payload: JSON.stringify(payload),
muteHttpExceptions: true
});
const code = res.getResponseCode();
if (code < 200 || code >= 300) {
console.error('callGemini_ HTTP ' + code + ': ' + res.getContentText());
return null;
}
const json = JSON.parse(res.getContentText());
const text = json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts[0].text;
return text || null;
}

/**
* [2026-11-04] OpenAI Chat Completions (OPENAI_PROVIDER_DESIGN_v1.md). 요청·응답 모양은 DeepSeek과 같다.
* 모델·추론 강도는 스크립트 속성 OPENAI_MODEL / OPENAI_REASONING_EFFORT로 바꿀 수 있다(없으면 아래 기본값).
* Cloud Run lib/materialSuggest.js의 OPENAI_DEFAULT_MODEL / OPENAI_DEFAULT_EFFORT와 같은 값으로 유지할 것(기본 gpt-5.4-mini·low — 2026-11-05 확정, 설계서 10절).
*/
const OPENAI_URL_ = 'https://api.openai.com/v1/chat/completions';
const OPENAI_DEFAULT_MODEL_ = 'gpt-5.4-mini';
const OPENAI_DEFAULT_EFFORT_ = 'low';

// [2026-12-17] 주소도 스크립트 속성 OPENAI_CHAT_URL로 바꿀 수 있게(없으면 OpenAI 기본 주소).
// AWS Bedrock(같은 Chat Completions 방식, Bedrock API 키)을 쓸 때: https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1/chat/completions
function openAIUrl_(props) {
return String(props.getProperty('OPENAI_CHAT_URL') || '').trim() || OPENAI_URL_;
}

function openAIPayload_(prompt, props) {
const model = String(props.getProperty('OPENAI_MODEL') || '').trim() || OPENAI_DEFAULT_MODEL_;
const effort = String(props.getProperty('OPENAI_REASONING_EFFORT') || '').trim().toLowerCase() || OPENAI_DEFAULT_EFFORT_;
return { model: model, messages: [{ role: 'user', content: prompt }], reasoning_effort: effort };
}

function callOpenAI_(prompt) {
const props = PropertiesService.getScriptProperties();
const res = UrlFetchApp.fetch(openAIUrl_(props), {
method: 'post',
contentType: 'application/json',
headers: { 'Authorization': 'Bearer ' + props.getProperty('OPENAI_API_KEY') },
payload: JSON.stringify(openAIPayload_(prompt, props)),
muteHttpExceptions: true
});
const code = res.getResponseCode();
if (code < 200 || code >= 300) {
console.error('callOpenAI_ HTTP ' + code + ': ' + res.getContentText());
return null;
}
const json = JSON.parse(res.getContentText());
const text = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
return text || null;
}

/**
* DeepSeek-V4-Flash 호출 (OpenAI 호환 Chat Completions). 응답 실패 시 null 반환.
*/
function callDeepSeek_(prompt) {
const props = PropertiesService.getScriptProperties();
const apiKey = props.getProperty('DEEPSEEK_API_KEY');
const url = 'https://api.deepseek.com/chat/completions';
const payload = {
model: 'deepseek-v4-flash',
messages: [{ role: 'user', content: prompt }],
reasoning_effort: 'low' // 정확도는 유지하면서 응답 속도를 크게 높임 (실측: 약 4~5배)
};
const res = UrlFetchApp.fetch(url, {
method: 'post',
contentType: 'application/json',
headers: { 'Authorization': 'Bearer ' + apiKey },
payload: JSON.stringify(payload),
muteHttpExceptions: true
});
const code = res.getResponseCode();
if (code < 200 || code >= 300) {
console.error('callDeepSeek_ HTTP ' + code + ': ' + res.getContentText());
return null;
}
const json = JSON.parse(res.getContentText());
const text = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
return text || null;
}

/**
* 뉴스 관련성 판단 프롬프트 생성. [원자재] 가격/시황 관련 여부를 판단하고,
* 관련 있으면 해당 원자재 중심으로 요약. 주가/증시 등 원자재와 무관한 내용은 제외.
*/
/**
* 두 기사 제목의 단어 겹침 비율(overlap coefficient)을 계산.
* 같은 이슈를 다른 언론사가 재보도할 때 제목 문구는 다르지만 핵심 단어(품목명, 수치 등)는 대부분 겹치는 점을 이용.
*/
function titleOverlap_(a, b) {
const norm = s => String(s || '')
.replace(/[^\wㄱ-힣%.]+/g, ' ')
.split(/\s+/)
.map(t => t.replace(/^\.+|\.+$/g, ''))
.filter(t => t.length > 1);
const setA = new Set(norm(a));
const setB = new Set(norm(b));
if (setA.size === 0 || setB.size === 0) return 0;
let common = 0;
setA.forEach(t => { if (setB.has(t)) common++; });
return common / Math.min(setA.size, setB.size);
}

/**
* [2]번 유사 게시물 비게시 (2026-09-01).
* AI가 최종 선정한 대표 후보(제목+AI요약)가, 최근 `유사게시물비교기간`일 이내 실제 게시된
* 시황게시물과 겹치면 그 게시물을 반환(겹치지 않으면 null).
* - 사전 필터(titleOverlap_ 직접 호출부, candidates 단계)는 "원문 기사 제목/설명" 대 "게시물 제목/요약"을
*   비교한다 - 언론사마다 문구가 달라 겹침이 낮게 나와 놓치는 경우가 있다.
* - 이 함수는 AI가 이미 한 번 정제한 "대표 후보의 제목+AI요약" 대 "게시물의 제목+요약"을 비교해,
*   문구가 정규화된 뒤에도 여전히 겹치는지 다시 한번 확인하는 후처리 단계다.
* - recentPosts는 호출부에서 이미 읽어둔 시황게시물 데이터를 기간으로만 다시 필터링해 넘긴다
*   (시트를 다시 읽지 않음 - 성능 영향 없음).
* - 임계값은 기존 사전 필터와 동일하게 0.5(제목 또는 요약 중 하나라도 넘으면 중복)를 재사용한다.
*/
function isSimilarToRecentPost_(recentPosts, code, title, summary) {
for (const p of recentPosts) {
if (p.code !== code) continue;
if (titleOverlap_(title, p.title) >= 0.5) return p;
if (titleOverlap_(summary, p.summary) >= 0.5) return p;
}
return null;
}

/**
* isSimilarToRecentPost_()의 동작을 가상 데이터로 확인하는 테스트 함수 (2026-09-01).
* 시트를 읽거나 쓰지 않음 - Apps Script 편집기에서 이 함수만 선택해 실행하고 로그를 보면 된다.
* 실제 3일 이내 중복 사례가 나오길 기다리지 않고도 로직을 바로 검증할 수 있다.
*/
function testSimilarPostSkipLogic() {
const recentPosts = [
{ code: 'PVC', title: '유럽산 PVC 페이스트 수지에 반덤핑관세...5년간 최대 31.55%', summary: '유럽산 PVC 페이스트 수지에 5년간 최대 31.55% 반덤핑 관세가 부과됐다.' },
{ code: 'PVC', title: '국제 유가 상승세, 정제마진도 개선', summary: '국제 유가가 최근 상승세를 보이며 정제마진도 함께 개선되고 있다.' }
];
const cases = [
{ label: '같은 사건, 표현만 다름 (스킵 기대)', code: 'PVC', title: '정부, 유럽산 PVC 페이스트 수지에 덤핑방지관세 부과', summary: '정부가 유럽산 PVC 페이스트 수지에 최대 31.55%의 반덤핑 관세를 부과하기로 했다.' },
{ label: '제목은 겹치지만 원자재코드가 다름 (게시 기대)', code: 'HDPE', title: '유럽산 PVC 페이스트 수지에 반덤핑관세', summary: '요약 문구는 임의로 다르게 작성.' },
{ label: '같은 코드지만 전혀 다른 사안 (게시 기대)', code: 'PVC', title: '나프타값 보전, 공급가 인하 동참', summary: '나프타 가격 보전으로 공급가 인하에 동참하는 업체가 늘고 있다.' }
];
cases.forEach(tc => {
const dup = isSimilarToRecentPost_(recentPosts, tc.code, tc.title, tc.summary);
Logger.log('[' + tc.label + '] ' + (dup ? '스킵됨 (유사 게시물: "' + dup.title + '")' : '게시 진행'));
});
}

/**
* [4]번 유사 게시물 숫자매칭 드라이런 (2026-09-14).
* 배경: 9/11-9/12 나프타 실사례 - 두 게시물 다 "나프타 9~10월(다음달) 물량을 지난해 대비 90%
* 수준 확보"라는 동일한 핵심 사실을 담고 있었지만, 조사/어미가 달라 isSimilarToRecentPost_의
* 요약 겹침이 0.417로 임계값(0.5)에 근소하게 미달해 스킵되지 않았다(SIMILAR_POST_NUMERIC_MATCH_DESIGN.md
* 참고). 요약 겹침 임계값을 전체적으로 낮추면 진짜 다른 기사까지 스킵될 위험이 커서, 대신 "핵심
* 숫자가 실제로 같은지"를 보조 조건으로 추가한다.
*
* 텍스트에서 단위가 붙은 숫자만 "핵심 숫자"로 추출한다(화이트리스트 방식) - "1개", "2번째"처럼
* 단위 없는 맨 숫자는 추출 대상이 아니라서 오탐 걱정 없이 자동으로 걸러진다.
*/
function extractKeyNumbers_(text) {
const s = String(text || '');
const patterns = [
/\d+(?:\.\d+)?\s?%/g, // 퍼센트: 90%
/\d{1,2}\s?월/g, // 월: 9월, 10월
/\d{1,2}\s?일/g, // 일(날짜): 15일
/\d+(?:,\d{3})*(?:\.\d+)?\s?(?:달러|원|위안|엔|유로)/g, // 금액: 100달러, 1만4858달러
/\d+(?:\.\d+)?\s?(?:톤|배럴|만톤|만배럴|kt|bbl)/gi // 물동량 단위: 500톤
];
const found = new Set();
patterns.forEach(re => {
const matches = s.match(re) || [];
matches.forEach(m => found.add(m.replace(/\s+/g, '')));
});
return found;
}
// 판정 임계값 (2026-09-14, 재홍님 승인 - 우선 하드코딩, 드라이런 결과 보고 설정 시트 노출 여부 결정):
// 핵심 숫자 1개 이상 공통 + 요약 겹침(titleOverlap_) 0.35 이상이면 "숫자매칭" 감지로 본다.
const NUMERIC_MATCH_MIN_COMMON_COUNT = 1;
const NUMERIC_MATCH_SUMMARY_OVERLAP_MIN = 0.35;
/**
* recentPosts(같은 원자재코드, 비교기간 이내) 중 핵심 숫자가 위 임계값만큼 겹치는 게시물을
* 찾아 반환한다(없으면 null). isSimilarToRecentPost_와 달리 아직 드라이런 단계라 이 함수의
* 반환값은 실제 스킵(return)에는 쓰이지 않고 로그/탈락뉴스 기록에만 쓰인다.
*/
function isNumericMatchDryRun_(recentPosts, code, title, summary) {
const numsNew = extractKeyNumbers_(title + ' ' + summary);
if (numsNew.size === 0) return null;
for (const p of recentPosts) {
if (p.code !== code) continue;
const numsOld = extractKeyNumbers_((p.title || '') + ' ' + (p.summary || ''));
let common = 0;
numsNew.forEach(n => { if (numsOld.has(n)) common++; });
if (common < NUMERIC_MATCH_MIN_COMMON_COUNT) continue;
if (titleOverlap_(summary, p.summary) >= NUMERIC_MATCH_SUMMARY_OVERLAP_MIN) return p;
}
return null;
}

/**
* isNumericMatchDryRun_()의 동작을 실제 9/11-9/12 나프타 사례(및 대조군)로 검증하는 테스트
* 함수 (2026-09-14). 시트를 읽거나 쓰지 않음 - Apps Script 편집기에서 이 함수만 선택해 실행하고
* 로그를 보면 된다.
*/
function testNumericMatchDryRun() {
const recentPosts = [
{ code: 'RM071', title: '국제유가 100달러 돌파…국내 기름값에도 긴장감', summary: '산업통상부는 나프타의 9월과 10월 물량을 지난해 평균 대비 90% 수준으로 확보했다고 밝혀, 나프타 공급·수급 동향과 관련된 구체적 수치를 제시했다.' }
];
const cases = [
{ label: '실사례: 9/12 나프타 (감지 기대)', code: 'RM071', title: "유가 폭탄에 한국 경제도 '휘청'…물가 연쇄 상승 우려", summary: '다음 달 원유와 나프타 도입 물량을 지난해 대비 90% 이상 확보했다는 내용이 언급됐다.' },
{ label: '숫자 하나만 우연히 같고 나머지는 다른 기사 (감지 안 됨 기대)', code: 'RM071', title: '나프타 정기보수 돌입, 가동률 90% 유지', summary: '한 정유사가 나프타분해설비(NCC) 정기보수에 돌입하며 가동률을 90% 수준으로 유지하기로 했다.' },
{ label: '원자재코드가 다름 (감지 안 됨 기대)', code: 'RM007', title: '구리 가격 90% 반등, 10월 전망 밝아', summary: '구리 가격이 지난해 대비 90% 수준까지 반등했고 10월에도 강세가 예상된다.' }
];
cases.forEach(tc => {
const match = isNumericMatchDryRun_(recentPosts, tc.code, tc.title, tc.summary);
Logger.log('[' + tc.label + '] ' + (match ? '감지됨 (비교 대상: "' + match.title + '")' : '감지 안 됨'));
});
}

function buildSummarizePrompt_(materialName, title, description, possibleDuplicateOf) {
let prompt = "너는 MRO(산업 소모성 자재) 원자재 시황 뉴스 분석 전문가야.\n" +
"아래 기사가 산업 원자재 [" + materialName + "]의 실제 가격/시황과 관련이 있는지 먼저 판단해.\n" +
"[" + materialName + "]이라는 단어가 기사에 등장하더라도, 다른 뜻(일상 표현, 비유, 동음이의어, 무관한 산업)으로 쓰였거나 원자재 가격/시황과 무관하면 관련 없음으로 판단해.\n" +
"기사가 특정 기업의 주가·증시·주식시장 동향(상한가, 급등락, 시가총액, 투자의견 등)을 다루는 내용이면, [" + materialName + "] 언급 여부와 무관하게 관련 없음으로 판단해.\n" +
"기사 안에 [" + materialName + "]의 가격, 수급, 물량, 생산량, 수출입 등 시황과 관련된 구체적인 숫자나 퍼센트(%)가 없으면 관련 없음으로 판단해.\n" +
// 2026-10-19 (재홍님 승인): 10/19 '철' 흐름전지 기사 사례 — AI가 "철이 리튬보다 약 80배 싸다"는 비교 수치를
// 시황 수치로 보고 관련 있음을 줬고, 요약에는 스스로 "시황 수치는 없다"고 씀. 아래 두 문장으로 기준을 명확히 한다.
"기술·비교 기사(예: ○배 저렴하다, ○배 가볍다, ○배 오래간다)에 나오는 비교 수치는 시황 수치가 아니야. [" + materialName + "]의 가격, 수급, 물량, 생산량, 수출입의 변화(오름·내림·늘어남·줄어듦)를 직접 보여주는 수치만 시황 수치로 인정해.\n" +
"요약에 '시황 수치가 없다', '가격 동향을 보여주는 수치가 없다'처럼 시황 수치가 없다는 표현을 쓸 상황이면 relevant는 반드시 false로 판단해. 수치가 없다고 쓰면서 relevant를 true로 답하지 마.\n" +
// 2026-10-23 (재홍님 승인): 10/23 프로필렌(여수 수출액 -42%)·PP(중국 PP 수출량 +58.2%) 사례 — 가격 이야기 없이
// 수출입 금액·물량 통계만 있는 기사가 시황으로 게시됨. 수출입 숫자는 가격·공급 부족/과잉과 연결될 때만 시황 수치로 본다.
"수출액·수입액·수출량·수입량 같은 수출입 통계만 있고, 그 변화가 [" + materialName + "]의 가격(오름·내림)이나 공급 부족·과잉에 미친 영향이 기사에 없으면 관련 없음으로 판단해. 수출입 숫자는 [" + materialName + "]의 가격이나 공급 부족·과잉과 연결해 설명될 때만 시황 수치로 인정해.\n" +
"기사 제목이나 전체 논조가 특정 방향(상승/하락)을 암시하더라도, 개별 원자재의 수치는 정반대 방향일 수 있어. 예를 들어 \"수입물가 전체 하락\" 기사 안에서도 특정 품목만 상승했다고 나올 수 있으니, 반드시 [" + materialName + "] 바로 옆에 명시된 숫자와 방향(상승/하락/%)만 근거로 판단하고, 기사 제목이나 전체 톤에 맞춰 방향을 추측하지 마.\n" +
"관련 있으면 반드시 [" + materialName + "]의 가격/수급/물량/생산량 등 시황 동향을 나타내는 구체적인 숫자나 퍼센트(%)를 포함해 2문장 이내 한국어로 중심 요약하고(주가·기업 실적 등 원자재와 무관한 내용은 요약에서 제외), 관련 없으면 요약은 빈 문자열로 둬.\n" +
// 2026-11-11 (재홍님 승인, 시황 뉴스 기준 B단계 — 11/11 A단계 시험에서 B안 4건×3회 모두 의도대로): 알루미늄 롯데칠성 실적 기사
// 사례 — 요약이 "LME 알루미늄 가격은…"으로 시작해 "흑자전환할 전망"으로 끝나 원자재가 흑자전환하는 것처럼 읽힘.
"기업 실적 기사에서 [" + materialName + "]의 가격 변화 수치(오름·내림 금액이나 %) 없이 원가 부담만 언급하면, 관련 있음으로 판단하더라도 relevanceScore는 최대 2로 줘. [" + materialName + "]의 가격 변화 수치가 있으면 이 제한에 해당하지 않아.\n" +
"요약의 주어는 [" + materialName + "] 시황이어야 해. 기업 실적 문장을 요약에 쓰지 말고, 기업을 꼭 언급해야 하면 기업 이름을 생략하지 마.\n" +
"여러 기사의 제목이나 한 줄 소식을 모아 놓은 뉴스 모음·브리핑 기사(예: '○○뉴스 11월9일(월)', '오늘의 주요 뉴스')면 관련 없음으로 판단해.\n" +
// 2026-11-30 (재홍님 승인, testNewsScore1130b 시험 — 철 단가 기사 4→5·물량 기사 4→3~4, 국제 기준가격 9건 모두 4~5 유지, 브라질 생산자물가 최대 3):
// 11/26 철 사례 — 철근 수요 물량 기사가 철스크랩 단가(톤당 49만4000원, 21% 상승) 기사를 이김. 점수 기준을 구체적으로, 특정 나라 안 통계만 있는 기사는 최대 3(후순위, A안).
"관련 있으면 이 기사가 [" + materialName + "]의 시황(가격/수급) 변화를 얼마나 구체적이고 직접적으로 반영하는지 아래 기준으로 1~5 정수를 relevanceScore에 담고, 관련 없으면 relevanceScore는 0으로 둬.\n" +
"- 5: [" + materialName + "]의 단가 금액(원·달러 / 톤·kg·리터 등)과 그 오름·내림 폭(금액이나 %)이 함께 있음. 예: \"톤당 49만4000원, 전년 대비 21% 상승\"\n" +
"- 4: [" + materialName + "]의 단가 금액이나 가격 오름·내림 폭(%) 중 하나만 있음\n" +
"- 3 이하: 수요·생산·판매 같은 물량 수치가 중심이고 [" + materialName + "]의 가격은 흐릿하게만 나옴(무엇의 가격인지, 어디 기준인지 불분명한 경우 포함)\n" +
"특정 나라 안에서만 쓰이는 통계·시세(예: 브라질 생산자물가, 중국 내수 판매가, 미국 소비자물가)만 있고 우리나라에 미치는 영향(수입 단가, 국내 가격, 국내 공급)이 기사에 없으면 relevanceScore는 최대 3으로 줘(다른 규칙에서 더 낮은 최대 점수가 정해져 있으면 그 점수). " +
"LME·COMEX·상하이선물거래소(SHFE) 시세, 브렌트·WTI 유가, 사우디 아람코 LPG 계약가격(CP), 국제 펄프 가격(NBSK·BHKP), 수입 단가·수입물가처럼 세계 기준이 되는 국제 가격은 이 제한에 해당하지 않아.\n" +
// 2026-10-23: 수출입 금액·물량 중심이고 가격 변화 수치가 없는 기사는 관련 있음이어도 최대 2점 → 설정 '시황게시최소점수'(기본 3) 미만이라 '점수미달'로 탈락.
"기사의 중심이 수출입 금액·물량(수출액·수입액·수출량·수입량)이고 [" + materialName + "]의 가격 변화 수치(오름·내림 금액이나 %)가 없으면, 공급 영향이 함께 적혀 있어 관련 있음으로 판단하더라도 relevanceScore는 최대 2로 줘. [" + materialName + "]의 가격 변화 수치가 있거나 수출입 단가(가격)의 오름·내림을 다루면 이 제한에 해당하지 않아.\n" +
// 2026-10-23: PP 요약이 원문의 '중국' 수출량을 출처 국가 없이 써서 우리나라 수치처럼 보였던 사례.
"기사의 수치가 어느 나라(예: 중국, 미국) 통계인지 기사에 적혀 있으면 요약에도 그 나라를 반드시 밝혀. 다른 나라의 수출입·생산 통계를 우리나라 수치처럼 쓰지 마.\n" +
// 2026-08-18: 원문 기사(특히 중국發 시황을 다루는 기사)에 중국어 인용구/통계가 섞여 있으면 AI가
// 요약을 중국어로 답하는 사고가 실제로 발생했다. summary는 반드시 한국어로만 작성하도록 별도
// 문장으로 강하게 명시해, 다른 판단 규칙들 사이에 묻혀 지시 강도가 약해지지 않게 한다.
"summary는 반드시 한국어(한글)로만 작성해. 기사 원문에 중국어/한자/일본어 등 외국어 인용구나 통계가 있어도 summary에는 그 외국어를 그대로 옮기지 말고 한국어로 바꿔서 써. summary에 한자, 중국어, 일본어, 그 밖의 외국어 문자를 절대 섞지 마.\n";
if (possibleDuplicateOf) {
// v24: 사전 필터(titleOverlap_)에서 애매하게 겹친 기존 게시물 참고 정보. 핵심 사실관계가
// 같으면 문구가 달라도 중복으로 판단하도록 AI에게 명시적으로 안내한다.
prompt += "\n[참고] 아래와 사실상 같은 사건(같은 발표/같은 통계/같은 보도자료)을 다른 표현으로 다시 보도한 기사일 수 있어. 핵심 사실관계(수치, 발표 주체, 사건)가 같다면 문구가 달라도 이미 게시된 것으로 보고 관련 없음(false)으로 판단해. 핵심 사실이 다르면(예: 다른 시점, 다른 수치, 다른 사건) 정상적으로 판단해.\n" +
"[이미 게시된 유사 기사 제목] " + possibleDuplicateOf.title + "\n" +
"[이미 게시된 유사 기사 요약] " + possibleDuplicateOf.summary + "\n";
}
prompt += "\n반드시 아래 JSON 형식으로만 응답해. 다른 텍스트나 코드블록 표시는 붙이지 마.\n" +
'{"relevant": true 또는 false, "summary": "요약 또는 빈 문자열", "relevanceScore": 관련 있으면 1~5 정수, 관련 없으면 0}\n\n' +
"[제목]\n" + title + "\n\n" +
"[본문 일부]\n" + description;
return prompt;
}

/**
* 2026-10-19: 요약 자기모순 판정(순수 함수). 아래 두 조건이 모두 맞을 때만 참.
*  ① "수치가 없다"는 취지의 표현이 있음: '수치·숫자·데이터' 뒤 한 문장 안 12자 이내에
*     '없다·없는·없었·없음·없이·제시되지 않·나오지 않·언급되지 않·확인되지 않·드러나지 않'
*  ② 실제 변화 수치가 하나도 없음: 숫자 바로 뒤(단위 포함 10자 이내)에 '상승·하락·인상·인하·증가·감소·
*     급등·급락·반등·올랐·내렸·늘었·줄었' 같은 변화 표현이 없음
* ②를 둔 이유(10/19 시트 전수 확인): "알루미늄 가격이 0.5% 하락했다 … 수급 수치는 제시되지 않았다"처럼
* 가격 변화 수치가 있는 정상 요약까지 막지 않기 위해서. 예) 철 흐름전지("80배 낮다 … 시황 수치는 없다") → 참.
*/
function isSelfContradictorySummary_(summary) {
const s = String(summary || '');
if (!s) return false;
const saysNoFigure = /(수치|숫자|데이터)[^.!?\n]{0,12}?(없[다는었음]|없이|제시되지 않|나오지 않|언급되지 않|확인되지 않|드러나지 않)/.test(s);
if (!saysNoFigure) return false;
const hasChangeFigure = /\d[\d,.]*[^.!?\n\d]{0,10}?(상승|하락|인상|인하|증가|감소|급등|급락|반등|올랐|내렸|늘었|줄었|올라|내려|늘어|줄어)/.test(s);
return !hasChangeFigure;
}

/**
* summary에 한국어(한글)/숫자/영문/공백/시황 요약에 흔히 쓰이는 기호 외의 문자(한자·중국어·
* 일본어 등 비허용 언어)가 섞여 있는지 검사. 빈 문자열(관련 없음)은 항상 통과시킨다.
* 2026-08-18: '중국어 AI 요약' 버그(원문에 중국어 인용구가 있으면 AI가 요약 전체를 중국어로
* 답한 사고) 재발 방지용. 한자(중국어 간체/번체와 동일한 CJK 유니코드 영역)는 이 시스템의
* 정상적인 한국어 시황 요약에는 쓰이지 않으므로, 화이트리스트에 없는 문자가 하나라도 있으면
* 실패로 처리한다(= 사실상 한자/외국어 비율 0% 기준).
*/
function isSummaryLanguageSafe_(summary) {
if (!summary) return true; // 관련 없음(빈 문자열)은 항상 통과
const allowedPattern = /^[가-힣ㄱ-ㅎㅏ-ㅣ0-9a-zA-Z\s.,%()\-\/~!?:'"·+&℃°㈜]+$/;
return allowedPattern.test(summary);
}

/**
* AI 응답 텍스트를 파싱해 { relevant, summary } 형태로 반환. 파싱 실패/무응답 시 안전한 폴백.
*/
function parseSummarizeResult_(text, title) {
if (!text) {
console.error('parseSummarizeResult_: AI 응답 없음 - relevant:false 처리(재시도 대상). title=' + title);
return { relevant: false, summary: '', relevanceScore: null, aiFailed: true };
}
try {
const cleaned = text.replace(/```json|```/g, '').trim();
const parsed = JSON.parse(cleaned);
// 2026-08-18: relevanceScore는 원자재별 시황게시물 N건 출력 시 "AI가 판단한 시황 중요도" 기준으로
// 정렬하기 위한 값. 1~5 정수가 아니면(누락/범위 밖/파싱 이상) null로 처리해, collectMarketNews()의
// 정렬 비교 로직에서 발행일(pubDate) 최신순 폴백이 적용되도록 한다.
const rawScore = Number(parsed.relevanceScore);
const relevanceScore = (Number.isInteger(rawScore) && rawScore >= 1 && rawScore <= 5) ? rawScore : null;
const summary = parsed.summary ? parsed.summary.trim() : '';
// 2026-08-18: '중국어 AI 요약' 버그 방지 - summary에 한자/중국어/일본어 등 비허용 문자가
// 섞여 있으면 aiFailed:true로 처리해, 기존 AI 실패 재시도 큐(3시간 후 1회 재시도 -> 그래도
// 실패하면 포기하고 수집로그에만 기록) 흐름을 그대로 재사용한다. 뉴스 수집/게시/중복방지
// 로직은 건드리지 않는다.
if (parsed.relevant === true && !isSummaryLanguageSafe_(summary)) {
console.error('parseSummarizeResult_: summary에 비허용 언어(한자/외국어) 감지 - relevant:false 처리(재시도 대상). title=' + title + ', summary=' + summary);
return { relevant: false, summary: '', relevanceScore: null, aiFailed: true };
}
// 2026-10-19 (재홍님 승인): 자기모순 감지 — relevant:true인데 요약이 스스로 "시황 수치가 없다"고 하면
// 관련 없음으로 처리한다(재시도하지 않음: 같은 기사는 다시 물어도 같은 판단일 가능성이 높아 AI 비용만 듦).
// contradiction:true 표시를 달아 collectMarketNews가 탈락뉴스('자기모순')에 남기게 한다.
if (parsed.relevant === true && isSelfContradictorySummary_(summary)) {
console.error('parseSummarizeResult_: 요약 자기모순(관련 있음인데 시황 수치 없다고 씀) - relevant:false 처리. title=' + title + ', summary=' + summary);
return { relevant: false, summary: summary, relevanceScore: relevanceScore, aiFailed: false, contradiction: true };
}
return {
relevant: parsed.relevant === true,
summary: summary,
relevanceScore: relevanceScore,
aiFailed: false
};
} catch (err) {
console.error('parseSummarizeResult_: 파싱 실패 - relevant:false 처리(재시도 대상). title=' + title);
return { relevant: false, summary: '', relevanceScore: null, aiFailed: true };
}
}

/**
* 2026-08-18: '중국어 AI 요약' 버그 수정 확인용 수동 테스트. 실제 API를 호출하지 않고, AI가 중국어로
* 답했다고 가정한 가짜 응답과 정상 한국어 응답을 실제 배포된 parseSummarizeResult_()에 그대로 넣어
* 결과를 로그로 확인한다. 실행 후 "실행 로그"에서 두 결과가 기대한 대로 나오는지 확인하면 됨.
* (기존 testSuggestDebug2()와 같은 목적의 수동 디버그 함수 - 트리거/자동실행에는 사용되지 않음)
*/
function testSummaryLanguageFilter() {
const chineseCase = JSON.stringify({ relevant: true, summary: '国际铜价创历史新高，市场需求持续增长。', relevanceScore: 5 });
const koreanCase = JSON.stringify({ relevant: true, summary: '국제 구리 가격이 사상 최고치를 기록하며 전월 대비 3.2% 상승했다.', relevanceScore: 5 });

const r1 = parseSummarizeResult_(chineseCase, '[테스트] 중국어로 답한 경우');
Logger.log('[테스트1: 중국어 요약] aiFailed=' + r1.aiFailed + ', relevant=' + r1.relevant + ', summary="' + r1.summary + '" (기대값: aiFailed=true, summary="" → 게시되지 않고 재시도 대상으로 걸러져야 함)');

const r2 = parseSummarizeResult_(koreanCase, '[테스트] 정상 한국어로 답한 경우');
Logger.log('[테스트2: 정상 한국어 요약] aiFailed=' + r2.aiFailed + ', relevant=' + r2.relevant + ', summary="' + r2.summary + '" (기대값: aiFailed=false, summary가 그대로 채워져야 함 → 정상 게시)');

if (r1.aiFailed === true && r1.summary === '' && r2.aiFailed === false && r2.summary.length > 0) {
Logger.log('결과: 통과 - 중국어 요약은 걸러지고, 정상 한국어 요약은 그대로 통과함.');
} else {
Logger.log('결과: 실패!! 기대값과 다름 - 코드를 다시 확인해야 함.');
}
}

/**
* 2026-11-11 뉴스 모음·브리핑 기사 제목인지(순수 함수). A단계(시험)에서 만들고, B단계부터 collectMarketNews 2단계 사전 배제에서 부른다.
* 11/11 철 사례 "페로타임즈 손바닥뉴스 11월9일(월)" — 여러 소식을 한 줄씩 모은 기사라 원문에 요약 내용이 따로 없음.
* 판정(좁힌 안): ① 제목 맨 끝이 날짜+요일 괄호("11월9일(월)") ② 모음 기사에만 쓰는 낱말.
*/
const DIGEST_TITLE_WORDS_ = ['손바닥뉴스', '모닝브리핑', '모닝 브리핑', '뉴스 모음', '뉴스모음', '뉴스 다이제스트'];
function isDigestNewsTitle_(title) {
const t = String(title || '');
if (/\d{1,2}\s*월\s*\d{1,2}\s*일\s*\(\s*[월화수목금토일]\s*\)\s*$/.test(t)) return true;
return DIGEST_TITLE_WORDS_.some(function (w) { return t.indexOf(w) >= 0; });
}
// 2026-11-11 A단계 시험(읽기만 — 시트에 쓰지 않음): 시황게시물·탈락뉴스·수집로그의 1행(머리글)과 행 수,
// 시황게시물·탈락뉴스 제목(D열) 중 isDigestNewsTitle_에 걸리는 제목만 로그로 보여준다.
function testDigestTitleScan() {
const t0 = new Date().getTime();
const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
['시황게시물', '탈락뉴스', '수집로그'].forEach(function (name) {
const sh = ss.getSheetByName(name);
if (!sh) { Logger.log(name + ': 시트 없음'); return; }
const v = sh.getDataRange().getValues();
Logger.log(name + ' 머리글: ' + JSON.stringify(v[0]) + ' / 행 ' + (v.length - 1) + '개');
if (name === '수집로그') return;
const hit = v.slice(1).map(function (r) { return String(r[3] || ''); }).filter(isDigestNewsTitle_);
Logger.log(name + ' 제목 중 걸림 ' + hit.length + '건' + (hit.length ? ':\n - ' + hit.join('\n - ') : ''));
});
Logger.log('소요 ' + ((new Date().getTime() - t0) / 1000) + '초');
}
// 2026-11-11 A단계 시험(시트 쓰기 없음): 지시문 A안·B안을 시험 안에서만 끼워 넣어 같은 기사를 3회씩 AI에 보낸다(운영 지시문은 그대로).
// 실제 2건은 시황게시물에서 제목·링크를 찾아 네이버 뉴스 검색을 1번씩 다시 해, 같은 링크의 짧은 본문(수집 때 AI가 받은 것과 같은 종류)을 쓴다.
// 호출: 네이버 2회(실제 2건) + AI 24회(4건 × 2안 × 3회, callAIBatch_ 한 번에).
// 실제 기사를 못 찾으면 그 건은 빼고(로그에 남김) 찾은 건과 시험용 글만 시험한다.
// 다른 기사로 재시험하려면 아래 상수에 시황게시물 D열 제목을 그대로(또는 제목 일부) 넣고 다시 실행 — 비워 두면 기본 낱말('롯데칠성'·'손바닥뉴스')로 찾는다.
const TEST1111_REAL_TITLES_ = { '알루미늄': '', '철': '' };
function testNewsRule1111() {
if (buildSummarizePrompt_('철', '', '').indexOf('기업 실적 기사에서 [철]의 가격 변화 수치') >= 0) throw new Error('A단계 전용 시험: 운영 지시문에 B단계 문장이 이미 있어 다시 넣으면 두 번 들어감 — B단계 확인은 testNewsRule1111b를 실행하세요'); // 2026-11-11 B단계 반영 뒤 재실행 방지
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const posts = ss.getSheetByName('시황게시물').getDataRange().getValues().slice(1);
let missing = 0;
const real = function (label, m, word) {
const want = String(TEST1111_REAL_TITLES_[m] || '').trim() || word;
const row = posts.filter(function (r) { return String(r[3]).indexOf(want) >= 0; }).pop();
if (!row) { missing++; Logger.log(label + ': 시황게시물에서 "' + want + '" 제목을 못 찾음 — 이 건은 빼고 진행'); return null; }
const res = UrlFetchApp.fetch('https://openapi.naver.com/v1/search/news.json?query=' + encodeURIComponent(String(row[3])) + '&display=30&sort=sim', {
headers: { 'X-Naver-Client-Id': props.getProperty('NAVER_CLIENT_ID'), 'X-Naver-Client-Secret': props.getProperty('NAVER_CLIENT_SECRET') }, muteHttpExceptions: true });
const items = res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).items || []) : [];
const it = items.filter(function (x) { return x.link === row[5]; })[0];
if (!it) { missing++; Logger.log(label + ': 네이버 재검색에서 같은 링크를 못 찾음(HTTP ' + res.getResponseCode() + ', ' + items.length + '건) — 이 건은 빼고 진행'); return null; }
const desc = decodeHtmlEntities_(it.description.replace(/<[^>]+>/g, ''));
Logger.log(label + ' 입력 — 제목: ' + row[3] + ' / 짧은 본문: ' + desc + ' / 지금 게시 요약: ' + row[4]);
return { label: label, m: m, title: String(row[3]), desc: desc };
};
const cases = [
real('알루미늄(실제)', '알루미늄', '롯데칠성'),
real('철(실제)', '철', '손바닥뉴스'),
{ label: '포스코형(시험용 글, 가격 수치 있음)', m: '철광석', title: '포스코, 3분기 영업이익 증가…철광석 가격 하락 영향',
desc: '포스코의 3분기 영업이익이 전 분기보다 늘었다. 원료인 철광석 가격이 톤당 105달러로 석 달 새 12% 하락하면서 원가 부담이 줄어든 영향이다.' },
{ label: '현대제철형(시험용 글, 수치 없이 원가 부담)', m: '원료탄', title: '현대제철, 원료탄 가격 상승으로 마진 축소',
desc: '현대제철의 3분기 영업이익이 1,200억원으로 전년 대비 30% 줄었다. 원료탄 가격 부담이 커지면서 마진이 축소됐다고 회사는 설명했다.' }
].filter(Boolean);
Logger.log('실제 기사: 2건 중 ' + (2 - missing) + '건 찾음' + (missing === 2 ? ' — 실제 2건 미발견, 시험용 2건만 시험' : (missing ? ' — ' + missing + '건 미발견' : '')));
const ANCHOR = '관련 없으면 요약은 빈 문자열로 둬.\n';
const SUBJECT = '요약의 주어는 [M] 시황이어야 해. 기업 실적 문장을 요약에 쓰지 말고, 기업을 꼭 언급해야 하면 기업 이름을 생략하지 마.\n';
const DIGEST = "여러 기사의 제목이나 한 줄 소식을 모아 놓은 뉴스 모음·브리핑 기사(예: '○○뉴스 11월9일(월)', '오늘의 주요 뉴스')면 관련 없음으로 판단해.\n";
const V = {
A: '기사의 중심이 특정 기업의 실적(매출·영업이익·흑자/적자 전환·실적 전망)이고 [M]은 그 기업의 원가 요인으로만 나오면, 관련 있음으로 판단하더라도 relevanceScore는 최대 2로 줘.\n' + SUBJECT + DIGEST,
B: '기업 실적 기사에서 [M]의 가격 변화 수치(오름·내림 금액이나 %) 없이 원가 부담만 언급하면, 관련 있음으로 판단하더라도 relevanceScore는 최대 2로 줘. [M]의 가격 변화 수치가 있으면 이 제한에 해당하지 않아.\n' + SUBJECT + DIGEST
};
const jobs = [], prompts = [];
cases.forEach(function (c) {
['A', 'B'].forEach(function (v) {
const base = buildSummarizePrompt_(c.m, c.title, c.desc);
if (base.indexOf(ANCHOR) < 0) throw new Error('지시문 기준 문장을 못 찾음');
const p = base.replace(ANCHOR, ANCHOR + V[v].split('[M]').join('[' + c.m + ']'));
for (let k = 0; k < 3; k++) { jobs.push({ c: c, v: v }); prompts.push(p); }
});
});
const out = callAIBatch_(prompts, new Date().getTime() + 240000);
const agg = {};
out.texts.forEach(function (text, i) {
const j = jobs[i], key = j.c.label + ' | ' + j.v + '안';
const r = parseSummarizeResult_(text, j.c.title);
const first = !agg[key];
(agg[key] = agg[key] || []).push((r.relevant ? 'Y' : 'N') + '/' + (r.relevanceScore === null ? '-' : r.relevanceScore) + (r.relevant && r.relevanceScore >= 3 ? '/게시' : '/안게시') + (first && r.summary ? ' 「' + r.summary + '」' : ''));
});
Object.keys(agg).forEach(function (k) { Logger.log(k + ' → ' + agg[k].join('  ||  ')); });
Logger.log('AI ' + out.processedCount + '/' + prompts.length + '건 처리, 제목 필터: 손바닥뉴스→' + isDigestNewsTitle_('페로타임즈 손바닥뉴스 11월9일(월)') + ', "12월 5일(금) 발표 예정"→' + isDigestNewsTitle_('철강 감산 12월 5일(금) 발표 예정'));
}

// 2026-11-11 B단계 시험(시트 쓰기 없음): 처음 문제였던 알루미늄 '흑자전환' 기사로 B단계 지시문(운영 buildSummarizePrompt_ 그대로)을 3회 확인한다.
// 시황게시물에서 제목(D열) 또는 요약(E열)에 '흑자전환'이 들어간 행을 찾아(알루미늄 행 우선, 가장 아래 행) 네이버 뉴스 검색을 1번 다시 해
// 같은 링크의 짧은 본문을 쓴다. 행이나 링크를 못 찾으면 재홍님 캡처 문구 그대로 시험용 글로 재현한다. (TEST1111_REAL_TITLES_는 쓰지 않음)
// 호출: 네이버 최대 1회 + AI 3회(callAIBatch_ 한 번에).
function testNewsRule1111b() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rows = ss.getSheetByName('시황게시물').getDataRange().getValues().slice(1)
.filter(function (r) { return (String(r[3]) + ' ' + String(r[4])).indexOf('흑자전환') >= 0; });
Logger.log('시황게시물에서 제목·요약에 "흑자전환"이 들어간 행: ' + rows.length + '건' + (rows.length ? ':\n - ' + rows.map(function (r) { return r[2] + ' | ' + r[3]; }).join('\n - ') : ''));
const row = rows.filter(function (r) { return String(r[2]) === '알루미늄'; }).pop() || rows.pop();
let c = null;
if (row) {
const res = UrlFetchApp.fetch('https://openapi.naver.com/v1/search/news.json?query=' + encodeURIComponent(String(row[3])) + '&display=30&sort=sim', {
headers: { 'X-Naver-Client-Id': props.getProperty('NAVER_CLIENT_ID'), 'X-Naver-Client-Secret': props.getProperty('NAVER_CLIENT_SECRET') }, muteHttpExceptions: true });
const items = res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).items || []) : [];
const it = items.filter(function (x) { return x.link === row[5]; })[0];
if (it) {
c = { label: row[2] + '(실제)', m: String(row[2]), title: String(row[3]), desc: decodeHtmlEntities_(it.description.replace(/<[^>]+>/g, '')) };
Logger.log(c.label + ' 입력 — 제목: ' + c.title + ' / 짧은 본문: ' + c.desc + ' / 지금 게시 요약: ' + row[4]);
} else {
Logger.log('네이버 재검색에서 같은 링크를 못 찾음(HTTP ' + res.getResponseCode() + ', ' + items.length + '건) — 시험용 글로 재현');
}
}
if (!c) {
c = { label: '알루미늄(시험용 글, 캡처 문구 재현)', m: '알루미늄', title: '(시험용 제목) 롯데칠성 4분기 실적 전망',
desc: 'LME 알루미늄 가격은 6월 고점 대비 19.1% 하락했고, 원화 강세까지 더해져 4분기 연결 영업이익이 240억원으로 흑자전환할 전망이라고 분석했다.' };
Logger.log(c.label + ' 입력 — 제목: ' + c.title + ' / 짧은 본문: ' + c.desc);
}
const p = buildSummarizePrompt_(c.m, c.title, c.desc);
if (p.indexOf('기업 실적 기사에서 [' + c.m + ']의 가격 변화 수치') < 0) throw new Error('운영 지시문에 B단계 문장이 없음 — 저장(Ctrl+S)을 확인하세요');
const minScore = getSettings_().minPostScore;
const out = callAIBatch_([p, p, p], new Date().getTime() + 240000);
out.texts.forEach(function (text, i) {
const r = parseSummarizeResult_(text, c.title);
const post = r.relevant && (r.relevanceScore === null || r.relevanceScore >= minScore);
const sm = String(r.summary || '');
// 판정 보조(사람이 최종 판정): 흑자전환 문장 / 롯데칠성 언급 / 요약에 숫자(가격 변화 수치) — 확인 2(점수 3 이상인데 요약에 수치 없음) 감시용
Logger.log((i + 1) + '회: ' + (r.relevant ? 'Y' : 'N') + '/' + (r.relevanceScore === null ? '-' : r.relevanceScore) + '/' + (post ? '게시' : '안게시') +
' [흑자전환 ' + (sm.indexOf('흑자') >= 0 ? '있음' : '없음') + ' · 롯데칠성 ' + (sm.indexOf('롯데칠성') >= 0 ? '있음' : '없음') + ' · 요약 수치 ' + (/[0-9]/.test(sm) ? '있음' : '없음') + ']' +
(sm ? ' 「' + sm + '」' : ''));
});
Logger.log('AI ' + out.processedCount + '/3건 처리, 게시 최소 점수 ' + minScore + ', 지시문: 운영 buildSummarizePrompt_ 그대로');
}

// 2026-11-30 시험(시트 쓰기 없음, 편집기에서 직접 실행): 시황 점수 기준을 구체적으로 — 지금 운영 지시문 vs 새 기준 문장 비교.
// 새 기준: 5 = 단가 금액 + 오름·내림 폭 / 4 = 둘 중 하나 / 3 이하 = 물량 중심·가격 흐릿 / 특정 나라 안 통계만 있고 국내 영향 없음 = 최대 3(A안).
// 대상: ① 11/26 철 선정 기사·탈락 기사 ② 11/30 펄프 브라질 생산자물가 기사 ③ 시트(시황게시물·탈락뉴스)에서 국제 기준가격 기사(LME·COMEX·아람코 등) 최근 6건.
// 입력: 링크로 시트 행을 찾고 네이버 뉴스 재검색으로 같은 링크의 짧은 본문을 씀. 못 찾으면 저장된 요약을 본문 대신 씀(로그에 표시).
// 호출: 네이버 최대 9회 + AI (대상 수 × 2기준 × 2회) — callAIBatch_ 한 번에.
const TEST1130_OLD_SCORE_LINE_ = '관련 있으면 이 기사가 [M]의 시황(가격/수급) 변화를 얼마나 구체적이고 직접적으로 반영하는지 1(약함)~5(매우 강함) 정수로 평가해 relevanceScore에 담고, 관련 없으면 relevanceScore는 0으로 둬.\n';
const TEST1130_NEW_SCORE_LINES_ = '관련 있으면 이 기사가 [M]의 시황(가격/수급) 변화를 얼마나 구체적이고 직접적으로 반영하는지 아래 기준으로 1~5 정수를 relevanceScore에 담고, 관련 없으면 relevanceScore는 0으로 둬.\n' +
'- 5: [M]의 단가 금액(원·달러 / 톤·kg·리터 등)과 그 오름·내림 폭(금액이나 %)이 함께 있음. 예: "톤당 49만4000원, 전년 대비 21% 상승"\n' +
'- 4: [M]의 단가 금액이나 가격 오름·내림 폭(%) 중 하나만 있음\n' +
'- 3 이하: 수요·생산·판매 같은 물량 수치가 중심이고 [M]의 가격은 흐릿하게만 나옴(무엇의 가격인지, 어디 기준인지 불분명한 경우 포함)\n' +
'특정 나라 안에서만 쓰이는 통계·시세(예: 브라질 생산자물가, 중국 내수 판매가, 미국 소비자물가)만 있고 우리나라에 미치는 영향(수입 단가, 국내 가격, 국내 공급)이 기사에 없으면 relevanceScore는 최대 3으로 줘(다른 규칙에서 더 낮은 최대 점수가 정해져 있으면 그 점수). ' +
'LME·COMEX·상하이선물거래소(SHFE) 시세, 브렌트·WTI 유가, 사우디 아람코 LPG 계약가격(CP), 국제 펄프 가격(NBSK·BHKP), 수입 단가·수입물가처럼 세계 기준이 되는 국제 가격은 이 제한에 해당하지 않아.\n';
function testNewsScore1130() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const posts = ss.getSheetByName('시황게시물').getDataRange().getValues().slice(1);   // C 원자재명 D 제목 E 요약 F 링크
const rej = ss.getSheetByName('탈락뉴스').getDataRange().getValues().slice(1);       // C 원자재명 D 제목 E 요약 F 점수 G 링크 H 사유
const rows = posts.map(function (r) { return { src: '게시', m: String(r[2]), title: String(r[3]), sum: String(r[4]), link: String(r[5]) }; })
.concat(rej.map(function (r) { return { src: '탈락(' + r[7] + ',' + r[5] + '점)', m: String(r[2]), title: String(r[3]), sum: String(r[4]), link: String(r[6]) }; }));
const byLink = function (part) { return rows.filter(function (x) { return x.link.indexOf(part) >= 0; }).pop(); };
const picked = [];
const add = function (label, row) { if (!row) { Logger.log(label + ': 시트에서 못 찾음 — 빼고 진행'); return; } if (picked.some(function (p) { return p.row.link === row.link; })) return; picked.push({ label: label, row: row }); };
add('철 11/26 선정(물량 중심)', byLink('straightnews.co.kr/news/articleView.html?idxno=316198'));
add('철 11/26 탈락(단가+%)', byLink('mdtoday.co.kr/news/articleView.html?idxno=627634'));
add('펄프 11/30 브라질 생산자물가', rows.filter(function (x) { return x.m === '펄프' && (x.title + x.sum).indexOf('브라질') >= 0; }).pop());
const INTL = /LME|런던금속|COMEX|뉴욕상품|상하이선물|SHFE|아람코|브렌트|WTI|NBSK|BHKP|국제 (구리|알루미늄|니켈|아연|펄프|유가|LPG)|수입물가|수입 단가/;
rows.filter(function (x) { return INTL.test(x.sum); }).slice(-6).forEach(function (x) { add('국제 기준가격 · ' + x.m + ' · ' + x.src, x); });
const cases = picked.map(function (p) {
const r = p.row;
let desc = '', how = '저장 요약을 본문 대신';
try {
const res = UrlFetchApp.fetch('https://openapi.naver.com/v1/search/news.json?query=' + encodeURIComponent(r.title) + '&display=30&sort=sim', {
headers: { 'X-Naver-Client-Id': props.getProperty('NAVER_CLIENT_ID'), 'X-Naver-Client-Secret': props.getProperty('NAVER_CLIENT_SECRET') }, muteHttpExceptions: true });
const items = res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).items || []) : [];
const it = items.filter(function (x) { return x.link === r.link || x.originallink === r.link; })[0];
if (it) { desc = decodeHtmlEntities_(it.description.replace(/<[^>]+>/g, '')); how = '네이버 짧은 본문'; }
} catch (e) { Logger.log(p.label + ': 네이버 재검색 오류 ' + e); }
if (!desc) desc = r.sum;
Logger.log(p.label + ' 입력(' + how + ') — 제목: ' + r.title + ' / 본문: ' + desc);
return { label: p.label, m: r.m, title: r.title, desc: desc };
});
const jobs = [], prompts = [];
cases.forEach(function (c) {
const base = buildSummarizePrompt_(c.m, c.title, c.desc);
const oldLine = TEST1130_OLD_SCORE_LINE_.split('[M]').join('[' + c.m + ']');
if (base.indexOf(oldLine) < 0) throw new Error('운영 지시문에서 점수 기준 문장을 못 찾음');
const V = { '지금': base, '새 기준': base.replace(oldLine, TEST1130_NEW_SCORE_LINES_.split('[M]').join('[' + c.m + ']')) };
Object.keys(V).forEach(function (v) { for (let k = 0; k < 2; k++) { jobs.push({ c: c, v: v }); prompts.push(V[v]); } });
});
const minScore = getSettings_().minPostScore;
const out = callAIBatch_(prompts, new Date().getTime() + 240000);
const agg = {};
out.texts.forEach(function (text, i) {
const j = jobs[i], key = j.c.label + ' | ' + j.v;
const r = parseSummarizeResult_(text, j.c.title);
const first = !agg[key];
(agg[key] = agg[key] || []).push((r.relevant ? 'Y' : 'N') + '/' + (r.relevanceScore === null ? '-' : r.relevanceScore) + (r.relevant && (r.relevanceScore === null || r.relevanceScore >= minScore) ? '/게시후보' : '/탈락') + (first && r.summary ? ' 「' + r.summary + '」' : ''));
});
Object.keys(agg).forEach(function (k) { Logger.log(k + ' → ' + agg[k].join('  ||  ')); });
Logger.log('AI ' + out.processedCount + '/' + prompts.length + '건 처리, 대상 ' + cases.length + '건, 게시 최소 점수 ' + minScore + ' (시트 쓰기 없음)');
}

// 2026-11-30 시험 b(시트 쓰기 없음, 편집기에서 직접 실행): testNewsScore1130 고친 판.
// 고친 점: ① 본문 = 시트에 저장된 AI 요약(수집 때 AI가 본 숫자가 들어 있음). 제목 재검색은 기사 첫머리만 와서 숫자가 빠졌음 — 네이버 검색 안 함
//          ② 기사마다 번호를 붙여 같은 이름끼리 결과가 섞이지 않게
// 대상·기준 문장은 testNewsScore1130과 같음(TEST1130_OLD_SCORE_LINE_ / TEST1130_NEW_SCORE_LINES_). 호출: AI (대상 수 × 2기준 × 2회).
function testNewsScore1130b() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const posts = ss.getSheetByName('시황게시물').getDataRange().getValues().slice(1);   // C 원자재명 D 제목 E 요약 F 링크
const rej = ss.getSheetByName('탈락뉴스').getDataRange().getValues().slice(1);       // C 원자재명 D 제목 E 요약 F 점수 G 링크 H 사유
const rows = posts.map(function (r) { return { src: '게시', m: String(r[2]), title: String(r[3]), sum: String(r[4]), link: String(r[5]) }; })
.concat(rej.map(function (r) { return { src: '탈락(' + r[7] + ',' + r[5] + '점)', m: String(r[2]), title: String(r[3]), sum: String(r[4]), link: String(r[6]) }; }));
const byLink = function (part) { return rows.filter(function (x) { return x.link.indexOf(part) >= 0; }).pop(); };
const picked = [];
const add = function (label, row) { if (!row) { Logger.log(label + ': 시트에서 못 찾음 — 빼고 진행'); return; } if (!row.sum) { Logger.log(label + ': 저장 요약이 비어 있음 — 빼고 진행'); return; } if (picked.some(function (p) { return p.row.link === row.link; })) return; picked.push({ label: label, row: row }); };
add('철 11/26 선정(물량 중심)', byLink('straightnews.co.kr/news/articleView.html?idxno=316198'));
add('철 11/26 탈락(단가+%)', byLink('mdtoday.co.kr/news/articleView.html?idxno=627634'));
add('펄프 11/30 브라질 생산자물가', rows.filter(function (x) { return x.m === '펄프' && (x.title + x.sum).indexOf('브라질') >= 0; }).pop());
const INTL = /LME|런던금속|COMEX|뉴욕상품|상하이선물|SHFE|아람코|브렌트|WTI|NBSK|BHKP|국제 (구리|알루미늄|니켈|아연|펄프|유가|LPG)|수입물가|수입 단가/;
rows.filter(function (x) { return INTL.test(x.sum); }).slice(-6).forEach(function (x) { add('국제 기준가격 · ' + x.m + ' · ' + x.src, x); });
const cases = picked.map(function (p, i) {
const c = { label: (i + 1) + '. ' + p.label, m: p.row.m, title: p.row.title, desc: p.row.sum };
Logger.log(c.label + ' 입력(저장 요약) — 제목: ' + c.title + ' / 본문: ' + c.desc);
return c;
});
const jobs = [], prompts = [];
cases.forEach(function (c) {
const base = buildSummarizePrompt_(c.m, c.title, c.desc);
const oldLine = TEST1130_OLD_SCORE_LINE_.split('[M]').join('[' + c.m + ']');
if (base.indexOf(oldLine) < 0) throw new Error('운영 지시문에서 점수 기준 문장을 못 찾음');
const V = { '지금': base, '새 기준': base.replace(oldLine, TEST1130_NEW_SCORE_LINES_.split('[M]').join('[' + c.m + ']')) };
Object.keys(V).forEach(function (v) { for (let k = 0; k < 2; k++) { jobs.push({ c: c, v: v }); prompts.push(V[v]); } });
});
const minScore = getSettings_().minPostScore;
const out = callAIBatch_(prompts, new Date().getTime() + 240000);
const agg = {};
out.texts.forEach(function (text, i) {
const j = jobs[i], key = j.c.label + ' | ' + j.v;
const r = parseSummarizeResult_(text, j.c.title);
const first = !agg[key];
(agg[key] = agg[key] || []).push((r.relevant ? 'Y' : 'N') + '/' + (r.relevanceScore === null ? '-' : r.relevanceScore) + (r.relevant && (r.relevanceScore === null || r.relevanceScore >= minScore) ? '/게시후보' : '/탈락') + (first && r.summary ? ' 「' + r.summary + '」' : ''));
});
Object.keys(agg).forEach(function (k) { Logger.log(k + ' → ' + agg[k].join('  ||  ')); });
Logger.log('AI ' + out.processedCount + '/' + prompts.length + '건 처리, 대상 ' + cases.length + '건, 게시 최소 점수 ' + minScore + ' (본문 = 저장 요약, 시트 쓰기 없음)');
}

/**
* 2026-10-23: 수출입 통계 기준(buildSummarizePrompt_) 확인용 수동 테스트 — 편집기에서 직접 실행(트리거·자동 실행 없음).
* 실제 AI(callAI_)를 6번 부른다. 기사 내용은 원문을 요약해 만든 시험용 문장(실제 수집 데이터 아님).
* 실행 후 "실행 로그"에서 각 줄의 [기대]와 결과(relevant·점수·요약)를 비교한다. AI 판단이라 같은 입력도 결과가 조금 다를 수 있다.
*/
function testExportNewsRule() {
const minScore = 3; // 설정 '시황게시최소점수' 기본값
const cases = [
{ name: '1 프로필렌 여수 수출액(10/23)', m: '프로필렌', expect: 'drop',
title: '여수 석유화학제품 수출액 100억달러…6% 감소',
desc: '여수세관에 따르면 1~9월 여수 석유화학제품 수출액은 100억달러로 6% 감소했다. 에틸렌(-58%), 프로필렌(-42%) 등 기초유분과 범용 품목 수출액이 크게 줄었고 TDI·MDI 등 고부가 품목이 성장을 이끌었다.' },
{ name: '2 PP 중국 수출량(10/23)', m: 'PP', expect: 'drop',
title: '[지지부진 석화 재편] 中 PE 수출은 늘어나는데…韓 수출 물량은 감소세',
desc: '중국의 상반기 폴리에틸렌(PE)과 폴리프로필렌(PP) 수출량이 각각 258.1%, 58.2% 늘었다. 한국 석유화학 업계는 수출 물량 감소세 속에 사업 재편이 지연되고 있다.' },
{ name: '3 프로필렌 여수 수출(10/21, 같은 통계)', m: '프로필렌', expect: 'drop',
title: '원료 줄고 물량 꺾였는데... 여수 석유화학, 몸값 올려 100억 달러 지켜',
desc: '여수 석유화학 수출 품목 중 프로필렌 수출액이 42% 감소하는 등 범용 제품 수출 물량이 후퇴했다. 석유화학제품 평균 수출단가는 19% 올랐다.' },
{ name: '4 나프타 수입 단가 상승(가짜)', m: '나프타', expect: 'pass',
title: '나프타 수입 단가 급등…석유화학 원가 부담 커져',
desc: '나프타 수입 단가가 톤당 650달러에서 780달러로 20% 올라 국내 석유화학 업체들의 원료 가격 부담이 커지고 있다. 업계는 제품 가격 인상을 검토 중이다.' },
{ name: '5 구리 가격(가짜)', m: '구리', expect: 'pass',
title: '구리 가격 사상 최고…공급 차질 우려',
desc: '런던금속거래소(LME)에서 구리 3개월물 가격이 톤당 1만1200달러로 전주 대비 3.2% 상승했다. 칠레 광산 파업으로 공급 차질 우려가 커졌다.' },
{ name: '6 중국 PP 수출 증가로 가격 하락(가짜)', m: 'PP', expect: 'pass-china',
title: '중국産 PP 수출 급증에 아시아 PP 가격 하락',
desc: '중국의 폴리프로필렌(PP) 수출량이 58.2% 늘면서 아시아 시장에 물량이 쏟아져 PP 가격이 톤당 50달러 내렸다. 국내 업체들도 공급 과잉으로 가격 인하 압박을 받고 있다.' }
];
let ok = 0;
cases.forEach(function (c) {
const r = summarizeNews_(c.m, c.title, c.desc);
const posted = r.relevant && r.relevanceScore !== null && r.relevanceScore >= minScore;
let pass;
if (c.expect === 'drop') pass = !posted;
else if (c.expect === 'pass') pass = posted;
else pass = posted && r.summary.indexOf('중국') >= 0;
if (pass) ok++;
Logger.log((pass ? '[통과] ' : '[확인 필요] ') + c.name + ' — 기대: ' + c.expect + ' / relevant=' + r.relevant + ', 점수=' + r.relevanceScore + ', aiFailed=' + r.aiFailed + ', 요약="' + r.summary + '"');
});
Logger.log('결과: ' + ok + '/' + cases.length + ' 기대대로 (게시 기준 = relevant && 점수 ' + minScore + ' 이상)');
}

function summarizeNews_(materialName, title, description) {
const prompt = buildSummarizePrompt_(materialName, title, description);
const text = callAI_(prompt);
return parseSummarizeResult_(text, title);
}

/**
* Gemini로 뉴스 제목+본문 요약 및 관련성 판단 (원자재 시황 관점, 2문장 이내)
* 반환: { relevant: boolean, summary: string }
*/
function summarizeNewsWithGemini_(materialName, title, description) {
const props = PropertiesService.getScriptProperties();
const apiKey = props.getProperty('GEMINI_API_KEY');
const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=' + apiKey;

const prompt = "너는 MRO(산업 소모성 자재) 원자재 시황 뉴스 분석 전문가야.\n" +
"아래 기사가 산업 원자재 [" + materialName + "]의 실제 가격/시황과 관련이 있는지 먼저 판단해.\n" +
"[" + materialName + "]이라는 단어가 기사에 등장하더라도, 다른 뜻(일상 표현, 비유, 동음이의어, 무관한 산업)으로 쓰였거나 원자재 가격/시황과 무관하면 관련 없음으로 판단해.\n" +
"관련 있으면 2문장 이내 한국어로 요약하고, 관련 없으면 요약은 빈 문자열로 둬.\n" +
"반드시 아래 JSON 형식으로만 응답하고 다른 텍스트나 코드블록 표시는 붙이지 마.\n" +
'{"relevant": true 또는 false, "summary": "요약 또는 빈 문자열"}\n\n' +
"[제목]\n" + title + "\n\n" +
"[본문 일부]\n" + description;

const payload = { contents: [{ parts: [{ text: prompt }] }] };

const res = UrlFetchApp.fetch(url, {
method: 'post',
contentType: 'application/json',
payload: JSON.stringify(payload),
muteHttpExceptions: true
});

Logger.log('GEMINI RAW: ' + res.getContentText());
const json = JSON.parse(res.getContentText());
const text = json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts[0].text;

if (!text) return { relevant: true, summary: title };

try {
const cleaned = text.replace(/```json|```/g, '').trim();
const parsed = JSON.parse(cleaned);
return {
relevant: parsed.relevant !== false,
summary: parsed.summary ? parsed.summary.trim() : title
};
} catch (err) {
return { relevant: true, summary: text.trim() };
}
}

/**
* 최초 1회만 실행 - 매일 뉴스 수집 트리거 등록. 시각은 '설정' 시트의 트리거시각 값 사용.
* 재실행 시 기존 collectMarketNews 트리거를 먼저 삭제해 중복 등록을 방지함.
*/
function installDailyCollectionTrigger() {
ScriptApp.getProjectTriggers().forEach(t => {
if (t.getHandlerFunction() === 'collectMarketNews') ScriptApp.deleteTrigger(t);
});
const settings = getSettings_();
ScriptApp.newTrigger('collectMarketNews')
.timeBased()
.atHour(settings.triggerHour)
.everyDays(1)
.create();
}

/**
* 테스트용: 원자재마스터 1행(예: 고무)만 골라 수집 파이프라인을 시험 실행.
* 뉴스 수집(네이버 API)은 fetchAll로 배치 병렬 요청(네이버 초당 10건 제한 준수).
* 정식 배포 전 삭제 권장.
*/
function testCollectOneMaterial() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rmSheet = ss.getSheetByName('원자재마스터');
const postSheet = ss.getSheetByName('시황게시물');
const logSheet = ss.getSheetByName('수집로그');

const rmData = rmSheet.getDataRange().getValues();
const m = rmData[1]; // RM001 고무
const code = m[0];
const korean = m[1];
const keyword = m[2] || m[1];

const logData = logSheet.getDataRange().getValues();
const existingLinks = new Set(logData.slice(1).map(r => r[1]));

const settings = getSettings_();
const priceTerms = settings.priceTerms;
const clientId = props.getProperty('NAVER_CLIENT_ID');
const clientSecret = props.getProperty('NAVER_CLIENT_SECRET');

const requests = priceTerms.map(term => {
const query = encodeURIComponent(keyword + ' ' + term);
const url = 'https://openapi.naver.com/v1/search/news.json?query=' + query + '&display=' + settings.display + '&sort=date';
return {
url: url,
headers: { 'X-Naver-Client-Id': clientId, 'X-Naver-Client-Secret': clientSecret },
muteHttpExceptions: true
};
});

const BATCH_SIZE = 10;
const BATCH_DELAY_MS = 1100;
let items = [];
for (let i = 0; i < requests.length; i += BATCH_SIZE) {
const batchRequests = requests.slice(i, i + BATCH_SIZE);
const batchTerms = priceTerms.slice(i, i + BATCH_SIZE);
const responses = UrlFetchApp.fetchAll(batchRequests);
responses.forEach((res, j) => {
Logger.log(batchTerms[j] + ' -> HTTP ' + res.getResponseCode());
if (res.getResponseCode() !== 200) return;
try {
const json = JSON.parse(res.getContentText());
if (json.items) items = items.concat(json.items);
} catch (e) {}
});
if (i + BATCH_SIZE < requests.length) {
Utilities.sleep(BATCH_DELAY_MS);
}
}

Logger.log('총 수집된 기사 수(중복 포함): ' + items.length);

const seen = {};
items.forEach(it => { seen[it.link] = it; });
const uniqueItems = Object.values(seen);
Logger.log('중복 제거 후: ' + uniqueItems.length);

let posted = 0;
uniqueItems.forEach(it => {
if (existingLinks.has(it.link)) return;
const title = it.title.replace(/<[^>]+>/g, '');
const description = it.description.replace(/<[^>]+>/g, '');
const result = summarizeNews_(korean, title, description);
if (result.relevant) {
postSheet.appendRow([Utilities.getUuid(), code, korean, title, result.summary, it.link, it.pubDate, new Date()]);
posted++;
}
logSheet.appendRow([code, it.link, new Date()]);
existingLinks.add(it.link);
});
Logger.log('신규 게시된 기사 수: ' + posted);
}

function testNaverBooleanSyntax() {
const props = PropertiesService.getScriptProperties();
const clientId = props.getProperty('NAVER_CLIENT_ID');
const clientSecret = props.getProperty('NAVER_CLIENT_SECRET');
const queries = [
'구리 AND (가격 OR 단가)',
'구리 가격'
];
queries.forEach(q => {
const url = 'https://openapi.naver.com/v1/search/news.json?query=' + encodeURIComponent(q) + '&display=5&sort=date';
const res = UrlFetchApp.fetch(url, {
headers: { 'X-Naver-Client-Id': clientId, 'X-Naver-Client-Secret': clientSecret },
muteHttpExceptions: true
});
const json = JSON.parse(res.getContentText());
Logger.log('QUERY[' + q + '] total:' + json.total);
(json.items||[]).slice(0,3).forEach(it => Logger.log(' - ' + it.title.replace(/<[^>]+>/g,'')));
});
}

/**
* fetchAll 병렬 처리 실측 테스트 (배치 분할 버전). 원자재 최대 5개만 사용.
* 네이버 검색 API 공식 제한(초당 10건)을 지키기 위해 10건씩 배치로 나눠 fetchAll 호출하고,
* 배치 사이에 1.1초씩 대기함(네이버 권장: 0.1초 이상 간격).
*/
function testFetchAllPerformance_() {
const start = Date.now();
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rmSheet = ss.getSheetByName('원자재마스터');
const rmData = rmSheet.getDataRange().getValues();
const materials = rmData.slice(1).filter(r => r[0] && r[3] === '활성').slice(0, 5);
const settings = getSettings_();
const clientId = props.getProperty('NAVER_CLIENT_ID');
const clientSecret = props.getProperty('NAVER_CLIENT_SECRET');

const requests = [];
const meta = [];
materials.forEach(m => {
const keyword = m[2] || m[1];
settings.priceTerms.forEach(term => {
const query = encodeURIComponent(keyword + ' ' + term);
const url = 'https://openapi.naver.com/v1/search/news.json?query=' + query + '&display=' + settings.display + '&sort=date';
requests.push({
url: url,
headers: { 'X-Naver-Client-Id': clientId, 'X-Naver-Client-Secret': clientSecret },
muteHttpExceptions: true
});
meta.push(m[1] + ' / ' + term);
});
});

Logger.log('요청 개수: ' + requests.length + ' (원자재 ' + materials.length + '개 x 키워드 ' + settings.priceTerms.length + '개)');

const BATCH_SIZE = 10;
const BATCH_DELAY_MS = 1100;
let successCount = 0;
let totalItems = 0;
const fetchStart = Date.now();

for (let i = 0; i < requests.length; i += BATCH_SIZE) {
const batchRequests = requests.slice(i, i + BATCH_SIZE);
const batchMeta = meta.slice(i, i + BATCH_SIZE);
const responses = UrlFetchApp.fetchAll(batchRequests);
responses.forEach((res, j) => {
const code = res.getResponseCode();
if (code === 200) {
successCount++;
try {
const json = JSON.parse(res.getContentText());
totalItems += (json.items || []).length;
} catch (e) {}
} else {
Logger.log('실패: ' + batchMeta[j] + ' -> HTTP ' + code);
}
});
if (i + BATCH_SIZE < requests.length) {
Utilities.sleep(BATCH_DELAY_MS);
}
}

const fetchEnd = Date.now();
const totalElapsed = Date.now() - start;
Logger.log('=== fetchAll 배치 실측 결과 ===');
Logger.log('요청 수: ' + requests.length + ' / 배치 크기: ' + BATCH_SIZE + ' / 배치 간 대기: ' + BATCH_DELAY_MS + 'ms');
Logger.log('성공: ' + successCount + ' / 실패: ' + (requests.length - successCount));
Logger.log('수집된 뉴스 항목 합계: ' + totalItems);
Logger.log('배치 fetch 총 소요 시간(ms): ' + (fetchEnd - fetchStart));
Logger.log('전체 함수 소요 시간(ms): ' + totalElapsed);

}

// ===================== 일회성 설정: 품목마스터 D/E열을 순수 DB 파생값으로 전환 =====================
// 드롭다운(데이터 유효성 검사) 제거 + 수동 편집 방지(보호). 딱 한 번만 직접 실행하면 됨.
function protectItemManagerTeamColumns_() {
const ss = SpreadsheetApp.openById(SHEET_ID);
const itemSheet = ss.getSheetByName('품목마스터');
const maxRows = itemSheet.getMaxRows();

// 1) D:E열 데이터 유효성 검사(드롭다운) 전체 제거
const deRange = itemSheet.getRange(2, 4, maxRows - 1, 2);
deRange.clearDataValidations();

// 2) 기존에 D:E열에 걸린 보호가 있으면 정리 (중복 방지)
const existingProtections = itemSheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
existingProtections.forEach(function (p) {
const r = p.getRange();
if (r.getColumn() === 4 && r.getNumColumns() === 2) p.remove();
});

// 3) D:E열 보호 설정: 이 스크립트 소유자만 편집 가능, 다른 모든 사용자는 편집 불가
const protection = deRange.protect();
protection.setDescription('D:E열은 고객사마스터/사용자팀마스터에서 자동 동기화되는 값입니다. 직접 수정하지 마세요.');
const editors = protection.getEditors();
if (editors && editors.length) protection.removeEditors(editors);
if (protection.canDomainEdit()) protection.setDomainEdit(false);

Logger.log('D:E열 드롭다운 제거 및 편집 보호 설정 완료');
}

/**
* 품목마스터 D/E열(담당소장/팀·지역) 헤더에 '자동 동기화, 직접 수정 금지' 안내 메모(Note)를 추가.
* 편집 보호(protectItemManagerTeamColumns_)만으로는 시트 소유자 본인의 실수를 막지 못하므로,
* 헤더에 메모를 달아 시각적으로 안내함. 한 번만 실행하면 됨(idempotent, 덮어쓰기 방식).
*/
function addSyncNotesToItemMaster_() {
const ss = SpreadsheetApp.openById(SHEET_ID);
const sheet = ss.getSheetByName('품목마스터');
sheet.getRange('D1').setNote('이 열은 고객사마스터의 소장 값을 기준으로 자동 동기화됩니다. 직접 수정하지 마세요.');
sheet.getRange('E1').setNote('이 열은 사용자팀마스터의 소속팀 값을 기준으로 자동 동기화됩니다. 직접 수정하지 마세요.');
Logger.log('D1/E1에 자동 동기화 안내 메모 설정 완료');
}

function testMaterialsFilterDebug() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const rmSheet = ss.getSheetByName('원자재마스터');
const rmData = rmSheet.getDataRange().getValues();

const itemDataForRef = ss.getSheetByName('품목마스터').getDataRange().getValues();
const referencedNames = new Set();
itemDataForRef.slice(1).forEach(r => {
if (r[0] && r[6] === '활성') {
String(r[5] || '').split(',').forEach(n => {
const name = n.trim();
if (name) referencedNames.add(name);
});
}
});

const allActive = rmData.slice(1).filter(r => r[0] && r[3] === '활성');
const materials = allActive.filter(r => referencedNames.has(String(r[1]).trim()));
const excluded = allActive.filter(r => !referencedNames.has(String(r[1]).trim())).map(r => r[1]);

Logger.log('참조된 원자재명 집합: ' + JSON.stringify(Array.from(referencedNames)));
Logger.log('최종 수집대상(' + materials.length + '개): ' + materials.map(r => r[1]).join(', '));
Logger.log('제외된 원자재(' + excluded.length + '개): ' + excluded.join(', '));
}

function testFreshnessFilterDebug() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const clientId = props.getProperty('NAVER_CLIENT_ID');
const clientSecret = props.getProperty('NAVER_CLIENT_SECRET');
const settings = getSettings_();

const testKeyword = '기유';
const testTerm = '가격';
const query = encodeURIComponent(testKeyword + ' ' + testTerm);
const url = 'https://openapi.naver.com/v1/search/news.json?query=' + query + '&display=' + settings.display + '&sort=date';

const res = UrlFetchApp.fetch(url, {
headers: { 'X-Naver-Client-Id': clientId, 'X-Naver-Client-Secret': clientSecret },
muteHttpExceptions: true
});
const json = JSON.parse(res.getContentText());
const items = json.items || [];

Logger.log('설정된 최대경과일: ' + settings.maxArticleAgeDays + '일');
Logger.log('검색 결과 ' + items.length + '건:');
items.forEach(it => {
const pubDateObj = new Date(it.pubDate);
const ageMs = Date.now() - pubDateObj.getTime();
const ageDays = (ageMs / (24*60*60*1000)).toFixed(1);
const pass = ageMs <= settings.maxArticleAgeDays * 24 * 60 * 60 * 1000;
Logger.log('- [' + (pass ? '통과' : '제외') + '] ' + it.pubDate + ' (경과 ' + ageDays + '일) : ' + it.title.replace(/<[^>]+>/g, ''));
});
}

function testTitleOverlapDebug() {
const t1 = '유럽산 PVC 페이스트 수지에 5년간 최대 31.55% 덤핑 방지 관세';
const t2 = '유럽산 PVC 페이스트 수지에 반덤핑관세...5년간 최대 31.55%';
const t3 = '정부, 유럽산 PVC 페이스트 수지에 덤핑방지관세 부과';
const t4 = '정부가 나프타값 보전하자 공급가 인하…롯데케미칼도 동참';

Logger.log('t1 vs t2: ' + titleOverlap_(t1, t2).toFixed(2));
Logger.log('t1 vs t3: ' + titleOverlap_(t1, t3).toFixed(2));
Logger.log('t2 vs t3: ' + titleOverlap_(t2, t3).toFixed(2));
Logger.log('t1 vs t4 (다른 사안): ' + titleOverlap_(t1, t4).toFixed(2));
}

/**
* 시황게시물 조회 (uuid 기준).
*/
function findPost_(postId, includeReady) {
const data = getSheetValues_(SHEET_POST);

for (let i = 1; i < data.length; i++) {
const ready = isHiddenReportRow_(data[i]);
if (ready && !includeReady) continue; // 2026-12-22 4-가: 준비 중 리포트는 없는 게시물로(Cloud Run rowsToPosts와 같음). 5-가-2: 관리자 경로만 includeReady
if (String(data[i][0]).trim() === String(postId).trim()) {
return {
id: data[i][0],
materialCode: data[i][1],
materialName: data[i][2],
title: data[i][3],
summary: data[i][4],
link: data[i][5],
pubDate: data[i][6],
createdAt: data[i][7],
kind: String(data[i][8] === undefined || data[i][8] === null ? '' : data[i][8]).trim(), // 2026-12-24 5-가-2: '' = 뉴스, '리포트'
ready: ready
};
}
}
return null;
}

// 2026-12-24 5-가-2: 관리자 = ADMIN_EMAIL(Cloud Run isAdminViewer_와 같음). 원자재마스터 → 리포트 연결 규칙용 rawMap.
function isAdminUser_(user) { return String((user && user.email) || '').trim().toLowerCase() === ADMIN_EMAIL; }
function getRawLinkMap_() { return rawMaterialLinkMap_(getSheetValues_('원자재마스터').slice(1)); }
// 리포트 게시물에 연결된 활성 품목인지(완전 일치 규칙 — Cloud Run isLinkedReportItem_과 같음)
function isLinkedReportItem_(post, itemId, allItems, rawMap) {
return reportRelatedItems_(post, allItems, rawMap).some(function (it) { return String(it.itemId).trim() === String(itemId).trim(); });
}

/**
* 특정 게시물에 달린 댓글 전체를 반환 (권한 필터링 전 원본).
*/
function getCommentsForPost_(postId) {
const data = getSheetValues_(SHEET_COMMENT);
const result = [];

for (let i = 1; i < data.length; i++) {
const row = data[i];
if (String(row[1]).trim() === String(postId).trim()) {
result.push({
commentId: row[0],
postId: row[1],
itemId: row[2],
authorEmail: row[3],
authorName: row[4],
authorRole: row[5],
parentCommentId: row[6],
content: row[7],
createdAt: row[8]
});
}
}
return result;
}

function appendComment_(row) {
const sheet = getSheetObj_(SHEET_COMMENT);
sheet.appendRow(row);
invalidateSheetCache_(SHEET_COMMENT);
}

/**
* 이메일로 사용자의 현재 소속팀을 조회 (캨시 우선).
* 댓글 열람 권한 판단은 항상 현재 팀 기준으로 한다 (역할 스냅샷과는 별개).
*/
function getUserTeam_(email) {
const cached = getCachedUser_(email);
if (cached) return cached.team;
const u = findUser_(email);
return u ? u.team : null;
}

/**
* 해당 사용자가 이 게시물의 원자재를 쓰는 품목 중 담당소장인지 확인.
* (품목마스터 D열 담당소장 이름 기준 매칭 — 이메일 컴럼은 품목마스터에 없음).
*/
/**
* 품목마스터에서 자재코드(품목ID)로 품목 1건 조회.
*/
function getItemById_(itemId) {
const data = getSheetValues_(SHEET_ITEM);

for (let i = 1; i < data.length; i++) {
const row = data[i];
if (String(row[0]).trim() === String(itemId).trim()) {
return {
itemId: String(row[0]),
customer: row[1],
itemName: row[2],
manager: row[3],
team: row[4],
materials: row[5],
status: row[6]
};
}
}
return null;
}

/**
* 해당 사용자가 이 품목(itemId)의 담당소장인지, 그리고 이 품목이 실제로
* 게시물의 원자재(post.materialName)를 쓰는 품목이 맞는지 확인.
*/
function isManagerForItem_(user, itemId, post) {
const item = getItemById_(itemId);
if (!item) return false;
if (String(item.manager).trim() !== String(user.name).trim()) return false;
// 2026-12-24 5-가-2(설계서 4-7): 리포트는 부분 일치 대신 연결 규칙(완전 일치·기초 원료 1순위) — Cloud Run isManagerForItem_과 같음. 뉴스는 그대로
if (post && post.kind === '리포트') return isLinkedReportItem_(post, itemId, getAllItems_(), getRawLinkMap_());
if (post && String(item.materials).indexOf(post.materialName) === -1) return false;
return true;
}

/**
* action: 'getComments' — 특정 게시물의 댓글 스레드 조회.
* 본 댓글의 작성자 팀과 조회자의 권한을 canViewComment_로 건별 필터링 (클라이언트 필터 금지 원칙).
*/
function handleGetComments_(user, body) {
const postId = body.postId;
if (!postId) {
return jsonResponse_({ ok: false, error: 'MISSING_POST_ID' });
}

const all = getCommentsForPost_(postId);
const visible = all.filter(function (c) {
const authorTeam = getUserTeam_(c.authorEmail);
return canViewComment_(user, authorTeam, c.authorRole);
});

visible.sort(function (a, b) {
return new Date(a.createdAt) - new Date(b.createdAt);
});

return jsonResponse_({ ok: true, comments: visible });
}

/**
* action: 'postComment' — 댓글 작성.
* 게시물당 최초 댓글은 담당소장만, 그 이후는 담당자(보어)를 제외한 누구나 자유롭게.
*/
/**
* action: 'postComment' — 댓글 작성.
* itemId가 있고 해당 게시물+품목 조합에 첫 댓글이면 담당소장 검증(최초 확인 게이트).
* 이미 그 품목(또는 게시물 전체)에 댓글이 있으면 소장/팀장/임원 자유 답글.
* itemId가 없는 일반 댓글은, 이 게시물에 확인된 품목이 하나도 없으면 허용하지 않는다.
*/
function handlePostComment_(user, body) {
if (user.role === '일반') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN_VIEWER' });
}

const postId = body.postId;
const content = body.content;
const itemId = body.itemId || '';
const parentCommentId = body.parentCommentId || '';

if (!postId || !content) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

// 2026-12-24 5-가-2: 관리자는 준비 중 리포트에도 시험 댓글(Cloud Run postCommentAction_과 같음)
const isAdmin = isAdminUser_(user);
const post = findPost_(postId, isAdmin);
if (!post) {
return jsonResponse_({ ok: false, error: 'POST_NOT_FOUND' });
}
const adminReady = isAdmin && post.ready && post.kind === '리포트';
const rawMap = post.kind === '리포트' ? getRawLinkMap_() : undefined;

const existingForPost = getCommentsForPost_(postId);

if (itemId) {
const existingForItem = existingForPost.filter(function (c) {
return String(c.itemId) === String(itemId);
});

if (existingForItem.length === 0) {
if (adminReady) {
// 관리자 시험 댓글: 담당 확인은 건너뛰되 그 리포트에 연결된 품목에만(✓는 담당 본인 댓글만 — buildFeedEntry_)
if (!isLinkedReportItem_(post, itemId, getAllItems_(), rawMap)) {
return jsonResponse_({ ok: false, error: 'ITEM_NOT_LINKED' });
}
} else {
if (user.role !== '담당') {
return jsonResponse_({ ok: false, error: 'FIRST_COMMENT_MANAGER_ONLY' });
}
if (!isManagerForItem_(user, itemId, post)) {
return jsonResponse_({ ok: false, error: 'NOT_ASSIGNED_MANAGER' });
}
}
if (parentCommentId) {
return jsonResponse_({ ok: false, error: 'FIRST_COMMENT_CANNOT_HAVE_PARENT' });
}
} else if (parentCommentId) {
const parentExists = existingForPost.some(function (c) {
return String(c.commentId) === String(parentCommentId);
});
if (!parentExists) {
return jsonResponse_({ ok: false, error: 'PARENT_COMMENT_NOT_FOUND' });
}
}
} else {
if (existingForPost.length === 0) {
return jsonResponse_({ ok: false, error: 'NO_CONFIRMED_ITEM_YET' });
}
if (parentCommentId) {
const parentExists = existingForPost.some(function (c) {
return String(c.commentId) === String(parentCommentId);
});
if (!parentExists) {
return jsonResponse_({ ok: false, error: 'PARENT_COMMENT_NOT_FOUND' });
}
}
}

const commentId = Utilities.getUuid();
const now = new Date();
appendComment_([commentId, postId, itemId, user.email, user.name, user.role, parentCommentId, content, now]);

// 5-1 성능: 프론트가 postComment 이후 getComments/loadFeed를 별도로 다시 호출하지
// 않도록(원래 3연속 호출), 갱신된 댓글 목록과 이 게시물의 최신 feed 엔트리를 함께 반환한다.
const allComments = getAllComments_();
const updatedForPost = allComments.filter(function (c) {
return String(c.postId) === String(postId);
});
const visibleComments = updatedForPost.filter(function (c) {
const authorTeam = getUserTeam_(c.authorEmail);
return canViewComment_(user, authorTeam, c.authorRole);
});
visibleComments.sort(function (a, b) {
return new Date(a.createdAt) - new Date(b.createdAt);
});

const allItems = getAllItems_();
const commentsByPost = {};
commentsByPost[String(postId)] = updatedForPost;
const teamByEmailLocal = {};
updatedForPost.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmailLocal)) teamByEmailLocal[email] = getUserTeam_(email);
});
const updatedEntry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmailLocal, rawMap);
const updatedPost = updatedEntry ? {
id: updatedEntry.post.id,
materialCode: updatedEntry.post.materialCode,
materialName: updatedEntry.post.materialName,
title: updatedEntry.post.title,
summary: updatedEntry.post.summary,
link: updatedEntry.post.link,
pubDate: updatedEntry.post.pubDate,
createdAt: updatedEntry.post.createdAt,
confirmedCount: updatedEntry.confirmedCount,
totalCount: updatedEntry.totalCount,
needsAttention: updatedEntry.needsAttention,
items: updatedEntry.items
} : null;

return jsonResponse_({ ok: true, commentId: commentId, comments: visibleComments, updatedPost: updatedPost });
}

/**
* postComment의 5-1 최적화(요청 3연속 호출 방지)와 동일한 로직을 updateComment/deleteComment에서도
* 재사용하기 위한 헬퍼. 특정 게시물의 갱신된(가시성 필터링+정렬된) 댓글 목록과
* 최신 feed 엔트리(updatedPost)를 반환한다.
*/
function buildCommentUpdateResponse_(user, postId) {
const post = findPost_(postId);
const allComments = getAllComments_();
const updatedForPost = allComments.filter(function (c) {
return String(c.postId) === String(postId);
});
const visibleComments = updatedForPost.filter(function (c) {
const authorTeam = getUserTeam_(c.authorEmail);
return canViewComment_(user, authorTeam, c.authorRole);
});
visibleComments.sort(function (a, b) {
return new Date(a.createdAt) - new Date(b.createdAt);
});

const allItems = getAllItems_();
const commentsByPost = {};
commentsByPost[String(postId)] = updatedForPost;
const teamByEmailLocal = {};
updatedForPost.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmailLocal)) teamByEmailLocal[email] = getUserTeam_(email);
});
const updatedEntry = post ? buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmailLocal) : null;
const updatedPost = updatedEntry ? {
id: updatedEntry.post.id,
materialCode: updatedEntry.post.materialCode,
materialName: updatedEntry.post.materialName,
title: updatedEntry.post.title,
summary: updatedEntry.post.summary,
link: updatedEntry.post.link,
pubDate: updatedEntry.post.pubDate,
createdAt: updatedEntry.post.createdAt,
confirmedCount: updatedEntry.confirmedCount,
totalCount: updatedEntry.totalCount,
needsAttention: updatedEntry.needsAttention,
items: updatedEntry.items
} : null;

return { comments: visibleComments, updatedPost: updatedPost };
}
/**
* action: 'updateComment' — 댓글 수정 (5-8).
* 본인이 작성한 댓글만 수정 가능. 내용만 바꾸고 작성자/시각 등은 유지한다.
*/
function handleUpdateComment_(user, body) {
const commentId = body.commentId;
const content = String(body.content || '').trim();
if (!commentId || !content) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

const sheet = getSheetObj_(SHEET_COMMENT);
const data = sheet.getDataRange().getValues();
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]) === String(commentId)) {
if (String(data[i][3]).trim().toLowerCase() !== String(user.email).trim().toLowerCase()) {
return jsonResponse_({ ok: false, error: 'FORBIDDEN_NOT_AUTHOR' });
}
const postId = data[i][1];
sheet.getRange(i + 1, 8).setValue(content); // H열: content
invalidateSheetCache_(SHEET_COMMENT);
return jsonResponse_(Object.assign({ ok: true }, buildCommentUpdateResponse_(user, postId)));
}
}
return jsonResponse_({ ok: false, error: 'COMMENT_NOT_FOUND' });
}

/**
* action: 'deleteComment' — 댓글 삭제 (5-8).
* 본인이 작성한 댓글만 삭제 가능. 최초 댓글을 지우면 해당 품목은 다시 '미확인'
* 상태로 자연스럽게 돌아간다(confirmed = itemComments.length > 0 로직 재사용).
* 이 댓글에 달린 답글은 고아 상태가 되지만(parentCommentId가 존재하지 않는 댓글을
* 가리킴), 프론트 depthOf()가 이미 안전하게(무한루프 방지 + 존재 확인) 처리한다.
*/
function handleDeleteComment_(user, body) {
const commentId = body.commentId;
if (!commentId) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

const sheet = getSheetObj_(SHEET_COMMENT);
const lastRow = sheet.getLastRow();
const lastCol = sheet.getLastColumn();
if (lastRow < 2) return jsonResponse_({ ok: false, error: 'COMMENT_NOT_FOUND' });

const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
const header = data[0];
let targetIndex = -1;
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]) === String(commentId)) { targetIndex = i; break; }
}
if (targetIndex === -1) {
return jsonResponse_({ ok: false, error: 'COMMENT_NOT_FOUND' });
}
if (String(data[targetIndex][3]).trim().toLowerCase() !== String(user.email).trim().toLowerCase()) {
return jsonResponse_({ ok: false, error: 'FORBIDDEN_NOT_AUTHOR' });
}

const postId = data[targetIndex][1];
const kept = [header];
for (let i = 1; i < data.length; i++) {
if (i !== targetIndex) kept.push(data[i]);
}
sheet.getRange(1, 1, kept.length, header.length).setValues(kept);
sheet.getRange(kept.length + 1, 1, lastRow - kept.length, lastCol).clearContent();
invalidateSheetCache_(SHEET_COMMENT);

return jsonResponse_(Object.assign({ ok: true }, buildCommentUpdateResponse_(user, postId)));
}

function getAllPosts_() {
const data = getSheetValues_(SHEET_POST);
const result = [];

for (let i = 1; i < data.length; i++) {
const row = data[i];
if (isHiddenReportRow_(row)) continue; // 2026-12-22 4-가: 준비 중 리포트는 피드·알림 등 모든 경로에서 뺌
result.push({
id: row[0],
materialCode: row[1],
materialName: row[2],
title: row[3],
summary: row[4],
link: row[5],
pubDate: row[6],
createdAt: row[7],
kind: String(row[8] === undefined || row[8] === null ? '' : row[8]).trim() // '' = 뉴스, '리포트'
});
}
return result;
}

// ───── 2026-12-22 시황 리포트 4-가 (설계서 v1.12 §4-1·4-2) — Cloud Run lib/sheetsClient.js·feedEngine.js와 같은 규칙 ─────
// 준비 중 리포트 = I열 구분 '리포트' + J열 공개가 '공개'가 아님 → getAllPosts_·findPost_에서 뺀다(관리자 포함 누구에게도 안 보임).
function isHiddenReportRow_(row) {
return String(row[8] === undefined || row[8] === null ? '' : row[8]).trim() === '리포트'
&& String(row[9] === undefined || row[9] === null ? '' : row[9]).trim() !== '공개';
}
// 원자재마스터 A2:I 행 → { 원자재명: { price: I열, bases: [F열 1·2순위] } } (feedEngine.rawMaterialLinkMap과 같음)
function rawMaterialLinkMap_(rawRows) {
const map = {};
(rawRows || []).forEach(function (r) {
r = r || [];
const name = String(r[1] === undefined || r[1] === null ? '' : r[1]).trim();
if (!name || map[name]) return;
map[name] = { price: String(r[8] === undefined || r[8] === null ? '' : r[8]).trim(),
bases: String(r[5] === undefined || r[5] === null ? '' : r[5]).split(',').map(function (x) { return x.trim(); }).filter(Boolean) };
});
return map;
}
// 리포트 게시물 ↔ 품목 (완전 일치): 주원자재(F열 첫 번째) 시세 칸에 이름이 있으면 주원자재 == 게시물,
// 없으면(빈칸·없음·AI 실패) 기초 원료 1순위 == 게시물. 활성·cutoff는 뉴스와 같다. rawMap이 없으면 [].
function reportRelatedItems_(post, allItems, rawMap) {
if (!rawMap) return [];
const name = String(post.materialName === undefined || post.materialName === null ? '' : post.materialName).trim();
if (!name) return [];
const noPrice = { '': true, '없음': true, 'AI 실패': true };
return (allItems || []).filter(function (it) {
if (it.status !== '활성') return false;
const main = String(it.materials === undefined || it.materials === null ? '' : it.materials).split(',')[0].trim();
const m = rawMap[main];
if (!main || !m) return false;
const linked = !noPrice[m.price] ? main === name : (m.bases[0] || '') === name;
if (!linked) return false;
var cutoff = it.materialsUpdatedAt || it.registeredAt;
return !cutoff || new Date(post.createdAt) >= new Date(cutoff);
});
}

function getAllItems_() {
const data = getSheetValues_(SHEET_ITEM);
const result = [];

for (let i = 1; i < data.length; i++) {
const row = data[i];
result.push({
itemId: String(row[0]),
customer: row[1],
itemName: row[2],
manager: row[3],
team: row[4],
materials: row[5],
status: row[6],
registeredAt: row[7],
materialsUpdatedAt: row[8]
});
}
return result;
}

function getAllComments_() {
const data = getSheetValues_(SHEET_COMMENT);
const result = [];

for (let i = 1; i < data.length; i++) {
const row = data[i];
result.push({
commentId: row[0],
postId: row[1],
itemId: row[2],
authorEmail: row[3],
authorName: row[4],
authorRole: row[5],
parentCommentId: row[6],
content: row[7],
createdAt: row[8]
});
}
return result;
}

/**
* 게시물의 원자재명을 쓰는 품목 전체(팀 필터 전, 원본).
*/
// 품목의 "주요원자재" 태그가 실질적으로 바뀌었는지 비교용 정규화.
// trim + 콤마 분리 + 정렬 후 비교해서 공백/순서 차이로 오탐하지 않게 한다. (2026-09-23)
function normalizeMaterialsForCompare_(s) {
return String(s || '')
.split(',')
.map(function (t) { return t.trim(); })
.filter(function (t) { return t; })
.sort()
.join(',');
}

function getRelatedItems_(post, allItems, rawMap) {
// 2026-12-22 4-가: 리포트 게시물(I열)은 완전 일치 규칙 — 뉴스(I열 빈칸)는 아래 그대로(부분 일치). 캐시는 뉴스만 씀.
if (post && post.kind === '리포트') return reportRelatedItems_(post, allItems, rawMap);
// [2026-08-06 성능 최적화] materialMatch/statusActive는 게시물의 materialName에만 의존하고
// 개별 게시물(post)과는 무관하다(afterRegistration만 게시물별로 다름). handleGetFeed_/
// handleGetNotifications_가 게시물 전체를 순회하며 매번 이 함수를 부르기 때문에, 예전 방식은
// 요청 1번당 O(게시물수 × 품목수)로 allItems를 반복 스캔했다. 같은 원자재를 다루는 게시물이
// 여러 개인 경우가 많으므로(시황 뉴스 특성상) 원자재명별 매칭+활성 결과를 요청 1번 안에서
// 한 번만 계산해 _materialItemsCache_에 캐시하고, 게시물별로 다른 afterRegistration 체크만
// 그 후보군에 매번 적용한다. 매칭 로직(indexOf 등) 자체는 그대로라 결과는 이전과 동일하다.
const materialName = post.materialName;
let candidates = _materialItemsCache_[materialName];
if (!candidates) {
candidates = allItems.filter(function (it) {
const materialMatch = String(it.materials).indexOf(materialName) !== -1;
const statusActive = it.status === '활성';
return materialMatch && statusActive;
});
_materialItemsCache_[materialName] = candidates;
}
// 품목 등록일 또는 주요원자재 태그 마지막 수정일 중 더 늦은 시점 이전에 작성된 게시물은
// 매핑 대상에서 제외한다. 태그를 바꿔도 그 이전에 수집된 다른 원자재 게시물이 소급
// 매칭되지 않도록 방지 (2026-09-23, P.E.G#6000 9/9 게시물 소급노출 이슈 대응).
return candidates.filter(function (it) {
var cutoff = it.materialsUpdatedAt || it.registeredAt;
return !cutoff || new Date(post.createdAt) >= new Date(cutoff);
});
}

// ───── 2026-12-23 시황 리포트 4-다(설계서 v1.15 §4-5·4-7) — Cloud Run feedEngine.js와 같은 규칙 ─────
// 담당 묶음(리포트만): 품목 담당 이름(앞뒤 공백 제거)으로 묶고, 대표 품목ID = 가장 작은 품목ID(숫자까지 비교).
function reportManagerGroups_(items) {
const groups = {};
items.forEach(function (it) {
const k = String(it.manager || '').trim();
(groups[k] = groups[k] || []).push(String(it.itemId));
});
Object.keys(groups).forEach(function (k) {
groups[k].sort(compareItemIdNum_);
});
return groups;
}
// 숫자로 읽히면 숫자 크기로('9' < '12'), 아니면 글자 순 — feedEngine.js compareItemId와 같은 식
function compareItemIdNum_(a, b) {
a = String(a); b = String(b);
const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
if (na && nb) return Number(a) - Number(b);
if (na !== nb) return na ? -1 : 1;
return a < b ? -1 : a > b ? 1 : 0;
}
// 보기 전용(§4-5): 볼 수 있는 팀 범위 안에 활성 품목 0개. 임원은 해당 없음.
function isViewOnlyUser_(user, allItems) {
if (user.role === '임원') return false;
return !allItems.some(function (it) { return it.status === '활성' && canViewComment_(user, it.team); });
}

function buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail, rawMap) {
const isReport = !!(post && post.kind === '리포트');
const related = getRelatedItems_(post, allItems, rawMap);
const visibleItems = related.filter(function (it) {
return canViewComment_(user, it.team);
});
if (visibleItems.length === 0) {
// 4-5 보기 전용: 리포트 + 우리 팀 활성 품목 0개 → 품목·댓글 없이 카드만(알림·리마인더·푸시 대상 아님)
if (isReport && isViewOnlyUser_(user, allItems)) {
return { post: post, items: [], confirmedCount: 0, totalCount: 0, needsAttention: false, viewOnly: true };
}
return null;
}
const groups = isReport ? reportManagerGroups_(related) : null;

const postComments = commentsByPost[String(post.id)] || [];
const commentsByItem = {};
postComments.forEach(function (c) {
const key = String(c.itemId);
if (!commentsByItem[key]) commentsByItem[key] = [];
commentsByItem[key].push(c);
});

const itemStatuses = visibleItems.map(function (it) {
// 4-7: 리포트는 같은 담당 묶음의 댓글을 모두 모아 본다(대표 ID로 저장, 옛 품목ID 댓글도 포함). 뉴스는 품목 댓글 그대로.
const groupIds = isReport ? (groups[String(it.manager || '').trim()] || [String(it.itemId)]) : null;
const itemComments = isReport
? groupIds.reduce(function (acc, id) { return acc.concat(commentsByItem[id] || []); }, [])
: (commentsByItem[String(it.itemId)] || []);
let lastComment = null;
itemComments.forEach(function (c) {
if (!lastComment || new Date(c.createdAt) > new Date(lastComment.createdAt)) lastComment = c;
});
// A. 댓글 예열: 이 품목에 달린 댓글을, getComments와 동일한 팀 필터를 적용해 통째로 포함시킨다.
// (getFeed 한 번으로 스레드 클릭 시 재조회 없이 즉시 렌더링 가능하게 함. 기존 confirmed/commentCount 계산 로직은 건드리지 않음)
const visibleComments = itemComments.filter(function (c) {
const authorTeam = teamByEmail[String(c.authorEmail || '')];
return canViewComment_(user, authorTeam, c.authorRole);
}).sort(function (a, b) {
return new Date(a.createdAt) - new Date(b.createdAt);
});
return {
itemId: it.itemId,
customer: it.customer,
itemName: it.itemName,
manager: it.manager,
team: it.team,
// 2026-12-24 5-가-2(재홍님): 리포트 ✓는 그 묶음 담당 본인 댓글이 있을 때만(관리자 시험 댓글로는 ✓ 안 됨). 뉴스는 그대로 — feedEngine과 같음
confirmed: isReport
? itemComments.some(function (c) { return String(c.authorName || '').trim() === String(it.manager || '').trim(); })
: itemComments.length > 0,
commentCount: itemComments.length,
lastCommentAuthorEmail: lastComment ? lastComment.authorEmail : null,
lastCommentAt: lastComment ? lastComment.createdAt : null,
comments: visibleComments,
repItemId: isReport ? groupIds[0] : undefined, // 4-7: 읽음 기록·알림 묶음 키(뉴스는 없음 — 응답 모양 그대로)
groupSize: isReport ? groupIds.length : undefined
};
});

const confirmedCount = itemStatuses.filter(function (s) { return s.confirmed; }).length;

const lastCheckedMs = user.lastCheckedAt ? new Date(user.lastCheckedAt).getTime() : 0;
let needsAttention = false;
if (user.role === '담당') {
needsAttention = itemStatuses.some(function (s) {
const isMine = String(s.manager).trim() === String(user.name).trim();
if (!isMine) return false;
if (!s.confirmed) return true;
// 5-4: 이미 시작한 스레드라도, 남이 단 새 답글이 마지막 확인 이후에 있으면 알림 필요
return !!s.lastCommentAuthorEmail && s.lastCommentAuthorEmail !== user.email &&
new Date(s.lastCommentAt).getTime() > lastCheckedMs;
});
} else if (user.role === '팀장' || user.role === '임원') {
needsAttention = itemStatuses.some(function (s) {
// 버그 수정: 담당이 아직 최초 댓글도 안 단 상태면 기간(뉴스피드출력기간) 무관하게
// 팀장/임원도 계속 노출돼야 한다(그래야 확인 요청을 할 수 있음). 이 분기가 없어서
// 팀장/임원은 7일 초과 미확인 게시물이 안 보이던 버그였음.
if (!s.confirmed) return true;
// 5-4: commentCount<=1 휴리스틱 대신, 마지막 댓글 작성자가 본인이 아니고
// 마지막 확인 이후에 달렸으면 답글 필요로 판단(양방향 대응)
return !!s.lastCommentAuthorEmail && s.lastCommentAuthorEmail !== user.email &&
new Date(s.lastCommentAt).getTime() > lastCheckedMs;
});
}

return {
post: post,
items: itemStatuses,
confirmedCount: confirmedCount,
totalCount: itemStatuses.length,
needsAttention: needsAttention
};
}

/**
* action: 'getFeed' — 미확인(또는 대댓글 필요) 우선 + 최신순 정렬,
* 숫자 오프셋 기반 커서 페이지네이션(body.cursor, body.limit).
*/
/**
* B. 실시간 댓글 폴링용 경량 API.
* handleGetFeed_와 완전히 동일한 buildFeedEntry_ 계산을 재사용해서 배지(totalNeedsAttention) 로직이
* 두 갈래로 갈라지지 않게 한다. 응답은 품목별 {postId, itemId, commentCount, lastCommentAt} 배열 +
* totalNeedsAttention만 가벼운 필드로 반환 (기사 제목/요약 등 무거운 필드는 제외).
*/
function handlePollSignal_(user, body) {
const allPosts = getAllPosts_();
const allItems = getAllItems_();
const allComments = getAllComments_();
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});
const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});

let totalNeedsAttentionCount = 0;
const signatures = [];
allPosts.forEach(function (post) {
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (!entry) return;
if (entry.needsAttention) totalNeedsAttentionCount++;
entry.items.forEach(function (it) {
signatures.push({
postId: post.id,
itemId: it.itemId,
commentCount: it.commentCount,
lastCommentAt: it.lastCommentAt
});
});
});

return jsonResponse_({
ok: true,
totalNeedsAttention: totalNeedsAttentionCount,
signatures: signatures
});
}

function handleGetFeed_(user, body) {
const cursor = Number(body.cursor) || 0;
const limit = Number(body.limit) || 25;

// 뉴스피드출력기간(일): 설정 시트 값, 기본 14일. 시황게시물보관기간(삭제 기준)과는 별개 개념.
// 메인 피드 노출 기준은 needsAttention(역할별 답변대기 여부)과 무관하게 이 기간 하나만 사용한다.
// 단, 품목 중 하나라도 담당이 아직 첫 댓글을 안 단 게시물(hasUnconfirmed)은 기간이 지나도 계속 노출한다
// (담당이 반드시 확인하도록 유도하는 목적). 기간이 지나 노출 안 되는 게시물은 삭제되는 게 아니라
// 알림함(getNotifications)을 통해서만 접근 가능하다.
const feedDisplayDays = Number(getSetting_('뉴스피드출력기간')) || 14;
const feedCutoff = new Date(Date.now() - feedDisplayDays * 24 * 60 * 60 * 1000);

const allPosts = getAllPosts_();
const allItems = getAllItems_();
const allComments = getAllComments_();
// 5-1/5-2 성능: 댓글을 postId별로 미리 그룹핑(O(posts×comments) 방지)
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});

// A. 댓글 예열 최적화: getUserTeam_ 은 CacheService.get()을 매번 호출하는 실제 네트워크 호출이라
// 댓글마다 반복 호출하면 안 됨. 전체 댓글의 "고유 작성자 이메일"만 추려서 딱 한 번씩만 조회 후
// 메모리 맵으로 buildFeedEntry_에 전달한다 (호출 횟수가 댓글 수가 아니라 사용자 수에 비례하게 됨 - 사용자 수가 늘어도 안전).
const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});

const entries = [];
let totalNeedsAttentionCount = 0;
allPosts.forEach(function (post) {
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (!entry) return;
if (entry.needsAttention) totalNeedsAttentionCount++;
const hasUnconfirmed = entry.items.some(function (it) { return !it.confirmed; });
// 담당 미확인 품목이 있으면 기간 무관 노출, 아니면 뉴스피드출력기간 이내일 때만 노출
if (hasUnconfirmed || new Date(post.createdAt) >= feedCutoff) {
entries.push(entry);
}
});

entries.sort(function (a, b) {
return new Date(b.post.createdAt) - new Date(a.post.createdAt);
});

const page = entries.slice(cursor, cursor + limit);
const nextCursor = cursor + limit < entries.length ? cursor + limit : null;

return jsonResponse_({
ok: true,
posts: page.map(function (e) {
return {
id: e.post.id,
materialCode: e.post.materialCode,
materialName: e.post.materialName,
title: e.post.title,
summary: e.post.summary,
link: e.post.link,
pubDate: e.post.pubDate,
createdAt: e.post.createdAt,
confirmedCount: e.confirmedCount,
totalCount: e.totalCount,
needsAttention: e.needsAttention,
viewOnly: e.viewOnly, // 4-5(2026-12-23): 보기 전용 리포트만 true, 그 밖엔 빠짐
items: e.items
};
}),
nextCursor: nextCursor,
totalNeedsAttention: totalNeedsAttentionCount
});
}

/**
* 사용자팀마스터 F열(마지막확인일시)을 갱신.
*/
function updateUserLastChecked_(email, date) {
const sheet = getSheetObj_(SHEET_USER);
const data = getSheetValues_(SHEET_USER);

for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim().toLowerCase() === String(email).trim().toLowerCase()) {
sheet.getRange(i + 1, 6).setValue(date);
invalidateSheetCache_(SHEET_USER);
break;
}
}
}

/**
* action: 'markChecked' — 알림함을 열람했다는 시점을 기록.
* 팀장/임원의 '새 게시물 수' 판단 기준(마지막확인일시)을 갱신한다.
*/
function handleMarkChecked_(user, body) {
const now = new Date();
updateUserLastChecked_(user.email, now);
cacheUser_(user.email, Object.assign({}, user, { lastCheckedAt: now }));
return jsonResponse_({ ok: true });
}

function handleClientDebugLog_(user, body) {
try {
Logger.log('[CLIENT_DEBUG] ' + user.email + ' :: ' + JSON.stringify(body));
writeClientDebugLog_(user, body);
} catch (e) {}
return jsonResponse_({ ok: true });
}

function writeClientDebugLog_(user, body) {
try {
// [2026-08-13] apiDelay 로그는 서버가 느려질수록(재시도 라운드마다) 더 많이 발생하는데,
// 이 로그 자체를 같은 스프레드시트에 계속 appendRow/deleteRows 하는 것이 쓰기 부하를 더해
// 지연을 악화시키는 역설을 만든다. 사용자당 20초에 최대 1건으로 제한해 시트 쓰기 폭주를 막는다.
// (2026-08-12 sendBeacon 수정으로 apiDelay 로그가 처음으로 정상 적재되기 시작하면서 드러남)
if (body && body.kind === 'apiDelay') {
const rlCache = CacheService.getScriptCache();
const rlKey = 'dbglogrl_' + user.email;
if (rlCache.get(rlKey)) return;
rlCache.put(rlKey, '1', 20);
}
const ss = getSS_();
let sheet = ss.getSheetByName('디버그로그');
if (!sheet) {
sheet = ss.insertSheet('디버그로그');
sheet.appendRow(['시각', '이메일', '내용']);
}
sheet.appendRow([new Date(), user.email, JSON.stringify(body)]);
const lastRow = sheet.getLastRow();
if (lastRow > 3001) {
sheet.deleteRows(2, lastRow - 3001);
}
} catch (e) {}
}

/**
* [2026-09-09] 로그인 지연 원인 진단이 끝나 TEMP-DIAG 기능(writeLoginDiagLog_/
* flushLoginDiagQueue_/installLoginDiagFlushTrigger, 2026-08-05 추가)을 제거했다.
* 이 함수는 그 정리 작업의 마지막 단계로 딱 1회만 수동 실행하면 된다 — 코드에서
* flushLoginDiagQueue_ 함수 자체를 지워도 이미 설치된 시간 트리거(5분 주기)는 자동으로
* 없어지지 않으므로, Apps Script 편집기에서 이 함수를 실행해 그 트리거를 명시적으로
* 지워야 한다. 이미 지워진 뒤 다시 실행해도(트리거가 없으면 그냥 아무 일도 안 함) 안전하다.
* '로그인진단로그' 시트는 코드로 지우지 않는다 — 그동안의 진단 기록이라 필요 없어지면
* 직접 시트를 삭제하거나 이름을 바꿔 보관할지 재홍님이 결정한다.
*/
function removeLoginDiagFlushTrigger_() {
let removed = 0;
ScriptApp.getProjectTriggers().forEach(function (t) {
if (t.getHandlerFunction() === 'flushLoginDiagQueue_') {
ScriptApp.deleteTrigger(t);
removed++;
}
});
Logger.log('removeLoginDiagFlushTrigger_: 트리거 ' + removed + '개 제거 완료');
}

function doGet(e) {
try {
const params = (e && e.parameter) ? e.parameter : {};
if (params.action === 'readClientDebugLogs' && params.key === 'mro-debug-9f31ac72') {
const ss = getSS_();
const sheet = ss.getSheetByName('디버그로그');
if (!sheet) return ContentService.createTextOutput(JSON.stringify({ ok: true, rows: [] })).setMimeType(ContentService.MimeType.JSON);
const data = sheet.getDataRange().getValues();
const rows = data.slice(1).map(function (r) { return { at: String(r[0]), email: r[1], body: r[2] }; });
return ContentService.createTextOutput(JSON.stringify({ ok: true, rows: rows })).setMimeType(ContentService.MimeType.JSON);
}
return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'NOT_FOUND' })).setMimeType(ContentService.MimeType.JSON);
} catch (err) {
return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) })).setMimeType(ContentService.MimeType.JSON);
}
}

/**
* action: 'getNotifications' — 역할별로 다른 배지/목록 구성.
* 소장: 아직 최초 확인 댓글을 안 단 게시물 목록.
* 팀장/임원: 새 게시물(마지막확인일시 이후 등록) + 대댓글 필요 스레드.
*/
function handleGetNotifications_(user, body) {
const allPosts = getAllPosts_();
const allItems = getAllItems_();
const allComments = getAllComments_();
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});

const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});

const entries = [];
allPosts.forEach(function (post) {
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (entry && !entry.viewOnly) entries.push(entry); // 4-5: 보기 전용은 알림 대상 아님
});

entries.sort(function (a, b) { return new Date(b.post.createdAt) - new Date(a.post.createdAt); });
if (user.role === '담당') {
const activeManagersByName = {};
getSheetValues_(SHEET_USER).slice(1).forEach(function (row) {
const name = String(row[1] || '').trim();
if (name && !(name in activeManagersByName)) activeManagersByName[name] = String(row[4] || '').trim() === '활성';
});
entries.forEach(function (e) {
e.items = e.items.filter(function (it) {
const managerName = String(it.manager || '').trim();
if (!activeManagersByName[managerName]) return true;
return managerName === String(user.name || '').trim();
});
e.confirmedCount = e.items.filter(function (s) { return s.confirmed; }).length;
e.totalCount = e.items.length;
});
}

function toNotification(e) {
return {
postId: e.post.id,
materialName: e.post.materialName,
title: e.post.title,
summary: e.post.summary,
createdAt: e.post.createdAt,
items: e.items,
confirmedCount: e.confirmedCount,
totalCount: e.totalCount,
needsAttention: e.needsAttention
};
}

return jsonResponse_({
ok: true,
count: entries.length,
items: entries.map(toNotification)
});
}

/**
* [테스트] getPostById 응답에 materialCode/link/pubDate/confirmedCount/totalCount가
* 정상적으로 포함되는지 실제 데이터로 확인 (알림함 -> 새 게시글 클릭 시 "기사 원문 보기"가
* 사라지던 버그의 수정 검증용). Apps Script 편집기에서 직접 실행.
*/
function testGetPostByIdFields() {
const allPosts = getAllPosts_();
if (!allPosts.length) { Logger.log('테스트 불가: 시황게시물이 비어 있습니다.'); return; }
const target = allPosts.find(function (p) { return p.link; }) || allPosts[0];

const userData = getSheetValues_(SHEET_USER);
let execUser = null;
for (let i = 1; i < userData.length; i++) {
if (userData[i][2] === '임원' && userData[i][4] === '활성') {
execUser = { email: userData[i][0], name: userData[i][1], role: userData[i][2], team: userData[i][3], status: userData[i][4] };
break;
}
}
if (!execUser) { Logger.log('테스트 불가: 활성 임원 사용자를 찾지 못했습니다.'); return; }

const res = handleGetPostById_(execUser, { postId: target.id });
const json = JSON.parse(res.getContent());
if (!json.ok || !json.post) {
Logger.log('결과: 실패!! getPostById 응답 자체가 ok:false 입니다. (' + JSON.stringify(json) + ')');
return;
}
const p = json.post;
Logger.log('[테스트 대상] postId=' + target.id + ', materialName=' + p.materialName);
Logger.log('materialCode=' + p.materialCode + ', link="' + p.link + '", pubDate=' + p.pubDate + ', confirmedCount=' + p.confirmedCount + ', totalCount=' + p.totalCount);

const hasAllFields = ('materialCode' in p) && ('link' in p) && ('pubDate' in p) && ('confirmedCount' in p) && ('totalCount' in p);
const linkNonEmptyIfSourcePostHasLink = !target.link || (p.link === target.link);
if (hasAllFields && linkNonEmptyIfSourcePostHasLink) {
Logger.log('결과: 통과 - materialCode/link/pubDate/confirmedCount/totalCount가 모두 정상 포함됨 (기사 원문 보기·확인건수 버그 수정 확인).');
} else {
Logger.log('결과: 실패!! 여전히 일부 항목이 빠져 있거나 값이 원본과 다릅니다.');
}
}

function handleGetPostById_(user, body) {
const postId = body.postId;
if (!postId) return jsonResponse_({ ok: false, error: 'MISSING_POST_ID' });
const allPosts = getAllPosts_();
const post = allPosts.find(function (p) { return p.id === postId; });
if (!post) return jsonResponse_({ ok: false, error: 'NOT_FOUND' });
const allItems = getAllItems_();
const allComments = getAllComments_();
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});
const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (!entry) return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
// 2026-08-19: getFeed/buildCommentUpdateResponse_와 동일한 게시물 응답 형태로 맞춤.
// 이전에는 materialCode/link/pubDate/confirmedCount/totalCount가 빠져 있어,
// 알림함 등에서 아직 로드되지 않은 게시물을 getPostById로 불러올 때
// "기사 원문 보기" 버튼과 확인 건수(확인 0/N)가 잘못 표시되는 문제가 있었음.
return jsonResponse_({
ok: true,
post: {
id: entry.post.id,
materialCode: entry.post.materialCode,
materialName: entry.post.materialName,
title: entry.post.title,
summary: entry.post.summary,
link: entry.post.link,
pubDate: entry.post.pubDate,
createdAt: entry.post.createdAt,
confirmedCount: entry.confirmedCount,
totalCount: entry.totalCount,
needsAttention: entry.needsAttention,
items: entry.items
}
});
}

/**
* action: 'generateReportPrompt' — 시황게시물 1건을 바탕으로, 외부 AI(Claude/Gemini 등)에
* 그대로 붙여넣어 고급 리서치 보고서를 작성하게 만드는 "프롬프트 자체"를 생성한다(2026-09-04).
* AI 뉴스 요약을 다시 만들거나 원문을 재분석하지 않고, 이미 저장된 시황게시물의
* 원자재명/제목/AI요약/링크(C~F열, getAllPosts_ 반환값 기준)만 입력값으로 쓴다.
* AI 호출은 여기서 "보고서 작성용 프롬프트 생성" 한 번만 발생한다.
*
* 메타 프롬프트 템플릿은 코드가 아니라 '설정' 시트('보고서프롬프트템플릿' 키)에서 읽는다 —
* 재홍님이 시트에서 직접 문구를 수정하면 코드 재배포 없이 모든 게시물에 바로 반영된다.
* 템플릿 안의 {원자재명}/{제목}/{AI요약}/{링크} 플레이스홀더를 실제 값으로 치환해 호출한다.
*
* 열람 권한은 handleGetPostById_와 동일한 방식(buildFeedEntry_)으로 확인한다 — 이 게시물이
* 피드에서 안 보이는 사용자는 프롬프트도 생성할 수 없다.
*
* 이 액션은 hedge/재시도 대상(RETRYABLE_API_ACTIONS)에 절대 넣지 않는다(프론트 원칙) — AI 호출은
* 조회보다 오래 걸려서, hedge를 적용하면 suggestMaterials와 같은 중복 호출 문제가 재발한다.
*/
function handleGenerateReportPrompt_(user, body) {
const postId = body.postId;
if (!postId) return jsonResponse_({ ok: false, error: 'MISSING_POST_ID' });

// 2026-12-24 5-가-2: 관리자는 리포트(준비 중 포함)에서 바로 생성 — 리포트 화면은 관리자 전용이고, 준비 리포트는 getAllPosts_에 없다.
// 템플릿·AI 호출은 같다. 관리자가 아니거나 뉴스면 예전 그대로(피드에서 보이는 게시물만).
const adminPost = isAdminUser_(user) ? findPost_(postId, true) : null;
if (adminPost && adminPost.kind === '리포트') return jsonResponse_(reportPromptFor_(adminPost, postId));

const allPosts = getAllPosts_();
const post = allPosts.find(function (p) { return p.id === postId; });
if (!post) return jsonResponse_({ ok: false, error: 'NOT_FOUND' });

const allItems = getAllItems_();
const allComments = getAllComments_();
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});
const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (!entry) return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
return jsonResponse_(reportPromptFor_(post, postId));
}

// 템플릿({원자재명}/{제목}/{AI요약}/{링크}) → AI 한 번 → { ok, prompt } (handleGenerateReportPrompt_에서 나눔 — 내용 그대로)
function reportPromptFor_(post, postId) {
const template = getSetting_('보고서프롬프트템플릿');
if (!template) {
console.error('handleGenerateReportPrompt_: 설정 시트에 "보고서프롬프트템플릿" 값이 없음');
return { ok: false, error: 'TEMPLATE_NOT_CONFIGURED' };
}

const metaPrompt = template
.replace(/\{원자재명\}/g, post.materialName || '')
.replace(/\{제목\}/g, post.title || '')
.replace(/\{AI요약\}/g, post.summary || '')
.replace(/\{링크\}/g, post.link || '');

const generatedPrompt = callAI_(metaPrompt);
if (!generatedPrompt) {
console.error('handleGenerateReportPrompt_: callAI_ 실패 (postId=' + postId + ')');
return { ok: false, error: 'AI_GENERATE_FAILED' };
}

return { ok: true, prompt: generatedPrompt.trim() };
}

/**
* 사용자팀마스터에서 이름으로 사용자 조회(담당소장 검증용).
*/
function findUserByName_(name) {
const data = getSheetValues_(SHEET_USER);

for (let i = 1; i < data.length; i++) {
const row = data[i];
if (String(row[1]).trim() === String(name).trim()) {
return { email: row[0], name: row[1], role: row[2], team: row[3], status: row[4] };
}
}
return null;
}

/**
* action: 'upsertItem' — 품목 등록/수정. 팀장만 가능.
* itemId가 있으면 수정, 없으면 신규 등록(사용자가 입력한 MP자재코드를 그대로 A열에 저장).
* 담당소장은 요청한 팀장과 같은 팀 소속이어야 하며, 팀/지역은 그 담당소장의
* 소속팀으로 자동 입력한다(사람이 직접 입력하지 않음 — 스크립트 전용 컬럼).
*/
function handleUpsertItem_(user, body) {
if (user.role !== '팀장') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}

const itemId = body.itemId || '';
const customer = body.customer;
const itemName = body.itemName;
const manager = body.manager;
const materials = Array.isArray(body.materials) ? body.materials.join(', ') : (body.materials || '');
const status = body.status || '활성';
const materialCode = String(body.materialCode || '').trim();
// 신규 고객사코드. 고객사가 아직 고객사마스터에 없을 때만 값이 들어온다 - 신규 고객사 등록을
// 이 함수 안에서 품목 등록/수정과 함께 원자적으로 처리하기 위함(2026-08-19, 아래 참고).
const newCustomerCode = String(body.newCustomerCode || '').trim();

if (!customer || !itemName || !manager) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

const managerUser = findUserByName_(manager);
if (!managerUser) {
return jsonResponse_({ ok: false, error: 'MANAGER_NOT_FOUND' });
}
if (String(managerUser.team).trim() !== String(user.team).trim()) {
return jsonResponse_({ ok: false, error: 'MANAGER_NOT_IN_YOUR_TEAM' });
}

const team = managerUser.team;
const sheet = getSheetObj_(SHEET_ITEM);
const customerExists = !!findCustomerByName_(customer);

if (!customerExists && !newCustomerCode) {
return jsonResponse_({ ok: false, error: 'CUSTOMER_NOT_FOUND' });
}

if (!itemId && !materialCode) {
return jsonResponse_({ ok: false, error: 'MISSING_MATERIAL_CODE' });
}

const lock = LockService.getScriptLock();
const gotLock = lock.tryLock(10000);
if (!gotLock) {
return jsonResponse_({ ok: false, error: 'LOCK_TIMEOUT' });
}

// 2026-08-19: 신규 고객사 등록 + 품목 등록/수정을 하나의 Lock 구간에서 원자적으로 처리.
// 예전에는 프론트엔드가 upsertCustomer → upsertItem을 별도의 두 요청으로 순차 호출했는데,
// 첫 번째 요청(고객사 등록)이 성공한 뒤 두 번째 요청(품목 등록/수정)이 네트워크 오류 등으로
// 실패하면 고객사만 영구히 남고 품목은 등록되지 않는 불일치가 생겼다(실사용 중 발견: 신규
// 고객사 "동양산업(주)" 등록 후 품목 등록이 네트워크 오류로 실패했으나 고객사는 그대로 남음).
// 이제는 "이번 호출로 새로 만든 고객사"를 createdCustomerCode에 추적해서, 그 이후 어떤
// 이유로든(검증 실패든 예기치 못한 예외든) 최종 result가 실패이면 방금 만든 고객사 행을
// 삭제해 되돌린다. 원래부터 있던 고객사는 이 되돌리기 대상이 절대 아니다.
let createdCustomerCode = null;
let result;
try {
try {
if (!customerExists) {
if (findCustomerByName_(customer)) {
result = { ok: false, error: 'CUSTOMER_ALREADY_EXISTS' };
} else if (findCustomerByCode_(newCustomerCode)) {
result = { ok: false, error: 'CUSTOMER_CODE_ALREADY_EXISTS' };
} else {
const customerSheet = getSheetObj_('고객사마스터');
customerSheet.appendRow([newCustomerCode, customer, manager]);
invalidateSheetCache_('고객사마스터');
createdCustomerCode = newCustomerCode;
}
}

if (!result) {
if (itemId) {
const data = getSheetValues_(SHEET_ITEM);
let found = false;
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim() === String(itemId).trim()) {
const oldMaterials = data[i][5];
const materialsChanged = normalizeMaterialsForCompare_(oldMaterials) !== normalizeMaterialsForCompare_(materials);
sheet.getRange(i + 1, 2, 1, 6).setValues([[customer, itemName, manager, team, materials, status]]);
if (materialsChanged) {
sheet.getRange(i + 1, 9).setValue(new Date());
sheet.getRange(i + 1, 9).setNumberFormat('yyyy-mm-dd hh:mm:ss');
}
SpreadsheetApp.flush();
invalidateSheetCache_(SHEET_ITEM);
found = true;
break;
}
}
result = found
? { ok: true, itemId: itemId, mode: 'updated' }
: { ok: false, error: 'ITEM_NOT_FOUND' };
} else if (getItemById_(materialCode)) {
result = { ok: false, error: 'MATERIAL_CODE_ALREADY_EXISTS' };
} else {
const now = new Date();
sheet.appendRow([materialCode, customer, itemName, manager, team, materials, status, now]);
SpreadsheetApp.flush();
const newRow = sheet.getLastRow();
sheet.getRange(newRow, 8).setNumberFormat('yyyy-mm-dd');
invalidateSheetCache_(SHEET_ITEM);
result = { ok: true, itemId: materialCode, mode: 'created' };
}
}
} catch (err) {
// 등록/수정 로직 중 예기치 못한 예외가 나도 아래 보정 로직으로 흘러가도록 여기서 삼킨다.
result = { ok: false, error: 'SERVER_ERROR', detail: String(err) };
}

if (result && !result.ok && createdCustomerCode) {
try {
const customerSheet = getSheetObj_('고객사마스터');
const customerData = getSheetValues_('고객사마스터');
for (let i = 1; i < customerData.length; i++) {
if (String(customerData[i][0]).trim() === createdCustomerCode) {
customerSheet.deleteRow(i + 1);
invalidateSheetCache_('고객사마스터');
break;
}
}
} catch (rollbackErr) {
// 보정(롤백) 자체가 실패해도 원래 오류(result)는 그대로 반환한다.
}
}

return jsonResponse_(result);
} finally {
lock.releaseLock();
}
}

/**
* action: 'suggestMaterials' — 품목명 기준 AI 원자재 추천(재요청 버튼용). 팀장만 가능.
*/
function handleSuggestMaterials_(user, body) {
if (user.role !== '팀장') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const itemName = body.itemName;
if (!itemName) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
const result = suggestRawMaterials(itemName, 'app');
if (!result) {
return jsonResponse_({ ok: false, error: 'AI_SUGGEST_FAILED' });
}
return jsonResponse_({ ok: true, materials: result.korean });
}

function findCustomerByName_(customerName) {
const data = getSheetValues_('고객사마스터');

for (let i = 1; i < data.length; i++) {
if (String(data[i][1]).trim() === String(customerName).trim()) {
return { code: data[i][0], name: data[i][1], manager: data[i][2] };
}
}
return null;
}

function findCustomerByCode_(code) {
const data = getSheetValues_('고객사마스터');
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim() === String(code).trim()) {
return { code: data[i][0], name: data[i][1], manager: data[i][2] };
}
}
return null;
}

function testIssueToken_() {
resetRequestCache_();
const user = findUser_('typark@nkmro.com');
const token = Utilities.getUuid();
CacheService.getScriptCache().put('session_' + token, user.email, 21600);
Logger.log('TOKEN:' + token);
}

/**
* action: 'getSettings' — 설정 조회. 재홍님 개인 이메일 전용(역할 시스템과 무관).
*/
function handleGetSettings_(user, body) {
const data = getSheetValues_(SHEET_SETTING);
const settings = {};
const descriptions = {};
for (let i = 1; i < data.length; i++) {
const key = data[i][0];
if (!key) continue;
settings[key] = data[i][1];
descriptions[key] = data[i][2] || '';
}
return jsonResponse_({ ok: true, settings: settings, descriptions: descriptions });
}
function handleUpdateSettings_(user, body) {
if (String(user.email).trim().toLowerCase() !== ADMIN_EMAIL) {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const updates = body.settings;
if (!updates || typeof updates !== 'object') {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}

const sheet = getSheetObj_(SHEET_SETTING);
const data = getSheetValues_(SHEET_SETTING);
const updatedKeys = [];
const unknownKeys = [];

Object.keys(updates).forEach(function (key) {
let found = false;
for (let i = 1; i < data.length; i++) {
if (data[i][0] === key) {
sheet.getRange(i + 1, 2).setValue(updates[key]);
updatedKeys.push(key);
found = true;
break;
}
}
if (!found) unknownKeys.push(key);
});

invalidateSheetCache_(SHEET_SETTING);

return jsonResponse_({ ok: true, updatedKeys: updatedKeys, unknownKeys: unknownKeys });
}
// ==== 사용자 현황 (관리자 전용) ====
function handleGetUsers_(user, body) {
var isAdmin = String(user.email).trim().toLowerCase() === ADMIN_EMAIL;
var isScopedRole = (user.role === '담당' || user.role === '팀장');
if (!isAdmin && !isScopedRole) {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const rows = getSheetValues_('사용자팀마스터');
const users = [];
for (let i = 1; i < rows.length; i++) {
const row = rows[i];
if (!row[0]) continue;
if (!isAdmin && String(row[3]).trim() !== String(user.team).trim()) continue;
users.push({
row: i + 1,
email: row[0],
name: row[1],
role: row[2],
team: row[3],
status: row[4]
});
}
return jsonResponse_({ ok: true, users: users });
}

function handleUpdateUser_(user, body) {
if (String(user.email).trim().toLowerCase() !== ADMIN_EMAIL) {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const rowNum = Number(body.row);
if (!rowNum || rowNum < 2) {
return jsonResponse_({ ok: false, error: 'INVALID_ROW' });
}
const VALID_ROLES = ['일반', '담당', '팀장', '임원'];
const VALID_TEAMS = ['동부', '서부', '중부', '영업지원', '소싱', '본사'];
const VALID_STATUS = ['활성', '비활성'];
if (body.role !== undefined && VALID_ROLES.indexOf(body.role) === -1) {
return jsonResponse_({ ok: false, error: 'INVALID_ROLE' });
}
if (body.team !== undefined && VALID_TEAMS.indexOf(body.team) === -1) {
return jsonResponse_({ ok: false, error: 'INVALID_TEAM' });
}
if (body.status !== undefined && VALID_STATUS.indexOf(body.status) === -1) {
return jsonResponse_({ ok: false, error: 'INVALID_STATUS' });
}
const sheet = getSheetObj_('사용자팀마스터');
if (body.name !== undefined && String(body.name).trim() !== '') {
sheet.getRange(rowNum, 2).setValue(String(body.name).trim());
}
if (body.role !== undefined) sheet.getRange(rowNum, 3).setValue(body.role);
if (body.team !== undefined) sheet.getRange(rowNum, 4).setValue(body.team);
if (body.status !== undefined) sheet.getRange(rowNum, 5).setValue(body.status);
invalidateSheetCache_('사용자팀마스터');
return jsonResponse_({ ok: true });
}

// ==== 댓글 확인이력 (알림함 '댓글 필요' 정확도 개선용) ====
function setupThreadSeenSheet_() {
const ss = getSS_();
let sheet = ss.getSheetByName(SHEET_THREAD_SEEN);
if (!sheet) {
sheet = ss.insertSheet(SHEET_THREAD_SEEN);
sheet.getRange(1, 1, 1, 4).setValues([['이메일', 'postId', 'itemId', '확인시각']]);
}
}

function getThreadSeenMap_(email) {
const data = getSheetValues_(SHEET_THREAD_SEEN);
const map = {};
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).toLowerCase() === String(email).toLowerCase()) {
map[data[i][1] + '-' + data[i][2]] = data[i][3];
}
}
return map;
}

function handleGetThreadSeen_(user, body) {
const map = getThreadSeenMap_(user.email);
return jsonResponse_({ ok: true, seenMap: map });
}

function handleMarkThreadSeen_(user, body) {
const postId = String(body.postId || '');
const itemId = String(body.itemId || '');
if (!postId || !itemId) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
const lock = LockService.getScriptLock();
lock.waitLock(5000);
try {
const sheet = getSheetObj_(SHEET_THREAD_SEEN);
const data = getSheetValues_(SHEET_THREAD_SEEN);
const now = new Date().toISOString();
let found = false;
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).toLowerCase() === String(user.email).toLowerCase() && String(data[i][1]) === postId && String(data[i][2]) === itemId) {
sheet.getRange(i + 1, 4).setValue(now);
found = true;
break;
}
}
if (!found) {
sheet.appendRow([user.email, postId, itemId, now]);
}
invalidateSheetCache_(SHEET_THREAD_SEEN);
} finally {
lock.releaseLock();
}
return jsonResponse_({ ok: true });
}

// ==== 품목 관리 페이지 (팀장 전용): 목록 조회 + 신규 고객사 등록 ====
function handleGetItems_(user, body) {
if (user.role !== '팀장' && user.role !== '담당') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const isAdmin = String(user.email).trim().toLowerCase() === ADMIN_EMAIL;
const data = getSheetValues_(SHEET_ITEM);
const items = [];
for (let i = 1; i < data.length; i++) {
const row = data[i];
if (!row[0]) continue;
if (!isAdmin && String(row[4]).trim() !== String(user.team).trim()) continue;
items.push({
itemId: String(row[0]),
customer: row[1],
itemName: row[2],
manager: row[3],
team: row[4],
materials: row[5],
status: row[6]
});
}
var resultItems = items;
if (user.role === '담당') {
resultItems = items.filter(function (it) { return it.team === user.team; });
} else if (user.role === '팀장') {
var scope = getSetting_('팀장_열람범위');
if (scope !== '전체') {
resultItems = items.filter(function (it) { return it.team === user.team; });
}
}
return jsonResponse_({ ok: true, items: resultItems });
}

function handleGetCustomers_(user, body) {
if (user.role !== '팀장') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const data = getSheetValues_('고객사마스터');
const customers = [];
for (let i = 1; i < data.length; i++) {
const row = data[i];
if (!row[1]) continue;
customers.push({ code: row[0], name: row[1], manager: row[2] });
}
return jsonResponse_({ ok: true, customers: customers });
}

function handleUpsertCustomer_(user, body) {
if (user.role !== '팀장') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const name = String(body.name || '').trim();
const code = String(body.code || '').trim();
const manager = String(body.manager || '').trim();
if (!name || !code) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
const lock = LockService.getScriptLock();
const gotLock = lock.tryLock(10000);
if (!gotLock) {
return jsonResponse_({ ok: false, error: 'LOCK_TIMEOUT' });
}
try {
// 2026-08-19: 이름/코드 중복 확인을 Lock 획득 이후로 이동.
// 기존에는 '중복확인 → Lock 획득 → appendRow' 순서라 동시 요청 두 개가
// 모두 중복확인을 통과한 뒤 같은 이름/코드로 두 번 등록될 수 있는 race condition이 있었음.
// 이제는 중복확인 + 등록 전체가 하나의 Lock 구간에서 원자적으로 처리됨.
// 또한 A열 코드는 임의 생성('WEB'+timestamp) 대신 사용자가 입력한 사내 시스템 코드를 그대로 쓰고,
// C열 담당자도 함께 저장해 신규 고객사 등록 시 담당자가 비어있던 문제를 해결함.
if (findCustomerByName_(name)) {
return jsonResponse_({ ok: false, error: 'CUSTOMER_ALREADY_EXISTS' });
}
if (findCustomerByCode_(code)) {
return jsonResponse_({ ok: false, error: 'CUSTOMER_CODE_ALREADY_EXISTS' });
}
const sheet = getSheetObj_('고객사마스터');
sheet.appendRow([code, name, manager]);
invalidateSheetCache_('고객사마스터');
return jsonResponse_({ ok: true, code: code, name: name, manager: manager });
} finally {
lock.releaseLock();
}
}

function handleGetTeamManagers_(user, body) {
if (user.role !== '팀장') {
return jsonResponse_({ ok: false, error: 'FORBIDDEN' });
}
const data = getSheetValues_(SHEET_USER);
const managers = [];
for (let i = 1; i < data.length; i++) {
const row = data[i];
if (!row[0]) continue;
const role = row[2];
const team = row[3];
const status = row[4];
if (role === '담당' && String(team).trim() === String(user.team).trim() && status === '활성') {
managers.push({ email: row[0], name: row[1] });
}
}
return jsonResponse_({ ok: true, managers: managers });
}

// ==== 비밀번호 주기적 강제 변경 ====
function setupPasswordExpirySheet_() {
const sheet = getSheetObj_(SHEET_USER);
const data = getSheetValues_(SHEET_USER);
const header = sheet.getRange(1, 9).getValue();
if (!header) {
sheet.getRange(1, 9).setValue('비밀번호변경일');
}
const now = new Date().toISOString();
for (let i = 1; i < data.length; i++) {
const existing = sheet.getRange(i + 1, 9).getValue();
if (!existing) {
sheet.getRange(i + 1, 9).setValue(now);
}
}
const settingSheet = getSheetObj_(SHEET_SETTING);
const settingData = getSheetValues_(SHEET_SETTING);
let hasSetting = false;
for (let i = 1; i < settingData.length; i++) {
if (String(settingData[i][0]).trim() === '비밀번호만료일수') { hasSetting = true; break; }
}
if (!hasSetting) {
settingSheet.appendRow(['비밀번호만료일수', '90', '비밀번호 강제 변경 주기(일). 코드 수정 없이 전환 가능']);
invalidateSheetCache_(SHEET_SETTING);
}
invalidateSheetCache_(SHEET_USER);
}

function handleChangePassword_(user, body) {
const currentPassword = String(body.currentPassword || '');
const newPassword = String(body.newPassword || '');
if (!currentPassword || !newPassword) {
return jsonResponse_({ ok: false, error: 'MISSING_FIELDS' });
}
if (newPassword.length < 6) {
return jsonResponse_({ ok: false, error: 'PASSWORD_TOO_SHORT' });
}
const fresh = findUser_(user.email);
if (!fresh) {
return jsonResponse_({ ok: false, error: 'USER_NOT_FOUND' });
}
if (fresh.passwordHash !== hashPassword_(currentPassword, user.email)) {
return jsonResponse_({ ok: false, error: 'WRONG_PASSWORD' });
}
const sheet = getSheetObj_(SHEET_USER);
const data = getSheetValues_(SHEET_USER);
let found = false;
for (let i = 1; i < data.length; i++) {
if (String(data[i][0]).trim().toLowerCase() === String(user.email).trim().toLowerCase()) {
sheet.getRange(i + 1, 7).setValue(hashPassword_(newPassword, user.email));
sheet.getRange(i + 1, 9).setValue(new Date().toISOString());
found = true;
break;
}
}
invalidateSheetCache_(SHEET_USER);
if (!found) {
return jsonResponse_({ ok: false, error: 'USER_NOT_FOUND' });
}
return jsonResponse_({ ok: true });
}

// ==== 알림함 전용: 담당 미확인(needsAttention) 게시물 전체 조회 (페이지네이션/기간 제한 없음) ====
function handleGetAttentionPosts_(user, body) {
const allPosts = getAllPosts_();
const allItems = getAllItems_();
const allComments = getAllComments_();

const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});

const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});

const results = [];
allPosts.forEach(function (post) {
const entry = buildFeedEntry_(user, post, allItems, commentsByPost, teamByEmail);
if (!entry) return;
const hasUnconfirmed = (entry.items || []).some(function (it) { return !it.confirmed; });
if (hasUnconfirmed) results.push(entry);
});

results.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });

return jsonResponse_({ ok: true, posts: results });
}

function testGmailAuthReauth() {
GmailApp.sendEmail(ADMIN_EMAIL, '[MRO 워크허브] 권한 재승인 테스트', '이 메일이 도착했다면 Gmail 발송 권한이 정상 복구된 것입니다.', { from: ADMIN_EMAIL, name: 'MRO 워크허브' });
}

/**
* ===== 일일 백업 (2026-07-28 추가) =====
* 매시간 실행되는 트리거에서 호출됨. 설정 시트의 '백업시각'(0~23) 값과
* 현재 시각이 일치하고, 오늘 아직 백업을 안 했으면 실제 백업을 수행한다.
* - DB(스프레드시트) 사본
* - 백엔드(이 Apps Script 프로젝트) 사본
* - 백엔드 소스(Cloud Run 함수, GitHub raw index.js / package.json / lib/*.js) 텍스트 저장 (2026-09-07 추가)
* - 프론트(GitHub raw index.html / feed.html / manifest.json / sw.js) 텍스트 저장
* 저장 위치: "MRO자재시황관리시스템" 폴더(고정 ID) 안의 "MRO_백업" 폴더 > 오늘 날짜 하위 폴더.
* 15일보다 오래된 날짜 폴더는 자동 삭제(회전).
*/
const BACKUP_PARENT_FOLDER_ID = '1ZMSkoQtg5AFS0urC1529QpvXA2vpCKxk';
const BACKUP_RETENTION_DAYS = 15;
const BACKUP_FRONTEND_FILES = ['index.html', 'feed.html', 'manifest.json', 'sw.js'];
const BACKUP_GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/nkmro/mro-market-intelligence/main/';
// Cloud Run 함수 소스 (실제 파일 구조 기준 — main.py/Dockerfile 아님, Node.js 프로젝트)
const BACKUP_CLOUD_RUN_PATH = 'cloud-run/mro-functions/';
const BACKUP_CLOUD_RUN_FILES = [
'index.js',
'package.json',
'lib/auth.js',
'lib/feedEngine.js',
'lib/feedResponses.js',
'lib/pushSender.js',
'lib/sheetsClient.js',
'lib/writeIdempotency.js',
'lib/writeLock.js'
];
// 2026-11-25 재홍님 승인: 위 고정 목록 대신 GitHub에서 lib 폴더 목록을 읽어 전부 저장(새 lib 파일이 생겨도 자동 포함).
// 목록을 못 읽으면 위 고정 목록으로 대신한다. 저장소는 공개(2026-11-25 GitHub API로 확인) — 토큰 없이 하루 1번 호출.
const BACKUP_GITHUB_API_LIB = 'https://api.github.com/repos/nkmro/mro-market-intelligence/contents/cloud-run/mro-functions/lib?ref=main';
// Apps Script 소스(GitHub 미러) — 프로젝트 사본(2)이 만들어지지 않을 때도 소스가 남도록 글자 파일로 함께 저장(2026-11-25)
const BACKUP_APPS_SCRIPT_FILES = ['apps-script/Code.gs', 'apps-script/appsscript.json'];
// Firestore 백업 대상 GCP 프로젝트 (2026-09-07 추가, pushSubscriptions 주 1회 스냅샷용)
const GCP_PROJECT_ID = 'mro-market-intelligence';

function dailyBackupCheck_() {
// 2026-11-13: 새벽 시황 뉴스 수집 재발 방지 점검 — 자체 try/catch(점검이 실패해도 아래 백업 점검은 그대로 진행)
try {
runNewsWatchdog_();
} catch (wErr) {
Logger.log('runNewsWatchdog_ 오류: ' + wErr);
}
try {
const hourSetting = getSetting_('백업시각');
const targetHour = (hourSetting !== null && hourSetting !== '') ? Number(hourSetting) : 23;
const now = new Date();
const todayStr = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd');

if (now.getHours() !== targetHour) return; // 아직 백업 시각이 아님

const props = PropertiesService.getScriptProperties();
if (props.getProperty('lastBackupDate') === todayStr) return; // 오늘 이미 백업함

runDailyBackup_(todayStr);
props.setProperty('lastBackupDate', todayStr);
} catch (err) {
Logger.log('dailyBackupCheck_ 오류: ' + err);
}
}

// =====================================================================
// 2026-11-13 새벽 시황 뉴스 수집 재발 방지 점검 (재홍님 승인: 7시 전까지, 하루 3번, 모두 실패하면 메일)
// 11/13 1:24 collectMarketNews가 시작도 못 하고 0초 실패(로그 없음) → 함수 안의 "1시간 뒤 재실행"도 예약되지 않아
// 그날 뉴스가 0건이었다. 매시 8분 dailyBackupCheck_ 맨 앞에서 "오늘 수집이 끝났는지"를 보고, 안 끝났으면
// 1분 뒤 collectMarketNews를 한 번 예약한다. 스크립트 속성 키:
//   CMN_DONE_DATE   — 수집 함수가 게시 단계를 마치면 서울 날짜(yyyy-MM-dd)
//   CMN_START_AT    — 수집 함수 시작 시각(밀리초)
//   CATCHUP_TRIGGER_AT — 수집 함수 자신의 "1시간 뒤 재실행" 예약 시각(밀리초, CATCHUP_TRIGGER_ID와 함께)
//   CMN_WATCHDOG    — 점검 기록 JSON {date, count, triggerId, mailed} (날짜가 바뀌면 처음부터)
// =====================================================================
const NEWS_WATCHDOG_DONE_KEY_ = 'CMN_DONE_DATE';
const NEWS_WATCHDOG_START_KEY_ = 'CMN_START_AT';
const NEWS_WATCHDOG_STATE_KEY_ = 'CMN_WATCHDOG';
const NEWS_WATCHDOG_CUTOFF_HOUR_ = 7;              // 7시 점검까지(7시에는 다시 시도하지 않고 메일만)
const NEWS_WATCHDOG_MAX_RETRIES_ = 3;              // 하루 최대 다시 시도 횟수
const NEWS_WATCHDOG_RUNNING_MS_ = 15 * 60 * 1000;  // 시작 15분 이내 = 수집 중
const NEWS_WATCHDOG_CATCHUP_MS_ = 65 * 60 * 1000;  // 1시간 뒤 재실행 예약 65분 이내 = 대기 중

// 판단만 하는 순수 함수(시트·트리거·메일 없음 — 시험에서 가짜 날짜로 그대로 부른다).
// ctx = { today:'yyyy-MM-dd', hour:0~23(서울), nowMs, triggerHour, cutoffHour, maxRetries, runningMs, catchupMs,
//         blackout:true/false, doneDate, startAtMs, catchupAtMs, state:{date,count,triggerId,mailed} }
// 반환 { action:'none'|'retry'|'mail', reason, state(새 기록) }
function newsWatchdogDecide_(ctx) {
const old = ctx.state || {};
const st = old.date === ctx.today
? { date: ctx.today, count: Number(old.count) || 0, triggerId: old.triggerId || '', mailed: old.mailed === true }
: { date: ctx.today, count: 0, triggerId: old.triggerId || '', mailed: false }; // 날짜가 바뀌면 처음부터(지난 트리거 ID는 정리용으로만 남김)
const none = function (reason) { return { action: 'none', reason: reason, state: st }; };
// ① 오늘 이미 완료
if (ctx.doneDate === ctx.today) return none('DONE');
// ② 점검 시간 밖: 수집시각+1시 전, 또는 마감 시각 뒤
if (ctx.hour < Number(ctx.triggerHour) + 1 || ctx.hour > ctx.cutoffHour) return none('OUT_OF_WINDOW');
// ③ 수집 중단일(시황수집중단기간)
if (ctx.blackout === true) return none('BLACKOUT');
// ④ 수집이 도는 중이거나, 수집 함수 자신의 1시간 뒤 재실행이 대기 중
if (ctx.startAtMs && ctx.nowMs - Number(ctx.startAtMs) >= 0 && ctx.nowMs - Number(ctx.startAtMs) < ctx.runningMs) return none('RUNNING');
if (ctx.catchupAtMs && ctx.nowMs - Number(ctx.catchupAtMs) >= 0 && ctx.nowMs - Number(ctx.catchupAtMs) < ctx.catchupMs) return none('CATCHUP_PENDING');
// ⑤ 마감 시각이거나 오늘 다시 시도를 다 씀 → 메일 1번
if (ctx.hour >= ctx.cutoffHour || st.count >= ctx.maxRetries) {
if (st.mailed) return none('MAILED_ALREADY');
return { action: 'mail', reason: st.count >= ctx.maxRetries ? 'MAX_RETRIES' : 'CUTOFF', state: st };
}
// ⑥ 1분 뒤 수집 예약, 횟수 +1
st.count = st.count + 1;
return { action: 'retry', reason: 'RETRY_' + st.count, state: st };
}
// ==== newsWatchdogDecide_ 끝 ====

// 실제 점검(dailyBackupCheck_가 매시 부름). 완료됐거나 8시 이후면 설정 시트를 읽지 않고 바로 끝난다.
function runNewsWatchdog_() {
const props = PropertiesService.getScriptProperties();
const now = new Date();
const today = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd');
let state = {};
try { state = JSON.parse(props.getProperty(NEWS_WATCHDOG_STATE_KEY_) || '{}') || {}; } catch (e) { state = {}; }
// 지난번 점검이 만든 1분 뒤 예약 트리거(이미 실행됨)가 남아 있으면 먼저 정리 — 매일 1시 트리거·CATCHUP_TRIGGER_ID는 건드리지 않음
if (state.triggerId) {
const oldId = state.triggerId;
ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getUniqueId() === oldId) ScriptApp.deleteTrigger(t); });
state.triggerId = '';
props.setProperty(NEWS_WATCHDOG_STATE_KEY_, JSON.stringify(state));
}
if (props.getProperty(NEWS_WATCHDOG_DONE_KEY_) === today) return; // ① 빠른 종료
const hour = Number(Utilities.formatDate(now, 'Asia/Seoul', 'H'));
if (hour > NEWS_WATCHDOG_CUTOFF_HOUR_) return; // ② 빠른 종료(8시~23시)
const settings = getSettings_();
const dow = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCDay(); // 서울 요일(0=일) — collectMarketNews와 같은 식
const d = newsWatchdogDecide_({
today: today, hour: hour, nowMs: now.getTime(), triggerHour: settings.triggerHour,
cutoffHour: NEWS_WATCHDOG_CUTOFF_HOUR_, maxRetries: NEWS_WATCHDOG_MAX_RETRIES_,
runningMs: NEWS_WATCHDOG_RUNNING_MS_, catchupMs: NEWS_WATCHDOG_CATCHUP_MS_,
blackout: isInNewsBlackout_(Utilities.formatDate(now, 'Asia/Seoul', 'yyMMdd'), settings.newsBlackoutPeriods, dow),
doneDate: props.getProperty(NEWS_WATCHDOG_DONE_KEY_), startAtMs: Number(props.getProperty(NEWS_WATCHDOG_START_KEY_)) || 0,
catchupAtMs: Number(props.getProperty('CATCHUP_TRIGGER_AT')) || 0, state: state
});
const st = d.state;
if (d.action === 'retry') {
const t = ScriptApp.newTrigger('collectMarketNews').timeBased().after(60 * 1000).create();
st.triggerId = t.getUniqueId();
Logger.log('[수집점검] 오늘 수집 완료 기록이 없어 1분 뒤 collectMarketNews 예약 (' + st.count + '/' + NEWS_WATCHDOG_MAX_RETRIES_ + '번째)');
} else if (d.action === 'mail') {
if (sendNewsWatchdogMail_(today, st.count, d.reason, props.getProperty('CMN_LAST_STAGE'))) st.mailed = true;
Logger.log('[수집점검] 실패 메일 ' + (st.mailed ? '보냄' : '못 보냄(다음 점검에서 다시)') + ' — ' + d.reason);
} else {
Logger.log('[수집점검] 할 일 없음 — ' + d.reason);
}
props.setProperty(NEWS_WATCHDOG_STATE_KEY_, JSON.stringify(st));
}

// 실패 메일(연도 전환 메일 yrMail_과 같은 MailApp 방식·같은 받는 사람). 보냈으면 true
function sendNewsWatchdogMail_(today, count, reason, lastStage) {
try {
const body = today + ' 새벽 시황 뉴스 수집이 끝나지 않았습니다.\n\n'
+ '- 자동 다시 시도: ' + count + '번 (하루 최대 ' + NEWS_WATCHDOG_MAX_RETRIES_ + '번, ' + NEWS_WATCHDOG_CUTOFF_HOUR_ + '시 전까지)\n'
+ '- 사유: ' + (reason === 'MAX_RETRIES' ? '다시 시도를 모두 썼는데도 완료 기록이 없음' : NEWS_WATCHDOG_CUTOFF_HOUR_ + '시까지 완료 기록이 없음') + '\n'
+ '- 마지막 진행 단계(CMN_LAST_STAGE): ' + (lastStage || '(없음)') + '\n\n'
+ '조치: Apps Script 편집기에서 collectMarketNews를 한 번 실행해 주세요. 실행 기록(왼쪽 [실행] 메뉴)에서 오늘 실패 내용을 확인할 수 있습니다.';
MailApp.sendEmail(ADMIN_EMAIL, '[MRO 워크허브] 오늘 시황 뉴스 수집 실패 — 수동 실행 필요', body, { name: 'MRO 워크허브' });
return true;
} catch (e) {
Logger.log('수집점검 메일 실패: ' + e);
return false;
}
}

// 편집기 시험(재홍님 실행용): 가짜 날짜로 판단표를 돌려 로그에 PASS/FAIL. 트리거·메일·속성은 바꾸지 않는다.
// 마지막 줄에 "지금 실제 상태로 점검하면 무엇을 할지"(읽기만)도 남긴다.
function testNewsWatchdog() {
const T = function (o) {
return Object.assign({ today: '2026-11-14', hour: 2, nowMs: Date.UTC(2026, 10, 13, 17, 8), triggerHour: 1, cutoffHour: 7, maxRetries: 3,
runningMs: 15 * 60 * 1000, catchupMs: 65 * 60 * 1000, blackout: false, doneDate: '2026-11-13', startAtMs: 0, catchupAtMs: 0, state: {} }, o);
};
const cases = [
['2시 미완료 → 다시 시도 1번째', T({}), 'retry', 1],
['완료 → 아무것도 안 함', T({ doneDate: '2026-11-14' }), 'none', 0],
['1시(수집시각) → 아직 아님', T({ hour: 1 }), 'none', 0],
['8시 → 시간 밖', T({ hour: 8 }), 'none', 0],
['블랙아웃 → 아무것도 안 함', T({ blackout: true }), 'none', 0],
['시작 5분 → 수집 중', T({ startAtMs: Date.UTC(2026, 10, 13, 17, 3) }), 'none', 0],
['1시간 뒤 재실행 30분 전 예약 → 대기', T({ catchupAtMs: Date.UTC(2026, 10, 13, 16, 38) }), 'none', 0],
['3번 다 씀 → 메일', T({ hour: 5, state: { date: '2026-11-14', count: 3 } }), 'mail', 3],
['메일 보낸 뒤 → 다시 안 보냄', T({ hour: 6, state: { date: '2026-11-14', count: 3, mailed: true } }), 'none', 3],
['7시 2번째까지만 → 메일', T({ hour: 7, state: { date: '2026-11-14', count: 2 } }), 'mail', 2],
['어제 기록 → 0부터', T({ state: { date: '2026-11-13', count: 3, mailed: true } }), 'retry', 1]
];
let fail = 0;
cases.forEach(function (c) {
const d = newsWatchdogDecide_(c[1]);
const ok = d.action === c[2] && d.state.count === c[3];
if (!ok) fail++;
Logger.log((ok ? 'PASS ' : 'FAIL ') + c[0] + ' → ' + d.action + '/' + d.reason + '/횟수 ' + d.state.count);
});
Logger.log('testNewsWatchdog: ' + (cases.length - fail) + '/' + cases.length + ' 통과');
const props = PropertiesService.getScriptProperties();
const now = new Date();
Logger.log('[지금 상태, 읽기만] 오늘 ' + Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm') + ' / CMN_DONE_DATE=' + props.getProperty(NEWS_WATCHDOG_DONE_KEY_)
+ ' / CMN_WATCHDOG=' + props.getProperty(NEWS_WATCHDOG_STATE_KEY_) + ' / 트리거시각=' + getSettings_().triggerHour);
}

function runDailyBackup_(todayStr) {
const parentFolder = DriveApp.getFolderById(BACKUP_PARENT_FOLDER_ID);
const backupRoot = getOrCreateChildFolder_(parentFolder, 'MRO_백업');
const dateFolder = getOrCreateChildFolder_(backupRoot, todayStr);

// 1) DB(스프레드시트) 사본
try {
DriveApp.getFileById(SHEET_ID).makeCopy('DB_' + todayStr, dateFolder);
} catch (e) {
Logger.log('DB 백업 실패: ' + e);
}

// 1-2) 인사평가 파일 사본 (2026-10-19 추가, 역량평가 설계서 v1.5 8장 ⑮)
// 파일 ID는 하드코딩하지 않고 '설정' 탭의 인사평가파일_{연도} 키에서 읽는다(getSetting_, 키 이름 기준).
// 올해 + 작년 파일을 대상으로 한다(1월 전년도 입력 기간에도 빠짐없이). 키가 없으면 그 해만 건너뛴다.
// 저장 위치·보관 기간은 기존 백업과 같다(오늘 날짜 폴더, 아래 6) 회전으로 15일 뒤 함께 삭제).
[Number(todayStr.slice(0, 4)), Number(todayStr.slice(0, 4)) - 1].forEach(function (y) {
try {
const evalFileId = getSetting_('인사평가파일_' + y);
if (!evalFileId) { Logger.log('인사평가 백업 건너뜀: 설정에 인사평가파일_' + y + ' 없음'); return; }
DriveApp.getFileById(String(evalFileId).trim()).makeCopy('인사평가_' + y + '_' + todayStr, dateFolder);
} catch (e) {
Logger.log('인사평가 백업 실패(' + y + '): ' + e);
}
});

// 1-3) 실적관리 파일 사본 (2026-11-25 재홍님 승인 — 주간 실적·확정 실적·고객사 연결·담당 지정이 이 파일에만 있음)
// 인사평가(1-2)와 같은 방식: '설정' 탭 실적관리파일_{연도} 키에서 ID를 읽고(하드코딩 없음), 올해 + 작년. 키가 없으면 그 해만 건너뜀.
[Number(todayStr.slice(0, 4)), Number(todayStr.slice(0, 4)) - 1].forEach(function (y) {
try {
const salesFileId = getSetting_('실적관리파일_' + y);
if (!salesFileId) { Logger.log('실적관리 백업 건너뜀: 설정에 실적관리파일_' + y + ' 없음'); return; }
DriveApp.getFileById(String(salesFileId).trim()).makeCopy('실적관리_' + y + '_' + todayStr, dateFolder);
} catch (e) {
Logger.log('실적관리 백업 실패(' + y + '): ' + e);
}
});

// 2) 백엔드(Apps Script 프로젝트 자체) 사본
try {
DriveApp.getFileById(ScriptApp.getScriptId()).makeCopy('백엔드_' + todayStr, dateFolder);
} catch (e) {
Logger.log('백엔드 백업 실패: ' + e);
}

// 3) 프론트(GitHub raw 파일) 텍스트로 저장
BACKUP_FRONTEND_FILES.forEach(function (fname) {
try {
const res = UrlFetchApp.fetch(BACKUP_GITHUB_RAW_BASE + fname, { muteHttpExceptions: true });
if (res.getResponseCode() === 200) {
dateFolder.createFile(fname, res.getContentText(), MimeType.PLAIN_TEXT);
}
} catch (e) {
Logger.log('프론트 백업 실패(' + fname + '): ' + e);
}
});

// 3-2) Apps Script 소스(GitHub 미러) 텍스트로 저장 (2026-11-25)
BACKUP_APPS_SCRIPT_FILES.forEach(function (fname) {
try {
const res = UrlFetchApp.fetch(BACKUP_GITHUB_RAW_BASE + fname, { muteHttpExceptions: true });
if (res.getResponseCode() === 200) {
dateFolder.createFile('백엔드_' + fname.replace(/\//g, '_'), res.getContentText(), MimeType.PLAIN_TEXT);
}
} catch (e) {
Logger.log('Apps Script 소스 백업 실패(' + fname + '): ' + e);
}
});

// 4) 백엔드 소스(Cloud Run 함수, GitHub raw 파일) 텍스트로 저장 — 2026-11-25: lib는 GitHub 목록에서 전부(backupCloudRunFileList_)
backupCloudRunFileList_().forEach(function (fname) {
try {
const res = UrlFetchApp.fetch(BACKUP_GITHUB_RAW_BASE + BACKUP_CLOUD_RUN_PATH + fname, { muteHttpExceptions: true });
if (res.getResponseCode() === 200) {
const saveName = 'cloudrun_' + fname.replace(/\//g, '_');
dateFolder.createFile(saveName, res.getContentText(), MimeType.PLAIN_TEXT);
}
} catch (e) {
Logger.log('Cloud Run 백업 실패(' + fname + '): ' + e);
}
});

// 5) Firestore pushSubscriptions 스냅샷 — 주 1회(일요일)만 실행
if (new Date().getDay() === 0) {
try {
backupFirestorePushSubscriptions_(dateFolder, todayStr);
} catch (e) {
Logger.log('Firestore 백업 실패: ' + e);
}
}

// 6) 회전 — BACKUP_RETENTION_DAYS일보다 오래된 날짜 폴더 삭제
const cutoff = new Date(Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
const folders = backupRoot.getFolders();
while (folders.hasNext()) {
const f = folders.next();
const name = f.getName();
if (/^\d{4}-\d{2}-\d{2}$/.test(name)) {
const folderDate = new Date(name + 'T00:00:00+09:00');
if (folderDate.getTime() < cutoff.getTime()) {
f.setTrashed(true);
}
}
}
}

// 수동 실행용 (2026-10-19 추가, 역량평가 설계서 ⑮ 검증) — 편집기 드롭다운에서 이 함수를 골라 ▶ 실행.
// Cloud Run 백업 대상 목록(2026-11-25): index.js·package.json + GitHub에서 읽은 lib 폴더의 .js 전부.
// 목록을 못 읽거나 이상하면 예전 고정 목록(BACKUP_CLOUD_RUN_FILES) 그대로.
function backupCloudRunFileList_() {
try {
const res = UrlFetchApp.fetch(BACKUP_GITHUB_API_LIB, { muteHttpExceptions: true, headers: { Accept: 'application/vnd.github+json' } });
if (res.getResponseCode() !== 200) { Logger.log('Cloud Run lib 목록 못 읽음(' + res.getResponseCode() + ') — 고정 목록 사용'); return BACKUP_CLOUD_RUN_FILES; }
const list = JSON.parse(res.getContentText());
if (!Array.isArray(list)) return BACKUP_CLOUD_RUN_FILES;
const libs = list.filter(function (x) { return x && x.type === 'file' && /\.js$/.test(String(x.name)); })
.map(function (x) { return 'lib/' + x.name; });
if (!libs.length) return BACKUP_CLOUD_RUN_FILES;
return ['index.js', 'package.json'].concat(libs);
} catch (e) {
Logger.log('Cloud Run lib 목록 오류 — 고정 목록 사용: ' + e);
return BACKUP_CLOUD_RUN_FILES;
}
}

// runDailyBackup_은 날짜 인자가 필요해 직접 실행하면 안 된다. dailyBackupCheck_와 같은 형식으로 날짜를 만들어 넘긴다.
function manualDailyBackupNow() {
runDailyBackup_(Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'));
}

// ===== Firestore pushSubscriptions 백업 (2026-09-07 추가) =====
// Firestore REST API를 UrlFetchApp + ScriptApp.getOAuthToken()으로 직접 호출한다.
// (Firestore는 Apps Script 내장 서비스가 아니라 raw REST 호출 방식)
function backupFirestorePushSubscriptions_(dateFolder, todayStr) {
const baseUrl = 'https://firestore.googleapis.com/v1/projects/' + GCP_PROJECT_ID + '/databases/(default)/documents/pushSubscriptions';
const token = ScriptApp.getOAuthToken();
const allDocs = [];
let pageToken = '';
do {
const url = baseUrl + '?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
const res = UrlFetchApp.fetch(url, {
headers: { Authorization: 'Bearer ' + token },
muteHttpExceptions: true
});
if (res.getResponseCode() !== 200) {
throw new Error('Firestore API 오류(' + res.getResponseCode() + '): ' + res.getContentText());
}
const json = JSON.parse(res.getContentText());
(json.documents || []).forEach(function (doc) {
const idParts = doc.name.split('/');
const docId = idParts[idParts.length - 1];
allDocs.push({ id: docId, data: firestoreFieldsToPlain_(doc.fields || {}) });
});
pageToken = json.nextPageToken || '';
} while (pageToken);

dateFolder.createFile(
'firestore_pushSubscriptions_' + todayStr + '.json',
JSON.stringify(allDocs, null, 2),
MimeType.PLAIN_TEXT
);
Logger.log('Firestore 백업 완료: pushSubscriptions ' + allDocs.length + '건');
}

// Firestore의 타입 래핑 형식({"stringValue":"..."} 등)을 평문 JSON으로 변환
function firestoreValueToPlain_(value) {
if (value === undefined || value === null) return null;
if ('stringValue' in value) return value.stringValue;
if ('integerValue' in value) return Number(value.integerValue);
if ('doubleValue' in value) return value.doubleValue;
if ('booleanValue' in value) return value.booleanValue;
if ('timestampValue' in value) return value.timestampValue;
if ('nullValue' in value) return null;
if ('mapValue' in value) return firestoreFieldsToPlain_(value.mapValue.fields || {});
if ('arrayValue' in value) return (value.arrayValue.values || []).map(firestoreValueToPlain_);
if ('referenceValue' in value) return value.referenceValue;
if ('geoPointValue' in value) return value.geoPointValue;
if ('bytesValue' in value) return value.bytesValue;
return null;
}

function firestoreFieldsToPlain_(fields) {
const out = {};
Object.keys(fields).forEach(function (k) {
out[k] = firestoreValueToPlain_(fields[k]);
});
return out;
}

function getOrCreateChildFolder_(parent, name) {
const it = parent.getFoldersByName(name);
if (it.hasNext()) return it.next();
return parent.createFolder(name);
}

function installBackupTrigger_() {
ScriptApp.getProjectTriggers().forEach(function (t) {
if (t.getHandlerFunction() === 'dailyBackupCheck_') ScriptApp.deleteTrigger(t);
});
ScriptApp.newTrigger('dailyBackupCheck_').timeBased().everyHours(1).create();
}

function diagCheckIncompleteRows() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const sheet = ss.getSheetByName('품목마스터');
const data = sheet.getDataRange().getValues();

for (let r = 1; r < data.length; r++) {
const row = data[r];
const a = row[0], b = row[1], c = row[2], d = row[3], e = row[4], f = row[5], g = row[6];
const incomplete = a && c && (!d || !e || !f || !g);
if (incomplete) {
Logger.log('행' + (r+1) + ': A=[' + a + '] B=[' + b + '] C=[' + c + '] D=[' + d + '] E=[' + e + '] F=[' + f + '] G=[' + g + ']');
}
}
}

function ensureAllItemRowsComplete() {
// suggestRawMaterials 내부에서 LockService(스크립트 락)를 이미 쓰고 있어서, 여기서 같은 락을 또 잡으면
// 재진입 이슈가 생길 수 있으므로, 별도의 '소프트 락'(ScriptProperties 타임스탬프)으로 중첩 실행만 막는다.
const props = PropertiesService.getScriptProperties();
const RUN_FLAG_KEY = 'ENSURE_ITEM_COMPLETE_RUNNING_SINCE';
const STALE_MS = 6 * 60 * 1000; // 6분 이상 지난 플래그는 이전 실행이 비정상 종료된 것으로 보고 무시

const runningSince = props.getProperty(RUN_FLAG_KEY);
if (runningSince && (new Date().getTime() - Number(runningSince)) < STALE_MS) {
Logger.log('이전 실행이 아직 진행 중이라(또는 6분 이내) 이번 실행은 건너뜀');
return;
}
props.setProperty(RUN_FLAG_KEY, String(new Date().getTime()));

try {
const startTime = new Date().getTime();
const TIME_BUDGET_MS = 3 * 60 * 1000; // 5분 트리거와 겹치지 않도록 여유있게 3분으로 축소
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const sheet = ss.getSheetByName('품목마스터');
const data = sheet.getDataRange().getValues();

let processed = 0, skipped = 0;
for (let r = 1; r < data.length; r++) {
if (new Date().getTime() - startTime > TIME_BUDGET_MS) {
Logger.log('시간 제한 도달, 여기까지 처리하고 중단 (다음 트리거에서 이어서 처리됨). 처리행 수: ' + processed);
return;
}
const row = data[r];
const rowNum = r + 1;
const a = row[0], b = row[1], c = row[2], d = row[3], e = row[4], f = row[5], g = row[6], h = row[7];
if (!a || !b || !c) { continue; }
// 2026-10-15 (AI 원자재 추천 단계 4, 설계 2-3): 빈 F(주요원자재) 채우기는 Cloud Run 점검(materialSweepTest,
// Cloud Scheduler material-sweep-15m)이 맡는다. 여기서는 D·E·G·H만 채우므로 "이미 완성" 판정에서도 F를 뺀다.
// (되돌리기: GitHub 2d5dd1a 미러 = 편집기 해시 035b3c59f0c21e99 코드로 교체 후 저장)
if (d && e && g && h) { continue; } // 이미 완성됨(F 제외)

try {
if (!sheet.getRange(rowNum, 4).getValue()) autofillManagerFromCustomer_(sheet, rowNum);

const gCell = sheet.getRange(rowNum, 7);
if (!gCell.getValue()) gCell.setValue('활성');

const hCell = sheet.getRange(rowNum, 8);
if (!hCell.getValue()) {
hCell.setValue(new Date());
hCell.setNumberFormat('yyyy-mm-dd');
}

processed++;
Logger.log('행' + rowNum + ' 완성 처리: ' + c);
} catch (rowErr) {
skipped++;
console.error('ensureAllItemRowsComplete row ' + rowNum + ' error: ' + rowErr);
}
}
Logger.log('전체 완료. 처리된 행: ' + processed + ' | 오류로 스킵된 행: ' + skipped);
} finally {
props.deleteProperty(RUN_FLAG_KEY);
}
}
// 2026-10-15 AI 원자재 추천 단계 4 시험용(편집기에서 이 함수를 골라 ▶실행): A열이 'TEST-'로 시작하는 행만 F·I를 비운다.
// 시트에서 F를 직접 지우면 시트 편집 경로가 바로 다시 채워 버려서, 15분 점검이 채울 빈 F를 만들 수 없기 때문(부록 D-3·E-6).
// 스크립트가 바꾼 값은 시트 편집 트리거(onEditInstallable)를 부르지 않는다(구글 문서 기준 — 시험 때 실행 목록으로 확인).
// 다른 행은 절대 건드리지 않는다. 비운 행 번호·품목명만 기록에 남긴다.
function stage4ClearTestF() {
const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
const sheet = ss.getSheetByName('품목마스터');
const data = sheet.getDataRange().getValues();
const cleared = [];
for (let r = 1; r < data.length; r++) {
const a = String(data[r][0] || '').trim();
if (a.indexOf('TEST-') !== 0) continue;
sheet.getRange(r + 1, 6).setValue('');
sheet.getRange(r + 1, 9).setValue('');
cleared.push((r + 1) + '행 ' + a + ' ' + String(data[r][2] || ''));
}
console.log('stage4ClearTestF: ' + cleared.length + '행 F·I 비움 — ' + cleared.join(' | '));
return cleared.length;
}
function diagRecheckIncomplete() {
const props = PropertiesService.getScriptProperties();
const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
const sheet = ss.getSheetByName('품목마스터');
const data = sheet.getDataRange().getValues();
let count = 0;
let firstFew = [];
for (let r = 1; r < data.length; r++) {
const row = data[r];
const a = row[0], b = row[1], c = row[2], d = row[3], e = row[4], f = row[5], g = row[6];
if (a && b && c && (!d || !e || !f || !g)) {
count++;
if (firstFew.length < 5) firstFew.push((r+1) + ':' + c);
}
}
Logger.log('남은 미완성 행 수: ' + count + ' | 예시: ' + firstFew.join(', '));
}

function installEnsureItemCompleteTrigger() {
ScriptApp.getProjectTriggers().forEach(function(t) {
if (t.getHandlerFunction() === 'ensureAllItemRowsComplete') ScriptApp.deleteTrigger(t);
});
ScriptApp.newTrigger('ensureAllItemRowsComplete')
.timeBased()
.everyMinutes(15)
.create();
Logger.log('15분 주기 트리거 설치 완료');
}

function getUnconfirmedItemsByManager_() {
const allPosts = getAllPosts_();
const allItems = getAllItems_();
const allComments = getAllComments_();
const commentsByPost = {};
allComments.forEach(function (c) {
const key = String(c.postId);
if (!commentsByPost[key]) commentsByPost[key] = [];
commentsByPost[key].push(c);
});
const teamByEmail = {};
allComments.forEach(function (c) {
const email = String(c.authorEmail || '');
if (email && !(email in teamByEmail)) teamByEmail[email] = getUserTeam_(email);
});
const virtualExecUser = { role: '임원', name: '', email: '', lastCheckedAt: null };
const activeManagersByName = {};
getSheetValues_(SHEET_USER).slice(1).forEach(function (row) {
const name = String(row[1] || '').trim();
if (name && !(name in activeManagersByName)) activeManagersByName[name] = String(row[4] || '').trim() === '활성';
});
const unconfirmedByManager = {};
allPosts.forEach(function (post) {
const entry = buildFeedEntry_(virtualExecUser, post, allItems, commentsByPost, teamByEmail);
if (!entry) return;
entry.items.forEach(function (it) {
if (it.confirmed) return;
const manager = String(it.manager || '').trim();
if (!manager || !activeManagersByName[manager]) return;
if (!unconfirmedByManager[manager]) unconfirmedByManager[manager] = [];
unconfirmedByManager[manager].push({
itemName: it.itemName,
postId: entry.post.id,
postTitle: entry.post.title,
postSummary: entry.post.summary,
postCreatedAt: entry.post.createdAt
});
});
});
return unconfirmedByManager;
}

function testUnconfirmedByManager() {
Logger.log(JSON.stringify(getUnconfirmedItemsByManager_(), null, 2));
}

function diagDebugLogVolume() {
const ss = getSS_();
const sheet = ss.getSheetByName('디버그로그');
if (!sheet) { Logger.log('시트 없음'); return; }
const lastRow = sheet.getLastRow();
const sampleSize = Math.min(1000, lastRow - 1);
const startRow = Math.max(2, lastRow - sampleSize + 1);
const numRows = lastRow - startRow + 1;
const data = sheet.getRange(startRow, 1, numRows, 3).getValues();
const kindCounts = {};
let firstTs = null;
let lastTs = null;
data.forEach(function (row) {
const ts = row[0];
if (!firstTs) firstTs = ts;
lastTs = ts;
try {
const obj = JSON.parse(row[2]);
const kind = obj.kind || 'unknown';
kindCounts[kind] = (kindCounts[kind] || 0) + 1;
} catch (e) {
kindCounts['parse_error'] = (kindCounts['parse_error'] || 0) + 1;
}
});
Logger.log(JSON.stringify({
lastRow: lastRow,
sampledRows: numRows,
firstTsInSample: firstTs,
lastTsInSample: lastTs,
kindCounts: kindCounts
}, null, 2));
}

function diagApiDelayRecent_() {
const sheet = getSS_().getSheetByName('디버그로그');
const data = sheet.getDataRange().getValues();
const now = new Date();
const cutoff = new Date(now.getTime() - 24*60*60*1000);
let total = 0;
const outcomeCounts = {};
const actionCounts = {};
const recent = [];
for (let i = data.length - 1; i >= 1; i--) {
const ts = data[i][0];
if (!(ts instanceof Date) || ts < cutoff) continue;
let body;
try { body = JSON.parse(data[i][2]); } catch (e) { continue; }
if (body.kind !== 'apiDelay') continue;
total++;
outcomeCounts[body.outcome] = (outcomeCounts[body.outcome]||0)+1;
actionCounts[body.action] = (actionCounts[body.action]||0)+1;
if (recent.length < 40) {
recent.push({ ts: Utilities.formatDate(ts, Session.getScriptTimeZone(), 'MM-dd HH:mm:ss'), action: body.action, round: body.round, outcome: body.outcome, elapsedMs: body.elapsedMs });
}
}
Logger.log(JSON.stringify({ total, outcomeCounts, actionCounts, recent }, null, 2));
}

// [2026-09-09] removeLoginDiagFlushTrigger_() 는 밑줄로 끝나서 Apps Script 편집기의
// "실행할 함수" 드롭다운에 뜨지 않는다 - 1회성으로 수동 실행하기 위한 공개 wrapper.
// 트리거 삭제는 이미 완료됐고(재실행해도 트리거 없으면 안전), 이후 정리 차원에서 남겨둠.
function runRemoveLoginDiagFlushTriggerOnce() {
  removeLoginDiagFlushTrigger_();
}

// ===================== 인사평가 자동 연도 전환 (2026-11-10, 역량평가 설계서 6-3절·8장 ⑯, 5단계) =====================
// 매일 새벽 4시(서울) 예약 실행. 12월 '연도전환시작일'(인사평가설정 탭, 기본 1)~31일에만 일한다.
// (11/10 재홍님 확인 4) 12월에 끝내 실패하면 1월에도 그해 파일(인사평가파일_{올해})이 없을 때만 이어서 시도한다(작년 파일을 복사).
// 수동 복구: yearRolloverRunNow — 실제 모드로 1번. 12월이면 다음 해, 그 밖엔 올해 파일이 없을 때만 작년→올해. 둘 다 아니면 아무것도 안 함.
// 하는 일: 올해 파일 복사(이름 앞 연도만 바꿈) → 기록 탭('역량-'로 시작·숨기지 않은 탭) 2행 아래 내용만 지움 →
// (2026-11-13 성과평가) 성과-월실적·성과-마감 탭(숨기지 않은 것)도 2행 아래 내용만 지움 — 성과-평가기준·인사평가설정은 다음 해에도 쓰므로 그대로 →
// 올해 파일의 서비스 계정 편집자를 새 파일에도 편집자로 추가 → '설정' 탭 마지막 '공통' 줄 아래 인사평가파일_{다음 해} 등록 → 메일.
// - 이미 인사평가파일_{다음 해}가 있으면 조용히 끝(중복 생성 방지). 실패하면 메일(매번)·다음 날 같은 시각 재시도.
// - 중간에 실패해도 파일을 또 만들지 않게, 만든 파일 ID를 스크립트 속성 YR_{다음 해}_FILEID에 적어 두고 이어서 한다.
// - 시험 모드(yearRolloverTest): TEST_ 이름으로 만들고 '설정' 탭에는 쓰지 않는다. 날짜·중복 판단 없음. 메일 제목 앞 [시험].
// - 정리(yearRolloverCleanupTest): 시험 파일을 휴지통으로(30일 안 복구 가능). 이름이 TEST_로 시작하는 파일만.
const YR_FILE_KEY_PREFIX_ = '인사평가파일_';
const YR_SETTINGS_TAB_ = '인사평가설정';
const YR_START_DAY_KEY_ = '연도전환시작일';
const YR_RECORD_TAB_PREFIX_ = '역량-';
// 2026-11-13 성과평가: 새해 파일에서 비울 탭(정확한 이름, | 로 구분). 성과-평가기준은 넣지 않음(다음 해에도 씀)
const YR_PERF_CLEAR_TABS_ = '성과-월실적|성과-마감';
const YR_TEST_PREFIX_ = 'TEST_';
const YR_HANDLER_ = 'yearRolloverDaily';

// ---- 2026-11-19 실적관리(주간 실적) 파일도 같은 예약으로 (재홍님 시안 승인) ----
// 실적관리파일_{올해} 복사 → YR_SALES_CLEAR_TABS_ 탭들 2행 아래 비움 → 실적-고객사: 고객사마다 12월 기준 최종 줄 1개만(적용월 비움, 순서는 첫 줄 값 —
// Cloud Run lib/weeklySales.js customersAt(rows, 12)과 같은 규칙) → 실적-연간계획: 연도만 다음 해로, 숫자만 비움(수식 칸은 그대로, 팀·구매사명 그대로) →
// 실적-설정은 그대로 → 서비스 계정 편집자 → '설정' 탭 실적관리파일_{다음 해} 등록 → 메일(인사평가와 따로).
// 시작일은 실적-설정 탭 '연도전환시작일'(없으면 1). 인사평가와 따로 돈다: 한쪽이 실패해도 다른 쪽은 진행, 실패한 쪽만 다음 날 다시.
const YR_SALES_KEY_PREFIX_ = '실적관리파일_';
// 2026-11-25 확정 실적(5단계): 실적-확정·실적-확정진행·실적-확정비고도 2행 아래 비움(그해 것만 쓰는 탭 — 남겨 두면 새해 파일에 지난해 줄이 쌓임).
//   실적-고객사연결·실적-담당지정은 연도가 없는 '기억' 탭이라 그대로(새해 첫 올리기부터 자동 연결·자동 담당).
const YR_SALES_CLEAR_TABS_ = '실적-주간|실적-진행|실적-확정|실적-확정진행|실적-확정비고';
const YR_SALES_CUST_TAB_ = '실적-고객사';
const YR_SALES_PLAN_TAB_ = '실적-연간계획';
// 종류별 값. prop = 이어서 하기용 스크립트 속성 이름 앞부분(인사평가는 예전 이름 그대로 'YR_')
const YR_KINDS_ = {
  hr: { prefix: YR_FILE_KEY_PREFIX_, label: '인사평가', prop: 'YR_', settingsTab: YR_SETTINGS_TAB_, mailTail: ' — 1월 중 추가매출 계획을 입력해 주세요' },
  sales: { prefix: YR_SALES_KEY_PREFIX_, label: '실적관리', prop: 'YRS_', settingsTab: '실적-설정', mailTail: ' — 1월 첫 입력 전에 연간계획 숫자를 넣어 주세요' }
};

// 실적-고객사 2행 아래 값 → 새해용 줄. 같은 팀(끝 '지역팀'/'팀' 뗌)+구매사명 묶음마다 '적용월 가장 늦은 줄'(같으면 아래 줄) 1개,
// 순서(H)는 묶음의 첫 줄(가장 이른 적용월) 값, 적용월(L) 비움. 묶음 순서 = 시트에 처음 나온 순서. 구매사명 빈 줄은 버림.
function yrSalesCollapse_(rows) {
  const cell = function (v) { return String(v === null || v === undefined ? '' : v).trim(); };
  const am = function (r) { const s = cell(r[11]); return /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 12 ? Number(s) : 0; };
  const groups = {}, order = [];
  (rows || []).forEach(function (r) {
    const name = cell(r && r[2]); if (!name) return;
    const k = cell(r[0]).replace(/(지역팀|팀)$/, '') + '/' + name, a = am(r);
    const g = groups[k] || (groups[k] = { first: null, firstAm: 99, pick: null, pickAm: -1 });
    if (g.first === null) order.push(k);
    if (a < g.firstAm) { g.first = r; g.firstAm = a; }
    if (a >= g.pickAm) { g.pick = r; g.pickAm = a; }
  });
  return order.map(function (k) {
    const g = groups[k], r = g.pick.slice();
    while (r.length < 12) r.push('');
    r[7] = g.first[7]; r[11] = '';
    return r;
  });
}

// 수식이 새 파일에서 그대로 두면 안 되는 것인지: 올해 연도 숫자(앞뒤가 숫자가 아닌 2026 등)가 박혔거나 IMPORTRANGE(다른 파일)를 쓰면 true
function yrFxWarn_(f, y) {
  const s = String(f || '');
  return /IMPORTRANGE/i.test(s) || new RegExp('(^|[^0-9])' + y + '([^0-9]|$)').test(s);
}

// 실적관리 새 파일 정리(2단계). 지운·정리한 내용을 report에 적고, 그대로 둔 탭 이름 목록을 돌려준다.
function yrSalesPrep_(nss, ny, report) {
  const kept = [], clear = YR_SALES_CLEAR_TABS_.split('|');
  nss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (clear.indexOf(name) >= 0) {
      const lr = sh.getLastRow(), lc = sh.getLastColumn();
      if (lr > 1 && lc > 0) sh.getRange(2, 1, lr - 1, lc).clearContent();
      report.push('지움: ' + name + ' ' + Math.max(lr - 1, 0) + '줄');
    } else if (name !== YR_SALES_CUST_TAB_ && name !== YR_SALES_PLAN_TAB_) {
      kept.push(name);
    }
  });
  // 실적-고객사: 이력 줄 합치기
  const cs = nss.getSheetByName(YR_SALES_CUST_TAB_);
  if (!cs) throw new Error(YR_SALES_CUST_TAB_ + ' 탭이 없음');
  const clr = cs.getLastRow();
  if (clr > 1) {
    const lc = Math.max(cs.getLastColumn(), 12);
    const rng = cs.getRange(2, 1, clr - 1, lc), rows = rng.getValues();
    const out = yrSalesCollapse_(rows);
    const off = out.filter(function (r) { return String(r[6]).trim().toUpperCase() === 'FALSE'; }).length;
    const named = rows.filter(function (r) { return String(r[2]).trim(); }).length;
    rng.clearContent();
    if (out.length) cs.getRange(2, 1, out.length, lc).setValues(out);
    report.push('고객사 정리: ' + named + '줄 → ' + out.length + '곳 (이력 줄 ' + (named - out.length) + '개 합침, 적용월 비움' + (off ? ', 사용 끔 ' + off + '곳은 그대로 FALSE' : '') + ')');
  } else {
    report.push('고객사 정리: 줄 없음');
  }
  // 실적-연간계획: A열 연도 → 다음 해, D열부터 숫자만 비움(수식 칸은 그대로). 구매사명(C) 빈 줄은 건드리지 않음
  const ps = nss.getSheetByName(YR_SALES_PLAN_TAB_);
  if (!ps) throw new Error(YR_SALES_PLAN_TAB_ + ' 탭이 없음');
  const plr = ps.getLastRow(), plc = ps.getLastColumn();
  if (plr > 1 && plc >= 3) {
    const prng = ps.getRange(2, 1, plr - 1, plc), vals = prng.getValues(), fx = prng.getFormulas();
    const yearCells = [], numCells = [], warn = [];
    let nRows = 0, nFx = 0;
    vals.forEach(function (r, i) {
      if (!String(r[2]).trim()) return;
      nRows++;
      fx[i].forEach(function (f, c) { if (f && yrFxWarn_(f, ny - 1)) warn.push(ps.getRange(i + 2, c + 1).getA1Notation() + ' ' + (f.length > 50 ? f.slice(0, 50) + '…' : f)); }); // 2026-11-19 재홍님: 올해 연도·다른 파일 참조 수식 안내
      if (!fx[i][0]) yearCells.push('A' + (i + 2));
      for (let c = 3; c < plc; c++) {
        if (fx[i][c]) { nFx++; continue; }
        if (r[c] !== '' && r[c] !== null) numCells.push(ps.getRange(i + 2, c + 1).getA1Notation());
      }
    });
    if (yearCells.length) ps.getRangeList(yearCells).setValue(ny);
    for (let j = 0; j < numCells.length; j += 500) ps.getRangeList(numCells.slice(j, j + 500)).clearContent();
    report.push('연간계획: ' + nRows + '줄 연도 ' + ny + '로, 숫자 ' + numCells.length + '칸 비움 (수식 칸 ' + nFx + '개 그대로)');
    if (warn.length) report.push('확인 필요 수식(올해 연도·다른 파일 참조 — 새 파일에서 손으로 고쳐 주세요): ' + warn.slice(0, 10).join(', ') + (warn.length > 10 ? ' 외 ' + (warn.length - 10) + '개' : ''));
  } else {
    report.push('연간계획: 줄 없음');
  }
  SpreadsheetApp.flush();
  return kept;
}

// 올해 파일 이름 → 다음 해 이름: 이름 안의 올해 숫자(처음 1번)만 다음 해로. 없으면 '다음해_' + 이름.
function yrNextName_(name, y, ny) {
const s = String(name || '');
return s.indexOf(String(y)) >= 0 ? s.replace(String(y), String(ny)) : (ny + '_' + s);
}

// 인사평가설정 행([키, 값, …]) → 연도전환시작일(1~31 정수, 아니면 1)
function yrStartDay_(rows) {
for (let i = 0; i < (rows || []).length; i++) {
if (String((rows[i] && rows[i][0]) || '').trim() === YR_START_DAY_KEY_) {
const n = Number(String(rows[i][1] === undefined ? '' : rows[i][1]).trim());
return (Number.isInteger(n) && n >= 1 && n <= 31) ? n : 1;
}
}
return 1;
}

// '설정' 탭 값(1행 머리글 포함) → 끼워 넣을 줄 번호(시트 1부터). 마지막 D열 '공통' 줄 바로 아래, 공통 줄이 없으면 맨 아래.
function yrSettingInsertRow_(data) {
let last = -1;
for (let i = 1; i < data.length; i++) {
if (String((data[i] && data[i][3]) || '').trim() === '공통') last = i;
}
return last >= 0 ? last + 2 : data.length + 1;
}

// 어느 해 파일을 복사해 어느 해 파일을 만들지. null = 오늘은 할 일 없음.
// 12월: 올해 → 다음 해 / 올해 키가 없음: 작년 → 올해(12월 실패 구제 — 예약은 1월만, 수동은 언제든) / 그 밖: null
// (11/10 재홍님 지적 반영) 수동이라도 올해 파일이 이미 있는 1~11월에는 다음 해 파일을 미리 만들지 않는다.
function yrTarget_(month, y, hasKey, manual) {
if (month === 12) return { src: y, dst: y + 1 };
if ((month === 1 || manual) && !hasKey(y)) return { src: y - 1, dst: y };
return null;
}

// 예약 실행 진입점 (installYearRolloverTrigger로 등록)
// 2026-11-19: 인사평가 → 실적관리 순서로 따로 돈다(한쪽 예외가 다른 쪽을 막지 않게)
function yrRunAll_(test, manual) {
const now = new Date(), out = {};
['hr', 'sales'].forEach(function (k) {
try { out[k] = yrRun_(test, now, manual, k); } catch (e) { out[k] = { ok: false, error: String((e && e.message) || e) }; Logger.log(k + ' 연도 전환 예외: ' + e); }
});
return out;
}
function yearRolloverDaily() {
yrRunAll_(false, false);
}

// 시험 모드 — 편집기에서 직접 1번 실행. 결과는 메일 + 실행 로그.
function yearRolloverTest() {
return yrRunAll_(true, false);
}

// 수동 복구 — 예약이 실패했을 때 재홍님이 편집기에서 1번 실행(실제 모드, 12월 시작일 무시, 1월 이후 올해 파일이 없으면 만듦).
function yearRolloverRunNow() {
return yrRunAll_(false, true);
}

// 시험 파일 정리 — 재홍님이 시험 파일을 확인한 뒤 편집기에서 1번 실행.
function yearRolloverCleanupTest() {
const props = PropertiesService.getScriptProperties();
const y = Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy'));
const ny = y + 1;
const trashed = [];
['YR_', 'YRS_'].forEach(function (pre) { // 인사평가(YR_)·실적관리(YRS_) 시험 파일
const propKey = pre + YR_TEST_PREFIX_ + ny + '_FILEID';
const id = props.getProperty(propKey);
if (id) {
try {
const f = DriveApp.getFileById(id);
if (String(f.getName()).indexOf(YR_TEST_PREFIX_) === 0 && !f.isTrashed()) { f.setTrashed(true); trashed.push(f.getName()); }
} catch (e) { Logger.log('시험 파일 찾기 실패(이미 지워졌을 수 있음): ' + e); }
props.deleteProperty(propKey);
}
});
Logger.log('휴지통으로 옮긴 시험 파일: ' + (trashed.length ? trashed.join(', ') : '없음'));
return trashed;
}

// 예약 등록 — 재홍님이 편집기에서 1번 실행. 다시 실행해도 기존 것을 지우고 1개만 남긴다.
function installYearRolloverTrigger() {
ScriptApp.getProjectTriggers().forEach(function (t) {
if (t.getHandlerFunction() === YR_HANDLER_) ScriptApp.deleteTrigger(t);
});
ScriptApp.newTrigger(YR_HANDLER_).timeBased().atHour(4).everyDays(1).inTimezone('Asia/Seoul').create();
const n = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === YR_HANDLER_; }).length;
Logger.log('연도 전환 예약 등록 완료: 매일 4시(서울), ' + YR_HANDLER_ + ' 트리거 ' + n + '개');
return n;
}

// (11/10 시험에서 확인) GmailApp.sendEmail은 https://mail.google.com/ 권한이 필요해 이 프로젝트(gmail.send만)에서 실패 →
// MailApp(권한 script.send_mail, appsscript.json에 추가). 보내는 주소는 스크립트 주인(joojhong@gmail.com), 이름만 'MRO 워크허브'.
function yrMail_(test, subject, body) {
try {
MailApp.sendEmail(ADMIN_EMAIL, (test ? '[시험] ' : '') + '[MRO 워크허브] ' + subject, body, { name: 'MRO 워크허브' });
} catch (e) {
Logger.log('연도 전환 메일 실패: ' + e);
}
}

function yrRun_(test, now, manual, kind) {
const K = YR_KINDS_[kind || 'hr'];
const today = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd');
const ty = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)), day = Number(today.slice(8, 10));
// 0) 할 일이 있는 날인지(2~11월 예약 실행은 '설정' 캐시만 보고 바로 끝남). 시험 모드는 늘 올해 → 다음 해
const hasKey = function (yy) { return !!getSetting_(K.prefix + yy); };
const tg = test ? { src: ty, dst: ty + 1 } : yrTarget_(month, ty, hasKey, !!manual);
if (!tg) {
if (manual) Logger.log('연도 전환 수동 실행: 할 일 없음 (' + K.prefix + ty + ' 있음, 12월 아님)');
return { skipped: 'NOTHING_TO_DO' };
}
const y = tg.src, ny = tg.dst, nextKey = K.prefix + ny;
// 실패 메일 끝 문장: 예약이 다음 날 다시 하는지(12/1~1/30), 아니면 수동 실행이 필요한지(수동·1/31)
const retryLine = test ? '' : ((manual || (month === 1 && day === 31)) ? '자동 재시도는 없습니다 — 원인을 고친 뒤 편집기에서 yearRolloverRunNow를 1번 실행해 주세요.' : '내일 새벽 다시 시도합니다.');
if (!test && getSetting_(nextKey)) return { skipped: 'ALREADY_DONE' };
const lock = LockService.getScriptLock();
if (!lock.tryLock(30000)) {
yrMail_(test, ny + ' ' + K.label + ' 파일 생성 실패 — 0단계', '다른 작업이 잠금을 쓰고 있어 시작하지 못했습니다.\n' + retryLine);
return { ok: false, step: 0, error: 'LOCK_TIMEOUT' };
}
let step = 0;
const report = [];
try {
const props = PropertiesService.getScriptProperties();
invalidateSheetCache_(SHEET_SETTING);
if (!test && getSetting_(nextKey)) return { skipped: 'ALREADY_DONE' }; // 잠금 안에서 한 번 더
const curId = String(getSetting_(K.prefix + y) || '').trim();
if (!curId) throw new Error("'설정' 탭에 " + K.prefix + y + ' 키가 없음');
const cur = DriveApp.getFileById(curId);
const curSS = SpreadsheetApp.openById(curId);
report.push('원본: ' + cur.getName() + ' (' + y + ') → 만들 해: ' + ny + (manual ? ' [수동]' : ''));
if (!test && !manual && month === 12) {
const st = curSS.getSheetByName(K.settingsTab);
const startDay = yrStartDay_(st ? st.getDataRange().getValues() : []);
if (day < startDay) return { skipped: 'BEFORE_START_DAY', startDay: startDay };
}
// 1) 복사 (이미 만든 파일이 있으면 이어서)
step = 1;
const propKey = K.prop + (test ? YR_TEST_PREFIX_ : '') + ny + '_FILEID';
const realName = yrNextName_(cur.getName(), y, ny);
const newName = (test ? YR_TEST_PREFIX_ : '') + realName;
let nf = null;
const savedId = props.getProperty(propKey);
if (savedId) {
try { const f = DriveApp.getFileById(savedId); if (!f.isTrashed()) nf = f; } catch (e) { nf = null; }
}
if (!nf) {
const parents = cur.getParents();
if (!parents.hasNext()) throw new Error('올해 파일의 폴더를 찾지 못함');
nf = cur.makeCopy(newName, parents.next());
props.setProperty(propKey, nf.getId());
report.push('복사: ' + newName + ' (새로 만듦)');
} else {
report.push('복사: ' + nf.getName() + ' (어제 만든 파일 이어서)');
}
// 2) 기록 탭 2행 아래 내용만 지움 (머리글·서식·드롭다운 규칙은 그대로) — 역량- 탭 + 성과-월실적·성과-마감(2026-11-13)
step = 2;
const nss = SpreadsheetApp.openById(nf.getId());
const kept = kind === 'sales' ? yrSalesPrep_(nss, ny, report) : [];
if (kind !== 'sales') nss.getSheets().forEach(function (sh) {
const name = sh.getName();
if ((name.indexOf(YR_RECORD_TAB_PREFIX_) === 0 || YR_PERF_CLEAR_TABS_.split('|').indexOf(name) >= 0) && !sh.isSheetHidden()) {
const lr = sh.getLastRow(), lc = sh.getLastColumn();
if (lr > 1 && lc > 0) sh.getRange(2, 1, lr - 1, lc).clearContent();
report.push('지움: ' + name + ' ' + Math.max(lr - 1, 0) + '줄');
} else {
kept.push(name);
}
});
SpreadsheetApp.flush();
report.push('그대로 둔 탭: ' + kept.join(', '));
// 3) 서비스 계정 편집자 공유 (올해 파일의 서비스 계정 편집자를 그대로)
step = 3;
const sa = cur.getEditors().map(function (u) { return String(u.getEmail() || ''); })
.filter(function (e) { return /\.gserviceaccount\.com$/i.test(e); });
if (!sa.length) throw new Error('올해 파일에 서비스 계정 편집자가 없음');
sa.forEach(function (e) { nf.addEditor(e); });
const nEditors = nf.getEditors().map(function (u) { return String(u.getEmail() || '').toLowerCase(); });
const missing = sa.filter(function (e) { return nEditors.indexOf(e.toLowerCase()) < 0; });
if (missing.length) throw new Error('서비스 계정 편집자 추가 확인 실패: ' + missing.join(', '));
report.push('서비스 계정 편집자: ' + sa.join(', '));
report.push('소유자: ' + (nf.getOwner() ? nf.getOwner().getEmail() : '?') + ' / 링크 공유: ' + nf.getSharingAccess());
// (시험 확인용) 추가매출 탭 '달성 여부 (Y/N)' 칸 드롭다운이 따라왔는지
nss.getSheets().forEach(function (sh) {
if (sh.getName().indexOf(YR_RECORD_TAB_PREFIX_) !== 0 || sh.getName().indexOf('추가매출') < 0) return;
const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(function (v) { return String(v).trim(); });
const c = head.indexOf('달성 여부 (Y/N)');
report.push('추가매출 Y/N 드롭다운: ' + (c < 0 ? '칸 없음' : (sh.getRange(2, c + 1).getDataValidation() ? '있음' : '없음')));
});
const url = 'https://docs.google.com/spreadsheets/d/' + nf.getId() + '/edit';
// 4) '설정' 탭 등록 (실제만)
step = 4;
if (!test) {
const sheet = getSheetObj_(SHEET_SETTING);
const data = sheet.getDataRange().getValues();
const row = yrSettingInsertRow_(data);
if (row <= data.length) sheet.insertRowAfter(row - 1);
sheet.getRange(row, 1, 1, 4).setValues([[nextKey, nf.getId(), ny + '년 ' + K.label + ' 파일 ID (자동 연도 전환 ' + today + ')', '공통']]);
invalidateSheetCache_(SHEET_SETTING);
props.deleteProperty(propKey);
report.push("'설정' 탭 " + row + '행에 ' + nextKey + ' 등록');
} else {
report.push("'설정' 탭: 시험 모드라 쓰지 않음");
}
// 5) 성공 메일 (실제는 이 뒤로 키가 있어 다시 오지 않음 = 1번)
step = 5;
yrMail_(test, ny + ' ' + K.label + ' 파일 생성 완료' + (test ? '' : K.mailTail),
(test ? '시험 파일입니다. 확인 후 편집기에서 yearRolloverCleanupTest를 1번 실행해 휴지통으로 옮겨 주세요.\n\n' : '') +
'파일: ' + url + '\n\n' + report.join('\n'));
Logger.log(K.label + ' 연도 전환 ' + (test ? '[시험] ' : '') + '완료\n' + report.join('\n'));
return { ok: true, test: test, fileId: nf.getId(), name: nf.getName(), report: report };
} catch (e) {
const msg = String((e && e.message) || e);
Logger.log(K.label + ' 연도 전환 ' + (test ? '[시험] ' : '') + step + '단계 실패: ' + msg + '\n' + report.join('\n'));
yrMail_(test, ny + ' ' + K.label + ' 파일 생성 실패 — ' + step + '단계',
step + '단계에서 실패했습니다: ' + msg + '\n\n지금까지 한 일:\n' + (report.join('\n') || '(없음)') + '\n\n' + retryLine);
return { ok: false, step: step, error: msg, report: report };
} finally {
lock.releaseLock();
}
}

// =====================================================================
// [2026-12-17 신규] 시황 리포트 1단계 — SunSirs 시세 매일 수집 (설계서 MARKET_REPORT_DESIGN_v1.md 2-3·3장)
// - 「시황-출처」: 무엇을 어디서 받을지(원자재별 1·2순위 출처). 처음 1번 mpSetupSheets()로 만들고 채운다.
// - 「시황-시세」: 매일 받은 원래 값(위안·세금 포함)을 한 줄씩 쌓는다. 달러·부가세 제외는 화면에서 계산(5단계).
// - 매일 2시(서울) collectMarketPrices 실행, 실패하면 1시간 뒤 다시(5시까지), 끝내 실패하면 관리자 메일.
//   (2026-12-23 4-나: 시각은 「설정」 '시세수집시각'(기본 2)·재시도는 '리포트게시시각'(기본 6) 1시간 전까지)
// - 기존 함수는 하나도 바꾸지 않는다(이 블록만 추가). 외부로 보내는 것은 없다(받기만 함).
// =====================================================================
const MP_SRC_SHEET_ = '시황-출처';
const MP_PRICE_SHEET_ = '시황-시세';
const MP_SECTORS_ = ['energy', 'chemical', 'rubber-plastics', 'textile', 'non-ferrous-metals', 'steel', 'building-materials'];
const MP_LIST_URL_ = 'https://www.sunsirs.com/commodity-price/list-';
// 환율: ECB 공식 API(키 없음)를 먼저, 안 되면 frankfurter.dev(같은 ECB 값을 옮겨 주는 서비스)로. SunSirs 환율은 로그인해야 보임(0단계 확인)
const MP_FX_ECB_URL_ = 'https://data-api.ecb.europa.eu/service/data/EXR/D.USD+CNY.EUR.SP00.A?lastNObservations=1&format=csvdata';
const MP_FX_URL_ = 'https://api.frankfurter.dev/v1/latest?from=USD&to=CNY';
const MP_RETRY_PROP_ = 'MP_RETRY_TRIGGER_ID';
const MP_LAST_PROP_ = 'MP_LAST_RESULT';
const MP_RUNNING_PROP_ = 'MP_RUNNING_SINCE'; // 시세 수집끼리만 겹치지 않게 하는 '소프트 락'(ensureAllItemRowsComplete와 같은 방식)
// 2026-12-23 시황 리포트 4-나: 수집 시각·리포트 시각을 「설정」 시트로(재홍님 요청 — 뉴스 '트리거시각'처럼). 재시도는 리포트 시각 1시간 전까지
// (기본: 수집 2시 · 리포트 6시 → 재시도 5시까지 — 예전 고정값 MP_LAST_RETRY_HOUR_=5와 같음). 줄이 없으면 collectMarketPrices가 처음 돌 때 만든다.
const MP_PRICE_HOUR_KEY_ = '시세수집시각';
const MP_REPORT_HOUR_KEY_ = '리포트게시시각'; // Cloud Run reportBatchTest(lib/reportPost.js REPORT_HOUR_KEY)와 같은 이름·기본값
const MP_PRICE_HOUR_DEFAULT_ = 2;
const MP_REPORT_HOUR_DEFAULT_ = 6;
const MP_TRIGGER_HOUR_PROP_ = 'MP_PRICE_TRIGGER_HOUR'; // 지금 걸려 있는 수집 예약 시각(설정이 바뀌면 다음 수집 끝에 예약을 다시 걸기 위해)
const MP_SETTING_ROWS_ = [
  [MP_PRICE_HOUR_KEY_, String(MP_PRICE_HOUR_DEFAULT_), '매일 SunSirs 시세를 받는 시각(0~23시). 리포트 게시 시각보다 앞이어야 합니다. 바꾸면 다음 수집이 끝날 때 예약이 자동으로 바뀌어 그다음 날부터 적용됩니다.', '자재시황'],
  [MP_REPORT_HOUR_KEY_, String(MP_REPORT_HOUR_DEFAULT_), '매일 시황 리포트 게시물을 만드는 시각(0~23시). 그날 요일 계열만 만듭니다(월 수지·화 용제·화학·수 금속·목 기초 화학품·금 목재·천연물). 바꾸면 다음 날부터 바로 적용됩니다.', '자재시황']
];

// 「설정」에 두 줄이 없으면 맨 아래에 추가(있으면 값·설명을 건드리지 않음). 반환: 추가한 키 목록
function mpEnsureSettings_() {
  const sh = getSheetObj_(SHEET_SETTING);
  if (!sh) return [];
  const keys = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues().map(function (r) { return String(r[0]).trim(); });
  const add = MP_SETTING_ROWS_.filter(function (r) { return keys.indexOf(r[0]) < 0; });
  if (add.length) {
    sh.getRange(sh.getLastRow() + 1, 1, add.length, 4).setValues(add);
    invalidateSheetCache_(SHEET_SETTING);
  }
  return add.map(function (r) { return r[0]; });
}

// '6' → 6. 0~23 정수가 아니면 기본값.
function mpHour_(v, def) {
  const t = String(v === undefined || v === null ? '' : v).trim();
  if (!/^\d{1,2}$/.test(t)) return def;
  const n = Number(t);
  return n >= 0 && n <= 23 ? n : def;
}

// { price, report, note } — 수집 시각이 리포트 시각보다 늦거나 같으면 둘 다 기본값(2·6)으로 쓰고 note에 적는다.
function mpHours_() {
  const price = mpHour_(getSetting_(MP_PRICE_HOUR_KEY_), MP_PRICE_HOUR_DEFAULT_);
  const report = mpHour_(getSetting_(MP_REPORT_HOUR_KEY_), MP_REPORT_HOUR_DEFAULT_);
  if (price >= report) return { price: MP_PRICE_HOUR_DEFAULT_, report: MP_REPORT_HOUR_DEFAULT_, note: '설정 시각이 맞지 않음(수집 ' + price + '시 ≥ 리포트 ' + report + '시) — 기본값 2시·6시로 실행' };
  return { price: price, report: report, note: '' };
}
const MP_SRC_HEAD_ = ['원자재명', '종류', '1순위 출처', '1순위 항목번호', '1순위 항목명', '1순위 규격', '1순위 단위', '2순위 출처', '2순위 항목번호', '2순위 항목명', '2순위 규격', '2순위 단위', '사용', '메모'];
const MP_SRCLIST_HEAD_ = ['출처명', '구분', '주기', '받는 방법', '이용 조건', '마지막 수집'];
const MP_PRICE_HEAD_ = ['날짜', '원자재명', '출처', '항목번호', '항목명', '원래 값', '통화', '단위', '부가세포함', '환율(위안/달러)', '수집시각'];

// 0단계(12/17)에 SunSirs 품목 페이지에서 확인한 항목: [원자재명(한글), 항목번호, 항목명, 규격, 단위, 사용, 메모]
// 종류(주원자재/기초 원료)와 원자재마스터 이름 맞추기는 2단계에서 한다.
const MP_SEED_ = [
  ['LLDPE', 435, 'LLDPE', '7042 필름용', '위안/톤', 'Y', ''], ['LDPE', 334, 'LDPE', '2426H 필름용', '위안/톤', 'Y', ''],
  ['HDPE', 295, 'HDPE', '5000S 연신용', '위안/톤', 'Y', ''], ['PP(섬유용)', 1311, 'PP', 'Z30S 섬유용', '위안/톤', 'Y', ''],
  ['PP(연신용)', 718, 'PP', 'L5E89 연신용', '위안/톤', 'Y', ''], ['PVC', 107, 'PVC', 'SG5', '위안/톤', 'Y', ''],
  ['ABS', 713, 'ABS', '일반용', '위안/톤', 'Y', ''], ['PC', 172, 'PC', '일반용', '위안/톤', 'Y', ''],
  ['PA6', 102, 'PA6', '중점도 2.75-2.85', '위안/톤', 'Y', ''], ['PA66', 1224, 'PA66', '중점도 사출용', '위안/톤', 'Y', ''],
  ['PS', 465, 'PS', '525 사출용', '위안/톤', 'Y', ''], ['EPS', 929, 'EPS', '일반형 A급', '위안/톤', 'Y', ''],
  ['PMMA', 1328, 'PMMA', '일반 투명', '위안/톤', 'Y', ''], ['EVA', 1326, 'EVA', '발포용', '위안/톤', 'Y', ''],
  ['PET', 173, 'PET', '병용', '위안/톤', 'Y', ''], ['천연고무', 586, 'Natural rubber', 'SCRWF', '위안/톤', 'Y', ''],
  ['SBR', 388, 'SBR', '1502', '위안/톤', 'Y', ''], ['BR', 358, 'BR', 'BR9000', '위안/톤', 'Y', ''],
  ['NBR', 893, 'Acrylonitrile-butadiene rubber', '아크릴로니트릴 18-50%', '위안/톤', 'Y', ''],
  ['나프타', 882, 'Naphtha', '경질', '위안/톤', 'Y', ''], ['프로필렌', 505, 'Propylene', '1급', '위안/톤', 'Y', ''],
  ['파라자일렌(PX)', 968, 'PX', '99.7% 이상', '위안/톤', 'Y', ''], ['PTA', 356, 'PTA', '고급', '위안/톤', 'Y', ''],
  ['메탄올', 817, 'Methanol', '공업용 99.9%', '위안/톤', 'Y', ''], ['카바이드', 640, 'Calcium carbide', '1급 280L/kg 이상', '위안/톤', 'Y', ''],
  ['스티렌', 168, 'Styrene', '99.8% 이상', '위안/톤', 'Y', ''], ['부타디엔', 886, '1,3-butadiene', '99.5% 이상', '위안/톤', 'Y', ''],
  ['에틸렌글리콜', 222, 'Ethylene glycol', '폴리에스터용 99%', '위안/톤', 'Y', ''], ['벤젠', 120, 'Benzene', '99.90% 이상', '위안/톤', 'Y', ''],
  ['톨루엔', 177, 'Toluene', '고급', '위안/톤', 'Y', ''], ['자일렌', 1222, 'Xylene', '고급', '위안/톤', 'Y', ''],
  ['아세톤', 582, 'Acetone', '99.8%', '위안/톤', 'Y', ''], ['IPA', 941, 'IPA', '공업용 99.9%', '위안/톤', 'Y', ''],
  ['에탄올', 795, 'Ethyl alcohol', '95% 식품용', '위안/톤', 'Y', ''], ['초산에틸', 518, 'Ethyl Acetate', '99.7%', '위안/톤', 'Y', ''],
  ['MEK', 942, 'MEK', '99.5% 이상', '위안/톤', 'Y', ''], ['염화메틸렌', 939, 'Dichloromethane', '99.90% 이상', '위안/톤', 'Y', ''],
  ['가성소다', 368, 'Caustic soda', '32% 이온교환막', '위안/톤', 'Y', ''], ['황산', 236, 'Sulfuric acid', '98% 이상', '위안/톤', 'Y', ''],
  ['염산', 355, 'Hydrochloric acid', '31% 이상 공업용', '위안/톤', 'Y', ''], ['아크릴산', 584, 'Acrylic acid', '99.5% 이상', '위안/톤', 'Y', ''],
  ['에폭시수지', 1304, 'Epoxy resin', '액상 E-51', '위안/톤', 'Y', ''], ['카본블랙', 964, 'Carbon black', '고무용 N220', '위안/톤', 'Y', ''],
  ['이산화티타늄', 645, 'Titanium Dioxide', '황산법 루틸', '위안/톤', 'Y', ''], ['실리콘(DMC)', 751, 'Silicone DMC', '1급 99.5%', '위안/톤', 'Y', ''],
  ['MDI', 975, 'MDI', '폴리머릭 PM200', '위안/톤', 'Y', ''], ['TDI', 1095, 'TDI', '99.5%', '위안/톤', 'Y', ''],
  ['DOP', 538, 'DOP', '99.0% 이상', '위안/톤', 'Y', ''],
  ['구리', 524, 'Copper', '1# 전기동', '위안/톤', 'Y', ''], ['알루미늄', 482, 'Aluminum', 'A199.70 재용해 잉곳', '위안/톤', 'Y', ''],
  ['아연', 431, 'Zinc ingot', '0# Zn99.995', '위안/톤', 'Y', ''], ['니켈', 432, 'Nickel', '1# Ni9990', '위안/톤', 'Y', ''],
  ['주석', 492, 'Tin ingot', '1# Sn99.90', '위안/톤', 'Y', ''], ['납', 379, 'Lead ingot', '1# Pb99.994', '위안/톤', 'Y', ''],
  ['열연강판', 195, 'Hot rolled coil', 'Q235B 5.5*1500*C', '위안/톤', 'Y', ''], ['냉연강판', 318, 'Cold rolled sheet', 'DC01 1.0mm', '위안/톤', 'Y', ''],
  ['아연도강판', 301, 'Galvanized sheet', 'DX51D+Z 1.0*1250*C', '위안/톤', 'Y', ''], ['스테인리스판', 634, 'Stainless Steel Plate', '304/2B 1.0mm', '위안/톤', 'Y', ''],
  ['스테인리스코일', 1570, 'Stainless steel coil', '', '위안/톤', 'Y', ''], ['선재', 740, 'Wire Rod', 'HPB235 Φ8', '위안/톤', 'Y', ''],
  ['철근', 927, 'Rebar', 'HRB400 Φ16', '위안/톤', 'Y', ''], ['고철', 1307, 'Steel scrap', '중량 6mm 이상', '위안/톤', 'Y', ''],
  ['철광석', 961, 'Iron ore', 'PB분광 62%', '위안/톤', 'Y', ''],
  ['펄프(침엽수)', 1053, 'Wood pulp', '침엽수 표백', '위안/톤', 'Y', ''], ['펄프(활엽수)', 958, 'Wood pulp', '활엽수 표백', '위안/톤', 'Y', ''],
  ['골판지원지', 1250, 'Corrugated paper', '140g/㎡', '위안/톤', 'Y', ''], ['폐지', 1254, 'Wastepaper', 'A급 황판지 95% 이상', '위안/톤', 'Y', ''],
  ['백판지', 1319, 'White cardboard', '230-400g/㎡', '위안/톤', 'Y', ''],
  ['폴리에스터 단섬유', 976, 'Polyester staple fiber', '1.4D 38mm', '위안/톤', 'Y', ''], ['면화', 344, 'Cotton Lint', '3218B', '위안/톤', 'Y', ''],
  ['경유', 490, 'Diesel', '0#', '위안/톤', 'Y', ''], ['휘발유', 437, 'Gasoline', '92#', '위안/톤', 'Y', ''],
  ['LPG', 158, 'LPG', '민수용', '위안/톤', 'Y', ''], ['연료유', 387, 'Fuel Oil', '180CST', '위안/톤', 'Y', ''],
  ['아스팔트', 1022, 'Asphalt', '70# 중교통용', '위안/톤', 'Y', ''],
  ['원유(A)', 1036, 'Crude oil', '', '확인 필요', 'N', '사이트 단위 표시(RMB/ton)와 값(76)이 맞지 않음 — 단위·유종 확인 전 사용 안 함'],
  ['원유(B)', 1127, 'Crude oil', '', '확인 필요', 'N', '사이트 단위 표시(RMB/ton)와 값(83)이 맞지 않음 — 단위·유종 확인 전 사용 안 함'],
  ['판유리', 959, 'Glass', '플로트 5mm', '확인 필요', 'N', '사이트 단위 표시(RMB/ton)와 값(12.25)이 맞지 않음 — 확인 전 사용 안 함']
];
const MP_SRCLIST_SEED_ = [
  ['SunSirs(생의사)', '중국', '매일', '분야별 목록 페이지 7개(로그인 없음)', '출처 표시 조건 재게시 허용(사이트 저작권 안내)', ''],
  ['한국환경공단', '국내', '매월(10일 기준·보통 26일 전후 공개)', '공공데이터포털 CSV(7단계에서 연결)', '공공누리 1유형(출처 표시)', ''],
  ['환율(ECB 기준환율)', '환율', '영업일', 'ECB 공식 API(키 없음) · 안 되면 api.frankfurter.dev', '무료', '']
];

// 처음 1번: 두 시트를 만들고 첫 목록을 채운다. 이미 있으면 아무것도 덮어쓰지 않는다(다시 실행해도 안전).
function mpSetupSheets() {
  const ss = getSS_();
  let src = ss.getSheetByName(MP_SRC_SHEET_);
  if (!src) {
    src = ss.insertSheet(MP_SRC_SHEET_);
    const rows = MP_SEED_.map(function (r) { return [r[0], '', 'SunSirs(생의사)', r[1], r[2], r[3], r[4], '', '', '', '', '', r[5], r[6]]; });
    src.getRange(1, 1, 1, MP_SRC_HEAD_.length).setValues([MP_SRC_HEAD_]).setFontWeight('bold');
    src.getRange(2, 1, rows.length, MP_SRC_HEAD_.length).setValues(rows);
    src.getRange(1, 16, 1, MP_SRCLIST_HEAD_.length).setValues([MP_SRCLIST_HEAD_]).setFontWeight('bold');
    src.getRange(2, 16, MP_SRCLIST_SEED_.length, MP_SRCLIST_HEAD_.length).setValues(MP_SRCLIST_SEED_);
    src.setFrozenRows(1);
    Logger.log('「' + MP_SRC_SHEET_ + '」 만듦: 원자재 ' + rows.length + '줄, 출처 ' + MP_SRCLIST_SEED_.length + '줄');
  } else {
    Logger.log('「' + MP_SRC_SHEET_ + '」 이미 있음 — 그대로 둠');
  }
  let pr = ss.getSheetByName(MP_PRICE_SHEET_);
  if (!pr) {
    pr = ss.insertSheet(MP_PRICE_SHEET_);
    pr.getRange(1, 1, 1, MP_PRICE_HEAD_.length).setValues([MP_PRICE_HEAD_]).setFontWeight('bold');
    pr.setFrozenRows(1);
    Logger.log('「' + MP_PRICE_SHEET_ + '」 만듦');
  } else {
    Logger.log('「' + MP_PRICE_SHEET_ + '」 이미 있음 — 그대로 둠');
  }
  // 시트 한도 확인용(읽기만): 이 파일 전체 칸 수
  let cells = 0;
  ss.getSheets().forEach(function (sh) { cells += sh.getMaxRows() * sh.getMaxColumns(); });
  Logger.log('이 스프레드시트 전체 칸 수: ' + cells.toLocaleString() + ' (한도 2,000만 칸)');
}

// '6,057.50' → 6057.5 / 빈칸·'-' 등 숫자가 아니면 null(엉뚱한 값을 넣지 않음)
function mpNum_(s) {
  const t = String(s || '').replace(/,/g, '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

// 목록 페이지 머리의 'MM-DD' → 'yyyy-MM-dd'. 연도는 오늘(서울) 기준, 1월에 12월 값이 오면 작년.
function mpDate_(mmdd, now) {
  const m = String(mmdd).match(/^(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y0 = Number(Utilities.formatDate(now, 'Asia/Seoul', 'yyyy'));
  const mo0 = Number(Utilities.formatDate(now, 'Asia/Seoul', 'M'));
  const y = Number(m[1]) > mo0 + 1 ? y0 - 1 : y0;
  return y + '-' + m[1] + '-' + m[2];
}

// 목록 페이지 1개 → { dates:[d1,d2], rows:{항목번호:[v1,v2]} }. 모양이 다르거나 표가 비었거나 날짜가 오래됐으면 null.
// (12/17 확인) SunSirs는 갱신 중일 때 표를 비우고, 주석(<!-- -->) 안에 옛 예시(03-31·04-01)를 남겨 둔다 → 주석을 먼저 지운다.
function mpParseList_(html, now) {
  html = String(html).replace(/<!--[\s\S]*?-->/g, '');
  const head = html.match(/<li>\s*<p>\s*Commodity\s*<\/p>\s*<p>\s*Sectors\s*<\/p>\s*<p>\s*(\d{2}-\d{2})\s*<\/p>\s*<p>\s*(\d{2}-\d{2})\s*<\/p>/);
  if (!head) return null;
  const dates = [mpDate_(head[1], now), mpDate_(head[2], now)];
  if (!dates[0] || !dates[1]) return null;
  const ageDays = (now.getTime() - new Date(dates[1] + 'T00:00:00+09:00').getTime()) / 86400000;
  if (ageDays > 10 || ageDays < -2) return null; // 최신 날짜가 10일보다 오래됐거나 미래면 믿지 않음
  const rows = {};
  const re = /<li data_id="(\d+)"[^>]*>\s*<a [^>]*>\s*<p>[^<]*<\/p>\s*<p>[^<]*<\/p>\s*<p>([^<]*)<\/p>\s*<p>([^<]*)<\/p>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (!rows[m[1]]) rows[m[1]] = [mpNum_(m[2]), mpNum_(m[3])];
  }
  if (!Object.keys(rows).length) return null; // 표가 비어 있음(사이트 갱신 중 등)
  return { dates: dates, rows: rows };
}

// 달러당 위안(CNY/USD). ECB 응답(CSV)은 유로 기준이라 CNY/EUR ÷ USD/EUR로 계산(같은 날짜끼리만). 둘 다 안 되면 '' + 문제 기록.
function mpFx_(problems) {
  try {
    const r = UrlFetchApp.fetch(MP_FX_ECB_URL_, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
    const rows = Utilities.parseCsv(r.getContentText()), h = rows[0], v = {};
    const ci = h.indexOf('CURRENCY'), ti = h.indexOf('TIME_PERIOD'), oi = h.indexOf('OBS_VALUE');
    rows.slice(1).forEach(function (x) { v[x[ci]] = { d: x[ti], n: Number(x[oi]) }; });
    if (!v.CNY || !v.USD || v.CNY.d !== v.USD.d || !(v.CNY.n > 0) || !(v.USD.n > 0)) throw new Error('응답 모양이 다름');
    return Math.round(v.CNY.n / v.USD.n * 10000) / 10000;
  } catch (e) { Logger.log('ECB 환율 실패, frankfurter로: ' + e); }
  try {
    const fr = UrlFetchApp.fetch(MP_FX_URL_, { muteHttpExceptions: true });
    const fj = fr.getResponseCode() === 200 ? JSON.parse(fr.getContentText()) : null;
    if (fj && fj.rates && typeof fj.rates.CNY === 'number') return fj.rates.CNY;
    problems.push('환율: ECB·frankfurter 모두 실패(frankfurter HTTP ' + fr.getResponseCode() + ')');
  } catch (e2) { problems.push('환율: ECB·frankfurter 모두 실패(' + e2 + ')'); }
  return '';
}

// 매일 2시 실행(installPriceCollectionTrigger로 예약). 편집기에서 직접 실행해도 됨(같은 날 다시 해도 중복 없음).
function collectMarketPrices() {
  // 스크립트 전체 잠금(LockService)은 쓰지 않는다 — 화면 저장·연도 전환(4시) 등 다른 작업과 서로 막지 않게.
  // 시세 수집이 이미 도는 중(6분 이내)일 때만 건너뛴다. 그 실행이 재시도·메일을 맡으므로 그날 값이 비지 않는다.
  const props = PropertiesService.getScriptProperties();
  const runningSince = Number(props.getProperty(MP_RUNNING_PROP_) || 0);
  if (runningSince && Date.now() - runningSince < 6 * 60 * 1000) { Logger.log('시세 수집이 이미 진행 중이라 건너뜀'); return; }
  props.setProperty(MP_RUNNING_PROP_, String(Date.now()));
  const now = new Date();
  const problems = [];
  let added = 0;
  try {
    const ss = getSS_();
    const src = ss.getSheetByName(MP_SRC_SHEET_), pr = ss.getSheetByName(MP_PRICE_SHEET_);
    if (!src || !pr) throw new Error('「' + MP_SRC_SHEET_ + '」 또는 「' + MP_PRICE_SHEET_ + '」 시트가 없음 — mpSetupSheets()를 먼저 1번 실행');

    // 받을 항목: 사용=Y 이고 1순위(또는 2순위) 출처가 SunSirs인 항목번호
    const want = []; // {name, id, item, unit}
    const srcVals = src.getRange(2, 1, Math.max(src.getLastRow() - 1, 1), MP_SRC_HEAD_.length).getValues();
    srcVals.forEach(function (r) {
      if (!r[0] || String(r[12]).trim().toUpperCase() !== 'Y') return;
      [[2, 3, 4, 6], [7, 8, 9, 11]].forEach(function (c) {
        if (/SunSirs/i.test(String(r[c[0]])) && r[c[1]]) want.push({ name: String(r[0]).trim(), id: String(r[c[1]]).trim(), item: r[c[2]], unit: r[c[3]] });
      });
    });

    // 환율(실패해도 시세는 저장 — 환율 칸만 비움)
    const fx = mpFx_(problems);

    // SunSirs 목록 7개를 한 번에(병렬) 받기
    const resps = UrlFetchApp.fetchAll(MP_SECTORS_.map(function (s) { return { url: MP_LIST_URL_ + s + '.html', muteHttpExceptions: true }; }));
    const found = {}; // 항목번호 -> {dates, vals}
    resps.forEach(function (r, i) {
      if (r.getResponseCode() !== 200) { problems.push(MP_SECTORS_[i] + ': HTTP ' + r.getResponseCode()); return; }
      const p = mpParseList_(r.getContentText(), now);
      if (!p) { problems.push(MP_SECTORS_[i] + (mpIsBotPage_(r.getContentText()) ? ': 로봇 확인 페이지가 와서 읽지 못함(목록 모양 아님)' : ': 표가 비었거나 모양이 바뀌어 읽지 못함(사이트 갱신 중일 수 있음)')); return; }
      Object.keys(p.rows).forEach(function (id) { if (!found[id]) found[id] = { dates: p.dates, vals: p.rows[id] }; });
    });

    // 이미 있는 (날짜|항목번호)는 건너뜀
    const have = {};
    if (pr.getLastRow() > 1) {
      pr.getRange(2, 1, pr.getLastRow() - 1, 4).getValues().forEach(function (r) {
        const d = r[0] instanceof Date ? Utilities.formatDate(r[0], 'Asia/Seoul', 'yyyy-MM-dd') : String(r[0]);
        have[d + '|' + String(r[1]).trim() + '|' + r[3]] = true; // 2026-12-22 2-라: 원자재명까지 — 같은 항목번호를 다른 원자재명 줄이 같이 쓸 수 있음(예: 나일론↔PA6)
      });
    }
    const stamp = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
    const out = [], missing = [];
    want.forEach(function (w) {
      const f = found[w.id];
      if (!f) { missing.push(w.name + '(' + w.id + ')'); return; }
      [0, 1].forEach(function (k) {
        const v = f.vals[k], d = f.dates[k];
        if (v === null || have[d + '|' + w.name + '|' + w.id]) return; // 못 읽은 값은 넣지 않음
        have[d + '|' + w.name + '|' + w.id] = true;
        out.push([d, w.name, 'SunSirs', w.id, w.item, v, 'CNY', w.unit, 'Y', k === 1 ? fx : '', stamp]);
      });
    });
    // 2026-12-30 7-가: 국내(한국환경공단) 월 1회 값 — 이번 달 자료가 아직 없을 때만 1번 부름. 실패해도 SunSirs 값은 그대로 저장
    const keco = mpKecoCollect_(srcVals, have, now, stamp, problems);
    keco.forEach(function (r) { out.push(r); });
    if (out.length) {
      const r0 = pr.getLastRow() + 1;
      pr.getRange(r0, 1, out.length, 1).setNumberFormat('@'); // 날짜는 글자 그대로(시트가 날짜로 바꾸지 않게) — 쓰기 전에 지정
      pr.getRange(r0, 1, out.length, MP_PRICE_HEAD_.length).setValues(out);
    }
    added = out.length;
    if (missing.length) problems.push((missing.length === want.length ? '모든 항목을 목록에서 못 찾음' : '목록에서 못 찾은 항목 ' + missing.length + '개') + ': ' + missing.join(', '));

    // 출처 목록의 '마지막 수집' 칸 갱신(SunSirs·환율)
    const sl = src.getRange(2, 16, Math.max(src.getLastRow() - 1, 1), 6).getValues();
    sl.forEach(function (r, i) {
      if (/SunSirs/i.test(r[0]) && resps.some(function (x) { return x.getResponseCode() === 200; })) src.getRange(i + 2, 21).setValue(stamp);
      if (/환경공단/.test(r[0]) && keco.length) src.getRange(i + 2, 21).setValue(stamp);
      if (/환율/.test(r[0]) && fx) src.getRange(i + 2, 21).setValue(stamp);
    });
  } catch (e) {
    problems.push('실행 오류: ' + e);
  } finally {
    props.deleteProperty(MP_RUNNING_PROP_);
  }

  // 결과 기록 + 실패 시 다시 하기/메일
  // 다시 시도할 실패: 사이트 접속 실패·표가 비거나 모양이 바뀜·모든 항목 못 찾음·실행 오류 (환율만 실패한 것은 제외)
  const hardFail = problems.some(function (p) { return /HTTP|모양|모든 항목|실행 오류/.test(p) && !/^환율/.test(p); });
  const result = Utilities.formatDate(now, 'Asia/Seoul', 'MM-dd HH:mm') + ' 저장 ' + added + '줄' + (problems.length ? ' / 문제: ' + problems.join(' / ') : '');
  props.setProperty(MP_LAST_PROP_, result.slice(0, 900));
  Logger.log(result);
  mpClearRetry_();
  const hour = Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'H'));
  let hours = { price: MP_PRICE_HOUR_DEFAULT_, report: MP_REPORT_HOUR_DEFAULT_, note: '' };
  try { mpEnsureSettings_(); hours = mpHours_(); if (hours.note) Logger.log(hours.note); } catch (se) { Logger.log('시각 설정 읽기 오류(기본 2시·6시로): ' + se); }
  const lastRetryHour = hours.report - 1; // 2026-12-23: 예전 고정 5시 → 리포트 시각 1시간 전
  let retryScheduled = false;
  if (hardFail && hour < lastRetryHour) {
    const t = ScriptApp.newTrigger('collectMarketPrices').timeBased().after(60 * 60 * 1000).create();
    props.setProperty(MP_RETRY_PROP_, t.getUniqueId());
    retryScheduled = true;
    Logger.log('1시간 뒤 다시 실행 예약');
  } else if (problems.length) {
    try {
      MailApp.sendEmail(ADMIN_EMAIL, '[MRO 워크허브] 시세 수집 ' + (hardFail ? '실패' : '일부 문제'),
        '오늘 시세 수집 결과입니다.\n\n' + result + '\n\n' + (hardFail ? lastRetryHour + '시까지 다시 시도했지만 끝내 실패했습니다. 오늘 값은 비어 있고, 내일 ' + hours.price + '시에 다시 받습니다.' : '받은 값은 저장했습니다. 위 항목만 확인이 필요합니다.'),
        { name: 'MRO 워크허브' });
    } catch (e) { Logger.log('알림 메일 실패: ' + e); }
  }
  // 2026-12-23 4-나: 설정 '시세수집시각'이 지금 예약과 다르면 예약을 다시 건다(내일부터 적용). 다시 하기 예약이 걸린 날은 건드리지 않음(다음 성공 때).
  if (!retryScheduled) {
    try {
      const cur = Number(props.getProperty(MP_TRIGGER_HOUR_PROP_));
      if (cur !== hours.price) { installPriceCollectionTrigger(); Logger.log('수집 예약 시각 바꿈: ' + (isNaN(cur) ? '(기록 없음)' : cur + '시') + ' → ' + hours.price + '시'); }
    } catch (te) { Logger.log('수집 예약 다시 걸기 오류(지금 예약 그대로): ' + te); }
  }
  // 2026-12-21 2-다: AI 실패 하루 요약 메일(하루 1번 — 시세 수집 결과와 별개. 여기서 오류가 나도 시세 수집에는 영향 없음)
  try { mpAiFailDigest_(); } catch (e) { Logger.log('AI 실패 요약 확인 오류: ' + e); }
  // 2026-12-31 7-가-2: SunSirs 기사 제목·항목 이름 목록(시세 저장이 모두 끝난 뒤 — 여기서 오류가 나도 시세에는 영향 없음)
  try { mpCollectLists_(); } catch (e) { Logger.log('SunSirs 목록 수집 오류(시세와 별개): ' + e); }
}

function mpClearRetry_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(MP_RETRY_PROP_);
  if (!id) return;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getUniqueId() === id) ScriptApp.deleteTrigger(t); });
  props.deleteProperty(MP_RETRY_PROP_);
}

// 예약 등록 — 재홍님이 편집기에서 1번 실행. 다시 실행해도 기존 것을 지우고 1개만 남긴다.
function installPriceCollectionTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'collectMarketPrices') ScriptApp.deleteTrigger(t);
  });
  PropertiesService.getScriptProperties().deleteProperty(MP_RETRY_PROP_);
  const h = mpHours_().price; // 2026-12-23 4-나: 설정 '시세수집시각'(없거나 잘못되면 2시)
  ScriptApp.newTrigger('collectMarketPrices').timeBased().atHour(h).everyDays(1).inTimezone('Asia/Seoul').create();
  PropertiesService.getScriptProperties().setProperty(MP_TRIGGER_HOUR_PROP_, String(h));
  const all = ScriptApp.getProjectTriggers().length;
  Logger.log('시세 수집 예약 등록 완료: 매일 ' + h + '시(서울). 이 프로젝트 예약 수 ' + all + '개 (한도 20개)');
}

// ===================== 시황 리포트 2-나: 품목 원자재 정리 검토 시트 (2026-12-18, 설계서 6장) =====================
// - mpBuildTidyReview(): 활성 품목마다 「시황-정리검토」에 한 줄씩 적는다. 품목마스터는 바꾸지 않는다.
//   F(제안)=지금 원자재 칸의 첫 번째, G(AI 판단)=그 칸 안에서 AI가 고른 1위, H(비교)=같음/다름/비교 안 함/AI 실패, I(최종)=처음엔 F.
//   AI에게는 품목명과 원자재 이름만 보낸다(고객사·담당 안 보냄, 설계서 4-4). 원자재마스터에 아무것도 쓰지 않는 읽기 전용 질문.
//   다시 실행하면: 이미 있는 줄(자재코드 기준)은 그대로 두고 새 품목만 덧붙인다. H가 "AI 실패"인 줄만 다시 묻고 G·H·K만 고친다(I·J 안 건드림).
//   잠금은 잡지 않는다(이 시트에만 쓰고 품목마스터는 읽기만 함).
// - mpApplyTidyReview(): [반영]. **8단계 직전에만 실행**(설계서 7장 8단계 ⓪). J=대기인 줄만, 자재코드로 품목을 찾아
//   쓰기 직전에 품목마스터 F열을 다시 읽어 E(검토 때 값)와 다르면 건너뛴다. 반영하면 F열=I, I열(원자재수정일)=지금, J=반영됨.
const MP_TIDY_SHEET_ = '시황-정리검토';
const MP_TIDY_HEAD_ = ['품목마스터 행', '자재코드', '고객사', '품목명', '지금 원자재 칸', '제안 주원자재 (첫 번째)', 'AI 판단 1위', '비교', '최종 주원자재 (재홍님 확인)', '반영 상태', '메모'];

function mpSplitMaterials_(s) {
  return String(s || '').split(',').map(function (t) { return t.trim(); }).filter(function (t) { return t; });
}

function mpTidyPrompt_(itemName, mats) {
  return '다음 품목의 원가에서 차지하는 비중이 가장 큰 원자재 1개를 아래 후보 중에서만 골라. 후보에 없는 이름은 쓰지 마.\n'
    + '반드시 아래 JSON 형식으로만 응답해. 다른 설명 붙이지 마.\n{"first": "후보 이름 그대로"}\n\n'
    + '품목명: ' + itemName + '\n후보: ' + mats.join(', ');
}

// AI 답에서 후보 중 하나를 골라 돌려준다. 못 읽거나 후보에 없으면 ''.
function mpTidyParse_(text, mats) {
  if (!text) return '';
  let p = null;
  try { p = JSON.parse(String(text).replace(/```json|```/g, '').trim()); } catch (e) { return ''; }
  const got = String((p && p.first) || '').trim();
  const hit = mats.filter(function (m) { return m.replace(/\s/g, '') === got.replace(/\s/g, ''); });
  return hit.length ? hit[0] : '';
}

// 잠금 없음: 이 도구는 「시황-정리검토」 시트에만 쓰고 품목마스터는 읽기만 한다. AI 질문(최대 4분) 동안 스크립트 잠금을 잡으면
// 같은 잠금을 쓰는 다른 작업(앱 품목 저장 대체 경로 등)을 막으므로 잡지 않는다.
function mpBuildTidyReview() {
  const ss = getSS_();
  const items = ss.getSheetByName(SHEET_ITEM).getDataRange().getValues();
  let sh = ss.getSheetByName(MP_TIDY_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(MP_TIDY_SHEET_);
    sh.getRange(1, 1, 1, MP_TIDY_HEAD_.length).setValues([MP_TIDY_HEAD_]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const last = sh.getLastRow();
  const old = last >= 2 ? sh.getRange(2, 1, last - 1, MP_TIDY_HEAD_.length).getValues() : [];
  const known = {};
  old.forEach(function (r, i) { known[String(r[1]).trim()] = i; });

  const jobs = []; // { kind:'new'|'retry', name, mats, row?, idx? }
  const newRows = [];
  for (let i = 1; i < items.length; i++) {
    const r = items[i], code = String(r[0] || '').trim();
    if (!code || String(r[6]).trim() !== '활성') continue;
    if (Object.prototype.hasOwnProperty.call(known, code)) continue;
    const mats = mpSplitMaterials_(r[5]);
    const row = [i + 1, code, r[1], r[2], String(r[5] || ''), mats[0] || '', '', '', mats[0] || '', '대기', ''];
    if (mats.length >= 2) jobs.push({ kind: 'new', name: String(r[2]), mats: mats, row: row });
    else { row[7] = '비교 안 함'; row[10] = mats.length ? '원자재 1개라 AI 안 물음' : '원자재 칸이 비어 있음'; }
    newRows.push(row);
  }
  old.forEach(function (r, i) {
    if (String(r[7]).trim() === 'AI 실패') jobs.push({ kind: 'retry', name: String(r[3]), mats: mpSplitMaterials_(r[4]), idx: i, f: String(r[5]).trim() });
  });

  const res = jobs.length ? callAIBatch_(jobs.map(function (j) { return mpTidyPrompt_(j.name, j.mats); }), new Date().getTime() + 4 * 60 * 1000) : { texts: [] };
  const cnt = { 같음: 0, 다름: 0, '비교 안 함': 0, 'AI 실패': 0 };
  let retried = 0;
  jobs.forEach(function (j, k) {
    const g = mpTidyParse_(res.texts[k], j.mats);
    const first = j.kind === 'new' ? j.row[5] : j.f;
    const h = !g ? 'AI 실패' : (g === first ? '같음' : '다름');
    const note = h === 'AI 실패' ? 'AI 응답 실패 — 다시 실행하면 이 줄만 다시 물음' : '';
    if (j.kind === 'new') { j.row[6] = g; j.row[7] = h; j.row[10] = note; }
    else { sh.getRange(j.idx + 2, 7, 1, 2).setValues([[g, h]]); sh.getRange(j.idx + 2, 11).setValue(note); retried++; }
  });
  if (newRows.length) {
    const rg = sh.getRange(sh.getLastRow() + 1, 1, newRows.length, MP_TIDY_HEAD_.length);
    rg.setNumberFormat('@');
    rg.setValues(newRows);
  }
  newRows.forEach(function (r) { cnt[r[7]] = (cnt[r[7]] || 0) + 1; });
  Logger.log('정리 검토: 새 줄 ' + newRows.length + '개(같음 ' + cnt['같음'] + ' · 다름 ' + cnt['다름'] + ' · 비교 안 함 ' + cnt['비교 안 함'] + ' · AI 실패 ' + cnt['AI 실패'] + ')'
    + ', AI 실패 줄 다시 물음 ' + retried + '개, AI 질문 ' + jobs.length + '건. 품목마스터는 바꾸지 않았습니다.');
}

// [반영] — 8단계 직전에만 실행. 다시 실행해도 J=대기인 줄만 처리한다.
function mpApplyTidyReview() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('다른 작업이 실행 중이라 시작하지 못했습니다. 잠시 뒤 다시 실행해 주세요.'); return; }
  try {
    const ss = getSS_();
    const sh = ss.getSheetByName(MP_TIDY_SHEET_);
    if (!sh || sh.getLastRow() < 2) { Logger.log('「' + MP_TIDY_SHEET_ + '」에 줄이 없습니다. mpBuildTidyReview를 먼저 실행해 주세요.'); return; }
    const itemSheet = ss.getSheetByName(SHEET_ITEM);
    const items = itemSheet.getDataRange().getValues();
    const rowOf = {};
    for (let i = 1; i < items.length; i++) { const c = String(items[i][0] || '').trim(); if (c) rowOf[c] = i + 1; }
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, MP_TIDY_HEAD_.length).getValues();
    const cnt = { 반영됨: 0, '이미 같음': 0, 건너뜀: 0 };
    rows.forEach(function (r, i) {
      if (String(r[9]).trim() !== '대기') return;
      const put = function (v) { sh.getRange(i + 2, 10).setValue(v); };
      const row = rowOf[String(r[1]).trim()];
      const fin = String(r[8] || '').trim();
      if (!row) { put('건너뜀(품목 없음)'); cnt['건너뜀']++; return; }
      if (!fin) { put('건너뜀(최종 칸 비어 있음)'); cnt['건너뜀']++; return; }
      const now = itemSheet.getRange(row, 6).getValue(); // 쓰기 직전 다시 읽기
      if (normalizeMaterialsForCompare_(now) !== normalizeMaterialsForCompare_(r[4])) { put('건너뜀(원자재 바뀜)'); cnt['건너뜀']++; return; }
      if (normalizeMaterialsForCompare_(now) === normalizeMaterialsForCompare_(fin)) { put('반영됨(이미 같음)'); cnt['이미 같음']++; return; }
      itemSheet.getRange(row, 6).setValue(fin);
      itemSheet.getRange(row, 9).setValue(new Date());
      itemSheet.getRange(row, 9).setNumberFormat('yyyy-mm-dd hh:mm:ss');
      put('반영됨'); cnt['반영됨']++;
    });
    Logger.log('정리 반영: 반영됨 ' + cnt['반영됨'] + ' · 이미 같음 ' + cnt['이미 같음'] + ' · 건너뜀 ' + cnt['건너뜀'] + '. 건너뛴 줄은 J열에 이유가 적혀 있습니다.');
  } finally {
    lock.releaseLock();
  }
}

// ===== 시황 리포트 2-다: 원자재마스터 기초 원료 F·G·H (2026-12-21, 설계서 v1.9 §6-2) =====
// F 기초원료(1·2순위, 쉼표) · G 계열(5개 중 하나) · H 기초원료상태(AI제안 / 해당 없음 / AI 실패 — "확정" 없음, 리포트는 AI제안을 바로 씀).
// 새 원자재는 Cloud Run 15분 점검(materialSweepTest → runBaseSweep_)이 자동으로 채운다. 아래 편집기 도구는 지금 있는 줄을
// 처음 한 번 채울 때(그리고 7단계 후보 보충 때 H를 지운 줄을 다시 물을 때) 쓴다.
// 아래 mpBase*_ 함수 5개는 cloud-run/mro-functions/lib/baseMaterial.js와 같은 규칙의 복사본 — 시험(base_material_tests.js P그룹)이
// 두 쪽 결과가 글자까지 같은지 확인한다.
const MP_BASE_HEAD_ = ['기초원료', '계열', '기초원료상태'];
const MP_BASE_FAMILIES_ = ['수지', '용제·화학', '금속', '기초 화학품', '목재·천연물'];
const MP_BASE_STATUS_ = { SUGGESTED: 'AI제안', NONE: '해당 없음', FAILED: 'AI 실패' };

function mpBaseText_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function mpBaseKey_(s) { return mpBaseText_(s).replace(/\s+/g, ''); }

function mpBaseCandidates_(srcRows) {
  const out = [], seen = {};
  (srcRows || []).forEach(function (r) {
    r = r || [];
    const name = mpBaseText_(r[0]);
    if (!name || mpBaseText_(r[12]).toUpperCase() !== 'Y') return;
    if (seen[mpBaseKey_(name)]) return;
    seen[mpBaseKey_(name)] = true;
    out.push(name);
  });
  return out;
}

function mpPickBaseTargets_(rawRows) {
  const list = [];
  (rawRows || []).forEach(function (r, i) {
    r = r || [];
    const code = mpBaseText_(r[0]), name = mpBaseText_(r[1]);
    if (!code || !name || mpBaseText_(r[3]) !== '활성') return;
    const h = mpBaseText_(r[7]);
    if (h !== '' && h !== MP_BASE_STATUS_.FAILED) return;
    list.push({ code: code, name: name, rowNumber: i + 2, prevStatus: h });
  });
  return list;
}

function mpBasePrompt_(name, candidates) {
  return '당신은 산업용 소모품(MRO) 원가를 분석하는 사람입니다.\n'
    + '아래 [원자재]를 만드는 데 원가 비중이 큰 기초 원료를 [후보 목록] 안에서만 고르세요.\n\n'
    + '규칙\n'
    + '1. 후보 목록에 있는 이름을 글자 그대로만 씁니다. 목록에 없는 이름은 쓰지 않습니다.\n'
    + '2. 원가 비중이 큰 순서로 최대 2개(1순위, 2순위)만 고릅니다. 맞는 후보가 없으면 빈 목록 []으로 둡니다.\n'
    + '3. [원자재] 자기 자신(규격만 다른 같은 물질 포함)은 기초 원료가 아닙니다.\n'
    + '4. 계열은 다음 5개 중 하나만 씁니다: ' + MP_BASE_FAMILIES_.join(', ') + '\n'
    + '5. 설명 없이 JSON 한 줄만 답합니다. 예: {"bases":["나프타","프로필렌"],"family":"수지"}\n\n'
    + '[원자재]\n' + mpBaseText_(name) + '\n\n'
    + '[후보 목록]\n' + (candidates || []).join(', ');
}

function mpBaseParse_(text, name, candidates) {
  if (!text) return { ok: false, why: 'EMPTY' };
  let p;
  try {
    const m = /\{[\s\S]*\}/.exec(String(text).replace(/```json|```/g, ''));
    p = m ? JSON.parse(m[0]) : null;
  } catch (e) { p = null; }
  if (!p || typeof p !== 'object') return { ok: false, why: 'NOT_JSON' };
  const family = mpBaseText_(p.family);
  if (MP_BASE_FAMILIES_.indexOf(family) < 0) return { ok: false, why: 'BAD_FAMILY' };
  let raw = p.bases;
  if (typeof raw === 'string') raw = raw.split(',');
  if (!Array.isArray(raw)) return { ok: false, why: 'BAD_BASES' };
  const byKey = {};
  (candidates || []).forEach(function (c) { byKey[mpBaseKey_(c)] = c; });
  const self = mpBaseKey_(name), bases = [], seen = {};
  raw.forEach(function (b) {
    const k = mpBaseKey_(b);
    if (!k || k === self || seen[k] || !byKey[k]) return;
    seen[k] = true;
    bases.push(byKey[k]);
  });
  const two = bases.slice(0, 2);
  return { ok: true, status: two.length ? MP_BASE_STATUS_.SUGGESTED : MP_BASE_STATUS_.NONE, bases: two, family: family };
}

function mpBaseWriteValues_(parsed) {
  if (!parsed || !parsed.ok) return ['', '', MP_BASE_STATUS_.FAILED];
  return [parsed.bases.join(', '), parsed.family, parsed.status];
}

// 편집기에서 ▶실행. 대상 = 코드 있음·D=활성·H가 빈칸 또는 "AI 실패". AI제안·해당 없음 줄은 건드리지 않는다(다시 묻고 싶으면 H를 지움).
// AI 호출 중에는 잠금 없음 → 쓸 때만 스크립트 잠금 + 원자재마스터 공용 잠금(Cloud Run·앱과 같은 Firestore 잠금) 안에서
// 다시 읽어 같은 코드·같은 이름·H가 여전히 빈칸/AI 실패인 줄에만 쓴다. Firestore 실패 기록은 남기지 않는다(15분 점검만 셈).
function mpFillBaseMaterials() { mpFillBase_(false); }

// 2026-12-22 2-라: "해당 없음" 줄만 다시 묻기(편집기에서 ▶실행). 「시황-출처」에 후보가 늘어난 뒤 1번 쓴다.
// H를 먼저 지우지 않고 바로 다시 묻는다 — 지우면 그 사이 15분 점검도 같은 줄을 물어 AI 비용이 두 번 들 수 있어서.
// 대상 = 코드 있음·활성·H="해당 없음". 쓰기 직전에 H가 여전히 "해당 없음"인지 다시 확인(그새 사람이 고친 줄은 건너뜀).
function mpRefillBaseNone() { mpFillBase_(true); }

function mpFillBase_(retryNone) {
  const ss = getSS_();
  const sh = ss.getSheetByName('원자재마스터'), src = ss.getSheetByName(MP_SRC_SHEET_);
  if (!sh || !src) throw new Error('「원자재마스터」 또는 「' + MP_SRC_SHEET_ + '」 시트가 없음');
  const head = sh.getRange(1, 6, 1, 3).getValues()[0].map(mpBaseText_);
  if (head.every(function (v) { return !v; })) {
    sh.getRange(1, 6, 1, 3).setValues([MP_BASE_HEAD_]).setFontWeight('bold');
  } else if (head.join('|') !== MP_BASE_HEAD_.join('|')) {
    Logger.log('멈춤: 원자재마스터 F1~H1에 다른 값이 있음(' + head.join(' / ') + ') — 아무것도 바꾸지 않았습니다.');
    return;
  }
  const cands = mpBaseCandidates_(src.getRange(2, 1, Math.max(src.getLastRow() - 1, 1), 13).getValues());
  if (!cands.length) { Logger.log('멈춤: 「' + MP_SRC_SHEET_ + '」에 사용=Y 원자재가 없음'); return; }
  const targets = retryNone ? mpPickBaseNoneTargets_(sh.getDataRange().getValues().slice(1)) : mpPickBaseTargets_(sh.getDataRange().getValues().slice(1));
  if (!targets.length) { Logger.log(retryNone ? '할 일 없음: H가 "해당 없음"인 활성 원자재가 없습니다.' : '할 일 없음: H가 빈칸이거나 "AI 실패"인 활성 원자재가 없습니다.'); return; }

  const ai = callAIBatch_(targets.map(function (t) { return mpBasePrompt_(t.name, cands); }), new Date().getTime() + 4 * 60 * 1000);
  const parsed = targets.map(function (t, i) { return ai.texts[i] ? mpBaseParse_(ai.texts[i], t.name, cands) : { ok: false, why: 'EMPTY' }; });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('멈춤: 다른 작업이 스크립트 잠금을 쓰는 중 — 잠시 뒤 다시 실행해 주세요(아무것도 안 씀).'); return; }
  const holder = 'mpFillBase-' + Utilities.getUuid();
  const fsLock = acquireRawMaterialFsLock_(holder, 10000);
  const cnt = { 'AI제안': 0, '해당 없음': 0, 'AI 실패': 0, '건너뜀': 0 };
  const noneList = [], failList = [], skipList = [];
  try {
    if (fsLock === 'timeout') { Logger.log('멈춤: 원자재마스터 공용 잠금을 10초 안에 못 잡음(앱이 새 원자재를 쓰는 중) — 잠시 뒤 다시 실행해 주세요(아무것도 안 씀).'); return; }
    const now = sh.getDataRange().getValues();
    targets.forEach(function (t, i) {
      let idx = -1;
      for (let j = 1; j < now.length; j++) { if (mpBaseText_(now[j][0]) === t.code) { idx = j; break; } }
      const cur = idx >= 0 ? now[idx] : null;
      const h = cur ? mpBaseText_(cur[7]) : '';
      const stillTarget = retryNone ? h === MP_BASE_STATUS_.NONE : (h === '' || h === MP_BASE_STATUS_.FAILED);
      if (!cur || mpBaseText_(cur[1]) !== t.name || mpBaseText_(cur[3]) !== '활성' || !stillTarget) {
        cnt['건너뜀']++; skipList.push(t.code + ' ' + t.name); return;
      }
      const vals = mpBaseWriteValues_(parsed[i]);
      sh.getRange(idx + 1, 6, 1, 3).setValues([vals]);
      cnt[vals[2]]++;
      if (vals[2] === MP_BASE_STATUS_.NONE) noneList.push(t.code + ' ' + t.name + '(' + vals[1] + ')');
      if (vals[2] === MP_BASE_STATUS_.FAILED) failList.push(t.code + ' ' + t.name + '(' + (parsed[i].why || '') + ')');
    });
  } finally {
    lock.releaseLock();
    if (fsLock === 'acquired') releaseRawMaterialFsLock_(holder);
  }
  Logger.log((retryNone ? '기초 원료 다시 묻기("해당 없음" 줄): 대상 ' : '기초 원료 채우기: 대상 ') + targets.length + '줄, AI 질문 ' + ai.processedCount + '건 → AI제안 ' + cnt['AI제안'] + ' · 해당 없음 ' + cnt['해당 없음']
    + ' · AI 실패 ' + cnt['AI 실패'] + ' · 건너뜀(그새 바뀜) ' + cnt['건너뜀'] + (fsLock === 'error' ? ' (공용 잠금 접속 실패 — 스크립트 잠금만으로 진행)' : ''));
  if (noneList.length) Logger.log('해당 없음: ' + noneList.join(', '));
  if (failList.length) Logger.log('AI 실패(다시 실행하면 이 줄만 다시 물음): ' + failList.join(', '));
  if (skipList.length) Logger.log('건너뜀: ' + skipList.join(', '));
}

// ===== AI 실패 하루 요약 메일 (2026-12-21, 설계서 v1.9 §6-3) =====
// 대상 2가지: ① 주원자재 — 품목마스터 A·B·C 있고 F 빈칸이고 **G(상태)=활성**(15분 점검 대상 조건 + 활성만 — 점검은 비활성도
//               다시 묻지만, 리포트에 안 쓰이는 비활성 품목을 매일 메일에 올리지 않게. 같은 A는 첫 줄만)
//            ② 기초 원료 — 원자재마스터 D=활성 · H="AI 실패"
//            ③ 시세(2026-12-22 2-마) — 원자재마스터 D=활성 · I="AI 실패"(Cloud Run 기록 baseMaterialSweepFails/{어제}_{원자재코드}_price)
//            ④ 시세 이름 확인(2-마) — 원자재마스터 D=활성 · I에 「시황-출처」 A열에 없는 이름(손으로 고치다 생긴 오타 등). 하루 넘게 조건 없이 바로 셈.
// "하루 넘게": 그 줄의 어제(서울) 실패 기록이 Firestore에 있고(materialSweepFails/{어제}_id:{자재코드}, baseMaterialSweepFails/{어제}_{원자재코드}),
//   그 기록의 첫 실패 시각(firstAtMs)이 지금보다 24시간 넘게 전. 첫 실패 시각이 없는 옛 기록은 그 날짜 0시로 본다.
// 하루 1번(collectMarketPrices 끝에서 부름 — 매일 2시. 시세 수집이 실패해도 끝까지 와서 부름: 수집 오류는 try 안에서 잡혀
//   problems로만 남고, 함수를 일찍 끝내는 곳은 "이미 진행 중이라 건너뜀" 하나뿐 — 그때는 진행 중인 실행이 부름).
// 해당 줄이 1개라도 있을 때만 메일. "오늘 확인함" 표시는 확인이 끝났을 때(0개) 또는 메일을 보낸 뒤에만 남긴다 —
// Firestore를 못 읽거나 메일이 실패하면 표시 없이 끝내 같은 날 다음 실행(시세 수집 재시도)에서 다시 시도.
const MP_AIFAIL_DAY_PROP_ = 'MP_AIFAIL_MAIL_DAY';
const MP_AIFAIL_MAX_ = 200; // 한쪽당 확인하는 최대 줄 수(Cloud Run SWEEP_FAIL_LOOKUP_MAX와 같음)

function mpAiFailDigest_(nowMs) {
  nowMs = nowMs || new Date().getTime();
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(nowMs), 'Asia/Seoul', 'yyyy-MM-dd');
  if (props.getProperty(MP_AIFAIL_DAY_PROP_) === today) return { skipped: 'DONE_TODAY' };
  const yday = Utilities.formatDate(new Date(nowMs - 24 * 60 * 60 * 1000), 'Asia/Seoul', 'yyyy-MM-dd');
  const ss = getSS_();

  const items = [], seenA = {};
  ss.getSheetByName('품목마스터').getDataRange().getValues().slice(1).forEach(function (r) {
    const a = mpBaseText_(r[0]);
    if (!a || !mpBaseText_(r[1]) || !mpBaseText_(r[2]) || mpBaseText_(r[5]) !== '' || mpBaseText_(r[6]) !== '활성' || seenA[a]) return;
    seenA[a] = true;
    items.push({ label: mpBaseText_(r[2]) + ' (' + a + ')', doc: 'materialSweepFails/' + yday + '_id:' + encodeURIComponent(a).slice(0, 400) });
  });
  const bases = [], rmRows = ss.getSheetByName('원자재마스터').getDataRange().getValues().slice(1);
  rmRows.forEach(function (r) {
    const code = mpBaseText_(r[0]);
    if (!code || mpBaseText_(r[3]) !== '활성' || mpBaseText_(r[7]) !== MP_BASE_STATUS_.FAILED) return;
    bases.push({ label: mpBaseText_(r[1]) + ' (' + code + ')', doc: 'baseMaterialSweepFails/' + yday + '_' + code });
  });
  // 2-마: 시세(I열) — "AI 실패"는 하루 넘게 조건으로, 목록에 없는 이름은 바로
  const srcSh = ss.getSheetByName(MP_SRC_SHEET_), srcKeys = {};
  if (srcSh) srcSh.getDataRange().getValues().slice(1).forEach(function (r) { const k = mpBaseKey_(r[0]); if (k) srcKeys[k] = true; });
  const prices = [], badNames = [];
  rmRows.forEach(function (r) {
    const code = mpBaseText_(r[0]), v = mpBaseText_(r[8]);
    if (!code || mpBaseText_(r[3]) !== '활성' || !v || v === '없음') return;
    if (v === 'AI 실패') { prices.push({ label: mpBaseText_(r[1]) + ' (' + code + ')', doc: 'baseMaterialSweepFails/' + yday + '_' + code + '_price' }); return; }
    if (!srcSh) return;
    const bad = v.split(',').map(mpBaseText_).filter(function (x) { return x && !srcKeys[mpBaseKey_(x)]; });
    if (bad.length) badNames.push({ label: mpBaseText_(r[1]) + ' (' + code + ') — ' + bad.join(', ') });
  });

  const check = items.slice(0, MP_AIFAIL_MAX_).concat(bases.slice(0, MP_AIFAIL_MAX_)).concat(prices.slice(0, MP_AIFAIL_MAX_));
  const old = mpAiFailOld_(check.map(function (x) { return x.doc; }), nowMs, yday);
  if (old.error) { Logger.log('AI 실패 요약: Firestore 확인 실패(' + old.error + ') — 메일 없이 다음 실행에서 다시 확인'); return { error: old.error }; }
  const nI = Math.min(items.length, MP_AIFAIL_MAX_), nB = Math.min(bases.length, MP_AIFAIL_MAX_);
  const oldItems = items.slice(0, MP_AIFAIL_MAX_).filter(function (x, i) { return old.flags[i]; });
  const oldBases = bases.slice(0, MP_AIFAIL_MAX_).filter(function (x, i) { return old.flags[nI + i]; });
  const oldPrices = prices.slice(0, MP_AIFAIL_MAX_).filter(function (x, i) { return old.flags[nI + nB + i]; });
  const nFail = oldItems.length + oldBases.length + oldPrices.length; // "하루 넘게" 남은 AI 실패
  const nBad = badNames.length;                                        // 시세 이름 오류(하루 조건 없음) — 제목에서 따로 셈
  Logger.log('AI 실패 요약: 하루 넘게 남은 줄 ' + nFail + '개(주원자재 ' + oldItems.length + ' · 기초 원료 ' + oldBases.length + ' · 시세 ' + oldPrices.length + ') · 시세 이름 오류 ' + nBad + '개');
  if (!nFail && !nBad) { props.setProperty(MP_AIFAIL_DAY_PROP_, today); return { sent: false, items: 0, bases: 0, prices: 0, badNames: 0 }; }
  const list = function (arr) { return arr.slice(0, 20).map(function (x) { return '- ' + x.label; }).join('\n') + (arr.length > 20 ? '\n- … 외 ' + (arr.length - 20) + '개' : ''); };
  const body = (nFail ? 'AI 실패가 하루 넘게 남은 줄입니다. 15분 점검이 계속 다시 묻고 있어 저절로 채워질 수도 있습니다.\n\n' : '원자재마스터 I열(시세)에 「시황-출처」에 없는 이름이 있습니다.\n\n')
    + (oldItems.length ? '■ 주원자재(품목마스터 F칸 빈칸) ' + oldItems.length + '개\n' + list(oldItems) + '\n\n' : '')
    + (oldBases.length ? '■ 기초 원료(원자재마스터 H열 "AI 실패") ' + oldBases.length + '개\n' + list(oldBases) + '\n\n' : '')
    + (oldPrices.length ? '■ 시세(원자재마스터 I열 "AI 실패") ' + oldPrices.length + '개\n' + list(oldPrices) + '\n\n' : '')
    + (badNames.length ? '■ 시세 이름이 「시황-출처」에 없음(원자재마스터 I열) ' + badNames.length + '개 — 이 원자재는 리포트에 시세가 안 나옵니다\n' + list(badNames) + '\n\n' : '')
    + '같은 줄이 며칠째 남으면 품목명·원자재명이 AI가 알아보기 어려운 이름인지 봐 주세요. 직접 채워도 됩니다(주원자재는 F칸, 기초 원료는 F·G칸과 H="AI제안", 시세는 I칸에 「시황-출처」 이름 또는 "없음" — 비우면 15분 점검이 다시 채움).\n'
    + '이 메일은 하루 1번(새벽 시세 수집 뒤), 해당 줄이 있을 때만 갑니다.';
  try {
    // 제목: AI 실패(하루 넘게)와 시세 이름 오류(오타)를 나눠 씀 — 오류만 있으면 "하루 넘게" 표현 없이
    const subj = nFail ? 'AI 실패가 하루 넘게 남은 줄 ' + nFail + '개 (주원자재 ' + oldItems.length + '개 · 기초 원료 ' + oldBases.length + '개' + (oldPrices.length ? ' · 시세 ' + oldPrices.length + '개' : '') + ')' + (nBad ? ' · 시세 이름 오류 ' + nBad + '개' : '')
      : '시세 이름 오류 ' + nBad + '개 (원자재마스터 I열)';
    MailApp.sendEmail(ADMIN_EMAIL, '[MRO 워크허브] ' + subj, body, { name: 'MRO 워크허브' });
  } catch (e) { Logger.log('AI 실패 요약 메일 실패(오늘 확인 표시 안 남김 — 다음 실행에서 다시): ' + e); return { sent: false, error: String(e) }; }
  props.setProperty(MP_AIFAIL_DAY_PROP_, today);
  return { sent: true, items: oldItems.length, bases: oldBases.length, prices: oldPrices.length, badNames: nBad };
}

// 문서들을 한꺼번에 읽어 "첫 실패가 24시간 넘게 전"인지. 반환 { flags:[true/false...] } | { error }
function mpAiFailOld_(docs, nowMs, ydayStr) {
  if (!docs.length) return { flags: [] };
  const base = 'https://firestore.googleapis.com/v1/projects/' + GCP_PROJECT_ID + '/databases/(default)/documents/';
  const headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  const reqs = docs.map(function (d) {
    const i = d.indexOf('/');
    return { url: base + d.slice(0, i) + '/' + encodeURIComponent(d.slice(i + 1)), headers: headers, muteHttpExceptions: true };
  });
  const dayStart = new Date(ydayStr + 'T00:00:00+09:00').getTime();
  const flags = [];
  let resps;
  try { resps = UrlFetchApp.fetchAll(reqs); } catch (e) { return { error: String(e).slice(0, 200) }; }
  for (let i = 0; i < resps.length; i++) {
    const code = resps[i].getResponseCode();
    if (code === 404) { flags.push(false); continue; }
    if (code !== 200) return { error: 'HTTP ' + code };
    const f = (JSON.parse(resps[i].getContentText()).fields || {}).firstAtMs || {};
    const first = Number(f.integerValue || f.doubleValue || 0) || dayStart;
    flags.push(first <= nowMs - 24 * 60 * 60 * 1000);
  }
  return { flags: flags };
}

// ===== 시황 리포트 2-라: 「시황-출처」 39줄 추가 (2026-12-22, 설계서 v1.10 §5-2) =====
// 항목번호·규격·단위는 2026-12-22 SunSirs 각 품목 페이지에서 직접 읽은 값(모두 RMB/ton, 12/22까지 매일 갱신).
// 형식: [원자재명, 종류, [1순위 항목번호, 항목명, 규격] 또는 null, [2순위 …] 또는 null, 사용, 메모, 연결]
//   연결(link) = 이미 수집 중인 줄의 1순위 출처를 그대로 가져옴(같은 항목번호로 줄 하나 더 — 12/22 재홍님 결정 ①)
const MP_2RA_ROWS_ = [
  ['요소', '주원자재', [89, 'Urea', '농업용 고급'], null, 'Y', ''],
  ['코발트', '주원자재', [602, 'Cobalt', 'Co ≥99.8%'], null, 'Y', ''],
  ['텅스텐', '주원자재', [1767, 'Ammonium paratungstate', 'APT-0, WO3 ≥88.5%'], [1769, 'Tungsten concentrate', '흑텅스텐 정광 WO3 ≥55%'], 'Y', '가까운 항목(금속 텅스텐의 원료) — 12/22 재홍님 사용 확정'],
  ['리튬', '주원자재', [733, 'Lithium carbonate', '공업용'], [1239, 'Lithium hydroxide', '공업용'], 'Y', ''],
  ['암모니아', '주원자재', [965, 'Liquid ammonia', '액화 고급'], null, 'Y', ''],
  ['황', '주원자재', [427, 'Sulfur', '공업용 입상 S ≥99%'], null, 'Y', ''],
  ['과산화수소', '주원자재', [758, 'Hydrogen peroxide', '공업용 ≥27.5%'], null, 'Y', ''],
  ['소다애시', '주원자재', [737, 'Soda ash', '공업용 중질'], [226, 'Soda ash', '공업용 경질'], 'Y', ''],
  ['중탄산나트륨', '주원자재', [1317, 'Sodium Bicarbonate', '식품용 ≥99.0%'], null, 'Y', ''],
  ['구연산', '주원자재', [1471, 'Citric Acid Monohydrate', '99%'], [1481, 'Citric Acid Anhydrous', '99.5~100.5%'], 'Y', ''],
  ['포름산', '주원자재', [1302, 'Formic acid', '공업용 ≥85%'], null, 'Y', ''],
  ['옥살산', '주원자재', [1476, 'Oxalic Acid', '99.6%'], null, 'Y', ''],
  ['붕사', '주원자재', [1521, 'borax', '(사이트 규격 표시 없음)'], null, 'Y', ''],
  ['치오요소', '주원자재', [1497, 'Thiourea', '(사이트 규격 표시 없음)'], null, 'Y', ''],
  ['황산암모늄', '주원자재', [741, 'Ammonium sulfate', 'N ≥20.5%'], null, 'Y', ''],
  ['황산아연', '주원자재', [1582, 'Zinc sulfate heptahydrate', '7수화물(규격 표시 없음)'], null, 'Y', ''],
  ['황산나트륨', '주원자재', [1547, 'anhydrous sodium sulfate', '무수(규격 표시 없음)'], [1504, 'Glauber salt', '망초(규격 표시 없음)'], 'Y', ''],
  ['아질산나트륨', '주원자재', [1585, 'Sodium nitrite', '(사이트 규격 표시 없음)'], null, 'Y', ''],
  ['염화아연', '주원자재', [1726, 'Zinc chloride', '(사이트 규격 표시 없음)'], null, 'Y', ''],
  ['차염소산소다', '주원자재', [1466, 'Sodium Hypochlorite', '액상 10%'], [1776, 'Sodium Hypochlorite', '액상 10%(다른 지역)'], 'Y', ''],
  ['아크릴아마이드', '주원자재', [1615, 'Acrylamide', '(사이트 규격 표시 없음)'], [1283, 'PAM', '양이온 분자량 1200만'], 'Y', ''],
  ['에틸렌옥사이드', '주원자재', [856, 'Ethylene oxide', '공업용 99.90%'], null, 'Y', ''],
  ['프로필렌옥사이드', '주원자재', [438, 'Propylene oxide', '고급'], null, 'Y', ''],
  ['전분', '주원자재', [1209, 'Corn starch', '식품용 1급 수분 ≤14%'], null, 'N', '가까운 항목 — 회사 전분이 옥수수 전분인지 확인되면 Y'],
  ['소석회', '주원자재', [1625, 'Calcium oxide (quicklime)', '생석회 CaO(규격 표시 없음)'], null, 'N', '다른 물질(생석회) — 참고용'],
  ['규산나트륨', '주원자재', [1540, 'sodium metasilicate pentahydrate', '메타규산나트륨 5수화물'], null, 'N', '다른 제품(메타규산나트륨) — 참고용'],
  ['중아황산소다', '주원자재', [648, 'Sodium metabisulfite', '공업용 ≥96.5%'], null, 'Y', '가까운 항목(메타중아황산나트륨) — 12/22 재홍님 사용 확정'],
  ['염', '주원자재', [1618, 'Water softener salt', '연수기용 소금(규격 표시 없음)'], null, 'Y', '가까운 항목(연수기용 소금) — 12/22 재홍님 사용 확정'],
  ['나일론', '주원자재', null, null, 'Y', '이미 있는 PA6·PA66과 같은 항목(이름 연결)', ['PA6', 'PA66']],
  ['아크릴 수지', '주원자재', null, null, 'Y', '이미 있는 PMMA와 같은 항목(이름 연결)', ['PMMA']],
  ['폴리우레탄', '주원자재', null, null, 'Y', '이미 있는 MDI·TDI와 같은 항목(이름 연결)', ['MDI', 'TDI']],
  ['형석', '기초 원료', [231, 'Fluorite', '정광 FC-97 공업용'], null, 'Y', '테프론·불화소다의 기초 원료 후보'],
  ['R22', '기초 원료', [1287, 'R22', '≥99.9%'], null, 'Y', '테프론의 기초 원료 후보'],
  ['페놀', '기초 원료', [464, 'Phenol', '고급 99.9%'], null, 'Y', '페놀수지의 기초 원료 후보'],
  ['포름알데히드', '기초 원료', [778, 'Formaldehyde', '공업용 ≥37%'], null, 'Y', '페놀수지의 기초 원료 후보'],
  ['CPL', '기초 원료', [1249, 'CPL', '결정점 68.9℃ 고급'], null, 'Y', '나일론(카프로락탐)의 기초 원료 후보'],
  ['아크릴로니트릴', '기초 원료', [1324, 'Vinyl cyanide', '≥99.50%'], null, 'Y', '니트릴고무·ABS의 기초 원료 후보'],
  ['질산', '기초 원료', [723, 'Nitric acid', '공업용 98%'], null, 'Y', '니트로셀룰로오스의 기초 원료 후보'],
  ['MMA', '기초 원료', [1505, 'Methacrylate', '99.9%'], null, 'Y', '아크릴 수지의 기초 원료 후보']
];

// 「시황-출처」 A~N 한 줄로. link 줄은 이미 있는 줄(이름 = link[0], link[1])의 1순위 출처 칸(C~G)을 그대로 가져온다.
function mp2raRow_(d, byName) {
  const src = 'SunSirs(생의사)', unit = '위안/톤';
  let p1 = d[2] ? [src, d[2][0], d[2][1], d[2][2], unit] : ['', '', '', '', ''];
  let p2 = d[3] ? [src, d[3][0], d[3][1], d[3][2], unit] : ['', '', '', '', ''];
  if (d[6]) {
    const a = byName[d[6][0]], b = d[6][1] ? byName[d[6][1]] : null;
    if (!a || (d[6][1] && !b)) return null;
    p1 = a.slice(2, 7);
    if (b) p2 = b.slice(2, 7);
  }
  return [d[0], d[1]].concat(p1, p2, [d[4], d[5]]);
}

// 편집기에서 ▶실행(1번). A열에 이미 있는 원자재명은 건너뛴다(다시 실행해도 중복 없음). 다른 줄·P~U열(출처 목록)은 건드리지 않음.
// 새 줄은 A열 마지막 줄 바로 아래부터(P~U열이 아래로 길어도 A열 기준). 이 줄들은 다음 날 2시 수집부터 받는다.
function mpAddSources2ra() {
  const src = getSS_().getSheetByName(MP_SRC_SHEET_);
  if (!src) throw new Error('「' + MP_SRC_SHEET_ + '」 시트가 없음');
  const vals = src.getRange(2, 1, Math.max(src.getLastRow() - 1, 1), MP_SRC_HEAD_.length).getValues();
  let lastA = 1;
  const byName = {};
  vals.forEach(function (r, i) { const n = String(r[0]).trim(); if (n) { lastA = i + 2; if (!byName[n]) byName[n] = r; } });
  const out = [], skipped = [], broken = [];
  MP_2RA_ROWS_.forEach(function (d) {
    if (byName[d[0]]) { skipped.push(d[0]); return; }
    const row = mp2raRow_(d, byName);
    if (!row) { broken.push(d[0] + '(연결할 ' + d[6].join('·') + ' 줄이 없음)'); return; }
    out.push(row);
  });
  if (out.length) {
    src.getRange(lastA + 1, 1, out.length, MP_SRC_HEAD_.length).setValues(out);
  }
  Logger.log('「' + MP_SRC_SHEET_ + '」 2-라: 추가 ' + out.length + '줄(' + (lastA + 1) + '행부터, 사용=Y ' + out.filter(function (r) { return r[12] === 'Y'; }).length + ' · N ' + out.filter(function (r) { return r[12] === 'N'; }).length + ')'
    + (skipped.length ? ', 이미 있어 건너뜀 ' + skipped.length + '줄(' + skipped.join(', ') + ')' : '') + (broken.length ? ', 못 만듦 ' + broken.join(', ') : ''));
  return { added: out.length, skipped: skipped, broken: broken };
}

// "해당 없음" 줄 고르기(mpRefillBaseNone용). 코드 있음·활성·H="해당 없음".
function mpPickBaseNoneTargets_(rawRows) {
  const list = [];
  (rawRows || []).forEach(function (r, i) {
    r = r || [];
    const code = mpBaseText_(r[0]), name = mpBaseText_(r[1]);
    if (!code || !name || mpBaseText_(r[3]) !== '활성' || mpBaseText_(r[7]) !== MP_BASE_STATUS_.NONE) return;
    list.push({ code: code, name: name, rowNumber: i + 2, prevStatus: MP_BASE_STATUS_.NONE });
  });
  return list;
}

// ===================== 시황 리포트 7-가: 국내 시세 — 한국환경공단 재활용가능자원 가격조사 (2026-12-30, 설계서 3-1) =====================
// - 자원순환마루 공식 OpenAPI(무료·이용허락범위 제한 없음, 하루 3,000번까지). 매월 10일 기준 값을 25일쯤 공개, 전국 평균(원/kg, 부가세 포함)을 저장.
// - 아이디·인증키는 스크립트 속성 KECO_API_USER·KECO_API_KEY. 키가 주소·오류 글에 남지 않게 본문(POST)으로 보내고, 오류 원문은 기록하지 않는다.
// - 항목번호는 우리가 붙인 번호(K…): 시트가 앞자리 0을 지우지 않고 SunSirs 번호와도 겹치지 않게.
const MP_KECO_URL_ = 'https://www.recycling-info.or.kr/sds/JsonApi.do';
const MP_KECO_SRC_ = '한국환경공단';
const MP_KECO_ITEMS_ = { K010201: '폐지(골판지)', K010101: '폐지(신문지)', K020101: '플레이크(PE)', K060101: '폐금속류(철스크랩)' }; // 항목번호 → OpenAPI 품목명(빈칸 뺌)
const MP_KECO_SPEC_ = '전국 평균 · 매월 10일 기준';
const MP_KECO_ROWS_ = [
  ['폐지(국내)', '주원자재', MP_KECO_SRC_, 'K010201', '골판지', MP_KECO_SPEC_, '원/kg', MP_KECO_SRC_, 'K010101', '신문지', MP_KECO_SPEC_, '원/kg', 'Y', '재활용 폐지의 국내 시세'],
  ['폐PE(국내)', '주원자재', MP_KECO_SRC_, 'K020101', '폐PE 플레이크', MP_KECO_SPEC_, '원/kg', '', '', '', '', '', 'Y', '재생 폴리에틸렌의 국내 시세'],
  ['고철(국내)', '기초 원료', MP_KECO_SRC_, 'K060101', '철스크랩', MP_KECO_SPEC_, '원/kg', '', '', '', '', '', 'Y', '철·스테인리스의 기초 원료(국내)']
];

// 그 해 자료 → { rows: [{ date:'yyyy-MM-10', name, value }] } 또는 { err }. err에는 키·아이디·주소를 넣지 않는다.
function mpKecoFetch_(year) {
  const props = PropertiesService.getScriptProperties();
  const user = String(props.getProperty('KECO_API_USER') || '').trim(), key = String(props.getProperty('KECO_API_KEY') || '').trim();
  if (!user || !key) return { err: '스크립트 속성 KECO_API_USER·KECO_API_KEY가 비어 있음' };
  let j = null;
  try {
    const r = UrlFetchApp.fetch(MP_KECO_URL_, { method: 'post', payload: { PID: 'MART01', YEAR: String(year), USRID: user, KEY: key }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return { err: '접속 실패(응답 ' + r.getResponseCode() + ')' };
    j = JSON.parse(r.getContentText());
  } catch (e) { return { err: '접속 실패 또는 답을 읽지 못함' }; }
  const code = String((((j && j.result) || [])[0] || {}).ERR_CODE || '없음');
  if (code === 'E099') return { rows: [] }; // 그 해 자료 없음(1월에 새 자료가 나오기 전)
  if (code === 'E002') return { err: '인증키 기한이 지남 — 자원순환마루 「API신청확인 및 관리」에서 기간 연장' };
  if (code === 'E003' || code === 'E004') return { err: '아이디나 인증키가 맞지 않음(' + code + ') — 스크립트 속성 확인' };
  if (code !== 'E000') return { err: '오류 코드 ' + code };
  const rows = [];
  (Array.isArray(j.data) ? j.data : []).forEach(function (d) {
    const m = /^(20\d\d)\D?(0[1-9]|1[0-2])$/.exec(String((d && d.INPUT_YYMM) || '').trim()), v = mpNum_(d && d.ALL_AVG);
    if (m && v !== null && v > 0) rows.push({ date: m[1] + '-' + m[2] + '-10', name: String(d.MATERIAL_NAME || '').replace(/\s+/g, ''), value: v });
  });
  return rows.length ? { rows: rows } : { err: '답에서 가격을 찾지 못함(칸 이름이 바뀌었을 수 있음)' };
}

// 「시황-출처」 줄(사용=Y) 중 환경공단 항목 → [{ name, id, item, unit }]
function mpKecoWant_(srcVals) {
  const want = [];
  (srcVals || []).forEach(function (r) {
    if (!r[0] || String(r[12]).trim().toUpperCase() !== 'Y') return;
    [[2, 3, 4, 6], [7, 8, 9, 11]].forEach(function (c) {
      const id = String(r[c[1]]).trim();
      if (/환경공단/.test(String(r[c[0]])) && MP_KECO_ITEMS_[id]) want.push({ name: String(r[0]).trim(), id: id, item: r[c[2]], unit: r[c[3]] });
    });
  });
  return want;
}

// 받은 자료 → 「시황-시세」 새 줄(이미 있는 날짜|원자재명|항목번호는 뺌, from 이전 달도 뺌). 날짜 순
function mpKecoLines_(want, rows, have, stamp, from) {
  const out = [];
  rows.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).forEach(function (p) {
    if (from && p.date < from) return;
    want.forEach(function (w) {
      const k = p.date + '|' + w.name + '|' + w.id;
      if (MP_KECO_ITEMS_[w.id] !== p.name || have[k]) return;
      have[k] = true;
      out.push([p.date, w.name, MP_KECO_SRC_, w.id, w.item, p.value, 'KRW', w.unit, 'Y', '', stamp]);
    });
  });
  return out;
}

// 매일 수집에서 부름. 25일(매월 갱신일)부터는 이번 달, 그 전에는 지난달 자료가 하나라도 없을 때만 OpenAPI를 1번 부른다.
function mpKecoCollect_(srcVals, have, now, stamp, problems) {
  try {
    const want = mpKecoWant_(srcVals);
    if (!want.length) return [];
    const day = Number(Utilities.formatDate(now, 'Asia/Seoul', 'dd'));
    let y = Number(Utilities.formatDate(now, 'Asia/Seoul', 'yyyy')), m = Number(Utilities.formatDate(now, 'Asia/Seoul', 'MM'));
    if (day < 25) { m--; if (!m) { m = 12; y--; } }
    const target = y + '-' + String(m).padStart(2, '0') + '-10';
    const lack = function () { return want.filter(function (w) { return !have[target + '|' + w.name + '|' + w.id]; }); };
    if (!lack().length) return [];
    const got = mpKecoFetch_(y);
    if (got.err) { problems.push('환경공단: ' + got.err); return []; }
    const out = mpKecoLines_(want, got.rows, have, stamp);
    const left = lack(); // 보통 25일 공개 — 다음 달 10일까지 없으면 한 번 알림(2027-01-01 7-다: 일부 품목만 빠져도)
    if (day === 10 && left.length) problems.push('환경공단: ' + m + '월 자료' + (left.length === want.length ? '가 아직 공개되지 않음' : '에 일부 품목이 없음 — ' + left.map(function (w) { return w.name + ' ' + w.item; }).join(', ') + '(지난 값이 그대로 보임)'));
    return out;
  } catch (e) { problems.push('환경공단: 처리 중 문제가 생겨 이번에는 건너뜀'); return []; }
}

// 편집기에서 ▶실행(1번): 「시황-출처」에 국내 3줄 + 최근 13개월 값 넣기. 다시 실행해도 중복 없음. 원자재마스터는 건드리지 않는다.
// 자료를 먼저 받아 보고, 못 받으면 시트에 아무것도 쓰지 않고 멈춘다.
function mpSetupKeco() {
  const now = new Date(), y = Number(Utilities.formatDate(now, 'Asia/Seoul', 'yyyy'));
  const a = mpKecoFetch_(y - 1), b = mpKecoFetch_(y);
  if (a.err || b.err) { Logger.log('멈춤(시트는 그대로): ' + (a.err || b.err)); return; }
  const all = a.rows.concat(b.rows);
  const last = all.reduce(function (x, p) { return p.date > x ? p.date : x; }, '');
  const absent = Object.keys(MP_KECO_ITEMS_).filter(function (id) { return !all.some(function (p) { return p.date === last && p.name === MP_KECO_ITEMS_[id]; }); });
  if (!last || absent.length) { Logger.log('멈춤(시트는 그대로): 최신 달에서 못 찾은 품목 ' + absent.map(function (id) { return MP_KECO_ITEMS_[id]; }).join(', ')); return; }
  const ss = getSS_(), src = ss.getSheetByName(MP_SRC_SHEET_), pr = ss.getSheetByName(MP_PRICE_SHEET_);
  if (!src || !pr) throw new Error('「' + MP_SRC_SHEET_ + '」 또는 「' + MP_PRICE_SHEET_ + '」 시트가 없음');
  // 1) 출처 줄(A열에 이미 있는 이름은 그대로)
  const vals = src.getRange(2, 1, Math.max(src.getLastRow() - 1, 1), MP_SRC_HEAD_.length).getValues();
  let lastA = 1; const byName = {};
  vals.forEach(function (r, i) { const n = String(r[0]).trim(); if (n) { lastA = i + 2; byName[n] = true; } });
  const add = MP_KECO_ROWS_.filter(function (r) { return !byName[r[0]]; });
  if (add.length) src.getRange(lastA + 1, 1, add.length, MP_SRC_HEAD_.length).setValues(add);
  // 2) 출처 목록(P~U열)의 환경공단 줄: 주기·받는 방법·이용 조건·마지막 수집
  const stamp = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  src.getRange(2, 16, Math.max(src.getLastRow() - 1, 1), 1).getValues().forEach(function (r, i) {
    if (String(r[0]).trim() === MP_KECO_SRC_) src.getRange(i + 2, 18, 1, 4).setValues([['매월(10일 기준·25일쯤 공개)', '자원순환마루 OpenAPI(MART01)', '이용허락범위 제한 없음(출처 표시함)', stamp]]);
  });
  // 3) 최근 13개월
  const have = {};
  if (pr.getLastRow() > 1) pr.getRange(2, 1, pr.getLastRow() - 1, 4).getValues().forEach(function (r) {
    have[(r[0] instanceof Date ? Utilities.formatDate(r[0], 'Asia/Seoul', 'yyyy-MM-dd') : String(r[0])) + '|' + String(r[1]).trim() + '|' + r[3]] = true;
  });
  const from = (Number(last.slice(0, 4)) - 1) + last.slice(4);
  const out = mpKecoLines_(mpKecoWant_(MP_KECO_ROWS_), all, have, stamp, from);
  if (out.length) {
    const r0 = pr.getLastRow() + 1;
    pr.getRange(r0, 1, out.length, 1).setNumberFormat('@');
    pr.getRange(r0, 1, out.length, MP_PRICE_HEAD_.length).setValues(out);
  }
  Logger.log('국내 시세 준비 끝: 출처 추가 ' + add.length + '줄, 시세 추가 ' + out.length + '줄(' + from.slice(0, 7) + '~' + last.slice(0, 7) + ')');
  Object.keys(MP_KECO_ITEMS_).forEach(function (id) {
    const p = all.filter(function (x) { return x.date === last && x.name === MP_KECO_ITEMS_[id]; })[0];
    Logger.log('  ' + MP_KECO_ITEMS_[id] + ' ' + last.slice(0, 7) + ' = ' + p.value + '원/kg');
  });
}

// ===================== 시황 리포트 7-가-2: SunSirs 기사 제목·항목 이름 목록 (2026-12-31, 설계서 4-8의 5) =====================
// - 왜: Cloud Run에서 SunSirs를 열면 로봇 확인 페이지(HW_CHECK)만 온다. 그 확인을 흉내 내 통과하지 않고, 정상으로 열리는 이 수집이 목록만 받아 시트에 둔다.
// - 「시황-기사」: 기사 번호·날짜·제목(본문은 받지 않음). 리포트가 번호만 있는 SunSirs 주소를 근거로 써도 되는지 이 표로 확인한다. 100일 지난 줄은 지운다.
// - 「시황-항목」: SunSirs 전체 항목 이름(약 441개). 7-라 자동 찾기가 읽는다.
// - 두 시트는 이 코드만 쓴다. 로봇 확인 페이지가 오면 그날은 바로 멈추고, 3일 이어서 못 받으면 관리자 메일 1통.
const MP_NEWS_SHEET_ = '시황-기사', MP_NEWS_HEAD_ = ['기사번호', '날짜', '제목'];
const MP_ITEM_SHEET_ = '시황-항목', MP_ITEM_HEAD_ = ['항목번호', '항목명', '분야', '최근 값', '처음 본 날', '마지막 본 날'];
const MP_NEWS_URL_ = 'https://www.sunsirs.com/commodity-news/list-';
const MP_ITEM_URL_ = MP_LIST_URL_ + 'rubber-plastics.html'; // 12/30 확인: 이 1장에 전체 항목이 있음
const MP_NEWS_KEEP_DAYS_ = 100, MP_NEWS_DAILY_PAGES_ = 15, MP_ITEM_MIN_ = 300, MP_LISTS_FAIL_DAYS_ = 3;
const MP_LISTS_FAIL_PROP_ = 'MP_LISTS_FAIL'; // 이어서 못 받은 날: '횟수|마지막 날짜'

function mpIsBotPage_(html) { return /HW_CHECK/.test(String(html)); }

// 페이지 1장 → 글. 못 받으면 오류를 던진다(로봇 확인 페이지면 BOT)
function mpListPage_(url) {
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
  const h = r.getContentText();
  if (mpIsBotPage_(h)) throw new Error('BOT 로봇 확인 페이지가 옴');
  return h.replace(/<!--[\s\S]*?-->/g, '');
}

function mpListText_(s) {
  return String(s).replace(/&#0?39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// 기사 목록 1장 → [[번호, 'yyyy-MM-dd', 제목]] (제목 바로 뒤에 날짜가 붙은 본 목록만 — 옆 칸의 추천 기사는 빠짐)
function mpParseNewsList_(html) {
  const re = /petail-(\d{1,8})\.html"[^>]*>([^<]*)<\/a>\s*<\/div>\s*<div class="shl-news-selldate">\s*(\d{4}-\d\d-\d\d)/g, out = [];
  let m;
  while ((m = re.exec(html)) !== null) if (mpListText_(m[2])) out.push([Number(m[1]), m[3], mpListText_(m[2])]);
  return out;
}

// 전체 항목 1장 → [[번호, 이름, 분야, 값]] (이름이 빈 항목은 뺌)
function mpParseItemList_(html) {
  const re = /<li data_id="(\d+)"[^>]*>\s*<a [^>]*>\s*<p>([^<]*)<\/p>\s*<p>([^<]*)<\/p>\s*<p>([^<]*)<\/p>\s*<p>([^<]*)<\/p>/g, out = [], seen = {};
  let m;
  while ((m = re.exec(html)) !== null) {
    const name = mpListText_(m[2].replace(/[^\x20-\x7e]/g, ' ')), v = mpNum_(m[5]);
    if (seen[m[1]] || !name) continue;
    seen[m[1]] = true;
    out.push([Number(m[1]), name, mpListText_(m[3]), v === null ? '' : v]);
  }
  return out;
}

function mpDayAgo_(now, n) { return Utilities.formatDate(new Date(now.getTime() - n * 86400000), 'Asia/Seoul', 'yyyy-MM-dd'); }
function mpCellDay_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd') : String(v).trim(); }

function mpListSheet_(name, head) {
  const ss = getSS_();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  const n = sh.getLastRow() - 1;
  return { sh: sh, rows: n > 0 ? sh.getRange(2, 1, n, head.length).getValues() : [] };
}

// 표 전체를 새 내용으로. 먼저 쓰고 남는 아래 줄만 비운다(쓰기가 실패하면 예전 내용이 남음). 날짜 칸은 글자로
function mpListWrite_(t, rows, width, dayCols) {
  if (!rows.length) return;
  const more = rows.length + 1 - t.sh.getMaxRows();
  if (more > 0) t.sh.insertRowsAfter(t.sh.getMaxRows(), more); // 새 시트는 1,000줄이라 모자라면 늘림
  dayCols.forEach(function (c) { t.sh.getRange(2, c, rows.length, 1).setNumberFormat('@'); });
  t.sh.getRange(2, 1, rows.length, width).setValues(rows);
  if (t.rows.length > rows.length) t.sh.getRange(rows.length + 2, 1, t.rows.length - rows.length, width).clearContent();
}

// 기사 목록 받기. all=true면 사이트가 보여 주는 끝(12/31 확인: 약 100장·두 달 반)까지, 아니면 이미 아는 기사가 나올 때까지(최대 15장).
// 도중에 멈춰도 그때까지 받은 것은 저장하고 오류를 다시 던진다. 반환: 새 기사 수
function mpCollectNews_(now, all, budgetMs) {
  const t = mpListSheet_(MP_NEWS_SHEET_, MP_NEWS_HEAD_), by = {}, t0 = Date.now(), keep = mpDayAgo_(now, MP_NEWS_KEEP_DAYS_);
  t.rows.forEach(function (r) { if (r[0]) by[r[0]] = [Number(r[0]), mpCellDay_(r[1]), String(r[2])]; });
  const seen = {};
  let added = 0, err = null, p = 1;
  try {
    for (; p <= (all ? 200 : MP_NEWS_DAILY_PAGES_) && Date.now() - t0 < budgetMs; p++) {
      if (p > 1) Utilities.sleep(700); // 사이트에 부담을 주지 않게 한 장씩 천천히
      const list = mpParseNewsList_(mpListPage_(MP_NEWS_URL_ + p + '.html'));
      if (!list.length) throw new Error('기사 목록 모양이 바뀌어 읽지 못함(' + p + '쪽)');
      const fresh = list.filter(function (a) { return !by[a[0]]; }), again = list.every(function (a) { return seen[a[0]]; });
      list.forEach(function (a) { seen[a[0]] = true; });
      fresh.forEach(function (a) { by[a[0]] = a; });
      added += fresh.length;
      if (again || list[list.length - 1][1] < keep || (!all && fresh.length < list.length)) break; // 마지막 장 반복 · 보관 기간 밖 · 아는 기사가 나옴
    }
  } catch (e) { err = e; }
  const rows = Object.keys(by).map(function (k) { return by[k]; }).filter(function (a) { return a[1] >= keep; }).sort(function (a, b) { return b[0] - a[0]; });
  if (added || rows.length < t.rows.length) mpListWrite_(t, rows, MP_NEWS_HEAD_.length, [2]);
  Logger.log('SunSirs 기사 목록: ' + Math.min(p, all ? 200 : MP_NEWS_DAILY_PAGES_) + '쪽까지, 새 기사 ' + added + '건, 저장된 기사 ' + rows.length + '건' + (rows.length ? '(' + rows[rows.length - 1][1] + '~' + rows[0][1] + ')' : ''));
  if (err) throw err;
  return added;
}

// 전체 항목 이름. 사라진 항목도 지우지 않는다(마지막 본 날로 구분). 반환: 새 항목 수
function mpCollectItems_(now) {
  const list = mpParseItemList_(mpListPage_(MP_ITEM_URL_)), today = mpDayAgo_(now, 0);
  if (list.length < MP_ITEM_MIN_) throw new Error('항목 목록이 ' + list.length + '개뿐이라 쓰지 않음');
  const t = mpListSheet_(MP_ITEM_SHEET_, MP_ITEM_HEAD_), by = {};
  t.rows.forEach(function (r) { if (r[0]) by[r[0]] = [Number(r[0]), r[1], r[2], r[3], mpCellDay_(r[4]), mpCellDay_(r[5])]; });
  let added = 0;
  list.forEach(function (x) { const old = by[x[0]]; if (!old) added++; by[x[0]] = [x[0], x[1], x[2], x[3], old ? old[4] : today, today]; });
  const rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a[0] - b[0]; });
  mpListWrite_(t, rows, MP_ITEM_HEAD_.length, [5, 6]);
  Logger.log('SunSirs 항목 이름: 받은 ' + list.length + '개, 새 항목 ' + added + '개, 저장 ' + rows.length + '개');
  return added;
}

// 매일 시세 수집 끝에 부름. 한쪽이 실패해도 다른 쪽은 하되, 로봇 확인 페이지면 그날은 더 부르지 않는다.
function mpCollectLists_() {
  const now = new Date(), today = mpDayAgo_(now, 0), errs = [];
  try { mpCollectNews_(now, false, 60000); } catch (e) { errs.push('기사 목록: ' + e.message); }
  if (!/BOT/.test(errs.join())) { try { mpCollectItems_(now); } catch (e) { errs.push('항목 이름: ' + e.message); } }
  const props = PropertiesService.getScriptProperties();
  if (!errs.length) { props.deleteProperty(MP_LISTS_FAIL_PROP_); return; }
  Logger.log('SunSirs 목록 문제: ' + errs.join(' / '));
  const f = String(props.getProperty(MP_LISTS_FAIL_PROP_) || '0|').split('|');
  if (f[1] === today) return; // 같은 날 다시 실행된 것은 하루로 셈
  const n = Number(f[0]) + 1;
  props.setProperty(MP_LISTS_FAIL_PROP_, n + '|' + today);
  if (n === MP_LISTS_FAIL_DAYS_) MailApp.sendEmail(ADMIN_EMAIL, '[MRO 워크허브] SunSirs 기사 목록을 ' + n + '일째 못 받음',
    errs.join('\n') + '\n\n시세 수집과는 별개입니다(시세에 문제가 있으면 따로 메일이 갑니다).\n리포트는 그대로 만들어지지만, 새 SunSirs 기사는 근거로 붙지 않습니다. 다시 받아지면 자동으로 이어집니다.', { name: 'MRO 워크허브' });
}

// 편집기에서 ▶실행(1번): 두 시트를 만들고, 사이트가 보여 주는 지난 기사 제목을 끝까지 받는다(약 3~4분). 다시 실행해도 중복 없음.
function mpSetupLists() {
  const now = new Date();
  mpCollectItems_(now);
  mpCollectNews_(now, true, 280000);
  Logger.log('준비 끝');
}
