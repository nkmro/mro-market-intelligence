// 2026-12-15 CPU 줄이기 B′: index.js runPushBatch_를 떼어 가짜 시트·가짜 Firestore·가짜 발송으로 실행(실제 호출 없음).
//  - 사람별 계산 → pushNotifyState 한꺼번에(getAll) → 4명씩 동시에 보내기
//  - getAll 결과 순서는 공식 문서에 보장이 없어 문서 ID로 맞추는지, 없거나 실패하면 사람별로 읽는지(preSnap 없음) 확인
const fs = require('fs'), path = require('path'), vm = require('vm');
const ps = require(path.join(__dirname, '..', 'lib', 'pushSender.js'));
let pass = 0, fail = 0;
const t = (n, ok, info) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  → ' + JSON.stringify(info))); };
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const a = IX.indexOf('const PUSH_PARALLEL = '), b = IX.indexOf('exports.pushBatchTest = async');
const SRC = IX.slice(a, b);

function run(users, opts) {
  opts = opts || {};
  const sent = [], st = { getAllCalls: 0, inFlight: 0, maxInFlight: 0 };
  const firestore = {
    collection: (c) => ({ doc: (id) => ({ id: id, coll: c }) }),
    getAll: opts.noGetAll ? undefined : async function () {
      st.getAllCalls++;
      if (opts.getAllThrow) throw new Error('down');
      const refs = Array.prototype.slice.call(arguments);
      const out = refs.filter((r) => !(opts.missing || []).includes(r.id)).map((r) => ({ id: r.id, exists: true, data: () => ({ lastSignature: 'S-' + r.id }) }));
      return opts.reverse ? out.reverse() : out;
    }
  };
  const ctx = vm.createContext({
    console: { error() {}, log() {} }, Promise, Math, Date, String,
    getSheetsClient: async () => ({}), batchGetValues: async () => [{ values: users }, {}, {}, {}, {}, {}],
    SPREADSHEET_ID: 'x', FEED_BATCH_RANGES: [1, 2, 3, 4, 5], THREAD_SEEN_RANGE: 6, ADMIN_EMAIL: 'admin@x.com',
    rowsToUsers: (v) => v, rowsToPosts: () => [], rowsToItems: () => [], rowsToComments: () => [], parseSettings: () => ({}),
    feedEngine: {
      buildTeamByEmail: () => ({}), buildThreadSeenIndex_: () => ({}),
      findViewer: (all, e) => all.find((u) => u.email === e),
      buildFeedEntries: (v) => { if (v.boom) throw new Error('calc'); return []; },
      countNotificationsForViewer: (v) => ({ newPosts: v.n || 0 })
    },
    GoogleAuth: function () { this.getClient = async () => ({}); },
    firestore: firestore,
    pushSender: {
      sendConsolidatedPushForUser: async (f, auth, p, email, counts, title, preSnap) => {
        st.inFlight++; st.maxInFlight = Math.max(st.maxInFlight, st.inFlight);
        await new Promise((r) => setTimeout(r, 20));
        st.inFlight--;
        if (email === opts.sendThrow) throw new Error('fcm');
        sent.push({ email, n: counts.newPosts, pre: preSnap ? preSnap.data().lastSignature : null });
      }
    }
  });
  vm.runInContext(SRC + '\nthis.__run = runPushBatch_;', ctx);
  return ctx.__run().then((r) => ({ r, sent, st }));
}
const U = (i, extra) => Object.assign({ email: 'u' + i + '@x.com', role: '담당', n: i }, extra || {});

(async () => {
  let x = await run([U(1), U(2), U(3, { role: '일반' }), U(4), U(5), U(6), U(7)], { reverse: true });
  const mine = x.sent.find((s) => s.email === 'u2@x.com');
  t('P1 일반 제외 6명 전원 보냄 · 상태는 getAll 1번 · 순서가 뒤집혀 와도 문서 ID로 맞춤', x.r.ok && x.r.processed === 6 && x.r.failed === 0 && x.r.eligibleCount === 6 && x.st.getAllCalls === 1 && mine.pre === 'S-u2@x.com' && mine.n === 2 && x.sent.every((s) => s.pre === 'S-' + s.email), x);
  t('P2 동시에 보내기는 최대 4명(PUSH_PARALLEL)', x.st.maxInFlight === 4, x.st);
  x = await run([U(1), U(2)], { missing: ['u2@x.com'] });
  t('P3 getAll에 없는 사람은 preSnap 없이 보냄(→ 예전처럼 그 사람만 따로 읽음)', x.sent.find((s) => s.email === 'u2@x.com').pre === null && x.sent.find((s) => s.email === 'u1@x.com').pre === 'S-u1@x.com', x.sent);
  x = await run([U(1), U(2)], { getAllThrow: true });
  t('P4 getAll 실패해도 멈추지 않고 전원 사람별로', x.r.processed === 2 && x.sent.every((s) => s.pre === null), x);
  x = await run([U(1), U(2), U(3, { boom: true }), U(4)], { sendThrow: 'u4@x.com' });
  t('P5 계산 실패 1명·보내기 실패 1명 → failed 2, 나머지는 그대로(사람별 try/catch 예전과 같음)', x.r.processed === 2 && x.r.failed === 2, x.r);
  x = await run([]);
  t('P6 대상 0명 → getAll 안 부름, ok', x.r.ok && x.r.processed === 0 && x.st.getAllCalls === 0, x);

  // pushSender: preSnap을 넘기면 다시 읽지 않음 / 안 넘기면 예전처럼 1번 읽음
  let reads = 0;
  const f = { collection: () => ({ doc: () => ({ async get() { reads++; return { exists: true, data: () => ({ lastSignature: '' }) }; }, async set() {} }) }) };
  await ps.sendConsolidatedPushForUser(f, {}, 'p', 'a@x.com', { newPosts: 0, needsReply: 0, awaitingReply: 0 }, undefined, { exists: true, data: () => ({ lastSignature: '' }) });
  const r1 = reads;
  await ps.sendConsolidatedPushForUser(f, {}, 'p', 'a@x.com', { newPosts: 0, needsReply: 0, awaitingReply: 0 });
  t('P7 pushSender: preSnap 있으면 읽기 0번 · 없으면 1번(예전과 같음)', r1 === 0 && reads === 1, [r1, reads]);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
