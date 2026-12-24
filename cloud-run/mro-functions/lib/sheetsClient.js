// [DELIVERY] cloud-run/mro-functions/lib/sheetsClient.js 전체 교체용 — GitHub 커밋본이 곧 gcloud 배포 소스(단일본). (2026-09-28 rowsToItems에 원자재수정일 I열 추가; 2026-11-18 rowsToUsers에 teams(소속팀+L열 겸임팀))
// cloud-run/mro-functions/lib/sheetsClient.js
//
// Sheets 읽기 공통화. pollSignalTest가 이미 쓰던 GoogleAuth 클라이언트 생성 +
// values:batchGet 호출 패턴을 일반화하고, 시트 행 배열 -> 객체 배열 변환(사용자팀마스터/
// 시황게시물/품목마스터/댓글/설정)을 한 곳에 모았다. 캐시/재시도/hedge는 두지 않는다
// (기존 모든 Cloud Run 함수와 동일한 설계 원칙 — cloud-run/README.md 참고).
//
// 날짜 처리 원칙(중요): 이 파일은 "읽기"만 책임진다. 시황게시물.createdAt/품목마스터.
// registeredAt/댓글.createdAt/사용자팀마스터.lastCheckedAt 4개 열은 실제 Date 셀이라
// Sheets API가 UNFORMATTED_VALUE로 시리얼 넘버를 돌려주지만, 이 파일은 그 값을 그대로
// (*Raw 접미사로) 넘기기만 하고 ms/ISO 변환은 하지 않는다 — 변환은 lib/feedEngine.js
// (판정 시 비교용 ms)와 lib/feedResponses.js(응답 노출용 ISO 문자열)가 각자 필요한
// 시점에 한다.

const { GoogleAuth } = require('google-auth-library');
const teamsLib = require('./teams');

async function getSheetsClient() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  return auth.getClient();
}

// ranges: encodeURIComponent 처리된 A1 범위 문자열 배열 (예: ['시트!A2:I', ...])
// opts.unformatted: true면 valueRenderOption=UNFORMATTED_VALUE (날짜를 시리얼 넘버로 받기 위함).
// 반환: resp.data.valueRanges 배열 그대로 (각 원소.values가 행 배열).
async function batchGetValues(client, spreadsheetId, ranges, opts) {
  opts = opts || {};
  let url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?` +
    ranges.map(function (r) { return 'ranges=' + r; }).join('&');
  if (opts.unformatted) url += '&valueRenderOption=UNFORMATTED_VALUE';
  const resp = await client.request({ url });
  return (resp.data && resp.data.valueRanges) || [];
}

// 사용자팀마스터 (!A2:L) : email,name,role,team,status,lastCheckedAt(F),... (G/H는 이번 범위에서 안 씀)
// teams = 소속팀(D) + 겸임팀(L) — lib/teams.js (2026-11-18 팀장 겸임)
function rowsToUsers(rows) {
  return rows.map(function (row) {
    return {
      email: row[0],
      name: row[1],
      role: row[2],
      team: row[3],
      status: row[4],
      lastCheckedAtRaw: row[5],
      teams: teamsLib.teamsOf(row[3], row[teamsLib.EXTRA_COL])
    };
  });
}

// 시황게시물 (!A2:J) : id,materialCode,materialName,title,summary,link,pubDate,createdAt(H),구분(I),공개(J)
// 2026-12-22 시황 리포트 4-가(설계서 v1.12 §4-2): I열 구분=`리포트`이고 J열 공개가 `공개`가 아닌 게시물(준비 중 리포트)은
//   여기서 빼서 돌려준다 → 이 함수를 쓰는 모든 경로(피드·알림·리마인더·푸시·게시물 조회·댓글·이슈 댓글 메일 등)에서 누구에게도 안 보임
//   (관리자 확인은 5단계 리포트 화면이 따로 읽음). I열이 빈칸인 뉴스 게시물은 예전과 똑같다.
const REPORT_KIND = '리포트';
const REPORT_OPEN = '공개';
function isHiddenReportRow(row) {
  return String(row[8] === undefined || row[8] === null ? '' : row[8]).trim() === REPORT_KIND
    && String(row[9] === undefined || row[9] === null ? '' : row[9]).trim() !== REPORT_OPEN;
}
function rowsToPosts(rows) {
  return rows.filter(function (row) { return !isHiddenReportRow(row); }).map(postFromRow_);
}
// 2026-12-24 5-가-2: 준비 중 리포트까지 포함한 전체 게시물(관리자 전용 경로 — 리포트 화면·관리자 시험 댓글·AI 프롬프트만).
// ready = 준비 중 리포트(I=리포트·J≠공개). 다른 경로는 계속 rowsToPosts(준비 숨김)만 쓴다.
function rowsToPostsAll(rows) {
  return rows.map(function (row) { const p = postFromRow_(row); p.ready = isHiddenReportRow(row); return p; });
}
function postFromRow_(row) {
    return {
      id: row[0],
      materialCode: row[1],
      materialName: row[2],
      title: row[3],
      summary: row[4],
      link: row[5],
      pubDate: row[6],
      createdAtRaw: row[7],
      kind: String(row[8] === undefined || row[8] === null ? '' : row[8]).trim() // '' = 뉴스, '리포트'
    };
}

// 품목마스터 (!A2:I) : itemId,customer,itemName,manager,team,materials,status,registeredAt(H),
// materialsUpdatedAt(I, 원자재수정일 — 2026-09-28 추가. 비어 있으면 undefined → feedEngine에서 null 처리)
function rowsToItems(rows) {
  return rows.map(function (row) {
    return {
      itemId: String(row[0]),
      customer: row[1],
      itemName: row[2],
      manager: row[3],
      team: row[4],
      materials: row[5],
      status: row[6],
      registeredAtRaw: row[7],
      materialsUpdatedAtRaw: row[8]
    };
  });
}

// 댓글 (!A2:I) : commentId,postId,itemId,authorEmail,authorName,authorRole,parentCommentId,content,createdAt(I)
function rowsToComments(rows) {
  return rows.map(function (row) {
    return {
      commentId: row[0],
      postId: row[1],
      itemId: row[2],
      authorEmail: row[3],
      authorName: row[4],
      authorRole: row[5],
      parentCommentId: row[6],
      content: row[7],
      createdAtRaw: row[8]
    };
  });
}

// 설정 (!A2:C) : key,value,description -> { key: value } 딕셔너리 (description은 이번 4개
// 함수가 쓰지 않으므로 담지 않음 — getSettingsTest는 이번 범위 밖이라 그대로 둠).
function parseSettings(rows) {
  const settings = {};
  rows.forEach(function (row) {
    if (!row[0]) return;
    settings[row[0]] = row[1];
  });
  return settings;
}

// 고객사마스터 (!A2:C) : code,name,manager
// (2026-08-26, getItems/getCustomers 이전 — 분석/계획 승인. Code.gs의 handleGetCustomers_가
// push하는 { code, name, manager } 객체와 필드 이름·순서를 그대로 맞췄다.)
function rowsToCustomers(rows) {
  return rows.map(function (row) {
    return {
      code: row[0],
      name: row[1],
      manager: row[2]
    };
  });
}

module.exports = {
  getSheetsClient,
  batchGetValues,
  rowsToUsers,
  rowsToPosts,
  rowsToPostsAll,
  isHiddenReportRow,
  REPORT_KIND,
  rowsToItems,
  rowsToComments,
  rowsToCustomers,
  parseSettings
};
