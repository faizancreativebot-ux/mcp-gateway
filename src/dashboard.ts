export const dashboard = () => ({
  html: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP Gateway</title><link rel="stylesheet" href="/dashboard.css"><main><header><div class="brand">MCP GATEWAY / CONTROL PLANE</div><h1>Execution control</h1><p>Review pending calls and inspect policy decisions.</p></header><section id="login"><label>Administrator token <input id="token" type="password" autocomplete="off"></label><button id="connect">Connect</button></section><p id="status" role="status">Not connected</p><section class="metrics"><article><small>Pending approvals</small><strong id="pending">0</strong></article><article><small>Recent decisions</small><strong id="events">0</strong></article><article><small>Policy principals</small><strong id="principals">0</strong></article></section><section><h2>Approval queue</h2><div id="queue"></div></section><section><h2>Policy inventory</h2><pre id="policy"></pre></section><section><h2>Decision history</h2><div id="audit"></div></section></main><script src="/dashboard.js"></script></html>',
  css: ':root{color-scheme:dark;font:15px system-ui;background:#101116;color:#e9ebf0}*{box-sizing:border-box}main{max-width:1040px;margin:48px auto;padding:0 24px}header{margin-bottom:32px}.brand{color:#ad91ff;font-size:12px;font-weight:700;letter-spacing:2px}h1{font-size:40px;letter-spacing:-1.6px;margin:12px 0}h2{font-size:20px}p,small{color:#a9aab8}section{margin:24px 0}article,.entry,pre{background:#191b23;border:1px solid #333641;border-radius:12px;padding:18px;margin:8px 0;overflow-wrap:anywhere}pre{white-space:pre-wrap}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}.metrics strong{display:block;font-size:32px;margin-top:8px}input,button{padding:10px 14px;border:1px solid #55576b;border-radius:8px;background:#242633;color:#fff;margin:5px}button{cursor:pointer}button:hover{border-color:#b79aff}button.approve{background:#315c47}button.deny{background:#633337}button:disabled{opacity:.5}#status{min-height:20px}.entry small{display:block;margin-bottom:8px}',
  js: `let token="", timer, busy=false;
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
async function api(path, method="GET", data){
  const r=await fetch(path,{method,headers:{Authorization:"Bearer "+token,...(data?{"Content-Type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{})});
  if(!r.ok)throw new Error("Request failed ("+r.status+")");return r.json();
}
async function refresh(){
  if(busy||!token)return;busy=true;
  try{
    const s=await api("/admin/state");$("status").textContent="Connected · local control plane";$("pending").textContent=s.pending.length;$("events").textContent=s.audit.length;$("principals").textContent=s.policy.length;
    $("policy").textContent=JSON.stringify(s.policy,null,2);
    const entries=s.pending.map(p=>{
      const card=el("article","","entry");card.append(el("small",p.principal+" · "+new Date(p.expiresAt).toLocaleTimeString()),el("h3",p.tool),el("pre",JSON.stringify(p.arguments,null,2)));
      for(const allow of [true,false]){const b=el("button",allow?"Approve once":"Deny",allow?"approve":"deny");b.onclick=async()=>{b.disabled=true;try{await api("/admin/decision","POST",{id:p.id,allow});}catch(e){$("status").textContent=e.message}await refresh()};card.append(b)}return card;
    });
    $("queue").replaceChildren(...(entries.length?entries:[el("p","No pending requests")]));
    $("audit").replaceChildren(...s.audit.slice().reverse().map(a=>el("div",a.timestamp+" · "+a.principal+" · "+a.tool+" · "+a.decision+" · "+a.reason,"entry")));
  }catch(e){$("status").textContent=e.message;$("queue").replaceChildren();$("audit").replaceChildren();$("policy").textContent="";}finally{busy=false}
}
$("connect").onclick=()=>{token=$("token").value;$("token").value="";clearInterval(timer);void refresh();timer=setInterval(refresh,1500)};
`
});
