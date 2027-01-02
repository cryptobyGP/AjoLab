/* AjoLabs front end: sign-in (Privy), landing demo, portfolio, circle pages. */
const appEl=$("#app");
const DAY=86400000;
const esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const CYC={7:"weekly",14:"every 2 weeks",30:"monthly"};
const FEE=0.01;
const PG='<img class="pg" src="/paga-logo.jpg" alt="">';

/* ---------- toast + sheet ---------- */
function toast(msg){const t=$("#toast"); t.textContent=msg; t.classList.add("on"); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove("on"),3600);}
function sheet(html,onMount){ $("#sheetIn").innerHTML=html; $("#sheet").classList.add("on"); if(onMount) onMount($("#sheetIn")); }
function closeSheet(){ $("#sheet").classList.remove("on"); }
$("#sheet").addEventListener("click",e=>{ if(e.target.id==="sheet"||e.target.closest("[data-close]")) closeSheet(); });

/* ---------- auth (Privy, with a demo fallback) ---------- */
let CONFIG={}, ME=null, TOKEN_FN=null, EMAIL="";
const b64u=s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const Auth={emb:"",ready:false,authenticated:false,login:null,logout:null,token:null,email:""};

async function startPrivy(appId){
  const [React,DOM,P]=await Promise.all([
    import("https://esm.sh/react@18.3.1"),
    import("https://esm.sh/react-dom@18.3.1/client?deps=react@18.3.1"),
    import("https://esm.sh/@privy-io/react-auth@2?deps=react@18.3.1,react-dom@18.3.1")
  ]);
  const h=(React.default||React).createElement, {PrivyProvider,usePrivy}=P;
  let SW=null; try{ SW=await import("https://esm.sh/@privy-io/react-auth@2/solana?deps=react@18.3.1,react-dom@18.3.1"); }catch(e){}
  const asked={};
  function Bridge(){
    const p=usePrivy();
    Auth.ready=p.ready; Auth.authenticated=p.authenticated;
    Auth.login=o=>p.login(o); Auth.logout=()=>p.logout();
    Auth.token=()=>p.getAccessToken();
    Auth.email=(p.user&&((p.user.email&&p.user.email.address)||(p.user.google&&p.user.google.email)))||"";
    window.dispatchEvent(new Event("ajoauth"));
    // Solana wallet for every user, new and old. Wrapped so sign-in never breaks.
    let sw=null; try{ sw=SW&&SW.useSolanaWallets?SW.useSolanaWallets():null; }catch(e){}
    const React_=React.default||React;
    React_.useEffect(()=>{ (async()=>{ try{
      if(!p.ready||!p.authenticated||!p.user||!sw||!sw.ready) return;
      let w=(sw.wallets||[]).find(x=>x.walletClientType==="privy")||(sw.wallets||[])[0];
      if(!w&&!asked[p.user.id]&&sw.createWallet){ asked[p.user.id]=1; w=await sw.createWallet(); }
      if(w) Auth.embW=w; Auth.exportFn=sw.exportWallet||null;
      if(w&&w.address&&w.address!==Auth.emb){ Auth.emb=w.address; window.dispatchEvent(new Event("ajoemb")); }
    }catch(e){ console.warn("wallet",e&&e.message); } })(); });
    return null;
  }
  const root=(DOM.default||DOM).createRoot?(DOM.default||DOM):DOM;
  const el=document.createElement("div"); document.body.appendChild(el);
  root.createRoot(el).render(h(PrivyProvider,{appId,config:{loginMethods:["google","email"],embeddedWallets:{solana:{createOnLogin:"users-without-wallets"}},appearance:{theme:"dark",accentColor:"#3FD68B"}}},h(Bridge)));
}

function demoToken(){ const e=localStorage.getItem("ajo_demo_email"); return e?"demo."+b64u(e):null; }
async function getToken(){
  if(CONFIG.privyAppId){ if(Auth.authenticated&&Auth.token) return Auth.token(); return null; }
  return demoToken();
}
async function api(path,opts){
  opts=opts||{}; const t=await getToken(); const headers={"Content-Type":"application/json"};
  if(t) headers.Authorization="Bearer "+t;
  const em=CONFIG.privyAppId?Auth.email:(localStorage.getItem("ajo_demo_email")||""); if(em) headers["x-user-email"]=em;
  const r=await fetch(path,{method:opts.body!==undefined?"POST":(opts.method||"GET"),headers,body:opts.body!==undefined?JSON.stringify(opts.body):undefined});
  const d=await r.json().catch(()=>({}));
  if(r.status===401){ showWelcome(); throw new Error(d.error||"Please sign in"); }
  if(!r.ok) throw new Error(d.error||"Something went wrong");
  return d;
}

const welcome=$("#welcome"),splash=$("#splash");
const SESSION=()=>{try{return localStorage.getItem("ajo_session")==="1";}catch(e){return false;}};
const setSession=v=>{try{v?localStorage.setItem("ajo_session","1"):localStorage.removeItem("ajo_session");}catch(e){}};
function showSplash(){ splash.classList.add("on"); document.body.classList.add("locked"); clearTimeout(showSplash.t); showSplash.t=setTimeout(()=>{ if(!ME){ hideSplash(); showWelcome(); } },15000); }
function hideSplash(){ splash.classList.remove("on"); clearTimeout(showSplash.t); }
let pending=null;
function showWelcome(){ hideSplash(); welcome.classList.add("on"); document.body.classList.add("locked"); }
function hideWelcome(){ welcome.classList.remove("on"); document.body.classList.remove("locked"); }
function werr(m){ $("#wErr").textContent=m||""; }
const EMAILRX=/^[^@\s]+@[^@\s]+\.[^@\s]+$/;

$("#wGoogle").onclick=()=>{
  werr("");
  if(CONFIG.privyAppId||PRIVY_STARTED){ if(!Auth.ready||!Auth.login){ pending={t:"google"}; $("#wGoogle").classList.add("busy"); return werr("Opening Google sign-in..."); } Auth.login({loginMethods:["google"]}); }
  else werr("Google sign-in needs Privy to be set up. For now use your email.");
};
$("#wContinue").onclick=async()=>{
  werr(""); const e=$("#wEmail").value.trim().toLowerCase();
  if(!EMAILRX.test(e)) return werr("Enter a valid email address.");
  if(CONFIG.privyAppId||PRIVY_STARTED){
    if(!Auth.ready||!Auth.login){ pending={t:"email",e}; $("#wContinue").classList.add("busy"); return werr("Sending your sign-in code..."); }
    Auth.login({loginMethods:["email"],prefill:{type:"email",value:e}});
  } else { localStorage.setItem("ajo_demo_email",e); await enter(); }
};
$("#wEmail").addEventListener("keydown",e=>{ if(e.key==="Enter") $("#wContinue").click(); });
window.addEventListener("ajoemb",async()=>{ try{ if(!ME||!Auth.emb||(ME.emb&&ME.emb.address===Auth.emb)) return; ME=await api("/api/me",{body:{embAddr:Auth.emb}}); if(typeof renderEmb==="function") renderEmb(); }catch(e){} });
window.addEventListener("ajoauth",()=>{
  if(!Auth.ready) return;
  if(Auth.authenticated){ if(!ME&&!entering){ pending=null; enter(); } return; }
  // Privy finished loading and there is no saved session
  if(!ME){ hideSplash(); if(!welcome.classList.contains("on")) showWelcome(); setSession(false); }
  if(pending&&Auth.login){ const p=pending; pending=null; werr(""); $("#wGoogle").classList.remove("busy"); $("#wContinue").classList.remove("busy"); if(p.t==="google") Auth.login({loginMethods:["google"]}); else Auth.login({loginMethods:["email"],prefill:{type:"email",value:p.e}}); }
});

let entering=false;
async function enter(){
  entering=true;
  try{
    ME=await api("/api/me"); hideWelcome(); hideSplash(); setSession(true); seenInit();
    const j=new URLSearchParams(location.search).get("join"), ap=new URLSearchParams(location.search).get("approve");
    if(!ME.name) await setupSheet();
    if(ap){ history.replaceState(null,"",location.pathname); await refresh(); approveSheet(ap); }
    if(j){ history.replaceState(null,"",location.pathname); openApp("join"); $("#jCode").value=j; lookup(); }
    await refresh();
    // Phone browsers drop a page that is in the background. Put the person back on the screen they were on.
    try{ const v=JSON.parse(sessionStorage.getItem('ajo_view')||'null'); if(v&&!j&&!ap&&Date.now()-v.at<6*3600e3&&v.page){ sessionStorage.removeItem('ajo_view'); openApp(v.page==='circle'?'portfolio':v.page); if(v.page==='circle'&&v.circle) await openCircle(v.circle); } }catch(e){}
  }catch(e){ if(!/sign in/i.test(e.message)) werr(e.message); }
  entering=false;
}
function signOut(){
  localStorage.removeItem("ajo_demo_email"); setSession(false); ME=null; circles=[]; cur=null; closeApp();
  if(CONFIG.privyAppId&&Auth.logout) Auth.logout();
  showWelcome();
}
$("#signOut").onclick=signOut;

function setupSheet(){
  return new Promise(res=>{
    sheet('<h2>Your details</h2><p class="alede">Your name shows to the people in your circles. Your phone number is used for Paga payments.</p>'+
      '<label for="sName" style="margin-top:6px">Full name</label><input id="sName" maxlength="40" autocomplete="name">'+
      '<label for="sPhone">Phone number</label><input id="sPhone" inputmode="tel" placeholder="08012345678" autocomplete="tel">'+
      '<div class="err" id="sErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div>'+
      '<button class="pill block abtn" id="sSave">Save and continue</button>',
    root=>{
      $("#sSave").onclick=async()=>{
        const name=$("#sName").value.trim(), phone=$("#sPhone").value.trim();
        if(name.length<2) return $("#sErr").textContent="Enter your name.";
        if(!/^\+?\d{10,14}$/.test(phone.replace(/\s/g,""))) return $("#sErr").textContent="Enter a valid phone number.";
        try{ ME=await api("/api/me",{body:{name,phone}}); closeSheet(); res(); showHello(name); }catch(e){ $("#sErr").textContent=e.message; }
      };
    });
  });
}


/* ---------- welcome animation for brand-new users (once, right after they save their details) ---------- */
function showHello(name){
  if($("#hello")) return;
  const first=esc((name||"").trim().split(/\s+/)[0]||"friend");
  const dots=[[0,-62,7],[53.7,-31,5],[53.7,31,5],[0,62,5],[-53.7,31,5],[-53.7,-31,5]].map(d=>'<circle cx="'+(120+d[0])+'" cy="'+(112+d[1])+'" r="'+d[2]+'" fill="#0b1a12" opacity=".8"/>').join("");
  const coins=Array.from({length:16},(_,i)=>'<i style="left:'+(4+i*6)%100+'%;animation-delay:'+(0.9+(i*0.37)%2.2).toFixed(2)+'s;animation-duration:'+(3.2+(i*0.53)%2).toFixed(2)+'s"></i>').join("");
  const el=document.createElement("div"); el.id="hello"; el.setAttribute("role","dialog"); el.setAttribute("aria-label","Welcome to AjoLabs");
  el.innerHTML='<div class="hcoins" aria-hidden="true">'+coins+'</div><div class="hbox">'+
   '<svg class="hmascot" viewBox="0 0 300 320" aria-hidden="true"><g class="wfig"><path d="M52 320 L52 266 Q52 224 100 208 L200 208 Q248 224 248 266 L248 320 Z" fill="#3fd68b" stroke="#0b1a12" stroke-width="4" stroke-linejoin="round"/><path d="M122 208 L178 208 L164 320 L136 320 Z" fill="#0b1a12"/><path d="M122 208 L136 320 L108 320 Z" fill="#1fa66a"/><path d="M178 208 L164 320 L192 320 Z" fill="#1fa66a"/><path d="M130 176 L170 176 L172 216 Q150 232 128 216 Z" fill="#7a4c31" stroke="#0b1a12" stroke-width="4" stroke-linejoin="round"/><ellipse cx="105" cy="140" rx="8" ry="12" fill="#8a5a3c" stroke="#0b1a12" stroke-width="4"/><ellipse cx="195" cy="140" rx="8" ry="12" fill="#8a5a3c" stroke="#0b1a12" stroke-width="4"/><circle cx="105" cy="160" r="6" fill="#f6c453" stroke="#0b1a12" stroke-width="3"/><circle cx="195" cy="160" r="6" fill="#f6c453" stroke="#0b1a12" stroke-width="3"/><ellipse cx="150" cy="135" rx="45" ry="51" fill="#8a5a3c" stroke="#0b1a12" stroke-width="4"/><path d="M98 118 Q92 58 150 56 Q214 52 204 118 Q150 92 98 118 Z" fill="#c9f7de" stroke="#0b1a12" stroke-width="4" stroke-linejoin="round"/><path d="M150 58 Q186 12 232 40 Q220 78 192 84 Q178 62 150 58 Z" fill="#3fd68b" stroke="#0b1a12" stroke-width="4" stroke-linejoin="round"/><path d="M118 84 Q150 70 186 86 M110 100 Q150 86 198 102" fill="none" stroke="#1fa66a" stroke-width="3.5" stroke-linecap="round"/><path d="M170 60 Q196 46 214 52" fill="none" stroke="#0b1a12" stroke-width="3" stroke-linecap="round" opacity=".5"/><g class="wblink"><ellipse cx="134" cy="138" rx="4.5" ry="6" fill="#0b1a12"/><ellipse cx="166" cy="138" rx="4.5" ry="6" fill="#0b1a12"/></g><path d="M126 126 Q134 120 144 124 M156 124 Q166 120 174 126" fill="none" stroke="#0b1a12" stroke-width="3.5" stroke-linecap="round"/><path d="M150 142 Q145 154 152 156" fill="none" stroke="#5a341f" stroke-width="3" stroke-linecap="round"/><path d="M132 162 Q150 180 170 162" fill="none" stroke="#0b1a12" stroke-width="4.5" stroke-linecap="round"/><ellipse cx="122" cy="154" rx="9" ry="5.5" fill="#d9825a" opacity=".6"/><ellipse cx="178" cy="154" rx="9" ry="5.5" fill="#d9825a" opacity=".6"/><path d="M92 244 Q80 280 84 320" fill="none" stroke="#0b1a12" stroke-width="40" stroke-linecap="round"/><path d="M92 244 Q80 280 84 320" fill="none" stroke="#3fd68b" stroke-width="32" stroke-linecap="round"/><g class="wwave"><path d="M208 244 L238 178" fill="none" stroke="#0b1a12" stroke-width="42" stroke-linecap="round"/><path d="M208 244 L238 178" fill="none" stroke="#3fd68b" stroke-width="34" stroke-linecap="round"/><path d="M226 190 L256 204" stroke="#1fa66a" stroke-width="5" stroke-linecap="round"/><g stroke-linecap="round" fill="none"><path d="M236 150 L230 112" stroke="#0b1a12" stroke-width="17"/><path d="M250 146 L252 104" stroke="#0b1a12" stroke-width="17"/><path d="M264 150 L272 112" stroke="#0b1a12" stroke-width="17"/><path d="M274 162 L288 134" stroke="#0b1a12" stroke-width="15"/><path d="M226 168 L206 152" stroke="#0b1a12" stroke-width="17"/></g><circle cx="250" cy="166" r="26" fill="#0b1a12"/><g stroke-linecap="round" fill="none" stroke="#8a5a3c"><path d="M236 150 L230 112" stroke-width="11"/><path d="M250 146 L252 104" stroke-width="11"/><path d="M264 150 L272 112" stroke-width="11"/><path d="M274 162 L288 134" stroke-width="9"/><path d="M226 168 L206 152" stroke-width="11"/></g><circle cx="250" cy="166" r="22" fill="#8a5a3c"/></g></g><path class="wsp1" d="M44 150 L49 164 L63 169 L49 174 L44 188 L39 174 L25 169 L39 164 Z" fill="#3fd68b"/><path class="wsp2" d="M262 34 L265 43 L274 46 L265 49 L262 58 L259 49 L250 46 L259 43 Z" fill="#3fd68b"/></svg>'+
   '<h2 class="hh"><small>Dear <span>'+first+'</span>,</small>Welcome Onboard</h2></div>';
  document.body.appendChild(el);
  let done=false; const close=()=>{ if(done) return; done=true; el.classList.add("out"); setTimeout(()=>el.remove(),350); document.removeEventListener("keydown",key); };
  const key=e=>{ if(e.key==="Escape"||e.key==="Enter") close(); };
  document.addEventListener("keydown",key);
  el.onclick=close;
  setTimeout(close,2650);   // gone after 3 seconds in total (the fade-out takes the last 0.35s)
}


/* ---------- support chat: a bot holds the user until the owner takes over ---------- */
let CHAT_SIG="", CHAT_TIMER=0;
const chatOpen=()=>!!$("#chatLog")&&$("#sheet").classList.contains("on");
function chatBubble(m){
  const who=m.from==="user"?"me":m.from==="owner"?"team":"bot";
  return '<div class="cb '+who+'">'+(who==="me"?"":'<small>'+(who==="team"?"AjoLabs team":"Assistant")+'</small>')+'<span>'+esc(m.text)+'</span><time>'+new Date(m.at).toLocaleTimeString("en-NG",{hour:"numeric",minute:"2-digit"})+'</time></div>';
}
function chatDraw(t,force){
  const log=$("#chatLog"); if(!log) return;
  const sig=t.messages.length+":"+(t.messages.at(-1)||{}).id+":"+t.status; if(!force&&sig===CHAT_SIG) return; CHAT_SIG=sig;
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<80||force;
  log.innerHTML=t.messages.map(chatBubble).join("");
  const sub=$("#chatSub"); if(sub) sub.textContent=t.status==="human"?"You are talking to the AjoLabs team":t.status==="closed"?"Marked solved":"Our assistant is helping. The team replies when online.";
  const q=$("#chatQuick"); if(q) q.hidden=t.status==="human";
  if(atEnd) log.scrollTop=log.scrollHeight;
}
async function chatPoll(){
  if(!chatOpen()){ clearInterval(CHAT_TIMER); CHAT_TIMER=0; return; }
  try{ chatDraw(await api("/api/chat?open=1")); }catch(e){}
}
async function chatSend(text){
  text=(text||"").trim(); if(!text) return;
  const box=$("#chatText"), btn=$("#chatSend"), err=$("#chatErr"); err.textContent=""; btn.disabled=true;
  try{ chatDraw(await api("/api/chat",{body:{text}}),true); box.value=""; box.style.height=""; }catch(e){ err.textContent=e.message; }
  btn.disabled=false; box.focus();
}
async function openChat(){
  if(!ME){ showWelcome(); return; }
  $("#helpPop").hidden=true; CHAT_SIG="";
  sheet('<div class="chathead"><div><h2>Chat with AjoLabs</h2><p id="chatSub" class="alede" style="margin:2px 0 0">Loading...</p></div><button class="xbtn" id="chatX" aria-label="Close chat"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>'+
    '<div class="chatlog" id="chatLog" aria-live="polite"></div>'+
    '<div class="chatq" id="chatQuick"></div><div class="err" id="chatErr" style="color:var(--bad);font-size:13px;min-height:0"></div>'+
    '<form class="chatform" id="chatForm"><textarea id="chatText" rows="1" maxlength="600" placeholder="Type your message" aria-label="Your message"></textarea><button class="pill" id="chatSend" aria-label="Send">Send</button></form>',
   ()=>{
     $("#chatX").onclick=closeSheet;
     $("#chatForm").onsubmit=e=>{ e.preventDefault(); chatSend($("#chatText").value); };
     $("#chatText").onkeydown=e=>{ if(e.key==="Enter"&&!e.shiftKey){ e.preventDefault(); chatSend(e.target.value); } };
     $("#chatText").oninput=e=>{ e.target.style.height="auto"; e.target.style.height=Math.min(e.target.scrollHeight,110)+"px"; };
   });
  try{ const t=await api("/api/chat?open=1"); $("#chatQuick").innerHTML=t.quick.map(q=>'<button type="button">'+esc(q)+'</button>').join(""); $$("#chatQuick button").forEach(b=>b.onclick=()=>chatSend(b.textContent)); chatDraw(t,true); }
  catch(e){ $("#chatSub").textContent="Could not load the chat. Try again."; }
  setChatDot(0);
  clearInterval(CHAT_TIMER); CHAT_TIMER=setInterval(chatPoll,4000);
}
function setChatDot(n){ const b=$("#helpBtn"); if(b) b.classList.toggle("hdot",n>0); }
async function chatUnreadCheck(){ if(!ME||chatOpen()) return; try{ const r=await api("/api/chat/unread"); setChatDot(r.unread); }catch(e){} }
document.addEventListener("click",e=>{ if(e.target.closest&&e.target.closest("#chatOpen")) openChat(); });
setInterval(chatUnreadCheck,45000); setTimeout(chatUnreadCheck,4000);

/* ---------- hero demo: watch a round ---------- */
const demo={size:5,amt:5000,members:NAMES.slice(0,5),round:1,paid:new Set(),late:new Set(),active:true,done:false};
const heroOrbit=new Orbit($("#heroCanvas"),()=>demo,()=>!appEl.classList.contains("on"));
const CAPS={
 1:"Everyone pays the same amount each round, through Paga. The money goes into the circle's pot, not to a person.",
 2:"The pot fills as members pay. It only pays out once everyone has paid, and a missed payment is covered by the deposit and holdback.",
 3:"The whole pot, minus the small fee, goes to this round's member. Nobody has to approve it.",
 4:"The circle turns and the next member is up. This repeats until everyone has had their turn."
};
let demoStep=1,dTimers=[],dAuto=true,dResume=null;
const demoSeg=seg($("#demoTabs"),[{v:"1",l:"Pay in"},{v:"2",l:"Pot fills"},{v:"3",l:"Payout"},{v:"4",l:"Next turn"}],()=>demoStep,v=>setDemo(+v,true),"tabs");
const dLater=(fn,ms)=>dTimers.push(setTimeout(fn,ms));
function setDemo(k,fromUser){
  if(fromUser){dAuto=false;clearTimeout(dResume);dResume=setTimeout(()=>{dAuto=true;},15000);}
  dTimers.forEach(clearTimeout);dTimers=[];
  const prev=demoStep;demoStep=k;$("#demoCap").textContent=CAPS[k];demoSeg.render();
  if(k===1){demo.paid=new Set();[0,1,2].forEach((i,j)=>dLater(()=>demo.paid.add(i),350+j*450));}
  else if(k===2){[0,1,2].forEach(i=>demo.paid.add(i));[3,4].forEach((i,j)=>dLater(()=>demo.paid.add(i),400+j*450));}
  else if(k===3){demo.paid=new Set([0,1,2,3,4]);dLater(()=>heroOrbit.payout(),250);}
  else if(k===4){demo.paid=new Set();if(prev!==4)demo.round=demo.round%demo.size+1;}
}
setDemo(1,false);
setInterval(()=>{
  if(!dAuto||document.hidden||appEl.classList.contains("on")) return;
  const r=$("#heroCanvas").getBoundingClientRect(); if(!r.width||r.bottom<0||r.top>innerHeight) return;
  setDemo(demoStep%4+1,false);
},4800);

/* ---------- app shell ---------- */
const PAGES=["portfolio","circle","create","join","updates","settings"];
let page="portfolio";
const navSeg=seg($("#navSeg"),[{v:"portfolio",l:"Portfolio"},{v:"circle",l:"Circle"},{v:"create",l:"Create"},{v:"join",l:"Join"},{v:"updates",l:"Updates"}],()=>page,v=>showPage(v),"group");
const appMenu=$("#appMenu"),appMenuBtn=$("#appMenuBtn");
const setAppMenu=o=>{appMenu.classList.toggle("open",o);appMenuBtn.setAttribute("aria-expanded",o);};
appMenuBtn.onclick=()=>setAppMenu(!appMenu.classList.contains("open"));
function showPage(id){
  page=id; try{ sessionStorage.setItem('ajo_view',JSON.stringify({page:id,circle:curId||null,at:Date.now()})); }catch(e){} PAGES.forEach(p=>$("#p-"+p).classList.toggle("on",p===id));
  appMenu.querySelectorAll("[data-page]").forEach(b=>{if(b.dataset.page===id)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  if(id==="updates") markFeedSeen();
  navSeg.render(); setAppMenu(false); feedDot();
  if(id==="portfolio"||id==="settings") renderPortfolio();
  if(id==="circle") renderCircle();
  if(id==="create") renderSum();
  if(id==="updates") loadFeed();
  $("#appmain").scrollTop=0; requestAnimationFrame(placeAll);
}
function openApp(id){
  if(!ME){ showWelcome(); return; }
  setMenu(false); appEl.classList.add("on"); appEl.setAttribute("aria-hidden","false"); document.body.classList.add("locked"); showPage(id||"portfolio");
}
function closeApp(){ try{ sessionStorage.removeItem('ajo_view'); }catch(e){} appEl.classList.remove("on");appEl.setAttribute("aria-hidden","true");document.body.classList.remove("locked");setAppMenu(false);closeSheet();}
document.addEventListener("click",e=>{const o=e.target.closest("[data-open]");if(o)openApp(o.dataset.open);});
appEl.addEventListener("click",e=>{const g=e.target.closest("[data-page]");if(g)showPage(g.dataset.page);});
$("#closeApp").onclick=closeApp; $("#backSite").onclick=closeApp;
$("#appLogo").onclick=e=>{e.preventDefault();closeApp();};
$("#walletPill").onclick=()=>showPage("settings");
$("#refreshBtn").onclick=()=>refresh(true);
document.addEventListener("keydown",e=>{if(e.key==="Escape"){if($("#sheet").classList.contains("on"))closeSheet();else if(appEl.classList.contains("on")){if(appMenu.classList.contains("open"))setAppMenu(false);else closeApp();}else setMenu(false);}});

/* ---------- data ---------- */
let circles=[],cur=null,curId=null,seen=null,busy=false;
function seenInit(){ seen=new Set((ME&&ME.notes||[]).map(n=>n.id)); }
async function refresh(manual){
  if(!ME||busy) return; busy=true;
  try{
    ME=await api("/api/me"); circles=await api("/api/circles");
    if(curId) cur=circles.find(c=>c.id===curId)||cur;
    (ME.notes||[]).forEach(n=>{ if(seen&&!seen.has(n.id)){ seen.add(n.id); if(/Payout received|Holdback released|Deposit returned/.test(n.title)) toast(n.title+": "+n.text); } });
    if(appEl.classList.contains("on")){ if(page==="portfolio")renderPortfolio(); if(page==="circle")renderCircle(); }
    if(manual) toast("Up to date");
  }catch(e){ if(manual) toast(e.message); }
  busy=false;
}
setInterval(()=>{ if(ME&&!document.hidden&&appEl.classList.contains("on")&&!$("#sheet").classList.contains("on")) refresh(); },5000);

/* ---------- portfolio ---------- */
const money=n=>fmt(n);
function circleRow(c){
  const tag=c.status==="filling"?"Filling up":c.status==="deposits"?"Deposits":c.status==="completed"?"Finished":c.status==="cancelled"?"Cancelled":"Round "+c.round+" of "+c.maxMembers;
  return '<li class="li" data-circle="'+c.id+'" style="cursor:pointer"><span>'+esc(c.name)+'<small>'+(c.goal&&GOAL_LABEL[c.goal]?GOAL_LABEL[c.goal]+', ':'')+money(c.amount)+' '+CYC[c.cycleDays]+', '+c.members.length+'/'+c.maxMembers+' members</small></span><span class="tags"><span class="ctag '+(c.status==="active"?"next":"wait")+'">'+tag+'</span></span></li>';
}

// Team updates: posts from the owner, each with a button to the X post. Has its own page; a green dot shows when there is something new.
let FEED=[],FEED_AT=0;
const feedSeen=()=>{try{return +localStorage.getItem("ajo-feed-seen")||0;}catch(e){return 0;}};
const xlink=u=>/^https:\/\/x\.com\/[\w\/.?=&%-]*$/.test(u||"")?u:"";
function feedItem(p,first){
  const l=xlink(p.link);
  return '<div class="nrow" style="'+(first?'':'margin-top:12px;')+'">'+(p.image?'<img src="'+esc(p.image)+'" alt="" loading="lazy" style="width:100%;max-height:300px;object-fit:cover;border-radius:14px;margin-bottom:10px;display:block">':'')+
    '<div style="white-space:pre-wrap;word-break:break-word;line-height:1.45">'+esc(p.text)+'</div><small style="display:block;margin-top:6px">'+ago(p.at)+'</small>'+
    (l?'<a class="pill outline block abtn feedgo" href="'+esc(l)+'" target="_blank" rel="noopener noreferrer" style="margin-top:10px;text-align:center;text-decoration:none;display:block">View on X</a>':'')+'</div>';
}
function markFeedSeen(){ if(!FEED.length) return; try{localStorage.setItem("ajo-feed-seen",String(FEED[0].at));}catch(e){} }
// Green dot on the Updates tab and menu item while there is a post the user has not opened yet.
function feedDot(){
  const fresh=FEED.length&&FEED[0].at>feedSeen()&&page!=="updates";
  $$("#navSeg button, #appMenu [data-page=updates]").forEach(b=>{ if(/^Updates$/.test(b.textContent.trim())) b.classList.toggle("hasnew",!!fresh); });
}
function drawFeed(){
  const box=$("#feedBody"); if(!box) return;
  box.innerHTML=FEED.length?FEED.map((p,i)=>feedItem(p,i===0)).join(""):'<p class="empty">No updates yet. News from the team will show here.</p>';
  if(page==="updates") markFeedSeen(); feedDot();
}
async function loadFeed(){
  if(Date.now()-FEED_AT<60000){ drawFeed(); return; } FEED_AT=Date.now();
  try{ FEED=await api("/api/feed"); }catch(e){ FEED=[]; } drawFeed();
}
window.reloadFeed=()=>{FEED_AT=0; return loadFeed();};
function renderPortfolio(){
  if(!ME) return;
  $("#pfBal").textContent=money(ME.wallet); renderMandate(); renderWallet();
  $("#pfNote").textContent=ME.wallet>0?"Ready to send to your bank.":"Fund it from your Paga account number. Payouts land here too.";
  $("#pfWithdraw").disabled=!(ME.wallet>=100); $("#pfWithdrawW").disabled=!(ME.wallet>=1500);
  $("#circlesBody").innerHTML=circles.length?'<ul style="padding:0">'+circles.map(circleRow).join("")+'</ul>':'<p class="empty">No circles yet. Start one or join with an invite link.</p>';
  // next payout: the receiver amount for the next circle where this user has not been paid yet
  let next=0,note="Paid to your balance once everyone has paid.";
  for(const c of circles){
    const me=c.members.find(m=>m.you); if(!me||c.status==="completed") continue;
    const N=c.maxMembers,pot=c.amount*N,fee=Math.floor(pot*FEE); let hb;
    if(c.status==="active"&&c.receiver===me.name&&c.members[c.round-1].you){ next=c.receiverNet; note=esc(c.name)+": it is your turn now."; break; }
    if(c.status==="active"&&me.slot<c.round) continue;
    hb=Math.floor(c.amount*(N-me.slot)*me.tierPct/100); const est=pot-fee-hb;
    if(!next||est>next){ next=est; note=esc(c.name)+", round "+me.slot+". Holdback "+me.tierPct+"% of what you still owe."; }
  }
  $("#pfNext").textContent=money(next); $("#pfNextNote").innerHTML=note;
  renderHome(); loadFeed();
  const notes=ME.notes||[];
  $("#noteBody").innerHTML=notes.length?notes.slice(0,6).map(n=>'<div class="nrow '+(n.read?"":"new")+'" '+(n.receipt?' data-rc="'+n.receipt+'"':'')+'><b>'+esc(n.title)+'</b><small>'+esc(n.text)+' '+ago(n.at)+'</small></div>').join(""):'<p class="empty">Nothing yet. You will see payments and payouts here.</p>';
  const rcs=ME.receipts||[];
  $("#rcBody").innerHTML=rcs.length?rcs.slice(0,8).map(r=>'<div class="nrow" data-rc="'+r.id+'"><div class="row"><b>'+esc(r.title)+'</b><span style="color:'+(rcDir(r)==="in"?"var(--paidt)":rcDir(r)==="out"?"var(--badt)":"inherit")+'">'+(r.amount!=null?rcSign(r)+money(r.amount):"")+'</span></div><small>'+(r.circleName?esc(r.circleName)+", ":"")+ago(r.at)+'</small></div>').join(""):'<p class="empty">Receipts for every payment and transfer will show here.</p>';
  const pt=ME.points||{total:0,recent:[]}; $("#ptTotal").textContent=pt.total.toLocaleString();
  const PN={ontime:"On-time payment",finished:"Circle finished",invite:"A friend you brought finished"};
  $("#ptRecent").innerHTML=pt.recent.length?'<ul style="padding:0;margin-top:8px">'+pt.recent.map(e=>'<li class="li" style="font-size:14px"><span>'+(PN[e.kind]||esc(e.kind))+'<small>'+ago(e.at)+'</small></span><b style="font-weight:500">+'+e.amt+'</b></li>').join("")+'</ul>':'<p class="empty">Pay on time to earn your first points.</p>';
  const lb=$("#lbBtn"); if(lb) lb.onclick=leaderboardSheet;
  const aj=ME.ajo||{score:null,level:"New",onTime:0,late:0};
  $("#recScore").textContent=aj.score==null?"New":aj.score+" · "+aj.level;
  $("#recScoreNote").textContent=aj.score==null?"Builds as you pay on time":aj.onTime+" on time, "+aj.late+" late";
  $("#recFin").textContent=ME.finished; $("#recDef").textContent=ME.defaults; $("#recHb").textContent=ME.tier.pct+"%";
  $("#acctBody").innerHTML='<ul style="padding:0"><li class="li"><span>Name<small>'+esc(ME.name||"-")+'</small></span></li><li class="li"><span>Email<small>'+esc(ME.email&&!ME.email.startsWith("demo:")?ME.email:"-")+'</small></span></li><li class="li"><span>Phone<small>'+esc(ME.phone||"-")+'</small></span></li><li class="li"><span>Bank<small>'+(ME.bank?esc(ME.bank.name)+" ending "+esc(ME.bank.account.slice(-4)):"Not added yet")+'</small></span><button class="pill outline sm" id="editBank" style="padding:8px 14px;font-size:14px">'+(ME.bank?"Change":"Add")+'</button></li><li class="li"><span>Appearance</span><div class="themeseg" id="themeSeg">'+["light","dark","auto"].map(t=>'<button data-t="'+t+'" aria-pressed="'+(themePref()===t)+'">'+t[0].toUpperCase()+t.slice(1)+'</button>').join("")+'</div></li><li class="li"><span>Chat connector<small>'+(ME.connector?"On. Claude can read your circles.":"Let Claude read your circles and prepare payments you approve.")+'</small></span><button class="pill outline sm" id="connBtn" style="width:auto;padding:9px 16px">'+(ME.connector?"Manage":"Set up")+'</button></li></ul>';
  $("#connBtn").onclick=connectorSheet;
  if(window.adminHook) adminHook();
  $$("#themeSeg button").forEach(b=>b.onclick=()=>{ setTheme(b.dataset.t); $$("#themeSeg button").forEach(x=>x.setAttribute("aria-pressed",x===b)); });
  const eb=$("#editBank"); if(eb) eb.onclick=()=>bankSheet();
  if(ME.notes&&ME.notes.some(n=>!n.read)&&page==="portfolio") api("/api/me/read",{body:{}}).then(m=>{ME.notes=m.notes.map(n=>({...n,read:false}));}).catch(()=>{});
}

/* ---------- points leaderboard: first name and last initial only ---------- */
async function leaderboardSheet(){
  sheet('<h3>Leaderboard</h3><p class="empty">Loading...</p>');
  try{
    const d=await api("/api/leaderboard");
    const rows=d.rows.length?'<ul style="padding:0">'+d.rows.map(r=>'<li class="li"'+(r.you?' style="font-weight:600"':'')+'><span>'+r.rank+'. '+esc(r.name)+(r.you?" (you)":"")+'</span><b style="font-weight:500">'+r.points.toLocaleString()+'</b></li>').join("")+'</ul>':'<p class="empty">Nobody has points yet. Pay on time and finish a circle to be first.</p>';
    const you=d.me.rank&&d.me.rank>d.rows.length?'<p style="margin-top:10px">You are #'+d.me.rank+' with '+d.me.points.toLocaleString()+' points.</p>':"";
    sheet('<h3>Leaderboard</h3><p style="margin:4px 0 12px">Points are for finishing circles, not for farming. They have no cash value.</p>'+rows+you+'<button class="pill outline block abtn" data-close style="margin-top:14px">Close</button>');
  }catch(e){ sheet('<h3>Leaderboard</h3><p class="empty">Could not load. Try again.</p>'); }
}
/* ---------- proof on Solana: each payment and payout is also written to Solana devnet, where nobody can edit it ---------- */
function proofCard(c){
  const p=c.proof; if(!p||!p.total) return "";
  const names={started:"Circle started",payment:"Payment",payout:"Payout",missed:"Missed payment",completed:"Circle completed"};
  const rows=p.last.map(e=>{
    const tag=e.sig?'<a href="https://explorer.solana.com/tx/'+encodeURIComponent(e.sig)+'?cluster=devnet" style="text-decoration:underline" target="_blank" rel="noopener">'+(e.ok?"Confirmed":"Sent")+'</a>':"<span>"+(p.live?"Pending":"Saved")+"</span>";
    return '<li class="li" style="font-size:14px"><span>'+(names[e.kind]||esc(e.kind))+(e.round?", round "+e.round:"")+'<small>'+ago(e.at)+" · "+esc(e.hash)+'</small></span><span class="tags">'+tag+"</span></li>"; }).join("");
  return '<div class="pcard" style="margin:12px 0 0"><div class="pb"><h5>Proof on Solana</h5><p style="font-size:13px">Every payment and payout is also recorded on Solana (test network), where nobody can change it. '+p.confirmed+" of "+p.total+" confirmed"+(p.valid?"":". Record check failed")+'.</p><ul style="padding:0">'+rows+'</ul><p style="font-size:13px;margin-top:8px"><a href="/api/proof/'+esc(c.id)+'" style="text-decoration:underline" target="_blank" rel="noopener">View the full record</a></p></div></div>'; }

function ago(t){const s=Math.floor((Date.now()-t)/1000); if(s<60)return"just now"; if(s<3600)return Math.floor(s/60)+" min ago"; if(s<86400)return Math.floor(s/3600)+" h ago"; return new Date(t).toLocaleDateString([],{day:"numeric",month:"short"});}
$("#circlesBody").addEventListener("click",e=>{const r=e.target.closest("[data-circle]"); if(r) openCircle(r.dataset.circle);});
document.addEventListener("click",e=>{ const r=e.target.closest("[data-rc]"); if(r&&appEl.contains(r)) receiptSheet(r.dataset.rc); });

function receiptSheet(id){
  const r=(ME.receipts||[]).find(x=>x.id===id); if(!r) return;
  sheet(rcTicket(r)+(rcCanShare()?'<button class="pill block abtn" id="rcShare">Share receipt</button><button class="pill outline block abtn" id="rcImg">Save as image</button>':'<button class="pill block abtn" id="rcImg">Save as image</button>')+'<button class="pill outline block abtn" id="rcPdf">Save as PDF</button><button class="pill outline block abtn" data-close>Done</button>',
   ()=>{ if($("#rcShare")) $("#rcShare").onclick=()=>rcSave(r,"share"); $("#rcImg").onclick=()=>rcSave(r,"image"); $("#rcPdf").onclick=()=>rcSave(r,"pdf"); });
}

async function bankSheet(then){
  let BANKS=[]; try{ BANKS=(await api("/api/banks")).map(b=>[b.id,b.name]); }catch(e){ return toast(e.message); }
  sheet('<h2>Bank account</h2><p class="alede">Payouts you send out go to this account through Paga.</p>'+
    '<label for="bBank" style="margin-top:6px">Bank</label><select id="bBank">'+BANKS.map(b=>'<option value="'+b[0]+'"'+(ME.bank&&ME.bank.code===b[0]?" selected":"")+'>'+b[1]+'</option>').join("")+'</select>'+
    '<label for="bAcc">Account number</label><input id="bAcc" inputmode="numeric" maxlength="10" placeholder="10 digits" value="'+(ME.bank?esc(ME.bank.account):"")+'">'+
    '<div id="bErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="bSave">Save account</button><button class="pill outline block abtn" data-close>Cancel</button>',
  ()=>{ $("#bSave").onclick=async()=>{
    const sel=$("#bBank"); try{
      ME=await api("/api/me",{body:{bank:{code:sel.value,name:sel.options[sel.selectedIndex].text,account:$("#bAcc").value.trim()}}}); closeSheet(); renderPortfolio(); toast("Bank account saved"); if(then) then();
    }catch(e){ $("#bErr").textContent=e.message; } }; });
}
const PLANE='<svg class="wdplane" viewBox="0 0 120 100" aria-hidden="true"><path d="M8 52 112 6 80 94 58 62z" fill="#1FA85F"/><path d="M58 62 112 6 66 70z" fill="#0E6B3A"/><path d="M58 62 66 70 60 90z" fill="#0A0C0E"/><path d="M4 70h18M12 82h14M2 58h12" stroke="#1FA85F" stroke-width="3" stroke-linecap="round" class="wdlines"/></svg>';
const BADGE='<svg class="wdbadge" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 6l11 8 13-2 6 12 12 6-2 13 8 11-8 11 2 13-12 6-6 12-13-2-11 8-11-8-13 2-6-12-12-6 2-13-8-11 8-11-2-13 12-6 6-12 13 2z" fill="#1FA85F" transform="translate(2 4)" opacity=".28"/><path d="M50 4l11 8 13-2 6 12 12 6-2 13 8 11-8 11 2 13-12 6-6 12-13-2-11 8-11-8-13 2-6-12-12-6 2-13-8-11 8-11-2-13 12-6 6-12 13 2z" fill="#1FA85F"/><path d="M30 52l14 14 27-30" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
$("#pfWithdraw").onclick=()=>wdSheet("bank");
$("#pfWithdrawW").onclick=()=>{ if(!ME.sol) return toast("Set up your wallet in Settings first"); wdSheet("wallet"); };
async function wdSheet(dest){
  const W=dest==="wallet"; let tok="SOL"; if(W&&!window.SOLCFG){ try{ window.SOLCFG=await api("/api/wallet/config"); }catch(e){} }
  if(!W&&!ME.bank) return bankSheet(()=>wdSheet("bank"));
  const cfg=window.SOLCFG||{solUsd:150,ngnPerUsd:1500}, per=cfg.solUsd*cfg.ngnPerUsd, NG=cfg.ngnPerUsd, balUsd=Math.floor(ME.wallet/NG*100)/100, min=W?1:100, chips=(W?[1,5,10,25,50].filter(v=>v<=balUsd):[500,1000,2000,5000,10000,20000].filter(v=>v<=ME.wallet));
  const sub=W?'Sent to your wallet '+esc(ME.sol.address.slice(0,4))+'...'+esc(ME.sol.address.slice(-4))+' as devnet SOL at the demo rate (1 SOL = '+money(per)+'). Test coins, no real value.':'Sent through '+PG+'Paga to '+esc(ME.bank.name)+' ending '+esc(ME.bank.account.slice(-4))+'.';
  sheet('<h2>'+(W?"Send to wallet":"Transfer to bank")+'</h2><p class="alede" id="wSub">'+sub+'</p>'+(W?'<div class="themeseg" id="tokSeg" style="margin-bottom:12px"><button data-t="SOL" aria-pressed="true">SOL</button><button data-t="USDC" aria-pressed="false">USDC</button></div>':'')+'<div class="card"><div class="row"><span>Available</span><b>'+(W?'$'+balUsd.toFixed(2)+' <small style="font-weight:400">('+money(ME.wallet)+')</small>':money(ME.wallet))+'</b></div></div>'+
    (W?'':'<div class="alede" id="wFee" style="margin:0 0 10px"></div>')+'<label for="wAmt" style="margin-top:0">Enter amount ('+(W?'$':'₦')+')</label><input id="wAmt" type="number" inputmode="'+(W?'decimal':'numeric')+'" step="'+(W?'0.01':'1')+'" value="'+(W?balUsd:ME.wallet)+'" min="'+min+'" max="'+(W?balUsd:ME.wallet)+'">'+
    (W?'<div id="wSol" class="alede" style="margin-top:8px"></div>':'')+
    (chips.length?'<div class="amtchips">'+chips.map(v=>'<button type="button" data-v="'+v+'">'+(W?'$'+v:money(v))+'</button>').join("")+'</div>':'')+
    '<div id="wErr2" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="wGo">'+(W?"Send to my wallet":"Send to my bank")+'</button><button class="pill outline block abtn" data-close>Cancel</button>',
  ()=>{ const upd=()=>{ if(!W){ const n=+$("#wAmt").value||0, d=ME.wd||{bps:50,min:30,max:200,free:false}, fee=d.free?0:Math.min(d.max,Math.max(d.min,Math.round(n*d.bps/10000))); $("#wFee").textContent=n>=100?(d.free?"Free: your first bank transfer this month. The bank gets "+money(n)+".":"Fee "+money(fee)+" (0.5%, min "+money(d.min)+", max "+money(d.max)+"). The bank gets "+money(n-fee)+"."):(d.free?"Your first bank transfer each month is free.":"A small fee applies: 0.5%, min "+money(d.min)+", max "+money(d.max)+"."); return; } const n=(+$("#wAmt").value||0)*NG; $("#wSol").textContent="$"+(+$("#wAmt").value||0).toFixed(2)+" = "+money(Math.floor(n))+" from your balance. You get about "+(tok==="USDC"?(n/cfg.ngnPerUsd).toFixed(2)+" USDC":(n/per).toFixed(4)+" SOL"); $("#wSub").innerHTML='Sent to your wallet '+esc(ME.sol.address.slice(0,4))+'...'+esc(ME.sol.address.slice(-4))+' as devnet '+tok+' at the demo rate ('+(tok==="USDC"?'1 USDC = '+money(cfg.ngnPerUsd):'1 SOL = '+money(per))+'). Test coins, no real value.'; };
    $$("#tokSeg button").forEach(b=>b.onclick=()=>{ tok=b.dataset.t; $$("#tokSeg button").forEach(x=>x.setAttribute("aria-pressed",x===b)); upd(); });
    $$(".amtchips button").forEach(b=>b.onclick=()=>{ $("#wAmt").value=b.dataset.v; upd(); }); $("#wAmt").oninput=upd; upd();
    $("#wGo").onclick=async()=>{ const entered=+$("#wAmt").value, amt=W?Math.floor(entered*NG):entered; if(!(entered>=min)) return $("#wErr2").textContent=W?"Minimum transfer is $1":"Minimum transfer is ₦"+min;
    if(amt>ME.wallet) return $("#wErr2").textContent="That is more than your balance";
    const otp=await askOtp("withdraw"); if(!otp) return;
    sheet('<div class="wdview">'+PLANE+'<h3>Processing...</h3><p>'+(W?"Sending to your wallet. This can take about 20 seconds.":"Your transfer is processing")+'</p></div>');
    const t0=Date.now();
    try{
      const m=await api("/api/withdraw",{body:{amount:amt,otp,to:dest,token:tok}});
      const wait=Math.max(0,1600-(Date.now()-t0)); await new Promise(r=>setTimeout(r,wait));
      ME=m; renderPortfolio(); seenSync();
      const last=(ME.receipts||[])[0], failed=W&&last&&/failed/i.test(last.title), waiting=W&&!failed&&!(last&&last.sig);
      if(failed) return sheet('<div class="wdview"><h3>Transfer did not go through</h3><p>Solana did not accept it. Your money is back in your balance.</p><button class="pill block abtn" id="wdRetry">Try again</button><button class="pill outline block abtn" data-close>Close</button></div>',()=>{ $("#wdRetry").onclick=()=>wdSheet(dest); });
      sheet('<div class="wdview">'+BADGE+'<h3>'+(waiting?"Sent":"Success!")+'</h3><p>'+(W?(waiting?'$'+entered.toFixed(2)+' is on its way to your wallet. We will save a receipt when Solana confirms it.':'$'+entered.toFixed(2)+' reached your wallet. Your receipt is saved.'):money(amt)+' is on its way to your bank. Your receipt is saved.')+'</p><button class="pill block abtn wdok" id="wdDone">Nice one!</button></div>',()=>{ $("#wdDone").onclick=closeSheet; });
    }catch(e){
      sheet('<div class="wdview"><h3>Transfer did not go through</h3><p>'+esc(e.message)+'</p><button class="pill block abtn" id="wdRetry">Try again</button><button class="pill outline block abtn" data-close>Close</button></div>',()=>{ $("#wdRetry").onclick=()=>wdSheet(dest); });
    } }; });
}
// Ask for a 6-digit code sent to the user's email. Resolves with the code, or null if cancelled.
function askOtp(purpose){
  return new Promise(async res=>{
    let r; try{ r=await api("/api/otp/send",{body:{purpose}}); }catch(e){ toast(e.message); return res(null); }
    const where=r.sent?"We emailed a 6-digit code to <b>"+esc(r.email)+"</b>.":"Test mode: your code is <b>"+esc(r.testCode||"")+"</b>.";
    sheet('<h2>Enter your code</h2><p class="alede">'+where+' It expires in 10 minutes. If you do not see it, check Spam.</p><input id="oCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code" style="letter-spacing:6px;font-size:22px;text-align:center"><div id="oErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="oGo">Confirm</button><button class="pill outline block abtn" id="oCancel">Cancel</button>',()=>{
      const inp=$("#oCode"); inp.focus();
      const go=()=>{ const v=inp.value.trim(); if(!/^\d{6}$/.test(v)) return $("#oErr").textContent="Enter the 6 digits"; closeSheet(); res(v); };
      $("#oGo").onclick=go; inp.addEventListener("keydown",e=>{ if(e.key==="Enter") go(); }); $("#oCancel").onclick=()=>{ closeSheet(); res(null); };
    });
  });
}
function seenSync(){ (ME.notes||[]).forEach(n=>seen&&seen.add(n.id)); }

/* ---------- create ---------- */
const draft={size:5,cycle:7,goal:null};
const sizeSeg=seg($("#sizeSeg"),[3,4,5,6,8,10].map(n=>({v:n,l:String(n)})),()=>draft.size,v=>{draft.size=+v;renderSum();});
const cycSeg=seg($("#cycSeg"),[{v:7,l:"Weekly"},{v:14,l:"2 weeks"},{v:30,l:"Monthly"}],()=>draft.cycle,v=>{draft.cycle=+v;renderSum();});
/* goal templates: one tap fills the form. The amounts are only suggestions. */
const GOALS=[
 {id:"rent",label:"Rent",name:"Rent Circle",amount:20000,size:6,cycle:30,hint:"Monthly rounds, so each person gets a big lump sum toward rent."},
 {id:"school",label:"School fees",name:"School Fees Circle",amount:10000,size:5,cycle:30,hint:"Monthly rounds, so each person has fees ready when a term starts."},
 {id:"detty",label:"Detty December",name:"Detty December",amount:5000,size:5,cycle:7,hint:"Five weekly rounds, so everyone gets a pot before the December rush."},
 {id:"business",label:"Business stock",name:"Business Stock Circle",amount:10000,size:5,cycle:14,hint:"Every 2 weeks, to restock or buy equipment."},
 {id:"owambe",label:"Owambe and events",name:"Owambe Fund",amount:5000,size:6,cycle:14,hint:"Every 2 weeks, for aso ebi, gifts and event costs."},
 {id:"emergency",label:"Emergency fund",name:"Emergency Fund",amount:3000,size:5,cycle:7,hint:"Small weekly amounts, so a pot is ready when life happens."}
];
const GOAL_LABEL=Object.fromEntries(GOALS.map(g=>[g.id,g.label]));
function renderGoals(){
  $("#tplRow").innerHTML=GOALS.map(g=>'<button type="button" class="tpl" data-g="'+g.id+'" aria-pressed="'+(draft.goal===g.id)+'">'+g.label+'</button>').join("");
  const g=GOALS.find(x=>x.id===draft.goal);
  $("#tplNote").textContent=g?g.hint+" The amount is only a suggestion, so change anything you like.":"Pick a goal to fill in the details, or set your own below.";
}
$("#tplRow").addEventListener("click",e=>{
  const b=e.target.closest("button[data-g]"); if(!b) return;
  if(draft.goal===b.dataset.g){ draft.goal=null; renderGoals(); return; }          // tap again to clear
  const g=GOALS.find(x=>x.id===b.dataset.g); draft.goal=g.id;
  $("#cName").value=g.name; $("#cAmt").value=g.amount; draft.size=g.size; draft.cycle=g.cycle;
  sizeSeg.render(); cycSeg.render(); renderSum(); renderGoals();
});
renderGoals();
$("#cAmt").addEventListener("input",renderSum);
function renderSum(){
  const a=Math.max(0,+$("#cAmt").value||0),pot=a*draft.size,fee=Math.floor(pot*FEE);
  $("#sum").innerHTML=draft.size+' members pay '+money(a)+' '+CYC[draft.cycle]+'. The pot is '+money(pot)+'. A '+money(fee)+' fee is taken at each payout. Each member pays a '+money(a)+' deposit first, returned at the end. The circle starts when every seat is taken, in the order people join, so you receive first.';
}
$("#createBtn").onclick=async()=>{
  const b=$("#createBtn"); b.disabled=true;
  try{ const c=await api("/api/circles",{body:{name:$("#cName").value,amount:+$("#cAmt").value,maxMembers:draft.size,cycleDays:draft.cycle,goal:draft.goal||undefined}}); draft.goal=null; renderGoals(); await refresh(); openCircle(c.id); toast("Circle created. Share the invite link."); }
  catch(e){ toast(e.message); } b.disabled=false;
};

/* ---------- join ---------- */
function codeOf(v){ v=v.trim(); const m=v.match(/join=(\w+)/); return m?m[1]:v; }
let jid=null;
async function lookup(){
  const code=codeOf($("#jCode").value); if(!code) return toast("Paste an invite link or code");
  try{
    const c=await api("/api/preview/"+code); jid=c.id; const pot=c.amount*c.maxMembers;
    $("#jTitle").textContent="You're invited"; $("#jLede").textContent="Check the rules, then join.";
    $("#jFind").style.display="none"; const el=$("#jCard"); el.style.display="block";
    const full=c.status!=="filling", mine=circles.some(x=>x.id===c.id);
    el.innerHTML='<div class="card"><div class="big">'+esc(c.name)+'</div><div class="muted" style="margin-top:6px">'+(c.goal&&GOAL_LABEL[c.goal]?esc(GOAL_LABEL[c.goal])+', ':'')+c.maxMembers+' members, '+CYC[c.cycleDays]+', invite only</div><hr style="border:0;border-top:1px solid #262B30;margin:14px 0">'+
      '<div class="row"><span>You pay each round</span><b>'+money(c.amount)+'</b></div><div class="row" style="margin-top:10px"><span>Pot per round</span><b>'+money(pot)+'</b></div><div class="row" style="margin-top:10px"><span>Upfront deposit</span><b>'+money(c.amount)+'</b></div><div class="row" style="margin-top:10px"><span>Holdback when you receive</span><b>'+ME.tier.pct+'% of what you owe</b></div><div class="row" style="margin-top:10px"><span>Seats taken</span><b>'+c.joined+'/'+c.maxMembers+'</b></div></div>'+
      '<div class="summary" style="margin-top:0">You put down a '+money(c.amount)+' deposit before round 1. When you receive the pot, part of what you still owe is held back and released as you keep paying. Both come back if you never default.</div>'+
      (mine?'<button class="pill block abtn" id="jOpen">Open this circle</button>':full?'<p class="note">This circle is already full.</p>':'<button class="pill block abtn" id="jGo">Join this circle</button>');
    const g=$("#jGo"); if(g) g.onclick=async()=>{ g.disabled=true; try{ await api("/api/circles/"+jid+"/join",{body:{}}); await refresh(); openCircle(jid); toast("You joined "+c.name); }catch(e){ toast(e.message); g.disabled=false; } };
    const o=$("#jOpen"); if(o) o.onclick=()=>openCircle(jid);
  }catch(e){ toast(e.message==="circle not found"?"No circle with that code":e.message); }
}
$("#jLook").onclick=lookup;

/* ---------- circle ---------- */
let cTab="pay";
const cTabSeg=seg($("#cTabs"),[{v:"pay",l:"Pay"},{v:"members",l:"Members"},{v:"payouts",l:"Payouts"},{v:"protect",l:"Protection"}],()=>cTab,v=>{cTab=v;renderPanel();},"tabs");
function orbitState(c){
  if(!c) return {size:5,members:[],paid:new Set(),late:new Set(),round:1,active:false,done:false,amt:0,empty:true};
  const paid=new Set(),late=new Set(); c.members.forEach((m,i)=>{ if(m.paid) paid.add(i); else if(c.canSettle) late.add(i); });
  return {size:c.maxMembers,members:c.members.map(m=>m.name),paid,late,round:c.round,active:c.status==="active",done:c.status==="completed",amt:c.amount};
}
new Orbit($("#appCanvas"),()=>orbitState(cur),()=>appEl.classList.contains("on")&&page==="circle");
async function openCircle(id){ curId=id; cur=circles.find(c=>c.id===id)||await api("/api/circles/"+id); if(!circles.find(c=>c.id===id)) circles.push(cur); showPage("circle"); }
function fmtDur(ms){ if(ms<0)ms=0; const s=Math.floor(ms/1000),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),x=s%60,p=v=>String(v).padStart(2,"0"); return(d>0?d+"d ":"")+p(h)+"h "+p(m)+"m "+p(x)+"s"; }
const fmtDate=ms=>new Date(ms).toLocaleString([],{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
let skew=0;
function renderTimer(){
  const el=$("#cTimer"),c=cur; if(!c){el.style.display="none";return;}
  el.style.display="block"; el.className="timer";
  if(c.status==="filling"){ el.innerHTML='<div class="tl">Countdown</div><div class="tv">Not started</div><div class="ts">The circle starts when every seat is taken. Then everyone pays a deposit, and round 1 opens.</div>'; return; }
  if(c.status==="deposits"){ el.innerHTML='<div class="tl">Deposits</div><div class="tv">Waiting for deposits</div><div class="ts">'+c.members.filter(m=>m.deposit).length+' of '+c.members.length+' deposits paid. Round 1 opens when all are in.</div>'; return; }
  if(c.status==="completed"){ el.innerHTML='<div class="tl">Countdown</div><div class="tv">Complete</div><div class="ts">All '+c.maxMembers+' payouts are done.</div>'; return; }
  const now=c.now+(Date.now()-fetchedAt), dl=c.deadline, ge=c.graceEnd;
  if(now<dl){
    if(c.round===1){ el.innerHTML='<div class="tl">Round 1 of '+c.maxMembers+'</div><div class="tv">'+fmtDur(dl-now)+'</div><div class="ts">'+c.members.filter(m=>m.paid).length+' of '+c.members.length+' have paid. The first payout runs as soon as everyone has paid. Funding window ends '+fmtDate(dl)+'.</div>'; return; }
    const left=dl-now,pct=Math.min(100,Math.max(0,(1-left/(c.cycleDays*DAY))*100)); if(left<DAY/2) el.classList.add("warn");
    el.innerHTML='<div class="tl">Round '+c.round+' of '+c.maxMembers+', deadline in</div><div class="tv">'+fmtDur(left)+'</div><div class="ts">Deadline: '+fmtDate(dl)+'</div><div class="bar"><i style="width:'+pct.toFixed(1)+'%"></i></div>'; return;
  }
  el.classList.add("warn");
  el.innerHTML=now<ge?'<div class="tl">Grace period</div><div class="tv">'+fmtDur(ge-now)+'</div><div class="ts">Anyone who has not paid can still pay. After this, anyone can run settlement.</div>':'<div class="tl">'+(c.round===1?"Funding window ended":"Grace period ended")+'</div><div class="tv">Settlement open</div><div class="ts">Anyone in the circle can run settlement for members who have not paid.</div>';
}
let fetchedAt=Date.now();
setInterval(()=>{ if(appEl.classList.contains("on")&&page==="circle") renderTimer(); },1000);
function renderCircle(){
  const c=cur; fetchedAt=Date.now();
  $("#cTitle").textContent=c?c.name:"Circle";
  $("#cKicker").textContent=c?"Circle"+(c.goal&&GOAL_LABEL[c.goal]?" · "+GOAL_LABEL[c.goal]:""):"Circle";
  { const bb=$("#cBars"); if(!c){ bb.innerHTML=""; } else { const N=c.maxMembers,cr=c.status==="active"?c.round:c.status==="completed"?N+1:0; bb.style.gridTemplateColumns="repeat("+N+",minmax(0,1fr))"; bb.innerHTML=Array.from({length:N},(_,i)=>'<i class="'+(i<cr-1?"done":i===cr-1?"now":"")+'"></i>').join(""); } }
  $("#cStatus").textContent=!c?"Empty":c.status==="filling"?"Filling up":c.status==="deposits"?"Deposits":c.status==="completed"?"Finished":c.status==="cancelled"?"Cancelled":"Round "+c.round+" of "+c.maxMembers;
  let l="Start or join a circle, then come back here to watch it.";
  if(c){ const left=c.maxMembers-c.members.length;
    if(c.status==="filling") l=left+" seat"+(left===1?"":"s")+" still open. The circle starts when every seat is taken, so nobody pays into an empty group.";
    else if(c.status==="deposits") l="All seats are taken. Everyone pays a "+money(c.amount)+" deposit to start. It comes back at the end.";
    else if(c.status==="cancelled") l="This circle was cancelled. Every deposit went back to the members' balances.";
    else if(c.status==="completed") l="Everyone has been paid. Deposits went back to members who did not default. This circle is complete.";
    else if(c.canSettle) l="Someone has not paid. Anyone can run settlement now.";
    else l=(c.members[c.round-1].you?"It is your turn to receive ":esc(c.receiver)+" receives ")+money(c.receiverNet)+" this round, once everyone has paid."; }
  $("#cLede").innerHTML=l; cTabSeg.render(); renderPanel(); renderTimer();
}
function renderPanel(){
  const c=cur,el=$("#cPanel");
  if(!c){ el.innerHTML='<div class="card center"><div class="muted" style="font-size:15px">No circle yet. Start one and invite people you trust.</div></div><button class="pill block abtn" data-page="create">Start a circle</button>'; return; }
  const n=c.maxMembers,pot=c.amount*n,me=c.members.find(m=>m.you),paidN=c.members.filter(m=>m.paid).length;
  if(cTab==="pay"){
    let h='<div class="tiles"><div class="tile"><div class="k">'+(c.status==="active"?"Pot this round":"Pot per round")+'</div><div class="v">'+short(pot)+'</div></div><div class="tile"><div class="k">'+(c.status==="active"?"Paid":"Seats")+'</div><div class="v">'+(c.status==="active"?paidN+"/"+n:c.members.length+"/"+n)+'</div></div><div class="tile"><div class="k">Receives</div><div class="v">'+esc(c.status==="active"?c.receiver:"-")+'</div></div></div>';
    if(c.status==="filling") h+='<button class="pill block abtn" id="waBtn">Share on WhatsApp</button><button class="pill outline block abtn" id="shareBtn">Copy private invite link</button>'+(MOCK?'<button class="pill outline block abtn" id="fillBtn">Demo: fill the seats</button>':"");
    else if(c.status==="deposits"){ h+='<button class="pill block abtn" id="depBtn" '+(me.deposit?"disabled":"")+'>'+(me.deposit?"Your deposit is paid":"Pay "+money(c.amount)+" deposit")+'</button>'+(MOCK?'<button class="pill outline block abtn sm" id="othersBtn">Demo: others pay</button>':""); }
    else if(c.status==="completed"||c.status==="cancelled") h+='<button class="pill block abtn" data-page="create">Start a new circle</button>';
    else {
      h+='<button class="pill block abtn" id="payBtn" '+(me.paid?"disabled":"")+'>'+(me.paid?"You have paid this round":"Pay "+money(c.amount))+'</button>';
      if(c.members.some(m=>!m.paid)) h+='<button class="pill block abtn" id="settleBtn" '+(c.canSettle?"":"disabled")+' style="background:var(--pillgreen);color:var(--mint)">'+(c.canSettle?"Run settlement (anyone can)":"Settlement opens after the grace period")+'</button>';
      h+='<button class="pill outline block abtn sm" id="nudgeBtn">Nudge unpaid members on Gmail</button>';
      if(MOCK){ h+='<button class="pill outline block abtn sm" id="othersBtn">Demo: others pay</button>';
        const t=c.members.find(m=>!m.you&&!m.paid&&m.slot!==c.round); if(t&&c.round===1&&n>=4) h+='<button class="pill outline block abtn sm" id="missBtn">Demo: '+esc(t.name)+' will not pay this round</button>';
        h+='<button class="pill outline block abtn sm" id="skipBtn">Demo: skip past the deadline and grace</button>'; }
    }
    if(me&&(c.status==="deposits"||c.status==="active")) h+='<div class="card" style="margin-top:12px"><div class="row"><span><b>Auto-pay</b><br><span class="muted" style="font-size:13px">'+PG+'Paga pulls from your balance when a payment is due</span></span><button class="pill sm abtn" id="autoBtn" style="'+(me.auto?"":"background:transparent;border:1px solid var(--line);color:inherit")+'">'+(me.auto?"On":"Off")+'</button></div></div>';
    el.innerHTML=h; bindPay();
  } else if(cTab==="members"){
    el.innerHTML='<div class="pcard" style="margin:0"><div class="pb" style="padding:8px 22px"><ul style="padding:0">'+c.members.map(m=>{
      let tags=""; if(c.status==="active"){ tags+=m.paid?'<span class="ctag paid">Paid</span>':'<span class="ctag wait">Waiting</span>'; if(m.slot===c.round) tags='<span class="ctag next">Receives</span>'+tags; }
      if(m.defaulted) tags+='<span class="ctag late">Default mark</span>'; else if(c.status==="deposits"&&m.deposit) tags+='<span class="ctag paid">Deposit in</span>';
      return '<li class="li"><span>'+m.slot+'. '+esc(m.name)+(m.you?" (you)":"")+'<small>'+(m.ajoLevel&&m.ajoLevel!=="New"?esc(m.ajoLevel)+" · ":"")+esc(m.tierLabel)+', holdback '+m.tierPct+'%</small></span><span class="tags">'+tags+'</span></li>'; }).join("")+'</ul></div></div>';
  } else if(cTab==="payouts"){
    const fee=Math.floor(pot*FEE); let rows="";
    for(let q=1;q<=n;q++){ const m=c.members[q-1],done=c.status==="completed"||(c.status==="active"&&q<c.round),now=c.status==="active"&&q===c.round;
      const hb=m?Math.floor(c.amount*(n-q)*m.tierPct/100):0, net=now?c.receiverNet:pot-fee-hb;
      rows+='<li class="li"><span>Round '+q+'<small>'+(m?esc(m.name)+", holdback "+m.tierPct+"%":"Open seat")+'</small></span><span class="tags"><b style="font-weight:500;margin-right:8px">'+money(net)+'</b>'+(done?'<span class="ctag paid">Paid out</span>':now?'<span class="ctag next">Up now</span>':'<span class="ctag wait">Waiting</span>')+'</span></li>'; }
    el.innerHTML='<p class="muted" style="margin:0 0 10px">A 1% fee ('+money(fee)+') is taken from each payout. A holdback is also kept back and released as the receiver keeps paying. Payouts land in the receiver\'s AjoLabs balance.</p><div class="pcard" style="margin:0"><div class="pb" style="padding:8px 22px"><ul style="padding:0">'+rows+'</ul></div></div>';
  } else {
    const locked=c.members.reduce((x,m)=>x+m.deposit+m.hb,0);
    el.innerHTML='<div class="pcard" style="margin:0"><div class="pb"><h5>'+money(locked)+' protecting this circle</h5><p>Every member put down a deposit. When someone receives the pot, a holdback is kept and released as they keep paying. If someone stops paying, settlement uses the holdback first, then the deposit, then the default pool.</p></div><div class="pb" style="padding-top:0"><ul style="padding:0">'+
      c.members.map(m=>'<li class="li"><span>'+esc(m.name)+'<small>Deposit '+money(m.deposit)+', holdback '+money(m.hb)+'</small></span><span class="tags">'+(m.defaulted?'<span class="ctag late">Default mark</span>':c.status==="completed"?'<span class="ctag paid">Returned</span>':'<span class="ctag wait">Locked</span>')+'</span></li>').join("")+
      '</ul></div></div><div class="pcard" style="margin:12px 0 0"><div class="pb"><h5>Default pool: '+money(c.pool)+'</h5><p>Funded by 25% of payout fees. It covers any gap left after a member\'s holdback and deposit. If it runs short, that round\'s payout is reduced.</p></div></div>'+
      proofCard(c)+'<div class="pcard" style="margin:12px 0 0"><div class="pb"><h5>Activity</h5><ul style="padding:0">'+c.ledger.slice(-8).reverse().map(l=>'<li class="li" style="font-size:14px"><span>'+esc(l.text)+'<small>'+ago(l.at)+'</small></span></li>').join("")+'</ul></div></div>';
  }
}
let MOCK=false;
async function act(fn,msg){ try{ await fn(); await refresh(); if(msg) toast(msg); renderCircle(); }catch(e){ toast(e.message); } }
function bindPay(){
  const c=cur,B=id=>$("#"+id);
  if(B("waBtn")) B("waBtn").onclick=()=>{ const u=location.origin+"/?join="+c.id; const m='Join my Ajo circle "'+c.name+'" on AjoLabs. Private and protected, with payments through Paga: '+u; window.open("https://wa.me/?text="+encodeURIComponent(m),"_blank","noopener"); };
  if(B("shareBtn")) B("shareBtn").onclick=()=>{ const u=location.origin+"/?join="+c.id; (navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(u):Promise.reject()).then(()=>toast("Invite link copied. Only people with it can join."),()=>sheet('<h2>Invite link</h2><p class="alede">Copy this link and send it.</p><div class="card" style="word-break:break-all">'+esc(u)+'</div><button class="pill block abtn" data-close>Done</button>')); };
  if(B("fillBtn")) B("fillBtn").onclick=()=>act(()=>api("/api/dev/fill",{body:{id:c.id}}),"Sample members joined");
  if(B("depBtn")) B("depBtn").onclick=()=>pay("deposit");
  if(B("payBtn")) B("payBtn").onclick=()=>pay("pay");
  if(B("nudgeBtn")) B("nudgeBtn").onclick=()=>{ const who=c.members.filter(m=>!m.paid).map(m=>m.name).join(", "); const d=new Date(c.deadline).toLocaleString("en-NG",{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}); const msg='Reminder for our Ajo circle "'+c.name+'" on AjoLabs. Round '+c.round+' is waiting on: '+who+'. Deadline: '+d+'. Pay here: '+location.origin+"/?join="+c.id; window.open("https://mail.google.com/mail/?view=cm&fs=1&su="+encodeURIComponent("Reminder: "+c.name+" round "+c.round)+"&body="+encodeURIComponent(msg),"_blank","noopener"); };
  if(B("autoBtn")) B("autoBtn").onclick=()=>act(async()=>{ const me=c.members.find(m=>m.you); const r=await api("/api/circles/"+c.id+"/autopay",{body:{on:!me.auto}}); try{ME=await api("/api/me");}catch(e){} return r; },"Auto-pay updated");
  if(B("othersBtn")) B("othersBtn").onclick=()=>act(()=>api("/api/dev/pay-others",{body:{id:c.id}}),"Others have paid");
  if(B("missBtn")) B("missBtn").onclick=()=>{ const t=c.members.find(m=>!m.you&&!m.paid&&m.slot!==c.round); act(()=>api("/api/dev/pay-others",{body:{id:c.id,except:t.slot}}),t.name+" has not paid"); };
  if(B("skipBtn")) B("skipBtn").onclick=()=>act(()=>api("/api/dev/skip-time",{body:{id:c.id}}),"Clock moved past the deadline and grace");
  if(c.canCancel&&!$("#cancelBtn")){ const b=document.createElement("button"); b.className="pill outline block abtn sm"; b.id="cancelBtn"; b.textContent=c.status==="deposits"&&!c.members.find(m=>m.you&&c.isOwner)?"Cancel circle and refund deposits":"Cancel this circle"; b.onclick=()=>{ if(b.dataset.s!=="1"){ b.dataset.s="1"; b.textContent="Tap again to cancel. Paid deposits are refunded."; return; } act(()=>api("/api/circles/"+c.id+"/cancel",{body:{}}),"Circle cancelled. Deposits refunded."); }; const host=B("depBtn")||B("waBtn"); if(host&&host.parentNode) host.parentNode.appendChild(b); }
  if(B("settleBtn")) B("settleBtn").onclick=()=>act(()=>api("/api/circles/"+c.id+"/settle",{body:{}}),"Settlement ran. Default mark added.");
}
function wireDemo(){
  const d=$("#fDemo"); if(d) d.onclick=async()=>{ try{ ME=await api("/api/dev/simulate-fund",{body:{amount:+$("#fAmt").value}}); seenSync(); closeSheet(); renderPortfolio(); if(cur&&appEl.classList.contains("on")&&page==="circle")renderPanel(); toast("Balance funded. Receipt saved."); }catch(e){ toast(e.message); } };
}
async function checkout(){
  const b=$("#cPay"); b.disabled=true; b.textContent="Opening Paga...";
  try{ const r=await api("/api/checkout",{body:{amount:+$("#cAmt").value}}); if(r.checkoutUrl) location.href=r.checkoutUrl; else { sheet('<h2>Check your email or SMS</h2><p class="alede">Paga has sent your payment link. Open it, pay, and your balance updates here when the payment is confirmed. It can take a minute.</p><p class="alede" style="margin-top:10px">Not there? Check your spam folder.</p>'); b.disabled=false; b.textContent="Pay with Paga Checkout"; } }
  catch(e){ toast(e.message); b.disabled=false; b.textContent="Pay with Paga Checkout"; }
}
async function fundSheet(need){
  if(CONFIG.topup===undefined){ try{ const c=await (await fetch("/api/config")).json(); if(c&&c.mode){ CONFIG=c; MOCK=c.mode==="mock"; } }catch(e){} }   // the page may have loaded while the server was waking up
  let acc,accErr;
  try{ acc=(await api("/api/account",{body:{}})).account; }catch(e){ accErr=e.message; acc=null; }
  const chk='<label for="cAmt">Amount (₦)</label><input id="cAmt" type="number" inputmode="numeric" value="'+(need||5000)+'"><button class="pill block abtn" id="cPay">Pay with '+PG+'Paga Checkout</button>';
  if(!acc){ return sheet('<h2>Fund your balance</h2><p class="alede">Your Paga account number is not ready ('+esc(accErr)+'). You can still fund with checkout.</p>'+chk+(MOCK||CONFIG.topup?'<label for="fAmt">Test money (sandbox only, no real naira)</label><input id="fAmt" type="number" inputmode="numeric" value="'+(need||5000)+'"><button class="pill outline block abtn" id="fDemo">Add test money</button>':"")+(ME.sol?'<button class="pill outline block abtn" id="fWal">Fund with Solana wallet</button>':"")+'<button class="pill outline block abtn" data-close>Close</button>',()=>{ $("#cPay").onclick=checkout; wireDemo(); if($("#fWal")) $("#fWal").onclick=fundFromWallet; }); }
  sheet('<h2>Fund your balance</h2><p class="alede">'+(need?"You need "+money(need)+" more. ":"")+'Send naira from any bank app to your own '+PG+'Paga account below. It shows in your balance once Paga confirms it.</p>'+
    '<div class="card"><div class="row"><span>Account number</span><b id="fAcc" style="font-size:22px;letter-spacing:1px">'+esc(acc.number)+'</b></div><div class="row" style="margin-top:10px"><span>Bank</span><b>'+esc(acc.bank)+'</b></div><div class="row" style="margin-top:10px"><span>Account name</span><b>'+esc(acc.name)+'</b></div></div>'+
    '<button class="pill block abtn" id="fCopy">Copy account number</button>'+'<p class="alede" style="margin-top:14px">Or pay by card or transfer on Paga Checkout:</p>'+chk+
    (MOCK||CONFIG.topup?'<label for="fAmt">Test money (sandbox only, no real naira)</label><input id="fAmt" type="number" inputmode="numeric" value="'+(need||5000)+'"><button class="pill outline block abtn" id="fDemo">Add test money</button>':"")+
    (ME.sol?'<button class="pill outline block abtn" id="fWal">Fund with Solana wallet</button>':"")+
    '<button class="pill outline block abtn" data-close>Close</button>',
  ()=>{
    $("#cPay").onclick=checkout; if($("#fWal")) $("#fWal").onclick=fundFromWallet;
    $("#fCopy").onclick=()=>{ (navigator.clipboard?navigator.clipboard.writeText(acc.number):Promise.reject()).then(()=>toast("Account number copied"),()=>toast("Long-press the number to copy")); };
    wireDemo();
  });
}
$("#pfFund").onclick=()=>fundSheet();
/* ---------- Solana wallet (Phantom, Solflare, Backpack and others, devnet) ---------- */
const WALLETS=[
  {id:"phantom",name:"Phantom",get:()=>(window.phantom&&window.phantom.solana&&window.phantom.solana.isPhantom)?window.phantom.solana:(window.solana&&window.solana.isPhantom?window.solana:null)},
  {id:"solflare",name:"Solflare",get:()=>(window.solflare&&window.solflare.isSolflare)?window.solflare:null},
  {id:"backpack",name:"Backpack",get:()=>{ const b=window.backpack; return b?(b.solana&&b.solana.connect?b.solana:(b.connect?b:null)):null; }},
  {id:"coinbase",name:"Coinbase Wallet",get:()=>window.coinbaseSolana||null},
  {id:"trust",name:"Trust Wallet",get:()=>(window.trustwallet&&window.trustwallet.solana)||null},
  {id:"brave",name:"Brave Wallet",get:()=>window.braveSolana||null}];
const walletsFound=()=>WALLETS.map(w=>({...w,prov:(()=>{try{return w.get();}catch(e){return null;}})()})).filter(w=>w.prov);
const walletPref=()=>{try{return localStorage.getItem("ajo-wallet")||"";}catch(e){return "";}};
function walletProv(){ const f=walletsFound(); if(!f.length) return null; const p=walletPref(); return (f.find(w=>w.id===p)||f[0]).prov; }
const usd=n=>"$"+Number(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
async function loadUsd(){ const box=$("#pfUsd"); if(!box) return; if(!ME||!ME.sol){ box.style.display="none"; return; } box.style.display="";
  try{ const b=await api("/api/wallet/balances"); $("#pfUsdTot").textContent=usd(b.totalUsd); $("#pfUsdDet").textContent=b.usdc.toFixed(2)+" USDC · "+b.sol.toFixed(3)+" SOL (≈"+usd(b.solUsd)+")"; }
  catch(e){ $("#pfUsdTot").textContent="—"; $("#pfUsdDet").textContent="Could not read the wallet. Tap refresh."; } }
$("#pfUsdRef").onclick=loadUsd;
const SOL_LOGO='<svg class="tk" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="slg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#9945FF"/><stop offset="1" stop-color="#14F195"/></linearGradient></defs><circle cx="20" cy="20" r="20" fill="#0d0d12"/><path d="M11 25.2c.2-.2.5-.3.8-.3h18.4c.5 0 .8.6.4 1l-3.2 3.2c-.2.2-.5.3-.8.3H8.2c-.5 0-.8-.6-.4-1zM11 10.8c.2-.2.5-.3.8-.3h18.4c.5 0 .8.6.4 1l-3.2 3.2c-.2.2-.5.3-.8.3H8.2c-.5 0-.8-.6-.4-1zM27.800 17.900c-.2-.2-.5-.3-.8-.3H8.600c-.5 0-.8.6-.4 1l3.200 3.200c.2.2.5.3.8.3h18.400c.5 0 .8-.6.4-1z" fill="url(#slg)"/></svg>';
const USDC_LOGO='<svg class="tk" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#2775CA"/><path d="M20.600 28.600v-1.800c2.200-.3 3.600-1.500 3.600-3.300 0-2.200-1.700-2.900-4-3.500-1.500-.4-2-.7-2-1.400 0-.6.600-1.100 1.600-1.100 1.100 0 1.800.4 2.200 1.300l1.900-.9c-.6-1.200-1.700-2-3.200-2.200v-1.700h-1.900v1.700c-2 .3-3.300 1.600-3.300 3.200 0 2.100 1.600 2.800 3.900 3.400 1.700.5 2.100.8 2.100 1.500 0 .7-.7 1.200-1.800 1.200-1.300 0-2.200-.6-2.600-1.700l-2 .9c.6 1.500 1.800 2.300 3.500 2.600v1.800z" fill="#fff"/><path d="M12.200 20c0-3.700 2.400-6.900 5.800-8v-2.100c-4.500 1.200-7.800 5.200-7.800 10.100s3.300 8.900 7.800 10.100V28c-3.400-1.100-5.800-4.300-5.800-8zm15.600 0c0 3.700-2.400 6.900-5.800 8v2.100c4.500-1.200 7.800-5.200 7.800-10.100s-3.300-8.900-7.800-10.100V12c3.400 1.100 5.800 4.300 5.800 8z" fill="#fff"/></svg>';
const TOK={SOL:{logo:SOL_LOGO,name:"SOL"},USDC:{logo:USDC_LOGO,name:"USDC"}};
// Send SOL or USDC (devnet) from the connected wallet to AjoLabs. The server checks it on Solana and adds the naira to your balance.
async function solPay(cfg,token,amount,status,provIn){
  const prov=provIn||walletProv(); if(!prov) throw new Error("Open AjoLabs in your Solana wallet's browser (Phantom, Solflare, Backpack...) to pay.");
  if(!ME.sol) throw new Error("Connect your Solana wallet first (Portfolio > Connect Solana wallet).");
  status("Approve in your wallet...");
  const W=await import("https://esm.sh/@solana/web3.js@1.95.3");
  const from=provIn?provIn.publicKey:(await prov.connect(),prov.publicKey||(await prov.connect()).publicKey);
  if(from.toString()!==ME.sol.address) throw new Error("Use the wallet you connected: "+ME.sol.address.slice(0,4)+"..."+ME.sol.address.slice(-4));
  const conn=new W.Connection("https://api.devnet.solana.com","confirmed"), tx=new W.Transaction(), to=new W.PublicKey(cfg.treasury);
  if(token==="USDC"){
    const T=await import("https://esm.sh/@solana/spl-token@0.4.8?deps=@solana/web3.js@1.95.3");
    const mint=new W.PublicKey(cfg.usdcMint), src=T.getAssociatedTokenAddressSync(mint,from), dst=T.getAssociatedTokenAddressSync(mint,to,true);
    tx.add(T.createAssociatedTokenAccountIdempotentInstruction(from,dst,to,mint), T.createTransferCheckedInstruction(src,mint,dst,from,Math.round(amount*1e6),6));
  } else tx.add(W.SystemProgram.transfer({fromPubkey:from,toPubkey:to,lamports:Math.round(amount*1e9)}));
  tx.feePayer=from; tx.recentBlockhash=(await conn.getLatestBlockhash()).blockhash;
  let signature;
  if(prov.signTransaction){ const signed=await prov.signTransaction(tx); signature=await conn.sendRawTransaction(signed.serialize(),{skipPreflight:false}); }
  else { const sent=await prov.signAndSendTransaction(tx); signature=sent.signature||sent; }
  status("Confirming on Solana...");
  for(let i=0;i<30;i++){ const r=await api("/api/wallet/fund",{body:{signature}}); if(!r.pending){ ME=r.me; return r.naira; } await new Promise(z=>setTimeout(z,2000)); }
  throw new Error("Still confirming. Check your balance in a minute.");
}
const solErr=e=>/reject|denied|cancel/i.test(e.message||"")?"Wallet request cancelled":(/insufficient|0x1|debit an account|could not find account|invalid account/i.test(e.message||"")?"Not enough devnet funds in this wallet. Free test SOL: faucet.solana.com. Free test USDC: faucet.circle.com (choose Solana Devnet).":(e.message||"Wallet payment failed"));
// The sign-up wallet signs inside AjoLabs; a wallet connected from Phantom and others signs in its own app.
function fundFromWallet(){ if(ME.emb&&(!ME.sol||ME.sol.address===ME.emb.address)) embFund(); else walletFundSheet(); }
async function walletFundSheet(provIn){
  if(provIn&&provIn.type==='click') provIn=null;
  let cfg; try{ cfg=await api("/api/wallet/config"); }catch(e){ return toast(e.message); }
  if(!cfg.treasury) return toast("Wallet payments are not switched on yet");
  let tok="USDC"; const rate=t=>t==="USDC"?cfg.ngnPerUsd:cfg.solUsd*cfg.ngnPerUsd;
  sheet('<h2>Fund with wallet</h2><p class="alede">Send devnet test money from your connected wallet. It becomes naira in your balance at a fixed demo rate.</p><div class="toks" id="sTok"><button data-t="USDC" aria-pressed="true">'+USDC_LOGO+'<span>USDC</span></button><button data-t="SOL" aria-pressed="false">'+SOL_LOGO+'<span>SOL</span></button></div><label for="sAmt" id="sLbl">Amount (USDC)</label><input id="sAmt" type="number" inputmode="decimal" step="0.01" value="5"><p class="muted" id="sEst" style="font-size:13px;margin:6px 0 0"></p><div id="sErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="sGo">Pay from my wallet</button><button class="pill outline block abtn" data-close>Cancel</button>',()=>{
    const est=()=>{ $("#sLbl").textContent="Amount ("+tok+")"; $("#sEst").textContent="1 "+tok+" = "+money(rate(tok))+" (demo rate). You will get about "+money(Math.floor((+$("#sAmt").value||0)*rate(tok))); }; est(); $("#sAmt").oninput=est;
    $$("#sTok button").forEach(b=>b.onclick=()=>{ tok=b.dataset.t; $$("#sTok button").forEach(x=>x.setAttribute("aria-pressed",x===b)); $("#sAmt").value=tok==="USDC"?5:0.1; est(); });
    $("#sGo").onclick=async()=>{ const b=$("#sGo"), err=$("#sErr"); err.textContent=""; const amt=+$("#sAmt").value; if(!(amt>0)) return err.textContent="Enter an amount";
      b.disabled=true;
      try{ const n=await solPay(cfg,tok,amt,t=>b.textContent=t,provIn); closeSheet(); renderPortfolio(); seenSync(); toast(money(n)+" added from your wallet"); }
      catch(e){ err.textContent=solErr(e); b.disabled=false; b.textContent="Pay from my wallet"; } }; });
}
async function embFund(){
  try{
    const w=Auth.embW; if(!w||!ME.emb) throw new Error("Wallet is not ready yet. Sign in again.");
    if(ME.sol&&ME.sol.address!==ME.emb.address) throw new Error("Disconnect your other wallet first (Portfolio > wallet).");
    const W=await import("https://esm.sh/@solana/web3.js@1.95.3"), pk=new W.PublicKey(ME.emb.address);
    if(!ME.sol){
      const message="AjoLabs: link wallet "+ME.emb.address+" to my account at "+Date.now();
      const sig=await w.signMessage(new TextEncoder().encode(message));
      let bin=""; new Uint8Array(sig.signature||sig).forEach(b=>bin+=String.fromCharCode(b));
      ME=await api("/api/wallet",{body:{address:ME.emb.address,message,signature:btoa(bin)}});
    }
    const conn=new W.Connection("https://api.devnet.solana.com","confirmed");
    const prov={publicKey:pk,signTransaction:w.signTransaction?(tx=>w.signTransaction(tx)):null,
      signAndSendTransaction:async tx=>({signature:await w.sendTransaction(tx,conn)})};
    if(!prov.signTransaction) delete prov.signTransaction;
    walletFundSheet(prov);
  }catch(e){ toast(solErr(e)); }
}

/* ---------- send from my wallet to any Solana address (devnet, amounts in dollars) ---------- */
const WOUT_MAX=500;   // dollars per send, devnet test coins
async function walletSigner(){
  const W=await import("https://esm.sh/@solana/web3.js@1.95.3"), conn=new W.Connection("https://api.devnet.solana.com","confirmed");
  if(ME.emb&&ME.sol&&ME.sol.address===ME.emb.address&&Auth.embW){
    const w=Auth.embW, pk=new W.PublicKey(ME.emb.address);
    return {W,conn,pk,sign:async tx=>{ if(w.signTransaction){ const signed=await w.signTransaction(tx); return conn.sendRawTransaction(signed.serialize(),{skipPreflight:false}); } return w.sendTransaction(tx,conn); }};
  }
  const prov=walletProv(); if(!prov) throw new Error("Open AjoLabs in your Solana wallet's browser (Phantom, Solflare, Backpack...) to send from it.");
  const r=await prov.connect(); const pk=new W.PublicKey((r&&r.publicKey?r.publicKey:prov.publicKey).toString());
  if(ME.sol&&pk.toString()!==ME.sol.address) throw new Error("Use the wallet you connected: "+ME.sol.address.slice(0,4)+"..."+ME.sol.address.slice(-4));
  return {W,conn,pk,sign:async tx=>{ if(prov.signTransaction){ const signed=await prov.signTransaction(tx); return conn.sendRawTransaction(signed.serialize(),{skipPreflight:false}); } const sent=await prov.signAndSendTransaction(tx); return sent.signature||sent; }};
}
async function walletOutSheet(){
  if(!ME.sol) return toast("Connect or set up your wallet first (Settings)");
  let cfg; try{ cfg=await api("/api/wallet/config"); }catch(e){ cfg={solUsd:150,ngnPerUsd:1500}; }
  let tok="USDC";
  sheet('<h2>Send from my wallet</h2><p class="alede">Send devnet test coins from your wallet to any Solana address. Amounts are in dollars. It cannot be undone, so check the address.</p><div class="themeseg" id="woTok" style="margin-bottom:12px"><button data-t="USDC" aria-pressed="true">USDC</button><button data-t="SOL" aria-pressed="false">SOL</button></div><label for="woAddr">Receiving address</label><input id="woAddr" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Paste Solana address"><label for="woAmt">Amount ($)</label><input id="woAmt" type="number" inputmode="decimal" step="0.01" placeholder="0.00"><div class="alede" id="woEst" style="margin-top:6px"></div><div id="woErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="woGo">Continue</button><button class="pill outline block abtn" data-close>Cancel</button>',()=>{
    const est=()=>{ const u=+$("#woAmt").value||0; $("#woEst").textContent=u?(tok==="USDC"?u.toFixed(2)+" USDC":(u/cfg.solUsd).toFixed(4)+" SOL")+" will be sent. Max $"+WOUT_MAX+" per send.":"Max $"+WOUT_MAX+" per send. Test coins, no real value."; }; est(); $("#woAmt").oninput=est;
    $$("#woTok button").forEach(b=>b.onclick=()=>{ tok=b.dataset.t; $$("#woTok button").forEach(x=>x.setAttribute("aria-pressed",x===b)); est(); });
    $("#woGo").onclick=async()=>{ const err=$("#woErr"); err.textContent=""; const addr=$("#woAddr").value.trim(), usd=+$("#woAmt").value;
      if(!(usd>=0.01)) return err.textContent="Enter an amount"; if(usd>WOUT_MAX) return err.textContent="The most you can send at once is $"+WOUT_MAX;
      let W; try{ W=await import("https://esm.sh/@solana/web3.js@1.95.3"); const pk=new W.PublicKey(addr); if(!W.PublicKey.isOnCurve(pk.toBytes())) throw 0; }catch(e){ return err.textContent="That is not a valid wallet address"; }
      if(ME.sol&&addr===ME.sol.address) return err.textContent="That is your own wallet address";
      sheet('<h2>Check before sending</h2><div class="card"><div class="row"><span>Send</span><b>'+(tok==="USDC"?usd.toFixed(2)+' USDC':(usd/cfg.solUsd).toFixed(4)+' SOL')+' ($'+usd.toFixed(2)+')</b></div><div class="row" style="margin-top:8px"><span>To</span><b style="font-size:12px;word-break:break-all;text-align:right">'+esc(addr)+'</b></div></div><p class="alede" style="color:var(--bad)">If the address is wrong, the coins are lost. This is devnet test money.</p><div id="woErr2" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="woSend">Send now</button><button class="pill outline block abtn" data-close>Cancel</button>',()=>{
        $("#woSend").onclick=async()=>{ const b=$("#woSend"); b.disabled=true; b.textContent="Approve and send..."; try{
          const S=await walletSigner(), W2=S.W, from=S.pk, to=new W2.PublicKey(addr), tx=new W2.Transaction();
          if(tok==="USDC"){ const T=await import("https://esm.sh/@solana/spl-token@0.4.8?deps=@solana/web3.js@1.95.3"), mint=new W2.PublicKey(cfg.usdcMint), src=T.getAssociatedTokenAddressSync(mint,from), dst=T.getAssociatedTokenAddressSync(mint,to,false);
            tx.add(T.createAssociatedTokenAccountIdempotentInstruction(from,dst,to,mint), T.createTransferCheckedInstruction(src,mint,dst,from,Math.round(usd*1e6),6)); }
          else tx.add(W2.SystemProgram.transfer({fromPubkey:from,toPubkey:to,lamports:Math.round(usd/cfg.solUsd*1e9)}));
          tx.feePayer=from; tx.recentBlockhash=(await S.conn.getLatestBlockhash()).blockhash;
          const sig=await S.sign(tx);
          sheet('<div class="wdview">'+BADGE+'<h3>Sent</h3><p>$'+usd.toFixed(2)+' is on its way. <a href="https://explorer.solana.com/tx/'+encodeURIComponent(sig)+'?cluster=devnet" target="_blank" rel="noopener" style="color:var(--mint)">See it on Solana</a></p><button class="pill block abtn wdok" id="woDone">Done</button></div>',()=>{ $("#woDone").onclick=closeSheet; loadUsd(); });
          try{ for(let i=0;i<20;i++){ const r=await api("/api/wallet/sent",{body:{signature:sig}}); if(!r.pending){ ME=r; renderPortfolio(); seenSync(); break; } await new Promise(z=>setTimeout(z,2000)); } }catch(e){}
        }catch(e){ $("#woErr2").textContent=solErr(e); b.disabled=false; b.textContent="Send now"; } };
      });
    }; });
}
$("#pfUsdOut").onclick=walletOutSheet;

/* ---------- export the sign-up wallet key (Privy shows it to the user, we never see it) ---------- */
$("#pfExport").onclick=()=>{
  if(!(ME&&ME.emb)) return toast("Your sign-up wallet is not ready yet. Sign in again.");
  sheet('<h2>Export wallet key</h2><p class="alede" style="color:var(--bad)"><b>Anyone with this key can take everything in the wallet.</b> Never share it or type it into a website. AjoLabs cannot see it and cannot get it back for you.</p><p class="alede">Use it only to import this wallet into Phantom or another wallet app. We will email you a code first.</p><button class="pill block abtn" id="exGo">I understand, continue</button><button class="pill outline block abtn" data-close>Cancel</button>',()=>{
    $("#exGo").onclick=async()=>{ const code=await askOtp("export"); if(!code) return;
      try{ await api("/api/otp/check",{body:{purpose:"export",code}}); const fn=Auth.exportFn||(Auth.embW&&Auth.embW.export?Auth.embW.export.bind(Auth.embW):null); if(!fn) throw new Error("Export is not available right now. Sign in again and retry."); closeSheet(); await fn(); }
      catch(e){ toast(e.message||"Could not export"); } }; });
};
function renderTag(){ const b=$("#pfTag"); if(!b||!ME) return;
  b.innerHTML=ME.tag?'<div class="ph"><div><h4>@'+esc(ME.tag)+'</h4><p>Your AjoLabs tag. Friends can send you money with it.</p></div><button class="pill" id="tagSend">Send</button></div>'
    :'<div class="ph"><div><h4>Claim your tag</h4><p>Pick a name like @finn. You can only pick once.</p></div><button class="pill" id="tagClaim">Claim</button></div>';
  if($("#tagClaim")) $("#tagClaim").onclick=tagSheet; if($("#tagSend")) $("#tagSend").onclick=sendSheet; }
function tagSheet(){
  sheet('<h2>Claim your tag</h2><p class="alede">3 to 15 letters, numbers or underscore. It cannot be changed later.</p><label for="tgIn">Tag</label><input id="tgIn" maxlength="16" autocapitalize="none" autocomplete="off" placeholder="@yourname"><div id="tgErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="tgGo">Claim tag</button><button class="pill outline block abtn" data-close>Cancel</button>',
  ()=>{ $("#tgGo").onclick=async()=>{ const b=$("#tgGo"); b.disabled=true; try{ ME=await api("/api/tag",{body:{tag:$("#tgIn").value}}); closeSheet(); renderTag(); toast("Your tag is @"+ME.tag); }catch(e){ $("#tgErr").textContent=e.message; b.disabled=false; } }; });
}
function sendSheet(){
  const S=ME.send||{bps:25,min:10,max:100,minAmt:10}; let found=null;
  const fee=n=>Math.min(S.max,Math.max(S.min,Math.round(n*S.bps/10000)));
  sheet('<h2>Send money</h2><p class="alede">Send from your balance to anyone with a tag. It arrives at once and cannot be undone.</p><label for="sdTag">Their tag</label><input id="sdTag" maxlength="16" autocapitalize="none" autocomplete="off" placeholder="@tag"><div id="sdWho" style="font-size:14px;margin-top:6px;min-height:20px"></div><label for="sdAmt">Amount (₦)</label><input id="sdAmt" inputmode="numeric" placeholder="0"><div id="sdFee" class="alede" style="margin-top:6px"></div><div id="sdErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="sdGo">Send</button><button class="pill outline block abtn" data-close>Cancel</button>',
  ()=>{ const upd=()=>{ const n=+($("#sdAmt").value.replace(/[^\d]/g,""))||0; $("#sdFee").textContent=n?("Fee "+money(fee(n))+". Total "+money(n+fee(n))+" from your balance."):"Small fee: "+(S.bps/100)+"% (min "+money(S.min)+", max "+money(S.max)+")."; }; upd(); $("#sdAmt").oninput=upd;
    let tm; $("#sdTag").oninput=()=>{ found=null; clearTimeout(tm); const v=$("#sdTag").value.trim(); $("#sdWho").textContent=""; if(v.replace("@","").length<3) return; tm=setTimeout(async()=>{ try{ found=await api("/api/tag/lookup?q="+encodeURIComponent(v)); $("#sdWho").innerHTML='<span style="color:var(--mint)">&#10003;</span> '+esc(found.name)+" (@"+esc(found.tag)+")"; }catch(e){ $("#sdWho").textContent=e.message; } },350); };
    const key="s"+Date.now()+Math.random().toString(36).slice(2,6);
    $("#sdGo").onclick=async()=>{ const b=$("#sdGo"), n=+($("#sdAmt").value.replace(/[^\d]/g,""))||0; $("#sdErr").textContent=""; if(!found) return $("#sdErr").textContent="Enter a tag that exists"; if(n<S.minAmt) return $("#sdErr").textContent="Minimum is "+money(S.minAmt);
      b.disabled=true; b.textContent="Sending...";
      try{ let otp; if(n>(S.otpAbove||5000)){ otp=await askOtp("send"); if(!otp){ b.disabled=false; b.textContent="Send"; return; } } const r=await api("/api/send",{body:{tag:found.tag,amount:n,key,otp}}); ME=r.me; closeSheet(); renderPortfolio(); seenSync(); toast(money(n)+" sent to @"+found.tag); }catch(e){ $("#sdErr").textContent=e.message; b.disabled=false; b.textContent="Send"; } }; });
}
function renderEmb(){ renderTag(); const b=$("#pfEmb"); if(!b||!ME) return; const a=ME.emb&&ME.emb.address; b.innerHTML=a?'<div class="ph"><div><h4>Your Solana wallet</h4><p>Devnet, test coins only. '+esc(a.slice(0,6))+"..."+esc(a.slice(-6))+'</p><p id="embBal">Checking balance...</p></div><div style="display:flex;gap:6px;flex-direction:column"><button class="pill outline" id="embCopy">Copy</button><button class="pill" id="embFund">Add to naira</button></div></div>':'<div class="ph"><div><h4>Your Solana wallet</h4><p>Setting it up. It shows here after you sign in again.</p></div></div>';
  if(a) api("/api/emb/balance").then(r=>{ const e=$("#embBal"); if(e) e.textContent=(+r.sol.toFixed(4))+" SOL · "+(+r.usdc.toFixed(2))+" USDC"; }).catch(()=>{ const e=$("#embBal"); if(e) e.textContent="Balance unavailable"; });
  const f=$("#embFund"); if(f) f.onclick=embFund;
  const c=$("#embCopy"); if(c) c.onclick=()=>{ (navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(a):Promise.reject()).then(()=>toast("Address copied"),()=>toast(a)); }; }
function renderWallet(){ renderEmb(); const t=$("#pfWalletTxt"); if(!t||!ME) return; const w=ME.sol; if(w){ if(!renderWallet.done||renderWallet.done!==w.address){ renderWallet.done=w.address; loadUsd(); } } else { renderWallet.done=null; loadUsd(); }
  t.innerHTML=w?'<span style="color:var(--mint)">&#9679;</span> '+esc(w.address.slice(0,4))+"..."+esc(w.address.slice(-4))+' · devnet':"Connect Solana wallet"; }
$("#pfWallet").onclick=async()=>{
  if(ME&&ME.sol){ return sheet('<h2>Solana wallet</h2><p class="alede">Connected on <b>devnet</b> (test network).</p><div class="card"><div class="row"><span>Address</span><b style="font-size:12px;word-break:break-all;text-align:right">'+esc(ME.sol.address)+'</b></div></div><button class="pill outline block abtn" id="wOff">Disconnect wallet</button><button class="pill block abtn" data-close>Close</button>',()=>{ $("#wOff").onclick=async()=>{ try{ ME=await api("/api/wallet",{body:{unlink:true}}); closeSheet(); renderPortfolio(); toast("Wallet disconnected"); }catch(e){ toast(e.message); } }; }); }
  const found=walletsFound();
  if(!found.length){ const here=encodeURIComponent(location.origin); return sheet('<h2>Connect a Solana wallet</h2><p class="alede">No wallet found in this browser. Open AjoLabs inside your wallet app browser, for example Phantom or Solflare. Backpack, Coinbase Wallet and Trust Wallet work too.</p><a class="pill block abtn" style="text-align:center;text-decoration:none" href="https://phantom.app/ul/browse/'+here+'?ref='+here+'">Open in Phantom</a><a class="pill outline block abtn" style="text-align:center;text-decoration:none" href="https://solflare.com/ul/v1/browse/'+here+'?ref='+here+'">Open in Solflare</a><button class="pill outline block abtn" data-close>Close</button>'); }
  if(found.length===1) return connectWallet(found[0]);
  sheet('<h2>Choose your wallet</h2><p class="alede">More than one Solana wallet is installed here.</p>'+found.map(w=>'<button class="pill outline block abtn" data-w="'+w.id+'">'+esc(w.name)+'</button>').join("")+'<button class="pill outline block abtn" data-close>Cancel</button>',()=>{ $$("[data-w]").forEach(b=>b.onclick=()=>connectWallet(found.find(w=>w.id===b.dataset.w))); });
};
async function connectWallet(w){
  const prov=w.prov;
  try{
    const r=await prov.connect(); const address=(r&&r.publicKey?r.publicKey:prov.publicKey).toString();
    const message="AjoLabs: link wallet "+address+" to my account at "+Date.now();
    const sig=await prov.signMessage(new TextEncoder().encode(message),"utf8");
    let bin=""; new Uint8Array(sig.signature||sig).forEach(b=>bin+=String.fromCharCode(b));
    ME=await api("/api/wallet",{body:{address,message,signature:btoa(bin)}}); try{localStorage.setItem("ajo-wallet",w.id);}catch(e){} closeSheet(); renderPortfolio(); seenSync(); toast(w.name+" connected (devnet)");
  }catch(e){ toast(/reject|denied|cancel/i.test(e.message||"")?"Wallet request cancelled":(e.message||"Could not connect wallet")); }
}
function renderMandate(){ const b=$("#pfMandate"),t=$("#pfMandateTxt"); if(!b||!ME) return; const m=ME.mandate;
  t.innerHTML=!m?PG+"Connect bank (direct debit)":m.status==="APPROVED"?PG+"Direct debit on"+(m.bank?" · "+esc(m.bank):""):m.status==="REJECTED"?PG+"Bank declined. Try again":PG+"Waiting for your bank...";
  b.disabled=!!(m&&m.status==="APPROVED"); }
$("#pfMandate").onclick=async()=>{ const m=ME&&ME.mandate; if(m&&m.status==="APPROVED") return;
  const otp=await askOtp("mandate"); if(!otp) return;
  try{ const r=await api("/api/mandate",{body:{otp}}); if(r.checkoutUrl) location.href=r.checkoutUrl; }catch(e){ toast(e.message); } };
function pay(kind){
  const c=cur,me=c.members.find(m=>m.you),what=kind==="deposit"?"Deposit":"Round "+c.round+" payment";
  if(ME.wallet<c.amount) return fundSheet(c.amount-ME.wallet);
  sheet('<h2>Pay from your balance</h2><p class="alede">Your balance pays this. No checkout needed.</p><div class="card"><div class="row"><span>'+what+'</span><b>'+money(c.amount)+'</b></div><div class="row" style="margin-top:10px"><span>To</span><b>'+esc(c.name)+'</b></div><div class="row" style="margin-top:10px"><span>Your balance</span><b>'+money(ME.wallet)+' → '+money(ME.wallet-c.amount)+'</b></div></div><button class="pill block abtn" id="pgOk">Pay '+money(c.amount)+'</button><button class="pill outline block abtn" data-close>Cancel</button>',
    ()=>{ $("#pgOk").onclick=async()=>{ const b=$("#pgOk"); b.disabled=true; try{ await api("/api/circles/"+c.id+"/"+(kind==="deposit"?"deposit":"pay")+"/"+me.id,{body:{}}); closeSheet(); await refresh(); seenSync(); renderCircle(); toast("Paid. Receipt saved."); }catch(e){ toast(e.message); b.disabled=false; } }; });
}

/* ---------- boot ---------- */
let PRIVY_STARTED=false;
function bootPrivy(id){ if(PRIVY_STARTED||!id) return; PRIVY_STARTED=true; startPrivy(id).catch(()=>{ PRIVY_STARTED=false; hideSplash(); showWelcome(); werr("Sign-in could not load. Check your connection and refresh."); }); }
(async function(){
  let cached={}; try{ cached=JSON.parse(localStorage.getItem("ajo_cfg")||"{}"); }catch(e){}
  if(window.__PRIVY) cached={privyAppId:window.__PRIVY};
  if(cached.privyAppId){ CONFIG=cached; bootPrivy(cached.privyAppId); if(SESSION()) showSplash(); else showWelcome(); }   // start sign-in right away, before the server answers
  try{ const c=await (await fetch("/api/config")).json(); CONFIG=c; try{ localStorage.setItem("ajo_cfg",JSON.stringify({privyAppId:c.privyAppId})); }catch(e){} }catch(e){ if(!CONFIG.privyAppId) CONFIG={demoLogin:true}; }
  MOCK=CONFIG.mode==="mock";
  renderSum();
  if(CONFIG.privyAppId){ bootPrivy(CONFIG.privyAppId); if(!cached.privyAppId){ if(SESSION()) showSplash(); else showWelcome(); } }
  else { $("#wDemo").style.display="block"; if(demoToken()) await enter(); else showWelcome(); }
})();

/* ---------- light / dark / auto ---------- */
function themePref(){ try{ return localStorage.getItem("ajo-theme")||"dark"; }catch(e){ return "dark"; } }
function applyTheme(){
  const p=themePref(), d=p==="auto"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):p;
  document.documentElement.setAttribute("data-theme",d);
  const m=document.querySelector('meta[name="theme-color"]'); if(m) m.content=d==="light"?"#F4F6F5":"#111316";
}
function setTheme(t){ try{ localStorage.setItem("ajo-theme",t); }catch(e){} applyTheme(); }
try{ matchMedia("(prefers-color-scheme: light)").addEventListener("change",()=>{ if(themePref()==="auto") applyTheme(); }); }catch(e){}
applyTheme();

/* ---------- Portfolio home: greeting, active circle, tiles, proof strip ---------- */
function renderHome(){
  const hr=new Date(new Date().toLocaleString("en-US",{timeZone:"Africa/Lagos"})).getHours();
  const first=(ME.name||"").trim().split(/\s+/)[0];
  $("#helloSub").textContent=(hr<12?"Good morning":hr<17?"Good afternoon":"Good evening")+(first?", "+first:"");
  const mine=circles.filter(c=>c.members.some(m=>m.you));
  const act=mine.find(c=>c.status==="active")||mine.find(c=>c.status==="deposits")||mine.find(c=>c.status==="filling");
  $("#helloH").textContent=act&&act.status==="active"?"Your circles are on track.":mine.length?"Your circle is getting ready.":"Start saving together.";
  const el=$("#activeCard");
  if(!act){ el.innerHTML=""; }
  else{
    const N=act.maxMembers, cur=act.status==="active"?act.round:0;
    const tag=act.status==="active"?"Round "+act.round+" of "+N:act.status==="deposits"?"Deposits":"Filling up";
    const bars=Array.from({length:N},(_,i)=>'<i class="'+(i<cur-1?"done":i===cur-1?"now":"")+'"></i>').join("");
    const me=act.members.find(m=>m.you);
    const line=act.status==="active"?'<span>Next payout: <b>'+esc(act.receiver||"")+'</b></span><span><b>'+money(act.receiverNet||0)+'</b></span>':'<span>'+act.members.length+' of '+N+' members joined</span><span><b>'+money(act.amount)+'</b> each round</span>';
    el.innerHTML='<div class="pcard activec" data-circle="'+act.id+'" role="button" tabindex="0"><div class="acTop"><div><small>Active circle'+(act.goal&&GOAL_LABEL[act.goal]?" · "+GOAL_LABEL[act.goal]:"")+'</small><h4>'+esc(act.name)+'</h4></div><span class="acTag">'+tag+'</span></div><div class="acBars" style="grid-template-columns:repeat('+N+',minmax(0,1fr))">'+bars+'</div><div class="acLine">'+line+'</div><button class="pill block mintbtn" data-circle="'+act.id+'">Open circle</button></div>';
  }
  const aj=ME.ajo||{score:null,level:"New"};
  $("#tileScoreN").textContent=aj.score==null?"New":aj.score; $("#tileScoreL").textContent=aj.score==null?"Ajo Score":aj.level;
  let tot=0,ok=0; for(const c of mine){ if(c.proof){ tot+=c.proof.total; ok+=c.proof.confirmed; } }
  const ps=$("#proofStrip"); ps.hidden=!tot; if(tot) ps.innerHTML='<span class="dot"></span><span>'+tot+' record'+(tot===1?"":"s")+' saved on Solana. '+(ok===tot?"All confirmed.":ok+" confirmed.")+'</span>';
}
$("#tileRc").onclick=()=>{ const e=$("#rcBody"); if(e) e.scrollIntoView({behavior:"smooth",block:"center"}); };
$("#tileScore").onclick=()=>{ const e=$("#recScore"); if(e) e.scrollIntoView({behavior:"smooth",block:"center"}); };
$("#activeCard").addEventListener("click",e=>{ const r=e.target.closest("[data-circle]"); if(r) openCircle(r.dataset.circle); });

/* ---------- chat connector: a private link that lets Claude read your circles (read only) ---------- */
function connectorSheet(){
  const on=!!ME.connector;
  sheet('<h2>Chat connector</h2><p class="alede">Make a private link, add it to Claude as a custom connector, then ask things like "who gets paid next in my circle?". It can read your circles and prepare a payment, but it can never pay. You approve every payment yourself here in AjoLabs.</p>'+
    '<div id="cnOut"></div><button class="pill block abtn" id="cnMake">'+(on?"Make a new link":"Make my link")+'</button>'+(on?'<button class="pill outline block abtn" id="cnOff">Turn off</button>':'')+'<button class="pill outline block abtn" data-close>Close</button>',
  ()=>{
    $("#cnMake").onclick=async()=>{ try{ const r=await api("/api/connector",{body:{}}); ME.connector=true; const url=location.origin+"/mcp/"+r.token;
      $("#cnOut").innerHTML='<div class="card"><div style="font-size:13px;color:var(--soft);margin-bottom:8px">Your private link. It is shown once. Anyone with it can read your circles, so keep it to yourself.</div><div id="cnUrl" style="word-break:break-all;font-size:13px;user-select:all">'+esc(url)+'</div></div><button class="pill block abtn" id="cnCopy">Copy link</button>';
      $("#cnCopy").onclick=()=>{ (navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(url):Promise.reject()).then(()=>toast("Link copied"),()=>toast("Press and hold the link to copy it")); };
      $("#cnMake").style.display="none"; renderPortfolio(); }catch(e){ toast(e.message); } };
    if($("#cnOff")) $("#cnOff").onclick=async()=>{ try{ await api("/api/connector",{body:{revoke:true}}); ME.connector=false; closeSheet(); renderPortfolio(); toast("Connector turned off"); }catch(e){ toast(e.message); } };
  });
}

/* ---------- approve a payment that Claude prepared ---------- */
async function approveSheet(id){
  let d; try{ d=await api("/api/approve/"+encodeURIComponent(id)); }catch(e){ return sheet('<div class="wdview"><h3>Cannot open this payment</h3><p>'+esc(e.message)+'</p><button class="pill block abtn" data-close>Close</button></div>'); }
  const what=d.kind==="deposit"?"Deposit":"Round payment", short=d.balance<d.amount;
  sheet('<h2>Approve this payment</h2><p class="alede">Claude prepared this for you. Nothing is paid until you tap Approve.</p><div class="card"><div class="row"><span>'+what+'</span><b>'+money(d.amount)+'</b></div><div class="row" style="margin-top:10px"><span>Circle</span><b>'+esc(d.circle)+'</b></div><div class="row" style="margin-top:10px"><span>Your balance</span><b>'+money(d.balance)+'</b></div></div>'+
    (short?'<p class="muted" style="margin-top:10px">Your balance is short by '+money(d.amount-d.balance)+'. Fund it first, then ask Claude again.</p>':'')+
    '<div id="apErr" style="color:var(--bad);font-size:14px;margin-top:10px"></div><button class="pill block abtn" id="apOk" '+(short?"disabled":"")+'>Approve and pay '+money(d.amount)+'</button><div class="orline"><span>or pay in Solana</span></div><div class="toks big" id="apTok"><button data-t="USDC">'+USDC_LOGO+'<span>Pay with USDC</span></button><button data-t="SOL">'+SOL_LOGO+'<span>Pay with SOL</span></button></div><p class="muted" style="font-size:12px;margin:8px 0 0">Devnet test money from your connected wallet. Demo rate: 1 USDC = '+money(1500)+'.</p><button class="pill outline block abtn" data-close>Cancel</button>',
  ()=>{
    $$("#apTok button").forEach(bt=>bt.onclick=async()=>{ const err=$("#apErr"); err.textContent=""; const t=bt.dataset.t; $$("#apTok button").forEach(x=>x.disabled=true);
      try{ const cfg=await api("/api/wallet/config"); if(!cfg.treasury) throw new Error("Wallet payments are not switched on yet");
        const need=d.amount, per=t==="USDC"?cfg.ngnPerUsd:cfg.solUsd*cfg.ngnPerUsd, units=t==="USDC"?Math.ceil(need/per*100)/100:Math.ceil(need/per*1e4)/1e4;
        await solPay(cfg,t,units,s=>{ bt.querySelector("span").textContent=s; });
        bt.querySelector("span").textContent="Paying the circle..."; ME=await api("/api/approve/"+encodeURIComponent(id),{body:{}}); await refresh(); seenSync(); renderPortfolio();
        sheet('<div class="wdview">'+BADGE+'<h3>Paid with '+t+'</h3><p>'+money(d.amount)+' sent to '+esc(d.circle)+'. Your receipt is saved.</p><button class="pill block abtn wdok" id="apDone2">Nice one!</button></div>',()=>{ $("#apDone2").onclick=closeSheet; });
      }catch(e){ err.textContent=solErr(e); $$("#apTok button").forEach(x=>x.disabled=false); bt.querySelector("span").textContent="Pay with "+t; } }); $("#apOk").onclick=async()=>{ const b=$("#apOk"); b.disabled=true; b.textContent="Paying..."; try{ ME=await api("/api/approve/"+encodeURIComponent(id),{body:{}}); await refresh(); seenSync(); renderPortfolio();
      sheet('<div class="wdview">'+BADGE+'<h3>Paid</h3><p>'+money(d.amount)+' sent to '+esc(d.circle)+'. Your receipt is saved.</p><button class="pill block abtn wdok" id="apDone">Nice one!</button></div>',()=>{ $("#apDone").onclick=closeSheet; });
    }catch(e){ $("#apErr").textContent=e.message; b.disabled=false; b.textContent="Approve and pay "+money(d.amount); } }; });
}
