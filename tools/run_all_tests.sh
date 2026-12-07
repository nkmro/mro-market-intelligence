#!/bin/bash
# 전체 회귀 시험 (cloud-run/mro-functions 에서): node_modules는 임시 심볼릭 링크 또는 npm ci 뒤 실행
# 알려진 날짜 실패 2개(바뀐 것 없는 기준에서도 같게 실패): competency_create_tests.js(BC6), year_rollover_tests.js(Y18/Y24/S16b — 11월 가정)
cd "$(dirname "$0")/../cloud-run/mro-functions" || exit 1
pass=0; fail=""; n=0
for f in tests/*.js tests/*-parity/run_tests.js; do
  case $f in *ai_model_compare*) continue;; esac
  n=$((n+1)); if timeout 120 node "$f" >/tmp/t.out 2>&1; then pass=$((pass+1)); else fail="$fail $f"; fi
done
echo "files=$n pass=$pass fail:$fail"
git checkout -q tests/getusers-parity/results.json 2>/dev/null
