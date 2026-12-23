// 2026-12-23 withIdempotency 응답 저장 정리(storableResponse_) 시험 — 가짜 Firestore(undefined를 진짜처럼 거부)
// 실행: node tests/idempotency_store_tests.js
const path = require('path');
const W = require('../lib/writeIdempotency');
let pass = 0, fail = 0;
const t = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); };

// Firestore처럼: 저장 값 어디에든 undefined가 있으면 예외(“Cannot use "undefined" as a Firestore value”)
function hasUndef(v) { if (v === undefined) return true; if (v && typeof v === 'object') return Object.keys(v).some(k => hasUndef(v[k])); return false; }
function fakeFirestore() {
  const docs = {};
  const ref = id => ({
    id,
    get: async () => ({ exists: id in docs, data: () => docs[id] }),
    update: async (o) => { if (hasUndef(o)) throw new Error('Cannot use "undefined" as a Firestore value'); docs[id] = Object.assign({}, docs[id], o); },
    delete: async () => { delete docs[id]; }
  });
  return {
    docs,
    collection: () => ({ doc: ref }),
    runTransaction: async (fn) => fn({
      get: async (r) => r.get(),
      set: (r, o) => { if (hasUndef(o)) throw new Error('Cannot use "undefined" as a Firestore value'); docs[r.id] = o; }
    })
  };
}

(async () => {
  // 1) undefined 칸이 있어도 저장 성공(12/23 13:47 500 재현 모양)
  {
    const fs = fakeFirestore();
    const resp = { ok: true, commentId: 'c1', updatedPost: { id: 'N1', viewOnly: undefined, items: [{ itemId: '9', repItemId: undefined, groupSize: undefined, comments: [] }] } };
    let err = null, out;
    try { out = await W.withIdempotency(fs, 'k1', 'postComment', async () => resp); } catch (e) { err = e; }
    t('S1 응답에 undefined 칸이 있어도 예외 없이 저장(예전엔 500)', !err && fs.docs.k1.status === 'DONE', err && err.message);
    t('S2 저장된 사본에는 undefined 칸 자체가 없음', !!fs.docs.k1 && !hasUndef(fs.docs.k1.response) && !('viewOnly' in fs.docs.k1.response.updatedPost) && !('repItemId' in fs.docs.k1.response.updatedPost.items[0]));
    t('S3 이번 요청이 받는 응답은 원래 객체 그대로(같은 참조)', out === resp);
    t('S4 사용자가 받는 JSON은 저장본과 같음(res.json은 undefined 칸을 뺌)', JSON.stringify(resp) === JSON.stringify(fs.docs.k1.response));
    const again = await W.withIdempotency(fs, 'k1', 'postComment', async () => { throw new Error('다시 실행되면 안 됨'); });
    t('S5 같은 키로 재시도 → 다시 쓰지 않고 저장된 응답 반환(JSON이 첫 응답과 같음)', JSON.stringify(again) === JSON.stringify(resp));
  }
  // 2) 기존 정상 응답은 모양 그대로
  {
    const fs = fakeFirestore();
    const resp = { ok: true, updatedCells: 3, team: '동부', stage: 'lead', allDone: false, mailWaitMin: 60, todo: null, warnings: [], rows: [{ a: 1, b: '', c: 0, d: false }], nested: { x: [1, 2, { y: 'z' }] } };
    const out = await W.withIdempotency(fs, 'k2', 'weeklySales_confirm', async () => resp);
    t('N1 정상 응답: 저장본이 원래와 완전히 같음(null·빈 글자·0·false·배열·중첩 유지)', JSON.stringify(fs.docs.k2.response) === JSON.stringify(resp) && out === resp);
    const fs2 = fakeFirestore();
    await W.withIdempotency(fs2, 'k3', 'x', async () => ({ ok: false, error: 'NOT_ASSIGNED_MANAGER' }));
    t('N2 실패 응답({ok:false,error})도 그대로 저장', JSON.stringify(fs2.docs.k3.response) === '{"ok":false,"error":"NOT_ASSIGNED_MANAGER"}');
  }
  // 3) 경계
  {
    t('E1 storableResponse_: 배열 속 undefined → null(JSON 규칙), 칸 undefined → 칸 없음', JSON.stringify(W.storableResponse_({ a: undefined, b: [1, undefined] })) === '{"b":[1,null]}');
    t('E2 응답 자체가 undefined면 null로 저장', W.storableResponse_(undefined) === null);
    const fs = fakeFirestore();
    let threw = false;
    try { await W.withIdempotency(fs, 'k4', 'x', async () => { throw new Error('boom'); }); } catch (e) { threw = true; }
    t('E3 작업 자체가 실패하면 예전처럼 선점 문서를 지우고 예외(정책 그대로)', threw && !('k4' in fs.docs));
    const fs3 = fakeFirestore();
    const r = await W.withIdempotency(fs3, '', 'x', async () => ({ ok: true, u: undefined }));
    t('E4 idempotencyKey가 없으면 저장 없이 그대로 실행(정책 그대로)', r.ok === true && Object.keys(fs3.docs).length === 0);
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
