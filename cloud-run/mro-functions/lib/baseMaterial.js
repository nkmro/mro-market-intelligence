// [DELIVERY] cloud-run/mro-functions/lib/baseMaterial.js 신규 — GitHub 커밋본이 곧 gcloud 배포 소스(단일본).
// 2026-12-21 시황 리포트 2-다: 원자재마스터 F(기초원료 1·2순위)·G(계열)·H(기초원료상태) 채우기의 순수 함수.
// 시트·Firestore·AI를 직접 만지지 않는다(index.js materialSweepTest가 부름).
// Apps Script 편집기 도구(Code.gs mpFillBaseMaterials)에 같은 규칙의 복사본이 있다 — 프롬프트·답 검사·대상 고르기는
// tests/base_material_tests.js가 두 쪽 결과가 글자까지 같은지 확인한다(한쪽만 고치면 시험 실패).
'use strict';

const BASE_HEAD = ['기초원료', '계열', '기초원료상태'];                 // 원자재마스터 F1·G1·H1
const BASE_FAMILIES = ['수지', '용제·화학', '금속', '기초 화학품', '목재·천연물'];
const BASE_STATUS = { SUGGESTED: 'AI제안', NONE: '해당 없음', FAILED: 'AI 실패' }; // H열 값 3가지(12/21 확정 — "확정" 없음)
const BASE_FAIL_COLLECTION = 'baseMaterialSweepFails';                  // 문서 ID = {서울날짜}_{원자재코드}
const BASE_MIN_START_MS = 60000;   // 품목 쪽이 끝난 뒤 회차 마감까지 60초 넘게 남았을 때만 원자재마스터 쪽을 시작
const BASE_WRITE_RESERVE_MS = 15000; // AI 대기 상한을 정할 때 쓰기용으로 남겨 두는 시간

function text_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function key_(s) { return text_(s).replace(/\s+/g, ''); }

// 「시황-출처」 A2:M 값 → 후보 이름 목록(사용=Y, 앞뒤 공백 제거, 같은 이름은 1번만, 시트 순서 그대로)
function baseCandidates(srcRows) {
  const out = [], seen = {};
  (srcRows || []).forEach(function (r) {
    r = r || [];
    const name = text_(r[0]);
    if (!name || text_(r[12]).toUpperCase() !== 'Y') return;
    if (seen[key_(name)]) return;
    seen[key_(name)] = true;
    out.push(name);
  });
  return out;
}

// 원자재마스터 A2:H 값(index 0 == 2행) → 대상: 코드 있음 · D=활성 · H가 빈칸이거나 "AI 실패"
// (AI제안·해당 없음, 그리고 재홍님이 손으로 넣은 다른 값은 건드리지 않는다)
function pickBaseTargets(rawRows) {
  const list = [];
  (rawRows || []).forEach(function (r, i) {
    r = r || [];
    const code = text_(r[0]), name = text_(r[1]);
    if (!code || !name || text_(r[3]) !== '활성') return;
    const h = text_(r[7]);
    if (h !== '' && h !== BASE_STATUS.FAILED) return;
    list.push({ code: code, name: name, rowNumber: i + 2, prevStatus: h });
  });
  return list;
}

function isBaseTargetStatus(h) { h = text_(h); return h === '' || h === BASE_STATUS.FAILED; }

function basePrompt(name, candidates) {
  return '당신은 산업용 소모품(MRO) 원가를 분석하는 사람입니다.\n'
    + '아래 [원자재]를 만드는 데 원가 비중이 큰 기초 원료를 [후보 목록] 안에서만 고르세요.\n\n'
    + '규칙\n'
    + '1. 후보 목록에 있는 이름을 글자 그대로만 씁니다. 목록에 없는 이름은 쓰지 않습니다.\n'
    + '2. 원가 비중이 큰 순서로 최대 2개(1순위, 2순위)만 고릅니다. 맞는 후보가 없으면 빈 목록 []으로 둡니다.\n'
    + '3. [원자재] 자기 자신(규격만 다른 같은 물질 포함)은 기초 원료가 아닙니다.\n'
    + '4. 계열은 다음 5개 중 하나만 씁니다: ' + BASE_FAMILIES.join(', ') + '\n'
    + '5. 설명 없이 JSON 한 줄만 답합니다. 예: {"bases":["나프타","프로필렌"],"family":"수지"}\n\n'
    + '[원자재]\n' + text_(name) + '\n\n'
    + '[후보 목록]\n' + (candidates || []).join(', ');
}

// AI 답 검사. 반환 { ok:true, status:'AI제안'|'해당 없음', bases:[최대 2개], family } | { ok:false, why }
//  - 후보에 없는 이름은 버림(공백 무시하고 비교, 쓸 때는 후보 이름 그대로) · 자기 자신 버림 · 같은 이름 1번만 · 앞에서 2개
//  - 남은 이름이 없으면 "해당 없음"(계열은 씀) · 계열이 5개 밖이거나 JSON이 아니면 실패
function parseBaseAnswer(text, name, candidates) {
  if (!text) return { ok: false, why: 'EMPTY' };
  let p;
  try {
    const m = /\{[\s\S]*\}/.exec(String(text).replace(/```json|```/g, ''));
    p = m ? JSON.parse(m[0]) : null;
  } catch (e) { p = null; }
  if (!p || typeof p !== 'object') return { ok: false, why: 'NOT_JSON' };
  const family = text_(p.family);
  if (BASE_FAMILIES.indexOf(family) < 0) return { ok: false, why: 'BAD_FAMILY' };
  let raw = p.bases;
  if (typeof raw === 'string') raw = raw.split(',');
  if (!Array.isArray(raw)) return { ok: false, why: 'BAD_BASES' };
  const byKey = {};
  (candidates || []).forEach(function (c) { byKey[key_(c)] = c; });
  const self = key_(name), bases = [], seen = {};
  raw.forEach(function (b) {
    const k = key_(b);
    if (!k || k === self || seen[k] || !byKey[k]) return;
    seen[k] = true;
    bases.push(byKey[k]);
  });
  const two = bases.slice(0, 2);
  return { ok: true, status: two.length ? BASE_STATUS.SUGGESTED : BASE_STATUS.NONE, bases: two, family: family };
}

// 원자재마스터 F·G·H에 쓸 값 [F, G, H]
function baseWriteValues(parsed) {
  if (!parsed || !parsed.ok) return ['', '', BASE_STATUS.FAILED];
  return [parsed.bases.join(', '), parsed.family, parsed.status];
}

// 2026-12-29 시황 리포트 6단계: 품목 관리 화면용. 원자재마스터 A2:I + 「시황-출처」 A2:M → { 원자재명: { bases:[{name, source}], none } }
//  - bases = F열 앞에서 2개(순위 순서), source = 「시황-출처」 사용=Y 줄의 1순위 출처(C열) · none = F가 비고 H가 "해당 없음"
//  - F가 비고 none도 아니면(빈칸·AI 실패) 화면은 "기초 원료 미지정". 같은 원자재명이 두 줄이면 첫 줄(feedEngine.rawMaterialLinkMap과 같은 규칙)
function itemRawInfo(rawRows, srcRows) {
  const src = {}, out = {};
  (srcRows || []).forEach(function (r) { r = r || []; const n = text_(r[0]); if (n && text_(r[12]).toUpperCase() === 'Y' && !src[n]) src[n] = text_(r[2]); });
  (rawRows || []).forEach(function (r) {
    r = r || [];
    const name = text_(r[1]);
    if (!name || out[name]) return;
    const bases = text_(r[5]).split(',').map(text_).filter(Boolean).slice(0, 2);
    out[name] = { bases: bases.map(function (b) { return { name: b, source: src[b] || '' }; }), none: !bases.length && text_(r[7]) === BASE_STATUS.NONE };
  });
  return out;
}

function baseFailDocId(dateStr, code) { return dateStr + '_' + text_(code); }
function baseFailKey(row) { return text_(row.code); }

module.exports = {
  BASE_HEAD, BASE_FAMILIES, BASE_STATUS, BASE_FAIL_COLLECTION, BASE_MIN_START_MS, BASE_WRITE_RESERVE_MS,
  baseCandidates, pickBaseTargets, isBaseTargetStatus, basePrompt, parseBaseAnswer, baseWriteValues, baseFailDocId, baseFailKey, itemRawInfo
};
