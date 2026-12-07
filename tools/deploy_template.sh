# Cloud Shell 배포 틀 (재홍님이 Cloud Shell에 통째로 붙여넣기 · .txt로 SendUserFile 전달 · Cloud Shell 탭을 앞으로만 띄우고 화면은 절대 보지 않음)
# 설정(서비스계정·메모리·비밀값·공개여부)이 배포 전후 같은지 비교해 OK/CHECK/FAIL 출력, 마지막 ALL_DONE
cat > ~/deployNNN.sh <<'EOS'
set -u
R=asia-northeast3; PJ=mro-market-intelligence
gcloud config set project $PJ >/dev/null 2>&1
A=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
[ -z "$A" ] && { echo "FAIL 로그인 필요(gcloud auth login)"; exit 1; }; echo "AUTH OK"
ROOT=$(find ~ -maxdepth 2 -type d -name mro-market-intelligence | head -1)
[ -z "$ROOT" ] && { echo "FAIL 저장소 폴더 없음"; exit 1; }
cd "$ROOT" && git pull -q origin main || { echo "FAIL git pull"; exit 1; }
echo "HEAD $(git rev-parse --short HEAD)"
cd cloud-run/mro-functions
c(){ [ "$(sha256sum "$1" | cut -c1-64)" = "$2" ] && echo "SHA OK $1" || { echo "FAIL SHA $1"; exit 1; }; }
c index.js __SHA_index__
# c lib/<파일>.js __SHA__   (바뀐 서버 파일마다 한 줄)
snap(){ gcloud functions describe $1 --gen2 --region=$R --format=json 2>/dev/null | python3 -c '
import json,sys,hashlib
d=json.load(sys.stdin); s=d.get("serviceConfig",{})
fix={k:s.get(k) for k in ("serviceAccountEmail","availableMemory","timeoutSeconds","maxInstanceCount","minInstanceCount","ingressSettings","availableCpu","maxInstanceRequestConcurrency")}
print(json.dumps(fix,sort_keys=True),"secret_md5="+hashlib.md5(json.dumps(s.get("secretEnvironmentVariables",[]),sort_keys=True).encode()).hexdigest(),"env_md5="+hashlib.md5(json.dumps(s.get("environmentVariables",{}),sort_keys=True).encode()).hexdigest())'
  gcloud run services get-iam-policy $(echo $1 | tr A-Z a-z) --region=$R --format=json 2>/dev/null | grep -q allUsers && echo "public=yes" || echo "public=no"; }
for F in __FUNCS__; do   # 예: getWeeklySalesTest saveWeeklySalesTest
  B=$(snap $F)
  echo "$B" | grep -q "public=yes" && P=--allow-unauthenticated || P=--no-allow-unauthenticated
  echo "DEPLOY $F ($P) ..."
  if gcloud functions deploy $F --gen2 --runtime=nodejs22 --region=$R --source=. --entry-point=$F --trigger-http $P --quiet > ~/deployNNN_$F.log 2>&1; then
    AF=$(snap $F)
    [ "$B" = "$AF" ] && echo "OK $F (설정 그대로)" || { echo "CHECK $F 설정이 바뀜"; echo "전: $B"; echo "후: $AF"; }
  else echo "FAIL $F (~/deployNNN_$F.log 끝부분)"; tail -5 ~/deployNNN_$F.log; fi
done
echo ALL_DONE
EOS
nohup bash ~/deployNNN.sh > ~/deployNNN.out 2>&1 & tail -f --pid=$! ~/deployNNN.out

