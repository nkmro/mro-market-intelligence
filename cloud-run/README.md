# Cloud Run 백엔드 (cloud-run)

## 이 폴더는 무엇인가

`Code.gs`(Apps Script) 기반 백엔드의 일부 API를 더 빠르게 만들기 위해 도입한 **신규 백엔드**입니다. 전체 기능을 옮기는 것이 아니라, **실제로 트래픽이 있고 안전하게 검증한 API만 하나씩** 이곳으로 옮기고 있습니다. 여기 없는 기능은 전부 여전히 `apps-script/Code.gs`가 처리합니다.

- **GCP 프로젝트**: `mro-market-intelligence`
- **리전**: `asia-northeast3` (서울)
- **런타임**: Node.js 22 (2026-08-18 8개 함수 전체 업그레이드 완료), Cloud Functions (2nd gen), HTTP 트리거, 인증 없이 호출 가능(`--allow-unauthenticated`) — 대신 각 함수 내부에서 `sessionToken`으로 자체 인증
- ✅ **2026-08-18: Node.js 20 → Node.js 22 업그레이드 완료.** 기존 Node.js 20은 2026-04-30부터 지원 중단(deprecated) 상태였고 2026-10-30에 완전히 사용 중단(decommission)될 예정이었습니다. `@google-cloud/firestore@9.0.0`의 `package.json` engines 조건(`node >= 22`)과 맞춰 Node.js 22로 업그레이드했습니다 (근거는 이전 분석 그대로). 8개 함수 모두 pingTest 등 단순/진단용 함수부터 먼저 배포·검증한 뒤, 실제 트래픽이 있는 getTeamsTest·getSettingsTest까지 순차적으로 진행했으며, 전 함수 테스트 결과가 업그레이드 전(Node.js 20) 베이스라인과 기능적으로 동일함을 확인했습니다. **각 함수의 기존 Node.js 20 리비전은 삭제하지 않고 트래픽 0%로 보존**되어 있어 즉시 롤백 가능합니다 (`pingtest-00001-sax`, `getsettingstest-00001-zah` 등 — 콘솔의 "버전" 탭에서 직접 재확인함). 상세 내용은 저장소 루트의 `NODE22_UPGRADE_REPORT.md` 참고.

## 소스 구조

`cloud-run/mro-functions/`에 있는 **하나의 소스 디렉터리**에서 함수가 모두 배포됩니다 (`index.js` 하나에 여러 개의 `exports.함수이름`이 있고, 배포 시 `--entry-point`로 어느 함수를 쓸지 지정하는 방식). 즉 폴더가 함수마다 나뉘어 있는 게 아니라, **소스 하나 + 여러 진입점(entry point)** 구조입니다. **2026-08-18, 실제 GCP 콘솔의 `getSettingsTest` 함수 소스 보관 파일을 직접 내려받아 확인** — 그 시점에는 `index.js`에 `exports.*` 핸들러 8개가 들어있어 위 설명과 정확히 일치함을 확인했습니다. **(2026-08-21 갱신)** 이후 `pollSignalTest`, `getFeedTest`, `getNotificationsTest`, `getPostByIdTest`, `getCommentsTest`, `getThreadSeenTest`, `markThreadSeenTest`, `postCommentTest`가 차례로 추가되어 그 시점 `index.js`의 `exports.*` 핸들러는 총 16개였습니다. **(2026-09-01 갱신)** 그 사이 `loginTest`, `getItemsTest`, `getCustomersTest`, `getUsersTest`, `updateCommentTest`, `deleteCommentTest`, `upsertItemTest`, `upsertCustomerTest`, `updateUserTest`, `changePasswordTest`, `updateSettingsTest`, `registerPushSubscriptionTest`, `pushBatchTest`, `reminderBatchTest` 14개가 추가로 구현·배포되어, 현재 `index.js`의 `exports.*` 핸들러는 총 30개이고 전부 Cloud Run에 배포되어 있습니다 **(2026-11-10: 지금은 41개 — 아래 함수별 목록에 모두 있음)**(`grep -c "^exports\." index.js`로 직접 재확인, GCP 콘솔의 서비스 목록 29개 + 이번에 배포한 `registerPushSubscriptionTest` 1개 = 30개 일치). 아래 함수별 목록표에도 반영했습니다. 이 저장소의 `cloud-run/mro-functions/index.js`도 그 파일 그대로입니다(포맷팅 손실 없이 원본 그대로).

`index.js` 외에 `cloud-run/mro-functions/lib/` 아래에 여러 함수가 공유하는 모듈이 있습니다: `auth.js`(Firestore 세션 인증 공통화 — `getFeedTest`/`getNotificationsTest`/`getPostByIdTest`가 사용, 다른 함수들은 아직 각자 인라인된 동일 로직을 씀), `sheetsClient.js`(Sheets 읽기 공통 클라이언트), `feedEngine.js`(피드/댓글 판정 공용 로직 — Apps Script의 `buildFeedEntry_` 대응), `feedResponses.js`(응답 형태 조립), `writeIdempotency.js`(idempotencyKey 기반 쓰기 중복 방지 — `markThreadSeenTest`/`postCommentTest`가 사용).

의존 패키지(`package.json`): `@google-cloud/firestore@9.0.0`, `google-auth-library`(`package-lock.json` 기준 실제 설치 버전 `9.15.1`). Google Sheets 접근은 `google-auth-library`의 `GoogleAuth`가 Cloud Functions 실행 서비스 계정의 권한을 그대로 사용하고, Firestore도 마찬가지로 서비스 계정 IAM 권한만으로 동작합니다 (코드에 `process.env` 참조가 전혀 없음 — 직접 확인함). **다만 앱 코드가 직접 쓰는 환경변수/Secret은 없지만, Cloud Run/Functions 배포판이 자동으로 붙이는 `LOG_EXECUTION_ID=true` 라는 플랫폼 관리 환경변수 1개는 존재합니다** (2026-08-18 콘솔의 "변수 및 보안 비밀" 탭에서 직접 확인 — 이건 로그에 실행 ID를 남기는 GCF 표준 옵션이고, 개발자가 넣은 값이 아니며 Secret도 아닙니다).

`fix.py`, `fix2.py`는 실행 시 호출되는 코드가 아니라, **배포 전 로컬에서 한 번 돌리는 보조 스크립트**입니다. 한글 시트 탭 이름을 `index.js` 안에 유니코드 이스케이프(`\uXXXX`)로 안전하게 박아 넣기 위한 것으로 보입니다(추정: `gcloud functions deploy` 업로드 과정에서 한글이 깨지는 문제를 피하려는 용도). 배포 파이프라인의 일부이므로 참고용으로 이 저장소에도 그대로 보관합니다.

## 함수별 목록

| 함수(entry point) | URL | 대응 Apps Script 함수 | 상태 | 설명 |
|---|---|---|---|---|
| `getTeamsTest` | `.../getTeamsTest` | (팀 목록 조회 로직) | ✅ **프로덕션에 실제 연동됨** (`index.html`) | 인증 불필요. 회원가입 화면 팀 선택 드롭다운에 사용 중 |
| `getSettingsTest` | `.../getSettingsTest` | `handleGetSettings_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 실패 시 프론트에서 자동으로 Apps Script로 폴백 |
| `pollSignalTest` | `.../pollSignalTest` | `handlePollSignal_`(및 `buildFeedEntry_`/`getRelatedItems_`/`canViewComment_`) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, 30초 폴링) | POST + `sessionToken` 필요. `POLLSIGNAL_CLOUDRUN_TEST_RESULTS.md`에서 역할별 12개 시나리오 100% 일치 검증 후 연동. 실패 시 프론트에서 자동으로 Apps Script `pollSignal`로 폴백 **(2026-08-19 갱신: 기존에 이 표에 빠져 있던 것을 반영)** |
| `getTeamManagersTest` | `.../getTeamManagersTest` | `handleGetTeamManagers_` | ⏸ 검증만 완료, 미연동 | 프론트에 이 기능을 호출하는 곳이 없음 (최상위 `README.md`의 "getTeamManagers 분석" 참고) |
| `whoamiTest` | `.../whoamiTest` | (로그인/세션 확인 로직) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, `CLOUD_RUN_WHOAMI_URL`) | 로그인/whoami 전환 계획 2단계(`LOGIN_WHOAMI_MIGRATION_PLAN.md`) — 새로고침/재실행 시 세션을 가볍게 재확인. 실패 시 기존 `getFeed`의 `UNAUTHORIZED` 처리로 폴백 **(2026-08-21 정정: 이전에는 "실험/성능 측정용, 프로덕션 미연동"으로 표시되어 있었으나 실제로는 연동되어 있었음)** |
| `sessionSyncTest` | `.../sessionSyncTest` | `syncSessionToCloudRun_`가 호출하는 대상 | ⚙️ 내부 동기화용 | Apps Script 로그인 성공 시 이 함수를 호출해 Firestore `sessions/{sessionToken}`에 세션을 미러링(이중 쓰기). 실패해도 로그인 자체에는 영향 없음 |
| `getFeedTest` | `.../getFeedTest` | `handleGetFeed_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. `lib/auth.js`+`lib/feedEngine.js` 사용. 실패 시 자동으로 Apps Script `getFeed`로 폴백 |
| `getNotificationsTest` | `.../getNotificationsTest` | `handleGetNotifications_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 실패 시 자동으로 Apps Script `getNotifications`로 폴백 |
| `getPostByIdTest` | `.../getPostByIdTest` | `handleGetPostById_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 실패 시 자동으로 Apps Script `getPostById`로 폴백 |
| `getCommentsTest` | `.../getCommentsTest` | `handleGetComments_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 순수 읽기. 실패 시 자동으로 Apps Script `getComments`로 폴백 |
| `getThreadSeenTest` | `.../getThreadSeenTest` | `handleGetThreadSeen_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 순수 읽기. 실패 시 자동으로 Apps Script `getThreadSeen`으로 폴백 |
| `markThreadSeenTest` | `.../markThreadSeenTest` | `handleMarkThreadSeen_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(Sheets `spreadsheets` 스코프, 이 함수와 `postCommentTest`만 최소 권한으로 부여). upsert라 Apps Script와 각자 성공해도 안전하게 수렴 — 실패 시 자동으로 Apps Script `markThreadSeen`으로 폴백. `MARKTHREADSEEN_CLOUDRUN_DESIGN.md` 참고. **(2026-09-01 추가, 커밋 `f8ad0da`)** 팀장/임원 전용 "알림 전체 지우기" 버튼(`feed.html`의 `clearAllNotifInActiveTab()`)도 새 API 없이 이 경로를 스레드마다 반복 호출하는 방식으로 구현됨 — 자세한 내용은 최상위 `README.md`의 "Web Push / FCM 알림 구조" 절 참고 |
| `postCommentTest` | `.../postCommentTest` | `handlePostComment_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(Sheets `spreadsheets` 스코프). append 전용이라 markThreadSeen과 다른 3단 폴백 정책(명확한 사전 실패/애매한 실패/최종 실패) 적용 — 애매한 실패가 재시도까지 실패하면 Apps Script로 넘기지 않고 사용자에게 확인을 요청. `POSTCOMMENT_CLOUDRUN_DESIGN_v2.md` 참고 |
| `loginTest` | `.../loginTest` | `handleLogin_` | ✅ **프로덕션에 실제 연동됨** (`index.html`) | POST. 세션 발급 자체 — 가장 민감한 기능이라 postComment와 동일한 3단 폴백 정책(명확한 사전 실패/애매한 실패/최종 실패) 적용, 실패 시 자동으로 Apps Script `login`으로 폴백 (2026-08-24 설계 승인) |
| `getItemsTest` | `.../getItemsTest` | `handleGetItems_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 순수 읽기, `getComments`와 동일한 읽기 폴백 패턴(Track A) |
| `getCustomersTest` | `.../getCustomersTest` | `handleGetCustomers_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 순수 읽기, `getItems`와 동일한 읽기 폴백 패턴(Track A) |
| `getUsersTest` | `.../getUsersTest` | `handleGetUsers_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. 순수 읽기, `getItems`/`getCustomers`와 동일한 읽기 폴백 패턴(Track B) |
| `updateCommentTest` | `.../updateCommentTest` | `handleUpdateComment_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(본인이 작성한 댓글만 수정 가능). `postComment`와 동일한 3단 폴백 정책(Track A) |
| `deleteCommentTest` | `.../deleteCommentTest` | `handleDeleteComment_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**. `updateComment`와 동일한 3단 폴백 정책(Track A) |
| `upsertItemTest` | `.../upsertItemTest` | `handleUpsertItem_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(품목 등록/수정, 필요 시 신규 고객사도 함께 생성). `postComment`/`updateComment`와 동일한 3단 폴백 정책. `UPSERTITEM_UPSERTCUSTOMER_CLOUDRUN_DESIGN.md` 참고 |
| `upsertCustomerTest` | `.../upsertCustomerTest` | `handleUpsertCustomer_` | ⏸ 배포·검증 완료, 프론트 단독 연동 없음 | 고객사만 단독으로 등록하는 화면 진입점이 없어 프론트가 이 URL을 직접 부르지 않음 — 품목 등록 화면에서 `upsertItemTest`에 신규 고객사 정보를 함께 실어 보내는 방식으로만 간접 사용됨 |
| `updateUserTest` | `.../updateUserTest` | `handleUpdateUser_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(관리자 전용, `ADMIN_EMAIL`만 허용 — 서버가 판정). 3단 폴백 정책. `USERMGMT_CLOUDRUN_DESIGN.md` 참고 |
| `changePasswordTest` | `.../changePasswordTest` | `handleChangePassword_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(본인 전용). 3단 폴백 정책. `USERMGMT_CLOUDRUN_DESIGN.md` 참고 |
| `updateSettingsTest` | `.../updateSettingsTest` | `handleUpdateSettings_` | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. **쓰기**(관리자 전용). 3단 폴백 정책. `USERMGMT_CLOUDRUN_DESIGN.md` 참고 |
| `registerPushSubscriptionTest` | `.../registerPushSubscriptionTest` | 없음(신규 기능, Apps Script 대응 없음) | ✅ **프로덕션에 실제 연동됨** (`feed.html`) | POST + `sessionToken` 필요. FCM 푸시 토큰을 Firestore `pushSubscriptions/{email}_{deviceId}`에 upsert 저장. 로그인 시 자동 호출(`initPushOnLogin_`). 코드는 8/28에 커밋됐지만 Cloud Run 배포가 누락되어 있었고, **2026-09-01에 배포 완료**(그 전까지는 프론트가 정상 동작하는 것처럼 보여도 실제로는 아무 기기도 푸시를 등록하지 못하는 상태였음) |
| `pushBatchTest` | `.../pushBatchTest` | 없음(신규 기능) | ✅ **프로덕션에 실제 연동됨** (Cloud Scheduler `push-batch-5min`, 5분마다) | 사람이 직접 호출하는 API가 아님 — Cloud Scheduler 전용 배치. `role !== '일반'`인 사용자 전원에게 새 게시물/댓글 필요/답변 요청을 통합 푸시 1건으로 발송(0건 카테고리 제외, 전부 0건이면 미발송). `PUSH_NOTIFICATION_STAGE6_DESIGN.md` 참고. **(2026-09-01 버그 수정, 커밋 `be8d6fa`)** `lib/feedEngine.js`의 `hasUnreadReply`/`hasAwaitingReply`가 존재하지 않는 `comment.createdAt`(서버 원시 댓글 객체는 `createdAtRaw`만 가짐)을 참조해, 스레드를 한 번이라도 읽음 처리하면 그 뒤 새 답글을 영원히 감지 못하던 버그를 `sheetSerialToMs(createdAtRaw)` 기준 비교로 수정 |
| `reminderBatchTest` | `.../reminderBatchTest` | 없음(신규 기능) | ✅ **프로덕션에 실제 연동됨** (Cloud Scheduler `reminder-batch-hourly`, 매시 정각) | 사람이 직접 호출하는 API가 아님 — Cloud Scheduler 전용 배치. 설정 시트 `담당자댓글마감시각`(쉼표로 여러 시각 지정 가능, 예: `13,17`)에 맞춰 담당자에게 리마인더 푸시 발송. Firestore `reminderDeliveries`(`날짜_시각_이메일`)로 시각별 중복 발송 방지 |
| `getCompetencyTest` | `.../getCompetencyTest` | 없음(신규 기능, Apps Script 대응 없음) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, `CLOUD_RUN_GET_COMPETENCY_URL`) | POST + `sessionToken` 필요. 인사평가(역량평가) 읽기 — view `mine`(내 역량 기록)/`team`(팀 역량평가, 팀장·임원)/`criteria`(평가 기준 보기)/`ping`(관리자, 인사평가 설정). `year`(없으면 올해)로 연도 파일을 고르고 응답에 `years`·`yearMode`·`graceDay`. Apps Script 대체 경로 없음. 리비전 `getcompetencytest-00015-kes`(2026-11-10). `COMPETENCY_EVAL_CLOUDRUN_DESIGN_v1.md` 참고 |
| `saveCompetencyTest` | `.../saveCompetencyTest` | 없음(신규 기능) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, `CLOUD_RUN_SAVE_COMPETENCY_URL`) | POST + `sessionToken` 필요. **쓰기** — action `backfill`/`create`/`update`/`delete`/`reply`/`replyEdit`/`replyClear`/`editRequest`/`editApprove`/`editReject`/`review`/`reviewEdit`. `writeLocks/competencyEval` + `writeIdempotency`. 저장은 올해 파일, 또는 1월 유예 기간의 작년 파일만(그 밖 `YEAR_CLOSED`, 올해보다 큰 해 `BAD_YEAR`). 리비전 `savecompetencytest-00016-fub`(2026-11-10) |
| `getPerformanceTest` | `.../getPerformanceTest` | 없음(신규 기능) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, `CLOUD_RUN_GET_PERFORMANCE_URL`) | POST + `sessionToken` 필요. 인사평가(성과평가) 읽기 — view `ping`(관리자)/`mine`/`team`(임원·관리자)/`criteria`/`input`(팀장·관리자)/`settings`(관리자). 관리자만 `previewRole:'일반'`(mine에만 적용). view=settings는 마감 메일 켜짐·시각·최근 기록(Firestore `perfCloseMails` 1건)도 돌려줌. 리비전 `getperformancetest-00007-rog`(2026-11-13) |
| `savePerformanceTest` | `.../savePerformanceTest` | 없음(신규 기능) | ✅ **프로덕션에 실제 연동됨** (`feed.html`, `CLOUD_RUN_SAVE_PERFORMANCE_URL`) | POST + `sessionToken` 필요. **쓰기** — action `saveMonth`/`saveNote`/`close`/`reopen`/`saveOffices`/`saveSettings`(관리자만 — 평가 단위·공개 일수·마감 메일 켜짐/시각). `writeLocks/performanceEval` + `writeIdempotency`. 리비전 `saveperformancetest-00005-vok`(2026-11-13) |
| `unregisterPushSubscriptionTest` | `.../unregisterPushSubscriptionTest` | 없음(신규) | ✅ 연동됨 (`feed.html`·`index.html` 로그아웃) | POST + `sessionToken`. 로그아웃한 그 기기(`deviceId`)의 `pushSubscriptions` 문서만 `active:false`. 실패해도 로그아웃은 진행 |
| `getPinnedCommentsTest` | `.../getPinnedCommentsTest` | 없음(신규) | ✅ 연동됨 (`feed.html`) | 로그인한 모든 사용자. 고정 댓글을 조회자 팀 스코프로 다시 걸러서 돌려줌 |
| `pinCommentTest` / `unpinCommentTest` | `.../pinCommentTest` · `.../unpinCommentTest` | 없음(신규) | ✅ 연동됨 (`feed.html`) | 팀장/임원만. 전역 최대 3개(Firestore 트랜잭션), 이미 고정·해제된 요청도 성공(멱등) |
| `issueMailBatchTest` | (비공개) | 없음(신규) | ✅ 운영 중 (`dispatchBatchTest`가 매시 호출) | 비공개 배포 + OIDC. 설정 시각 이후 첫 실행에서 하루 1번 이슈 댓글 메일(회사 메일 서버). Firestore `issueMailRuns`·`issueMailDeliveries`. **2026-11-13**: 맨 앞에서 성과평가 월 마감 안내 메일(`runPerfCloseMail_`, 자체 try/catch — 이슈 메일 동작·응답 그대로) — Firestore `perfCloseMails`. 재배포는 비공개·Secret `SMTP_PASSWORD=issue-mail-smtp-password:latest`·실행 계정·256M·300초·최대 100 그대로(`--no-allow-unauthenticated`). 리비전 `issuemailbatchtest-00009-can` |
| `authCodeTest` | `.../authCodeTest` | 회원가입·비밀번호 찾기 처리 | ✅ 연동됨 (`index.html`, `CLOUD_RUN_AUTH_CODE_URL`) | `body.action` = `requestSignup`/`verifySignup`/`requestPasswordReset`/`confirmPasswordReset`. Firestore `authCodes`(10분)·`authRateLimits`(1시간). 1단계 실패 시 화면이 Apps Script로 전환 |
| `suggestMaterialsTest` | `.../suggestMaterialsTest` | `handleSuggestMaterials_` + `suggestRawMaterials` | ✅ 연동됨 (`feed.html` 품목 등록, Apps Script 시트 편집 프록시) | 팀장만(화면). AI 추천 + 원자재마스터 추가(`writeLocks/rawMaterialMaster`), `mode=sheet`면 품목마스터 F열까지. AI 키는 Secret → 환경변수. 로그 `[suggest]` |
| `materialSweepTest` | (비공개) | 없음 | ✅ 운영 중 (`dispatchBatchTest`가 15분마다 — `lib/dispatch.js` 5분 칸 3개에 1번, 매시 2·17·32·47분) | 품목마스터에서 A·B·C가 있고 F가 빈 행을 1회 최대 10행/4분 채움. **2026-12-21(시황 리포트 2-다)**: 그다음 남은 시간 안에서(마감 60초 넘게 남을 때만) 원자재마스터 H가 빈칸·"AI 실패"인 줄의 기초 원료 F·G·H를 별도 최대 10줄(같은 설정 `원자재점검1회처리한도`, `lib/baseMaterial.js`). F1~H1 머리글이 없으면 그 부분은 건너뜀. **2026-12-22(2-마)**: 그다음 원자재마스터 I열 「시세」가 빈칸·"AI 실패"인 줄 — 「시황-출처」에 같은 이름이 있으면 AI 없이 그 이름, 없으면 AI가 같은 물질 시세 최대 2개(별도 최대 10줄, `lib/priceName.js`). I1이 다른 글자면 건너뜀. `{"dryRun":true}`면 세 쪽 대상 목록만. Firestore `sweepRuns`·`materialSweepFails`·`baseMaterialSweepFails`·`materialRowClaims`·`writeLocks/rawMaterialMaster` |
| `dispatchBatchTest` | (비공개) | 없음 | ✅ 운영 중 (Cloud Scheduler `dispatch-batch-5min`) | 5분마다 `pushBatchTest`·`materialSweepTest`·`reminderBatchTest`·`issueMailBatchTest`를 일정대로 호출하고 1시간에 1번 만료 세션 정리(`lib/dispatch.js`). 하나라도 실패하면 500 |
| `reportBatchTest` | (비공개) | 없음 | 🆕 2026-12-23 시황 리포트 4-나 (`dispatchBatchTest`가 매시 2분) | 설정 `리포트게시시각`(기본 6) 이후 첫 호출에서 그날 요일 계열(원자재마스터 G열) 원자재의 리포트 게시물을 시황게시물에 추가(I=리포트·J=준비 → 4-가 숨김). AI = Bedrock Responses + 웹 검색(`store:false`, Secret `ai-openai-api-key`·materialSweepTest와 같음), 401/403 메일은 `issue-mail-smtp-password`. AI가 끝내 안 되면 숫자만(K=`숫자만`) → 다음 날부터 최대 2번 다시 채움. `{"dryRun":true}`(쓰지 않음)·`{"dryRun":true,"aiSample":1}`(AI 1건 시험). Firestore `reportRuns`·`reportAlerts`. 계산은 `lib/reportPost.js` |
| `firestoreTest` | `.../firestoreTest` | 없음 | 🧪 진단용 | Firestore 연결 확인용 스캐폴딩. 공개 API가 아님 |
| `sheetPingTest` | `.../sheetPingTest` | 없음 | 🧪 진단용 | Google Sheets API 연결 확인용 스캐폴딩. 공개 API가 아님 |
| `pingTest` | `.../pingTest` | 없음 | 🧪 진단용 | 가장 단순한 헬스체크. 공개 API가 아님 |

> URL 전체 형식: `https://asia-northeast3-mro-market-intelligence.cloudfunctions.net/<함수이름>`
> **2026-11-13**: `exports.*`는 성과평가 2개(`getPerformanceTest`·`savePerformanceTest`)를 더해 지금 43개입니다(같은 명령으로 확인).
> **2026-11-10**: `index.js`의 `exports.*`는 지금 41개입니다(`grep -o "^exports\.[A-Za-z]*" index.js`). 이 표에 빠져 있던 11개(`getCompetencyTest`·`saveCompetencyTest`·`unregisterPushSubscriptionTest`·`getPinnedCommentsTest`·`pinCommentTest`·`unpinCommentTest`·`issueMailBatchTest`·`authCodeTest`·`suggestMaterialsTest`·`materialSweepTest`·`dispatchBatchTest`)를 각 함수 위 코드 주석으로 확인해 추가했습니다. `pushBatchTest`·`reminderBatchTest` 줄의 Scheduler 작업 이름은 옛 이름이고, 2026-11-09부터는 `dispatchBatchTest`가 호출합니다(아래 Cloud Scheduler 절).
> 이 표는 2026-09-01 기준입니다(GCP 콘솔의 실제 서비스 목록 및 `feed.html`/`index.html`/`cloud-run/mro-functions/index.js` 코드를 직접 대조해 갱신). 2026-08-21 버전 이후 `loginTest`/`getItemsTest`/`getCustomersTest`/`getUsersTest`/`updateCommentTest`/`deleteCommentTest`/`upsertItemTest`/`upsertCustomerTest`/`updateUserTest`/`changePasswordTest`/`updateSettingsTest`/`registerPushSubscriptionTest`/`pushBatchTest`/`reminderBatchTest` 14개 행이 추가됐습니다. 이전 버전에는 `getFeedTest`/`getNotificationsTest`/`getPostByIdTest`/`getCommentsTest`/`getThreadSeenTest`/`markThreadSeenTest`/`postCommentTest` 7개 함수가 통째로 빠져 있었고(추가된 시점에 표 갱신이 누락됨), `whoamiTest`도 실제로는 연동되어 있는데 "실험용"으로 잘못 표시되어 있었습니다.

## Firestore 구조

> 컬렉션 전체 목록(15개)과 용도는 최상위 [`README.md`](../README.md)의 "Firestore 컬렉션 전체 목록" 절이 최신입니다. 이 절은 초기 컬렉션의 필드 상세입니다.

- 컬렉션 `sessions`, 문서 ID = `sessionToken`
- 필드: `email`(string), `createdAt`(Timestamp), `expiresAt`(Timestamp — 6시간 후 만료)
- Apps Script가 로그인 시 이 컬렉션에 세션을 기록하고(`sessionSyncTest` 경유), Cloud Run 함수들은 요청받은 `sessionToken`으로 이 컬렉션을 조회해 로그인 여부/만료 여부를 확인합니다.

### `loginLocks` — 로그인 동시성 잠금 (`loginTest` 전용)

- 문서 ID = `email`
- `acquireLoginLock_`/`releaseLoginLock_`(`index.js`)이 사용. 같은 이메일로 로그인 요청이 동시에 들어오는 경우를 막기 위한 잠금으로, `writeLocks`와는 별개의 컬렉션입니다.
- 잠금 유효 시간 10초(오래된 잠금은 stale로 간주해 무시), 잠금 획득 대기 최대 3초.

### `writeLocks` — 쓰기 동시성 잠금 (`lib/writeLock.js`, 여러 함수가 공유)

- 문서 ID = `lockName`(예: `upsertItemAndCustomer` — `upsertItemTest`/`upsertCustomerTest`가 같은 잠금 이름을 공유. 2026-11-10 기준 이름 3개: `upsertItemAndCustomer`, `rawMaterialMaster`(원자재 추천 `suggestMaterialsTest`/`materialSweepTest`, Apps Script 폴백과 공유), `competencyEval`(`saveCompetencyTest`). 2026-11-13 추가: `performanceEval`(`savePerformanceTest`))
- `acquireLock`/`releaseLock`으로 구성된 범용 모듈. `loginLocks`처럼 특정 함수 전용이 아니라, 여러 쓰기 API가 이름만 다르게 지정해 재사용하는 공통 잠금 장치입니다.

### `writeIdempotency` — 쓰기 API 중복 실행 방지 (`lib/writeIdempotency.js`, `withIdempotency()`)

- 문서 ID = `idempotencyKey`(클라이언트가 요청마다 생성해 전달)
- TTL 6시간. Apps Script의 `withIdempotency_`와 동일한 목적(네트워크 재시도로 같은 쓰기가 두 번 실행되는 것을 방지)을 Cloud Run 쪽에서 구현한 것.
- 적용된 엔드포인트 13개(2026-11-10 코드 대조): `markThreadSeenTest`, `postCommentTest`, `loginTest`, `updateCommentTest`, `deleteCommentTest`, `upsertItemTest`, `upsertCustomerTest`, `updateUserTest`, `changePasswordTest`, `updateSettingsTest`, `authCodeTest`, `suggestMaterialsTest`, `saveCompetencyTest`

### `pushSubscriptions` — FCM 푸시 구독 (`registerPushSubscriptionTest`가 upsert)

- 문서 ID = `{email}_{deviceId}` (예: `jhjoo@nkmro.com_28831576-8ee7-44e1-...`) — 기기 하나당 문서 하나. 같은 기기로 재등록해도 upsert라 새 문서가 쌓이지 않음
- 필드: `email`, `deviceId`, `fcmToken`(string), `active`(boolean), `updatedAt`(Timestamp)
- `deviceId`는 `feed.html`의 `getOrCreateDeviceId()`가 기기당 한 번만 만들어 `localStorage`(`mro_device_id`)에 저장해두고 재사용. 로그인마다 `initPushOnLogin_()` → `syncPushTokenIfNeeded()`가 토큰이 바뀐 경우에만 이 컬렉션에 씀

### `pushNotifyState` — 통합 푸시(`pushBatchTest`) 중복 발송 방지

- 문서 ID = `{email}`
- 필드: `signature`(string, 예: `"1-8-1"` = 새 게시물-댓글 필요-답변 요청 건수를 하이픈으로 이어붙인 값), `updatedAt`(Timestamp)
- `pushBatchTest`가 5분마다 이 signature를 최신 집계와 비교해서, 값이 바뀐 경우에만 실제 푸시를 보내고 문서를 갱신함(같은 상태가 계속되면 반복 발송 안 함)

### `reminderDeliveries` — 담당자 댓글 마감 리마인더(`reminderBatchTest`) 중복 발송 방지

- 문서 ID = `{날짜(YYYY-MM-DD)}_{targetHour}_{email}` (예: `2026-09-01_17_jhjoo@nkmro.com`)
- 시각(`targetHour`)별로 문서를 분리해서, 설정 `담당자댓글마감시각`에 여러 시각(예: `13,17`)을 지정해도 각 시각마다 하루에 딱 한 번씩만 발송됨 — 자세한 로직은 아래 "Cloud Scheduler 작업" 절 참고

## Cloud Scheduler 작업 (현재 1개 — `dispatch-batch-5min`)

`pushBatchTest`/`reminderBatchTest`는 사람이 호출하는 API가 아니라 Cloud Scheduler가 정해진 주기로 HTTP 호출을 트리거합니다. (콘솔: `console.cloud.google.com/cloudscheduler?project=mro-market-intelligence`, 리전 `asia-northeast3`, 2026-09-01 기준 둘 다 `Enabled`)

| 작업 이름 | cron(Asia/Seoul) | 대상 함수 | 설명 |
|---|---|---|---|
| `push-batch-5min` | `*/5 * * * *` (5분마다) | `pushBatchTest` | `role !== '일반'`인 사용자 전원에게 새 게시물/댓글 필요/답변 요청을 통합해 푸시 1건으로 발송(0건 카테고리 제외, 전부 0건이면 미발송) |
| `reminder-batch-hourly` | `0 * * * *` (매시 정각) | `reminderBatchTest` | 설정 `담당자댓글리마인더사용`이 `TRUE`일 때만 동작. `담당자댓글마감시각`(쉼표로 복수 시각 지정 가능, 예: `13,17`)에 도달한 `role === '담당'` 사용자 중, 배정됐지만 댓글이 0건인 품목이 있으면 리마인더 푸시 발송 |

> **(2026-11-04 요금 절감 1-다)** 위 2개와 `issue-mail-hourly`·`material-sweep-15m`(총 4개)을 작업 1개 `dispatch-batch-5min`(`2-59/5 * * * *`, OIDC → 비공개 함수 `dispatchBatchTest`)으로 합칩니다. `dispatchBatchTest`는 기존 함수 4개를 **기존 주소 그대로** ID 토큰으로 호출합니다 — push는 매번, sweep은 매시 2·17·32·47분, reminder·issueMail은 매시 2분(기존 정각보다 2분 늦음). 같은 매시 2분에 만료 후 24시간 지난 `sessions` 문서를 최대 300개 지웁니다. 코드: `lib/dispatch.js`, 테스트: `tests/dispatch_tests.js`. 옛 작업 4개는 일시중지 → 이틀 확인 후 삭제, 그 뒤 `pushBatchTest`/`reminderBatchTest`의 공개 호출(allUsers)을 제거합니다. 각 함수를 수동으로 호출해 볼 때는 위 "대상 함수"를 그대로 쓰면 됩니다(동작 변경 없음).

> **(2026-11-09 완료)** 이틀 확인(11/5~11/8, `dispatch` 오류 0건·만료 세션 정리 끝) 뒤 옛 작업 4개를 **삭제**했고, `pushBatchTest`/`reminderBatchTest`의 공개 호출(allUsers)을 없애 지금은 기본 Compute 서비스 계정만 부를 수 있습니다. 이 프로젝트의 Scheduler 작업은 `dispatch-batch-5min` 1개뿐이고, 위 표는 각 배치가 하는 일을 설명하는 참고용입니다.

**`담당자댓글마감시각` 복수 시각 지원 방식**: 매시 정각 실행마다 `deadlineHours`(설정값을 쉼표로 파싱한 배열, 예 `[13, 17]`) 중 `현재시각 >= 시각`을 만족하는 것들(`dueHours`)을 구하고, 그중 가장 큰 값을 `targetHour`로 삼아 `reminderDeliveries/{날짜}_{targetHour}_{email}` 문서 존재 여부로 발송 여부를 판정합니다. 예를 들어 `13,17`을 지정하면 13시 정각 실행에서 `targetHour=13` 문서가 만들어지고, 14~16시 정각 실행은 이미 그 문서가 있어 아무 것도 안 하다가, 17시 정각에 `targetHour=17` 문서가 새로 만들어지며 다시 한 번 발송됩니다 — 시각마다 독립적으로 하루 한 번씩 발송되는 구조입니다.

## AI 공급자 (원자재 추천)

- `suggestMaterialsTest`·`materialSweepTest`는 환경변수 `AI_PROVIDER`로 AI를 고릅니다(코드 기본값 `DEEPSEEK`).
- **2026-11-09부터 `AI_PROVIDER=OPENAI`**. 키는 Secret `ai-openai-api-key` → 환경변수 `OPENAI_API_KEY`. 모델은 `OPENAI_MODEL`(없으면 `gpt-5.4-mini`), 추론 강도는 `OPENAI_REASONING_EFFORT`(없으면 `low`). 추론 강도 `none`은 시험에서 엉뚱한 답이 나와 쓰지 않습니다.
- Apps Script(뉴스 수집 등 `callAI_`·일괄 호출)도 스크립트 속성 `AI_PROVIDER=OPENAI`로 같은 모델을 씁니다.
- 되돌리기: Cloud Run은 배포 명령에 `--update-env-vars AI_PROVIDER=DEEPSEEK`, Apps Script는 속성 `AI_PROVIDER=DEEPSEEK`. DeepSeek 키(`ai-deepseek-api-key`)는 지우지 않고 남겨 둡니다.
- 시험·결정 근거: [`OPENAI_PROVIDER_DESIGN_v1.md`](../OPENAI_PROVIDER_DESIGN_v1.md).

## 배포 방법

```bash
cd cloud-run/mro-functions
gcloud functions deploy <함수이름> \
  --gen2 --runtime=nodejs22 --region=asia-northeast3 \
  --source=. --entry-point=<함수이름> \
  --trigger-http --allow-unauthenticated \
  --project=mro-market-intelligence --quiet
```

`<함수이름>`을 위 표의 entry point 중 하나로 바꿔서 실행합니다. `index.js`를 수정한 뒤에는, 그 코드를 실제로 사용하는 **모든** entry point를 각각 다시 배포해야 합니다 (하나의 파일을 여러 함수가 공유하기 때문).

> **요금 관련 (2026-12-01)**: 배포할 때마다 서버 이미지가 Artifact Registry `gcf-artifacts` 저장소에 쌓입니다. 2026-12-01부터 자동 정리 규칙(`keep-latest-2` 함수마다 최근 2개 남김 · `delete-older-than-7d` 그 밖에 7일 지난 것 삭제)이 걸려 있어 따로 지울 필요가 없습니다. 함수를 새로 만들거나 자주 부르는 배치를 추가하면 CPU 무료 한도(지금 약 45%)에 바로 영향이 있으니, 루트 README의 "서버 CPU 및 요금 분석" 절과 [`COST_CPU_REDUCTION_DESIGN_v1.md`](../COST_CPU_REDUCTION_DESIGN_v1.md)를 먼저 확인하세요.

## 롤백 방법

- **프론트엔드(`feed.html`/`sw.js`) 단독 수정 롤백**: `pushBatchTest`/`reminderBatchTest`/`registerPushSubscriptionTest`처럼 Cloud Run 함수가 관여하지 않는 순수 프론트 수정(예: 2026-09-01 커밋 `2d142b6`, `f214df0`, `f8ad0da`, `abc64bf`)은 GitHub의 이전 커밋으로 파일만 되돌려 다시 커밋하면 됩니다 — GitHub Pages가 자동 재배포하고, `sw.js`의 `fetch` 리스너가 `cache:'no-store'`를 강제하므로 별도 캐시 무효화가 필요 없습니다. `abc64bf`(알림 중복 방지 구조 개선)를 롤백할 경우, 클라이언트 `localStorage`에 이미 저장된 `mro_last_notif_count::{email}` 키는 이전 코드가 그냥 무시하므로 별도로 지울 필요는 없습니다.
- **개별 API 트래픽 롤백**: 프론트엔드(`index.html`/`feed.html`)의 `CLOUD_RUN_..._URL` 상수를 빈 문자열로 바꾸면, 그 즉시 해당 API는 기존 Apps Script 경로로 되돌아갑니다. (가장 흔히 쓰는 방법)
- **함수 자체 롤백**: `gcloud functions deploy`는 매번 새 리비전을 만듭니다. Cloud Console → Cloud Functions → 해당 함수 → "리비전" 탭에서 이전 리비전으로 트래픽을 이동할 수 있습니다. 단, 2026-12-01부터 서버 이미지 자동 정리 규칙이 함수마다 **최근 2개 이미지**만 남기므로, 그보다 오래된 리비전으로 옮기면 이미지가 없어 실패할 수 있습니다 — 그때는 아래 "소스 롤백"(이전 커밋으로 다시 배포)을 씁니다.
- **소스 롤백**: 이 저장소의 이전 커밋에 있는 `cloud-run/mro-functions/index.js`로 되돌린 뒤 다시 배포하면 됩니다.

## 앞으로 지켜야 할 원칙

1. **새 Cloud Run 함수를 만들거나 기존 함수를 수정하면, 반드시 이 저장소의 `cloud-run/mro-functions/index.js`도 함께 갱신해서 커밋합니다.** Cloud Run 콘솔에만 존재하고 GitHub에는 없는 코드가 생기지 않도록 합니다.
2. 실제 서비스에 연동하기 전에는 반드시: (1) 결과가 Apps Script와 동일한지 확인, (2) 인증/권한 체크가 정확한지 확인(관리자/일반 계정 등 여러 케이스), (3) 실패 시 자동으로 Apps Script로 되돌아가는 폴백 구조를 갖추기.
3. 진단용 함수(`pingTest`, `sheetPingTest`, `firestoreTest`)는 공개 API로 취급하지 않습니다 — 필요 없어지면 정리해도 됩니다.
