// 2026-12-22 시황 리포트 2-마 — 원자재마스터 I열 「시세」 (설계서 v1.11 §6-5)
// 원자재마다 「시황-출처」의 어느 이름(시세)을 쓸지 적는 칸. 리포트 규칙: I열에 이름이 있으면 그 시세, "없음"이면 F열 기초 원료 시세.
// 값 3가지: 「시황-출처」 이름 1~2개(쉼표) / "없음" / "AI 실패".
// 채우는 순서(15분 점검 — index.js runPriceSweep_):
//   ① 원자재 이름과 같은 이름이 「시황-출처」에 있으면(사용 Y/N 상관없이) AI 없이 그 이름 그대로.
//   ② 없으면 AI에게 "같은 물질의 시세 이름"을 「시황-출처」 사용=Y 이름 중에서 최대 2개 묻는다. 맞는 게 없으면 "없음".
// 대상: 코드 있음 · D=활성 · I가 빈칸이거나 "AI 실패". 값이 들어간 칸(AI가 넣었든 사람이 고쳤든)은 다시 쓰지 않는다.
// 기초 원료(lib/baseMaterial.js, F·G·H)와는 따로 묻고 따로 쓴다 — F·G·H는 건드리지 않는다.

const PRICE_HEAD = '시세';                       // 원자재마스터 I1
const PRICE_NONE = '없음';
const PRICE_FAILED = 'AI 실패';
const PRICE_FAIL_SUFFIX = '_price';              // 실패 횟수 문서: baseMaterialSweepFails/{서울날짜}_{원자재코드}_price

function text_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function key_(s) { return text_(s).replace(/\s+/g, ''); }

// 「시황-출처」 A2:M 값 → { all: {키: 이름}(사용 Y/N 모두 — ① 같은 이름 찾기·이름 검사용), candidates: [사용=Y 이름](② AI 후보) }
function priceNames(srcRows) {
  const all = {}, candidates = [], seen = {};
  (srcRows || []).forEach(function (r) {
    r = r || [];
    const name = text_(r[0]);
    if (!name) return;
    const k = key_(name);
    if (!all[k]) all[k] = name;
    if (text_(r[12]).toUpperCase() === 'Y' && !seen[k]) { seen[k] = true; candidates.push(name); }
  });
  return { all: all, candidates: candidates };
}

function isPriceTargetValue(v) { v = text_(v); return v === '' || v === PRICE_FAILED; }

// 원자재마스터 A2:I 값(index 0 == 2행) → 대상 [{ code, name, rowNumber, prevValue, direct }]
//   direct = 같은 이름이 「시황-출처」에 있을 때 그 이름(AI 안 씀), 없으면 ''
function pickPriceTargets(rawRows, names) {
  const list = [];
  (rawRows || []).forEach(function (r, i) {
    r = r || [];
    const code = text_(r[0]), name = text_(r[1]);
    if (!code || !name || text_(r[3]) !== '활성' || !isPriceTargetValue(r[8])) return;
    list.push({ code: code, name: name, rowNumber: i + 2, prevValue: text_(r[8]), direct: (names && names.all[key_(name)]) || '' });
  });
  return list;
}

function pricePrompt(name, candidates) {
  return '당신은 산업용 소모품(MRO) 원가를 분석하는 사람입니다.\n'
    + '아래 [원자재]와 같은 물질의 시세를 [후보 목록] 안에서만 고르세요.\n\n'
    + '규칙\n'
    + '1. 후보 목록에 있는 이름을 글자 그대로만 씁니다. 목록에 없는 이름은 쓰지 않습니다.\n'
    + '2. 같은 물질이면 규격·등급·용도만 다른 것도 됩니다(예: 폴리에틸렌 → LDPE, HDPE). 원료·중간재처럼 다른 물질은 고르지 않습니다.\n'
    + '3. [원자재]를 가장 잘 대표하는 순서로 최대 2개(1순위, 2순위)만 고릅니다. 맞는 후보가 없으면 빈 목록 []으로 둡니다.\n'
    + '4. 설명 없이 JSON 한 줄만 답합니다. 예: {"prices":["LDPE","HDPE"]}\n\n'
    + '[원자재]\n' + text_(name) + '\n\n'
    + '[후보 목록]\n' + (candidates || []).join(', ');
}

// AI 답 검사. 반환 { ok:true, prices:[최대 2개] } | { ok:false, why }
//  - 후보에 없는 이름은 버림(공백 무시하고 비교, 쓸 때는 후보 이름 그대로) · 같은 이름 1번만 · 앞에서 2개 · 남은 게 없으면 []
function parsePriceAnswer(text, candidates) {
  if (!text) return { ok: false, why: 'EMPTY' };
  let p;
  try {
    const m = /\{[\s\S]*\}/.exec(String(text).replace(/```json|```/g, ''));
    p = m ? JSON.parse(m[0]) : null;
  } catch (e) { p = null; }
  if (!p || typeof p !== 'object') return { ok: false, why: 'NOT_JSON' };
  let raw = p.prices;
  if (typeof raw === 'string') raw = raw.split(',');
  if (!Array.isArray(raw)) return { ok: false, why: 'BAD_PRICES' };
  const byKey = {};
  (candidates || []).forEach(function (c) { byKey[key_(c)] = c; });
  const out = [], seen = {};
  raw.forEach(function (b) {
    const k = key_(b);
    if (!k || seen[k] || !byKey[k]) return;
    seen[k] = true;
    out.push(byKey[k]);
  });
  return { ok: true, prices: out.slice(0, 2) };
}

// I열에 쓸 값
function priceWriteValue(parsed) {
  if (!parsed || !parsed.ok) return PRICE_FAILED;
  return parsed.prices.length ? parsed.prices.join(', ') : PRICE_NONE;
}

// I열 값 중 「시황-출처」에 없는 이름(사람이 고치다 생긴 오타 등). 빈칸·없음·AI 실패는 검사 안 함.
function unknownPriceNames(value, names) {
  const v = text_(value);
  if (!v || v === PRICE_NONE || v === PRICE_FAILED) return [];
  return v.split(',').map(text_).filter(function (x) { return x && !(names && names.all[key_(x)]); });
}

function priceFailKey(row) { return text_(row.code) + PRICE_FAIL_SUFFIX; }

module.exports = {
  PRICE_HEAD, PRICE_NONE, PRICE_FAILED, PRICE_FAIL_SUFFIX,
  priceNames, isPriceTargetValue, pickPriceTargets, pricePrompt, parsePriceAnswer, priceWriteValue, unknownPriceNames, priceFailKey
};
