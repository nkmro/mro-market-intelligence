// GitHub 웹 업로드로 커밋하기 (git push 금지 — 403). 브라우저 탭에서 https://github.com/nkmro/mro-market-intelligence/upload/main 을 연 뒤
// javascript 실행 도구에 이 파일 내용을 붙여 실행한다. 사용법:
//  1) 작업 사본에서: REPO=<작업사본> BASE=<origin/main sha> python3 tools/mkops.py ops.b64 <바뀐 파일들…>
//  2) 아래 __OPS_B64__ 자리에 ops.b64 내용, __BASE_SHA__ 자리에 BASE sha를 넣는다(텍스트 파일만 — 이미지 등 바이너리는 안 됨)
//  3) 실행 → 'started' → 잠시 뒤 window.__r 확인: 'DONE 파일 OK | …' 이어야 함(MISMATCH/ABORT면 멈춤)
//  4) 커밋 메시지(input #commit-summary-input 등)·설명(textarea)을 native setter로 넣고, 'Commit changes' 버튼을 find로 찾아 클릭
//     설명 끝에: Co-Authored-By: Claude … / Claude-Session: …  (세션 안내에 나온 줄 그대로)
//  5) 새로 clone해서 sha256 비교 → 라이브(nkmro.github.io)는 tab에서 fetch(no-store)로 feed.html sha 비교
window.__r='run';(async()=>{
const B='__OPS_B64__';

const BASE='__BASE_SHA__';
const bin=Uint8Array.from(atob(B),c=>c.charCodeAt(0));
const txt=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const pl=JSON.parse(txt); const files=[]; const rep=[];
async function sha(s){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');}
for(const x of pl){let content;
 if(x.new){content=x.ops[0][2].join('\n');}
 else{const r=await fetch('https://raw.githubusercontent.com/nkmro/mro-market-intelligence/'+BASE+'/'+x.path);if(!r.ok)throw new Error('fetch '+x.path+' '+r.status);
  const bl=(await r.text()).split('\n');let out=[],p=0;for(const [i1,i2,ln] of x.ops){out=out.concat(bl.slice(p,i1),ln);p=i2;}out=out.concat(bl.slice(p));content=out.join('\n');}
 const s=await sha(content); rep.push(x.path.split('/').pop()+' '+(s===x.sha?'OK':'MISMATCH'));
 if(s!==x.sha) return 'ABORT '+rep.join(' | ');
 const parts=x.path.split('/'); const name=parts.pop(); files.push({file:new File([content],name,{type:'text/plain'}),dir:parts.join('/')});}
const fa=document.querySelector('file-attachment'); let C=null; const probe=new File(['x'],'probe.txt');
const lis=e=>{e.preventDefault(); C=e.detail.attachments[0].constructor;};
fa.addEventListener('file-attachment-accept',lis); try{await fa.attach([probe]);}catch(e){} fa.removeEventListener('file-attachment-accept',lis);
if(!C) return 'NO CTOR '+rep.join(' | ');
for(const f of files){ if(f.dir){fa.dispatchEvent(new CustomEvent('file-attachment-accepted',{bubbles:true,detail:{attachments:[new C(f.file,f.dir)]}}));} else{await fa.attach([f.file]);} await new Promise(r=>setTimeout(r,6000)); }
return 'DONE '+rep.join(' | ');
})().then(v=>window.__r=v,e=>window.__r='ERR '+e); 'started'