// Owner dashboard. Shown only when the server says this account is an admin.
(function(){
  const N=n=>"₦"+Number(n||0).toLocaleString("en-NG"), T=t=>new Date(t).toLocaleString("en-NG",{timeZone:"Africa/Lagos",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
  const css='#adm{position:fixed;inset:0;z-index:90;background:var(--bg);color:var(--text);overflow:auto;padding:max(16px,env(safe-area-inset-top)) 16px 40px;display:none}#adm.on{display:block}#adm .in{max-width:900px;margin:0 auto}'+
  '#adm h1{font-size:30px;font-weight:300;letter-spacing:-.03em;margin:6px 0 4px}#adm h3{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);margin:26px 0 10px}#adm .sub{color:var(--soft);font-size:13px}'+
  '#adm .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}#adm .k{background:var(--panel);border:1px solid var(--line1);border-radius:16px;padding:14px}#adm .k b{display:block;font-size:26px;font-weight:300;letter-spacing:-.03em;line-height:1.1;margin-top:6px}#adm .k span{font-size:12px;color:var(--soft)}'+
  '#adm .box{background:var(--panel);border:1px solid var(--line1);border-radius:16px;padding:14px;margin-bottom:10px}#adm .row{display:flex;gap:10px;justify-content:space-between;align-items:flex-start;padding:9px 0;border-top:1px solid var(--line1);font-size:14px}#adm .row:first-child{border-top:0}'+
  '#adm .row small{display:block;color:var(--dim);font-size:12px;margin-top:2px;word-break:break-all}#adm .tag{font-size:11px;font-weight:700;padding:3px 8px;border-radius:99px;white-space:nowrap}#adm .high{background:#E5484D;color:#fff}#adm .mid{background:#F5A524;color:#1b1200}#adm .low{background:var(--s3);color:var(--soft)}'+
  '#adm input{width:100%;box-sizing:border-box;padding:13px 14px;border-radius:12px;border:1px solid var(--line2);background:var(--s1);color:var(--text);font-size:15px}#adm .bar{display:flex;align-items:flex-end;gap:2px;height:70px}#adm .bar i{flex:1;background:var(--green);border-radius:2px 2px 0 0;min-height:2px;opacity:.9}'+
  '#adm .x{position:sticky;top:0;float:right;border:1px solid var(--line2);background:var(--s1);color:var(--text);border-radius:99px;padding:8px 14px;font-size:14px}#adm .ok{color:var(--green)}#adm a{color:var(--mint)}#adm .feecard{border-radius:26px;padding:20px}#adm .pillchg{font-size:13px;font-weight:600;padding:5px 11px;border-radius:99px;white-space:nowrap}#adm .pillchg.up{background:rgba(63,214,139,.16);color:var(--mint)}#adm .pillchg.down{background:rgba(229,72,77,.16);color:#F0777B}#adm .pillchg.flat{background:var(--s3);color:var(--soft)}#adm .arrowbtn{flex:none;width:46px;height:46px;border-radius:50%;border:0;background:var(--s3);color:var(--text);font-size:20px}#adm pre{white-space:pre-wrap;word-break:break-all;font-size:12px;color:var(--soft);margin:6px 0 0}';
  function bars(arr,days){const m=Math.max(1,...arr);return '<div class="bar" title="last 30 days">'+arr.map((v,i)=>'<i style="height:'+Math.round(v/m*100)+'%" title="'+days[i]+': '+v.toLocaleString()+'"></i>').join("")+'</div>';}
  function chart(label,arr,days,money){const tot=arr.reduce((a,b)=>a+b,0);return '<div class="box"><div class="row" style="border:0;padding:0 0 8px"><span>'+label+'</span><b>'+(money?N(tot):tot)+'</b></div>'+bars(arr,days)+'</div>';}
  function mount(){ if(document.getElementById("adm")) return; const st=document.createElement("style"); st.textContent=css; document.head.appendChild(st); const d=document.createElement("div"); d.id="adm"; document.body.appendChild(d); }

  // Team updates: write a post, add an X link and a picture. Users see the latest on their Portfolio.
  function postBox(){
    const box=document.getElementById("admPost"); if(!box) return; let img=null;
    const fieldCss="width:100%;box-sizing:border-box;padding:13px 14px;border-radius:12px;border:1px solid var(--line2);background:var(--s1);color:var(--text);font-size:15px;font-family:inherit";
    box.innerHTML='<textarea id="pText" maxlength="500" rows="4" placeholder="What do you want users to know?" style="'+fieldCss+';resize:vertical"></textarea><div class="sub" id="pCount" style="text-align:right;margin:4px 0 8px">0 / 500</div>'+
      '<input id="pLink" placeholder="Link to your X post (optional)" autocomplete="off" inputmode="url">'+
      '<div class="row" style="border:0;padding:12px 0 0;align-items:center"><label class="x" style="position:static;float:none;cursor:pointer">Add picture<input id="pFile" type="file" accept="image/*" hidden></label><span class="sub" id="pImgNote" style="margin:0">No picture</span></div><div id="pPrev"></div>'+
      '<button class="x" id="pGo" style="position:static;float:none;width:100%;margin-top:14px;background:var(--green);color:#04130a;border:0;font-weight:700;padding:13px">Post</button><div class="sub" id="pMsg" style="margin-top:8px"></div><div id="pList" style="margin-top:10px"></div>';
    const $p=id=>document.getElementById(id), msg=t=>{$p("pMsg").textContent=t||"";};
    $p("pText").oninput=e=>{$p("pCount").textContent=e.target.value.length+" / 500";};
    $p("pFile").onchange=e=>{ const f=e.target.files[0]; if(!f) return; msg("Preparing picture…");
      const im=new Image(), url=URL.createObjectURL(f);
      im.onload=()=>{ const w=Math.min(900,im.width), h=Math.round(im.height*w/im.width), c=document.createElement("canvas"); c.width=w; c.height=h; c.getContext("2d").drawImage(im,0,0,w,h); URL.revokeObjectURL(url);
        let q=.78,out=c.toDataURL("image/jpeg",q); while(out.length*.75>170*1024&&q>.4){ q-=.1; out=c.toDataURL("image/jpeg",q); }
        if(out.length*.75>170*1024){ msg("That picture is too big. Try a smaller one."); return; }
        img=out; $p("pPrev").innerHTML='<img src="'+out+'" alt="" style="width:100%;max-height:200px;object-fit:cover;border-radius:12px;margin-top:10px">'; $p("pImgNote").innerHTML='<a href="#" id="pRm">Remove</a>'; $p("pRm").onclick=ev=>{ev.preventDefault(); img=null; $p("pPrev").innerHTML=""; $p("pImgNote").textContent="No picture"; $p("pFile").value="";}; msg(""); };
      im.onerror=()=>msg("I could not open that picture."); im.src=url; };
    $p("pGo").onclick=async()=>{ const text=$p("pText").value.trim(); if(!text){ msg("Write something first."); return; }
      $p("pGo").disabled=true; msg("Posting…");
      try{ await api("/api/admin/post",{body:{text,link:$p("pLink").value.trim(),image:img}}); toast("Posted. Users can see it now."); if(window.reloadFeed) window.reloadFeed(); postBox(); }
      catch(e){ msg(e.message); $p("pGo").disabled=false; } };
    (async()=>{ try{ const l=await api("/api/feed"); $p("pList").innerHTML=l.length?'<div class="sub" style="margin-bottom:6px">Live posts</div>'+l.map(p=>'<div class="row"><span>'+esc(p.text.length>90?p.text.slice(0,90)+"…":p.text)+'<small>'+T(p.at)+(p.link?" · X link":"")+(p.image?" · picture":"")+'</small></span><button class="x" data-del="'+p.id+'" style="position:static;float:none;white-space:nowrap">Delete</button></div>').join(""):'<div class="sub">No posts yet.</div>';
        box.querySelectorAll("[data-del]").forEach(b=>{ let armed=false; b.onclick=async()=>{ if(!armed){ armed=true; b.textContent="Tap again"; setTimeout(()=>{armed=false; b.textContent="Delete";},3000); return; } b.disabled=true; try{ await api("/api/admin/post/delete",{body:{id:b.dataset.del}}); toast("Deleted"); if(window.reloadFeed) window.reloadFeed(); postBox(); }catch(e){ toast(e.message); b.disabled=false; } }; }); }catch(e){} })();
  }

  // Chat inbox: complaints from users. The bot holds them until you tap Take over, then it is just you and them.
  let chatUid=null, chatTimer=0;
  function chatBox(){
    const box=document.getElementById("admChat"); if(!box) return;
    clearInterval(chatTimer); chatTimer=setInterval(()=>{ const el=document.getElementById("adm"); if(!el||!el.classList.contains("on")||!document.getElementById("admChat")){ clearInterval(chatTimer); return; } if(!document.activeElement||document.activeElement.id!=="cReply") chatBox(); },7000);
    (chatUid?thread(box):inbox(box)).catch(e=>{ box.innerHTML='<div class="sub">'+esc(e.message)+'</div>'; });
  }
  async function inbox(box){
    const r=await api("/api/admin/chats"), n=r.waiting, b=document.getElementById("admChatN"); if(b) b.textContent=n?" ("+n+" waiting)":"";
    box.innerHTML=r.chats.length?r.chats.map(c=>'<div class="row" data-u="'+esc(c.uid)+'" style="cursor:pointer"><span>'+(c.flagged?'⚑ ':'')+esc(c.name)+'<small>'+esc(c.preview||"")+' · '+T(c.at)+'</small></span><span class="tag '+(c.unread?'bad':c.status==='closed'?'':'ok')+'">'+(c.unread?c.unread+' new':c.status==='human'?'you':c.status==='closed'?'solved':'bot')+'</span></div>').join(""):'<div class="sub">No complaints yet. When a user writes, it shows here and you get an email.</div>';
    box.querySelectorAll("[data-u]").forEach(r=>r.onclick=()=>{ chatUid=r.dataset.u; chatBox(); });
  }
  async function thread(box){
    const t=await api("/api/admin/chat?uid="+encodeURIComponent(chatUid)), keep=document.getElementById("cReply")?document.getElementById("cReply").value:"";
    const bub=m=>'<div style="margin:6px 0;display:flex;flex-direction:column;align-items:'+(m.from==="user"?"flex-start":"flex-end")+'"><span style="max-width:86%;padding:8px 11px;border-radius:14px;white-space:pre-wrap;word-break:break-word;background:'+(m.from==="user"?"var(--s2,#1d2327)":m.from==="owner"?"#3fd68b":"transparent")+';color:'+(m.from==="owner"?"#0b1a12":"inherit")+';'+(m.from==="bot"?"border:1px dashed var(--line2);opacity:.75;font-size:13px":"")+'">'+esc(m.text)+'</span><small class="sub">'+(m.from==="user"?esc(t.name):m.from==="owner"?"you":"bot")+' · '+T(m.at)+'</small></div>';
    box.innerHTML='<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:6px"><button class="x" id="cBack" style="position:static;float:none">Back</button><b>'+esc(t.name)+'</b><span class="tag '+(t.status==="human"?"ok":"")+'">'+(t.status==="human"?"you":t.status==="closed"?"solved":"bot on hold")+'</span></div>'+
      '<div id="cLog" style="max-height:300px;overflow-y:auto;padding:4px 2px">'+t.messages.map(bub).join("")+'</div>'+
      '<textarea id="cReply" rows="2" maxlength="1500" placeholder="Write your reply" style="width:100%;margin-top:10px">'+esc(keep)+'</textarea>'+
      '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="x" id="cSend" style="position:static;float:none;flex:1;background:var(--green);color:#04130a;border:0;font-weight:700;padding:11px">Send reply</button>'+(t.status==="human"?'':'<button class="x" id="cTake" style="position:static;float:none;padding:11px">Take over</button>')+(t.status==="closed"?'':'<button class="x" id="cClose" style="position:static;float:none;padding:11px">Mark solved</button>')+'</div><div class="sub" id="cMsg" style="margin-top:6px"></div>';
    const log=document.getElementById("cLog"); log.scrollTop=log.scrollHeight;
    const act=async(path,body)=>{ document.getElementById("cMsg").textContent="Working…"; try{ await api(path,{body}); chatBox(); }catch(e){ document.getElementById("cMsg").textContent=e.message; } };
    document.getElementById("cBack").onclick=()=>{ chatUid=null; chatBox(); };
    document.getElementById("cSend").onclick=()=>{ const v=document.getElementById("cReply").value.trim(); if(!v){ document.getElementById("cMsg").textContent="Write a reply first."; return; } document.getElementById("cReply").value=""; act("/api/admin/chat/reply",{uid:chatUid,text:v}); };
    const tk=document.getElementById("cTake"); if(tk) tk.onclick=()=>act("/api/admin/chat/takeover",{uid:chatUid});
    const cl=document.getElementById("cClose"); if(cl) cl.onclick=()=>act("/api/admin/chat/close",{uid:chatUid});
  }
  async function open(){
    mount(); const el=document.getElementById("adm"); el.classList.add("on"); el.innerHTML='<div class="in"><p class="sub">Loading…</p></div>';
    try{
      const o=await api("/api/admin/overview"), s=o.series, m=o.money, c=o.circles.byStatus;
      const k=(l,v)=>'<div class="k"><span>'+l+'</span><b>'+v+'</b></div>';
      el.innerHTML='<div class="in"><button class="x" id="admX">Close</button><h1>AjoLabs dashboard</h1><div class="sub">Updated '+T(o.at)+' · Paga '+esc(o.mode)+' · data on '+esc(o.storage)+'</div>'+
      '<h3>Chat<span id="admChatN"></span></h3><div class="box" id="admChat"><span class="sub">Loading…</span></div>'+
      '<h3>Overview</h3><div class="grid">'+k("Users",o.users.total)+k("New this week",o.users.new7)+k("Circles",o.circles.total)+k("Seats taken",o.circles.members)+k("With wallet",o.users.withWallet)+k("Chat connector",o.users.withConnector)+'</div>'+
      '<div class="sub" style="margin-top:8px">Circles: '+(Object.keys(c).map(x=>c[x]+" "+x).join(" · ")||"none yet")+'</div>'+
      '<h3>Money (test money)</h3><div class="grid">'+k("Fees earned",N(m.fees))+k("User balances",N(m.balances))+k("Deposits held",N(m.deposits))+k("Default pools",N(m.pools))+k("Funded in",N(m.funded))+k("Sent to banks",N(m.withdrawn))+k("Paid into circles",N(m.paidIn))+k("Paid out",N(m.paidOut))+'</div>'+
      '<div class="sub" style="margin-top:8px">Totals come from receipts (the last 200 per user).</div>'+
      '<h3>Your fees</h3><div class="box feecard" id="admFee"></div>'+
      '<h3>Pay users</h3><div class="box" id="admTip"></div>'+
      '<h3>Team updates</h3><div class="box" id="admPost"></div>'+
      '<h3>Payout wallet</h3><div class="box"><div class="row"><span>Sends SOL to users who withdraw to their wallet<small>'+esc(o.payoutWallet.address||o.payoutWallet.error||"")+'</small></span><b>'+(o.payoutWallet.sol||0).toFixed(3)+' SOL<br>'+(o.payoutWallet.usdc||0).toFixed(2)+' USDC</b></div><div class="sub">Devnet only. If it runs low, send devnet SOL (faucet.solana.com) or devnet USDC (faucet.circle.com) to the address above.</div></div>'+
      '<h3>Problems ('+o.problems.length+')</h3><div class="box">'+(o.problems.length?o.problems.map(p=>'<div class="row"><span>'+esc(p.text)+'<small>'+esc(p.area)+(p.ref?' · '+esc(p.ref):'')+'</small></span><span class="tag '+p.level+'">'+p.level+'</span></div>').join(""):'<span class="ok">Nothing wrong right now.</span>')+'</div>'+
      '<h3>Clean up</h3><div class="box" id="admEmp"><span class="sub">Checking…</span></div>'+
      '<h3>Analytics</h3><div class="box" id="admAn"></div>'+
      '<h3>Solana proof</h3><div class="box"><div class="row"><span>Records<small>'+o.proof.confirmed+' of '+o.proof.total+' confirmed on devnet</small></span><span class="tag '+(o.proof.brokenChains?'high':'low')+'">'+(o.proof.brokenChains?o.proof.brokenChains+' broken':'chains ok')+'</span></div></div>'+
      '<h3>Latest activity</h3><div class="box">'+(o.recent.map(r=>'<div class="row"><span>'+esc(r.title)+' · '+esc(r.who)+'<small>'+T(r.at)+(r.circle?' · '+esc(r.circle):'')+' · '+esc(r.id)+'</small></span><b>'+(r.amount?N(r.amount):'')+'</b></div>').join("")||'<span class="sub">Nothing yet.</span>')+'</div>'+
      '<h3>Trace anything</h3><input id="admQ" placeholder="Receipt id, reference, circle id, email, name, wallet or Solana signature" autocomplete="off"><div id="admR" style="margin-top:12px"></div></div>';
      document.getElementById("admX").onclick=()=>el.classList.remove("on");
      feeCard(o.fees); tipBox(); postBox(); chatBox();
      loadEmpties(); analytics();
      let tm; document.getElementById("admQ").oninput=e=>{clearTimeout(tm);tm=setTimeout(()=>trace(e.target.value),350);};
    }catch(e){ el.innerHTML='<div class="in"><button class="x" id="admX">Close</button><p>'+esc(e.message)+'</p></div>'; document.getElementById("admX").onclick=()=>el.classList.remove("on"); }
  }
  const pref=(k,d)=>{try{return localStorage.getItem(k)||d;}catch(e){return d;}}, setPref=(k,v)=>{try{localStorage.setItem(k,v);}catch(e){}};
  const METRICS=[["users","Users",0],["circles","Circles",0],["funded","Funded in",1],["payments","Paid into circles",1],["payouts","Paid out",1],["withdrawn","Sent to banks",1],["fees","Fees",1],["failed","Failed",0]];
  function draw(vals,labels,style,money){
    const W=640,H=200,L=8,R=8,Tp=14,B=22,pw=W-L-R,ph=H-Tp-B,mx=Math.max(1,...vals),n=vals.length,x=i=>L+(n===1?pw/2:i*pw/(n-1)),y=v=>Tp+ph-v/mx*ph;
    let g='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+(Tp+ph)+'" y2="'+(Tp+ph)+'" stroke="var(--line2)"/><line x1="'+L+'" x2="'+(W-R)+'" y1="'+Tp+'" y2="'+Tp+'" stroke="var(--line1)" stroke-dasharray="3 4"/><text x="'+L+'" y="'+(Tp-3)+'" font-size="10" fill="var(--dim)">'+(money?N(mx):mx)+'</text>';
    if(style==="bar"){ const bw=Math.max(2,pw/n*.7); vals.forEach((v,i)=>{ const cx=L+(i+.5)*pw/n; g+='<rect x="'+(cx-bw/2)+'" y="'+y(v)+'" width="'+bw+'" height="'+Math.max(1,Tp+ph-y(v))+'" rx="2" fill="var(--green)" opacity=".9"><title>'+labels[i]+': '+(money?N(v):v)+'</title></rect>'; }); }
    else { const pts=vals.map((v,i)=>x(i)+","+y(v)).join(" "); g+='<polygon points="'+x(0)+","+(Tp+ph)+" "+pts+" "+x(n-1)+","+(Tp+ph)+'" fill="var(--green)" opacity=".12"/><polyline points="'+pts+'" fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>'+(n<=40?vals.map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v)+'" r="3.5" fill="var(--green)"><title>'+labels[i]+': '+(money?N(v):v)+'</title></circle>').join(""):""); }
    const step=Math.max(1,Math.ceil(n/6)); labels.forEach((l,i)=>{ if(i%step===0||i===n-1){ const cx=style==="bar"?L+(i+.5)*pw/n:x(i); g+='<text x="'+cx+'" y="'+(H-6)+'" font-size="10" text-anchor="middle" fill="var(--dim)">'+l+'</text>'; } });
    return '<svg viewBox="0 0 '+W+' '+H+'" width="100%" role="img" aria-label="chart" style="display:block">'+g+'</svg>';
  }
  async function analytics(){
    const box=document.getElementById("admAn"); if(!box) return;
    let range=pref("adm-range","7d"), style=pref("adm-style","bar"), met=pref("adm-met","funded"), data=null;
    const seg=(items,cur,k)=>'<div class="themeseg" style="margin:0">'+items.map(i=>'<button data-'+k+'="'+i[0]+'" aria-pressed="'+(cur===i[0])+'">'+i[1]+'</button>').join("")+'</div>';
    async function load(){ box.style.opacity=.6; try{ data=await api("/api/admin/series?range="+range); }catch(e){ box.innerHTML='<span class="sub">'+esc(e.message)+'</span>'; return; } box.style.opacity=1; paint(); }
    function paint(){
      const m=METRICS.find(x=>x[0]===met)||METRICS[0], tot=data.totals;
      box.innerHTML='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">'+seg([["1d","1 day"],["7d","1 week"],["30d","30 days"],["all","All"]],range,"r")+seg([["bar","Bars"],["line","Line"]],style,"s")+'</div>'+
        '<div class="grid" style="margin-bottom:12px">'+METRICS.map(x=>'<button class="k" data-m="'+x[0]+'" style="text-align:left;color:inherit;font:inherit;cursor:pointer;'+(x[0]===m[0]?'border-color:var(--green)':'')+'"><span>'+x[1]+'</span><b style="font-size:20px">'+(x[2]?N(tot[x[0]]):tot[x[0]].toLocaleString())+'</b></button>').join("")+'</div>'+
        '<div class="row" style="border:0;padding:0 0 6px"><span><b>'+m[1]+'</b><small>per '+data.unit+' · Lagos time</small></span></div>'+draw(data.m[m[0]],data.labels,style,m[2]);
      box.querySelectorAll("[data-r]").forEach(b=>b.onclick=()=>{range=b.dataset.r;setPref("adm-range",range);load();});
      box.querySelectorAll("[data-s]").forEach(b=>b.onclick=()=>{style=b.dataset.s;setPref("adm-style",style);paint();});
      box.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{met=b.dataset.m;setPref("adm-met",met);paint();});
    }
    load();
  }
  const FR=[["1d","1D"],["7d","1W"],["30d","30D"],["all","All"]], PER={"1d":"yesterday","7d":"the week before","30d":"the 30 days before"};
  async function feeCard(fees){
    const box=document.getElementById("admFee"); if(!box) return; let range=pref("adm-frange","7d"), open_=false, d=null;
    async function load(){ box.style.opacity=.6; try{ d=await api("/api/admin/feetrend?range="+range); }catch(e){ box.innerHTML='<span class="sub">'+esc(e.message)+'</span>'; return; } box.style.opacity=1; paint(); }
    function pill(){ if(!d.compare) return '<span class="pillchg flat">All time</span>'; if(d.isNew) return '<span class="pillchg up">New</span>'; if(d.pct==null) return '<span class="pillchg flat">No change</span>';
      return '<span class="pillchg '+(d.pct>0?'up':d.pct<0?'down':'flat')+'">'+(d.pct>0?'&uarr; ':d.pct<0?'&darr; ':'')+Math.abs(d.pct)+'%</span>'; }
    function paint(){
      box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><div style="font-size:22px;font-weight:400">Revenue</div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px"><span class="sub" style="font-size:16px">Service fees</span>'+pill()+'</div></div>'+
        '<button class="arrowbtn" id="fcArrow" aria-label="Details" aria-expanded="'+open_+'">'+(open_?'&times;':'&nearr;')+'</button></div>'+
        '<div style="font-size:40px;font-weight:300;letter-spacing:-.04em;margin:18px 0 2px;line-height:1">'+N(d.cur===undefined||!d.compare?d.total:d.cur)+'</div>'+
        '<div class="sub">'+(d.compare?'vs '+N(d.prev)+' '+PER[range]:'Total kept since the start')+'</div>'+
        '<div style="margin:12px 0 4px">'+draw(d.vals,d.labels,"bar",true)+'</div>'+
        '<div class="themeseg" style="margin:8px 0 0">'+FR.map(x=>'<button data-fr="'+x[0]+'" aria-pressed="'+(range===x[0])+'">'+x[1]+'</button>').join("")+'</div>'+
        (open_?'<div class="grid" style="margin-top:16px"><div class="k"><span>Kept so far</span><b>'+N(fees.kept)+'</b></div><div class="k"><span>Claimed</span><b>'+N(fees.claimed)+'</b></div><div class="k"><span>Ready to claim</span><b>'+N(fees.claimable)+'</b></div></div><div class="sub" style="margin-top:8px">'+(100-fees.poolShare)+'% of each fee is yours. '+fees.poolShare+'% goes into the circle\'s default pool.</div>'+(fees.claims.length?'<div style="margin-top:10px">'+fees.claims.map(c=>'<div class="row"><span>Claimed<small>'+T(c.at)+'</small></span><b>'+N(c.amount)+'</b></div>').join("")+'</div>':''):'')+
        '<div class="row" style="margin-top:16px;padding:10px 0 0;border-top:1px solid var(--line2);align-items:center"><span>Ready to claim<small>Your share of fees not yet in your balance</small></span><b>'+N(fees.claimable)+'</b></div>'+
        '<button class="x" id="admClaim" '+(fees.claimable>0?'':'disabled ')+'style="position:static;float:none;margin-top:10px;width:100%;'+(fees.claimable>0?'':'opacity:.5')+'">'+(fees.claimable>0?'Claim '+N(fees.claimable)+' to my balance':'Nothing to claim yet')+'</button>'+
        (fees.claimable>0?'':'<div class="sub" style="margin-top:8px">Claimed so far: '+N(fees.claimed)+'. New fees show up here after each payout.</div>');
      box.querySelectorAll("[data-fr]").forEach(b=>b.onclick=()=>{ range=b.dataset.fr; setPref("adm-frange",range); load(); });
      document.getElementById("fcArrow").onclick=()=>{ open_=!open_; paint(); };
      const cl=document.getElementById("admClaim"); if(cl&&!cl.disabled){ let armed=false; cl.onclick=async()=>{ if(!armed){ armed=true; cl.textContent="Tap again to claim"; setTimeout(()=>{ armed=false; cl.textContent="Claim "+N(fees.claimable)+" to my balance"; },5000); return; }
        cl.disabled=true; try{ const r=await api("/api/admin/claim",{body:{}}); ME=r.me; renderPortfolio(); toast(N(r.claimed)+" added to your balance"); }catch(e){ toast(e.message); } open(); }; }
    }
    load();
  }
  // Pay users (payroll): one or many rows, each an 8-digit Account ID or an email plus an amount. Check first, then confirm.
  function tipBox(){
    const box=document.getElementById("admTip"); if(!box) return; let rows=[{to:"",amount:""}], key=null, checked=false;
    const fcss="box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid var(--line2);background:var(--s1);color:var(--text);font-size:15px;font-family:inherit;min-width:0";
    box.innerHTML='<div class="row" style="border:0;padding:0 0 6px;align-items:center"><span>Your balance</span><b id="tpBal">'+N(ME&&ME.wallet)+'</b></div>'+
      '<div id="tpRows"></div>'+
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="pill outline sm" id="tpAdd" style="width:auto;padding:9px 16px">+ Add person</button><button class="pill outline sm" id="tpPasteBtn" style="width:auto;padding:9px 16px">Paste a list</button></div>'+
      '<div style="margin-top:10px;padding:12px;border:1px solid var(--line2);border-radius:12px"><div class="sub" style="margin:0 0 8px">Christmas: add every user, 50 at a time</div><div style="display:flex;gap:8px"><input id="tpXAmt" inputmode="numeric" value="500" aria-label="Amount each" style="width:100px;'+fcss+'"><button class="pill outline sm" id="tpXmas" style="width:auto;padding:9px 16px;flex:1">Load page 1</button></div></div>'+
      '<div style="margin-top:10px;padding:12px;border:1px solid var(--line2);border-radius:12px"><div class="sub" style="margin:0 0 8px">Reset test money: every user balance to ₦0</div><div style="display:flex;gap:8px"><input id="brWord" placeholder="Type BURN" autocomplete="off" style="width:110px;'+fcss+'"><button class="pill outline sm" id="brGo" style="width:auto;padding:9px 16px;flex:1">Burn all balances</button></div></div>'+
      '<div style="margin-top:10px;padding:12px;border:1px solid var(--line2);border-radius:12px"><div class="sub" style="margin:0 0 8px">Email every user</div><input id="emSub" value="Happy New Year from AjoLabs 🎉" maxlength="120" style="width:100%;'+fcss+'"><textarea id="emBody" rows="9" style="width:100%;margin-top:8px;'+fcss+'">Thank you for being part of AjoLabs this year.\n\nHere is what we shipped together: savings circles, points for finishing, sending money by @tag, and fee rebates. We also had a full security review and audit, and fixed most of what they found.\n\nWhat is next in 2027: more checks and testing, then the move toward real money when we are ready. We will tell you before anything changes.\n\nA reminder: AjoLabs still runs on test money, so nothing real is at risk while we build.\n\nIf you have an idea or you found a bug, just reply to this email. We read everything.\n\nWishing you a happy and prosperous New Year.\n\nFinn\nAjoLabs</textarea><div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="pill outline sm" id="emTest" style="width:auto;padding:9px 16px">Send test to me</button><input id="emWord" placeholder="Type SEND" autocomplete="off" style="width:100px;'+fcss+'"><button class="pill outline sm" id="emGo" style="width:auto;padding:9px 16px;flex:1">Send to everyone</button></div></div>'+
      '<div id="tpPaste" hidden style="margin-top:10px"><textarea id="tpList" rows="5" placeholder="One person per line:&#10;12345678, 5000&#10;ada@email.com, 2500" style="width:100%;'+fcss+'"></textarea><button class="pill outline sm" id="tpUse" style="width:auto;padding:9px 16px;margin-top:8px">Use this list</button></div>'+
      '<input id="tpNote" maxlength="80" placeholder="Note for everyone (optional)" autocomplete="off" style="width:100%;margin-top:10px;'+fcss+'">'+
      '<div id="tpWho" style="margin-top:12px"></div>'+
      '<button class="x" id="tpGo" style="position:static;float:none;width:100%;margin-top:12px;background:var(--green);color:#04130a;border:0;font-weight:700;padding:13px">Review</button>'+
      '<div class="sub" id="tpMsg" style="margin-top:8px">Test money. Each person gets it in their balance straight away, with a receipt.</div>';
    const $t=id=>document.getElementById(id), msg=(t,bad)=>{ $t("tpMsg").textContent=t||""; $t("tpMsg").style.color=bad?"var(--bad,#E5484D)":""; };
    const reset=()=>{ checked=false; key=null; $t("tpWho").innerHTML=""; $t("tpGo").textContent="Review"; };
    function draw(){
      $t("tpRows").innerHTML=rows.map((r,i)=>'<div style="display:flex;gap:8px;margin-top:8px"><input data-i="'+i+'" data-f="to" value="'+esc(r.to)+'" placeholder="Account ID or email" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1 1 0;'+fcss+'"><input data-i="'+i+'" data-f="amount" value="'+esc(r.amount)+'" type="number" inputmode="numeric" min="100" placeholder="₦" style="width:96px;flex:none;'+fcss+'">'+(rows.length>1?'<button data-del="'+i+'" aria-label="Remove" style="flex:none;border:0;background:none;color:var(--muted);font-size:22px;cursor:pointer">×</button>':'')+'</div>').join("");
      $t("tpRows").querySelectorAll("input").forEach(e=>e.oninput=()=>{ rows[+e.dataset.i][e.dataset.f]=e.value; reset(); });
      $t("tpRows").querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>{ rows.splice(+b.dataset.del,1); reset(); draw(); });
    }
    function show(r){
      const list=r.rows.map(x=>'<div class="row" style="padding:7px 0"><span>'+(x.error?'<span style="color:var(--bad,#E5484D)">'+esc(x.to||"(empty)")+' · '+esc(x.error)+'</span>':esc(x.name)+'<small style="display:block;color:var(--muted)">'+esc(x.aid)+(x.email?' · '+esc(x.email):'')+'</small>')+'</span><b>'+(x.error?'':N(x.amount))+'</b></div>').join("");
      $t("tpWho").innerHTML=list+'<div class="row" style="padding:7px 0;border-top:1px solid var(--line2)"><span><b>Total</b></span><b>'+N(r.total)+'</b></div>';
    }
    $t("tpAdd").onclick=()=>{ if(rows.length<50){ rows.push({to:"",amount:""}); reset(); draw(); } };
    $t("brGo").onclick=async()=>{ try{ const d=await api("/api/admin/burn",{body:{confirm:$t("brWord").value.trim()}}); msg("Done. "+d.users+" balances reset, ₦"+Number(d.total).toLocaleString("en-NG")+" burned."); $t("brWord").value=""; }catch(e){ msg(e.message,1); } };
    const emKey=(t)=>{ let h=5381; for(let i=0;i<t.length;i++) h=((h*33)^t.charCodeAt(i))>>>0; return "em-"+h.toString(36); };
    const emBody=()=>{ const subject=$t("emSub").value, body=$t("emBody").value; return {subject,body,key:emKey(subject+"\n"+body)}; };   // a new subject or text is a new email; the same text never goes twice
    $t("emTest").onclick=async()=>{ try{ const d=await api("/api/admin/announce",{body:{...emBody(),test:true}}); msg("Test sent to "+d.to+". Check your inbox."); }catch(e){ msg(e.message,1); } };
    $t("emGo").onclick=async()=>{ try{ const d=await api("/api/admin/announce",{body:{...emBody(),confirm:$t("emWord").value.trim()}}); if(!d.started){ msg("Everyone already got this one."); return; } msg("Sending to "+d.total+" people..."); $t("emWord").value="";
      const t=setInterval(async()=>{ try{ const s=await api("/api/admin/announce/status"); msg("Sent "+s.sent+" of "+s.total+(s.failed?", failed "+s.failed:"")+(s.done?". Done.":"...")); if(s.done) clearInterval(t); }catch(e){ clearInterval(t); } },3000); }catch(e){ msg(e.message,1); } };
    let xp=1; $t("tpXmas").onclick=async()=>{
      const amt=($t("tpXAmt").value||"").replace(/[^\d]/g,""); if(+amt<100){ msg("Minimum is ₦100 each.",1); return; }
      try{ const d=await api("/api/admin/payees?page="+xp); if(!d.rows.length){ msg("No users to add.",1); return; }
        rows=d.rows.map(u=>({to:u.aid,amount:amt})); $t("tpNote").value="Merry Christmas from AjoLabs"; reset(); draw();
        msg("Page "+d.page+" of "+d.pages+" · "+d.total+" users. Review, then confirm.");
        xp=d.page<d.pages?d.page+1:1; $t("tpXmas").textContent=d.page<d.pages?"Load page "+xp:"Back to page 1";
      }catch(e){ msg(e.message,1); } };
    $t("tpPasteBtn").onclick=()=>{ $t("tpPaste").hidden=!$t("tpPaste").hidden; };
    $t("tpUse").onclick=()=>{
      const got=$t("tpList").value.split(/\n/).map(l=>l.trim()).filter(Boolean).map(l=>{ const p=l.split(/[,;\t]+|\s+/).filter(Boolean); return {to:p[0]||"",amount:(p[1]||"").replace(/[^\d]/g,"")}; });
      if(!got.length) return; rows=got.slice(0,50); $t("tpPaste").hidden=true; $t("tpList").value=""; reset(); draw();
    };
    $t("tpGo").onclick=async()=>{
      msg(""); const items=rows.filter(r=>r.to.trim()||r.amount); if(!items.length){ msg("Add at least one person.",1); return; }
      $t("tpGo").disabled=true; const note=$t("tpNote").value.trim();
      try{
        if(!checked){
          const r=await api("/api/admin/pay",{body:{items,dry:true}}); show(r);
          if(!r.ok){ msg(r.error,1); return; }
          key=Math.random().toString(36).slice(2)+Date.now().toString(36); checked=true;
          $t("tpGo").textContent="Confirm: pay "+r.rows.length+(r.rows.length===1?" person ":" people ")+N(r.total); return;
        }
        const r=await api("/api/admin/pay",{body:{items,note,key}});
        if(!r.ok){ show(r); msg(r.error,1); reset(); return; }
        if(r.me) ME=r.me; try{ renderPortfolio(); }catch(e){}
        toast(r.duplicate?"Already sent":"Paid "+r.rows.length+(r.rows.length===1?" person":" people")+" · "+N(r.total)); tipBox();
      }catch(e){ msg(e.message,1); reset(); }
      finally{ const g=$t("tpGo"); if(g) g.disabled=false; }
    };
    draw();
  }
  async function loadEmpties(){
    const b=document.getElementById("admEmp"); if(!b) return;
    try{
      const l=await api("/api/admin/empties");
      if(!l.length){ b.innerHTML='<span class="ok">No empty circles. All clean.</span>'; return; }
      b.innerHTML='<div class="sub" style="margin-bottom:8px">'+l.length+' empty circle(s): only the creator inside, no money, nothing on Solana.</div>'+l.map(c=>'<div class="row"><span>'+esc(c.name)+'<small>'+esc(c.id)+' · '+esc(c.owner)+' · '+T(c.created)+'</small></span></div>').join("")+'<button class="x" id="admDel" style="position:static;float:none;margin-top:10px;width:100%">Delete these '+l.length+'</button>';
      const btn=document.getElementById("admDel"); let armed=false;
      btn.onclick=async()=>{ if(!armed){ armed=true; btn.textContent="Tap again to delete for good"; setTimeout(()=>{ armed=false; btn.textContent="Delete these "+l.length; },5000); return; }
        btn.disabled=true; try{ const r=await api("/api/admin/cleanup",{body:{ids:l.map(c=>c.id)}}); toast("Deleted "+r.deleted); }catch(e){ toast(e.message); } open(); };
    }catch(e){ b.innerHTML='<span class="sub">'+esc(e.message)+'</span>'; }
  }
  async function trace(q){
    const out=document.getElementById("admR"); if(q.trim().length<3){out.innerHTML="";return;}
    try{
      const r=await api("/api/admin/trace?q="+encodeURIComponent(q)), none=!(r.users.length+r.circles.length+r.receipts.length+r.refs.length+r.chain.length); let h="";
      if(none) h='<p class="sub">No match.</p>';
      if(r.users.length) h+='<h3>People</h3><div class="box">'+r.users.map(u=>'<div class="row"><span>'+esc(u.name||"(no name)")+' · '+esc(u.email||"")+'<small>'+esc(u.aid||'')+' · '+esc(u.uid)+' · joined '+T(u.created)+(u.bank?' · bank '+esc(u.bank.name)+' '+esc(u.bank.account):'')+(u.wallet?' · wallet '+esc(u.wallet):'')+'</small>'+u.recent.map(x=>'<small>'+T(x.at)+' · '+esc(x.title)+' · '+(x.amount?N(x.amount):'')+' · '+esc(x.status)+' · '+esc(x.id)+'</small>').join("")+'</span><b>'+N(u.balance)+'</b></div>').join("")+'</div>';
      if(r.circles.length) h+='<h3>Circles</h3>'+r.circles.map(c=>'<div class="box"><div class="row" style="border:0;padding-top:0"><span><b>'+esc(c.name)+'</b><small>'+esc(c.id)+' · '+esc(c.status)+' · round '+c.round+' · '+N(c.amount)+' each · pool '+N(c.pool)+'</small></span><span class="tag '+(c.chainValid?'low':'high')+'">'+(c.chainValid?'chain ok':'chain broken')+'</span></div>'+c.members.map(m=>'<div class="row"><span>'+m.slot+'. '+esc(m.name)+'<small>'+(m.deposit?'deposit in':'no deposit')+' · '+(m.paid?'paid this round':'not paid')+(m.defaulted?' · defaulted':'')+(m.auto?' · auto-pay':'')+'</small></span></div>').join("")+'<pre>'+c.ledger.map(l=>T(l.at)+"  "+esc(l.text)).join("\n")+'</pre></div>').join("");
      if(r.receipts.length) h+='<h3>Receipts</h3><div class="box">'+r.receipts.map(x=>'<div class="row"><span>'+esc(x.title)+' · '+esc(x.who)+'<small>'+T(x.at)+' · '+esc(x.id)+' · ref '+esc(x.reference||"-")+' · '+esc(x.status)+(x.fee?' · fee '+N(x.fee):'')+'</small><small>'+esc(x.summary||"")+'</small></span><b>'+(x.amount?N(x.amount):'')+'</b></div>').join("")+'</div>';
      if(r.refs.length) h+='<h3>References</h3><div class="box">'+r.refs.map(x=>'<div class="row"><span>'+esc(x.ref)+'<small>'+esc(JSON.stringify({...x,ref:undefined}))+'</small></span></div>').join("")+'</div>';
      if(r.chain.length) h+='<h3>Solana records</h3><div class="box">'+r.chain.map(x=>'<div class="row"><span>'+esc(x.circleName)+' #'+x.seq+' · '+esc(x.kind)+'<small>'+T(x.at)+' · '+esc(x.hash)+'</small>'+(x.explorer?'<small><a target="_blank" rel="noopener" href="'+esc(x.explorer)+'">View on Solana</a></small>':'<small>not written yet</small>')+'</span><span class="tag '+(x.ok?'low':'mid')+'">'+(x.ok?'confirmed':'waiting')+'</span></div>').join("")+'</div>';
      out.innerHTML=h;
    }catch(e){ out.innerHTML='<p class="sub">'+esc(e.message)+'</p>'; }
  }
  window.adminHook=async function(){
    const ul=document.querySelector("#acctBody ul"); if(!ul||ul.dataset.adm) return; ul.dataset.adm="1";
    try{
      const me=await api("/api/admin/me");
      const id=document.createElement("li"); id.className="li"; const aid=(typeof ME!=="undefined"&&ME&&ME.aid)||"";
      id.innerHTML='<span>Account ID<small>'+esc(aid||"-")+'</small></span><button class="pill outline sm" style="width:auto;padding:9px 16px">Copy</button>';
      id.querySelector("button").onclick=async()=>{ try{ await navigator.clipboard.writeText(aid); toast("Account ID copied"); }catch(e){ toast("Account ID: "+aid); } };
      ul.appendChild(id);
      if(me.admin){ const li=document.createElement("li"); li.className="li"; li.innerHTML='<span>Owner dashboard<small>See how AjoLabs is doing and trace any transaction.</small></span><button class="pill outline sm" style="width:auto;padding:9px 16px">Open</button>'; li.querySelector("button").onclick=open; ul.appendChild(li); }
    }catch(e){}
  };
})();
